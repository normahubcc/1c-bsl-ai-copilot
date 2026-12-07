# Engineering Guide: 1C BSL AI Copilot

VS Code and Cursor extension with a shared local BSL/ITS/SKD/CFE toolbox (`src/`), Python Configurator Sidecar (`sidecar/`), and standalone stdio MCP server (`packages/mcp/`, `bin/mcp-server-1c.js`).

## Architecture & Invariants

- Feature-Sliced Design under `src/`: `entities/` (contracts/models), `features/` (domain logic), `shared/` (helpers). Keep core analysis logic free of `vscode` UI imports so IDE, CLI, Sidecar, and MCP reuse one implementation.
- Treat `src/extension.ts` and `src/sidebarProvider.ts` as thin integration adapters.
- Never include API keys, registry tokens, database credentials, proxy passwords, or customer code in source, tests, docs, or process arguments.
- Keep reversible client-side DLP and MCP `Path-Jail` (`MCP_ALLOWED_WORKSPACE_ROOT`) fail-closed.

## Local Verification Commands

```bash
npm run compile
npm run build
npm test
ruff check sidecar/ scripts/
python3 build_vsix.py && python3 tests/release_qa.py
node benchmarks/normahub-1c-bench-2026/run_benchmark.mjs --mode local-mcp
```
