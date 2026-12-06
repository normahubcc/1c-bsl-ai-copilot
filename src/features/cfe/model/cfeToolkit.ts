import { BSLToken, BSLTokenizer, BSLTokenType } from '../../../bslTokenizer';
import { splitParameters } from '../../../shared/bsl/parameters';
import { identifier, withoutComments } from '../../../shared/bsl/text';

export type CfeDirectiveKind = 'Вместо' | 'Перед' | 'После' | 'ИзменениеИКонтроль';

export interface ExtensionAnnotation {
    readonly directive: CfeDirectiveKind;
    readonly targetMethod: string;
}

export interface ExtractedBslMethod {
    readonly name: string;
    readonly isFunction: boolean;
    readonly isAsync: boolean;
    readonly isExport: boolean;
    readonly compilationDirective?: string;
    readonly extensionAnnotation?: ExtensionAnnotation;
    readonly paramsDeclaration: string;
    readonly parameters: string[];
    readonly bodyText: string;
    readonly startLine: number;
    readonly endLine: number;
}

export interface ChangeAndValidateOptions {
    targetMethod: string;
    originalMethodCode?: string;
    customLogic?: string;
    removeSnippet?: string;
    insertAfterSnippet?: string;
    compilationDirective?: string;
}

export interface CfeUpgradeConflict {
    readonly code: 'CFE-UPG-001' | 'CFE-UPG-002' | 'CFE-UPG-003' | 'CFE-UPG-004' | 'CFE-UPG-005';
    readonly severity: 'critical' | 'warning';
    readonly directive: CfeDirectiveKind;
    readonly targetMethod: string;
    readonly interceptorName: string;
    readonly line: number;
    readonly message: string;
    readonly recommendation: string;
}

export interface CfeUpgradeAnalysis {
    readonly interceptorsCount: number;
    readonly conflictsCount: number;
    readonly criticalCount: number;
    readonly warningCount: number;
    readonly status: 'clean' | 'warnings' | 'conflicts';
    readonly conflicts: CfeUpgradeConflict[];
    readonly report: string;
}

const DIRECTIVE_MAP: Record<string, CfeDirectiveKind> = {
    'вместо': 'Вместо',
    'instead': 'Вместо',
    'перед': 'Перед',
    'before': 'Перед',
    'после': 'После',
    'after': 'После',
    'изменениеиконтроль': 'ИзменениеИКонтроль',
    'changeandvalidate': 'ИзменениеИКонтроль',
};

const COMP_DIRECTIVE_ALLOWLIST = new Map<string, string>([
    ['&наклиенте', '&НаКлиенте'],
    ['&atclient', '&НаКлиенте'],
    ['&насервере', '&НаСервере'],
    ['&atserver', '&НаСервере'],
    ['&наклиентенасервере', '&НаКлиентеНаСервере'],
    ['&atclientatserver', '&НаКлиентеНаСервере'],
    ['&наклиентенасерверебезконтекста', '&НаКлиентеНаСервереБезКонтекста'],
    ['&atclientatservernocontext', '&НаКлиентеНаСервереБезКонтекста'],
    ['&насерверебезконтекста', '&НаСервереБезКонтекста'],
    ['&atservernocontext', '&НаСервереБезКонтекста'],
]);

function parseExtensionAnnotation(directiveText: string): ExtensionAnnotation | undefined {
    const match = directiveText.match(/^&(Вместо|Перед|После|ИзменениеИКонтроль|Instead|Before|After|ChangeAndValidate)\s*\(\s*"([^"]+)"\s*\)$/i);
    if (!match) return undefined;
    const mapped = DIRECTIVE_MAP[match[1].toLowerCase()];
    if (!mapped) return undefined;
    return { directive: mapped, targetMethod: match[2].trim() };
}

function normalizeCompilationDirective(raw?: string): string | undefined {
    if (!raw) return undefined;
    return COMP_DIRECTIVE_ALLOWLIST.get(raw.trim().toLowerCase());
}

/** Extract structured BSL methods, directives, signatures, and bodies from module source. */
export function extractAllBslMethods(moduleCode: string): ExtractedBslMethod[] {
    if (!moduleCode || !moduleCode.trim()) return [];
    const lines = moduleCode.split(/\r?\n/);
    const tokens = BSLTokenizer.tokenize(moduleCode);
    const methods: ExtractedBslMethod[] = [];
    let pendingDirectives: string[] = [];

    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (tok.type === BSLTokenType.COMMENT) continue;

        if (tok.type === BSLTokenType.DIRECTIVE) {
            const extKind = DIRECTIVE_MAP[tok.value.slice(1).toLowerCase()];
            if (tokens[i + 1]?.value === '(') {
                let depth = 0;
                let endIdx = i + 1;
                const argParts: string[] = [];
                while (endIdx < tokens.length) {
                    const inner = tokens[endIdx];
                    if (inner.value === '(') {
                        depth += 1;
                    } else if (inner.value === ')') {
                        depth -= 1;
                        if (depth === 0) break;
                    } else if (inner.type !== BSLTokenType.COMMENT) {
                        argParts.push(inner.value);
                    }
                    endIdx += 1;
                }
                if (extKind && tokens[i + 2]?.type === BSLTokenType.STRING_LITERAL && endIdx === i + 3) {
                    pendingDirectives.push(`${tok.value}(${tokens[i + 2].value})`);
                } else {
                    pendingDirectives.push(`${tok.value}(${argParts.join(' ')})`);
                }
                i = endIdx;
            } else {
                pendingDirectives.push(tok.value.trim());
            }
            continue;
        }

        if (tok.type !== BSLTokenType.KEYWORD) {
            pendingDirectives = [];
            continue;
        }

        const kw = tok.value.toLowerCase();
        if (kw === 'асинх' || kw === 'async') {
            continue;
        }

        if (kw !== 'процедура' && kw !== 'procedure' && kw !== 'функция' && kw !== 'function') {
            pendingDirectives = [];
            continue;
        }

        const isFunction = kw === 'функция' || kw === 'function';
        const isAsync = i > 0
            && tokens[i - 1].type === BSLTokenType.KEYWORD
            && /^(?:асинх|async)$/i.test(tokens[i - 1].value);
        const nameTok = tokens[i + 1];
        if (!nameTok || nameTok.type !== BSLTokenType.IDENTIFIER) {
            pendingDirectives = [];
            continue;
        }

        let compilationDirective: string | undefined;
        let extensionAnnotation: ExtensionAnnotation | undefined;
        for (const dir of pendingDirectives) {
            const ext = parseExtensionAnnotation(dir);
            if (ext) {
                extensionAnnotation = ext;
                continue;
            }
            const comp = normalizeCompilationDirective(dir);
            if (comp && !compilationDirective) {
                compilationDirective = comp;
            }
        }
        pendingDirectives = [];

        // Locate parameter list (...) and optional Экспорт/Export
        let cursor = i + 2;
        while (cursor < tokens.length && tokens[cursor].value !== '(') cursor++;
        if (cursor >= tokens.length) continue;

        const openParenOffset = tokens[cursor].offset;
        let parenDepth = 0;
        let closeParenTok: BSLToken | undefined;
        for (; cursor < tokens.length; cursor++) {
            if (tokens[cursor].value === '(') parenDepth++;
            else if (tokens[cursor].value === ')') {
                parenDepth--;
                if (parenDepth === 0) {
                    closeParenTok = tokens[cursor];
                    break;
                }
            }
        }
        if (!closeParenTok) continue;

        const paramsDeclaration = moduleCode.slice(openParenOffset + 1, closeParenTok.offset).trim();
        let headerEndLine = closeParenTok.line;
        let isExport = false;
        let bodyScan = cursor + 1;
        while (bodyScan < tokens.length && tokens[bodyScan].type === BSLTokenType.COMMENT) bodyScan++;
        if (
            bodyScan < tokens.length
            && tokens[bodyScan].type === BSLTokenType.KEYWORD
            && /^(?:экспорт|export)$/i.test(tokens[bodyScan].value)
        ) {
            isExport = true;
            headerEndLine = tokens[bodyScan].line;
            bodyScan++;
        }

        const endKeywordRe = isFunction ? /^(?:конецфункции|endfunction)$/i : /^(?:конецпроцедуры|endprocedure)$/i;
        let endTok: BSLToken | undefined;
        for (let k = bodyScan; k < tokens.length; k++) {
            const candidate = tokens[k];
            if (candidate.type === BSLTokenType.KEYWORD && endKeywordRe.test(candidate.value)) {
                endTok = candidate;
                i = k;
                break;
            }
        }
        if (!endTok) break;

        const bodyLines = lines.slice(headerEndLine, endTok.line - 1);
        methods.push({
            name: nameTok.value,
            isFunction,
            isAsync,
            isExport,
            compilationDirective,
            extensionAnnotation,
            paramsDeclaration,
            parameters: paramsDeclaration ? splitParameters(paramsDeclaration) : [],
            bodyText: bodyLines.join('\n'),
            startLine: tok.line,
            endLine: endTok.line,
        });
    }

    return methods;
}

/** Find a specific procedure or function by name (case-insensitive) inside BSL code. */
export function extractMethodFromBslModule(moduleCode: string, targetMethod: string): ExtractedBslMethod | null {
    const cleanTarget = targetMethod.trim().toLowerCase();
    if (!cleanTarget) return null;
    const found = extractAllBslMethods(moduleCode).find(m => m.name.toLowerCase() === cleanTarget);
    return found ?? null;
}

function findTrimmedLineSequence(bodyLines: readonly string[], snippet: string): { start: number; end: number } | null {
    const needles = snippet.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (needles.length === 0) return null;
    for (let start = 0; start < bodyLines.length; start++) {
        if (bodyLines[start].trim() !== needles[0]) continue;
        let ni = 1;
        let bi = start + 1;
        while (ni < needles.length && bi < bodyLines.length) {
            const candidate = bodyLines[bi].trim();
            if (!candidate) {
                bi++;
                continue;
            }
            if (candidate !== needles[ni]) break;
            ni++;
            bi++;
        }
        if (ni === needles.length) {
            return { start, end: bi - 1 };
        }
    }
    return null;
}

function formatInsertedBlockLines(logic: string | undefined, defaultComment: string): string[] {
    const rawLines = (logic && logic.trim() ? logic : defaultComment).split(/\r?\n/);
    while (rawLines.length > 0 && !rawLines[0].trim()) rawLines.shift();
    while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
    return rawLines.map(line => (line.trim() ? (/^\s/.test(line) ? line : `    ${line}`) : ''));
}

/** Generate a safe &ИзменениеИКонтроль interceptor strictly from an existing vendor method. */
export function generateChangeAndValidateInterceptor(options: ChangeAndValidateOptions): string {
    const targetName = identifier(options.targetMethod, 'Перехватываемый метод');
    if (!options.originalMethodCode || !options.originalMethodCode.trim()) {
        throw new Error('&ИзменениеИКонтроль требует исходного метода поставщика. Передайте originalMethodCode или вставьте код типового метода.');
    }

    const vendorMethod = extractMethodFromBslModule(options.originalMethodCode, targetName);
    if (!vendorMethod) {
        throw new Error(`Метод "${targetName}" не найден в исходном коде поставщика.`);
    }

    const bodyLines = vendorMethod.bodyText ? vendorMethod.bodyText.split(/\r?\n/) : [];
    const customText = options.customLogic?.trim() || '';

    if (options.removeSnippet && options.removeSnippet.trim()) {
        const range = findTrimmedLineSequence(bodyLines, options.removeSnippet);
        if (!range) {
            throw new Error('Фрагмент для #Удаление не найден в исходном методе поставщика.');
        }
        const replacement = [
            '#Удаление',
            ...bodyLines.slice(range.start, range.end + 1),
            '#КонецУдаления',
            ...(customText
                ? ['#Вставка', ...formatInsertedBlockLines(customText, '// Доработка в расширении'), '#КонецВставки']
                : []),
        ];
        bodyLines.splice(range.start, range.end - range.start + 1, ...replacement);
    } else if (options.insertAfterSnippet && options.insertAfterSnippet.trim()) {
        const anchor = findTrimmedLineSequence(bodyLines, options.insertAfterSnippet);
        if (!anchor) {
            throw new Error('Опорная строка для #Вставка не найдена в исходном методе поставщика.');
        }
        const insertion = [
            '#Вставка',
            ...formatInsertedBlockLines(options.customLogic, '// Доработка в расширении'),
            '#КонецВставки',
        ];
        bodyLines.splice(anchor.end + 1, 0, ...insertion);
    } else {
        const insertion = [
            '#Вставка',
            ...formatInsertedBlockLines(options.customLogic, '// Доработка в расширении'),
            '#КонецВставки',
        ];
        let insertIdx = bodyLines.length;
        if (vendorMethod.isFunction) {
            for (let i = bodyLines.length - 1; i >= 0; i--) {
                const stripped = bodyLines[i].replace(/\/\/.*$/, '').trim();
                if (/^(?:Возврат|Return)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(stripped)) {
                    insertIdx = i;
                    break;
                }
            }
        }
        bodyLines.splice(insertIdx, 0, ...insertion);
    }

    const compDirective = options.compilationDirective
        ? normalizeCompilationDirective(options.compilationDirective)
        : vendorMethod.compilationDirective;
    if (options.compilationDirective && !compDirective) {
        throw new Error('Неизвестная директива компиляции.');
    }

    const headerKeyword = `${vendorMethod.isAsync ? 'Асинх ' : ''}${vendorMethod.isFunction ? 'Функция' : 'Процедура'}`;
    const footerKeyword = vendorMethod.isFunction ? 'КонецФункции' : 'КонецПроцедуры';
    // Extension &ИзменениеИКонтроль methods never declare Экспорт even when the vendor method is exported.
    return [
        `// BSL-шаблон &ИзменениеИКонтроль для метода "${vendorMethod.name}". Проверьте контекст в Конфигураторе.`,
        ...(compDirective ? [compDirective] : []),
        `&ИзменениеИКонтроль("${vendorMethod.name}")`,
        `${headerKeyword} Расш_${vendorMethod.name}(${vendorMethod.paramsDeclaration})`,
        ...bodyLines,
        footerKeyword,
    ].join('\n');
}

function normalizeParamToken(param: string): { isVal: boolean; hasDefault: boolean } {
    const trimmed = param.trim();
    return {
        isVal: /^(?:Знач|Val)\s+/i.test(trimmed),
        hasDefault: trimmed.includes('='),
    };
}

function parseChangeAndValidateBlocks(bodyText: string): {
    deleteBlocks: string[][];
    insertAnchors: Array<{ before?: string; after?: string }>;
} {
    const lines = bodyText.split(/\r?\n/);
    const deleteBlocks: string[][] = [];
    const insertAnchors: Array<{ before?: string; after?: string }> = [];

    const nearestVendorLine = (startIdx: number, step: -1 | 1): string | undefined => {
        let depth = 0;
        for (let idx = startIdx + step; idx >= 0 && idx < lines.length; idx += step) {
            const trimmed = lines[idx].trim();
            if (!trimmed || trimmed.startsWith('//')) continue;
            if (/^#(?:Вставка|Удаление|Insert|Delete)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(trimmed)) {
                if (step === 1) depth++;
                else if (depth > 0) depth--;
                continue;
            }
            if (/^#(?:КонецВставки|КонецУдаления|EndInsert|EndDelete)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(trimmed)) {
                if (step === -1) depth++;
                else if (depth > 0) depth--;
                continue;
            }
            if (depth === 0 && !trimmed.startsWith('#')) {
                return trimmed;
            }
        }
        return undefined;
    };

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (/^#(?:Удаление|Delete)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(trimmed)) {
            const block: string[] = [];
            let j = i + 1;
            while (j < lines.length && !/^#(?:КонецУдаления|EndDelete)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(lines[j].trim())) {
                if (lines[j].trim()) block.push(lines[j].trim());
                j++;
            }
            if (block.length > 0) deleteBlocks.push(block);
            i = j;
            continue;
        }
        if (/^#(?:Вставка|Insert)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(trimmed)) {
            const before = nearestVendorLine(i, -1);
            let j = i + 1;
            while (j < lines.length && !/^#(?:КонецВставки|EndInsert)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(lines[j].trim())) j++;
            const after = j < lines.length ? nearestVendorLine(j, 1) : undefined;
            if (before || after) insertAnchors.push({ before, after });
            i = j;
        }
    }

    return { deleteBlocks, insertAnchors };
}

function normalizeMethodBodyForDiff(bodyText: string): string {
    return withoutComments(bodyText)
        .split(/\r?\n/)
        .map(line => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n');
}

/** 2-way / 3-way conflict analyzer for upgrading 1C CFE extensions onto a new vendor configuration release. */
export function analyzeCfeUpgradeConflicts(input: {
    extensionModuleCode: string;
    newVendorModuleCode: string;
    oldVendorModuleCode?: string;
}): CfeUpgradeAnalysis {
    if (!input || typeof input.extensionModuleCode !== 'string' || !input.extensionModuleCode.trim()) {
        throw new Error('Укажите исходный код модуля расширения (extensionModuleCode).');
    }
    if (typeof input.newVendorModuleCode !== 'string' || !input.newVendorModuleCode.trim()) {
        throw new Error('Укажите исходный код типового модуля нового релиза (newVendorModuleCode).');
    }

    const extMethods = extractAllBslMethods(input.extensionModuleCode).filter(m => m.extensionAnnotation);
    const newVendorMethods = new Map(extractAllBslMethods(input.newVendorModuleCode).map(m => [m.name.toLowerCase(), m]));
    const oldVendorMethods = input.oldVendorModuleCode && input.oldVendorModuleCode.trim()
        ? new Map(extractAllBslMethods(input.oldVendorModuleCode).map(m => [m.name.toLowerCase(), m]))
        : undefined;

    const conflicts: CfeUpgradeConflict[] = [];

    for (const ext of extMethods) {
        const ann = ext.extensionAnnotation!;
        const targetKey = ann.targetMethod.toLowerCase();
        const vendor = newVendorMethods.get(targetKey);

        if (!vendor) {
            conflicts.push({
                code: 'CFE-UPG-001',
                severity: 'critical',
                directive: ann.directive,
                targetMethod: ann.targetMethod,
                interceptorName: ext.name,
                line: ext.startLine,
                message: `Целевой метод поставщика "${ann.targetMethod}" удалён или переименован в новом релизе.`,
                recommendation: 'Найдите новый метод поставщика, перенесите перехват вручную или удалите устаревший перехват.',
            });
            continue;
        }

        const kindMismatch = (ann.directive === 'Перед' || ann.directive === 'После')
            ? ext.isFunction
            : ext.isFunction !== vendor.isFunction;
        const countMismatch = ext.parameters.length !== vendor.parameters.length;
        const valMismatch = !countMismatch && ext.parameters.some((p, idx) =>
            normalizeParamToken(p).isVal !== normalizeParamToken(vendor.parameters[idx]).isVal
        );
        if (kindMismatch || countMismatch || valMismatch) {
            conflicts.push({
                code: 'CFE-UPG-002',
                severity: 'critical',
                directive: ann.directive,
                targetMethod: ann.targetMethod,
                interceptorName: ext.name,
                line: ext.startLine,
                message: `Сигнатура "${ext.name}" не совпадает с новым методом поставщика "${vendor.name}" (параметров: ${ext.parameters.length} vs ${vendor.parameters.length}).`,
                recommendation: 'Обновите вид метода и список параметров перехвата по новой сигнатуре поставщика.',
            });
            continue;
        }

        const vendorBodyLines = vendor.bodyText.split(/\r?\n/);

        if (ann.directive === 'ИзменениеИКонтроль') {
            const { deleteBlocks, insertAnchors } = parseChangeAndValidateBlocks(ext.bodyText);
            for (const block of deleteBlocks) {
                if (!findTrimmedLineSequence(vendorBodyLines, block.join('\n'))) {
                    conflicts.push({
                        code: 'CFE-UPG-003',
                        severity: 'critical',
                        directive: ann.directive,
                        targetMethod: ann.targetMethod,
                        interceptorName: ext.name,
                        line: ext.startLine,
                        message: `Блок #Удаление в "${ext.name}" больше не совпадает с кодом "${vendor.name}" в новом релизе — расширение не применится.`,
                        recommendation: 'Пересоздайте &ИзменениеИКонтроль по новому исходному коду метода поставщика.',
                    });
                }
            }

            const trimmedVendorSet = new Set(vendorBodyLines.map(l => l.trim()).filter(Boolean));
            for (const anchor of insertAnchors) {
                const beforeMissing = Boolean(anchor.before) && !trimmedVendorSet.has(anchor.before!);
                const afterMissing = Boolean(anchor.after) && !trimmedVendorSet.has(anchor.after!);
                if (beforeMissing || afterMissing) {
                    conflicts.push({
                        code: 'CFE-UPG-004',
                        severity: 'warning',
                        directive: ann.directive,
                        targetMethod: ann.targetMethod,
                        interceptorName: ext.name,
                        line: ext.startLine,
                        message: `Опорный контекст вокруг #Вставка в "${ext.name}" изменился в новом релизе — проверьте точку вставки.`,
                        recommendation: 'Сверьте положение #Вставка с обновлённым телом метода в Конфигураторе/EDT.',
                    });
                }
            }
        }

        if (ann.directive === 'Вместо' && oldVendorMethods) {
            const oldVendor = oldVendorMethods.get(targetKey);
            if (oldVendor && normalizeMethodBodyForDiff(oldVendor.bodyText) !== normalizeMethodBodyForDiff(vendor.bodyText)) {
                conflicts.push({
                    code: 'CFE-UPG-005',
                    severity: 'warning',
                    directive: ann.directive,
                    targetMethod: ann.targetMethod,
                    interceptorName: ext.name,
                    line: ext.startLine,
                    message: `Типовой метод "${vendor.name}" изменился между старым и новым релизом под перехватом &Вместо "${ext.name}".`,
                    recommendation: 'Сравните изменения поставщика и перенесите их внутрь копии кода (или замените &Вместо на &Перед/&После/&ИзменениеИКонтроль).',
                });
            }
        }
    }

    const criticalCount = conflicts.filter(c => c.severity === 'critical').length;
    const warningCount = conflicts.filter(c => c.severity === 'warning').length;
    const status: CfeUpgradeAnalysis['status'] = criticalCount > 0 ? 'conflicts' : warningCount > 0 ? 'warnings' : 'clean';

    const reportLines: string[] = [
        '## Анализ совместимости расширения CFE при обновлении конфигурации',
        `Проверено перехватов: **${extMethods.length}**. Критичных конфликтов: **${criticalCount}**, предупреждений: **${warningCount}**.`,
        '',
    ];
    if (extMethods.length === 0) {
        reportLines.push('Перехваты (&Вместо, &Перед, &После, &ИзменениеИКонтроль) в модуле расширения не обнаружены.');
    } else if (conflicts.length === 0) {
        reportLines.push('Все перехваты совместимы с сигнатурами и контекстом нового релиза.');
    } else {
        conflicts.forEach((c, idx) => {
            const tag = c.severity === 'critical' ? '[КРИТИЧНО]' : '[ВНИМАНИЕ]';
            reportLines.push(`${idx + 1}. **${tag} ${c.code}** (\`${c.interceptorName}\` → \`&${c.directive}("${c.targetMethod}")\`, стр. ${c.line}): ${c.message}`);
            reportLines.push(`   - Рекомендация: ${c.recommendation}`);
        });
    }

    return {
        interceptorsCount: extMethods.length,
        conflictsCount: conflicts.length,
        criticalCount,
        warningCount,
        status,
        conflicts,
        report: reportLines.join('\n'),
    };
}
