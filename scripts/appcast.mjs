// Лента обновлений для Sparkle: node scripts/appcast.mjs build/release/Lambe-<версия>.dmg > appcast.xml
// Список изменений берётся из CHANGELOG.md, подпись — ключом из Keychain.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const escape = (text) => text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);
const inline = (text) => escape(text).replace(/`([^`]+)`/g, '<code>$1</code>');

/** Разделы CHANGELOG.md, начиная с выпускаемой версии: [{ version, lines }]. */
export function sections(changelog, version) {
  const all = changelog.split(/^## /m).slice(1).map((part) => {
    const [head, ...lines] = part.trim().split('\n');
    return { version: head.trim(), lines: lines.map((line) => line.trim()).filter(Boolean) };
  });
  const first = all.findIndex((section) => section.version === version);
  if (first < 0) throw new Error(`В CHANGELOG.md нет раздела ${version}.`);
  return all.slice(first);
}

/**
 * Sparkle помечает раздел установленной версии классом sparkle-installed-version.
 * Стили прячут его и всё, что старше, поэтому видны изменения каждой пропущенной версии.
 */
export function notes(changelog, version) {
  const body = sections(changelog, version).map((section) => {
    const items = section.lines.map((line) => (line.startsWith('- ') ? `<li>${inline(line.slice(2))}</li>` : `<p>${inline(line)}</p>`)).join('');
    return `<section data-sparkle-version="${escape(section.version)}"><h2>${escape(section.version)}</h2>${items.replace(/(<li>.*?<\/li>)+/g, '<ul>$&</ul>')}</section>`;
  });
  return `<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><style>
:root { color-scheme: light dark; }
body { margin: 14px 16px; font: 13px/19px -apple-system, sans-serif; }
h2 { margin: 0 0 4px; font-size: 13px; }
ul { margin: 0; padding-left: 18px; }
li + li { margin-top: 3px; }
section + section { margin-top: 14px; }
code { font: 12px ui-monospace, monospace; }
.sparkle-installed-version, .sparkle-installed-version ~ section { display: none; }
</style><body>${body.join('\n')}</body></html>`;
}

/** signature — готовые атрибуты sparkle:edSignature и length, как их печатает sign_update. */
export function appcast({ version, url, signature, changelog, system, date = new Date() }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Lambe</title>
    <item>
      <title>${escape(version)}</title>
      <pubDate>${date.toUTCString()}</pubDate>
      <sparkle:version>${escape(version)}</sparkle:version>
      <sparkle:shortVersionString>${escape(version)}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>${escape(system)}</sparkle:minimumSystemVersion>
      <sparkle:hardwareRequirements>arm64</sparkle:hardwareRequirements>
      <description><![CDATA[${notes(changelog, version).replaceAll(']]>', ']]&gt;')}]]></description>
      <enclosure url="${escape(url)}" ${signature} type="application/octet-stream" />
    </item>
  </channel>
</rss>
`;
}

if (import.meta.main) {
  const dmg = process.argv[2];
  const name = basename(dmg);
  const version = name.match(/^Lambe-(.+)\.dmg$/)[1];
  const project = readFileSync(join(root, 'app/Lambe.xcodeproj/project.xcproj'), 'utf8');
  const signature = execFileSync(join(root, 'vendor/sparkle-tools/sign_update'), [dmg], { encoding: 'utf8' }).trim();
  if (!/^sparkle:edSignature="[^"]+" length="\d+"$/.test(signature)) throw new Error('sign_update не подписал файл.');
  process.stdout.write(appcast({
    version,
    url: `${process.env.DOWNLOADS ?? `https://github.com/kotuke/lambe/releases/download/v${version}`}/${name}`,
    signature,
    changelog: readFileSync(process.env.CHANGELOG ?? join(root, 'CHANGELOG.md'), 'utf8'),
    system: project.match(/"MACOSX_DEPLOYMENT_TARGET": "([^"]+)"/)[1],
  }));
}
