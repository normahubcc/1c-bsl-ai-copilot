/**
 * 1C:Enterprise (BSL) Lexer, Tokenizer, and AST Scope Analyzer.
 *
 * Provides deterministic lexical analysis of 1C code without regex fragility:
 * - Proper string literal parsing with escaped quotes ("") and multiline pipes (|)
 * - Comment filtering (//)
 * - Compilation directives (&НаКлиенте, &НаСервере, &НаСервереБезКонтекста, &Вместо, etc.)
 * - Preprocessor instructions (#Если, #КонецЕсли, #Область, etc.)
 * - Method parameter parsing (Знач/Val, default values, multiline Export, Async/Асинх)
 * - Scope analysis: local variables (Перем/Var), parameters, current method, loop/try depth, metadata refs
 */

export enum BSLTokenType {
    KEYWORD = 'KEYWORD',
    DIRECTIVE = 'DIRECTIVE',
    PREPROCESSOR = 'PREPROCESSOR',
    IDENTIFIER = 'IDENTIFIER',
    STRING_LITERAL = 'STRING_LITERAL',
    NUMBER_LITERAL = 'NUMBER_LITERAL',
    DATE_LITERAL = 'DATE_LITERAL',
    COMMENT = 'COMMENT',
    OPERATOR = 'OPERATOR',
    PUNCTUATION = 'PUNCTUATION',
    UNKNOWN = 'UNKNOWN'
}

export interface BSLToken {
    type: BSLTokenType;
    value: string;
    line: number;
    column: number;
    offset: number;
}

export interface BSLMethodParameter {
    name: string;
    isVal: boolean;
    defaultValue?: string;
}

export interface BSLMethodInfo {
    name: string;
    isFunction: boolean;
    parameters: BSLMethodParameter[];
    directive?: string;
    directives?: string[];
    startLine: number;
    endLine?: number;
    isExport: boolean;
    isAsync?: boolean;
}

export interface BSLScopeContext {
    currentMethod?: BSLMethodInfo;
    compilationDirective?: string;
    localVariables: string[];
    insideLoop: boolean;
    insideTry: boolean;
    referencedMetadata: string[];
}

const TOKEN_CACHE_MAX = 8;
const tokenCache = new Map<string, { version: number; length: number; tokens: BSLToken[] }>();

const METADATA_MANAGER_NAMES = new Set([
    'справочники', 'catalogs',
    'документы', 'documents',
    'регистрынакопления', 'accumulationregisters',
    'регистрысведений', 'informationregisters',
    'регистрыбухгалтерии', 'accountingregisters',
    'регистрырасчета', 'calculationregisters',
    'планысчетов', 'chartsofaccounts',
    'планывидовхарактеристик', 'chartsofcharacteristictypes',
    'планывидоврасчета', 'chartsofcalculationtypes',
    'планыобмена', 'exchangeplans',
    'перечисления', 'enums',
    'константы', 'constants',
    'отчеты', 'reports',
    'обработки', 'dataprocessors',
    'журналыдокументов', 'documentjournals',
    'бизнеспроцессы', 'businessprocesses',
    'задачи', 'tasks',
]);

const QUERY_METADATA_REF_RE = /(?:^|[\s,(|])(?:ИЗ|FROM|СОЕДИНЕНИЕ|JOIN)\s+((?:Справочник|Catalog|Документ|Document|РегистрНакопления|AccumulationRegister|РегистрСведений|InformationRegister|РегистрБухгалтерии|AccountingRegister|РегистрРасчета|CalculationRegister|ПланСчетов|ChartOfAccounts|ПланВидовХарактеристик|ChartOfCharacteristicTypes|ПланВидовРасчета|ChartOfCalculationTypes|ПланОбмена|ExchangePlan|Перечисление|Enum|Константа|Constant|ЖурналДокументов|DocumentJournal|БизнесПроцесс|BusinessProcess|Задача|Task)\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/gi;

export class BSLTokenizer {
    private static readonly KEYWORDS = new Set([
        'процедура', 'функция', 'конецпроцедуры', 'конецфункции',
        'если', 'тогда', 'иначеесли', 'иначе', 'конецесли',
        'для', 'каждого', 'из', 'по', 'цикл', 'конеццикла',
        'пока', 'попытка', 'исключение', 'конецпопытки',
        'возврат', 'продолжить', 'прервать', 'перем', 'экспорт',
        'новый', 'выполнить', 'и', 'или', 'не', 'истина', 'ложь', 'неопределено',
        'знач', 'асинх', 'ждать', 'перейти', 'вызватьисключение', 'добавитьобработчик', 'удалитьобработчик',
        'procedure', 'function', 'endprocedure', 'endfunction',
        'if', 'then', 'elsif', 'else', 'endif',
        'for', 'each', 'in', 'to', 'do', 'enddo',
        'while', 'try', 'except', 'endtry',
        'return', 'continue', 'break', 'var', 'export',
        'new', 'execute', 'and', 'or', 'not', 'true', 'false', 'undefined',
        'val', 'async', 'await', 'goto', 'raise', 'addhandler', 'removehandler'
    ]);

    public static tokenizeCached(uri: string, version: number, source: string): BSLToken[] {
        const cached = tokenCache.get(uri);
        if (cached && cached.version === version && cached.length === source.length) {
            return cached.tokens;
        }
        const tokens = this.tokenize(source);
        tokenCache.delete(uri);
        tokenCache.set(uri, { version, length: source.length, tokens });
        if (tokenCache.size > TOKEN_CACHE_MAX) {
            const oldestKey = tokenCache.keys().next().value;
            if (oldestKey !== undefined) tokenCache.delete(oldestKey);
        }
        return tokens;
    }

    public static clearCache(uri?: string): void {
        if (uri !== undefined) {
            tokenCache.delete(uri);
        } else {
            tokenCache.clear();
        }
    }

    /**
     * Tokenizes full BSL code into a sequential stream of tokens.
     */
    public static tokenize(source: string): BSLToken[] {
        const tokens: BSLToken[] = [];
        let i = 0;
        let line = 1;
        let lineStart = 0;

        while (i < source.length) {
            const ch = source[i];
            const col = i - lineStart + 1;

            // Handle Newlines
            if (ch === '\n') {
                line++;
                i++;
                lineStart = i;
                continue;
            }
            if (ch === '\r') {
                if (source[i + 1] === '\n') {
                    i++;
                }
                line++;
                i++;
                lineStart = i;
                continue;
            }

            // Whitespace (including non-breaking space \u00A0 from ITS/Configurator copies)
            if (ch === ' ' || ch === '\t' || ch === '\u00A0') {
                i++;
                continue;
            }

            // Single line Comment //
            if (ch === '/' && source[i + 1] === '/') {
                const start = i;
                while (i < source.length && source[i] !== '\n' && source[i] !== '\r') {
                    i++;
                }
                tokens.push({
                    type: BSLTokenType.COMMENT,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Compilation Directive &НаКлиенте, &НаСервере, &Вместо...
            if (ch === '&') {
                const start = i;
                i++;
                while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
                    i++;
                }
                tokens.push({
                    type: BSLTokenType.DIRECTIVE,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Preprocessor Instruction #Если, #Область, #КонецОбласти...
            if (ch === '#') {
                const start = i;
                i++;
                while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
                    i++;
                }
                tokens.push({
                    type: BSLTokenType.PREPROCESSOR,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // String Literal with escaped quotes "" and multiline pipe |
            if (ch === '"' || ch === '|') {
                const start = i;
                i++;
                while (i < source.length) {
                    if (source[i] === '"') {
                        if (source[i + 1] === '"') {
                            i += 2;
                            continue;
                        } else {
                            i++;
                            break;
                        }
                    } else if (source[i] === '\n' || source[i] === '\r') {
                        break;
                    } else {
                        i++;
                    }
                }

                tokens.push({
                    type: BSLTokenType.STRING_LITERAL,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Date Literal '20260101'
            if (ch === "'") {
                const start = i;
                i++;
                while (i < source.length && source[i] !== "'" && source[i] !== '\n' && source[i] !== '\r') {
                    i++;
                }
                if (source[i] === "'") i++;
                tokens.push({
                    type: BSLTokenType.DATE_LITERAL,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Number Literal
            if (/[0-9]/.test(ch)) {
                const start = i;
                while (i < source.length && /[0-9.]/.test(source[i])) {
                    i++;
                }
                tokens.push({
                    type: BSLTokenType.NUMBER_LITERAL,
                    value: source.substring(start, i),
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Identifiers and Keywords
            if (/[а-яА-ЯёЁa-zA-Z_]/.test(ch)) {
                const start = i;
                while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
                    i++;
                }
                const val = source.substring(start, i);
                const isKw = this.KEYWORDS.has(val.toLowerCase());

                tokens.push({
                    type: isKw ? BSLTokenType.KEYWORD : BSLTokenType.IDENTIFIER,
                    value: val,
                    line,
                    column: col,
                    offset: start
                });
                continue;
            }

            // Multi-character and single-character Operators & Punctuation
            if (ch === '<' && source[i + 1] === '>') {
                tokens.push({ type: BSLTokenType.OPERATOR, value: '<>', line, column: col, offset: i });
                i += 2;
                continue;
            }
            if ((ch === '<' || ch === '>') && source[i + 1] === '=') {
                tokens.push({ type: BSLTokenType.OPERATOR, value: ch + '=', line, column: col, offset: i });
                i += 2;
                continue;
            }

            if ('=+-*/%<>'.includes(ch)) {
                tokens.push({ type: BSLTokenType.OPERATOR, value: ch, line, column: col, offset: i });
                i++;
                continue;
            }

            if (';,().[]'.includes(ch)) {
                tokens.push({ type: BSLTokenType.PUNCTUATION, value: ch, line, column: col, offset: i });
                i++;
                continue;
            }

            tokens.push({ type: BSLTokenType.UNKNOWN, value: ch, line, column: col, offset: i });
            i++;
        }

        return tokens;
    }
}

export class BSLScopeAnalyzer {
    /**
     * Extracts rich AST scope context at the specified line and column.
     */
    public static analyzeScopeAtPosition(tokens: BSLToken[], targetLine: number, targetCol: number): BSLScopeContext {
        const wholeSnippetMode = !Number.isFinite(targetLine) || targetLine >= 1_000_000;
        let currentMethod: BSLMethodInfo | undefined;
        let pendingDirectives: string[] = [];
        let pendingAsync = false;
        const moduleVariables = new Set<string>();
        const methodVariables = new Set<string>();
        const moduleReferencedMetadata = new Set<string>();
        const methodReferencedMetadata = new Set<string>();

        let loopDepth = 0;
        let tryDepth = 0;

        let i = 0;
        while (i < tokens.length) {
            const token = tokens[i];
            if (token.line > targetLine || (token.line === targetLine && token.column > targetCol)) {
                break;
            }

            // Track Directives (&НаКлиенте, &НаСервере, &Вместо...)
            if (token.type === BSLTokenType.DIRECTIVE) {
                pendingDirectives.push(token.value);
                // Skip optional extension argument ("ИмяМетода") without eating into subsequent procedure headers
                if (tokens[i + 1]?.value === '(') {
                    const directiveLine = token.line;
                    i += 2;
                    while (i < tokens.length && tokens[i].value !== ')' && tokens[i].line === directiveLine) {
                        i++;
                    }
                    if (i < tokens.length && tokens[i].value !== ')') {
                        i--;
                    }
                }
                i++;
                continue;
            }

            // Async modifier preceding Procedure / Function
            const lower = token.value.toLowerCase();
            if (token.type === BSLTokenType.KEYWORD && (lower === 'асинх' || lower === 'async')) {
                const nextKw = tokens[i + 1]?.value?.toLowerCase();
                if (nextKw === 'процедура' || nextKw === 'функция' || nextKw === 'procedure' || nextKw === 'function') {
                    pendingAsync = true;
                    i++;
                    continue;
                }
            }

            // Track Method definitions: Процедура / Функция / Procedure / Function
            if (token.type === BSLTokenType.KEYWORD &&
                (lower === 'процедура' || lower === 'функция' || lower === 'procedure' || lower === 'function')) {
                const isFunction = lower === 'функция' || lower === 'function';
                const startLine = token.line;
                const isAsync = pendingAsync;
                pendingAsync = false;
                i++;

                while (i < tokens.length && tokens[i].type !== BSLTokenType.IDENTIFIER) {
                    if (tokens[i].line > targetLine) break;
                    i++;
                }

                if (i < tokens.length && tokens[i].line <= targetLine) {
                    const methodName = tokens[i].value;
                    i++;

                    const parameters: BSLMethodParameter[] = [];
                    let closeParenLine = startLine;
                    if (i < tokens.length && tokens[i].value === '(') {
                        i++;
                        let isVal = false;
                        while (i < tokens.length && tokens[i].value !== ')') {
                            const pTok = tokens[i];
                            if (pTok.line > targetLine || (pTok.line === targetLine && pTok.column > targetCol)) {
                                break;
                            }
                            const pLower = pTok.value.toLowerCase();
                            if (pTok.type === BSLTokenType.KEYWORD && (pLower === 'знач' || pLower === 'val')) {
                                isVal = true;
                            } else if (pTok.type === BSLTokenType.IDENTIFIER && tokens[i - 1]?.value !== '=') {
                                parameters.push({ name: pTok.value, isVal });
                                methodVariables.add(pTok.value);
                                isVal = false;
                            }
                            i++;
                        }
                        if (i < tokens.length && tokens[i].value === ')') {
                            closeParenLine = tokens[i].line;
                            i++;
                        }
                    }

                    let isExport = false;
                    while (i < tokens.length && tokens[i].line === closeParenLine && (tokens[i].line < targetLine || tokens[i].column <= targetCol)) {
                        const kw = tokens[i].value.toLowerCase();
                        if (kw === 'экспорт' || kw === 'export') {
                            isExport = true;
                            i++;
                            break;
                        }
                        if (tokens[i].type !== BSLTokenType.COMMENT) {
                            break;
                        }
                        i++;
                    }

                    const executionDirective = pendingDirectives.find(d =>
                        /^&(?:НаКлиенте|НаСервере|НаКлиентеНаСервере|AtClient|AtServer)/i.test(d)
                    ) || pendingDirectives[0];

                    currentMethod = {
                        name: methodName,
                        isFunction,
                        parameters,
                        directive: executionDirective,
                        ...(pendingDirectives.length > 0 ? { directives: [...pendingDirectives] } : {}),
                        startLine,
                        isExport,
                        ...(isAsync ? { isAsync: true } : {}),
                    };
                    pendingDirectives = [];
                }
                continue;
            }

            // End of Method: КонецПроцедуры / КонецФункции / EndProcedure / EndFunction
            if (token.type === BSLTokenType.KEYWORD &&
                (lower === 'конецпроцедуры' || lower === 'конецфункции' || lower === 'endprocedure' || lower === 'endfunction')) {
                pendingDirectives = [];
                pendingAsync = false;
                if (currentMethod) {
                    currentMethod.endLine = token.line;
                    if (token.line < targetLine) {
                        currentMethod = undefined;
                        methodVariables.clear();
                        if (!wholeSnippetMode) {
                            methodReferencedMetadata.clear();
                        }
                    }
                }
                i++;
                continue;
            }

            // Local variables declaration: Перем А, Б, В; / Var A, B;
            if (token.type === BSLTokenType.KEYWORD && (lower === 'перем' || lower === 'var')) {
                const targetVars = currentMethod ? methodVariables : moduleVariables;
                i++;
                while (i < tokens.length && tokens[i].value !== ';') {
                    if (tokens[i].line > targetLine || (tokens[i].line === targetLine && tokens[i].column > targetCol)) {
                        break;
                    }
                    if (tokens[i].type === BSLTokenType.IDENTIFIER) {
                        targetVars.add(tokens[i].value);
                    }
                    i++;
                }
                continue;
            }

            // Local variable assignments: Имя = ... (skip property writes like Объект.Поле = ... and Если А = Б comparisons)
            if (token.type === BSLTokenType.IDENTIFIER &&
                tokens[i - 1]?.value !== '.' &&
                !/^(?:если|иначеесли|пока|и|или|не|if|elsif|while|and|or|not|where|где|по|on)$/i.test(tokens[i - 1]?.value || '') &&
                tokens[i + 1]?.value === '=' &&
                tokens[i + 1]?.type === BSLTokenType.OPERATOR) {
                (currentMethod ? methodVariables : moduleVariables).add(token.value);
            }

            // Track loop depth (ignore preprocessor #Область Цикл etc.)
            const prevPreproc = tokens[i - 1]?.type === BSLTokenType.PREPROCESSOR;
            if (!prevPreproc && token.type === BSLTokenType.KEYWORD && (lower === 'цикл' || lower === 'do')) {
                loopDepth++;
            }
            if (!prevPreproc && token.type === BSLTokenType.KEYWORD && (lower === 'конеццикла' || lower === 'enddo')) {
                loopDepth = Math.max(0, loopDepth - 1);
            }

            // Track try depth
            if (!prevPreproc && token.type === BSLTokenType.KEYWORD && (lower === 'попытка' || lower === 'try')) {
                tryDepth++;
            }
            if (!prevPreproc && token.type === BSLTokenType.KEYWORD && (lower === 'конецпопытки' || lower === 'endtry')) {
                tryDepth = Math.max(0, tryDepth - 1);
            }

            const targetRefs = currentMethod || wholeSnippetMode ? methodReferencedMetadata : moduleReferencedMetadata;

            // Extract 1C metadata references in BSL expressions
            if (token.type === BSLTokenType.IDENTIFIER && METADATA_MANAGER_NAMES.has(lower)) {
                if (tokens[i + 1]?.value === '.' && tokens[i + 2]?.type === BSLTokenType.IDENTIFIER) {
                    targetRefs.add(`${token.value}.${tokens[i + 2].value}`);
                }
            }

            // Extract metadata table references inside single- or multi-line ("...\n|...") embedded query strings
            if (token.type === BSLTokenType.STRING_LITERAL) {
                let combinedQuery = token.value.replace(/^["|]/, '');
                let j = i;
                while (tokens[j + 1]?.type === BSLTokenType.STRING_LITERAL && tokens[j + 1].value.startsWith('|')) {
                    j++;
                    combinedQuery += ' ' + tokens[j].value.slice(1);
                }
                QUERY_METADATA_REF_RE.lastIndex = 0;
                let match: RegExpExecArray | null;
                while ((match = QUERY_METADATA_REF_RE.exec(combinedQuery)) !== null) {
                    if (match[1]) targetRefs.add(match[1]);
                }
                i = j + 1;
                continue;
            }

            i++;
        }

        const localVariables = new Set([...moduleVariables, ...methodVariables]);
        const referencedMetadata = currentMethod
            ? new Set([...methodReferencedMetadata])
            : new Set([...moduleReferencedMetadata, ...methodReferencedMetadata]);

        return {
            currentMethod,
            compilationDirective: currentMethod?.directive,
            localVariables: Array.from(localVariables),
            insideLoop: loopDepth > 0,
            insideTry: tryDepth > 0,
            referencedMetadata: Array.from(referencedMetadata)
        };
    }
}
