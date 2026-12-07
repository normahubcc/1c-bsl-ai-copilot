"""Unit tests for 1C Configurator Global Sidecar."""

import json
import io
import os
import socket
import ssl
import http.client
import threading
import time
import urllib.error
import urllib.request
import unittest
from unittest import mock

from sidecar import SIDECAR_VERSION
from sidecar.config import SidecarConfig
from sidecar.core import SidecarCore, _NoGatewayRedirect, _read_gateway_body, _restore_redacted, _scrub_outbound_prompts, _validate_base_url
from sidecar.server import ThreadingHTTPServer, SidecarHandler, _safe_opt_int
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

    def test_call_normahub_llm_allows_custom_https_byom(self):
        success = json.dumps({"choices": [{"finish_reason": "stop", "message": {"content": "Готово"}}]}).encode()
        with mock.patch("sidecar.core._open_gateway", return_value=io.BytesIO(success)) as open_url:
            res = SidecarCore.call_normahub_llm(
                api_key="byom-key",
                base_url="https://llm.company.example/openai/v1/",
                model="deepseek-v4.1-flash-1017",
                system_prompt="test",
                user_prompt="test",
            )
            self.assertEqual(res, "Готово")
            req = open_url.call_args.args[0]
            self.assertEqual(req.full_url, "https://llm.company.example/openai/v1/chat/completions")
            self.assertEqual(req.headers.get("Authorization"), "Bearer byom-key")

    def test_call_normahub_llm_allows_loopback_http_with_empty_key(self):
        success = json.dumps({"choices": [{"finish_reason": "stop", "message": {"content": "Локально"}}]}).encode()
        for url in ("http://127.0.0.1:11434/v1", "http://localhost:1234/v1", "http://[::1]:11434/v1"):
            with mock.patch("sidecar.core._open_gateway", return_value=io.BytesIO(success)) as open_url:
                res = SidecarCore.call_normahub_llm(
                    api_key="",
                    base_url=url,
                    model="llama3.1",
                    system_prompt="test",
                    user_prompt="test",
                )
                self.assertEqual(res, "Локально")
                req = open_url.call_args.args[0]
                self.assertNotIn("Authorization", req.headers)

    def test_call_normahub_llm_rejects_blocked_schemes_and_metadata_ip(self):
        blocked = [
            "file:///etc/passwd",
            "ftp://example.com/v1",
            "http://remote-plain-http.example.com/v1",
            "http://169.254.169.254/latest/meta-data",
            "https://169.254.169.254/v1",
            "https://[::ffff:169.254.169.254]/v1",
            "https://2852039166/v1",
        ]
        for bad_url in blocked:
            with self.assertRaises(ValueError, msg=bad_url):
                SidecarCore.call_normahub_llm(
                    api_key="secret",
                    base_url=bad_url,
                    model="deepseek-v4.1-flash-1017",
                    system_prompt="test",
                    user_prompt="test",
                )
        with self.assertRaises(ValueError):
            SidecarCore.call_normahub_llm(
                api_key="",
                base_url="https://api.openai.com/v1",
                model="gpt-4o",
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
                self.assertEqual(payload["reasoning_effort"], "none")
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
            self.assertEqual(data["version"], SIDECAR_VERSION)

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

    def test_require_auth_blocks_empty_token(self):
        SidecarHandler._auth_token = ""
        SidecarHandler._require_auth = True
        url = f"http://127.0.0.1:{self.port}/health"
        try:
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(url)
            self.assertEqual(ctx.exception.code, 401)
        finally:
            SidecarHandler._require_auth = False

    def test_phase2_skd_cfe_and_logcfg(self):
        cfg = SidecarCore.generate_logcfg(preset="locks", history_hours=12)
        self.assertIn("TLOCK", cfg["xml"])
        self.assertIn('history="12"', cfg["xml"])

        skd = SidecarCore.inspect_skd(schema_xml='<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Данные</name><query>ВЫБРАТЬ * ИЗ РегистрНакопления.Товары.Остатки()</query></dataSet></DataCompositionSchema>')
        self.assertTrue(skd["schemaRecognized"])
        self.assertTrue(any(i["code"] == "SKD-OPT-001" for i in skd["issues"]))

        upg = SidecarCore.analyze_cfe_upgrade(
            extension_module_code='&ИзменениеИКонтроль("Тест")\nПроцедура Расш_Тест()\nКонецПроцедуры',
            new_vendor_module_code='Процедура Другой() Экспорт\nКонецПроцедуры',
        )
        self.assertEqual(upg["criticalCount"], 1)
        self.assertEqual(upg["conflicts"][0]["code"], "CFE-UPG-001")

    def test_unrecognized_and_fast_logs_are_not_incidents(self):
        for text in ("not a log", "00:01.000000-1,DBPOSTGR,1,Sql=SELECT 1"):
            result = SidecarCore.analyze_tech_log(text)
            self.assertEqual(result["diagnoses_count"], 0)
            self.assertNotIn("✅", result["report"])

    def test_phase21_ssrf_dlp_runtime_auth_and_routes(self):
        for bad_url in (
            "https://[fd00:ec2::254]/v1",
            "https://metadata.google.internal./v1",
            "https://100.100.100.200/v1",
            "https://0.0.0.0/v1",
        ):
            with self.assertRaises(ValueError):
                _validate_base_url(bad_url)

        with mock.patch.dict(os.environ, {"NORMAHUB_DLP_ENABLED": "1", "NORMAHUB_DLP_REDACT_PII": "1"}):
            sys_p, usr_p, mapping = _scrub_outbound_prompts(
                "",
                'Pwd=""Secret""""Pass""; postgres://u:PgPwd99@pg/erp; ИНН = "7707083893"',
            )
            self.assertEqual(sys_p, "")
            self.assertNotIn('Secret""""Pass', usr_p)
            self.assertNotIn("PgPwd99", usr_p)
            self.assertNotIn("7707083893", usr_p)
            self.assertIn('Pwd=""<REDACTED_SECRET_', usr_p)
            self.assertGreaterEqual(len(mapping), 3)

        self.assertEqual(_safe_opt_int(None, 24), 24)
        self.assertEqual(_safe_opt_int("12", 24), 12)
        with self.assertRaises(ValueError):
            _safe_opt_int("not-an-int", 24)

        watcher = ClipboardWatcher(SidecarConfig())
        clip_out = watcher.process_text("00:01.000000-2500000,DBPOSTGRS,1,Sql=SELECT 1\n00:02.000000-100,TLOCK,1")
        self.assertIsNotNone(clip_out)
        self.assertIn("DBPOSTGRS", clip_out)

        with mock.patch.dict(os.environ, {"SIDECAR_REQUIRE_AUTH": "1"}):
            SidecarHandler._auth_token = ""
            SidecarHandler._require_auth = False
            with self.assertRaises(urllib.error.HTTPError) as auth_err:
                urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health")
            self.assertEqual(auth_err.exception.code, 401)

        def post_json(path_str, body):
            req = urllib.request.Request(
                f"http://127.0.0.1:{self.port}{path_str}",
                data=json.dumps(body).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))

        st1, d1 = post_json("/v1/query/inspect", {"queryText": "ВЫБРАТЬ Т.Ссылка ИЗ Документ.Заказ КАК Т"})
        self.assertEqual(st1, 200)
        self.assertTrue(d1["recognized"])

        st2, d2 = post_json("/v1/bsp", {"query": "ЗначениеРеквизитаОбъекта"})
        self.assertEqual(st2, 200)
        self.assertGreaterEqual(len(d2.get("results", [])), 1)

        st3, d3 = post_json("/v1/logcfg", {"preset": "slow_sql", "historyHours": None, "slowSqlMs": None})
        self.assertEqual(st3, 200)
        self.assertIn("DBPOSTGRS", d3["xml"])

    def test_multi_provider_dlp_and_openai_reasoning_payload(self):
        fake_google = "AIzaSy" + "DemoKey12345678901234567890123456"
        fake_or = "sk-or-v1-" + "abcdef0123456789abcdef0123456789"
        with mock.patch.dict(os.environ, {"NORMAHUB_DLP_ENABLED": "1"}):
            _, scrubbed, mapping = _scrub_outbound_prompts("", f"G={fake_google}; OR={fake_or}")
            self.assertNotIn(fake_google, scrubbed)
            self.assertNotIn(fake_or, scrubbed)
            self.assertEqual(_restore_redacted(scrubbed, mapping), f"G={fake_google}; OR={fake_or}")

        captured_bodies = []

        class _FakeResp:
            def __init__(self, body_dict):
                self._raw = json.dumps(body_dict).encode("utf-8")
                self._pos = 0
                self.length = len(self._raw)

            def read1(self, n=-1):
                if self._pos >= len(self._raw):
                    return b""
                chunk = self._raw[self._pos:self._pos + (len(self._raw) if n < 0 else n)]
                self._pos += len(chunk)
                self.length -= len(chunk)
                return chunk

            def read(self, n=-1):
                return self.read1(n)

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        def fake_open(req, timeout=60):
            captured_headers.append(dict(req.header_items()))
            captured_bodies.append(json.loads(req.data.decode("utf-8")))
            resp_text = "<think>internal chain of thought</think>\nИтог = 1;"
            return _FakeResp({"choices": [{"finish_reason": "stop", "message": {"content": resp_text}}]})

        captured_headers = []
        with mock.patch("sidecar.core._open_gateway", side_effect=fake_open):
            out_r = SidecarCore.call_normahub_llm("sk-oai-test", "https://api.openai.com/v1", "o4-mini", "sys", "usr", max_tokens=2000)
            self.assertEqual(out_r, "Итог = 1;")
            self.assertEqual(captured_bodies[-1].get("max_completion_tokens"), 2000)
            self.assertNotIn("max_tokens", captured_bodies[-1])
            self.assertNotIn("temperature", captured_bodies[-1])
            ua_headers = {k.lower(): v for k, v in captured_headers[-1].items()}
            self.assertEqual(ua_headers.get("user-agent"), f"NormaHub-1C-Copilot-Sidecar/{SIDECAR_VERSION}")

            out_s = SidecarCore.call_normahub_llm(fake_google, "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-pro", "sys", "usr", max_tokens=1500)
            self.assertEqual(out_s, "Итог = 1;")
            self.assertEqual(captured_bodies[-1].get("max_tokens"), 1500)
            self.assertEqual(captured_bodies[-1].get("temperature"), 0.1)
            self.assertNotIn("max_completion_tokens", captured_bodies[-1])

    def test_dlp_parity_9_patterns_and_anthropic_messages_routing(self):
        tg_token = "123456789:" + "A" * 35
        samples = [
            ('Строка = "Uid=sa;Pwd=""SuperSecret""Pass99""";";', ["SuperSecret", "Pass99"], None),
            ('HTTP = Новый HTTPСоединение("api.corp.local", 443, "svc", "HttpPass!2026");', ["HttpPass!2026"], None),
            ('БД = "postgresql://admin:PgSecret#42@db.corp.local:5432/erp";', ["PgSecret#42"], None),
            ('ИННОрганизации = "7707083893";', ["7707083893"], None),
            ('inner_val = "1234567890";', [], "1234567890"),
            ('СНИЛС = "112-233-445 95";', ["112-233-445 95"], None),
            ('Email = "chief.acc@corp-1c.ru";', ["chief.acc@corp-1c.ru"], None),
            ('Тел = "+7 (999) 123-45-67";', ["123-45-67", "+7 (999) 123-45-67"], None),
            ('Заг = "X-API-Key: VerySecretHeaderKey123";', ["VerySecretHeaderKey123"], None),
            (f'Бот = "{tg_token}";', [tg_token], None),
        ]
        for line, secrets, untouched in samples:
            _, scrubbed, mapping = _scrub_outbound_prompts("", line, redact_pii=True)
            for s in secrets:
                self.assertNotIn(s, scrubbed, msg=f"Leaked {s} in {scrubbed}")
            if untouched:
                self.assertIn(untouched, scrubbed)
            self.assertEqual(_restore_redacted(scrubbed, mapping), line)

        class _AnthropicResp:
            def __init__(self, body_dict):
                self._raw = json.dumps(body_dict).encode("utf-8")
                self._pos = 0
                self.length = len(self._raw)

            def read1(self, n=-1):
                if self._pos >= len(self._raw):
                    return b""
                chunk = self._raw[self._pos:self._pos + (len(self._raw) if n < 0 else n)]
                self._pos += len(chunk)
                self.length -= len(chunk)
                return chunk

            def read(self, n=-1):
                return self.read1(n)

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        captured = []

        def fake_open_anthropic(req, timeout=60):
            captured.append((req.full_url, {k.lower(): v for k, v in req.header_items()}, json.loads(req.data.decode("utf-8"))))
            if captured[-1][2].get("max_tokens") == 99:
                return _AnthropicResp({"stop_reason": "max_tokens", "content": [{"type": "text", "text": "Part"}]})
            return _AnthropicResp({"stop_reason": "end_turn", "content": [{"type": "text", "text": "Возврат Х * 2;"}]})

        with mock.patch("sidecar.core._open_gateway", side_effect=fake_open_anthropic):
            res = SidecarCore.call_normahub_llm(
                "nr_hub_fake_anthropic_test_1234",
                "https://api.normahub.cc/v1",
                "claude-opus-5-5",
                "System BSL",
                "User BSL",
                max_tokens=1500,
            )
            self.assertEqual(res, "Возврат Х * 2;")
            url, hdrs, body = captured[-1]
            self.assertEqual(url, "https://api.normahub.cc/v1/messages")
            self.assertEqual(hdrs.get("anthropic-version"), "2023-06-01")
            self.assertEqual(hdrs.get("x-api-key"), "nr_hub_fake_anthropic_test_1234")
            self.assertEqual(body.get("system"), "System BSL")
            self.assertEqual(body.get("messages"), [{"role": "user", "content": "User BSL"}])

            with self.assertRaises(RuntimeError):
                SidecarCore.call_normahub_llm(
                    "nr_hub_fake_anthropic_test_1234",
                    "https://api.normahub.cc/v1",
                    "claude-opus-5-5",
                    "sys",
                    "usr",
                    max_tokens=99,
                )

    def test_attempt_timeout_scaling_and_env_override(self):
        from sidecar.core import _resolve_attempt_timeout_sec
        with mock.patch.dict(os.environ, {"SIDECAR_LLM_TIMEOUT_SEC": ""}):
            self.assertEqual(_resolve_attempt_timeout_sec("gpt-6.2-sol"), 150)
            self.assertEqual(_resolve_attempt_timeout_sec("gemini-4-carbon"), 150)
            self.assertEqual(_resolve_attempt_timeout_sec("claude-opus-5-5"), 120)
            self.assertEqual(_resolve_attempt_timeout_sec("gpt-6.1-sol"), 90)
            self.assertEqual(_resolve_attempt_timeout_sec("deepseek-v4.1-flash-1017"), 75)
        with mock.patch.dict(os.environ, {"SIDECAR_LLM_TIMEOUT_SEC": "180"}):
            self.assertEqual(_resolve_attempt_timeout_sec("deepseek-v4.1-flash-1017"), 180)
        with mock.patch.dict(os.environ, {"SIDECAR_LLM_TIMEOUT_SEC": "5"}):
            self.assertEqual(_resolve_attempt_timeout_sec("gpt-6.1-sol"), 15)
        with mock.patch.dict(os.environ, {"SIDECAR_LLM_TIMEOUT_SEC": "999"}):
            self.assertEqual(_resolve_attempt_timeout_sec("gpt-6.1-sol"), 300)

    def test_persistent_worker_reuse_and_clipboard_markers(self):
        from sidecar.clipboard_watcher import ClipboardWatcher, has_explicit_marker
        self.assertFalse(has_explicit_marker("Процедура Обычная()\nКонецПроцедуры"))
        self.assertTrue(has_explicit_marker("// запрос остатки товаров"))
        self.assertTrue(has_explicit_marker("// yaxunit ОбработкаПроведения"))
        self.assertTrue(has_explicit_marker("// аудит\nПредупреждение(\"x\");"))

        watcher = ClipboardWatcher(SidecarConfig())
        yax_out = watcher.process_text("// yaxunit Сложить\nФункция Сложить(А, Б) Экспорт\nВозврат А + Б;\nКонецФункции")
        self.assertIsNotNone(yax_out)
        self.assertIn("ИсполняемыеСценарии", yax_out)

        cfg_ai = SidecarConfig(
            api_key="nr_hub_fake_sidecar_cli",
            base_url="https://api.normahub.cc/v1",
            autocomplete_model="deepseek-v4.1-flash-1017",
            reasoning_model="deepseek-v4.1-flash-1017",
        )
        watcher_ai = ClipboardWatcher(cfg_ai)
        with mock.patch("sidecar.core.SidecarCore.complete_1c_task", return_value="Запрос = Новый Запрос;") as mocked_task:
            nl_q = watcher_ai.process_text("// запрос остатки товаров по складам")
            self.assertEqual(nl_q, "Запрос = Новый Запрос;")
            mocked_task.assert_called_once()
        with mock.patch("sidecar.core.SidecarCore.complete_1c_task", return_value="Код подсчитывает сумму"):
            exp = watcher_ai.process_text("// объясни\nА = 1 + 2;")
            self.assertEqual(exp, "// Код подсчитывает сумму")

        # Warm worker reuse across consecutive calls
        res1 = SidecarCore.generate_skd("ВЫБРАТЬ Ссылка ИЗ Справочник.Номенклатура", "Тест")
        res2 = SidecarCore.generate_module_passport("Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры", "Док")
        self.assertIn("<DataCompositionSchema", res1["xml"])
        self.assertIn("flowchart LR", res2["mermaidDiagram"])


    def test_roadmap_new_endpoints(self):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        cfg = SidecarConfig(port=port, host="127.0.0.1", api_key="nr_hub_fake_test_key")
        prev_cfg = SidecarHandler.config
        SidecarHandler.config = cfg
        srv = ThreadingHTTPServer(("127.0.0.1", port), SidecarHandler)
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        time.sleep(0.05)
        try:
            def post(route, body):
                req = urllib.request.Request(
                    f"http://127.0.0.1:{port}{route}",
                    data=json.dumps(body).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req) as resp:
                    self.assertEqual(resp.status, 200)
                    return json.loads(resp.read().decode("utf-8"))

            skd = post("/v1/skd/generate", {"queryText": "ВЫБРАТЬ Ссылка, Сумма ИЗ Док.А"})
            self.assertIn("<DataCompositionSchema", skd["xml"])
            form_res = post("/v1/form/inspect", {"formXml": "<Form><Attributes><Attribute name='Список' id='1'><Type><v8:Type>cfg:DynamicList</v8:Type></Type><Settings><CustomQuery>true</CustomQuery></Settings></Attribute></Attributes></Form>"})
            self.assertTrue(form_res["recognized"])
            pass_res = post("/v1/passport", {"code": "Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры", "moduleName": "Док"})
            self.assertIn("## Бизнес-паспорт", pass_res["report"])
            yax_res = post("/v1/yaxunit", {"code": "Функция Ф() Экспорт\nВозврат 1;\nКонецФункции"})
            self.assertIn("ИсполняемыеСценарии", yax_res["code"])
            with mock.patch("sidecar.core.SidecarCore.complete_1c_task", return_value="ВЫБРАТЬ 1"):
                task_res = post("/v1/task", {"prompt": "запрос", "mode": "query"})
                self.assertEqual(task_res["result"], "ВЫБРАТЬ 1")
        finally:
            srv.shutdown()
            srv.server_close()
            SidecarHandler.config = prev_cfg

    def test_phase_a_security_and_watcher_regressions(self):
        from sidecar.clipboard_watcher import ClipboardWatcher, has_explicit_marker
        from sidecar.core import _scrub_outbound_prompts, _validate_base_url, SidecarCore

        # 1. Word-boundary & colon syntax check on clipboard triggers
        self.assertTrue(has_explicit_marker("// запрос: выбрать остатки"))
        self.assertTrue(has_explicit_marker("// ии: проверь код"))
        self.assertTrue(has_explicit_marker("// yaxunit: Рассчитать"))
        self.assertFalse(has_explicit_marker("// иишник это просто комментарий"))
        watcher = ClipboardWatcher(SidecarConfig(api_key="", base_url="https://api.normahub.cc/v1"))
        yax_out = watcher.process_text("// yaxunit: Рассчитать\nФункция Рассчитать() Экспорт\nВозврат 1;\nКонецФункции")
        self.assertIsNotNone(yax_out)
        self.assertIn("ИсполняемыеСценарии", yax_out or "")

        # 2. Hardened DLP: unquoted Pwd, mongodb+srv, Luhn PAN, placeholder collision avoidance
        raw = (
            "<REDACTED_SECRET_1>\n"
            "Pwd=SidecarPass#9!;Server=10.1.2.3\n"
            "mongodb+srv://u:MongoSec88@db.local/app\n"
            "goodPan=4111111111111111 badPan=4111111111111112"
        )
        _sys_p, scrubbed, mapping = _scrub_outbound_prompts("sys", raw, redact_pii=True)
        self.assertNotIn("SidecarPass#9!", scrubbed)
        self.assertNotIn("MongoSec88", scrubbed)
        self.assertNotIn("4111111111111111", scrubbed)
        self.assertIn("4111111111111112", scrubbed)
        self.assertIn("<REDACTED_SECRET_2>", scrubbed)
        self.assertEqual(_restore_redacted(scrubbed, mapping), raw)

        # 3. SSRF endpoint check + think-block stripped before DLP restoration
        with self.assertRaises(ValueError):
            _validate_base_url("http://169.254.169.254/latest/meta-data")
        captured_headers = {}

        import io

        class _FakeResp:
            status = 200
            headers = {}

            def __init__(self, body: bytes):
                self._buf = io.BytesIO(body)

            def read(self, n: int = -1) -> bytes:
                return self._buf.read(n)

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        def fake_urlopen(req, timeout=None):
            captured_headers.update({k.lower(): v for k, v in req.header_items()})
            return _FakeResp(json.dumps({
                "choices": [{"message": {"content": "<think>secret <REDACTED_SECRET_1></think>\nPwd=Safe!1"}}],
            }).encode("utf-8"))

        with mock.patch("sidecar.core.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 443))]):
            with mock.patch("sidecar.core._open_gateway", side_effect=fake_urlopen):
                res = SidecarCore.call_normahub_llm(
                    "nr_hub" + "_fake_key",
                    "https://api.openai.com/v1",
                    "gpt-4.1",
                    "sys",
                    "Pwd=Safe!1",
                )
        self.assertNotIn("authorization", captured_headers, "nr_hub_* key must not leak to non-Norma endpoint")
        self.assertEqual(res, "Pwd=Safe!1")

    def test_frozen_pyinstaller_runtime_resolution(self):
        import sys
        import tempfile
        from pathlib import Path
        from sidecar.core import _resolve_toolbox_runtime

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fake_meipass = root / "_mei"
            (fake_meipass / "dist").mkdir(parents=True)
            bundle = fake_meipass / "dist" / "toolbox-cli.js"
            bundle.write_text("// bundle", encoding="utf-8")
            bundled_node = fake_meipass / ("node.exe" if os.name == "nt" else "node")
            bundled_node.write_text("", encoding="utf-8")

            with (
                mock.patch.dict(os.environ, {"NORMAHUB_NODE": ""}, clear=False),
                mock.patch.object(sys, "frozen", True, create=True),
                mock.patch.object(sys, "_MEIPASS", str(fake_meipass), create=True),
                mock.patch("sidecar.core.shutil.which", return_value=None),
            ):
                node_bin, resolved_bundle = _resolve_toolbox_runtime()
                self.assertEqual(node_bin, str(bundled_node))
                self.assertEqual(resolved_bundle, bundle)

    def test_configure_stdio_utf8_on_cp1252_stream(self):
        import io
        import sys
        from sidecar.main import _configure_stdio_utf8

        raw_buf = io.BytesIO()
        cp1252_wrapper = io.TextIOWrapper(raw_buf, encoding="cp1252")
        with mock.patch.object(sys, "stdout", cp1252_wrapper):
            _configure_stdio_utf8()
            print("Найдено замечаний: 1 ✓")
            cp1252_wrapper.flush()
        self.assertEqual(raw_buf.getvalue().decode("utf-8").strip(), "Найдено замечаний: 1 ✓")


if __name__ == "__main__":
    unittest.main()
