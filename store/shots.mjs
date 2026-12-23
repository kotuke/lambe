// Снимки для магазина, 1280×800: SITE=store/demo HOST_NAME=fieldnotes.example SIZE=1280x800x1 node store/shots.mjs <программа с движком> store/images
import { click, go, inside, js, press, register, shot, sleep, stop, until } from '../test/chrome-lab.mjs';

register();
await go('index.html');
await press();
await until(async () => (await inside('lambe-toast'))?.includes('Страница переведена'));
await sleep(500);
await shot('1-translated');
await click(1280 - 30 - 14, 800 - 20 - 128 + 22).catch(() => {});
await sleep(7000);
const [x, y] = await js(`(() => {
  const node = document.querySelector('#spring strong').firstChild;
  const range = document.createRange(); range.selectNodeContents(node);
  getSelection().removeAllRanges(); getSelection().addRange(range);
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
  const box = range.getBoundingClientRect(); return [box.right + 20, box.bottom + 24];
})()`);
await sleep(400);
await click(x, y);
await until(async () => (await inside('lambe-explain'))?.length > 60);
await sleep(500);
await shot('2-explain');
await stop(0);
