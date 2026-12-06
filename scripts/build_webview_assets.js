#!/usr/bin/env node
/** Build externalized Webview CSS bundle (`dist/webview.css`) from compiled TS modules. */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'out');
const DIST_DIR = path.join(ROOT, 'dist');

function buildWebviewAssets() {
    const stylesEntry = path.join(OUT_DIR, 'workspaceStyles.js');
    if (!fs.existsSync(stylesEntry)) {
        throw new Error('Compiled out/workspaceStyles.js is missing. Run `tsc -p ./` first.');
    }
    const { workspaceStyles } = require(stylesEntry);
    const { authSplashStyles } = require(path.join(OUT_DIR, 'features', 'onboarding', 'ui', 'authSplash.js'));
    const { compactCss } = require(path.join(OUT_DIR, 'shared', 'webview', 'compact.js'));

    const compactedCss = compactCss(`${workspaceStyles}\n${authSplashStyles}`);
    fs.mkdirSync(DIST_DIR, { recursive: true });
    const outPath = path.join(DIST_DIR, 'webview.css');
    fs.writeFileSync(outPath, `${compactedCss}\n`, 'utf8');
    const bytes = Buffer.byteLength(compactedCss, 'utf8') + 1;
    console.log(`Built dist/webview.css (${bytes} bytes)`);
}

if (require.main === module) {
    buildWebviewAssets();
}

module.exports = { buildWebviewAssets };
