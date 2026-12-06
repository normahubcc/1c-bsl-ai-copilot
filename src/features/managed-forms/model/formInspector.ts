import * as fs from 'node:fs';
import * as path from 'node:path';
import { BSLTokenizer, BSLToken, BSLTokenType } from '../../../bslTokenizer';
import { queryExecutable } from '../../../entities/query/model/source';
import { QueryBuilder, QueryIssue } from '../../../queryBuilder';
import { assertAllowedMcpPath } from '../../../shared/security/ignorePolicy';
import { extractAllBslMethods } from '../../cfe/model/cfeToolkit';

const MAX_FORM_XML_BYTES = 8 * 1024 * 1024;
const MAX_PARSED_FORM_CACHE = 32;

export interface ParsedFormAttribute {
    readonly name: string;
    readonly isMain: boolean;
    readonly types: string[];
    readonly columns: string[];
    readonly dynamicList?: {
        readonly mainTable?: string;
        readonly customQuery: boolean;
        readonly queryText?: string;
    };
}

export interface ParsedFormElement {
    readonly name: string;
    readonly kind: string;
    readonly dataPath?: string;
    readonly events: Readonly<Record<string, string>>;
}

export interface ParsedManagedForm {
    readonly format: 'designer' | 'edt';
    readonly attributes: readonly ParsedFormAttribute[];
    readonly commands: readonly { readonly name: string; readonly action?: string }[];
    readonly elements: readonly ParsedFormElement[];
}

export interface ManagedFormIssue extends QueryIssue {
    readonly elementOrMethod?: string;
}

export interface ManagedFormInspectionResult {
    readonly recognized: boolean;
    readonly format: 'designer' | 'edt' | 'unknown';
    readonly attributesCount: number;
    readonly commandsCount: number;
    readonly elementsCount: number;
    readonly issuesCount: number;
    readonly issues: ManagedFormIssue[];
    readonly contextSummary: string;
    readonly report: string;
}

const formFileCache = new Map<string, { mtimeMs: number; size: number; parsed: ParsedManagedForm }>();

function decodeXmlEntities(raw: string): string {
    return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+|<)/g, (_full, cdata: string | undefined, plain: string | undefined) => {
        if (cdata !== undefined) return cdata;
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

function extractBalancedTagBlocks(xml: string, tagName: string): Array<{ attrs: string; body: string }> {
    const blocks: Array<{ attrs: string; body: string }> = [];
    const openRe = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b([^>]*)>`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = openRe.exec(xml)) !== null) {
        if (match[0].endsWith('/>')) continue;
        const openEnd = match.index + match[0].length;
        const tokenRe = new RegExp(`<(\\/?)(?:[A-Za-z0-9_-]+:)?${tagName}\\b([^>]*)>`, 'gi');
        tokenRe.lastIndex = openEnd;
        let depth = 1;
        let inner: RegExpExecArray | null;
        while ((inner = tokenRe.exec(xml)) !== null) {
            if (inner[1] === '/') {
                depth--;
                if (depth === 0) {
                    blocks.push({ attrs: match[1] || '', body: xml.slice(openEnd, inner.index) });
                    openRe.lastIndex = inner.index + inner[0].length;
                    break;
                }
            } else if (!inner[0].endsWith('/>')) {
                depth++;
            }
        }
    }
    return blocks;
}

function readDirectOrFirstTag(body: string, tagName: string): string {
    const m = body.match(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, 'i'));
    return m ? decodeXmlEntities(m[1]).trim() : '';
}

function stripNestedBlock(body: string, tagName: string): string {
    return body.replace(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>[\\s\\S]*?<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, 'gi'), '');
}

function parseFormElements(xml: string, isEdt: boolean): ParsedFormElement[] {
    const elements: ParsedFormElement[] = [];
    const seenNames = new Set<string>();

    const collectEvents = (ownBody: string): Record<string, string> => {
        const events: Record<string, string> = {};
        for (const ev of ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?Event\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?Event>/gi)) {
            events[ev[1].trim()] = ev[2].trim();
        }
        for (const ev of ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?handlers\b[^>]*>\s*<(?:[A-Za-z0-9_-]+:)?event>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?event>\s*<(?:[A-Za-z0-9_-]+:)?name>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?name>\s*<\/(?:[A-Za-z0-9_-]+:)?handlers>/gi)) {
            events[ev[1].trim()] = ev[2].trim();
        }
        return events;
    };

    const pushElement = (kind: string, attrs: string, body: string, childTags: readonly string[]) => {
        if (elements.length >= 120) return;
        let strippedOwn = body;
        for (const ct of childTags) {
            strippedOwn = stripNestedBlock(strippedOwn, ct);
        }
        const name = attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(strippedOwn, 'name') || readDirectOrFirstTag(strippedOwn, 'Name');
        if (name && !seenNames.has(name)) {
            seenNames.add(name);
            const dataPath = readDirectOrFirstTag(strippedOwn, 'DataPath') || readDirectOrFirstTag(strippedOwn, 'dataPath') || undefined;
            const events = collectEvents(strippedOwn);
            elements.push({ name, kind, ...(dataPath ? { dataPath } : {}), events });
        }
        for (const ct of childTags) {
            for (const subContainer of extractBalancedTagBlocks(body, ct)) {
                walkContainer(subContainer.body, ct);
            }
        }
    };

    const designerTags = ['InputField', 'Table', 'Button', 'CheckBoxField', 'LabelField', 'RadioButtonField', 'SpreadSheetDocumentField', 'UsualGroup', 'Pages', 'Page', 'CommandBar'];
    const walkContainer = (containerBody: string, tagHint?: string) => {
        if (elements.length >= 120) return;
        if (isEdt) {
            for (const blk of extractBalancedTagBlocks(containerBody, 'items')) {
                const kind = blk.attrs.match(/xsi:type\s*=\s*"(?:[^:]+:)?([^"]+)"/i)?.[1] || 'FormField';
                pushElement(kind, blk.attrs, blk.body, ['items', 'extendedTooltip', 'contextMenu', 'autoCommandBar']);
            }
            return;
        }
        if (tagHint === 'AutoCommandBar') return;
        const cleanBody = containerBody.replace(/<(?:[A-Za-z0-9_-]+:)?AutoCommandBar\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?AutoCommandBar>/gi, '');
        for (const tag of designerTags) {
            for (const blk of extractBalancedTagBlocks(cleanBody, tag)) {
                pushElement(tag, blk.attrs, blk.body, ['ChildItems']);
            }
        }
    };

    if (isEdt) {
        const rootFormBody = xml;
        for (const blk of extractBalancedTagBlocks(rootFormBody, 'items')) {
            const kind = blk.attrs.match(/xsi:type\s*=\s*"(?:[^:]+:)?([^"]+)"/i)?.[1] || 'FormField';
            pushElement(kind, blk.attrs, blk.body, ['items', 'extendedTooltip', 'contextMenu', 'autoCommandBar']);
        }
    } else {
        const withoutAcb = xml.replace(/<(?:[A-Za-z0-9_-]+:)?AutoCommandBar\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?AutoCommandBar>/gi, '');
        const rootChildren = extractBalancedTagBlocks(withoutAcb, 'ChildItems')[0]?.body || '';
        if (rootChildren) walkContainer(rootChildren);
    }

    return elements;
}

/** Parse 1C Designer `Form.xml` or 1C:EDT `.form` XML into attributes, DynamicList metadata, commands, and elements. */
export function parseManagedFormXml(rawXml: string): ParsedManagedForm | null {
    const xml = (rawXml || '').replace(/^\uFEFF/, '');
    const isEdt = /<(?:[A-Za-z0-9_-]+:)?Form\b[^>]*xmlns(?::form)?=["'][^"']*(?:xcore\/forms|g5\.1c\.ru\/v8\/dt\/form)/i.test(xml) || /<form:Form\b/i.test(xml);
    const isDesigner = /<(?:[A-Za-z0-9_-]+:)?Form\b/i.test(xml);
    if (!isDesigner) return null;

    const format: 'designer' | 'edt' = isEdt ? 'edt' : 'designer';
    const attributes: ParsedFormAttribute[] = [];

    const attrContainerMatch = format === 'edt'
        ? xml
        : (extractBalancedTagBlocks(xml, 'Attributes')[0]?.body || xml);

    const attrTag = format === 'edt' ? 'attributes' : 'Attribute';
    for (const block of extractBalancedTagBlocks(attrContainerMatch, attrTag)) {
        const nameAttr = block.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim();
        const ownBody = stripNestedBlock(block.body, format === 'edt' ? 'columns' : 'Columns');
        const name = nameAttr || readDirectOrFirstTag(ownBody, 'name') || readDirectOrFirstTag(ownBody, 'Name');
        if (!name) continue;
        const isMain = /<MainAttribute>\s*true\s*<\/MainAttribute>|<main>\s*true\s*<\/main>/i.test(ownBody);
        const types = [
            ...ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?(?:Type|types)\b[^>]*>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?(?:Type|types)>/gi),
        ].map(m => m[1].trim()).filter(Boolean);

        const colBlocks = extractBalancedTagBlocks(block.body, format === 'edt' ? 'columns' : 'Column');
        const columns: string[] = [];
        for (const col of colBlocks) {
            const colName = col.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(col.body, 'name') || readDirectOrFirstTag(col.body, 'Name');
            if (colName) columns.push(colName);
        }

        let dynamicList: ParsedFormAttribute['dynamicList'];
        if (types.some(t => /DynamicList/i.test(t)) || /<(?:CustomQuery|customQuery|ManualQuery|manualQuery|MainTable|mainTable)\b/i.test(ownBody)) {
            const customQuery = /<(?:CustomQuery|customQuery|ManualQuery|manualQuery)>\s*true\s*<\/(?:CustomQuery|customQuery|ManualQuery|manualQuery)>/i.test(ownBody);
            const mainTable = readDirectOrFirstTag(ownBody, 'MainTable') || readDirectOrFirstTag(ownBody, 'mainTable') || undefined;
            const queryText = readDirectOrFirstTag(ownBody, 'QueryText') || readDirectOrFirstTag(ownBody, 'queryText') || undefined;
            dynamicList = { mainTable, customQuery, queryText };
        }

        attributes.push({ name, isMain, types: [...new Set(types)], columns, ...(dynamicList ? { dynamicList } : {}) });
    }

    const commands: Array<{ name: string; action?: string }> = [];
    const cmdContainer = format === 'edt' ? xml : (extractBalancedTagBlocks(xml, 'Commands')[0]?.body || '');
    const cmdTag = format === 'edt' ? 'formCommands' : 'Command';
    for (const block of extractBalancedTagBlocks(cmdContainer, cmdTag)) {
        const name = block.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(block.body, 'name');
        const action = readDirectOrFirstTag(block.body, 'Action') || readDirectOrFirstTag(block.body, 'action') || undefined;
        if (name) commands.push({ name, action });
    }

    const elements = parseFormElements(xml, isEdt);

    return { format, attributes, commands, elements };
}

/** Resolve sibling Designer `Form.xml` or EDT `.form` descriptor when active file is a Form Module. */
export function resolveSiblingFormXmlPath(bslFilePath: string): string | undefined {
    if (!bslFilePath) return undefined;
    const resolved = path.resolve(bslFilePath);
    const norm = resolved.replace(/\\/g, '/');

    const designerMatch = norm.match(/^(.+\/(?:Forms|Формы)\/[^/]+)\/Ext\/Form\/Module\.bsl$/i);
    if (designerMatch) {
        const candidate = path.join(designerMatch[1], 'Ext', 'Form.xml');
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }

    const edtMatch = norm.match(/^(.+\/(?:Forms|Формы)\/([^/]+))\/Module\.bsl$/i);
    if (edtMatch) {
        for (const fileName of [`${edtMatch[2]}.form`, 'Form.form']) {
            const candidate = path.join(edtMatch[1], fileName);
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
        }
    }

    return undefined;
}

/** Load and memoize parsed Managed Form structure for an active BSL form module file. */
export function loadParsedFormForBslFile(bslFilePath: string): ParsedManagedForm | null {
    const formPath = resolveSiblingFormXmlPath(bslFilePath);
    if (!formPath) return null;
    try {
        const stats = fs.statSync(formPath);
        if (!stats.isFile() || stats.size > MAX_FORM_XML_BYTES) return null;
        const cached = formFileCache.get(formPath);
        if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
            return cached.parsed;
        }
        const parsed = parseManagedFormXml(fs.readFileSync(formPath, 'utf8'));
        if (!parsed) return null;
        if (formFileCache.size >= MAX_PARSED_FORM_CACHE) {
            const oldest = formFileCache.keys().next().value;
            if (oldest !== undefined) formFileCache.delete(oldest);
        }
        formFileCache.set(formPath, { mtimeMs: stats.mtimeMs, size: stats.size, parsed });
        return parsed;
    } catch {
        return null;
    }
}

/** Render compact prompt block describing form attributes, DynamicList, UI elements, and commands. */
export function formatFormContextForPrompt(parsed: ParsedManagedForm, maxChars = 3500): string {
    const lines: string[] = [`// Контекст Управляемой формы (${parsed.format}):`];
    if (parsed.attributes.length > 0) {
        lines.push('// Реквизиты формы:');
        for (const attr of parsed.attributes.slice(0, 35)) {
            const roleTag = attr.isMain ? ' [Основной]' : '';
            const typeTag = attr.types.length ? `: ${attr.types.slice(0, 4).join(', ')}` : '';
            const colsTag = attr.columns.length ? ` | Колонки: ${attr.columns.slice(0, 16).join(', ')}` : '';
            const dlTag = attr.dynamicList
                ? ` | ДинСписок(${attr.dynamicList.mainTable || '?'}${attr.dynamicList.customQuery ? ', ПроизвольныйЗапрос' : ''})`
                : '';
            lines.push(`//   Объект/Форма.${attr.name}${roleTag}${typeTag}${colsTag}${dlTag}`);
        }
    }
    if (parsed.elements.length > 0) {
        const elSummaries = parsed.elements.slice(0, 30).map(el => el.dataPath ? `${el.name}(${el.dataPath})` : el.name);
        lines.push(`// Элементы формы: ${elSummaries.join(', ')}`);
    }
    if (parsed.commands.length > 0) {
        const cmdSummaries = parsed.commands.slice(0, 25).map(c => c.action ? `${c.name}->${c.action}` : c.name);
        lines.push(`// Команды формы: ${cmdSummaries.join(', ')}`);
    }
    return lines.join('\n').slice(0, maxChars);
}

/** Deterministic ITS-FORM-002 check safe to run on live keystroke tokens (`ПриАктивизацииСтроки` server call). */
export function detectInlineFormAuditIssues(tokens: readonly BSLToken[]): Array<{
    line: number;
    rule: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    suggestion: string;
}> {
    const clean = tokens.filter(t => t.type !== BSLTokenType.COMMENT);
    const serverMethods = new Set<string>();
    const procs: Array<{ name: string; nameLower: string; directive: string; startIdx: number; endIdx: number; startLine: number }> = [];

    let pendingDir = '';
    for (let i = 0; i < clean.length; i++) {
        const tok = clean[i];
        if (tok.type === BSLTokenType.DIRECTIVE) {
            const dirLow = tok.value.toLowerCase();
            if (/^&(?:наклиенте|насервере|насерверебезконтекста|наклиентенасервере|наклиентенасерверебезконтекста|atclient|atserver|atservernocontext|atclientatserver|atclientatservernocontext)$/i.test(dirLow)) {
                pendingDir = dirLow;
            } else if (clean[i + 1]?.value === '(') {
                let pDepth = 1;
                i += 2;
                while (i < clean.length && pDepth > 0) {
                    if (clean[i].value === '(') pDepth++;
                    else if (clean[i].value === ')') pDepth--;
                    if (pDepth > 0) i++;
                }
            }
            continue;
        }
        const low = tok.value.toLowerCase();
        if (tok.type === BSLTokenType.KEYWORD && (low === 'процедура' || low === 'функция' || low === 'procedure' || low === 'function')) {
            const nameTok = clean[i + 1];
            const name = nameTok?.value || '';
            const nameLower = name.toLowerCase();
            if (name && /^&(?:насервере|насерверебезконтекста|atserver|atservernocontext)$/i.test(pendingDir)) {
                serverMethods.add(nameLower);
            }
            let endIdx = clean.length - 1;
            for (let j = i + 2; j < clean.length; j++) {
                const jLow = clean[j].value.toLowerCase();
                if (clean[j].type === BSLTokenType.KEYWORD && ['конецпроцедуры', 'конецфункции', 'endprocedure', 'endfunction'].includes(jLow)) {
                    endIdx = j;
                    break;
                }
            }
            if (name) {
                procs.push({ name, nameLower, directive: pendingDir, startIdx: i, endIdx, startLine: tok.line });
            }
            pendingDir = '';
            continue;
        }
        if (tok.type !== BSLTokenType.KEYWORD || (low !== 'асинх' && low !== 'async')) {
            pendingDir = '';
        }
    }

    const issues: Array<{ line: number; rule: string; severity: 'error' | 'warning' | 'info'; message: string; suggestion: string }> = [];
    for (const proc of procs) {
        if (!/(?:приактивизациистроки|onactivaterow)$/i.test(proc.nameLower)) continue;
        if (proc.directive && !/^&(?:наклиенте|atclient)$/i.test(proc.directive)) continue;
        let usesIdleHandler = false;
        let serverCallLine = 0;
        let calledServerName = '';

        for (let k = proc.startIdx + 2; k < proc.endIdx; k++) {
            const vLow = clean[k].value.toLowerCase();
            if (vLow === 'подключитьобработчикожидания' || vLow === 'attachidlehandler') {
                usesIdleHandler = true;
                break;
            }
            if (!serverCallLine && clean[k].type === BSLTokenType.IDENTIFIER && clean[k + 1]?.value === '(') {
                const prevDot = clean[k - 1]?.value === '.';
                const receiverLow = prevDot ? (clean[k - 2]?.value || '').toLowerCase() : '';
                const isLocalServerCall = (!prevDot || receiverLow === 'этаформа' || receiverLow === 'thisform') && serverMethods.has(vLow);
                const isCommonServerModuleCall = prevDot && /(?:вызовсервера|servercall)$/i.test(receiverLow);
                if (isLocalServerCall || isCommonServerModuleCall) {
                    serverCallLine = clean[k].line;
                    calledServerName = prevDot ? `${clean[k - 2]?.value}.${clean[k].value}` : clean[k].value;
                }
            }
        }

        if (!usesIdleHandler && serverCallLine > 0) {
            issues.push({
                line: serverCallLine,
                rule: 'ITS-FORM-002',
                severity: 'warning',
                message: `В обработчике "${proc.name}" обнаружен прямой серверный вызов "${calledServerName}()".`,
                suggestion: 'По стандарту ИТС отложите серверное чтение из ПриАктивизацииСтроки через ПодключитьОбработчикОжидания(..., 0.1, Ложь).',
            });
        }
    }

    return issues;
}

const FORM_STATE_SYMBOLS = [
    'объект', 'этаформа', 'элементы', 'модифицированность', 'параметры', 'толькопросмотр', 'команды', 'заголовок', 'условноеоформление',
    'реквизитформывзначение', 'значениевреквизитформы', 'данныеформывзначение', 'значениевданныеформы', 'поместитьвобъектформы',
    'thisobject', 'thisform', 'items', 'modified', 'parameters', 'readonly', 'commands', 'title',
    'formattributetovalue', 'valuetoformattribute', 'formdatatovalue', 'valuetoformdata',
];
const MANDATORY_SERVER_FORM_HANDLERS = new Set([
    'присозданиинасервере', 'oncreateatserver',
    'причтениинасервере', 'onreadatserver',
    'передзаписьюнасервере', 'beforewriteatserver',
    'призаписинасервере', 'onwriteatserver',
    'послезаписинасервере', 'afterwriteatserver',
    'обработкапроверкизаполнениянасервере', 'fillcheckprocessingatserver',
    'призагрузкеданныхизнастроекнасервере', 'onloaddatafromsettingsatserver',
    'присохраненииданныхвнастройкахнасервере', 'onsavedatainsettingsatserver',
    'обработкаоповещения', 'notificationprocessing',
]);

/** Inspect 1C Managed Form XML and optional Form Module BSL for DynamicList and client-server anti-patterns. */
export function inspectManagedForm(input: {
    formXml?: string;
    formPath?: string;
    moduleCode?: string;
    workspacePath?: string;
}): ManagedFormInspectionResult {
    let rawXml = input.formXml || '';
    if (!rawXml.trim() && input.formPath?.trim()) {
        const resolved = assertAllowedMcpPath(input.formPath, input.workspacePath?.trim() || undefined);
        const stats = fs.statSync(resolved);
        if (!stats.isFile() || stats.size > MAX_FORM_XML_BYTES) {
            throw new Error('Файл управляемой формы недоступен или превышает 8 МБ.');
        }
        rawXml = fs.readFileSync(resolved, 'utf8');
    }

    const parsed = rawXml.trim() ? parseManagedFormXml(rawXml) : null;
    const moduleCode = input.moduleCode || '';
    if (!parsed && !moduleCode.trim()) {
        return {
            recognized: false,
            format: 'unknown',
            attributesCount: 0,
            commandsCount: 0,
            elementsCount: 0,
            issuesCount: 1,
            issues: [{
                code: 'FORM-STRUCT-001',
                severity: 'error',
                message: 'XML управляемой формы (<Form>) или текст модуля формы не переданы.',
                recommendation: 'Передайте содержимое Form.xml/.form или путь formPath.',
            }],
            contextSummary: '',
            report: '## Анализ Управляемой формы\nОшибка: XML формы не распознан.',
        };
    }

    const issues: ManagedFormIssue[] = [];
    if (parsed) {
        for (const attr of parsed.attributes) {
            if (!attr.dynamicList) continue;
            if (attr.dynamicList.customQuery && !attr.dynamicList.mainTable) {
                issues.push({
                    code: 'ITS-FORM-001',
                    severity: 'warning',
                    elementOrMethod: attr.name,
                    message: `Динамический список "${attr.name}" использует произвольный запрос (CustomQuery=true) без заполненной основной таблицы (MainTable).`,
                    recommendation: 'Укажите ОсновнаяТаблица (MainTable), чтобы платформа корректно строила быстрое позиционирование, автонумерацию и чтение ключей.',
                });
            }
            if (attr.dynamicList.queryText) {
                const qRes = QueryBuilder.inspectQuery(attr.dynamicList.queryText);
                for (const qi of qRes.issues) {
                    issues.push({
                        ...qi,
                        elementOrMethod: attr.name,
                        message: `[ДинСписок "${attr.name}"] ${qi.message}`,
                    });
                }
            }
        }
    }

    if (moduleCode.trim()) {
        const tokens = BSLTokenizer.tokenize(moduleCode);
        for (const fi of detectInlineFormAuditIssues(tokens)) {
            issues.push({
                code: fi.rule,
                severity: fi.severity,
                line: fi.line,
                message: fi.message,
                recommendation: fi.suggestion,
            });
        }

        const formAttrNames = new Set((parsed?.attributes || []).map(a => a.name.toLowerCase()));
        const methods = extractAllBslMethods(moduleCode);
        const contextServerMethods = new Set(
            methods
                .filter(m => m.compilationDirective && /^&(?:НаСервере|AtServer)$/i.test(m.compilationDirective))
                .map(m => m.name.toLowerCase())
        );
        for (const m of methods) {
            if (!m.compilationDirective || !/^&(?:НаСервере|AtServer)$/i.test(m.compilationDirective)) continue;
            if (MANDATORY_SERVER_FORM_HANDLERS.has(m.name.toLowerCase())) continue;
            const bodyLow = queryExecutable(m.bodyText).toLowerCase();
            const callsSiblingContextServer = [...contextServerMethods].some(targetName =>
                targetName !== m.name.toLowerCase() && new RegExp(`(?<![\\w\\u0400-\\u04FF.])${targetName.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*\\(`, 'i').test(bodyLow)
            );
            const usesFormState = callsSiblingContextServer
                || FORM_STATE_SYMBOLS.some(sym => new RegExp(`(?<![\\w\\u0400-\\u04FF.])${sym}(?![\\w\\u0400-\\u04FF])`, 'i').test(bodyLow))
                || [...formAttrNames].some(attr => attr !== 'объект' && new RegExp(`(?<![\\w\\u0400-\\u04FF.])${attr.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}(?![\\w\\u0400-\\u04FF])`, 'i').test(bodyLow));
            if (!usesFormState) {
                issues.push({
                    code: 'ITS-FORM-003',
                    severity: 'info',
                    line: m.startLine,
                    elementOrMethod: m.name,
                    message: `Процедура/функция "${m.name}" помечена &НаСервере, но не обращается к контексту формы (ЭтаФорма/Объект/Элементы).`,
                    recommendation: `Замените &НаСервере на &НаСервереБезКонтекста для уменьшения трафика сериализации формы (предварительно проверьте параметры).`,
                });
            }
        }
    }

    const contextSummary = parsed ? formatFormContextForPrompt(parsed) : '';
    const reportLines: string[] = [
        '## Анализ Управляемой формы 1С',
        parsed
            ? `Формат: **${parsed.format}**, реквизитов: ${parsed.attributes.length}, элементов: ${parsed.elements.length}, команд: ${parsed.commands.length}.`
            : 'Анализ выполнен только по BSL-коду модуля формы.',
        '',
    ];
    if (issues.length === 0) {
        reportLines.push('Критичных проблем в настройках динамических списков и директивах формы не найдено.');
    } else {
        issues.forEach((iss, i) => {
            const tag = iss.severity === 'error' ? '[КРИТИЧНО]' : iss.severity === 'warning' ? '[ВНИМАНИЕ]' : '[СОВЕТ]';
            reportLines.push(`${i + 1}. **${tag} ${iss.code}**${iss.line ? ` (стр. ${iss.line})` : ''}: ${iss.message}`);
            reportLines.push(`   - Рекомендация: ${iss.recommendation}`);
        });
    }

    return {
        recognized: Boolean(parsed || moduleCode.trim()),
        format: parsed?.format ?? 'unknown',
        attributesCount: parsed?.attributes.length ?? 0,
        commandsCount: parsed?.commands.length ?? 0,
        elementsCount: parsed?.elements.length ?? 0,
        issuesCount: issues.length,
        issues,
        contextSummary,
        report: reportLines.join('\n'),
    };
}
