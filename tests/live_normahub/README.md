# Явные платные проверки NormaHub, кандидат 1.1.0

Не входит в `npm test`. Только собственный frozen corpus и выделенная учебная 1С. Требует разрешённого ключа и бюджета; ни один ключ не записывается в файлы, argv или логи. Before/after corpus, source/package identity, каждый HTTP attempt и outcomes записываются отдельно.

## Предварительные условия

Прочитать AGENTS/codex/DEVELOPMENT_INCIDENTS и project skills. Завершить compile/build/lint/VSIX QA до старта IDE; не менять загруженные out/dist во время suite. Проверить точный собственный profile/image/license и external signing key directory. Никогда не использовать пользовательскую базу. Установлены VS Code/Cursor, Docker/cgroups и ранее подготовленный Xvfb.

Сначала offline `node tests/live_normahub/harness_test.cjs`, затем isolated controlled preflight с синтетическим ключом. Последний аргумент `controlled` подменяет HTTPS только в test harness и не является live evidence. Он проверяет installed adapter/observer/credential ports до реального inference.

## Одиночный запуск

```bash
trap 'stty echo' EXIT
stty -echo
node tests/live_normahub/run.cjs /absolute/new-output query,explain,bdd q01,e03,b01 packaged-tasks product gpt-6.1-sol code
stty echo
```

Введите ключ только после `Waiting for credential` через скрытый stdin. Private socket: короткий случайный путь, directory0700/socket0600, одноразовая передача в память extension host. Для автоматизации используйте in-memory `campaign.cjs`; не храните ключ на диске. Изолированные profile/log/evidence могут содержать собственные prompts/answers, поэтому mode0700/0600 и проверка перед экспортом обязательны.

Аргументы: новый output; family filter (пустой = все); case IDs (пустой = все); mode; controls; model; IDE; необязательный `controlled`.

- `source`: реальные source modules в extension host.
- `packaged-tasks`: настоящий установленный VSIX adapter, реальный HTTPS и документы, но контролируемый Webview message port и in-memory secret getter. Не доказывает клики по живому Webview.
- `packaged-inline`: один inline case, зарегистрированный provider установленного VSIX, реальный HTTPS и native commit command. Физическая Tab проверяется отдельным `tests/native_display/inline_acceptance.py`.
- `product`: controls продукта. `task-60s` и `task-60s-6000`: диагностические source-only overrides, записываемые отдельно; не выдаются за поведение исходного пакета.
- Models: `gpt-6.1-sol`, `gpt-6-sol`, `deepseek-v4.1-flash-1017`. Gateway model alias не является независимым attestation провайдера.
- IDE: `code` или `cursor`.

Корпус v2 содержит 20query/5explain/5BDD/5inline. Независимые query expectations сохранены; в v2 уточнён параметр `ДатаОстатков` q11 и явный канал supplied library b02. Ранее записанные frozen corpus/results не меняются. SELECT выполняется отдельно от модельного BSL: его `УстановитьПараметр` не исполняется. Неизвестные параметры дают `unbound_model_parameter`, а не автоматически подобранные значения.

## Кампания и предел расходов

План — JSON-массив `{id, model, mode, ide?, cases?}`. `cases` отсутствует для всех35; IDs не повторяются в одном run. `campaign.cjs` перед каждым child резервирует максимальное число попыток:2 на длинную задачу,1 на inline. Незавершённый run консервативно расходует всю allocation и останавливает кампанию. Общий ceiling200, включая retries; четвёртый аргумент — уже потраченное число запросов предыдущих кампаний в этой сессии.

```bash
node tests/live_normahub/campaign.cjs /absolute/new-campaign /absolute/plan.json 110
```

Ключ вводится один раз скрыто; child получает его через stdin, далее одноразовый broker. Ledger `campaign.json` сохраняет priorSpent/spent/reservations. При ошибке до HTTPS distinguish reserve record и фактический запрос по исходнику/сетевым полям; не обнулять неопределённый расход без доказательства.

Stop policy: три последовательных неуспешных финальных сетевых исхода семейства. HTTP200 с `length` не доказывает полезный результат. Query execution, expected rows, explain/BDD/inline semantic review, first-attempt и eventual HTTP success имеют отдельные поля. `summarize.cjs` считает usage только возвращённых ответов; invoice, стоимость отменённых/timeout запросов и продуктивность этим не установлены.

Сохранённые SELECT можно исследовать бесплатно; изменённые bindings/query hashes обязательно указывать. `replay_bound_period.cjs` заменяет только фиксированный период из независимого q11 requirement; это адаптированный SELECT, не полный BSL и не исправление истории исходного результата.
