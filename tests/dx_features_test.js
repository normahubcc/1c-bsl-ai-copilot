// Unit and host integration tests for Phase D DX capabilities (ITS post-check, selection edit, @metadata mentions, draft history).
const assert = require('node:assert/strict');
const Module = require('node:module');
const { textGeometry } = require('./helpers/textGeometry');

const settings = {
  reasoningModel: 'gpt-6-sol',
  autocompleteModel: 'deepseek-v4.1-flash-1017',
  auditDisabledRules: [],
  draftHistoryLimit: 20,
};
const messages = [];
const edits = [];
const warnings = [];
const infos = [];
const openedDocs = [];
const documents = new Map();
const registeredCommands = {};
const disposable = { dispose() {} };
let receive;
let inputBoxReply = '';
let inputBoxCalls = 0;
let quickPickReply;

const workspaceStore = new Map();

const api = {
  Uri: { parse: value => ({ toString: () => String(value), fsPath: String(value) }) },
  env: { language: 'ru', clipboard: { writeText: async () => {} }, openExternal: async () => true },
  workspace: {
    isTrusted: true,
    workspaceFolders: [{ uri: { scheme: 'file', fsPath: '/work', toString: () => 'file:///work' } }],
    getWorkspaceFolder: () => ({ uri: { scheme: 'file', fsPath: '/work', toString: () => 'file:///work' } }),
    textDocuments: [],
    getConfiguration: () => ({
      get: (k, d) => (settings[k] !== undefined ? settings[k] : d),
      update: async (k, v) => { settings[k] = v; },
    }),
    onDidOpenTextDocument: () => disposable,
    onDidChangeTextDocument: () => disposable,
    onDidSaveTextDocument: () => disposable,
    onDidChangeConfiguration: () => disposable,
    onDidCloseTextDocument: () => disposable,
    createFileSystemWatcher: () => ({ onDidChange: () => disposable, onDidCreate: () => disposable, onDidDelete: () => disposable, dispose() {} }),
    openTextDocument: async uri => {
      if (uri && uri.content !== undefined) {
        const created = { uri: { toString: () => 'untitled:draft' }, languageId: uri.language, getText: () => uri.content };
        openedDocs.push(created);
        return created;
      }
      return documents.get(uri.toString())?.document;
    },
  },
  languages: {
    registerInlineCompletionItemProvider: () => disposable,
    createDiagnosticCollection: () => ({ set() {}, delete() {}, clear() {}, dispose() {} }),
    registerCodeActionsProvider: () => disposable,
  },
  window: {
    activeTextEditor: undefined,
    onDidChangeActiveTextEditor: () => disposable,
    onDidChangeTextEditorSelection: () => disposable,
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    registerWebviewViewProvider: () => disposable,
    createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, dispose() {} }),
    showInformationMessage: msg => { infos.push(msg); return Promise.resolve(); },
    showWarningMessage: msg => { warnings.push(msg); return Promise.resolve(); },
    showErrorMessage: msg => Promise.resolve(msg),
    showInputBox: async () => { inputBoxCalls++; return inputBoxReply; },
    showQuickPick: async items => (typeof quickPickReply === 'function' ? quickPickReply(items) : items?.[0]),
    showTextDocument: async doc => {
      openedDocs.push(doc);
      return documents.get(doc.uri.toString()) || { document: doc };
    },
  },
  commands: {
    registerCommand: (id, fn) => { registeredCommands[id] = fn; return disposable; },
    executeCommand: async id => {
      if (registeredCommands[id]) return registeredCommands[id]();
      return undefined;
    },
  },
  StatusBarAlignment: { Right: 1 },
  ConfigurationTarget: { Global: 1 },
  TextEditorRevealType: { InCenter: 1 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
  CodeActionKind: { QuickFix: 'quickfix' },
  Position: class { constructor(line, character) { Object.assign(this, { line, character }); } },
  Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
  Selection: class { constructor(start, end) { Object.assign(this, { start, end, active: end, isEmpty: start.line === end.line && start.character === end.character }); } },
  InlineCompletionItem: class { constructor(insertText, range) { Object.assign(this, { insertText, range }); } },
  Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
  DiagnosticRelatedInformation: class { constructor(location, message) { Object.assign(this, { location, message }); } },
  Location: class { constructor(uri, range) { Object.assign(this, { uri, range }); } },
  CodeAction: class { constructor(title, kind) { Object.assign(this, { title, kind }); } },
};

const load = Module._load;
Module._load = function (name, ...args) {
  return name === 'vscode' ? api : load.call(this, name, ...args);
};

const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
const { NormaHubClient } = require('../out/normahubClient');
const { MetadataScanner } = require('../out/metadataScanner');
const { parseMetadataMentions, searchMetadataItems } = require('../out/features/project-context/model/metadataMentions');
const { clampDraftHistoryLimit, getDraftHistory, appendDraftHistory, clearDraftHistory } = require('../out/features/ai-task/model/draftHistory');
const { runAiTask } = require('../out/features/ai-task/api/runTask');
const { captureTaskContext } = require('../out/entities/editor-snapshot/api/taskContext');
const extension = require('../out/extension');
Module._load = load;

const last = type => messages.filter(m => m.type === type).at(-1);

function makeEditor(name, code, selStartOffset, selEndOffset) {
  const uri = { scheme: 'file', fsPath: `/work/${name}`, toString: () => `file:///work/${name}` };
  const geo = textGeometry(() => code, api.Position);
  const doc = { uri, fileName: `/work/${name}`, languageId: 'bsl', version: 1, lineCount: code.split('\n').length, getText: r => (r ? code.slice(geo.offsetAt(r.start), geo.offsetAt(r.end)) : code), ...geo };
  const sPos = geo.positionAt(selStartOffset);
  const ePos = geo.positionAt(selEndOffset);
  const selection = new api.Selection(sPos, ePos);
  const ed = {
    document: doc,
    selection,
    revealRange() {},
    edit: async fn => {
      fn({
        insert: (pos, text) => edits.push({ kind: 'insert', name, pos, text }),
        replace: (range, text) => edits.push({ kind: 'replace', name, range, text }),
      });
      doc.version++;
      return true;
    },
  };
  documents.set(uri.toString(), ed);
  return ed;
}

async function run() {
  // 1. Metadata @mentions parser + search ordering + demo fallback + runAiTask RAG boost
  assert.deepEqual(
    parseMetadataMentions('Собери остатки по @Справочник.Номенклатура и @Документ.ЗаказКлиента (@справочник.номенклатура)'),
    ['Справочник.Номенклатура', 'Документ.ЗаказКлиента']
  );

  const manyObjects = [];
  for (let i = 1; i <= 40; i++) {
    manyObjects.push({ kind: 'Справочник', name: `Справочник${String(i).padStart(2, '0')}`, attributes: [{ name: 'Код' }], tabularSections: [] });
  }
  manyObjects.push(
    { kind: 'РегистрСведений', name: 'ЦеныНоменклатуры', synonym: 'Цены', attributes: [{ name: 'Цена' }], tabularSections: [] },
    { kind: 'Справочник', name: 'Номенклатура', synonym: 'Товары', attributes: [{ name: 'Артикул' }], tabularSections: [] },
    { kind: 'РегистрНакопления', name: 'ОстаткиТоваровУникальные', attributes: [{ name: 'Количество' }], tabularSections: [] },
  );
  const realMeta = { name: 'УТ', objects: manyObjects, isDemoFallback: false };
  const searched = searchMetadataItems(realMeta, 'Ном', 12);
  assert.equal(searched[0], 'Справочник.Номенклатура', 'Prefix match must rank before substring match');
  assert.ok(searched.includes('РегистрСведений.ЦеныНоменклатуры'));
  assert.deepEqual(searchMetadataItems({ name: 'Demo', objects: manyObjects, isDemoFallback: true }, 'Ном', 12), []);

  NormaHubClient.getApiKey = async () => 'nr_hub_dx_test';
  NormaHubClient.checkBalance = async () => ({ status: 'active' });
  MetadataScanner.scanWorkspace = async () => realMeta;
  let capturedSystemPrompt = '';
  let nextCompletion = 'Процедура Тест()\n    Сообщить("ОК");\nКонецПроцедуры';
  NormaHubClient.complete = async (_key, _model, sys) => {
    capturedSystemPrompt = sys;
    return nextCompletion;
  };

  const context = {
    subscriptions: [],
    extensionUri: { fsPath: '/ext' },
    secrets: { get: async () => 'nr_hub_dx_test', store: async () => {}, delete: async () => {} },
    globalState: { get: () => 'ru', update: async () => {} },
    workspaceState: {
      get: k => workspaceStore.get(k),
      update: async (k, v) => { workspaceStore.set(k, v); },
    },
  };

  const ed0 = makeEditor('Report.bsl', '// Корень', 0, 0);
  api.window.activeTextEditor = ed0;
  await runAiTask(context, 'code', 'Используй @РегистрНакопления.ОстаткиТоваровУникальные');
  assert.ok(capturedSystemPrompt.includes('ОстаткиТоваровУникальные'), 'Mentioned metadata must be boosted into prompt schema even with 40+ objects');

  // 2. Draft history helpers
  assert.equal(clampDraftHistoryLimit(-5), 0);
  assert.equal(clampDraftHistoryLimit(250), 100);
  assert.equal(clampDraftHistoryLimit('bad'), 20);
  assert.equal(clampDraftHistoryLimit(7.9), 7);

  let updateCalls = 0;
  const zeroCtx = { workspaceState: { get: () => [], update: async () => { updateCalls++; } } };
  await appendDraftHistory(zeroCtx, { kind: 'query', intent: 'Skip', code: 'ВЫБРАТЬ 1', model: 'm', fileName: 'A.bsl' }, 0);
  assert.equal(updateCalls, 0, 'limit=0 must not write workspaceState');

  await appendDraftHistory(context, { kind: 'query', intent: 'First', code: 'ВЫБРАТЬ 1', model: 'm1', fileName: '../sub/First.bsl' }, 2, 1000);
  await appendDraftHistory(context, { kind: 'code', intent: 'Second', code: 'А = 2;', model: 'm2', fileName: 'Second.bsl' }, 2, 2000);
  const histAfterCap = await appendDraftHistory(context, { kind: 'code', intent: 'Third', code: 'А = 3;', model: 'm3', fileName: 'Third.bsl' }, 2, 3000);
  assert.equal(histAfterCap.length, 2);
  assert.equal(histAfterCap[0].intent, 'Third');
  assert.equal(histAfterCap[1].intent, 'Second');
  assert.equal(getDraftHistory(context)[0].id.startsWith('3000-'), true);
  await clearDraftHistory(context);
  assert.deepEqual(getDraftHistory(context), []);

  // 3. Host integration: searchMetadata + post-gen ITS audit + disabledRules + refine + selection edit replace range
  const view = { webview: { html: '', postMessage: m => { messages.push(m); return Promise.resolve(true); }, onDidReceiveMessage: fn => { receive = fn; return disposable; } } };
  const sidebar = new NormaHub1CSidebarProvider({ fsPath: '/ext' }, context);
  await sidebar.resolveWebviewView(view, {}, {});
  await receive({ type: 'webviewReady' });

  await receive({ type: 'searchMetadata', query: 'Ном', tokenStart: 6 });
  const sug = last('metadataSuggestions');
  assert.equal(sug.tokenStart, 6);
  assert.equal(sug.items[0], 'Справочник.Номенклатура');

  // Code post-gen audit (ITS-UI-003 on Предупреждение)
  nextCompletion = 'Процедура Проверка()\n    Предупреждение("Тест");\nКонецПроцедуры';
  await receive({ type: 'generateQuery', intent: 'Предупреди пользователя', taskKind: 'code' });
  const codeDraft = last('queryResult');
  assert.ok(codeDraft.auditTotal >= 1, 'Expected ITS audit finding for Предупреждение');
  assert.ok(codeDraft.auditIssues.some(i => i.rule === 'ITS-UI-003'), JSON.stringify(codeDraft.auditIssues));
  assert.equal(getDraftHistory(context).length, 1);
  assert.equal(getDraftHistory(context)[0].fileName, 'Report.bsl');

  // Query post-gen audit (virtual table JOIN / ITS-QUERY-001)
  nextCompletion = 'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Спр.Ссылка ИЗ Справочник.Номенклатура КАК Спр ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ОстаткиТоваров.Остатки() КАК Ост ПО Спр.Ссылка = Ост.Номенклатура";';
  await receive({ type: 'generateQuery', intent: 'Выборка номенклатуры с остатками', taskKind: 'query' });
  const queryDraft = last('queryResult');
  assert.ok(queryDraft.auditTotal >= 1, `Expected QueryBuilder issue on virtual table JOIN, got: ${JSON.stringify(queryDraft)}`);
  assert.ok(queryDraft.auditIssues.some(i => i.rule === 'ITS-QUERY-001'), JSON.stringify(queryDraft.auditIssues));

  // Disabled rule suppresses ITS-UI-003
  settings.auditDisabledRules = ['ITS-UI-003'];
  nextCompletion = 'Процедура Проверка()\n    Предупреждение("Тест");\nКонецПроцедуры';
  await receive({ type: 'generateQuery', intent: 'Без правила ITS-UI-003', taskKind: 'code' });
  const disabledDraft = last('queryResult');
  assert.ok(!disabledDraft.auditIssues.some(i => i.rule === 'ITS-UI-003'));
  settings.auditDisabledRules = [];

  // Refine clean code sets iteration 2 & auditTotal = 0
  nextCompletion = 'Процедура Проверка()\n    Сообщить("Готово");\nКонецПроцедуры';
  await receive({ type: 'generateQuery', intent: 'Исправь замечание ИТС', refinePreviewId: disabledDraft.previewId, taskKind: 'code' });
  const refinedDraft = last('queryResult');
  assert.equal(refinedDraft.iteration, 2);
  assert.equal(refinedDraft.auditTotal, 0);

  // 4. runSelectionEdit on explicit selection MUST use replace (not insert)
  const moduleCode = 'Процедура Обновить()\n    Сумма = 10;\n    Результат = Сумма;\nКонецПроцедуры';
  const selStart = moduleCode.indexOf('Сумма = 10;');
  const selEnd = moduleCode.indexOf('КонецПроцедуры') - 1;
  api.window.activeTextEditor = makeEditor('Logic.bsl', moduleCode, selStart, selEnd);
  nextCompletion = 'Сумма = 20;\n    Результат = Сумма * 2;';
  await sidebar.runSelectionEdit('Умножь на 2');
  const selDraft = last('queryResult');
  edits.length = 0;
  await receive({ type: 'insertCode', previewId: selDraft.previewId });
  assert.equal(edits.length, 1);
  assert.equal(edits[0].kind, 'replace', 'Selection edit must replace selection range, not insert');
  assert.equal(edits[0].range.start.line, 1);

  // 5. runSelectionEdit with empty cursor inside enclosing procedure expands target to full procedure replace
  const insideOffset = moduleCode.indexOf('Результат');
  api.window.activeTextEditor = makeEditor('Logic2.bsl', moduleCode, insideOffset, insideOffset);
  nextCompletion = 'Процедура Обновить()\n    Сумма = 99;\nКонецПроцедуры';
  await sidebar.runSelectionEdit('Перепиши процедуру');
  const procDraft = last('queryResult');
  edits.length = 0;
  await receive({ type: 'insertCode', previewId: procDraft.previewId });
  assert.equal(edits.length, 1);
  assert.equal(edits[0].kind, 'replace');
  assert.equal(edits[0].range.start.line, 0);
  assert.equal(edits[0].range.end.line, 3);

  // 6. Extension command warning when cursor is outside any procedure & empty selection, and showDraftHistory command opens BSL doc
  extension.activate(context);
  const topOnly = makeEditor('EmptyScope.bsl', '// Просто комментарий в начале модуля', 5, 5);
  api.window.activeTextEditor = topOnly;
  warnings.length = 0;
  inputBoxCalls = 0;
  await registeredCommands['normahub1c.editSelectionWithAi']();
  assert.equal(warnings.length, 1);
  assert.equal(inputBoxCalls, 0, 'Must warn and stop before prompting when there is no selection and no enclosing procedure');

  openedDocs.length = 0;
  quickPickReply = items => items.find(i => !i.clearAction);
  await registeredCommands['normahub1c.showDraftHistory']();
  assert.ok(openedDocs.length >= 1 && openedDocs.at(-1).languageId === 'bsl');

  console.log('DX features test: @mentions RAG, ITS post-check + refine, selection replace + enclosing expansion, and draft history passed.');
}

run().catch(err => { console.error(err); process.exitCode = 1; });
