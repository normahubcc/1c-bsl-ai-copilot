// Phase A audit regressions: DLP, transport think/auto-retry, AutoModelRouter, 1C analyzers, PreviewStore, and JUnit CI.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const Module = require('node:module');

const openedDocs = [];
const mockSettings = {
    gatewayUrl: 'https://normahub.cc/v1',
    dlpEnabled: true,
    dlpRedactPii: true,
    taskTimeoutMs: 5000,
};

const mockVscode = {
    Uri: { parse: v => ({ toString: () => String(v), fsPath: String(v) }) },
    Range: class Range { constructor(a, b) { this.start = a; this.end = b; } },
    Position: class Position { constructor(line, character) { this.line = line; this.character = character; } },
    workspace: {
        isTrusted: true,
        workspaceFolders: [],
        textDocuments: [],
        getConfiguration: () => ({
            get: (key, defVal) => (mockSettings[key] !== undefined ? mockSettings[key] : defVal),
        }),
        openTextDocument: async docOrUri => {
            if (docOrUri && typeof docOrUri.content === 'string') return docOrUri;
            const found = mockVscode.workspace.textDocuments.find(d => d.uri?.toString?.() === docOrUri?.toString?.());
            return found || docOrUri;
        },
    },
    window: {
        createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, dispose() {} }),
        showTextDocument: async doc => {
            openedDocs.push(doc);
            return {
                document: doc,
                edit: async fn => {
                    fn({ insert() {}, replace() {} });
                    return true;
                },
            };
        },
    },
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? mockVscode : origLoad.call(this, name, ...args);
};

const { DlpScrubSession } = require('../out/shared/security/dlpScrubber');
const { AutoModelRouter } = require('../out/shared/api/autoModelRouter');
const { NormaHubClient } = require('../out/normahubClient');
const { validateQueryAgainstMetadata } = require('../out/features/run-query/model/querySelfHeal');
const { generateYAxUnitTest } = require('../out/features/yaxunit/model/yaxunitGenerator');
const { parseManagedFormXml, inspectManagedForm } = require('../out/features/managed-forms/model/formInspector');
const { generateSkdSchemaXml } = require('../out/features/skd/model/skdGenerator');
const { inspectSkdSchema } = require('../out/features/skd/model/skdInspector');
const { generateModulePassport } = require('../out/features/module-passport/model/modulePassport');
const { extractAllBslMethods } = require('../out/features/cfe/model/cfeToolkit');
const { PreviewStore, captureRangeTarget } = require('../out/features/apply-code/model/previewStore');
const { formatGitDiffAsJunitXml } = require('../out/features/git-review/model/ciReportFormatters');

async function testDlpHardening() {
    const raw = [
        '<REDACTED_SECRET_1>',
        'Pwd=UnquotedPass#42!;Server=10.1.2.3',
        'HTTP = Новый HTTPСоединение("api.corp", 443, "bot", "HttpSecret!7");',
        'URI = "mongodb+srv://svc:MongoPass99@cluster.corp.local/db";',
        'Click = "clickhouse://analyst:ChPass88@ch.corp:8443/logs";',
        '{"ИНН": "7707083893", "badPan": "4111111111111112", "goodPan": "4111111111111111"}',
    ].join('\n');
    const dlp = new DlpScrubSession({ enabled: true, redactPii: true });
    const scrubbed = dlp.scrub(raw);
    assert.ok(!scrubbed.includes('UnquotedPass#42!'), 'Unquoted Pwd= must be redacted');
    assert.ok(!scrubbed.includes('HttpSecret!7'), 'HTTPСоединение password must be redacted');
    assert.ok(!scrubbed.includes('MongoPass99'), 'mongodb+srv password must be redacted');
    assert.ok(!scrubbed.includes('ChPass88'), 'clickhouse password must be redacted');
    assert.ok(!scrubbed.includes('7707083893'), 'JSON INN must be redacted');
    assert.ok(!scrubbed.includes('4111111111111111'), 'Valid Luhn PAN must be redacted');
    assert.ok(scrubbed.includes('4111111111111112'), 'Invalid Luhn 16-digit ID should not false-positive');
    assert.ok(scrubbed.includes('<REDACTED_SECRET_2>'), 'Collision with existing <REDACTED_SECRET_1> marker avoided');
    assert.equal(dlp.restore(scrubbed), raw, 'DLP restore must be exact even with existing <REDACTED_SECRET_1> text');
    console.log('  ✓ DLP hardening (unquoted pwd, EN/RU HTTPConnection, DB schemes, Luhn PAN, marker collision) passed');
}

function testAutoRouterHardening() {
    AutoModelRouter.reset();
    AutoModelRouter.updateFromNormaCatalog([
        { id: 'deepseek-v4.1-flash-1017', available: true, ttft_ms: 350, tokens_per_second: 125 },
        { id: 'gpt-6-sol', available: true, ttft_ms: 400, tokens_per_second: 25 },
    ]);
    const decision = AutoModelRouter.getBestCachedModel('task');
    // deepseek-v4.1-flash-1017: 350 + (500/125)*1000 = 4350ms vs gpt-6-sol: 400 + (500/25)*1000 = 20400ms
    assert.equal(decision.model, 'deepseek-v4.1-flash-1017');
    assert.equal(decision.estimatedMs, 4350);

    // When catalog only lists models marked unavailable, do NOT expand into unlisted models outside catalog
    AutoModelRouter.reset();
    AutoModelRouter.updateFromNormaCatalog([
        { id: 'gpt-6-sol', available: false, latency_ms: 9000 },
        { id: 'gpt-6.2-sol', available: false, latency_ms: 14000 },
    ]);
    const degradedPick = AutoModelRouter.getBestCachedModel('task');
    assert.ok(['gpt-6-sol', 'gpt-6.2-sol'].includes(degradedPick.model), 'Must stay within cataloged models');
    AutoModelRouter.reset();
    console.log('  ✓ AutoModelRouter ttft+tps synthesis & catalog-bounded selection passed');
}

async function testNormaClientThinkOrderAndAutoRetry() {
    const calls = [];
    const origCompleteOnce = NormaHubClient.completeOnce;
    AutoModelRouter.reset();
    AutoModelRouter.updateFromNormaCatalog([
        { id: 'deepseek-v4.1-flash-1017', available: true, latency_ms: 900 },
        { id: 'claude-opus-5-5', available: true, latency_ms: 1500 },
    ]);
    const origGetApiKey = NormaHubClient.validateBaseUrl;

    try {
        // 1. Streaming -> Attempt 1 fails with retryable 502; Attempt 2 re-resolves auto model -> claude-opus-5-5 (/messages),
        //    falls back to attemptStreaming = false, strips <think> BEFORE restoring DLP, and delivers clean onToken once.
        NormaHubClient.completeOnce = async (_apiKey, url, payloadJson, _maxTokens, _timeoutMs, isStream, opts) => {
            const payload = JSON.parse(payloadJson);
            calls.push({ path: url.pathname, model: payload.model, isStream, hasOnToken: Boolean(opts?.onToken) });
            if (calls.length === 1) {
                const { NormaHubHttpError } = require('../out/shared/api/gatewayErrors');
                throw new NormaHubHttpError(502, 'bad_gateway', 'req-1');
            }
            assert.equal(opts?.onToken, undefined, 'Fallback non-streaming attempt must not receive raw onToken');
            return '<think>secret check <REDACTED_SECRET_1></think>\nPwd="Unquoted#77"';
        };

        const streamedEvents = [];
        const final = await NormaHubClient.complete(
            'nr_hub' + '_fake_never_sent',
            'auto',
            'system',
            'Pwd="Unquoted#77"',
            0.1,
            300,
            {
                retry: { retryUncertain: true, operationTimeoutMs: 10_000 },
                onToken: (d, acc) => streamedEvents.push({ d, acc }),
            }
        );

        assert.equal(calls.length, 2);
        assert.equal(calls[0].model, 'deepseek-v4.1-flash-1017');
        assert.equal(calls[0].path, '/v1/chat/completions');
        assert.equal(calls[1].model, 'claude-opus-5-5', 'Attempt 2 must re-resolve AutoModelRouter after cooldown');
        assert.equal(calls[1].path, '/v1/messages', 'Anthropic endpoint path must update for re-resolved model');
        assert.equal(final, 'Pwd="Unquoted#77"');
        assert.equal(streamedEvents.length, 1, 'Fallback non-stream must emit cleaned final output once to UI stream listener');
        assert.equal(streamedEvents[0].acc, 'Pwd="Unquoted#77"');
        assert.ok(!streamedEvents[0].acc.includes('<think>') && !streamedEvents[0].acc.includes('<REDACTED'));
        console.log('  ✓ NormaHubClient per-attempt AutoModel re-route, <think> before DLP restore, and clean stream fallback passed');
    } finally {
        NormaHubClient.completeOnce = origCompleteOnce;
        NormaHubClient.validateBaseUrl = origGetApiKey;
        AutoModelRouter.reset();
    }
}

function test1CDomainAnalyzers() {
    // 1. QuerySelfHeal: РегистрБухгалтерии + СрезПоследних + optional КАК + balanced parens
    const selfHealCode = `
Процедура Т()
    Запрос.Текст = "ВЫБРАТЬ
    |   Курсы.Курс КАК Курс
    |ИЗ
    |   РегистрСведений.КурсыВалют.СрезПоследних(&Дата, ЗапросПояснение = ""(текст)"") Курсы
    |СОЕДИНЕНИЕ
    |   РегистрБухгалтерии.Управленческий.Остатки(&Дата) КАК БУ
    |ПО БУ.СуммаОстатокДт = 0";
КонецПроцедуры`;
    const qIssues = validateQueryAgainstMetadata(selfHealCode, {
        name: 'UT',
        objects: [
            { kind: 'РегистрСведений', name: 'КурсыВалют', attributes: [], resources: ['Курс'], dimensions: ['Валюта'] },
            { kind: 'РегистрБухгалтерии', name: 'Управленческий', attributes: [], resources: ['Сумма'], dimensions: [] },
        ],
    });
    assert.ok(!qIssues.some(i => i.message.includes('СуммаОстатокДт')), 'РегистрБухгалтерии suffixes must be accepted');
    assert.ok(!qIssues.some(i => i.message.includes('Курс') && i.message.includes('Остаток')), 'СрезПоследних must keep bare resource name');

    // 2. YAxUnit: Знач + defaults + ТранзакцияАктивна
    const yax = generateYAxUnitTest({
        moduleName: 'Документы.Заказ',
        code: 'Процедура Рассчитать(Знач Количество = 1, Коэффициент = 1.5) Экспорт\n\tЗапрос.Выполнить();\nКонецПроцедуры',
    });
    assert.ok(yax.code.includes('Рассчитать(Количество, Коэффициент)'), 'Call must pass bare variable names without Знач or = defaults');
    assert.ok(!yax.code.includes('= 1.5') && !yax.code.includes('Знач '), 'Signature defaults and Знач must be stripped');
    assert.ok(yax.code.includes('Если ТранзакцияАктивна() Тогда'), 'Must guard ОтменитьТранзакцию()');

    // 3. ManagedForms: EDT default namespace + <ManualQuery> + sibling &НаСервере handler + ПриАктивизацииСтроки
    const edtFormXml = `<form:Form xmlns:form="http://g5.1c.ru/v8/dt/form" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <attributes><name>Список</name><valueType><types>DynamicList</types></valueType><extInfo xsi:type="form:DynamicListExtInfo"><manualQuery>true</manualQuery><queryText>ВЫБРАТЬ Ссылка ИЗ Справочник.Номенклатура</queryText></extInfo></attributes>
  <autoCommandBar name="ФормаКоманднаяПанель" id="-1">
    <childItems><button name="КнопкаТест" commandName="Команда1"/></childItems>
  </autoCommandBar>
  <commands><name>Команда1</name><action>ОбработчикНаСервере</action></commands>
</form:Form>`;
    const parsedForm = parseManagedFormXml(edtFormXml);
    assert.ok(parsedForm, 'EDT g5.1c.ru form namespace must parse');
    assert.equal(parsedForm.attributes[0]?.dynamicList?.customQuery, true);
    const formAudit = inspectManagedForm({
        formXml: edtFormXml,
        moduleCode: `&НаСервере\nПроцедура ОбработчикНаСервере()\n\tПомощникНаСервере();\nКонецПроцедуры\n&НаСервере\nПроцедура ПомощникНаСервере()\n\tОбъект.Пометка = Истина;\nКонецПроцедуры\n&НаКлиенте\nПроцедура СписокПриАктивизацииСтроки(Элемент)\n\tПомощникНаСервере();\nКонецПроцедуры`,
    });
    assert.ok(formAudit.issues.some(i => i.code === 'ITS-FORM-001'), 'ManualQuery without MainTable must trigger ITS-FORM-001');
    assert.ok(formAudit.issues.some(i => i.code === 'ITS-FORM-002'), 'Direct server call in ПриАктивизацииСтроки must trigger ITS-FORM-002');
    assert.ok(!formAudit.issues.some(i => i.code === 'ITS-FORM-003' && i.elementOrMethod === 'ОбработчикНаСервере'), 'Sibling &НаСервере helper must prevent false ITS-FORM-003');

    // 4. SKD Generator & Inspector
    const skd = generateSkdSchemaXml({
        title: 'Тест -- коммент',
        queryText: 'ВЫБРАТЬ РАЗРЕШЕННЫЕ РАЗЛИЧНЫЕ ПЕРВЫЕ 10 ИЗ Справочник.Товары',
    });
    assert.ok(!skd.xml.includes('<!--') || !skd.xml.split('<!--')[1].split('-->')[0].includes('--'), 'XML comment cannot contain --');
    const skdInsp = inspectSkdSchema({
        schemaXml: `<DataCompositionSchema>
  <dataSetLink><sourceDataSet>Н1</sourceDataSet><destinationDataSet>Н2</destinationDataSet></dataSetLink>
  <dataSet xsi:type="DataSetQuery"><name>Н1</name><query>ВЫБРАТЬ Т.Счет ИЗ РегистрБухгалтерии.Управленческий.ДвиженияССубконто(&amp;НачалоПериода, &amp;КонецПериода, Счет = &amp;СчетОсновной) КАК Т</query></dataSet>
</DataCompositionSchema>`,
    });
    assert.equal(skdInsp.dataSetsCount, 1);

    // 5. ModulePassport: Mermaid escaping + Асинх + ПланСчетов
    const passport = generateModulePassport({
        moduleName: 'Док`["test"];\n',
        code: 'Асинх Процедура Загрузить()\n\tЗапрос.Текст = "ВЫБРАТЬ Ссылка ИЗ ПланСчетов.Хозрасчетный";\nКонецПроцедуры',
    });
    assert.ok(passport.report.includes('- Асинх Процедура `Загрузить()`'));
    assert.ok(passport.queriedTables.includes('ПланСчетов.Хозрасчетный'));
    const mermaidBody = passport.mermaidDiagram.split('\n').slice(1, -1).join('\n');
    assert.ok(!mermaidBody.includes('`') && !mermaidBody.includes('\n' + 'Док'));

    // 6. CfeToolkit: &НаКлиентеНаСервере + parameterized custom annotation
    const methods = extractAllBslMethods(
        `&МояАннотация("x")\n&НаКлиентеНаСервере\nПроцедура ВыполнитьДействие() Экспорт\nКонецПроцедуры`
    );
    assert.equal(methods.length, 1);
    assert.equal(methods[0].compilationDirective, '&НаКлиентеНаСервере');
    console.log('  ✓ 1C domain analyzers (SelfHeal, YAxUnit, ManagedForms, SKD, Passport, CFE) passed');
}

async function testPreviewStoreAndJunit() {
    const store = new PreviewStore();
    const docText = 'Процедура А()\nКонецПроцедуры';
    const doc = {
        uri: { toString: () => 'file:///tmp/Test.bsl', fsPath: '/tmp/Test.bsl', scheme: 'file' },
        fileName: '/tmp/Test.bsl',
        languageId: 'bsl',
        version: 1,
        isClosed: false,
        getText: () => docText,
        offsetAt: pos => (pos.line === 0 ? pos.character : docText.indexOf('\n') + 1 + pos.character),
        positionAt: offset => {
            const nl = docText.indexOf('\n');
            return offset <= nl ? new mockVscode.Position(0, offset) : new mockVscode.Position(1, offset - nl - 1);
        },
    };
    const target = captureRangeTarget(doc, new mockVscode.Range(new mockVscode.Position(0, 0), new mockVscode.Position(1, 14)));
    mockVscode.workspace.textDocuments = [doc];
    const meta = store.add('Процедура Б()\nКонецПроцедуры', 'bsl', target);
    await store.apply(meta.previewId);
    await store.open(meta.previewId);
    assert.equal(openedDocs.at(-1).content, 'Процедура Б()\nКонецПроцедуры', 'open(id) must work after apply(id)');
    await assert.rejects(() => store.apply(meta.previewId), /уже применён/);

    const junit = formatGitDiffAsJunitXml({
        filesReviewed: 1,
        linesAdded: 3,
        issues: [{ rule: 'ITS-PERF-001', severity: 'error', line: 5, file: 'a & b <c>', message: 'Запрос в цикле', suggestion: 'Вынесите запрос' }],
    });
    assert.ok(junit.startsWith('<?xml version="1.0"') && junit.includes('failures="1"') && junit.includes('&amp;'));
    console.log('  ✓ PreviewStore open-after-apply + JUnit CI formatter passed');
}

async function main() {
    console.log('Running Phase A audit regressions test suite...');
    await testDlpHardening();
    testAutoRouterHardening();
    await testNormaClientThinkOrderAndAutoRetry();
    test1CDomainAnalyzers();
    await testPreviewStoreAndJunit();
    console.log('ALL PHASE A AUDIT REGRESSIONS PASSED');
}

main().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
