import { extractAllBslMethods } from '../../cfe/model/cfeToolkit';
import { withoutComments } from '../../../shared/bsl/text';
import { splitQueryBatchStatements } from '../../../entities/runner/model/queryJob';

export interface SkdGenerationResult {
    readonly xml: string;
    readonly fieldsCount: number;
    readonly resourcesCount: number;
    readonly parametersCount: number;
    readonly fields: readonly string[];
    readonly resources: readonly string[];
    readonly parameters: readonly string[];
}

const RESOURCE_HINT_RE = /(?:сумма|количество|остаток|оборот|приход|расход|стоимость|цена|вес|объем|объём|долг|выручка|маржа|прибыль|налог|ндс|скидка|amount|qty|quantity|balance|turnover|total|sum|price|weight)/i;

function escapeXmlText(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value: string): string {
    return escapeXmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function escapeXmlComment(value: string): string {
    return String(value ?? '')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function normalizeSkdQueryInput(raw: string): string {
    const rawStr = String(raw || '').replace(/^\uFEFF/, '');
    const commentsRemoved = withoutComments(rawStr).trim();
    if (!commentsRemoved) return '';

    let text = rawStr.trim();
    if (!/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ|DROP)(?:\s|$)/i.test(commentsRemoved)) {
        const bslAssigned = commentsRemoved.match(/^\s*[А-Яа-яЁёA-Za-z_][\w\u0400-\u04FF.]*\s*=\s*"([\s\S]+)"\s*;?\s*$/);
        if (bslAssigned) {
            text = bslAssigned[1].replace(/""/g, '"');
        } else if (commentsRemoved.startsWith('"') && commentsRemoved.endsWith('"') && commentsRemoved.length >= 2) {
            text = commentsRemoved.slice(1, -1).replace(/""/g, '"');
        }
    } else if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
        text = text.slice(1, -1).replace(/""/g, '"');
    }
    text = text.split(/\r?\n/).map(line => line.replace(/^(\s*)\|/, '$1 ')).join('\n');
    return withoutComments(text).trim();
}

function findTopLevelSelectClause(stmt: string): string {
    const modMatch = stmt.match(/^\s*(?:ВЫБРАТЬ|SELECT)(?:\s+(?:РАЗРЕШЕННЫЕ|ALLOWED|РАЗЛИЧНЫЕ|DISTINCT|ПЕРВЫЕ\s+\d+|TOP\s+\d+))*\s+/i);
    if (!modMatch) return '';
    let i = modMatch[0].length;
    let depth = 0;
    let inStr = false;
    const stopRe = /^(?:ИЗ|FROM|ГДЕ|WHERE|СГРУППИРОВАТЬ|GROUP|УПОРЯДОЧИТЬ|ORDER|ИТОГИ|TOTALS|ОБЪЕДИНИТЬ|UNION)(?![\w\u0400-\u04FF])/i;
    while (i < stmt.length) {
        const ch = stmt[i];
        if (ch === '"') {
            if (inStr && stmt[i + 1] === '"') { i += 2; continue; }
            inStr = !inStr;
            i++;
            continue;
        }
        if (!inStr) {
            if (ch === '(') depth++;
            else if (ch === ')') depth = Math.max(0, depth - 1);
            else if (depth === 0 && (i === 0 || /\s/.test(stmt[i - 1]))) {
                if (stopRe.test(stmt.slice(i))) {
                    return stmt.slice(modMatch[0].length, i).trim();
                }
            }
        }
        i++;
    }
    return stmt.slice(modMatch[0].length).trim();
}

function extractResultSelectColumns(queryText: string): string[] {
    let stmts: string[];
    try {
        stmts = splitQueryBatchStatements(queryText);
    } catch {
        stmts = queryText.split(';').map(s => s.trim()).filter(Boolean);
    }
    let resultStmt = '';
    for (let i = stmts.length - 1; i >= 0; i--) {
        const maskedStmt = stmts[i].replace(/"(?:""|[^"])*"/g, '""');
        if (/^\s*(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(stmts[i]) && !/(?:ПОМЕСТИТЬ|INTO)\s+[А-Яа-яЁёA-Za-z_]/i.test(maskedStmt)) {
            resultStmt = stmts[i];
            break;
        }
    }
    if (!resultStmt) return [];

    const clause = findTopLevelSelectClause(resultStmt);
    if (!clause) return [];

    const parts: string[] = [];
    let cur = '';
    let depth = 0;
    let inStr = false;
    for (let i = 0; i < clause.length; i++) {
        const ch = clause[i];
        if (ch === '"') {
            cur += ch;
            if (inStr && clause[i + 1] === '"') { cur += '"'; i++; }
            else inStr = !inStr;
            continue;
        }
        if (!inStr) {
            if (ch === '(') depth++;
            else if (ch === ')') depth = Math.max(0, depth - 1);
            else if (ch === ',' && depth === 0) {
                if (cur.trim()) parts.push(cur.trim());
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());

    const fields: string[] = [];
    for (const part of parts) {
        if (/^\*$/.test(part.trim()) || /\.\*$/.test(part.trim())) continue;
        const alias = part.match(/(?:\s+(?:КАК|AS)\s+)([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*$/i)?.[1];
        if (alias) {
            fields.push(alias);
            continue;
        }
        const tail = part.split('.').pop()?.trim() || '';
        const bare = tail.match(/^([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)$/)?.[1];
        if (bare) fields.push(bare);
    }
    return [...new Set(fields)];
}

/** Generate a valid 1C:Enterprise `DataCompositionSchema.xml` draft from a 1C query or batch query. */
export function generateSkdSchemaXml(input: {
    queryText: string;
    title?: string;
    resources?: readonly string[];
}): SkdGenerationResult {
    const queryText = normalizeSkdQueryInput(input.queryText);
    if (!queryText || !/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ|DROP)(?:\s|$)/i.test(queryText) || !/(?:^|;)\s*(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(queryText)) {
        throw new Error('Укажите корректный текст запроса 1С (начинающийся с ВЫБРАТЬ / SELECT) для генерации схемы СКД.');
    }

    const fields = extractResultSelectColumns(queryText);
    const paramSet = new Set<string>();
    const cleanForParams = queryText.replace(/"(?:""|[^"])*"/g, '""');
    for (const pm of cleanForParams.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
        paramSet.add(pm[1]);
    }
    const parameters = [...paramSet];

    const explicitResources = new Set((input.resources || []).map(r => r.trim().toLowerCase()).filter(Boolean));
    const resources = fields.filter(f =>
        explicitResources.size > 0
            ? explicitResources.has(f.toLowerCase())
            : RESOURCE_HINT_RE.test(f)
    );

    const fieldNodes = fields.map(fieldName => [
        '\t\t<field xsi:type="DataSetFieldField">',
        `\t\t\t<dataPath>${escapeXmlText(fieldName)}</dataPath>`,
        `\t\t\t<field>${escapeXmlText(fieldName)}</field>`,
        '\t\t\t<title xsi:type="v8:LocalStringType">',
        `\t\t\t\t<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText(fieldName)}</v8:content></v8:item>`,
        '\t\t\t</title>',
        '\t\t</field>',
    ].join('\n')).join('\n');

    const totalNodes = resources.map(resName => [
        '\t<totalField>',
        `\t\t<dataPath>${escapeXmlText(resName)}</dataPath>`,
        `\t\t<expression>Сумма(${escapeXmlText(resName)})</expression>`,
        '\t</totalField>',
    ].join('\n')).join('\n');

    const paramNodes = parameters.map(pName => [
        '\t<parameter>',
        `\t\t<name>${escapeXmlText(pName)}</name>`,
        '\t\t<title xsi:type="v8:LocalStringType">',
        `\t\t\t<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText(pName)}</v8:content></v8:item>`,
        '\t\t</title>',
        '\t\t<useRestriction>false</useRestriction>',
        '\t</parameter>',
    ].join('\n')).join('\n');

    const selectedFieldsXml = fields.map(f => `\t\t\t\t\t<dcsset:item xsi:type="dcsset:SelectedItemField"><dcsset:field>${escapeXmlText(f)}</dcsset:field></dcsset:item>`).join('\n');
    const reportTitle = (input.title || 'ОсновнойОтчётСКД').trim();

    const xmlLines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:dcsset="http://v8.1c.ru/8.1/data-composition-system/settings">`,
        '\t<dataSource>',
        '\t\t<name>ИсточникДанных1</name>',
        '\t\t<dataSourceType>Local</dataSourceType>',
        '\t</dataSource>',
        `\t<!-- ${escapeXmlComment(reportTitle)} -->`,
        '\t<dataSet xsi:type="DataSetQuery">',
        '\t\t<name>ОсновнойНабор</name>',
        fieldNodes,
        '\t\t<dataSource>ИсточникДанных1</dataSource>',
        '\t\t<query>',
        escapeXmlText(queryText),
        '</query>',
        `\t\t<autoFillFields>${fields.length === 0 ? 'true' : 'false'}</autoFillFields>`,
        '\t</dataSet>',
        totalNodes,
        paramNodes,
        '\t<settingsVariant>',
        '\t\t<dcsset:name>Основной</dcsset:name>',
        '\t\t<dcsset:presentation xsi:type="v8:LocalStringType">',
        `\t\t\t<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText(reportTitle)}</v8:content></v8:item>`,
        '\t\t</dcsset:presentation>',
        '\t\t<dcsset:settings>',
        '\t\t\t<dcsset:selection>',
        selectedFieldsXml,
        '\t\t\t</dcsset:selection>',
        '\t\t</dcsset:settings>',
        '\t</settingsVariant>',
        '</DataCompositionSchema>',
    ].filter(Boolean);

    void extractAllBslMethods;
    return {
        xml: xmlLines.join('\n'),
        fieldsCount: fields.length,
        resourcesCount: resources.length,
        parametersCount: parameters.length,
        fields,
        resources,
        parameters,
    };
}
