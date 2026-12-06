"""Clipboard listener and automatic 1C code processor (Configurator & Thin Client bridge)."""

import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
from typing import Optional
from sidecar.config import SidecarConfig
from sidecar.core import SidecarCore

_MAX_CLIPBOARD_CHARS = 262_144
_EXPLICIT_MARKER_RE = re.compile(
    r"^//\s*(?:(?:перехват|расширение|создать\s+запрос|запрос|ии|copilot|ванесса|bdd)(?::\s*|\s+)|(?:объясни|yaxunit|тж|techlog|аудит|проверить)(?::\s*|\s|$))",
    re.IGNORECASE,
)


def has_explicit_marker(text: str) -> bool:
    """True when clipboard text starts with an explicit Norma 1C command marker."""
    stripped = (text or "").lstrip()
    if len(stripped) > _MAX_CLIPBOARD_CHARS:
        return False
    return bool(_EXPLICIT_MARKER_RE.match(stripped))


def _win32_get_clipboard() -> Optional[str]:
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        user32.OpenClipboard.argtypes = [wintypes.HWND]
        user32.OpenClipboard.restype = wintypes.BOOL
        user32.CloseClipboard.argtypes = []
        user32.CloseClipboard.restype = wintypes.BOOL
        user32.GetClipboardData.argtypes = [wintypes.UINT]
        user32.GetClipboardData.restype = ctypes.c_void_p
        kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalUnlock.restype = wintypes.BOOL

        if not user32.OpenClipboard(None):
            return None
        try:
            handle = user32.GetClipboardData(13)  # CF_UNICODETEXT
            if not handle:
                return None
            ptr = kernel32.GlobalLock(handle)
            if not ptr:
                return None
            try:
                return ctypes.wstring_at(ptr)
            finally:
                kernel32.GlobalUnlock(handle)
        finally:
            user32.CloseClipboard()
    except Exception:
        return None


def _win32_set_clipboard(text: str) -> bool:
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        user32.OpenClipboard.argtypes = [wintypes.HWND]
        user32.OpenClipboard.restype = wintypes.BOOL
        user32.EmptyClipboard.argtypes = []
        user32.EmptyClipboard.restype = wintypes.BOOL
        user32.SetClipboardData.argtypes = [wintypes.UINT, ctypes.c_void_p]
        user32.SetClipboardData.restype = ctypes.c_void_p
        user32.CloseClipboard.argtypes = []
        user32.CloseClipboard.restype = wintypes.BOOL
        kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
        kernel32.GlobalAlloc.restype = ctypes.c_void_p
        kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalUnlock.restype = wintypes.BOOL
        kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
        kernel32.GlobalFree.restype = ctypes.c_void_p

        buf = ctypes.create_unicode_buffer(text)
        byte_len = ctypes.sizeof(buf)
        h_mem = kernel32.GlobalAlloc(0x0042, byte_len)  # GHND
        if not h_mem:
            return False
        ptr = kernel32.GlobalLock(h_mem)
        if not ptr:
            kernel32.GlobalFree(h_mem)
            return False
        ctypes.memmove(ptr, ctypes.addressof(buf), byte_len)
        kernel32.GlobalUnlock(h_mem)
        if not user32.OpenClipboard(None):
            kernel32.GlobalFree(h_mem)
            return False
        try:
            user32.EmptyClipboard()
            if not user32.SetClipboardData(13, h_mem):
                kernel32.GlobalFree(h_mem)
                return False
            return True
        finally:
            user32.CloseClipboard()
    except Exception:
        return False


class ClipboardWatcher:
    def __init__(self, config: SidecarConfig):
        self.config = config

    def _can_call_llm(self) -> bool:
        if bool((self.config.api_key or "").strip()):
            return True
        host = (urllib.parse.urlparse(self.config.base_url or "").hostname or "").strip().lower()
        return host in ("127.0.0.1", "localhost", "::1")

    @staticmethod
    def get_clipboard() -> str:
        """Reads text from system clipboard without stealing window focus on Windows/RDP."""
        if sys.platform == "win32":
            native = _win32_get_clipboard()
            if native is not None:
                return native
            try:
                res = subprocess.run(["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"], capture_output=True, text=True, timeout=2)
                if res.returncode == 0:
                    return res.stdout
            except Exception:
                pass
        elif sys.platform == "darwin":
            try:
                res = subprocess.run(["pbpaste"], capture_output=True, text=True, timeout=1)
                if res.returncode == 0:
                    return res.stdout
            except Exception:
                pass

        for cmd in [["xclip", "-selection", "clipboard", "-o"], ["xsel", "--clipboard", "--output"], ["wl-paste"]]:
            try:
                result = subprocess.run(cmd, capture_output=True, text=True, timeout=1)
                if result.returncode == 0:
                    return result.stdout
            except Exception:
                continue

        if sys.platform != "win32":
            try:
                import tkinter as tk
                root = tk.Tk()
                root.withdraw()
                text = root.clipboard_get()
                root.destroy()
                return text
            except Exception:
                pass

        return ""

    @staticmethod
    def set_clipboard(text: str) -> bool:
        """Writes text to system clipboard without stealing window focus on Windows/RDP."""
        if sys.platform == "win32":
            if _win32_set_clipboard(text):
                return True
            try:
                p = subprocess.Popen(["clip"], stdin=subprocess.PIPE, text=True)
                p.communicate(input=text, timeout=2)
                if p.returncode == 0:
                    return True
            except Exception:
                pass
        elif sys.platform == "darwin":
            try:
                p = subprocess.Popen(["pbcopy"], stdin=subprocess.PIPE, text=True)
                p.communicate(input=text, timeout=1)
                if p.returncode == 0:
                    return True
            except Exception:
                pass

        for cmd in [["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"], ["wl-copy"]]:
            try:
                p = subprocess.Popen(cmd, stdin=subprocess.PIPE, text=True)
                p.communicate(input=text, timeout=1)
                if p.returncode == 0:
                    return True
            except Exception:
                continue

        if sys.platform != "win32":
            try:
                import tkinter as tk
                root = tk.Tk()
                root.withdraw()
                root.clipboard_clear()
                root.clipboard_append(text)
                root.update()
                root.destroy()
                return True
            except Exception:
                pass

        return False

    def process_text(self, text: str) -> Optional[str]:
        """Transforms clipboard 1C snippet based on explicit marker or direct BSL audit."""
        if not isinstance(text, str) or len(text) > _MAX_CLIPBOARD_CHARS:
            return None
        trimmed = text.strip()
        if not trimmed:
            return None
        first_line, _, rest_lines = trimmed.partition("\n")
        first_low = first_line.strip().lower()

        # 1. Extension generation request (e.g. "// перехват ОбработкаПроведения" or "// перехват: ОбработкаПроведения")
        if re.match(r"^//\s*(?:перехват|расширение)(?::\s*|\s+)", first_low):
            method_name = re.sub(r"^//\s*(?:перехват|расширение)\s*:?\s*", "", first_line.strip(), flags=re.IGNORECASE).strip()
            return SidecarCore.generate_extension_method(method_name, "Вместо")

        # 2. Query intent: strict offline JSON template OR natural language query via Norma AI
        if re.match(r"^//\s*(?:создать\s+запрос|запрос)(?::\s*|\s+)", first_low):
            raw = re.sub(r"^//\s*(?:создать\s+запрос|запрос)\s*:?\s*", "", trimmed, count=1, flags=re.IGNORECASE).strip()
            if raw.startswith("{"):
                try:
                    args = json.loads(raw)
                    return SidecarCore.build_batch_query(args["entity"], args["tabular"], args["register"], fields=args["fields"])
                except (ValueError, KeyError, TypeError):
                    return "// Для шаблона запроса задайте JSON: entity, tabular, register и fields (измерения, затем ресурс).\n" + text
            if self._can_call_llm():
                return SidecarCore.complete_1c_task(self.config, prompt=raw, mode="query")
            return "// Для генерации запроса по описанию задайте NORMAHUB_API_KEY или используйте JSON для // запрос {...}.\n" + text

        # 2b. General AI / Explain intent from Configurator ("// ии <задача>" or "// объясни\n<код>")
        if re.match(r"^//\s*(?:ии|copilot)(?::\s*|\s+)", first_low):
            prompt_head = re.sub(r"^//\s*(?:ии|copilot)\s*:?\s*", "", first_line.strip(), flags=re.IGNORECASE).strip()
            if not self._can_call_llm():
                return "// Для AI-задачи в Конфигураторе задайте NORMAHUB_API_KEY (или локальный Ollama/LM Studio).\n" + text
            return SidecarCore.complete_1c_task(self.config, prompt=prompt_head, code=rest_lines, mode="code")

        if re.match(r"^//\s*объясни(?::\s*|\s|$)", first_low):
            inline_tail = re.sub(r"^//\s*объясни\b\s*:?\s*", "", first_line.strip(), flags=re.IGNORECASE).strip()
            code_ctx = rest_lines.strip() if rest_lines.strip() else inline_tail
            if not self._can_call_llm():
                return "// Для AI-объяснения в Конфигураторе задайте NORMAHUB_API_KEY.\n" + text
            explanation = SidecarCore.complete_1c_task(self.config, prompt="Объясни этот код 1С простым языком:", code=code_ctx, mode="explain")
            return "\n".join(f"// {line}" if line.strip() else "//" for line in explanation.splitlines())

        # 2c. YAxUnit unit test intent ("// yaxunit: ОбработкаПроведения\n<код>" or "// yaxunit")
        if re.match(r"^//\s*yaxunit(?::\s*|\s|$)", first_low):
            target = re.sub(r"^//\s*yaxunit\b\s*:?\s*", "", first_line.strip(), flags=re.IGNORECASE).strip()
            res = SidecarCore.generate_yaxunit(rest_lines or text, target_method=target)
            return res.get("code", "")

        # 3. Vanessa BDD feature
        if re.match(r"^//\s*(?:ванесса|bdd)(?::\s*|\s+)", first_low):
            doc_name = re.sub(r"^//\s*(?:ванесса|bdd)\s*:?\s*", "", first_line.strip(), flags=re.IGNORECASE).strip()
            return SidecarCore.generate_bdd_feature(doc_name)

        # 4. 1C Tech Log snippet
        if re.match(r"^//\s*(?:тж|techlog)(?::\s*|\s|$)", first_low) or ("\n" in trimmed and any(ev in trimmed for ev in ("TLOCK", "TDEADLOCK", "EXCP", "SDBL", "DBPOSTGRS", "DBMSSQL"))):
            raw_text = re.sub(r"^//\s*(?:тж|techlog)\s*:?\s*", "", trimmed, count=1, flags=re.IGNORECASE).strip() if re.match(r"^//\s*(?:тж|techlog)(?::\s*|\s|$)", first_low) else trimmed
            if any(ev in raw_text for ev in ("TLOCK", "TDEADLOCK", "EXCP", "SDBL", "DBPOSTGRS", "DBPOSTGR", "DBMSSQL")):
                res = SidecarCore.analyze_tech_log(raw_text)
                return res.get("report", "")

        # 5. Direct BSL snippet audit (hotkey / explicit `// аудит` or direct `process_text`)
        audit_target = re.sub(r"^//\s*(?:аудит|проверить)\s*:?\s*", "", trimmed, count=1, flags=re.IGNORECASE).strip() if re.match(r"^//\s*(?:аудит|проверить)(?::\s*|\s|$)", first_low) else trimmed
        issues = SidecarCore.audit_bsl_code(audit_target)
        if issues and any(i["rule"] != "INPUT-EMPTY" for i in issues):
            report_lines = [f"// [Norma 1C Audit] Найдено замечаний ИТС: {len(issues)}"]
            for iss in issues:
                report_lines.append(f"// • {iss['rule']} (стр. {iss['line']}): {iss['message']}")
                report_lines.append(f"//   💡 {iss['suggestion']}")
            return "\n".join(report_lines) + "\n\n" + text

        return None

    def run_once(self) -> bool:
        """Processes current clipboard once (hotkey mode — works on both markers and raw BSL)."""
        content = self.get_clipboard()
        if not content:
            print("Clipboard is empty.")
            return False

        transformed = self.process_text(content)
        if transformed and transformed != content:
            if self.set_clipboard(transformed):
                print("✓ Clipboard transformed with 1C Copilot result.")
                return True
            print("Could not write clipboard.")
            return False

        print("No transformation applied.")
        return False

    def watch_loop(self, poll_interval: float = 0.5, explicit_only: Optional[bool] = None):
        """Continuously watches clipboard; by default reacts only to explicit `// <cmd>` markers."""
        markers_mode = (os.getenv("SIDECAR_CLIPBOARD_MODE", "markers").strip().lower() != "all") if explicit_only is None else explicit_only
        print(f"✓ Clipboard watcher started (mode={'markers' if markers_mode else 'all'})...")
        last_clip = self.get_clipboard()

        while True:
            time.sleep(poll_interval)
            current = self.get_clipboard()
            if current and current != last_clip:
                last_clip = current
                if markers_mode and not has_explicit_marker(current):
                    continue
                try:
                    transformed = self.process_text(current)
                except (ValueError, RuntimeError, OSError):
                    print("Could not process clipboard. Check local core installation.")
                    continue
                if transformed and transformed != current:
                    self.set_clipboard(transformed)
                    last_clip = transformed
                    print("✓ Detected 1C snippet. Transformed in clipboard.")
