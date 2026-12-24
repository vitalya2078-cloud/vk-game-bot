"""Общее для страниц сайта: обложка страницы (меню, метки, подвал), стили, скрипты, картинки. Все пути считаются от этой папки."""
import html,os
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__))+'/'; MEDIA=H+'../../assets/media/'; RIS=H+'risunki/'
U='https://eltar.gitverse.site/'; BOT='https://vk.me/eltarhroniks?ref='; GR='https://vk.com/eltarhroniks'
E=html.escape
def stil(n): return open(H+f'stili/{n}.css',encoding='utf-8').read()
def skript(n): return open(H+f'skripty/{n}.js',encoding='utf-8').read()
def plural(n,a,b,c): return f'{n} '+(a if n%10==1 and n%100!=11 else b if n%10 in(2,3,4) and n%100 not in(12,13,14) else c)

# --- картинки. Рисованные готовые лежат в risunki/, остальные берём из assets/media
def ishodnik(n): return RIS+n+'.webp' if os.path.exists(RIS+n+'.webp') else MEDIA+n+'.jpg'
def kartinka(n,O):
    """кладёт картинку в <O>/img/<n>.webp и возвращает её размер"""
    f=O+f'img/{n}.webp'; os.makedirs(O+'img',exist_ok=True)
    if not os.path.exists(f):
        if ishodnik(n).endswith('.webp'): open(f,'wb').write(open(ishodnik(n),'rb').read())
        else: im=Image.open(ishodnik(n)).convert('RGB'); im.thumbnail((1000,620)); im.save(f,quality=80,method=6)
    return Image.open(f).size
def img(n,O,alt='',lazy=True,dop=''):
    w,h=kartinka(n,O); return f'<img src="img/{n}.webp" width="{w}" height="{h}" alt="{E(alt)}"{" loading=lazy" if lazy else ""}{dop}>'
def og(n,O,src=None):
    """картинка для предпросмотра ссылки, 1200x630 jpg: берём середину исходника"""
    f=f'img/og-{n}.jpg'; os.makedirs(O+'img',exist_ok=True)
    im=Image.open(src or ishodnik(n)).convert('RGB'); k=max(1200/im.width,630/im.height); im=im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS)
    x,y=(im.width-1200)//2,(im.height-630)//2; im.crop((x,y,x+1200,y+630)).save(O+f,quality=84,optimize=True,progressive=True); return f

IC=dict(kniga='<path d="M4 5c3-1.500 6-1 8 1 2-2 5-2.500 8-1v14c-3-1.500-6-1-8 1-2-2-5-2.500-8-1zM12 6v14"/>',
 rp='<path d="M12 20S3.500 15 3.500 8.800A4.600 4.600 0 0 1 12 6.500a4.600 4.600 0 0 1 8.500 2.300C20.500 15 12 20 12 20z"/>',
 statya='<path d="M5 21V4M5 4.500c5-2.500 8 2.500 14 0v9c-6 2.500-9-2.500-14 0"/>',
 novosti='<path d="M4 9.500v5h3.500L16 19V5L7.500 9.500zM19 9.500c1.300 1.500 1.300 3.500 0 5"/>',
 igrat='<path d="M8 5.500v13l11-6.500z"/>',lupa='<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500 21 21"/>',krest='<path d="M6 6l12 12M18 6 6 18"/>',
 vpered='<path d="m9 5 7 7-7 7"/>',nazad='<path d="m15 5-7 7 7 7"/>',
 s='<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 l='<path d="M7 10v11H3V10zM7 10l5-8c2 0 3 1.400 2.600 3.500L14 9h5.500c1.500 0 2.400 1.300 2 2.700l-2 7.300c-.3 1.200-1.200 2-2.500 2H7"/>')
def ic(k,cl=''): return f'<svg class="ik{" "+cl if cl else ""}" viewBox="0 0 24 24" aria-hidden="true">{IC[k]}</svg>'

MENU=[('kniga','Команды'),('rp','РП'),('igrat','Играть'),('statya','Начало'),('novosti','Новости')]
def menu(k,ref):
    a=lambda i,t:f'<a class="igrat" data-qa="cta-bot" href="{BOT}{ref}">{ic(i)}{t}</a>' if i=='igrat' else f'<a href="{i}.html"{" aria-current=page" if i==k else ""}>{ic(i)}{t}</a>'
    return f'<header class="verhn"><a class="znak" href="./">Хроники Эльтара</a><nav class="menu" data-qa="nav" aria-label="Страницы сайта">{"".join(a(*x) for x in MENU)}</nav></header>'
PODVAL=f'<footer class="podval"><div><p><b>Эля можно позвать в свою беседу.</b> На странице группы нажмите «Добавить в чат».</p><p><a class="dal" href="statya.html#r4">Как это сделать по шагам</a></p></div><a class="kn v" data-qa="cta-chat" href="{GR}">Позвать в беседу</a></footer>'
# сервер не разрешает браузеру хранить файлы, поэтому шрифты просим сразу, не дожидаясь разбора стилей
SHRIFTY=('rubik-cyrillic','rubik-latin','alegreya-sc-cyrillic-800-normal','alegreya-sc-latin-800-normal')
PRE=''.join(f'<link rel="preload" href="fonts/{f}.woff2" as="font" type="font/woff2" crossorigin>' for f in SHRIFTY)
def head(t,d,url,ogimg,css,pre='',tip='website',golova=''):
    return f'''<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>{E(t)}</title><meta name="description" content="{E(d)}">{golova}<link rel="canonical" href="{U}{url}"><meta property="og:type" content="{tip}"><meta property="og:site_name" content="Хроники Эльтара"><meta property="og:locale" content="ru_RU"><meta property="og:title" content="{E(t)}"><meta property="og:description" content="{E(d)}"><meta property="og:url" content="{U}{url}"><meta property="og:image" content="{U}{ogimg}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{E(t)}"><meta name="twitter:description" content="{E(d)}"><meta name="twitter:image" content="{U}{ogimg}"><meta name="theme-color" content="#211566"><link rel="icon" href="img/znachok.svg" type="image/svg+xml"><link rel="icon" href="img/znachok-48.png" sizes="48x48" type="image/png"><link rel="apple-touch-icon" href="img/znachok-180.png">{PRE}{pre}<style>
{css}</style><script>document.documentElement.className='js'</script></head>'''
def stranitsa(golova,cls,k,ref,telo,js='',data='',podval=PODVAL):
    return f'''{golova}<body class="{cls}" data-bot="{BOT}{ref}"{data}><a class="k-delu" href="#glavnoe">К содержанию</a>{menu(k,ref)}
{telo}
{podval}<script>{skript("obshchee")}{js}</script></body></html>'''
def cmd(c,t='',dop='',cl=''): return f'<button class="cmd{" "+cl if cl else ""}" type="button" data-qa="cmd" data-cmd="{E(c)}"><b>{E(c)}</b>{t}</button>'
