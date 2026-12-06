import * as crypto from 'node:crypto';
import { execFileSync, spawn, ChildProcess } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { NormaHubClient } from '../../../normahubClient';
import { AutoModelRouter } from '../../../shared/api/autoModelRouter';
import { readProtectedSetting } from '../../../shared/api/corporateNetwork';
import { DEFAULT_AUTOCOMPLETE_MODEL, isAutoModel, normalizeTaskTimeoutMs, resolvePurposeModel } from '../../../shared/config/models';
import { detectProviderPreset } from '../../../shared/config/providers';
import { DlpScrubSession } from '../../../shared/security/dlpScrubber';
import { checkSidecarHealth, SidecarStatus } from './sidecarHealth';

const SIDECAR_TOKEN_SECRET_KEY = 'normahub1c.sidecarToken';
const SIDECAR_CHANNEL_NAME = '1C Copilot Sidecar';
const SIDECAR_HOST = '127.0.0.1';
const SIDECAR_PORT = '18833';
const READY_POLL_MS = 150;
const READY_TIMEOUT_MS = 7000;
const STOP_GRACE_MS = 2000;

export interface PythonBinary {
    readonly command: string;
    readonly prefixArgs: readonly string[];
    readonly version: string;
}

export interface SidecarStartResult {
    readonly ok: boolean;
    readonly alreadyRunning?: boolean;
    readonly managed?: boolean;
    readonly pid?: number;
    readonly error?: string;
}

export interface SidecarLauncherDeps {
    readonly findPython: () => PythonBinary | undefined;
    readonly spawnProcess: typeof spawn;
    readonly checkHealth: (token?: string) => Promise<SidecarStatus>;
    readonly getOutputChannel: () => vscode.OutputChannel | undefined;
    readonly sleep: (ms: number) => Promise<void>;
    readonly readyTimeoutMs: number;
    readonly pollIntervalMs: number;
}

/** Parse `Python X.Y.Z` stdout/stderr version output. */
export function parsePythonVersion(output: string): { major: number; minor: number; patch: number } | undefined {
    const match = String(output || '').match(/Python\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
    if (!match) return undefined;
    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3] || 0),
    };
}

function defaultPythonProbe(cmd: string, args: string[]): string | undefined {
    try {
        return execFileSync(cmd, args, {
            encoding: 'utf8',
            timeout: 3000,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        }).trim();
    } catch {
        return undefined;
    }
}

/** Find a Python >= 3.10 interpreter across Windows, macOS and Linux. */
export function findPythonExecutable(
    platform: NodeJS.Platform = process.platform,
    probe: (cmd: string, args: string[]) => string | undefined = defaultPythonProbe,
    preferredCmd: string | undefined = process.env.NORMAHUB_PYTHON
): PythonBinary | undefined {
    const candidates: Array<{ command: string; prefixArgs: string[] }> = [];
    if (preferredCmd && preferredCmd.trim()) {
        candidates.push({ command: preferredCmd.trim(), prefixArgs: [] });
    }
    if (platform === 'win32') {
        candidates.push(
            { command: 'python', prefixArgs: [] },
            { command: 'py', prefixArgs: ['-3'] },
            { command: 'python3', prefixArgs: [] }
        );
    } else {
        candidates.push(
            { command: 'python3', prefixArgs: [] },
            { command: 'python', prefixArgs: [] }
        );
    }
    for (const candidate of candidates) {
        const out = probe(candidate.command, [...candidate.prefixArgs, '--version']);
        const parsed = out ? parsePythonVersion(out) : undefined;
        if (parsed && (parsed.major > 3 || (parsed.major === 3 && parsed.minor >= 10))) {
            return {
                command: candidate.command,
                prefixArgs: candidate.prefixArgs,
                version: `${parsed.major}.${parsed.minor}.${parsed.patch}`,
            };
        }
    }
    return undefined;
}

/** Scrub raw API keys, bearer tokens and connection passwords before writing Sidecar output to OutputChannel. */
export function scrubSidecarLogLine(line: string, extraSecrets: readonly string[] = []): string {
    let clean = String(line || '').replace(/\r+$/, '');
    for (const secret of extraSecrets) {
        if (typeof secret === 'string' && secret.trim().length >= 6) {
            clean = clean.split(secret.trim()).join('<REDACTED_SECRET>');
        }
    }
    return new DlpScrubSession({ enabled: true, redactPii: false }).scrub(clean);
}

/** Read the persisted Sidecar bearer token from SecretStorage if available. */
export async function getStoredSidecarToken(context: Pick<vscode.ExtensionContext, 'secrets'>): Promise<string | undefined> {
    try {
        const stored = await context?.secrets?.get?.(SIDECAR_TOKEN_SECRET_KEY);
        return stored && stored.trim() ? stored.trim() : undefined;
    } catch {
        return undefined;
    }
}

/** Return an existing Sidecar bearer token or mint and persist a new random token in SecretStorage. */
export async function ensureSidecarToken(context: Pick<vscode.ExtensionContext, 'secrets'>): Promise<string> {
    const existing = await getStoredSidecarToken(context);
    if (existing) return existing;
    const fromEnv = process.env.SIDECAR_AUTH_TOKEN?.trim();
    const token = fromEnv || crypto.randomBytes(24).toString('hex');
    try {
        await context?.secrets?.store?.(SIDECAR_TOKEN_SECRET_KEY, token);
    } catch {
        /* Fallback to in-memory/env token if SecretStorage mock omits store. */
    }
    return token;
}

/** Build the subprocess environment for Python Sidecar using bundled Electron-as-Node runtime and current provider settings. */
export async function buildSidecarEnv(
    context: vscode.ExtensionContext,
    token: string,
    baseEnv: NodeJS.ProcessEnv = process.env
): Promise<Record<string, string>> {
    const config = vscode.workspace.getConfiguration('normahub1c');
    const baseUrl = NormaHubClient.getBaseUrl();
    const isCustomEndpoint = !NormaHubClient.isDefaultBaseUrl();
    const providerPreset = detectProviderPreset(baseUrl);
    const apiKey = await NormaHubClient.getApiKey(context);

    const configuredReasoning = resolvePurposeModel(
        'reasoningModel',
        config,
        isCustomEndpoint,
        'gpt-6.1-sol',
        providerPreset.defaultReasoningModel
    );
    const configuredAutocomplete = resolvePurposeModel(
        'autocompleteModel',
        config,
        isCustomEndpoint,
        DEFAULT_AUTOCOMPLETE_MODEL,
        providerPreset.defaultAutocompleteModel
    );
    const reasoningModel = (!isCustomEndpoint && isAutoModel(configuredReasoning))
        ? AutoModelRouter.getBestCachedModel('task').model
        : configuredReasoning;
    const autocompleteModel = (!isCustomEndpoint && isAutoModel(configuredAutocomplete))
        ? AutoModelRouter.getBestCachedModel('inline').model
        : configuredAutocomplete;
    const configuredTimeoutMs = normalizeTaskTimeoutMs(config.get<number>('taskTimeoutMs', 0));

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(baseEnv)) {
        if (typeof v === 'string') env[k] = v;
    }
    env.NORMAHUB_API_KEY = apiKey || '';
    env.NORMAHUB_BASE_URL = baseUrl;
    env.NORMAHUB_MODEL = autocompleteModel;
    env.NORMAHUB_REASONING_MODEL = reasoningModel;
    if (configuredTimeoutMs > 0) {
        env.SIDECAR_LLM_TIMEOUT_SEC = String(Math.round(configuredTimeoutMs / 1000));
    }
    env.NORMAHUB_NODE = process.execPath;
    env.ELECTRON_RUN_AS_NODE = '1';
    env.SIDECAR_HOST = SIDECAR_HOST;
    env.SIDECAR_PORT = SIDECAR_PORT;
    env.SIDECAR_AUTH_TOKEN = token;
    env.SIDECAR_REQUIRE_AUTH = '1';
    env.SIDECAR_RETRY_UNCERTAIN = readProtectedSetting<boolean>(config, 'retryUncertainRequests', true) ? '1' : '0';
    env.NORMAHUB_ALLOW_PRIVATE_HTTP = readProtectedSetting<boolean>(config, 'allowInsecurePrivateHttp', false) ? '1' : '0';
    env.NORMAHUB_AIR_GAPPED_ONLY = readProtectedSetting<boolean>(config, 'airGappedOnly', false) ? '1' : '0';
    env.NORMAHUB_DLP_ENABLED = readProtectedSetting<boolean>(config, 'dlpEnabled', true) ? '1' : '0';
    env.NORMAHUB_DLP_REDACT_PII = readProtectedSetting<boolean>(config, 'dlpRedactPii', false) ? '1' : '0';
    env.PYTHONUTF8 = '1';
    env.PYTHONIOENCODING = 'utf-8';

    const rawAllowed = readProtectedSetting<unknown>(config, 'allowedEndpoints', []);
    if (Array.isArray(rawAllowed)) {
        const endpoints = rawAllowed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim());
        if (endpoints.length > 0) env.NORMAHUB_ALLOWED_ENDPOINTS = endpoints.join(',');
    }

    const folders = vscode.workspace?.workspaceFolders;
    if (Array.isArray(folders) && folders.length === 1 && folders[0]?.uri?.fsPath) {
        env.MCP_ALLOWED_WORKSPACE_ROOT = folders[0].uri.fsPath;
        if (!env.SIDECAR_WORKSPACE_PATH) {
            env.SIDECAR_WORKSPACE_PATH = folders[0].uri.fsPath;
        }
    }

    const proxyUrl = String(readProtectedSetting<string>(config, 'proxyUrl', '') || '').trim();
    if (proxyUrl) env.NORMAHUB_PROXY_URL = proxyUrl;
    const caCertPath = String(readProtectedSetting<string>(config, 'caCertPath', '') || '').trim();
    if (caCertPath) env.NORMAHUB_CA_BUNDLE = caCertPath;

    return env;
}

/** Manages the local Python Sidecar daemon lifecycle for Configurator 1C and TurboConf integrations. */
export class ManagedSidecarLauncher implements vscode.Disposable {
    private _child?: ChildProcess;
    private _outputChannel?: vscode.OutputChannel;
    private _queue: Promise<any> = Promise.resolve();
    private _disposed = false;
    private readonly _deps: SidecarLauncherDeps;

    constructor(
        private readonly _context: vscode.ExtensionContext,
        deps: Partial<SidecarLauncherDeps> = {}
    ) {
        this._deps = {
            findPython: deps.findPython || (() => findPythonExecutable()),
            spawnProcess: deps.spawnProcess || spawn,
            checkHealth: deps.checkHealth || (token => checkSidecarHealth(token)),
            getOutputChannel: deps.getOutputChannel || (() => this._ensureChannel()),
            sleep: deps.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms))),
            readyTimeoutMs: deps.readyTimeoutMs ?? READY_TIMEOUT_MS,
            pollIntervalMs: deps.pollIntervalMs ?? READY_POLL_MS,
        };
    }

    public isRunning(): boolean {
        return Boolean(this._child && !this._child.killed && this._child.exitCode === null);
    }

    private _ensureChannel(): vscode.OutputChannel | undefined {
        if (!this._outputChannel && typeof vscode.window?.createOutputChannel === 'function') {
            this._outputChannel = vscode.window.createOutputChannel(SIDECAR_CHANNEL_NAME);
        }
        return this._outputChannel;
    }

    private _log(line: string, extraSecrets: readonly string[] = []): void {
        const clean = scrubSidecarLogLine(line, extraSecrets);
        if (clean) this._deps.getOutputChannel()?.appendLine(clean);
    }

    private _enqueue<T>(fn: () => Promise<T>): Promise<T> {
        const next = this._queue.then(fn, fn);
        this._queue = next.then(() => undefined, () => undefined);
        return next;
    }

    public start(): Promise<SidecarStartResult> {
        return this._enqueue(() => this._startInternal());
    }

    public stop(): Promise<void> {
        return this._enqueue(() => this._stopInternal());
    }

    public restartIfRunning(): Promise<SidecarStartResult | undefined> {
        return this._enqueue(async () => {
            if (!this.isRunning() || this._disposed) return undefined;
            await this._stopInternal();
            return this._startInternal();
        });
    }

    private async _startInternal(): Promise<SidecarStartResult> {
        if (this._disposed) return { ok: false, error: 'Launcher disposed.' };
        if (this.isRunning()) {
            return { ok: true, alreadyRunning: true, managed: true, pid: this._child?.pid };
        }

        const existingToken = await getStoredSidecarToken(this._context);
        const candidateToken = existingToken ?? process.env.SIDECAR_AUTH_TOKEN;
        const existingStatus = await this._deps.checkHealth(candidateToken);
        if (existingStatus.online) {
            const unauthProbe = await this._deps.checkHealth('');
            if (!candidateToken || unauthProbe.online) {
                const unauthMsg = 'Обнаружен Sidecar на 127.0.0.1:18833 без обязательной bearer-аутентификации; подключение отклонено.';
                this._log(unauthMsg);
                return { ok: false, error: unauthMsg };
            }
            this._log('Sidecar уже запущен на http://127.0.0.1:18833.');
            return { ok: true, alreadyRunning: true, managed: false };
        }
        if (existingStatus.error && existingStatus.error.includes('не распознан')) {
            return { ok: false, error: existingStatus.error };
        }

        const python = this._deps.findPython();
        if (!python) {
            const msg = 'Не найден Python 3.10+. Установите Python 3.10+ или добавьте его в PATH.';
            this._log(msg);
            return { ok: false, error: msg };
        }

        const token = await ensureSidecarToken(this._context);
        process.env.SIDECAR_AUTH_TOKEN = token;
        const env = await buildSidecarEnv(this._context, token);
        const extensionPath = this._context.extensionUri?.fsPath || path.resolve(__dirname, '..', '..', '..', '..');
        const secretsToScrub = [env.NORMAHUB_API_KEY, token];

        const child = this._deps.spawnProcess(
            python.command,
            [...python.prefixArgs, '-m', 'sidecar.main', 'daemon'],
            { cwd: extensionPath, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
        );
        this._child = child;
        this._log(`Запуск Sidecar (${python.command} v${python.version}) на http://${SIDECAR_HOST}:${SIDECAR_PORT}…`, secretsToScrub);

        let earlyExitCode: number | null = null;
        let spawnError: Error | undefined;
        let stdoutBuf = '';
        let stderrBuf = '';

        const flushStream = (chunk: Buffer | string, isErr: boolean) => {
            const raw = (isErr ? stderrBuf : stdoutBuf) + String(chunk);
            const parts = raw.split(/\r?\n/);
            const tail = parts.pop() ?? '';
            if (isErr) stderrBuf = tail;
            else stdoutBuf = tail;
            for (const p of parts) this._log(p, secretsToScrub);
        };

        child.stdout?.on('data', d => flushStream(d, false));
        child.stderr?.on('data', d => flushStream(d, true));
        child.on('error', err => { spawnError = err; });
        child.on('exit', code => {
            if (stdoutBuf) this._log(stdoutBuf, secretsToScrub);
            if (stderrBuf) this._log(stderrBuf, secretsToScrub);
            stdoutBuf = '';
            stderrBuf = '';
            earlyExitCode = code ?? 1;
            if (this._child === child) this._child = undefined;
        });

        const deadline = Date.now() + this._deps.readyTimeoutMs;
        while (Date.now() < deadline) {
            if (spawnError) {
                await this._terminateChild(child);
                return { ok: false, error: `Не удалось запустить Sidecar: ${spawnError.message}` };
            }
            if (earlyExitCode !== null) {
                return { ok: false, error: 'Sidecar завершился при запуске. Подробности в Output → 1C Copilot Sidecar.' };
            }
            const health = await this._deps.checkHealth(token);
            if (health.online) {
                return { ok: true, managed: true, pid: child.pid };
            }
            await this._deps.sleep(this._deps.pollIntervalMs);
        }

        await this._terminateChild(child);
        return { ok: false, error: 'Таймаут запуска Sidecar (порт 18833 не ответил вовремя).' };
    }

    private async _terminateChild(child: ChildProcess): Promise<void> {
        if (this._child === child) this._child = undefined;
        if (child.exitCode !== null || child.killed) return;
        await new Promise<void>(resolve => {
            let settled = false;
            const finish = () => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve();
                }
            };
            child.once('exit', finish);
            const timer = setTimeout(() => {
                try { child.kill('SIGKILL'); } catch {}
                finish();
            }, STOP_GRACE_MS);
            try {
                if (!child.kill('SIGTERM')) finish();
            } catch {
                finish();
            }
        });
    }

    private async _stopInternal(): Promise<void> {
        const child = this._child;
        if (!child) return;
        this._log('Остановка управляемого Sidecar…');
        await this._terminateChild(child);
    }

    public dispose(): void {
        this._disposed = true;
        if (this._child) {
            const child = this._child;
            this._child = undefined;
            try { child.kill('SIGTERM'); } catch {}
        }
        this._outputChannel?.dispose();
        this._outputChannel = undefined;
    }
}
