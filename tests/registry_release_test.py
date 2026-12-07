"""Registry recovery refuses payload/channel drift and malformed success responses."""
import contextlib
import gzip
import importlib.util
import io
import json
import sys
import tempfile
import unittest
import urllib.error
import zipfile
from pathlib import Path
from unittest import mock

spec = importlib.util.spec_from_file_location('registry', Path(__file__).resolve().parents[1] / 'scripts/check_registry_release.py')
registry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(registry)


def archive(preview=True, code=b'own bundle'):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        z.writestr('extension/package.json', json.dumps(dict(name='own-copilot', publisher='own', version='1.1.0', preview=preview)))
        z.writestr('extension/dist/extension.js', code)
    return out.getvalue()


class RecoveryTests(unittest.TestCase):
    def run_check(self, target, responses):
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / 'own.vsix'
            package.write_bytes(archive())
            output = io.StringIO()
            with mock.patch.object(sys, 'argv', ['check', target, str(package)]), mock.patch.object(registry, 'fetch', side_effect=responses) as fetch, contextlib.redirect_stdout(output):
                registry.main()
                return output.getvalue(), fetch.call_args_list

    def test_openvsx_absent_and_exact_existing(self):
        missing = urllib.error.HTTPError('https://registry.example', 404, '', {}, io.BytesIO())
        self.assertEqual(self.run_check('openvsx', [missing])[0], 'published=false\n')
        record = json.dumps(dict(version='1.1.0', preRelease=True, files=dict(download='https://registry.example/own.vsix'))).encode()
        self.assertEqual(self.run_check('openvsx', [record, archive()])[0], 'published=true\n')
        for body in (archive(code=b'different'), archive(preview=False)):
            with self.assertRaises(ValueError):
                self.run_check('openvsx', [record, body])

    def test_openvsx_refuses_channel_and_bad_metadata(self):
        for record in ({}, dict(version='1.1.0', preRelease=False, files=dict(download='https://registry.example/own.vsix'))):
            with self.assertRaises(ValueError):
                self.run_check('openvsx', [json.dumps(record).encode()])

    def test_marketplace_all_versions_exact_resume(self):
        entry = dict(version='1.1.0', properties=[dict(key='Microsoft.VisualStudio.Code.PreRelease', value='true')])
        record = dict(results=[dict(extensions=[dict(extensionName='own-copilot', publisher=dict(publisherName='own'), versions=[dict(version='1.2.0'), entry])])])
        result, calls = self.run_check('marketplace', [json.dumps(record).encode(), archive()])
        self.assertEqual(result, 'published=true\n')
        self.assertEqual(calls[0].args[1]['flags'], 17)
        entry['properties'] = []
        with self.assertRaises(ValueError):
            self.run_check('marketplace', [json.dumps(record).encode()])

    def test_marketplace_empty_vs_malformed(self):
        self.assertEqual(self.run_check('marketplace', [b'{"results":[{"extensions":[]}]}'])[0], 'published=false\n')
        for body in [b'{}', b'{"error":"failure"}', b'{"results":[{}]}']:
            with self.assertRaises(ValueError):
                self.run_check('marketplace', [body])

    def test_network_failure_is_not_absence(self):
        for target in ['openvsx', 'marketplace']:
            with self.assertRaises(urllib.error.URLError):
                self.run_check(target, [urllib.error.URLError('test connection failure')])

    def test_fetch_decompresses_gzip_and_caps_size(self):
        payload = archive()
        compressed = gzip.compress(payload)

        class FakeResponse:
            headers = {'Content-Encoding': 'gzip'}

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self, size=-1):
                return compressed if size < 0 else compressed[:size]

        with mock.patch.object(registry.urllib.request, 'urlopen', return_value=FakeResponse()):
            self.assertEqual(registry.fetch('https://registry.example/pkg.vsix'), payload)
            with mock.patch.object(registry, 'MAX_RESPONSE_BYTES', 64):
                with self.assertRaises(ValueError):
                    registry.fetch('https://registry.example/pkg.vsix')


if __name__ == '__main__':
    unittest.main()
