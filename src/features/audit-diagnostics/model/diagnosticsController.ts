import * as vscode from 'vscode';
import { StandardsChecker } from '../../../standardsChecker';
import { AuditOptions } from '../../../entities/audit/model/policy';
import { isBslDocument } from '../../../shared/config/workspace';
import { StandardIssue } from '../../../types';

export const DEFAULT_DIAGNOSTICS_DEBOUNCE_MS = 350;
export const MAX_CACHED_DIAGNOSTIC_DOCS = 64;

export interface DiagnosticsControllerOptions {
    readonly getDisabledRules: (doc: vscode.TextDocument) => readonly string[];
    readonly translate: (text: string) => string;
    readonly debounceMs?: number;
    readonly auditCode?: (code: string, options?: AuditOptions) => StandardIssue[];
}

interface CachedDiagnosticsEntry {
    readonly document: vscode.TextDocument;
    readonly version: number;
    readonly disabledKey: string;
    readonly issues: StandardIssue[];
}

/**
 * Debounces live keystroke diagnostics and memoizes StandardsChecker results
 * per (document URI, version, auditDisabledRules) with bounded LRU eviction.
 */
export class BSLDiagnosticsController implements vscode.Disposable {
    private readonly cache = new Map<string, CachedDiagnosticsEntry>();
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    private readonly debounceMs: number;
    private readonly auditCode: (code: string, options?: AuditOptions) => StandardIssue[];
    private disposed = false;

    constructor(
        private readonly diagnostics: vscode.DiagnosticCollection,
        private readonly options: DiagnosticsControllerOptions
    ) {
        const rawDebounce = options.debounceMs;
        this.debounceMs = typeof rawDebounce === 'number' && Number.isFinite(rawDebounce) && rawDebounce >= 0
            ? rawDebounce
            : DEFAULT_DIAGNOSTICS_DEBOUNCE_MS;
        this.auditCode = options.auditCode ?? StandardsChecker.auditCode.bind(StandardsChecker);
    }

    private normalizeDisabledRules(document: vscode.TextDocument): { key: string; rules: string[] } {
        const raw = this.options.getDisabledRules(document) || [];
        const unique = [...new Set(raw.map(item => String(item).trim()).filter(Boolean))];
        const sorted = [...unique].sort();
        return { key: sorted.join(','), rules: unique };
    }

    private cancelTimer(uriKey: string): void {
        const existing = this.timers.get(uriKey);
        if (existing !== undefined) {
            clearTimeout(existing);
            this.timers.delete(uriKey);
        }
    }

    public getIssues(document: vscode.TextDocument): StandardIssue[] {
        if (this.disposed || !isBslDocument(document) || document.isClosed) {
            return [];
        }
        const uriKey = document.uri.toString();
        const { key, rules } = this.normalizeDisabledRules(document);
        const cached = this.cache.get(uriKey);
        if (cached && cached.document === document && cached.version === document.version && cached.disabledKey === key) {
            this.cache.delete(uriKey);
            this.cache.set(uriKey, cached);
            return cached.issues;
        }

        const issues = this.auditCode(document.getText(), { disabledRules: rules })
            .filter(issue => issue.rule !== 'INPUT-EMPTY');

        if (this.cache.has(uriKey)) {
            this.cache.delete(uriKey);
        }
        this.cache.set(uriKey, {
            document,
            version: document.version,
            disabledKey: key,
            issues
        });
        if (this.cache.size > MAX_CACHED_DIAGNOSTIC_DOCS) {
            const oldestKey = this.cache.keys().next().value;
            if (oldestKey !== undefined) {
                this.cache.delete(oldestKey);
            }
        }
        return issues;
    }

    public updateNow(document: vscode.TextDocument): void {
        if (this.disposed) {
            return;
        }
        const uriKey = document.uri.toString();
        this.cancelTimer(uriKey);

        if (!isBslDocument(document) || document.isClosed) {
            this.clearDocument(document.uri);
            return;
        }

        const issues = this.getIssues(document);
        const translate = this.options.translate;
        const lineCount = Math.max(1, document.lineCount || 1);

        const items = issues.map(issue => {
            const line = Math.max(0, Math.min(lineCount - 1, issue.line - 1));
            const end = document.lineCount > 0
                ? document.lineAt(line).range.end
                : new vscode.Position(0, 0);
            const severity = issue.severity === 'error'
                ? vscode.DiagnosticSeverity.Error
                : issue.severity === 'warning'
                    ? vscode.DiagnosticSeverity.Warning
                    : vscode.DiagnosticSeverity.Information;
            const diagnostic = new vscode.Diagnostic(
                new vscode.Range(new vscode.Position(line, 0), end),
                `[${issue.rule}] ${translate(issue.message)}`,
                severity
            );
            diagnostic.code = issue.rule;
            diagnostic.source = '1C ITS';
            if (typeof vscode.DiagnosticRelatedInformation === 'function' && typeof vscode.Location === 'function') {
                diagnostic.relatedInformation = [new vscode.DiagnosticRelatedInformation(
                    new vscode.Location(document.uri, new vscode.Range(line, 0, line, 0)),
                    translate(issue.suggestion)
                )];
            }
            return diagnostic;
        });

        this.diagnostics.set(document.uri, items);
    }

    public schedule(document: vscode.TextDocument): void {
        if (this.disposed) {
            return;
        }
        const uriKey = document.uri.toString();
        if (!isBslDocument(document) || document.isClosed) {
            if (this.cache.has(uriKey) || this.timers.has(uriKey)) {
                this.clearDocument(document.uri);
            }
            return;
        }
        this.cancelTimer(uriKey);
        const timer = setTimeout(() => {
            this.timers.delete(uriKey);
            if (!this.disposed && !document.isClosed) {
                this.updateNow(document);
            }
        }, this.debounceMs);
        this.timers.set(uriKey, timer);
    }

    public refreshOpenDocuments(documents: readonly vscode.TextDocument[]): void {
        if (this.disposed) {
            return;
        }
        for (const document of documents) {
            if (isBslDocument(document) && !document.isClosed) {
                this.updateNow(document);
            }
        }
    }

    public clearDocument(uri: vscode.Uri): void {
        const uriKey = uri.toString();
        this.cancelTimer(uriKey);
        this.cache.delete(uriKey);
        this.diagnostics.delete(uri);
    }

    public dispose(): void {
        this.disposed = true;
        for (const timer of this.timers.values()) {
            clearTimeout(timer);
        }
        this.timers.clear();
        this.cache.clear();
    }
}
