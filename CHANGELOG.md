# Changelog — 1C Copilot (NormaHub)

## 0.1.0 — 2026-12-06

Стартовый флагманский релиз чистой линейки `0.x → 1.0` под новым Extension ID **`normahub.1c-copilot`** (и MCP `@normahub/1c-copilot-mcp`) с SEO-метаданными для VS Code Marketplace / Open VSX (`1c`, `1с`, `bsl`, `copilot`, `mcp`) и полным набором возможностей платформы:

- **Live-хотфиксы безопасности, автодополнения и телеметрии:**
  - **DLP (`dlpScrubber.ts` + `sidecar/core.py`):** закрыты пропуск 1С-идентификаторов ПДн вида `ИННОрганизации = "..."` / `КонтрагентИНН` (с защитой от ложных срабатываний на `inner = "..."`) и обрыв экранированных ODBC-паролей вида `Pwd=""...""..."` на вложенной `""`.
  - **Inline автокомплит (`boundedCompletionControls` + `inlineMode: true`):** для `deepseek-v4.1-flash-1017` в inline-режиме передаётся `reasoning_effort: 'none'`, что устраняет трату `reasoning_tokens` и ускоряет ghost text в IDE (при сохранении `low` для обычных запросов).
  - **SSE-наблюдатель (`tests/live_normahub/suite.cjs`):** добавлена поддержка разбора потокового `text/event-stream` рядом с обычным JSON.

- **Экран авторизации и 3D ASCII-логотип NormaHub:** терминальная ASCII-матрица на фоне и интерактивный 3D-символ с бесшовным свечением в `theme-espresso` и `theme-warm-sand`, `prefers-reduced-motion`, OAuth-возвратом и ручным вводом ключа без модальных всплывающих окон.
- **Полный редизайн панели и плоские настройки:** стартовые подсказки на пустом экране ИИ, нижний докинг композера (`Сформировать пакет запроса 1С`) со встроенной кнопкой `Стоп` без смещения макета и янтарной меткой устаревшего черновика, каталог 9 инструментов с SVG-иконками и тремя сбалансированными группами, плоские hairline-формы всех sub-tools (`queries-batch`, `bsp`, `audit` c `.badge-info`, `metadata`, `sidecar`), чистые секции **Шлюз ИИ** и **Модели ИИ** в `#tab-settings`, строгий `nonce`-CSP без inline-скриптов/стилей и сжатый HTML-бандл (`< 280 KB`).
- **BYOM (`normahub1c.baseUrl` + `normahub1c.customModel`) и Sidecar 1.1.0:** снят жёсткий lock-in на единый endpoint — поддерживаются сторонние HTTPS OpenAI-compatible шлюзы, произвольный ID модели при нестандартном `baseUrl` и локальный loopback (`127.0.0.1`, `localhost`, `[::1]` для Ollama / LM Studio, без обязательного ключа на localhost) с подсказками в Настройках и подтверждением удаления ключа в два клика; Sidecar синхронизирован до `1.1.0`.
- **Интеграция IDE, Marketplace и оптимизация бандла:** ленивые внешние словари `locales/*.json` и `--charset=utf8` сократили размер `dist/extension.js` на 73%, меню редактора объединено в подменю **Инструменты 1С**, статус-меню открывается мгновенно по кэшу, добавлены `galleryBanner` и 3-шаговый Welcome Walkthrough; все таргеты управления `>= 28px`, ARIA `tablist`/`tab` и `<button class="chip" aria-pressed>`.
- **MCP Annotations 9/9, Path-Jail и `<60K` пагинация:** все 9 MCP-инструментов помечены read-only аннотациями (`readOnlyHint`, `idempotentHint`), `1c_scan_metadata` защищён от UNC/symlink-побегов (`MCP_ALLOWED_WORKSPACE_ROOT`) и возвращает пагинированный ответ строго `<= 55 000` символов, а поиск БСП (`1c_bsp_search` и панель) поддерживает CamelCase-нормализацию и токенизацию по словам.
- **Устойчивость и качество сетевого стека:** корректное декодирование UTF-8 на границе сетевых chunks, таймаут длинных задач GPT увеличен до `60 с` (`125 с` на операцию), безопасный retry (`Retry-After`, `retryUncertainRequests`, без автоматического повтора inline и ошибок ключа/бюджета), Sidecar согласован с 1017, AI-BDD сохраняет неподтверждённые шаги как `TODO`, исправлен coverage collector для кириллических путей и заполнены `LocalizedLanguages` в VSIX (`preview: false`).
- **Производительность редактора, реальные Quick Fix и кэш метаданных:** диагностика BSL переведена на debounce `350 мс` и LRU-кэш по `(uri, version, auditDisabledRules)` без повторного парсинга при переключении языка и запросе лампочки; добавлены детерминированные Quick Fix (`БлокировкаДанных` для `ITS-LOCK-001`, `ПоказатьПредупреждение`/`ShowMessageBox` для `ITS-UI-003`, `ОбщегоНазначения.ЗначениеРеквизитаОбъекта` для `ITS-BSP-001`, подавление `// normahub-disable-next-line`) и запуск AI-объяснения/исправления в 1 клик (`normahub1c.explainAuditIssue`); `MetadataScanner` получил single-pass ревизию, привязку к `projectContextEpoch`, объединение конкурентных сканов и `WeakMap`-кэш промпта.
- **SSE-стриминг и итеративная доработка черновиков:** добавлен потоковый парсер `src/shared/api/sseParser.ts` (`stream: true`, UTF-8 across chunk boundaries, автофоллбэк на обычный JSON и защита от платного повтора после начала стрима), потоковый вывод кода и объяснений в панели через `taskStream` с троттлингом 60 мс, итеративная доработка BSL-черновиков (`v1 → v2…`) с сохранением привязки к исходному файлу и восстановлением предыдущего черновика при отмене/ошибке; устранены 6 аудит-нюансов в Quick Fix, LRU-кэше диагностик, `MetadataScanner.clearCache` и блокировке `_queryPending`.
- **v2.0 Phase 0 (M0) — критические исправления по аудиту:** добавлена проверка одноразового `state` и модальное подтверждение при внешнем URI-возврате авторизации (`Login CSRF`), в `ITS-LOCK-001` добавлены обязательные `ИсточникДанных` и `ИспользоватьИзИсточникаДанных`, `ITS-BSP-001` не применяется внутри `&НаКлиенте`, `captureTaskContext()` выделяет текущую процедуру вокруг курсора на больших модулях вместо первых 16 КБ с 1-й строки, починен разбор `.mdo` (1С:EDT) и русских ролей/типов в `epf/NormaHubCopilot_Module.bsl`, убран холостой сброс кэша при пагинации `1c_scan_metadata` и паразитная пересылка `objects` в Webview, добавлены `TTIMEOUT`, удаление BOM и многострочный `Context` в `TechLogAnalyzer`, поддержка комментариев перед `ВЫБРАТЬ` в `querySources`, арифметики `*` в `refactorQuery`, квалифицированных имён модулей и актуальных сигнатур БСП 3.1.
- **v2.0 Phase 1 (Enterprise Security, Context Engine v2 + RAG и универсальный BSL-агент):** добавлены клиентский DLP-скраббер паролей/токенов/ключей/ПДн с обратимыми плейсхолдерами и `.normahubignore`/`.copilotignore` во всех точках входа, корпоративный прокси (`CONNECT`/`HTTP(S)_PROXY`/`http.proxy`), кастомный PEM CA (`caCertPath`/`NODE_EXTRA_CA_CERTS`), раздельные `customAutocompleteModel` и `customReasoningModel`, политика `airGappedOnly`/`allowedEndpoints`/`allowInsecurePrivateHttp` и аудит-метаданные без кода; асинхронный `MetadataScanner` расширен до 26 видов метаданных + `CFE` + экспортных методов `ОбщиеМодули` + индексов полей, добавлен гранулярный watcher и Targeted RAG (`selectRelevantObjects`/`formatRelevantForPrompt` с 1-hop графом типов) и кэшированный `BSLTokenizer`/`BSLScopeAnalyzer` v2 (`Асинх`/`Ждать`, английский BSL, стековые директивы, многострочный `Экспорт`); добавлены универсальный режим `Код BSL` (`kind: 'code'`) в Cockpit, применяемые native-diff исправления в `Объяснить и предложить исправление`, мост диагностик `BSL Language Server` в `BSLCodeActionProvider`, локальный/AI анализ `Git diff` + `.1c-copilot-rules.md`, 10-й MCP tool `1c_review_git_diff` и лексическое сжатие inline JS в Webview (`< 280 KB`).
- **v2.0 Phase 2 (Enterprise Ops — CFE `&ИзменениеИКонтроль`, СКД/Запросы v2, гибридный БСП и потоковый ТЖ):** оптимизирован бюджет Webview HTML до `~265 KB` за счёт DOM-ключевой дедупликации i18n и сжатого словаря БСП; добавлена генерация `&ИзменениеИКонтроль` (`#Вставка`/`#Удаление`) по реальному методу поставщика и 2/3-way анализатор конфликтов обновления расширений CFE; расширен `QueryBuilder.inspectQuery` (любые ВТ-таблицы `ПОМЕСТИТЬ`, разыменование через 2+ точки `ITS-QUERY-006`, `ИЛИ` в `ПО` `ITS-QUERY-007`, `ПОДОБНО "%..."` `ITS-QUERY-008`, `РегистрБухгалтерии`/`РегистрРасчета`) и добавлен анализатор XML-схем СКД (`inspectSkdSchema`); добавлен гибридный индекс `CommonModules` + БСП 3.1 (`BSPHelper.searchMethods`, вкладка `#tab-bsp` фильтр «Проект»); реализован High-Load ТЖ Workbench (`analyzeLogPath` по потоку без загрузки ГБ в RAM, граф ожиданий `WaitConnections ↔ t:connectID`, Топ-N контекстов/SQL, таблицы `_AccumRg*` и `planSQLText`, генератор `logcfg.xml`); расширен MCP-сервер до **13** read-only инструментов (`1c_inspect_skd`, `1c_analyze_cfe_upgrade`, `1c_generate_logcfg`) и добавлен `SIDECAR_REQUIRE_AUTH=1`.
- **v2.0 Phase 2.1 (Hardening Sprint):** закрыты все 12 критических (`P0`) и 14 существенных (`P1`) дефектов аудита Phase 0–2: выставлены `"scope": "application"` / `"machine"` (+ `"policy"`) и `"onUri"` в `package.json`, запрещена передача `nr_hub_*` на сторонние не-NormaHub и LAN HTTP хосты, добавлены DNS-rebinding/IMDS SSRF-защита (`createSafeDnsLookup`, блокировка `[fd00:ec2::254]` / trailing-dot / `100.100.100.200`), безусловный `MCP_ALLOWED_WORKSPACE_ROOT` в `assertAllowedMcpPath`, quote-preserving DLP для BSL (`""...""""`, `HTTPСоединение`, `postgres://`, `Basic`, кавычечных `ИНН`), фильтр `.normahubignore` и `-c core.quotePath=false` для AI Git Diff / Explain, предзахват и enclosing-procedure target при вставке BSL, фикс EPF-адаптера и XML-гонки `MetadataScanner`, официальное событие `DBPOSTGRS` и приоритезация `TDEADLOCK`/`EXCP` в ТЖ, `<autoFillAvailableFields>`/`CDATA` в СКД, `&Перед`/`&После` для функций и `CFE-UPG-004`, нормализация `|...` в `QueryBuilder`/`BSLScopeAnalyzer`, единый регрессионный набор `v2_phase2_1_hardening_test.js`, паритет маршрутов Sidecar 2.0.0 и дедупликация DOM i18n-литералов (`< 275 KiB` для всех 14 локалей).

## 1.0.15 — локальный кандидат, 2026-11-13

- Длинные AI-задачи и Sidecar делают не более одного дополнительного платного запроса после явного временного HTTP-отказа. Учитываются `Retry-After`, ограничение общего времени и состояние исходного редактора; таймауты, обрывы, лимит расходов, ошибки ключа и обрезанные ответы автоматически не повторяются. Inline-подсказки по-прежнему выполняют один запрос.
- Проверка списка моделей больше не называет недоступный шлюз неверным ключом. Статус «Ключ принят» не обещает проверенный баланс или успешный inference.
- Контролируемые тесты подтверждают переходы retry, отмену, отказ от лишнего запроса и Sidecar. Один live source-сценарий новой версии выполнился в собственной 1С; проверка live inference внутри установленного VSIX и production SLO остаются отдельными этапами.

## 1.0.14 — локальный кандидат, 2026-11-13

- Исправлено дублирование короткого закрывающего суффикса в inline-подсказке: наблюдавшийся ответ `Дата);` больше не превращает существующий `);` в `););` при принятии. Добавлена регрессия для нормализатора и физического Tab в установленном пакете.
- Полный live-прогон 1.0.13 обнаружил таймауты и HTTP 500/502 шлюза, а также семантически сомнительную подсказку в `i03`; подробности и незапущенные случаи приведены в отдельном отчёте. Исправление суффикса не решает эти ограничения.

## 1.0.13 — локальный кандидат открытой беты, 2026-11-13

- Для запросов, объяснений и BDD на `deepseek-v4.1-flash-1017` передаётся `max_tokens=6000` и сетевой timeout 60 с. Это не строгие пределы фактических токенов или времени: шлюз сообщил 10 244 completion tokens для одного запроса, другой успешный сценарий занял 68,6 с. В контрольном live-прогоне прежние 25 с обрывали полезный ответ через 44,3 с; для других моделей настройки не менялись.
- Инструкции генерации не поощряют лишние соединения. Объяснение различает ноль, NULL и отсутствие строки при левом соединении и проверяет, не меняет ли предлагаемое исправление результат.
- Тестовый live harness поддерживает ограниченный диагностический режим, фиксирует выбранные case ID и создаёт приватные файлы с правами 0600. Это не меняет пользовательский runtime.
- Результаты отдельных live-сценариев и ограничения релиза описаны отдельно; запись о кандидате не означает публикацию в реестрах.

## 1.0.12 — кандидат открытой беты, 2026-11-10

- Уточнены поддерживаемые редакторы, передача контекста в NormaHub, статус AI-черновиков и порядок обезличенной обратной связи в README, который входит в VSIX.
- Поставка релиза разделена на CI draft с точным VSIX/SHA256SUMS и ручное продвижение того же пакета в Open VSX и Marketplace; исходный код расширения в этом изменении не менялся.
- До публикации обязательны проверка финального установленного пакета и новый живой NormaHub canary. Этот раздел не означает, что версия уже опубликована.

## 1.0.11 — локальный кандидат, 2026-11-02

- After a native inline acceptance, suppress repeated automatic inference until the document changes again. An explicit manual request remains available. This reduces an observed extra paid request after Tab under the default 250 ms debounce.
- Correct the README's outdated VSIX filename and live latency claim. Packaged native Tab checks and release qualification are recorded separately from real gateway latency.

## 1.0.10 — локальный кандидат, 2026-11-02

- Signed selected-query runner protocol v2 binds explicitly typed string, decimal, boolean, date and NULL parameters; v1 receipts stay verifiable.
- Native validation wizard requests each extra parameter and shows the bound values before preparing an operator job. Training 1C engine controls and VS Code/Cursor native workflows passed on an isolated display.
- Source inline provider replay accepted four saved live 1017 suggestions by physical Tab in both IDEs; a semantically changed fifth suggestion was rejected by Escape. These are offline replay results, not new live gateway calls.
- Truncation diagnostics report sanitized token counts and distinguish response budget spent predominantly on reasoning. Mass production and full BSL execution remain unverified.

## 1.0.9 — кандидат, 2026-10-30

- Native diff captured unsaved source → proposed insertion/replacement; source guards and once-only apply/Undo preserved.
- Native proposed-contract wizard: query literal selection, independent requirement/preconditions, typed expected rows or UTF-8 CSV, explicit empty-result confirmation.
- Operator-pinned signed selected-query import and dynamic reports from the preceding source stage are included in this candidate; no full-BSL/approval claim.
- Packager refuses overwriting an existing VSIX. Publication and live NormaHub qualification are separate.


## [1.0.8] — Practical defect fixes

- Invalidate previews when the final source tab closes, even if VS Code retains the TextDocument; retain split-editor support and recheck after async editor operations.
- Narrow query-in-loop and injection checks, remove unsupported BSP property inference, inspect embedded query literals, and support rule settings and inline suppression.
- Query inspection reports unvalidated syntax explicitly and rejects obvious malformed input; NULL hints require arithmetic on a nullable joined field.
- Deficit templates support current rows, header attributes, renamed fields/resources and schema checks using real project metadata.
- Format supplied Vanessa steps and tables with explicit step count and unverified-execution status.
- Preserve interceptor default parameters and quoted commas; reject invalid event kinds and parameter injection.

## [1.0.7] — Russian and English interface

- Add a persistent RU / EN selector in the panel header; switch without reloading or losing drafts and code previews.
- Translate navigation, tools, settings, onboarding, status messages and BSP descriptions; keep BSL identifiers, code and user content intact.
- Localize VS Code command titles and configuration descriptions using package NLS resources.
- Add host and Webview language regressions, including storage failure recovery and exact clipboard preservation.

## [1.0.6] — DeepSeek Flash 1017

- Replace DeepSeek with the gateway ID `deepseek-v4.1-flash-1017` in defaults, selectors and runtime requests.
- Existing settings using `deepseek-v4.1-flash` resolve to 1017 without rewriting user/workspace settings. Explicit GPT model choices remain independent.
- Update model regressions and keep the 1.0.5 product audit as historical evidence; its outstanding findings remain open.

## [1.0.5] — independent lifecycle and context recheck

- Reject completion responses after edits/close; cancel superseded requests before asynchronous key reads and dispose active requests on deactivation.
- Block preview application to reopened documents even when URI and version match.
- Invalidate metadata on JSON and saved XML/EDT changes. Cache neighbor signatures by document identity and limits; ignore declarations inside comments/strings and retain real common-module names.
- Respect workspace model overrides and synchronize effective settings back to the panel.
- Refuse query extraction with lock/permission modifiers; avoid temporary-table and result-field collisions. Scope event signature inference to the selected module.
- Validate MCP envelopes and boolean argument types. A malformed HTTP 200 model list no longer means a connected gateway; interrupted health responses settle with an error.
- Add independent negative scenarios, packaged protocol regressions and effective-model Webview checks. Live IDE/API/1C gates remain open.

## [1.0.4] — preview workflows and practical tools

- Commands and panel share one workflow; previews capture source URI/version/position and apply once. Changed source blocks application; generated output opens separately without an editor.
- Batch templates preserve BSL string newlines and use explicit dimensions/resource. Virtual-JOIN extraction preserves projected fields and NULL semantics, refuses unsupported queries, and explains package result indexing.
- Independent generation/completion models; AI cancellation, plain-code extraction, empty/truncated response checks. Untitled 1c/oscript registered.
- No runtime demo metadata or browser mock transport. Validated metadata.json import and explicit refresh; configuration context follows the active workspace.
- BDD retains complete requirements; optional AI draft. Diagnostics describe their limited scope; log parsing distinguishes unsupported input and ignores fast SQL.
- MCP and Sidecar use one bundled local core. REST input validation, precise health/auth handling, fixed HTTP adapters and bundled documentation paths.
- New workflow/semantic regressions; existing inline suites retained. Live IDE/API/1C/Vanessa/TurboConf checks remain release gates.


## [1.0.3] — release QA and NormaHub-only transport
- Cloud AI transport is fixed to `https://api.normahub.cc/v1`.
- Removed `OPENAI_API_KEY` fallback and user-configurable cloud endpoint.
- Added BSL diagnostics and recommendation code actions in VS Code.
- Hardened Sidecar remote binding, request size limits and LLM endpoint policy.
- Added release artifact and MCP protocol QA checks.

## [Unreleased] — inline autocomplete production hardening (Промпты 1–6)

### Debounce / cancellation (Промпт 2)
- Заменён глобальный timestamp-throttle настоящим trailing debounce (`debounceMs`, default 250): burst схлопывается в один запрос.
- `CompletionRequestIdentity` (URI + версия + позиция + монотонный id); предыдущий слот отменяется всегда.
- `NormaHubClient.complete()` принимает `AbortSignal` (+ `timeoutMs`): отмена и таймаут уничтожают HTTPS-запрос (`req.destroy()`), отмена — silent `null`.
- Stale-ответы отбрасываются даже при позднем ответе сервера; смена версии/позиции/документа инвалидирует запрос.

### Context / cache / fallback (Промпт 3)
- Новый `src/inlineCompletionContext.ts`: снапшот контекста, trust-модель `real/fallback/unavailable`.
- Synthetic fallback по умолчанию исключён из autocomplete-промпта.
- Кэш метаданных с mtime-инвалидацией по `Configuration.xml`; ручной `scanMetadata` чистит оба слоя.
- Кэш BSP-инъекции; сигнатуры соседних вкладок по `(uri, version)` без хранения кода; активный документ исключён.
- Бюджеты секций + жёсткий `contextBudgetChars` (default 12000), юникод-безопасная обрезка, приоритет — метод и хвост курсора.
- Исправление по ходу: `Знач` добавлен в KEYWORDS токенизатора (парсился как имя параметра, ломал scope-описание).

### Normalization (Промпт 4)
- Новый pure-модуль `src/inlineCompletionNormalizer.ts`: fences, пояснения, echo-дедуп, JSON/markdown-гейты, лимиты (`maxCompletionLines` 20 / `maxCompletionChars` 1000), BSL-скан строк/комментариев, баланс скобок и блоков относительно префикса.
- Провайдер возвращает только нормализованный текст; сомнительное → silent `null`.

### Latency / diagnostics (Промпт 5)
- `CompletionMetrics` по фазам (debounce/context/network/total), классы ошибок, ring-буфер, санитизированный debug (`completionDebug`, default off).
- Backpressure: один глобальный слот (`MAX_ACTIVE_COMPLETION_REQUESTS = 1`).
- Разделение моделей зафиксировано тестом: ghost — только `autocompleteModel` (flash), reasoning — только глубокие flows.
- Benchmark-harness на fake-транспорте (seeded): cold ctx 12 мс → warm 0 мс; burst 10→1; 100 sequential без дропов.

### Test matrix (Промпт 6)
- Живая регистрация через `activate()`; guards; границы окон 50/15; полный lifecycle (402/parse/cancel-mid-debounce/post-response); UX-шейп под нативный Tab; seeded негативные races.
- V8 function coverage: 100% четырёх inline-модулей (`inlineCompletionProvider`, `normahubClient`, `inlineCompletionNormalizer`, `inlineCompletionContext`).

### Честность документации
- Сняты недоказанные клеймы `<250 мс` из README (заменены измеряемым описанием + разделом диагностики).
- Live p95 с реальным ключом и IDE smoke-тесты не выполнены — см. `tests/INLINE_AUTOCOMPLETE_PRODUCTION_REPORT.md`.
