"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/mcp/server.ts
var server_exports = {};
__export(server_exports, {
  McpServer1C: () => McpServer1C
});
module.exports = __toCommonJS(server_exports);

// src/bslTokenizer.ts
var TOKEN_CACHE_MAX = 8;
var tokenCache = /* @__PURE__ */ new Map();
var BSLTokenizer = class {
  static KEYWORDS = /* @__PURE__ */ new Set([
    "процедура",
    "функция",
    "конецпроцедуры",
    "конецфункции",
    "если",
    "тогда",
    "иначеесли",
    "иначе",
    "конецесли",
    "для",
    "каждого",
    "из",
    "по",
    "цикл",
    "конеццикла",
    "пока",
    "попытка",
    "исключение",
    "конецпопытки",
    "возврат",
    "продолжить",
    "прервать",
    "перем",
    "экспорт",
    "новый",
    "выполнить",
    "и",
    "или",
    "не",
    "истина",
    "ложь",
    "неопределено",
    "знач",
    "асинх",
    "ждать",
    "перейти",
    "вызватьисключение",
    "добавитьобработчик",
    "удалитьобработчик",
    "procedure",
    "function",
    "endprocedure",
    "endfunction",
    "if",
    "then",
    "elsif",
    "else",
    "endif",
    "for",
    "each",
    "in",
    "to",
    "do",
    "enddo",
    "while",
    "try",
    "except",
    "endtry",
    "return",
    "continue",
    "break",
    "var",
    "export",
    "new",
    "execute",
    "and",
    "or",
    "not",
    "true",
    "false",
    "undefined",
    "val",
    "async",
    "await",
    "goto",
    "raise",
    "addhandler",
    "removehandler"
  ]);
  static tokenizeCached(uri, version, source) {
    const cached = tokenCache.get(uri);
    if (cached && cached.version === version && cached.length === source.length) {
      return cached.tokens;
    }
    const tokens = this.tokenize(source);
    tokenCache.delete(uri);
    tokenCache.set(uri, { version, length: source.length, tokens });
    if (tokenCache.size > TOKEN_CACHE_MAX) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey !== void 0) tokenCache.delete(oldestKey);
    }
    return tokens;
  }
  static clearCache(uri) {
    if (uri !== void 0) {
      tokenCache.delete(uri);
    } else {
      tokenCache.clear();
    }
  }
  /**
   * Tokenizes full BSL code into a sequential stream of tokens.
   */
  static tokenize(source) {
    const tokens = [];
    let i = 0;
    let line = 1;
    let lineStart = 0;
    while (i < source.length) {
      const ch = source[i];
      const col = i - lineStart + 1;
      if (ch === "\n") {
        line++;
        i++;
        lineStart = i;
        continue;
      }
      if (ch === "\r") {
        if (source[i + 1] === "\n") {
          i++;
        }
        line++;
        i++;
        lineStart = i;
        continue;
      }
      if (ch === " " || ch === "	" || ch === " ") {
        i++;
        continue;
      }
      if (ch === "/" && source[i + 1] === "/") {
        const start = i;
        while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
          i++;
        }
        tokens.push({
          type: "COMMENT" /* COMMENT */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (ch === "&") {
        const start = i;
        i++;
        while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
          i++;
        }
        tokens.push({
          type: "DIRECTIVE" /* DIRECTIVE */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (ch === "#") {
        const start = i;
        i++;
        while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
          i++;
        }
        tokens.push({
          type: "PREPROCESSOR" /* PREPROCESSOR */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (ch === '"' || ch === "|") {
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
          } else if (source[i] === "\n" || source[i] === "\r") {
            break;
          } else {
            i++;
          }
        }
        tokens.push({
          type: "STRING_LITERAL" /* STRING_LITERAL */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (ch === "'") {
        const start = i;
        i++;
        while (i < source.length && source[i] !== "'" && source[i] !== "\n" && source[i] !== "\r") {
          i++;
        }
        if (source[i] === "'") i++;
        tokens.push({
          type: "DATE_LITERAL" /* DATE_LITERAL */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (/[0-9]/.test(ch)) {
        const start = i;
        while (i < source.length && /[0-9.]/.test(source[i])) {
          i++;
        }
        tokens.push({
          type: "NUMBER_LITERAL" /* NUMBER_LITERAL */,
          value: source.substring(start, i),
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (/[а-яА-ЯёЁa-zA-Z_]/.test(ch)) {
        const start = i;
        while (i < source.length && /[а-яА-ЯёЁa-zA-Z0-9_]/.test(source[i])) {
          i++;
        }
        const val = source.substring(start, i);
        const isKw = this.KEYWORDS.has(val.toLowerCase());
        tokens.push({
          type: isKw ? "KEYWORD" /* KEYWORD */ : "IDENTIFIER" /* IDENTIFIER */,
          value: val,
          line,
          column: col,
          offset: start
        });
        continue;
      }
      if (ch === "<" && source[i + 1] === ">") {
        tokens.push({ type: "OPERATOR" /* OPERATOR */, value: "<>", line, column: col, offset: i });
        i += 2;
        continue;
      }
      if ((ch === "<" || ch === ">") && source[i + 1] === "=") {
        tokens.push({ type: "OPERATOR" /* OPERATOR */, value: ch + "=", line, column: col, offset: i });
        i += 2;
        continue;
      }
      if ("=+-*/%<>".includes(ch)) {
        tokens.push({ type: "OPERATOR" /* OPERATOR */, value: ch, line, column: col, offset: i });
        i++;
        continue;
      }
      if (";,().[]".includes(ch)) {
        tokens.push({ type: "PUNCTUATION" /* PUNCTUATION */, value: ch, line, column: col, offset: i });
        i++;
        continue;
      }
      tokens.push({ type: "UNKNOWN" /* UNKNOWN */, value: ch, line, column: col, offset: i });
      i++;
    }
    return tokens;
  }
};

// src/shared/bsl/text.ts
var reserved = new Set("процедура функция конецпроцедуры конецфункции если тогда иначеесли иначе конецесли для каждого из по цикл конеццикла пока попытка исключение конецпопытки возврат продолжить прервать перем экспорт новый выполнить и или не истина ложь неопределено знач procedure function endprocedure endfunction if then elsif else endif for each in to do enddo while try except endtry return continue break var export new execute and or not true false undefined val".split(" "));
function identifier(value, label = "Имя") {
  const name = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-zА-Яа-яЁё_][A-Za-zА-Яа-яЁё_0-9]*$/.test(name)) {
    throw new Error(`${label}: укажите идентификатор 1С без пробелов и спецсимволов.`);
  }
  if (reserved.has(name.toLowerCase())) throw new Error(`${label}: ключевое слово BSL нельзя использовать как имя.`);
  return name;
}
function bslString(value) {
  return `"${value.replace(/"/g, '""').replace(/\r\n?/g, "\n").replace(/\n/g, "\n|")}"`;
}
function maskedText(source, ranges) {
  const parts = [];
  let cursor = 0;
  for (const range of ranges) {
    parts.push(source.slice(cursor, range.offset), range.value.replace(/[^\r\n]/g, " "));
    cursor = range.offset + range.value.length;
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}
function withoutComments(text2) {
  let result = "";
  let quoted = false;
  let inMultilineContinuation = false;
  for (let i = 0; i < text2.length; i++) {
    const ch = text2[i];
    if (inMultilineContinuation) {
      if (ch === " " || ch === "	" || ch === "\r" || ch === "\n") {
        result += ch;
        continue;
      }
      if (ch === "|") {
        inMultilineContinuation = false;
        result += ch;
        continue;
      }
      if (ch === "/" && text2[i + 1] === "/") {
        while (i < text2.length && text2[i] !== "\n") {
          result += text2[i] === "\r" ? "\r" : " ";
          i++;
        }
        if (i < text2.length) result += "\n";
        continue;
      }
      quoted = false;
      inMultilineContinuation = false;
    }
    if (ch === '"') {
      result += ch;
      if (quoted && text2[i + 1] === '"') {
        result += text2[++i];
        continue;
      }
      quoted = !quoted;
    } else if (quoted && ch === "\n") {
      inMultilineContinuation = true;
      result += ch;
    } else if (!quoted && ch === "/" && text2[i + 1] === "/") {
      while (i < text2.length && text2[i] !== "\n") {
        result += text2[i] === "\r" ? "\r" : " ";
        i++;
      }
      if (i < text2.length) result += "\n";
    } else {
      result += ch;
    }
  }
  return result;
}

// src/shared/bsl/parameters.ts
function splitParameters(source) {
  const cleanSource = withoutComments(String(source || ""));
  const result = [];
  let start = 0, quoted = false;
  for (let i = 0; i < cleanSource.length; i++) {
    if (cleanSource[i] === '"') {
      if (quoted && cleanSource[i + 1] === '"') {
        i++;
        continue;
      }
      quoted = !quoted;
    }
    if (cleanSource[i] === "," && !quoted) {
      const item = cleanSource.slice(start, i).replace(/\s+/g, " ").trim();
      if (item) result.push(item);
      start = i + 1;
    }
  }
  if (cleanSource.trim()) {
    const tail = cleanSource.slice(start).replace(/\s+/g, " ").trim();
    if (tail) result.push(tail);
  }
  return result;
}
function methodParameter(source) {
  const value = source.trim();
  if (/[\r\n]/.test(value)) throw new Error("Параметр должен занимать одну строку.");
  const match = value.match(/^(?:(Знач|Val)\s+)?([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)(?:\s*=\s*(.+))?$/i);
  if (!match) throw new Error("Параметр: укажите имя и необязательное константное значение по умолчанию.");
  const name = identifier(match[2], "Параметр"), fallback = match[3];
  if (fallback !== void 0 && !/^(?:Неопределено|Undefined|Истина|Ложь|True|False|[-+]?\d+(?:\.\d+)?|"(?:""|[^"])*"|'\d{8}(?:\d{6})?')$/i.test(fallback)) throw new Error("Значение параметра по умолчанию должно быть константой BSL.");
  return { name, declaration: `${match[1] ? "Знач " : ""}${name}${fallback === void 0 ? "" : " = " + fallback}` };
}

// src/bspHelper.ts
var BSPHelper = class {
  static STANDARD_MODULES = [
    // --- ОбщегоНазначения ---
    {
      module: "ОбщегоНазначения",
      method: "ЗначениеРеквизитаОбъекта",
      signature: "ЗначениеРеквизитаОбъекта(Ссылка, ИмяРеквизита, ПроверитьСуществованиеРеквизита = Ложь)",
      context: "Сервер",
      description: "Получает значение реквизита ссылки быстрым точечным запросом без создания и блокировки тяжелого объекта в памяти.",
      example: 'СтавкаНДС = ОбщегоНазначения.ЗначениеРеквизитаОбъекта(НоменклатураСсылка, "СтавкаНДС");'
    },
    {
      module: "ОбщегоНазначения",
      method: "ЗначенияРеквизитовОбъектов",
      signature: "ЗначенияРеквизитовОбъектов(Ссылки, ИменаРеквизитов)",
      context: "Сервер",
      description: "Пакетно считывает значения нескольких реквизитов для массива ссылок одним запросом с кэшированием.",
      example: 'Данные = ОбщегоНазначения.ЗначенияРеквизитовОбъектов(МассивСсылок, "Артикул, ЕдиницаИзмерения");'
    },
    {
      module: "ОбщегоНазначения",
      method: "ТаблицаЗначенийВМассив",
      signature: "ТаблицаЗначенийВМассив(Таблица, СписокКолонок = Неопределено)",
      context: "Сервер",
      description: "Преобразует серверную ТаблицуЗначений в сериализуемый массив структур для безопасной передачи на клиент.",
      example: 'МассивДанных = ОбщегоНазначения.ТаблицаЗначенийВМассив(ТЗ, "Номенклатура, Количество");'
    },
    {
      module: "ОбщегоНазначения",
      method: "СкопироватьСтруктуру",
      signature: "СкопироватьСтруктуру(СтруктураИсточник)",
      context: "Сервер",
      description: "Создает независимую копию структуры в памяти.",
      example: "НоваяСтруктура = ОбщегоНазначения.СкопироватьСтруктуру(ИсходнаяСтруктура);"
    },
    {
      module: "ОбщегоНазначения",
      method: "ЕстьРеквизитИлиСвойство",
      signature: "ЕстьРеквизитИлиСвойство(Объект, ИмяРеквизита)",
      context: "Сервер",
      description: "Проверяет существование реквизита у объекта метаданных или ключа в структуре без вызова исключения.",
      example: 'Если ОбщегоНазначения.ЕстьРеквизитИлиСвойство(ДокументОбъект, "Договор") Тогда'
    },
    {
      module: "ОбщегоНазначения",
      method: "ВыгрузитьКолонку",
      signature: "ВыгрузитьКолонку(ТаблицаИлиМассив, ИмяКолонки, ТолькоУникальные = Истина)",
      context: "Сервер",
      description: "Выгружает значения указанной колонки таблицы или массива структур в одномерный массив.",
      example: 'МассивНоменклатуры = ОбщегоНазначения.ВыгрузитьКолонку(ТоварыТЗ, "Номенклатура", Истина);'
    },
    {
      module: "ОбработкаОшибок",
      method: "ПодробноеПредставлениеОшибки",
      signature: "ПодробноеПредставлениеОшибки(ИнформацияОбОшибке)",
      context: "Клиент, Сервер",
      description: "Формирует подробное представление исключения с контекстом для записи в Журнал Регистрации.",
      example: "ТекстОшибки = ОбработкаОшибок.ПодробноеПредставлениеОшибки(ИнформацияОбОшибке());"
    },
    {
      module: "ОбщегоНазначения",
      method: "МенеджерОбъектаПоПолномуИмени",
      signature: "МенеджерОбъектаПоПолномуИмени(ПолноеИмя)",
      context: "Сервер",
      description: "Динамически возвращает менеджер объекта метаданных по его полному имени.",
      example: "Менеджер = ОбщегоНазначения.МенеджерОбъектаПоПолномуИмени(Ссылка.Метаданные().ПолноеИмя());"
    },
    // --- ОбщегоНазначенияКлиентСервер ---
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "Свойство",
      signature: "Свойство(Структура, Ключ, ЗначениеПоУмолчанию = Неопределено)",
      context: "Клиент, Сервер",
      description: "Безопасно извлекает значение из Структуры или Соответствия без падения с исключением, если ключ отсутствует.",
      example: 'Склад = ОбщегоНазначенияКлиентСервер.Свойство(ПараметрыОперации, "Склад", Справочники.Склады.ПустаяСсылка());'
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "ЗначениеВМассив",
      signature: "ЗначениеВМассив(Значение)",
      context: "Клиент, Сервер",
      description: "Оборачивает единичное значение в массив (или оставляет массивом, если уже массив).",
      example: "Список = ОбщегоНазначенияКлиентСервер.ЗначениеВМассив(ПараметрФильтра);"
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "МассивСодержитЗначение",
      signature: "МассивСодержитЗначение(Массив, ИскомоеЗначение)",
      context: "Клиент, Сервер",
      description: "Проверяет наличие элемента в массиве без необходимости ручного цикла.",
      example: "Если ОбщегоНазначенияКлиентСервер.МассивСодержитЗначение(РазрешенныеСклады, ТекущийСклад) Тогда"
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "ДополнитьМассив",
      signature: "ДополнитьМассив(МассивПриемник, МассивИсточник, ТолькоУникальные = Ложь)",
      context: "Клиент, Сервер",
      description: "Добавляет все элементы одного массива в другой массив с опциональной дедупликацией.",
      example: "ОбщегоНазначенияКлиентСервер.ДополнитьМассив(ОбщийСписок, НовыйСписок, Истина);"
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "СравнитьВерсии",
      signature: "СравнитьВерсии(Версия1, Версия2)",
      context: "Клиент, Сервер",
      description: "Сравнивает строки номеров версий конфигурации (возвращает 1, 0 или -1).",
      example: 'Результат = ОбщегоНазначенияКлиентСервер.СравнитьВерсии("8.3.25.1200", "8.3.24.1500");'
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "СообщитьПользователю",
      signature: 'СообщитьПользователю(ТекстСообщения, КлючДанных = Неопределено, Поле = "", ПутьКДанным = "")',
      context: "Клиент, Сервер",
      description: "Выводит сообщение пользователю с привязкой к конкретному полю формы или реквизиту объекта.",
      example: 'ОбщегоНазначенияКлиентСервер.СообщитьПользователю("Не заполнено поле", Объект.Ссылка, "Склад");'
    },
    {
      module: "ОбщегоНазначенияКлиентСервер",
      method: "ЗаполнитьСтруктуруПоСтрокеТаблицы",
      signature: "ЗаполнитьСтруктуруПоСтрокеТаблицы(СтруктураПриемник, СтрокаТаблицы)",
      context: "Клиент, Сервер",
      description: "Копирует совпавшие колонки из строки таблицы в структуру параметров.",
      example: "ОбщегоНазначенияКлиентСервер.ЗаполнитьСтруктуруПоСтрокеТаблицы(Параметры, ТекущаяСтрока);"
    },
    // --- СтроковыеФункцииКлиентСервер ---
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "РазложитьСтрокуВМассивПодстрок",
      signature: 'РазложитьСтрокуВМассивПодстрок(Знач Строка, Знач Разделитель = ",", Знач СокращатьНепечатаемыеСимволы = Истина)',
      context: "Клиент, Сервер",
      description: "Разбивает строку на массив элементов по разделителю с автоматической очисткой пробелов.",
      example: 'МассивКодов = СтроковыеФункцииКлиентСервер.РазложитьСтрокуВМассивПодстрок(СтрокаИНН, ";");'
    },
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "ВставитьПараметрыВСтроку",
      signature: "ВставитьПараметрыВСтроку(Знач Шаблон, Знач Параметр1, Знач Параметр2 = Неопределено...)",
      context: "Клиент, Сервер",
      description: "Форматирует строку шаблона с подстановкой параметров (%1, %2), аналог string.format / sprintf.",
      example: `ТекстОшибки = СтроковыеФункцииКлиентСервер.ВставитьПараметрыВСтроку(НСтр("ru = 'Документ %1 от %2 не проведен'"), Номер, Дата);`
    },
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "СтрокаЗаполнена",
      signature: "СтрокаЗаполнена(Строка)",
      context: "Клиент, Сервер",
      description: "Проверяет, содержит ли строка значащие символы (не пустая и не пробельная).",
      example: "Если СтроковыеФункцииКлиентСервер.СтрокаЗаполнена(Комментарий) Тогда"
    },
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "СоединитьСтроки",
      signature: 'СоединитьСтроки(МассивСтрок, Разделитель = ", ")',
      context: "Клиент, Сервер",
      description: "Объединяет массив строк в одну строку с разделителем (аналог Array.join).",
      example: 'Результат = СтроковыеФункцииКлиентСервер.СоединитьСтроки(МассивАртикулов, "; ");'
    },
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "ТолькоЦифрыВСтроке",
      signature: "ТолькоЦифрыВСтроке(Знач Строка)",
      context: "Клиент, Сервер",
      description: "Оставляет в строке только цифровые символы (очищает от пробелов, скобок, дефисов в телефонах и ИНН).",
      example: "ЧистыйТелефон = СтроковыеФункцииКлиентСервер.ТолькоЦифрыВСтроке(СтрокаТелефона);"
    },
    {
      module: "СтроковыеФункцииКлиентСервер",
      method: "СтрокаВФорматеUUID",
      signature: "СтрокаВФорматеUUID(Знач Строка)",
      context: "Клиент, Сервер",
      description: "Проверяет соответствие строки стандарту GUID (8-4-4-4-12).",
      example: "ЭтоГуид = СтроковыеФункцииКлиентСервер.СтрокаВФорматеUUID(Идентификатор);"
    },
    // --- ДлительныеОперации ---
    {
      module: "ДлительныеОперации",
      method: "ВыполнитьВФоне",
      signature: "ВыполнитьВФоне(ИдентификаторФормы, ИмяПроцедуры, ПараметрыПроцедуры, ПараметрыВыполнения = Неопределено)",
      context: "Сервер",
      description: "Запускает длительный серверный процесс в отдельном фоновом задании без зависания интерфейса пользователя.",
      example: 'Операция = ДлительныеОперации.ВыполнитьВФоне(УникальныйИдентификатор, "МойМодуль.ТяжелыйРасчет", Параметры);'
    },
    {
      module: "ДлительныеОперации",
      method: "ОперацияВыполнена",
      signature: "ОперацияВыполнена(ИдентификаторЗадания)",
      context: "Сервер",
      description: "Опрашивает статус выполнения активного фонового задания.",
      example: "Если ДлительныеОперации.ОперацияВыполнена(ЗаданиеИД) Тогда"
    },
    {
      module: "ДлительныеОперации",
      method: "ОтменитьВыполнение",
      signature: "ОтменитьВыполнение(ИдентификаторЗадания)",
      context: "Сервер",
      description: "Корректно останавливает и прерывает зависшее фоновое задание.",
      example: "ДлительныеОперации.ОтменитьВыполнение(Операция.ИдентификаторЗадания);"
    },
    {
      module: "ДлительныеОперацииКлиент",
      method: "ОжидатьЗавершение",
      signature: "ОжидатьЗавершение(Операция, ОповещениеОЗавершении, ПараметрыОжидания = Неопределено)",
      context: "Клиент",
      description: "Отображает стандартный диалог ожидания БСП и вызывает оповещение при завершении фонового задания.",
      example: 'ДлительныеОперацииКлиент.ОжидатьЗавершение(Операция, Новый ОписаниеОповещения("ПослеЗавершенияРасчета", ЭтотОбъект));'
    },
    {
      module: "ДлительныеОперацииКлиент",
      method: "ПараметрыОжидания",
      signature: "ПараметрыОжидания(ФормаВладелец)",
      context: "Клиент",
      description: "Формирует структуру параметров длительной операции для формы ожидания и оповещения БСП.",
      example: "ПараметрыОжидания = ДлительныеОперацииКлиент.ПараметрыОжидания(ЭтотОбъект);"
    },
    // --- Пользователи ---
    {
      module: "Пользователи",
      method: "АвторизованныйПользователь",
      signature: "АвторизованныйПользователь()",
      context: "Сервер",
      description: "Возвращает ссылку на текущего авторизованного пользователя из справочника Пользователи (не системный строковый логин).",
      example: "ТекущийСотрудник = Пользователи.АвторизованныйПользователь();"
    },
    {
      module: "Пользователи",
      method: "ТекущийПользователь",
      signature: "ТекущийПользователь()",
      context: "Сервер",
      description: "Возвращает ссылку на текущего пользователя или пустую ссылку для регламентных заданий.",
      example: "ПользовательСсылка = Пользователи.ТекущийПользователь();"
    },
    {
      module: "Пользователи",
      method: "ЭтоПолноправныйПользователь",
      signature: "ЭтоПолноправныйПользователь(Пользователь = Неопределено)",
      context: "Сервер",
      description: "Проверяет наличие у пользователя полных административных прав в системе.",
      example: "Если Пользователи.ЭтоПолноправныйПользователь() Тогда"
    },
    // --- УправлениеДоступом ---
    {
      module: "УправлениеДоступом",
      method: "ОбъектОграничиваетсяПоПравамДоступа",
      signature: "ОбъектОграничиваетсяПоПравамДоступа(МетаданныеОбъекта)",
      context: "Сервер",
      description: "Проверяет, участвует ли объект метаданных в ограничениях доступа RLS БСП.",
      example: "Ограничен = УправлениеДоступом.ОбъектОграничиваетсяПоПравамДоступа(ДокументСсылка.Метаданные());"
    },
    {
      module: "УправлениеДоступом",
      method: "ДоступностьОбъекта",
      signature: "ДоступностьОбъекта(Ссылка, Пользователь = Неопределено)",
      context: "Сервер",
      description: "Возвращает Истина, если объект доступен пользователю с учетом всех групп доступа.",
      example: "Доступен = УправлениеДоступом.ДоступностьОбъекта(СкладСсылка);"
    },
    {
      module: "УправлениеДоступом",
      method: "ЗначенияДоступаОбъекта",
      signature: "ЗначенияДоступаОбъекта(Ссылка)",
      context: "Сервер",
      description: "Возвращает набор значений доступа объекта для расчёта ограничений RLS.",
      example: "ЗначенияДоступа = УправлениеДоступом.ЗначенияДоступаОбъекта(ДокументСсылка);"
    },
    // --- ПрефиксацияОбъектов ---
    {
      module: "ПрефиксацияОбъектовКлиентСервер",
      method: "НомерНаПечать",
      signature: "НомерНаПечать(Знач Номер, УдалитьПрефикс = Истина, УдалитьЛидирующиеНули = Истина)",
      context: "Клиент, Сервер",
      description: "Преобразует системный 1С-номер документа (e.g. УТ00-000451) в красивый печатный вид (№ 451).",
      example: "ПечатныйНомер = ПрефиксацияОбъектовКлиентСервер.НомерНаПечать(Документ.Номер);"
    },
    {
      module: "ПрефиксацияОбъектовКлиентСервер",
      method: "УдалитьПрефиксыИзНомера",
      signature: "УдалитьПрефиксыИзНомера(Знач Номер)",
      context: "Клиент, Сервер",
      description: "Очищает префиксы узлов РИБ и организации из номера объекта.",
      example: "ЧистыйНомер = ПрефиксацияОбъектовКлиентСервер.УдалитьПрефиксыИзНомера(Номер);"
    },
    // --- РаботаСФайлами ---
    {
      module: "РаботаСФайлами",
      method: "ДобавитьФайл",
      signature: "ДобавитьФайл(ПараметрыДобавленияФайла, АдресВоВременномХранилище)",
      context: "Сервер",
      description: "Создаёт и сохраняет файл из временного хранилища с привязкой к владельцу в подсистеме файлов БСП.",
      example: "СсылкаНаФайл = РаботаСФайлами.ДобавитьФайл(ПараметрыФайла, АдресХранилища);"
    },
    {
      module: "РаботаСФайлами",
      method: "ДвоичныеДанныеФайла",
      signature: "ДвоичныеДанныеФайла(СсылкаНаФайл)",
      context: "Сервер",
      description: "Считывает двоичные данные прикрепленного файла из тома на диске или базы данных.",
      example: "Данные = РаботаСФайлами.ДвоичныеДанныеФайла(ФайлСсылка);"
    },
    // --- ДатыКлиентСервер ---
    {
      module: "ДатыКлиентСервер",
      method: "НачалоКвартала",
      signature: "НачалоКвартала(Дата)",
      context: "Клиент, Сервер",
      description: "Возвращает начало квартала для переданной даты.",
      example: "ДатаНачала = ДатыКлиентСервер.НачалоКвартала(ТекущаяДатаСеанса());"
    },
    {
      module: "ДатыКлиентСервер",
      method: "ИнтервалВСекундах",
      signature: "ИнтервалВСекундах(ДатаНачала, ДатаОкончания)",
      context: "Клиент, Сервер",
      description: "Вычисляет точную разницу в секундах между двумя датами.",
      example: "Секунды = ДатыКлиентСервер.ИнтервалВСекундах(ВремяСтарта, ВремяФиниша);"
    },
    // --- РегламентныеЗаданияСервер ---
    {
      module: "РегламентныеЗаданияСервер",
      method: "НайтиЗаданиеПоИмени",
      signature: "НайтиЗаданиеПоИмени(ИмяМетаданных)",
      context: "Сервер",
      description: "Находит экземпляр регламентного задания по системному имени объекта метаданных.",
      example: 'Задание = РегламентныеЗаданияСервер.НайтиЗаданиеПоИмени("СинхронизацияДанных");'
    },
    {
      module: "РегламентныеЗаданияСервер",
      method: "ЗапуститьРегламентноеЗадание",
      signature: "ЗапуститьРегламентноеЗадание(Задание)",
      context: "Сервер",
      description: "Программно инициирует немедленное внеочередное выполнение регламентного задания.",
      example: "РегламентныеЗаданияСервер.ЗапуститьРегламентноеЗадание(Задание);"
    }
  ];
  /**
   * Detects manual reinvented wheels in BSL code and suggests standard BSP replacements.
   */
  static analyzeForBSPOptimization(code, tokens = BSLTokenizer.tokenize(code)) {
    const suggestions = [];
    const executable = maskedText(code, tokens.filter((t) => ["COMMENT" /* COMMENT */, "STRING_LITERAL" /* STRING_LITERAL */].includes(t.type)));
    const original = code.split("\n");
    const lines = executable.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const access = line.match(/\.ПолучитьОбъект\s*\(\s*\)\.[\w\u0400-\u04FF]+(?:\.[\w\u0400-\u04FF]+)*/i);
      if (access && !/^\s*(?:=|\(|\[)/.test(line.slice(access.index + access[0].length))) {
        suggestions.push({
          originalCodeSnippet: original[i].trim(),
          line: i + 1,
          recommendedCall: 'ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Ссылка, "ИмяРеквизита")',
          explanation: "Получение объекта через ПолучитьОбъект() считывает всю сущность в память. Проверьте доступность и сигнатуру альтернативы в вашей версии БСП. Используйте легковесный метод БСП.",
          moduleName: "ОбщегоНазначения"
        });
      }
    }
    return suggestions;
  }
  static toCallSignature(methodName, signature) {
    const openIdx = signature.indexOf("(");
    const closeIdx = signature.lastIndexOf(")");
    if (openIdx === -1 || closeIdx <= openIdx) {
      return `${methodName}()`;
    }
    const rawInner = signature.slice(openIdx + 1, closeIdx).trim();
    if (!rawInner) return `${methodName}()`;
    const callArgs = splitParameters(rawInner).map((part) => part.replace(/^\s*(?:Знач|Val)\s+/i, "").replace(/\s*=[\s\S]*$/, "").trim()).filter(Boolean);
    return `${methodName}(${callArgs.join(", ")})`;
  }
  /** Extract exported methods from scanned project CommonModules with runtime context flags. */
  static extractProjectMethods(metadata) {
    if (!metadata?.objects?.length) return [];
    const extracted = [];
    for (const obj of metadata.objects) {
      if (obj.kind !== "ОбщийМодуль" || !obj.exportedMethods?.length) continue;
      const flags = obj.moduleFlags;
      let context = "Сервер";
      if (flags && (flags.client !== void 0 || flags.server !== void 0)) {
        const hasClient = Boolean(flags.client);
        const hasServer = Boolean(flags.server);
        if (hasClient && hasServer) context = "Клиент, Сервер";
        else if (hasClient) context = "Клиент";
        else if (hasServer) context = "Сервер";
        else if (/КлиентСервер|ClientServer/i.test(obj.name)) context = "Клиент, Сервер";
        else if (/Клиент|Client/i.test(obj.name) && !/ВызовСервера|ServerCall/i.test(obj.name)) context = "Клиент";
      } else if (/КлиентСервер|ClientServer/i.test(obj.name)) {
        context = "Клиент, Сервер";
      } else if (/Клиент|Client/i.test(obj.name) && !/ВызовСервера|ServerCall/i.test(obj.name)) {
        context = "Клиент";
      }
      const flagTags = [];
      if (flags?.global) flagTags.push("Глобальный");
      if (flags?.serverCall) flagTags.push("ВызовСервера");
      if (flags?.privileged) flagTags.push("Привилегированный");
      const note = flagTags.length > 0 ? ` (${flagTags.join(", ")})` : "";
      const isGlobal = Boolean(flags?.global);
      for (const rawSig of obj.exportedMethods) {
        const sig = rawSig.trim();
        if (!sig) continue;
        const parenIdx = sig.indexOf("(");
        const methodName = (parenIdx === -1 ? sig : sig.slice(0, parenIdx)).trim();
        if (!methodName) continue;
        const normalizedSig = parenIdx === -1 ? `${methodName}()` : sig;
        const callSig = this.toCallSignature(methodName, normalizedSig);
        extracted.push({
          module: obj.name,
          method: methodName,
          signature: normalizedSig,
          context,
          description: `Экспортный метод общего модуля проекта ${obj.name}${note}.`,
          example: isGlobal ? `${callSig};` : `${obj.name}.${callSig};`,
          source: "project",
          verifiedInProject: true
        });
      }
    }
    return extracted;
  }
  /** Hybrid search across live project CommonModules and the built-in BSP 3.1 reference catalog. */
  static searchMethods(query, metadata) {
    const splitCamel = (v) => v.replace(/([а-яёa-z])([А-ЯЁA-Z])/g, "$1 $2").replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, "$1 $2");
    const projectMethods = this.extractProjectMethods(metadata);
    const projectModulesCount = new Set(projectMethods.map((m) => m.module.toLowerCase())).size;
    const projectByKey = new Map(projectMethods.map((m) => [`${m.module.toLowerCase()}.${m.method.toLowerCase()}`, m]));
    const staticHybrid = this.STANDARD_MODULES.map((m) => {
      const match = projectByKey.get(`${m.module.toLowerCase()}.${m.method.toLowerCase()}`);
      if (!match) {
        return { ...m, source: "bsp_catalog" };
      }
      return {
        ...m,
        signature: match.signature,
        context: match.context,
        example: match.example,
        source: "bsp_catalog",
        verifiedInProject: true
      };
    });
    const staticKeySet = new Set(staticHybrid.map((m) => `${m.module.toLowerCase()}.${m.method.toLowerCase()}`));
    const projectOnly = projectMethods.filter((m) => !staticKeySet.has(`${m.module.toLowerCase()}.${m.method.toLowerCase()}`));
    const merged = [...projectOnly, ...staticHybrid];
    const tokens = (query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const results = tokens.length === 0 ? merged : merged.filter((m) => {
      const rawHaystack = `${m.module} ${m.method} ${m.signature} ${m.description}`;
      const haystack = `${rawHaystack} ${splitCamel(rawHaystack)}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
    return {
      results,
      projectModulesCount,
      projectMethodsCount: projectMethods.length
    };
  }
  /**
   * Formats summary of BSP knowledge for LLM Prompt injection.
   */
  static getBSPPromptInjection() {
    return `Контекст Библиотеки Стандартных Подсистем (БСП):
Используйте только методы, наличие и сигнатуры которых подтверждены модулями текущей конфигурации.
Статический каталог примеров не доказывает наличие метода в установленной версии БСП.
Для чтения одного реквизита рассмотрите специализированный API проекта вместо загрузки всего объекта.
Для строк и структур используйте доступные методы платформы; тяжёлые задачи отделяйте от клиентского UI.
Если сигнатура неизвестна, запросите уточнение вместо выдуманного вызова.`;
  }
};

// src/entities/query/model/source.ts
function querySources(code) {
  const plain = withoutComments(code);
  if (/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ)(?:\s|$)/i.test(plain)) return [{ text: code, line: 1 }];
  const tokens = BSLTokenizer.tokenize(code).filter((t) => t.type !== "COMMENT" /* COMMENT */);
  const sources = [];
  const receivers = /* @__PURE__ */ new Map();
  for (let i = 0; i < tokens.length - 3; i++) {
    const word = tokens[i].value.toLowerCase();
    if (/^(?:процедура|функция|procedure|function)$/.test(word)) receivers.clear();
    if (tokens[i].type === "IDENTIFIER" /* IDENTIFIER */ && tokens[i + 1]?.value === "=" && tokens[i - 1]?.value !== ".") receivers.set(word, /^(?:новый|new)$/i.test(tokens[i + 2]?.value || "") && /^(?:запрос|query)$/i.test(tokens[i + 3]?.value || ""));
    const receiver = tokens[i - 1]?.value.toLowerCase() || "";
    if (!(receivers.get(receiver) ?? /^(?:запрос|query)$/.test(receiver))) continue;
    if (tokens[i].value !== "." || !/^(?:Текст|Text)$/i.test(tokens[i + 1].value) || tokens[i + 2].value !== "=") continue;
    let end = i + 3;
    while (end < tokens.length && tokens[end].value !== ";") end++;
    const dynamic = tokens.slice(i + 3, end).some((t) => t.type !== "STRING_LITERAL" /* STRING_LITERAL */ && t.value !== "+");
    for (let j = i + 3; j < end; j++) {
      const token = tokens[j];
      if (token.type !== "STRING_LITERAL" /* STRING_LITERAL */ || !token.value.startsWith('"')) continue;
      const chunks = [token.value];
      while (tokens[j + 1]?.type === "STRING_LITERAL" /* STRING_LITERAL */ && tokens[j + 1].value.startsWith("|")) chunks.push(tokens[++j].value);
      const text2 = chunks.map((chunk) => chunk.slice(1, chunk.endsWith('"') ? -1 : void 0).replace(/""/g, '"')).join("\n");
      if (/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ)(?:\s|$)/i.test(withoutComments(text2))) sources.push({ text: text2, line: token.line, dynamic });
    }
  }
  return sources;
}
function queryExecutable(text2) {
  return withoutComments(text2).replace(/"(?:""|[^"])*"|'(?:''|[^'])*'/g, (value) => "0" + value.slice(1).replace(/[^\r\n]/g, " "));
}

// src/entities/query/model/batchMapping.ts
function parseFieldMapping(value) {
  if (typeof value !== "string") throw new Error("Поле: укажите идентификатор 1С.");
  const parts = value.split("=");
  if (parts.length > 2) throw new Error("Сопоставление поля: используйте ПолеРегистра=ПолеСтроки или ПолеРегистра=@РеквизитШапки.");
  const target = identifier(parts[0], "Поле регистра");
  const source = (parts[1] ?? parts[0]).trim(), header = source.startsWith("@");
  return { target, source: identifier(header ? source.slice(1) : source, "Поле источника"), header };
}
function validateBatchSchema(metadata, entity, tabular, register, mappings) {
  if (metadata.isDemoFallback || !metadata.objects.length) return ["Метаданные недоступны: имена и типы полей не проверены."];
  const parts = entity.split("."), kind = parts.length === 2 ? parts[0] : "Документ", name = parts.at(-1);
  const object = metadata.objects.find((o) => o.kind === kind && o.name.toLowerCase() === name.toLowerCase());
  const accumulation = metadata.objects.find((o) => o.kind === "РегистрНакопления" && o.name.toLowerCase() === register.replace(/^РегистрНакопления\./, "").toLowerCase());
  if (!object) throw new Error(`Объект ${entity} не найден в метаданных проекта.`);
  if (!accumulation) throw new Error(`Регистр ${register} не найден в метаданных проекта.`);
  if (accumulation.registerType === "Обороты") throw new Error("Для контроля дефицита нужен регистр остатков, а не оборотов.");
  const section = object.tabularSections?.find((t) => t.name.toLowerCase() === tabular.toLowerCase());
  if (!section) throw new Error(`Табличная часть ${tabular} не найдена в метаданных проекта.`);
  const warnings = [];
  for (let i = 0; i < mappings.length; i++) {
    const field = mappings[i];
    const sourceFields = field.header ? object.fields : section.fields;
    const source = sourceFields?.find((f) => f.name.toLowerCase() === field.source.toLowerCase());
    const destination = accumulation.fields?.find((f) => f.name.toLowerCase() === field.target.toLowerCase());
    if (!source) throw new Error(`Поле источника ${field.source} не найдено в метаданных проекта.`);
    if (!destination) throw new Error(`Поле регистра ${field.target} не найдено в метаданных проекта.`);
    const expected = i === mappings.length - 1 ? "resource" : "dimension";
    if (destination.role && destination.role !== expected) throw new Error(`Поле регистра ${field.target}: неверная роль для шаблона дефицита.`);
    if (expected === "resource" && [source.type, destination.type].some((t) => t && /^(?:Строка|Булево|Дата|String|Boolean|Date|xs:(?:string|boolean|date)|cfg:(?:CatalogRef|DocumentRef)|СправочникСсылка|ДокументСсылка)/i.test(t))) throw new Error("Ресурс контроля дефицита должен быть числовым.");
    if (!source.type || !destination.type) warnings.push(`Типы поля ${field.target} требуют проверки в 1С.`);
  }
  for (const dimension of accumulation.fields?.filter((f) => f.role === "dimension") || []) {
    if (!mappings.slice(0, -1).some((m) => m.target.toLowerCase() === dimension.name.toLowerCase())) throw new Error(`Не сопоставлено измерение регистра ${dimension.name}.`);
  }
  if (!accumulation.fields?.some((f) => f.role)) warnings.push("Роли измерений и ресурсов не описаны в метаданных: проверьте полноту измерений.");
  return [...new Set(warnings)];
}

// src/queryBuilder.ts
function normalizeBslQueryInput(raw) {
  if (typeof raw !== "string") return "";
  let text2 = raw.replace(/^\uFEFF/, "");
  const trimmed = text2.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && /\r?\n\s*\|/.test(trimmed)) {
    text2 = trimmed.slice(1, -1).replace(/""/g, '"');
  }
  const lines = text2.split(/\r?\n/);
  const hasLeadingPipe = /^\s*\|/.test(lines[0] || "") || lines.slice(1).some((l) => /^\s*\|/.test(l));
  if (!hasLeadingPipe) {
    return text2;
  }
  return lines.map((line) => line.replace(/^(\s*)\|/, "$1 ")).join("\n");
}
function skipBalancedParens(text2, fromIdx) {
  let i = fromIdx;
  while (i < text2.length && /\s/.test(text2[i])) i++;
  if (text2[i] !== "(") return fromIdx;
  let depth = 1;
  i++;
  while (i < text2.length && depth > 0) {
    if (text2[i] === "(") depth++;
    else if (text2[i] === ")") depth--;
    i++;
  }
  return i;
}
var QueryBuilder = class {
  /**
   * Inspects 1C query text for performance anti-patterns according to ITS standards.
   */
  static inspectQuery(queryText) {
    const issues = [];
    const normalizedInput = normalizeBslQueryInput(queryText);
    const original = withoutComments(normalizedInput);
    queryText = queryExecutable(normalizedInput);
    const result = () => ({
      isValid: issues.some((i) => i.severity === "error") ? false : null,
      syntaxChecked: false,
      recognized: /^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ)(?:\s|$)/i.test(queryText),
      hasErrors: issues.some((i) => i.severity === "error"),
      issues
    });
    const invalid = (message) => {
      issues.push({ code: "QUERY-STRUCTURE", severity: "error", message, recommendation: "Исправьте текст и проверьте запрос в консоли запросов 1С." });
      return result();
    };
    if (!original.trim()) return invalid("Нет текста запроса для проверки.");
    if (!result().recognized) return invalid("Ожидается текст запроса ВЫБРАТЬ. BSL-модуль проверяйте аудитом кода.");
    let depth = 0;
    for (const character of queryText) {
      if (character === "(") depth++;
      if (character === ")" && --depth < 0) return invalid("Несогласованные скобки в запросе.");
    }
    if (depth !== 0) return invalid("Несогласованные скобки в запросе.");
    if (/(?:ВЫБРАТЬ|SELECT)\s*(?:(?:ИЗ|ПОМЕСТИТЬ|FROM|INTO)(?![\w\u0400-\u04FF])|;|$)/i.test(queryText) || /(?:^|\s)(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\s*(?:(?:ГДЕ|КАК|ПО|WHERE|AS|ON)(?![\w\u0400-\u04FF])|;|$)/i.test(queryText)) return invalid("Не указаны поля выборки или источник данных.");
    const unquoted = original.replace(/"(?:""|[^"])*"|'(?:''|[^'])*'/g, "");
    if (/["']/.test(unquoted)) return invalid("Незакрытая строка в запросе.");
    const directVirtualJoinRegex = /(ЛЕВОЕ|ПРАВОЕ|ВНУТРЕННЕЕ|ПОЛНОЕ)?\s*СОЕДИНЕНИЕ\s+Регистр(?:Накопления|Сведений|Бухгалтерии|Расчета)\.[\w\u0400-\u04FF]+\.(?:Остатки|Обороты|ОстаткиИОбороты|СрезПоследних|СрезПервых|ОборотыДтКт|ДвиженияССубконто|БазовыеДанные|ДанныеГрафика|ФактическийПериодДействия)/i;
    if (directVirtualJoinRegex.test(queryText)) {
      issues.push({
        code: "ITS-QUERY-001",
        severity: "warning",
        message: "Прямое соединение с виртуальной таблицей в запросе.",
        recommendation: "Вынесите выборку из виртуальной таблицы в отдельную временную таблицу с фильтром по параметрам среза и соединяйте ее с основной таблицей."
      });
    }
    const statements = queryText.split(";");
    const placedTempTables = [];
    for (const stmt of statements) {
      for (const match of stmt.matchAll(/ПОМЕСТИТЬ\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/gi)) {
        const tableName = match[1];
        placedTempTables.push({ name: tableName, lower: tableName.toLowerCase(), statement: stmt });
      }
    }
    const reportedMissingIndex = /* @__PURE__ */ new Set();
    for (const placed of placedTempTables) {
      const hasIndex = /ИНДЕКСИРОВАТЬ\s+ПО/i.test(placed.statement);
      const escName = placed.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const isJoined = statements.some((stmt) => {
        if (stmt === placed.statement) return false;
        if (!/СОЕДИНЕНИЕ|JOIN/i.test(stmt)) return false;
        return new RegExp(`(?:^|[\\s,])(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\\s+${escName}(?=$|[\\s.;,])`, "i").test(stmt);
      });
      if (isJoined && !hasIndex && !reportedMissingIndex.has(placed.lower)) {
        reportedMissingIndex.add(placed.lower);
        issues.push({
          code: "ITS-QUERY-002",
          severity: "warning",
          message: `Временная таблица ${placed.name} участвует в соединении, но не содержит инструкции ИНДЕКСИРОВАТЬ ПО.`,
          recommendation: `Добавьте "ИНДЕКСИРОВАТЬ ПО ПолеСвязи" при помещении временной таблицы ${placed.name} для ускорения планов выполнения СУБД.`
        });
      }
    }
    const unparameterizedVirtualRegex = /Регистр[\w\u0400-\u04FF]+\.[\w\u0400-\u04FF]+\.(?:ОстаткиИОбороты|Остатки|Обороты|СрезПоследних|СрезПервых|ОборотыДтКт|ДвиженияССубконто|БазовыеДанные|ДанныеГрафика|ФактическийПериодДействия)(?:\s*\(\s*\)|(?![\w\u0400-\u04FF]|\s*\())/gi;
    if (unparameterizedVirtualRegex.test(queryText)) {
      issues.push({
        code: "ITS-QUERY-003",
        severity: "warning",
        message: "Обращение к виртуальной таблице без параметров фильтрации (пустые или отсутствующие скобки параметров).",
        recommendation: "Проверьте необходимость условий отбора в параметры виртуальной таблицы в скобках, чтобы фильтрация выполнялась на уровне СУБД до вычисления среза/остатков."
      });
    }
    const rawArithmetic = statements.some((statement) => {
      const aliases = [...statement.matchAll(/ЛЕВОЕ\s+СОЕДИНЕНИЕ\s+[^;]+?\s+КАК\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)\s+ПО/gi)].map((m) => m[1]);
      const projections = statement.split(/(?:^|\s)ВЫБРАТЬ(?=\s)/i).slice(1).map((part) => part.split(/\s+(?:ПОМЕСТИТЬ|ИЗ)(?=\s)/i)[0]);
      return aliases.some((alias) => projections.some((projection) => {
        const masked = projection.replace(/ЕСТЬNULL\s*\([^()]*\)/gi, "");
        const field = `${alias}\\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*`;
        return new RegExp(`(?:${field}\\s*[+*/-]|[+*/-]\\s*${field})`, "i").test(masked);
      }));
    });
    if (rawArithmetic) issues.push({
      code: "ITS-QUERY-004",
      severity: "warning",
      message: "Арифметика использует поле правой стороны ЛЕВОГО СОЕДИНЕНИЯ без обработки NULL.",
      recommendation: "Проверьте требуемую семантику NULL и при необходимости используйте ЕСТЬNULL для этого поля."
    });
    if (placedTempTables.length > 0) {
      const undestroyed = placedTempTables.filter((p, idx, arr) => arr.findIndex((x) => x.lower === p.lower) === idx).filter((p) => {
        const escName = p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return !new RegExp(`(?:УНИЧТОЖИТЬ|DROP)\\s+${escName}(?=$|[\\s;])`, "i").test(queryText);
      }).map((p) => p.name);
      if (undestroyed.length > 0) {
        issues.push({
          code: "ITS-QUERY-005",
          severity: "info",
          message: `В пакетном запросе отсутствуют инструкции УНИЧТОЖИТЬ для временных таблиц: ${undestroyed.join(", ")}.`,
          recommendation: `Добавляйте "УНИЧТОЖИТЬ ${undestroyed[0]};" в конце пакета запросов для освобождения оперативной памяти сервера 1С и tempdb СУБД.`
        });
      }
    }
    const clauseKeywords = /* @__PURE__ */ new Set([
      "где",
      "по",
      "левое",
      "правое",
      "внутреннее",
      "полное",
      "соединение",
      "сгруппировать",
      "упорядочить",
      "индексировать",
      "итоги",
      "объединить",
      "поместить",
      "имеющие",
      "для",
      "автоупорядочивание",
      "как",
      "where",
      "on",
      "left",
      "right",
      "inner",
      "full",
      "join",
      "group",
      "order",
      "index",
      "union",
      "into",
      "having",
      "for",
      "as",
      "справочник",
      "документ",
      "регистрнакопления",
      "регистрсведений",
      "регистрбухгалтерии",
      "регистррасчета",
      "перечисление",
      "плансчетов",
      "планвидовхарактеристик",
      "планвидоврасчета",
      "планобмена",
      "бизнеспроцесс",
      "задача",
      "catalog",
      "document",
      "enum",
      "accumulationregister",
      "informationregister",
      "accountingregister",
      "calculationregister"
    ]);
    const derefSamples = [];
    for (const stmt of statements) {
      const aliases = /* @__PURE__ */ new Set();
      const sourceRe = /(?:^|\s)(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\s+([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9.]*)/gi;
      for (const m of stmt.matchAll(sourceRe)) {
        const tablePath = m[1];
        let afterPos = (m.index ?? 0) + m[0].length;
        afterPos = skipBalancedParens(stmt, afterPos);
        const tail = stmt.slice(afterPos);
        const aliasMatch = tail.match(/^\s*(?:(?:КАК|AS)\s+)?([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/i);
        const candidate = aliasMatch?.[1];
        if (candidate && !clauseKeywords.has(candidate.toLowerCase())) {
          aliases.add(candidate);
        } else {
          const lastSeg = tablePath.split(".").pop();
          if (lastSeg && !clauseKeywords.has(lastSeg.toLowerCase())) {
            aliases.add(lastSeg);
          }
        }
      }
      for (const alias of aliases) {
        const escAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const refRe = new RegExp(`(?<![А-Яа-яЁёA-Za-z0-9_.])${escAlias}\\.([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)\\.([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)`, "gi");
        for (const found of stmt.matchAll(refRe)) {
          const seg1 = (found[1] || "").toLowerCase();
          const seg2 = (found[2] || "").toLowerCase();
          if ((seg1 === "ссылка" || seg1 === "ref") && (seg2 === "представление" || seg2 === "presentation")) {
            continue;
          }
          if (seg2 === "представление" || seg2 === "presentation") {
            continue;
          }
          derefSamples.push(found[0]);
          break;
        }
      }
    }
    if (derefSamples.length > 0) {
      issues.push({
        code: "ITS-QUERY-006",
        severity: "warning",
        message: `Разыменование ссылочного реквизита через точку (${derefSamples[0]}) порождает неявное ЛЕВОЕ СОЕДИНЕНИЕ в СУБД.`,
        recommendation: "Для реквизитов документов/регистров делайте явное ЛЕВОЕ СОЕДИНЕНИЕ с нужной таблицей или получайте поля заранее."
      });
    }
    const joinOrRe = /(?:ЛЕВОЕ|ПРАВОЕ|ВНУТРЕННЕЕ|ПОЛНОЕ|LEFT|RIGHT|INNER|FULL)?\s*(?:СОЕДИНЕНИЕ|JOIN)\s+[\s\S]*?(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:ПО|ON)(?=$|[^А-Яа-яЁёA-Za-z0-9_])([\s\S]*?)(?=(?:(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:ЛЕВОЕ|ПРАВОЕ|ВНУТРЕННЕЕ|ПОЛНОЕ|СОЕДИНЕНИЕ|ГДЕ|СГРУППИРОВАТЬ|УПОРЯДОЧИТЬ|ИНДЕКСИРОВАТЬ|ИТОГИ|ОБЪЕДИНИТЬ|ИМЕЮЩИЕ|ДЛЯ|ПОМЕСТИТЬ|LEFT|RIGHT|INNER|FULL|JOIN|WHERE|GROUP|ORDER|INDEX|UNION|HAVING|FOR|INTO)(?=$|[^А-Яа-яЁёA-Za-z0-9_])|;|$))/gi;
    for (const match of queryText.matchAll(joinOrRe)) {
      if (/(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:ИЛИ|OR)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(match[1])) {
        issues.push({
          code: "ITS-QUERY-007",
          severity: "warning",
          message: "Условие ИЛИ в секции СОЕДИНЕНИЕ ... ПО ухудшает план выполнения и отключает поиск по индексу.",
          recommendation: "Разделите условие с ИЛИ на два отдельных запроса через ОБЪЕДИНИТЬ ВСЕ или два ЛЕВОЕ СОЕДИНЕНИЕ во временную таблицу."
        });
        break;
      }
    }
    const withMaskStrings = withoutComments(original);
    if (/(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:ПОДОБНО|LIKE)\s+"%[^"]*"/i.test(withMaskStrings)) {
      issues.push({
        code: "ITS-QUERY-008",
        severity: "info",
        message: 'Условие ПОДОБНО "%..." с ведущим символом подстановки вызывает полный скан таблицы.',
        recommendation: 'По возможности используйте префиксный поиск ПОДОБНО "Префикс%" или полнотекстовый поиск.'
      });
    }
    const topRe = /(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:ВЫБРАТЬ|SELECT)\s+(?:(?:РАЗРЕШЕННЫЕ|ALLOWED|РАЗЛИЧНЫЕ|DISTINCT)\s+)*(?:ПЕРВЫЕ|TOP)\s+\d+(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i;
    const orderRe = /(?:^|[^А-Яа-яЁёA-Za-z0-9_])(?:УПОРЯДОЧИТЬ\s+ПО|ORDER\s+BY|АВТОУПОРЯДОЧИВАНИЕ|AUTOORDER)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i;
    for (const stmt of statements) {
      if (topRe.test(stmt) && !orderRe.test(stmt)) {
        issues.push({
          code: "ITS-QUERY-009",
          severity: "warning",
          message: "Запрос использует ВЫБРАТЬ ПЕРВЫЕ (SELECT TOP) без УПОРЯДОЧИТЬ ПО — порядок возвращаемых строк не гарантирован.",
          recommendation: "Добавьте УПОРЯДОЧИТЬ ПО <Поле> (или АВТОУПОРЯДОЧИВАНИЕ), чтобы выборка была детерминированной."
        });
        break;
      }
    }
    return result();
  }
  /** A query template, not transaction/posting logic. Fields must match the real schema. */
  static generateBatchQuery(options) {
    if (options.registerType && options.registerType !== "Остатки") {
      throw new Error("Шаблон контроля дефицита поддерживает только Остатки регистра накопления. Для оборотов и цен используйте запрос по описанию.");
    }
    const entity = options.entityName?.trim() || "";
    const parts = entity.split(".");
    if (parts.length > 2 || parts.length === 2 && !["Документ", "Справочник"].includes(parts[0])) {
      throw new Error("Укажите Документ.Имя или Справочник.Имя.");
    }
    const fullEntity = parts.length === 1 ? `Документ.${identifier(entity, "Документ")}` : `${parts[0]}.${identifier(parts[1])}`;
    const tabular = identifier(options.tabularSection, "Табличная часть");
    const register = identifier(options.registerName?.replace(/^РегистрНакопления\./, ""), "Регистр накопления");
    if (options.sourceMode && !["document", "table"].includes(options.sourceMode)) throw new Error("Неизвестный источник строк документа.");
    const mappings = options.fields?.map(parseFieldMapping) || [];
    const fields = mappings.map((m) => m.target);
    const warnings = validateBatchSchema(options.metadata || { name: "", objects: [] }, entity, tabular, register, mappings);
    if (mappings.some((m) => m.header && /^(?:СтрокиДокумента|ПериодКонтроля)$/i.test(m.source))) throw new Error("Имя параметра шапки пересекается со служебным параметром запроса.");
    if (fields.length < 2 || new Set(fields.map((f) => f.toLowerCase())).size !== fields.length) {
      throw new Error("Укажите измерения и один числовой ресурс последним полем; имена не должны повторяться.");
    }
    const dimensions = fields.slice(0, -1), resource = fields[fields.length - 1];
    const balance = `${resource}Остаток`;
    const fromTable = options.sourceMode === "table";
    const expression = (index) => {
      const m = mappings[index];
      return m.header ? fromTable ? `&${m.source}` : `Строки.Ссылка.${m.source}` : `Строки.${m.source}`;
    };
    const groups = dimensions.map((_, i) => expression(i)).filter((value) => !value.startsWith("&"));
    const rawTable = "ВТ_ВходныеСтроки";
    if (mappings.at(-1)?.header) throw new Error("Числовой ресурс должен поступать из строк документа.");
    let sourceTable = `ВТ_${tabular}`;
    if (sourceTable.toLowerCase() === rawTable.toLowerCase()) sourceTable += "_Группа";
    let balanceTable = `ВТ_Остатки${register}`;
    if (sourceTable.toLowerCase() === balanceTable.toLowerCase()) balanceTable += "_Регистра";
    if (dimensions.some((d) => ["требуется", "доступно", "дефицит"].includes(d.toLowerCase()))) {
      throw new Error("Имена измерений Требуется, Доступно и Дефицит пересекаются с колонками результата. Используйте запрос по описанию с явными псевдонимами.");
    }
    const rawFields = [...new Set(mappings.filter((m) => !m.header).map((m) => m.source))];
    const preparation = fromTable ? `ВЫБРАТЬ
${rawFields.map((f) => `    Входные.${f} КАК ${f}`).join(",\n")}
ПОМЕСТИТЬ ${rawTable}
ИЗ &СтрокиДокумента КАК Входные
;

` : "";
    const query = preparation + `ВЫБРАТЬ
${dimensions.map((d, i) => `    ${expression(i)} КАК ${d}`).join(",\n")},
    СУММА(${expression(mappings.length - 1)}) КАК ${resource}
ПОМЕСТИТЬ ${sourceTable}
ИЗ ${fromTable ? rawTable : `${fullEntity}.${tabular}`} КАК Строки
${fromTable ? "" : "ГДЕ Строки.Ссылка = &Ссылка\n"}${groups.length ? `СГРУППИРОВАТЬ ПО ${groups.join(", ")}
` : ""}
ИНДЕКСИРОВАТЬ ПО ${dimensions.join(", ")}
;

ВЫБРАТЬ
${dimensions.map((d) => `    Остатки.${d} КАК ${d}`).join(",\n")},
    Остатки.${balance} КАК ${balance}
ПОМЕСТИТЬ ${balanceTable}
ИЗ РегистрНакопления.${register}.Остатки(
    &ПериодКонтроля,
    (${dimensions.join(", ")}) В (ВЫБРАТЬ ${dimensions.join(", ")} ИЗ ${sourceTable})
) КАК Остатки
ИНДЕКСИРОВАТЬ ПО ${dimensions.join(", ")}
;

ВЫБРАТЬ
${dimensions.map((d) => `    Исходные.${d} КАК ${d}`).join(",\n")},
    Исходные.${resource} КАК Требуется,
    ЕСТЬNULL(Остатки.${balance}, 0) КАК Доступно,
    Исходные.${resource} - ЕСТЬNULL(Остатки.${balance}, 0) КАК Дефицит
ИЗ ${sourceTable} КАК Исходные
    ЛЕВОЕ СОЕДИНЕНИЕ ${balanceTable} КАК Остатки
    ПО ${dimensions.map((d) => `Исходные.${d} = Остатки.${d}`).join("\n        И ")}
ГДЕ Исходные.${resource} > ЕСТЬNULL(Остатки.${balance}, 0)
;

УНИЧТОЖИТЬ ${sourceTable}
;
УНИЧТОЖИТЬ ${balanceTable}${fromTable ? `;
УНИЧТОЖИТЬ ${rawTable}` : ""}`;
    if (!options.includeScaffolding) return query;
    return `${warnings.map((warning) => `// ${warning}`).join("\n")}
// Шаблон контроля дефицита. Проверьте имена и типы полей по конфигурации.
// Все измерения регистра должны быть учтены в соединении либо явно ограничены.
// ${fromTable ? "Текущие строки выгружаются из табличной части модуля объекта на сервере." : "Источник — сохранённые строки базы по Ссылка; изменения в памяти не читаются."}
// ПериодКонтроля задаётся вызывающим кодом; учтите собственные движения при перепроведении.
// Для проведения отдельно реализуйте блокировки, движения и обработку отказа.
Запрос = Новый Запрос;
Запрос.МенеджерВременныхТаблиц = Новый МенеджерВременныхТаблиц;
Запрос.Текст = ${bslString(query)};
${fromTable ? `Запрос.УстановитьПараметр("СтрокиДокумента", ${tabular}.Выгрузить());` : 'Запрос.УстановитьПараметр("Ссылка", Ссылка);'}
${fromTable ? [...new Set(mappings.filter((m) => m.header).map((m) => m.source))].map((name) => `Запрос.УстановитьПараметр("${name}", ${name});`).join("\n") : ""}
Запрос.УстановитьПараметр("ПериодКонтроля", ПериодКонтроля);
Результаты = Запрос.ВыполнитьПакет();
// Запрос с индексом ${fromTable ? 3 : 2} возвращает дефицит. Обработайте результат в логике документа.
ТаблицаДефицита = Результаты[${fromTable ? 3 : 2}].Выгрузить();`;
  }
  /** Conservative extraction of one virtual JOIN from a plain, single SELECT. */
  static refactorQuery(rawQuery) {
    const unchanged = (reason) => ({ refactoredQuery: rawQuery, appliedOptimizations: [], reason });
    const text2 = withoutComments(normalizeBslQueryInput(rawQuery)).trim().replace(/;\s*$/, "");
    const execText = text2.replace(/"(?:""|[^"])*"|'(?:''|[^'])*'/g, '""');
    if (/\bFOR\s+UPDATE\b|(?<![\w\u0400-\u04FF])(?:ДЛЯ\s+ИЗМЕНЕНИЯ|РАЗРЕШЕННЫЕ)(?![\w\u0400-\u04FF])/i.test(execText)) {
      return unchanged("Запрос с блокировками или РАЗРЕШЕННЫЕ требует ручного анализа транзакций и прав. Автоматическое преобразование отменено.");
    }
    const hasWildcardProjection = /(?:^|\s)ВЫБРАТЬ(?:\s+РАЗЛИЧНЫЕ)?(?:\s+ПЕРВЫЕ\s+\d+)?\s+\*(?=\s|,|$)|(?:\.|,)\s*\*(?=\s|,|$)/i.test(text2);
    if (!/^ВЫБРАТЬ\s/i.test(text2) || /[;"]|ПОМЕСТИТЬ|ОБЪЕДИНИТЬ/i.test(text2) || hasWildcardProjection || (text2.match(/ВЫБРАТЬ/gi) || []).length !== 1) {
      return unchanged("Поддерживается один текст запроса ВЫБРАТЬ без вложенных выборок, строковых литералов, пакетов и *. BSL-модули автоматически не переписываются.");
    }
    const expr = /СОЕДИНЕНИЕ\s+(Регистр(?:Накопления|Сведений|Бухгалтерии|Расчета)\.[А-Яа-яЁёA-Za-z0-9_]+\.(?:Остатки|Обороты|ОстаткиИОбороты|СрезПоследних|СрезПервых|ОборотыДтКт|ДвиженияССубконто)\s*\()/gi;
    const matches = [...text2.matchAll(expr)];
    if (matches.length !== 1) return unchanged("Для преобразования требуется ровно одно соединение с виртуальной таблицей. Остальной запрос оставлен без изменений.");
    const match = matches[0];
    const expressionStart = match.index + match[0].indexOf(match[1]);
    let end = match.index + match[0].length, depth = 1;
    while (end < text2.length && depth > 0) {
      if (text2[end] === "(") depth++;
      if (text2[end] === ")") depth--;
      end++;
    }
    if (depth) return unchanged("Не удалось разобрать параметры виртуальной таблицы: проверьте скобки.");
    const aliasMatch = text2.slice(end).match(/^\s+КАК\s+([А-Яа-яЁёA-Za-z0-9_]+)\s+ПО\s+/i);
    if (!aliasMatch) return unchanged("Укажите псевдоним виртуальной таблицы и условие ПО.");
    const alias = aliasMatch[1], vt = `ВТ_${alias}`;
    if (text2.toLowerCase().includes(vt.toLowerCase())) return unchanged(`Имя ${vt} уже используется; автоматическое преобразование отменено.`);
    const fieldPattern = new RegExp(`(?:^|[^А-Яа-яЁёA-Za-z0-9_.])${alias}\\.([А-Яа-яЁёA-Za-z0-9_]+)`, "gi");
    const references = text2.slice(0, expressionStart) + text2.slice(end);
    const fields = [...references.matchAll(fieldPattern)].map((m) => m[1]);
    const unique = fields.filter((f, i) => fields.findIndex((v) => v.toLowerCase() === f.toLowerCase()) === i);
    const condition = text2.slice(end + aliasMatch[0].length).split(/\s+(?:WHERE|ГДЕ|СГРУППИРОВАТЬ|УПОРЯДОЧИТЬ|ИТОГИ)(?=\s|$)/i)[0];
    const indexField = [...condition.matchAll(fieldPattern)][0]?.[1];
    if (!unique.length || !indexField) return unchanged("Не удалось определить поля виртуальной таблицы и поле связи.");
    const extraction = `ВЫБРАТЬ
${unique.map((f) => `    ${alias}.${f} КАК ${f}`).join(",\n")}
ПОМЕСТИТЬ ${vt}
ИЗ ${text2.slice(expressionStart, end)} КАК ${alias}
ИНДЕКСИРОВАТЬ ПО ${indexField}
;

`;
    return {
      refactoredQuery: extraction + text2.slice(0, expressionStart) + vt + text2.slice(end) + `;

УНИЧТОЖИТЬ ${vt};`,
      appliedOptimizations: [`Выборка перенесена в ${vt}; имена полей и семантика NULL сохранены.`, `Добавлен индекс по ${indexField}. Сравните планы и время на своих данных.`],
      reason: "Получился пакет запросов. Выборка исходного SELECT — второй результат ВыполнитьПакет() (индекс 1); адаптируйте вызывающий BSL-код."
    };
  }
};

// src/entities/audit/model/lexicalChecks.ts
function lexicalChecks(all) {
  const tokens = all.filter((t) => t.type !== "COMMENT" /* COMMENT */);
  const issues = [], queries = /* @__PURE__ */ new Map();
  const low = (i) => tokens[i]?.value.toLowerCase();
  const add = (i, rule, severity, message, suggestion) => issues.push({ line: tokens[i].line, rule, severity, message, suggestion });
  const isQuery = (name) => queries.get(name) ?? /^(?:запрос|query)$/.test(name);
  const isProcStart = (v) => v === "процедура" || v === "функция" || v === "procedure" || v === "function";
  const isProcEnd = (v) => v === "конецпроцедуры" || v === "конецфункции" || v === "endprocedure" || v === "endfunction";
  const contextServerMethods = /* @__PURE__ */ new Set();
  let preDirectives = [];
  let preInProc = false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const v = tok.value.toLowerCase();
    if (!preInProc && tok.type === "DIRECTIVE" /* DIRECTIVE */) {
      preDirectives.push(v);
      continue;
    }
    if (isProcStart(v)) {
      preInProc = true;
      const procName = low(i + 1);
      if (procName && preDirectives.some((d) => d === "&насервере" || d === "&atserver")) {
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
  let scanDirectives = [];
  let pendingTxns = [];
  let pendingPrivModes = [];
  let tryStack = [];
  const flushScope = () => {
    for (const txnIdx of pendingTxns) {
      add(
        txnIdx,
        "ITS-TXN-001",
        "warning",
        "Вызов НачатьТранзакцию() без защищённого блока Попытка ... Исключение ОтменитьТранзакцию().",
        "Оформите транзакцию по стандарту ИТС: Попытка ... ЗафиксироватьТранзакцию() Исключение ОтменитьТранзакцию(); ВызватьИсключение; КонецПопытки."
      );
    }
    for (const privIdx of pendingPrivModes) {
      add(
        privIdx,
        "ITS-SEC-002",
        "warning",
        "Включён УстановитьПривилегированныйРежим(Истина) без гарантированного отключения (Ложь) в том же методе.",
        "Сбросьте режим через УстановитьПривилегированныйРежим(Ложь) в штатной ветке и в блоке Исключение."
      );
    }
    pendingTxns = [];
    pendingPrivModes = [];
    tryStack = [];
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], value = low(i);
    if (!inProc && token.type === "DIRECTIVE" /* DIRECTIVE */) {
      scanDirectives.push(value);
      continue;
    }
    if (token.type === "STRING_LITERAL" /* STRING_LITERAL */) continue;
    if (isProcStart(value)) {
      flushScope();
      inProc = true;
      inClientProc = scanDirectives.some((d) => d === "&наклиенте" || d === "&atclient");
      scanDirectives = [];
      queries.clear();
      loops = 0;
      posting = low(i + 1) === "обработкапроведения";
      postingLine = i;
      locked = false;
    }
    if (isProcEnd(value)) {
      if (posting && !locked) add(
        postingLine,
        "ITS-LOCK-001",
        "warning",
        "В ОбработкаПроведения не найдена явная БлокировкаДанных; проверьте механизм блокировок вызываемого кода.",
        "Проверьте транзакцию и блокировки в вызываемом коде. Если они уже обеспечены, подавите это правило для обработчика."
      );
      flushScope();
      inProc = false;
      inClientProc = false;
      scanDirectives = [];
      posting = false;
      loops = 0;
      queries.clear();
    }
    if (posting && ["новый", "new"].includes(value) && /^(?:блокировкаданных|datalock)$/.test(low(i + 1))) locked = true;
    if (["цикл", "do"].includes(value)) loops++;
    if (["конеццикла", "enddo"].includes(value)) loops = Math.max(0, loops - 1);
    if (value === "попытка" || value === "try") {
      tryStack.push("try");
    } else if (value === "исключение" || value === "except") {
      if (tryStack.length > 0) tryStack[tryStack.length - 1] = "except";
      if (low(i + 1) === "конецпопытки" || low(i + 1) === "endtry") {
        add(
          i,
          "ITS-ERR-001",
          "warning",
          "Пустой блок Исключение подавляет ошибки без записи в журнал регистрации и повторного вызова исключения.",
          "Зафиксируйте ошибку через ЗаписьЖурналаРегистрации(...) и/или пробросьте через ВызватьИсключение."
        );
      }
    } else if (value === "конецпопытки" || value === "endtry") {
      if (tryStack.length > 0) tryStack.pop();
    }
    if (token.type === "IDENTIFIER" /* IDENTIFIER */ && low(i + 1) === "=" && low(i - 1) !== ".") {
      queries.set(value, /^(?:новый|new)$/.test(low(i + 2)) && /^(?:запрос|query)$/.test(low(i + 3)));
    }
    if (loops && /^(?:выполнить|выполнитьпакет|execute|executebatch)$/.test(value) && low(i - 1) === "." && low(i + 1) === "(" && isQuery(low(i - 2))) {
      add(
        i,
        "ITS-PERF-001",
        "error",
        "Выполнение запроса внутри цикла (Запрос.Выполнить()).",
        "Перенесите чтение данных в запрос до цикла; проверьте возможность пакетной обработки."
      );
    }
    if (loops && /^(?:записать|write)$/.test(value) && low(i - 1) === "." && low(i + 1) === "(") {
      add(
        i,
        "ITS-PERF-003",
        "warning",
        "Вызов .Записать() внутри цикла создаёт множественные транзакции и повышенную нагрузку на СУБД.",
        "Вынесите подготовку данных до цикла, группируйте изменения или используйте набор записей / транзакцию."
      );
    }
    if (inClientProc && loops > 0 && token.type === "IDENTIFIER" /* IDENTIFIER */ && low(i - 1) !== "." && low(i + 1) === "(" && contextServerMethods.has(value)) {
      add(
        i,
        "ITS-CS-001",
        "warning",
        `Вызов контекстного серверного метода ${token.value}() (&НаСервере) внутри клиентского цикла передаёт данные формы на каждой итерации.`,
        "Вынесите серверный вызов за цикл (пакетом) или переведите метод на &НаСервереБезКонтекста."
      );
    }
    if (/^(?:начатьтранзакцию|begintransaction)$/.test(value) && low(i - 1) !== "." && low(i + 1) === "(") {
      pendingTxns.push(i);
    }
    if (/^(?:отменитьтранзакцию|rollbacktransaction)$/.test(value) && low(i - 1) !== "." && low(i + 1) === "(" && tryStack.includes("except")) {
      pendingTxns = [];
    }
    if (/^(?:выполнить|вычислить|execute|eval)$/.test(value) && low(i - 1) !== "." && !isProcStart(low(i - 1)) && low(i + 1) === "(") {
      add(
        i,
        "ITS-SEC-002",
        "warning",
        `Динамическое выполнение кода (${token.value}()) создаёт риск инъекции и затрудняет статический анализ.`,
        "Замените на явный вызов известных методов, Структуру/Соответствие или безопасный парсер."
      );
    }
    if (/^(?:установитьпривилегированныйрежим|setprivilegedmode)$/.test(value) && low(i - 1) !== "." && low(i + 1) === "(") {
      if (/^(?:истина|true)$/.test(low(i + 2))) {
        pendingPrivModes.push(i);
      } else if (/^(?:ложь|false)$/.test(low(i + 2))) {
        pendingPrivModes = [];
      }
    }
    if (/^(?:текст|text)$/.test(value) && low(i - 1) === "." && low(i + 1) === "=" && isQuery(low(i - 2))) {
      let plus = false, dynamic = false;
      for (let j = i + 2; j < tokens.length && low(j) !== ";"; j++) {
        if (low(j) === "+") plus = true;
        if (tokens[j].type === "IDENTIFIER" /* IDENTIFIER */ && !(isQuery(low(j)) && low(j + 1) === ".") && !/^(?:текст|text)$/.test(low(j))) dynamic = true;
      }
      if (plus && dynamic) add(
        i,
        "ITS-SEC-001",
        "warning",
        "Динамическая склейка текста запроса со строковыми переменными (риск 1С-инъекции).",
        "Передавайте значения через параметры запроса. Динамические имена полей и условия проверяйте по разрешённому списку."
      );
    }
    if (/^(?:предупреждение|вопрос|ввестистроку|ввестичисло|warning|doquerybox)$/.test(value) && low(i - 1) !== "." && !isProcStart(low(i - 1)) && low(i + 1) === "(") {
      add(
        i,
        "ITS-UI-003",
        "warning",
        `Использование модального окна (${token.value}). Запрещено в веб-клиенте и мобильном клиенте.`,
        "Используйте асинхронный API целевой версии платформы: ПоказатьПредупреждение(), ПоказатьВопрос() или поддерживаемый async/await."
      );
    }
  }
  flushScope();
  return issues;
}

// src/entities/audit/model/policy.ts
function applyAuditPolicy(issues, tokens, options) {
  const directives = tokens.filter((t) => t.type === "COMMENT" /* COMMENT */).flatMap((token) => {
    const match = token.value.match(/^\/\/\s*normahub-(disable-next-line|disable|enable)\s+([A-Z0-9-]+(?:\s*,\s*[A-Z0-9-]+)*)/i);
    return match ? [{ line: token.line, action: match[1].toLowerCase(), rules: match[2].toUpperCase().split(/\s*,\s*/) }] : [];
  });
  const disabled = new Set(options.disabledRules || []);
  return issues.filter((issue) => {
    if (disabled.has(issue.rule)) return false;
    let suppressed = false;
    for (const directive of directives) {
      if (!directive.rules.includes(issue.rule)) continue;
      if (directive.action === "disable-next-line" && directive.line + 1 === issue.line) return false;
      if (directive.action !== "disable-next-line" && directive.line <= issue.line) suppressed = directive.action === "disable";
    }
    return !suppressed;
  });
}

// src/features/managed-forms/model/formInspector.ts
var fs2 = __toESM(require("node:fs"));

// src/shared/security/ignorePolicy.ts
var fs = __toESM(require("node:fs"));
var path = __toESM(require("node:path"));
var IGNORE_FILES = [".normahubignore", ".copilotignore"];
var MAX_IGNORE_FILE_BYTES = 128 * 1024;
var ignoreCache = /* @__PURE__ */ new Map();
function toPosixPath(value) {
  return value.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}
function escapeRegexChar(ch) {
  return /[.*+?^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}
function globToRegexSource(pattern) {
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i += 1;
      }
      continue;
    }
    if (ch === "?") {
      out += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "[") {
      const closeIdx = pattern.indexOf("]", i + 1);
      if (closeIdx > i + 1 && !pattern.slice(i + 1, closeIdx).includes("/")) {
        let inner = pattern.slice(i + 1, closeIdx);
        if (inner.startsWith("!")) inner = `^${inner.slice(1)}`;
        out += `[${inner}]`;
        i = closeIdx + 1;
        continue;
      }
    }
    out += escapeRegexChar(ch);
    i += 1;
  }
  return out;
}
function compileIgnorePatterns(lines) {
  const compiled = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    let body = trimmed;
    let negated = false;
    if (body.startsWith("!")) {
      negated = true;
      body = body.slice(1).trim();
    }
    if (!body) continue;
    const dirOnly = body.endsWith("/");
    if (dirOnly) {
      body = body.replace(/\/+$/, "");
    }
    const anchored = body.startsWith("/");
    body = toPosixPath(body);
    if (!body) continue;
    const hasSlash = body.includes("/");
    const globSrc = globToRegexSource(body);
    const suffix = dirOnly ? "/.*$" : "(?:/.*)?$";
    const prefix = anchored || hasSlash ? "^" : "(?:^|.*/)";
    const regex = new RegExp(`${prefix}${globSrc}${suffix}`, "i");
    compiled.push({ negated, dirOnly, anchored, hasSlash, regex });
  }
  return compiled;
}
function isPathInsideRoot(realRoot, realTarget) {
  const rel = path.relative(realRoot, realTarget);
  return rel === "" || !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !rel.startsWith("../");
}
function resolveClosestExistingRealPath(targetAbsPath) {
  let cursor = targetAbsPath;
  const missingParts = [];
  while (true) {
    try {
      const resolved = fs.realpathSync(cursor);
      return missingParts.length ? path.join(resolved, ...missingParts.reverse()) : resolved;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) return targetAbsPath;
      missingParts.push(path.basename(cursor));
      cursor = parent;
    }
  }
}
function readWorkspaceIgnoreFiles(rootPath) {
  if (!rootPath) {
    return { revision: "", lines: [] };
  }
  let realRoot;
  try {
    realRoot = fs.realpathSync(path.resolve(rootPath));
  } catch {
    return { revision: "", lines: [] };
  }
  const revParts = [];
  const lines = [];
  for (const fileName of IGNORE_FILES) {
    const candidate = path.join(realRoot, fileName);
    try {
      const st = fs.lstatSync(candidate);
      const realFile = fs.realpathSync(candidate);
      if (!isPathInsideRoot(realRoot, realFile) || !st.isFile() || st.size > MAX_IGNORE_FILE_BYTES) {
        revParts.push(`${fileName}:skip`);
        continue;
      }
      const realStat = st.isSymbolicLink() ? fs.statSync(realFile) : st;
      revParts.push(`${fileName}:${realStat.mtimeMs}:${realStat.size}`);
      const text2 = fs.readFileSync(realFile, "utf8").replace(/^\uFEFF/, "");
      lines.push(...text2.split(/\r?\n/));
    } catch {
      revParts.push(`${fileName}:missing`);
    }
  }
  return { revision: revParts.join("|"), lines };
}
function normalizeCandidatePath(filePathOrUri, rootPath) {
  let raw = String(filePathOrUri || "").trim();
  if (!raw) return { relative: "", resolved: "" };
  if (/^file:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).pathname;
      if (/^\/[A-Za-z]:\//.test(raw)) {
        raw = raw.slice(1);
      }
      raw = decodeURIComponent(raw);
    } catch {
      raw = raw.replace(/^file:\/\//i, "");
    }
  }
  const resolved = path.isAbsolute(raw) ? resolveClosestExistingRealPath(path.resolve(raw)) : rootPath ? resolveClosestExistingRealPath(path.resolve(rootPath, raw)) : raw;
  if (rootPath) {
    const realRoot = resolveClosestExistingRealPath(path.resolve(rootPath));
    if (isPathInsideRoot(realRoot, resolved)) {
      return { relative: toPosixPath(path.relative(realRoot, resolved)), resolved };
    }
    const absRoot = path.resolve(rootPath);
    if (path.isAbsolute(raw)) {
      const rawAbs = path.resolve(raw);
      if (isPathInsideRoot(absRoot, rawAbs)) {
        return { relative: toPosixPath(path.relative(absRoot, rawAbs)), resolved };
      }
    }
  }
  return { relative: toPosixPath(raw), resolved };
}
function loadIgnoreRules(rootPath, extraPatterns = []) {
  const normalizedRoot = rootPath ? path.resolve(rootPath) : "";
  const extraClean = extraPatterns.filter((p) => typeof p === "string" && p.trim().length > 0);
  const extraKey = JSON.stringify(extraClean);
  const { revision, lines } = normalizedRoot ? readWorkspaceIgnoreFiles(normalizedRoot) : { revision: "", lines: [] };
  const cacheKey = normalizedRoot || "__global__";
  const cached = ignoreCache.get(cacheKey);
  if (cached && cached.revision === revision && cached.extraKey === extraKey) {
    return cached.rules;
  }
  const rules = compileIgnorePatterns([...lines, ...extraClean]);
  ignoreCache.set(cacheKey, { revision, extraKey, rules });
  return rules;
}
function isPathIgnoredForAi(filePathOrUri, rootPath, extraPatterns = []) {
  if (!filePathOrUri || typeof filePathOrUri !== "string") {
    return false;
  }
  const rules = loadIgnoreRules(rootPath || "", extraPatterns);
  if (rules.length === 0) {
    return false;
  }
  const { relative: relative5 } = normalizeCandidatePath(filePathOrUri, rootPath);
  if (!relative5) {
    return false;
  }
  let ignored = false;
  for (const rule of rules) {
    if (rule.regex.test(relative5)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}
function assertAllowedMcpPath(targetPath, workspaceRootPath) {
  if (!targetPath || targetPath.includes("\0") || /^\\\\|^\/\//.test(targetPath.trim())) {
    throw new Error("Доступ запрещён Path-Jail: недопустимый путь к файлу.");
  }
  const baseRoot = typeof workspaceRootPath === "string" && workspaceRootPath.trim() ? workspaceRootPath.trim() : void 0;
  if (baseRoot && (baseRoot.includes("\0") || /^\\\\|^\/\//.test(baseRoot))) {
    throw new Error("Доступ запрещён Path-Jail: недопустимая рабочая область.");
  }
  const resolvedInput = baseRoot && !path.isAbsolute(targetPath) ? path.resolve(baseRoot, targetPath) : path.resolve(targetPath);
  const realTarget = resolveClosestExistingRealPath(resolvedInput);
  if (baseRoot) {
    const realRoot = resolveClosestExistingRealPath(path.resolve(baseRoot));
    if (!isPathInsideRoot(realRoot, realTarget)) {
      throw new Error("Доступ запрещён Path-Jail: путь выходит за пределы рабочей области.");
    }
  }
  const allowedEnv = process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim();
  if (allowedEnv) {
    const realAllowed = resolveClosestExistingRealPath(path.resolve(allowedEnv));
    if (!isPathInsideRoot(realAllowed, realTarget)) {
      throw new Error("Доступ запрещён Path-Jail: путь выходит за пределы рабочей области.");
    }
  }
  return realTarget;
}

// src/features/cfe/model/cfeToolkit.ts
var DIRECTIVE_MAP = {
  "вместо": "Вместо",
  "instead": "Вместо",
  "перед": "Перед",
  "before": "Перед",
  "после": "После",
  "after": "После",
  "изменениеиконтроль": "ИзменениеИКонтроль",
  "changeandvalidate": "ИзменениеИКонтроль"
};
var COMP_DIRECTIVE_ALLOWLIST = /* @__PURE__ */ new Map([
  ["&наклиенте", "&НаКлиенте"],
  ["&atclient", "&НаКлиенте"],
  ["&насервере", "&НаСервере"],
  ["&atserver", "&НаСервере"],
  ["&наклиентенасервере", "&НаКлиентеНаСервере"],
  ["&atclientatserver", "&НаКлиентеНаСервере"],
  ["&наклиентенасерверебезконтекста", "&НаКлиентеНаСервереБезКонтекста"],
  ["&atclientatservernocontext", "&НаКлиентеНаСервереБезКонтекста"],
  ["&насерверебезконтекста", "&НаСервереБезКонтекста"],
  ["&atservernocontext", "&НаСервереБезКонтекста"]
]);
function parseExtensionAnnotation(directiveText) {
  const match = directiveText.match(/^&(Вместо|Перед|После|ИзменениеИКонтроль|Instead|Before|After|ChangeAndValidate)\s*\(\s*"([^"]+)"\s*\)$/i);
  if (!match) return void 0;
  const mapped = DIRECTIVE_MAP[match[1].toLowerCase()];
  if (!mapped) return void 0;
  return { directive: mapped, targetMethod: match[2].trim() };
}
function normalizeCompilationDirective(raw) {
  if (!raw) return void 0;
  return COMP_DIRECTIVE_ALLOWLIST.get(raw.trim().toLowerCase());
}
function extractAllBslMethods(moduleCode) {
  if (!moduleCode || !moduleCode.trim()) return [];
  const lines = moduleCode.split(/\r?\n/);
  const tokens = BSLTokenizer.tokenize(moduleCode);
  const methods = [];
  let pendingDirectives = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === "COMMENT" /* COMMENT */) continue;
    if (tok.type === "DIRECTIVE" /* DIRECTIVE */) {
      const extKind = DIRECTIVE_MAP[tok.value.slice(1).toLowerCase()];
      if (tokens[i + 1]?.value === "(") {
        let depth = 0;
        let endIdx = i + 1;
        const argParts = [];
        while (endIdx < tokens.length) {
          const inner = tokens[endIdx];
          if (inner.value === "(") {
            depth += 1;
          } else if (inner.value === ")") {
            depth -= 1;
            if (depth === 0) break;
          } else if (inner.type !== "COMMENT" /* COMMENT */) {
            argParts.push(inner.value);
          }
          endIdx += 1;
        }
        if (extKind && tokens[i + 2]?.type === "STRING_LITERAL" /* STRING_LITERAL */ && endIdx === i + 3) {
          pendingDirectives.push(`${tok.value}(${tokens[i + 2].value})`);
        } else {
          pendingDirectives.push(`${tok.value}(${argParts.join(" ")})`);
        }
        i = endIdx;
      } else {
        pendingDirectives.push(tok.value.trim());
      }
      continue;
    }
    if (tok.type !== "KEYWORD" /* KEYWORD */) {
      pendingDirectives = [];
      continue;
    }
    const kw = tok.value.toLowerCase();
    if (kw === "асинх" || kw === "async") {
      continue;
    }
    if (kw !== "процедура" && kw !== "procedure" && kw !== "функция" && kw !== "function") {
      pendingDirectives = [];
      continue;
    }
    const isFunction = kw === "функция" || kw === "function";
    const isAsync = i > 0 && tokens[i - 1].type === "KEYWORD" /* KEYWORD */ && /^(?:асинх|async)$/i.test(tokens[i - 1].value);
    const nameTok = tokens[i + 1];
    if (!nameTok || nameTok.type !== "IDENTIFIER" /* IDENTIFIER */) {
      pendingDirectives = [];
      continue;
    }
    let compilationDirective;
    let extensionAnnotation;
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
    let cursor = i + 2;
    while (cursor < tokens.length && tokens[cursor].value !== "(") cursor++;
    if (cursor >= tokens.length) continue;
    const openParenOffset = tokens[cursor].offset;
    let parenDepth = 0;
    let closeParenTok;
    for (; cursor < tokens.length; cursor++) {
      if (tokens[cursor].value === "(") parenDepth++;
      else if (tokens[cursor].value === ")") {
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
    while (bodyScan < tokens.length && tokens[bodyScan].type === "COMMENT" /* COMMENT */) bodyScan++;
    if (bodyScan < tokens.length && tokens[bodyScan].type === "KEYWORD" /* KEYWORD */ && /^(?:экспорт|export)$/i.test(tokens[bodyScan].value)) {
      isExport = true;
      headerEndLine = tokens[bodyScan].line;
      bodyScan++;
    }
    const endKeywordRe = isFunction ? /^(?:конецфункции|endfunction)$/i : /^(?:конецпроцедуры|endprocedure)$/i;
    let endTok;
    for (let k = bodyScan; k < tokens.length; k++) {
      const candidate = tokens[k];
      if (candidate.type === "KEYWORD" /* KEYWORD */ && endKeywordRe.test(candidate.value)) {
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
      bodyText: bodyLines.join("\n"),
      startLine: tok.line,
      endLine: endTok.line
    });
  }
  return methods;
}
function extractMethodFromBslModule(moduleCode, targetMethod) {
  const cleanTarget = targetMethod.trim().toLowerCase();
  if (!cleanTarget) return null;
  const found = extractAllBslMethods(moduleCode).find((m) => m.name.toLowerCase() === cleanTarget);
  return found ?? null;
}
function findTrimmedLineSequence(bodyLines, snippet) {
  const needles = snippet.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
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
function formatInsertedBlockLines(logic, defaultComment) {
  const rawLines = (logic && logic.trim() ? logic : defaultComment).split(/\r?\n/);
  while (rawLines.length > 0 && !rawLines[0].trim()) rawLines.shift();
  while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
  return rawLines.map((line) => line.trim() ? /^\s/.test(line) ? line : `    ${line}` : "");
}
function generateChangeAndValidateInterceptor(options) {
  const targetName = identifier(options.targetMethod, "Перехватываемый метод");
  if (!options.originalMethodCode || !options.originalMethodCode.trim()) {
    throw new Error("&ИзменениеИКонтроль требует исходного метода поставщика. Передайте originalMethodCode или вставьте код типового метода.");
  }
  const vendorMethod = extractMethodFromBslModule(options.originalMethodCode, targetName);
  if (!vendorMethod) {
    throw new Error(`Метод "${targetName}" не найден в исходном коде поставщика.`);
  }
  const bodyLines = vendorMethod.bodyText ? vendorMethod.bodyText.split(/\r?\n/) : [];
  const customText = options.customLogic?.trim() || "";
  if (options.removeSnippet && options.removeSnippet.trim()) {
    const range = findTrimmedLineSequence(bodyLines, options.removeSnippet);
    if (!range) {
      throw new Error("Фрагмент для #Удаление не найден в исходном методе поставщика.");
    }
    const replacement = [
      "#Удаление",
      ...bodyLines.slice(range.start, range.end + 1),
      "#КонецУдаления",
      ...customText ? ["#Вставка", ...formatInsertedBlockLines(customText, "// Доработка в расширении"), "#КонецВставки"] : []
    ];
    bodyLines.splice(range.start, range.end - range.start + 1, ...replacement);
  } else if (options.insertAfterSnippet && options.insertAfterSnippet.trim()) {
    const anchor = findTrimmedLineSequence(bodyLines, options.insertAfterSnippet);
    if (!anchor) {
      throw new Error("Опорная строка для #Вставка не найдена в исходном методе поставщика.");
    }
    const insertion = [
      "#Вставка",
      ...formatInsertedBlockLines(options.customLogic, "// Доработка в расширении"),
      "#КонецВставки"
    ];
    bodyLines.splice(anchor.end + 1, 0, ...insertion);
  } else {
    const insertion = [
      "#Вставка",
      ...formatInsertedBlockLines(options.customLogic, "// Доработка в расширении"),
      "#КонецВставки"
    ];
    let insertIdx = bodyLines.length;
    if (vendorMethod.isFunction) {
      for (let i = bodyLines.length - 1; i >= 0; i--) {
        const stripped = bodyLines[i].replace(/\/\/.*$/, "").trim();
        if (/^(?:Возврат|Return)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(stripped)) {
          insertIdx = i;
          break;
        }
      }
    }
    bodyLines.splice(insertIdx, 0, ...insertion);
  }
  const compDirective = options.compilationDirective ? normalizeCompilationDirective(options.compilationDirective) : vendorMethod.compilationDirective;
  if (options.compilationDirective && !compDirective) {
    throw new Error("Неизвестная директива компиляции.");
  }
  const headerKeyword = `${vendorMethod.isAsync ? "Асинх " : ""}${vendorMethod.isFunction ? "Функция" : "Процедура"}`;
  const footerKeyword = vendorMethod.isFunction ? "КонецФункции" : "КонецПроцедуры";
  return [
    `// BSL-шаблон &ИзменениеИКонтроль для метода "${vendorMethod.name}". Проверьте контекст в Конфигураторе.`,
    ...compDirective ? [compDirective] : [],
    `&ИзменениеИКонтроль("${vendorMethod.name}")`,
    `${headerKeyword} Расш_${vendorMethod.name}(${vendorMethod.paramsDeclaration})`,
    ...bodyLines,
    footerKeyword
  ].join("\n");
}
function normalizeParamToken(param) {
  const trimmed = param.trim();
  return {
    isVal: /^(?:Знач|Val)\s+/i.test(trimmed),
    hasDefault: trimmed.includes("=")
  };
}
function parseChangeAndValidateBlocks(bodyText) {
  const lines = bodyText.split(/\r?\n/);
  const deleteBlocks = [];
  const insertAnchors = [];
  const nearestVendorLine = (startIdx, step) => {
    let depth = 0;
    for (let idx = startIdx + step; idx >= 0 && idx < lines.length; idx += step) {
      const trimmed = lines[idx].trim();
      if (!trimmed || trimmed.startsWith("//")) continue;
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
      if (depth === 0 && !trimmed.startsWith("#")) {
        return trimmed;
      }
    }
    return void 0;
  };
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^#(?:Удаление|Delete)(?=$|[^А-Яа-яЁёA-Za-z0-9_])/i.test(trimmed)) {
      const block = [];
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
      const after = j < lines.length ? nearestVendorLine(j, 1) : void 0;
      if (before || after) insertAnchors.push({ before, after });
      i = j;
    }
  }
  return { deleteBlocks, insertAnchors };
}
function normalizeMethodBodyForDiff(bodyText) {
  return withoutComments(bodyText).split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
function analyzeCfeUpgradeConflicts(input) {
  if (!input || typeof input.extensionModuleCode !== "string" || !input.extensionModuleCode.trim()) {
    throw new Error("Укажите исходный код модуля расширения (extensionModuleCode).");
  }
  if (typeof input.newVendorModuleCode !== "string" || !input.newVendorModuleCode.trim()) {
    throw new Error("Укажите исходный код типового модуля нового релиза (newVendorModuleCode).");
  }
  const extMethods = extractAllBslMethods(input.extensionModuleCode).filter((m) => m.extensionAnnotation);
  const newVendorMethods = new Map(extractAllBslMethods(input.newVendorModuleCode).map((m) => [m.name.toLowerCase(), m]));
  const oldVendorMethods = input.oldVendorModuleCode && input.oldVendorModuleCode.trim() ? new Map(extractAllBslMethods(input.oldVendorModuleCode).map((m) => [m.name.toLowerCase(), m])) : void 0;
  const conflicts = [];
  for (const ext of extMethods) {
    const ann = ext.extensionAnnotation;
    const targetKey = ann.targetMethod.toLowerCase();
    const vendor = newVendorMethods.get(targetKey);
    if (!vendor) {
      conflicts.push({
        code: "CFE-UPG-001",
        severity: "critical",
        directive: ann.directive,
        targetMethod: ann.targetMethod,
        interceptorName: ext.name,
        line: ext.startLine,
        message: `Целевой метод поставщика "${ann.targetMethod}" удалён или переименован в новом релизе.`,
        recommendation: "Найдите новый метод поставщика, перенесите перехват вручную или удалите устаревший перехват."
      });
      continue;
    }
    const kindMismatch = ann.directive === "Перед" || ann.directive === "После" ? ext.isFunction : ext.isFunction !== vendor.isFunction;
    const countMismatch = ext.parameters.length !== vendor.parameters.length;
    const valMismatch = !countMismatch && ext.parameters.some(
      (p, idx) => normalizeParamToken(p).isVal !== normalizeParamToken(vendor.parameters[idx]).isVal
    );
    if (kindMismatch || countMismatch || valMismatch) {
      conflicts.push({
        code: "CFE-UPG-002",
        severity: "critical",
        directive: ann.directive,
        targetMethod: ann.targetMethod,
        interceptorName: ext.name,
        line: ext.startLine,
        message: `Сигнатура "${ext.name}" не совпадает с новым методом поставщика "${vendor.name}" (параметров: ${ext.parameters.length} vs ${vendor.parameters.length}).`,
        recommendation: "Обновите вид метода и список параметров перехвата по новой сигнатуре поставщика."
      });
      continue;
    }
    const vendorBodyLines = vendor.bodyText.split(/\r?\n/);
    if (ann.directive === "ИзменениеИКонтроль") {
      const { deleteBlocks, insertAnchors } = parseChangeAndValidateBlocks(ext.bodyText);
      for (const block of deleteBlocks) {
        if (!findTrimmedLineSequence(vendorBodyLines, block.join("\n"))) {
          conflicts.push({
            code: "CFE-UPG-003",
            severity: "critical",
            directive: ann.directive,
            targetMethod: ann.targetMethod,
            interceptorName: ext.name,
            line: ext.startLine,
            message: `Блок #Удаление в "${ext.name}" больше не совпадает с кодом "${vendor.name}" в новом релизе — расширение не применится.`,
            recommendation: "Пересоздайте &ИзменениеИКонтроль по новому исходному коду метода поставщика."
          });
        }
      }
      const trimmedVendorSet = new Set(vendorBodyLines.map((l) => l.trim()).filter(Boolean));
      for (const anchor of insertAnchors) {
        const beforeMissing = Boolean(anchor.before) && !trimmedVendorSet.has(anchor.before);
        const afterMissing = Boolean(anchor.after) && !trimmedVendorSet.has(anchor.after);
        if (beforeMissing || afterMissing) {
          conflicts.push({
            code: "CFE-UPG-004",
            severity: "warning",
            directive: ann.directive,
            targetMethod: ann.targetMethod,
            interceptorName: ext.name,
            line: ext.startLine,
            message: `Опорный контекст вокруг #Вставка в "${ext.name}" изменился в новом релизе — проверьте точку вставки.`,
            recommendation: "Сверьте положение #Вставка с обновлённым телом метода в Конфигураторе/EDT."
          });
        }
      }
    }
    if (ann.directive === "Вместо" && oldVendorMethods) {
      const oldVendor = oldVendorMethods.get(targetKey);
      if (oldVendor && normalizeMethodBodyForDiff(oldVendor.bodyText) !== normalizeMethodBodyForDiff(vendor.bodyText)) {
        conflicts.push({
          code: "CFE-UPG-005",
          severity: "warning",
          directive: ann.directive,
          targetMethod: ann.targetMethod,
          interceptorName: ext.name,
          line: ext.startLine,
          message: `Типовой метод "${vendor.name}" изменился между старым и новым релизом под перехватом &Вместо "${ext.name}".`,
          recommendation: "Сравните изменения поставщика и перенесите их внутрь копии кода (или замените &Вместо на &Перед/&После/&ИзменениеИКонтроль)."
        });
      }
    }
  }
  const criticalCount = conflicts.filter((c) => c.severity === "critical").length;
  const warningCount = conflicts.filter((c) => c.severity === "warning").length;
  const status = criticalCount > 0 ? "conflicts" : warningCount > 0 ? "warnings" : "clean";
  const reportLines = [
    "## Анализ совместимости расширения CFE при обновлении конфигурации",
    `Проверено перехватов: **${extMethods.length}**. Критичных конфликтов: **${criticalCount}**, предупреждений: **${warningCount}**.`,
    ""
  ];
  if (extMethods.length === 0) {
    reportLines.push("Перехваты (&Вместо, &Перед, &После, &ИзменениеИКонтроль) в модуле расширения не обнаружены.");
  } else if (conflicts.length === 0) {
    reportLines.push("Все перехваты совместимы с сигнатурами и контекстом нового релиза.");
  } else {
    conflicts.forEach((c, idx) => {
      const tag = c.severity === "critical" ? "[КРИТИЧНО]" : "[ВНИМАНИЕ]";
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
    report: reportLines.join("\n")
  };
}

// src/features/managed-forms/model/formInspector.ts
var MAX_FORM_XML_BYTES = 8 * 1024 * 1024;
function decodeXmlEntities(raw) {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+|<)/g, (_full, cdata, plain) => {
    if (cdata !== void 0) return cdata;
    return (plain || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10))).replace(/&amp;/g, "&");
  });
}
function extractBalancedTagBlocks(xml, tagName) {
  const blocks = [];
  const openRe = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b([^>]*)>`, "gi");
  let match;
  while ((match = openRe.exec(xml)) !== null) {
    if (match[0].endsWith("/>")) continue;
    const openEnd = match.index + match[0].length;
    const tokenRe = new RegExp(`<(\\/?)(?:[A-Za-z0-9_-]+:)?${tagName}\\b([^>]*)>`, "gi");
    tokenRe.lastIndex = openEnd;
    let depth = 1;
    let inner;
    while ((inner = tokenRe.exec(xml)) !== null) {
      if (inner[1] === "/") {
        depth--;
        if (depth === 0) {
          blocks.push({ attrs: match[1] || "", body: xml.slice(openEnd, inner.index) });
          openRe.lastIndex = inner.index + inner[0].length;
          break;
        }
      } else if (!inner[0].endsWith("/>")) {
        depth++;
      }
    }
  }
  return blocks;
}
function readDirectOrFirstTag(body, tagName) {
  const m = body.match(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, "i"));
  return m ? decodeXmlEntities(m[1]).trim() : "";
}
function stripNestedBlock(body, tagName) {
  return body.replace(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>[\\s\\S]*?<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, "gi"), "");
}
function parseFormElements(xml, isEdt) {
  const elements = [];
  const seenNames = /* @__PURE__ */ new Set();
  const collectEvents = (ownBody) => {
    const events = {};
    for (const ev of ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?Event\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?Event>/gi)) {
      events[ev[1].trim()] = ev[2].trim();
    }
    for (const ev of ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?handlers\b[^>]*>\s*<(?:[A-Za-z0-9_-]+:)?event>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?event>\s*<(?:[A-Za-z0-9_-]+:)?name>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?name>\s*<\/(?:[A-Za-z0-9_-]+:)?handlers>/gi)) {
      events[ev[1].trim()] = ev[2].trim();
    }
    return events;
  };
  const pushElement = (kind, attrs, body, childTags) => {
    if (elements.length >= 120) return;
    let strippedOwn = body;
    for (const ct of childTags) {
      strippedOwn = stripNestedBlock(strippedOwn, ct);
    }
    const name = attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(strippedOwn, "name") || readDirectOrFirstTag(strippedOwn, "Name");
    if (name && !seenNames.has(name)) {
      seenNames.add(name);
      const dataPath = readDirectOrFirstTag(strippedOwn, "DataPath") || readDirectOrFirstTag(strippedOwn, "dataPath") || void 0;
      const events = collectEvents(strippedOwn);
      elements.push({ name, kind, ...dataPath ? { dataPath } : {}, events });
    }
    for (const ct of childTags) {
      for (const subContainer of extractBalancedTagBlocks(body, ct)) {
        walkContainer(subContainer.body, ct);
      }
    }
  };
  const designerTags = ["InputField", "Table", "Button", "CheckBoxField", "LabelField", "RadioButtonField", "SpreadSheetDocumentField", "UsualGroup", "Pages", "Page", "CommandBar"];
  const walkContainer = (containerBody, tagHint) => {
    if (elements.length >= 120) return;
    if (isEdt) {
      for (const blk of extractBalancedTagBlocks(containerBody, "items")) {
        const kind = blk.attrs.match(/xsi:type\s*=\s*"(?:[^:]+:)?([^"]+)"/i)?.[1] || "FormField";
        pushElement(kind, blk.attrs, blk.body, ["items", "extendedTooltip", "contextMenu", "autoCommandBar"]);
      }
      return;
    }
    if (tagHint === "AutoCommandBar") return;
    const cleanBody = containerBody.replace(/<(?:[A-Za-z0-9_-]+:)?AutoCommandBar\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?AutoCommandBar>/gi, "");
    for (const tag of designerTags) {
      for (const blk of extractBalancedTagBlocks(cleanBody, tag)) {
        pushElement(tag, blk.attrs, blk.body, ["ChildItems"]);
      }
    }
  };
  if (isEdt) {
    const rootFormBody = xml;
    for (const blk of extractBalancedTagBlocks(rootFormBody, "items")) {
      const kind = blk.attrs.match(/xsi:type\s*=\s*"(?:[^:]+:)?([^"]+)"/i)?.[1] || "FormField";
      pushElement(kind, blk.attrs, blk.body, ["items", "extendedTooltip", "contextMenu", "autoCommandBar"]);
    }
  } else {
    const withoutAcb = xml.replace(/<(?:[A-Za-z0-9_-]+:)?AutoCommandBar\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?AutoCommandBar>/gi, "");
    const rootChildren = extractBalancedTagBlocks(withoutAcb, "ChildItems")[0]?.body || "";
    if (rootChildren) walkContainer(rootChildren);
  }
  return elements;
}
function parseManagedFormXml(rawXml) {
  const xml = (rawXml || "").replace(/^\uFEFF/, "");
  const isEdt = /<(?:[A-Za-z0-9_-]+:)?Form\b[^>]*xmlns(?::form)?=["'][^"']*(?:xcore\/forms|g5\.1c\.ru\/v8\/dt\/form)/i.test(xml) || /<form:Form\b/i.test(xml);
  const isDesigner = /<(?:[A-Za-z0-9_-]+:)?Form\b/i.test(xml);
  if (!isDesigner) return null;
  const format = isEdt ? "edt" : "designer";
  const attributes = [];
  const attrContainerMatch = format === "edt" ? xml : extractBalancedTagBlocks(xml, "Attributes")[0]?.body || xml;
  const attrTag = format === "edt" ? "attributes" : "Attribute";
  for (const block of extractBalancedTagBlocks(attrContainerMatch, attrTag)) {
    const nameAttr = block.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim();
    const ownBody = stripNestedBlock(block.body, format === "edt" ? "columns" : "Columns");
    const name = nameAttr || readDirectOrFirstTag(ownBody, "name") || readDirectOrFirstTag(ownBody, "Name");
    if (!name) continue;
    const isMain = /<MainAttribute>\s*true\s*<\/MainAttribute>|<main>\s*true\s*<\/main>/i.test(ownBody);
    const types = [
      ...ownBody.matchAll(/<(?:[A-Za-z0-9_-]+:)?(?:Type|types)\b[^>]*>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?(?:Type|types)>/gi)
    ].map((m) => m[1].trim()).filter(Boolean);
    const colBlocks = extractBalancedTagBlocks(block.body, format === "edt" ? "columns" : "Column");
    const columns = [];
    for (const col of colBlocks) {
      const colName = col.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(col.body, "name") || readDirectOrFirstTag(col.body, "Name");
      if (colName) columns.push(colName);
    }
    let dynamicList;
    if (types.some((t) => /DynamicList/i.test(t)) || /<(?:CustomQuery|customQuery|ManualQuery|manualQuery|MainTable|mainTable)\b/i.test(ownBody)) {
      const customQuery = /<(?:CustomQuery|customQuery|ManualQuery|manualQuery)>\s*true\s*<\/(?:CustomQuery|customQuery|ManualQuery|manualQuery)>/i.test(ownBody);
      const mainTable = readDirectOrFirstTag(ownBody, "MainTable") || readDirectOrFirstTag(ownBody, "mainTable") || void 0;
      const queryText = readDirectOrFirstTag(ownBody, "QueryText") || readDirectOrFirstTag(ownBody, "queryText") || void 0;
      dynamicList = { mainTable, customQuery, queryText };
    }
    attributes.push({ name, isMain, types: [...new Set(types)], columns, ...dynamicList ? { dynamicList } : {} });
  }
  const commands = [];
  const cmdContainer = format === "edt" ? xml : extractBalancedTagBlocks(xml, "Commands")[0]?.body || "";
  const cmdTag = format === "edt" ? "formCommands" : "Command";
  for (const block of extractBalancedTagBlocks(cmdContainer, cmdTag)) {
    const name = block.attrs.match(/\bname\s*=\s*"([^"]+)"/i)?.[1]?.trim() || readDirectOrFirstTag(block.body, "name");
    const action = readDirectOrFirstTag(block.body, "Action") || readDirectOrFirstTag(block.body, "action") || void 0;
    if (name) commands.push({ name, action });
  }
  const elements = parseFormElements(xml, isEdt);
  return { format, attributes, commands, elements };
}
function formatFormContextForPrompt(parsed, maxChars = 3500) {
  const lines = [`// Контекст Управляемой формы (${parsed.format}):`];
  if (parsed.attributes.length > 0) {
    lines.push("// Реквизиты формы:");
    for (const attr of parsed.attributes.slice(0, 35)) {
      const roleTag = attr.isMain ? " [Основной]" : "";
      const typeTag = attr.types.length ? `: ${attr.types.slice(0, 4).join(", ")}` : "";
      const colsTag = attr.columns.length ? ` | Колонки: ${attr.columns.slice(0, 16).join(", ")}` : "";
      const dlTag = attr.dynamicList ? ` | ДинСписок(${attr.dynamicList.mainTable || "?"}${attr.dynamicList.customQuery ? ", ПроизвольныйЗапрос" : ""})` : "";
      lines.push(`//   Объект/Форма.${attr.name}${roleTag}${typeTag}${colsTag}${dlTag}`);
    }
  }
  if (parsed.elements.length > 0) {
    const elSummaries = parsed.elements.slice(0, 30).map((el) => el.dataPath ? `${el.name}(${el.dataPath})` : el.name);
    lines.push(`// Элементы формы: ${elSummaries.join(", ")}`);
  }
  if (parsed.commands.length > 0) {
    const cmdSummaries = parsed.commands.slice(0, 25).map((c) => c.action ? `${c.name}->${c.action}` : c.name);
    lines.push(`// Команды формы: ${cmdSummaries.join(", ")}`);
  }
  return lines.join("\n").slice(0, maxChars);
}
function detectInlineFormAuditIssues(tokens) {
  const clean = tokens.filter((t) => t.type !== "COMMENT" /* COMMENT */);
  const serverMethods = /* @__PURE__ */ new Set();
  const procs = [];
  let pendingDir = "";
  for (let i = 0; i < clean.length; i++) {
    const tok = clean[i];
    if (tok.type === "DIRECTIVE" /* DIRECTIVE */) {
      const dirLow = tok.value.toLowerCase();
      if (/^&(?:наклиенте|насервере|насерверебезконтекста|наклиентенасервере|наклиентенасерверебезконтекста|atclient|atserver|atservernocontext|atclientatserver|atclientatservernocontext)$/i.test(dirLow)) {
        pendingDir = dirLow;
      } else if (clean[i + 1]?.value === "(") {
        let pDepth = 1;
        i += 2;
        while (i < clean.length && pDepth > 0) {
          if (clean[i].value === "(") pDepth++;
          else if (clean[i].value === ")") pDepth--;
          if (pDepth > 0) i++;
        }
      }
      continue;
    }
    const low = tok.value.toLowerCase();
    if (tok.type === "KEYWORD" /* KEYWORD */ && (low === "процедура" || low === "функция" || low === "procedure" || low === "function")) {
      const nameTok = clean[i + 1];
      const name = nameTok?.value || "";
      const nameLower = name.toLowerCase();
      if (name && /^&(?:насервере|насерверебезконтекста|atserver|atservernocontext)$/i.test(pendingDir)) {
        serverMethods.add(nameLower);
      }
      let endIdx = clean.length - 1;
      for (let j = i + 2; j < clean.length; j++) {
        const jLow = clean[j].value.toLowerCase();
        if (clean[j].type === "KEYWORD" /* KEYWORD */ && ["конецпроцедуры", "конецфункции", "endprocedure", "endfunction"].includes(jLow)) {
          endIdx = j;
          break;
        }
      }
      if (name) {
        procs.push({ name, nameLower, directive: pendingDir, startIdx: i, endIdx, startLine: tok.line });
      }
      pendingDir = "";
      continue;
    }
    if (tok.type !== "KEYWORD" /* KEYWORD */ || low !== "асинх" && low !== "async") {
      pendingDir = "";
    }
  }
  const issues = [];
  for (const proc of procs) {
    if (!/(?:приактивизациистроки|onactivaterow)$/i.test(proc.nameLower)) continue;
    if (proc.directive && !/^&(?:наклиенте|atclient)$/i.test(proc.directive)) continue;
    let usesIdleHandler = false;
    let serverCallLine = 0;
    let calledServerName = "";
    for (let k = proc.startIdx + 2; k < proc.endIdx; k++) {
      const vLow = clean[k].value.toLowerCase();
      if (vLow === "подключитьобработчикожидания" || vLow === "attachidlehandler") {
        usesIdleHandler = true;
        break;
      }
      if (!serverCallLine && clean[k].type === "IDENTIFIER" /* IDENTIFIER */ && clean[k + 1]?.value === "(") {
        const prevDot = clean[k - 1]?.value === ".";
        const receiverLow = prevDot ? (clean[k - 2]?.value || "").toLowerCase() : "";
        const isLocalServerCall = (!prevDot || receiverLow === "этаформа" || receiverLow === "thisform") && serverMethods.has(vLow);
        const isCommonServerModuleCall = prevDot && /(?:вызовсервера|servercall)$/i.test(receiverLow);
        if (isLocalServerCall || isCommonServerModuleCall) {
          serverCallLine = clean[k].line;
          calledServerName = prevDot ? `${clean[k - 2]?.value}.${clean[k].value}` : clean[k].value;
        }
      }
    }
    if (!usesIdleHandler && serverCallLine > 0) {
      issues.push({
        line: serverCallLine,
        rule: "ITS-FORM-002",
        severity: "warning",
        message: `В обработчике "${proc.name}" обнаружен прямой серверный вызов "${calledServerName}()".`,
        suggestion: "По стандарту ИТС отложите серверное чтение из ПриАктивизацииСтроки через ПодключитьОбработчикОжидания(..., 0.1, Ложь)."
      });
    }
  }
  return issues;
}
var FORM_STATE_SYMBOLS = [
  "объект",
  "этаформа",
  "элементы",
  "модифицированность",
  "параметры",
  "толькопросмотр",
  "команды",
  "заголовок",
  "условноеоформление",
  "реквизитформывзначение",
  "значениевреквизитформы",
  "данныеформывзначение",
  "значениевданныеформы",
  "поместитьвобъектформы",
  "thisobject",
  "thisform",
  "items",
  "modified",
  "parameters",
  "readonly",
  "commands",
  "title",
  "formattributetovalue",
  "valuetoformattribute",
  "formdatatovalue",
  "valuetoformdata"
];
var MANDATORY_SERVER_FORM_HANDLERS = /* @__PURE__ */ new Set([
  "присозданиинасервере",
  "oncreateatserver",
  "причтениинасервере",
  "onreadatserver",
  "передзаписьюнасервере",
  "beforewriteatserver",
  "призаписинасервере",
  "onwriteatserver",
  "послезаписинасервере",
  "afterwriteatserver",
  "обработкапроверкизаполнениянасервере",
  "fillcheckprocessingatserver",
  "призагрузкеданныхизнастроекнасервере",
  "onloaddatafromsettingsatserver",
  "присохраненииданныхвнастройкахнасервере",
  "onsavedatainsettingsatserver",
  "обработкаоповещения",
  "notificationprocessing"
]);
function inspectManagedForm(input) {
  let rawXml = input.formXml || "";
  if (!rawXml.trim() && input.formPath?.trim()) {
    const resolved = assertAllowedMcpPath(input.formPath, input.workspacePath?.trim() || void 0);
    const stats = fs2.statSync(resolved);
    if (!stats.isFile() || stats.size > MAX_FORM_XML_BYTES) {
      throw new Error("Файл управляемой формы недоступен или превышает 8 МБ.");
    }
    rawXml = fs2.readFileSync(resolved, "utf8");
  }
  const parsed = rawXml.trim() ? parseManagedFormXml(rawXml) : null;
  const moduleCode = input.moduleCode || "";
  if (!parsed && !moduleCode.trim()) {
    return {
      recognized: false,
      format: "unknown",
      attributesCount: 0,
      commandsCount: 0,
      elementsCount: 0,
      issuesCount: 1,
      issues: [{
        code: "FORM-STRUCT-001",
        severity: "error",
        message: "XML управляемой формы (<Form>) или текст модуля формы не переданы.",
        recommendation: "Передайте содержимое Form.xml/.form или путь formPath."
      }],
      contextSummary: "",
      report: "## Анализ Управляемой формы\nОшибка: XML формы не распознан."
    };
  }
  const issues = [];
  if (parsed) {
    for (const attr of parsed.attributes) {
      if (!attr.dynamicList) continue;
      if (attr.dynamicList.customQuery && !attr.dynamicList.mainTable) {
        issues.push({
          code: "ITS-FORM-001",
          severity: "warning",
          elementOrMethod: attr.name,
          message: `Динамический список "${attr.name}" использует произвольный запрос (CustomQuery=true) без заполненной основной таблицы (MainTable).`,
          recommendation: "Укажите ОсновнаяТаблица (MainTable), чтобы платформа корректно строила быстрое позиционирование, автонумерацию и чтение ключей."
        });
      }
      if (attr.dynamicList.queryText) {
        const qRes = QueryBuilder.inspectQuery(attr.dynamicList.queryText);
        for (const qi of qRes.issues) {
          issues.push({
            ...qi,
            elementOrMethod: attr.name,
            message: `[ДинСписок "${attr.name}"] ${qi.message}`
          });
        }
      }
    }
  }
  if (moduleCode.trim()) {
    const tokens = BSLTokenizer.tokenize(moduleCode);
    for (const fi of detectInlineFormAuditIssues(tokens)) {
      issues.push({
        code: fi.rule,
        severity: fi.severity,
        line: fi.line,
        message: fi.message,
        recommendation: fi.suggestion
      });
    }
    const formAttrNames = new Set((parsed?.attributes || []).map((a) => a.name.toLowerCase()));
    const methods = extractAllBslMethods(moduleCode);
    const contextServerMethods = new Set(
      methods.filter((m) => m.compilationDirective && /^&(?:НаСервере|AtServer)$/i.test(m.compilationDirective)).map((m) => m.name.toLowerCase())
    );
    for (const m of methods) {
      if (!m.compilationDirective || !/^&(?:НаСервере|AtServer)$/i.test(m.compilationDirective)) continue;
      if (MANDATORY_SERVER_FORM_HANDLERS.has(m.name.toLowerCase())) continue;
      const bodyLow = queryExecutable(m.bodyText).toLowerCase();
      const callsSiblingContextServer = [...contextServerMethods].some(
        (targetName) => targetName !== m.name.toLowerCase() && new RegExp(`(?<![\\w\\u0400-\\u04FF.])${targetName.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\s*\\(`, "i").test(bodyLow)
      );
      const usesFormState = callsSiblingContextServer || FORM_STATE_SYMBOLS.some((sym) => new RegExp(`(?<![\\w\\u0400-\\u04FF.])${sym}(?![\\w\\u0400-\\u04FF])`, "i").test(bodyLow)) || [...formAttrNames].some((attr) => attr !== "объект" && new RegExp(`(?<![\\w\\u0400-\\u04FF.])${attr.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}(?![\\w\\u0400-\\u04FF])`, "i").test(bodyLow));
      if (!usesFormState) {
        issues.push({
          code: "ITS-FORM-003",
          severity: "info",
          line: m.startLine,
          elementOrMethod: m.name,
          message: `Процедура/функция "${m.name}" помечена &НаСервере, но не обращается к контексту формы (ЭтаФорма/Объект/Элементы).`,
          recommendation: `Замените &НаСервере на &НаСервереБезКонтекста для уменьшения трафика сериализации формы (предварительно проверьте параметры).`
        });
      }
    }
  }
  const contextSummary = parsed ? formatFormContextForPrompt(parsed) : "";
  const reportLines = [
    "## Анализ Управляемой формы 1С",
    parsed ? `Формат: **${parsed.format}**, реквизитов: ${parsed.attributes.length}, элементов: ${parsed.elements.length}, команд: ${parsed.commands.length}.` : "Анализ выполнен только по BSL-коду модуля формы.",
    ""
  ];
  if (issues.length === 0) {
    reportLines.push("Критичных проблем в настройках динамических списков и директивах формы не найдено.");
  } else {
    issues.forEach((iss, i) => {
      const tag = iss.severity === "error" ? "[КРИТИЧНО]" : iss.severity === "warning" ? "[ВНИМАНИЕ]" : "[СОВЕТ]";
      reportLines.push(`${i + 1}. **${tag} ${iss.code}**${iss.line ? ` (стр. ${iss.line})` : ""}: ${iss.message}`);
      reportLines.push(`   - Рекомендация: ${iss.recommendation}`);
    });
  }
  return {
    recognized: Boolean(parsed || moduleCode.trim()),
    format: parsed?.format ?? "unknown",
    attributesCount: parsed?.attributes.length ?? 0,
    commandsCount: parsed?.commands.length ?? 0,
    elementsCount: parsed?.elements.length ?? 0,
    issuesCount: issues.length,
    issues,
    contextSummary,
    report: reportLines.join("\n")
  };
}

// src/standardsChecker.ts
var StandardsChecker = class {
  static auditCode(code, options = {}) {
    const issues = [];
    if (!withoutComments(code).trim()) return [{ line: 1, rule: "INPUT-EMPTY", severity: "info", message: "Нет исполняемого кода для проверки.", suggestion: "Вставьте модуль BSL или выделите фрагмент." }];
    const tokens = BSLTokenizer.tokenize(code);
    issues.push(...lexicalChecks(tokens));
    issues.push(...detectInlineFormAuditIssues(tokens));
    const bspSuggestions = BSPHelper.analyzeForBSPOptimization(code, tokens);
    for (const bsp of bspSuggestions) {
      issues.push({
        line: bsp.line || 1,
        rule: "ITS-BSP-001",
        severity: "info",
        message: `Рекомендуется использование модуля БСП "${bsp.moduleName}": ${bsp.explanation}`,
        suggestion: `Замените на: ${bsp.recommendedCall}`
      });
    }
    for (const source of querySources(code)) {
      for (const qIssue of QueryBuilder.inspectQuery(source.text).issues) {
        if (source.dynamic && qIssue.code === "QUERY-STRUCTURE") continue;
        issues.push({
          line: source.line + (qIssue.line || 1) - 1,
          rule: qIssue.code,
          severity: qIssue.severity,
          message: qIssue.message,
          suggestion: qIssue.recommendation
        });
      }
    }
    return applyAuditPolicy(issues, tokens, options);
  }
  static formatAuditReport(issues) {
    if (issues.length === 0) {
      return "Совпадений по реализованным локальным проверкам нет. Полнота ИТС, синтаксис и поведение требуют отдельной проверки.";
    }
    const lines = [
      `Найдено замечаний по стандартам ИТС: ${issues.length}
`
    ];
    for (const iss of issues) {
      let badge = "ℹ️ [Рекомендация]";
      if (iss.severity === "error") {
        badge = "🔴 [Критично]";
      } else if (iss.severity === "warning") {
        badge = "🟡 [Предупреждение]";
      }
      lines.push(`${badge} ${iss.rule} (стр. ${iss.line}): ${iss.message}`);
      lines.push(`   💡 Решение: ${iss.suggestion}
`);
    }
    return lines.join("\n");
  }
};

// src/extensionGenerator.ts
var CANONICAL_SIGNATURES = {
  "ОбработкаПроведения": { params: ["Отказ", "РежимПроведения"] },
  "ОбработкаУдаленияПроведения": { params: ["Отказ"] },
  "ОбработкаЗаполнения": { params: ["ДанныеЗаполнения", "СтандартнаяОбработка"] },
  "ОбработкаПроверкиЗаполнения": { params: ["Отказ", "ПроверяемыеРеквизиты"] },
  "ПриЗаписи": { params: ["Отказ"] },
  "ПриСозданииНаСервере": { params: ["Отказ", "СтандартнаяОбработка"], defaultDirective: "&НаСервере" },
  "ПриОткрытии": { params: ["Отказ"], defaultDirective: "&НаКлиенте" },
  "ПередЗакрытием": { params: ["Отказ", "ЗавершениеРаботы", "ТекстПредупреждения", "СтандартнаяОбработка"], defaultDirective: "&НаКлиенте" },
  "ПослеЗаписи": { params: ["ПараметрыЗаписи"], defaultDirective: "&НаКлиенте" },
  "ОбработкаОповещения": { params: ["ИмяСобытия", "Параметр", "Источник"], defaultDirective: "&НаКлиенте" }
};
var ExtensionGenerator = class {
  static analyzeUpgradeConflicts = analyzeCfeUpgradeConflicts;
  /**
   * Generates a scaffold; known-event inference is case insensitive and module scoped.
   */
  static generateInterceptor(options) {
    options = { ...options, targetMethod: identifier(options.targetMethod, "Перехватываемый метод") };
    if (!["МодульОбъекта", "МодульФормы", "ОбщийМодуль", "МодульМенеджера"].includes(options.moduleType)) throw new Error("Укажите поддерживаемый тип модуля.");
    if (options.directive === "ИзменениеИКонтроль") {
      return generateChangeAndValidateInterceptor({
        targetMethod: options.targetMethod,
        originalMethodCode: options.originalMethodCode,
        customLogic: options.customLogic,
        removeSnippet: options.removeSnippet,
        insertAfterSnippet: options.insertAfterSnippet,
        compilationDirective: options.compilationDirective
      });
    }
    if (!["Вместо", "Перед", "После"].includes(options.directive)) {
      throw new Error("Укажите поддерживаемую директиву расширения (&Вместо, &Перед, &После или &ИзменениеИКонтроль).");
    }
    const known = Object.entries(CANONICAL_SIGNATURES).find(([name]) => name.toLowerCase() === options.targetMethod.toLowerCase());
    const signature = known?.[1];
    const canonical = signature && (signature.defaultDirective ? options.moduleType === "МодульФормы" : options.moduleType === "МодульОбъекта") ? signature : void 0;
    let params = options.parameters;
    if ((!params || params.length === 0) && canonical) {
      params = canonical.params;
    }
    if (canonical && !!canonical.isFunction !== options.isFunction) throw new Error("Вид метода не соответствует сигнатуре события платформы.");
    const isFunc = options.directive === "Перед" || options.directive === "После" ? false : canonical ? !!canonical.isFunction : options.isFunction;
    const keyword = isFunc ? "Функция" : "Процедура";
    const endKeyword = isFunc ? "КонецФункции" : "КонецПроцедуры";
    const parsed = (params || []).map(methodParameter);
    if (new Set(parsed.map((p) => p.name.toLowerCase())).size !== parsed.length) throw new Error("Параметры не должны повторяться.");
    const paramsList = parsed.map((p) => p.declaration).join(", ");
    const callParams = parsed.map((p) => p.name).join(", ");
    const directiveName = `&${options.directive}("${options.targetMethod}")`;
    let compilationHeader = "";
    if (options.moduleType === "МодульФормы" || options.compilationDirective || canonical?.defaultDirective) {
      const comp = options.compilationDirective || canonical?.defaultDirective || "&НаСервере";
      if (!["&НаКлиенте", "&НаСервере", "&НаКлиентеНаСервереБезКонтекста", "&НаСервереБезКонтекста"].includes(comp)) throw new Error("Неизвестная директива компиляции.");
      compilationHeader = `${comp}
`;
    }
    let body = "";
    switch (options.directive) {
      case "Вместо":
        if (isFunc) {
          body = `    // Кастомная логика расширения перед вызовом типового метода
    ${options.customLogic || "// Дополнительная предобработка параметров"}

    // Вызов оригинальной типовой функции поставщика
    Результат = ПродолжитьВызов(${callParams});

    // Постобработка результата
    Возврат Результат;`;
        } else {
          body = `    // Кастомная логика расширения
    ${options.customLogic || "// Предварительные действия"}

    // Вызов оригинальной типовой процедуры поставщика
    ПродолжитьВызов(${callParams});

    // Постобработка`;
        }
        break;
      case "Перед":
        body = `    // Логика, выполняемая ДО вызова типового метода поставщика
    ${options.customLogic || "// Валидация входных данных или проверка прав"}
    // При необходимости прерывания типового выполнения:
    // Отказ = Истина;`;
        break;
      case "После":
        body = `    // Логика, выполняемая ПОСЛЕ успешного завершения типового метода
    ${options.customLogic || "// Регистрация события, отправка уведомления или запись дополнительных данных"}`;
        break;
    }
    return `// BSL-шаблон. Сверьте сигнатуру и контекст в Конфигураторе.
// &${options.directive} перехват для метода "${options.targetMethod}"
${compilationHeader}${directiveName}
${keyword} Расш_${options.targetMethod}(${paramsList})
${body}
${endKeyword}`;
  }
  /**
   * Generates a complete Managed Form extension handler with dynamic button injection.
   */
  static generateFormButtonExtension(buttonName, buttonTitle, commandName, parentName = "КоманднаяПанель") {
    buttonName = identifier(buttonName, "Имя кнопки");
    commandName = identifier(commandName, "Имя команды");
    parentName = identifier(parentName, "Имя командной панели");
    if (!buttonTitle?.trim()) throw new Error("Введите заголовок кнопки.");
    const title = bslString(buttonTitle);
    return `// Шаблон для модуля управляемой формы расширения.
// Укажите реальную командную панель и реализуйте обработчик команды.
&НаСервере
&После("ПриСозданииНаСервере")
Процедура Расш_ПриСозданииНаСервере(Отказ, СтандартнаяОбработка)
    РодительКнопки = Элементы.Найти("${parentName}");
    Если РодительКнопки = Неопределено Тогда
        ВызватьИсключение "Не найдена командная панель ${parentName}. Укажите её имя в шаблоне.";
    КонецЕсли;
    // 1. Создание команды формы в расширении
    КомандаФормы = Команды.Добавить("${commandName}");
    КомандаФормы.Действие = "Расш_${commandName}";
    КомандаФормы.Заголовок = ${title};
    КомандаФормы.Подсказка = ${title};

    // 2. Добавление кнопки в командную панель формы
    КнопкаФормы = Элементы.Добавить("${buttonName}", Тип("КнопкаФормы"), РодительКнопки);
    КнопкаФормы.ИмяКоманды = "${commandName}";
    КнопкаФормы.Вид = ВидКнопкиФормы.КнопкаКоманднойПанели;
КонецПроцедуры

&НаКлиенте
Процедура Расш_${commandName}(Команда)
    // Обработчик нажатия добавленной кнопки на клиенте
    // TODO: реализуйте действие команды.
    // Заголовок: ${buttonTitle.replace(/[\r\n]/g, " ")}
КонецПроцедуры`;
  }
  /**
   * Generates Posting handler extension with additional movements without modifying base config.
   */
  static generatePostingExtension(registerName) {
    return `&После("ОбработкаПроведения")
Процедура Расш_ОбработкаПроведения(Отказ, РежимПроведения)
    Если Отказ Тогда
        Возврат;
    КонецЕсли;

    // Формирование движений по дополнительному регистру расширения
    Движения.${registerName}.Записывать = Истина;
    
    Для Каждого СтрокаТЧ Из ЭтотОбъект.Товары Цикл
        Движение = Движения.${registerName}.ДобавитьРасход();
        Движение.Период = ЭтотОбъект.Дата;
        Движение.Номенклатура = СтрокаТЧ.Номенклатура;
        Движение.Количество = СтрокаТЧ.Количество;
    КонецЦикла;
КонецПроцедуры`;
  }
};

// src/bddGenerator.ts
var BDDGenerator = class {
  /**
   * Formats a Gherkin draft; callers must verify steps against their Vanessa library.
   */
  static generateFeature(options) {
    const lines = [];
    const singleLine = (value) => {
      if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) throw new Error("Имя или действие Gherkin должно занимать одну непустую строку.");
      return value.trim();
    };
    lines.push("# language: ru");
    lines.push("");
    lines.push(`Функционал: ${singleLine(options.featureName)}`);
    if (options.role) {
      lines.push(`  Как ${singleLine(options.role)}`);
    }
    if (options.objective) {
      lines.push(`  Я хочу ${singleLine(options.objective)}`);
    }
    if (options.businessValue) {
      lines.push(`  Чтобы ${singleLine(options.businessValue)}`);
    }
    lines.push("");
    lines.push("# Черновик: свяжите требования с реальными шагами установленной библиотеки Vanessa.");
    if (options.contextUser) lines.push(`# Пользователь: ${options.contextUser.replace(/[\r\n]/g, " ")}`);
    lines.push("");
    for (const scenario of options.scenarios) {
      lines.push(`  Сценарий: ${singleLine(scenario.name)}`);
      if (scenario.description) {
        for (const line of scenario.description.split(/\r?\n/)) lines.push(`    # ${line}`);
      }
      if (!scenario.steps.length) lines.push("    # TODO: добавьте предусловия, действия и проверку ожидаемого результата.");
      for (const step of scenario.steps) {
        if (!["Дано", "Когда", "Тогда", "И", "Но"].includes(step.keyword)) throw new Error("Неподдерживаемое ключевое слово шага Gherkin.");
        lines.push(`    ${step.keyword} ${singleLine(step.action)}`);
        if (step.table && step.table.length > 0) {
          const escapeCell = (v) => String(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "\\n");
          const headers = step.table[0].map((c) => escapeCell(c.name));
          lines.push(`      | ${headers.join(" | ")} |`);
          for (const row of step.table) {
            if (row.length !== headers.length || row.some((c, i) => c.name !== step.table[0][i].name)) throw new Error("Колонки таблицы Gherkin должны совпадать во всех строках.");
            const vals = row.map((c) => escapeCell(c.value));
            lines.push(`      | ${vals.join(" | ")} |`);
          }
        }
      }
      lines.push("");
    }
    return lines.join("\n");
  }
  /** Local scaffold uses only supplied names. It does not invent UI steps or test data. */
  static generateDocumentScenario(docName, tabularSection = "", registerName = "") {
    if (!docName?.trim()) throw new Error("Укажите проверяемый документ или требование.");
    const clean = (v) => v.replace(/[\r\n]/g, " ").trim();
    return {
      featureName: `Проверка ${clean(docName)}`,
      scenarios: [{
        name: `Поведение ${clean(docName)}`,
        description: [tabularSection && `Табличная часть: ${clean(tabularSection)}`, registerName && `Регистр: ${clean(registerName)}`].filter(Boolean).join("\n"),
        steps: []
      }]
    };
  }
  /** Preserve the complete requirement in a draft; AI generation is a separate explicit action. */
  static parseNaturalLanguageToFeature(prompt) {
    if (!prompt?.trim()) throw new Error("Опишите требование для сценария.");
    return this.generateFeature({
      featureName: "Проверка требования",
      scenarios: [{ name: "Ожидаемое поведение", description: prompt.trim(), steps: [] }]
    });
  }
};

// src/entities/bdd/model/steps.ts
function parseVanessaSteps(text2) {
  const steps = [];
  const keywords = { дано: "Дано", допустим: "Дано", когда: "Когда", тогда: "Тогда", и: "И", но: "Но", given: "Дано", when: "Когда", then: "Тогда", and: "И", but: "Но" };
  let headers;
  for (const [index, line] of text2.split(/\r?\n/).entries()) {
    const value = line.trim();
    if (!value || value.startsWith("#")) continue;
    const match = value.match(/^(Дано|Допустим|Когда|Тогда|И|Но|Given|When|Then|And|But)\s+(.+)$/i);
    if (match) {
      if (headers && !steps.at(-1)?.table?.length) throw new Error("Таблица шага содержит заголовок без строк данных.");
      steps.push({ keyword: keywords[match[1].toLowerCase()], action: match[2] });
      headers = void 0;
      continue;
    }
    if (value.startsWith("|") && value.endsWith("|") && steps.length) {
      const cells = [];
      let cell = "", escaped = false;
      for (const ch of value.slice(1, -1)) {
        if (escaped) {
          cell += ch === "n" ? "\n" : ["|", "\\"].includes(ch) ? ch : "\\" + ch;
          escaped = false;
        } else if (ch === "\\") escaped = true;
        else if (ch === "|") {
          cells.push(cell.trim());
          cell = "";
        } else cell += ch;
      }
      if (escaped) throw new Error(`Шаги Vanessa, строка ${index + 1}: незавершённое экранирование ячейки.`);
      cells.push(cell.trim());
      if (!headers) headers = cells;
      else {
        if (cells.length !== headers.length) throw new Error(`Шаги Vanessa, строка ${index + 1}: число ячеек не совпадает с заголовком.`);
        const row = headers.map((name, i) => ({ name, value: cells[i] }));
        (steps.at(-1).table ||= []).push(row);
      }
      continue;
    }
    throw new Error(`Шаги Vanessa, строка ${index + 1}: ожидается Дано, Когда, Тогда, И или таблица шага.`);
  }
  if (headers && !steps.at(-1)?.table?.length) throw new Error("Таблица шага содержит заголовок без строк данных.");
  return steps;
}

// src/metadataScanner.ts
var fs3 = __toESM(require("fs"));
var path2 = __toESM(require("path"));

// src/types.ts
var METADATA_KINDS = [
  "Справочник",
  "Документ",
  "РегистрНакопления",
  "РегистрСведений",
  "РегистрБухгалтерии",
  "РегистрРасчета",
  "ПланСчетов",
  "ПланВидовХарактеристик",
  "ПланВидовРасчета",
  "ПланОбмена",
  "Перечисление",
  "ОбщийМодуль",
  "ОпределяемыйТип",
  "Константа",
  "Отчет",
  "Обработка",
  "ЖурналДокументов",
  "БизнесПроцесс",
  "Задача",
  "HTTPСервис",
  "WebСервис",
  "ПодпискаНаСобытие",
  "РегламентноеЗадание",
  "ОбщийРеквизит",
  "ФункциональнаяОпция",
  "Роль"
];

// src/entities/project-context/model/contextEpoch.ts
var globalEpoch = 0;
var epochs = /* @__PURE__ */ new Map();
function projectContextEpoch(root) {
  return `${globalEpoch}:${epochs.get(root) || 0}`;
}

// src/shared/bsl/moduleContext.ts
function maskNonCode(source) {
  const text2 = withoutComments(source);
  let quoted = false, output = "";
  for (let i = 0; i < text2.length; i++) {
    if (text2[i] === '"') {
      output += " ";
      if (quoted && text2[i + 1] === '"') {
        output += " ";
        i++;
      } else quoted = !quoted;
    } else output += quoted && !/[\r\n]/.test(text2[i]) ? " " : text2[i];
  }
  return output;
}
function exportedSignatures(source, cap) {
  if (cap <= 0) return [];
  const text2 = maskNonCode(source), output = [];
  const declaration = /(?:^|[\s;])(?:(?:Асинх|Async)\s+)?(?:Процедура|Функция|Procedure|Function)\s+([A-Za-zА-Яа-яЁё_][A-Za-zА-Яа-яЁё_0-9]*)\s*\(([^)]*)\)\s*(?:Экспорт|Export)(?=\s|$)/gi;
  for (const match of text2.matchAll(declaration)) {
    const start = match.index + match[0].indexOf("(") + 1;
    const end = match.index + match[0].lastIndexOf(")");
    const params = withoutComments(source.slice(start, end)).trim().replace(/\s+/g, " ");
    output.push(`${match[1]}(${params})`);
    if (output.length >= cap) break;
  }
  return output;
}

// src/features/project-context/metadataRag.ts
var TOKEN_STOPWORDS = /* @__PURE__ */ new Set([
  "для",
  "или",
  "как",
  "при",
  "без",
  "под",
  "над",
  "что",
  "это",
  "все",
  "или",
  "если",
  "тогда",
  "иначе",
  "цикл",
  "пока",
  "новый",
  "возврат",
  "значение",
  "функция",
  "процедура",
  "конец",
  "запрос",
  "выбрать",
  "из",
  "где",
  "по",
  "левое",
  "соединение",
  "поместить",
  "таблица",
  "the",
  "for",
  "and",
  "with",
  "from",
  "select",
  "where",
  "left",
  "join",
  "new",
  "return"
]);
function stemRussianToken(token) {
  const clean = token.toLowerCase();
  if (clean.length < 4 || !/[а-яё]/i.test(clean)) return clean;
  return clean.replace(/(?:ами|ями|ого|его|ому|ему|ыми|ими|иев|иях|иям|ов|ев|ей|ам|ям|ах|ях|ом|ем|ую|юю|ая|яя|ое|ее|ые|ие|ий|ый|а|я|ы|и|у|ю|е|о)$/, (suffix, offset) => offset >= 3 ? "" : suffix);
}
function splitIdentifierTerms(text2) {
  if (!text2) return [];
  const expanded = text2.replace(/([а-яёa-z])([А-ЯЁA-Z])/g, "$1 $2").replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, "$1 $2");
  const tokens = expanded.toLowerCase().match(/[а-яёa-z0-9_]{3,}/g) || [];
  const expandedWithStems = [];
  for (const tok of tokens) {
    if (TOKEN_STOPWORDS.has(tok)) continue;
    expandedWithStems.push(tok);
    const st = stemRussianToken(tok);
    if (st.length >= 3 && st !== tok && !TOKEN_STOPWORDS.has(st)) {
      expandedWithStems.push(st);
    }
  }
  return [...new Set(expandedWithStems)];
}
var PLURAL_MANAGER_TO_SINGULAR = {
  "справочники": "справочник",
  "документы": "документ",
  "регистрынакопления": "регистрнакопления",
  "регистрысведений": "регистрсведений",
  "регистрыбухгалтерии": "регистрбухгалтерии",
  "регистрырасчета": "регистррасчета",
  "перечисления": "перечисление",
  "планысчетов": "плансчетов",
  "планывидовхарактеристик": "планвидовхарактеристик",
  "планывидоврасчета": "планвидоврасчета",
  "планыобмена": "планобмена",
  "общиемодули": "общиймодуль",
  "catalogs": "справочник",
  "documents": "документ",
  "enums": "перечисление"
};
function normalizeObjectRefTargets(refs) {
  const names = /* @__PURE__ */ new Set();
  for (const ref of refs) {
    const clean = String(ref || "").trim();
    if (!clean) continue;
    const parts = clean.split(".").filter(Boolean);
    for (const part of parts) {
      names.add(part.toLowerCase());
    }
    if (parts.length >= 2) {
      const p0Low = parts[0].toLowerCase();
      const singular = PLURAL_MANAGER_TO_SINGULAR[p0Low] || p0Low;
      names.add(`${p0Low}.${parts[1]}`.toLowerCase());
      names.add(`${singular}.${parts[1]}`.toLowerCase());
    }
  }
  return names;
}
function extractTypeTargets(typeStr) {
  if (!typeStr) return [];
  const targets = [];
  for (const m of typeStr.matchAll(/(?:CatalogRef|DocumentRef|EnumRef|ChartOfCharacteristicTypesRef|ChartOfAccountsRef|ChartOfCalculationTypesRef|ExchangePlanRef|BusinessProcessRef|TaskRef|CatalogObject|DocumentObject|DefinedType|СправочникСсылка|ДокументСсылка|ПеречислениеСсылка|ПланВидовХарактеристикСсылка|ПланСчетовСсылка|ПланВидовРасчетаСсылка|ПланОбменаСсылка|БизнесПроцессСсылка|ЗадачаСсылка|ОпределяемыйТип)\.([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*)/gi)) {
    if (m[1]) targets.push(m[1].toLowerCase());
  }
  return targets;
}
function hasBoundaryMatch(haystackLower, needleLower) {
  if (!needleLower || needleLower.length < 4) return false;
  const esc = needleLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^а-яёa-z0-9_])${esc}(?=$|[^а-яёa-z0-9_])`, "i").test(haystackLower);
}
function formatObjectDetail(obj) {
  const parts = [];
  if (obj.extensionName || obj.belonging === "Adopted") {
    const prefix = obj.extensionName ? `CFE:${obj.extensionName}` : "CFE";
    parts.push(`[${prefix}${obj.belonging === "Adopted" ? "/Adopted" : ""}]`);
  }
  if (obj.synonym && obj.synonym.toLowerCase() !== obj.name.toLowerCase()) {
    parts.push(`"${obj.synonym}"`);
  }
  if (obj.registerType) {
    parts.push(`[${obj.registerType}]`);
  }
  if (obj.periodicity) {
    parts.push(`[Периодичность: ${obj.periodicity}]`);
  }
  if (obj.moduleFlags) {
    const flags = [];
    if (obj.moduleFlags.server) flags.push("Сервер");
    if (obj.moduleFlags.client) flags.push("Клиент");
    if (obj.moduleFlags.serverCall) flags.push("ВызовСервера");
    if (obj.moduleFlags.privileged) flags.push("Привилегированный");
    if (obj.moduleFlags.returnValuesReuse && obj.moduleFlags.returnValuesReuse !== "DontUse") {
      flags.push(`ПовтИсп:${obj.moduleFlags.returnValuesReuse}`);
    }
    if (flags.length > 0) parts.push(`[${flags.join(", ")}]`);
  }
  if (obj.definedType) {
    parts.push(`Тип: ${obj.definedType}`);
  }
  if (obj.eventHandler) {
    parts.push(`Обработчик: ${obj.eventHandler}`);
  }
  if (obj.enumValues?.length) {
    parts.push(`Значения: ${obj.enumValues.slice(0, 25).join(", ")}`);
  }
  if (obj.exportedMethods?.length) {
    parts.push(`Экспорт: ${obj.exportedMethods.slice(0, 12).join(", ")}`);
  }
  if (obj.tabularSections?.length) {
    const ts = obj.tabularSections.slice(0, 10).map((t) => `${t.name}[${t.fields.slice(0, 20).map((f) => formatFieldCompact(f)).join(", ")}]`).join(", ");
    parts.push(`Табличные части: ${ts}`);
  }
  if (obj.fields?.length) {
    parts.push(`Поля: ${obj.fields.slice(0, 30).map((f) => formatFieldCompact(f)).join(", ")}`);
  }
  return parts.length > 0 ? `${obj.kind}.${obj.name} (${parts.join("; ")})` : `${obj.kind}.${obj.name}`;
}
function formatFieldCompact(f) {
  const idx = f.indexing === "IndexWithAdditionalOrder" ? "[Инд+]" : f.indexing === "Index" ? "[Инд]" : "";
  const typ = f.type ? `:${f.type.replace(/cfg:|v8:|xs:/gi, "")}` : "";
  return `${f.name}${idx}${typ}`;
}
function selectRelevantMetadata(metadata, query = {}) {
  const objects = metadata.objects;
  if (objects.length === 0) {
    return { primary: [], secondary: [], totalMatched: 0 };
  }
  const refTargets = normalizeObjectRefTargets([
    ...query.referencedMetadata || [],
    ...query.moduleIdentity ? [query.moduleIdentity] : []
  ]);
  const promptTerms = splitIdentifierTerms(query.intent || "");
  const codeTerms = splitIdentifierTerms(query.codeWindow || "");
  const allTerms = /* @__PURE__ */ new Set([...promptTerms, ...codeTerms]);
  const rawCombinedLower = `${query.intent || ""}
${query.codeWindow || ""}`.toLowerCase();
  const scores = /* @__PURE__ */ new Map();
  const hopTargets = /* @__PURE__ */ new Set();
  for (const obj of objects) {
    let score = 0;
    const nameLower = obj.name.toLowerCase();
    const kindNameLower = `${obj.kind}.${obj.name}`.toLowerCase();
    const synLower = (obj.synonym || "").toLowerCase();
    if (refTargets.has(kindNameLower) || refTargets.has(nameLower) && !kindNameLower.includes("отчет.") && !kindNameLower.includes("обработка.")) {
      score += 120;
    } else if (refTargets.has(nameLower)) {
      score += 45;
    }
    if (hasBoundaryMatch(rawCombinedLower, nameLower)) {
      score += 75;
    }
    if (synLower && hasBoundaryMatch(rawCombinedLower, synLower)) {
      score += 60;
    }
    if (obj.kind === "ОбщийМодуль") {
      if (obj.exportedMethods?.some((m) => {
        const methodName = m.split("(")[0].toLowerCase();
        return hasBoundaryMatch(rawCombinedLower, methodName);
      })) {
        score += 90;
      }
    }
    const objTerms = splitIdentifierTerms(`${obj.name} ${obj.synonym || ""}`);
    for (const term of objTerms) {
      if (allTerms.has(term)) {
        score += promptTerms.includes(term) ? 30 : 18;
      }
    }
    for (const field of obj.fields || []) {
      if (allTerms.has(field.name.toLowerCase()) || allTerms.has(stemRussianToken(field.name))) {
        score += 12;
      }
    }
    for (const ts of obj.tabularSections || []) {
      if (allTerms.has(ts.name.toLowerCase()) || allTerms.has(stemRussianToken(ts.name))) {
        score += 14;
      }
    }
    scores.set(obj, score);
  }
  for (const obj of objects) {
    if ((scores.get(obj) || 0) < 30) continue;
    for (const field of obj.fields || []) {
      for (const target of extractTypeTargets(field.type)) {
        hopTargets.add(target);
      }
    }
    for (const ts of obj.tabularSections || []) {
      for (const tf of ts.fields) {
        for (const target of extractTypeTargets(tf.type)) {
          hopTargets.add(target);
        }
      }
    }
    for (const target of extractTypeTargets(obj.definedType)) {
      hopTargets.add(target);
    }
  }
  if (hopTargets.size > 0) {
    for (const obj of objects) {
      if (hopTargets.has(obj.name.toLowerCase())) {
        scores.set(obj, (scores.get(obj) || 0) + 45);
      }
    }
  }
  const maxPrimary = query.maxFullObjects ?? 28;
  const ranked = [...objects].sort((a, b) => {
    const diff = (scores.get(b) || 0) - (scores.get(a) || 0);
    if (diff !== 0) return diff;
    if (a.kind === "ОбщийМодуль" !== (b.kind === "ОбщийМодуль")) {
      return a.kind === "ОбщийМодуль" ? -1 : 1;
    }
    return a.name.localeCompare(b.name, "ru");
  });
  const positiveRanked = ranked.filter((o) => (scores.get(o) || 0) > 0);
  const positiveCount = positiveRanked.length;
  const primary = positiveCount > 0 ? positiveRanked.slice(0, maxPrimary) : ranked.slice(0, maxPrimary);
  const primarySet = new Set(primary);
  const secondary = ranked.filter((o) => !primarySet.has(o));
  return { primary, secondary, totalMatched: positiveCount };
}
function formatRelevantMetadataForPrompt(metadata, query = {}, budgetChars = 24e3) {
  if (metadata.isDemoFallback || metadata.objects.length === 0) {
    return "// Метаданные конфигурации недоступны. Имена объектов и полей требуется уточнить у пользователя.";
  }
  const { primary, secondary } = selectRelevantMetadata(metadata, query);
  const lines = [
    `// Метаданные конфигурации 1С "${metadata.name.replace(/[\r\n]/g, " ")}" (${metadata.objects.length} объектов):`
  ];
  let used = lines[0].length + 1;
  const appendLine = (line) => {
    if (used + line.length + 1 > budgetChars) return false;
    lines.push(line);
    used += line.length + 1;
    return true;
  };
  for (const obj of primary) {
    const line = `// ${formatObjectDetail(obj)}`;
    if (!appendLine(line)) {
      const fallbackCompact = `// ${obj.kind}.${obj.name}`;
      if (!appendLine(fallbackCompact)) break;
    }
  }
  if (secondary.length > 0 && used + 64 < budgetChars) {
    const groupedNames = {};
    for (const obj of secondary) {
      if (!groupedNames[obj.kind]) groupedNames[obj.kind] = [];
      groupedNames[obj.kind].push(obj.name);
    }
    appendLine("// Прочие объекты конфигурации (справочно):");
    for (const [kind, names] of Object.entries(groupedNames)) {
      const sample = names.slice(0, 40).join(", ");
      const extra = names.length > 40 ? ` (+${names.length - 40})` : "";
      if (!appendLine(`// ${kind}: ${sample}${extra}`)) break;
    }
  }
  return lines.join("\n");
}

// src/shared/lib/sha256.ts
var import_node_crypto = require("node:crypto");
var TEXT_HASH_ENCODING = "utf16le";
function sha256Text(value) {
  return (0, import_node_crypto.createHash)("sha256").update(value, TEXT_HASH_ENCODING).digest("hex");
}

// src/metadataScanner.ts
var MAX_XML_BYTES = 16 * 1024 * 1024;
var MAX_JSON_BYTES = 32 * 1024 * 1024;
var MAX_BSL_MODULE_BYTES = 4 * 1024 * 1024;
var ASYNC_SCAN_CONCURRENCY = 24;
var FOLDER_TO_KIND = {
  catalogs: "Справочник",
  "справочники": "Справочник",
  documents: "Документ",
  "документы": "Документ",
  accumulationregisters: "РегистрНакопления",
  "регистрынакопления": "РегистрНакопления",
  informationregisters: "РегистрСведений",
  "регистрысведений": "РегистрСведений",
  accountingregisters: "РегистрБухгалтерии",
  "регистрыбухгалтерии": "РегистрБухгалтерии",
  calculationregisters: "РегистрРасчета",
  "регистрырасчета": "РегистрРасчета",
  chartsofaccounts: "ПланСчетов",
  "планысчетов": "ПланСчетов",
  chartsofcharacteristictypes: "ПланВидовХарактеристик",
  "планывидовхарактеристик": "ПланВидовХарактеристик",
  chartsofcalculationtypes: "ПланВидовРасчета",
  "планывидоврасчета": "ПланВидовРасчета",
  exchangeplans: "ПланОбмена",
  "планыобмена": "ПланОбмена",
  enums: "Перечисление",
  "перечисления": "Перечисление",
  commonmodules: "ОбщийМодуль",
  "общиемодули": "ОбщийМодуль",
  definedtypes: "ОпределяемыйТип",
  "определяемыетипы": "ОпределяемыйТип",
  constants: "Константа",
  "константы": "Константа",
  reports: "Отчет",
  "отчеты": "Отчет",
  dataprocessors: "Обработка",
  "обработки": "Обработка",
  documentjournals: "ЖурналДокументов",
  "журналыдокументов": "ЖурналДокументов",
  businessprocesses: "БизнесПроцесс",
  "бизнеспроцессы": "БизнесПроцесс",
  tasks: "Задача",
  "задачи": "Задача",
  httpservices: "HTTPСервис",
  "httpсервисы": "HTTPСервис",
  webservices: "WebСервис",
  "webсервисы": "WebСервис",
  eventsubscriptions: "ПодпискаНаСобытие",
  "подпискинасобытия": "ПодпискаНаСобытие",
  scheduledjobs: "РегламентноеЗадание",
  "регламентныезадания": "РегламентноеЗадание",
  commonattributes: "ОбщийРеквизит",
  "общиереквизиты": "ОбщийРеквизит",
  functionaloptions: "ФункциональнаяОпция",
  "функциональныеопции": "ФункциональнаяОпция",
  roles: "Роль",
  "роли": "Роль"
};
var VALID_KINDS_SET = new Set(METADATA_KINDS);
async function mapWithConcurrency(items, limit, fn) {
  if (items.length === 0) return [];
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}
var MetadataScanner = class {
  static cache = /* @__PURE__ */ new Map();
  static inFlight = /* @__PURE__ */ new Map();
  static clearGeneration = 0;
  static cachedRefs = /* @__PURE__ */ new WeakSet();
  static formattedPromptCache = /* @__PURE__ */ new WeakMap();
  static diskCacheDir;
  /** Configure persistent disk metadata cache directory (e.g. VS Code `globalStorageUri.fsPath`). */
  static setDiskCacheDirectory(dirPath) {
    if (!dirPath || !dirPath.trim()) {
      this.diskCacheDir = void 0;
      return;
    }
    this.assertSafePathInput(dirPath);
    this.diskCacheDir = path2.resolve(dirPath.trim());
  }
  static diskCacheFileForRoot(realRoot) {
    if (!this.diskCacheDir || !realRoot) return void 0;
    return path2.join(this.diskCacheDir, `${sha256Text(realRoot)}.json`);
  }
  static readDiskCache(realRoot, revision, epoch) {
    const cacheFile = this.diskCacheFileForRoot(realRoot);
    if (!cacheFile) return void 0;
    try {
      const lstat = fs3.lstatSync(cacheFile);
      if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size > MAX_JSON_BYTES) return void 0;
      const parsed = JSON.parse(fs3.readFileSync(cacheFile, "utf8"));
      if (!parsed || typeof parsed !== "object" || parsed.schemaVersion !== 1 || parsed.realRoot !== realRoot || parsed.revision !== revision || parsed.epoch !== epoch || !parsed.metadata || typeof parsed.metadata !== "object" || !Array.isArray(parsed.metadata.objects)) {
        return void 0;
      }
      return this.freezeAndTrack({
        name: String(parsed.metadata.name || "Конфигурация 1С"),
        version: String(parsed.metadata.version || ""),
        objects: parsed.metadata.objects,
        isDemoFallback: false,
        sourcePath: realRoot
      });
    } catch {
      return void 0;
    }
  }
  static writeDiskCache(realRoot, revision, epoch, metadata) {
    const cacheFile = this.diskCacheFileForRoot(realRoot);
    if (!cacheFile || metadata.isDemoFallback) return;
    try {
      fs3.mkdirSync(this.diskCacheDir, { recursive: true, mode: 448 });
      const tmpFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify({
        schemaVersion: 1,
        realRoot,
        revision,
        epoch,
        savedAt: Date.now(),
        metadata: {
          name: metadata.name,
          version: metadata.version,
          objects: metadata.objects
        }
      });
      fs3.writeFileSync(tmpFile, payload, { encoding: "utf8", mode: 384 });
      fs3.renameSync(tmpFile, cacheFile);
    } catch {
    }
  }
  static assertSafePathInput(rawPath) {
    if (rawPath.includes("\0")) {
      throw new Error("Доступ запрещён Path-Jail: путь содержит недопустимый нулевой символ.");
    }
    const trimmed = rawPath.trim();
    if (/^(?:\\\\|\/\/)/.test(trimmed)) {
      throw new Error("Доступ запрещён Path-Jail: сетевые UNC-пути заблокированы.");
    }
  }
  static isPathInside(parentReal, childReal) {
    const rel = path2.relative(parentReal, childReal);
    return rel === "" || !path2.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path2.sep) && !rel.startsWith("../") && !rel.startsWith("..\\");
  }
  static realpathNativeSync(targetPath) {
    return typeof fs3.realpathSync.native === "function" ? fs3.realpathSync.native(targetPath) : fs3.realpathSync(targetPath);
  }
  static resolveClosestRealPath(targetPath) {
    let current = path2.resolve(targetPath);
    const missingSegments = [];
    while (true) {
      try {
        fs3.lstatSync(current);
        const realExisting = this.realpathNativeSync(current);
        return missingSegments.length > 0 ? path2.join(realExisting, ...missingSegments.reverse()) : realExisting;
      } catch {
        const parent = path2.dirname(current);
        if (parent === current) {
          return targetPath;
        }
        missingSegments.push(path2.basename(current));
        current = parent;
      }
    }
  }
  static resolveJailedRoot(rootPath) {
    if (!rootPath || !rootPath.trim()) {
      return { realRoot: "", exists: false };
    }
    this.assertSafePathInput(rootPath);
    const resolved = path2.resolve(rootPath);
    const allowedEnv = process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim();
    if (allowedEnv) {
      this.assertSafePathInput(allowedEnv);
      const allowedResolved = path2.resolve(allowedEnv);
      let allowedReal;
      try {
        fs3.lstatSync(allowedResolved);
        allowedReal = this.realpathNativeSync(allowedResolved);
      } catch {
        throw new Error("Доступ запрещён Path-Jail: MCP_ALLOWED_WORKSPACE_ROOT недоступен.");
      }
      let candidateReal;
      try {
        fs3.lstatSync(resolved);
        candidateReal = this.realpathNativeSync(resolved);
      } catch {
        candidateReal = this.resolveClosestRealPath(resolved);
      }
      if (!this.isPathInside(allowedReal, candidateReal)) {
        throw new Error("Доступ запрещён Path-Jail: путь находится за пределами MCP_ALLOWED_WORKSPACE_ROOT.");
      }
    }
    let rootLstat;
    try {
      rootLstat = fs3.lstatSync(resolved);
    } catch {
      return { realRoot: resolved, exists: false };
    }
    const realRoot = this.realpathNativeSync(resolved);
    const targetStats = rootLstat.isSymbolicLink() ? fs3.lstatSync(realRoot) : rootLstat;
    if (!targetStats.isDirectory()) {
      return { realRoot, exists: false };
    }
    return { realRoot, exists: true };
  }
  static safeStatInJail(candidatePath, realRoot) {
    try {
      const lstat = fs3.lstatSync(candidatePath);
      const realPath = this.realpathNativeSync(candidatePath);
      if (!this.isPathInside(realRoot, realPath)) {
        return null;
      }
      const stats = lstat.isSymbolicLink() ? fs3.lstatSync(realPath) : lstat;
      return { realPath, stats };
    } catch {
      return null;
    }
  }
  static async safeStatInJailAsync(candidatePath, realRoot) {
    try {
      const lstat = await fs3.promises.lstat(candidatePath);
      const realPath = await fs3.promises.realpath(candidatePath);
      if (!this.isPathInside(realRoot, realPath)) {
        return null;
      }
      const stats = lstat.isSymbolicLink() ? await fs3.promises.lstat(realPath) : lstat;
      return { realPath, stats };
    } catch {
      return null;
    }
  }
  static sourceRevisionForRealRoot(realRoot) {
    const fileCandidates = [
      "metadata.json",
      "Configuration.xml",
      "src/cf/Configuration.xml",
      "src/Configuration/Configuration.mdo",
      "src/Configuration.mdo",
      "cf/Configuration.xml"
    ];
    const fileParts = fileCandidates.map((relative5) => {
      const entry = this.safeStatInJail(path2.join(realRoot, relative5), realRoot);
      if (!entry || !entry.stats.isFile()) return `${relative5}:missing`;
      return `${relative5}:${entry.stats.mtimeMs}:${entry.stats.size}`;
    });
    const dirBase = ["src/cf", "cf", "src", ""].find((sub) => {
      const p = sub ? path2.join(realRoot, sub) : realRoot;
      return ["Catalogs", "Documents", "CommonModules", "Enums"].some((k) => {
        const e = this.safeStatInJail(path2.join(p, k), realRoot);
        return Boolean(e && e.stats.isDirectory());
      });
    });
    if (dirBase !== void 0) {
      for (const subFolder of ["Catalogs", "Documents", "CommonModules", "AccumulationRegisters", "InformationRegisters", "AccountingRegisters", "DefinedTypes"]) {
        const rel = dirBase ? path2.join(dirBase, subFolder) : subFolder;
        const entry = this.safeStatInJail(path2.join(realRoot, rel), realRoot);
        if (entry && entry.stats.isDirectory()) {
          fileParts.push(`${subFolder}:${entry.stats.mtimeMs}`);
        }
      }
    }
    return fileParts.join("|");
  }
  static freezeAndTrack(metadata) {
    Object.freeze(metadata.objects);
    const frozen = Object.freeze(metadata);
    this.cachedRefs.add(frozen);
    return frozen;
  }
  static sourceRevision(rootPath) {
    if (!rootPath) return "";
    try {
      const resolved = this.resolveJailedRoot(rootPath);
      if (!resolved.exists || !resolved.realRoot) return "";
      return this.sourceRevisionForRealRoot(resolved.realRoot);
    } catch {
      return "";
    }
  }
  static classifyWatchedPath(filePath) {
    const norm = filePath.replace(/\\/g, "/").toLowerCase();
    if (norm.includes("/node_modules/") || norm.includes("/.git/") || norm.includes("/forms/") || norm.includes("/формы/") || norm.includes("/templates/") || norm.includes("/макеты/") || norm.includes("/help/") || norm.includes("/справка/") || norm.includes("/commands/") || norm.endsWith("/configdumpinfo.xml") || norm.endsWith("/rights.xml") || norm.endsWith("/rights.rights") || norm.endsWith("/commandinterface.xml") || norm.endsWith("/form.xml") || norm.endsWith("/form.form") || norm.endsWith("/help.html")) {
      return "ignore";
    }
    if (/(?:\/commonmodules\/|\/общиемодули\/)[^/]+\/(?:ext\/)?module\.bsl$/i.test(norm)) {
      return "common-module-bsl";
    }
    if (norm.endsWith("/metadata.json") || norm.endsWith(".xml") || norm.endsWith(".mdo")) {
      return "metadata-schema";
    }
    return "ignore";
  }
  static invalidatePath(rootPath, filePath) {
    if (this.classifyWatchedPath(filePath) === "ignore") {
      return false;
    }
    this.clearCache(rootPath);
    return true;
  }
  static async scanWorkspace(rootPath) {
    const { realRoot, exists } = this.resolveJailedRoot(rootPath);
    const revision = exists && realRoot ? this.sourceRevisionForRealRoot(realRoot) : "";
    const epoch = realRoot ? `${projectContextEpoch(realRoot)}|${projectContextEpoch(path2.resolve(rootPath))}` : "";
    const cached = this.cache.get(realRoot);
    if (cached && cached.revision === revision && cached.epoch === epoch) {
      return cached.metadata;
    }
    this.cache.delete(realRoot);
    if (realRoot && exists && revision) {
      const diskCached = this.readDiskCache(realRoot, revision, epoch);
      if (diskCached) {
        this.cache.set(realRoot, { revision, epoch, metadata: diskCached });
        return diskCached;
      }
    }
    const inFlightKey = `${realRoot}|${revision}|${epoch}`;
    const existingScan = this.inFlight.get(inFlightKey);
    if (existingScan) {
      return existingScan;
    }
    const generation = this.clearGeneration;
    const scanPromise = (async () => {
      const objects = [];
      let configName = "Конфигурация 1С";
      const configVersion = "";
      if (realRoot && exists) {
        const jsonEntry = await this.safeStatInJailAsync(path2.join(realRoot, "metadata.json"), realRoot);
        if (jsonEntry && jsonEntry.stats.isFile()) {
          const imported = this.freezeAndTrack(
            await this.readJsonMetadataAsync(jsonEntry.realPath, realRoot, jsonEntry.stats.size)
          );
          if (this.clearGeneration === generation) {
            this.cache.set(realRoot, { revision, epoch, metadata: imported });
          }
          return imported;
        }
        const configNameDetected = await this.detectConfigurationNameAsync(realRoot);
        if (configNameDetected) {
          configName = configNameDetected;
        }
        const candidates = [
          path2.join(realRoot, "src", "cf"),
          path2.join(realRoot, "src"),
          path2.join(realRoot, "cf"),
          realRoot
        ];
        const visitedDirs = /* @__PURE__ */ new Set();
        const seenKeys = /* @__PURE__ */ new Set();
        for (const dir of candidates) {
          const dirEntry = await this.safeStatInJailAsync(dir, realRoot);
          if (dirEntry && dirEntry.stats.isDirectory()) {
            await this.findMetadataInDirAsync(dirEntry.realPath, realRoot, objects, visitedDirs, seenKeys);
          }
        }
        const cfeRoots = [
          path2.join(realRoot, "src", "cfe"),
          path2.join(realRoot, "cfe"),
          path2.join(realRoot, "Extensions"),
          path2.join(realRoot, "Расширения")
        ];
        for (const cfeContainer of cfeRoots) {
          const cfeContainerEntry = await this.safeStatInJailAsync(cfeContainer, realRoot);
          if (!cfeContainerEntry || !cfeContainerEntry.stats.isDirectory()) continue;
          try {
            const extDirs = await fs3.promises.readdir(cfeContainerEntry.realPath);
            for (const extName of extDirs) {
              const extEntry = await this.safeStatInJailAsync(path2.join(cfeContainerEntry.realPath, extName), realRoot);
              if (extEntry && extEntry.stats.isDirectory()) {
                await this.findMetadataInDirAsync(extEntry.realPath, realRoot, objects, visitedDirs, seenKeys, extName);
              }
            }
          } catch {
          }
        }
      }
      const result = this.freezeAndTrack({
        name: configName,
        version: configVersion,
        objects,
        isDemoFallback: false,
        sourcePath: realRoot
      });
      if (this.clearGeneration === generation) {
        this.cache.set(realRoot, { revision, epoch, metadata: result });
        if (realRoot && exists && result.objects.length > 0) {
          this.writeDiskCache(realRoot, revision, epoch, result);
        }
      }
      return result;
    })();
    this.inFlight.set(inFlightKey, scanPromise);
    try {
      return await scanPromise;
    } finally {
      if (this.inFlight.get(inFlightKey) === scanPromise) {
        this.inFlight.delete(inFlightKey);
      }
    }
  }
  static normalizeFieldRole(raw) {
    if (typeof raw !== "string") return void 0;
    switch (raw.trim().toLowerCase()) {
      case "attribute":
      case "реквизит":
        return "attribute";
      case "dimension":
      case "измерение":
        return "dimension";
      case "resource":
      case "ресурс":
        return "resource";
      case "accountingflag":
      case "признакучета":
        return "accountingFlag";
      case "extdimensionaccountingflag":
      case "признакучетасубконто":
        return "extDimensionAccountingFlag";
      default:
        return void 0;
    }
  }
  static async readJsonMetadataAsync(file, root, sizeBytes) {
    const fileSize = sizeBytes ?? (await fs3.promises.lstat(file)).size;
    if (fileSize > MAX_JSON_BYTES) throw new Error("metadata.json превышает 32 МБ. Разделите выгрузку.");
    const rawText = await fs3.promises.readFile(file, "utf8");
    let input;
    try {
      input = JSON.parse(rawText.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("metadata.json: неверный JSON. Исправьте файл и повторите сканирование.");
    }
    if (!input || !Array.isArray(input.objects)) throw new Error("metadata.json должен содержать массив objects.");
    const validName = (v) => typeof v === "string" && /^[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z_0-9]*$/.test(v);
    const fields = (list) => {
      if (list === void 0) return void 0;
      if (!Array.isArray(list) || list.some((f) => !f || !validName(f.name))) throw new Error("metadata.json: некорректное имя поля.");
      return list.map((f) => ({
        name: f.name,
        type: typeof f.type === "string" ? f.type.slice(0, 200) : void 0,
        role: this.normalizeFieldRole(f.role),
        ...f.indexing === "Index" || f.indexing === "IndexWithAdditionalOrder" ? { indexing: f.indexing } : {}
      }));
    };
    const seen = /* @__PURE__ */ new Set();
    const objects = input.objects.map((o) => {
      if (!o || !VALID_KINDS_SET.has(o.kind) || !validName(o.name)) throw new Error("metadata.json: неизвестный вид объекта или некорректное имя.");
      const extKey = typeof o.extensionName === "string" && o.extensionName ? `${o.extensionName}:` : "";
      const key = `${extKey}${o.kind}.${o.name}`.toLowerCase();
      if (seen.has(key)) throw new Error(`metadata.json: повтор объекта ${o.name}.`);
      seen.add(key);
      if (o.tabularSections !== void 0 && !Array.isArray(o.tabularSections)) throw new Error("metadata.json: tabularSections должен быть массивом.");
      return {
        kind: o.kind,
        name: o.name,
        registerType: ["Остатки", "Обороты"].includes(o.registerType) ? o.registerType : void 0,
        ...typeof o.periodicity === "string" ? { periodicity: o.periodicity.slice(0, 60) } : {},
        ...typeof o.writeMode === "string" ? { writeMode: o.writeMode.slice(0, 60) } : {},
        ...typeof o.definedType === "string" ? { definedType: o.definedType.slice(0, 200) } : {},
        ...typeof o.eventHandler === "string" ? { eventHandler: o.eventHandler.slice(0, 200) } : {},
        ...Array.isArray(o.enumValues) ? { enumValues: o.enumValues.filter((v) => typeof v === "string").slice(0, 60) } : {},
        ...Array.isArray(o.exportedMethods) ? { exportedMethods: o.exportedMethods.filter((v) => typeof v === "string").slice(0, 60) } : {},
        ...o.moduleFlags && typeof o.moduleFlags === "object" ? { moduleFlags: o.moduleFlags } : {},
        ...o.belonging === "Native" || o.belonging === "Adopted" ? { belonging: o.belonging } : {},
        ...typeof o.extensionName === "string" && o.extensionName ? { extensionName: o.extensionName.slice(0, 120) } : {},
        synonym: typeof o.synonym === "string" ? o.synonym.slice(0, 200) : void 0,
        fields: fields(o.fields),
        tabularSections: o.tabularSections?.map((t) => {
          if (!t || !validName(t.name)) throw new Error("metadata.json: некорректная табличная часть.");
          return { name: t.name, fields: fields(t.fields) || [] };
        })
      };
    });
    return { name: typeof input.name === "string" ? input.name.slice(0, 200) : "Конфигурация 1С", version: typeof input.version === "string" ? input.version : void 0, objects, sourcePath: root, isDemoFallback: false };
  }
  static async detectConfigurationNameAsync(realRoot) {
    const possibleConfigFiles = [
      path2.join(realRoot, "Configuration.xml"),
      path2.join(realRoot, "src", "cf", "Configuration.xml"),
      path2.join(realRoot, "src", "Configuration", "Configuration.mdo"),
      path2.join(realRoot, "src", "Configuration.mdo"),
      path2.join(realRoot, "cf", "Configuration.xml")
    ];
    for (const filePath of possibleConfigFiles) {
      const entry = await this.safeStatInJailAsync(filePath, realRoot);
      if (entry && entry.stats.isFile() && entry.stats.size <= MAX_JSON_BYTES) {
        let fh;
        try {
          fh = await fs3.promises.open(entry.realPath, "r");
          const head = Buffer.alloc(8192);
          const { bytesRead } = await fh.read(head, 0, head.length, 0);
          const content = head.toString("utf-8", 0, bytesRead).slice(0, 5e3);
          const match = content.match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i);
          if (match && match[1]) {
            return match[1].trim();
          }
        } catch {
        } finally {
          await fh?.close().catch(() => {
          });
        }
      }
    }
    return null;
  }
  static async findMetadataInDirAsync(dir, realRoot, result, visitedDirs, seenKeys, extensionName) {
    if (visitedDirs.has(dir)) return;
    visitedDirs.add(dir);
    try {
      const files = await fs3.promises.readdir(dir);
      for (const file of files) {
        const kind = FOLDER_TO_KIND[file.toLowerCase()];
        if (!kind) continue;
        const fullPath = path2.join(dir, file);
        const entry = await this.safeStatInJailAsync(fullPath, realRoot);
        if (entry && entry.stats.isDirectory()) {
          await this.extractObjectsFromFolderAsync(entry.realPath, realRoot, kind, result, seenKeys, extensionName);
        }
      }
    } catch {
    }
  }
  static async extractObjectsFromFolderAsync(folder, realRoot, kind, result, seenKeys, extensionName) {
    try {
      const items = await fs3.promises.readdir(folder);
      const itemNamesLower = new Set(items.map((name) => name.toLowerCase()));
      const resolvedItems = await mapWithConcurrency(items, ASYNC_SCAN_CONCURRENCY, async (item) => {
        const lowerItem = item.toLowerCase();
        if (!lowerItem.endsWith(".xml") && !lowerItem.endsWith(".mdo") && (itemNamesLower.has(`${lowerItem}.xml`) || itemNamesLower.has(`${lowerItem}.mdo`))) {
          return null;
        }
        const itemPath = path2.join(folder, item);
        const itemEntry = await this.safeStatInJailAsync(itemPath, realRoot);
        if (!itemEntry) return null;
        let cleanName = "";
        let xmlEntry = null;
        let objectDirRealPath = null;
        if (itemEntry.stats.isFile() && (item.endsWith(".xml") || item.endsWith(".mdo"))) {
          cleanName = item.replace(/\.(xml|mdo)$/i, "");
          xmlEntry = itemEntry;
        } else if (itemEntry.stats.isDirectory()) {
          cleanName = item;
          objectDirRealPath = itemEntry.realPath;
          const candidateXml = await this.safeStatInJailAsync(path2.join(itemEntry.realPath, `${item}.xml`), realRoot);
          const candidateMdo = await this.safeStatInJailAsync(path2.join(itemEntry.realPath, `${item}.mdo`), realRoot);
          if (candidateXml && candidateXml.stats.isFile()) {
            xmlEntry = candidateXml;
          } else if (candidateMdo && candidateMdo.stats.isFile()) {
            xmlEntry = candidateMdo;
          }
        }
        if (!cleanName) return null;
        const objectKey = extensionName ? `${extensionName}:${kind}:${cleanName}` : `${kind}:${cleanName}`;
        if (seenKeys.has(objectKey)) return null;
        seenKeys.add(objectKey);
        const metadataObj = {
          kind,
          name: cleanName,
          ...extensionName ? { extensionName } : {}
        };
        if (xmlEntry && xmlEntry.stats.isFile() && xmlEntry.stats.size <= MAX_XML_BYTES) {
          try {
            const content = await fs3.promises.readFile(xmlEntry.realPath, "utf-8");
            this.enrichMetadataObjectFromXml(metadataObj, content);
          } catch {
          }
        }
        if (kind === "ОбщийМодуль") {
          const modDir = objectDirRealPath || path2.join(folder, cleanName);
          for (const relMod of [path2.join(modDir, "Ext", "Module.bsl"), path2.join(modDir, "Module.bsl")]) {
            const modEntry = await this.safeStatInJailAsync(relMod, realRoot);
            if (modEntry && modEntry.stats.isFile() && modEntry.stats.size <= MAX_BSL_MODULE_BYTES && !isPathIgnoredForAi(modEntry.realPath, realRoot)) {
              try {
                const code = await fs3.promises.readFile(modEntry.realPath, "utf-8");
                const sigs = exportedSignatures(code, 120);
                if (sigs.length > 0) metadataObj.exportedMethods = sigs;
              } catch {
              }
              break;
            }
          }
        }
        return metadataObj;
      });
      for (const obj of resolvedItems) {
        if (obj) result.push(obj);
      }
    } catch {
    }
  }
  static parseTypeList(rawXml) {
    const rawTypeBlock = rawXml.match(/<(?:Type|type)\b[^>]*>([\s\S]*?)<\/(?:Type|type)>/i)?.[1] || "";
    const nestedTypes = [...rawTypeBlock.matchAll(/<(?:v8:Type|v8:TypeSet|types)\b[^>]*>([^<]+)<\/(?:v8:Type|v8:TypeSet|types)>/gi)].map((m) => m[1].trim()).filter(Boolean);
    const typeCandidates = nestedTypes.length > 0 ? nestedTypes : rawTypeBlock && !rawTypeBlock.includes("<") ? [rawTypeBlock.trim()] : [];
    return typeCandidates.length > 0 ? [...new Set(typeCandidates)].slice(0, 6).join(", ") : void 0;
  }
  static enrichMetadataObjectFromXml(obj, content) {
    const parseFields = (xml) => [...xml.matchAll(/<(Attribute|Dimension|Resource|AccountingFlag|ExtDimensionAccountingFlag|attributes|dimensions|resources|accountingFlags|extDimensionAccountingFlags)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => {
      const body = match[2];
      const name = body.match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i)?.[1]?.trim();
      if (!name) return void 0;
      const tag = match[1].toLowerCase();
      const role = tag.startsWith("dimension") ? "dimension" : tag.startsWith("resource") ? "resource" : tag.startsWith("extdimensionaccountingflag") ? "extDimensionAccountingFlag" : tag.startsWith("accountingflag") ? "accountingFlag" : "attribute";
      const indexingRaw = body.match(/<(?:Indexing|indexing)>([^<]+)<\/(?:Indexing|indexing)>/i)?.[1]?.trim();
      const indexing = indexingRaw === "IndexWithAdditionalOrder" ? "IndexWithAdditionalOrder" : indexingRaw === "Index" ? "Index" : void 0;
      const type = this.parseTypeList(body);
      return {
        name,
        role,
        ...type ? { type } : {},
        ...indexing ? { indexing } : {}
      };
    }).filter((field) => !!field);
    const sections = [...content.matchAll(/<(TabularSection|tabularSections)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
    if (sections.length) {
      obj.tabularSections = sections.map((match) => {
        const name = match[2].match(/<(?:Name|name)>([^<]+)<\/(?:Name|name)>/i)?.[1]?.trim() || "";
        return { name, fields: parseFields(match[2]) };
      }).filter((section) => !!section.name);
    }
    const withoutSections = content.replace(/<(TabularSection|tabularSections)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    const parsedFields = parseFields(withoutSections);
    if (parsedFields.length > 0 || obj.tabularSections?.length) {
      obj.fields = parsedFields;
    }
    if (obj.kind === "Перечисление") {
      const enumValues = [...content.matchAll(/<(?:EnumValue|enumValues)\b[^>]*>[\s\S]*?<(?:Name|name)>([^<]+)<\/(?:Name|name)>/gi)].map((m) => m[1].trim()).filter(Boolean);
      if (enumValues.length > 0) {
        obj.enumValues = [...new Set(enumValues)].slice(0, 60);
      }
    }
    if (obj.kind === "ОпределяемыйТип" || obj.kind === "Константа") {
      const topLevelType = this.parseTypeList(content);
      if (topLevelType) obj.definedType = topLevelType;
    }
    if (obj.kind === "ОбщийМодуль") {
      const boolFlag = (pattern) => {
        const raw = content.match(pattern)?.[1]?.trim().toLowerCase();
        return raw === "true" ? true : raw === "false" ? false : void 0;
      };
      const flags = {};
      const server = boolFlag(/<(?:Server|server)>([^<]+)<\/(?:Server|server)>/i);
      const client = boolFlag(/<(?:ClientManagedApplication|clientManagedApplication|Client|client)>([^<]+)<\/(?:ClientManagedApplication|clientManagedApplication|Client|client)>/i);
      const serverCall = boolFlag(/<(?:ServerCall|serverCall)>([^<]+)<\/(?:ServerCall|serverCall)>/i);
      const privileged = boolFlag(/<(?:Privileged|privileged)>([^<]+)<\/(?:Privileged|privileged)>/i);
      const globalFlag = boolFlag(/<(?:Global|global)>([^<]+)<\/(?:Global|global)>/i);
      const returnReuse = content.match(/<(?:ReturnValuesReuse|returnValuesReuse)>([^<]+)<\/(?:ReturnValuesReuse|returnValuesReuse)>/i)?.[1]?.trim();
      if (server !== void 0) flags.server = server;
      if (client !== void 0) flags.client = client;
      if (serverCall !== void 0) flags.serverCall = serverCall;
      if (privileged !== void 0) flags.privileged = privileged;
      if (globalFlag !== void 0) flags.global = globalFlag;
      if (returnReuse) flags.returnValuesReuse = returnReuse;
      if (Object.keys(flags).length > 0) obj.moduleFlags = flags;
    }
    if (obj.kind === "ПодпискаНаСобытие" || obj.kind === "РегламентноеЗадание") {
      const handler = content.match(/<(?:Handler|handler|MethodName|methodName)>([^<]+)<\/(?:Handler|handler|MethodName|methodName)>/i)?.[1]?.trim();
      if (handler) obj.eventHandler = handler;
    }
    const belonging = content.match(/<(?:ObjectBelonging|objectBelonging)>([^<]+)<\/(?:ObjectBelonging|objectBelonging)>/i)?.[1]?.trim();
    if (belonging && /adopted/i.test(belonging)) {
      obj.belonging = "Adopted";
    }
    const registerType = content.match(/<(?:RegisterType|registerType)>([^<]+)<\/(?:RegisterType|registerType)>/i)?.[1];
    if (registerType) obj.registerType = /Turnovers|Обороты/i.test(registerType) ? "Обороты" : /Balance|Остатки/i.test(registerType) ? "Остатки" : void 0;
    const periodicity = content.match(/<(?:InformationRegisterPeriodicity|periodicity)>([^<]+)<\/(?:InformationRegisterPeriodicity|periodicity)>/i)?.[1]?.trim();
    if (periodicity) obj.periodicity = periodicity;
    const writeMode = content.match(/<(?:WriteMode|writeMode)>([^<]+)<\/(?:WriteMode|writeMode)>/i)?.[1]?.trim();
    if (writeMode) obj.writeMode = writeMode;
    const headerScope = content.split(/<(?:ChildObjects|attributes|dimensions|resources|tabularSections|columns|enumValues|forms|templates|commands)\b/i)[0] || content;
    const synonymTag = headerScope.match(/<Synonym\b[^>]*>([\s\S]*?)<\/Synonym>/i)?.[1] || "";
    const synonym = synonymTag.match(/<v8:content>([^<]+)<\/v8:content>/i)?.[1] || headerScope.match(/<synonym\b[^>]*>[\s\S]*?<key>\s*ru\s*<\/key>[\s\S]*?<value>([^<]+)<\/value>/i)?.[1] || headerScope.match(/<synonym\b[^>]*>[\s\S]*?<value>([^<]+)<\/value>/i)?.[1];
    if (synonym) obj.synonym = synonym.trim();
  }
  static selectRelevantObjects(metadata, query) {
    return selectRelevantMetadata(metadata, query);
  }
  static formatRelevantForPrompt(metadata, query, budgetChars = 24e3) {
    return formatRelevantMetadataForPrompt(metadata, query, budgetChars);
  }
  static formatForPrompt(metadata) {
    if (this.cachedRefs.has(metadata)) {
      const memoized = this.formattedPromptCache.get(metadata);
      if (memoized !== void 0) {
        return memoized;
      }
    }
    let formatted;
    if (metadata.isDemoFallback || metadata.objects.length === 0) {
      formatted = "// Метаданные конфигурации недоступны. Имена объектов и полей требуется уточнить у пользователя.";
    } else {
      const header = `// Метаданные конфигурации 1С "${metadata.name.replace(/[\r\n]/g, " ")}" (${metadata.objects.length} объектов):`;
      const lines = [header];
      const grouped = {};
      for (const obj of metadata.objects) {
        if (!grouped[obj.kind]) {
          grouped[obj.kind] = [];
        }
        let desc = obj.name;
        if (obj.tabularSections && obj.tabularSections.length > 0) {
          const ts = obj.tabularSections.map((t) => `${t.name}[${t.fields.map((f) => f.name).join(", ")}]`).join(", ");
          desc += ` (Табличные части: ${ts})`;
        }
        if (obj.fields?.length) desc += ` (Поля: ${obj.fields.slice(0, 30).map((f) => f.name).join(", ")})`;
        if (obj.enumValues?.length) desc += ` (Значения: ${obj.enumValues.slice(0, 20).join(", ")})`;
        if (obj.exportedMethods?.length) desc += ` (Методы: ${obj.exportedMethods.slice(0, 10).join(", ")})`;
        grouped[obj.kind].push(desc);
      }
      for (const [kind, list] of Object.entries(grouped)) {
        lines.push(`// ${kind}: ${list.slice(0, 30).join(", ")}`);
        if (list.length > 30) lines.push(`// Ещё ${list.length - 30} объектов этого вида не включены в контекст.`);
      }
      formatted = lines.join("\n");
    }
    if (this.cachedRefs.has(metadata)) {
      this.formattedPromptCache.set(metadata, formatted);
    }
    return formatted;
  }
  static clearCache(rootPath) {
    this.clearGeneration += 1;
    if (rootPath) {
      try {
        const normalized = path2.resolve(rootPath);
        this.cache.delete(normalized);
        for (const key of this.inFlight.keys()) {
          if (key.startsWith(`${normalized}|`)) {
            this.inFlight.delete(key);
          }
        }
        const real = this.realpathNativeSync(normalized);
        this.cache.delete(real);
        for (const key of this.inFlight.keys()) {
          if (key.startsWith(`${real}|`)) {
            this.inFlight.delete(key);
          }
        }
        for (const candidateRoot of /* @__PURE__ */ new Set([normalized, real])) {
          const cacheFile = this.diskCacheFileForRoot(candidateRoot);
          if (cacheFile && fs3.existsSync(cacheFile)) {
            try {
              fs3.unlinkSync(cacheFile);
            } catch {
            }
          }
        }
      } catch {
      }
    } else {
      this.cache.clear();
      this.inFlight.clear();
      if (this.diskCacheDir && fs3.existsSync(this.diskCacheDir)) {
        try {
          for (const name of fs3.readdirSync(this.diskCacheDir)) {
            if (name.endsWith(".json")) {
              try {
                fs3.unlinkSync(path2.join(this.diskCacheDir, name));
              } catch {
              }
            }
          }
        } catch {
        }
      }
    }
  }
};

// src/techLogAnalyzer.ts
var fs4 = __toESM(require("node:fs"));
var path3 = __toESM(require("node:path"));
var readline = __toESM(require("node:readline"));
var MAX_DEFAULT_STREAM_BYTES = 128 * 1024 * 1024;
var MAX_RETAINED_DIAGNOSIS_EVENTS = 500;
var MAX_TOP_BUCKET_KEYS = 2e3;
var EVENT_HEADER_RE = /^\d{2}:\d{2}\.\d{4,6}-\d+,\w+,\d+/;
function parseContextLocation(context) {
  const frames = context.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = frames.length - 1; i >= 0; i--) {
    const match = frames[i].match(/^([^:]+?)\s*:\s*(\d+)(?:\s*:\s*(.*))?$/);
    if (!match) continue;
    const lineNum = parseInt(match[2], 10);
    return {
      module: match[1].trim(),
      line: Number.isNaN(lineNum) ? 0 : lineNum,
      codeSnippet: (match[3] || "").trim()
    };
  }
  return void 0;
}
function escapeXmlAttr(value) {
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&apos;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function extractDbmsTables(text2) {
  if (!text2) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const re = /(?<![A-Za-z0-9_])((?:_AccumRg(?:Tn|T|Agg|St|ChngR)?\d+|_AccumRgOpt|_InfoRg(?:SL|SF|T|ChngR)?\d+|_InfoRgOpt|_AccRg(?:AT\d|ED|CT|ChngR)?\d+|_CRg[A-Za-z]*\d+|_(?:Document|Reference|Enum|Chrc|Acc|CKind|Node|BPr|Task|Const|Seq|DocumentJournal)\d+(?:_VT\d+)?|(?:#tt|pg_temp\.tt|\btt)\d+))(?![A-Za-z0-9_])/gi;
  for (const m of text2.matchAll(re)) {
    const token = m[1];
    const low = token.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(token);
    if (out.length >= 12) break;
  }
  return out;
}
function analyzeSqlPlan(planText) {
  if (!planText || !planText.trim()) return [];
  const findings = [];
  if (/\b(?:Seq\s+Scan|Table\s+Scan)\b/i.test(planText)) {
    findings.push("Обнаружен последовательный скан таблицы (Seq Scan / Table Scan): проверьте индексы и саргабельность WHERE.");
  }
  if (/\bClustered\s+Index\s+Scan\b/i.test(planText)) {
    findings.push("Обнаружен Clustered Index Scan по всей таблице/разделу: проверьте селективность условий отбора.");
  }
  if (/\b(?:Key\s+Lookup|RID\s+Lookup)\b/i.test(planText)) {
    findings.push("Обнаружен Key Lookup / RID Lookup: рассмотрите покрывающий индекс (INCLUDE) или уменьшение выбираемых полей.");
  }
  if (/\bNested\s+Loops?\b/i.test(planText) && /\b(?:Seq\s+Scan|Table\s+Scan)\b/i.test(planText)) {
    findings.push("Nested Loop в сочетании со сканом (риск O(N*M) деградации): рассмотрите временную таблицу с ИНДЕКСИРОВАТЬ ПО.");
  }
  if (/\b(?:Sort|External\s+Sort)\b/i.test(planText) && /\bdisk\b/i.test(planText)) {
    findings.push("Обнаружена внешняя сортировка с выгрузкой на диск.");
  }
  return findings;
}
function normalizeSqlFingerprint(sql) {
  return sql.replace(/'(?:''|[^'])*'/g, "'?'").replace(/\b\d+(?:\.\d+)?\b/g, "?").replace(/(#tt|pg_temp\.tt)\d+/gi, "$1N").replace(/\s+/g, " ").trim().slice(0, 160);
}
function eventPriorityTier(ev) {
  if (ev.event === "TDEADLOCK" || ev.event === "TTIMEOUT" || ev.event === "EXCP") return 2;
  if (ev.event === "TLOCK") return 1;
  return 0;
}
function isLowerCandidate(candidate, incumbent) {
  const tierA = eventPriorityTier(candidate);
  const tierB = eventPriorityTier(incumbent);
  if (tierA !== tierB) return tierA < tierB;
  return candidate.durationSec < incumbent.durationSec;
}
var TechLogStreamAccumulator = class {
  eventsFound = 0;
  contextBuckets = /* @__PURE__ */ new Map();
  sqlBuckets = /* @__PURE__ */ new Map();
  connActivity = /* @__PURE__ */ new Map();
  waitEdges = [];
  diagnosisCandidates = [];
  addBucket(map, key, durationSec) {
    if (!key) return;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalDurationSec += durationSec;
      if (durationSec > existing.maxDurationSec) existing.maxDurationSec = durationSec;
      return;
    }
    if (map.size >= MAX_TOP_BUCKET_KEYS) return;
    map.set(key, { count: 1, totalDurationSec: durationSec, maxDurationSec: durationSec });
  }
  push(ev) {
    this.eventsFound += 1;
    if (ev.contextLocation?.module) {
      const ctxKey = `${ev.contextLocation.module}:${ev.contextLocation.line || 0}`;
      this.addBucket(this.contextBuckets, ctxKey, ev.durationSec);
    }
    const sql = ev.properties["Sql"] || ev.properties["sql"] || "";
    if (sql) {
      const fp = normalizeSqlFingerprint(sql);
      this.addBucket(this.sqlBuckets, fp, ev.durationSec);
    }
    if (ev.connectId) {
      const prev = this.connActivity.get(ev.connectId);
      const isSlowerOrEqual = !prev || ev.durationSec >= prev.lastDurationSec;
      if (isSlowerOrEqual) {
        this.connActivity.set(ev.connectId, {
          lastDurationSec: Math.max(prev?.lastDurationSec ?? 0, ev.durationSec),
          module: ev.contextLocation?.module ?? prev?.module,
          line: ev.contextLocation?.line ?? prev?.line,
          sqlSnippet: sql ? sql.slice(0, 140) : prev?.sqlSnippet
        });
      } else if (prev && !prev.sqlSnippet && sql) {
        this.connActivity.set(ev.connectId, {
          ...prev,
          sqlSnippet: sql.slice(0, 140)
        });
      }
    }
    const rawBlockers = ev.properties["WaitConnections"] || ev.properties["waitConnections"] || "";
    if (rawBlockers && (ev.event === "TLOCK" || ev.event === "TTIMEOUT")) {
      const waiter = ev.connectId || `ev@${ev.timestamp}`;
      for (const token of rawBlockers.split(/[,;\s]+/)) {
        const blocker = token.trim();
        if (!blocker || !/^\d+$/.test(blocker) || blocker === waiter) continue;
        if (this.waitEdges.length < 2e3) {
          this.waitEdges.push({
            waiter,
            blocker,
            durationSec: ev.durationSec,
            waiterModule: ev.contextLocation?.module,
            waiterLine: ev.contextLocation?.line
          });
        }
      }
    }
    if (ev.event === "TDEADLOCK") {
      const dlRaw = ev.properties["DeadlockConnectionList"] || "";
      const interRaw = ev.properties["DeadlockConnectionIntersections"] || "";
      const interConns = [];
      for (const m of interRaw.matchAll(/(?:^|\n|\s)(\d+)\s+(?:SHARED|EXCLUSIVE)\b/gi)) {
        interConns.push(m[1]);
      }
      const tokens = [.../* @__PURE__ */ new Set([...dlRaw.match(/\b\d+\b/g) || [], ...interConns])];
      for (let i = 0; i < tokens.length; i++) {
        if (tokens.length < 2) break;
        const nextIdx = (i + 1) % tokens.length;
        if (tokens[i] !== tokens[nextIdx] && this.waitEdges.length < 2e3) {
          this.waitEdges.push({ waiter: tokens[i], blocker: tokens[nextIdx], durationSec: ev.durationSec });
        }
      }
    }
    const isNotable = ev.event === "TTIMEOUT" || ev.event === "TDEADLOCK" || ev.event === "EXCP" || ev.event === "TLOCK" && (Boolean(rawBlockers) || ev.durationSec >= 1) || (ev.event === "SDBL" || ev.event === "DBPOSTGRS" || ev.event === "DBPOSTGR" || ev.event === "DBMSSQL") && ev.durationSec >= 1;
    if (isNotable) {
      if (this.diagnosisCandidates.length < MAX_RETAINED_DIAGNOSIS_EVENTS) {
        this.diagnosisCandidates.push(ev);
      } else {
        let minIdx = 0;
        for (let idx = 1; idx < this.diagnosisCandidates.length; idx++) {
          if (isLowerCandidate(this.diagnosisCandidates[idx], this.diagnosisCandidates[minIdx])) {
            minIdx = idx;
          }
        }
        if (isLowerCandidate(this.diagnosisCandidates[minIdx], ev)) {
          this.diagnosisCandidates[minIdx] = ev;
        }
      }
    }
  }
  getCandidates() {
    return [...this.diagnosisCandidates].sort((a, b) => {
      const tierDiff = eventPriorityTier(b) - eventPriorityTier(a);
      return tierDiff !== 0 ? tierDiff : b.durationSec - a.durationSec;
    });
  }
  buildTopOffenders(topN = 5) {
    const cap = Math.max(1, Math.min(20, topN));
    const sortBuckets = (map) => [...map.entries()].sort((a, b) => b[1].totalDurationSec - a[1].totalDurationSec).slice(0, cap).map(([key, bucket]) => ({
      key,
      count: bucket.count,
      totalDurationSec: Number(bucket.totalDurationSec.toFixed(3)),
      maxDurationSec: Number(bucket.maxDurationSec.toFixed(3))
    }));
    return {
      topContexts: sortBuckets(this.contextBuckets),
      topSql: sortBuckets(this.sqlBuckets)
    };
  }
  buildLockWaitGraph() {
    if (this.waitEdges.length === 0) {
      return { edgesCount: 0, rootBlockers: [], chains: [], cycles: [] };
    }
    const adj = /* @__PURE__ */ new Map();
    const blockerStats = /* @__PURE__ */ new Map();
    for (const edge of this.waitEdges) {
      if (!adj.has(edge.waiter)) adj.set(edge.waiter, /* @__PURE__ */ new Set());
      adj.get(edge.waiter).add(edge.blocker);
      const st = blockerStats.get(edge.blocker) || { victims: /* @__PURE__ */ new Set(), totalBlockedSec: 0 };
      st.victims.add(edge.waiter);
      st.totalBlockedSec += edge.durationSec;
      blockerStats.set(edge.blocker, st);
    }
    const rootBlockers = [];
    const addBlockerSummary = (blockerId, stats) => {
      const activity = this.connActivity.get(blockerId);
      rootBlockers.push({
        connectId: blockerId,
        victimCount: stats.victims.size,
        totalBlockedSec: Number(stats.totalBlockedSec.toFixed(2)),
        ...activity?.module ? { module: activity.module } : {},
        ...activity?.line !== void 0 ? { line: activity.line } : {},
        ...activity?.sqlSnippet ? { sqlSnippet: activity.sqlSnippet } : {}
      });
    };
    for (const [blockerId, stats] of blockerStats.entries()) {
      if (!adj.has(blockerId)) {
        addBlockerSummary(blockerId, stats);
      }
    }
    if (rootBlockers.length === 0) {
      for (const [blockerId, stats] of blockerStats.entries()) {
        addBlockerSummary(blockerId, stats);
      }
    }
    rootBlockers.sort((a, b) => b.totalBlockedSec - a.totalBlockedSec || b.victimCount - a.victimCount);
    const cycles = [];
    const chains = [];
    const seenChainKeys = /* @__PURE__ */ new Set();
    const globalVisited = /* @__PURE__ */ new Set();
    const dfs = (node, stack, onStack) => {
      if (stack.length > 10) return;
      const neighbors = adj.get(node);
      if (!neighbors || neighbors.size === 0) {
        if (stack.length >= 2) {
          const tail = stack[stack.length - 1];
          const act = this.connActivity.get(tail);
          const loc = act?.module ? ` (${act.module}${act.line ? `:${act.line}` : ""})` : "";
          const chainLabel = `${stack.join(" -> ")}${loc}`;
          if (!seenChainKeys.has(chainLabel) && chains.length < 10) {
            seenChainKeys.add(chainLabel);
            chains.push(chainLabel);
          }
        }
        return;
      }
      for (const next of neighbors) {
        if (onStack.has(next)) {
          const cycleSlice = [...stack.slice(stack.indexOf(next)), next].join(" -> ");
          if (!cycles.includes(cycleSlice) && cycles.length < 10) {
            cycles.push(cycleSlice);
          }
          continue;
        }
        if (globalVisited.has(next)) continue;
        stack.push(next);
        onStack.add(next);
        dfs(next, stack, onStack);
        onStack.delete(next);
        stack.pop();
      }
      globalVisited.add(node);
    };
    for (const startNode of adj.keys()) {
      if (globalVisited.has(startNode)) continue;
      const onStack = /* @__PURE__ */ new Set([startNode]);
      dfs(startNode, [startNode], onStack);
    }
    return {
      edgesCount: this.waitEdges.length,
      rootBlockers: rootBlockers.slice(0, 10),
      chains,
      cycles
    };
  }
};
var TechLogAnalyzer = class {
  /** Parse raw 1C Tech Log text into structured event list. */
  static parseLog(rawLog) {
    const events = [];
    const lines = rawLog.replace(/^\uFEFF/, "").split(/\r?\n/);
    let currentEventText = "";
    for (const line of lines) {
      if (EVENT_HEADER_RE.test(line.trim())) {
        if (currentEventText) {
          const parsed = this.parseSingleEvent(currentEventText);
          if (parsed) events.push(parsed);
        }
        currentEventText = line.trim();
      } else if (currentEventText) {
        currentEventText += "\n" + line;
      }
    }
    if (currentEventText) {
      const parsed = this.parseSingleEvent(currentEventText);
      if (parsed) events.push(parsed);
    }
    return events;
  }
  static parseSingleEvent(eventText) {
    const headerMatch = eventText.match(/^(\d{2}:\d{2}\.\d{4,6})-(\d+),(\w+),(\d+),(.*)/s);
    if (!headerMatch) return null;
    const timestamp = headerMatch[1];
    const durationMicrosec = parseInt(headerMatch[2], 10);
    const durationSec = durationMicrosec / 1e6;
    const rawEvent = headerMatch[3].toUpperCase();
    const level = parseInt(headerMatch[4], 10);
    const payload = headerMatch[5] || "";
    const eventType = ["TLOCK", "TTIMEOUT", "TDEADLOCK", "EXCP", "SDBL", "DBPOSTGRS", "DBPOSTGR", "DBMSSQL"].includes(rawEvent) ? rawEvent : "OTHER";
    const properties = {};
    const propRegex = /([a-zA-Z0-9_:]+)=/g;
    let match;
    while (match = propRegex.exec(payload)) {
      let cursor = propRegex.lastIndex;
      const quote = payload[cursor] === "'" || payload[cursor] === '"' ? payload[cursor++] : "";
      let value = "";
      while (cursor < payload.length) {
        const char = payload[cursor++];
        if (quote && char === quote) {
          if (payload[cursor] === quote) {
            value += quote;
            cursor++;
            continue;
          }
          break;
        }
        if (!quote && char === ",") break;
        value += char;
      }
      properties[match[1]] = value.trim();
      propRegex.lastIndex = cursor;
    }
    const context = properties["Context"] || properties["context"] || "";
    const contextLocation = context ? parseContextLocation(context) : void 0;
    const connectId = properties["t:connectID"] || properties["connectID"] || properties["ConnectID"];
    const sessionId = properties["SessionID"] || properties["sessionID"];
    const usr = properties["Usr"] || properties["usr"];
    const planSqlText = properties["planSQLText"] || properties["PlanSQLText"] || properties["pplan"];
    const rowsRaw = properties["Rows"] || properties["rows"];
    const rowsNum = rowsRaw !== void 0 && /^\d+$/.test(rowsRaw) ? parseInt(rowsRaw, 10) : void 0;
    return {
      timestamp,
      durationMicrosec,
      durationSec,
      event: eventType,
      level,
      process: properties["process"],
      processName: properties["p:processName"] || properties["processName"],
      clientId: properties["t:clientID"] || properties["clientID"],
      ...connectId ? { connectId } : {},
      ...sessionId ? { sessionId } : {},
      ...usr ? { usr } : {},
      ...planSqlText ? { planSqlText } : {},
      ...rowsNum !== void 0 ? { rows: rowsNum } : {},
      context,
      contextLocation,
      properties,
      rawText: eventText
    };
  }
  /** Correlate WaitConnections <-> t:connectID edges to locate root blockers and wait cycles. */
  static buildLockWaitGraph(events) {
    const acc = new TechLogStreamAccumulator();
    for (const ev of events) acc.push(ev);
    return acc.buildLockWaitGraph();
  }
  /** Rank top contexts and normalized SQL fingerprints by cumulative duration. */
  static summarizeTopOffenders(events, topN = 5) {
    const acc = new TechLogStreamAccumulator();
    for (const ev of events) acc.push(ev);
    return acc.buildTopOffenders(topN);
  }
  /** Stream one log file or directory of rphost_*.log files with bounded memory. */
  static async analyzeLogPath(targetPath, options) {
    if (!targetPath || !targetPath.trim()) {
      throw new Error("Укажите путь к файлу или каталогу логов ТЖ.");
    }
    const resolved = assertAllowedMcpPath(targetPath, options?.workspacePath?.trim() || void 0);
    const stats = fs4.statSync(resolved);
    const logFiles = [];
    if (stats.isFile()) {
      logFiles.push(resolved);
    } else if (stats.isDirectory()) {
      const collected = [];
      const walk = (dir, depth) => {
        if (depth > 2) return;
        for (const entry of fs4.readdirSync(dir, { withFileTypes: true })) {
          const full = path3.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full, depth + 1);
          } else if (entry.isFile() && /\.(?:log|txt)$/i.test(entry.name)) {
            try {
              const st = fs4.statSync(full);
              collected.push({ file: full, mtimeMs: st.mtimeMs });
            } catch {
            }
          }
        }
      };
      walk(resolved, 0);
      collected.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const item of collected.slice(0, 50)) logFiles.push(item.file);
    } else {
      throw new Error("Указанный путь ТЖ не является файлом или каталогом.");
    }
    const maxBytes = options?.maxBytes ?? MAX_DEFAULT_STREAM_BYTES;
    let bytesScanned = 0;
    let filesScanned = 0;
    const acc = new TechLogStreamAccumulator();
    for (const filePath of logFiles) {
      if (bytesScanned >= maxBytes) break;
      filesScanned += 1;
      const stream = fs4.createReadStream(filePath, { encoding: "utf8", highWaterMark: 64 * 1024 });
      const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
      let currentEventText = "";
      let isFirstLine = true;
      try {
        for await (const rawLine of rl) {
          const cleanLine = isFirstLine ? rawLine.replace(/^\uFEFF/, "") : rawLine;
          isFirstLine = false;
          bytesScanned += Buffer.byteLength(cleanLine, "utf8") + 1;
          if (EVENT_HEADER_RE.test(cleanLine.trim())) {
            if (currentEventText) {
              const parsed = this.parseSingleEvent(currentEventText);
              if (parsed) acc.push(parsed);
            }
            currentEventText = cleanLine.trim();
          } else if (currentEventText) {
            if (currentEventText.length < 524288) {
              currentEventText += "\n" + cleanLine;
            }
          }
          if (bytesScanned >= maxBytes) {
            stream.destroy();
            break;
          }
        }
        if (currentEventText) {
          const parsed = this.parseSingleEvent(currentEventText);
          if (parsed) acc.push(parsed);
        }
      } finally {
        rl.close();
        stream.destroy();
      }
    }
    const candidates = acc.getCandidates();
    const diagnoses = this.diagnose(candidates);
    const lockGraph = acc.buildLockWaitGraph();
    const topOffenders = acc.buildTopOffenders(options?.topN ?? 5);
    const report = this.formatExtendedReport(diagnoses, acc.eventsFound, {
      lockGraph,
      topOffenders,
      filesScanned,
      bytesScanned
    });
    return {
      filesScanned,
      bytesScanned,
      eventsFound: acc.eventsFound,
      diagnosesCount: diagnoses.length,
      diagnoses,
      lockGraph,
      topOffenders,
      report
    };
  }
  /** Generate ready-to-deploy 1C logcfg.xml preset for incident capture. */
  static generateLogCfgXml(options) {
    const preset = options?.preset && ["locks", "slow_sql", "exceptions", "full_incident"].includes(options.preset) ? options.preset : "full_incident";
    const logDir = escapeXmlAttr((options?.logDir || "/var/log/1c/techlog").trim());
    const historyHours = Math.max(1, Math.min(168, Math.round(options?.historyHours ?? 24)));
    const slowSqlMs = Math.max(100, Math.min(6e5, Math.round(options?.slowSqlMs ?? 1e3)));
    const slowDurationUnits = slowSqlMs * 10;
    const propsXml = [
      '    <property name="all"/>'
    ].join("\n");
    const eventsXml = [];
    if (preset === "locks" || preset === "full_incident") {
      eventsXml.push(
        '    <event>\n      <eq property="name" value="TLOCK"/>\n    </event>',
        '    <event>\n      <eq property="name" value="TTIMEOUT"/>\n    </event>',
        '    <event>\n      <eq property="name" value="TDEADLOCK"/>\n    </event>'
      );
    }
    if (preset === "slow_sql" || preset === "full_incident") {
      eventsXml.push(
        `    <event>
      <eq property="name" value="DBMSSQL"/>
      <ge property="duration" value="${slowDurationUnits}"/>
    </event>`,
        `    <event>
      <eq property="name" value="DBPOSTGRS"/>
      <ge property="duration" value="${slowDurationUnits}"/>
    </event>`,
        `    <event>
      <eq property="name" value="SDBL"/>
      <ge property="duration" value="${slowDurationUnits}"/>
    </event>`
      );
    }
    if (preset === "exceptions" || preset === "full_incident") {
      eventsXml.push(
        '    <event>\n      <eq property="name" value="EXCP"/>\n    </event>'
      );
    }
    const planTag = preset === "slow_sql" || preset === "full_incident" ? "  <plansql/>\n" : "";
    return `<?xml version="1.0" encoding="UTF-8"?>
<config xmlns="http://v8.1c.ru/v8/tech-log">
${planTag}  <log location="${logDir}" history="${historyHours}">
${eventsXml.join("\n")}
${propsXml}
  </log>
</config>`;
  }
  /** Diagnose parsed Tech Log events with DBMS table and execution-plan hints. */
  static diagnose(events) {
    const diagnoses = [];
    for (const ev of events) {
      switch (ev.event) {
        case "TLOCK": {
          const regions = ev.properties["Regions"] || ev.properties["regions"] || "Не указаны";
          const waitConns = ev.properties["WaitConnections"] || ev.properties["waitConnections"] || "";
          const durationSec = ev.durationSec;
          if (!waitConns && durationSec < 1) break;
          const isLongWait = durationSec >= 5;
          const dbmsTables = extractDbmsTables(regions);
          diagnoses.push({
            severity: isLongWait ? "critical" : "warning",
            category: "Транзакционные блокировки (TLOCK)",
            title: `Ожидание на управляемой блокировке: ${durationSec.toFixed(2)} сек.`,
            description: `Сеанс ожидал освобождения блокировки по пространству "${regions}". Конфликт с соединением: ${waitConns || "не определено"}.`,
            affectedModule: ev.contextLocation?.module,
            affectedLine: ev.contextLocation?.line,
            metrics: {
              durationSec,
              waitConnections: waitConns,
              ...ev.connectId ? { connectId: ev.connectId } : {},
              regions,
              ...dbmsTables.length > 0 ? { dbmsTables } : {}
            },
            recommendations: [
              "1. Уменьшите время активной транзакции: вынесите тяжелые вычисления и чтение за пределы транзакции.",
              "2. Используйте явные управляемые блокировки (БлокировкаДанных) с максимальной детализацией по измерениям регистра (Организация, Склад, Номенклатура).",
              "3. Проверьте разделение итогов регистра накопления (Свойства регистра -> Использовать разделение итогов)."
            ]
          });
          break;
        }
        case "TTIMEOUT": {
          const waitConns = ev.properties["WaitConnections"] || ev.properties["waitConnections"] || "";
          const regions = ev.properties["Regions"] || ev.properties["regions"] || ev.properties["Locks"] || "Не указаны";
          const durationSec = ev.durationSec;
          const dbmsTables = extractDbmsTables(regions);
          diagnoses.push({
            severity: "critical",
            category: "Таймаут ожидания блокировки (TTIMEOUT)",
            title: `Превышен таймаут ожидания управляемой блокировки: ${durationSec.toFixed(2)} сек.`,
            description: `Транзакция прервана платформой по таймауту блокировки в "${regions}". Конфликт с соединением: ${waitConns || "не определено"}.`,
            affectedModule: ev.contextLocation?.module,
            affectedLine: ev.contextLocation?.line,
            metrics: {
              durationSec,
              waitConnections: waitConns,
              ...ev.connectId ? { connectId: ev.connectId } : {},
              regions,
              ...dbmsTables.length > 0 ? { dbmsTables } : {}
            },
            recommendations: [
              "1. Найдите сеанс-держатель по WaitConnections (t:connectID) в сопутствующих TLOCK/SDBL/DBMSSQL событиях.",
              "2. Сократите длительность удерживающей блокировку транзакции и перенесите расчёты/чтения до НачатьТранзакцию().",
              "3. Проверьте детализацию БлокировкаДанных (ИсточникДанных + ИспользоватьИзИсточникаДанных по всем измерениям) и режим разделения итогов."
            ]
          });
          break;
        }
        case "TDEADLOCK": {
          const deadlocks = ev.properties["DeadlockConnectionList"] || ev.properties["DeadlockConnectionIntersections"] || "";
          diagnoses.push({
            severity: "critical",
            category: "Взаимные блокировки (TDEADLOCK)",
            title: "Обнаружен DEADLOCK (Взаимная блокировка сеансов)",
            description: `Взаимная блокировка между транзакциями: ${deadlocks}. Платформа принудительно прервала одну из транзакций.`,
            affectedModule: ev.contextLocation?.module,
            affectedLine: ev.contextLocation?.line,
            metrics: {
              waitConnections: deadlocks,
              ...ev.connectId ? { connectId: ev.connectId } : {}
            },
            recommendations: [
              "1. Соблюдайте строго единый порядок захвата таблиц во всех документах конфигурации (например: сначала Справочник -> затем Регистр1 -> затем Регистр2).",
              "2. Захватывайте строки в упорядоченном виде (Сортировать по Номенклатура.Ссылка перед блокировкой).",
              "3. Не допускайте эскалации блокировок СУБД (MS SQL / PostgreSQL) из-за отсутствия индексов."
            ]
          });
          break;
        }
        case "EXCP": {
          const descr = ev.properties["Descr"] || ev.properties["descr"] || "Необработанное исключение";
          diagnoses.push({
            severity: "critical",
            category: "Исключение / Ошибка (EXCP)",
            title: "Событие исключения платформы 1С",
            description: descr,
            affectedModule: ev.contextLocation?.module,
            affectedLine: ev.contextLocation?.line,
            metrics: {
              ...ev.connectId ? { connectId: ev.connectId } : {}
            },
            recommendations: [
              "1. Локализуйте точку сбоя по стеку вызова Context.",
              "2. Добавьте защитный блок Попытка ... Исключение с логированием в ЖурналРегистрации.",
              "3. Проверьте валидность типов и отсутствие мутабельных значений при передаче клиент-сервер."
            ]
          });
          break;
        }
        case "SDBL":
        case "DBPOSTGRS":
        case "DBPOSTGR":
        case "DBMSSQL": {
          const durationSec = ev.durationSec;
          const sql = ev.properties["Sql"] || ev.properties["sql"] || "";
          if (durationSec < 1) break;
          const isVerySlow = durationSec >= 3;
          const dbmsTables = extractDbmsTables(`${sql} ${ev.planSqlText || ""}`);
          const planFindings = ev.planSqlText ? analyzeSqlPlan(ev.planSqlText) : [];
          diagnoses.push({
            severity: isVerySlow ? "critical" : "warning",
            category: "Медленный запрос к СУБД",
            title: `Медленный SQL-запрос (${ev.event}): ${durationSec.toFixed(2)} сек.`,
            description: `Запрос выполнялся ${durationSec.toFixed(2)} с на уровне базы данных. Для определения причины нужен план выполнения.`,
            affectedModule: ev.contextLocation?.module,
            affectedLine: ev.contextLocation?.line,
            metrics: {
              durationSec,
              ...ev.connectId ? { connectId: ev.connectId } : {},
              sqlSnippet: sql.substring(0, 150) + (sql.length > 150 ? "..." : ""),
              ...dbmsTables.length > 0 ? { dbmsTables } : {},
              ...planFindings.length > 0 ? { planFindings } : {}
            },
            recommendations: [
              "1. Проверьте план выполнения запроса (EXPLAIN ANALYZE для PostgreSQL / Showplan для MS SQL).",
              "2. Исключите соединения с виртуальными таблицами (используйте временные таблицы с ИНДЕКСИРОВАТЬ ПО).",
              "3. Проверьте условия WHERE на саргабельность: избегайте функций над индексированными колонками (ПОДСТРОКА, НАЧАЛОПЕРИОДА)."
            ]
          });
          break;
        }
        default:
          break;
      }
    }
    return diagnoses;
  }
  /** Formats diagnostic results into a readable markdown report (compatible with Tier 1 i18n checks). */
  static formatReport(diagnoses, eventsCount = diagnoses.length) {
    if (!eventsCount) return "События ТЖ не распознаны. Проверьте формат MM:SS.microsec-duration,EVENT,level и полноту фрагмента. Диагностика не выполнена.";
    if (!diagnoses.length) return `Распознано событий: ${eventsCount}. Совпадений по поддерживаемым правилам нет (медленный SQL: от 1 с). Это не исключает других проблем.`;
    const lines = [];
    lines.push(`## 📊 Отчет диагностики Технологического Журнала 1С (ТЖ)
`);
    lines.push(`Распознано событий: ${eventsCount}. Замечаний: **${diagnoses.length}**
`);
    diagnoses.forEach((d, idx) => {
      const badge = d.severity === "critical" ? "🔴 [КРИТИЧНО]" : d.severity === "warning" ? "🟡 [ВНИМАНИЕ]" : "ℹ️ [ИНФО]";
      lines.push(`### ${idx + 1}. ${badge} ${d.title}`);
      lines.push(`- **Категория:** ${d.category}`);
      if (d.affectedModule) {
        lines.push(`- **Модуль и строка:** \`${d.affectedModule}\` ${d.affectedLine ? `(стр. ${d.affectedLine})` : ""}`);
      }
      lines.push(`- **Суть проблемы:** ${d.description}`);
      if (d.metrics.durationSec !== void 0) {
        lines.push(`- **Длительность:** \`${d.metrics.durationSec.toFixed(2)} сек.\``);
      }
      if (d.metrics.regions) {
        lines.push(`- **Область блокировки:** \`${d.metrics.regions}\``);
      }
      if (d.metrics.dbmsTables?.length) {
        lines.push(`- **Таблицы СУБД:** \`${d.metrics.dbmsTables.join(", ")}\``);
      }
      if (d.metrics.planFindings?.length) {
        lines.push(`- **План запроса СУБД:** ${d.metrics.planFindings.join(" ")}`);
      }
      lines.push(`
**💡 Что проверить:**`);
      for (const rec of d.recommendations) {
        lines.push(`  ${rec}`);
      }
      lines.push("");
    });
    return lines.join("\n");
  }
  /** Formats streaming/workbench report including Lock Wait Graph and Top-N offenders. */
  static formatExtendedReport(diagnoses, eventsCount, extras) {
    const sections = [this.formatReport(diagnoses, eventsCount)];
    if (extras.filesScanned !== void 0) {
      const mb = ((extras.bytesScanned ?? 0) / (1024 * 1024)).toFixed(2);
      sections.push(`- **Просканировано файлов:** ${extras.filesScanned} (${mb} МБ)`);
    }
    const graph = extras.lockGraph;
    if (graph && graph.edgesCount > 0) {
      sections.push("### Граф ожиданий блокировок (WaitConnections -> t:connectID)");
      for (const root of graph.rootBlockers.slice(0, 5)) {
        const loc = root.module ? `${root.module}${root.line ? `:${root.line}` : ""}` : "контекст не зафиксирован";
        sections.push(`- Корневой держатель \`t:connectID=${root.connectId}\`: жертв ${root.victimCount}, суммарное ожидание \`${root.totalBlockedSec.toFixed(2)} сек.\` (${loc})`);
      }
      if (graph.cycles.length > 0) {
        sections.push(`- Циклы взаимных блокировок: ${graph.cycles.join("; ")}`);
      }
    }
    const top = extras.topOffenders;
    if (top && top.topContexts.length > 0) {
      sections.push("### Топ контекстов по суммарному времени");
      for (const entry of top.topContexts) {
        sections.push(`- \`${entry.key}\`: ${entry.count} соб., сумма \`${entry.totalDurationSec.toFixed(2)} сек.\` (макс. \`${entry.maxDurationSec.toFixed(2)} сек.\`)`);
      }
    }
    if (top && top.topSql.length > 0) {
      sections.push("### Топ SQL-шаблонов по суммарному времени");
      for (const entry of top.topSql) {
        sections.push(`- \`${entry.key}\`: ${entry.count} вып., сумма \`${entry.totalDurationSec.toFixed(2)} сек.\``);
      }
    }
    return sections.join("\n");
  }
};

// src/features/git-review/model/gitDiffReviewer.ts
var import_node_child_process = require("node:child_process");
var fs5 = __toESM(require("node:fs"));
var path4 = __toESM(require("node:path"));
var MAX_RULES_FILE_BYTES = 64 * 1024;
var MAX_DIFF_REPORT_CHARS = 52e3;
var GIT_REF_RE = /^[A-Za-zА-Яа-яЁё0-9._/~^-]{1,120}$/;
function assertSafePathInput(rawPath) {
  if (rawPath.includes("\0")) {
    throw new Error("Доступ запрещён Path-Jail: путь содержит недопустимый нулевой символ.");
  }
  if (/^(?:\\\\|\/\/)/.test(rawPath.trim())) {
    throw new Error("Доступ запрещён Path-Jail: сетевые UNC-пути заблокированы.");
  }
}
function isPathInside(parentReal, childReal) {
  const rel = path4.relative(parentReal, childReal);
  return rel === "" || !path4.isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${path4.sep}`) && !rel.startsWith("../");
}
function resolveJailedWorkspace(workspacePath) {
  assertSafePathInput(workspacePath);
  const resolved = path4.resolve(workspacePath);
  assertAllowedMcpPath(resolved, resolved);
  const stats = fs5.lstatSync(resolved);
  const realRoot = fs5.realpathSync(resolved);
  assertAllowedMcpPath(realRoot, realRoot);
  const realStats = stats.isSymbolicLink() ? fs5.lstatSync(realRoot) : stats;
  if (!realStats.isDirectory()) {
    throw new Error("Указанный путь к рабочему пространству не является директорией.");
  }
  return realRoot;
}
function isPotentiallyExponentialRegex(body) {
  if (/(?:\+|\*|\{[0-9,]+\})\??\s*\)\s*(?:\+|\*|\?|\{[0-9,]+\})/.test(body)) {
    return true;
  }
  if (/\([^()]*[+*?{][^()]*\)\s*(?:[+*?]|\{\d)/.test(body)) {
    return true;
  }
  const altMatch = body.match(/\(([^()]+)\)\s*(?:[+*?]|\{\d)/);
  if (altMatch && altMatch[1].includes("|")) {
    const branches = altMatch[1].split("|").map((b) => b.trim());
    if (new Set(branches).size < branches.length) {
      return true;
    }
  }
  return false;
}
function parseRegexLiteral(spec) {
  const m = spec.match(/^\/(.+)\/([gimsuvy]*)$/);
  if (!m || m[1].length === 0 || m[1].length > 240) return null;
  if (isPotentiallyExponentialRegex(m[1])) {
    return null;
  }
  const flags = m[2].replace(/[gy]/g, "");
  try {
    return new RegExp(m[1], flags);
  } catch {
    return null;
  }
}
function decodeGitQuotedPath(rawTarget) {
  let cleaned = rawTarget.trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) {
    const inner = cleaned.slice(1, -1);
    const bytes = [];
    const flushBytes = (parts2) => {
      if (bytes.length > 0) {
        parts2.push(Buffer.from(bytes).toString("utf8"));
        bytes.length = 0;
      }
    };
    const parts = [];
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === "\\" && /^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(parseInt(inner.slice(i + 1, i + 4), 8));
        i += 3;
        continue;
      }
      flushBytes(parts);
      if (inner[i] === "\\" && i + 1 < inner.length) {
        const esc = inner[++i];
        if (esc === "t") parts.push("	");
        else if (esc === "n") parts.push("\n");
        else if (esc === "r") parts.push("\r");
        else parts.push(esc);
      } else {
        parts.push(inner[i]);
      }
    }
    flushBytes(parts);
    cleaned = parts.join("");
  }
  return cleaned.replace(/^[ab]\//, "");
}
function loadProjectCopilotRules(rootPath) {
  if (!rootPath || !rootPath.trim()) {
    return { rawRulesText: "", declarativeRules: [] };
  }
  let realRoot;
  try {
    realRoot = resolveJailedWorkspace(rootPath);
  } catch {
    return { rawRulesText: "", declarativeRules: [] };
  }
  for (const fileName of [".1c-copilot-rules.md", ".normahub-rules.md"]) {
    const candidate = path4.join(realRoot, fileName);
    try {
      const st = fs5.lstatSync(candidate);
      const realFile = fs5.realpathSync(candidate);
      if (!isPathInside(realRoot, realFile) || !st.isFile() || st.size > MAX_RULES_FILE_BYTES) {
        continue;
      }
      const rawText = fs5.readFileSync(realFile, "utf8").replace(/^\uFEFF/, "");
      const declarativeRules = [];
      for (const line of rawText.split(/\r?\n/)) {
        const match = line.match(
          /^\s*[-*]\s*\[([A-Za-z0-9_-]{2,40})\]\s+severity=(error|warning|info)\s+pattern=(\/[^/]+(?:\\\/[^/]*)*\/[gimsuvy]*)\s+message="([^"]{1,300})"(?:\s+suggestion="([^"]{1,300})")?/i
        );
        if (!match) continue;
        const compiled = parseRegexLiteral(match[3]);
        if (!compiled) continue;
        declarativeRules.push({
          rule: match[1].toUpperCase(),
          severity: match[2].toLowerCase(),
          pattern: compiled,
          message: match[4],
          suggestion: match[5] || `См. правило проекта в ${fileName}`
        });
      }
      return { rawRulesText: rawText.slice(0, 8e3), declarativeRules };
    } catch {
      continue;
    }
  }
  return { rawRulesText: "", declarativeRules: [] };
}
function parseUnifiedBslDiff(diffText) {
  if (typeof diffText !== "string" || !diffText.trim()) return [];
  const lines = diffText.split(/\r?\n/);
  const files = [];
  let currentPath = "";
  let currentHunks = [];
  let currentAdded = [];
  let currentTargetLine = 0;
  const flushFile = () => {
    if (!currentPath || !/\.(?:bsl|os|1c)$/i.test(currentPath)) {
      currentPath = "";
      currentHunks = [];
      currentAdded = [];
      return;
    }
    if (currentHunks.length > 0 || currentAdded.length > 0) {
      files.push({
        filePath: currentPath,
        addedLines: currentAdded,
        hunks: currentHunks.map((h) => ({
          targetStartLine: h.targetStartLine,
          hunkCode: h.hunkLines.join("\n"),
          lineMap: h.lineMap,
          addedLineSet: h.addedLineSet
        }))
      });
    }
    currentPath = "";
    currentHunks = [];
    currentAdded = [];
  };
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      flushFile();
      continue;
    }
    if (line.startsWith("+++ ")) {
      const rawTarget = line.slice(4).trim();
      if (rawTarget === "/dev/null") {
        currentPath = "";
      } else {
        currentPath = decodeGitQuotedPath(rawTarget);
      }
      continue;
    }
    const hunkHeader = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
    if (hunkHeader) {
      currentTargetLine = Number(hunkHeader[1]) || 1;
      currentHunks.push({
        targetStartLine: currentTargetLine,
        hunkLines: [],
        lineMap: [],
        addedLineSet: /* @__PURE__ */ new Set()
      });
      continue;
    }
    const activeHunk = currentHunks[currentHunks.length - 1];
    if (!activeHunk || !currentPath) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const content = line.slice(1);
      activeHunk.hunkLines.push(content);
      activeHunk.lineMap.push(currentTargetLine);
      activeHunk.addedLineSet.add(currentTargetLine);
      currentAdded.push({ lineNumber: currentTargetLine, text: content });
      currentTargetLine += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
    } else if (line.startsWith(" ")) {
      const content = line.slice(1);
      activeHunk.hunkLines.push(content);
      activeHunk.lineMap.push(currentTargetLine);
      currentTargetLine += 1;
    }
  }
  flushFile();
  return files;
}
function collectWorkspaceGitDiff(rootPath, options = {}) {
  const realRoot = resolveJailedWorkspace(rootPath);
  const runGitDiff = (extraArgs) => {
    const args = [
      "-C",
      realRoot,
      "-c",
      "core.quotePath=false",
      "-c",
      "core.fsmonitor=false",
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-color",
      "--unified=3",
      ...extraArgs
    ];
    try {
      return (0, import_node_child_process.execFileSync)("git", args, {
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        timeout: 1e4,
        windowsHide: true
      });
    } catch (err) {
      const msg = typeof err?.message === "string" ? err.message : "Ошибка выполнения git diff.";
      if (/not a git repository/i.test(msg)) {
        throw new Error("Рабочая область не является Git-репозиторием.");
      }
      throw new Error(`Не удалось получить git diff: ${msg.slice(0, 200)}`);
    }
  };
  const extra = [];
  if (options.staged) {
    extra.push("--cached");
  }
  if (options.baseRef && options.baseRef.trim()) {
    const ref = options.baseRef.trim();
    if (ref.startsWith("-") || ref.includes("..") || ref.includes("@{") || !GIT_REF_RE.test(ref)) {
      throw new Error("Некорректный baseRef для git diff.");
    }
    extra.push("--end-of-options", ref, "--");
  }
  let output = runGitDiff(extra);
  if (!output.trim() && !options.staged && !options.baseRef?.trim()) {
    try {
      output = runGitDiff(["--cached"]);
    } catch {
    }
  }
  return output;
}
function buildFilteredBslDiffText(files) {
  const blocks = [];
  for (const file of files) {
    const hunkTexts = file.hunks.map((h) => `@@ -0,0 +${h.targetStartLine} @@
${h.hunkCode}`);
    blocks.push(`--- a/${file.filePath}
+++ b/${file.filePath}
${hunkTexts.join("\n")}`);
  }
  return blocks.join("\n\n");
}
function prepareFilteredGitDiffReview(params) {
  const rootPath = params.workspacePath?.trim() || "";
  if (rootPath) {
    resolveJailedWorkspace(rootPath);
  }
  const rawDiff = typeof params.diffText === "string" && params.diffText.trim() ? params.diffText : rootPath ? collectWorkspaceGitDiff(rootPath, { staged: params.staged, baseRef: params.baseRef }) : "";
  const teamRules = rootPath ? loadProjectCopilotRules(rootPath) : { rawRulesText: "", declarativeRules: [] };
  const disabledSet = new Set((params.disabledRules || []).map((r) => r.toUpperCase()));
  const allFiles = parseUnifiedBslDiff(rawDiff).filter((f) => !rootPath || !isPathIgnoredForAi(f.filePath, rootPath, params.ignoredPaths));
  const issues = [];
  let changedLinesCount = 0;
  const seenIssueKeys = /* @__PURE__ */ new Set();
  const pushIssue = (file, issue) => {
    if (disabledSet.has(issue.rule.toUpperCase())) return;
    const key = `${file}:${issue.line}:${issue.rule}`;
    if (seenIssueKeys.has(key)) return;
    seenIssueKeys.add(key);
    issues.push({ file, ...issue });
  };
  for (const file of allFiles) {
    changedLinesCount += file.addedLines.length;
    for (const hunk of file.hunks) {
      if (!hunk.hunkCode.trim()) continue;
      const stdIssues = StandardsChecker.auditCode(hunk.hunkCode, { disabledRules: params.disabledRules });
      for (const item of stdIssues) {
        const targetLine = hunk.lineMap[item.line - 1] ?? hunk.targetStartLine + item.line - 1;
        if (hunk.addedLineSet.has(targetLine) || item.rule === "ITS-LOCK-001") {
          pushIssue(file.filePath, { ...item, line: targetLine });
        }
      }
      const qSources = querySources(hunk.hunkCode);
      for (const qSrc of qSources) {
        const qResult = QueryBuilder.inspectQuery(qSrc.text);
        for (const qi of qResult.issues) {
          const hunkOffsetLine = qSrc.line - 1 + Math.max(1, qi.line || 1) - 1;
          const targetLine = hunk.lineMap[hunkOffsetLine] ?? hunk.targetStartLine + hunkOffsetLine;
          if (hunk.addedLineSet.has(targetLine) || qi.severity === "error") {
            pushIssue(file.filePath, {
              line: targetLine,
              rule: qi.code,
              severity: qi.severity === "error" ? "error" : "warning",
              message: qi.message,
              suggestion: qi.recommendation
            });
          }
        }
      }
    }
    for (const added of file.addedLines) {
      const bounded = added.text.slice(0, 1e3);
      for (const rule of teamRules.declarativeRules) {
        if (rule.pattern.test(bounded)) {
          pushIssue(file.filePath, {
            line: added.lineNumber,
            rule: rule.rule,
            severity: rule.severity,
            message: rule.message,
            suggestion: rule.suggestion
          });
        }
      }
    }
  }
  const severityOrder = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => (severityOrder[a.severity] ?? 2) - (severityOrder[b.severity] ?? 2) || a.file.localeCompare(b.file) || a.line - b.line);
  const lines = [
    `## Review Git Diff BSL (файлов: ${allFiles.length}, добавленных строк: ${changedLinesCount})`
  ];
  if (teamRules.declarativeRules.length > 0) {
    lines.push(`- Активно правил из .1c-copilot-rules.md: **${teamRules.declarativeRules.length}**`);
  }
  if (issues.length === 0) {
    lines.push("", allFiles.length === 0 ? "Изменений в BSL-файлах не обнаружено." : "✓ Локальных замечаний по изменённым строкам diff не обнаружено.");
  } else {
    lines.push("", `Найдено замечаний: **${issues.length}**`, "");
    for (const iss of issues) {
      lines.push(`- **[${iss.severity.toUpperCase()}] ${iss.rule}** \`${iss.file}:${iss.line}\` — ${iss.message}`);
      if (iss.suggestion) lines.push(`  - Рекомендация: ${iss.suggestion}`);
    }
  }
  let report = lines.join("\n");
  let truncated = false;
  if (report.length > MAX_DIFF_REPORT_CHARS) {
    report = report.slice(0, MAX_DIFF_REPORT_CHARS) + "\n\n... (отчёт сокращён до 52 КБ)";
    truncated = true;
  }
  const review = {
    filesReviewed: allFiles.length,
    changedLinesCount,
    customRulesCount: teamRules.declarativeRules.length,
    issuesCount: issues.length,
    issues: issues.slice(0, 120),
    report,
    teamRulesText: teamRules.rawRulesText,
    ...truncated ? { truncated: true } : {}
  };
  return {
    review,
    filteredBslDiffText: buildFilteredBslDiffText(allFiles)
  };
}
function reviewGitDiff(params) {
  return prepareFilteredGitDiffReview(params).review;
}

// src/shared/config/version.ts
var EXTENSION_VERSION = "2.0.1";
var USER_AGENT = `NormaHub-1C-Copilot/${EXTENSION_VERSION}`;

// src/features/git-review/model/ciReportFormatters.ts
function toSarifUri(filePath) {
  const posix2 = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  return posix2.split("/").filter((seg) => seg.length > 0).map((seg) => encodeURIComponent(seg)).join("/");
}
function escapeXmlAttr2(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&apos;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeXmlText(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
var RULE_CATALOG_SUMMARIES = {
  "ITS-PERF-001": { short: "Query or DB execution inside a loop", help: "Move query execution out of loops using batch/temporary tables or IN clauses." },
  "ITS-LOCK-001": { short: "Managed lock usage audit", help: "Always specify DataLockMode.Exclusive and lock source/values before database writes." },
  "ITS-SEC-001": { short: "Dynamic query string concatenation", help: "Use parameterized queries (&Param) instead of raw string concatenation." },
  "ITS-UI-003": { short: "Deprecated modal UI call in BSL", help: "Replace modal DoQueryBox/ShowMessageBox/Warning calls with non-blocking callbacks/Async." },
  "ITS-BSP-001": { short: "GetObject().Field chain in server code", help: 'Use CommonUse.ObjectAttributeValue(Ref, "Field") instead of loading the entire object.' },
  "ITS-QUERY-003": { short: "Direct JOIN against a virtual table", help: "Materialize virtual tables into an indexed temporary table before joining." }
};
function formatGitDiffAsSarif(review) {
  const ruleMap = /* @__PURE__ */ new Map();
  const results = review.issues.map((iss) => {
    const level = iss.severity === "error" ? "error" : iss.severity === "warning" ? "warning" : "note";
    if (!ruleMap.has(iss.rule)) {
      const known = RULE_CATALOG_SUMMARIES[iss.rule];
      ruleMap.set(iss.rule, {
        id: iss.rule,
        shortDescription: { text: known ? known.short : `1C BSL rule ${iss.rule}` },
        help: { text: known ? known.help : iss.suggestion || `Check ${iss.rule} finding details in the result message.` },
        defaultConfiguration: { level }
      });
    }
    return {
      ruleId: iss.rule,
      level,
      message: { text: `${iss.message}${iss.suggestion ? `
Решение: ${iss.suggestion}` : ""}` },
      locations: [{
        physicalLocation: {
          artifactLocation: {
            uri: toSarifUri(iss.file),
            uriBaseId: "%SRCROOT%"
          },
          region: { startLine: Math.max(1, iss.line || 1) }
        }
      }]
    };
  });
  return {
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "1C Copilot (Norma)",
          version: EXTENSION_VERSION,
          informationUri: "https://normahub.cc",
          rules: [...ruleMap.values()]
        }
      },
      results
    }]
  };
}
function formatGitDiffAsGitLabCodeQuality(review) {
  const seenCounts = /* @__PURE__ */ new Map();
  return review.issues.map((iss) => {
    const severity = iss.severity === "error" ? "critical" : iss.severity === "warning" ? "major" : "minor";
    const line = Math.max(1, iss.line || 1);
    const filePath = iss.file.replace(/\\/g, "/");
    const normalizedMsg = iss.message.replace(/\s+/g, " ").trim();
    const occKey = `${iss.rule}|${filePath}|${normalizedMsg}`;
    const occIndex = (seenCounts.get(occKey) || 0) + 1;
    seenCounts.set(occKey, occIndex);
    const fingerprint = sha256Text(`${occKey}|#${occIndex}`).slice(0, 32);
    return {
      type: "issue",
      check_name: iss.rule,
      description: `${iss.rule}: ${iss.message}${iss.suggestion ? ` (${iss.suggestion})` : ""}`,
      categories: ["Bug Risk", "Complexity"],
      severity,
      fingerprint,
      location: {
        path: filePath,
        lines: { begin: line }
      }
    };
  });
}
function formatGitDiffAsJunitXml(review) {
  const totalCases = Math.max(1, review.issues.length);
  const failures = review.issues.filter((i) => i.severity === "error" || i.severity === "warning").length;
  const suiteHeader = `<testsuite name="1c-copilot-bsl-review" tests="${totalCases}" failures="${failures}" errors="0" skipped="0">`;
  const cases = [];
  if (review.issues.length === 0) {
    cases.push('    <testcase classname="1c.bsl.review" name="git-diff-clean" time="0"/>');
  } else {
    for (const iss of review.issues) {
      const line = Math.max(1, iss.line || 1);
      const filePath = (iss.file || "module.bsl").replace(/\\/g, "/");
      const caseName = escapeXmlAttr2(`${iss.rule} @ ${filePath}:${line}`);
      const msgAttr = escapeXmlAttr2(iss.message);
      const body = escapeXmlText(`${filePath}:${line} [${iss.severity.toUpperCase()}] ${iss.message}${iss.suggestion ? `
Suggestion: ${iss.suggestion}` : ""}`);
      cases.push(
        `    <testcase classname="${escapeXmlAttr2(iss.rule)}" name="${caseName}" time="0">
      <failure message="${msgAttr}" type="${escapeXmlAttr2(iss.severity)}">${body}</failure>
    </testcase>`
      );
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${totalCases}" failures="${failures}" errors="0">`,
    `  ${suiteHeader}`,
    ...cases,
    "  </testsuite>",
    "</testsuites>"
  ].join("\n");
}

// src/features/skd/model/skdInspector.ts
var fs6 = __toESM(require("node:fs"));
var MAX_SKD_FILE_BYTES = 16 * 1024 * 1024;
function decodeXmlEntities2(raw) {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+|<)/g, (_full, cdata, plain) => {
    if (cdata !== void 0) {
      return cdata;
    }
    return (plain || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10))).replace(/&amp;/g, "&");
  });
}
function cleanSkdCurlySyntax(rawQuery) {
  return rawQuery.replace(/\{(?:ГДЕ|СГРУППИРОВАТЬ\s+ПО|УПОРЯДОЧИТЬ\s+ПО|ИТОГИ\s+ПО|ИМЕЮЩИЕ|ИНДЕКСИРОВАТЬ\s+ПО|ВЫБРАТЬ|ИЗ|ПО|WHERE|GROUP\s+BY|ORDER\s+BY)[^}]*\}/gi, " ").replace(/\{([^{}]+)\}/g, "$1").trim();
}
function readTagText(xmlBlock, tagName) {
  const match = xmlBlock.match(new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${tagName}>`, "i"));
  return match ? decodeXmlEntities2(match[1]) : "";
}
function readAutoFillSetting(xmlBlock) {
  const raw = (readTagText(xmlBlock, "autoFillAvailableFields") || readTagText(xmlBlock, "autoFillFields")).trim().toLowerCase();
  return raw !== "false";
}
function extractDeclaredFieldDataPaths(xmlBlock) {
  const out = [];
  const openRe = /<(?:[A-Za-z0-9_-]+:)?field\b([^>]*)>/gi;
  let m;
  while ((m = openRe.exec(xmlBlock)) !== null) {
    if (m[0].endsWith("/>")) continue;
    const start = m.index + m[0].length;
    const tokRe = /<(\/?)(?:[A-Za-z0-9_-]+:)?field\b[^>]*>/gi;
    tokRe.lastIndex = start;
    let depth = 1;
    let inner;
    while ((inner = tokRe.exec(xmlBlock)) !== null) {
      if (inner[1] === "/") {
        depth--;
        if (depth === 0) {
          const body = xmlBlock.slice(start, inner.index);
          const dp = readTagText(body, "dataPath").trim() || readTagText(body, "field").trim();
          if (dp) out.push(dp.split(".")[0].trim());
          openRe.lastIndex = inner.index + inner[0].length;
          break;
        }
      } else if (!inner[0].endsWith("/>")) {
        depth++;
      }
    }
  }
  return [...new Set(out)];
}
function extractQuerySelectFields(rawQuery) {
  const cleaned = cleanSkdCurlySyntax(rawQuery).replace(/"(?:""|[^"])*"/g, '""').replace(/\/\/[^\r\n]*/g, " ");
  const stmts = cleaned.split(";").map((s) => s.trim()).filter(Boolean);
  let target = "";
  for (let i = stmts.length - 1; i >= 0; i--) {
    if (/^(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(stmts[i]) && !/(?:ПОМЕСТИТЬ|INTO)\s+[А-Яа-яЁёA-Za-z_]/i.test(stmts[i])) {
      target = stmts[i];
      break;
    }
  }
  if (!target) return { fields: [], hasWildcard: false };
  const modMatch = target.match(/^(?:ВЫБРАТЬ|SELECT)(?:\s+(?:РАЗРЕШЕННЫЕ|ALLOWED|РАЗЛИЧНЫЕ|DISTINCT|ПЕРВЫЕ\s+\d+|TOP\s+\d+))*\s+/i);
  if (!modMatch) return { fields: [], hasWildcard: false };
  let selectClause = target.slice(modMatch[0].length);
  let scanIdx = 0;
  let pDepth = 0;
  const stopKwRe = /^(?:ИЗ|FROM|ГДЕ|WHERE|СГРУППИРОВАТЬ|GROUP|УПОРЯДОЧИТЬ|ORDER|ИТОГИ|TOTALS|ОБЪЕДИНИТЬ|UNION)(?![\w\u0400-\u04FF])/i;
  while (scanIdx < selectClause.length) {
    const ch = selectClause[scanIdx];
    if (ch === "(") pDepth++;
    else if (ch === ")") pDepth = Math.max(0, pDepth - 1);
    else if (pDepth === 0 && (scanIdx === 0 || /\s/.test(selectClause[scanIdx - 1]))) {
      if (stopKwRe.test(selectClause.slice(scanIdx))) {
        selectClause = selectClause.slice(0, scanIdx);
        break;
      }
    }
    scanIdx++;
  }
  selectClause = selectClause.trim();
  if (/(?:^|\.|,|\s)\*(?=\s|,|$)/.test(selectClause)) {
    return { fields: [], hasWildcard: true };
  }
  const items = [];
  let cur = "";
  let depth = 0;
  for (const ch of selectClause) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      items.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) items.push(cur.trim());
  const fields = [];
  for (const item of items) {
    const alias = item.match(/(?:\s+(?:КАК|AS)\s+)([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*$/i)?.[1];
    if (alias) {
      fields.push(alias);
      continue;
    }
    const tail = item.split(".").pop()?.trim() || "";
    const bare = tail.match(/^([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)$/)?.[1];
    if (bare) fields.push(bare);
  }
  return { fields: [...new Set(fields)], hasWildcard: false };
}
var SKD_EXPR_KEYWORDS = /* @__PURE__ */ new Set([
  "сумма",
  "количество",
  "среднее",
  "минимум",
  "максимум",
  "различные",
  "выбор",
  "когда",
  "тогда",
  "иначе",
  "конец",
  "естьnull",
  "есть",
  "null",
  "подстрока",
  "формат",
  "строка",
  "число",
  "булево",
  "дата",
  "длинастроки",
  "сокрлп",
  "год",
  "квартал",
  "месяц",
  "деньгода",
  "день",
  "неделя",
  "деньнедели",
  "час",
  "минута",
  "секунда",
  "началопериода",
  "конецпериода",
  "добавитькдате",
  "разностьдату",
  "разностьдат",
  "истина",
  "ложь",
  "неопределено",
  "и",
  "или",
  "не",
  "как",
  "массив",
  "значение",
  "типзначения",
  "представление",
  "вычислить",
  "вычислитьвыражение",
  "вычислитьвыражениесгруппировкойтаблицызначений",
  "параметрыданных",
  "системныеполя",
  "номерпорядковый",
  "уровень",
  "вгруппировке",
  "sum",
  "count",
  "avg",
  "min",
  "max",
  "distinct",
  "case",
  "when",
  "then",
  "else",
  "end",
  "isnull",
  "substring",
  "format",
  "string",
  "number",
  "boolean",
  "datetime",
  "and",
  "or",
  "not",
  "as",
  "true",
  "false",
  "undefined",
  "parameters",
  "systemfields",
  "evalexpression",
  "presentation",
  "value"
]);
function extractExpressionRootRefs(expression) {
  const cleaned = (expression || "").replace(/"(?:""|[^"])*"/g, " ").replace(/'(?:''|[^'])*'/g, " ");
  const params = [];
  for (const pm of cleaned.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
    params.push(pm[1]);
  }
  const noParams = cleaned.replace(/&[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*/g, " ");
  const fields = [];
  const masked = noParams.replace(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\(/g, " ").replace(/\.[А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*/g, "");
  for (const idMatch of masked.matchAll(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
    const tok = idMatch[1];
    if (!SKD_EXPR_KEYWORDS.has(tok.toLowerCase())) {
      fields.push(tok);
    }
  }
  return { fields: [...new Set(fields)], params: [...new Set(params)] };
}
function parseSkdDataSets(schemaXml) {
  const sets = [];
  const dataSetRe = /<(?:[A-Za-z0-9_-]+:)?dataSet\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?dataSet>/gi;
  for (const match of schemaXml.matchAll(dataSetRe)) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    const xsiType = (attrs.match(/xsi:type\s*=\s*"([^"]+)"/i)?.[1] || "").trim();
    const ownBody = body.replace(/<(?:[A-Za-z0-9_-]+:)?item\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?item>/gi, "");
    const name = readTagText(ownBody, "name").trim() || `НаборДанных${sets.length + 1}`;
    const autoFillFields = readAutoFillSetting(ownBody);
    const declaredFields = extractDeclaredFieldDataPaths(ownBody);
    if (/DataSetQuery$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?query\b/i.test(body)) {
      if (/DataSetUnion$/i.test(xsiType)) {
        sets.push({ name, kind: "DataSetUnion", query: "", autoFillFields, declaredFields });
        let subIdx = 1;
        for (const itemMatch of body.matchAll(/<(?:[A-Za-z0-9_-]+:)?item\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?item>/gi)) {
          const itemBody = itemMatch[2] || "";
          const itemQuery = readTagText(itemBody, "query").trim();
          if (!itemQuery) continue;
          const itemName = readTagText(itemBody, "name").trim() || `${name}_Item${subIdx++}`;
          sets.push({ name: itemName, kind: "DataSetQuery", query: itemQuery, autoFillFields: readAutoFillSetting(itemBody), declaredFields: extractDeclaredFieldDataPaths(itemBody) });
        }
      } else {
        sets.push({
          name,
          kind: "DataSetQuery",
          query: readTagText(body, "query").trim(),
          autoFillFields,
          declaredFields
        });
      }
    } else if (/DataSetObject$/i.test(xsiType) || /<(?:[A-Za-z0-9_-]+:)?objectName\b/i.test(body)) {
      sets.push({ name, kind: "DataSetObject", query: "", autoFillFields, declaredFields });
    } else {
      sets.push({ name, kind: "Other", query: "", autoFillFields, declaredFields });
    }
  }
  return sets;
}
function loadSkdXmlInput(input) {
  if (typeof input.schemaXml === "string" && input.schemaXml.trim()) {
    return input.schemaXml;
  }
  if (!input.schemaPath || !input.schemaPath.trim()) {
    throw new Error("Укажите содержимое schemaXml или путь schemaPath к файлу схемы СКД.");
  }
  const baseRoot = input.workspacePath?.trim() || void 0;
  const resolved = assertAllowedMcpPath(input.schemaPath, baseRoot);
  const stats = fs6.statSync(resolved);
  if (!stats.isFile()) {
    throw new Error("Указанный путь schemaPath не является файлом.");
  }
  if (stats.size > MAX_SKD_FILE_BYTES) {
    throw new Error("Файл схемы СКД превышает лимит 16 МБ.");
  }
  return fs6.readFileSync(resolved, "utf8");
}
function inspectSkdSchema(input) {
  const rawXml = loadSkdXmlInput(input).replace(/^\uFEFF/, "");
  if (!/<(?:[A-Za-z0-9_-]+:)?DataCompositionSchema\b/i.test(rawXml)) {
    return {
      schemaRecognized: false,
      dataSetsCount: 0,
      queryDataSetsCount: 0,
      objectDataSetsCount: 0,
      linksCount: 0,
      parametersCount: 0,
      calculatedFieldsCount: 0,
      totalFieldsCount: 0,
      issuesCount: 1,
      issues: [{
        code: "SKD-STRUCT-001",
        severity: "error",
        message: "XML не содержит корневой узел <DataCompositionSchema>.",
        recommendation: "Передайте корректный файл основной схемы компоновки данных (MainDataCompositionSchema.xml / Template.xml)."
      }],
      report: "## Анализ схемы СКД (DataCompositionSchema)\nОшибка: переданный XML не является схемой компоновки данных 1С (`<DataCompositionSchema>` не найден)."
    };
  }
  const dataSets = parseSkdDataSets(rawXml);
  const dataSetsByName = new Map(dataSets.map((d) => [d.name, d]));
  const objectDataSetNames = new Set(dataSets.filter((d) => d.kind === "DataSetObject").map((d) => d.name));
  const links = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?dataSetLink\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?dataSetLink>/gi)];
  const paramBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?parameter\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?parameter>/gi)];
  const calcBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?calculatedField\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?calculatedField>/gi)];
  const totalBlocks = [...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?totalField\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?totalField>/gi)];
  const parametersCount = paramBlocks.length;
  const calculatedFieldsCount = calcBlocks.length;
  const totalFieldsCount = totalBlocks.length;
  const issues = [];
  for (const ds of dataSets) {
    if (ds.kind !== "DataSetQuery" || !ds.query) continue;
    const cleanedQuery = cleanSkdCurlySyntax(ds.query);
    const queryResult = QueryBuilder.inspectQuery(cleanedQuery);
    for (const issue of queryResult.issues) {
      issues.push({
        ...issue,
        dataSet: ds.name,
        message: `[Набор "${ds.name}"] ${issue.message}`
      });
    }
    const vtHeadRe = /(Регистр(?:Накопления|Сведений|Бухгалтерии|Расчета)\.[А-Яа-яЁёA-Za-z0-9_]+\.(ОстаткиИОбороты|Остатки|Обороты|СрезПоследних|СрезПервых|ОборотыДтКт|ДвиженияССубконто|БазовыеДанные|ДанныеГрафика|ФактическийПериодДействия))(?![\wА-Яа-яЁё])(\s*\()?/gi;
    for (const vtMatch of ds.query.matchAll(vtHeadRe)) {
      const vtMethod = (vtMatch[2] || "").toLowerCase();
      if (!vtMatch[3]) {
        issues.push({
          code: "SKD-OPT-001",
          severity: "warning",
          dataSet: ds.name,
          message: `[Набор "${ds.name}"] Виртуальная таблица в СКД указана без скобок параметров и построительных фильтров {...}.`,
          recommendation: "Добавьте скобки параметров и фигурные скобки {Поле КАК Поле} или явно пробросьте &Параметр условия в параметры виртуальной таблицы."
        });
        break;
      }
      const openIdx = (vtMatch.index ?? 0) + vtMatch[0].length - 1;
      let depth = 1;
      let cursor = openIdx + 1;
      while (cursor < ds.query.length && depth > 0) {
        if (ds.query[cursor] === "(") depth++;
        else if (ds.query[cursor] === ")") depth--;
        cursor++;
      }
      const rawArgs = depth === 0 ? ds.query.slice(openIdx + 1, cursor - 1) : ds.query.slice(openIdx + 1);
      const args = [];
      let cur = "";
      let argDepth = 0;
      for (const ch of rawArgs) {
        if (ch === "(" || ch === "{") argDepth++;
        else if (ch === ")" || ch === "}") argDepth = Math.max(0, argDepth - 1);
        if (ch === "," && argDepth === 0) {
          args.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      args.push(cur.trim());
      const condIdx = vtMethod === "обороты" || vtMethod === "остаткииобороты" || vtMethod === "оборотыдткт" || vtMethod === "движенияссубконто" || vtMethod === "данныеграфика" ? 2 : vtMethod === "фактическийпериоддействия" ? 0 : 1;
      const conditionArgs = args.slice(condIdx);
      const hasCurly = conditionArgs.some((a) => a.includes("{")) || /,\s*\{/.test(rawArgs);
      const hasConditionParam = conditionArgs.some((a) => a.includes("&"));
      if (!hasCurly && !hasConditionParam) {
        issues.push({
          code: "SKD-OPT-001",
          severity: "warning",
          dataSet: ds.name,
          message: `[Набор "${ds.name}"] Виртуальная таблица в СКД не содержит построительных параметров отбора {...} или &Параметр.`,
          recommendation: "Добавьте фигурные скобки {Поле КАК Поле} или явно пробросьте &Параметр условия в параметры виртуальной таблицы, чтобы СКД передавала пользовательский отбор в СУБД."
        });
        break;
      }
    }
    if (ds.autoFillFields && /(?:^|\s)ВЫБРАТЬ(?:\s+РАЗЛИЧНЫЕ)?(?:\s+ПЕРВЫЕ\s+\d+)?\s+\*(?=\s|,|$)|(?:\.|,)\s*\*(?=\s|,|$)/i.test(cleanedQuery)) {
      issues.push({
        code: "SKD-OPT-003",
        severity: "info",
        dataSet: ds.name,
        message: `[Набор "${ds.name}"] ВЫБРАТЬ * при включённом Автозаполнение (autoFillFields=true) тянет лишние поля.`,
        recommendation: "Явно перечислите поля в ВЫБРАТЬ или отключите autoFillFields, оставив только необходимые поля СКД."
      });
    }
  }
  let hasIndeterminateFields = false;
  const dataSetFieldMap = /* @__PURE__ */ new Map();
  const allKnownFieldsLower = /* @__PURE__ */ new Set();
  const knownParamsLower = new Set(paramBlocks.map((m) => readTagText(m[1], "name").trim().toLowerCase()).filter(Boolean));
  for (const ds of dataSets) {
    const setFields = new Set(ds.declaredFields.map((f) => f.toLowerCase()));
    if (ds.kind === "DataSetQuery" && ds.query) {
      const parsedSel = extractQuerySelectFields(ds.query);
      if (parsedSel.hasWildcard && ds.autoFillFields && ds.declaredFields.length === 0) {
        hasIndeterminateFields = true;
      }
      for (const f of parsedSel.fields) setFields.add(f.toLowerCase());
      for (const pm of ds.query.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
        knownParamsLower.add(pm[1].toLowerCase());
      }
    } else if (ds.kind === "DataSetObject" && ds.autoFillFields && ds.declaredFields.length === 0) {
      hasIndeterminateFields = true;
    }
    dataSetFieldMap.set(ds.name, setFields);
    for (const f of setFields) allKnownFieldsLower.add(f);
  }
  const calculatedFieldNames = calcBlocks.map((m) => readTagText(m[1], "dataPath").trim()).filter(Boolean);
  for (const cf of calculatedFieldNames) {
    allKnownFieldsLower.add(cf.split(".")[0].toLowerCase());
  }
  for (const linkMatch of links) {
    const linkXml = linkMatch[1] || "";
    const source = readTagText(linkXml, "sourceDataSet").trim();
    const dest = readTagText(linkXml, "destinationDataSet").trim();
    const srcExpr = readTagText(linkXml, "sourceExpression").trim();
    const dstExpr = readTagText(linkXml, "destinationExpression").trim();
    if (objectDataSetNames.has(source) || objectDataSetNames.has(dest)) {
      const involvedObj = objectDataSetNames.has(source) ? source : dest;
      issues.push({
        code: "SKD-OPT-002",
        severity: "warning",
        dataSet: involvedObj,
        message: `Связь наборов "${source}" → "${dest}" использует объектный набор "${involvedObj}": соединение выполняется в памяти сервера 1С.`,
        recommendation: "На больших объёмах замените DataSetObject на передачу таблицы значений во временную таблицу внутри DataSetQuery или ограничьте отбор."
      });
      break;
    }
    if (source && !dataSetsByName.has(source)) {
      issues.push({
        code: "SKD-OPT-002",
        severity: "info",
        dataSet: source,
        message: `Связь ссылается на отсутствующий набор-источник "${source}".`,
        recommendation: "Проверьте имена <sourceDataSet> и <destinationDataSet> в связях наборов данных СКД."
      });
    }
    if (dest && !dataSetsByName.has(dest)) {
      issues.push({
        code: "SKD-LINK-001",
        severity: "warning",
        dataSet: dest,
        message: `Связь ссылается на отсутствующий набор-приёмник "${dest}".`,
        recommendation: "Убедитесь, что имя <destinationDataSet> совпадает с существующим набором данных СКД."
      });
    }
    if (!hasIndeterminateFields) {
      const srcSet = dataSetFieldMap.get(source);
      const dstSet = dataSetFieldMap.get(dest);
      if (srcSet && srcSet.size > 0 && srcExpr) {
        for (const ref of extractExpressionRootRefs(srcExpr).fields) {
          if (!srcSet.has(ref.toLowerCase())) {
            issues.push({
              code: "SKD-LINK-001",
              severity: "warning",
              dataSet: source,
              message: `В связи "${source}" → "${dest}" выражение источника "${srcExpr}" ссылается на отсутствующее поле "${ref}".`,
              recommendation: "Добавьте поле в выборку набора-источника или исправьте <sourceExpression>."
            });
          }
        }
      }
      if (dstSet && dstSet.size > 0 && dstExpr) {
        for (const ref of extractExpressionRootRefs(dstExpr).fields) {
          if (!dstSet.has(ref.toLowerCase())) {
            issues.push({
              code: "SKD-LINK-001",
              severity: "warning",
              dataSet: dest,
              message: `В связи "${source}" → "${dest}" выражение приёмника "${dstExpr}" ссылается на отсутствующее поле "${ref}".`,
              recommendation: "Добавьте поле в выборку набора-приёмника или исправьте <destinationExpression>."
            });
          }
        }
      }
    }
  }
  if (!hasIndeterminateFields && allKnownFieldsLower.size > 0) {
    for (const calcMatch of calcBlocks) {
      const body = calcMatch[1] || "";
      const dp = readTagText(body, "dataPath").trim() || "?";
      const expr = readTagText(body, "expression").trim();
      if (!expr) continue;
      const refs = extractExpressionRootRefs(expr);
      for (const fRef of refs.fields) {
        if (!allKnownFieldsLower.has(fRef.toLowerCase()) && !knownParamsLower.has(fRef.toLowerCase())) {
          issues.push({
            code: "SKD-CALC-001",
            severity: "warning",
            message: `Вычисляемое поле "${dp}" ссылается на поле "${fRef}", отсутствующее в доступных полях наборов данных.`,
            recommendation: `Добавьте "${fRef}" в выборку набора данных (или объявите параметр) и проверьте выражение "${expr}".`
          });
        }
      }
    }
    for (const totMatch of totalBlocks) {
      const body = totMatch[1] || "";
      const dp = readTagText(body, "dataPath").trim();
      const expr = readTagText(body, "expression").trim();
      if (dp && !allKnownFieldsLower.has(dp.split(".")[0].toLowerCase())) {
        issues.push({
          code: "SKD-TOT-001",
          severity: "warning",
          message: `Ресурс (totalField) "${dp}" не найден среди полей наборов и вычисляемых полей СКД.`,
          recommendation: "Проверьте соответствие <dataPath> ресурса именам полей ВЫБРАТЬ или вычисляемых полей."
        });
      }
      if (expr) {
        for (const fRef of extractExpressionRootRefs(expr).fields) {
          if (!allKnownFieldsLower.has(fRef.toLowerCase()) && !knownParamsLower.has(fRef.toLowerCase())) {
            issues.push({
              code: "SKD-TOT-001",
              severity: "warning",
              message: `Формула ресурса "${dp || expr}" ссылается на неизвестное поле "${fRef}".`,
              recommendation: `Убедитесь, что "${fRef}" выбрано в наборе данных СКД.`
            });
          }
        }
      }
    }
  }
  const queryDataSetsCount = dataSets.filter((d) => d.kind === "DataSetQuery").length;
  const objectDataSetsCount = objectDataSetNames.size;
  const lines = [
    "## Анализ схемы СКД (DataCompositionSchema)",
    `Наборов данных: **${dataSets.length}** (запросов: ${queryDataSetsCount}, объектных: ${objectDataSetsCount}), связей: ${links.length}, параметров: ${parametersCount}, вычисляемых полей: ${calculatedFieldsCount}, ресурсов: ${totalFieldsCount}.`,
    ""
  ];
  if (issues.length === 0) {
    lines.push("Проблем оптимизации в запросах и связях СКД не выявлено (проверяются структурные антипаттерны и правила СКД).");
  } else {
    issues.forEach((issue, idx) => {
      const tag = issue.severity === "error" ? "[ОШИБКА]" : issue.severity === "warning" ? "[ВНИМАНИЕ]" : "[ИНФО]";
      lines.push(`${idx + 1}. **${tag} ${issue.code}**: ${issue.message}`);
      lines.push(`   - Рекомендация: ${issue.recommendation}`);
    });
  }
  return {
    schemaRecognized: true,
    dataSetsCount: dataSets.length,
    queryDataSetsCount,
    objectDataSetsCount,
    linksCount: links.length,
    parametersCount,
    calculatedFieldsCount,
    totalFieldsCount,
    issuesCount: issues.length,
    issues,
    report: lines.join("\n")
  };
}

// src/shared/lib/jsonContract.ts
function immutable(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

// src/entities/runner/model/parameters.ts
var FIXTURE_PARAMETERS = ["Дата", "Ссылка"];
var reserved2 = new Set(FIXTURE_PARAMETERS.map((s) => s.toLowerCase()));

// src/entities/runner/model/queryJob.ts
var RUNNER_POLICY = immutable({
  schemaVersion: 1,
  kind: "selected_query_only",
  user: "10001:10001",
  network: "none",
  memoryBytes: 2147483648,
  nanoCpus: 1e9,
  pids: 256,
  deadlineMs: 12e4,
  receiptTtlMs: 3e5,
  readOnlyRoot: true,
  capabilities: "drop_all",
  noNewPrivileges: true,
  seccomp: "docker_builtin",
  cgroupVersion: "2",
  ipc: "private",
  cgroupNamespace: "private",
  hostMounts: false,
  imagePull: "never",
  workTmpfsBytes: 805306368,
  tempTmpfsBytes: 268435456,
  candidateMaxChars: 64e3,
  queryMaxChars: 24e3,
  resultMaxRows: 2e3,
  resultMaxColumns: 64,
  containerLifetimeSeconds: 180,
  autoRemove: true
});
function splitQueryBatchStatements(query) {
  const statements = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (ch === '"') {
      current += ch;
      if (quoted && query[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (!quoted && query.slice(i, i + 2) === "//") {
      while (i < query.length && !/[\r\n]/.test(query[i])) {
        current += query[i];
        i++;
      }
      if (i < query.length) current += query[i];
      continue;
    }
    if (!quoted && ch === ";") {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
      continue;
    }
    current += ch;
  }
  if (quoted) throw new Error("Unterminated query string.");
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

// src/features/skd/model/skdGenerator.ts
var RESOURCE_HINT_RE = /(?:сумма|количество|остаток|оборот|приход|расход|стоимость|цена|вес|объем|объём|долг|выручка|маржа|прибыль|налог|ндс|скидка|amount|qty|quantity|balance|turnover|total|sum|price|weight)/i;
function escapeXmlText2(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeXmlComment(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
}
function normalizeSkdQueryInput(raw) {
  const rawStr = String(raw || "").replace(/^\uFEFF/, "");
  const commentsRemoved = withoutComments(rawStr).trim();
  if (!commentsRemoved) return "";
  let text2 = rawStr.trim();
  if (!/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ|DROP)(?:\s|$)/i.test(commentsRemoved)) {
    const bslAssigned = commentsRemoved.match(/^\s*[А-Яа-яЁёA-Za-z_][\w\u0400-\u04FF.]*\s*=\s*"([\s\S]+)"\s*;?\s*$/);
    if (bslAssigned) {
      text2 = bslAssigned[1].replace(/""/g, '"');
    } else if (commentsRemoved.startsWith('"') && commentsRemoved.endsWith('"') && commentsRemoved.length >= 2) {
      text2 = commentsRemoved.slice(1, -1).replace(/""/g, '"');
    }
  } else if (text2.startsWith('"') && text2.endsWith('"') && text2.length >= 2) {
    text2 = text2.slice(1, -1).replace(/""/g, '"');
  }
  text2 = text2.split(/\r?\n/).map((line) => line.replace(/^(\s*)\|/, "$1 ")).join("\n");
  return withoutComments(text2).trim();
}
function findTopLevelSelectClause(stmt) {
  const modMatch = stmt.match(/^\s*(?:ВЫБРАТЬ|SELECT)(?:\s+(?:РАЗРЕШЕННЫЕ|ALLOWED|РАЗЛИЧНЫЕ|DISTINCT|ПЕРВЫЕ\s+\d+|TOP\s+\d+))*\s+/i);
  if (!modMatch) return "";
  let i = modMatch[0].length;
  let depth = 0;
  let inStr = false;
  const stopRe = /^(?:ИЗ|FROM|ГДЕ|WHERE|СГРУППИРОВАТЬ|GROUP|УПОРЯДОЧИТЬ|ORDER|ИТОГИ|TOTALS|ОБЪЕДИНИТЬ|UNION)(?![\w\u0400-\u04FF])/i;
  while (i < stmt.length) {
    const ch = stmt[i];
    if (ch === '"') {
      if (inStr && stmt[i + 1] === '"') {
        i += 2;
        continue;
      }
      inStr = !inStr;
      i++;
      continue;
    }
    if (!inStr) {
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      else if (depth === 0 && (i === 0 || /\s/.test(stmt[i - 1]))) {
        if (stopRe.test(stmt.slice(i))) {
          return stmt.slice(modMatch[0].length, i).trim();
        }
      }
    }
    i++;
  }
  return stmt.slice(modMatch[0].length).trim();
}
function extractResultSelectColumns(queryText) {
  let stmts;
  try {
    stmts = splitQueryBatchStatements(queryText);
  } catch {
    stmts = queryText.split(";").map((s) => s.trim()).filter(Boolean);
  }
  let resultStmt = "";
  for (let i = stmts.length - 1; i >= 0; i--) {
    const maskedStmt = stmts[i].replace(/"(?:""|[^"])*"/g, '""');
    if (/^\s*(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(stmts[i]) && !/(?:ПОМЕСТИТЬ|INTO)\s+[А-Яа-яЁёA-Za-z_]/i.test(maskedStmt)) {
      resultStmt = stmts[i];
      break;
    }
  }
  if (!resultStmt) return [];
  const clause = findTopLevelSelectClause(resultStmt);
  if (!clause) return [];
  const parts = [];
  let cur = "";
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < clause.length; i++) {
    const ch = clause[i];
    if (ch === '"') {
      cur += ch;
      if (inStr && clause[i + 1] === '"') {
        cur += '"';
        i++;
      } else inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      else if (ch === "," && depth === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const fields = [];
  for (const part of parts) {
    if (/^\*$/.test(part.trim()) || /\.\*$/.test(part.trim())) continue;
    const alias = part.match(/(?:\s+(?:КАК|AS)\s+)([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*$/i)?.[1];
    if (alias) {
      fields.push(alias);
      continue;
    }
    const tail = part.split(".").pop()?.trim() || "";
    const bare = tail.match(/^([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)$/)?.[1];
    if (bare) fields.push(bare);
  }
  return [...new Set(fields)];
}
function generateSkdSchemaXml(input) {
  const queryText = normalizeSkdQueryInput(input.queryText);
  if (!queryText || !/^\s*(?:ВЫБРАТЬ|SELECT|УНИЧТОЖИТЬ|DROP)(?:\s|$)/i.test(queryText) || !/(?:^|;)\s*(?:ВЫБРАТЬ|SELECT)(?:\s|$)/i.test(queryText)) {
    throw new Error("Укажите корректный текст запроса 1С (начинающийся с ВЫБРАТЬ / SELECT) для генерации схемы СКД.");
  }
  const fields = extractResultSelectColumns(queryText);
  const paramSet = /* @__PURE__ */ new Set();
  const cleanForParams = queryText.replace(/"(?:""|[^"])*"/g, '""');
  for (const pm of cleanForParams.matchAll(/&([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/g)) {
    paramSet.add(pm[1]);
  }
  const parameters = [...paramSet];
  const explicitResources = new Set((input.resources || []).map((r) => r.trim().toLowerCase()).filter(Boolean));
  const resources = fields.filter(
    (f) => explicitResources.size > 0 ? explicitResources.has(f.toLowerCase()) : RESOURCE_HINT_RE.test(f)
  );
  const fieldNodes = fields.map((fieldName) => [
    '		<field xsi:type="DataSetFieldField">',
    `			<dataPath>${escapeXmlText2(fieldName)}</dataPath>`,
    `			<field>${escapeXmlText2(fieldName)}</field>`,
    '			<title xsi:type="v8:LocalStringType">',
    `				<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText2(fieldName)}</v8:content></v8:item>`,
    "			</title>",
    "		</field>"
  ].join("\n")).join("\n");
  const totalNodes = resources.map((resName) => [
    "	<totalField>",
    `		<dataPath>${escapeXmlText2(resName)}</dataPath>`,
    `		<expression>Сумма(${escapeXmlText2(resName)})</expression>`,
    "	</totalField>"
  ].join("\n")).join("\n");
  const paramNodes = parameters.map((pName) => [
    "	<parameter>",
    `		<name>${escapeXmlText2(pName)}</name>`,
    '		<title xsi:type="v8:LocalStringType">',
    `			<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText2(pName)}</v8:content></v8:item>`,
    "		</title>",
    "		<useRestriction>false</useRestriction>",
    "	</parameter>"
  ].join("\n")).join("\n");
  const selectedFieldsXml = fields.map((f) => `					<dcsset:item xsi:type="dcsset:SelectedItemField"><dcsset:field>${escapeXmlText2(f)}</dcsset:field></dcsset:item>`).join("\n");
  const reportTitle = (input.title || "ОсновнойОтчётСКД").trim();
  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<DataCompositionSchema xmlns="http://v8.1c.ru/8.1/data-composition-system/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:dcsset="http://v8.1c.ru/8.1/data-composition-system/settings">`,
    "	<dataSource>",
    "		<name>ИсточникДанных1</name>",
    "		<dataSourceType>Local</dataSourceType>",
    "	</dataSource>",
    `	<!-- ${escapeXmlComment(reportTitle)} -->`,
    '	<dataSet xsi:type="DataSetQuery">',
    "		<name>ОсновнойНабор</name>",
    fieldNodes,
    "		<dataSource>ИсточникДанных1</dataSource>",
    "		<query>",
    escapeXmlText2(queryText),
    "</query>",
    `		<autoFillFields>${fields.length === 0 ? "true" : "false"}</autoFillFields>`,
    "	</dataSet>",
    totalNodes,
    paramNodes,
    "	<settingsVariant>",
    "		<dcsset:name>Основной</dcsset:name>",
    '		<dcsset:presentation xsi:type="v8:LocalStringType">',
    `			<v8:item><v8:lang>ru</v8:lang><v8:content>${escapeXmlText2(reportTitle)}</v8:content></v8:item>`,
    "		</dcsset:presentation>",
    "		<dcsset:settings>",
    "			<dcsset:selection>",
    selectedFieldsXml,
    "			</dcsset:selection>",
    "		</dcsset:settings>",
    "	</settingsVariant>",
    "</DataCompositionSchema>"
  ].filter(Boolean);
  void extractAllBslMethods;
  return {
    xml: xmlLines.join("\n"),
    fieldsCount: fields.length,
    resourcesCount: resources.length,
    parametersCount: parameters.length,
    fields,
    resources,
    parameters
  };
}

// src/features/cfe/model/cfeProjectUpgrade.ts
var fs7 = __toESM(require("node:fs"));
var path5 = __toESM(require("node:path"));
var MAX_CFE_BSL_MODULES = 2e3;
var MAX_MODULE_BYTES = 4 * 1024 * 1024;
var MAX_CFE_WALK_DEPTH = 16;
var MAX_CFE_VISITED_DIRS = 5e3;
var MAX_CFE_TOTAL_READ_BYTES = 64 * 1024 * 1024;
function collectBslRelativePaths(rootDir) {
  const out = [];
  const stack = [{ relDir: "", depth: 0 }];
  let visitedDirs = 0;
  while (stack.length > 0 && out.length < MAX_CFE_BSL_MODULES && visitedDirs < MAX_CFE_VISITED_DIRS) {
    const { relDir, depth } = stack.pop();
    visitedDirs += 1;
    const absDir = relDir ? path5.join(rootDir, relDir) : rootDir;
    let entries;
    try {
      entries = fs7.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relChild = relDir ? path5.join(relDir, entry.name) : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name === ".git" || entry.name === "node_modules" || depth >= MAX_CFE_WALK_DEPTH) continue;
        stack.push({ relDir: relChild, depth: depth + 1 });
      } else if (entry.isFile() && /\.(?:bsl|os)$/i.test(entry.name)) {
        out.push(relChild);
        if (out.length >= MAX_CFE_BSL_MODULES) break;
      }
    }
  }
  return out;
}
function resolveMatchingVendorModule(extRelPath, vendorRoot) {
  const norm = extRelPath.replace(/\\/g, "/");
  const candidates = /* @__PURE__ */ new Set([norm]);
  const strippedCfe = norm.replace(/^(?:src\/)?(?:cfe|extensions|расширения)\/[^/]+\//i, "");
  candidates.add(strippedCfe);
  candidates.add(norm.replace(/^src\//i, ""));
  candidates.add(path5.posix.join("src", strippedCfe));
  candidates.add(path5.posix.join("src", "cf", strippedCfe));
  candidates.add(path5.posix.join("cf", strippedCfe));
  for (const rel of candidates) {
    const candidateAbs = path5.resolve(vendorRoot, rel);
    const relCheck = path5.relative(vendorRoot, candidateAbs);
    if (!relCheck || relCheck.startsWith("..") || path5.isAbsolute(relCheck)) continue;
    try {
      const st = fs7.lstatSync(candidateAbs);
      if (st.isSymbolicLink()) continue;
      if (st.isFile() && st.size <= MAX_MODULE_BYTES) {
        const realFile = fs7.realpathSync(candidateAbs);
        const realCheck = path5.relative(vendorRoot, realFile);
        if (!realCheck.startsWith("..") && !path5.isAbsolute(realCheck)) {
          return { vendorPath: realFile, relativePath: rel };
        }
      }
    } catch {
    }
  }
  return void 0;
}
function auditCfeProjectUpgrade(input) {
  const baseRoot = input.workspacePath?.trim() || void 0;
  const extRoot = assertAllowedMcpPath(input.extensionRootPath, baseRoot);
  const newVendorRoot = assertAllowedMcpPath(input.newVendorRootPath, baseRoot);
  const oldVendorRoot = input.oldVendorRootPath?.trim() ? assertAllowedMcpPath(input.oldVendorRootPath, baseRoot) : void 0;
  if (!fs7.statSync(extRoot).isDirectory()) {
    throw new Error("extensionRootPath должен указывать на папку выгрузки расширения (.CFE).");
  }
  if (!fs7.statSync(newVendorRoot).isDirectory()) {
    throw new Error("newVendorRootPath должен указывать на папку выгрузки нового релиза типовой конфигурации.");
  }
  const bslRelFiles = collectBslRelativePaths(extRoot);
  const findings = [];
  let modulesWithInterceptors = 0;
  let criticalCount = 0;
  let warningCount = 0;
  let totalBytesRead = 0;
  for (const rel of bslRelFiles) {
    if (totalBytesRead >= MAX_CFE_TOTAL_READ_BYTES) break;
    const absExt = path5.join(extRoot, rel);
    let stats;
    try {
      stats = fs7.statSync(absExt);
    } catch {
      continue;
    }
    if (!stats.isFile() || stats.size > MAX_MODULE_BYTES) continue;
    if (totalBytesRead + stats.size > MAX_CFE_TOTAL_READ_BYTES) break;
    totalBytesRead += stats.size;
    const extCode = fs7.readFileSync(absExt, "utf8");
    const extInterceptors = extractAllBslMethods(extCode).filter((m) => Boolean(m.extensionAnnotation));
    if (extInterceptors.length === 0) continue;
    modulesWithInterceptors += 1;
    const matchedNew = resolveMatchingVendorModule(rel, newVendorRoot);
    if (!matchedNew) {
      criticalCount += 1;
      findings.push({
        relativePath: rel.replace(/\\/g, "/"),
        vendorRelativePath: rel.replace(/\\/g, "/"),
        interceptorsCount: extInterceptors.length,
        status: "missing_vendor_module",
        issues: [{
          code: "CFE-PRJ-001",
          severity: "critical",
          line: 1,
          message: `Заимствованный модуль "${rel}" отсутствует в новом релизе конфигурации поставщика.`,
          recommendation: "Проверьте, был ли модуль удалён или переименован поставщиком, и перенесите перехваты вручную."
        }]
      });
      continue;
    }
    const newVendorCode = fs7.readFileSync(matchedNew.vendorPath, "utf8");
    totalBytesRead += Buffer.byteLength(newVendorCode, "utf8");
    const matchedOld = oldVendorRoot ? resolveMatchingVendorModule(rel, oldVendorRoot) : void 0;
    const oldVendorCode = matchedOld ? fs7.readFileSync(matchedOld.vendorPath, "utf8") : void 0;
    if (oldVendorCode) totalBytesRead += Buffer.byteLength(oldVendorCode, "utf8");
    const single = analyzeCfeUpgradeConflicts({
      extensionModuleCode: extCode,
      newVendorModuleCode: newVendorCode,
      oldVendorModuleCode: oldVendorCode
    });
    criticalCount += single.criticalCount;
    warningCount += single.warningCount;
    if (single.conflictsCount > 0) {
      findings.push({
        relativePath: rel.replace(/\\/g, "/"),
        vendorRelativePath: matchedNew.relativePath,
        interceptorsCount: single.interceptorsCount,
        status: single.status,
        issues: single.conflicts
      });
    }
  }
  const status = criticalCount > 0 ? "conflicts" : warningCount > 0 ? "warnings" : "clean";
  const reportLines = [
    "## Пакетный аудит расширения CFE при обновлении конфигурации",
    `BSL-модулей в расширении: **${bslRelFiles.length}**, с перехватами (&Вместо/&Перед/&После/&ИзменениеИКонтроль): **${modulesWithInterceptors}**.`,
    `Затронуто модулей с расхождениями: **${findings.length}** (критичных: **${criticalCount}**, предупреждений: **${warningCount}**).`,
    ""
  ];
  if (findings.length === 0) {
    reportLines.push("Конфликтов перехватов между расширением и новым релизом типовой конфигурации не выявлено.");
  } else {
    for (const mod of findings.slice(0, 80)) {
      reportLines.push(`### \`${mod.relativePath}\` (${mod.interceptorsCount} перехватов)`);
      for (const iss of mod.issues) {
        const tag = iss.severity === "critical" ? "[КРИТИЧНО]" : "[ВНИМАНИЕ]";
        reportLines.push(`- **${tag} ${iss.code}** (стр. ${iss.line}): ${iss.message}`);
        reportLines.push(`  - Рекомендация: ${iss.recommendation}`);
      }
      reportLines.push("");
    }
    if (findings.length > 80) {
      reportLines.push(`_Показано 80 из ${findings.length} затронутых модулей._`);
    }
  }
  return {
    modulesScanned: bslRelFiles.length,
    modulesWithInterceptors,
    affectedModulesCount: findings.length,
    criticalCount,
    warningCount,
    status,
    modules: findings,
    report: reportLines.join("\n")
  };
}

// src/features/module-passport/model/modulePassport.ts
function classifyModuleRole(methodNames, moduleName) {
  const lowerSet = new Set(methodNames.map((m) => m.toLowerCase()));
  if (lowerSet.has("обработкапроведения")) return "Модуль проведения документа / формирование движений по регистрам";
  if (lowerSet.has("присозданиинасервере") || lowerSet.has("oncreateatserver")) return "Модуль управляемой формы (UI-логика клиента и сервера)";
  if (lowerSet.has("призаписи") || lowerSet.has("обработкапроверкизаполнения")) return "Модуль объекта (валидация и транзакционная запись)";
  if (/http|rest|web/i.test(moduleName)) return "Интеграционный модуль / веб-сервис";
  return "Общий модуль / прикладная бизнес-логика BSL";
}
function generateModulePassport(input) {
  const code = String(input.code || "");
  if (!code.trim()) {
    throw new Error("Передайте непустой BSL-код модуля для построения бизнес-паспорта.");
  }
  const moduleName = (input.moduleName || "МодульBSL").trim();
  const methods = extractAllBslMethods(code);
  const exportedMethods = methods.filter((m) => m.isExport);
  const moduleRole = classifyModuleRole(methods.map((m) => m.name), moduleName);
  const codeWithoutComments = code.replace(/"(?:""|[^"\r\n])*"|\/\/[^\r\n]*/g, (m) => m.startsWith('"') ? m : "");
  const maskedCode = code.replace(/"(?:""|[^"\r\n])*"|\/\/[^\r\n]*/g, (m) => m.startsWith('"') ? '""' : "");
  const registerSet = /* @__PURE__ */ new Set();
  const writeFlags = /* @__PURE__ */ new Map();
  const varToReg = /* @__PURE__ */ new Map();
  for (const m of maskedCode.matchAll(/(?:Движения|RegisterRecords)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)/gi)) {
    const regName = m[1];
    if (!["записать", "write", "очистить", "clear", "прочитать", "read"].includes(regName.toLowerCase())) {
      registerSet.add(regName);
      if (!writeFlags.has(regName)) writeFlags.set(regName, /* @__PURE__ */ new Set());
    }
  }
  for (const m of maskedCode.matchAll(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*=\s*(?:Движения|RegisterRecords)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*(?:Добавить|Add)\s*\(/gi)) {
    varToReg.set(m[1].toLowerCase(), m[2]);
  }
  for (const m of maskedCode.matchAll(/([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*(?:ВидДвижения|RecordType)\s*=\s*(?:ВидДвиженияНакопления|AccumulationRecordType)\s*\.\s*(Приход|Расход|Receipt|Expense)/gi)) {
    const regName = varToReg.get(m[1].toLowerCase());
    const kind = /Приход|Receipt/i.test(m[2]) ? "Приход" : "Расход";
    if (regName && writeFlags.has(regName)) {
      writeFlags.get(regName).add(kind);
    }
  }
  if (registerSet.size === 1) {
    const onlyReg = [...registerSet][0];
    for (const m of maskedCode.matchAll(/(?:ВидДвиженияНакопления|AccumulationRecordType)\s*\.\s*(Приход|Расход|Receipt|Expense)/gi)) {
      writeFlags.get(onlyReg)?.add(/Приход|Receipt/i.test(m[1]) ? "Приход" : "Расход");
    }
  }
  const registersAffected = [...registerSet];
  const tableSet = /* @__PURE__ */ new Set();
  const metadataPrefixPattern = "(?:Справочник|Документ|РегистрНакопления|РегистрСведений|РегистрБухгалтерии|РегистрРасчета|Перечисление|ПланВидовХарактеристик|ПланСчетов|ПланВидовРасчета|ПланОбмена|БизнесПроцесс|Задача|Константа|ЖурналДокументов|Catalog|Document|AccumulationRegister|InformationRegister|AccountingRegister|CalculationRegister|Enum|ChartOfCharacteristicTypes|ChartOfAccounts|ChartOfCalculationTypes|ExchangePlan|BusinessProcess|Task|Constant|DocumentJournal)";
  const tableRegex = new RegExp(`(?:ИЗ|СОЕДИНЕНИЕ|FROM|JOIN)\\s+(${metadataPrefixPattern}\\.[А-Яа-яЁёA-Za-z0-9_]+(?:\\.[А-Яа-яЁёA-Za-z0-9_]+)?)`, "gi");
  for (const src of querySources(codeWithoutComments)) {
    const execSql = queryExecutable(src.text);
    for (const tm of execSql.matchAll(tableRegex)) {
      tableSet.add(tm[1]);
    }
  }
  const queriedTables = [...tableSet];
  const foSet = /* @__PURE__ */ new Set();
  for (const m of codeWithoutComments.matchAll(/ПолучитьФункциональнуюОпцию(?:ИЗначение)?\s*\(\s*"([^"]+)"/gi)) {
    foSet.add(m[1]);
  }
  const functionalOptions = [...foSet];
  const accessChecks = [];
  if (/ПравоДоступа\s*\(/i.test(maskedCode)) accessChecks.push("Явная проверка `ПравоДоступа(...)`");
  if (/УстановитьПривилегированныйРежим\s*\(\s*(?:Истина|True)/i.test(maskedCode)) accessChecks.push("Внимание: используется `УстановитьПривилегированныйРежим(Истина)` (обход RLS)");
  if (/ОбменДанными\.Загрузка/i.test(maskedCode)) accessChecks.push("Учитывается флаг `ОбменДанными.Загрузка`");
  let roundingRisksCount = 0;
  const riskNotes = [];
  if (/(?:Для\s+Каждого|Пока)(?:\s|$)[\s\S]{0,600}(?:Окр\s*\(|Round\s*\()/i.test(maskedCode) && !/ОстатокКопеек|Распредел|РазницаКопеек|Максимальн/i.test(maskedCode)) {
    roundingRisksCount += 1;
    riskNotes.push("В цикле используется округление `Окр(...)` — проверьте распределение погрешности копеек на последнюю/крупнейшую строку.");
  }
  const stdIssues = StandardsChecker.auditCode(code).filter((i) => i.rule !== "INPUT-EMPTY");
  const safeNodeLabel = (label) => label.replace(/\\/g, "\\\\").replace(/[\r\n\t]+/g, " ").replace(/["`\[\]()<>{}#;]/g, "").trim() || "node";
  const safeModuleTitle = moduleName.replace(/[`\r\n]/g, "");
  const mermaidLines = ["```mermaid", "flowchart LR", `    Src["${safeNodeLabel(moduleName)}"]`];
  if (queriedTables.length > 0) {
    queriedTables.slice(0, 6).forEach((tbl, idx) => {
      mermaidLines.push(`    Q${idx}["Чтение: ${safeNodeLabel(tbl)}"] --> Src`);
    });
  }
  if (registersAffected.length > 0) {
    registersAffected.slice(0, 6).forEach((reg, idx) => {
      const kinds = [...writeFlags.get(reg) || []];
      const edgeLabel = kinds.length ? kinds.join("/") : "Движения";
      mermaidLines.push(`    Src -->|${safeNodeLabel(edgeLabel)}| R${idx}["Регистр: ${safeNodeLabel(reg)}"]`);
    });
  } else if (exportedMethods.length > 0) {
    exportedMethods.slice(0, 4).forEach((m, idx) => {
      mermaidLines.push(`    Src --> API${idx}["${safeNodeLabel(m.name)}()"]`);
    });
  } else {
    mermaidLines.push('    Src --> Logic["Выполнение алгоритма модуля"]');
  }
  mermaidLines.push("```");
  const mermaidDiagram = mermaidLines.join("\n");
  const mdLines = [
    `## Бизнес-паспорт модуля: \`${safeModuleTitle}\``,
    `**Назначение:** ${moduleRole}`,
    input.metadata && !input.metadata.isDemoFallback && input.metadata.name ? `**Конфигурация:** ${input.metadata.name}` : "",
    "",
    "### 1. Публичный интерфейс и обработчики",
    methods.length > 0 ? methods.slice(0, 20).map((m) => `- ${m.isAsync ? "Асинх " : ""}${m.isFunction ? "Функция" : "Процедура"} \`${m.name}(${m.parameters.join(", ")})\`${m.isExport ? " **Экспорт**" : ""}${m.compilationDirective ? ` \`${m.compilationDirective}\`` : ""}`).join("\n") : "- Исполняемый код верхнего уровня без выделенных процедур.",
    "",
    "### 2. Движения по регистрам и данные",
    registersAffected.length > 0 ? registersAffected.map((r) => `- Записывает движения в регистр \`${r}\``).join("\n") : "- Прямые записи в `Движения.<Регистр>` не обнаружены.",
    queriedTables.length > 0 ? `- Читает таблицы запросами: ${queriedTables.map((t) => `\`${t}\``).join(", ")}` : "- Запросы к таблицам БД в модуле не обнаружены.",
    "",
    "### 3. Схема потоков данных (Mermaid)",
    mermaidDiagram,
    "",
    "### 4. Права, функциональные опции и риски",
    functionalOptions.length > 0 ? `- Функциональные опции: ${functionalOptions.map((f) => `\`${f}\``).join(", ")}` : "- Функциональные опции не проверяются явно.",
    ...accessChecks.length > 0 ? accessChecks.map((c) => `- ${c}`) : ["- Особых привилегированных режимов / проверок прав не обнаружено."],
    ...riskNotes.map((r) => `- **Риск точности расчёта:** ${r}`),
    `- Замечаний локального аудита ИТС: **${stdIssues.length}**${stdIssues.length > 0 ? ` (${stdIssues.slice(0, 3).map((i) => `${i.rule} стр.${i.line}`).join(", ")})` : ""}.`
  ].filter((line) => line !== "");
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
    report: mdLines.join("\n")
  };
}

// src/features/yaxunit/model/yaxunitGenerator.ts
function sanitizeId(raw) {
  let cleaned = (raw || "Метод").replace(/[^А-Яа-яЁёA-Za-z0-9_]/g, "_") || "Метод";
  if (/^\d/.test(cleaned)) cleaned = `_${cleaned}`;
  return cleaned;
}
function extractParamVarName(rawDecl) {
  const clean = String(rawDecl || "").replace(/^\s*(?:Знач|Val)(?![\w\u0400-\u04FF])\s*/i, "").replace(/\s*=[\s\S]*$/, "").trim();
  return sanitizeId(clean || "Параметр");
}
function sanitizeModuleIdentifier(rawModuleName) {
  const raw = String(rawModuleName || "").trim();
  if (!raw) return "ТестируемыйМодуль";
  const noExt = raw.replace(/\.(?:bsl|os|1c)$/i, "");
  const pathParts = noExt.split(/[\\/]/).filter(Boolean);
  const meaningful = [...pathParts].reverse().find((p) => !/^(?:ext|module|objectmodule|recordsetmodule|managermodule)$/i.test(p)) || pathParts[pathParts.length - 1] || noExt;
  const tail = meaningful.split(".").pop()?.trim() || meaningful;
  return sanitizeId(tail);
}
function defaultArgValue(paramName) {
  const low = paramName.toLowerCase();
  if (/^(отказ|cancel|это|флаг|булево|is|has)/i.test(low)) return "Ложь";
  if (/^(количество|сумма|цена|ставка|курс|число|индекс|qty|sum|count|amount)/i.test(low)) return "10";
  if (/^(дата|период|начало|окончание|date)/i.test(low)) return "Дата(2026, 1, 15)";
  if (/^(массив|список|таблица|структура)/i.test(low)) return "Новый Массив";
  return `"Тест_${sanitizeId(paramName)}"`;
}
function generateYAxUnitTest(input) {
  const code = String(input.code || "");
  if (!code.trim()) {
    throw new Error("Передайте BSL-код модуля для генерации unit-тестов YAxUnit.");
  }
  const methods = extractAllBslMethods(code);
  const desired = (input.targetMethod || "").trim().toLowerCase();
  const candidates = desired ? methods.filter((m) => m.name.toLowerCase() === desired && (m.isExport || input.isObjectModule)) : methods.filter((m) => m.isExport);
  const selected = candidates.slice(0, 6);
  const modPrefix = sanitizeModuleIdentifier(input.moduleName);
  const extDeps = /* @__PURE__ */ new Set();
  const ownNames = new Set(methods.map((m) => m.name.toLowerCase()));
  const executableCode = queryExecutable(code);
  for (const cm of executableCode.matchAll(/(?<![\w\u0400-\u04FF.])([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\.\s*([А-Яа-яЁёA-Za-z_][А-Яа-яЁёA-Za-z0-9_]*)\s*\(/g)) {
    const obj = cm[1];
    if (/^(?:Запрос|ТаблицаЗначений|Массив|Соответствие|Структура|СтрокиКлиентСервер|МенеджерВременныхТаблиц|Объект|ЭтаФорма|Элементы|Документы|Справочники|РегистрыНакопления|РегистрыСведений|ЮТест|Мокито)$/i.test(obj)) continue;
    if (!ownNames.has(obj.toLowerCase())) {
      extDeps.add(`${obj}.${cm[2]}`);
    }
  }
  const mockedDependencies = [...extDeps].slice(0, 8);
  const regLines = [
    "#Область ПрограммныйИнтерфейс",
    "",
    "Процедура ИсполняемыеСценарии() Экспорт"
  ];
  const implLines = [
    "#КонецОбласти",
    "",
    "#Область ТестовыеСценарии",
    ""
  ];
  let scenariosCount = 0;
  if (selected.length === 0) {
    scenariosCount = 1;
    const testProc = `Тест_${modPrefix}_БазовыйСценарий`;
    regLines.push(`	ЮТТесты.ДобавитьТест("${testProc}");`);
    implLines.push(
      `Процедура ${testProc}() Экспорт`,
      `	НачатьТранзакцию();`,
      `	Попытка`,
      `		// Примечание: в модуле не найдено экспортных методов для прямого внешнего вызова (приватные методы тестируются через публичный API или объект конфигурации).`,
      `		ТестируемыйОбъект = Новый Структура; // Замените на создание объекта через ЮТест.Данные()`,
      `		ЮТест.ОжидаетЧто(ТестируемыйОбъект).Заполнено();`,
      `	Исключение`,
      `		Если ТранзакцияАктивна() Тогда`,
      `			ОтменитьТранзакцию();`,
      `		КонецЕсли;`,
      `		ВызватьИсключение;`,
      `	КонецПопытки;`,
      `	Если ТранзакцияАктивна() Тогда`,
      `		ОтменитьТранзакцию();`,
      `	КонецЕсли;`,
      `КонецПроцедуры`,
      ""
    );
  } else {
    for (const m of selected) {
      const isPosting = m.name.toLowerCase() === "обработкапроведения";
      const cleanName = sanitizeId(m.name);
      const paramNames = m.parameters.map(extractParamVarName);
      const argsInit = paramNames.map((name) => `		${name} = ${defaultArgValue(name)};`);
      const argsCall = paramNames.join(", ");
      const callTarget = input.isObjectModule ? `ТестируемыйОбъект.${m.name}(${argsCall})` : `${modPrefix}.${m.name}(${argsCall})`;
      scenariosCount += 1;
      const posName = `Тест_${cleanName}_ПоложительныйСценарий`;
      regLines.push(`	ЮТТесты.ДобавитьТест("${posName}");`);
      implLines.push(`Процедура ${posName}() Экспорт`);
      implLines.push(`	НачатьТранзакцию();`);
      implLines.push(`	Попытка`);
      if (mockedDependencies.length > 0 && !isPosting) {
        implLines.push(`		// Мокито.Обучение(${mockedDependencies[0].split(".")[0]}).Когда("${mockedDependencies[0].split(".")[1]}").Вернуть(Истина);`);
      }
      if (input.isObjectModule && !isPosting) {
        implLines.push(`		// Инициализируйте ссылку/объект конфигурации перед вызовом:`);
        implLines.push(`		ТестируемыйОбъект = Неопределено;`);
      }
      implLines.push(...argsInit);
      if (input.isObjectModule || isPosting) {
        implLines.push(`		// Создайте фикстуру через ЮТест.Данные() или конструктор объекта конфигурации и вызовите ${callTarget}`);
        implLines.push(`		Отказ = Ложь;`);
        implLines.push(`		ЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
      } else if (m.isFunction) {
        implLines.push(`		Результат = ${callTarget};`);
        implLines.push(`		ЮТест.ОжидаетЧто(Результат).НеРавно(Неопределено);`);
      } else {
        implLines.push(`		${callTarget};`);
        if (paramNames.some((p) => /^отказ$/i.test(p))) {
          implLines.push(`		ЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
        } else {
          implLines.push(`		ЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
        }
      }
      implLines.push(`	Исключение`);
      implLines.push(`		Если ТранзакцияАктивна() Тогда`);
      implLines.push(`			ОтменитьТранзакцию();`);
      implLines.push(`		КонецЕсли;`);
      implLines.push(`		ВызватьИсключение;`);
      implLines.push(`	КонецПопытки;`);
      implLines.push(`	Если ТранзакцияАктивна() Тогда`);
      implLines.push(`		ОтменитьТранзакцию();`);
      implLines.push(`	КонецЕсли;`);
      implLines.push(`КонецПроцедуры`, "");
      if (paramNames.length > 0 || isPosting) {
        scenariosCount += 1;
        const negName = `Тест_${cleanName}_ГраничныеДанные`;
        regLines.push(`	ЮТТесты.ДобавитьТест("${negName}");`);
        implLines.push(`Процедура ${negName}() Экспорт`);
        implLines.push(`	НачатьТранзакцию();`);
        implLines.push(`	Попытка`);
        if (input.isObjectModule && !isPosting) {
          implLines.push(`		ТестируемыйОбъект = Неопределено; // Подставьте тестовый объект ЮТест.Данные()`);
        }
        const edgeArgs = paramNames.map((name) => `		${name} = ${/^отказ$/i.test(name) ? "Ложь" : /^(количество|сумма|цена)/i.test(name) ? "0" : "Неопределено"};`);
        implLines.push(...edgeArgs);
        if (isPosting || input.isObjectModule) {
          implLines.push(`		// Проверьте поведение объекта при граничных/нулевых аргументах`);
          implLines.push(`		Отказ = Ложь;`);
          implLines.push(`		ЮТест.ОжидаетЧто(Отказ).ЭтоЛожь();`);
        } else if (m.isFunction) {
          implLines.push(`		РезультатГраничный = ${callTarget};`);
          implLines.push(`		ЮТест.ОжидаетЧто(РезультатГраничный).НеРавно(Неопределено);`);
        } else {
          implLines.push(`		${callTarget};`);
          implLines.push(`		ЮТест.ОжидаетЧто(Истина).Равно(Истина);`);
        }
        implLines.push(`	Исключение`);
        implLines.push(`		// Ожидаемое контролируемое исключение при некорректных граничных аргументах допустимо`);
        implLines.push(`	КонецПопытки;`);
        implLines.push(`	Если ТранзакцияАктивна() Тогда`);
        implLines.push(`		ОтменитьТранзакцию();`);
        implLines.push(`	КонецЕсли;`);
        implLines.push(`КонецПроцедуры`, "");
      }
    }
  }
  regLines.push("КонецПроцедуры", "");
  implLines.push("#КонецОбласти");
  return {
    code: [...regLines, ...implLines].join("\n"),
    testedMethodsCount: selected.length,
    scenariosCount,
    mockedDependencies
  };
}

// src/entities/toolbox/api/executeTool.ts
var MAX_METADATA_JSON_CHARS = 55e3;
var DEFAULT_METADATA_LIMIT = 100;
var MAX_METADATA_LIMIT = 250;
function splitCamelCase(value) {
  return value.replace(/([а-яёa-z])([А-ЯЁA-Z])/g, "$1 $2").replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, "$1 $2");
}
function toCompactMetadataObject(obj) {
  return {
    kind: obj.kind,
    name: obj.name,
    ...obj.synonym ? { synonym: obj.synonym } : {},
    ...obj.registerType ? { registerType: obj.registerType } : {},
    fieldsCount: obj.fields?.length ?? 0,
    tabularSectionsCount: obj.tabularSections?.length ?? 0
  };
}
async function executeTool(name, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("arguments должен быть объектом.");
  const text2 = (key, required = true) => {
    const value = args[key];
    if ((value === void 0 || value === null) && !required) return "";
    if (typeof value !== "string" || required && !value.trim()) throw new Error(`Укажите ${key}.`);
    if (value.length > 5e5) throw new Error(`${key}: максимум 500000 символов.`);
    return value;
  };
  const strings = (key, required = false) => {
    const value = args[key];
    if ((value === void 0 || value === null) && !required) return [];
    if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || v.length > 5e4) || value.length > 100) throw new Error(`${key} должен быть массивом строк (до 100 элементов, до 50000 символов).`);
    return value;
  };
  const boolean = (key, fallback) => {
    const value = args[key];
    if (value === void 0 || value === null) return fallback;
    if (typeof value !== "boolean") throw new Error(`${key} должен быть логическим значением.`);
    return value;
  };
  const integer = (key, fallback, min, max) => {
    const value = args[key];
    if (value === void 0 || value === null) return fallback;
    if (typeof value !== "number" || !Number.isInteger(value) || value < min) {
      throw new Error(`${key} должен быть целым числом >= ${min}.`);
    }
    return max !== void 0 ? Math.min(max, value) : value;
  };
  switch (name) {
    case "1c_audit_standards": {
      const issues = StandardsChecker.auditCode(text2("code"), { disabledRules: strings("disabledRules") });
      return { issuesCount: issues.length, issues, report: StandardsChecker.formatAuditReport(issues) };
    }
    case "1c_build_batch_query": {
      const root = text2("workspacePath", false);
      const metadata = root ? await MetadataScanner.scanWorkspace(root) : void 0;
      return { queryCode: QueryBuilder.generateBatchQuery({ entityName: text2("entityName"), tabularSection: text2("tabularSection"), registerName: text2("registerName"), fields: strings("fields", true), registerType: text2("registerType", false) || "Остатки", includeScaffolding: boolean("includeScaffolding", true), sourceMode: text2("sourceMode", false) || "document", metadata }) };
    }
    case "1c_inspect_query":
      return QueryBuilder.inspectQuery(text2("queryText"));
    case "1c_refactor_query":
      return QueryBuilder.refactorQuery(text2("rawQuery"));
    case "1c_generate_extension": {
      const rawCompDir = text2("compilationDirective", false);
      const allowedCompDirs = ["&НаКлиенте", "&НаСервере", "&НаКлиентеНаСервереБезКонтекста", "&НаСервереБезКонтекста"];
      if (rawCompDir && !allowedCompDirs.includes(rawCompDir)) {
        throw new Error("compilationDirective должен быть &НаКлиенте, &НаСервере, &НаКлиентеНаСервереБезКонтекста или &НаСервереБезКонтекста.");
      }
      return {
        code: ExtensionGenerator.generateInterceptor({
          targetMethod: text2("targetMethod"),
          directive: text2("directive"),
          moduleType: text2("moduleType", false) || "МодульОбъекта",
          isFunction: boolean("isFunction", false),
          parameters: strings("parameters"),
          compilationDirective: rawCompDir || void 0,
          customLogic: text2("customLogic", false) || void 0,
          originalMethodCode: text2("originalMethodCode", false) || void 0,
          removeSnippet: text2("removeSnippet", false) || void 0,
          insertAfterSnippet: text2("insertAfterSnippet", false) || void 0
        })
      };
    }
    case "1c_bsp_search": {
      const rawQuery = text2("query", false);
      const root = text2("workspacePath", false);
      const metadata = root ? await MetadataScanner.scanWorkspace(root) : void 0;
      return BSPHelper.searchMethods(rawQuery, metadata);
    }
    case "1c_scan_metadata": {
      const root = text2("workspacePath");
      const offset = integer("offset", 0, 0);
      const limit = integer("limit", DEFAULT_METADATA_LIMIT, 1, MAX_METADATA_LIMIT);
      const kindFilter = text2("kind", false).trim().toLowerCase();
      const queryTokens = text2("query", false).trim().toLowerCase().split(/\s+/).filter(Boolean);
      const compact = boolean("compact", true);
      if (boolean("forceRefresh", false)) {
        MetadataScanner.clearCache(root);
      }
      const metadata = await MetadataScanner.scanWorkspace(root);
      const filtered = metadata.objects.filter((obj) => {
        if (kindFilter && obj.kind.toLowerCase() !== kindFilter) return false;
        if (queryTokens.length === 0) return true;
        const rawObjText = `${obj.kind} ${obj.name} ${obj.synonym || ""}`;
        const haystack = `${rawObjText} ${splitCamelCase(rawObjText)}`.toLowerCase();
        return queryTokens.every((token) => haystack.includes(token));
      });
      const totalObjects = filtered.length;
      const pageRaw = filtered.slice(offset, offset + limit);
      let pageObjects = compact ? pageRaw.map(toCompactMetadataObject) : pageRaw.slice();
      let summary = MetadataScanner.formatForPrompt({ ...metadata, objects: pageRaw });
      if (summary.length > 4e3) {
        summary = summary.slice(0, 4e3) + "\n// ...";
      }
      const buildPayload = (items, currentSummary, isTruncated) => {
        const returnedCount = items.length;
        const hasMore = offset + returnedCount < totalObjects;
        return {
          configName: metadata.name,
          version: metadata.version,
          objectsCount: totalObjects,
          totalObjects,
          returnedCount,
          offset,
          limit,
          hasMore,
          nextOffset: hasMore ? offset + returnedCount : null,
          truncated: isTruncated,
          compact,
          objects: items,
          isDemoFallback: false,
          summary: currentSummary
        };
      };
      let truncated = false;
      let payload = buildPayload(pageObjects, summary, truncated);
      if (JSON.stringify(payload, null, 2).length > MAX_METADATA_JSON_CHARS) {
        truncated = true;
        summary = "";
        payload = buildPayload(pageObjects, summary, truncated);
      }
      if (JSON.stringify(payload, null, 2).length > MAX_METADATA_JSON_CHARS && pageObjects.length > 0) {
        truncated = true;
        let low = 0;
        let high = pageObjects.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          const candidate = buildPayload(pageObjects.slice(0, mid), summary, true);
          if (JSON.stringify(candidate, null, 2).length <= MAX_METADATA_JSON_CHARS) {
            low = mid;
          } else {
            high = mid - 1;
          }
        }
        if (low === 0 && pageRaw.length > 0) {
          const compactSingle = buildPayload([toCompactMetadataObject(pageRaw[0])], summary, true);
          payload = JSON.stringify(compactSingle, null, 2).length <= MAX_METADATA_JSON_CHARS ? compactSingle : buildPayload([], summary, true);
        } else {
          pageObjects = pageObjects.slice(0, low);
          payload = buildPayload(pageObjects, summary, true);
        }
      }
      return payload;
    }
    case "1c_generate_bdd_feature": {
      const entity = text2("entityName", false), prompt = text2("prompt", false);
      const spec = BDDGenerator.generateDocumentScenario(entity || prompt, text2("tabularSection", false), text2("registerName", false));
      if (prompt) spec.scenarios[0].description = [spec.scenarios[0].description, prompt].filter(Boolean).join("\n");
      spec.scenarios[0].steps = parseVanessaSteps(text2("stepsText", false));
      const stepCount = spec.scenarios[0].steps.length;
      return { feature: BDDGenerator.generateFeature(spec), draft: true, stepCount, executionVerified: false, status: stepCount ? "steps-unverified" : "requirements-only" };
    }
    case "1c_analyze_tech_log": {
      const logPath = text2("logPath", false);
      const topN = integer("topN", 5, 1, 20);
      if (logPath) {
        const workspacePath = text2("workspacePath", false) || void 0;
        if (!workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
          throw new Error("Для чтения logPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.");
        }
        return TechLogAnalyzer.analyzeLogPath(logPath, { workspacePath, topN });
      }
      const rawLog = text2("rawLog");
      const events = TechLogAnalyzer.parseLog(rawLog);
      const diagnoses = TechLogAnalyzer.diagnose(events);
      const lockGraph = TechLogAnalyzer.buildLockWaitGraph(events);
      const topOffenders = TechLogAnalyzer.summarizeTopOffenders(events, topN);
      const report = lockGraph.edgesCount > 0 || events.length > 1 ? TechLogAnalyzer.formatExtendedReport(diagnoses, events.length, { lockGraph, topOffenders }) : TechLogAnalyzer.formatReport(diagnoses, events.length);
      return { eventsFound: events.length, diagnosesCount: diagnoses.length, diagnoses, lockGraph, topOffenders, report };
    }
    case "1c_review_git_diff": {
      const workspacePath = text2("workspacePath", false);
      const diffText = text2("diffText", false);
      if (!workspacePath.trim() && !diffText.trim()) {
        throw new Error("Укажите workspacePath или diffText.");
      }
      const staged = boolean("staged", false);
      const baseRef = text2("baseRef", false) || void 0;
      const disabledRules = strings("disabledRules");
      const outputFormat = (text2("outputFormat", false) || "markdown").toLowerCase();
      if (!["markdown", "sarif", "gitlab", "junit"].includes(outputFormat)) {
        throw new Error("outputFormat должен быть markdown, sarif, gitlab или junit.");
      }
      const review = reviewGitDiff({ workspacePath: workspacePath || void 0, diffText: diffText || void 0, staged, baseRef, disabledRules });
      if (outputFormat === "sarif") {
        const sarif = formatGitDiffAsSarif(review);
        return { ...review, outputFormat: "sarif", sarif, report: JSON.stringify(sarif, null, 2) };
      }
      if (outputFormat === "gitlab") {
        const gitlabCodeQuality = formatGitDiffAsGitLabCodeQuality(review);
        return { ...review, outputFormat: "gitlab", gitlabCodeQuality, report: JSON.stringify(gitlabCodeQuality, null, 2) };
      }
      if (outputFormat === "junit") {
        const junitXml = formatGitDiffAsJunitXml(review);
        return { ...review, outputFormat: "junit", junitXml, report: junitXml };
      }
      return review;
    }
    case "1c_inspect_skd": {
      const schemaPath = text2("schemaPath", false) || void 0;
      const workspacePath = text2("workspacePath", false) || void 0;
      if (schemaPath && !workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
        throw new Error("Для чтения schemaPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.");
      }
      return inspectSkdSchema({
        schemaXml: text2("schemaXml", false) || void 0,
        schemaPath,
        workspacePath
      });
    }
    case "1c_generate_skd":
      return generateSkdSchemaXml({
        queryText: text2("queryText"),
        title: text2("title", false) || void 0,
        resources: strings("resources")
      });
    case "1c_inspect_managed_form": {
      const formPath = text2("formPath", false) || void 0;
      const workspacePath = text2("workspacePath", false) || void 0;
      if (formPath && !workspacePath && !process.env.MCP_ALLOWED_WORKSPACE_ROOT?.trim()) {
        throw new Error("Для чтения formPath укажите workspacePath или задайте MCP_ALLOWED_WORKSPACE_ROOT.");
      }
      return inspectManagedForm({
        formXml: text2("formXml", false) || void 0,
        formPath,
        moduleCode: text2("moduleCode", false) || void 0,
        workspacePath
      });
    }
    case "1c_audit_cfe_project_upgrade":
      return auditCfeProjectUpgrade({
        extensionRootPath: text2("extensionRootPath"),
        newVendorRootPath: text2("newVendorRootPath"),
        oldVendorRootPath: text2("oldVendorRootPath", false) || void 0,
        workspacePath: text2("workspacePath", false) || void 0
      });
    case "1c_generate_module_passport": {
      const root = text2("workspacePath", false);
      const metadata = root ? await MetadataScanner.scanWorkspace(root) : void 0;
      return generateModulePassport({
        code: text2("code"),
        moduleName: text2("moduleName", false) || void 0,
        metadata
      });
    }
    case "1c_generate_yaxunit":
      return generateYAxUnitTest({
        code: text2("code"),
        targetMethod: text2("targetMethod", false) || void 0,
        moduleName: text2("moduleName", false) || void 0,
        isObjectModule: boolean("isObjectModule", false)
      });
    case "1c_analyze_cfe_upgrade":
      return ExtensionGenerator.analyzeUpgradeConflicts({
        extensionModuleCode: text2("extensionModuleCode"),
        newVendorModuleCode: text2("newVendorModuleCode"),
        oldVendorModuleCode: text2("oldVendorModuleCode", false) || void 0
      });
    case "1c_generate_logcfg": {
      const preset = text2("preset", false) || "full_incident";
      if (!["locks", "slow_sql", "exceptions", "full_incident"].includes(preset)) {
        throw new Error("preset должен быть locks, slow_sql, exceptions или full_incident.");
      }
      return {
        preset,
        xml: TechLogAnalyzer.generateLogCfgXml({
          preset,
          logDir: text2("logDir", false) || void 0,
          historyHours: integer("historyHours", 24, 1, 168),
          slowSqlMs: integer("slowSqlMs", 1e3, 100, 6e5)
        })
      };
    }
    default:
      throw new Error(`Неизвестный инструмент: ${name}`);
  }
}

// src/mcp/server.ts
var readline2 = __toESM(require("readline"));
var McpServer1C = class _McpServer1C {
  static MAX_LINE_BYTES = 2 * 1024 * 1024;
  rl;
  constructor() {
    let pendingBytes = 0;
    process.stdin.on("data", (chunk) => {
      const textChunk = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const nlIdx = textChunk.lastIndexOf("\n");
      if (nlIdx === -1) {
        pendingBytes += Buffer.byteLength(textChunk, "utf8");
        if (pendingBytes > _McpServer1C.MAX_LINE_BYTES) {
          this.sendError(null, -32700, "Request exceeds 2 MiB framing limit");
          pendingBytes = 0;
          process.stdin.pause();
        }
      } else {
        pendingBytes = Buffer.byteLength(textChunk.slice(nlIdx + 1), "utf8");
      }
    });
    this.rl = readline2.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false
    });
  }
  start() {
    this.rl.on("line", (line) => {
      if (Buffer.byteLength(line, "utf8") > _McpServer1C.MAX_LINE_BYTES) {
        this.sendError(null, -32700, "Request exceeds 2 MiB limit");
        return;
      }
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const request = JSON.parse(trimmed);
        this.handleRequest(request);
      } catch (err) {
        this.sendError(null, -32700, `Parse error: ${err.message}`);
      }
    });
  }
  handleRequest(req) {
    if (!req || typeof req !== "object" || Array.isArray(req) || req.jsonrpc !== "2.0" || typeof req.method !== "string" || req.id !== void 0 && req.id !== null && typeof req.id !== "string" && typeof req.id !== "number") {
      this.sendError(null, -32600, "Invalid JSON-RPC request");
      return;
    }
    if (req.id === void 0) return;
    if (req.params !== void 0 && (!req.params || typeof req.params !== "object" || Array.isArray(req.params))) {
      this.sendError(req.id, -32602, "MCP params must be an object");
      return;
    }
    switch (req.method) {
      case "initialize":
        this.sendResult(req.id, {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: "1c-copilot-mcp",
            version: EXTENSION_VERSION
          }
        });
        break;
      case "notifications/initialized":
        break;
      case "tools/list":
        this.sendResult(req.id, {
          tools: this.getToolsList()
        });
        break;
      case "tools/call":
        this.handleToolCall(req.id, req.params);
        break;
      case "ping":
        this.sendResult(req.id, {});
        break;
      default:
        if (req.id !== void 0) {
          this.sendError(req.id, -32601, `Method not found: ${req.method}`);
        }
        break;
    }
  }
  getToolsList() {
    const readOnlyLocalAnnotations = {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    };
    return [
      {
        name: "1c_audit_standards",
        description: "Аудит BSL-кода на соответствие стандартам разработки фирмы «1С» (ИТС) и БСП: поиск вызовов в циклах, отсутствия блокировок данных, модальных вызовов; ограниченный набор эвристик, без гарантии полноты ИТС.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            code: {
              type: "string",
              description: "Исходный код на встроенном языке 1С (BSL)"
            },
            disabledRules: { type: "array", items: { type: "string" }, description: "Отключённые правила локального аудита." }
          },
          required: ["code"]
        }
      },
      {
        name: "1c_build_batch_query",
        description: "Шаблон контроля дефицита по явно заданным полям: временные таблицы (ПОМЕСТИТЬ ВТ_), индексирование (ИНДЕКСИРОВАТЬ ПО), виртуальные таблицы с параметрами среза и МенеджерВременныхТаблиц.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            entityName: {
              type: "string",
              description: "Имя документа или справочника (например, ЗаказКлиента, РеализацияТоваровУслуг)"
            },
            tabularSection: {
              type: "string",
              description: "Имя табличной части (например, Товары)"
            },
            registerName: {
              type: "string",
              description: "Имя регистра накопления для контроля остатков (например, ТоварыНаСкладах)"
            },
            registerType: {
              type: "string",
              enum: ["Остатки"],
              description: "Тип виртуальной таблицы регистра"
            },
            fields: { type: "array", minItems: 2, items: { type: "string" }, description: "Все измерения и один числовой ресурс последним. Сопоставления: Номенклатура=Товар, Склад=@СкладШапки, Количество=Вес." },
            sourceMode: { type: "string", enum: ["document", "table"], description: "document: сохранённые строки базы; table: текущая табличная часть модуля объекта на сервере." },
            workspacePath: { type: "string", description: "Путь к проекту для проверки имён полей по реальным метаданным." },
            includeScaffolding: {
              type: "boolean",
              description: "Включать ли BSL-код создания объекта Запрос и обхода выборки"
            }
          },
          required: ["entityName", "tabularSection", "registerName", "fields"]
        }
      },
      {
        name: "1c_inspect_query",
        description: "Локальные структурные проверки и подсказки производительности запроса 1С. syntaxChecked=false, isValid=null не подтверждает синтаксис; false означает найденную структурную ошибку.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            queryText: {
              type: "string",
              description: "Текст запроса 1С"
            }
          },
          required: ["queryText"]
        }
      },
      {
        name: "1c_generate_extension",
        description: "BSL-шаблон перехвата метода для расширения конфигурации (cfe) без снятия конфигурации с поддержки (&Вместо, &Перед, &После, &ИзменениеИКонтроль с исходником поставщика).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            targetMethod: {
              type: "string",
              description: "Имя типовой процедуры или функции (например, ОбработкаПроведения, ПриСозданииНаСервере)"
            },
            directive: {
              type: "string",
              enum: ["Вместо", "Перед", "После", "ИзменениеИКонтроль"],
              description: "Директива расширения 1С"
            },
            moduleType: {
              type: "string",
              enum: ["ОбщийМодуль", "МодульОбъекта", "МодульМенеджера", "МодульФормы"],
              description: "Тип модуля; определяет применимость сигнатуры события. По умолчанию МодульОбъекта."
            },
            isFunction: {
              type: "boolean",
              description: "Является ли метод функцией (true) или процедурой (false)"
            },
            parameters: {
              type: "array",
              items: { type: "string" },
              description: 'Список параметров метода (например, ["Отказ", "РежимПроведения"])'
            },
            customLogic: {
              type: "string",
              description: "Пользовательская бизнес-логика для вставки в перехват"
            },
            originalMethodCode: {
              type: "string",
              description: "Исходный BSL-код типового метода поставщика (обязателен для &ИзменениеИКонтроль)"
            },
            removeSnippet: {
              type: "string",
              description: "Точный фрагмент типового метода для оборачивания в #Удаление/#КонецУдаления"
            },
            insertAfterSnippet: {
              type: "string",
              description: "Опорная строка в теле метода, после которой вставляется #Вставка"
            },
            compilationDirective: {
              type: "string",
              enum: ["&НаКлиенте", "&НаСервере", "&НаКлиентеНаСервереБезКонтекста", "&НаСервереБезКонтекста"],
              description: "Директива компиляции 1С для сгенерированного перехвата"
            }
          },
          required: ["targetMethod", "directive"]
        }
      },
      {
        name: "1c_bsp_search",
        description: "Гибридный поиск методов БСП 3.1 и экспортных процедур общих модулей проекта (CommonModules).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: 'Поисковый запрос (например: "чтение реквизита", "длительные операции", "строки")'
            },
            workspacePath: {
              type: "string",
              description: "Опциональный путь к проекту 1С для включения общих модулей конфигурации"
            }
          }
        }
      },
      {
        name: "1c_scan_metadata",
        description: "Сканирование метаданных конфигурации 1С (Configuration.xml или проект EDT) для построения контекста справочников, документов и регистров с Path-Jail и пагинацией.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            workspacePath: {
              type: "string",
              description: "Абсолютный путь к каталогу конфигурации 1С"
            },
            offset: {
              type: "integer",
              minimum: 0,
              default: 0,
              description: "Смещение для пагинации объектов метаданных (по умолчанию 0)"
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 250,
              default: 100,
              description: "Максимум объектов на странице (по умолчанию 100, макс 250)"
            },
            kind: {
              type: "string",
              description: "Фильтр по виду объекта (Справочник, Документ, РегистрНакопления, РегистрСведений, ПланВидовХарактеристик, Перечисление)"
            },
            query: {
              type: "string",
              description: "Фильтр по имени или синониму объекта метаданных"
            },
            compact: {
              type: "boolean",
              default: true,
              description: "Компактный формат (по умолчанию true): имя, вид и счётчики реквизитов/ТЧ без полного дампа полей"
            },
            forceRefresh: {
              type: "boolean",
              default: false,
              description: "Сбросить кеш метаданных перед сканированием конфигурации"
            }
          },
          required: ["workspacePath"]
        }
      },
      {
        name: "1c_generate_bdd_feature",
        description: "Оформление .feature с полным требованием и явными шагами из библиотеки Vanessa. stepCount и executionVerified показывают состав черновика; исполнение не подтверждается.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            entityName: {
              type: "string",
              description: "Имя документа или бизнес-сущности (например: ЗаказКлиента, РеализацияТоваровУслуг)"
            },
            tabularSection: {
              type: "string",
              description: "Имя табличной части, если известно"
            },
            registerName: {
              type: "string",
              description: "Имя регистра, если известно"
            },
            stepsText: {
              type: "string",
              description: "Реальные шаги Дано/Когда/Тогда или Given/When/Then с таблицами из вашей библиотеки Vanessa."
            },
            prompt: {
              type: "string",
              description: "Произвольное текстовое описание сценария тестирования на естественном языке"
            }
          }
        }
      },
      {
        name: "1c_analyze_tech_log",
        description: "High-Load анализатор Технологического Журнала 1С (ТЖ): текст или потоковый разбор файлов/каталогов rphost_*.log с графом WaitConnections <-> t:connectID, Топ-N контекстов/SQL, таблицами _AccumRg* и planSQLText.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            rawLog: {
              type: "string",
              description: "Сырой текст фрагмента технологического журнала 1С"
            },
            logPath: {
              type: "string",
              description: "Путь к файлу или каталогу логов rphost_*.log для потокового анализа"
            },
            workspacePath: {
              type: "string",
              description: "Корневой каталог для ограничения Path-Jail при чтении logPath"
            },
            topN: {
              type: "integer",
              minimum: 1,
              maximum: 20,
              description: "Количество записей в Топ-N контекстов и SQL-шаблонов (по умолчанию 5)"
            }
          }
        }
      },
      {
        name: "1c_refactor_query",
        description: "Подготовка пакета из одного SELECT с одним виртуальным JOIN. Сохраняет имена полей и семантику NULL; неподдерживаемый вход возвращает без изменений с reason. Выборка становится вторым результатом пакета.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            rawQuery: {
              type: "string",
              description: "Исходный текст запроса 1С для оптимизации"
            }
          },
          required: ["rawQuery"]
        }
      },
      {
        name: "1c_review_git_diff",
        description: "Локальный аудит Git Diff модулей BSL (.bsl/.os) по стандартам ИТС, запросам и правилам команды (.1c-copilot-rules.md) с фильтрацией .normahubignore.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            workspacePath: {
              type: "string",
              description: "Путь к Git-репозиторию конфигурации 1С"
            },
            diffText: {
              type: "string",
              description: "Готовый unified diff (альтернатива вызову git diff)"
            },
            staged: {
              type: "boolean",
              description: "Проверять только staged изменения (git diff --cached)"
            },
            baseRef: {
              type: "string",
              description: "Базовая ветка/коммит для сравнения (например origin/main)"
            },
            disabledRules: {
              type: "array",
              items: { type: "string" },
              description: "Отключённые правила аудита."
            },
            outputFormat: {
              type: "string",
              enum: ["markdown", "sarif", "gitlab", "junit"],
              default: "markdown",
              description: "Формат отчёта CI/CD: markdown (по умолчанию), sarif (SARIF 2.1.0), gitlab (GitLab Code Quality) или junit (JUnit XML)."
            }
          }
        }
      },
      {
        name: "1c_inspect_skd",
        description: "Глубокий анализ XML-схемы компоновки данных 1С СКД (DataCompositionSchema): аудит запросов, параметров виртуальных таблиц, объектных связей в памяти, autoFillFields и кросс-проверка вычисляемых полей, итогов и dataPath связей (SKD-CALC-001/TOT-001/LINK-001).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            schemaXml: {
              type: "string",
              description: "XML-текст схемы СКД (DataCompositionSchema)"
            },
            schemaPath: {
              type: "string",
              description: "Путь к файлу XML схемы СКД"
            },
            workspacePath: {
              type: "string",
              description: "Путь к рабочей области для проверки Path-Jail"
            }
          }
        }
      },
      {
        name: "1c_generate_skd",
        description: "Детерминированная генерация XML-схемы компоновки данных (DataCompositionSchema) из 1С-запроса с полями набора, ресурсами, параметрами и вариантом настроек.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            queryText: {
              type: "string",
              description: "Текст запроса 1С или пакетного запроса (последний ВЫБРАТЬ без ПОМЕСТИТЬ)"
            },
            title: {
              type: "string",
              description: "Заголовок основного варианта отчёта СКД"
            },
            resources: {
              type: "array",
              items: { type: "string" },
              description: "Явный список числовых полей-ресурсов для автоитогов (Сумма(...))"
            }
          },
          required: ["queryText"]
        }
      },
      {
        name: "1c_inspect_managed_form",
        description: "Анализ XML управляемой формы 1С (Form.xml / EDT .form) и BSL-модуля формы: динамические списки без MainTable, серверные вызовы из ПриАктивизацииСтроки (ITS-FORM-002) и &НаСервере без контекста (ITS-FORM-003).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            formXml: {
              type: "string",
              description: "XML-текст управляемой формы (Form.xml или .form)"
            },
            formPath: {
              type: "string",
              description: "Путь к файлу Form.xml или .form"
            },
            moduleCode: {
              type: "string",
              description: "BSL-код модуля управляемой формы"
            },
            workspacePath: {
              type: "string",
              description: "Корневой каталог для ограничения Path-Jail"
            }
          }
        }
      },
      {
        name: "1c_audit_cfe_project_upgrade",
        description: "Пакетный аудит совместимости всего каталога расширения (.CFE) с новым релизом типовой конфигурации поставщика (пропавшие модули CFE-PRJ-001, конфликты сигнатур и патчей #Вставка/#Удаление).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            extensionRootPath: {
              type: "string",
              description: "Путь к каталогу выгрузки расширения (.CFE)"
            },
            newVendorRootPath: {
              type: "string",
              description: "Путь к каталогу выгрузки нового релиза типовой конфигурации"
            },
            oldVendorRootPath: {
              type: "string",
              description: "Опциональный путь к старому релизу типовой конфигурации для 3-way анализа &Вместо"
            },
            workspacePath: {
              type: "string",
              description: "Корневой каталог для ограничения Path-Jail"
            }
          },
          required: ["extensionRootPath", "newVendorRootPath"]
        }
      },
      {
        name: "1c_generate_module_passport",
        description: "Генерация структурированного Бизнес-паспорта BSL-модуля (роль, экспортный API, движения по регистрам, запрашиваемые таблицы, ФО, риски и Mermaid-диаграмма движений).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            code: {
              type: "string",
              description: "Исходный BSL-код модуля 1С"
            },
            moduleName: {
              type: "string",
              description: "Имя объекта/модуля (например, РеализацияТоваровУслуг)"
            },
            workspacePath: {
              type: "string",
              description: "Опциональный путь к проекту 1С для обогащения метаданными"
            }
          },
          required: ["code"]
        }
      },
      {
        name: "1c_generate_yaxunit",
        description: "Детерминированная генерация готового тестового модуля YAxUnit (#Область ПрограммныйИнтерфейс, ИсполняемыеСценарии, откат транзакций, Мокито-подсказки) для BSL-функций и ОбработкаПроведения.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            code: {
              type: "string",
              description: "BSL-код тестируемого модуля"
            },
            targetMethod: {
              type: "string",
              description: "Имя конкретного метода для генерации сценария (опционально)"
            },
            moduleName: {
              type: "string",
              description: "Имя тестируемого модуля или объекта"
            },
            isObjectModule: {
              type: "boolean",
              description: "Является ли модуль модулем объекта документа/справочника (для изоляции в транзакции)"
            }
          },
          required: ["code"]
        }
      },
      {
        name: "1c_analyze_cfe_upgrade",
        description: "Анализ конфликтов расширения конфигурации CFE при обновлении типовой конфигурации (проверка сигнатур, удалённых методов, #Удаление/#Вставка блоков и 3-way изменений под &Вместо).",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            extensionModuleCode: {
              type: "string",
              description: "BSL-код модуля расширения CFE"
            },
            newVendorModuleCode: {
              type: "string",
              description: "BSL-код соответствующего модуля нового типового релиза"
            },
            oldVendorModuleCode: {
              type: "string",
              description: "BSL-код модуля старого типового релиза для 3-way анализа &Вместо"
            }
          },
          required: ["extensionModuleCode", "newVendorModuleCode"]
        }
      },
      {
        name: "1c_generate_logcfg",
        description: "Генерация готового конфигурационного файла logcfg.xml технологического журнала 1С для расследования блокировок, медленного SQL и исключений.",
        annotations: { ...readOnlyLocalAnnotations },
        inputSchema: {
          type: "object",
          properties: {
            preset: {
              type: "string",
              enum: ["locks", "slow_sql", "exceptions", "full_incident"],
              description: "Профиль сбора событий ТЖ (по умолчанию full_incident)"
            },
            logDir: {
              type: "string",
              description: "Каталог сохранения логов на сервере 1С"
            },
            historyHours: {
              type: "integer",
              minimum: 1,
              maximum: 168,
              description: "Глубина хранения логов в часах (1..168, по умолчанию 24)"
            },
            slowSqlMs: {
              type: "integer",
              minimum: 100,
              maximum: 6e5,
              description: "Порог медленных SQL/SDBL событий в миллисекундах (по умолчанию 1000)"
            }
          }
        }
      }
    ];
  }
  async handleToolCall(id, params) {
    if (!params || !params.name) {
      this.sendError(id, -32602, "Missing tool name in params");
      return;
    }
    const args = params.arguments === void 0 ? {} : params.arguments;
    try {
      const result = await executeTool(params.name, args);
      this.sendToolResponse(id, result);
    } catch (err) {
      this.sendToolResponse(id, { error: err.message }, true);
    }
  }
  sendToolResponse(id, data, isError = false) {
    this.sendResult(id, {
      content: [
        {
          type: "text",
          text: typeof data === "string" ? data : JSON.stringify(data, null, 2)
        }
      ],
      isError
    });
  }
  sendResult(id, result) {
    const resp = {
      jsonrpc: "2.0",
      id,
      result
    };
    process.stdout.write(JSON.stringify(resp) + "\n");
  }
  sendError(id, code, message) {
    const resp = {
      jsonrpc: "2.0",
      id,
      error: { code, message }
    };
    process.stdout.write(JSON.stringify(resp) + "\n");
  }
};
if (require.main === module) {
  const server = new McpServer1C();
  server.start();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  McpServer1C
});
