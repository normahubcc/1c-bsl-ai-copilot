# Сообщение об уязвимости

Для релиза **0.1.0** (`normahub.1c-copilot` / `@normahub/1c-copilot-mcp`) сообщайте об уязвимостях через [GitHub Private Vulnerability Reporting](https://github.com/normahubcc/1c-bsl-ai-copilot/security/advisories/new), когда этот маршрут доступен в репозитории. Если приватный маршрут отключён, создайте Issue с просьбой открыть приватный канал без деталей эксплуатации и секретов.

Укажите версию расширения/IDE/ОС, затронутый компонент, минимальное воспроизведение на собственных данных и ожидаемую границу доверия. Не прикладывайте API-ключи, registry tokens (`OVSX_PAT`, `NPM_TOKEN`), токены Sidecar (`SIDECAR_AUTH_TOKEN`), приватные ключи runner, код клиента и дампы базы.

- Токены провайдеров и Sidecar хранятся в VS Code `SecretStorage` раздельно по origin шлюза (`normahub1c.apiKey`, `normahub1c.providerKey.<origin>`, `normahub1c.sidecarToken`). Ключи `nr_hub_*` никогда не отправляются на сторонние домены и публичный HTTP.
- Клиентский DLP-скраббер (`normahub1c.dlpEnabled`) маскирует пароли, строки подключения, токены (`nr_hub_*`, `sk-*`, `AIza*`, `ovsxat_*`) и опционально ПДн перед отправкой в AI и перед выводом логов управляемого Sidecar в `OutputChannel`.
- Локальные инструменты и 13 stdio MCP-серверов работают по strict Path-Jail (`assertAllowedMcpPath`) и не исполняют произвольный AI BSL. Встроенный запуск Sidecar слушает только loopback (`127.0.0.1:18833`) с обязательным `SIDECAR_AUTH_TOKEN` (`SIDECAR_REQUIRE_AUTH=1`).
- Операторский signed runner предназначен для выделенных собственных fixtures выбранных `SELECT`; не направляйте деструктивные проверки в рабочую базу 1С.
