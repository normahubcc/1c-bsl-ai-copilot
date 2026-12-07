#!/usr/bin/env python3
"""Release QA for the VSIX, MCP stdio server and NormaHub-only policy."""

import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent


def fail(message: str) -> None:
    raise AssertionError(message)


def main() -> None:
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    version = package["version"]
    vsix_path = ROOT / f"{package['name']}-{version}.vsix"
    if not vsix_path.is_file():
        fail(f"release VSIX missing: {vsix_path.name}")

    # Multi-file version and release note parity
    ver_ts = (ROOT / "src" / "shared" / "config" / "version.ts").read_text(encoding="utf-8")
    ver_ts_match = re.search(r"EXTENSION_VERSION\s*=\s*['\"]([^'\"]+)['\"]", ver_ts)
    if not ver_ts_match or ver_ts_match.group(1) != version:
        fail(f"src/shared/config/version.ts EXTENSION_VERSION differs from package.json {version}")
    mcp_pkg = json.loads((ROOT / "packages" / "mcp" / "package.json").read_text(encoding="utf-8"))
    if mcp_pkg.get("version") != version:
        fail(f"packages/mcp/package.json version {mcp_pkg.get('version')} differs from {version}")
    cff_text = (ROOT / "CITATION.cff").read_text(encoding="utf-8")
    cff_match = re.search(r"^version:\s*([^\s#]+)", cff_text, re.MULTILINE)
    if not cff_match or cff_match.group(1) != version:
        fail(f"CITATION.cff version differs from {version}")
    sidecar_init = (ROOT / "sidecar" / "__init__.py").read_text(encoding="utf-8")
    sidecar_match = re.search(r'SIDECAR_VERSION\s*=\s*"([^"]+)"', sidecar_init)
    if not sidecar_match or sidecar_match.group(1) != version:
        fail(f"sidecar/__init__.py SIDECAR_VERSION differs from {version}")
    sidecar_py = (ROOT / "sidecar" / "server.py").read_text(encoding="utf-8")
    if "SIDECAR_VERSION" not in sidecar_py:
        fail("sidecar/server.py /health must reference SIDECAR_VERSION")
    for server_json_path in (ROOT / "packages" / "mcp" / "server.json", ROOT / "server.json"):
        if not server_json_path.is_file():
            fail(f"Missing MCP Registry manifest: {server_json_path.relative_to(ROOT)}")
        srv_manifest = json.loads(server_json_path.read_text(encoding="utf-8"))
        if srv_manifest.get("version") != version or (srv_manifest.get("packages") or [{}])[0].get("version") != version:
            fail(f"{server_json_path.relative_to(ROOT)} version differs from {version}")
        desc = srv_manifest.get("description", "")
        if not (10 <= len(desc) <= 100):
            fail(f"{server_json_path.relative_to(ROOT)} description length {len(desc)} exceeds 100-char MCP Registry cap")
    for doc_name in ("README.md", "README.en.md", "CHANGELOG.md", "SECURITY.md", "llms.txt"):
        doc_path = ROOT / doc_name
        if not doc_path.is_file():
            fail(f"Missing synced doc: {doc_name}")
        doc_text = doc_path.read_text(encoding="utf-8")
        if doc_name == "CHANGELOG.md":
            header = f"## {version}"
            if header not in doc_text:
                fail(f"CHANGELOG.md missing current release section {header}")
            section_start = doc_text.index(header)
            after_header = section_start + len(header)
            next_section = re.search(r"\n##\s+", doc_text[after_header:])
            check_text = (
                doc_text[section_start : after_header + next_section.start()]
                if next_section
                else doc_text[section_start:]
            )
        else:
            check_text = doc_text
        if re.search(r"\b13\s+(?:read-only\b|локальн\w+\s+инструмент|stdio\s+MCP)", check_text, re.IGNORECASE):
            fail(f"Stale 13-tool reference found in {doc_name}")
    release_note = ROOT / "docs" / "releases" / f"v{version}.md"
    if not release_note.is_file():
        fail(f"Missing release notes file: {release_note.relative_to(ROOT)}")
    css_size = (ROOT / "dist" / "webview.css").stat().st_size if (ROOT / "dist" / "webview.css").is_file() else 0
    if css_size <= 1024 or css_size > 100 * 1024:
        fail(f"dist/webview.css invalid size {css_size} bytes (expected 1025..102400)")

    with zipfile.ZipFile(vsix_path) as archive:
        names = set(archive.namelist())
        credential_patterns = {
            "NormaHub key": re.compile(rb"nr_hub_[A-Za-z0-9_-]{24,}"),
            "Open VSX token": re.compile(rb"ovsxat_[A-Za-z0-9]{20,}"),
            "private PEM": re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
        }
        for member in names:
            body = archive.read(member)
            for label, pattern in credential_patterns.items():
                if pattern.search(body):
                    fail(f"VSIX contains {label} in {member}; value intentionally not printed")
        required = {
            "extension/package.json",
            "extension/package.nls.json",
            "extension/package.nls.ru.json",
            "extension/dist/extension.js",
            "extension/dist/webview.css",
            "extension/dist/webview-static.min.js",
            "extension/dist/mcp-server.js",
            "extension/dist/toolbox-cli.js",
            "extension/dist/runner-cli.js",
            "extension/dist/verification-cli.js",
            "extension/bin/mcp-server-1c.js",
            "extension/README.md",
            "extension/CHANGELOG.md",
            "extension/LICENSE",
            "extension/icon.png",
            "extension/media/1c-icon.svg",
            "extension/language-configuration.json",
            "extension/syntaxes/bsl.tmLanguage.json",
            "extension/epf/NormaHubCopilot.epf",
        }
        missing = sorted(required - names)
        if missing:
            fail(f"VSIX missing runtime files: {missing}")
        for name in required:
            source = ROOT / name.removeprefix("extension/")
            if source.read_bytes() != archive.read(name):
                fail(f"Packaged file differs from the current worktree: {name}")
        packaged = json.loads(archive.read("extension/package.json"))
        localization_keys = set(re.findall(r'%([a-zA-Z0-9_.-]+)%', json.dumps(packaged)))
        nls_members = sorted(
            name.removeprefix("extension/")
            for name in names
            if name == "extension/package.nls.json"
            or (name.startswith("extension/package.nls.") and name.endswith(".json"))
        )
        if len(nls_members) < 14:
            fail(f"Expected at least 14 package.nls locale files in VSIX, got: {nls_members}")
        for locale_file in nls_members:
            catalogue = json.loads(archive.read("extension/"+locale_file))
            if any(not isinstance(catalogue.get(key), str) or not catalogue[key].strip() for key in localization_keys):
                fail(f"Incomplete extension localization: {locale_file}")
        if packaged["version"] != version:
            fail("VSIX package version differs from repository version")
        import xml.etree.ElementTree as ET
        manifest = ET.fromstring(archive.read("extension.vsixmanifest"))
        properties = {element.attrib.get("Id"): element.attrib.get("Value") for element in manifest.iter() if element.tag.endswith("}Property")}
        if bool(package.get("preview", False)):
            fail(f"package.preview must be false for stable {version} release")
        if (properties.get("Microsoft.VisualStudio.Code.PreRelease") == "true") != bool(package.get("preview", False)):
            fail("VSIX channel differs from package.preview")
        localized_langs = [x.strip() for x in (properties.get("Microsoft.VisualStudio.Code.LocalizedLanguages") or "").split(",") if x.strip()]
        if len(localized_langs) < 14 or "ru" not in localized_langs or "en" not in localized_langs:
            fail(f"Expected 14+ LocalizedLanguages in extension.vsixmanifest, got: {localized_langs}")
        if "extension/media/1c-badge.png" in set(archive.namelist()):
            fail("Duplicate unused asset extension/media/1c-badge.png must not be packaged in VSIX")
        if b'Microsoft.VisualStudio.Services.Content.Changelog' not in archive.read("extension.vsixmanifest"):
            fail("VSIX changelog asset missing")
        for member in names:
            if member.startswith("extension/"):
                source = ROOT / member.removeprefix("extension/")
                if not source.is_file() or source.read_bytes() != archive.read(member):
                    fail(f"Packaged payload differs from source: {member}")
        if packaged["main"] != "./dist/extension.js":
            fail("VSIX main entrypoint is invalid")
        lang_ids = {lang.get("id") for lang in packaged.get("contributes", {}).get("languages", [])}
        if not {"bsl", "1c", "oscript"}.issubset(lang_ids):
            fail(f"VSIX package must contribute bsl/1c/oscript languages, got: {sorted(lang_ids)}")
        grammar_langs = {g.get("language") for g in packaged.get("contributes", {}).get("grammars", [])}
        if not {"bsl", "1c", "oscript"}.issubset(grammar_langs):
            fail("VSIX package must contribute TextMate grammars for bsl/1c/oscript")
        if packaged["contributes"]["configuration"]["properties"]["normahub1c.contextBudgetChars"]["default"] != 200000:
            fail("VSIX contextBudgetChars default must be 200000")
        model_settings = packaged["contributes"]["configuration"]["properties"]
        for name in ("autocompleteModel", "reasoningModel"):
            choices = model_settings["normahub1c."+name]["enum"]
            if "deepseek-v4.1-flash-1017" not in choices or "deepseek-v4.1-flash" in choices:
                fail("The release must offer DeepSeek 1017 instead of the legacy model")
        if model_settings["normahub1c.autocompleteModel"]["default"] != "deepseek-v4.1-flash-1017":
            fail("Autocomplete must default to DeepSeek 1017")
        if model_settings.get("normahub1c.baseUrl", {}).get("default") != "https://api.normahub.cc/v1":
            fail("normahub1c.baseUrl default must remain https://api.normahub.cc/v1")
        if model_settings.get("normahub1c.customModel", {}).get("type") != "string":
            fail("normahub1c.customModel setting must be declared")
        banner = packaged.get("galleryBanner") or {}
        if banner.get("color") != "#0C0C0E" or banner.get("theme") != "dark":
            fail(f"Invalid galleryBanner: {banner}")
        if "onStartupFinished" in (packaged.get("activationEvents") or []):
            fail("onStartupFinished must not be present in scoped activationEvents")
        contributes = packaged.get("contributes") or {}
        submenu_ids = {s.get("id") for s in contributes.get("submenus", [])}
        if "normahub1c.editorSubmenu" not in submenu_ids:
            fail(f"normahub1c.editorSubmenu missing from contributes.submenus: {submenu_ids}")
        editor_ctx_menus = contributes.get("menus", {}).get("editor/context", [])
        if not any(m.get("submenu") == "normahub1c.editorSubmenu" for m in editor_ctx_menus):
            fail("editor/context must reference normahub1c.editorSubmenu")
        if not contributes.get("walkthroughs"):
            fail("contributes.walkthroughs must be present")
        archived = set(archive.namelist())
        for req_member in (
            "extension/locales/de.json",
            "extension/media/walkthrough-local.md",
            "extension/media/walkthrough-metadata.md",
            "extension/media/walkthrough-connect.md",
        ):
            if req_member not in archived:
                fail(f"Expected packaged asset missing from VSIX: {req_member}")
        extension_bundle = archive.read("extension/dist/extension.js").decode("utf-8")
        if "OPENAI_API_KEY" in extension_bundle:
            fail("VSIX bundle contains a forbidden OPENAI_API_KEY fallback")
        if "https://api.normahub.cc/v1" not in extension_bundle:
            fail("VSIX bundle does not contain the default NormaHub API endpoint")

    env = os.environ.copy()
    env.pop("NORMAHUB_API_KEY", None)
    env.pop("OPENAI_API_KEY", None)
    query = "ВЫБРАТЬ Цены.Цена ИЗ Справочник.Номенклатура КАК Н ЛЕВОЕ СОЕДИНЕНИЕ РегистрСведений.Цены.СрезПоследних(&Дата,) КАК Цены ПО Н.Ссылка = Цены.Номенклатура"
    calls = {
        "1c_audit_standards": {"code": 'Предупреждение("x");'},
        "1c_build_batch_query": {"entityName":"ЗаказКлиента", "tabularSection":"Товары", "registerName":"Остатки", "fields":["Номенклатура","Количество"]},
        "1c_inspect_query": {"queryText":query},
        "1c_refactor_query": {"rawQuery":query},
        "1c_generate_extension": {"targetMethod":"ПриОткрытии", "moduleType":"МодульФормы", "directive":"Вместо"},
        "1c_bsp_search": {"query":"ЗначениеРеквизитаОбъекта"},
        "1c_scan_metadata": {"workspacePath":str(ROOT)},
        "1c_generate_bdd_feature": {"entityName":"ЗаказКлиента", "prompt":"Скидка 17%"},
        "1c_analyze_tech_log": {"rawLog":"00:01.000000-1,DBPOSTGR,1,Sql=SELECT 1"},
        "1c_review_git_diff": {"diffText":"diff --git a/Module.bsl b/Module.bsl\n+++ b/Module.bsl\n@@ -1,0 +1,1 @@\n+Предупреждение(\"x\");", "outputFormat": "sarif"},
        "1c_inspect_skd": {"schemaXml":'<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Набор</name><query>ВЫБРАТЬ Ссылка ИЗ Справочник.Номенклатура</query></dataSet></DataCompositionSchema>'},
        "1c_generate_skd": {"queryText":"ВЫБРАТЬ Ссылка, Сумма ИЗ Документ.ЗаказКлиента", "title":"ТестСКД"},
        "1c_inspect_managed_form": {"formXml":'<Form><Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type></Attribute></Attributes></Form>', "moduleCode":"&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры"},
        "1c_analyze_cfe_upgrade": {"extensionModuleCode":'&После("ОбработкаПроведения")\nПроцедура Расш_ОбработкаПроведения(Отказ, РежимПроведения)\nКонецПроцедуры', "newVendorModuleCode":'Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры'},
        "1c_audit_cfe_project_upgrade": {"extensionRootPath":str(ROOT / "src"), "newVendorRootPath":str(ROOT / "src")},
        "1c_generate_module_passport": {"code":"Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры", "moduleName":"ЗаказКлиента"},
        "1c_generate_yaxunit": {"code":"Функция РассчитатьСумму(Цена, Количество) Экспорт\nВозврат Цена * Количество;\nКонецФункции", "moduleName":"Расчеты"},
        "1c_generate_logcfg": {"preset":"full_incident"},
    }
    request_lines = [
        {"jsonrpc":"2.0", "id":1, "method":"initialize", "params":{}},
        {"jsonrpc":"2.0", "method":"notifications/initialized"},
        {"jsonrpc":"2.0", "id":2, "method":"tools/list", "params":{}},
    ] + [{"jsonrpc":"2.0", "id":i+3, "method":"tools/call", "params":{"name":name,"arguments":args}} for i, (name,args) in enumerate(calls.items())]
    request_lines.append({"jsonrpc":"2.0", "id":99, "method":"tools/call", "params":{"name":"1c_build_batch_query","arguments":{}}})
    request_lines.extend([
        {"jsonrpc":"2.0", "id":100, "method":"tools/call", "params":{"name":"1c_generate_extension","arguments":{"targetMethod":"Test","directive":"Вместо","isFunction":"true"}}},
        {"jsonrpc":"2.0", "id":101, "method":"tools/call", "params":{"name":"1c_generate_extension","arguments":False}},
        {"jsonrpc":"2.0", "id":102, "method":"tools/call", "params":False},
        {"jsonrpc":"2.0", "method":"tools/list"},
        None,
    ])
    # Execute the actual package contents without the repository's node_modules or out/.
    with tempfile.TemporaryDirectory(prefix="bsl-vsix-qa-") as temporary:
        with zipfile.ZipFile(vsix_path) as archive:
            archive.extractall(temporary)
        process = subprocess.run(
            ["node", "bin/mcp-server-1c.js"], cwd=Path(temporary)/"extension", env=env,
            input="\n".join(json.dumps(item,ensure_ascii=False) for item in request_lines)+"\n",
            capture_output=True, text=True, timeout=15, check=False,
        )
    if process.returncode:
        fail(f"Packaged MCP server failed: {process.returncode}; stderr={process.stderr}")
    responses = [json.loads(line) for line in process.stdout.splitlines() if line.strip()]
    by_id = {response.get("id"):response for response in responses}
    if by_id.get(1,{}).get("result",{}).get("serverInfo",{}).get("name") != "1c-copilot-mcp":
        fail("Packaged MCP initialize failed")
    if by_id.get(1,{}).get("result",{}).get("serverInfo",{}).get("version") != version:
        fail("Packaged MCP reports a stale product version")
    tools = by_id.get(2,{}).get("result",{}).get("tools",[])
    if len(tools) != 18 or {tool["name"] for tool in tools} != set(calls):
        fail(f"MCP inventory differs from the 18 tested tools (got {len(tools)})")
    expected_annotations = {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}
    for tool in tools:
        if tool.get("annotations") != expected_annotations:
            fail(f"Tool {tool.get('name')} missing expected read-only annotations")
    results = {}
    for i, name in enumerate(calls):
        response = by_id.get(i+3,{})
        result = response.get("result",{})
        if response.get("error") or result.get("isError") or not result.get("content"):
            fail(f"Packaged tool failed: {name}")
        results[name] = json.loads(result["content"][0]["text"])
    if not by_id.get(99,{}).get("result",{}).get("isError"):
        fail("Invalid tool arguments must return a tool error")
    for invalid_id in (100, 101):
        if not by_id.get(invalid_id, {}).get("result", {}).get("isError"):
            fail(f"Invalid argument type silently accepted: {invalid_id}")
    if by_id.get(102, {}).get("error", {}).get("code") != -32602:
        fail("Invalid params must produce -32602")
    if by_id.get(None, {}).get("error", {}).get("code") != -32600:
        fail("Invalid request must produce -32600")
    if len(responses) != len(calls) + 7:
        fail("Notifications must not produce responses or suppress valid requests")
    if '&НаКлиенте' not in results["1c_generate_extension"]["code"]:
        fail("Explicit form module must infer the form event directive")
    if results["1c_analyze_tech_log"]["diagnosesCount"]:
        fail("Fast SQL must not be called an incident")
    if "Скидка 17%" not in results["1c_generate_bdd_feature"]["feature"]:
        fail("BDD must retain the complete requirement")
    rewritten = results["1c_refactor_query"]["refactoredQuery"]
    if "Цены.Количество" in rewritten or "КАК СрезПоследних" in rewritten:
        fail("Query rewrite invented a field")


    print(f"Release QA passed: {vsix_path.name}, {len(tools)} packaged MCP calls, invalid-input handling, artifact parity, credential pattern scan and NormaHub-only policy")


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, OSError, subprocess.SubprocessError, json.JSONDecodeError) as error:
        print(f"Release QA failed: {error}", file=sys.stderr)
        sys.exit(1)
