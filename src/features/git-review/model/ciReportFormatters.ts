import { sha256Text } from '../../../shared/lib/sha256';
import { GitDiffReviewResult } from './gitDiffReviewer';

/** Format deterministic Git Diff audit findings as SARIF 2.1.0 for GitHub Code Scanning / SonarQube. */
export function formatGitDiffAsSarif(review: GitDiffReviewResult): Record<string, unknown> {
    const ruleMap = new Map<string, { id: string; shortDescription: { text: string }; help: { text: string }; defaultConfiguration: { level: 'error' | 'warning' | 'note' } }>();
    const results = review.issues.map(iss => {
        const level: 'error' | 'warning' | 'note' = iss.severity === 'error' ? 'error' : iss.severity === 'warning' ? 'warning' : 'note';
        if (!ruleMap.has(iss.rule)) {
            ruleMap.set(iss.rule, {
                id: iss.rule,
                shortDescription: { text: iss.message },
                help: { text: iss.suggestion || iss.message },
                defaultConfiguration: { level },
            });
        }
        return {
            ruleId: iss.rule,
            level,
            message: { text: `${iss.message}${iss.suggestion ? `\nРешение: ${iss.suggestion}` : ''}` },
            locations: [{
                physicalLocation: {
                    artifactLocation: { uri: iss.file.replace(/\\/g, '/') },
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
                    version: '0.1.0',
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
    return review.issues.map(iss => {
        const severity = iss.severity === 'error' ? 'critical' : iss.severity === 'warning' ? 'major' : 'minor';
        const line = Math.max(1, iss.line || 1);
        const filePath = iss.file.replace(/\\/g, '/');
        const fingerprint = sha256Text(`${iss.rule}|${filePath}|${line}|${iss.message}`).slice(0, 32);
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
