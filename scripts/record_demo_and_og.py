#!/usr/bin/env python3
"""Render silent 20s workflow GIF/MP4 demo, 1280x640 Social Preview, and 12 CIS/EE native screenshots."""

import base64
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Dict

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MEDIA_DIR = ROOT / "docs" / "media" / "2.0.0"
CIS_ASSETS_DIR = Path(
    os.getenv(
        "CIS_ASSETS_DIR",
        "/home/user/AI-Notes/NormaHub-GitHub/1c-bsl-ai-copilot/launch-wave-v2.0.0-2026-12/assets",
    )
)
FFMPEG_BIN = shutil.which("ffmpeg") or "/home/user/.local/bin/ffmpeg"

CIS_EE_LOCALES = ["kk", "be", "uk", "uz", "ky", "az", "hy", "ka", "ro", "de", "pl", "vi"]


def resolve_chromium() -> str:
    env_path = os.getenv("CHROMIUM_PATH", "").strip()
    if env_path and Path(env_path).exists():
        return env_path
    for candidate in (
        "/home/user/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
    ):
        if Path(candidate).exists():
            return candidate
    return "/usr/bin/chromium"


def build_webview_html(target: Path) -> Path:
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
    process.stdout.write(provider._getHtmlForWebview('nr_demo_preview_only', { status: 'active', balanceRub: 0, availableModels: ['deepseek-v4.1-flash-1017', 'gpt-6.1-sol'] }, 'auto'));
    """
    html = subprocess.run(["node", "-e", script], cwd=str(ROOT), text=True, capture_output=True, check=True).stdout
    target.write_text(html, encoding="utf-8")
    return target


def load_host_catalogues() -> Dict[str, Dict[str, str]]:
    script = (
        "const {UI_LANGUAGE_CODES}=require('./out/shared/i18n/languages');"
        "const {getWebviewCatalogue}=require('./out/shared/i18n/locales');"
        "const m={};for(const c of UI_LANGUAGE_CODES)m[c]=getWebviewCatalogue(c);"
        "process.stdout.write(JSON.stringify(m));"
    )
    raw = subprocess.run(["node", "-e", script], cwd=str(ROOT), text=True, capture_output=True, check=True).stdout
    return json.loads(raw)


def send(page, payload: dict) -> None:
    page.evaluate("m => window.dispatchEvent(new MessageEvent('message', {data: m}))", payload)


def install_vscode_shim(context, catalogues_js: str) -> None:
    context.add_init_script(f"""
        window.__hostCatalogues = {catalogues_js};
        window.acquireVsCodeApi = () => ({{
            postMessage: (m) => {{
                if (m && m.type === 'setUiLanguage' && Object.prototype.hasOwnProperty.call(window.__hostCatalogues, m.language)) {{
                    window.dispatchEvent(new MessageEvent('message', {{
                        data: {{ type: 'uiLanguageChanged', language: m.language, catalogue: window.__hostCatalogues[m.language] }}
                    }}));
                }}
            }},
            getState: () => ({{}}),
            setState: () => {{}}
        }});
    """)


def render_social_preview(browser, cockpit_png_path: Path, og_out: Path) -> None:
    shot_b64 = base64.b64encode(cockpit_png_path.read_bytes()).decode("ascii")
    logo_b64 = base64.b64encode((ROOT / "media" / "1c-icon.svg").read_bytes()).decode("ascii")
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1280px; height: 640px; overflow: hidden;
    background: radial-gradient(circle at 18% 18%, #282230 0%, #141319 52%, #0C0C0E 100%);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    color: #F4F1EA; display: flex; align-items: center; justify-content: space-between;
    padding: 56px 64px; gap: 44px;
  }}
  .left {{ flex: 1; display: flex; flex-direction: column; gap: 22px; max-width: 650px; }}
  .brand {{ display: flex; align-items: center; gap: 14px; }}
  .brand img {{ width: 44px; height: 44px; border-radius: 10px; }}
  .badge {{
    display: inline-block; padding: 6px 12px; border-radius: 999px;
    background: rgba(235, 168, 70, 0.14); border: 1px solid rgba(235, 168, 70, 0.42);
    color: #F5BA62; font-size: 13px; font-weight: 700; letter-spacing: 0.06em;
  }}
  h1 {{ font-size: 50px; line-height: 1.08; font-weight: 800; letter-spacing: -0.025em; }}
  h1 span {{ color: #F5BA62; }}
  .sub {{ font-size: 21px; line-height: 1.42; color: #C9C3B8; }}
  .pills {{ display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 4px; }}
  .pill {{
    background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.11);
    border-radius: 10px; padding: 12px 14px; font-size: 15px; font-weight: 600; color: #EAE4D8;
  }}
  .pill small {{ display: block; font-size: 12px; font-weight: 500; color: #A69F92; margin-top: 3px; }}
  .footer {{ display: flex; gap: 18px; font-size: 14px; color: #9C968A; font-family: monospace; margin-top: 4px; }}
  .right {{
    width: 440px; height: 528px; border-radius: 14px; overflow: hidden;
    border: 1px solid rgba(245, 186, 98, 0.35);
    box-shadow: 0 28px 70px rgba(0, 0, 0, 0.65); background: #16151C; flex-shrink: 0;
  }}
  .right img {{ width: 100%; height: 100%; object-fit: cover; object-position: top center; }}
</style></head>
<body>
  <div class="left">
    <div class="brand">
      <img src="data:image/svg+xml;base64,{logo_b64}" alt="1C Copilot"/>
      <span class="badge">v2.0.0 PRODUCTION · MIT · NORMAHUB</span>
    </div>
    <h1><span>1C Copilot</span><br/>BSL, AI &amp; 18 MCP Tools</h1>
    <p class="sub">Zero-key offline ITS auditing, @metadata query synthesis, SKD, Managed Forms, CFE 3-way &amp; reversible client DLP for VS Code, Cursor &amp; Claude Code.</p>
    <div class="pills">
      <div class="pill">18 Stdio MCP Tools<small>mcpsheriff 100/100 (A+)</small></div>
      <div class="pill">10/10 Local Bench (33 ms)<small>Ollama $0 &amp; Cloud BYOM</small></div>
      <div class="pill">YAxUnit + Forms + SKD<small>SARIF, CodeClimate &amp; JUnit CI</small></div>
      <div class="pill">14 Native Tier-1 Locales<small>Reversible DLP Secret Masking</small></div>
    </div>
    <div class="footer">npx -y @normahub/1c-copilot-mcp · github.com/normahubcc/1c-bsl-ai-copilot</div>
  </div>
  <div class="right"><img src="data:image/png;base64,{shot_b64}" alt="Panel"/></div>
</body></html>"""
    ctx = browser.new_context(viewport={"width": 1280, "height": 640}, device_scale_factor=1)
    p = ctx.new_page()
    p.set_content(html, wait_until="load")
    p.screenshot(path=str(og_out))
    ctx.close()


def record_demo_20s(browser, webview_uri: str, catalogues_js: str, mp4_out: Path, gif_out: Path) -> None:
    """Record a crisp 20-second silent workflow demo (@metadata -> query -> auto ITS fix)."""
    frames_dir = Path(tempfile.mkdtemp(prefix="1c-demo-frames-"))
    try:
        ctx = browser.new_context(viewport={"width": 860, "height": 760}, device_scale_factor=1)
        install_vscode_shim(ctx, catalogues_js)
        page = ctx.new_page()
        page.goto(webview_uri)
        page.wait_for_load_state("domcontentloaded")
        send(page, {
            "type": "sidebarStatus",
            "hasKey": False,
            "gatewayStatusLabel": "Автономный локальный режим (18 MCP + БСП 3.1)",
            "gatewayStatusBadge": "badge-ok",
            "gatewayActive": False,
            "providerId": "ollama",
            "isCustomEndpoint": True,
            "customReasoningModel": "qwen2.5-coder:14b",
            "balanceDisplay": "Локальный Ollama ($0) + 18 локальных инструментов",
            "objectsCount": 48,
            "metadataLabel": "Метаданные УТ11: 48 объектов",
        })
        send(page, {
            "type": "editorContext",
            "fileName": "МодульПроведения.bsl",
            "isBsl": True,
            "hasSelection": False,
        })
        send(page, {
            "type": "metadataResult",
            "name": "УправлениеТорговлей11",
            "objectsCount": 48,
            "error": None,
        })
        page.evaluate("selectSubTool('ai-overview')")

        frame_idx = 0

        def snap(repeat: int = 1) -> None:
            nonlocal frame_idx
            png = page.screenshot()
            for _ in range(repeat):
                (frames_dir / f"f_{frame_idx:04d}.png").write_bytes(png)
                frame_idx += 1

        # 5 fps base * 100 frames = 20.0 seconds exact!
        # Stage 1 (0..3s, 15 frames): Clean Cockpit + Metadata badge
        snap(10)

        # Type prompt trigger with @РегистрНакопления -> show mention menu
        page.fill("#cockpitPromptInput", "Остатки на дату по @Регистр")
        send(page, {
            "type": "metadataSuggestions",
            "tokenStart": 18,
            "items": [
                {"token": "@РегистрНакопления.ТоварыНаСкладах", "kind": "РегистрНакопления", "detail": "Измерения: Номенклатура, Склад; Ресурсы: Количество"},
                {"token": "@Документ.РеализацияТоваровУслуг", "kind": "Документ", "detail": "Реквизиты: Дата, Организация, Склад"},
                {"token": "@Справочник.Номенклатура", "kind": "Справочник", "detail": "Реквизиты: Артикул, ЕдиницаИзмерения"},
            ],
        })
        snap(15)

        # Stage 2 (5..8s): Selected @mention, prompt ready
        send(page, {"type": "metadataSuggestions", "tokenStart": 18, "items": []})
        page.fill("#cockpitPromptInput", "Остатки по @РегистрНакопления.ТоварыНаСкладах с проверкой ИТС")
        snap(10)

        # Stage 3 (8..13s): Streaming draft -> completed with ITS-QUERY-001 hint
        send(page, {"type": "taskState", "busy": True})
        send(page, {
            "type": "taskStream",
            "target": "query",
            "text": 'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ\n|\tОст.Номенклатура,\n|\tОст.КоличествоОстаток\n|ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки КАК Ост";',
        })
        snap(10)
        send(page, {"type": "taskState", "busy": False})
        initial_code = (
            'Запрос = Новый Запрос;\n'
            'Запрос.Текст = "ВЫБРАТЬ\n'
            '|\tОст.Номенклатура,\n'
            '|\tОст.Склад,\n'
            '|\tОст.КоличествоОстаток\n'
            '|ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки КАК Ост";\n'
            'Результат = Запрос.Выполнить();'
        )
        send(page, {
            "type": "queryResult",
            "code": initial_code,
            "previewId": "demo-v1",
            "targetName": "МодульПроведения.bsl",
            "sourceCurrent": True,
            "comparisonAvailable": True,
            "reviewAvailable": True,
            "refinable": True,
            "iteration": 1,
            "taskKind": "query",
            "message": "Черновик готов. Обнаружено замечание ИТС.",
            "auditTotal": 1,
            "auditIssues": [
                {
                    "rule": "ITS-QUERY-001",
                    "line": 6,
                    "message": "Передайте условие отбора в параметры виртуальной таблицы Остатки(&ДатаДок, ).",
                }
            ],
        })
        snap(18)

        # Stage 4 (13..20s): Auto-fixed v2 after clicking "Исправить замечания ИТС"
        fixed_code = (
            'Запрос = Новый Запрос;\n'
            'Запрос.Текст = "ВЫБРАТЬ\n'
            '|\tОст.Номенклатура,\n'
            '|\tОст.Склад,\n'
            '|\tОст.КоличествоОстаток\n'
            '|ИЗ РегистрНакопления.ТоварыНаСкладах.Остатки(&ДатаДок, Склад = &Склад) КАК Ост\n'
            '|ГДЕ Ост.КоличествоОстаток > 0";\n'
            'Запрос.УстановитьПараметр("ДатаДок", Дата);\n'
            'Запрос.УстановитьПараметр("Склад", Склад);\n'
            'Результат = Запрос.Выполнить();'
        )
        send(page, {
            "type": "queryResult",
            "code": fixed_code,
            "previewId": "demo-v2",
            "targetName": "МодульПроведения.bsl",
            "sourceCurrent": True,
            "comparisonAvailable": True,
            "reviewAvailable": True,
            "refinable": True,
            "iteration": 2,
            "taskKind": "query",
            "message": "✓ Исправлено по ИТС (0 замечаний).",
            "auditTotal": 0,
            "auditIssues": [],
        })
        snap(37)
        ctx.close()

        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-framerate", "5",
                "-i", str(frames_dir / "f_%04d.png"),
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                "-an", str(mp4_out),
            ],
            check=True,
            capture_output=True,
        )
        palette = frames_dir / "palette.png"
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-framerate", "5",
                "-i", str(frames_dir / "f_%04d.png"),
                "-vf", "scale=760:-1:flags=lanczos,palettegen=stats_mode=diff",
                str(palette),
            ],
            check=True,
            capture_output=True,
        )
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-framerate", "5",
                "-i", str(frames_dir / "f_%04d.png"),
                "-i", str(palette),
                "-lavfi", "scale=760:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3",
                str(gif_out),
            ],
            check=True,
            capture_output=True,
        )
    finally:
        shutil.rmtree(frames_dir, ignore_errors=True)


def capture_cis_ee_locales(browser, webview_uri: str, catalogues_js: str) -> None:
    CIS_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(viewport={"width": 400, "height": 840}, device_scale_factor=2)
    install_vscode_shim(ctx, catalogues_js)
    page = ctx.new_page()
    page.goto(webview_uri)
    page.wait_for_load_state("domcontentloaded")
    send(page, {
        "type": "sidebarStatus",
        "hasKey": False,
        "gatewayStatusLabel": "Автономный локальный режим",
        "gatewayStatusBadge": "badge-ok",
        "gatewayActive": False,
        "providerId": "ollama",
        "isCustomEndpoint": True,
        "objectsCount": 42,
        "metadataLabel": "Метаданные: 42 объектов",
    })
    page.evaluate("selectSubTool('guide'); openMasterGuideStep(1);")
    for lang in CIS_EE_LOCALES:
        page.select_option("#uiLanguageSelector", lang)
        page.wait_for_timeout(120)
        page.screenshot(path=str(CIS_ASSETS_DIR / f"ui-{lang}.png"))
    ctx.close()


def main() -> int:
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    catalogues_js = json.dumps(load_host_catalogues(), ensure_ascii=False).replace("<", "\\u003c")
    with tempfile.TemporaryDirectory(prefix="1c-media-") as tmp:
        html_path = build_webview_html(Path(tmp) / "webview.html")
        uri = html_path.as_uri()
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=resolve_chromium(),
                headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage"],
            )
            record_demo_20s(
                browser,
                uri,
                catalogues_js,
                MEDIA_DIR / "demo-20s.mp4",
                MEDIA_DIR / "demo-20s.gif",
            )
            cockpit_shot = MEDIA_DIR / "02-cockpit-dx.png"
            if cockpit_shot.exists():
                render_social_preview(browser, cockpit_shot, MEDIA_DIR / "social-preview-1280x640.png")
            capture_cis_ee_locales(browser, uri, catalogues_js)
            browser.close()

    gif_size = (MEDIA_DIR / "demo-20s.gif").stat().st_size
    mp4_size = (MEDIA_DIR / "demo-20s.mp4").stat().st_size
    og_size = (MEDIA_DIR / "social-preview-1280x640.png").stat().st_size
    print(f"Generated demo-20s.gif ({gif_size} B), demo-20s.mp4 ({mp4_size} B), social-preview ({og_size} B)")
    assert gif_size < 4 * 1024 * 1024, f"GIF too large: {gif_size}"
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
