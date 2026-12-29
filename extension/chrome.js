// Точка входа для Chrome: service worker. В Safari этот файл не работает.
// Здесь только то, чем Chrome отличается, остальное — в общем background.js.
globalThis.browser ??= chrome;

// background.js загружается в ту же область имён, поэтому всё своё держим внутри функции.
(() => {
  const HOST = 'com.kotuke.lambe';
  // Модель уже выгружена после последнего ответа. Чуть позже закрываем и саму программу.
  const IDLE_MS = 40_000;
  const STEPS = 20;

  let port = null;
  let idleTimer = null;
  let lastId = 0;
  const waiting = new Map(); // id запроса -> resolve

  function connect() {
    const opened = browser.runtime.connectNative(HOST);
    opened.onMessage.addListener(({ id, ...reply }) => {
      waiting.get(id)?.(reply);
      waiting.delete(id);
      if (!waiting.size) idleTimer = setTimeout(() => { port = null; opened.disconnect(); }, IDLE_MS);
    });
    opened.onDisconnect.addListener(() => {
      const reason = browser.runtime.lastError?.message ?? '';
      if (port === opened) port = null;
      // Chrome не нашёл программу или не разрешил к ней обращаться: её подключает приложение Lambe.
      const error = /not found|forbidden/i.test(reason) ? 'host' : 'other';
      for (const resolve of waiting.values()) resolve({ error, detail: reason });
      waiting.clear();
    });
    return opened;
  }

  // sendNativeMessage запускал бы программу и загружал модель на каждый абзац, поэтому соединение одно.
  function askNative(message) {
    clearTimeout(idleTimer);
    return new Promise((resolve) => {
      port ??= connect();
      const id = ++lastId;
      waiting.set(id, resolve);
      port.postMessage({ ...message, id });
    });
  }

  let icon = null;
  let drawing = Promise.resolve();

  /** Chrome не принимает SVG, поэтому кольцо рисуем сами. Очередь сохраняет порядок шагов. */
  function showStep(tabId, step) {
    drawing = drawing.catch(() => {}).then(async () => {
      icon ??= await createImageBitmap(await (await fetch(browser.runtime.getURL('images/icon-96.png'))).blob());
      const size = 32;
      const context = new OffscreenCanvas(size, size).getContext('2d');
      if (step === null) {
        context.drawImage(icon, 0, 0, size, size);
      } else {
        const arc = (part) => {
          context.beginPath();
          context.arc(size / 2, size / 2, size / 2 - 2, -Math.PI / 2, Math.PI * (2 * part - 0.5));
          context.stroke();
        };
        context.drawImage(icon, 6, 6, size - 12, size - 12);
        context.lineWidth = 4;
        // Цвета видны и на светлой, и на тёмной панели Chrome.
        context.strokeStyle = 'rgb(128 128 128 / .4)';
        arc(1);
        context.strokeStyle = '#2fa08a';
        context.lineCap = 'round';
        arc(Math.max(1, step) / STEPS);
      }
      await browser.action.setIcon({ tabId, imageData: { [size]: context.getImageData(0, 0, size, size) } });
    });
    return drawing;
  }

  globalThis.lambePlatform = { askNative, showStep };
})();

importScripts('background.js');
