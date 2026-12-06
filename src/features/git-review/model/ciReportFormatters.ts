import { EXTENSION_VERSION } from '../../../shared/config/version';
import { sha256Text } from '../../../shared/lib/sha256';
import { GitDiffReviewIssue, GitDiffReviewResult } from './gitDiffReviewer';

function toSarifUri(filePath: string): string {
    const posix = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    return posix
        .split('/')
        .filter(seg => seg.length > 0)
        .map(seg => encodeURIComponent(seg))
        .join('/');
}

function escapeXmlAttr(value: string): string {
    return String(value ?? '')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeXmlText(value: string): string {
    return String(value ?? '')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

const RULE_CATALOG_SUMMARIES: Record<string, { short: string; help: string }> = {
    'ITS-PERF-001': { short: 'Query or DB execution inside a loop', help: 'Move query execution out of loops using batch/temporary tables or IN clauses.' },
    'ITS-LOCK-001': { short: 'Managed lock usage audit', help: 'Always specify DataLockMode.Exclusive and lock source/values before database writes.' },
    'ITS-SEC-001': { short: 'Dynamic query string concatenation', help: 'Use parameterized queries (&Param) instead of raw string concatenation.' },
    'ITS-UI-003': { short: 'Deprecated modal UI call in BSL', help: 'Replace modal DoQueryBox/ShowMessageBox/Warning calls with non-blocking callbacks/Async.' },
    'ITS-BSP-001': { short: 'GetObject().Field chain in server code', help: 'Use CommonUse.ObjectAttributeValue(Ref, "Field") instead of loading the entire object.' },
    'ITS-QUERY-003': { short: 'Direct JOIN against a virtual table', help: 'Materialize virtual tables into an indexed temporary table before joining.' },
};

/** Format deterministic Git Diff audit findings as SARIF 2.1.0 for GitHub Code Scanning / SonarQube. */
export function formatGitDiffAsSarif(review: GitDiffReviewResult): Record<string, unknown> {
    const ruleMap = new Map<string, { id: string; shortDescription: { text: string }; help: { text: string }; defaultConfiguration: { level: 'error' | 'warning' | 'note' } }>();
    const results = review.issues.map(iss => {
        const level: 'error' | 'warning' | 'note' = iss.severity === 'error' ? 'error' : iss.severity === 'warning' ? 'warning' : 'note';
        if (!ruleMap.has(iss.rule)) {
            const known = RULE_CATALOG_SUMMARIES[iss.rule];
            ruleMap.set(iss.rule, {
                id: iss.rule,
                shortDescription: { text: known ? known.short : `1C BSL rule ${iss.rule}` },
                help: { text: known ? known.help : (iss.suggestion || `Check ${iss.rule} finding details in the result message.`) },
                defaultConfiguration: { level },
            });
        }
        return {
            ruleId: iss.rule,
            level,
            message: { text: `${iss.message}${iss.suggestion ? `\nРешение: ${iss.suggestion}` : ''}` },
            locations: [{
                physicalLocation: {
                    artifactLocation: {
                        uri: toSarifUri(iss.file),
                        uriBaseId: '%SRCROOT%',
                    },
                    region: { startLine: Math.max(1, iss.line || 1) },
                },
            }],
        };
    });

    return {
        $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
        version: '2.1.0',
        runs: [{
            tool: {
                driver: {
                    name: '1C Copilot (Norma)',
                    version: EXTENSION_VERSION,
                    informationUri: 'https://normahub.cc',
                    rules: [...ruleMap.values()],
                },
            },
            results,
        }],
    };
}

/** Format deterministic Git Diff audit findings as GitLab Code Quality JSON array (`gl-code-quality-report.json`). */
export function formatGitDiffAsGitLabCodeQuality(review: GitDiffReviewResult): Array<Record<string, unknown>> {
    const seenCounts = new Map<string, number>();
    return review.issues.map(iss => {
        const severity = iss.severity === 'error' ? 'critical' : iss.severity === 'warning' ? 'major' : 'minor';
        const line = Math.max(1, iss.line || 1);
        const filePath = iss.file.replace(/\\/g, '/');
        const normalizedMsg = iss.message.replace(/\s+/g, ' ').trim();
        // Exclude raw line numbers so inserting blank lines above an existing issue does not churn MR regressions.
        const occKey = `${iss.rule}|${filePath}|${normalizedMsg}`;
        const occIndex = (seenCounts.get(occKey) || 0) + 1;
        seenCounts.set(occKey, occIndex);
        const fingerprint = sha256Text(`${occKey}|#${occIndex}`).slice(0, 32);
        return {
            type: 'issue',
            check_name: iss.rule,
            description: `${iss.rule}: ${iss.message}${iss.suggestion ? ` (${iss.suggestion})` : ''}`,
            categories: ['Bug Risk', 'Complexity'],
            severity,
            fingerprint,
            location: {
                path: filePath,
                lines: { begin: line },
            },
        };
    });
}

/** Format deterministic Git Diff audit findings as JUnit XML for GitLab/Jenkins/Azure DevOps CI pipelines. */
export function formatGitDiffAsJunitXml(review: GitDiffReviewResult): string {
    const totalCases = Math.max(1, review.issues.length);
    const failures = review.issues.filter(i => i.severity === 'error' || i.severity === 'warning').length;
    const suiteHeader = `<testsuite name="1c-copilot-bsl-review" tests="${totalCases}" failures="${failures}" errors="0" skipped="0">`;
    const cases: string[] = [];

    if (review.issues.length === 0) {
        cases.push('    <testcase classname="1c.bsl.review" name="git-diff-clean" time="0"/>');
    } else {
        for (const iss of review.issues) {
            const line = Math.max(1, iss.line || 1);
            const filePath = (iss.file || 'module.bsl').replace(/\\/g, '/');
            const caseName = escapeXmlAttr(`${iss.rule} @ ${filePath}:${line}`);
            const msgAttr = escapeXmlAttr(iss.message);
            const body = escapeXmlText(`${filePath}:${line} [${iss.severity.toUpperCase()}] ${iss.message}${iss.suggestion ? `\nSuggestion: ${iss.suggestion}` : ''}`);
            cases.push(
                `    <testcase classname="${escapeXmlAttr(iss.rule)}" name="${caseName}" time="0">\n`
                + `      <failure message="${msgAttr}" type="${escapeXmlAttr(iss.severity)}">${body}</failure>\n`
                + `    </testcase>`
            );
        }
    }

    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<testsuites tests="${totalCases}" failures="${failures}" errors="0">`,
        `  ${suiteHeader}`,
        ...cases,
        '  </testsuite>',
        '</testsuites>',
    ].join('\n');
}
