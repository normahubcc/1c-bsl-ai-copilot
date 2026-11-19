# NormaHub retry: локальный кандидат 1.0.15

## Исходное состояние и изменение

- Источник до правок: `6c7a42f973fb4510aca18ef82e8e4ac71e54a919`, `main` на два коммита впереди `origin/main`. Пользовательский dirty `1c-bsl-ai-copilot-1.0.3.vsix` сохранён. Этот кандидат локальный, не опубликован.
- `src/normahubClient.ts`: один дополнительный запрос только после явно полученного HTTP `429 rate_limit_exceeded` или временного 5xx. `429 budget_exceeded`, auth/billing/configuration failures, timeout, сетевой обрыв, повреждённый/обрезанный HTTP 200 не повторяются. Backoff с jitter и `Retry-After` должен помещаться в общий deadline. `AbortSignal` прерывает ожидание и не допускает следующей попытки. Ответ и diagnostics несут только разрешённые данные; ошибку можно связать с безопасно нормализованным `X-Request-Id`.
- `runAiTask`: opt-in retry только для длинных query/explain/BDD задач; перед вторым платным запросом повторно проверяется доверие к workspace, исходный editor snapshot и отмена. Inline completion остаётся с одной попыткой. Для 1017: до 60 с на попытку, 90 с на операцию; для других моделей — 25/40 с. Две попытки — максимум, но истечение первого timeout не даёт второй попытки.
- `sidecar/core.py`: отдельный прямой клиент получает один такой же ограниченный повтор явных временных HTTP-ответов, учитывает `Retry-After` и не повторяет неоднозначный network failure. Python URL read timeout не является доказанной жёсткой wall-clock границей при медленно поступающем теле.
- `/v1/models` остаётся проверкой ключа/доступности каталога, **не проверкой баланса или разрешения конкретной модели**. При timeout/5xx статус теперь `unavailable`, при `429 budget_exceeded` — `limit_reached`; интерфейс не называет их неверным ключом. Для точного остатка и расходов нужен кабинет NormaHub.

## Проверено

| Уровень | Результат | Граница доказательства |
| --- | --- | --- |
| Controlled transport | 503, 502 без JSON и `429 rate_limit_exceeded` → максимум две попытки; 401, budget, non-retryable 503, длинный `Retry-After`, 200 `length`, timeout, disconnect, cancel и stale source → без лишнего платного запроса | Искусственные HTTP-ответы, не live provider failure |
| Full source suite | `npm test` pass; `pnpm build`, `pnpm lint`, `git diff --check` pass | Код/контракты/моки, без массового live трафика |
| VSIX 1.0.15 | `1c-bsl-ai-copilot-1.0.15.vsix`, SHA-256 `b64fbbf94c49ac80b08edff791a34c37b6f9575534f5f32580fc3d15c8f9f405`; release QA pass, 9 packaged MCP calls и byte parity | Локальный пакет, публикации нет |
| Installed IDE | VS Code 1.141.0 и Cursor 1.105.1: packaged smoke 4/4 в каждом | Активация и основные действия; inference не выполнялся |
| Live source | Один новый paid call `q11` через source modules: HTTP 200 за 12,44 с, `finish_reason=stop`, requested/response model 1017, signed selected-query execution `equal`, end-to-end 16,02 с | Собственная учебная 1С, не установленный пакет, не тест самого retry |

Приватные evidence нового canary и IDE smoke: `.private/live-1.0.15-q11-20261113/`, `.private/qa-1.0.15-packaged-20261113/`. Суммарно за всю текущую кампанию: **60 платных AI-вызовов** из разрешённых 300; этот этап добавил один. Ключ не сохранён в репозитории, VSIX или evidence.

## Product verdict

Транспорт и UI-подключение пригодны для **ограниченной беты с явным human review**: есть фиксированный HTTPS route, SecretStorage, модель 1017, отмена, ограничение контекста/ответа, безопасный retry и локальный/IDE/live canary. Массовый B2B production не подтверждён. В предыдущем live-корпусе были 5xx/timeout, `q19` дал неверный бизнес-результат, а при быстром повторе `q10/e02` потратили лимит токенов на reasoning и не дали результата. Ещё нужны опубликованный idempotency/billing contract для 5xx, наблюдаемость реальных расходов и request IDs, повторный first-attempt/SLO прогон на целевой нагрузке, проверка новой версии в установленной IDE с live inference и domain-пилот на клиентской конфигурации. Повтор 5xx может быть повторно тарифицирован, если первая попытка дошла до provider; расширение не обещает exactly-once billing.
