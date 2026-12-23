import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { appcast, notes, sections } from '../scripts/appcast.mjs';

const changelog = `# Изменения

## Следующая версия

- Ещё не вышло.

## 0.6.0

- Кнопка \`A & B\` <новая>.
- Второе.

## 0.5.0

Пояснение.

- Старое.
`;

test('в список попадают выпускаемая версия и всё, что старше', () => {
  assert.deepEqual(sections(changelog, '0.6.0').map(({ version }) => version), ['0.6.0', '0.5.0']);
  assert.ok(!notes(changelog, '0.6.0').includes('Ещё не вышло'));
  assert.throws(() => sections(changelog, '0.7.0'), /нет раздела 0\.7\.0/);
});

test('разметка экранируется, пункты собираются в список', () => {
  const html = notes(changelog, '0.6.0');
  assert.ok(html.includes('<section data-sparkle-version="0.6.0"><h2>0.6.0</h2><ul><li>Кнопка <code>A &amp; B</code> &lt;новая&gt;.</li><li>Второе.</li></ul></section>'));
  assert.ok(html.includes('<h2>0.5.0</h2><p>Пояснение.</p><ul><li>Старое.</li></ul>'));
});

test('лента указывает на файл выпуска и требования', () => {
  const xml = appcast({ version: '0.6.0', url: 'https://example.com/a.dmg', signature: 'sparkle:edSignature="x" length="1"', changelog, system: '15.4' });
  for (const part of ['<sparkle:version>0.6.0</sparkle:version>', '<sparkle:minimumSystemVersion>15.4<', '<enclosure url="https://example.com/a.dmg" sparkle:edSignature="x" length="1"']) assert.ok(xml.includes(part), part);
});

test('Sparkle сравнивает номер сборки, поэтому он совпадает с версией', () => {
  const project = readFileSync(join(import.meta.dirname, '../app/Lambe.xcodeproj/project.xcproj'), 'utf8');
  assert.deepEqual([...new Set(project.match(/"CURRENT_PROJECT_VERSION": "[^"]*"/g))], ['"CURRENT_PROJECT_VERSION": "$(MARKETING_VERSION)"']);
});
