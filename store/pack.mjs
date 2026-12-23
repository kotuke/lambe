// Собирает пакет для Chrome Web Store: node store/pack.mjs
// Ключ из манифеста убираем: магазин назначает его сам. Рисунки, нужные только Safari, не кладём.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'extension');
const { key, ...manifest } = JSON.parse(readFileSync(join(source, 'chrome-manifest.json'), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'lambe-pack-'));
mkdirSync(join(work, 'images'));
for (const file of readdirSync(source).filter((name) => name.endsWith('.js'))) copyFileSync(join(source, file), join(work, file));
for (const file of ['icon-48.png', 'icon-96.png', 'chrome-128.png']) copyFileSync(join(source, 'images', file), join(work, 'images', file));
writeFileSync(join(work, 'manifest.json'), JSON.stringify(manifest, null, 2));

const zip = join(root, 'store', `lambe-chrome-${manifest.version}.zip`);
rmSync(zip, { force: true });
execFileSync('/usr/bin/zip', ['-qrX', zip, '.'], { cwd: work });
rmSync(work, { recursive: true });
console.log(zip);
