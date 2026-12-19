#!/usr/bin/env python3
"""Обложка сообщества 1920×768: ночное небо, горы и руины рисуются кодом,
портреты классов - из assets/media (уменьшаются, без размытия).
Шрифты (OFL, Google Fonts): CormorantSC-Bold, Philosopher-Regular/Bold - папка в аргументе.

    python3 scripts/cover.py <папка_со_шрифтами>   → assets/cover.jpg
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
W, H = 1920, 768
S = 2  # рисуем в 2× и уменьшаем - сглаженные края
CLASSES = ["warrior", "mage", "ranger", "paladin", "rogue", "necro", "druid", "berserk"]
GOLD = (233, 196, 120)

rnd = random.Random(7)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size * S)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def sky(w, h):
    img = Image.new("RGB", (w, h))
    px = img.load()
    top, mid, low = (8, 10, 28), (30, 22, 66), (92, 40, 86)
    for y in range(h):
        t = y / h
        c = lerp(top, mid, t / 0.6) if t < 0.6 else lerp(mid, low, (t - 0.6) / 0.4)
        for x in range(w):
            px[x, y] = c
    return img


def ridge(draw, w, h, base, amp, step, color, seed):
    r = random.Random(seed)
    pts, y = [(0, h)], base
    for x in range(0, w + step, step):
        y = max(base - amp, min(base + amp, y + r.uniform(-amp * 0.45, amp * 0.45)))
        pts.append((x, y))
    pts.append((w, h))
    draw.polygon(pts, fill=color)


def ruins(draw, cx, base, s, color):
    # силуэт разрушенного замка: башни разной высоты, зубцы, пролом
    towers = [(-330, 170, 60), (-250, 260, 80), (-150, 210, 70), (-60, 330, 95), (60, 300, 90),
              (150, 190, 65), (240, 250, 75), (320, 150, 55)]
    for dx, hgt, wd in towers:
        x0, x1 = cx + (dx - wd / 2) * s, cx + (dx + wd / 2) * s
        top = base - hgt * s
        draw.rectangle([x0, top, x1, base], fill=color)
        n = 4
        for i in range(n):
            if i % 2 == 0:
                bx = x0 + (x1 - x0) * i / n
                draw.rectangle([bx, top - 14 * s, bx + (x1 - x0) / n, top], fill=color)
        if hgt > 240:  # шпиль
            draw.polygon([(x0 - 6 * s, top - 14 * s), (x1 + 6 * s, top - 14 * s), ((x0 + x1) / 2, top - 110 * s)], fill=color)
    draw.rectangle([cx - 360 * s, base - 110 * s, cx + 350 * s, base], fill=color)  # стена


def main():
    w, h = W * S, H * S
    img = sky(w // 4, h // 4).resize((w, h), Image.BICUBIC)
    d = ImageDraw.Draw(img)

    # звёзды
    for _ in range(420):
        x, y = rnd.uniform(0, w), rnd.uniform(0, h * 0.62)
        r = rnd.choice([1, 1, 1, 2, 2, 3]) * S * 0.6
        a = rnd.randint(120, 255)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(a, a, min(255, a + 20)))

    # луна с ореолом
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    mx, my, mr = int(w * 0.905), int(h * 0.16), 58 * S
    for i in range(10, 0, -1):
        rr = mr + i * 9 * S
        gd.ellipse([mx - rr, my - rr, mx + rr, my + rr], fill=(200, 170, 255, 7))
    gd.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=(250, 240, 220, 255))
    gd.ellipse([mx - mr + 26 * S, my - mr - 8 * S, mx + mr + 26 * S, my + mr - 8 * S], fill=(0, 0, 0, 0))
    img.paste(glow, (0, 0), glow)
    d = ImageDraw.Draw(img)

    # слои гор и руины
    ridge(d, w, h, h * 0.70, 70 * S, 60 * S, (40, 26, 70), 1)
    ruins(d, w * 0.5, h * 0.84, S * 1.3, (52, 34, 84))
    ridge(d, w, h, h * 0.86, 40 * S, 40 * S, (16, 11, 30), 2)

    # туман внизу и затемнение под текстом
    fog = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fog)
    for i in range(60):
        y = h * 0.55 + i * 10 * S
        fd.rectangle([0, y, w, y + 10 * S], fill=(10, 8, 22, min(150, i * 3)))
    fog = fog.filter(ImageFilter.GaussianBlur(20 * S))
    img.paste(fog, (0, 0), fog)
    d = ImageDraw.Draw(img)

    # заголовок с золотым свечением
    title = "ХРОНИКИ ЭЛЬТАРА"
    tf = font("CormorantSC-Bold.ttf", 118)
    tw = d.textlength(title, font=tf)
    tx, ty = (w - tw) / 2, 92 * S
    shine = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shine).text((tx, ty), title, font=tf, fill=(255, 170, 60, 200))
    shine = shine.filter(ImageFilter.GaussianBlur(16 * S))
    img.paste(shine, (0, 0), shine)
    d = ImageDraw.Draw(img)
    d.text((tx + 3 * S, ty + 4 * S), title, font=tf, fill=(20, 10, 10))
    d.text((tx, ty), title, font=tf, fill=GOLD)

    sub = "фэнтези-RPG прямо в сообщениях ВКонтакте"
    sf = font("Philosopher-Regular.ttf", 38)
    d.text(((w - d.textlength(sub, font=sf)) / 2, 236 * S), sub, font=sf, fill=(230, 222, 245))
    # орнамент: линии с ромбом
    cy = 300 * S
    for sgn in (-1, 1):
        d.line([(w / 2 + sgn * 40 * S, cy), (w / 2 + sgn * 300 * S, cy)], fill=GOLD, width=2 * S)
    d.polygon([(w / 2, cy - 12 * S), (w / 2 + 12 * S, cy), (w / 2, cy + 12 * S), (w / 2 - 12 * S, cy)], fill=GOLD)

    # медальоны классов (в пределах безопасной зоны мобильной обложки ~1196 px)
    size, gap = 120 * S, 16 * S
    total = len(CLASSES) * size + (len(CLASSES) - 1) * gap
    x0, y0 = (w - total) / 2, 345 * S
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    for i, c in enumerate(CLASSES):
        src = Image.open(ROOT / "assets" / "media" / f"cls_{c}.jpg").convert("RGB")
        sw, sh = src.size
        side = sh
        crop = src.crop(((sw - side) // 2, 0, (sw - side) // 2 + side, side)).resize((size, size), Image.LANCZOS)
        x = int(x0 + i * (size + gap))
        ring = 5 * S
        d.ellipse([x - ring, y0 - ring, x + size + ring, y0 + size + ring], fill=(120, 84, 40))
        d.ellipse([x - ring + 2 * S, y0 - ring + 2 * S, x + size + ring - 2 * S, y0 + size + ring - 2 * S], fill=GOLD)
        img.paste(crop, (x, int(y0)), mask)
    d = ImageDraw.Draw(img)

    feats = "8 классов  ·  5 земель и боссы  ·  гильдии  ·  дуэли  ·  управление беседами"
    ff = font("Philosopher-Bold.ttf", 30)
    d.text(((w - d.textlength(feats, font=ff)) / 2, 500 * S), feats, font=ff, fill=(245, 236, 210))

    # кнопка-подсказка
    cta = "Напишите «Начать»"
    cf = font("Philosopher-Bold.ttf", 34)
    cw = d.textlength(cta, font=cf)
    bx0, by0 = (w - cw) / 2 - 36 * S, 560 * S
    bx1, by1 = (w + cw) / 2 + 36 * S, 622 * S
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=31 * S, fill=(150, 40, 40), outline=GOLD, width=3 * S)
    d.text(((w - cw) / 2, by0 + 12 * S), cta, font=cf, fill=(255, 245, 225))

    out = img.resize((W, H), Image.LANCZOS)
    out.save(ROOT / "assets" / "cover.jpg", quality=90)  # без progressive: ВК отклоняет такие обложки (ошибка 129)
    print("assets/cover.jpg", out.size)



def mobile():
    """Вертикальная обложка 1080×1920 (9:16) для приложения ВК: ставится вручную."""
    MW, MH = 1080, 1920
    w, h = MW * S, MH * S
    img = sky(w // 4, h // 4).resize((w, h), Image.BICUBIC)
    d = ImageDraw.Draw(img)
    r2 = random.Random(11)
    for _ in range(520):
        x, y = r2.uniform(0, w), r2.uniform(0, h * 0.7)
        r = r2.choice([1, 1, 2, 2, 3]) * S * 0.6
        a = r2.randint(120, 255)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(a, a, min(255, a + 20)))
    # луна
    mx, my, mr = int(w * 0.78), int(h * 0.12), 60 * S
    d.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=(250, 240, 220))
    d.ellipse([mx - mr + 26 * S, my - mr - 8 * S, mx + mr + 26 * S, my + mr - 8 * S], fill=lerp((8, 10, 28), (30, 22, 66), 0.2))
    ridge(d, w, h, h * 0.80, 80 * S, 60 * S, (40, 26, 70), 3)
    ruins(d, w * 0.5, h * 0.88, S * 1.25, (52, 34, 84))
    ridge(d, w, h, h * 0.93, 40 * S, 40 * S, (16, 11, 30), 4)

    def center(text, f, y, fill, shadow=True):
        tw = d.textlength(text, font=f)
        if shadow:
            d.text(((w - tw) / 2 + 3 * S, y + 4 * S), text, font=f, fill=(20, 10, 10))
        d.text(((w - tw) / 2, y), text, font=f, fill=fill)

    tf = font("CormorantSC-Bold.ttf", 150)
    shine = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shine)
    for i, word in enumerate(["ХРОНИКИ", "ЭЛЬТАРА"]):
        tw = sd.textlength(word, font=tf)
        sd.text(((w - tw) / 2, (330 + i * 160) * S), word, font=tf, fill=(255, 170, 60, 200))
    shine = shine.filter(ImageFilter.GaussianBlur(18 * S))
    img.paste(shine, (0, 0), shine)
    d = ImageDraw.Draw(img)
    for i, word in enumerate(["ХРОНИКИ", "ЭЛЬТАРА"]):
        center(word, tf, (330 + i * 160) * S, GOLD)
    sf = font("Philosopher-Regular.ttf", 44)
    center("фэнтези-RPG", sf, 680 * S, (230, 222, 245), False)
    center("прямо в сообщениях ВКонтакте", sf, 736 * S, (230, 222, 245), False)
    cy = 830 * S
    for sgn in (-1, 1):
        d.line([(w / 2 + sgn * 40 * S, cy), (w / 2 + sgn * 280 * S, cy)], fill=GOLD, width=2 * S)
    d.polygon([(w / 2, cy - 12 * S), (w / 2 + 12 * S, cy), (w / 2, cy + 12 * S), (w / 2 - 12 * S, cy)], fill=GOLD)

    size, gap = 170 * S, 30 * S
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    for i, c in enumerate(CLASSES):
        row, col = divmod(i, 4)
        total = 4 * size + 3 * gap
        x = int((w - total) / 2 + col * (size + gap))
        y = int((890 + row * 200) * S)
        src = Image.open(ROOT / "assets" / "media" / f"cls_{c}.jpg").convert("RGB")
        sw, sh = src.size
        crop = src.crop(((sw - sh) // 2, 0, (sw - sh) // 2 + sh, sh)).resize((size, size), Image.LANCZOS)
        ring = 6 * S
        d.ellipse([x - ring, y - ring, x + size + ring, y + size + ring], fill=GOLD)
        img.paste(crop, (x, y), mask)
    d = ImageDraw.Draw(img)
    ff = font("Philosopher-Bold.ttf", 40)
    for i, line in enumerate(["8 классов · 5 земель и боссы", "гильдии · дуэли · кости", "бот для бесед"]):
        center(line, ff, (1320 + i * 58) * S, (245, 236, 210), False)
    cf = font("Philosopher-Bold.ttf", 46)
    cta = "Напишите «Начать»"
    cw = d.textlength(cta, font=cf)
    bx0, by0, bx1, by1 = (w - cw) / 2 - 44 * S, 1530 * S, (w + cw) / 2 + 44 * S, 1612 * S
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=41 * S, fill=(150, 40, 40), outline=GOLD, width=3 * S)
    d.text(((w - cw) / 2, by0 + 16 * S), cta, font=cf, fill=(255, 245, 225))
    out = img.resize((MW, MH), Image.LANCZOS)
    out.save(ROOT / "assets" / "cover-mobile.jpg", quality=90)
    print("assets/cover-mobile.jpg", out.size)


if __name__ == "__main__":
    main()
    mobile()
