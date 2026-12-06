import { MODEL_DISPLAY_LABELS, SUPPORTED_MODELS, SupportedModel } from '../config/models';

export type AutoRoutePurpose = 'inline' | 'task';

export type AutoRouteSource = 'norma_telemetry' | 'session_ewma' | 'norma_catalog' | 'fallback';

export interface AutoRouteDecision {
    readonly model: SupportedModel;
    readonly displayName: string;
    readonly source: AutoRouteSource;
    readonly estimatedMs?: number;
    readonly catalogUpdatedAt?: number;
}

interface CatalogEntry {
    readonly available: boolean;
    readonly endpoints: readonly string[];
    readonly outputPricePerMillion?: number;
    readonly latencyMs?: number;
}

interface PurposeEwmaState {
    ewmaMs: number;
    samples: number;
    updatedAt: number;
}

interface ModelTelemetryState {
    inlineEwma?: PurposeEwmaState;
    taskEwma?: PurposeEwmaState;
    cooldownUntil?: number;
}

const CATALOG_TTL_MS = 5 * 60_000;
const COOLDOWN_MS = 3 * 60_000;
const CATALOG_REFRESH_CAP_MS = 3_500;
const EWMA_ALPHA = 0.4;

const SPEED_PRIORS: Record<AutoRoutePurpose, Readonly<Record<SupportedModel, number>>> = {
    inline: {
        'deepseek-v4.1-flash-1017': 1_800,
        'claude-opus-5-5': 2_300,
        'gpt-6.1-sol': 2_600,
        'claude-sonnet-5-5': 3_200,
        'gemini-4-carbon': 4_500,
        'claude-fable-5-2': 5_000,
        'gpt-6-sol': 6_500,
        'gpt-6.2-sol': 12_000,
    },
    task: {
        'deepseek-v4.1-flash-1017': 3_200,
        'gpt-6.1-sol': 4_500,
        'claude-sonnet-5-5': 6_500,
        'claude-opus-5-5': 7_500,
        'claude-fable-5-2': 9_000,
        'gemini-4-carbon': 11_000,
        'gpt-6-sol': 13_000,
        'gpt-6.2-sol': 22_000,
    },
};

function isSupportedModel(id: unknown): id is SupportedModel {
    return typeof id === 'string' && SUPPORTED_MODELS.includes(id as SupportedModel);
}

function readPositiveNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function extractNormaLatencyMs(entry: Record<string, unknown>, purpose: AutoRoutePurpose = 'task'): number | undefined {
    const metrics = entry.metrics && typeof entry.metrics === 'object' ? (entry.metrics as Record<string, unknown>) : undefined;
    const direct = readPositiveNumber(entry.avg_latency_ms)
        ?? readPositiveNumber(entry.latency_ms)
        ?? readPositiveNumber(entry.p50_latency_ms)
        ?? readPositiveNumber(entry.ttft_ms)
        ?? readPositiveNumber(metrics?.latency_ms)
        ?? readPositiveNumber(metrics?.p50_latency_ms)
        ?? readPositiveNumber(metrics?.ttft_ms);
    if (direct !== undefined) {
        return direct;
    }
    const tps = readPositiveNumber(entry.tokens_per_second)
        ?? readPositiveNumber(entry.speed_tps)
        ?? readPositiveNumber(metrics?.tokens_per_second);
    if (tps !== undefined) {
        const estimatedTokens = purpose === 'inline' ? 64 : 500;
        return Math.max(200, Math.round((estimatedTokens / tps) * 1000));
    }
    return undefined;
}

function isCatalogEntryAvailable(entry: Record<string, unknown>): boolean {
    if (entry.available === false) return false;
    const status = typeof entry.status === 'string' ? entry.status.trim().toLowerCase() : '';
    if (status === 'unavailable' || status === 'degraded' || status === 'offline' || status === 'disabled') {
        return false;
    }
    return true;
}

export class AutoModelRouter {
    private static catalog = new Map<SupportedModel, CatalogEntry>();
    private static catalogUpdatedAt = 0;
    private static telemetry = new Map<SupportedModel, ModelTelemetryState>();
    private static refreshInFlight: Promise<void> | undefined;

    /** Reset cached Norma catalog and session EWMA state (intended for tests). */
    public static reset(): void {
        this.catalog.clear();
        this.catalogUpdatedAt = 0;
        this.telemetry.clear();
        this.refreshInFlight = undefined;
    }

    /** Ingest raw `GET /v1/models` `data[]` payload from Norma gateway. */
    public static updateFromNormaCatalog(rawModels: unknown, now = Date.now()): number {
        if (!Array.isArray(rawModels)) return 0;
        const nextCatalog = new Map<SupportedModel, CatalogEntry>();
        for (const item of rawModels) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const id = rec.id;
            if (!isSupportedModel(id)) continue;
            const endpoints = Array.isArray(rec.endpoints)
                ? rec.endpoints.filter((e): e is string => typeof e === 'string' && e.length > 0)
                : [];
            const pricing = rec.pricing && typeof rec.pricing === 'object' ? (rec.pricing as Record<string, unknown>) : undefined;
            const outputPricePerMillion = readPositiveNumber(pricing?.output_price_per_million)
                ?? readPositiveNumber(pricing?.input_price_per_million);
            nextCatalog.set(id, {
                available: isCatalogEntryAvailable(rec),
                endpoints,
                ...(outputPricePerMillion !== undefined ? { outputPricePerMillion } : {}),
                ...(extractNormaLatencyMs(rec) !== undefined ? { latencyMs: extractNormaLatencyMs(rec) } : {}),
            });
        }
        this.catalog = nextCatalog;
        this.catalogUpdatedAt = now;
        return nextCatalog.size;
    }

    /** Record live inference outcome for session EWMA latency and failure cooldowns. */
    public static recordOutcome(
        model: string,
        durationMs: number,
        ok: boolean,
        retryableFailure = false,
        now = Date.now(),
        purpose: AutoRoutePurpose = 'task'
    ): void {
        if (!isSupportedModel(model)) return;
        const state = this.telemetry.get(model) ?? {};
        if (ok) {
            state.cooldownUntil = undefined;
            if (Number.isFinite(durationMs) && durationMs > 0) {
                const key = purpose === 'inline' ? 'inlineEwma' : 'taskEwma';
                const prev = state[key];
                const nextEwma = prev
                    ? Math.round(EWMA_ALPHA * durationMs + (1 - EWMA_ALPHA) * prev.ewmaMs)
                    : Math.round(durationMs);
                state[key] = {
                    ewmaMs: nextEwma,
                    samples: (prev?.samples ?? 0) + 1,
                    updatedAt: now,
                };
            }
        } else if (retryableFailure) {
            state.cooldownUntil = now + COOLDOWN_MS;
        }
        this.telemetry.set(model, state);
    }

    public static isCatalogStale(now = Date.now()): boolean {
        return this.catalogUpdatedAt <= 0 || (now - this.catalogUpdatedAt) >= CATALOG_TTL_MS;
    }

    /** Synchronously pick the fastest currently healthy concrete model from cached Norma catalog + session metrics. */
    public static getBestCachedModel(purpose: AutoRoutePurpose, now = Date.now()): AutoRouteDecision {
        const catalogLoaded = this.catalogUpdatedAt > 0;
        const availableFromCatalog = [...this.catalog.entries()]
            .filter(([, meta]) => meta.available)
            .map(([id]) => id);
        const baseCandidates: SupportedModel[] = availableFromCatalog.length > 0
            ? availableFromCatalog
            : [...SUPPORTED_MODELS];

        const activePool = baseCandidates.filter(id => {
            const cd = this.telemetry.get(id)?.cooldownUntil;
            return cd === undefined || cd <= now;
        });

        let candidatePool = activePool;
        if (candidatePool.length === 0) {
            candidatePool = [...baseCandidates].sort((a, b) => {
                const cdA = this.telemetry.get(a)?.cooldownUntil ?? 0;
                const cdB = this.telemetry.get(b)?.cooldownUntil ?? 0;
                if (cdA !== cdB) return cdA - cdB;
                return SPEED_PRIORS[purpose][a] - SPEED_PRIORS[purpose][b];
            });
        }

        let bestModel = candidatePool[0];
        let bestScore = Number.POSITIVE_INFINITY;
        let bestSource: AutoRouteSource = 'fallback';
        let bestCooldown = Number.POSITIVE_INFINITY;

        for (const id of candidatePool) {
            const cat = this.catalog.get(id);
            const tel = this.telemetry.get(id);
            const ewma = purpose === 'inline' ? tel?.inlineEwma : tel?.taskEwma;
            const prior = SPEED_PRIORS[purpose][id];

            let score: number;
            let source: AutoRouteSource;

            if (cat?.latencyMs !== undefined && cat.latencyMs > 0) {
                score = ewma && ewma.samples >= 1
                    ? Math.round(0.6 * ewma.ewmaMs + 0.4 * cat.latencyMs)
                    : cat.latencyMs;
                source = 'norma_telemetry';
            } else if (ewma && ewma.samples >= 1) {
                score = Math.round(0.7 * ewma.ewmaMs + 0.3 * prior);
                source = 'session_ewma';
            } else if (catalogLoaded && cat) {
                const priceAdjustment = cat.outputPricePerMillion !== undefined
                    ? Math.min(300, Math.round(cat.outputPricePerMillion * 20))
                    : 0;
                score = prior + priceAdjustment;
                source = 'norma_catalog';
            } else {
                score = prior;
                source = 'fallback';
            }

            const cd = activePool.length === 0 ? (tel?.cooldownUntil ?? 0) : 0;
            const better = activePool.length === 0
                ? (cd < bestCooldown || (cd === bestCooldown && score < bestScore))
                : score < bestScore;

            if (better) {
                bestModel = id;
                bestScore = score;
                bestSource = source;
                bestCooldown = cd;
            }
        }

        return {
            model: bestModel,
            displayName: MODEL_DISPLAY_LABELS[bestModel] || bestModel,
            source: bestSource,
            estimatedMs: Number.isFinite(bestScore) ? bestScore : undefined,
            ...(this.catalogUpdatedAt > 0 ? { catalogUpdatedAt: this.catalogUpdatedAt } : {}),
        };
    }

    /** Refresh Norma model catalog asynchronously if stale (bounded by 3.5s & AbortSignal), then pick best task model. */
    public static async resolveForTask(
        apiKey: string,
        signal?: AbortSignal,
        refreshFn?: (key: string) => Promise<unknown>,
        now = Date.now()
    ): Promise<AutoRouteDecision> {
        if (this.isCatalogStale(now) && apiKey && refreshFn && !signal?.aborted) {
            if (!this.refreshInFlight) {
                this.refreshInFlight = (async () => {
                    try {
                        await refreshFn(apiKey);
                    } catch {
                        // Ignore refresh failures; fallback priors remain valid.
                    } finally {
                        this.refreshInFlight = undefined;
                    }
                })();
            }
            let capTimer: NodeJS.Timeout | undefined;
            let onAbort: (() => void) | undefined;
            try {
                await Promise.race([
                    this.refreshInFlight,
                    new Promise<void>(resolve => {
                        capTimer = setTimeout(resolve, CATALOG_REFRESH_CAP_MS);
                        if (signal) {
                            onAbort = () => resolve();
                            signal.addEventListener('abort', onAbort, { once: true });
                        }
                    }),
                ]);
            } finally {
                if (capTimer) clearTimeout(capTimer);
                if (signal && onAbort) {
                    try { signal.removeEventListener('abort', onAbort); } catch {}
                }
            }
        }
        return this.getBestCachedModel('task', Date.now());
    }
}
