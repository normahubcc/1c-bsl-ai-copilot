# Внешняя обработка `NormaHubCopilot.epf` (Конфигуратор 1С и Тонкий клиент)

В пакете поставляются **готовая собранная обработка [`NormaHubCopilot.epf`](NormaHubCopilot.epf)**, полная XML-выгрузка для ручной пересборки (`epf/xml/`) и читаемые исходники модулей (`NormaHubCopilot_Module.bsl`, `NormaHubCopilot_Form.bsl`).

## Вариант 1 — Готовая обработка + Portable Sidecar (без установки Python и Node.js)

1. Скачайте **`NormaHubCopilot.epf`** (есть в папке `epf/` расширения и во вложениях [GitHub Releases](https://github.com/Normahub/1c-bsl-ai-copilot/releases)) и **`normahub-sidecar-win-x64.exe`**.
2. Запустите локальный агент на Windows:

   ```cmd
   normahub-sidecar-win-x64.exe daemon --with-clipboard
   ```

3. Откройте `NormaHubCopilot.epf` в `1С:Предприятие` (`Файл → Открыть`) или в Конфигураторе и укажите токен из вывода Sidecar (`ТокенSidecar`).

## Вариант 2 — Пересборка `.epf` из `epf/xml/` вручную (опционально)

```bat
"C:\Program Files\1cv8\8.3.27.1508\bin\1cv8.exe" DESIGNER /F "C:\Temp\EmptyBase" /LoadExternalDataProcessorOrReportFromFiles "epf\xml\NormaHubCopilot.xml" "NormaHubCopilot.epf" /DisableStartupDialogs
```

Или на Linux/macOS через Docker-стенд `8.3.27.1508`: `./scripts/build_epf.sh`.
При редактировании `.bsl`-файлов синхронизируйте XML командой `python3 scripts/sync_epf_xml.py`.

## Подключение к Sidecar

1. Запустите Sidecar (в VS Code/Cursor команда `1С Copilot: Запустить Sidecar`, либо в терминале `python3 sidecar/main.py daemon --with-clipboard`).
2. Проверенные команды буфера обмена в Конфигураторе 1С (`--with-clipboard`):
   - `// запрос остатки товаров по складам` — генерация пакетного запроса на русском языке (или JSON-формат для полностью офлайн-режима);
   - `// ии <задача>` — AI-генерация BSL по описанию и вставленному фрагменту;
   - `// объясни` + код ниже — разбор кода/ошибки в комментариях BSL;
   - `// перехват ОбработкаПроведения` — генератор перехвата CFE;
   - `// yaxunit` + код ниже — шаблон unit-теста YAxUnit;
   - `// аудит` + код ниже — локальная проверка ИТС.
3. По умолчанию фоновый мониторинг буфера (`SIDECAR_CLIPBOARD_MODE=markers`) реагирует **только** на строки с явным маркером `// ...`, не мешая обычному Copy/Paste в Конфигураторе.

> Если база 1С работает на сервере (клиент-серверный вариант), `127.0.0.1` относится к серверу 1С; при подключении к Sidecar на машине разработчика укажите адрес рабочего места и обязательный `ТокенSidecar` (`SIDECAR_AUTH_TOKEN`).
