import { ENGLISH } from './en';
import {
    UI_LANGUAGE_CODES,
    UI_LANGUAGES,
    UiLanguage,
    UiLanguageGroup,
    UiLanguageMeta,
    detectUiLanguageFromIdeLocale,
    getUiLanguageMeta,
    isUiLanguage,
} from './languages';
import { LOCALE_CATALOGUES, NonSourceUiLanguage } from './locales';

export {
    UI_LANGUAGE_CODES,
    UI_LANGUAGES,
    UiLanguage,
    UiLanguageGroup,
    UiLanguageMeta,
    detectUiLanguageFromIdeLocale,
    getUiLanguageMeta,
    isUiLanguage,
};

/** Self-contained so the same translator can be embedded in the Webview bundle. */
export function createTranslator(
    catalogue: Record<string, string>,
    language: UiLanguage,
    fallbackCatalogue: Record<string, string> = {}
) {
    const hasOwn = (record: Record<string, unknown> | undefined, key: string): boolean =>
        Boolean(record) && Object.prototype.hasOwnProperty.call(record, key);
    const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const compilePatterns = (sourceCatalogue: Record<string, string>) =>
        Object.entries(sourceCatalogue)
            .filter(([key]) => /\{\w+\}/.test(key))
            .map(([key, value]) => {
                const names: string[] = [];
                let cursor = 0;
                let expression = '';
                for (const match of key.matchAll(/\{(\w+)\}/g)) {
                    expression += escape(key.slice(cursor, match.index)) + '([\\s\\S]+?)';
                    names.push(match[1]);
                    cursor = match.index! + match[0].length;
                }
                return {
                    expression: new RegExp('^' + expression + escape(key.slice(cursor)) + '$'),
                    names,
                    value,
                };
            });

    const primaryPatterns = compilePatterns(catalogue);
    const fallbackPatterns = compilePatterns(fallbackCatalogue);

    return (source: string, parameters: Record<string, string | number> = {}): string => {
        if (typeof source !== 'string') return source;
        const key = source.trim().replace(/\s+/g, ' ');
        let result: string | undefined;
        let values: Record<string, string | number> = parameters;

        if (language !== 'ru') {
            if (hasOwn(catalogue, key)) {
                result = catalogue[key];
            } else {
                for (const pattern of primaryPatterns) {
                    const match = key.match(pattern.expression);
                    if (!match) continue;
                    result = pattern.value;
                    values = { ...parameters };
                    pattern.names.forEach((name, index) => {
                        const captured = match[index + 1];
                        values[name] = hasOwn(catalogue, captured)
                            ? catalogue[captured]
                            : hasOwn(fallbackCatalogue, captured)
                                ? fallbackCatalogue[captured]
                                : captured;
                    });
                    break;
                }
                if (result === undefined) {
                    if (hasOwn(fallbackCatalogue, key)) {
                        result = fallbackCatalogue[key];
                    } else {
                        for (const pattern of fallbackPatterns) {
                            const match = key.match(pattern.expression);
                            if (!match) continue;
                            result = pattern.value;
                            values = { ...parameters };
                            pattern.names.forEach((name, index) => {
                                const captured = match[index + 1];
                                values[name] = hasOwn(catalogue, captured)
                                    ? catalogue[captured]
                                    : hasOwn(fallbackCatalogue, captured)
                                        ? fallbackCatalogue[captured]
                                        : captured;
                            });
                            break;
                        }
                    }
                }
            }
        }

        const template = result ?? source;
        const formatted = template.replace(/\{(\w+)\}/g, (token, name) =>
            hasOwn(values, name) ? String(values[name]) : token
        );
        if (result === undefined) return formatted;
        return (source.match(/^\s*/)?.[0] || '') + formatted + (source.match(/\s*$/)?.[0] || '');
    };
}

const translatorCache: Partial<Record<UiLanguage, (source: string, parameters?: Record<string, string | number>) => string>> = {};

function getTranslator(language: UiLanguage) {
    let cached = translatorCache[language];
    if (cached) return cached;
    if (language === 'ru') {
        cached = createTranslator({}, 'ru');
    } else {
        const catalogue = LOCALE_CATALOGUES[language] || ENGLISH;
        cached = createTranslator(catalogue, language, language === 'en' ? {} : ENGLISH);
    }
    translatorCache[language] = cached;
    return cached;
}

export function translateText(
    source: string,
    language: UiLanguage,
    parameters: Record<string, string | number> = {}
): string {
    const t = getTranslator(language) || getTranslator('en');
    const exact = t(source, parameters);
    return exact === source ? source.split('\n').map((line) => t(line, parameters)).join('\n') : exact;
}

/** Translate only presentation fields. Generated code, clipboard data and identifiers stay intact. */
export function localizeHostMessage<T extends Record<string, any>>(message: T, language: UiLanguage): T {
    if (language === 'ru') return message;
    const fields = new Set([
        'message',
        'error',
        'report',
        'reason',
        'gatewayStatusLabel',
        'balanceDisplay',
        'metadataLabel',
        'maskedKey',
        'suggestion',
        'description',
        'title',
    ]);
    const visit = (value: any): any => {
        if (Array.isArray(value)) return value.map(visit);
        if (!value || typeof value !== 'object') return value;
        const result: Record<string, any> = {};
        for (const [key, item] of Object.entries(value)) {
            result[key] =
                fields.has(key) && !(message.type === 'explainResult' && key === 'report') && typeof item === 'string'
                    ? translateText(item, language)
                    : ['issues', 'diagnoses', 'auditIssues'].includes(key)
                        ? visit(item)
                        : item;
        }
        return result;
    };
    return visit(message);
}
