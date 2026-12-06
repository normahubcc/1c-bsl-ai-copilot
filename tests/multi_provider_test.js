const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const https = require('node:https');
const Module = require('node:module');
const path = require('node:path');

const settings = new Map([
    ['baseUrl', 'https://api.normahub.cc/v1'],
    ['customModel', ''],
    ['customReasoningModel', ''],
    ['customAutocompleteModel', ''],
    ['reasoningModel', 'gpt-6.1-sol'],
    ['autocompleteModel', 'deepseek-v4.1-flash-1017'],
    ['allowInsecurePrivateHttp', false],
    ['airGappedOnly', false],
    ['allowedEndpoints', []],
    ['dlpEnabled', true],
    ['dlpRedactPii', false],
]);

const disposable = { dispose() {} };
let uriHandler;

const mockVscode = {
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    Uri: {
        parse: v => v,
        file: p => ({ fsPath: p, scheme: 'file', toString: () => `file://${p}` }),
        joinPath: (_b, ...parts) => path.join(__dirname, '..', ...parts),
    },
    env: { language: 'ru', clipboard: { writeText: async () => {} }, openExternal: async () => true },
    commands: { executeCommand: async () => {} },
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: () => disposable,
        onDidChangeTextEditorSelection: () => disposable,
        registerUriHandler: h => { uriHandler = h; return disposable; },
        showInformationMessage: async () => {},
        showWarningMessage: async () => {},
        showErrorMessage: async () => {},
    },
    workspace: {
        isTrusted: true,
        textDocuments: [],
        workspaceFolders: [],
        getConfiguration: () => ({
            get: (k, d) => (settings.has(k) ? settings.get(k) : d),
            inspect: k => ({ globalValue: settings.get(k) }),
            update: async (k, v) => { settings.set(k, v); },
        }),
    },
};

const origLoad = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? mockVscode : origLoad.call(this, name, ...args);
};

const {
    AI_PROVIDER_PRESETS,
    detectKeyProvider,
    detectProviderPreset,
    getProviderPreset,
    isReasoningCapableModel,
    normalizeProviderModelId,
} = require('../out/shared/config/providers');
const {
    buildChatCompletionBody,
    completionTokenBudget,
    isOpenAiReasoningStyleModel,
    providerCompletionControls,
    resolvePurposeModel,
    taskTimeouts,
} = require('../out/shared/config/models');
const { EXTENSION_VERSION, USER_AGENT } = require('../out/shared/config/version');
const { createThinkStreamFilter, stripLeadingThinkBlock } = require('../out/shared/api/thinkFilter');
const { SseStreamParser } = require('../out/shared/api/sseParser');
const { BALANCE_TIMEOUT_MS, NormaHubClient } = require('../out/normahubClient');
const { DlpScrubSession } = require('../out/shared/security/dlpScrubber');
const { safeGatewayRequestId } = require('../out/shared/api/gatewayErrors');
const { shouldAttachApiKey } = require('../out/shared/api/corporateNetwork');
const { MetadataScanner } = require('../out/metadataScanner');
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
const { registerNormahubAuthUriHandler } = require('../out/features/onboarding/api/authUriHandler');
const { beginNormahubAuthSession, clearNormahubAuthSessions } = require('../out/features/onboarding/model/authCallback');

Module._load = origLoad;

async function run() {
    // 1. Provider registry & NormaHub-exclusive OAuth invariant
    {
        const ids = AI_PROVIDER_PRESETS.map(p => p.id);
        assert.deepEqual(ids, ['normahub', 'openai', 'gemini', 'deepseek', 'openrouter', 'ollama', 'lmstudio', 'custom']);
        for (const p of AI_PROVIDER_PRESETS) {
            assert.equal(p.supportsOAuth, p.id === 'normahub', `OAuth must stay NormaHub-exclusive (${p.id})`);
        }
        assert.equal(detectProviderPreset('').id, 'normahub');
        assert.equal(detectProviderPreset('https://api.normahub.cc/v1').id, 'normahub');
        assert.equal(detectProviderPreset('https://api.openai.com/v1').id, 'openai');
        assert.equal(detectProviderPreset('https://generativelanguage.googleapis.com/v1beta/openai').id, 'gemini');
        assert.equal(detectProviderPreset('https://api.deepseek.com/v1').id, 'deepseek');
        assert.equal(detectProviderPreset('https://openrouter.ai/api/v1').id, 'openrouter');
        assert.equal(detectProviderPreset('http://localhost:11434/v1').id, 'ollama');
        assert.equal(detectProviderPreset('http://[::1]:1234/v1').id, 'lmstudio');
        assert.equal(detectProviderPreset('https://llm.corp.example/v1').id, 'custom');
        assert.equal(getProviderPreset('unknown-xyz').id, 'custom');
        assert.equal(normalizeProviderModelId('models/gemini-2.5-flash', 'generativelanguage.googleapis.com'), 'gemini-2.5-flash');
        assert.equal(normalizeProviderModelId('models/custom', 'api.openai.com'), 'models/custom');
    }

    // 2. OpenAI-compatible protocol payloads (max_tokens vs max_completion_tokens)
    {
        for (const stdModel of ['gpt-4.1', 'gemini-2.5-pro', 'deepseek-chat', 'gpt-6.1-sol']) {
            assert.equal(isOpenAiReasoningStyleModel(stdModel), false, stdModel);
            const payload = buildChatCompletionBody({
                model: stdModel,
                systemPrompt: 'sys',
                userPrompt: 'usr',
                temperature: 0.1,
                maxTokens: 1200,
                streaming: true,
            });
            assert.equal(payload.max_tokens, 1200);
            assert.equal(payload.temperature, 0.1);
            assert.equal('max_completion_tokens' in payload, false);
            assert.equal(payload.stream, true);
        }

        for (const rModel of ['o1', 'o3-mini', 'o4-mini', 'gpt-5', 'openai/gpt-5-mini']) {
            assert.equal(isOpenAiReasoningStyleModel(rModel), true, rModel);
            const payload = buildChatCompletionBody({
                model: rModel,
                systemPrompt: 'sys',
                userPrompt: 'usr',
                temperature: 0.1,
                maxTokens: 2048,
            });
            assert.equal(payload.max_completion_tokens, 2048);
            assert.equal('max_tokens' in payload, false);
            assert.equal('temperature' in payload, false);
        }

        const dsInline = buildChatCompletionBody({
            model: 'deepseek-v4.1-flash-1017',
            systemPrompt: 's',
            userPrompt: 'u',
            temperature: 0,
            maxTokens: 400,
            inlineMode: true,
        });
        assert.equal(dsInline.reasoning_effort, 'none');
        assert.equal(dsInline.max_tokens, 400);

        settings.set('customReasoningModel', '');
        settings.set('customModel', '');
        assert.equal(
            resolvePurposeModel('reasoningModel', mockVscode.workspace.getConfiguration('normahub1c'), true, 'gpt-6.1-sol', 'gemini-2.5-pro'),
            'gemini-2.5-pro'
        );
    }

    // 3. Per-origin SecretStorage isolation + non-leakage of nr_hub_* keys
    {
        const secretMap = new Map();
        const ctx = {
            secrets: {
                get: async k => secretMap.get(k),
                store: async (k, v) => { secretMap.set(k, v); },
                delete: async k => { secretMap.delete(k); },
            },
        };
        const prevEnv = process.env.NORMAHUB_API_KEY;
        delete process.env.NORMAHUB_API_KEY;
        try {
            settings.set('baseUrl', 'https://api.normahub.cc/v1');
            await NormaHubClient.setApiKey(ctx, 'nr_hub_main_123456');
            assert.equal(await NormaHubClient.getApiKey(ctx), 'nr_hub_main_123456');

            settings.set('baseUrl', 'https://api.openai.com/v1');
            assert.equal(await NormaHubClient.getApiKey(ctx), '', 'NormaHub key must never leak to OpenAI');
            await NormaHubClient.setApiKey(ctx, 'sk-openai-123456');
            assert.equal(await NormaHubClient.getApiKey(ctx), 'sk-openai-123456');

            settings.set('baseUrl', 'https://generativelanguage.googleapis.com/v1beta/openai');
            assert.equal(await NormaHubClient.getApiKey(ctx), '', 'OpenAI or NormaHub key must never leak to Gemini');
            const fakeGoogleKey = 'AIzaSy' + 'TestKey12345678901234567890123456';
            await NormaHubClient.setApiKey(ctx, fakeGoogleKey);
            assert.equal(await NormaHubClient.getApiKey(ctx), fakeGoogleKey);

            // Clearing OpenAI key must leave NormaHub and Gemini keys intact
            settings.set('baseUrl', 'https://api.openai.com/v1');
            await NormaHubClient.setApiKey(ctx, '');
            assert.equal(await NormaHubClient.getApiKey(ctx), '');
            settings.set('baseUrl', 'https://generativelanguage.googleapis.com/v1beta/openai');
            assert.equal(await NormaHubClient.getApiKey(ctx), fakeGoogleKey);
            settings.set('baseUrl', 'https://api.normahub.cc/v1');
            assert.equal(await NormaHubClient.getApiKey(ctx), 'nr_hub_main_123456');

            // Transport header guard
            assert.equal(shouldAttachApiKey('nr_hub_main_123456', new URL('https://api.openai.com/v1/models'), false), false);
            assert.equal(shouldAttachApiKey('nr_hub_main_123456', new URL('https://generativelanguage.googleapis.com/v1beta/openai/models'), false), false);
        } finally {
            if (prevEnv !== undefined) process.env.NORMAHUB_API_KEY = prevEnv;
        }
    }

    // 4. DLP scrubbing for Gemini AIza* and OpenRouter sk-or-v1-* + checkBalance /models
    {
        const fakeGoogleKey = 'AIzaSy' + 'B7x9DemoKey1234567890123456789012';
        const fakeOrKey = 'sk-or-v1-' + 'abcdef0123456789abcdef0123456789';
        const dlp = new DlpScrubSession({ enabled: true });
        const scrubbed = dlp.scrub(`G=${fakeGoogleKey}; OR=${fakeOrKey}`);
        assert.ok(!scrubbed.includes(fakeGoogleKey));
        assert.ok(!scrubbed.includes(fakeOrKey));
        assert.equal(dlp.restore(scrubbed), `G=${fakeGoogleKey}; OR=${fakeOrKey}`);
        assert.equal(safeGatewayRequestId(fakeGoogleKey), undefined);

        const origHttpsGet = https.get;
        let seenAuth = '';
        let seenUrl = '';
        try {
            https.get = (urlObj, opts, cb) => {
                seenUrl = String(urlObj);
                seenAuth = (opts && opts.headers && opts.headers.Authorization) || '';
                const req = new EventEmitter();
                req.destroy = () => {};
                process.nextTick(() => {
                    const res = new EventEmitter();
                    res.statusCode = 200;
                    cb(res);
                    if (seenUrl.includes('generativelanguage.googleapis.com')) {
                        res.emit('data', JSON.stringify({
                            data: [
                                { id: 'models/gemini-2.5-flash' },
                                { id: 'models/gemini-2.5-pro' },
                                { id: 'bad model id!!' },
                            ],
                        }));
                    } else {
                        res.emit('data', JSON.stringify({ data: [{ id: 'gpt-4.1' }, { id: 'o4-mini' }] }));
                    }
                    res.emit('end');
                });
                return req;
            };

            settings.set('baseUrl', 'https://generativelanguage.googleapis.com/v1beta/openai');
            const gemInfo = await NormaHubClient.checkBalance(fakeGoogleKey);
            assert.equal(gemInfo.status, 'active');
            assert.equal(seenAuth, `Bearer ${fakeGoogleKey}`);
            assert.deepEqual(gemInfo.availableModels, ['gemini-2.5-flash', 'gemini-2.5-pro']);

            settings.set('baseUrl', 'https://api.openai.com/v1');
            const oaiLeakCheck = await NormaHubClient.checkBalance('nr_hub_must_not_send_123');
            assert.equal(oaiLeakCheck.status, 'active');
            assert.equal(seenAuth, '', 'nr_hub_* header must never be sent to api.openai.com');

            const oaiInfo = await NormaHubClient.checkBalance('sk-openai-valid-123');
            assert.equal(oaiInfo.status, 'active');
            assert.equal(seenAuth, 'Bearer sk-openai-valid-123');
            assert.deepEqual(oaiInfo.availableModels, ['gpt-4.1', 'o4-mini']);
        } finally {
            https.get = origHttpsGet;
        }
    }

    // 5. Sidebar Host Handlers (selectProvider, saveProviderModels, changeModel, authUriHandler)
    {
        settings.set('baseUrl', 'https://api.normahub.cc/v1');
        settings.set('customReasoningModel', '');
        settings.set('customAutocompleteModel', '');

        const origCheck = NormaHubClient.checkBalance;
        const origScan = MetadataScanner.scanWorkspace;
        const origHttpGet = http.get;
        const messages = [];
        const secretMap = new Map([['normahub1c.apiKey', 'nr_hub_keep_me_123456']]);
        let receive;

        try {
            NormaHubClient.checkBalance = async apiKey => ({
                status: 'active',
                availableModels: apiKey ? ['gpt-4.1', 'o4-mini'] : ['qwen2.5-coder:14b'],
            });
            MetadataScanner.scanWorkspace = async () => ({ name: 'Cfg', objects: [], isDemoFallback: false });

            const ctx = {
                subscriptions: [],
                secrets: {
                    get: async k => secretMap.get(k),
                    store: async (k, v) => { secretMap.set(k, v); },
                    delete: async k => { secretMap.delete(k); },
                },
            };
            const view = {
                webview: {
                    cspSource: "'self'",
                    html: '',
                    asWebviewUri: p => String(p),
                    postMessage: m => { messages.push(m); return Promise.resolve(true); },
                    onDidReceiveMessage: fn => { receive = fn; return disposable; },
                },
            };

            let providerUpdates = 0;
            const sidebar = new NormaHub1CSidebarProvider(
                { fsPath: path.resolve(__dirname, '..') },
                ctx,
                undefined,
                () => { providerUpdates++; }
            );
            await sidebar.resolveWebviewView(view, {}, {});

            // Key/provider mismatch guards + atomic saveProviderKey
            await receive({ type: 'saveKey', value: 'sk-openai-bad-1234', source: 'settings' });
            const oaiMismatch = messages.filter(m => m.type === 'keyProviderMismatch').at(-1);
            assert.deepEqual(oaiMismatch.suggested, ['openai', 'deepseek']);
            assert.equal(secretMap.get('normahub1c.apiKey'), 'nr_hub_keep_me_123456');

            await receive({ type: 'saveKey', value: 'random-token-xyz', source: 'splash' });
            const unknownMismatch = messages.filter(m => m.type === 'keyProviderMismatch').at(-1);
            assert.deepEqual(unknownMismatch.suggested, []);
            assert.equal(secretMap.get('normahub1c.apiKey'), 'nr_hub_keep_me_123456');

            await receive({
                type: 'saveProviderKey',
                providerId: 'gemini',
                value: 'AIzaSyDemoKey12345678901234567890123456',
            });
            assert.equal(settings.get('baseUrl'), 'https://generativelanguage.googleapis.com/v1beta/openai');
            assert.equal(secretMap.get('normahub1c.providerKey.https://generativelanguage.googleapis.com'), 'AIzaSyDemoKey12345678901234567890123456');
            assert.equal(secretMap.get('normahub1c.apiKey'), 'nr_hub_keep_me_123456');

            await receive({ type: 'saveKey', value: 'nr_hub_wrong_provider_1234', source: 'settings' });
            const nhMismatch = messages.filter(m => m.type === 'keyProviderMismatch').at(-1);
            assert.deepEqual(nhMismatch.suggested, ['normahub']);
            assert.equal(secretMap.get('normahub1c.providerKey.https://generativelanguage.googleapis.com'), 'AIzaSyDemoKey12345678901234567890123456');

            // Switch back to NormaHub explicitly before continuing preset workflow checks
            await receive({ type: 'selectProvider', providerId: 'normahub', baseUrl: 'https://api.normahub.cc/v1' });

            await receive({
                type: 'selectProvider',
                providerId: 'openai',
                baseUrl: 'https://api.openai.com/v1',
                customReasoningModel: 'gpt-4.1',
                customAutocompleteModel: 'gpt-4.1-mini',
            });
            assert.equal(settings.get('baseUrl'), 'https://api.openai.com/v1');
            assert.equal(settings.get('customReasoningModel'), 'gpt-4.1');
            assert.equal(settings.get('customAutocompleteModel'), 'gpt-4.1-mini');
            const openaiStatus = messages.filter(m => m.type === 'sidebarStatus').at(-1);
            assert.equal(openaiStatus.providerId, 'openai');
            assert.equal(openaiStatus.providerSupportsOAuth, false);
            assert.equal(openaiStatus.hasKey, false);

            await receive({ type: 'saveKey', value: 'sk-openai-stored-9999' });
            const authedOpenAi = messages.filter(m => m.type === 'sidebarStatus').at(-1);
            assert.equal(authedOpenAi.hasKey, true);
            assert.equal(secretMap.get('normahub1c.apiKey'), 'nr_hub_keep_me_123456');

            await receive({ type: 'changeModel', model: 'o4-mini', purpose: 'reasoningModel' });
            assert.equal(settings.get('customReasoningModel'), 'o4-mini');

            await receive({ type: 'saveProviderModels', reasoningModel: 'gpt-5', autocompleteModel: 'gpt-4.1-mini' });
            assert.equal(settings.get('customReasoningModel'), 'gpt-5');
            assert.equal(settings.get('customAutocompleteModel'), 'gpt-4.1-mini');

            // SSRF blocked on metadata IP
            await receive({ type: 'selectProvider', providerId: 'custom', baseUrl: 'http://169.254.169.254/v1' });
            assert.match(messages.at(-1).error, /metadata|169\.254/);
            assert.equal(settings.get('baseUrl'), 'https://api.openai.com/v1');

            await receive({
                type: 'selectProvider',
                providerId: 'gemini',
                baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
            });
            assert.equal(settings.get('customReasoningModel'), 'gemini-2.5-pro');
            assert.equal(settings.get('customAutocompleteModel'), 'gemini-2.5-flash');

            // Switch to Ollama -> keyless active
            await receive({ type: 'selectProvider', providerId: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' });
            assert.equal(settings.get('baseUrl'), 'http://127.0.0.1:11434/v1');
            assert.ok(providerUpdates >= 4);

            // NormaHub OAuth callback binds key into NormaHub slot and resets baseUrl back to api.normahub.cc
            clearNormahubAuthSessions();
            let modalCalled = 0;
            mockVscode.window.showWarningMessage = async (_msg, _opts, confirmLabel) => {
                modalCalled++;
                return confirmLabel;
            };
            registerNormahubAuthUriHandler(ctx, async () => { await sidebar.notifyAuthChanged(); }, () => 'ru');
            const state = beginNormahubAuthSession();
            await uriHandler.handleUri({
                path: '/auth',
                query: `api_key=nr_hub_oauth_fresh_777777&state=${state}`,
            });
            assert.equal(modalCalled, 1);
            assert.equal(settings.get('baseUrl'), 'https://api.normahub.cc/v1');
            assert.equal(secretMap.get('normahub1c.apiKey'), 'nr_hub_oauth_fresh_777777');
            assert.equal(secretMap.get('normahub1c.providerKey.https://api.openai.com'), 'sk-openai-stored-9999');
        } finally {
            NormaHubClient.checkBalance = origCheck;
            MetadataScanner.scanWorkspace = origScan;
            http.get = origHttpGet;
        }
    }

    // 6. Provider completion controls, token budgets, timeouts, key detection & <think> filter
    {
        assert.equal(BALANCE_TIMEOUT_MS, 12000);
        assert.ok(USER_AGENT.includes(EXTENSION_VERSION));
        assert.equal(USER_AGENT, `NormaHub-1C-Copilot/${EXTENSION_VERSION}`);

        assert.equal(detectKeyProvider('nr_hub_demo123456'), 'normahub');
        assert.equal(detectKeyProvider('AIzaSyDemoKey123456'), 'gemini');
        assert.equal(detectKeyProvider('sk-or-v1-demo12345'), 'openrouter');
        assert.deepEqual(detectKeyProvider('sk-proj-demo12345'), ['openai', 'deepseek']);
        assert.equal(detectKeyProvider('random-token'), null);

        assert.equal(isReasoningCapableModel('o4-mini'), true);
        assert.equal(isReasoningCapableModel('gpt-5-mini'), true);
        assert.equal(isReasoningCapableModel('deepseek-reasoner'), true);
        assert.equal(isReasoningCapableModel('deepseek/deepseek-r1'), true);
        assert.equal(isReasoningCapableModel('gemini-2.5-pro'), true);
        assert.equal(isReasoningCapableModel('gemini-3-pro'), true);
        assert.equal(isReasoningCapableModel('qwq-32b'), true);
        assert.equal(isReasoningCapableModel('qwen3.5-0.8b-heretic:q8'), true);
        assert.equal(isReasoningCapableModel('claude-sonnet-thinking'), true);
        assert.equal(isReasoningCapableModel('gpt-6.1-sol'), false);
        assert.equal(isReasoningCapableModel('gpt-4.1-mini'), false);

        assert.deepEqual(providerCompletionControls('deepseek-v4.1-flash-1017', 'inline', 'normahub'), { reasoning_effort: 'none' });
        assert.deepEqual(providerCompletionControls('deepseek-v4.1-flash-1017', 'default', 'normahub'), { reasoning_effort: 'low' });
        assert.deepEqual(providerCompletionControls('gpt-5-mini', 'inline', 'openai'), { reasoning_effort: 'minimal' });
        assert.deepEqual(providerCompletionControls('gpt-5-mini', 'default', 'openai'), {});
        assert.deepEqual(providerCompletionControls('o4-mini', 'inline', 'openai'), { reasoning_effort: 'low' });
        assert.deepEqual(providerCompletionControls('gemini-2.5-flash', 'inline', 'gemini'), { reasoning_effort: 'none' });
        assert.deepEqual(providerCompletionControls('gemini-2.5-pro', 'inline', 'gemini'), { reasoning_effort: 'low' });
        assert.deepEqual(providerCompletionControls('gemini-2.5-pro', 'default', 'gemini'), {});
        assert.deepEqual(providerCompletionControls('deepseek-reasoner', 'inline', 'deepseek'), {});
        assert.deepEqual(providerCompletionControls('qwen3:8b', 'inline', 'ollama'), { reasoning_effort: 'none' });
        assert.deepEqual(providerCompletionControls('qwen3:8b', 'default', 'ollama'), {});
        assert.deepEqual(providerCompletionControls('llama3.1:8b', 'inline', 'ollama'), {});
        assert.deepEqual(providerCompletionControls('qwen3:8b', 'inline', 'lmstudio'), {});
        assert.deepEqual(providerCompletionControls('custom-model', 'inline', 'custom'), {});

        assert.equal(completionTokenBudget('gpt-4.1-mini', 'inline'), 800);
        assert.equal(completionTokenBudget('o4-mini', 'inline'), 4096);
        assert.equal(completionTokenBudget('deepseek-v4.1-flash-1017', 'task'), 8000);
        assert.equal(completionTokenBudget('gpt-6.2-sol', 'task'), 8000);
        assert.equal(completionTokenBudget('gpt-6-sol', 'task'), 8000);
        assert.equal(completionTokenBudget('gemini-4-carbon', 'task'), 8000);
        assert.equal(completionTokenBudget('gpt-6.1-sol', 'task'), 3000);
        assert.equal(completionTokenBudget('deepseek-reasoner', 'task'), 16000);

        assert.deepEqual(taskTimeouts('gpt-6.1-sol'), { attempt: 60000, operation: 125000 });
        assert.deepEqual(taskTimeouts('gpt-6.2-sol'), { attempt: 120000, operation: 245000 });
        assert.deepEqual(taskTimeouts('gpt-6-sol'), { attempt: 120000, operation: 245000 });
        assert.deepEqual(taskTimeouts('gemini-4-carbon'), { attempt: 90000, operation: 185000 });
        assert.deepEqual(taskTimeouts('o4-mini'), { attempt: 120000, operation: 245000 });

        assert.equal(stripLeadingThinkBlock('  <think>hidden reasoning</think>\n  Возврат 1;'), 'Возврат 1;');
        assert.equal(stripLeadingThinkBlock('Код("<think>literal</think>");'), 'Код("<think>literal</think>");');

        const deltas = [];
        let lastAcc = '';
        const filter = createThinkStreamFilter((d, acc) => { deltas.push(d); lastAcc = acc; });
        const chunks = ['  <th', 'ink>secret plan\n', '</th', 'ink>\n  ', 'Итог', ' = 1;'];
        let acc = '';
        for (const ch of chunks) {
            acc += ch;
            filter.onToken(ch, acc);
        }
        const finalOut = filter.flush(acc);
        assert.equal(finalOut, 'Итог = 1;');
        assert.equal(lastAcc, 'Итог = 1;');
        assert.equal(deltas.join(''), 'Итог = 1;');
        assert.equal(deltas.some(d => d.includes('secret')), false);

        const sseDeltas = [];
        const sseParser = new SseStreamParser();
        sseParser.feed(
            'data: {"choices":[{"delta":{"reasoning":"internal thought step 1"}}]}\n\n'
            + 'data: {"choices":[{"delta":{"reasoning":"step 2","content":""}}]}\n\n'
            + 'data: {"choices":[{"delta":{"content":"Возврат 42;"}}]}\n\n'
            + 'data: [DONE]\n\n',
            d => sseDeltas.push(d)
        );
        const sseDone = sseParser.end();
        assert.equal(sseDeltas.join(''), 'Возврат 42;');
        assert.equal(sseDone.content, 'Возврат 42;');
        assert.equal(sseDone.content.includes('internal thought'), false);
    }

    console.log('Multi-provider OpenAI-compatible + NormaHub-only OAuth tests passed.');
}

run().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
