// Метки <t1>…</t1> заменяют модели вложенные элементы абзаца. Модель их иногда теряет,
// поэтому разбор восстанавливает то, что можно восстановить без ущерба для смысла.
// Файл не обращается к странице: его же проверяют тесты в Node.
globalThis.__lambeMarkup = (() => {
  const PAIRS = { '«': '»', '“': '”', '"': '"' };

  /*
   * Группа: { gaps: [строка, …], elements: [{ id, group, text, link }, …] }.
   * gaps[i] стоит перед elements[i], последний — в конце.
   * group = null у элементов, содержимое которых не переводится (код, сноски, картинки);
   * text — то, что от них видит модель. link — элемент нельзя потерять.
   */

  function serialize(group) {
    const [from, to] = range(group);
    let out = '';
    for (let i = from; i <= to; i++) {
      out += group.gaps[i];
      if (i === to) break;
      const { id, group: inner, text } = group.elements[i];
      out += `<t${id}>${inner ? serializeAll(inner) : text}</t${id}>`;
    }
    return out.trim();
  }

  function serializeAll(group) {
    return group.gaps.map((gap, i) => {
      const element = group.elements[i];
      if (!element) return gap;
      return `${gap}<t${element.id}>${element.group ? serializeAll(element.group) : element.text}</t${element.id}>`;
    }).join('');
  }

  /** Значки по краям фразы модели не нужны: на них она теряет метки чаще всего. */
  function range(group) {
    const silent = (element) => element && !element.group && !element.text;
    let from = 0;
    let to = group.elements.length;
    while (from < to && !group.gaps[from].trim() && silent(group.elements[from])) from++;
    while (to > from && !group.gaps[to].trim() && silent(group.elements[to - 1])) to--;
    return [from, to];
  }

  /** Возвращает { texts, elements } или null, если перевод нельзя разложить по элементам. */
  function parse(reply, group) {
    const [from, to] = range(group);
    const core = { gaps: group.gaps.slice(from, to + 1), elements: group.elements.slice(from, to) };
    const out = tree(closeQuotes(reply.trim(), serialize(group)), core);
    if (!out || !repair(out, core)) return null;
    // Пробел между значком с краю и текстом модель не видела.
    out.texts[0] = core.gaps[0].match(/^\s*/)[0] + out.texts[0].trimStart();
    out.texts.push(out.texts.pop().trimEnd() + core.gaps.at(-1).match(/\s*$/)[0]);
    const untouched = (element) => ({ element, texts: [''], elements: [] });
    return {
      texts: [...group.gaps.slice(0, from), ...out.texts, ...group.gaps.slice(to + 1)],
      elements: [
        ...group.elements.slice(0, from).map(untouched),
        ...out.elements,
        ...group.elements.slice(to).map(untouched),
      ],
    };
  }

  /**
   * Перед закрывающей меткой модель часто теряет вторую кавычку: <t1>«Аполлон-8</t1>.
   * Пару возвращаем в конец того же элемента. Если кавычка не закрыта и в оригинале, ничего не меняем.
   */
  function closeQuotes(reply, source) {
    if (unclosed(source).length) return reply;
    // С конца, чтобы вставки не сдвигали остальные места; из двух в одном месте внешняя встаёт правее.
    const lost = unclosed(reply).filter(({ end }) => end !== null).sort((a, b) => b.end - a.end || a.at - b.at);
    for (const { mark, end } of lost) {
      const inside = reply.slice(0, end).replace(/[\s,;:]+$/, '');
      reply = inside + PAIRS[mark] + reply.slice(inside.length);
    }
    return reply;
  }

  /** Незакрытые кавычки; end — конец содержимого элемента, где стоит кавычка, вне элементов null. */
  function unclosed(text) {
    const open = [];
    const lost = [];
    const tags = [];
    let before = ' ';
    for (const m of text.matchAll(/<\/?t\d+>|[^]/g)) {
      const mark = m[0];
      if (mark.length > 1) {
        if (mark[1] !== '/') { tags.push([]); continue; }
        for (const quote of tags.pop() ?? []) quote.end ??= m.index;
        continue;
      }
      const opens = mark in PAIRS && /[\s([{«“„"—–-]/.test(before);
      if (opens) {
        // Прямые кавычки друг в друга не вкладывают: прежняя осталась без пары.
        const same = mark === '"' ? open.findIndex((quote) => quote.mark === mark) : -1;
        if (same >= 0) lost.push(...open.splice(same, 1));
        const quote = { mark, at: m.index, end: null };
        open.push(quote);
        tags.at(-1)?.push(quote);
      } else {
        const pair = open.findLastIndex((quote) => PAIRS[quote.mark] === mark);
        if (pair >= 0) open.splice(pair, 1);
      }
      before = mark;
    }
    return [...lost, ...open];
  }

  function tree(text, group) {
    // Модель любит оборачивать код в обратные кавычки, на странице они лишние.
    if (!serializeAll(group).includes('`')) text = text.replace(/`(<t\d+>)|(<\/t\d+>)`/g, '$1$2').replaceAll('`', '');
    const root = { texts: [''], elements: [] };
    const stack = [{ out: root, group, id: 0 }];
    const tag = /<\s*(\/?)\s*t(\d+)\s*(\/?)\s*>/gi;
    let last = 0;
    for (let m; (m = tag.exec(text)); last = tag.lastIndex) {
      const top = stack.at(-1);
      top.out.texts[top.out.texts.length - 1] += text.slice(last, m.index);
      const id = Number(m[2]);
      if (m[1]) {
        if (top.id !== id) return null;
        stack.pop();
        continue;
      }
      const element = top.group?.elements.find((e) => e.id === id);
      if (!element || top.out.elements.some((e) => e.element === element)) return null;
      const out = { element, texts: [''], elements: [] };
      top.out.elements.push(out);
      top.out.texts.push('');
      if (!m[3]) stack.push({ out, group: element.group, id });
    }
    if (stack.length !== 1) return null;
    root.texts[root.texts.length - 1] += text.slice(last);
    return root;
  }

  function repair(out, group) {
    for (const child of out.elements) {
      if (!child.element.group) continue;
      if (!repair(child, child.element.group)) return false;
      // Пустая ссылка на месте непустой — потерянный текст.
      if (/\p{L}/u.test(plain(child.element.group)) && !/\S/.test(textOf(child))) return false;
    }
    for (const element of group.elements) {
      if (out.elements.some((child) => child.element === element)) continue;
      if (!insertLost(out, group, element)) return false;
    }
    return true;
  }

  function insertLost(out, group, element) {
    const source = element.group ? plain(element.group).trim() : element.text;
    // Код и названия модель часто оставляет в тексте без метки: находим их буквально.
    if (source.length > 1 && !element.group?.elements.length) {
      for (let i = 0; i < out.texts.length; i++) {
        const at = out.texts[i].indexOf(source);
        if (at >= 0) return split(out, i, at, at + source.length, { element, texts: [source], elements: [] });
      }
    }
    if (element.link || element.text || element.group?.elements.length) return false;
    // Выделение без ссылки: слово уже есть в переводе, теряется только начертание.
    // Сноска или картинка: ставим туда же, где она была относительно длины фразы.
    const index = group.elements.indexOf(element);
    const before = group.gaps.slice(0, index + 1).join('').length +
      group.elements.slice(0, index).reduce((n, e) => n + (e.group ? plain(e.group) : e.text).length, 0);
    const share = before / Math.max(1, plain(group).length);
    let left = Math.round(share * textOf(out).length);
    for (let i = 0; i < out.texts.length; i++) {
      const text = out.texts[i];
      if (left <= text.length || i === out.texts.length - 1) {
        const at = boundary(text, Math.min(left, text.length));
        return split(out, i, at, at, { element, texts: [''], elements: [] });
      }
      left -= text.length + textOf(out.elements[i]).length;
      if (left < 0) left = 0;
    }
    return false;
  }

  /** Ближайший конец слова, а если рядом кончается предложение — его конец. */
  function boundary(text, at) {
    let best = null;
    for (const m of text.matchAll(/[.!?…]+(?=\s|$)|[,;:]?(?=\s)|$/g)) {
      const end = m.index + m[0].length;
      const cost = Math.abs(end - at) - (/[.!?…]/.test(m[0]) ? 12 : 0);
      if (!best || cost < best.cost) best = { end, cost };
    }
    return best.end;
  }

  function split(out, i, from, to, child) {
    const text = out.texts[i];
    out.texts.splice(i, 1, text.slice(0, from), text.slice(to));
    out.elements.splice(i, 0, child);
    return true;
  }

  function plain(group) {
    return group.gaps.map((gap, i) => {
      const element = group.elements[i];
      return gap + (element ? (element.group ? plain(element.group) : element.text) : '');
    }).join('');
  }

  function textOf(out) {
    return out.texts.map((text, i) => text + (out.elements[i] ? textOf(out.elements[i]) : '')).join('');
  }

  return { serialize, parse };
})();
