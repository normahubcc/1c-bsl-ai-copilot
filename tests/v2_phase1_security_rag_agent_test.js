const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { textGeometry } = require('./helpers/textGeometry');

const mockSettings = {
    baseUrl: 'https://api.normahub.cc/v1',
    customModel: '',
    customAutocompleteModel: '',
    customReasoningModel: '',
    autocompleteModel: 'deepseek-v4.1-flash-1017',
    reasoningModel: 'gpt-6.1-sol',
    allowInsecurePrivateHttp: false,
    airGappedOnly: false,
    allowedEndpoints: [],
    proxyUrl: '',
    caCertPath: '',
    dlpEnabled: true,
    dlpRedactPii: false,
    ignoredPaths: [],
    auditLogEnabled: false,
    enableInlineCompletion: true,
    debounceMs: 0,
    requestTimeoutMs: 5000,
    retryUncertainRequests: false,
    auditDisabledRules: [],
};

function resetMockSettings() {
    Object.assign(mockSettings, {
        baseUrl: 'https://api.normahub.cc/v1',
        customModel: '',
        customAutocompleteModel: '',
        customReasoningModel: '',
        autocompleteModel: 'deepseek-v4.1-flash-1017',
        reasoningModel: 'gpt-6.1-sol',
        allowInsecurePrivateHttp: false,
        airGappedOnly: false,
        allowedEndpoints: [],
        proxyUrl: '',
        caCertPath: '',
        dlpEnabled: true,
        dlpRedactPii: false,
        ignoredPaths: [],
        auditLogEnabled: false,
        enableInlineCompletion: true,
        debounceMs: 0,
        requestTimeoutMs: 5000,
        retryUncertainRequests: false,
        auditDisabledRules: [],
    });
}

const mockOpenDocs = [];
const mockFolders = [];
const openedDocMap = new Map();
const disposable = { dispose() {} };

class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range { constructor(start, end) { this.start = start; this.end = end; } }
class Selection { constructor(start, end) { this.start = start; this.end = end; this.active = end; this.isEmpty = start.line === end.line && start.character === end.character; } }
class CodeAction { constructor(title, kind) { this.title = title; this.kind = kind; } }
class WorkspaceEdit { replace() {} insert() {} }

const mockVscode = {
    Position,
    Range,
    Selection,
    CodeAction,
    CodeActionKind: { QuickFix: 'quickfix' },
    InlineCompletionTriggerKind: { Automatic: 1, Invoke: 0 },
    InlineCompletionItem: class { constructor(text, range) { this.insertText = text; this.range = range; } },
    WorkspaceEdit,
    EndOfLine: { LF: 1, CRLF: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    TextEditorRevealType: { InCenter: 1 },
    Uri: {
        file: p => ({ scheme: 'file', fsPath: p, toString: () => `file://${p}` }),
        parse: s => ({ scheme: 'https', toString: () => s }),
        joinPath: (_b, ...parts) => path.join(__dirname, '..', ...parts),
    },
    env: { language: 'ru', clipboard: { writeText: async () => {} }, openExternal: async () => true },
    commands: { executeCommand: async () => {} },
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: () => disposable,
        onDidChangeTextEditorSelection: () => disposable,
        showInformationMessage: () => {},
        showWarningMessage: () => {},
        showErrorMessage: () => {},
        createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
        showTextDocument: async doc => openedDocMap.get(doc.uri.toString()) || { document: doc },
    },
    workspace: {
        isTrusted: true,
        textDocuments: mockOpenDocs,
        workspaceFolders: mockFolders,
        getWorkspaceFolder: uri => {
            const norm = s => {
                const clean = String(s || '').replace(/\\/g, '/').replace(/\/+$/, '');
                return process.platform === 'win32' ? clean.toLowerCase() : clean;
            };
            const target = norm(typeof uri?.toString === 'function' ? uri.toString() : uri);
            return mockFolders.find(f => {
                const base = norm(f.uri.toString());
                return target === base || target.startsWith(`${base}/`);
            });
        },
        getConfiguration: section => section === 'http'
            ? { get: (_k, d) => d }
            : {
                get: (k, d) => (mockSettings[k] !== undefined ? mockSettings[k] : d),
                update: async (k, v) => { mockSettings[k] = v; },
            },
        openTextDocument: async uri => {
            if (uri && uri.content !== undefined) {
                return { uri: { toString: () => 'untitled:res' }, languageId: uri.language, getText: () => uri.content };
            }
            return openedDocMap.get(uri.toString()).document;
        },
    },
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? mockVscode : origLoad.call(this, name, ...args);
};

const { compactInlineScript } = require('../out/shared/webview/compact');
const { DlpScrubSession, scrubOutboundText } = require('../out/shared/security/dlpScrubber');
const { isPathIgnoredForAi, clearIgnorePolicyCache } = require('../out/shared/security/ignorePolicy');
const { getRecentSecurityAuditEvents, clearSecurityAuditEvents } = require('../out/shared/security/auditLogger');
const { resolvePurposeModel } = require('../out/shared/config/models');
const { openHttpsTunnelViaProxy } = require('../out/shared/api/corporateNetwork');
const { NormaHubClient } = require('../out/normahubClient');
const { MetadataScanner } = require('../out/metadataScanner');
const { BSLTokenizer, BSLScopeAnalyzer } = require('../out/bslTokenizer');
const { buildInlineCompletionContext, clearInlineCompletionContextCache } = require('../out/inlineCompletionContext');
const { BSLInlineCompletionProvider } = require('../out/inlineCompletionProvider');
const { MultiTabScanner } = require('../out/multiTabScanner');
const { runAiTask, captureTaskContext } = require('../out/features/ai-task/api/runTask');
const { BSLCodeActionProvider, extractApplyableBslBlock } = require('../out/features/audit-diagnostics/model/quickFixes');
const { captureRangeTarget } = require('../out/features/apply-code/model/previewStore');
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
const { executeTool } = require('../out/entities/toolbox/api/executeTool');

Module._load = origLoad;

function makeDoc(filePath, lines, rootFolder) {
    let text = lines.join('\n');
    const doc = {
        fileName: filePath,
        languageId: 'bsl',
        uri: mockVscode.Uri.file(filePath),
        version: 1,
        isClosed: false,
        lineCount: lines.length,
        lineAt: idx => ({ text: text.split('\n')[idx] ?? '' }),
        getText: range => {
            if (!range) return text;
            const split = text.split('\n');
            const off = (l, c) => split.slice(0, l).join('\n').length + (l > 0 ? 1 : 0) + c;
            return text.slice(off(range.start.line, range.start.character), off(range.end.line, range.end.character));
        },
        ...textGeometry(() => text, Position),
        _setText(next) {
            text = next;
            this.lineCount = next.split('\n').length;
            this.version += 1;
        },
    };
    const ed = {
        document: doc,
        selection: new Selection(new Position(0, 0), new Position(0, 0)),
        edit: async fn => {
            fn({
                insert: (pos, code) => {
                    const offset = doc.offsetAt(pos);
                    doc._setText(text.slice(0, offset) + code + text.slice(offset));
                },
                replace: (range, code) => {
                    const s = doc.offsetAt(range.start);
                    const e = doc.offsetAt(range.end);
                    doc._setText(text.slice(0, s) + code + text.slice(e));
                },
            });
            return true;
        },
    };
    openedDocMap.set(doc.uri.toString(), ed);
    if (rootFolder && !mockFolders.some(f => f.uri.fsPath === rootFolder)) {
        mockFolders.push({ uri: mockVscode.Uri.file(rootFolder) });
    }
    return { doc, ed };
}

async function run() {
    const tempDirs = [];
    const mkTmp = prefix => {
        const realpathNative = fs.realpathSync.native || fs.realpathSync;
        const d = realpathNative(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
        tempDirs.push(d);
        return d;
    };

    try {
        // =====================================================================
        // 1. Webview inline JS compactor preserves URLs, regexes, templates
        // =====================================================================
        {
            const sample = `
                // standalone comment
                const api = "https://api.normahub.cc/v1"; // trailing comment
                const re = /\\{(\\w+)\\}/g;
                const val = a === 1 ? "x" : "y";
                /* multiline
                   comment */
                if (val) {
                    const s = \`lineA
                        lineB\`;
                } else {
                    const b = 2 / 1;
                }
            `;
            const compacted = compactInlineScript(sample);
            new vm.Script(compacted);
            assert.ok(compacted.includes('https://api.normahub.cc/v1'));
            assert.ok(compacted.includes('/\\{(\\w+)\\}/g'));
            assert.ok(compacted.includes('lineA\n                        lineB'));
            assert.ok(!compacted.includes('trailing comment'));
            assert.ok(!compacted.includes('multiline'));
        }
        console.log('  ✓ PA1-01: compactInlineScript lexical safety verified');

        // =====================================================================
        // 2. Client-side DLP Scrubber (secrets + PII + reversible SSE streaming)
        // =====================================================================
        {
            const pemBlock = ['-----BE' + 'GIN PRI' + 'VATE KEY-----', 'MIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8=', '-----END PRI' + 'VATE KEY-----'].join('\n');
            const fakeBearer = 'Bearer tok_' + 'A'.repeat(24);
            const rawText = [
                'СтрокаСоединения = "Srvr=""db01"";Pwd=""MySuperPwd99!"";";',
                'Пароль = \'LocalPass42\';',
                'URL = "https://svc_1c:TopSecretPass@erp.corp.local/api";',
                `Auth = "${fakeBearer}";`,
                pemBlock,
                'ИНН 7707083893 СНИЛС 123-456-789 01 Тел +7 (999) 123-45-67 Почта admin@corp.example',
            ].join('\n');

            const secretOnly = scrubOutboundText(rawText, { enabled: true, redactPii: false });
            assert.ok(!secretOnly.text.includes('MySuperPwd99!'));
            assert.ok(!secretOnly.text.includes('LocalPass42'));
            assert.ok(!secretOnly.text.includes('TopSecretPass'));
            assert.ok(!secretOnly.text.includes('tok_' + 'A'.repeat(24)));
            assert.ok(!secretOnly.text.includes('MIIBVQIBADAN'));
            assert.ok(secretOnly.text.includes('7707083893'), 'PII untouched when redactPii=false');
            assert.equal(secretOnly.restore('Код = "' + secretOnly.text.match(/<REDACTED_SECRET_\d+>/)[0] + '";'), 'Код = "MySuperPwd99!";');

            const withPii = scrubOutboundText(rawText, { enabled: true, redactPii: true });
            assert.ok(!withPii.text.includes('7707083893'));
            assert.ok(!withPii.text.includes('123-456-789 01'));
            assert.ok(!withPii.text.includes('admin@corp.example'));
            assert.ok(!withPii.text.includes('123-45-67'));

            // End-to-end streaming SSE placeholder restoration across split token chunks
            const origHttpsReq = https.request;
            clearSecurityAuditEvents();
            mockSettings.dlpEnabled = true;
            mockSettings.auditLogEnabled = true;
            let sentBody = '';
            try {
                https.request = (_u, _o, cb) => {
                    const req = new EventEmitter();
                    req.write = p => { sentBody = p; };
                    req.destroy = () => {};
                    req.end = () => process.nextTick(() => {
                        const res = new EventEmitter();
                        res.statusCode = 200;
                        res.headers = { 'content-type': 'text/event-stream' };
                        cb(res);
                        const sentPlaceholder = JSON.parse(sentBody).messages[1].content.match(/<REDACTED_SECRET_\d+>/)[0];
                        const splitIdx = 5;
                        const c1 = `Pwd = "${sentPlaceholder.slice(0, splitIdx)}`;
                        const c2 = `${sentPlaceholder.slice(splitIdx)}";`;
                        res.emit('data', `data: ${JSON.stringify({ choices: [{ delta: { content: c1 } }] })}\n\n`);
                        res.emit('data', `data: ${JSON.stringify({ choices: [{ delta: { content: c2 }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
                        res.emit('end');
                    });
                    return req;
                };
                const chunks = [];
                const out = await NormaHubClient.complete(
                    'nr_hub_test',
                    'gpt-6.1-sol',
                    'System',
                    'Соединение = "Pwd=""SecretStreamValue1!"";";',
                    0.1,
                    500,
                    { onToken: d => chunks.push(d) }
                );
                assert.ok(!sentBody.includes('SecretStreamValue1!'), 'Raw password must never touch HTTP wire');
                assert.equal(out, 'Pwd = "SecretStreamValue1!";', 'Placeholder restored seamlessly across split SSE chunks');
                assert.equal(chunks.join(''), 'Pwd = "SecretStreamValue1!";');
                const audits = getRecentSecurityAuditEvents();
                assert.equal(audits.length, 1);
                assert.equal(audits[0].dlpRedactions, 1);
                assert.equal(audits[0].status, 'ok');
                assert.ok(!JSON.stringify(audits[0]).includes('SecretStreamValue1!'));
            } finally {
                https.request = origHttpsReq;
                resetMockSettings();
            }
        }
        console.log('  ✓ PA1-02: DLP Scrubber + reversible SSE chunk restoration + metadata-only audit log passed');

        // =====================================================================
        // 3. .normahubignore / .copilotignore enforcement across all 4 callers
        // =====================================================================
        {
            const ws = mkTmp('bsl-ignore-');
            fs.mkdirSync(path.join(ws, 'Secrets'), { recursive: true });
            fs.mkdirSync(path.join(ws, 'Documents'), { recursive: true });
            fs.writeFileSync(path.join(ws, '.normahubignore'), 'Secrets/**\n!Secrets/PublicStub.bsl\n*Credentials*.bsl\n');
            fs.writeFileSync(path.join(ws, 'Secrets', 'Credentials.bsl'), 'Пароль = "TopSecret";');
            fs.writeFileSync(path.join(ws, 'Secrets', 'PublicStub.bsl'), 'Процедура Публичная() Экспорт\nКонецПроцедуры');
            fs.writeFileSync(path.join(ws, 'Documents', 'Order.bsl'), 'Процедура Провести()\nКонецПроцедуры');

            clearIgnorePolicyCache();
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Secrets', 'Credentials.bsl'), ws), true);
            assert.equal(isPathIgnoredForAi(path.join(ws, 'Secrets', 'PublicStub.bsl'), ws), false);

            const { doc: secretDoc } = makeDoc(path.join(ws, 'Secrets', 'Credentials.bsl'), ['Процедура Т()', '    А = 1;'], ws);
            const { doc: pubDoc } = makeDoc(path.join(ws, 'Documents', 'Order.bsl'), ['Процедура Провести()', '    Б = 1;'], ws);
            const { doc: extraSecretDoc } = makeDoc(path.join(ws, 'Documents', 'PrivateRules.bsl'), ['Процедура Секрет() Экспорт', 'КонецПроцедуры'], ws);
            mockSettings.ignoredPaths = ['**/PrivateRules.bsl'];
            mockOpenDocs.length = 0;
            mockOpenDocs.push(secretDoc, pubDoc, extraSecretDoc);

            let netCalls = 0;
            const origComplete = NormaHubClient.complete;
            NormaHubClient.complete = async () => { netCalls++; return 'x'; };
            try {
                const inlineProvider = new BSLInlineCompletionProvider({ secrets: { get: async () => 'nr_hub_k' } });
                const resIgnored = await inlineProvider.provideInlineCompletionItems(
                    secretDoc,
                    new Position(1, 10),
                    { triggerKind: 0 },
                    { isCancellationRequested: false, onCancellationRequested: () => disposable }
                );
                assert.equal(resIgnored, null);
                assert.equal(netCalls, 0, 'Ignored active file must make 0 network requests');

                const inlineCtx = await buildInlineCompletionContext(pubDoc, new Position(1, 10), { workspaceRoot: ws });
                assert.equal(inlineCtx.neighboringModules.length, 0, 'Ignored neighbor tabs must be excluded from inline context');
                const multiTabText = MultiTabScanner.getOpenModulesContext(pubDoc);
                assert.equal(multiTabText, '', 'Ignored neighbor tabs must be excluded from MultiTabScanner');

                mockVscode.window.activeTextEditor = openedDocMap.get(secretDoc.uri.toString());
                await assert.rejects(
                    runAiTask({ secrets: { get: async () => 'nr_hub_k' }, subscriptions: [] }, 'code', 'Дополни метод', captureTaskContext()),
                    /исключён правилами/
                );
                assert.equal(netCalls, 0, 'Ignored file in runAiTask must abort before network call');
            } finally {
                NormaHubClient.complete = origComplete;
                mockOpenDocs.length = 0;
                mockFolders.length = 0;
                openedDocMap.clear();
                resetMockSettings();
            }
        }
        console.log('  ✓ PA1-03: .normahubignore / ignoredPaths guard inline, MultiTab, and runAiTask passed');

        // =====================================================================
        // 4. Corporate Network, Proxy CONNECT, Private HTTP, Air-Gap & Split BYOM
        // =====================================================================
        {
            mockSettings.customModel = 'legacy-fallback';
            mockSettings.customAutocompleteModel = 'qwen2.5-coder:7b';
            mockSettings.customReasoningModel = 'deepseek-r1:32b';
            const cfg = mockVscode.workspace.getConfiguration('normahub1c');
            assert.equal(resolvePurposeModel('autocompleteModel', cfg, true), 'qwen2.5-coder:7b');
            assert.equal(resolvePurposeModel('reasoningModel', cfg, true), 'deepseek-r1:32b');
            assert.equal(resolvePurposeModel('autocompleteModel', cfg, false), 'deepseek-v4.1-flash-1017');

            // Private HTTP opt-in vs remote/metadata strict block
            assert.throws(() => NormaHubClient.validateBaseUrl('http://10.20.30.40:8000/v1'), /HTTP/);
            mockSettings.allowInsecurePrivateHttp = true;
            const lan = NormaHubClient.validateBaseUrl('http://10.20.30.40:8000/v1');
            assert.equal(lan.isTrustedPrivateHttp, true);
            assert.equal(NormaHubClient.validateBaseUrl('http://vllm.corp.local/v1').isTrustedPrivateHttp, true);
            assert.throws(() => NormaHubClient.validateBaseUrl('http://remote-unencrypted.example/v1'), /HTTP/);
            assert.throws(() => NormaHubClient.validateBaseUrl('http://169.254.169.254/v1'), /metadata/);

            mockSettings.baseUrl = 'http://10.20.30.40:8000/v1';
            assert.equal(NormaHubClient.allowsKeylessBaseUrl(), true);

            mockSettings.airGappedOnly = true;
            assert.throws(() => NormaHubClient.validateBaseUrl('https://api.normahub.cc/v1'), /airGappedOnly/);
            assert.equal(NormaHubClient.validateBaseUrl('https://llm.corp.local/v1').url, 'https://llm.corp.local/v1');

            mockSettings.allowedEndpoints = ['*.corp.local'];
            assert.throws(() => NormaHubClient.validateBaseUrl('http://10.20.30.40:8000/v1'), /allowedEndpoints/);

            // Proxy CONNECT test against local ephemeral HTTP server
            const connectHeadersSeen = [];
            const proxyServer = http.createServer();
            proxyServer.on('connect', (req, clientSocket) => {
                connectHeadersSeen.push({ url: req.url, auth: req.headers['proxy-authorization'] });
                clientSocket.write('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
                clientSocket.destroy();
            });
            await new Promise(resolve => proxyServer.listen(0, '127.0.0.1', resolve));
            try {
                const port = proxyServer.address().port;
                await assert.rejects(
                    openHttpsTunnelViaProxy(new URL(`http://alice:p%40ssw0rd@127.0.0.1:${port}`), new URL('https://llm.corp.local:443'), 3000),
                    err => !err.message.includes('p@ssw0rd') && !err.message.includes('alice') && /407/.test(err.message)
                );
                assert.equal(connectHeadersSeen[0].url, 'llm.corp.local:443');
                assert.equal(connectHeadersSeen[0].auth, 'Basic ' + Buffer.from('alice:p@ssw0rd').toString('base64'));
            } finally {
                await new Promise(resolve => proxyServer.close(resolve));
                resetMockSettings();
            }
        }
        console.log('  ✓ PA1-04: Split BYOM, Private LAN HTTP, Air-Gap, AllowedEndpoints, Proxy CONNECT passed');

        // =====================================================================
        // 5. Async Context Engine v2 (26 kinds, CFE Adopted, >2MB, Granular Watcher)
        // =====================================================================
        {
            const erpRoot = mkTmp('bsl-erp-v2-');
            const cf = path.join(erpRoot, 'src', 'cf');
            fs.mkdirSync(path.join(cf, 'CommonModules', 'УчетНДС', 'Ext'), { recursive: true });
            fs.mkdirSync(path.join(cf, 'Enums', 'СтавкиНДС'), { recursive: true });
            fs.mkdirSync(path.join(cf, 'AccountingRegisters', 'Хозрасчетный'), { recursive: true });
            fs.mkdirSync(path.join(cf, 'DefinedTypes', 'ДенежнаяСумма'), { recursive: true });
            fs.mkdirSync(path.join(cf, 'EventSubscriptions', 'ПриЗаписиЗаказа'), { recursive: true });
            fs.mkdirSync(path.join(cf, 'Documents', 'БольшойДокумент'), { recursive: true });
            fs.mkdirSync(path.join(erpRoot, 'src', 'cfe', 'МоеРасширение', 'Documents', 'ЗаказКлиента'), { recursive: true });

            fs.writeFileSync(path.join(cf, 'Configuration.xml'), '<MetaDataObject><Configuration><Properties><Name>КорпERP</Name></Properties></Configuration></MetaDataObject>');
            fs.writeFileSync(
                path.join(cf, 'CommonModules', 'УчетНДС', 'УчетНДС.xml'),
                '<MetaDataObject><CommonModule><Properties><Name>УчетНДС</Name><Server>true</Server><Privileged>true</Privileged><ReturnValuesReuse>DuringSession</ReturnValuesReuse></Properties></CommonModule></MetaDataObject>'
            );
            fs.writeFileSync(
                path.join(cf, 'CommonModules', 'УчетНДС', 'Ext', 'Module.bsl'),
                'Функция РассчитатьСтавкуНДС(Документ) Экспорт\n Возврат 20;\nКонецФункции\n'
            );
            fs.writeFileSync(
                path.join(cf, 'Enums', 'СтавкиНДС', 'СтавкиНДС.xml'),
                '<MetaDataObject><Enum><Properties><Name>СтавкиНДС</Name></Properties><ChildObjects><EnumValue><Properties><Name>Ставка20</Name></Properties></EnumValue><EnumValue><Properties><Name>БезНДС</Name></Properties></EnumValue></ChildObjects></Enum></MetaDataObject>'
            );
            fs.writeFileSync(
                path.join(cf, 'AccountingRegisters', 'Хозрасчетный', 'Хозрасчетный.xml'),
                '<MetaDataObject><AccountingRegister><Properties><Name>Хозрасчетный</Name></Properties><ChildObjects><Dimension><Properties><Name>Организация</Name><Indexing>Index</Indexing></Properties></Dimension><Resource><Properties><Name>Сумма</Name></Properties></Resource></ChildObjects></AccountingRegister></MetaDataObject>'
            );
            fs.writeFileSync(
                path.join(cf, 'DefinedTypes', 'ДенежнаяСумма', 'ДенежнаяСумма.xml'),
                '<MetaDataObject><DefinedType><Properties><Name>ДенежнаяСумма</Name><Type><v8:Type>xs:decimal</v8:Type></Type></Properties></DefinedType></MetaDataObject>'
            );
            fs.writeFileSync(
                path.join(cf, 'EventSubscriptions', 'ПриЗаписиЗаказа', 'ПриЗаписиЗаказа.xml'),
                '<MetaDataObject><EventSubscription><Properties><Name>ПриЗаписиЗаказа</Name><Handler>CommonModule.ОбработкаДокументов.ПередЗаписью</Handler></Properties></EventSubscription></MetaDataObject>'
            );
            const bigPad = '<!-- ' + 'X'.repeat(2_300_000) + ' -->';
            fs.writeFileSync(
                path.join(cf, 'Documents', 'БольшойДокумент', 'БольшойДокумент.xml'),
                `<MetaDataObject><Document><Properties><Name>БольшойДокумент</Name></Properties><ChildObjects><Attribute><Properties><Name>ОсобоеПоле</Name><Indexing>Index</Indexing></Properties></Attribute></ChildObjects></Document>${bigPad}</MetaDataObject>`
            );
            fs.writeFileSync(
                path.join(erpRoot, 'src', 'cfe', 'МоеРасширение', 'Documents', 'ЗаказКлиента', 'ЗаказКлиента.xml'),
                '<MetaDataObject><Document><Properties><Name>ЗаказКлиента</Name><ObjectBelonging>Adopted</ObjectBelonging></Properties></Document></MetaDataObject>'
            );

            MetadataScanner.clearCache(erpRoot);
            const meta = await MetadataScanner.scanWorkspace(erpRoot);
            assert.equal(meta.name, 'КорпERP');
            const cm = meta.objects.find(o => o.kind === 'ОбщийМодуль' && o.name === 'УчетНДС');
            assert.ok(cm && cm.moduleFlags.server && cm.moduleFlags.privileged && cm.moduleFlags.returnValuesReuse === 'DuringSession');
            assert.deepEqual(cm.exportedMethods, ['РассчитатьСтавкуНДС(Документ)']);

            const enu = meta.objects.find(o => o.kind === 'Перечисление' && o.name === 'СтавкиНДС');
            assert.deepEqual(enu.enumValues, ['Ставка20', 'БезНДС']);

            const accReg = meta.objects.find(o => o.kind === 'РегистрБухгалтерии');
            assert.ok(accReg && accReg.fields.find(f => f.name === 'Организация').indexing === 'Index');

            const defType = meta.objects.find(o => o.kind === 'ОпределяемыйТип');
            assert.equal(defType.definedType, 'xs:decimal');

            const evtSub = meta.objects.find(o => o.kind === 'ПодпискаНаСобытие');
            assert.equal(evtSub.eventHandler, 'CommonModule.ОбработкаДокументов.ПередЗаписью');

            const bigDoc = meta.objects.find(o => o.name === 'БольшойДокумент');
            assert.ok(bigDoc && bigDoc.fields[0].name === 'ОсобоеПоле', '> 2 MB ERP XML must be parsed');

            const cfeDoc = meta.objects.find(o => o.extensionName === 'МоеРасширение');
            assert.ok(cfeDoc && cfeDoc.belonging === 'Adopted');

            assert.equal(MetadataScanner.classifyWatchedPath(path.join(cf, 'Documents', 'Заказ', 'Forms', 'ФормаДокумента', 'Ext', 'Form.xml')), 'ignore');
            assert.equal(MetadataScanner.classifyWatchedPath(path.join(cf, 'ConfigDumpInfo.xml')), 'ignore');
            assert.equal(MetadataScanner.classifyWatchedPath(path.join(cf, 'Documents', 'Заказ.xml')), 'metadata-schema');
            assert.equal(MetadataScanner.classifyWatchedPath(path.join(cf, 'CommonModules', 'УчетНДС', 'Ext', 'Module.bsl')), 'common-module-bsl');
        }
        console.log('  ✓ PA1-05 & PA1-06: Async 26-kind MetadataScanner, CommonModules, CFE, >2MB XML, Granular Watcher passed');

        // =====================================================================
        // 6. BSLTokenizer v2 & Targeted RAG at 600-object ERP Scale
        // =====================================================================
        {
            const bslCode = [
                '&НаСервере',
                '&Вместо("ПриОткрытии")',
                'Асинх Функция ОбработатьЗапрос(',
                '    Знач ДокСсылка,',
                '    ДатаСреза) Экспорт',
                '    Перем Итог;',
                '    Объект.ЛожноеПоле = 1;',
                '    Ждать ДолгийВызов();',
                '    ТекстЗапроса = "ВЫБРАТЬ * ИЗ РегистрНакопления.ОстаткиТоваров КАК Т";',
                '    Возврат Истина;',
                'КонецФункции',
            ].join('\n');
            const t1 = BSLTokenizer.tokenizeCached('file:///T.bsl', 1, bslCode);
            const t2 = BSLTokenizer.tokenizeCached('file:///T.bsl', 1, bslCode);
            assert.equal(t1, t2, 'Same (uri, version, len) must reuse cached tokens');
            const scope = BSLScopeAnalyzer.analyzeScopeAtPosition(t1, 10, 5);
            assert.equal(scope.currentMethod.name, 'ОбработатьЗапрос');
            assert.equal(scope.currentMethod.isAsync, true);
            assert.equal(scope.currentMethod.isExport, true, 'Multiline Export must be detected');
            assert.equal(scope.compilationDirective, '&НаСервере', 'Stacked directives keep execution context');
            assert.ok(scope.localVariables.includes('ДокСсылка') && scope.localVariables.includes('Итог'));
            assert.ok(!scope.localVariables.includes('ЛожноеПоле'), 'Object property writes must not pollute localVariables');
            assert.ok(scope.referencedMetadata.includes('РегистрНакопления.ОстаткиТоваров'));

            // 600-object ERP Targeted RAG test (#520 must beat alphabetical #001-#030)
            const ragWs = mkTmp('bsl-rag-600-');
            const objs = [];
            for (let i = 1; i <= 599; i++) {
                const name = i === 520 ? 'РеализацияТоваровУслуг' : `АА_Справочник_${String(i).padStart(3, '0')}`;
                const kind = i === 520 ? 'Документ' : 'Справочник';
                objs.push({
                    kind,
                    name,
                    fields: i === 520 ? [{ name: 'Договор', type: 'CatalogRef.ДоговорыКонтрагентов', role: 'attribute' }] : [{ name: 'Поле1' }],
                });
            }
            objs.push({ kind: 'Справочник', name: 'ДоговорыКонтрагентов', fields: [{ name: 'ВалютаДоговора', role: 'attribute' }] });
            objs.push({ kind: 'ОбщийМодуль', name: 'УчетНДС', exportedMethods: ['РассчитатьСтавкуНДС(Документ)'] });
            fs.writeFileSync(path.join(ragWs, 'metadata.json'), JSON.stringify({ name: 'BigERP', objects: objs }));

            const ragMeta = await MetadataScanner.scanWorkspace(ragWs);
            const ragPrompt = MetadataScanner.formatRelevantForPrompt(ragMeta, {
                intent: 'Получить договор по реализации товаров и рассчитать ставку НДС',
                referencedMetadata: ['Документы.РеализацияТоваровУслуг'],
                maxFullObjects: 10,
            }, 6000);
            assert.ok(ragPrompt.includes('Документ.РеализацияТоваровУслуг ('), 'Targeted object #520 selected with full fields');
            assert.ok(ragPrompt.includes('Справочник.ДоговорыКонтрагентов ('), '1-hop referenced catalog promoted');
            assert.ok(ragPrompt.includes('ОбщийМодуль.УчетНДС'), 'CommonModule matched by method name promoted');
        }
        console.log('  ✓ PA1-07 & PA1-08: BSLTokenizer v2, token cache & 600-object ERP Targeted RAG passed');

        // =====================================================================
        // 7. Universal BSL 'code' task + Iterative Refinement + Apply-able Explain Fix
        // =====================================================================
        {
            const codeWs = mkTmp('bsl-code-mode-');
            const { ed } = makeDoc(path.join(codeWs, 'Module.bsl'), ['&НаСервере', 'Процедура Старая()', '    Предупреждение("Опасно");', 'КонецПроцедуры'], codeWs);
            mockVscode.window.activeTextEditor = ed;
            const origComplete = NormaHubClient.complete;
            const seenPrompts = [];
            try {
                NormaHubClient.complete = async (_k, _m, sys, usr) => {
                    seenPrompts.push({ sys, usr });
                    if (usr.includes('Правка пользователя')) {
                        return '&НаСервере\nФункция РасчетСуммыСНДС(Знач Сумма) Экспорт\n    Возврат Окр(Сумма * 1.2, 2);\nКонецФункции';
                    }
                    return '&НаСервере\nФункция РасчетСуммыСНДС(Сумма) Экспорт\n    Возврат Сумма * 1.2;\nКонецФункции';
                };
                const v1 = await runAiTask(
                    { secrets: { get: async () => 'nr_hub_k' }, subscriptions: [] },
                    'code',
                    'Напиши серверную функцию расчёта суммы с НДС 20%'
                );
                assert.equal(v1.language, 'bsl');
                assert.equal(v1.task.kind, 'code');
                assert.ok(v1.code.includes('Функция РасчетСуммыСНДС'));

                const v2 = await runAiTask(
                    { secrets: { get: async () => 'nr_hub_k' }, subscriptions: [] },
                    'code',
                    'Добавь Знач и округление до 2 знаков',
                    captureTaskContext(),
                    undefined,
                    undefined,
                    { refinement: { previousCode: v1.code, iteration: 1, history: ['first'] } }
                );
                assert.ok(v2.code.includes('Окр(Сумма * 1.2, 2)'));
            } finally {
                NormaHubClient.complete = origComplete;
                mockFolders.length = 0;
                openedDocMap.clear();
            }

            // Apply-able fix extraction + explainAuditIssue native diff target binding
            const fixMd = 'Модальный вызов устарел.\n```bsl\n&НаСервере\nПроцедура Старая()\n    ПоказатьПредупреждение(Неопределено, "Безопасно");\nКонецПроцедуры\n```';
            assert.ok(extractApplyableBslBlock(fixMd).includes('ПоказатьПредупреждение'));
            assert.equal(extractApplyableBslBlock('```bsl\n// только комментарий\n```'), undefined);

            const fixWs = mkTmp('bsl-fix-');
            const { doc: fixDoc, ed: fixEd } = makeDoc(path.join(fixWs, 'FixMe.bsl'), ['&НаСервере', 'Процедура Старая()', '    Предупреждение("Опасно");', 'КонецПроцедуры'], fixWs);
            mockVscode.window.activeTextEditor = fixEd;
            const posted = [];
            let receive;
            NormaHubClient.complete = async () => fixMd;
            try {
                const sb = new NormaHub1CSidebarProvider({ fsPath: path.resolve(__dirname, '..') }, {
                    subscriptions: [],
                    secrets: { get: async () => 'nr_hub_k' },
                    globalState: { get: () => 'ru', update: async () => {} }
                });
                await sb.resolveWebviewView({
                    webview: { html: '', postMessage: m => { posted.push(m); return Promise.resolve(true); }, onDidReceiveMessage: fn => { receive = fn; return disposable; } }
                }, {}, {});
                await receive({ type: 'webviewReady' });

                const range = new Range(new Position(0, 0), new Position(3, 14));
                const target = captureRangeTarget(fixDoc, range);
                await sb.explainAuditIssue(fixDoc.getText(), 'Замечание ITS-UI-003 (строка 3)', target);
                await receive({ type: 'explainSelection', code: fixDoc.getText() });
                const exp = posted.filter(m => m.type === 'explainResult').at(-1);
                assert.ok(exp.fixPreviewId, 'explainResult must provide applyable fixPreviewId');
                assert.equal(exp.fixReviewAvailable, true);
                assert.equal(exp.fixTargetName, 'FixMe.bsl');

                await receive({ type: 'insertCode', previewId: exp.fixPreviewId });
                assert.ok(fixDoc.getText().includes('ПоказатьПредупреждение(Неопределено, "Безопасно");'));
            } finally {
                NormaHubClient.complete = origComplete;
                mockFolders.length = 0;
                openedDocMap.clear();
            }
        }
        console.log('  ✓ PA1-09 & PA1-10: Universal BSL code mode + refinement + applyable Explain Fix passed');

        // =====================================================================
        // 8. BSL Language Server Diagnostic Bridge & Git Diff PR Review + Rules
        // =====================================================================
        {
            let getIssuesCalls = 0;
            const provider = new BSLCodeActionProvider({
                getIssues: () => { getIssuesCalls++; return []; },
                translate: s => s,
            });
            const { doc } = makeDoc('/tmp/Dummy.bsl', ['Процедура А()', 'КонецПроцедуры']);
            const foreign = provider.provideCodeActions(doc, new Range(0, 0, 0, 1), {
                diagnostics: [{ source: 'OtherLinter', code: 'X', message: 'msg', range: new Range(0, 0, 0, 1) }]
            });
            assert.equal(foreign.length, 0);
            assert.equal(getIssuesCalls, 0);

            const bslLs = provider.provideCodeActions(doc, new Range(0, 0, 0, 1), {
                diagnostics: [{ source: 'bsl-language-server', code: 'MethodSize', message: 'Метод слишком длинный', range: new Range(0, 0, 0, 5) }]
            });
            assert.equal(bslLs.length, 1);
            assert.equal(bslLs[0].command.command, 'normahub1c.explainAuditIssue');
            assert.match(bslLs[0].title, /MethodSize/);
            assert.equal(getIssuesCalls, 0, 'External BSL LS bridge must not re-parse ITS issues unnecessarily');

            // Git Diff + .1c-copilot-rules.md + MCP tool 1c_review_git_diff + flag-injection refusal
            const gitWs = mkTmp('bsl-git-rev-');
            fs.writeFileSync(path.join(gitWs, '.normahubignore'), 'SecretDiff.bsl\n');
            fs.writeFileSync(
                path.join(gitWs, '.1c-copilot-rules.md'),
                '- [TEAM-001] severity=error pattern=/ПолучитьОбъект\\s*\\(\\)/i message="Командный запрет ПолучитьОбъект()" suggestion="Используйте ОбщегоНазначения"\n'
            );
            fs.writeFileSync(path.join(gitWs, 'Order.bsl'), 'Процедура Тест()\nКонецПроцедуры\n');
            fs.writeFileSync(path.join(gitWs, 'SecretDiff.bsl'), 'Процедура Секрет()\nКонецПроцедуры\n');
            execFileSync('git', ['-C', gitWs, 'init']);
            execFileSync('git', ['-C', gitWs, 'config', 'user.email', 'test@example.com']);
            execFileSync('git', ['-C', gitWs, 'config', 'user.name', 'Test User']);
            execFileSync('git', ['-C', gitWs, 'add', '.']);
            execFileSync('git', ['-C', gitWs, 'commit', '-m', 'init']);

            fs.writeFileSync(
                path.join(gitWs, 'Order.bsl'),
                'Процедура Тест()\n    Для Каждого Стр Из ТЗ Цикл\n        А = Запрос.Выполнить();\n    КонецЦикла;\n    Н = Ссылка.ПолучитьОбъект().Код;\nКонецПроцедуры\n'
            );
            fs.writeFileSync(
                path.join(gitWs, 'SecretDiff.bsl'),
                'Процедура Секрет()\n    Предупреждение("игнор");\nКонецПроцедуры\n'
            );

            const reviewRes = await executeTool('1c_review_git_diff', { workspacePath: gitWs });
            assert.equal(reviewRes.filesReviewed, 1, 'Ignored SecretDiff.bsl must be excluded from git diff review');
            assert.equal(reviewRes.customRulesCount, 1);
            assert.ok(reviewRes.issues.some(i => i.rule === 'ITS-PERF-001'), 'Must detect loop query in diff');
            assert.ok(reviewRes.issues.some(i => i.rule === 'TEAM-001'), 'Must enforce custom .1c-copilot-rules.md rule');
            await assert.rejects(
                executeTool('1c_review_git_diff', { workspacePath: gitWs, baseRef: '--upload-pack=evil' }),
                /Некорректный baseRef/
            );
            openedDocMap.clear();
        }
        console.log('  ✓ PA1-11 & PA1-12: BSL LS bridge + 1c_review_git_diff + .1c-copilot-rules.md + safety passed');
        console.log('ALL_V2_PHASE1_SECURITY_RAG_AGENT_TESTS_PASSED');
    } finally {
        MetadataScanner.clearCache();
        clearIgnorePolicyCache();
        for (const d of tempDirs) {
            try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
        }
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
