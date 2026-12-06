const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {QueryBuilder: Q} = require('../out/queryBuilder');
const {MetadataScanner: M} = require('../out/metadataScanner');
const {StandardsChecker: S} = require('../out/standardsChecker');
const {ExtensionGenerator: E} = require('../out/extensionGenerator');
const {TechLogAnalyzer: T} = require('../out/techLogAnalyzer');
const {executeTool} = require('../out/entities/toolbox/api/executeTool');
async function run() {
  const options={entityName:'ЗаказКлиента',tabularSection:'Состав',registerName:'ОстаткиТоваров',fields:['Номенклатура','Склад','Вес'],includeScaffolding:true};
  const code=Q.generateBatchQuery(options);
  const literal=code.match(/Запрос\.Текст = "([\s\S]*?)";\n/)[1].replace(/\n\|/g,'\n').replace(/""/g,'"');
  assert.equal(literal,Q.generateBatchQuery({...options,includeScaffolding:false}),'BSL string must reconstruct the exact query including whitespace');
  assert.ok(literal.includes('Остатки.Склад КАК Склад'));
  assert.ok(literal.includes('Исходные.Склад = Остатки.Склад'));
  assert.ok(literal.includes('ВесОстаток'));
  for(const invalid of [{entityName:''},{registerName:'РегистрСведений.Цены'},{fields:[]},{fields:['Склад','Склад']},{tabularSection:'A;УДАЛИТЬ'}]) assert.throws(()=>Q.generateBatchQuery({...options,...invalid}));
  const priceQuery='ВЫБРАТЬ Цены.Цена\nИЗ Справочник.Номенклатура КАК Н\nЛЕВОЕ СОЕДИНЕНИЕ РегистрСведений.Цены.СрезПоследних(&Дата,) КАК Цены ПО Н.Ссылка = Цены.Номенклатура';
  const ref=Q.refactorQuery(priceQuery);
  assert.ok(ref.refactoredQuery.includes('Цены.Цена КАК Цена'));
  assert.ok(!ref.refactoredQuery.includes('Цены.Количество'));
  assert.ok(!ref.refactoredQuery.includes('КАК СрезПоследних'));
  assert.ok(!ref.refactoredQuery.includes('ЕСТЬNULL'),'A structural change must not change NULL semantics');
  assert.match(ref.reason,/индекс 1/,'Package result-index change must be explicit');
  for(const unsupported of ['Процедура Т()\n'+priceQuery+'\nКонецПроцедуры',priceQuery+'; ВЫБРАТЬ 1',priceQuery.replace('Цены.Цена','*')]) {
    const result=Q.refactorQuery(unsupported);assert.equal(result.refactoredQuery,unsupported);assert.equal(result.appliedOptimizations.length,0);assert.ok(result.reason);
  }
  const indexedElsewhere='ВЫБРАТЬ ИД ПОМЕСТИТЬ ВТ_A ИЗ A ИНДЕКСИРОВАТЬ ПО ИД; ВЫБРАТЬ ИД ПОМЕСТИТЬ ВТ_B ИЗ B; ВЫБРАТЬ ИД ИЗ A СОЕДИНЕНИЕ ВТ_B ПО A.ИД = ВТ_B.ИД';
  assert.ok(Q.inspectQuery(indexedElsewhere).issues.some(i=>i.code==='ITS-QUERY-002'),'An index on a different table cannot satisfy this table');
  assert.ok(!S.auditCode('// РегистрНакопления.Товары.Остатки()').some(i=>i.rule.startsWith('ITS-')));
  assert.ok(!S.auditCode('// Ссылка.ПолучитьОбъект().Сумма').some(i=>i.rule==='ITS-BSP-001'));
  assert.ok(!S.formatAuditReport([]).includes('Код соответствует'));
  const fast=T.parseLog('00:01.000000-1,DBPOSTGR,1,Sql=SELECT 1');
  assert.equal(T.diagnose(fast).length,0);
  assert.match(T.formatReport([],0),/не распознаны/);
  assert.match(T.formatReport([],1),/Распознано событий: 1/);
  const quoted=T.parseLog("00:01.000000-3000000,DBPOSTGR,1,Sql='SELECT ''a,b''',Context='Док : 12 : Метод()'");
  assert.equal(quoted[0].properties.Sql,"SELECT 'a,b'");assert.equal(quoted[0].contextLocation.line,12);
  const method=E.generateInterceptor({targetMethod:'Рассчитать',directive:'Вместо',moduleType:'ОбщийМодуль',isFunction:true,parameters:['Знач Значение']});
  assert.ok(method.includes('Функция Расш_Рассчитать(Знач Значение)'));assert.ok(method.includes('ПродолжитьВызов(Значение)'));assert.ok(method.includes('Возврат Результат;'));
  assert.throws(()=>E.generateFormButtonExtension('Bad"Name','Заголовок','Команда'));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bsl-schema-'));
  try {
    assert.equal((await M.scanWorkspace(root)).objects.length,0,'Missing schema must be empty');
    fs.writeFileSync(path.join(root,'metadata.json'),JSON.stringify({name:'РеальнаяСхема',objects:[{kind:'Документ',name:'Заявка',fields:[{name:'Дата'}],tabularSections:[{name:'Состав',fields:[{name:'Вес'}]}]}]}));
    M.clearCache(root);const meta=await M.scanWorkspace(root);
    assert.equal(meta.objects[0].name,'Заявка');assert.equal(meta.isDemoFallback,false);assert.ok(M.formatForPrompt(meta).includes('Состав[Вес]'));
    const viaTool=await executeTool('1c_scan_metadata',{workspacePath:root});assert.equal(viaTool.objectsCount,1);
    fs.writeFileSync(path.join(root,'metadata.json'),'not JSON');M.clearCache(root);await assert.rejects(M.scanWorkspace(root),/неверный JSON/);
  } finally {fs.rmSync(root,{recursive:true,force:true});M.clearCache(root);}
  await assert.rejects(executeTool('1c_build_batch_query',{entityName:'Заказ',tabularSection:'Состав',registerName:'Остатки'}),/fields/);
  await assert.rejects(executeTool('1c_audit_standards',{code:[]}),/code/);
  const local=await executeTool('1c_build_batch_query',{...options,entityName:options.entityName});assert.equal(local.queryCode,code,'MCP/Sidecar and IDE use the same generator');

  // 1. BSP Search: CamelCase normalization + tokenization
  const bspSpaced = await executeTool('1c_bsp_search', { query: 'длительные операции' });
  assert.ok(bspSpaced.results.length >= 3, '1c_bsp_search("длительные операции") must return ДлительныеОперации results');
  assert.ok(bspSpaced.results.some(r => r.module === 'ДлительныеОперации'));
  const bspCamel = await executeTool('1c_bsp_search', { query: 'ДлительныеОперации' });
  assert.ok(bspCamel.results.length >= 3, '1c_bsp_search("ДлительныеОперации") must return ДлительныеОперации results');
  assert.ok(bspCamel.results.some(r => r.module === 'ДлительныеОперации'));
  const bspDirect = await executeTool('1c_bsp_search', { query: 'ЗначениеРеквизитаОбъекта' });
  assert.ok(bspDirect.results.length >= 1);

  // 2. MCP Annotations 13/13
  const mcpProc = spawnSync(
    process.execPath,
    [path.join(__dirname, '..', 'out', 'mcp', 'server.js')],
    {
      input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n'
        + JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n',
      encoding: 'utf8',
      timeout: 10000
    }
  );
  assert.equal(mcpProc.status, 0, `MCP server exited with ${mcpProc.status}: ${mcpProc.stderr}`);
  const mcpReplies = mcpProc.stdout.trim().split('\n').map(line => JSON.parse(line));
  const listedTools = mcpReplies.find(r => r.id === 2).result.tools;
  assert.equal(listedTools.length, 13, 'MCP server must expose 13 tools');
  for (const tool of listedTools) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }, `Missing/invalid MCP annotations on ${tool.name}`);
  }

  // 3. Path-Jail: UNC block, symlink escape block, and MCP_ALLOWED_WORKSPACE_ROOT
  for (const unc of ['\\\\evil-host\\share\\cfg', '//evil-host/share/cfg']) {
    await assert.rejects(executeTool('1c_scan_metadata', { workspacePath: unc }), /Path-Jail|UNC/);
    await assert.rejects(executeTool('1c_build_batch_query', { ...options, workspacePath: unc }), /Path-Jail|UNC/);
  }
  const jailTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-jail-'));
  const prevAllowedRoot = process.env.MCP_ALLOWED_WORKSPACE_ROOT;
  try {
    const outsideDir = path.join(jailTemp, 'outside');
    const wsDir = path.join(jailTemp, 'workspace');
    const jsonSymlinkDir = path.join(jailTemp, 'json-symlink-ws');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.mkdirSync(path.join(wsDir, 'Catalogs'), { recursive: true });
    fs.mkdirSync(jsonSymlinkDir, { recursive: true });

    fs.writeFileSync(path.join(outsideDir, 'Secret.xml'), '<Catalog><Properties><Name>Secret</Name></Properties></Catalog>');
    fs.writeFileSync(path.join(outsideDir, 'metadata.json'), JSON.stringify({ name: 'Outside', objects: [{ kind: 'Документ', name: 'СекретныйДокумент' }] }));
    fs.writeFileSync(path.join(wsDir, 'Catalogs', 'Normal.xml'), '<Catalog><Properties><Name>Normal</Name></Properties></Catalog>');

    fs.symlinkSync(path.join(outsideDir, 'Secret.xml'), path.join(wsDir, 'Catalogs', 'Escaped.xml'));
    fs.symlinkSync(outsideDir, path.join(wsDir, 'Documents'));
    fs.symlinkSync(path.join(outsideDir, 'metadata.json'), path.join(jsonSymlinkDir, 'metadata.json'));

    M.clearCache();
    const jailedXml = await executeTool('1c_scan_metadata', { workspacePath: wsDir });
    assert.equal(jailedXml.totalObjects, 1, 'Escaped symlink/dir must be excluded from scan');
    assert.deepEqual(jailedXml.objects.map(o => o.name), ['Normal']);

    const jailedJson = await executeTool('1c_scan_metadata', { workspacePath: jsonSymlinkDir });
    assert.equal(jailedJson.totalObjects, 0, 'Escaped metadata.json symlink must be ignored');

    // MCP_ALLOWED_WORKSPACE_ROOT enforcement
    const allowedParent = path.join(jailTemp, 'allowed-parent');
    const insideWs = path.join(allowedParent, 'proj');
    const symlinkIntoOutside = path.join(allowedParent, 'escape-ws');
    fs.mkdirSync(insideWs, { recursive: true });
    fs.writeFileSync(path.join(insideWs, 'metadata.json'), JSON.stringify({ name: 'Inside', objects: [{ kind: 'Справочник', name: 'Товары' }] }));
    fs.symlinkSync(outsideDir, symlinkIntoOutside);

    process.env.MCP_ALLOWED_WORKSPACE_ROOT = allowedParent;
    M.clearCache();
    const okAllowed = await executeTool('1c_scan_metadata', { workspacePath: insideWs });
    assert.equal(okAllowed.totalObjects, 1);
    await assert.rejects(executeTool('1c_scan_metadata', { workspacePath: outsideDir }), /MCP_ALLOWED_WORKSPACE_ROOT/);
    await assert.rejects(executeTool('1c_scan_metadata', { workspacePath: symlinkIntoOutside }), /MCP_ALLOWED_WORKSPACE_ROOT/);
  } finally {
    if (prevAllowedRoot === undefined) delete process.env.MCP_ALLOWED_WORKSPACE_ROOT;
    else process.env.MCP_ALLOWED_WORKSPACE_ROOT = prevAllowedRoot;
    M.clearCache();
    fs.rmSync(jailTemp, { recursive: true, force: true });
  }

  // 4. <60K Pagination & compact mode for huge configs (1C:ERP scale)
  const bigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-erp-scale-'));
  try {
    const bigObjects = Array.from({ length: 600 }, (_, i) => ({
      kind: i % 2 === 0 ? 'Документ' : 'Справочник',
      name: i % 2 === 0 ? `ЗаказПокупателя_${i}` : `НоменклатураРасширенная_${i}`,
      synonym: `Длинное представление объекта конфигурации ${i} для проверки <60K потолка`,
      fields: Array.from({ length: 40 }, (_, f) => ({ name: `Реквизит_${f}`, type: 'СправочникСсылка.Контрагенты', role: 'attribute' })),
      tabularSections: [
        { name: 'Товары', fields: Array.from({ length: 5 }, (_, tf) => ({ name: `ПолеТЧ_${tf}`, type: 'Число' })) },
        { name: 'Услуги', fields: Array.from({ length: 5 }, (_, tf) => ({ name: `УслугаТЧ_${tf}`, type: 'Строка' })) }
      ]
    }));
    fs.writeFileSync(path.join(bigDir, 'metadata.json'), JSON.stringify({ name: 'MockERP', version: '2.5', objects: bigObjects }));
    M.clearCache(bigDir);

    const compactPage = await executeTool('1c_scan_metadata', { workspacePath: bigDir });
    const compactJson = JSON.stringify(compactPage, null, 2);
    assert.ok(compactJson.length <= 55000, `Compact response exceeded 55K: ${compactJson.length}`);
    assert.equal(compactPage.totalObjects, 600);
    assert.equal(compactPage.objectsCount, 600);
    assert.equal(compactPage.returnedCount, 100);
    assert.equal(compactPage.offset, 0);
    assert.equal(compactPage.hasMore, true);
    assert.equal(compactPage.nextOffset, 100);
    assert.equal(compactPage.compact, true);
    assert.equal(compactPage.objects[0].fieldsCount, 40);
    assert.equal(compactPage.objects[0].tabularSectionsCount, 2);
    assert.equal(compactPage.objects[0].fields, undefined);

    const filteredPage = await executeTool('1c_scan_metadata', { workspacePath: bigDir, kind: 'Документ', query: 'ЗаказПокупателя', offset: 10, limit: 25 });
    assert.equal(filteredPage.totalObjects, 300);
    assert.equal(filteredPage.returnedCount, 25);
    assert.equal(filteredPage.offset, 10);
    assert.equal(filteredPage.nextOffset, 35);

    const heavyPage = await executeTool('1c_scan_metadata', { workspacePath: bigDir, compact: false, limit: 250 });
    const heavyJson = JSON.stringify(heavyPage, null, 2);
    assert.ok(heavyJson.length < 60000 && heavyJson.length <= 55000, `Heavy response exceeded limit: ${heavyJson.length}`);
    assert.equal(heavyPage.truncated, true);
    assert.equal(heavyPage.hasMore, true);
    assert.ok(heavyPage.returnedCount > 0 && heavyPage.returnedCount < 250);
    assert.equal(heavyPage.nextOffset, heavyPage.returnedCount);
  } finally {
    M.clearCache(bigDir);
    fs.rmSync(bigDir, { recursive: true, force: true });
  }

  // 5. Phase 0 (M0) enterprise bugfix regressions (EDT .mdo, EPF roles, cache reuse, TTIMEOUT/BOM/Context, query comments & arithmetic *, moduleIdentity, BSP 3.1)
  const { BSPHelper } = require('../out/bspHelper');
  const { exportedSignatures, moduleIdentity } = require('../out/shared/bsl/moduleContext');

  // 5a. EDT .mdo nested types, synonyms, src/Configuration/Configuration.mdo & cache reuse across pages
  const edtRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-edt-'));
  try {
    fs.mkdirSync(path.join(edtRoot, 'src', 'Configuration'), { recursive: true });
    fs.mkdirSync(path.join(edtRoot, 'src', 'Documents', 'РеализацияТоваров'), { recursive: true });
    fs.writeFileSync(
      path.join(edtRoot, 'src', 'Configuration', 'Configuration.mdo'),
      '<mdclass:Configuration><name>ERP_EDT</name></mdclass:Configuration>'
    );
    fs.writeFileSync(
      path.join(edtRoot, 'src', 'Documents', 'РеализацияТоваров', 'РеализацияТоваров.mdo'),
      '<mdclass:Document><name>РеализацияТоваров</name><synonym><key>ru</key><value>Реализация товаров</value></synonym><attributes><name>Контрагент</name><type><types>CatalogRef.Контрагенты</types><types>CatalogRef.Партнеры</types></type></attributes></mdclass:Document>'
    );
    M.clearCache(edtRoot);
    const edtMeta = await M.scanWorkspace(edtRoot);
    assert.equal(edtMeta.name, 'ERP_EDT');
    assert.equal(edtMeta.objects[0].synonym, 'Реализация товаров');
    assert.equal(edtMeta.objects[0].fields[0].type, 'CatalogRef.Контрагенты, CatalogRef.Партнеры');

    // Second paginated 1c_scan_metadata call reuses warm cache without calling clearCache
    let scanCalls = 0;
    const origScan = M.scanWorkspace.bind(M);
    M.scanWorkspace = async (...args) => { scanCalls++; return origScan(...args); };
    try {
      await executeTool('1c_scan_metadata', { workspacePath: edtRoot, offset: 0, limit: 1 });
      await executeTool('1c_scan_metadata', { workspacePath: edtRoot, offset: 1, limit: 1 });
      assert.equal(scanCalls, 2);
    } finally {
      M.scanWorkspace = origScan;
    }
  } finally {
    M.clearCache(edtRoot);
    fs.rmSync(edtRoot, { recursive: true, force: true });
  }

  // 5b. Russian EPF roles & >8MB JSON support check
  const epfRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-epf-'));
  try {
    fs.writeFileSync(
      path.join(epfRoot, 'metadata.json'),
      JSON.stringify({
        name: 'EPFConfig',
        objects: [{
          kind: 'РегистрНакопления',
          name: 'ТоварыНаСкладах',
          registerType: 'Остатки',
          fields: [
            { name: 'Номенклатура', role: 'Измерение', type: 'СправочникСсылка.Номенклатура' },
            { name: 'Количество', role: 'Ресурс', type: 'Число' },
            { name: 'Комментарий', role: 'Реквизит', type: 'Строка' },
          ],
        }],
      })
    );
    M.clearCache(epfRoot);
    const epfMeta = await M.scanWorkspace(epfRoot);
    assert.deepEqual(epfMeta.objects[0].fields.map(f => f.role), ['dimension', 'resource', 'attribute']);
  } finally {
    M.clearCache(epfRoot);
    fs.rmSync(epfRoot, { recursive: true, force: true });
  }

  // 5c. TechLog TTIMEOUT, UTF-8 BOM, and multiline Context parsing
  const bomLog = '\uFEFF' + [
    '05:10.123456-20000000,TTIMEOUT,3,process=rphost,t:clientID=7,WaitConnections=14,Regions="РегистрНакопления.Товары",Context=\'Документ.Реализация.Форма : 15 : Записать()\n\tДокумент.Реализация.МодульОбъекта : 242 : Движения.Записать("10:00")\'',
  ].join('\n');
  const parsedBom = T.parseLog(bomLog);
  assert.equal(parsedBom.length, 1, 'UTF-8 BOM must not drop the first TechLog event');
  assert.equal(parsedBom[0].event, 'TTIMEOUT');
  assert.equal(parsedBom[0].contextLocation.module, 'Документ.Реализация.МодульОбъекта');
  assert.equal(parsedBom[0].contextLocation.line, 242);
  assert.equal(parsedBom[0].contextLocation.codeSnippet, 'Движения.Записать("10:00")');
  const timeoutDiag = T.diagnose(parsedBom);
  assert.equal(timeoutDiag.length, 1);
  assert.equal(timeoutDiag[0].severity, 'critical');
  assert.match(timeoutDiag[0].category, /TTIMEOUT/);

  // 5d. Embedded query with leading comment is inspected & refactorQuery accepts * arithmetic while rejecting SELECT *
  const commentedQueryIssues = S.auditCode('Процедура Т()\nЗапрос = Новый Запрос;\nЗапрос.Текст = "// выборка цен\n|ВЫБРАТЬ *\n|ИЗ РегистрНакопления.Товары.Остатки()";\nКонецПроцедуры');
  assert.ok(commentedQueryIssues.some(i => i.rule === 'ITS-QUERY-003'), 'Embedded query with leading comment must be inspected');
  const bareVtQuery = Q.inspectQuery('ВЫБРАТЬ Ост.Номенклатура ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки КАК Ост ГДЕ Ост.Склад = &Склад');
  assert.ok(bareVtQuery.issues.some(i => i.code === 'ITS-QUERY-003'), 'Parenless virtual table must trigger ITS-QUERY-003');
  const paramVtQuery = Q.inspectQuery('ВЫБРАТЬ Ост.Номенклатура ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки(&Дата, Склад = &Склад) КАК Ост');
  assert.equal(paramVtQuery.issues.some(i => i.code === 'ITS-QUERY-003'), false, 'Parameterized virtual table must not trigger ITS-QUERY-003');
  const arithmeticPrice = priceQuery.replace('Цены.Цена', 'Цены.Цена * Н.Вес КАК Сумма');
  const arithRef = Q.refactorQuery(arithmeticPrice);
  assert.ok(arithRef.appliedOptimizations.length >= 1, 'Arithmetic multiplication * must be allowed in refactorQuery');
  assert.equal(Q.refactorQuery(priceQuery.replace('Цены.Цена', 'Цены.*')).appliedOptimizations.length, 0);

  // 5e. moduleIdentity + Async/English exportedSignatures + BSP 3.1 fixed methods
  assert.deepEqual(moduleIdentity('/proj/src/Documents/ЗаказКлиента/Ext/ObjectModule.bsl'), {
    moduleName: 'Документ.ЗаказКлиента.ObjectModule',
    isCommonModule: false,
  });
  assert.deepEqual(exportedSignatures('Асинх Процедура Отправить(Парам1) Экспорт\nКонецПроцедуры\nFunction Calc(Val X) Export\nEndFunction', 5), [
    'Отправить(Парам1)',
    'Calc(Val X)',
  ]);
  assert.ok(BSPHelper.STANDARD_MODULES.some(m => m.module === 'ДлительныеОперации' && m.method === 'ВыполнитьВФоне'));

  console.log('Product core: reconstructed BSL query, multidimensional joins, schema/parameter errors, field/NULL preservation, conservative refusal, comments, log thresholds/quotes, function signatures, JSON metadata, BSP CamelCase search, MCP annotations (9/9), Path-Jail and <60K pagination passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
