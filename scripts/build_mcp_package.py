#!/usr/bin/env python3
"""Stage the standalone MCP package in a new directory; never publish or overwrite."""
import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', required=True, type=Path)
args = parser.parse_args()
out = args.output.resolve()
if out.exists():
    parser.error('Output directory must be new')
package = json.loads((ROOT / 'packages/mcp/package.json').read_text())
assert package['version'] == json.loads((ROOT / 'package.json').read_text())['version']
assert package['version'] == json.loads((ROOT / 'packages/mcp/server.json').read_text())['version']
assert package['version'] == json.loads((ROOT / 'server.json').read_text())['version']
files = {'packages/mcp/package.json': 'package.json', 'packages/mcp/README.md': 'README.md',
         'packages/mcp/server.json': 'server.json', 'LICENSE': 'LICENSE',
         'bin/mcp-server-1c.js': 'bin/mcp-server-1c.js', 'dist/mcp-server.js': 'dist/mcp-server.js'}
assert all((ROOT / src).is_file() for src in files)
out.mkdir(parents=True)
for src, target in files.items():
    dest = out / target
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / src, dest)
(out / 'bin/mcp-server-1c.js').chmod(0o755)
print('Staged MCP package ' + package['version'] + '; npm pack and clean-install QA required before any publication.')
