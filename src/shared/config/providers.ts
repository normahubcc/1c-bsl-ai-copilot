import { validateCustomModelId } from './models';

export type AiProviderId =
    | 'normahub'
    | 'openai'
    | 'gemini'
    | 'deepseek'
    | 'openrouter'
    | 'ollama'
    | 'lmstudio'
    | 'custom';

export interface AiProviderPreset {
    readonly id: AiProviderId;
    readonly name: string;
    readonly shortLabel: string;
    readonly baseUrl: string;
    readonly supportsOAuth: boolean;
    readonly requiresApiKey: boolean;
    readonly keyPlaceholder: string;
    readonly defaultReasoningModel: string;
    readonly defaultAutocompleteModel: string;
    readonly suggestedModels: readonly string[];
}

export const DEFAULT_NORMAHUB_BASE_URL = 'https://api.normahub.cc/v1';

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
    {
        id: 'normahub',
        name: 'Norma (normahub.cc)',
        shortLabel: 'Norma',
        baseUrl: DEFAULT_NORMAHUB_BASE_URL,
        supportsOAuth: true,
        requiresApiKey: true,
        keyPlaceholder: 'nr_hub_...',
        defaultReasoningModel: 'gpt-6.1-sol',
        defaultAutocompleteModel: 'deepseek-v4.1-flash-1017',
        suggestedModels: [
            'deepseek-v4.1-flash-1017',
            'gpt-6.2-sol',
            'gpt-6.1-sol',
            'gpt-6-sol',
            'claude-opus-5-5',
            'claude-sonnet-5-5',
            'claude-fable-5-2',
            'gemini-4-carbon',
        ],
    },
    {
        id: 'openai',
        name: 'OpenAI (ChatGPT)',
        shortLabel: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        supportsOAuth: false,
        requiresApiKey: true,
        keyPlaceholder: 'sk-...',
        defaultReasoningModel: 'gpt-4.1',
        defaultAutocompleteModel: 'gpt-4.1-mini',
        suggestedModels: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o4-mini', 'gpt-5', 'gpt-5-mini'],
    },
    {
        id: 'gemini',
        name: 'Google Gemini',
        shortLabel: 'Gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        supportsOAuth: false,
        requiresApiKey: true,
        keyPlaceholder: 'AIza...',
        defaultReasoningModel: 'gemini-2.5-pro',
        defaultAutocompleteModel: 'gemini-2.5-flash',
        suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    },
    {
        id: 'deepseek',
        name: 'DeepSeek',
        shortLabel: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        supportsOAuth: false,
        requiresApiKey: true,
        keyPlaceholder: 'sk-...',
        defaultReasoningModel: 'deepseek-reasoner',
        defaultAutocompleteModel: 'deepseek-chat',
        suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    },
    {
        id: 'openrouter',
        name: 'OpenRouter',
        shortLabel: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        supportsOAuth: false,
        requiresApiKey: true,
        keyPlaceholder: 'sk-or-v1-...',
        defaultReasoningModel: 'openai/gpt-4.1',
        defaultAutocompleteModel: 'google/gemini-2.5-flash',
        suggestedModels: [
            'openai/gpt-4.1',
            'google/gemini-2.5-pro',
            'google/gemini-2.5-flash',
            'anthropic/claude-sonnet-4',
            'deepseek/deepseek-chat',
        ],
    },
    {
        id: 'ollama',
        name: 'Ollama (localhost)',
        shortLabel: 'Ollama',
        baseUrl: 'http://127.0.0.1:11434/v1',
        supportsOAuth: false,
        requiresApiKey: false,
        keyPlaceholder: 'ollama',
        defaultReasoningModel: 'qwen2.5-coder:14b',
        defaultAutocompleteModel: 'qwen2.5-coder:7b',
        suggestedModels: ['qwen2.5-coder:14b', 'qwen2.5-coder:7b', 'deepseek-coder-v2:16b'],
    },
    {
        id: 'lmstudio',
        name: 'LM Studio (localhost)',
        shortLabel: 'LM Studio',
        baseUrl: 'http://127.0.0.1:1234/v1',
        supportsOAuth: false,
        requiresApiKey: false,
        keyPlaceholder: 'lm-studio',
        defaultReasoningModel: 'local-model',
        defaultAutocompleteModel: 'local-model',
        suggestedModels: ['local-model'],
    },
    {
        id: 'custom',
        name: 'Свой OpenAI API',
        shortLabel: 'BYOM',
        baseUrl: '',
        supportsOAuth: false,
        requiresApiKey: true,
        keyPlaceholder: 'sk-...',
        defaultReasoningModel: '',
        defaultAutocompleteModel: '',
        suggestedModels: [],
    },
];

const PRESET_BY_ID = new Map<string, AiProviderPreset>(
    AI_PROVIDER_PRESETS.map(preset => [preset.id, preset])
);

/** Return a known provider preset by ID, defaulting to `normahub` when blank or `custom` otherwise. */
export function getProviderPreset(id: string): AiProviderPreset {
    const normalized = String(id || '').trim().toLowerCase();
    if (!normalized) return PRESET_BY_ID.get('normahub')!;
    return PRESET_BY_ID.get(normalized) || PRESET_BY_ID.get('custom')!;
}

/** Infer the active AI provider preset from a gateway base URL. */
export function detectProviderPreset(baseUrl: string): AiProviderPreset {
    const raw = String(baseUrl || '').trim();
    if (!raw) return getProviderPreset('normahub');

    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        return getProviderPreset('custom');
    }

    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const port = parsed.port;

    if (host === 'api.normahub.cc') return getProviderPreset('normahub');
    if (host === 'api.openai.com') return getProviderPreset('openai');
    if (host === 'generativelanguage.googleapis.com') return getProviderPreset('gemini');
    if (host === 'api.deepseek.com') return getProviderPreset('deepseek');
    if (host === 'openrouter.ai') return getProviderPreset('openrouter');

    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (isLoopback && port === '11434') return getProviderPreset('ollama');
    if (isLoopback && port === '1234') return getProviderPreset('lmstudio');

    return getProviderPreset('custom');
}

/** Normalize provider-prefixed model identifiers (e.g., Gemini `models/gemini-2.5-flash`). */
export function normalizeProviderModelId(rawId: string, host: string): string {
    const trimmed = String(rawId || '').trim();
    if (!trimmed) return '';
    if (host.trim().toLowerCase() === 'generativelanguage.googleapis.com' && trimmed.startsWith('models/')) {
        return trimmed.slice('models/'.length);
    }
    return trimmed;
}

/** Safely extract validated unique model IDs from an OpenAI-compatible `/models` response payload. */
export function extractAvailableModelIds(parsedBody: unknown, host: string, limit = 150): string[] {
    if (!parsedBody || typeof parsedBody !== 'object') return [];
    const entries = (parsedBody as { data?: unknown }).data;
    if (!Array.isArray(entries)) return [];

    const seen = new Set<string>();
    const models: string[] = [];
    for (const item of entries) {
        if (!item || typeof item !== 'object') continue;
        const rawId = (item as { id?: unknown }).id;
        if (typeof rawId !== 'string') continue;
        const normalized = normalizeProviderModelId(rawId, host);
        if (!normalized) continue;
        let validated = '';
        try {
            validated = validateCustomModelId(normalized);
        } catch {
            continue;
        }
        if (!validated || seen.has(validated)) continue;
        seen.add(validated);
        models.push(validated);
        if (models.length >= limit) break;
    }
    return models;
}

const REASONING_MODEL_RE = /(?:^|\/)(?:o[134]|gpt-5|gemini-2\.5-pro|gemini-3)(?:$|[-._:])|(?:^|[-._:/])(?:deepseek-reasoner|deepseek-r1|r1|qwq|qwen3(?:\.\d+)?)(?:$|[-._:/])|-thinking(?:$|[-._:/])/i;

/** Identify reasoning / thinking-capable models needing larger token budgets and timeouts. */
export function isReasoningCapableModel(model: string): boolean {
    const trimmed = String(model || '').trim();
    if (!trimmed) return false;
    return REASONING_MODEL_RE.test(trimmed);
}

/** Infer likely provider preset(s) from a pasted API key prefix (`sk-or-` checked before `sk-`). */
export function detectKeyProvider(key: string): AiProviderId | readonly AiProviderId[] | null {
    const trimmed = String(key || '').trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('nr_hub_')) return 'normahub';
    if (trimmed.startsWith('AIza')) return 'gemini';
    if (trimmed.startsWith('sk-or-')) return 'openrouter';
    if (trimmed.startsWith('sk-')) return ['openai', 'deepseek'];
    return null;
}
