# Security Policy & Vulnerability Reporting

Supported stable release: **2.0.0** (`normahub.1c-copilot` VS Code / Open VSX extension & `@normahub/1c-copilot-mcp` stdio MCP server).

Report security issues via [GitHub Private Vulnerability Reporting](https://github.com/normahubcc/1c-bsl-ai-copilot/security/advisories/new). If private advisories are unavailable, open an Issue requesting a private security channel **without** posting API keys, client BSL code, metadata exports, or exploit details.

## Security Boundaries in v2.0.0

- **Isolated credential storage**: Provider keys and Sidecar tokens are stored in VS Code `SecretStorage` scoped per origin (`normahub1c.apiKey`, `normahub1c.providerKey.<origin>`, `normahub1c.sidecarToken`). Keys matching `nr_hub_*` are never attached to non-Norma endpoints or plain public HTTP.
- **Reversible client-side DLP (`normahub1c.dlpEnabled`)**: Masks passwords (`Pwd=`, `HTTPConnection` / `HTTPСоединение` EN/RU, URLs including `postgres://`, `mongodb+srv://`, `clickhouse://`, `socks5://`), API tokens (`nr_hub_*`, `sk-*`, `AIza*`, `ghp_*`, `github_pat_*`, `glpat-*`, `ovsxat_*`), Luhn-validated PAN card numbers, INN/SNILS/phone/email PII (when `dlpRedactPii` is enabled), and strips `<think>` blocks prior to restoring placeholders locally.
- **Strict Path-Jail & Read-Only MCP**: All **18 local stdio MCP tools** declare `readOnlyHint: true, destructiveHint: false, openWorldHint: false`, validate inputs via strict schemas, enforce `assertAllowedMcpPath` + 2 MiB framing caps, and never execute arbitrary AI-generated BSL.
- **Loopback Sidecar (`127.0.0.1:18833`)**: Enforces ephemeral bearer auth (`SIDECAR_REQUIRE_AUTH=1`), Origin checks (`Vary: Origin`), DNS-rebinding SSRF protection, and `Content-Type: application/json` validation.
- **Zero-trust Signed Runner**: Operator signed query runner accepts only pinned Ed25519 SPKI keys against isolated query fixtures — never point destructive checks at production 1C databases.
