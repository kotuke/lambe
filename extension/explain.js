// В Chrome старых версий есть только chrome. Этот файл загружается раньше остальных.
globalThis.browser ??= globalThis.chrome;

(() => {
  // Значок у выделенного текста и окно с объяснением. Файл работает на каждой странице,
  // поэтому до первого выделения ничего не создаёт и не меняет.
  const MIN_LENGTH = 2;
  const MAX_LENGTH = 200;
  const CONTEXT_LENGTH = 700;
  const GAP = 8;

  let ui = null;
  let anchor = null; // Range выделения, у которого стоит значок или окно
  let request = 0;

  // После обновления расширения Safari запускает новый скрипт рядом со старым на уже открытой
  // странице. Старый должен уступить, иначе у выделения появятся два значка.
  const REPLACED = 'lambe-explain-replaced';
  const life = new AbortController();
  document.dispatchEvent(new Event(REPLACED));
  document.addEventListener(REPLACED, () => { hide(); life.abort(); }, { once: true });

  // ---------- Выделение ----------

  function readSelection() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (text.length < MIN_LENGTH || text.length > MAX_LENGTH || !/\p{L}{2}/u.test(text)) return null;
    const range = selection.getRangeAt(0);
    const parent = elementOf(range.commonAncestorContainer);
    if (!parent || parent.isContentEditable || parent.closest('input, textarea, select')) return null;
    return { text, range: range.cloneRange(), parent };
  }

  function elementOf(node) {
    return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  }

  /** Фраза вокруг выделения: без неё модель не отличит «ключ» от «ключа». */
  function contextOf({ text, parent }) {
    let block = parent;
    while (block.parentElement && block !== document.body && getComputedStyle(block).display.startsWith('inline')) {
      block = block.parentElement;
    }
    const full = block.textContent.replace(/\s+/g, ' ').trim();
    if (full.length <= CONTEXT_LENGTH) return full;
    const at = Math.max(0, full.indexOf(text));
    const from = Math.max(0, at - (CONTEXT_LENGTH - text.length) / 2);
    return full.slice(from, from + CONTEXT_LENGTH);
  }

  // ---------- Окно ----------

  function build() {
    const host = document.createElement('div');
    host.id = 'lambe-explain';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        button { display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; cursor: pointer; }
        .ask, section { position: fixed; z-index: 2147483647; color: #1d1d1f; background: #fff;
          box-shadow: 0 0 0 1px rgb(0 0 0 / .08), 0 6px 20px rgb(0 0 0 / .18); }
        .ask { width: 32px; height: 32px; }
        .close { flex: none; width: 24px; height: 24px; margin: -2px -6px 0 0; color: #6e6e73; background: none; }
        button:hover { background: #f2f2f4; }
        .close:hover { color: #1d1d1f; }
        button:focus-visible { outline: 3px solid #1f6feb; outline-offset: 2px; }
        /* Фокус сюда ставит скрипт, чтобы работал VoiceOver, рамка для этого не нужна. */
        section { outline: none; }
        .ask svg { width: 18px; height: 18px; }
        .close svg { width: 14px; height: 14px; }
        section { width: 340px; max-width: calc(100vw - 16px); max-height: min(360px, calc(100vh - 16px));
          display: flex; flex-direction: column; gap: 6px; padding: 14px 16px 16px; border-radius: 14px; font: 14px/21px -apple-system, sans-serif; }
        header { display: flex; align-items: flex-start; gap: 8px; }
        h2 { flex: 1; min-width: 0; margin: 0; font: 600 14px/20px -apple-system, sans-serif; overflow-wrap: anywhere; }
        p { margin: 0; overflow: auto; white-space: pre-line; overflow-wrap: anywhere; }
        section[aria-busy=true] p { opacity: .6; }
        @media (prefers-color-scheme: dark) {
          .ask, section { color: #f5f5f7; background: #2c2c2e;
            box-shadow: 0 0 0 1px rgb(255 255 255 / .12), 0 6px 20px rgb(0 0 0 / .45); }
          .close { color: #aeaeb2; }
          button:hover { background: #3a3a3c; }
          .close:hover { color: #f5f5f7; }
        }
      </style>
      <button class="ask" type="button" aria-label="Что это такое" title="Что это такое" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/></svg>
      </button>
      <section role="dialog" aria-labelledby="term" tabindex="-1" hidden>
        <header>
          <h2 id="term"></h2>
          <button class="close" type="button" aria-label="Закрыть" title="Закрыть">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </header>
        <p aria-live="polite"></p></section>`;
    const button = root.querySelector('.ask');
    const close = root.querySelector('.close');
    for (const node of [button, close]) {
      // Иначе нажатие снимет выделение раньше, чем сработает кнопка.
      node.addEventListener('pointerdown', (event) => event.preventDefault());
      node.addEventListener('mousedown', (event) => event.preventDefault());
    }
    button.addEventListener('click', explain);
    close.addEventListener('click', hide);
    return { host, button, card: root.querySelector('section'), term: root.querySelector('h2'), answer: root.querySelector('p') };
  }

  function showButton(found) {
    ui ??= build();
    anchor = found;
    // Вне body: перевод страницы следит за body и не должен замечать это окно.
    if (!ui.host.isConnected) document.documentElement.append(ui.host);
    ui.card.hidden = true;
    ui.button.hidden = false;
    place();
  }

  function hide() {
    request++;
    anchor = null;
    ui?.host.remove();
    if (ui) ui.button.hidden = ui.card.hidden = true;
  }

  function place() {
    if (!anchor) return;
    const rects = anchor.range.getClientRects();
    const last = rects[rects.length - 1];
    // Страница могла перерисовать текст, к которому привязано окно.
    if (!last || !anchor.parent.isConnected) return hide();
    const node = ui.card.hidden ? ui.button : ui.card;
    const { offsetWidth: width, offsetHeight: height } = node;
    const left = ui.card.hidden ? last.right + GAP / 2 : last.left;
    let top = last.bottom + GAP;
    if (top + height > innerHeight - GAP) top = rects[0].top - GAP - height;
    // Выделение ушло за край экрана: окно уходит вместе с ним.
    const visible = last.bottom > 0 && rects[0].top < innerHeight;
    if (visible) top = Math.min(Math.max(GAP, top), innerHeight - height - GAP);
    node.style.left = `${Math.min(Math.max(GAP, left), document.documentElement.clientWidth - width - GAP)}px`;
    node.style.top = `${top}px`;
  }

  async function explain() {
    const current = ++request;
    const { text, range } = anchor;
    ui.term.textContent = text;
    ui.answer.textContent = 'Ищу объяснение';
    ui.card.setAttribute('aria-busy', 'true');
    ui.button.hidden = true;
    ui.card.hidden = false;
    place();
    ui.card.focus({ preventScroll: true });

    const reply = await browser.runtime.sendMessage({
      type: 'explain',
      text,
      context: contextOf(anchor),
      // На переведённой странице модель точнее узнаёт термин по исходной фразе.
      original: globalThis.__lambe?.originalOf(range).slice(0, CONTEXT_LENGTH) ?? '',
      title: document.title.replace(/\s+/g, ' ').trim().slice(0, 120),
    }).catch((error) => ({ error: 'other', detail: String(error) }));
    if (current !== request) return;

    ui.card.removeAttribute('aria-busy');
    ui.answer.textContent = reply?.text || ({
      model: 'Модель не скачана. Откройте приложение Lambe и скачайте её',
      host: 'Chrome не подключён. Откройте приложение Lambe и нажмите «Подключить»',
    }[reply?.error] ?? 'Не удалось получить объяснение. Попробуйте ещё раз');
    place();
  }

  // ---------- События ----------

  const inside = (event) => ui && event.composedPath().includes(ui.host);

  function check(event) {
    if (inside(event)) return;
    // Выделение обновляется после события, поэтому читаем его на следующем шаге.
    setTimeout(() => {
      if (ui && !ui.card.hidden && ui.host.isConnected) return;
      const found = readSelection();
      if (found) showButton(found);
      else if (anchor) hide();
    });
  }

  addEventListener('pointerdown', (event) => {
    if (anchor && !inside(event)) hide();
  }, { capture: true, signal: life.signal });
  addEventListener('pointerup', check, { capture: true, signal: life.signal });
  addEventListener('keyup', (event) => {
    if (event.key === 'Escape') hide();
    else if (event.shiftKey || event.key === 'Shift') check(event);
  }, { capture: true, signal: life.signal });

  let frame = 0;
  const follow = () => {
    if (anchor) frame ||= requestAnimationFrame(() => { frame = 0; place(); });
  };
  addEventListener('scroll', follow, { capture: true, passive: true, signal: life.signal });
  addEventListener('resize', follow, { passive: true, signal: life.signal });
})();
