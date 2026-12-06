"""Playwright checks for BootScreen-style ASCII matrix & 3D ASCII NormaHub Auth Splash."""
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

REPO = Path(__file__).resolve().parent.parent
HTML = Path(os.getenv("AUTH_SPLASH_TEST_HTML", str(Path(tempfile.gettempdir()) / "1c-copilot-auth-splash-test.html")))
SCREENSHOT_DIR = Path(
    os.getenv(
        "AUTH_SPLASH_SCREENSHOT_DIR",
        "/home/user/.gemini/antigravity/brain/56d8747b-b38f-4c88-8574-b84224ec22d1/scratch",
    )
)


def generate_unauthorized_html():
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
    html = subprocess.run(
        ["node", "-e", script],
        cwd=REPO,
        text=True,
        capture_output=True,
        check=True,
    ).stdout
    HTML.write_text(html, encoding="utf-8")


def contrast_script():
    return """() => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        const rgb = value => {
            probe.style.color = value.trim();
            const parts = getComputedStyle(probe).color.match(/[\\d.]+/g).map(Number);
            if (parts.length < 3) return [0, 0, 0];
            const alpha = parts.length === 4 ? parts[3] : 1;
            return parts.slice(0, 3).map(c => c * alpha + 255 * (1 - alpha));
        };
        const lum = color => color.map(c => {
            c /= 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        }).reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => {
            const x = lum(rgb(a)), y = lum(rgb(b));
            return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        const css = getComputedStyle(document.body);
        const cta = getComputedStyle(document.getElementById('authSignInBtn'));
        const guest = getComputedStyle(document.getElementById('authContinueGuestBtn'));
        const res = {
            title: ratio(css.getPropertyValue('--text-main'), css.getPropertyValue('--bg-main')),
            cta: ratio(cta.color, cta.backgroundColor),
            guest: ratio(guest.color, css.getPropertyValue('--bg-main')),
        };
        probe.remove();
        return res;
    }"""


def canvas_non_empty(page, canvas_id: str) -> int:
    return page.evaluate(f"""() => {{
        const c = document.getElementById({canvas_id!r});
        if (!c || c.width === 0 || c.height === 0) return 0;
        const ctx = c.getContext('2d');
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let colored = 0;
        for (let i = 0; i < data.length; i += 16) {{
            if (data[i + 3] > 0 && (data[i] !== 9 || data[i + 1] !== 9 || data[i + 2] !== 13)) colored++;
        }}
        return colored;
    }}""")


def run():
    generate_unauthorized_html()
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    executable = os.getenv("CHROMIUM_PATH") or ("/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else "/usr/bin/google-chrome")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=executable,
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )

        # Flow 1: BootScreen ASCII matrix + 3D ASCII Norma logo, tilt, screenshots, i18n, contrast, responsive & key submit
        context = browser.new_context(viewport={"width": 360, "height": 760})
        context.add_init_script("""
            window.__messages = [];
            window.__state = {};
            window.acquireVsCodeApi = () => ({
                postMessage: m => window.__messages.push(m),
                getState: () => window.__state,
                setState: s => { window.__state = s || {}; },
            });
        """)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(HTML.as_uri())

        expect(page.locator("#authSplash")).to_be_visible()
        assert page.locator("#welcomeModal").count() == 0
        expect(page.locator(".top-navbar")).to_be_hidden()
        expect(page.locator("#authContinueGuestBtn")).to_be_visible()

        for sel in ["#authSplashBgCanvas", "#nhAsciiStage", "#nhAsciiLogoCanvas", ".nh-ascii-wordmark", ".nh-ascii-tag", ".auth-provider-card", "#authToggleKeyBtn"]:
            expect(page.locator(sel)).to_be_visible()

        page.wait_for_timeout(120)
        assert canvas_non_empty(page, "authSplashBgCanvas") > 20, "Background ASCII matrix canvas did not paint"
        assert canvas_non_empty(page, "nhAsciiLogoCanvas") > 20, "3D ASCII Norma logo canvas did not paint"
        assert page.evaluate("authSplashRunning === true"), "Splash animation loop should be running while visible"

        logo_box_360 = page.locator("#nhAsciiLogoCanvas").bounding_box()
        ratio_360 = logo_box_360["width"] / logo_box_360["height"]
        assert 0.85 <= ratio_360 <= 1.35, f"Expected near-square 3D canvas at 360px, got {logo_box_360}"

        # Verify Codex VSIX layout (centered 3D stage + textless bottom-docked CTAs) & solid purple button
        assert page.locator("#authSplashTitle").count() == 0, "Title heading above buttons should be removed"
        assert page.locator(".auth-splash-subtitle").count() == 0, "Subtitle text above buttons should be removed"
        assert page.locator(".auth-splash-topbar").count() == 0, "Topbar language/theme switcher should be removed from splash"
        assert page.locator("#authSplashLangSelect").count() == 0, "Splash language selector should be removed"
        assert page.locator("#authSplashThemeBtn").count() == 0, "Splash theme toggle button should be removed"
        ascii_stage_box = page.locator("#nhAsciiStage").bounding_box()
        stage_center_y = ascii_stage_box["y"] + ascii_stage_box["height"] * 0.5
        assert 760 * 0.22 <= stage_center_y <= 760 * 0.58, f"Expected 3D stage centered vertically, got {stage_center_y} ({ascii_stage_box})"
        sign_in_box = page.locator("#authSignInBtn").bounding_box()
        toggle_box = page.locator("#authToggleKeyBtn").bounding_box()
        guest_box = page.locator("#authContinueGuestBtn").bounding_box()
        assert sign_in_box["y"] >= 760 * 0.55, f"Expected Sign-In button docked in lower half, got {sign_in_box}"
        assert toggle_box["y"] > sign_in_box["y"] and guest_box["y"] > toggle_box["y"], (sign_in_box, toggle_box, guest_box)

        cta_style_dark = page.evaluate("""() => {
            const s = getComputedStyle(document.getElementById('authSignInBtn'));
            return { bg: s.backgroundColor, color: s.color, bgImg: s.backgroundImage, borderTopWidth: s.borderTopWidth };
        }""")
        assert cta_style_dark["bg"] == "rgb(124, 58, 237)" and cta_style_dark["color"] == "rgb(255, 255, 255)", cta_style_dark
        assert cta_style_dark["bgImg"] == "none", cta_style_dark
        assert cta_style_dark["borderTopWidth"] == "0px", cta_style_dark

        # Save dark 360px preview screenshot
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-360.png"))

        # Save dark 720px wide preview screenshot
        page.set_viewport_size({"width": 720, "height": 760})
        page.wait_for_timeout(80)
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-720.png"))

        # Light theme preview screenshot + verify light canvas, solid purple CTA, and no grey pill artifact on guest link
        page.set_viewport_size({"width": 360, "height": 760})
        page.evaluate("applyTheme('warm-sand')")
        page.wait_for_timeout(180)
        assert canvas_non_empty(page, "nhAsciiLogoCanvas") > 20, "3D ASCII Norma logo canvas did not paint in light theme"
        cta_style_light = page.evaluate("""() => {
            const s = getComputedStyle(document.getElementById('authSignInBtn'));
            return { bg: s.backgroundColor, color: s.color, bgImg: s.backgroundImage, borderTopWidth: s.borderTopWidth };
        }""")
        assert cta_style_light["bg"] == "rgb(109, 40, 217)" and cta_style_light["color"] == "rgb(255, 255, 255)", cta_style_light
        assert cta_style_light["bgImg"] == "none", cta_style_light
        assert cta_style_light["borderTopWidth"] == "0px", cta_style_light
        guest_bg = page.evaluate("getComputedStyle(document.getElementById('authContinueGuestBtn')).backgroundColor")
        assert "248, 247, 250" in guest_bg, f"Expected light guest pill background without mid-transition grey, got {guest_bg}"
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-light-360.png"))
        page.evaluate("applyTheme('espresso')")
        page.set_viewport_size({"width": 220, "height": 700})
        page.wait_for_timeout(120)
        logo_box_220 = page.locator("#nhAsciiLogoCanvas").bounding_box()
        ratio_220 = logo_box_220["width"] / logo_box_220["height"]
        assert 0.85 <= ratio_220 <= 1.35, f"Expected near-square 3D canvas at 220px, got {logo_box_220}"
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-220.png"))
        page.set_viewport_size({"width": 360, "height": 760})
        page.wait_for_timeout(60)

        # Interactive 3D tilt on pointer move + drag-to-spin on canvas
        stage_box = page.locator("#authSplash").bounding_box()
        page.mouse.move(stage_box["x"] + stage_box["width"] * 0.85, stage_box["y"] + stage_box["height"] * 0.2)
        page.wait_for_timeout(60)
        rx_val = page.evaluate("document.getElementById('nhAsciiStage').style.getPropertyValue('--nh-rx')")
        ry_val = page.evaluate("document.getElementById('nhAsciiStage').style.getPropertyValue('--nh-ry')")
        assert rx_val.endswith("deg") and ry_val.endswith("deg"), (rx_val, ry_val)

        logo_cx = logo_box_360["x"] + logo_box_360["width"] * 0.5
        logo_cy = logo_box_360["y"] + logo_box_360["height"] * 0.5
        page.mouse.move(logo_cx, logo_cy)
        page.mouse.down()
        page.mouse.move(logo_cx + 60, logo_cy - 24, steps=5)
        drag_yaw = page.evaluate("authSplashDragTargetYaw")
        assert abs(drag_yaw) > 0.2, f"Expected pointer drag on 3D canvas to rotate yaw, got {drag_yaw}"
        page.mouse.up()
        page.wait_for_timeout(40)

        # Manual key & provider card open/close, provider pills, eye toggle, and dark/light screenshots
        page.locator("#authToggleKeyBtn").click()
        expect(page.locator("#authManualKeyBox")).to_be_visible()
        expect(page.locator("#authSplashProviderPills")).to_be_visible()
        expect(page.locator("#authOtherProviderBtn")).to_be_visible()
        page.locator('#authSplashProviderPills [data-splash-provider="gemini"]').click()
        expect(page.locator("#authSplashHostHint")).to_have_text("Шлюз: generativelanguage.googleapis.com")
        expect(page.locator("#authSplashAuthMode")).to_have_text("API Key only")
        expect(page.locator("#authSplashKeyInput")).to_have_attribute("placeholder", "AIza…")
        page.locator('#authSplashProviderPills [data-splash-provider="normahub"]').click()
        expect(page.locator("#authSplashHostHint")).to_have_text("Шлюз: api.normahub.cc")
        expect(page.locator("#authSplashAuthMode")).to_have_text("OAuth + Key")
        expect(page.locator("#authSplashKeyInput")).to_have_attribute("type", "password")
        page.locator("#authSplashEyeBtn").click()
        expect(page.locator("#authSplashKeyInput")).to_have_attribute("type", "text")
        page.locator("#authSplashEyeBtn").click()
        expect(page.locator("#authSplashKeyInput")).to_have_attribute("type", "password")
        page.wait_for_timeout(80)
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-manual-dark-360.png"))
        page.evaluate("applyTheme('warm-sand')")
        page.wait_for_timeout(120)
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-manual-light-360.png"))
        page.evaluate("applyTheme('espresso')")
        page.locator("#authToggleKeyBtn").click()
        expect(page.locator("#authManualKeyBox")).to_be_hidden()

        # RU/EN switching on Auth Splash (with manual key box, hint & error open) -> ZERO Cyrillic in EN
        page.locator("#authSignInBtn").click()
        assert page.evaluate("window.__messages.at(-1).type") == "startNormahubAuth"
        expect(page.locator("#authSplashStatus")).to_be_visible()
        expect(page.locator("#authManualKeyBox")).to_be_visible()
        page.locator("#authSplashSaveBtn").click()
        expect(page.locator("#authSplashKeyError")).to_be_visible()

        page.evaluate("lang => applyUiLanguage(lang)", "en")
        expect(page.locator("#authSignInBtn")).to_contain_text("Sign in with Norma")
        expect(page.locator('#authSplashProviderPills [data-splash-provider="normahub"]')).to_have_text("Norma")
        expect(page.locator("#authToggleKeyBtn")).to_contain_text("API key or custom provider")
        expect(page.locator("#authContinueGuestBtn")).to_contain_text("Continue offline (BSP 3.1, ITS, templates)")
        expect(page.locator("#authSplashHostHint")).to_have_text("Gateway: api.normahub.cc")
        expect(page.locator("#authSplashKeyInput")).to_have_attribute("placeholder", "Paste your nr_hub_… key")
        expect(page.locator("#authSplashEyeBtn")).to_have_attribute("aria-label", "Show API key")
        leftover_cyrillic = page.evaluate("""() => {
            const root = document.getElementById('authSplash');
            const bad = [];
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            let n;
            while ((n = walker.nextNode())) {
                if (n.parentElement.closest('[data-i18n-preserve], style, script')) continue;
                if (n.parentElement.getClientRects().length && /[А-Яа-яЁё]/.test(n.nodeValue)) {
                    bad.push(n.nodeValue.trim());
                }
            }
            return bad;
        }""")
        assert not leftover_cyrillic, f"Untranslated Cyrillic in splash EN mode: {leftover_cyrillic}"

        # Contrast & layout across dark/light themes and widths [220..720]
        for lang in ("ru", "en"):
            page.evaluate("lang => applyUiLanguage(lang)", lang)
            for theme in ("espresso", "warm-sand"):
                page.evaluate("theme => applyTheme(theme)", theme)
                c = page.evaluate(contrast_script())
                assert c["title"] >= 7, (lang, theme, c)
                assert c["cta"] >= 4.5, (lang, theme, c)
                assert c["guest"] >= 4.5, (lang, theme, c)
                for width in (220, 250, 280, 320, 390, 720):
                    page.set_viewport_size({"width": width, "height": 700})
                    page.wait_for_timeout(20)
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (lang, theme, width)
                    clipped = page.evaluate("""() => [...document.querySelectorAll('#authSplash button, #authSplash input, #authSplash select, .nh-ascii-wordmark, #nhAsciiLogoCanvas')]
                        .filter(e => e.getClientRects().length)
                        .map(e => ({ id: e.id || e.className, rect: e.getBoundingClientRect() }))
                        .filter(e => e.rect.left < -1 || e.rect.right > innerWidth + 1)""")
                    assert not clipped, (lang, theme, width, clipped)

        # Non-NormaHub key pasted on splash shows suggestion button & sends atomic saveProviderKey
        save_key_before = page.evaluate("window.__messages.filter(m => m.type === 'saveKey').length")
        page.fill("#authSplashKeyInput", "AIzaSyDemoKey12345678901234567890123456")
        page.locator("#authSplashSaveBtn").click()
        assert page.evaluate("window.__messages.filter(m => m.type === 'saveKey').length") == save_key_before
        expect(page.locator("#authSplashKeyError")).to_be_visible()
        expect(page.locator("#authSplashSuggestRow .auth-splash-suggest-btn")).to_have_count(1)
        page.locator("#authSplashSuggestRow .auth-splash-suggest-btn").first.click()
        assert page.evaluate("window.__messages.filter(m => m.type === 'saveProviderKey').at(-1)") == {
            "type": "saveProviderKey",
            "providerId": "gemini",
            "value": "AIzaSyDemoKey12345678901234567890123456",
        }

        # Manual key submit + sidebarStatus hasKey -> auto-dismiss splash & stop animation loop
        page.fill("#authSplashKeyInput", "nr_hub_demo_test_123456")
        page.locator("#authSplashSaveBtn").click()
        assert page.evaluate("window.__messages.filter(m => m.type === 'saveKey').at(-1).value") == "nr_hub_demo_test_123456"
        page.evaluate("""() => window.dispatchEvent(new MessageEvent('message', {
            data: { type: 'sidebarStatus', hasKey: true, gatewayActive: true, maskedKey: 'nr_hub_d...3456', gatewayStatusLabel: 'Ключ принят', gatewayStatusBadge: 'badge-ok', balanceDisplay: 'OK', metadataLabel: 'Метаданные не найдены', metadataAvailable: false }
        }))""")
        expect(page.locator("#authSplash")).to_be_hidden()
        assert page.locator("#workspaceHero").count() == 0
        expect(page.locator("#tab-ai-overview")).to_be_visible()
        assert page.evaluate("authSplashRunning === false"), "Splash animation loop must stop when splash hides"
        assert not errors, errors
        context.close()

        # Flow 2: Fresh unauthorized splash -> "Продолжить без авторизации" -> workspace (without welcomeModal popup)
        ctx2 = browser.new_context(viewport={"width": 360, "height": 760})
        ctx2.add_init_script("""
            window.__messages = [];
            window.__state = {};
            window.acquireVsCodeApi = () => ({
                postMessage: m => window.__messages.push(m),
                getState: () => window.__state,
                setState: s => { window.__state = s || {}; },
            });
        """)
        p2 = ctx2.new_page()
        p2_errors = []
        p2.on("pageerror", lambda err: p2_errors.append(str(err)))
        p2.goto(HTML.as_uri())
        expect(p2.locator("#authSplash")).to_be_visible()
        p2.locator("#authContinueGuestBtn").click()
        expect(p2.locator("#authSplash")).to_be_hidden()
        assert p2.locator("#welcomeModal").count() == 0
        assert p2.locator("#workspaceHero").count() == 0
        expect(p2.locator("#tab-ai-overview")).to_be_visible()
        expect(p2.locator("#cockpitPromptInput")).to_be_visible()
        assert p2.evaluate("authSplashRunning === false")
        assert not p2_errors, p2_errors
        ctx2.close()

        # Flow 2b: "Свой OpenAI API" pill inside provider card closes splash, opens Settings, focuses #providerPresetSelect
        ctx2b = browser.new_context(viewport={"width": 360, "height": 760})
        ctx2b.add_init_script("""
            window.__messages = [];
            window.__state = {};
            window.acquireVsCodeApi = () => ({
                postMessage: m => window.__messages.push(m),
                getState: () => window.__state,
                setState: s => { window.__state = s || {}; },
            });
        """)
        p2b = ctx2b.new_page()
        p2b_errors = []
        p2b.on("pageerror", lambda err: p2b_errors.append(str(err)))
        p2b.goto(HTML.as_uri())
        p2b.locator("#authToggleKeyBtn").click()
        expect(p2b.locator("#authOtherProviderBtn")).to_be_visible()
        p2b.locator("#authOtherProviderBtn").click()
        expect(p2b.locator("#authSplash")).to_be_hidden()
        expect(p2b.locator("#tab-settings")).to_be_visible()
        assert p2b.evaluate("document.activeElement?.id") == "providerPresetSelect"
        assert not p2b_errors, p2b_errors
        ctx2b.close()

        # Flow 3: prefers-reduced-motion -> renders static non-empty 3D frame with animation loop off
        ctx3 = browser.new_context(viewport={"width": 360, "height": 760}, reduced_motion="reduce")
        ctx3.add_init_script("""
            window.__messages = [];
            window.__state = {};
            window.acquireVsCodeApi = () => ({
                postMessage: m => window.__messages.push(m),
                getState: () => window.__state,
                setState: s => { window.__state = s || {}; },
            });
        """)
        p3 = ctx3.new_page()
        p3_errors = []
        p3.on("pageerror", lambda err: p3_errors.append(str(err)))
        p3.goto(HTML.as_uri())
        p3.wait_for_timeout(80)
        assert canvas_non_empty(p3, "nhAsciiLogoCanvas") > 20, "Reduced-motion 3D logo must still paint a static frame"
        assert p3.evaluate("authSplashRunning === false"), "Reduced-motion must not start rAF loop"
        assert not p3_errors, p3_errors
        ctx3.close()

        browser.close()
    print("BootScreen ASCII 3D auth splash webview checks passed.")


if __name__ == "__main__":
    run()
