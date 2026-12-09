# 1C Copilot: 18 локальных MCP-инструментов и AI-помощник для 1С:Предприятие и BSL

[![CI](https://github.com/Normahub/1c-bsl-ai-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Normahub/1c-bsl-ai-copilot/actions/workflows/ci.yml)
[![Release v2.0.1](https://img.shields.io/github/v/release/Normahub/1c-bsl-ai-copilot?label=Release)](https://github.com/Normahub/1c-bsl-ai-copilot/releases/tag/v2.0.1)
[![npm @normahub/1c-copilot-mcp](https://img.shields.io/npm/v/@normahub/1c-copilot-mcp?label=mcp%20npm)](https://www.npmjs.com/package/@normahub/1c-copilot-mcp)
[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/normahub.1c-copilot.svg)](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot)
[![Open VSX](https://img.shields.io/open-vsx/v/normahub/1c-copilot?label=Open%20VSX)](https://open-vsx.org/extension/normahub/1c-copilot)
[![Glama MCP Server](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot/badge)](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[English Documentation (README.en.md)](README.en.md) · [Автономный MCP-пакет](packages/mcp/README.md) · [Бенчмарк normahub-1c-bench-2026](benchmarks/normahub-1c-bench-2026/README.md) · [Политика безопасности](SECURITY.md)

**AST-анализатор кода BSL по стандартам ИТС, 18 локальных MCP-инструментов по stdio, обратимый клиентский DLP, мост к Конфигуратору 1С / EDT и локальный ИИ через Ollama под лицензией MIT.**

Работает в **VS Code**, **Cursor**, **Windsurf**, **Claude Code**, **Cline** и **Roo Code**. Локальный режим запускается **без API-ключа и без регистрации**.

![Демонстрация 1C Copilot v2.0.0: @-метаданные, генерация запроса и авто-исправление замечаний ИТС](docs/media/2.0.0/demo-20s.gif)

---

## Быстрый старт

### Вариант 1: отдельный MCP-сервер (Claude Code, Cursor, Cline, Roo Code)

```bash
npx -y @normahub/1c-copilot-mcp@2.0.1
```

Конфигурация `.mcp.json` / `mcp_config.json`:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "npx",
      "args": ["-y", "@normahub/1c-copilot-mcp@2.0.1"],
      "env": {
        "MCP_ALLOWED_WORKSPACE_ROOT": "/abs/path/to/1c-export"
      }
    }
  }
}
```

[Создайте конфигурацию для Claude Code, Cursor, Windsurf или Zed](packages/mcp/README.md#generate-a-client-configuration-from-the-source-checkout).

Каталог Glama: [normahubcc/1c-bsl-ai-copilot](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot) (список 18 инструментов и [MCP Inspector](https://glama.ai/mcp/inspector)).

### Вариант 2: расширение для IDE (VS Code / Cursor / Windsurf / Trae / Kiro)

- **VS Code Marketplace:** `normahub.1c-copilot` ([страница расширения](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot))
- **Open VSX Registry:** `normahub.1c-copilot` ([Open VSX](https://open-vsx.org/extension/normahub/1c-copilot))
- **GitHub Releases (`.vsix`, `NormaHubCopilot.epf`, `normahub-sidecar-win-x64.exe` + `SHA256SUMS`):**

```bash
code --install-extension 1c-copilot-2.0.1.vsix
# или для Cursor:
cursor --install-extension 1c-copilot-2.0.1.vsix
```

### 3 режима работы под любую политику безопасности

| Режим | Ключ | Стоимость | Что доступно |
|---|---|---|---|
| **Полностью офлайн (без ключа)** | Не нужен | Локально (без API) | Все **18 MCP-тулов**, аудит ИТС, формы `Form.xml`, генератор/аудит СКД, 3-way аудит обновлений `.CFE`, тесты YAxUnit и Vanessa BDD, бизнес-паспорт модуля, разбор ТЖ `rphost_*.log`, SARIF / CodeClimate / JUnit для CI |
| **Локальный ИИ (Ollama / LM Studio)** | Не нужен (loopback) | Локально (loopback) | Автодополнение Ghost Text (`Tab`), генерация запросов по `@`-метаданным, редактирование фрагмента (`Ctrl+Alt+K`), self-heal ошибок 1С локально внутри периметра |
| **Облачный BYOM / шлюз NormaHub** | Свой ключ или `normahub.cc` | По тарифам провайдера | Быстрый маршрутизатор **`Автоматически`** (`AutoModelRouter`), NormaHub, OpenAI, Gemini, DeepSeek, OpenRouter, корпоративный прокси + CA PEM + обратимый клиентский DLP |

---

## Ключевые возможности

### Статический анализ, управляемые формы и СКД

Инспектор управляемых форм (`ITS-FORM-001..003`) разбирает `Form.xml` и модуль формы для выгрузок Конфигуратора и `1C:EDT` (`http://g5.1c.ru/v8/dt/form`), выявляя `ПроизвольныйЗапрос` без `ОсновнаяТаблица`, серверные вызовы в `ПриАктивизацииСтроки` и лишний контекст `&НаСервере`. Генератор и валидатор СКД (`1c_generate_skd`, `1c_inspect_skd`) строят `DataCompositionSchema` XML с ресурсами (`СУММА`/`КОЛИЧЕСТВО`) и проверяют виртуальные таблицы (`ДвиженияССубконто`, `ФактическийПериодДействия`, `СрезПоследних`), соединения и автозаполнение. Бизнес-паспорт модуля (`1c_generate_module_passport`) собирает экспортные методы (включая `Асинх`), движения по регистрам, запрашиваемые таблицы метаданных, функциональные опции, проверки `ПравоДоступа` / RLS, риски округления копеек в циклах и безопасную Mermaid-схему.

### Аудит .CFE, тесты и CI/CD

Пакетный 3-way аудит (`1c_audit_cfe_project_upgrade`) сверяет выгрузку расширения `.cfe` с новым и старым релизами типовой конфигурации по пропавшим объектам (`CFE-PRJ-001`), расхождению сигнатур `&Вместо`/`&Перед`/`&После` и конфликтам `#Вставка`/`#Удаление`. Детерминированные генераторы формируют юнит-тесты YAxUnit (`.bsl`) и каркасы Vanessa BDD с очисткой `Знач`/значений по умолчанию и транзакционной изоляцией (`НачатьТранзакцию()` / `Если ТранзакцияАктивна() Тогда ОтменитьТранзакцию()`). CLI `toolbox-cli --git-diff --format sarif|codeclimate|junit` выгружает отчёты SARIF 2.1.0, GitLab CodeClimate и JUnit XML в CI/CD без запуска платформы `1С`.

### MCP-сервер, обратимый DLP и мост к Конфигуратору

Автономный сервер предоставляет 18 read-only stdio MCP-инструментов (`1c_*`) со строгими JSON Schema, принудительным `Path-Jail` (`MCP_ALLOWED_WORKSPACE_ROOT`), 2 МБ-лимитом фрейминга stdin и оценкой `100/100 (A+)` в [`mcpsheriff`](https://github.com/Normahub/mcpsheriff). Обратимый клиентский DLP (`dlpScrubber`) маскирует `Pwd=`, `HTTPСоединение` / `HTTPConnection`, URI БД (`mongodb+srv://`, `clickhouse://`, `socks5://`), токены и номера карт (Луна) до отправки из IDE, вырезая `<think>` до восстановления; `AutoModelRouter` выбирает быструю здоровую модель в режиме `Автоматически`. Локальный агент Sidecar (`127.0.0.1:18833`, поставляется также готовым portable-бинарником `normahub-sidecar-win-x64.exe`) с эфемерным bearer-токеном связывает расширение с Конфигуратором 1С и TurboConf через маркеры буфера обмена (`// запрос:`, `// ии:`, `// yaxunit:`, `// аудит`), 8 хоткеев TurboConf и готовый [`NormaHubCopilot.epf`](epf/README.md) с проверкой права `Администрирование`, а интерфейс включает 5-шаговый Мастер-гайд и 14 языков `Tier 1` (`ru`, `en`, `kk`, `be`, `uk`, `uz`, `ky`, `az`, `hy`, `ka`, `ro`, `de`, `pl`, `vi`).

---

## Полный каталог из 18 локальных MCP-инструментов

| № | Инструмент | Назначение |
|---|---|---|
| 1 | `1c_audit_standards` | AST-проверка ИТС (`ITS-PERF-001/003`, `ITS-LOCK-001`, `ITS-TXN-001`, `ITS-SEC-001/002`, `ITS-ERR-001`, `ITS-CS-001`, `ITS-UI-003`, inline `ПриАктивизацииСтроки`) |
| 2 | `1c_build_batch_query` | Конструктор пакетного запроса контроля дефицита через ВТ |
| 3 | `1c_inspect_query` | Инспектор антипаттернов запросов 1С (`ITS-QUERY-001..009`) |
| 4 | `1c_refactor_query` | Детерминированный вынос `ЛЕВОЕ СОЕДИНЕНИЕ` с виртуальной таблицей во ВТ с индексом |
| 5 | `1c_generate_extension` | Генератор шаблонов перехвата `.cfe` (`&Вместо`, `&Перед`, `&После`, `&ИзменениеИКонтроль`) |
| 6 | `1c_bsp_search` | Поиск по 40 типовым методам БСП 3.1 и экспортным общим модулям проекта |
| 7 | `1c_scan_metadata` | Индексатор метаданных XML/EDT (`Configuration.xml` / `.mdo`) с `Path-Jail` и пагинацией |
| 8 | `1c_generate_bdd_feature` | Каркас `.feature` для Vanessa Automation без искажения требований |
| 9 | `1c_analyze_tech_log` | Потоковый разбор ТЖ 1С (`TLOCK`, `TDEADLOCK`, `EXCP`, долгий SQL) + граф ожиданий |
| 10 | `1c_generate_logcfg` | Генератор безопасного `logcfg.xml` под инцидент |
| 11 | `1c_review_git_diff` | Ревью `git diff` модулей BSL в текст, **SARIF 2.1.0**, **CodeClimate JSON** или **JUnit XML** |
| 12 | `1c_inspect_skd` | Проверка XML-схемы компоновки данных (СКД / `DataCompositionSchema`) |
| 13 | `1c_generate_skd` | Генерация готового XML СКД по тексту запроса 1С |
| 14 | `1c_inspect_managed_form` | Аудит `Form.xml` (Конфигуратор и EDT) + модуля формы (`ITS-FORM-001..003`) |
| 15 | `1c_analyze_cfe_upgrade` | Анализ конфликтов модуля `.cfe` при обновлении конфигурации поставщика (2/3-way) |
| 16 | `1c_audit_cfe_project_upgrade` | Массовая проверка всего каталога выгрузки `.cfe` против нового релиза типовой |
| 17 | `1c_generate_module_passport` | Markdown бизнес-паспорт модуля, риски и Mermaid-диаграмма движений |
| 18 | `1c_generate_yaxunit` | Генератор модулей юнит-тестов YAxUnit (`.bsl`) с транзакционной изоляцией |

---

## Воспроизводимый бенчмарк `normahub-1c-bench-2026`

Проверен на живом собранном stdio MCP-сервере (`bin/mcp-server-1c.js`, Node `v22.23.3`, Linux) на 10 реальных задачах 1С (циклические запросы ИТС, перевод JOIN на ВТ, пакет дефицита, генерация и аудит СКД, аудит управляемой формы EDT, YAxUnit, паспорт модуля, конфликт `.cfe`, разбор ТЖ `rphost`):

- **Пройдено задач:** `10 / 10 (100%)`
- **Суммарное время 10 независимых запусков stdio MCP:** `407.88 мс` (`40.6 мс` в среднем на вызов с холодным стартом процесса Node)
- **Обращений к облаку / стоимость:** `0` (полностью офлайн)

Воспроизвести у себя:

```bash
npm run build
node benchmarks/normahub-1c-bench-2026/run_benchmark.mjs --mode local-mcp
```

---

## Скриншоты

| Пошаговый Мастер-гайд и старт без ключа | ИИ-Пилот (`@`-метаданные + ИТС-фикс) |
|---|---|
| ![Мастер-гайд и вход](docs/media/2.0.0/01-auth-splash.png) | ![ИИ-Пилот 1С](docs/media/2.0.0/02-cockpit-dx.png) |
| **Каталог инструментов 1С и .CFE** | **Провайдеры (NormaHub, Ollama, BYOM)** |
| ![Каталог инструментов](docs/media/2.0.0/03-tools-catalog.png) | ![Настройки провайдеров](docs/media/2.0.0/04-providers-settings.png) |

---

## Ограничения и границы применимости

- Статический анализ (`ITS`, `СКД`, `Form.xml`) работает по AST и XML-выгрузке без запуска платформы 1С, поэтому поведение RLS-правил и планы запросов на реальной СУБД нужно проверять нагрузочными или YAxUnit-тестами.
- Мост к Конфигуратору и TurboConf (буфер обмена и административная выгрузка EPF) рассчитан на локальный клиент `1С:Предприятие` под Windows; на Linux и macOS доступна работа с XML/EDT-выгрузками, MCP-сервером и CI-анализаторами.
- Клиентский DLP (`dlpScrubber`) маскирует известные реквизиты доступа и секреты перед отправкой в облачные провайдеры, но не заменяет сетевую изоляцию периметра; для закрытых контуров используйте автономный режим без ключа или локальную Ollama.
- Инструменты `.cfe`-диффа анализируют выгруженные исходники конфигураций и расширений (XML или EDT), а не бинарные контейнеры `.cf` / `.cfe` напрямую.

---

## Документация

- [English README (README.en.md)](README.en.md)
- [Руководство по публикации в каталогах (Marketplace / Open VSX / npm / MCP Registry)](docs/publishing-guide.md)
- [Заметки к релизу v2.0.1](docs/releases/v2.0.1.md) · [История изменений](CHANGELOG.md)
- [Безопасность и DLP](SECURITY.md) · [Краткий паспорт для AI-агентов (`llms.txt`)](llms.txt)

Лицензия: **MIT** · NormaHub Engineering Team.
