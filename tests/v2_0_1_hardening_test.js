const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { textGeometry } = require('./helpers/textGeometry');

const { StandardsChecker } = require('../out/standardsChecker');
const { QueryBuilder } = require('../out/queryBuilder');

function runRuleTests() {
    const rulesOf = (code, opts) => StandardsChecker.auditCode(code, opts).map(i => i.rule);

    // 1. ITS-QUERY-009: ВЫБРАТЬ ПЕРВЫЕ / SELECT TOP without УПОРЯДОЧИТЬ ПО / ORDER BY / АВТОУПОРЯДОЧИВАНИЕ
    assert.ok(
        QueryBuilder.inspectQuery('ВЫБРАТЬ ПЕРВЫЕ 10 Ссылка ИЗ Справочник.Номенклатура').issues.some(i => i.code === 'ITS-QUERY-009'),
        'Missing ORDER BY with ВЫБРАТЬ ПЕРВЫЕ must trigger ITS-QUERY-009'
    );
    assert.ok(
        QueryBuilder.inspectQuery('SELECT РАЗЛИЧНЫЕ TOP 5 Ref FROM Catalog.Items').issues.some(i => i.code === 'ITS-QUERY-009')
    );
    assert.ok(
        QueryBuilder.inspectQuery('ВЫБРАТЬ РАЗРЕШЕННЫЕ ПЕРВЫЕ 1 Ссылка ИЗ Справочник.Номенклатура').issues.some(i => i.code === 'ITS-QUERY-009')
    );
    assert.ok(
        !QueryBuilder.inspectQuery('ВЫБРАТЬ ПЕРВЫЕ 10 Ссылка ИЗ Справочник.Номенклатура УПОРЯДОЧИТЬ ПО Ссылка').issues.some(i => i.code === 'ITS-QUERY-009'),
        'ORDERED TOP query must not trigger ITS-QUERY-009'
    );
    assert.ok(
        !QueryBuilder.inspectQuery('ВЫБРАТЬ ПЕРВЫЕ 1 Ссылка ИЗ Справочник.Номенклатура АВТОУПОРЯДОЧИВАНИЕ').issues.some(i => i.code === 'ITS-QUERY-009'),
        'AUTOORDER TOP query must not trigger ITS-QUERY-009'
    );
    // Batch isolation: second statement ordered, first unordered -> still warns
    assert.ok(
        QueryBuilder.inspectQuery(
            'ВЫБРАТЬ ПЕРВЫЕ 5 Ссылка ПОМЕСТИТЬ ВТ_1 ИЗ Справочник.Номенклатура;\nВЫБРАТЬ Ссылка ИЗ ВТ_1 УПОРЯДОЧИТЬ ПО Ссылка'
        ).issues.some(i => i.code === 'ITS-QUERY-009'),
        'ORDER BY in second batch statement must not hide unordered TOP in first statement'
    );
    assert.ok(
        rulesOf('Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ ПЕРВЫЕ 3 Ссылка ИЗ Справочник.Номенклатура";').includes('ITS-QUERY-009')
    );
    assert.ok(
        !rulesOf('Сообщить("ВЫБРАТЬ ПЕРВЫЕ 3 Ссылка ИЗ Справочник.Номенклатура");').includes('ITS-QUERY-009')
    );

    // 2. ITS-PERF-003: .Записать() inside loop
    assert.ok(
        rulesOf('Для Каждого Стр Из Список Цикл\n    Об = Стр.Ссылка.ПолучитьОбъект();\n    Об.Записать();\nКонецЦикла;').includes('ITS-PERF-003')
    );
    assert.ok(
        !rulesOf('Об.Записать();').includes('ITS-PERF-003'),
        '.Записать() outside loop must not trigger ITS-PERF-003'
    );

    // 3. ITS-TXN-001: НачатьТранзакцию() without Попытка ... Исключение ОтменитьТранзакцию()
    assert.ok(
        rulesOf('Процедура Провести()\n    НачатьТранзакцию();\n    Док.Записать();\n    ЗафиксироватьТранзакцию();\nКонецПроцедуры').includes('ITS-TXN-001')
    );
    // Valid ITS canonical transaction
    assert.ok(
        !rulesOf(
            'Процедура Провести()\n    НачатьТранзакцию();\n    Попытка\n        Док.Записать();\n        ЗафиксироватьТранзакцию();\n    Исключение\n        ОтменитьТранзакцию();\n        ВызватьИсключение;\n    КонецПопытки;\nКонецПроцедуры'
        ).includes('ITS-TXN-001')
    );
    // Valid YAxUnit rollback-only pattern
    assert.ok(
        !rulesOf(
            'Процедура Тест()\n    НачатьТранзакцию();\n    Попытка\n        ВыполнитьПроверку();\n    Исключение\n        Если ТранзакцияАктивна() Тогда\n            ОтменитьТранзакцию();\n        КонецЕсли;\n        ВызватьИсключение;\n    КонецПопытки;\n    Если ТранзакцияАктивна() Тогда\n        ОтменитьТранзакцию();\n    КонецЕсли;\nКонецПроцедуры'
        ).includes('ITS-TXN-001')
    );

    // 4. ITS-SEC-002: Global Выполнить()/Вычислить() and unbalanced УстановитьПривилегированныйРежим(Истина)
    assert.ok(rulesOf('Выполнить(ПользовательскаяСтрока);').includes('ITS-SEC-002'));
    assert.ok(rulesOf('Рез = Вычислить("1 + 1");').includes('ITS-SEC-002'));
    assert.ok(
        !rulesOf('Для Каждого Стр Из Т Цикл Обработчик.Выполнить(Стр); КонецЦикла;').includes('ITS-SEC-002'),
        'Member call Обработчик.Выполнить() must NEVER trigger ITS-SEC-002'
    );
    assert.ok(
        rulesOf('Процедура Сделай()\n    УстановитьПривилегированныйРежим(Истина);\n    Записать();\nКонецПроцедуры').includes('ITS-SEC-002')
    );
    assert.ok(
        !rulesOf(
            'Процедура Сделай()\n    УстановитьПривилегированныйРежим(Истина);\n    Попытка\n        Записать();\n        УстановитьПривилегированныйРежим(Ложь);\n    Исключение\n        УстановитьПривилегированныйРежим(Ложь);\n        ВызватьИсключение;\n    КонецПопытки;\nКонецПроцедуры'
        ).includes('ITS-SEC-002')
    );

    // 5. ITS-ERR-001: Empty Исключение block
    assert.ok(rulesOf('Попытка\n    Записать();\nИсключение\nКонецПопытки;').includes('ITS-ERR-001'));
    assert.ok(!rulesOf('Попытка\n    Записать();\nИсключение\n    ЗаписьЖурналаРегистрации("Ошибка");\n    ВызватьИсключение;\nКонецПопытки;').includes('ITS-ERR-001'));

    // 6. ITS-CS-001: Calling local &НаСервере method from &НаКлиенте loop
    const clientServerModule = [
        '&НаСервере',
        'Процедура ОбновитьСервер(Элемент)',
        '    Сообщить(Элемент);',
        'КонецПроцедуры',
        '&НаСервереБезКонтекста',
        'Процедура БезКонтекста()',
        'КонецПроцедуры',
        '&НаКлиенте',
        'Процедура ОбработкаКнопки()',
        '    Для Каждого Стр Из Строки Цикл',
        '        ОбновитьСервер(Стр);',
        '        БезКонтекста();',
        '    КонецЦикла;',
        'КонецПроцедуры',
    ].join('\n');
    const csIssues = StandardsChecker.auditCode(clientServerModule).filter(i => i.rule === 'ITS-CS-001');
    assert.equal(csIssues.length, 1, 'Expected 1 ITS-CS-001 for &НаСервере inside client loop (not &НаСервереБезКонтекста)');
    assert.equal(csIssues[0].line, 11);

    // String/comment immunity & suppression check
    assert.equal(rulesOf('Текст = "Выполнить(1); Исключение КонецПопытки";\n// НачатьТранзакцию();').length, 0);
    assert.ok(!rulesOf('// normahub-disable-next-line ITS-SEC-002\nВыполнить(А);').includes('ITS-SEC-002'));

    console.log('  ✓ Rules ITS-QUERY-009, ITS-PERF-003, ITS-TXN-001, ITS-SEC-002, ITS-ERR-001, ITS-CS-001 passed.');
}

async function runHostUiTests() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '1c-v201-host-'));
    try {
        const oldVendorFile = path.join(tmp, 'old.bsl');
        const newVendorFile = path.join(tmp, 'new.bsl');
        const extDir = path.join(tmp, 'ext');
        const newDir = path.join(tmp, 'vendor-new');
        const oldDir = path.join(tmp, 'vendor-old');
        const logDir = path.join(tmp, 'techlogs');
        const logFile = path.join(logDir, 'rphost_01.log');

        fs.writeFileSync(oldVendorFile, 'Процедура ОбработкаПроведения(Отказ, Режим) Экспорт\n    А = 1;\nКонецПроцедуры\n');
        fs.writeFileSync(newVendorFile, 'Процедура ОбработкаПроведения(Отказ, Режим) Экспорт\n    А = 2;\n    Сообщить("Обновлено");\nКонецПроцедуры\n');
        fs.mkdirSync(path.join(extDir, 'Documents', 'Заказ', 'Ext'), { recursive: true });
        fs.mkdirSync(path.join(newDir, 'Documents', 'Заказ', 'Ext'), { recursive: true });
        fs.mkdirSync(path.join(oldDir, 'Documents', 'Заказ', 'Ext'), { recursive: true });
        fs.writeFileSync(
            path.join(extDir, 'Documents', 'Заказ', 'Ext', 'ObjectModule.bsl'),
            '&Вместо("ОбработкаПроведения")\nПроцедура Расш_ОбработкаПроведения(Отказ, Режим)\n    ПродолжитьВызов(Отказ, Режим);\nКонецПроцедуры\n'
        );
        fs.writeFileSync(path.join(newDir, 'Documents', 'Заказ', 'Ext', 'ObjectModule.bsl'), fs.readFileSync(newVendorFile, 'utf8'));
        fs.writeFileSync(path.join(oldDir, 'Documents', 'Заказ', 'Ext', 'ObjectModule.bsl'), fs.readFileSync(oldVendorFile, 'utf8'));
        fs.mkdirSync(logDir, { recursive: true });
        fs.writeFileSync(logFile, '00:01.000000-1500000,TLOCK,1,Regions=AccumRg.Товары,WaitConnections=7\n');

        const messages = [];
        const openDialogCalls = [];
        let dialogQueue = [];
        const settings = new Map();
        const disposable = { dispose() {} };
        const docUri = { scheme: 'file', toString: () => 'file:///ext/ObjectModule.bsl' };
        const extDoc = {
            uri: docUri,
            fileName: 'ObjectModule.bsl',
            languageId: 'bsl',
            version: 1,
            lineCount: 4,
            getText: () => fs.readFileSync(path.join(extDir, 'Documents', 'Заказ', 'Ext', 'ObjectModule.bsl'), 'utf8'),
        };

        const api = {
            Uri: { file: f => ({ fsPath: f, scheme: 'file', toString: () => 'file://' + f }), parse: v => v },
            TabInputText: class { constructor(uri) { this.uri = uri; } },
            TabInputTextDiff: class {},
            Position: class { constructor(line, character) { Object.assign(this, { line, character }); } },
            Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
            Selection: class { constructor(start, end) { Object.assign(this, { start, end }); } },
            env: { language: 'ru', clipboard: { writeText: async () => {} } },
            workspace: {
                isTrusted: true,
                workspaceFolders: [{ uri: { fsPath: tmp } }],
                textDocuments: [],
                getConfiguration: () => ({ get: (_k, d) => d, update: async () => {} }),
            },
            window: {
                activeTextEditor: undefined,
                tabGroups: { all: [], onDidChangeTabs: () => disposable },
                onDidChangeActiveTextEditor: () => disposable,
                onDidChangeTextEditorSelection: () => disposable,
                showQuickPick: async () => {
                    throw new Error('QuickPick must not be called when explicit file/folder mode is provided');
                },
                showOpenDialog: async opts => {
                    openDialogCalls.push({ canSelectFiles: opts.canSelectFiles, canSelectFolders: opts.canSelectFolders, title: opts.title });
                    return dialogQueue.shift();
                },
            },
            commands: { executeCommand: async () => {} },
        };
        const extCode = extDoc.getText();
        Object.assign(extDoc, textGeometry(() => extCode, api.Position));
        api.window.activeTextEditor = {
            document: extDoc,
            selection: { isEmpty: true, start: new api.Position(0, 0), end: new api.Position(0, 0), active: new api.Position(0, 0) },
        };

        const origLoad = Module._load;
        Module._load = function (name, ...args) {
            return name === 'vscode' ? api : origLoad.call(this, name, ...args);
        };
        const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
        Module._load = origLoad;

        let receive;
        const context = {
            subscriptions: [],
            secrets: { get: async () => '', store: async () => {}, delete: async () => {} },
            globalState: { get: k => settings.get(k), update: async (k, v) => settings.set(k, v) },
        };
        const view = {
            webview: {
                html: '',
                postMessage: m => { messages.push(m); return Promise.resolve(true); },
                onDidReceiveMessage: fn => { receive = fn; return disposable; },
            },
        };

        const provider = new NormaHub1CSidebarProvider({ fsPath: '/ext' }, context);
        await provider.resolveWebviewView(view, {}, {});

        // Verify HTML surfaces МодульМенеджера, separate File/Folder TechLog buttons, and 3-way CFE buttons
        assert.ok(view.webview.html.includes('value="МодульМенеджера"'), 'Select #extModule missing МодульМенеджера');
        assert.ok(view.webview.html.includes('id="btnAnalyzeTechLogFile"'), 'Missing explicit TechLog file button');
        assert.ok(view.webview.html.includes('id="btnAnalyzeTechLogFolder"'), 'Missing explicit TechLog folder button');
        assert.ok(view.webview.html.includes('id="btnCheckCfeUpgrade3Way"'), 'Missing 3-way CFE module button');
        assert.ok(view.webview.html.includes('id="btnAuditCfeProject3Way"'), 'Missing 3-way CFE project button');

        // Test МодульМенеджера extension generation
        await receive({ type: 'generateExtension', method: 'ОбработкаЗаполнения', directive: 'Вместо', params: 'ДанныеЗаполнения', isFunction: false, moduleType: 'МодульМенеджера' });
        const extMsg = messages.filter(m => m.type === 'extensionResult').at(-1);
        assert.ok(extMsg.code.includes('МодульМенеджера') || extMsg.code.includes('ОбработкаЗаполнения'));

        // Test TechLog explicit file mode & folder mode (no QuickPick!)
        dialogQueue = [[{ fsPath: logFile }], [{ fsPath: logDir }]];
        await receive({ type: 'analyzeTechLogFile', mode: 'file' });
        assert.deepEqual(openDialogCalls.at(-1), { canSelectFiles: true, canSelectFolders: false, title: openDialogCalls.at(-1).title });
        assert.ok(messages.filter(m => m.type === 'techLogResult').at(-1).report.includes('AccumRg.Товары'));

        await receive({ type: 'analyzeTechLogFile', mode: 'folder' });
        assert.deepEqual(openDialogCalls.at(-1), { canSelectFiles: false, canSelectFolders: true, title: openDialogCalls.at(-1).title });
        assert.ok(messages.filter(m => m.type === 'techLogResult').at(-1).filesScanned >= 1);

        // Test 3-way single-module CFE check prompts for new & old vendor files and triggers CFE-UPG-005
        dialogQueue = [[{ fsPath: newVendorFile }], [{ fsPath: oldVendorFile }]];
        const prevCalls = openDialogCalls.length;
        await receive({ type: 'checkCfeUpgrade', threeWay: true });
        assert.equal(openDialogCalls.length - prevCalls, 2);
        const cfe3Way = messages.filter(m => m.type === 'extensionResult').at(-1);
        assert.ok(cfe3Way.reportOnly && cfe3Way.code.includes('CFE-UPG-005'), '3-way report should flag CFE-UPG-005 body drift');

        // Test 3-way project CFE check prompts for ext, new, and old folders
        dialogQueue = [[{ fsPath: extDir }], [{ fsPath: newDir }], [{ fsPath: oldDir }]];
        const prevProjCalls = openDialogCalls.length;
        await receive({ type: 'auditCfeProjectUpgrade', threeWay: true });
        assert.equal(openDialogCalls.length - prevProjCalls, 3);
        const proj3Way = messages.filter(m => m.type === 'extensionResult').at(-1);
        assert.ok(proj3Way.reportOnly && proj3Way.code.includes('CFE-UPG-005'));

        console.log('  ✓ Host UI controls (МодульМенеджера, TechLog file/folder, 3-way CFE module/project) passed.');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

Promise.resolve()
    .then(runRuleTests)
    .then(runHostUiTests)
    .then(() => console.log('ALL_V2_0_1_HARDENING_TESTS_PASSED'))
    .catch(err => {
        console.error(err);
        process.exitCode = 1;
    });
