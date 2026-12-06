"""Verify production Webview UI using a controlled host bridge, without preview demos."""
import json
from pathlib import Path
import os
import subprocess
import tempfile
from playwright.sync_api import sync_playwright, expect

HTML = Path(os.getenv("WEBVIEW_TEST_HTML", str(Path(tempfile.gettempdir()) / "1c-copilot-webview-test.html")))
TOOLS = ["ai-overview", "guide", "tools", "queries-gen", "queries-refactor", "queries-batch", "bsp",
         "extensions", "audit", "bdd", "techlog", "metadata", "sidecar", "settings"]


def run_regression():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH", "/usr/bin/google-chrome"), headless=True,
                                    args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": 360, "height": 750})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
        page.add_init_script("""
            localStorage.clear();
            window.__messages = [];
            window.__state = {};
            window.acquireVsCodeApi = () => ({
                postMessage: message => window.__messages.push(message),
                getState: () => window.__state,
                setState: state => window.__state = state
            });
        """)
        page.goto(HTML.as_uri())
        for obsolete in ("#welcomeModal", "#quickStartBox", "#workspaceHero", ".killer-actions-grid", ".hotkeys-footer", "#toolSelector", "#tabNavSelector", "#tab-queries"):
            assert page.locator(obsolete).count() == 0, f"Phase 1 bloat selector still present: {obsolete}"
        assert page.evaluate("__messages.some(m => m.type === 'webviewReady')")
        page.evaluate("selectSubTool('settings')")
        page.locator("#settingsLegalDetails > summary").click()
        for link in ['privacy', 'terms', 'pricing', 'support']:
            page.locator(f"button[data-action='openProductLink'][data-link='{link}']").click()
            assert page.evaluate("__messages.at(-1)") == {'type': 'openProductLink', 'link': link}
        page.evaluate("m => window.dispatchEvent(new MessageEvent('message', {data:m}))", {'type': 'taskProgress', 'message': 'Последний повтор; обе попытки могут тарифицироваться.'})
        expect(page.locator('#cockpitPromptStatus')).to_have_text('Последний повтор; обе попытки могут тарифицироваться.')
        assert "show" not in (page.locator("#toast").get_attribute("class") or ""), "taskProgress must not duplicate toast"
        page.evaluate("selectSubTool('ai-overview')")
        order = page.locator("#tab-ai-overview").evaluate("el => [...el.children].map(x => x.id || x.className)")
        assert order.index('editorContextBanner') < order.index('pilot-prompt-card') < order.index('cockpitOutputStudio'), f"Unexpected #tab-ai-overview order: {order}"

        assert not page.evaluate("""() => {
            const ids = ['#tab-ai-overview', '#tab-settings', '#tab-metadata', '#tab-bdd', '#tab-bsp'];
            return ids.some(sel => [...document.querySelectorAll(sel + ' [style]')].some(el => el.id !== 'cockpitPromptInput'));
        }"""), "Unexpected inline style attributes in redesigned tabs"
        assert page.locator("#batchDimensions").get_attribute("type") == "text"
        assert page.locator("#batchResource").get_attribute("type") == "text"
        assert page.locator("#btnFormParent").get_attribute("type") == "text"
        batch_dim_bg = page.locator("#batchDimensions").evaluate("el => getComputedStyle(el).backgroundColor")
        assert batch_dim_bg == "rgb(12, 12, 14)", f"Unstyled input background in espresso theme: {batch_dim_bg}"

        def send(message):
            page.evaluate("m => window.dispatchEvent(new MessageEvent('message', {data: m}))", message)

        def messages(kind):
            return page.evaluate("kind => __messages.filter(m => m.type === kind)", kind)

        send({"type": "sidebarStatus", "gatewayStatusLabel": "Сеть недоступна", "gatewayStatusBadge": "badge-warn",
              "gatewayActive": False, "balanceDisplay": "Проверьте подключение", "metadataAvailable": False,
              "metadataLabel": "Метаданные: примеры", "maskedKey": "nr_hub_t...1234"})
        expect(page.locator("#metadataHeaderLabel")).to_have_text("Метаданные: примеры")
        send({"type":"metadataResult", "objectsCount":2, "summary":"Схема проекта"})
        expect(page.locator("#metadataHeaderLabel")).to_have_text("Метаданные: 2 объектов")
        expect(page.locator("#gatewayStatusBadge")).to_have_text("Сеть недоступна")

        send({"type": "editorContext", "fileName": "Untitled-1", "isBsl": True,
              "hasSelection": True, "lineCount": 2, "selectedText": "ВЫБРАТЬ Ссылка ИЗ Документ.ЗаказКлиента"})
        page.evaluate("selectSubTool('tools')")
        page.locator(".catalog-card", has_text="Подготовить пакет запроса").click()
        expect(page.locator("#refactorInput")).to_have_value("ВЫБРАТЬ Ссылка ИЗ Документ.ЗаказКлиента")
        assert not messages("refactorQuery"), "Navigation must not silently execute a demo query"
        page.locator("#refactorInput").press("Control+Enter")
        assert len(messages("refactorQuery")) == 1
        send({"type": "refactorResult", "code": "Результат оптимизации", "optimizations": ["Извлечение"], "changed": True, "previewId": "r1"})
        expect(page.locator("#refactorOutput")).to_be_visible()
        page.locator("#refactorInput").fill("ВЫБРАТЬ ДругаяСсылка")
        page.locator("#refactorInput").press("Control+Enter")
        expect(page.locator("#refactorOutput")).to_be_hidden()
        assert not page.locator("#cockpitOutputStudio").is_visible(), "New request must not leave prior output actionable"

        page.evaluate("selectSubTool('ai-overview')")
        page.fill("#cockpitPromptInput", "Остатки товаров на дату")
        page.locator("#cockpitPromptInput").press("Control+Enter")
        expect(page.locator("#btnSendCockpitPrompt")).to_be_disabled()
        page.locator("#cockpitPromptInput").press("Control+Enter")
        assert len(messages("generateQuery")) == 1, "Duplicate keyboard submit must not create paid requests"
        send({"type": "queryResult", "code": "Запрос = Новый Запрос;", "previewId": "q1", "targetName": "Untitled-1"})
        expect(page.locator("#btnSendCockpitPrompt")).to_be_enabled()
        expect(page.locator("#cockpitOutputStudio")).to_be_visible()
        studio_box = page.locator("#cockpitOutputStudio").bounding_box()
        composer_box_with_studio = page.locator(".pilot-prompt-card").bounding_box()
        assert studio_box["y"] + studio_box["height"] <= composer_box_with_studio["y"] + 1, (studio_box, composer_box_with_studio)
        expect(page.locator("#queryValidation")).to_be_hidden()
        send({"type": "queryResult", "code": "Запрос = Новый Запрос;", "previewId": "query-bound",
              "targetName": "Untitled-1", "comparisonAvailable": True, "reviewAvailable": True, "sourceCurrent": True})
        page.locator("#reviewPreview").click()
        assert messages("reviewPreview")[-1] == {"type": "reviewPreview", "previewId": "query-bound"}
        page.locator("#queryValidation").click()
        assert messages("openValidationMenu")[-1] == {"type": "openValidationMenu", "previewId": "query-bound"}

        send({"type": "editorContext", "fileName": "settings.json", "isBsl": False, "hasSelection": False})
        expect(page.locator("button[data-action='insertCockpitCode']")).to_be_enabled()
        assert "Untitled-1" in page.locator("#cockpitTarget").inner_text(), "Target stays bound to the original file"
        page.locator("button[data-action='copyCockpitCode']").click()
        assert messages("copyToClipboard")[-1]["text"] == "Запрос = Новый Запрос;"

        stale_warning = "Исходный контекст изменился. Черновик можно открыть или скопировать; для вставки повторите генерацию."
        send({"type": "queryResult", "code": "Запрос = Новый Запрос; // stale", "previewId": "stale-q",
              "targetName": "Untitled-1", "sourceCurrent": False, "comparisonAvailable": True, "reviewAvailable": True, "message": stale_warning})
        expect(page.locator("button[data-action='insertCockpitCode']")).to_be_disabled()
        expect(page.locator("#cockpitPromptStatus")).to_have_text(stale_warning)
        expect(page.locator("#cockpitPromptStatus")).to_have_attribute("data-state", "error")
        expect(page.locator("#cockpitTarget")).to_have_text(stale_warning)
        expect(page.locator("#reviewPreview")).to_be_disabled()
        before_review = len(messages("reviewPreview"))
        page.evaluate("reviewCockpitCode()")
        assert len(messages("reviewPreview")) == before_review
        expect(page.locator("#queryValidation")).to_be_disabled()
        before_compare = len(messages("openValidationMenu"))
        page.evaluate("openQueryValidation()")
        assert len(messages("openValidationMenu")) == before_compare
        before_insert = len(messages("insertCode"))
        page.evaluate("insertCockpitCode()")
        assert len(messages("insertCode")) == before_insert, "Stale draft must not request native insertion"
        page.locator("button[data-action='copyCockpitCode']").click()
        assert messages("copyToClipboard")[-1]["text"] == "Запрос = Новый Запрос; // stale"
        page.locator("#cockpitOutputStudio button").filter(has_text="Открыть отдельно").click()
        assert messages("openResult")[-1]["previewId"] == "stale-q"
        send({"type": "editorContext", "fileName": "New.bsl", "isBsl": True, "hasSelection": False})
        expect(page.locator("button[data-action='insertCockpitCode']")).to_be_disabled()
        send({"type": "editorContext", "fileName": "settings.json", "isBsl": False, "hasSelection": False})

        page.locator("#cockpitPromptInput").press("Control+Enter")
        send({"type": "queryResult", "error": "HTTP 401: ключ недействителен"})
        expect(page.locator("#cockpitPromptStatus")).to_have_text("HTTP 401: ключ недействителен")
        expect(page.locator("#cockpitOutputStudio")).to_be_hidden()
        assert not page.locator("#cockpitOutputStudio").is_visible()
        expect(page.locator("#btnSendCockpitPrompt")).to_be_enabled()

        send({"type":"navigateTool", "tool":"extensions", "selectedText":"Функция Рассчитать(Знач Значение) Экспорт"})
        expect(page.locator("#extMethod")).to_have_value("Рассчитать")
        expect(page.locator("#extParams")).to_have_value("Знач Значение")
        expect(page.locator("#extKind")).to_have_value("function")
        page.select_option("#extDirective", "Вместо")
        page.locator("button[data-action='generateExt']").click()
        assert messages("generateExtension")[-1]["isFunction"] is True
        page.evaluate("selectSubTool('bdd')")
        page.fill("#bddEntity", "ЗаказКлиента")
        page.fill("#bddPrompt", "Скидка 17%")
        page.select_option("#bddMode", "ai")
        page.locator("button[data-action='generateBdd'][data-open-editor='false']").click()
        assert messages("generateBdd")[-1]["useAI"] is True
        assert messages("generateBdd")[-1]["prompt"] == "Скидка 17%"
        send({"type":"bddResult", "error":"API недоступен"})
        expect(page.locator("#bddOutput")).to_have_text("API недоступен")
        expect(page.locator("#bddActions")).to_be_hidden()

        page.evaluate("selectSubTool('settings')")
        page.locator("#settingsAdvancedDetails > summary").click()
        page.locator("button[data-action='manageRunnerProfile']").click()
        assert messages("manageRunnerProfile")[-1] == {"type": "manageRunnerProfile"}
        page.select_option("#modelSelector", "deepseek-v4.1-flash-1017")
        assert page.locator("#cockpitModelSelect").input_value() == "deepseek-v4.1-flash-1017"
        before_models = len(messages("changeModel"))
        page.select_option("#autocompleteModelSelector", "gpt-6-sol")
        assert len(messages("changeModel")) == before_models + 1
        assert messages("changeModel")[-1]["purpose"] == "autocompleteModel"
        assert page.locator("#modelSelector").input_value() == "deepseek-v4.1-flash-1017"
        send({"type":"modelsChanged", "reasoningModel":"gpt-6.1-sol", "autocompleteModel":"deepseek-v4.1-flash-1017"})
        assert page.locator("#modelSelector").input_value() == "gpt-6.1-sol"
        assert page.locator("#cockpitModelSelect").input_value() == "gpt-6.1-sol"
        assert page.locator("#autocompleteModelSelector").input_value() == "deepseek-v4.1-flash-1017"
        page.fill("#apiKeyInput", "nr_hub_test")
        expect(page.locator("#apiKeyInput")).to_have_attribute("type", "password")
        expect(page.locator("#settingsKeyEyeBtn .eye-open")).to_be_visible()
        expect(page.locator("#settingsKeyEyeBtn .eye-closed")).to_be_hidden()
        page.locator("#settingsKeyEyeBtn").click()
        expect(page.locator("#apiKeyInput")).to_have_attribute("type", "text")
        expect(page.locator("#settingsKeyEyeBtn .eye-open")).to_be_hidden()
        expect(page.locator("#settingsKeyEyeBtn .eye-closed")).to_be_visible()
        page.locator("#settingsKeyEyeBtn").click()
        expect(page.locator("#apiKeyInput")).to_have_attribute("type", "password")
        expect(page.locator("#settingsKeyEyeBtn .eye-open")).to_be_visible()
        expect(page.locator("#settingsKeyEyeBtn .eye-closed")).to_be_hidden()
        page.locator("button[data-action='saveKey']").click()
        assert messages("saveKey")[-1]["value"] == "nr_hub_test"
        send({"type": "sidebarStatus", "gatewayStatusLabel": "Подключен", "gatewayStatusBadge": "badge-ok",
              "gatewayActive": True, "balanceDisplay": "Pay-As-You-Go", "maskedKey": "nr_hub_t...test"})
        expect(page.locator("#apiKeyInput")).to_have_value("nr_hub_test")
        assert page.evaluate("currentTool") == "settings"
        expect(page.locator("#cat-btn-settings")).to_have_attribute("aria-current", "page")
        page.evaluate("""() => {
            document.getElementById('settingsAdvancedDetails').open = false;
            document.getElementById('settingsLegalDetails').open = false;
            document.getElementById('settingsRoiDlpDetails').open = false;
        }""")

        page.evaluate("selectSubTool('audit')")
        malicious = '<img src=x onerror="window.__injected=true">'
        send({"type": "auditResult", "issues": [{"severity": "warning", "rule": "ITS-TEST",
              "line": 12, "message": malicious, "suggestion": malicious}]})
        assert page.locator("#auditOutputContainer img").count() == 0
        assert malicious in page.locator("#auditOutputContainer").inner_text()
        page.locator(".issue-link").focus()
        page.keyboard.press("Enter")
        assert messages("jumpToLine")[-1]["line"] == 12

        page.evaluate("selectSubTool('bsp')")
        page.fill("#bspSearchInput", "нет_такого_метода_9876")
        expect(page.locator(".bsp-empty")).to_be_visible()
        page.fill("#bspSearchInput", "")
        expect(page.locator(".bsp-item button").first).to_be_disabled()
        send({"type": "editorContext", "fileName": "БольшоеИмяМодуляКонфигурации.bsl", "isBsl": True,
              "hasSelection": False, "lineCount": 0})
        expect(page.locator(".bsp-item button").first).to_be_enabled()

        page.evaluate("selectSubTool('tools')")
        expect(page.locator("#tab-tools")).to_be_visible()
        expect(page.locator(".catalog-card")).to_have_count(10)
        expect(page.locator("#toolSearchClear")).to_be_hidden()
        page.fill("#toolSearch", "Технологический журнал")
        expect(page.locator("#toolSearchClear")).to_be_visible()
        expect(page.locator(".catalog-card")).to_have_count(1)
        expect(page.locator(".catalog-card").first).to_contain_text("Технологический журнал")
        page.locator(".catalog-card").click()
        expect(page.locator("#tab-techlog")).to_be_visible()
        page.locator("#toolBreadcrumb button").click()
        expect(page.locator("#tab-tools")).to_be_visible()
        expect(page.locator(".catalog-card")).to_have_count(1)
        page.locator("#toolSearchClear").click()
        expect(page.locator("#toolSearch")).to_have_value("")
        expect(page.locator("#toolSearchClear")).to_be_hidden()
        expect(page.locator(".catalog-card")).to_have_count(10)
        page.fill("#toolSearch", "нет_такого_инструмента")
        expect(page.locator(".catalog-empty")).to_be_visible()
        page.fill("#toolSearch", "")
        expect(page.locator(".catalog-card")).to_have_count(10)

        # Measure real element geometry, not merely scrollWidth hidden by overflow-x.
        checks = 0
        for theme in ("espresso", "warm-sand"):
            page.evaluate("theme => applyTheme(theme)", theme)
            for width in (220, 250, 280, 320, 360, 480, 800):
                page.set_viewport_size({"width": width, "height": 650})
                for tool in TOOLS:
                    page.evaluate("tool => selectSubTool(tool)", tool)
                    page.wait_for_timeout(180)
                    violations = page.evaluate("""() => {
                        const width = document.documentElement.clientWidth;
                        return [...document.querySelectorAll('button,input,select,textarea,.card,.settings-section,.tool-section,.tool-row-link,.top-navbar,.settings-key-shell,.settings-key-field,.settings-details')]
                            .filter(e => e.getClientRects().length && !e.closest('[style*="display:none"],[style*="display: none"]'))
                            .map(e => ({id: e.id || e.className || e.tagName, rect:e.getBoundingClientRect()}))
                            .filter(e => e.rect.right > width + 1 || e.rect.left < -1)
                            .map(e => ({id:e.id, right:e.rect.right, left:e.rect.left}));
                    }""")
                    assert not violations, f"{theme}/{width}px/{tool} clipped controls: {violations}"
                    checks += 1
                page.evaluate("showToast('Длинное уведомление о результате проверки и вставки в открытый модуль 1С')")
                toast = page.locator("#toast").bounding_box()
                assert toast["x"] >= 0 and toast["x"] + toast["width"] <= width + 1

        page.set_viewport_size({"width": 220, "height": 360})
        for expanded in (False, True):
            page.evaluate("""exp => {
                selectSubTool('settings');
                document.getElementById('settingsAdvancedDetails').open = exp;
                document.getElementById('settingsLegalDetails').open = exp;
                document.getElementById('settingsRoiDlpDetails').open = exp;
            }""", expanded)
            page.wait_for_timeout(40)
            narrow_clip = page.evaluate("""() => [...document.querySelectorAll('#tab-settings button, #tab-settings input, #tab-settings select, .settings-key-shell')]
                .filter(e => e.getClientRects().length)
                .map(e => ({ id: e.id || e.className, rect: e.getBoundingClientRect() }))
                .filter(e => e.rect.right > document.documentElement.clientWidth + 1 || e.rect.left < -1)""")
            assert not narrow_clip, f"220px settings clipped (expanded={expanded}): {narrow_clip}"

        page.set_viewport_size({"width": 380, "height": 760})
        page.evaluate("""() => {
            document.getElementById('settingsAdvancedDetails').open = false;
            document.getElementById('settingsLegalDetails').open = false;
            document.getElementById('settingsRoiDlpDetails').open = false;
            clearCockpitOutput();
            const st = document.getElementById('cockpitPromptStatus');
            if (st) st.textContent = '';
        }""")
        for tab_name, max_h, max_btns in [("ai-overview", 760, 11), ("settings", 760, 12)]:
            page.evaluate("t => selectSubTool(t)", tab_name)
            page.wait_for_timeout(40)
            density = page.evaluate("""() => ({
                scrollHeight: document.body.scrollHeight,
                visibleButtons: [...document.querySelectorAll('button')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').length
            })""")
            assert density["scrollHeight"] <= max_h, (tab_name, density)
            assert density["visibleButtons"] <= max_btns, (tab_name, density)
            if tab_name == "ai-overview":
                composer_box = page.locator(".pilot-prompt-card").bounding_box()
                assert composer_box["y"] >= 500, f"Composer should dock toward bottom: {composer_box}"
                assert composer_box["y"] + composer_box["height"] >= 735, f"Composer bottom edge not pinned: {composer_box}"

        # P0 Release Blocker Regressions (380x760)
        page.set_viewport_size({"width": 380, "height": 760})

        # P0-7: Strict nonce CSP & zero inline handler attributes
        csp = page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute("content") or ""
        assert "style-src 'nonce-" in csp and "script-src 'nonce-" in csp, f"Missing strict nonce CSP: {csp}"
        assert "'unsafe-inline'" not in csp, f"unsafe-inline must not be in CSP: {csp}"
        assert page.locator("[onclick], [onchange], [oninput]").count() == 0, "Inline event handler attributes present in DOM"

        # P0-1: Static .card-title[tabindex='-1'] must not show purple focus outline
        page.evaluate("selectSubTool('audit')")
        outline_info = page.evaluate("""() => {
            const title = document.querySelector('#tab-audit .card-title');
            title.focus();
            const cs = getComputedStyle(title);
            return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
        }""")
        assert outline_info["outlineStyle"] == "none" or outline_info["outlineWidth"] == "0px", f"Visible focus ring on card-title: {outline_info}"

        # P0-2: Toast docks near top above composer and hides on tab switch
        page.evaluate("selectSubTool('ai-overview')")
        composer_box_p0 = page.locator(".pilot-prompt-card").bounding_box()
        page.evaluate("showToast('P0-2 toast position check')")
        page.wait_for_timeout(50)
        toast_box_p0 = page.locator("#toast").bounding_box()
        assert toast_box_p0["y"] <= 140, f"Toast should be near top, got: {toast_box_p0}"
        assert toast_box_p0["y"] + toast_box_p0["height"] < composer_box_p0["y"], (toast_box_p0, composer_box_p0)
        page.evaluate("selectSubTool('bsp')")
        assert "show" not in (page.locator("#toast").get_attribute("class") or ""), "Toast did not hide on tab switch"

        # P0-3 & P0-4: BSP wrapping at 380px, CamelCase tokenized search, custom clear button
        bsp_overflow = page.evaluate("""() => {
            const vw = document.documentElement.clientWidth;
            return [...document.querySelectorAll('#tab-bsp .bsp-example, #tab-bsp .bsp-example code')]
                .filter(el => el.getClientRects().length && (el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > vw + 2))
                .map(el => ({ tag: el.tagName, sw: el.scrollWidth, cw: el.clientWidth, vw }));
        }""")
        assert not bsp_overflow, f"BSP example overflows at 380px: {bsp_overflow}"
        expect(page.locator("#bspSearchClear")).to_be_hidden()
        page.fill("#bspSearchInput", "длительные операции")
        expect(page.locator("#bspSearchClear")).to_be_visible()
        assert page.locator("#tab-bsp .bsp-item").count() >= 5, "CamelCase BSP search expected >= 5 hits"
        page.locator("#bspSearchClear").click()
        expect(page.locator("#bspSearchInput")).to_have_value("")
        expect(page.locator("#bspSearchClear")).to_be_hidden()

        # P0-5: TechLog prose wraps inside viewport at 380px
        page.evaluate("selectSubTool('techlog')")
        send({"type": "techLogResult", "report": "TLOCK: " + ("ОжиданиеНаУправляемойБлокировкеРегистраНакопления_" * 5)})
        techlog_wrap = page.evaluate("""() => {
            const el = document.getElementById('techlogOutput');
            return { whiteSpace: getComputedStyle(el).whiteSpace, sw: el.scrollWidth, cw: el.clientWidth };
        }""")
        assert techlog_wrap["whiteSpace"] == "pre-wrap", techlog_wrap
        assert techlog_wrap["sw"] <= techlog_wrap["cw"] + 2, f"TechLog overflow: {techlog_wrap}"

        # P0-8: BSL pluralization & Sidecar badge + detail
        page.evaluate("selectSubTool('ai-overview')")
        for code_sample, expected_ru in [
            ("А = 1;", "1 строка BSL"),
            ("А = 1;\nБ = 2;", "2 строки BSL"),
            ("1;\n2;\n3;\n4;\n5;", "5 строк BSL"),
        ]:
            send({"type": "queryResult", "code": code_sample, "previewId": "pl", "targetName": "Module.bsl",
                  "sourceCurrent": True, "comparisonAvailable": False, "message": "Готово."})
            expect(page.locator("#cockpitMeta")).to_contain_text(expected_ru)
        page.evaluate("selectSubTool('sidecar')")
        send({"type": "sidecarStatus", "online": False, "error": "Sidecar недоступен на 127.0.0.1:18833."})
        expect(page.locator("#sidecarStatusIndicator .badge.badge-crit")).to_be_visible()
        expect(page.locator("#sidecarStatusIndicator .badge.badge-crit")).to_contain_text("Sidecar недоступен")
        expect(page.locator("#sidecarStatusIndicator .sidecar-status-detail")).to_contain_text("127.0.0.1:18833")

        # P1-2: Starter chips, empty hint toggle, inline stop button, and stale amber badge
        page.evaluate("selectSubTool('ai-overview')")
        page.evaluate("clearCockpitOutput()")
        send({"type": "taskState", "busy": False})
        expect(page.locator("#pilotEmptyHint")).to_be_visible()
        page.locator(".pilot-starter-chip").first.click()
        assert len((page.locator("#cockpitPromptInput").input_value() or "").strip()) > 0
        banner_before_busy = page.locator("#editorContextBanner").bounding_box()
        send({"type": "taskState", "busy": True})
        expect(page.locator("#btnSendCockpitPrompt")).to_be_hidden()
        expect(page.locator("#cancelAiTask")).to_be_visible()
        banner_during_busy = page.locator("#editorContextBanner").bounding_box()
        assert abs(banner_before_busy["y"] - banner_during_busy["y"]) <= 2, (banner_before_busy, banner_during_busy)
        composer_right = page.locator(".pilot-composer-right").bounding_box()
        stop_box = page.locator("#cancelAiTask").bounding_box()
        assert stop_box["x"] >= composer_right["x"] - 1 and stop_box["y"] >= composer_right["y"] - 1, (stop_box, composer_right)
        send({"type": "taskState", "busy": False})
        expect(page.locator("#cancelAiTask")).to_be_hidden()
        send({"type": "queryResult", "code": "ВЫБРАТЬ 1;", "previewId": "p1-s1", "targetName": "Mod.bsl",
              "sourceCurrent": True, "comparisonAvailable": False, "message": "Готово."})
        expect(page.locator("#pilotEmptyHint")).to_be_hidden()
        assert "is-stale" not in (page.locator("#cockpitBadge").get_attribute("class") or "")
        send({"type": "queryResult", "code": "ВЫБРАТЬ 1;", "previewId": "p1-s2", "targetName": "Mod.bsl",
              "sourceCurrent": False, "comparisonAvailable": False, "message": "Устарело"})
        assert "is-stale" in (page.locator("#cockpitBadge").get_attribute("class") or "")
        expect(page.locator("#cockpitBadge")).to_contain_text("Черновик (устарел)")
        page.evaluate("clearCockpitOutput()")
        expect(page.locator("#pilotEmptyHint")).to_be_visible()

        # P1-3: Flat batch without unused register type + audit info badge
        page.evaluate("selectSubTool('queries-batch')")
        assert page.locator("#batchRegisterType").count() == 0
        page.evaluate("selectSubTool('audit')")
        send({"type": "auditResult", "issues": [{"line": 1, "rule": "ITS-INFO", "severity": "info", "message": "Инфо-замечание", "suggestion": "Проверьте"}], "summary": "1 info"})
        expect(page.locator("#auditOutputContainer .issue-card .badge.badge-info")).to_be_visible()

        # P1-4: Catalog SVG icons, 3 balanced groups (>= 2 cards), no repetitive 'Локально' pills
        page.evaluate("selectSubTool('tools')")
        catalog_check = page.evaluate("""() => {
            const groups = [...document.querySelectorAll('#tab-tools .catalog-group')];
            const modes = [...document.querySelectorAll('#tab-tools .catalog-mode')].map(e => (e.textContent || '').trim());
            return {
                svgs: document.querySelectorAll('#tab-tools .catalog-symbol svg').length,
                groupCounts: groups.map(g => g.querySelectorAll('.catalog-card').length),
                modes,
            };
        }""")
        assert catalog_check["svgs"] >= 9, catalog_check
        assert len(catalog_check["groupCounts"]) == 3 and all(c >= 2 for c in catalog_check["groupCounts"]), catalog_check
        assert "Локально" not in catalog_check["modes"], catalog_check
        assert "ИИ" in catalog_check["modes"] and "ИИ + Локально" in catalog_check["modes"], catalog_check

        # P1-5: BYOM Settings status, 2-click delete arm, and Enter-to-save key
        page.evaluate("selectSubTool('settings')")
        send({"type": "sidebarStatus", "hasKey": False, "isCustomEndpoint": True,
              "baseUrl": "http://127.0.0.1:11434/v1", "isLoopbackEndpoint": True,
              "customModel": "qwen2.5-coder:14b", "gatewayStatusLabel": "Локальный шлюз",
              "gatewayStatusBadge": "badge-ok", "gatewayActive": True})
        expect(page.locator("#btnDeleteKey")).to_be_hidden()
        expect(page.locator("#settingsGatewayTitle")).to_contain_text("BYOM")
        expect(page.locator("#gatewayEndpointMeta")).to_be_visible()
        expect(page.locator("#gatewayEndpointMeta")).to_contain_text("127.0.0.1:11434/v1")
        expect(page.locator("#byomModelHint")).to_be_visible()
        expect(page.locator("#byomModelHint")).to_contain_text("qwen2.5-coder:14b")
        send({"type": "sidebarStatus", "hasKey": True, "maskedKey": "nh_...9999", "isCustomEndpoint": False,
              "baseUrl": "https://api.normahub.cc/v1", "isLoopbackEndpoint": False,
              "customModel": "", "gatewayStatusLabel": "Шлюз активен",
              "gatewayStatusBadge": "badge-ok", "gatewayActive": True})
        expect(page.locator("#btnDeleteKey")).to_be_visible()
        expect(page.locator("#gatewayEndpointMeta")).to_be_hidden()
        expect(page.locator("#byomModelHint")).to_be_hidden()
        del_before = len(messages("deleteKey"))
        page.locator("#btnDeleteKey").click()
        assert "is-armed" in (page.locator("#btnDeleteKey").get_attribute("class") or "")
        assert len(messages("deleteKey")) == del_before
        page.locator("#btnDeleteKey").click()
        assert len(messages("deleteKey")) == del_before + 1
        page.fill("#apiKeyInput", "nh_test_enter_key_1234")
        page.locator("#apiKeyInput").press("Enter")
        assert messages("saveKey")[-1]["value"] == "nh_test_enter_key_1234"

        # Multi-provider preset selector, endpoint/models sync, cockpit model list & zero inline styles
        page.select_option("#providerPresetSelect", "gemini")
        assert messages("selectProvider")[-1] == {
            "type": "selectProvider",
            "providerId": "gemini",
            "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
            "customReasoningModel": "gemini-2.5-pro",
            "customAutocompleteModel": "gemini-2.5-flash",
        }
        send({"type": "sidebarStatus", "hasKey": False, "isCustomEndpoint": True, "providerId": "gemini",
              "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai", "providerKeyPlaceholder": "AIza...",
              "customReasoningModel": "gemini-2.5-pro", "customAutocompleteModel": "gemini-2.5-flash",
              "customModel": "gemini-2.5-pro / inline: gemini-2.5-flash",
              "suggestedModels": ["gemini-2.5-pro", "gemini-2.5-flash"],
              "gatewayStatusLabel": "Ключ не настроен", "gatewayStatusBadge": "badge-warn", "gatewayActive": False})
        expect(page.locator("#providerEndpointBox")).to_be_visible()
        expect(page.locator("#providerAuthNote")).to_be_visible()
        expect(page.locator("#customModelsBox")).to_be_visible()
        expect(page.locator("#normahubModelsBox")).to_be_hidden()
        expect(page.locator("#btnOpenBilling")).to_be_hidden()
        expect(page.locator("#cockpitModelInfoBtn")).to_be_hidden()
        expect(page.locator("#apiKeyInput")).to_have_attribute("placeholder", "AIza...")
        expect(page.locator("#customReasoningInput")).to_have_value("gemini-2.5-pro")
        cockpit_opts = page.locator("#cockpitModelSelect option").evaluate_all("els => els.map(e => e.value)")
        assert "gemini-2.5-pro" in cockpit_opts and "gemini-2.5-flash" in cockpit_opts, cockpit_opts
        assert not page.evaluate("[...document.querySelectorAll('#tab-settings [style]')].length"), "Zero inline style allowed in #tab-settings"
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "No horizontal overflow in #tab-settings"

        # Host key/provider mismatch banner inside #tab-settings (zero inline [style])
        page.fill("#apiKeyInput", "sk-proj-settings-mismatch-1234")
        send({"type": "keyProviderMismatch", "suggested": ["openai", "deepseek"],
              "message": "Это не ключ Norma (nr_hub_…). Похоже на ключ OpenAI / DeepSeek — подключите его как отдельного провайдера.",
              "source": "settings"})
        expect(page.locator("#settingsKeyMismatchBox")).to_be_visible()
        expect(page.locator("#settingsKeyMismatchActions .settings-key-mismatch-btn")).to_have_count(2)
        assert page.locator("#tab-settings [style]").count() == 0
        page.locator("#settingsKeyMismatchActions .settings-key-mismatch-btn").first.click()
        assert messages("saveProviderKey")[-1] == {
            "type": "saveProviderKey",
            "providerId": "openai",
            "value": "sk-proj-settings-mismatch-1234",
        }
        expect(page.locator("#settingsKeyMismatchBox")).to_be_hidden()

        page.select_option("#providerPresetSelect", "custom")
        expect(page.locator("#providerBaseUrlInput")).to_have_value("")
        page.select_option("#providerPresetSelect", "normahub")
        assert messages("selectProvider")[-1]["providerId"] == "normahub"
        send({"type": "sidebarStatus", "hasKey": True, "maskedKey": "nh_...9999", "isCustomEndpoint": False, "providerId": "normahub",
              "baseUrl": "https://api.normahub.cc/v1", "customModel": "", "gatewayStatusLabel": "Шлюз активен",
              "gatewayStatusBadge": "badge-ok", "gatewayActive": True})
        expect(page.locator("#providerEndpointBox")).to_be_hidden()
        expect(page.locator("#normahubModelsBox")).to_be_visible()
        expect(page.locator("#customModelsBox")).to_be_hidden()
        expect(page.locator("#btnOpenBilling")).to_be_visible()
        expect(page.locator("#apiKeyInput")).to_have_attribute("placeholder", "Вставьте ключ вида nr_hub_...")

        # Regressions: language picker vs Settings hitbox, Settings <select> single-line clipping, official Norma logo, new models & auth CTA rename
        picker_safety = page.evaluate("""() => {
            const picker = document.getElementById('uiLanguagePicker');
            const sel = document.getElementById('uiLanguageSelector');
            const settingsBtn = document.getElementById('cat-btn-settings');
            const pRect = picker.getBoundingClientRect();
            const sRect = sel.getBoundingClientRect();
            const bRect = settingsBtn.getBoundingClientRect();
            const hitPoints = [
                [bRect.left + bRect.width * 0.5, bRect.top + 1],
                [bRect.left + bRect.width * 0.5, bRect.top + bRect.height * 0.5],
                [pRect.left + pRect.width * 0.5, bRect.top - 2],
            ].map(([x, y]) => {
                const el = document.elementFromPoint(x, y);
                return el ? (el.id || el.className) : '';
            });
            return {
                pickerOverflow: getComputedStyle(picker).overflow,
                selWithinPicker: sRect.bottom <= pRect.bottom + 1 && sRect.right <= pRect.right + 1,
                hitPoints,
            };
        }""")
        assert picker_safety["pickerOverflow"] == "hidden", picker_safety
        assert picker_safety["selWithinPicker"], picker_safety
        assert not any("uiLanguage" in h for h in picker_safety["hitPoints"]), picker_safety

        settings_select_check = page.evaluate("""() => {
            const ids = ['providerPresetSelect', 'modelSelector', 'autocompleteModelSelector', 'taskTimeoutSelector'];
            return ids.map(id => {
                const el = document.getElementById(id);
                const cs = getComputedStyle(el);
                return {
                    id,
                    whiteSpace: cs.whiteSpace,
                    overflow: cs.overflow,
                    wordWrap: cs.wordWrap,
                    scrollH: el.scrollHeight,
                    clientH: el.clientHeight,
                    options: [...el.options].map(o => ({ value: o.value, text: o.text })),
                };
            });
        }""")
        for item in settings_select_check:
            assert item["whiteSpace"] == "nowrap", item
            assert item["wordWrap"] == "normal", item
            assert item["scrollH"] <= item["clientH"] + 1, item
        assert settings_select_check[0]["options"][0]["text"] == "Norma (normahub.cc)", settings_select_check[0]
        model_values = [o["value"] for o in settings_select_check[1]["options"]]
        assert model_values == [
            "auto",
            "deepseek-v4.1-flash-1017",
            "gpt-6.2-sol",
            "gpt-6.1-sol",
            "gpt-6-sol",
            "claude-opus-5-5",
            "claude-sonnet-5-5",
            "claude-fable-5-2",
            "gemini-4-carbon",
        ], model_values

        # Auto model selection + "?" help popovers (Settings) + Task Timeout selector
        page.select_option("#modelSelector", "auto")
        assert page.locator("#cockpitModelSelect").input_value() == "auto"
        assert messages("changeModel")[-1]["model"] == "auto"

        page.locator("#modelInfoBtn").click()
        expect(page.locator("#modelInfoTip")).to_be_visible()
        expect(page.locator("#modelInfoBtn")).to_have_attribute("aria-expanded", "true")
        expect(page.locator("#modelInfoTip")).to_contain_text("Norma")
        assert page.locator("#tab-settings [style]").count() == 0
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Popover overflow in Settings at 380px"
        page.keyboard.press("Escape")
        expect(page.locator("#modelInfoTip")).to_be_hidden()
        expect(page.locator("#modelInfoBtn")).to_have_attribute("aria-expanded", "false")

        page.locator("#autocompleteModelInfoBtn").click()
        expect(page.locator("#autocompleteModelInfoTip")).to_be_visible()
        page.locator("h2.settings-section-title").first.click()
        expect(page.locator("#autocompleteModelInfoTip")).to_be_hidden()

        page.select_option("#taskTimeoutSelector", "180000")
        assert messages("changeTaskTimeout")[-1] == {"type": "changeTaskTimeout", "timeoutMs": 180000}

        logo_ok = page.evaluate("""() => {
            const img = document.querySelector('.top-navbar .brand-badge img');
            return img ? { complete: img.complete, w: img.naturalWidth, h: img.naturalHeight } : null;
        }""")
        assert logo_ok and logo_ok["complete"] and logo_ok["w"] > 0, logo_ok
        expect(page.locator('button[data-action="openAuthSplash"]')).to_have_text("Авторизоваться через Norma")

        # P2-3 & P2-4: ARIA tablist/tabs, chip buttons, >=28px tap targets, no mouse-click focus trap on language picker
        tab_aria = page.evaluate("""() => {
            const list = document.querySelector('.category-segmented');
            const tabs = [...document.querySelectorAll('.category-segmented .seg-btn')];
            return {
                role: list?.getAttribute('role'),
                tabs: tabs.map(t => ({ role: t.getAttribute('role'), selected: t.getAttribute('aria-selected') })),
            };
        }""")
        assert tab_aria["role"] == "tablist", tab_aria
        assert len(tab_aria["tabs"]) == 3 and all(t["role"] == "tab" for t in tab_aria["tabs"]), tab_aria
        assert sum(1 for t in tab_aria["tabs"] if t["selected"] == "true") == 1, tab_aria
        page.evaluate("selectSubTool('bsp')")
        chips_ok = page.evaluate("""() => [...document.querySelectorAll('#bspFilters button.chip')].map(c => c.getAttribute('aria-pressed'))""")
        assert len(chips_ok) >= 1 and all(v in ("true", "false") for v in chips_ok), chips_ok
        tap_violations = page.evaluate("""() => {
            const sels = ['#uiLanguageSelector', '.seg-btn', '#bspFilters button.chip', 'button.context-refresh-btn', 'button.settings-eye-btn', 'button.settings-text-action'];
            const bad = [];
            for (const s of sels) {
                for (const el of document.querySelectorAll(s)) {
                    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
                    const r = el.getBoundingClientRect();
                    if (r.height < 27.5) bad.push({ sel: s, h: r.height });
                }
            }
            return bad;
        }""")
        assert not tap_violations, f"Small tap targets: {tap_violations}"
        page.locator("#uiLanguageSelector").click()
        page.locator("#uiLanguageListbox .lang-menu-option").nth(1).click()
        active_id = page.evaluate("() => document.activeElement ? document.activeElement.id : ''")
        assert active_id != "uiLanguageSelector", f"Mouse selection stole focus to hidden select: {active_id}"
        page.locator("#uiLanguageSelector").click()
        page.locator('#uiLanguageListbox .lang-menu-option[data-lang="ru"]').click()

        # Sprint 2: SSE live streaming + iterative draft refinement (380x760)
        page.evaluate("selectSubTool('ai-overview')")
        send({"type": "queryResult", "error": "Исходный контекст изменился. Повторите генерацию для вставки.", "sourceCurrent": False})
        page.evaluate("clearCockpitOutput()")
        send({"type": "editorContext", "fileName": "Module.bsl", "isBsl": True, "hasSelection": False})
        send({"type": "taskState", "busy": True})
        send({"type": "taskStream", "target": "query", "text": "Запрос = Новый Запрос;\nЗапрос.Текст = \"ВЫБРАТЬ 1\";", "iteration": 1, "streaming": True})
        assert page.locator("#cockpitPromptStatus").inner_text().strip() == "", "Stale prompt error leaked into streaming state"
        expect(page.locator("#cockpitOutputStudio")).to_be_visible()
        assert "is-streaming" in (page.locator("#cockpitOutputStudio").get_attribute("class") or "")
        assert "is-streaming" in (page.locator("#cockpitBadge").get_attribute("class") or "")
        expect(page.locator("#cockpitBadge")).to_contain_text("Генерация…")
        expect(page.locator("#cockpitCodePre")).to_contain_text("ВЫБРАТЬ 1")
        expect(page.locator("button[data-action='insertCockpitCode']")).to_be_disabled()
        send({"type": "queryResult", "code": "Запрос = Новый Запрос;\nЗапрос.Текст = \"ВЫБРАТЬ 1\";", "previewId": "ref-1", "targetName": "Module.bsl", "sourceCurrent": True, "comparisonAvailable": True, "reviewAvailable": True, "refinable": True, "iteration": 1, "message": "Готово."})
        clipped_utils = page.evaluate("() => [...document.querySelectorAll('#cockpitOutputStudio button.studio-btn-util')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.innerText.trim())")
        assert not clipped_utils, f"Clipped utility buttons at 380px: {clipped_utils}"
        assert "is-streaming" not in (page.locator("#cockpitBadge").get_attribute("class") or "")
        expect(page.locator("#cockpitRefineBar")).to_be_visible()
        expect(page.locator("#cockpitRefineLabel")).to_contain_text("Доработка черновика v1")
        expect(page.locator("#btnSendCockpitPrompt")).to_contain_text("Уточнить черновик")
        page.fill("#cockpitPromptInput", "Добавь отбор по Организация")
        page.locator("#btnSendCockpitPrompt").click()
        last_refine_req = messages("generateQuery")[-1]
        assert last_refine_req.get("refinePreviewId") == "ref-1", last_refine_req
        send({"type": "queryResult", "error": "Доработка отменена.", "preservePrevious": True})
        expect(page.locator("#cockpitCodePre")).to_contain_text("ВЫБРАТЬ 1")
        expect(page.locator("#cockpitRefineBar")).to_be_visible()
        page.fill("#cockpitPromptInput", "Добавь отбор по Склад")
        page.locator("#btnSendCockpitPrompt").click()
        send({"type": "queryResult", "code": "Запрос = Новый Запрос;\nЗапрос.Текст = \"ВЫБРАТЬ 1 ГДЕ Склад = &Склад\";", "previewId": "ref-2", "targetName": "Module.bsl", "sourceCurrent": True, "comparisonAvailable": True, "reviewAvailable": True, "refinable": True, "iteration": 2, "message": "Готово.",
              "auditTotal": 2, "auditIssues": [{"rule": "ITS-UX-001", "line": 2, "message": "Избегайте Предупреждение()"}, {"rule": "ITS-PERF-002", "line": 5, "message": "Запрос в цикле"}]})
        expect(page.locator("#cockpitBadge")).to_contain_text("Черновик v2")
        expect(page.locator("#cockpitRefineLabel")).to_contain_text("Доработка черновика v2")
        expect(page.locator("#cockpitAuditRow")).to_be_visible()
        expect(page.locator("#btnFixCockpitAudit")).to_be_visible()
        assert page.locator("#tab-ai-overview #cockpitAuditRow [style]").count() == 0
        page.locator("#btnFixCockpitAudit").click()
        fix_req = messages("generateQuery")[-1]
        assert fix_req.get("refinePreviewId") == "ref-2", fix_req
        send({"type": "queryResult", "code": "Сообщить(\"Исправлено\");", "previewId": "ref-3", "targetName": "Module.bsl", "sourceCurrent": True, "refinable": True, "iteration": 3, "message": "Готово.", "auditTotal": 0, "auditIssues": []})
        expect(page.locator("#cockpitAuditRow")).to_be_visible()
        expect(page.locator("#cockpitAuditSummary")).to_contain_text("замечаний нет")
        expect(page.locator("#btnFixCockpitAudit")).to_be_hidden()
        page.locator("#btnResetCockpitRefine").click()
        expect(page.locator("#cockpitRefineBar")).to_be_hidden()
        expect(page.locator("#btnSendCockpitPrompt")).to_contain_text("Сформировать запрос")

        # Phase D: @metadata mention autocomplete + ArrowDown + Enter insertion
        page.fill("#cockpitPromptInput", "@Спр")
        page.wait_for_function("() => window.__messages.some(m => m.type === 'searchMetadata')")
        send({"type": "metadataSuggestions", "tokenStart": 0, "items": ["Справочник.Валюты", "Справочник.Номенклатура"]})
        expect(page.locator("#mentionMenu")).to_be_visible()
        page.locator("#cockpitPromptInput").press("ArrowDown")
        page.locator("#cockpitPromptInput").press("Enter")
        expect(page.locator("#mentionMenu")).to_be_hidden()
        assert page.locator("#cockpitPromptInput").input_value() == "@Справочник.Номенклатура "

        # Cockpit "?" help popover, taskProgress + fast-model 1-click fallback retry, and narrow 220px popover bounds
        expect(page.locator("#cockpitModelInfoBtn")).to_be_visible()
        page.locator("#cockpitModelInfoBtn").click()
        expect(page.locator("#cockpitModelInfoTip")).to_be_visible()
        expect(page.locator("#cockpitModelInfoTip")).to_contain_text("Norma")
        align_box = page.evaluate("""() => {
            const tip = document.getElementById('cockpitModelInfoTip').getBoundingClientRect();
            const bar = document.querySelector('.pilot-composer-bar').getBoundingClientRect();
            return { tipRight: tip.right, barRight: bar.right, tipLeft: tip.left, barLeft: bar.left };
        }""")
        assert abs(align_box["tipRight"] - align_box["barRight"]) <= 2.5, f"Popover must align to right edge of composer bar: {align_box}"
        assert align_box["tipLeft"] > align_box["barLeft"] + 20, f"Popover should not hug left edge above Mode select: {align_box}"
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Cockpit popover overflow at 380px"
        page.set_viewport_size({"width": 220, "height": 760})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Cockpit popover overflow at 220px"
        page.keyboard.press("Escape")
        expect(page.locator("#cockpitModelInfoTip")).to_be_hidden()
        page.set_viewport_size({"width": 380, "height": 760})

        send({"type": "taskState", "busy": True})
        expect(page.locator("#cockpitPromptStatus")).to_have_attribute("data-state", "loading")
        send({"type": "taskState", "busy": False})
        assert page.locator("#cockpitPromptStatus").inner_text().strip() == "", "Stale loading status remained after taskState(busy=false)"
        assert (page.locator("#cockpitPromptStatus").get_attribute("data-state") or "") == ""

        send({"type": "taskState", "busy": True})
        send({
            "type": "taskProgress",
            "message": "Авто (DeepSeek v4.1 Flash 1017): ожидание ответа модели…",
            "messageKey": "Авто ({model}): ожидание ответа модели…",
            "messageParams": {"model": "DeepSeek v4.1 Flash 1017"},
            "resolvedModel": "deepseek-v4.1-flash-1017",
        })
        expect(page.locator("#cockpitPromptStatus")).to_contain_text("DeepSeek v4.1 Flash 1017")
        send({
            "type": "queryResult",
            "error": "Таймаут запроса к шлюзу Norma",
            "canFallbackFast": True,
            "fallbackModel": "gpt-6.1-sol",
            "fallbackModelLabel": "GPT-6.1 Sol",
            "retryIntent": "Остатки товаров",
            "retryTaskKind": "query",
        })
        expect(page.locator("#cockpitRetryBar")).to_be_visible()
        expect(page.locator("#btnRetryFastModel")).to_contain_text("Повторить на GPT-6.1 Sol")
        page.locator("#btnRetryFastModel").click()
        retry_msg = messages("generateQuery")[-1]
        assert retry_msg.get("overrideModel") == "gpt-6.1-sol", retry_msg
        assert retry_msg.get("intent") == "Остатки товаров", retry_msg
        assert page.locator("#modelSelector").input_value() == "auto", "Fast retry must not mutate saved reasoningModel"
        send({"type": "queryResult", "code": "Запрос = Новый Запрос;", "previewId": "ref-fast-1", "targetName": "Module.bsl", "sourceCurrent": True, "message": "Готово."})
        expect(page.locator("#cockpitRetryBar")).to_be_hidden()

        # English ("en") UI translation of Auto model, "?" tooltip, 1-click Retry button & queryResult autoResolvedReasoning*
        en_cat = json.loads(subprocess.check_output(
            ["node", "-e", "const {getWebviewCatalogue}=require('./out/shared/i18n/locales');process.stdout.write(JSON.stringify(getWebviewCatalogue('en')));"],
            cwd=Path(__file__).resolve().parent.parent,
            text=True,
        ))
        send({"type": "uiLanguageChanged", "language": "en", "catalogue": en_cat})
        expect(page.locator("#cockpitModelSelect option[value='auto']")).to_contain_text("Auto")
        page.locator("#cockpitModelInfoBtn").click()
        expect(page.locator("#cockpitModelInfoTip")).to_be_visible()
        expect(page.locator("#cockpitModelInfoTip")).to_contain_text("In Auto mode, the extension picks the fastest available model")
        page.keyboard.press("Escape")
        send({
            "type": "queryResult",
            "error": "Norma gateway timeout",
            "canFallbackFast": True,
            "fallbackModel": "gpt-6.1-sol",
            "fallbackModelLabel": "GPT-6.1 Sol",
            "retryIntent": "Остатки товаров",
            "retryTaskKind": "query",
            "autoResolvedReasoningModel": "claude-sonnet-5-5",
            "autoResolvedReasoningLabel": "Claude Sonnet 5.5",
        })
        expect(page.locator("#btnRetryFastModel")).to_contain_text("Retry on GPT-6.1 Sol")
        expect(page.locator("#cockpitModelInfoCurrent")).to_contain_text("Claude Sonnet 5.5")

        # Master Guide interactive flow + ROI & DLP Sandbox regression
        page.select_option("#uiLanguageSelector", "ru")
        page.locator("#btnOpenMasterGuide").click()
        expect(page.locator("#tab-guide")).to_be_visible()
        expect(page.locator("#guideStepCounter")).to_have_text("Шаг 1 из 5")
        page.locator("#btnGuideNext").click()
        expect(page.locator("#guideStepCounter")).to_have_text("Шаг 2 из 5")
        page.locator("#btnGuideDemoAction").click()
        assert messages("guideRunDemo")[-1]["demo"] == "refactor"
        send({"type": "guideDemoResult", "demo": "refactor", "titleKey": "Оптимизированный пакет (ВТ)", "report": "ВЫБРАТЬ 1 ПОМЕСТИТЬ ВТ_Тест"})
        expect(page.locator("#guideDemoOutput")).to_contain_text("ВТ_Тест")
        page.locator('#guideStepper [data-step="5"]').click()
        expect(page.locator("#guideStepCounter")).to_have_text("Шаг 5 из 5")
        expect(page.locator("#btnGuideDemoAction")).to_be_hidden()

        page.evaluate("selectSubTool('settings')")
        page.evaluate("() => { document.getElementById('settingsRoiDlpDetails').open = true; }")
        send({"type": "roiStatsUpdated", "roiStats": {"dlpRedactionsTotal": 7, "itsIssuesCaughtTotal": 4, "aiDraftsAppliedTotal": 2, "inlineAcceptedTotal": 9}})
        expect(page.locator("#roiDlpTotal")).to_have_text("7")
        expect(page.locator("#roiItsTotal")).to_have_text("4")
        expect(page.locator("#roiDraftsApplied")).to_have_text("2")
        expect(page.locator("#roiInlineAccepted")).to_have_text("9")
        page.locator("#btnDlpLoadSample").click()
        assert messages("previewDlpSandbox")[-1]["sampleText"].startswith("Соединение =")
        send({"type": "dlpSandboxResult", "totalRedactions": 3, "scrubbedText": "Pwd=<REDACTED_SECRET_1>; INN=<REDACTED_PII_INN_2>"})
        expect(page.locator("#dlpSandboxResultBadge")).to_contain_text("3")
        expect(page.locator("#dlpSandboxOutput")).to_contain_text("<REDACTED_SECRET_1>")

        assert not errors, f"Webview runtime errors: {errors}"
        contrast_by_theme = {}
        for theme in ("espresso", "warm-sand"):
            page.evaluate("theme => applyTheme(theme)", theme)
            contrast = page.evaluate("""() => {
            const probe = document.createElement('span');
            document.body.appendChild(probe);
            const rgb = value => {
                probe.style.color = value.trim();
                const parts = getComputedStyle(probe).color.match(/[\\d.]+/g).map(Number);
                if (parts.length < 3) return [0,0,0];
                const alpha = parts.length === 4 ? parts[3] : 1;
                return parts.slice(0,3).map(channel => channel * alpha + 255 * (1 - alpha));
            };
            const luminance = color => color.map(channel => {
                channel /= 255;
                return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
            }).reduce((sum, channel, i) => sum + channel * [.2126,.7152,.0722][i], 0);
            const ratio = (a,b) => {
                const x = luminance(rgb(a)), y = luminance(rgb(b));
                return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
            };
            const css = getComputedStyle(document.body);
            const resultButton = getComputedStyle(document.querySelector('.studio-btn-primary'));
            const resultBadge = getComputedStyle(document.querySelector('.studio-badge'));
            const resultPanel = getComputedStyle(document.querySelector('.output-studio'));
            const result = {
                text: ratio(css.getPropertyValue('--text-main'), css.getPropertyValue('--bg-main')),
                secondary: ratio(css.getPropertyValue('--text-secondary'), css.getPropertyValue('--bg-main')),
                button: ratio(css.getPropertyValue('--btn-primary-text'), css.getPropertyValue('--btn-primary')),
                result_button: ratio(resultButton.color, resultButton.backgroundColor),
                result_status: ratio(resultBadge.color, resultPanel.backgroundColor)
            };
            probe.remove();
            return result;
            }""")
            contrast_by_theme[theme] = contrast
            assert contrast["text"] >= 7, f"Primary text contrast below WCAG AAA in {theme}: {contrast}"
            assert contrast["secondary"] >= 4.5, f"Secondary text contrast below WCAG AA in {theme}: {contrast}"
            assert contrast["button"] >= 4.5, f"Primary button contrast below WCAG AA in {theme}: {contrast}"
            assert contrast["result_button"] >= 4.5, f"Result button contrast below WCAG AA in {theme}: {contrast}"
            assert contrast["result_status"] >= 4.5, f"Result status contrast below WCAG AA in {theme}: {contrast}"
        browser.close()
        print(f"Production Webview: controlled bridge/error/keyboard/model/context/injection tests, {checks} layout cases, and theme contrast passed: {contrast_by_theme}")


if __name__ == "__main__":
    run_regression()
