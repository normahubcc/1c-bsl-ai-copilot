import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertAllowedMcpPath } from '../../../shared/security/ignorePolicy';
import { analyzeCfeUpgradeConflicts, CfeUpgradeConflict, extractAllBslMethods } from './cfeToolkit';

const MAX_CFE_BSL_MODULES = 2000;
const MAX_MODULE_BYTES = 4 * 1024 * 1024;
const MAX_CFE_WALK_DEPTH = 16;
const MAX_CFE_VISITED_DIRS = 5000;
const MAX_CFE_TOTAL_READ_BYTES = 64 * 1024 * 1024;

export interface CfeProjectModuleFinding {
    readonly relativePath: string;
    readonly vendorRelativePath: string;
    readonly interceptorsCount: number;
    readonly status: 'clean' | 'warnings' | 'conflicts' | 'missing_vendor_module';
    readonly issues: readonly (CfeUpgradeConflict | {
        readonly code: 'CFE-PRJ-001';
        readonly severity: 'critical';
        readonly line: number;
        readonly message: string;
        readonly recommendation: string;
    })[];
}

export interface CfeProjectUpgradeReport {
    readonly modulesScanned: number;
    readonly modulesWithInterceptors: number;
    readonly affectedModulesCount: number;
    readonly criticalCount: number;
    readonly warningCount: number;
    readonly status: 'clean' | 'warnings' | 'conflicts';
    readonly modules: CfeProjectModuleFinding[];
    readonly report: string;
}

function collectBslRelativePaths(rootDir: string): string[] {
    const out: string[] = [];
    const stack: Array<{ relDir: string; depth: number }> = [{ relDir: '', depth: 0 }];
    let visitedDirs = 0;
    while (stack.length > 0 && out.length < MAX_CFE_BSL_MODULES && visitedDirs < MAX_CFE_VISITED_DIRS) {
        const { relDir, depth } = stack.pop()!;
        visitedDirs += 1;
        const absDir = relDir ? path.join(rootDir, relDir) : rootDir;
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(absDir, { withFileTypes: true });
        } catch {
            continue;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            const relChild = relDir ? path.join(relDir, entry.name) : entry.name;
            if (entry.isSymbolicLink()) continue;
            if (entry.isDirectory()) {
                if (entry.name === '.git' || entry.name === 'node_modules' || depth >= MAX_CFE_WALK_DEPTH) continue;
                stack.push({ relDir: relChild, depth: depth + 1 });
            } else if (entry.isFile() && /\.(?:bsl|os)$/i.test(entry.name)) {
                out.push(relChild);
                if (out.length >= MAX_CFE_BSL_MODULES) break;
            }
        }
    }
    return out;
}

function resolveMatchingVendorModule(
    extRelPath: string,
    vendorRoot: string
): { vendorPath: string; relativePath: string } | undefined {
    const norm = extRelPath.replace(/\\/g, '/');
    const candidates = new Set<string>([norm]);

    // Strip optional container prefixes like src/cfe/<ExtName>/ or Extensions/<ExtName>/ or cf/
    const strippedCfe = norm.replace(/^(?:src\/)?(?:cfe|extensions|расширения)\/[^/]+\//i, '');
    candidates.add(strippedCfe);
    candidates.add(norm.replace(/^src\//i, ''));
    candidates.add(path.posix.join('src', strippedCfe));
    candidates.add(path.posix.join('src', 'cf', strippedCfe));
    candidates.add(path.posix.join('cf', strippedCfe));

    for (const rel of candidates) {
        const candidateAbs = path.resolve(vendorRoot, rel);
        const relCheck = path.relative(vendorRoot, candidateAbs);
        if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;
        try {
            const st = fs.lstatSync(candidateAbs);
            if (st.isSymbolicLink()) continue;
            if (st.isFile() && st.size <= MAX_MODULE_BYTES) {
                const realFile = fs.realpathSync(candidateAbs);
                const realCheck = path.relative(vendorRoot, realFile);
                if (!realCheck.startsWith('..') && !path.isAbsolute(realCheck)) {
                    return { vendorPath: realFile, relativePath: rel };
                }
            }
        } catch {
            // Try next layout candidate.
        }
    }
    return undefined;
}

/**
 * Audit an entire 1C:Enterprise `.CFE` extension directory against an updated vendor configuration dump.
 */
export function auditCfeProjectUpgrade(input: {
    extensionRootPath: string;
    newVendorRootPath: string;
    oldVendorRootPath?: string;
    workspacePath?: string;
}): CfeProjectUpgradeReport {
    const baseRoot = input.workspacePath?.trim() || undefined;
    const extRoot = assertAllowedMcpPath(input.extensionRootPath, baseRoot);
    const newVendorRoot = assertAllowedMcpPath(input.newVendorRootPath, baseRoot);
    const oldVendorRoot = input.oldVendorRootPath?.trim()
        ? assertAllowedMcpPath(input.oldVendorRootPath, baseRoot)
        : undefined;

    if (!fs.statSync(extRoot).isDirectory()) {
        throw new Error('extensionRootPath должен указывать на папку выгрузки расширения (.CFE).');
    }
    if (!fs.statSync(newVendorRoot).isDirectory()) {
        throw new Error('newVendorRootPath должен указывать на папку выгрузки нового релиза типовой конфигурации.');
    }

    const bslRelFiles = collectBslRelativePaths(extRoot);
    const findings: CfeProjectModuleFinding[] = [];
    let modulesWithInterceptors = 0;
    let criticalCount = 0;
    let warningCount = 0;
    let totalBytesRead = 0;

    for (const rel of bslRelFiles) {
        if (totalBytesRead >= MAX_CFE_TOTAL_READ_BYTES) break;
        const absExt = path.join(extRoot, rel);
        let stats: fs.Stats;
        try {
            stats = fs.statSync(absExt);
        } catch {
            continue;
        }
        if (!stats.isFile() || stats.size > MAX_MODULE_BYTES) continue;
        if (totalBytesRead + stats.size > MAX_CFE_TOTAL_READ_BYTES) break;

        totalBytesRead += stats.size;
        const extCode = fs.readFileSync(absExt, 'utf8');
        const extInterceptors = extractAllBslMethods(extCode).filter(m => Boolean(m.extensionAnnotation));
        if (extInterceptors.length === 0) continue;
        modulesWithInterceptors += 1;

        const matchedNew = resolveMatchingVendorModule(rel, newVendorRoot);
        if (!matchedNew) {
            criticalCount += 1;
            findings.push({
                relativePath: rel.replace(/\\/g, '/'),
                vendorRelativePath: rel.replace(/\\/g, '/'),
                interceptorsCount: extInterceptors.length,
                status: 'missing_vendor_module',
                issues: [{
                    code: 'CFE-PRJ-001',
                    severity: 'critical',
                    line: 1,
                    message: `Заимствованный модуль "${rel}" отсутствует в новом релизе конфигурации поставщика.`,
                    recommendation: 'Проверьте, был ли модуль удалён или переименован поставщиком, и перенесите перехваты вручную.',
                }],
            });
            continue;
        }

        const newVendorCode = fs.readFileSync(matchedNew.vendorPath, 'utf8');
        totalBytesRead += Buffer.byteLength(newVendorCode, 'utf8');
        const matchedOld = oldVendorRoot ? resolveMatchingVendorModule(rel, oldVendorRoot) : undefined;
        const oldVendorCode = matchedOld ? fs.readFileSync(matchedOld.vendorPath, 'utf8') : undefined;
        if (oldVendorCode) totalBytesRead += Buffer.byteLength(oldVendorCode, 'utf8');
        const single = analyzeCfeUpgradeConflicts({
            extensionModuleCode: extCode,
            newVendorModuleCode: newVendorCode,
            oldVendorModuleCode: oldVendorCode,
        });

        criticalCount += single.criticalCount;
        warningCount += single.warningCount;
        if (single.conflictsCount > 0) {
            findings.push({
                relativePath: rel.replace(/\\/g, '/'),
                vendorRelativePath: matchedNew.relativePath,
                interceptorsCount: single.interceptorsCount,
                status: single.status,
                issues: single.conflicts,
            });
        }
    }

    const status: CfeProjectUpgradeReport['status'] = criticalCount > 0 ? 'conflicts' : warningCount > 0 ? 'warnings' : 'clean';
    const reportLines: string[] = [
        '## Пакетный аудит расширения CFE при обновлении конфигурации',
        `BSL-модулей в расширении: **${bslRelFiles.length}**, с перехватами (&Вместо/&Перед/&После/&ИзменениеИКонтроль): **${modulesWithInterceptors}**.`,
        `Затронуто модулей с расхождениями: **${findings.length}** (критичных: **${criticalCount}**, предупреждений: **${warningCount}**).`,
        '',
    ];

    if (findings.length === 0) {
        reportLines.push('Конфликтов перехватов между расширением и новым релизом типовой конфигурации не выявлено.');
    } else {
        for (const mod of findings.slice(0, 80)) {
            reportLines.push(`### \`${mod.relativePath}\` (${mod.interceptorsCount} перехватов)`);
            for (const iss of mod.issues) {
                const tag = iss.severity === 'critical' ? '[КРИТИЧНО]' : '[ВНИМАНИЕ]';
                reportLines.push(`- **${tag} ${iss.code}** (стр. ${iss.line}): ${iss.message}`);
                reportLines.push(`  - Рекомендация: ${iss.recommendation}`);
            }
            reportLines.push('');
        }
        if (findings.length > 80) {
            reportLines.push(`_Показано 80 из ${findings.length} затронутых модулей._`);
        }
    }

    return {
        modulesScanned: bslRelFiles.length,
        modulesWithInterceptors,
        affectedModulesCount: findings.length,
        criticalCount,
        warningCount,
        status,
        modules: findings,
        report: reportLines.join('\n'),
    };
}
