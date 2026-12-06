# 1C Copilot (BSL, AI & MCP) — NormaHub

**0.1.0 — первый релиз чистой линейки `0.x → 1.0` для VS Code и Cursor (`normahub.1c-copilot`).** Расширение помогает писать и проверять BSL: локальные инструменты (аудит ИТС, Git Diff Review по `.1c-copilot-rules.md`, анализ СКД и CFE-обновлений, потоковый ТЖ и `logcfg.xml`, шаблоны, гибридный поиск по БСП/проекту и 13 stdio MCP tools) работают без API-ключа, облачный или локальный BYOM AI готовит черновики запросов, произвольного BSL-кода, объяснений с diff-исправлениями, код-ревью и сценариев Vanessa. Разработчик просматривает результат и проверяет его в своей тестовой 1С.

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot) · [Open VSX](https://open-vsx.org/extension/normahub/1c-copilot) · [GitHub Releases](https://github.com/normahubcc/1c-bsl-ai-copilot/releases) · [Поддержка](https://github.com/normahubcc/1c-bsl-ai-copilot/issues)

Установите актуальный пакет из VS Code Marketplace, Open VSX или проверенный `.vsix` из GitHub Releases.

## Первый результат без API-ключа

1. Установите расширение и откройте локальный `.bsl`, `.1c` или `.os` в доверенной рабочей области.
2. Вставьте собственный небольшой фрагмент, например:

   ```bsl
   Для Каждого Стр Из Товары Цикл
       Результат = Запрос.Выполнить();
   КонецЦикла;
   ```

3. Выделите код, откройте **Инструменты 1С → Проверить и объяснить BSL** и запустите локальную проверку. Замечание о запросе в цикле — эвристика: необходимость переноса зависит от поведения кода.
4. Для запросов по реальной схеме добавьте XML/EDT-выгрузку или собственный `metadata.json` и выполните **Сканировать метаданные**. Без схемы расширение показывает её отсутствие.

Переключатель языка в заголовке открывает меню с поиском по **14 языкам Tier 1** (RU, KK, BE, UK, UZ, KY, AZ, HY, KA, RO, EN, DE, PL, VI) и сохраняет выбор. Код, имена метаданных и пользовательский текст сохраняются. Названия команд VS Code следуют локали IDE.

## Подключение AI (NormaHub, OpenAI, Gemini, BYOM)

Авторизация в один клик (**Войти через NormaHub**) доступна **только через [NormaHub](https://normahub.cc)**; при возврате из браузера ключ автоматически привязывается к `https://api.normahub.cc/v1`. Для сторонних OpenAI-совместимых провайдеров (**OpenAI / ChatGPT**, **Google Gemini** через `/v1beta/openai`, **DeepSeek**, **OpenRouter**, локальных **Ollama** / **LM Studio** или корпоративного шлюза) браузерная OAuth-авторизация не используется — выберите пресет в **Настройках** (или задайте `normahub1c.baseUrl`) и введите API-ключ соответствующего провайдера.

Ключи хранятся изолированно по origin шлюза в VS Code `SecretStorage` (`normahub1c.apiKey` для NormaHub и `normahub1c.providerKey.<origin>` для сторонних эндпоинтов), поэтому ключ `nr_hub_*` никогда не передаётся во внешние провайдеры. Альтернативный источник для NormaHub и loopback-шлюзов — `NORMAHUB_API_KEY` в окружении IDE. Не помещайте ключи в настройки проекта и Git. Статус «Ключ принят» подтверждает запрос списка моделей `/models`, а не баланс или доступность конкретного inference. Для моделей OpenAI `o1` / `o3` / `o4` / `gpt-5` автоматически передаётся `max_completion_tokens` (без `temperature`), а для Gemini автоматически нормализуется префикс `models/`.

AI получает задачу, фрагмент BSL, релевантные метаданные (Targeted RAG) и сигнатуры соседних открытых модулей с учётом `.normahubignore` / `.copilotignore` и клиентского DLP-скраббера (`normahub1c.dlpEnabled`, маскирует пароли, `nr_hub_*`, `sk-*`, `AIza*`, токены и опционально ПДн `dlpRedactPii`). По умолчанию используется шлюз `https://api.normahub.cc/v1`; через настройки `normahub1c.baseUrl`, `customAutocompleteModel`, `customReasoningModel` (`customModel`), `proxyUrl` / `HTTP(S)_PROXY`, `caCertPath`, `allowInsecurePrivateHttp`, `airGappedOnly`, `allowedEndpoints` и `auditLogEnabled` поддерживаются корпоративные прокси с TLS-инспекцией, внутренние шлюзы OpenAI-compatible и локальный loopback HTTP (`127.0.0.1`, `localhost`, `[::1]` для Ollama и LM Studio, с блокировкой `file://` и `169.254.169.254`). При работе через NormaHub применяются [политика данных](https://normahub.cc/privacy) и [условия сервиса](https://normahub.cc/terms). Политика предусматривает хранение зашифрованного содержимого запросов для обработки и разбора спорных ситуаций; режим нулевого хранения не заявляется. Передавайте только материалы, на которые у вас есть право и разрешение владельца проекта.

Локальное расширение распространяется по MIT. Облачные запросы оплачиваются по фактическим токенам; актуальная модель и цена доступны в кабинете NormaHub. Локальные проверки, шаблоны и MCP не требуют платного inference.

## Что доступно

| Сценарий | Результат и его проверка |
| --- | --- |
| Запрос по описанию | Потоковая SSE-генерация AI-черновика BSL → итеративная доработка по предыдущему черновику (`v1 → v2…`) → preview → diff → применить один раз к захваченному исходнику. Изменение или переоткрытие исходника блокирует применение и сбросит цепочку |
| Объяснение BSL | Потоковое AI-объяснение выделения, явно вставленного фрагмента или замечания ИТС (по Quick Fix в редакторе); бизнес-смысл проверяет разработчик |
| BSL inline | Ghost text, отмена устаревшего запроса, ограничения контекста и консервативная нормализация. После принятия нет нового автоматического запроса до следующего ввода |
| Аудит и инспекция запроса | Локальные лексические замечания; `syntaxChecked: false`. Дополняют BSL Language Server и проверку 1С |
| Контроль дефицита | Локальный шаблон по явно выбранным измерениям и ресурсу; поддерживаются сопоставления полей и поля шапки. Проведение, блокировки и собственные движения добавляет разработчик |
| Преобразование запроса | Поддерживаемый SELECT с одним виртуальным JOIN → пакет. Сложные формы отклоняются с причиной; требуется проверить семантику и индекс результата |
| БСП и перехваты | Поиск по встроенному каталогу и шаблоны BSL-методов. Готовый `.cfe` не создаётся |
| Vanessa | Каркас из требования и реальных шагов библиотеки либо отдельный AI-черновик. Неизвестные AI-шаги превращаются в TODO-комментарии. Выполнение `.feature` не подтверждено |
| Технологический журнал | Локальный разбор поддерживаемых TLOCK/TTIMEOUT/TDEADLOCK/DBMSSQL; другие форматы обозначаются явно |
| Проверка выбранного SELECT | Мастер независимых ожидаемых строк/параметров → внешний операторский runner → подписанный результат. Подпись выбранного запроса не означает проверку всего BSL или бизнес-approval |

Внешний runner настраивается отдельно; операторские `dist/runner-cli.js` и `dist/verification-cli.js` включены в VSIX. Профиль собственной изолированной среды и ключ подписи в поставку не входят. [Workflow и ограничения](https://github.com/normahubcc/1c-bsl-ai-copilot/blob/main/docs/EXTENSION_WORKFLOWS.md).

## Retry и сообщения об отказах

Генерация запроса, объяснение и AI-BDD допускают **не более двух HTTP-попыток**. Временные 5xx и явный rate limit повторяются с задержкой и учётом `Retry-After`. Ключ, баланс, бюджет, запрет модели, некорректный или обрезанный ответ не вызывают повтор. Перед повтором заново проверяются отмена, доверие и исходный контекст.

`normahub1c.retryUncertainRequests` по умолчанию включён: после таймаута или обрыва возможна одна дополнительная попытка. В панели появляется сообщение; **обе попытки могут тарифицироваться**, поскольку клиент не может установить, выполнил ли провайдер первую. Выключите настройку, чтобы не повторять такие неопределённые запросы. Inline всегда делает одну попытку. Отмена после отправки также не гарантирует отмену списания upstream.

Срок одной попытки длинной задачи — 60 с, общий срок с повтором — 125 с. Inline использует `requestTimeoutMs`. Настройки не являются гарантией фактического upstream-расхода. В ошибке показываются безопасные HTTP/code, число попыток и Request ID, если шлюз его передал; ключ и сырой ответ провайдера не выводятся.

## Настройки

| Параметр `normahub1c.*` | По умолчанию | Назначение |
| --- | --- | --- |
| `baseUrl` | `https://api.normahub.cc/v1` | URL OpenAI-совместимого шлюза (HTTPS и loopback HTTP для Ollama/LM Studio) |
| `customModel` / `customAutocompleteModel` / `customReasoningModel` | `""` | Раздельные кастомные модели для inline и генерации/ревью на BYOM-шлюзах |
| `dlpEnabled` / `dlpRedactPii` / `ignoredPaths` | `true` / `false` / `[]` | Клиентская DLP-очистка паролей/токенов/ПДн и исключения `.normahubignore` / `.copilotignore` |
| `proxyUrl` / `caCertPath` / `allowInsecurePrivateHttp` / `airGappedOnly` / `allowedEndpoints` / `auditLogEnabled` | `""` / `""` / `false` / `false` / `[]` / `false` | Корпоративный прокси, собственный CA, частный HTTP LAN, режим Air-Gap и аудит-метаданные |
| `reasoningModel` | `gpt-6.1-sol` | Запросы, объяснения, AI-BDD |
| `autocompleteModel` | `deepseek-v4.1-flash-1017` | Независимая модель inline |
| `enableInlineCompletion` | `true` | Автодополнение; можно выключить для ручной работы |
| `retryUncertainRequests` | `true` | Один повтор длинной задачи после потерянного ответа |
| `debounceMs` | `250` | Задержка перед inline, мс |
| `requestTimeoutMs` | `25000` | Предельное ожидание одной inline-попытки, мс |
| `maxCompletionLines` / `maxCompletionChars` | `20` / `1000` | Слишком длинные подсказки отбрасываются |
| `contextBudgetChars` | `200000` | Верхняя граница inline-контекста; больший контекст может стоить дороже |
| `completionDebug` | `false` | Output: длительности, количества и классы ошибок без кода и ключа |
| `auditDisabledRules` | `[]` | Отключение неприменимых локальных правил |

Поддерживаемые модели: `deepseek-v4.1-flash-1017`, `gpt-6.1-sol`, `gpt-6-sol`. Старый alias `deepseek-v4.1-flash` разрешается в 1017. Наличие в селекторе не гарантирует доступ ключу.

## Метаданные и применение

`metadata.json` содержит `name`, необязательную `version` и массив `objects`. У объекта: `kind`, `name`, необязательные `fields` и `tabularSections`; у поля: `name`, необязательный `type`. Поддерживаются документы, справочники, регистры накопления/сведений, планы видов характеристик и перечисления. Повторное сканирование перечитывает файл; inline-кэш отслеживает JSON и сохранённые XML/EDT.

Preview привязан к URI, версии и времени жизни документа, включая несохранённый текст. После изменения метаданных или исходника создайте новый черновик; старый можно открыть отдельно. Перед apply состояние проверяется повторно. Локальная генерация, ответ AI, синтаксический контроль и исполненный бизнес-тест имеют разные статусы.

Команды доступны через Command Palette с префиксом **1C**, пошаговый Welcome Walkthrough и подменю **Инструменты 1С** в контекстном меню BSL. `Ctrl+Alt+Q` (`Cmd+Alt+Q` на macOS) открывает генерацию запроса, `Ctrl+Alt+E` — перехват, `Ctrl+Alt+B` — БСП. Ручной inline вызов: команда **Trigger Inline Suggestion**.

## Установка и обновление VSIX

Скачайте нужную версию из GitHub Release, сверьте SHA-256 с `SHA256SUMS` и установите:

```bash
code --install-extension /путь/1c-copilot-0.1.0.vsix
cursor --install-extension /путь/1c-copilot-0.1.0.vsix
```

При обновлении сохраните открытые документы и перезагрузите окно IDE. Проверьте номер в Extensions. Настройки и SecretStorage не требуют переноса. Для возврата установите сохранённый предыдущий VSIX через **Extensions → Install from VSIX**. Не удаляйте профиль IDE ради переустановки.

## Среды и границы поддержки

API manifest: VS Code `^1.85.0`; это нижняя граница API, а не испытание каждой версии. Практические проверки ведутся в выделенных Linux-профилях VS Code/Cursor; точные версии, SHA и результаты публикуются в release evidence. Windows, macOS, Remote SSH/WSL, Windsurf и VSCodium требуют собственной квалификации. Restricted Mode и virtual workspaces в manifest отключены. Нужен локальный XML/EDT-проект для контекста.

AI может ошибиться в периоде, NULL, дублях, суммировании или именах объектов. Inline может запаздывать или быть отброшен. Фиксированный SLA и экономия времени не заявляются. Собственная учебная Linux 1С подтверждает только отдельные SELECT/fixtures: произвольные ERP, РЛС, конкурентное проведение, формы, полный BSL и Vanessa ей не подтверждаются. Корпоративные tenant/IAM/approval и бюджеты команд описаны в плане будущего продукта.

## MCP и Sidecar

Тринадцать локальных MCP tools включены в VSIX и используют то же ядро, что панель. Для клиента с поддержкой stdio:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "node",
      "args": ["<путь-к-установленному-расширению>/bin/mcp-server-1c.js"]
    }
  }
}
```

Требуется Node.js 18+. Tools: `1c_scan_metadata`, `1c_audit_standards`, `1c_build_batch_query`, `1c_inspect_query`, `1c_refactor_query`, `1c_generate_extension`, `1c_bsp_search`, `1c_generate_bdd_feature`, `1c_analyze_tech_log`, `1c_review_git_diff`, `1c_inspect_skd`, `1c_analyze_cfe_upgrade`, `1c_generate_logcfg`. Это локальные инструменты; inference в MCP не встроен.

Sidecar: Python 3.10+ и Node.js; запуск `python3 sidecar/main.py daemon`. HTTP: `127.0.0.1:18833`; `/health` проверяет демон. `SIDECAR_AUTH_TOKEN` защищает REST и обязателен при удалённом bind. Clipboard включается отдельно флагом `--with-clipboard`. `/v1/complete` читает ключ из окружения Sidecar; `SIDECAR_RETRY_UNCERTAIN=false` отключает неопределённый retry. Не включайте clipboard для чужих или секретных данных. [Документация Sidecar](https://github.com/normahubcc/1c-bsl-ai-copilot/tree/main/sidecar).

[EPF](epf/README.md) и [TurboConf](turboconf/README.md) — экспериментальные исходники для ручной настройки; готовой `.epf` и подтверждённой Windows-интеграции в поставке нет.

## Разработка и отчёт об ошибке

```bash
npm ci
npm run lint
npm test
npm run build
python3 build_vsix.py
python3 tests/release_qa.py
```

Упаковщик сохраняет старые VSIX и отказывает при существующем имени. Проверки реальной IDE, разрешённого платного API и изолированной 1С идут отдельно от unit/controlled tests. [Порядок выпуска](https://github.com/normahubcc/1c-bsl-ai-copilot/blob/main/MARKETPLACE_GUIDE.md).

В [Issue](https://github.com/normahubcc/1c-bsl-ai-copilot/issues) приложите версию расширения/IDE/ОС, шаги, ожидаемый и фактический результат, безопасный код ошибки и Request ID. Не публикуйте ключ, код клиента, данные базы, private runner keys и сырые техжурналы. Уязвимости сообщайте через [GitHub Private Vulnerability Reporting](https://github.com/normahubcc/1c-bsl-ai-copilot/security/advisories/new), если маршрут доступен владельцу репозитория.

## English quick start

Install the VSIX in VS Code or Cursor, open a trusted local BSL workspace, follow the 3-step Welcome Walkthrough or right-click **1C Tools** context submenu, and pick any of the **14 Tier 1 interface languages** from the header language menu. Local audit, Git Diff review, query templates, BSP search and thirteen stdio MCP tools work without a key. For cloud or local AI, either sign in via **NormaHub** (1-click browser sign-in stays exclusive to `normahub.cc`) or choose an OpenAI-compatible provider in **Settings** (**OpenAI / ChatGPT**, **Google Gemini**, **DeepSeek**, **OpenRouter**, **Ollama**, **LM Studio**, or a custom OpenAI-compatible gateway) with its API key (stored isolated per gateway origin in VS Code `SecretStorage`, with `max_completion_tokens` handling for `o1`/`o3`/`o4`/`gpt-5` and `models/` normalization for Gemini). Review the [privacy policy](https://normahub.cc/privacy), [terms](https://normahub.cc/terms), and configure proxy/CA, `airGappedOnly`, DLP (`AIza*`/`sk-*`/`nr_hub_*` scrubbing) and `.normahubignore` settings as required. Code/context is sent to the configured gateway/provider. AI output is an unverified draft. Long tasks make at most two attempts; uncertain retries can be disabled and both attempts may be billed. Inline makes one attempt. Review the preview and test in your own isolated 1C environment before applying generated code. Linux VS Code/Cursor are the qualification environments; other OS/editors need separate evidence.

License: **MIT**.
