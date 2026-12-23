# Что вписать в Chrome Web Store

Пакет собирает `node store/pack.mjs`. Картинки: `images/`.

## Store listing

- **Language:** Russian
- **Category:** Tools
- **Screenshots:** `1-translated.png`, `2-explain.png`
- **Small promo tile:** `promo-440x280.png`

**Description:**

> Lambë переводит веб-страницы на русский прямо на вашем Mac. Текст страниц не уходит в интернет: переводит модель, которая работает на самом компьютере.
>
> • Перевод на месте: шрифт, ссылки и вёрстка остаются прежними.
> • Оригинал возвращается одной кнопкой.
> • Автоперевод включается отдельно для каждого сайта.
> • Выделите слово или фразу, нажмите на вопросительный знак — и получите короткое объяснение.
>
> Нужны Mac с Apple Silicon, macOS 15.4 или новее и бесплатное приложение Lambë: в нём работает модель. Скачать: https://github.com/kotuke/lambe/releases/latest
> После установки откройте приложение, скачайте модель (от 2,5 ГБ) и нажмите «Подключить» в строке Chrome.
>
> Модель может ошибаться: важное сверяйте с оригиналом.

**Support URL:** https://github.com/kotuke/lambe/issues

## Privacy

**Single purpose:**

> Translates web pages into Russian and explains selected text, using a language model that runs locally on the user's Mac.

**Permissions:**

| Разрешение | Обоснование |
| --- | --- |
| `scripting` | Inserts the translation script into the current tab when the user clicks the toolbar button or has turned on automatic translation for the site. |
| `storage` | Stores the list of sites the user chose to translate automatically, and keeps finished translations in memory for the current browser session. |
| `nativeMessaging` | Sends page text to the Lambë app on the same Mac, where the language model runs. The extension has no translation server. |
| Host permissions | The user can translate any site, turn on automatic translation for it, and select text on any page to get an explanation. Text is read only for these actions and is never sent over the network. |

- **Remote code:** No, I am not using remote code.
- **Data usage:** отметить **Website content**. Текст обрабатывается только на Mac, но правила магазина требуют указать и это.
- Подтвердить все три обещания о данных.
- **Privacy policy:** https://github.com/kotuke/lambe/blob/main/store/PRIVACY.md

## Test instructions

> Lambë needs its companion Mac app, because the language model runs on the user's computer.
> 1. On a Mac with Apple Silicon, download and open the app: https://github.com/kotuke/lambe/releases/latest
> 2. In the app, download the "Быстрая" model (2.5 GB), then click «Подключить» in the Chrome row.
> 3. Open any English page and click the Lambë toolbar button. The page is translated in place.
> 4. Select a word and click the question mark next to it to see an explanation.
> Without the app the extension shows a message asking the user to open it.
