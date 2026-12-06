import { executeTool } from '../entities/toolbox/api/executeTool';
import { EXTENSION_VERSION } from '../shared/config/version';
/**
 * 1C:Enterprise Model Context Protocol (MCP) Server.
 * 
 * Exposes 1C architecture intelligence (Metadata, ITS Standards, BSP, Query Builder, Extension Generator)
 * to any MCP-compliant AI client (Cursor, Windsurf, Claude Code, Cline, AGY).
 * 
 * Transport: JSON-RPC 2.0 over STDIO.
 */

import * as readline from 'readline';

interface McpRequest {
    jsonrpc: string;
    id?: string | number | null;
    method: string;
    params?: any;
}

interface McpResponse {
    jsonrpc: string;
    id?: string | number | null;
    result?: any;
    error?: {
        code: number;
        message: string;
        data?: any;
    };
}

export class McpServer1C {
    private static readonly MAX_LINE_BYTES = 2 * 1024 * 1024;
    private rl: readline.Interface;

    constructor() {
        let pendingBytes = 0;
        process.stdin.on('data', (chunk: Buffer | string) => {
            const textChunk = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
            const nlIdx = textChunk.lastIndexOf('\n');
            if (nlIdx === -1) {
                pendingBytes += Buffer.byteLength(textChunk, 'utf8');
                if (pendingBytes > McpServer1C.MAX_LINE_BYTES) {
                    this.sendError(null, -32700, 'Request exceeds 2 MiB framing limit');
                    pendingBytes = 0;
                    process.stdin.pause();
                }
            } else {
                pendingBytes = Buffer.byteLength(textChunk.slice(nlIdx + 1), 'utf8');
            }
        });
        this.rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: false
        });
    }

    public start() {
        this.rl.on('line', (line: string) => {
            if (Buffer.byteLength(line, 'utf8') > McpServer1C.MAX_LINE_BYTES) {
                this.sendError(null, -32700, 'Request exceeds 2 MiB limit');
                return;
            }
            const trimmed = line.trim();
            if (!trimmed) return;
            try {
                const request: McpRequest = JSON.parse(trimmed);
                this.handleRequest(request);
            } catch (err: any) {
                this.sendError(null, -32700, `Parse error: ${err.message}`);
            }
        });
    }

    private handleRequest(req: McpRequest) {
        if (!req || typeof req !== 'object' || Array.isArray(req) || req.jsonrpc !== '2.0' || typeof req.method !== 'string' ||
            (req.id !== undefined && req.id !== null && typeof req.id !== 'string' && typeof req.id !== 'number')) {
            this.sendError(null, -32600, 'Invalid JSON-RPC request');
            return;
        }
        if (req.id === undefined) return; // Notifications never receive a JSON-RPC response.
        if (req.params !== undefined && (!req.params || typeof req.params !== 'object' || Array.isArray(req.params))) {
            this.sendError(req.id, -32602, 'MCP params must be an object');
            return;
        }
        switch (req.method) {
            case 'initialize':
                this.sendResult(req.id, {
                    protocolVersion: '2024-11-05',
                    capabilities: {
                        tools: {}
                    },
                    serverInfo: {
                        name: '1c-copilot-mcp',
                        version: EXTENSION_VERSION
                    }
                });
                break;

            case 'notifications/initialized':
                // Client notification, no response required
                break;

            case 'tools/list':
                this.sendResult(req.id, {
                    tools: this.getToolsList()
                });
                break;

            case 'tools/call':
                this.handleToolCall(req.id, req.params);
                break;

            case 'ping':
                this.sendResult(req.id, {});
                break;

            default:
                if (req.id !== undefined) {
                    this.sendError(req.id, -32601, `Method not found: ${req.method}`);
                }
                break;
        }
    }

    private getToolsList() {
        const readOnlyLocalAnnotations = {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
        };
        return [
            {
                name: '1c_audit_standards',
                description: 'Аудит BSL-кода на соответствие стандартам разработки фирмы «1С» (ИТС) и БСП: поиск вызовов в циклах, отсутствия блокировок данных, модальных вызовов; ограниченный набор эвристик, без гарантии полноты ИТС.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        code: {
                            type: 'string',
                            description: 'Исходный код на встроенном языке 1С (BSL)'
                        },
                        disabledRules: {type:'array',items:{type:'string'},description:'Отключённые правила локального аудита.'}
                    },
                    required: ['code']
                }
            },
            {
                name: '1c_build_batch_query',
                description: 'Шаблон контроля дефицита по явно заданным полям: временные таблицы (ПОМЕСТИТЬ ВТ_), индексирование (ИНДЕКСИРОВАТЬ ПО), виртуальные таблицы с параметрами среза и МенеджерВременныхТаблиц.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        entityName: {
                            type: 'string',
                            description: 'Имя документа или справочника (например, ЗаказКлиента, РеализацияТоваровУслуг)'
                        },
                        tabularSection: {
                            type: 'string',
                            description: 'Имя табличной части (например, Товары)'
                        },
                        registerName: {
                            type: 'string',
                            description: 'Имя регистра накопления для контроля остатков (например, ТоварыНаСкладах)'
                        },
                        registerType: {
                            type: 'string',
                            enum: ['Остатки'],
                            description: 'Тип виртуальной таблицы регистра'
                        },
                        fields: { type: 'array', minItems: 2, items: { type: 'string' }, description: 'Все измерения и один числовой ресурс последним. Сопоставления: Номенклатура=Товар, Склад=@СкладШапки, Количество=Вес.' },
                        sourceMode: {type:'string',enum:['document','table'],description:'document: сохранённые строки базы; table: текущая табличная часть модуля объекта на сервере.'},
                        workspacePath: {type:'string',description:'Путь к проекту для проверки имён полей по реальным метаданным.'},
                        includeScaffolding: {
                            type: 'boolean',
                            description: 'Включать ли BSL-код создания объекта Запрос и обхода выборки'
                        }
                    },
                    required: ['entityName', 'tabularSection', 'registerName', 'fields']
                }
            },
            {
                name: '1c_inspect_query',
                description: 'Локальные структурные проверки и подсказки производительности запроса 1С. syntaxChecked=false, isValid=null не подтверждает синтаксис; false означает найденную структурную ошибку.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        queryText: {
                            type: 'string',
                            description: 'Текст запроса 1С'
                        }
                    },
                    required: ['queryText']
                }
            },
            {
                name: '1c_generate_extension',
                description: 'BSL-шаблон перехвата метода для расширения конфигурации (cfe) без снятия конфигурации с поддержки (&Вместо, &Перед, &После, &ИзменениеИКонтроль с исходником поставщика).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        targetMethod: {
                            type: 'string',
                            description: 'Имя типовой процедуры или функции (например, ОбработкаПроведения, ПриСозданииНаСервере)'
                        },
                        directive: {
                            type: 'string',
                            enum: ['Вместо', 'Перед', 'После', 'ИзменениеИКонтроль'],
                            description: 'Директива расширения 1С'
                        },
                        moduleType: {
                            type: 'string',
                            enum: ['ОбщийМодуль', 'МодульОбъекта', 'МодульМенеджера', 'МодульФормы'],
                            description: 'Тип модуля; определяет применимость сигнатуры события. По умолчанию МодульОбъекта.'
                        },
                        isFunction: {
                            type: 'boolean',
                            description: 'Является ли метод функцией (true) или процедурой (false)'
                        },
                        parameters: {
                            type: 'array',
                            items: { type: 'string' },
                            description: 'Список параметров метода (например, ["Отказ", "РежимПроведения"])'
                        },
                        customLogic: {
                            type: 'string',
                            description: 'Пользовательская бизнес-логика для вставки в перехват'
                        },
                        originalMethodCode: {
                            type: 'string',
                            description: 'Исходный BSL-код типового метода поставщика (обязателен для &ИзменениеИКонтроль)'
                        },
                        removeSnippet: {
                            type: 'string',
                            description: 'Точный фрагмент типового метода для оборачивания в #Удаление/#КонецУдаления'
                        },
                        insertAfterSnippet: {
                            type: 'string',
                            description: 'Опорная строка в теле метода, после которой вставляется #Вставка'
                        },
                        compilationDirective: {
                            type: 'string',
                            enum: ['&НаКлиенте', '&НаСервере', '&НаКлиентеНаСервереБезКонтекста', '&НаСервереБезКонтекста'],
                            description: 'Директива компиляции 1С для сгенерированного перехвата'
                        }
                    },
                    required: ['targetMethod', 'directive']
                }
            },
            {
                name: '1c_bsp_search',
                description: 'Гибридный поиск методов БСП 3.1 и экспортных процедур общих модулей проекта (CommonModules).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        query: {
                            type: 'string',
                            description: 'Поисковый запрос (например: "чтение реквизита", "длительные операции", "строки")'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Опциональный путь к проекту 1С для включения общих модулей конфигурации'
                        }
                    }
                }
            },
            {
                name: '1c_scan_metadata',
                description: 'Сканирование метаданных конфигурации 1С (Configuration.xml или проект EDT) для построения контекста справочников, документов и регистров с Path-Jail и пагинацией.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        workspacePath: {
                            type: 'string',
                            description: 'Абсолютный путь к каталогу конфигурации 1С'
                        },
                        offset: {
                            type: 'integer',
                            minimum: 0,
                            default: 0,
                            description: 'Смещение для пагинации объектов метаданных (по умолчанию 0)'
                        },
                        limit: {
                            type: 'integer',
                            minimum: 1,
                            maximum: 250,
                            default: 100,
                            description: 'Максимум объектов на странице (по умолчанию 100, макс 250)'
                        },
                        kind: {
                            type: 'string',
                            description: 'Фильтр по виду объекта (Справочник, Документ, РегистрНакопления, РегистрСведений, ПланВидовХарактеристик, Перечисление)'
                        },
                        query: {
                            type: 'string',
                            description: 'Фильтр по имени или синониму объекта метаданных'
                        },
                        compact: {
                            type: 'boolean',
                            default: true,
                            description: 'Компактный формат (по умолчанию true): имя, вид и счётчики реквизитов/ТЧ без полного дампа полей'
                        },
                        forceRefresh: {
                            type: 'boolean',
                            default: false,
                            description: 'Сбросить кеш метаданных перед сканированием конфигурации'
                        }
                    },
                    required: ['workspacePath']
                }
            },
            {
                name: '1c_generate_bdd_feature',
                description: 'Оформление .feature с полным требованием и явными шагами из библиотеки Vanessa. stepCount и executionVerified показывают состав черновика; исполнение не подтверждается.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        entityName: {
                            type: 'string',
                            description: 'Имя документа или бизнес-сущности (например: ЗаказКлиента, РеализацияТоваровУслуг)'
                        },
                        tabularSection: {
                            type: 'string',
                            description: 'Имя табличной части, если известно'
                        },
                        registerName: {
                            type: 'string',
                            description: 'Имя регистра, если известно'
                        },
                        stepsText: {
                            type: 'string',
                            description: 'Реальные шаги Дано/Когда/Тогда или Given/When/Then с таблицами из вашей библиотеки Vanessa.'
                        },
                        prompt: {
                            type: 'string',
                            description: 'Произвольное текстовое описание сценария тестирования на естественном языке'
                        }
                    }
                }
            },
            {
                name: '1c_analyze_tech_log',
                description: 'High-Load анализатор Технологического Журнала 1С (ТЖ): текст или потоковый разбор файлов/каталогов rphost_*.log с графом WaitConnections <-> t:connectID, Топ-N контекстов/SQL, таблицами _AccumRg* и planSQLText.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        rawLog: {
                            type: 'string',
                            description: 'Сырой текст фрагмента технологического журнала 1С'
                        },
                        logPath: {
                            type: 'string',
                            description: 'Путь к файлу или каталогу логов rphost_*.log для потокового анализа'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Корневой каталог для ограничения Path-Jail при чтении logPath'
                        },
                        topN: {
                            type: 'integer',
                            minimum: 1,
                            maximum: 20,
                            description: 'Количество записей в Топ-N контекстов и SQL-шаблонов (по умолчанию 5)'
                        }
                    }
                }
            },
            {
                name: '1c_refactor_query',
                description: 'Подготовка пакета из одного SELECT с одним виртуальным JOIN. Сохраняет имена полей и семантику NULL; неподдерживаемый вход возвращает без изменений с reason. Выборка становится вторым результатом пакета.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        rawQuery: {
                            type: 'string',
                            description: 'Исходный текст запроса 1С для оптимизации'
                        }
                    },
                    required: ['rawQuery']
                }
            },
            {
                name: '1c_review_git_diff',
                description: 'Локальный аудит Git Diff модулей BSL (.bsl/.os) по стандартам ИТС, запросам и правилам команды (.1c-copilot-rules.md) с фильтрацией .normahubignore.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        workspacePath: {
                            type: 'string',
                            description: 'Путь к Git-репозиторию конфигурации 1С'
                        },
                        diffText: {
                            type: 'string',
                            description: 'Готовый unified diff (альтернатива вызову git diff)'
                        },
                        staged: {
                            type: 'boolean',
                            description: 'Проверять только staged изменения (git diff --cached)'
                        },
                        baseRef: {
                            type: 'string',
                            description: 'Базовая ветка/коммит для сравнения (например origin/main)'
                        },
                        disabledRules: {
                            type: 'array',
                            items: { type: 'string' },
                            description: 'Отключённые правила аудита.'
                        },
                        outputFormat: {
                            type: 'string',
                            enum: ['markdown', 'sarif', 'gitlab', 'junit'],
                            default: 'markdown',
                            description: 'Формат отчёта CI/CD: markdown (по умолчанию), sarif (SARIF 2.1.0), gitlab (GitLab Code Quality) или junit (JUnit XML).'
                        }
                    }
                }
            },
            {
                name: '1c_inspect_skd',
                description: 'Глубокий анализ XML-схемы компоновки данных 1С СКД (DataCompositionSchema): аудит запросов, параметров виртуальных таблиц, объектных связей в памяти, autoFillFields и кросс-проверка вычисляемых полей, итогов и dataPath связей (SKD-CALC-001/TOT-001/LINK-001).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        schemaXml: {
                            type: 'string',
                            description: 'XML-текст схемы СКД (DataCompositionSchema)'
                        },
                        schemaPath: {
                            type: 'string',
                            description: 'Путь к файлу XML схемы СКД'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Путь к рабочей области для проверки Path-Jail'
                        }
                    }
                }
            },
            {
                name: '1c_generate_skd',
                description: 'Детерминированная генерация XML-схемы компоновки данных (DataCompositionSchema) из 1С-запроса с полями набора, ресурсами, параметрами и вариантом настроек.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        queryText: {
                            type: 'string',
                            description: 'Текст запроса 1С или пакетного запроса (последний ВЫБРАТЬ без ПОМЕСТИТЬ)'
                        },
                        title: {
                            type: 'string',
                            description: 'Заголовок основного варианта отчёта СКД'
                        },
                        resources: {
                            type: 'array',
                            items: { type: 'string' },
                            description: 'Явный список числовых полей-ресурсов для автоитогов (Сумма(...))'
                        }
                    },
                    required: ['queryText']
                }
            },
            {
                name: '1c_inspect_managed_form',
                description: 'Анализ XML управляемой формы 1С (Form.xml / EDT .form) и BSL-модуля формы: динамические списки без MainTable, серверные вызовы из ПриАктивизацииСтроки (ITS-FORM-002) и &НаСервере без контекста (ITS-FORM-003).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        formXml: {
                            type: 'string',
                            description: 'XML-текст управляемой формы (Form.xml или .form)'
                        },
                        formPath: {
                            type: 'string',
                            description: 'Путь к файлу Form.xml или .form'
                        },
                        moduleCode: {
                            type: 'string',
                            description: 'BSL-код модуля управляемой формы'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Корневой каталог для ограничения Path-Jail'
                        }
                    }
                }
            },
            {
                name: '1c_audit_cfe_project_upgrade',
                description: 'Пакетный аудит совместимости всего каталога расширения (.CFE) с новым релизом типовой конфигурации поставщика (пропавшие модули CFE-PRJ-001, конфликты сигнатур и патчей #Вставка/#Удаление).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        extensionRootPath: {
                            type: 'string',
                            description: 'Путь к каталогу выгрузки расширения (.CFE)'
                        },
                        newVendorRootPath: {
                            type: 'string',
                            description: 'Путь к каталогу выгрузки нового релиза типовой конфигурации'
                        },
                        oldVendorRootPath: {
                            type: 'string',
                            description: 'Опциональный путь к старому релизу типовой конфигурации для 3-way анализа &Вместо'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Корневой каталог для ограничения Path-Jail'
                        }
                    },
                    required: ['extensionRootPath', 'newVendorRootPath']
                }
            },
            {
                name: '1c_generate_module_passport',
                description: 'Генерация структурированного Бизнес-паспорта BSL-модуля (роль, экспортный API, движения по регистрам, запрашиваемые таблицы, ФО, риски и Mermaid-диаграмма движений).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        code: {
                            type: 'string',
                            description: 'Исходный BSL-код модуля 1С'
                        },
                        moduleName: {
                            type: 'string',
                            description: 'Имя объекта/модуля (например, РеализацияТоваровУслуг)'
                        },
                        workspacePath: {
                            type: 'string',
                            description: 'Опциональный путь к проекту 1С для обогащения метаданными'
                        }
                    },
                    required: ['code']
                }
            },
            {
                name: '1c_generate_yaxunit',
                description: 'Детерминированная генерация готового тестового модуля YAxUnit (#Область ПрограммныйИнтерфейс, ИсполняемыеСценарии, откат транзакций, Мокито-подсказки) для BSL-функций и ОбработкаПроведения.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        code: {
                            type: 'string',
                            description: 'BSL-код тестируемого модуля'
                        },
                        targetMethod: {
                            type: 'string',
                            description: 'Имя конкретного метода для генерации сценария (опционально)'
                        },
                        moduleName: {
                            type: 'string',
                            description: 'Имя тестируемого модуля или объекта'
                        },
                        isObjectModule: {
                            type: 'boolean',
                            description: 'Является ли модуль модулем объекта документа/справочника (для изоляции в транзакции)'
                        }
                    },
                    required: ['code']
                }
            },
            {
                name: '1c_analyze_cfe_upgrade',
                description: 'Анализ конфликтов расширения конфигурации CFE при обновлении типовой конфигурации (проверка сигнатур, удалённых методов, #Удаление/#Вставка блоков и 3-way изменений под &Вместо).',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        extensionModuleCode: {
                            type: 'string',
                            description: 'BSL-код модуля расширения CFE'
                        },
                        newVendorModuleCode: {
                            type: 'string',
                            description: 'BSL-код соответствующего модуля нового типового релиза'
                        },
                        oldVendorModuleCode: {
                            type: 'string',
                            description: 'BSL-код модуля старого типового релиза для 3-way анализа &Вместо'
                        }
                    },
                    required: ['extensionModuleCode', 'newVendorModuleCode']
                }
            },
            {
                name: '1c_generate_logcfg',
                description: 'Генерация готового конфигурационного файла logcfg.xml технологического журнала 1С для расследования блокировок, медленного SQL и исключений.',
                annotations: { ...readOnlyLocalAnnotations },
                inputSchema: {
                    type: 'object',
                    properties: {
                        preset: {
                            type: 'string',
                            enum: ['locks', 'slow_sql', 'exceptions', 'full_incident'],
                            description: 'Профиль сбора событий ТЖ (по умолчанию full_incident)'
                        },
                        logDir: {
                            type: 'string',
                            description: 'Каталог сохранения логов на сервере 1С'
                        },
                        historyHours: {
                            type: 'integer',
                            minimum: 1,
                            maximum: 168,
                            description: 'Глубина хранения логов в часах (1..168, по умолчанию 24)'
                        },
                        slowSqlMs: {
                            type: 'integer',
                            minimum: 100,
                            maximum: 600000,
                            description: 'Порог медленных SQL/SDBL событий в миллисекундах (по умолчанию 1000)'
                        }
                    }
                }
            }
        ];
    }

    private async handleToolCall(id: string | number | null | undefined, params: any) {
        if (!params || !params.name) {
            this.sendError(id, -32602, 'Missing tool name in params');
            return;
        }

        const args = params.arguments === undefined ? {} : params.arguments;

        try {
            const result = await executeTool(params.name, args);
            this.sendToolResponse(id, result);
        } catch (err: any) {
            this.sendToolResponse(id, { error: err.message }, true);
        }
    }

    private sendToolResponse(id: string | number | null | undefined, data: any, isError = false) {
        this.sendResult(id, {
            content: [
                {
                    type: 'text',
                    text: typeof data === 'string' ? data : JSON.stringify(data, null, 2)
                }
            ],
            isError
        });
    }

    private sendResult(id: string | number | null | undefined, result: any) {
        const resp: McpResponse = {
            jsonrpc: '2.0',
            id,
            result
        };
        process.stdout.write(JSON.stringify(resp) + '\n');
    }

    private sendError(id: string | number | null | undefined, code: number, message: string) {
        const resp: McpResponse = {
            jsonrpc: '2.0',
            id,
            error: { code, message }
        };
        process.stdout.write(JSON.stringify(resp) + '\n');
    }
}

if (require.main === module) {
    const server = new McpServer1C();
    server.start();
}
