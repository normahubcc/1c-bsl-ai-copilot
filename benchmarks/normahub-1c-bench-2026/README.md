# normahub-1c-bench-2026

Reproducible 10-task engineering suite evaluating **1C Copilot v2.0.0** over real JSON-RPC (`bin/mcp-server-1c.js` stdio transport).

## Run locally (zero API key required)

```bash
npm run build
node benchmarks/normahub-1c-bench-2026/run_benchmark.mjs --mode local-mcp
```

## Verified Local Deterministic Baseline (`v2.0.0`, `linux`, Node `v22.23.3`)

Output saved in [`results/local-mcp-verified.json`](results/local-mcp-verified.json):

| Task | Tool | Category | Status | Mean Process Latency |
|---|---|---|---|---|
| `bench-01-its-perf-loop` | `1c_audit_standards` | ITS Static Analysis | Pass | `32.01 ms` |
| `bench-02-query-vt-refactor` | `1c_refactor_query` | Query Optimization | Pass | `31.62 ms` |
| `bench-03-batch-deficit` | `1c_build_batch_query` | BSL Query Generation | Pass | `31.71 ms` |
| `bench-04-skd-generate` | `1c_generate_skd` | DCS / SKD XML | Pass | `31.14 ms` |
| `bench-05-skd-inspect` | `1c_inspect_skd` | DCS / SKD Audit | Pass | `36.17 ms` |
| `bench-06-managed-form-audit` | `1c_inspect_managed_form` | Managed Forms & Client-Server | Pass | `34.03 ms` |
| `bench-07-yaxunit-test` | `1c_generate_yaxunit` | Automated Testing | Pass | `32.08 ms` |
| `bench-08-module-passport` | `1c_generate_module_passport` | Architecture Documentation | Pass | `35.35 ms` |
| `bench-09-cfe-upgrade` | `1c_analyze_cfe_upgrade` | CFE Extension Migration | Pass | `32.01 ms` |
| `bench-10-techlog-diagnosis` | `1c_analyze_tech_log` | High-Load Diagnostics | Pass | `33.66 ms` |

- **Pass rate:** `10 / 10 (100%)`
- **Total wall time across 10 spawned stdio MCP processes:** `331.14 ms` (`32.98 ms` mean per process including cold Node startup + JSON-RPC `initialize` + `tools/call`)
- **Cloud API calls / API key required:** `0` (`$0` cost, offline safe)

## Comparing with Ollama ($0) or Cloud Models

For generative BSL authoring (`Query -> AI -> ITS post-check`), pair `normahub-1c-bench-2026` local MCP validators with local **Ollama** (`$0`) or BYOM cloud gateways (using client-side reversible DLP enabled by default). Live model response latency depends on your chosen model and network path; deterministic verification runs offline locally at ~33 ms/call.
