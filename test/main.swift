import AppKit

// Использование: harness <расширение> <страница> <папка для снимков> [check | auto | split] или harness memory
let args = CommandLine.arguments
if let mode = ProcessInfo.processInfo.environment["FAKE"] { 
    // DELAY — секунды на один запрос: без задержки не видно, как идёт перевод.
    let delay = Double(ProcessInfo.processInfo.environment["DELAY"] ?? "") ?? 0
    Translator.generate = { head, text, _ in
        try await Task.sleep(for: .seconds(delay))
        // Так модель отвечает на фрагмент, на котором зациклилась.
        if mode == "stuck", text.contains("Save changes") { throw Engine.Failure.tooLong }
        // Так модель отвечает на абзац, который не поместился в контекст: по предложению она переводит.
        if mode == "long", text.count > 140 { throw Engine.Failure.tooLong }
        // Так модель пишет справку вместо перевода названия, а на повторную просьбу добавляет пояснение.
        if mode == "wordy", text.contains("Save changes") {
            return head.contains("short heading") ? fake(text, mode: mode) + " (пояснение)" : "«Сохранить изменения» — надпись на кнопке, которая записывает правки в файл"
        }
        return fake(text, mode: mode)
    }
 }

/// Подставная модель: заменяет латиницу кириллицей, настоящего перевода не даёт.
/// `broken` теряет метки, `reorder` меняет их порядок.
func fake(_ text: String, mode: String) -> String {
    let tag = #/<t(\d+)>.*?<\/t\1>|\[(\d+)\].*?\[\/\2\]/#
    var parts: [String] = []
    var rest = text[...]
    while let match = rest.firstMatch(of: tag) {
        parts += [String(rest[..<match.range.lowerBound]), String(rest[match.range])]
        rest = rest[match.range.upperBound...]
    }
    parts.append(String(rest))
    if mode == "reorder" { parts.reverse() }
    let marks = #/<\/?t\d+>|\[\/?\d+\]/#
    let letters = Dictionary(uniqueKeysWithValues: zip("abcdefghijklmnopqrstuvwxyz", "абцдефгхижклмнопярстуввхыз"))
    let cyrillic = { (part: Substring) in String(part.lowercased().map { letters[$0] ?? $0 }) }
    let joined = parts.joined()
    var result = ""
    var position = joined.startIndex
    for match in joined.matches(of: marks) {
        result += cyrillic(joined[position..<match.range.lowerBound])
        if mode != "broken" { result += joined[match.range] }
        position = match.range.upperBound
    }
    return result + cyrillic(joined[position...])
}

/// Автоперевод: включить на одной странице, проверить на других страницах сайта, выключить.
@MainActor func checkAuto(_ h: Harness, page: URL, out: String) async -> Int32 {
    var failed = 0
    func check(_ name: String, _ code: String) async {
        let ok = (await h.js(code) as? NSNumber)?.boolValue == true
        if !ok { failed += 1 }
        print(ok ? "ok  " : "FAIL", name)
    }
    func go(_ name: String) async {
        await h.go(to: page.deletingLastPathComponent().appending(path: name))
        await h.settle()
    }
    let translated = "return /[а-яё]{3}/i.test(document.querySelector('h1').textContent)"
    let original = "return !/[а-яё]/i.test(document.querySelector('h1').textContent)"
    let panel = "return !!document.getElementById('lambe-toast')"
    let noPanel = "return !document.getElementById('lambe-toast')"
    // Круглая кнопка стоит в правом нижнем углу, меню открывается над ней.
    func menu() async {
        h.click(x: h.webView.bounds.width - 44, y: h.webView.bounds.height - 44)
        try? await Task.sleep(for: .milliseconds(300))
    }
    let flip = { h.click(x: h.webView.bounds.width - 53, y: h.webView.bounds.height - 106) }

    func expect(_ name: String, _ ok: Bool) {
        if !ok { failed += 1 }
        print(ok ? "ok  " : "FAIL", name)
    }
    let icon = h.icon()
    await check("без нажатия страница не переведена", original)
    await check("без нажатия панели нет", noPanel)
    h.press()
    try? await Task.sleep(for: .seconds(1))
    if ProcessInfo.processInfo.environment["DELAY"] != nil {
        for step in 1...2 {
            await h.snapshot("\(out)/progress-\(step).png")
            try? h.icon()?.write(to: URL(fileURLWithPath: "\(out)/icon-\(step).tiff"))
            expect("на кнопке кольцо, снимок \(step)", icon != nil && h.icon() != icon)
            try? await Task.sleep(for: .milliseconds(800))
        }
        await go("page-ru.html")
        expect("переход посреди перевода убирает кольцо", h.icon() == icon)
        await go("page.html")
        h.press()
        try? await Task.sleep(for: .seconds(1))
    }
    await h.settle()
    await check("кнопка переводит страницу", translated)
    expect("после перевода кольца нет", h.icon() == icon)
    await check("панель с переключателем видна", panel)
    await h.snapshot("\(out)/panel-manual.png")
    await menu()
    await h.snapshot("\(out)/panel-menu.png")
    flip()
    try? await Task.sleep(for: .milliseconds(700))
    await h.snapshot("\(out)/panel-enabled.png")

    await go("page-next.html")
    await check("следующая страница переведена сама", translated)
    await check("панель сообщает об автопереводе", panel)
    await h.snapshot("\(out)/panel-auto.png")
    try? await Task.sleep(for: .seconds(6))
    await check("панель исчезла сама", noPanel)

    await go("page-ru.html")
    await check("русская страница не тронута", "return document.body.textContent.includes('The quick brown fox')")
    await check("на русской странице нет панели", noPanel)

    await go("page-next.html")
    h.press()
    try? await Task.sleep(for: .seconds(1))
    await check("кнопка вернула оригинал", original)
    await check("переключатель доступен и после возврата", panel)
    await h.snapshot("\(out)/panel-original.png")
    // Пункт меню стоит на одном месте, меняется только надпись.
    let swap = { h.click(x: h.webView.bounds.width - 200, y: h.webView.bounds.height - 146) }
    await menu()
    swap()
    try? await Task.sleep(for: .seconds(1))
    await check("пункт меню вернул перевод", translated)
    await h.snapshot("\(out)/panel-back.png")
    await menu()
    swap()
    try? await Task.sleep(for: .seconds(1))
    await check("тот же пункт снова показал оригинал", original)
    await menu()
    flip()
    try? await Task.sleep(for: .milliseconds(700))
    await h.snapshot("\(out)/panel-disabled.png")

    await go("page.html")
    await check("после выключения страница не переводится", original)
    await check("после выключения панели нет", noPanel)
    h.printErrors()
    print(failed == 0 ? "Все проверки прошли" : "Не прошло: \(failed)")
    return failed == 0 ? 0 : 1
}

/// Текст, который скрипты разбили на слова, буквы и строки: test/page-split.html.
@MainActor func checkSplit(_ h: Harness, out: String) async -> Int32 {
    var failed = 0
    func expect(_ name: String, _ ok: Bool, _ detail: Any? = nil) {
        if !ok { failed += 1 }
        print(ok ? "ok  " : "FAIL", name)
        if !ok, let detail { print("     ", detail) }
    }
    func check(_ name: String, _ code: String) async { expect(name, (await h.js(code) as? NSNumber)?.boolValue == true) }
    let html = "return document.body.innerHTML"
    let before = await h.js(html) as? String
    await h.snapshot("\(out)/split-before.png")
    h.press()
    try? await Task.sleep(for: .seconds(1))
    await h.settle()
    await h.snapshot("\(out)/split-after.png")
    // Каждый абзац описывает себя сам: data-phrase — что должна получить модель, несколько фраз разделены знаком |.
    let blocks = await h.js("return [...document.querySelectorAll('[data-phrase]')].map(e => [e.id, e.dataset.phrase, [...e.childNodes].filter(n => !n.classList?.contains('code')).map(n => n.innerText ?? n.nodeValue).join(' ')])") as? [[String]] ?? []
    expect("абзацы найдены", blocks.count > 10)
    for block in blocks {
        let phrases = block[1].split(separator: "|").map(String.init)
        expect("\(block[0]): фраза целая", phrases.allSatisfy(h.texts.contains), h.texts.filter { text in phrases.contains { $0.contains(text.prefix(6)) } })
        expect("\(block[0]): переведена", block[2].contains(#/[а-яё]{2}/#) && !block[2].contains(#/[a-z]{3}/#), block[2])
    }
    let known = Set(blocks.flatMap { $0[1].split(separator: "|").map(String.init) })
    expect("лишних запросов нет", h.texts.allSatisfy(known.contains), h.texts.filter { !known.contains($0) })
    await check("код не тронут", "return [...document.querySelectorAll('.code')].every(e => !/[а-яё]/i.test(e.textContent))")
    await check("строки не выходят за край", "return [...document.querySelectorAll('[data-phrase]')].every(e => e.scrollWidth <= e.clientWidth + 1)")
    await check("абзацы не налезают друг на друга", "const all = [...document.querySelectorAll('[data-phrase]')]; return all.every((e, i) => { const r = document.createRange(); r.selectNodeContents(e); return !all[i + 1] || r.getBoundingClientRect().bottom <= all[i + 1].getBoundingClientRect().top + 1 })")
    let count = h.requests
    try? await Task.sleep(for: .seconds(2))
    expect("в покое запросов нет", h.requests == count)
    h.press()
    try? await Task.sleep(for: .seconds(1))
    let after = await h.js(html) as? String
    expect("оригинал восстановлен дословно", before == after, after)
    h.printErrors()
    print(failed == 0 ? "Все проверки прошли" : "Не прошло: \(failed)")
    return failed == 0 ? 0 : 1
}

/// Проверяем реальное отображение файла, а не флаг движка или память уже завершённого процесса.
func checkMemory() async throws {
    guard let model = Model.current else { throw Engine.Failure.missing }
    @Sendable func check(_ stage: String, loaded: Bool = false) throws {
        let command = Process(), pipe = Pipe()
        command.executableURL = URL(fileURLWithPath: "/usr/bin/vmmap")
        command.arguments = [String(getpid())]
        command.standardOutput = pipe
        try command.run()
        let map = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        command.waitUntilExit()
        guard command.terminationStatus == 0,
              let size = map.split(separator: "\n").first(where: { $0.hasPrefix("Physical footprint:") }),
              map.contains(model.file) == loaded else { print("FAIL", stage); exit(1) }
        print("ok  ", stage, size)
    }

    let text = "The rain has finally stopped."
    _ = await Translator.handle(["action": "detect", "text": text])
    try check("определение языка")
    let generate = Translator.generate
    Translator.generate = { head, text, urgent in
        let result = try await generate(head, text, urgent)
        try check("внутри запроса", loaded: true)
        return result
    }
    for action in ["translate", "explain"] {
        let reply = await Translator.handle(["action": action, "text": text])
        guard reply["text"] != nil else { print("FAIL", reply); exit(1) }
        try check("после \(action)")
    }
    Translator.generate = generate
    async let first = Translator.handle(["action": "translate", "text": text])
    async let second = Translator.handle(["action": "translate", "text": "Good morning!"])
    let replies = await [first, second]
    guard replies.allSatisfy({ $0["text"] != nil }) else { print("FAIL", replies); exit(1) }
    try check("после параллельных переводов")

    // Отмена между генерацией и ответом не должна пропустить очистку.
    Translator.generate = { head, text, urgent in
        let result = try await generate(head, text, urgent)
        withUnsafeCurrentTask { $0?.cancel() }
        try Task.checkCancellation()
        return result
    }
    let reply = await Task { await Translator.handle(["action": "translate", "text": text]) }.value
    guard reply["error"] != nil else { print("FAIL", reply); exit(1) }
    try check("после отмены")
}

if args.dropFirst().first == "memory" {
    Task {
        do { try await checkMemory(); exit(0) }
        catch { print("FAIL", error); exit(1) }
    }
    dispatchMain()
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

Task { @MainActor in
    let h = Harness()
    do { try await h.open(extensionAt: args[1], page: URL(string: args[2])!) } catch { print("Не загрузилось:", (error as NSError).domain, (error as NSError).code, error.localizedDescription, (error as NSError).userInfo); exit(1) }
    let out = args[3]
    await h.snapshot("\(out)/before.png")
    if args.contains("auto") { exit(await checkAuto(h, page: URL(string: args[2])!, out: out)) }
    if args.contains("split") { exit(await checkSplit(h, out: out)) }
    let html = "return document.body.innerHTML"
    let before = await h.js(html) as? String
    let start = Date()
    h.press()
    if !args.contains("check") {
        try? await Task.sleep(for: .seconds(1))
        await h.settle(limit: 500)
        print("абзацев с метками \(h.tagged), повторов \(h.retries)")
        print(String(format: "запросов %d, до остановки %.1f с (из них 2 с ожидания), среднее время запроса %.2f с", h.requests, Date().timeIntervalSince(start), h.nativeTime / Double(max(1, h.requests))))
        print("абзацев <p>, <li> на виду и без перевода:", await h.js("const all = [...document.querySelectorAll('p, li')].filter(e => e.checkVisibility() && /[a-z]{3}.*[a-z]{3}/i.test(e.textContent)); const left = all.filter(e => !/[а-яё]{2}/i.test(e.textContent)); return all.length + ', ' + left.length + ' ' + left.slice(0, 6).map(e => e.textContent.trim().slice(0, 60)).join(' | ')") ?? "nil")
        await h.snapshot("\(out)/after.png")
        h.printErrors()
        _ = await h.js("scrollTo(0, 2500)")
        try? await Task.sleep(for: .seconds(1))
        await h.settle()
        await h.snapshot("\(out)/scrolled.png")
        if args.count > 5 { await h.explain(args[4], in: args[5], snapshot: "\(out)/explain") }
        exit(0)
    }

    var failed = 0
    func check(_ name: String, _ code: String) async {
        let value = await h.js(code)
        let ok = (value as? NSNumber)?.boolValue == true
        if !ok { failed += 1 }
        print(ok ? "ok  " : "FAIL", name)
        if !ok, let id = code.firstMatch(of: try! Regex("T\\('(\\w+)'\\)"))?.output[1].substring { print("     ", await h.js("return document.getElementById('\(id)')?.outerHTML") ?? "nil") }
    }
    let t = "const T = id => document.getElementById(id).textContent; const ru = s => /[а-яё]{2}/i.test(s) && !/[a-z]{3}/i.test(s);"
    _ = await h.js("window.link = document.getElementById('link'); window.clicks = 0; link.addEventListener('click', e => { e.preventDefault(); clicks++ })")
    try? await Task.sleep(for: .seconds(1))
    await h.settle()
    await h.snapshot("\(out)/after.png")
    h.printErrors()

    await check("заголовок переведён", t + "return ru(T('h1'))")
    await check("шрифт прежний", "return getComputedStyle(document.getElementById('h1')).fontFamily.includes('Avenir Next')")
    await check("ссылка внутри фразы жива", t + "link.click(); return ru(T('links')) && link.isConnected && clicks === 1 && ru(link.textContent)")
    await check("код не тронут", t + "return T('code').includes('npm install') && T('code').includes('localhost:3000') && /[а-я]{3}/.test(T('code'))")
    await check("сноски на месте", t + "return ru(T('refs')) && document.querySelectorAll('#refs sup a').length === 2 && T('refs').includes('[1]')")
    await check("перенос строки сохранён", t + "return ru(T('br')) && document.querySelectorAll('#br br').length === 1")
    await check("меню переведено", t + "return ru(T('nav')) && document.querySelectorAll('#nav a').length === 3")
    await check("длинный абзац переведён целиком", t + "return ru(T('long')) && document.querySelectorAll('#long a').length === 1 && document.querySelectorAll('#long em').length === 1 && T('long').split('.').length === 4")
    if ProcessInfo.processInfo.environment["FAKE"] == "stuck" {
        await check("неудачный фрагмент остался как был", t + "return T('btn') === 'Save changes'")
    } else {
        await check("кнопка переведена коротко", t + "return ru(T('btn')) && T('btn').length < 20")
    }
    // Копия без подгонки показывает размер, который был бы у запасного шрифта.
    let sizes = """
    const el = document.getElementById('latin'), plain = el.cloneNode(true);
    for (const node of [plain, ...plain.querySelectorAll('*')]) { node.removeAttribute('style'); node.removeAttribute('id'); }
    plain.style.cssText = 'font-family:LatinOnly,"Times New Roman"'; plain.querySelector('code').style.fontFamily = 'Courier New';
    el.after(plain);
    const w = (root, s) => root.querySelector(s)?.getBoundingClientRect().width;
    const text = (root) => { const range = document.createRange(); range.selectNodeContents(root.firstChild); return range.getBoundingClientRect().width; };
    const ratio = { text: text(el) / text(plain), b: w(el, 'b') / w(plain, 'b'), code: w(el, 'code') / w(plain, 'code') };
    plain.remove();
    """
    print("     подгонка:", await h.js(sizes + "return JSON.stringify(ratio)") ?? "nil")
    await check("размер запасного шрифта подогнан", sizes + "return ratio.text > 1.15 && !(ratio.b < 1.15) && Math.abs(ratio.code - 1) < 0.01")
    await check("русский абзац не тронут", t + "return T('ru') === 'Этот абзац уже написан на русском языке, его трогать не нужно.'")
    await check("notranslate не тронут", t + "return T('nt') === 'Do not translate this sentence.'")
    await check("pre не тронут", t + "return T('pre') === 'const answer = 42; // the answer'")
    await check("скрытое меню ждёт", t + "return T('menu') === 'Hidden menu item'")
    await check("дальний абзац переведён без прокрутки", t + "return ru(T('far'))")

    _ = await h.js("document.getElementById('menu').className = ''; document.getElementById('live').innerHTML = '<p>A new comment has <a href=\"#z\">just arrived</a></p>'; document.querySelector('#h1').firstChild.nodeValue = 'The heading was updated by the page'")
    try? await Task.sleep(for: .seconds(1))
    await h.settle()
    await check("открытое меню переведено", t + "return ru(T('menu'))")
    await check("добавленный текст переведён", t + "return ru(T('live')) && !!document.querySelector('#live a')")
    await check("обновлённый заголовок переведён", t + "return ru(T('h1'))")

    let count = h.requests
    try? await Task.sleep(for: .seconds(2))
    if h.requests != count { failed += 1; print("FAIL в покое идут запросы") } else { print("ok   в покое запросов нет") }

    _ = await h.js("document.getElementById('menu').className = 'menu'; document.getElementById('live').innerHTML = ''")
    try? await Task.sleep(for: .seconds(1))
    h.press()
    try? await Task.sleep(for: .seconds(1))
    let restored = await h.js(html) as? String
    let expected = before?.replacingOccurrences(of: "Keep your data where it belongs", with: "The heading was updated by the page")
    if restored == expected { print("ok   оригинал восстановлен дословно") } else { failed += 1; print("FAIL оригинал восстановлен дословно\n", restored ?? "nil") }

    let cross = await h.explain("installing the package", in: "#links", snapshot: "\(out)/explain")
    let opened = "return !!document.getElementById('lambe-explain')"
    let closed = "return !document.getElementById('lambe-explain')"
    await check("подсказка открылась", opened)
    if let cross { h.click(x: cross.x, y: cross.y) }
    try? await Task.sleep(for: .milliseconds(300))
    await check("подсказка закрылась крестиком", closed)
    await h.explain("installing the package", in: "#links", snapshot: "\(out)/explain")
    await check("подсказка открылась снова", opened)
    h.click(x: 20, y: 20)
    try? await Task.sleep(for: .milliseconds(300))
    await check("подсказка закрылась щелчком мимо", closed)

    let cachedStart = h.requests
    _ = await h.js("scrollTo(0, 0)")
    h.press()
    try? await Task.sleep(for: .seconds(2))
    await check("повторный перевод", t + "return ru(T('links'))")
    print("     запросов к модели при повторе:", h.requests - cachedStart)
    print(failed == 0 ? "Все проверки прошли" : "Не прошло: \(failed)")
    exit(failed == 0 ? 0 : 1)
}
app.run()
