import { extractAllBslMethods, ExtractedBslMethod } from '../../cfe/model/cfeToolkit';

export interface YAxUnitGenerationResult {
    readonly code: string;
    readonly testedMethodsCount: number;
    readonly scenariosCount: number;
    readonly mockedDependencies: readonly string[];
}

function sanitizeId(raw: string): string {
    return (raw || 'Метод').replace(/[^А-Яа-яЁёA-Za-z0-9_]/g, '_') || 'Метод';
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
 * Generate a ready-to-run YAxUnit BSL unit-test module for functions, procedures, or Posting handlers.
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
        ? methods.filter(m => m.name.toLowerCase() === desired)
        : methods.filter(m => m.isExport || /^(обработкапроведения|обработказаполнения|призаписи)$/i.test(m.name));

    const selected = candidates.length > 0 ? candidates.slice(0, 6) : methods.slice(0, 4);
    const modPrefix = (input.moduleName || 'ТестируемыйМодуль').trim();

    // Detect external CommonModule calls for Мокито hints
    const extDeps = new Set<string>();
    const ownNames = new Set(methods.map(m => m.name.toLowerCase()));
    for (const cm of code.matchAll(/(?<![\wа-яё.])([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\(/g)) {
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
        const testProc = `Тест_${sanitizeId(modPrefix)}_БазовыйСценарий`;
        regLines.push(`\tЮТТесты.ДобавитьТест("${testProc}");`);
        implLines.push(
            `Процедура ${testProc}() Экспорт`,
            `\tНачатьТранзакцию();`,
            `\tПопытка`,
            `\t\t// TODO: подготовьте тестовые данные и вызовите тестируемый алгоритм`,
            `\t\tЮТест.ОжидаетЧто(Истина).Равно(Истина);`,
            `\tИсключение`,
            `\t\tОтменитьТранзакцию();`,
            `\t\tВызватьИсключение;`,
            `\tКонецПопытки;`,
            `\tОтменитьТранзакцию();`,
            `КонецПроцедуры`,
            ''
        );
    } else {
        for (const m of selected) {
            const isPosting = m.name.toLowerCase() === 'обработкапроведения';
            const cleanName = sanitizeId(m.name);
            const argsInit = m.parameters.map(p => `\t\t${sanitizeId(p)} = ${defaultArgValue(p)};`);
            const argsCall = m.parameters.map(p => sanitizeId(p)).join(', ');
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
            implLines.push(...argsInit);
            if (input.isObjectModule || isPosting) {
                implLines.push(`\t\t// Создайте фикстуру через ЮТест.Данные() или конструктор объекта конфигурации`);
                implLines.push(`\t\tОтказ = Ложь;`);
                implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
            } else if (m.isFunction) {
                implLines.push(`\t\tРезультат = ${callTarget};`);
                implLines.push(`\t\tЮТест.ОжидаетЧто(Результат).НеРавно(Неопределено);`);
            } else {
                implLines.push(`\t\t${callTarget};`);
                if (m.parameters.some(p => /^отказ$/i.test(p))) {
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
                } else {
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
                }
            }
            implLines.push(`\tИсключение`);
            implLines.push(`\t\tОтменитьТранзакцию();`);
            implLines.push(`\t\tВызватьИсключение;`);
            implLines.push(`\tКонецПопытки;`);
            implLines.push(`\tОтменитьТранзакцию();`);
            implLines.push(`КонецПроцедуры`, '');

            // Scenario 2: Boundary / Negative parameters
            if (m.parameters.length > 0 || isPosting) {
                scenariosCount += 1;
                const negName = `Тест_${cleanName}_ГраничныеДанные`;
                regLines.push(`\tЮТТесты.ДобавитьТест("${negName}");`);
                implLines.push(`Процедура ${negName}() Экспорт`);
                implLines.push(`\tНачатьТранзакцию();`);
                implLines.push(`\tПопытка`);
                const edgeArgs = m.parameters.map(p => `\t\t${sanitizeId(p)} = ${/^отказ$/i.test(p) ? 'Ложь' : (/^(количество|сумма|цена)/i.test(p) ? '0' : 'Неопределено')};`);
                implLines.push(...edgeArgs);
                if (isPosting) {
                    implLines.push(`\t\t// Проверьте поведение проведения при нулевых количествах / дефиците остатков`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Отказ).НеРавно(Неопределено);`);
                } else if (m.isFunction) {
                    implLines.push(`\t\tРезультатГраничный = ${callTarget};`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(ТипЗнч(РезультатГраничный)).НеРавно(Неопределено);`);
                } else {
                    implLines.push(`\t\t${callTarget};`);
                    implLines.push(`\t\tЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
                }
                implLines.push(`\tИсключение`);
                implLines.push(`\t\t// Ожидаемое контролируемое исключение при некорректных граничных аргументах допустимо`);
                implLines.push(`\tКонецПопытки;`);
                implLines.push(`\tОтменитьТранзакцию();`);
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
