import * as vscode from 'vscode';
import { isBslDocument } from '../../../shared/config/workspace';
import { targetRevision } from './targetLifecycle';
import { EditorSnapshot, editorSnapshotHash } from '../../../entities/editor-snapshot/model/snapshot';
import { snapshotDocument, snapshotMatches } from '../../../entities/editor-snapshot/api/vscodeSnapshot';
import { LocalTaskSpec } from '../../../entities/ai-task/model/draftTask';
import { createSingleFileChange, materializeSingleFileChange, SingleFileChange } from '../../../entities/code-change/model/singleFileChange';
import { sha256Text } from '../../../shared/lib/sha256';
import { jsonHash } from '../../../shared/lib/jsonContract';
import { parseQueryCandidateIdentity, QueryCandidateLease, QueryCandidateArtifact } from '../../../entities/validation/model/queryComparison';

export interface EditorTarget {
    document: vscode.TextDocument;
    uri: vscode.Uri;
    version: number;
    position: vscode.Position;
    selection?: vscode.Range;
    name: string;
    lifecycleRevision: number;
    readonly source: EditorSnapshot;
    readonly baseText?: string;
    readonly offsets: { readonly start: number; readonly end: number };
}

export interface PreviewTaskBinding {
    readonly task: LocalTaskSpec;
    readonly contentHash: string;
    readonly isCurrent: () => boolean;
}

export interface PreviewRefinementMeta {
    readonly iteration: number;
    readonly history: readonly string[];
    readonly refinable: boolean;
}

export type CaptureEditorTargetOptions =
    | string
    | {
        readonly allowAnySelection?: boolean;
        readonly explicitRange?: { readonly start: number; readonly end: number };
    };

export function captureEditorTarget(replaceTextOrOpts?: CaptureEditorTargetOptions): EditorTarget | undefined {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isBslDocument(editor.document)) return undefined;
    const document = editor.document;
    const lifecycleRevision = targetRevision(document.uri);
    const baseText = document.getText();
    let selection: vscode.Range | undefined;
    let start: number;
    let end: number;

    if (replaceTextOrOpts && typeof replaceTextOrOpts === 'object' && replaceTextOrOpts.explicitRange) {
        const clampedStart = Math.max(0, Math.min(baseText.length, replaceTextOrOpts.explicitRange.start));
        const clampedEnd = Math.max(clampedStart, Math.min(baseText.length, replaceTextOrOpts.explicitRange.end));
        if (clampedEnd > clampedStart && typeof document.positionAt === 'function') {
            selection = new vscode.Range(document.positionAt(clampedStart), document.positionAt(clampedEnd));
        }
        start = clampedStart;
        end = clampedEnd;
    } else if (replaceTextOrOpts && typeof replaceTextOrOpts === 'object' && replaceTextOrOpts.allowAnySelection) {
        if (!editor.selection.isEmpty) {
            const s = document.offsetAt(editor.selection.start);
            const e = document.offsetAt(editor.selection.end);
            if (e > s && e - s <= 16000) {
                selection = new vscode.Range(editor.selection.start, editor.selection.end);
                start = s;
                end = e;
            } else {
                start = document.offsetAt(editor.selection.active);
                end = start;
            }
        } else {
            start = document.offsetAt(editor.selection.active);
            end = start;
        }
    } else {
        const replaceText = typeof replaceTextOrOpts === 'string' ? replaceTextOrOpts : undefined;
        selection = replaceText !== undefined && !editor.selection.isEmpty && document.getText(editor.selection) === replaceText
            ? new vscode.Range(editor.selection.start, editor.selection.end) : undefined;
        start = document.offsetAt(selection?.start ?? editor.selection.active);
        end = selection ? document.offsetAt(selection.end) : start;
    }

    return Object.freeze({
        baseText: baseText.length <= 1024 * 1024 ? baseText : undefined, document: editor.document, uri: editor.document.uri, version: editor.document.version,
        lifecycleRevision,
        position: selection?.start ?? editor.selection.active, name: editor.document.fileName.split(/[/\\]/).pop() || 'BSL',
        selection, source: snapshotDocument(document, lifecycleRevision), offsets: Object.freeze({ start, end })
    });
}

export function captureRangeTarget(document: vscode.TextDocument, range: vscode.Range): EditorTarget | undefined {
    if (!document || !isBslDocument(document) || (document as { isClosed?: boolean }).isClosed) return undefined;
    const lifecycleRevision = targetRevision(document.uri);
    const baseText = document.getText();
    const start = document.offsetAt(range.start);
    const end = document.offsetAt(range.end);
    return Object.freeze({
        baseText: baseText.length <= 1024 * 1024 ? baseText : undefined,
        document,
        uri: document.uri,
        version: document.version,
        lifecycleRevision,
        position: range.start,
        name: document.fileName.split(/[/\\]/).pop() || 'BSL',
        selection: new vscode.Range(range.start, range.end),
        source: snapshotDocument(document, lifecycleRevision),
        offsets: Object.freeze({ start, end })
    });
}

/** Apply only code produced by the host, once, against the captured document version. */
export class PreviewStore {
    private nextId = 0;
    private applying = new Set<string>();
    private records = new Map<string, { code: string; language: string; target?: EditorTarget; change?: SingleFileChange; binding?: PreviewTaskBinding; meta?: PreviewRefinementMeta; applied?: boolean }>();

    add(code: string, language = 'bsl', target?: EditorTarget, binding?: PreviewTaskBinding, meta?: PreviewRefinementMeta) {
        if (binding && sha256Text(code) !== binding.contentHash) throw new Error('Содержимое результата изменилось. Повторите генерацию.');
        if (binding && target && binding.task.sourceSnapshotHash !== editorSnapshotHash(target.source)) throw new Error('Результат относится к другому исходному модулю. Повторите генерацию.');
        const change = language === 'bsl' && target ? createSingleFileChange(target.source, target.offsets, code, binding?.task.taskId) : undefined;
        const id = String(++this.nextId);
        const capturedBinding = binding ? Object.freeze({ task: binding.task, contentHash: binding.contentHash, isCurrent: binding.isCurrent }) : undefined;
        const capturedMeta = meta ? Object.freeze({ iteration: meta.iteration, history: Object.freeze([...meta.history]), refinable: Boolean(meta.refinable) }) : undefined;
        this.records.set(id, { code, language, target, change, binding: capturedBinding, meta: capturedMeta });
        if (this.records.size > 30) this.records.delete(this.records.keys().next().value!);
        return { reviewAvailable: !!change && typeof target?.baseText === 'string', previewId: id, targetName: target?.name, targetVersion: target?.version, replacesSelection: !!target?.selection,
            ...(change ? { changeSetId: change.changeSetId, baseSnapshotHash: change.baseSnapshotHash, candidateHash: change.contentHash } : {}),
            ...(binding ? { taskId: binding.task.taskId, candidateHash: binding.contentHash, sourceCurrent: binding.isCurrent(),
                comparisonAvailable: binding.task.kind === 'query' && !!target } : {}),
            ...(capturedMeta?.refinable ? { refinable: true, iteration: capturedMeta.iteration } : {}),
            executionVerified: false };
    }

    public getRefinementBase(id: string): { readonly code: string; readonly iteration: number; readonly history: readonly string[] } | undefined {
        const record = this.records.get(id);
        if (!record || record.applied || record.language !== 'bsl' || !record.meta?.refinable) {
            return undefined;
        }
        return {
            code: record.code,
            iteration: record.meta.iteration || 1,
            history: [...record.meta.history]
        };
    }

    captureReview(id: string) {
        const record = this.get(id), { target, change } = record;
        if (record.applied) throw new Error('Этот результат уже применён; предпросмотр устарел.');
        if (!target || !change || typeof target.baseText !== 'string') throw new Error('Для этого результата нет снимка изменения.');
        const isCurrent = () => this.records.get(id) === record && vscode.workspace.isTrusted === true &&
            snapshotMatches(target.document, targetRevision(target.uri), target.source) && (!record.binding || record.binding.isCurrent());
        if (!isCurrent()) throw new Error('Исходный контекст изменился. Повторите генерацию.');
        const after = materializeSingleFileChange(target.source, target.baseText, change, record.code);
        return Object.freeze({ before: target.baseText, after, name: target.name, version: target.version, isCurrent });
    }

    latestReviewId(): string | undefined {
        return [...this.records].reverse().find(([, record]) => record.change && typeof record.target?.baseText === 'string')?.[0];
    }

    captureQueryArtifact(id: string): QueryCandidateArtifact {
        const lease = this.captureQueryCandidate(id);
        const record = this.get(id), source = record.target!.source;
        return Object.freeze({ ...lease, code: record.code, scopeLabel: source.projectUri ?? source.sourceUri });
    }

    captureQueryCandidate(id: string): QueryCandidateLease {
        const record = this.get(id), { target, binding } = record;
        if (!target || !binding || binding.task.kind !== 'query' || !binding.task.sourceSnapshotHash) {
            throw new Error('Сравнение доступно для AI-запроса с исходным BSL-модулем.');
        }
        const isCurrent = () => this.records.get(id) === record && vscode.workspace.isTrusted === true &&
            binding.isCurrent() && snapshotMatches(target.document, targetRevision(target.uri), target.source) &&
            sha256Text(record.code) === binding.contentHash;
        if (!isCurrent()) throw new Error('Исходный контекст изменился. Повторите генерацию.');
        return Object.freeze({ identity: parseQueryCandidateIdentity({ schemaVersion: 1, taskId: binding.task.taskId,
            scopeHash: binding.task.scopeHash, snapshotHash: binding.task.sourceSnapshotHash, contextHash: jsonHash(binding.task),
            candidateHash: binding.contentHash, textHashEncoding: binding.task.textHashEncoding }), isCurrent });
    }

    async open(id: string): Promise<void> {
        const record = this.get(id);
        const doc = await vscode.workspace.openTextDocument({ content: record.code, language: record.language });
        await vscode.window.showTextDocument(doc);
    }

    async apply(id: string): Promise<string> {
        if (this.applying.has(id)) throw new Error('Этот результат уже применяется.');
        this.applying.add(id);
        try {
        const record = this.get(id), target = record.target;
        if (record.applied) throw new Error('Этот результат уже применён; предпросмотр устарел.');
        if (record.language !== 'bsl' || !target) throw new Error('Для результата нет исходного BSL-модуля. Откройте результат в отдельном редакторе.');
        const closed = () => target.document.isClosed || targetRevision(target.uri) !== target.lifecycleRevision;
        const assertCurrent = (document: vscode.TextDocument) => {
            if (closed() || document !== target.document) throw new Error('Исходный модуль закрыт или переоткрыт. Создайте предпросмотр повторно.');
            if (!isBslDocument(document) || !snapshotMatches(document, targetRevision(target.uri), target.source)) throw new Error('Исходный модуль изменён после генерации. Создайте результат повторно или откройте его отдельно.');
            if (record.binding && !record.binding.isCurrent()) throw new Error('Исходный контекст изменился. Повторите генерацию.');
            if (!record.change || record.change.contentHash !== sha256Text(record.code)) throw new Error('Содержимое результата изменилось. Повторите генерацию.');
        };
        assertCurrent(target.document);
        const doc = await vscode.workspace.openTextDocument(target.uri);
        assertCurrent(doc);
        const editor = await vscode.window.showTextDocument(doc);
        // Re-check after showTextDocument: editor activation may run other extensions.
        assertCurrent(editor.document);
        const change = record.change!;
        const applied = await editor.edit(edit => {
            assertCurrent(editor.document);
            const start = doc.positionAt(change.range.start), end = doc.positionAt(change.range.end);
            if (change.range.start === change.range.end) edit.insert(start, record.code);
            else edit.replace(new vscode.Range(start, end), record.code);
        });
        if (!applied) throw new Error('Не удалось вставить: файл может быть только для чтения.');
        record.applied = true;
        return `Код применён в ${target.name}`;
        } finally { this.applying.delete(id); }
    }

    private get(id: string) {
        const record = this.records.get(id);
        if (!record) throw new Error('Предпросмотр устарел. Сформируйте результат повторно.');
        return record;
    }
}
