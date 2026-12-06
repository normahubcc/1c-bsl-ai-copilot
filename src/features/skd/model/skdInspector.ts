import * as fs from 'node:fs';
import { QueryBuilder, QueryIssue } from '../../../queryBuilder';
import { assertAllowedMcpPath } from '../../../shared/security/ignorePolicy';

const MAX_SKD_FILE_BYTES = 16 * 1024 * 1024;

export interface SkdIssue extends QueryIssue {
    readonly dataSet?: string;
}

export interface SkdInspectionResult {
    readonly schemaRecognized: boolean;
    readonly dataSetsCount: number;
    readonly queryDataSetsCount: number;
    readonly objectDataSetsCount: number;
    readonly linksCount: number;
    readonly parametersCount: number;
    readonly calculatedFieldsCount: number;
    readonly totalFieldsCount: number;
    readonly issuesCount: number;
    readonly issues: SkdIssue[];
    readonly report: string;
}

interface ParsedSkdDataSet {
    name: string;
    kind: 'DataSetQuery' | 'DataSetObject' | 'DataSetUnion' | 'Other';
    query: string;
    autoFillFields: boolean;
    declaredFields: string[];
}

function decodeXmlEntities(raw: string): string {
    return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+|<)/g, (_full, cdata: string | undefined, plain: string | undefined) => {
        if (cdata !== undefined) {
            return cdata;
        }
        return (plain || '')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
            .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
            .replace(/&amp;/g, '&');
    });
}

/** Remove optional SKD composer braces ({ГДЕ ...}, {ПОЛЕ КАК ...}) so base SQL checks stay accurate. */
export function cleanSkdCurlySyntax(rawQuery: string): string {
    return rawQuery
        .replace(/\{(?:ГДЕ|СГРУППИРОВАТЬ\s+ПО|УПОРЯДОЧИТЬ\s+ПО|ИТОГИ\s+ПО|ИМЕЮЩИЕ|ИНДЕКСИРОВАТЬ\s+ПО|ВЫБРАТЬ|ИЗ|ПО|WHERE|GROUP\s+BY|ORDER\s+BY)[^}]*\}/gi, ' ')
        .replace(/\{([^{}]+)\}/g, '$1')
        .trim();
}

function readTagText(xmlBlock: string, tagName: string): string {
    const match = xmlBlock.match(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, 'i'));
    return match ? decodeXmlEntities(match[1]) : '';
}

function readAutoFillSetting(xmlBlock: string): boolean {
    const raw = (readTagText(xmlBlock, 'autoFillAvailableFields') || readTagText(xmlBlock, 'autoFillFields')).trim().toLowerCase();
    return raw !== 'false';
}

function extractDeclaredFieldDataPaths(xmlBlock: string): string[] {
    const out: string[] = [];
    const openRe = /<(?:[A-Za-z0-9_-]+:)?field\b([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = openRe.exec(xmlBlock)) !== null) {
        if (m[0].endsWith('/>')) continue;
        const start = m.index + m[0].length;
        const tokRe = /<(\/?)(?:[A-Za-z0-9_-]+:)?field\b[^>]*>/gi;
        tokRe.lastIndex = start;
        let depth = 1;
        let inner: RegExpExecArray | null;
        while ((inner = tokRe.exec(xmlBlock)) !== null) {
            if (inner[1] === '/') {
                depth--;
                if (depth === 0) {
                    const body = xmlBlock.slice(start, inner.index);
                    const dp = readTagText(body, 'dataPath').trim() || readTagText(body, 'field').trim();
                    if (dp) out.push(dp.split('.')[0].trim());
                    openRe.lastIndex = inner.index + inner[0].length;
                    break;
                }
            } else if (!inner[0].endsWith('/>')) {
                depth++;
            }
        }
    }
    return [...new Set(out)];
}

function extractQuerySelectFields(rawQuery: string): { fields: string[]; hasWildcard: boolean } {
    // Mask string literals before comments so `"https://..."` never eats the closing quote.
    const cleaned = cleanSkdCurlySyntax(rawQuery)
        .replace(/"(?:""|[^"])*"/g, '""')
        .replace(/\/\/[^\r\n]*/g, ' ');
    const stmts = cleaned.split(';').map(s => s.trim()).filter(Boolean);
    // Pick last non-DROP SELECT without ПОМЕСТИТЬ (the main result statement of the DataSet)
    let target = '';
    for (let i = stmts.length - 1; i >= 0; i--) {
        if (/^(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(stmts[i]) && !/(?:ПОМЕСТИТЬ|INTO)\s+[А-Яа-яЁёA-Za-z_]/i.test(stmts[i])) {
            target = stmts[i];
            break;
        }
    }
    if (!target) return { fields: [], hasWildcard: false };
    const modMatch = target.match(/^(?:ВЫБРАТЬ|SELECT)(?:\s+(?:РАЗРЕШЕННЫЕ|ALLOWED|РАЗЛИЧНЫЕ|DISTINCT|ПЕРВЫЕ\s+\d+|TOP\s+\d+))*\s+/i);
    if (!modMatch) return { fields: [], hasWildcard: false };
    let selectClause = target.slice(modMatch[0].length);
    let scanIdx = 0;
    let pDepth = 0;
    const stopKwRe = /^(?:ИЗ|FROM|ГДЕ|WHERE|СГРУППИРОВАТЬ|GROUP|УПОРЯДОЧИТЬ|ORDER|ИТОГИ|TOTALS|ОБЪЕДИНИТЬ|UNION)(?![\w\u0400-\u04FF])/i;
    while (scanIdx < selectClause.length) {
        const ch = selectClause[scanIdx];
        if (ch === '(') pDepth++;
        else if (ch === ')') pDepth = Math.max(0, pDepth - 1);
        else if (pDepth === 0 && (scanIdx === 0 || /\s/.test(selectClause[scanIdx - 1]))) {
            if (stopKwRe.test(selectClause.slice(scanIdx))) {
                selectClause = selectClause.slice(0, scanIdx);
                break;
            }
        }
        scanIdx++;
    }
    selectClause = selectClause.trim();
    if (/(?:^|\.|,|\s)\*(?=\s|,|$)/.test(selectClause)) {
        return { fields: [], hasWildcard: true };
    }
    const items: string[] = [];
    let cur = '';
    let depth = 0;
    for (const ch of selectClause) {
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        if (ch === ',' && depth === 0) {
            items.push(cur.trim());
            cur = '';
        } else {
            cur += ch;
        }
    }
    if (cur.trim()) items.push(cur.trim());

    const fields: string[] = [];
    for (const item of items) {
        const alias = item.match(/(?:\s+(?:КАК|AS)\s+)([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*$/i)?.[1];
        if (alias) {
            fields.push(alias);
            continue;
        }
        const tail = item.split('.').pop()?.trim() || '';
        const bare = tail.match(/^([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)$/)?.[1];
        if (bare) fields.push(bare);
    }
    return { fields: [...new Set(fields)], hasWildcard: false };
}

const SKD_EXPR_KEYWORDS = new Set([
    'сумма', 'количество', 'среднее', 'минимум', 'максимум', 'различные',
    'выбор', 'когда', 'тогда', 'иначе', 'конец', 'естьnull', 'есть', 'null',
    'подстрока', 'формат', 'строка', 'число', 'булево', 'дата', 'длинастроки', 'сокрлп',
    'год', 'квартал', 'месяц', 'деньгода', 'день', 'неделя', 'деньнедели', 'час', 'минута', 'секунда',
    'началопериода', 'конецпериода', 'добавитькдате', 'разностьдату', 'разностьдат',
    'истина', 'ложь', 'неопределено', 'и', 'или', 'не', 'как', 'массив', 'значение', 'типзначения',
    'представление', 'вычислить', 'вычислитьвыражение', 'вычислитьвыражениесгруппировкойтаблицызначений',
    'параметрыданных', 'системныеполя', 'номерпорядковый', 'уровень', 'вгруппировке',
    'sum', 'count', 'avg', 'min', 'max', 'distinct', 'case', 'when', 'then', 'else', 'end', 'isnull',
    'substring', 'format', 'string', 'number', 'boolean', 'datetime', 'and', 'or', 'not', 'as',
    'true', 'false', 'undefined', 'parameters', 'systemfields', 'evalexpression', 'presentation', 'value',
]);

function extractExpressionRootRefs(expression: string): { fields: string[]; params: string[] } {
    const cleaned = (expression || '').replace(/"(?:""|[^"])*"/g, ' ').replace(/'(?:''|[^'])*'/g, ' ');
    const params: string[] = [];
    for (const pm of cleaned.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
        params.push(pm[1]);
    }
    const noParams = cleaned.replace(/&[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*/g, ' ');
    const fields: string[] = [];
    const masked = noParams
        .replace(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\(/g, ' ') // strip function names
        .replace(/\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*/g, ''); // strip nested .Property chains -> check root field only
    for (const idMatch of masked.matchAll(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
        const tok = idMatch[1];
        if (!SKD_EXPR_KEYWORDS.has(tok.toLowerCase())) {
            fields.push(tok);
        }
    }
    return { fields: [...new Set(fields)], params: [...new Set(params)] };
}

function parseSkdDataSets(schemaXml: string): ParsedSkdDataSet[] {
    const sets: ParsedSkdDataSet[] = [];
    const dataSetRe = /<(?:[A-Za-z0-9_-]+:)?dataSet\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?dataSet>/gi;

    for (const match of schemaXml.matchAll(dataSetRe)) {
        const attrs = match[1] || '';
        const body = match[2] || '';
        const xsiType = (attrs.match(/xsi:type\s*=\s*"([^"]+)"/i)?.[1] || '').trim();
        const ownBody = body.replace(/<(?:[A-Za-z0-9_-]+:)?item\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?item>/gi, '');
        const name = readTagText(ownBody, 'name').trim() || `НаборДанных${sets.length + 1}`;
        const autoFillFields = readAutoFillSetting(ownBody);
        const declaredFields = extractDeclaredFieldDataPaths(ownBody);

        if (/DataSetQuery$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?query\b/i.test(body)) {
            if (/DataSetUnion$/i.test(xsiType)) {
                sets.push({ name, kind: 'DataSetUnion', query: '', autoFillFields, declaredFields });
                let subIdx = 1;
                for (const itemMatch of body.matchAll(/<(?:[A-Za-z0-9_-]+:)?item\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?item>/gi)) {
                    const itemBody = itemMatch[2] || '';
                    const itemQuery = readTagText(itemBody, 'query').trim();
                    if (!itemQuery) continue;
                    const itemName = readTagText(itemBody, 'name').trim() || `${name}_Item${subIdx++}`;
                    sets.push({ name: itemName, kind: 'DataSetQuery', query: itemQuery, autoFillFields: readAutoFillSetting(itemBody), declaredFields: extractDeclaredFieldDataPaths(itemBody) });
                }
            } else {
                sets.push({
                    name,
                    kind: 'DataSetQuery',
                    query: readTagText(body, 'query').trim(),
                    autoFillFields,
                    declaredFields,
                });
            }
        } else if (/DataSetObject$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?objectName\b/i.test(body)) {
            sets.push({ name, kind: 'DataSetObject', query: '', autoFillFields, declaredFields });
        } else {
            sets.push({ name, kind: 'Other', query: '', autoFillFields, declaredFields });
        }
    }
    return sets;
}

function loadSkdXmlInput(input: { schemaXml?: string; workspacePath?: string; schemaPath?: string }): string {
    if (typeof input.schemaXml === 'string' && input.schemaXml.trim()) {
        return input.schemaXml;
    }
    if (!input.schemaPath || !input.schemaPath.trim()) {
        throw new Error('Укажите содержимое schemaXml или путь schemaPath к файлу схемы СКД.');
    }
    const baseRoot = input.workspacePath?.trim() || undefined;
    const resolved = assertAllowedMcpPath(input.schemaPath, baseRoot);
    const stats = fs.statSync(resolved);
    if (!stats.isFile()) {
        throw new Error('Указанный путь schemaPath не является файлом.');
    }
    if (stats.size > MAX_SKD_FILE_BYTES) {
        throw new Error('Файл схемы СКД превышает лимит 16 МБ.');
    }
    return fs.readFileSync(resolved, 'utf8');
}

/** Inspect 1C Data Composition System (СКД) XML schema and embedded dataset queries. */
export function inspectSkdSchema(input: {
    schemaXml?: string;
    workspacePath?: string;
    schemaPath?: string;
}): SkdInspectionResult {
    const rawXml = loadSkdXmlInput(input).replace(/^\uFEFF/, '');
    if (!/<(?:[A-Za-z0-9_-]+:)?DataCompositionSchema\b/i.test(rawXml)) {
        return {
            schemaRecognized: false,
            dataSetsCount: 0,
            queryDataSetsCount: 0,
            objectDataSetsCount: 0,
            linksCount: 0,
            parametersCount: 0,
            calculatedFieldsCount: 0,
            totalFieldsCount: 0,
            issuesCount: 1,
            issues: [{
                code: 'SKD-STRUCT-001',
                severity: 'error',
                message: 'XML не содержит корневой узел <DataCompositionSchema>.',
                recommendation: 'Передайте корректный файл основной схемы компоновки данных (MainDataCompositionSchema.xml / Template.xml).',
            }],
            report: '## Анализ схемы СКД (DataCompositionSchema)\nОшибка: переданный XML не является схемой компоновки данных 1С (`<DataCompositionSchema>` не найден).',
        };
    }

    const dataSets = parseSkdDataSets(rawXml);
    const dataSetsByName = new Map(dataSets.map(d => [d.name, d]));
    const objectDataSetNames = new Set(dataSets.filter(d => d.kind === 'DataSetObject').map(d => d.name));

    const links = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?dataSetLink\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?dataSetLink>/gi)];
    const paramBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?parameter\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?parameter>/gi)];
    const calcBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?calculatedField\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?calculatedField>/gi)];
    const totalBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?totalField\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?totalField>/gi)];
    const parametersCount = paramBlocks.length;
    const calculatedFieldsCount = calcBlocks.length;
    const totalFieldsCount = totalBlocks.length;

    const issues: SkdIssue[] = [];

    for (const ds of dataSets) {
        if (ds.kind !== 'DataSetQuery' || !ds.query) continue;
        const cleanedQuery = cleanSkdCurlySyntax(ds.query);
        const queryResult = QueryBuilder.inspectQuery(cleanedQuery);
        for (const issue of queryResult.issues) {
            issues.push({
                ...issue,
                dataSet: ds.name,
                message: `[Набор "${ds.name}"] ${issue.message}`,
            });
        }

        // SKD-OPT-001: virtual table without composer {Filter} or condition &Param
        const vtHeadRe = /(Регистр(?:Накопления|Сведений|Бухгалтерии|Расчета)\.[А-Яа-яЁёA-Za-z0-9_]+\.(ОстаткиИОбороты|Остатки|Обороты|СрезПоследних|СрезПервых|ОборотыДтКт|ДвиженияССубконто|БазовыеДанные|ДанныеГрафика|ФактическийПериодДействия))(?![\wА-Яа-яЁё])(\s*\()?/gi;
        for (const vtMatch of ds.query.matchAll(vtHeadRe)) {
            const vtMethod = (vtMatch[2] || '').toLowerCase();
            if (!vtMatch[3]) {
                issues.push({
                    code: 'SKD-OPT-001',
                    severity: 'warning',
                    dataSet: ds.name,
                    message: `[Набор "${ds.name}"] Виртуальная таблица в СКД указана без скобок параметров и построительных фильтров {...}.`,
                    recommendation: 'Добавьте скобки параметров и фигурные скобки {Поле КАК Поле} или явно пробросьте &Параметр условия в параметры виртуальной таблицы.',
                });
                break;
            }
            const openIdx = (vtMatch.index ?? 0) + vtMatch[0].length - 1;
            let depth = 1;
            let cursor = openIdx + 1;
            while (cursor < ds.query.length && depth > 0) {
                if (ds.query[cursor] === '(') depth++;
                else if (ds.query[cursor] === ')') depth--;
                cursor++;
            }
            const rawArgs = depth === 0 ? ds.query.slice(openIdx + 1, cursor - 1) : ds.query.slice(openIdx + 1);
            const args: string[] = [];
            let cur = '';
            let argDepth = 0;
            for (const ch of rawArgs) {
                if (ch === '(' || ch === '{') argDepth++;
                else if (ch === ')' || ch === '}') argDepth = Math.max(0, argDepth - 1);
                if (ch === ',' && argDepth === 0) {
                    args.push(cur.trim());
                    cur = '';
                } else {
                    cur += ch;
                }
            }
            args.push(cur.trim());

            const condIdx = (vtMethod === 'обороты' || vtMethod === 'остаткииобороты' || vtMethod === 'оборотыдткт' || vtMethod === 'движенияссубконто' || vtMethod === 'данныеграфика')
                ? 2
                : (vtMethod === 'фактическийпериоддействия' ? 0 : 1);
            const conditionArgs = args.slice(condIdx);
            const hasCurly = conditionArgs.some(a => a.includes('{')) || /,\s*\{/.test(rawArgs);
            const hasConditionParam = conditionArgs.some(a => a.includes('&'));
            if (!hasCurly && !hasConditionParam) {
                issues.push({
                    code: 'SKD-OPT-001',
                    severity: 'warning',
                    dataSet: ds.name,
                    message: `[Набор "${ds.name}"] Виртуальная таблица в СКД не содержит построительных параметров отбора {...} или &Параметр.`,
                    recommendation: 'Добавьте фигурные скобки {Поле КАК Поле} или явно пробросьте &Параметр условия в параметры виртуальной таблицы, чтобы СКД передавала пользовательский отбор в СУБД.',
                });
                break;
            }
        }

        // SKD-OPT-003: autoFillFields enabled with SELECT *
        if (ds.autoFillFields && /(?:^|\s)ВЫБРАТЬ(?:\s+РАЗЛИЧНЫЕ)?(?:\s+ПЕРВЫЕ\s+\d+)?\s+\*(?=\s|,|$)|(?:\.|,)\s*\*(?=\s|,|$)/i.test(cleanedQuery)) {
            issues.push({
                code: 'SKD-OPT-003',
                severity: 'info',
                dataSet: ds.name,
                message: `[Набор "${ds.name}"] ВЫБРАТЬ * при включённом Автозаполнение (autoFillFields=true) тянет лишние поля.`,
                recommendation: 'Явно перечислите поля в ВЫБРАТЬ или отключите autoFillFields, оставив только необходимые поля СКД.',
            });
        }
    }

    // Build deterministic per-dataset & global available field tables for deep semantic checks
    let hasIndeterminateFields = false;
    const dataSetFieldMap = new Map<string, Set<string>>();
    const allKnownFieldsLower = new Set<string>();
    const knownParamsLower = new Set(paramBlocks.map(m => readTagText(m[1], 'name').trim().toLowerCase()).filter(Boolean));
    for (const ds of dataSets) {
        const setFields = new Set<string>(ds.declaredFields.map(f => f.toLowerCase()));
        if (ds.kind === 'DataSetQuery' && ds.query) {
            const parsedSel = extractQuerySelectFields(ds.query);
            if (parsedSel.hasWildcard && ds.autoFillFields && ds.declaredFields.length === 0) {
                hasIndeterminateFields = true;
            }
            for (const f of parsedSel.fields) setFields.add(f.toLowerCase());
            for (const pm of ds.query.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
                knownParamsLower.add(pm[1].toLowerCase());
            }
        } else if (ds.kind === 'DataSetObject' && ds.autoFillFields && ds.declaredFields.length === 0) {
            hasIndeterminateFields = true;
        }
        dataSetFieldMap.set(ds.name, setFields);
        for (const f of setFields) allKnownFieldsLower.add(f);
    }

    const calculatedFieldNames = calcBlocks.map(m => readTagText(m[1], 'dataPath').trim()).filter(Boolean);
    for (const cf of calculatedFieldNames) {
        allKnownFieldsLower.add(cf.split('.')[0].toLowerCase());
    }

    // SKD-OPT-002 & SKD-LINK-001: dataSetLink checks
    for (const linkMatch of links) {
        const linkXml = linkMatch[1] || '';
        const source = readTagText(linkXml, 'sourceDataSet').trim();
        const dest = readTagText(linkXml, 'destinationDataSet').trim();
        const srcExpr = readTagText(linkXml, 'sourceExpression').trim();
        const dstExpr = readTagText(linkXml, 'destinationExpression').trim();

        if (objectDataSetNames.has(source) || objectDataSetNames.has(dest)) {
            const involvedObj = objectDataSetNames.has(source) ? source : dest;
            issues.push({
                code: 'SKD-OPT-002',
                severity: 'warning',
                dataSet: involvedObj,
                message: `Связь наборов "${source}" → "${dest}" использует объектный набор "${involvedObj}": соединение выполняется в памяти сервера 1С.`,
                recommendation: 'На больших объёмах замените DataSetObject на передачу таблицы значений во временную таблицу внутри DataSetQuery или ограничьте отбор.',
            });
            break;
        }
        if (source && !dataSetsByName.has(source)) {
            issues.push({
                code: 'SKD-OPT-002',
                severity: 'info',
                dataSet: source,
                message: `Связь ссылается на отсутствующий набор-источник "${source}".`,
                recommendation: 'Проверьте имена <sourceDataSet> и <destinationDataSet> в связях наборов данных СКД.',
            });
        }
        if (dest && !dataSetsByName.has(dest)) {
            issues.push({
                code: 'SKD-LINK-001',
                severity: 'warning',
                dataSet: dest,
                message: `Связь ссылается на отсутствующий набор-приёмник "${dest}".`,
                recommendation: 'Убедитесь, что имя <destinationDataSet> совпадает с существующим набором данных СКД.',
            });
        }
        if (!hasIndeterminateFields) {
            const srcSet = dataSetFieldMap.get(source);
            const dstSet = dataSetFieldMap.get(dest);
            if (srcSet && srcSet.size > 0 && srcExpr) {
                for (const ref of extractExpressionRootRefs(srcExpr).fields) {
                    if (!srcSet.has(ref.toLowerCase())) {
                        issues.push({
                            code: 'SKD-LINK-001',
                            severity: 'warning',
                            dataSet: source,
                            message: `В связи "${source}" → "${dest}" выражение источника "${srcExpr}" ссылается на отсутствующее поле "${ref}".`,
                            recommendation: 'Добавьте поле в выборку набора-источника или исправьте <sourceExpression>.',
                        });
                    }
                }
            }
            if (dstSet && dstSet.size > 0 && dstExpr) {
                for (const ref of extractExpressionRootRefs(dstExpr).fields) {
                    if (!dstSet.has(ref.toLowerCase())) {
                        issues.push({
                            code: 'SKD-LINK-001',
                            severity: 'warning',
                            dataSet: dest,
                            message: `В связи "${source}" → "${dest}" выражение приёмника "${dstExpr}" ссылается на отсутствующее поле "${ref}".`,
                            recommendation: 'Добавьте поле в выборку набора-приёмника или исправьте <destinationExpression>.',
                        });
                    }
                }
            }
        }
    }

    // SKD-CALC-001 & SKD-TOT-001 semantic field cross-checks
    if (!hasIndeterminateFields && allKnownFieldsLower.size > 0) {
        for (const calcMatch of calcBlocks) {
            const body = calcMatch[1] || '';
            const dp = readTagText(body, 'dataPath').trim() || '?';
            const expr = readTagText(body, 'expression').trim();
            if (!expr) continue;
            const refs = extractExpressionRootRefs(expr);
            for (const fRef of refs.fields) {
                if (!allKnownFieldsLower.has(fRef.toLowerCase()) && !knownParamsLower.has(fRef.toLowerCase())) {
                    issues.push({
                        code: 'SKD-CALC-001',
                        severity: 'warning',
                        message: `Вычисляемое поле "${dp}" ссылается на поле "${fRef}", отсутствующее в доступных полях наборов данных.`,
                        recommendation: `Добавьте "${fRef}" в выборку набора данных (или объявите параметр) и проверьте выражение "${expr}".`,
                    });
                }
            }
        }
        for (const totMatch of totalBlocks) {
            const body = totMatch[1] || '';
            const dp = readTagText(body, 'dataPath').trim();
            const expr = readTagText(body, 'expression').trim();
            if (dp && !allKnownFieldsLower.has(dp.split('.')[0].toLowerCase())) {
                issues.push({
                    code: 'SKD-TOT-001',
                    severity: 'warning',
                    message: `Ресурс (totalField) "${dp}" не найден среди полей наборов и вычисляемых полей СКД.`,
                    recommendation: 'Проверьте соответствие <dataPath> ресурса именам полей ВЫБРАТЬ или вычисляемых полей.',
                });
            }
            if (expr) {
                for (const fRef of extractExpressionRootRefs(expr).fields) {
                    if (!allKnownFieldsLower.has(fRef.toLowerCase()) && !knownParamsLower.has(fRef.toLowerCase())) {
                        issues.push({
                            code: 'SKD-TOT-001',
                            severity: 'warning',
                            message: `Формула ресурса "${dp || expr}" ссылается на неизвестное поле "${fRef}".`,
                            recommendation: `Убедитесь, что "${fRef}" выбрано в наборе данных СКД.`,
                        });
                    }
                }
            }
        }
    }

    const queryDataSetsCount = dataSets.filter(d => d.kind === 'DataSetQuery').length;
    const objectDataSetsCount = objectDataSetNames.size;

    const lines: string[] = [
        '## Анализ схемы СКД (DataCompositionSchema)',
        `Наборов данных: **${dataSets.length}** (запросов: ${queryDataSetsCount}, объектных: ${objectDataSetsCount}), связей: ${links.length}, параметров: ${parametersCount}, вычисляемых полей: ${calculatedFieldsCount}, ресурсов: ${totalFieldsCount}.`,
        '',
    ];
    if (issues.length === 0) {
        lines.push('Проблем оптимизации в запросах и связях СКД не выявлено (проверяются структурные антипаттерны и правила СКД).');
    } else {
        issues.forEach((issue, idx) => {
            const tag = issue.severity === 'error' ? '[ОШИБКА]' : issue.severity === 'warning' ? '[ВНИМАНИЕ]' : '[ИНФО]';
            lines.push(`${idx + 1}. **${tag} ${issue.code}**: ${issue.message}`);
            lines.push(`   - Рекомендация: ${issue.recommendation}`);
        });
    }

    return {
        schemaRecognized: true,
        dataSetsCount: dataSets.length,
        queryDataSetsCount,
        objectDataSetsCount,
        linksCount: links.length,
        parametersCount,
        calculatedFieldsCount,
        totalFieldsCount,
        issuesCount: issues.length,
        issues,
        report: lines.join('\n'),
    };
}
