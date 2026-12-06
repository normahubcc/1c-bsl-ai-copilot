/** Client-side Webview script fragment for provider preset switching and cockpit model sync. */
export function providerSettingsScript(): string {
    return `
        function inferProviderId(url) {
            const u = String(url || '').toLowerCase();
            if (!u || u.includes('api.normahub.cc')) return 'normahub';
            if (u.includes(':11434')) return 'ollama';
            if (u.includes(':1234')) return 'lmstudio';
            for (const [k, d] of Object.entries(providerDefaults)) {
                if (d[0]) { const h = (d[0].split('://')[1] || d[0]).split('/')[0]; if (h && u.includes(h)) return k; }
            }
            return 'custom';
        }
        function syncCockpitModelsUi(isCustom, activeReasoning, suggestedList) {
            const cockpitSel = $('cockpitModelSelect'), mainSel = $('modelSelector');
            const infoBtn = $('cockpitModelInfoBtn');
            const infoWrap = infoBtn?.closest?.('.model-info-wrap');
            if (infoBtn) infoBtn.classList.toggle('is-hidden', Boolean(isCustom));
            if (infoWrap && isCustom) {
                infoWrap.classList.remove('is-open');
                if (infoBtn) infoBtn.setAttribute('aria-expanded', 'false');
            }
            if (!cockpitSel || !mainSel) return;
            if (!isCustom) {
                if (activeIsCustomEndpoint) cockpitSel.innerHTML = mainSel.innerHTML;
                cockpitSel.value = mainSel.value; activeIsCustomEndpoint = false; return;
            }
            activeIsCustomEndpoint = true;
            const seen = new Set(); cockpitSel.innerHTML = '';
            for (const m of [activeReasoning, ...(Array.isArray(suggestedList) ? suggestedList : [])]) {
                const v = String(m || '').trim();
                if (!v || seen.has(v)) continue;
                seen.add(v);
                const o = document.createElement('option'); o.value = v; o.textContent = v; cockpitSel.appendChild(o);
            }
            if (activeReasoning) cockpitSel.value = activeReasoning;
        }
        function changeProviderPreset() {
            const pid = $('providerPresetSelect')?.value || 'normahub', def = providerDefaults[pid] || [];
            const urlEl = $('providerBaseUrlInput'), rEl = $('customReasoningInput'), aEl = $('customAutocompleteInput'), keyEl = $('apiKeyInput');
            if (pid === 'custom') {
                hid('providerEndpointBox', false); hid('normahubModelsBox', true); hid('customModelsBox', false); hid('btnOpenBilling', true);
                if (keyEl) { delete keyEl.dataset.i18nPlaceholder; keyEl.placeholder = def[3] || 'sk-...'; }
                if (urlEl) {
                    const cur = urlEl.value.trim();
                    if (!cur || Object.values(providerDefaults).some(d => d[0] && d[0] === cur)) urlEl.value = '';
                    try { urlEl.focus(); } catch (_) {}
                }
                return;
            }
            if (urlEl && def[0]) urlEl.value = def[0];
            if (rEl && def[1]) rEl.value = def[1];
            if (aEl && def[2]) aEl.value = def[2];
            pm({ type: 'selectProvider', providerId: pid, baseUrl: def[0] || '', customReasoningModel: def[1] || '', customAutocompleteModel: def[2] || '' });
        }
        function saveProviderConfig() {
            const pid = $('providerPresetSelect')?.value || 'custom', baseUrl = ($('providerBaseUrlInput')?.value || '').trim();
            if (!baseUrl) { showToast(t('URL шлюза OpenAI API:')); $('providerBaseUrlInput')?.focus(); return; }
            pm({ type: 'selectProvider', providerId: pid, baseUrl, customReasoningModel: ($('customReasoningInput')?.value || '').trim(), customAutocompleteModel: ($('customAutocompleteInput')?.value || '').trim() });
        }
        function saveProviderModels() {
            pm({ type: 'saveProviderModels', reasoningModel: ($('customReasoningInput')?.value || '').trim(), autocompleteModel: ($('customAutocompleteInput')?.value || '').trim() });
        }
        function showSettingsKeyMismatch(message) {
            const box = $('settingsKeyMismatchBox');
            const textEl = $('settingsKeyMismatchText');
            const actionsEl = $('settingsKeyMismatchActions');
            if (!box || !textEl || !actionsEl) return;
            const errText = message && message.message ? String(message.message) : '';
            if (!errText) {
                textEl.textContent = '';
                actionsEl.innerHTML = '';
                hid(box, true);
                return;
            }
            textEl.textContent = errText;
            actionsEl.innerHTML = '';
            const keyVal = ($('apiKeyInput')?.value || '').trim();
            const suggested = Array.isArray(message.suggested) ? message.suggested : [];
            if (keyVal && suggested.length > 0) {
                for (const pid of suggested) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'settings-key-mismatch-btn';
                    const label = (providerDefaults[pid] && providerDefaults[pid][5]) || pid;
                    btn.textContent = t('Подключить как {provider}', { provider: label });
                    btn.addEventListener('click', () => {
                        hid(box, true);
                        pm({ type: 'saveProviderKey', providerId: pid, value: keyVal });
                    });
                    actionsEl.appendChild(btn);
                }
            }
            hid(box, false);
        }
    `;
}
