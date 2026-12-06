import * as vscode from 'vscode';
import { BSLToken, BSLTokenType, BSLTokenizer } from '../../../bslTokenizer';
import { maskedText } from '../../../shared/bsl/text';
import { StandardIssue } from '../../../types';

const RESERVED_BSL_STARTS = new Set([
    'новый', 'возврат', 'если', 'тогда', 'иначеесли', 'иначе', 'для', 'каждого',
    'из', 'по', 'пока', 'попытка', 'исключение', 'не', 'и', 'или',
    'new', 'return', 'if', 'then', 'elsif', 'else', 'for', 'each',
    'in', 'to', 'while', 'try', 'except', 'not', 'and', 'or'
]);

const PROC_START_RE = /^(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)(?![\w\u0400-\u04FF])/i;
const PROC_END_RE = /^(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i;
const SUPPRESS_LINE_RE = /^([\t ]*\/\/\s*normahub-disable-next-line\s+)([A-Z0-9-]+(?:\s*,\s*[A-Z0-9-]+)*)(.*)$/i;
const BSP_READ_RE = /(?<![\w\u0400-\u04FF.])([A-Za-zА-Яа-яЁё_][\w\u0400-\u04FF]*(?:\.[A-Za-zА-Яа-яЁё_][\w\u0400-\u04FF]*)*)\s*\.\s*ПолучитьОбъект\s*\(\s*\)\s*\.\s*([A-Za-zА-Яа-яЁё_][\w\u0400-\u04FF]*(?:\.[A-Za-zА-Яа-яЁё_][\w\u0400-\u04FF]*)*)/gi;
const NON_QUERYABLE_OBJECT_PROPS = new Set([
    'обменданными', 'движения', 'дополнительныесвойства', 'модифицированность',
    'уникальныйидентификатор', 'этоновый', 'метаданные',
    'dataexchange', 'registerrecords', 'additionalproperties',
]);

function documentEol(document: vscode.TextDocument): string {
    return document.eol === vscode.EndOfLine?.CRLF ? '\r\n' : '\n';
}

function clampLine(document: vscode.TextDocument, oneBasedLine: number): number {
    const maxIdx = Math.max(0, (document.lineCount || 1) - 1);
    return Math.max(0, Math.min(maxIdx, (oneBasedLine || 1) - 1));
}

function leadingWhitespace(lineText: string): string {
    return lineText.match(/^[\t ]*/)?.[0] ?? '';
}

function diagnosticRuleCode(diagnostic: vscode.Diagnostic): string {
    const raw = typeof diagnostic.code === 'object' && diagnostic.code !== null
        ? (diagnostic.code as { value: string | number }).value
        : diagnostic.code;
    return typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : '';
}

/**
 * Inserts or merges a canonical `// normahub-disable-next-line <RULE>` comment
 * right above the flagged line (matching `entities/audit/model/policy.ts`).
 */
export function computeLineSuppressionEdit(
    document: vscode.TextDocument,
    issueLineOneBased: number,
    rule: string
): vscode.WorkspaceEdit {
    const edit = new vscode.WorkspaceEdit();
    const normalizedRule = String(rule || '').trim().toUpperCase();
    if (!normalizedRule || document.lineCount <= 0) {
        return edit;
    }

    const lineIdx = clampLine(document, issueLineOneBased);
    const eol = documentEol(document);

    if (lineIdx > 0) {
        const prevText = document.lineAt(lineIdx - 1).text;
        const match = prevText.match(SUPPRESS_LINE_RE);
        if (match) {
            const existing = match[2].toUpperCase().split(/\s*,\s*/).filter(Boolean);
            if (!existing.includes(normalizedRule)) {
                const updated = `${match[1]}${match[2].trimEnd()}, ${normalizedRule}${match[3]}`;
                edit.replace(
                    document.uri,
                    new vscode.Range(new vscode.Position(lineIdx - 1, 0), new vscode.Position(lineIdx - 1, prevText.length)),
                    updated
                );
            }
            return edit;
        }
    }

    const indent = leadingWhitespace(document.lineAt(lineIdx).text);
    edit.insert(
        document.uri,
        new vscode.Position(lineIdx, 0),
        `${indent}// normahub-disable-next-line ${normalizedRule}${eol}`
    );
    return edit;
}

/**
 * Inserts an explicit 1C `БлокировкаДанных` block immediately after the
 * closing parenthesis of `Процедура ОбработкаПроведения(...)`.
 */
export function computeDataLockEdit(
    document: vscode.TextDocument,
    issueLineOneBased: number
): vscode.WorkspaceEdit | null {
    if (document.lineCount <= 0) {
        return null;
    }
    const startIdx = clampLine(document, issueLineOneBased);
    const scanEndIdx = Math.min(document.lineCount - 1, startIdx + 10);
    const eol = documentEol(document);

    const headerLines: string[] = [];
    for (let i = startIdx; i <= scanEndIdx; i++) {
        headerLines.push(document.lineAt(i).text);
    }
    const tokens = BSLTokenizer.tokenize(headerLines.join('\n'))
        .filter(tok => tok.type !== BSLTokenType.COMMENT);

    let parenDepth = 0;
    let sawOpeningParen = false;
    let headerEndIdx = startIdx;
    for (let idx = 0; idx < tokens.length; idx++) {
        const tok = tokens[idx];
        if (tok.value === '(') {
            sawOpeningParen = true;
            parenDepth++;
        } else if (tok.value === ')' && sawOpeningParen) {
            parenDepth--;
            if (parenDepth === 0) {
                headerEndIdx = startIdx + tok.line - 1;
                const nextTok = tokens[idx + 1];
                if (nextTok && /^(?:экспорт|export)$/i.test(nextTok.value)) {
                    headerEndIdx = startIdx + nextTok.line - 1;
                }
                break;
            }
        }
    }

    const headerIndent = leadingWhitespace(document.lineAt(startIdx).text);
    let bodyIndent = `${headerIndent}\t`;
    let insertIdx = headerEndIdx + 1;
    const varScanEnd = Math.min(document.lineCount - 1, headerEndIdx + 40);
    let inVarStmt = false;
    for (let i = headerEndIdx + 1; i <= varScanEnd; i++) {
        const text = document.lineAt(i).text;
        const trimmed = text.trim();
        if (!trimmed || trimmed.startsWith('//')) {
            insertIdx = i + 1;
            continue;
        }
        const ws = leadingWhitespace(text);
        if (ws.length > headerIndent.length && bodyIndent === `${headerIndent}\t`) {
            bodyIndent = ws;
        }
        if (/^(?:КонецПроцедуры|EndProcedure)(?![\w\u0400-\u04FF])/i.test(trimmed)) {
            break;
        }
        if (inVarStmt || /^(?:Перем|Var)(?![\w\u0400-\u04FF])/i.test(trimmed)) {
            insertIdx = i + 1;
            inVarStmt = !trimmed.includes(';');
            continue;
        }
        break;
    }

    const scaffold = [
        `${bodyIndent}Блокировка = Новый БлокировкаДанных;`,
        `${bodyIndent}ЭлементБлокировки = Блокировка.Добавить("РегистрНакопления.ИмяРегистра"); // TODO: укажите регистр`,
        `${bodyIndent}ЭлементБлокировки.Режим = РежимБлокировкиДанных.Исключительный;`,
        `${bodyIndent}ЭлементБлокировки.ИсточникДанных = Товары; // TODO: укажите ТЧ/таблицу ключей, иначе заблокируется вся таблица регистра`,
        `${bodyIndent}ЭлементБлокировки.ИспользоватьИзИсточникаДанных("Номенклатура", "Номенклатура"); // TODO: перечислите все измерения блокировки`,
        `${bodyIndent}Блокировка.Заблокировать();`
    ].join(eol);

    const edit = new vscode.WorkspaceEdit();
    if (insertIdx < document.lineCount) {
        edit.insert(document.uri, new vscode.Position(insertIdx, 0), `${scaffold}${eol}`);
    } else {
        const prevLine = Math.max(0, document.lineCount - 1);
        const endPos = document.lineAt(prevLine).range.end;
        edit.insert(document.uri, endPos, `${eol}${scaffold}`);
    }
    return edit;
}

/**
 * Replaces void modal `Предупреждение(...)` / `Warning(...)` calls with the
 * non-blocking asynchronous platform API. Value-returning calls (`Вопрос`, etc.)
 * are intentionally left untouched so compilation behavior stays safe.
 */
export function computeAsyncWarningEdit(
    document: vscode.TextDocument,
    issueLineOneBased: number
): { readonly edit: vscode.WorkspaceEdit; readonly variant: 'ru' | 'en' } | null {
    if (document.lineCount <= 0) {
        return null;
    }
    const lineIdx = clampLine(document, issueLineOneBased);
    const lineText = document.lineAt(lineIdx).text;
    const tokens = BSLTokenizer.tokenize(lineText).filter(tok => tok.type !== BSLTokenType.COMMENT);

    for (let i = 0; i < tokens.length - 1; i++) {
        const tok = tokens[i];
        const low = tok.value.toLowerCase();
        if (low !== 'предупреждение' && low !== 'warning') {
            continue;
        }
        if (tok.type === BSLTokenType.STRING_LITERAL) {
            continue;
        }
        const prevLow = i > 0 ? tokens[i - 1].value.toLowerCase() : '';
        if (prevLow === '.' || prevLow === 'процедура' || prevLow === 'функция' || prevLow === 'procedure' || prevLow === 'function') {
            continue;
        }
        const openParen = tokens[i + 1];
        if (!openParen || openParen.value !== '(') {
            continue;
        }
        if (lineText.slice(tok.offset, tok.offset + tok.value.length) !== tok.value || lineText[openParen.offset] !== '(') {
            continue;
        }

        const variant: 'ru' | 'en' = low === 'warning' ? 'en' : 'ru';
        const replacement = variant === 'en'
            ? 'ShowMessageBox(Undefined, '
            : 'ПоказатьПредупреждение(Неопределено, ';

        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            document.uri,
            new vscode.Range(new vscode.Position(lineIdx, tok.offset), new vscode.Position(lineIdx, openParen.offset + 1)),
            replacement
        );
        return { edit, variant };
    }

    return null;
}

function isClientModuleFile(fileName: string | undefined): boolean {
    if (!fileName) return false;
    const norm = fileName.replace(/\\/g, '/');
    if (/(?:^|\/)(?:CommandModule|ManagedApplicationModule)\.bsl$/i.test(norm)) {
        return true;
    }
    if (/CommonModules\/[^/]*?(?:Клиент|Client)[^/]*?\/(?:Ext\/)?Module\.bsl$/i.test(norm)) {
        return !/(?:КлиентСервер|ClientServer|ВызовСервера|ServerCall)/i.test(norm);
    }
    return false;
}

function isLineInClientCompiledProcedure(document: vscode.TextDocument, lineIdx: number): boolean {
    if (isClientModuleFile(document.fileName)) {
        return true;
    }
    let headerIdx = -1;
    for (let i = lineIdx; i >= 0; i--) {
        const trimmed = document.lineAt(i).text.trim();
        if (i < lineIdx && /^(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i.test(trimmed)) {
            return false;
        }
        if (/^(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+/i.test(trimmed)) {
            headerIdx = i;
            break;
        }
    }
    if (headerIdx < 0) {
        return false;
    }
    let directivesSeen = 0;
    for (let i = headerIdx - 1; i >= 0 && directivesSeen < 4; i--) {
        const trimmed = document.lineAt(i).text.trim();
        if (!trimmed || trimmed.startsWith('//')) {
            continue;
        }
        if (/^&/.test(trimmed)) {
            directivesSeen++;
            if (/^&(?:НаКлиенте|AtClient)/i.test(trimmed)) {
                return true;
            }
            continue;
        }
        break;
    }
    return false;
}

/**
 * Replaces read-only `Ссылка.ПолучитьОбъект().Реквизит` chains with
 * `ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Ссылка, "Реквизит")`, skipping
 * assignments, method calls, indexing, comments, and string literals.
 */
export function computeBspAttributeReaderEdit(
    document: vscode.TextDocument,
    issueLineOneBased: number
): vscode.WorkspaceEdit | null {
    if (document.lineCount <= 0) {
        return null;
    }
    const lineIdx = clampLine(document, issueLineOneBased);
    if (isLineInClientCompiledProcedure(document, lineIdx)) {
        return null;
    }
    const lineText = document.lineAt(lineIdx).text;
    const hidden = BSLTokenizer.tokenize(lineText)
        .filter(tok => tok.type === BSLTokenType.COMMENT || tok.type === BSLTokenType.STRING_LITERAL);
    const executable = maskedText(lineText, hidden);
    if (/^\s*(?:Для\s+Каждого|For\s+Each)(?![\w\u0400-\u04FF])/i.test(executable)) {
        return null;
    }

    for (const match of executable.matchAll(BSP_READ_RE)) {
        if (match.index === undefined) {
            continue;
        }
        const receiver = match[1];
        const attrPath = match[2];
        const firstSegment = receiver.split('.')[0].toLowerCase();
        const attrHead = attrPath.split('.')[0].toLowerCase();
        if (RESERVED_BSL_STARTS.has(firstSegment) || NON_QUERYABLE_OBJECT_PROPS.has(attrHead)) {
            continue;
        }

        const tail = executable.slice(match.index + match[0].length);
        if (/^\s*(?:=|\(|\[)/.test(tail)) {
            continue;
        }

        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            document.uri,
            new vscode.Range(
                new vscode.Position(lineIdx, match.index),
                new vscode.Position(lineIdx, match.index + match[0].length)
            ),
            `ОбщегоНазначения.ЗначениеРеквизитаОбъекта(${receiver}, "${attrPath}")`
        );
        return edit;
    }

    return null;
}

function stripInlineComment(line: string): string {
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') {
            if (quoted && line[i + 1] === '"') {
                i++;
                continue;
            }
            quoted = !quoted;
        } else if (!quoted && line[i] === '/' && line[i + 1] === '/') {
            return line.slice(0, i);
        }
    }
    return line;
}

/**
 * Extracts the enclosing BSL procedure/function (with optional directive) around
 * `issueLineOneBased`, or a bounded line window clamped cleanly to `maxChars`.
 */
export function extractAuditContextWindow(
    document: vscode.TextDocument,
    issueLineOneBased: number,
    maxChars = 6000
): { readonly code: string; readonly startLine: number; readonly endLine: number } {
    if (document.lineCount <= 0 || maxChars <= 0) {
        return { code: '', startLine: 1, endLine: 1 };
    }

    const lineIdx = clampLine(document, issueLineOneBased);
    const maxScan = 400;
    const minIdx = Math.max(0, lineIdx - maxScan);
    const maxIdx = Math.min(document.lineCount - 1, lineIdx + maxScan);

    let procStart = -1;
    for (let i = lineIdx; i >= minIdx; i--) {
        const clean = stripInlineComment(document.lineAt(i).text).trim();
        if (i < lineIdx && PROC_END_RE.test(clean)) {
            break;
        }
        if (PROC_START_RE.test(clean)) {
            procStart = i;
            break;
        }
    }

    let procEnd = -1;
    if (procStart >= 0) {
        let directivesIncluded = 0;
        for (let i = procStart - 1; i >= 0 && directivesIncluded < 4; i--) {
            const trimmed = document.lineAt(i).text.trim();
            if (!trimmed || trimmed.startsWith('//')) {
                continue;
            }
            if (/^&[А-Яа-яЁёA-Za-z_]/i.test(trimmed)) {
                procStart = i;
                directivesIncluded += 1;
                continue;
            }
            break;
        }
        for (let i = lineIdx; i <= maxIdx; i++) {
            const clean = stripInlineComment(document.lineAt(i).text).trim();
            if (PROC_END_RE.test(clean)) {
                procEnd = i;
                break;
            }
        }
    }

    const collectRange = (fromIdx: number, toIdx: number): string => {
        const parts: string[] = [];
        for (let i = fromIdx; i <= toIdx; i++) {
            parts.push(document.lineAt(i).text);
        }
        return parts.join('\n');
    };

    if (procStart >= 0 && procEnd >= procStart) {
        const procText = collectRange(procStart, procEnd);
        if (procText.length <= maxChars) {
            return { code: procText, startLine: procStart + 1, endLine: procEnd + 1 };
        }
    }

    let winStart = lineIdx;
    let winEnd = lineIdx;
    let accLen = document.lineAt(lineIdx).text.length;
    if (accLen > maxChars) {
        return {
            code: document.lineAt(lineIdx).text.slice(0, maxChars),
            startLine: lineIdx + 1,
            endLine: lineIdx + 1
        };
    }

    const limitTop = Math.max(0, lineIdx - 20);
    const limitBot = Math.min(document.lineCount - 1, lineIdx + 20);
    while (winStart > limitTop || winEnd < limitBot) {
        let grew = false;
        if (winStart > limitTop) {
            const nextLen = document.lineAt(winStart - 1).text.length + 1;
            if (accLen + nextLen <= maxChars) {
                winStart--;
                accLen += nextLen;
                grew = true;
            }
        }
        if (winEnd < limitBot) {
            const nextLen = document.lineAt(winEnd + 1).text.length + 1;
            if (accLen + nextLen <= maxChars) {
                winEnd++;
                accLen += nextLen;
                grew = true;
            }
        }
        if (!grew) {
            break;
        }
    }

    return {
        code: collectRange(winStart, winEnd),
        startLine: winStart + 1,
        endLine: winEnd + 1
    };
}

const EXTERNAL_BSL_SOURCES = new Set([
    'bsl-language-server',
    'bsl-ls',
    'bslls',
    '1c-bsl',
    '1c:edt',
    'oscript-lsp'
]);

/** Extracts the final applyable executable BSL block from an AI explanation, guarding procedure structure. */
export function extractApplyableBslBlock(markdown: string, targetOriginalCode?: string): string | undefined {
    if (typeof markdown !== 'string' || !markdown.trim()) return undefined;
    const matches = [...markdown.matchAll(/(?:^|\n)```(?:bsl|1c)\s*\n([\s\S]*?)\n```(?=\s*(?:\n|$))/gi)];
    if (matches.length === 0) return undefined;

    const targetIsWholeProcedure = typeof targetOriginalCode === 'string'
        && /(?:^|\n)\s*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+[А-Яа-яЁёA-Za-z_]/i.test(targetOriginalCode)
        && /(?:^|\n)\s*(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i.test(targetOriginalCode);

    for (let idx = matches.length - 1; idx >= 0; idx--) {
        const candidate = (matches[idx][1] || '').trim();
        if (!candidate) continue;
        const tokens = BSLTokenizer.tokenize(candidate);
        const hasCode = tokens.some(t => t.type !== BSLTokenType.COMMENT && t.type !== BSLTokenType.UNKNOWN);
        if (!hasCode) continue;
        if (targetIsWholeProcedure) {
            const hasStart = /(?:^|\n)\s*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+[А-Яа-яЁёA-Za-z_]/i.test(candidate);
            const hasEnd = /(?:^|\n)\s*(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i.test(candidate);
            if (!hasStart || !hasEnd) {
                continue;
            }
        }
        return candidate;
    }
    return undefined;
}

export interface BSLCodeActionProviderOptions {
    readonly getIssues: (doc: vscode.TextDocument) => StandardIssue[];
    readonly translate: (text: string) => string;
}

/**
 * Provides deterministic Quick Fixes, 1-click AI Explain/Fix (for both 1C ITS
 * and external BSL Language Server diagnostics), and line suppression actions
 * while reading cached diagnostics at most once per call.
 */
export class BSLCodeActionProvider implements vscode.CodeActionProvider {
    constructor(private readonly options: BSLCodeActionProviderOptions) {}

    public provideCodeActions(
        document: vscode.TextDocument,
        _range: vscode.Range,
        context: vscode.CodeActionContext
    ): vscode.CodeAction[] {
        const allDiags = context.diagnostics || [];
        const relevant = allDiags.filter(
            diag => diag.source === '1C ITS' && Boolean(diagnosticRuleCode(diag))
        );
        const externalBsl = allDiags.filter(diag => {
            const src = typeof diag.source === 'string' ? diag.source.trim().toLowerCase() : '';
            return EXTERNAL_BSL_SOURCES.has(src);
        });
        if (relevant.length === 0 && externalBsl.length === 0) {
            return [];
        }

        const issues = relevant.length > 0 ? this.options.getIssues(document) : [];
        const translate = this.options.translate;
        const actions: vscode.CodeAction[] = [];
        const seen = new Set<string>();

        for (const diagnostic of externalBsl) {
            const rule = diagnosticRuleCode(diagnostic) || 'BSL-LS';
            const diagLine = diagnostic.range.start.line;
            const dedupKey = `ext:${rule}:${diagLine}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);

            const aiAction = new vscode.CodeAction(
                translate(`1C AI: объяснить и предложить исправление (${rule})`),
                vscode.CodeActionKind.QuickFix
            );
            aiAction.diagnostics = [diagnostic];
            aiAction.command = {
                command: 'normahub1c.explainAuditIssue',
                title: translate('Объяснить и предложить исправление с ИИ'),
                arguments: [
                    document.uri,
                    {
                        rule,
                        line: diagLine + 1,
                        message: diagnostic.message,
                        suggestion: `${diagnostic.source || 'BSL Language Server'}: ${diagnostic.message}`
                    }
                ]
            };
            actions.push(aiAction);
        }

        for (const diagnostic of relevant) {
            const rule = diagnosticRuleCode(diagnostic);
            const diagLine = diagnostic.range.start.line;
            const dedupKey = `${rule}:${diagLine}`;
            if (seen.has(dedupKey)) {
                continue;
            }

            const issue = issues.find(
                item => item.rule === rule && Math.max(0, item.line - 1) === diagLine
            );
            if (!issue) {
                continue;
            }
            seen.add(dedupKey);

            // 1. Deterministic auto-fix when safe
            if (issue.rule === 'ITS-LOCK-001') {
                const lockEdit = computeDataLockEdit(document, issue.line);
                if (lockEdit) {
                    const lockAction = new vscode.CodeAction(
                        translate('1C ITS: добавить шаблон БлокировкаДанных'),
                        vscode.CodeActionKind.QuickFix
                    );
                    lockAction.diagnostics = [diagnostic];
                    lockAction.edit = lockEdit;
                    actions.push(lockAction);
                }
            } else if (issue.rule === 'ITS-UI-003') {
                const asyncFix = computeAsyncWarningEdit(document, issue.line);
                if (asyncFix) {
                    const label = asyncFix.variant === 'en'
                        ? '1C ITS: заменить на ShowMessageBox(Undefined, ...)'
                        : '1C ITS: заменить на ПоказатьПредупреждение(Неопределено, ...)';
                    const uiAction = new vscode.CodeAction(
                        translate(label),
                        vscode.CodeActionKind.QuickFix
                    );
                    uiAction.isPreferred = true;
                    uiAction.diagnostics = [diagnostic];
                    uiAction.edit = asyncFix.edit;
                    actions.push(uiAction);
                }
            } else if (issue.rule === 'ITS-BSP-001') {
                const bspEdit = computeBspAttributeReaderEdit(document, issue.line);
                if (bspEdit) {
                    const bspAction = new vscode.CodeAction(
                        translate('1C BSP: заменить на ОбщегоНазначения.ЗначениеРеквизитаОбъекта(...)'),
                        vscode.CodeActionKind.QuickFix
                    );
                    bspAction.isPreferred = true;
                    bspAction.diagnostics = [diagnostic];
                    bspAction.edit = bspEdit;
                    actions.push(bspAction);
                }
            }

            // 2. 1-click AI Explain / Fix
            const aiAction = new vscode.CodeAction(
                translate(`1C AI: объяснить и предложить исправление (${issue.rule})`),
                vscode.CodeActionKind.QuickFix
            );
            aiAction.diagnostics = [diagnostic];
            aiAction.command = {
                command: 'normahub1c.explainAuditIssue',
                title: translate('Объяснить и предложить исправление с ИИ'),
                arguments: [document.uri, issue]
            };
            actions.push(aiAction);

            // 3. Canonical line suppression
            const suppressAction = new vscode.CodeAction(
                translate(`1C ITS: подавить ${issue.rule} на этой строке`),
                vscode.CodeActionKind.QuickFix
            );
            suppressAction.diagnostics = [diagnostic];
            suppressAction.edit = computeLineSuppressionEdit(document, issue.line, issue.rule);
            actions.push(suppressAction);

            // 4. Text recommendation fallback
            const hintAction = new vscode.CodeAction(
                translate(`1C ITS: показать рекомендацию для ${issue.rule}`),
                vscode.CodeActionKind.QuickFix
            );
            hintAction.diagnostics = [diagnostic];
            hintAction.command = {
                command: 'normahub1c.showAuditRecommendation',
                title: translate('Показать рекомендацию'),
                arguments: [issue]
            };
            actions.push(hintAction);
        }

        return actions;
    }
}
