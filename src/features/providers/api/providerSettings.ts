import * as vscode from 'vscode';
import { NormaHubClient } from '../../../normahubClient';
import { validateCustomModelId } from '../../../shared/config/models';
import { AiProviderPreset, detectProviderPreset, getProviderPreset } from '../../../shared/config/providers';

export interface ByomState {
    readonly baseUrl: string;
    readonly isCustomEndpoint: boolean;
    readonly isLoopback: boolean;
    readonly allowsKeyless: boolean;
    readonly provider: AiProviderPreset;
    readonly customReasoning: string;
    readonly customAuto: string;
    readonly customModel: string;
}

/** Resolve active AI provider preset, endpoint flags, and effective custom model names from configuration. */
export function buildByomState(): ByomState {
    const config = vscode.workspace?.getConfiguration?.('normahub1c');
    let baseUrl = NormaHubClient.DEFAULT_BASE_URL;
    let isDefaultEndpoint = true;
    let isLoopback = false;
    let allowsKeyless = false;
    try {
        baseUrl = NormaHubClient.getBaseUrl();
        isDefaultEndpoint = NormaHubClient.isDefaultBaseUrl();
        isLoopback = NormaHubClient.isLoopbackBaseUrl();
        allowsKeyless = NormaHubClient.allowsKeylessBaseUrl();
    } catch {
        isDefaultEndpoint = false;
    }
    const provider = isDefaultEndpoint ? getProviderPreset('normahub') : detectProviderPreset(baseUrl);
    const safeCustom = (key: string) => {
        try { return validateCustomModelId(config?.get?.<string>(key)); }
        catch { return ''; }
    };
    const legacy = safeCustom('customModel');
    const customReasoning = isDefaultEndpoint ? '' : (safeCustom('customReasoningModel') || legacy || provider.defaultReasoningModel);
    const customAuto = isDefaultEndpoint ? '' : (safeCustom('customAutocompleteModel') || legacy || provider.defaultAutocompleteModel);
    const customLabel = customReasoning && customAuto && customReasoning !== customAuto
        ? `${customReasoning} / inline: ${customAuto}`
        : (customReasoning || customAuto);
    return {
        baseUrl,
        isCustomEndpoint: !isDefaultEndpoint,
        isLoopback,
        allowsKeyless,
        provider,
        customReasoning,
        customAuto,
        customModel: !isDefaultEndpoint ? customLabel : '',
    };
}

/** Build deduplicated model suggestions prioritizing active selections, preset defaults, and discovered `/models`. */
export function buildSuggestedModels(byom: ByomState, discovered?: readonly string[]): string[] {
    const seen = new Set<string>();
    for (const candidate of [
        byom.customReasoning,
        byom.customAuto,
        ...byom.provider.suggestedModels,
        ...(discovered || []),
    ]) {
        const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
        if (trimmed && !seen.has(trimmed)) {
            seen.add(trimmed);
            if (seen.size >= 80) break;
        }
    }
    return [...seen];
}

/** Persist selected provider endpoint and preset model defaults into user settings. */
export async function applyProviderPreset(data: {
    providerId?: unknown;
    baseUrl?: unknown;
    customReasoningModel?: unknown;
    customAutocompleteModel?: unknown;
}): Promise<AiProviderPreset> {
    const preset = getProviderPreset(typeof data.providerId === 'string' ? data.providerId : '');
    const rawUrl = typeof data.baseUrl === 'string' && data.baseUrl.trim()
        ? data.baseUrl.trim()
        : (preset.baseUrl || NormaHubClient.DEFAULT_BASE_URL);
    const validated = NormaHubClient.validateBaseUrl(rawUrl);
    const cfg = vscode.workspace.getConfiguration('normahub1c');
    const globalTarget = vscode.ConfigurationTarget?.Global ?? 1;
    await cfg.update('baseUrl', validated.url, globalTarget);
    const effectivePreset = validated.url === NormaHubClient.DEFAULT_BASE_URL
        ? getProviderPreset('normahub')
        : detectProviderPreset(validated.url);
    if (validated.url !== NormaHubClient.DEFAULT_BASE_URL) {
        const rawReasoning = typeof data.customReasoningModel === 'string' && data.customReasoningModel.trim()
            ? data.customReasoningModel.trim()
            : effectivePreset.defaultReasoningModel;
        const rawAuto = typeof data.customAutocompleteModel === 'string' && data.customAutocompleteModel.trim()
            ? data.customAutocompleteModel.trim()
            : effectivePreset.defaultAutocompleteModel;
        await cfg.update('customReasoningModel', validateCustomModelId(rawReasoning), globalTarget);
        await cfg.update('customAutocompleteModel', validateCustomModelId(rawAuto), globalTarget);
    }
    return effectivePreset;
}

/** Validate and save split custom reasoning/autocomplete model identifiers. */
export async function applyProviderModels(data: {
    reasoningModel?: unknown;
    autocompleteModel?: unknown;
}): Promise<void> {
    const rawReasoning = typeof data.reasoningModel === 'string' ? data.reasoningModel : '';
    const rawAuto = typeof data.autocompleteModel === 'string' ? data.autocompleteModel : '';
    const reasoning = validateCustomModelId(rawReasoning);
    const autocomplete = validateCustomModelId(rawAuto);
    if (!reasoning && !autocomplete) {
        throw new Error('Введите корректный идентификатор модели.');
    }
    const cfg = vscode.workspace.getConfiguration('normahub1c');
    const globalTarget = vscode.ConfigurationTarget?.Global ?? 1;
    if (typeof data.reasoningModel === 'string') {
        await cfg.update('customReasoningModel', reasoning, globalTarget);
    }
    if (typeof data.autocompleteModel === 'string') {
        await cfg.update('customAutocompleteModel', autocomplete, globalTarget);
    }
}
