import * as vscode from 'vscode';

export interface SecurityAuditEvent {
    readonly timestamp: string;
    readonly endpointHost: string;
    readonly model: string;
    readonly streaming: boolean;
    readonly status: 'ok' | 'error' | 'cancelled';
    readonly dlpRedactions: number;
    readonly dlpCategories: Readonly<Record<string, number>>;
    readonly promptTokens?: number;
    readonly completionTokens?: number;
    readonly durationMs?: number;
}

const MAX_AUDIT_RING_SIZE = 100;
const auditRing: SecurityAuditEvent[] = [];
let auditOutputChannel: vscode.OutputChannel | undefined;

function getOutputChannel(): vscode.OutputChannel | undefined {
    if (auditOutputChannel) return auditOutputChannel;
    if (typeof vscode.window?.createOutputChannel === 'function') {
        auditOutputChannel = vscode.window.createOutputChannel('1C Copilot Security Audit');
    }
    return auditOutputChannel;
}

/**
 * Records metadata-only outbound LLM audit events (host, model, DLP redaction counts, token counts).
 * Never stores prompts, source code, URL credentials, or API keys.
 */
export function recordSecurityAuditEvent(event: SecurityAuditEvent, writeToChannel = false): void {
    auditRing.push(event);
    if (auditRing.length > MAX_AUDIT_RING_SIZE) {
        auditRing.shift();
    }
    if (!writeToChannel) {
        return;
    }
    const channel = getOutputChannel();
    if (!channel) return;
    const summary = {
        ts: event.timestamp,
        host: event.endpointHost,
        model: event.model,
        stream: event.streaming,
        status: event.status,
        dlpRedactions: event.dlpRedactions,
        ...(event.dlpRedactions > 0 ? { dlpCategories: event.dlpCategories } : {}),
        ...(event.promptTokens !== undefined ? { promptTokens: event.promptTokens } : {}),
        ...(event.completionTokens !== undefined ? { completionTokens: event.completionTokens } : {}),
        ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
    };
    channel.appendLine(JSON.stringify(summary));
}

export function getRecentSecurityAuditEvents(): readonly SecurityAuditEvent[] {
    return [...auditRing];
}

export function clearSecurityAuditEvents(): void {
    auditRing.length = 0;
}
