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
  const { isCodeElement, isHiddenSpace, isHyphen, isPlain, isSoftBreak, isSplit, paragraphOf, pieceOf } = globalThis.__lambePhrases;
  // На iPhone приложение называется по-русски, поэтому имя берём из манифеста.
  const NAME = browser.runtime.getManifest().name;
  // Столько фраз модель ведёт одним пакетом на Mac, см. slotCount в Engine.swift.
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

  /** Всё, что выяснили об элементах за один проход. */
  function newMemo() {
    return Object.assign(new Map(), { split: new Map(), pieces: new Map() });
  }

  function classify(el, memo) {
    let kind = memo.get(el);
    if (kind) return kind;
    kind = computeKind(el, memo);
    memo.set(el, kind);
    return kind;
  }

  /*
   * ignore, hidden — не на экране;  block, break — граница фразы;  box — своя фраза внутри строки;
   * inline — часть фразы со своим видом или смыслом, для модели это метка;  keep, keep-block — не переводится;
   * plain — обёртка, которую читатель не видит, и модель тоже;  soft — перенос, расставленный скриптом.
   */
  function computeKind(el, memo) {
    const tag = el.tagName.toUpperCase();
    if (IGNORE.has(tag) || el.id === 'lambe-toast') return 'ignore';
    if (tag === 'BR') return isSoftBreak(el, memo) ? 'soft' : 'break';
    const style = getComputedStyle(el);
    const { display } = style;
    const inline = display.startsWith('inline') || display === 'contents' || display.startsWith('ruby');
    if (KEEP.has(tag) || el.isContentEditable || el.translate === false || el.classList.contains('notranslate')) {
      return display === 'none' ? 'ignore' : inline ? 'keep' : 'keep-block';
    }
    if (isHyphen(el)) return 'soft';
    if (display === 'none') return isHiddenSpace(el, memo) ? 'plain' : 'hidden';
    if (isCodeElement(el)) return inline ? 'keep' : 'keep-block';
    const flows = display === 'inline' || display === 'contents' || display.startsWith('ruby');
    const piece = flows ? null : pieceOf(el, style, memo);
    const own = inline ? 'box' : 'block';
    if (!flows && !piece) return own;
    for (const child of el.children) {
      const kind = classify(child, memo);
      // Блок или перенос строки внутри <a> или <span> рвёт фразу так же, как в родителе.
      if (kind === 'block' || kind === 'keep-block' || kind === 'break') return piece ? own : 'block';
    }
    if (piece) memo.pieces.set(el, piece);
    if (isPlain(el, style) && holdsOne(el, memo)) {
      // Число посреди обычной фразы часто меняет сама страница: перевод абзаца от него не зависит.
      return HAS_LETTER.test(el.textContent) || !/\d/.test(el.textContent) || isSplit(paragraphOf(el), memo) ? 'plain' : 'keep';
    }
    return HAS_LETTER.test(el.textContent) ? 'inline' : 'keep';
  }

  /** Только текст или только один настоящий элемент: иначе при другом порядке слов обёртку пришлось бы рвать. */
  function holdsOne(el, memo) {
    let text = false;
    let solid = 0;
    const look = (parent) => {
      for (const node of parent.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) text ||= !!node.nodeValue.trim();
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const kind = classify(node, memo);
        if (kind === 'plain') look(node);
        else if (kind === 'inline' || kind === 'keep' || kind === 'box') solid++;
      }
    };
    look(el);
    return text ? solid === 0 : solid <= 1;
  }

  function scan(root, memo = newMemo()) {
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
    const found = { nested: [], texts: [], wrappers: [], soft: [], ending: '' };
    let group = buildGroup(parent, nodes, memo, found);
    const { texts } = found;
    for (const el of found.nested) scan(el, memo);

    // Слово может быть разбито на буквы, поэтому смотрим на текст целиком.
    if (!HAS_WORD.test(texts.map((node) => node.nodeValue).join(''))) return;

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

    // Обёртка вокруг всей фразы уже занимала номер, а с <t2> вместо <t1> модель чаще сбивается.
    renumber(group, 1);

    const unit = { parent, group, texts, wrappers: found.wrappers, soft: found.soft, target: boxOf(parent), applied: null, dead: false };
    texts.forEach((node) => unitOf.set(node, unit));
    units.add(unit);
    let siblings = unitsIn.get(unit.target);
    if (!siblings) unitsIn.set(unit.target, (siblings = new Set()));
    siblings.add(unit);
    // Повторный observe уже видимого элемента без unobserve не даёт события.
    viewport.unobserve(unit.target);
    viewport.observe(unit.target);
  }

  /**
   * gaps[i] — узлы перед elements[i], последний gap — после всех элементов. Узлы лежат на любой глубине:
   * обёртки, которых не видно, пропущены. tops — в каком потомке parent лежит узел.
   */
  function buildGroup(parent, nodes, memo, found) {
    const group = { parent, nodes, gaps: [[]], elements: [], tops: new Map() };
    const add = (node, top) => {
      group.tops.set(node, top);
      if (node.nodeType !== Node.ELEMENT_NODE) {
        group.gaps.at(-1).push(node);
        if (node.nodeType === Node.TEXT_NODE) {
          found.texts.push(node);
          found.ending = node.nodeValue || found.ending;
        }
        return;
      }
      const kind = classify(node, memo);
      const piece = memo.pieces.get(node);
      if (kind === 'hidden' || kind === 'box') found.nested.push(node);
      if (kind === 'soft') {
        found.soft.push(node);
        if (node.tagName !== 'BR') found.ending = ' '; // после знака переноса слово продолжается
        else if (/\S$/.test(found.ending) && getComputedStyle(node).display !== 'none') separate(group);
      }
      if (kind === 'hidden' || kind === 'ignore' || kind === 'soft') {
        group.gaps.at(-1).push(node);
        return;
      }
      if (piece === 'apart' && /\S$/.test(found.ending)) separate(group);
      if (piece || kind === 'plain') found.wrappers.push({ el: node, piece });
      if (kind === 'plain') {
        for (const child of [...node.childNodes]) add(child, top);
        return;
      }
      const element = { id: 0, node, group: null };
      if (kind === 'inline') {
        element.group = buildGroup(node, [...node.childNodes], memo, found);
        // <a><span>текст</span></a> — одна пара меток вместо двух.
        while (element.group.elements.length === 1 && element.group.elements[0].group &&
               !element.group.gaps.some(gapHasText)) {
          element.group = element.group.elements[0].group;
        }
        if (joinSame(group, element, memo, found)) return;
      } else {
        found.ending = node.textContent || found.ending;
      }
      group.elements.push(element);
      group.gaps.push([]);
    };
    for (const node of nodes) add(node, node);
    return group;
  }

  /**
   * Между строками и словами в отдельных коробках пробел виден, но в тексте его нет.
   * Этот узел нужен только модели, на страницу он не попадает.
   */
  function separate(group) {
    group.gaps.at(-1).push(document.createTextNode(' '));
  }

  function renumber(group, next) {
    for (const element of group.elements) {
      element.id = next++;
      if (element.group) next = renumber(element.group, next);
    }
    return next;
  }

  /** Ссылку или выделение из нескольких слов скрипт тоже режет по словам: собираем обратно в один элемент. */
  function joinSame(group, { node, group: inner }, memo, found) {
    const last = group.elements.at(-1);
    const gap = group.gaps.at(-1);
    if (!last?.group || last.group.elements.length || inner.elements.length || gapHasText(gap)) return false;
    const same = ['class', 'style', 'href'].every((name) => last.node.getAttribute(name) === node.getAttribute(name));
    if (!same || last.node.tagName !== node.tagName || !isSplit(paragraphOf(node), memo)) return false;
    last.group.gaps[0].push(...gap, ...inner.gaps[0]);
    group.gaps[group.gaps.length - 1] = [];
    if (!memo.pieces.has(node)) found.wrappers.push({ el: node });
    return true;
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
    if (text.length > 40) return '';
    if (KEEP.has(node.tagName.toUpperCase())) return HAS_LETTER.test(text) ? text : '';
    // Число или код в обёртке модель должна видеть, а номер сноски — нет.
    return isCodeElement(node) || (/\d/.test(text) && isPlain(node, getComputedStyle(node))) ? text : '';
  }

  // ---------- Подстановка перевода ----------

  // Узлы страницы не удаляются и не меняют родителя: React и похожие библиотеки
  // держат на них ссылки и падают, если узел исчез.
  function applyTree(out, group, undo) {
    const order = new Set();
    out.texts.forEach((text, i) => {
      const slot = fillGap(group, group.gaps[i], text, undo);
      if (undo.added.includes(slot)) order.add(slot);
      // Пробел, добавленный только для модели, на страницу не попадает.
      for (const node of group.gaps[i]) if (group.tops.has(node)) order.add(group.tops.get(node));
      const next = out.elements[i];
      if (!next) return;
      const { node, group: inner } = next.element.dom;
      order.add(group.tops.get(node));
      if (inner) applyTree(next, inner, undo);
    });
    undo.orders.push({ parent: group.parent, nodes: group.nodes });
    arrange(group.parent, order, group.nodes);
  }

  /** Кладёт весь текст в один узел, остальные узлы промежутка пустеют. */
  function fillGap(group, gap, text, undo) {
    const nodes = gap.filter((node) => node.nodeType === Node.TEXT_NODE && node.parentNode);
    // У обёртки пробела бывает нулевой кегль и своя ширина: слова туда не кладём.
    let slot = !text.trim() ? nodes[0] : nodes.find((node) => node.nodeValue.trim()) ?? nodes.find((node) => node.parentNode === group.parent);
    if (!slot && text) {
      slot = document.createTextNode('');
      undo.added.push(slot);
      nodes.push(slot);
    }
    for (const node of nodes) setText(node, node === slot ? text : '', undo);
    return slot;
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

  /** change подставляет текст и записывает в undo, что вернуть. */
  function apply(unit, change) {
    quietly(() => {
      const undo = { texts: [], orders: [], added: [], styles: [], attributes: new Map() };
      unit.roomy.forEach(({ el }) => keepAttribute(el, undo));
      change(undo);
      unit.applied = undo;
      undo.added.forEach((node) => unitOf.set(node, unit));
      releaseLines(unit, undo);
      matchFontSize(undo);
    });
    cramped.add(unit);
    translated = true;
  }

  // ---------- Место для перевода ----------

  /** Скрипт расставил слова и переносы под оригинал. Перевод течёт обычным текстом. */
  function releaseLines(unit, undo) {
    // Внешние обёртки идут раньше внутренних: внутри скрытой менять уже нечего.
    const gone = new Set();
    const hide = (el) => {
      if (!gone.has(el.parentElement)) setStyle(el, 'display', 'none', undo);
      gone.add(el);
    };
    const shown = [];
    for (const wrapper of unit.wrappers) {
      if (!wrapper.el.textContent) hide(wrapper.el);
      else shown.push(wrapper);
    }
    unit.soft.forEach(hide);
    for (const { el, piece } of shown) {
      if (!piece) continue;
      const row = el.parentElement;
      const { display, justifyContent } = getComputedStyle(row);
      // Одно слово на месте всей фразы ведёт себя как обычный абзац, а несколько кусков в гибкой строке — как колонки.
      if (/flex$/.test(display)) {
        if ([...row.children].filter((child) => getComputedStyle(child).display !== 'none').length < 2) continue;
        setStyle(row, 'display', 'block', undo);
        if (justifyContent === 'center') setStyle(row, 'text-align', 'center', undo);
      }
      setStyle(el, 'display', 'inline', undo);
    }
    if (!hasOwnLines(unit)) return;
    for (const el of [unit.parent, unit.group.parent, ...shown.map((wrapper) => wrapper.el)]) {
      if (/^(nowrap|pre)$/.test(getComputedStyle(el).whiteSpace)) setStyle(el, 'white-space', 'normal', undo);
    }
  }

  /** Разбил ли скрипт фразу на строки, а не только на слова. */
  function hasOwnLines({ soft, wrappers }) {
    return wrappers.some(({ el, piece }) => soft.length || (piece === 'apart' && el.closest('p, h1, h2, h3, h4, h5, h6')));
  }

  /** Элементы, где кроме этой фразы ничего нет и текст пока помещается. */
  function roomAround(unit) {
    const found = [];
    let el = unit.parent;
    for (let depth = 0; el && el !== document.body && depth < 6; depth++) {
      const { display, overflowX, overflowY, textOverflow } = getComputedStyle(el);
      if (display !== 'inline' && display !== 'contents') {
        found.push({
          el,
          high: !/auto|scroll/.test(overflowY) && el.scrollHeight <= el.clientHeight + 1,
          // Ширину задают скрипты, которые измерили оригинал. Ширину из стилей сайта не трогаем.
          wide: !/auto|scroll/.test(overflowX) && textOverflow === 'clip' && /px$/.test(el.style.width) && el.scrollWidth <= el.clientWidth + 1,
        });
      }
      const parent = el.parentElement;
      if (!parent || [...parent.childNodes].some((node) => node !== el && node.textContent.trim())) break;
      el = parent;
    }
    return found;
  }

  const cramped = new Set(); // фразы, которые уже подставлены, но место для них ещё не проверено

  /**
   * Перевод длиннее оригинала: заданная высота абзаца наложила бы его на следующий.
   * Измерения заставляют браузер пересчитать страницу, поэтому идут вместе с остальными, в pump.
   */
  function makeRoom() {
    for (const unit of cramped) if (unit.applied) release(unit, unit.roomy, unit.applied);
    cramped.clear();
  }

  function release(unit, roomy, undo) {
    for (const { el, wide } of roomy) if (wide && el.scrollWidth > el.clientWidth + 1) setStyle(el, 'width', 'max-content', undo);
    for (const { el, high } of roomy) {
      // Абзацу, который свёрстал скрипт, высота посчитана по строкам оригинала: лишняя тоже ни к чему.
      const counted = hasOwnLines(unit) && el.closest('p, h1, h2, h3, h4, h5, h6');
      if (high && (counted || el.scrollHeight > el.clientHeight + 1)) setStyle(el, 'height', 'auto', undo);
    }
  }

  /** Без !important: если страница сама поменяет стиль, её версия важнее. */
  function setStyle(el, name, value, undo) {
    keepAttribute(el, undo);
    const before = el.style.getPropertyValue(name);
    el.style.setProperty(name, value);
    undo.styles.push({ el, name, before, after: el.style.getPropertyValue(name) });
  }

  function keepAttribute(el, undo) {
    if (!undo.attributes.has(el)) undo.attributes.set(el, { attribute: el.getAttribute('style'), css: el.style.cssText });
  }

  function resetStyles(undo) {
    for (const { el, name, before, after } of undo.styles.reverse()) {
      if (el.style.getPropertyValue(name) === after) el.style.setProperty(name, before);
    }
    // Браузер переписывает атрибут по-своему, возвращаем исходную запись.
    for (const [el, { attribute, css }] of undo.attributes) {
      if (el.style.cssText !== css || el.getAttribute('style') === attribute) continue;
      if (attribute === null) el.removeAttribute('style');
      else el.setAttribute('style', attribute);
    }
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
    resetStyles(undo);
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
    makeRoom();
    while (state === 'on' && pageLang && running < CONCURRENCY) {
      const unit = nextUnit();
      if (!unit) break;
      running++;
      unit.busy = true;
      unit.roomy = roomAround(unit);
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
      if (reply !== source) apply(unit, (undo) => applyTree(tree, unit.group, undo));
      translated = true;
      return;
    }

    // Метки потерялись: переводим текст между элементами по отдельности, разметка цела в любом случае.
    const parts = partsOf(unit.group).filter(({ text }) => HAS_WORD.test(text));
    for (const part of parts) {
      const [, head, body, tail] = part.text.match(/^(\s*)([^]*?)(\s*)$/);
      part.reply = head + await request(body) + tail;
      if (stale()) return;
    }
    unit.done = true;
    apply(unit, (undo) => parts.forEach(({ group, gap, reply }) => fillGap(group, gap, reply, undo)));
  }

  /** Куски текста между элементами в порядке чтения. */
  function partsOf(group) {
    const { gaps } = describe(group);
    return group.gaps.flatMap((gap, i) => {
      const inner = group.elements[i]?.group;
      return [{ group, gap, text: gaps[i] }, ...(inner ? partsOf(inner) : [])];
    });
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
    const memo = newMemo();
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
    readable = false;
    starting = true;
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
      model: `Модель не скачана. Откройте приложение ${NAME} и скачайте её`,
      host: 'Chrome не подключён. Откройте приложение Lambe и нажмите «Подключить»',
      language: `Язык страницы не скачан. Откройте приложение ${NAME} и скачайте его`,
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
    if (left || state !== 'on') starting = false;
    if (!left) finished = 0;
    const step = left ? Math.floor(finished / (finished + left) * STEPS) : null;
    const changed = step !== shownStep;
    shownStep = step;
    // Сообщаем дважды: когда готова видимая часть и когда готово всё.
    if (state === 'on' && translated && done && (!left || (!readable && !waitsOnScreen()))) {
      const text = left ? 'Можно читать, остальное ещё переводится' : done;
      if (left) readable = true;
      else done = '';
      finishPanel(text);
    }
    if (!changed) return;
    drawRing();
    browser.runtime.sendMessage({ type: 'progress', step }).catch(() => {});
  }

  // ---------- Панель в углу страницы ----------

  let translated = false;
  let readable = false; // видимая часть готова, остальное переводится
  let done = ''; // что написать, когда видимая часть страницы готова
  let starting = false; // нажали, но первая фраза ещё не ушла в модель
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
    say(on ? 'Следующие страницы этого сайта переведутся сами' : 'Автоперевод этого сайта выключен');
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
        section, .fab { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; color: #1d1d1f; background: #fff;
          box-shadow: 0 0 0 1px rgb(0 0 0 / .08), 0 8px 24px rgb(0 0 0 / .16); }
        section { width: 320px; max-width: calc(100vw - 40px); display: grid; padding: 12px 14px 14px 16px; border-radius: 14px; font: 14px/20px -apple-system, sans-serif; }
        header { display: flex; align-items: flex-start; gap: 8px; }
        p { flex: 1; margin: 0; font-weight: 600; }
        button { font: inherit; color: inherit; border: 0; cursor: pointer; }
        button:focus-visible, input:focus-visible { outline: 3px solid #1f6feb; outline-offset: 2px; }
        .close { display: grid; place-items: center; flex: none; width: 24px; height: 24px; margin: -2px -4px 0 0; padding: 0;
          border-radius: 50%; color: #6e6e73; background: none; }
        .close svg { width: 14px; height: 14px; }
        /* Управление спрятано за круглой кнопкой. */
        .fab { display: grid; place-items: center; width: 48px; height: 48px; padding: 0; border-radius: 50%; color: #1f7a6b;
          touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
        .fab > * { grid-area: 1 / 1; }
        .letter { width: 22px; height: 22px; }
        .ring { width: 40px; height: 40px; fill: none; stroke: #1f7a6b; stroke-width: 2; transform: rotate(-90deg); }
        .ring circle:first-child { opacity: .22; }
        .ring circle:last-child { stroke-linecap: round; transition: stroke-dasharray .3s; }
        /* Пока модель загружается, доли ещё нет: кольцо крутится. */
        .ring.waiting { animation: turn 1s linear infinite; }
        @keyframes turn { to { transform: rotate(270deg); } }
        /* Меню открывается над кнопкой. */
        .menu { bottom: 78px; width: 280px; padding: 6px 14px; }
        .menu header { align-items: center; min-height: 32px; padding: 4px 0; }
        .menu p { color: #6e6e73; font-size: 13px; line-height: 18px; font-weight: 400; }
        .menu .close { display: none; }
        .switch { min-height: 36px; margin: 0 -8px; padding: 0 8px; border-radius: 8px; text-align: start; background: none; }
        label { display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; }
        label span { flex: 1; min-width: 0; }
        label b { display: block; overflow: hidden; color: #6e6e73; font-size: 12px; line-height: 16px; font-weight: inherit; text-overflow: ellipsis; white-space: nowrap; }
        input { flex: none; margin: 0; accent-color: #1f7a6b; cursor: pointer; }
        /* Готовый переключатель есть только в Safari. */
        input.drawn { appearance: none; position: relative; width: 38px; height: 22px; border-radius: 11px; background: #8e8e93; transition: background .15s; }
        input.drawn::after { content: ''; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
        input.drawn:checked { background: #1f7a6b; }
        input.drawn:checked::after { transform: translateX(16px); }
        /* На сенсорном экране кнопка и строки рассчитаны на палец. */
        .touch { right: max(16px, env(safe-area-inset-right)); bottom: calc(16px + env(safe-area-inset-bottom)); }
        .fab.touch { width: 56px; height: 56px; }
        .touch .letter { width: 26px; height: 26px; }
        .touch .ring { width: 48px; height: 48px; }
        section.touch { width: 300px; max-width: calc(100vw - 32px); padding: 8px 16px; border-radius: 22px; font-size: 16px; line-height: 22px; -webkit-tap-highlight-color: transparent; }
        .touch header { align-items: center; min-height: 44px; padding: 0; }
        .touch .close { width: 44px; height: 44px; margin: 0 -12px 0 0; }
        .touch.menu { bottom: calc(82px + env(safe-area-inset-bottom)); }
        .touch.menu p { font-size: 15px; line-height: 22px; }
        .touch .switch, .touch label { min-height: 48px; }
        .touch label b { font-size: 14px; line-height: 18px; }
        /* После касания :hover остаётся на элементе. */
        @media (hover: hover) {
          .fab:hover, .switch:hover, .close:hover { background: #f2f2f4; }
          .close:hover { color: #1d1d1f; }
        }
        @media (prefers-color-scheme: dark) {
          section, .fab { color: #f5f5f7; background: #2c2c2e; box-shadow: 0 0 0 1px rgb(255 255 255 / .12), 0 8px 24px rgb(0 0 0 / .4); }
          .ring { stroke: #5fc7b2; }
          .fab { color: #5fc7b2; }
          .menu p, label b, .close { color: #aeaeb2; }
        }
        @media (prefers-color-scheme: dark) and (hover: hover) {
          .fab:hover, .switch:hover, .close:hover { background: #3a3a3c; }
          .close:hover { color: #f5f5f7; }
        }
        @media (prefers-reduced-motion: reduce) { .ring.waiting { animation: none; } .ring circle:last-child, input.drawn, input.drawn::after { transition: none; } }
      </style>
      <button class="fab" type="button" aria-expanded="false" hidden>
        <svg class="letter" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" transform="translate(4.48 4.25) scale(0.024)" d="M248 646C435 646 603 482 603 355C603 300 580 275 542 275C506 275 473 297 460 322C490 354 502 382 502 421C502 518 440 571 326 571C201 571 117 489 117 365C117 267 171 189 306 115L436 115C504 115 560 86 626 20L627 17C627 13 621 1 616 0C589 15 570 21 492 21L191 21C123 21 68 50 1 116L0 119C0 123 6 135 11 136C38 121 57 115 135 115L241 115L241 119C85 197 11 291 11 419C11 548 97 646 248 646Z"/></svg>
        <svg class="ring" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="10" pathLength="100"/></svg>
      </button>
      <section aria-label="${NAME}">
        <header>
          <p role="status"></p>
          <button class="close" type="button" aria-label="Закрыть" title="Закрыть">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </header>
        <button class="switch" type="button"></button>
        <label><span>Всегда переводить <b></b></span><input type="checkbox" switch></label>
      </section>`;
    const find = (selector) => root.querySelector(selector);
    const built = { host, root, message: find('p'), ring: find('.ring'), fab: find('.fab'), section: find('section'), button: find('.switch'), label: find('label'), auto: find('input'),
      controls: false, open: false };
    if (!('switch' in HTMLInputElement.prototype)) built.auto.className = 'drawn';
    find('label b').textContent = site;
    built.auto.ariaLabel = `Всегда переводить ${site}`;
    find('.close').addEventListener('click', hidePanel);
    const touch = matchMedia('(pointer: coarse)').matches;
    built.fab.addEventListener('click', () => openMenu(!panel.open));
    built.button.addEventListener('click', () => {
      openMenu(false);
      toggle();
    });
    built.auto.addEventListener('change', () => setAuto(built.auto.checked));
    for (const node of [built.fab, built.section]) {
      node.classList.toggle('touch', touch);
      // Пока указатель на кнопке или панели, они не исчезают из-под него.
      node.addEventListener('pointerenter', () => clearTimeout(panelTimer));
      node.addEventListener('pointerleave', () => { if (panel.timed) hideLater(3000); });
    }
    return built;
  }

  /** Перевод ещё идёт: круглая кнопка до конца остаётся на экране и показывает кольцо. */
  function isBusy() {
    return state === 'on' && (starting || shownStep !== null);
  }

  function drawRing() {
    if (!panel) return;
    // У переведённой страницы кольцо полное, у оригинала его нет.
    const step = starting ? 0 : shownStep ?? STEPS;
    panel.ring.toggleAttribute('hidden', state !== 'on');
    panel.ring.classList.toggle('waiting', step === 0);
    panel.ring.lastElementChild.style.strokeDasharray = `${step * 100 / STEPS || 25} 200`;
  }

  function say(text) {
    panel.message.textContent = text;
    panel.fab.ariaLabel = `${NAME}: ${text}`;
  }

  /** Сообщение без управления показываем сразу, остальное ждёт нажатия круглой кнопки. */
  function layOut() {
    const menu = panel.controls;
    panel.fab.hidden = !menu;
    panel.fab.ariaExpanded = String(panel.open);
    panel.section.classList.toggle('menu', menu);
    panel.section.hidden = menu && !panel.open;
  }

  function openMenu(open) {
    if (panel.open === open) return;
    const focused = panel.section.contains(panel.root.activeElement);
    panel.open = open;
    layOut();
    // Меню скрылось вместе с нажатой кнопкой. Без переноса фокуса обход с клавиатуры начался бы сначала.
    if (!open && focused) panel.fab.focus({ preventScroll: true });
    if (open) {
      clearTimeout(panelTimer);
      document.addEventListener('pointerdown', closeOutside, true);
      document.addEventListener('keydown', closeOnEscape, true);
    } else {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
      if (panel.timed) hideLater(3000);
    }
  }

  function closeOutside(event) {
    if (event.target !== panel.host) openMenu(false);
  }

  function closeOnEscape(event) {
    if (event.key === 'Escape') openMenu(false);
  }

  async function showPanel(text, { controls = false, timeout = 0 } = {}) {
    panel ??= buildPanel();
    clearTimeout(panelTimer);
    panel.timed = false;
    say(text);
    drawRing();
    if (!controls) openMenu(false);
    panel.controls = controls;
    layOut();
    panel.button.hidden = !controls;
    panel.button.textContent = state === 'on' ? 'Показать оригинал' : 'Показать перевод';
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
    say(text);
    drawRing();
    hideLater(6000);
  }

  function hideLater(timeout) {
    clearTimeout(panelTimer);
    panel.timed = true;
    if (panel.open || isBusy()) return;
    // Отсчёт начнётся, когда указатель уйдёт с кнопки или панели.
    // После касания :hover остаётся на элементе, поэтому проверяем его только с мышью.
    if (matchMedia('(hover: hover)').matches && [panel.fab, panel.section].some((node) => node.matches(':hover'))) return;
    panelTimer = setTimeout(hidePanel, timeout);
  }

  function hidePanel() {
    clearTimeout(panelTimer);
    if (panel) openMenu(false);
    // Закрытие меню могло снова завести отсчёт.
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
