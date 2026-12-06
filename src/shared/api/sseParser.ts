import { StringDecoder } from 'node:string_decoder';
import { safeGatewayCode } from './gatewayErrors';

export const MAX_SSE_BODY_BYTES = 2 * 1024 * 1024;

export interface SseUsage {
    promptTokens?: number;
    completionTokens?: number;
    reasoningTokens?: number;
}

export interface SseParsedState {
    readonly content: string;
    readonly finishReason?: string;
    readonly usage?: SseUsage;
    readonly done: boolean;
    readonly receivedTokens: boolean;
}

export class SseMidStreamError extends Error {
    readonly code?: string;
    constructor(code?: unknown) {
        super('Ошибка шлюза в потоке генерации.');
        this.name = 'SseMidStreamError';
        this.code = safeGatewayCode(code);
    }
}

function validTokenCount(value: unknown): number | undefined {
    return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000_000
        ? (value as number)
        : undefined;
}

/**
 * Parses OpenAI-compatible Server-Sent Events (`text/event-stream`) across arbitrary
 * network chunk and UTF-8 multibyte boundaries without leaking raw provider payloads.
 */
export class SseStreamParser {
    private readonly decoder = new StringDecoder('utf8');
    private lineBuffer = '';
    private totalBytes = 0;
    private content = '';
    private finishReason?: string;
    private usage?: SseUsage;
    private done = false;
    private _receivedTokens = false;

    constructor(private readonly maxBytes = MAX_SSE_BODY_BYTES) {}

    public get receivedTokens(): boolean {
        return this._receivedTokens;
    }

    public feed(chunk: Buffer | string, onDelta?: (delta: string, accumulated: string) => void): void {
        const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk.length;
        this.totalBytes += bytes;
        if (this.totalBytes > this.maxBytes) {
            throw new Error('Ответ шлюза превышает допустимый размер.');
        }

        const decoded = typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
        if (!decoded) {
            return;
        }

        this.lineBuffer += decoded;
        const lines = this.lineBuffer.split(/\r?\n/);
        this.lineBuffer = lines.pop() ?? '';
        for (const line of lines) {
            this.processLine(line, onDelta);
        }
    }

    public end(onDelta?: (delta: string, accumulated: string) => void): SseParsedState {
        const tail = this.decoder.end();
        if (tail) {
            this.lineBuffer += tail;
        }
        if (this.lineBuffer.length > 0) {
            const finalLine = this.lineBuffer;
            this.lineBuffer = '';
            this.processLine(finalLine, onDelta);
        }

        return {
            content: this.content,
            finishReason: this.finishReason,
            usage: this.usage ? { ...this.usage } : undefined,
            done: this.done,
            receivedTokens: this._receivedTokens
        };
    }

    private processLine(rawLine: string, onDelta?: (delta: string, accumulated: string) => void): void {
        const line = rawLine.trimEnd();
        if (!line || line.startsWith(':')) {
            return;
        }
        if (!line.startsWith('data:')) {
            return;
        }

        let payload = line.slice(5);
        if (payload.startsWith(' ')) {
            payload = payload.slice(1);
        }
        if (!payload) {
            return;
        }
        if (payload === '[DONE]') {
            this.done = true;
            return;
        }

        let parsed: any;
        try {
            parsed = JSON.parse(payload);
        } catch {
            throw new Error('Ошибка парсинга ответа шлюза.');
        }

        if (parsed && typeof parsed === 'object' && parsed.error) {
            throw new SseMidStreamError(parsed.error?.code);
        }

        // Anthropic `/v1/messages` SSE events (`message_start`, `content_block_delta`, `message_delta`, `message_stop`)
        if (parsed?.type === 'message_start') {
            const inputTokens = validTokenCount(parsed.message?.usage?.input_tokens);
            if (inputTokens !== undefined) {
                this.usage = { ...(this.usage || {}), promptTokens: inputTokens };
            }
            return;
        }
        if (parsed?.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && typeof parsed.delta.text === 'string' && parsed.delta.text.length > 0) {
            const textChunk = parsed.delta.text;
            this._receivedTokens = true;
            this.content += textChunk;
            if (this.content.length > this.maxBytes) {
                throw new Error('Ответ шлюза превышает допустимый размер.');
            }
            if (onDelta) {
                try {
                    onDelta(textChunk, this.content);
                } catch {
                    // Presentation callback errors cannot disrupt transport.
                }
            }
            return;
        }
        if (parsed?.type === 'message_delta') {
            const stopReason = parsed.delta?.stop_reason;
            if (typeof stopReason === 'string' && stopReason) {
                this.finishReason = stopReason === 'end_turn' ? 'stop' : (stopReason === 'max_tokens' ? 'length' : stopReason);
            }
            const outputTokens = validTokenCount(parsed.usage?.output_tokens);
            if (outputTokens !== undefined) {
                this.usage = { ...(this.usage || {}), completionTokens: outputTokens };
            }
            return;
        }
        if (parsed?.type === 'message_stop') {
            this.done = true;
            return;
        }

        if (parsed?.usage && typeof parsed.usage === 'object') {
            const promptTokens = validTokenCount(parsed.usage.prompt_tokens);
            const completionTokens = validTokenCount(parsed.usage.completion_tokens);
            const reasoningTokens = validTokenCount(parsed.usage.completion_tokens_details?.reasoning_tokens);
            if (promptTokens !== undefined || completionTokens !== undefined || reasoningTokens !== undefined) {
                this.usage = {
                    ...(promptTokens !== undefined ? { promptTokens } : {}),
                    ...(completionTokens !== undefined ? { completionTokens } : {}),
                    ...(reasoningTokens !== undefined ? { reasoningTokens } : {})
                };
            }
        }

        const choice = parsed?.choices?.[0];
        if (!choice || typeof choice !== 'object') {
            return;
        }

        if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
            this.finishReason = choice.finish_reason;
        }

        const deltaContent = choice.delta?.content;
        const messageContent = !this._receivedTokens ? choice.message?.content : undefined;
        const chunkText = typeof deltaContent === 'string'
            ? deltaContent
            : typeof messageContent === 'string'
                ? messageContent
                : undefined;

        if (typeof chunkText === 'string' && chunkText.length > 0) {
            this._receivedTokens = true;
            this.content += chunkText;
            if (this.content.length > this.maxBytes) {
                throw new Error('Ответ шлюза превышает допустимый размер.');
            }
            if (onDelta) {
                try {
                    onDelta(chunkText, this.content);
                } catch {
                    // Presentation callback errors cannot disrupt transport.
                }
            }
        }
    }
}

/** Strips leading/trailing Markdown code fences while streaming draft code to UI. */
export function stripMarkdownCodeFenceStreaming(raw: string): string {
    if (typeof raw !== 'string') {
        return '';
    }
    let text = raw.replace(/^\s*```(?:bsl|1c|gherkin|feature)?[ \t]*\r?\n/i, '');
    text = text.replace(/\r?\n```[ \t]*$/, '');
    return text;
}
