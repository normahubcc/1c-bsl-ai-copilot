// Host & pure-model tests for NormaHub Auth Splash & URI callback parsing.
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const { parseNormahubAuthUri } = require('../out/features/onboarding/model/authCallback');
const {
    NH_LOGO_COLS,
    NH_LOGO_ROWS_COUNT,
    NH_LOGO_SEMANTIC_ROWS,
    buildNormahubAsciiCells,
    computeLogoPose,
    projectLogoPoint,
} = require('../out/features/onboarding/model/asciiLogo3d');

// 0. Pure 3D ASCII logo model tests
{
    assert.equal(NH_LOGO_COLS, 30);
    assert.equal(NH_LOGO_ROWS_COUNT, 17);
    assert.equal(NH_LOGO_SEMANTIC_ROWS.length, 17);
    for (const row of NH_LOGO_SEMANTIC_ROWS) {
        assert.equal(row.length, NH_LOGO_COLS, `Expected row width ${NH_LOGO_COLS}, got ${row.length}`);
    }

    const cells = buildNormahubAsciiCells();
    const frameCells = cells.filter(c => c.kind === 'frame');
    const cavityCells = cells.filter(c => c.kind === 'cavity');
    const promptCells = cells.filter(c => c.kind === 'prompt');
    assert.ok(frameCells.length > 0, 'Expected non-empty frame cells');
    assert.ok(cavityCells.length > 0, 'Expected non-empty cavity cells');
    assert.ok(promptCells.length > 0, 'Expected non-empty prompt cells');

    const edgeFrames = frameCells.filter(c => c.isEdge);
    const innerFrames = frameCells.filter(c => !c.isEdge);
    assert.ok(edgeFrames.length > 0, 'Expected perimeter frame cells with isEdge=true');
    assert.ok(innerFrames.length > 0, 'Expected interior frame cells with isEdge=false');
    for (const edge of edgeFrames) {
        const len = Math.hypot(edge.nx, edge.ny);
        assert.ok(Math.abs(len - 1) < 1e-6, `Expected normalized edge normal, got len=${len}`);
    }

    const startPose = computeLogoPose(0, 0, 0, 0, 0, false);
    assert.ok(Math.abs(startPose.angleY) >= 0.2, `Frame-0 pose must not be flat, got ${startPose.angleY}`);
    const staticPose = computeLogoPose(5000, 0.8, -0.5, 1.2, 0.4, true);
    assert.equal(staticPose.floatY, 0);
    assert.equal(staticPose.angleY, -0.34);
    assert.equal(staticPose.angleX, 0.16);

    const front0 = projectLogoPoint(0, 0, 10, 0, 0);
    const back0 = projectLogoPoint(0, 0, -10, 0, 0);
    assert.ok(front0.z > back0.z, 'At 0 deg yaw, front z should exceed back z');
    const front180 = projectLogoPoint(0, 0, 10, Math.PI, 0);
    const back180 = projectLogoPoint(0, 0, -10, Math.PI, 0);
    assert.ok(back180.z > front180.z, 'At 180 deg yaw, back z must exceed front z for painter sort');
}

// 1. Pure URI callback parser tests
{
    const ok1 = parseNormahubAuthUri({ path: '/auth', query: 'api_key=nr_hub_abcdef123456' });
    assert.deepEqual(ok1, { apiKey: 'nr_hub_abcdef123456' });

    const ok2 = parseNormahubAuthUri({ path: '/auth/callback/', query: '?key=nr_hub_Zx9_token123&state=session-42' });
    assert.deepEqual(ok2, { apiKey: 'nr_hub_Zx9_token123', state: 'session-42' });

    const ok3 = parseNormahubAuthUri({ path: 'auth', fragment: '#token=nr_hub_frag_98765432' });
    assert.deepEqual(ok3, { apiKey: 'nr_hub_frag_98765432' });

    for (const bad of [
        { path: '/other', query: 'api_key=nr_hub_abcdef123456' },
        { path: '/auth', query: 'api_key=short' },
        { path: '/auth', query: 'api_key=not_a_normahub_key_12345' },
        { path: '/auth', query: 'api_key=nr_hub_<script>alert(1)</script>' },
        { path: '/auth', query: 'api_key=nr_hub_abcdef123456&state=<bad>' },
        { path: '/auth', query: '' },
    ]) {
        assert.equal(parseNormahubAuthUri(bad), null, `Expected null for ${JSON.stringify(bad)}`);
    }
}

// 2. Host integration tests with unauthorized startup (apiKey = '')
async function runHostTests() {
    const messages = [];
    const openedUrls = [];
    let key = '';
    let renders = 0;
    let receive;
    const disposable = { dispose() {} };

    const api = {
        workspace: {
            isTrusted: true,
            workspaceFolders: [],
            textDocuments: [],
            getConfiguration: () => ({ get: (_k, d) => d, update: async () => {} }),
        },
        window: {
            activeTextEditor: undefined,
            onDidChangeActiveTextEditor: () => disposable,
            onDidChangeTextEditorSelection: () => disposable,
            showInformationMessage() {},
            showWarningMessage() {},
            showErrorMessage() {},
        },
        commands: { executeCommand: async () => {} },
        env: {
            openExternal: async uri => {
                openedUrls.push(String(uri));
                return true;
            },
        },
        Uri: {
            parse: val => val,
            joinPath: (base, ...parts) => path.join(String(base.fsPath || base), ...parts),
        },
        ConfigurationTarget: { Global: 1 },
    };

    const load = Module._load;
    Module._load = function (name, ...args) {
        return name === 'vscode' ? api : load.call(this, name, ...args);
    };
    const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
    const { NormaHubClient } = require('../out/normahubClient');
    const { MetadataScanner } = require('../out/metadataScanner');
    Module._load = load;

    NormaHubClient.checkBalance = async apiKey => (
        apiKey ? { status: 'active' } : { status: 'unauthorized' }
    );
    MetadataScanner.scanWorkspace = async () => ({ name: 'Test', objects: [], isDemoFallback: false });

    const context = {
        subscriptions: [],
        secrets: {
            get: async () => key,
            store: async (_k, v) => { key = v; },
            delete: async () => { key = ''; },
        },
    };

    const view = {
        webview: {
            cspSource: "'self'",
            renderedHtml: '',
            asWebviewUri: p => `webview://${p}`,
            set html(v) {
                this.renderedHtml = v;
                renders++;
            },
            postMessage: m => {
                messages.push(m);
                return Promise.resolve(true);
            },
            onDidReceiveMessage: fn => {
                receive = fn;
                return disposable;
            },
        },
    };

    const extDir = path.join(__dirname, '..');
    const provider = new NormaHub1CSidebarProvider({ fsPath: extDir }, context);
    await provider.resolveWebviewView(view, {}, {});
    assert.equal(renders, 1);
    assert.ok(view.webview.renderedHtml.includes('id="authSplash"'));
    assert.ok(view.webview.renderedHtml.includes('id="authSplashBgCanvas"'));
    assert.ok(view.webview.renderedHtml.includes('id="authSplashEmblem"'));
    assert.ok(view.webview.renderedHtml.includes('id="authSplashTitle"'));
    assert.ok(view.webview.renderedHtml.includes('id="authSplashSubtitle"'));
    assert.ok(!view.webview.renderedHtml.includes('nhAsciiLogoCanvas'));
    assert.ok(!view.webview.renderedHtml.includes('nh-ascii-wordmark'));
    assert.ok(view.webview.renderedHtml.includes('class="theme-espresso auth-splash-active"'));

    await receive({ type: 'webviewReady' });
    const initialStatus = messages.filter(m => m.type === 'sidebarStatus').at(-1);
    assert.equal(initialStatus.hasKey, false);

    await receive({ type: 'startNormahubAuth' });
    assert.match(openedUrls.at(-1), /^https:\/\/normahub\.cc\/login\?state=[a-f0-9]{32}$/);
    assert.equal(messages.at(-1).type, 'authFlowStarted');

    await receive({ type: 'saveKey', value: 'nr_hub_splash_test_123456' });
    assert.equal(renders, 1, 'Saving key must not re-render webview HTML');
    const authedStatus = messages.filter(m => m.type === 'sidebarStatus').at(-1);
    assert.equal(authedStatus.hasKey, true);
    assert.equal(authedStatus.gatewayActive, true);

    await receive({ type: 'deleteKey' });
    const clearedStatus = messages.filter(m => m.type === 'sidebarStatus').at(-1);
    assert.equal(clearedStatus.hasKey, false);

    key = 'nr_hub_uri_callback_999999';
    await provider.notifyAuthChanged();
    assert.equal(renders, 1, 'notifyAuthChanged must refresh status without HTML re-render');
    const uriStatus = messages.filter(m => m.type === 'sidebarStatus').at(-1);
    assert.equal(uriStatus.hasKey, true);

    await runUriCsrfTests();
    console.log('Auth splash host & callback tests passed.');
}

async function runUriCsrfTests() {
    let uriHandler;
    let storedKey = '';
    const warnings = [];
    const infos = [];
    let modalAnswer;
    const api = {
        window: {
            registerUriHandler(handler) { uriHandler = handler; return { dispose() {} }; },
            showWarningMessage: async (msg, opts, ...actions) => {
                warnings.push({ msg, opts, actions });
                return opts && opts.modal ? modalAnswer : undefined;
            },
            showInformationMessage: async msg => { infos.push(msg); },
        },
        commands: { executeCommand: async () => {} },
    };
    const load = Module._load;
    Module._load = function (name, ...args) {
        return name === 'vscode' ? api : load.call(this, name, ...args);
    };
    const { registerNormahubAuthUriHandler } = require('../out/features/onboarding/api/authUriHandler');
    const { beginNormahubAuthSession, clearNormahubAuthSessions } = require('../out/features/onboarding/model/authCallback');
    Module._load = load;

    clearNormahubAuthSessions();
    const ctx = {
        secrets: {
            get: async () => storedKey,
            store: async (_k, v) => { storedKey = v; },
            delete: async () => { storedKey = ''; },
        },
    };
    let onAuthCalls = 0;
    registerNormahubAuthUriHandler(ctx, async () => { onAuthCalls++; }, () => 'ru');

    // 1. Forged/unrecognized state is rejected without touching SecretStorage
    await uriHandler.handleUri({ path: '/auth', query: 'api_key=nr_hub_attacker_11111111&state=forged-csrf-state' });
    assert.equal(storedKey, '');
    assert.equal(onAuthCalls, 0);
    assert.match(warnings.at(-1).msg, /state/);

    // 2. External URI without state prompts modal confirmation (cancel -> blocked; confirm -> saved)
    modalAnswer = undefined;
    await uriHandler.handleUri({ path: '/auth', query: 'api_key=nr_hub_external_22222222' });
    assert.equal(storedKey, '');
    assert.equal(warnings.at(-1).opts?.modal, true);

    modalAnswer = 'Сохранить ключ';
    await uriHandler.handleUri({ path: '/auth', query: 'api_key=nr_hub_external_22222222' });
    assert.equal(storedKey, 'nr_hub_external_22222222');
    assert.equal(onAuthCalls, 1);

    // 3. Valid single-use state overwrites existing key only after modal confirm, and replay fails
    storedKey = '';
    const validState1 = beginNormahubAuthSession();
    modalAnswer = undefined;
    await uriHandler.handleUri({ path: '/auth', query: `api_key=nr_hub_session_33333333&state=${validState1}` });
    assert.equal(storedKey, 'nr_hub_session_33333333', 'Valid state on empty storage should save directly');
    assert.equal(onAuthCalls, 2);

    // Replay same state must fail
    await uriHandler.handleUri({ path: '/auth', query: `api_key=nr_hub_replay_44444444&state=${validState1}` });
    assert.equal(storedKey, 'nr_hub_session_33333333');
    assert.equal(onAuthCalls, 2);

    // Valid new state when key already exists asks modal confirmation before overwrite
    const validState2 = beginNormahubAuthSession();
    modalAnswer = undefined;
    await uriHandler.handleUri({ path: '/auth', query: `api_key=nr_hub_rotated_55555555&state=${validState2}` });
    assert.equal(storedKey, 'nr_hub_session_33333333', 'Cancelling overwrite modal keeps old key');
    const validState3 = beginNormahubAuthSession();
    modalAnswer = 'Сохранить ключ';
    await uriHandler.handleUri({ path: '/auth', query: `api_key=nr_hub_rotated_55555555&state=${validState3}` });
    assert.equal(storedKey, 'nr_hub_rotated_55555555');
    assert.ok(infos.length >= 2);
}

runHostTests().catch(err => {
    console.error(err);
    process.exit(1);
});
