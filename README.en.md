# 1C Copilot: 18 Local MCP Tools and AI Assistant for 1C:Enterprise / BSL

[![CI](https://github.com/Normahub/1c-bsl-ai-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Normahub/1c-bsl-ai-copilot/actions/workflows/ci.yml)
[![Release v2.0.1](https://img.shields.io/github/v/release/Normahub/1c-bsl-ai-copilot?label=Release)](https://github.com/Normahub/1c-bsl-ai-copilot/releases/tag/v2.0.1)
[![npm @normahub/1c-copilot-mcp](https://img.shields.io/npm/v/@normahub/1c-copilot-mcp?label=mcp%20npm)](https://www.npmjs.com/package/@normahub/1c-copilot-mcp)
[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/normahub.1c-copilot.svg)](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot)
[![Open VSX](https://img.shields.io/open-vsx/v/normahub/1c-copilot?label=Open%20VSX)](https://open-vsx.org/extension/normahub/1c-copilot)
[![Glama MCP Server](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot/badge)](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Русская версия документации (README.md)](README.md) · [MCP Standalone Package](packages/mcp/README.md) · [Benchmark Suite](benchmarks/normahub-1c-bench-2026/README.md) · [Security Policy](SECURITY.md)

**AST-backed BSL static analysis, 18 local stdio MCP tools, reversible client-side DLP, Configurator/EDT integration, and local Ollama or BYOM AI coding for 1C:Enterprise 8.3 and OneScript (MIT).**

Runs locally in **VS Code**, **Cursor**, **Windsurf**, **Claude Code**, **Cline**, and **Roo Code** in **zero-key offline mode** with no registration required.

![1C Copilot v2.0.0 workflow: @metadata autocomplete, query synthesis, and instant ITS audit fix](docs/media/2.0.0/demo-20s.gif)

---

## Quick Start

### 1. Standalone MCP Server (Claude Code, Cursor, Windsurf, Cline, Roo Code)

```bash
npx -y @normahub/1c-copilot-mcp@2.0.1
```

Add to `.mcp.json` / `mcp_config.json`:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "npx",
      "args": ["-y", "@normahub/1c-copilot-mcp@2.0.1"],
      "env": {
        "MCP_ALLOWED_WORKSPACE_ROOT": "/path/to/your/1c-export"
      }
    }
  }
}
```

[Generate a configuration for Claude Code, Cursor, Windsurf, or Zed](packages/mcp/README.md#generate-a-client-configuration-from-the-source-checkout).

Glama listing: [normahubcc/1c-bsl-ai-copilot](https://glama.ai/mcp/servers/normahubcc/1c-bsl-ai-copilot) (18-tool index and [MCP Inspector](https://glama.ai/mcp/inspector)).

### 2. Full IDE Extension (VS Code / Cursor / Windsurf / Trae / Kiro)

- **VS Code Marketplace:** `normahub.1c-copilot` ([extension page](https://marketplace.visualstudio.com/items?itemName=normahub.1c-copilot))
- **Open VSX Registry:** `normahub.1c-copilot` ([Open VSX page](https://open-vsx.org/extension/normahub/1c-copilot))
- **GitHub Releases (`.vsix`, `NormaHubCopilot.epf`, `normahub-sidecar-win-x64.exe` + `SHA256SUMS`):**

```bash
code --install-extension 1c-copilot-2.0.1.vsix
# or in Cursor:
cursor --install-extension 1c-copilot-2.0.1.vsix
```

### 3. Three Modes of Operation

| Mode | API Key | Cost | Capabilities |
|---|---|---|---|
| **Offline Local Core** | None | Local (no API billing) | All **18 MCP tools**, AST ITS linting, Managed Forms `Form.xml`, SKD builder/audit, CFE 3-way diff, YAxUnit & Vanessa BDD, Module Passport, Tech Log `rphost` analyzer, SARIF/CodeClimate/JUnit CI |
| **Local AI (Ollama / LM Studio)** | None (loopback) | Local (loopback) | Offline Ghost Text completion (`Tab`), `@metadata` query/BSL chat, selection editing (`Ctrl+Alt+K`), query self-heal, DLP-scrubbed prompts on localhost |
| **Cloud BYOM Gateway** | Own key or `normahub.cc` | Provider billing | Fast **`auto`** latency router (`AutoModelRouter`), NormaHub, OpenAI, Google Gemini, DeepSeek, OpenRouter, custom enterprise proxy + CA PEM + reversible client-side DLP |

---

## Capabilities

### Static Analysis, Managed Forms, and SKD

The managed forms analyzer (`ITS-FORM-001..003`) inspects `Form.xml` and form `.bsl` modules across Configurator XML and `1C:EDT` (`http://g5.1c.ru/v8/dt/form`) namespaces, flagging missing `MainTable` on `ManualQuery` lists, direct server calls in `ПриАктивизацииСтроки`, and unused `&НаСервере` context. SKD tooling (`1c_generate_skd`, `1c_inspect_skd`) builds `<DataCompositionSchema>` XML with calculated `<totalField>` metrics and checks joins, curly syntax, and virtual-table parameters (`ДвиженияССубконто`, `ФактическийПериодДействия`, `СрезПоследних`). The module business passport extracts exported `Асинх` signatures, register write modes, queried metadata tables, functional options, `RLS`/`ПравоДоступа` checks, penny-rounding heuristics, and escaped Mermaid diagrams.

### CFE Upgrade Audit, Testing, and CI/CD

A 3-way `.cfe` extension audit (`1c_audit_cfe_project_upgrade`) diffs exported extension directories against vendor configuration releases for missing objects (`CFE-PRJ-001`), signature drift, and `#Вставка`/`#Удаление` collisions. Deterministic generators build YAxUnit `.bsl` modules and Vanessa Automation `.feature` suites while stripping `Знач`/default parameters and wrapping transactional writes in `НачатьТранзакцию()` and `Если ТранзакцияАктивна() Тогда ОтменитьТранзакцию()`. CI pipelines can emit SARIF 2.1.0, GitLab CodeClimate, or JUnit XML via `toolbox-cli --git-diff --format sarif|codeclimate|junit` without a running `1С` instance.

### MCP Server, Reversible DLP, and Sidecar Bridge

The standalone server exposes 18 read-only stdio MCP tools (`1c_*`) with JSON Schema validation, `Path-Jail` workspace confinement (`MCP_ALLOWED_WORKSPACE_ROOT`), 2 MiB framing caps, and a `100/100 (A+)` score in [`mcpsheriff`](https://github.com/Normahub/mcpsheriff). Reversible client-side DLP (`dlpScrubber`) masks `Pwd=`, `HTTPConnection` / `HTTPСоединение` credentials, `mongodb+srv://`, `clickhouse://`, and `socks5://` URIs, API keys, Luhn-valid PANs, and optional PII before egress, stripping `<think>` blocks prior to local restoration, while `AutoModelRouter` routes `"auto"` across healthy models. A local Sidecar (`127.0.0.1:18833`, also shipped standalone as `normahub-sidecar-win-x64.exe`) with ephemeral bearer auth bridges Configurator 1C and TurboConf (8 hotkeys) via clipboard markers (`// запрос:`, `// ии:`, `// yaxunit:`, `// аудит`) and a prebuilt [`NormaHubCopilot.epf`](epf/README.md) with admin-gated metadata export, alongside a 5-step onboarding UI in 14 UTF-8 Tier-1 languages (`ru`, `en`, `kk`, `be`, `uk`, `uz`, `ky`, `az`, `hy`, `ka`, `ro`, `de`, `pl`, `vi`) inside strict nonce CSP (`< 275 KiB` webview budget).

---

## All 18 Local MCP Tools (`@normahub/1c-copilot-mcp`)

| # | Tool Name | Purpose |
|---|---|---|
| 1 | `1c_audit_standards` | AST check for `ITS-PERF-001/003`, `ITS-LOCK-001`, `ITS-TXN-001`, `ITS-SEC-001/002`, `ITS-ERR-001`, `ITS-CS-001`, `ITS-UI-003`, inline `ПриАктивизацииСтроки` |
| 2 | `1c_build_batch_query` | Batch temporary-table shortage/balance query builder |
| 3 | `1c_inspect_query` | 1C query antipattern & performance linter (`ITS-QUERY-001..009`) |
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
- **Total wall-clock time (10 independent spawned MCP processes):** `407.88 ms` (`40.6 ms` mean per invocation)
- **Cloud calls / API cost:** `0` (offline)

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
| **18-Tool & CFE Catalog** | **Multi-Provider BYOM & Ollama** |
| ![1C Tools Catalog](docs/media/2.0.0/03-tools-catalog.png) | ![Providers Settings](docs/media/2.0.0/04-providers-settings.png) |

---

## Limitations & Non-Goals

- Static analyzers (`ITS`, `SKD`, `Form.xml`) inspect BSL ASTs and exported XML/EDT files without executing the 1C runtime; actual DBMS query plans and runtime RLS behavior still require testing against a live infobase.
- Configurator Bridge (`sidecar/` clipboard markers and metadata export EPF) targets a local Windows `1C:Enterprise` client with UI Automation; Linux and macOS workflows cover exported XML/EDT trees, standalone MCP tools, and CI diffs.
- Client-side DLP (`dlpScrubber`) redacts known credential strings, DB URIs, and secret patterns before prompts leave the IDE, but it is a best-effort mask rather than a network perimeter control; keep restricted codebases in offline zero-key mode or local Ollama.
- `.cfe` upgrade checks operate on exported XML or EDT source directories rather than binary `.cf` / `.cfe` container files directly.

---

## Documentation & Governance

- [README на русском (README.md)](README.md)
- [Marketplace & Publishing Guide](docs/publishing-guide.md)
- [v2.0.1 Release Notes](docs/releases/v2.0.1.md) · [Changelog](CHANGELOG.md)
- [Security Policy](SECURITY.md) · [LLM Context (`llms.txt`)](llms.txt)

License: **MIT** · Copyright © 2026 NormaHub Engineering Team.
