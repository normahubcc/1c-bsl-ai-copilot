import * as vscode from 'vscode';
import { workspaceRoot, isBslDocument } from '../../../shared/config/workspace';
import { MultiTabScanner } from '../../../multiTabScanner';
import { EditorSnapshot } from '../model/snapshot';
import { editorProjectUri, snapshotDocument, snapshotMatches } from './vscodeSnapshot';
import { targetRevision } from './lifecycle';
import { projectContextEpoch } from '../../project-context/model/contextEpoch';

export interface CapturedTaskContext {
    readonly root: string;
    readonly code: string;
    readonly neighbors: string;
    readonly origin: 'editor' | 'snippet' | 'workspace';
    readonly projectUri: string | null;
    readonly source: EditorSnapshot | null;
    readonly enclosingHeader?: string;
}

// Serialized fields and model answers cannot manufacture a native capture capability.
const captures = new WeakMap<CapturedTaskContext, () => boolean>();

const MAX_TASK_CONTEXT_CHARS = 16000;
const PROC_START_RE = /^\s*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/i;
const PROC_END_RE = /^\s*(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i;
const INLINE_PROC_END_RE = /(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i;

function findLineIndex(lineStarts: number[], offset: number): number {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (lineStarts[mid] <= offset) low = mid;
        else high = mid - 1;
    }
    return low;
}

/** Extract the enclosing BSL procedure/function or a cursor-centered line window within maxChars. */
export function extractTaskContextWindow(
    fullText: string,
    cursorOffset: number,
    maxChars: number = MAX_TASK_CONTEXT_CHARS
): string {
    if (fullText.length <= maxChars) return fullText;
    const clampedOffset = Math.max(0, Math.min(fullText.length, cursorOffset));
    const lineStarts: number[] = [0];
    for (let i = 0; i < fullText.length; i++) {
        if (fullText.charCodeAt(i) === 10) lineStarts.push(i + 1);
    }
    const lineCount = lineStarts.length;
    const lineEndOffset = (lineIdx: number): number =>
        lineIdx + 1 < lineCount ? lineStarts[lineIdx + 1] : fullText.length;
    const lineText = (lineIdx: number): string =>
        fullText.slice(lineStarts[lineIdx], lineEndOffset(lineIdx)).replace(/\r?\n$/, '');

    const cursorLine = findLineIndex(lineStarts, clampedOffset);

    let headerLine = -1;
    for (let i = cursorLine; i >= 0; i--) {
        const text = lineText(i);
        if (i < cursorLine && (PROC_END_RE.test(text) || (PROC_START_RE.test(text) && INLINE_PROC_END_RE.test(text)))) break;
        if (PROC_START_RE.test(text)) {
            headerLine = i;
            break;
        }
    }

    let procStartLine = headerLine;
    let procEndLine = -1;
    if (headerLine >= 0) {
        let directives = 0;
        for (let i = headerLine - 1; i >= 0 && directives < 4; i--) {
            const trimmed = lineText(i).trim();
            if (/^&/.test(trimmed)) {
                directives++;
                procStartLine = i;
                continue;
            }
            if (!trimmed || trimmed.startsWith('//')) continue;
            break;
        }
        for (let i = Math.max(headerLine, cursorLine); i < lineCount; i++) {
            const lt = lineText(i);
            if (PROC_END_RE.test(lt) || (i === headerLine && INLINE_PROC_END_RE.test(lt))) {
                procEndLine = i;
                break;
            }
        }
    }

    if (procStartLine >= 0 && procEndLine >= cursorLine) {
        const coreLen = lineEndOffset(procEndLine) - lineStarts[procStartLine];
        if (coreLen <= maxChars) {
            let startLine = procStartLine;
            let endLine = procEndLine;
            const neighborCap = Math.min(maxChars, coreLen + 2000);
            const minLine = Math.max(0, procStartLine - 12);
            const maxLine = Math.min(lineCount - 1, procEndLine + 12);
            let expanded = true;
            while (expanded) {
                expanded = false;
                if (startLine > minLine && lineEndOffset(endLine) - lineStarts[startLine - 1] <= neighborCap) {
                    startLine--;
                    expanded = true;
                }
                if (endLine < maxLine && lineEndOffset(endLine + 1) - lineStarts[startLine] <= neighborCap) {
                    endLine++;
                    expanded = true;
                }
            }
            return fullText.slice(lineStarts[startLine], lineEndOffset(endLine));
        }
    }

    const beforeBudget = Math.floor(maxChars * 0.65);
    const targetStart = Math.max(0, clampedOffset - beforeBudget);
    let winStartLine = findLineIndex(lineStarts, targetStart);
    if (lineStarts[winStartLine] < targetStart && winStartLine + 1 <= cursorLine) {
        winStartLine++;
    }
    if (lineEndOffset(cursorLine) - lineStarts[winStartLine] > maxChars) {
        winStartLine = cursorLine;
    }

    let headerPrefix = '';
    if (procStartLine >= 0 && procStartLine < winStartLine && headerLine >= 0) {
        const rawHeader = fullText.slice(lineStarts[procStartLine], lineEndOffset(headerLine)).replace(/\r?\n$/, '');
        if (rawHeader.length <= 600) {
            const candidatePrefix = `${rawHeader}\n// ...\n`;
            if (candidatePrefix.length + (lineEndOffset(cursorLine) - lineStarts[winStartLine]) <= maxChars) {
                headerPrefix = candidatePrefix;
            }
        }
    }

    const bodyBudget = maxChars - headerPrefix.length;
    let winEndLine = cursorLine;
    while (winEndLine + 1 < lineCount && lineEndOffset(winEndLine + 1) - lineStarts[winStartLine] <= bodyBudget) {
        winEndLine++;
    }
    while (winStartLine > 0 && lineEndOffset(winEndLine) - lineStarts[winStartLine - 1] <= bodyBudget) {
        winStartLine--;
    }

    const slice = fullText.slice(lineStarts[winStartLine], lineEndOffset(winEndLine));
    return (headerPrefix + slice).slice(0, maxChars);
}

/** Locate enclosing BSL procedure/function bounds around `cursorOffset` for safe replacement targets. */
export function findEnclosingBslProcedure(
    fullText: string,
    cursorOffset: number
): { readonly startOffset: number; readonly endOffset: number; readonly headerText: string; readonly methodName: string } | undefined {
    if (!fullText) return undefined;
    const clampedOffset = Math.max(0, Math.min(fullText.length, cursorOffset));
    const lineStarts: number[] = [0];
    for (let i = 0; i < fullText.length; i++) {
        if (fullText.charCodeAt(i) === 10) lineStarts.push(i + 1);
    }
    const lineCount = lineStarts.length;
    const lineEnd = (idx: number) => (idx + 1 < lineCount ? lineStarts[idx + 1] : fullText.length);
    const lineBody = (idx: number) => fullText.slice(lineStarts[idx], lineEnd(idx)).replace(/\r?\n$/, '');
    const cursorLine = findLineIndex(lineStarts, clampedOffset);

    let headerLine = -1;
    let methodName = '';
    for (let i = cursorLine; i >= 0; i--) {
        const lt = lineBody(i);
        if (i < cursorLine && (PROC_END_RE.test(lt) || (PROC_START_RE.test(lt) && INLINE_PROC_END_RE.test(lt)))) break;
        const m = lt.match(PROC_START_RE);
        if (m) {
            headerLine = i;
            methodName = m[1];
            break;
        }
    }
    if (headerLine < 0) return undefined;

    let procStartLine = headerLine;
    let directives = 0;
    for (let i = headerLine - 1; i >= 0 && directives < 4; i--) {
        const trimmed = lineBody(i).trim();
        if (/^&/.test(trimmed)) {
            directives++;
            procStartLine = i;
            continue;
        }
        if (!trimmed || trimmed.startsWith('//')) continue;
        break;
    }

    let procEndLine = -1;
    for (let i = Math.max(headerLine, cursorLine); i < lineCount; i++) {
        const lt = lineBody(i);
        if (PROC_END_RE.test(lt) || (i === headerLine && INLINE_PROC_END_RE.test(lt))) {
            procEndLine = i;
            break;
        }
    }
    if (procEndLine < cursorLine) return undefined;

    const endOffset = lineStarts[procEndLine] + lineBody(procEndLine).length;
    const headerText = fullText.slice(lineStarts[procStartLine], lineStarts[headerLine] + lineBody(headerLine).length);
    return { startOffset: lineStarts[procStartLine], endOffset, headerText, methodName };
}

export function captureTaskContext(): CapturedTaskContext {
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    const bsl = isBslDocument(document) && !document?.isClosed;
    const projectUri = editorProjectUri(document);
    const root = projectUri ? workspaceRoot(document) : '';
    const source = bsl ? snapshotDocument(document!, targetRevision(document!.uri)) : null;
    let code = '';
    let enclosingHeader: string | undefined;
    if (bsl && editor && document) {
        if (!editor.selection.isEmpty) {
            code = document.getText(editor.selection).slice(0, MAX_TASK_CONTEXT_CHARS);
            const selStartOffset = typeof document.offsetAt === 'function' && editor.selection.start
                ? document.offsetAt(editor.selection.start)
                : 0;
            const enclosing = findEnclosingBslProcedure(document.getText(), selStartOffset);
            if (enclosing && enclosing.startOffset < selStartOffset && enclosing.headerText.length <= 600) {
                enclosingHeader = enclosing.headerText;
            }
        } else {
            const cursorOffset = typeof document.offsetAt === 'function' && editor.selection?.active
                ? document.offsetAt(editor.selection.active)
                : 0;
            code = extractTaskContextWindow(document.getText(), cursorOffset, MAX_TASK_CONTEXT_CHARS);
        }
    }
    const neighborSummary = () => bsl && projectUri ? MultiTabScanner.getOpenModulesContext(document).slice(0, 8000) : '';
    const neighbors = neighborSummary();
    const epoch = root ? projectContextEpoch(root) : '';
    const context: CapturedTaskContext = Object.freeze({
        root, code, neighbors, origin: bsl ? 'editor' : 'workspace', projectUri, source,
        ...(enclosingHeader ? { enclosingHeader } : {}),
    });
    captures.set(context, () => {
        if (root && epoch !== projectContextEpoch(root)) return false;
        if (projectUri && !(vscode.workspace.workspaceFolders || []).some(folder => folder.uri.toString() === projectUri)) return false;
        if (!source) return true;
        return snapshotMatches(document!, targetRevision(document!.uri), source) &&
            neighborSummary() === neighbors;
    });
    return context;
}

/** Explicit pasted text never borrows an unrelated active editor's project or neighbors. */
export function captureSnippetContext(code: string): CapturedTaskContext {
    if (typeof code !== 'string') throw new Error('Укажите текст фрагмента.');
    const context: CapturedTaskContext = Object.freeze({ root: '', code: code.slice(0, 16000), neighbors: '', origin: 'snippet', projectUri: null, source: null });
    captures.set(context, () => true);
    return context;
}

export function taskContextIsCurrent(context: CapturedTaskContext): boolean {
    try { return captures.get(context)?.() === true; }
    catch { return false; }
}

export function assertCapturedTaskContext(context: CapturedTaskContext): void {
    if (!captures.has(context)) throw new Error('Контекст задачи не захвачен редактором. Повторите действие.');
    if (!taskContextIsCurrent(context)) throw new Error('Исходный контекст изменился. Повторите генерацию.');
}
