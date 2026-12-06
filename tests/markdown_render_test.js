const assert = require('node:assert/strict');
const {renderExplanationMarkdown: render} = require('../out/shared/markdown/render');

const report = '# Расчёт суммы\n\nФункция **считает** сумму со `скидкой`.\n\n'
  + '| Параметр | Назначение |\n| --- | --- |\n| `Количество` | Число товаров |\n\n'
  + '1. Рассчитать сумму.\n2. Применить скидку.\n\n'
  + '```bsl\nВозврат Окр(Количество * Цена, 2);\n```\n\n> Проверьте результат.\n';
const html = render(report);
for (const tag of ['<h1>', '<strong>', '<code>', '<table>', '<thead>', '<tbody>', '<ol>', '<blockquote>', 'class="language-bsl"']) {
  assert.ok(html.includes(tag), tag);
}
assert.ok(html.includes('Возврат Окр(Количество * Цена, 2);'));
for (const attack of [
  '<script>alert(1)</script>', '<img src=x onerror="alert(1)">',
  '<svg onload="alert(1)"></svg>', '[run](javascript:alert%281%29)',
  '[run](data:text/html;base64,PHNjcmlwdD4=)', '[run](file:///etc/passwd)',
  '[run](command:workbench.action.closeWindow)', '![tracking](https://example.com/pixel.png)',
  '```bsl" onmouseover="alert(1)\n<tag>\n```',
]) {
  const safe = render(attack);
  assert.ok(!/<(?:script|img|svg|iframe)\b/i.test(safe), safe);
  assert.ok(!/href="(?:javascript|data|file|command):/i.test(safe), safe);
  assert.ok(!/<[^>]+?\s(?:onerror|onload|onmouseover)="/i.test(safe), safe);
}
const link = render('[Документация](https://example.com/docs)');
assert.ok(link.includes('target="_blank"'));
assert.ok(link.includes('rel="noopener noreferrer"'));
console.log('Markdown: headings, tables, lists, code, quotes, safe links, raw HTML and image isolation passed.');

if (process.argv.includes('--fixture')) {
  const fs = require('fs');
  const text = report + '\n' + ('Текст объяснения с **выделением** и `кодом`.\n\n'.repeat(25));
  fs.writeFileSync('/tmp/copilot-markdown-fixture.json', JSON.stringify({report: text, reportHtml: render(text)}));
}
