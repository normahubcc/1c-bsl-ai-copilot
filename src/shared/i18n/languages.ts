export type UiLanguageGroup = 'cis' | 'international';

export const UI_LANGUAGE_CODES = [
    'ru',
    'kk',
    'be',
    'uk',
    'uz',
    'ky',
    'az',
    'hy',
    'ka',
    'ro',
    'en',
    'de',
    'pl',
    'vi',
] as const;

export type UiLanguage = (typeof UI_LANGUAGE_CODES)[number];

export interface UiLanguageMeta {
    code: UiLanguage;
    shortCode: string;
    nativeName: string;
    regionLabel: string;
    group: UiLanguageGroup;
    localePrefixes: readonly string[];
    hasCyrillicScript: boolean;
}

export const UI_LANGUAGES: readonly UiLanguageMeta[] = [
    {
        code: 'ru',
        shortCode: 'RU',
        nativeName: 'Русский',
        regionLabel: 'Россия / СНГ',
        group: 'cis',
        localePrefixes: ['ru'],
        hasCyrillicScript: true,
    },
    {
        code: 'kk',
        shortCode: 'KK',
        nativeName: 'Қазақша',
        regionLabel: 'Қазақстан',
        group: 'cis',
        localePrefixes: ['kk'],
        hasCyrillicScript: true,
    },
    {
        code: 'be',
        shortCode: 'BE',
        nativeName: 'Беларуская',
        regionLabel: 'Беларусь',
        group: 'cis',
        localePrefixes: ['be'],
        hasCyrillicScript: true,
    },
    {
        code: 'uk',
        shortCode: 'UK',
        nativeName: 'Українська',
        regionLabel: 'Україна',
        group: 'cis',
        localePrefixes: ['uk'],
        hasCyrillicScript: true,
    },
    {
        code: 'uz',
        shortCode: 'UZ',
        nativeName: 'Oʻzbekcha',
        regionLabel: 'Oʻzbekiston',
        group: 'cis',
        localePrefixes: ['uz'],
        hasCyrillicScript: false,
    },
    {
        code: 'ky',
        shortCode: 'KY',
        nativeName: 'Кыргызча',
        regionLabel: 'Кыргызстан',
        group: 'cis',
        localePrefixes: ['ky'],
        hasCyrillicScript: true,
    },
    {
        code: 'az',
        shortCode: 'AZ',
        nativeName: 'Azərbaycan',
        regionLabel: 'Azərbaycan',
        group: 'cis',
        localePrefixes: ['az'],
        hasCyrillicScript: false,
    },
    {
        code: 'hy',
        shortCode: 'HY',
        nativeName: 'Հայերեն',
        regionLabel: 'Հայաստան',
        group: 'cis',
        localePrefixes: ['hy'],
        hasCyrillicScript: false,
    },
    {
        code: 'ka',
        shortCode: 'KA',
        nativeName: 'ქართული',
        regionLabel: 'საქართველო',
        group: 'cis',
        localePrefixes: ['ka'],
        hasCyrillicScript: false,
    },
    {
        code: 'ro',
        shortCode: 'RO',
        nativeName: 'Română',
        regionLabel: 'Moldova / România',
        group: 'cis',
        localePrefixes: ['ro', 'mo'],
        hasCyrillicScript: false,
    },
    {
        code: 'en',
        shortCode: 'EN',
        nativeName: 'English',
        regionLabel: 'International',
        group: 'international',
        localePrefixes: ['en'],
        hasCyrillicScript: false,
    },
    {
        code: 'de',
        shortCode: 'DE',
        nativeName: 'Deutsch',
        regionLabel: 'Deutschland / DACH',
        group: 'international',
        localePrefixes: ['de'],
        hasCyrillicScript: false,
    },
    {
        code: 'pl',
        shortCode: 'PL',
        nativeName: 'Polski',
        regionLabel: 'Polska',
        group: 'international',
        localePrefixes: ['pl'],
        hasCyrillicScript: false,
    },
    {
        code: 'vi',
        shortCode: 'VI',
        nativeName: 'Tiếng Việt',
        regionLabel: 'Việt Nam',
        group: 'international',
        localePrefixes: ['vi'],
        hasCyrillicScript: false,
    },
];

const LANGUAGE_MAP: ReadonlyMap<UiLanguage, UiLanguageMeta> = new Map(
    UI_LANGUAGES.map((meta) => [meta.code, meta])
);

export function isUiLanguage(value: unknown): value is UiLanguage {
    return typeof value === 'string' && LANGUAGE_MAP.has(value as UiLanguage);
}

export function getUiLanguageMeta(language: UiLanguage): UiLanguageMeta {
    return LANGUAGE_MAP.get(language) || UI_LANGUAGES[0];
}

export function detectUiLanguageFromIdeLocale(ideLocale: string | undefined): UiLanguage {
    if (typeof ideLocale !== 'string' || !ideLocale.trim()) {
        return 'ru';
    }
    const normalized = ideLocale.trim().toLowerCase().replace(/_/g, '-');
    const primary = normalized.split('-')[0];
    for (const meta of UI_LANGUAGES) {
        if (meta.localePrefixes.includes(primary)) {
            return meta.code;
        }
    }
    return 'en';
}
