"""Главная, «Мир», «Для бесед», «Начало», новости, 404 и служебные файлы. Отдельно не запускается: python3 docs/gaid/build.py <папка>"""
import urllib.parse,re,os,sys,shutil
from obshchee import *
from glavnaya import glavnaya,SROK
from mir import mir,SROK_MIR
from besedy import besedy
from delo import delo
from polka import polka
from chitalka import chitalka
from stranitsy import inl,lenta,novost,nachalo,net
O=os.path.abspath(sys.argv[1])+'/'
os.makedirs(O+'statya',exist_ok=True); os.makedirs(O+'fonts',exist_ok=True); os.makedirs(O+'img',exist_ok=True)
for f in SHRIFTY: shutil.copy(H+f'shrifty/{f}.woff2',O+'fonts/')
for f in ('OFL-golos.txt','OFL-brygada.txt'): shutil.copy(H+'shrifty/'+f,O+'fonts/')
for f in ('znachok.svg','znachok-48.png','znachok-180.png'): shutil.copy(RIS+f,O+'img/')
for f in ('vidzhet.html','bridge.js'): shutil.copy(H+f,O+f)  # страница мини-приложения ВК, в меню сайта её нет
shutil.copy(H+'statya/kartinki/oblozhka.jpg',O+'statya/')
def put(n,s): open(O+n,'w',encoding='utf-8').write(s)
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
put('novosti.html',lenta(O,items,den,SCHET,og))
for k,x in enumerate(items): put(x['u'],novost(O,items,k,den,SCHET,og))

# --- главная. Разметка в glavnaya.py, оформление в stili/glavnaya.css
STAR='<script>if(/^#(igra|beseda|admin)(-|$)/.test(location.hash))location.replace("kniga.html"+location.hash)</script>' # старый адрес книги
telo,PREG,JSG=glavnaya(O,items)
put('index.html',stranitsa(head('Хроники Эльтара: ролевая игра и бот для бесед ВКонтакте','Создайте героя прямо в сообщениях ВК или позовите Летописца в свою беседу. Бесплатно, скачивать ничего не нужно.','',OBL,stil('osnova')+stil('glavnaya'),PREG,golova=STAR).replace("document.documentElement.className='js'</script>","document.documentElement.className='js'</script>"+SROK),'p-gl','index','sait',telo,JSG))

# --- «Мир и герои» и «Для бесед». Разметка в mir.py и besedy.py
telo,PREM,JSM=mir(O)
put('mir.html',stranitsa(head('Мир и герои: Хроники Эльтара','Восемь классов с умениями, десять земель и их хозяева, новый берег, мировые боссы, питомцы, мирные дела, гильдии и рейды.','mir.html',og('mr-raskol',O),stil('osnova')+stil('tropa')+stil('mir'),PREM).replace("document.documentElement.className='js'</script>","document.documentElement.className='js'</script>"+SROK_MIR),'p-mir','mir','mir',telo,JSM))
telo,PREB,JSB=besedy(O)
put('besedy.html',stranitsa(head('Бот Эль для беседы ВКонтакте: Хроники Эльтара','Что умеет Эль в беседе ВК, как его добавить и настроить по шагам: порядок, приветствия, игры, репутация, анкеты, РП.','besedy.html',og('el-zovet',O),stil('osnova')+stil('tropa')+stil('besedy'),PREB).replace('name="theme-color" content="#0D0F24"','name="theme-color" content="#E3E7F4"'),'p-bes','besedy','besedy',telo,JSB,' data-gde="beseda"'))

# --- «Своё дело». Разметка в delo.py, числа в delo.json
telo,JSD=delo(O)
put('delo.html',stranitsa(head('Своё дело: Хроники Эльтара','Работа, ферма, бизнес и базар прямо в сообщениях ВКонтакте, без героя и без боёв. Цена урожая на сегодня и счёт, когда окупится ваше хозяйство.','delo.html',og('bs-rynok',O),stil('osnova')+stil('tropa')+stil('delo')).replace('name="theme-color" content="#0D0F24"','name="theme-color" content="#0E1F1B"'),'p-delo','delo','delo',telo,JSD))

# --- книжная полка. Разметка в polka.py
put('knizhki.html',stranitsa(head('Книжная полка: инструкции к боту в PDF','Книга Летописца и пять отдельных книжек: игра, установка в беседу, команды участников, команды админа, РП-действия. Можно скачать.','knizhki.html',og('gl-otryad',O),stil('osnova')+stil('vnutri')+stil('polka')),'p-polka','knizhki','gaid',polka(O),skript('polka')))

put('chitat.html',chitalka(O))

# --- «С чего начать» и 404. Разметка в stranitsy.py
put('statya.html',nachalo(O,OBL)); put('404.html',net(O,OBL))
put('statya/index.html',f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>С чего начать</title><link rel="canonical" href="{U}statya.html"><meta http-equiv="refresh" content="0;url=../statya.html"><script>location.replace("../statya.html"+location.hash)</script></head><body><a href="../statya.html">Открыть страницу</a></body></html>')
open(O+'.nojekyll','w').close(); put('README.md',f'# Хроники Эльтара\n\nСайт игры и бота для бесед: {U}\n')
bad=[(p,m) for p in os.listdir(O) if p.endswith('.html') for m in re.findall(r'(?:src|href)="(?!http|#|/"|\./")/?([^"#]+)',open(O+p,encoding='utf-8').read()) if not os.path.exists(O+m.split("?")[0])]
if bad: sys.exit(f'Ссылки на файлы, которых нет: {bad}')
print(len(items),'новостей')
