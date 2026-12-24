# Что вписать в App Store Connect

Ламбе для iPhone. Версии для iPad нет: там приложение откроется в окне размером с iPhone. Bundle ID `com.kotuke.lambe`, SKU `lambe`, основной язык — русский.

| Поле | Значение |
| --- | --- |
| Название | Ламбе |
| Подзаголовок | Перевод страниц в Safari |
| Категории | Утилиты, Справочники |
| Цена | Бесплатно |
| Возраст | По анкете: ни одного из перечисленных материалов нет. Страницы открывает Safari, а не приложение |
| App Privacy | Data Not Collected |
| Сайт | https://kotuke.ru/lambe/ |
| Поддержка | https://github.com/kotuke/lambe/issues |
| Политика конфиденциальности | https://github.com/kotuke/lambe/blob/main/store/PRIVACY.md |

## Описание

```text
Ламбе переводит веб-страницы на русский прямо в Safari. Модель работает на самом iPhone, и текст страниц не уходит в интернет.

• Перевод на месте: шрифты, ссылки и вёрстка остаются прежними.
• Оригинал возвращается одним нажатием.
• Автоперевод включается отдельно для каждого сайта.
• Три модели на выбор: точная TranslateGemma 4B от Google, Foundation Models из Apple Intelligence и обычная модель Apple.

Как начать
1. Выберите модель. Для TranslateGemma 4B нужно скачать 2,5 ГБ, для обычной модели Apple — языки страниц.
2. Включите Ламбе в настройках расширений Safari и разрешите доступ к сайтам.
3. Откройте страницу, нажмите кнопку меню у адреса и выберите Ламбе.

TranslateGemma 4B доступна на iPhone с 8 ГБ памяти и больше. Для Foundation Models нужен включённый Apple Intelligence.

Модель может ошибаться: важное сверяйте с оригиналом. Код открыт: github.com/kotuke/lambe
```

## Ключевые слова

```text
переводчик,сайт,браузер,расширение,английский,офлайн,статья,автоперевод,веб,язык,русский
```

## Заметки для проверки

```text
Lambe is a Safari web extension that translates web pages into Russian on device. The interface is in Russian. There is no account and nothing to buy.

A physical device is needed: translation models do not run in the simulator.

1. Open the app. Under "Модель перевода" (Translation model) choose one of the models:
   - "Foundation Models" works right away if Apple Intelligence is turned on.
   - "Обычная модель Apple" (standard Apple model): open "Скачанные языки" (Downloaded languages) and download "Английский" (English).
   - "TranslateGemma 4B": tap "Скачать" (Download), 2.5 GB from a public Hugging Face repository. Shown on devices with at least 8 GB of memory.
2. To try a translation inside the app, tap "Проверить перевод" (Test translation), then "Перевести" (Translate).
3. Tap "Расширение Safari" (Safari extension), turn on Ламбе and allow it on all websites.
4. In Safari, open any English page, for example https://en.wikipedia.org/wiki/Earthrise. Tap the page menu button next to the address and choose Ламбе. The page is translated in place.
5. A round button appears in the lower right corner. Its menu brings back the original ("Показать оригинал") and turns on automatic translation for this site ("Всегда переводить").

Page text is processed only on the device. The app goes online only to download a model when the user asks for it. The downloaded file contains model weights, not executable code.
```

## Снимки

`images/iphone-*.png`, 6,9 дюйма. Порядок съёмки — в `scripts/readme-images.py`.
