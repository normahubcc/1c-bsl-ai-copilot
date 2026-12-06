# 1C BSL AI Copilot: local MCP tools 2.0.0

Thirteen local tools over stdio for 1C:Enterprise BSL. No NormaHub API key or cloud inference is required. Node.js 18+ is required.

**Prepared package, not a publication claim.** The proposed npm scope `@normahub` and registry namespace must be confirmed by the release owner before publication. Until then install the reviewed local `.tgz` or use the server shipped in the VSIX. Registry metadata is a submission draft.

## Install the reviewed tarball

```bash
npm install --ignore-scripts /absolute/path/normahub-1c-bsl-ai-copilot-mcp-2.0.0.tgz
node node_modules/@normahub/1c-bsl-ai-copilot-mcp/bin/mcp-server-1c.js
```

For an MCP client, use an absolute script path:

```json
{
  "mcpServers": {
    "1c-copilot": {
      "command": "node",
      "args": ["<absolute install path>/node_modules/@normahub/1c-bsl-ai-copilot-mcp/bin/mcp-server-1c.js"]
    }
  }
}
```

Tools: `1c_scan_metadata`, `1c_audit_standards`, `1c_build_batch_query`, `1c_inspect_query`, `1c_refactor_query`, `1c_inspect_skd`, `1c_generate_extension`, `1c_analyze_cfe_upgrade`, `1c_bsp_search`, `1c_generate_bdd_feature`, `1c_analyze_tech_log`, `1c_generate_logcfg`, `1c_review_git_diff`.

The scanner reads an explicitly supplied local workspace path; only expose project directories you are authorized to use. No arbitrary BSL execution is implemented. Local templates and lexical findings are unverified: query inspection reports `syntaxChecked: false`; Vanessa output is a draft. Refactoring supports a limited SELECT shape and can return unchanged input with a reason. Clients must preserve that refusal.

No server-side tenant, sandbox, approval, full ERP validation or cloud model is provided. The local process has the filesystem permissions granted by its host. Keep credentials and customer code out of public bug reports.

Source/license/support: https://github.com/normahubcc/1c-bsl-ai-copilot . MIT. Use a minimal anonymized example and include client/Node/package versions when reporting errors.
