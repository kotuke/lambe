// Снимки для магазина, 1280×800: SITE=store/demo HOST_NAME=earthrise.example SIZE=1280x800x1 node store/shots.mjs <программа с движком> store/images
import { click, go, said, HEIGHT, inside, js, picture, press, register, resize, shot, sleep, stop, until, WIDTH } from '../test/chrome-lab.mjs';

const translate = async () => {
  await press();
  if (!await until(async () => (await said())?.includes('Страница переведена'))) throw new Error('Страница не переведена');
  await sleep(500);
};

register();
// Одна и та же узкая страница до и после перевода, рядом.
await resize(570, 650);
await go('index.html');
const before = await picture();
await translate();
await click(570 - 44, 650 - 44);
await sleep(300);
const after = await picture();
await resize(WIDTH, HEIGHT);
await go('pair.html');
await js(`Promise.all(Object.entries(${JSON.stringify({ before, after })}).map(([id, data]) => {
  const image = document.getElementById(id); image.src = 'data:image/png;base64,' + data; return image.decode();
}))`);
await shot('1-translated');

await go('index.html');
await translate();
await sleep(7000);
const [x, y] = await js(`(() => {
  const node = document.querySelector('#camera strong').firstChild;
  const range = document.createRange(); range.selectNodeContents(node);
  getSelection().removeAllRanges(); getSelection().addRange(range);
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
  const box = range.getBoundingClientRect(); return [box.right + 20, box.bottom + 24];
})()`);
await sleep(400);
await click(x, y);
if (!await until(async () => (await inside('lambe-explain'))?.length > 60)) throw new Error('Объяснение не открылось');
await sleep(500);
await shot('2-explain');
await stop(0);
