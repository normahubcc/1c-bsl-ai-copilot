const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');
const http = require('node:http');
const https = require('node:https');

class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range {
    constructor(a, b, c, d) {
        if (a instanceof Position) { this.start = a; this.end = b; }
        else { this.start = new Position(a, b); this.end = new Position(c, d); }
    }
}
class TabInputText { constructor(uri) { this.uri = uri; } }

const activeDocText = 'Процедура ПриОткрытии()\nКонецПроцедуры';
const doc = {
    uri: { scheme: 'file', toString: () => 'file:///ws/Mod.bsl', fsPath: '/ws/Mod.bsl' },
    fileName: '/ws/Mod.bsl',
    languageId: 'bsl',
    version: 1,
    isClosed: false,
    lineCount: 2,
    getText: () => activeDocText,
    offsetAt: pos => (pos.line === 0 ? pos.character : 24 + pos.character),
    positionAt: off => (off <= 23 ? new Position(0, off) : new Position(1, off - 24)),
    lineAt: idx => ({ text: activeDocText.split('\n')[idx] || '', range: new Range(idx, 0, idx, (activeDocText.split('\n')[idx] || '').length) })
};
const activeEditor = {
    document: doc,
    selection: { isEmpty: true, active: new Position(1, 0), start: new Position(1, 0), end: new Position(1, 0) },
    edit: async () => true
};

const api = {
    Position,
    Range,
    TabInputText,
    Uri: { parse: v => ({ scheme: 'file', toString: () => String(v), fsPath: String(v) }) },
    env: { language: 'ru', clipboard: { writeText: async () => {} } },
    workspace: {
        isTrusted: true,
        textDocuments: [doc],
        workspaceFolders: [{ uri: { scheme: 'file', toString: () => 'file:///ws', fsPath: '/ws' } }],
        getWorkspaceFolder: () => ({ uri: { scheme: 'file', toString: () => 'file:///ws', fsPath: '/ws' } }),
        getConfiguration: () => ({ get: (_k, d) => d })
    },
    window: {
        activeTextEditor: activeEditor,
        tabGroups: { all: [] },
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        onDidChangeTextEditorSelection: () => ({ dispose() {} }),
        showTextDocument: async () => activeEditor
    },
    commands: { executeCommand: async () => {} }
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? api : origLoad.call(this, name, ...args);
};

const { SseStreamParser, SseMidStreamError, stripMarkdownCodeFenceStreaming } = require('../out/shared/api/sseParser');
const { NormaHubClient, CompletionTruncatedError, NormaHubHttpError } = require('../out/normahubClient');
const { NormaHubTransportError } = require('../out/shared/api/gatewayErrors');
const { PreviewStore } = require('../out/features/apply-code/model/previewStore');
const { MetadataScanner } = require('../out/metadataScanner');
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');

Module._load = origLoad;

async function run() {
    // 1. SseStreamParser: 1-byte split multibyte UTF-8, split data: lines, CRLF, heartbeats, [DONE], fences
    {
        const parser = new SseStreamParser();
        const deltas = [];
        const events = [
            ': keep-alive',
            '',
            'data: {"choices":[{"delta":{"content":"```bsl\\n"}}]}',
            'data: {"choices":[{"delta":{"content":"Запрос = "}}]}',
            'data: {"choices":[{"delta":{"content":"Новый Запрос; // Вес ё 😀"}}]}',
            'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":34}}',
            'data: [DONE]'
        ].join('\r\n') + '\r\n';

        for (const byte of Buffer.from(events, 'utf8')) {
            parser.feed(Buffer.from([byte]), d => deltas.push(d));
        }
        const state = parser.end();
        assert.equal(state.done, true);
        assert.equal(state.receivedTokens, true);
        assert.equal(state.finishReason, 'stop');
        assert.deepEqual(state.usage, { promptTokens: 12, completionTokens: 34 });
        assert.equal(deltas.length, 3);
        assert.equal(state.content, '```bsl\nЗапрос = Новый Запрос; // Вес ё 😀');
        assert.equal(stripMarkdownCodeFenceStreaming(state.content + '\n```'), 'Запрос = Новый Запрос; // Вес ё 😀');
    }

    // 2. SseStreamParser size limit & mid-stream error frame
    {
        const smallCap = new SseStreamParser(64);
        assert.throws(() => smallCap.feed('data: {"choices":[{"delta":{"content":"' + 'x'.repeat(80) + '"}}]}\n'), /превышает допустимый размер/);

        const errParser = new SseStreamParser();
        assert.throws(
            () => errParser.feed('data: {"error":{"code":"rate_limit_exceeded"}}\n'),
            err => err instanceof SseMidStreamError && err.code === 'rate_limit_exceeded'
        );
    }

    // 3. NormaHubClient.complete with onToken: SSE delivery, JSON fallback, no duplicate retry after partial tokens, abort
    const origHttpsReq = https.request;
    const origHttpReq = http.request;
    try {
        // 3a. Real SSE stream sets stream:true and emits incremental tokens
        let sentPayload;
        let sentAccept;
        https.request = (_url, opts, cb) => {
            sentAccept = opts.headers.Accept;
            const req = new EventEmitter();
            req.write = p => { sentPayload = JSON.parse(p); };
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'text/event-stream; charset=utf-8' };
                cb(res);
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Запрос = "}}]}\n');
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Новый Запрос;"}}]}\n');
                res.emit('data', 'data: {"choices":[{"finish_reason":"stop","delta":{}}]}\ndata: [DONE]\n');
                res.emit('end');
            });
            return req;
        };
        const streamDeltas = [];
        const sseOut = await NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, {
            onToken: d => streamDeltas.push(d)
        });
        assert.equal(sentPayload.stream, true);
        assert.ok(sentAccept.includes('text/event-stream'));
        assert.equal(sseOut, 'Запрос = Новый Запрос;');
        assert.deepEqual(streamDeltas, ['Запрос = ', 'Новый Запрос;']);

        // 3b. Auto-detect SSE even when proxy strips Content-Type header, plus finish_reason:'length' -> CompletionTruncatedError
        https.request = (_url, _opts, cb) => {
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = {};
                cb(res);
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Обрезано"}}]}\n');
                res.emit('data', 'data: {"choices":[{"finish_reason":"length","delta":{}}]}\n');
                res.emit('end');
            });
            return req;
        };
        await assert.rejects(
            NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, { onToken: () => {} }),
            CompletionTruncatedError
        );

        // 3c. Plain JSON fallback when gateway returns application/json despite onToken
        https.request = (_url, _opts, cb) => {
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'application/json' };
                cb(res);
                res.emit('data', JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'JSON fallback OK' } }] }));
                res.emit('end');
            });
            return req;
        };
        const fbTokens = [];
        const fbOut = await NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, {
            onToken: (_d, acc) => fbTokens.push(acc)
        });
        assert.equal(fbOut, 'JSON fallback OK');
        assert.deepEqual(fbTokens, ['JSON fallback OK']);

        // 3d. CRITICAL SAFETY: Partial tokens received then connection aborted MUST NOT trigger retry even with retryUncertain:true
        let attemptsAfterTokens = 0;
        https.request = (_url, _opts, cb) => {
            attemptsAfterTokens += 1;
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'text/event-stream' };
                cb(res);
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Часть"}}]}\n');
                res.emit('aborted');
            });
            return req;
        };
        await assert.rejects(
            NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, {
                onToken: () => {},
                retry: { operationTimeoutMs: 5000, retryUncertain: true }
            }),
            err => err instanceof NormaHubTransportError && err.kind === 'interrupted' && err.retryable === false
        );
        assert.equal(attemptsAfterTokens, 1, 'Must never double-charge after partial SSE tokens have arrived');

        // 3e. Mid-stream error after tokens must also set retryable:false on NormaHubHttpError(502)
        let attemptsAfterErrFrame = 0;
        https.request = (_url, _opts, cb) => {
            attemptsAfterErrFrame += 1;
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'text/event-stream' };
                cb(res);
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Часть"}}]}\n');
                res.emit('data', 'data: {"error":{"code":"provider_unavailable"}}\n');
                res.emit('end');
            });
            return req;
        };
        await assert.rejects(
            NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, {
                onToken: () => {},
                retry: { operationTimeoutMs: 5000, retryUncertain: true }
            }),
            err => err instanceof NormaHubHttpError && err.status === 502 && err.retryable === false
        );
        assert.equal(attemptsAfterErrFrame, 1);

        // 3f. AbortController cancels active SSE stream cleanly
        const abortCtrl = new AbortController();
        https.request = (_url, _opts, cb) => {
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'text/event-stream' };
                cb(res);
                res.emit('data', 'data: {"choices":[{"delta":{"content":"Старт"}}]}\n');
                setTimeout(() => abortCtrl.abort(), 15);
            });
            return req;
        };
        await assert.rejects(
            NormaHubClient.complete('key', 'gpt-6.1-sol', 'sys', 'usr', 0.1, 1000, {
                signal: abortCtrl.signal,
                onToken: () => {}
            }),
            err => NormaHubClient.isCancelledError(err)
        );

        // 3e. Anthropic `/v1/messages` SSE streaming for `claude-opus-5-5`
        let anthUrl = '';
        let anthUsage = null;
        https.request = (url, _opts, cb) => {
            anthUrl = String(url);
            const req = new EventEmitter();
            req.write = () => {};
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                const res = new EventEmitter();
                res.statusCode = 200;
                res.headers = { 'content-type': 'text/event-stream' };
                cb(res);
                res.emit('data', 'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":15}}}\n\n');
                res.emit('data', 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Запрос = "}}\n\n');
                res.emit('data', 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Opus 5.5;"}}\n\n');
                res.emit('data', 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n');
                res.emit('end');
            });
            return req;
        };
        const anthDeltas = [];
        const anthOut = await NormaHubClient.complete('nr_hub_sse', 'claude-opus-5-5', 'sys', 'usr', 0.1, 1000, {
            onToken: d => anthDeltas.push(d),
            onDiagnostics: diag => { anthUsage = diag; }
        });
        assert.ok(anthUrl.endsWith('/v1/messages'), anthUrl);
        assert.equal(anthOut, 'Запрос = Opus 5.5;');
        assert.deepEqual(anthDeltas, ['Запрос = ', 'Opus 5.5;']);
        assert.equal(anthUsage.finishReason, 'stop');
        assert.equal(anthUsage.promptTokens, 15);
        assert.equal(anthUsage.completionTokens, 7);

        // 3f2. Streaming HTTP 502 before any tokens arrive falls back to non-streaming JSON on retry
        const fallbackPayloads = [];
        https.request = (_url, _opts, cb) => {
            let bodyStr = '';
            const req = new EventEmitter();
            req.write = c => { bodyStr += String(c); };
            req.destroy = () => {};
            req.end = () => process.nextTick(() => {
                fallbackPayloads.push(JSON.parse(bodyStr));
                const res = new EventEmitter();
                if (fallbackPayloads.length === 1) {
                    res.statusCode = 502;
                    res.headers = { 'content-type': 'application/json' };
                    cb(res);
                    res.emit('data', JSON.stringify({ error: { code: 'provider_unavailable' } }));
                    res.emit('end');
                } else {
                    res.statusCode = 200;
                    res.headers = { 'content-type': 'application/json' };
                    cb(res);
                    res.emit('data', JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'Non-stream recovery OK;' } }] }));
                    res.emit('end');
                }
            });
            return req;
        };
        const fbStreamTokens = [];
        const fbRecovered = await NormaHubClient.complete('key', 'gpt-6-sol', 'sys', 'usr', 0.1, 1000, {
            onToken: d => fbStreamTokens.push(d),
            retry: { operationTimeoutMs: 5000, retryUncertain: true }
        });
        assert.equal(fallbackPayloads.length, 2);
        assert.equal(fallbackPayloads[0].stream, true);
        assert.equal(fallbackPayloads[1].stream, undefined);
        assert.equal(fbRecovered, 'Non-stream recovery OK;');
        assert.deepEqual(fbStreamTokens, ['Non-stream recovery OK;']);
    } finally {
        https.request = origHttpsReq;
        http.request = origHttpReq;
    }

    // 4. End-to-end Streaming + Iterative Draft Refinement in PreviewStore & NormaHub1CSidebarProvider
    {
        const messages = [];
        let rx;
        const oldKey = NormaHubClient.getApiKey;
        const oldComplete = NormaHubClient.complete;
        const oldScan = MetadataScanner.scanWorkspace;
        const promptsSeen = [];

        try {
            MetadataScanner.scanWorkspace = async () => ({ name: 'Conf', objects: [], isDemoFallback: false });
            NormaHubClient.getApiKey = async () => 'test-key';
            NormaHubClient.complete = async (_k, _m, sys, usr, _t, _max, opts) => {
                promptsSeen.push({ sys, usr });
                if (opts?.signal?.aborted) throw new Error('aborted');
                if (usr.includes('CANCEL_ME')) {
                    opts?.onToken?.('Часть...', 'Запрос = Новый Запрос;\nЧасть...');
                    await new Promise((_, reject) => {
                        opts.signal.addEventListener('abort', () => {
                            const e = new Error('aborted');
                            e.name = 'AbortError';
                            reject(e);
                        }, { once: true });
                    });
                }
                const out = usr.includes('Текущий черновик BSL')
                    ? 'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Организация, Количество ИЗ РегистрНакопления.Остатки";'
                    : '```bsl\nЗапрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Количество ИЗ РегистрНакопления.Остатки";\n```';
                if (opts?.onToken) {
                    const mid = Math.floor(out.length / 2);
                    opts.onToken(out.slice(0, mid), out.slice(0, mid));
                    opts.onToken(out.slice(mid), out);
                }
                return out;
            };

            const ctx = {
                subscriptions: [],
                secrets: { get: async () => 'test-key' },
                globalState: { get: () => 'ru', update: async () => {} }
            };
            const sidebar = new NormaHub1CSidebarProvider({ fsPath: '/ext' }, ctx);
            const view = {
                webview: {
                    html: '',
                    postMessage: m => {
                        messages.push(m);
                        return Promise.resolve(true);
                    },
                    onDidReceiveMessage: fn => {
                        rx = fn;
                        return { dispose() {} };
                    }
                }
            };
            await sidebar.resolveWebviewView(view, {}, {});
            await rx({ type: 'webviewReady' });

            // v1 query streams fenced-stripped BSL then settles queryResult (iteration: 1, refinable: true)
            await rx({ type: 'generateQuery', intent: 'Остатки по складам' });
            const qStreams1 = messages.filter(m => m.type === 'taskStream' && m.target === 'query');
            assert.ok(qStreams1.length >= 1, 'v1 query must emit taskStream before completion');
            assert.ok(!qStreams1.some(m => m.text.includes('```')), 'Streaming BSL preview must strip opening code fence');
            const res1 = messages.filter(m => m.type === 'queryResult').at(-1);
            assert.equal(res1.refinable, true);
            assert.equal(res1.iteration, 1);
            assert.equal(res1.reviewAvailable, true);
            assert.equal(res1.comparisonAvailable, true);

            // v2 refinement reads base from PreviewStore, injects v1 BSL into prompt, and yields iteration: 2
            await rx({ type: 'generateQuery', intent: 'Добавь Организация', refinePreviewId: res1.previewId });
            assert.ok(promptsSeen[1].usr.includes('Текущий черновик BSL (v1):'));
            assert.ok(promptsSeen[1].usr.includes('Запрос.Текст = "ВЫБРАТЬ Количество ИЗ РегистрНакопления.Остатки";'));
            assert.ok(promptsSeen[1].usr.includes('Правка пользователя:\nДобавь Организация'));
            const res2 = messages.filter(m => m.type === 'queryResult').at(-1);
            assert.equal(res2.refinable, true);
            assert.equal(res2.iteration, 2);
            assert.notEqual(res2.previewId, res1.previewId);
            assert.ok(res2.code.includes('Организация'));
            assert.equal(res2.reviewAvailable, true);
            assert.equal(res2.comparisonAvailable, true);

            // Cancel during v3 refinement emits preservePrevious: true so v2 survives on client
            const pendingCancel = rx({ type: 'generateQuery', intent: 'CANCEL_ME', refinePreviewId: res2.previewId });
            setTimeout(() => rx({ type: 'cancelTask' }), 20);
            await pendingCancel;
            const cancelRes = messages.filter(m => m.type === 'queryResult').at(-1);
            assert.equal(cancelRes.preservePrevious, true);
            assert.equal(cancelRes.error, 'Доработка отменена.');

            // explainSelection & AI BDD emit taskStream for their respective targets
            await rx({ type: 'explainSelection', code: 'Сообщить(1);' });
            assert.ok(messages.some(m => m.type === 'taskStream' && m.target === 'explain'));

            NormaHubClient.complete = async (_k, _m, _s, _u, _t, _max, opts) => {
                const feat = '# language: ru\nФункционал: Проверка\nСценарий: Тест\n  # TODO: шаги\n';
                opts?.onToken?.(feat, feat);
                return feat;
            };
            await rx({ type: 'generateBdd', entity: 'Заказ', useAI: true, prompt: 'Проверка' });
            assert.ok(messages.some(m => m.type === 'taskStream' && m.target === 'bdd'));

            // Non-refinable non-BSL preview cannot be used as refinement base
            const store = new PreviewStore();
            const mdPreview = store.add('text', 'markdown');
            assert.equal(store.getRefinementBase(mdPreview.previewId), undefined);
        } finally {
            NormaHubClient.getApiKey = oldKey;
            NormaHubClient.complete = oldComplete;
            MetadataScanner.scanWorkspace = oldScan;
        }
    }

    console.log('SSE streaming parser, transport safety, and iterative draft refinement tests passed.');
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
