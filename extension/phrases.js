// Где на странице кончается фраза, решает не разметка, а то, что видит читатель. Скрипты анимации
// и вёрстки кладут каждое слово, слог или букву в отдельный элемент и сами расставляют переносы.
// Здесь такие обёртки отличаются от настоящих элементов, а код — от обычного текста.
globalThis.__lambePhrases = (() => {
  const WRAPPERS = new Set(['SPAN', 'DIV', 'FONT']);
  const HEADINGS = 'p, h1, h2, h3, h4, h5, h6';
  const LOOK = ['color', 'cursor', 'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'textTransform'];
  const BOX = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
  /** Код длиннее этого на страницах почти всегда лежит в <pre>. */
  const MAX_CODE = 160;

  // ---------- Код ----------

  const TOKEN = [
    /^[a-z_$][\w$]+(\.[\w$]{2,})+$/i, // tools.shell, script.snapshot, Node.js
    /^[\w$]*[a-z0-9$]_[\w$]+$/i, // post_message
    /^[a-z]+[A-Z][\w$]*$/, // lastAuthor
    /^--[a-z][\w-]*$/, // --json
    /^[\w$.]+\(\);?$/, // run()
  ];
  // Те же знаки встречаются и в обычном тексте: «import your data (CSV)», «let us know», «model(s)».
  const SHAPE = [
    /^\{.*\}$/s, // { channel, text }
    /^\[\s*[[{"'].*\]$/s, // [{ number: 4127, … }]
    /^[\w$.]+\s*\{.*\}$/s, // execute { code }
    /^([a-z_$][\w$]*|[\w$]+(\.[\w$]{2,})+)\((?!s\)|es\))[\w$.,\s'"]*\);?$/, // search(query)
    /^[\w$]+(\.[\w$]+)+\(.*\)[;,]?$/s, // issue.title.includes("crash")
    /^(Array|Map|Object|Promise|Set)\([^)]*\)$/, // Array(47)
    /=>|[!=]==|&&|\|\||\$\{|\{$|[)}\]];$/,
    /^for\s*\((const|let|var)\s/,
    /^(const|let|var)\s+([\w$]+|[{[][^=]*)\s*(:[^=]+)?=/,
    /^(await|return)\s+[\w$.]+\(/,
    /^import\s+(["'{*]|.+\sfrom\s+["'])/,
    /^(export|async)\s+(default|const|class|function)\s|^function\s+[\w$]*\(/,
  ];

  function isCode(text) {
    text = text.trim();
    if (text.length < 2 || text.length > MAX_CODE || !/[a-z]/i.test(text)) return false;
    // «Читайте docs.example.com,» разбивают на слова вместе со знаками.
    if (TOKEN.some((shape) => shape.test(text.replace(/[,:.]$/, '')))) return true;
    if (!SHAPE.some((shape) => shape.test(text))) return false;
    // Предложение, в котором встретился кусок кода, переводим. Слова внутри строк кода не в счёт.
    const bare = text.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""');
    return !/\p{L}{2}[.!?]$/u.test(text) && !/\p{L}[\p{L}'’-]*([,\s]+\p{L}[\p{L}'’-]*){4}/u.test(bare);
  }

  const NAME = /^[a-z][\w$.]*$/;
  const ARGUMENTS = /^[({].*[)}]$/s;

  /** Имя и аргументы часто лежат рядом в разных элементах: execute и { code }. */
  function isCodeElement(el) {
    const text = shortText(el);
    if (!text) return false;
    if (isCode(text)) return !isSyllable(el) && !isGlued(el, text) && isOneLine(el);
    if (NAME.test(text)) {
      const next = beside(el, 'nextElementSibling');
      return ARGUMENTS.test(next) && isCode(text + next);
    }
    if (ARGUMENTS.test(text)) {
      const name = beside(el, 'previousElementSibling');
      return NAME.test(name) && isCode(name + text);
    }
    return false;
  }

  /** Соседние ссылки docs и Home без пробела между ними читаются как docsHome. */
  function isGlued(el, text) {
    return /^\w+$/.test(text) && ![...el.querySelectorAll('*'), el].some((part) =>
      [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim() === text));
  }

  /** Без блоков внутри. Иначе код и подпись под ним слились бы в один текст: их проверяем по отдельности. */
  function isOneLine(el) {
    return [...el.querySelectorAll('*')].every((child) => !child.textContent.trim() || /^(inline|contents|none|ruby)/.test(getComputedStyle(child).display));
  }

  /** Кусок слова: choScript из «Psy-choScript» похож на имя в коде, но это обычное слово с переносом. */
  function isSyllable(el) {
    if (!WRAPPERS.has(el.tagName) || getComputedStyle(el).display !== 'inline') return false;
    return touches(el, 1);
  }

  /** Подпись над строкой слов — отдельный блок. В гибкой строке блоками становятся и сами слова. */
  function isBlock(next, el) {
    const display = (item) => getComputedStyle(item).display;
    return !/^(inline|contents)/.test(display(next)) && display(next) !== display(el);
  }

  /** Стоит ли рядом в той же строке без пробела кусок хотя бы из length букв. */
  function touches(el, length) {
    const meets = (side, edge) => {
      let next = el[side];
      while (next && !next.textContent) next = next[side];
      if (next?.nodeType === Node.ELEMENT_NODE && isBlock(next, el)) return false;
      return !!next && next.textContent.trim().length >= length && edge.test(next.textContent);
    };
    return (/^\p{L}/u.test(el.textContent) && meets('previousSibling', /\p{L}$/u)) ||
      (/\p{L}$/u.test(el.textContent) && meets('nextSibling', /^\p{L}/u));
  }

  /** Текст ближайшего непустого соседа. */
  function beside(el, side) {
    let next = el[side];
    while (next && !next.textContent.trim()) next = next[side];
    return next ? shortText(next) : '';
  }

  /** Текст элемента или пустая строка, если он слишком длинный для кода. */
  function shortText(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node; (node = walker.nextNode());) {
      text += node.nodeValue;
      if (text.length > MAX_CODE * 2) return '';
    }
    return text.trim();
  }

  // ---------- Обёртки ----------

  /** Обёртка без роли, подсказки, рамки и фона. Цвет и начертание у неё могут быть свои. */
  function isBare(el, style) {
    if (!WRAPPERS.has(el.tagName) || el.id || el.shadowRoot) return false;
    if (['title', 'role', 'tabindex', 'onclick', 'aria-label'].some((name) => el.hasAttribute(name))) return false;
    // Пустые элементы рисуют значки.
    if (!el.textContent.trim() && (el.childElementCount || !el.textContent)) return false;
    if (!/^(rgba\(.*, 0\)|transparent)$/.test(style.backgroundColor)) return false;
    if (style.backgroundImage !== 'none' && style.webkitBackgroundClip !== 'text') return false;
    if (style.float !== 'none' || !/^(static|relative)$/.test(style.position)) return false;
    if (style.display !== 'contents' && BOX.some((name) => parseFloat(style[name]))) return false;
    return ['::before', '::after'].every((name) => /^(none|normal|)$/.test(getComputedStyle(el, name).content));
  }

  /** Обёртка, которую читатель не видит: текст в ней выглядит так же, как вокруг. */
  function isPlain(el, style) {
    if (!isBare(el, style)) return false;
    // У пробела вид текста не важен.
    if (!el.textContent.trim()) return true;
    const outer = getComputedStyle(el.parentElement);
    return style.backgroundImage === 'none' && style.textDecorationLine === 'none' && LOOK.every((name) => style[name] === outer[name]);
  }

  /** Знак переноса, который скрипт вставил в середину слова. */
  function isHyphen(el) {
    return !el.firstChild && WRAPPERS.has(el.tagName) && /^"[-\u00ad\u2010]"$/.test(getComputedStyle(el, '::after').content);
  }

  /** Абзац, внутри которого лежит элемент. Скрипты делят его и на строчные, и на блочные элементы. */
  function paragraphOf(el) {
    const parent = el.parentElement;
    const known = parent.closest(HEADINGS);
    if (known) return known;
    let root = parent;
    while (root.parentElement && root.tagName !== 'LI') {
      const { display } = getComputedStyle(root);
      // Гибкая ссылка или кнопка — уже не строка текста, а своя раскладка.
      if (display !== 'inline' && display !== 'contents' && root.tagName !== 'SPAN' && !(WRAPPERS.has(root.tagName) && display === 'inline-block')) break;
      root = root.parentElement;
    }
    return root;
  }

  /** Разбит ли текст абзаца на слова или буквы. */
  function isSplit(root, memo) {
    let split = memo.split.get(root);
    if (split === undefined) memo.split.set(root, (split = countPieces(root)));
    return split;
  }

  function countPieces(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let all = 0;
    let single = 0;
    for (let node; (node = walker.nextNode());) {
      const text = node.nodeValue.trim();
      const parent = node.parentElement;
      if (!text || parent.closest('code, script, style')) continue;
      all++;
      if (parent !== root && WRAPPERS.has(parent.tagName) && !/\s/.test(text)) single++;
      // Обычный текст виден сразу, дочитывать длинную страницу незачем.
      if (all - single > 40) return false;
    }
    if (single < (root.matches(HEADINGS) ? 2 : 3) || single < all * 0.7) return false;
    // «Лондон<br>Париж»: перенос после каждого слова поставил автор, а не скрипт.
    const breaks = [...root.querySelectorAll('br')].filter((br) => getComputedStyle(br).display !== 'none');
    return breaks.length < single / 2;
  }

  /**
   * Кусок разбитого абзаца, который лежит в своей коробке: слово в inline-block, слово в гибкой строке
   * или целая строка. Возвращает null, 'close' или 'apart' — тогда перед куском нужен пробел.
   */
  function pieceOf(el, style, memo) {
    if (!WRAPPERS.has(el.tagName) || !el.textContent) return null;
    const em = parseFloat(style.fontSize) || 16;
    const margin = Math.max(parseFloat(style.marginLeft) || 0, parseFloat(style.marginRight) || 0);
    if (margin > em * 0.6 || !isBare(el, style)) return null;
    // Своей ширины у пробела может не быть, но пробел в тексте уже есть.
    const between = el.textContent.trim() && margin > em * 0.1 ? 'apart' : 'close';
    // Слова в коробках вплотную друг к другу — это сменяющие друг друга надписи, а не фраза.
    const swapped = between === 'close' && el.textContent.trim().length > 1 && touches(el, 2);
    if (style.display.startsWith('inline-')) return !swapped && isSplit(paragraphOf(el), memo) ? between : null;

    const parent = el.parentElement;
    const outer = getComputedStyle(parent);
    if (/flex$/.test(outer.display)) {
      const gap = parseFloat(outer.columnGap) || 0;
      if (!outer.flexDirection.startsWith('row') || gap > em * 0.6 || /space/.test(outer.justifyContent)) return null;
      if (!isSplit(parent, memo)) return null;
      return gap > em * 0.1 ? 'apart' : swapped ? null : between;
    }
    return isLine(el, parent, memo) ? 'apart' : null;
  }

  /** Строки одного абзаца: одинаковые блоки внутри <p> или заголовка, фраза переходит из одного в другой. */
  function isLine(el, parent, memo) {
    const root = parent.closest(HEADINGS);
    if (!root) return false;
    const lines = [...parent.children];
    // У строки бывает вторая обёртка, которая прячет её до начала анимации.
    if (lines.length === 1 && parent !== root) return isLine(parent, parent.parentElement, memo);
    if (lines.length < 2 || lines.some((line) => line.tagName !== el.tagName || line.className !== el.className)) return false;
    if ([...parent.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim())) return false;
    if (isSplit(root, memo)) return true;
    return lines.slice(1).some((line, i) => /[^.!?:;…\s]\s*$/.test(lines[i].textContent) && /^\s*\p{Ll}/u.test(line.textContent));
  }

  /** Пробел на конце строки, который скрипт спрятал: в тексте он нужен. */
  function isHiddenSpace(el, memo) {
    return WRAPPERS.has(el.tagName) && !el.childElementCount && /^\s+$/.test(el.textContent) && isSplit(paragraphOf(el), memo);
  }

  /** Перенос, который не разделяет фразы: скрытый или поставленный скриптом между словами. */
  function isSoftBreak(br, memo) {
    if (getComputedStyle(br).display === 'none') return true;
    return isSplit(paragraphOf(br), memo);
  }

  return { isCode, isCodeElement, isHiddenSpace, isPlain, isHyphen, isSoftBreak, isSplit, paragraphOf, pieceOf };
})();
