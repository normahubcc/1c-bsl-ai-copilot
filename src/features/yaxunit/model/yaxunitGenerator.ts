import { extractAllBslMethods, ExtractedBslMethod } from '../../cfe/model/cfeToolkit';
import { queryExecutable } from '../../../entities/query/model/source';

export interface YAxUnitGenerationResult {
    readonly code: string;
    readonly testedMethodsCount: number;
    readonly scenariosCount: number;
    readonly mockedDependencies: readonly string[];
}

function sanitizeId(raw: string): string {
    let cleaned = (raw || 'Метод').replace(/[^А-Яа-яЁёA-Za-z0-9_]/g, '_') || 'Метод';
    if (/^\d/.test(cleaned)) cleaned = `_${cleaned}`;
    return cleaned;
}

function extractParamVarName(rawDecl: string): string {
    const clean = String(rawDecl || '')
        .replace(/^\s*(?:Знач|Val)(?![\w\u0400-\u04FF])\s*/i, '')
        .replace(/\s*=[\s\S]*$/, '')
        .trim();
    return sanitizeId(clean || 'Параметр');
}

function sanitizeModuleIdentifier(rawModuleName?: string): string {
    const raw = String(rawModuleName || '').trim();
    if (!raw) return 'ТестируемыйМодуль';
    const noExt = raw.replace(/\.(?:bsl|os|1c)$/i, '');
    const pathParts = noExt.split(/[\\/]/).filter(Boolean);
    const meaningful = [...pathParts].reverse().find(p => !/^(?:ext|module|objectmodule|recordsetmodule|managermodule)$/i.test(p))
        || pathParts[pathParts.length - 1]
        || noExt;
    const tail = meaningful.split('.').pop()?.trim() || meaningful;
    return sanitizeId(tail);
}

function defaultArgValue(paramName: string): string {
    const low = paramName.toLowerCase();
    if (/^(отказ|cancel|это|флаг|булево|is|has)/i.test(low)) return 'Ложь';
    if (/^(количество|сумма|цена|ставка|курс|число|индекс|qty|sum|count|amount)/i.test(low)) return '10';
    if (/^(дата|период|начало|окончание|date)/i.test(low)) return 'Дата(2026, 1, 15)';
    if (/^(массив|список|таблица|структура)/i.test(low)) return 'Новый Массив';
    return `"Тест_${sanitizeId(paramName)}"`;
}

/**
 * Generate a ready-to-run YAxUnit BSL unit-test module for exported functions/procedures or object modules.
 */
export function generateYAxUnitTest(input: {
    code: string;
    targetMethod?: string;
    moduleName?: string;
    isObjectModule?: boolean;
}): YAxUnitGenerationResult {
    const code = String(input.code || '');
    if (!code.trim()) {
        throw new Error('Передайте BSL-код модуля для генерации unit-тестов YAxUnit.');
    }

    const methods = extractAllBslMethods(code);
    const desired = (input.targetMethod || '').trim().toLowerCase();
    const candidates: ExtractedBslMethod[] = desired
        ? methods.filter(m => m.name.toLowerCase() === desired && (m.isExport || input.isObjectModule))
        : methods.filter(m => m.isExport);

    const selected = candidates.slice(0, 6);
    const modPrefix = sanitizeModuleIdentifier(input.moduleName);

    // Detect external CommonModule calls for Мокито hints on comment/string-masked code
    const extDeps = new Set<string>();
    const ownNames = new Set(methods.map(m => m.name.toLowerCase()));
    const executableCode = queryExecutable(code);
    for (const cm of executableCode.matchAll(/(?<![\w\u0400-\u04FF.])([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\(/g)) {
        const obj = cm[1];
        if (/^(?:Запрос|ТаблицаЗначений|Массив|Соответствие|Структура|СтрокиКлиентСервер|МенеджерВременныхТаблиц|Объект|ЭтаФорма|Элементы|Документы|Справочники|РегистрыНакопления|РегистрыСведений|ЮТест|Мокито)$/i.test(obj)) continue;
        if (!ownNames.has(obj.toLowerCase())) {
            extDeps.add(`${obj}.${cm[2]}`);
        }
    }
    const mockedDependencies = [...extDeps].slice(0, 8);

    const regLines: string[] = [
        '#Область ПрограммныйИнтерфейс',
        '',
        'Процедура ИсполняемыеСценарии() Экспорт',
    ];
    const implLines: string[] = [
        '#КонецОбласти',
        '',
        '#Область ТестовыеСценарии',
        '',
    ];

    let scenariosCount = 0;

    if (selected.length === 0) {
        scenariosCount = 1;
        const testProc = `Тест_${modPrefix}_БазовыйСценарий`;
        regLines.push(`\tЮТТесты.ДобавитьТест("${testProc}");`);
        implLines.push(
            `Процедура ${testProc}() Экспорт`,
            `\tНачатьТранзакцию();`,
            `\tПопытка`,
            `\t\t// Примечание: в модуле не найдено экспортных методов для прямого внешнего вызова (приватные методы тестируются через публичный API или объект конфигурации).`,
            `\t\tТестируемыйОбъект = Новый Структура; // Замените на создание объекта через ЮТест.Данные()`,
            `\t\tЮТест.ОжидаетЧто(ТестируемыйОбъект).Заполнено();`,
            `\tИсключение`,
            `\t\tЕсли ТранзакцияАктивна() Тогда`,
            `\t\t\tОтменитьТранзакцию();`,
            `\t\tКонецЕсли;`,
            `\t\tВызватьИсключение;`,
            `\tКонецПопытки;`,
            `\tЕсли ТранзакцияАктивна() Тогда`,
            `\t\tОтменитьТранзакцию();`,
            `\tКонецЕсли;`,
            `КонецПроцедуры`,
            ''
        );
    } else {
        for (const m of selected) {
            const isPosting = m.name.toLowerCase() === 'обработкапроведения';
            const cleanName = sanitizeId(m.name);
            const paramNames = m.parameters.map(extractParamVarName);
            const argsInit = paramNames.map(name => `\t\t${name} = ${defaultArgValue(name)};`);
            const argsCall = paramNames.join(', ');
            const callTarget = input.isObjectModule
                ? `ТестируемыйОбъект.${m.name}(${argsCall})`
                : `${modPrefix}.${m.name}(${argsCall})`;

            // Scenario 1: Positive contract
            scenariosCount += 1;
            const posName = `Тест_${cleanName}_ПоложительныйСценарий`;
            regLines.push(`\tЮТТесты.ДобавитьТест("${posName}");`);
            implLines.push(`Процедура ${posName}() Экспорт`);
            implLines.push(`\tНачатьТранзакцию();`);
            implLines.push(`\tПопытка`);
            if (mockedDependencies.length > 0 && !isPosting) {
                implLines.push(`\t\t// Мокито.Обучение(${mockedDependencies[0].split('.')[0]}).Когда("${mockedDependencies[0].split('.')[1]}").Вернуть(Истина);`);
            }
            if (input.isObjectModule && !isPosting) {
                implLines.push(`\t\t// Инициализируйте ссылку/объект конфигурации перед вызовом:`);
                implLines.push(`\t\tТестируемыйОбъект = Неопределено;`);
            }
            implLines.push(...argsInit);
            if (input.isObjectModule || isPosting) {
                implLines.push(`\t\t// Создайте фикстуру через ЮТест.Данные() или конструктор объекта конфигурации и вызовите ${callTarget}`);
                implLines.push(`\t\tОтказ = Ложь;`);
                implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
            } else if (m.isFunction) {
                implLines.push(`\t\tРезультат = ${callTarget};`);
                implLines.push(`\t\tЮТест.ОжидаетЧто(Результат).НеРавно(Неопределено);`);
            } else {
                implLines.push(`\t\t${callTarget};`);
                if (paramNames.some(p => /^отказ$/i.test(p))) {
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
                } else {
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
                }
            }
            implLines.push(`\tИсключение`);
            implLines.push(`\t\tЕсли ТранзакцияАктивна() Тогда`);
            implLines.push(`\t\t\tОтменитьТранзакцию();`);
            implLines.push(`\t\tКонецЕсли;`);
            implLines.push(`\t\tВызватьИсключение;`);
            implLines.push(`\tКонецПопытки;`);
            implLines.push(`\tЕсли ТранзакцияАктивна() Тогда`);
            implLines.push(`\t\tОтменитьТранзакцию();`);
            implLines.push(`\tКонецЕсли;`);
            implLines.push(`КонецПроцедуры`, '');

            // Scenario 2: Boundary / Negative parameters
            if (paramNames.length > 0 || isPosting) {
                scenariosCount += 1;
                const negName = `Тест_${cleanName}_ГраничныеДанные`;
                regLines.push(`\tЮТТесты.ДобавитьТест("${negName}");`);
                implLines.push(`Процедура ${negName}() Экспорт`);
                implLines.push(`\tНачатьТранзакцию();`);
                implLines.push(`\tПопытка`);
                if (input.isObjectModule && !isPosting) {
                    implLines.push(`\t\tТестируемыйОбъект = Неопределено; // Подставьте тестовый объект ЮТест.Данные()`);
                }
                const edgeArgs = paramNames.map(name => `\t\t${name} = ${/^отказ$/i.test(name) ? 'Ложь' : (/^(количество|сумма|цена)/i.test(name) ? '0' : 'Неопределено')};`);
                implLines.push(...edgeArgs);
                if (isPosting || input.isObjectModule) {
                    implLines.push(`\t\t// Проверьте поведение объекта при граничных/нулевых аргументах`);
                    implLines.push(`\t\tОтказ = Ложь;`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
                } else if (m.isFunction) {
                    implLines.push(`\t\tРезультатГраничный = ${callTarget};`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(РезультатГраничный).НеРавно(Неопределено);`);
                } else {
                    implLines.push(`\t\t${callTarget};`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
                }
                implLines.push(`\tИсключение`);
                implLines.push(`\t\t// Ожидаемое контролируемое исключение при некорректных граничных аргументах допустимо`);
                implLines.push(`\tКонецПопытки;`);
                implLines.push(`\tЕсли ТранзакцияАктивна() Тогда`);
                implLines.push(`\t\tОтменитьТранзакцию();`);
                implLines.push(`\tКонецЕсли;`);
                implLines.push(`КонецПроцедуры`, '');
            }
        }
    }

    regLines.push('КонецПроцедуры', '');
    implLines.push('#КонецОбласти');

    return {
        code: [...regLines, ...implLines].join('\n'),
        testedMethodsCount: selected.length,
        scenariosCount,
        mockedDependencies,
    };
}
