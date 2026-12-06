import * as crypto from 'node:crypto';
import * as dns from 'node:dns';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { URL } from 'node:url';

export interface ConfigInspectable<T = unknown> {
    get?: <V = T>(key: string, defaultValue?: V) => V;
    inspect?: <V = T>(key: string) => {
        defaultValue?: V;
        globalValue?: V;
        workspaceValue?: V;
        workspaceFolderValue?: V;
        globalLocalValue?: V;
        globalRemoteValue?: V;
    } | undefined;
}

/**
 * Reads security/network configuration ignoring `.vscode/settings.json` workspace overrides
 * when VS Code's `inspect()` API is available (falls back cleanly for minimal test mocks).
 */
export function readProtectedSetting<T>(
    cfg: ConfigInspectable | undefined,
    key: string,
    fallback: T
): T {
    if (cfg && typeof cfg.inspect === 'function') {
        const info = cfg.inspect<T>(key);
        if (info && typeof info === 'object') {
            if (info.globalLocalValue !== undefined) return info.globalLocalValue;
            if (info.globalRemoteValue !== undefined) return info.globalRemoteValue;
            if (info.globalValue !== undefined) return info.globalValue;
            if (info.defaultValue !== undefined) return info.defaultValue;
            return fallback;
        }
    }
    if (cfg && typeof cfg.get === 'function') {
        const value = cfg.get<T>(key, fallback);
        return value !== undefined ? value : fallback;
    }
    return fallback;
}

/**
 * Prevents leaking NormaHub cloud API keys (`nr_hub_*`) to non-NormaHub external domains
 * or unencrypted LAN HTTP endpoints (loopback mock servers remain allowed).
 */
export function shouldAttachApiKey(apiKey: string, targetUrl: URL, isLoopback: boolean): boolean {
    if (!apiKey) return false;
    if (apiKey.startsWith('nr_hub_') && !isLoopback) {
        return targetUrl.origin.toLowerCase() === 'https://api.normahub.cc';
    }
    return true;
}

export interface EndpointPolicyOptions {
    readonly allowInsecurePrivateHttp?: boolean;
    readonly airGappedOnly?: boolean;
    readonly allowedEndpoints?: readonly string[];
}

export interface ValidatedEndpoint {
    readonly url: string;
    readonly isLoopback: boolean;
    readonly isTrustedPrivateHttp: boolean;
}

const caCache = new Map<string, { mtimeMs: number; size: number; bundle: string[] }>();
const keepAliveAgentPool = new Map<string, http.Agent | https.Agent>();

function buildCaHash(ca?: string[]): string {
    if (!ca || ca.length === 0) return 'default';
    return crypto.createHash('sha256').update(ca.join('\n')).digest('hex').slice(0, 16);
}

/** Return a pooled HTTP/HTTPS Keep-Alive agent keyed by protocol and optional CA bundle. */
export function getKeepAliveAgent(protocol: 'http:' | 'https:', ca?: string[]): http.Agent | https.Agent {
    const isHttps = protocol === 'https:';
    const key = `${protocol}|${isHttps ? buildCaHash(ca) : 'default'}`;
    const existing = keepAliveAgentPool.get(key);
    if (existing) return existing;

    const commonOpts: http.AgentOptions = {
        keepAlive: true,
        keepAliveMsecs: 15_000,
        maxSockets: 6,
        maxFreeSockets: 2,
    };
    const agent = isHttps
        ? new https.Agent({ ...commonOpts, ...(ca && ca.length > 0 ? { ca } : {}) })
        : new http.Agent(commonOpts);
    keepAliveAgentPool.set(key, agent);
    return agent;
}

/** Destroy all pooled HTTP/HTTPS Keep-Alive agents (called on extension deactivation). */
export function destroyKeepAliveAgents(): void {
    for (const agent of keepAliveAgentPool.values()) {
        try { agent.destroy(); } catch {}
    }
    keepAliveAgentPool.clear();
}

/** Return number of cached Keep-Alive agents (diagnostics & tests). */
export function getKeepAliveAgentCount(): number {
    return keepAliveAgentPool.size;
}

function isIpv4Quad(host: string): number[] | null {
    const parts = host.split('.');
    if (parts.length !== 4) return null;
    const nums: number[] = [];
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const n = Number(part);
        if (!Number.isInteger(n) || n < 0 || n > 255) return null;
        nums.push(n);
    }
    return nums;
}

function normalizeBareHost(raw: string): string {
    return raw.trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
}

export function isBlockedMetadataHost(bareHost: string): boolean {
    const host = normalizeBareHost(bareHost);
    if (!host) return false;
    if (
        host === '169.254.169.254'
        || host === '0.0.0.0'
        || host === '100.100.100.200'
        || host === 'metadata.google.internal'
        || host === 'fd00:ec2::254'
        || host.startsWith('169.254.')
        || host.startsWith('fe80:')
        || host.startsWith('fe9')
        || host.startsWith('fea')
        || host.startsWith('feb')
        || host.startsWith('::ffff:169.254.')
        || host.startsWith('::ffff:a9fe:')
        || host.startsWith('::ffff:0:a9fe:')
        || host.startsWith('::169.254.')
        || host === '::a9fe:a9fe'
        || host.startsWith('64:ff9b::a9fe:')
    ) {
        return true;
    }
    if (/^\d+$/.test(host)) {
        const numeric = Number(host);
        if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 0xffffffff) {
            const firstOctet = (numeric >>> 24) & 0xff;
            const secondOctet = (numeric >>> 16) & 0xff;
            if (firstOctet === 169 && secondOctet === 254) return true;
            if (firstOctet === 0) return true;
        }
    }
    return false;
}

export function isLoopbackHost(bareHost: string): boolean {
    const h = normalizeBareHost(bareHost);
    if (h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') {
        return true;
    }
    const ipv4 = isIpv4Quad(h);
    if (ipv4 && ipv4[0] === 127) {
        return true;
    }
    return h.startsWith('::ffff:127.') || h.startsWith('::ffff:7f');
}

export function isPrivateOrInternalHost(bareHost: string): boolean {
    const host = normalizeBareHost(bareHost);
    if (!host || isBlockedMetadataHost(host) || isLoopbackHost(host)) {
        return false;
    }
    const ipv4 = isIpv4Quad(host);
    if (ipv4) {
        const [a, b] = ipv4;
        if (a === 10) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        return false;
    }
    // IPv6 ULA fc00::/7
    if (host.includes(':') && (host.startsWith('fc') || host.startsWith('fd'))) {
        return true;
    }
    return (
        host.endsWith('.local')
        || host.endsWith('.internal')
        || host.endsWith('.corp')
        || host.endsWith('.lan')
        || host.endsWith('.intranet')
        || (!host.includes('.') && /^[a-z0-9-]+$/i.test(host))
    );
}

function endpointMatchesRule(parsed: URL, rawRule: string): boolean {
    const rule = rawRule.trim().toLowerCase().replace(/\/+$/, '');
    if (!rule) return false;
    const host = parsed.hostname.toLowerCase();
    const hostPort = parsed.host.toLowerCase();
    const full = parsed.href.toLowerCase().replace(/\/+$/, '');
    if (rule.startsWith('https://') || rule.startsWith('http://')) {
        return full === rule || full.startsWith(`${rule}/`) || parsed.origin.toLowerCase() === rule;
    }
    if (rule.startsWith('*.')) {
        const suffix = rule.slice(1);
        return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === rule || hostPort === rule;
}

export function validateEndpointUrl(rawUrl: string, policy: EndpointPolicyOptions = {}): ValidatedEndpoint {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        throw new Error('Некорректный baseUrl: адрес не задан.');
    }
    const cleaned = rawUrl.trim().replace(/\/+$/, '');
    let parsed: URL;
    try {
        parsed = new URL(cleaned);
    } catch {
        throw new Error('Некорректный baseUrl: ожидается корректный URL (https://... или локальный loopback http://...).');
    }
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'https:' && protocol !== 'http:') {
        throw new Error('Поддерживаются только схемы https:// и локальный loopback http:// (схемы file:// и др. запрещены).');
    }
    const rawHost = parsed.hostname.toLowerCase();
    if (!rawHost) {
        throw new Error('Некорректный baseUrl: отсутствует хост.');
    }
    const bareHost = normalizeBareHost(rawHost);
    if (isBlockedMetadataHost(bareHost)) {
        throw new Error('Обращение к link-local / metadata IP (169.254.169.254) запрещено.');
    }
    const loopback = isLoopbackHost(bareHost);
    const privateHost = isPrivateOrInternalHost(bareHost);
    const allowPrivateHttp = Boolean(policy.allowInsecurePrivateHttp);
    if (protocol === 'http:' && !loopback && !(allowPrivateHttp && privateHost)) {
        throw new Error('HTTP допускается только для локального loopback (127.0.0.1, localhost, [::1]) или доверенной LAN при включённой настройке. Для удалённых серверов используйте HTTPS.');
    }
    const allowedRules = (policy.allowedEndpoints || []).filter(r => typeof r === 'string' && r.trim().length > 0);
    if (allowedRules.length > 0 && !allowedRules.some(rule => endpointMatchesRule(parsed, rule))) {
        throw new Error('Адрес AI-шлюза заблокирован корпоративным списком allowedEndpoints.');
    }
    if (policy.airGappedOnly) {
        const explicitlyAllowed = allowedRules.length > 0 && allowedRules.some(rule => endpointMatchesRule(parsed, rule));
        if (!loopback && !privateHost && !explicitlyAllowed) {
            throw new Error('Включён корпоративный режим airGappedOnly: внешние облачные шлюзы запрещены.');
        }
    }
    return {
        url: cleaned,
        isLoopback: loopback,
        isTrustedPrivateHttp: protocol === 'http:' && privateHost && allowPrivateHttp,
    };
}

export function createSafeDnsLookup(originalBareHost: string): http.RequestOptions['lookup'] | undefined {
    if (isLoopbackHost(originalBareHost) || net.isIP(originalBareHost) !== 0) {
        return undefined;
    }
    return ((hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => {
        dns.lookup(hostname, options, (err, address, family) => {
            if (err) {
                callback(err, address as string, family);
                return;
            }
            const addrs = Array.isArray(address) ? address.map(a => a.address) : [String(address)];
            for (const resolvedIp of addrs) {
                if (isBlockedMetadataHost(resolvedIp) || isLoopbackHost(resolvedIp)) {
                    const blockedErr: NodeJS.ErrnoException = new Error('DNS-разрешение указывает на заблокированный metadata/loopback IP.');
                    blockedErr.code = 'EACCES';
                    callback(blockedErr, address as string, family);
                    return;
                }
            }
            callback(null, address as string, family);
        });
    }) as http.RequestOptions['lookup'];
}

export function loadCustomCaBundle(configuredCaPath?: string): string[] | undefined {
    const candidate = (configuredCaPath || process.env.NODE_EXTRA_CA_CERTS || '').trim();
    if (!candidate) {
        return undefined;
    }
    const resolved = candidate;
    let stats: fs.Stats;
    try {
        stats = fs.statSync(resolved);
    } catch {
        if (configuredCaPath && configuredCaPath.trim()) {
            throw new Error('Не удалось прочитать файл корпоративного сертификата caCertPath.');
        }
        return undefined;
    }
    if (!stats.isFile() || stats.size > 4 * 1024 * 1024) {
        if (configuredCaPath && configuredCaPath.trim()) {
            throw new Error('Некорректный файл корпоративного сертификата caCertPath.');
        }
        return undefined;
    }
    const cached = caCache.get(resolved);
    if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
        return cached.bundle;
    }
    const customPem = fs.readFileSync(resolved, 'utf8');
    const bundle = [...tls.rootCertificates, customPem];
    caCache.set(resolved, { mtimeMs: stats.mtimeMs, size: stats.size, bundle });
    return bundle;
}

function hostMatchesNoProxy(hostname: string, noProxyRaw: string): boolean {
    if (!noProxyRaw.trim()) return false;
    const h = hostname.toLowerCase();
    for (const token of noProxyRaw.split(',')) {
        const entry = token.trim().toLowerCase().replace(/:\d+$/, '');
        if (!entry) continue;
        if (entry === '*') return true;
        const normalized = entry.startsWith('.') ? entry.slice(1) : entry;
        if (h === normalized || h.endsWith(`.${normalized}`)) return true;
    }
    return false;
}

export function resolveProxyForTarget(
    targetUrl: URL,
    configuredProxy?: string,
    vscodeHttpProxy?: string,
    airGappedOnly = false
): URL | undefined {
    const bareHost = normalizeBareHost(targetUrl.hostname);
    if (isLoopbackHost(bareHost)) {
        return undefined;
    }
    const noProxy = process.env.NO_PROXY || process.env.no_proxy || '';
    if (hostMatchesNoProxy(bareHost, noProxy)) {
        return undefined;
    }
    const bypassEnvProxy = airGappedOnly && isPrivateOrInternalHost(bareHost) && !configuredProxy;
    const envProxy = bypassEnvProxy
        ? ''
        : (targetUrl.protocol === 'https:'
            ? (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.ALL_PROXY || process.env.all_proxy || '')
            : (process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy || ''));
    const rawProxy = (configuredProxy || vscodeHttpProxy || envProxy || '').trim();
    if (!rawProxy) {
        return undefined;
    }
    let parsed: URL;
    try {
        parsed = new URL(rawProxy);
    } catch {
        throw new Error('Некорректный адрес корпоративного прокси-сервера.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Поддерживаются только http:// и https:// прокси.');
    }
    const proxyHost = normalizeBareHost(parsed.hostname);
    if (!proxyHost || isBlockedMetadataHost(proxyHost)) {
        throw new Error('Адрес корпоративного прокси указывает на запрещённый metadata IP.');
    }
    return parsed;
}

export function proxyAuthorizationHeader(proxyUrl: URL): string | undefined {
    if (!proxyUrl.username && !proxyUrl.password) {
        return undefined;
    }
    const creds = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
    return `Basic ${Buffer.from(creds, 'utf8').toString('base64')}`;
}

export async function openHttpsTunnelViaProxy(
    proxyUrl: URL,
    targetUrl: URL,
    timeoutMs: number,
    ca?: string[],
    signal?: AbortSignal
): Promise<{ agent: https.Agent; destroy: () => void }> {
    const targetPort = Number(targetUrl.port || '443');
    const proxyPort = Number(proxyUrl.port || (proxyUrl.protocol === 'https:' ? '443' : '80'));
    const authority = `${targetUrl.hostname}:${targetPort}`;
    const headers: Record<string, string> = { Host: authority };
    const auth = proxyAuthorizationHeader(proxyUrl);
    if (auth) {
        headers['Proxy-Authorization'] = auth;
    }

    const proxyTransport = proxyUrl.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
        let settled = false;
        let tlsSocket: tls.TLSSocket | undefined;

        const finishErr = (err: Error) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            try { tlsSocket?.destroy(); } catch {}
            reject(err);
        };
        const onAbort = () => finishErr(new Error('Completion request cancelled'));
        if (signal?.aborted) {
            onAbort();
            return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });

        const connectReq = proxyTransport.request({
            host: proxyUrl.hostname.replace(/^\[|\]$/g, ''),
            port: proxyPort,
            method: 'CONNECT',
            path: authority,
            headers,
            timeout: timeoutMs,
            ...(proxyUrl.protocol === 'https:' && ca ? { ca } : {}),
        });

        connectReq.on('connect', (res, socket, head) => {
            if (settled) {
                try { socket.destroy(); } catch {}
                return;
            }
            connectReq.setTimeout(0);
            socket.setTimeout(0);
            if ((res.statusCode ?? 0) !== 200) {
                try { socket.destroy(); } catch {}
                finishErr(new Error(`Корпоративный прокси отклонил CONNECT (${res.statusCode ?? 0}).`));
                return;
            }
            if (head && head.length > 0) {
                socket.unshift(head);
            }
            const bareServerName = targetUrl.hostname.replace(/^\[|\]$/g, '');
            tlsSocket = tls.connect({
                socket,
                ...(net.isIP(bareServerName) === 0 ? { servername: bareServerName } : {}),
                ...(ca ? { ca } : {}),
            });
            const agent = new https.Agent({ keepAlive: false });
            (agent as unknown as { createConnection: () => tls.TLSSocket }).createConnection = () => tlsSocket!;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            resolve({
                agent,
                destroy: () => {
                    try { agent.destroy(); } catch {}
                    try { tlsSocket?.destroy(); } catch {}
                },
            });
        });

        connectReq.on('error', () => finishErr(new Error('Ошибка соединения через корпоративный прокси.')));
        connectReq.on('timeout', () => {
            if (settled) return;
            try { connectReq.destroy(); } catch {}
            finishErr(new Error('Таймаут соединения через корпоративный прокси.'));
        });
        connectReq.end();
    });
}

export interface CorporateRequestDispatchOptions {
    url: URL;
    method: 'GET' | 'POST';
    headers: Record<string, string | number>;
    timeoutMs: number;
    connectTlsTimeoutMs?: number;
    ca?: string[];
    proxyUrl?: URL;
    signal?: AbortSignal;
    onRequest: (req: http.ClientRequest) => void;
    onResponse: (res: http.IncomingMessage, req: http.ClientRequest) => void;
    onProxyError: (err: Error) => void;
}

/** Dispatch HTTP/HTTPS request directly, via HTTP proxy, or through a CONNECT TLS tunnel. */
export function dispatchCorporateRequest(opts: CorporateRequestDispatchOptions): () => void {
    const { url, method, headers, timeoutMs, connectTlsTimeoutMs, ca, proxyUrl, signal, onRequest, onResponse, onProxyError } = opts;
    let released = false;
    let tunnelDestroy: (() => void) | undefined;

    const invokeTransport = (
        transport: typeof http | typeof https,
        arg1: URL | https.RequestOptions,
        arg2?: https.RequestOptions
    ): http.ClientRequest => {
        if (arg2 !== undefined) {
            const targetUrl = arg1 as URL;
            if (method === 'GET') {
                const req: http.ClientRequest = transport.get(targetUrl, arg2, res => onResponse(res, req));
                return req;
            }
            const req: http.ClientRequest = transport.request(targetUrl, arg2, res => onResponse(res, req));
            return req;
        }
        const rawOpts = arg1 as https.RequestOptions;
        if (method === 'GET') {
            const req: http.ClientRequest = transport.get(rawOpts, res => onResponse(res, req));
            return req;
        }
        const req: http.ClientRequest = transport.request(rawOpts, res => onResponse(res, req));
        return req;
    };

    if (!proxyUrl) {
        const isHttps = url.protocol === 'https:';
        const transport = isHttps ? https : http;
        const safeLookup = createSafeDnsLookup(normalizeBareHost(url.hostname));
        const agent = getKeepAliveAgent(isHttps ? 'https:' : 'http:', isHttps ? ca : undefined);
        onRequest(invokeTransport(transport, url, {
            ...(method === 'POST' ? { method: 'POST' } : {}),
            headers,
            timeout: timeoutMs,
            agent,
            ...(safeLookup ? { lookup: safeLookup } : {}),
            ...(isHttps && ca ? { ca } : {}),
        }));
    } else if (url.protocol === 'http:') {
        const proxyTransport = proxyUrl.protocol === 'https:' ? https : http;
        const proxyAuth = proxyAuthorizationHeader(proxyUrl);
        onRequest(invokeTransport(proxyTransport, {
            host: proxyUrl.hostname.replace(/^\[|\]$/g, ''),
            port: Number(proxyUrl.port || (proxyUrl.protocol === 'https:' ? '443' : '80')),
            ...(method === 'POST' ? { method: 'POST' } : {}),
            path: url.href,
            headers: { ...headers, Host: url.host, ...(proxyAuth ? { 'Proxy-Authorization': proxyAuth } : {}) },
            timeout: timeoutMs,
            ...(proxyUrl.protocol === 'https:' && ca ? { ca } : {}),
        }));
    } else {
        openHttpsTunnelViaProxy(proxyUrl, url, Math.min(timeoutMs, connectTlsTimeoutMs ?? timeoutMs), ca, signal)
            .then(({ agent, destroy }) => {
                if (released) {
                    destroy();
                    return;
                }
                tunnelDestroy = destroy;
                onRequest(invokeTransport(https, url, {
                    ...(method === 'POST' ? { method: 'POST' } : {}),
                    headers,
                    timeout: timeoutMs,
                    agent,
                    ...(ca ? { ca } : {}),
                }));
            })
            .catch(err => onProxyError(err instanceof Error ? err : new Error(String(err))));
    }

    return () => {
        released = true;
        try { tunnelDestroy?.(); } catch {}
    };
}
