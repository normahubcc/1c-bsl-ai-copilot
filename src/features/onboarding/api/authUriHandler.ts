import * as vscode from 'vscode';
import { NormaHubClient } from '../../../normahubClient';
import { translateText, UiLanguage } from '../../../shared/i18n/translator';
import {
    consumeNormahubAuthSession,
    maskNormahubApiKey,
    parseNormahubAuthUri,
} from '../model/authCallback';

/**
 * VS Code URI handler scaffold for seamless sign-in return from normahub.cc.
 * Validates incoming tokens without logging raw URI payloads.
 */
export function registerNormahubAuthUriHandler(
    context: vscode.ExtensionContext,
    onAuthorized: () => Promise<void>,
    getLanguage: () => UiLanguage
): vscode.Disposable {
    return vscode.window.registerUriHandler({
        handleUri: async (uri: vscode.Uri) => {
            const language = getLanguage();
            const parsed = parseNormahubAuthUri({
                path: uri.path,
                query: uri.query,
                fragment: uri.fragment,
            });
            if (!parsed) {
                await vscode.window.showWarningMessage(
                    translateText('Некорректные данные авторизации NormaHub.', language)
                );
                return;
            }
            if (parsed.state && !consumeNormahubAuthSession(parsed.state)) {
                await vscode.window.showWarningMessage(
                    translateText('Недействительный или устаревший параметр state авторизации NormaHub. Ключ не сохранён.', language)
                );
                return;
            }
            const existingKey = await NormaHubClient.getNormahubApiKey(context);
            if (!parsed.state || Boolean(existingKey)) {
                const promptKey = !parsed.state && existingKey
                    ? 'Получен внешний запрос на замену API-ключа NormaHub ({key}) без подтверждённой сессии входа. Заменить текущий ключ?'
                    : !parsed.state
                        ? 'Получен внешний запрос на сохранение API-ключа NormaHub ({key}) без подтверждённой сессии входа. Сохранить ключ?'
                        : 'Заменить текущий API-ключ NormaHub на новый ({key})?';
                const confirmLabel = translateText('Сохранить ключ', language);
                const decision = await vscode.window.showWarningMessage(
                    translateText(promptKey, language, { key: maskNormahubApiKey(parsed.apiKey) }),
                    { modal: true },
                    confirmLabel
                );
                if (decision !== confirmLabel) {
                    return;
                }
            }
            await NormaHubClient.setNormahubApiKey(context, parsed.apiKey);
            const cfg = vscode.workspace?.getConfiguration?.('normahub1c');
            if (cfg && typeof cfg.update === 'function' && !NormaHubClient.isDefaultBaseUrl()) {
                const target = vscode.ConfigurationTarget?.Global ?? 1;
                await cfg.update('baseUrl', NormaHubClient.DEFAULT_BASE_URL, target);
            }
            await onAuthorized();
            await vscode.commands.executeCommand('normahub1c.mainView.focus');
            await vscode.window.showInformationMessage(
                translateText('Авторизация NormaHub выполнена. API-ключ сохранён в SecretStorage.', language)
            );
        },
    });
}
