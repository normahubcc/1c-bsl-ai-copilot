import { queryExecutable, querySources } from '../../../entities/query/model/source';
import { splitQueryBatchStatements } from '../../../entities/runner/model/queryJob';
import { QueryBuilder } from '../../../queryBuilder';
import { ConfigurationMetadata, MetadataObject } from '../../../types';

export interface QueryMetadataValidationIssue {
    readonly code: 'METADATA-OBJ-001' | 'METADATA-TAB-001' | 'METADATA-FLD-001';
    readonly severity: 'error' | 'warning';
    readonly line: number;
    readonly message: string;
    readonly recommendation: string;
}

const VIRTUAL_TABLE_RESOURCE_SUFFIXES = [
    'Остаток', 'Оборот', 'Приход', 'Расход', 'НачальныйОстаток', 'КонечныйОстаток',
    'ОборотДт', 'ОборотКт', 'НачальныйОстатокДт', 'НачальныйОстатокКт',
    'КонечныйОстатокДт', 'КонечныйОстатокКт',
    'НачальныйРазвернутыйОстатокДт', 'НачальныйРазвернутыйОстатокКт',
    'КонечныйРазвернутыйОстатокДт', 'КонечныйРазвернутыйОстатокКт',
    'СуммаДт', 'СуммаКт', 'КоличествоДт', 'КоличествоКт',
];
const SUFFIXED_VIRTUAL_TABLE_NAMES = new Set([
    'остатки', 'обороты', 'остаткииобороты', 'оборотыдткт', 'баланс',
    'balance', 'turnovers', 'balanceandturnovers',
]);
const STANDARD_QUERY_ROOT_FIELDS = new Set([
    'ссылка', 'пометкаудаления', 'предопределенный', 'код', 'наименование', 'родитель', 'этогруппа', 'владелец',
    'номер', 'дата', 'проведен', 'регистратор', 'номерстроки', 'период', 'активность', 'виддвижения',
    'линк', 'счет', 'корреспонденция', 'представление',
    'ref', 'deletionmark', 'predefined', 'code', 'description', 'parent', 'isfolder', 'owner',
    'number', 'date', 'posted', 'recorder', 'linenumber', 'period', 'active', 'recordtype', 'presentation',
]);

const KIND_CANONICAL_PREFIXES: Readonly<Record<string, readonly string[]>> = {
    'справочник': ['Справочник', 'Catalog'],
    'catalog': ['Справочник', 'Catalog'],
    'документ': ['Документ', 'Document'],
    'document': ['Документ', 'Document'],
    'перечисление': ['Перечисление', 'Enum'],
    'enum': ['Перечисление', 'Enum'],
    'регистрнакопления': ['РегистрНакопления', 'AccumulationRegister'],
    'accumulationregister': ['РегистрНакопления', 'AccumulationRegister'],
    'регистрсведений': ['РегистрСведений', 'InformationRegister'],
    'informationregister': ['РегистрСведений', 'InformationRegister'],
    'регистрбухгалтерии': ['РегистрБухгалтерии', 'AccountingRegister'],
    'accountingregister': ['РегистрБухгалтерии', 'AccountingRegister'],
    'регистррасчета': ['РегистрРасчета', 'CalculationRegister'],
    'calculationregister': ['РегистрРасчета', 'CalculationRegister'],
    'плансчетов': ['ПланСчетов', 'ChartOfAccounts'],
    'chartsofaccounts': ['ПланСчетов', 'ChartOfAccounts'],
    'chartofaccounts': ['ПланСчетов', 'ChartOfAccounts'],
    'планвидовхарактеристик': ['ПланВидовХарактеристик', 'ChartOfCharacteristicTypes'],
    'chartofcharacteristictypes': ['ПланВидовХарактеристик', 'ChartOfCharacteristicTypes'],
    'планвидоврасчета': ['ПланВидовРасчета', 'ChartOfCalculationTypes'],
    'chartofcalculationtypes': ['ПланВидовРасчета', 'ChartOfCalculationTypes'],
    'планобмена': ['ПланОбмена', 'ExchangePlan'],
    'exchangeplan': ['ПланОбмена', 'ExchangePlan'],
    'бизнеспроцесс': ['БизнесПроцесс', 'BusinessProcess'],
    'businessprocess': ['БизнесПроцесс', 'BusinessProcess'],
    'задача': ['Задача', 'Task'],
    'task': ['Задача', 'Task'],
};

const VT_SUFFIX_NAMES = new Set([
    'остатки', 'обороты', 'остаткииобороты', 'срезпоследних', 'срезпервых',
    'оборотыдткт', 'движенияссубконто', 'баланс', 'balance', 'turnovers',
    'balanceandturnovers', 'slicefirst', 'slicelast', 'records', 'движения', 'субконто',
]);

function normalizeId(value: string): string {
    return String(value || '').trim().toLowerCase();
}

function findObjectInMetadata(kindToken: string, nameToken: string, objects: readonly MetadataObject[]): MetadataObject | undefined {
    const allowedPrefixes = KIND_CANONICAL_PREFIXES[normalizeId(kindToken)];
    if (!allowedPrefixes) return undefined;
    const allowedLow = new Set(allowedPrefixes.map(p => p.toLowerCase()));
    const targetName = normalizeId(nameToken);
    return objects.find(o => allowedLow.has(o.kind.toLowerCase()) && o.name.toLowerCase() === targetName);
}

/** Validate 1C query drafts against scanned project metadata objects/fields and virtual-table naming rules. */
export function validateQueryAgainstMetadata(code: string, metadata?: ConfigurationMetadata): QueryMetadataValidationIssue[] {
    if (!code || !code.trim() || !metadata || metadata.isDemoFallback || !Array.isArray(metadata.objects) || metadata.objects.length === 0) {
        return [];
    }

    const rawSources = querySources(code);
    const sources = rawSources.length > 0
        ? rawSources
        : (/^\s*(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(code) ? [{ text: code, line: 1, dynamic: false }] : []);
    if (sources.length === 0) return [];

    const issues: QueryMetadataValidationIssue[] = [];
    const seenKeys = new Set<string>();
    const addIssue = (issue: QueryMetadataValidationIssue) => {
        const key = `${issue.code}:${issue.line}:${issue.message}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        issues.push(issue);
    };

    for (const src of sources) {
        let statements: string[];
        try {
            statements = splitQueryBatchStatements(src.text);
        } catch {
            statements = [src.text];
        }

        const tempTables = new Set<string>();
        for (const stmt of statements) {
            for (const m of stmt.matchAll(/(?:ПОМЕСТИТЬ|INTO)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/gi)) {
                tempTables.add(normalizeId(m[1]));
            }
        }

        for (const stmt of statements) {
            if (/^\s*(?:УНИЧТОЖИТЬ|DROP)(?:\s|$)/i.test(stmt)) continue;

            // Map alias -> bound metadata target within this statement (run on executable query code)
            const execStmt = queryExecutable(stmt);
            const aliasMap = new Map<string, {
                obj: MetadataObject;
                tabSectionName?: string;
                virtualTableName?: string;
            }>();
            const tableNameSpans: Array<[number, number]> = [];
            const reservedClauseKeywords = new Set(['где', 'where', 'по', 'on', 'левое', 'правое', 'полное', 'внутреннее', 'left', 'right', 'full', 'inner', 'соединение', 'join', 'сгруппировать', 'group', 'упорядочить', 'order', 'итоги', 'totals', 'поместить', 'into', 'для', 'for', 'объединить', 'union', 'индексировать', 'index']);

            const tableHeadRe = /(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*(?:\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*){0,2})/gi;
            for (const match of execStmt.matchAll(tableHeadRe)) {
                const rawTable = match[1];
                const tableStart = (match.index ?? 0) + match[0].length - rawTable.length;
                tableNameSpans.push([tableStart, tableStart + rawTable.length]);

                let afterPos = tableStart + rawTable.length;
                while (afterPos < execStmt.length && /\s/.test(execStmt[afterPos])) afterPos++;
                if (execStmt[afterPos] === '(') {
                    let depth = 1;
                    afterPos++;
                    while (afterPos < execStmt.length && depth > 0) {
                        if (execStmt[afterPos] === '(') depth++;
                        else if (execStmt[afterPos] === ')') depth--;
                        afterPos++;
                    }
                    while (afterPos < execStmt.length && /\s/.test(execStmt[afterPos])) afterPos++;
                }

                let explicitAlias = '';
                const rest = execStmt.slice(afterPos);
                const explicitAsMatch = rest.match(/^(?:КАК|AS)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/i);
                if (explicitAsMatch) {
                    explicitAlias = explicitAsMatch[1];
                } else {
                    const bareAliasMatch = rest.match(/^([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/);
                    if (bareAliasMatch && !reservedClauseKeywords.has(normalizeId(bareAliasMatch[1]))) {
                        explicitAlias = bareAliasMatch[1];
                    }
                }

                const alias = normalizeId(explicitAlias || rawTable.split('.').pop() || '');
                const parts = rawTable.split('.');
                if (parts.length === 1) {
                    if (tempTables.has(normalizeId(parts[0]))) continue;
                    continue;
                }
                const kindToken = parts[0];
                const kindPrefixes = KIND_CANONICAL_PREFIXES[normalizeId(kindToken)];
                if (!kindPrefixes) continue;

                const objName = parts[1];
                const thirdPart = parts[2];
                const obj = findObjectInMetadata(kindToken, objName, metadata.objects);
                if (!obj) {
                    addIssue({
                        code: 'METADATA-OBJ-001',
                        severity: 'error',
                        line: src.line,
                        message: `Объект метаданных "${kindToken}.${objName}" не найден в конфигурации проекта.`,
                        recommendation: `Проверьте точное имя объекта "${objName}" по метаданным конфигурации.`,
                    });
                    continue;
                }

                if (thirdPart) {
                    if (VT_SUFFIX_NAMES.has(normalizeId(thirdPart))) {
                        if (alias) aliasMap.set(alias, { obj, virtualTableName: thirdPart });
                    } else {
                        const tab = obj.tabularSections?.find(ts => ts.name.toLowerCase() === normalizeId(thirdPart));
                        if (!tab) {
                            addIssue({
                                code: 'METADATA-TAB-001',
                                severity: 'error',
                                line: src.line,
                                message: `Табличная часть "${thirdPart}" не найдена у объекта "${kindToken}.${obj.name}".`,
                                recommendation: obj.tabularSections?.length
                                    ? `Доступные ТЧ ${obj.name}: ${obj.tabularSections.map(t => t.name).join(', ')}.`
                                    : `У объекта ${obj.name} нет табличной части "${thirdPart}".`,
                            });
                            continue;
                        }
                        if (alias) aliasMap.set(alias, { obj, tabSectionName: tab.name });
                    }
                } else if (alias) {
                    aliasMap.set(alias, { obj });
                }
            }

            // Check root `<Alias>.<Field>` references when the metadata object actually has scanned fields.
            if (aliasMap.size === 0) continue;
            const fieldRefRe = /(?<![А-Яа-яЁёA-Za-z0-9_.])([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g;
            for (const fMatch of execStmt.matchAll(fieldRefRe)) {
                const matchOffset = fMatch.index ?? -1;
                if (tableNameSpans.some(([s, e]) => matchOffset >= s && matchOffset < e)) continue;
                const aliasLow = normalizeId(fMatch[1]);
                const fieldName = fMatch[2];
                const fieldLow = normalizeId(fieldName);
                const binding = aliasMap.get(aliasLow);
                if (!binding || STANDARD_QUERY_ROOT_FIELDS.has(fieldLow)) continue;

                const tabSection = binding.tabSectionName
                    ? binding.obj.tabularSections?.find(ts => ts.name.toLowerCase() === normalizeId(binding.tabSectionName!))
                    : undefined;
                const knownFields = tabSection ? tabSection.fields : binding.obj.fields;
                if (!knownFields || knownFields.length === 0) continue;

                const vtLow = binding.virtualTableName ? normalizeId(binding.virtualTableName) : '';
                const requiresResourceSuffix = Boolean(vtLow && SUFFIXED_VIRTUAL_TABLE_NAMES.has(vtLow));
                const directMatch = knownFields.some(f =>
                    f.name.toLowerCase() === fieldLow && (!requiresResourceSuffix || f.role !== 'resource')
                );
                if (directMatch) continue;

                if (requiresResourceSuffix) {
                    const baseName = VIRTUAL_TABLE_RESOURCE_SUFFIXES.reduce<string | undefined>((acc, suffix) => {
                        if (acc) return acc;
                        const sLow = suffix.toLowerCase();
                        return fieldLow.endsWith(sLow) && fieldLow.length > sLow.length
                            ? fieldLow.slice(0, -sLow.length)
                            : undefined;
                    }, undefined);
                    if (baseName && knownFields.some(f => f.role === 'resource' && f.name.toLowerCase() === baseName)) {
                        continue;
                    }
                    const resourceMatch = knownFields.find(f => f.role === 'resource' && f.name.toLowerCase() === fieldLow);
                    if (resourceMatch) {
                        const hintSuffix = vtLow.includes('оборот') ? 'Оборот' : 'Остаток';
                        addIssue({
                            code: 'METADATA-FLD-001',
                            severity: 'error',
                            line: src.line,
                            message: `В виртуальной таблице "${binding.obj.name}.${binding.virtualTableName}" ресурс "${resourceMatch.name}" должен иметь суффикс (например, "${resourceMatch.name}${hintSuffix}").`,
                            recommendation: `Замените "${fMatch[1]}.${fieldName}" на "${fMatch[1]}.${resourceMatch.name}${hintSuffix}".`,
                        });
                        continue;
                    }
                }

                addIssue({
                    code: 'METADATA-FLD-001',
                    severity: 'error',
                    line: src.line,
                    message: `Реквизит/поле "${fieldName}" не найден в "${binding.obj.name}${binding.tabSectionName ? '.' + binding.tabSectionName : ''}".`,
                    recommendation: `Доступные поля: ${knownFields.slice(0, 12).map(f => f.name).join(', ')}.`,
                });
            }
        }
    }

    return issues;
}

/** Collect structural or metadata defects in a generated 1C query draft suitable for 1-step self-heal. */
export function collectSelfHealQueryIssues(code: string, metadata?: ConfigurationMetadata): string[] {
    const problems: string[] = [];
    for (const src of querySources(code)) {
        const res = QueryBuilder.inspectQuery(src.text);
        for (const issue of res.issues) {
            if (issue.severity === 'error' || issue.code === 'ITS-QUERY-002' || issue.code === 'ITS-QUERY-003') {
                problems.push(`[стр. ${src.line}] ${issue.code}: ${issue.message} (${issue.recommendation})`);
            }
        }
    }
    for (const metaIssue of validateQueryAgainstMetadata(code, metadata)) {
        problems.push(`[стр. ${metaIssue.line}] ${metaIssue.code}: ${metaIssue.message} (${metaIssue.recommendation})`);
    }
    return problems;
}

/** Build a concise focused refinement prompt for repairing a query from engine or metadata diagnostics. */
export function buildQuerySelfHealPrompt(issuesOrEngineError: string): string {
    return [
        'Исправь BSL-код и текст запроса 1С по конкретной ошибке / замечаниям проверки ниже.',
        'Сохрани бизнес-логику, параметры и общую структуру пакета с временными таблицами.',
        'Верни ТОЛЬКО исправленный полный BSL-код без Markdown.',
        '',
        'Ошибки / замечания для исправления:',
        issuesOrEngineError.trim().slice(0, 4000),
    ].join('\n');
}
