import { BSLToken, BSLTokenizer, BSLTokenType } from './bslTokenizer';
import { splitParameters } from './shared/bsl/parameters';
import { maskedText } from './shared/bsl/text';
import { ConfigurationMetadata } from './types';
/**
 * BSP (Библиотека Стандартных Подсистем 1C) Helper & Intelligence Engine.
 * 
 * Provides reference knowledge, anti-pattern detection, and code generation
 * for enterprise-grade 1C development leveraging standard subsystems (БСП).
 */

export interface BSPMethod {
    module: string;
    method: string;
    signature: string;
    context: 'Сервер' | 'Клиент, Сервер' | 'Клиент';
    description: string;
    example: string;
}

export interface HybridBspMethod extends BSPMethod {
    readonly source: 'project' | 'bsp_catalog';
    readonly verifiedInProject?: boolean;
}

export interface BspSearchResult {
    readonly results: HybridBspMethod[];
    readonly projectModulesCount: number;
    readonly projectMethodsCount: number;
}

export interface BSPSuggestion {
    line?: number;
    originalCodeSnippet: string;
    recommendedCall: string;
    explanation: string;
    moduleName: string;
}

export class BSPHelper {
    public static readonly STANDARD_MODULES: BSPMethod[] = [
        // --- ОбщегоНазначения ---
        {
            module: 'ОбщегоНазначения',
            method: 'ЗначениеРеквизитаОбъекта',
            signature: 'ЗначениеРеквизитаОбъекта(Ссылка, ИмяРеквизита, ПроверитьСуществованиеРеквизита = Ложь)',
            context: 'Сервер',
            description: 'Получает значение реквизита ссылки быстрым точечным запросом без создания и блокировки тяжелого объекта в памяти.',
            example: 'СтавкаНДС = ОбщегоНазначения.ЗначениеРеквизитаОбъекта(НоменклатураСсылка, "СтавкаНДС");'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'ЗначенияРеквизитовОбъектов',
            signature: 'ЗначенияРеквизитовОбъектов(Ссылки, ИменаРеквизитов)',
            context: 'Сервер',
            description: 'Пакетно считывает значения нескольких реквизитов для массива ссылок одним запросом с кэшированием.',
            example: 'Данные = ОбщегоНазначения.ЗначенияРеквизитовОбъектов(МассивСсылок, "Артикул, ЕдиницаИзмерения");'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'ТаблицаЗначенийВМассив',
            signature: 'ТаблицаЗначенийВМассив(Таблица, СписокКолонок = Неопределено)',
            context: 'Сервер',
            description: 'Преобразует серверную ТаблицуЗначений в сериализуемый массив структур для безопасной передачи на клиент.',
            example: 'МассивДанных = ОбщегоНазначения.ТаблицаЗначенийВМассив(ТЗ, "Номенклатура, Количество");'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'СкопироватьСтруктуру',
            signature: 'СкопироватьСтруктуру(СтруктураИсточник)',
            context: 'Сервер',
            description: 'Создает независимую копию структуры в памяти.',
            example: 'НоваяСтруктура = ОбщегоНазначения.СкопироватьСтруктуру(ИсходнаяСтруктура);'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'ЕстьРеквизитИлиСвойство',
            signature: 'ЕстьРеквизитИлиСвойство(Объект, ИмяРеквизита)',
            context: 'Сервер',
            description: 'Проверяет существование реквизита у объекта метаданных или ключа в структуре без вызова исключения.',
            example: 'Если ОбщегоНазначения.ЕстьРеквизитИлиСвойство(ДокументОбъект, "Договор") Тогда'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'ВыгрузитьКолонку',
            signature: 'ВыгрузитьКолонку(ТаблицаИлиМассив, ИмяКолонки, ТолькоУникальные = Истина)',
            context: 'Сервер',
            description: 'Выгружает значения указанной колонки таблицы или массива структур в одномерный массив.',
            example: 'МассивНоменклатуры = ОбщегоНазначения.ВыгрузитьКолонку(ТоварыТЗ, "Номенклатура", Истина);'
        },
        {
            module: 'ОбработкаОшибок',
            method: 'ПодробноеПредставлениеОшибки',
            signature: 'ПодробноеПредставлениеОшибки(ИнформацияОбОшибке)',
            context: 'Клиент, Сервер',
            description: 'Формирует подробное представление исключения с контекстом для записи в Журнал Регистрации.',
            example: 'ТекстОшибки = ОбработкаОшибок.ПодробноеПредставлениеОшибки(ИнформацияОбОшибке());'
        },
        {
            module: 'ОбщегоНазначения',
            method: 'МенеджерОбъектаПоПолномуИмени',
            signature: 'МенеджерОбъектаПоПолномуИмени(ПолноеИмя)',
            context: 'Сервер',
            description: 'Динамически возвращает менеджер объекта метаданных по его полному имени.',
            example: 'Менеджер = ОбщегоНазначения.МенеджерОбъектаПоПолномуИмени(Ссылка.Метаданные().ПолноеИмя());'
        },

        // --- ОбщегоНазначенияКлиентСервер ---
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'Свойство',
            signature: 'Свойство(Структура, Ключ, ЗначениеПоУмолчанию = Неопределено)',
            context: 'Клиент, Сервер',
            description: 'Безопасно извлекает значение из Структуры или Соответствия без падения с исключением, если ключ отсутствует.',
            example: 'Склад = ОбщегоНазначенияКлиентСервер.Свойство(ПараметрыОперации, "Склад", Справочники.Склады.ПустаяСсылка());'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'ЗначениеВМассив',
            signature: 'ЗначениеВМассив(Значение)',
            context: 'Клиент, Сервер',
            description: 'Оборачивает единичное значение в массив (или оставляет массивом, если уже массив).',
            example: 'Список = ОбщегоНазначенияКлиентСервер.ЗначениеВМассив(ПараметрФильтра);'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'МассивСодержитЗначение',
            signature: 'МассивСодержитЗначение(Массив, ИскомоеЗначение)',
            context: 'Клиент, Сервер',
            description: 'Проверяет наличие элемента в массиве без необходимости ручного цикла.',
            example: 'Если ОбщегоНазначенияКлиентСервер.МассивСодержитЗначение(РазрешенныеСклады, ТекущийСклад) Тогда'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'ДополнитьМассив',
            signature: 'ДополнитьМассив(МассивПриемник, МассивИсточник, ТолькоУникальные = Ложь)',
            context: 'Клиент, Сервер',
            description: 'Добавляет все элементы одного массива в другой массив с опциональной дедупликацией.',
            example: 'ОбщегоНазначенияКлиентСервер.ДополнитьМассив(ОбщийСписок, НовыйСписок, Истина);'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'СравнитьВерсии',
            signature: 'СравнитьВерсии(Версия1, Версия2)',
            context: 'Клиент, Сервер',
            description: 'Сравнивает строки номеров версий конфигурации (возвращает 1, 0 или -1).',
            example: 'Результат = ОбщегоНазначенияКлиентСервер.СравнитьВерсии("8.3.25.1200", "8.3.24.1500");'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'СообщитьПользователю',
            signature: 'СообщитьПользователю(ТекстСообщения, КлючДанных = Неопределено, Поле = "", ПутьКДанным = "")',
            context: 'Клиент, Сервер',
            description: 'Выводит сообщение пользователю с привязкой к конкретному полю формы или реквизиту объекта.',
            example: 'ОбщегоНазначенияКлиентСервер.СообщитьПользователю("Не заполнено поле", Объект.Ссылка, "Склад");'
        },
        {
            module: 'ОбщегоНазначенияКлиентСервер',
            method: 'ЗаполнитьСтруктуруПоСтрокеТаблицы',
            signature: 'ЗаполнитьСтруктуруПоСтрокеТаблицы(СтруктураПриемник, СтрокаТаблицы)',
            context: 'Клиент, Сервер',
            description: 'Копирует совпавшие колонки из строки таблицы в структуру параметров.',
            example: 'ОбщегоНазначенияКлиентСервер.ЗаполнитьСтруктуруПоСтрокеТаблицы(Параметры, ТекущаяСтрока);'
        },

        // --- СтроковыеФункцииКлиентСервер ---
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'РазложитьСтрокуВМассивПодстрок',
            signature: 'РазложитьСтрокуВМассивПодстрок(Знач Строка, Знач Разделитель = ",", Знач СокращатьНепечатаемыеСимволы = Истина)',
            context: 'Клиент, Сервер',
            description: 'Разбивает строку на массив элементов по разделителю с автоматической очисткой пробелов.',
            example: 'МассивКодов = СтроковыеФункцииКлиентСервер.РазложитьСтрокуВМассивПодстрок(СтрокаИНН, ";");'
        },
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'ВставитьПараметрыВСтроку',
            signature: 'ВставитьПараметрыВСтроку(Знач Шаблон, Знач Параметр1, Знач Параметр2 = Неопределено...)',
            context: 'Клиент, Сервер',
            description: 'Форматирует строку шаблона с подстановкой параметров (%1, %2), аналог string.format / sprintf.',
            example: 'ТекстОшибки = СтроковыеФункцииКлиентСервер.ВставитьПараметрыВСтроку(НСтр("ru = \'Документ %1 от %2 не проведен\'"), Номер, Дата);'
        },
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'СтрокаЗаполнена',
            signature: 'СтрокаЗаполнена(Строка)',
            context: 'Клиент, Сервер',
            description: 'Проверяет, содержит ли строка значащие символы (не пустая и не пробельная).',
            example: 'Если СтроковыеФункцииКлиентСервер.СтрокаЗаполнена(Комментарий) Тогда'
        },
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'СоединитьСтроки',
            signature: 'СоединитьСтроки(МассивСтрок, Разделитель = ", ")',
            context: 'Клиент, Сервер',
            description: 'Объединяет массив строк в одну строку с разделителем (аналог Array.join).',
            example: 'Результат = СтроковыеФункцииКлиентСервер.СоединитьСтроки(МассивАртикулов, "; ");'
        },
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'ТолькоЦифрыВСтроке',
            signature: 'ТолькоЦифрыВСтроке(Знач Строка)',
            context: 'Клиент, Сервер',
            description: 'Оставляет в строке только цифровые символы (очищает от пробелов, скобок, дефисов в телефонах и ИНН).',
            example: 'ЧистыйТелефон = СтроковыеФункцииКлиентСервер.ТолькоЦифрыВСтроке(СтрокаТелефона);'
        },
        {
            module: 'СтроковыеФункцииКлиентСервер',
            method: 'СтрокаВФорматеUUID',
            signature: 'СтрокаВФорматеUUID(Знач Строка)',
            context: 'Клиент, Сервер',
            description: 'Проверяет соответствие строки стандарту GUID (8-4-4-4-12).',
            example: 'ЭтоГуид = СтроковыеФункцииКлиентСервер.СтрокаВФорматеUUID(Идентификатор);'
        },

        // --- ДлительныеОперации ---
        {
            module: 'ДлительныеОперации',
            method: 'ВыполнитьВФоне',
            signature: 'ВыполнитьВФоне(ИдентификаторФормы, ИмяПроцедуры, ПараметрыПроцедуры, ПараметрыВыполнения = Неопределено)',
            context: 'Сервер',
            description: 'Запускает длительный серверный процесс в отдельном фоновом задании без зависания интерфейса пользователя.',
            example: 'Операция = ДлительныеОперации.ВыполнитьВФоне(УникальныйИдентификатор, "МойМодуль.ТяжелыйРасчет", Параметры);'
        },
        {
            module: 'ДлительныеОперации',
            method: 'ОперацияВыполнена',
            signature: 'ОперацияВыполнена(ИдентификаторЗадания)',
            context: 'Сервер',
            description: 'Опрашивает статус выполнения активного фонового задания.',
            example: 'Если ДлительныеОперации.ОперацияВыполнена(ЗаданиеИД) Тогда'
        },
        {
            module: 'ДлительныеОперации',
            method: 'ОтменитьВыполнение',
            signature: 'ОтменитьВыполнение(ИдентификаторЗадания)',
            context: 'Сервер',
            description: 'Корректно останавливает и прерывает зависшее фоновое задание.',
            example: 'ДлительныеОперации.ОтменитьВыполнение(Операция.ИдентификаторЗадания);'
        },
        {
            module: 'ДлительныеОперацииКлиент',
            method: 'ОжидатьЗавершение',
            signature: 'ОжидатьЗавершение(Операция, ОповещениеОЗавершении, ПараметрыОжидания = Неопределено)',
            context: 'Клиент',
            description: 'Отображает стандартный диалог ожидания БСП и вызывает оповещение при завершении фонового задания.',
            example: 'ДлительныеОперацииКлиент.ОжидатьЗавершение(Операция, Новый ОписаниеОповещения("ПослеЗавершенияРасчета", ЭтотОбъект));'
        },
        {
            module: 'ДлительныеОперацииКлиент',
            method: 'ПараметрыОжидания',
            signature: 'ПараметрыОжидания(ФормаВладелец)',
            context: 'Клиент',
            description: 'Формирует структуру параметров длительной операции для формы ожидания и оповещения БСП.',
            example: 'ПараметрыОжидания = ДлительныеОперацииКлиент.ПараметрыОжидания(ЭтотОбъект);'
        },

        // --- Пользователи ---
        {
            module: 'Пользователи',
            method: 'АвторизованныйПользователь',
            signature: 'АвторизованныйПользователь()',
            context: 'Сервер',
            description: 'Возвращает ссылку на текущего авторизованного пользователя из справочника Пользователи (не системный строковый логин).',
            example: 'ТекущийСотрудник = Пользователи.АвторизованныйПользователь();'
        },
        {
            module: 'Пользователи',
            method: 'ТекущийПользователь',
            signature: 'ТекущийПользователь()',
            context: 'Сервер',
            description: 'Возвращает ссылку на текущего пользователя или пустую ссылку для регламентных заданий.',
            example: 'ПользовательСсылка = Пользователи.ТекущийПользователь();'
        },
        {
            module: 'Пользователи',
            method: 'ЭтоПолноправныйПользователь',
            signature: 'ЭтоПолноправныйПользователь(Пользователь = Неопределено)',
            context: 'Сервер',
            description: 'Проверяет наличие у пользователя полных административных прав в системе.',
            example: 'Если Пользователи.ЭтоПолноправныйПользователь() Тогда'
        },

        // --- УправлениеДоступом ---
        {
            module: 'УправлениеДоступом',
            method: 'ОбъектОграничиваетсяПоПравамДоступа',
            signature: 'ОбъектОграничиваетсяПоПравамДоступа(МетаданныеОбъекта)',
            context: 'Сервер',
            description: 'Проверяет, участвует ли объект метаданных в ограничениях доступа RLS БСП.',
            example: 'Ограничен = УправлениеДоступом.ОбъектОграничиваетсяПоПравамДоступа(ДокументСсылка.Метаданные());'
        },
        {
            module: 'УправлениеДоступом',
            method: 'ДоступностьОбъекта',
            signature: 'ДоступностьОбъекта(Ссылка, Пользователь = Неопределено)',
            context: 'Сервер',
            description: 'Возвращает Истина, если объект доступен пользователю с учетом всех групп доступа.',
            example: 'Доступен = УправлениеДоступом.ДоступностьОбъекта(СкладСсылка);'
        },
        {
            module: 'УправлениеДоступом',
            method: 'ЗначенияДоступаОбъекта',
            signature: 'ЗначенияДоступаОбъекта(Ссылка)',
            context: 'Сервер',
            description: 'Возвращает набор значений доступа объекта для расчёта ограничений RLS.',
            example: 'ЗначенияДоступа = УправлениеДоступом.ЗначенияДоступаОбъекта(ДокументСсылка);'
        },

        // --- ПрефиксацияОбъектов ---
        {
            module: 'ПрефиксацияОбъектовКлиентСервер',
            method: 'НомерНаПечать',
            signature: 'НомерНаПечать(Знач Номер, УдалитьПрефикс = Истина, УдалитьЛидирующиеНули = Истина)',
            context: 'Клиент, Сервер',
            description: 'Преобразует системный 1С-номер документа (e.g. УТ00-000451) в красивый печатный вид (№ 451).',
            example: 'ПечатныйНомер = ПрефиксацияОбъектовКлиентСервер.НомерНаПечать(Документ.Номер);'
        },
        {
            module: 'ПрефиксацияОбъектовКлиентСервер',
            method: 'УдалитьПрефиксыИзНомера',
            signature: 'УдалитьПрефиксыИзНомера(Знач Номер)',
            context: 'Клиент, Сервер',
            description: 'Очищает префиксы узлов РИБ и организации из номера объекта.',
            example: 'ЧистыйНомер = ПрефиксацияОбъектовКлиентСервер.УдалитьПрефиксыИзНомера(Номер);'
        },

        // --- РаботаСФайлами ---
        {
            module: 'РаботаСФайлами',
            method: 'ДобавитьФайл',
            signature: 'ДобавитьФайл(ПараметрыДобавленияФайла, АдресВоВременномХранилище)',
            context: 'Сервер',
            description: 'Создаёт и сохраняет файл из временного хранилища с привязкой к владельцу в подсистеме файлов БСП.',
            example: 'СсылкаНаФайл = РаботаСФайлами.ДобавитьФайл(ПараметрыФайла, АдресХранилища);'
        },
        {
            module: 'РаботаСФайлами',
            method: 'ДвоичныеДанныеФайла',
            signature: 'ДвоичныеДанныеФайла(СсылкаНаФайл)',
            context: 'Сервер',
            description: 'Считывает двоичные данные прикрепленного файла из тома на диске или базы данных.',
            example: 'Данные = РаботаСФайлами.ДвоичныеДанныеФайла(ФайлСсылка);'
        },

        // --- ДатыКлиентСервер ---
        {
            module: 'ДатыКлиентСервер',
            method: 'НачалоКвартала',
            signature: 'НачалоКвартала(Дата)',
            context: 'Клиент, Сервер',
            description: 'Возвращает начало квартала для переданной даты.',
            example: 'ДатаНачала = ДатыКлиентСервер.НачалоКвартала(ТекущаяДатаСеанса());'
        },
        {
            module: 'ДатыКлиентСервер',
            method: 'ИнтервалВСекундах',
            signature: 'ИнтервалВСекундах(ДатаНачала, ДатаОкончания)',
            context: 'Клиент, Сервер',
            description: 'Вычисляет точную разницу в секундах между двумя датами.',
            example: 'Секунды = ДатыКлиентСервер.ИнтервалВСекундах(ВремяСтарта, ВремяФиниша);'
        },

        // --- РегламентныеЗаданияСервер ---
        {
            module: 'РегламентныеЗаданияСервер',
            method: 'НайтиЗаданиеПоИмени',
            signature: 'НайтиЗаданиеПоИмени(ИмяМетаданных)',
            context: 'Сервер',
            description: 'Находит экземпляр регламентного задания по системному имени объекта метаданных.',
            example: 'Задание = РегламентныеЗаданияСервер.НайтиЗаданиеПоИмени("СинхронизацияДанных");'
        },
        {
            module: 'РегламентныеЗаданияСервер',
            method: 'ЗапуститьРегламентноеЗадание',
            signature: 'ЗапуститьРегламентноеЗадание(Задание)',
            context: 'Сервер',
            description: 'Программно инициирует немедленное внеочередное выполнение регламентного задания.',
            example: 'РегламентныеЗаданияСервер.ЗапуститьРегламентноеЗадание(Задание);'
        }
    ];

    /**
     * Detects manual reinvented wheels in BSL code and suggests standard BSP replacements.
     */
    public static analyzeForBSPOptimization(code: string, tokens: BSLToken[] = BSLTokenizer.tokenize(code)): BSPSuggestion[] {
        const suggestions: BSPSuggestion[] = [];
        const executable = maskedText(code, tokens.filter(t => [BSLTokenType.COMMENT,BSLTokenType.STRING_LITERAL].includes(t.type)));
        const original = code.split('\n');
        const lines = executable.split('\n');

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            // 1. Anti-pattern: Object creation just to read an attribute: Ссылка.ПолучитьОбъект().Реквизит
            const access = line.match(/\.ПолучитьОбъект\s*\(\s*\)\.[\w\u0400-\u04FF]+(?:\.[\w\u0400-\u04FF]+)*/i);
            if (access && !/^\s*(?:=|\(|\[)/.test(line.slice(access.index! + access[0].length))) {
                suggestions.push({
                    originalCodeSnippet: original[i].trim(), line: i + 1,
                    recommendedCall: 'ОбщегоНазначения.ЗначениеРеквизитаОбъекта(Ссылка, "ИмяРеквизита")',
                    explanation: 'Получение объекта через ПолучитьОбъект() считывает всю сущность в память. Проверьте доступность и сигнатуру альтернативы в вашей версии БСП. Используйте легковесный метод БСП.',
                    moduleName: 'ОбщегоНазначения'
                });
            }

            // Попытка + a dotted expression does not establish a missing structure property.
            // Keep this suggestion out until receiver type and property access can be proven.

        }

        return suggestions;
    }

    private static toCallSignature(methodName: string, signature: string): string {
        const openIdx = signature.indexOf('(');
        const closeIdx = signature.lastIndexOf(')');
        if (openIdx === -1 || closeIdx <= openIdx) {
            return `${methodName}()`;
        }
        const rawInner = signature.slice(openIdx + 1, closeIdx).trim();
        if (!rawInner) return `${methodName}()`;
        const callArgs = splitParameters(rawInner)
            .map(part => part.replace(/^\s*(?:Знач|Val)\s+/i, '').replace(/\s*=[\s\S]*$/, '').trim())
            .filter(Boolean);
        return `${methodName}(${callArgs.join(', ')})`;
    }

    /** Extract exported methods from scanned project CommonModules with runtime context flags. */
    public static extractProjectMethods(metadata?: ConfigurationMetadata): HybridBspMethod[] {
        if (!metadata?.objects?.length) return [];
        const extracted: HybridBspMethod[] = [];
        for (const obj of metadata.objects) {
            if (obj.kind !== 'ОбщийМодуль' || !obj.exportedMethods?.length) continue;
            const flags = obj.moduleFlags;
            let context: BSPMethod['context'] = 'Сервер';
            if (flags && (flags.client !== undefined || flags.server !== undefined)) {
                const hasClient = Boolean(flags.client);
                const hasServer = Boolean(flags.server);
                if (hasClient && hasServer) context = 'Клиент, Сервер';
                else if (hasClient) context = 'Клиент';
                else if (hasServer) context = 'Сервер';
                else if (/КлиентСервер|ClientServer/i.test(obj.name)) context = 'Клиент, Сервер';
                else if (/Клиент|Client/i.test(obj.name) && !/ВызовСервера|ServerCall/i.test(obj.name)) context = 'Клиент';
            } else if (/КлиентСервер|ClientServer/i.test(obj.name)) {
                context = 'Клиент, Сервер';
            } else if (/Клиент|Client/i.test(obj.name) && !/ВызовСервера|ServerCall/i.test(obj.name)) {
                context = 'Клиент';
            }

            const flagTags: string[] = [];
            if (flags?.global) flagTags.push('Глобальный');
            if (flags?.serverCall) flagTags.push('ВызовСервера');
            if (flags?.privileged) flagTags.push('Привилегированный');
            const note = flagTags.length > 0 ? ` (${flagTags.join(', ')})` : '';
            const isGlobal = Boolean(flags?.global);

            for (const rawSig of obj.exportedMethods) {
                const sig = rawSig.trim();
                if (!sig) continue;
                const parenIdx = sig.indexOf('(');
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
                    source: 'project',
                    verifiedInProject: true,
                });
            }
        }
        return extracted;
    }

    /** Hybrid search across live project CommonModules and the built-in BSP 3.1 reference catalog. */
    public static searchMethods(query: string, metadata?: ConfigurationMetadata): BspSearchResult {
        const splitCamel = (v: string) => v
            .replace(/([а-яёa-z])([А-ЯЁA-Z])/g, '$1 $2')
            .replace(/([А-ЯЁA-Z]+)([А-ЯЁA-Z][а-яёa-z])/g, '$1 $2');

        const projectMethods = this.extractProjectMethods(metadata);
        const projectModulesCount = new Set(projectMethods.map(m => m.module.toLowerCase())).size;
        const projectByKey = new Map(projectMethods.map(m => [`${m.module.toLowerCase()}.${m.method.toLowerCase()}`, m]));

        const staticHybrid: HybridBspMethod[] = this.STANDARD_MODULES.map(m => {
            const match = projectByKey.get(`${m.module.toLowerCase()}.${m.method.toLowerCase()}`);
            if (!match) {
                return { ...m, source: 'bsp_catalog' as const };
            }
            return {
                ...m,
                signature: match.signature,
                context: match.context,
                example: match.example,
                source: 'bsp_catalog' as const,
                verifiedInProject: true,
            };
        });
        const staticKeySet = new Set(staticHybrid.map(m => `${m.module.toLowerCase()}.${m.method.toLowerCase()}`));
        const projectOnly = projectMethods.filter(m => !staticKeySet.has(`${m.module.toLowerCase()}.${m.method.toLowerCase()}`));

        // Project-specific CommonModules appear first when the query matches them, alongside verified BSP entries.
        const merged = [...projectOnly, ...staticHybrid];
        const tokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const results = tokens.length === 0
            ? merged
            : merged.filter(m => {
                const rawHaystack = `${m.module} ${m.method} ${m.signature} ${m.description}`;
                const haystack = `${rawHaystack} ${splitCamel(rawHaystack)}`.toLowerCase();
                return tokens.every(token => haystack.includes(token));
            });

        return {
            results,
            projectModulesCount,
            projectMethodsCount: projectMethods.length,
        };
    }

    /**
     * Formats summary of BSP knowledge for LLM Prompt injection.
     */
    public static getBSPPromptInjection(): string {
        return `Контекст Библиотеки Стандартных Подсистем (БСП):
Используйте только методы, наличие и сигнатуры которых подтверждены модулями текущей конфигурации.
Статический каталог примеров не доказывает наличие метода в установленной версии БСП.
Для чтения одного реквизита рассмотрите специализированный API проекта вместо загрузки всего объекта.
Для строк и структур используйте доступные методы платформы; тяжёлые задачи отделяйте от клиентского UI.
Если сигнатура неизвестна, запросите уточнение вместо выдуманного вызова.`;
    }
}
