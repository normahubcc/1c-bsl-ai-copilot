#!/usr/bin/env python3
"""Synchronize EPF BSL modules into epf/xml/ Designer dump and validate all XML files."""

import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPF_DIR = ROOT / "epf"
XML_DIR = EPF_DIR / "xml"


def sync_and_validate() -> None:
    pairs = [
        (EPF_DIR / "NormaHubCopilot_Module.bsl", XML_DIR / "NormaHubCopilot" / "Ext" / "ObjectModule.bsl"),
        (EPF_DIR / "NormaHubCopilot_Form.bsl", XML_DIR / "NormaHubCopilot" / "Forms" / "Форма" / "Ext" / "Form" / "Module.bsl"),
    ]
    for src, dst in pairs:
        if not src.is_file():
            raise FileNotFoundError(f"Missing EPF BSL source: {src}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)

    xml_files = sorted(XML_DIR.rglob("*.xml"))
    if len(xml_files) < 3:
        raise AssertionError(f"Expected >= 3 EPF Designer XML descriptors, found {len(xml_files)}")
    for xml_path in xml_files:
        ET.parse(xml_path)
    print(f"Synced 2 EPF BSL modules and validated {len(xml_files)} Designer XML files.")


if __name__ == "__main__":
    sync_and_validate()
