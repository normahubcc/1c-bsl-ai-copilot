import * as crypto from 'crypto';

export interface ParsedAuthCallback {
    apiKey: string;
    state?: string;
}

const VALID_AUTH_PATHS = new Set(['/auth', '/auth/callback']);
const VALID_API_KEY_RE = /^nr_hub_[A-Za-z0-9._-]{8,240}$/;
const SAFE_STATE_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const AUTH_SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_AUTH_SESSIONS = 8;
const pendingAuthSessions = new Map<string, number>();

function pruneAuthSessions(now: number): void {
    for (const [token, expiresAt] of pendingAuthSessions) {
        if (expiresAt <= now) {
            pendingAuthSessions.delete(token);
        }
    }
}

export function beginNormahubAuthSession(now: number = Date.now()): string {
    pruneAuthSessions(now);
    while (pendingAuthSessions.size >= MAX_PENDING_AUTH_SESSIONS) {
        const oldest = pendingAuthSessions.keys().next().value;
        if (!oldest) break;
        pendingAuthSessions.delete(oldest);
    }
    const state = crypto.randomBytes(16).toString('hex');
    pendingAuthSessions.set(state, now + AUTH_SESSION_TTL_MS);
    return state;
}

export function consumeNormahubAuthSession(state: string | undefined, now: number = Date.now()): boolean {
    pruneAuthSessions(now);
    if (!state) return false;
    const expiresAt = pendingAuthSessions.get(state);
    if (expiresAt === undefined || expiresAt <= now) {
        pendingAuthSessions.delete(state);
        return false;
    }
    pendingAuthSessions.delete(state);
    return true;
}

export function clearNormahubAuthSessions(): void {
    pendingAuthSessions.clear();
}

export function maskNormahubApiKey(apiKey: string): string {
    const trimmed = String(apiKey || '').trim();
    if (trimmed.length < 16) return '***';
    return `${trimmed.slice(0, 10)}…${trimmed.slice(-4)}`;
}

function normalizePath(rawPath: string): string {
    const trimmed = String(rawPath || '').trim().toLowerCase();
    if (!trimmed) return '';
    const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return withLeadingSlash.length > 1 && withLeadingSlash.endsWith('/')
        ? withLeadingSlash.slice(0, -1)
        : withLeadingSlash;
}

function readParams(raw?: string): URLSearchParams {
    const cleaned = String(raw || '').trim().replace(/^[?#]/, '');
    return new URLSearchParams(cleaned);
}

/**
 * Pure parser for future `vscode://<publisher>.<extension>/auth` callback URIs.
 * Accepts only `/auth` or `/auth/callback` with a strictly shaped `nr_hub_...` key.
 */
export function parseNormahubAuthUri(input: {
    path: string;
    query?: string;
    fragment?: string;
}): ParsedAuthCallback | null {
    if (!input || typeof input.path !== 'string') return null;
    if (!VALID_AUTH_PATHS.has(normalizePath(input.path))) return null;

    const queryParams = readParams(input.query);
    const fragmentParams = readParams(input.fragment);
    const rawKey = (
        queryParams.get('api_key')
        ?? queryParams.get('key')
        ?? queryParams.get('token')
        ?? fragmentParams.get('api_key')
        ?? fragmentParams.get('key')
        ?? fragmentParams.get('token')
        ?? ''
    ).trim();

    if (!VALID_API_KEY_RE.test(rawKey)) return null;

    const rawState = (queryParams.get('state') ?? fragmentParams.get('state') ?? '').trim();
    if (rawState && !SAFE_STATE_RE.test(rawState)) return null;

    return rawState ? { apiKey: rawKey, state: rawState } : { apiKey: rawKey };
}
