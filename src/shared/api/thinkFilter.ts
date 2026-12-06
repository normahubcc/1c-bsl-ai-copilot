const LEADING_THINK_RE = /^\s*<think>[\s\S]*?<\/think>\s*/i;
const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/** Strip a leading `<think>...</think>` reasoning block from a completed model response. */
export function stripLeadingThinkBlock(raw: string): string {
    return typeof raw === 'string' ? raw.replace(LEADING_THINK_RE, '') : '';
}

/**
 * Wrap a streaming `onToken(delta, accumulated)` callback so any leading
 * `<think>...</think>` block is suppressed cleanly even across chunk boundaries.
 */
export function createThinkStreamFilter(
    onToken: (delta: string, accumulated: string) => void
): {
    onToken: (delta: string, accumulated: string) => void;
    flush: (finalAccumulated: string) => string;
} {
    let mode: 'pending' | 'in_think' | 'ready' = 'pending';
    let contentStart = 0;
    let emitted = '';

    const emitFromOffset = (accumulated: string, offset: number): void => {
        const nextAcc = accumulated.slice(offset);
        if (nextAcc.length <= emitted.length) {
            return;
        }
        const delta = nextAcc.slice(emitted.length);
        emitted = nextAcc;
        onToken(delta, nextAcc);
    };

    return {
        onToken: (_delta: string, accumulated: string) => {
            if (mode === 'ready') {
                emitFromOffset(accumulated, contentStart);
                return;
            }
            const lower = accumulated.toLowerCase();
            if (mode === 'pending') {
                const wsMatch = accumulated.match(/^\s*/);
                const wsLen = wsMatch ? wsMatch[0].length : 0;
                const afterWs = lower.slice(wsLen);
                if (!afterWs) {
                    return;
                }
                if (afterWs.length < THINK_OPEN.length) {
                    if (THINK_OPEN.startsWith(afterWs)) {
                        return;
                    }
                    mode = 'ready';
                    contentStart = 0;
                    emitFromOffset(accumulated, 0);
                    return;
                }
                if (!afterWs.startsWith(THINK_OPEN)) {
                    mode = 'ready';
                    contentStart = 0;
                    emitFromOffset(accumulated, 0);
                    return;
                }
                mode = 'in_think';
            }

            const wsMatch = accumulated.match(/^\s*/);
            const openEnd = (wsMatch ? wsMatch[0].length : 0) + THINK_OPEN.length;
            const closeIdx = lower.indexOf(THINK_CLOSE, openEnd);
            if (closeIdx === -1) {
                return;
            }
            const afterClose = accumulated.slice(closeIdx + THINK_CLOSE.length);
            const tailWs = afterClose.match(/^\s*/);
            const bodyOffset = closeIdx + THINK_CLOSE.length + (tailWs ? tailWs[0].length : 0);
            if (bodyOffset >= accumulated.length) {
                return;
            }
            mode = 'ready';
            contentStart = bodyOffset;
            emitFromOffset(accumulated, contentStart);
        },
        flush: (finalAccumulated: string) => {
            const stripped = stripLeadingThinkBlock(finalAccumulated);
            if (mode === 'ready') {
                const full = finalAccumulated.slice(contentStart);
                if (full.length > emitted.length) {
                    emitFromOffset(finalAccumulated, contentStart);
                }
                return full;
            }
            if (stripped.length > emitted.length) {
                const delta = stripped.slice(emitted.length);
                emitted = stripped;
                onToken(delta, stripped);
            }
            return stripped;
        },
    };
}
