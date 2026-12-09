'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// Provide lightweight vscode mock for modules referencing VS Code APIs outside Extension Host.
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === 'vscode') {
    const store = new Map();
    return {
      Uri: { file: f => ({ fsPath: f, scheme: 'file', toString: () => `file://${f}` }) },
      Range: class { constructor(a, b) { this.start = a; this.end = b; } },
      Position: class { constructor(line, character) { this.line = line; this.character = character; } },
      Selection: class { constructor(a, b) { this.start = a; this.end = b; this.active = b; this.isEmpty = a.line === b.line && a.character === b.character; } },
      ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
      EventEmitter: class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} },
      ExtensionMode: { Production: 1 },
      workspace: {
        isTrusted: true,
        workspaceFolders: [],
        textDocuments: [],
        getConfiguration: () => ({
          get: (_k, def) => def,
          inspect: () => ({}),
        }),
      },
      window: { activeTextEditor: undefined },
      env: { clipboard: { writeText: async () => {} } },
      commands: { executeCommand: async () => {} },
      __store: store,
    };
  }
  return origLoad.call(this, req, parent, isMain);
};

const ROOT = path.resolve(__dirname, '..');

async function run() {
  // 1. Batch Runner v3 & Query Self-Heal + runAiTask autoSelfHeal
  const { parseRunnerProfile, parseRunnerRequest, splitQueryBatchStatements, assertBatchOrSingleQuery } = require(path.join(ROOT, 'out/entities/runner/model/queryJob'));
  const { profile: makeProfile, request: makeRequest } = require('./helpers/runnerData');
  const batchQuery = [
    'ВЫБРАТЬ Т.Ссылка КАК Док ПОМЕСТИТЬ ВТ_Док ИЗ Документ.ЗаказКлиента КАК Т ГДЕ Т.Дата >= &ДатаНач;',
    'ВЫБРАТЬ Д.Док КАК Ссылка ИЗ ВТ_Док КАК Д',
  ].join('\n');
  assert.equal(splitQueryBatchStatements(batchQuery).length, 2);
  assertBatchOrSingleQuery(batchQuery);
  const { publicKey } = crypto.generateKeyPairSync('ed25519');
  const v3Profile = parseRunnerProfile({ ...makeProfile(publicKey), schemaVersion: 3, kind: 'query_batch_fixture_v3' });
  const v3Req = parseRunnerRequest({
    ...makeRequest(v3Profile, batchQuery, false),
    schemaVersion: 3,
    parameters: [{ name: 'ДатаНач', value: { type: 'date', value: '2026-12-01T00:00:00' } }],
  });
  assert.equal(v3Req.schemaVersion, 3);
  assert.equal(v3Req.query, batchQuery);

  const { validateQueryAgainstMetadata, collectSelfHealQueryIssues, buildQuerySelfHealPrompt } = require(path.join(ROOT, 'out/features/run-query/model/querySelfHeal'));
  const sampleMeta = {
    name: 'TestERP',
    isDemoFallback: false,
    objects: [
      {
        kind: 'РегистрНакопления',
        name: 'ТоварыНаСкладах',
        fields: [
          { name: 'Номенклатура', role: 'dimension', type: 'CatalogRef.Номенклатура' },
          { name: 'Количество', role: 'resource', type: 'Number' },
        ],
      },
    ],
  };
  const metaIssues = validateQueryAgainstMetadata(
    'Запрос.Текст = "ВЫБРАТЬ Ост.НесуществующееПоле, Ост.Количество ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки() КАК Ост";',
    sampleMeta
  );
  assert.ok(metaIssues.some(i => i.code === 'METADATA-FLD-001' && i.message.includes('НесуществующееПоле')));
  assert.ok(metaIssues.some(i => i.recommendation.includes('КоличествоОстаток')));
  const healPrompt = buildQuerySelfHealPrompt('Поле не найдено "НесуществующееПоле"');
  assert.match(healPrompt, /Исправь BSL-код/i);
  assert.ok(collectSelfHealQueryIssues('Запрос.Текст = "ВЫБРАТЬ * ИЗ Справочник.Номенклатура";', sampleMeta).length >= 1);

  // Verify runAiTask autoSelfHeal when enableAutoSelfHeal === true
  const { runAiTask, captureSnippetContext } = require(path.join(ROOT, 'out/features/ai-task/api/runTask'));
  const { NormaHubClient } = require(path.join(ROOT, 'out/normahubClient'));
  const origComplete = NormaHubClient.complete;
  const origGetApiKey = NormaHubClient.getApiKey;
  let llmCalls = 0;
  NormaHubClient.getApiKey = async () => 'nr_hub_test_key_local';
  NormaHubClient.complete = async (_key, _model, _sys, user) => {
    llmCalls += 1;
    if (llmCalls === 1) {
      return 'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Т.Ссылка ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки КАК Т ЛЕВОЕ СОЕДИНЕНИЕ Справочник.Валюты КАК В ПО Т.Номенклатура = В.Ссылка";';
    }
    assert.match(user, /ITS-QUERY-003|Исправь/);
    return 'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Т.Номенклатура ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки() КАК Т";';
  };
  try {
    const healed = await runAiTask(
      { secrets: { get: async () => 'nr_hub_test_key_local' }, globalState: { get: () => undefined, update: async () => {} } },
      'query',
      'Остатки товаров',
      captureSnippetContext(''),
      undefined,
      undefined,
      { enableAutoSelfHeal: true }
    );
    assert.equal(llmCalls, 2, 'enableAutoSelfHeal must run 1 repair pass when ITS-QUERY-003 is present');
    assert.match(healed.code, /Остатки\(\)/);
  } finally {
    NormaHubClient.complete = origComplete;
    NormaHubClient.getApiKey = origGetApiKey;
  }

  // 2. Managed Forms parser, ITS-FORM-001/002/003 & context injection
  const { inspectManagedForm } = require(path.join(ROOT, 'out/features/managed-forms/model/formInspector'));
  const formXml = `<?xml version="1.0" encoding="UTF-8"?>
<Form xmlns="http://v8.1c.ru/8.3/xcf/logform">
  <Attributes>
    <Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type><MainAttribute>true</MainAttribute></Attribute>
    <Attribute name="Список" id="2"><Type><v8:Type>cfg:DynamicList</v8:Type></Type><Settings xsi:type="DynamicList"><CustomQuery>true</CustomQuery><QueryText>ВЫБРАТЬ * ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки</QueryText></Settings></Attribute>
  </Attributes>
  <ChildItems><Table name="СписокТабл" id="3"><DataPath>Список</DataPath><Events><Event name="Selection">СписокВыбор</Event></Events></Table></ChildItems>
  <Commands><Command name="Заполнить" id="1"><Action>ЗаполнитьНаКлиенте</Action></Command></Commands>
</Form>`;
  const formBsl = [
    '&НаКлиенте',
    'Процедура СписокПриАктивизацииСтроки(Элемент)',
    '\tОбновитьДанныеНаСервере();',
    'КонецПроцедуры',
    '&НаСервере',
    'Процедура ОбновитьДанныеНаСервере()',
    '\tРезультат = 1 + 1;',
    'КонецПроцедуры',
  ].join('\n');
  const formRes = inspectManagedForm({ formXml, moduleCode: formBsl });
  assert.equal(formRes.recognized, true);
  assert.ok(formRes.issues.some(i => i.code === 'ITS-FORM-001'));
  assert.ok(formRes.issues.some(i => i.code === 'ITS-FORM-002'));
  assert.ok(formRes.issues.some(i => i.code === 'ITS-FORM-003'));
  assert.match(formRes.contextSummary, /Список/);

  // 3. Persistent Disk Cache for MetadataScanner
  const { MetadataScanner } = require(path.join(ROOT, 'out/metadataScanner'));
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bsl-roadmap-'));
  try {
    const diskCacheDir = path.join(tmpRoot, 'meta-cache');
    const wsDir = path.join(tmpRoot, 'cfg');
    fs.mkdirSync(path.join(wsDir, 'Catalogs'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>DiskCacheERP</Name></Properties></Configuration></MetaDataObject>');
    fs.writeFileSync(path.join(wsDir, 'Catalogs', 'ТестСправочник.xml'), '<MetaDataObject><Catalog><Properties><Name>ТестСправочник</Name></Properties></Catalog></MetaDataObject>');
    MetadataScanner.setDiskCacheDirectory(diskCacheDir);
    MetadataScanner.clearCache(wsDir);
    const firstScan = await MetadataScanner.scanWorkspace(wsDir);
    assert.equal(firstScan.objects[0].name, 'ТестСправочник');
    const cacheFiles = fs.readdirSync(diskCacheDir).filter(f => f.endsWith('.json'));
    assert.equal(cacheFiles.length, 1, 'Disk cache must persist 1 JSON index file');
    MetadataScanner.clearMemoryCacheOnly?.();
    const secondScan = await MetadataScanner.scanWorkspace(wsDir);
    assert.equal(secondScan.objects[0].name, 'ТестСправочник');
    MetadataScanner.clearCache(wsDir);
    assert.equal(fs.readdirSync(diskCacheDir).filter(f => f.endsWith('.json')).length, 0);
  } finally {
    MetadataScanner.setDiskCacheDirectory(undefined);
  }

  // 4. Full .CFE project upgrade audit (CFE-PRJ-001 + conflicts)
  const { auditCfeProjectUpgrade } = require(path.join(ROOT, 'out/features/cfe/model/cfeProjectUpgrade'));
  const cfeDir = path.join(tmpRoot, 'cfe');
  const vendorDir = path.join(tmpRoot, 'vendor');
  fs.mkdirSync(path.join(cfeDir, 'Documents'), { recursive: true });
  fs.mkdirSync(path.join(vendorDir, 'Documents'), { recursive: true });
  fs.writeFileSync(path.join(cfeDir, 'Documents', 'Отсутствующий.bsl'), '&После("ПриЗаписи")\nПроцедура Расш_ПриЗаписи(Отказ)\nКонецПроцедуры');
  fs.writeFileSync(path.join(cfeDir, 'Documents', 'Заказ.bsl'), '&Вместо("ОбработкаПроведения")\nПроцедура Расш_ОбработкаПроведения(Отказ)\n\tПродолжитьВызов(Отказ);\nКонецПроцедуры');
  fs.writeFileSync(path.join(vendorDir, 'Documents', 'Заказ.bsl'), 'Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры');
  const cfeReport = auditCfeProjectUpgrade({ extensionRootPath: cfeDir, newVendorRootPath: vendorDir, workspacePath: tmpRoot });
  assert.equal(cfeReport.modulesWithInterceptors, 2);
  assert.equal(cfeReport.status, 'conflicts');
  assert.ok(cfeReport.criticalCount >= 2, `Expected CFE-PRJ-001 + signature conflict, got ${cfeReport.criticalCount}`);

  // 5. Deep SKD semantic checks & SKD XML generator
  const { inspectSkdSchema } = require(path.join(ROOT, 'out/features/skd/model/skdInspector'));
  const { generateSkdSchemaXml } = require(path.join(ROOT, 'out/features/skd/model/skdGenerator'));
  const badSkdXml = `<?xml version="1.0"?>
<DataCompositionSchema>
  <dataSet xsi:type="DataSetQuery"><name>Данные</name><query>ВЫБРАТЬ Номенклатура, Сумма ИЗ Документ.Заказ</query><autoFillFields>false</autoFillFields></dataSet>
  <calculatedField><dataPath>Маржа</dataPath><expression>Выручка - Себестоимость</expression></calculatedField>
  <totalField><dataPath>НесуществующийИтог</dataPath><expression>Сумма(НесуществующийИтог)</expression></totalField>
  <dataSetLink><sourceDataSet>Данные</sourceDataSet><destinationDataSet>Данные2</destinationDataSet><sourceExpression>НеизвестноеПоле</sourceExpression><destinationExpression>Поле2</destinationExpression></dataSetLink>
</DataCompositionSchema>`;
  const skdDiag = inspectSkdSchema({ schemaXml: badSkdXml });
  assert.ok(skdDiag.issues.some(i => i.code === 'SKD-CALC-001'));
  assert.ok(skdDiag.issues.some(i => i.code === 'SKD-TOT-001'));
  assert.ok(skdDiag.issues.some(i => i.code === 'SKD-LINK-001'));
  const genSkd = generateSkdSchemaXml({ queryText: 'ВЫБРАТЬ Док.Номенклатура, Док.Сумма ИЗ Документ.Заказ КАК Док ГДЕ Док.Период = &Период И Док.ВидОперации = "Продажа"', title: 'Продажи' });
  assert.match(genSkd.xml, /<DataCompositionSchema\b/);
  assert.match(genSkd.xml, /"Продажа"/);
  assert.ok(genSkd.fields.includes('Номенклатура') && genSkd.resources.includes('Сумма') && genSkd.parameters.includes('Период'));
  const roundSkd = inspectSkdSchema({ schemaXml: genSkd.xml });
  assert.equal(roundSkd.dataSetsCount, 1);
  assert.equal(roundSkd.issues.length, 0, `Generated SKD should have 0 audit issues, got ${JSON.stringify(roundSkd.issues)}`);
  const genSkdBsl = generateSkdSchemaXml({ queryText: 'Запрос.Текст = "ВЫБРАТЬ Спр.Ссылка, Спр.Количество ИЗ Справочник.Товары КАК Спр";' });
  assert.ok(genSkdBsl.fields.includes('Ссылка') && genSkdBsl.resources.includes('Количество'));

  // 6. Module Business Passport & YAxUnit generator & CI formatters
  const { generateModulePassport } = require(path.join(ROOT, 'out/features/module-passport/model/modulePassport'));
  const { generateYAxUnitTest } = require(path.join(ROOT, 'out/features/yaxunit/model/yaxunitGenerator'));
  const { formatGitDiffAsSarif, formatGitDiffAsGitLabCodeQuality } = require(path.join(ROOT, 'out/features/git-review/model/ciReportFormatters'));
  const postingBsl = [
    'Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт',
    '\tДвижения.ТоварыНаСкладах.Записывать = Истина;',
    '\tДвижение = Движения.ТоварыНаСкладах.Добавить();',
    '\tДвижение.ВидДвижения = ВидДвиженияНакопления.Расход;',
    '\tЗапрос = Новый Запрос("ВЫБРАТЬ Ссылка ИЗ Документ.Заказ");',
    'КонецПроцедуры',
  ].join('\n');
  const passport = generateModulePassport({ code: postingBsl, moduleName: 'РеализацияТоваров' });
  assert.ok(passport.registersAffected.includes('ТоварыНаСкладах'));
  assert.match(passport.mermaidDiagram, /flowchart LR/);
  const yax = generateYAxUnitTest({ code: postingBsl, moduleName: 'РеализацияТоваров', isObjectModule: true });
  assert.match(yax.code, /#Область ПрограммныйИнтерфейс/);
  assert.match(yax.code, /ИсполняемыеСценарии/);
  assert.match(yax.code, /НачатьТранзакцию/);

  const sampleReview = {
    filesReviewed: 1,
    changedLinesCount: 2,
    customRulesCount: 0,
    issuesCount: 1,
    issues: [{ file: 'Doc/Module.bsl', rule: 'ITS-UI-003', severity: 'error', line: 5, message: 'Модальный вызов', suggestion: 'ПоказатьВопрос' }],
    report: '## Review',
    teamRulesText: '',
  };
  const sarif = formatGitDiffAsSarif(sampleReview);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results[0].ruleId, 'ITS-UI-003');
  const gitlab = formatGitDiffAsGitLabCodeQuality(sampleReview);
  assert.equal(gitlab[0].check_name, 'ITS-UI-003');
  assert.equal(gitlab[0].severity, 'critical');

  // 7. ROI Telemetry, DLP Sandbox, Master Guide CSP & EPF XML
  const roi = require(path.join(ROOT, 'out/shared/security/roiTelemetry'));
  roi.configureRoiTelemetry(undefined);
  roi.resetRoiStats();
  roi.recordRoiEvent('aiDraftsAppliedTotal', 2);
  roi.recordRoiDlpSummary({ totalRedactions: 3, categories: { connection_password: 2, pii_inn: 1 } });
  const stats = roi.getRoiStats();
  assert.equal(stats.aiDraftsAppliedTotal, 2);
  assert.equal(stats.dlpRedactionsTotal, 3);
  assert.equal(stats.dlpSecretsCount, 2);
  assert.equal(stats.dlpPiiCount, 1);
  const dlpOut = roi.previewDlpScrub('Pwd="Secret123"; ИНН="7707083893"');
  assert.ok(dlpOut.totalRedactions >= 2 && dlpOut.restoredExact);

  const { masterGuideMarkup } = require(path.join(ROOT, 'out/features/master-guide/ui/masterGuide'));
  const mgHtml = masterGuideMarkup();
  assert.ok(!/\sstyle="/i.test(mgHtml), 'Master Guide markup must not use inline styles');
  assert.ok(!/\son(?:click|change|input)=/i.test(mgHtml), 'Master Guide markup must not use inline event handlers');
  assert.ok(fs.existsSync(path.join(ROOT, 'epf/xml/NormaHubCopilot.xml')));
  assert.ok(fs.existsSync(path.join(ROOT, 'epf/xml/NormaHubCopilot/Forms/Форма/Ext/Form.xml')));

  // 8. Persistent --worker & CI --cli modes in dist/toolbox-cli.js
  const cliPath = path.join(ROOT, 'dist', 'toolbox-cli.js');
  const mcpPackage = require('../packages/mcp/package.json');
  const packageSpec = `${mcpPackage.name}@${mcpPackage.version}`;
  const windows = process.platform === 'win32';
  const workspace = path.join(tmpRoot, '1C export');
  for (const client of ['claude', 'cursor', 'windsurf', 'zed']) {
    const run = spawnSync(process.execPath, [cliPath, '--print-mcp-config', client, '--workspace', workspace], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, '');
    const key = client === 'zed' ? 'context_servers' : 'mcpServers';
    assert.deepEqual(JSON.parse(run.stdout), {
      [key]: {
        '1c-copilot': {
          command: windows ? 'cmd' : 'npx',
          args: windows ? ['/c', 'npx', '-y', packageSpec] : ['-y', packageSpec],
          env: { MCP_ALLOWED_WORKSPACE_ROOT: workspace },
        },
      },
    });
  }
  const fromCwd = spawnSync(process.execPath, [cliPath, '--print-mcp-config=zed'], { cwd: tmpRoot, encoding: 'utf8' });
  assert.equal(fromCwd.status, 0, fromCwd.stderr);
  assert.equal(JSON.parse(fromCwd.stdout).context_servers['1c-copilot'].env.MCP_ALLOWED_WORKSPACE_ROOT, fs.realpathSync(tmpRoot));
  for (const args of [[], ['unsupported']]) {
    const invalid = spawnSync(process.execPath, [cliPath, '--print-mcp-config', ...args], { encoding: 'utf8' });
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    assert.match(invalid.stderr, /claude\|cursor\|windsurf\|zed/);
  }
  const emptyWorkspace = spawnSync(process.execPath, [cliPath, '--print-mcp-config', 'zed', '--workspace='], { encoding: 'utf8' });
  assert.equal(emptyWorkspace.status, 1);
  assert.equal(emptyWorkspace.stdout, '');
  assert.match(emptyWorkspace.stderr, /--workspace/);
  const diffTmp = path.join(tmpRoot, 'bad.diff');
  fs.writeFileSync(
    diffTmp,
    [
      'diff --git a/Mod.bsl b/Mod.bsl',
      '+++ b/Mod.bsl',
      '@@ -1,0 +1,5 @@',
      '+Для Каждого Стр Из ТЗ Цикл',
      '+\tЗапрос = Новый Запрос("ВЫБРАТЬ * ИЗ Справочник.Товары");',
      '+\tЗапрос.Выполнить();',
      '+КонецЦикла;',
      '+Предупреждение("Modal");',
      '',
    ].join('\n'),
  );
  const cliErrRun = spawnSync('node', [cliPath, '--cli', 'review-diff', '--diff-file', diffTmp, '--format', 'sarif', '--fail-on', 'error'], { encoding: 'utf8' });
  assert.equal(cliErrRun.status, 2, `CLI should exit 2 on error finding, stderr=${cliErrRun.stderr}`);
  const parsedSarifCli = JSON.parse(cliErrRun.stdout);
  assert.equal(parsedSarifCli.version, '2.1.0');
  assert.ok(parsedSarifCli.runs[0].results.some(r => r.ruleId === 'ITS-PERF-001'));
  const cliPassRun = spawnSync('node', [cliPath, '--cli', 'review-diff', '--diff-file', diffTmp, '--format', 'gitlab', '--fail-on', 'none'], { encoding: 'utf8' });
  assert.equal(cliPassRun.status, 0);
  const parsedGlCli = JSON.parse(cliPassRun.stdout);
  assert.ok(Array.isArray(parsedGlCli) && parsedGlCli.length >= 2);
  const warnOnlyTmp = path.join(tmpRoot, 'warn.diff');
  fs.writeFileSync(warnOnlyTmp, 'diff --git a/Warn.bsl b/Warn.bsl\n+++ b/Warn.bsl\n@@ -1,0 +1,1 @@\n+Предупреждение("Modal");\n');
  const cliWarnErrGate = spawnSync('node', [cliPath, '--cli', 'review-diff', '--diff-file', warnOnlyTmp, '--format', 'sarif', '--fail-on', 'error'], { encoding: 'utf8' });
  assert.equal(cliWarnErrGate.status, 0, 'Warning-only diff must exit 0 under --fail-on error');
  const cliWarnStrictGate = spawnSync('node', [cliPath, '--cli', 'review-diff', '--diff-file', warnOnlyTmp, '--format', 'sarif', '--fail-on', 'warning'], { encoding: 'utf8' });
  assert.equal(cliWarnStrictGate.status, 2, 'Warning-only diff must exit 2 under --fail-on warning');
  const cliCfeRun = spawnSync('node', [cliPath, '--cli', 'audit-cfe-upgrade', '--extension', cfeDir, '--vendor', vendorDir, '--format', 'json', '--fail-on', 'error'], { encoding: 'utf8' });
  assert.equal(cliCfeRun.status, 2);
  assert.ok(JSON.parse(cliCfeRun.stdout).criticalCount >= 2);

  await new Promise((resolve, reject) => {
    const worker = spawn('node', [cliPath, '--worker'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines = [];
    worker.stdout.setEncoding('utf8');
    let buf = '';
    worker.stdout.on('data', chunk => {
      buf += chunk;
      while (buf.includes('\n')) {
        const idx = buf.indexOf('\n');
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) lines.push(JSON.parse(line));
        if (lines.length === 2) {
          worker.stdin.end();
        }
      }
    });
    worker.on('close', code => {
      try {
        assert.equal(code, 0);
        assert.equal(lines.length, 2);
        assert.equal(lines[0].id, 1);
        assert.ok(lines[0].result.fields.includes('Сумма'));
        assert.equal(lines[1].id, 2);
        assert.match(lines[1].result.code, /ИсполняемыеСценарии/);
        resolve();
      } catch (e) {
        reject(e);
      }
    });
    worker.on('error', reject);
    worker.stdin.write(JSON.stringify({ id: 1, name: '1c_generate_skd', arguments: { queryText: 'ВЫБРАТЬ Сумма ИЗ Док.А' } }) + '\n');
    worker.stdin.write(JSON.stringify({ id: 2, name: '1c_generate_yaxunit', arguments: { code: 'Функция Ф() Экспорт\nВозврат 1;\nКонецФункции' } }) + '\n');
  });

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log('Roadmap 2-9 Senior QA suite passed: Runner v3, Self-Heal, Worker/CLI, Managed Forms, Disk Cache, CFE Upgrade, Deep SKD, Passport, YAxUnit, ROI/DLP Sandbox & Master Guide.');
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
