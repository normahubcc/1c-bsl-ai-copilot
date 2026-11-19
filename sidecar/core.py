"""Sidecar adapters. All local tools use the same bundled TypeScript core as MCP/IDE."""

import json
import http.client
import os
import random
import shutil
import ssl
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

_slots = threading.BoundedSemaphore(4)
_NON_RETRYABLE_GATEWAY_CODES = {
    "streaming_not_enabled", "provider_not_configured", "budget_exceeded", "insufficient_balance",
    "invalid_api_key", "model_not_allowed", "model_unavailable", "scope_not_allowed", "invalid_request",
}


class _NoGatewayRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never forward the provider credential to a redirect destination.
        return None


def _open_gateway(req, timeout):
    return urllib.request.build_opener(_NoGatewayRedirect()).open(req, timeout=timeout)


def _read_gateway_body(response, deadline, limit=2 * 1024 * 1024):
    chunks, size = [], 0
    read = getattr(response, "read1", response.read)
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        # read1 avoids an endless trickle resetting the socket timeout inside read().
        raw = getattr(getattr(response, "fp", None), "raw", None)
        sock = getattr(raw, "_sock", None)
        if sock is not None:
            sock.settimeout(remaining)
        chunk = read(min(65536, limit + 1 - size))
        if not chunk:
            if getattr(response, "length", 0):
                raise http.client.IncompleteRead(b"".join(chunks), response.length)
            return b"".join(chunks)
        chunks.append(chunk)
        size += len(chunk)
        if size > limit:
            raise ValueError("Ответ шлюза превышает допустимый размер.")


def _gateway_error_code(error: urllib.error.HTTPError, deadline: float) -> str:
    try:
        body = _read_gateway_body(error, deadline, 65536)
        code = json.loads(body).get("error", {}).get("code", "")
        return code if isinstance(code, str) and len(code) <= 64 else ""
    except (OSError, http.client.HTTPException, UnicodeError, ValueError, AttributeError, TypeError):
        return ""


def _retry_after_seconds(error: urllib.error.HTTPError) -> float:
    value = error.headers.get("Retry-After") if error.headers else None
    if not value:
        return 0.0
    try:
        if value.isdecimal():
            return float(value)
        date = parsedate_to_datetime(value)
        if date.tzinfo is None:
            date = date.replace(tzinfo=timezone.utc)
        return max(0.0, (date - datetime.now(timezone.utc)).total_seconds())
    except (ValueError, TypeError, OverflowError):
        return 0.0


def _retryable_gateway_response(status: int, code: str) -> bool:
    if status in (501, 505):
        return False
    if status == 429:
        return code == "rate_limit_exceeded"
    return 500 <= status <= 599 and code not in _NON_RETRYABLE_GATEWAY_CODES


class SidecarCore:
    @staticmethod
    def run_local_tool(name: str, arguments: Dict[str, Any]) -> Any:
        bundle = Path(__file__).resolve().parent.parent / "dist" / "toolbox-cli.js"
        node = os.getenv("NORMAHUB_NODE") or shutil.which("node")
        if not node or not bundle.is_file():
            raise RuntimeError("Для локальных инструментов установите Node.js и соберите npm run build:core (в VSIX ядро уже включено).")
        if not _slots.acquire(timeout=1):
            raise RuntimeError("Локальные инструменты заняты. Повторите запрос.")
        try:
            process = subprocess.run(
                [node, str(bundle)], input=json.dumps({"name": name, "arguments": arguments}),
                capture_output=True, text=True, encoding="utf-8", timeout=15, check=False,
            )
            try:
                response = json.loads(process.stdout)
            except (json.JSONDecodeError, TypeError):
                raise RuntimeError("Не удалось прочитать ответ локального ядра.") from None
            if response.get("error"):
                raise ValueError(response["error"])
            if process.returncode:
                raise RuntimeError("Локальное ядро завершилось с ошибкой.")
            return response["result"]
        except subprocess.TimeoutExpired:
            raise RuntimeError("Таймаут локального инструмента.") from None
        finally:
            _slots.release()

    @staticmethod
    def audit_bsl_code(code: str, disabled_rules: Optional[List[str]] = None) -> List[Dict[str, Any]]:
        return SidecarCore.run_local_tool("1c_audit_standards", {"code": code, "disabledRules": disabled_rules or []})["issues"]

    @staticmethod
    def build_batch_query(entity: str, tabular: str, register: str, register_type: str = "Остатки", fields: Optional[List[str]] = None, source_mode: str = "document", workspace_path: str = "") -> str:
        return SidecarCore.run_local_tool("1c_build_batch_query", {
            "entityName": entity, "tabularSection": tabular, "registerName": register,
            "registerType": register_type, "fields": fields, "sourceMode": source_mode, "workspacePath": workspace_path,
        })["queryCode"]

    @staticmethod
    def refactor_query(raw_query: str) -> Dict[str, Any]:
        return SidecarCore.run_local_tool("1c_refactor_query", {"rawQuery": raw_query})

    @staticmethod
    def generate_extension_method(method_name: str, directive: str, params: Optional[List[str]] = None, is_function: bool = False) -> str:
        return SidecarCore.run_local_tool("1c_generate_extension", {
            "targetMethod": method_name, "directive": directive, "parameters": params or [], "isFunction": is_function,
        })["code"]

    @staticmethod
    def generate_bdd_feature(doc_name: str, tabular_section: str = "", register_name: str = "", prompt: str = "", steps_text: str = "") -> str:
        return SidecarCore.run_local_tool("1c_generate_bdd_feature", {
            "entityName": doc_name, "tabularSection": tabular_section, "registerName": register_name, "prompt": prompt, "stepsText": steps_text,
        })["feature"]

    @staticmethod
    def analyze_tech_log(raw_log: str) -> Dict[str, Any]:
        result = SidecarCore.run_local_tool("1c_analyze_tech_log", {"rawLog": raw_log})
        return {"events_count": result["eventsFound"], "diagnoses_count": result["diagnosesCount"], "diagnoses": result["diagnoses"], "report": result["report"]}

    @staticmethod
    def call_normahub_llm(
        api_key: str,
        base_url: str,
        model: str,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 1500,
        retry_uncertain: bool = False,
    ) -> str:
        """Calls NormaHub LLM gateway directly via HTTPS."""
        if not api_key:
            raise ValueError("NORMAHUB_API_KEY не задан")

        parsed = urllib.parse.urlparse(base_url)
        if parsed.scheme != "https" or parsed.netloc.lower() != "api.normahub.cc" or parsed.path.rstrip("/") != "/v1":
            raise ValueError(
                "baseUrl must be the fixed NormaHub endpoint: 'https://api.normahub.cc/v1'"
            )

        url = f"{base_url.rstrip('/')}/chat/completions"
        model = "deepseek-v4.1-flash-1017" if model == "deepseek-v4.1-flash" else model
        payload = json.dumps({
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            "temperature": 0.1,
            "max_tokens": max_tokens,
            **({"reasoning_effort": "low"} if model == "deepseek-v4.1-flash-1017" else {}),
        }).encode("utf-8")

        req = urllib.request.Request(
            url,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}"
            },
            method="POST"
        )

        attempt_timeout = 60
        deadline = time.monotonic() + attempt_timeout * 2 + 5
        for attempt in range(2):
            try:
                attempt_deadline = min(deadline, time.monotonic() + attempt_timeout)
                with _open_gateway(req, timeout=max(0.001, attempt_deadline - time.monotonic())) as response:
                    body = _read_gateway_body(response, attempt_deadline)
                    data = json.loads(body.decode("utf-8"))
                    choice = data["choices"][0]
                    if choice.get("finish_reason") == "length":
                        raise ValueError("Ответ модели обрезан. Сократите задачу.")
                    result = choice["message"]["content"]
                    if not isinstance(result, str) or not result.strip():
                        raise ValueError("Модель вернула пустой ответ.")
                    return result
            except urllib.error.HTTPError as error:
                code = _gateway_error_code(error, attempt_deadline)
                delay = max(0.5 + random.random() * 0.25, _retry_after_seconds(error))
                allowed = _retryable_gateway_response(error.code, code) or retry_uncertain and error.code == 408
                error.close()
                if attempt or not allowed or delay + 1 >= deadline - time.monotonic():
                    raise RuntimeError(f"NormaHub API Error (HTTP {error.code})") from None
                time.sleep(delay)
            except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead, http.client.RemoteDisconnected) as error:
                delay = 0.5 + random.random() * 0.25
                permanent = isinstance(getattr(error, "reason", error), ssl.SSLError)
                if attempt or not retry_uncertain or permanent or delay + 1 >= deadline - time.monotonic():
                    raise RuntimeError("Ответ NormaHub не получен. Исход и тарификация попытки могут быть неизвестны.") from None
                time.sleep(delay)
            except Exception:
                # A lost connection or an incomplete/invalid 200 response may already have been billed.
                raise RuntimeError("Ошибка запроса к NormaHub. Проверьте подключение и API-ключ.") from None
        raise RuntimeError("Запрос к NormaHub не завершён.")
