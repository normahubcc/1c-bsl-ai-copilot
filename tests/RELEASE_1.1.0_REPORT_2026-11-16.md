# Кандидат 1.1.0 — итог проверки 16–17 ноября 2026

**Локальный кандидат C подготовлен и проверен. Stable GA — NO GO:** live API продемонстрировал длительную серию таймаутов; восстановление отдельных запросов не подтверждает стабильность. Версия остаётся кандидатом открытой беты. Коммит, тег, загрузка в каталоги, отправка статей и изменения внешних сервисов не выполнялись.

## 1. Источник и точная поставка

Исходный и завершающий HEAD: `6c7a42f973fb4510aca18ef82e8e4ac71e54a919`, `main` ahead 2, один worktree `/home/user/Documents/1с-release`. До начала работы существовал большой dirty diff. Этот отчёт относится к рабочему дереву и хешам ниже, а не к якобы чистому release commit. Полный diff ещё требует release review перед commit/tag/CI.

После перезапуска среды прежний `/tmp/1c-v1.1-session-20261116-y26zaws7/` исчез вместе с исходным baseline и ранними raw evidence. Их доступность не заявляется. Продолжение сохранило 94 файла, diff и manifest в постоянном ignored каталоге `.private/release-1.1-20261117/baseline/`; это **baseline продолжения**, а не восстановленный снимок начала всей сессии. Исторические результаты кандидатов A/B доступны лишь в прежней сводке и не включены в свежие метрики C. Ранее изменённый `1.0.3.vsix` сохранён в baseline; старые VSIX не перезаписывались.

| Артефакт | Идентичность |
| --- | --- |
| Финальный VSIX C | `1c-bsl-ai-copilot-1.1.0.vsix`, **412650 bytes** |
| SHA256 C | `ba85344dd3266bd254c5e3963e09a7a53983e4f25d6486e42d8b76a0005f2d10` |
| Установленный extension bundle | `04c321598d50dc62d5b06f83c106c4bc84acaf689d4bf7a609fc8db1c339ec9e` |
| Manifest runtime sources, 102 файла | tree SHA256 `e5d4e85b2e32ff047a35c58a542db2d0333d48ad549e93b8476310c91a7c620a` |
| Самостоятельный MCP tarball | `normahub-1c-bsl-ai-copilot-mcp-1.1.0.tgz` |
| SHA256 MCP tarball | `927617c421c4348d966479e833f6855d813a5dab5f3942cf7c5ffc941c5164a3` |
| Сохранённый кандидат B | `.private/release-1.1-20261117/candidates/b/1c-bsl-ai-copilot-1.1.0.vsix`, SHA256 `1f934d8721be9f1d11da3baa371572766ca4c3e934dff5ecd5d89ea2eaed93f8` |

`candidate-c.json` содержит хеш каждого payload-файла. Повторная упаковка извлечённого payload дала идентичные bytes (`reproducibility.json`). После фиксации C runtime не менялся; последующие правки затронули harness и неупаковываемые отчёты. Пересборка VSIX ради них не проводилась. Пакет не является подписанным CI-релизом.

## 2. Изменения для 1.1

- Длинные AI-задачи: до двух HTTP-попыток по 60 секунд, общий deadline 125 секунд, ограниченный backoff с jitter и `Retry-After`. Отмена, Workspace Trust и актуальность захваченного исходника проверяются до и после ожидания повтора.
- Потерянный ответ/таймаут допускает один повтор при `normahub1c.retryUncertainRequests=true`. UI предупреждает, что обе попытки могут тарифицироваться; настройка `false` отключает этот путь. Серверная идемпотентность и однократное списание не обещаются.
- Auth/budget/config/TLS, malformed/truncated HTTP200 и постоянные HTTP501/505 не запускают повтор. Inline делает одну попытку: лимит 800 output tokens, штатный timeout 25 секунд. Для длинных задач GPT — 3000, DeepSeek 1017 — 6000 tokens.
- Типизированные безопасные ошибки, Request ID, число попыток и рекомендации RU/EN; stateful UTF-8 decoder сохраняет кириллицу и emoji при разрыве символа между chunks.
- Уточнён prompt запросов: параметры и кавычки, ВОЗР/УБЫВ, отдельный источник строки для отсутствующего остатка. Исполнимые BDD-шаги ограничены точной предоставленной библиотекой; неизвестные действия остаются TODO, библиотека включена в task identity.
- Sidecar получил ограничение повторов, deadline/body и запрет передачи credentials через redirects. Onboarding поясняет локальный режим, передачу контекста, стоимость, privacy/terms/support и Workspace Trust.
- Версия 1.1.0, preview metadata, воспроизводимая упаковка без перезаписи существующего файла, payload parity, changelog и standalone MCP. Release flow разделён на подготовку draft и promotion; предусмотрены read-only проверки реестров и восстановление частичной публикации.

Изменения сохраняют captured-source preview, once-only apply, отмену, RU/EN и защиту несохранённых изменений. AI-черновик, локальная эвристика, typed comparison и выполненный SELECT имеют разные статусы.

## 3. Свежая локальная квалификация C

Все перечисленные проверки завершились успешно, если в строке не указан другой outcome. Raw логи находятся в `.private/release-1.1-20261117/`; безопасный переносимый срез — в `sanitized-evidence/` и `tests/evidence/release-1.1-2026-11-17/`.

| Проверка | Результат и граница |
| --- | --- |
| `pnpm build`, `pnpm lint` | PASS: bundle build, TypeScript и Ruff |
| Полный неизменённый `npm test` | PASS в пути с кириллицей; file URL coverage defect исправлен. Transport/UTF-8, host/Core, snapshot, inline/lifecycle, Sidecar, contracts/runner/signatures входят в цепочку |
| Sidecar в общей цепочке | 27/27; controlled transport и HTTP server, без нового платного inference |
| Live harness offline и registry tests | PASS: frozen 35-case corpus, fail-closed budget accounting, BDD grounding; 5 registry tests |
| `python3 tests/release_qa.py` | PASS: точный C, полный payload parity, 9 положительных MCP calls, отрицательные protocol/input cases, credential-pattern scan |
| Standalone MCP clean install | PASS: offline установка tarball вне repo dependencies, 9 positive/3 negative tools для каждого handshake. Requested `2024-11-05` и `2025-11-25`, negotiated `2024-11-05` |
| `.codex/scripts/check_setup.py` | PASS: TOML/roles/skills, 96 backlog/30 acceptance, DAG/links; отдельный настоящий initialize/list/positive/negative local MCP smoke PASS |
| `npm audit --json` | 0 известных vulnerabilities; не полный security/license audit |
| Production Webview browser | PASS: 182 layout cases, keyboard/context/model/injection/error и contrast; controlled bridge |
| RU/EN browser | PASS: 364 layout cases, state/code/copy/rollback; controlled bridge |
| Installed C — VS Code 1.141.0 | 4/4 activation/commands/navigation/local toolbox; без inference |
| Installed C — Cursor host 1.105.1, CLI 3.9.16 | 4/4; без inference |
| Installed C — официальный VS Code 1.85.2 | 4/4 на линии заявленного минимума 1.85; не проверка каждого patch-релиза |
| Installed C — физические клавиши | В каждой из двух IDE 5/5 Tab + 1/1 Escape, **0 дополнительных requests после действия**. Контролируемое HTTPS воспроизводит сохранённые реальные ответы; это не новая live-генерация |
| Native source-module UX | В каждой IDE 9/9 workflow и 6/6 typed parameter checks с actual own 1С, controlled inference/dialogs. Это отдельный source suite, не полная installed-эквивалентность |
| Actual own 1С 8.3.27.1508 | Correct/equal; controlled defect/different; schema error/failure; typed NULL/equal; подмена signature отвергнута; контейнеры очищены |
| Upgrade VS Code 1.0.3 → C | PASS: synthetic SecretStorage, globalState/EN, модели, debounce, workspace inline=false и новый retry default сохранены |
| Upgrade Cursor 1.0.7 → C | PASS по тем же assertions. Использован persistent normal host; после свежего completed result изолированный GUI закрывался SIGTERM из-за оставшегося onboarding window |
| Завершающий контроль | PASS: повтор payload/MCP release QA; 77 относительных ссылок в 10 документах; backlog/DAG; `git diff --check`; все 102 runtime-файла неизменны относительно C, все 94 копии baseline целы |

Upgrade проверял синтетический ключ в собственных profiles с `--password-store=basic`, без пользовательского аккаунта и без inference; ключ удалён после verify. Это не проверка миграции OS keychain Windows/macOS. Первый Cursor launcher не получил verify artifact; его отказ сохранён. Исправленный launcher отслеживает GUI executable, а не рано завершающийся CLI, и требует свежий completed artifact. Проверка `py_compile`/`node --check` и повтор обеих IDE прошли.

Учебный runner исполняет только выбранный SELECT с ограничениями изоляции: UID10001, read-only root, no network, capabilities=0, seccomp/no-new-privileges, 2 GiB, no swap, pids256 и CPU limit. Использованы существующие собственные fixtures/images, не пользовательская база. Наличие этих ограничений не доказывает безопасность произвольного BSL вне данного runner.

## 4. Live API: полный знаменатель основной серии

Проверялся **точный установленный C**, реальный NormaHub HTTPS. Webview message port, secret port и диалоги контролировались harness; документы и принятие completion были native. Это не измерение всех пользовательских кликов. Длинные задачи использовали штатный `gpt-6.1-sol`, inline — `deepseek-v4.1-flash-1017`. Gateway возвращал GPT ID и базовый DeepSeek alias; независимой provider/version attestation нет.

Основная серия 17 ноября, примерно **11:49–12:15 UTC**: **22 workflow attempts, 33 HTTP-попытки**, 8 HTTP200 и 25 попыток без response headers. Продукт зафиксировал timeout для всех неуспешных задач. У двух последних попыток observer snapshot не содержит завершающего socket event; они учитываются полностью по факту запуска и timeout задачи, а не исключаются из знаменателя.

| Семейство | Workflow attempts | Принятый результат | Отказ |
| --- | --- | --- | --- |
| Query | 11 | 8 selected SELECT дали точные typed rows в собственной 1С | 3 timeout после двух попыток |
| Explain | 4 | 0 | 4 timeout после двух попыток |
| BDD | 3 | 0 | 3 timeout после двух попыток |
| Inline | 4 | 0 вставок | 4 network timeout/no change, по одной попытке |

Восемь query matches — `q05`, `q06`, `q07`, `q09`, `q10`, `q11`, `q13`, `q18`. Проверены дефицит 2 для 6+6 при остатке 10, пустой результат при недостаточном покрытии, отсутствующий остаток B/W1→0, typed NULL, точное `9007199254740993.125`, период до первого движения, первая строка с ВОЗР и точная строка `A;"B"`.

`q13`: первая попытка истекла через 60 секунд; вторая дала HTTP200 за 16.473 секунды и правильный SELECT. Это положительный live-пример ограниченного retry, но первая попытка могла тарифицироваться. End-to-end время совпавших query: **12.280, 15.810, 16.172, 20.738, 26.995, 27.179, 29.904, 78.344 секунды**. Медиана **всех 18 длинных задач, включая отказы, — 120.552 секунды**. Успешная подвыборка не используется как latency SLO; p95/p99 production не установлены.

Пустой `q06` действительно читает строки заказа и проверяет суммарную потребность; фиктивного пустого результата нет. У `q07` есть независимый одноэлементный источник через FULL JOIN. В `q18` сгенерированная BSL-строка параметра статически декодируется в точное требуемое значение. **Runner использовал самостоятельно заданные typed параметры, а не выполнял BSL `УстановитьПараметр` модели.** Все восемь BSL bindings дополнительно просмотрены вручную; компиляция/исполнение полного BSL остаются `not_run`. Frozen expectations не менялись.

## 5. Поздняя диагностика и адресное восстановление

После основной серии два минимальных вызова через compiled transport без IDE получили HTTP200: GPT за 3.922 секунды, DeepSeek за 3.090 секунды. Отдельные неплатные probes возвращали `/models`401 и privacy200. Это подтверждает доступность отдельных маршрутов в тот момент; не объясняет причины предшествующих timeout.

Затем выполнены **шесть адресных workflow checks / шесть HTTP-попыток**, все с ответом:

| Случай | Что проверено по frozen rubric | Граница |
| --- | --- | --- |
| Cursor `e03` | Комментарии/исполнение, NULL/ноль/отсутствие, WHERE и изменение смысла при переносе в ПО разобраны корректно | Agent review ответа, не независимое human approval |
| Cursor `b02` | Три точных предоставленных шага, дубли A/W1/6 + A/W1/6, итог12; подготовка TODO | Черновик; Vanessa `not_run` |
| VS Code `b01` | 6+6=12>10 и отказ сохранены; все неизвестные действия TODO, вымышленных исполнимых UI-шагов нет | Черновик; Vanessa `not_run` |
| VS Code `i05` | Нативно принят аргумент `Дата`, полный буфер правильный | Native commit command; physical Tab в этом live check `not_run` |
| Cursor `i05` | Raw `Дата);` принят без дублирования существующего `);` | Та же граница |
| Cursor `i01` | Нативно принято `Возврат А + Б;`, полный буфер правильный | Та же граница |

Все шесть проверены главным агентом по заранее зафиксированным требованиям; отдельного независимого эксперта/агента не привлекали. Raw результаты не переписаны: review хранится отдельным `semantic-review.json`. Все 11 сохранённых `corpus-before-run.json` совпали с текущим корпусом. Отказы основной серии остаются отказами. Повторного полного корпуса после восстановления не было. Из frozen 35 случаев свежий C охватил 18 уникальных случаев; остальные 17 — `not_run`, повторы между IDE не увеличивают покрытие.

Для расследования подготовлена [передача владельцу шлюза](../docs/NORMAHUB_GATEWAY_1.1_2026-11-17.md): UTC timestamps, безопасные Request IDs и конкретные вопросы. Сообщения никому не отправлялись. Причина на уровне gateway/upstream/routing/сети по клиентским данным не установлена.

## 6. Расход лимита

Пользователь разрешил до 200 запросов. Считаются **HTTP inference-попытки вместе с retries**, а не только задачи или HTTP200.

| Часть | Попытки |
| --- | ---: |
| Прежняя сводка наблюдаемых попыток; raw утрачен после reboot | 148 |
| Консервативный резерв на Cursor-вызовы, пропущенные прежним observer | 11 |
| Свежая основная C-серия | 33 |
| Direct diagnostics | 2 |
| Recovery explain/BDD/inline checks | 4 |
| BDD без библиотеки | 1 |
| Последний inline | 1 |
| **Консервативный итог / лимит** | **200 / 200** |

Свежих непосредственно наблюдаемых попыток — **41**; исторические 159 не превращены в свежие измерения. Денежная стоимость и счета провайдера — `unknown`; usage в ответах не является invoice. Лимит исчерпан консервативно, дальнейший inference остановлен. Финальный `budget-ledger.json` заменяет предварительные оценки; старый `prior-budget-correction.json` сохранён как исторический план, а не итоговый ledger.

## 7. Закрытие release findings REL-01–REL-14

Исходные findings и exit criteria — в [аудите от 15 ноября](../docs/RELEASE_READINESS_AUDIT_2026-11-15.md). Статусы ниже относятся к завершению этой сессии.

| ID | Статус | Сделано / что остаётся |
| --- | --- | --- |
| REL-01 | partial | C и source/payload hashes связаны, предыдущие файлы сохранены; reviewed commit/tag и CI provenance ещё отсутствуют |
| REL-02 | resolved locally | Кириллический file URL исправлен, полный `npm test` PASS в текущем пути |
| REL-03 | resolved locally | [Точные release notes 1.1.0](../docs/releases/v1.1.0.md) готовы |
| REL-04 | partial | Default GPT query/explain/BDD и DeepSeek inline из installed C получили реальные ответы; первые отказы сохранены, весь corpus/model matrix не квалифицирован |
| REL-05 | **open, stable blocker** | Retry работает и отдельные кейсы восстановились; длительная серия timeout, полный корпус и production SLO не закрыты |
| REL-06 | not_run externally | 1.1.0 ещё нет в GitHub/Marketplace/Open VSX; downloaded public package/install/search parity предстоит после upload |
| REL-07 | partial | preview metadata, publisher и draft/promote/recovery logic подготовлены и локально проверены; OIDC/account policy и реальное выполнение Actions/promotion не проверены |
| REL-08 | resolved locally | Безопасные code/Request ID/attempts и действия RU/EN; ключ/код не включены в диагностику ошибки |
| REL-09 | resolved locally | Onboarding: локальные функции, cloud context/cost, privacy/terms/support, inline и Workspace Trust |
| REL-10 | partial | Linux VS Code1.141.0/Cursor1.105.1, минимум1.85.2 и два upgrade пути PASS; Windows/macOS/Remote и OS keychain не проверены |
| REL-11 | partial | [Хабр](../docs/releases/1.1.0-habr.md), [Инфостарт](../docs/releases/1.1.0-infostart.md), [анонсы/комплект](../docs/releases/1.1.0-publication-kit.md), [browser кадры](../docs/releases/1.1.0-media/README.md) готовы; видео, редакционное одобрение и опубликованные install links отсутствуют |
| REL-12 | partial | Отдельный MCP tarball/bin/files/Registry metadata и clean install PASS; владение предложенными names и npm/Registry/Glama публикация не подтверждены |
| REL-13 | unsupported release scope | Configurator/EPF/TurboConf остаются экспериментальными исходниками; нет готовой EPF/Windows-матрицы/приёмки безопасного применения |
| REL-14 | unsupported release scope | Team GA, tenant/IAM/approval/budgets, полный BSL/ERP/проведение/РЛС/конкурентность не реализованы/не подтверждены этим выпуском |

## 8. Перед внешним выпуском

1. Владелец gateway расследует массовые timeout и даёт наблюдаемость/основание для нового ограниченного прогона. При отдельном бюджете повторить frozen default workflows с полным знаменателем, временем и фактической стоимостью. Текущие результаты не дают основания объявить AI stable.
2. Выполнить review полного dirty diff и выбрать commit/tag. Собрать CI draft из утверждённого source; если bytes отличаются от C, квалифицировать именно новый артефакт. Для beta/stable согласовать канал; внешние publisher permissions проверяются отдельно.
3. При разрешённой публикации загрузить одну поставку в GitHub/Marketplace/Open VSX, скачать каждый экземпляр и сверить payload/checksum, установку/обновление и поиск Cursor. Пока это `not_run`.
4. Для MCP подтвердить npm scope `@normahub/1c-bsl-ai-copilot-mcp` и Registry namespace `io.github.normahubcc/1c-bsl-ai-copilot`, затем отдельно опубликовать и проверить реальный клиент. Эти names сейчас предложены, не доказаны как принадлежащие владельцу.
5. Перед отправкой статей проверить действующие install links, допустимый формат площадки и подписи кадров. Записать демонстрацию либо явно обозначить replay. Экономия времени, SLA, zero retention и превосходство над конкурентами не измерены.

Локальный комплект передачи находится в `.private/release-1.1-20261117/delivery/`: VSIX, MCP tarball, SHA256SUMS, отчёт, release notes, статьи, кадры и sanitized evidence. Там нет IDE profiles, private PEM, пользовательского API-ключа или клиентских данных. Raw profiles и ранние неуспешные попытки остаются приватной лабораторной диагностикой и в комплект не входят.
