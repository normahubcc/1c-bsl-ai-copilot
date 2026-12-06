import { StandardsChecker } from '../../../standardsChecker';
import { QueryBuilder } from '../../../queryBuilder';
import { ExtensionGenerator, ExtensionDirective, ExtensionMethodOptions } from '../../../extensionGenerator';
import { BDDGenerator } from '../../../bddGenerator';
import { parseVanessaSteps } from '../../bdd/model/steps';
import { BSPHelper } from '../../../bspHelper';
import { MetadataScanner } from '../../../metadataScanner';
import { LogCfgPreset, TechLogAnalyzer } from '../../../techLogAnalyzer';
import { MetadataObject } from '../../../types';
import { reviewGitDiff } from '../../../features/git-review/model/gitDiffReviewer';
import { formatGitDiffAsGitLabCodeQuality, formatGitDiffAsJunitXml, formatGitDiffAsSarif } from '../../../features/git-review/model/ciReportFormatters';
import { inspectSkdSchema } from '../../../features/skd/model/skdInspector';
import { generateSkdSchemaXml } from '../../../features/skd/model/skdGenerator';
import { inspectManagedForm } from '../../../features/managed-forms/model/formInspector';
import { auditCfeProjectUpgrade } from '../../../features/cfe/model/cfeProjectUpgrade';
import { generateModulePassport } from '../../../features/module-passport/model/modulePassport';
import { generateYAxUnitTest } from '../../../features/yaxunit/model/yaxunitGenerator';

const MAX_METADATA_JSON_CHARS = 55_000;
const DEFAULT_METADATA_LIMIT = 100;
const MAX_METADATA_LIMIT = 250;

function splitCamelCase(value: string): string {
    return value
        .replace(/([а-яёa-z])([А-ЯЁA-Z])/g, '$1 $2')
        .replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, '$1 $2');
}

function toCompactMetadataObject(obj: MetadataObject) {
    return {
        kind: obj.kind,
        name: obj.name,
        ...(obj.synonym ? { synonym: obj.synonym } : {}),
        ...(obj.registerType ? { registerType: obj.registerType } : {}),
        fieldsCount: obj.fields?.length ?? 0,
        tabularSectionsCount: obj.tabularSections?.length ?? 0
    };
}

/** Shared by MCP and the Python Sidecar bridge. No IDE or cloud dependency. */
export async function executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('arguments должен быть объектом.');
    const text = (key: string, required = true): string => {
        const value = args[key];
        if ((value === undefined || value === null) && !required) return '';
        if (typeof value !== 'string' || (required && !value.trim())) throw new Error(`Укажите ${key}.`);
        if (value.length > 500000) throw new Error(`${key}: максимум 500000 символов.`);
        return value;
    };
    const strings = (key: string, required = false): string[] => {
        const value = args[key];
        if ((value === undefined || value === null) && !required) return [];
        if (!Array.isArray(value) || value.some(v => typeof v !== 'string' || v.length > 50000) || value.length > 100) throw new Error(`${key} должен быть массивом строк (до 100 элементов, до 50000 символов).`);
        return value;
    };
    const boolean = (key: string, fallback: boolean): boolean => {
        const value = args[key];
        if (value === undefined || value === null) return fallback;
        if (typeof value !== 'boolean') throw new Error(`${key} должен быть логическим значением.`);
        return value;
    };
    const integer = (key: string, fallback: number, min: number, max?: number): number => {
        const value = args[key];
        if (value === undefined || value === null) return fallback;
        if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
            throw new Error(`${key} должен быть целым числом >= ${min}.`);
        }
        return max !== undefined ? Math.min(max, value) : value;
    };
    switch (name) {
        case '1c_audit_standards': {
            const issues = StandardsChecker.auditCode(text('code'), {disabledRules:strings('disabledRules')});
            return { issuesCount: issues.length, issues, report: StandardsChecker.formatAuditReport(issues) };
        }
        case '1c_build_batch_query': {
            const root = text('workspacePath', false);
            const metadata = root ? await MetadataScanner.scanWorkspace(root) : undefined;
            return { queryCode: QueryBuilder.generateBatchQuery({ entityName: text('entityName'), tabularSection: text('tabularSection'), registerName: text('registerName'), fields: strings('fields', true), registerType: (text('registerType', false) || 'Остатки') as 'Остатки', includeScaffolding: boolean('includeScaffolding', true), sourceMode:(text('sourceMode', false) || 'document') as 'document' | 'table', metadata }) };
        }
        case '1c_inspect_query': return QueryBuilder.inspectQuery(text('queryText'));
        case '1c_refactor_query': return QueryBuilder.refactorQuery(text('rawQuery'));
        case '1c_generate_extension': {
            const rawCompDir = text('compilationDirective', false);
            const allowedCompDirs = ['&НаКлиенте', '&НаСервере', '&НаКлиентеНаСервереБезКонтекста', '&НаСервереБезКонтекста'] as const;
            if (rawCompDir && !allowedCompDirs.includes(rawCompDir as typeof allowedCompDirs[number])) {
                throw new Error('compilationDirective должен быть &НаКлиенте, &НаСервере, &НаКлиентеНаСервереБезКонтекста или &НаСервереБезКонтекста.');
            }
            return {
                code: ExtensionGenerator.generateInterceptor({
                    targetMethod: text('targetMethod'),
                    directive: text('directive') as ExtensionDirective,
                    moduleType: (text('moduleType', false) || 'МодульОбъекта') as 'МодульОбъекта',
                    isFunction: boolean('isFunction', false),
                    parameters: strings('parameters'),
                    compilationDirective: (rawCompDir || undefined) as ExtensionMethodOptions['compilationDirective'],
                    customLogic: text('customLogic', false) || undefined,
                    originalMethodCode: text('originalMethodCode', false) || undefined,
                    removeSnippet: text('removeSnippet', false) || undefined,
                    insertAfterSnippet: text('insertAfterSnippet', false) || undefined,
                })
            };
        }
        case '1c_bsp_search': {
            const rawQuery = text('query', false);
            const root = text('workspacePath', false);
            const metadata = root ? await MetadataScanner.scanWorkspace(root) : undefined;
            return BSPHelper.searchMethods(rawQuery, metadata);
        }
        case '1c_scan_metadata': {
            const root = text('workspacePath');
            const offset = integer('offset', 0, 0);
            const limit = integer('limit', DEFAULT_METADATA_LIMIT, 1, MAX_METADATA_LIMIT);
            const kindFilter = text('kind', false).trim().toLowerCase();
            const queryTokens = text('query', false).trim().toLowerCase().split(/\s+/).filter(Boolean);
            const compact = boolean('compact', true);

            if (boolean('forceRefresh', false)) {
                MetadataScanner.clearCache(root);
            }
            const metadata = await MetadataScanner.scanWorkspace(root);

            const filtered = metadata.objects.filter(obj => {
                if (kindFilter && obj.kind.toLowerCase() !== kindFilter) return false;
                if (queryTokens.length === 0) return true;
                const rawObjText = `${obj.kind} ${obj.name} ${obj.synonym || ''}`;
                const haystack = `${rawObjText} ${splitCamelCase(rawObjText)}`.toLowerCase();
                return queryTokens.every(token => haystack.includes(token));
            });

            const totalObjects = filtered.length;
            const pageRaw = filtered.slice(offset, offset + limit);
            let pageObjects: unknown[] = compact ? pageRaw.map(toCompactMetadataObject) : pageRaw.slice();
            let summary = MetadataScanner.formatForPrompt({ ...metadata, objects: pageRaw });
            if (summary.length > 4000) {
                summary = summary.slice(0, 4000) + '\n// ...';
            }

            const buildPayload = (items: unknown[], currentSummary: string, isTruncated: boolean) => {
                const returnedCount = items.length;
                const hasMore = offset + returnedCount < totalObjects;
                return {
                    configName: metadata.name,
                    version: metadata.version,
                    objectsCount: totalObjects,
                    totalObjects,
                    returnedCount,
                    offset,
                    limit,
                    hasMore,
                    nextOffset: hasMore ? offset + returnedCount : null,
                    truncated: isTruncated,
                    compact,
                    objects: items,
                    isDemoFallback: false,
                    summary: currentSummary
                };
            };

            let truncated = false;
            let payload = buildPayload(pageObjects, summary, truncated);
            if (JSON.stringify(payload, null, 2).length > MAX_METADATA_JSON_CHARS) {
                truncated = true;
                summary = '';
                payload = buildPayload(pageObjects, summary, truncated);
            }

            if (JSON.stringify(payload, null, 2).length > MAX_METADATA_JSON_CHARS && pageObjects.length > 0) {
                truncated = true;
                let low = 0;
                let high = pageObjects.length;
                while (low < high) {
                    const mid = Math.ceil((low + high) / 2);
                    const candidate = buildPayload(pageObjects.slice(0, mid), summary, true);
                    if (JSON.stringify(candidate, null, 2).length <= MAX_METADATA_JSON_CHARS) {
                        low = mid;
                    } else {
                        high = mid - 1;
                    }
                }
                if (low === 0 && pageRaw.length > 0) {
                    const compactSingle = buildPayload([toCompactMetadataObject(pageRaw[0])], summary, true);
                    payload = JSON.stringify(compactSingle, null, 2).length <= MAX_METADATA_JSON_CHARS
                        ? compactSingle
                        : buildPayload([], summary, true);
                } else {
                    pageObjects = pageObjects.slice(0, low);
                    payload = buildPayload(pageObjects, summary, true);
                }
            }

            return payload;
        }
        case '1c_generate_bdd_feature': {
            const entity = text('entityName', false), prompt = text('prompt', false);
            const spec = BDDGenerator.generateDocumentScenario(entity || prompt, text('tabularSection', false), text('registerName', false));
            if (prompt) spec.scenarios[0].description = [spec.scenarios[0].description, prompt].filter(Boolean).join('\n');
            spec.scenarios[0].steps = parseVanessaSteps(text('stepsText', false));
            const stepCount = spec.scenarios[0].steps.length;
            return { feature: BDDGenerator.generateFeature(spec), draft: true, stepCount, executionVerified:false, status:stepCount ? 'steps-unverified' : 'requirements-only' };
        }
        case '1c_analyze_tech_log': {
            const logPath = text('logPath', false);
            const topN = integer('topN', 5, 1, 20);
            if (logPath) {
                const workspacePath = text('workspacePath', false) || undefined;
                if (!workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
                    throw new Error('Для чтения logPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.');
                }
                return TechLogAnalyzer.analyzeLogPath(logPath, { workspacePath, topN });
            }
            const rawLog = text('rawLog');
            const events = TechLogAnalyzer.parseLog(rawLog);
            const diagnoses = TechLogAnalyzer.diagnose(events);
            const lockGraph = TechLogAnalyzer.buildLockWaitGraph(events);
            const topOffenders = TechLogAnalyzer.summarizeTopOffenders(events, topN);
            const report = lockGraph.edgesCount > 0 || events.length > 1
                ? TechLogAnalyzer.formatExtendedReport(diagnoses, events.length, { lockGraph, topOffenders })
                : TechLogAnalyzer.formatReport(diagnoses, events.length);
            return { eventsFound: events.length, diagnosesCount: diagnoses.length, diagnoses, lockGraph, topOffenders, report };
        }
        case '1c_review_git_diff': {
            const workspacePath = text('workspacePath', false);
            const diffText = text('diffText', false);
            if (!workspacePath.trim() && !diffText.trim()) {
                throw new Error('Укажите workspacePath или diffText.');
            }
            const staged = boolean('staged', false);
            const baseRef = text('baseRef', false) || undefined;
            const disabledRules = strings('disabledRules');
            const outputFormat = (text('outputFormat', false) || 'markdown').toLowerCase();
            if (!['markdown', 'sarif', 'gitlab', 'junit'].includes(outputFormat)) {
                throw new Error('outputFormat должен быть markdown, sarif, gitlab или junit.');
            }
            const review = reviewGitDiff({ workspacePath: workspacePath || undefined, diffText: diffText || undefined, staged, baseRef, disabledRules });
            if (outputFormat === 'sarif') {
                const sarif = formatGitDiffAsSarif(review);
                return { ...review, outputFormat: 'sarif', sarif, report: JSON.stringify(sarif, null, 2) };
            }
            if (outputFormat === 'gitlab') {
                const gitlabCodeQuality = formatGitDiffAsGitLabCodeQuality(review);
                return { ...review, outputFormat: 'gitlab', gitlabCodeQuality, report: JSON.stringify(gitlabCodeQuality, null, 2) };
            }
            if (outputFormat === 'junit') {
                const junitXml = formatGitDiffAsJunitXml(review);
                return { ...review, outputFormat: 'junit', junitXml, report: junitXml };
            }
            return review;
        }
        case '1c_inspect_skd': {
            const schemaPath = text('schemaPath', false) || undefined;
            const workspacePath = text('workspacePath', false) || undefined;
            if (schemaPath && !workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
                throw new Error('Для чтения schemaPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.');
            }
            return inspectSkdSchema({
                schemaXml: text('schemaXml', false) || undefined,
                schemaPath,
                workspacePath,
            });
        }
        case '1c_generate_skd':
            return generateSkdSchemaXml({
                queryText: text('queryText'),
                title: text('title', false) || undefined,
                resources: strings('resources'),
            });
        case '1c_inspect_managed_form': {
            const formPath = text('formPath', false) || undefined;
            const workspacePath = text('workspacePath', false) || undefined;
            if (formPath && !workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
                throw new Error('Для чтения formPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.');
            }
            return inspectManagedForm({
                formXml: text('formXml', false) || undefined,
                formPath,
                moduleCode: text('moduleCode', false) || undefined,
                workspacePath,
            });
        }
        case '1c_audit_cfe_project_upgrade':
            return auditCfeProjectUpgrade({
                extensionRootPath: text('extensionRootPath'),
                newVendorRootPath: text('newVendorRootPath'),
                oldVendorRootPath: text('oldVendorRootPath', false) || undefined,
                workspacePath: text('workspacePath', false) || undefined,
            });
        case '1c_generate_module_passport': {
            const root = text('workspacePath', false);
            const metadata = root ? await MetadataScanner.scanWorkspace(root) : undefined;
            return generateModulePassport({
                code: text('code'),
                moduleName: text('moduleName', false) || undefined,
                metadata,
            });
        }
        case '1c_generate_yaxunit':
            return generateYAxUnitTest({
                code: text('code'),
                targetMethod: text('targetMethod', false) || undefined,
                moduleName: text('moduleName', false) || undefined,
                isObjectModule: boolean('isObjectModule', false),
            });
        case '1c_analyze_cfe_upgrade':
            return ExtensionGenerator.analyzeUpgradeConflicts({
                extensionModuleCode: text('extensionModuleCode'),
                newVendorModuleCode: text('newVendorModuleCode'),
                oldVendorModuleCode: text('oldVendorModuleCode', false) || undefined,
            });
        case '1c_generate_logcfg': {
            const preset = (text('preset', false) || 'full_incident') as LogCfgPreset;
            if (!['locks', 'slow_sql', 'exceptions', 'full_incident'].includes(preset)) {
                throw new Error('preset должен быть locks, slow_sql, exceptions или full_incident.');
            }
            return {
                preset,
                xml: TechLogAnalyzer.generateLogCfgXml({
                    preset,
                    logDir: text('logDir', false) || undefined,
                    historyHours: integer('historyHours', 24, 1, 168),
                    slowSqlMs: integer('slowSqlMs', 1000, 100, 600000),
                }),
            };
        }
        default: throw new Error(`Неизвестный инструмент: ${name}`);
    }
}
