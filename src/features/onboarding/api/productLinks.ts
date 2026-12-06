import * as vscode from 'vscode';

const links = {
    auth: 'https://normahub.cc/login',
    privacy: 'https://normahub.cc/privacy',
    terms: 'https://normahub.cc/terms',
    pricing: 'https://normahub.cc/models',
    support: 'https://github.com/normahubcc/1c-bsl-ai-copilot/issues',
} as const;

/** Untrusted Webview input selects a named destination, never an arbitrary URL. */
export async function openProductLink(link: unknown): Promise<void> {
    if (typeof link !== 'string' || !Object.prototype.hasOwnProperty.call(links, link)) return;
    await vscode.env.openExternal(vscode.Uri.parse(links[link as keyof typeof links]));
}

export async function openNormahubAuthLink(state?: string): Promise<string> {
    const url = state ? `${links.auth}?state=${encodeURIComponent(state)}` : links.auth;
    await vscode.env.openExternal(vscode.Uri.parse(url));
    return url;
}
