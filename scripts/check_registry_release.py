#!/usr/bin/env python3
"""Read-only publication preflight. An existing version is reusable only with identical payload."""
import gzip
import io
import json
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

MAX_RESPONSE_BYTES = 20 * 1024 * 1024


def fetch(url, payload=None):
    headers = {"User-Agent": "1c-copilot-release-preflight/1.1", "Accept": "application/json;api-version=7.2-preview.1"}
    if payload is not None:
        payload = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(urllib.request.Request(url, data=payload, headers=headers), timeout=30) as response:
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise ValueError("Registry response exceeds 20 MiB")
        if response.headers.get("Content-Encoding", "").strip().lower() == "gzip":
            with gzip.GzipFile(fileobj=io.BytesIO(body)) as gz:
                body = gz.read(MAX_RESPONSE_BYTES + 1)
            if len(body) > MAX_RESPONSE_BYTES:
                raise ValueError("Registry response exceeds 20 MiB")
        return body


def package_payload(body):
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        if len(archive.namelist()) != len(set(archive.namelist())):
            raise ValueError("Duplicate VSIX members")
        return {name: archive.read(name) for name in archive.namelist() if name.startswith("extension/") and not name.endswith("/")}


def main():
    registry, artifact = sys.argv[1:]
    local = package_payload(Path(artifact).read_bytes())
    package = json.loads(local["extension/package.json"])
    publisher, name, version = (package[key] for key in ("publisher", "name", "version"))
    download = None
    if registry == "openvsx":
        try:
            record = json.loads(fetch(f"https://open-vsx.org/api/{publisher}/{name}/{version}"))
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            error.close()
        else:
            if record.get("version") != version or not record.get("files", {}).get("download"):
                raise ValueError("Unexpected Open VSX response")
            if bool(record.get("preRelease", False)) != bool(package.get("preview", False)):
                raise ValueError("Existing Open VSX version uses another release channel")
            download = record["files"]["download"]
    elif registry == "marketplace":
        record = json.loads(fetch("https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery", {
            # IncludeVersions | IncludeVersionProperties. Latest-only misses a
            # partially published version once a newer registry version exists.
            "filters": [{"criteria": [{"filterType": 7, "value": f"{publisher}.{name}"}]}], "flags": 17,
        }))
        if not isinstance(record.get("results"), list) or not record["results"]:
            raise ValueError("Unexpected Marketplace response")
        for result in record["results"]:
            if not isinstance(result.get("extensions"), list):
                raise ValueError("Unexpected Marketplace result")
            for extension in result["extensions"]:
                if extension.get("extensionName", "").lower() != name.lower() or extension.get("publisher", {}).get("publisherName", "").lower() != publisher.lower():
                    raise ValueError("Marketplace returned another extension")
                if not isinstance(extension.get("versions"), list):
                    raise ValueError("Marketplace versions missing")
                for entry in extension["versions"]:
                    if entry["version"] != version:
                        continue
                    is_preview = any(p.get("key") == "Microsoft.VisualStudio.Code.PreRelease" and p.get("value") == "true" for p in entry.get("properties", []))
                    if is_preview != bool(package.get("preview", False)):
                        raise ValueError("Existing Marketplace version uses another release channel")
                    download = f"https://marketplace.visualstudio.com/_apis/public/gallery/publishers/{publisher}/vsextensions/{name}/{version}/vspackage"
    else:
        raise ValueError("Select openvsx or marketplace")
    if download:
        if not download.startswith("https://"):
            raise ValueError("Registry returned an insecure package URL")
        if package_payload(fetch(download)) != local:
            raise ValueError("Registry version already exists with different extension payload; refuse overwrite")
    print("published=" + ("true" if download else "false"))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Registry preflight failed: {type(error).__name__}; inspect registry/version access and artifact identity.", file=sys.stderr)
        sys.exit(1)
