#!/usr/bin/env python3
"""Собирает картинки README в docs/images, светлые и тёмные, и снимки для App Store в store/images. Нужен Pillow.

    python3 scripts/readme-images.py <папка со снимками>

Снимки в папке, у каждого версии -light.png и -dark.png:
  wide/center                Chrome 1280×800: SIZE=1280x800x2 node store/shots-site.mjs …
  mac/left, center, right    Chrome 420×651:  SIZE=420x651x2 node store/shots-site.mjs …
  win/window                 окно приложения: scripts/window-shot.swift
  ios/page, menu, window     iPhone Pro Max:  xcrun simctl io <симулятор> screenshot

В симуляторе вместо перевода подмена. Для снимков во временной копии SimulatorEngine.swift возвращайте
ответы настоящей модели 4B на тексты store/demo/index.html.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/images"
SHOTS = Path(sys.argv[1])
FONT = "/System/Library/Fonts/SFNS.ttf"
THEMES = {
    "light": dict(stops=[(246, 241, 228), (226, 239, 231), (214, 231, 236)], text=(23, 50, 58), quiet=(82, 104, 110),
                  bar=(246, 246, 247), field=(230, 230, 233), edge=(0, 0, 0, 36), shadow=70),
    "dark": dict(stops=[(14, 24, 28), (17, 42, 42), (30, 34, 28)], text=(236, 243, 241), quiet=(158, 178, 175),
                 bar=(44, 44, 47), field=(64, 64, 68), edge=(255, 255, 255, 44), shadow=150),
}


def font(size, weight="Regular"):
    face = ImageFont.truetype(FONT, size)
    face.set_variation_by_name(weight)
    return face


def shot(name, theme, width):
    im = Image.open(SHOTS / f"{name}-{theme}.png").convert("RGBA")
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def rounded(im, radius, edge=None):
    """Скругляет углы. Маска рисуется вчетверо крупнее: у ImageDraw нет сглаживания."""
    mask = Image.new("L", (im.width * 4, im.height * 4))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), radius * 4, fill=255)
    mask = mask.resize(im.size, Image.LANCZOS)
    out = im.copy()
    if edge:
        line = Image.new("RGBA", im.size)
        ImageDraw.Draw(line).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius, outline=edge, width=2)
        out.alpha_composite(line)
    out.putalpha(mask)
    return out


def gradient(w, h, stops):
    small = Image.new("RGB", (64, 64))
    for y in range(64):
        for x in range(64):
            t = (x + y) / 126
            a, b, u = (stops[0], stops[1], t * 2) if t < 0.5 else (stops[1], stops[2], t * 2 - 1)
            small.putpixel((x, y), tuple(round(a[i] + (b[i] - a[i]) * u) for i in range(3)))
    return small.resize((w, h), Image.BICUBIC).convert("RGBA")


def place(canvas, im, x, y, shadow):
    pad = 90
    mask = Image.new("L", (im.width + 2 * pad, im.height + 2 * pad))
    mask.paste(im.getchannel("A").point(lambda a: a * shadow // 255), (pad, pad + 18))
    layer = Image.new("RGBA", mask.size)
    layer.putalpha(mask.filter(ImageFilter.GaussianBlur(30)))
    full = Image.new("RGBA", canvas.size)
    full.paste(layer, (x - pad, y - pad))
    canvas.alpha_composite(full)
    canvas.alpha_composite(im, (x, y))


def browser(name, theme, width):
    """Страница в простом окне браузера: снимок делает Chrome без окна."""
    t, page, bar = THEMES[theme], shot(name, theme, width), 60
    im = Image.new("RGBA", (width, page.height + bar), t["bar"])
    d = ImageDraw.Draw(im)
    for i, color in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):
        d.ellipse((24 + i * 30, 21, 42 + i * 30, 39), fill=color)
    d.rounded_rectangle((width // 2 - 210, 12, width // 2 + 210, 48), 18, fill=t["field"])
    d.text((width // 2, 30), "earthrise.example", font=font(20), fill=t["quiet"], anchor="mm")
    im.paste(page, (0, bar))
    return rounded(im, 22, t["edge"])


def phone(name, theme, width):
    screen = shot(name, theme, width)
    k = width / 1320
    # simctl не рисует вырез камеры.
    ImageDraw.Draw(screen).rounded_rectangle([round(v * k) for v in (517, 42, 803, 152)], round(55 * k), fill=(0, 0, 0))
    rim = round(34 * k)
    body = Image.new("RGBA", (width + 2 * rim, screen.height + 2 * rim), (12, 12, 14))
    screen = rounded(screen, round(180 * k))
    body.alpha_composite(screen, (rim, rim))
    return rounded(body, round(214 * k), (120, 122, 126, 255))


def label(canvas, text, x, y, theme, size=28):
    ImageDraw.Draw(canvas).text((x, y), text, font=font(size, "Medium"), fill=THEMES[theme]["text"], anchor="ma")


def save(canvas, name, theme):
    path = OUT / f"{name}-{theme}.webp"
    canvas.convert("RGB").save(path, quality=90, method=6)
    print(path.relative_to(ROOT), f"{path.stat().st_size // 1024} КБ")


def hero(theme, h=1240, mac_width=1400, phone_width=430, w=2160):
    t = THEMES[theme]
    c = gradient(w, h, t["stops"])
    mac, iphone = browser("wide/center", theme, mac_width), phone("ios/page", theme, phone_width)
    gap, middle = 70, (h - 90) // 2
    x = (w - mac.width - gap - iphone.width) // 2
    place(c, mac, x, middle - mac.height // 2, t["shadow"])
    place(c, iphone, x + mac.width + gap, middle - iphone.height // 2, t["shadow"])
    brand(c, theme, h - 74)
    return c


def brand(c, theme, cy, size=84):
    icon = Image.open(ROOT / "extension/images/icon-256.png").convert("RGBA").resize((size, size), Image.LANCZOS)
    face, d = font(54, "Bold"), ImageDraw.Draw(c)
    x = round((c.width - size - 16 - d.textlength("Lambe", font=face)) / 2)
    c.alpha_composite(icon, (x, cy - size // 2))
    d.text((x + size + 16, cy), "Lambe", font=face, fill=THEMES[theme]["text"], anchor="lm")


def row(theme, name, items, w=2160, margin=110, gap=70, captions=True):
    """Снимки в ряд с подписями."""
    t = THEMES[theme]
    top = 90
    c = gradient(w, top + max(im.height for im, _ in items) + (130 if captions else top), t["stops"])
    x = (w - sum(im.width for im, _ in items) - gap * (len(items) - 1)) // 2
    for im, text in items:
        place(c, im, x, top, t["shadow"])
        if captions:
            label(c, text, x + im.width // 2, top + im.height + 44, theme, 34)
        x += im.width + gap
    save(c, name, theme)


def store(number, name, theme, title):
    """Снимок для App Store, iPhone 6,9 дюйма: 1320×2868, без прозрачности."""
    t = THEMES[theme]
    c = gradient(1320, 2868, t["stops"])
    ImageDraw.Draw(c).multiline_text((660, 270), title, font=font(92, "Bold"), fill=t["text"], anchor="mm", align="center", spacing=24)
    iphone = phone(f"ios/{name}", theme, 1040)
    place(c, iphone, (1320 - iphone.width) // 2, 500, t["shadow"])
    c.convert("RGB").save(ROOT / f"store/images/iphone-{number}.png", optimize=True)


for theme in THEMES:
    edge = THEMES[theme]["edge"]
    save(hero(theme), "hero", theme)
    row(theme, "mac", [(rounded(shot(f"mac/{name}", theme, 580), 22, edge), text) for name, text in
                       [("left", "Оригинал"), ("center", "Перевод"), ("right", "Объяснение")]], gap=90)
    row(theme, "iphone", [(phone(f"ios/{name}", theme, 500), text) for name, text in
                          [("page", "Страница в Safari"), ("menu", "Меню круглой кнопки"), ("window", "Выбор модели")]], gap=130)
    window = shot("win/window", theme, 920)
    row(theme, "window", [(window, "")], w=1500, captions=False)

# Картинка для ссылок на репозиторий: GitHub принимает PNG, 1280×640. Загружают её вручную: Settings → Social preview.
social = hero("dark", h=1080, mac_width=1210, phone_width=370).convert("RGB").resize((1280, 640), Image.LANCZOS)
social.save(OUT / "social.png", optimize=True)

store(1, "page", "light", "Перевод страниц\nпрямо в Safari")
store(2, "menu", "dark", "Оригинал и автоперевод\nв одном меню")
store(3, "window", "light", "Три модели на выбор,\nтекст остаётся на iPhone")
