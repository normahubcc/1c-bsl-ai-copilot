"""Capture deterministic release screenshots for README and Marketplace docs."""

from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "docs" / "media" / "2.0.0"
MAX_PNG_BYTES = 350 * 1024


def ensure_test_html(target: Path, with_key: bool = True) -> Path:
    """Generate fresh Webview HTML for screenshot capture."""
    if with_key:
        env = dict(os.environ, WEBVIEW_TEST_HTML=str(target))
        subprocess.run(["node", str(ROOT / "tests" / "generate_html.js")], cwd=str(ROOT), env=env, check=True)
        return target
    script = """
    const fs = require('fs');
    const path = require('path');
    const Module = require('module');
    const load = Module._load;
    Module._load = function (name, ...args) {
        return name === 'vscode'
            ? { workspace: { textDocuments: [] }, Uri: { joinPath: (_b, ...parts) => path.join(process.cwd(), ...parts) } }
            : load.call(this, name, ...args);
    };
    const { NormaHub1CSidebarProvider } = require('./out/sidebarProvider');
    Module._load = load;
    const provider = new NormaHub1CSidebarProvider({}, {});
    provider._view = {
        webview: {
            cspSource: 'data:',
            asWebviewUri: file => {
                const p = String(file);
                const mime = p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
                return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
            },
        },
    };
    process.stdout.write(provider._getHtmlForWebview('', undefined, 'gpt-6.1-sol'));
    """
    html = subprocess.run(["node", "-e", script], cwd=str(ROOT), text=True, capture_output=True, check=True).stdout
    target.write_text(html, encoding="utf-8")
    return target


def send(page, payload: dict) -> None:
    """Dispatch a host message event into the controlled Webview."""
    page.evaluate("m => window.dispatchEvent(new MessageEvent('message', {data: m}))", payload)


def capture_all() -> None:
    """Render and save all 4 release screenshots under docs/media/2.0.0/."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="1c-shot-") as tmp_dir:
        tmp = Path(tmp_dir)
        html_path = ensure_test_html(tmp / "webview.html", with_key=True)
        splash_html_path = ensure_test_html(tmp / "splash.html", with_key=False)
        executable = os.getenv("CHROMIUM_PATH") or (
            "/usr/bin/google-chrome"
            if Path("/usr/bin/google-chrome").exists()
            else str(Path.home() / ".cache" / "ms-playwright" / "chromium-1200" / "chrome-linux64" / "chrome")
        )
        launch_kwargs = {
            "headless": True,
            "args": ["--no-sandbox", "--disable-dev-shm-usage"],
        }
        if Path(executable).exists():
            launch_kwargs["executable_path"] = executable

        with sync_playwright() as p:
            browser = p.chromium.launch(**launch_kwargs)
            init_js = """
                localStorage.clear();
                window.__messages = [];
                window.__state = {};
                window.acquireVsCodeApi = () => ({
                    postMessage: message => window.__messages.push(message),
                    getState: () => window.__state,
                    setState: state => { window.__state = state; }
                });
            """

            # 1. Auth Splash (NormaHub 1-click OAuth + manual key + 3rd-party providers button)
            splash_page = browser.new_page(viewport={"width": 440, "height": 780}, device_scale_factor=1.5)
            splash_page.add_init_script(init_js)
            splash_page.goto(splash_html_path.as_uri())
            splash_page.wait_for_timeout(450)
            splash_page.screenshot(path=str(OUT_DIR / "01-auth-splash.png"))
            splash_page.close()

            page = browser.new_page(viewport={"width": 440, "height": 840}, device_scale_factor=1.5)
            page.add_init_script(init_js)
            page.goto(html_path.as_uri())
            page.evaluate("applyTheme('espresso')")

            # 2. AI Cockpit DX (prompt, refinement bar, BSL code studio, local ITS audit + 1-click fix)
            send(page, {
                "type": "editorContext",
                "fileName": "МодульПроведения.bsl",
                "isBsl": True,
                "hasSelection": False,
            })
            send(page, {
                "type": "metadataResult",
                "name": "УТ11",
                "objectsCount": 42,
                "error": None,
            })
            page.fill("#cockpitPromptInput", "Остатки по @РегистрНакопления.ОстаткиТоваров на дату")
            send(page, {
                "type": "queryResult",
                "code": (
                    "Запрос = Новый Запрос;\n"
                    "Запрос.Текст = \"ВЫБРАТЬ\n"
                    "|  Ост.Номенклатура,\n"
                    "|  Ост.Склад,\n"
                    "|  Ост.КоличествоОстаток\n"
                    "|ИЗ РегистрНакопления.ОстаткиТоваров\n"
                    "|  .Остатки(&ДатаДок) КАК Ост\n"
                    "|ГДЕ Ост.КоличествоОстаток > 0\";\n"
                    "Запрос.УстановитьПараметр(\"ДатаДок\", Дата);"
                ),
                "previewId": "shot-1",
                "targetName": "МодульПроведения.bsl",
                "sourceCurrent": True,
                "comparisonAvailable": True,
                "reviewAvailable": True,
                "refinable": True,
                "iteration": 2,
                "taskKind": "query",
                "message": "Черновик готов. Проверьте по конфигурации.",
                "auditTotal": 1,
                "auditIssues": [
                    {
                        "rule": "ITS-QUERY-001",
                        "line": 7,
                        "message": "Добавьте отбор в параметры виртуальной таблицы Остатки().",
                    }
                ],
            })
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(OUT_DIR / "02-cockpit-dx.png"))

            # 3. 1C Tools Catalog
            page.evaluate("selectSubTool('tools')")
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(OUT_DIR / "03-tools-catalog.png"))

            # 4. Settings: Multi-provider selector (NormaHub + OpenAI / Gemini / DeepSeek / OpenRouter / Ollama / LM Studio)
            page.evaluate("selectSubTool('settings')")
            send(page, {
                "type": "sidebarStatus",
                "hasKey": True,
                "maskedKey": "AIza...demo",
                "isCustomEndpoint": True,
                "providerId": "gemini",
                "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
                "providerKeyPlaceholder": "AIza...",
                "customReasoningModel": "gemini-2.5-pro",
                "customAutocompleteModel": "gemini-2.5-flash",
                "customModel": "gemini-2.5-pro / inline: gemini-2.5-flash",
                "suggestedModels": ["gemini-2.5-pro", "gemini-2.5-flash"],
                "gatewayStatusLabel": "Ключ принят",
                "gatewayStatusBadge": "badge-ok",
                "gatewayActive": True,
                "balanceDisplay": "Активна модель gemini-2.5-pro (inline: gemini-2.5-flash)",
                "objectsCount": 42,
                "metadataLabel": "Метаданные: 42 объектов",
            })
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(OUT_DIR / "04-providers-settings.png"))

            browser.close()

    for img in sorted(OUT_DIR.glob("*.png")):
        size = img.stat().st_size
        if size == 0 or size > MAX_PNG_BYTES:
            raise AssertionError(f"Screenshot {img.name} invalid size: {size} bytes (max {MAX_PNG_BYTES})")
        print(f"Captured {img.relative_to(ROOT)} ({size} bytes)")


if __name__ == "__main__":
    capture_all()
