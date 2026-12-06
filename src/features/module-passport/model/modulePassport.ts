import { extractAllBslMethods } from '../../cfe/model/cfeToolkit';
import { querySources } from '../../../entities/query/model/source';
import { StandardsChecker } from '../../../standardsChecker';
import { ConfigurationMetadata } from '../../../types';

export interface ModulePassportResult {
    readonly moduleName: string;
    readonly moduleRole: string;
    readonly exportedApiCount: number;
    readonly registersAffected: readonly string[];
    readonly queriedTables: readonly string[];
    readonly functionalOptions: readonly string[];
    readonly roundingRisksCount: number;
    readonly standardsIssuesCount: number;
    readonly mermaidDiagram: string;
    readonly report: string;
}

function classifyModuleRole(methodNames: readonly string[], moduleName: string): string {
    const lowerSet = new Set(methodNames.map(m => m.toLowerCase()));
    if (lowerSet.has('обработкапроведения')) return 'Модуль проведения документа / формирование движений по регистрам';
    if (lowerSet.has('присозданиинасервере') || lowerSet.has('oncreateatserver')) return 'Модуль управляемой формы (UI-логика клиента и сервера)';
    if (lowerSet.has('призаписи') || lowerSet.has('обработкапроверкизаполнения')) return 'Модуль объекта (валидация и транзакционная запись)';
    if (/http|rest|web/i.test(moduleName)) return 'Интеграционный модуль / веб-сервис';
    return 'Общий модуль / прикладная бизнес-логика BSL';
}

/** Generate a structured Business Passport + Mermaid movement diagram for analysts, leads, and auditors. */
export function generateModulePassport(input: {
    code: string;
    moduleName?: string;
    metadata?: ConfigurationMetadata;
}): ModulePassportResult {
    const code = String(input.code || '');
    if (!code.trim()) {
        throw new Error('Передайте непустой BSL-код модуля для построения бизнес-паспорта.');
    }

    const moduleName = (input.moduleName || 'МодульBSL').trim();
    const methods = extractAllBslMethods(code);
    const exportedMethods = methods.filter(m => m.isExport);
    const moduleRole = classifyModuleRole(methods.map(m => m.name), moduleName);

    // 1. Register movements (`Движения.<Имя>`)
    const registerSet = new Set<string>();
    const writeFlags = new Map<string, Set<string>>();
    for (const m of code.matchAll(/(?:Движения|RegisterRecords)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/gi)) {
        const regName = m[1];
        if (!['записать', 'write', 'очистить', 'clear', 'прочитать', 'read'].includes(regName.toLowerCase())) {
            registerSet.add(regName);
            if (!writeFlags.has(regName)) writeFlags.set(regName, new Set());
        }
    }
    for (const m of code.matchAll(/ВидДвиженияНакопления\s*\.\s*(Приход|Расход)/gi)) {
        for (const flags of writeFlags.values()) flags.add(m[1]);
    }
    const registersAffected = [...registerSet];

    // 2. Queried 1C metadata tables
    const tableSet = new Set<string>();
    for (const src of querySources(code)) {
        for (const tm of src.text.matchAll(/(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\s+((?:Справочник|Документ|РегистрНакопления|РегистрСведений|РегистрБухгалтерии|РегистрРасчета|Перечисление|Catalog|Document|AccumulationRegister|InformationRegister)\.[А-Яа-яЁёA-Za-z0-9_]+(?:\.[А-Яа-яЁёA-Za-z0-9_]+)?)/gi)) {
            tableSet.add(tm[1]);
        }
    }
    const queriedTables = [...tableSet];

    // 3. Functional options and access control checks
    const foSet = new Set<string>();
    for (const m of code.matchAll(/ПолучитьФункциональнуюОпцию(?:ИЗначение)?\s*\(\s*"([^"]+)"/gi)) {
        foSet.add(m[1]);
    }
    const functionalOptions = [...foSet];

    const accessChecks: string[] = [];
    if (/ПравоДоступа\s*\(/i.test(code)) accessChecks.push('Явная проверка `ПравоДоступа(...)`');
    if (/УстановитьПривилегированныйРежим\s*\(\s*Истина/i.test(code)) accessChecks.push('Внимание: используется `УстановитьПривилегированныйРежим(Истина)` (обход RLS)');
    if (/ОбменДанными\.Загрузка/i.test(code)) accessChecks.push('Учитывается флаг `ОбменДанными.Загрузка`');

    // 4. Penny / distribution rounding heuristic & ITS issues
    let roundingRisksCount = 0;
    const riskNotes: string[] = [];
    if (/(?:Для\s+Каждого|Пока)(?:\s|$)[\s\S]{0,600}(?:Окр\s*\(|Round\s*\()/i.test(code) && !/ОстатокКопеек|Распредел|РазницаКопеек|Максимальн/i.test(code)) {
        roundingRisksCount += 1;
        riskNotes.push('В цикле используется округление `Окр(...)` — проверьте распределение погрешности копеек на последнюю/крупнейшую строку.');
    }

    const stdIssues = StandardsChecker.auditCode(code).filter(i => i.rule !== 'INPUT-EMPTY');

    // 5. Mermaid flowchart
    const safeNodeLabel = (label: string) => label.replace(/["\[\]()]/g, '');
    const mermaidLines = ['```mermaid', 'flowchart LR', `    Src["${safeNodeLabel(moduleName)}"]`];
    if (queriedTables.length > 0) {
        queriedTables.slice(0, 6).forEach((tbl, idx) => {
            mermaidLines.push(`    Q${idx}["Чтение: ${safeNodeLabel(tbl)}"] --> Src`);
        });
    }
    if (registersAffected.length > 0) {
        registersAffected.slice(0, 6).forEach((reg, idx) => {
            const kinds = [...(writeFlags.get(reg) || [])];
            const edgeLabel = kinds.length ? kinds.join('/') : 'Движения';
            mermaidLines.push(`    Src -->|${safeNodeLabel(edgeLabel)}| R${idx}["Регистр: ${safeNodeLabel(reg)}"]`);
        });
    } else if (exportedMethods.length > 0) {
        exportedMethods.slice(0, 4).forEach((m, idx) => {
            mermaidLines.push(`    Src --> API${idx}["${safeNodeLabel(m.name)}()"]`);
        });
    } else {
        mermaidLines.push('    Src --> Logic["Выполнение алгоритма модуля"]');
    }
    mermaidLines.push('```');
    const mermaidDiagram = mermaidLines.join('\n');

    const mdLines: string[] = [
        `## Бизнес-паспорт модуля: \`${moduleName}\``,
        `**Назначение:** ${moduleRole}`,
        input.metadata && !input.metadata.isDemoFallback && input.metadata.name
            ? `**Конфигурация:** ${input.metadata.name}`
            : '',
        '',
        '### 1. Публичный интерфейс и обработчики',
        methods.length > 0
            ? methods.slice(0, 20).map(m => `- ${m.isFunction ? 'Функция' : 'Процедура'} \`${m.name}(${m.parameters.join(', ')})\`${m.isExport ? ' **Экспорт**' : ''}${m.compilationDirective ? ` \`${m.compilationDirective}\`` : ''}`).join('\n')
            : '- Исполняемый код верхнего уровня без выделенных процедур.',
        '',
        '### 2. Движения по регистрам и данные',
        registersAffected.length > 0
            ? registersAffected.map(r => `- Записывает движения в регистр \`${r}\``).join('\n')
            : '- Прямые записи в `Движения.<Регистр>` не обнаружены.',
        queriedTables.length > 0
            ? `- Читает таблицы запросами: ${queriedTables.map(t => `\`${t}\``).join(', ')}`
            : '- Запросы к таблицам БД в модуле не обнаружены.',
        '',
        '### 3. Схема потоков данных (Mermaid)',
        mermaidDiagram,
        '',
        '### 4. Права, функциональные опции и риски',
        functionalOptions.length > 0 ? `- Функциональные опции: ${functionalOptions.map(f => `\`${f}\``).join(', ')}` : '- Функциональные опции не проверяются явно.',
        ...(accessChecks.length > 0 ? accessChecks.map(c => `- ${c}`) : ['- Особых привилегированных режимов / проверок прав не обнаружено.']),
        ...riskNotes.map(r => `- **Риск точности расчёта:** ${r}`),
        `- Замечаний локального аудита ИТС: **${stdIssues.length}**${stdIssues.length > 0 ? ` (${stdIssues.slice(0, 3).map(i => `${i.rule} стр.${i.line}`).join(', ')})` : ''}.`,
    ].filter(line => line !== '');

    return {
        moduleName,
        moduleRole,
        exportedApiCount: exportedMethods.length,
        registersAffected,
        queriedTables,
        functionalOptions,
        roundingRisksCount,
        standardsIssuesCount: stdIssues.length,
        mermaidDiagram,
        report: mdLines.join('\n'),
    };
}
