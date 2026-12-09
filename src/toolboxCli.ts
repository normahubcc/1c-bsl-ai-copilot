import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { executeTool } from './entities/toolbox/api/executeTool';
import { assertAllowedMcpPath } from './shared/security/ignorePolicy';

const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_DIFF_FILE_BYTES = 16 * 1024 * 1024;

function runWorkerLoop(): void {
    const rl = readline.createInterface({
        input: process.stdin,
        crlfDelay: Infinity,
        terminal: false,
    });
    let queue: Promise<void> = Promise.resolve();
    rl.on('line', line => {
        if (!line.trim()) return;
        if (Buffer.byteLength(line, 'utf8') > MAX_REQUEST_BYTES) {
            process.stdout.write(JSON.stringify({ id: null, error: 'Request too large' }) + '\n');
            return;
        }
        queue = queue.then(async () => {
            let reqId: string | number | null = null;
            try {
                const request = JSON.parse(line);
                if (!request || typeof request !== 'object' || Array.isArray(request)) {
                    process.stdout.write(JSON.stringify({ id: null, error: 'Request must be an object' }) + '\n');
                    return;
                }
                reqId = request.id ?? null;
                const result = await executeTool(request.name, request.arguments === undefined ? {} : request.arguments);
                process.stdout.write(JSON.stringify({ id: reqId, result }) + '\n');
            } catch (error) {
                process.stdout.write(JSON.stringify({ id: reqId, error: error instanceof Error ? error.message : 'Tool failed' }) + '\n');
            }
        });
    });
}

function runSingleShot(): void {
    // One JSON request and response per process. Python uses pipes, never a shell.
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
        input += chunk;
        if (Buffer.byteLength(input, 'utf8') > MAX_REQUEST_BYTES) {
            process.stderr.write('Request too large\n');
            process.exit(1);
        }
    });
    process.stdin.on('end', async () => {
        try {
            const request = JSON.parse(input);
            const result = await executeTool(request.name, request.arguments === undefined ? {} : request.arguments);
            process.stdout.write(JSON.stringify({ result }));
        } catch (error) {
            process.stdout.write(JSON.stringify({ error: error instanceof Error ? error.message : 'Tool failed' }));
            process.exitCode = 1;
        }
    });
}

function parseCliArgs(argv: readonly string[]): {
    subcommand: string;
    flags: Record<string, string | boolean>;
} {
    const subcommand = argv[0] && !argv[0].startsWith('--') ? argv[0] : '';
    const flags: Record<string, string | boolean> = {};
    const startIdx = subcommand ? 1 : 0;
    for (let i = startIdx; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg.startsWith('--')) continue;
        const eqIdx = arg.indexOf('=');
        if (eqIdx > 2) {
            flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
            continue;
        }
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
            flags[key] = next;
            i++;
        } else {
            flags[key] = true;
        }
    }
    return { subcommand, flags };
}

function strFlag(flags: Record<string, string | boolean>, name: string): string | undefined {
    const val = flags[name];
    return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

async function runCli(argv: string[]): Promise<void> {
    const { subcommand, flags } = parseCliArgs(argv);
    if (!subcommand && flags['print-mcp-config'] !== undefined) {
        const client = strFlag(flags, 'print-mcp-config');
        if (!client || !['claude', 'cursor', 'windsurf', 'zed'].includes(client)) {
            process.stderr.write('Usage: toolboxCli --print-mcp-config <claude|cursor|windsurf|zed> [--workspace <dir>]\n');
            process.exitCode = 1;
            return;
        }

        const workspace = flags.workspace;
        if (workspace !== undefined && (typeof workspace !== 'string' || !workspace.trim())) {
            process.stderr.write('Expected a directory after --workspace.\n');
            process.exitCode = 1;
            return;
        }

        const { name, version } = require('../packages/mcp/package.json') as { name: string; version: string };
        const npxArgs = ['-y', `${name}@${version}`];
        const windows = process.platform === 'win32';
        const server = {
            command: windows ? 'cmd' : 'npx',
            args: windows ? ['/c', 'npx', ...npxArgs] : npxArgs,
            env: { MCP_ALLOWED_WORKSPACE_ROOT: path.resolve(workspace ?? '.') },
        };
        const key = client === 'zed' ? 'context_servers' : 'mcpServers';
        process.stdout.write(JSON.stringify({ [key]: { '1c-copilot': server } }, null, 2) + '\n');
        return;
    }

    const failOnRaw = (strFlag(flags, 'fail-on') || 'error').toLowerCase();
    if (!['error', 'warning', 'none'].includes(failOnRaw)) {
        process.stderr.write(`Invalid --fail-on value "${failOnRaw}". Expected: error | warning | none\n`);
        process.exitCode = 1;
        return;
    }

    try {
        if (subcommand === 'review-diff') {
            const format = (strFlag(flags, 'format') || 'markdown').toLowerCase();
            if (!['markdown', 'json', 'sarif', 'gitlab', 'junit'].includes(format)) {
                process.stderr.write(`Invalid --format value "${format}". Expected: markdown | json | sarif | gitlab | junit\n`);
                process.exitCode = 1;
                return;
            }
            const workspacePath = strFlag(flags, 'workspace');
            const diffFile = strFlag(flags, 'diff-file');
            let diffText: string | undefined;
            if (diffFile) {
                const resolvedDiff = assertAllowedMcpPath(diffFile, workspacePath);
                const diffStats = fs.statSync(resolvedDiff);
                if (!diffStats.isFile() || diffStats.size > MAX_DIFF_FILE_BYTES) {
                    throw new Error('Файл --diff-file должен быть обычным файлом размером не более 16 МБ.');
                }
                diffText = fs.readFileSync(resolvedDiff, 'utf8');
            }
            const res = (await executeTool('1c_review_git_diff', {
                workspacePath,
                diffText,
                staged: flags.staged === true,
                baseRef: strFlag(flags, 'base'),
                outputFormat: format === 'sarif' || format === 'gitlab' || format === 'junit' ? format : 'markdown',
            })) as {
                issues?: Array<{ severity?: string }>;
                report?: string;
                sarif?: unknown;
                gitlabCodeQuality?: unknown;
                junitXml?: string;
            };

            if (format === 'sarif') {
                process.stdout.write(JSON.stringify(res.sarif, null, 2) + '\n');
            } else if (format === 'gitlab') {
                process.stdout.write(JSON.stringify(res.gitlabCodeQuality, null, 2) + '\n');
            } else if (format === 'junit') {
                process.stdout.write((res.junitXml || res.report || '') + '\n');
            } else if (format === 'json') {
                process.stdout.write(JSON.stringify(res, null, 2) + '\n');
            } else {
                process.stdout.write((res.report || '') + '\n');
            }

            const issues = res.issues || [];
            const hasError = issues.some(i => i.severity === 'error');
            const hasWarning = issues.some(i => i.severity === 'error' || i.severity === 'warning');
            if ((failOnRaw === 'error' && hasError) || (failOnRaw === 'warning' && hasWarning)) {
                process.exitCode = 2;
            }
            return;
        }

        if (subcommand === 'audit-cfe-upgrade') {
            const format = (strFlag(flags, 'format') || 'markdown').toLowerCase();
            if (!['markdown', 'json'].includes(format)) {
                process.stderr.write(`Invalid --format value "${format}". Expected: markdown | json\n`);
                process.exitCode = 1;
                return;
            }
            const extensionRootPath = strFlag(flags, 'extension');
            const newVendorRootPath = strFlag(flags, 'vendor');
            if (!extensionRootPath || !newVendorRootPath) {
                process.stderr.write('Usage: toolboxCli --cli audit-cfe-upgrade --extension <dir> --vendor <dir> [--old-vendor <dir>] [--workspace <dir>] [--format markdown|json] [--fail-on error|warning|none]\n');
                process.exitCode = 1;
                return;
            }
            const res = (await executeTool('1c_audit_cfe_project_upgrade', {
                extensionRootPath,
                newVendorRootPath,
                oldVendorRootPath: strFlag(flags, 'old-vendor'),
                workspacePath: strFlag(flags, 'workspace'),
            })) as {
                criticalCount?: number;
                warningCount?: number;
                report?: string;
            };

            process.stdout.write(
                (format === 'json' ? JSON.stringify(res, null, 2) : res.report || '') + '\n'
            );

            const criticalCount = res.criticalCount || 0;
            const warningCount = res.warningCount || 0;
            if ((failOnRaw === 'error' && criticalCount > 0) || (failOnRaw === 'warning' && (criticalCount + warningCount) > 0)) {
                process.exitCode = 2;
            }
            return;
        }

        process.stderr.write(
            'Usage: toolboxCli --cli <review-diff|audit-cfe-upgrade> [options]\n'
        );
        process.exitCode = 1;
    } catch (error) {
        process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
        process.exitCode = 1;
    }
}

const args = process.argv.slice(2);
if (args[0] === '--cli') {
    void runCli(args.slice(1));
} else if (args[0]?.split('=', 1)[0] === '--print-mcp-config') {
    void runCli(args);
} else if (args.includes('--worker')) {
    runWorkerLoop();
} else {
    runSingleShot();
}
