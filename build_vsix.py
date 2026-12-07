#!/usr/bin/env python3
"""
1C BSL AI Copilot VSIX Packager:
Constructs a valid Open Packaging Convention (OPC) .vsix archive
for installation in VS Code, Cursor, Windsurf and publishing to Open-VSX / Marketplace.
"""

import json
import os
import sys
import zipfile
from xml.sax.saxutils import escape

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

def build_vsix():
    print(f"Building 1C Copilot VSIX from {BASE_DIR}...")
    pkg_path = os.path.join(BASE_DIR, "package.json")
    with open(pkg_path, "r", encoding="utf-8") as f:
        pkg = json.load(f)

    name = pkg.get("name", "1c-copilot")
    version = pkg.get("version", "0.1.0")
    publisher = pkg.get("publisher", "normahub")
    output_vsix = os.path.join(BASE_DIR, f"{name}-{version}.vsix")
    with open(os.path.join(BASE_DIR, "package.nls.json"), "r", encoding="utf-8") as source:
        default_messages = json.load(source)
    def manifest_text(value):
        if value.startswith("%") and value.endswith("%"):
            return default_messages[value[1:-1]]
        return value
    display_name = escape(manifest_text(pkg.get("displayName", "1C Copilot (BSL, AI & MCP) — NormaHub")))
    description = escape(manifest_text(pkg.get("description", "")))
    categories = ",".join(pkg.get("categories", ["AI"]))
    tags = ",".join(pkg.get("keywords", ["1c", "bsl", "normahub", "cursor"]))
    engine_version = escape(manifest_text(str((pkg.get("engines") or {}).get("vscode", "^1.85.0"))))
    banner_color = escape(manifest_text(str((pkg.get("galleryBanner") or {}).get("color", "#16151C"))))
    prerelease_property = '<Property Id="Microsoft.VisualStudio.Code.PreRelease" Value="true"/>' if pkg.get("preview", False) else ""

    nls_files = sorted(
        (name, f"extension/{name}")
        for name in os.listdir(BASE_DIR)
        if name == "package.nls.json" or (name.startswith("package.nls.") and name.endswith(".json"))
    )
    locales_dir = os.path.join(BASE_DIR, "locales")
    locale_json_files = sorted(
        (os.path.join("locales", name), f"extension/locales/{name}")
        for name in (os.listdir(locales_dir) if os.path.isdir(locales_dir) else [])
        if name.endswith(".json")
    )
    localized_languages = ",".join(
        sorted(
            "en" if name == "package.nls.json" else name.removeprefix("package.nls.").removesuffix(".json")
            for name, _ in nls_files
        )
    )

    content_types_xml = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".css" ContentType="text/css"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".bsl" ContentType="text/plain"/>
  <Default Extension=".os" ContentType="text/plain"/>
  <Default Extension=".py" ContentType="text/plain"/>
  <Default Extension=".xml" ContentType="text/xml"/>
  <Default Extension=".epf" ContentType="application/octet-stream"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
  <Override PartName="/extension/LICENSE" ContentType="text/plain"/>
</Types>
"""

    vsix_manifest_xml = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Id="{name}" Version="{version}" Publisher="{publisher}"/>
    <DisplayName>{display_name}</DisplayName>
    <Description>{description}</Description>
    <Icon>extension/icon.png</Icon>
    <Categories>{categories}</Categories>
    <Tags>{tags}</Tags>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine_version}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/>
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="{localized_languages}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="{banner_color}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="dark"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Home" Value="https://normahub.cc"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="https://github.com/Normahub/1c-bsl-ai-copilot/issues"/>
      {prerelease_property}
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
"""

    files_to_pack = [
        ("package.json", "extension/package.json"),
        *nls_files,
        *locale_json_files,
        ("dist/extension.js", "extension/dist/extension.js"),
        ("dist/webview.css", "extension/dist/webview.css"),
        ("dist/webview-static.min.js", "extension/dist/webview-static.min.js"),
        ("dist/mcp-server.js", "extension/dist/mcp-server.js"),
        ("dist/toolbox-cli.js", "extension/dist/toolbox-cli.js"),
        ("dist/runner-cli.js", "extension/dist/runner-cli.js"),
        ("dist/verification-cli.js", "extension/dist/verification-cli.js"),
        ("bin/mcp-server-1c.js", "extension/bin/mcp-server-1c.js"),
        ("README.md", "extension/README.md"),
        ("CHANGELOG.md", "extension/CHANGELOG.md"),
        ("LICENSE", "extension/LICENSE"),
        ("icon.png", "extension/icon.png"),
        ("media/1c-icon.svg", "extension/media/1c-icon.svg"),
        ("media/normahub-logo.png", "extension/media/normahub-logo.png"),
        ("media/norma-logo-64.png", "extension/media/norma-logo-64.png"),
        ("media/walkthrough-local.md", "extension/media/walkthrough-local.md"),
        ("media/walkthrough-metadata.md", "extension/media/walkthrough-metadata.md"),
        ("media/walkthrough-connect.md", "extension/media/walkthrough-connect.md"),
        ("language-configuration.json", "extension/language-configuration.json"),
        ("syntaxes/bsl.tmLanguage.json", "extension/syntaxes/bsl.tmLanguage.json"),
        ("epf/NormaHubCopilot.epf", "extension/epf/NormaHubCopilot.epf"),
        ("epf/NormaHubCopilot_Module.bsl", "extension/epf/NormaHubCopilot_Module.bsl"),
        ("epf/NormaHubCopilot_Form.bsl", "extension/epf/NormaHubCopilot_Form.bsl"),
        ("epf/README.md", "extension/epf/README.md"),
        ("epf/xml/NormaHubCopilot.xml", "extension/epf/xml/NormaHubCopilot.xml"),
        ("epf/xml/NormaHubCopilot/Ext/ObjectModule.bsl", "extension/epf/xml/NormaHubCopilot/Ext/ObjectModule.bsl"),
        ("epf/xml/NormaHubCopilot/Forms/Форма.xml", "extension/epf/xml/NormaHubCopilot/Forms/Форма.xml"),
        ("epf/xml/NormaHubCopilot/Forms/Форма/Ext/Form.xml", "extension/epf/xml/NormaHubCopilot/Forms/Форма/Ext/Form.xml"),
        ("epf/xml/NormaHubCopilot/Forms/Форма/Ext/Form/Module.bsl", "extension/epf/xml/NormaHubCopilot/Forms/Форма/Ext/Form/Module.bsl"),
        ("turboconf/normahub_copilot.os", "extension/turboconf/normahub_copilot.os"),
        ("turboconf/README.md", "extension/turboconf/README.md"),
        ("sidecar/core.py", "extension/sidecar/core.py"),
        ("sidecar/server.py", "extension/sidecar/server.py"),
        ("sidecar/config.py", "extension/sidecar/config.py"),
        ("sidecar/main.py", "extension/sidecar/main.py"),
        ("sidecar/clipboard_watcher.py", "extension/sidecar/clipboard_watcher.py"),
        ("sidecar/__init__.py", "extension/sidecar/__init__.py")
    ]

    for src, _ in files_to_pack:
        p = os.path.join(BASE_DIR, src)
        if not os.path.exists(p):
            print(f"Error: Required file missing: {p}", file=sys.stderr)
            sys.exit(1)

    # Stable ordering, timestamps and permissions yield identical bytes across CI/local builds.
    with zipfile.ZipFile(output_vsix, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        contents = {"[Content_Types].xml": content_types_xml.encode(), "extension.vsixmanifest": vsix_manifest_xml.encode()}
        for src, arcname in files_to_pack:
            with open(os.path.join(BASE_DIR, src), "rb") as source:
                contents[arcname] = source.read()
        for arcname, data in sorted(contents.items()):
            info = zipfile.ZipInfo(arcname, date_time=(2000, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            zf.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)

    size_kb = round(os.path.getsize(output_vsix) / 1024, 1)
    print(f"✓ VSIX package successfully built: {output_vsix} ({size_kb} KB)")
    print("\nInstall via Cursor:")
    print(f"  cursor --install-extension {output_vsix}")
    print("\nInstall via VS Code:")
    print(f"  code --install-extension {output_vsix}")

if __name__ == "__main__":
    build_vsix()
