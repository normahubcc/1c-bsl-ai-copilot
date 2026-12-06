#!/usr/bin/env node
/**
 * Live smoke test for multi-provider transport (`NormaHubClient` + compiled `out/`):
 * (a) Ollama preset (`http://127.0.0.1:11434/v1`)
 * (b) Custom loopback reverse-proxy (`http://127.0.0.1:<port>/v1` -> `127.0.0.1:11434`)
 * (c) NormaHub gateway (`https://api.normahub.cc/v1`, key loaded in memory only, <= 3 calls)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const OUT_REPORT = path.join(ROOT, '.private', 'live-benchmark-v0.1.0-2026-12-06', 'provider-smoke.json');

const settings = new Map([
    ['baseUrl', 'https://api.normahub.cc/v1'],
    ['allowInsecurePrivateHttp', false],
    ['airGappedOnly', false],
    ['allowedEndpoints', []],
    ['dlpEnabled', true],
    ['dlpRedactPii', false],
    ['auditLogEnabled', false],
]);

const mockVscode = {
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
    Uri: { joinPath: (_b, ...p) => path.join(ROOT, ...p), parse: v => v },
};

const origLoad = Module._load;
Module._load = (name, ...args) => (name === 'vscode' ? mockVscode : origLoad.call(null, name, ...args));
const { CompletionTruncatedError, NormaHubClient, NormaHubHttpError, NormaHubTransportError } = require(path.join(ROOT, 'out/normahubClient'));
const { completionTokenBudget } = require(path.join(ROOT, 'out/shared/config/models'));
const { detectProviderPreset } = require(path.join(ROOT, 'out/shared/config/providers'));
Module._load = origLoad;

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        const req = http.get(url, { timeout: 5000 }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try {
                    resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
                } catch (err) {
                    reject(err);
                }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('Request timed out')); });
    });
}

function loadNormahubKeyInMemory() {
    if (process.env.NORMAHUB_API_KEY && /^nr_hub_/.test(process.env.NORMAHUB_API_KEY.trim())) {
        return process.env.NORMAHUB_API_KEY.trim();
    }
    const cfgPath = path.join(os.homedir(), '.config', 'opencode', 'opencode.jsonc');
    if (!fs.existsSync(cfgPath)) return '';
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const normahubBlock = raw.match(/"normahub"\s*:\s*\{[\s\S]*?"options"\s*:\s*\{[\s\S]*?"apiKey"\s*:\s*"([^"]+)"/);
    const key = normahubBlock ? normahubBlock[1].trim() : '';
    return /^nr_hub_/.test(key) ? key : '';
}

function startOllamaProxy() {
    return new Promise((resolve, reject) => {
        const server = http.createServer((clientReq, clientRes) => {
            const upstreamReq = http.request({
                hostname: '127.0.0.1',
                port: 11434,
                path: clientReq.url,
                method: clientReq.method,
                headers: { ...clientReq.headers, host: '127.0.0.1:11434' },
            }, upstreamRes => {
                clientRes.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
                upstreamRes.pipe(clientRes);
            });
            upstreamReq.on('error', err => {
                if (!clientRes.headersSent) clientRes.writeHead(502);
                clientRes.end(err.message);
            });
            clientReq.pipe(upstreamReq);
        });
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, port: addr.port });
        });
    });
}

async function runOllamaPresetScenario(model) {
    const baseUrl = 'http://127.0.0.1:11434/v1';
    settings.set('baseUrl', baseUrl);
    const preset = detectProviderPreset(baseUrl);
    assert.equal(preset.id, 'ollama');

    const balStart = Date.now();
    const balance = await NormaHubClient.checkBalance('');
    const balMs = Date.now() - balStart;
    assert.equal(balance.status, 'active', `ollama_preset checkBalance failed: ${JSON.stringify(balance)}`);
    assert.ok(Array.isArray(balance.availableModels) && balance.availableModels.includes(model));

    let inlineDiag;
    const inlStart = Date.now();
    const inlineOut = await NormaHubClient.complete(
        '',
        model,
        'Продолжи короткую строку кода 1С BSL. Верни только код без объяснений.',
        'Если ЗначениеЗаполнено(Товар) Тогда\n    ',
        0.1,
        completionTokenBudget(model, 'inline'),
        {
            inlineMode: true,
            timeoutMs: 30000,
            onDiagnostics: d => { inlineDiag = d; },
        }
    );
    const inlineMs = Date.now() - inlStart;
    assert.equal(/<think>|<\/think>/i.test(inlineOut), false, 'ollama_preset inline leaked <think>');

    let streamDiag;
    const chunks = [];
    let lastAcc = '';
    const stStart = Date.now();
    const streamOut = await NormaHubClient.complete(
        '',
        model,
        'Продолжи короткий фрагмент кода 1С BSL без пояснений.',
        'Для Каждого Стр Из Товары Цикл\n    ',
        0.1,
        completionTokenBudget(model, 'inline'),
        {
            inlineMode: true,
            timeoutMs: 60000,
            onDiagnostics: d => { streamDiag = d; },
            onToken: (delta, acc) => {
                chunks.push(delta);
                lastAcc = acc;
                assert.equal(/<think>|<\/think>/i.test(delta), false);
            },
        }
    );
    const streamMs = Date.now() - stStart;
    assert.equal(/<think>|<\/think>/i.test(streamOut), false, 'ollama_preset stream leaked <think>');
    if (chunks.length > 0) {
        assert.equal(lastAcc, streamOut);
    }

    return {
        label: 'ollama_preset',
        baseUrl,
        detectedPreset: preset.id,
        model,
        checkBalance: { status: balance.status, latencyMs: balMs, modelsCount: balance.availableModels.length },
        inline: {
            latencyMs: inlineMs,
            length: inlineOut.length,
            reasoningTokens: inlineDiag?.reasoningTokens ?? null,
            finishReason: inlineDiag?.finishReason ?? 'missing',
            thinkStripped: true,
        },
        stream: {
            streamMode: 'inline',
            latencyMs: streamMs,
            length: streamOut.length,
            chunks: chunks.length,
            reasoningTokens: streamDiag?.reasoningTokens ?? null,
            finishReason: streamDiag?.finishReason ?? 'missing',
            thinkStripped: true,
        },
    };
}

async function runCustomProxyScenario(model) {
    const { server, port } = await startOllamaProxy();
    try {
        const baseUrl = `http://127.0.0.1:${port}/v1`;
        settings.set('baseUrl', baseUrl);
        const preset = detectProviderPreset(baseUrl);
        assert.equal(preset.id, 'custom', `Expected custom preset for port ${port}, got ${preset.id}`);

        const balStart = Date.now();
        const balance = await NormaHubClient.checkBalance('');
        const balMs = Date.now() - balStart;
        assert.equal(balance.status, 'active', `custom_proxy checkBalance failed: ${JSON.stringify(balance)}`);
        assert.ok(Array.isArray(balance.availableModels) && balance.availableModels.includes(model));

        let diag;
        const reqStart = Date.now();
        let outcome = 'content';
        let length = 0;
        let finishReason = 'missing';
        let reasoningTokens = null;
        try {
            const out = await NormaHubClient.complete(
                '',
                model,
                'Ответь одной строкой кода BSL.',
                'Итог = 1 + 1;',
                0.1,
                64,
                {
                    timeoutMs: 60000,
                    onDiagnostics: d => { diag = d; },
                }
            );
            assert.ok(out.trim().length > 0, 'custom_proxy empty content');
            assert.equal(/<think>|<\/think>/i.test(out), false, 'custom_proxy leaked <think>');
            length = out.length;
            finishReason = diag?.finishReason ?? 'stop';
            reasoningTokens = diag?.reasoningTokens ?? null;
        } catch (err) {
            if (err instanceof CompletionTruncatedError) {
                outcome = 'truncated_reasoning';
                finishReason = err.diagnostics.finishReason;
                reasoningTokens = err.diagnostics.reasoningTokens ?? null;
            } else {
                throw err;
            }
        }
        return {
            label: 'custom_loopback_proxy',
            baseUrl,
            detectedPreset: preset.id,
            model,
            checkBalance: { status: balance.status, latencyMs: balMs, modelsCount: balance.availableModels.length },
            completion: {
                outcome,
                latencyMs: Date.now() - reqStart,
                length,
                reasoningTokens,
                finishReason,
                thinkStripped: true,
            },
        };
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
}

async function runNormahubAttempt(apiKey) {
    settings.set('baseUrl', 'https://api.normahub.cc/v1');
    const balStart = Date.now();
    const balance = await NormaHubClient.checkBalance(apiKey);
    const balMs = Date.now() - balStart;
    if (balance.status !== 'active') {
        const err = new Error(`NormaHub checkBalance status=${balance.status}: ${balance.error || ''}`);
        err.transient = balance.status === 'unavailable';
        throw err;
    }

    const inlineModel = 'deepseek-v4.1-flash-1017';
    let inlineDiag;
    const inlStart = Date.now();
    const inlineOut = await NormaHubClient.complete(
        apiKey,
        inlineModel,
        'Продолжи код 1С:Предприятие 8.3 на русском BSL. Верни только недостающие 1-2 строки без комментариев и Markdown.',
        'Для Каждого СтрокаТЧ Из Объект.Товары Цикл\n    ',
        0.1,
        completionTokenBudget(inlineModel, 'inline'),
        {
            inlineMode: true,
            timeoutMs: 25000,
            onDiagnostics: d => { inlineDiag = d; },
        }
    );
    const inlineMs = Date.now() - inlStart;
    assert.ok(inlineOut.trim().length > 0, 'NormaHub inline response empty');
    assert.equal(/<think>|<\/think>/i.test(inlineOut), false);

    const taskModel = 'gpt-6.1-sol';
    let taskDiag;
    const taskChunks = [];
    let taskAcc = '';
    const taskStart = Date.now();
    const taskOut = await NormaHubClient.complete(
        apiKey,
        taskModel,
        'Напиши краткий запрос 1С 8.3 без Markdown.',
        'Получи Ссылка, Наименование ИЗ Справочник.Номенклатура КАК Т ГДЕ НЕ Т.ПометкаУдаления',
        0.1,
        completionTokenBudget(taskModel, 'task'),
        {
            timeoutMs: 60000,
            onDiagnostics: d => { taskDiag = d; },
            onToken: (delta, acc) => {
                taskChunks.push(delta);
                taskAcc = acc;
            },
        }
    );
    const taskMs = Date.now() - taskStart;
    assert.ok(taskOut.trim().length > 0, 'NormaHub task response empty');
    assert.equal(/<think>|<\/think>/i.test(taskOut), false);
    if (taskChunks.length > 0) {
        assert.equal(taskAcc, taskOut);
    }

    return {
        label: 'normahub',
        baseUrl: 'https://api.normahub.cc/v1',
        detectedPreset: 'normahub',
        verifiedLive: true,
        checkBalance: { status: balance.status, latencyMs: balMs, modelsCount: balance.availableModels?.length ?? 0 },
        inline: {
            model: inlineModel,
            latencyMs: inlineMs,
            length: inlineOut.length,
            reasoningTokens: inlineDiag?.reasoningTokens ?? null,
            finishReason: inlineDiag?.finishReason ?? 'missing',
            thinkStripped: true,
        },
        stream: {
            model: taskModel,
            latencyMs: taskMs,
            length: taskOut.length,
            chunks: taskChunks.length,
            reasoningTokens: taskDiag?.reasoningTokens ?? null,
            finishReason: taskDiag?.finishReason ?? 'missing',
            thinkStripped: true,
        },
    };
}

async function runNormahubWithTransientRetry(apiKey) {
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            return await runNormahubAttempt(apiKey);
        } catch (err) {
            if (err instanceof NormaHubHttpError && err.status === 400) {
                throw err;
            }
            const isTransient = Boolean(err?.transient)
                || err instanceof NormaHubTransportError
                || (err instanceof NormaHubHttpError && err.status >= 500);
            if (isTransient && attempt === 1) {
                continue;
            }
            if (isTransient) {
                return {
                    label: 'normahub',
                    baseUrl: 'https://api.normahub.cc/v1',
                    verifiedLive: false,
                    status: 'не проверено вживую',
                    reason: err instanceof Error ? err.message : String(err),
                };
            }
            throw err;
        }
    }
}

async function main() {
    const report = {
        timestamp: new Date().toISOString(),
        scenarios: [],
    };

    const tagsResp = await fetchJson('http://127.0.0.1:11434/api/tags');
    assert.equal(tagsResp.statusCode, 200, 'Ollama /api/tags unavailable');
    const ollamaModel = tagsResp.data?.models?.[0]?.name;
    assert.ok(ollamaModel, 'Expected at least one local Ollama model');

    report.scenarios.push(await runOllamaPresetScenario(ollamaModel));
    report.scenarios.push(await runCustomProxyScenario(ollamaModel));

    const normahubKey = loadNormahubKeyInMemory();
    if (!normahubKey) {
        throw new Error('NormaHub API key not found in memory from env or opencode.jsonc');
    }
    report.scenarios.push(await runNormahubWithTransientRetry(normahubKey));

    const jsonText = JSON.stringify(report, null, 2);
    assert.equal(/nr_hub_|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{16,}/.test(jsonText), false, 'Report must not contain credentials');
    fs.mkdirSync(path.dirname(OUT_REPORT), { recursive: true });
    fs.writeFileSync(OUT_REPORT, `${jsonText}\n`, 'utf8');
    console.log(jsonText);
    console.log(`Live multi-provider smoke passed. Report saved to ${OUT_REPORT}`);
}

main().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
