import * as vscode from 'vscode';
import {
    detectUiLanguageFromIdeLocale,
    isUiLanguage,
    UiLanguage,
} from '../../../shared/i18n/languages';

export const UI_LANGUAGE_KEY = 'normahub1c.uiLanguage';

export function preferredUiLanguage(context: vscode.ExtensionContext): UiLanguage {
    const stored = context.globalState?.get<string>(UI_LANGUAGE_KEY);
    if (isUiLanguage(stored)) return stored;
    return detectUiLanguageFromIdeLocale(vscode.env?.language);
}

export async function saveUiLanguage(context: vscode.ExtensionContext, value: unknown): Promise<UiLanguage> {
    if (!isUiLanguage(value)) throw new Error('Unsupported interface language.');
    await context.globalState.update(UI_LANGUAGE_KEY, value);
    return value;
}
