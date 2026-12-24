"""Сайт eltar.gitverse.site: главная, книга, статья, новости. Запуск: python3 sait.py <куда>
Книгу и статью делают site.py и statya/page.py, здесь они становятся страницами одного сайта."""
import re,html,os,sys,shutil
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
.top{position:absolute;z-index:6;top:0;left:0;right:0;display:flex;justify-content:center;gap:6px 26px;padding:14px 12px;background:linear-gradient(#17122bee,#17122b00)}
.top a{color:#f8e6bd;text-decoration:none;font:800 21px/1.2 AlSC,serif;padding:9px 2px;border-bottom:2px solid transparent;white-space:nowrap}.top s,.top u{text-decoration:none}.top u{display:none}.top a:hover{border-color:var(--gold2)}.top a[aria-current]{color:#f6d58a;border-color:var(--gold)}
@media(max-width:620px){.top{gap:4px 6px;justify-content:space-between;padding:8px 12px}.top s{display:none}.top u{display:inline}.top a{font-size:16px;padding:11px 0}}
'''
def nav(k): return '<nav class="top" aria-label="Страницы сайта">'+''.join(f'<a href="{u}"{" aria-current=page" if i==k else ""}>{n}</a>' for i,u,n in NAV)+'</nav>'
# адрес в строке без .html: короткий адрес открывает 404.html
CLEAN='<script>if(/gitverse|localhost/.test(location.host)&&/\\/(kniga|rp|statya|novosti)\\.html$/.test(location.pathname))history.replaceState(null,"",location.pathname.slice(0,-5)+location.search+location.hash)</script>'
def head(t,d,url,img='statya/oblozhka.jpg'):
    e=html.escape
    return f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(t)}</title><meta name="description" content="{e(d)}"><meta property="og:title" content="{e(t)}"><meta property="og:description" content="{e(d)}"><meta property="og:url" content="{U}{url}"><meta property="og:image" content="{U}{img}"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#17122b">'
def put(n,s): open(O+n,'w').write(s)
# --- книга
b=open(G+'index.html').read()
b=b.replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('kniga'),1)
b=re.sub(r'<meta property="og:image"[^>]*>',f'<meta property="og:url" content="{U}kniga.html"><meta property="og:image" content="{U}img/loc_8.webp">',b).replace('<title>Хроники Эльтара: гайды и команды','<title>Книга Летописца: все команды бота')
put('kniga.html',b)
b=open(G+'rp.html').read().replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('rp'),1)
b=re.sub(r'<meta property="og:image"[^>]*>',f'<meta property="og:url" content="{U}rp.html"><meta property="og:image" content="{U}img/tavern.webp">',b)
put('rp.html',b)
# --- статья
a=open(A+'index.html').read()
a=a.replace('../fonts/','fonts/').replace('../img/','img/').replace('href="../"','href="kniga.html"').replace(U+'statya/"',U+'statya.html"').replace(U+'statya/index.html"',U+'statya.html"')
a=re.sub(r'(<img src=")(?!img/)',r'\1statya/',a).replace('</style></head><body>',NCSS+'</style></head><body>'+CLEAN+nav('statya'),1)
a=a.replace('<h1>Хроники Эльтара</h1><p>Что это за бот и как им пользоваться</p>','<h1>С чего начать</h1><p>Что это за бот и как им пользоваться</p>')
put('statya.html',a)
# --- новости
def inl(s): return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
items=[];day=''
for l in open(H+'/novosti.md').read().split('\n'):
    if l.startswith('## '): day=l[3:]
    elif l.startswith('### '): items.append(dict(day=day,t=l[4:],b='',img='',lead=''))
    elif l.startswith('!'): items[-1]['img']=l[1:]
    elif l.startswith('- '): items[-1]['b']+=f'<li>{inl(l[2:])}</li>'
    elif l.strip(): items[-1]['b']+=f'<p>{inl(l)}</p>'; items[-1]['lead']=items[-1]['lead'] or l.replace('**','')
for i,x in enumerate(items): x['b']=re.sub(r'((?:<li>.*?</li>)+)',r'<ul class="l">\1</ul>',x['b']); x['id']=f'n{len(items)-i}'
PCSS=css+NCSS+'''.book{display:block!important}.short{min-height:min(46vh,380px)}.short h1{font-size:clamp(40px,9vw,80px)}.short+main{margin-top:-60px}
.l{list-style:none;padding:0;margin:10px 0}.l li{position:relative;padding:5px 0 5px 26px}.l li:before{content:"";position:absolute;left:4px;top:16px;width:8px;height:8px;background:var(--red);transform:rotate(45deg)}section b{color:#6d1614}
.day{color:var(--ink2);margin:0}.news section{margin:0;padding:30px 0;border-bottom:1px dashed #8a5a1799;display:grid;grid-template-columns:260px 1fr;gap:26px;align-items:start}.news section:first-of-type{padding-top:0}.news section:last-of-type{border:0;padding-bottom:0}.news .art{margin:5px;height:180px}.news p{margin:8px 0}
.cta{display:flex;flex-wrap:wrap;gap:14px;justify-content:center;margin-top:20px}.cta .go{margin:0}.go.b{background:linear-gradient(#35589a,#182c57);box-shadow:0 4px 0 #0c1734}
.two p{margin:4px 0}.two{display:grid;grid-template-columns:1fr 1fr;gap:34px}.two .art{height:210px}.two section{margin:0;display:flex;flex-direction:column}.two .go{align-self:flex-start;margin-top:auto;font-size:21px;padding:15px 24px}
.ways{display:grid;grid-template-columns:repeat(2,1fr);gap:22px;margin:38px 6px 0}.ways a{position:relative;display:flex;align-items:flex-end;min-height:210px;color:#fff3d6;text-decoration:none;border:2px solid var(--gold2);outline:5px solid var(--wood);background:center/cover}.ways a:hover{border-color:var(--gold)}
.ways span{display:block;width:100%;padding:44px 16px 14px;line-height:1.25;background:linear-gradient(#17122b00,#17122bf2 55%)}.ways b{display:block;font:800 26px/1.1 AlSC,serif;color:#f6d58a;margin-bottom:4px}
.last{margin-top:44px}.last h3{text-align:center}.last ul{list-style:none;padding:0;margin:14px 0 0}.last li a{display:flex;gap:4px 18px;padding:12px 0;border-bottom:1px dashed #8a5a1799;color:var(--ink);text-decoration:none}.last li a:hover b{text-decoration:underline}.last b{color:var(--red)}.last i{font-style:normal;color:var(--ink2);flex:0 0 7em}
@media(max-width:620px){.news section{grid-template-columns:1fr;gap:12px}.news .art{height:150px}.two{grid-template-columns:1fr;gap:40px}.ways{grid-template-columns:1fr;margin-inline:6px}.ways a{min-height:140px}.last i{flex-basis:6em}.home{padding-top:96px}.cta .go{width:100%;max-width:300px;text-align:center}.short{min-height:38vh}}
'''
def art(n): return f'<div class="art a-{n}"><img src="img/{n}.webp" alt="" width="650" height="400" loading="lazy"></div>'
FOOT=f'<footer><a class="go" href="{BOT}sait">Открыть бота</a></footer>'
n=''.join(f'<section id="{x["id"]}">{art(x["img"])}<div><p class="day">{x["day"]}</p><h3>{html.escape(x["t"])}</h3>{x["b"]}</div></section>' for x in items)
put('novosti.html',head('Новости Эльтара','Что нового в игре и в беседах. Только важное.','novosti.html')+f'<style>{PCSS}</style></head><body>{CLEAN}{nav("novosti")}<div class="hero short"><div><h1>Новости</h1><p>Что изменилось в игре и в беседах. Только важное.</p></div></div><main><article class="book news">{CORN}{n}</article>{FOOT}</main></body></html>')
# --- главная
last=''.join(f'<li><a href="novosti.html#{x["id"]}"><i>{x["day"]}</i><b>{html.escape(x["t"])}</b></a></li>' for x in items[:4])
ways=''.join(f'<a href="{u}" style="background-image:url(img/{p}.webp)"><span><b>{t}</b>{d}</span></a>' for u,p,t,d in [('statya.html','loc_1','С чего начать','Первый герой, первый бой и бот в беседе по шагам'),('kniga.html','quests','Книга команд','Все нужные слова, поиск и копирование в одно нажатие'),('rp.html','pet_fox','РП-действия','Обнять, угостить, укусить: полный список по разделам'),('novosti.html','warmap','Новости','Что появилось в Эльтаре за последнее время')])
OLD='<script>if(/^#(igra|beseda|admin)/.test(location.hash))location.replace("kniga.html"+location.hash)</script>'
put('index.html',head('Хроники Эльтара: ролевая игра и бот для бесед ВКонтакте','Создайте героя прямо в сообщениях ВК или позовите Летописца в свою беседу. Бесплатно, скачивать ничего не нужно.','')+f'''{OLD}<style>{PCSS}</style></head><body>{nav("index")}
<div class="hero home"><div><h1>Хроники Эльтара</h1><p>Ролевая игра в сообщениях ВКонтакте и Летописец для вашей беседы. Бесплатно, скачивать ничего не нужно.</p><div class="cta"><a class="go" href="{BOT}sait">Начать играть</a><a class="go b" href="{GR}">Позвать в беседу</a></div></div></div>
<main><article class="book">{CORN}<div class="two"><section>{art("cls_warrior")}<h3>Игра</h3><p>Восемь классов, походы и боссы, свой дом, питомцы, рыбалка и гильдии. А если драться не хочется, можно жить мирно: растить сад и читать истории, где решаете вы.</p></section><section>{art("tavern")}<h3>Беседа</h3><p>Летописец, коротко Эль, раздаёт игры на всю компанию, считает репутацию, женит участников и прогоняет спамеров. Герой для этого не нужен.</p></section></div>
<nav class="ways" aria-label="Что почитать">{ways}</nav><section class="last"><h3>Последние новости</h3><ul>{last}</ul></section></article>{FOOT}</main></body></html>''')
# --- короткие адреса и «не найдено»
put('404.html',head('Хроники Эльтара','Ролевая игра в сообщениях ВКонтакте и бот для бесед.','')+f'''<base href="/"><style>{PCSS}.lost{{text-align:center;color:#ecd9a8;padding:30vh 20px}}.wait .lost{{display:none}}</style>
<script>(function(){{var m=/^\\/(kniga|rp|statya|novosti)\\/?$/.exec(location.pathname),d=document.documentElement;if(!m)return;d.className='wait';
fetch('/'+m[1]+'.html').then(function(r){{return r.text()}}).then(function(t){{history.replaceState(null,'','/'+m[1]+location.search+location.hash);document.open();document.write(t);document.close();var h=location.hash.slice(1);if(h)addEventListener('load',function(){{var e=document.getElementById(h);if(e)e.scrollIntoView()}})}}).catch(function(){{location.replace('/'+m[1]+'.html'+location.hash)}})}})()</script></head><body><div class="lost"><h1>Тут только туман</h1><p>Такой страницы в Эльтаре нет.</p><a class="go" href="/">На главную</a></div></body></html>''')
put('statya/index.html',f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>С чего начать</title><link rel="canonical" href="{U}statya.html"><meta http-equiv="refresh" content="0;url=../statya.html"></head><body><a href="../statya.html">Открыть страницу</a></body></html>')
open(O+'.nojekyll','w').close(); put('README.md',f'# Хроники Эльтара\n\nСайт игры и бота для бесед: {U}\n')
bad=[(p,m) for p in os.listdir(O) if p.endswith('.html') for m in re.findall(r'(?:src|href)="(?!http|#|/|\./)([^"#]+)',open(O+p).read()) if not os.path.exists(O+m)]
print('нет файлов:',bad); print(len(items),'новостей')
