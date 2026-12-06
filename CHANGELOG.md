# Changelog — 1C Copilot (NormaHub)

## 0.1.0 — 2026-12-06

Первый production-релиз чистой линейки `0.1.0 → 1.0` для VS Code и Cursor под Extension ID **`normahub.1c-copilot`** и MCP-пакетом **`@normahub/1c-copilot-mcp`** (`1c`, `1с`, `bsl`, `copilot`, `mcp`).

### Подключение AI и провайдеры (Auth & BYOM)

- **Авторизация 1-click строго через `normahub.cc` (`authCallback.ts`):** одноразовый `state` с TTL, подтверждение внешнего URI-возврата перед сохранением ключа.
- **Экран входа и сторонние провайдеры:** кнопка **«Другой провайдер: OpenAI, Gemini, DeepSeek, Ollama…»** на Auth Splash, защита от вставки несовместимого префикса ключа в Настройках и на экране входа (`nr_hub_*` vs `sk-*` / `AIza*` / `sk-or-v1-*`) с быстрым подключением подходящего пресета.
- **Пресеты и изоляция ключей по origin:** **NormaHub**, **OpenAI (ChatGPT)**, **Google Gemini** (`/v1beta/openai` + снятие префикса `models/`), **DeepSeek**, **OpenRouter**, **Ollama**, **LM Studio** и **Свой OpenAI API** с хранением ключей в `SecretStorage` раздельно по origin шлюза.
- **Reasoning-aware транспорт:** поддержка `max_completion_tokens` без `temperature` для `o1`/`o3`/`o4`/`gpt-5`, `reasoning_effort: 'none'` в inline для `deepseek-v4.1-flash-1017` и `ollama`, повышенные таймауты для reasoning-моделей (`120 с` попытка / `245 с` операция против `60 с / 125 с`), фильтрация потоковых блоков `<think>...</think>` (`thinkFilter.ts` и Sidecar) и 12-секундный таймаут `/models` с подсказкой по корпоративному прокси.

### Ежедневная продуктивность разработчика 1С (DX)

- **Локальная пост-проверка ИТС в Cockpit:** каждый сгенерированный черновик запроса или BSL-кода автоматически проверяется правилами `StandardsChecker` / `QueryBuilder` (с учётом `normahub1c.auditDisabledRules`), а замечания исправляются в 1 клик кнопкой **«Исправить замечания ИТС»**.
- **AI-редактирование выделения (`Ctrl+Alt+K` / `Cmd+Alt+K`, `normahub1c.editSelectionWithAi`):** замена выделенного фрагмента или окружающей процедуры/функции (`findEnclosingBslProcedure`) через контролируемый preview → diff → однократный apply.
- **Упоминания метаданных `@Тип.Имя`:** автодополнение из отсканированной конфигурации в поле ввода Cockpit с keyboard-навигацией и приоритетным включением упомянутых объектов в Targeted RAG.
- **История AI-черновиков:** сохранение последних генераций в `workspaceState` (`normahub1c.showDraftHistory`, настройка `normahub1c.draftHistoryLimit`, кнопка в заголовке композера и пункт в статус-меню).

### Управляемый Python Sidecar и кроссплатформенность

- **Встроенный запуск Sidecar без отдельной установки Node.js (`sidecarLauncher.ts`):** `ManagedSidecarLauncher` (команды `startSidecar`, `stopSidecar`, `copySidecarToken` и кнопки во вкладке Sidecar) ищет Python 3.10+, передаёт `NORMAHUB_NODE=process.execPath` и `ELECTRON_RUN_AS_NODE=1`, хранит токен в `SecretStorage` (`normahub1c.sidecarToken`), маскирует секреты в OutputChannel через DLP, перезапускает Sidecar при смене провайдера и останавливает процесс при выгрузке расширения (`deactivate()`).
- **Устойчивость к путям и CRLF:** проверена работа `.normahubignore`, MCP Path-Jail, `MetadataScanner`, `StandardsChecker` и `BSLTokenizer` на каталогах с кириллицей, пробелами, скобками и переводами строк `CRLF` / `LF`.

### Локальное ядро 1С, Безопасность и MCP

- **13 read-only MCP-инструментов (`@normahub/1c-copilot-mcp`):** `1c_scan_metadata`, `1c_audit_standards`, `1c_build_batch_query`, `1c_inspect_query`, `1c_refactor_query`, `1c_inspect_skd`, `1c_generate_extension`, `1c_analyze_cfe_upgrade`, `1c_bsp_search`, `1c_generate_bdd_feature`, `1c_analyze_tech_log`, `1c_generate_logcfg`, `1c_review_git_diff` со строгим Path-Jail и `<60K` пагинацией.
- **Enterprise-контур:** обратимый клиентский DLP-скраббер (`dlpScrubber.ts` + `sidecar/core.py`), `.normahubignore` / `.copilotignore`, корпоративный прокси (`CONNECT`), пользовательский PEM CA (`caCertPath`), `airGappedOnly` / `allowedEndpoints`, защита от DNS-rebinding/IMDS SSRF, внешние `dist/webview.css` со строгим `nonce`-CSP и 14 языков интерфейса (Tier 1).

> История предшествующих тестовых кандидатов `1.0.x` под старым ID `normahub.1c-bsl-ai-copilot` перенесена в [docs/history/CHANGELOG-1c-bsl-ai-copilot-legacy.md](docs/history/CHANGELOG-1c-bsl-ai-copilot-legacy.md).
