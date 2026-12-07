import { BSLToken, BSLTokenType } from '../../../bslTokenizer';
import { StandardIssue } from '../../../types';

/** Narrow lexical checks. Receiver evidence is required; this does not infer arbitrary object types. */
export function lexicalChecks(all: BSLToken[]): StandardIssue[] {
    const tokens = all.filter(t => t.type !== BSLTokenType.COMMENT);
    const issues: StandardIssue[] = [], queries = new Map<string, boolean>();
    const low = (i: number) => tokens[i]?.value.toLowerCase();
    const add = (i: number, rule: string, severity: StandardIssue['severity'], message: string, suggestion: string) => issues.push({line:tokens[i].line,rule,severity,message,suggestion});
    const isQuery = (name: string) => queries.get(name) ?? /^(?:запрос|query)$/.test(name);
    const isProcStart = (v: string | undefined) => v === 'процедура' || v === 'функция' || v === 'procedure' || v === 'function';
    const isProcEnd = (v: string | undefined) => v === 'конецпроцедуры' || v === 'конецфункции' || v === 'endprocedure' || v === 'endfunction';

    // Pre-pass: collect local methods annotated explicitly with &НаСервере / &AtServer (with form context)
    const contextServerMethods = new Set<string>();
    let preDirectives: string[] = [];
    let preInProc = false;
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const v = tok.value.toLowerCase();
        if (!preInProc && tok.type === BSLTokenType.DIRECTIVE) {
            preDirectives.push(v);
            continue;
        }
        if (isProcStart(v)) {
            preInProc = true;
            const procName = low(i + 1);
            if (procName && preDirectives.some(d => d === '&насервере' || d === '&atserver')) {
                contextServerMethods.add(procName);
            }
            preDirectives = [];
            continue;
        }
        if (isProcEnd(v)) {
            preInProc = false;
            preDirectives = [];
        }
    }

    let loops = 0, posting = false, postingLine = 0, locked = false;
    let inProc = false, inClientProc = false;
    let scanDirectives: string[] = [];
    let pendingTxns: number[] = [];
    let pendingPrivModes: number[] = [];
    let tryStack: Array<'try' | 'except'> = [];

    const flushScope = () => {
        for (const txnIdx of pendingTxns) {
            add(
                txnIdx,
                'ITS-TXN-001',
                'warning',
                'Вызов НачатьТранзакцию() без защищённого блока Попытка ... Исключение ОтменитьТранзакцию().',
                'Оформите транзакцию по стандарту ИТС: Попытка ... ЗафиксироватьТранзакцию() Исключение ОтменитьТранзакцию(); ВызватьИсключение; КонецПопытки.'
            );
        }
        for (const privIdx of pendingPrivModes) {
            add(
                privIdx,
                'ITS-SEC-002',
                'warning',
                'Включён УстановитьПривилегированныйРежим(Истина) без гарантированного отключения (Ложь) в том же методе.',
                'Сбросьте режим через УстановитьПривилегированныйРежим(Ложь) в штатной ветке и в блоке Исключение.'
            );
        }
        pendingTxns = [];
        pendingPrivModes = [];
        tryStack = [];
    };

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i], value = low(i);
        if (!inProc && token.type === BSLTokenType.DIRECTIVE) {
            scanDirectives.push(value);
            continue;
        }
        if (token.type === BSLTokenType.STRING_LITERAL) continue;
        if (isProcStart(value)) {
            flushScope();
            inProc = true;
            inClientProc = scanDirectives.some(d => d === '&наклиенте' || d === '&atclient');
            scanDirectives = [];
            queries.clear(); loops = 0; posting = low(i + 1) === 'обработкапроведения'; postingLine = i; locked = false;
        }
        if (isProcEnd(value)) {
            if (posting && !locked) add(postingLine,'ITS-LOCK-001','warning',
                'В ОбработкаПроведения не найдена явная БлокировкаДанных; проверьте механизм блокировок вызываемого кода.',
                'Проверьте транзакцию и блокировки в вызываемом коде. Если они уже обеспечены, подавите это правило для обработчика.');
            flushScope();
            inProc = false;
            inClientProc = false;
            scanDirectives = [];
            posting = false; loops = 0; queries.clear();
        }
        if (posting && ['новый','new'].includes(value) && /^(?:блокировкаданных|datalock)$/.test(low(i + 1))) locked = true;
        if (['цикл','do'].includes(value)) loops++;
        if (['конеццикла','enddo'].includes(value)) loops = Math.max(0, loops - 1);
        if (value === 'попытка' || value === 'try') {
            tryStack.push('try');
        } else if (value === 'исключение' || value === 'except') {
            if (tryStack.length > 0) tryStack[tryStack.length - 1] = 'except';
            if (low(i + 1) === 'конецпопытки' || low(i + 1) === 'endtry') {
                add(
                    i,
                    'ITS-ERR-001',
                    'warning',
                    'Пустой блок Исключение подавляет ошибки без записи в журнал регистрации и повторного вызова исключения.',
                    'Зафиксируйте ошибку через ЗаписьЖурналаРегистрации(...) и/или пробросьте через ВызватьИсключение.'
                );
            }
        } else if (value === 'конецпопытки' || value === 'endtry') {
            if (tryStack.length > 0) tryStack.pop();
        }

        if (token.type === BSLTokenType.IDENTIFIER && low(i + 1) === '=' && low(i - 1) !== '.') {
            queries.set(value, /^(?:новый|new)$/.test(low(i + 2)) && /^(?:запрос|query)$/.test(low(i + 3)));
        }
        if (loops && /^(?:выполнить|выполнитьпакет|execute|executebatch)$/.test(value) && low(i - 1) === '.' && low(i + 1) === '(' && isQuery(low(i - 2))) {
            add(i,'ITS-PERF-001','error','Выполнение запроса внутри цикла (Запрос.Выполнить()).',
                'Перенесите чтение данных в запрос до цикла; проверьте возможность пакетной обработки.');
        }
        if (loops && /^(?:записать|write)$/.test(value) && low(i - 1) === '.' && low(i + 1) === '(') {
            add(i, 'ITS-PERF-003', 'warning',
                'Вызов .Записать() внутри цикла создаёт множественные транзакции и повышенную нагрузку на СУБД.',
                'Вынесите подготовку данных до цикла, группируйте изменения или используйте набор записей / транзакцию.');
        }
        if (inClientProc && loops > 0 && token.type === BSLTokenType.IDENTIFIER && low(i - 1) !== '.' && low(i + 1) === '(' && contextServerMethods.has(value)) {
            add(i, 'ITS-CS-001', 'warning',
                `Вызов контекстного серверного метода ${token.value}() (&НаСервере) внутри клиентского цикла передаёт данные формы на каждой итерации.`,
                'Вынесите серверный вызов за цикл (пакетом) или переведите метод на &НаСервереБезКонтекста.');
        }
        if (/^(?:начатьтранзакцию|begintransaction)$/.test(value) && low(i - 1) !== '.' && low(i + 1) === '(') {
            pendingTxns.push(i);
        }
        if (/^(?:отменитьтранзакцию|rollbacktransaction)$/.test(value) && low(i - 1) !== '.' && low(i + 1) === '(' && tryStack.includes('except')) {
            pendingTxns = [];
        }
        if (/^(?:выполнить|вычислить|execute|eval)$/.test(value) && low(i - 1) !== '.' && !isProcStart(low(i - 1)) && low(i + 1) === '(') {
            add(i, 'ITS-SEC-002', 'warning',
                `Динамическое выполнение кода (${token.value}()) создаёт риск инъекции и затрудняет статический анализ.`,
                'Замените на явный вызов известных методов, Структуру/Соответствие или безопасный парсер.');
        }
        if (/^(?:установитьпривилегированныйрежим|setprivilegedmode)$/.test(value) && low(i - 1) !== '.' && low(i + 1) === '(') {
            if (/^(?:истина|true)$/.test(low(i + 2))) {
                pendingPrivModes.push(i);
            } else if (/^(?:ложь|false)$/.test(low(i + 2))) {
                pendingPrivModes = [];
            }
        }
        if (/^(?:текст|text)$/.test(value) && low(i - 1) === '.' && low(i + 1) === '=' && isQuery(low(i - 2))) {
            let plus = false, dynamic = false;
            for (let j = i + 2; j < tokens.length && low(j) !== ';'; j++) {
                if (low(j) === '+') plus = true;
                if (tokens[j].type === BSLTokenType.IDENTIFIER && !(isQuery(low(j)) && low(j + 1) === '.') && !/^(?:текст|text)$/.test(low(j))) dynamic = true;
            }
            if (plus && dynamic) add(i,'ITS-SEC-001','warning',
                'Динамическая склейка текста запроса со строковыми переменными (риск 1С-инъекции).',
                'Передавайте значения через параметры запроса. Динамические имена полей и условия проверяйте по разрешённому списку.');
        }
        if (/^(?:предупреждение|вопрос|ввестистроку|ввестичисло|warning|doquerybox)$/.test(value) && low(i - 1) !== '.' && !isProcStart(low(i - 1)) && low(i + 1) === '(') {
            add(i,'ITS-UI-003','warning',`Использование модального окна (${token.value}). Запрещено в веб-клиенте и мобильном клиенте.`,
                'Используйте асинхронный API целевой версии платформы: ПоказатьПредупреждение(), ПоказатьВопрос() или поддерживаемый async/await.');
        }
    }
    flushScope();
    return issues;
}
