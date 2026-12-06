import { DlpScrubSession, DlpSummary } from './dlpScrubber';

export const ROI_STATS_STORAGE_KEY = 'normahub1c.roiStats.v1';

export type RoiCounterField =
    | 'dlpRedactionsTotal'
    | 'dlpSecretsCount'
    | 'dlpPiiCount'
    | 'inlineAcceptedTotal'
    | 'aiDraftsGeneratedTotal'
    | 'aiDraftsAppliedTotal'
    | 'itsIssuesCaughtTotal';

export interface RoiStats {
    readonly dlpRedactionsTotal: number;
    readonly dlpSecretsCount: number;
    readonly dlpPiiCount: number;
    readonly inlineAcceptedTotal: number;
    readonly aiDraftsGeneratedTotal: number;
    readonly aiDraftsAppliedTotal: number;
    readonly itsIssuesCaughtTotal: number;
    readonly updatedAt: number;
}

export interface RoiMemento {
    get<T>(key: string): T | undefined;
    update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

export interface DlpSandboxPreviewResult {
    readonly scrubbedText: string;
    readonly totalRedactions: number;
    readonly categories: Readonly<Record<string, number>>;
    readonly restoredExact: boolean;
}

let activeMemento: RoiMemento | undefined;
let memoryStats: RoiStats = createEmptyRoiStats();

function createEmptyRoiStats(): RoiStats {
    return {
        dlpRedactionsTotal: 0,
        dlpSecretsCount: 0,
        dlpPiiCount: 0,
        inlineAcceptedTotal: 0,
        aiDraftsGeneratedTotal: 0,
        aiDraftsAppliedTotal: 0,
        itsIssuesCaughtTotal: 0,
        updatedAt: 0,
    };
}

function cleanCount(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? Math.floor(value)
        : 0;
}

function sanitizeStats(raw: unknown): RoiStats {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return createEmptyRoiStats();
    }
    const obj = raw as Record<string, unknown>;
    return {
        dlpRedactionsTotal: cleanCount(obj.dlpRedactionsTotal),
        dlpSecretsCount: cleanCount(obj.dlpSecretsCount),
        dlpPiiCount: cleanCount(obj.dlpPiiCount),
        inlineAcceptedTotal: cleanCount(obj.inlineAcceptedTotal),
        aiDraftsGeneratedTotal: cleanCount(obj.aiDraftsGeneratedTotal),
        aiDraftsAppliedTotal: cleanCount(obj.aiDraftsAppliedTotal),
        itsIssuesCaughtTotal: cleanCount(obj.itsIssuesCaughtTotal),
        updatedAt: cleanCount(obj.updatedAt),
    };
}

function persistStats(next: RoiStats): RoiStats {
    memoryStats = next;
    if (activeMemento) {
        try {
            void Promise.resolve(activeMemento.update(ROI_STATS_STORAGE_KEY, next)).catch(() => undefined);
        } catch {
            // Keep extension resilient if host memento rejects in tests.
        }
    }
    return { ...next };
}

/** Bind ROI numeric telemetry storage to VS Code globalState (or reset to in-memory for tests). */
export function configureRoiTelemetry(memento?: RoiMemento): void {
    activeMemento = memento;
    memoryStats = memento ? sanitizeStats(memento.get(ROI_STATS_STORAGE_KEY)) : createEmptyRoiStats();
}

/** Return strictly numeric local productivity and DLP protection counters (zero code/PII stored). */
export function getRoiStats(): RoiStats {
    if (activeMemento && memoryStats.updatedAt === 0) {
        try {
            const persisted = activeMemento.get<unknown>(ROI_STATS_STORAGE_KEY);
            if (persisted !== undefined) {
                memoryStats = sanitizeStats(persisted);
            }
        } catch {
            // Ignore read errors and fall back to memoryStats.
        }
    }
    return { ...memoryStats };
}

/** Increment a numeric ROI counter by `delta`. */
export function recordRoiEvent(field: RoiCounterField, delta = 1): RoiStats {
    const safeDelta = cleanCount(delta);
    if (safeDelta <= 0) return getRoiStats();
    const current = getRoiStats();
    return persistStats({
        ...current,
        [field]: current[field] + safeDelta,
        updatedAt: Date.now(),
    });
}

/** Record aggregated redaction counts produced by a single outbound DLP scrub session. */
export function recordRoiDlpSummary(summary: DlpSummary): RoiStats {
    const total = cleanCount(summary?.totalRedactions);
    if (total <= 0) return getRoiStats();
    let secretsDelta = 0;
    let piiDelta = 0;
    for (const [category, rawCount] of Object.entries(summary.categories || {})) {
        const count = cleanCount(rawCount);
        if (count <= 0) continue;
        if (category.startsWith('pii_')) {
            piiDelta += count;
        } else {
            secretsDelta += count;
        }
    }
    if (secretsDelta === 0 && piiDelta === 0) {
        secretsDelta = total;
    }
    const current = getRoiStats();
    return persistStats({
        ...current,
        dlpRedactionsTotal: current.dlpRedactionsTotal + total,
        dlpSecretsCount: current.dlpSecretsCount + secretsDelta,
        dlpPiiCount: current.dlpPiiCount + piiDelta,
        updatedAt: Date.now(),
    });
}

/** Reset local numeric ROI counters to zero. */
export function resetRoiStats(): RoiStats {
    return persistStats(createEmptyRoiStats());
}

/** Local interactive DLP preview: masks credentials/PII without any network call and verifies exact round-trip restore. */
export function previewDlpScrub(sampleText: string, options?: { redactPii?: boolean }): DlpSandboxPreviewResult {
    const raw = typeof sampleText === 'string' ? sampleText : String(sampleText || '');
    const session = new DlpScrubSession({
        enabled: true,
        redactPii: options?.redactPii !== false,
    });
    const scrubbedText = session.scrub(raw);
    const restored = session.restore(scrubbedText);
    const summary = session.summary();
    return {
        scrubbedText,
        totalRedactions: summary.totalRedactions,
        categories: summary.categories,
        restoredExact: restored === raw,
    };
}
