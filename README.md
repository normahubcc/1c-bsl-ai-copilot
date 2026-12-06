# 1C Copilot (BSL, AI & MCP) — NormaHub

**`0.1.0` — production release for VS Code and Cursor (`normahub.1c-copilot` · MCP `@normahub/1c-copilot-mcp`).** Local 1C:Enterprise / BSL tooling (ITS & SKD audit, Git Diff review, CFE `&ИзменениеИКонтроль` & upgrade analyzer, streaming Tech Log parser, BSP 3.1 + project search, Vanessa BDD drafts and **13 read-only stdio MCP tools**) works completely offline without an API key, while AI helpers generate reviewable query & BSL drafts via **NormaHub** or any **OpenAI-compatible provider** (**OpenAI / ChatGPT**, **Google Gemini**, **DeepSeek**, **OpenRouter**, **Ollama**, **LM Studio**).

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot) · [Open VSX](https://open-vsx.org/extension/normahub/1c-copilot) · [GitHub Releases](https://github.com/normahubcc/1c-bsl-ai-copilot/releases) · [Support / Issues](https://github.com/normahubcc/1c-bsl-ai-copilot/issues) · [Русская документация](#возможности-и-настройка)

## Visual Preview

| Auth Splash (NormaHub + 3rd-party path) | AI Cockpit DX (Draft v2 + ITS Fix + `@` mentions) |
| --- | --- |
| ![Auth Splash — 1-click NormaHub sign-in, manual key, third-party providers](https://raw.githubusercontent.com/normahubcc/1c-bsl-ai-copilot/main/docs/media/0.1.0/01-auth-splash.png) | ![AI Cockpit — Query draft v2, local ITS post-check and 1-click fix](https://raw.githubusercontent.com/normahubcc/1c-bsl-ai-copilot/main/docs/media/0.1.0/02-cockpit-dx.png) |

| 1C Tools Catalog (AI + Local) | Provider Settings (BYOM & Key Isolation) |
| --- | --- |
| ![1C Tools Catalog — Query generator, deficit check, CFE extensions, BSP, Tech Log](https://raw.githubusercontent.com/normahubcc/1c-bsl-ai-copilot/main/docs/media/0.1.0/03-tools-catalog.png) | ![Provider Settings — OpenAI, Gemini, DeepSeek, OpenRouter, Ollama, LM Studio](https://raw.githubusercontent.com/normahubcc/1c-bsl-ai-copilot/main/docs/media/0.1.0/04-providers-settings.png) |

## English Quick Start

1. Install **`normahub.1c-copilot`** from VS Code Marketplace, Open VSX, or a verified `.vsix` from GitHub Releases.
2. Open any trusted local `.bsl`, `.1c`, or `.os` file (or XML/EDT dump with `Configuration.xml` / `metadata.json`). Local ITS diagnostics, Quick Fixes, Git Diff review (`.1c-copilot-rules.md`), SKD/CFE inspection, BSP search, streaming Tech Log parsing, and **13 stdio MCP tools** work immediately with no key.
3. Choose any of the **14 Tier 1 UI languages** (`RU`, `KK`, `BE`, `UK`, `UZ`, `KY`, `AZ`, `HY`, `KA`, `RO`, `EN`, `DE`, `PL`, `VI`) from the panel header picker.
4. For cloud or local AI:
   - **NormaHub 1-click auth (exclusive to `normahub.cc`):** click **Sign in via NormaHub** on the Auth Splash (or paste `nr_hub_...` in **Settings**). Auth callbacks verify a one-time `state` with TTL and prompt before persisting.
   - **Third-party OpenAI-compatible providers (API key / URL, no third-party OAuth):** click **Other provider: OpenAI, Gemini, DeepSeek, Ollama…** on Auth Splash or choose a preset in **Settings** (**OpenAI**, **Google Gemini**, **DeepSeek**, **OpenRouter**, **Ollama**, **LM Studio**, or custom gateway). Keys are isolated per origin in VS Code `SecretStorage`, and mismatched key prefixes (`nr_hub_*` vs `sk-*` / `AIza*` / `sk-or-v1-*`) offer 1-click provider switching.
5. Use **`Ctrl+Alt+K`** (`Cmd+Alt+K` on macOS) to edit a BSL selection or enclosing procedure via diff preview, type **`@Type.Name`** in the AI composer for metadata autocomplete & Targeted RAG prioritization, review local ITS post-check hints right under every generated draft with 1-click **Fix ITS issues**, revisit prior generations in **Draft History** (`normahub1c.draftHistoryLimit`), or launch the **Managed Python Sidecar** without a separate Node.js install (`ELECTRON_RUN_AS_NODE=1`).

Review [privacy](https://normahub.cc/privacy) and [terms](https://normahub.cc/terms). AI output is always an unverified draft: verify generated queries and BSL code in your own 1C test environment before production deployment. Linux VS Code and Cursor are the qualified test environments; Windows, macOS, binary `.epf`, live EDT bridges and paid third-party cloud keys require separate validation.

---

## Возможности и настройка

### Первый результат без API-ключа

1. Установите расширение и откройте локальный `.bsl`, `.1c` или `.os` в доверенной рабочей области.
2. Откройте любой BSL-фрагмент и запустите **Инструменты 1С → Проверить и объяснить BSL** или используйте встроенные Quick Fix прямо в редакторе (`ITS-PERF-001`, `ITS-LOCK-001`, `ITS-UI-003`, `ITS-BSP-001`, подавление `// normahub-disable-next-line`).
3. Для генерации с учётом реальной конфигурации откройте XML/EDT-выгрузку (`Configuration.xml` / `.mdo`) или добавьте `metadata.json` и выполните **Сканировать метаданные**.

Переключатель языка в заголовке открывает меню с поиском по **14 языкам Tier 1** (`RU`, `KK`, `BE`, `UK`, `UZ`, `KY`, `AZ`, `HY`, `KA`, `RO`, `EN`, `DE`, `PL`, `VI`) и сохраняет выбор. Идентификаторы BSL, метаданные и код остаются нетронутыми.

### Подключение AI (NormaHub, OpenAI, Gemini, Ollama, BYOM)

Авторизация в один клик (**Войти через NormaHub**) реализована **исключительно для [NormaHub](https://normahub.cc)** (одноразовый `state` с TTL и подтверждение внешнего URI-возврата перед сохранением ключа). Для сторонних OpenAI-совместимых провайдеров (**OpenAI / ChatGPT**, **Google Gemini** `/v1beta/openai`, **DeepSeek**, **OpenRouter**, локальных **Ollama** / **LM Studio** и **Свой OpenAI API**) браузерная OAuth-авторизация не используется — нажмите **«Другой провайдер: OpenAI, Gemini, DeepSeek, Ollama…»** на стартовом экране или выберите пресет в **Настройках** (`normahub1c.baseUrl`).

- **Изоляция ключей и защита префикса:** ключи хранятся раздельно по origin шлюза в VS Code `SecretStorage` (`normahub1c.apiKey` и `normahub1c.providerKey.<origin>`). Ключи `nr_hub_*` никогда не передаются на сторонние домены и публичный HTTP. При вставке несовместимого префикса ключа (`nr_hub_*` против `sk-*` / `AIza*` / `sk-or-v1-*`) панель предупреждает о несоответствии и предлагает подключить нужного провайдера в 1 клик.
- **Reasoning-aware транспорт:** для `o1` / `o3` / `o4` / `gpt-5` автоматически передаётся `max_completion_tokens` (без `temperature`); для Gemini автоматически нормализуется префикс `models/`; для inline в **Ollama** и **`deepseek-v4.1-flash-1017`** передаётся `reasoning_effort: 'none'`; служебные блоки `<think>...</think>` отфильтровываются в Webview-потоке и Sidecar; проверка `/models` имеет таймаут `12 с` с подсказкой по корпоративному прокси.
- **Корпоративный контур:** клиентский обратимый DLP-скраббер (`dlpEnabled`, `dlpRedactPii`, маскирует пароли, `nr_hub_*`, `sk-*`, `AIza*`, токены и ПДн), `.normahubignore` / `.copilotignore`, прокси `CONNECT` (`proxyUrl` / `HTTP(S)_PROXY`), собственный PEM CA (`caCertPath`), `allowInsecurePrivateHttp`, `airGappedOnly` и `allowedEndpoints`, защита от DNS-rebinding и IMDS SSRF.

### Ежедневные DX-сценарии в Cockpit и редакторе

| Функция / Команда | Горячая клавиша | Описание |
| --- | --- | --- |
| Пост-проверка ИТС черновика + **Исправить замечания ИТС** | — | Автоматически прогоняет сгенерированный черновик запроса или BSL-кода через `StandardsChecker` / `QueryBuilder` (с учётом `auditDisabledRules`) и запускает уточнение по найденным замечаниям в 1 клик |
| `normahub1c.editSelectionWithAi` | `Ctrl+Alt+K` / `Cmd+Alt+K` | Изменяет выделенный фрагмент (или окружающую процедуру/функцию BSL при пустом выделении) через diff preview и точечную замену диапазона |
| `@Тип.Имя` в промпте Cockpit | `@` в поле ввода | Автодополнение объектов из метаданных проекта (`#mentionMenu`) с клавиатурной навигацией (`ArrowUp`/`ArrowDown`/`Enter`) и приоритетным включением в Targeted RAG |
| История AI-черновиков (`normahub1c.showDraftHistory`) | Кнопка в шапке / статус-меню | Хранит последние генерации на проект в `workspaceState` (лимит `normahub1c.draftHistoryLimit`: `0..100`, по умолчанию `20`) с открытием в редакторе или очисткой |
| Генерация / Перехват CFE / БСП / ИТС / Vanessa / ТЖ | `Ctrl+Alt+Q`, `E`, `B`, `I`, `V`, `T` | Основные команды редактора (подменю **Инструменты 1С**) с захватом версии документа и защитой от устаревшего применения |

### Таблица инструментов (Локально и AI)

| Инструмент / Сценарий | Что делает и какие границы действуют |
| --- | --- |
| AI-помощник (Запрос 1С / Код BSL) | Потоковый SSE с JSON-fallback, итеративная доработка `v1 → v2…`, пост-проверка ИТС, `@`-упоминания метаданных, diff → однократная вставка |
| Объяснить и исправить BSL | Потоковое AI-объяснение выделения или срабатывания ИТС (Quick Fix) с применяемым diff-исправлением |
| Inline Ghost Text (`BSLInlineCompletionProvider`) | Независимая модель `autocompleteModel`, debounce, отмена устаревших запросов, консервативная BSL-нормализация |
| Локальный аудит, СКД и Git Diff Review | `StandardsChecker` + `QueryBuilder` (`syntaxChecked: false`) + `inspectSkdSchema` + мост к BSL LS + локальный и AI анализ `git diff` с командными правилами `.1c-copilot-rules.md` |
| Расширения CFE и БСП 3.1 | Перехваты `&Вместо`/`&Перед`/`&После`/`&ИзменениеИКонтроль`, 2/3-way анализ конфликтов обновления CFE и гибридный поиск по 40 методам БСП + `CommonModules` проекта |
| Потоковый Технологический журнал (ТЖ) | Потоковый разбор без загрузки ГБ в RAM (`TLOCK`/`TTIMEOUT`/`TDEADLOCK`/`DBMSSQL`/`DBPOSTGRS`), граф ожиданий `WaitConnections ↔ t:connectID`, Топ-N и генератор `logcfg.xml` |
| Vanessa BDD | Каркас сценария по требованию и шагам библиотеки или AI-черновик; неподтверждённые шаги помечаются `TODO` |
| Signed Query Runner | Операторские `dist/runner-cli.js` и `dist/verification-cli.js` в комплекте VSIX; подпись выбранного `SELECT` не заменяет тестирование в ИБ 1С |

### Таймауты, повторы и настройка моделей

- **Длинные AI-задачи** делают не более двух HTTP-попыток:
  - Стандартные модели (`deepseek-v4.1-flash-1017`, `gpt-6.1-sol`, `gpt-6-sol` и др.): **60 с** на попытку, **125 с** общий бюджет операции.
  - Модели с рассуждениями (`isReasoningCapableModel`: `o1`/`o3`/`o4`/`gpt-5`, `gemini-2.5-pro`/`gemini-3`, `deepseek-reasoner`/`r1`/`qwq`/`qwen3`/`-thinking`): **120 с** на попытку, **245 с** общий бюджет операции.
- Повтор при таймауте или обрыве (`normahub1c.retryUncertainRequests`, включено по умолчанию) выполняется не более одного раза и только до начала стриминга; **обе попытки могут тарифицироваться** провайдером. Ошибки ключа, баланса (HTTP 402), запрещённой модели и отмена не повторяются. Inline всегда делает ровно 1 попытку (`requestTimeoutMs`).

### Настройки расширения (`normahub1c.*`)

| Параметр | По умолчанию | Назначение |
| --- | --- | --- |
| `baseUrl` | `https://api.normahub.cc/v1` | URL OpenAI-совместимого шлюза (HTTPS и loopback HTTP для Ollama / LM Studio) |
| `customModel` / `customAutocompleteModel` / `customReasoningModel` | `""` | Раздельные кастомные модели для inline и генерации/ревью на сторонних шлюзах |
| `reasoningModel` / `autocompleteModel` | `gpt-6.1-sol` / `deepseek-v4.1-flash-1017` | Встроенные модели для задач и inline-автодополнения |
| `draftHistoryLimit` | `20` (`0..100`) | Максимум последних AI-черновиков, хранимых на проект (`0` отключает запись) |
| `dlpEnabled` / `dlpRedactPii` / `ignoredPaths` | `true` / `false` / `[]` | Клиентская DLP-маскировка секретов/ПДн и исключения `.normahubignore` / `.copilotignore` |
| `proxyUrl` / `caCertPath` / `allowInsecurePrivateHttp` / `airGappedOnly` / `allowedEndpoints` / `auditLogEnabled` | `""` / `""` / `false` / `false` / `[]` / `false` | Корпоративный прокси, PEM CA, частный HTTP LAN, режим Air-Gap и аудит-метаданные без кода |
| `enableInlineCompletion` / `debounceMs` / `requestTimeoutMs` | `true` / `250` / `25000` | Управление inline ghost-подсказками |
| `retryUncertainRequests` | `true` | Один повтор длинной задачи при неопределённом таймауте/обрыве до старта стрима |
| `maxCompletionLines` / `maxCompletionChars` / `contextBudgetChars` | `20` / `1000` / `200000` | Ограничения подсказок и бюджета контекста |
| `completionDebug` / `auditDisabledRules` | `false` / `[]` | Санитизированная диагностика inline в Output и отключение правил ИТС |

### Управляемый Python Sidecar и 13 MCP-инструментов

- **Автономный stdio MCP (`@normahub/1c-copilot-mcp`):** 13 read-only инструментов (`1c_scan_metadata`, `1c_audit_standards`, `1c_build_batch_query`, `1c_inspect_query`, `1c_refactor_query`, `1c_inspect_skd`, `1c_generate_extension`, `1c_analyze_cfe_upgrade`, `1c_bsp_search`, `1c_generate_bdd_feature`, `1c_analyze_tech_log`, `1c_generate_logcfg`, `1c_review_git_diff`) включены в VSIX (`bin/mcp-server-1c.js`) и доступны как отдельный npm-пакет (требуется Node.js 18+). Поддерживаются Path-Jail, `.normahubignore`, кириллические пути с пробелами/скобками и файлы с `CRLF`.
- **Управляемый Sidecar (`127.0.0.1:18833`):** запускается прямо из вкладки **Sidecar** или палитры команд (`normahub1c.startSidecar`, `normahub1c.stopSidecar`, `normahub1c.copySidecarToken`). Требуется только Python 3.10+ — отдельная установка Node.js не нужна, так как `ManagedSidecarLauncher` передаёт встроенный runtime IDE через `NORMAHUB_NODE=process.execPath` и `ELECTRON_RUN_AS_NODE=1`. Токен `SIDECAR_AUTH_TOKEN` автоматически сохраняется в `SecretStorage` (`SIDECAR_REQUIRE_AUTH=1`), логи OutputChannel очищаются DLP-скраббером, при смене провайдера Sidecar перезапускается автоматически и корректно завершается при выгрузке расширения (`deactivate()`). Ручной запуск для Конфигуратора / TurboConf: `python3 -m sidecar.main daemon`.
- [EPF](epf/README.md) и [TurboConf](turboconf/README.md) — экспериментальные исходники (готовый бинарный `.epf` в комплект не входит).

### Сборка, проверка и упаковка из исходников

```bash
npm ci
npm run lint
npm test
npm run build
npm run qa:release
```

Лицензия: **MIT**.
