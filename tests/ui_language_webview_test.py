"""All 14 Tier 1 1C locales: header picker UI, state/code integrity, non-Cyrillic hygiene and responsive layouts."""
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
HTML = Path(os.getenv('WEBVIEW_TEST_HTML', str(Path(tempfile.gettempdir()) / '1c-copilot-webview-test.html')))
OUT = Path(os.getenv('UI_LANGUAGE_EVIDENCE', '/tmp/1c-copilot-language'))
OUT.mkdir(parents=True, exist_ok=True)

ALL_TIERS = ['ru', 'kk', 'be', 'uk', 'uz', 'ky', 'az', 'hy', 'ka', 'ro', 'en', 'de', 'pl', 'vi']
NON_CYRILLIC_LOCALES = ['en', 'uz', 'az', 'hy', 'ka', 'ro', 'de', 'pl', 'vi']
CIS_CYRILLIC_LOCALES = ['kk', 'be', 'uk', 'ky']
EXPECTED_CODES = {code: code.upper() for code in ALL_TIERS}


def load_host_catalogues() -> dict:
    raw = subprocess.run(
        [
            'node',
            '-e',
            "const {UI_LANGUAGE_CODES}=require('./out/shared/i18n/languages');const {getWebviewCatalogue}=require('./out/shared/i18n/locales');const m={};for(const c of UI_LANGUAGE_CODES)m[c]=getWebviewCatalogue(c);process.stdout.write(JSON.stringify(m));",
        ],
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=True,
    ).stdout
    return json.loads(raw)


def run():
    host_catalogues = load_host_catalogues()
    catalogues_js = json.dumps(host_catalogues, ensure_ascii=False).replace('<', '\\u003c')

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True, args=['--no-sandbox','--disable-dev-shm-usage'])
        context = browser.new_context(viewport={'width':320,'height':850})
        context.add_init_script(f"""
          window.__messages=[];window.__state={{draftMarker:'preserve-me'}};
          window.__hostCatalogues={catalogues_js};
          window.acquireVsCodeApi=()=>({{
            postMessage:m=>{{
              __messages.push(m);
              if(m&&m.type==='setUiLanguage'&&Object.prototype.hasOwnProperty.call(__hostCatalogues,m.language)){{
                window.dispatchEvent(new MessageEvent('message',{{data:{{type:'uiLanguageChanged',language:m.language,catalogue:__hostCatalogues[m.language]}}}}));
              }}
            }},
            getState:()=>__state,
            setState:s=>{{window.__state=s;}}
          }});
        """)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(HTML.as_uri())

        # Header picker geometry & all 14 options
        option_values = page.locator('#uiLanguageSelector option').evaluate_all('els => els.map(e => e.value)')
        assert option_values == ALL_TIERS, option_values
        assert page.locator('#uiLanguageSelector').is_visible()
        page.set_viewport_size({'width': 380, 'height': 850})
        picker_box_380 = page.locator('#uiLanguagePicker').bounding_box()
        assert abs(picker_box_380['height'] - 28) <= 0.5 and picker_box_380['width'] <= 78, picker_box_380
        page.set_viewport_size({'width': 220, 'height': 850})
        picker_box_220 = page.locator('#uiLanguagePicker').bounding_box()
        assert abs(picker_box_220['height'] - 28) <= 0.5 and picker_box_220['width'] <= 54, picker_box_220

        # Custom language menu interaction, search filter, and Escape/clipping checks (380px & 220px)
        for vp_w in (220, 380):
            page.set_viewport_size({'width': vp_w, 'height': 850})
            page.locator('#uiLanguageSelector').click()
            expect(page.locator('#uiLanguageMenu')).to_be_visible()
            assert 'open' in (page.locator('#uiLanguagePicker').get_attribute('class') or '')
            menu_box = page.locator('#uiLanguageMenu').bounding_box()
            assert menu_box['x'] >= 0 and menu_box['x'] + menu_box['width'] <= vp_w + 1, (vp_w, menu_box)
            assert page.locator('#uiLanguageListbox .lang-menu-option').count() == 14
            page.keyboard.press('Escape')
            expect(page.locator('#uiLanguageMenu')).to_be_hidden()

        page.set_viewport_size({'width': 320, 'height': 850})
        page.locator('#uiLanguageSelector').click()
        expect(page.locator('#uiLanguageMenu')).to_be_visible()
        page.fill('#uiLanguageSearch', 'kaz')
        visible_opts = page.locator('#uiLanguageListbox .lang-menu-option:not(.is-hidden)')
        expect(visible_opts).to_have_count(1)
        expect(visible_opts.first).to_have_attribute('data-lang', 'kk')
        visible_opts.first.click()
        expect(page.locator('#uiLanguageMenu')).to_be_hidden()
        expect(page.locator('html')).to_have_attribute('lang', 'kk')
        expect(page.locator('#uiLanguageCode')).to_have_text('KK')

        page.select_option('#uiLanguageSelector', 'en')
        expect(page.locator('html')).to_have_attribute('lang', 'en')
        expect(page.locator('#uiLanguageCode')).to_have_text('EN')
        expect(page.locator('#cat-btn-ai')).to_have_text('AI assistant')
        expect(page.locator('#btnSendCockpitPrompt')).to_contain_text('Generate query')
        assert page.evaluate('__state.draftMarker') == 'preserve-me'
        assert page.evaluate('__messages.filter(m=>m.type==="setUiLanguage").at(-1).language') == 'en'
        expect(page.locator('#uiLanguageSelector')).to_have_accessible_name('Panel language')
        expect(page.locator('#apiKeyInput')).to_have_attribute('placeholder', 'Paste your nr_hub_… key')
        expect(page.locator('#batchDimensions')).to_have_attribute('placeholder', 'Example: Номенклатура, Склад')

        page.fill('#cockpitPromptInput', 'Keep my draft: Документ.Заказ')
        code = 'Сообщить("Сохранить ключ");\n// Пользовательский код: Подключение'
        page.evaluate("m=>window.dispatchEvent(new MessageEvent('message',{data:m}))", {'type':'queryResult','code':code,'previewId':'translation-test','targetName':'Module.bsl','comparisonAvailable':True,'reviewAvailable':True,'sourceCurrent':True})
        expect(page.locator('#queryValidation')).to_have_text('Validate result')
        expect(page.locator('#reviewPreview')).to_have_text('Review changes')
        page.screenshot(path=str(OUT / 'en-home.png'), full_page=True)

        for language in ['ru', 'kk', 'uz', 'hy', 'ka', 'de', 'vi', 'en']:
            page.select_option('#uiLanguageSelector', language)
            expect(page.locator('#uiLanguageCode')).to_have_text(EXPECTED_CODES[language])
            expect(page.locator('#cockpitPromptInput')).to_have_value('Keep my draft: Документ.Заказ')
            assert page.locator('#cockpitCodePre').inner_text() == code
            assert page.locator('#cockpitOutputStudio').is_visible()
            assert page.evaluate('currentCockpitCode') == code

        page.select_option('#uiLanguageSelector', 'en')
        page.locator('button[data-action="copyCockpitCode"]').click()
        assert page.evaluate('__messages.filter(m=>m.type==="copyToClipboard").at(-1).text') == code

        warning = 'The source context changed. You can open or copy the draft; generate it again before applying.'
        page.evaluate("m=>window.dispatchEvent(new MessageEvent('message',{data:m}))", {
            'type': 'queryResult', 'code': code, 'previewId': 'stale-en', 'targetName': 'Module.bsl',
            'sourceCurrent': False, 'comparisonAvailable': True, 'message': warning})
        expect(page.locator('button[data-action="insertCockpitCode"]')).to_be_disabled()
        expect(page.locator('#cockpitTarget')).to_have_text(warning)
        expect(page.locator('#cockpitPromptStatus')).to_have_text(warning)
        page.locator('button[data-action="copyCockpitCode"]').click()

        # P0-8: Sidecar offline indicator & BSL pluralization round-trip without Cyrillic leakage
        page.evaluate("m=>window.dispatchEvent(new MessageEvent('message',{data:m}))", {
            'type': 'sidecarStatus', 'online': False, 'error': 'Sidecar недоступен на 127.0.0.1:18833.'})
        sidecar_en = page.locator('#sidecarStatusIndicator').inner_text()
        assert 'Sidecar unavailable' in sidecar_en
        assert not re.search(r'[А-Яа-яЁё]', sidecar_en), f'Cyrillic leak in EN sidecar status: {sidecar_en}'

        page.evaluate("m=>window.dispatchEvent(new MessageEvent('message',{data:m}))", {
            'type': 'queryResult', 'code': 'А = 1;', 'previewId': 'p1', 'targetName': 'Module.bsl',
            'sourceCurrent': True, 'comparisonAvailable': False, 'message': 'Готово. Проверьте результат перед вставкой.'})
        expect(page.locator('#cockpitMeta')).to_contain_text('1 line of BSL')

        page.select_option('#uiLanguageSelector', 'de')
        sidecar_de = page.locator('#sidecarStatusIndicator').inner_text()
        assert 'Sidecar nicht erreichbar' in sidecar_de
        assert not re.search(r'[А-Яа-яЁё]', sidecar_de), f'Cyrillic leak in DE sidecar status: {sidecar_de}'
        expect(page.locator('#cockpitMeta')).to_contain_text('1 Zeile BSL')

        page.select_option('#uiLanguageSelector', 'ru')
        expect(page.locator('#cockpitMeta')).to_contain_text('1 строка BSL')
        expect(page.locator('#sidecarStatusIndicator')).to_contain_text('Sidecar недоступен')
        page.select_option('#uiLanguageSelector', 'en')
        assert page.evaluate('__messages.filter(m=>m.type==="copyToClipboard").at(-1).text') == code

        page.evaluate("selectSubTool('tools')")
        page.fill('#toolSearch', 'shortage')
        expect(page.locator('.catalog-card')).to_have_count(1)
        expect(page.locator('.catalog-card strong')).to_have_text('Stock shortage query')
        page.fill('#toolSearch', '')
        expect(page.locator('.catalog-card')).to_have_count(10)
        page.screenshot(path=str(OUT / 'en-catalogue.png'), full_page=True)
        page.evaluate("selectSubTool('bsp')")
        page.fill('#bspSearchInput', 'attribute')
        assert page.locator('.bsp-item').count() > 0
        assert 'attribute' in page.locator('.bsp-desc').first.inner_text().lower()
        assert page.locator('.bsp-method-name').first.inner_text().endswith('()')
        page.fill('#bspSearchInput', '')
        page.select_option('#uiLanguageSelector', 'ru')
        assert page.locator('.bsp-desc').first.inner_text().startswith('Получает')

        # Verify zero Russian Cyrillic leaks across ALL 9 non-Cyrillic Tier 1 locales on all 12 panels
        all_leftovers = {}
        for language in NON_CYRILLIC_LOCALES:
            page.select_option('#uiLanguageSelector', language)
            leftovers = {}
            for tool in ['ai-overview', 'guide', 'tools', 'queries-refactor', 'queries-batch', 'bsp', 'extensions', 'audit', 'bdd', 'techlog', 'metadata', 'sidecar', 'settings']:
                page.evaluate('tool=>selectSubTool(tool)', tool)
                if tool == 'settings':
                    page.evaluate('() => { document.getElementById("settingsAdvancedDetails").open = true; document.getElementById("settingsLegalDetails").open = true; document.getElementById("settingsRoiDlpDetails").open = true; }')
                if tool == 'guide':
                    step_leaks = []
                    for step_idx in (1, 2, 3, 4, 5):
                        page.evaluate('s => openMasterGuideStep(s)', step_idx)
                        step_leaks.extend(page.evaluate("""() => {
                            const root=document.querySelector('.tab-panel.active');const nodes=[];
                            const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
                            while(n=walker.nextNode()) {
                              if(n.parentElement.closest('code,pre,textarea,.code-box,.bsp-method-name,.bsp-module-tag b,[data-i18n-preserve]'))continue;
                              const presentation=n.nodeValue.replace(/&(?:Вместо|Перед|После)|ПриСозданииНаСервере/g,'');
                              if(n.parentElement.getClientRects().length && /[А-Яа-яЁё]/.test(presentation))nodes.push(n.nodeValue.trim());
                            }
                            return nodes.filter(Boolean);
                        }"""))
                    leftovers[tool] = sorted(set(step_leaks))
                else:
                    leftovers[tool] = page.evaluate("""() => {
                        const root=document.querySelector('.tab-panel.active');const nodes=[];
                        const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
                        while(n=walker.nextNode()) {
                          if(n.parentElement.closest('code,pre,textarea,.code-box,.bsp-method-name,.bsp-module-tag b,[data-i18n-preserve]'))continue;
                          const presentation=n.nodeValue.replace(/&(?:Вместо|Перед|После)|ПриСозданииНаСервере/g,'');
                          if(n.parentElement.getClientRects().length && /[А-Яа-яЁё]/.test(presentation))nodes.push(n.nodeValue.trim());
                        }
                        return [...new Set(nodes.filter(Boolean))];
                    }""")
                assert page.locator('#uiLanguageSelector').is_visible()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), (language, tool)
            if any(leftovers.values()):
                all_leftovers[language] = leftovers
        (OUT / 'remaining-cyrillic.json').write_text(json.dumps(all_leftovers, ensure_ascii=False, indent=2))
        assert not all_leftovers, all_leftovers

        # Verify CIS Cyrillic locales genuinely translate primary UI away from Russian
        page.select_option('#uiLanguageSelector', 'ru')
        ru_labels = {
            'ai': page.locator('#cat-btn-ai').inner_text(),
            'tools': page.locator('#cat-btn-tools').inner_text(),
            'settings': page.locator('#cat-btn-settings').inner_text(),
            'send': page.locator('#btnSendCockpitPrompt').inner_text(),
        }
        for language in CIS_CYRILLIC_LOCALES:
            page.select_option('#uiLanguageSelector', language)
            expect(page.locator('#uiLanguageCode')).to_have_text(EXPECTED_CODES[language])
            cur_labels = {
                'ai': page.locator('#cat-btn-ai').inner_text(),
                'tools': page.locator('#cat-btn-tools').inner_text(),
                'settings': page.locator('#cat-btn-settings').inner_text(),
                'send': page.locator('#btnSendCockpitPrompt').inner_text(),
            }
            assert cur_labels['send'] != ru_labels['send'] and cur_labels['tools'] != ru_labels['tools'], (language, cur_labels, ru_labels)

        page.select_option('#uiLanguageSelector', 'en')
        page.evaluate("selectSubTool('settings')")
        page.screenshot(path=str(OUT / 'en-settings.png'), full_page=True)

        # Full RU/EN layout matrix (364 cases) + multi-viewport sweep across all 12 new Tier 1 locales
        layout_cases = 0
        for language in ['ru', 'en']:
            page.select_option('#uiLanguageSelector', language)
            for theme in ['espresso', 'warm-sand']:
                page.evaluate('theme=>applyTheme(theme)', theme)
                for width in [220, 250, 280, 320, 360, 480, 800]:
                    page.set_viewport_size({'width': width, 'height': 650})
                    for tool in ['ai-overview', 'guide', 'tools', 'queries-gen', 'queries-refactor', 'queries-batch', 'bsp', 'extensions', 'audit', 'bdd', 'techlog', 'metadata', 'sidecar', 'settings']:
                        page.evaluate('tool=>selectSubTool(tool)', tool)
                        page.wait_for_timeout(30)
                        clipped = page.evaluate("""() => [...document.querySelectorAll('button,input,select,textarea,.card,.top-navbar,.lang-picker')]
                            .filter(e=>e.getClientRects().length && !e.closest('[style*="display:none"],[style*="display: none"]'))
                            .map(e=>({id:e.id||e.className,rect:e.getBoundingClientRect()}))
                            .filter(e=>e.rect.right>innerWidth+1 || e.rect.left < -1)
                            .map(e=>({id:e.id,left:e.rect.left,right:e.rect.right}))""")
                        assert not clipped, (language, theme, width, tool, clipped)
                        layout_cases += 1

        tier1_sweep = 0
        for language in [c for c in ALL_TIERS if c not in ('ru', 'en')]:
            page.select_option('#uiLanguageSelector', language)
            for theme in ['espresso', 'warm-sand']:
                page.evaluate('theme=>applyTheme(theme)', theme)
                for width in [220, 280, 380, 800]:
                    page.set_viewport_size({'width': width, 'height': 700})
                    for tool in ['ai-overview', 'guide', 'tools', 'settings', 'audit', 'extensions']:
                        page.evaluate('tool=>selectSubTool(tool)', tool)
                        page.wait_for_timeout(20)
                        clipped = page.evaluate("""() => [...document.querySelectorAll('button,input,select,textarea,.card,.top-navbar,.lang-picker')]
                            .filter(e=>e.getClientRects().length && !e.closest('[style*="display:none"],[style*="display: none"]'))
                            .map(e=>({id:e.id||e.className,rect:e.getBoundingClientRect()}))
                            .filter(e=>e.rect.right>innerWidth+1 || e.rect.left < -1)
                            .map(e=>({id:e.id,left:e.rect.left,right:e.rect.right}))""")
                        assert not clipped, (language, theme, width, tool, clipped)
                        tier1_sweep += 1

        page.evaluate("m=>window.dispatchEvent(new MessageEvent('message',{data:m}))", {'type': 'uiLanguageChanged', 'language': 'ru', 'error': 'Не удалось сохранить язык интерфейса.'})
        expect(page.locator('html')).to_have_attribute('lang', 'ru')
        expect(page.locator('#uiLanguageCode')).to_have_text('RU')
        expect(page.locator('#cat-btn-ai')).to_have_text('ИИ-помощник')
        expect(page.locator('#btnSendCockpitPrompt')).to_contain_text('Сформировать запрос')
        assert not errors, errors
        print(f'14 Tier 1 Locales Webview: header picker geometry, non-Cyrillic hygiene (9 locales), CIS translations (4 locales), draft/copy integrity, rollback, {layout_cases} RU/EN cases and {tier1_sweep} Tier 1 layout cases passed.')
        browser.close()


if __name__ == '__main__':
    run()
