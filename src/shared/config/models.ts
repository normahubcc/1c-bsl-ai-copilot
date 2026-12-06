import type { AiProviderId } from './providers';
import { isReasoningCapableModel } from './providers';

export const AUTO_MODEL_ID = 'auto' as const;

export const SUPPORTED_MODELS = [
    'deepseek-v4.1-flash-1017',
    'gpt-6.2-sol',
    'gpt-6.1-sol',
    'gpt-6-sol',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-fable-5-2',
    'gemini-4-carbon',
] as const;
export type SupportedModel = typeof SUPPORTED_MODELS[number];
export const SELECTABLE_MODELS = [AUTO_MODEL_ID, ...SUPPORTED_MODELS] as const;
export const DEFAULT_AUTOCOMPLETE_MODEL = SUPPORTED_MODELS[0];
const LEGACY_DEEPSEEK_MODEL = 'deepseek-v4.1-flash';
export type ModelPurpose = 'autocompleteModel' | 'reasoningModel';

export const MODEL_DISPLAY_LABELS: Readonly<Record<string, string>> = {
    [AUTO_MODEL_ID]: 'Автоматически',
    'deepseek-v4.1-flash-1017': 'DeepSeek v4.1 Flash 1017',
    'gpt-6.2-sol': 'GPT-6.2 Sol',
    'gpt-6.1-sol': 'GPT-6.1 Sol',
    'gpt-6-sol': 'GPT-6 Sol',
    'claude-opus-5-5': 'Claude Opus 5.5',
    'claude-sonnet-5-5': 'Claude Sonnet 5.5',
    'claude-fable-5-2': 'Claude Fable 5.2',
    'gemini-4-carbon': 'Gemini 4 Carbon',
};

export function isAutoModel(model: unknown): boolean {
    return typeof model === 'string' && model.trim().toLowerCase() === AUTO_MODEL_ID;
}

export function getModelDisplayLabel(model: string): string {
    const trimmed = String(model || '').trim();
    return MODEL_DISPLAY_LABELS[trimmed] || trimmed;
}

export function validateModel(model: unknown): string {
    if (typeof model === 'string' && model.trim().toLowerCase() === AUTO_MODEL_ID) return AUTO_MODEL_ID;
    if (model === LEGACY_DEEPSEEK_MODEL) return DEFAULT_AUTOCOMPLETE_MODEL;
    if (typeof model !== 'string' || !SUPPORTED_MODELS.includes(model as SupportedModel)) {
        throw new Error('Выберите модель из списка настроек расширения.');
    }
    return model;
}

/** Upgrade saved legacy settings without rewriting user/workspace configuration. */
export function resolveModel(model: unknown, fallback: string = DEFAULT_AUTOCOMPLETE_MODEL): string {
    try { return validateModel(model); }
    catch { return fallback; }
}

/** Explicit tested profile for bounded interactive requests; inline autocomplete disables thinking when supported. */
export function boundedCompletionControls(
    model: string,
    mode: 'default' | 'inline' = 'default'
): { reasoning_effort?: 'low' | 'none' } {
    if (model !== DEFAULT_AUTOCOMPLETE_MODEL) return {};
    return { reasoning_effort: mode === 'inline' ? 'none' : 'low' };
}

/** Provider-aware completion controls; avoids sending unsupported fields to arbitrary OpenAI-compatible gateways. */
export function providerCompletionControls(
    model: string,
    mode: 'default' | 'inline' = 'default',
    providerId: AiProviderId = 'normahub'
): { reasoning_effort?: 'none' | 'minimal' | 'low' } {
    const trimmed = String(model || '').trim();
    if (providerId === 'normahub') {
        return boundedCompletionControls(trimmed, mode);
    }
    if (providerId === 'openai') {
        if (mode !== 'inline') return {};
        if (/^(?:openai\/)?gpt-5(?:$|[-._])/i.test(trimmed)) return { reasoning_effort: 'minimal' };
        if (/^(?:openai\/)?o[134](?:$|[-._])/i.test(trimmed)) return { reasoning_effort: 'low' };
        return {};
    }
    if (providerId === 'gemini') {
        if (mode !== 'inline') return {};
        if (/^(?:models\/)?gemini-2\.5-flash/i.test(trimmed)) return { reasoning_effort: 'none' };
        if (/^(?:models\/)?(?:gemini-2\.5-pro|gemini-3)/i.test(trimmed)) return { reasoning_effort: 'low' };
        return {};
    }
    if (providerId === 'ollama') {
        return mode === 'inline' && isReasoningCapableModel(trimmed) ? { reasoning_effort: 'none' } : {};
    }
    return {};
}

/** OpenAI o-series / GPT-5 models require `max_completion_tokens` and disallow non-default `temperature`. */
export function isOpenAiReasoningStyleModel(model: string): boolean {
    return /^(?:openai\/)?(?:o1|o3|o4|gpt-5)(?:$|[-._])/i.test(String(model || '').trim());
}

/** Models on Norma gateway that use heavier reasoning/latency budgets on non-inline tasks. */
function isSlowNormaReasoningModel(model: string): boolean {
    const lower = String(model || '').trim().toLowerCase();
    return lower === 'gpt-6.2-sol' || lower === 'gpt-6-sol';
}

/** Token generation ceiling adjusted for thinking-capable models so answers are not clipped during reasoning. */
export function completionTokenBudget(model: string, purpose: 'inline' | 'task'): number {
    const trimmed = String(model || '').trim();
    if (purpose === 'inline') {
        return isReasoningCapableModel(trimmed) ? 4096 : 800;
    }
    if (trimmed === DEFAULT_AUTOCOMPLETE_MODEL) {
        return 8000;
    }
    if (isSlowNormaReasoningModel(trimmed) || trimmed.toLowerCase() === 'gemini-4-carbon') {
        return 8000;
    }
    return isReasoningCapableModel(trimmed) ? 16000 : 3000;
}

export const MIN_TASK_TIMEOUT_MS = 15_000;
export const MAX_TASK_TIMEOUT_MS = 300_000;

export interface ResolvedTaskTimeouts {
    readonly attempt: number;
    readonly operation: number;
    readonly connectTls: number;
    readonly streamIdle: number;
    readonly hardCap: number;
}

/** Normalize user-configured task timeout (0 = auto per model, otherwise clamped to 15s..300s). */
export function normalizeTaskTimeoutMs(raw: unknown): number {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
        return 0;
    }
    return Math.min(MAX_TASK_TIMEOUT_MS, Math.max(MIN_TASK_TIMEOUT_MS, Math.round(raw)));
}

/** HTTP attempt and total retry operation timeouts scaled for slow reasoning models. */
export function taskTimeouts(model: string): { attempt: number; operation: number } {
    if (isReasoningCapableModel(model) || isSlowNormaReasoningModel(model)) {
        return { attempt: 120000, operation: 245000 };
    }
    if (String(model || '').trim().toLowerCase() === 'gemini-4-carbon') {
        return { attempt: 90000, operation: 185000 };
    }
    return { attempt: 60000, operation: 125000 };
}

/** Resolve full 3-phase task timeouts combining user override (`normahub1c.taskTimeoutMs`) and model tier. */
export function resolveTaskTimeouts(model: string, configuredTimeoutMs?: unknown): ResolvedTaskTimeouts {
    const normalized = normalizeTaskTimeoutMs(configuredTimeoutMs);
    if (normalized === 0) {
        const base = taskTimeouts(model);
        return {
            attempt: base.attempt,
            operation: base.operation,
            connectTls: 5_000,
            streamIdle: 30_000,
            hardCap: Math.max(base.operation, base.attempt + 60_000),
        };
    }
    const operation = Math.min(600_000, normalized * 2 + 15_000);
    const streamIdle = Math.min(45_000, Math.max(20_000, Math.round(normalized / 3)));
    return {
        attempt: normalized,
        operation,
        connectTls: 5_000,
        streamIdle,
        hardCap: Math.min(600_000, Math.max(operation, normalized + 60_000)),
    };
}

/** Build an OpenAI-compatible `/chat/completions` JSON payload respecting model and provider parameter constraints. */
export function buildChatCompletionBody(params: {
    model: string;
    systemPrompt: string;
    userPrompt: string;
    temperature: number;
    maxTokens: number;
    streaming?: boolean;
    inlineMode?: boolean;
    providerId?: AiProviderId;
}): Record<string, unknown> {
    const { model, systemPrompt, userPrompt, temperature, maxTokens, streaming, inlineMode, providerId } = params;
    const body: Record<string, unknown> = {
        model,
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
        ],
    };
    if (isOpenAiReasoningStyleModel(model)) {
        body.max_completion_tokens = maxTokens;
    } else {
        body.temperature = temperature;
        body.max_tokens = maxTokens;
    }
    if (streaming) {
        body.stream = true;
    }
    return {
        ...body,
        ...providerCompletionControls(model, inlineMode ? 'inline' : 'default', providerId ?? 'normahub'),
    };
}

/** Return true for Norma models served exclusively via Anthropic-compatible `/v1/messages`. */
export function usesNormaMessagesEndpoint(model: string, providerId: AiProviderId = 'normahub'): boolean {
    return providerId === 'normahub' && String(model || '').trim().toLowerCase() === 'claude-opus-5-5';
}

/** Build an Anthropic `/v1/messages` JSON payload for Norma's Anthropic-only models (e.g. `claude-opus-5-5`). */
export function buildAnthropicMessagesBody(params: {
    model: string;
    systemPrompt: string;
    userPrompt: string;
    temperature: number;
    maxTokens: number;
    streaming?: boolean;
}): Record<string, unknown> {
    const { model, systemPrompt, userPrompt, temperature, maxTokens, streaming } = params;
    const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: userPrompt }],
        temperature,
    };
    if (systemPrompt) {
        body.system = systemPrompt;
    }
    if (streaming) {
        body.stream = true;
    }
    return body;
}

const CUSTOM_MODEL_RE = /^[A-Za-z0-9._:/@-]{1,128}$/;

export function validateCustomModelId(model: unknown): string {
    if (typeof model !== 'string') return '';
    const trimmed = model.trim();
    if (!trimmed) return '';
    if (!CUSTOM_MODEL_RE.test(trimmed)) {
        throw new Error('Некорректный идентификатор пользовательской модели (ожидаются латинские буквы, цифры и ._:/@-).');
    }
    return trimmed;
}

export interface PurposeModelConfig {
    get<T>(section: string, defaultValue?: T): T | undefined;
}

/** Use custom BYOM model when a non-default gateway endpoint and valid customModel or preset fallback are configured. */
export function resolveEffectiveModel(
    configuredModel: unknown,
    fallback: string = DEFAULT_AUTOCOMPLETE_MODEL,
    customModel?: unknown,
    isCustomEndpoint = false,
    purposeCustomModel?: unknown,
    presetFallbackModel?: unknown
): string {
    if (isCustomEndpoint) {
        for (const candidate of [purposeCustomModel, customModel, presetFallbackModel]) {
            try {
                const custom = validateCustomModelId(candidate);
                if (custom) return custom;
            } catch {
                // Fall through to next custom model or built-in validated model when malformed.
            }
        }
    }
    return resolveModel(configuredModel, fallback);
}

/** Resolve split custom BYOM models (`customAutocompleteModel` / `customReasoningModel`) with legacy and preset fallback. */
export function resolvePurposeModel(
    purpose: ModelPurpose,
    config: PurposeModelConfig | undefined,
    isCustomEndpoint = false,
    fallback: string = purpose === 'autocompleteModel' ? DEFAULT_AUTOCOMPLETE_MODEL : 'gpt-6.1-sol',
    presetFallbackModel?: unknown
): string {
    const purposeKey = purpose === 'autocompleteModel' ? 'customAutocompleteModel' : 'customReasoningModel';
    return resolveEffectiveModel(
        config?.get<string>(purpose),
        fallback,
        config?.get<string>('customModel'),
        isCustomEndpoint,
        config?.get<string>(purposeKey),
        presetFallbackModel
    );
}
