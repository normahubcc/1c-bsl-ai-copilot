# @normahub/1c-copilot-mcp

[![npm](https://img.shields.io/npm/v/@normahub/1c-copilot-mcp?label=%40normahub%2F1c-copilot-mcp)](https://www.npmjs.com/package/@normahub/1c-copilot-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/Normahub/1c-bsl-ai-copilot/blob/main/LICENSE)

**18 read-only local stdio MCP tools for 1C:Enterprise (1С:Предприятие 8.3 / BSL / OneScript / EDT).**
Zero cloud inference. Zero API keys. Zero external dependencies. Runs offline via Node.js >= 18 in **Claude Code**, **Cursor**, **Windsurf**, **Cline**, **Roo Code**, **Trae**, and any MCP client.

## 30-Second Setup (No VS Code Required)

### Claude Code / Claude Desktop / Cline / Roo Code / Cursor

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "npx",
      "args": ["-y", "@normahub/1c-copilot-mcp@2.0.1"],
      "env": {
        "MCP_ALLOWED_WORKSPACE_ROOT": "/absolute/path/to/1c-project"
      }
    }
  }
}
```

Or install globally:

```bash
npm install -g @normahub/1c-copilot-mcp@2.0.1
```

### Generate a client configuration from the source checkout

From the repository root, install dependencies with `npm ci` and build the
toolbox with `npm run build:core`. Then choose a client and the exported 1C
project directory it may access.

```bash
node dist/toolbox-cli.js --print-mcp-config zed --workspace "/path/to/1c export"
```

The command prints JSON to stdout. Merge the `1c-copilot` entry into the
matching section of your client's configuration, preserving any other servers.

| Client argument | Configuration | JSON key |
| --- | --- | --- |
| `claude` | Claude Code project `.mcp.json` | `mcpServers` |
| `cursor` | Cursor project `.cursor/mcp.json` | `mcpServers` |
| `windsurf` | Windsurf `mcp_config.json` | `mcpServers` |
| `zed` | Zed `settings.json` | `context_servers` |

The generator uses the current directory when `--workspace` is omitted and
resolves relative paths from the current directory. It writes the absolute
path to `MCP_ALLOWED_WORKSPACE_ROOT`. Run it on the same operating system as
the client so the output uses the matching launcher and path format.

## 18 Local Tools (`readOnlyHint: true`, `openWorldHint: false`)

1. `1c_audit_standards` — AST-backed ITS check (`ITS-PERF-001/003`, `ITS-LOCK-001`, `ITS-TXN-001`, `ITS-SEC-001/002`, `ITS-ERR-001`, `ITS-CS-001`, `ITS-UI-003`, inline `ПриАктивизацииСтроки`)
2. `1c_build_batch_query` — Batch temporary-table shortage/balance query builder
3. `1c_inspect_query` — 1C query antipattern inspector (`ITS-QUERY-001..009`)
4. `1c_refactor_query` — Safe deterministic `LEFT JOIN` to indexed temporary table refactor
5. `1c_generate_extension` — CFE interceptor generator (`&Вместо`, `&Перед`, `&После`, `&ИзменениеИКонтроль`)
6. `1c_bsp_search` — Hybrid search over BSP 3.1 + project `CommonModules`
7. `1c_scan_metadata` — Path-Jailed XML/EDT metadata indexer with pagination (`Configuration.xml` / `.mdo`)
8. `1c_generate_bdd_feature` — Strict Vanessa Automation `.feature` feature scaffolder
9. `1c_analyze_tech_log` — Streaming 1C Tech Log (`rphost_*.log`: `TLOCK`, `TDEADLOCK`, `EXCP`, slow `DBPOSTGRS`/`DBMSSQL`) + lock graph
10. `1c_generate_logcfg` — Minimal-overhead incident `logcfg.xml` generator
11. `1c_review_git_diff` — Deterministic Git Diff audit with **SARIF 2.1.0**, **GitLab CodeClimate**, and **JUnit XML** reports
12. `1c_inspect_skd` — Data Composition Schema (`DataCompositionSchema` / SKD XML) validator
13. `1c_generate_skd` — Valid SKD XML generator from 1C queries
14. `1c_inspect_managed_form` — `Form.xml` (Configurator & EDT) + form BSL analyzer (`ITS-FORM-001..003`)
15. `1c_analyze_cfe_upgrade` — Module-level 2/3-way CFE extension upgrade conflict analyzer
16. `1c_audit_cfe_project_upgrade` — Whole `.CFE` export folder upgrade audit against vendor release
17. `1c_generate_module_passport` — Markdown business passport + Mermaid dataflow graph + rounding/RLS risks
18. `1c_generate_yaxunit` — Deterministic YAxUnit `.bsl` test suite generator with transaction rollback

Verified with [`mcpsheriff`](https://github.com/Normahub/mcpsheriff): **100/100 (A+)** across handshake, schema hygiene, annotations, and zero poisoning/leak checks.

- Source & VSIX Extension: [github.com/Normahub/1c-bsl-ai-copilot](https://github.com/Normahub/1c-bsl-ai-copilot)
- Official MCP Registry ID: `io.github.normahub/1c-copilot`
