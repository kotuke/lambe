// Проверка расширения в настоящем Chrome.
// node test/chrome.mjs [программа с движком] [папка для снимков]. Без программы — подставная.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { click, expectedID, go, id, inside, js, phone, press, program, real, register, shot, shots, sleep, stop, until, worker } from './chrome-lab.mjs';

let failed = 0;
const expect = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail); };

expect('идентификатор совпадает с тем, что в приложении', id === expectedID, id);
const heading = `document.querySelector('h1').textContent`;
const translated = () => js(`/[а-яё]{3}/i.test(${heading})`);
const original = () => js(`!/[а-яё]/i.test(${heading})`);
const panelSays = (text) => async () => (await inside('lambe-toast'))?.includes(text);

await go('page.html');
expect('без нажатия страница не переведена', await original());
await press();
expect('без программы панель объясняет, что делать', await until(panelSays('Chrome не подключён'), 5000), await inside('lambe-toast'));
register();

await go('page.html');
const background = await worker();
await js(`globalThis.icons = []; { const set = chrome.action.setIcon.bind(chrome.action); chrome.action.setIcon = async (details) => {
  const canvas = new OffscreenCanvas(32, 32); canvas.getContext('2d').putImageData(details.imageData[32], 0, 0);
  icons.push(await canvas.convertToBlob().then((blob) => blob.arrayBuffer()).then((data) => btoa(String.fromCharCode(...new Uint8Array(data))))); return set(details); }; }`, background);
await press();
await sleep(800);
await shot('progress');
expect('кнопка переводит страницу', await until(translated));
expect('страница переведена до конца', await until(panelSays('Страница переведена')), await inside('lambe-toast'));
expect('дальний абзац переведён', await js(`/[а-яё]{3}/i.test(document.getElementById('far').textContent)`));
expect('ссылки и код на месте', await js(`document.querySelectorAll('#nav a').length === 3 && document.getElementById('code').textContent.includes('npm install')`));
const icons = await js('icons', background);
expect('кольцо на кнопке менялось и исчезло', icons.length > 2 && icons.at(-1) !== icons.at(-2), icons.length);
if (shots) icons.forEach((data, i) => writeFileSync(join(shots, `icon-${i}.png`), Buffer.from(data, 'base64')));
await shot('translated');

const flip = () => click(1200 - 52, 900 - 45);
await flip();
expect('автоперевод включён', await until(panelSays('переведутся сами'), 3000), await inside('lambe-toast'));
await shot('enabled');
await go('page-next.html');
expect('следующая страница переведена сама', await until(translated));
expect('панель сообщает об автопереводе', await until(panelSays('Переведено автоматически'), 5000), await inside('lambe-toast'));
await js(`chrome.tabs.query({ active: true }).then(([tab]) => inject(tab.id))`, await worker());
await sleep(500);
expect('повторный автозапуск перевод не выключает', await translated());
await click(1200 - 250, 900 - 78);
expect('кнопка в панели показала оригинал', await until(original, 3000));
await click(1200 - 250, 900 - 78);
expect('та же кнопка вернула перевод', await until(translated, 5000));
await go('page-ru.html');
await sleep(1500);
expect('русская страница не тронута', await js(`document.body.textContent.includes('The quick brown fox')`) && await inside('lambe-toast') === null);
await go('page-next.html');
await until(translated);
await flip();
expect('автоперевод выключен', await until(panelSays('выключен'), 3000), await inside('lambe-toast'));
await go('page.html');
await sleep(1000);
expect('после выключения страница не переводится', await original());

const [x, y] = await js(`(() => { const range = document.createRange(); const node = document.getElementById('h1').firstChild; range.setStart(node, 0); range.setEnd(node, 9);
  getSelection().addRange(range); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true })); const box = range.getBoundingClientRect(); return [box.right + 20, box.bottom + 24]; })()`);
await sleep(400);
await click(x, y);
const answered = await until(async () => { const text = await inside('lambe-explain'); return text && !/не удалось|не подключён/i.test(text) && text.length > 15 && !await js(`false`) && (real ? text.length > 60 : text.includes('Подставное')); }, 30_000);
expect('объяснение пришло', answered, await inside('lambe-explain'));
await shot('explain');

await phone(390, 844);
await go('page.html');
const button = () => click(390 - 44, 844 - 44);
await press();
expect('на телефоне меню закрыто, пока не нажата круглая кнопка', await until(translated) && await inside('lambe-toast') === '', await inside('lambe-toast'));
await shot('phone');
await button();
expect('круглая кнопка открыла меню', await until(panelSays('Показать оригинал'), 3000), await inside('lambe-toast'));
await shot('phone-menu');
await sleep(7000);
expect('открытое меню не исчезает', await panelSays('Страница переведена')(), await inside('lambe-toast'));
await click(100, 100);
expect('нажатие мимо закрыло меню', await inside('lambe-toast') === '', await inside('lambe-toast'));
await button();
await click(390 - 200, 844 - 170);
expect('пункт меню показал оригинал', await until(original, 3000), await inside('lambe-toast'));
expect('после выбора меню закрылось', await inside('lambe-toast') === '', await inside('lambe-toast'));
expect('кнопка исчезла после отсчёта', await until(async () => await inside('lambe-toast') === null, 8000), await inside('lambe-toast'));

if (process.env.IDLE) {
  const { execSync } = await import('node:child_process');
  const running = () => { try { return execSync(`pgrep -f ${JSON.stringify(program)}`).toString().trim().split('\n').filter((pid) => pid !== String(process.pid)).length; } catch { return 0; } };
  const before = running();
  await sleep(45_000);
  expect('после простоя программа закрыта', before > 0 && running() < before, `${before} → ${running()}`);
}
console.log(failed ? `Не прошло: ${failed}` : 'Все проверки прошли');
await stop(failed ? 1 : 0);
