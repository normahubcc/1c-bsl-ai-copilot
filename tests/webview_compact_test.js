const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const { compactCss, compactHtmlMarkup, compactInlineScript } = require('../out/shared/webview/compact');

// 1. compactCss preserves calc(), media conditions, quoted data URIs, and drops comments/excess whitespace
{
    const sampleCss = `
    /* Header comment */
    :root {
        --select-chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E");
    }
    @media (max-width: 579px) and (min-width: 220px) {
        .btn-group button { flex: 1 1 calc(50% - 6px); color: #fff; }
    }
    `;
    const result = compactCss(sampleCss);
    assert.ok(!result.includes('Header comment'), 'Block comment should be stripped');
    assert.ok(result.includes('calc(50% - 6px)'), 'calc() math spacing must remain intact');
    assert.ok(result.includes(') and (min-width:220px)'), 'Media query combinator spacing must remain intact');
    assert.ok(result.includes('url("data:image/svg+xml,%3Csvg'), 'data:image SVG URL must remain intact');
    assert.ok(!result.includes(';}'), 'Trailing semicolon before brace should be stripped');
}

// 2. compactHtmlMarkup preserves <pre> and <textarea> whitespace verbatim while compacting layout tags
{
    const sampleHtml = `
    <!-- Section comment -->
    <div class="box">
        <textarea id="t">Line 1
    Line 2</textarea>
        <pre id="p">  indented
    code</pre>
    </div>
    `;
    const result = compactHtmlMarkup(sampleHtml);
    assert.ok(!result.includes('Section comment'), 'HTML comments should be stripped');
    assert.ok(result.includes('Line 1\n    Line 2'), 'Textarea content must remain verbatim');
    assert.ok(result.includes('  indented\n    code'), 'Pre content must remain verbatim');
}

// 3. compactInlineScript preserves URLs and multiline template literals
{
    const sampleJs = `
        // Line comment to strip
        const url = "https://api.normahub.cc/v1";
        const tpl = \`line1
            line2\`;
    `;
    const result = compactInlineScript(sampleJs);
    assert.ok(!result.includes('Line comment to strip'), 'Standalone // comment line should be stripped');
    assert.ok(result.includes('https://api.normahub.cc/v1'), 'URL inside quotes must stay intact');
    assert.ok(result.includes('line1\n            line2'), 'Multiline template literal indentation must stay intact');
}

// 4. Generated Webview HTML stays strictly under 280 KB (well under 320 KB gate) with zero unsafe-inline
{
    const api = {
        workspace: { textDocuments: [], workspaceFolders: [], getConfiguration: () => ({ get: (_k, d) => d }) },
        Uri: { joinPath: (_base, ...parts) => path.join(__dirname, '..', ...parts), parse: v => v },
    };
    const load = Module._load;
    Module._load = function (name, ...args) {
        return name === 'vscode' ? api : load.call(this, name, ...args);
    };
    const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
    Module._load = load;
    const provider = new NormaHub1CSidebarProvider({ fsPath: path.resolve(__dirname, '..') }, {});
    provider._view = {
        webview: {
            cspSource: "'self'",
            asWebviewUri: file => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`,
        },
    };
    const html = provider._getHtmlForWebview('FAKE_TEST_KEY_NEVER_USE', { status: 'active' }, 'gpt-6.1-sol');
    const bytes = Buffer.byteLength(html, 'utf8');
    assert.ok(bytes < 280 * 1024, `Expected compacted Webview HTML < 280 KB, got ${bytes} bytes`);
    assert.ok(!html.includes("'unsafe-inline'"), 'Webview CSP must not contain unsafe-inline');
    assert.match(html, /style-src 'nonce-[^']+'; script-src 'nonce-[^']+';/);
    console.log(`Webview compaction passed: ${bytes} bytes (${(bytes / 1024).toFixed(1)} KB), strict nonce CSP.`);
}
