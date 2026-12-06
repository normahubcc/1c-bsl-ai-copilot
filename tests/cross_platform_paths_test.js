// Cross-platform paths, Cyrillic + spaces + parentheses directories, .normahubignore, MCP path-jail, and CRLF invariance tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const api = {
  Uri: { parse: v => ({ toString: () => String(v), fsPath: String(v) }) },
  workspace: { isTrusted: true, getConfiguration: () => ({ get: (_k, d) => d }) },
};
const load = Module._load;
Module._load = function (name, ...args) {
  return name === 'vscode' ? api : load.call(this, name, ...args);
};

const { isPathIgnoredForAi, assertAllowedMcpPath, assertInsideWorkspace } = require('../out/shared/security/ignorePolicy');
const { StandardsChecker } = require('../out/standardsChecker');
const { BSLTokenizer } = require('../out/bslTokenizer');
const { MetadataScanner } = require('../out/metadataScanner');
Module._load = load;

async function run() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), '1c-xplat-'));
  const wsDir = path.join(tmpBase, 'Проект 1С (тест)');
  const evilSibling = path.join(tmpBase, 'Проект 1С (тест)-evil');
  fs.mkdirSync(path.join(wsDir, 'Documents'), { recursive: true });
  fs.mkdirSync(path.join(wsDir, 'Секреты'), { recursive: true });
  fs.mkdirSync(evilSibling, { recursive: true });

  try {
    const bslRel = path.join('Documents', 'Sales.bsl');
    const bslAbs = path.join(wsDir, bslRel);
    const secretAbs = path.join(wsDir, 'Секреты', 'Keys.bsl');
    const secretExtAbs = path.join(wsDir, 'Documents', 'Creds.secret.bsl');
    const evilFile = path.join(evilSibling, 'leak.bsl');
    const lfModule = 'Процедура Тест()\n    Предупреждение("Тест");\nКонецПроцедуры\n';
    const crlfModule = lfModule.replace(/\n/g, '\r\n');

    fs.writeFileSync(path.join(wsDir, '.normahubignore'), 'Секреты/\r\n*.secret.bsl\r\n', 'utf8');
    fs.writeFileSync(bslAbs, crlfModule, 'utf8');
    fs.writeFileSync(secretAbs, '// top secret', 'utf8');
    fs.writeFileSync(secretExtAbs, '// hidden creds', 'utf8');
    fs.writeFileSync(evilFile, '// outside workspace', 'utf8');

    // 1. .normahubignore inside Cyrillic + spaces + parentheses directory with CRLF rules
    assert.equal(isPathIgnoredForAi(secretAbs, wsDir), true);
    assert.equal(isPathIgnoredForAi(secretExtAbs, wsDir), true);
    assert.equal(isPathIgnoredForAi(bslAbs, wsDir), false);

    // 2. MCP path-jail: allow inside wsDir, reject .. traversal, sibling prefix attack, and UNC paths
    assert.equal(assertInsideWorkspace(bslAbs, wsDir), fs.realpathSync(bslAbs));
    assert.equal(assertAllowedMcpPath(bslAbs, wsDir), fs.realpathSync(bslAbs));
    assert.throws(() => assertInsideWorkspace(path.join(wsDir, '..', 'outside.bsl'), wsDir), /Path-Jail/);
    assert.throws(() => assertInsideWorkspace(evilFile, wsDir), /Path-Jail/);
    assert.throws(() => assertAllowedMcpPath(evilFile, wsDir), /Path-Jail/);
    assert.throws(() => assertAllowedMcpPath('\\\\evil-share\\1c\\Secret.bsl', wsDir), /Path-Jail/);

    // 3. CRLF vs LF invariance in StandardsChecker & BSLTokenizer
    const lfIssues = StandardsChecker.auditCode(lfModule);
    const crlfIssues = StandardsChecker.auditCode(crlfModule);
    assert.equal(crlfIssues.length, lfIssues.length);
    assert.equal(crlfIssues[0].rule, lfIssues[0].rule);
    assert.equal(crlfIssues[0].line, lfIssues[0].line, 'CRLF line numbers must match LF line numbers');

    const nonWs = toks => toks.filter(t => t.type !== 'WHITESPACE').map(t => `${t.type}:${t.value}`);
    const lfToks = nonWs(BSLTokenizer.tokenize(lfModule));
    const crlfToks = nonWs(BSLTokenizer.tokenize(crlfModule));
    assert.deepEqual(crlfToks, lfToks, 'BSLTokenizer non-whitespace tokens must be invariant across LF/CRLF');

    // 4. CRLF Configuration.xml parsing inside Cyrillic + spaces + parentheses folder
    const cfgXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<MetaDataObject>',
      '  <Configuration>',
      '    <Properties><Name>ТестКонфигурацияCRLF</Name></Properties>',
      '    <ChildObjects>',
      '      <Document>ЗаказПокупателя</Document>',
      '      <CommonModule>ОбщегоНазначенияТест</CommonModule>',
      '    </ChildObjects>',
      '  </Configuration>',
      '</MetaDataObject>',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(wsDir, 'Configuration.xml'), cfgXml, 'utf8');
    const docXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<MetaDataObject>',
      '  <Document>',
      '    <Properties><Name>ЗаказПокупателя</Name></Properties>',
      '    <ChildObjects><Attribute><Properties><Name>Организация</Name></Properties></Attribute></ChildObjects>',
      '  </Document>',
      '</MetaDataObject>',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(wsDir, 'Documents', 'ЗаказПокупателя.xml'), docXml, 'utf8');
    MetadataScanner.clearCache(wsDir);
    const meta = await MetadataScanner.scanWorkspace(wsDir);
    assert.equal(meta.isDemoFallback, false);
    assert.equal(meta.name, 'ТестКонфигурацияCRLF');
    const orderDoc = meta.objects.find(o => o.kind === 'Документ' && o.name === 'ЗаказПокупателя');
    assert.ok(orderDoc, JSON.stringify(meta.objects));
    assert.ok(orderDoc.fields.some(f => f.name === 'Организация'), JSON.stringify(orderDoc));

    console.log('Cross-platform paths & CRLF test: Cyrillic/spaces/parens folder, .normahubignore, MCP path-jail, CRLF audit/tokens/metadata passed.');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
