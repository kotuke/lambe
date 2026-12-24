// Content script не может обращаться к нативной части сам: браузер разрешает это
// только background script, поэтому все запросы к модели идут через этот файл.

// Связь с моделью и рисунок кнопки у браузеров разные. Для Chrome их задаёт chrome.js.
const { askNative, showStep } = globalThis.lambePlatform ?? {
  // Safari игнорирует идентификатор приложения, но аргумент обязателен.
  askNative: (message) => browser.runtime.sendNativeMessage('lambe', message),
  showStep: (tabId, step) => browser.action.setIcon({
    tabId, path: step === null ? 'images/toolbar.svg' : `images/progress/${step}.svg`,
  }),
};

browser.action.onClicked.addListener(async (tab) => {
  try {
    // По этой отметке content.js отличает нажатие от автоперевода и переключает перевод и оригинал.
    await browser.scripting.executeScript({ target: { tabId: tab.id }, func: () => { globalThis.__lambeClicked = true; } });
    await inject(tab.id);
  } catch {
    // Служебные страницы браузера закрыты для расширений.
    await setBadge(tab.id, '—');
  }
});

function inject(tabId) {
  return browser.scripting.executeScript({ target: { tabId }, files: ['markup.js', 'phrases.js', 'content.js'] });
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (message.type === 'progress') {
    // Кольцо вокруг буквы показывает долю переведённого, без шага — обычная кнопка.
    showStep(tabId, message.step).catch(() => {});
    return false;
  }
  if (message.type === 'auto') {
    inject(tabId).catch(() => {});
    return false;
  }
  const work = { translate, detect, explain }[message.type](message);
  work.then(sendResponse, (error) => sendResponse({ error: 'other', detail: String(error) }));
  return true;
});

/** Заодно узнаёт выбранную модель: перевод одной модели нельзя показывать под видом другой. */
async function detect({ text }) {
  const reply = await askNative({ action: 'detect', text });
  if (reply?.model !== undefined) await browser.storage.session.set({ model: reply.model });
  return reply;
}

async function translate({ text, lang, title, retry }) {
  const { model } = await browser.storage.session.get('model');
  const key = JSON.stringify([model, lang, title, retry, text]);
  return remember(key, { action: 'translate', text, lang, title, retry });
}

async function explain({ text, context, original, title }) {
  const { model } = await detect({ text });
  return remember(JSON.stringify(['explain', model, title, context, text]), { action: 'explain', text, context, original, title });
}

// storage.session живёт в памяти: текст страниц не попадает на диск
// и переживает выгрузку background script.
async function remember(key, message) {
  const cached = (await browser.storage.session.get(key))[key];
  if (cached !== undefined) return { text: cached };

  const reply = await askNative(message);
  if (reply?.text !== undefined) {
    // Квота может закончиться: тогда начинаем кеш заново.
    await browser.storage.session.set({ [key]: reply.text }).catch(() => browser.storage.session.clear());
  }
  return reply;
}

async function setBadge(tabId, text) {
  if (tabId === undefined) return;
  await browser.action.setBadgeText({ tabId, text }).catch(() => {});
}
