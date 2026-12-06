/** Content-free gateway errors shared by transport and presentation adapters. */
export function safeGatewayCode(value: unknown): string | undefined {
    return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value) && !/(?:nr_hub_|ovsxat_)/i.test(value) ? value : undefined;
}

export function safeGatewayRequestId(value: unknown): string | undefined {
    const text = Array.isArray(value) ? value[0] : value;
    return typeof text === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(text) && !/(?:nr_hub_|ovsxat_|sk-|AIza)/i.test(text) ? text : undefined;
}

export class NormaHubHttpError extends Error {
    readonly code?: string;
    readonly requestId?: string;
    attempts = 1;
    constructor(readonly status: number, code?: string, requestId?: string, readonly retryAfterMs?: number, readonly retryable = true) {
        super(`Ошибка шлюза Norma (HTTP ${status})`);
        this.name = 'NormaHubHttpError';
        this.code = safeGatewayCode(code);
        this.requestId = safeGatewayRequestId(requestId);
    }
}

export type TransportFailure = 'timeout' | 'connect_timeout' | 'network' | 'interrupted';

function transportFailureMessage(kind: TransportFailure): string {
    if (kind === 'connect_timeout') return 'Таймаут подключения к шлюзу Norma (TCP/TLS). Проверьте сеть, VPN или прокси.';
    if (kind === 'timeout') return 'Таймаут запроса к шлюзу Norma';
    if (kind === 'interrupted') return 'Ответ шлюза прерван.';
    return 'Не удалось связаться со шлюзом Norma.';
}

export class NormaHubTransportError extends Error {
    readonly requestId?: string;
    attempts = 1;
    constructor(
        readonly kind: TransportFailure,
        requestId?: string,
        readonly retryable = true,
        readonly safePreSend = false
    ) {
        super(transportFailureMessage(kind));
        this.name = 'NormaHubTransportError';
        this.requestId = safeGatewayRequestId(requestId);
    }
}

/** A client cannot establish whether an upstream accepted/billed a timed-out request unless failure was pre-send. */
export function isRetryableGatewayFailure(error: unknown, retryUncertain = false): boolean {
    if (error instanceof NormaHubTransportError) return error.retryable && (retryUncertain || error.safePreSend);
    if (!(error instanceof NormaHubHttpError)) return false;
    if (!error.retryable) return false;
    if (error.status === 501 || error.status === 505) return false;
    if (error.status === 429) return error.code === 'rate_limit_exceeded';
    if (error.status === 408) return retryUncertain;
    if (error.status < 500 || error.status > 599) return false;
    return !new Set(['streaming_not_enabled', 'provider_not_configured', 'budget_exceeded', 'insufficient_balance',
        'invalid_api_key', 'model_not_allowed', 'model_unavailable', 'scope_not_allowed', 'invalid_request']).has(error.code ?? '');
}

/** Preserve application validation messages, while never displaying raw network/provider content. */
export function gatewayErrorMessage(error: unknown): string {
    if (!(error instanceof NormaHubHttpError) && !(error instanceof NormaHubTransportError)) {
        return error instanceof Error ? error.message : 'Не удалось выполнить AI-задачу.';
    }
    let advice: string;
    if (error instanceof NormaHubTransportError) {
        advice = error.safePreSend
            ? 'Соединение не было установлено — запрос не отправлялся на сервер.'
            : 'Проверьте подключение. Исход первой попытки и её тарификация могут быть неизвестны.';
    }
    else if (error.status === 401 || error.status === 403) advice = 'Проверьте API-ключ и доступ к выбранной модели в кабинете Norma.';
    else if (error.status === 402 || error.code === 'insufficient_balance') advice = 'Пополните баланс в кабинете Norma.';
    else if (error.code === 'budget_exceeded') advice = 'Проверьте лимит расходов ключа в кабинете Norma.';
    else if (error.status === 429) advice = 'Дождитесь снятия ограничения частоты запросов и повторите действие.';
    else advice = 'Шлюз временно недоступен. Повторите действие позже или передайте диагностику поддержке.';
    return [error.message, advice, `Попыток: ${error.attempts}.`,
        error instanceof NormaHubHttpError && error.code ? `Код шлюза: ${error.code}` : '',
        error.requestId ? `Request ID: ${error.requestId}` : ''].filter(Boolean).join('\n');
}
