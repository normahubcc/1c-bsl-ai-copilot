"""Playwright checks for Norma Studio v2 non-ASCII Auth Splash."""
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
    """Render Webview HTML with no API key so Auth Splash is active on startup."""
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
    """Return a browser evaluation function measuring WCAG contrast on splash elements."""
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
        const bgMain = css.getPropertyValue('--bg-main');
        const titleEl = getComputedStyle(document.getElementById('authSplashTitle'));
        const subtitleEl = getComputedStyle(document.getElementById('authSplashSubtitle'));
        const cta = getComputedStyle(document.getElementById('authSignInBtn'));
        const guest = getComputedStyle(document.getElementById('authContinueGuestBtn'));
        const res = {
            title: ratio(titleEl.color, bgMain),
            subtitle: ratio(subtitleEl.color, bgMain),
            cta: ratio(cta.color, cta.backgroundColor),
            guest: ratio(guest.color, bgMain),
        };
        probe.remove();
        return res;
    }"""


def canvas_non_empty(page, canvas_id: str) -> int:
    """Count non-transparent pixels painted on the radial dot-wave canvas."""
    return page.evaluate(f"""() => {{
        const c = document.getElementById({canvas_id!r});
        if (!c || c.width === 0 || c.height === 0) return 0;
        const ctx = c.getContext('2d');
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let colored = 0;
        for (let i = 0; i < data.length; i += 16) {{
            if (data[i + 3] > 0) colored++;
        }}
        return colored;
    }}""")


def make_vscode_init_script():
    return """
        window.__messages = [];
        window.__state = {};
        window.acquireVsCodeApi = () => ({
            postMessage: m => window.__messages.push(m),
            getState: () => window.__state,
            setState: s => { window.__state = s || {}; },
        });
    """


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

        # Flow 1: Norma Studio v2 Splash (non-ASCII dot-wave canvas, official emblem, title/subtitle, 2-tier dock)
        context = browser.new_context(viewport={"width": 360, "height": 760})
        context.add_init_script(make_vscode_init_script())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(HTML.as_uri())

        expect(page.locator("#authSplash")).to_be_visible()
        assert page.locator("#welcomeModal").count() == 0
        expect(page.locator(".top-navbar")).to_be_hidden()

        for sel in [
            "#authSplashBgCanvas",
            "#authSplashEmblem",
            "#authSplashTitle",
            "#authSplashSubtitle",
            ".auth-provider-card",
            "#authToggleKeyBtn",
            "#authContinueGuestBtn",
        ]:
            expect(page.locator(sel)).to_be_visible()

        for removed_sel in [
            "#nhAsciiStage",
            "#nhAsciiLogoCanvas",
            ".nh-ascii-wordmark",
            ".nh-ascii-tag",
            ".auth-splash-topbar",
            "#authSplashLangSelect",
            "#authSplashThemeBtn",
        ]:
            assert page.locator(removed_sel).count() == 0, f"Unexpected element {removed_sel} on v2 Auth Splash"

        emblem_img = page.locator("#authSplashEmblem img.auth-emblem-img")
        expect(emblem_img).to_be_visible()
        assert page.evaluate("""() => {
            const img = document.querySelector('#authSplashEmblem img.auth-emblem-img');
            return Boolean(img && img.complete && img.naturalWidth >= 64);
        }"""), "Official Norma logo image failed to load in splash emblem"

        emblem_box_360 = page.locator("#authSplashEmblem").bounding_box()
        assert abs(emblem_box_360["width"] - 86) <= 1 and abs(emblem_box_360["height"] - 86) <= 1, emblem_box_360

        page.wait_for_timeout(120)
        assert canvas_non_empty(page, "authSplashBgCanvas") > 20, "Dot-wave background canvas did not paint in dark theme"
        assert page.evaluate("authSplashRunning === true"), "Splash animation loop should be running while visible"

        hero_box = page.locator(".auth-splash-hero").bounding_box()
        hero_center_y = hero_box["y"] + hero_box["height"] * 0.5
        assert 760 * 0.18 <= hero_center_y <= 760 * 0.56, f"Expected hero centered vertically, got {hero_center_y} ({hero_box})"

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
        guest_bg_dark = page.evaluate("getComputedStyle(document.getElementById('authContinueGuestBtn')).backgroundColor")
        assert guest_bg_dark == "rgba(0, 0, 0, 0)", f"Expected transparent guest link in dark theme, got {guest_bg_dark}"

        # Save dark 360px & 720px preview screenshots
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-360.png"))
        page.set_viewport_size({"width": 720, "height": 760})
        page.wait_for_timeout(80)
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-720.png"))

        # Light theme preview + dot canvas, solid purple CTA, and transparent guest link
        page.set_viewport_size({"width": 360, "height": 760})
        page.evaluate("applyTheme('warm-sand')")
        page.wait_for_timeout(160)
        assert canvas_non_empty(page, "authSplashBgCanvas") > 20, "Dot-wave background canvas did not paint in light theme"
        cta_style_light = page.evaluate("""() => {
            const s = getComputedStyle(document.getElementById('authSignInBtn'));
            return { bg: s.backgroundColor, color: s.color, bgImg: s.backgroundImage, borderTopWidth: s.borderTopWidth };
        }""")
        assert cta_style_light["bg"] == "rgb(109, 40, 217)" and cta_style_light["color"] == "rgb(255, 255, 255)", cta_style_light
        assert cta_style_light["bgImg"] == "none", cta_style_light
        assert cta_style_light["borderTopWidth"] == "0px", cta_style_light
        guest_bg_light = page.evaluate("getComputedStyle(document.getElementById('authContinueGuestBtn')).backgroundColor")
        assert guest_bg_light == "rgba(0, 0, 0, 0)", f"Expected transparent guest link in light theme, got {guest_bg_light}"
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-light-360.png"))

        # Compact 220px responsive check
        page.evaluate("applyTheme('espresso')")
        page.set_viewport_size({"width": 220, "height": 700})
        page.wait_for_timeout(100)
        emblem_box_220 = page.locator("#authSplashEmblem").bounding_box()
        assert abs(emblem_box_220["width"] - 72) <= 1 and abs(emblem_box_220["height"] - 72) <= 1, emblem_box_220
        page.screenshot(path=str(SCREENSHOT_DIR / "auth-splash-dark-220.png"))
        page.set_viewport_size({"width": 360, "height": 760})
        page.wait_for_timeout(60)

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
        expect(page.locator("#authSplashTitle")).to_have_text("1C Copilot")
        expect(page.locator("#authSplashSubtitle")).to_have_text(
            "Engineering BSL AI assistant, query builders, and ITS standards auditing"
        )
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
                assert c["subtitle"] >= 4.5, (lang, theme, c)
                assert c["cta"] >= 4.5, (lang, theme, c)
                assert c["guest"] >= 4.5, (lang, theme, c)
                for width in (220, 250, 280, 320, 390, 720):
                    page.set_viewport_size({"width": width, "height": 700})
                    page.wait_for_timeout(20)
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (lang, theme, width)
                    clipped = page.evaluate("""() => [...document.querySelectorAll('#authSplash button, #authSplash input, #authSplash select, #authSplashEmblem, #authSplashTitle, #authSplashSubtitle')]
                        .filter(e => e.getClientRects().length)
                        .map(e => ({ id: e.id || e.className, rect: e.getBoundingClientRect() }))
                        .filter(e => e.rect.left < -1 || e.rect.right > innerWidth + 1)""")
                    assert not clipped, (lang, theme, width, clipped)

        # Non-Norma key pasted on splash shows suggestion button & sends atomic saveProviderKey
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

        # Flow 2: Fresh unauthorized splash -> "Продолжить автономно" -> workspace
        ctx2 = browser.new_context(viewport={"width": 360, "height": 760})
        ctx2.add_init_script(make_vscode_init_script())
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
        ctx2b.add_init_script(make_vscode_init_script())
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

        # Flow 2c: Master Guide button on splash dismisses splash and opens #tab-guide
        ctx2c = browser.new_context(viewport={"width": 360, "height": 760})
        ctx2c.add_init_script(make_vscode_init_script())
        p2c = ctx2c.new_page()
        p2c_errors = []
        p2c.on("pageerror", lambda err: p2c_errors.append(str(err)))
        p2c.goto(HTML.as_uri())
        expect(p2c.locator("#authMasterGuideBtn")).to_be_visible()
        p2c.locator("#authMasterGuideBtn").click()
        expect(p2c.locator("#authSplash")).to_be_hidden()
        expect(p2c.locator("#tab-guide")).to_be_visible()
        expect(p2c.locator("#guideStepCounter")).to_have_text("Шаг 1 из 5")
        assert not p2c_errors, p2c_errors
        ctx2c.close()

        # Flow 3: prefers-reduced-motion -> renders static dot field with animation loop off
        ctx3 = browser.new_context(viewport={"width": 360, "height": 760}, reduced_motion="reduce")
        ctx3.add_init_script(make_vscode_init_script())
        p3 = ctx3.new_page()
        p3_errors = []
        p3.on("pageerror", lambda err: p3_errors.append(str(err)))
        p3.goto(HTML.as_uri())
        p3.wait_for_timeout(80)
        assert canvas_non_empty(p3, "authSplashBgCanvas") > 20, "Reduced-motion dot wave must still paint a static frame"
        assert p3.evaluate("authSplashRunning === false"), "Reduced-motion must not start rAF loop"
        assert not p3_errors, p3_errors
        ctx3.close()

        browser.close()
    print("Norma Studio v2 auth splash webview checks passed.")


if __name__ == "__main__":
    run()
