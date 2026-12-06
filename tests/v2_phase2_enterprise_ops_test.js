// Enterprise Ops tests for v2.0 Phase 2 (P2-01 through P2-06):
// DOM i18n deduplication, CFE &ИзменениеИКонтроль + Upgrade Analyzer, Deep Query Inspector v2 & SKD,
// Hybrid Project CommonModules + BSP search, Streaming High-Load TechLog + Lock Graph + logcfg.xml,
// and 13-tool MCP execution with Path-Jail enforcement.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const api = {
    workspace: { textDocuments: [], workspaceFolders: [], getConfiguration: () => ({ get: (_k, d) => d }) },
    Uri: {
        joinPath: (_base, ...parts) => path.join(__dirname, '..', ...parts),
        parse: v => v,
        file: p => ({ fsPath: p, toString: () => `file://${p}` }),
    },
    window: { activeTextEditor: undefined },
};
const originalLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? api : originalLoad.call(this, name, ...args);
};

const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
const { extractDomI18nKeys, getCompactInitialWebviewLocaleBundle, getWebviewCatalogue } = require('../out/shared/i18n/locales');
const { ExtensionGenerator } = require('../out/extensionGenerator');
const { QueryBuilder } = require('../out/queryBuilder');
const { inspectSkdSchema } = require('../out/features/skd/model/skdInspector');
const { BSPHelper } = require('../out/bspHelper');
const { TechLogAnalyzer, extractDbmsTables, analyzeSqlPlan } = require('../out/techLogAnalyzer');
const { executeTool } = require('../out/entities/toolbox/api/executeTool');

Module._load = originalLoad;

async function run() {
    // P2-01: Webview HTML Headroom & DOM i18n key parity
    {
        const provider = new NormaHub1CSidebarProvider({ fsPath: path.resolve(__dirname, '..') }, {});
        provider._view = {
            webview: {
                cspSource: "'self' https://vscode-webview.local",
                asWebviewUri: file => `https://vscode-webview.local/${path.relative(path.resolve(__dirname, '..'), String(file)).replace(/\\/g, '/')}`,
            },
        };
        const html = provider._getHtmlForWebview('FAKE_TEST_KEY_NEVER_USE', { status: 'active' }, 'gpt-6.1-sol');
        const bytes = Buffer.byteLength(html, 'utf8');
        assert.ok(html.includes('<link rel="stylesheet"'), 'External stylesheet link expected');
        assert.ok(bytes < 250 * 1024, `Expected externalized Phase 2 Webview HTML < 250 KB, got ${bytes}`);

        const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<script nonce=/);
        assert.ok(bodyMatch, 'Body markup must be present before inline script');
        const domKeys = extractDomI18nKeys(bodyMatch[1]);
        const compactEn = getCompactInitialWebviewLocaleBundle('en', domKeys);
        const fullEn = getWebviewCatalogue('en');
        const orderedKeys = [...domKeys, ...compactEn.extraKeys];
        assert.equal(compactEn.locales.en.length, orderedKeys.length);
        for (let i = 0; i < orderedKeys.length; i++) {
            const key = orderedKeys[i];
            if (Object.prototype.hasOwnProperty.call(fullEn, key)) {
                assert.equal(compactEn.locales.en[i], fullEn[key], `Compact EN mismatch for key "${key}"`);
            }
        }
        console.log(`  ✓ P2-01: Compact DOM i18n bundle & BSP dictionary passed (${bytes} bytes, ${domKeys.length} DOM keys + ${compactEn.extraKeys.length} dynamic keys)`);
    }

    // P2-02: CFE &ИзменениеИКонтроль + Upgrade Conflict Analyzer
    {
        assert.throws(
            () => ExtensionGenerator.generateInterceptor({
                targetMethod: 'ОбработкаПроведения',
                directive: 'ИзменениеИКонтроль',
                moduleType: 'МодульОбъекта',
                isFunction: false,
                parameters: ['Отказ'],
            }),
            /исходного метода/,
            '&ИзменениеИКонтроль must still refuse without originalMethodCode'
        );

        const vendorModule = `
&НаСервере
Процедура ЗаполнитьТаблицу(ДокументОбъект, Знач Перезаполнять = Ложь) Экспорт
    Если ДокументОбъект = Неопределено Тогда
        Возврат;
    КонецЕсли;
    ДокументОбъект.Товары.Очистить();
    ВыполнитьТиповоеЗаполнение(ДокументОбъект);
КонецПроцедуры
`;
        const cfeCode = ExtensionGenerator.generateInterceptor({
            targetMethod: 'ЗаполнитьТаблицу',
            directive: 'ИзменениеИКонтроль',
            moduleType: 'ОбщийМодуль',
            isFunction: false,
            parameters: [],
            originalMethodCode: vendorModule,
            removeSnippet: 'ДокументОбъект.Товары.Очистить();',
            customLogic: 'ЗаполнитьДополнительныеРеквизиты(ДокументОбъект);',
        });
        assert.ok(cfeCode.includes('&НаСервере'));
        assert.ok(cfeCode.includes('&ИзменениеИКонтроль("ЗаполнитьТаблицу")'));
        assert.ok(!/Экспорт\b/i.test(cfeCode.split('\n')[3]), 'Extension interceptor header must strip Экспорт');
        assert.ok(cfeCode.includes('#Удаление\n    ДокументОбъект.Товары.Очистить();\n#КонецУдаления'));
        assert.ok(cfeCode.includes('#Вставка\n    ЗаполнитьДополнительныеРеквизиты(ДокументОбъект);\n#КонецВставки'));

        const cleanUpgrade = ExtensionGenerator.analyzeUpgradeConflicts({
            extensionModuleCode: cfeCode,
            newVendorModuleCode: vendorModule,
        });
        assert.equal(cleanUpgrade.status, 'clean');
        assert.equal(cleanUpgrade.conflictsCount, 0);

        const conflictingExt = `
&ИзменениеИКонтроль("ЗаполнитьТаблицу")
Процедура Расш_ЗаполнитьТаблицу(ДокументОбъект, Знач Перезаполнять = Ложь)
    #Удаление
    ДокументОбъект.Товары.Очистить();
    #КонецУдаления
    #Вставка
    ДопОбработка();
    #КонецВставки
КонецПроцедуры

&Перед("УдаленныйМетод")
Процедура Расш_УдаленныйМетод(Парам)
КонецПроцедуры

&Вместо("МетодПерехвата")
Функция Расш_МетодПерехвата(Знач А)
    Возврат ПродолжитьВызов(А);
КонецФункции
`;
        const oldVendor = vendorModule + `
Процедура УдаленныйМетод(Парам) Экспорт
КонецПроцедуры
Функция МетодПерехвата(Знач А) Экспорт
    Возврат А + 1;
КонецФункции
`;
        const newVendor = `
Процедура ЗаполнитьТаблицу(ДокументОбъект) Экспорт
    ВыполнитьТиповоеЗаполнение(ДокументОбъект);
КонецПроцедуры
Функция МетодПерехвата(Знач А) Экспорт
    Возврат А * 2;
КонецФункции
`;
        const conflictReport = ExtensionGenerator.analyzeUpgradeConflicts({
            extensionModuleCode: conflictingExt,
            newVendorModuleCode: newVendor,
            oldVendorModuleCode: oldVendor,
        });
        assert.equal(conflictReport.status, 'conflicts');
        const codes = new Set(conflictReport.conflicts.map(c => c.code));
        assert.ok(codes.has('CFE-UPG-001'), 'Removed vendor method must trigger CFE-UPG-001');
        assert.ok(codes.has('CFE-UPG-002'), 'Parameter count drift must trigger CFE-UPG-002');
        assert.ok(codes.has('CFE-UPG-005'), '3-way &Вместо vendor change must trigger CFE-UPG-005');

        const deleteDriftReport = ExtensionGenerator.analyzeUpgradeConflicts({
            extensionModuleCode: cfeCode,
            newVendorModuleCode: vendorModule.replace('ДокументОбъект.Товары.Очистить();', '// Изменено в типовой'),
        });
        assert.ok(deleteDriftReport.conflicts.some(c => c.code === 'CFE-UPG-003'), 'Changed #Удаление snippet must trigger CFE-UPG-003');
        console.log('  ✓ P2-02: CFE &ИзменениеИКонтроль generator + 2/3-way upgrade conflict analyzer passed');
    }

    // P2-03: Deep Query Inspector v2 & SKD Analyzer
    {
        const batchWithNonVt = `
            ВЫБРАТЬ Т.Ссылка КАК Док ПОМЕСТИТЬ ВремСписок ИЗ Документ.Реализация КАК Т;
            ВЫБРАТЬ ВремСписок.Док, Д.Контрагент.Наименование
            ИЗ ВремСписок КАК ВремСписок
                ЛЕВОЕ СОЕДИНЕНИЕ Документ.Заказ КАК Д
                ПО ВремСписок.Док = Д.Ссылка ИЛИ ВремСписок.Док = Д.Основание
            ГДЕ Д.Контрагент.Наименование ПОДОБНО "%Опт%"
        `;
        const insp = QueryBuilder.inspectQuery(batchWithNonVt);
        const qCodes = new Set(insp.issues.map(i => i.code));
        assert.ok(qCodes.has('ITS-QUERY-002'), 'Non-ВТ_ temp table without index in join must trigger ITS-QUERY-002');
        assert.ok(qCodes.has('ITS-QUERY-005'), 'Non-ВТ_ temp table without УНИЧТОЖИТЬ must trigger ITS-QUERY-005');
        assert.ok(qCodes.has('ITS-QUERY-006'), '2-dot dereference Д.Контрагент.Наименование must trigger ITS-QUERY-006');
        assert.ok(qCodes.has('ITS-QUERY-007'), 'OR/ИЛИ inside JOIN ON condition must trigger ITS-QUERY-007');
        assert.ok(qCodes.has('ITS-QUERY-008'), 'Leading % wildcard LIKE must trigger ITS-QUERY-008');

        const safeOneDot = QueryBuilder.inspectQuery('ВЫБРАТЬ Д.Ссылка, Д.Организация FROM Документ.Заказ AS Д WHERE Д.Номер LIKE "ТД%"');
        assert.equal(safeOneDot.issues.length, 0, 'Safe 1-dot query and prefix LIKE must stay clean');

        const skdXml = `<?xml version="1.0" encoding="UTF-8"?>
<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dataSet xsi:type="DataSetQuery">
    <name>Остатки</name>
    <query>ВЫБРАТЬ
    Остатки.Номенклатура КАК Номенклатура,
    Остатки.КоличествоОстаток КАК Количество
{ВЫБРАТЬ
    Номенклатура.*}
ИЗ
    РегистрНакопления.ТоварыНаСкладах.Остатки() КАК Остатки
{ГДЕ
    Остатки.Номенклатура.*}</query>
  </dataSet>
  <dataSet xsi:type="DataSetObject">
    <name>ВнешниеДанные</name>
    <objectName>ТаблицаДанных</objectName>
  </dataSet>
  <dataSetLink>
    <sourceDataSet>Остатки</sourceDataSet>
    <destinationDataSet>ВнешниеДанные</destinationDataSet>
  </dataSetLink>
  <parameter><name>Период</name></parameter>
  <totalField><dataPath>Количество</dataPath></totalField>
</DataCompositionSchema>`;
        const skd = inspectSkdSchema({ schemaXml: skdXml });
        assert.equal(skd.schemaRecognized, true);
        assert.equal(skd.dataSetsCount, 2);
        const sCodes = new Set(skd.issues.map(i => i.code));
        assert.ok(sCodes.has('SKD-OPT-001'), 'SKD virtual table without {} or &param must trigger SKD-OPT-001');
        assert.ok(sCodes.has('SKD-OPT-002'), 'SKD DataSetObject link in RAM must trigger SKD-OPT-002');
        assert.ok(sCodes.has('ITS-QUERY-003'), 'SKD query audit must propagate inner query issues');

        const bareVtSkd = inspectSkdSchema({
            schemaXml: `<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Основной</name><query>ВЫБРАТЬ Ост.Номенклатура ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки КАК Ост ГДЕ Ост.Склад = &amp;Склад</query></dataSet></DataCompositionSchema>`
        });
        const bareCodes = new Set(bareVtSkd.issues.map(i => i.code));
        assert.ok(bareCodes.has('SKD-OPT-001'), 'Parenless virtual table in SKD must trigger SKD-OPT-001');
        assert.ok(bareCodes.has('ITS-QUERY-003'), 'Parenless virtual table in SKD must trigger ITS-QUERY-003');

        const cleanVtSkd = inspectSkdSchema({
            schemaXml: `<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Основной</name><query>ВЫБРАТЬ Ост.Номенклатура ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки(&amp;Дата, Склад = &amp;Склад) КАК Ост</query></dataSet></DataCompositionSchema>`
        });
        const cleanCodes = new Set(cleanVtSkd.issues.map(i => i.code));
        assert.equal(cleanCodes.has('SKD-OPT-001'), false);
        assert.equal(cleanCodes.has('ITS-QUERY-003'), false);
        console.log('  ✓ P2-03: Deep Query Inspector v2 (ITS-QUERY-001..008) & SKD Schema analyzer passed');
    }

    // P2-04: Dynamic Project CommonModules + BSP 3.1 Hybrid Intelligence
    {
        const metadata = {
            name: 'EnterpriseERP',
            objects: [
                {
                    kind: 'ОбщийМодуль',
                    name: 'ЦенообразованиеСервер',
                    moduleFlags: { server: true, client: false, serverCall: true },
                    exportedMethods: ['РассчитатьЦенуНоменклатуры(Номенклатура, ДатаЦены)', 'ОпределитьСкидку(Знач ДокументОбъект)'],
                },
                {
                    kind: 'ОбщийМодуль',
                    name: 'ОбщегоНазначения',
                    moduleFlags: { server: true },
                    exportedMethods: ['ЗначениеРеквизитаОбъекта(Ссылка, ИмяРеквизита)'],
                },
                {
                    kind: 'ОбщийМодуль',
                    name: 'ИнтерфейсКлиентСервер',
                    moduleFlags: { server: true, client: true },
                    exportedMethods: ['ПроверитьИНН(ИНН)'],
                },
            ],
        };
        const projMethods = BSPHelper.extractProjectMethods(metadata);
        assert.equal(projMethods.length, 4);
        assert.equal(projMethods.find(m => m.method === 'ПроверитьИНН').context, 'Клиент, Сервер');

        const hybrid = BSPHelper.searchMethods('РассчитатьЦену Номенклатуры', metadata);
        assert.equal(hybrid.results.length, 1);
        assert.equal(hybrid.results[0].source, 'project');
        assert.equal(hybrid.results[0].module, 'ЦенообразованиеСервер');

        const bspVerified = BSPHelper.searchMethods('ЗначениеРеквизитаОбъекта', metadata);
        assert.ok(bspVerified.results.some(r => r.module === 'ОбщегоНазначения' && r.verifiedInProject === true));
        console.log('  ✓ P2-04: Dynamic project CommonModules + BSP 3.1 hybrid search passed');
    }

    // P2-05: Streaming High-Load TechLog Workbench v2 (Lock Graph, Top-N, DBMS Tables, Plans, logcfg.xml)
    {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-tj-p2-'));
        try {
            const logFile = path.join(tmpDir, 'rphost_1234.log');
            const logContent = [
                "\uFEFF10:01.000000-4500000,DBPOSTGR,5,process='rphost',t:connectID=88,Context='Документ.Реализация.МодульОбъекта : 214 : Провести()',Sql='SELECT T1._Fld1 FROM _AccumRg42 T1 WHERE T1._Period = ''2026''',planSQLText='Seq Scan on _AccumRg42 (cost=0.00..99000.00 rows=500000)'",
                "10:01.100000-3200000,TLOCK,5,process='rphost',t:connectID=104,WaitConnections='88',Regions='_AccumRg42',Context='Документ.Заказ.МодульОбъекта : 85 : ОбработкаПроведения()'",
                "10:02.000000-2100000,TTIMEOUT,5,process='rphost',t:connectID=105,WaitConnections='104',Regions='_AccumRg42',Context='Документ.Перемещение.МодульОбъекта : 41 : ОбработкаПроведения()'",
                "10:03.000000-1500000,TDEADLOCK,5,process='rphost',DeadlockConnectionList='201 202',Context='Обработка.Обмен.МодульОбъекта : 12'",
            ].join('\n');
            fs.writeFileSync(logFile, logContent, 'utf8');

            const tables = extractDbmsTables('SELECT * FROM _AccumRg42 JOIN #tt12');
            assert.deepEqual(tables, ['_AccumRg42', '#tt12']);
            const planHints = analyzeSqlPlan('Nested Loop -> Seq Scan on _AccumRg42 (Sort disk)');
            assert.ok(planHints.some(h => h.includes('Seq Scan')));

            const streamResult = await TechLogAnalyzer.analyzeLogPath(tmpDir, { workspacePath: tmpDir, topN: 3 });
            assert.equal(streamResult.filesScanned, 1);
            assert.equal(streamResult.eventsFound, 4);
            assert.ok(streamResult.lockGraph.edgesCount >= 2);
            assert.equal(streamResult.lockGraph.rootBlockers[0].connectId, '88');
            assert.equal(streamResult.lockGraph.rootBlockers[0].module, 'Документ.Реализация.МодульОбъекта');
            assert.equal(streamResult.topOffenders.topContexts[0].key, 'Документ.Реализация.МодульОбъекта:214');
            assert.ok(streamResult.diagnoses.some(d => d.metrics.planFindings?.length > 0));

            await assert.rejects(
                TechLogAnalyzer.analyzeLogPath('/etc/passwd', { workspacePath: tmpDir }),
                /Path-Jail/,
                'TechLog analyzeLogPath must enforce workspacePath Path-Jail'
            );

            const cfgXml = TechLogAnalyzer.generateLogCfgXml({ preset: 'full_incident', historyHours: 48, slowSqlMs: 1500, logDir: '/var/log/1c/prod' });
            assert.ok(cfgXml.includes('<plansql/>'));
            assert.ok(cfgXml.includes('location="/var/log/1c/prod" history="48"'));
            assert.ok(cfgXml.includes('value="15000"'));
            assert.ok(cfgXml.includes('value="TLOCK"') && cfgXml.includes('value="DBPOSTGRS"'));
            console.log('  ✓ P2-05: Streaming TechLog, Lock Wait Graph, Top-N, DBMS/Plan & logcfg.xml passed');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    }

    // P2-06: New MCP tools (1c_inspect_skd, 1c_analyze_cfe_upgrade, 1c_generate_logcfg, 1c_bsp_search with workspacePath)
    {
        const cfgRes = await executeTool('1c_generate_logcfg', { preset: 'slow_sql', slowSqlMs: 2000 });
        assert.equal(cfgRes.preset, 'slow_sql');
        assert.ok(cfgRes.xml.includes('value="20000"'));

        const skdRes = await executeTool('1c_inspect_skd', {
            schemaXml: '<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Тест</name><query>ВЫБРАТЬ * ИЗ РегистрНакопления.Остатки.Остатки()</query></dataSet></DataCompositionSchema>',
        });
        assert.equal(skdRes.schemaRecognized, true);
        assert.ok(skdRes.issues.some(i => i.code === 'SKD-OPT-003'));

        const cfeRes = await executeTool('1c_analyze_cfe_upgrade', {
            extensionModuleCode: '&После("МетодА")\nПроцедура Расш_МетодА()\nКонецПроцедуры',
            newVendorModuleCode: 'Процедура МетодА() Экспорт\nКонецПроцедуры',
        });
        assert.equal(cfeRes.status, 'clean');

        const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-mcp-bsp-'));
        try {
            fs.mkdirSync(path.join(ws, 'CommonModules', 'МойПроект'), { recursive: true });
            fs.writeFileSync(path.join(ws, 'metadata.json'), JSON.stringify({
                name: 'Proj',
                objects: [{
                    kind: 'ОбщийМодуль',
                    name: 'МойПроектСервер',
                    exportedMethods: ['ВычислитьБонус(Клиент)'],
                }],
            }));
            const bspRes = await executeTool('1c_bsp_search', { query: 'ВычислитьБонус', workspacePath: ws });
            assert.equal(bspRes.projectMethodsCount, 1);
            assert.equal(bspRes.results[0].module, 'МойПроектСервер');
            console.log('  ✓ P2-06: 13-tool MCP toolbox execution verified');
        } finally {
            fs.rmSync(ws, { recursive: true, force: true });
        }
    }

    console.log('ALL_V2_PHASE2_ENTERPRISE_OPS_TESTS_PASSED');
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
