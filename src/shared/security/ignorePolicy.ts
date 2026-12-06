import * as fs from 'node:fs';
import * as path from 'node:path';

const IGNORE_FILES = ['.normahubignore', '.copilotignore'] as const;
const MAX_IGNORE_FILE_BYTES = 128 * 1024;

interface CompiledIgnoreRule {
    readonly negated: boolean;
    readonly dirOnly: boolean;
    readonly anchored: boolean;
    readonly hasSlash: boolean;
    readonly regex: RegExp;
}

interface IgnoreCacheEntry {
    readonly revision: string;
    readonly extraKey: string;
    readonly rules: readonly CompiledIgnoreRule[];
}

const ignoreCache = new Map<string, IgnoreCacheEntry>();

function toPosixPath(value: string): string {
    return value.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function escapeRegexChar(ch: string): string {
    return /[.*+?^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}

function globToRegexSource(pattern: string): string {
    let out = '';
    let i = 0;
    while (i < pattern.length) {
        const ch = pattern[i];
        if (ch === '*') {
            if (pattern[i + 1] === '*') {
                if (pattern[i + 2] === '/') {
                    out += '(?:.*/)?';
                    i += 3;
                } else {
                    out += '.*';
                    i += 2;
                }
            } else {
                out += '[^/]*';
                i += 1;
            }
            continue;
        }
        if (ch === '?') {
            out += '[^/]';
            i += 1;
            continue;
        }
        if (ch === '[') {
            const closeIdx = pattern.indexOf(']', i + 1);
            if (closeIdx > i + 1 && !pattern.slice(i + 1, closeIdx).includes('/')) {
                let inner = pattern.slice(i + 1, closeIdx);
                if (inner.startsWith('!')) inner = `^${inner.slice(1)}`;
                out += `[${inner}]`;
                i = closeIdx + 1;
                continue;
            }
        }
        out += escapeRegexChar(ch);
        i += 1;
    }
    return out;
}

export function compileIgnorePatterns(lines: readonly string[]): CompiledIgnoreRule[] {
    const compiled: CompiledIgnoreRule[] = [];
    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        let body = trimmed;
        let negated = false;
        if (body.startsWith('!')) {
            negated = true;
            body = body.slice(1).trim();
        }
        if (!body) continue;
        const dirOnly = body.endsWith('/');
        if (dirOnly) {
            body = body.replace(/\/+$/, '');
        }
        const anchored = body.startsWith('/');
        body = toPosixPath(body);
        if (!body) continue;
        const hasSlash = body.includes('/');
        const globSrc = globToRegexSource(body);
        const suffix = dirOnly ? '/.*$' : '(?:/.*)?$';
        const prefix = anchored || hasSlash ? '^' : '(?:^|.*/)';
        const regex = new RegExp(`${prefix}${globSrc}${suffix}`, 'i');
        compiled.push({ negated, dirOnly, anchored, hasSlash, regex });
    }
    return compiled;
}

function isPathInsideRoot(realRoot: string, realTarget: string): boolean {
    const rel = path.relative(realRoot, realTarget);
    return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !rel.startsWith('../'));
}

function resolveClosestExistingRealPath(targetAbsPath: string): string {
    let cursor = targetAbsPath;
    const missingParts: string[] = [];
    while (true) {
        try {
            const resolved = fs.realpathSync(cursor);
            return missingParts.length ? path.join(resolved, ...missingParts.reverse()) : resolved;
        } catch {
            const parent = path.dirname(cursor);
            if (parent === cursor) return targetAbsPath;
            missingParts.push(path.basename(cursor));
            cursor = parent;
        }
    }
}

function readWorkspaceIgnoreFiles(rootPath: string): { revision: string; lines: string[] } {
    if (!rootPath) {
        return { revision: '', lines: [] };
    }
    let realRoot: string;
    try {
        realRoot = fs.realpathSync(path.resolve(rootPath));
    } catch {
        return { revision: '', lines: [] };
    }

    const revParts: string[] = [];
    const lines: string[] = [];
    for (const fileName of IGNORE_FILES) {
        const candidate = path.join(realRoot, fileName);
        try {
            const st = fs.lstatSync(candidate);
            const realFile = fs.realpathSync(candidate);
            if (!isPathInsideRoot(realRoot, realFile) || !st.isFile() || st.size > MAX_IGNORE_FILE_BYTES) {
                revParts.push(`${fileName}:skip`);
                continue;
            }
            const realStat = st.isSymbolicLink() ? fs.statSync(realFile) : st;
            revParts.push(`${fileName}:${realStat.mtimeMs}:${realStat.size}`);
            const text = fs.readFileSync(realFile, 'utf8').replace(/^\uFEFF/, '');
            lines.push(...text.split(/\r?\n/));
        } catch {
            revParts.push(`${fileName}:missing`);
        }
    }
    return { revision: revParts.join('|'), lines };
}

function normalizeCandidatePath(filePathOrUri: string, rootPath?: string): { relative: string; resolved: string } {
    let raw = String(filePathOrUri || '').trim();
    if (!raw) return { relative: '', resolved: '' };
    if (/^file:\/\//i.test(raw)) {
        try {
            raw = new URL(raw).pathname;
            if (/^\/[A-Za-z]:\//.test(raw)) {
                raw = raw.slice(1);
            }
            raw = decodeURIComponent(raw);
        } catch {
            raw = raw.replace(/^file:\/\//i, '');
        }
    }
    const resolved = path.isAbsolute(raw)
        ? resolveClosestExistingRealPath(path.resolve(raw))
        : (rootPath ? resolveClosestExistingRealPath(path.resolve(rootPath, raw)) : raw);
    if (rootPath) {
        const realRoot = resolveClosestExistingRealPath(path.resolve(rootPath));
        if (isPathInsideRoot(realRoot, resolved)) {
            return { relative: toPosixPath(path.relative(realRoot, resolved)), resolved };
        }
        const absRoot = path.resolve(rootPath);
        if (path.isAbsolute(raw)) {
            const rawAbs = path.resolve(raw);
            if (isPathInsideRoot(absRoot, rawAbs)) {
                return { relative: toPosixPath(path.relative(absRoot, rawAbs)), resolved };
            }
        }
    }
    return { relative: toPosixPath(raw), resolved };
}

export function loadIgnoreRules(rootPath: string, extraPatterns: readonly string[] = []): readonly CompiledIgnoreRule[] {
    const normalizedRoot = rootPath ? path.resolve(rootPath) : '';
    const extraClean = extraPatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    const extraKey = JSON.stringify(extraClean);
    const { revision, lines } = normalizedRoot ? readWorkspaceIgnoreFiles(normalizedRoot) : { revision: '', lines: [] };
    const cacheKey = normalizedRoot || '__global__';
    const cached = ignoreCache.get(cacheKey);
    if (cached && cached.revision === revision && cached.extraKey === extraKey) {
        return cached.rules;
    }
    const rules = compileIgnorePatterns([...lines, ...extraClean]);
    ignoreCache.set(cacheKey, { revision, extraKey, rules });
    return rules;
}

export function isPathIgnoredForAi(
    filePathOrUri: string,
    rootPath?: string,
    extraPatterns: readonly string[] = []
): boolean {
    if (!filePathOrUri || typeof filePathOrUri !== 'string') {
        return false;
    }
    const rules = loadIgnoreRules(rootPath || '', extraPatterns);
    if (rules.length === 0) {
        return false;
    }
    const { relative } = normalizeCandidatePath(filePathOrUri, rootPath);
    if (!relative) {
        return false;
    }
    let ignored = false;
    for (const rule of rules) {
        if (rule.regex.test(relative)) {
            ignored = !rule.negated;
        }
    }
    return ignored;
}

export function assertAllowedMcpPath(targetPath: string, workspaceRootPath?: string): string {
    if (!targetPath || targetPath.includes('\0') || /^\\\\|^\/\//.test(targetPath.trim())) {
        throw new Error('Доступ запрещён Path-Jail: недопустимый путь к файлу.');
    }
    const baseRoot = typeof workspaceRootPath === 'string' && workspaceRootPath.trim()
        ? workspaceRootPath.trim()
        : undefined;
    if (baseRoot && (baseRoot.includes('\0') || /^\\\\|^\/\//.test(baseRoot))) {
        throw new Error('Доступ запрещён Path-Jail: недопустимая рабочая область.');
    }
    const resolvedInput = baseRoot && !path.isAbsolute(targetPath)
        ? path.resolve(baseRoot, targetPath)
        : path.resolve(targetPath);
    const realTarget = resolveClosestExistingRealPath(resolvedInput);
    if (baseRoot) {
        const realRoot = resolveClosestExistingRealPath(path.resolve(baseRoot));
        if (!isPathInsideRoot(realRoot, realTarget)) {
            throw new Error('Доступ запрещён Path-Jail: путь выходит за пределы рабочей области.');
        }
    }
    const allowedEnv = process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim();
    if (allowedEnv) {
        const realAllowed = resolveClosestExistingRealPath(path.resolve(allowedEnv));
        if (!isPathInsideRoot(realAllowed, realTarget)) {
            throw new Error('Доступ запрещён Path-Jail: путь выходит за пределы рабочей области.');
        }
    }
    return realTarget;
}

export function assertInsideWorkspace(targetPath: string, workspaceRootPath: string): string {
    if (!workspaceRootPath || workspaceRootPath.includes('\0') || /^\\\\|^\/\//.test(workspaceRootPath.trim())) {
        throw new Error('Доступ запрещён Path-Jail: недопустимая рабочая область.');
    }
    return assertAllowedMcpPath(targetPath, workspaceRootPath);
}

export function clearIgnorePolicyCache(rootPath?: string): void {
    if (rootPath) {
        ignoreCache.delete(path.resolve(rootPath));
    } else {
        ignoreCache.clear();
    }
}
