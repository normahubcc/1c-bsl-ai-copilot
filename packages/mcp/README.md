# 1C Copilot (BSL, AI & MCP): local MCP tools 0.1.0

Eighteen local read-only tools over stdio for 1C:Enterprise BSL (`@normahub/1c-copilot-mcp`). No API key or cloud inference is required. Node.js 18+ is required.

> Pre-publication release candidate note: publish `@normahub/1c-copilot-mcp` from a reviewed tag (or install the verified tarball shipped alongside the GitHub release) once registry ownership is confirmed.

## Install from npm or local tarball

```bash
npm install -g @normahub/1c-copilot-mcp
# or install from the reviewed release tarball:
npm install --ignore-scripts /absolute/path/normahub-1c-copilot-mcp-0.1.0.tgz
node node_modules/@normahub/1c-copilot-mcp/bin/mcp-server-1c.js
```

MCP client configuration example:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "node",
      "args": ["<absolute install path>/node_modules/@normahub/1c-copilot-mcp/bin/mcp-server-1c.js"]
    }
  }
}
```

Tools: `1c_scan_metadata`, `1c_audit_standards`, `1c_build_batch_query`, `1c_inspect_query`, `1c_refactor_query`, `1c_inspect_skd`, `1c_generate_skd`, `1c_inspect_managed_form`, `1c_generate_extension`, `1c_analyze_cfe_upgrade`, `1c_audit_cfe_project_upgrade`, `1c_generate_module_passport`, `1c_generate_yaxunit`, `1c_bsp_search`, `1c_generate_bdd_feature`, `1c_analyze_tech_log`, `1c_generate_logcfg`, `1c_review_git_diff`.

The scanner reads only paths inside the workspace boundary (Path-Jail + `.normahubignore`), handles Cyrillic paths and CRLF files, and executes no arbitrary BSL. Query inspection sets `syntaxChecked: false` and Vanessa features are editable drafts.

Source/license/support: [normahubcc/1c-bsl-ai-copilot](https://github.com/normahubcc/1c-bsl-ai-copilot) · MIT License.
