# 1C Copilot (`v2.0.0`) — Local 18-Tool MCP Server & AI Assistant for 1C:Enterprise / BSL

[![CI](https://github.com/normahubcc/1c-bsl-ai-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/normahubcc/1c-bsl-ai-copilot/actions/workflows/ci.yml)
[![Release v2.0.0](https://img.shields.io/github/v/release/normahubcc/1c-bsl-ai-copilot?label=Release)](https://github.com/normahubcc/1c-bsl-ai-copilot/releases/tag/v2.0.0)
[![npm @normahub/1c-copilot-mcp](https://img.shields.io/npm/v/@normahub/1c-copilot-mcp?label=mcp%20npm)](https://www.npmjs.com/package/@normahub/1c-copilot-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Русская версия документации (README.ru.md)](README.ru.md) · [MCP Standalone Package](packages/mcp/README.md) · [Benchmark Suite](benchmarks/normahub-1c-bench-2026/README.md) · [Security Policy](SECURITY.md)

**AST-backed BSL static analysis, 18 local stdio MCP tools, reversible client-side DLP, Configurator/EDT integration, and BYOM/Ollama `$0` AI coding for 1C:Enterprise 8.3 & OneScript.**

Runs locally in **VS Code**, **Cursor**, **Windsurf**, **Claude Code**, **Cline**, and **Roo Code** — starting in **zero-key offline mode** with no registration required.

![1C Copilot v2.0.0 workflow: @metadata autocomplete, query synthesis, and instant ITS audit fix](docs/media/2.0.0/demo-20s.gif)

---

## Install in 30 Seconds

### 1. Standalone MCP Server (No VS Code Required — Works in Claude Code, Cursor, Windsurf, Cline, Roo Code)

```bash
npx -y @normahub/1c-copilot-mcp@2.0.0
```

Add to `.mcp.json` / `mcp_config.json`:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "npx",
      "args": ["-y", "@normahub/1c-copilot-mcp@2.0.0"],
      "env": {
        "MCP_ALLOWED_WORKSPACE_ROOT": "/path/to/your/1c-export"
      }
    }
  }
}
```

### 2. Full IDE Extension (VS Code / Cursor / Windsurf / Trae / Kiro)

- **VS Code Marketplace:** `normahub.1c-copilot` ([extension page](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot))
- **Open VSX Registry:** `normahub.1c-copilot` ([Open VSX page](https://open-vsx.org/extension/normahub/1c-copilot))
- **GitHub Releases (`.vsix` + `SHA256SUMS`):**

```bash
code --install-extension 1c-copilot-2.0.0.vsix
# or in Cursor:
cursor --install-extension 1c-copilot-2.0.0.vsix
```

### 3. Three Modes of Operation

| Mode | API Key | Cost | Capabilities |
|---|---|---|---|
| **Offline Local Core** | None | `$0` | All **18 MCP tools**, AST ITS linting, Managed Forms `Form.xml`, SKD builder/audit, CFE 3-way diff, YAxUnit & Vanessa BDD, Module Passport, Tech Log `rphost` analyzer, SARIF/CodeClimate/JUnit CI |
| **Local AI (Ollama / LM Studio)** | None (loopback) | `$0` | Offline Ghost Text completion (`Tab`), `@metadata` query/BSL chat, selection editing (`Ctrl+Alt+K`), query self-heal, DLP-scrubbed prompts on localhost |
| **Cloud BYOM Gateway** | Own key or `normahub.cc` | Pay-per-use | Fast **`auto`** latency router (`AutoModelRouter`), NormaHub, OpenAI, Google Gemini, DeepSeek, OpenRouter, custom enterprise proxy + CA PEM + reversible client-side DLP |

---

## What Shipped in `v2.0.0`

- **18 Read-Only Stdio MCP Tools (`1c_*`)**: Strict JSON Schema validation, `Path-Jail` workspace confinement (`MCP_ALLOWED_WORKSPACE_ROOT`), 2 MiB framing caps, and `mcpsheriff` **100/100 (A+)** security score.
- **Managed Forms (`Form.xml` + `.bsl`) Analyzer (`ITS-FORM-001..003`)**: Parses both Configurator XML and 1C:EDT (`http://g5.1c.ru/v8/dt/form`) namespaces, flagging missing `MainTable` on `ManualQuery` lists, direct server calls in `ПриАктивизацииСтроки`, and unused `&НаСервере` form context.
- **SKD (Data Composition Schema) Generator & Inspector**: Builds clean `<DataCompositionSchema>` XML with auto-calculated `<totalField>` metrics and validates joins, curly syntax, and virtual-table parameters (`ДвиженияССубконто`, `ФактическийПериодДействия`, `СрезПоследних`).
- **Module Business Passport + Mermaid**: Extracts exported signatures (including `Асинх`), register write modes, queried metadata tables (across all 1C collections), functional options, `RLS`/`ПравоДоступа` checks, penny-rounding heuristics, and escaped Mermaid diagrams.
- **YAxUnit & Vanessa Automation Test Generators**: Deterministic test suites stripping `Знач`/default parameters cleanly and wrapping transactional writes in `НачатьТранзакцию()` / `Если ТранзакцияАктивна() Тогда ОтменитьТранзакцию()`.
- **3-Way CFE Extension Upgrade Audit**: Audits an entire `.cfe` export directory against new/old vendor configuration releases (`CFE-PRJ-001`, signature drift, `#Вставка`/`#Удаление` collisions) in seconds.
- **Enterprise CI/CD Outputs (SARIF / CodeClimate / JUnit XML)**: Run `toolbox-cli --git-diff --format sarif|codeclimate|junit` to gate PRs on GitHub Code Scanning, GitLab MR widgets, or Jenkins without touching `1С`.
- **Reversible Client-Side DLP (`dlpScrubber`) + Auto-Model Router (`auto`)**: Scrubs `Pwd=`, `HTTPConnection` / `HTTPСоединение` passwords, `mongodb+srv://`/`clickhouse://`/`socks5://` URIs, API keys, Luhn-valid PANs, and optional PII before egress; strips `<think>` blocks prior to local restoration; routes `"auto"` to the fastest healthy catalog model across retries.
- **Configurator 1C & TurboConf Bridge (Sidecar + EPF)**: Global clipboard watcher (`// запрос:`, `// ии:`, `// yaxunit:`, `// аудит`), FastAPI-free stdlib Python daemon (`127.0.0.1:18833`) with ephemeral bearer auth and admin-gated metadata export EPF.
- **Interactive Step-by-Step Master Guide + 14 Native Tier-1 Languages**: 5-step onboarding (`ru`, `en`, `kk`, `be`, `uk`, `uz`, `ky`, `az`, `hy`, `ka`, `ro`, `de`, `pl`, `vi`) in native UTF-8 scripts inside strict nonce CSP (`< 275 KiB` webview budget).

---

## All 18 Local MCP Tools (`@normahub/1c-copilot-mcp`)

| # | Tool Name | Purpose |
|---|---|---|
| 1 | `1c_audit_standards` | AST check for loop queries (`ITS-PERF-001`), locks (`ITS-LOCK-001`), modal calls (`ITS-UI-003`), inline `ПриАктивизацииСтроки` |
| 2 | `1c_build_batch_query` | Batch temporary-table shortage/balance query builder |
| 3 | `1c_inspect_query` | 1C query antipattern & performance linter (`ITS-QUERY-001..008`) |
| 4 | `1c_refactor_query` | Deterministic `LEFT JOIN` to indexed temporary table refactor preserving NULLs and column names |
| 5 | `1c_generate_extension` | CFE extension interceptor generator (`&Вместо`, `&Перед`, `&После`, `&ИзменениеИКонтроль`) |
| 6 | `1c_bsp_search` | Hybrid search over 40 BSP 3.1 APIs + project `CommonModules` |
| 7 | `1c_scan_metadata` | Path-Jailed XML/EDT metadata indexer with kind/query filters & pagination |
| 8 | `1c_generate_bdd_feature` | Vanessa Automation `.feature` Gherkin builder |
| 9 | `1c_analyze_tech_log` | Streaming `rphost_*.log` analyzer (`TLOCK`, `TDEADLOCK`, `EXCP`, slow `DBPOSTGRS`/`DBMSSQL`) + lock graph |
| 10 | `1c_generate_logcfg` | Incident-scoped `logcfg.xml` configuration generator |
| 11 | `1c_review_git_diff` | Git diff ITS reviewer outputting text, **SARIF 2.1.0**, **CodeClimate JSON**, or **JUnit XML** |
| 12 | `1c_inspect_skd` | Data Composition Schema (`DataCompositionSchema`) XML validator |
| 13 | `1c_generate_skd` | Generates valid SKD XML schemas from 1C queries |
| 14 | `1c_inspect_managed_form` | Configurator/EDT `Form.xml` + form BSL analyzer (`ITS-FORM-001..003`) |
| 15 | `1c_analyze_cfe_upgrade` | Single-module 2/3-way CFE extension upgrade conflict analyzer |
| 16 | `1c_audit_cfe_project_upgrade` | Full `.cfe` project directory upgrade compatibility checker |
| 17 | `1c_generate_module_passport` | Markdown architecture passport + Mermaid graph + rounding & RLS check |
| 18 | `1c_generate_yaxunit` | YAxUnit `.bsl` unit test module generator with transaction rollback |

---

## Reproducible Local Benchmark (`normahub-1c-bench-2026`)

Measured locally against the packaged stdio MCP server (`bin/mcp-server-1c.js`, Node `v22.23.3`, Linux) across 10 real 1C tasks (ITS loop audit, VT query refactor, batch shortage builder, SKD generation, SKD inspection, EDT Managed Form audit, YAxUnit suite, Module Passport, CFE upgrade drift, and `rphost` Tech Log):

- **Tasks passed:** `10 / 10 (100%)`
- **Total wall-clock time (10 independent spawned MCP processes):** `331.14 ms` (`32.98 ms` mean per invocation)
- **Cloud calls / API cost:** `0` (`$0`, runs offline)

Reproduce anytime:

```bash
npm run build
node benchmarks/normahub-1c-bench-2026/run_benchmark.mjs --mode local-mcp
```

---

## Screenshots

| Guided Onboarding & Local Audit | Cockpit (`@`-Metadata + Auto ITS Fix) |
|---|---|
| ![Master Guide and Auth](docs/media/2.0.0/01-auth-splash.png) | ![Cockpit DX](docs/media/2.0.0/02-cockpit-dx.png) |
| **18-Tool & CFE Catalog** | **Multi-Provider BYOM & Ollama (`$0`)** |
| ![1C Tools Catalog](docs/media/2.0.0/03-tools-catalog.png) | ![Providers Settings](docs/media/2.0.0/04-providers-settings.png) |

---

## Documentation & Governance

- [README на русском (README.ru.md)](README.ru.md)
- [Marketplace & Publishing Guide](MARKETPLACE_GUIDE.md)
- [v2.0.0 Release Notes](docs/releases/v2.0.0.md) · [Changelog](CHANGELOG.md)
- [Security Policy](SECURITY.md) · [LLM Context (`llms.txt`)](llms.txt)

License: **MIT** · Copyright © 2026 NormaHub Engineering Team.
