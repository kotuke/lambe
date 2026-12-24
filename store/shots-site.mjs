// Снимки для README и kotuke.ru, в светлой и тёмной теме. Для kotuke.ru снимки потом уменьшают до 760 точек в ширину:
// SITE=store/demo HOST_NAME=earthrise.example SIZE=420x651x2 node store/shots-site.mjs <программа с движком> <папка>
import { click, frame, go, HEIGHT, inside, js, key, move, press, register, resize, said, send, shot, sleep, stop, tab, theme, until, WIDTH } from '../test/chrome-lab.mjs';

/** Меню вместе с круглой кнопкой, без страницы под ними. Поля нужны тени: у края окна она обрезалась бы. */
const cutout = async (name, margin = 40) => {
  const paint = (color) => send('Emulation.setDefaultBackgroundColorOverride', color ? { color } : {}, tab);
  await js(`(() => {
    const host = document.querySelector('#lambe-toast');
    host.style.cssText = 'position: fixed; inset: 0 ${margin}px ${margin}px 0; transform: translateZ(0)';
    const style = document.createElement('style'); style.id = 'cutout';
    style.textContent = 'html, body { background: none !important } body { visibility: hidden !important }';
    document.head.append(style);
  })()`);
  await paint({ r: 0, g: 0, b: 0, a: 0 });
  await sleep(300);
  const menu = await frame('lambe-toast', 'section');
  const button = await frame('lambe-toast', 'fab');
  await shot(name, { x: menu.x - margin, y: menu.y - margin, width: menu.width + margin * 2, height: button.y + button.height - menu.y + margin * 2 });
  await paint();
  await js(`document.querySelector('#lambe-toast').style.cssText = ''; document.querySelector('#cutout').remove()`);
};

register();
await resize(WIDTH, HEIGHT);
for (const look of ['light', 'dark']) {
  await theme(look);
  await go('index.html');
  await shot(`left-${look}`);
  await press();
  if (!await until(async () => (await said())?.includes('Страница переведена'))) throw new Error('Страница не переведена');
  await sleep(500);
  await shot(`button-${look}`);
  await click(WIDTH - 44, HEIGHT - 44);
  await move(WIDTH - 300, 40);
  await sleep(300);
  await shot(`center-${look}`);
  await cutout(`detail-${look}`);

  // Кнопка исчезает сама и не мешает объяснению.
  await key('Escape', 27);
  await until(async () => await inside('lambe-toast') === null, 8000);
  // Для kotuke.ru: там поверх этого снимка лежит detail со своей кнопкой.
  await shot(`plain-${look}`);
  await js(`(() => {
    const range = document.createRange(); range.selectNodeContents(document.querySelector('#camera strong').firstChild);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
  })()`);
  await sleep(400);
  const ask = await frame('lambe-explain', 'ask');
  await click(ask.x + ask.width / 2, ask.y + ask.height / 2);
  if (!await until(async () => (await inside('lambe-explain'))?.length > 60)) throw new Error('Объяснение не открылось');
  await sleep(500);
  await shot(`right-${look}`);
}
await stop(0);
