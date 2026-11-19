"""Qualify a local VSIX upgrade using a new persistent IDE profile and synthetic secrets."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def identity(artifact):
    with zipfile.ZipFile(artifact) as archive:
        package = json.loads(archive.read('extension/package.json'))
        assert package['publisher'] == 'normahub' and package['name'] == '1c-bsl-ai-copilot'
        return package['version'], hashlib.sha256(archive.read('extension/dist/extension.js')).hexdigest()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--flavor', choices=['vscode', 'cursor'], required=True)
    parser.add_argument('--previous-vsix', type=Path, required=True)
    parser.add_argument('--vsix', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--no-sandbox', action='store_true')
    args = parser.parse_args()
    if not os.environ.get('DISPLAY'):
        parser.error('Use native_display/run_private.py to supply a private DISPLAY')
    for artifact in [args.previous_vsix, args.vsix]:
        if not artifact.is_file():
            parser.error('Both explicit VSIX artifacts must exist')
    binary = shutil.which('code' if args.flavor == 'vscode' else 'cursor')
    if not binary:
        parser.error('The selected IDE must be installed')
    # Track the application itself. Cursor's CLI may exit before the GUI shuts
    # down, leaving a second launch attached to the old, quitting instance.
    executable = Path(binary).resolve().parents[1] / ('code' if args.flavor == 'vscode' else 'cursor')
    if not executable.is_file() or not os.access(executable, os.X_OK):
        parser.error('A local IDE application executable is required')
    out = args.output.resolve()
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    companion = out / 'companion'
    companion.mkdir()
    (companion / 'package.json').write_text(json.dumps(dict(name='upgrade-boundary', publisher='copilot',
        version='0.0.1', engines=dict(vscode='^1.85.0'), main='./main.cjs', activationEvents=['*'])))
    workspace = out / 'workspace'
    (workspace / '.vscode').mkdir(parents=True)
    (workspace / 'Module.bsl').write_text('// own upgrade fixture\nПроцедура Т()\nКонецПроцедуры')
    (workspace / '.vscode/settings.json').write_text(json.dumps({'normahub1c.enableInlineCompletion': False,
        'workbench.startupEditor': 'none', 'extensions.autoUpdate': False, 'extensions.autoCheckUpdates': False}))
    keep = {'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'DISPLAY', 'XDG_RUNTIME_DIR',
            'XDG_SESSION_TYPE', 'ELECTRON_OZONE_PLATFORM_HINT'}
    env = {key: value for key, value in os.environ.items() if key in keep}
    profile = ['--user-data-dir', str(out / 'profile'), '--extensions-dir', str(out / 'extensions')]
    summaries = []
    for phase, artifact in [('seed', args.previous_vsix.resolve()), ('verify', args.vsix.resolve())]:
        version, bundle_hash = identity(artifact)
        install = subprocess.run([binary, *profile, '--install-extension', str(artifact), '--force'],
            env=env, capture_output=True, text=True, timeout=90)
        (out / (phase + '-install.log')).write_text(install.stdout + install.stderr)
        install.check_returncode()
        options = dict(root=str(ROOT), out=str(out), phase=phase, version=version, bundleHash=bundle_hash)
        script = (
            'exports.activate=()=>{require(' + json.dumps(str(ROOT / 'tests/live_normahub/captureAdapter.cjs'))
            + ').install();setTimeout(async()=>{try{await require('
            + json.dumps(str(ROOT / 'tests/upgrade_workflows_ide.cjs')) + ').run(' + json.dumps(options)
            + ');}catch(error){require("node:fs").writeFileSync('
            + json.dumps(str(out / (phase + '-failure.json')))
            + ',JSON.stringify({error:String(error.stack||error)}));}finally{await require("vscode")'
            + '.commands.executeCommand("workbench.action.quit");}},1000);};'
        )
        (companion / 'main.cjs').write_text(script)
        command = [str(executable), *profile, '--new-window', '--skip-welcome', '--skip-release-notes',
            '--disable-updates', '--disable-telemetry', '--disable-workspace-trust', '--disable-gpu',
            '--password-store=basic', '--extensionDevelopmentPath=' + str(companion), str(workspace)]
        if args.no_sandbox:
            command.append('--no-sandbox')
        with (out / (phase + '-launch.log')).open('w') as log:
            process = subprocess.Popen(command, env=env, stdout=log, stderr=log, start_new_session=True)
            try:
                deadline = time.monotonic() + 120
                result_path = out / (phase + '-result.json')
                failure_path = out / (phase + '-failure.json')
                while not result_path.exists() and not failure_path.exists() and time.monotonic() < deadline:
                    if process.poll() is not None:
                        break
                    time.sleep(0.1)
                # Cursor can leave its onboarding window open after the companion finishes.
                # Storage assertions, not application shutdown, are the subject of this test.
                if result_path.exists():
                    try:
                        process.wait(timeout=8)
                        closed_by = 'normal_quit'
                    except subprocess.TimeoutExpired:
                        closed_by = 'isolated_test_process_group_sigterm_after_result'
                else:
                    raise RuntimeError('No completed upgrade evidence; inspect the isolated failure/profile logs')
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGTERM)
                    try:
                        process.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait(timeout=8)
        # Some IDE builds return exit 0 even if extension code throws. Require fresh evidence.
        evidence = json.loads((out / (phase + '-result.json')).read_text())
        assert evidence['completed'] and evidence['extensionVersion'] == version
        evidence['profileClosure'] = closed_by
        summaries.append(evidence)
        print(json.dumps(dict(flavor=args.flavor, phase=phase, version=version, passed=True)), flush=True)
    (out / 'summary.json').write_text(json.dumps(summaries, indent=2))


if __name__ == '__main__':
    main()
