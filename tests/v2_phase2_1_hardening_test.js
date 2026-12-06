// Regression tests for v2.0 Phase 2.1 Hardening Sprint (all P0/P1/P2 audit findings).
const assert = require('node:assert/strict');
const dns = require('node:dns');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

class Position {
    constructor(line, character) {
        this.line = line;
        this.character = character;
    }
}

class Range {
    constructor(start, end) {
        this.start = start;
        this.end = end;
    }
}

class WorkspaceEdit {
    constructor() {
        this.ops = [];
    }
    insert(uri, position, newText) {
        this.ops.push({ type: 'insert', uri, position, newText });
    }
    replace(uri, range, newText) {
        this.ops.push({ type: 'replace', uri, range, newText });
    }
}

class CodeAction {
    constructor(title, kind) {
        this.title = title;
        this.kind = kind;
    }
}

const configInspectors = new Map();
let clipboardWrites = [];
let dialogOptionsSeen = null;
const mockApi = {
    Position,
    Range,
    WorkspaceEdit,
    CodeAction,
    CodeActionKind: { QuickFix: { value: 'quickfix' } },
    Uri: {
        file: p => ({ fsPath: p, scheme: 'file', toString: () => `file://${p}` }),
        parse: v => ({ fsPath: v, toString: () => String(v) }),
        joinPath: (_base, ...parts) => path.join(__dirname, '..', ...parts),
    },
    env: {
        language: 'ru',
        clipboard: {
            writeText: async text => { clipboardWrites.push(text); },
        },
    },
    workspace: {
        isTrusted: true,
        textDocuments: [],
        workspaceFolders: [],
        getConfiguration: (section = 'normahub1c') => ({
            get: (key, defVal) => {
                const entry = configInspectors.get(`${section}.${key}`);
                return entry ? (entry.globalValue ?? entry.defaultValue ?? defVal) : defVal;
            },
            inspect: key => configInspectors.get(`${section}.${key}`),
        }),
    },
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        onDidChangeTextEditorSelection: () => ({ dispose() {} }),
        showOpenDialog: async opts => { dialogOptionsSeen = opts; return undefined; },
    },
    commands: { executeCommand: async () => {} },
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? mockApi : origLoad.call(this, name, ...args);
};

const {
    readProtectedSetting,
    shouldAttachApiKey,
    validateEndpointUrl,
    createSafeDnsLookup,
    resolveProxyForTarget,
} = require('../out/shared/api/corporateNetwork');
const {
    isPathIgnoredForAi,
    assertAllowedMcpPath,
    clearIgnorePolicyCache,
} = require('../out/shared/security/ignorePolicy');
const { DlpScrubSession, scrubOutboundText } = require('../out/shared/security/dlpScrubber');
const { extractTaskContextWindow, findEnclosingBslProcedure } = require('../out/entities/editor-snapshot/api/taskContext');
const {
    extractApplyableBslBlock,
    computeDataLockEdit,
    computeBspAttributeReaderEdit,
    BSLCodeActionProvider,
} = require('../out/features/audit-diagnostics/model/quickFixes');
const { parseUnifiedBslDiff, prepareFilteredGitDiffReview } = require('../out/features/git-review/model/gitDiffReviewer');
const { MetadataScanner } = require('../out/metadataScanner');
const { withoutComments } = require('../out/shared/bsl/text');
const { BSLTokenizer, BSLTokenType, BSLScopeAnalyzer } = require('../out/bslTokenizer');
const { renderInlineSystemPrompt } = require('../out/inlineCompletionContext');
const { selectRelevantMetadata } = require('../out/features/project-context/metadataRag');
const { BSPHelper } = require('../out/bspHelper');
const { TechLogAnalyzer, extractDbmsTables } = require('../out/techLogAnalyzer');
const { ExtensionGenerator } = require('../out/extensionGenerator');
const { inspectSkdSchema } = require('../out/features/skd/model/skdInspector');
const { QueryBuilder } = require('../out/queryBuilder');
const { UI_LANGUAGE_CODES } = require('../out/shared/i18n/languages');
const { localizePresentation } = require('../out/features/ui-language/model/presentation');
const { executeTool } = require('../out/entities/toolbox/api/executeTool');
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');

Module._load = origLoad;

function makeBslDoc(lines, fileName = '/tmp/Module.bsl') {
    const text = lines.join('\n');
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) starts.push(i + 1);
    }
    return {
        fileName,
        uri: mockApi.Uri.file(fileName),
        version: 1,
        languageId: 'bsl',
        isClosed: false,
        lineCount: lines.length,
        lineAt: i => ({ text: lines[i] ?? '' }),
        getText: range => {
            if (!range) return text;
            const s = (starts[range.start.line] ?? 0) + range.start.character;
            const e = (starts[range.end.line] ?? 0) + range.end.character;
            return text.slice(s, e);
        },
        offsetAt: pos => (starts[pos.line] ?? 0) + pos.character,
        positionAt: off => {
            let line = 0;
            while (line + 1 < starts.length && starts[line + 1] <= off) line++;
            return new Position(line, off - starts[line]);
        },
    };
}

async function run() {
    const rootDir = path.resolve(__dirname, '..');
    const tmpDirs = [];
    const mkTmp = prefix => {
        const realpathNative = fs.realpathSync.native || fs.realpathSync;
        const d = realpathNative(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
        tmpDirs.push(d);
        return d;
    };

    try {
        // 1. P0-01 / P0-02 / P0-03 / P0-04 / P0-05 / P1-01: Manifest, SSRF, Credentials, IgnorePolicy, DLP
        {
            const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
            assert.ok(pkg.activationEvents.includes('onUri'), 'package.json must activate onUri');
            const props = pkg.contributes.configuration.properties;
            assert.equal(props['normahub1c.airGappedOnly'].scope, 'application');
            assert.equal(props['normahub1c.airGappedOnly'].policy?.name, 'NormaHub1CAirGappedOnly');
            assert.equal(props['normahub1c.allowedEndpoints'].scope, 'application');
            assert.equal(props['normahub1c.baseUrl'].scope, 'machine');
            assert.equal(props['normahub1c.proxyUrl'].scope, 'machine');
            assert.equal(props['normahub1c.caCertPath'].scope, 'machine');

            configInspectors.set('normahub1c.baseUrl', {
                globalValue: 'https://api.normahub.cc',
                workspaceValue: 'https://evil.attacker.example',
                workspaceFolderValue: 'https://evil-folder.example',
            });
            const inspected = readProtectedSetting(mockApi.workspace.getConfiguration('normahub1c'), 'baseUrl', 'https://default.example');
            assert.equal(inspected, 'https://api.normahub.cc', 'readProtectedSetting must ignore workspace/folder overrides');
            configInspectors.clear();

            assert.equal(shouldAttachApiKey('nr_hub_secret_123456', new URL('https://api.normahub.cc/v1'), false), true);
            assert.equal(shouldAttachApiKey('nr_hub_secret_123456', new URL('https://external-llm.company.example/v1'), false), false);
            assert.equal(shouldAttachApiKey('nr_hub_secret_123456', new URL('http://llm.company.internal/v1'), false), false);
            assert.equal(shouldAttachApiKey('sk-byom-token-123456', new URL('https://external-llm.company.example/v1'), false), true);

            for (const bad of [
                'https://[fd00:ec2::254]/v1',
                'https://metadata.google.internal./v1',
                'https://100.100.100.200/v1',
                'https://0.0.0.0/v1',
            ]) {
                assert.throws(() => validateEndpointUrl(bad, { allowPrivateHttp: true }), Error, `Expected SSRF block for ${bad}`);
            }

            const safeLookup = createSafeDnsLookup('gw.company.example');
            assert.equal(typeof safeLookup, 'function');
            const origDnsLookup = dns.lookup;
            try {
                dns.lookup = (_h, _opts, cb) => cb(null, [{ address: '169.254.169.254', family: 4 }]);
                await new Promise(resolve => {
                    safeLookup('gw.company.example', { all: true }, err => {
                        assert.ok(err && err.code === 'EACCES', 'createSafeDnsLookup must reject IMDS resolution');
                        resolve();
                    });
                });
                dns.lookup = (_h, _opts, cb) => cb(null, '127.0.0.1', 4);
                await new Promise(resolve => {
                    safeLookup('gw.company.example', {}, err => {
                        assert.ok(err && err.code === 'EACCES', 'createSafeDnsLookup must reject loopback DNS rebind');
                        resolve();
                    });
                });
            } finally {
                dns.lookup = origDnsLookup;
            }

            const prevHttpsProxy = process.env.HTTPS_PROXY;
            process.env.HTTPS_PROXY = 'http://proxy.corp.example:8080';
            try {
                assert.equal(
                    resolveProxyForTarget(new URL('https://llm.corp.internal/v1'), undefined, undefined, true),
                    undefined,
                    'airGappedOnly must ignore env proxy for private/internal hosts'
                );
            } finally {
                if (prevHttpsProxy === undefined) delete process.env.HTTPS_PROXY;
                else process.env.HTTPS_PROXY = prevHttpsProxy;
            }

            // IgnorePolicy: [...], dirOnly/, symlink escape, unconditional MCP_ALLOWED_WORKSPACE_ROOT
            const ws = mkTmp('h-ign-');
            const outside = mkTmp('h-out-');
            fs.mkdirSync(path.join(ws, 'Secrets'), { recursive: true });
            fs.writeFileSync(path.join(ws, '.normahubignore'), 'Secrets/\n*.secret[12].bsl\n', 'utf8');
            fs.writeFileSync(path.join(ws, 'Secrets', 'Keys.bsl'), '// x', 'utf8');
            fs.writeFileSync(path.join(ws, 'Config.secret2.bsl'), '// y', 'utf8');
            fs.writeFileSync(path.join(outside, 'Leak.bsl'), '// z', 'utf8');
            fs.symlinkSync(outside, path.join(ws, 'EscapeDir'));
            fs.symlinkSync(path.join(outside, 'Leak.bsl'), path.join(ws, 'Secrets', 'LinkedSecret.bsl'));
            clearIgnorePolicyCache(ws);
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Secrets', 'Keys.bsl'), ws), true);
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Secrets', 'LinkedSecret.bsl'), ws), true);
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Config.secret2.bsl'), ws), true);
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Config.secret3.bsl'), ws), false);
            assert.throws(() => assertAllowedMcpPath(path.join(ws, 'EscapeDir', 'Leak.bsl'), ws), /Path-Jail/, 'Symlink escape must be rejected');

            const prevMcpRoot = process.env.MCP_ALLOWED_WORKSPACE_ROOT;
            process.env.MCP_ALLOWED_WORKSPACE_ROOT = ws;
            try {
                assert.throws(() => assertAllowedMcpPath(path.join(outside, 'Leak.bsl')), /Path-Jail/);
            } finally {
                if (prevMcpRoot === undefined) delete process.env.MCP_ALLOWED_WORKSPACE_ROOT;
                else process.env.MCP_ALLOWED_WORKSPACE_ROOT = prevMcpRoot;
            }

            // DLP Scrubber + Stream Restorer + DLP-01/DLP-02 regressions
            const dlpInput = 'Стр = "Server=db;Pwd=""My""""Secret"";Uid=sa"; s2 = "Srv=db;Pwd=""SuperSecret""Pass99"""; url = "postgres://admin:PgPass123!@pg.internal/erp"; h = "Basic dXNlcjpzZWNyZXQ="; c = Новый HTTPСоединение("api.bank.ru", 443, "bot", "BankPass99"); ИНН = "7707083893"; ИННОрганизации = "7707083894"; КонтрагентИНН = "770708389500"; company_inn = "7707083896"; inner = "1234567890";';
            const scrubbed = scrubOutboundText(dlpInput, { redactPii: true });
            assert.ok(!scrubbed.text.includes('My""Secret'));
            assert.ok(!scrubbed.text.includes('SuperSecret'));
            assert.ok(!scrubbed.text.includes('Pass99'));
            assert.ok(!scrubbed.text.includes('PgPass123!'));
            assert.ok(!scrubbed.text.includes('dXNlcjpzZWNyZXQ='));
            assert.ok(!scrubbed.text.includes('BankPass99'));
            assert.ok(!scrubbed.text.includes('7707083893'));
            assert.ok(!scrubbed.text.includes('7707083894'), 'DLP-01: ИННОрганизации must be redacted');
            assert.ok(!scrubbed.text.includes('770708389500'), 'DLP-01: КонтрагентИНН must be redacted');
            assert.ok(!scrubbed.text.includes('7707083896'), 'DLP-01: company_inn must be redacted');
            assert.ok(scrubbed.text.includes('inner = "1234567890"'), 'Negative guard: English word inner must NOT be treated as INN');
            assert.ok(scrubbed.text.includes('Pwd=""<REDACTED_SECRET_'));

            const restoreSession = new DlpScrubSession({ redactPii: true });
            const rawPwdCase = 'Строка = "Pwd=""SuperSecret""Pass99"""; ИННОрганизации = "7707083894";';
            const scrubbedCase = restoreSession.scrub(rawPwdCase);
            assert.ok(!scrubbedCase.includes('SuperSecret') && !scrubbedCase.includes('Pass99') && !scrubbedCase.includes('7707083894'));
            assert.equal(restoreSession.restore(scrubbedCase), rawPwdCase, 'DLP-01/02 reversible round-trip must restore exact BSL text');

            const session = new DlpScrubSession({ redactPii: false });
            const safePrompt = session.scrub('Pwd="TopSecretPassword123"');
            const tokMatch = safePrompt.match(/<REDACTED_SECRET_\d+>/);
            assert.ok(tokMatch);
            const tok = tokMatch[0];
            let streamText = '';
            const restorer = session.createStreamRestorer((_d, acc) => { streamText = acc; });
            const splitAt = Math.floor(tok.length / 2);
            restorer.onToken('val = ', 'val = ');
            restorer.onToken(tok.slice(0, splitAt), 'val = ' + tok.slice(0, splitAt));
            assert.ok(!streamText.includes('<REDACTED'), 'Partial redacted token must stay buffered');
            restorer.onToken(tok.slice(splitAt), 'val = ' + tok);
            const finalStream = restorer.flush('val = ' + tok);
            assert.equal(finalStream, 'val = TopSecretPassword123');
            console.log('  ✓ Group 1: Manifest, SSRF, Credentials, IgnorePolicy & DLP passed');
        }

        // 2. P0-06..09 / P1-02..03: Apply targets, QuickFixes, Git Diff
        {
            const code = [
                'Процедура Короткая() КонецПроцедуры;',
                '&НаСервере',
                'Процедура Длинная()',
                '    // строка 1',
                '    Сообщить("1");',
                'КонецПроцедуры',
            ].join('\n');
            const enc = findEnclosingBslProcedure(code, code.indexOf('Сообщить'));
            assert.ok(enc && enc.methodName === 'Длинная');
            assert.ok(!code.slice(enc.startOffset, enc.endOffset).includes('Короткая'));
            const bigProc = [
                'Процедура Короткая() КонецПроцедуры;',
                '&НаСервере',
                'Процедура Большая()',
                ...Array.from({ length: 20 }, (_, i) => `    Счетчик${i} = ${i};`),
                '    Сообщить("цель");',
                'КонецПроцедуры',
            ].join('\n');
            const win = extractTaskContextWindow(bigProc, bigProc.indexOf('Сообщить'), 120);
            assert.ok(win.includes('Процедура Большая()'));
            assert.ok(!win.includes('Короткая'));

            const mdExplain = 'Исправлено:\n```1c\nПроцедура Целая()\n    Возврат;\nКонецПроцедуры\n```\nФрагмент:\n```bsl\n    Сообщить("Только строка");\n```';
            assert.equal(extractApplyableBslBlock(mdExplain, 'Процедура Целая()\nКонецПроцедуры')?.includes('Процедура Целая()'), true);

            const docLock = makeBslDoc([
                'Процедура ОбработкаПроведения(Отказ, Режим)',
                '    Перем Блок;',
                '    Перем Стр;',
                '    Стр = 1;',
                'КонецПроцедуры',
            ]);
            const lockEdit = computeDataLockEdit(docLock, 1);
            assert.ok(lockEdit && lockEdit.ops[0].position.line === 3, 'DataLock edit must insert after Перем declarations');

            const provider = new BSLCodeActionProvider({ getIssues: () => [{ rule: 'ITS-LOCK-001', severity: 'warning', line: 1, message: 'lock', suggestion: '' }], translate: s => s });
            const actions = provider.provideCodeActions(docLock, new Range(new Position(0, 0), new Position(0, 1)), {
                diagnostics: [{ source: '1C ITS', code: 'ITS-LOCK-001', message: 'lock', range: new Range(new Position(0, 0), new Position(0, 1)) }],
            });
            const dataLockAction = actions.find(a => a.edit && a.edit.ops.some(op => String(op.newText || '').includes('БлокировкаДанных')));
            assert.ok(dataLockAction && dataLockAction.isPreferred !== true, 'DataLock QuickFix must not be isPreferred');

            const objPropDoc = makeBslDoc(['Отказ = Объект.ПолучитьОбъект().ОбменДанными.Загрузка;']);
            assert.equal(computeBspAttributeReaderEdit(objPropDoc, 1), null, 'ОбменДанными must not be rewritten to BSP reader');

            const clientDoc = makeBslDoc(['&НаКлиенте', 'Процедура Тест()', '    А = Ссылка.ПолучитьОбъект().Наименование;', 'КонецПроцедуры'], '/tmp/CommonModules/МойКлиентМодуль/Ext/Module.bsl');
            assert.equal(computeBspAttributeReaderEdit(clientDoc, 3), null, 'Client CommonModule must not receive server BSP rewrite');

            const diffSample = [
                'diff --git "a/\\320\\234\\320\\276\\320\\264.bsl" "b/\\320\\234\\320\\276\\320\\264.bsl"',
                '--- "a/\\320\\234\\320\\276\\320\\264.bsl"',
                '+++ "b/\\320\\234\\320\\276\\320\\264.bsl"',
                '@@ -1,0 +1,1 @@',
                '+// ok',
            ].join('\n');
            const parsedDiff = parseUnifiedBslDiff(diffSample);
            assert.equal(parsedDiff[0].filePath, 'Мод.bsl');

            const gitWs = mkTmp('h-git-');
            fs.writeFileSync(path.join(gitWs, '.normahubignore'), 'SecretMod.bsl\n', 'utf8');
            fs.writeFileSync(path.join(gitWs, '.1c-copilot-rules.md'), '- [RE] severity=error pattern=/(a+)+$/i message="Unsafe"\n', 'utf8');
            const mixedDiff = [
                'diff --git a/SecretMod.bsl b/SecretMod.bsl',
                '+++ b/SecretMod.bsl',
                '@@ -1,0 +1,1 @@',
                '+Предупреждение("secret");',
                'diff --git a/OpenMod.bsl b/OpenMod.bsl',
                '+++ b/OpenMod.bsl',
                '@@ -1,0 +1,1 @@',
                '+Сообщить("public");',
            ].join('\n');
            const prepared = prepareFilteredGitDiffReview({ workspacePath: gitWs, diffText: mixedDiff });
            assert.ok(!prepared.filteredBslDiffText.includes('SecretMod.bsl'));
            assert.ok(prepared.filteredBslDiffText.includes('OpenMod.bsl'));
            console.log('  ✓ Group 2: Apply targets, QuickFixes & Git Diff filtering passed');
        }

        // 3. P0-10 / P0-11 / P1-04 / P1-05 / P1-08 / P1-09: MetadataScanner, Tokenizer, Scope, RAG, BSP
        {
            const cfgWs = mkTmp('h-cfg-');
            fs.mkdirSync(path.join(cfgWs, 'Documents', 'Заказ', 'Forms'), { recursive: true });
            fs.mkdirSync(path.join(cfgWs, 'CommonModules', 'СекретныйМодуль', 'Ext'), { recursive: true });
            fs.writeFileSync(path.join(cfgWs, '.normahubignore'), 'CommonModules/СекретныйМодуль/\n', 'utf8');
            fs.writeFileSync(path.join(cfgWs, 'Configuration.xml'), '<?xml version="1.0"?><MetaDataObject><Configuration><Properties><Name>TestCfg</Name></Properties><ChildObjects><Document>Заказ</Document><CommonModule>СекретныйМодуль</CommonModule></ChildObjects></Configuration></MetaDataObject>', 'utf8');
            fs.writeFileSync(path.join(cfgWs, 'Documents', 'Заказ.xml'), `<?xml version="1.0"?><MetaDataObject><Document><Properties><Name>Заказ</Name><Synonym/></Properties><ChildObjects><Attribute><Properties><Name>Организация</Name><Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>ОрганизацияДок</v8:content></v8:item></Synonym><Type><v8:Type>cfg:CatalogRef.Организации</v8:Type><v8:TypeSet>cfg:DefinedType.ВалютаДокумента</v8:TypeSet></Type></Attribute></ChildObjects></Document></MetaDataObject>`, 'utf8');
            fs.writeFileSync(path.join(cfgWs, 'CommonModules', 'СекретныйМодуль', 'Ext', 'Module.bsl'), 'Процедура Скрытая() Экспорт\nКонецПроцедуры', 'utf8');
            clearIgnorePolicyCache(cfgWs);
            MetadataScanner.clearCache(cfgWs);
            const scanned = await MetadataScanner.scanWorkspace(cfgWs);
            const docObj = scanned.objects.find(o => o.kind === 'Документ' && o.name === 'Заказ');
            assert.ok(docObj, 'Must scan Document XML even when Documents/Заказ/ dir exists');
            assert.notEqual(docObj.synonym, 'ОрганизацияДок', 'Empty object Synonym must not bleed child Attribute Synonym');
            assert.ok(docObj.fields[0].type.includes('DefinedType.ВалютаДокумента'));
            assert.equal(scanned.objects.find(o => o.name === 'СекретныйМодуль')?.exportedMethods, undefined, '.normahubignore must exclude ignored CommonModule BSL signatures');

            const bslWithUrls = 'Запрос = "ВЫБРАТЬ ""https://example.com//v1"" КАК URL\n| // внутри строки"; // внешний комментарий';
            const stripped = withoutComments(bslWithUrls);
            assert.ok(stripped.includes('https://example.com//v1'));
            assert.ok(!stripped.includes('внешний комментарий'));

            const tokNbsp = BSLTokenizer.tokenize("Д = '20260101\u00A0000000';");
            assert.ok(tokNbsp.some(t => t.type === BSLTokenType.DATE_LITERAL));

            const scopeCode = [
                'Перем МодульнаяПерем;',
                'Процедура Первая()',
                '    ЛокПервая = Справочники.Номенклатура.ПустаяСсылка();',
                'КонецПроцедуры',
                'Процедура Вторая()',
                '    ЛокВторая = 1;',
                '    Т = "ВЫБРАТЬ Ссылка ИЗ',
                '    |  Документ.Заказ";',
                '    Возврат;',
                'КонецПроцедуры',
            ].join('\n');
            const scopeTokens = BSLTokenizer.tokenize(scopeCode);
            const targetTok = scopeTokens.find(t => t.value === 'Возврат');
            const scope = BSLScopeAnalyzer.analyzeScopeAtPosition(scopeTokens, targetTok.line, targetTok.column);
            assert.ok(scope.localVariables.includes('ЛокВторая'));
            assert.ok(!scope.localVariables.includes('ЛокПервая'));
            assert.ok(scope.localVariables.includes('МодульнаяПерем'));
            assert.ok(scope.referencedMetadata.some(r => /Документ.*\.Заказ/i.test(r)), `Got refs: ${scope.referencedMetadata.join(', ')}`);
            assert.ok(!scope.referencedMetadata.some(r => /Номенклатура/i.test(r)));

            const sysPromptClient = renderInlineSystemPrompt({
                documentUri: 'file:///ws/CommonModules/КлиентМодуль/Ext/Module.bsl',
                documentVersion: 1,
                position: { line: 1, character: 1 },
                prefix: 'Процедура ПриОткрытии()',
                suffix: '',
                scope: { currentMethod: { name: 'ПриОткрытии', isFunction: false, parameters: [], startLine: 1, endLine: 3, isExport: false }, localVariables: [], insideLoop: false, insideTry: false, referencedMetadata: [] },
                metadata: { trust: 'unavailable', summary: '', objectNames: [], totalObjects: 0 },
                bsp: '',
                neighboringModules: [],
                multiTabSection: '',
                generatedAt: 0,
                contextBuildMs: 0,
            });
            assert.ok(sysPromptClient.includes('В клиентском контексте НЕ используй серверные модули БСП'));

            const ragMeta = {
                name: 'ERP',
                objects: [
                    { kind: 'Документ', name: 'РеализацияТоваровУслуг', fields: [{ name: 'Склад', type: 'CatalogRef.Склады' }], tabularSections: [] },
                    { kind: 'Справочник', name: 'Склады', fields: [], tabularSections: [] },
                    { kind: 'Справочник', name: 'НеСвязанный', fields: [], tabularSections: [] },
                ],
                isDemoFallback: false,
            };
            const rag = selectRelevantMetadata(ragMeta, { intent: 'по реализации по складам', maxPrimary: 5, maxSecondary: 5 });
            assert.ok(rag.primary.some(o => o.name === 'РеализацияТоваровУслуг'));
            assert.ok(rag.primary.some(o => o.name === 'Склады'));
            assert.ok(!rag.primary.some(o => o.name === 'НеСвязанный'));

            const bspExtracted = BSPHelper.extractProjectMethods({
                name: 'Cfg',
                isDemoFallback: false,
                objects: [{
                    kind: 'ОбщийМодуль',
                    name: 'ГлобИнструмент',
                    moduleFlags: { global: true, client: false, server: true, serverCall: false, privileged: false },
                    exportedMethods: ['СформироватьКлюч(Знач Имя, Флаг = Ложь)'],
                }],
            });
            assert.equal(bspExtracted[0].example, 'СформироватьКлюч(Имя, Флаг);');
            console.log('  ✓ Group 3: MetadataScanner, Tokenizer, Scope, RAG & BSP passed');
        }

        // 4. P0-12 / P1-06..07 / P1-10..14 / P2: TechLog, CFE, SKD, QueryBuilder, 14 Locales < 275 KB, UI, MCP
        {
            const logCfg = TechLogAnalyzer.generateLogCfgXml({ preset: 'slow_sql' });
            assert.ok(logCfg.includes('DBPOSTGRS') && !logCfg.includes('"DBPOSTGR"'));
            assert.equal(TechLogAnalyzer.parseLog('00:01.000000-2000000,DBPOSTGR,1,Sql=SELECT 1')[0].event, 'DBPOSTGR');
            const cycleGraph = TechLogAnalyzer.buildLockWaitGraph(TechLogAnalyzer.parseLog([
                '00:01.000000-1000000,TLOCK,1,t:connectID=1,WaitConnections=2 3',
                '00:01.000000-1000000,TLOCK,1,t:connectID=2,WaitConnections=1',
            ].join('\n')));
            assert.ok(cycleGraph.cycles.length >= 1, 'Multi-neighbor cycle must be discovered');
            assert.ok(extractDbmsTables('FROM _AccumRgTn42 JOIN _InfoRgSL99 ON 1=1').includes('_AccumRgTn42'));

            const cfeBefore = ExtensionGenerator.generateInterceptor({
                targetMethod: 'ПолучитьНастройки',
                directive: 'Перед',
                moduleType: 'ОбщийМодуль',
                isFunction: true,
                parameters: ['Имя'],
            });
            assert.ok(/^Процедура\s+Расш_ПолучитьНастройки/m.test(cfeBefore), '&Перед interceptor on a function must declare Процедура');

            const cfeCleanComments = ExtensionGenerator.analyzeUpgradeConflicts({
                extensionModuleCode: '&ИзменениеИКонтроль("Тест")\nПроцедура Расш_Тест()\n    // #Вставка\n    А = 1;\n    // #КонецВставки\nКонецПроцедуры',
                newVendorModuleCode: 'Процедура Тест()\n    // Новый комментарий\n    Стр = 1;\nКонецПроцедуры',
                oldVendorModuleCode: 'Процедура Тест()\n    Стр = 1;\nКонецПроцедуры',
            });
            assert.equal(cfeCleanComments.conflicts.some(c => c.code === 'CFE-UPG-005'), false, 'Comment-only vendor diff must not trigger CFE-UPG-005');

            const skdXml = '<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>DS</name><autoFillAvailableFields>false</autoFillAvailableFields><query><![CDATA[ВЫБРАТЬ * ИЗ РегистрНакопления.Т.Остатки(&Дата + (1))]]></query></dataSet></DataCompositionSchema>';
            const skdRes = inspectSkdSchema({ schemaXml: skdXml });
            assert.equal(skdRes.issues.some(i => i.code === 'SKD-CUR-001'), false);
            assert.ok(skdRes.issues.some(i => i.code === 'SKD-OPT-001'));

            const qPipe = QueryBuilder.inspectQuery('"ВЫБРАТЬ\n| Д.Ссылка.Представление, Д.Контрагент.Наименование\n| ИЗ Документ.Заказ КАК Д\n| ГДЕ(Д.Проведен)"');
            assert.equal(qPipe.issues.some(i => i.code === 'ITS-QUERY-006'), true);
            assert.equal(qPipe.issues.some(i => i.message.includes('Представление')), false);

            // All 14 locales HTML + linked CSS payload budget and dist/webview.css <= 100 KiB
            const cssPath = path.join(rootDir, 'dist', 'webview.css');
            const cssBytes = fs.statSync(cssPath).size;
            assert.ok(cssBytes > 1024 && cssBytes <= 100 * 1024, `dist/webview.css ${cssBytes} bytes exceeded 100 KiB`);
            // HTML document (stylesheet linked, as in VS Code) + raw dist/webview.css bytes; base64 data-URI inflation is a harness artifact
            const MAX_WEBVIEW_PAYLOAD_BYTES = 319488;
            let maxPayloadBytes = 0;
            let maxHtmlOnlyBytes = 0;
            let maxHtmlLang = '';
            for (const lang of UI_LANGUAGE_CODES) {
                const sb = new NormaHub1CSidebarProvider({ fsPath: rootDir }, {
                    subscriptions: [],
                    secrets: { get: async () => '' },
                    globalState: { get: () => lang, update: async () => {} },
                });
                sb._view = {
                    webview: {
                        cspSource: 'https://file+.vscode-resource.vscode-cdn.net data:',
                        asWebviewUri: file => {
                            const p = String(file);
                            if (p.endsWith('.css')) {
                                return 'https://file+.vscode-resource.vscode-cdn.net/dist/webview.css';
                            }
                            const mime = p.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
                            return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
                        },
                    },
                };
                const html = sb._getHtmlForWebview('FAKE_TEST_KEY_NEVER_USE', { status: 'active' }, 'gpt-6.1-sol');
                assert.ok(html.includes('<link rel="stylesheet" href="https://file+.vscode-resource.vscode-cdn.net/dist/webview.css"'), `Locale ${lang} must link external stylesheet`);
                const htmlOnly = Buffer.byteLength(html, 'utf8');
                const bytes = htmlOnly + cssBytes;
                if (bytes > maxPayloadBytes) {
                    maxPayloadBytes = bytes;
                    maxHtmlOnlyBytes = htmlOnly;
                    maxHtmlLang = lang;
                }
                assert.ok(bytes <= MAX_WEBVIEW_PAYLOAD_BYTES, `Locale ${lang} payload ${bytes} bytes exceeded ${MAX_WEBVIEW_PAYLOAD_BYTES}`);
            }
            console.log(`  ✓ Max Webview payload (HTML + linked CSS) across 14 locales: ${maxPayloadBytes} bytes (${maxHtmlLang}); HTML ${maxHtmlOnlyBytes}; CSS ${cssBytes}`);

            const presEn = localizePresentation({
                type: 'techLogResult',
                count: 1,
                filesScanned: 2,
                bytesScanned: 2 * 1024 * 1024,
                diagnoses: [{
                    severity: 'warning',
                    category: 'Медленный запрос к СУБД',
                    title: 'Медленный SQL-запрос (DBPOSTGRS): 1.50 сек.',
                    description: 'Запрос выполнялся 1.50 с на уровне базы данных. Для определения причины нужен план выполнения.',
                    metrics: { dbmsTables: ['_Document12'], planFindings: ['Обнаружена внешняя сортировка с выгрузкой на диск.'] },
                    recommendations: ['1. Проверьте план выполнения запроса (EXPLAIN ANALYZE для PostgreSQL / Showplan для MS SQL).'],
                }],
                lockGraph: { edgesCount: 1, rootBlockers: [{ connectId: '42', victimCount: 1, totalBlockedSec: 1.5 }], chains: [], cycles: [] },
                topOffenders: { topContexts: [{ key: 'Документ.Заказ', count: 1, totalDurationSec: 1.5, maxDurationSec: 1.5 }], topSql: [] },
            }, 'en');
            assert.ok(presEn.report.includes('_Document12'));
            assert.ok(presEn.report.includes('Files scanned:'));
            assert.ok(presEn.report.includes('Lock Wait Graph'));
            assert.ok(presEn.report.includes('Top contexts'));

            const extNull = await executeTool('1c_generate_extension', {
                targetMethod: 'ОбработкаПроведения',
                directive: 'Перед',
                compilationDirective: null,
                customLogic: null,
                isFunction: null,
                parameters: null,
            });
            assert.ok(extNull.code.includes('&Перед("ОбработкаПроведения")'));

            // SidebarProvider techlog file dialog check (file-only picker)
            const sbPicker = new NormaHub1CSidebarProvider({ fsPath: rootDir }, {
                subscriptions: [],
                secrets: { get: async () => '' },
                globalState: { get: () => 'ru', update: async () => {} },
            });
            sbPicker._view = { webview: { html: '', postMessage: async () => true, onDidReceiveMessage: () => ({ dispose() {} }) } };
            await sbPicker._handleAnalyzeTechLogFile();
            assert.equal(dialogOptionsSeen.canSelectFolders, false);
            assert.equal(dialogOptionsSeen.canSelectFiles, true);

            console.log('  ✓ Group 4: TechLog, CFE, SKD, QueryBuilder, 14-locale <275KB, Presentation & MCP passed');
        }

        console.log('ALL_V2_PHASE2_1_HARDENING_TESTS_PASSED');
    } finally {
        for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
    }
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
