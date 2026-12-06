const assert = require('node:assert/strict');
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
    constructor(startLineOrPos, startCharOrPos, endLine, endChar) {
        if (startLineOrPos instanceof Position) {
            this.start = startLineOrPos;
            this.end = startCharOrPos;
        } else {
            this.start = new Position(startLineOrPos, startCharOrPos);
            this.end = new Position(endLine, endChar);
        }
    }
}

class Location {
    constructor(uri, range) {
        this.uri = uri;
        this.range = range;
    }
}

class Diagnostic {
    constructor(range, message, severity) {
        this.range = range;
        this.message = message;
        this.severity = severity;
    }
}

class DiagnosticRelatedInformation {
    constructor(location, message) {
        this.location = location;
        this.message = message;
    }
}

class WorkspaceEdit {
    constructor() {
        this.edits = [];
    }
    insert(uri, position, newText) {
        this.edits.push({ uri: uri.toString(), start: position, end: position, newText });
    }
    replace(uri, range, newText) {
        this.edits.push({ uri: uri.toString(), start: range.start, end: range.end, newText });
    }
    entries() {
        return this.edits;
    }
}

class CodeAction {
    constructor(title, kind) {
        this.title = title;
        this.kind = kind;
    }
}

const executedCommands = [];
const api = {
    Position,
    Range,
    Location,
    Diagnostic,
    DiagnosticRelatedInformation,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    WorkspaceEdit,
    CodeAction,
    CodeActionKind: { QuickFix: 'quickfix' },
    EndOfLine: { LF: 1, CRLF: 2 },
    Uri: { parse: value => ({ scheme: 'file', toString: () => String(value), fsPath: String(value).replace(/^file:\/\//, '') }) },
    env: { language: 'ru', clipboard: { writeText: async () => {} } },
    workspace: {
        isTrusted: true,
        textDocuments: [],
        workspaceFolders: [],
        getConfiguration: () => ({ get: (_k, fallback) => fallback })
    },
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        onDidChangeTextEditorSelection: () => ({ dispose() {} })
    },
    commands: {
        executeCommand: async (command, ...args) => {
            executedCommands.push({ command, args });
        }
    }
};

const originalLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? api : originalLoad.call(this, name, ...args);
};

const { BSLDiagnosticsController } = require('../out/features/audit-diagnostics/model/diagnosticsController');
const {
    BSLCodeActionProvider,
    computeLineSuppressionEdit,
    computeDataLockEdit,
    computeAsyncWarningEdit,
    computeBspAttributeReaderEdit,
    extractAuditContextWindow
} = require('../out/features/audit-diagnostics/model/quickFixes');
const { StandardsChecker } = require('../out/standardsChecker');
const { MetadataScanner } = require('../out/metadataScanner');
const { invalidateProjectContext } = require('../out/entities/project-context/model/contextEpoch');
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
const { NormaHubClient } = require('../out/normahubClient');
const { translateText } = require('../out/shared/i18n/translator');

Module._load = originalLoad;

function createDocument(uriStr, initialText, options = {}) {
    const uri = {
        scheme: uriStr.split(':')[0] || 'file',
        toString: () => uriStr,
        fsPath: uriStr.replace(/^file:\/\//, '')
    };
    const doc = {
        uri,
        fileName: options.fileName || uri.fsPath,
        languageId: options.languageId || 'bsl',
        eol: options.eol || 1,
        version: 1,
        isClosed: Boolean(options.isClosed),
        _text: initialText,
        get lineCount() {
            return this._text === '' ? 1 : this._text.split(/\r\n|\n|\r/).length;
        },
        lineAt(index) {
            const lines = this._text.split(/\r\n|\n|\r/);
            const clamped = Math.max(0, Math.min(lines.length - 1, index));
            const lineText = lines[clamped] || '';
            return {
                lineNumber: clamped,
                text: lineText,
                range: new Range(new Position(clamped, 0), new Position(clamped, lineText.length))
            };
        },
        offsetAt(pos) {
            const rawLines = this._text.split(/(\r\n|\n|\r)/);
            let offset = 0;
            for (let i = 0; i < pos.line && i * 2 < rawLines.length; i++) {
                offset += rawLines[i * 2].length + (rawLines[i * 2 + 1] ? rawLines[i * 2 + 1].length : 0);
            }
            return offset + pos.character;
        },
        getText(range) {
            if (!range) return this._text;
            return this._text.slice(this.offsetAt(range.start), this.offsetAt(range.end));
        },
        setText(nextText) {
            this._text = nextText;
            this.version += 1;
        }
    };
    return doc;
}

function applyEditToDocument(doc, edit) {
    const uriKey = doc.uri.toString();
    const ops = edit.edits
        .filter(item => item.uri === uriKey)
        .map(item => ({
            startOffset: doc.offsetAt(item.start),
            endOffset: doc.offsetAt(item.end),
            newText: item.newText
        }))
        .sort((a, b) => b.startOffset - a.startOffset || b.endOffset - a.endOffset);
    let updated = doc._text;
    for (const op of ops) {
        updated = updated.slice(0, op.startOffset) + op.newText + updated.slice(op.endOffset);
    }
    doc.setText(updated);
    return updated;
}

function createDiagnosticCollection() {
    const store = new Map();
    return {
        store,
        setCalls: 0,
        set(uri, items) {
            this.setCalls += 1;
            store.set(uri.toString(), items);
        },
        delete(uri) {
            store.delete(uri.toString());
        },
        get(uri) {
            return store.get(uri.toString()) || [];
        }
    };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runTests() {
    // 1. Debounce coalescing + LRU version cache + language refresh with 0 re-audits + disposal cleanup
    {
        const collection = createDiagnosticCollection();
        let auditCalls = 0;
        let lang = 'ru';
        let disabled = [];
        const controller = new BSLDiagnosticsController(collection, {
            debounceMs: 25,
            getDisabledRules: () => disabled,
            translate: text => translateText(text, lang),
            auditCode: (code, opts) => {
                auditCalls += 1;
                return StandardsChecker.auditCode(code, opts);
            }
        });

        const doc = createDocument('file:///proj/BigModule.bsl', 'Предупреждение("A");');
        for (let i = 1; i <= 10; i++) {
            doc.setText(i === 10 ? 'Предупреждение("Финал");' : `А = ${i};`);
            controller.schedule(doc);
        }
        assert.equal(auditCalls, 0, 'Rapid edits must wait for debounce before auditing');
        await wait(60);
        assert.equal(auditCalls, 1, '10 rapid edits must coalesce into a single audit pass');
        assert.equal(collection.get(doc.uri).length, 1);

        // Repeat lookup + language switch on unchanged version -> 0 re-audits, translated message updates
        const firstIssues = controller.getIssues(doc);
        assert.equal(firstIssues.length, 1);
        assert.equal(auditCalls, 1);
        lang = 'en';
        controller.refreshOpenDocuments([doc]);
        assert.equal(auditCalls, 1, 'UI language switch must hit issue cache without re-auditing');
        assert.match(collection.get(doc.uri)[0].message, /\[ITS-UI-003\]/);

        // Config change invalidates disabledKey -> recomputes audit
        disabled = ['ITS-UI-003'];
        controller.refreshOpenDocuments([doc]);
        assert.equal(auditCalls, 2);
        assert.equal(collection.get(doc.uri).length, 0);

        // clearDocument and dispose cancel pending timers safely
        disabled = [];
        doc.setText('Предупреждение("CancelMe");');
        controller.schedule(doc);
        controller.clearDocument(doc.uri);
        await wait(45);
        assert.equal(auditCalls, 2, 'clearDocument must cancel pending debounce timer');

        // Eviction above 64 documents remains bounded and closes cleanly on dispose()
        for (let i = 0; i < 70; i++) {
            const extra = createDocument(`file:///proj/Doc${i}.bsl`, 'А = 1;');
            controller.getIssues(extra);
        }
        controller.schedule(doc);
        controller.dispose();
        await wait(45);
        assert.equal(controller.getIssues(doc).length, 0);
    }

    // 2. BSLCodeActionProvider calls getIssues once across multiple diagnostics and skips foreign sources
    {
        const doc = createDocument(
            'file:///proj/Multi.bsl',
            'Предупреждение("1");\nЗнач = Ссылка.ПолучитьОбъект().Реквизит;'
        );
        const collection = createDiagnosticCollection();
        let cacheAuditCalls = 0;
        const controller = new BSLDiagnosticsController(collection, {
            getDisabledRules: () => [],
            translate: s => s,
            auditCode: (c, o) => {
                cacheAuditCalls += 1;
                return StandardsChecker.auditCode(c, o);
            }
        });
        controller.updateNow(doc);
        assert.equal(cacheAuditCalls, 1);

        let providerGetCalls = 0;
        const provider = new BSLCodeActionProvider({
            getIssues: d => {
                providerGetCalls += 1;
                return controller.getIssues(d);
            },
            translate: s => s
        });
        const foreignOnly = provider.provideCodeActions(
            doc,
            new Range(0, 0, 0, 1),
            { diagnostics: [{ source: 'OtherLinter', code: 'X', range: new Range(0, 0, 0, 1) }] }
        );
        assert.equal(foreignOnly.length, 0);
        assert.equal(providerGetCalls, 0);

        const diags = collection.get(doc.uri);
        assert.ok(diags.length >= 2);
        const actions = provider.provideCodeActions(doc, new Range(0, 0, 1, 10), { diagnostics: diags });
        assert.equal(providerGetCalls, 1, 'CodeActionProvider must query issues at most once');
        assert.equal(cacheAuditCalls, 1, 'Issues come from version cache with 0 extra parses');
        assert.ok(actions.some(a => a.title.includes('ПоказатьПредупреждение') && a.isPreferred));
        assert.ok(actions.some(a => a.title.includes('ЗначениеРеквизитаОбъекта') && a.isPreferred));
        assert.ok(actions.some(a => a.command?.command === 'normahub1c.explainAuditIssue'));
        assert.ok(actions.some(a => a.title.includes('подавить ITS-UI-003')));
        controller.dispose();
    }

    // 3. Deterministic Quick Fix: ITS-LOCK-001 (multiline header, 4-space indent, clears re-audit)
    {
        const code = [
            '&НаСервере',
            'Процедура ОбработкаПроведения(',
            '    Отказ,',
            '    РежимПроведения)',
            '    Сообщить("Проведение");',
            'КонецПроцедуры'
        ].join('\n');
        const doc = createDocument('file:///proj/DocObject.bsl', code);
        const before = StandardsChecker.auditCode(doc.getText());
        const lockIssue = before.find(i => i.rule === 'ITS-LOCK-001');
        assert.ok(lockIssue);

        const edit = computeDataLockEdit(doc, lockIssue.line);
        assert.ok(edit);
        const updated = applyEditToDocument(doc, edit);
        assert.ok(updated.includes('    Блокировка = Новый БлокировкаДанных;'));
        assert.ok(updated.includes('ИсточникДанных ='), 'ITS-LOCK-001 scaffold must specify ИсточникДанных');
        assert.ok(updated.includes('ИспользоватьИзИсточникаДанных('), 'ITS-LOCK-001 scaffold must specify ИспользоватьИзИсточникаДанных');
        const after = StandardsChecker.auditCode(updated).filter(i => i.rule === 'ITS-LOCK-001');
        assert.equal(after.length, 0, 'ITS-LOCK-001 must clear after applying Quick Fix');
    }

    // 4. Deterministic Quick Fix: ITS-UI-003 (RU, EN, string-literal safety, refusal on Вопрос)
    {
        const docRu = createDocument('file:///proj/UiRu.bsl', '    Сообщение = "Предупреждение(Fake)"; Предупреждение("Реальное");');
        const issuesRu = StandardsChecker.auditCode(docRu.getText());
        assert.equal(issuesRu[0].rule, 'ITS-UI-003');
        const fixRu = computeAsyncWarningEdit(docRu, issuesRu[0].line);
        assert.ok(fixRu && fixRu.variant === 'ru');
        const updatedRu = applyEditToDocument(docRu, fixRu.edit);
        assert.ok(updatedRu.includes('"Предупреждение(Fake)"'), 'String literal text must stay untouched');
        assert.ok(updatedRu.includes('ПоказатьПредупреждение(Неопределено, "Реальное");'));
        assert.equal(StandardsChecker.auditCode(updatedRu).filter(i => i.rule === 'ITS-UI-003').length, 0);

        const docEn = createDocument('file:///proj/UiEn.bsl', 'Warning("Test EN");');
        const fixEn = computeAsyncWarningEdit(docEn, 1);
        assert.ok(fixEn && fixEn.variant === 'en');
        const updatedEn = applyEditToDocument(docEn, fixEn.edit);
        assert.equal(updatedEn, 'ShowMessageBox(Undefined, "Test EN");');
        assert.equal(StandardsChecker.auditCode(updatedEn).filter(i => i.rule === 'ITS-UI-003').length, 0);

        const docQuestion = createDocument('file:///proj/Question.bsl', 'Ответ = Вопрос("Удалить?", РежимДиалогаВопрос.ДаНет);');
        assert.equal(computeAsyncWarningEdit(docQuestion, 1), null, 'Value-returning Вопрос() must not be mutated');
    }

    // 5. Deterministic Quick Fix: ITS-BSP-001 (read rewrite + write/method fail-closed)
    {
        const docRead = createDocument('file:///proj/BspRead.bsl', 'Арт = Стр.Номенклатура.ПолучитьОбъект().Артикул;');
        const bspIssues = StandardsChecker.auditCode(docRead.getText()).filter(i => i.rule === 'ITS-BSP-001');
        assert.equal(bspIssues.length, 1);
        const editRead = computeBspAttributeReaderEdit(docRead, bspIssues[0].line);
        assert.ok(editRead);
        const updatedRead = applyEditToDocument(docRead, editRead);
        assert.equal(updatedRead, 'Арт = ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Стр.Номенклатура, "Артикул");');
        assert.equal(StandardsChecker.auditCode(updatedRead).filter(i => i.rule === 'ITS-BSP-001').length, 0);

        const docWrite = createDocument('file:///proj/BspWrite.bsl', '    Об.ПолучитьОбъект().ПометкаУдаления = Истина;');
        assert.equal(computeBspAttributeReaderEdit(docWrite, 1), null, 'Property write must be rejected');

        const docMethod = createDocument('file:///proj/BspCall.bsl', '    Об.ПолучитьОбъект().Записать();');
        assert.equal(computeBspAttributeReaderEdit(docMethod, 1), null, 'Method call must be rejected');

        const docClient = createDocument(
            'file:///proj/ClientForm.bsl',
            '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\n    Арт = Стр.Номенклатура.ПолучитьОбъект().Артикул;\nКонецПроцедуры'
        );
        assert.equal(computeBspAttributeReaderEdit(docClient, 3), null, 'Server-only BSP reader fix must be skipped inside &НаКлиенте');

        const docClientServer = createDocument(
            'file:///proj/ClientNoCtx.bsl',
            '&НаКлиентеНаСервереБезКонтекста\nФункция Расчет(Стр)\n    Возврат Стр.Номенклатура.ПолучитьОбъект().Артикул;\nКонецФункции'
        );
        assert.equal(computeBspAttributeReaderEdit(docClientServer, 3), null, 'Server-only BSP reader fix must be skipped inside &НаКлиентеНаСервереБезКонтекста');
    }

    // 6. Universal line suppression: new directive + merging into existing directive
    {
        const doc = createDocument(
            'file:///proj/Suppress.bsl',
            'Для Каждого Э Из Список Цикл\n    Рез = Запрос.Выполнить(); Предупреждение("X");\nКонецЦикла;'
        );
        assert.ok(StandardsChecker.auditCode(doc.getText()).some(i => i.rule === 'ITS-PERF-001'));
        assert.ok(StandardsChecker.auditCode(doc.getText()).some(i => i.rule === 'ITS-UI-003'));

        applyEditToDocument(doc, computeLineSuppressionEdit(doc, 2, 'ITS-PERF-001'));
        let remaining = StandardsChecker.auditCode(doc.getText());
        assert.equal(remaining.some(i => i.rule === 'ITS-PERF-001'), false);
        assert.equal(remaining.some(i => i.rule === 'ITS-UI-003'), true);

        // Now line 3 holds the flagged call and line 2 holds the suppression directive
        applyEditToDocument(doc, computeLineSuppressionEdit(doc, 3, 'ITS-UI-003'));
        assert.ok(doc.lineAt(1).text.includes('// normahub-disable-next-line ITS-PERF-001, ITS-UI-003'));
        remaining = StandardsChecker.auditCode(doc.getText());
        assert.equal(remaining.length, 0);
    }

    // 7. extractAuditContextWindow (enclosing procedure vs huge procedure clamping)
    {
        const multiProc = [
            'Процедура Первая()',
            '    А = 1;',
            'КонецПроцедуры',
            '&НаСервере',
            'Процедура Целевая()',
            '    Предупреждение("Тест");',
            'КонецПроцедуры',
            'Процедура Третья()',
            '    Б = 2;',
            'КонецПроцедуры'
        ].join('\n');
        const docProc = createDocument('file:///proj/Window.bsl', multiProc);
        const win = extractAuditContextWindow(docProc, 6);
        assert.ok(win.code.includes('&НаСервере'));
        assert.ok(win.code.includes('Процедура Целевая()'));
        assert.ok(!win.code.includes('Первая') && !win.code.includes('Третья'));

        const hugeLines = ['Процедура Гигант()'];
        for (let i = 0; i < 60; i++) hugeLines.push(`    Перем${i} = "${'x'.repeat(20)}";`);
        hugeLines.push('    Предупреждение("Внутри");');
        for (let i = 0; i < 60; i++) hugeLines.push(`    Конец${i} = 1;`);
        hugeLines.push('КонецПроцедуры');
        const docHuge = createDocument('file:///proj/Huge.bsl', hugeLines.join('\n'));
        const clamped = extractAuditContextWindow(docHuge, 62, 600);
        assert.ok(clamped.code.length <= 600);
        assert.ok(clamped.code.includes('Предупреждение("Внутри");'));
    }

    // 8. explainAuditIssue custom intent one-shot binding and reset in sidebarProvider
    {
        const messages = [];
        let receive;
        let lastUserPrompt = '';
        const oldGetKey = NormaHubClient.getApiKey;
        const oldComplete = NormaHubClient.complete;
        const oldScan = MetadataScanner.scanWorkspace;
        try {
            NormaHubClient.getApiKey = async () => 'test-key';
            NormaHubClient.complete = async (_key, _model, _sys, user) => {
                lastUserPrompt = user;
                return 'Замените на ПоказатьПредупреждение().';
            };
            MetadataScanner.scanWorkspace = async () => ({ name: 'Test', objects: [], isDemoFallback: false });

            const context = {
                subscriptions: [],
                secrets: { get: async () => 'test-key' },
                globalState: { get: () => 'ru', update: async () => {} }
            };
            const sidebar = new NormaHub1CSidebarProvider({ fsPath: '/ext' }, context);
            const view = {
                webview: {
                    html: '',
                    postMessage: m => {
                        messages.push(m);
                        return Promise.resolve(true);
                    },
                    onDidReceiveMessage: fn => {
                        receive = fn;
                        return { dispose() {} };
                    }
                }
            };
            await sidebar.resolveWebviewView(view, {}, {});
            await receive({ type: 'webviewReady' });

            await sidebar.explainAuditIssue('Предупреждение("Бум");', 'Замечание ITS-UI-003 (строка 1): модал.');
            const nav = messages.filter(m => m.type === 'navigateTool').at(-1);
            assert.equal(nav.tool, 'audit');
            assert.equal(nav.explain, true);
            assert.equal(nav.selectedText, 'Предупреждение("Бум");');

            await receive({ type: 'explainSelection', code: 'Предупреждение("Бум");' });
            assert.ok(lastUserPrompt.includes('Замечание ITS-UI-003 (строка 1): модал.'));

            // Subsequent generic explain must not inherit the old issue intent
            await receive({ type: 'explainSelection', code: 'Сообщить("Ок");' });
            assert.ok(lastUserPrompt.includes('Объясни этот фрагмент и предложи улучшения.'));
            assert.ok(!lastUserPrompt.includes('ITS-UI-003'));
        } finally {
            NormaHubClient.getApiKey = oldGetKey;
            NormaHubClient.complete = oldComplete;
            MetadataScanner.scanWorkspace = oldScan;
        }
    }

    // 9. MetadataScanner epoch binding, in-flight coalescing, freeze, and formatForPrompt WeakMap cache
    {
        const realpathNative = fs.realpathSync.native || fs.realpathSync;
        const root = realpathNative(fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-meta-cache-')));
        const origReaddirSync = fs.readdirSync;
        const origReaddirAsync = fs.promises.readdir;
        const normPath = p => (process.platform === 'win32' ? String(p).toLowerCase() : String(p));
        const normRoot = normPath(root);
        try {
            fs.mkdirSync(path.join(root, 'Catalogs', 'Номенклатура'), { recursive: true });
            fs.writeFileSync(path.join(root, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>УТ11</Name></Properties></Configuration></MetaDataObject>');
            fs.writeFileSync(path.join(root, 'Catalogs', 'Номенклатура', 'Номенклатура.xml'), '<Catalog><Name>Номенклатура</Name></Catalog>');
            MetadataScanner.clearCache();

            let dirReads = 0;
            fs.readdirSync = function (target, ...rest) {
                if (typeof target === 'string' && normPath(target).startsWith(normRoot)) dirReads += 1;
                return origReaddirSync.call(this, target, ...rest);
            };
            fs.promises.readdir = async function (target, ...rest) {
                if (typeof target === 'string' && normPath(target).startsWith(normRoot)) dirReads += 1;
                return origReaddirAsync.call(this, target, ...rest);
            };

            const concurrent = await Promise.all([
                MetadataScanner.scanWorkspace(root),
                MetadataScanner.scanWorkspace(root),
                MetadataScanner.scanWorkspace(root),
                MetadataScanner.scanWorkspace(root),
                MetadataScanner.scanWorkspace(root)
            ]);
            assert.equal(dirReads > 0, true);
            const firstReads = dirReads;
            for (const item of concurrent) assert.equal(item, concurrent[0], 'Concurrent scans must coalesce to one result');
            assert.ok(Object.isFrozen(concurrent[0]));
            assert.ok(Object.isFrozen(concurrent[0].objects));

            // Subsequent scan hits cache without touching directory reads
            const cachedAgain = await MetadataScanner.scanWorkspace(root);
            assert.equal(cachedAgain, concurrent[0]);
            assert.equal(dirReads, firstReads, 'Cache hit must not re-walk workspace directories');

            // WeakMap prompt cache vs non-cached slice object
            const p1 = MetadataScanner.formatForPrompt(cachedAgain);
            const p2 = MetadataScanner.formatForPrompt(cachedAgain);
            assert.equal(p1, p2);
            const slicedPrompt = MetadataScanner.formatForPrompt({ ...cachedAgain, objects: [] });
            assert.ok(slicedPrompt.includes('Метаданные конфигурации недоступны'));

            // Adding an object XML inside Catalogs WITHOUT changing Configuration.xml + invalidating project epoch must rescan
            fs.mkdirSync(path.join(root, 'Catalogs', 'Контрагенты'), { recursive: true });
            fs.writeFileSync(path.join(root, 'Catalogs', 'Контрагенты', 'Контрагенты.xml'), '<Catalog><Name>Контрагенты</Name></Catalog>');
            invalidateProjectContext(root);
            const afterEpoch = await MetadataScanner.scanWorkspace(root);
            assert.ok(dirReads > firstReads, 'Epoch invalidation must trigger fresh workspace scan');
            assert.equal(afterEpoch.objects.length, 2);
            assert.ok(MetadataScanner.formatForPrompt(afterEpoch).includes('Контрагенты'));
        } finally {
            fs.readdirSync = origReaddirSync;
            fs.promises.readdir = origReaddirAsync;
            MetadataScanner.clearCache();
            fs.rmSync(root, { recursive: true, force: true });
        }
    }

    // 10. EN translations for all Quick Fix strings
    {
        const samples = [
            '1C ITS: добавить шаблон БлокировкаДанных',
            '1C ITS: заменить на ПоказатьПредупреждение(Неопределено, ...)',
            '1C ITS: заменить на ShowMessageBox(Undefined, ...)',
            '1C BSP: заменить на ОбщегоНазначения.ЗначениеРеквизитаОбъекта(...)',
            '1C AI: объяснить и предложить исправление (ITS-LOCK-001)',
            'Объяснить и предложить исправление с ИИ',
            '1C ITS: подавить ITS-UI-003 на этой строке'
        ];
        for (const ruLabel of samples) {
            const enLabel = translateText(ruLabel, 'en');
            assert.notEqual(enLabel, ruLabel, `Missing EN translation for Quick Fix label: ${ruLabel}`);
            assert.ok(!/[А-Яа-яЁё]/.test(enLabel) || enLabel.includes('БлокировкаДанных') || enLabel.includes('ПоказатьПредупреждение') || enLabel.includes('ЗначениеРеквизитаОбъекта'), enLabel);
        }
    }

    // 11. S1-1 .. S1-6 Sprint 1 Audit Remediation Checks
    {
        // S1-1: LHS write + RHS read on the same line still fixes the RHS read cleanly
        const docMixed = createDocument('file:///proj/MixedBsp.bsl', 'Об.ПолучитьОбъект().Код = Ссылка.ПолучитьОбъект().Код;');
        const mixedEdit = computeBspAttributeReaderEdit(docMixed, 1);
        assert.ok(mixedEdit, 'RHS read on line with LHS write must still be fixed');
        const mixedOut = applyEditToDocument(docMixed, mixedEdit);
        assert.equal(mixedOut, 'Об.ПолучитьОбъект().Код = ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Ссылка, "Код");');

        // S1-2: Export on next line in ОбработкаПроведения + stacked &Directives in extractAuditContextWindow
        const exportProc = [
            '&НаСервере',
            '&Вместо("ПриЗаписи")',
            'Процедура ОбработкаПроведения(Отказ, Режим)',
            '    Экспорт',
            '    Сообщить("ОК");',
            'КонецПроцедуры'
        ].join('\n');
        const docExport = createDocument('file:///proj/ExportLock.bsl', exportProc);
        const exportWin = extractAuditContextWindow(docExport, 5);
        assert.ok(exportWin.code.includes('&НаСервере') && exportWin.code.includes('&Вместо("ПриЗаписи")'));
        const lockExportEdit = computeDataLockEdit(docExport, 3);
        const lockExportOut = applyEditToDocument(docExport, lockExportEdit);
        const exportPos = lockExportOut.indexOf('Экспорт');
        const lockPos = lockExportOut.indexOf('Новый БлокировкаДанных');
        assert.ok(exportPos > -1 && lockPos > exportPos, 'DataLock block must be inserted AFTER Экспорт');

        // S1-3: Suppression merge preserves trailing reason comment
        const docReason = createDocument(
            'file:///proj/ReasonSuppress.bsl',
            '// normahub-disable-next-line ITS-PERF-001 (обосновано)\nДля Каждого Э Из Список Цикл\n    Рез = Запрос.Выполнить(); Предупреждение("X");\nКонецЦикла;'
        );
        // Line 3 is inside the loop only after moving directive above line 3 for direct line-3 check:
        const docReasonDirect = createDocument(
            'file:///proj/ReasonDirect.bsl',
            'Для Каждого Э Из Список Цикл\n    // normahub-disable-next-line ITS-PERF-001 (обосновано)\n    Рез = Запрос.Выполнить(); Предупреждение("X");\nКонецЦикла;'
        );
        applyEditToDocument(docReasonDirect, computeLineSuppressionEdit(docReasonDirect, 3, 'ITS-UI-003'));
        assert.equal(docReasonDirect.lineAt(1).text, '    // normahub-disable-next-line ITS-PERF-001, ITS-UI-003 (обосновано)');
        assert.equal(StandardsChecker.auditCode(docReasonDirect.getText()).length, 0);

        // S1-4: Reopened document with reset version=1 does not hit stale cache; language change clears diagnostics
        const col = createDiagnosticCollection();
        let auditPasses = 0;
        const ctrl = new BSLDiagnosticsController(col, {
            debounceMs: 10,
            getDisabledRules: () => [],
            translate: s => s,
            auditCode: (c, o) => {
                auditPasses += 1;
                return StandardsChecker.auditCode(c, o);
            }
        });
        const uriStr = 'file:///proj/Reopen.bsl';
        const firstDoc = createDocument(uriStr, 'Предупреждение("Old");');
        assert.equal(ctrl.getIssues(firstDoc).length, 1);
        assert.equal(auditPasses, 1);
        const reopenedDoc = createDocument(uriStr, 'Предупреждение("New"); А = Запрос.Выполнить();');
        assert.equal(reopenedDoc.version, 1);
        ctrl.updateNow(reopenedDoc);
        assert.equal(auditPasses, 2, 'Distinct document instance with reset version=1 must not hit stale cache');
        reopenedDoc.languageId = 'json';
        reopenedDoc.fileName = '/proj/Reopen.json';
        ctrl.schedule(reopenedDoc);
        assert.equal(col.get(reopenedDoc.uri).length, 0, 'Switching away from BSL must clear stale diagnostics immediately');
        ctrl.dispose();

        // S1-5: clearCache() during an active scan prevents stale result from populating MetadataScanner.cache
        const tmpMeta = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-s15-'));
        const origReadFile = fs.readFileSync;
        const origReadFileAsync = fs.promises.readFile;
        try {
            fs.mkdirSync(path.join(tmpMeta, 'Catalogs'), { recursive: true });
            fs.writeFileSync(path.join(tmpMeta, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>Test</Name></Properties></Configuration></MetaDataObject>');
            fs.writeFileSync(path.join(tmpMeta, 'Catalogs', 'Первый.xml'), '<Catalog><Name>Первый</Name></Catalog>');
            MetadataScanner.clearCache();
            let clearedDuringRead = false;
            fs.readFileSync = function (p, ...args) {
                const res = origReadFile.call(this, p, ...args);
                if (!clearedDuringRead && typeof p === 'string' && p.includes('Первый.xml')) {
                    clearedDuringRead = true;
                    MetadataScanner.clearCache();
                }
                return res;
            };
            fs.promises.readFile = async function (p, ...args) {
                const res = await origReadFileAsync.call(this, p, ...args);
                if (!clearedDuringRead && typeof p === 'string' && p.includes('Первый.xml')) {
                    clearedDuringRead = true;
                    MetadataScanner.clearCache();
                }
                return res;
            };
            await MetadataScanner.scanWorkspace(tmpMeta);
            fs.readFileSync = origReadFile;
            fs.promises.readFile = origReadFileAsync;
            fs.writeFileSync(path.join(tmpMeta, 'Catalogs', 'Второй.xml'), '<Catalog><Name>Второй</Name></Catalog>');
            const fresh = await MetadataScanner.scanWorkspace(tmpMeta);
            assert.equal(fresh.objects.length, 2, 'Invalidated in-flight scan must not resurrect stale cache entry');
        } finally {
            fs.readFileSync = origReadFile;
            fs.promises.readFile = origReadFileAsync;
            MetadataScanner.clearCache();
            fs.rmSync(tmpMeta, { recursive: true, force: true });
        }

        // S1-6: explainAuditIssue while busy emits toast without clobbering state, and error clears pending intent
        const msgs = [];
        let rx;
        let lastPrompt = '';
        const oldK = NormaHubClient.getApiKey;
        const oldC = NormaHubClient.complete;
        const oldS = MetadataScanner.scanWorkspace;
        let resolveFirst;
        try {
            NormaHubClient.getApiKey = async () => 'test-key';
            NormaHubClient.complete = async (_k, _m, _s, user) => {
                lastPrompt = user;
                return new Promise(r => { resolveFirst = r; });
            };
            MetadataScanner.scanWorkspace = async () => ({ name: 'T', objects: [], isDemoFallback: false });
            const ctx = { subscriptions: [], secrets: { get: async () => 'test-key' }, globalState: { get: () => 'ru', update: async () => {} } };
            const sb = new NormaHub1CSidebarProvider({ fsPath: '/ext' }, ctx);
            const v = { webview: { html: '', postMessage: m => { msgs.push(m); return Promise.resolve(true); }, onDidReceiveMessage: fn => { rx = fn; return { dispose() {} }; } } };
            await sb.resolveWebviewView(v, {}, {});
            await rx({ type: 'webviewReady' });

            const firstExplain = rx({ type: 'explainSelection', code: 'Сообщить(1);' });
            await wait(15);
            await sb.explainAuditIssue('Предупреждение(1);', 'Замечание NEW');
            assert.ok(msgs.some(m => m.type === 'toast' && m.message.includes('Дождитесь')), 'Busy explainAuditIssue must show busy toast');
            resolveFirst('Ок');
            await firstExplain;

            // Manual explain next must NOT observe the rejected busy intent
            NormaHubClient.complete = async (_k, _m, _s, user) => { lastPrompt = user; return 'Ок2'; };
            await rx({ type: 'explainSelection', code: 'Сообщить(2);' });
            assert.ok(!lastPrompt.includes('Замечание NEW'));
        } finally {
            NormaHubClient.getApiKey = oldK;
            NormaHubClient.complete = oldC;
            MetadataScanner.scanWorkspace = oldS;
        }
    }

    console.log('Audit diagnostics controller, Quick Fixes, explainAuditIssue, and MetadataScanner cache tests passed.');
}

runTests().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
