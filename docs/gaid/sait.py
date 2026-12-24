"""Сайт eltar.gitverse.site: главная, книга, статья, новости. Запуск: python3 sait.py <куда>
Книгу и статью делают site.py и statya/page.py, здесь они становятся страницами одного сайта."""
import urllib.parse,re,html,os,sys,shutil
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__)); S='/tmp/claude-0/s/377766152836/scratchpad/'; O=os.path.abspath(sys.argv[1])+'/'
U='https://eltar.gitverse.site/'; BOT='https://vk.me/eltarhroniks?ref='; GR='https://vk.com/eltarhroniks'
shutil.rmtree(O+'img',ignore_errors=True); os.makedirs(O+'statya',exist_ok=True)
G=S+'gaid/site/'; shutil.copytree(G+'fonts',O+'fonts',dirs_exist_ok=True); shutil.copytree(G+'img',O+'img')
A=S+'gv/statya/'
for f in os.listdir(A):
    if f!='index.html': shutil.copy(A+f,O+'statya/'+f)
src=open(H+'/site.py').read(); css=re.search(r"css='''(.*?)'''",src,re.S)[1]
CORN=''.join(re.search(r"CORNER='(.*?)'\n",src)[1].format(k=k) for k in('tl','tr','bl','br')); RULE=re.search(r"RULE='(.*?)'\n",src)[1]
NAV=[('index','./','Главная'),('kniga','kniga.html','Команды'),('rp','rp.html','РП<s>-действия</s>'),('statya','statya.html','<s>С чего начать</s><u>Начало</u>'),('novosti','novosti.html','Новости')]
NCSS='''
.cta{display:flex;flex-wrap:wrap;gap:14px;justify-content:center;margin-top:20px}.cta .go{margin:0}.go.b{background:linear-gradient(#35589a,#182c57);box-shadow:0 4px 0 #0c1734}
.hero{padding-bottom:104px}.hero .go{font-size:21px;padding:15px 26px}@media(max-width:620px){.hero{min-height:0!important;padding:92px 14px 100px!important}.hero>div{width:100%}.hero .cta{gap:10px;margin-top:16px;flex-wrap:nowrap}.hero .cta .go{flex:1 1 0;width:auto;max-width:none;font-size:17px;padding:14px 6px;text-align:center}}
.top{position:absolute;z-index:6;top:0;left:0;right:0;display:flex;justify-content:center;gap:6px 26px;padding:14px 12px;background:linear-gradient(#17122bee,#17122b00)}
.top a{color:#f8e6bd;text-decoration:none;font:800 21px/1.2 AlSC,serif;padding:9px 2px;border-bottom:2px solid transparent;white-space:nowrap}.top s,.top u{text-decoration:none}.top u{display:none}.top a:hover{border-color:var(--gold2)}.top a[aria-current]{color:#f6d58a;border-color:var(--gold)}
@media(max-width:620px){.top{gap:4px 6px;justify-content:space-between;padding:8px 12px}.top s{display:none}.top u{display:inline}.top a{font-size:16px;padding:11px 0}}
'''
def cta(k): return f'<div class="cta"><a class="go" href="{BOT}{k}">Открыть бота</a><a class="go b" href="{GR}">Позвать в беседу</a></div>'
def hero(h,k):
    # кнопки в шапку, низ страницы без повторной кнопки
    h=re.sub(r'(<div class="hero[^>]*><div>.*?)(</div></div>)',lambda m:m[1]+cta(k)+m[2],h,count=1,flags=re.S)
    return re.sub(r'<footer>.*?</footer>','',h,flags=re.S)
def nav(k): return '<nav class="top" aria-label="Страницы сайта">'+''.join(f'<a href="{u}"{" aria-current=page" if i==k else ""}>{n}</a>' for i,u,n in NAV)+'</nav>'
# адрес в строке без .html: короткий адрес открывает 404.html
CLEAN='<script>if(/gitverse|localhost/.test(location.host)&&/\\/(kniga|rp|statya|novosti|novost-[a-z0-9-]+)\\.html$/.test(location.pathname))history.replaceState(null,"",location.pathname.slice(0,-5)+location.search+location.hash)</script>'
def head(t,d,url,img='statya/oblozhka.jpg'):
    e=html.escape
    return f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(t)}</title><meta name="description" content="{e(d)}"><meta property="og:title" content="{e(t)}"><meta property="og:description" content="{e(d)}"><meta property="og:url" content="{U}{url}"><meta property="og:image" content="{U}{img}"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#17122b">'
def put(n,s): open(O+n,'w').write(s)
# --- книга
b=open(G+'index.html').read()
b=b.replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('kniga'),1)
b=re.sub(r'<meta property="og:image"[^>]*>',f'<meta property="og:url" content="{U}kniga.html"><meta property="og:image" content="{U}img/loc_8.webp">',b).replace('<title>Хроники Эльтара: гайды и команды','<title>Книга Летописца: все команды бота')
for f in ('vidzhet.html','bridge.js'): shutil.copy(H+'/'+f,O+f)  # страница мини-приложения ВК, в меню сайта её нет
put('kniga.html',hero(b,'gaid'))
b=open(G+'rp.html').read().replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('rp'),1)
b=re.sub(r'<meta property="og:image"[^>]*>',f'<meta property="og:url" content="{U}rp.html"><meta property="og:image" content="{U}img/tavern.webp">',b)
put('rp.html',hero(b,'rp'))
# --- статья
a=open(A+'index.html').read()
a=a.replace('../fonts/','fonts/').replace('../img/','img/').replace('href="../"','href="kniga.html"').replace(U+'statya/"',U+'statya.html"').replace(U+'statya/index.html"',U+'statya.html"')
a=re.sub(r'(<img src=")(?!img/)',r'\1statya/',a).replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('statya'),1)
a=a.replace('<h1>Хроники Эльтара</h1><p>Что это за бот и как им пользоваться</p>','<h1>С чего начать</h1><p>Что это за бот и как им пользоваться</p>')
put('statya.html',hero(a,'statya'))
# --- новости
def art(n): return f'<div class="art a-{n}"><img src="img/{n}.webp" alt="" width="650" height="400" loading="lazy"></div>'
def inl(s): return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
# заметка: «### заголовок», «@адрес», «!обложка», анонс, дальше текст. Подзаголовки ####, картинки !имя, врезки >
items=[];day=''
def bl(x,h): x['b']+=h
for l in open(H+'/novosti.md').read().split('\n'):
    if l.startswith('## '): day=l[3:]
    elif l.startswith('### '): items.append(dict(day=day,t=l[4:],b='',img='',lead='',n=0,pics=[]))
    elif l.startswith('@'): items[-1]['id']=l[1:].strip()
    elif l.startswith('!'):
        x=items[-1]
        if x['img']: x['pics'].append(l[1:]); bl(x,art(l[1:]))
        else: x['img']=l[1:]
    elif l.startswith('#### '): bl(items[-1],f'<h3>{html.escape(l[5:])}</h3>')
    elif l.startswith('> '): bl(items[-1],f'<blockquote>{inl(l[2:])}</blockquote>')
    elif l.startswith('- '): bl(items[-1],f'<li>{inl(l[2:])}</li>')
    elif l.strip():
        if items[-1]['lead']: bl(items[-1],f'<p>{inl(l)}</p>')
        else: items[-1]['lead']=l.replace('**','')
    if items: items[-1]['n']+=len(l)
MON=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']
for x in items:
    x['b']=re.sub(r'((?:<li>.*?</li>)+)',r'<ul class="l">\1</ul>',x['b']); x['u']=f'novost-{x["id"]}.html'; x['min']=max(1,round(x['n']/1100))
    for n in [x['img'],*x['pics']]:
        if not os.path.exists(O+f'img/{n}.webp'):
            im=Image.open(H+f'/../../assets/media/{n}.jpg').convert('RGB'); im.thumbnail((1000,620)); im.save(O+f'img/{n}.webp',quality=80,method=6)
PCSS=css+NCSS+'''.book{display:block!important}.short{min-height:min(46vh,380px)}.short h1{font-size:clamp(40px,9vw,80px)}.short+main{margin-top:-60px}
.l{list-style:none;padding:0;margin:10px 0}.l li{position:relative;padding:5px 0 5px 26px}.l li:before{content:"";position:absolute;left:4px;top:16px;width:8px;height:8px;background:var(--red);transform:rotate(45deg)}section b{color:#6d1614}
.day{color:var(--ink2);margin:0}.news section{margin:0;padding:30px 0;border-bottom:1px dashed #8a5a1799;display:grid;grid-template-columns:260px 1fr;gap:26px;align-items:start}.news section:first-of-type{padding-top:0}.news section:last-of-type{border:0;padding-bottom:0}.news .art{margin:5px;height:180px}.news p{margin:8px 0}
.two p{margin:4px 0}.two{display:grid;grid-template-columns:1fr 1fr;gap:34px}.two .art{height:210px}.two section{margin:0;display:flex;flex-direction:column}.two .go{align-self:flex-start;margin-top:auto;font-size:21px;padding:15px 24px}
.ways{display:grid;grid-template-columns:repeat(2,1fr);gap:22px;margin:38px 6px 0}.ways a{position:relative;display:flex;align-items:flex-end;min-height:210px;color:#fff3d6;text-decoration:none;border:2px solid var(--gold2);outline:5px solid var(--wood);background:center/cover}.ways a:hover{border-color:var(--gold)}
.ways span{display:block;width:100%;padding:44px 16px 14px;line-height:1.25;background:linear-gradient(#17122b00,#17122bf2 55%)}.ways b{display:block;font:800 26px/1.1 AlSC,serif;color:#f6d58a;margin-bottom:4px}
.last{margin-top:44px}.last h3{text-align:center}.last ul{list-style:none;padding:0;margin:14px 0 0}.last li a{display:flex;gap:4px 18px;padding:12px 0;border-bottom:1px dashed #8a5a1799;color:var(--ink);text-decoration:none}.last li a:hover b{text-decoration:underline}.last b{color:var(--red)}.last i{font-style:normal;color:var(--ink2);flex:0 0 7em}
.meta{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:center;color:var(--ink2);font-size:17px}.meta svg,.vote svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round;stroke-linecap:round;vertical-align:-4px;margin-right:6px}.cnt{display:none}.cnt.on{display:inline-flex;gap:16px;font-variant-numeric:lining-nums}.cnt[hidden]{display:none}
.news section h3 a{color:var(--ink);text-decoration:none}.news section h3 a:hover{color:var(--red)}.news a.pic{display:block}.news .rd{display:inline-block;color:var(--red);font-weight:700;padding:6px 0;text-underline-offset:4px;text-decoration-color:var(--gold2)}.news h3{margin:4px 0}
.post{max-width:none}.post .txt{max-width:36em;margin:auto}.post h2{text-align:left;text-wrap:balance;font-size:clamp(30px,6vw,46px)}.post .meta{margin:12px 0 20px}.post .lead{font-size:1.14em;line-height:1.4;margin:0 0 20px}.post .txt>p{margin:14px 0;max-width:none}.post .txt>h3{margin:36px 0 8px}.post .art{height:clamp(170px,34vw,300px);margin:26px 5px}.post .art:first-child{margin-top:5px}
.post blockquote{margin:26px 0;padding:16px 20px;background:#fff8e299;border:1px solid var(--gold2);color:var(--ink)}
.vote{display:none;flex-wrap:wrap;gap:12px;align-items:center;justify-content:center;margin:40px 0 0;padding-top:26px;border-top:1px dashed #8a5a1799}.vote.on{display:flex}.vote p{width:100%;text-align:center;margin:0;max-width:none}.vote button,.share{min-width:92px;min-height:48px;padding:8px 18px;background:#fff8e2;border:1px solid var(--gold2);border-radius:5px;box-shadow:0 2px 0 var(--gold2);cursor:pointer;font-weight:700;color:var(--ink);text-decoration:none;display:inline-flex;align-items:center;justify-content:center}.vote button:hover,.share:hover{background:#fff}.vote button:focus-visible{outline:3px solid var(--red);outline-offset:2px}.vote button[aria-pressed=true]{background:#2f6a45;color:#fff;border-color:#173e28}.vote button.no[aria-pressed=true]{background:#8b1f1c;border-color:#5a1210}
.near{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:34px}.near a{color:var(--red);text-underline-offset:4px;text-decoration-color:var(--gold2)}.near a:last-child{text-align:right;grid-column:2}.near small{display:block;color:var(--ink2);font-size:16px}.shr{text-align:center;margin:22px 0 0;max-width:none}
@media(max-width:620px){.news section{grid-template-columns:1fr;gap:12px}.news .art{height:150px}.two{grid-template-columns:1fr;gap:40px}.ways{grid-template-columns:1fr;margin-inline:6px}.ways a{min-height:140px}.last i{flex-basis:6em}.short{min-height:38vh}}
'''
IC=dict(s='<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',l='<path d="M7 10v11H3V10zM7 10l5-8c2 0 3 1.400 2.600 3.500L14 9h5.500c1.500 0 2.400 1.300 2 2.700l-2 7.300c-.3 1.200-1.200 2-2.500 2H7"/>')
def ic(k,t=''): return f'<svg viewBox="0 0 24 24" aria-hidden="true"{t}>{IC[k]}</svg>'
FLIP=' style="transform:rotate(180deg)"'
def cnt(i,full=1): return f'<span class="cnt" data-n="{i}"><span title="Просмотры">{ic("s")}<i data-k="s">0</i></span><span title="Нравится">{ic("l")}<i data-k="l">0</i></span>'+(f'<span title="Не нравится">{ic("l",FLIP)}<i data-k="d">0</i></span>' if full else '')+'</span>'
# счётчики: код браузера случайный, лежит только у читателя; не ответил сервер - страница просто без цифр
API='https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/blog'
CNT='<style>.cnt i{font-style:normal}</style><script>(function(){var A="'+API+'",D=document,w;try{w=localStorage.who||(localStorage.who=Array.from(crypto.getRandomValues(new Uint8Array(12)),function(b){return b.toString(16).padStart(2,"0")}).join(""))}catch(e){w=Array.from(crypto.getRandomValues(new Uint8Array(12)),function(b){return b.toString(16).padStart(2,"0")}).join("")}var c=[].slice.call(D.querySelectorAll(".cnt")),V=D.querySelector(".vote"),s=c.map(function(x){return x.dataset.n}),me=0;if(!s.length)return;function ask(b){b.s=s;b.who=w;return fetch(A,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(show)}function show(r){c.forEach(function(x){var q=r[x.dataset.n];if(!q)return;x.classList.add("on");x.querySelectorAll("[data-k]").forEach(function(i){i.textContent=q[i.dataset.k].toLocaleString("ru")})});if(V){var q=r[V.dataset.n];if(!q)return;me=q.me;V.classList.add("on");V.querySelectorAll("button").forEach(function(b){var v=+b.dataset.v;b.setAttribute("aria-pressed",String(me===v));b.querySelector("i").textContent=(v>0?q.l:q.d).toLocaleString("ru")})}}ask(V?{see:V.dataset.n}:{}).catch(function(){});if(V)V.addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;var v=+b.dataset.v;ask({see:V.dataset.n,v:me===v?0:v}).catch(function(){V.querySelector("p").textContent="Не получилось сохранить. Попробуйте ещё раз чуть позже."})})})()</script>'
n=''.join(f'<section id="{x["id"]}"><a class="pic" href="{x["u"]}" tabindex="-1" aria-hidden="true">{art(x["img"])}</a><div><p class="day">{x["day"]}</p><h3><a href="{x["u"]}">{html.escape(x["t"])}</a></h3><p>{inl(x["lead"])}</p><div class="meta"><a class="rd" href="{x["u"]}">Читать</a><span>{x["min"]} мин</span>{cnt(x["id"],0)}</div></div></section>' for x in items)
put('novosti.html',head('Новости Эльтара','Что нового в игре и в беседах. Только важное.','novosti.html')+f'<style>{PCSS}</style></head><body>{CLEAN}{nav("novosti")}<div class="hero short"><div><h1>Новости</h1><p>Что изменилось в игре и в беседах. Только важное.</p>{cta("novosti")}</div></div><main><article class="book news">{CORN}{n}</article></main>{CNT}</body></html>')
for f in os.listdir(O):
    if re.match(r'novost-.*\.html$',f): os.remove(O+f)
for k,x in enumerate(items):
    new=items[k-1] if k else None; old=items[k+1] if k+1<len(items) else None
    near=''.join(f'<a href="{y["u"]}"><small>{w}</small>{html.escape(y["t"])}</a>' if y else '<span></span>' for y,w in((new,'Новее'),(old,'Раньше')))
    share='https://vk.com/share.php?url='+urllib.parse.quote(U+x['u'],safe='')
    put(x['u'],head(x['t'],x['lead'],x['u'],f'img/{x["img"]}.webp')+f"""<style>{PCSS}</style></head><body>{CLEAN}{nav("novosti")}<div class="hero short"><div><h1>Новости</h1>{cta("novosti")}</div></div><main><article class="book post">{CORN}<div class="txt">{art(x["img"]).replace(' loading="lazy"','')}<h2>{html.escape(x["t"])}</h2><div class="meta"><span>{x["day"]}</span><span>{x["min"]} мин чтения</span>{cnt(x["id"])}</div><p class="lead">{inl(x["lead"])}</p>{x["b"]}
<div class="vote" data-n="{x["id"]}"><p>Понравилось?</p><button data-v="1" aria-pressed="false" aria-label="Нравится">{ic("l")}<i>0</i></button><button class="no" data-v="-1" aria-pressed="false" aria-label="Не нравится">{ic("l",FLIP)}<i>0</i></button></div><p class="shr"><a class="share" href="{share}" target="_blank" rel="noopener">Поделиться ВКонтакте</a></p><nav class="near" aria-label="Другие новости">{near}</nav></div></article></main>{CNT.replace('.cnt i{','.vote i,.cnt i{')}</body></html>""")
# --- главная
last=''.join(f'<li><a href="{x["u"]}"><i>{x["day"]}</i><b>{html.escape(x["t"])}</b></a></li>' for x in items[:4])
ways=''.join(f'<a href="{u}" style="background-image:url(img/{p}.webp)"><span><b>{t}</b>{d}</span></a>' for u,p,t,d in [('statya.html','loc_1','С чего начать','Первый герой, первый бой и бот в беседе по шагам'),('kniga.html','quests','Книга команд','Все нужные слова, поиск и копирование в одно нажатие'),('rp.html','pet_fox','РП-действия','Обнять, угостить, укусить: полный список по разделам'),('novosti.html','warmap','Новости','Что появилось в Эльтаре за последнее время')])
OLD='<script>if(/^#(igra|beseda|admin)/.test(location.hash))location.replace("kniga.html"+location.hash)</script>'
put('index.html',head('Хроники Эльтара: ролевая игра и бот для бесед ВКонтакте','Создайте героя прямо в сообщениях ВК или позовите Летописца в свою беседу. Бесплатно, скачивать ничего не нужно.','')+f'''{OLD}<style>{PCSS}</style></head><body>{nav("index")}
<div class="hero home"><div><h1>Хроники Эльтара</h1><p>Ролевая игра в сообщениях ВКонтакте и Летописец для вашей беседы. Бесплатно, скачивать ничего не нужно.</p><div class="cta"><a class="go" href="{BOT}sait">Начать играть</a><a class="go b" href="{GR}">Позвать в беседу</a></div></div></div>
<main><article class="book">{CORN}<div class="two"><section>{art("cls_warrior")}<h3>Игра</h3><p>Восемь классов, походы и боссы, свой дом, питомцы, рыбалка и гильдии. А если драться не хочется, можно жить мирно: растить сад и читать истории, где решаете вы.</p></section><section>{art("tavern")}<h3>Беседа</h3><p>Летописец, коротко Эль, раздаёт игры на всю компанию, считает репутацию, женит участников и прогоняет спамеров. Герой для этого не нужен.</p></section></div>
<nav class="ways" aria-label="Что почитать">{ways}</nav><section class="last"><h3>Последние новости</h3><ul>{last}</ul></section></article></main></body></html>''')
# --- короткие адреса и «не найдено»
put('404.html',head('Хроники Эльтара','Ролевая игра в сообщениях ВКонтакте и бот для бесед.','')+f'''<base href="/"><style>{PCSS}.lost{{text-align:center;color:#ecd9a8;padding:30vh 20px}}.wait .lost{{display:none}}</style>
<script>(function(){{var m=/^\\/(kniga|rp|statya|novosti|novost-[a-z0-9-]+)\\/?$/.exec(location.pathname),d=document.documentElement;if(!m)return;d.className='wait';
fetch('/'+m[1]+'.html').then(function(r){{return r.text()}}).then(function(t){{history.replaceState(null,'','/'+m[1]+location.search+location.hash);document.open();document.write(t);document.close();var h=location.hash.slice(1);if(h)addEventListener('load',function(){{var e=document.getElementById(h);if(e)e.scrollIntoView()}})}}).catch(function(){{location.replace('/'+m[1]+'.html'+location.hash)}})}})()</script></head><body><div class="lost"><h1>Тут только туман</h1><p>Такой страницы в Эльтаре нет.</p><a class="go" href="/">На главную</a></div></body></html>''')
put('statya/index.html',f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>С чего начать</title><link rel="canonical" href="{U}statya.html"><meta http-equiv="refresh" content="0;url=../statya.html"></head><body><a href="../statya.html">Открыть страницу</a></body></html>')
open(O+'.nojekyll','w').close(); put('README.md',f'# Хроники Эльтара\n\nСайт игры и бота для бесед: {U}\n')
bad=[(p,m) for p in os.listdir(O) if p.endswith('.html') for m in re.findall(r'(?:src|href)="(?!http|#|/|\./)([^"#]+)',open(O+p).read()) if not os.path.exists(O+m)]
print('нет файлов:',bad); print(len(items),'новостей')
