#!/usr/bin/env node
/**
 * Reproducible local benchmark harness (`normahub-1c-bench-2026`) exercising
 * the packaged 18-tool stdio MCP server (`bin/mcp-server-1c.js`) over real JSON-RPC.
 * Usage:
 *   node benchmarks/normahub-1c-bench-2026/run_benchmark.mjs --mode local-mcp
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT = path.resolve(__dirname, '..', '..');
const TASKS_PATH = path.join(__dirname, 'tasks.json');
const RESULTS_DIR = path.join(__dirname, 'results');

function checkExpectations(task, payload) {
    const exp = task.expected || {};
    const serialized = JSON.stringify(payload);
    if (Array.isArray(exp.containsRules)) {
        const rules = new Set((payload.issues || []).map(i => i.rule));
        for (const r of exp.containsRules) {
            assert.ok(rules.has(r), `${task.id}: missing rule ${r}`);
        }
    }
    if (typeof exp.minAppliedOptimizations === 'number') {
        assert.ok((payload.appliedOptimizations || []).length >= exp.minAppliedOptimizations, `${task.id}: expected optimization`);
    }
    if (Array.isArray(exp.mustContainInRefactoredQuery)) {
        for (const sub of exp.mustContainInRefactoredQuery) {
            assert.ok(String(payload.refactoredQuery || '').includes(sub), `${task.id}: refactoredQuery missing ${sub}`);
        }
    }
    if (Array.isArray(exp.mustContain)) {
        const text = String(payload.code || payload.xml || payload.report || serialized);
        for (const sub of exp.mustContain) {
            assert.ok(text.includes(sub), `${task.id}: output missing ${sub}`);
        }
    }
    if (typeof exp.minIssues === 'number') {
        assert.ok((payload.issuesCount || (payload.issues || []).length) >= exp.minIssues, `${task.id}: expected issue`);
    }
    if (Array.isArray(exp.containsFormCodes)) {
        const codes = new Set((payload.issues || []).map(i => i.code));
        for (const c of exp.containsFormCodes) {
            assert.ok(codes.has(c), `${task.id}: missing form issue code ${c}`);
        }
    }
    if (typeof exp.minConflicts === 'number') {
        assert.ok((payload.conflictsCount || (payload.conflicts || []).length) >= exp.minConflicts, `${task.id}: expected conflict`);
    }
    if (typeof exp.minDiagnoses === 'number') {
        assert.ok((payload.diagnosesCount || (payload.diagnoses || []).length) >= exp.minDiagnoses, `${task.id}: expected diagnosis`);
    }
}

function main() {
    const args = process.argv.slice(2);
    const modeIdx = args.indexOf('--mode');
    const mode = modeIdx !== -1 ? args[modeIdx + 1] : 'local-mcp';
    if (mode !== 'local-mcp') {
        throw new Error(`Unsupported benchmark mode: ${mode}. Use --mode local-mcp.`);
    }

    const tasks = JSON.parse(fs.readFileSync(TASKS_PATH, 'utf8'));
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

    const rows = [];
    let passed = 0;
    const totalStart = process.hrtime.bigint();

    for (const task of tasks) {
        const requests = [
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'normahub-1c-bench-2026', version: pkgVersion } } },
            { jsonrpc: '2.0', method: 'notifications/initialized' },
            { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: task.tool, arguments: task.arguments } },
        ];
        const t0 = process.hrtime.bigint();
        const run = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'mcp-server-1c.js')], {
            cwd: ROOT,
            input: requests.map(r => JSON.stringify(r)).join('\n') + '\n',
            encoding: 'utf8',
            timeout: 15000,
        });
        const latencyMs = Number(process.hrtime.bigint() - t0) / 1e6;
        assert.equal(run.status, 0, `${task.id} MCP exited ${run.status}: ${run.stderr}`);
        const replies = run.stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
        const callReply = replies.find(r => r.id === 2);
        assert.ok(callReply && callReply.result && !callReply.result.isError, `${task.id}: MCP tool error`);
        const payload = JSON.parse(callReply.result.content[0].text);
        checkExpectations(task, payload);
        passed += 1;
        rows.push({
            id: task.id,
            tool: task.tool,
            category: task.category,
            status: 'pass',
            latencyMs: Number(latencyMs.toFixed(2)),
        });
    }

    const totalWallMs = Number((Number(process.hrtime.bigint() - totalStart) / 1e6).toFixed(2));
    const report = {
        benchmark: 'normahub-1c-bench-2026',
        version: pkgVersion,
        mode,
        nodeVersion: process.version,
        platform: process.platform,
        executedAt: new Date().toISOString(),
        totalTasks: tasks.length,
        passedTasks: passed,
        passRatePct: Number(((passed / tasks.length) * 100).toFixed(1)),
        totalWallMs,
        meanPerTaskProcessMs: Number((rows.reduce((s, r) => s + r.latencyMs, 0) / rows.length).toFixed(2)),
        cloudCalls: 0,
        apiKeyRequired: false,
        tasks: rows,
    };

    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    const outPath = path.join(RESULTS_DIR, 'local-mcp-verified.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(report, null, 2));
}

main();
