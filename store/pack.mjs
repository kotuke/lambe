// Собирает пакет для Chrome Web Store: node store/pack.mjs
// Ключ из манифеста убираем: магазин назначает его сам. Рисунки, нужные только Safari, не кладём.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const images = ['images/icon-48.png', 'images/icon-96.png', 'images/chrome-128.png'];

/** Содержимое пакета: имя файла → байты. С тегом — каким пакет был в том выпуске. */
export function contents(tag) {
  const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
  const read = (name) => tag ? git('show', `${tag}:extension/${name}`) : readFileSync(join(root, 'extension', name));
  const names = tag ? git('ls-tree', '--name-only', `${tag}:extension`).toString().split('\n') : readdirSync(join(root, 'extension'));
  const { key, ...manifest } = JSON.parse(read('chrome-manifest.json'));
  const files = new Map([...names.filter((name) => name.endsWith('.js')).sort(), ...images].map((name) => [name, read(name)]));
  return files.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)));
}

export function pack() {
  const files = contents();
  const { version } = JSON.parse(files.get('manifest.json'));
  const work = mkdtempSync(join(tmpdir(), 'lambe-pack-'));
  for (const [name, body] of files) {
    mkdirSync(dirname(join(work, name)), { recursive: true });
    writeFileSync(join(work, name), body);
  }
  const zip = join(root, 'store', `lambe-chrome-${version}.zip`);
  rmSync(zip, { force: true });
  execFileSync('/usr/bin/zip', ['-qrX', zip, '.'], { cwd: work });
  rmSync(work, { recursive: true });
  return { zip, version };
}

if (import.meta.main) console.log(pack().zip);
