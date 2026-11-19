import { parseVanessaSteps } from './steps';

/** Unknown AI steps stay readable TODO comments, never an asserted library step. */
export function groundBddDraft(draft: string, suppliedSteps = ''): string {
    const allowed = new Set(parseVanessaSteps(suppliedSteps).map(step => step.action));
    const suppliedRows = new Set(suppliedSteps.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('|')));
    let knownStep = false, docString = false;
    return draft.split(/\r?\n/).map(line => {
        const text = line.trim(), indent = line.match(/^\s*/)?.[0] ?? '';
        if (/^(?:"""|```)/.test(text)) {
            docString = !docString;
            return `${indent}# TODO: ${text}`;
        }
        if (docString) return `${indent}# TODO: ${text}`;
        const match = text.match(/^(?:Дано|Допустим|Когда|Тогда|И|Но|Given|When|Then|And|But|\*)\s+(.+)$/i);
        if (match) {
            knownStep = allowed.has(match[1]);
            return knownStep ? line : `${indent}# TODO: ${text}`;
        }
        if (text.startsWith('|')) return knownStep && suppliedRows.has(text) ? line : `${indent}# TODO: ${text}`;
        if (text && !text.startsWith('#')) knownStep = false;
        return line;
    }).join('\n');
}
