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

        if (/DataSetQuery$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?query\b/i.test(body)) {
            if (/DataSetUnion$/i.test(xsiType)) {
                sets.push({ name, kind: 'DataSetUnion', query: '', autoFillFields });
                let subIdx = 1;
                for (const itemMatch of body.matchAll(/<(?:[A-Za-z0-9_-]+:)?item\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?item>/gi)) {
                    const itemBody = itemMatch[2] || '';
                    const itemQuery = readTagText(itemBody, 'query').trim();
                    if (!itemQuery) continue;
                    const itemName = readTagText(itemBody, 'name').trim() || `${name}_Item${subIdx++}`;
                    sets.push({ name: itemName, kind: 'DataSetQuery', query: itemQuery, autoFillFields: readAutoFillSetting(itemBody) });
                }
            } else {
                sets.push({
                    name,
                    kind: 'DataSetQuery',
                    query: readTagText(body, 'query').trim(),
                    autoFillFields,
                });
            }
        } else if (/DataSetObject$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?objectName\b/i.test(body)) {
            sets.push({ name, kind: 'DataSetObject', query: '', autoFillFields });
        } else {
            sets.push({ name, kind: 'Other', query: '', autoFillFields });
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

    const links = [...rawXml.matchAll(/<dataSetLink\b[^>]*>([\s\S]*?)<\/dataSetLink>/gi)];
    const parametersCount = (rawXml.match(/<parameter\b/gi) || []).length;
    const calculatedFieldsCount = (rawXml.match(/<calculatedField\b/gi) || []).length;
    const totalFieldsCount = (rawXml.match(/<totalField\b/gi) || []).length;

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

            const hasCurly = rawArgs.includes('{');
            const condIdx = (vtMethod === 'обороты' || vtMethod === 'остаткииобороты' || vtMethod === 'оборотыдткт') ? 2 : 1;
            const hasConditionParam = args.slice(condIdx).some(a => a.includes('&'));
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

    // SKD-OPT-002: dataSetLink with DataSetObject joins datasets in 1C server RAM
    for (const linkMatch of links) {
        const linkXml = linkMatch[1] || '';
        const source = readTagText(linkXml, 'sourceDataSet').trim();
        const dest = readTagText(linkXml, 'destinationDataSet').trim();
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
