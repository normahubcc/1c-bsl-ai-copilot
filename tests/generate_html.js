const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const Module = require('module');

// Render through the actual provider, including its bundled visual modules.
execSync('npm run compile', {
    cwd: path.join(__dirname, '..')
});
const load = Module._load;
Module._load = function (name, ...args) {
    return name === 'vscode' ? { workspace: { textDocuments: [] }, Uri: { joinPath: (_base, ...parts) => path.join(__dirname, '..', ...parts) } } : load.call(this, name, ...args);
};
const { NormaHub1CSidebarProvider } = require('../out/sidebarProvider');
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
const htmlOutput = provider._getHtmlForWebview('FAKE_TEST_KEY_NEVER_USE', { status: 'active' }, 'gpt-6.1-sol');

const outPath = process.env.WEBVIEW_TEST_HTML || path.join(require('os').tmpdir(), '1c-copilot-webview-test.html');
fs.writeFileSync(outPath, htmlOutput, 'utf8');
console.log('Generated webview HTML at:', outPath, 'Length:', htmlOutput.length);
