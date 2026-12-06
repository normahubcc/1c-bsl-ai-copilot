import { ConfigurationMetadata, MetadataObject } from '../../types';

export interface MetadataRagQuery {
    readonly intent?: string;
    readonly codeWindow?: string;
    readonly referencedMetadata?: readonly string[];
    readonly moduleIdentity?: string;
    readonly maxFullObjects?: number;
}

const TOKEN_STOPWORDS = new Set([
    'для', 'или', 'как', 'при', 'без', 'под', 'над', 'что', 'это', 'все', 'или', 'если', 'тогда',
    'иначе', 'цикл', 'пока', 'новый', 'возврат', 'значение', 'функция', 'процедура', 'конец',
    'запрос', 'выбрать', 'из', 'где', 'по', 'левое', 'соединение', 'поместить', 'таблица',
    'the', 'for', 'and', 'with', 'from', 'select', 'where', 'left', 'join', 'new', 'return',
]);

function stemRussianToken(token: string): string {
    const clean = token.toLowerCase();
    if (clean.length < 4 || !/[а-яё]/i.test(clean)) return clean;
    return clean.replace(/(?:ами|ями|ого|его|ому|ему|ыми|ими|иев|иях|иям|ов|ев|ей|ам|ям|ах|ях|ом|ем|ую|юю|ая|яя|ое|ее|ые|ие|ий|ый|а|я|ы|и|у|ю|е|о)$/, (suffix, offset) => (offset >= 3 ? '' : suffix));
}

function splitIdentifierTerms(text: string): string[] {
    if (!text) return [];
    const expanded = text
        .replace(/([а-яёa-z])([А-ЯЁA-Z])/g, '$1 $2')
        .replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, '$1 $2');
    const tokens = expanded.toLowerCase().match(/[а-яёa-z0-9_]{3,}/g) || [];
    const expandedWithStems: string[] = [];
    for (const tok of tokens) {
        if (TOKEN_STOPWORDS.has(tok)) continue;
        expandedWithStems.push(tok);
        const st = stemRussianToken(tok);
        if (st.length >= 3 && st !== tok && !TOKEN_STOPWORDS.has(st)) {
            expandedWithStems.push(st);
        }
    }
    return [...new Set(expandedWithStems)];
}

const PLURAL_MANAGER_TO_SINGULAR: Readonly<Record<string, string>> = {
    'справочники': 'справочник',
    'документы': 'документ',
    'регистрынакопления': 'регистрнакопления',
    'регистрысведений': 'регистрсведений',
    'регистрыбухгалтерии': 'регистрбухгалтерии',
    'регистрырасчета': 'регистррасчета',
    'перечисления': 'перечисление',
    'планысчетов': 'плансчетов',
    'планывидовхарактеристик': 'планвидовхарактеристик',
    'планывидоврасчета': 'планвидоврасчета',
    'планыобмена': 'планобмена',
    'общиемодули': 'общиймодуль',
    'catalogs': 'справочник',
    'documents': 'документ',
    'enums': 'перечисление',
};

function normalizeObjectRefTargets(refs: readonly string[]): Set<string> {
    const names = new Set<string>();
    for (const ref of refs) {
        const clean = String(ref || '').trim();
        if (!clean) continue;
        const parts = clean.split('.').filter(Boolean);
        for (const part of parts) {
            names.add(part.toLowerCase());
        }
        if (parts.length >= 2) {
            const p0Low = parts[0].toLowerCase();
            const singular = PLURAL_MANAGER_TO_SINGULAR[p0Low] || p0Low;
            names.add(`${p0Low}.${parts[1]}`.toLowerCase());
            names.add(`${singular}.${parts[1]}`.toLowerCase());
        }
    }
    return names;
}

function extractTypeTargets(typeStr: string | undefined): string[] {
    if (!typeStr) return [];
    const targets: string[] = [];
    for (const m of typeStr.matchAll(/(?:CatalogRef|DocumentRef|EnumRef|ChartOfCharacteristicTypesRef|ChartOfAccountsRef|ChartOfCalculationTypesRef|ExchangePlanRef|BusinessProcessRef|TaskRef|CatalogObject|DocumentObject|DefinedType|СправочникСсылка|ДокументСсылка|ПеречислениеСсылка|ПланВидовХарактеристикСсылка|ПланСчетовСсылка|ПланВидовРасчетаСсылка|ПланОбменаСсылка|БизнесПроцессСсылка|ЗадачаСсылка|ОпределяемыйТип)\.([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/gi)) {
        if (m[1]) targets.push(m[1].toLowerCase());
    }
    return targets;
}

function hasBoundaryMatch(haystackLower: string, needleLower: string): boolean {
    if (!needleLower || needleLower.length < 4) return false;
    const esc = needleLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^а-яёa-z0-9_])${esc}(?=$|[^а-яёa-z0-9_])`, 'i').test(haystackLower);
}

function formatObjectDetail(obj: MetadataObject): string {
    const parts: string[] = [];
    if (obj.extensionName || obj.belonging === 'Adopted') {
        const prefix = obj.extensionName ? `CFE:${obj.extensionName}` : 'CFE';
        parts.push(`[${prefix}${obj.belonging === 'Adopted' ? '/Adopted' : ''}]`);
    }
    if (obj.synonym && obj.synonym.toLowerCase() !== obj.name.toLowerCase()) {
        parts.push(`"${obj.synonym}"`);
    }
    if (obj.registerType) {
        parts.push(`[${obj.registerType}]`);
    }
    if (obj.periodicity) {
        parts.push(`[Периодичность: ${obj.periodicity}]`);
    }
    if (obj.moduleFlags) {
        const flags: string[] = [];
        if (obj.moduleFlags.server) flags.push('Сервер');
        if (obj.moduleFlags.client) flags.push('Клиент');
        if (obj.moduleFlags.serverCall) flags.push('ВызовСервера');
        if (obj.moduleFlags.privileged) flags.push('Привилегированный');
        if (obj.moduleFlags.returnValuesReuse && obj.moduleFlags.returnValuesReuse !== 'DontUse') {
            flags.push(`ПовтИсп:${obj.moduleFlags.returnValuesReuse}`);
        }
        if (flags.length > 0) parts.push(`[${flags.join(', ')}]`);
    }
    if (obj.definedType) {
        parts.push(`Тип: ${obj.definedType}`);
    }
    if (obj.eventHandler) {
        parts.push(`Обработчик: ${obj.eventHandler}`);
    }
    if (obj.enumValues?.length) {
        parts.push(`Значения: ${obj.enumValues.slice(0, 25).join(', ')}`);
    }
    if (obj.exportedMethods?.length) {
        parts.push(`Экспорт: ${obj.exportedMethods.slice(0, 12).join(', ')}`);
    }
    if (obj.tabularSections?.length) {
        const ts = obj.tabularSections
            .slice(0, 10)
            .map(t => `${t.name}[${t.fields.slice(0, 20).map(f => formatFieldCompact(f)).join(', ')}]`)
            .join(', ');
        parts.push(`Табличные части: ${ts}`);
    }
    if (obj.fields?.length) {
        parts.push(`Поля: ${obj.fields.slice(0, 30).map(f => formatFieldCompact(f)).join(', ')}`);
    }
    return parts.length > 0 ? `${obj.kind}.${obj.name} (${parts.join('; ')})` : `${obj.kind}.${obj.name}`;
}

function formatFieldCompact(f: { name: string; type?: string; indexing?: string }): string {
    const idx = f.indexing === 'IndexWithAdditionalOrder' ? '[Инд+]' : f.indexing === 'Index' ? '[Инд]' : '';
    const typ = f.type ? `:${f.type.replace(/cfg:|v8:|xs:/gi, '')}` : '';
    return `${f.name}${idx}${typ}`;
}

export function selectRelevantMetadata(
    metadata: ConfigurationMetadata,
    query: MetadataRagQuery = {}
): { primary: MetadataObject[]; secondary: MetadataObject[]; totalMatched: number } {
    const objects = metadata.objects;
    if (objects.length === 0) {
        return { primary: [], secondary: [], totalMatched: 0 };
    }

    const refTargets = normalizeObjectRefTargets([
        ...(query.referencedMetadata || []),
        ...(query.moduleIdentity ? [query.moduleIdentity] : []),
    ]);
    const promptTerms = splitIdentifierTerms(query.intent || '');
    const codeTerms = splitIdentifierTerms(query.codeWindow || '');
    const allTerms = new Set([...promptTerms, ...codeTerms]);
    const rawCombinedLower = `${query.intent || ''}\n${query.codeWindow || ''}`.toLowerCase();

    const scores = new Map<MetadataObject, number>();
    const hopTargets = new Set<string>();

    for (const obj of objects) {
        let score = 0;
        const nameLower = obj.name.toLowerCase();
        const kindNameLower = `${obj.kind}.${obj.name}`.toLowerCase();
        const synLower = (obj.synonym || '').toLowerCase();

        if (refTargets.has(kindNameLower) || (refTargets.has(nameLower) && !kindNameLower.includes('отчет.') && !kindNameLower.includes('обработка.'))) {
            score += 120;
        } else if (refTargets.has(nameLower)) {
            score += 45;
        }
        if (hasBoundaryMatch(rawCombinedLower, nameLower)) {
            score += 75;
        }
        if (synLower && hasBoundaryMatch(rawCombinedLower, synLower)) {
            score += 60;
        }
        if (obj.kind === 'ОбщийМодуль') {
            if (obj.exportedMethods?.some(m => {
                const methodName = m.split('(')[0].toLowerCase();
                return hasBoundaryMatch(rawCombinedLower, methodName);
            })) {
                score += 90;
            }
        }
        const objTerms = splitIdentifierTerms(`${obj.name} ${obj.synonym || ''}`);
        for (const term of objTerms) {
            if (allTerms.has(term)) {
                score += promptTerms.includes(term) ? 30 : 18;
            }
        }
        for (const field of obj.fields || []) {
            if (allTerms.has(field.name.toLowerCase()) || allTerms.has(stemRussianToken(field.name))) {
                score += 12;
            }
        }
        for (const ts of obj.tabularSections || []) {
            if (allTerms.has(ts.name.toLowerCase()) || allTerms.has(stemRussianToken(ts.name))) {
                score += 14;
            }
        }
        scores.set(obj, score);
    }

    // Collect 1-hop references from all qualifying primary hits after complete object scoring
    for (const obj of objects) {
        if ((scores.get(obj) || 0) < 30) continue;
        for (const field of obj.fields || []) {
            for (const target of extractTypeTargets(field.type)) {
                hopTargets.add(target);
            }
        }
        for (const ts of obj.tabularSections || []) {
            for (const tf of ts.fields) {
                for (const target of extractTypeTargets(tf.type)) {
                    hopTargets.add(target);
                }
            }
        }
        for (const target of extractTypeTargets(obj.definedType)) {
            hopTargets.add(target);
        }
    }

    // 1-hop type graph boost (CatalogRef / DocumentRef / EnumRef / DefinedType referenced by primary hits)
    if (hopTargets.size > 0) {
        for (const obj of objects) {
            if (hopTargets.has(obj.name.toLowerCase())) {
                scores.set(obj, (scores.get(obj) || 0) + 45);
            }
        }
    }

    const maxPrimary = query.maxFullObjects ?? 28;
    const ranked = [...objects].sort((a, b) => {
        const diff = (scores.get(b) || 0) - (scores.get(a) || 0);
        if (diff !== 0) return diff;
        if ((a.kind === 'ОбщийМодуль') !== (b.kind === 'ОбщийМодуль')) {
            return a.kind === 'ОбщийМодуль' ? -1 : 1;
        }
        return a.name.localeCompare(b.name, 'ru');
    });

    const positiveRanked = ranked.filter(o => (scores.get(o) || 0) > 0);
    const positiveCount = positiveRanked.length;
    const primary = positiveCount > 0 ? positiveRanked.slice(0, maxPrimary) : ranked.slice(0, maxPrimary);
    const primarySet = new Set(primary);
    const secondary = ranked.filter(o => !primarySet.has(o));
    return { primary, secondary, totalMatched: positiveCount };
}

export function formatRelevantMetadataForPrompt(
    metadata: ConfigurationMetadata,
    query: MetadataRagQuery = {},
    budgetChars = 24000
): string {
    if (metadata.isDemoFallback || metadata.objects.length === 0) {
        return '// Метаданные конфигурации недоступны. Имена объектов и полей требуется уточнить у пользователя.';
    }

    const { primary, secondary } = selectRelevantMetadata(metadata, query);
    const lines: string[] = [
        `// Метаданные конфигурации 1С "${metadata.name.replace(/[\r\n]/g, ' ')}" (${metadata.objects.length} объектов):`,
    ];

    let used = lines[0].length + 1;
    const appendLine = (line: string): boolean => {
        if (used + line.length + 1 > budgetChars) return false;
        lines.push(line);
        used += line.length + 1;
        return true;
    };

    for (const obj of primary) {
        const line = `// ${formatObjectDetail(obj)}`;
        if (!appendLine(line)) {
            const fallbackCompact = `// ${obj.kind}.${obj.name}`;
            if (!appendLine(fallbackCompact)) break;
        }
    }

    if (secondary.length > 0 && used + 64 < budgetChars) {
        const groupedNames: Record<string, string[]> = {};
        for (const obj of secondary) {
            if (!groupedNames[obj.kind]) groupedNames[obj.kind] = [];
            groupedNames[obj.kind].push(obj.name);
        }
        appendLine('// Прочие объекты конфигурации (справочно):');
        for (const [kind, names] of Object.entries(groupedNames)) {
            const sample = names.slice(0, 40).join(', ');
            const extra = names.length > 40 ? ` (+${names.length - 40})` : '';
            if (!appendLine(`// ${kind}: ${sample}${extra}`)) break;
        }
    }

    return lines.join('\n');
}
