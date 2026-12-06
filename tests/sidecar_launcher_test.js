// Tests for ManagedSidecarLauncher: Python lookup, ELECTRON_RUN_AS_NODE env, SecretStorage token, DLP OutputChannel logs, and real Python integration.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const Module = require('node:module');

const settings = {
  baseUrl: 'https://api.normahub.cc/v1',
  reasoningModel: 'gpt-6.1-sol',
  autocompleteModel: 'deepseek-v4.1-flash-1017',
  retryUncertainRequests: true,
  dlpEnabled: true,
  dlpRedactPii: false,
  allowInsecurePrivateHttp: false,
  airGappedOnly: false,
  proxyUrl: 'http://corp-proxy.internal:8080',
  caCertPath: '/etc/ssl/corp-ca.pem',
};
const secretStore = new Map();
const logLines = [];

const api = {
  Uri: { parse: v => ({ toString: () => String(v), fsPath: String(v) }) },
  workspace: {
    getConfiguration: () => ({
      get: (k, fallback) => (settings[k] !== undefined ? settings[k] : fallback),
    }),
  },
  window: {
    createOutputChannel: () => ({
      appendLine: line => logLines.push(String(line)),
      append: () => {},
      show: () => {},
      dispose: () => {},
    }),
  },
};

const load = Module._load;
Module._load = function (name, ...args) {
  return name === 'vscode' ? api : load.call(this, name, ...args);
};

const {
  parsePythonVersion,
  findPythonExecutable,
  scrubSidecarLogLine,
  ensureSidecarToken,
  buildSidecarEnv,
  ManagedSidecarLauncher,
} = require('../out/features/integrations/api/sidecarLauncher');
const { NormaHubClient } = require('../out/normahubClient');
Module._load = load;

const repoRoot = path.resolve(__dirname, '..');

function fakeContext() {
  return {
    subscriptions: [],
    extensionUri: { fsPath: repoRoot },
    secrets: {
      get: async key => secretStore.get(key),
      store: async (key, val) => { secretStore.set(key, val); },
      delete: async key => { secretStore.delete(key); },
    },
  };
}

function makeFakeSpawn(children) {
  return (cmd, args, opts) => {
    const child = new EventEmitter();
    child.cmd = cmd;
    child.args = args;
    child.opts = opts;
    child.pid = 42000 + children.length;
    child.exitCode = null;
    child.killed = false;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = sig => {
      child.killedSignal = sig || 'SIGTERM';
      child.killed = true;
      child.exitCode = 0;
      setImmediate(() => child.emit('exit', 0));
      return true;
    };
    children.push(child);
    return child;
  };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function httpRequest(port, reqPath, method = 'GET', headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers: reqHeaders, timeout: 4000 }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('HTTP timeout')); });
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function run() {
  // 1. parsePythonVersion & findPythonExecutable
  assert.deepEqual(parsePythonVersion('Python 3.12.1'), { major: 3, minor: 12, patch: 1 });
  const oldPy = parsePythonVersion('Python 3.9.18');
  assert.ok(oldPy && oldPy.major === 3 && oldPy.minor === 9);

  const winProbed = [];
  const winPy = findPythonExecutable('win32', (cmd, args) => {
    winProbed.push(`${cmd} ${args.join(' ')}`);
    if (cmd === 'py' && args[0] === '-3') return 'Python 3.11.6';
    return undefined;
  }, '');
  assert.deepEqual(winPy, { command: 'py', prefixArgs: ['-3'], version: '3.11.6' });
  assert.equal(winProbed[0], 'python --version');
  assert.equal(winProbed[1], 'py -3 --version');

  const linuxPy = findPythonExecutable('linux', cmd => (cmd === 'python3' ? 'Python 3.12.3' : undefined), '');
  assert.deepEqual(linuxPy, { command: 'python3', prefixArgs: [], version: '3.12.3' });

  assert.equal(findPythonExecutable('linux', () => 'Python 3.9.5', ''), undefined, 'Python < 3.10 must be rejected');

  const preferredOrder = [];
  const prefPy = findPythonExecutable('linux', cmd => { preferredOrder.push(cmd); return cmd === '/opt/py312/bin/python3' ? 'Python 3.12.0' : 'Python 3.11.0'; }, '/opt/py312/bin/python3');
  assert.equal(preferredOrder[0], '/opt/py312/bin/python3', 'NORMAHUB_PYTHON must be checked first');
  assert.equal(prefPy.version, '3.12.0');

  // 2. Output DLP scrubbing
  const explicitToken = 'tok_abcdef1234567890';
  const scrubbed = scrubSidecarLogLine(`Starting with nr_hub_secret_key_value_99 and token ${explicitToken}`, [explicitToken]);
  assert.ok(!scrubbed.includes('nr_hub_secret_key_value_99'), scrubbed);
  assert.ok(!scrubbed.includes(explicitToken), scrubbed);

  // 3. Token persistence in SecretStorage & Sidecar env mapping
  const ctx = fakeContext();
  const realGetKey = NormaHubClient.getApiKey;
  NormaHubClient.getApiKey = async () => 'nr_hub_mock_key_value_1234';
  try {
    const t1 = await ensureSidecarToken(ctx);
    const t2 = await ensureSidecarToken(ctx);
    assert.ok(t1.length >= 32);
    assert.equal(t1, t2, 'Stored Sidecar token must be reused');
    assert.equal(secretStore.get('normahub1c.sidecarToken'), t1);

    const env = await buildSidecarEnv(ctx, t1);
    assert.equal(env.ELECTRON_RUN_AS_NODE, '1');
    assert.equal(env.NORMAHUB_NODE, process.execPath);
    assert.equal(env.SIDECAR_AUTH_TOKEN, t1);
    assert.equal(env.SIDECAR_REQUIRE_AUTH, '1');
    assert.equal(env.NORMAHUB_BASE_URL, 'https://api.normahub.cc/v1');
    assert.equal(env.NORMAHUB_API_KEY, 'nr_hub_mock_key_value_1234');
    assert.equal(env.NORMAHUB_PROXY_URL, 'http://corp-proxy.internal:8080');
    assert.equal(env.NORMAHUB_CA_BUNDLE, '/etc/ssl/corp-ca.pem');

    // 4. Mocked ManagedSidecarLauncher lifecycle
    const children = [];
    logLines.length = 0;
    const perChildPolls = new WeakMap();
    const launcher = new ManagedSidecarLauncher(ctx, {
      findPython: () => ({ command: 'python3', prefixArgs: [], version: '3.12.0' }),
      spawnProcess: makeFakeSpawn(children),
      checkHealth: async () => {
        const active = children.find(c => !c.killed && c.exitCode === null);
        if (!active) return { online: false, error: 'offline' };
        const n = (perChildPolls.get(active) || 0) + 1;
        perChildPolls.set(active, n);
        if (n === 1) {
          active.stdout.emit('data', 'Starting with nr_hub_mock_key_value_1234\r\n');
          return { online: false, error: 'starting' };
        }
        return { online: true, info: { version: '0.1.0' } };
      },
      sleep: async () => {},
      readyTimeoutMs: 2000,
      pollIntervalMs: 1,
    });

    const startRes = await launcher.start();
    assert.equal(startRes.ok, true);
    assert.equal(startRes.managed, true);
    assert.deepEqual(children[0].args, ['-m', 'sidecar.main', 'daemon']);
    assert.equal(children[0].opts.env.SIDECAR_AUTH_TOKEN, t1);
    assert.equal(children[0].opts.env.ELECTRON_RUN_AS_NODE, '1');
    assert.equal(children[0].opts.env.NORMAHUB_NODE, process.execPath);
    assert.ok(!logLines.join('\n').includes('nr_hub_mock_key_value_1234'), 'Raw key must be scrubbed from OutputChannel logs');

    const secondStart = await launcher.start();
    assert.equal(secondStart.ok, true);
    assert.equal(secondStart.alreadyRunning, true);

    await launcher.restartIfRunning();
    assert.equal(children.length, 2, 'restartIfRunning must stop old child and spawn new child');
    assert.equal(children[0].killedSignal, 'SIGTERM');

    await launcher.stop();
    assert.equal(children[1].killedSignal, 'SIGTERM');
    assert.equal(await launcher.restartIfRunning(), undefined, 'restartIfRunning when stopped must do nothing');

    // Missing Python
    const noPyLauncher = new ManagedSidecarLauncher(ctx, {
      findPython: () => undefined,
      checkHealth: async () => ({ online: false, error: 'offline' }),
    });
    const noPyRes = await noPyLauncher.start();
    assert.equal(noPyRes.ok, false);
    assert.match(noPyRes.error, /Python 3\.10\+/);

    // Early process exit
    const failChildren = [];
    const earlyFailLauncher = new ManagedSidecarLauncher(ctx, {
      findPython: () => ({ command: 'python3', prefixArgs: [], version: '3.12.0' }),
      spawnProcess: (...a) => {
        const c = makeFakeSpawn(failChildren)(...a);
        setImmediate(() => { c.exitCode = 1; c.emit('exit', 1); });
        return c;
      },
      checkHealth: async () => ({ online: false, error: 'offline' }),
      sleep: async () => new Promise(r => setTimeout(r, 10)),
      readyTimeoutMs: 1000,
      pollIntervalMs: 5,
    });
    const earlyRes = await earlyFailLauncher.start();
    assert.equal(earlyRes.ok, false);
  } finally {
    NormaHubClient.getApiKey = realGetKey;
  }

  // 5. Real Python >= 3.10 integration on ephemeral port proving ELECTRON_RUN_AS_NODE=1 + NORMAHUB_NODE=process.execPath
  const sysPy = findPythonExecutable();
  if (!sysPy) {
    console.log('Sidecar launcher test: unit/mocked passed (real Python >= 3.10 unavailable, integration skipped).');
    return;
  }
  const freePort = await getFreePort();
  const realToken = 'sidecar_live_test_token_123456';
  const child = spawn(
    sysPy.command,
    [...sysPy.prefixArgs, '-m', 'sidecar.main', 'daemon'],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        SIDECAR_HOST: '127.0.0.1',
        SIDECAR_PORT: String(freePort),
        SIDECAR_AUTH_TOKEN: realToken,
        SIDECAR_REQUIRE_AUTH: '1',
        NORMAHUB_NODE: process.execPath,
        ELECTRON_RUN_AS_NODE: '1',
        PYTHONUTF8: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }
  );
  try {
    let healthy = false;
    let stderr = '';
    child.stderr.on('data', d => { stderr += String(d); });
    const deadline = Date.now() + 7000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`Real sidecar exited early with ${child.exitCode}: ${stderr}`);
      }
      try {
        const unauth = await httpRequest(freePort, '/health');
        assert.equal(unauth.status, 401, 'Missing bearer token must return HTTP 401');
        const auth = await httpRequest(freePort, '/health', 'GET', { Authorization: `Bearer ${realToken}` });
        assert.equal(auth.status, 200);
        const parsed = JSON.parse(auth.body);
        assert.equal(parsed.service, '1c-configurator-sidecar');
        healthy = true;
        break;
      } catch (err) {
        if (err && err.code !== 'ECONNREFUSED') {
          throw err;
        }
        await new Promise(r => setTimeout(r, 120));
      }
    }
    assert.equal(healthy, true, `Timed out waiting for real Sidecar on port ${freePort}`);

    const auditResp = await httpRequest(
      freePort,
      '/v1/audit',
      'POST',
      { Authorization: `Bearer ${realToken}` },
      { code: 'Процедура Тест()\n    Предупреждение("x");\nКонецПроцедуры' }
    );
    assert.equal(auditResp.status, 200, auditResp.body);
    const auditParsed = JSON.parse(auditResp.body);
    assert.ok(Array.isArray(auditParsed.issues) && auditParsed.issues.some(i => i.rule === 'ITS-UI-003'), auditResp.body);
  } finally {
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 2000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
    });
  }

  console.log('Sidecar launcher test: Python lookup, token/env mapping, DLP logs, mocked lifecycle and real /health + /v1/audit passed.');
}

run().catch(err => { console.error(err); process.exitCode = 1; });
