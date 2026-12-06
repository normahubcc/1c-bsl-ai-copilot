export const SUPPORTED_MODELS = ['deepseek-v4.1-flash-1017', 'gpt-6.1-sol', 'gpt-6-sol'] as const;
export const DEFAULT_AUTOCOMPLETE_MODEL = SUPPORTED_MODELS[0];
const LEGACY_DEEPSEEK_MODEL = 'deepseek-v4.1-flash';
export type ModelPurpose = 'autocompleteModel' | 'reasoningModel';

export function validateModel(model: unknown): string {
    if (model === LEGACY_DEEPSEEK_MODEL) return DEFAULT_AUTOCOMPLETE_MODEL;
    if (typeof model !== 'string' || !SUPPORTED_MODELS.includes(model as typeof SUPPORTED_MODELS[number])) {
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

/** OpenAI o-series / GPT-5 models require `max_completion_tokens` and disallow non-default `temperature`. */
export function isOpenAiReasoningStyleModel(model: string): boolean {
    return /^(?:openai\/)?(?:o1|o3|o4|gpt-5)(?:$|[-._])/i.test(String(model || '').trim());
}

/** Build an OpenAI-compatible `/chat/completions` JSON payload respecting model parameter constraints. */
export function buildChatCompletionBody(params: {
    model: string;
    systemPrompt: string;
    userPrompt: string;
    temperature: number;
    maxTokens: number;
    streaming?: boolean;
    inlineMode?: boolean;
}): Record<string, unknown> {
    const { model, systemPrompt, userPrompt, temperature, maxTokens, streaming, inlineMode } = params;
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
        ...boundedCompletionControls(model, inlineMode ? 'inline' : 'default'),
    };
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
