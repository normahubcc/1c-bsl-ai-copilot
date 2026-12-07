# Адаптер TurboConf для 1С:Конфигуратор

`normahub_copilot.os` — скрипт-адаптер для TurboConf / OneScript, подключающий все 8 горячих клавиш `1C Copilot` к локальному агенту Sidecar (`127.0.0.1:18833`). Автоматические тесты расширения не запускаются внутри GUI Конфигуратора 1С; перед работой в продакшене проверьте команды на тестовом модуле.

## Быстрый старт (без установки Python и Node.js)

1. Установите OneScript и TurboConf.
2. Запустите локальный агент на Windows:
   - Готовый бинарный агент из [GitHub Releases](https://github.com/Normahub/1c-bsl-ai-copilot/releases): `normahub-sidecar-win-x64.exe daemon --with-clipboard`
   - Или из исходников (при наличии Python 3.10+ и Node.js): `python3 sidecar/main.py daemon --with-clipboard`
3. Скопируйте `turboconf/normahub_copilot.os` в папку пользовательских скриптов TurboConf и перезагрузите скрипты.
4. Задайте `SIDECAR_AUTH_TOKEN` из вывода Sidecar в окружении процесса TurboConf (в сам скрипт токен записывать не нужно).

## Горячие клавиши

| Сочетание | Команда | Назначение | Эндпоинт Sidecar |
|---|---|---|---|
| `Ctrl+Alt+Space` | `КомандаАвтокомплит` | Дополнение BSL-кода (ИИ) | `/v1/complete` |
| `Ctrl+Alt+I` | `КомандаИТСАудит` | Локальный аудит ИТС (офлайн) | `/v1/audit` |
| `Ctrl+Alt+Q` | `КомандаРефакторЗапроса` | Вынос JOIN ВТ во ВТ / аудит запроса (офлайн) | `/v1/query/refactor`, `/v1/query/inspect` |
| `Ctrl+Alt+B` | `КомандаПоискБСП` | Поиск метода БСП 3.1 по выделению (офлайн) | `/v1/bsp` |
| `Ctrl+Alt+E` | `КомандаПерехватCFE` | Генератор перехватчика `&Вместо` (офлайн) | `/v1/extension` |
| `Ctrl+Alt+X` | `КомандаОбъяснитьКод` | Объяснение кода и рисков (ИИ) | `/v1/task` (`explain`) |
| `Ctrl+Alt+Y` | `КомандаГенераторYAxUnit` | Генератор теста YAxUnit `.bsl` (офлайн) | `/v1/yaxunit` |
| `Ctrl+Alt+P` | `КомандаПаспортМодуля` | Бизнес-паспорт модуля (офлайн) | `/v1/passport` |
