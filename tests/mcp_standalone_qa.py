"""Probe a clean-installed standalone MCP package without repository imports or credentials."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

package = Path(sys.argv[1]).resolve()
manifest = json.loads((package / 'package.json').read_text())
assert manifest['version'] == '0.1.0'
assert not manifest.get('dependencies')
with tempfile.TemporaryDirectory(prefix='own-mcp-clean-') as tmp:
    workspace = Path(tmp)
    (workspace / 'metadata.json').write_text(json.dumps({'name': 'OwnFixture', 'objects': []}))
    calls = {
        '1c_scan_metadata': {'workspacePath': str(workspace)},
        '1c_audit_standards': {'code': 'Предупреждение("own fixture");'},
        '1c_build_batch_query': {'entityName': 'Заказ', 'tabularSection': 'Товары', 'registerName': 'Остатки', 'fields': ['Номенклатура', 'Количество']},
        '1c_inspect_query': {'queryText': 'ВЫБРАТЬ 1 КАК Число'},
        '1c_refactor_query': {'rawQuery': 'ВЫБРАТЬ 1 КАК Число'},
        '1c_generate_extension': {'targetMethod': 'ПриОткрытии', 'moduleType': 'МодульФормы', 'directive': 'Вместо'},
        '1c_bsp_search': {'query': 'ЗначениеРеквизитаОбъекта'},
        '1c_generate_bdd_feature': {'entityName': 'Заказ', 'prompt': 'Сумма дублей 12'},
        '1c_analyze_tech_log': {'rawLog': '00:01.000000-1,DBPOSTGR,1,Sql=SELECT 1'},
        '1c_review_git_diff': {'diffText': 'diff --git a/Module.bsl b/Module.bsl\n+++ b/Module.bsl\n@@ -1,0 +1,1 @@\n+Предупреждение("x");', 'outputFormat': 'sarif'},
        '1c_inspect_skd': {'schemaXml': '<DataCompositionSchema><dataSet xsi:type="DataSetQuery"><name>Данные</name><query>ВЫБРАТЬ Ссылка ИЗ Справочник.Номенклатура</query></dataSet></DataCompositionSchema>'},
        '1c_generate_skd': {'queryText': 'ВЫБРАТЬ Ссылка, Сумма ИЗ Документ.Заказ', 'title': 'ТестСКД'},
        '1c_inspect_managed_form': {'formXml': '<Form><Attributes><Attribute name="Объект" id="1"><Type><v8:Type>cfg:DocumentObject.Заказ</v8:Type></Type></Attribute></Attributes></Form>', 'moduleCode': '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры'},
        '1c_analyze_cfe_upgrade': {'extensionModuleCode': '&После("ОбработкаПроведения")\nПроцедура Расш_ОбработкаПроведения(Отказ, РежимПроведения)\nКонецПроцедуры', 'newVendorModuleCode': 'Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры'},
        '1c_audit_cfe_project_upgrade': {'extensionRootPath': str(workspace), 'newVendorRootPath': str(workspace)},
        '1c_generate_module_passport': {'code': 'Процедура ОбработкаПроведения(Отказ, РежимПроведения) Экспорт\nКонецПроцедуры', 'moduleName': 'Заказ'},
        '1c_generate_yaxunit': {'code': 'Функция Сложить(А, Б) Экспорт\nВозврат А + Б;\nКонецФункции', 'moduleName': 'Математика'},
        '1c_generate_logcfg': {'preset': 'locks'},
    }
    for protocol in ['2024-11-05', '2025-11-25']:
        messages = [dict(jsonrpc='2.0', id=1, method='initialize', params=dict(protocolVersion=protocol, capabilities={}, clientInfo=dict(name='own-clean-qa', version='1.0'))),
                    dict(jsonrpc='2.0', method='notifications/initialized'), dict(jsonrpc='2.0', id=2, method='tools/list', params={})]
        messages += [dict(jsonrpc='2.0', id=i+3, method='tools/call', params=dict(name=name, arguments=args)) for i, (name, args) in enumerate(calls.items())]
        messages += [dict(jsonrpc='2.0', id=99, method='tools/call', params=dict(name='unknown', arguments={})),
                     dict(jsonrpc='2.0', id=100, method='tools/call', params=dict(name='1c_build_batch_query', arguments={})),
                     dict(jsonrpc='2.0', id=101, method='tools/list', params=False)]
        env = {k: os.environ[k] for k in ['PATH', 'LANG', 'LC_ALL', 'SYSTEMROOT'] if k in os.environ}
        run = subprocess.run(['node', str(package / 'bin/mcp-server-1c.js')], cwd=workspace, env=env,
                             input='\n'.join(json.dumps(m, ensure_ascii=False) for m in messages)+'\n', text=True, capture_output=True, timeout=15)
        assert run.returncode == 0
        replies = [json.loads(line) for line in run.stdout.splitlines()]
        by_id = {r['id']: r for r in replies}
        assert by_id[1]['result']['serverInfo']['version'] == manifest['version']
        # Current server explicitly negotiates the older supported protocol.
        assert by_id[1]['result']['protocolVersion'] == '2024-11-05'
        assert {t['name'] for t in by_id[2]['result']['tools']} == set(calls)
        for i in range(3, 3 + len(calls)):
            assert by_id[i].get('result', {}).get('content') and not by_id[i]['result'].get('isError')
        assert by_id[99].get('error') or by_id[99].get('result', {}).get('isError')
        assert by_id[100]['result']['isError']
        assert by_id[101]['error']['code'] == -32602
        assert len(replies) == len(calls) + 5
        print(json.dumps(dict(requestedProtocol=protocol, negotiatedProtocol='2024-11-05', tools=len(calls), invalidCases=3, cleanInstalled=True, modelCalled=False)))
