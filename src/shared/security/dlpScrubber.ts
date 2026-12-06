export interface DlpScrubOptions {
    /** Scrub secrets (connection strings, API tokens, PEM keys, URL credentials). Default true. */
    readonly enabled?: boolean;
    /** Additionally scrub PII (INN, SNILS, emails, phones). Default false. */
    readonly redactPii?: boolean;
}

export interface DlpSummary {
    readonly totalRedactions: number;
    readonly categories: Readonly<Record<string, number>>;
}

const TOKEN_MARKER_RE = /^<REDACTED_[A-Z0-9_]+>$/;
const PARTIAL_TOKEN_TAIL_RE = /<(?:R(?:E(?:D(?:A(?:C(?:T(?:E(?:D(?:_[A-Z0-9_]*)?)?)?)?)?)?)?)?)?$/;

const PEM_PRIVATE_KEY_RE = new RegExp(
    '-----BE' + 'GIN (?:[A-Z0-9]+ )?PRI' + 'VATE KEY-----[\\s\\S]*?-----END (?:[A-Z0-9]+ )?PRI' + 'VATE KEY-----',
    'g'
);
const CONNECTION_PASSWORD_RE = /((?:Pwd|Password|Пароль)\s*=\s*)((?:""(?:""""|""(?![;"\s\r\n]|$)|[^"\r\n])*""|"(?:""|[^"\r\n])*"|'[^'\r\n]*'|[^\s;"'\r\n]+))/gi;
const URL_CREDENTIALS_RE = /((?:https?|postgres(?:ql)?|redis|rediss|amqps?|mongodb(?:\+srv)?|mysql|mssql|clickhouse|s?ftp|socks5):\/\/[^/\s:@]*:)([^/\s@]+)(@)/gi;
const BEARER_TOKEN_RE = /((?:Bearer|Basic)\s+|(?:X-API-Key|Api-Key)\s*:\s*)([A-Za-z0-9._~+/=-]{12,})/gi;
const BSL_HTTP_CONN_RE = /((?:Новый|New)\s+(?:HTTPСоединение|FTPСоединение|HTTPConnection|FTPConnection)\s*\(\s*(?:""(?:""""|[^"\r\n])*""|"(?:""|[^"\r\n])*"|[^,)\r\n]+)\s*,\s*[^,)\r\n]+\s*,\s*(?:""(?:""""|[^"\r\n])*""|"(?:""|[^"\r\n])*"|[^,)\r\n]+)\s*,\s*)(""(?:""""|""(?![,);\s\r\n]|$)|[^"\r\n])*""|"(?:""|[^"\r\n])*")(?=\s*[,)])/gi;
const KNOWN_SECRET_TOKEN_RE = new RegExp(
    '(?:nr' + '_hub_[A-Za-z0-9_-]{10,}'
    + '|ovsx' + 'at_[A-Za-z0-9]{12,}'
    + '|github_pat_[A-Za-z0-9_]{22,}'
    + '|sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{20,}'
    + '|AIza[0-9A-Za-z_-]{35}'
    + '|gh[pousr]_[A-Za-z0-9_]{20,}'
    + '|glpat-[A-Za-z0-9._=-]{16,}'
    + '|(?:AKIA|ASIA)[0-9A-Z]{16}'
    + '|(?<![\\w\\u0400-\\u04FF])eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}(?![\\w\\u0400-\\u04FF])'
    + '|(?<![\\w\\u0400-\\u04FF])\\d{8,10}:[A-Za-z0-9_-]{35}(?![\\w\\u0400-\\u04FF]))',
    'g'
);

const SNILS_RE = /(?<![\w\u0400-\u04FF])\d{3}-\d{3}-\d{3}[ -]\d{2}(?![\w\u0400-\u04FF])/g;
const INN_CONTEXT_RE = /((?:[А-Яа-яЁё0-9_]{0,32}(?:ИНН|инн|Инн)[А-Яа-яЁё0-9_]{0,32}|(?<![A-Za-z])(?:INN|Inn|inn)(?:_[A-Za-z0-9_]{1,32}|[A-Z][A-Za-z0-9_]{0,31})?|[A-Za-z0-9_]{1,32}_(?:INN|Inn|inn)(?:_[A-Za-z0-9_]{1,32})?)(?:""|["'»])?\s*(?:[:=#>,]\s*)?(?:""|["'«])?)(\d{10}|\d{12})(?!\d)/g;
const EMAIL_RE = /(?<![\w\u0400-\u04FF])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![\w\u0400-\u04FF])/g;
const PHONE_RU_RE = /(?<![\w\u0400-\u04FF])(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?![\w\u0400-\u04FF])/g;
const PAN_CANDIDATE_RE = /(?<![\w\u0400-\u04FF\d-])(?:\d[ -]?){13,18}\d(?![\w\u0400-\u04FF\d])/g;

function isValidLuhnPan(digits: string): boolean {
    if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) {
        return false;
    }
    let sum = 0;
    let dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = digits.charCodeAt(i) - 48;
        if (dbl) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
        dbl = !dbl;
    }
    return sum % 10 === 0;
}

function unwrapQuotedSecret(raw: string): { open: string; inner: string; close: string } {
    if (raw.startsWith('""') && raw.endsWith('""') && raw.length >= 4) {
        return { open: '""', inner: raw.slice(2, -2), close: '""' };
    }
    if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
        return { open: raw[0], inner: raw.slice(1, -1), close: raw[raw.length - 1] };
    }
    return { open: '', inner: raw, close: '' };
}

/**
 * Per-request reversible DLP session. Placeholders stay strictly in memory
 * on the client host so outbound prompts never contain raw secrets/PII,
 * while accepted LLM code blocks retain exact user literals after restoration.
 */
export class DlpScrubSession {
    private readonly enabled: boolean;
    private readonly redactPii: boolean;
    private readonly valueToToken = new Map<string, string>();
    private readonly tokenToValue = new Map<string, string>();
    private readonly categoryCounts: Record<string, number> = {};
    private total = 0;
    private activeSourceText = '';

    constructor(options: DlpScrubOptions = {}) {
        this.enabled = options.enabled !== false;
        this.redactPii = Boolean(options.redactPii);
    }

    private registerSecret(category: string, prefix: string, secretValue: string): string {
        if (!secretValue || TOKEN_MARKER_RE.test(secretValue)) {
            return secretValue;
        }
        const existing = this.valueToToken.get(secretValue);
        if (existing) {
            this.total += 1;
            this.categoryCounts[category] = (this.categoryCounts[category] || 0) + 1;
            return existing;
        }
        let index = this.tokenToValue.size + 1;
        let placeholder = `<REDACTED_${prefix}_${index}>`;
        while (
            this.tokenToValue.has(placeholder) ||
            (this.activeSourceText && this.activeSourceText.includes(placeholder))
        ) {
            index += 1;
            placeholder = `<REDACTED_${prefix}_${index}>`;
        }
        this.valueToToken.set(secretValue, placeholder);
        this.tokenToValue.set(placeholder, secretValue);
        this.total += 1;
        this.categoryCounts[category] = (this.categoryCounts[category] || 0) + 1;
        return placeholder;
    }

    public scrub(text: string): string {
        if (!this.enabled || typeof text !== 'string' || !text) {
            return text;
        }
        this.activeSourceText = text;
        let result = text;

        result = result.replace(PEM_PRIVATE_KEY_RE, match => this.registerSecret('pem_private_key', 'PEM_KEY', match));

        result = result.replace(CONNECTION_PASSWORD_RE, (_full, prefix: string, valuePart: string) => {
            const { open, inner, close } = unwrapQuotedSecret(valuePart);
            if (!inner || TOKEN_MARKER_RE.test(inner)) {
                return `${prefix}${valuePart}`;
            }
            const token = this.registerSecret('connection_password', 'SECRET', inner);
            return `${prefix}${open}${token}${close}`;
        });

        result = result.replace(BSL_HTTP_CONN_RE, (_full, prefix: string, valuePart: string) => {
            const { open, inner, close } = unwrapQuotedSecret(valuePart);
            if (!inner || TOKEN_MARKER_RE.test(inner)) {
                return `${prefix}${valuePart}`;
            }
            const token = this.registerSecret('connection_password', 'SECRET', inner);
            return `${prefix}${open}${token}${close}`;
        });

        result = result.replace(URL_CREDENTIALS_RE, (_full, prefix: string, secret: string, suffix: string) => {
            const token = this.registerSecret('url_credentials', 'SECRET', secret);
            return `${prefix}${token}${suffix}`;
        });

        result = result.replace(BEARER_TOKEN_RE, (_full, prefix: string, tokenVal: string) => {
            if (TOKEN_MARKER_RE.test(tokenVal)) return `${prefix}${tokenVal}`;
            const token = this.registerSecret('bearer_token', 'TOKEN', tokenVal);
            return `${prefix}${token}`;
        });

        result = result.replace(KNOWN_SECRET_TOKEN_RE, match => this.registerSecret('api_token', 'TOKEN', match));

        if (this.redactPii) {
            result = result.replace(SNILS_RE, match => this.registerSecret('pii_snils', 'PII_SNILS', match));
            result = result.replace(INN_CONTEXT_RE, (_full, prefix: string, digits: string) => {
                const token = this.registerSecret('pii_inn', 'PII_INN', digits);
                return `${prefix}${token}`;
            });
            result = result.replace(EMAIL_RE, match => this.registerSecret('pii_email', 'PII_EMAIL', match));
            result = result.replace(PHONE_RU_RE, match => this.registerSecret('pii_phone', 'PII_PHONE', match));
            result = result.replace(PAN_CANDIDATE_RE, match => {
                const digits = match.replace(/\D/g, '');
                if (!isValidLuhnPan(digits)) return match;
                return this.registerSecret('pii_card', 'PII_CARD', match);
            });
        }

        this.activeSourceText = '';
        return result;
    }

    public restore(text: string): string {
        if (!text || this.tokenToValue.size === 0) {
            return text;
        }
        return text.replace(/<REDACTED_[A-Z0-9_]+>/g, marker => this.tokenToValue.get(marker) ?? marker);
    }

    public createStreamRestorer(onToken: (delta: string, accumulated: string) => void): {
        onToken: (delta: string, accumulated: string) => void;
        flush: (finalAccumulated: string) => string;
    } {
        if (this.tokenToValue.size === 0) {
            return {
                onToken,
                flush: (finalAccumulated: string) => finalAccumulated,
            };
        }
        let emitted = '';
        return {
            onToken: (_delta: string, accumulated: string) => {
                const partialMatch = accumulated.match(PARTIAL_TOKEN_TAIL_RE);
                const safeRaw = partialMatch && partialMatch.index !== undefined
                    ? accumulated.slice(0, partialMatch.index)
                    : accumulated;
                const restored = this.restore(safeRaw);
                if (restored.length <= emitted.length) {
                    return;
                }
                const delta = restored.slice(emitted.length);
                emitted = restored;
                if (delta) {
                    onToken(delta, restored);
                }
            },
            flush: (finalAccumulated: string) => {
                const restored = this.restore(finalAccumulated);
                if (restored.length > emitted.length) {
                    const tail = restored.slice(emitted.length);
                    emitted = restored;
                    onToken(tail, restored);
                }
                return restored;
            },
        };
    }

    public summary(): DlpSummary {
        return {
            totalRedactions: this.total,
            categories: { ...this.categoryCounts },
        };
    }
}

export function scrubOutboundText(text: string, options?: DlpScrubOptions): {
    text: string;
    summary: DlpSummary;
    restore: (output: string) => string;
} {
    const session = new DlpScrubSession(options);
    const scrubbed = session.scrub(text);
    return {
        text: scrubbed,
        summary: session.summary(),
        restore: (output: string) => session.restore(output),
    };
}
