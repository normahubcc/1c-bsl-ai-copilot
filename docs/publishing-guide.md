# Публикация 1C Copilot (`normahub.1c-copilot`)

**Релиз 2.0.1.** Заметки выпуска: [docs/releases/v2.0.1.md](docs/releases/v2.0.1.md). Публикуется **один проверенный VSIX из reviewed tag** (`1c-copilot-2.0.1.vsix`), сопутствующий npm-пакет **`@normahub/1c-copilot-mcp`**, а также готовые Windows-артефакты для Конфигуратора (`NormaHubCopilot.epf`, `normahub-sidecar-win-x64.exe`). Старые файлы `*.vsix` в каталоге проекта не выбираются автоматически.

## Кандидат

1. Просмотрите весь `git status` и diff. Сохраните незакоммиченную работу и архивируйте предыдущий `.vsix` с помощью `mv`, если пересобираете ту же версию.
2. Зафиксируйте точную версию в `package.json`, `src/shared/config/version.ts`, `sidecar/server.py`, `packages/mcp/package.json` и `CITATION.cff`.
3. Выполните локальные проверки:

   ```bash
   npm ci
   npm run lint
   npm test
   CHROMIUM_PATH=/usr/bin/google-chrome python3 tests/auth_splash_webview_test.py
   CHROMIUM_PATH=/usr/bin/google-chrome python3 tests/webview_regression.py
   CHROMIUM_PATH=/usr/bin/google-chrome python3 tests/sidebar_layout_test.py
   CHROMIUM_PATH=/usr/bin/google-chrome python3 tests/ui_language_webview_test.py
   npm run qa:release
   python3 tests/registry_release_test.py
   node tests/live_normahub/harness_test.cjs
   ```

4. После review создайте commit и аннотированный tag `v<package.version>` (например, `v2.0.1`). Push тега запускает `.github/workflows/release.yml`: CI повторяет проверки и создаёт **черновик GitHub Release** с `1c-copilot-2.0.1.vsix`, `NormaHubCopilot.epf`, `normahub-sidecar-win-x64.exe`, `SHA256SUMS` и `.tgz` для `@normahub/1c-copilot-mcp`.
5. Проверьте draft VSIX, его SHA-256, release notes, установку в чистый профиль VS Code/Cursor и `.tgz`. Локально `./publish.sh --check` проверяет exact artifact/tag и не меняет реестры.

## Продвижение draft в каталоги

После прохождения gates запустите workflow `Release & Publish` на **том же теге** с `promote=true`:

```bash
gh workflow run release.yml --ref v2.0.1 -f promote=true
```

Workflow скачивает VSIX из GitHub draft, повторяет `release_qa.py`, публикует расширение в **Open VSX** и **VS Code Marketplace** (`@vscode/vsce` OIDC Trusted Publishing), при наличии настроенного npm Trusted Publishing / токена публикует `@normahub/1c-copilot-mcp` (с идемпотентной проверкой версии) и переводит GitHub Release в публичный статус.

Для CI требуются секрет `OVSX_PAT` и Trusted Publishing policy у издателя Marketplace (`normahub` / репозиторий `Normahub/1c-bsl-ai-copilot` / workflow `release.yml`, OIDC `id-token: write`).

После публикации откройте [Marketplace](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot) и [Open VSX](https://open-vsx.org/extension/normahub/1c-copilot), сверьте версию, README, скриншоты и установите опубликованный пакет в чистый VS Code/Cursor.
