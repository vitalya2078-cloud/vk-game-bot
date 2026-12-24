"""Книга команд (kniga.html) и страница РП (rp.html). Отдельно не запускается: python3 docs/gaid/build.py <папка>"""
import re,os,json,sys
from obshchee import *
O=os.path.abspath(sys.argv[1])+'/'
W=json.load(open(H+'slova.json',encoding='utf-8')); N=lambda x:x.lower().replace('ё','е').strip()
CSS=stil('osnova')+stil('kniga'); JS=skript('kopiya')+skript('kniga')
KN=[('1-igra','igra','Игра','game','Напишите слово боту в личные сообщения.'),('2-beseda','beseda','Беседа','chat','В беседе начните с «Эль,» или «/»: <b>/стата</b>'),('3-admin','admin','Админу','chat','Ответьте на сообщение человека: <b>/мут 30м</b>')]
# слова этих строк словаря бот разбирает одной веткой кода, но значат они разное: одно другим не подменяем
RAZNYE=[{'мут','кик','варн'},{'антимат','антифлуд'},{'разрешить','запретить'},{'привязать','отвязать'},{'вклад','снять'},{'блок','разблок'},{'голова','сообщество'},{'турнир','рейд'},{'не оповещать','оповещать'},{'итоги вкл','итоги выкл'},{'повысить','понизить'},{'лимит','снять лимит'},{'чистка вышедших','убрать вышедших'},{'отключить команду','включить команду'},{'запретить слово','запретить точное','разрешить слово'},{'антиботы','автокик','антивыход'}]
# как ещё ищут эту команду. Бот этих слов не знает, поэтому только для поиска
ISHCHUT={'бан':'забанить|блокировка|заблокировать','разбан':'разбанить|разблокировать','варн':'пред|предупреждение|заварнить','варны':'преды|мои варны|мои преды','стата':'моя стата|моя статистика','антимат вкл':'анти мат|без мата','антиссылки вкл':'анти ссылки|без ссылок','кик':'выгнать|кикнуть|исключить','мут 30м флуд':'замутить|заглушить','размут':'размутить','начать':'регистрация|создать героя','настройки':'настроить бота','созыв Собираемся!':'позвать всех|собрать всех','правила Не спамим и не ругаемся':'написать правила'}
# слова, которым пару лучше указать руками
KUDA={'кто':'кто сегодня моет посуду','разрешить':'разрешить кик','антивыход':'автокик вкл'}
RAZDEL_SLOVA={'beseda-1':'установить|добавить|поставить|пригласить|подключить','admin-15':'не работает|молчит|права','admin-2':'перенести|переезд'}
def komandy(c): return [c] if c.startswith('Эль') or '{имя}' in c else re.split(r', | или (?=спасибо)',c)
def stroki(f):
    for l in open(H+f+'.txt',encoding='utf-8').read().split('\n'):
        if l.startswith('- - '): yield ['-'],l[4:]
        elif ' - ' in l and (l[0]==l[0].lower() or l.startswith('Эль')) and not re.match(r'\d\. ',l): c,d=l.split(' - ',1); yield komandy(c),d

def same():
    """Другие слова той же команды. Каждую строку словаря бота относим ровно к одной команде книги:
    сначала ищем команду, которая целиком совпала с одним из слов, потом ту, что с него начинается («мут 30м флуд» для «мут»).
    -> {команда: [слова]} для «то же, что» и для «пишите так»"""
    tochno,primer,poteryany={}, {}, []
    for slovar,fs in(('game',['1-igra']),('chat',['2-beseda','3-admin'])):
        rows=[(f,c) for f in fs for cs,_ in stroki(f) for c in cs]; est={N(c) for _,c in rows}; bylo=set()
        for g0 in W[slovar]:
            for g in([[w] for w in g0] if set(map(N,g0)) in RAZNYE else [g0]):
                sv=[w for w in g if N(w) not in est and N(w) not in bylo]
                if not sv: continue
                t=next((r for w in g for r in rows if N(r[1])==N(w)),None); kuda=tochno
                if slovar=='chat' and N(sv[0]) in KUDA: t=next(r for r in rows if r[1]==KUDA[N(sv[0])]); kuda=primer
                if not t: t=next((r for w in g for r in rows if N(r[1]).startswith(N(w)+' ')),None); kuda=primer
                if t: kuda.setdefault(t,[]).extend(sv); bylo|=set(map(N,sv))
                else: poteryany.append((slovar,sv))
    return tochno,primer,poteryany
TOCHNO,PRIMER,POTERYANY=same()
# слова из общих с игрой словарей, которых в книге нет намеренно или которые описаны в другой части
IZVESTNO={'фонд','постройки','ребенок','турнир','капча','рейд'}
if x:=[p for p in POTERYANY if not set(map(N,p[1]))<=IZVESTNO]: print('без пары в книге:',x)

def ryad(cs,d,f):
    d=E(d).replace(' - ',' это '); s=[w for c in cs for m in(TOCHNO,PRIMER) for w in m.get((f,c),[])]+[w for c in cs for w in ISHCHUT.get(c,'').split('|') if w]
    a=f' data-s="{E("|".join(s))}"' if s else ''; one=lambda c:f'<li data-qa="row"{a}>'+cmd(c,f'<span>{d}</span>',cl='dl' if len(c)>17 else '')+'</li>'
    if len(cs)==1 or len(cs)==2 and sum(map(len,cs))>24: return ''.join(map(one,cs))
    return f'<li class="mn" data-qa="row"{a}><div>{"".join(map(cmd,cs))}</div><span>{d}</span></li>'
SVOE='своё действие: (кто) это вы, (кого) тот, кому ответили'
def telo(t,f):
    """текст раздела -> (шаги, список команд, пояснения)"""
    ol=ul=zam=''
    for l in t.split('\n'):
        if not l.strip() or l=='+++': continue
        if re.match(r'\d\. ',l): ol+=f'<li><span>{E(l[3:])}</span></li>'
        elif l.startswith('- - '): ul+=ryad(['-'],l[4:],f)
        elif re.match(r'^(правила|приветствие|рп создать) ',l) and ' = ' in l or l.startswith('рп создать подкинуть'): ul+=ryad([l],SVOE,f)
        elif ' - ' in l and(re.match(r'[а-яё+/#-]',l) or l.startswith('Эль')): c,d=l.split(' - ',1); ul+=ryad(komandy(c),d,f)
        else: zam+=f'<p>{E(l)}</p>'
    return ol,ul,zam
def spisok(ul,k='cmds',dop=''): return f'<div class="spisok"{dop}><ul class="{k}">{ul}</ul></div>'
def shagi(ol): return f'<ol class="shagi">{ol}</ol>'
def dalshe(u,t): return f'<a class="dalshe" href="{u}">{E(t)}{ic("vpered")}</a>'
def poisk(ph): return f'<div class="poisk" role="search"><label>{ic("lupa")}<span class="vn">{ph}</span><input id="q" data-qa="search" type="search" placeholder="{ph}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label><button class="steret" type="button" aria-label="Очистить поиск" hidden>{ic("krest")}</button></div>'
def itogi(t): return f'<p class="vn" role="status" id="skolko"></p><div class="itogi" hidden></div><div class="pusto" data-qa="search-empty" hidden><p role="status">{t}</p><button class="kn v" type="button" data-qa="search-clear">Очистить поиск</button></div>'

lenty=chasti=vkladki=kak=''
for f,k,imya,_,podskazka in KN:
    T=open(H+f+'.txt',encoding='utf-8').read().strip().split('\n\n',1); parts=re.split(r'\n\n([А-ЯЁ][А-ЯЁ ,\-?]{2,})\n\n','\n\n'+T[1]+'\n')
    vstup=''.join(f'<p>{E(l)}</p>' for l in parts[0].split('\n') if l.strip()); R=[]
    for i in range(1,len(parts),2):
        h=parts[i].strip(); t=(h[0]+h[1:].lower()).replace('Рп-','РП-'); sid=f'{k}-{i//2+1}'; ol,ul,zam=telo(parts[i+1],f); s=''
        if ol: s+=f'<div class="spisok">{shagi(ol)}</div>'
        if ul: s+=spisok(ul)
        if zam: s+=f'<div class="zametka">{zam}</div>'
        if i==1: s+=f'<div class="zametka">{vstup}</div>'
        if h=='РП-ДЕЙСТВИЯ': s=s.replace('<p>Своё действие тоже можно сделать:</p>','').replace('Все действия по разделам лежат на странице «РП-действия».','')+dalshe('rp.html','Все РП-действия')
        if sid=='beseda-1': s+=dalshe('statya.html#r4','Подробнее, по шагам')
        R.append((sid,t,s))
    li=''
    for m,sl in((TOCHNO,'то же, что'),(PRIMER,'пишите так:')):
        for(ff,c),ws in m.items():
            if ff==f: li+=f'<li class="mn" data-qa="row"><div>{"".join(map(cmd,ws))}</div><span>{sl} «{E(c)}»</span></li>'
    R.append((k+'-slova','Другие слова','<div class="zametka nad"><p>Одно и то же можно назвать по-разному. Вот слова, которые бот тоже понимает.</p></div>'+spisok(li)))
    vkladki+=f'<a href="#{k}" data-qa="tab" data-k="{k}">{imya}</a>'; kak+=f'<p data-dlya="{k}"><i>{imya}. </i>{podskazka}</p>'
    lenty+=f'<nav class="razdely" data-dlya="{k}" aria-label="Разделы: {imya}">'+''.join(f'<a href="#{i}">{E(t)}</a>' for i,t,_ in R)+'</nav>'
    chasti+=f'<div class="chast" id="{k}"><p class="chast-imya">{imya}</p>'+''.join(f'<section class="razdel" id="{i}" data-kniga="{k}" data-imya="{E(t)}"{f" data-s={chr(34)}{RAZDEL_SLOVA[i]}{chr(34)}" if i in RAZDEL_SLOVA else ""}><h2 class="lenta">{E(t)}</h2>{s}</section>' for i,t,s in R)+'</div>'
def golova(h,p): return f'<div class="golova" data-qa="hero"><h1>{h}</h1><p>{p}</p></div>'
t='Книга Летописца: все команды бота'; d='Все слова, которые понимает бот «Хроники Эльтара», с поиском. Нажмите на команду, и она скопируется.'
p=stranitsa(head(t,d,'kniga.html',og('svitok',O),CSS),'p-kn','kniga','gaid',golova('Книга Летописца','Нажмите на команду, она скопируется.')+f'''<main class="k" id="glavnoe" tabindex="-1"><div class="verh">{poisk("Найти команду")}<nav class="knigi bez-poiska" aria-label="Части книги">{vkladki}</nav></div>
<div class="kak bez-poiska">{kak}</div><p class="kak vo-vremya">В личке просто слово, в беседе через черту: <b>/мут</b></p><div class="bok bez-poiska">{lenty}</div><div class="telo">{chasti}</div>{itogi("Такого слова в книге нет. Попробуйте короче или другими словами. А ещё можно написать боту «помощь», он подскажет.")}</main>''',JS)
open(O+'kniga.html','w',encoding='utf-8').write(p); print('книга',len(p)//1024,'КБ, команд',p.count('data-qa="cmd"'))

# --- страница РП-действий
MAT='[её]б(?:а|у|ну)|ху[йеяё]|пизд|бля' # в поиске есть, на открытой странице не показываем
def deys(a):
    e,w,*o=a; s=f' data-s="{E("|".join(o))}"' if o else ''; v=[x for x in o if not re.search(MAT,x)]
    return f'<li data-qa="row"{s}><button class="cmd" type="button" data-qa="cmd" data-cmd="рп {E(w)}"><i aria-hidden="true">{e}</i><b>{E(w)}</b></button></li>'
RP=[(f'rp-{k+1}',re.sub(r'^\S+ ','',g['title']),g['acts']) for k,g in enumerate(W['rp'])]
vsego=sum(len(a) for *_,a in RP)+len(W['hot'])
R=[(i,t,len(a),spisok(''.join(map(deys,a)),'deys')) for i,t,a in RP]
R.append(('rp-18','Для взрослых',len(W['hot']),'<div class="ask zametka nad"><p>Здесь пошлые шутки. Открывайте, только если вам есть 18.</p><button class="kn v" id="adult" data-qa="adult" type="button">Мне есть 18, показать</button><noscript><p>Список откроется, если включить в браузере JavaScript.</p></noscript></div>'+spisok(''.join(map(deys,W['hot'])),'deys',' data-qa="adult-list" tabindex="-1" hidden')))
own=[('рп создать подкинуть = (кто) подкидывает (кого) до потолка','вместо (кто) бот поставит вас, вместо (кого) того, кому вы ответили'),('рп свои','что уже придумала ваша беседа'),('рп удалить подкинуть','убрать своё'),('рп найти торт','поиск действий прямо в беседе'),('рп случайно','что выпадет'),('рп топ','чем беседа жила на этой неделе'),('рп мои','ваши любимые и последние'),('рп счёт','ответом: сколько раз вы друг друга обнимали и кусали'),('рп жалоба подкинуть','пожаловаться на чужое'),('рп 18 без меня','не участвовать во взрослых шутках'),('рп 18 выкл','для админа: убрать взрослый раздел из беседы'),('рп создавать всем','для админа: свои действия смогут делать все')]
R.append(('rp-own','Свои действия и настройки',0,'<div class="zametka nad"><p>Нет нужного? Придумайте сами.</p></div>'+spisok(''.join(ryad([c],x,'') for c,x in own))))
kratko=lambda t:t.replace(' и настройки','')
lenty='<nav class="razdely" data-dlya="rp" aria-label="Разделы">'+''.join(f'<a href="#{i}">{E(kratko(t))}</a>' for i,t,*_ in R)+'</nav>'
chasti='<div class="chast" id="rp">'+''.join(f'<section class="razdel" id="{i}" data-kniga="rp" data-imya="{E(t)}"><h2 class="lenta">{E(t)}{f" <small>{n}</small>" if n else ""}</h2>{s}</section>' for i,t,n,s in R)+'</div>'
t='РП-действия для беседы ВКонтакте'; n=plural(vsego,'действие','действия','действий'); d=f'Обнять, угостить, укусить, вызвать на поединок: {n} бота для бесед ВКонтакте с поиском.'
p=stranitsa(head(t,d,'rp.html',og('obnyat',O),CSS),'p-kn p-rp','rp','rp',golova('РП-действия',f'{n}. Нажмите на любое, оно скопируется.')+f'''<main class="k" id="glavnoe" tabindex="-1"><div class="verh">{poisk("Найти: торт, кусь, меч")}</div>
<p class="kak">В беседе ответьте на сообщение: <b>рп обнять</b></p><div class="bok bez-poiska">{lenty}</div><div class="telo">{chasti}</div>{itogi("Такого действия нет. Зато его можно создать: в беседе напишите «рп создать».")}</main>''',JS,' data-gde="rp"')
open(O+'rp.html','w',encoding='utf-8').write(p); print('рп',len(p)//1024,'КБ, действий',vsego)
