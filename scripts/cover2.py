#!/usr/bin/env python3
"""Мультяшное оформление группы: обложки, плитки меню, аватарка.
    python3 scripts/cover2.py <аватарка.png> <широкая.png> <телефон.png> <лист меню.png> <папка шрифта сайта AlSC> <куда сложить>
"""
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
AV, WIDE, TALL, SHEET, FONT, OUT = sys.argv[1:7]
ROOT = __file__.rsplit('/scripts/', 1)[0]
CREAM, GOLD, BROWN, RED = (255, 244, 214), (255, 209, 92), (62, 28, 16), (190, 38, 38)
fnt = lambda s: ImageFont.truetype(FONT, s)
def text(img, xy, s, size, fill, stroke=0, glow=None, anchor='mm'):
    f = fnt(size)
    if glow:
        g = Image.new('RGBA', img.size, (0, 0, 0, 0)); ImageDraw.Draw(g).text(xy, s, font=f, fill=glow, anchor=anchor, stroke_width=stroke + 10, stroke_fill=glow)
        g = g.filter(ImageFilter.GaussianBlur(16)); img.paste(g, (0, 0), g)
    d = ImageDraw.Draw(img); d.text((xy[0], xy[1] + max(3, size // 18)), s, font=f, fill=BROWN, anchor=anchor, stroke_width=stroke, stroke_fill=BROWN)
    d.text(xy, s, font=f, fill=fill, anchor=anchor, stroke_width=stroke, stroke_fill=BROWN)
def title(img, cx, cy, s, size):
    # буквы с мягким золотым переходом
    text(img, (cx, cy), s, size, GOLD, size // 14, (25, 10, 60, 210))
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).text((cx, cy), s, font=fnt(size), fill=255, anchor='mm')
    g = Image.linear_gradient('L').resize((1, size)).resize((img.width, size)); lay = Image.new('RGB', img.size, (255, 236, 160))
    low = Image.composite(Image.new('RGB', (img.width, size), (255, 172, 40)), Image.new('RGB', (img.width, size), (255, 240, 170)), g)
    lay.paste(low, (0, int(cy - size / 2))); img.paste(lay, (0, 0), m)
def button(img, cx, cy, s, size):
    d = ImageDraw.Draw(img); w = d.textlength(s, font=fnt(size)) / 2 + size * .9; h = size * .95; r = int(size * .45)
    d.rounded_rectangle([cx - w, cy - h + 8, cx + w, cy + h + 8], r, fill=(70, 12, 16))
    d.rounded_rectangle([cx - w, cy - h, cx + w, cy + h], r, fill=RED, outline=GOLD, width=max(4, size // 10))
    d.text((cx, cy), s, font=fnt(size), fill=CREAM, anchor='mm')
av = Image.open(AV).convert('RGB'); av.resize((1000, 1000), Image.LANCZOS).save(OUT + '/avatarka.jpg', quality=94)
w = Image.open(WIDE).convert('RGB'); w = w.resize((1920, round(w.height * 1920 / w.width)), Image.LANCZOS)
top = 140; c = w.crop((0, top, 1920, top + 768)) if w.height >= top + 768 else ImageOps.fit(w, (1920, 768), Image.LANCZOS)
title(c, 680, 84, 'Хроники', 122); title(c, 680, 194, 'Эльтара', 122); text(c, (680, 282), 'игра в сообщениях ВКонтакте', 33, CREAM, 4)
c.save(ROOT + '/assets/cover.jpg', quality=92); c.save(OUT + '/oblozhka-osnova.jpg', quality=92)
t = Image.open(TALL).convert('RGB').resize((1080, 1920), Image.LANCZOS)
title(t, 540, 235, 'Хроники', 150) ; title(t, 540, 370, 'Эльтара', 150)
button(t, 540, 1640, 'Напишите «Начать»', 62)
t.save(ROOT + '/assets/cover-mobile.jpg', quality=92); t.save(OUT + '/oblozhka-telefon.jpg', quality=93)
sh = Image.open(SHEET).convert('RGB'); names = ['kak-igrat', 'saga', 'beseda', 'komandy', 'boss', 'bez-boev', 'rp', 'kubok', 'shchit']
import numpy as np
a = np.asarray(sh).astype(int)
def bands(ax):
    white = (a.min(axis=2) > 225).mean(axis=1 - ax) > .85; r, s = [], None
    for i, x in enumerate(list(white) + [True]):
        if not x and s is None: s = i
        if x and s is not None:
            if i - s > 100: r.append((s, i))
            s = None
    return r
xs, ys = bands(1), bands(0); print(xs, ys); assert len(xs) == len(ys) == 3
CAP = {'kak-igrat': 'Как играть', 'saga': 'Сага', 'beseda': 'Добавить в беседу', 'komandy': 'Команды', 'boss': 'Мировой босс', 'bez-boev': 'Игры без боёв', 'rp': 'РП-действия'}
BUB = [(118, 162, 'Эль, привет!', 35), (548, 92, 'рп обнять', 40), (650, 230, 'Кто в бой?', 34)]
for i, n in enumerate(names):
    (x0, x1), (y0, y1) = xs[i % 3], ys[i // 3]
    im = ImageOps.fit(sh.crop((x0 + 3, y0 + 3, x1 - 3, y1 - 3)), (752, 512), Image.LANCZOS)
    if n == 'beseda':
        for x, y, t, z in BUB: ImageDraw.Draw(im).text((x, y), t, font=ImageFont.truetype(ROOT + '/assets/fonts/Alegreya-Bold.ttf', z), fill=(70, 36, 20), anchor='mm')
    if n in CAP:
        # тень снизу и крупная подпись
        sd = Image.new('L', (1, 512)); sd.putdata([int(max(0, (y - 300) / 212) ** .8 * 225) for y in range(512)])
        im.paste(Image.new('RGB', im.size, (18, 10, 48)), (0, 0), sd.resize(im.size)); size = 86
        while fnt(size).getlength(CAP[n]) > 660: size -= 2
        title(im, 376, 440, CAP[n], size)
    im.save(f'{OUT}/menu-{n}.jpg', quality=93)

# таблички живой обложки: синее сукно, золотая кайма и звезда, как на плаще Летописца
def board(w, h, name, star=True):
    k, pad = 4, 34; W, H = (w + 2 * pad) * k, (h + 2 * pad) * k; b = lambda e: [(pad + e) * k, (pad + e) * k, (pad + w - e) * k, (pad + h - e) * k]
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0)); sd = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    q = b(0); ImageDraw.Draw(sd).rounded_rectangle([q[0], q[1] + 7 * k, q[2], q[3] + 7 * k], 26 * k, fill=(8, 4, 30, 170)); img.alpha_composite(sd.filter(ImageFilter.GaussianBlur(8 * k)))
    def fill(e, r, a, c):
        m = Image.new('L', (W, H), 0); ImageDraw.Draw(m).rounded_rectangle(b(e), r * k, fill=255)
        g = Image.linear_gradient('L').resize((W, H)); img.paste(Image.composite(Image.new('RGBA', (W, H), c), Image.new('RGBA', (W, H), a), g), (0, 0), m)
    fill(0, 26, (92, 48, 14, 255), (60, 28, 10, 255)); fill(3, 24, (255, 224, 128, 255), (214, 138, 34, 255)); fill(10, 18, (120, 66, 16, 255), (96, 48, 12, 255))
    fill(12, 17, (44, 74, 196, 250), (24, 28, 112, 250))
    d = ImageDraw.Draw(img); d.rounded_rectangle(b(18), 12 * k, outline=(118, 148, 255, 90), width=2 * k)
    import math
    def medal(cx, cy, r):
        d.ellipse([cx - r, cy - r + 3 * k, cx + r, cy + r + 3 * k], fill=(60, 28, 10, 255))
        for rr, c in ((r, (150, 84, 18, 255)), (r - 2 * k, (255, 214, 104, 255)), (r - 7 * k, (206, 132, 30, 255))): d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=c)
        p = [(cx + math.cos(math.pi / 5 * i - math.pi / 2) * (r - 8 * k if i % 2 == 0 else (r - 8 * k) * .45), cy + math.sin(math.pi / 5 * i - math.pi / 2) * (r - 8 * k if i % 2 == 0 else (r - 8 * k) * .45)) for i in range(10)]
        d.polygon(p, fill=(255, 240, 176, 255))
    if star: medal(W // 2, (pad + 5) * k, 25 * k)
    for x, y in () if not star else ((pad + 24, pad + h - 24), (pad + w - 24, pad + h - 24)):
        z = 5 * k; d.polygon([(x * k, y * k - z), (x * k + z, y * k), (x * k, y * k + z), (x * k - z, y * k)], fill=(255, 209, 92, 255))
    img.resize((w + 2 * pad, h + 2 * pad), Image.LANCZOS).save(f'{ROOT}/assets/cover-{name}.png', optimize=True)
board(345, 238, 'top'); board(345, 304, 'day4'); board(345, 344, 'day5'); board(800, 96, 'boss', False)
