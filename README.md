<div align="center">

<img src="extension/images/icon-256.png" width="128" height="128" alt="Иконка Lambe">

# Lambe

**Перевод веб-страниц на русский прямо на Mac и iPhone.**<br>
Работает как расширение для Safari и Chrome с локальной моделью: текст страницы не уходит в интернет.

[![Выпуск](https://img.shields.io/github/v/release/kotuke/lambe?label=%D0%B2%D1%8B%D0%BF%D1%83%D1%81%D0%BA&color=1f7a6b)](https://github.com/kotuke/lambe/releases/latest)
![macOS 15.4+ на Apple Silicon](https://img.shields.io/badge/macOS-15.4%2B-black?logo=apple)
[![iOS 26.4+](https://img.shields.io/badge/iOS-26.4%2B-black?logo=apple)](https://apps.apple.com/ru/app/id6851693175)
![Safari и Chrome](https://img.shields.io/badge/Safari%20%C2%B7%20Chrome-%D1%80%D0%B0%D1%81%D1%88%D0%B8%D1%80%D0%B5%D0%BD%D0%B8%D0%B5-1f6feb)
![Модель TranslateGemma](https://img.shields.io/badge/TranslateGemma-4B%20%C2%B7%2012B-4b6bfb)
![Подписано Developer ID и заверено Apple](https://img.shields.io/badge/Developer%20ID-%D0%B7%D0%B0%D0%B2%D0%B5%D1%80%D0%B5%D0%BD%D0%BE%20Apple-555?logo=apple)
[![Лицензия MIT](https://img.shields.io/badge/%D0%BB%D0%B8%D1%86%D0%B5%D0%BD%D0%B7%D0%B8%D1%8F-MIT-green)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" alt="Одна и та же статья, переведённая Lambe в браузере на Mac и в Safari на iPhone">
</picture>

[Скачать для Mac](https://github.com/kotuke/lambe/releases/latest) · [Скачать для iPhone](https://apps.apple.com/ru/app/id6851693175) · [Сайт](https://kotuke.ru/lambe/) · [Вопросы и ошибки](https://github.com/kotuke/lambe/issues)

</div>

## Возможности

- **Перевод на устройстве.** TranslateGemma работает через llama.cpp: без сервера, порта и терминала.
- **Вёрстка остаётся прежней.** Меняется только текст внутри существующих элементов, поэтому шрифты и ссылки на месте.
  Если в шрифте сайта нет кириллицы, Safari берёт запасной, а Lambe подгоняет его размер под основной.
- **Объяснения.** Выделите слово или фразу и нажмите значок с вопросом. Пока только на Mac.
- **Автоперевод.** Включается отдельно для каждого сайта.
- **Две модели на Mac.** 4B быстрее, 12B реже ошибается в смысле.
- **iPhone.** В Safari страницы переводит TranslateGemma 4B или одна из моделей Apple.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/mac-dark.webp">
  <img src="docs/images/mac-light.webp" alt="Страница на английском, её перевод и объяснение выделенных слов">
</picture>

## Установка на Mac

Нужны Mac с Apple Silicon и macOS 15.4 или новее.

1. Скачайте `.dmg` со [страницы выпусков](https://github.com/kotuke/lambe/releases/latest) и перетащите Lambe в «Программы» (Applications).
2. Откройте Lambe и скачайте модель. Для начала подойдёт быстрая.
3. Подключите Safari или Chrome, как описано ниже.

Новые версии приложение находит само: проверяет раз в сутки, даже если окно закрыто, показывает список изменений и обновляется.
Lambe живёт в строке меню. Внизу её окна можно выключить автоматическую проверку и запуск при входе или скрыть Lambe из Dock.
Версии до 0.4.3 включительно нужно один раз обновить вручную.

[Политика конфиденциальности](store/PRIVACY.md)

Lambe — «язык, речь» на квенья. У Толкина пишется Lambë и читается «ла́мбэ».

## Работа на Mac

Safari: один раз включите Lambe в «Настройки → Расширения» (Settings → Extensions). Для объяснений и автоперевода разрешите доступ ко всем сайтам.

Chrome: в окне приложения Lambe нажмите «Подключить», затем установите расширение
из [Chrome Web Store](https://chromewebstore.google.com/detail/llpehjgjnncoambjafileepbfaaikpog) и закрепите его: значок пазла справа от адреса.

Если раньше вы добавляли расширение из папки `~/Library/Application Support/Lambe/Chrome`, после установки из магазина удалите старое в `chrome://extensions`.

- Перевод: кнопка на панели или Option+Shift+T. Повторное нажатие возвращает оригинал.
  То же делает пункт «Показать оригинал» или «Показать перевод» в меню круглой кнопки.
  Сначала переводится то, что на экране, затем вся остальная страница.
  Кольцо вокруг буквы на панели браузера и на круглой кнопке показывает, какая часть уже переведена.
- Круглая кнопка: появляется в правом нижнем углу страницы и открывает меню с оригиналом и автопереводом. Закрыть меню — Esc или щелчок мимо.
  Кнопка остаётся до конца перевода и исчезает через несколько секунд после него, а под указателем не исчезает.
- Автоперевод: включите в меню круглой кнопки «Всегда переводить».
  Включается отдельно для каждого сайта. На таких страницах круглая кнопка появляется сама.
  Выключить: тот же переключатель, он виден и после возврата к оригиналу.
- Объяснение: выделите от 2 до 200 символов и нажмите значок с вопросом. Закрыть — кнопка ×, Esc или щелчок мимо.

Модель загружается только для перевода или объяснения. Параллельные запросы используют одну модель.
Перед последним ответом расширение освобождает память модели, даже если вкладка остаётся открытой.
Для определения языка и показа готового перевода из кеша модель не нужна.

## iPhone

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/iphone-dark.webp">
  <img src="docs/images/iphone-light.webp" alt="Lambe на iPhone: переведённая страница, меню круглой кнопки и выбор модели">
</picture>

Нужна iOS 26.4 или новее. Все модели переводят на самом iPhone. Объяснений на iOS пока нет.

1. [Скачайте Ламбе в App Store](https://apps.apple.com/ru/app/id6851693175) и выберите модель. Если приложение предложит скачать модель или языки, сделайте это.
2. В настройках Safari включите расширение «Ламбе» и разрешите ему доступ к сайтам.
3. Откройте страницу в Safari, нажмите кнопку меню рядом с адресом и выберите «Ламбе».

Круглая кнопка на странице та же, что на Mac, только крупнее.

### Выбор модели на iPhone

TranslateGemma 4B скачивают в приложении, 2,5 ГБ. Apple Intelligence и языки ей не нужны, переводит она точнее, но медленнее.
Предлагаем её на iPhone с 8 ГБ памяти и больше. Расширению Safari система даёт около 179 МБ, поэтому буферы
в `Engine.swift` на iOS меньше, чем на Mac, а длинный абзац делится на части, которые переводятся одновременно.
Qwen3.5-4B в эту память не помещается: при замере в приложении она заняла 237 МБ против 177 у TranslateGemma.

У Apple две модели. Для Foundation Models нужен включённый Apple Intelligence, языки скачивать не нужно.
Обычная модель самая быстрая, но ошибается чаще TranslateGemma, а языки для неё скачиваются в приложении. Модель выбирают
в разделе «Модель перевода», сначала там стоят Foundation Models. Без Apple Intelligence их карточка
неактивна, а если устройство его не поддерживает, её нет, и система берёт обычную.
Прямо она модель не называет: Lambe судит по доступности Apple Intelligence.

## Модель на Mac

Модель выбирают и скачивают в окне приложения Lambe. Новый выбор действует со следующего перевода.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/window-dark.webp">
  <img src="docs/images/window-light.webp" alt="Окно Lambe на Mac: выбор модели, браузеры и настройки приложения">
</picture>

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
- `extension/phrases.js` — границы фраз: обёртки и переносы, которые расставили скрипты анимации и вёрстки, и код вне `<code>`.
  Решает вид текста, а не разметка: слова и буквы в отдельных `<span>` собираются в одну фразу, метки получают только ссылки, выделения и код.
- `extension/markup.js` — метки вложенных элементов и восстановление потерянных моделью.
- `extension/background.js` — кнопка, кеш в памяти, связь с нативной частью.
- `extension/chrome.js`, `chrome-manifest.json` — отличия Chrome: связь с программой `lambe-host` и рисунок кнопки. Остальной код общий.
- `app/Lambe Host/main.swift` — программа `lambe-host` внутри приложения. Chrome запускает её сам и закрывает после простоя.
- `app/Lambe/ChromeSetup.swift` — подключение Chrome: файл `com.kotuke.lambe.json` в `NativeMessagingHosts` и ссылка на магазин. Папку, из которой расширение добавляли до 0.4.8, обновляет, пока её не удалят.
- `app/Lambe Extension/Translator.swift` — определение языка и запросы к модели, деление длинных абзацев. Общий для Mac и iOS.
- `app/Lambe Extension/Engine.swift` — загрузка модели и параллельная генерация. Общий для Mac и iOS, размеры буферов разные.
- `app/Lambe Extension/Lambe.entitlements` — чтение папки с моделью. Доступа в сеть нет ни у расширения Safari, ни у `lambe-host`.
- `app/Shared/Language.swift` — определение языка и замена меток, общее для Mac и iOS. Целевой язык задан здесь.
- `app/Lambe iOS` — приложение для iPhone: выбор и загрузка модели, скачивание языков, путь к настройкам Safari, проверка перевода. Шкалы скорости и точности в `ModelCard.swift` — оценки по замерам на iPhone 17 Pro Max.
- `app/Lambe iOS Extension` — расширение Safari для iOS: свой `manifest.json` и `AppleTranslator.swift` с переводчиком Apple и `SimulatorEngine.swift` с подменой llama.cpp для симулятора. Скрипты общие, из `extension`.
- `store/APPSTORE.md` — тексты, снимки и порядок для App Store.
- `app/Shared/Model.swift` — список моделей и выбранная модель, общий для приложения и расширения.
- `app/Shared/Downloader.swift` — скачивание и проверка модели, общее для Mac и iOS. На iOS загрузку ведёт система, поэтому она идёт и при закрытом приложении.
- `app/Lambe/ViewController.swift` — окно с выбором модели.
- `app/Lambe/AppIcon.icon` — иконка, открывается в Icon Composer.
- `app/Lambe/AppDelegate.swift` — запуск Sparkle. Адрес ленты и открытый ключ — в `Info.plist`.
- `app/Lambe/com.kotuke.lambe.updates.plist` — запуск при входе в систему: Lambe появляется в строке меню без окна, аргумент `--background`. Если меняете этот файл, увеличьте `revision` в `LoginLaunch.swift`.
- `scripts/appcast.mjs` — лента обновлений `appcast.xml` со списком изменений из `CHANGELOG.md`.
- `scripts/readme-images.py` — картинки этого файла, порядок съёмки описан в нём. Снимки страниц делает `store/shots-site.mjs` в настоящем Chrome, снимок окна — `scripts/window-shot.swift`.
- `vendor/Sparkle.framework`, `vendor/sparkle-tools` — Sparkle 2.11.1, MIT. Оставлены части для Apple Silicon, без `Downloader.xpc`.
- `vendor/llama.xcframework` — llama.cpp v1.2.0 (b13368), MIT, оставлены части для macOS и для iOS без симулятора.

## Сборка

### macOS

```bash
xcodebuild -project app/Lambe.xcodeproj -scheme Lambe -configuration Release -derivedDataPath build build
```

Эта команда и запуск из Xcode регистрируют в системе вторую копию расширения. Когда она исчезнет, Safari может стереть
разрешения и данные установленной Lambe. `scripts/release.sh` собирает без этого.

### iOS

Войдите в свой Apple Account в Xcode → Settings → Accounts: общую папку `group.com.kotuke.lambe` Xcode регистрирует в нём.
Затем откройте `app/Lambe.xcodeproj`, выберите схему Lambe iOS и свой iPhone, нажмите Run.

В симуляторе не работают ни переводчик Apple, ни llama.cpp: там латиница заменяется кириллицей, чтобы проверять всё остальное.

Сборка для iOS без подписи:

```bash
xcodebuild -project app/Lambe.xcodeproj -scheme "Lambe iOS" -destination 'generic/platform=iOS' -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO build
```

## Проверка

```bash
node --test test/markup.test.mjs test/phrases.test.mjs test/store.test.mjs test/appcast.test.mjs
```

Стенд загружает расширение в WebKit без Safari. Сборка:

```bash
F=vendor/llama.xcframework/macos-arm64_x86_64; mkdir -p build; xcrun swiftc -O -swift-version 5 -F $F -framework llama -Xlinker -rpath -Xlinker "$PWD/$F" app/Shared/Model.swift app/Shared/Language.swift "app/Lambe Extension/Translator.swift" "app/Lambe Extension/Engine.swift" test/harness.swift test/main.swift -o build/harness
```

С установленной моделью `build/harness memory` проверяет через `vmmap`, что файл модели открыт во время генерации
и выгружен к моменту ответа, в том числе после параллельных запросов и отмены. Веб-сервер для этой проверки не нужен.

Страницу нужно отдавать по HTTP: к `file://` расширения доступа не имеют.

```bash
python3 -m http.server 11999 --bind 127.0.0.1 -d test
```

```bash
FAKE=ok build/harness "$PWD/extension" http://127.0.0.1:11999/page.html /tmp check
```

`split` вместо `check` и `page-split.html` вместо `page.html` проверяет текст, который разбит на слова, буквы и строки.

То же с `auto` вместо `check` проверяет автоперевод, а с `DELAY=0.7` ещё и кольцо на кнопке.

`FAKE` подменяет модель: латиница заменяется кириллицей, настоящего перевода нет.
Значения: `ok`, `reorder` (метки переставлены), `broken` (метки потеряны), `stuck` (один фрагмент не переводится), `long` (длинный абзац переводится только по частям), `wordy` (вместо перевода справка). Без `FAKE` работает настоящая модель.

Проверка в настоящем Chrome, с временным профилем и без окна:

```bash
node test/chrome.mjs
```

Без аргументов вместо модели работает `test/fake-host.mjs`. С настоящей моделью: `node test/chrome.mjs /Applications/Lambe.app/Contents/MacOS/lambe-host`.
`IDLE=1` дополнительно проверяет, что программа закрывается после простоя.

## Выпуск

Поднимите версию в `extension/manifest.json`, `extension/chrome-manifest.json`, `app/Lambe iOS Extension/manifest.json` и `MARKETING_VERSION` проекта, опишите изменения в `CHANGELOG.md`. Когда правки окажутся в `main`:

```bash
scripts/publish.sh
```

Команда проверяет код, собирает и заверяет `.dmg` у Apple, создаёт выпуск на GitHub с лентой обновлений `appcast.xml` и отправляет расширение в Chrome Web Store.
Если само расширение не менялось, магазин пропускается. Прерванный выпуск можно запустить ещё раз.

- Доступ к Apple — профиль `notarytool` с именем `kotuke-notary`, другой передают в `NOTARY_PROFILE`.
- Обновления подписаны ключом Sparkle из Keychain (запись `Private key for signing Sparkle updates`). Без него установленные приложения новую версию не примут, поэтому храните копию ключа.
- Раздел версии в `CHANGELOG.md` увидят в окне обновления, пишите его для пользователей. Кто пропустил несколько версий, увидит изменения каждой.
- Доступ к магазину — вход в `gcloud` и сервисный аккаунт, добавленный в Developer Dashboard → Account. У вошедшего должна быть роль Service Account Token Creator. Ключ аккаунта не нужен.
- `store/account.json` в репозиторий не попадает: `{ "publisherId": "…", "itemId": "…", "serviceAccount": "…" }`.
- `node store/publish.mjs --status` показывает, что сейчас в магазине. `scripts/publish.sh --replace` заменяет версию, которая ждёт проверки.
- Первую версию загружают вручную: `node store/pack.mjs` собирает пакет, тексты лежат в `store/LISTING.md` и `store/PRIVACY.md`. Снимки делает `store/shots.mjs`. Пока она не опубликована, `scripts/publish.sh` магазин не трогает: API не показывает её проверку. После одобрения запустите команду ещё раз.
- ID расширения в магазине записан в `ChromeSetup.swift` (`storeID`): без него приложение не ответит расширению из магазина.

## Ограничения

- Safari и Chrome загружают модель отдельно: при переводе в обоих сразу в памяти две копии.
- Не переводятся подсказки в полях, всплывающие `title`, содержимое iframe и Shadow DOM.
- Модель временами ошибается в терминах и может потерять курсив или полужирный внутри фразы.
- Объяснения модель пишет по памяти и может выдумать: «Baseline» на MDN она объяснила неверно.
- 12B иногда даёт два варианта перевода короткого заголовка вместо одного.

## Лицензии

Код — MIT, см. `LICENSE`. Лицензии llama.cpp и остального — в `app/Lambe/Resources/Licenses.txt`.
Буква на иконке — из шрифта Alcarin Tengwar (OFL 1.1). Значок с вопросом — Lucide (ISC).
