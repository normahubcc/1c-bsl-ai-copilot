import { boundedCompletionControls } from './shared/config/models';
import * as vscode from 'vscode';
import * as https from 'https';
import { performance } from 'perf_hooks';
import { StringDecoder } from 'node:string_decoder';
import { NormaHubBalanceInfo } from './types';
import { NormaHubHttpError, NormaHubTransportError, isRetryableGatewayFailure, safeGatewayCode, safeGatewayRequestId } from './shared/api/gatewayErrors';
export { NormaHubHttpError, NormaHubTransportError } from './shared/api/gatewayErrors';

const SECRET_API_KEY = 'normahub1c.apiKey';

/**
 * Rejection reason for requests cancelled via AbortSignal.
 * The provider maps it to a silent `null` (no user-facing error, no log noise).
 */
export class CompletionCancelledError extends Error {
    constructor() {
        super('Completion request cancelled');
        this.name = 'CompletionCancelledError';
    }
}

export interface CompletionRequestOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
    /** At most one extra paid attempt, bounded by a single operation deadline. */
    retry?: {
        operationTimeoutMs: number;
        /** Explicit opt-in: a lost response may already have been processed and billed upstream. */
        retryUncertain?: boolean;
        /** Recheck editor identity, trust and cancellation before spending on a second request. */
        beforeRetry?: () => void;
    };
    /** Counts and fixed status only. Never receives model text, prompts or credentials. */
    onDiagnostics?: (diagnostics: CompletionDiagnostics) => void;
    /** Content-free retry progress. A presentation callback cannot affect transport. */
    onRetry?: (progress: { attempt: 2; delayMs: number; uncertain: boolean }) => void;
}

export interface CompletionDiagnostics {
    readonly finishReason: 'stop' | 'length' | 'other' | 'missing';
    readonly maxTokens: number;
    readonly promptTokens?: number;
    readonly completionTokens?: number;
    readonly reasoningTokens?: number;
}

export class CompletionTruncatedError extends Error {
    readonly diagnostics: CompletionDiagnostics;
    constructor(diagnostics: CompletionDiagnostics) {
        super(diagnostics.reasoningTokens !== undefined && diagnostics.reasoningTokens >= diagnostics.maxTokens * 0.75
            ? 'Модель израсходовала лимит ответа преимущественно на рассуждение. Сократите контекст или задачу и повторите запрос.'
            : 'Ответ модели обрезан лимитом токенов. Сократите задачу.');
        this.name = 'CompletionTruncatedError';
        this.diagnostics = diagnostics;
    }
}

function safeErrorCode(body: string): string | undefined {
    try {
        return safeGatewayCode(JSON.parse(body)?.error?.code);
    } catch { return undefined; }
}

function retryAfterMs(header: string | string[] | undefined): number | undefined {
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value !== 'string') return undefined;
    if (/^\d{1,8}$/.test(value.trim())) return Number(value.trim()) * 1000;
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new CompletionCancelledError());
    return new Promise((resolve, reject) => {
        const onAbort = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); reject(new CompletionCancelledError()); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) onAbort();
    });
}

function tokenCount(value: unknown): number | undefined {
    return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000_000 ? value as number : undefined;
}

export class NormaHubClient {
    public static async getApiKey(context: vscode.ExtensionContext): Promise<string> {
        const secret = await context.secrets.get(SECRET_API_KEY);
        if (secret && secret.trim()) {
            return secret.trim();
        }
        const envKey = process.env.NORMAHUB_API_KEY;
        return envKey ? envKey.trim() : '';
    }

    public static async setApiKey(context: vscode.ExtensionContext, key: string): Promise<void> {
        if (key && key.trim()) {
            await context.secrets.store(SECRET_API_KEY, key.trim());
        } else {
            await context.secrets.delete(SECRET_API_KEY);
        }
    }

    private static readonly DEFAULT_BASE_URL = 'https://api.normahub.cc/v1';

    public static getBaseUrl(): string {
        return this.DEFAULT_BASE_URL;
    }

    public static async checkBalance(apiKey: string): Promise<NormaHubBalanceInfo> {
        if (!apiKey) {
            return {
                balanceRub: 0,
                currency: 'RUB',
                status: 'invalid_key',
                error: 'API-ключ не задан'
            };
        }

        // Probe the authenticated model-list endpoint; this does not establish account balance.
        return new Promise((resolve) => {
            const baseUrl = this.getBaseUrl();
            const url = new URL(`${baseUrl}/models`);

            let settled = false;
            let deadlineTimer: NodeJS.Timeout | undefined;
            const finish = (value: NormaHubBalanceInfo) => {
                if (settled) return;
                settled = true;
                if (deadlineTimer) clearTimeout(deadlineTimer);
                resolve(value);
            };
            const req = https.get(
                url,
                {
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'User-Agent': 'NormaHub-1C-Copilot/1.0'
                    },
                    timeout: 4000
                },
                (res) => {
                    let body = '';
                    const decoder = new StringDecoder('utf8');
                    const interrupted = () => finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Ответ шлюза прерван.' });
                    res.on('error', interrupted);
                    res.on('aborted', interrupted);
                    res.on('data', chunk => {
                        if (settled) return;
                        body += typeof chunk === 'string' ? chunk : decoder.write(chunk);
                        if (body.length > 2 * 1024 * 1024) { interrupted(); req.destroy(); }
                    });
                    res.on('end', () => {
                        if (settled) return;
                        body += decoder.end();
                        if (res.statusCode === 200) {
                            try {
                                const models = JSON.parse(body);
                                if (!models || !Array.isArray(models.data)) throw new Error('Invalid model list');
                            } catch {
                                finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Шлюз вернул некорректный список моделей.' });
                                return;
                            }
                            // A valid model list establishes connectivity, not credit or inference permission.
                            finish({
                                balanceRub: 0,
                                currency: 'USD',
                                status: 'active'
                            });
                        } else if (res.statusCode === 401 || res.statusCode === 403) {
                            finish({
                                balanceRub: 0,
                                currency: 'USD',
                                status: 'unauthorized',
                                error: 'Неверный API-ключ'
                            });
                        } else if (res.statusCode === 402) {
                            finish({
                                balanceRub: 0,
                                currency: 'USD',
                                status: 'insufficient_funds',
                                error: 'Баланс исчерпан на normahub.cc'
                            });
                        } else if (res.statusCode === 429 && safeErrorCode(body) === 'budget_exceeded') {
                            finish({ balanceRub: 0, currency: 'USD', status: 'limit_reached', error: 'Лимит расходов API-ключа исчерпан.' });
                        } else {
                            finish({
                                balanceRub: 0,
                                currency: 'USD',
                                status: 'unavailable',
                                error: `Код ответа шлюза: ${res.statusCode}`
                            });
                        }
                    });
                }
            );

            req.on('error', () => {
                finish({
                    balanceRub: 0,
                    currency: 'RUB',
                    status: 'unavailable',
                    error: 'Не удалось связаться со шлюзом NormaHub.'
                });
            });

            req.on('timeout', () => {
                req.destroy();
                finish({
                    balanceRub: 0,
                    currency: 'RUB',
                    status: 'unavailable',
                    error: 'Таймаут соединения со шлюзом'
                });
            });
            if (!settled) deadlineTimer = setTimeout(() => {
                finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Таймаут соединения со шлюзом' });
                req.destroy();
            }, 4000);
        });
    }

    public static isCancelledError(err: unknown): boolean {
        return err instanceof CompletionCancelledError
            || (err instanceof Error && err.name === 'AbortError');
    }

    public static async complete(
        apiKey: string,
        model: string,
        systemPrompt: string,
        userPrompt: string,
        temperature = 0.1,
        maxTokens = 1500,
        options?: CompletionRequestOptions
    ): Promise<string> {
        const signal = options?.signal;
        const timeoutMs = options?.timeoutMs ?? 25000;
        const operationTimeoutMs = options?.retry?.operationTimeoutMs ?? timeoutMs;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(operationTimeoutMs) || operationTimeoutMs <= 0) {
            throw new Error('Некорректный таймаут запроса к NormaHub.');
        }
        const deadline = performance.now() + operationTimeoutMs;
        const url = new URL(`${this.getBaseUrl()}/chat/completions`);
        const payload = JSON.stringify({
            model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ],
            temperature,
            max_tokens: maxTokens,
            ...boundedCompletionControls(model)
        });

        for (let attempt = 1; attempt <= (options?.retry ? 2 : 1); attempt++) {
            if (signal?.aborted) throw new CompletionCancelledError();
            const remainingMs = deadline - performance.now();
            if (remainingMs <= 0) throw new Error('Таймаут запроса к шлюзу NormaHub');
            try {
                return await this.completeOnce(apiKey, url, payload, maxTokens, Math.min(timeoutMs, remainingMs), options);
            } catch (error) {
                if (signal?.aborted) throw new CompletionCancelledError();
                if (error instanceof NormaHubHttpError || error instanceof NormaHubTransportError) error.attempts = attempt;
                if (attempt !== 1 || !options?.retry || !isRetryableGatewayFailure(error, options.retry.retryUncertain)) throw error;
                const retryAfter = error instanceof NormaHubHttpError ? error.retryAfterMs : undefined;
                const backoffMs = 500 + Math.floor(Math.random() * 250);
                const delayMs = Math.max(backoffMs, retryAfter ?? 0);
                if (delayMs + Math.min(timeoutMs, 1000) >= deadline - performance.now()) throw error;
                options.retry.beforeRetry?.();
                try { options.onRetry?.({ attempt: 2, delayMs, uncertain: error instanceof NormaHubTransportError || error instanceof NormaHubHttpError && error.status === 408 }); } catch { /* UI progress cannot change retry policy. */ }
                await waitForRetry(delayMs, signal);
                if (signal?.aborted) throw new CompletionCancelledError();
                options.retry.beforeRetry?.();
            }
        }
        throw new Error('Запрос к NormaHub не завершён.');
    }

    private static completeOnce(
        apiKey: string, url: URL, payload: string, maxTokens: number, timeoutMs: number, options?: CompletionRequestOptions
    ): Promise<string> {
        const signal = options?.signal;
        return new Promise((resolve, reject) => {
            let settled = false;
            let deadlineTimer: NodeJS.Timeout | undefined;
            let requestId: string | undefined;
            const settleResolve = (v: string) => {
                if (!settled) { settled = true; cleanup(); resolve(v); }
            };
            const settleReject = (e: Error) => {
                if (!settled) { settled = true; cleanup(); reject(e); }
            };

            const req = https.request(
                url,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Length': Buffer.byteLength(payload)
                    },
                    timeout: timeoutMs
                },
                (res) => {
                    requestId = safeGatewayRequestId(res.headers?.['x-request-id']);
                    let data = '';
                    const decoder = new StringDecoder('utf8');
                    res.on('data', chunk => {
                        if (settled) return;
                        data += typeof chunk === 'string' ? chunk : decoder.write(chunk);
                        if (data.length > 2 * 1024 * 1024) { settleReject(new Error('Ответ шлюза превышает допустимый размер.')); req.destroy(); }
                    });
                    res.on('error', () => settleReject(new NormaHubTransportError('interrupted', requestId)));
                    res.on('aborted', () => settleReject(new NormaHubTransportError('interrupted', requestId)));
                    res.on('end', () => {
                        if (settled) return;
                        data += decoder.end();
                        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                            try {
                                const parsed = JSON.parse(data);
                                const finish = parsed.choices?.[0]?.finish_reason;
                                const diagnostics: CompletionDiagnostics = Object.freeze({
                                    finishReason: finish === 'stop' || finish === 'length' ? finish : finish == null ? 'missing' : 'other',
                                    maxTokens,
                                    ...(tokenCount(parsed.usage?.prompt_tokens) !== undefined ? { promptTokens: tokenCount(parsed.usage.prompt_tokens) } : {}),
                                    ...(tokenCount(parsed.usage?.completion_tokens) !== undefined ? { completionTokens: tokenCount(parsed.usage.completion_tokens) } : {}),
                                    ...(tokenCount(parsed.usage?.completion_tokens_details?.reasoning_tokens) !== undefined
                                        ? { reasoningTokens: tokenCount(parsed.usage.completion_tokens_details.reasoning_tokens) } : {})
                                });
                                try { options?.onDiagnostics?.(diagnostics); } catch { /* Diagnostics cannot break inference. */ }
                                if (finish === 'length') throw new CompletionTruncatedError(diagnostics);
                                const content = parsed.choices?.[0]?.message?.content || '';
                                if (typeof content !== 'string') throw new Error('Ожидался текстовый ответ модели');
                                settleResolve(content);
                            } catch (e: unknown) {
                                settleReject(e instanceof CompletionTruncatedError ? e : new Error(e instanceof Error && e.message === 'Ожидался текстовый ответ модели' ? e.message : 'Ошибка парсинга ответа шлюза.'));
                            }
                        } else {
                            settleReject(new NormaHubHttpError(res.statusCode ?? 0, safeErrorCode(data),
                                requestId, retryAfterMs(res.headers?.['retry-after'])));
                        }
                    });
                }
            );

            const onAbort = () => {
                settleReject(new CompletionCancelledError());
                try { req.destroy(); } catch (_) {}
            };

            const cleanup = () => {
                if (deadlineTimer) clearTimeout(deadlineTimer);
                try { signal?.removeEventListener('abort', onAbort); } catch (_) {}
            };

            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) { onAbort(); return; }

            req.on('error', (err: NodeJS.ErrnoException) => {
                // Node emits the abort-driven socket error after destroy(); map it to cancellation.
                if (signal?.aborted) {
                    settleReject(new CompletionCancelledError());
                } else {
                    const transient = ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH'].includes(err.code ?? '');
                    settleReject(new NormaHubTransportError('network', requestId, transient));
                }
            });
            req.on('timeout', () => {
                settleReject(new NormaHubTransportError('timeout', requestId));
                try { req.destroy(); } catch (_) {}
            });

            deadlineTimer = setTimeout(() => {
                settleReject(new NormaHubTransportError('timeout', requestId));
                try { req.destroy(); } catch (_) {}
            }, timeoutMs);

            req.write(payload);
            req.end();
        });
    }
}
