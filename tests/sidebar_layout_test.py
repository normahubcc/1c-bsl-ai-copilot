"""Sidebar reading/layout checks with controlled messages, no live AI or IDE claims."""
import json
import os
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HTML = Path(os.getenv("WEBVIEW_TEST_HTML", "/tmp/1c-copilot-webview-test.html"))
OUT = Path(os.getenv("SIDEBAR_LAYOUT_EVIDENCE", "/tmp/copilot-sidebar-layout"))


def run():
    OUT.mkdir(parents=True, exist_ok=True)
    checks = []
    markdown_report = """## Расчёт суммы

Функция **РассчитатьСумму** вычисляет сумму с процентной скидкой.

| Параметр | Назначение |
| --- | --- |
| `Количество` | Количество товара или услуги |
| `Цена` | Цена за единицу |
| `СкидкаПроцентов` | Процент скидки; по умолчанию `0` |

Расчёт выполняется в три шага:

1. `Количество * Цена` — сумма без скидки.
2. Применить скидку.
3. Округлить результат до двух знаков.

```bsl
Возврат Окр(Количество * Цена * (1 - СкидкаПроцентов / 100), 2);
```

> AI-объяснение: проверьте выводы на своих данных.
"""
    rendered = subprocess.run(
        ['node', '-e', "const fs=require('fs');process.stdout.write(require('./out/shared/markdown/render').renderExplanationMarkdown(fs.readFileSync(0,'utf8')));"],
        input=markdown_report, text=True, capture_output=True, check=True,
        cwd=Path(__file__).resolve().parent.parent,
    ).stdout
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        for width in [280, 320, 390, 720]:
            page = browser.new_page(viewport={"width": width, "height": 800})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.add_init_script("""
                window.__messages = []; window.__state = {};
                window.acquireVsCodeApi = () => ({
                    postMessage: m => __messages.push(m), getState: () => __state,
                    setState: s => window.__state = s
                });
            """)
            page.goto(HTML.as_uri())
            page.evaluate("selectSubTool('audit')")

            def send(message):
                page.evaluate("m => window.dispatchEvent(new MessageEvent('message', {data:m}))", message)

            for language in ["ru", "en"]:
                page.select_option("#uiLanguageSelector", language)
                assert not page.locator("#auditSnippetDetails").evaluate("el => el.open")
                button = page.locator('button[data-action="auditActiveFile"]')
                expect(button).to_be_visible()
                assert button.bounding_box()["y"] < 290, "Primary action is buried below decoration"
                button.click()
                assert page.evaluate("__messages.at(-1).type") == "auditSelection"
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, language)
                icon = page.locator('.top-navbar .brand-badge').bounding_box()
                assert icon['width'] == 28 and icon['height'] == 28, icon

                report = ("Объяснение расчёта суммы и скидки. " * 12 + "\n\n") * 8
                report += '<script>window.__injected = true</script>'
                send({"type": "explainResult", "report": report, "previewId": "report-7"})
                expect(page.locator("#explainOutput")).to_have_text(report)
                assert page.locator("#explainOutput").evaluate("el => getComputedStyle(el).maxHeight") == "none"
                assert page.locator("#explainOutput").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                assert page.evaluate("window.__injected !== true")
                # Wheel over the answer must reach its final line in the actual scroll owner.
                page.locator('#explainOutput').focus()
                page.mouse.move(width / 2, 400)
                assert page.evaluate("document.elementFromPoint(innerWidth / 2, 400).id === 'explainOutput'")
                before = page.evaluate('document.body.scrollTop')
                page.mouse.wheel(0, 500)
                page.wait_for_function('(before) => document.body.scrollTop > before', arg=before)
                assert page.evaluate('document.body.scrollTop') > before
                page.keyboard.press('Control+End')
                page.wait_for_function('() => document.body.scrollTop + document.body.clientHeight >= document.body.scrollHeight - 2')
                assert page.locator('#explainOutput').evaluate('el => el.getBoundingClientRect().bottom <= innerHeight'), 'End of explanation is unreachable'
                page.keyboard.press('Control+Home')
                page.wait_for_function('() => document.body.scrollTop === 0')
                page.locator("#openExplanation").click()
                assert page.evaluate("__messages.at(-1)") == {"type": "openResult", "previewId": "report-7"}
                page.evaluate("document.body.scrollTop = 0")
                send({"type": "explainResult", "report": markdown_report, "reportHtml": rendered, "previewId": "markdown-8"})
                expect(page.locator('#explainOutput table')).to_be_visible()
                expect(page.locator('#explainOutput h2')).to_have_text('Расчёт суммы')
                expect(page.locator('#explainOutput tbody tr')).to_have_count(3)
                expect(page.locator('#explainOutput ol > li')).to_have_count(3)
                expect(page.locator('#explainOutput pre code')).to_have_class('language-bsl')
                assert page.locator('#explainOutput').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
                assert page.locator('.explanation-result').evaluate('el => getComputedStyle(el).backgroundColor !== getComputedStyle(document.body).backgroundColor')
                page.screenshot(path=str(OUT / f"audit-{width}-{language}.png"))

                details = page.locator("#auditSnippetDetails > summary")
                details.focus()
                page.keyboard.press("Enter")
                expect(page.locator("#auditSnippetInput")).to_be_visible()
                assert page.locator("#auditSnippetInput").bounding_box()["height"] >= 220
                page.locator("#auditSnippetInput").fill("Вставленный = 9;")
                send({"type": "editorContext", "fileName": "test.bsl", "isBsl": True,
                      "hasSelection": True, "selectedText": "Выделенный = 1;", "lineCount": 1})
                page.evaluate("explainSnippet(true)")
                assert page.evaluate("__messages.at(-1).code") == "Выделенный = 1;"
                expect(page.locator("#openExplanation")).to_be_hidden()
                send({"type": "explainResult", "error": "Сеть недоступна"})
                expect(page.locator("#openExplanation")).to_be_hidden()
                assert page.locator("#explainOutput").get_attribute("data-preview-id") == ""
                page.evaluate("document.getElementById('auditSnippetDetails').open = false; document.body.scrollTop = 0")
                checks.append({"width": width, "language": language, "passed": True})

            send({"type": "navigateTool", "tool": "audit", "selectedText": "Итог = 2;"})
            assert page.locator("#auditSnippetDetails").evaluate("el => el.open")
            expect(page.locator("#auditSnippetInput")).to_have_value("Итог = 2;")
            assert not errors, errors
            page.close()
        browser.close()
    (OUT / "results.json").write_text(json.dumps(checks, ensure_ascii=False, indent=2))
    print(f"Sidebar layout: {len(checks)} width/language checks passed; controlled browser only. Evidence: {OUT}")


if __name__ == "__main__":
    run()
