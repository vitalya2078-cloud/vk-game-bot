"""Книга команд (kniga.html) и страница РП (rp.html). Отдельно не запускается: python3 docs/gaid/build.py <папка>"""
import re,os,json,sys
from obshchee import *
from stranitsy import mal
import komandy as K
O=os.path.abspath(sys.argv[1])+'/'
W=json.load(open(H+'slova.json',encoding='utf-8')); N=lambda x:x.lower().replace('ё','е').strip()
CSS=stil('osnova')+stil('vnutri')+stil('kniga'); JS=skript('kopiya')+skript('kniga')
KN=[('1-igra','igra','Игра','game','Напишите слово боту в личные сообщения.'),('2-beseda','beseda','Беседа','chat','В беседе начните с «Эль,» или «/»: <b>/стата</b>'),('3-admin','admin','Админу','chat','Ответьте на сообщение человека: <b>/мут 30м</b>')]
# слова этих строк словаря бот разбирает одной веткой кода, но значат они разное: одно другим не подменяем
RAZNYE=[set(x) for x in json.load(open(H+'raznye.json',encoding='utf-8'))['raznye']]
# как ещё ищут эту команду. Бот этих слов не знает, поэтому только для поиска
ISHCHUT={'бан':'забанить|блокировка|заблокировать','разбан':'разбанить|разблокировать','варн':'пред|предупреждение|заварнить','варны':'преды|мои варны|мои преды','стата':'моя стата|моя статистика','антимат вкл':'анти мат|без мата','антиссылки вкл':'анти ссылки|без ссылок','кик':'выгнать|кикнуть|исключить','мут 30м флуд':'замутить|заглушить','размут':'размутить','начать':'регистрация|создать героя','настройки':'настроить бота','созыв Собираемся!':'позвать всех|собрать всех','правила Не спамим и не ругаемся':'написать правила'}
# то, что спрашивают целой фразой. Откуда что известно: таблица поиска самого бота в nav.ts и тексты книги
for c,w in {'сумка':'продать вещь|продать|рюкзак','рынок':'продать вещь|торговать','лавка':'купить|магазин','поход':'заработать золото|деньги|прокачка|опыт','промысел':'заработать|ресурсы','кузница':'улучшить оружие|стать сильнее','таланты':'стать сильнее','умения':'стать сильнее|навыки','надеть':'стать сильнее','энергия':'нет энергии|кончилась энергия|устал','зелье':'вылечить|лечиться|здоровье','меню':'пропали кнопки|нет кнопок|потерялся','ник Новое имя':'сменить имя|переименовать','бежать':'сбежать|убежать','мой др 12.05':'день рождения|именины','брак':'жениться|выйти замуж|пожениться|предложение','развод':'развестись','удалить':'удалить сообщение|стереть','чистка 20':'удалить сообщения|очистить','ранг 2':'назначить модератора|дать права','кнопки':'пропали кнопки|вернуть кнопки','антиссылки вкл':'реклама|спам','антимат вкл':'убрать мат|матерятся','антифлуд вкл':'спам|флудят','капча вкл':'боты|спам','приветствие Привет, {имя}!':'встретить новичка|поздороваться','уведомления выкл':'не писать|слишком часто пишет|отписаться','дружить 12':'добавить друга|добавить в друзья','пригласить':'позвать друга'}.items(): ISHCHUT[c]=(ISHCHUT.get(c,'')+'|'+w).strip('|')
# слова, которым пару лучше указать руками
KUDA=json.load(open(H+'raznye.json',encoding='utf-8'))['kuda']
RAZDEL_SLOVA={'beseda-25':'нейросеть|нейронка|поговорить|поболтать|вопрос|посчитать|калькулятор|ии|чат','beseda-1':'установить|добавить бота|позвать бота|позвать эля|добавить|поставить|пригласить|подключить','admin-15':'не работает|не отвечает|бот не отвечает|бот молчит|молчит|права','admin-2':'перенести|переезд',
 'igra-6':'продать|купить|заработать|деньги','igra-7':'азарт|кости','igra-10':'скучно|мирно|спокойно|отдохнуть','igra-8':'с другом|подруга','igra-2':'стать сильнее|прокачать|прокачка',
 'beseda-4':'скучно|поиграть|развлечь|чем заняться','beseda-12':'отношения|жениться|пожениться|выйти замуж','beseda-8':'отношения','beseda-19':'гадание|шутки',
 'admin-3':'ругается|нарушитель|наказать','admin-6':'спам|мат|реклама|боты|ссылки','admin-7':'модератор|назначить|ранги|права','admin-5':'удалить|выгнать'}
# --- части книги: глава = картинка, имя, подпись для входа сверху и номера разделов. Номера не меняем: на igra-3 и admin-6 ведут ссылки из бота
GLAVY={'igra':[('Первый день и рост','loc_1','с чего начать и как стать сильнее',(1,2)),('Походы и битвы','raskol','враги, боссы и новый берег',(3,4)),('Хозяйство и деньги','market','дом, лавки, таверна, своё дело',(5,6,7,10)),('Друзья и гильдии','gl-guild','свои люди и общий замок',(8,9)),('Без боёв и праздник','gl-fishing','сад, сага, ярмарка, настройки',(11,12))],
 'beseda':[('Позвать Эля','el-zovet','как подключить и обращаться',(1,2,3)),('Играть вместе','gl-tavern','набег, крокодил, марафон',(4,5,17,23)),('Люди и пары','obnyat','РП, репутация, брак, анкеты',(6,7,8,13,9,14,22)),('Болтать и шутить','koster-telefon','нейросеть, сцена, гадания',(25,16,18,19,20,15)),('Дела беседы','quests','напоминания, казна, артель',(10,21,11,12,24,26))],
 'admin':[('Начать и переехать','side_0','первая настройка, другой бот',(1,2)),('Навести порядок','guard','мут, варн, кик, чистка',(16,3,4,5)),('Закрыть от спама','boss_fallen','ссылки, мат, капча, антирейд',(6,)),('Собрать команду','sides','ранги, роли, награды',(7,8,14)),('Настроить под себя','forge','ответы, расписание, запреты',(9,12,13,10,11,15))]}
# самые нужные слова: что показать первым, до разделов. Описания берём из текста книги, здесь только короткие замены
NUZHNYE={'igra':[('поход','выйти на врагов'),('сумка','вещи героя'),('зелье','подлечиться'),('дар','подарок дня'),('герой','карточка и номер'),('сегодня',''),('лавка',''),('меню','вернуть кнопки')],
 'beseda':[('набег','враг на всех'),('крокодил','объяснить слово'),('стата','ваша карточка'),('рп обнять','ответом'),('брак','ответом'),('викторина',''),('мой др 12.05','Эль поздравит'),('команды','весь список')],
 'admin':[('мут 30м флуд','молчать полчаса'),('варн','предупредить'),('кик','исключить'),('бан 3д','закрыть вход'),('чистка 20','убрать сообщения'),('антиссылки вкл',''),('настройки','всё кнопками'),('ранг 2','модератор')]}
PRIMERY={'igra':('продать вещь','нет энергии','скучно'),'beseda':('напомнить','день рождения','скучно'),'admin':('выгнать','убрать мат','не работает')}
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
    d=re.sub(r'^ответом[,:] ','ответом на сообщение: ',E(d)).replace(' - ',' это '); s=[w for c in cs for m in(TOCHNO,PRIMER) for w in m.get((f,c),[])]+[w for c in cs for w in ISHCHUT.get(c,'').split('|') if w]
    a=f' data-s="{E("|".join(s))}"' if s else ''; one=lambda c:f'<li data-qa="row"{a}>'+cmd(c,f'<span>{d}</span>',cl='dl' if len(c)>17 else '')+K.podr(f,c)+'</li>'
    if len(cs)==1 or len(cs)==2 and sum(map(len,cs))>24: return ''.join(map(one,cs))
    return f'<li class="mn" data-qa="row"{a}><div>{"".join(map(cmd,cs))}</div><span>{d}</span>{K.podr(f,cs[0])}</li>'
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

lenty=chasti=vkladki=''
for f,k,imya,_,podskazka in KN:
    T=open(H+f+'.txt',encoding='utf-8').read().strip().split('\n\n',1); parts=re.split(r'\n\n([А-ЯЁ][А-ЯЁ ,\-?]{2,})\n\n','\n\n'+T[1]+'\n')
    vstup=''.join(f'<p>{E(l)}</p>' for l in parts[0].split('\n') if l.strip()); R=[]
    for i in range(1,len(parts),2):
        h=parts[i].strip(); t=re.sub(r'\bэль\b','Эль',(h[0]+h[1:].lower()).replace('Рп-','РП-')); sid=f'{k}-{i//2+1}'; ol,ul,zam=telo(parts[i+1],f); s=''
        if ol: s+=f'<div class="spisok">{shagi(ol)}</div>'
        if ul: s+=spisok(ul)
        if zam: s+=f'<div class="zametka">{zam}</div>'
        if t=='Разговор с нейросетью': v,_,po=zam.partition('</p>'); s=f'<div class="zametka">{v}</p></div><div class="spisok">{shagi(ol)}</div><div class="zametka">{po}</div>' # вступление раньше шагов
        if i==1: s+=f'<div class="zametka">{vstup}</div>'
        if h=='РП-ДЕЙСТВИЯ': s=s.replace('<p>Своё действие тоже можно сделать:</p>','').replace('Все действия по разделам лежат на странице «РП-действия».','')+dalshe('rp.html','Все РП-действия')
        if sid=='beseda-1': s+=dalshe('statya.html#r4','Подробнее, по шагам')
        R.append((sid,t,s))
    li=''; OP={c:d for cs,d in stroki(f) for c in cs}
    for m,sl in((TOCHNO,'то же, что'),(PRIMER,'пишите так:')):
        for(ff,c),ws in m.items():
            if ff==f: li+=f'<li class="mn" data-qa="row"><div>{"".join(map(cmd,ws))}</div><span>{sl} «{E(c)}»{": "+E(re.sub(r"^ответом[,:] ","ответом на сообщение: ",OP[c])) if c in OP else ""}</span></li>'
    R.append((k+'-slova','Другие слова','<div class="zametka nad"><p>Одно и то же можно назвать по-разному. Вот слова, которые бот тоже понимает.</p></div>'+spisok(li)))
    po={int(i.split('-')[1]):(i,t,x) for i,t,x in R[:-1]}; assert sorted(n for *_,a in GLAVY[k] for n in a)==sorted(po),k+': раздел потерялся в GLAVY'
    opis={c:d for cs,d in stroki(f) for c in cs}
    for c,_ in NUZHNYE[k]: assert c in opis,f'{k}: нет команды «{c}»'
    vazhno=''.join(f'<li data-qa="row">{cmd(c,f"<span>{E(d or opis[c])}</span>")}</li>' for c,d in NUZHNYE[k])
    raz=lambda i,t,x:f'<section class="razdel" id="{i}" data-kniga="{k}" data-imya="{E(t)}"'+(f' data-s="{RAZDEL_SLOVA[i]}"' if i in RAZDEL_SLOVA else '')+f'><h3 class="lenta">{E(t)}</h3>{x}</section>'
    temy=glavy=og_=''
    for n,(im,kart,pod,nom) in enumerate(GLAVY[k],1):
        g=f'{k}-g{n}'; kn_=''.join(raz(*po[x]) for x in nom)
        temy+=f'<li><a href="#{g}">{mal(kart,O)}<span><b>{im}</b>{pod}</span></a></li>'
        glavy+=f'<div class="glava" id="{g}"><div class="glava-verh">{mal(kart,O)}<h2>{im}</h2></div>{kn_}</div>'
        og_+=f'<p>{im}</p>'+''.join(f'<a href="#{po[x][0]}">{E(po[x][1])}</a>' for x in nom)
    glavy+=f'<div class="glava posl">{raz(*R[-1])}</div>'; og_+=f'<p>Ещё</p><a href="#{R[-1][0]}">{R[-1][1]}</a>'
    vhod=f'''<section class="vhod" data-kniga="{k}" aria-label="{imya}: самое нужное"><p class="kak">{podskazka}</p><ul class="vazhno cmds">{vazhno}</ul>
<p class="primery">Не знаете слова? Спросите своими: {' '.join(f'<button type="button" data-ishchi="{x}">{x}</button>' for x in PRIMERY[k])}</p><ul class="temy">{temy}</ul></section>'''
    vkladki+=f'<a href="#{k}" data-qa="tab" data-k="{k}">{imya}</a>'
    lenty+=f'<nav class="razdely" data-dlya="{k}" aria-label="Разделы: {imya}">'+og_+'</nav>'
    chasti+=f'<div class="chast" id="{k}"><p class="chast-imya">{imya}</p>{vhod}{glavy}</div>'
def golova(h,p,k): return f'<div class="golova" data-qa="hero"><div class="art">{img(k,O,lazy=False,dop=" fetchpriority=high")}</div><h1>{h}</h1><p>{p}</p></div>'
t='Книга Летописца: все команды бота'; d='Все слова, которые понимает бот «Хроники Эльтара», с поиском. Нажмите на команду, и она скопируется.'
p=stranitsa(head(t,d,'kniga.html',og('svitok',O),CSS),'p-kn','kniga','gaid',golova('Книга Летописца','Нажмите на слово, и оно скопируется. Удобнее книжкой? <a href="knizhki.html">Есть в PDF</a>','svitok')+f'''<main class="k" id="glavnoe" tabindex="-1"><div class="verh">{poisk("Что вы хотите сделать?")}<nav class="knigi bez-poiska" aria-label="Части книги">{vkladki}</nav></div>
<p class="kak vo-vremya">В личке просто слово, в беседе через черту: <b>/мут</b></p><div class="bok bez-poiska">{lenty}</div><div class="telo">{chasti}</div>{itogi("Такого слова в книге нет. Попробуйте короче или другими словами. А ещё можно написать боту «помощь», он подскажет.")}</main>''',JS)
open(O+'kniga.html','w',encoding='utf-8').write(p); print('книга',len(p)//1024,'КБ, команд',p.count('data-qa="cmd"'))

# --- страница РП-действий
MAT='[её]б(?:а|у|ну)|ху[йеяё]|пизд|бля' # в поиске есть, на открытой странице не показываем
def deys(a,vz=False):
    e,w,*o=a; s=f' data-s="{E("|".join(o))}"' if o else ''; v=[x for x in o if not re.search(MAT,x)]
    return f'<li data-qa="row"{s}><button class="cmd" type="button" data-qa="cmd" data-cmd="рп {E(w)}"><i aria-hidden="true">{e}</i><b>{E(w)}</b></button><span>{E(chto(w,vz))}</span><a class="podr" href="rp/{K.rpurl(w,vz)}.html" aria-label="Подробнее: {E(w)}"></a></li>'
RP=[(f'rp-{k+1}',re.sub(r'^\S+ ','',g['title']),g['acts']) for k,g in enumerate(W['rp'])]
vsego=sum(len(a) for *_,a in RP)+len(W['hot'])
# фразы бота берём из его же словаря: @ кто делает, # кого, #g чей, #d кому, #i с кем
FRAZY={}; GOR={} # GOR: раздел для взрослых, там те же слова значат другое
for f in ('rptext','rptext2','rptext3','rptext4'):
    kuda=FRAZY
    for l in open(H+f'../../supabase/functions/eltar/{f}.ts',encoding='utf-8'):
        if l.startswith('export const'): kuda=GOR if 'HOT' in l or 'RUDE' in l else FRAZY
        a=l.strip().rstrip('`],').split('|')
        if len(a)>2 and '@' in a[2]: kuda.setdefault(a[0].split('/')[0],[f'{a[1]} {x}' for x in sorted(a[2:],key=lambda x:'#' not in x) if '#' in x or kuda is GOR or not any('#' in y for y in a[2:])])
RINA={'@':'Рина','#':'Рину','#g':'Рины','#d':'Рине','#i':'Риной','#p':'Рине'}; TIHON={'@':'Тихон','#':'Тихона','#g':'Тихона','#d':'Тихону','#i':'Тихоном','#p':'Тихоне'}
MARTA={'@':'Марта','#':'Марту','#g':'Марты','#d':'Марте','#i':'Мартой','#p':'Марте'}; BORN={'@':'Борн','#':'Борна','#g':'Борна','#d':'Борну','#i':'Борном','#p':'Борне'}
def chto(w,vz):
    """пояснение к действию: что напишет бот. Берём первую фразу, которая помещается в две строки"""
    L=[x.split(' ',1)[1] for x in (GOR if vz else FRAZY)[w]]; L=[x for x in L if not re.search(MAT+'|класс',x)]
    x=next((x for x in L if len(x)<78),L[0]); return fraza(x,*((MARTA,BORN) if vz else (RINA,TIHON)))
def fraza(t,kto=RINA,kogo=TIHON): return re.sub(r'@|#[gdip]?(?![a-z])',lambda m:(kto if m[0]=='@' else kogo)[m[0]],t)
# раздел: картинка и какой фразой его представить
RP_VID=[('obnyat','обнять',1),('gl-tavern','мандарин',0),('gl-loc-14','букет',1),('pet_porter','кусь',1),('arena','тапок',0),('koster-telefon','дать пять',0),('gl-home','кино',0),('warfight','дракон',0),('alch','огненный шар',0),('pet_fox','снежок',0)]
def vid(n):
    k,w,m=RP_VID[n]; return mal(k,O,480),f'<p class="repl">{E(fraza(FRAZY[w][m]))}</p>'
R=[(i,t,len(a),spisok(''.join(map(deys,a)),'deys'),*vid(n)) for n,(i,t,a) in enumerate(RP)]
R.append(('rp-18','Для взрослых',len(W['hot']),'<div class="ask zametka nad"><p>Здесь пошлые шутки. Открывайте, только если вам есть 18.</p><button class="kn v" id="adult" data-qa="adult" type="button">Мне есть 18, показать</button><noscript><p>Список откроется, если включить в браузере JavaScript.</p></noscript></div><p class="knizhka18" hidden><a class="dal" href="chitat.html?k=rp-18">Читать книжку 18+</a></p>'+spisok(''.join((deys(a,True) for a in W['hot'])),'deys',' data-qa="adult-list" tabindex="-1" hidden'),mal('rp-18',O,480),'<p class="repl">Летописец видел многое, но тут отвернулся</p>'))
own=[('рп создать подкинуть = (кто) подкидывает (кого) до потолка','вместо (кто) бот поставит вас, вместо (кого) того, кому вы ответили'),('рп свои','что уже придумала ваша беседа'),('рп удалить подкинуть','убрать своё'),('рп найти торт','поиск действий прямо в беседе'),('рп случайно','что выпадет'),('рп топ','чем беседа жила на этой неделе'),('рп мои','ваши любимые и последние'),('рп счёт','ответом: сколько раз вы друг друга обнимали и кусали'),('рп жалоба подкинуть','пожаловаться на чужое'),('рп 18 без меня','не участвовать во взрослых шутках'),('рп 18 выкл','для админа: убрать взрослый раздел из беседы'),('рп создавать всем','для админа: свои действия смогут делать все')]
R.append(('rp-own','Свои действия и настройки',0,'<div class="zametka nad"><p>Нет нужного? Придумайте сами.</p></div>'+spisok(''.join(ryad([c],x,'') for c,x in own)),mal('el-pero',O,480),''))
EMO={a[1]:a[0] for *_,l in RP for a in l}
def proba(w):
    f=[[fraza(x),'↩ '+fraza(x,TIHON,RINA)] for x in FRAZY[w]]
    return f'<li data-qa="row"><button class="cmd" type="button" data-qa="cmd" data-cmd="рп {E(w)}" data-f="{E(json.dumps(f,ensure_ascii=False))}"><i aria-hidden="true">{EMO[w]}</i><b>{E(w)}</b></button></li>'
PERVYE=('обнять','торт','кусь','снежок','букет','дракон','корона','тапок','пледик','дать пять','какао','гирлянда')
o=fraza(FRAZY['обнять'][0]); kartinka('gl-el',O)
vhod=f'''<section class="vhod proba" data-kniga="rp"><div class="proba-t"><h2>Ответьте на сообщение одним словом</h2><p class="kak">Нажмите на слово: оно скопируется, а в переписке видно, что напишет Эль.</p><ul class="deys vazhno">{"".join(map(proba,PERVYE))}</ul></div>
<div class="chat" id="proba"><div class="chat-verh"><img src="img/gl-el.webp" width="112" height="112" alt=""><p><b>Застава у реки</b><small>беседа ВКонтакте</small></p></div><div class="perepiska" aria-live="polite"><p class="msg"><b>Тихон</b>Сдал экзамен. Не спрашивайте как</p>
<p class="msg ya"><q><b>Тихон</b>Сдал экзамен. Не спрашивайте как</q><span data-slovo>обнять</span></p><div class="msg el"><b>Эль</b><p data-otvet>{E(o)}</p><div class="klav"><button type="button" class="k zel" data-hod="1"><i data-emo>🤗</i> В ответ</button><button type="button" class="k" data-hod="0">💨 Увернуться</button></div></div></div>
<p class="chat-niz">Две кнопки под ответом может нажать только тот, кому он достался.<span class="tolko-js"> Попробуйте за Тихона.</span></p></div></section>'''
kratko=lambda t:t.replace(' и настройки','')
lenty='<nav class="razdely" data-dlya="rp" aria-label="Разделы">'+''.join(f'<a href="#{i}">{E(kratko(t))}</a>' for i,t,*_ in R)+'</nav>'
chasti=f'<div class="chast" id="rp">{vhod}'+''.join(f'<section class="razdel{" s-art" if a else ""}" id="{i}" data-kniga="rp" data-imya="{E(t)}">{f"<div class=raz-art>{a}</div>" if a else ""}<h2 class="lenta">{E(t)}{f" <small>{n}</small>" if n else ""}</h2>{p}{s}</section>' for i,t,n,s,a,p in R)+'</div>'
t='РП-действия для беседы ВКонтакте'; n=plural(vsego,'действие','действия','действий'); d=f'Обнять, угостить, укусить, вызвать на поединок: {n} бота для бесед ВКонтакте с поиском.'
p=stranitsa(head(t,d,'rp.html',og('obnyat',O),CSS),'p-kn p-rp','rp','rp',golova('РП-действия',f'{n}. Под каждым словом видно, что напишет бот.','obnyat')+f'''<main class="k" id="glavnoe" tabindex="-1"><div class="verh">{poisk("Найти: торт, кусь, меч")}</div>
<div class="bok bez-poiska">{lenty}</div><div class="telo">{chasti}</div>{itogi("Такого действия нет. Зато его можно создать: в беседе напишите «рп создать».")}</main>''',JS+skript('rp'),' data-gde="rp"')
open(O+'rp.html','w',encoding='utf-8').write(p); print('рп',len(p)//1024,'КБ, действий',vsego)

# --- своя страница у каждой команды и каждого действия
K.obshchie(O); K.komandy(O,og); K.rp_stranitsy(O,og,RP,W['hot'],FRAZY,GOR,fraza,MAT+'|класс',((RINA,TIHON),(MARTA,BORN)))
