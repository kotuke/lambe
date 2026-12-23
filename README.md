# Lambë

Расширение для Safari и Chrome на Mac переводит открытую страницу на русский и объясняет выделенный текст.
Модель TranslateGemma (4B или 12B на выбор) работает на этом Mac через llama.cpp: без сервера, порта и терминала.
Текст страницы не покидает Mac. Меняется только текст внутри существующих элементов,
поэтому шрифты, ссылки и вёрстка остаются прежними.
Если в шрифте сайта нет кириллицы, Safari берёт запасной, а Lambë подгоняет его размер под основной.

![Переведённая страница](store/images/1-translated.png)

## Установка

Нужны Mac с Apple Silicon и macOS 15.4 или новее.

1. Скачайте `.dmg` со [страницы выпусков](https://github.com/kotuke/lambe/releases/latest) и перетащите Lambë в Applications.
2. Откройте Lambë и скачайте модель. Для начала подойдёт быстрая.
3. Подключите Safari или Chrome, как описано ниже.

[Политика конфиденциальности](store/PRIVACY.md) · [Вопросы и ошибки](https://github.com/kotuke/lambe/issues)

Lambë — «язык, речь» на квенья. В путях и идентификаторах пишется `Lambe`.

## Работа

Safari: один раз включите Lambë в Settings → Extensions. Для объяснений разрешите доступ ко всем сайтам.

Chrome: в окне приложения Lambë нажмите «Подключить», затем добавьте расширение:

1. Откройте `chrome://extensions` и включите Developer mode.
2. Перетащите на страницу папку `~/Library/Application Support/Lambe/Chrome`.

После обновления Lambë откройте приложение, чтобы оно обновило эту папку, и нажмите ↻ у расширения в `chrome://extensions`.

- Перевод: кнопка на панели или Option+Shift+T. Повторное нажатие возвращает оригинал.
  То же делает кнопка «Показать оригинал» или «Показать перевод» в панели.
  Сначала переводится то, что на экране, затем вся остальная страница.
  Кольцо вокруг буквы на кнопке и в панели показывает, какая часть уже переведена.
- Автоперевод: после нажатия кнопки в углу страницы появляется панель с переключателем «Всегда переводить <сайт>».
  Включается отдельно для каждого сайта. На таких страницах панель сообщает, что перевод сработал сам.
  Выключить: тот же переключатель, он виден и после возврата к оригиналу.
- Объяснение: выделите от 2 до 200 символов и нажмите значок с вопросом. Закрыть — кнопка ×, Esc или щелчок мимо.

Модель загружается при первом запросе и выгружается через 30 секунд простоя.

## Модель

Модель выбирают и скачивают в окне приложения Lambë. Новый выбор действует со следующего перевода.

| | 4B, быстрая | 12B, точная |
| --- | --- | --- |
| Размер файла | 2,5 ГБ | 7,3 ГБ |
| Статья из 24 абзацев на M5 Max | 4,0 с | 11,5 с |

Файлы лежат в `~/Library/Application Support/Lambe/`, выбор — там же, в `selected-model`.
Адреса, размеры и SHA-256 — в `app/Shared/Model.swift`. Лицензия моделей — Gemma.
Файл из Ollama не подходит: llama.cpp его не открывает.

Модель считается на GPU через Metal. Neural Engine llama.cpp не использует.

## Устройство

- `extension/content.js` — разбор страницы на абзацы, очередь, подстановка, откат, слежение за изменениями.
- `extension/explain.js` — значок у выделения и окно с объяснением.
- `extension/auto.js` — запуск перевода на сайтах из списка автоперевода (`autoSites` в `storage.local`).
- `extension/images/progress/` — положения кольца, 0–20. Число положений задано в `content.js` (`STEPS`).
- `extension/markup.js` — метки вложенных элементов и восстановление потерянных моделью.
- `extension/background.js` — кнопка, кеш в памяти, связь с нативной частью.
- `extension/chrome.js`, `chrome-manifest.json` — отличия Chrome: связь с программой `lambe-host` и рисунок кнопки. Остальной код общий.
- `app/Lambe Host/main.swift` — программа `lambe-host` внутри приложения. Chrome запускает её сам и закрывает после простоя.
- `app/Lambe/ChromeSetup.swift` — подключение Chrome: папка с расширением и файл `com.kotuke.lambe.json` в `NativeMessagingHosts`.
- `app/Lambe Extension/Translator.swift` — определение языка и запросы к модели. Целевой язык задан здесь.
- `app/Lambe Extension/Engine.swift` — загрузка модели и параллельная генерация.
- `app/Lambe Extension/Lambe.entitlements` — чтение папки с моделью. Доступа в сеть нет ни у расширения Safari, ни у `lambe-host`.
- `app/Shared/Model.swift` — список моделей и выбранная модель, общий для приложения и расширения.
- `app/Lambe/ViewController.swift`, `Downloader.swift` — окно с выбором, скачивание и проверка модели.
- `app/Lambe/AppIcon.icon` — иконка, открывается в Icon Composer.
- `vendor/llama.xcframework` — llama.cpp v1.2.0 (b13368), MIT, оставлена только часть для macOS.

## Сборка

```bash
xcodebuild -project app/Lambe.xcodeproj -scheme Lambe -configuration Release -derivedDataPath build build
```

## Проверка

```bash
node --test test/markup.test.mjs
```

Стенд загружает расширение в WebKit без Safari. Сборка:

```bash
F=vendor/llama.xcframework/macos-arm64_x86_64; mkdir -p build; xcrun swiftc -O -swift-version 5 -F $F -framework llama -Xlinker -rpath -Xlinker "$PWD/$F" app/Shared/Model.swift "app/Lambe Extension/Translator.swift" "app/Lambe Extension/Engine.swift" test/harness.swift test/main.swift -o build/harness
```

Страницу нужно отдавать по HTTP: к `file://` расширения доступа не имеют.

```bash
python3 -m http.server 11999 --bind 127.0.0.1 -d test
```

```bash
FAKE=ok build/harness "$PWD/extension" http://127.0.0.1:11999/page.html /tmp check
```

То же с `auto` вместо `check` проверяет автоперевод, а с `DELAY=0.7` ещё и кольцо на кнопке.

`FAKE` подменяет модель: латиница заменяется кириллицей, настоящего перевода нет.
Значения: `ok`, `reorder` (метки переставлены), `broken` (метки потеряны), `stuck` (один фрагмент не переводится). Без `FAKE` работает настоящая модель.

Проверка в настоящем Chrome, с временным профилем и без окна:

```bash
node test/chrome.mjs
```

Без аргументов вместо модели работает `test/fake-host.mjs`. С настоящей моделью: `node test/chrome.mjs /Applications/Lambe.app/Contents/MacOS/lambe-host`.
`IDLE=1` дополнительно проверяет, что программа закрывается после простоя.

## Публикация

- `store/LISTING.md` — что вписать в Chrome Web Store, `store/PRIVACY.md` — политика конфиденциальности.
- `node store/pack.mjs` собирает пакет для магазина. Снимки делает `store/shots.mjs`, команда — в начале файла.
- Магазин даст расширению свой ID. Его нужно добавить в `ChromeSetup.swift`, иначе приложение не ответит расширению из магазина.
- Приложение для других Mac собирает `scripts/release.sh`: подпись Developer ID, заверение у Apple, `.dmg`. Профиль `notarytool` передают в `NOTARY_PROFILE`.
  Обычная сборка подписана только для разработки.

## Ограничения

- Safari и Chrome загружают модель отдельно: при переводе в обоих сразу в памяти две копии.
- Не переводятся подсказки в полях, всплывающие `title`, содержимое iframe и Shadow DOM.
- Модель временами ошибается в терминах и может потерять курсив или полужирный внутри фразы.
- Объяснения модель пишет по памяти и может выдумать: «Baseline» на MDN она объяснила неверно.
- 12B иногда даёт два варианта перевода короткого заголовка вместо одного.

## Лицензии

Код — MIT, см. `LICENSE`. Лицензии llama.cpp и остального — в `app/Lambe/Resources/Licenses.txt`.
Буква на иконке — из шрифта Alcarin Tengwar (OFL 1.1). Значок с вопросом — Lucide (ISC).
