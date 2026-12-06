import * as path from 'node:path';
import * as vscode from 'vscode';

export interface DraftHistoryEntry {
    readonly id: string;
    readonly kind: 'query' | 'code';
    readonly intent: string;
    readonly code: string;
    readonly model: string;
    readonly fileName: string;
    readonly createdAt: number;
}

const DRAFT_HISTORY_KEY = 'normahub1c.draftHistory.v1';
const MAX_INTENT_CHARS = 300;
const MAX_CODE_CHARS = 64 * 1024;
export const DEFAULT_DRAFT_HISTORY_LIMIT = 20;

export function clampDraftHistoryLimit(raw: unknown): number {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n)) return DEFAULT_DRAFT_HISTORY_LIMIT;
    return Math.max(0, Math.min(100, Math.floor(n)));
}

export function getDraftHistory(context: vscode.ExtensionContext): DraftHistoryEntry[] {
    const raw = context?.workspaceState?.get<unknown>(DRAFT_HISTORY_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is DraftHistoryEntry => Boolean(
        item && typeof item === 'object' && typeof (item as DraftHistoryEntry).code === 'string'
    ));
}

export async function appendDraftHistory(
    context: vscode.ExtensionContext,
    entry: {
        kind: 'query' | 'code';
        intent: string;
        code: string;
        model: string;
        fileName: string;
    },
    limit: number = DEFAULT_DRAFT_HISTORY_LIMIT,
    now: number = Date.now()
): Promise<DraftHistoryEntry[]> {
    const clampedLimit = clampDraftHistoryLimit(limit);
    const current = getDraftHistory(context);
    if (clampedLimit === 0 || !context?.workspaceState?.update) {
        return current;
    }
    const baseName = entry.fileName ? path.basename(String(entry.fileName).trim()) : '';
    const record: DraftHistoryEntry = {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        kind: entry.kind === 'code' ? 'code' : 'query',
        intent: String(entry.intent || '').trim().slice(0, MAX_INTENT_CHARS),
        code: String(entry.code || '').slice(0, MAX_CODE_CHARS),
        model: String(entry.model || '').trim().slice(0, 128),
        fileName: baseName.slice(0, 160),
        createdAt: now,
    };
    const next = [record, ...current].slice(0, clampedLimit);
    await context.workspaceState.update(DRAFT_HISTORY_KEY, next);
    return next;
}

export async function clearDraftHistory(context: vscode.ExtensionContext): Promise<void> {
    if (context?.workspaceState?.update) {
        await context.workspaceState.update(DRAFT_HISTORY_KEY, []);
    }
}
