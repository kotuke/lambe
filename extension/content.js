(() => {
  // Файл внедряется при каждом нажатии кнопки. Со второго раза — только переключение.
  // Когда пользователь разрешает доступ к сайту, Safari на iOS начинает запускать auto.js дважды,
  // поэтому без нажатия не переключаем.
  const automatic = !globalThis.__lambeClicked;
  delete globalThis.__lambeClicked;
  if (globalThis.__lambe) {
    if (!automatic) globalThis.__lambe.toggle();
    return;
  }

  const { serialize, parse } = globalThis.__lambeMarkup;
  // Столько фраз модель ведёт одним пакетом, см. slotCount в Engine.swift.
  const CONCURRENCY = 6;
  const RESCAN_DELAY = 300;
  // Длиннее этого метки начинают теряться, поэтому переводим по отдельным текстовым узлам.
  const MAX_TAGGED_LENGTH = 3000;

  const KEEP = new Set(['CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'TEXTAREA', 'INPUT', 'SELECT', 'SVG', 'MATH',
    'IFRAME', 'CANVAS', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'IMG', 'PICTURE']);
  const IGNORE = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META']);
  const HAS_WORD = /\p{L}{2}/u;
  const HAS_LETTER = /\p{L}/u;

  /** Абзац или его часть: соседние узлы одного родителя, которые переводятся одной фразой. */
  const unitOf = new WeakMap(); // текстовый узел -> unit
  const unitsIn = new WeakMap(); // наблюдаемый элемент -> Set<unit>
  const units = new Set();
  const queue = new Set();

  let state = 'off'; // off | on | error
  let session = 0;
  let pageLang = null;
  let title = '';
  let running = 0;
  let dirty = new Set();
  const site = location.hostname.replace(/^www\./, '');
  let rescanTimer = null;

  // ---------- Разбор страницы ----------

  function classify(el, memo) {
    let kind = memo.get(el);
    if (kind) return kind;
    kind = computeKind(el, memo);
    memo.set(el, kind);
    return kind;
  }

  function computeKind(el, memo) {
    const tag = el.tagName.toUpperCase();
    if (IGNORE.has(tag) || el.id === 'lambe-toast') return 'ignore';
    if (tag === 'BR') return 'break';
    const display = getComputedStyle(el).display;
    const inline = display.startsWith('inline') || display === 'contents' || display.startsWith('ruby');
    if (KEEP.has(tag) || el.isContentEditable || el.translate === false || el.classList.contains('notranslate')) {
      return display === 'none' ? 'ignore' : inline ? 'keep' : 'keep-block';
    }
    if (display === 'none') return 'hidden';
    if (!inline) return 'block';
    if (display !== 'inline' && display !== 'contents' && !display.startsWith('ruby')) return 'box';
    for (const child of el.children) {
      const kind = classify(child, memo);
      // Блок или перенос строки внутри <a> или <span> рвёт фразу так же, как в родителе.
      if (kind === 'block' || kind === 'keep-block' || kind === 'break') return 'block';
    }
    return HAS_LETTER.test(el.textContent) ? 'inline' : 'keep';
  }

  function scan(root, memo = new Map()) {
    let run = [];
    const flush = () => {
      if (run.length) makeUnit(root, run, memo);
      run = [];
    };
    for (const node of [...root.childNodes]) {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        run.push(node);
        continue;
      }
      const kind = classify(node, memo);
      if (kind === 'block') {
        flush();
        scan(node, memo);
      } else if (kind === 'break' || kind === 'keep-block') {
        flush();
      } else {
        run.push(node);
      }
    }
    flush();
  }

  function makeUnit(parent, nodes, memo) {
    const nested = [];
    const texts = [];
    const ids = { next: 1 };
    let group = buildGroup(parent, nodes, memo, ids, nested, texts);
    for (const el of nested) scan(el, memo);

    if (!texts.some((node) => HAS_WORD.test(node.nodeValue))) return;

    const owners = new Set(texts.map((node) => unitOf.get(node)).filter(Boolean));
    const filled = texts.filter((node) => node.nodeValue.trim());
    if (owners.size === 1 && filled.every((node) => unitOf.has(node))) return;
    if (owners.size) {
      owners.forEach(dissolve);
      // После отката к оригиналу порядок узлов мог измениться.
      markDirty(parent);
      return;
    }

    // Если вся фраза лежит в одной обёртке, метка вокруг неё только мешает модели.
    while (group.elements.length === 1 && group.elements[0].group && !group.gaps.some(gapHasText)) {
      group = group.elements[0].group;
    }

    const unit = { parent, group, texts, target: boxOf(parent), applied: null, dead: false };
    texts.forEach((node) => unitOf.set(node, unit));
    units.add(unit);
    let siblings = unitsIn.get(unit.target);
    if (!siblings) unitsIn.set(unit.target, (siblings = new Set()));
    siblings.add(unit);
    // Повторный observe уже видимого элемента без unobserve не даёт события.
    viewport.unobserve(unit.target);
    viewport.observe(unit.target);
  }

  /** gaps[i] — узлы перед elements[i], последний gap — после всех элементов. */
  function buildGroup(parent, nodes, memo, ids, nested, texts) {
    const group = { parent, nodes, gaps: [[]], elements: [] };
    for (const node of nodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        group.gaps.at(-1).push(node);
        if (node.nodeType === Node.TEXT_NODE) texts.push(node);
        continue;
      }
      const kind = classify(node, memo);
      if (kind === 'hidden' || kind === 'box') nested.push(node);
      if (kind === 'hidden' || kind === 'ignore') {
        group.gaps.at(-1).push(node);
        continue;
      }
      const element = { id: ids.next++, node, group: null };
      if (kind === 'inline') {
        element.group = buildGroup(node, [...node.childNodes], memo, ids, nested, texts);
        // <a><span>текст</span></a> — одна пара меток вместо двух.
        while (element.group.elements.length === 1 && element.group.elements[0].group &&
               !element.group.gaps.some(gapHasText)) {
          element.group = element.group.elements[0].group;
        }
      }
      group.elements.push(element);
      group.gaps.push([]);
    }
    return group;
  }

  function gapHasText(gap) {
    return gap.some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim());
  }

  function boxOf(el) {
    while (el.parentElement && getComputedStyle(el).display === 'contents') el = el.parentElement;
    return el;
  }

  // ---------- Текст с метками ----------

  /** Описание абзаца без ссылок на страницу: с ним работает markup.js. */
  function describe(group) {
    const keepLines = /pre-|break-spaces/.test(getComputedStyle(group.parent).whiteSpace);
    return {
      gaps: group.gaps.map((gap) => {
        const text = gap.filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.nodeValue).join('');
        return keepLines ? text : text.replace(/\s+/g, ' ');
      }),
      elements: group.elements.map((element) => ({
        id: element.id,
        dom: element,
        group: element.group && describe(element.group),
        // Содержимое <code> видно модели ради контекста, но на странице останется исходным.
        text: element.group ? '' : keptText(element.node),
        link: element.node.matches('a, button, label, summary') || !!element.node.querySelector('a, button'),
      })),
    };
  }

  function keptText(node) {
    const text = node.textContent.trim();
    return KEEP.has(node.tagName.toUpperCase()) && HAS_LETTER.test(text) && text.length <= 40 ? text : '';
  }

  // ---------- Подстановка перевода ----------

  // Узлы страницы не удаляются и не меняют родителя: React и похожие библиотеки
  // держат на них ссылки и падают, если узел исчез.
  function applyTree(out, group, undo) {
    const order = [];
    out.texts.forEach((text, i) => {
      const gap = [...group.gaps[i]];
      let slot = gap.find((node) => node.nodeType === Node.TEXT_NODE);
      if (!slot && text) {
        slot = document.createTextNode('');
        gap.unshift(slot);
        undo.added.push(slot);
      }
      for (const node of gap) {
        if (node.nodeType === Node.TEXT_NODE) setText(node, node === slot ? text : '', undo);
      }
      order.push(...gap);
      const next = out.elements[i];
      if (!next) return;
      const { node, group: inner } = next.element.dom;
      order.push(node);
      if (inner) applyTree(next, inner, undo);
    });
    undo.orders.push({ parent: group.parent, nodes: group.nodes });
    arrange(group.parent, order, group.nodes);
  }

  function setText(node, text, undo) {
    undo.texts.push({ node, before: node.nodeValue, after: text });
    node.nodeValue = text;
  }

  function arrange(parent, order, current) {
    const attached = current.filter((node) => node.parentNode === parent);
    if (!attached.length) return;
    let cursor = attached[0];
    for (const node of order) {
      if (node === cursor) cursor = cursor.nextSibling;
      else if (node.parentNode === parent || !node.parentNode) parent.insertBefore(node, cursor);
    }
  }

  function apply(unit, undo) {
    unit.applied = undo;
    undo.added.forEach((node) => unitOf.set(node, unit));
    matchFontSize(undo);
  }

  // Во многих веб-шрифтах нет кириллицы. Safari берёт её из запасного шрифта, а его буквы часто
  // ниже, и перевод выглядит мельче оригинала. from-font растягивает запасной шрифт до высоты
  // строчных букв основного, а сам основной не меняет.
  const fitted = new Map(); // элемент -> сколько переведённых фраз в нём лежит

  function matchFontSize(undo) {
    undo.fitted = new Set(undo.texts.filter(({ after }) => after.trim()).map(({ node }) => node.parentElement).filter(Boolean));
    for (const el of undo.fitted) fitted.set(el, (fitted.get(el) ?? 0) + 1);
    refreshFontSize(undo.fitted);
  }

  function resetFontSize(undo) {
    for (const el of undo.fitted) {
      const left = fitted.get(el) - 1;
      if (left) fitted.set(el, left);
      else fitted.delete(el);
    }
    refreshFontSize(undo.fitted);
  }

  // Стиль задан каждому элементу, а не правилом в таблице: с правилом WebKit подгоняет обычный
  // текст, но пропускает полужирный и курсив рядом с ним.
  function refreshFontSize(elements) {
    for (const parent of elements) {
      for (const el of [parent, ...parent.children]) {
        if (!el.style) continue;
        // Непереведённым потомкам, например <code>, пропорции чужого шрифта не нужны.
        const value = fitted.has(el) ? 'from-font' : fitted.has(el.parentElement) ? 'none' : '';
        el.style.setProperty('font-size-adjust', value);
        if (!value && !el.getAttribute('style')) el.removeAttribute('style');
      }
    }
  }

  function restore(unit) {
    const undo = unit.applied;
    if (!undo) return;
    unit.applied = null;
    resetFontSize(undo);
    undo.added.forEach((node) => node.remove());
    for (const { node, before, after } of undo.texts) {
      // Если страница сама обновила текст, её версия важнее.
      if (node.nodeValue === after) node.nodeValue = before;
    }
    for (const { parent, nodes } of undo.orders) {
      const alive = nodes.filter((node) => node.parentNode === parent);
      arrange(parent, alive, [...parent.childNodes].filter((node) => alive.includes(node)));
    }
  }

  function dissolve(unit) {
    unit.dead = true;
    quietly(() => restore(unit));
    unit.texts.forEach((node) => unitOf.delete(node));
    units.delete(unit);
    queue.delete(unit);
    unitsIn.get(unit.target)?.delete(unit);
  }

  // ---------- Очередь ----------

  const viewport = new IntersectionObserver((entries) => {
    for (const { target } of entries) {
      // Переводим всю страницу сразу, чтобы модель не ждала прокрутки в памяти.
      // Скрытое попадёт сюда ещё раз, когда откроется.
      const shown = target.checkVisibility();
      for (const unit of unitsIn.get(target) ?? []) {
        if (!shown) queue.delete(unit);
        else if (!unit.applied && !unit.busy && !unit.done) queue.add(unit);
      }
    }
    pump();
  }, { rootMargin: '50% 0px 100% 0px' });

  /** Очередь идёт от видимого к дальнему, прокрутка меняет порядок. */
  function nextUnit() {
    let best = null;
    let bestDistance = Infinity;
    for (const unit of queue) {
      if (!unit.target.isConnected) {
        dissolve(unit);
        continue;
      }
      const { top, bottom } = unit.target.getBoundingClientRect();
      const distance = bottom < 0 ? innerHeight - bottom : Math.max(0, top);
      if (distance < bestDistance) [best, bestDistance] = [unit, distance];
    }
    if (best) queue.delete(best);
    return best;
  }

  function pump() {
    while (state === 'on' && pageLang && running < CONCURRENCY) {
      const unit = nextUnit();
      if (!unit) break;
      running++;
      unit.busy = true;
      const started = session;
      translateUnit(unit, started)
        .catch((error) => {
          if (started !== session) return;
          // Один неудачный фрагмент остаётся на языке оригинала и не останавливает страницу.
          if (error?.error === 'text') unit.done = true;
          else fail(error);
        })
        .finally(() => {
          unit.busy = false;
          running--;
          finished++;
          pump();
        });
    }
    showProgress();
  }

  async function translateUnit(unit, started) {
    const markup = describe(unit.group);
    const source = serialize(markup);
    const stale = () => unit.dead || started !== session || state !== 'on';

    // Вторая попытка идёт с другим видом меток: на тех же фразах модель теряет их реже.
    const attempts = !markup.elements.length ? 1 : source.length <= MAX_TAGGED_LENGTH ? 2 : 0;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const reply = await request(source, attempt > 0);
      if (stale()) return;
      const tree = parse(reply, markup);
      if (!tree) continue;
      unit.done = true;
      if (reply !== source) {
        quietly(() => {
          const undo = { texts: [], orders: [], added: [] };
          applyTree(tree, unit.group, undo);
          apply(unit, undo);
        });
      }
      translated = true;
      return;
    }

    // Метки потерялись: переводим каждый текстовый узел отдельно, разметка цела в любом случае.
    const nodes = unit.texts.filter((node) => HAS_WORD.test(node.nodeValue));
    const replies = [];
    for (const node of nodes) {
      replies.push(await request(node.nodeValue.trim()));
      if (stale()) return;
    }
    unit.done = true;
    quietly(() => {
      const undo = { texts: [], orders: [], added: [] };
      nodes.forEach((node, i) => {
        const [, head, tail] = node.nodeValue.match(/^(\s*)[^]*?(\s*)$/);
        setText(node, head + replies[i] + tail, undo);
      });
      apply(unit, undo);
    });
    translated = true;
  }

  async function request(text, retry = false) {
    const reply = await browser.runtime.sendMessage({ type: 'translate', text, lang: pageLang, title, retry });
    if (reply?.text === undefined) throw reply ?? { error: 'other' };
    return reply.text;
  }

  // ---------- Изменения страницы ----------

  const mutations = new MutationObserver(onMutations);

  function onMutations(records) {
    for (const { type, target } of records) {
      if (type === 'characterData') {
        const unit = unitOf.get(target);
        if (unit) dissolve(unit);
      }
      const el = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      if (el && el.id !== 'lambe-toast') markDirty(el);
    }
  }

  function markDirty(el) {
    dirty.add(el);
    // Без сброса таймера: на странице с постоянными обновлениями он иначе не сработает никогда.
    rescanTimer ??= setTimeout(rescan, RESCAN_DELAY);
  }

  function rescan() {
    rescanTimer = null;
    if (state !== 'on') return;
    const memo = new Map();
    const roots = new Set();
    for (let el of dirty) {
      if (!el.isConnected || !document.body.contains(el)) continue;
      if (el.closest('pre, code, svg, .notranslate, [translate="no"], [contenteditable=""], [contenteditable="true"]')) continue;
      while (el !== document.body && classify(el, memo) !== 'block') el = el.parentElement;
      roots.add(el);
    }
    dirty = new Set();
    for (const root of roots) {
      let outer = root.parentElement;
      while (outer && !roots.has(outer)) outer = outer.parentElement;
      if (!outer) scan(root, memo);
    }
  }

  /** Собственные правки не должны выглядеть как изменения страницы. */
  function quietly(change) {
    const pending = mutations.takeRecords();
    change();
    mutations.takeRecords();
    if (pending.length) onMutations(pending);
  }

  // ---------- Управление ----------

  function toggle() {
    if (state !== 'on') {
      start();
      return;
    }
    stop();
    // Из этой же панели возвращают перевод и отключают автоперевод.
    showPanel('Показан оригинал', { controls: true, timeout: 6000 });
  }

  async function start(automatic = false) {
    state = 'on';
    translated = false;
    automaticRun = automatic;
    readable = false;
    const started = ++session;
    title = document.title.replace(/\s+/g, ' ').trim().slice(0, 120);
    // Страницу, которая уже на русском, автоперевод не трогает и ничего о ней не сообщает.
    if (!automatic) showPanel('Перевожу страницу', { controls: true });
    // Спрашиваем каждый раз: заодно узнаём, не выбрал ли пользователь другую модель.
    const reply = await browser.runtime.sendMessage({ type: 'detect', text: document.body.innerText.slice(0, 4000) })
      .catch((error) => ({ error: 'other', detail: String(error) }));
    if (started !== session) return;
    if (reply?.error) return fail(reply);
    if (reply?.lang === 'ru') {
      state = 'off';
      if (!automatic) showPanel('Страница уже на русском', { timeout: 4000 });
      return;
    }
    pageLang = reply?.lang || document.documentElement.lang.split('-')[0] || 'en';
    if (automatic) showPanel('Перевожу автоматически', { controls: true });
    done = automatic ? 'Переведено автоматически' : 'Страница переведена';
    mutations.observe(document.body, { childList: true, characterData: true, subtree: true });
    scan(document.body);
    if (!units.size) {
      if (automatic) hidePanel();
      else showPanel('На странице нет текста для перевода', { timeout: 4000 });
    }
  }

  function stop() {
    state = 'off';
    session++;
    mutations.disconnect();
    viewport.disconnect();
    clearTimeout(rescanTimer);
    rescanTimer = null;
    dirty.clear();
    [...units].forEach(dissolve);
    showProgress();
  }

  function fail(error) {
    console.warn('Lambe:', error);
    state = 'error';
    session++;
    mutations.disconnect();
    viewport.disconnect();
    // Переведённое остаётся: повторное нажатие продолжит с места остановки.
    for (const unit of [...units]) if (!unit.applied) dissolve(unit);
    showProgress();
    showPanel({
      model: 'Модель не скачана. Откройте приложение Lambe и скачайте её',
      host: 'Chrome не подключён. Откройте приложение Lambe и нажмите «Подключить»',
      language: 'Язык страницы не скачан. Откройте приложение Lambe и скачайте его',
      unsupported: 'Переводчик Apple не знает язык этой страницы',
    }[error?.error] ?? 'Не удалось перевести. Нажмите кнопку ещё раз', { timeout: 12000 });
  }

  /** Столько положений у кольца на кнопке: см. images/progress. */
  const STEPS = 20;
  let finished = 0; // переведено с тех пор, как очередь была пуста
  let shownStep = null;

  function waitsOnScreen() {
    return [...units].some((unit) => {
      if (!queue.has(unit) && !unit.busy) return false;
      const { top, bottom } = unit.target.getBoundingClientRect();
      return bottom > 0 && top < innerHeight;
    });
  }

  function showProgress() {
    const left = state === 'on' ? queue.size + running : 0;
    // Сообщаем дважды: когда готова видимая часть и когда готово всё.
    if (state === 'on' && translated && done && (!left || (!readable && !waitsOnScreen()))) {
      finishPanel(left && !automaticRun ? 'Можно читать, остальное ещё переводится' : done);
      if (left) readable = true;
      else done = '';
    }
    if (!left) finished = 0;
    const step = left ? Math.floor(finished / (finished + left) * STEPS) : null;
    if (step === shownStep) return;
    shownStep = step;
    drawRing();
    browser.runtime.sendMessage({ type: 'progress', step }).catch(() => {});
  }

  // ---------- Панель в углу страницы ----------

  let translated = false;
  let automaticRun = false;
  let readable = false; // видимая часть готова, остальное переводится
  let done = ''; // что написать, когда видимая часть страницы готова
  let panel = null;
  let panelTimer = null;

  async function autoSites() {
    return (await browser.storage.local.get('autoSites')).autoSites ?? [];
  }

  async function isAuto() {
    return (await autoSites()).includes(site);
  }

  async function setAuto(on) {
    const others = (await autoSites()).filter((name) => name !== site);
    await browser.storage.local.set({ autoSites: on ? [...others, site] : others });
    panel.message.textContent = on ? 'Следующие страницы этого сайта переведутся сами' : 'Автоперевод этого сайта выключен';
    hideLater(6000);
  }

  function buildPanel() {
    const host = document.createElement('div');
    host.id = 'lambe-toast';
    // Shadow DOM отделяет панель от стилей страницы.
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        section { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 320px; max-width: calc(100vw - 40px);
          display: grid; gap: 10px; padding: 12px 14px 14px 16px; border-radius: 14px; font: 14px/20px -apple-system, sans-serif;
          color: #1d1d1f; background: #fff; box-shadow: 0 0 0 1px rgb(0 0 0 / .08), 0 8px 24px rgb(0 0 0 / .16); }
        header { display: flex; align-items: flex-start; gap: 8px; }
        p { flex: 1; margin: 0; font-weight: 600; }
        button { font: inherit; color: inherit; border: 0; cursor: pointer; }
        button:focus-visible { outline: 3px solid #1f6feb; outline-offset: 2px; }
        .close { display: grid; place-items: center; flex: none; width: 24px; height: 24px; margin: -2px -4px 0 0; padding: 0;
          border-radius: 50%; color: #6e6e73; background: none; }
        .close:hover { color: #1d1d1f; background: #f2f2f4; }
        .close svg { width: 14px; height: 14px; }
        .ring { flex: none; width: 18px; height: 18px; margin-top: 1px; fill: none; stroke: #1f7a6b; stroke-width: 3.5; transform: rotate(-90deg); }
        .ring circle:first-child { opacity: .22; }
        .ring circle:last-child { stroke-linecap: round; transition: stroke-dasharray .3s; }
        /* Пока модель загружается, доли ещё нет: кольцо крутится. */
        .ring.waiting { animation: turn 1s linear infinite; }
        @keyframes turn { to { transform: rotate(270deg); } }
        @media (prefers-reduced-motion: reduce) { .ring.waiting { animation: none; } .ring circle:last-child { transition: none; } }
        .switch { justify-self: start; padding: 5px 12px; border-radius: 8px; background: #f2f2f4; }
        .switch:hover { background: #e6e6ea; }
        label { display: flex; align-items: center; gap: 12px; cursor: pointer; }
        label span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        label b { font-weight: inherit; }
        input { flex: none; margin: 0; accent-color: #1f7a6b; cursor: pointer; }
        /* Готовый переключатель есть только в Safari. */
        input.drawn { appearance: none; position: relative; width: 38px; height: 22px; border-radius: 11px; background: #8e8e93; transition: background .15s; }
        input.drawn::after { content: ''; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
        input.drawn:checked { background: #1f7a6b; }
        input.drawn:checked::after { transform: translateX(16px); }
        input:focus-visible { outline: 3px solid #1f6feb; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { input.drawn, input.drawn::after { transition: none; } }
        /* На телефоне панель во всю ширину внизу, управление одной строкой, а кнопки рассчитаны на палец. */
        @media (pointer: coarse) {
          section { right: max(12px, env(safe-area-inset-right)); bottom: calc(12px + env(safe-area-inset-bottom)); width: 420px; max-width: calc(100vw - 24px);
            grid-template-columns: auto 1fr; gap: 6px 16px; padding: 10px 14px 12px; border-radius: 22px; font-size: 16px; line-height: 22px; }
          header { grid-column: 1 / -1; align-items: center; min-height: 32px; }
          .close { width: 44px; height: 44px; margin: -6px -12px -6px 0; }
          .ring { margin: 0; }
          .switch { min-height: 44px; padding: 5px 16px; border-radius: 22px; font-weight: 500; }
          label { min-height: 44px; gap: 8px; }
          label span { text-align: right; }
          label b { display: none; }
        }
        @media (prefers-color-scheme: dark) {
          section { color: #f5f5f7; background: #2c2c2e; box-shadow: 0 0 0 1px rgb(255 255 255 / .12), 0 8px 24px rgb(0 0 0 / .4); }
          .ring { stroke: #5fc7b2; }
          .close { color: #aeaeb2; }
          .close:hover { color: #f5f5f7; background: #3a3a3c; }
          .switch { background: #3a3a3c; }
          .switch:hover { background: #48484a; }
        }
      </style>
      <section aria-label="Lambe">
        <header>
          <svg class="ring" viewBox="0 0 24 24" aria-hidden="true" hidden><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9" pathLength="100"/></svg>
          <p role="status"></p>
          <button class="close" type="button" aria-label="Закрыть" title="Закрыть">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </header>
        <button class="switch" type="button"></button>
        <label><span>Всегда переводить <b></b></span><input type="checkbox" switch></label>
      </section>`;
    const find = (selector) => root.querySelector(selector);
    const built = { host, message: find('p'), ring: find('.ring'), section: find('section'), button: find('.switch'), label: find('label'), auto: find('input') };
    if (!('switch' in HTMLInputElement.prototype)) built.auto.className = 'drawn';
    find('label b').textContent = site;
    built.auto.ariaLabel = `Всегда переводить ${site}`;
    find('.close').addEventListener('click', hidePanel);
    built.button.addEventListener('click', toggle);
    built.auto.addEventListener('change', () => setAuto(built.auto.checked));
    // Пока указатель на панели, она не исчезает из-под него.
    find('section').addEventListener('pointerenter', () => clearTimeout(panelTimer));
    find('section').addEventListener('pointerleave', () => { if (panel.timed) hideLater(3000); });
    return built;
  }

  function drawRing() {
    if (!panel) return;
    panel.ring.toggleAttribute('hidden', shownStep === null);
    if (shownStep === null) return;
    panel.ring.classList.toggle('waiting', shownStep === 0);
    panel.ring.lastElementChild.style.strokeDasharray = `${shownStep * 100 / STEPS || 25} 200`;
  }

  async function showPanel(text, { controls = false, timeout = 0 } = {}) {
    panel ??= buildPanel();
    clearTimeout(panelTimer);
    panel.timed = false;
    panel.message.textContent = text;
    drawRing();
    panel.button.hidden = !controls;
    // На телефоне кнопка стоит в одной строке с переключателем.
    const [original, translation] = matchMedia('(pointer: coarse)').matches ? ['Оригинал', 'Перевод'] : ['Показать оригинал', 'Показать перевод'];
    panel.button.textContent = state === 'on' ? original : translation;
    panel.label.hidden = !controls || !site;
    // Вне body: наблюдатель изменений её не видит, а разбор страницы не трогает.
    // Повторная вставка сбросила бы фокус с нажатой кнопки.
    if (!panel.host.isConnected) document.documentElement.append(panel.host);
    if (timeout) hideLater(timeout);
    if (controls) panel.auto.checked = await isAuto();
  }

  /** Меняет надпись, если панель ещё на экране: закрытую пользователем не возвращает. */
  function finishPanel(text) {
    if (!panel?.host.isConnected) return;
    panel.message.textContent = text;
    hideLater(6000);
  }

  function hideLater(timeout) {
    clearTimeout(panelTimer);
    panel.timed = true;
    // Отсчёт начнётся, когда указатель уйдёт с панели.
    // После касания :hover остаётся на элементе, поэтому проверяем его только с мышью.
    if (matchMedia('(hover: hover)').matches && panel.section.matches(':hover')) return;
    panelTimer = setTimeout(hidePanel, timeout);
  }

  function hidePanel() {
    clearTimeout(panelTimer);
    panel?.host.remove();
  }

  /** Исходный текст переведённых абзацев, которых касается выделение. */
  function originalOf(range) {
    return [...units]
      .filter((unit) => unit.applied && unit.texts.some((node) => range.intersectsNode(node)))
      .map((unit) => unit.texts.map((node) =>
        unit.applied.texts.find((change) => change.node === node)?.before ?? node.nodeValue).join(''))
      .join(' ').replace(/\s+/g, ' ').trim();
  }

  globalThis.__lambe = { toggle, originalOf };
  start(automatic);
})();
