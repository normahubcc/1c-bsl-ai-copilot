import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { assertAllowedMcpPath } from './shared/security/ignorePolicy';

/**
 * 1C Technological Log (ТЖ - Технологический Журнал) Analyzer v2 (High-Load Workbench).
 * Supports bounded streaming of rphost_*.log files/directories, Lock Wait Graph correlation
 * (WaitConnections <-> t:connectID), Top-N context/SQL offender aggregation, DBMS table &
 * planSQLText analysis, and 1C logcfg.xml preset generation.
 */

export type TechLogEventKind = 'TLOCK' | 'TTIMEOUT' | 'TDEADLOCK' | 'EXCP' | 'SDBL' | 'DBPOSTGRS' | 'DBPOSTGR' | 'DBMSSQL' | 'OTHER';
export type LogCfgPreset = 'locks' | 'slow_sql' | 'exceptions' | 'full_incident';

export interface TechLogEvent {
    timestamp: string;
    durationMicrosec: number;
    durationSec: number;
    event: TechLogEventKind;
    level: number;
    process?: string;
    processName?: string;
    clientId?: string;
    connectId?: string;
    sessionId?: string;
    usr?: string;
    planSqlText?: string;
    rows?: number;
    context?: string;
    contextLocation?: {
        module: string;
        line: number;
        codeSnippet?: string;
    };
    properties: Record<string, string>;
    rawText: string;
}

export interface TechLogDiagnosis {
    severity: 'critical' | 'warning' | 'info';
    category:
        | 'Транзакционные блокировки (TLOCK)'
        | 'Таймаут ожидания блокировки (TTIMEOUT)'
        | 'Взаимные блокировки (TDEADLOCK)'
        | 'Исключение / Ошибка (EXCP)'
        | 'Медленный запрос к СУБД'
        | 'Общий анализ';
    title: string;
    description: string;
    affectedModule?: string;
    affectedLine?: number;
    metrics: {
        durationSec?: number;
        waitConnections?: string;
        connectId?: string;
        regions?: string;
        sqlSnippet?: string;
        dbmsTables?: string[];
        planFindings?: string[];
    };
    recommendations: string[];
}

export interface LockBlockerSummary {
    readonly connectId: string;
    readonly victimCount: number;
    readonly totalBlockedSec: number;
    readonly module?: string;
    readonly line?: number;
    readonly sqlSnippet?: string;
}

export interface TechLogLockGraph {
    readonly edgesCount: number;
    readonly rootBlockers: LockBlockerSummary[];
    readonly chains: string[];
    readonly cycles: string[];
}

export interface TechLogOffenderEntry {
    readonly key: string;
    readonly count: number;
    readonly totalDurationSec: number;
    readonly maxDurationSec: number;
}

export interface TechLogTopSummary {
    readonly topContexts: TechLogOffenderEntry[];
    readonly topSql: TechLogOffenderEntry[];
}

export interface TechLogStreamAnalysis {
    readonly filesScanned: number;
    readonly bytesScanned: number;
    readonly eventsFound: number;
    readonly diagnosesCount: number;
    readonly diagnoses: TechLogDiagnosis[];
    readonly lockGraph: TechLogLockGraph;
    readonly topOffenders: TechLogTopSummary;
    readonly report: string;
}

const MAX_DEFAULT_STREAM_BYTES = 128 * 1024 * 1024;
const MAX_RETAINED_DIAGNOSIS_EVENTS = 500;
const MAX_TOP_BUCKET_KEYS = 2000;
const EVENT_HEADER_RE = /^\d{2}:\d{2}\.\d{4,6}-\d+,\w+,\d+/;

function parseContextLocation(context: string): TechLogEvent['contextLocation'] | undefined {
    const frames = context.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (let i = frames.length - 1; i >= 0; i--) {
        const match = frames[i].match(/^([^:]+?)\s*:\s*(\d+)(?:\s*:\s*(.*))?$/);
        if (!match) continue;
        const lineNum = parseInt(match[2], 10);
        return {
            module: match[1].trim(),
            line: Number.isNaN(lineNum) ? 0 : lineNum,
            codeSnippet: (match[3] || '').trim(),
        };
    }
    return undefined;
}

function escapeXmlAttr(value: string): string {
    return value
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function extractDbmsTables(text: string): string[] {
    if (!text) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    const re = /(?<![A-Za-z0-9_])((?:_AccumRg(?:Tn|T|Agg|St|ChngR)?\d+|_AccumRgOpt|_InfoRg(?:SL|SF|T|ChngR)?\d+|_InfoRgOpt|_AccRg(?:AT\d|ED|CT|ChngR)?\d+|_CRg[A-Za-z]*\d+|_(?:Document|Reference|Enum|Chrc|Acc|CKind|Node|BPr|Task|Const|Seq|DocumentJournal)\d+(?:_VT\d+)?|(?:#tt|pg_temp\.tt|\btt)\d+))(?![A-Za-z0-9_])/gi;
    for (const m of text.matchAll(re)) {
        const token = m[1];
        const low = token.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(token);
        if (out.length >= 12) break;
    }
    return out;
}

export function analyzeSqlPlan(planText: string): string[] {
    if (!planText || !planText.trim()) return [];
    const findings: string[] = [];
    if (/\b(?:Seq\s+Scan|Table\s+Scan)\b/i.test(planText)) {
        findings.push('Обнаружен последовательный скан таблицы (Seq Scan / Table Scan): проверьте индексы и саргабельность WHERE.');
    }
    if (/\bClustered\s+Index\s+Scan\b/i.test(planText)) {
        findings.push('Обнаружен Clustered Index Scan по всей таблице/разделу: проверьте селективность условий отбора.');
    }
    if (/\b(?:Key\s+Lookup|RID\s+Lookup)\b/i.test(planText)) {
        findings.push('Обнаружен Key Lookup / RID Lookup: рассмотрите покрывающий индекс (INCLUDE) или уменьшение выбираемых полей.');
    }
    if (/\bNested\s+Loops?\b/i.test(planText) && /\b(?:Seq\s+Scan|Table\s+Scan)\b/i.test(planText)) {
        findings.push('Nested Loop в сочетании со сканом (риск O(N*M) деградации): рассмотрите временную таблицу с ИНДЕКСИРОВАТЬ ПО.');
    }
    if (/\b(?:Sort|External\s+Sort)\b/i.test(planText) && /\bdisk\b/i.test(planText)) {
        findings.push('Обнаружена внешняя сортировка с выгрузкой на диск.');
    }
    return findings;
}

export function normalizeSqlFingerprint(sql: string): string {
    return sql
        .replace(/'(?:''|[^'])*'/g, "'?'")
        .replace(/\b\d+(?:\.\d+)?\b/g, '?')
        .replace(/(#tt|pg_temp\.tt)\d+/gi, '$1N')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
}

interface StreamingBucket {
    count: number;
    totalDurationSec: number;
    maxDurationSec: number;
}

function eventPriorityTier(ev: TechLogEvent): number {
    if (ev.event === 'TDEADLOCK' || ev.event === 'TTIMEOUT' || ev.event === 'EXCP') return 2;
    if (ev.event === 'TLOCK') return 1;
    return 0;
}

function isLowerCandidate(candidate: TechLogEvent, incumbent: TechLogEvent): boolean {
    const tierA = eventPriorityTier(candidate);
    const tierB = eventPriorityTier(incumbent);
    if (tierA !== tierB) return tierA < tierB;
    return candidate.durationSec < incumbent.durationSec;
}
interface ConnActivity {
    lastDurationSec: number;
    module?: string;
    line?: number;
    sqlSnippet?: string;
}

class TechLogStreamAccumulator {
    public eventsFound = 0;
    private readonly contextBuckets = new Map<string, StreamingBucket>();
    private readonly sqlBuckets = new Map<string, StreamingBucket>();
    private readonly connActivity = new Map<string, ConnActivity>();
    private readonly waitEdges: Array<{ waiter: string; blocker: string; durationSec: number; waiterModule?: string; waiterLine?: number }> = [];
    private readonly diagnosisCandidates: TechLogEvent[] = [];

    private addBucket(map: Map<string, StreamingBucket>, key: string, durationSec: number) {
        if (!key) return;
        const existing = map.get(key);
        if (existing) {
            existing.count += 1;
            existing.totalDurationSec += durationSec;
            if (durationSec > existing.maxDurationSec) existing.maxDurationSec = durationSec;
            return;
        }
        if (map.size >= MAX_TOP_BUCKET_KEYS) return;
        map.set(key, { count: 1, totalDurationSec: durationSec, maxDurationSec: durationSec });
    }

    public push(ev: TechLogEvent): void {
        this.eventsFound += 1;

        if (ev.contextLocation?.module) {
            const ctxKey = `${ev.contextLocation.module}:${ev.contextLocation.line || 0}`;
            this.addBucket(this.contextBuckets, ctxKey, ev.durationSec);
        }
        const sql = ev.properties['Sql'] || ev.properties['sql'] || '';
        if (sql) {
            const fp = normalizeSqlFingerprint(sql);
            this.addBucket(this.sqlBuckets, fp, ev.durationSec);
        }

        if (ev.connectId) {
            const prev = this.connActivity.get(ev.connectId);
            const isSlowerOrEqual = !prev || ev.durationSec >= prev.lastDurationSec;
            if (isSlowerOrEqual) {
                this.connActivity.set(ev.connectId, {
                    lastDurationSec: Math.max(prev?.lastDurationSec ?? 0, ev.durationSec),
                    module: ev.contextLocation?.module ?? prev?.module,
                    line: ev.contextLocation?.line ?? prev?.line,
                    sqlSnippet: sql ? sql.slice(0, 140) : prev?.sqlSnippet,
                });
            } else if (prev && !prev.sqlSnippet && sql) {
                this.connActivity.set(ev.connectId, {
                    ...prev,
                    sqlSnippet: sql.slice(0, 140),
                });
            }
        }

        const rawBlockers = ev.properties['WaitConnections'] || ev.properties['waitConnections'] || '';
        if (rawBlockers && (ev.event === 'TLOCK' || ev.event === 'TTIMEOUT')) {
            const waiter = ev.connectId || `ev@${ev.timestamp}`;
            for (const token of rawBlockers.split(/[,;\s]+/)) {
                const blocker = token.trim();
                if (!blocker || !/^\d+$/.test(blocker) || blocker === waiter) continue;
                if (this.waitEdges.length < 2000) {
                    this.waitEdges.push({
                        waiter,
                        blocker,
                        durationSec: ev.durationSec,
                        waiterModule: ev.contextLocation?.module,
                        waiterLine: ev.contextLocation?.line,
                    });
                }
            }
        }
        if (ev.event === 'TDEADLOCK') {
            const dlRaw = ev.properties['DeadlockConnectionList'] || '';
            const interRaw = ev.properties['DeadlockConnectionIntersections'] || '';
            const interConns: string[] = [];
            for (const m of interRaw.matchAll(/(?:^|\n|\s)(\d+)\s+(?:SHARED|EXCLUSIVE)\b/gi)) {
                interConns.push(m[1]);
            }
            const tokens = [...new Set([...(dlRaw.match(/\b\d+\b/g) || []), ...interConns])];
            for (let i = 0; i < tokens.length; i++) {
                if (tokens.length < 2) break;
                const nextIdx = (i + 1) % tokens.length;
                if (tokens[i] !== tokens[nextIdx] && this.waitEdges.length < 2000) {
                    this.waitEdges.push({ waiter: tokens[i], blocker: tokens[nextIdx], durationSec: ev.durationSec });
                }
            }
        }

        const isNotable = ev.event === 'TTIMEOUT' || ev.event === 'TDEADLOCK' || ev.event === 'EXCP'
            || (ev.event === 'TLOCK' && (Boolean(rawBlockers) || ev.durationSec >= 1))
            || ((ev.event === 'SDBL' || ev.event === 'DBPOSTGRS' || ev.event === 'DBPOSTGR' || ev.event === 'DBMSSQL') && ev.durationSec >= 1);
        if (isNotable) {
            if (this.diagnosisCandidates.length < MAX_RETAINED_DIAGNOSIS_EVENTS) {
                this.diagnosisCandidates.push(ev);
            } else {
                // Evict lowest-priority / shortest-duration event so 0-ms deadlocks/EXCP are never dropped by slow SQL
                let minIdx = 0;
                for (let idx = 1; idx < this.diagnosisCandidates.length; idx++) {
                    if (isLowerCandidate(this.diagnosisCandidates[idx], this.diagnosisCandidates[minIdx])) {
                        minIdx = idx;
                    }
                }
                if (isLowerCandidate(this.diagnosisCandidates[minIdx], ev)) {
                    this.diagnosisCandidates[minIdx] = ev;
                }
            }
        }
    }

    public getCandidates(): TechLogEvent[] {
        return [...this.diagnosisCandidates].sort((a, b) => {
            const tierDiff = eventPriorityTier(b) - eventPriorityTier(a);
            return tierDiff !== 0 ? tierDiff : b.durationSec - a.durationSec;
        });
    }

    public buildTopOffenders(topN = 5): TechLogTopSummary {
        const cap = Math.max(1, Math.min(20, topN));
        const sortBuckets = (map: Map<string, StreamingBucket>): TechLogOffenderEntry[] =>
            [...map.entries()]
                .sort((a, b) => b[1].totalDurationSec - a[1].totalDurationSec)
                .slice(0, cap)
                .map(([key, bucket]) => ({
                    key,
                    count: bucket.count,
                    totalDurationSec: Number(bucket.totalDurationSec.toFixed(3)),
                    maxDurationSec: Number(bucket.maxDurationSec.toFixed(3)),
                }));

        return {
            topContexts: sortBuckets(this.contextBuckets),
            topSql: sortBuckets(this.sqlBuckets),
        };
    }

    public buildLockWaitGraph(): TechLogLockGraph {
        if (this.waitEdges.length === 0) {
            return { edgesCount: 0, rootBlockers: [], chains: [], cycles: [] };
        }
        const adj = new Map<string, Set<string>>();
        const blockerStats = new Map<string, { victims: Set<string>; totalBlockedSec: number }>();

        for (const edge of this.waitEdges) {
            if (!adj.has(edge.waiter)) adj.set(edge.waiter, new Set());
            adj.get(edge.waiter)!.add(edge.blocker);
            const st = blockerStats.get(edge.blocker) || { victims: new Set<string>(), totalBlockedSec: 0 };
            st.victims.add(edge.waiter);
            st.totalBlockedSec += edge.durationSec;
            blockerStats.set(edge.blocker, st);
        }

        const rootBlockers: LockBlockerSummary[] = [];
        const addBlockerSummary = (blockerId: string, stats: { victims: Set<string>; totalBlockedSec: number }) => {
            const activity = this.connActivity.get(blockerId);
            rootBlockers.push({
                connectId: blockerId,
                victimCount: stats.victims.size,
                totalBlockedSec: Number(stats.totalBlockedSec.toFixed(2)),
                ...(activity?.module ? { module: activity.module } : {}),
                ...(activity?.line !== undefined ? { line: activity.line } : {}),
                ...(activity?.sqlSnippet ? { sqlSnippet: activity.sqlSnippet } : {}),
            });
        };
        for (const [blockerId, stats] of blockerStats.entries()) {
            if (!adj.has(blockerId)) {
                addBlockerSummary(blockerId, stats);
            }
        }
        if (rootBlockers.length === 0) {
            for (const [blockerId, stats] of blockerStats.entries()) {
                addBlockerSummary(blockerId, stats);
            }
        }
        rootBlockers.sort((a, b) => b.totalBlockedSec - a.totalBlockedSec || b.victimCount - a.victimCount);

        const cycles: string[] = [];
        const chains: string[] = [];
        const seenChainKeys = new Set<string>();
        const globalVisited = new Set<string>();

        const dfs = (node: string, stack: string[], onStack: Set<string>) => {
            if (stack.length > 10) return;
            const neighbors = adj.get(node);
            if (!neighbors || neighbors.size === 0) {
                if (stack.length >= 2) {
                    const tail = stack[stack.length - 1];
                    const act = this.connActivity.get(tail);
                    const loc = act?.module ? ` (${act.module}${act.line ? `:${act.line}` : ''})` : '';
                    const chainLabel = `${stack.join(' -> ')}${loc}`;
                    if (!seenChainKeys.has(chainLabel) && chains.length < 10) {
                        seenChainKeys.add(chainLabel);
                        chains.push(chainLabel);
                    }
                }
                return;
            }
            for (const next of neighbors) {
                if (onStack.has(next)) {
                    const cycleSlice = [...stack.slice(stack.indexOf(next)), next].join(' -> ');
                    if (!cycles.includes(cycleSlice) && cycles.length < 10) {
                        cycles.push(cycleSlice);
                    }
                    continue;
                }
                if (globalVisited.has(next)) continue;
                stack.push(next);
                onStack.add(next);
                dfs(next, stack, onStack);
                onStack.delete(next);
                stack.pop();
            }
            globalVisited.add(node);
        };

        for (const startNode of adj.keys()) {
            if (globalVisited.has(startNode)) continue;
            const onStack = new Set<string>([startNode]);
            dfs(startNode, [startNode], onStack);
        }

        return {
            edgesCount: this.waitEdges.length,
            rootBlockers: rootBlockers.slice(0, 10),
            chains,
            cycles,
        };
    }
}

export class TechLogAnalyzer {
    /** Parse raw 1C Tech Log text into structured event list. */
    public static parseLog(rawLog: string): TechLogEvent[] {
        const events: TechLogEvent[] = [];
        const lines = rawLog.replace(/^\uFEFF/, '').split(/\r?\n/);
        let currentEventText = '';

        for (const line of lines) {
            if (EVENT_HEADER_RE.test(line.trim())) {
                if (currentEventText) {
                    const parsed = this.parseSingleEvent(currentEventText);
                    if (parsed) events.push(parsed);
                }
                currentEventText = line.trim();
            } else if (currentEventText) {
                currentEventText += '\n' + line;
            }
        }

        if (currentEventText) {
            const parsed = this.parseSingleEvent(currentEventText);
            if (parsed) events.push(parsed);
        }

        return events;
    }

    public static parseSingleEvent(eventText: string): TechLogEvent | null {
        const headerMatch = eventText.match(/^(\d{2}:\d{2}\.\d{4,6})-(\d+),(\w+),(\d+),(.*)/s);
        if (!headerMatch) return null;

        const timestamp = headerMatch[1];
        const durationMicrosec = parseInt(headerMatch[2], 10);
        const durationSec = durationMicrosec / 1000000;
        const rawEvent = headerMatch[3].toUpperCase();
        const level = parseInt(headerMatch[4], 10);
        const payload = headerMatch[5] || '';

        const eventType = (['TLOCK', 'TTIMEOUT', 'TDEADLOCK', 'EXCP', 'SDBL', 'DBPOSTGRS', 'DBPOSTGR', 'DBMSSQL'].includes(rawEvent)
            ? rawEvent
            : 'OTHER') as TechLogEventKind;

        const properties: Record<string, string> = {};
        const propRegex = /([a-zA-Z0-9_:]+)=/g;
        let match: RegExpExecArray | null;
        while ((match = propRegex.exec(payload))) {
            let cursor = propRegex.lastIndex;
            const quote = payload[cursor] === "'" || payload[cursor] === '"' ? payload[cursor++] : '';
            let value = '';
            while (cursor < payload.length) {
                const char = payload[cursor++];
                if (quote && char === quote) {
                    if (payload[cursor] === quote) { value += quote; cursor++; continue; }
                    break;
                }
                if (!quote && char === ',') break;
                value += char;
            }
            properties[match[1]] = value.trim();
            propRegex.lastIndex = cursor;
        }

        const context = properties['Context'] || properties['context'] || '';
        const contextLocation = context ? parseContextLocation(context) : undefined;
        const connectId = properties['t:connectID'] || properties['connectID'] || properties['ConnectID'];
        const sessionId = properties['SessionID'] || properties['sessionID'];
        const usr = properties['Usr'] || properties['usr'];
        const planSqlText = properties['planSQLText'] || properties['PlanSQLText'] || properties['pplan'];
        const rowsRaw = properties['Rows'] || properties['rows'];
        const rowsNum = rowsRaw !== undefined && /^\d+$/.test(rowsRaw) ? parseInt(rowsRaw, 10) : undefined;

        return {
            timestamp,
            durationMicrosec,
            durationSec,
            event: eventType,
            level,
            process: properties['process'],
            processName: properties['p:processName'] || properties['processName'],
            clientId: properties['t:clientID'] || properties['clientID'],
            ...(connectId ? { connectId } : {}),
            ...(sessionId ? { sessionId } : {}),
            ...(usr ? { usr } : {}),
            ...(planSqlText ? { planSqlText } : {}),
            ...(rowsNum !== undefined ? { rows: rowsNum } : {}),
            context,
            contextLocation,
            properties,
            rawText: eventText,
        };
    }

    /** Correlate WaitConnections <-> t:connectID edges to locate root blockers and wait cycles. */
    public static buildLockWaitGraph(events: TechLogEvent[]): TechLogLockGraph {
        const acc = new TechLogStreamAccumulator();
        for (const ev of events) acc.push(ev);
        return acc.buildLockWaitGraph();
    }

    /** Rank top contexts and normalized SQL fingerprints by cumulative duration. */
    public static summarizeTopOffenders(events: TechLogEvent[], topN = 5): TechLogTopSummary {
        const acc = new TechLogStreamAccumulator();
        for (const ev of events) acc.push(ev);
        return acc.buildTopOffenders(topN);
    }

    /** Stream one log file or directory of rphost_*.log files with bounded memory. */
    public static async analyzeLogPath(
        targetPath: string,
        options?: { workspacePath?: string; maxBytes?: number; topN?: number }
    ): Promise<TechLogStreamAnalysis> {
        if (!targetPath || !targetPath.trim()) {
            throw new Error('Укажите путь к файлу или каталогу логов ТЖ.');
        }
        const resolved = assertAllowedMcpPath(targetPath, options?.workspacePath?.trim() || undefined);

        const stats = fs.statSync(resolved);
        const logFiles: string[] = [];
        if (stats.isFile()) {
            logFiles.push(resolved);
        } else if (stats.isDirectory()) {
            const collected: Array<{ file: string; mtimeMs: number }> = [];
            const walk = (dir: string, depth: number) => {
                if (depth > 2) return;
                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                    const full = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        walk(full, depth + 1);
                    } else if (entry.isFile() && /\.(?:log|txt)$/i.test(entry.name)) {
                        try {
                            const st = fs.statSync(full);
                            collected.push({ file: full, mtimeMs: st.mtimeMs });
                        } catch {
                            // Ignore transient files deleted mid-scan.
                        }
                    }
                }
            };
            walk(resolved, 0);
            collected.sort((a, b) => b.mtimeMs - a.mtimeMs);
            for (const item of collected.slice(0, 50)) logFiles.push(item.file);
        } else {
            throw new Error('Указанный путь ТЖ не является файлом или каталогом.');
        }

        const maxBytes = options?.maxBytes ?? MAX_DEFAULT_STREAM_BYTES;
        let bytesScanned = 0;
        let filesScanned = 0;
        const acc = new TechLogStreamAccumulator();

        for (const filePath of logFiles) {
            if (bytesScanned >= maxBytes) break;
            filesScanned += 1;
            const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 64 * 1024 });
            const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
            let currentEventText = '';
            let isFirstLine = true;

            try {
                for await (const rawLine of rl) {
                    const cleanLine = isFirstLine ? rawLine.replace(/^\uFEFF/, '') : rawLine;
                    isFirstLine = false;
                    bytesScanned += Buffer.byteLength(cleanLine, 'utf8') + 1;

                    if (EVENT_HEADER_RE.test(cleanLine.trim())) {
                        if (currentEventText) {
                            const parsed = this.parseSingleEvent(currentEventText);
                            if (parsed) acc.push(parsed);
                        }
                        currentEventText = cleanLine.trim();
                    } else if (currentEventText) {
                        if (currentEventText.length < 524_288) {
                            currentEventText += '\n' + cleanLine;
                        }
                    }

                    if (bytesScanned >= maxBytes) {
                        stream.destroy();
                        break;
                    }
                }
                if (currentEventText) {
                    const parsed = this.parseSingleEvent(currentEventText);
                    if (parsed) acc.push(parsed);
                }
            } finally {
                rl.close();
                stream.destroy();
            }
        }

        const candidates = acc.getCandidates();
        const diagnoses = this.diagnose(candidates);
        const lockGraph = acc.buildLockWaitGraph();
        const topOffenders = acc.buildTopOffenders(options?.topN ?? 5);
        const report = this.formatExtendedReport(diagnoses, acc.eventsFound, {
            lockGraph,
            topOffenders,
            filesScanned,
            bytesScanned,
        });

        return {
            filesScanned,
            bytesScanned,
            eventsFound: acc.eventsFound,
            diagnosesCount: diagnoses.length,
            diagnoses,
            lockGraph,
            topOffenders,
            report,
        };
    }

    /** Generate ready-to-deploy 1C logcfg.xml preset for incident capture. */
    public static generateLogCfgXml(options?: {
        preset?: LogCfgPreset;
        logDir?: string;
        historyHours?: number;
        slowSqlMs?: number;
    }): string {
        const preset: LogCfgPreset = options?.preset && ['locks', 'slow_sql', 'exceptions', 'full_incident'].includes(options.preset)
            ? options.preset
            : 'full_incident';
        const logDir = escapeXmlAttr((options?.logDir || '/var/log/1c/techlog').trim());
        const historyHours = Math.max(1, Math.min(168, Math.round(options?.historyHours ?? 24)));
        const slowSqlMs = Math.max(100, Math.min(600000, Math.round(options?.slowSqlMs ?? 1000)));
        // 1C logcfg.xml measures duration threshold in 1/10000 s (0.1 ms): 1000 ms == 10000.
        const slowDurationUnits = slowSqlMs * 10;

        const propsXml = [
            '    <property name="all"/>',
        ].join('\n');

        const eventsXml: string[] = [];
        if (preset === 'locks' || preset === 'full_incident') {
            eventsXml.push(
                '    <event>\n      <eq property="name" value="TLOCK"/>\n    </event>',
                '    <event>\n      <eq property="name" value="TTIMEOUT"/>\n    </event>',
                '    <event>\n      <eq property="name" value="TDEADLOCK"/>\n    </event>'
            );
        }
        if (preset === 'slow_sql' || preset === 'full_incident') {
            eventsXml.push(
                `    <event>\n      <eq property="name" value="DBMSSQL"/>\n      <ge property="duration" value="${slowDurationUnits}"/>\n    </event>`,
                `    <event>\n      <eq property="name" value="DBPOSTGRS"/>\n      <ge property="duration" value="${slowDurationUnits}"/>\n    </event>`,
                `    <event>\n      <eq property="name" value="SDBL"/>\n      <ge property="duration" value="${slowDurationUnits}"/>\n    </event>`
            );
        }
        if (preset === 'exceptions' || preset === 'full_incident') {
            eventsXml.push(
                '    <event>\n      <eq property="name" value="EXCP"/>\n    </event>'
            );
        }

        const planTag = preset === 'slow_sql' || preset === 'full_incident' ? '  <plansql/>\n' : '';
        return `<?xml version="1.0" encoding="UTF-8"?>
<config xmlns="http://v8.1c.ru/v8/tech-log">
${planTag}  <log location="${logDir}" history="${historyHours}">
${eventsXml.join('\n')}
${propsXml}
  </log>
</config>`;
    }

    /** Diagnose parsed Tech Log events with DBMS table and execution-plan hints. */
    public static diagnose(events: TechLogEvent[]): TechLogDiagnosis[] {
        const diagnoses: TechLogDiagnosis[] = [];

        for (const ev of events) {
            switch (ev.event) {
                case 'TLOCK': {
                    const regions = ev.properties['Regions'] || ev.properties['regions'] || 'Не указаны';
                    const waitConns = ev.properties['WaitConnections'] || ev.properties['waitConnections'] || '';
                    const durationSec = ev.durationSec;
                    if (!waitConns && durationSec < 1) break;
                    const isLongWait = durationSec >= 5;
                    const dbmsTables = extractDbmsTables(regions);

                    diagnoses.push({
                        severity: isLongWait ? 'critical' : 'warning',
                        category: 'Транзакционные блокировки (TLOCK)',
                        title: `Ожидание на управляемой блокировке: ${durationSec.toFixed(2)} сек.`,
                        description: `Сеанс ожидал освобождения блокировки по пространству "${regions}". Конфликт с соединением: ${waitConns || 'не определено'}.`,
                        affectedModule: ev.contextLocation?.module,
                        affectedLine: ev.contextLocation?.line,
                        metrics: {
                            durationSec,
                            waitConnections: waitConns,
                            ...(ev.connectId ? { connectId: ev.connectId } : {}),
                            regions,
                            ...(dbmsTables.length > 0 ? { dbmsTables } : {}),
                        },
                        recommendations: [
                            '1. Уменьшите время активной транзакции: вынесите тяжелые вычисления и чтение за пределы транзакции.',
                            '2. Используйте явные управляемые блокировки (БлокировкаДанных) с максимальной детализацией по измерениям регистра (Организация, Склад, Номенклатура).',
                            '3. Проверьте разделение итогов регистра накопления (Свойства регистра -> Использовать разделение итогов).'
                        ]
                    });
                    break;
                }

                case 'TTIMEOUT': {
                    const waitConns = ev.properties['WaitConnections'] || ev.properties['waitConnections'] || '';
                    const regions = ev.properties['Regions'] || ev.properties['regions'] || ev.properties['Locks'] || 'Не указаны';
                    const durationSec = ev.durationSec;
                    const dbmsTables = extractDbmsTables(regions);
                    diagnoses.push({
                        severity: 'critical',
                        category: 'Таймаут ожидания блокировки (TTIMEOUT)',
                        title: `Превышен таймаут ожидания управляемой блокировки: ${durationSec.toFixed(2)} сек.`,
                        description: `Транзакция прервана платформой по таймауту блокировки в "${regions}". Конфликт с соединением: ${waitConns || 'не определено'}.`,
                        affectedModule: ev.contextLocation?.module,
                        affectedLine: ev.contextLocation?.line,
                        metrics: {
                            durationSec,
                            waitConnections: waitConns,
                            ...(ev.connectId ? { connectId: ev.connectId } : {}),
                            regions,
                            ...(dbmsTables.length > 0 ? { dbmsTables } : {}),
                        },
                        recommendations: [
                            '1. Найдите сеанс-держатель по WaitConnections (t:connectID) в сопутствующих TLOCK/SDBL/DBMSSQL событиях.',
                            '2. Сократите длительность удерживающей блокировку транзакции и перенесите расчёты/чтения до НачатьТранзакцию().',
                            '3. Проверьте детализацию БлокировкаДанных (ИсточникДанных + ИспользоватьИзИсточникаДанных по всем измерениям) и режим разделения итогов.'
                        ]
                    });
                    break;
                }

                case 'TDEADLOCK': {
                    const deadlocks = ev.properties['DeadlockConnectionList'] || ev.properties['DeadlockConnectionIntersections'] || '';
                    diagnoses.push({
                        severity: 'critical',
                        category: 'Взаимные блокировки (TDEADLOCK)',
                        title: 'Обнаружен DEADLOCK (Взаимная блокировка сеансов)',
                        description: `Взаимная блокировка между транзакциями: ${deadlocks}. Платформа принудительно прервала одну из транзакций.`,
                        affectedModule: ev.contextLocation?.module,
                        affectedLine: ev.contextLocation?.line,
                        metrics: {
                            waitConnections: deadlocks,
                            ...(ev.connectId ? { connectId: ev.connectId } : {}),
                        },
                        recommendations: [
                            '1. Соблюдайте строго единый порядок захвата таблиц во всех документах конфигурации (например: сначала Справочник -> затем Регистр1 -> затем Регистр2).',
                            '2. Захватывайте строки в упорядоченном виде (Сортировать по Номенклатура.Ссылка перед блокировкой).',
                            '3. Не допускайте эскалации блокировок СУБД (MS SQL / PostgreSQL) из-за отсутствия индексов.'
                        ]
                    });
                    break;
                }

                case 'EXCP': {
                    const descr = ev.properties['Descr'] || ev.properties['descr'] || 'Необработанное исключение';
                    diagnoses.push({
                        severity: 'critical',
                        category: 'Исключение / Ошибка (EXCP)',
                        title: 'Событие исключения платформы 1С',
                        description: descr,
                        affectedModule: ev.contextLocation?.module,
                        affectedLine: ev.contextLocation?.line,
                        metrics: {
                            ...(ev.connectId ? { connectId: ev.connectId } : {}),
                        },
                        recommendations: [
                            '1. Локализуйте точку сбоя по стеку вызова Context.',
                            '2. Добавьте защитный блок Попытка ... Исключение с логированием в ЖурналРегистрации.',
                            '3. Проверьте валидность типов и отсутствие мутабельных значений при передаче клиент-сервер.'
                        ]
                    });
                    break;
                }

                case 'SDBL':
                case 'DBPOSTGRS':
                case 'DBPOSTGR':
                case 'DBMSSQL': {
                    const durationSec = ev.durationSec;
                    const sql = ev.properties['Sql'] || ev.properties['sql'] || '';
                    if (durationSec < 1) break;
                    const isVerySlow = durationSec >= 3;
                    const dbmsTables = extractDbmsTables(`${sql} ${ev.planSqlText || ''}`);
                    const planFindings = ev.planSqlText ? analyzeSqlPlan(ev.planSqlText) : [];

                    diagnoses.push({
                        severity: isVerySlow ? 'critical' : 'warning',
                        category: 'Медленный запрос к СУБД',
                        title: `Медленный SQL-запрос (${ev.event}): ${durationSec.toFixed(2)} сек.`,
                        description: `Запрос выполнялся ${durationSec.toFixed(2)} с на уровне базы данных. Для определения причины нужен план выполнения.`,
                        affectedModule: ev.contextLocation?.module,
                        affectedLine: ev.contextLocation?.line,
                        metrics: {
                            durationSec,
                            ...(ev.connectId ? { connectId: ev.connectId } : {}),
                            sqlSnippet: sql.substring(0, 150) + (sql.length > 150 ? '...' : ''),
                            ...(dbmsTables.length > 0 ? { dbmsTables } : {}),
                            ...(planFindings.length > 0 ? { planFindings } : {}),
                        },
                        recommendations: [
                            '1. Проверьте план выполнения запроса (EXPLAIN ANALYZE для PostgreSQL / Showplan для MS SQL).',
                            '2. Исключите соединения с виртуальными таблицами (используйте временные таблицы с ИНДЕКСИРОВАТЬ ПО).',
                            '3. Проверьте условия WHERE на саргабельность: избегайте функций над индексированными колонками (ПОДСТРОКА, НАЧАЛОПЕРИОДА).'
                        ]
                    });
                    break;
                }

                default:
                    break;
            }
        }

        return diagnoses;
    }

    /** Formats diagnostic results into a readable markdown report (compatible with Tier 1 i18n checks). */
    public static formatReport(diagnoses: TechLogDiagnosis[], eventsCount = diagnoses.length): string {
        if (!eventsCount) return 'События ТЖ не распознаны. Проверьте формат MM:SS.microsec-duration,EVENT,level и полноту фрагмента. Диагностика не выполнена.';
        if (!diagnoses.length) return `Распознано событий: ${eventsCount}. Совпадений по поддерживаемым правилам нет (медленный SQL: от 1 с). Это не исключает других проблем.`;

        const lines: string[] = [];
        lines.push(`## 📊 Отчет диагностики Технологического Журнала 1С (ТЖ)\n`);
        lines.push(`Распознано событий: ${eventsCount}. Замечаний: **${diagnoses.length}**\n`);

        diagnoses.forEach((d, idx) => {
            const badge = d.severity === 'critical' ? '🔴 [КРИТИЧНО]' : d.severity === 'warning' ? '🟡 [ВНИМАНИЕ]' : 'ℹ️ [ИНФО]';
            lines.push(`### ${idx + 1}. ${badge} ${d.title}`);
            lines.push(`- **Категория:** ${d.category}`);
            if (d.affectedModule) {
                lines.push(`- **Модуль и строка:** \`${d.affectedModule}\` ${d.affectedLine ? `(стр. ${d.affectedLine})` : ''}`);
            }
            lines.push(`- **Суть проблемы:** ${d.description}`);

            if (d.metrics.durationSec !== undefined) {
                lines.push(`- **Длительность:** \`${d.metrics.durationSec.toFixed(2)} сек.\``);
            }
            if (d.metrics.regions) {
                lines.push(`- **Область блокировки:** \`${d.metrics.regions}\``);
            }
            if (d.metrics.dbmsTables?.length) {
                lines.push(`- **Таблицы СУБД:** \`${d.metrics.dbmsTables.join(', ')}\``);
            }
            if (d.metrics.planFindings?.length) {
                lines.push(`- **План запроса СУБД:** ${d.metrics.planFindings.join(' ')}`);
            }

            lines.push(`\n**💡 Что проверить:**`);
            for (const rec of d.recommendations) {
                lines.push(`  ${rec}`);
            }
            lines.push('');
        });

        return lines.join('\n');
    }

    /** Formats streaming/workbench report including Lock Wait Graph and Top-N offenders. */
    public static formatExtendedReport(
        diagnoses: TechLogDiagnosis[],
        eventsCount: number,
        extras: {
            lockGraph?: TechLogLockGraph;
            topOffenders?: TechLogTopSummary;
            filesScanned?: number;
            bytesScanned?: number;
        }
    ): string {
        const sections: string[] = [this.formatReport(diagnoses, eventsCount)];
        if (extras.filesScanned !== undefined) {
            const mb = ((extras.bytesScanned ?? 0) / (1024 * 1024)).toFixed(2);
            sections.push(`- **Просканировано файлов:** ${extras.filesScanned} (${mb} МБ)`);
        }
        const graph = extras.lockGraph;
        if (graph && graph.edgesCount > 0) {
            sections.push('### Граф ожиданий блокировок (WaitConnections -> t:connectID)');
            for (const root of graph.rootBlockers.slice(0, 5)) {
                const loc = root.module ? `${root.module}${root.line ? `:${root.line}` : ''}` : 'контекст не зафиксирован';
                sections.push(`- Корневой держатель \`t:connectID=${root.connectId}\`: жертв ${root.victimCount}, суммарное ожидание \`${root.totalBlockedSec.toFixed(2)} сек.\` (${loc})`);
            }
            if (graph.cycles.length > 0) {
                sections.push(`- Циклы взаимных блокировок: ${graph.cycles.join('; ')}`);
            }
        }
        const top = extras.topOffenders;
        if (top && top.topContexts.length > 0) {
            sections.push('### Топ контекстов по суммарному времени');
            for (const entry of top.topContexts) {
                sections.push(`- \`${entry.key}\`: ${entry.count} соб., сумма \`${entry.totalDurationSec.toFixed(2)} сек.\` (макс. \`${entry.maxDurationSec.toFixed(2)} сек.\`)`);
            }
        }
        if (top && top.topSql.length > 0) {
            sections.push('### Топ SQL-шаблонов по суммарному времени');
            for (const entry of top.topSql) {
                sections.push(`- \`${entry.key}\`: ${entry.count} вып., сумма \`${entry.totalDurationSec.toFixed(2)} сек.\``);
            }
        }
        return sections.join('\n');
    }
}
