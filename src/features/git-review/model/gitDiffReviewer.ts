import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { StandardsChecker } from '../../../standardsChecker';
import { QueryBuilder } from '../../../queryBuilder';
import { isPathIgnoredForAi } from '../../../shared/security/ignorePolicy';
import { StandardIssue } from '../../../types';

const MAX_RULES_FILE_BYTES = 64 * 1024;
const MAX_DIFF_REPORT_CHARS = 52_000;
const GIT_REF_RE = /^[A-Za-z0-9._/~^]{1,120}$/;

export interface DeclarativeTeamRule {
    readonly rule: string;
    readonly severity: 'error' | 'warning' | 'info';
    readonly pattern: RegExp;
    readonly message: string;
    readonly suggestion: string;
}

export interface ProjectCopilotRules {
    readonly rawRulesText: string;
    readonly declarativeRules: readonly DeclarativeTeamRule[];
}

export interface ParsedDiffFile {
    readonly filePath: string;
    readonly addedLines: readonly { readonly lineNumber: number; readonly text: string }[];
    readonly hunks: readonly {
        readonly targetStartLine: number;
        readonly hunkCode: string;
        readonly lineMap: readonly number[];
        readonly addedLineSet: ReadonlySet<number>;
    }[];
}

export interface GitDiffReviewIssue extends StandardIssue {
    readonly file: string;
}

export interface GitDiffReviewResult {
    readonly filesReviewed: number;
    readonly changedLinesCount: number;
    readonly customRulesCount: number;
    readonly issuesCount: number;
    readonly issues: readonly GitDiffReviewIssue[];
    readonly report: string;
    readonly teamRulesText: string;
    readonly truncated?: boolean;
}

function assertSafePathInput(rawPath: string): void {
    if (rawPath.includes('\0')) {
        throw new Error('Доступ запрещён Path-Jail: путь содержит недопустимый нулевой символ.');
    }
    if (/^(?:\\\\|\/\/)/.test(rawPath.trim())) {
        throw new Error('Доступ запрещён Path-Jail: сетевые UNC-пути заблокированы.');
    }
}

function isPathInside(parentReal: string, childReal: string): boolean {
    const rel = path.relative(parentReal, childReal);
    return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !rel.startsWith('../'));
}

function resolveJailedWorkspace(workspacePath: string): string {
    assertSafePathInput(workspacePath);
    const resolved = path.resolve(workspacePath);
    const allowedEnv = process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim();
    if (allowedEnv) {
        assertSafePathInput(allowedEnv);
        const allowedReal = fs.realpathSync(path.resolve(allowedEnv));
        const candidateReal = fs.realpathSync(resolved);
        if (!isPathInside(allowedReal, candidateReal)) {
            throw new Error('Доступ запрещён Path-Jail: путь находится за пределами MCP_ALLOWED_WORKSPACE_ROOT.');
        }
    }
    const stats = fs.lstatSync(resolved);
    const realRoot = fs.realpathSync(resolved);
    const realStats = stats.isSymbolicLink() ? fs.lstatSync(realRoot) : stats;
    if (!realStats.isDirectory()) {
        throw new Error('Указанный путь к рабочему пространству не является директорией.');
    }
    return realRoot;
}

function parseRegexLiteral(spec: string): RegExp | null {
    const m = spec.match(/^\/(.+)\/([gimsuvy]*)$/);
    if (!m || m[1].length === 0 || m[1].length > 200) return null;
    if (/(?:\+|\*|\{[0-9,]+\})\??\s*\)\s*(?:\+|\*|\?|\{[0-9,]+\})/.test(m[1])) {
        return null;
    }
    const flags = m[2].replace(/g/g, '');
    try {
        return new RegExp(m[1], flags);
    } catch {
        return null;
    }
}

function decodeGitQuotedPath(rawTarget: string): string {
    let cleaned = rawTarget.trim();
    if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) {
        const inner = cleaned.slice(1, -1);
        const bytes: number[] = [];
        const flushBytes = (parts: string[]) => {
            if (bytes.length > 0) {
                parts.push(Buffer.from(bytes).toString('utf8'));
                bytes.length = 0;
            }
        };
        const parts: string[] = [];
        for (let i = 0; i < inner.length; i++) {
            if (inner[i] === '\\' && /^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
                bytes.push(parseInt(inner.slice(i + 1, i + 4), 8));
                i += 3;
                continue;
            }
            flushBytes(parts);
            if (inner[i] === '\\' && i + 1 < inner.length) {
                const esc = inner[++i];
                if (esc === 't') parts.push('\t');
                else if (esc === 'n') parts.push('\n');
                else if (esc === 'r') parts.push('\r');
                else parts.push(esc);
            } else {
                parts.push(inner[i]);
            }
        }
        flushBytes(parts);
        cleaned = parts.join('');
    }
    return cleaned.replace(/^[ab]\//, '');
}

export function loadProjectCopilotRules(rootPath: string): ProjectCopilotRules {
    if (!rootPath || !rootPath.trim()) {
        return { rawRulesText: '', declarativeRules: [] };
    }
    let realRoot: string;
    try {
        realRoot = resolveJailedWorkspace(rootPath);
    } catch {
        return { rawRulesText: '', declarativeRules: [] };
    }

    for (const fileName of ['.1c-copilot-rules.md', '.normahub-rules.md']) {
        const candidate = path.join(realRoot, fileName);
        try {
            const st = fs.lstatSync(candidate);
            const realFile = fs.realpathSync(candidate);
            if (!isPathInside(realRoot, realFile) || !st.isFile() || st.size > MAX_RULES_FILE_BYTES) {
                continue;
            }
            const rawText = fs.readFileSync(realFile, 'utf8').replace(/^\uFEFF/, '');
            const declarativeRules: DeclarativeTeamRule[] = [];
            for (const line of rawText.split(/\r?\n/)) {
                const match = line.match(
                    /^\s*[-*]\s*\[([A-Za-z0-9_-]{2,40})\]\s+severity=(error|warning|info)\s+pattern=(\/[^/]+(?:\\\/[^/]*)*\/[gimsuvy]*)\s+message="([^"]{1,300})"(?:\s+suggestion="([^"]{1,300})")?/i
                );
                if (!match) continue;
                const compiled = parseRegexLiteral(match[3]);
                if (!compiled) continue;
                declarativeRules.push({
                    rule: match[1].toUpperCase(),
                    severity: match[2].toLowerCase() as 'error' | 'warning' | 'info',
                    pattern: compiled,
                    message: match[4],
                    suggestion: match[5] || `См. правило проекта в ${fileName}`,
                });
            }
            return { rawRulesText: rawText.slice(0, 8000), declarativeRules };
        } catch {
            continue;
        }
    }

    return { rawRulesText: '', declarativeRules: [] };
}

export function parseUnifiedBslDiff(diffText: string): ParsedDiffFile[] {
    if (typeof diffText !== 'string' || !diffText.trim()) return [];
    const lines = diffText.split(/\r?\n/);
    const files: ParsedDiffFile[] = [];

    let currentPath = '';
    let currentHunks: Array<{
        targetStartLine: number;
        hunkLines: string[];
        lineMap: number[];
        addedLineSet: Set<number>;
    }> = [];
    let currentAdded: Array<{ lineNumber: number; text: string }> = [];
    let currentTargetLine = 0;

    const flushFile = () => {
        if (!currentPath || !/\.(?:bsl|os|1c)$/i.test(currentPath)) {
            currentPath = '';
            currentHunks = [];
            currentAdded = [];
            return;
        }
        if (currentHunks.length > 0 || currentAdded.length > 0) {
            files.push({
                filePath: currentPath,
                addedLines: currentAdded,
                hunks: currentHunks.map(h => ({
                    targetStartLine: h.targetStartLine,
                    hunkCode: h.hunkLines.join('\n'),
                    lineMap: h.lineMap,
                    addedLineSet: h.addedLineSet,
                })),
            });
        }
        currentPath = '';
        currentHunks = [];
        currentAdded = [];
    };

    for (const line of lines) {
        if (line.startsWith('diff --git ')) {
            flushFile();
            continue;
        }
        if (line.startsWith('+++ ')) {
            const rawTarget = line.slice(4).trim();
            if (rawTarget === '/dev/null') {
                currentPath = '';
            } else {
                currentPath = decodeGitQuotedPath(rawTarget);
            }
            continue;
        }
        const hunkHeader = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
        if (hunkHeader) {
            currentTargetLine = Number(hunkHeader[1]) || 1;
            currentHunks.push({
                targetStartLine: currentTargetLine,
                hunkLines: [],
                lineMap: [],
                addedLineSet: new Set<number>(),
            });
            continue;
        }
        const activeHunk = currentHunks[currentHunks.length - 1];
        if (!activeHunk || !currentPath) continue;

        if (line.startsWith('+') && !line.startsWith('+++')) {
            const content = line.slice(1);
            activeHunk.hunkLines.push(content);
            activeHunk.lineMap.push(currentTargetLine);
            activeHunk.addedLineSet.add(currentTargetLine);
            currentAdded.push({ lineNumber: currentTargetLine, text: content });
            currentTargetLine += 1;
        } else if (line.startsWith('-') && !line.startsWith('---')) {
            // Deleted lines do not advance target file line counter
        } else if (line.startsWith(' ')) {
            const content = line.slice(1);
            activeHunk.hunkLines.push(content);
            activeHunk.lineMap.push(currentTargetLine);
            currentTargetLine += 1;
        }
    }
    flushFile();
    return files;
}

export function collectWorkspaceGitDiff(
    rootPath: string,
    options: { staged?: boolean; baseRef?: string } = {}
): string {
    const realRoot = resolveJailedWorkspace(rootPath);
    const runGitDiff = (extraArgs: string[]): string => {
        const args = ['-C', realRoot, '-c', 'core.quotePath=false', 'diff', '--no-color', '--unified=3', ...extraArgs];
        try {
            return execFileSync('git', args, {
                encoding: 'utf8',
                maxBuffer: 8 * 1024 * 1024,
                timeout: 10000,
                windowsHide: true,
            });
        } catch (err: any) {
            const msg = typeof err?.message === 'string' ? err.message : 'Ошибка выполнения git diff.';
            if (/not a git repository/i.test(msg)) {
                throw new Error('Рабочая область не является Git-репозиторием.');
            }
            throw new Error(`Не удалось получить git diff: ${msg.slice(0, 200)}`);
        }
    };

    const extra: string[] = [];
    if (options.staged) {
        extra.push('--cached');
    }
    if (options.baseRef && options.baseRef.trim()) {
        const ref = options.baseRef.trim();
        if (ref.startsWith('-') || !GIT_REF_RE.test(ref)) {
            throw new Error('Некорректный baseRef для git diff.');
        }
        extra.push(ref);
    }
    let output = runGitDiff(extra);
    if (!output.trim() && !options.staged && !options.baseRef?.trim()) {
        try {
            output = runGitDiff(['--cached']);
        } catch {
            // Unstaged empty check stays empty if repo has no cached changes
        }
    }
    return output;
}

export interface GitDiffReviewOptions {
    workspacePath?: string;
    diffText?: string;
    staged?: boolean;
    baseRef?: string;
    disabledRules?: string[];
    ignoredPaths?: readonly string[];
}

function buildFilteredBslDiffText(files: readonly ParsedDiffFile[]): string {
    const blocks: string[] = [];
    for (const file of files) {
        const hunkTexts = file.hunks.map(h => `@@ -0,0 +${h.targetStartLine} @@\n${h.hunkCode}`);
        blocks.push(`--- a/${file.filePath}\n+++ b/${file.filePath}\n${hunkTexts.join('\n')}`);
    }
    return blocks.join('\n\n');
}

export function prepareFilteredGitDiffReview(params: GitDiffReviewOptions): {
    readonly review: GitDiffReviewResult;
    readonly filteredBslDiffText: string;
} {
    const rootPath = params.workspacePath?.trim() || '';
    if (rootPath) {
        resolveJailedWorkspace(rootPath);
    }
    const rawDiff = typeof params.diffText === 'string' && params.diffText.trim()
        ? params.diffText
        : rootPath
            ? collectWorkspaceGitDiff(rootPath, { staged: params.staged, baseRef: params.baseRef })
            : '';

    const teamRules = rootPath ? loadProjectCopilotRules(rootPath) : { rawRulesText: '', declarativeRules: [] };
    const disabledSet = new Set((params.disabledRules || []).map(r => r.toUpperCase()));
    const allFiles = parseUnifiedBslDiff(rawDiff)
        .filter(f => !rootPath || !isPathIgnoredForAi(f.filePath, rootPath, params.ignoredPaths));

    const issues: GitDiffReviewIssue[] = [];
    let changedLinesCount = 0;
    const seenIssueKeys = new Set<string>();

    const pushIssue = (file: string, issue: StandardIssue) => {
        if (disabledSet.has(issue.rule.toUpperCase())) return;
        const key = `${file}:${issue.line}:${issue.rule}`;
        if (seenIssueKeys.has(key)) return;
        seenIssueKeys.add(key);
        issues.push({ file, ...issue });
    };

    for (const file of allFiles) {
        changedLinesCount += file.addedLines.length;

        for (const hunk of file.hunks) {
            if (!hunk.hunkCode.trim()) continue;
            const stdIssues = StandardsChecker.auditCode(hunk.hunkCode, { disabledRules: params.disabledRules });
            for (const item of stdIssues) {
                const targetLine = hunk.lineMap[item.line - 1] ?? (hunk.targetStartLine + item.line - 1);
                if (hunk.addedLineSet.has(targetLine) || item.rule === 'ITS-LOCK-001') {
                    pushIssue(file.filePath, { ...item, line: targetLine });
                }
            }

            if (/(?:ВЫБРАТЬ|SELECT)\s+/i.test(hunk.hunkCode)) {
                const qResult = QueryBuilder.inspectQuery(hunk.hunkCode);
                for (const qi of qResult.issues) {
                    const targetLine = file.addedLines[0]?.lineNumber ?? hunk.targetStartLine;
                    pushIssue(file.filePath, {
                        line: targetLine,
                        rule: qi.code,
                        severity: qi.severity === 'error' ? 'error' : 'warning',
                        message: qi.message,
                        suggestion: qi.recommendation,
                    });
                }
            }
        }

        for (const added of file.addedLines) {
            const bounded = added.text.slice(0, 2000);
            for (const rule of teamRules.declarativeRules) {
                if (rule.pattern.test(bounded)) {
                    pushIssue(file.filePath, {
                        line: added.lineNumber,
                        rule: rule.rule,
                        severity: rule.severity,
                        message: rule.message,
                        suggestion: rule.suggestion,
                    });
                }
            }
        }
    }

    const lines: string[] = [
        `## Review Git Diff BSL (файлов: ${allFiles.length}, добавленных строк: ${changedLinesCount})`,
    ];
    if (teamRules.declarativeRules.length > 0) {
        lines.push(`- Активно правил из .1c-copilot-rules.md: **${teamRules.declarativeRules.length}**`);
    }
    if (issues.length === 0) {
        lines.push('', allFiles.length === 0 ? 'Изменений в BSL-файлах не обнаружено.' : '✓ Локальных замечаний по изменённым строкам diff не обнаружено.');
    } else {
        lines.push('', `Найдено замечаний: **${issues.length}**`, '');
        for (const iss of issues) {
            lines.push(`- **[${iss.severity.toUpperCase()}] ${iss.rule}** \`${iss.file}:${iss.line}\` — ${iss.message}`);
            if (iss.suggestion) lines.push(`  - Рекомендация: ${iss.suggestion}`);
        }
    }

    let report = lines.join('\n');
    let truncated = false;
    if (report.length > MAX_DIFF_REPORT_CHARS) {
        report = report.slice(0, MAX_DIFF_REPORT_CHARS) + '\n\n... (отчёт сокращён до 52 КБ)';
        truncated = true;
    }

    const review: GitDiffReviewResult = {
        filesReviewed: allFiles.length,
        changedLinesCount,
        customRulesCount: teamRules.declarativeRules.length,
        issuesCount: issues.length,
        issues: issues.slice(0, 120),
        report,
        teamRulesText: teamRules.rawRulesText,
        ...(truncated ? { truncated: true } : {}),
    };
    return {
        review,
        filteredBslDiffText: buildFilteredBslDiffText(allFiles),
    };
}

export function reviewGitDiff(params: GitDiffReviewOptions): GitDiffReviewResult {
    return prepareFilteredGitDiffReview(params).review;
}
