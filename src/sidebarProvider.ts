import * as fs from 'node:fs';
import { PreviewReview } from './app/review/api/previewReview';
import * as vscode from 'vscode';
import * as path from 'path';
import * as crypto from 'crypto';
import { compactCss, compactHtmlMarkup, compactInlineScript } from './shared/webview/compact';
import { checkSidecarHealth } from './features/integrations/api/sidecarHealth';
import { getStoredSidecarToken } from './features/integrations/api/sidecarLauncher';
import { NormaHubClient } from './normahubClient';
import { gatewayErrorMessage, NormaHubHttpError, NormaHubTransportError } from './shared/api/gatewayErrors';
import { AutoModelRouter } from './shared/api/autoModelRouter';
import { stripMarkdownCodeFenceStreaming } from './shared/api/sseParser';
import { openProductLink, openNormahubAuthLink } from './features/onboarding/api/productLinks';
import { beginNormahubAuthSession } from './features/onboarding/model/authCallback';
import { MetadataScanner } from './metadataScanner';
import { StandardsChecker } from './standardsChecker';
import { BSPHelper } from './bspHelper';
import { QueryBuilder } from './queryBuilder';
import { ExtensionGenerator, ExtensionDirective } from './extensionGenerator';
import { BDDGenerator } from './bddGenerator';
import { parseVanessaSteps } from './entities/bdd/model/steps';
import { TechLogAnalyzer } from './techLogAnalyzer';
import { ConfigurationMetadata } from './types';
import { workspaceStyles } from './workspaceStyles';
import { workspaceTools } from './workspaceTools';
import { clearInlineCompletionContextCache } from './inlineCompletionContext';
import { workspaceRoot, isBslDocument } from './shared/config/workspace';
import {
    DEFAULT_AUTOCOMPLETE_MODEL,
    getModelDisplayLabel,
    MODEL_DISPLAY_LABELS,
    ModelPurpose,
    normalizeTaskTimeoutMs,
    resolveModel,
    validateCustomModelId,
    validateModel,
} from './shared/config/models';
import { AI_PROVIDER_PRESETS, detectKeyProvider, getProviderPreset } from './shared/config/providers';
import { applyProviderModels, applyProviderPreset, buildByomState, buildSuggestedModels } from './features/providers/api/providerSettings';
import { providerSettingsScript } from './features/providers/ui/providerSettingsScript';
import { findEnclosingBslProcedure } from './entities/editor-snapshot/api/taskContext';
import { captureTaskContext, captureSnippetContext, runAiTask, GeneratedTaskResult } from './features/ai-task/api/runTask';
import { PreviewStore, captureEditorTarget, EditorTarget, PreviewTaskBinding, PreviewRefinementMeta } from './features/apply-code/model/previewStore';
import { extractApplyableBslBlock } from './features/audit-diagnostics/model/quickFixes';
import { loadProjectCopilotRules, prepareFilteredGitDiffReview } from './features/git-review/model/gitDiffReviewer';
import { isPathIgnoredForAi } from './shared/security/ignorePolicy';
import { inspectSkdSchema } from './features/skd/model/skdInspector';
import { invalidateProjectContext } from './entities/project-context/model/contextEpoch';
import { UI_LANGUAGES, UiLanguage, getUiLanguageMeta } from './shared/i18n/languages';
import { getWebviewCatalogue } from './shared/i18n/locales';
import { translateText } from './shared/i18n/translator';
import { localizePresentation } from './features/ui-language/model/presentation';
import { preferredUiLanguage, saveUiLanguage } from './features/ui-language/model/preferences';
import { languageScript } from './features/ui-language/ui/script';
import { BSP_DESCRIPTIONS_EN } from './shared/i18n/bsp.en';
import { splitParameters } from './shared/bsl/parameters';
import { PreviewComparison } from './app/validation/api/previewComparison';
import { PreviewValidation } from './app/validation/api/previewValidation';
import { renderExplanationMarkdown } from './shared/markdown/render';
import { authSplashStyles, authSplashMarkup, authSplashScript } from './features/onboarding/ui/authSplash';
import { querySources } from './entities/query/model/source';
import { searchMetadataItems } from './features/project-context/model/metadataMentions';
import { appendDraftHistory, clampDraftHistoryLimit } from './features/ai-task/model/draftHistory';
import { dxCockpitScript } from './features/ai-task/ui/dxCockpitScript';

interface DraftAuditSummary {
    readonly auditTotal: number;
    readonly auditIssues: ReadonlyArray<{ rule: string; line: number; message: string }>;
}

function inspectGeneratedDraft(
    code: string,
    taskKind: 'query' | 'code',
    disabledRules: readonly string[]
): DraftAuditSummary {
    const disabledSet = new Set((disabledRules || []).map(r => String(r).trim().toUpperCase()).filter(Boolean));
    let rawIssues: Array<{ rule: string; line: number; message: string }> = [];
    if (taskKind === 'query') {
        const sources = querySources(code);
        if (sources.length > 0) {
            for (const src of sources) {
                for (const qi of QueryBuilder.inspectQuery(src.text).issues) {
                    if (src.dynamic && qi.code === 'QUERY-STRUCTURE') continue;
                    if (disabledSet.has(qi.code.toUpperCase())) continue;
                    rawIssues.push({
                        rule: qi.code,
                        line: src.line + (qi.line || 1) - 1,
                        message: qi.message,
                    });
                }
            }
        } else {
            rawIssues = StandardsChecker.auditCode(code, { disabledRules: [...disabledSet] })
                .filter(i => i.rule !== 'INPUT-EMPTY')
                .map(i => ({ rule: i.rule, line: i.line, message: i.message }));
        }
    } else {
        rawIssues = StandardsChecker.auditCode(code, { disabledRules: [...disabledSet] })
            .filter(i => i.rule !== 'INPUT-EMPTY')
            .map(i => ({ rule: i.rule, line: i.line, message: i.message }));
    }
    return {
        auditTotal: rawIssues.length,
        auditIssues: rawIssues.slice(0, 5),
    };
}

export class NormaHub1CSidebarProvider implements vscode.WebviewViewProvider {
    private _view?: vscode.WebviewView;
    private _queryPending = false;
    private _queryAbort?: AbortController;
    private _previews = new PreviewStore();
    private _ready = false;
    private _language: UiLanguage;
    private _comparison = new PreviewComparison(this._previews, () => this._language);
    private _validation?: PreviewValidation;
    private _review?: PreviewReview;
    private _lastMetadata?: ConfigurationMetadata;
    private review() {
        if (!this._review) { this._review = new PreviewReview(this._previews, () => this._language); this._context.subscriptions.push(this._review); }
        return this._review;
    }
    public async reviewLatestPreview(): Promise<void> {
        try {
            const id = this._previews.latestReviewId();
            if (!id) throw new Error('Сначала создайте BSL-черновик для открытого модуля.');
            await this.review().open(id);
        } catch (error) { await vscode.window.showErrorMessage(translateText(error instanceof Error ? error.message : 'Не удалось открыть diff.', this._language)); }
    }

    private validation() {
        if (!this._validation) {
            this._validation = new PreviewValidation(this._context, this._previews, () => this._language, this._comparison);
            this._context.subscriptions.push(this._validation);
        }
        return this._validation;
    }

    public async manageRunnerProfile(): Promise<void> {
        try { await this.validation().manageProfile(); }
        catch (error) { await vscode.window.showErrorMessage(translateText(error instanceof Error ? error.message : 'Не удалось открыть профиль проверки.', this._language)); }
    }
    private _lastSidebarStatus?: Record<string, any>;
    private _languageChangeId = 0;
    private _navigation?: { tool: string; explain?: boolean; taskMode?: 'query' | 'code'; selectedText: string };
    private _pendingExplainIntent?: string;
    private _pendingExplainTarget?: EditorTarget;
    private _refreshAuthStatus?: () => Promise<void>;

    public async notifyAuthChanged(): Promise<void> {
        await this._refreshAuthStatus?.();
    }

    public async refreshSidecarStatus(): Promise<void> {
        if (this._ready) await this._handleCheckSidecar();
    }

    public syncPreferences(): void {
        if (!this._ready) return;
        const effectiveConfig = vscode.workspace.getConfiguration('normahub1c');
        const autoTask = AutoModelRouter.getBestCachedModel('task');
        const autoInline = AutoModelRouter.getBestCachedModel('inline');
        this._postMessage({
            type: 'modelsChanged',
            reasoningModel: resolveModel(effectiveConfig.get<string>('reasoningModel'), 'gpt-6.1-sol'),
            autocompleteModel: resolveModel(effectiveConfig.get<string>('autocompleteModel')),
            autoResolvedReasoningModel: autoTask.model,
            autoResolvedReasoningLabel: autoTask.displayName,
            autoResolvedAutocompleteModel: autoInline.model,
            autoResolvedAutocompleteLabel: autoInline.displayName,
        });
        this._postMessage({
            type: 'taskTimeoutChanged',
            timeoutMs: normalizeTaskTimeoutMs(effectiveConfig.get<number>('taskTimeoutMs')),
        });
    }

    public async runSelectionEdit(instruction: string): Promise<void> {
        const trimmed = typeof instruction === 'string' ? instruction.trim() : '';
        if (!trimmed) return;
        if (this._queryPending) {
            this._postMessage({ type: 'toast', message: 'Дождитесь текущей AI-задачи или отмените её.' });
            return;
        }
        this._navigation = { tool: 'ai-overview', taskMode: 'code', selectedText: '' };
        await vscode.commands.executeCommand('normahub1c.mainView.focus');
        if (this._ready) this._sendNavigation();
        await this._handleGenerateQuery(
            `Измени выделенный фрагмент: ${trimmed}\nВерни полный заменяющий фрагмент BSL без Markdown.`,
            undefined,
            'code'
        );
    }

    public async openTool(tool: string, explain = false): Promise<void> {
        this._pendingExplainIntent = undefined;
        this._pendingExplainTarget = undefined;
        const editor = vscode.window.activeTextEditor;
        this._navigation = { tool, explain, selectedText: editor && isBslDocument(editor.document) && !editor.selection.isEmpty ? editor.document.getText(editor.selection) : '' };
        await vscode.commands.executeCommand('normahub1c.mainView.focus');
        if (this._ready) this._sendNavigation();
    }

    public async openGitDiffReview(): Promise<void> {
        await this.openTool('audit', false);
        await this._handleReviewGitDiff(false);
    }

    public async explainAuditIssue(codeWindow: string, customIntent: string, target?: EditorTarget): Promise<void> {
        if (this._queryPending) {
            this._postMessage({ type: 'toast', message: 'Дождитесь текущей AI-задачи или отмените её.' });
            return;
        }
        const trimmedIntent = typeof customIntent === 'string' ? customIntent.trim().slice(0, 2000) : '';
        this._pendingExplainIntent = trimmedIntent || undefined;
        this._pendingExplainTarget = target;
        this._navigation = { tool: 'audit', explain: true, selectedText: codeWindow };
        await vscode.commands.executeCommand('normahub1c.mainView.focus');
        if (this._ready) this._sendNavigation();
    }

    private _sendNavigation() {
        if (!this._navigation || !this._view) return;
        this._postMessage({ type: 'navigateTool', ...this._navigation });
        this._navigation = undefined;
    }

    private _sendCode(type: string, code: string, target?: EditorTarget, extra = {}, binding?: PreviewTaskBinding, refineMeta?: PreviewRefinementMeta) {
        this._postMessage({ type, code, ...extra, ...this._previews.add(code, 'bsl', target, binding, refineMeta) });
    }

    private _createStreamEmitter(target: 'query' | 'explain' | 'bdd', iteration?: number) {
        const STREAM_FLUSH_MS = 60;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let latestText = '';
        let hasSentFirst = false;
        let stopped = false;

        const formatText = (raw: string) =>
            target === 'query' || target === 'bdd' ? stripMarkdownCodeFenceStreaming(raw) : raw;

        const flush = () => {
            timer = undefined;
            if (stopped || !this._view || !latestText) return;
            this._postMessage({
                type: 'taskStream',
                target,
                text: latestText,
                ...(iteration ? { iteration } : {}),
                streaming: true
            });
        };

        const onToken = (_delta: string, accumulated: string) => {
            if (stopped || !this._view) return;
            const nextText = formatText(accumulated);
            if (!nextText) return;
            latestText = nextText;
            if (!hasSentFirst) {
                hasSentFirst = true;
                flush();
                return;
            }
            if (!timer) {
                timer = setTimeout(flush, STREAM_FLUSH_MS);
            }
        };

        const stop = () => {
            stopped = true;
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
        };

        return { onToken, stop };
    }
    private _auditDocument?: { uri: vscode.Uri; version: number };

    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly _context: vscode.ExtensionContext,
        private readonly _onLanguageChanged?: (language: UiLanguage) => void,
        private readonly _onProviderChanged?: () => void
    ) { this._language = preferredUiLanguage(_context); }

    private _postMessage(message: Record<string, any>) {
        if (message.type === 'sidebarStatus') this._lastSidebarStatus = message;
        const localized = localizePresentation(message, this._language);
        if (localized.type === 'explainResult' && !localized.error && typeof localized.report === 'string') {
            localized.reportHtml = renderExplanationMarkdown([localized.message, localized.report].filter(Boolean).join('\n\n'));
        }
        return this._view?.webview.postMessage(localized);
    }

    public async resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ) {
        this._view = webviewView;
        this._ready = false;
        const viewDisposables: vscode.Disposable[] = [];
        webviewView.onDidDispose?.(() => {
            this._ready = false;
            this._refreshAuthStatus = undefined;
            this._queryAbort?.abort();
            for (const d of viewDisposables) d?.dispose?.();
            viewDisposables.length = 0;
        });
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };

        const updateHtml = async () => {
            const apiKey = await NormaHubClient.getApiKey(this._context);
            const config = vscode.workspace.getConfiguration('normahub1c');
            const selectedModel = resolveModel(config.get<string>('reasoningModel'), 'gpt-6.1-sol');
            webviewView.webview.html = this._getHtmlForWebview(apiKey, undefined, selectedModel, undefined, resolveModel(config.get<string>('autocompleteModel')));
            return apiKey;
        };

        let apiKey = await NormaHubClient.getApiKey(this._context);
        let statusRefreshId = 0;

        const getByomState = buildByomState;

        const refreshSidebarStatus = async () => {
            const refreshId = ++statusRefreshId;
            const rootPath = workspaceRoot();
            const byom = getByomState();
            const [balanceInfo, metadata] = await Promise.all([
                apiKey || byom.allowsKeyless ? NormaHubClient.checkBalance(apiKey) : Promise.resolve(undefined),
                MetadataScanner.scanWorkspace(rootPath)
            ]);
            if (refreshId !== statusRefreshId) return;
            this._lastMetadata = metadata;
            const projectBspMethods = BSPHelper.extractProjectMethods(metadata);

            const gatewayActive = balanceInfo?.status === 'active';
            const insufficient = balanceInfo?.status === 'insufficient_funds';
            const limitReached = balanceInfo?.status === 'limit_reached';
            const unavailable = balanceInfo?.status === 'unavailable';
            const gatewayStatusLabel = gatewayActive
                ? (!apiKey && byom.allowsKeyless ? 'Локальный шлюз (BYOM)' : 'Ключ принят')
                : (insufficient ? 'Баланс исчерпан' : (limitReached ? 'Лимит ключа исчерпан' :
                    (apiKey || byom.allowsKeyless ? (balanceInfo?.error || 'Ошибка ключа') : 'Ключ не настроен')));
            const gatewayStatusBadge = gatewayActive ? 'badge-ok' : (insufficient || limitReached || unavailable ? 'badge-warn' : (apiKey || byom.allowsKeyless ? 'badge-crit' : 'badge-warn'));
            const balanceDisplay = gatewayActive
                ? (byom.isCustomEndpoint
                    ? 'Активен совместимый AI-шлюз'
                    : 'Баланс и лимиты — в кабинете Norma')
                : (insufficient
                    ? (byom.isCustomEndpoint ? 'Баланс провайдера исчерпан (HTTP 402)' : 'Баланс исчерпан на normahub.cc')
                    : (apiKey || byom.allowsKeyless ? (balanceInfo?.error || 'Ошибка ключа') : 'Ключ не настроен'));

            const autoTask = AutoModelRouter.getBestCachedModel('task');
            const autoInline = AutoModelRouter.getBestCachedModel('inline');
            const taskTimeoutMs = normalizeTaskTimeoutMs(vscode.workspace?.getConfiguration?.('normahub1c')?.get?.<number>('taskTimeoutMs', 0));

            this._postMessage({
                type: 'sidebarStatus',
                hasKey: Boolean(apiKey),
                gatewayStatusLabel,
                gatewayStatusBadge,
                balanceDisplay,
                gatewayActive,
                baseUrl: byom.baseUrl,
                isCustomEndpoint: byom.isCustomEndpoint,
                isLoopback: byom.isLoopback,
                providerId: byom.provider.id,
                providerName: byom.provider.name,
                providerSupportsOAuth: byom.provider.supportsOAuth,
                providerKeyPlaceholder: byom.provider.keyPlaceholder,
                providerRequiresKey: byom.provider.requiresApiKey,
                customModel: byom.customModel,
                customReasoningModel: byom.customReasoning,
                customAutocompleteModel: byom.customAuto,
                suggestedModels: buildSuggestedModels(byom, balanceInfo?.availableModels),
                taskTimeoutMs,
                autoResolvedReasoningModel: autoTask.model,
                autoResolvedReasoningLabel: autoTask.displayName,
                autoResolvedAutocompleteModel: autoInline.model,
                autoResolvedAutocompleteLabel: autoInline.displayName,
                maskedKey: apiKey ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : 'Не задан',
                metadataLabel: metadata.objects.length && !metadata.isDemoFallback ? `Метаданные: ${metadata.objects.length} объектов` : 'Метаданные не найдены',
                metadataAvailable: metadata.objects.length > 0 && !metadata.isDemoFallback,
                projectBspMethods
            });
        };

        const refreshSidebarStatusSafely = async () => {
            const byom = getByomState();
            const autoTask = AutoModelRouter.getBestCachedModel('task');
            const autoInline = AutoModelRouter.getBestCachedModel('inline');
            const taskTimeoutMs = normalizeTaskTimeoutMs(vscode.workspace?.getConfiguration?.('normahub1c')?.get?.<number>('taskTimeoutMs', 0));
            try {
                await refreshSidebarStatus();
            } catch (err) {
                this._postMessage({
                    type: 'sidebarStatus',
                    hasKey: Boolean(apiKey),
                    gatewayStatusLabel: apiKey || byom.isLoopback ? 'Не удалось проверить подключение' : 'Ключ не настроен',
                    gatewayStatusBadge: 'badge-warn',
                    balanceDisplay: 'Статус шлюза недоступен',
                    gatewayActive: false,
                    baseUrl: byom.baseUrl,
                    isCustomEndpoint: byom.isCustomEndpoint,
                    isLoopback: byom.isLoopback,
                    providerId: byom.provider.id,
                    providerName: byom.provider.name,
                    providerSupportsOAuth: byom.provider.supportsOAuth,
                    providerKeyPlaceholder: byom.provider.keyPlaceholder,
                    providerRequiresKey: byom.provider.requiresApiKey,
                    customModel: byom.customModel,
                    customReasoningModel: byom.customReasoning,
                    customAutocompleteModel: byom.customAuto,
                    suggestedModels: buildSuggestedModels(byom),
                    taskTimeoutMs,
                    autoResolvedReasoningModel: autoTask.model,
                    autoResolvedReasoningLabel: autoTask.displayName,
                    autoResolvedAutocompleteModel: autoInline.model,
                    autoResolvedAutocompleteLabel: autoInline.displayName,
                    maskedKey: apiKey ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : 'Не задан',
                    metadataLabel: 'Не удалось прочитать структуру',
                    metadataAvailable: false
                });
                console.error('[NormaHub] Sidebar status refresh failed:', err);
            }
        };

        this._refreshAuthStatus = async () => {
            apiKey = await NormaHubClient.getApiKey(this._context);
            await refreshSidebarStatusSafely();
        };

        const sendEditorContext = () => {
            const editor = vscode.window.activeTextEditor;
            if (editor && editor.document) {
                const docName = editor.document.fileName.split(/[/\\]/).pop() || '';
                const isBsl = ['bsl', '1c', 'oscript'].includes(editor.document.languageId) || /\.(bsl|os)$/i.test(docName);
                const root = workspaceRoot(editor.document);
                const ignoredForAi = Boolean(root && editor.document.fileName && isPathIgnoredForAi(editor.document.fileName, root));
                const sel = editor.selection;
                const lineCount = (!ignoredForAi && !sel.isEmpty && sel.end.line >= sel.start.line) ? (sel.end.line - sel.start.line + 1) : 0;
                const selText = (!ignoredForAi && !sel.isEmpty) ? editor.document.getText(sel) : '';
                this._postMessage({
                    type: 'editorContext',
                    fileName: docName,
                    isBsl,
                    lineCount,
                    hasSelection: !ignoredForAi && !sel.isEmpty,
                    documentUri: editor.document.uri?.toString(),
                    documentVersion: editor.document.version,
                    selectedText: selText
                });
            } else {
                this._postMessage({
                    type: 'editorContext',
                    fileName: '',
                    isBsl: false,
                    lineCount: 0,
                    hasSelection: false,
                    selectedText: ''
                });
            }
        };

        viewDisposables.push(
            vscode.window.onDidChangeActiveTextEditor(sendEditorContext),
            vscode.window.onDidChangeTextEditorSelection(sendEditorContext)
        );
        const textDocListener = vscode.workspace.onDidChangeTextDocument?.(event => {
            const doc = event?.document;
            if (!doc || vscode.window.activeTextEditor?.document !== doc || !isBslDocument(doc)) return;
            const fileName = doc.fileName.split(/[/\\]/).pop() || '';
            this._postMessage({
                type: 'documentVersionChanged',
                documentUri: doc.uri?.toString(),
                fileName,
                version: doc.version,
            });
        });
        if (textDocListener) viewDisposables.push(textDocListener);

        sendEditorContext();

        webviewView.webview.onDidReceiveMessage(async (data) => {
            if (!data || typeof data.type !== 'string') return;
            try {
            switch (data.type) {
                case 'setUiLanguage': {
                    const changeId = ++this._languageChangeId;
                    try {
                        const language = await saveUiLanguage(this._context, data.language);
                        if (changeId !== this._languageChangeId) break;
                        this._language = language;
                        this._validation?.refreshReports();
                        this._onLanguageChanged?.(language);
                        this._postMessage({type:'uiLanguageChanged',language:this._language,catalogue:getWebviewCatalogue(this._language)});
                        sendEditorContext();
                        if (this._lastSidebarStatus) this._postMessage(this._lastSidebarStatus);
                    } catch {
                        if (changeId !== this._languageChangeId) break;
                        this._postMessage({type:'uiLanguageChanged',language:this._language,catalogue:getWebviewCatalogue(this._language),error:'Не удалось сохранить язык интерфейса.'});
                    }
                    break;
                }
                case 'getEditorContext':
                    sendEditorContext();
                    break;

                case 'webviewReady':
                    this._ready = true;
                    this._sendNavigation();
                    sendEditorContext();
                    await refreshSidebarStatusSafely();
                    break;

                case 'deleteKey':
                    await NormaHubClient.setApiKey(this._context, '');
                    apiKey = await NormaHubClient.getApiKey(this._context);
                    this._onProviderChanged?.();
                    await refreshSidebarStatusSafely();
                    break;

                case 'saveKey': {
                    const trimmedKey = typeof data.value === 'string' ? data.value.trim() : '';
                    if (!trimmedKey) throw new Error('Введите API-ключ. Для удаления используйте отдельную кнопку.');
                    const isDefaultEndpoint = NormaHubClient.isDefaultBaseUrl();
                    const keySource = typeof data.source === 'string' ? data.source : 'settings';
                    if (isDefaultEndpoint && !trimmedKey.startsWith('nr_hub_')) {
                        const detected = detectKeyProvider(trimmedKey);
                        const suggested = Array.isArray(detected) ? [...detected] : (detected ? [detected] : []);
                        const errText = suggested.length > 0
                            ? translateText('Это не ключ Norma (nr_hub_…). Похоже на ключ {provider} — подключите его как отдельного провайдера.', this._language, {
                                provider: suggested.map(id => getProviderPreset(id).shortLabel).join(' / '),
                            })
                            : translateText('Ключ Norma начинается с nr_hub_. Для другого провайдера выберите его в Настройках.', this._language);
                        this._postMessage({ type: 'keyProviderMismatch', suggested, message: errText, source: keySource });
                        this._postMessage({ type: 'toast', message: errText });
                        break;
                    }
                    if (!isDefaultEndpoint && trimmedKey.startsWith('nr_hub_')) {
                        const errText = translateText('Ключ Norma работает только с api.normahub.cc.', this._language);
                        this._postMessage({ type: 'keyProviderMismatch', suggested: ['normahub'], message: errText, source: keySource });
                        this._postMessage({ type: 'toast', message: errText });
                        break;
                    }
                    await NormaHubClient.setApiKey(this._context, trimmedKey);
                    apiKey = await NormaHubClient.getApiKey(this._context);
                    this._onProviderChanged?.();
                    vscode.window.showInformationMessage(translateText('API-ключ сохранен в защищенном SecretStorage.', this._language));
                    this._postMessage({ type: 'toast', message: 'API-ключ сохранен в защищенном хранилище' });
                    await refreshSidebarStatusSafely();
                    break;
                }

                case 'saveProviderKey': {
                    const trimmedKey = typeof data.value === 'string' ? data.value.trim() : '';
                    if (!trimmedKey) throw new Error('Введите API-ключ. Для удаления используйте отдельную кнопку.');
                    const requestedId = typeof data.providerId === 'string' ? data.providerId : '';
                    const targetPreset = getProviderPreset(requestedId);
                    if (targetPreset.id === 'custom' && !NormaHubClient.isDefaultBaseUrl()) {
                        await NormaHubClient.setApiKey(this._context, trimmedKey);
                    } else {
                        const effectivePreset = await applyProviderPreset({ providerId: targetPreset.id });
                        await NormaHubClient.setApiKey(this._context, trimmedKey, effectivePreset.baseUrl || NormaHubClient.DEFAULT_BASE_URL);
                    }
                    apiKey = await NormaHubClient.getApiKey(this._context);
                    this._onProviderChanged?.();
                    vscode.window.showInformationMessage(translateText('API-ключ сохранен в защищенном SecretStorage.', this._language));
                    this._postMessage({ type: 'toast', message: 'API-ключ сохранен в защищенном хранилище' });
                    await refreshSidebarStatusSafely();
                    break;
                }

                case 'selectProvider': {
                    await applyProviderPreset(data);
                    apiKey = await NormaHubClient.getApiKey(this._context);
                    this._onProviderChanged?.();
                    this._postMessage({ type: 'toast', message: 'Настройки провайдера сохранены' });
                    await refreshSidebarStatusSafely();
                    break;
                }

                case 'saveProviderModels': {
                    await applyProviderModels(data);
                    this._onProviderChanged?.();
                    this._postMessage({ type: 'toast', message: 'Модели провайдера сохранены' });
                    await refreshSidebarStatusSafely();
                    break;
                }

                case 'changeModel':
                    await this._handleChangeModel(data.model, data.purpose);
                    break;

                case 'changeTaskTimeout':
                    await this._handleChangeTaskTimeout(data.timeoutMs);
                    break;

                case 'openAuditSettings':
                    await vscode.commands.executeCommand('workbench.action.openSettings', '@id:normahub1c.auditDisabledRules');
                    break;

                case 'openExtensionSettings':
                    await vscode.commands.executeCommand('workbench.action.openSettings', 'normahub1c');
                    break;

                case 'openGatewaySettings':
                    await vscode.commands.executeCommand('workbench.action.openSettings', '@id:normahub1c.baseUrl');
                    break;

                case 'openCustomModelSettings':
                    await vscode.commands.executeCommand('workbench.action.openSettings', '@id:normahub1c.customModel');
                    break;

                case 'openBilling':
                    vscode.env.openExternal(vscode.Uri.parse('https://normahub.cc'));
                    break;

                case 'openProductLink':
                    await openProductLink(data.link);
                    break;

                case 'startNormahubAuth': {
                    const authState = beginNormahubAuthSession();
                    const authUrl = await openNormahubAuthLink(authState);
                    this._postMessage({ type: 'authFlowStarted', url: authUrl });
                    break;
                }

                case 'openB2B':
                    vscode.env.openExternal(vscode.Uri.parse('https://normahub.cc'));
                    break;

                case 'generateQuery':
                    await this._handleGenerateQuery(data.intent, data.refinePreviewId, data.taskKind === 'code' ? 'code' : 'query', data.overrideModel);
                    break;

                case 'generateCode':
                    await this._handleGenerateQuery(data.intent, data.refinePreviewId, 'code', data.overrideModel);
                    break;

                case 'reviewGitDiff':
                    await this._handleReviewGitDiff(Boolean(data.useAi));
                    break;

                case 'refactorQuery':
                    await this._handleRefactorQuery(data.rawQuery);
                    break;

                case 'inspectQueryOrSkd':
                    await this._handleInspectQueryOrSkd(data.rawInput);
                    break;

                case 'generateBatchTemplate':
                    await this._handleGenerateBatchTemplate(data.entity, data.tabular, data.register, data.registerType, data.fields, data.sourceMode);
                    break;

                case 'generateExtension':
                    await this._handleGenerateExtension(data.method, data.directive, data.params, data.isFunction, data.moduleType, data.originalMethodCode);
                    break;

                case 'checkCfeUpgrade':
                    await this._handleCheckCfeUpgrade();
                    break;

                case 'generateFormButton':
                    await this._handleGenerateFormButton(data.buttonName, data.title, data.commandName, data.parentName);
                    break;

                case 'auditSelection':
                    await this._handleAuditSelection();
                    break;

                case 'auditCodeSnippet':
                    await this._handleAuditCodeSnippet(data.code);
                    break;

                case 'jumpToLine':
                    await this._handleJumpToLine(data.line);
                    break;

                case 'insertCode':
                    await this._handleInsertCode(data.previewId);
                    break;

                case 'reviewPreview':
                    await this.review().open(data.previewId);
                    break;

                case 'openResult':
                    await this._previews.open(data.previewId);
                    break;

                case 'exportComparisonRequest':
                    await this._comparison.exportRequest(data.previewId);
                    break;

                case 'openValidationMenu':
                    await this.validation().menu(data.previewId);
                    break;

                case 'manageRunnerProfile':
                    await this.manageRunnerProfile();
                    break;

                case 'compareQueryData':
                    await this._comparison.compare(data.previewId);
                    break;

                case 'insertBsp': {
                    const projectMethods = BSPHelper.extractProjectMethods(this._lastMetadata);
                    const method = [...BSPHelper.STANDARD_MODULES, ...projectMethods].find(m => m.example === data.code);
                    if (!method) throw new Error('Пример БСП не найден.');
                    const result = this._previews.add(method.example, 'bsl', captureEditorTarget());
                    await this._handleInsertCode(result.previewId);
                    break;
                }

                case 'cancelTask':
                    this._queryAbort?.abort();
                    break;

                case 'explainSelection':
                    await this._handleExplainSelection(data.code);
                    break;

                case 'copyToClipboard':
                    if (typeof data.text === 'string' && data.text.length <= 2_000_000) {
                        await vscode.env.clipboard.writeText(data.text);
                    }
                    break;

                case 'generateBdd':
                    await this._handleGenerateBdd(data.entity, data.tabular, data.register, data.prompt, data.openEditor, data.useAI, data.stepsText);
                    break;

                case 'analyzeTechLog':
                    await this._handleAnalyzeTechLog(data.rawLog);
                    break;

                case 'analyzeTechLogFile':
                    await this._handleAnalyzeTechLogFile();
                    break;

                case 'generateLogCfg':
                    await this._handleGenerateLogCfg();
                    break;

                case 'scanMetadata':
                    await this._handleScanMetadata();
                    break;

                case 'searchMetadata': {
                    const meta = this._lastMetadata ?? await MetadataScanner.scanWorkspace(workspaceRoot());
                    if (!this._lastMetadata && meta && !meta.isDemoFallback) {
                        this._lastMetadata = meta;
                    }
                    const items = searchMetadataItems(meta, typeof data.query === 'string' ? data.query : '', 12);
                    this._postMessage({
                        type: 'metadataSuggestions',
                        items,
                        tokenStart: typeof data.tokenStart === 'number' ? data.tokenStart : -1,
                    });
                    break;
                }

                case 'openDraftHistory':
                    await vscode.commands.executeCommand('normahub1c.showDraftHistory');
                    break;

                case 'checkSidecarStatus':
                    await this._handleCheckSidecar();
                    break;

                case 'startSidecar':
                    await vscode.commands.executeCommand('normahub1c.startSidecar');
                    await this._handleCheckSidecar();
                    break;

                case 'stopSidecar':
                    await vscode.commands.executeCommand('normahub1c.stopSidecar');
                    await this._handleCheckSidecar();
                    break;

                case 'copySidecarToken':
                    await vscode.commands.executeCommand('normahub1c.copySidecarToken');
                    break;

                case 'openWorkspaceFile':
                    await this._handleOpenWorkspaceFile(data.relativePath);
                    break;
            }
            } catch (error) {
                const message = NormaHubClient.isCancelledError(error) ? 'Генерация отменена.' : gatewayErrorMessage(error);
                const resultTypes: Record<string, string> = {
                    generateBatchTemplate: 'batchResult',
                    generateExtension: 'extensionResult',
                    checkCfeUpgrade: 'extensionResult',
                    inspectQueryOrSkd: 'refactorResult',
                    generateFormButton: 'formBtnResult',
                    generateBdd: 'bddResult',
                    scanMetadata: 'metadataResult',
                    explainSelection: 'explainResult',
                    analyzeTechLogFile: 'techLogResult',
                    generateLogCfg: 'techLogResult',
                };
                this._postMessage({ type: resultTypes[data.type] || 'toast', error: message, message });
            }
        });
        await updateHtml();
    }

    private async _handleChangeModel(model: string, purpose: ModelPurpose = 'reasoningModel') {
        if (!['autocompleteModel', 'reasoningModel'].includes(purpose)) throw new Error('Неизвестная настройка модели.');
        const config = vscode.workspace.getConfiguration('normahub1c');
        if (!NormaHubClient.isDefaultBaseUrl()) {
            const validCustom = validateCustomModelId(model);
            if (!validCustom) throw new Error('Введите корректный идентификатор модели.');
            const customKey = purpose === 'autocompleteModel' ? 'customAutocompleteModel' : 'customReasoningModel';
            const globalTarget = vscode.ConfigurationTarget?.Global ?? 1;
            await config.update(customKey, validCustom, globalTarget);
            this._onProviderChanged?.();
            this._postMessage({ type: 'toast', message: purpose === 'autocompleteModel' ? 'Модель автодополнения сохранена' : 'Модель генерации сохранена' });
            await this._refreshAuthStatus?.();
            return;
        }
        model = validateModel(model);
        const inspected = config.inspect?.(purpose);
        const target = inspected?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
            : inspected?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update(purpose, model, target);
        const effectiveConfig = vscode.workspace.getConfiguration('normahub1c');
        const autoTask = AutoModelRouter.getBestCachedModel('task');
        const autoInline = AutoModelRouter.getBestCachedModel('inline');
        this._postMessage({
            type: 'modelsChanged',
            reasoningModel: resolveModel(effectiveConfig.get<string>('reasoningModel'), 'gpt-6.1-sol'),
            autocompleteModel: resolveModel(effectiveConfig.get<string>('autocompleteModel')),
            autoResolvedReasoningModel: autoTask.model,
            autoResolvedReasoningLabel: autoTask.displayName,
            autoResolvedAutocompleteModel: autoInline.model,
            autoResolvedAutocompleteLabel: autoInline.displayName,
        });
        this._postMessage({ type: 'toast', message: purpose === 'autocompleteModel' ? 'Модель автодополнения сохранена' : 'Модель генерации сохранена' });
    }

    private async _handleChangeTaskTimeout(rawTimeoutMs: unknown) {
        const timeoutMs = normalizeTaskTimeoutMs(rawTimeoutMs);
        const config = vscode.workspace.getConfiguration('normahub1c');
        const inspected = config.inspect?.('taskTimeoutMs');
        const target = inspected?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
            : inspected?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update('taskTimeoutMs', timeoutMs, target);
        this._onProviderChanged?.();
        this._postMessage({ type: 'taskTimeoutChanged', timeoutMs });
        this._postMessage({ type: 'toast', message: 'Таймаут задач сохранён' });
    }

    private static _isFastFallbackEligible(err: unknown): boolean {
        if (err instanceof NormaHubTransportError) {
            return err.kind === 'timeout' || err.kind === 'connect_timeout' || err.kind === 'interrupted';
        }
        if (err instanceof NormaHubHttpError) {
            return err.status === 502 || err.status === 503 || err.status === 504 || err.status === 408;
        }
        return false;
    }

    private async _handleGenerateQuery(
        intent: string,
        refinePreviewId?: string,
        taskKind: 'query' | 'code' = 'query',
        overrideModel?: string
    ) {
        if (!this._view || this._queryPending) return;
        if (typeof intent !== 'string' || !intent.trim()) {
            this._postMessage({ type: 'queryResult', error: 'Опишите задачу для запроса 1С.' });
            return;
        }
        const refinementBase = typeof refinePreviewId === 'string' && refinePreviewId
            ? this._previews.getRefinementBase(refinePreviewId)
            : undefined;
        const nextIteration = refinementBase ? refinementBase.iteration + 1 : 1;
        let target = captureEditorTarget({ allowAnySelection: true });
        const snapshot = captureTaskContext();
        const initialEditor = vscode.window.activeTextEditor;
        const hadEmptySelection = Boolean(initialEditor && initialEditor.selection.isEmpty && isBslDocument(initialEditor.document));
        const initialDocText = hadEmptySelection && initialEditor ? initialEditor.document.getText() : '';
        const initialCursorOffset = hadEmptySelection && initialEditor && typeof initialEditor.document.offsetAt === 'function'
            ? initialEditor.document.offsetAt(initialEditor.selection.active || initialEditor.selection.start)
            : -1;
        this._queryPending = true;
        this._postMessage({ type: 'taskState', busy: true });
        this._queryAbort = new AbortController();
        const stream = this._createStreamEmitter('query', nextIteration);
        const safeOverride = typeof overrideModel === 'string' && overrideModel.trim() ? overrideModel.trim() : undefined;
        let attemptedModel = safeOverride || vscode.workspace?.getConfiguration?.('normahub1c')?.get?.<string>('reasoningModel', 'gpt-6.1-sol') || 'gpt-6.1-sol';
        try {
            const result = await runAiTask(
                this._context,
                taskKind,
                intent,
                snapshot,
                this._queryAbort.signal,
                progress => {
                    if (progress.resolvedModel) attemptedModel = progress.resolvedModel;
                    this._postMessage({ type: 'taskProgress', ...progress });
                },
                {
                    refinement: refinementBase
                        ? { previousCode: refinementBase.code, iteration: refinementBase.iteration, history: refinementBase.history }
                        : undefined,
                    ...(safeOverride ? { overrideModel: safeOverride } : {}),
                    onToken: stream.onToken
                }
            );
            stream.stop();
            if (taskKind === 'code' && hadEmptySelection && target && result.sourceCurrent && initialCursorOffset >= 0) {
                const enclosing = findEnclosingBslProcedure(initialDocText, initialCursorOffset);
                if (enclosing) {
                    const procMatches = [...result.code.matchAll(/(?:^|\n)\s*(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/gi)];
                    const hasEnd = /(?:^|\n)\s*(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)(?![\w\u0400-\u04FF])/i.test(result.code);
                    if (procMatches.length === 1 && hasEnd && procMatches[0][1].toLowerCase() === enclosing.methodName.toLowerCase()) {
                        const posAt = target.document.positionAt;
                        const upgradedSelection = typeof posAt === 'function'
                            ? new vscode.Range(posAt.call(target.document, enclosing.startOffset), posAt.call(target.document, enclosing.endOffset))
                            : target.selection;
                        target = Object.freeze({
                            ...target,
                            position: upgradedSelection ? upgradedSelection.start : target.position,
                            selection: upgradedSelection,
                            offsets: Object.freeze({ start: enclosing.startOffset, end: enclosing.endOffset }),
                        });
                    }
                }
            }
            const disabledRules = vscode.workspace.getConfiguration('normahub1c').get<string[]>('auditDisabledRules', []) || [];
            const { auditTotal, auditIssues } = inspectGeneratedDraft(result.code, taskKind, disabledRules);
            const refineMeta: PreviewRefinementMeta = {
                iteration: nextIteration,
                history: [...(refinementBase?.history || []), intent.trim().slice(0, 400)].slice(-4),
                refinable: true
            };
            const refreshedAutoTask = AutoModelRouter.getBestCachedModel('task');
            this._sendCode('queryResult', result.code, target,
                { candidateId: result.candidateId, generationStatus: result.generationStatus, taskKind,
                    auditTotal, auditIssues,
                    autoResolvedReasoningModel: refreshedAutoTask.model,
                    autoResolvedReasoningLabel: refreshedAutoTask.displayName,
                    ...(!result.sourceCurrent ? { message: 'Исходный контекст изменился. Черновик можно открыть или скопировать; для вставки повторите генерацию.' } : {}) },
                { task: result.task, contentHash: result.contentHash, isCurrent: result.isCurrent },
                refineMeta);
            try {
                const limit = clampDraftHistoryLimit(vscode.workspace.getConfiguration('normahub1c').get('draftHistoryLimit', 20));
                await appendDraftHistory(this._context, {
                    kind: taskKind,
                    intent,
                    code: result.code,
                    model: result.model,
                    fileName: target?.name || '',
                }, limit);
            } catch { /* History persistence failure must not break AI output UX. */ }
        } catch (err) {
            stream.stop();
            const cancelled = NormaHubClient.isCancelledError(err);
            const refreshedAutoTask = AutoModelRouter.getBestCachedModel('task');
            const autoResolvedFields = {
                autoResolvedReasoningModel: refreshedAutoTask.model,
                autoResolvedReasoningLabel: refreshedAutoTask.displayName,
            };
            const fallbackCandidate = (!cancelled && NormaHubClient.isDefaultBaseUrl() && NormaHub1CSidebarProvider._isFastFallbackEligible(err))
                ? (attemptedModel === 'gpt-6.1-sol' ? 'deepseek-v4.1-flash-1017' : 'gpt-6.1-sol')
                : undefined;
            const fallbackFields = fallbackCandidate
                ? {
                    canFallbackFast: true,
                    fallbackModel: fallbackCandidate,
                    fallbackModelLabel: getModelDisplayLabel(fallbackCandidate),
                    retryIntent: intent,
                    retryRefinePreviewId: refinementBase && typeof refinePreviewId === 'string' ? refinePreviewId : '',
                    retryTaskKind: taskKind,
                }
                : {};
            if (refinementBase) {
                this._postMessage({
                    type: 'queryResult',
                    error: cancelled ? 'Доработка отменена.' : gatewayErrorMessage(err),
                    preservePrevious: true,
                    ...autoResolvedFields,
                    ...fallbackFields,
                });
            } else {
                this._postMessage({
                    type: 'queryResult',
                    error: cancelled ? 'Генерация отменена.' : gatewayErrorMessage(err),
                    ...autoResolvedFields,
                    ...fallbackFields,
                });
            }
        } finally { stream.stop(); this._queryPending = false; this._queryAbort = undefined; this._postMessage({ type: 'taskState', busy: false }); }
    }

    private async _handleExplainSelection(selectedCode?: string) {
        const intent = this._pendingExplainIntent || 'Объясни этот фрагмент и предложи улучшения.';
        const pendingTarget = this._pendingExplainTarget;
        this._pendingExplainIntent = undefined;
        this._pendingExplainTarget = undefined;
        if (!this._view) return;
        if (this._queryPending) throw new Error('Дождитесь текущей AI-задачи или отмените её.');
        const activeEditor = vscode.window.activeTextEditor;
        const root = workspaceRoot(pendingTarget?.document ?? activeEditor?.document);
        const matchesActiveSelection = Boolean(
            activeEditor && isBslDocument(activeEditor.document) && !activeEditor.selection.isEmpty
            && (selectedCode === undefined || activeEditor.document.getText(activeEditor.selection) === selectedCode)
        );
        const candidateFilePath = pendingTarget?.document?.fileName
            || (matchesActiveSelection || selectedCode === undefined ? activeEditor?.document?.fileName : undefined);
        if (root && candidateFilePath && isPathIgnoredForAi(candidateFilePath, root)) {
            throw new Error('Файл исключён политикой .normahubignore и не может быть отправлен во внешний ИИ.');
        }
        const snapshot = typeof selectedCode === 'string' && !matchesActiveSelection ? captureSnippetContext(selectedCode) : captureTaskContext();
        const preCapturedTarget = pendingTarget ?? (matchesActiveSelection || selectedCode === undefined ? captureEditorTarget({ allowAnySelection: true }) : undefined);
        const code = snapshot.code;
        if (!code.trim()) throw new Error('Выделите BSL-код или вставьте фрагмент для объяснения.');
        this._queryPending = true;
        this._postMessage({ type: 'taskState', busy: true });
        this._queryAbort = new AbortController();
        const stream = this._createStreamEmitter('explain');
        try {
            const result = await runAiTask(
                this._context,
                'explain',
                intent,
                snapshot,
                this._queryAbort.signal,
                progress => this._postMessage({ type: 'taskProgress', ...progress }),
                { onToken: stream.onToken }
            );
            stream.stop();
            const report = [!result.sourceCurrent ? 'Исходный контекст изменился. Объяснение относится к захваченному фрагменту.' : '', result.code].filter(Boolean).join('\n\n');
            const preview = this._previews.add(report, 'markdown');
            const fixTarget = preCapturedTarget;
            const targetOrig = fixTarget?.baseText ? fixTarget.baseText.slice(fixTarget.offsets.start, fixTarget.offsets.end) : undefined;
            const fixCode = extractApplyableBslBlock(result.code, targetOrig);
            let fixMeta: Record<string, unknown> = {};
            if (fixCode && fixTarget) {
                const addedFix = this._previews.add(fixCode, 'bsl', fixTarget);
                fixMeta = {
                    fixPreviewId: addedFix.previewId,
                    fixReviewAvailable: addedFix.reviewAvailable,
                    fixTargetName: addedFix.targetName,
                };
            }
            this._postMessage({ type: 'explainResult', report: result.code, previewId: preview.previewId, taskId: result.task.taskId, candidateId: result.candidateId,
                sourceCurrent: result.sourceCurrent, generationStatus: result.generationStatus, executionVerified: false,
                ...fixMeta,
                ...(!result.sourceCurrent ? { message: 'Исходный контекст изменился. Объяснение относится к захваченному фрагменту.' } : {}) });
        } catch (error) {
            stream.stop();
            this._postMessage({ type: 'explainResult', error: NormaHubClient.isCancelledError(error) ? 'Анализ отменён.' : gatewayErrorMessage(error) });
        } finally { stream.stop(); this._queryPending = false; this._queryAbort = undefined; this._postMessage({ type: 'taskState', busy: false }); }
    }

    private async _handleReviewGitDiff(useAi = false) {
        if (!this._view) return;
        const rootPath = workspaceRoot();
        if (!rootPath) {
            this._postMessage({ type: 'auditResult', report: 'Откройте рабочую область с Git-репозиторием перед проверкой diff.' });
            return;
        }
        const disabledRules = vscode.workspace.getConfiguration('normahub1c').get<string[]>('auditDisabledRules', []);
        const { review: diffReview, filteredBslDiffText } = prepareFilteredGitDiffReview({ workspacePath: rootPath, disabledRules });
        this._postMessage({
            type: 'auditResult',
            issues: diffReview.issues,
            report: diffReview.report,
            canJump: false,
        });
        if (!useAi) return;
        if (this._queryPending) throw new Error('Дождитесь текущей AI-задачи или отмените её.');
        if (!filteredBslDiffText.trim()) return;
        const rules = diffReview.teamRulesText ? { rawRulesText: diffReview.teamRulesText } : loadProjectCopilotRules(rootPath);
        const snapshot = captureSnippetContext(filteredBslDiffText.slice(0, 16000));
        this._queryPending = true;
        this._postMessage({ type: 'taskState', busy: true });
        this._queryAbort = new AbortController();
        const stream = this._createStreamEmitter('explain');
        try {
            const result = await runAiTask(
                this._context,
                'review',
                `Проведи AI Code Review текущего Git diff BSL. Локальная сводка:\n${diffReview.report.slice(0, 4000)}`,
                snapshot,
                this._queryAbort.signal,
                progress => this._postMessage({ type: 'taskProgress', ...progress }),
                { onToken: stream.onToken, extraRules: rules.rawRulesText }
            );
            stream.stop();
            const preview = this._previews.add(result.code, 'markdown');
            this._postMessage({
                type: 'explainResult',
                report: result.code,
                previewId: preview.previewId,
                taskId: result.task.taskId,
                candidateId: result.candidateId,
                sourceCurrent: result.sourceCurrent,
                generationStatus: result.generationStatus,
                executionVerified: false,
            });
        } catch (error) {
            stream.stop();
            this._postMessage({ type: 'explainResult', error: NormaHubClient.isCancelledError(error) ? 'Анализ отменён.' : gatewayErrorMessage(error) });
        } finally { stream.stop(); this._queryPending = false; this._queryAbort = undefined; this._postMessage({ type: 'taskState', busy: false }); }
    }

    private async _handleRefactorQuery(rawQuery: string) {
        if (!this._view) return;
        if (!rawQuery || !rawQuery.trim()) {
            this._postMessage({ type: 'refactorResult', error: 'Вставьте текст запроса 1С для оптимизации.' });
            return;
        }
        const result = QueryBuilder.refactorQuery(rawQuery);
        this._postMessage({ type:'refactorResult', code: result.refactoredQuery, ...this._previews.add(result.refactoredQuery, 'plaintext'),
            optimizations: result.appliedOptimizations, reason: result.reason,
            changed: result.appliedOptimizations.length > 0
        });
    }

    private async _handleInspectQueryOrSkd(rawInput?: string) {
        if (!this._view) return;
        const editorText = vscode.window.activeTextEditor?.document?.getText?.() || '';
        const source = typeof rawInput === 'string' && rawInput.trim() ? rawInput : editorText;
        if (!source.trim()) {
            this._postMessage({ type: 'refactorResult', error: 'Вставьте текст запроса 1С или XML схемы СКД для проверки.' });
            return;
        }
        if (/<DataCompositionSchema\b/i.test(source)) {
            const skd = inspectSkdSchema({ schemaXml: source });
            this._postMessage({
                type: 'refactorResult',
                code: skd.report,
                ...this._previews.add(skd.report, 'markdown'),
                reason: `СКД: наборов ${skd.dataSetsCount}, замечаний ${skd.issuesCount}`,
                changed: false,
            });
            return;
        }
        const insp = QueryBuilder.inspectQuery(source);
        const lines = [
            `## Проверка запроса 1С (${insp.issues.length ? `замечаний: ${insp.issues.length}` : 'замечаний не найдено'})`,
            ...insp.issues.map((i, idx) => `${idx + 1}. **[${i.severity.toUpperCase()}] ${i.code}**: ${i.message}\n   - ${i.recommendation}`),
        ];
        if (insp.issues.length === 0) {
            lines.push('Структурных антипаттернов в запросе не обнаружено (проверяются эвристики ИТС).');
        }
        const report = lines.join('\n');
        this._postMessage({
            type: 'refactorResult',
            code: report,
            ...this._previews.add(report, 'markdown'),
            reason: insp.issues.length ? `Найдено замечаний: ${insp.issues.length}` : 'Антипаттерны ИТС не обнаружены',
            changed: false,
        });
    }

    private async _handleGenerateBatchTemplate(entity: string, tabular: string, register: string, registerType = 'Остатки', fields: string[] = [], sourceMode: 'document' | 'table' = 'document') {
        const target = captureEditorTarget();
        const metadata = await MetadataScanner.scanWorkspace(workspaceRoot(target?.document));
        const code = QueryBuilder.generateBatchQuery({ entityName: entity, tabularSection: tabular, registerName: register,
            registerType: registerType as 'Остатки', fields, sourceMode, metadata, includeScaffolding: true });
        this._sendCode('batchResult', code, target);
    }

    private async _handleGenerateExtension(
        method: string,
        directive: ExtensionDirective,
        paramsStr: string,
        isFunction = false,
        moduleType: 'МодульОбъекта' | 'МодульФормы' | 'ОбщийМодуль' = 'МодульОбъекта',
        originalMethodCode?: string
    ) {
        const activeCode = isBslDocument(vscode.window.activeTextEditor?.document)
            ? vscode.window.activeTextEditor?.document.getText()
            : undefined;
        const code = ExtensionGenerator.generateInterceptor({
            targetMethod: method,
            directive,
            parameters: paramsStr ? splitParameters(paramsStr) : [],
            isFunction: !!isFunction,
            moduleType,
            originalMethodCode: originalMethodCode && originalMethodCode.trim() ? originalMethodCode : activeCode,
        });
        this._sendCode('extensionResult', code, captureEditorTarget());
    }

    private async _handleCheckCfeUpgrade() {
        if (!this._view) return;
        const editor = vscode.window.activeTextEditor;
        if (!editor || !isBslDocument(editor.document)) {
            this._postMessage({ type: 'extensionResult', error: 'Откройте BSL-модуль расширения CFE в активном редакторе перед проверкой обновления.' });
            return;
        }
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            title: 'Выберите BSL-модуль нового типового релиза поставщика',
            filters: { 'BSL Modules': ['bsl', 'os'] },
        });
        if (!picked?.length) return;
        const stats = fs.statSync(picked[0].fsPath);
        if (stats.size > 16 * 1024 * 1024) {
            this._postMessage({ type: 'extensionResult', error: 'Выбранный файл поставщика превышает 16 МБ.' });
            return;
        }
        const newVendorCode = fs.readFileSync(picked[0].fsPath, 'utf8');
        const analysis = ExtensionGenerator.analyzeUpgradeConflicts({
            extensionModuleCode: editor.document.getText(),
            newVendorModuleCode: newVendorCode,
        });
        this._postMessage({ type: 'extensionResult', code: analysis.report, reportOnly: true });
    }

    private async _handleGenerateFormButton(buttonName: string, title: string, commandName: string, parentName?: string) {
        const code = ExtensionGenerator.generateFormButtonExtension(buttonName, title, commandName, parentName);
        this._sendCode('formBtnResult', code, captureEditorTarget());
    }

    private async _handleAuditSelection() {
        if (!this._view) return;
        this._auditDocument = undefined;
        const editor = vscode.window.activeTextEditor;
        if (!editor || !(['bsl', '1c', 'oscript'].includes(editor.document.languageId) || /\.(bsl|os)$/i.test(editor.document.fileName))) {
            this._postMessage({ type: 'auditResult', report: 'Откройте модуль BSL для анализа.' });
            return;
        }

        const code = editor.selection.isEmpty
            ? editor.document.getText()
            : editor.document.getText(editor.selection);

        const lineOffset = editor.selection.isEmpty ? 0 : editor.selection.start.line;
        const issues = StandardsChecker.auditCode(code, {disabledRules:vscode.workspace.getConfiguration('normahub1c').get<string[]>('auditDisabledRules', [])}).map(issue => ({ ...issue, line: issue.line + lineOffset }));
        this._auditDocument = { uri: editor.document.uri, version: editor.document.version };
        const report = StandardsChecker.formatAuditReport(issues);
        this._postMessage({ type: 'auditResult', issues, report, canJump: true });
    }

    private async _handleAuditCodeSnippet(code: string) {
        if (!this._view) return;
        this._auditDocument = undefined;
        if (!code || !code.trim()) {
            this._postMessage({ type: 'auditResult', report: 'Вставьте код для проверки.' });
            return;
        }
        const issues = StandardsChecker.auditCode(code, {disabledRules:vscode.workspace.getConfiguration('normahub1c').get<string[]>('auditDisabledRules', [])});
        const report = StandardsChecker.formatAuditReport(issues);
        this._postMessage({ type: 'auditResult', issues, report, canJump: false });
    }

    private async _handleJumpToLine(lineNumber: number) {
        if (!this._auditDocument || !Number.isInteger(lineNumber) || lineNumber <= 0) return;
        const document = await vscode.workspace.openTextDocument(this._auditDocument.uri);
        if (document.version !== this._auditDocument.version) {
            this._postMessage({ type: 'toast', message: 'Модуль изменён после проверки. Запустите аудит повторно.' });
            return;
        }
        const editor = await vscode.window.showTextDocument(document);
        if (editor) {
            const line = Math.min(editor.document.lineCount - 1, Math.max(0, lineNumber - 1));
            const pos = new vscode.Position(line, 0);
            editor.selection = new vscode.Selection(pos, pos);
            editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
        }
    }

    private async _handleInsertCode(previewId: string) {
        try {
            const message = await this._previews.apply(previewId);
            this._postMessage({ type: 'previewApplied', previewId });
            this._postMessage({ type: 'toast', message });
        } catch (error) {
            this._postMessage({ type: 'toast', message: (error as Error).message });
        }
    }

    private async _handleGenerateBdd(entity: string, tabular: string, register: string, prompt = '', openEditor = false, useAI = false, stepsText = '') {
        if (!this._view) return;
        if (this._queryPending) throw new Error('Дождитесь завершения текущей AI-задачи или отмените её.');
        let feature: string;
        let taskResult: GeneratedTaskResult | undefined;
        if (useAI) {
            this._queryPending = true;
            this._postMessage({ type: 'taskState', busy: true });
            this._queryAbort = new AbortController();
            const stream = this._createStreamEmitter('bdd');
            try {
                const requirements = [prompt, entity && `Документ: ${entity}`, tabular && `Табличная часть: ${tabular}`, register && `Регистр: ${register}`].filter(Boolean).join('\n');
                taskResult = await runAiTask(this._context, 'bdd', requirements, captureTaskContext(), this._queryAbort.signal,
                    progress => this._postMessage({ type: 'taskProgress', ...progress }),
                    { suppliedBddSteps: stepsText, onToken: stream.onToken });
                stream.stop();
                feature = taskResult.code;
            } finally { stream.stop(); this._queryPending = false; this._queryAbort = undefined; this._postMessage({ type: 'taskState', busy: false }); }
        } else {
            const spec = BDDGenerator.generateDocumentScenario(entity || prompt, tabular, register);
            if (prompt) spec.scenarios[0].description = [spec.scenarios[0].description, prompt].filter(Boolean).join('\n');
            spec.scenarios[0].steps = parseVanessaSteps(stepsText);
            feature = BDDGenerator.generateFeature(spec);
        }
        const preview = this._previews.add(feature, 'gherkin', undefined, taskResult ? { task: taskResult.task, contentHash: taskResult.contentHash, isCurrent: taskResult.isCurrent } : undefined);
        const stepCount = feature.split(/\r?\n/).filter(line => /^\s*(?:Дано|Допустим|Когда|Тогда|И|Но|Given|When|Then|And|But)\s+/i.test(line)).length;
        const statusMessage = stepCount ? `Шагов: ${stepCount}. Проверьте их по библиотеке Vanessa и выполните в 1С.` : 'Сохранены только требования: исполняемых шагов нет.';
        this._postMessage({ type: 'bddResult', feature, stepCount,
            ...(taskResult ? { candidateId: taskResult.candidateId, generationStatus: taskResult.generationStatus } : {}),
            message: taskResult && !taskResult.sourceCurrent ? 'Исходный контекст изменился. Черновик можно открыть или скопировать; для вставки повторите генерацию.\n' + statusMessage : statusMessage, ...preview });
        if (openEditor) await this._previews.open(preview.previewId);
    }

    private async _handleAnalyzeTechLog(rawLog: string) {
        if (!this._view) return;
        if (!rawLog || !rawLog.trim()) {
            this._postMessage({ type: 'techLogResult', report: 'Вставьте текст лога ТЖ для анализа.' });
            return;
        }

        // Safe truncation if text exceeds 500 KB to protect Webview UI from freezing
        let processedLog = rawLog;
        let notice = '';
        if (rawLog.length > 500000) {
            processedLog = rawLog.slice(0, 500000);
            notice = '⚠️ Лог превышает 500 КБ. Проанализированы первые события для сохранения отзывчивости UI.\n\n';
        }

        const events = TechLogAnalyzer.parseLog(processedLog);
        const diagnoses = TechLogAnalyzer.diagnose(events);
        const lockGraph = TechLogAnalyzer.buildLockWaitGraph(events);
        const topOffenders = TechLogAnalyzer.summarizeTopOffenders(events, 5);
        const reportBody = lockGraph.edgesCount > 0 || events.length > 1
            ? TechLogAnalyzer.formatExtendedReport(diagnoses, events.length, { lockGraph, topOffenders })
            : TechLogAnalyzer.formatReport(diagnoses, events.length);
        const report = notice + reportBody;
        this._postMessage({ type: 'techLogResult', report, count: events.length, diagnosesCount: diagnoses.length, diagnoses, lockGraph, topOffenders, truncated: rawLog.length > 500000 });
    }

    private async _handleAnalyzeTechLogFile() {
        if (!this._view) return;
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: { '1C Tech Log': ['log', 'txt'] },
            title: 'Выберите файл или каталог логов ТЖ 1С (rphost_*.log)',
        });
        if (!picked?.length) return;
        const analysis = await TechLogAnalyzer.analyzeLogPath(picked[0].fsPath, {
            topN: 5,
        });
        this._postMessage({
            type: 'techLogResult',
            report: analysis.report,
            count: analysis.eventsFound,
            diagnosesCount: analysis.diagnosesCount,
            diagnoses: analysis.diagnoses,
            lockGraph: analysis.lockGraph,
            topOffenders: analysis.topOffenders,
            filesScanned: analysis.filesScanned,
            bytesScanned: analysis.bytesScanned,
        });
    }

    private async _handleGenerateLogCfg() {
        if (!this._view) return;
        const xml = TechLogAnalyzer.generateLogCfgXml({ preset: 'full_incident' });
        this._postMessage({
            type: 'techLogResult',
            report: xml,
            count: 0,
            diagnosesCount: 0,
        });
    }

    private async _handleScanMetadata() {
        if (!this._view) return;
        const rootPath = workspaceRoot();
        invalidateProjectContext(rootPath || undefined);
        MetadataScanner.clearCache(rootPath);
        clearInlineCompletionContextCache();
        const metadata = await MetadataScanner.scanWorkspace(rootPath);
        this._lastMetadata = metadata;
        this._postMessage({
            type: 'metadataResult',
            name: metadata.name,
            version: metadata.version,
            objectsCount: metadata.objects.length,
            summary: MetadataScanner.formatForPrompt(metadata),
            projectBspMethods: BSPHelper.extractProjectMethods(metadata),
        });
    }

    private async _handleCheckSidecar() {
        const token = await getStoredSidecarToken(this._context) ?? process.env.SIDECAR_AUTH_TOKEN;
        this._postMessage({ type: 'sidecarStatus', ...await checkSidecarHealth(token) });
    }

    private async _handleOpenWorkspaceFile(relativePath: string) {
        const bundledDocs = ['epf/README.md', 'turboconf/README.md', 'README.md'];
        const rootPath = bundledDocs.includes(relativePath) ? this._extensionUri.fsPath : workspaceRoot();
        if (!rootPath || typeof relativePath !== 'string' || !relativePath.trim()) {
            vscode.window.showWarningMessage(translateText('Откройте рабочую область перед открытием файла.', this._language));
            return;
        }
        const fullPath = path.isAbsolute(relativePath) ? relativePath : path.join(rootPath, relativePath);
        const relativeToRoot = path.relative(rootPath, fullPath);
        if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
            vscode.window.showErrorMessage(translateText('Нельзя открыть файл за пределами рабочей области.', this._language));
            return;
        }
        try {
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(fullPath));
            await vscode.window.showTextDocument(doc);
        } catch (err: any) {
            vscode.window.showErrorMessage(translateText(`Не удалось открыть файл: ${err.message}`, this._language));
        }
    }

    private _getHtmlForWebview(apiKey: string, balance: any, selectedModel: string, metadata?: ConfigurationMetadata, autocompleteModel: string = DEFAULT_AUTOCOMPLETE_MODEL): string {
        autocompleteModel = resolveModel(autocompleteModel);
        selectedModel = resolveModel(selectedModel, 'gpt-6.1-sol');
        const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[char]!));
        const maskedKey = escapeHtml(apiKey ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : 'Не задан');
        const normahubLogoUri = this._view?.webview.asWebviewUri && vscode.Uri?.joinPath
            ? this._view.webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'norma-logo-64.png'))?.toString() || ''
            : '';
        const brandBadge = normahubLogoUri
            ? `<span class="brand-badge brand-badge-logo" role="img" aria-label="Norma 1C"><img src="${escapeHtml(normahubLogoUri)}" alt="" width="26" height="26"/></span>`
            : `<span class="brand-badge" role="img" aria-label="Norma 1C"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 18.5V5.5l13 13V5.5"/><path class="brand-prompt" d="M8.6 14.2l1.6 1.3-1.6 1.3M11.8 16.8h2.4" stroke-width="2"/></svg></span>`;
        const isGatewayActive = balance && balance.status === 'active';
        const isInsufficient = balance && balance.status === 'insufficient_funds';
        const isLimitReached = balance && balance.status === 'limit_reached';
        const isUnavailable = balance && balance.status === 'unavailable';
        const balanceDisplay = escapeHtml(isGatewayActive
            ? 'Баланс и лимиты — в кабинете Norma'
            : (isInsufficient ? 'Баланс исчерпан на normahub.cc' : (apiKey ? (balance?.error || 'Проверяем подключение…') : 'Ключ не настроен')));
        const gatewayStatusLabel = escapeHtml(isGatewayActive
            ? 'Ключ принят'
            : (isInsufficient ? 'Баланс исчерпан' : (isLimitReached ? 'Лимит ключа исчерпан' :
                (apiKey ? (balance ? (isUnavailable ? 'Шлюз недоступен' : 'Ошибка') : 'Проверяем…') : 'Не настроен'))));
        const gatewayStatusBadge = isGatewayActive ? 'badge-ok' : (isInsufficient || isLimitReached || isUnavailable || !balance ? 'badge-warn' : (apiKey ? 'badge-crit' : 'badge-warn'));

        // Dictionary-encode static BSP catalog to keep Webview HTML strictly slim under 280 KB
        const bspModDict: string[] = [];
        const bspCtxDict: string[] = [];
        const bspDictIdx = (arr: string[], val: string) => {
            const existing = arr.indexOf(val);
            if (existing !== -1) return existing;
            arr.push(val);
            return arr.length - 1;
        };
        const bspModulesJson = JSON.stringify({
            m: bspModDict,
            c: bspCtxDict,
            r: BSPHelper.STANDARD_MODULES.map(method => {
                const modIdx = bspDictIdx(bspModDict, method.module);
                const ctxIdx = bspDictIdx(bspCtxDict, method.context);
                const sigTail = method.signature.startsWith(`${method.method}(`)
                    ? method.signature.slice(method.method.length)
                    : method.signature;
                const callHead = `${method.module}.${method.method}(`;
                const exPacked = method.example.includes(callHead)
                    ? method.example.replace(callHead, '~(')
                    : method.example;
                return [
                    modIdx,
                    method.method,
                    ctxIdx,
                    sigTail,
                    method.description,
                    exPacked,
                    BSP_DESCRIPTIONS_EN[method.method] || method.description,
                ];
            }),
        }).replace(/</g, '\\u003c');
        const workspaceToolsJson = JSON.stringify(workspaceTools);
        const byomState = buildByomState();
        const byomBaseUrl = byomState.baseUrl;
        const isCustomEndpoint = byomState.isCustomEndpoint;
        const isLoopbackEndpoint = byomState.isLoopback;
        const allowsKeylessEndpoint = byomState.allowsKeyless;
        const activeProvider = byomState.provider;
        const hasInitialKey = Boolean(apiKey);
        const hasInitialAccess = hasInitialKey || (isCustomEndpoint && allowsKeylessEndpoint);
        const customReasoning = byomState.customReasoning;
        const customAuto = byomState.customAuto;
        const activeCustomModel = byomState.customModel;
        const gatewaySectionTitle = isCustomEndpoint ? 'Шлюз ИИ (BYOM)' : 'Шлюз Norma';
        const initialTaskTimeoutMs = normalizeTaskTimeoutMs(vscode.workspace?.getConfiguration?.('normahub1c')?.get?.<number>('taskTimeoutMs', 0));
        const initialAutoTask = AutoModelRouter.getBestCachedModel('task');
        const initialAutoInline = AutoModelRouter.getBestCachedModel('inline');
        const normaModelCatalog: ReadonlyArray<readonly [string, string]> = [
            ['auto', 'Автоматически'],
            ['deepseek-v4.1-flash-1017', 'DeepSeek v4.1 Flash 1017'],
            ['gpt-6.2-sol', 'GPT-6.2 Sol'],
            ['gpt-6.1-sol', 'GPT-6.1 Sol'],
            ['gpt-6-sol', 'GPT-6 Sol'],
            ['claude-opus-5-5', 'Claude Opus 5.5'],
            ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
            ['claude-fable-5-2', 'Claude Fable 5.2'],
            ['gemini-4-carbon', 'Gemini 4 Carbon'],
        ];
        const normaModelOptionsMarkup = normaModelCatalog
            .map(([id, label]) => `<option value="${id}"${id === 'auto' ? ' data-i18n="Автоматически"' : ''}${selectedModel === id ? ' selected' : ''}>${label}</option>`)
            .join('');
        const renderModelInfoControl = (btnId: string, tipId: string, curId: string) =>
            `<button id="${btnId}" type="button" class="model-info-btn" data-action="toggleModelInfo" data-info-target="${tipId}" aria-label="Справка об автовыборе модели" data-i18n-aria-label="Справка об автовыборе модели" aria-expanded="false" aria-describedby="${tipId}">?</button><div id="${tipId}" class="model-info-popover" role="tooltip"><div class="model-info-text" data-i18n="В режиме «Автоматически» скрипт по информации из Norma выбирает наиболее быструю доступную модель.">В режиме «Автоматически» скрипт по информации из Norma выбирает наиболее быструю доступную модель.</div><div id="${curId}" class="model-info-current"></div></div>`;
        const providerOptionsMarkup = AI_PROVIDER_PRESETS
            .map(p => `<option value="${p.id}"${p.id === activeProvider.id ? ' selected' : ''}${p.id === 'custom' ? ' data-i18n="Свой OpenAI API"' : ''}>${escapeHtml(p.name)}</option>`)
            .join('');
        const keyInputPlaceholderAttr = isCustomEndpoint
            ? `placeholder="${escapeHtml(activeProvider.keyPlaceholder)}"`
            : 'placeholder="Вставьте ключ вида nr_hub_..." data-i18n-placeholder="Вставьте ключ вида nr_hub_..."';
        const metadataLabel = metadata?.isDemoFallback
            ? 'Примерные метаданные'
            : (metadata?.objects?.length ? 'Метаданные доступны' : 'Метаданные не найдены');
        const metadataStatus = metadata && !metadata.isDemoFallback && metadata.objects.length ? 'online' : 'idle';
        const languageSearchTokens: Record<string, string> = {
            ru: 'ru russia russian россия снг еаэс русский',
            kk: 'kk kz kazakhstan kazakh казахстан казахский қазақша',
            be: 'be by belarus belarusian беларусь белорусский беларуская',
            uk: 'uk ua ukraine ukrainian украина украинский українська',
            uz: 'uz uzbekistan uzbek узбекистан узбекский ozbekcha',
            ky: 'ky kg kyrgyzstan kyrgyz кыргызстан киргизский кыргызча',
            az: 'az azerbaijan azerbaijani азербайджан азербайджанский azerbaycan',
            hy: 'hy am armenia armenian армения армянский hayeren',
            ka: 'ka ge georgia georgian грузия грузинский kartuli',
            ro: 'ro md romania moldova romanian молдова румыния румынский romana',
            en: 'en us uk international english английский',
            de: 'de at ch germany dach german германия немецкий deutsch',
            pl: 'pl poland polish польша польский polski',
            vi: 'vi vn vietnam vietnamese вьетнам вьетнамский tieng viet',
        };
        const uiLangRowsJson = JSON.stringify(
            UI_LANGUAGES.map(m => [
                m.code,
                m.shortCode,
                m.nativeName,
                m.regionLabel,
                m.group === 'cis' ? 0 : 1,
                languageSearchTokens[m.code] || '',
            ])
        ).replace(/</g, '\\u003c');
        const activeLanguageMeta = getUiLanguageMeta(this._language);
        const cspNonce = crypto.randomBytes(16).toString('base64');
        const cspSource = this._view?.webview.cspSource || '';
        const cssUri = this._view?.webview.asWebviewUri && vscode.Uri?.joinPath
            ? this._view.webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'dist', 'webview.css'))?.toString() || ''
            : '';
        const styleHeadTag = cssUri
            ? `<link rel="stylesheet" href="${escapeHtml(cssUri)}">`
            : `<style nonce="${cspNonce}">${compactCss(`${workspaceStyles}\n${authSplashStyles}`)}</style>`;
        const styleSrcDirective = cssUri && cspSource
            ? `'nonce-${cspNonce}' ${cspSource}`
            : `'nonce-${cspNonce}'`;
        const bodyMarkup = compactHtmlMarkup(`<svg class="is-hidden" aria-hidden="true"><defs><symbol id="i-chk" viewBox="0 0 16 16"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></symbol><symbol id="i-chev" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></symbol><symbol id="i-eye" viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.8"/></g></symbol><symbol id="i-eye-off" viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l12 12"/><path d="M6.4 6.5A2 2 0 0 0 9.5 9.6"/><path d="M3.6 4.7C2.3 5.8 1.5 8 1.5 8s2.4 4.2 6.5 4.2c1.2 0 2.3-.3 3.2-.8"/><path d="M6.7 3.9c.4-.1.9-.1 1.3-.1 4.1 0 6.5 4.2 6.5 4.2s-.7 1.3-1.9 2.4"/></g></symbol><symbol id="i-srch" viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><circle cx="7" cy="7" r="4.8"/><path d="M10.7 10.7 14 14"/></g></symbol><symbol id="i-clr" viewBox="0 0 16 16"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M4 4l8 8M12 4l-8 8"/></symbol><symbol id="i-hist" viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 4.8v3.5l2.2 1.4"/></g></symbol></defs></svg>${authSplashMarkup(normahubLogoUri, hasInitialAccess)}

    <header class="top-navbar">
        <div class="brand-block">
            ${brandBadge}
            <div class="brand-title"><span data-i18n="Norma · Помощник 1С">Norma · Помощник 1С</span></div>
        </div>
        <div class="header-badges">
            <label class="sr-only" for="uiLanguageSelector"><span data-i18n="Язык панели">Язык панели</span></label>
            <div class="lang-picker-wrap" id="uiLanguagePickerWrap">
                <div class="lang-picker" id="uiLanguagePicker" title="Язык интерфейса" data-i18n-title="Язык интерфейса">
                    <svg class="lang-picker-globe" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.3"/>
                        <ellipse cx="8" cy="8" rx="2.9" ry="6.25" stroke="currentColor" stroke-width="1.2"/>
                        <path d="M2.2 6h11.6M2.2 10h11.6" stroke="currentColor" stroke-width="1.2"/>
                    </svg>
                    <span class="lang-picker-code" id="uiLanguageCode" aria-hidden="true">${activeLanguageMeta.shortCode}</span>
                    <svg class="lang-picker-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                        <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    <select id="uiLanguageSelector" class="lang-picker-native" data-i18n-preserve aria-label="Язык панели" aria-haspopup="listbox" aria-expanded="false" aria-controls="uiLanguageMenu" data-change="changeUiLanguage" data-i18n-aria-label="Язык панели"></select>
                </div>
                <div id="uiLanguageMenu" class="lang-menu" role="dialog" aria-label="Язык интерфейса" data-i18n-aria-label="Язык интерфейса" hidden>
                    <div class="lang-menu-search-wrap">
                        <svg class="lang-menu-search-icon" aria-hidden="true"><use href="#i-srch"/></svg>
                        <input id="uiLanguageSearch" class="lang-menu-search" type="search" autocomplete="off" spellcheck="false" placeholder="Поиск языка…" aria-label="Поиск языка…" data-i18n-placeholder="Поиск языка…" data-i18n-aria-label="Поиск языка…"/>
                    </div>
                    <div class="lang-menu-list-wrap">
                        <div id="uiLanguageListbox" class="lang-menu-list" role="listbox" aria-label="Язык панели" data-i18n-aria-label="Язык панели"></div>
                    </div>
                    <div id="uiLanguageEmpty" class="lang-menu-empty is-hidden" data-i18n="Язык не найден">Язык не найден</div>
                </div>
            </div>
            <button class="theme-toggle-btn" data-action="toggleTheme" id="themeBtn" type="button" title="Переключить цветовую тему" aria-label="Включить светлую тему" data-i18n-title="Переключить цветовую тему" data-i18n-aria-label="Включить светлую тему">
                <svg class="theme-icon-sun" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <circle cx="8" cy="8" r="3.2" stroke="currentColor" stroke-width="1.4"/>
                    <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.15 1.15M11.45 11.45l1.15 1.15M12.6 3.4l-1.15 1.15M4.55 11.45 3.4 12.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>
                </svg>
                <svg class="theme-icon-moon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M13.2 9.85A5.5 5.5 0 0 1 6.15 2.8a5.5 5.5 0 1 0 7.05 7.05Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
                </svg>
                <span id="themeLabel" class="sr-only"><span data-i18n="Светлая">Светлая</span></span>
            </button>
        </div>
    </header>

    <nav class="category-segmented" role="tablist" aria-label="Основные разделы" data-i18n-aria-label="Основные разделы">
        <button id="cat-btn-ai" class="seg-btn active" type="button" role="tab" aria-selected="true" aria-current="page" data-action="selectCategory" data-category="ai"><span data-i18n="ИИ-помощник">ИИ-помощник</span></button>
        <button id="cat-btn-tools" class="seg-btn" type="button" role="tab" aria-selected="false" data-action="selectSubTool" data-tool="tools"><span data-i18n="Инструменты 1С">Инструменты 1С</span></button>
        <button id="cat-btn-settings" class="seg-btn" type="button" role="tab" aria-selected="false" data-action="selectSubTool" data-tool="settings"><span data-i18n="Настройки">Настройки</span></button>
    </nav>

    <div class="section-label is-hidden" id="toolBreadcrumb"><span id="sectionLabel"><span data-i18n="Инструмент">Инструмент</span></span><span class="section-label-line"></span><button id="toolBreadcrumbBack" class="breadcrumb-back" type="button" data-action="navigateBackFromTool" data-i18n="Каталог задач">Каталог задач</button></div>

    <div id="tab-ai-overview" class="tab-panel active">
        <div class="pilot-context-bar context-empty" id="editorContextBanner" data-context-state="empty">
            <span class="pilot-context-dot" id="pilotContextDot">●</span>
            <div class="pilot-context-info">
                <span class="pilot-context-file" id="pilotContextFile"><span data-i18n="BSL-модуль не выбран">BSL-модуль не выбран</span></span>
                <span class="pilot-context-sel" id="pilotContextSel"><span data-i18n="Откройте .bsl или .os для контекста">Откройте .bsl или .os для контекста</span></span>
            </div>
            <button class="context-refresh-btn" type="button" data-action="refreshEditorContext" title="Обновить контекст редактора" aria-label="Обновить контекст редактора" data-i18n-title="Обновить контекст редактора" data-i18n-aria-label="Обновить контекст редактора">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.75v2.6h-2.6"/>
                </svg>
                <span class="sr-only" data-i18n="Обновить">Обновить</span>
            </button>
        </div>

        <div id="pilotEmptyHint" class="pilot-empty-hint">
            <p class="pilot-empty-title" data-i18n="Опишите задачу для BSL-запроса или выберите готовый пример:">Опишите задачу для BSL-запроса или выберите готовый пример:</p>
            <div class="pilot-starter-list">
                <button class="pilot-starter-chip" type="button" data-action="fillCockpitPrompt" data-prompt="Остатки товаров на дату документа по складам и организации" data-i18n-prompt="Остатки товаров на дату документа по складам и организации"><span data-i18n="Остатки по складам">Остатки по складам</span></button>
                <button class="pilot-starter-chip" type="button" data-action="fillCockpitPrompt" data-prompt="Обороты продаж по номенклатуре и контрагентам за период с итогами" data-i18n-prompt="Обороты продаж по номенклатуре и контрагентам за период с итогами"><span data-i18n="Продажи с итогами">Продажи с итогами</span></button>
                <button class="pilot-starter-chip" type="button" data-action="fillCockpitPrompt" data-prompt="Контроль отрицательных остатков перед проведением через временную таблицу" data-i18n-prompt="Контроль отрицательных остатков перед проведением через временную таблицу"><span data-i18n="Контроль остатков (ВТ)">Контроль остатков (ВТ)</span></button>
            </div>
        </div>

        <div class="pilot-prompt-card">
            <div class="pilot-prompt-top">
                <div class="pilot-prompt-chips">
                    <span role="button" tabindex="0" class="pilot-mention-chip" data-action="insertMentionAt" title="Метаданные 1С" data-i18n-title="Метаданные 1С">
                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.5"/><path d="M10.5 8v1.2a1.6 1.6 0 0 0 3.2 0V8a5.7 5.7 0 1 0-2.5 4.7"/></svg>
                        <span data-i18n="Объект">Объект</span>
                    </span>
                </div>
                <button id="btnDraftHistory" class="pilot-history-btn" type="button" data-action="openDraftHistory" title="История черновиков" aria-label="История черновиков" data-i18n-title="История черновиков" data-i18n-aria-label="История черновиков">
                    <svg aria-hidden="true"><use href="#i-hist"/></svg>
                    <span class="pilot-history-label" data-i18n="История">История</span>
                </button>
            </div>
            <div id="cockpitRefineBar" class="pilot-refine-bar is-hidden">
                <span id="cockpitRefineLabel" class="pilot-refine-label">Доработка черновика v1</span>
                <button id="btnResetCockpitRefine" class="pilot-refine-reset" type="button" data-action="resetCockpitRefine"><span data-i18n="Новый запрос">Новый запрос</span></button>
            </div>
            <div class="pilot-prompt-row">
                <textarea id="cockpitPromptInput" rows="2" aria-label="Описание задачи для генерации запроса 1С" placeholder="Например: остатки товаров на дату документа по складам и организации" aria-autocomplete="list" aria-controls="mentionMenu" aria-expanded="false" data-i18n-aria-label="Описание задачи для генерации запроса 1С" data-i18n-placeholder="Например: остатки товаров на дату документа по складам и организации"></textarea>
                <div id="mentionMenu" class="mention-menu is-hidden" role="listbox" aria-label="Метаданные 1С" data-i18n-aria-label="Метаданные 1С"></div>
            </div>
            <div class="pilot-composer-bar">
                <div class="pilot-composer-left">
                    <select id="cockpitTaskMode" class="pilot-mode-select" aria-label="Режим AI-помощника" data-i18n-aria-label="Режим AI-помощника" data-change="changeCockpitTaskMode">
                        <option value="query" selected data-i18n="Режим: Запрос 1С">Режим: Запрос 1С</option>
                        <option value="code" data-i18n="Режим: Код BSL">Режим: Код BSL</option>
                    </select>
                    <div class="pilot-model-group model-info-wrap">
                        <select id="cockpitModelSelect" class="pilot-model-select" data-change="syncModelSelection"></select>
                        ${renderModelInfoControl('cockpitModelInfoBtn', 'cockpitModelInfoTip', 'cockpitModelInfoCurrent')}
                    </div>
                </div>
                <div class="pilot-composer-right">
                    <button id="btnSendCockpitPrompt" class="pilot-send-btn" type="button" data-action="runCockpitPrompt" title="Сгенерировать (Ctrl+Enter)" data-i18n-title="Сгенерировать (Ctrl+Enter)">
                        <span class="sr-only" data-i18n="Сформировать запрос">Сформировать запрос</span>
                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M8 12.75V3.5M4.25 7.25 8 3.5l3.75 3.75"/>
                        </svg>
                    </button>
                    <button id="cancelAiTask" class="pilot-stop-btn is-hidden" type="button" data-action="cancelTask">
                        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                            <rect x="4" y="4" width="8" height="8" rx="1.5"/>
                        </svg>
                        <span data-i18n="Остановить">Остановить</span>
                    </button>
                </div>
            </div>
            <div id="cockpitPromptStatus" class="pilot-prompt-status" role="status" aria-live="polite"></div>
            <div id="cockpitRetryBar" class="pilot-retry-bar is-hidden">
                <button id="btnRetryFastModel" class="pilot-retry-fast-btn" type="button" data-action="retryQueryFastModel"></button>
            </div>
        </div>

        <div id="cockpitOutputStudio" class="output-studio is-hidden">
            <div class="studio-header">
                <div class="studio-badge" id="cockpitBadge"><span data-i18n="✓ Предпросмотр результата">✓ Предпросмотр результата</span></div>
                <div class="studio-meta" id="cockpitMeta"><span data-i18n="18 строк BSL">18 строк BSL</span></div>
            </div>
            <div class="studio-target" id="cockpitTarget"><span data-i18n="Выберите, куда применить результат.">Выберите, куда применить результат.</span></div>
            <div class="studio-actions-bar">
                <div class="studio-actions-primary">
                    <button class="studio-btn-primary context-required-action" type="button" data-action="insertCockpitCode" disabled>
                        <span data-i18n="↵ Вставить в активный файл">↵ Вставить в активный файл</span>
                    </button>
                    <button class="studio-btn-secondary" type="button" data-action="copyCockpitCode">
                        <span data-i18n="Копировать">Копировать</span>
                    </button>
                    <button class="studio-btn-ghost" type="button" data-action="clearCockpitOutput" title="Закрыть" aria-label="Закрыть" data-i18n-title="Закрыть" data-i18n-aria-label="Закрыть">✕</button>
                </div>
                <div class="studio-actions-secondary">
                    <button class="studio-btn-util" type="button" data-action="openCockpitResult"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button id="reviewPreview" class="studio-btn-util" type="button" data-action="reviewCockpitCode" hidden><span data-i18n="Сравнить изменения">Сравнить изменения</span></button>
                    <span id="queryValidationSlot" hidden><button id="queryValidation" class="studio-btn-util" type="button" data-action="openQueryValidation"><span data-i18n="Проверить результат">Проверить результат</span></button></span>
                </div>
            </div>
            <pre class="studio-code-pre"><code id="cockpitCodePre"></code></pre>
        </div>
        <div id="cockpitAuditRow" class="cockpit-audit-row is-hidden" role="status" aria-live="polite">
            <div class="cockpit-audit-head">
                <span id="cockpitAuditSummary" class="cockpit-audit-summary"></span>
                <button id="btnFixCockpitAudit" class="studio-btn-util cockpit-audit-fix-btn is-hidden" type="button" data-action="fixCockpitAudit"><span data-i18n="Исправить замечания ИТС">Исправить замечания ИТС</span></button>
            </div>
            <ul id="cockpitAuditList" class="cockpit-audit-list"></ul>
        </div>
    </div>

    <section id="tab-tools" class="tab-panel" aria-label="Инструменты 1С" data-i18n-aria-label="Инструменты 1С">
        <label class="sr-only" for="toolSearch"><span data-i18n="Найти инструмент по задаче">Найти инструмент по задаче</span></label>
        <div class="search-field">
            <svg class="search-field-icon" aria-hidden="true"><use href="#i-srch"/></svg>
            <input id="toolSearch" type="search" placeholder="Найти инструмент…" data-input="handleToolSearchInput" data-i18n-placeholder="Найти инструмент…"/>
            <button id="toolSearchClear" class="search-clear-btn" type="button" data-action="clearToolSearch" title="Очистить поиск" aria-label="Очистить поиск" data-i18n-title="Очистить поиск" data-i18n-aria-label="Очистить поиск" hidden>
                <svg aria-hidden="true"><use href="#i-clr"/></svg>
            </button>
        </div>
        <div id="toolCatalog"></div>
    </section>

    <div id="tab-queries-refactor" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Подготовка пакета запроса">Подготовка пакета запроса</span></div>
                    <span class="badge badge-ok"><span data-i18n="Локальное преобразование">Локальное преобразование</span></span>
                </div>
                <div class="card-desc"><span data-i18n="Подготавливает пакет из одного SELECT с одним виртуальным JOIN. Сохраняет имена полей и NULL. Результат откройте отдельно: вызывающий код нужно адаптировать к пакету.">Подготавливает пакет из одного SELECT с одним виртуальным JOIN. Сохраняет имена полей и NULL. Результат откройте отдельно: вызывающий код нужно адаптировать к пакету.</span></div>
                <div class="form-group">
                    <label class="form-label" for="refactorInput"><span data-i18n="Текст исходного запроса 1С:">Текст исходного запроса 1С:</span></label>
                    <textarea id="refactorInput" placeholder="Вставьте один SELECT с соединением виртуальной таблицы..." data-i18n-placeholder="Вставьте один SELECT с соединением виртуальной таблицы..."></textarea>
                </div>
                <div class="btn-group">
                    <button type="button" data-action="refactorQuery"><span data-i18n="Подготовить пакет">Подготовить пакет </span><kbd class="kbd-on-primary">Ctrl+Enter</kbd></button>
                    <button class="secondary" type="button" data-action="inspectQueryOrSkd"><span data-i18n="Проверить запрос / СКД">Проверить запрос / СКД</span></button>
                </div>
                <div id="refactorStatus" class="status-note"></div>
                <div id="refactorOutput" class="code-box is-hidden"></div>
                <div class="btn-group is-hidden" id="refactorActions">
                    <button class="secondary" type="button" data-action="openResultFrom" data-target="refactorOutput"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button class="secondary" type="button" data-action="insertCodeFrom" data-target="refactorOutput"><span data-i18n="Вставить в модуль">Вставить в модуль</span></button>
                    <button class="secondary" type="button" data-action="copyCodeFrom" data-target="refactorOutput"><span data-i18n="Копировать">Копировать</span></button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-queries-batch" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Шаблон контроля дефицита">Шаблон контроля дефицита</span></div>
                    <span class="badge badge-ok"><span data-i18n="BSL-шаблон">BSL-шаблон</span></span>
                </div>
                <div class="card-desc"><span data-i18n="Формирует пакет запроса для поиска дефицита. Укажите все измерения и один числовой ресурс. Блокировки и движения реализуются в логике документа.">Формирует пакет запроса для поиска дефицита. Укажите все измерения и один числовой ресурс. Блокировки и движения реализуются в логике документа.</span></div>
                <div class="form-group">
                    <label class="form-label" for="batchEntity"><span data-i18n="Документ конфигурации:">Документ конфигурации:</span></label>
                    <input type="text" id="batchEntity" placeholder="Например: РеализацияТоваровУслуг или ЗаказКлиента"  data-i18n-placeholder="Например: РеализацияТоваровУслуг или ЗаказКлиента"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="batchTabular"><span data-i18n="Табличная часть документа:">Табличная часть документа:</span></label>
                    <input type="text" id="batchTabular" placeholder="Например: Товары или Состав"  data-i18n-placeholder="Например: Товары или Состав"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="batchRegister"><span data-i18n="Регистр накопления:">Регистр накопления:</span></label>
                    <input type="text" id="batchRegister" placeholder="Например: ТоварыНаСкладах или Взаиморасчеты"  data-i18n-placeholder="Например: ТоварыНаСкладах или Взаиморасчеты"/>
                </div>
                <div class="form-static-meta">
                    <span data-i18n="Вид виртуальной таблицы:">Вид виртуальной таблицы:</span>
                    <span class="badge badge-context" data-i18n="Остатки">Остатки</span>
                </div>
                <div class="form-group"><label class="form-label" for="batchSource"><span data-i18n="Источник строк:">Источник строк:</span></label><select id="batchSource"><option value="table" data-i18n="Текущие строки (модуль объекта, сервер)">Текущие строки (модуль объекта, сервер)</option><option value="document" data-i18n="Сохранённые строки базы по ссылке">Сохранённые строки базы по ссылке</option></select></div>
                <p class="card-desc" data-i18n="Сопоставление: Номенклатура=Товар, Склад=@Склад. @ берёт реквизит шапки; ресурс: Количество=Вес. Имена проверяются по метаданным проекта.">Сопоставление: Номенклатура=Товар, Склад=@Склад. @ берёт реквизит шапки; ресурс: Количество=Вес. Имена проверяются по метаданным проекта.</p>
                <div class="form-group"><label class="form-label" for="batchDimensions"><span data-i18n="Измерения регистра и источники (через запятую):">Измерения регистра и источники (через запятую):</span></label><input type="text" id="batchDimensions" placeholder="Например: Номенклатура, Склад"  data-i18n-placeholder="Например: Номенклатура, Склад"/></div>
                <div class="form-group"><label class="form-label" for="batchResource"><span data-i18n="Числовой ресурс:">Числовой ресурс:</span></label><input type="text" id="batchResource" placeholder="Например: Количество"  data-i18n-placeholder="Например: Количество"/></div>
                <button type="button" data-action="generateBatch"><span data-i18n="Сформировать шаблон запроса">Сформировать шаблон запроса</span></button>
                <div id="batchOutput" class="code-box is-hidden"></div>
                <div class="btn-group is-hidden" id="batchActions">
                    <button class="secondary" type="button" data-action="reviewCodeFrom" data-target="batchOutput"><span data-i18n="Сравнить изменения">Сравнить изменения</span></button>
                    <button class="secondary" type="button" data-action="openResultFrom" data-target="batchOutput"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button class="secondary" type="button" data-action="insertCodeFrom" data-target="batchOutput"><span data-i18n="Вставить в модуль">Вставить в модуль</span></button>
                    <button class="secondary" type="button" data-action="copyCodeFrom" data-target="batchOutput"><span data-i18n="Копировать">Копировать</span></button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-bsp" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="База знаний БСП 3.1">База знаний БСП 3.1</span></div>
                    <span id="bspCountBadge" class="badge badge-ok"><span data-i18n="40 методов">40 методов</span></span>
                </div>
                <div class="card-desc"><span data-i18n="Типовые методы БСП 3.1 вместо лишних запросов; сверяйте сигнатуры с вашей версией конфигурации.">Типовые методы БСП 3.1 вместо лишних запросов; сверяйте сигнатуры с вашей версией конфигурации.</span></div>
                <div class="form-group">
                    <label class="form-label" for="bspSearchInput"><span data-i18n="Быстрый поиск по методам и описанию:">Быстрый поиск по методам и описанию:</span></label>
                    <div class="search-field">
                        <svg class="search-field-icon" aria-hidden="true"><use href="#i-srch"/></svg>
                        <input type="search" id="bspSearchInput" placeholder="Введите имя метода, реквизит или действие..." data-input="filterBsp" data-i18n-placeholder="Введите имя метода, реквизит или действие..."/>
                        <button id="bspSearchClear" class="search-clear-btn" type="button" data-action="clearBspSearch" title="Очистить поиск" aria-label="Очистить поиск" data-i18n-title="Очистить поиск" data-i18n-aria-label="Очистить поиск" hidden>
                            <svg aria-hidden="true"><use href="#i-clr"/></svg>
                        </button>
                    </div>
                </div>
                <div class="chips-row" id="bspFilters">
                    <button type="button" class="chip active" aria-pressed="true" data-action="setBspSubsystem" data-subsystem=""><span data-i18n="Все методы">Все методы</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="__project__"><span data-i18n="Проект">Проект</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="ОбщегоНазначения"><span data-i18n="Общего назначения">Общего назначения</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="СтроковыеФункции"><span data-i18n="Строковые функции">Строковые функции</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="ДлительныеОперации"><span data-i18n="Длительные операции">Длительные операции</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="Пользователи"><span data-i18n="Пользователи">Пользователи</span></button>
                    <button type="button" class="chip" aria-pressed="false" data-action="setBspSubsystem" data-subsystem="УправлениеДоступом"><span data-i18n="Управление доступом">Управление доступом</span></button>
                </div>
                <div id="bspListContainer" class="bsp-list"></div>
            </section>
        </div>
    </div>

    <div id="tab-extensions" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Конструктор перехвата в расширении">Конструктор перехвата в расширении</span></div>
                    <span class="badge badge-ok">&cfe</span>
                </div>
                <div class="card-desc"><span data-i18n="BSL-шаблон перехвата &amp;Вместо, &amp;Перед или &amp;После. Сверьте сигнатуру и тип модуля с исходным методом. Сборка .cfe выполняется в Конфигураторе.">BSL-шаблон перехвата &amp;Вместо, &amp;Перед или &amp;После. Сверьте сигнатуру и тип модуля с исходным методом. Сборка .cfe выполняется в Конфигураторе.</span></div>
                <div class="form-group">
                    <label class="form-label" for="extMethod"><span data-i18n="Имя перехватываемой процедуры или функции:">Имя перехватываемой процедуры или функции:</span></label>
                    <input type="text" id="extMethod" placeholder="Например: ОбработкаПроведения или ПриЗаписи"  data-i18n-placeholder="Например: ОбработкаПроведения или ПриЗаписи"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="extDirective"><span data-i18n="Директива перехвата (аннотация):">Директива перехвата (аннотация):</span></label>
                    <select id="extDirective" data-change="changeExtDirective">
                        <option value="Вместо" data-i18n="&amp;Вместо (с обязательным вызовом ПродолжитьВызов)">&amp;Вместо (с обязательным вызовом ПродолжитьВызов)</option>
                        <option value="Перед" data-i18n="&amp;Перед (с контролем флага Отказ = Истина)">&amp;Перед (с контролем флага Отказ = Истина)</option>
                        <option value="После" data-i18n="&amp;После (постобработка после исполнения типового кода)">&amp;После (постобработка после исполнения типового кода)</option>
                        <option value="ИзменениеИКонтроль" data-i18n="&amp;ИзменениеИКонтроль (#Вставка / #Удаление)">&amp;ИзменениеИКонтроль (#Вставка / #Удаление)</option>
                    </select>
                </div>
                <div id="extOriginalWrap" class="form-group is-hidden">
                    <label class="form-label" for="extOriginalCode"><span data-i18n="Исходный метод поставщика (для &amp;ИзменениеИКонтроль):">Исходный метод поставщика (для &amp;ИзменениеИКонтроль):</span></label>
                    <textarea id="extOriginalCode" class="textarea-code-sm" placeholder="Вставьте Процедуру/Функцию типового модуля или оставьте пустым, если она открыта в редакторе..." data-i18n-placeholder="Вставьте Процедуру/Функцию типового модуля или оставьте пустым, если она открыта в редакторе..."></textarea>
                </div>
                <div class="form-group">
                    <label class="form-label" for="extParams"><span data-i18n="Входные параметры метода (через запятую):">Входные параметры метода (через запятую):</span></label>
                    <input type="text" id="extParams" placeholder="Например: Отказ, РежимПроведения"  data-i18n-placeholder="Например: Отказ, РежимПроведения"/>
                    <div class="form-hint"><span data-i18n="Параметры должны совпадать с исходным методом. Пустое поле — известная сигнатура события или метод без параметров.">Параметры должны совпадать с исходным методом. Пустое поле — известная сигнатура события или метод без параметров.</span></div>
                </div>
                <div class="form-row-2">
                    <div class="form-group"><label class="form-label" for="extKind"><span data-i18n="Вид метода:">Вид метода:</span></label><select id="extKind"><option value="procedure" data-i18n="Процедура">Процедура</option><option value="function" data-i18n="Функция (перехват &amp;Вместо)">Функция (перехват &amp;Вместо)</option></select></div>
                    <div class="form-group"><label class="form-label" for="extModule"><span data-i18n="Тип модуля:">Тип модуля:</span></label><select id="extModule"><option value="МодульОбъекта" data-i18n="Модуль объекта">Модуль объекта</option><option value="МодульФормы" data-i18n="Модуль формы">Модуль формы</option><option value="ОбщийМодуль" data-i18n="Общий модуль">Общий модуль</option></select></div>
                </div>
                <div class="btn-group">
                    <button type="button" data-action="generateExt"><span data-i18n="Сгенерировать перехватчик">Сгенерировать перехватчик</span></button>
                    <button class="secondary" type="button" data-action="checkCfeUpgrade"><span data-i18n="Проверить обновление CFE">Проверить обновление CFE</span></button>
                </div>
                <div id="extOutput" class="code-box is-hidden"></div>
                <div class="btn-group is-hidden" id="extActions">
                    <button class="secondary" type="button" data-action="reviewCodeFrom" data-target="extOutput"><span data-i18n="Сравнить изменения">Сравнить изменения</span></button>
                    <button class="secondary" type="button" data-action="openResultFrom" data-target="extOutput"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button class="secondary" type="button" data-action="insertCodeFrom" data-target="extOutput" data-default-label="Вставить в модуль расширения"><span data-i18n="Вставить в модуль расширения">Вставить в модуль расширения</span></button>
                    <button class="secondary" type="button" data-action="copyCodeFrom" data-target="extOutput"><span data-i18n="Копировать">Копировать</span></button>
                </div>
            </section>

            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Добавление кнопки в командную панель">Добавление кнопки в командную панель</span></div>
                    <span class="badge badge-context"><span data-i18n="Форма">Форма</span></span>
                </div>
                <div class="card-desc"><span data-i18n="Программное создание команды и кнопки в командной панели управляемой формы внутри обработчика ПриСозданииНаСервере.">Программное создание команды и кнопки в командной панели управляемой формы внутри обработчика ПриСозданииНаСервере.</span></div>
                <div class="form-group">
                    <label class="form-label" for="btnFormName"><span data-i18n="Имя элемента кнопки:">Имя элемента кнопки:</span></label>
                    <input type="text" id="btnFormName" placeholder="Например: КнопкаПечатиАкта или КнопкаЗаполнить"  data-i18n-placeholder="Например: КнопкаПечатиАкта или КнопкаЗаполнить"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="btnFormTitle"><span data-i18n="Заголовок кнопки на форме:">Заголовок кнопки на форме:</span></label>
                    <input type="text" id="btnFormTitle" placeholder="Например: Печать акта или Заполнить по остаткам"  data-i18n-placeholder="Например: Печать акта или Заполнить по остаткам"/>
                </div>
                <div class="form-group"><label class="form-label" for="btnFormParent"><span data-i18n="Имя командной панели формы:">Имя командной панели формы:</span></label><input type="text" id="btnFormParent" data-i18n-placeholder="Укажите имя существующей панели в вашей форме" placeholder="Укажите имя существующей панели в вашей форме" /></div>
                <div class="form-group">
                    <label class="form-label" for="btnFormCmd"><span data-i18n="Имя команды формы:">Имя команды формы:</span></label>
                    <input type="text" id="btnFormCmd" placeholder="Например: КомандаПечатиАкта или КомандаЗаполнить"  data-i18n-placeholder="Например: КомандаПечатиАкта или КомандаЗаполнить"/>
                </div>
                <button class="secondary" type="button" data-action="generateFormBtn"><span data-i18n="Сгенерировать код ПриСозданииНаСервере">Сгенерировать код ПриСозданииНаСервере</span></button>
                <div id="btnFormOutput" class="code-box is-hidden"></div>
                <div class="btn-group is-hidden" id="btnFormActions">
                    <button class="secondary" type="button" data-action="reviewCodeFrom" data-target="btnFormOutput"><span data-i18n="Сравнить изменения">Сравнить изменения</span></button>
                    <button class="secondary" type="button" data-action="openResultFrom" data-target="btnFormOutput"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button class="secondary" type="button" data-action="insertCodeFrom" data-target="btnFormOutput" data-default-label="Вставить в модуль"><span data-i18n="Вставить в модуль">Вставить в модуль</span></button>
                    <button class="secondary" type="button" data-action="copyCodeFrom" data-target="btnFormOutput"><span data-i18n="Копировать">Копировать</span></button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-audit" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section audit-workspace">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Проверка BSL-кода">Проверка BSL-кода</span></div>
                    <span class="badge badge-ok"><span data-i18n="Локальная проверка">Локальная проверка</span></span>
                </div>
                <button type="button" data-action="auditActiveFile"><span data-i18n="Проверить открытый файл модуля">Проверить открытый файл модуля</span></button>
                <button class="secondary ai-task-action" type="button" data-action="explainSnippet" data-selection="true"><span data-i18n="Объяснить выделенный код с ИИ">Объяснить выделенный код с ИИ</span></button>
                <div class="btn-group">
                    <button class="secondary" type="button" data-action="reviewGitDiff"><span data-i18n="Проверить Git diff">Проверить Git diff</span></button>
                    <button class="secondary ai-task-action" type="button" data-action="reviewGitDiffAi"><span data-i18n="AI-ревью (Git diff)">AI-ревью (Git diff)</span></button>
                </div>
                <div id="auditOutputContainer" aria-live="polite"></div>
                <section id="explainResultSection" class="explanation-result is-hidden" aria-label="Объяснение кода" data-i18n-aria-label="Объяснение кода">
                    <div class="explanation-toolbar">
                        <strong data-i18n="Объяснение кода">Объяснение кода</strong>
                        <button id="reviewExplainFix" class="secondary is-hidden" type="button" data-action="reviewExplainFix"><span data-i18n="Сравнить изменения">Сравнить изменения</span></button>
                        <button id="applyExplainFix" class="secondary is-hidden" type="button" data-action="applyExplainFix"><span data-i18n="Применить исправление">Применить исправление</span></button>
                        <button id="openExplanation" class="secondary is-hidden" type="button" data-action="openResultFrom" data-target="explainOutput"><span data-i18n="Читать в редакторе">Читать в редакторе</span></button>
                    </div>
                    <div id="explainOutput" class="code-box explanation-text is-hidden" role="status" tabindex="0"></div>
                </section>
                <details id="auditSnippetDetails" class="audit-details">
                    <summary data-i18n="Вставить фрагмент вручную">Вставить фрагмент вручную</summary>
                <div class="form-group">
                    <label class="form-label" for="auditSnippetInput"><span data-i18n="Или вставьте BSL-фрагмент для экспресс-проверки:">Или вставьте BSL-фрагмент для экспресс-проверки:</span></label>
                    <textarea id="auditSnippetInput" placeholder="Вставьте BSL-фрагмент для проверки..." data-i18n-placeholder="Вставьте BSL-фрагмент для проверки..."></textarea>
                </div>
                <button class="secondary" type="button" data-action="auditSnippet"><span data-i18n="Проверить фрагмент">Проверить фрагмент</span></button>
                <button class="secondary ai-task-action" type="button" data-action="explainSnippet" data-selection="false"><span data-i18n="Объяснить фрагмент с ИИ">Объяснить фрагмент с ИИ</span></button>
                </details>
                <details class="audit-details">
                    <summary data-i18n="Правила и ограничения проверки">Правила и ограничения проверки</summary>
                    <div class="card-desc"><span data-i18n="Локальные проверки запросов в циклах, блокировок и модальных вызовов. Замечания — подсказки для ревью, без гарантии полного соответствия ИТС.">Локальные проверки запросов в циклах, блокировок и модальных вызовов. Замечания — подсказки для ревью, без гарантии полного соответствия ИТС.</span></div>
                    <button class="secondary" type="button" data-action="openAuditSettings"><span data-i18n="Настроить правила проверки">Настроить правила проверки</span></button>
                </details>
            </section>
        </div>
    </div>

    <div id="tab-bdd" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Черновик сценария Vanessa">Черновик сценария Vanessa</span></div>
                    <span class="badge badge-ok">BDD Gherkin</span>
                </div>
                <div class="card-desc"><span data-i18n="Сохраните полное требование в каркасе .feature или запросите AI-черновик. Проверьте шаги по библиотеке Vanessa и заполните реальные тестовые данные.">Сохраните полное требование в каркасе .feature или запросите AI-черновик. Проверьте шаги по библиотеке Vanessa и заполните реальные тестовые данные.</span></div>
                <div class="form-group">
                    <label class="form-label" for="bddEntity"><span data-i18n="Имя проверяемого документа:">Имя проверяемого документа:</span></label>
                    <input type="text" id="bddEntity" placeholder="Например: Реализация товаров и услуг или Заказ клиента"  data-i18n-placeholder="Например: Реализация товаров и услуг или Заказ клиента"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="bddTabular"><span data-i18n="Табличная часть документа:">Табличная часть документа:</span></label>
                    <input type="text" id="bddTabular" placeholder="Например: Товары или Материалы"  data-i18n-placeholder="Например: Товары или Материалы"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="bddRegister"><span data-i18n="Контролируемый регистр накопления:">Контролируемый регистр накопления:</span></label>
                    <input type="text" id="bddRegister" placeholder="Например: ТоварыНаСкладах или Взаиморасчеты"  data-i18n-placeholder="Например: ТоварыНаСкладах или Взаиморасчеты"/>
                </div>
                <div class="form-group">
                    <label class="form-label" for="bddPrompt"><span data-i18n="Условие теста или поведение системы:">Условие теста или поведение системы:</span></label>
                    <textarea id="bddPrompt" class="textarea-compact" placeholder="Например: Проверить отказ проведения при превышении остатка товара на складе Основной..." data-i18n-placeholder="Например: Проверить отказ проведения при превышении остатка товара на складе Основной..."></textarea>
                </div>
                <div class="form-group"><label class="form-label" for="bddSteps"><span data-i18n="Шаги из вашей библиотеки Vanessa (необязательно):">Шаги из вашей библиотеки Vanessa (необязательно):</span></label><textarea id="bddSteps" data-i18n-placeholder="Вставьте реальные шаги Дано / Когда / Тогда и таблицы данных." placeholder="Вставьте реальные шаги Дано / Когда / Тогда и таблицы данных."></textarea></div>
                <p id="bddStatus" role="status" class="card-desc"></p>
                <div class="form-group"><label class="form-label" for="bddMode"><span data-i18n="Способ подготовки:">Способ подготовки:</span></label><select id="bddMode"><option value="local" data-i18n="Локальный каркас с требованиями">Локальный каркас с требованиями</option><option value="ai" data-i18n="AI-черновик по полному требованию">AI-черновик по полному требованию</option></select></div>
                <div class="btn-group">
                    <button class="ai-task-action" type="button" data-action="generateBdd" data-open-editor="false"><span data-i18n="Подготовить .feature">Подготовить .feature</span></button>
                </div>
                <div id="bddOutput" class="code-box is-hidden"></div>
                <div class="btn-group is-hidden" id="bddActions">
                    <button class="secondary" type="button" data-action="openResultFrom" data-target="bddOutput"><span data-i18n="Открыть отдельно">Открыть отдельно</span></button>
                    <button class="secondary" type="button" data-action="copyCodeFrom" data-target="bddOutput"><span data-i18n="Копировать .feature">Копировать .feature</span></button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-techlog" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Диагностика Технологического Журнала">Диагностика Технологического Журнала</span></div>
                    <span class="badge badge-warn"><span data-i18n="Высокая нагрузка">Высокая нагрузка</span></span>
                </div>
                <div class="card-desc"><span data-i18n="Локальная сводка распознанных событий: блокировки, исключения и SQL дольше 1 секунды. Рекомендации требуют проверки по контексту инцидента.">Локальная сводка распознанных событий: блокировки, исключения и SQL дольше 1 секунды. Рекомендации требуют проверки по контексту инцидента.</span></div>
                <div class="form-group">
                    <label class="form-label" for="techlogInput"><span data-i18n="Фрагмент лога технологического журнала:">Фрагмент лога технологического журнала:</span></label>
                    <textarea id="techlogInput" class="textarea-code-sm" placeholder="Вставьте строку или фрагмент лога ТЖ..." data-i18n-placeholder="Вставьте строку или фрагмент лога ТЖ..."></textarea>
                </div>
                <button type="button" data-action="analyzeTechLog"><span data-i18n="Диагностировать инциденты">Диагностировать инциденты</span></button>
                <div class="btn-group">
                    <button class="secondary" type="button" data-action="analyzeTechLogFile"><span data-i18n="Открыть лог / папку ТЖ">Открыть лог / папку ТЖ</span></button>
                    <button class="secondary" type="button" data-action="generateLogCfg"><span data-i18n="Шаблон logcfg.xml">Шаблон logcfg.xml</span></button>
                </div>
                <div id="techlogStatus" class="status-note"></div>
                <div id="techlogOutput" class="code-box code-box-prose is-hidden"></div>
            </section>
        </div>
    </div>

    <div id="tab-metadata" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Метаданные конфигурации">Метаданные конфигурации</span></div>
                </div>
                <div class="meta-inline-status">
                    <span id="metadataStatusDot" class="status-dot ${metadataStatus}"></span>
                    <span id="metadataHeaderLabel">${metadataLabel}</span>
                </div>
                <div class="card-desc"><span data-i18n="Читает XML/EDT или metadata.json из текущего проекта. Повторное сканирование обновляет контекст. При отсутствии схемы генератор запросит уточнения.">Читает XML/EDT или metadata.json из текущего проекта. Повторное сканирование обновляет контекст. При отсутствии схемы генератор запросит уточнения.</span></div>
                <button type="button" data-action="scanMetadata"><span data-i18n="Сканировать">Сканировать</span></button>
                <div id="metadataSummaryBox" class="code-box metadata-summary-box empty-state-box"><span data-i18n="Нажмите «Сканировать», чтобы прочитать структуру проекта или выгрузки.">Нажмите «Сканировать», чтобы прочитать структуру проекта или выгрузки.</span></div>
                <div class="tool-link-list">
                    <button class="tool-row-link" type="button" data-action="openWorkspaceFile" data-file="metadata.json">
                        <span data-i18n="Открыть metadata.json">Открыть metadata.json</span>
                        <svg aria-hidden="true"><use href="#i-chev"/></svg>
                    </button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-sidecar" class="tab-panel">
        <div class="tool-stack">
            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Статус локального помощника">Статус локального помощника</span></div>
                    <button class="sm secondary" type="button" data-action="checkSidecar"><span data-i18n="Проверить">Проверить</span></button>
                </div>
                <div id="sidecarStatusIndicator" class="sidecar-status-row">
                    <span class="badge badge-warn"><span data-i18n="Опрос статуса...">Опрос статуса...</span></span>
                </div>
                <div class="btn-group">
                    <button id="btnStartSidecar" class="sm" type="button" data-action="startSidecar"><span data-i18n="Запустить">Запустить</span></button>
                    <button id="btnStopSidecar" class="sm secondary" type="button" data-action="stopSidecar"><span data-i18n="Остановить">Остановить</span></button>
                    <button id="btnCopySidecarToken" class="sm secondary" type="button" data-action="copySidecarToken"><span data-i18n="Токен">Токен</span></button>
                </div>
                <div class="form-hint"><span data-i18n="Sidecar слушает">Sidecar слушает</span> <code>http://127.0.0.1:18833</code> <span data-i18n="для работы внутри Конфигуратора 1С и TurboConf.">для работы внутри Конфигуратора 1С и TurboConf.</span></div>
            </section>

            <section class="tool-section">
                <div class="card-header">
                    <div class="card-title"><span data-i18n="Интеграция с Конфигуратором 1С">Интеграция с Конфигуратором 1С</span></div>
                    <span class="badge badge-context">EPF / TurboConf</span>
                </div>
                <div class="card-desc"><span data-i18n="Экспериментальная интеграция. Исходники .epf нужно собрать в Конфигураторе; TurboConf требует ручной установки. Откройте инструкции перед подключением.">Экспериментальная интеграция. Исходники .epf нужно собрать в Конфигураторе; TurboConf требует ручной установки. Откройте инструкции перед подключением.</span></div>
                <div class="tool-link-list">
                    <button class="tool-row-link" type="button" data-action="openWorkspaceFile" data-file="README.md">
                        <span data-i18n="Подключение MCP и Sidecar">Подключение MCP и Sidecar</span>
                        <svg aria-hidden="true"><use href="#i-chev"/></svg>
                    </button>
                    <button class="tool-row-link" type="button" data-action="openWorkspaceFile" data-file="epf/README.md">
                        <span data-i18n="Сборка обработки из исходников">Сборка обработки из исходников</span>
                        <svg aria-hidden="true"><use href="#i-chev"/></svg>
                    </button>
                    <button class="tool-row-link" type="button" data-action="openWorkspaceFile" data-file="turboconf/README.md">
                        <span data-i18n="TurboConf скрипт">TurboConf скрипт</span>
                        <svg aria-hidden="true"><use href="#i-chev"/></svg>
                    </button>
                </div>
            </section>
        </div>
    </div>

    <div id="tab-settings" class="tab-panel">
        <div class="settings-stack">
            <section class="settings-section">
                <div class="settings-section-head">
                    <h2 id="settingsGatewayTitle" class="settings-section-title"><span data-i18n="${gatewaySectionTitle}">${gatewaySectionTitle}</span></h2>
                    <span id="gatewayStatusBadge" class="badge ${gatewayStatusBadge}">${gatewayStatusLabel}</span>
                </div>
                <div class="settings-pref-row">
                    <label class="settings-pref-label" for="providerPresetSelect"><span data-i18n="Провайдер ИИ:">Провайдер ИИ:</span></label>
                    <select id="providerPresetSelect" class="settings-pref-select" data-change="changeProviderPreset">${providerOptionsMarkup}</select>
                </div>
                <div id="providerEndpointBox" class="settings-provider-box${isCustomEndpoint ? '' : ' is-hidden'}">
                    <label class="settings-provider-label" for="providerBaseUrlInput"><span data-i18n="URL шлюза OpenAI API:">URL шлюза OpenAI API:</span></label>
                    <div class="settings-key-shell">
                        <input type="url" id="providerBaseUrlInput" class="settings-text-input" value="${escapeHtml(byomBaseUrl)}" placeholder="https://api.openai.com/v1" autocomplete="off" spellcheck="false"/>
                        <button class="settings-save-btn" type="button" data-action="saveProviderConfig"><span data-i18n="Применить">Применить</span></button>
                    </div>
                    <div id="providerAuthNote" class="form-hint"><span data-i18n="Вход в один клик доступен только через normahub.cc. Для других провайдеров используйте API-ключ.">Вход в один клик доступен только через normahub.cc. Для других провайдеров используйте API-ключ.</span></div>
                </div>
                <div class="settings-gateway-summary">
                    <div id="gatewayBalanceDisplay" class="settings-balance${isGatewayActive ? ' is-active' : ''}">${balanceDisplay || 'Проверяем подключение…'}</div>
                    <div id="gatewayEndpointMeta" class="settings-endpoint-meta${isCustomEndpoint ? '' : ' is-hidden'}">${isCustomEndpoint ? `${escapeHtml('Шлюз:')} ${escapeHtml(byomBaseUrl)}${isLoopbackEndpoint ? ' (loopback)' : ''}` : ''}</div>
                    <div class="settings-key-meta"><span data-i18n="Текущий ключ:">Текущий ключ:</span> <span id="maskedApiKey" class="settings-key-value ${hasInitialKey ? 'is-mono' : 'is-muted'}">${maskedKey}</span></div>
                </div>
                <label class="sr-only" for="apiKeyInput"><span data-i18n="API-ключ Norma">API-ключ Norma</span></label>
                <div class="settings-key-shell">
                    <div class="settings-key-field">
                        <input type="password" id="apiKeyInput" ${keyInputPlaceholderAttr}/>
                        <button id="settingsKeyEyeBtn" class="settings-eye-btn" type="button" data-action="toggleSettingsKeyVisibility" aria-label="Показать API-ключ" title="Показать API-ключ" data-i18n-aria-label="Показать API-ключ" data-i18n-title="Показать API-ключ">
                            <svg class="eye-open" aria-hidden="true"><use href="#i-eye"/></svg>
                            <svg class="eye-closed is-hidden" aria-hidden="true"><use href="#i-eye-off"/></svg>
                        </button>
                    </div>
                    <button class="settings-save-btn" type="button" data-action="saveKey"><span data-i18n="Сохранить ключ">Сохранить ключ</span></button>
                </div>
                <div id="settingsKeyMismatchBox" class="settings-key-mismatch is-hidden" role="alert">
                    <div id="settingsKeyMismatchText" class="settings-key-mismatch-text"></div>
                    <div id="settingsKeyMismatchActions" class="settings-key-mismatch-actions"></div>
                </div>
                <div class="settings-inline-actions">
                    <button id="btnOpenBilling" class="settings-text-action${isCustomEndpoint ? ' is-hidden' : ''}" type="button" data-action="openBilling"><span data-i18n="Баланс">Баланс</span></button>
                    <button class="settings-text-action" type="button" data-action="openAuthSplash"><span data-i18n="Авторизоваться через Norma">Авторизоваться через Norma</span></button>
                    <button id="btnDeleteKey" class="settings-text-action settings-text-action-danger${hasInitialKey ? '' : ' is-hidden'}" type="button" data-action="requestDeleteKey"><span data-i18n="Удалить ключ">Удалить ключ</span></button>
                </div>
            </section>

            <section class="settings-section">
                <div class="settings-section-head">
                    <h2 class="settings-section-title"><span data-i18n="Модели ИИ">Модели ИИ</span></h2>
                </div>
                <div id="normahubModelsBox" class="settings-pref-list settings-normahub-models${isCustomEndpoint ? ' is-hidden' : ''}">
                    <div class="settings-pref-row">
                        <label class="settings-pref-label" for="modelSelector"><span data-i18n="Генерация и объяснения:">Генерация и объяснения:</span></label>
                        <div class="settings-select-with-info model-info-wrap">
                            <select id="modelSelector" class="settings-pref-select" data-change="changeModel">
                                ${normaModelOptionsMarkup}
                            </select>
                            ${renderModelInfoControl('modelInfoBtn', 'modelInfoTip', 'modelInfoCurrent')}
                        </div>
                    </div>
                    <div class="settings-pref-row">
                        <label class="settings-pref-label" for="autocompleteModelSelector"><span data-i18n="Автодополнение кода:">Автодополнение кода:</span></label>
                        <div class="settings-select-with-info model-info-wrap">
                            <select id="autocompleteModelSelector" class="settings-pref-select" data-change="changeAutocompleteModel"></select>
                            ${renderModelInfoControl('autocompleteModelInfoBtn', 'autocompleteModelInfoTip', 'autocompleteModelInfoCurrent')}
                        </div>
                    </div>
                </div>
                <div id="customModelsBox" class="settings-pref-list settings-custom-models${isCustomEndpoint ? '' : ' is-hidden'}">
                    <div class="settings-pref-row">
                        <label class="settings-pref-label" for="customReasoningInput"><span data-i18n="Генерация и объяснения:">Генерация и объяснения:</span></label>
                        <input type="text" id="customReasoningInput" class="settings-text-input" list="providerModelsList" value="${escapeHtml(customReasoning)}" placeholder="${escapeHtml(activeProvider.defaultReasoningModel || 'gpt-4.1')}" autocomplete="off" spellcheck="false"/>
                    </div>
                    <div class="settings-pref-row">
                        <label class="settings-pref-label" for="customAutocompleteInput"><span data-i18n="Автодополнение кода:">Автодополнение кода:</span></label>
                        <input type="text" id="customAutocompleteInput" class="settings-text-input" list="providerModelsList" value="${escapeHtml(customAuto)}" placeholder="${escapeHtml(activeProvider.defaultAutocompleteModel || 'gpt-4.1-mini')}" autocomplete="off" spellcheck="false"/>
                    </div>
                    <div class="settings-models-apply">
                        <button class="settings-save-btn settings-models-save-btn" type="button" data-action="saveProviderModels"><span data-i18n="Применить">Применить</span></button>
                    </div>
                    <datalist id="providerModelsList"></datalist>
                </div>
                <div class="settings-pref-row settings-timeout-row">
                    <label class="settings-pref-label" for="taskTimeoutSelector"><span data-i18n="Таймаут задач:">Таймаут задач:</span></label>
                    <select id="taskTimeoutSelector" class="settings-pref-select" data-change="changeTaskTimeout">
                        <option value="0" data-i18n="Авто (по модели)"${initialTaskTimeoutMs === 0 ? ' selected' : ''}>Авто (по модели)</option>
                        <option value="60000" data-i18n="60 с"${initialTaskTimeoutMs === 60000 ? ' selected' : ''}>60 с</option>
                        <option value="120000" data-i18n="120 с"${initialTaskTimeoutMs === 120000 ? ' selected' : ''}>120 с</option>
                        <option value="180000" data-i18n="180 с"${initialTaskTimeoutMs === 180000 ? ' selected' : ''}>180 с</option>
                        <option value="300000" data-i18n="300 с"${initialTaskTimeoutMs === 300000 ? ' selected' : ''}>300 с</option>
                    </select>
                </div>
                <div id="byomModelHint" class="settings-byom-hint${activeCustomModel ? '' : ' is-hidden'}">${activeCustomModel ? escapeHtml(`Активная BYOM-модель: ${activeCustomModel}`) : ''}</div>
                <button class="settings-more-link" type="button" data-action="openExtensionSettings">
                    <span data-i18n="Все настройки автодополнения">Все настройки автодополнения</span>
                    <svg aria-hidden="true"><use href="#i-chev"/></svg>
                </button>
            </section>

            <details id="settingsAdvancedDetails" class="settings-details">
                <summary><span data-i18n="Расширенные и интеграции">Расширенные и интеграции</span></summary>
                <div class="settings-details-body">
                    <div class="settings-pref-list">
                        <button class="settings-more-link settings-row-link" type="button" data-action="manageRunnerProfile">
                            <span data-i18n="Профиль проверки 1С">Профиль проверки 1С</span>
                            <svg aria-hidden="true"><use href="#i-chev"/></svg>
                        </button>
                        <button class="settings-more-link settings-row-link" type="button" data-action="selectSubTool" data-tool="sidecar" data-return-to="settings">
                            <span data-i18n="Интеграции: MCP, Sidecar и Конфигуратор">Интеграции: MCP, Sidecar и Конфигуратор</span>
                            <svg aria-hidden="true"><use href="#i-chev"/></svg>
                        </button>
                        <button class="settings-more-link settings-row-link" type="button" data-action="openGatewaySettings">
                            <span data-i18n="Адрес шлюза (BYOM)">Адрес шлюза (BYOM)</span>
                            <svg aria-hidden="true"><use href="#i-chev"/></svg>
                        </button>
                        <button class="settings-more-link settings-row-link" type="button" data-action="openCustomModelSettings">
                            <span data-i18n="Кастомная BYOM-модель">Кастомная BYOM-модель</span>
                            <svg aria-hidden="true"><use href="#i-chev"/></svg>
                        </button>
                    </div>
                    <p class="form-hint"><span data-i18n="Если NORMAHUB_API_KEY задан в окружении IDE, он используется после удаления сохранённого ключа.">Если NORMAHUB_API_KEY задан в окружении IDE, он используется после удаления сохранённого ключа.</span></p>
                </div>
            </details>

            <details id="settingsLegalDetails" class="settings-details">
                <summary><span data-i18n="Данные, тарифы и поддержка">Данные, тарифы и поддержка</span></summary>
                <div class="settings-details-body">
                    <p class="form-hint"><span data-i18n="AI отправляет задачу, фрагмент BSL и ограниченный контекст проекта в Norma и его AI-провайдерам. Используйте только разрешённый код. Облачные запросы оплачиваются отдельно; отмена не гарантирует отмену списания.">AI отправляет задачу, фрагмент BSL и ограниченный контекст проекта в Norma и его AI-провайдерам. Используйте только разрешённый код. Облачные запросы оплачиваются отдельно; отмена не гарантирует отмену списания.</span></p>
                    <p class="form-hint"><span data-i18n="Начните без ключа: откройте BSL и выберите локальный аудит или библиотеку БСП. После подключения ключа automatic inline включён согласно настройке; его можно отключить отдельно.">Начните без ключа: откройте BSL и выберите локальный аудит или библиотеку БСП. После подключения ключа automatic inline включён согласно настройке; его можно отключить отдельно.</span></p>
                    <p class="form-hint"><span data-i18n="Длинная AI-задача делает не более двух попыток. Повтор после таймаута или обрыва можно отключить в настройках; обе попытки могут тарифицироваться. Inline автоматически не повторяется.">Длинная AI-задача делает не более двух попыток. Повтор после таймаута или обрыва можно отключить в настройках; обе попытки могут тарифицироваться. Inline автоматически не повторяется.</span></p>
                    <div class="settings-links-row">
                        <button class="ghost-link" type="button" data-action="openProductLink" data-link="privacy"><span data-i18n="Политика данных">Политика данных</span></button>
                        <button class="ghost-link" type="button" data-action="openProductLink" data-link="terms"><span data-i18n="Условия сервиса">Условия сервиса</span></button>
                        <button class="ghost-link" type="button" data-action="openProductLink" data-link="pricing"><span data-i18n="Модели и цены">Модели и цены</span></button>
                        <button class="ghost-link" type="button" data-action="openProductLink" data-link="support"><span data-i18n="Сообщить об ошибке">Сообщить об ошибке</span></button>
                    </div>
                </div>
            </details>
        </div>
    </div>

    <div id="toast" class="toast" role="status" aria-live="polite"></div>`);

        const mainScript = compactInlineScript(`
        const NL = String.fromCharCode(10);
        const vscode = acquireVsCodeApi();
        const $ = id => document.getElementById(id);
        const pm = m => vscode.postMessage(m);
        const hid = (e, v) => (typeof e === 'string' ? $(e) : e)?.classList.toggle('is-hidden', Boolean(v));
        const qa = s => document.querySelectorAll(s);
        ${languageScript(this._language, bodyMarkup)}
        ${authSplashScript(hasInitialAccess)}
        ${dxCockpitScript()}
        const providerDefaults = ${JSON.stringify(Object.fromEntries(AI_PROVIDER_PRESETS.map(p => [p.id, [p.baseUrl, p.defaultReasoningModel, p.defaultAutocompleteModel, p.keyPlaceholder, p.id === 'normahub' ? [] : p.suggestedModels, p.shortLabel]]))).replace(/</g, '\\u003c')};
        const normaModelLabels = ${JSON.stringify(MODEL_DISPLAY_LABELS).replace(/</g, '\\u003c')};
        const uiLangRows = ${uiLangRowsJson};
        let activeIsCustomEndpoint = ${isCustomEndpoint ? 'true' : 'false'};
        let autoResolvedModels = {
            reasoning: '${escapeHtml(initialAutoTask.displayName)}',
            autocomplete: '${escapeHtml(initialAutoInline.displayName)}'
        };
        let cockpitBusyStartedAt = 0;
        let cockpitElapsedTimer = null;
        let cockpitPhaseSpec = { key: 'Подключение к шлюзу…', params: null };
        let cockpitStreamingActive = false;
        let pendingFastRetry = null;

        function getModelDisplayLabelClient(modelId) {
            const key = String(modelId || '').trim();
            return normaModelLabels[key] || key;
        }
        function updateAutoModelHints() {
            const taskLabel = autoResolvedModels.reasoning || '';
            const inlineLabel = autoResolvedModels.autocomplete || '';
            if ($('cockpitModelInfoCurrent') && taskLabel) setLocalizedText('cockpitModelInfoCurrent', 'Сейчас выбрана: {model}', { model: taskLabel });
            if ($('modelInfoCurrent') && taskLabel) setLocalizedText('modelInfoCurrent', 'Сейчас выбрана: {model}', { model: taskLabel });
            if ($('autocompleteModelInfoCurrent') && inlineLabel) setLocalizedText('autocompleteModelInfoCurrent', 'Сейчас выбрана: {model}', { model: inlineLabel });
        }
        function closeAllModelInfos(dismiss, exceptWrap) {
            document.querySelectorAll('.model-info-wrap').forEach(wrap => {
                if (exceptWrap && wrap === exceptWrap) return;
                wrap.classList.remove('is-open');
                if (dismiss) wrap.classList.add('is-dismissed');
                const btn = wrap.querySelector('.model-info-btn');
                if (btn) btn.setAttribute('aria-expanded', 'false');
            });
        }
        function toggleModelInfo(btn) {
            const wrap = btn?.closest?.('.model-info-wrap');
            if (!wrap) return;
            const willOpen = !wrap.classList.contains('is-open');
            closeAllModelInfos(false, wrap);
            wrap.classList.remove('is-dismissed');
            wrap.classList.toggle('is-open', willOpen);
            btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            updateAutoModelHints();
        }
        function applyTaskTimeoutUi(rawMs) {
            const sel = $('taskTimeoutSelector');
            if (!sel || rawMs === undefined || rawMs === null) return;
            const val = String(Math.max(0, Number(rawMs) || 0));
            if (![...sel.options].some(o => o.value === val)) {
                const sec = Math.max(15, Math.round(Number(val) / 1000));
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = sec + ' с';
                sel.appendChild(opt);
            }
            sel.value = val;
        }
        function renderLanguageMenus() {
            const sel = $('uiLanguageSelector'), list = $('uiLanguageListbox');
            if (!sel || !list) return;
            const gl = ['1С · СНГ и ЕАЭС', '1Ci · International'];
            const ce = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
            const sg = gl.map(l => { const o = ce('optgroup'); o.label = l; o.setAttribute('data-i18n-label', l); sel.appendChild(o); return o; });
            const lg = gl.map(l => { const g = ce('div', 'lang-menu-group'), h = ce('div', 'lang-menu-group-label'); h.dataset.i18n = l; h.textContent = l; g.appendChild(h); list.appendChild(g); return g; });
            for (const [c, sc, nat, reg, gi, tok] of uiLangRows) {
                const o = ce('option');
                o.value = c; o.textContent = sc + ' · ' + nat + ' — ' + reg;
                sg[gi].appendChild(o);
                const act = c === uiLanguage, it = ce('div', 'lang-menu-option' + (act ? ' is-active' : ''));
                it.setAttribute('role', 'option'); it.tabIndex = -1;
                it.dataset.lang = c; it.dataset.search = tok + ' ' + sc + ' ' + nat + ' ' + reg;
                it.setAttribute('aria-selected', act ? 'true' : 'false'); it.setAttribute('data-i18n-preserve', '');
                it.innerHTML = '<span class="lang-opt-badge">' + sc + '</span><span class="lang-opt-copy"><span class="lang-opt-name">' + nat + '</span><span class="lang-opt-region">' + reg + '</span></span><svg class="lang-opt-check" aria-hidden="true"><use href="#i-chk"/></svg>';
                lg[gi].appendChild(it);
            }
            sel.value = uiLanguage;
        }
        const bspRaw = ${bspModulesJson};
        const bspStaticModules = bspRaw.r.map(([mi, method, ci, sigTail, description, exPacked, descriptionEnglish]) => {
            const module = bspRaw.m[mi];
            const signature = sigTail.startsWith('(') ? method + sigTail : sigTail;
            const example = exPacked.replace('~(', module + '.' + method + '(');
            return { module, method, context: bspRaw.c[ci], signature, description, example, descriptionEnglish, source: 'bsp_catalog' };
        });
        let bspProjectModules = [];
        let bspModules = [...bspStaticModules];
        const workspaceTools = ${workspaceToolsJson};
        let activeBspSubsystem = '';

        // Theme management
        function initTheme() {
            let saved = 'espresso';
            try {
                saved = localStorage.getItem('normahub_1c_theme') || 'espresso';
            } catch (_) {}
            applyTheme(saved);
        }

        function toggleTheme() {
            const current = document.body.classList.contains('theme-warm-sand') ? 'warm-sand' : 'espresso';
            const next = current === 'warm-sand' ? 'espresso' : 'warm-sand';
            applyTheme(next);
            try {
                localStorage.setItem('normahub_1c_theme', next);
            } catch (_) {}
        }

        function setElementVisible(target, visible, displayMode) {
            const el = typeof target === 'string' ? $(target) : target;
            if (!el) return;
            el.classList.toggle('is-hidden', !visible);
            if (visible) {
                el.style.display = displayMode || '';
            } else {
                el.style.display = 'none';
            }
        }

        function applyTheme(theme) {
            document.body.classList.add('theme-switching');
            document.body.classList.remove('theme-warm-sand', 'theme-espresso');
            const label = $('themeLabel');

            if (theme === 'warm-sand') {
                document.body.classList.add('theme-warm-sand');
                if (label) { label.innerText = typeof t === 'function' ? t('Тёмная') : 'Тёмная'; }
            } else {
                document.body.classList.add('theme-espresso');
                if (label) { label.innerText = typeof t === 'function' ? t('Светлая') : 'Светлая'; }
            }
            $('themeBtn').setAttribute('aria-label', t(theme === 'warm-sand' ? 'Включить тёмную тему' : 'Включить светлую тему'));
            void document.body.offsetHeight;
            document.body.classList.remove('theme-switching');
        }

        let deleteKeyArmed = false;
        let deleteKeyArmTimer = null;

        function resetDeleteKeyArm() {
            deleteKeyArmed = false;
            if (deleteKeyArmTimer) { clearTimeout(deleteKeyArmTimer); deleteKeyArmTimer = null; }
            const btn = $('btnDeleteKey');
            if (btn) {
                btn.classList.remove('is-armed');
                setLocalizedText(btn, 'Удалить ключ');
            }
        }

        function requestDeleteKey() {
            const btn = $('btnDeleteKey');
            if (!btn || btn.classList.contains('is-hidden')) return;
            if (!deleteKeyArmed) {
                deleteKeyArmed = true;
                btn.classList.add('is-armed');
                setLocalizedText(btn, 'Подтвердить удаление?');
                if (deleteKeyArmTimer) clearTimeout(deleteKeyArmTimer);
                deleteKeyArmTimer = setTimeout(resetDeleteKeyArm, 4000);
                return;
            }
            resetDeleteKeyArm();
            pm({ type: 'deleteKey' });
        }

        function applySidebarStatus(message) {
            const gatewayBadge = $('gatewayStatusBadge');
            const gatewayBalance = $('gatewayBalanceDisplay');
            const metadataDot = $('metadataStatusDot');
            const metadataLabel = $('metadataHeaderLabel');
            const maskedKey = $('maskedApiKey');
            const deleteBtn = $('btnDeleteKey');
            const gatewayTitle = $('settingsGatewayTitle');
            const endpointMeta = $('gatewayEndpointMeta');
            const byomHint = $('byomModelHint');

            if (gatewayBadge) {
                gatewayBadge.className = 'badge ' + (message.gatewayStatusBadge || 'badge-warn');
                setLocalizedText(gatewayBadge, message.gatewayStatusLabel || 'Статус неизвестен');
            }
            if (gatewayBalance) {
                setLocalizedText(gatewayBalance, message.balanceDisplay || 'Статус неизвестен');
                gatewayBalance.classList.toggle('is-active', Boolean(message.gatewayActive));
            }
            if (metadataDot) metadataDot.className = 'status-dot ' + (message.metadataAvailable ? 'online' : 'idle');
            if (metadataLabel) setLocalizedText(metadataLabel, message.metadataLabel || 'Метаданные не загружены');
            if (maskedKey && message.maskedKey) {
                const isUnset = message.maskedKey === 'Не задан';
                maskedKey.innerText = isUnset ? t('Не задан') : message.maskedKey;
                maskedKey.classList.toggle('is-muted', isUnset);
                maskedKey.classList.toggle('is-mono', !isUnset);
            }
            const hasKey = typeof message.hasKey === 'boolean'
                ? message.hasKey
                : Boolean(message.maskedKey && message.maskedKey !== 'Не задан');
            if (deleteBtn) {
                deleteBtn.classList.toggle('is-hidden', !hasKey);
                if (!hasKey) resetDeleteKeyArm();
            }
            if (typeof message.isCustomEndpoint === 'boolean') {
                const cu = message.isCustomEndpoint;
                const pid = message.providerId || (cu ? inferProviderId(message.baseUrl) : 'normahub');
                const def = providerDefaults[pid] || providerDefaults.custom || [];
                const presetSel = $('providerPresetSelect');
                if (presetSel) presetSel.value = pid;
                hid('providerEndpointBox', !cu && pid === 'normahub');
                hid('btnOpenBilling', cu);
                hid('normahubModelsBox', cu);
                hid('customModelsBox', !cu);
                const baseUrlEl = $('providerBaseUrlInput'), keyEl = $('apiKeyInput');
                if (baseUrlEl && message.baseUrl && document.activeElement !== baseUrlEl) baseUrlEl.value = message.baseUrl;
                if (keyEl) {
                    if (cu) { delete keyEl.dataset.i18nPlaceholder; keyEl.placeholder = message.providerKeyPlaceholder || def[3] || 'sk-...'; }
                    else { keyEl.dataset.i18nPlaceholder = 'Вставьте ключ вида nr_hub_...'; keyEl.placeholder = t('Вставьте ключ вида nr_hub_...'); }
                }
                const parts = typeof message.customModel === 'string' && message.customModel.includes(' / inline: ') ? message.customModel.split(' / inline: ') : null;
                const rVal = message.customReasoningModel || (parts ? parts[0] : (message.customModel || def[1] || ''));
                const aVal = message.customAutocompleteModel || (parts ? parts[1] : (message.customModel || def[2] || ''));
                const rIn = $('customReasoningInput'), aIn = $('customAutocompleteInput');
                if (rIn && document.activeElement !== rIn) { rIn.value = rVal; rIn.placeholder = def[1] || 'gpt-4.1'; }
                if (aIn && document.activeElement !== aIn) { aIn.value = aVal; aIn.placeholder = def[2] || 'gpt-4.1-mini'; }
                const suggested = Array.isArray(message.suggestedModels) && message.suggestedModels.length ? message.suggestedModels : (Array.isArray(def[4]) ? def[4] : []);
                const dl = $('providerModelsList');
                if (dl) {
                    dl.innerHTML = '';
                    for (const id of suggested) { const opt = document.createElement('option'); opt.value = id; dl.appendChild(opt); }
                }
                syncCockpitModelsUi(cu, rVal, suggested);
                if (gatewayTitle) setLocalizedText(gatewayTitle, cu ? 'Шлюз ИИ (BYOM)' : 'Шлюз Norma');
                if (endpointMeta) {
                    hid(endpointMeta, !cu || !message.baseUrl);
                    if (cu && message.baseUrl) setLocalizedText(endpointMeta, 'Шлюз: {url}', { url: message.baseUrl + ((message.isLoopback || message.isLoopbackEndpoint) ? ' (loopback)' : '') });
                }
                if (byomHint) {
                    const showHint = Boolean(cu && message.customModel);
                    hid(byomHint, !showHint);
                    if (showHint) setLocalizedText(byomHint, 'Активная BYOM-модель: {model}', { model: message.customModel });
                }
            }
            if (typeof message.taskTimeoutMs === 'number') applyTaskTimeoutUi(message.taskTimeoutMs);
            if (message.autoResolvedReasoningModel || message.autoResolvedReasoningLabel) {
                autoResolvedModels.reasoning = message.autoResolvedReasoningLabel || getModelDisplayLabelClient(message.autoResolvedReasoningModel);
            }
            if (message.autoResolvedAutocompleteModel || message.autoResolvedAutocompleteLabel) {
                autoResolvedModels.autocomplete = message.autoResolvedAutocompleteLabel || getModelDisplayLabelClient(message.autoResolvedAutocompleteModel);
            }
            updateAutoModelHints();
            if (typeof showSettingsKeyMismatch === 'function') showSettingsKeyMismatch(null);
            if (typeof handleAuthSplashSidebarStatus === 'function') handleAuthSplashSidebarStatus(message);
            if (Array.isArray(message.projectBspMethods)) updateProjectBspMethods(message.projectBspMethods);
        }

        function handleToolSearchInput() {
            const input = $('toolSearch');
            const clearBtn = $('toolSearchClear');
            if (clearBtn) clearBtn.hidden = !(input && input.value.length > 0);
            renderToolCatalog();
        }

        function clearToolSearch() {
            const input = $('toolSearch');
            const clearBtn = $('toolSearchClear');
            if (input) {
                input.value = '';
                try { input.focus({ preventScroll: true }); } catch (_) {}
            }
            if (clearBtn) clearBtn.hidden = true;
            renderToolCatalog();
        }

        function toggleSettingsKeyVisibility() {
            const input = $('apiKeyInput');
            const btn = $('settingsKeyEyeBtn');
            if (!input || !btn) return;
            const visible = input.type === 'password';
            input.type = visible ? 'text' : 'password';
            const openIcon = btn.querySelector('.eye-open');
            const closedIcon = btn.querySelector('.eye-closed');
            if (openIcon) openIcon.classList.toggle('is-hidden', visible);
            if (closedIcon) closedIcon.classList.toggle('is-hidden', !visible);
            const labelKey = visible ? 'Скрыть API-ключ' : 'Показать API-ключ';
            btn.setAttribute('data-i18n-aria-label', labelKey);
            btn.setAttribute('data-i18n-title', labelKey);
            const translated = typeof t === 'function' ? t(labelKey) : labelKey;
            btn.setAttribute('aria-label', translated);
            btn.setAttribute('title', translated);
        }

        // Data structures for tools by category
        let currentTool = 'ai-overview';
        let toolReturnTarget = 'tools';

        const toolIconsSvg = {
            'queries-gen': '<path d="M8 2.2 9.2 5.4 12.4 6.6 9.2 7.8 8 11 6.8 7.8 3.6 6.6 6.8 5.4Z"/><path d="M12.5 10.5v3M11 12h3"/>',
            'queries-batch': '<ellipse cx="8" cy="4" rx="4.5" ry="1.8"/><path d="M3.5 4v8c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8V4"/><path d="M3.5 8c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8"/>',
            'extensions': '<path d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8A1.5 1.5 0 0 0 13 12.5V10"/><path d="M9 3h4v4M13 3 7.5 8.5"/>',
            'bdd': '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5.5 8 1.8 1.8 3.5-3.8"/>',
            'queries-refactor': '<path d="M4 5h8M4 8h6M4 11h8"/><path d="m11 6.5 2 1.5-2 1.5"/>',
            'audit': '<path d="M8 2 13 4.2v3.6c0 3.2-2.1 5.4-5 6.4-2.9-1-5-3.2-5-6.4V4.2Z"/><path d="m5.8 8 1.5 1.5 3-3"/>',
            'bsp': '<path d="M5.5 3.5C4.2 3.5 4 4.2 4 5.2v1.3c0 .8-.6 1.3-1.3 1.5.7.2 1.3.7 1.3 1.5v1.3c0 1 .2 1.7 1.5 1.7"/><path d="M10.5 3.5c1.3 0 1.5.7 1.5 1.7v1.3c0 .8.6 1.3 1.3 1.5-.7.2-1.3.7-1.3 1.5v1.3c0 1-.2 1.7-1.5 1.7"/>',
            'techlog': '<path d="M2 8h2.5l1.6-4.2 2.4 8.4L10.3 6 11.6 8H14"/>',
            'metadata': '<rect x="2" y="2.5" width="4.5" height="3.5" rx="1"/><rect x="9.5" y="2.5" width="4.5" height="3.5" rx="1"/><rect x="5.8" y="10" width="4.5" height="3.5" rx="1"/><path d="M4.2 6v2h7.6V6M8 8v2"/>'
        };

        function renderToolCatalog() {
            const container = $('toolCatalog');
            if (!container) return;
            const searchEl = $('toolSearch');
            const clearBtn = $('toolSearchClear');
            if (clearBtn) clearBtn.hidden = !(searchEl && searchEl.value.length > 0);
            const query = (searchEl?.value || '').toLowerCase().trim();
            container.innerHTML = '';
            const groups = {};
            workspaceTools.filter(tool => !query || [tool.name,tool.description,tool.group,tool.mode,t(tool.name),t(tool.description),t(tool.group),tFallback(tool.name),tFallback(tool.description),tFallback(tool.group)].join(' ').toLowerCase().includes(query))
                .forEach(tool => (groups[tool.group] ||= []).push(tool));
            Object.entries(groups).forEach(([group, tools]) => {
                const section = document.createElement('section');
                section.className = 'catalog-group';
                section.innerHTML = '<h2>' + t(group) + '</h2>';
                const grid = document.createElement('div');
                grid.className = 'catalog-grid';
                tools.forEach(tool => {
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = 'catalog-card';
                    card.dataset.action = 'selectSubTool';
                    card.dataset.tool = tool.id;
                    card.dataset.returnTo = 'tools';
                    const modeClass = tool.mode === 'ИИ' ? 'catalog-mode catalog-mode-ai' : 'catalog-mode catalog-mode-hybrid';
                    const modeBadge = tool.mode !== 'Локально' ? '<span class="' + modeClass + '">' + t(tool.mode) + '</span>' : '';
                    const iconPaths = toolIconsSvg[tool.id];
                    const iconSvg = iconPaths
                        ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + iconPaths + '</svg>'
                        : tool.symbol;
                    card.innerHTML = '<span class="catalog-symbol" aria-hidden="true">' + iconSvg + '</span><span class="catalog-card-copy"><strong>' + t(tool.name) + '</strong><small>' + t(tool.description) + '</small></span>' + modeBadge;
                    grid.appendChild(card);
                });
                section.appendChild(grid);
                container.appendChild(section);
            });
            if (!container.children.length) {
                const empty = document.createElement('div');
                empty.className = 'catalog-empty';
                setLocalizedText(empty, 'Задачи не найдены. Измените запрос.');
                container.appendChild(empty);
            }
        }

        function selectCategory(cat, targetTool) {
            selectSubTool(targetTool || (cat === 'ai' ? 'ai-overview' : 'tools'));
        }

        function navigateBackFromTool() {
            selectSubTool(toolReturnTarget || 'tools');
        }

        function selectSubTool(toolId, options = {}) {
            if (toolId === 'queries-gen') toolId = 'ai-overview';
            const panel = $('tab-' + toolId);
            if (!panel) return;
            const previousTool = currentTool;
            const previousPanel = document.activeElement?.closest('.tab-panel');
            if (previousTool !== toolId) {
                hideToast();
                resetDeleteKeyArm();
            }
            if (options.returnTo) {
                toolReturnTarget = options.returnTo;
            } else if (toolId === 'tools' || toolId === 'ai-overview' || previousTool === 'tools') {
                toolReturnTarget = 'tools';
            }
            currentTool = toolId;
            qa('.tab-panel').forEach(p => p.classList.remove('active'));
            panel.classList.add('active');
            const navId = toolId === 'ai-overview'
                ? 'cat-btn-ai'
                : ((toolId === 'settings' || (toolId === 'sidecar' && toolReturnTarget === 'settings')) ? 'cat-btn-settings' : 'cat-btn-tools');
            qa('.seg-btn').forEach(btn => {
                const active = btn.id === navId;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', active ? 'true' : 'false');
                if (active) btn.setAttribute('aria-current', 'page');
                else btn.removeAttribute('aria-current');
            });
            setElementVisible('toolBreadcrumb', !['ai-overview', 'tools', 'settings'].includes(toolId), 'flex');
            const toolInfo = workspaceTools.find(tool => tool.id === toolId);
            const sectionEl = $('sectionLabel');
            const sectionKey = (toolId === 'sidecar' && !toolInfo) ? 'Sidecar и Конфигуратор' : (toolInfo?.name || 'Инструмент');
            if (sectionEl) {
                sectionEl.dataset.i18n = sectionKey;
                sectionEl.innerText = typeof t === 'function' ? t(sectionKey) : sectionKey;
            }
            const backBtn = $('toolBreadcrumbBack');
            if (backBtn) {
                const backKey = toolReturnTarget === 'settings' ? 'Назад к настройкам' : 'Каталог задач';
                backBtn.dataset.i18n = backKey;
                backBtn.textContent = typeof t === 'function' ? t(backKey) : backKey;
            }
            if (toolId === 'tools') {
                if (options.returnTo) panel.dataset.returnTo = options.returnTo;
                renderToolCatalog();
            }
            if (toolId === 'queries-refactor' && currentEditorContext?.hasSelection && currentEditorContext?.selectedText) {
                const refactorInput = $('refactorInput');
                if (refactorInput && !refactorInput.value.trim()) {
                    refactorInput.value = currentEditorContext.selectedText;
                }
            }
            if (toolId === 'bsp') {
                const bspContainer = $('bspListContainer');
                if (bspContainer && bspContainer.children.length === 0) {
                    renderBspList();
                }
            }
            if (toolId === 'sidecar') {
                checkSidecar();
            }
            if (previousPanel && previousPanel !== panel) {
                const heading = panel.querySelector('h1, .card-title, textarea, input');
                if (heading) {
                    if (!heading.matches('input,textarea')) heading.setAttribute('tabindex', '-1');
                    heading.focus({ preventScroll: true });
                }
            }
        }

        // Backwards-compatible adapter for tests and legacy links
        function switchTab(name) {
            selectSubTool(name === 'queries' ? 'queries-refactor' : name);
        }

        // Toast feedback
        let toastTimer = null;
        function hideToast() {
            const toastEl = $('toast');
            if (toastEl) toastEl.classList.remove('show');
            if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
        }
        function showToast(msg) {
            const toastEl = $('toast');
            if (!toastEl) return;
            setLocalizedText(toastEl, msg || '✓ Скопировано в буфер обмена!');
            toastEl.classList.add('show');
            if (toastTimer) { clearTimeout(toastTimer); }
            toastTimer = setTimeout(() => {
                toastEl.classList.remove('show');
                toastTimer = null;
            }, 2800);
        }

        initTheme();
        initAuthSplash();
        selectCategory('ai', 'ai-overview');
        renderToolCatalog();

        // Code Box helpers
        function insertCodeFrom(id) {
            const elem = $(id);
            const code = elem ? elem.innerText : '';
            const previewId = elem?.dataset.previewId;
            if (code && code.trim()) {
                pm({ type: 'insertCode', previewId });
            } else {
                showToast('⚠️ Нет кода для вставки');
            }
        }

        function copyCodeFrom(id) {
            const text = $(id).innerText;
            if (text) {
                pm({ type: 'copyToClipboard', text });
                showToast('✓ Скопировано в буфер!');
            }
        }

        function refactorQuery() {
            const rawQuery = $('refactorInput').value;
            if (!rawQuery.trim()) return;
            setElementVisible('refactorOutput', false);
            setElementVisible('refactorActions', false);
            clearCockpitOutput();
            setLocalizedText('refactorStatus', 'Подготовка пакета запроса...');
            pm({ type: 'refactorQuery', rawQuery });
        }

        function inspectQueryOrSkd() {
            const rawInput = $('refactorInput').value;
            setElementVisible('refactorOutput', false);
            setElementVisible('refactorActions', false);
            clearCockpitOutput();
            setLocalizedText('refactorStatus', 'Проверка запроса / СКД...');
            pm({ type: 'inspectQueryOrSkd', rawInput });
        }

        function generateBatch() {
            clearResult('batchOutput', 'batchActions');
            const entity = $('batchEntity').value.trim();
            const tabular = $('batchTabular').value.trim();
            const register = $('batchRegister').value.trim();
            const dimensions = $('batchDimensions').value.split(',').map(s => s.trim()).filter(Boolean);
            const resource = $('batchResource').value.trim();
            pm({ type: 'generateBatchTemplate', entity, tabular, register, registerType:'Остатки', fields:[...dimensions,resource], sourceMode:$('batchSource').value });
        }

        // BSP Tab
        function updateProjectBspMethods(list) {
            bspProjectModules = Array.isArray(list) ? list : [];
            const projKeys = new Set(bspProjectModules.map(m => (m.module + '.' + m.method).toLowerCase()));
            const staticUpdated = bspStaticModules.map(m => projKeys.has((m.module + '.' + m.method).toLowerCase()) ? { ...m, verifiedInProject: true } : m);
            const staticKeys = new Set(staticUpdated.map(m => (m.module + '.' + m.method).toLowerCase()));
            const projectOnly = bspProjectModules.filter(m => !staticKeys.has((m.module + '.' + m.method).toLowerCase()));
            bspModules = [...projectOnly, ...staticUpdated];
            if (currentTool === 'bsp') renderBspList();
        }

        function escapeWebviewHtml(value) {
            return String(value ?? '').replace(/[&<>"']/g, char => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            }[char]));
        }

        function getBspDesc(m) {
            if (m.source === 'project') {
                return uiLanguage === 'ru' ? m.description : (t('Общий модуль:') + ' ' + m.module);
            }
            if (uiLanguage === 'ru') return m.description;
            const translated = t(m.description);
            return translated !== m.description ? translated : (m.descriptionEnglish || m.description);
        }

        function normalizeBspSearch(value) {
            return String(value || '')
                .replace(/([а-яёa-z])([А-ЯЁA-Z])/g, '$1 $2')
                .replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, '$1 $2')
                .toLowerCase();
        }

        function clearBspSearch() {
            const input = $('bspSearchInput');
            const clearBtn = $('bspSearchClear');
            if (input) {
                input.value = '';
                try { input.focus({ preventScroll: true }); } catch (_) {}
            }
            if (clearBtn) clearBtn.hidden = true;
            renderBspList();
        }

        function renderBspList() {
            const searchEl = $('bspSearchInput');
            const clearBtn = $('bspSearchClear');
            const rawQuery = (searchEl?.value || '').trim();
            if (clearBtn) clearBtn.hidden = rawQuery.length === 0;
            const queryTokens = rawQuery ? normalizeBspSearch(rawQuery).split(/\s+/).filter(Boolean) : [];
            const container = $('bspListContainer');
            container.innerHTML = '';

            const filtered = bspModules.filter(m => {
                if (activeBspSubsystem === '__project__') {
                    if (m.source !== 'project' && !m.verifiedInProject) return false;
                } else if (activeBspSubsystem && !m.module.toLowerCase().includes(activeBspSubsystem.toLowerCase())) {
                    return false;
                }
                if (!queryTokens.length) return true;
                const haystack = [m.module, m.method, m.signature, m.description, m.descriptionEnglish, getBspDesc(m)]
                    .map(part => String(part || '').toLowerCase() + ' ' + normalizeBspSearch(part))
                    .join(' ');
                return queryTokens.every(token => haystack.includes(token));
            });

            setLocalizedText('bspCountBadge', '{count} методов', { count: filtered.length }, { count: filtered.length, one: '{count} метод', few: '{count} метода', many: '{count} методов' });
            if (!filtered.length) {
                const empty = document.createElement('div');
                empty.className = 'bsp-empty';
                setLocalizedText(empty, 'Методы не найдены. Измените запрос или выберите другую подсистему.');
                container.appendChild(empty);
            }

            filtered.forEach(m => {
                const item = document.createElement('div');
                item.className = 'bsp-item';
                item.innerHTML = \`
                    <div class="bsp-header-block">
                        <div class="bsp-method-name">\${escapeWebviewHtml(m.method)}()</div>
                        <div class="bsp-meta-row">
                            <div class="bsp-module-tag">\${escapeWebviewHtml(t('Общий модуль:'))} <b data-i18n-preserve>\${escapeWebviewHtml(m.module)}</b></div>
                            <span class="badge badge-context">\${escapeWebviewHtml(t(m.context))}</span>
                        </div>
                    </div>
                    <div class="bsp-signature"><code>\${escapeWebviewHtml(m.signature)}</code></div>
                    <div class="bsp-desc">\${escapeWebviewHtml(getBspDesc(m))}</div>
                    <div class="bsp-example"><code>\${escapeWebviewHtml(m.example)}</code></div>
                    <div class="btn-group btn-group-compact">
                        <button class="sm" type="button" data-action="insertBspSnippet" data-code="\${encodeURIComponent(m.example)}">\${escapeWebviewHtml(t('Вставить в код'))}</button>
                        <button class="sm secondary" type="button" data-action="copySnippet" data-code="\${encodeURIComponent(m.example)}">\${escapeWebviewHtml(t('Копировать вызов'))}</button>
                    </div>
                \`;
                container.appendChild(item);
            });
            updateContextActions(Boolean(currentEditorContext.isBsl));
        }

        function filterBsp() { renderBspList(); }

        function setBspSubsystem(sub, el) {
            activeBspSubsystem = sub;
            qa('#bspFilters .chip').forEach(c => {
                c.classList.remove('active');
                c.setAttribute('aria-pressed', 'false');
            });
            if (el) {
                el.classList.add('active');
                el.setAttribute('aria-pressed', 'true');
            }
            renderBspList();
        }

        function insertBspSnippet(enc) {
            const code = decodeURIComponent(enc);
            pm({ type: 'insertBsp', code });
        }

        function copySnippet(enc) {
            const code = decodeURIComponent(enc);
            pm({ type: 'copyToClipboard', text: code });
            showToast('✓ Сниппет скопирован!');
        }

        // Extensions Tab
        function changeExtDirective() {
            const directive = $('extDirective')?.value || 'Вместо';
            const wrap = $('extOriginalWrap');
            if (wrap) wrap.classList.toggle('is-hidden', directive !== 'ИзменениеИКонтроль');
        }

        function generateExt() {
            const method = $('extMethod').value.trim();
            const directive = $('extDirective').value;
            const params = $('extParams').value.trim();
            const originalMethodCode = $('extOriginalCode')?.value || '';
            clearResult('extOutput', 'extActions');
            pm({ type: 'generateExtension', method, directive, params, originalMethodCode, isFunction:$('extKind').value === 'function', moduleType:$('extModule').value });
        }

        function generateFormBtn() {
            const buttonName = $('btnFormName').value.trim();
            const title = $('btnFormTitle').value.trim();
            const commandName = $('btnFormCmd').value.trim();
            clearResult('btnFormOutput', 'btnFormActions');
            pm({ type: 'generateFormButton', buttonName, title, commandName, parentName:$('btnFormParent').value.trim() });
        }

        // Audit Tab
        function auditActiveFile() {
            pm({ type: 'auditSelection' });
        }

        function auditSnippet() {
            const code = $('auditSnippetInput').value;
            pm({ type: 'auditCodeSnippet', code });
        }

        function jumpTo(line) {
            pm({ type: 'jumpToLine', line });
        }

        // Vanessa BDD
        function generateBdd(openEditor) {
            const entity = $('bddEntity').value.trim();
            const tabular = $('bddTabular').value.trim();
            const register = $('bddRegister').value.trim();
            const prompt = $('bddPrompt').value.trim();
            clearResult('bddOutput', 'bddActions');
            pm({ type: 'generateBdd', entity, tabular, register, prompt, openEditor, useAI:$('bddMode').value === 'ai', stepsText:$('bddSteps').value });
        }

        // Tech Log
        function analyzeTechLog() {
            const rawLog = $('techlogInput').value;
            setLocalizedText('techlogStatus', 'Анализ событий ТЖ...');
            pm({ type: 'analyzeTechLog', rawLog });
        }

        // Metadata
        function scanMetadata() {
            pm({ type: 'scanMetadata' });
        }

        // Sidecar
        function checkSidecar() {
            pm({ type: 'checkSidecarStatus' });
        }

        function openWorkspaceFile(relPath) {
            pm({ type: 'openWorkspaceFile', relativePath: relPath });
        }

        // Settings
        ${providerSettingsScript()}
        function saveKey() { const val = $('apiKeyInput').value; if (val) pm({ type: 'saveKey', value: val }); }
        function changeModel() { const m = $('modelSelector').value; $('cockpitModelSelect').value = m; pm({ type: 'changeModel', model: m, purpose: 'reasoningModel' }); }
        function openBilling() { pm({ type: 'openBilling' }); }

        // ==========================================
        // ACTION PILOT CLIENT CONTROLLERS
        // ==========================================
        let currentCockpitCode = '';
        let currentCockpitPreview = {};
        let cockpitRefineState = null;
        let previousCockpitState = null;
        let currentEditorContext = { fileName: '', isBsl: false, lineCount: 0, hasSelection: false, selectedText: '' };

        function getCockpitTaskMode() {
            const el = $('cockpitTaskMode');
            return el && el.value === 'code' ? 'code' : 'query';
        }

        function syncCockpitRefineUI() {
            const refining = Boolean(cockpitRefineState && cockpitRefineState.previewId);
            const taskKind = refining && cockpitRefineState.taskKind ? cockpitRefineState.taskKind : getCockpitTaskMode();
            setElementVisible('cockpitRefineBar', refining, 'flex');
            if (refining) {
                setLocalizedText('cockpitRefineLabel', 'Доработка черновика v{version}', { version: cockpitRefineState.iteration || 1 });
            }
            const btnSpan = document.querySelector('#btnSendCockpitPrompt > span');
            if (btnSpan) {
                const btnKey = refining ? 'Уточнить черновик' : (taskKind === 'code' ? 'Сформировать код' : 'Сформировать запрос');
                btnSpan.dataset.i18n = btnKey;
                btnSpan.textContent = t(btnKey);
            }
            const input = $('cockpitPromptInput');
            if (input) {
                const phKey = refining
                    ? 'Например: добавь отбор по организации и группировку по складу'
                    : (taskKind === 'code'
                        ? 'Например: напиши экспортную серверную процедуру расчёта суммы с НДС'
                        : 'Например: остатки товаров на дату документа по складам и организации');
                input.dataset.i18nPlaceholder = phKey;
                input.placeholder = t(phKey);
            }
            const fixAuditBtn = $('btnFixCockpitAudit');
            if (fixAuditBtn && !refining) hid(fixAuditBtn, true);
        }

        function changeCockpitTaskMode() {
            cockpitRefineState = null;
            syncCockpitRefineUI();
        }

        function resetCockpitRefine() {
            cockpitRefineState = null;
            syncCockpitRefineUI();
            const input = $('cockpitPromptInput');
            try { input?.focus({ preventScroll: true }); } catch (_) {}
        }

        function updateEditorContextUI(ctx) {
            currentEditorContext = ctx || {};
            const dot = $('pilotContextDot');
            const fileEl = $('pilotContextFile');
            const selEl = $('pilotContextSel');
            const banner = $('editorContextBanner');
            const hasBslContext = Boolean(ctx && ctx.fileName && ctx.isBsl);
            if (!fileEl || !selEl || !banner) return;

            banner.classList.toggle('context-empty', !ctx || !ctx.fileName);
            banner.classList.toggle('context-warning', Boolean(ctx && ctx.fileName && !ctx.isBsl));
            banner.dataset.contextState = hasBslContext ? 'ready' : (ctx && ctx.fileName ? 'unsupported' : 'empty');

            if (hasBslContext) {
                if (dot) {
                    dot.innerText = '●';
                    dot.className = 'pilot-context-dot online';
                }
                fileEl.textContent = ctx.fileName + ' · BSL';
                if (ctx.hasSelection) {
                    setLocalizedText(selEl, 'Выделен фрагмент • {count} строк кода', { count: ctx.lineCount });
                } else {
                    setLocalizedText(selEl, 'Модуль открыт • используется позиция курсора');
                }
            } else if (ctx && ctx.fileName) {
                if (dot) {
                    dot.innerText = '●';
                    dot.className = 'pilot-context-dot warning';
                }
                fileEl.textContent = ctx.fileName;
                setLocalizedText(selEl, 'Файл не поддерживает BSL-контекст для этих действий');
            } else {
                if (dot) {
                    dot.innerText = '●';
                    dot.className = 'pilot-context-dot';
                }
                setLocalizedText(fileEl, 'BSL-модуль не выбран');
                setLocalizedText(selEl, 'Откройте .bsl или .os для контекста');
            }

            updateContextActions(hasBslContext);
        }

        function updateContextActions(hasBslContext) {
            qa('button[data-action="insertCodeFrom"]').forEach(btn => {
                const targetId = btn.dataset.target || '';
                const box = targetId && $(targetId);
                btn.disabled = !box?.dataset.targetName;
                if (box?.dataset.targetName) {
                    setLocalizedText(btn, 'Применить в {name}', { name: box.dataset.targetName });
                } else if (btn.dataset.defaultLabel) {
                    setLocalizedText(btn, btn.dataset.defaultLabel);
                }
            });
            qa('button[data-action="insertBspSnippet"]').forEach(btn => { btn.disabled = !hasBslContext; });
            const isStreaming = Boolean(currentCockpitPreview.streaming);
            const apply = document.querySelector('button[data-action="insertCockpitCode"]');
            if (apply) apply.disabled = isStreaming || !currentCockpitPreview.targetName || currentCockpitPreview.sourceCurrent === false;
            const reviewAction = $('reviewPreview');
            if (reviewAction) { reviewAction.hidden = isStreaming || currentCockpitPreview.reviewAvailable !== true; reviewAction.disabled = isStreaming || currentCockpitPreview.sourceCurrent === false; }
            const validationAction = $('queryValidation');
            if (validationAction) {
                $('queryValidationSlot').hidden = isStreaming || currentCockpitPreview.comparisonAvailable !== true;
                validationAction.disabled = isStreaming || currentCockpitPreview.sourceCurrent === false;
            }
            const studio = $('cockpitOutputStudio');
            const badge = $('cockpitBadge');
            const isStale = !isStreaming && Boolean(currentCockpitCode) && currentCockpitPreview.sourceCurrent === false;
            if (studio) {
                studio.classList.toggle('is-streaming', isStreaming);
                studio.classList.toggle('is-stale', isStale);
            }
            if (badge) {
                badge.classList.toggle('is-streaming', isStreaming);
                badge.classList.toggle('is-stale', isStale);
                if (isStreaming) setLocalizedText(badge, 'Генерация…');
                else if (isStale) setLocalizedText(badge, 'Черновик (устарел)');
            }
            const target = $('cockpitTarget');
            if (target) {
                if (!isStreaming && currentCockpitPreview.sourceCurrent === false) {
                    setLocalizedText(target, 'Исходный контекст изменился. Черновик можно открыть или скопировать; для вставки повторите генерацию.');
                } else if (!isStreaming && currentCockpitPreview.targetName) {
                    setLocalizedText(target, 'Исходный модуль: {name}. Версия проверяется перед применением.', { name: currentCockpitPreview.targetName });
                } else {
                    setLocalizedText(target, 'Откройте результат отдельно или скопируйте его.');
                }
            }
        }

        function refreshEditorContext() {
            pm({ type: 'getEditorContext' });
            showToast('✓ Контекст редактора обновлен');
        }

        function fillCockpitPrompt(promptKey) {
            const input = $('cockpitPromptInput');
            if (!input || !promptKey) return;
            input.value = t(promptKey);
            autoResizeComposer();
            try { input.focus({ preventScroll: true }); } catch (_) {}
        }

        const BSL_KW_SET = new Set('процедура|конецпроцедуры|функция|конецфункции|экспорт|знач|перем|новый|возврат|если|тогда|иначеесли|иначе|конецесли|для|каждого|из|по|цикл|конеццикла|пока|прервать|продолжить|попытка|исключение|конецпопытки|вызватьисключение|истина|ложь|неопределено|продолжитьвызов|асинх|ждать|выбрать|разрешенные|первые|различные|как|поместить|левое|правое|полное|внутреннее|соединение|где|сгруппировать|имеющие|объединить|все|упорядочить|итоги|индексировать|уничтожить|естьnull|выбор|когда|конец|между|иерархии|подобно|значение|типзначения|и|или|не|null|select|from|where|join|left|inner|group|by|order|into'.split('|'));
        const BSL_TYPE_SET = new Set('запрос|таблицазначений|структура|соответствие|массив|списокзначений|менеджервременныхтаблиц|блокировкаданных|наборзаписей|регистрнакопления|регистрсведений|регистрбухгалтерии|справочник|документ|перечисление|общегоназначения|длительныеоперации|строковыефункцииклиентсервер'.split('|'));
        const BSL_TOK_RE = new RegExp('(' + '/' + '/[^' + String.fromCharCode(13, 10) + ']*)|("(?:""|[^"])*"?)|([&#][А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)|([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)', 'g');
        const BSL_STR_PARAM_RE = new RegExp('(&[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)', 'g');

        function highlightBslCode(src) {
            const text = String(src || '');
            if (!text) return '';
            BSL_TOK_RE.lastIndex = 0;
            let out = '', last = 0, m;
            while ((m = BSL_TOK_RE.exec(text)) !== null) {
                if (m.index > last) out += escapeWebviewHtml(text.slice(last, m.index));
                const tok = m[0];
                if (m[1] !== undefined) {
                    out += '<span class="bsl-cmt">' + escapeWebviewHtml(tok) + '</span>';
                } else if (m[2] !== undefined) {
                    let sOut = '<span class="bsl-str">', sLast = 0, pm;
                    BSL_STR_PARAM_RE.lastIndex = 0;
                    while ((pm = BSL_STR_PARAM_RE.exec(tok)) !== null) {
                        if (pm.index > sLast) sOut += escapeWebviewHtml(tok.slice(sLast, pm.index));
                        sOut += '<span class="bsl-param">' + escapeWebviewHtml(pm[0]) + '</span>';
                        sLast = pm.index + pm[0].length;
                    }
                    sOut += escapeWebviewHtml(tok.slice(sLast)) + '</span>';
                    out += sOut;
                } else if (m[3] !== undefined) {
                    out += '<span class="bsl-param">' + escapeWebviewHtml(tok) + '</span>';
                } else {
                    const lw = tok.toLowerCase();
                    const cls = BSL_KW_SET.has(lw) ? 'bsl-kw' : (BSL_TYPE_SET.has(lw) ? 'bsl-type' : '');
                    out += cls ? '<span class="' + cls + '">' + escapeWebviewHtml(tok) + '</span>' : escapeWebviewHtml(tok);
                }
                last = m.index + tok.length;
            }
            out += escapeWebviewHtml(text.slice(last));
            return out;
        }

        function showInCockpitStudio(code, badgeText, metaText, preview = {}) {
            currentCockpitPreview = preview;
            currentCockpitCode = code || '';
            const studio = $('cockpitOutputStudio');
            const badge = $('cockpitBadge');
            const meta = $('cockpitMeta');
            const pre = $('cockpitCodePre');
            if (!studio) return;

            const isStale = preview.sourceCurrent === false;
            studio.classList.remove('is-streaming');
            studio.classList.toggle('is-stale', isStale);
            if (badge) {
                badge.classList.remove('is-streaming');
                badge.classList.toggle('is-stale', isStale);
                if (isStale) {
                    setLocalizedText(badge, 'Черновик (устарел)');
                } else if (badgeText && typeof badgeText === 'object' && badgeText.key) {
                    setLocalizedText(badge, badgeText.key, badgeText.params || {});
                } else {
                    setLocalizedText(badge, badgeText || 'Предпросмотр результата');
                }
            }
            const linesCount = currentCockpitCode.split(NL).length;
            if (meta) {
                const translatedMeta = metaText ? t(metaText) : '';
                if (translatedMeta) {
                    setLocalizedText(
                        meta,
                        '{count} строк BSL • {details}',
                        { count: linesCount, details: translatedMeta },
                        { count: linesCount, one: '{count} строка BSL • {details}', few: '{count} строки BSL • {details}', many: '{count} строк BSL • {details}' }
                    );
                } else {
                    setLocalizedText(
                        meta,
                        '{count} строк BSL',
                        { count: linesCount },
                        { count: linesCount, one: '{count} строка BSL', few: '{count} строки BSL', many: '{count} строк BSL' }
                    );
                }
            }
            if (pre) pre.innerHTML = highlightBslCode(currentCockpitCode);
            setElementVisible('pilotEmptyHint', false);
            setElementVisible(studio, true, 'block');
            updateContextActions(Boolean(currentEditorContext.isBsl));
            studio.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        function resetCockpitPromptStatus(onlyError) {
            const status = $('cockpitPromptStatus');
            if (status && (!onlyError || status.dataset.state === 'error')) {
                status.textContent = '';
                status.dataset.state = '';
                delete status.dataset.i18nKey;
                delete status.dataset.i18nParams;
            }
        }
        function hideCockpitRetryBar() {
            pendingFastRetry = null;
            hid('cockpitRetryBar', true);
        }
        function stopCockpitElapsedTimer() {
            if (cockpitElapsedTimer) { clearInterval(cockpitElapsedTimer); cockpitElapsedTimer = null; }
            cockpitBusyStartedAt = 0;
        }
        function renderCockpitElapsedStatus() {
            if (cockpitStreamingActive) return;
            const status = $('cockpitPromptStatus');
            if (!status) return;
            const sec = cockpitBusyStartedAt > 0 ? Math.max(0, Math.floor((Date.now() - cockpitBusyStartedAt) / 1000)) : 0;
            const phaseKey = cockpitPhaseSpec.key || 'Ожидание ответа модели…';
            if (sec >= 1) {
                const phaseText = t(phaseKey, cockpitPhaseSpec.params || {});
                setLocalizedText(status, '{phase} ({sec} с)', { phase: phaseText, sec });
            } else {
                setLocalizedText(status, phaseKey, cockpitPhaseSpec.params || {});
            }
            status.dataset.state = 'loading';
        }
        function startCockpitElapsedTimer() {
            stopCockpitElapsedTimer();
            cockpitBusyStartedAt = Date.now();
            renderCockpitElapsedStatus();
            cockpitElapsedTimer = setInterval(renderCockpitElapsedStatus, 1000);
        }

        function showCockpitStream(text) {
            const studio = $('cockpitOutputStudio');
            const badge = $('cockpitBadge');
            const meta = $('cockpitMeta');
            const pre = $('cockpitCodePre');
            if (!studio) return;
            cockpitStreamingActive = true;
            stopCockpitElapsedTimer();
            resetCockpitPromptStatus(false);

            currentCockpitCode = text || '';
            currentCockpitPreview = { streaming: true };
            studio.classList.remove('is-stale');
            studio.classList.add('is-streaming');
            if (badge) {
                badge.classList.remove('is-stale');
                badge.classList.add('is-streaming');
                setLocalizedText(badge, 'Генерация…');
            }
            const linesCount = currentCockpitCode ? currentCockpitCode.split(NL).length : 0;
            if (meta) {
                setLocalizedText(
                    meta,
                    '{count} строк BSL',
                    { count: linesCount },
                    { count: linesCount, one: '{count} строка BSL', few: '{count} строки BSL', many: '{count} строк BSL' }
                );
            }
            if (pre) {
                const nearBottom = (pre.scrollHeight - pre.scrollTop - pre.clientHeight) < 48;
                pre.innerHTML = highlightBslCode(currentCockpitCode);
                if (nearBottom) pre.scrollTop = pre.scrollHeight;
            }
            setElementVisible('pilotEmptyHint', false);
            setElementVisible(studio, true, 'block');
            const apply = document.querySelector('button[data-action="insertCockpitCode"]');
            if (apply) apply.disabled = true;
            const reviewAction = $('reviewPreview');
            if (reviewAction) reviewAction.hidden = true;
            const valSlot = $('queryValidationSlot');
            if (valSlot) valSlot.hidden = true;
            renderCockpitAuditRow(null);
        }

        function insertCockpitCode() {
            if (!currentCockpitCode) return;
            if (currentCockpitPreview.sourceCurrent === false) { showToast('Исходный контекст изменился. Повторите генерацию.'); return; }
            if (!currentCockpitPreview.targetName) {
                showToast('Откройте BSL-модуль перед вставкой кода');
                return;
            }
            pm({ type: 'insertCode', previewId: currentCockpitPreview.previewId });
        }

        function copyCockpitCode() {
            if (!currentCockpitCode) return;
            pm({ type: 'copyToClipboard', text: currentCockpitCode });
            if (navigator.clipboard) { navigator.clipboard.writeText(currentCockpitCode); }
            showToast('✓ Код скопирован в буфер обмена!');
        }

        function reviewCockpitCode() {
            if (currentCockpitPreview.reviewAvailable !== true || currentCockpitPreview.sourceCurrent === false) return;
            pm({ type: 'reviewPreview', previewId: currentCockpitPreview.previewId });
        }

        function openQueryValidation() {
            if (currentCockpitPreview.comparisonAvailable !== true || currentCockpitPreview.sourceCurrent === false) return;
            pm({ type: 'openValidationMenu', previewId: currentCockpitPreview.previewId });
        }

        function clearCockpitOutput(preserveStatus) {
            currentCockpitCode = '';
            currentCockpitPreview = {};
            cockpitRefineState = null;
            previousCockpitState = null;
            const studio = $('cockpitOutputStudio');
            const badge = $('cockpitBadge');
            if (studio) { studio.classList.remove('is-stale'); studio.classList.remove('is-streaming'); }
            if (badge) { badge.classList.remove('is-stale'); badge.classList.remove('is-streaming'); }
            setElementVisible('cockpitOutputStudio', false);
            setElementVisible('pilotEmptyHint', true, 'flex');
            if (!preserveStatus) {
                resetCockpitPromptStatus(false);
                hideCockpitRetryBar();
            }
            syncCockpitRefineUI();
            renderCockpitAuditRow(null);
        }

        function syncModelSelection(val) {
            const modelLabel = val === 'auto' ? t('Автоматически') : getModelDisplayLabelClient(val);
            if (activeIsCustomEndpoint) {
                const rEl = $('customReasoningInput');
                if (rEl) rEl.value = val;
                pm({ type: 'changeModel', model: val, purpose: 'reasoningModel' });
                showToast(t('✓ Выбрана модель: {model}', { model: modelLabel }));
                return;
            }
            const mainSel = $('modelSelector');
            if (mainSel && mainSel.value !== val) {
                mainSel.value = val;
                changeModel();
            } else {
                pm({ type: 'changeModel', model: val, purpose:'reasoningModel' });
                showToast(t('✓ Выбрана модель: {model}', { model: modelLabel }));
            }
        }

        function autoResizeComposer() {
            const input = $('cockpitPromptInput');
            if (!input) return;
            input.style.height = 'auto';
            const nextHeight = Math.min(220, Math.max(52, input.scrollHeight));
            input.style.height = nextHeight + 'px';
        }

        function setQueryBusy(busy) {
            const sendBtn = $('btnSendCockpitPrompt');
            if (sendBtn) sendBtn.disabled = busy;
            setElementVisible('btnSendCockpitPrompt', !busy, 'inline-flex');
            qa('.ai-task-action').forEach(btn => { btn.disabled = busy; });
            setElementVisible('cancelAiTask', busy, 'inline-flex');
            $('cockpitPromptInput').setAttribute('aria-busy', String(busy));
            if (busy) {
                hid('cockpitRetryBar', true);
                if (!cockpitElapsedTimer && !cockpitStreamingActive) startCockpitElapsedTimer();
            } else {
                cockpitStreamingActive = false;
                stopCockpitElapsedTimer();
                cockpitPhaseSpec = { key: 'Подключение к шлюзу…', params: null };
                const status = $('cockpitPromptStatus');
                if (status && status.dataset.state === 'loading') {
                    resetCockpitPromptStatus(false);
                }
            }
        }

        function retryQueryFastModel() {
            if (!pendingFastRetry) return;
            const req = pendingFastRetry;
            hideCockpitRetryBar();
            cockpitStreamingActive = false;
            cockpitPhaseSpec = { key: 'Подключение к шлюзу…', params: null };
            setQueryBusy(true);
            renderCockpitElapsedStatus();
            pm({
                type: 'generateQuery',
                intent: req.intent,
                ...(req.refinePreviewId ? { refinePreviewId: req.refinePreviewId } : {}),
                taskKind: req.taskKind,
                overrideModel: req.overrideModel
            });
        }

        function runCockpitPrompt() {
            const input = $('cockpitPromptInput');
            const send = $('btnSendCockpitPrompt');
            if (send && send.disabled) return;
            if (!input || !input.value.trim()) {
                showToast('Введите описание задачи');
                return;
            }
            hideCockpitRetryBar();
            cockpitStreamingActive = false;
            const promptText = input.value.trim();
            const taskKind = getCockpitTaskMode();
            if (cockpitRefineState && cockpitRefineState.previewId) {
                const activeKind = cockpitRefineState.taskKind || taskKind;
                previousCockpitState = {
                    code: currentCockpitCode,
                    badgeSpec: cockpitRefineState.iteration > 1
                        ? { key: 'Черновик v{version}', params: { version: cockpitRefineState.iteration } }
                        : (activeKind === 'code' ? 'Черновик BSL' : 'Черновик запроса'),
                    metaText: 'Проверьте по конфигурации',
                    preview: currentCockpitPreview
                };
                cockpitPhaseSpec = { key: 'Дорабатываем черновик…', params: null };
                pm({ type: 'generateQuery', intent: promptText, refinePreviewId: cockpitRefineState.previewId, taskKind: activeKind });
            } else {
                previousCockpitState = null;
                cockpitPhaseSpec = {
                    key: taskKind === 'code' ? 'Генерируем BSL-код по стандартам 1С…' : 'Формируем пакет запроса по стандартам ИТС…',
                    params: null
                };
                pm({ type: 'generateQuery', intent: promptText, taskKind });
            }
            setQueryBusy(true);
            renderCockpitElapsedStatus();
        }

        document.addEventListener('click', event => {
            if (!event.target?.closest?.('.model-info-wrap')) {
                closeAllModelInfos(false);
            }
            const target = event.target?.closest?.('[data-action]');
            if (!target || target.disabled) return;
            switch (target.dataset.action) {
                case 'toggleModelInfo': toggleModelInfo(target); break;
                case 'retryQueryFastModel': retryQueryFastModel(); break;
                case 'toggleTheme': toggleTheme(); break;
                case 'selectCategory': selectCategory(target.dataset.category || 'ai'); break;
                case 'selectSubTool':
                    selectSubTool(target.dataset.tool, target.dataset.returnTo ? { returnTo: target.dataset.returnTo } : undefined);
                    break;
                case 'cancelTask': pm({ type: 'cancelTask' }); break;
                case 'resetCockpitRefine': resetCockpitRefine(); break;
                case 'navigateBackFromTool': navigateBackFromTool(); break;
                case 'refreshEditorContext': refreshEditorContext(); break;
                case 'runCockpitPrompt': runCockpitPrompt(); break;
                case 'fillCockpitPrompt': fillCockpitPrompt(target.dataset.i18nPrompt || target.dataset.prompt || ''); break;
                case 'insertCockpitCode': insertCockpitCode(); break;
                case 'copyCockpitCode': copyCockpitCode(); break;
                case 'clearCockpitOutput': clearCockpitOutput(); break;
                case 'openCockpitResult': pm({ type: 'openResult', previewId: currentCockpitPreview.previewId }); break;
                case 'reviewCockpitCode': reviewCockpitCode(); break;
                case 'openQueryValidation': openQueryValidation(); break;
                case 'fixCockpitAudit': fixCockpitAudit(); break;
                case 'insertMentionAt': insertMentionAt(); break;
                case 'openDraftHistory': pm({ type: 'openDraftHistory' }); break;
                case 'clearToolSearch': clearToolSearch(); break;
                case 'clearBspSearch': clearBspSearch(); break;
                case 'refactorQuery': refactorQuery(); break;
                case 'inspectQueryOrSkd': inspectQueryOrSkd(); break;
                case 'generateBatch': generateBatch(); break;
                case 'setBspSubsystem': setBspSubsystem(target.dataset.subsystem || '', target); break;
                case 'insertBspSnippet': insertBspSnippet(target.dataset.code || ''); break;
                case 'copySnippet': copySnippet(target.dataset.code || ''); break;
                case 'generateExt': generateExt(); break;
                case 'checkCfeUpgrade': pm({ type: 'checkCfeUpgrade' }); break;
                case 'generateFormBtn': generateFormBtn(); break;
                case 'auditActiveFile': auditActiveFile(); break;
                case 'reviewGitDiff': pm({ type: 'reviewGitDiff', useAi: false }); break;
                case 'reviewGitDiffAi': pm({ type: 'reviewGitDiff', useAi: true }); break;
                case 'reviewExplainFix': {
                    const fixId = $('explainOutput')?.dataset.fixPreviewId;
                    if (fixId) pm({ type: 'reviewPreview', previewId: fixId });
                    break;
                }
                case 'applyExplainFix': {
                    const fixId = $('explainOutput')?.dataset.fixPreviewId;
                    if (fixId) pm({ type: 'insertCode', previewId: fixId });
                    break;
                }
                case 'explainSnippet': explainSnippet(target.dataset.selection === 'true'); break;
                case 'auditSnippet': auditSnippet(); break;
                case 'openAuditSettings': pm({ type: 'openAuditSettings' }); break;
                case 'generateBdd': generateBdd(target.dataset.openEditor === 'true'); break;
                case 'analyzeTechLog': analyzeTechLog(); break;
                case 'analyzeTechLogFile': pm({ type: 'analyzeTechLogFile' }); break;
                case 'generateLogCfg': pm({ type: 'generateLogCfg' }); break;
                case 'scanMetadata': scanMetadata(); break;
                case 'openWorkspaceFile': openWorkspaceFile(target.dataset.file || ''); break;
                case 'checkSidecar': checkSidecar(); break;
                case 'startSidecar': pm({ type: 'startSidecar' }); break;
                case 'stopSidecar': pm({ type: 'stopSidecar' }); break;
                case 'copySidecarToken': pm({ type: 'copySidecarToken' }); break;
                case 'toggleSettingsKeyVisibility': toggleSettingsKeyVisibility(); break;
                case 'saveKey': saveKey(); break;
                case 'saveProviderConfig': saveProviderConfig(); break;
                case 'saveProviderModels': saveProviderModels(); break;
                case 'openBilling': openBilling(); break;
                case 'openAuthSplash': openAuthSplash(); break;
                case 'requestDeleteKey': requestDeleteKey(); break;
                case 'openExtensionSettings': pm({ type: 'openExtensionSettings' }); break;
                case 'openGatewaySettings': pm({ type: 'openGatewaySettings' }); break;
                case 'openCustomModelSettings': pm({ type: 'openCustomModelSettings' }); break;
                case 'manageRunnerProfile': pm({ type: 'manageRunnerProfile' }); break;
                case 'openProductLink': pm({ type: 'openProductLink', link: target.dataset.link }); break;
                case 'openResultFrom': openResultFrom(target.dataset.target); break;
                case 'insertCodeFrom': insertCodeFrom(target.dataset.target); break;
                case 'copyCodeFrom': copyCodeFrom(target.dataset.target); break;
                case 'reviewCodeFrom': reviewCodeFrom(target.dataset.target); break;
            }
        });

        document.addEventListener('change', event => {
            const target = event.target?.closest?.('[data-change]');
            if (!target) return;
            switch (target.dataset.change) {
                case 'changeUiLanguage': changeUiLanguage(target.value); break;
                case 'changeCockpitTaskMode': changeCockpitTaskMode(); break;
                case 'changeExtDirective': changeExtDirective(); break;
                case 'syncModelSelection': syncModelSelection(target.value); break;
                case 'changeModel': changeModel(); break;
                case 'changeProviderPreset': changeProviderPreset(); break;
                case 'changeAutocompleteModel':
                    pm({ type: 'changeModel', purpose: 'autocompleteModel', model: target.value });
                    break;
                case 'changeTaskTimeout':
                    pm({ type: 'changeTaskTimeout', timeoutMs: Number(target.value) });
                    break;
            }
        });

        document.addEventListener('input', event => {
            const target = event.target?.closest?.('[data-input]');
            if (!target) return;
            switch (target.dataset.input) {
                case 'handleToolSearchInput': handleToolSearchInput(); break;
                case 'filterBsp': filterBsp(); break;
            }
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                closeAllModelInfos(true);
            } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && document.activeElement === $('cockpitPromptInput')) {
                event.preventDefault();
                runCockpitPrompt();
            } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && document.activeElement === $('refactorInput')) {
                event.preventDefault();
                refactorQuery();
            } else if (event.key === 'Enter' && document.activeElement === $('apiKeyInput')) {
                event.preventDefault();
                saveKey();
            } else if (event.key === 'Enter' && document.activeElement === $('providerBaseUrlInput')) {
                event.preventDefault();
                saveProviderConfig();
            } else if (event.key === 'Enter' && (document.activeElement === $('customReasoningInput') || document.activeElement === $('customAutocompleteInput'))) {
                event.preventDefault();
                saveProviderModels();
            }
        });

        function clearResult(boxId, actionsId) {
            const box = $(boxId);
            setElementVisible(box, false);
            box.textContent = ''; box.dataset.previewId = ''; box.dataset.targetName = '';
            if (actionsId) setElementVisible(actionsId, false);
        }
        function reviewCodeFrom(id) { const box = $(id); if (box?.dataset.previewId) pm({type:'reviewPreview', previewId:box.dataset.previewId}); }
        function openResultFrom(id) { pm({type:'openResult',previewId:$(id).dataset.previewId}); }
        function explainSnippet(selectionOnly = false) {
            const code = selectionOnly ? currentEditorContext.selectedText || '' : $('auditSnippetInput').value || currentEditorContext.selectedText || '';
            setElementVisible('explainResultSection', true, 'block');
            setElementVisible('openExplanation', false);
            const explainBox = $('explainOutput');
            explainBox.dataset.previewId = '';
            setLocalizedText(explainBox, 'Анализируем фрагмент…');
            setElementVisible(explainBox, true, 'block');
            pm({type:'explainSelection',code});
        }

        // Host Message Listener
        window.addEventListener('message', event => {
            const message = event.data;
            const results = {refactorResult:['refactorOutput','refactorActions'],batchResult:['batchOutput','batchActions'],extensionResult:['extOutput','extActions'],formBtnResult:['btnFormOutput','btnFormActions'],bddResult:['bddOutput','bddActions']};
            const result = results[message.type];
            if (result) {
                const box = $(result[0]);
                box.dataset.previewId = message.previewId || '';
                box.dataset.targetName = message.targetName || '';
                if (message.error) { clearResult(result[0],result[1]); box.textContent = message.error; setElementVisible(box, true, 'block'); clearCockpitOutput(); }
            }
            if (message.type === 'modelsChanged') {
                $('modelSelector').value = message.reasoningModel;
                $('cockpitModelSelect').value = message.reasoningModel;
                $('autocompleteModelSelector').value = message.autocompleteModel;
                if (message.autoResolvedReasoningModel || message.autoResolvedReasoningLabel) {
                    autoResolvedModels.reasoning = message.autoResolvedReasoningLabel || getModelDisplayLabelClient(message.autoResolvedReasoningModel);
                }
                if (message.autoResolvedAutocompleteModel || message.autoResolvedAutocompleteLabel) {
                    autoResolvedModels.autocomplete = message.autoResolvedAutocompleteLabel || getModelDisplayLabelClient(message.autoResolvedAutocompleteModel);
                }
                updateAutoModelHints();
            } else if (message.type === 'taskTimeoutChanged') {
                applyTaskTimeoutUi(message.timeoutMs);
            } else if (message.type === 'taskState') {
                setQueryBusy(message.busy);
            } else if (message.type === 'taskProgress') {
                if (message.resolvedModel) {
                    autoResolvedModels.reasoning = getModelDisplayLabelClient(message.resolvedModel);
                    updateAutoModelHints();
                }
                cockpitPhaseSpec = {
                    key: message.messageKey || message.message || 'Ожидание ответа модели…',
                    params: message.messageParams || null
                };
                if (!cockpitStreamingActive) renderCockpitElapsedStatus();
            } else if (message.type === 'navigateTool') {
                selectSubTool(message.tool);
                if (message.taskMode === 'code' || message.taskMode === 'query') {
                    const taskModeSel = $('cockpitTaskMode');
                    if (taskModeSel && taskModeSel.value !== message.taskMode) {
                        taskModeSel.value = message.taskMode;
                        changeCockpitTaskMode();
                    }
                }
                if (message.selectedText) {
                    if (message.tool === 'queries-refactor') $('refactorInput').value = message.selectedText;
                    if (message.tool === 'audit') {
                        $('auditSnippetInput').value = message.selectedText;
                        if (!message.explain) $('auditSnippetDetails').open = true;
                    }
                    if (message.tool === 'extensions') {
                        const headerMatch = message.selectedText.match(/(?:^|\\n)\\s*(?:(?:Асинх|Async)\\s+)?(Процедура|Функция|Procedure|Function)\\s+([А-Яа-яЁёA-Za-z0-9_]+)\\s*\\(/i);
                        if (headerMatch) {
                            const openIdx = message.selectedText.indexOf('(', headerMatch.index || 0);
                            let depth = 0, inStr = false, paramsRaw = '';
                            for (let ci = openIdx; ci >= 0 && ci < message.selectedText.length; ci++) {
                                const ch = message.selectedText[ci];
                                if (ch === '"') {
                                    if (inStr && message.selectedText[ci + 1] === '"') { ci++; continue; }
                                    inStr = !inStr;
                                } else if (!inStr) {
                                    if (ch === '(') depth++;
                                    else if (ch === ')') {
                                        depth--;
                                        if (depth === 0) {
                                            paramsRaw = message.selectedText.slice(openIdx + 1, ci);
                                            break;
                                        }
                                    }
                                }
                            }
                            $('extMethod').value = headerMatch[2];
                            $('extParams').value = paramsRaw;
                            const kLow = headerMatch[1].toLowerCase();
                            $('extKind').value = (kLow === 'функция' || kLow === 'function') ? 'function' : 'procedure';
                        }
                        const origBox = $('extOriginalCode');
                        if (origBox && /(?:КонецПроцедуры|КонецФункции|EndProcedure|EndFunction)/i.test(message.selectedText)) {
                            origBox.value = message.selectedText;
                        }
                    }
                }
                if (message.explain) explainSnippet();
            } else if (message.type === 'explainResult') {
                const box = $('explainOutput');
                setElementVisible(box, true, 'block');
                if (!message.error && typeof message.reportHtml === 'string') box.innerHTML = message.reportHtml;
                else box.textContent = message.error || [message.message, message.report].filter(Boolean).join(NL + NL);
                box.dataset.previewId = message.error ? '' : message.previewId || '';
                box.dataset.fixPreviewId = message.error ? '' : message.fixPreviewId || '';
                setElementVisible('explainResultSection', true, 'block');
                setElementVisible('openExplanation', Boolean(box.dataset.previewId), 'inline-flex');
                setElementVisible('reviewExplainFix', Boolean(box.dataset.fixPreviewId && message.fixReviewAvailable !== false), 'inline-flex');
                setElementVisible('applyExplainFix', Boolean(box.dataset.fixPreviewId), 'inline-flex');
            } else if (message.type === 'sidebarStatus') {
                applySidebarStatus(message);
            } else if (message.type === 'editorContext') {
                updateEditorContextUI(message);
            } else if (message.type === 'authFlowStarted') {
                if (typeof handleAuthFlowStarted === 'function') handleAuthFlowStarted(message);
            } else if (message.type === 'keyProviderMismatch') {
                if (message.source === 'splash' && typeof handleAuthSplashKeyMismatch === 'function') {
                    handleAuthSplashKeyMismatch(message);
                } else if (typeof showSettingsKeyMismatch === 'function') {
                    showSettingsKeyMismatch(message);
                }
            } else if (message.type === 'previewApplied') {
                if (cockpitRefineState && cockpitRefineState.previewId === message.previewId) {
                    cockpitRefineState = null;
                    syncCockpitRefineUI();
                }
                if (currentCockpitPreview && currentCockpitPreview.previewId === message.previewId) {
                    currentCockpitPreview = { ...currentCockpitPreview, sourceCurrent: false };
                    const studio = $('cockpitOutputStudio');
                    const badge = $('cockpitBadge');
                    if (studio) studio.classList.add('is-stale');
                    if (badge) {
                        badge.classList.add('is-stale');
                        setLocalizedText(badge, 'Черновик (устарел)');
                    }
                }
                const explainBox = $('explainOutput');
                if (explainBox && explainBox.dataset.fixPreviewId === message.previewId) {
                    explainBox.dataset.fixPreviewId = '';
                    setElementVisible('reviewExplainFix', false);
                    setElementVisible('applyExplainFix', false);
                }
                qa('#refactorOutput, #batchOutput, #extOutput').forEach(box => {
                    if (box.dataset.previewId === message.previewId) {
                        box.dataset.previewId = '';
                        box.dataset.targetName = '';
                    }
                });
            } else if (message.type === 'documentVersionChanged') {
                if (!currentEditorContext.documentUri || currentEditorContext.documentUri === message.documentUri) {
                    currentEditorContext = { ...currentEditorContext, documentVersion: message.version };
                }
                if (currentCockpitPreview && currentCockpitPreview.previewId
                    && typeof currentCockpitPreview.targetVersion === 'number'
                    && currentCockpitPreview.targetVersion !== message.version
                    && (!message.fileName || !currentCockpitPreview.targetName || currentCockpitPreview.targetName === message.fileName)) {
                    currentCockpitPreview = { ...currentCockpitPreview, sourceCurrent: false };
                    const studio = $('cockpitOutputStudio');
                    const badge = $('cockpitBadge');
                    if (studio) studio.classList.add('is-stale');
                    if (badge) {
                        badge.classList.add('is-stale');
                        setLocalizedText(badge, 'Черновик (устарел)');
                    }
                }
            } else if (message.type === 'toast' && message.message) {
                showToast(message.message);
                const splashBtn = $('authSplashSaveBtn');
                if (splashBtn) splashBtn.disabled = false;
            } else if (message.type === 'taskStream') {
                if (message.target === 'query') {
                    showCockpitStream(message.text || '');
                } else if (message.target === 'explain') {
                    setElementVisible('explainResultSection', true, 'block');
                    setElementVisible('openExplanation', false);
                    setElementVisible('reviewExplainFix', false);
                    setElementVisible('applyExplainFix', false);
                    const box = $('explainOutput');
                    if (box) {
                        box.dataset.fixPreviewId = '';
                        box.textContent = message.text || '';
                        setElementVisible(box, true, 'block');
                    }
                } else if (message.target === 'bdd') {
                    const box = $('bddOutput');
                    if (box) {
                        setElementVisible(box, true, 'block');
                        box.textContent = message.text || '';
                    }
                }
            } else if (message.type === 'queryResult') {
                setQueryBusy(false);
                if (message.autoResolvedReasoningModel || message.autoResolvedReasoningLabel) {
                    autoResolvedModels.reasoning = message.autoResolvedReasoningLabel || getModelDisplayLabelClient(message.autoResolvedReasoningModel);
                    updateAutoModelHints();
                }
                const studio = $('cockpitOutputStudio');
                const badge = $('cockpitBadge');
                if (studio) studio.classList.remove('is-streaming');
                if (badge) badge.classList.remove('is-streaming');
                const cockpitStatus = $('cockpitPromptStatus');
                if (cockpitStatus) {
                    setLocalizedText(cockpitStatus, message.error || message.message || 'Готово. Проверьте результат перед вставкой.');
                    cockpitStatus.dataset.state = message.error || message.sourceCurrent === false ? 'error' : 'success';
                }
                if (message.error && message.canFallbackFast && message.fallbackModel && message.retryIntent) {
                    pendingFastRetry = {
                        intent: message.retryIntent,
                        refinePreviewId: message.retryRefinePreviewId || undefined,
                        taskKind: message.retryTaskKind === 'code' ? 'code' : 'query',
                        overrideModel: message.fallbackModel
                    };
                    const retryBtn = $('btnRetryFastModel');
                    if (retryBtn) {
                        setLocalizedText(retryBtn, 'Повторить на {model}', { model: message.fallbackModelLabel || message.fallbackModel });
                    }
                    hid('cockpitRetryBar', false);
                } else {
                    hideCockpitRetryBar();
                }
                if (message.code) {
                    const resolvedKind = message.taskKind === 'code' ? 'code' : 'query';
                    const badgeSpec = message.iteration > 1
                        ? { key: 'Черновик v{version}', params: { version: message.iteration } }
                        : (resolvedKind === 'code' ? 'Черновик BSL' : 'Черновик запроса');
                    showInCockpitStudio(message.code, badgeSpec, 'Проверьте по конфигурации', message);
                    cockpitRefineState = message.refinable && message.previewId && message.sourceCurrent !== false
                        ? { previewId: message.previewId, iteration: message.iteration || 1, taskKind: resolvedKind }
                        : null;
                    previousCockpitState = null;
                    syncCockpitRefineUI();
                    renderCockpitAuditRow(message.auditTotal, message.auditIssues);
                } else if (message.preservePrevious && previousCockpitState && previousCockpitState.code) {
                    showInCockpitStudio(
                        previousCockpitState.code,
                        previousCockpitState.badgeSpec,
                        previousCockpitState.metaText,
                        previousCockpitState.preview
                    );
                    previousCockpitState = null;
                    syncCockpitRefineUI();
                    renderCockpitAuditRow(null);
                } else {
                    clearCockpitOutput(true);
                }
            } else if (message.type === 'refactorResult') {
                $('refactorStatus').innerText = '';
                const box = $('refactorOutput');
                setElementVisible(box, true, 'block');
                if (message.error) {
                    box.innerText = message.error;
                    setElementVisible('refactorActions', false);
                    clearCockpitOutput();
                } else {
                    box.innerText = message.code;
                    setLocalizedText('refactorStatus', message.reason || '');
                    setElementVisible('refactorActions', Boolean(message.changed), 'flex');
                    if (message.changed) {
                        showInCockpitStudio(message.code, 'Вариант пакета подготовлен', 'Сравните результат и план запроса', message);
                        renderCockpitAuditRow(null);
                    }
                    else clearCockpitOutput();
                }
            } else if (message.type === 'batchResult') {
                const box = $('batchOutput');
                if (box) {
                    setElementVisible(box, true, 'block');
                    box.innerText = message.error || message.code || '';
                    setElementVisible('batchActions', Boolean(message.code), 'flex');
                }
                if (message.code) {
                    showInCockpitStudio(message.code, 'Шаблон контроля дефицита', 'Проверьте схему и параметры', message);
                    renderCockpitAuditRow(null);
                }
            } else if (message.type === 'extensionResult') {
                const box = $('extOutput');
                const isApplyableCode = Boolean(message.code && !message.reportOnly);
                setElementVisible(box, true, 'block');
                box.innerText = message.error || message.code || '';
                setElementVisible('extActions', isApplyableCode, 'flex');
                if (isApplyableCode) {
                    showInCockpitStudio(message.code, 'BSL-шаблон перехвата', '', message);
                    renderCockpitAuditRow(null);
                }
            } else if (message.type === 'formBtnResult') {
                const box = $('btnFormOutput');
                if (box) {
                    setElementVisible(box, true, 'block');
                    box.innerText = message.error || message.code || '';
                    setElementVisible('btnFormActions', Boolean(message.code), 'flex');
                }
            } else if (message.type === 'auditResult') {
                const container = $('auditOutputContainer');
                container.innerHTML = '';

                if (message.issues && message.issues.length) {
                    message.issues.forEach(iss => {
                        const card = document.createElement('div');
                        card.className = 'issue-card ' + (iss.severity || 'info');
                        const head = document.createElement('div');
                        head.className = 'issue-card-head';
                        const rule = document.createElement('span');
                        rule.className = 'badge ' + (iss.severity === 'error' ? 'badge-crit' : iss.severity === 'warning' ? 'badge-warn' : 'badge-info');
                        rule.textContent = iss.rule;
                        const line = document.createElement(message.canJump === false ? 'span' : 'button');
                        if (message.canJump !== false) line.type = 'button';
                        line.className = 'issue-link';
                        line.textContent = t('Строка {line}',{line:iss.line});
                        if (message.canJump !== false) line.addEventListener('click', () => jumpTo(iss.line));
                        head.append(rule, line);
                        const description = document.createElement('div');
                        description.className = 'issue-message';
                        description.textContent = iss.message;
                        const suggestion = document.createElement('div');
                        suggestion.className = 'issue-suggestion';
                        suggestion.textContent = t('Рекомендация: {suggestion}',{suggestion:iss.suggestion});
                        card.append(head, description, suggestion);
                        container.appendChild(card);
                    });
                } else {
                    const okBox = document.createElement('div');
                    okBox.className = 'code-box';
                    setLocalizedText(okBox, message.report || '✓ Замечаний не обнаружено!');
                    container.appendChild(okBox);
                }
            } else if (message.type === 'bddResult') {
                $('bddStatus').textContent = message.error || message.message || '';
                const box = $('bddOutput');
                setElementVisible(box, true, 'block');
                box.innerText = message.error || message.feature || '';
                setElementVisible('bddActions', Boolean(message.feature), 'flex');
            } else if (message.type === 'techLogResult') {
                $('techlogStatus').innerText = '';
                const box = $('techlogOutput');
                setElementVisible(box, true, 'block');
                box.innerText = message.report || '';
            } else if (message.type === 'metadataResult') {
                const box = $('metadataSummaryBox');
                const available = !message.error && message.objectsCount > 0;
                if (message.error || message.summary) {
                    box.innerText = message.error || message.summary;
                } else {
                    setLocalizedText(box, 'Обнаружено объектов: {count}', { count: message.objectsCount });
                }
                box.classList.toggle('empty-state-box', !available);
                const metaHeader = $('metadataHeaderLabel');
                if (message.error) {
                    setLocalizedText(metaHeader, 'Ошибка чтения метаданных');
                } else if (available) {
                    setLocalizedText(metaHeader, 'Метаданные: {count} объектов', { count: message.objectsCount });
                } else {
                    setLocalizedText(metaHeader, 'Метаданные не найдены');
                }
                $('metadataStatusDot').className = 'status-dot ' + (available ? 'online' : 'idle');
                if (Array.isArray(message.projectBspMethods)) updateProjectBspMethods(message.projectBspMethods);
            } else if (message.type === 'metadataSuggestions') {
                renderMentionMenu(message.items, message.tokenStart);
            } else if (message.type === 'sidecarStatus') {
                const ind = $('sidecarStatusIndicator');
                if (ind) {
                    ind.innerHTML = '';
                    const badge = document.createElement('span');
                    if (message.online) {
                        badge.className = 'badge badge-ok';
                        setLocalizedText(badge, 'Sidecar подключен · версия {version}', { version: message.info?.version || t('неизвестна') });
                        ind.appendChild(badge);
                    } else {
                        badge.className = 'badge badge-crit';
                        setLocalizedText(badge, 'Sidecar недоступен');
                        const detail = document.createElement('span');
                        detail.className = 'sidecar-status-detail';
                        setLocalizedText(detail, message.error || 'Запустите: python3 -m sidecar.main');
                        ind.append(badge, detail);
                    }
                }
            }
            updateContextActions(Boolean(currentEditorContext.isBsl));
        });
        // Register listeners before the handshake: the host may answer immediately.
        updateContextActions(false);
        const cockpitPromptEl = $('cockpitPromptInput');
        if (cockpitPromptEl) {
            cockpitPromptEl.addEventListener('input', autoResizeComposer);
            autoResizeComposer();
        }
        initDxCockpitControls();
        const deleteKeyEl = $('btnDeleteKey');
        if (deleteKeyEl) {
            deleteKeyEl.addEventListener('blur', () => {
                setTimeout(() => {
                    if (document.activeElement !== deleteKeyEl) resetDeleteKeyArm();
                }, 150);
            });
        }
        const autoModel = $('autocompleteModelSelector');
        autoModel.innerHTML = $('modelSelector').innerHTML;
        autoModel.value = '${autocompleteModel}';
        const mainModel = $('modelSelector');
        const cockpitModel = $('cockpitModelSelect');
        cockpitModel.innerHTML = mainModel.innerHTML;
        cockpitModel.value = mainModel.value;
        if (activeIsCustomEndpoint) {
            const initPid = '${activeProvider.id}';
            const initDef = providerDefaults[initPid] || [];
            syncCockpitModelsUi(true, '${escapeHtml(customReasoning)}', initDef[4] || []);
        }
        document.querySelectorAll('.model-info-wrap').forEach(wrap => {
            const btn = wrap.querySelector('.model-info-btn');
            wrap.addEventListener('mouseleave', () => {
                if (!btn || document.activeElement !== btn) wrap.classList.remove('is-dismissed');
            });
            if (btn) btn.addEventListener('blur', () => wrap.classList.remove('is-dismissed'));
        });
        applyTaskTimeoutUi(${initialTaskTimeoutMs});
        renderLanguageMenus();
        initUiLanguage();
        updateAutoModelHints();
        $('cockpitModelSelect').setAttribute('aria-label', t('Модель генерации запроса'));
        $('modelSelector').setAttribute('aria-label', t('Рабочая модель AI'));
        $('apiKeyInput').setAttribute('aria-label', t('API-ключ Norma'));
        pm({ type: 'webviewReady' });`);

        return `<!DOCTYPE html>
<html lang="${this._language}">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${styleSrcDirective}; script-src 'nonce-${cspNonce}'; img-src ${cspSource} data: https:;">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${translateText('Norma · Помощник 1С', this._language)}</title>
    ${styleHeadTag}
</head>
<body class="theme-espresso${!hasInitialAccess ? ' auth-splash-active' : ''}">
${bodyMarkup}
<script nonce="${cspNonce}">
${mainScript}
</script>
</body>
</html>`;
    }
}
