import { buildAnthropicMessagesBody, buildChatCompletionBody, isAutoModel, usesNormaMessagesEndpoint } from './shared/config/models';
import { DEFAULT_NORMAHUB_BASE_URL, detectProviderPreset, extractAvailableModelIds } from './shared/config/providers';
import { USER_AGENT } from './shared/config/version';
import { AutoModelRouter } from './shared/api/autoModelRouter';
import { createThinkStreamFilter, stripLeadingThinkBlock } from './shared/api/thinkFilter';
import * as vscode from 'vscode';
import * as http from 'http';
import type * as net from 'node:net';
import type * as tls from 'node:tls';
import { performance } from 'perf_hooks';
import { StringDecoder } from 'node:string_decoder';
import { NormaHubBalanceInfo } from './types';
import { NormaHubHttpError, NormaHubTransportError, isRetryableGatewayFailure, safeGatewayCode, safeGatewayRequestId } from './shared/api/gatewayErrors';
import { MAX_SSE_BODY_BYTES, SseMidStreamError, SseStreamParser } from './shared/api/sseParser';
import {
    EndpointPolicyOptions,
    ValidatedEndpoint,
    dispatchCorporateRequest,
    isLoopbackHost,
    loadCustomCaBundle,
    readProtectedSetting,
    resolveProxyForTarget,
    shouldAttachApiKey,
    validateEndpointUrl,
} from './shared/api/corporateNetwork';
import { DlpScrubOptions, DlpScrubSession } from './shared/security/dlpScrubber';
import { recordSecurityAuditEvent } from './shared/security/auditLogger';
import { recordRoiDlpSummary } from './shared/security/roiTelemetry';
export { NormaHubHttpError, NormaHubTransportError } from './shared/api/gatewayErrors';
export type { EndpointPolicyOptions, ValidatedEndpoint } from './shared/api/corporateNetwork';

const SECRET_API_KEY = 'normahub1c.apiKey';
const SECRET_PROVIDER_KEY_PREFIX = 'normahub1c.providerKey.';
export const BALANCE_TIMEOUT_MS = 12000;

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

export type TransportPhase = 'connecting' | 'waiting' | 'streaming' | 'retrying';

export interface CompletionRequestOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
    /** Fast TCP/TLS connection establishment watchdog (default: 4000ms inline, 5000ms tasks). */
    connectTlsTimeoutMs?: number;
    /** Resettable inter-chunk watchdog while streaming tokens arrive (default: 30000ms). */
    streamIdleTimeoutMs?: number;
    /** Absolute ceiling for total single-attempt streaming duration. */
    hardCapMs?: number;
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
    /** Incremental streamed output deltas and accumulated response text. */
    onToken?: (delta: string, accumulated: string) => void;
    /** Content-free retry progress. A presentation callback cannot affect transport. */
    onRetry?: (progress: { attempt: 2; delayMs: number; uncertain: boolean }) => void;
    /** Transport phase transition notifications for responsive slow-model UI feedback. */
    onPhase?: (phase: TransportPhase) => void;
    /** Request fast non-reasoning controls for inline autocomplete when supported by the model. */
    inlineMode?: boolean;
    /** Client-side DLP scrubbing options; defaults to workspace normahub1c.dlp* settings. */
    dlp?: DlpScrubOptions & { readonly restoreRedacted?: boolean };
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
    public static readonly DEFAULT_BASE_URL = DEFAULT_NORMAHUB_BASE_URL;

    private static secretSlotForUrl(targetBaseUrl?: string): { slot: string; isDefault: boolean; isLoopback: boolean } {
        let resolvedUrl = NormaHubClient.DEFAULT_BASE_URL;
        let isLoopback = false;
        try {
            const raw = typeof targetBaseUrl === 'string' && targetBaseUrl.trim()
                ? targetBaseUrl.trim()
                : NormaHubClient.getBaseUrl();
            const validated = NormaHubClient.validateBaseUrl(raw);
            resolvedUrl = validated.url;
            isLoopback = validated.isLoopback;
        } catch {
            resolvedUrl = NormaHubClient.DEFAULT_BASE_URL;
            isLoopback = false;
        }
        const isDefault = resolvedUrl === NormaHubClient.DEFAULT_BASE_URL;
        if (isDefault) {
            return { slot: SECRET_API_KEY, isDefault: true, isLoopback: false };
        }
        const origin = new URL(resolvedUrl).origin.toLowerCase();
        return { slot: `${SECRET_PROVIDER_KEY_PREFIX}${origin}`, isDefault: false, isLoopback };
    }

    public static async getApiKey(context: vscode.ExtensionContext, targetBaseUrl?: string): Promise<string> {
        const { slot, isDefault, isLoopback } = NormaHubClient.secretSlotForUrl(targetBaseUrl);
        const rawSecret = await context.secrets.get(slot);
        const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';
        if (secret && (isDefault || isLoopback || !secret.startsWith('nr_hub_'))) {
            return secret;
        }
        if (isDefault) {
            const envKey = process.env.NORMAHUB_API_KEY;
            return envKey ? envKey.trim() : '';
        }
        const rawLegacy = await context.secrets.get(SECRET_API_KEY);
        const legacy = typeof rawLegacy === 'string' ? rawLegacy.trim() : '';
        if (legacy && (isLoopback || !legacy.startsWith('nr_hub_'))) {
            return legacy;
        }
        if (isLoopback) {
            const envKey = process.env.NORMAHUB_API_KEY;
            return envKey ? envKey.trim() : '';
        }
        return '';
    }

    public static async setApiKey(context: vscode.ExtensionContext, key: string, targetBaseUrl?: string): Promise<void> {
        const { slot, isDefault } = NormaHubClient.secretSlotForUrl(targetBaseUrl);
        if (key && key.trim()) {
            await context.secrets.store(slot, key.trim());
            return;
        }
        const existingSlot = await context.secrets.get(slot);
        if ((typeof existingSlot === 'string' && existingSlot.length > 0) || isDefault) {
            await context.secrets.delete(slot);
        }
        if (!isDefault) {
            const legacy = await context.secrets.get(SECRET_API_KEY);
            if (typeof legacy === 'string' && legacy.trim() && !legacy.trim().startsWith('nr_hub_') && existingSlot !== legacy) {
                await context.secrets.delete(SECRET_API_KEY);
            }
        }
    }

    public static async getNormahubApiKey(context: vscode.ExtensionContext): Promise<string> {
        return NormaHubClient.getApiKey(context, NormaHubClient.DEFAULT_BASE_URL);
    }

    public static async setNormahubApiKey(context: vscode.ExtensionContext, key: string): Promise<void> {
        return NormaHubClient.setApiKey(context, key, NormaHubClient.DEFAULT_BASE_URL);
    }

    private static readEndpointPolicy(): EndpointPolicyOptions {
        const cfg = vscode.workspace?.getConfiguration?.('normahub1c');
        const allowInsecurePrivateHttp = readProtectedSetting<boolean>(cfg, 'allowInsecurePrivateHttp', false) === true;
        const airGappedOnly = readProtectedSetting<boolean>(cfg, 'airGappedOnly', false) === true;
        const rawAllowed = readProtectedSetting<unknown>(cfg, 'allowedEndpoints', []);
        const allowedEndpoints: string[] = [];
        if (Array.isArray(rawAllowed)) {
            for (const item of rawAllowed) {
                if (typeof item === 'string' && item.trim().length > 0) allowedEndpoints.push(item);
            }
        }
        return { allowInsecurePrivateHttp, airGappedOnly, allowedEndpoints };
    }

    private static readNetworkExtras(): { ca?: string[]; proxyUrl?: string } {
        const cfg = vscode.workspace?.getConfiguration?.('normahub1c');
        const httpCfg = vscode.workspace?.getConfiguration?.('http');
        const caCertPath = readProtectedSetting<string>(cfg, 'caCertPath', '');
        const configuredProxy = readProtectedSetting<string>(cfg, 'proxyUrl', '');
        const vscodeProxy = httpCfg?.get<string>('proxy', '');
        return {
            ca: loadCustomCaBundle(caCertPath),
            proxyUrl: (configuredProxy || vscodeProxy || '').trim() || undefined,
        };
    }

    public static validateBaseUrl(rawUrl: string, policy?: EndpointPolicyOptions): ValidatedEndpoint {
        return validateEndpointUrl(rawUrl, policy ?? this.readEndpointPolicy());
    }

    public static getBaseUrl(): string {
        const configured = readProtectedSetting<string>(vscode.workspace?.getConfiguration?.('normahub1c'), 'baseUrl', '');
        const raw = typeof configured === 'string' && configured.trim()
            ? configured.trim()
            : this.DEFAULT_BASE_URL;
        return this.validateBaseUrl(raw).url;
    }

    public static isLoopbackBaseUrl(): boolean {
        try {
            return this.validateBaseUrl(this.getBaseUrl()).isLoopback;
        } catch {
            return false;
        }
    }

    public static allowsKeylessBaseUrl(): boolean {
        try {
            const validated = this.validateBaseUrl(this.getBaseUrl());
            return validated.isLoopback || validated.isTrustedPrivateHttp;
        } catch {
            return false;
        }
    }

    public static isDefaultBaseUrl(): boolean {
        try {
            return this.getBaseUrl() === this.DEFAULT_BASE_URL;
        } catch {
            return false;
        }
    }

    public static async checkBalance(apiKey: string): Promise<NormaHubBalanceInfo> {
        let baseUrl: string;
        let isLoopback: boolean;
        let isTrustedPrivateHttp: boolean;
        try {
            ({ url: baseUrl, isLoopback, isTrustedPrivateHttp } = this.validateBaseUrl(this.getBaseUrl()));
        } catch (err: unknown) {
            return {
                balanceRub: 0,
                currency: 'USD',
                status: 'unavailable',
                error: err instanceof Error ? err.message : 'Некорректный baseUrl'
            };
        }

        if (!apiKey && !isLoopback && !isTrustedPrivateHttp) {
            return {
                balanceRub: 0,
                currency: 'RUB',
                status: 'invalid_key',
                error: 'API-ключ не задан'
            };
        }

        let ca: string[] | undefined;
        let proxyUrl: URL | undefined;
        const targetUrl = new URL(`${baseUrl}/models`);
        try {
            const extras = this.readNetworkExtras();
            ca = extras.ca;
            proxyUrl = resolveProxyForTarget(targetUrl, extras.proxyUrl, undefined, this.readEndpointPolicy().airGappedOnly);
        } catch (err: unknown) {
            return {
                balanceRub: 0,
                currency: 'USD',
                status: 'unavailable',
                error: err instanceof Error ? err.message : 'Ошибка конфигурации сети'
            };
        }

        const isDefaultEndpoint = baseUrl === NormaHubClient.DEFAULT_BASE_URL;

        // Probe the authenticated model-list endpoint; this does not establish account balance.
        return new Promise((resolve) => {
            const url = targetUrl;
            const headers: Record<string, string> = {
                'User-Agent': USER_AGENT
            };
            if (shouldAttachApiKey(apiKey, url, isLoopback)) {
                headers['Authorization'] = `Bearer ${apiKey}`;
            }

            let settled = false;
            let deadlineTimer: NodeJS.Timeout | undefined;
            let releaseDispatch: (() => void) | undefined;
            const finish = (value: NormaHubBalanceInfo) => {
                if (settled) return;
                settled = true;
                if (deadlineTimer) clearTimeout(deadlineTimer);
                try { releaseDispatch?.(); } catch {}
                resolve(value);
            };
            const handleResponse = (res: http.IncomingMessage, reqHandle: http.ClientRequest) => {
                let body = '';
                const decoder = new StringDecoder('utf8');
                const interrupted = () => finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Ответ шлюза прерван.' });
                res.on('error', interrupted);
                res.on('aborted', interrupted);
                res.on('data', chunk => {
                    if (settled) return;
                    body += typeof chunk === 'string' ? chunk : decoder.write(chunk);
                    if (body.length > 4 * 1024 * 1024) { interrupted(); reqHandle.destroy(); }
                });
                res.on('end', () => {
                    if (settled) return;
                    body += decoder.end();
                    if (res.statusCode === 200) {
                        let availableModels: string[] = [];
                        try {
                            const models = JSON.parse(body);
                            if (!models || !Array.isArray(models.data)) throw new Error('Invalid model list');
                            if (isDefaultEndpoint) {
                                AutoModelRouter.updateFromNormaCatalog(models.data);
                            }
                            availableModels = extractAvailableModelIds(models, url.hostname, 150);
                        } catch {
                            finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Шлюз вернул некорректный список моделей.' });
                            return;
                        }
                        finish({ balanceRub: 0, currency: 'USD', status: 'active', availableModels });
                    } else if (res.statusCode === 401 || res.statusCode === 403) {
                        finish({ balanceRub: 0, currency: 'USD', status: 'unauthorized', error: 'Неверный API-ключ' });
                    } else if (res.statusCode === 402) {
                        finish({
                            balanceRub: 0,
                            currency: 'USD',
                            status: 'insufficient_funds',
                            error: isDefaultEndpoint ? 'Баланс исчерпан на normahub.cc' : 'Баланс провайдера исчерпан (HTTP 402)'
                        });
                    } else if (res.statusCode === 429 && safeErrorCode(body) === 'budget_exceeded') {
                        finish({ balanceRub: 0, currency: 'USD', status: 'limit_reached', error: 'Лимит расходов API-ключа исчерпан.' });
                    } else {
                        finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: `Код ответа шлюза: ${res.statusCode}` });
                    }
                });
            };

            const attachRequestEvents = (req: http.ClientRequest) => {
                req.on('error', () => {
                    finish({
                        balanceRub: 0,
                        currency: 'RUB',
                        status: 'unavailable',
                        error: isDefaultEndpoint ? 'Не удалось связаться со шлюзом Norma.' : 'Не удалось связаться с AI-шлюзом.'
                    });
                });
                req.on('timeout', () => {
                    req.destroy();
                    finish({ balanceRub: 0, currency: 'RUB', status: 'unavailable', error: 'Таймаут соединения со шлюзом. Проверьте сеть, VPN или normahub1c.proxyUrl.' });
                });
                if (!settled) {
                    deadlineTimer = setTimeout(() => {
                        finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: 'Таймаут соединения со шлюзом. Проверьте сеть, VPN или normahub1c.proxyUrl.' });
                        req.destroy();
                    }, BALANCE_TIMEOUT_MS);
                }
            };

            releaseDispatch = dispatchCorporateRequest({
                url,
                method: 'GET',
                headers,
                timeoutMs: BALANCE_TIMEOUT_MS,
                ca,
                proxyUrl,
                onRequest: attachRequestEvents,
                onResponse: handleResponse,
                onProxyError: err => finish({ balanceRub: 0, currency: 'USD', status: 'unavailable', error: err.message || 'Ошибка прокси.' }),
            });
            if (settled) releaseDispatch();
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
        const startedAt = performance.now();
        const signal = options?.signal;
        const timeoutMs = options?.timeoutMs ?? 25000;
        const operationTimeoutMs = options?.retry?.operationTimeoutMs ?? timeoutMs;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(operationTimeoutMs) || operationTimeoutMs <= 0) {
            throw new Error('Некорректный таймаут запроса к Norma.');
        }
        const deadline = performance.now() + operationTimeoutMs;
        const { url: baseUrl, isLoopback, isTrustedPrivateHttp } = this.validateBaseUrl(this.getBaseUrl());
        if (!apiKey && !isLoopback && !isTrustedPrivateHttp) {
            throw new Error('API-ключ не задан.');
        }
        const requestedModel = model;
        const providerId = baseUrl === this.DEFAULT_BASE_URL ? 'normahub' : detectProviderPreset(baseUrl).id;
        const requestedPurpose = options?.inlineMode ? 'inline' : 'task';
        const autoRouteEnabled = baseUrl === this.DEFAULT_BASE_URL && isAutoModel(requestedModel);
        let activeModel = autoRouteEnabled ? AutoModelRouter.getBestCachedModel(requestedPurpose).model : requestedModel;
        let useAnthropicMessages = usesNormaMessagesEndpoint(activeModel, providerId);
        let activeUrl = new URL(`${baseUrl}${useAnthropicMessages ? '/messages' : '/chat/completions'}`);
        const cfg = vscode.workspace?.getConfiguration?.('normahub1c');
        const dlpEnabled = options?.dlp?.enabled ?? (readProtectedSetting<boolean>(cfg, 'dlpEnabled', true) !== false);
        const dlpRedactPii = options?.dlp?.redactPii ?? (readProtectedSetting<boolean>(cfg, 'dlpRedactPii', false) === true);
        const restoreRedacted = options?.dlp?.restoreRedacted !== false;
        const auditLogEnabled = readProtectedSetting<boolean>(cfg, 'auditLogEnabled', false) === true;

        const dlpSession = new DlpScrubSession({ enabled: dlpEnabled, redactPii: dlpRedactPii });
        const safeSystemPrompt = dlpSession.scrub(systemPrompt);
        const safeUserPrompt = dlpSession.scrub(userPrompt);
        const dlpSummary = dlpSession.summary();
        if (dlpSummary.totalRedactions > 0) {
            recordRoiDlpSummary(dlpSummary);
        }

        const streaming = typeof options?.onToken === 'function';
        let lastDiagnostics: CompletionDiagnostics | undefined;

        const { ca, proxyUrl: configuredProxy } = this.readNetworkExtras();
        const airGappedOnly = this.readEndpointPolicy().airGappedOnly;
        const buildPayload = (targetModel: string, useMessagesApi: boolean, useStream: boolean): string => JSON.stringify(
            useMessagesApi
                ? buildAnthropicMessagesBody({
                    model: targetModel,
                    systemPrompt: safeSystemPrompt,
                    userPrompt: safeUserPrompt,
                    temperature,
                    maxTokens,
                    streaming: useStream,
                })
                : buildChatCompletionBody({
                    model: targetModel,
                    systemPrompt: safeSystemPrompt,
                    userPrompt: safeUserPrompt,
                    temperature,
                    maxTokens,
                    streaming: useStream,
                    inlineMode: options?.inlineMode,
                    providerId,
                })
        );

        let attemptStreaming = streaming;
        let outcomeStatus: 'ok' | 'error' | 'cancelled' = 'error';
        try {
            for (let attempt = 1; attempt <= (options?.retry ? 2 : 1); attempt++) {
                if (signal?.aborted) throw new CompletionCancelledError();
                const remainingMs = deadline - performance.now();
                if (remainingMs <= 0) throw new Error('Таймаут запроса к шлюзу Norma');

                if (autoRouteEnabled) {
                    activeModel = AutoModelRouter.getBestCachedModel(requestedPurpose).model;
                }
                useAnthropicMessages = usesNormaMessagesEndpoint(activeModel, providerId);
                activeUrl = new URL(`${baseUrl}${useAnthropicMessages ? '/messages' : '/chat/completions'}`);
                const attemptProxyUrl = resolveProxyForTarget(activeUrl, configuredProxy, undefined, airGappedOnly);

                let attemptTokensDelivered = false;
                const rawOnToken = options?.onToken;
                const trackedOnToken = rawOnToken
                    ? (delta: string, accumulated: string) => {
                        if (delta) attemptTokensDelivered = true;
                        rawOnToken(delta, accumulated);
                    }
                    : undefined;
                const restorer = attemptStreaming && restoreRedacted && trackedOnToken
                    ? dlpSession.createStreamRestorer(trackedOnToken)
                    : undefined;
                const thinkTarget = restorer ? restorer.onToken : trackedOnToken;
                const thinkFilter = attemptStreaming && thinkTarget
                    ? createThinkStreamFilter(thinkTarget)
                    : undefined;
                const attemptOptions: CompletionRequestOptions | undefined = options
                    ? {
                        ...options,
                        ...(options.hardCapMs !== undefined
                            ? { hardCapMs: Math.min(options.hardCapMs, remainingMs) }
                            : (attemptStreaming
                                ? { hardCapMs: Math.min(Math.max(timeoutMs * 2, timeoutMs + 30_000), remainingMs) }
                                : {})),
                        onDiagnostics: diagnostics => {
                            lastDiagnostics = diagnostics;
                            options.onDiagnostics?.(diagnostics);
                        },
                        onToken: attemptStreaming ? thinkFilter?.onToken : undefined,
                    }
                    : undefined;

                const attemptStartedAt = performance.now();
                try {
                    const rawResponse = await this.completeOnce(
                        apiKey,
                        activeUrl,
                        buildPayload(activeModel, useAnthropicMessages, attemptStreaming),
                        maxTokens,
                        Math.min(timeoutMs, remainingMs),
                        attemptStreaming,
                        attemptOptions,
                        ca,
                        attemptProxyUrl,
                        useAnthropicMessages
                    );
                    if (baseUrl === this.DEFAULT_BASE_URL) {
                        AutoModelRouter.recordOutcome(
                            activeModel,
                            Math.round(performance.now() - attemptStartedAt),
                            true,
                            false,
                            Date.now(),
                            requestedPurpose
                        );
                    }
                    const stripped = thinkFilter
                        ? thinkFilter.flush(rawResponse)
                        : stripLeadingThinkBlock(rawResponse);
                    const finalResponse = restorer
                        ? restorer.flush(stripped)
                        : (restoreRedacted ? dlpSession.restore(stripped) : stripped);
                    if (streaming && !attemptStreaming && trackedOnToken && finalResponse.length > 0) {
                        try {
                            trackedOnToken(finalResponse, finalResponse);
                        } catch { /* Listener errors cannot abort completion. */ }
                    }
                    outcomeStatus = 'ok';
                    return finalResponse;
                } catch (error) {
                    if (signal?.aborted) throw new CompletionCancelledError();
                    if (baseUrl === this.DEFAULT_BASE_URL && !this.isCancelledError(error)) {
                        const cooldownWorthy = (error instanceof NormaHubTransportError && !error.safePreSend)
                            || (error instanceof NormaHubHttpError && (error.status === 502 || error.status === 503 || error.status === 504 || error.status === 429 || error.status === 408));
                        if (cooldownWorthy) {
                            AutoModelRouter.recordOutcome(
                                activeModel,
                                Math.round(performance.now() - attemptStartedAt),
                                false,
                                true,
                                Date.now(),
                                requestedPurpose
                            );
                        }
                    }
                    if (error instanceof NormaHubHttpError || error instanceof NormaHubTransportError) error.attempts = attempt;
                    if (attempt !== 1 || !options?.retry || !isRetryableGatewayFailure(error, options.retry.retryUncertain)) throw error;
                    const isSafePreSend = error instanceof NormaHubTransportError && error.safePreSend;
                    if (
                        attemptStreaming
                        && !options?.inlineMode
                        && !attemptTokensDelivered
                        && (
                            (error instanceof NormaHubHttpError && (error.status === 502 || error.status === 503 || error.status === 504) && error.retryable)
                            || (error instanceof NormaHubTransportError && !isSafePreSend && (error.kind === 'timeout' || error.kind === 'interrupted'))
                        )
                    ) {
                        // Upstream streaming adapter may fail before emitting tokens while non-streaming succeeds.
                        attemptStreaming = false;
                    }
                    const retryAfter = error instanceof NormaHubHttpError ? error.retryAfterMs : undefined;
                    const backoffMs = isSafePreSend
                        ? 300 + Math.floor(Math.random() * 200)
                        : 500 + Math.floor(Math.random() * 250);
                    const delayMs = Math.max(backoffMs, retryAfter ?? 0);
                    if (delayMs + Math.min(timeoutMs, 1000) >= deadline - performance.now()) throw error;
                    options.retry.beforeRetry?.();
                    try { options.onPhase?.('retrying'); } catch { /* UI phase listener cannot change retry policy. */ }
                    const uncertain = !isSafePreSend && (error instanceof NormaHubTransportError || (error instanceof NormaHubHttpError && error.status === 408));
                    try { options.onRetry?.({ attempt: 2, delayMs, uncertain }); } catch { /* UI progress cannot change retry policy. */ }
                    await waitForRetry(delayMs, signal);
                    if (signal?.aborted) throw new CompletionCancelledError();
                    options.retry.beforeRetry?.();
                }
            }
            throw new Error('Запрос к Norma не завершён.');
        } catch (err) {
            outcomeStatus = this.isCancelledError(err) ? 'cancelled' : 'error';
            throw err;
        } finally {
            recordSecurityAuditEvent({
                timestamp: new Date().toISOString(),
                endpointHost: activeUrl.host,
                model: activeModel,
                streaming,
                status: outcomeStatus,
                dlpRedactions: dlpSummary.totalRedactions,
                dlpCategories: dlpSummary.categories,
                ...(lastDiagnostics?.promptTokens !== undefined ? { promptTokens: lastDiagnostics.promptTokens } : {}),
                ...(lastDiagnostics?.completionTokens !== undefined ? { completionTokens: lastDiagnostics.completionTokens } : {}),
                durationMs: Math.round(performance.now() - startedAt),
            }, auditLogEnabled);
        }
    }

    private static completeOnce(
        apiKey: string,
        url: URL,
        payload: string,
        maxTokens: number,
        timeoutMs: number,
        streaming: boolean,
        options?: CompletionRequestOptions,
        ca?: string[],
        proxyUrl?: URL,
        useAnthropicMessages = false
    ): Promise<string> {
        const signal = options?.signal;
        const hardCapMs = options?.hardCapMs ?? (streaming ? Math.max(timeoutMs * 2, timeoutMs + 30_000) : timeoutMs);
        const rawConnectTlsTimeoutMs = options?.connectTlsTimeoutMs
            ?? (options?.inlineMode ? 4_000 : 5_000);
        const connectTlsTimeoutMs = Math.max(1, Math.min(rawConnectTlsTimeoutMs, timeoutMs, hardCapMs));
        const rawStreamIdleTimeoutMs = options?.streamIdleTimeoutMs ?? 30_000;
        const streamIdleTimeoutMs = Math.max(1, Math.min(rawStreamIdleTimeoutMs, hardCapMs));

        return new Promise((resolve, reject) => {
            let settled = false;
            let connectTimer: NodeJS.Timeout | undefined;
            let firstByteTimer: NodeJS.Timeout | undefined;
            let idleTimer: NodeJS.Timeout | undefined;
            let hardCapTimer: NodeJS.Timeout | undefined;
            let socketAttached = false;
            let socketConnected = false;
            let responseStarted = false;
            let firstChunkSeen = false;
            let lastEmittedPhase: TransportPhase | undefined;
            let requestId: string | undefined;
            let sseParser: SseStreamParser | undefined;
            let activeReq: http.ClientRequest | undefined;
            let attachedSocket: (net.Socket | tls.TLSSocket) | undefined;
            let socketConnectEvent: 'connect' | 'secureConnect' | undefined;
            let onSocketConnected: (() => void) | undefined;
            let releaseDispatch: (() => void) | undefined;

            const emitPhase = (phase: TransportPhase) => {
                if (settled || lastEmittedPhase === phase) return;
                lastEmittedPhase = phase;
                try { options?.onPhase?.(phase); } catch { /* Phase listener cannot break inference. */ }
            };

            const detachSocketListener = () => {
                if (attachedSocket && socketConnectEvent && onSocketConnected) {
                    try { attachedSocket.removeListener(socketConnectEvent, onSocketConnected); } catch (_) {}
                }
                attachedSocket = undefined;
                socketConnectEvent = undefined;
                onSocketConnected = undefined;
            };

            const cleanup = () => {
                if (connectTimer) { clearTimeout(connectTimer); connectTimer = undefined; }
                if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = undefined; }
                if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; }
                if (hardCapTimer) { clearTimeout(hardCapTimer); hardCapTimer = undefined; }
                detachSocketListener();
                try { signal?.removeEventListener('abort', onAbort); } catch (_) {}
                try { releaseDispatch?.(); } catch (_) {}
            };
            const settleResolve = (v: string) => {
                if (!settled) { settled = true; cleanup(); resolve(v); }
            };
            const settleReject = (e: Error) => {
                if (!settled) { settled = true; cleanup(); reject(e); }
            };
            const canRetryTransport = () => !(sseParser && sseParser.receivedTokens);

            const onAbort = () => {
                settleReject(new CompletionCancelledError());
                try { activeReq?.destroy(); } catch (_) {}
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) { onAbort(); return; }

            emitPhase('connecting');

            // Phase 2 watchdog: wait for response completion (non-stream) or first token/data chunk (stream).
            firstByteTimer = setTimeout(() => {
                settleReject(new NormaHubTransportError('timeout', requestId, canRetryTransport(), false));
                try { activeReq?.destroy(); } catch (_) {}
            }, timeoutMs);

            // Hard cap watchdog: bounds total streaming duration even with slow trickling tokens.
            if (streaming) {
                hardCapTimer = setTimeout(() => {
                    settleReject(new NormaHubTransportError('timeout', requestId, canRetryTransport(), false));
                    try { activeReq?.destroy(); } catch (_) {}
                }, hardCapMs);
            }

            const headers: Record<string, string | number> = {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
                'User-Agent': USER_AGENT,
            };
            if (streaming) {
                headers['Accept'] = 'text/event-stream, application/json';
            }
            if (useAnthropicMessages) {
                headers['anthropic-version'] = '2023-06-01';
            }
            if (shouldAttachApiKey(apiKey, url, isLoopbackHost(url.hostname))) {
                headers['Authorization'] = `Bearer ${apiKey}`;
                if (useAnthropicMessages) {
                    headers['x-api-key'] = apiKey;
                }
            }

            const onResponse = (res: http.IncomingMessage) => {
                responseStarted = true;
                socketConnected = true;
                if (connectTimer) { clearTimeout(connectTimer); connectTimer = undefined; }
                emitPhase('waiting');
                requestId = safeGatewayRequestId(res.headers?.['x-request-id']);
                const statusCode = res.statusCode ?? 0;
                const isSuccess = statusCode >= 200 && statusCode < 300;
                const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
                if (streaming && isSuccess) {
                    sseParser = new SseStreamParser(MAX_SSE_BODY_BYTES);
                }
                let sseMode: boolean | undefined = !sseParser
                    ? false
                    : contentType.includes('text/event-stream')
                        ? true
                        : contentType.includes('application/json')
                            ? false
                            : undefined;

                const resetIdleWatchdog = () => {
                    if (!streaming || !isSuccess) return;
                    if (idleTimer) clearTimeout(idleTimer);
                    idleTimer = setTimeout(() => {
                        settleReject(new NormaHubTransportError('timeout', requestId, canRetryTransport(), false));
                        try { activeReq?.destroy(); } catch (_) {}
                    }, streamIdleTimeoutMs);
                };

                let data = '';
                const decoder = new StringDecoder('utf8');
                const probeChunks: Array<Buffer | string> = [];
                let probeText = '';
                let totalBytes = 0;

                const appendPlainChunk = (part: Buffer | string): boolean => {
                    data += typeof part === 'string' ? part : decoder.write(part);
                    if (data.length > MAX_SSE_BODY_BYTES) {
                        settleReject(new Error('Ответ шлюза превышает допустимый размер.'));
                        try { activeReq?.destroy(); } catch {}
                        return false;
                    }
                    return true;
                };

                const feedSseChunk = (part: Buffer | string): boolean => {
                    try {
                        sseParser!.feed(part, options?.onToken);
                        return true;
                    } catch (err: unknown) {
                        const mapped = err instanceof SseMidStreamError
                            ? new NormaHubHttpError(502, err.code, requestId, undefined, canRetryTransport())
                            : err instanceof Error ? err : new Error('Ошибка чтения потока шлюза.');
                        settleReject(mapped);
                        try { activeReq?.destroy(); } catch {}
                        return false;
                    }
                };

                res.on('data', chunk => {
                    if (settled) return;
                    if (streaming && isSuccess) {
                        if (!firstChunkSeen) {
                            firstChunkSeen = true;
                            if (firstByteTimer) { clearTimeout(firstByteTimer); firstByteTimer = undefined; }
                            try {
                                if (typeof (activeReq as { setTimeout?: (ms: number) => void } | undefined)?.setTimeout === 'function') {
                                    activeReq!.setTimeout(0);
                                }
                            } catch (_) {}
                            if (sseMode !== false) {
                                emitPhase('streaming');
                            }
                        }
                        resetIdleWatchdog();
                    }
                    const incomingLen = typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk.length;
                    totalBytes += incomingLen;
                    if (sseMode === true) {
                        feedSseChunk(chunk);
                        return;
                    }
                    if (sseMode === undefined) {
                        if (totalBytes > MAX_SSE_BODY_BYTES) {
                            settleReject(new Error('Ответ шлюза превышает допустимый размер.'));
                            try { activeReq?.destroy(); } catch {}
                            return;
                        }
                        probeChunks.push(chunk);
                        probeText += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('latin1');
                        const trimmed = probeText.trimStart();
                        if (!trimmed && probeText.length <= 64) {
                            return;
                        }
                        if (trimmed.startsWith('data:') || trimmed.startsWith(':') || trimmed.startsWith('event:')) {
                            sseMode = true;
                            probeText = '';
                            for (const buffered of probeChunks.splice(0)) {
                                if (!feedSseChunk(buffered)) return;
                            }
                        } else if (trimmed.startsWith('{') || trimmed.startsWith('[') || probeText.length > 64) {
                            sseMode = false;
                            probeText = '';
                            for (const buffered of probeChunks.splice(0)) {
                                if (!appendPlainChunk(buffered)) return;
                            }
                        }
                        return;
                    }
                    appendPlainChunk(chunk);
                });

                res.on('error', () => settleReject(new NormaHubTransportError('interrupted', requestId, canRetryTransport())));
                res.on('aborted', () => settleReject(new NormaHubTransportError('interrupted', requestId, canRetryTransport())));
                res.on('end', () => {
                    if (settled) return;
                    if (sseMode === undefined) {
                        sseMode = false;
                        for (const buffered of probeChunks.splice(0)) {
                            if (!appendPlainChunk(buffered)) return;
                        }
                    }

                    if (sseMode && sseParser) {
                        try {
                            const state = sseParser.end(options?.onToken);
                            const finish = state.finishReason;
                            const diagnostics: CompletionDiagnostics = Object.freeze({
                                finishReason: finish === 'stop' || finish === 'length' ? finish : finish == null ? 'missing' : 'other',
                                maxTokens,
                                ...(state.usage?.promptTokens !== undefined ? { promptTokens: state.usage.promptTokens } : {}),
                                ...(state.usage?.completionTokens !== undefined ? { completionTokens: state.usage.completionTokens } : {}),
                                ...(state.usage?.reasoningTokens !== undefined ? { reasoningTokens: state.usage.reasoningTokens } : {})
                            });
                            try { options?.onDiagnostics?.(diagnostics); } catch { /* Diagnostics cannot break inference. */ }
                            if (finish === 'length') throw new CompletionTruncatedError(diagnostics);
                            settleResolve(state.content);
                        } catch (e: unknown) {
                            if (e instanceof CompletionTruncatedError) {
                                settleReject(e);
                            } else if (e instanceof SseMidStreamError) {
                                settleReject(new NormaHubHttpError(502, e.code, requestId, undefined, canRetryTransport()));
                            } else {
                                settleReject(e instanceof Error && e.message === 'Ответ шлюза превышает допустимый размер.' ? e : new Error('Ошибка парсинга ответа шлюза.'));
                            }
                        }
                        return;
                    }

                    data += decoder.end();
                    if (isSuccess) {
                        try {
                            const parsed = JSON.parse(data);
                            const isAnthropicPayload = Array.isArray(parsed.content);
                            const rawFinish = isAnthropicPayload ? parsed.stop_reason : parsed.choices?.[0]?.finish_reason;
                            const finish = rawFinish === 'end_turn' ? 'stop' : (rawFinish === 'max_tokens' ? 'length' : rawFinish);
                            const promptTokens = tokenCount(isAnthropicPayload ? parsed.usage?.input_tokens : parsed.usage?.prompt_tokens);
                            const completionTokens = tokenCount(isAnthropicPayload ? parsed.usage?.output_tokens : parsed.usage?.completion_tokens);
                            const reasoningTokens = tokenCount(parsed.usage?.completion_tokens_details?.reasoning_tokens);
                            const diagnostics: CompletionDiagnostics = Object.freeze({
                                finishReason: finish === 'stop' || finish === 'length' ? finish : finish == null ? 'missing' : 'other',
                                maxTokens,
                                ...(promptTokens !== undefined ? { promptTokens } : {}),
                                ...(completionTokens !== undefined ? { completionTokens } : {}),
                                ...(reasoningTokens !== undefined ? { reasoningTokens } : {})
                            });
                            try { options?.onDiagnostics?.(diagnostics); } catch { /* Diagnostics cannot break inference. */ }
                            if (finish === 'length') throw new CompletionTruncatedError(diagnostics);
                            const content = isAnthropicPayload
                                ? parsed.content
                                    .filter((b: { type?: string; text?: unknown }) => b?.type === 'text' && typeof b.text === 'string')
                                    .map((b: { text: string }) => b.text)
                                    .join('')
                                : (parsed.choices?.[0]?.message?.content || '');
                            if (typeof content !== 'string') throw new Error('Ожидался текстовый ответ модели');
                            if (options?.onToken && content.length > 0) {
                                try { options.onToken(content, content); } catch { /* Listener errors cannot abort completion. */ }
                            }
                            settleResolve(content);
                        } catch (e: unknown) {
                            settleReject(e instanceof CompletionTruncatedError ? e : new Error(e instanceof Error && e.message === 'Ожидался текстовый ответ модели' ? e.message : 'Ошибка парсинга ответа шлюза.'));
                        }
                    } else {
                        settleReject(new NormaHubHttpError(statusCode, safeErrorCode(data),
                            requestId, retryAfterMs(res.headers?.['retry-after'])));
                    }
                });
            };

            const attachReqHandlers = (req: http.ClientRequest) => {
                activeReq = req;
                const handleSocket = (socket: net.Socket | tls.TLSSocket) => {
                    if (settled || responseStarted || socketConnected) return;
                    socketAttached = true;
                    const tlsSocket = socket as tls.TLSSocket;
                    const isTls = url.protocol === 'https:' && (!proxyUrl || ('encrypted' in socket && Boolean(tlsSocket.encrypted)));
                    const alreadyConnected = isTls
                        ? (!socket.connecting && (typeof tlsSocket.getCipher !== 'function' || Boolean(tlsSocket.getCipher())))
                        : !socket.connecting;
                    if (alreadyConnected) {
                        socketConnected = true;
                        emitPhase('waiting');
                        return;
                    }
                    detachSocketListener();
                    const eventName: 'connect' | 'secureConnect' = isTls ? 'secureConnect' : 'connect';
                    const onConnected = () => {
                        socketConnected = true;
                        if (connectTimer) { clearTimeout(connectTimer); connectTimer = undefined; }
                        detachSocketListener();
                        emitPhase('waiting');
                    };
                    attachedSocket = socket;
                    socketConnectEvent = eventName;
                    onSocketConnected = onConnected;
                    socket.once(eventName, onConnected);
                    connectTimer = setTimeout(() => {
                        if (settled || responseStarted || socketConnected) return;
                        detachSocketListener();
                        settleReject(new NormaHubTransportError('connect_timeout', requestId, true, true));
                        try { req.destroy(); } catch (_) {}
                    }, connectTlsTimeoutMs);
                };
                if (req.socket) {
                    handleSocket(req.socket as net.Socket | tls.TLSSocket);
                }
                req.on('socket', handleSocket);
                req.on('error', (err: NodeJS.ErrnoException) => {
                    if (signal?.aborted) {
                        settleReject(new CompletionCancelledError());
                    } else {
                        const code = err.code ?? '';
                        const transient = ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code);
                        const preConnectCode = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code);
                        const preConnectSocket = socketAttached && !socketConnected;
                        const staleReusedSocket = Boolean((req as { reusedSocket?: boolean }).reusedSocket)
                            && (code === 'ECONNRESET' || code === 'EPIPE');
                        const safePreSend = transient && !responseStarted && (preConnectCode || preConnectSocket || staleReusedSocket);
                        const retryable = transient && (canRetryTransport() || safePreSend);
                        settleReject(new NormaHubTransportError('network', requestId, retryable, safePreSend));
                    }
                });
                req.on('timeout', () => {
                    if (firstChunkSeen && streaming) {
                        return;
                    }
                    settleReject(new NormaHubTransportError('timeout', requestId, canRetryTransport()));
                    try { req.destroy(); } catch (_) {}
                });
                req.write(payload);
                req.end();
            };

            releaseDispatch = dispatchCorporateRequest({
                url,
                method: 'POST',
                headers,
                timeoutMs,
                connectTlsTimeoutMs,
                ca,
                proxyUrl,
                signal,
                onRequest: attachReqHandlers,
                onResponse,
                onProxyError: err => {
                    if (signal?.aborted || err.message === 'Completion request cancelled') {
                        settleReject(new CompletionCancelledError());
                        return;
                    }
                    settleReject(new NormaHubTransportError('network', requestId, false));
                },
            });
            if (settled) releaseDispatch();
        });
    }
}
