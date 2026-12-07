/** Deterministic zero-dependency compactors to keep Webview HTML slim under strict CSP. */

/** Compact CSS while preserving quoted strings, url(...) literals, media keywords and math expressions. */
export function compactCss(css: string): string {
    const out: string[] = [];
    const n = css.length;
    let i = 0;

    while (i < n) {
        const ch = css[i];
        const next = css[i + 1];

        // Preserve string literals ("..." or '...') verbatim
        if (ch === '"' || ch === "'") {
            const quote = ch;
            const start = i;
            i++;
            while (i < n) {
                if (css[i] === '\\' && i + 1 < n) {
                    i += 2;
                    continue;
                }
                if (css[i] === quote) {
                    i++;
                    break;
                }
                i++;
            }
            out.push(css.slice(start, i));
            continue;
        }

        // Preserve url(...) verbatim (including data:image/svg+xml URIs)
        if ((ch === 'u' || ch === 'U') && css.slice(i, i + 4).toLowerCase() === 'url(') {
            const start = i;
            i += 4;
            let depth = 1;
            while (i < n && depth > 0) {
                const c = css[i];
                if (c === '"' || c === "'") {
                    const q = c;
                    i++;
                    while (i < n) {
                        if (css[i] === '\\' && i + 1 < n) { i += 2; continue; }
                        if (css[i] === q) { i++; break; }
                        i++;
                    }
                    continue;
                }
                if (c === '(') depth++;
                else if (c === ')') depth--;
                i++;
            }
            out.push(css.slice(start, i));
            continue;
        }

        // Strip block comments outside strings / url()
        if (ch === '/' && next === '*') {
            const end = css.indexOf('*/', i + 2);
            i = end === -1 ? n : end + 2;
            continue;
        }

        // Collapse whitespace outside strings
        if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
            while (i < n && (css[i] === ' ' || css[i] === '\t' || css[i] === '\r' || css[i] === '\n')) {
                i++;
            }
            const prevOut = out.length ? out[out.length - 1] : '';
            const prevChar = prevOut ? prevOut[prevOut.length - 1] : '';
            const nextChar = i < n ? css[i] : '';
            // Drop space directly around { } ; , and after : in declarations
            if (!prevChar || !nextChar) continue;
            if ('{};,>'.includes(prevChar) || '{};,>'.includes(nextChar)) continue;
            if (prevChar === ':') continue;
            if (prevChar === ')' && nextChar === '{') continue;
            out.push(' ');
            continue;
        }

        // Drop trailing semicolon immediately before '}'
        if (ch === ';' && next === '}') {
            i++;
            continue;
        }

        out.push(ch);
        i++;
    }

    return out
        .join('')
        .replace(/;\}/g, '}')
        .trim();
}

/** Compact HTML template lines outside <pre> and <textarea> while stripping HTML comments. */
export function compactHtmlMarkup(html: string): string {
    const protectedBlocks: string[] = [];
    const masked = html.replace(/<(pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi, match => {
        const idx = protectedBlocks.length;
        protectedBlocks.push(match);
        return `__HTML_PROTECTED_${idx}__`;
    });

    let compacted = masked
        .replace(/<!--[\s\S]*?-->/g, '')
        .split(/\r?\n/)
        .map(line => line.replace(/[ \t]{2,}/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
        .replace(/(<([a-zA-Z0-9-]+)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*>)([^<]+)(<\/\2>)/g, (full, openTag, _tag, key, text, closeTag) =>
            text === key ? `${openTag}${closeTag}` : full
        )
        .replace(/\s(placeholder|title|aria-label|label)="([^"]*)"(?=[^>]*\sdata-i18n-\1="\2")/g, '')
        .replace(/\sdata-prompt="([^"]*)"(?=[^>]*\sdata-i18n-prompt="\1")/g, '');

    while (compacted.includes('>\n<')) {
        compacted = compacted.replace(/>\n</g, '><');
    }

    return compacted.replace(/__HTML_PROTECTED_(\d+)__/g, (_m, idx) => {
        const block = protectedBlocks[Number(idx)];
        if (/^<textarea\b/i.test(block)) {
            const gt = block.indexOf('>');
            if (gt !== -1) {
                const openTag = block.slice(0, gt + 1)
                    .replace(/\s(placeholder|title|aria-label|label)="([^"]*)"(?=[^>]*\sdata-i18n-\1="\2")/g, '');
                return openTag + block.slice(gt + 1);
            }
        }
        return block;
    });
}

const COMPACT_JOIN_PUNCTUATORS = new Set([',', ';', '(', ')', '[', ']', '{', '}', '?', ':', '=', '&', '|', '<', '>']);
const REGEX_PREV_WORD_RE = /^(?:return|case|throw|in|of|delete|void|typeof|yield|await|else|do)$/;
const REGEX_PREV_CHAR_RE = /[=([,:;!&|?{}~^*/%+\-<>]/;

/** Compact a single non-template JS line while preserving strings and regex literals verbatim. */
function compactJsStatementLine(line: string): string {
    const out: string[] = [];
    const n = line.length;
    let i = 0;
    let lastSigChar = '';
    let lastWord = '';

    const pushToken = (segment: string, sigChar: string, word = '') => {
        out.push(segment);
        lastSigChar = sigChar;
        lastWord = word;
    };

    while (i < n) {
        const ch = line[i];

        if (ch === ' ' || ch === '\t') {
            while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
            if (out.length === 0 || i >= n) continue;
            if (line[i] === '/' && line[i + 1] === '/') continue;
            const prevOut = out[out.length - 1];
            const prevChar = prevOut[prevOut.length - 1];
            const nextChar = line[i];
            if (COMPACT_JOIN_PUNCTUATORS.has(prevChar) || COMPACT_JOIN_PUNCTUATORS.has(nextChar)) {
                // Keep space if 'return' etc. precedes '('? No, return(x) is valid JS; only avoid merging identifier chars (none are in punctuators).
                continue;
            }
            out.push(' ');
            continue;
        }

        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            const start = i;
            i++;
            while (i < n) {
                if (line[i] === '\\' && i + 1 < n) {
                    i += 2;
                    continue;
                }
                if (line[i] === quote) {
                    i++;
                    break;
                }
                i++;
            }
            pushToken(line.slice(start, i), quote);
            continue;
        }

        if (ch === '/' && line[i + 1] === '/') {
            break;
        }

        if (ch === '/' && line[i + 1] === '*') {
            const closeIdx = line.indexOf('*/', i + 2);
            if (closeIdx !== -1) {
                i = closeIdx + 2;
                continue;
            }
        }

        const isRegexStart = ch === '/' && (
            lastSigChar === ''
            || REGEX_PREV_CHAR_RE.test(lastSigChar)
            || REGEX_PREV_WORD_RE.test(lastWord)
        );
        if (isRegexStart) {
            const start = i;
            i++;
            let inCharClass = false;
            while (i < n) {
                const rc = line[i];
                if (rc === '\\' && i + 1 < n) {
                    i += 2;
                    continue;
                }
                if (rc === '[') {
                    inCharClass = true;
                } else if (rc === ']' && inCharClass) {
                    inCharClass = false;
                } else if (rc === '/' && !inCharClass) {
                    i++;
                    break;
                }
                i++;
            }
            while (i < n && /[dgimsuvy]/.test(line[i])) i++;
            pushToken(line.slice(start, i), '/');
            continue;
        }

        if (/[A-Za-z0-9_$А-Яа-яЁё]/.test(ch)) {
            const start = i;
            while (i < n && /[A-Za-z0-9_$А-Яа-яЁё]/.test(line[i])) i++;
            const word = line.slice(start, i);
            pushToken(word, word[word.length - 1], word);
            continue;
        }

        // Collapse trailing spaces emitted right before a safe punctuator
        if (COMPACT_JOIN_PUNCTUATORS.has(ch) && out.length > 0 && out[out.length - 1] === ' ') {
            out.pop();
        }
        pushToken(ch, ch);
        i++;
    }

    return out.join('').trim();
}

/** Strip safe whitespace, indentation, and comments outside multiline template literals in inline scripts. */
export function compactInlineScript(js: string): string {
    const out: Array<{ text: string; inTemplate: boolean }> = [];
    const n = js.length;
    let i = 0;
    let inTemplateDepth = 0;
    let inBlockComment = false;

    while (i < n) {
        const lineStart = i;
        let lineEnd = js.indexOf('\n', i);
        if (lineEnd === -1) lineEnd = n;
        const line = js.slice(lineStart, lineEnd).replace(/\r$/, '');
        const entryInTemplate = inTemplateDepth > 0;
        let emittedText: string | null = null;

        // Scan the raw line to track multiline template literal boundaries cleanly
        let nextTemplateDepth = inTemplateDepth;
        let j = lineStart;
        while (j < lineEnd) {
            const c = js[j];
            if (nextTemplateDepth === 0) {
                if (c === "'" || c === '"') {
                    const q = c;
                    j++;
                    while (j < lineEnd) {
                        if (js[j] === '\\' && j + 1 < lineEnd) { j += 2; continue; }
                        if (js[j] === q) { j++; break; }
                        j++;
                    }
                    continue;
                }
                if (c === '/' && js[j + 1] === '/') {
                    break;
                }
                if (c === '`') {
                    nextTemplateDepth = 1;
                    j++;
                    continue;
                }
            } else {
                if (c === '\\' && j + 1 < lineEnd) {
                    j += 2;
                    continue;
                }
                if (c === '`') {
                    nextTemplateDepth = 0;
                    j++;
                    continue;
                }
            }
            j++;
        }

        if (!entryInTemplate && nextTemplateDepth === 0) {
            let trimmed = line.trim();
            if (inBlockComment) {
                const closeIdx = trimmed.indexOf('*/');
                if (closeIdx === -1) {
                    i = lineEnd + 1;
                    continue;
                }
                inBlockComment = false;
                trimmed = trimmed.slice(closeIdx + 2).trim();
            }
            if (trimmed.startsWith('/*')) {
                const closeIdx = trimmed.indexOf('*/', 2);
                if (closeIdx === -1) {
                    inBlockComment = true;
                    i = lineEnd + 1;
                    continue;
                }
                trimmed = trimmed.slice(closeIdx + 2).trim();
            }
            if (!trimmed || trimmed.startsWith('//')) {
                i = lineEnd + 1;
                continue;
            }
            emittedText = compactJsStatementLine(trimmed);
            if (!emittedText) {
                i = lineEnd + 1;
                continue;
            }
        } else {
            emittedText = entryInTemplate ? line : line.trim();
        }

        inTemplateDepth = nextTemplateDepth;
        out.push({ text: emittedText, inTemplate: entryInTemplate || inTemplateDepth > 0 });
        i = lineEnd + 1;
    }

    if (out.length === 0) {
        return '';
    }

    const joined: string[] = [out[0].text];
    for (let k = 1; k < out.length; k++) {
        const prev = out[k - 1];
        const curr = out[k];
        const canJoin = !prev.inTemplate
            && !curr.inTemplate
            && (
                /[;{([,]$/.test(prev.text)
                || (prev.text.endsWith('}') && /^(?:else\b|catch\b|finally\b|[)\],;])/.test(curr.text))
            );
        joined.push(canJoin ? curr.text : `\n${curr.text}`);
    }
    return joined.join('');
}
