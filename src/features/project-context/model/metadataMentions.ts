import { ConfigurationMetadata } from '../../../types';

const MENTION_RE = /@([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*(?:\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)?)/g;

/** Extract unique `@Тип.Имя` or `@Имя` metadata tokens from a user prompt. */
export function parseMetadataMentions(intent: string): string[] {
    if (typeof intent !== 'string' || !intent) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const match of intent.matchAll(MENTION_RE)) {
        const token = match[1]?.trim();
        if (!token) continue;
        const key = token.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(token);
    }
    return result;
}

/** Search scanned configuration metadata returning `Тип.Имя` ordered by prefix match first, then substring match. */
export function searchMetadataItems(
    metadata: ConfigurationMetadata | undefined,
    query: string,
    limit = 12
): string[] {
    if (!metadata || metadata.isDemoFallback || !Array.isArray(metadata.objects) || metadata.objects.length === 0) {
        return [];
    }
    const maxItems = Math.max(1, Math.min(50, Math.floor(limit)));
    const normalizedQuery = String(query || '').trim().toLowerCase();
    const entries: Array<{ label: string; labelLower: string; nameLower: string; synonymLower: string }> = [];
    const seen = new Set<string>();

    for (const obj of metadata.objects) {
        if (!obj || !obj.kind || !obj.name) continue;
        const label = `${obj.kind}.${obj.name}`;
        const labelLower = label.toLowerCase();
        if (seen.has(labelLower)) continue;
        seen.add(labelLower);
        entries.push({
            label,
            labelLower,
            nameLower: obj.name.toLowerCase(),
            synonymLower: (obj.synonym || '').toLowerCase(),
        });
    }

    if (!normalizedQuery) {
        return entries
            .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
            .slice(0, maxItems)
            .map(e => e.label);
    }

    const prefixMatches: typeof entries = [];
    const substringMatches: typeof entries = [];

    for (const entry of entries) {
        if (entry.labelLower.startsWith(normalizedQuery) || entry.nameLower.startsWith(normalizedQuery)) {
            prefixMatches.push(entry);
        } else if (
            entry.labelLower.includes(normalizedQuery)
            || (entry.synonymLower && entry.synonymLower.includes(normalizedQuery))
        ) {
            substringMatches.push(entry);
        }
    }

    prefixMatches.sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    substringMatches.sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    return [...prefixMatches, ...substringMatches].slice(0, maxItems).map(e => e.label);
}
