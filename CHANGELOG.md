# Changelog — 1C Copilot (NormaHub)

## 2.0.1 — 2026-12-07

Maintenance & hardening release aligned with the `github.com/Normahub` organization transfer (`normahub.1c-copilot`, `@normahub/1c-copilot-mcp@2.0.1`, `io.github.normahub/1c-copilot`):

- **6 New Deterministic ITS & Query Rules:** Added `ITS-QUERY-009` (`ВЫБРАТЬ ПЕРВЫЕ` / `SELECT TOP` without `УПОРЯДОЧИТЬ ПО` / `ORDER BY`, closing [#2](https://github.com/Normahub/1c-bsl-ai-copilot/issues/2)), `ITS-PERF-003` (`.Записать()` inside loops), `ITS-TXN-001` (unprotected `НачатьТранзакцию()` without `Исключение ... ОтменитьТранзакцию()`), `ITS-SEC-002` (global `Выполнить()`/`Вычислить()` and unreset `УстановитьПривилегированныйРежим(Истина)`), `ITS-ERR-001` (empty `Исключение` blocks), and `ITS-CS-001` (`&НаСервере` calls inside `&НаКлиенте` loops).
- **UI Controls Parity (14 Tier-1 Locales):** Exposed `МодульМенеджера` in the CFE module dropdown, separate `Файл лога ТЖ` / `Папка логов ТЖ` buttons, and 3-way old-vendor comparison buttons for single-module and project-wide `.cfe` upgrade checks.
- **Windows Configurator Out-of-the-Box:** Bundled compiled `epf/NormaHubCopilot.epf` (verified via 1C `8.3.27.1508`), added PyInstaller frozen runtime support + automated `windows-latest` build for standalone `normahub-sidecar-win-x64.exe` (with bundled Node core and zero cmd popups), and expanded `turboconf/normahub_copilot.os` to 8 hotkeys (`Ctrl+Alt+[Space, I, Q, B, E, X, Y, P]`).
- **Organization & Registry Cleanup:** Updated repository metadata and MCP Registry namespace from `io.github.normahubcc/1c-copilot` to `io.github.normahub/1c-copilot`, and removed the broken `telemetry-snapshot.yml` workflow.

## 2.0.0 — 2026-12-06

Major **Production v2.0.0** release of `normahub.1c-copilot` (VS Code / Open VSX) and standalone `@normahub/1c-copilot-mcp` (`io.github.normahubcc/1c-copilot` Official GitHub MCP Registry).

### Added & Upgraded in 2.0.0

- **18 Read-Only Local Stdio MCP Tools (`bin/mcp-server-1c.js`):** Expanded from early prototypes to the full 18-tool offline suite — adding `1c_generate_yaxunit`, `1c_inspect_managed_form`, `1c_generate_skd`, `1c_inspect_skd`, `1c_generate_module_passport`, `1c_audit_cfe_project_upgrade`, `1c_analyze_cfe_upgrade`, `1c_review_git_diff` (`SARIF`, `CodeClimate`, `JUnit XML`), and `1c_generate_logcfg`. Audited by `mcpsheriff` with **100/100 (A+)** score.
- **Reproducible Benchmark (`benchmarks/normahub-1c-bench-2026`):** Verified **10 / 10 (100%)** deterministic pass rate in `331.14 ms` total (`32.98 ms` mean per spawned MCP process, zero cloud calls).
- **AutoModelRouter (`auto` mode + `?` tooltip):** Selects the lowest-latency healthy Norma model from `/v1/models` catalog + session EWMA, re-resolving to fallback models across retries without pinning timed-out endpoints.
- **Step-by-Step 5-Step Master Guide & Zero-Key Mode:** Interactive 60-second onboarding running live offline ITS audit, temporary-table query refactor, metadata scan, DLP sandbox, and Configurator/YAxUnit demos without registration.
- **Query Self-Heal & Extended 1C Domain Accuracy:** Fixed accounting-register virtual table suffixes (`РегистрБухгалтерии`), `СрезПоследних` resource validation, optional `КАК` aliases, `Знач`/default stripping in YAxUnit, EDT `http://g5.1c.ru/v8/dt/form` managed forms, SKD XML comment sanitization & `<dcs:dataSetLink>`, escaped Mermaid labels, and `&НаКлиентеНаСервере` CFE directives.
- **14 Native Tier-1 Locales Restored:** Replaced remaining Latin transliterations in Armenian (`hy`) and Georgian (`ka`) with full native Unicode scripts and restored native UTF-8 diacritics across `vi`, `az`, `de`, `pl`, `ro`.
- **Hardened DLP, Sidecar Auth, EPF & Path-Jail:** Expanded client/Sidecar DLP parity (`Pwd=`, `HTTPConnection` / `HTTPСоединение` EN/RU, `mongodb+srv://`/`clickhouse://`/`socks5://`, Luhn PAN, placeholder collision avoidance, `<think>` stripping prior to DLP restore), strict fail-closed Path-Jail, ephemeral loopback Sidecar auth tokens with DNS-rebinding SSRF checks, and admin-gated in-memory metadata export in `NormaHubCopilot_Module.bsl`.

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
