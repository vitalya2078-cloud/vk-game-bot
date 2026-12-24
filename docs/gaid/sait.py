"""Главная, «Начало», новости, 404 и служебные файлы. Отдельно не запускается: python3 docs/gaid/build.py <папка>"""
import urllib.parse,re,os,sys,shutil
from obshchee import *
sys.path.insert(0,H+'statya'); from page import razdely
O=os.path.abspath(sys.argv[1])+'/'
os.makedirs(O+'statya',exist_ok=True); os.makedirs(O+'fonts',exist_ok=True); os.makedirs(O+'img',exist_ok=True)
for f in SHRIFTY: shutil.copy(H+f'shrifty/{f}.woff2',O+'fonts/')
for f in ('OFL.txt','OFL-Rubik.txt'): shutil.copy(H+'shrifty/'+f,O+'fonts/')
for f in ('znachok.svg','znachok-48.png','znachok-180.png'): shutil.copy(RIS+f,O+'img/')
for f in ('vidzhet.html','bridge.js'): shutil.copy(H+f,O+f)  # страница мини-приложения ВК, в меню сайта её нет
shutil.copy(H+'statya/kartinki/oblozhka.jpg',O+'statya/')
CSS=stil('osnova')+stil('stranitsy'); KOP=skript('kopiya')
def put(n,s): open(O+n,'w',encoding='utf-8').write(s)
def inl(s): return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
OBL=og('oblozhka',O,H+'../../assets/cover.jpg')

# --- новости
# заметка: «### заголовок», «@адрес», «!обложка», анонс, дальше текст. Подзаголовки ####, картинки !имя, врезки >
items=[];day=''
def bl(x,h): x['b']+=h
def fig(n,**k): return f'<figure class="kart">{img(n,O,**k)}</figure>'
for l in open(H+'novosti.md',encoding='utf-8').read().split('\n'):
    if l.startswith('## '): day=l[3:]
    elif l.startswith('### '): items.append(dict(day=day,t=l[4:],b='',img='',lead='',n=0))
    elif l.startswith('@'): items[-1]['id']=l[1:].strip()
    elif l.startswith('!'):
        if items[-1]['img']: bl(items[-1],fig(l[1:]))
        else: items[-1]['img']=l[1:]
    elif l.startswith('#### '): bl(items[-1],f'<h2>{E(l[5:])}</h2>')
    elif l.startswith('> '): bl(items[-1],f'<blockquote>{inl(l[2:])}</blockquote>')
    elif l.startswith('- '): bl(items[-1],f'<li>{inl(l[2:])}</li>')
    elif l.strip():
        if items[-1]['lead']: bl(items[-1],f'<p>{inl(l)}</p>')
        else: items[-1]['lead']=l.replace('**','')
    if items: items[-1]['n']+=len(l)
for x in items: x['b']=re.sub(r'((?:<li>.*?</li>)+)',r'<ul class="l">\1</ul>',x['b']); x['u']=f'novost-{x["id"]}.html'; x['min']=max(1,round(x['n']/1100))
def cnt(i,full=1): return f'<span class="cnt" data-n="{i}"><span title="Просмотры">{ic("s")}<span class="vn">Просмотры: </span><i data-k="s" data-qa="views"></i></span><span title="Нравится">{ic("l")}<span class="vn">Нравится: </span><i data-k="l" data-qa="likes"></i></span>'+(f'<span title="Не нравится">{ic("l","vniz-ik")}<span class="vn">Не нравится: </span><i data-k="d"></i></span>' if full else '')+'</span>'
SCHET=skript('schet').replace('@API@','https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/blog')
def den(x,full,cht=''): return f'<div class="den"><span>{x["day"]}</span><span>{x["min"]} мин{cht}</span>{cnt(x["id"],full)}</div>'
g=items[0]
def kart(x): return f'<article class="nov" data-qa="news-card" id="{x["id"]}"><h2><a href="{x["u"]}">{E(x["t"])}</a></h2>{den(x,0)}<p>{inl(x["lead"])}</p></article>'
glav=f'<article class="nov glavn" data-qa="news-card" id="{g["id"]}"><a class="foto" href="{g["u"]}" tabindex="-1" aria-hidden="true">{img(g["img"],O,lazy=False,dop=" fetchpriority=high")}</a><h2><a href="{g["u"]}">{E(g["t"])}</a></h2>{den(g,0)}<p>{inl(g["lead"])}</p></article>'
put('novosti.html',stranitsa(head('Новости Эльтара','Что нового в игре «Хроники Эльтара» и в беседах. Только важное.','novosti.html',og(g['img'],O),CSS),'p-novosti','novosti','novosti',
 f'<div class="golova" data-qa="hero"><h1>Новости</h1><p>Что изменилось в игре и в беседах. Только важное.</p></div><main class="lenta-nov" id="glavnoe" tabindex="-1">{glav}<div class="ostalnye">{"".join(map(kart,items[1:]))}</div></main>',SCHET))
for k,x in enumerate(items):
    new=items[k-1] if k else None; old=items[k+1] if k+1<len(items) else None
    near=''.join(f'<a href="{y["u"]}"><small>{w}</small>{E(y["t"])}</a>' for y,w in((new,'Новее'),(old,'Раньше')) if y)
    share='https://vk.com/share.php?url='+urllib.parse.quote(U+x['u'],safe='')
    put(x['u'],stranitsa(head(x['t'],x['lead'],x['u'],og(x['img'],O),CSS,tip='article'),'p-novost','novosti','novosti',f'''<div class="golova stat" data-qa="hero"><a class="nazad" href="novosti.html">{ic("nazad")}Все новости</a><h1>{E(x["t"])}</h1></div>
<main id="glavnoe" tabindex="-1"><article class="stat txt">{den(x,1," чтения")}{fig(x["img"],lazy=False)}<p class="vvod">{inl(x["lead"])}</p>{x["b"]}
<div class="vote" data-n="{x["id"]}"><p>Понравилось?</p><button type="button" data-qa="like" data-v="1" aria-pressed="false" aria-label="Нравится">{ic("l")}<i></i></button><button type="button" data-qa="dislike" data-v="-1" aria-pressed="false" aria-label="Не нравится">{ic("l","vniz-ik")}<i></i></button><p class="vote-msg" data-qa="vote-msg" role="status"></p></div><p><a class="dal" href="{share}" target="_blank" rel="noopener">Поделиться ВКонтакте</a></p><nav class="sosedi" aria-label="Другие новости">{near}</nav></article></main>''',SCHET))

# --- главная
IGR='Восемь классов, походы и боссы, свой дом, питомцы, рыбалка и гильдии. А если драться не хочется, можно жить мирно: растить сад и читать истории, где решаете вы.'
SHAGI=f'<ol class="shagi"><li><span>Нажмите «Начать играть», откроется чат с ботом.</span></li><li><span>Отправьте ему слово {cmd("начать")}</span></li><li><span>Выберите героя и идите в первый поход.</span></li></ol>'
kn=lambda ref,t='Начать играть':f'<a class="kn" data-qa="cta-bot" href="{BOT}{ref}">{t}</a>'; kv=f'<a class="kn v" data-qa="cta-chat" href="{GR}">Позвать в беседу</a>'
zhurnal=''.join(f'<li><a href="{x["u"]}"><small>{x["day"]}</small>{E(x["t"])}</a></li>' for x in items[:3])
W1,H1=kartinka('koster',O); W2,H2=kartinka('koster-telefon',O)
PREG='<link rel="preload" href="img/koster-telefon.webp" as="image" type="image/webp" media="(max-width:899px)" fetchpriority="high"><link rel="preload" href="img/koster.webp" as="image" type="image/webp" media="(min-width:900px)" fetchpriority="high">'
STAR='<script>if(/^#(igra|beseda|admin)/.test(location.hash))location.replace("kniga.html"+location.hash)</script>' # старый адрес книги
put('index.html',stranitsa(head('Хроники Эльтара: ролевая игра и бот для бесед ВКонтакте','Создайте героя прямо в сообщениях ВК или позовите Летописца в свою беседу. Бесплатно, скачивать ничего не нужно.','',OBL,CSS,PREG,golova=STAR),'p-gl','index','sait',f'''<div class="panorama" data-qa="hero"><picture><source media="(min-width:900px)" srcset="img/koster.webp" width="{W1}" height="{H1}"><img src="img/koster-telefon.webp" width="{W2}" height="{H2}" fetchpriority="high" alt="Рыцарь, Летописец Эль и волшебница у костра, рядом белый лис, вдали замок под луной"></picture></div>
<main id="glavnoe" tabindex="-1"><div class="nachalo"><h1>Хроники Эльтара</h1><p>Ролевая игра в сообщениях ВК. Бесплатно, скачивать ничего не нужно.</p><div class="dve">{kn("sait")}{kv}</div></div>
<section><h2>Как начать играть</h2>{SHAGI}</section>
<div class="nizh"><section><h2>Что в игре</h2><p>{IGR}</p><a class="dal" href="statya.html#r2">Первые шаги подробно</a></section>
<section><h2>Эль в беседе</h2><ul class="punkt"><li>Игры на всю компанию</li><li>Репутация, браки и РП-действия</li><li>Порядок: мут, бан и защита от спама</li><li>Герой для этого не нужен</li></ul><a class="dal" href="statya.html#r4">Как добавить</a></section></div>
<section><h2>Новости</h2><ul class="zhurnal">{zhurnal}</ul><a class="dal" href="novosti.html">Все новости</a></section></main>''',KOP,podval=''))

# --- начало
_,R=razdely(); r={k+1:x for k,x in enumerate(R)}
def sh(k): return '<ol class="shagi">'+''.join(f'<li><span>{x}</span></li>' for x in r[k][1][0][2])+'</ol>'
def kuski(k,ot=0,do=99): return ''.join((f'<h3>{E(h)}</h3>' if h else '')+b for h,b,_ in r[k][1][ot:do])
def otv(i,t,b): return f'<details class="otv" id="{i}"><summary><h3>{E(t)}</h3>{ic("vpered")}</summary><div class="txt">{b}</div></details>'
s2=sh(2).replace('<b>начать</b>',cmd('начать')); sub={h:b for k in(2,4) for h,b,_ in r[k][1]}
YAK='''(function(){function o(){var h=location.hash.slice(1),e=h&&document.getElementById(h);if(!e)return;if(e.tagName==='DETAILS')e.open=true;e.scrollIntoView()}if(location.hash)addEventListener('load',o);addEventListener('hashchange',o)})();'''
put('statya.html',stranitsa(head('С чего начать: Хроники Эльтара','Как начать играть в «Хроники Эльтара» и как поставить бота в беседу ВКонтакте, по шагам.','statya.html',OBL,CSS),'p-nachalo','statya','statya',f'''<div class="golova s-elem" data-qa="hero"><div><h1>С чего начать</h1><p>Два пути: своя игра или Эль в вашей беседе.</p></div>{img("el",O,lazy=False)}</div>
<main class="nach" id="glavnoe" tabindex="-1"><nav class="vybor" aria-label="Выберите путь"><a href="#r2"><b>Хочу играть</b><span>Свой герой в личных сообщениях</span></a><a href="#r4"><b>Хочу в беседу</b><span>Игры, РП и порядок в чате</span></a></nav>
<div class="puti"><section id="r2"><h2>{E(r[2][0])}</h2>{s2}{kn("statya")}</section><section id="r4"><h2>{E(r[4][0])}</h2>{sh(4)}<a class="kn v" data-qa="cta-chat" href="{GR}">Открыть группу</a></section></div>
<section class="podrobno"><h2>Подробнее</h2>{otv("geroi","Кого выбрать",sub["Кого выбрать"])}{otv("boy","Как устроен бой",sub["Как устроен бой"])}{otv("obr","Как обращаться к Элю",sub["Как к нему обращаться"]+r[4][1][0][1])}{otv("r1",r[1][0],kuski(1))}{otv("r3",r[3][0],kuski(3))}{otv("r5",r[5][0],kuski(5))}{otv("r6",r[6][0],kuski(6))}{otv("r7",r[7][0],kuski(7))}
<a class="dalshe" href="kniga.html">Все команды в Книге Летописца{ic("vpered")}</a></section></main>''',KOP+YAK,podval=''))

# --- короткие адреса и «не найдено». Хостинг отдаёт 404.html и на /kniga, и на опечатку. Короткий адрес один раз
# отправляем на настоящий файл с .html; если нет и его, адрес уже кончается на .html, сюда он не подходит, и круга не выходит
KOR='''<script>(function(){var m=/^\\/(kniga|rp|statya|novosti|novost-[a-z0-9-]+)\\/?$/.exec(location.pathname);if(!m)return;document.documentElement.style.visibility='hidden';location.replace('/'+m[1]+'.html'+location.search+location.hash)})()</script>'''
kuda=''.join(f'<li><a href="{u}"><small>{d}</small>{t}</a></li>' for u,t,d in(('kniga.html','Команды','все слова бота с поиском'),('rp.html','РП-действия','обнять, угостить, укусить'),('statya.html','С чего начать','игра и беседа по шагам'),('novosti.html','Новости','что изменилось')))
t=stranitsa(head('Страница не найдена: Хроники Эльтара','Такой страницы нет. Ролевая игра в сообщениях ВКонтакте и бот для бесед.','',OBL,CSS,golova=KOR+'<meta name="robots" content="noindex">'),'p-net','','sait',f'<div class="golova s-elem" data-qa="hero"><div><h1>Тут только туман</h1><p>Такой страницы в Эльтаре нет, но дорога рядом.</p></div>{img("el",O,lazy=False)}</div><main class="nach" id="glavnoe" tabindex="-1"><h2>Куда заглянуть</h2><ul class="zhurnal">{kuda}</ul><a class="kn" href="/">На главную</a></main>',podval='')
t=re.sub(r'<link rel="canonical"[^>]*>|<meta property="og:url"[^>]*>','',t)
put('404.html',re.sub(r'((?:href|src)="|url\()(?=\./|img/|fonts/|[a-z]+\.html)(?:\./)?',r'\1/',t)) # открывается и на вложенных адресах, поэтому ссылки от корня
put('statya/index.html',f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>С чего начать</title><link rel="canonical" href="{U}statya.html"><meta http-equiv="refresh" content="0;url=../statya.html"><script>location.replace("../statya.html"+location.hash)</script></head><body><a href="../statya.html">Открыть страницу</a></body></html>')
open(O+'.nojekyll','w').close(); put('README.md',f'# Хроники Эльтара\n\nСайт игры и бота для бесед: {U}\n')
bad=[(p,m) for p in os.listdir(O) if p.endswith('.html') for m in re.findall(r'(?:src|href)="(?!http|#|/"|\./")/?([^"#]+)',open(O+p,encoding='utf-8').read()) if not os.path.exists(O+m)]
if bad: sys.exit(f'Ссылки на файлы, которых нет: {bad}')
print(len(items),'новостей')
