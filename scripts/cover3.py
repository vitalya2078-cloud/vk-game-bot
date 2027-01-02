#!/usr/bin/env python3
"""Основа живой обложки (assets/cover.jpg) из чистого рисунка assets/cover-clean.jpg: заголовок ниже, чтобы влезал на ПК.
    python3 scripts/cover3.py
2.01.2027: в новом дизайне ВК на компьютере обложка 1920x768 показывается без верхних ~130 px (видно примерно y 130..766),
а на телефоне ещё срезаются бока. Поэтому заголовок стоит с y ~130, а таблички в livecover.ts отодвинуты от краёв.
Шрифт и вид букв те же, что в scripts/cover2.py.
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = __file__.rsplit('/scripts/', 1)[0]
FONT = ROOT + '/assets/fonts/AlegreyaSC-ExtraBold.ttf'
CREAM, GOLD, BROWN = (255, 244, 214), (255, 209, 92), (62, 28, 16)
fnt = lambda s: ImageFont.truetype(FONT, s)


def text(img, xy, s, size, fill, stroke=0, glow=None, anchor='mm'):
    f = fnt(size)
    if glow:
        g = Image.new('RGBA', img.size, (0, 0, 0, 0)); ImageDraw.Draw(g).text(xy, s, font=f, fill=glow, anchor=anchor, stroke_width=stroke + 10, stroke_fill=glow)
        g = g.filter(ImageFilter.GaussianBlur(16)); img.paste(g, (0, 0), g)
    d = ImageDraw.Draw(img); d.text((xy[0], xy[1] + max(3, size // 18)), s, font=f, fill=BROWN, anchor=anchor, stroke_width=stroke, stroke_fill=BROWN)
    d.text(xy, s, font=f, fill=fill, anchor=anchor, stroke_width=stroke, stroke_fill=BROWN)


def title(img, cx, cy, s, size):
    text(img, (cx, cy), s, size, GOLD, size // 14, (25, 10, 60, 210))
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).text((cx, cy), s, font=fnt(size), fill=255, anchor='mm')
    g = Image.linear_gradient('L').resize((1, size)).resize((img.width, size)); lay = Image.new('RGB', img.size, (255, 236, 160))
    low = Image.composite(Image.new('RGB', (img.width, size), (255, 172, 40)), Image.new('RGB', (img.width, size), (255, 240, 170)), g)
    lay.paste(low, (0, int(cy - size / 2))); img.paste(lay, (0, 0), m)


c = Image.open(ROOT + '/assets/cover-clean.jpg').convert('RGB').resize((1920, 768), Image.LANCZOS)
X = 700
title(c, X, 190, 'Хроники', 104); title(c, X, 284, 'Эльтара', 104)
text(c, (X, 354), 'игра в сообщениях ВКонтакте', 30, CREAM, 4)
c.save(ROOT + '/assets/cover.jpg', quality=92)
print('assets/cover.jpg')

# Основа живой обложки вшита в код (coverbase.ts): из песочницы Claude хранилище eltar-media не залить,
# а обложке нужна новая основа сразу после выкладки. Меняете cover.jpg - перезапустите этот скрипт.
import base64
b64 = base64.b64encode(open(ROOT + '/assets/cover.jpg', 'rb').read()).decode()
open(ROOT + '/supabase/functions/eltar/coverbase.ts', 'w').write(
    '// Основа живой обложки (assets/cover.jpg) в base64. Создаёт scripts/cover3.py, руками не править.\n'
    f'export const COVER_BASE = "{b64}";\n')
print('supabase/functions/eltar/coverbase.ts')
