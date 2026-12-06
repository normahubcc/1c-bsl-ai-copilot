#!/usr/bin/env node
/** Build externalized Webview CSS (`dist/webview.css`) and pre-minified static JS (`dist/webview-static.min.js`). */
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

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
    const { sha256Text } = require(path.join(OUT_DIR, 'shared', 'lib', 'sha256.js'));
    const { getStaticWebviewClientScript } = require(path.join(OUT_DIR, 'shared', 'webview', 'clientScript.js'));

    const rawCssSource = `${workspaceStyles}\n${authSplashStyles}`;
    const cssHash = sha256Text(rawCssSource);
    const rawCompactedCss = compactCss(rawCssSource);
    const minifiedCss = esbuild.transformSync(rawCompactedCss, { loader: 'css', minify: true, charset: 'utf8' }).code.trimEnd();
    fs.mkdirSync(DIST_DIR, { recursive: true });
    const cssPath = path.join(DIST_DIR, 'webview.css');
    const cssPayload = `/*sha256:${cssHash}*/\n${minifiedCss}\n`;
    fs.writeFileSync(cssPath, cssPayload, 'utf8');
    const cssBytes = Buffer.byteLength(cssPayload, 'utf8');

    const rawStaticJs = getStaticWebviewClientScript();
    const rawHash = sha256Text(rawStaticJs);
    const minifiedJs = esbuild.transformSync(rawStaticJs, { loader: 'js', minify: true, charset: 'utf8' }).code.trimEnd();
    const jsPath = path.join(DIST_DIR, 'webview-static.min.js');
    const jsPayload = `/*sha256:${rawHash}*/\n${minifiedJs}\n`;
    fs.writeFileSync(jsPath, jsPayload, 'utf8');
    const jsBytes = Buffer.byteLength(jsPayload, 'utf8');

    console.log(`Built dist/webview.css (${cssBytes} bytes) and dist/webview-static.min.js (${jsBytes} bytes)`);
}

if (require.main === module) {
    buildWebviewAssets();
}

module.exports = { buildWebviewAssets };
