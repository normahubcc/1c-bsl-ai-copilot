import * as path from 'node:path';
import * as vscode from 'vscode';
import { BSLInlineCompletionProvider } from './inlineCompletionProvider';
import { NormaHub1CSidebarProvider } from './sidebarProvider';
import { NormaHubClient } from './normahubClient';
import { MetadataScanner } from './metadataScanner';
import { clearInlineCompletionContextCache } from './inlineCompletionContext';
import { BSLDiagnosticsController } from './features/audit-diagnostics/model/diagnosticsController';
import { BSLCodeActionProvider, extractAuditContextWindow } from './features/audit-diagnostics/model/quickFixes';
import { workspaceRoot, isBslDocument } from './shared/config/workspace';
import { findEnclosingBslProcedure } from './entities/editor-snapshot/api/taskContext';
import { getDraftHistory, clearDraftHistory, DraftHistoryEntry } from './features/ai-task/model/draftHistory';
import { watchMetadataChanges } from './features/project-context/model/watchMetadata';
import { preferredUiLanguage } from './features/ui-language/model/preferences';
import { translateText, UiLanguage } from './shared/i18n/translator';
import { detectProviderPreset } from './shared/config/providers';
import { watchEditorTargetLifecycle } from './features/apply-code/model/targetLifecycle';
import { captureRangeTarget } from './features/apply-code/model/previewStore';
import { registerNormahubAuthUriHandler } from './features/onboarding/api/authUriHandler';
import { isPathIgnoredForAi } from './shared/security/ignorePolicy';
import { ManagedSidecarLauncher, ensureSidecarToken } from './features/integrations/api/sidecarLauncher';
import { destroyKeepAliveAgents } from './shared/api/corporateNetwork';
import { configureRoiTelemetry } from './shared/security/roiTelemetry';

let statusBarItem: vscode.StatusBarItem;
let diagnostics: vscode.DiagnosticCollection;
let extensionUiLanguage: UiLanguage = 'ru';
let statusBarSource = '';
let activeSidecarLauncher: ManagedSidecarLauncher | undefined;
const uiText = (source: string) => translateText(source, extensionUiLanguage);
function setStatusBarText(source: string) {
    statusBarSource = source;
    statusBarItem.text = uiText(source);
}

const BSL_DOCUMENT_SELECTOR: vscode.DocumentSelector = [
    { scheme: 'file', language: 'bsl' },
    { scheme: 'file', language: '1c' },
    { scheme: 'file', language: 'oscript' },
    { scheme: 'untitled', language: 'bsl' },
    { scheme: 'untitled', language: '1c' },
    { scheme: 'untitled', language: 'oscript' }
];

export function activate(context: vscode.ExtensionContext) {
    extensionUiLanguage = preferredUiLanguage(context);
    if (context.globalStorageUri?.fsPath) {
        MetadataScanner.setDiskCacheDirectory(path.join(context.globalStorageUri.fsPath, 'metadata-index-v1'));
    }
    configureRoiTelemetry(context.globalState);
    diagnostics = vscode.languages.createDiagnosticCollection('normahub1c');
    const diagnosticsController = new BSLDiagnosticsController(diagnostics, {
        getDisabledRules: doc => vscode.workspace.getConfiguration('normahub1c', doc.uri).get<string[]>('auditDisabledRules', []),
        translate: uiText
    });
    context.subscriptions.push(diagnostics, diagnosticsController);
    context.subscriptions.push(...watchMetadataChanges());
    context.subscriptions.push(watchEditorTargetLifecycle());

    // 1. Gateway access status; actual balance is managed in the external account.
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'normahub1c.statusMenu';
    statusBarItem.tooltip = uiText('1C BSL AI Copilot: Кликните для меню баланса и настроек');
    updateStatusBar(context);
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);

    // 2. Inline Completion Provider (Ghost text for BSL/1C/OneScript)
    const inlineProvider = new BSLInlineCompletionProvider(context);
    context.subscriptions.push(
        inlineProvider,
        vscode.commands.registerCommand('normahub1c.inlineAccepted', (uri: string, version: number) => inlineProvider.markAccepted(uri, version)),
        vscode.languages.registerInlineCompletionItemProvider(BSL_DOCUMENT_SELECTOR, inlineProvider),
        vscode.languages.registerCodeActionsProvider(
            BSL_DOCUMENT_SELECTOR,
            new BSLCodeActionProvider({
                getIssues: doc => diagnosticsController.getIssues(doc),
                translate: uiText
            }),
            { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
        ),
        vscode.workspace.onDidOpenTextDocument(doc => diagnosticsController.updateNow(doc)),
        vscode.workspace.onDidChangeTextDocument(event => diagnosticsController.schedule(event.document)),
        ...(typeof vscode.workspace.onDidSaveTextDocument === 'function'
            ? [vscode.workspace.onDidSaveTextDocument(doc => diagnosticsController.updateNow(doc))]
            : []),
        vscode.workspace.onDidCloseTextDocument(doc => diagnosticsController.clearDocument(doc.uri))
    );

    diagnosticsController.refreshOpenDocuments(vscode.workspace.textDocuments);

    // 3. Webview Sidebar
    const sidebarProvider = new NormaHub1CSidebarProvider(
        context.extensionUri,
        context,
        language => {
            extensionUiLanguage = language;
            setStatusBarText(statusBarSource);
            statusBarItem.tooltip = uiText('1C BSL AI Copilot: Кликните для меню баланса и настроек');
            diagnosticsController.refreshOpenDocuments(vscode.workspace.textDocuments);
        },
        () => {
            void updateStatusBar(context);
        }
    );
    const sidecarLauncher = new ManagedSidecarLauncher(context);
    activeSidecarLauncher = sidecarLauncher;
    context.subscriptions.push(
        sidecarLauncher,
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('normahub1c.auditDisabledRules')) {
                diagnosticsController.refreshOpenDocuments(vscode.workspace.textDocuments);
            }
            if (
                event.affectsConfiguration('normahub1c.baseUrl')
                || event.affectsConfiguration('normahub1c.customModel')
                || event.affectsConfiguration('normahub1c.customReasoningModel')
                || event.affectsConfiguration('normahub1c.customAutocompleteModel')
            ) {
                void updateStatusBar(context);
                void sidebarProvider.notifyAuthChanged();
            }
            if (
                event.affectsConfiguration('normahub1c.baseUrl')
                || event.affectsConfiguration('normahub1c.reasoningModel')
                || event.affectsConfiguration('normahub1c.autocompleteModel')
                || event.affectsConfiguration('normahub1c.customModel')
                || event.affectsConfiguration('normahub1c.customReasoningModel')
                || event.affectsConfiguration('normahub1c.customAutocompleteModel')
                || event.affectsConfiguration('normahub1c.taskTimeoutMs')
                || event.affectsConfiguration('normahub1c.proxyUrl')
                || event.affectsConfiguration('normahub1c.caCertPath')
                || event.affectsConfiguration('normahub1c.dlpEnabled')
                || event.affectsConfiguration('normahub1c.dlpRedactPii')
                || event.affectsConfiguration('normahub1c.retryUncertainRequests')
                || event.affectsConfiguration('normahub1c.allowInsecurePrivateHttp')
                || event.affectsConfiguration('normahub1c.airGappedOnly')
            ) {
                void sidecarLauncher.restartIfRunning().then(() => sidebarProvider.refreshSidecarStatus());
            }
            if (
                event.affectsConfiguration('normahub1c.taskTimeoutMs')
                || event.affectsConfiguration('normahub1c.reasoningModel')
                || event.affectsConfiguration('normahub1c.autocompleteModel')
            ) {
                sidebarProvider.syncPreferences();
            }
        }),
        vscode.window.registerWebviewViewProvider('normahub1c.mainView', sidebarProvider)
    );
    if (typeof vscode.window.registerUriHandler === 'function') {
        context.subscriptions.push(
            registerNormahubAuthUriHandler(
                context,
                async () => {
                    await updateStatusBar(context);
                    await sidebarProvider.notifyAuthChanged();
                },
                () => extensionUiLanguage
            )
        );
    }

    if (context.secrets?.onDidChange) {
        context.subscriptions.push(
            context.secrets.onDidChange(e => {
                if ((e as { key?: string })?.key === 'normahub1c.sidecarToken') return;
                void updateStatusBar(context);
                void sidebarProvider.notifyAuthChanged();
                void sidecarLauncher.restartIfRunning().then(() => sidebarProvider.refreshSidecarStatus());
            })
        );
    }

    // 4. Commands
    context.subscriptions.push(
        vscode.commands.registerCommand('normahub1c.statusMenu', () => showStatusMenu(context, sidebarProvider)),
        vscode.commands.registerCommand('normahub1c.reviewLastPreview', () => sidebarProvider.reviewLatestPreview()),
        vscode.commands.registerCommand('normahub1c.manageQueryRunner', () => sidebarProvider.manageRunnerProfile()),
        vscode.commands.registerCommand('normahub1c.generateQuery', () => sidebarProvider.openTool('queries-gen')),
        vscode.commands.registerCommand('normahub1c.generateBatchQuery', () => sidebarProvider.openTool('queries-batch')),
        vscode.commands.registerCommand('normahub1c.generateExtensionMethod', () => sidebarProvider.openTool('extensions')),
        vscode.commands.registerCommand('normahub1c.bspAssistant', () => sidebarProvider.openTool('bsp')),
        vscode.commands.registerCommand('normahub1c.auditStandards', () => sidebarProvider.openTool('audit')),
        vscode.commands.registerCommand('normahub1c.inspectQuery', () => sidebarProvider.openQueryInspection()),
        vscode.commands.registerCommand('normahub1c.refactorQuery', () => sidebarProvider.openTool('queries-refactor')),
        vscode.commands.registerCommand('normahub1c.generateVanessaFeature', () => sidebarProvider.openTool('bdd')),
        vscode.commands.registerCommand('normahub1c.analyzeTechLog', () => sidebarProvider.openTool('techlog')),
        vscode.commands.registerCommand('normahub1c.explainCode', () => sidebarProvider.openTool('audit', true)),
        vscode.commands.registerCommand('normahub1c.reviewGitDiff', () => sidebarProvider.openGitDiffReview()),
        vscode.commands.registerCommand('normahub1c.editSelectionWithAi', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor || !isBslDocument(editor.document)) {
                vscode.window.showWarningMessage(uiText('Откройте BSL-модуль и выберите код или установите курсор внутри процедуры/функции.'));
                return;
            }
            if (editor.selection.isEmpty) {
                const offset = typeof editor.document.offsetAt === 'function'
                    ? editor.document.offsetAt(editor.selection.active)
                    : -1;
                const enclosing = offset >= 0 ? findEnclosingBslProcedure(editor.document.getText(), offset) : undefined;
                if (!enclosing) {
                    vscode.window.showWarningMessage(uiText('Выделите фрагмент кода или установите курсор внутри процедуры/функции.'));
                    return;
                }
            }
            const instruction = await vscode.window.showInputBox({
                prompt: uiText('Как изменить выделенный фрагмент или процедуру?'),
                placeHolder: uiText('Например: добавь проверку заполнения, транзакцию и обработку ошибок'),
            });
            if (!instruction || !instruction.trim()) return;
            await sidebarProvider.runSelectionEdit(instruction.trim());
        }),
        vscode.commands.registerCommand('normahub1c.showDraftHistory', async () => {
            const entries = getDraftHistory(context);
            if (!entries.length) {
                vscode.window.showInformationMessage(uiText('История черновиков пока пуста.'));
                return;
            }
            type DraftPick = vscode.QuickPickItem & { entry?: DraftHistoryEntry; clearAction?: boolean };
            const items: DraftPick[] = [
                ...entries.map(e => ({
                    label: `${e.kind === 'code' ? '$(code)' : '$(database)'} ${e.intent || e.fileName || e.kind}`,
                    description: [e.fileName, e.model, e.createdAt ? new Date(e.createdAt).toLocaleString() : ''].filter(Boolean).join(' · '),
                    detail: e.code.replace(/\s+/g, ' ').trim().slice(0, 120),
                    entry: e,
                })),
                {
                    label: `$(trash) ${uiText('Очистить историю черновиков')}`,
                    description: '',
                    detail: '',
                    clearAction: true,
                },
            ];
            const pick = await vscode.window.showQuickPick(items, {
                placeHolder: uiText('История AI-черновиков (последние генерации)')
            });
            if (!pick) return;
            if (pick.clearAction) {
                await clearDraftHistory(context);
                vscode.window.showInformationMessage(uiText('История черновиков очищена.'));
                return;
            }
            if (pick.entry) {
                const doc = await vscode.workspace.openTextDocument({ content: pick.entry.code, language: 'bsl' });
                await vscode.window.showTextDocument(doc);
            }
        }),
        vscode.commands.registerCommand(
            'normahub1c.explainAuditIssue',
            async (uri: vscode.Uri, issue: { rule: string; line: number; message: string; suggestion: string }) => {
                if (!uri || !issue) return;
                const doc = await vscode.workspace.openTextDocument(uri);
                const ignoredPatterns = vscode.workspace.getConfiguration('normahub1c').get<string[]>('ignoredPaths', []) || [];
                if (isPathIgnoredForAi(uri.fsPath || doc.fileName, workspaceRoot(doc), ignoredPatterns)) {
                    vscode.window.showWarningMessage(uiText('Файл исключён правилами .normahubignore / .copilotignore и не отправляется в AI-шлюз.'));
                    return;
                }
                const { code, startLine, endLine } = extractAuditContextWindow(doc, issue.line);
                if (!code.trim()) return;
                const maxLine = Math.max(0, (doc.lineCount || 1) - 1);
                const sIdx = Math.max(0, Math.min(maxLine, startLine - 1));
                const eIdx = Math.max(sIdx, Math.min(maxLine, endLine - 1));
                const range = new vscode.Range(new vscode.Position(sIdx, 0), new vscode.Position(eIdx, doc.lineAt(eIdx).text.length));
                const fixTarget = captureRangeTarget(doc, range);
                const intent = `Замечание ${issue.rule} (строка ${issue.line}): ${issue.message}\nРекомендация: ${issue.suggestion}\nОбъясни причину замечания и предложи безопасное исправление BSL-кода.`;
                await sidebarProvider.explainAuditIssue(code, intent, fixTarget);
            }
        ),
        vscode.commands.registerCommand('normahub1c.showAuditRecommendation', (issue: { rule: string; suggestion: string }) => {
            vscode.window.showInformationMessage(`${issue.rule}: ${uiText(issue.suggestion)}`);
        }),
        vscode.commands.registerCommand('normahub1c.scanMetadata', async () => {
            const root = workspaceRoot();
            MetadataScanner.clearCache();
            clearInlineCompletionContextCache();
            const meta = await MetadataScanner.scanWorkspace(root);
            vscode.window.showInformationMessage(uiText(meta.objects.length ? `Метаданные 1С: ${meta.objects.length} объектов.` : 'Метаданные не найдены. Откройте XML/EDT-проект или добавьте metadata.json.'));
        }),
        vscode.commands.registerCommand('normahub1c.topupBalance', () => {
            vscode.env.openExternal(vscode.Uri.parse('https://normahub.cc'));
        }),
        vscode.commands.registerCommand('normahub1c.setApiKey', async () => {
            let baseUrl = NormaHubClient.DEFAULT_BASE_URL;
            try { baseUrl = NormaHubClient.getBaseUrl(); } catch {}
            const provider = detectProviderPreset(baseUrl);
            const prompt = provider.id === 'normahub'
                ? uiText('Введите ваш API-ключ Norma (формат nr_hub_...)')
                : translateText('Введите API-ключ для {provider} ({placeholder})', extensionUiLanguage, {
                    provider: provider.name,
                    placeholder: provider.keyPlaceholder,
                });
            const key = await vscode.window.showInputBox({
                prompt,
                password: true,
                placeHolder: provider.keyPlaceholder,
            });
            if (key !== undefined) {
                await NormaHubClient.setApiKey(context, key);
                vscode.window.showInformationMessage(uiText('API-ключ сохранен в защищенном SecretStorage.'));
                await updateStatusBar(context);
                await sidebarProvider.notifyAuthChanged();
            }
        }),
        vscode.commands.registerCommand('normahub1c.startSidecar', async () => {
            const res = await sidecarLauncher.start();
            await sidebarProvider.refreshSidecarStatus();
            if (res.ok) {
                vscode.window.showInformationMessage(uiText(res.alreadyRunning ? 'Sidecar уже запущен на 127.0.0.1:18833.' : 'Sidecar запущен на 127.0.0.1:18833.'));
            } else {
                vscode.window.showErrorMessage(uiText(res.error || 'Не удалось запустить Sidecar.'));
            }
        }),
        vscode.commands.registerCommand('normahub1c.stopSidecar', async () => {
            await sidecarLauncher.stop();
            await sidebarProvider.refreshSidecarStatus();
            vscode.window.showInformationMessage(uiText('Sidecar остановлен.'));
        }),
        vscode.commands.registerCommand('normahub1c.copySidecarToken', async () => {
            const token = await ensureSidecarToken(context);
            process.env.SIDECAR_AUTH_TOKEN = token;
            await vscode.env.clipboard.writeText(token);
            vscode.window.showInformationMessage(uiText('Токен авторизации Sidecar скопирован в буфер обмена.'));
        }),
        vscode.commands.registerCommand('normahub1c.openMasterGuide', async () => {
            await sidebarProvider.openTool('guide');
        }),
        vscode.commands.registerCommand('normahub1c.generateModulePassport', async () => {
            await sidebarProvider.openTool('audit');
            await sidebarProvider.runModulePassportFromCommand();
        }),
        vscode.commands.registerCommand('normahub1c.generateYAxUnitTest', async () => {
            await sidebarProvider.openTool('bdd');
            await sidebarProvider.runYAxUnitFromCommand();
        })
    );
}

export async function deactivate(): Promise<void> {
    destroyKeepAliveAgents();
    await activeSidecarLauncher?.stop();
    activeSidecarLauncher = undefined;
}

interface CachedGatewayStatus {
    apiKey: string;
    baseUrl: string;
    isDefaultEndpoint: boolean;
    isLoopbackEndpoint: boolean;
    balanceInfo?: { status: string; error?: string };
    checkedAt: number;
}

const STATUS_CACHE_TTL_MS = 30_000;
let cachedGatewayStatus: CachedGatewayStatus | undefined;

function extractUrlHost(rawUrl: string): string {
    try { return new URL(rawUrl).host; }
    catch { return rawUrl; }
}

async function updateStatusBar(context: vscode.ExtensionContext) {
    let apiKey = await NormaHubClient.getApiKey(context);
    let baseUrl = 'https://api.normahub.cc/v1';
    let isDefaultEndpoint = true;
    let isLoopbackEndpoint = false;
    let allowsKeyless = false;
    try {
        baseUrl = NormaHubClient.getBaseUrl();
        isDefaultEndpoint = NormaHubClient.isDefaultBaseUrl();
        isLoopbackEndpoint = NormaHubClient.isLoopbackBaseUrl();
        allowsKeyless = NormaHubClient.allowsKeylessBaseUrl();
    } catch {
        isDefaultEndpoint = false;
    }

    if (!apiKey && !allowsKeyless) {
        cachedGatewayStatus = { apiKey: '', baseUrl, isDefaultEndpoint, isLoopbackEndpoint, checkedAt: Date.now() };
        setStatusBarText('$(hubot) 1С Copilot: Нет ключа');
        return;
    }

    const info = await NormaHubClient.checkBalance(apiKey);
    cachedGatewayStatus = { apiKey, baseUrl, isDefaultEndpoint, isLoopbackEndpoint, balanceInfo: info, checkedAt: Date.now() };
    if (info.status === 'active') {
        if (!isDefaultEndpoint) {
            const provider = detectProviderPreset(baseUrl);
            const label = provider.id === 'custom' ? `BYOM (${extractUrlHost(baseUrl)})` : provider.shortLabel;
            setStatusBarText(`$(hubot) 1С Copilot: ${label}`);
        } else {
            setStatusBarText('$(hubot) 1С Copilot: Ключ принят');
        }
    } else {
        setStatusBarText(`$(alert) 1С Copilot: ${info.error || 'Ошибка ключа'}`);
    }
}

async function showStatusMenu(context: vscode.ExtensionContext, sidebarProvider?: NormaHub1CSidebarProvider) {
    const apiKey = await NormaHubClient.getApiKey(context);
    let baseUrl = 'https://api.normahub.cc/v1';
    let isDefaultEndpoint = true;
    let isLoopbackEndpoint = false;
    let allowsKeyless = false;
    try {
        baseUrl = NormaHubClient.getBaseUrl();
        isDefaultEndpoint = NormaHubClient.isDefaultBaseUrl();
        isLoopbackEndpoint = NormaHubClient.isLoopbackBaseUrl();
        allowsKeyless = NormaHubClient.allowsKeylessBaseUrl();
    } catch {
        isDefaultEndpoint = false;
    }

    const cacheMatches = cachedGatewayStatus
        && cachedGatewayStatus.apiKey === apiKey
        && cachedGatewayStatus.baseUrl === baseUrl;
    const cacheFresh = Boolean(cacheMatches && Date.now() - cachedGatewayStatus!.checkedAt < STATUS_CACHE_TTL_MS);
    if (!cacheFresh) {
        void updateStatusBar(context);
    }

    const host = extractUrlHost(baseUrl);
    const cachedInfo = cacheMatches ? cachedGatewayStatus!.balanceInfo : undefined;
    const statusText = !apiKey && !allowsKeyless
        ? 'Ключ не задан'
        : cachedInfo?.status === 'active'
            ? (isDefaultEndpoint ? 'Ключ принят; баланс не проверен' : (allowsKeyless ? `Локальный BYOM (${host})` : `Ключ принят (${host})`))
            : (cachedInfo?.error || 'Проверка подключения...');

    const provider = detectProviderPreset(baseUrl);
    const firstItem = isDefaultEndpoint
        ? {
            label: `$(credit-card) Личный кабинет и баланс (normahub.cc)`,
            detail: `Шлюз: ${statusText}. Управление токенами на normahub.cc.`,
            action: 'billing'
        }
        : {
            label: translateText('$(server) Провайдер: {name} ({host})', extensionUiLanguage, {
                name: provider.name,
                host,
            }),
            detail: statusText,
            action: 'providerSettings'
        };

    const items = [
        {
            label: `$(compass) Пошаговый Мастер-гайд (60 сек)`,
            detail: `Простым языком за 5 шагов: аудит, запросы, DLP-защита и Конфигуратор`,
            action: 'masterGuide'
        },
        firstItem,

        {
            label: `$(symbol-namespace) Подготовить перехват для расширения (&Вместо / &Перед / &После)`,
            detail: `Подготовить BSL-шаблон перехвата в модуле расширения`,
            action: 'extension'
        },
        {
            label: `$(database) Мастер пакетного запроса с временными таблицами`,
            detail: `Подготовить шаблон запроса контроля дефицита с явными полями`,
            action: 'batchQuery'
        },
        {
            label: `$(book) Справочник методов БСП (Библиотека Стандартных Подсистем)`,
            detail: `Быстрый подбор функций ОбщегоНазначения, ДлительныеОперации и др.`,
            action: 'bsp'
        },
        {
            label: `$(key) Настроить API-ключ (${provider.shortLabel})`,
            detail: apiKey ? `Активен ключ ${apiKey.slice(0, 6)}...` : 'Ключ не задан',
            action: 'setKey'
        },
        ...(isDefaultEndpoint ? [{
            label: `$(plug) Сменить AI-провайдера (Norma / OpenAI / Gemini / …)`,
            detail: `${provider.name} · ${host}`,
            action: 'providerSettings'
        }] : []),
        {
            label: `$(history) История AI-черновиков`,
            detail: `Открыть ранее сгенерированные запросы и BSL-код`,
            action: 'draftHistory'
        },
        {
            label: `$(symbol-structure) Обновить метаданные конфигурации`,
            detail: `Повторно сканировать Configuration.xml в проекте`,
            action: 'scanMeta'
        }
    ];

    const pick = await vscode.window.showQuickPick(items.map(item => ({...item,label:uiText(item.label),detail:uiText(item.detail)})), {
        placeHolder: uiText('1C Copilot — Norma: Управление инструментами разработчика')
    });

    if (!pick) return;

    if (pick.action === 'masterGuide') {
        await sidebarProvider?.openTool('guide');
    } else if (pick.action === 'billing') {
        vscode.env.openExternal(vscode.Uri.parse('https://normahub.cc'));
    } else if (pick.action === 'setKey') {
        vscode.commands.executeCommand('normahub1c.setApiKey');
    } else if (pick.action === 'providerSettings') {
        await sidebarProvider?.openTool('settings');
    } else if (pick.action === 'draftHistory') {
        vscode.commands.executeCommand('normahub1c.showDraftHistory');
    } else if (pick.action === 'scanMeta') {
        vscode.commands.executeCommand('normahub1c.scanMetadata');
    } else if (pick.action === 'extension') {
        vscode.commands.executeCommand('normahub1c.generateExtensionMethod');
    } else if (pick.action === 'batchQuery') {
        vscode.commands.executeCommand('normahub1c.generateBatchQuery');
    } else if (pick.action === 'bsp') {
        vscode.commands.executeCommand('normahub1c.bspAssistant');
    }
}
