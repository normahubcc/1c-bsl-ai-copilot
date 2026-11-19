"""Unit tests for 1C Configurator Global Sidecar."""

import json
import io
import socket
import ssl
import http.client
import threading
import time
import urllib.error
import urllib.request
import unittest
from unittest import mock

from sidecar.config import SidecarConfig
from sidecar.core import SidecarCore, _NoGatewayRedirect, _read_gateway_body
from sidecar.server import ThreadingHTTPServer, SidecarHandler
from sidecar.clipboard_watcher import ClipboardWatcher


class TestSidecarCore(unittest.TestCase):
    def test_non_loopback_config_requires_auth_token(self):
        config = SidecarConfig(host="0.0.0.0")
        with mock.patch.dict("os.environ", {"SIDECAR_AUTH_TOKEN": ""}, clear=False):
            with self.assertRaises(ValueError):
                config.validate()

    def test_audit_bsl_code_flags_violations(self):
        code = """
        Для Каждого Стр Из ТЧ Цикл
            Запрос = Новый Запрос;
            Запрос.Выполнить();
        КонецЦикла;
        """
        issues = SidecarCore.audit_bsl_code(code)
        rules = [i["rule"] for i in issues]
        self.assertIn("ITS-PERF-001", rules)

    def test_audit_bsl_code_clean_code(self):
        code = """
        Процедура ОбработкаПроведения(Отказ, РежимПроведения)
            Блокировка = Новый БлокировкаДанных;
            Блокировка.Заблокировать();
        КонецПроцедуры
        """
        issues = SidecarCore.audit_bsl_code(code)
        self.assertEqual(len(issues), 0)

    def test_build_batch_query(self):
        query = SidecarCore.build_batch_query("ЗаказКлиента", "Товары", "ТоварыНаСкладах", fields=["Номенклатура", "Количество"])
        self.assertIn("ПОМЕСТИТЬ ВТ_Товары", query)
        self.assertIn("ИНДЕКСИРОВАТЬ ПО", query)
        self.assertIn("УНИЧТОЖИТЬ ВТ_Товары", query)
        self.assertIn("МенеджерВременныхТаблиц", query)

    def test_build_batch_query_srez_poslednih(self):
        with self.assertRaises(ValueError):
            SidecarCore.build_batch_query("УстановкаЦен", "Товары", "ЦеныНоменклатуры", register_type="СрезПоследних", fields=["Номенклатура", "Цена"])

    def test_call_normahub_llm_rejects_untrusted_host(self):
        with self.assertRaises(ValueError) as ctx:
            SidecarCore.call_normahub_llm(
                api_key="secret",
                base_url="https://evil-untrusted-server.com/v1",
                model="deepseek-v4.1-flash",
                system_prompt="test",
                user_prompt="test"
            )
        self.assertIn("fixed NormaHub endpoint", str(ctx.exception))

    def test_call_normahub_llm_rejects_local_endpoint(self):
        with self.assertRaises(ValueError):
            SidecarCore.call_normahub_llm(
                api_key="secret",
                base_url="http://127.0.0.1:8080/v1",
                model="deepseek-v4.1-flash",
                system_prompt="test",
                user_prompt="test",
            )

    def test_call_normahub_llm_bounded_safe_retries(self):
        args = ("test-key", "https://api.normahub.cc/v1", "deepseek-v4.1-flash-1017", "system", "user")
        success = json.dumps({"choices": [{"finish_reason": "stop", "message": {"content": "Готово"}}]}).encode()

        def failure(status, code="", headers=None):
            body = json.dumps({"error": {"code": code}}).encode() if code else b"<html>gateway</html>"
            return urllib.error.HTTPError("https://api.normahub.cc/v1/chat/completions", status, "failure", headers or {}, io.BytesIO(body))

        for first in (failure(503, "provider_unavailable"), failure(502), failure(429, "rate_limit_exceeded", {"Retry-After": "2"})):
            with mock.patch("sidecar.core._open_gateway", side_effect=[first, io.BytesIO(success)]) as open_url, \
                 mock.patch("sidecar.core.time.sleep") as sleep, mock.patch("sidecar.core.random.random", return_value=0):
                self.assertEqual(SidecarCore.call_normahub_llm(*args), "Готово")
                self.assertEqual(open_url.call_count, 2)
                sleep.assert_called_once()

        for first in (failure(429, "budget_exceeded"), failure(401, "invalid_api_key"), failure(503, "streaming_not_enabled"), failure(501), failure(505)):
            with mock.patch("sidecar.core._open_gateway", side_effect=[first, io.BytesIO(success)]) as open_url, \
                 mock.patch("sidecar.core.time.sleep") as sleep:
                with self.assertRaises(RuntimeError):
                    SidecarCore.call_normahub_llm(*args)
                self.assertEqual(open_url.call_count, 1)
                sleep.assert_not_called()

        truncated = json.dumps({"choices": [{"finish_reason": "length", "message": {"content": "partial"}}]}).encode()
        for first in (io.BytesIO(truncated), urllib.error.URLError("disconnect")):
            with mock.patch("sidecar.core._open_gateway", side_effect=[first, io.BytesIO(success)]) as open_url:
                with self.assertRaises(RuntimeError):
                    SidecarCore.call_normahub_llm(*args)
                self.assertEqual(open_url.call_count, 1)

    def test_uncertain_retry_is_explicit_bounded_and_preserves_request(self):
        args = ("test-key", "https://api.normahub.cc/v1", "deepseek-v4.1-flash", "system", "user")
        success = json.dumps({"choices": [{"finish_reason": "stop", "message": {"content": "Готово"}}]}).encode()
        for failure in (TimeoutError(), ConnectionResetError(), http.client.IncompleteRead(b"partial"), urllib.error.URLError("connection")):
            with mock.patch("sidecar.core._open_gateway", side_effect=[failure, io.BytesIO(success)]) as opened, mock.patch("sidecar.core.time.sleep"):
                self.assertEqual(SidecarCore.call_normahub_llm(*args, retry_uncertain=True), "Готово")
                self.assertEqual(opened.call_count, 2)
                self.assertIs(opened.call_args_list[0].args[0], opened.call_args_list[1].args[0])
                payload = json.loads(opened.call_args.args[0].data)
                self.assertEqual(payload["model"], "deepseek-v4.1-flash-1017")
                self.assertEqual(payload["reasoning_effort"], "low")
        for failures in ([TimeoutError(), TimeoutError()], [urllib.error.URLError(ssl.SSLCertVerificationError())]):
            with mock.patch("sidecar.core._open_gateway", side_effect=failures) as opened, mock.patch("sidecar.core.time.sleep"):
                with self.assertRaises(RuntimeError):
                    SidecarCore.call_normahub_llm(*args, retry_uncertain=True)
                self.assertEqual(opened.call_count, len(failures))
        with mock.patch("sidecar.core._open_gateway", return_value=io.BytesIO(b"private malformed response")) as opened:
            with self.assertRaisesRegex(RuntimeError, "Ошибка запроса"):
                SidecarCore.call_normahub_llm(*args, retry_uncertain=True)
            self.assertEqual(opened.call_count, 1)

    def test_response_limits_deadline_and_redirect_credential_boundary(self):
        self.assertIsNone(_NoGatewayRedirect().redirect_request(None, None, 302, "", {}, "https://other.example"))
        with mock.patch("sidecar.core.time.monotonic", return_value=10):
            with self.assertRaises(TimeoutError):
                _read_gateway_body(io.BytesIO(b"body"), 9)
            with self.assertRaises(ValueError):
                _read_gateway_body(io.BytesIO(b"oversized"), 11, limit=3)
        # Trickle data does not extend the whole-attempt read deadline.
        with mock.patch("sidecar.core.time.monotonic", side_effect=[1, 3]):
            with self.assertRaises(TimeoutError):
                _read_gateway_body(io.BytesIO(b"x"), 2)
        truncated = io.BytesIO(b"body")
        truncated.length = 100
        with self.assertRaises(http.client.IncompleteRead):
            _read_gateway_body(truncated, time.monotonic() + 1)

    def test_refactor_query(self):
        query = """
        ВЫБРАТЬ Док.Номенклатура, Остатки.КоличествоОстаток
        ИЗ Документ.РеализацияТоваровУслуг.Товары КАК Док
        ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ТоварыНаСкладах.Остатки(&Период, ) КАК Остатки
            ПО Док.Номенклатура = Остатки.Номенклатура
        """
        res = SidecarCore.refactor_query(query)
        self.assertIn("ПОМЕСТИТЬ ВТ_Остатки", res["refactoredQuery"])
        self.assertIn("ИНДЕКСИРОВАТЬ ПО", res["refactoredQuery"])
        self.assertIn("УНИЧТОЖИТЬ ВТ_Остатки", res["refactoredQuery"])
        self.assertNotIn("ЕСТЬNULL", res["refactoredQuery"])
        self.assertIn("КоличествоОстаток КАК КоличествоОстаток", res["refactoredQuery"])
        self.assertGreaterEqual(len(res["appliedOptimizations"]), 2)

    def test_generate_extension_method(self):
        ext_vmesto = SidecarCore.generate_extension_method("ОбработкаПроведения", "Вместо")
        self.assertIn('&Вместо("ОбработкаПроведения")', ext_vmesto)
        self.assertIn("ПродолжитьВызов(", ext_vmesto)

        with self.assertRaises(ValueError):
            SidecarCore.generate_extension_method("ПроверитьЗаполнение", "ИзменениеИКонтроль")

    def test_clipboard_processor_intents(self):
        config = SidecarConfig()
        watcher = ClipboardWatcher(config)

        # 1. Extension intent
        res_ext = watcher.process_text("// перехват ОбработкаПроведения")
        self.assertIsNotNone(res_ext)
        self.assertIn('&Вместо("ОбработкаПроведения")', res_ext)

        # 2. Query intent
        res_query = watcher.process_text('// запрос {"entity":"ЗаказКлиента","tabular":"Товары","register":"ТоварыНаСкладах","fields":["Номенклатура","Количество"]}')
        self.assertIsNotNone(res_query)
        self.assertIn("ПОМЕСТИТЬ ВТ_Товары", res_query)

        # 3. Audit intent
        res_audit = watcher.process_text("Предупреждение(\"Ошибка!\");")
        self.assertIsNotNone(res_audit)
        self.assertIn("ITS-UI-003", res_audit)

        # 4. Vanessa BDD intent
        res_bdd = watcher.process_text("// ванесса ЗаказКлиента")
        self.assertIsNotNone(res_bdd)
        self.assertIn("Функционал: Проверка ЗаказКлиента", res_bdd)

        # 5. Tech Log intent
        tlog_snippet = "14:20.123000-8000000,TLOCK,2,process=rphost,Context=Док : 10 : Заблокировать(),Regions=Товары,WaitConnections=10"
        res_tlog = watcher.process_text(f"// тж\n{tlog_snippet}")
        self.assertIsNotNone(res_tlog)
        self.assertIn("Транзакционные блокировки (TLOCK)", res_tlog)

    def test_generate_bdd_feature(self):
        feat = SidecarCore.generate_bdd_feature("РеализацияТоваровУслуг", "Товары", "ТоварыНаСкладах")
        self.assertIn("# language: ru", feat)
        self.assertIn("Функционал: Проверка РеализацияТоваровУслуг", feat)
        self.assertIn("TODO", feat)
        self.assertNotIn("Тестовый товар", feat)

    def test_analyze_tech_log(self):
        log_sample = """
14:20.123000-8000000,TLOCK,2,process=rphost,Context=Документ.Реализация.Модуль : 142 : Заблокировать(),Regions=Товары,WaitConnections=100
15:02.450000-0,TDEADLOCK,3,process=rphost,Context=Документ.Заказ.Модуль : 88 : Записать(),DeadlockConnectionList=100 102
"""
        diag = SidecarCore.analyze_tech_log(log_sample)
        self.assertEqual(diag["events_count"], 2)
        self.assertEqual(diag["diagnoses_count"], 2)
        cats = [d["category"] for d in diag["diagnoses"]]
        self.assertIn("Транзакционные блокировки (TLOCK)", cats)
        self.assertIn("Взаимные блокировки (TDEADLOCK)", cats)
        self.assertIn("Что проверить", diag["report"])


class TestSidecarHTTPServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Find free port
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            cls.port = s.getsockname()[1]

        cls.config = SidecarConfig(port=cls.port, host="127.0.0.1")
        SidecarHandler.config = cls.config
        cls.server = ThreadingHTTPServer((cls.config.host, cls.config.port), SidecarHandler)
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_health_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/health"
        with urllib.request.urlopen(url) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(data["status"], "ok")
            self.assertEqual(data["service"], "1c-configurator-sidecar")

    def test_audit_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/audit"
        payload = json.dumps({"code": "Предупреждение(\"Тест\");"}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(data["issuesCount"], 1)
            self.assertEqual(data["issues"][0]["rule"], "ITS-UI-003")

    def test_query_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/query"
        payload = json.dumps({"entity": "ЗаказКлиента", "tabular": "Товары", "register": "ТоварыНаСкладах", "fields": ["Номенклатура", "Количество"]}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIn("ПОМЕСТИТЬ ВТ_Товары", data["code"])

    def test_query_refactor_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/query/refactor"
        raw_query = """
        ВЫБРАТЬ Док.Номенклатура ИЗ Документ.Реализация.Товары КАК Док
        ЛЕВОЕ СОЕДИНЕНИЕ РегистрНакопления.ТоварыНаСкладах.Остатки(&Период, ) КАК Остатки ПО Док.Номенклатура = Остатки.Номенклатура
        """
        payload = json.dumps({"query": raw_query}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIn("ПОМЕСТИТЬ ВТ_Остатки", data["refactoredQuery"])
            self.assertIn("ИНДЕКСИРОВАТЬ ПО", data["refactoredQuery"])

    def test_extension_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/extension"
        payload = json.dumps({"method": "РассчитатьСкидки", "directive": "Вместо"}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIn('&Вместо("РассчитатьСкидки")', data["code"])

    def test_bdd_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/bdd"
        payload = json.dumps({"entity": "ЗаказКлиента", "tabular": "Товары", "register": "ТоварыНаСкладах", "fields": ["Номенклатура", "Количество"]}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertIn("Функционал: Проверка ЗаказКлиента", data["feature"])

    def test_techlog_endpoint(self):
        url = f"http://127.0.0.1:{self.port}/v1/techlog"
        snippet = "14:20.123000-8000000,TLOCK,2,process=rphost,Context=Док : 10 : Блокировать(),Regions=Товары,WaitConnections=1"
        payload = json.dumps({"rawLog": snippet}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(data["events_count"], 1)
            self.assertEqual(data["diagnoses_count"], 1)
            self.assertIn("Транзакционные блокировки (TLOCK)", data["report"])

    def test_auth_token_enforcement(self):
        SidecarHandler._auth_token = "test-token-xyz"
        url = f"http://127.0.0.1:{self.port}/health"

        # 1. Unauthenticated request must return 401
        try:
            with urllib.request.urlopen(url) as resp:
                self.fail("Expected HTTP 401 without auth token")
        except urllib.error.HTTPError as err:
            self.assertEqual(err.code, 401)

        # 2. Authenticated request with Bearer token must succeed
        req = urllib.request.Request(url, headers={"Authorization": "Bearer test-token-xyz"})
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)

        # Reset
        SidecarHandler._auth_token = ""

    def test_oversized_request_is_rejected(self):
        url = f"http://127.0.0.1:{self.port}/v1/audit"
        payload = b"{}"
        req = urllib.request.Request(
            url,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Content-Length": str(SidecarHandler.max_body_bytes + 1),
            },
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req)
        self.assertEqual(ctx.exception.code, 413)

    def test_invalid_query_arguments_return_400(self):
        url = f"http://127.0.0.1:{self.port}/v1/query"
        for body in ({}, [], {"entity": "Заказ", "tabular": "Товары", "register": "Остатки"}):
            req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(req)
            self.assertEqual(error.exception.code, 400)

    def test_untrusted_browser_origin_is_rejected(self):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/v1/audit", data=b'{"code":"x"}', headers={"Content-Type":"application/json", "Origin":"http://localhost.evil.example"}, method="POST")
        with self.assertRaises(urllib.error.HTTPError) as error:
            urllib.request.urlopen(req)
        self.assertEqual(error.exception.code, 403)

    def test_unrecognized_and_fast_logs_are_not_incidents(self):
        for text in ("not a log", "00:01.000000-1,DBPOSTGR,1,Sql=SELECT 1"):
            result = SidecarCore.analyze_tech_log(text)
            self.assertEqual(result["diagnoses_count"], 0)
            self.assertNotIn("✅", result["report"])



if __name__ == "__main__":
    unittest.main()
