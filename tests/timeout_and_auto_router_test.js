// Unit tests for Keep-Alive pooling, static prompt prefix stability, 3-phase transport watchdog,
// AutoModelRouter ("auto"), configurable task timeouts, inline auto routing, and Sidecar timeout env.
const assert = require('node:assert/strict');
const dns = require('node:dns');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

let mockSettings = {
    enableInlineCompletion: true,
    debounceMs: 0,
    autocompleteModel: 'auto',
    reasoningModel: 'auto',
    taskTimeoutMs: 0,
    retryUncertainRequests: true,
};

class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range { constructor(a, b) { this.start = a; this.end = b; } }
class InlineCompletionItem { constructor(insertText, range) { this.insertText = insertText; this.range = range; } }

const mockVscode = {
    Position,
    Range,
    InlineCompletionItem,
    InlineCompletionTriggerKind: { Automatic: 0, Invoke: 1 },
    Uri: { parse: v => ({ toString: () => String(v), fsPath: String(v) }) },
    workspace: {
        isTrusted: true,
        workspaceFolders: [],
        textDocuments: [],
        getConfiguration: () => ({
            get: (key, fallback) => (mockSettings[key] !== undefined ? mockSettings[key] : fallback),
        }),
    },
    window: {
        createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, dispose() {} }),
    },
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? mockVscode : origLoad.call(this, name, ...args);
};

const {
    getKeepAliveAgent,
    destroyKeepAliveAgents,
    getKeepAliveAgentCount,
    createSafeDnsLookup,
} = require('../out/shared/api/corporateNetwork');
const { renderInlineSystemPrompt, clearInlineCompletionContextCache } = require('../out/inlineCompletionContext');
const { AutoModelRouter } = require('../out/shared/api/autoModelRouter');
const {
    AUTO_MODEL_ID,
    SUPPORTED_MODELS,
    validateModel,
    resolveModel,
    isAutoModel,
    getModelDisplayLabel,
    normalizeTaskTimeoutMs,
    resolveTaskTimeouts,
    taskTimeouts,
} = require('../out/shared/config/models');
const { isRetryableGatewayFailure, NormaHubTransportError } = require('../out/shared/api/gatewayErrors');
const { NormaHubClient } = require('../out/normahubClient');
const { BSLInlineCompletionProvider } = require('../out/inlineCompletionProvider');
const { buildSidecarEnv } = require('../out/features/integrations/api/sidecarLauncher');
const { MetadataScanner } = require('../out/metadataScanner');
const { MultiTabScanner } = require('../out/multiTabScanner');
const { BSPHelper } = require('../out/bspHelper');

Module._load = origLoad;

function commonPrefixLen(a, b) {
    const limit = Math.min(a.length, b.length);
    let i = 0;
    while (i < limit && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    return i;
}

async function run() {
    const origHttpsRequest = https.request;
    const origHttpsGet = https.get;
    try {
        // 1. Keep-Alive agent pooling + cleanup + SSRF lookup preservation
        destroyKeepAliveAgents();
        assert.equal(getKeepAliveAgentCount(), 0);
        const h1 = getKeepAliveAgent('https:');
        const h2 = getKeepAliveAgent('https:');
        assert.strictEqual(h1, h2, 'Expected HTTPS requests with default roots to reuse one Keep-Alive agent');
        assert.equal(h1.keepAlive, true);
        assert.equal(h1.options.timeout, undefined, 'Pooled Keep-Alive agent must not impose a 60s socket idle timeout');
        const hCa1 = getKeepAliveAgent('https:', ['-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----']);
        const hCa2 = getKeepAliveAgent('https:', ['-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----']);
        const hCaOther = getKeepAliveAgent('https:', ['-----BEGIN CERTIFICATE-----\nBBB\n-----END CERTIFICATE-----']);
        assert.strictEqual(hCa1, hCa2, 'Expected identical CA bundles to share one Keep-Alive agent');
        assert.notStrictEqual(hCa1, h1);
        assert.notStrictEqual(hCa1, hCaOther);
        const httpAg = getKeepAliveAgent('http:');
        assert.notStrictEqual(httpAg, h1);
        assert.equal(getKeepAliveAgentCount(), 4);
        destroyKeepAliveAgents();
        assert.equal(getKeepAliveAgentCount(), 0);

        // Verify createSafeDnsLookup still blocks cloud metadata IPs
        const safeLookup = createSafeDnsLookup('api.example.com');
        const origLookup = dns.lookup;
        dns.lookup = (_host, _opts, cb) => cb(null, '169.254.169.254', 4);
        try {
            await new Promise(resolve => {
                safeLookup('api.example.com', {}, err => {
                    assert.ok(err && err.code === 'EACCES', 'SSRF lookup guard must still block metadata IP');
                    resolve();
                });
            });
        } finally {
            dns.lookup = origLookup;
        }
        console.log('  ✓ 1. Keep-Alive pooling, CA keying, cleanup & SSRF lookup passed');

        // 2. Static prefix ordering in renderInlineSystemPrompt
        clearInlineCompletionContextCache();
        const sharedBsp = '// СПРАВОЧНИК БСП:\n// ОбщегоНазначения.ЗначениеРеквизитаОбъекта()\n' + '// Доп.строка\n'.repeat(60);
        const sharedMeta = 'КОНФИГУРАЦИЯ: ТестУТ\nСправочники: Номенклатура, Контрагенты\nДокументы: ЗаказКлиента';
        const promptA = renderInlineSystemPrompt({
            documentUri: 'file:///ws/CommonModules/СерверРабота/Module.bsl',
            scope: {
                currentMethod: { name: 'РассчитатьОстатки', isFunction: true, parameters: [{ name: 'Товар', isVal: true }] },
                localVariables: ['Результат', 'Запрос'],
                insideLoop: false,
                insideTry: true,
                compilationDirective: '&НаСервере',
            },
            metadata: { summary: sharedMeta, trust: 'real', objectCount: 3 },
            multiTabSection: '// ВкладкаA: Функция А()',
            bsp: sharedBsp,
            prefix: 'Запрос = Новый Запрос;',
            suffix: '',
            neighboringModules: [],
            contextBuildMs: 1,
        });
        const promptB = renderInlineSystemPrompt({
            documentUri: 'file:///ws/Documents/ЗаказКлиента/Forms/ФормаДокумента/Ext/Form/Module.bsl',
            scope: {
                currentMethod: { name: 'ПриСозданииНаСервере', isFunction: false, parameters: [{ name: 'Отказ', isVal: false }] },
                localVariables: ['Форма', 'Параметр'],
                insideLoop: true,
                insideTry: false,
                compilationDirective: '&НаКлиенте',
            },
            metadata: { summary: sharedMeta, trust: 'real', objectCount: 3 },
            multiTabSection: '// ВкладкаB: Процедура Б()',
            bsp: sharedBsp,
            prefix: 'Сообщить(',
            suffix: ');',
            neighboringModules: [],
            contextBuildMs: 1,
        });
        const sharedPrefix = commonPrefixLen(promptA, promptB);
        assert.ok(sharedPrefix >= 800, `Expected static prompt prefix >= 800 chars, got ${sharedPrefix}`);
        assert.ok(promptA.indexOf('КОНТЕКСТ МЕТАДАННЫХ БАЗЫ:') < promptA.indexOf('ТЕКУЩИЙ КОНТЕКСТ ВЫПОЛНЕНИЯ (AST SCOPE):'));
        console.log(`  ✓ 2. Static inline prompt prefix stability passed (${sharedPrefix} shared prefix chars)`);

        // 3. 3-phase transport watchdog:
        // 3a. connectTlsTimeoutMs triggers safePreSend=true & retries even when retryUncertain=false
        {
            let attempts = 0;
            https.request = (_url, _opts, cb) => {
                attempts++;
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.end = () => {
                    if (attempts === 1) {
                        const stuckSocket = new EventEmitter();
                        stuckSocket.connecting = true;
                        process.nextTick(() => req.emit('socket', stuckSocket));
                        // Intentionally never emits secureConnect -> triggers connectTlsTimeoutMs!
                    } else {
                        const fastSocket = new EventEmitter();
                        fastSocket.connecting = false;
                        process.nextTick(() => {
                            req.emit('socket', fastSocket);
                            const res = new EventEmitter();
                            res.statusCode = 200;
                            cb(res);
                            res.emit('data', JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'Reconnect OK' } }] }));
                            res.emit('end');
                        });
                    }
                };
                return req;
            };
            const phases = [];
            const retryErr = new NormaHubTransportError('connect_timeout', 'r-1', true, true);
            assert.equal(isRetryableGatewayFailure(retryErr, false), true, 'safePreSend connect_timeout must retry even with retryUncertain=false');
            const out = await NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                timeoutMs: 2000,
                connectTlsTimeoutMs: 60,
                onPhase: p => phases.push(p),
                retry: { operationTimeoutMs: 4000, retryUncertain: false },
            });
            assert.equal(out, 'Reconnect OK');
            assert.equal(attempts, 2);
            assert.ok(phases.includes('retrying'), phases);
            assert.ok(phases.includes('waiting'), phases);
        }

        // 3b. streamIdleTimeoutMs resets on every chunk & succeeds beyond single idle window
        {
            https.request = (_url, _opts, cb) => {
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.end = () => process.nextTick(() => {
                    const res = new EventEmitter();
                    res.statusCode = 200;
                    res.headers = { 'content-type': 'text/event-stream' };
                    cb(res);
                    setTimeout(() => res.emit('data', 'data: {"choices":[{"delta":{"content":"Чанк 1 "}}]}\n\n'), 35);
                    setTimeout(() => res.emit('data', 'data: {"choices":[{"delta":{"content":"Чанк 2"}}]}\n\n'), 70);
                    setTimeout(() => {
                        res.emit('data', 'data: {"choices":[{"delta":{"content":"!"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
                        res.emit('end');
                    }, 105);
                });
                return req;
            };
            const out = await NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                timeoutMs: 120,
                streamIdleTimeoutMs: 65,
                hardCapMs: 500,
                onToken: () => {},
            });
            assert.equal(out, 'Чанк 1 Чанк 2!');
        }

        // 3c. streamIdleTimeoutMs aborts stalled mid-stream; hardCapMs caps endless trickle
        {
            https.request = (_url, _opts, cb) => {
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.end = () => process.nextTick(() => {
                    const res = new EventEmitter();
                    res.statusCode = 200;
                    res.headers = { 'content-type': 'text/event-stream' };
                    cb(res);
                    res.emit('data', 'data: {"choices":[{"delta":{"content":"Начало"}}]}\n\n');
                    // Stalls afterwards!
                });
                return req;
            };
            await assert.rejects(
                NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                    timeoutMs: 1000,
                    streamIdleTimeoutMs: 60,
                    hardCapMs: 1000,
                    onToken: () => {},
                }),
                err => err instanceof NormaHubTransportError && err.kind === 'timeout'
            );

            // Trickle exceeds hardCapMs
            let capTimers = [];
            https.request = (_url, _opts, cb) => {
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => { capTimers.forEach(clearTimeout); };
                req.setTimeout = () => {};
                req.end = () => process.nextTick(() => {
                    const res = new EventEmitter();
                    res.statusCode = 200;
                    res.headers = { 'content-type': 'text/event-stream' };
                    cb(res);
                    for (let i = 1; i <= 10; i++) {
                        capTimers.push(setTimeout(() => res.emit('data', `data: {"choices":[{"delta":{"content":"x"}}]}\n\n`), i * 25));
                    }
                });
                return req;
            };
            await assert.rejects(
                NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                    timeoutMs: 1000,
                    streamIdleTimeoutMs: 200,
                    hardCapMs: 90,
                    onToken: () => {},
                }),
                err => err instanceof NormaHubTransportError && err.kind === 'timeout'
            );
            capTimers.forEach(clearTimeout);
        }

        // 3d. Attempt 1 SSE timeout with 0 tokens falls back to non-stream JSON on Attempt 2
        {
            const sentStreams = [];
            https.request = (_url, _opts, cb) => {
                let body;
                const req = new EventEmitter();
                req.write = p => { body = JSON.parse(p); sentStreams.push(Boolean(body.stream)); };
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.end = () => process.nextTick(() => {
                    if (sentStreams.length === 1) {
                        // Hung SSE attempt before any chunk -> timeout event
                        req.emit('timeout');
                    } else {
                        const res = new EventEmitter();
                        res.statusCode = 200;
                        cb(res);
                        res.emit('data', JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'JSON fallback ok' } }] }));
                        res.emit('end');
                    }
                });
                return req;
            };
            const delivered = [];
            const res = await NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                timeoutMs: 500,
                onToken: (_d, acc) => delivered.push(acc),
                retry: { operationTimeoutMs: 3000, retryUncertain: true },
            });
            assert.equal(res, 'JSON fallback ok');
            assert.deepEqual(sentStreams, [true, false], 'Expected attempt 1 stream=true and attempt 2 stream=false fallback');
            assert.equal(delivered.at(-1), 'JSON fallback ok');
        }

        // 3e. TLSSocket 'ready' before 'secureConnect' must NOT clear connectTimer early
        {
            https.request = (_url, _opts, _cb) => {
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.end = () => {
                    const tlsPending = new EventEmitter();
                    tlsPending.connecting = true;
                    tlsPending.getCipher = () => undefined;
                    process.nextTick(() => {
                        req.emit('socket', tlsPending);
                        // Real Node 22 TLSSocket sets connecting=false and emits 'ready' at TCP connect before TLS handshake completes.
                        tlsPending.connecting = false;
                        tlsPending.emit('ready');
                        // Intentionally never emits 'secureConnect' -> connectTimer MUST still fire!
                    });
                };
                return req;
            };
            await assert.rejects(
                NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                    timeoutMs: 2_000,
                    connectTlsTimeoutMs: 50,
                    retry: { operationTimeoutMs: 120, retryUncertain: false },
                }),
                err => err instanceof NormaHubTransportError && err.kind === 'connect_timeout' && err.safePreSend === true
            );
        }

        // 3f. Stale reused Keep-Alive socket ECONNRESET triggers safePreSend retry even with retryUncertain=false and sets NO cooldown
        {
            AutoModelRouter.reset();
            AutoModelRouter.updateFromNormaCatalog([
                { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'], latency_ms: 1000 },
                { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'], latency_ms: 9000 },
            ], 4_000_000);
            let attempts = 0;
            https.request = (_url, _opts, cb) => {
                attempts++;
                const req = new EventEmitter();
                req.write = () => {};
                req.destroy = () => {};
                req.setTimeout = () => {};
                req.reusedSocket = attempts === 1;
                req.end = () => {
                    const sock = new EventEmitter();
                    sock.connecting = false;
                    sock.getCipher = () => ({ name: 'TLS_AES_256_GCM_SHA384' });
                    process.nextTick(() => {
                        req.emit('socket', sock);
                        if (attempts === 1) {
                            const err = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
                            req.emit('error', err);
                        } else {
                            const res = new EventEmitter();
                            res.statusCode = 200;
                            cb(res);
                            res.emit('data', JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'KeepAlive reset recovered' } }] }));
                            res.emit('end');
                        }
                    });
                };
                return req;
            };
            const recovered = await NormaHubClient.complete('test-key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 200, {
                timeoutMs: 1500,
                retry: { operationTimeoutMs: 3000, retryUncertain: false },
            });
            assert.equal(recovered, 'KeepAlive reset recovered');
            assert.equal(attempts, 2);
            assert.equal(AutoModelRouter.getBestCachedModel('task', 4_000_500).model, 'gpt-6.1-sol', 'Safe pre-send reset must not put model into cooldown');
        }
        console.log('  ✓ 3. 3-phase transport watchdog, TLS secureConnect guard, Keep-Alive stale-socket retry & SSE->JSON fallback passed');

        // 4. Models validation & Configurable Timeouts
        assert.equal(validateModel(AUTO_MODEL_ID), 'auto');
        assert.equal(isAutoModel('auto'), true);
        assert.equal(getModelDisplayLabel('auto'), 'Автоматически');
        assert.equal(resolveModel('auto', 'gpt-6.1-sol'), 'auto');
        assert.ok(!SUPPORTED_MODELS.includes('auto'), 'SUPPORTED_MODELS must stay concrete for client loops');
        assert.equal(normalizeTaskTimeoutMs(0), 0);
        assert.equal(normalizeTaskTimeoutMs(-5), 0);
        assert.equal(normalizeTaskTimeoutMs(5000), 15000);
        assert.equal(normalizeTaskTimeoutMs(999999), 300000);
        assert.equal(normalizeTaskTimeoutMs(180000), 180000);
        const autoTimeout = resolveTaskTimeouts('gpt-6.2-sol', 0);
        assert.deepEqual({ attempt: autoTimeout.attempt, operation: autoTimeout.operation }, taskTimeouts('gpt-6.2-sol'));
        const customTimeout = resolveTaskTimeouts('deepseek-v4.1-flash-1017', 180000);
        assert.equal(customTimeout.attempt, 180000);
        assert.equal(customTimeout.operation, 375000);
        assert.equal(customTimeout.connectTls, 5000);
        console.log('  ✓ 4. Auto model validation & resolveTaskTimeouts passed');

        // 5. AutoModelRouter: catalog ingest, telemetry ranking, cooldown, EWMA & zero-HTTP sync inline resolution
        AutoModelRouter.reset();
        const catalogCount = AutoModelRouter.updateFromNormaCatalog([
            { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'], latency_ms: 9500 },
            { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'], latency_ms: 2100 },
            { id: 'claude-opus-5-5', endpoints: ['/v1/messages'], available: false },
            { id: 'nonexistent-model', endpoints: ['/v1/chat/completions'] },
        ], 1_000_000);
        assert.equal(catalogCount, 3);
        const pickNorma = AutoModelRouter.getBestCachedModel('task', 1_000_100);
        assert.equal(pickNorma.model, 'gpt-6.1-sol');
        assert.equal(pickNorma.source, 'norma_telemetry');

        // Cooldown removes gpt-6.1-sol for 3 min -> promotes deepseek-v4.1-flash-1017
        AutoModelRouter.recordOutcome('gpt-6.1-sol', 5000, false, true, 1_000_200, 'task');
        const pickAfterCooldown = AutoModelRouter.getBestCachedModel('task', 1_000_300);
        assert.equal(pickAfterCooldown.model, 'deepseek-v4.1-flash-1017');

        // Session EWMA promotes faster observed model
        AutoModelRouter.reset();
        AutoModelRouter.updateFromNormaCatalog([
            { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'] },
            { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'] },
        ], 2_000_000);
        AutoModelRouter.recordOutcome('gpt-6.1-sol', 900, true, false, 2_000_100, 'task');
        AutoModelRouter.recordOutcome('gpt-6.1-sol', 850, true, false, 2_000_200, 'task');
        const ewmaPick = AutoModelRouter.getBestCachedModel('task', 2_000_300);
        assert.equal(ewmaPick.model, 'gpt-6.1-sol');
        assert.equal(ewmaPick.source, 'session_ewma');

        // Calibrated task priors + sample-count weights: 1 normal 10s sample does NOT hop off DeepSeek; 2 fast 3s samples promote gpt-6.1-sol
        AutoModelRouter.reset();
        AutoModelRouter.updateFromNormaCatalog([
            { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'] },
            { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'] },
        ], 3_000_000);
        AutoModelRouter.recordOutcome('deepseek-v4.1-flash-1017', 10_000, true, false, 3_000_100, 'task');
        assert.equal(
            AutoModelRouter.getBestCachedModel('task', 3_000_200).model,
            'deepseek-v4.1-flash-1017',
            'Single normal 10s sample must not trigger cascade hop off DeepSeek'
        );
        AutoModelRouter.recordOutcome('gpt-6.1-sol', 3_000, true, false, 3_000_300, 'task');
        AutoModelRouter.recordOutcome('gpt-6.1-sol', 3_000, true, false, 3_000_400, 'task');
        assert.equal(
            AutoModelRouter.getBestCachedModel('task', 3_000_500).model,
            'gpt-6.1-sol',
            'Two consistent fast 3s samples should promote gpt-6.1-sol'
        );

        // resolveForTask refreshes catalog cleanly without hanging if refresh fails
        AutoModelRouter.reset();
        let refreshCalls = 0;
        const resolvedTask = await AutoModelRouter.resolveForTask('k', undefined, async () => {
            refreshCalls++;
            AutoModelRouter.updateFromNormaCatalog([{ id: 'claude-sonnet-5-5', endpoints: ['/v1/chat/completions'], latency_ms: 1400 }]);
        });
        assert.equal(refreshCalls, 1);
        assert.equal(resolvedTask.model, 'claude-sonnet-5-5');
        console.log('  ✓ 5. AutoModelRouter ranking, cooldown & EWMA promotion passed');

        // 6. Inline completion with autocompleteModel='auto': 0 /v1/models calls & no self-cancellation
        {
            AutoModelRouter.reset();
            AutoModelRouter.updateFromNormaCatalog([
                { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'], latency_ms: 900 },
                { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'], latency_ms: 2500 },
            ]);
            MetadataScanner.scanWorkspace = async () => ({ name: 'Test', version: '8.3', objects: [], isDemoFallback: false });
            MultiTabScanner.getOpenModulesContext = () => '';
            BSPHelper.getBSPPromptInjection = () => '// BSP';

            let getCalls = 0;
            https.get = () => { getCalls++; throw new Error('Inline auto must not perform HTTP GET /v1/models'); };
            let sentModel = '';
            const origComplete = NormaHubClient.complete;
            const origGetApiKey = NormaHubClient.getApiKey;
            NormaHubClient.getApiKey = async () => 'test-key';
            NormaHubClient.complete = async (_k, m) => {
                sentModel = m;
                return '"АвтоOK");';
            };
            try {
                const provider = new BSLInlineCompletionProvider({ secrets: { get: async () => 'test-key' } });
                const doc = {
                    fileName: 'Test.bsl',
                    languageId: 'bsl',
                    uri: { toString: () => 'file:///Test.bsl' },
                    version: 1,
                    isClosed: false,
                    lineCount: 1,
                    lineAt: () => ({ text: '    Сообщить(' }),
                    getText: () => '    Сообщить(',
                };
                const res = await provider.provideInlineCompletionItems(
                    doc,
                    new Position(0, 13),
                    { triggerKind: 0 },
                    { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) }
                );
                assert.equal(getCalls, 0);
                assert.equal(sentModel, 'gpt-6.1-sol');
                assert.ok(Array.isArray(res) && res.length === 1 && res[0].insertText.includes('АвтоOK'), 'Inline auto must survive post-flight check');
                provider.dispose();
            } finally {
                NormaHubClient.complete = origComplete;
                NormaHubClient.getApiKey = origGetApiKey;
            }
        }
        console.log('  ✓ 6. Inline provider auto resolution & post-flight guard passed');

        // 7. Sidecar buildSidecarEnv resolves 'auto' and exports SIDECAR_LLM_TIMEOUT_SEC
        {
            AutoModelRouter.reset();
            AutoModelRouter.updateFromNormaCatalog([
                { id: 'gpt-6.1-sol', endpoints: ['/v1/chat/completions'], latency_ms: 1100 },
                { id: 'deepseek-v4.1-flash-1017', endpoints: ['/v1/chat/completions'], latency_ms: 2200 },
            ]);
            mockSettings.reasoningModel = 'auto';
            mockSettings.autocompleteModel = 'auto';
            mockSettings.taskTimeoutMs = 180000;
            const env = await buildSidecarEnv(
                { secrets: { get: async () => 'nr_hub_sidecar_mock' } },
                'tok-123',
                {}
            );
            assert.equal(env.NORMAHUB_REASONING_MODEL, 'gpt-6.1-sol');
            assert.equal(env.NORMAHUB_MODEL, 'gpt-6.1-sol');
            assert.equal(env.SIDECAR_LLM_TIMEOUT_SEC, '180');
        }
        console.log('  ✓ 7. Sidecar buildSidecarEnv auto resolution & SIDECAR_LLM_TIMEOUT_SEC passed');

        console.log('ALL_TIMEOUT_AND_AUTO_ROUTER_TESTS_PASSED');
    } finally {
        https.request = origHttpsRequest;
        https.get = origHttpsGet;
        destroyKeepAliveAgents();
        AutoModelRouter.reset();
    }
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
