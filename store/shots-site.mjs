// Снимки для README и kotuke.ru, в светлой и тёмной теме. Для kotuke.ru снимки потом уменьшают до 760 точек в ширину:
// SITE=store/demo HOST_NAME=earthrise.example SIZE=420x651x2 node store/shots-site.mjs <программа с движком> <папка>
import { click, frame, go, HEIGHT, inside, js, press, register, resize, shot, sleep, stop, theme, until, WIDTH } from '../test/chrome-lab.mjs';

register();
await resize(WIDTH, HEIGHT);
for (const look of ['light', 'dark']) {
  await theme(look);
  await go('index.html');
  await shot(`left-${look}`);
  await press();
  if (!await until(async () => (await inside('lambe-toast'))?.includes('Страница переведена'))) throw new Error('Страница не переведена');
  await sleep(500);
  await shot(`center-${look}`);
  await shot(`detail-${look}`, await frame('lambe-toast', 'section'));

  // Панель закрывается сама и не мешает объяснению.
  await sleep(7000);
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
