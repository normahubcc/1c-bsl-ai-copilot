import * as fs from 'node:fs';
import * as path from 'node:path';
import { BSPHelper } from '../../bspHelper';
import { workspaceTools } from '../../workspaceTools';
import { AI_PROVIDER_PRESETS } from '../config/providers';
import { MODEL_DISPLAY_LABELS } from '../config/models';
import { UI_LANGUAGES } from '../i18n/languages';
import { BSP_DESCRIPTIONS_EN } from '../i18n/bsp.en';
import { languageRuntimeScript } from '../../features/ui-language/ui/script';
import { authSplashRuntimeScript } from '../../features/onboarding/ui/authSplash';
import { dxCockpitScript } from '../../features/ai-task/ui/dxCockpitScript';
import { masterGuideScript } from '../../features/master-guide/ui/masterGuide';
import { providerSettingsScript } from '../../features/providers/ui/providerSettingsScript';
import { compactInlineScript } from './compact';
import { sha256Text } from '../lib/sha256';

const LANGUAGE_SEARCH_TOKENS: Readonly<Record<string, string>> = {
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

let cachedRawStaticScript: string | undefined;
let cachedResolvedStaticScript: string | undefined;
let cachedResolvedHash: string | undefined;

/** Build the pure static client script shared across all Webview renders (pre-minified at compile time). */
export function getStaticWebviewClientScript(): string {
    if (cachedRawStaticScript !== undefined) return cachedRawStaticScript;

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

    const workspaceToolsJson = JSON.stringify(workspaceTools).replace(/</g, '\\u003c');
    const providerDefaultsJson = JSON.stringify(
        Object.fromEntries(
            AI_PROVIDER_PRESETS.map(p => [
                p.id,
                [p.baseUrl, p.defaultReasoningModel, p.defaultAutocompleteModel, p.keyPlaceholder, p.id === 'normahub' ? [] : p.suggestedModels, p.shortLabel],
            ])
        )
    ).replace(/</g, '\\u003c');
    const normaModelLabelsJson = JSON.stringify(MODEL_DISPLAY_LABELS).replace(/</g, '\\u003c');
    const uiLangRowsJson = JSON.stringify(
        UI_LANGUAGES.map(m => [
            m.code,
            m.shortCode,
            m.nativeName,
            m.regionLabel,
            m.group === 'cis' ? 0 : 1,
            LANGUAGE_SEARCH_TOKENS[m.code] || '',
        ])
    ).replace(/</g, '\\u003c');

    cachedRawStaticScript = `
        ${languageRuntimeScript()}
        ${authSplashRuntimeScript()}
        ${dxCockpitScript()}
        ${masterGuideScript()}
        const providerDefaults = ${providerDefaultsJson};
        const normaModelLabels = ${normaModelLabelsJson};
        const uiLangRows = ${uiLangRowsJson};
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
                it.innerHTML = '<span class="lang-opt-badge">' + escapeWebviewHtml(sc) + '</span><span class="lang-opt-copy"><span class="lang-opt-name">' + escapeWebviewHtml(nat) + '</span><span class="lang-opt-region">' + escapeWebviewHtml(reg) + '</span></span><svg class="lang-opt-check" aria-hidden="true"><use href="#i-chk"/></svg>';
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
            if (message.roiStats) applyRoiStats(message.roiStats);
        }

        function applyRoiStats(stats) {
            if (!stats || typeof stats !== 'object') return;
            const map = {
                roiDlpTotal: stats.dlpRedactionsTotal,
                roiItsTotal: stats.itsIssuesCaughtTotal,
                roiDraftsApplied: stats.aiDraftsAppliedTotal,
                roiInlineAccepted: stats.inlineAcceptedTotal,
            };
            Object.entries(map).forEach(([id, val]) => {
                const el = $(id);
                if (el) el.textContent = String(Number(val) || 0);
            });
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
            'guide': '<circle cx="8" cy="8" r="6"/><polygon points="10.5 5.5 8.8 8.8 5.5 10.5 7.2 7.2 10.5 5.5"/>',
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
                section.innerHTML = '<h2>' + escapeWebviewHtml(t(group)) + '</h2>';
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
                    const modeBadge = tool.mode !== 'Локально' ? '<span class="' + modeClass + '">' + escapeWebviewHtml(t(tool.mode)) + '</span>' : '';
                    const iconPaths = toolIconsSvg[tool.id];
                    const iconSvg = iconPaths
                        ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + iconPaths + '</svg>'
                        : escapeWebviewHtml(tool.symbol);
                    card.innerHTML = '<span class="catalog-symbol" aria-hidden="true">' + iconSvg + '</span><span class="catalog-card-copy"><strong>' + escapeWebviewHtml(t(tool.name)) + '</strong><small>' + escapeWebviewHtml(t(tool.description)) + '</small></span>' + modeBadge;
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
            if (!el) return 'query';
            return el.value === 'code' ? 'code' : (el.value === 'passport' ? 'passport' : 'query');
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
                const btnKey = refining
                    ? 'Уточнить черновик'
                    : (taskKind === 'code' ? 'Сформировать код' : (taskKind === 'passport' ? 'Сформировать паспорт' : 'Сформировать запрос'));
                btnSpan.dataset.i18n = btnKey;
                btnSpan.textContent = t(btnKey);
            }
            const input = $('cockpitPromptInput');
            if (input) {
                const phKey = refining
                    ? 'Например: добавь отбор по организации и группировку по складу'
                    : (taskKind === 'code'
                        ? 'Например: напиши экспортную серверную процедуру расчёта суммы с НДС'
                        : (taskKind === 'passport'
                            ? 'Например: опиши назначение, регистры движений и риски этого модуля'
                            : 'Например: остатки товаров на дату документа по складам и организации'));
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
            const selfHealAction = $('btnSelfHealQuery');
            if (selfHealAction) {
                const canSelfHeal = !isStreaming && Boolean(currentCockpitPreview.previewId) && currentCockpitPreview.taskKind !== 'code' && currentCockpitPreview.taskKind !== 'passport';
                selfHealAction.hidden = !canSelfHeal;
                selfHealAction.disabled = isStreaming || currentCockpitPreview.sourceCurrent === false;
            }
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
            const selfHealAction = $('btnSelfHealQuery');
            if (selfHealAction) selfHealAction.hidden = true;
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
                        : (activeKind === 'code' ? 'Черновик BSL' : (activeKind === 'passport' ? 'Бизнес-паспорт модуля' : 'Черновик запроса')),
                    metaText: 'Проверьте по конфигурации',
                    preview: currentCockpitPreview
                };
                cockpitPhaseSpec = { key: 'Дорабатываем черновик…', params: null };
                pm({ type: 'generateQuery', intent: promptText, refinePreviewId: cockpitRefineState.previewId, taskKind: activeKind });
            } else {
                previousCockpitState = null;
                cockpitPhaseSpec = {
                    key: taskKind === 'code'
                        ? 'Генерируем BSL-код по стандартам 1С…'
                        : (taskKind === 'passport' ? 'Составляем бизнес-паспорт модуля…' : 'Формируем пакет запроса по стандартам ИТС…'),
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
                case 'selfHealQuery':
                    if (currentCockpitCode) {
                        pm({ type: 'selfHealQuery', previewId: currentCockpitPreview.previewId, code: currentCockpitCode });
                    }
                    break;
                case 'openQueryValidation': openQueryValidation(); break;
                case 'fixCockpitAudit': fixCockpitAudit(); break;
                case 'insertMentionAt': insertMentionAt(); break;
                case 'openDraftHistory': pm({ type: 'openDraftHistory' }); break;
                case 'clearToolSearch': clearToolSearch(); break;
                case 'clearBspSearch': clearBspSearch(); break;
                case 'refactorQuery': refactorQuery(); break;
                case 'inspectQueryOrSkd': inspectQueryOrSkd(); break;
                case 'generateSkdFromQuery':
                    setElementVisible('refactorOutput', false);
                    setElementVisible('refactorActions', false);
                    setLocalizedText('refactorStatus', 'Генерация XML СКД...');
                    pm({ type: 'generateSkdFromQuery', rawQuery: $('refactorInput')?.value || '' });
                    break;
                case 'generateBatch': generateBatch(); break;
                case 'setBspSubsystem': setBspSubsystem(target.dataset.subsystem || '', target); break;
                case 'insertBspSnippet': insertBspSnippet(target.dataset.code || ''); break;
                case 'copySnippet': copySnippet(target.dataset.code || ''); break;
                case 'generateExt': generateExt(); break;
                case 'checkCfeUpgrade': pm({ type: 'checkCfeUpgrade', threeWay: target.dataset.threeWay === 'true' }); break;
                case 'auditCfeProjectUpgrade': pm({ type: 'auditCfeProjectUpgrade', threeWay: target.dataset.threeWay === 'true' }); break;
                case 'generateFormBtn': generateFormBtn(); break;
                case 'auditActiveFile': auditActiveFile(); break;
                case 'reviewGitDiff': pm({ type: 'reviewGitDiff', useAi: false }); break;
                case 'reviewGitDiffAi': pm({ type: 'reviewGitDiff', useAi: true }); break;
                case 'generatePassport': pm({ type: 'generatePassport', code: $('auditSnippetInput')?.value || '' }); break;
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
                case 'generateYaxunit': pm({ type: 'generateYaxunit', code: currentEditorContext.selectedText || '' }); break;
                case 'analyzeTechLog': analyzeTechLog(); break;
                case 'analyzeTechLogFile': pm({ type: 'analyzeTechLogFile', mode: target.dataset.mode || '' }); break;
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
                case 'resetRoiStats': pm({ type: 'resetRoiStats' }); break;
                case 'dlpLoadSample': {
                    const box = $('dlpSandboxInput');
                    const sample = 'Соединение = Новый HTTPСоединение("api.corp.local", 443, "bot", "SecretPass#99");' + NL + 'СтрокаПодключения = "Pwd=Qwerty!123;Server=10.10.1.5";' + NL + 'ИНН = "7707083893";';
                    if (box) box.value = sample;
                    pm({ type: 'previewDlpSandbox', sampleText: sample });
                    break;
                }
                case 'dlpRunPreview':
                    pm({ type: 'previewDlpSandbox', sampleText: $('dlpSandboxInput')?.value || '' });
                    break;
                case 'guideGoStep': openMasterGuideStep(target.dataset.step); break;
                case 'guidePrevStep': openMasterGuideStep(currentGuideStep - 1); break;
                case 'guideNextStep': openMasterGuideStep(currentGuideStep + 1); break;
                case 'guideJumpTool': selectSubTool(target.dataset.jumpTool || 'audit', { returnTo: 'guide' }); break;
                case 'guideRunDemo':
                    showGuideDemoResult('Выполняем пример…', '...');
                    pm({ type: 'guideRunDemo', demo: target.dataset.demo || 'audit' });
                    break;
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
            } else if ((event.key === 'Enter' || event.key === ' ') && document.activeElement?.getAttribute?.('role') === 'button' && document.activeElement?.dataset?.action && document.activeElement.dataset.action !== 'insertMentionAt') {
                event.preventDefault();
                document.activeElement.click();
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
                if (message.taskMode === 'code' || message.taskMode === 'query' || message.taskMode === 'passport') {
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
                qa('#refactorOutput, #batchOutput, #extOutput, #btnFormOutput').forEach(box => {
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
                        taskKind: message.retryTaskKind === 'code' ? 'code' : (message.retryTaskKind === 'passport' ? 'passport' : 'query'),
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
                    const resolvedKind = message.taskKind === 'code' ? 'code' : (message.taskKind === 'passport' ? 'passport' : 'query');
                    const badgeSpec = message.iteration > 1
                        ? { key: 'Черновик v{version}', params: { version: message.iteration } }
                        : (resolvedKind === 'code' ? 'Черновик BSL' : (resolvedKind === 'passport' ? 'Бизнес-паспорт модуля' : 'Черновик запроса'));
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
            } else if (message.type === 'roiStatsUpdated') {
                if (message.roiStats) applyRoiStats(message.roiStats);
            } else if (message.type === 'dlpSandboxResult') {
                const badgeEl = $('dlpSandboxResultBadge');
                const outEl = $('dlpSandboxOutput');
                if (badgeEl) {
                    setLocalizedText(badgeEl, 'Скрыто секретов/ПДн: {count}', { count: message.totalRedactions || 0 });
                }
                if (outEl) {
                    outEl.textContent = message.scrubbedText || '';
                    setElementVisible(outEl, true, 'block');
                }
            } else if (message.type === 'guideDemoResult') {
                showGuideDemoResult(message.titleKey || 'Результат примера', message.report || message.error || '');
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
        autoModel.value = __normaInit.autocompleteModel;
        const mainModel = $('modelSelector');
        const cockpitModel = $('cockpitModelSelect');
        cockpitModel.innerHTML = mainModel.innerHTML;
        cockpitModel.value = mainModel.value;
        if (activeIsCustomEndpoint) {
            const initPid = __normaInit.activeProviderId;
            const initDef = providerDefaults[initPid] || [];
            syncCockpitModelsUi(true, __normaInit.customReasoning, initDef[4] || []);
        }
        document.querySelectorAll('.model-info-wrap').forEach(wrap => {
            const btn = wrap.querySelector('.model-info-btn');
            wrap.addEventListener('mouseleave', () => {
                if (!btn || document.activeElement !== btn) wrap.classList.remove('is-dismissed');
            });
            if (btn) btn.addEventListener('blur', () => wrap.classList.remove('is-dismissed'));
        });
        applyTaskTimeoutUi(__normaInit.taskTimeoutMs);
        applyRoiStats(__normaInit.roiStats);
        renderLanguageMenus();
        initUiLanguage();
        openMasterGuideStep(1);
        updateAutoModelHints();
        $('cockpitModelSelect').setAttribute('aria-label', t('Модель генерации запроса'));
        $('modelSelector').setAttribute('aria-label', t('Рабочая модель AI'));
        $('apiKeyInput').setAttribute('aria-label', t('API-ключ Norma'));
        pm({ type: 'webviewReady' });
    `;
    return cachedRawStaticScript;
}

/** Resolve pre-minified static script when its SHA-256 header matches, or compact synchronously as fallback. */
export function resolveWebviewClientScript(): string {
    const raw = getStaticWebviewClientScript();
    const expectedHash = sha256Text(raw);
    if (cachedResolvedStaticScript !== undefined && cachedResolvedHash === expectedHash) {
        return cachedResolvedStaticScript;
    }
    const header = `/*sha256:${expectedHash}*/\n`;
    const candidates = [
        path.join(__dirname, 'webview-static.min.js'),
        path.join(__dirname, '..', 'dist', 'webview-static.min.js'),
        path.join(__dirname, '..', '..', '..', 'dist', 'webview-static.min.js'),
    ];
    for (const candidate of candidates) {
        try {
            if (!fs.existsSync(candidate)) continue;
            const content = fs.readFileSync(candidate, 'utf8');
            if (content.startsWith(header)) {
                cachedResolvedStaticScript = content.slice(header.length);
                cachedResolvedHash = expectedHash;
                return cachedResolvedStaticScript;
            }
        } catch {
            // Fall through to synchronous compactInlineScript fallback.
        }
    }
    cachedResolvedStaticScript = compactInlineScript(raw);
    cachedResolvedHash = expectedHash;
    return cachedResolvedStaticScript;
}
