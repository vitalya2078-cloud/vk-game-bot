"""Книжки в PDF: одна большая и шесть отдельных. Запуск: python3 docs/gaid/knizhki/sobrat.py [что собрать ...]
Тексты берутся из тех же файлов, что и страницы сайта: ../1-igra.txt, ../2-beseda.txt, ../3-admin.txt,
../ustanovka/text.md, ../teksty/nachalo.md, ../statya/text.md, ../slova.json. Поправили их - соберите книжки заново.
Нужны node с playwright и pymupdf. Готовое кладётся рядом: *.pdf и polka.json, обложки в ../risunki/kn-*.webp. На сайт их ставит ../polka.py."""
import html,io,json,os,re,subprocess,sys,tempfile
import pymupdf
from PIL import Image,ImageFilter
H=os.path.dirname(os.path.abspath(__file__))+'/'; G=H+'../'; K=G+'../../'
E=lambda s:html.escape(s,quote=False)
W_,H_=105,170  # мм: карманная книжка, на телефоне читается без увеличения
T=tempfile.mkdtemp()+'/'
R=lambda f:open(G+f,encoding='utf-8').read()
BOT,GR,SAIT='https://vk.me/eltarhroniks','https://vk.com/eltarhroniks','https://eltar.gitverse.site/'

# ---------- картинки
def kart(n,w,h,cx=.5,cy=.5,q=84):
    f=T+f'{n}-{w}x{h}-{cx}-{cy}.jpg'
    if not os.path.exists(f):
        a=Image.open(G+f'risunki/{n}.webp').convert('RGB'); k=min(a.width/w,a.height/h); cw,ch=w*k,h*k
        x,y=(a.width-cw)*cx,(a.height-ch)*cy
        a.crop((round(x),round(y),round(x+cw),round(y+ch))).resize((w,h),Image.LANCZOS).save(f,quality=q,optimize=True)
    return 'file://'+f
def obl_kart(n,x0,x1,dy=0):
    """Обложка: полоса картинки от x0 до x1 (доли ширины) встаёт во всю ширину страницы, герои целиком. Ниже картинка уходит в тёмный фон."""
    f=T+f'obl-{n}-{x0}-{x1}-{dy}.jpg'
    if not os.path.exists(f):
        a=Image.open(G+f'risunki/{n}.webp').convert('RGB'); a=a.crop((round(a.width*x0),0,round(a.width*x1),a.height)); h=round(a.height*1200/a.width); a=a.resize((1200,h),Image.LANCZOS)
        c=Image.new('RGB',(1200,1943),(9,12,32))
        if dy: c.paste(a.crop((0,0,1200,dy)).transpose(Image.FLIP_TOP_BOTTOM).filter(ImageFilter.GaussianBlur(14)),(0,0))
        m=Image.new('L',(1,h)); m.putdata([255 if y<h*.66 else round(255*(1-(y-h*.66)/(h*.34))**1.4) for y in range(h)]); c.paste(a,(0,dy),m.resize((1200,h))); c.save(f,quality=86,optimize=True)
    return 'file://'+f
polosa=lambda n,cx=.5,cy=.45:f'<div class="polosa"><img src="{kart(n,900,450,cx,cy)}" alt=""></div>'
def pergament():
    """Бумага под текстом: тёплый тон, волокна, края темнее. Одна на все страницы, поэтому почти ничего не весит."""
    w,h=525,850
    pyl=Image.effect_noise((w,h),26).filter(ImageFilter.GaussianBlur(1.1)); pyat=Image.effect_noise((w//22,h//22),70).resize((w,h),Image.BICUBIC).filter(ImageFilter.GaussianBlur(14))
    b=Image.new('RGB',(w,h)); px=b.load(); a,c=pyl.load(),pyat.load()
    for y in range(h):
        for x in range(w):
            d=min(x,w-x,y,h-y)/70; t=0 if d>1 else (1-d)**2
            s=(a[x,y]-128)*.28+(c[x,y]-128)*.10
            px[x,y]=tuple(max(0,min(255,round(v+s-t*z))) for v,z in ((247,26),(237,34),(214,46)))
    b.save(T+'bumaga.jpg',quality=80)

# ---------- разметка
VET='<svg class="vet" viewBox="0 0 200 14" aria-hidden="true"><path d="M4 7h70M126 7h70" stroke="#a9813b" stroke-width="1"/><path d="M100 1l6 6-6 6-6-6z" fill="#a9813b"/><path d="M86 4l3 3-3 3-3-3zM114 4l3 3-3 3-3-3z" fill="none" stroke="#a9813b"/></svg>'
def inl(s):
    s=re.sub(r'\b(с|со|от|до|за|на|в|из|и|к|у|о|не|по) (?=[\wё«])','\\1\u00a0',s); s=re.sub(r'(\d+) (?=уров|сообщ|минут|час|дн|секунд|знак|золот|победы|побед)','\\1\u00a0',s)
    s=re.sub(r'((?<=«)[^\w\s«]{1,3}|❗) (?=\w)','\\1\u00a0',s)
    s=E(s); s=re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',s); s=re.sub(r'`(.+?)`',r'<b>\1</b>',s)
    s=re.sub(r'https://([\w./#?=-]*[\w/])',lambda m:f'<a href="https://{m[1]}">{m[1]}</a>',s)
    return re.sub(r'(?<![/\w])(vk\.me/eltarhroniks|eltar\.gitverse\.site)(?![\w/]|</a>)',r'<a href="https://\1">\1</a>',s)
def kom(a,b):
    b=b.replace(' - ',': ')
    return f'<div class="kom"><b>{inl(a).replace("<b>","").replace("</b>","")}</b><span>{inl(b[:1].upper()+b[1:])}</span></div>'
class Glava:
    """Заголовок главы и её тело."""
    def __init__(s,t,b='',pic=None): s.t,s.b,s.pic=t,b,pic
def telo(lines):
    """Строки команд, списки и абзацы -> html."""
    o=[];ul=None
    def zak():
        nonlocal ul
        if ul: o.append(f'</{ul}>'); ul=None
    for l in lines:
        l=l.strip()
        if not l or l=='+++' or l.startswith(('!','Кнопка: ','Дизайнеру')): 
            if not l: zak()
            continue
        if m:=re.match(r'(\d+)\. (.*)',l):
            if ul!='ol': zak(); o.append(f'<ol start="{m[1]}">' if m[1]!='1' else '<ol>'); ul='ol'
            o.append(f'<li><p>{inl(m[2])}</p></li>'); continue
        if l.startswith('- - '): zak(); o.append(kom('-',l[4:])); continue
        if l.startswith('- '):
            x=l[2:]; z=re.match(r'\*\*(.+?)\*\*( ответом)?: (.+)$',x) or re.match(r'\*\*(.+?):\*\* ()(.+)$',x)
            if z: zak(); o.append(kom(z[1]+(z[2] or ''),z[3])); continue
            if ul!='ul': zak(); o.append('<ul>'); ul='ul'
            o.append(f'<li><p>{inl(x)}</p></li>'); continue
        zak()
        if l.startswith('### '): o.append(f'<h3>{E(l[4:])}</h3>')
        elif l.startswith('> '): o.append(f'<aside>{inl(l[2:])}</aside>')
        elif re.fullmatch(r'\*\*[^*]+\*\*',l): o.append(f'<h4>{E(l[2:-2])}</h4>')
        elif ' - ' in l and not l.startswith('**') and len(l.split(' - ')[0])<90: a,b=l.split(' - ',1); o.append(kom(a,b))
        elif re.match('рп создать .+=',l): o.append(f'<p><b>{inl(l)}</b></p>')
        else: o.append(f'<p>{inl(l.replace(" - ",": "))}</p>')
    zak(); return ''.join(o)
def iz_txt(f,pics,lishnie=()):
    """Файл книги команд: заголовки глав ЗАГЛАВНЫМИ."""
    gl=[Glava('',[])]
    for l in R(f).split('\n')[1:]:
        if re.fullmatch(r'[А-ЯЁ][А-ЯЁ0-9 ,?+-]{3,}',l.strip()): t=l.strip(); gl.append(Glava(re.sub('^Рп','РП',t[0]+t[1:].lower()).replace(' эль',' Эль'),[]))
        else: gl[-1].b.append(l)
    for g in gl: g.b=telo(g.b); g.pic=pics.get(g.t)
    nado=set(pics)-{g.t for g in gl}; assert not nado,f'{f}: нет глав {nado}'
    return [g for g in gl if g.t not in lishnie]
def iz_md(f,pics,tolko=None,krome=()):
    gl=[Glava('',[])]
    for l in R(f).split('\n')[1:]:
        if l.startswith('## '): gl.append(Glava(l[3:],[]))
        else: gl[-1].b.append(l)
    for g in gl: g.b=telo(g.b); g.pic=pics.get(g.t)
    if tolko: gl=[next(g for g in gl if g.t==t) for t in tolko]
    return [g for g in gl if g.t not in krome and (g.b or g.t)]

# ---------- части
def putgeroya():
    n=iz_md('teksty/nachalo.md',{'Первые шаги':('mr-zem1',.5,.5),'Как устроен бой':('gl-berserk',.6,0)},['Первые шаги','Как устроен бой','Первый день','Что откроется дальше','Если застряли','Частые вопросы'])
    k=re.search(r'### Кого выбрать\n(.*?)\n### ',R('statya/text.md'),re.S)[1]
    lic=dict(Воин='warrior',Маг='mage',Следопыт='ranger',Паладин='paladin',Разбойник='rogue',Некромант='necro',Друид='druid',Берсерк='berserk')
    kl=''.join(f'<div class="klass"><img src="{kart("gl-"+lic[a]+"-lico",150,150)}" alt=""><p><b>{a}</b>{E(b[:1].upper()+b[1:])}</p></div>' for a,b in re.findall(r'\*\*(.+?)\*\* (.+)',k)); assert kl.count('klass')==8
    n.insert(1,Glava('Кого выбрать','<p>Классов восемь. Нажмите на любой в боте, и откроется его карточка.</p>'+kl))
    c=iz_txt('1-igra.txt',{'Первый день':None,'Развитие героя':('gl-mage',.5,.15),'Приключения':('mr-zem2',.5,.5),'Новый берег':('mr-zem7',.5,.5),'Хозяйство и дороги':('gl-home',.5,.5),'Золото и лавки':('bs-rynok',.5,.5),'Таверна':('gl-tavern',.5,.6),'Друзья':('gl-otryad',.6,.55),'Гильдии':('gl-guild',.5,.5),'Без боёв':('gl-fishing',.5,.4),'Праздник, пропуск и прочее':('gl-chasohvat',.5,.3)})
    vst=c.pop(0).b
    c[0].t='Команды первого дня'; c[0].b=vst+c[0].b
    return n+c
def ustanovka():
    gl=iz_md('ustanovka/text.md',{'Шаг 1. Добавить бота в беседу':('gl-loc-14',.5,.5),'Защита от спама':('mr-boss-fallen',.6,0),'Игры, РП и активность':('gl-tavern',.5,.6),'Если бесед несколько':('mr-karta',.5,.5)})
    gl[1].b=gl[1].b.split('<h3>Что есть в гайде')[0]; return gl  # содержание уже есть в начале
def beseda():
    return iz_txt('2-beseda.txt',{'Игры на всех':('gl-raid-colossus',.5,.05),'Игры для героев':('gl-raid-wyrm',.5,.4),'Репутация и актив':('gl-guild',.5,.4),'Пары и семья':('mr-sad',.5,.75),'Картинки и музыка':('gl-tavern',.5,.6),'Полезное':('bs-doska',.5,.35),'Союз и другие беседы':('mr-karta',.5,.5)},('Шутка 18+',))  # 18+ в книжки не берём
def admin():
    return iz_txt('3-admin.txt',{'Наказания':('mr-boss-lord',.5,0),'Защита':('mr-boss-fallen',.6,0),'Помощники':('gl-paladin',.5,.1),'Казна и союз':('bs-rynok',.5,.5)})
def rp():
    t=R('2-beseda.txt'); a=t.index('РП-ДЕЙСТВИЯ\n')+len('РП-ДЕЙСТВИЯ\n')
    kak=re.split(r'\n(?=[А-ЯЁ][А-ЯЁ ,-]{4,}\n)',t[a:])[0]
    g=[Glava('Как это работает',telo(kak.split('\n'))+'<aside>Раздел 18+ живёт отдельно и в эту книжку не вошёл. Админ закрывает его словами «Эль, рп 18 выкл».</aside>')]
    pics=['mr-zem1','gl-tavern','mr-sad',None,'gl-berserk',None,'gl-home','gl-raid-wyrm','gl-mage','mr-zem6']
    for s,p in zip(json.loads(R('slova.json'))['rp'],pics):
        t=s.get('title') or s['t']; z=re.sub(r'^\S+ ','',t)
        g.append(Glava(z,'<div class="rp">'+''.join(f'<p><i>{x[0]}</i>{E(x[1])}</p>' for x in s['acts'])+'</div>',(p,.5,.4) if p else None))
    return g
CHASTI=[
 dict(id='igra',f='put-geroya',t='Путь героя',s='Как начать, как драться и все команды игры',vv='Первый герой создаётся за пару минут, и всё это прямо в сообщениях ВКонтакте.',pic=('gl-warrior',.1,.94),gl=putgeroya),
 dict(id='ustanovka',f='kak-postavit-elya',t='Эль у\u00a0ваших ворот',s='Как поставить бота в беседу и настроить',vv='От пустой беседы до готовой, по шагам. Хватит телефона.',pic=('gl-guild',.14,.9),gl=ustanovka),
 dict(id='beseda',f='komandy-besedy',t='Жизнь беседы',s='Команды для всех участников',vv='Игры, подарки, анкеты и полезные мелочи. Герой для этого не нужен.',pic=('gl-loc-14',.4,1),gl=beseda),
 dict(id='admin',f='komandy-admina',t='Щит и\u00a0порядок',s='Команды для админов и модераторов',vv='Наказания, защита, помощники и всё, что держит беседу в порядке.',pic=('gl-paladin',.11,.98),gl=admin),
 dict(id='rp',f='rp-deystviya',t='РП-действия',s='Больше шестисот действий по разделам',vv='Ответьте на сообщение словом «обнять», и Эль опишет, как это было.',pic=('gl-tavern',.3,1),gl=rp),
]
def vzr():
    t=R('2-beseda.txt'); sh=re.split(r'\n(?=[А-ЯЁ][А-ЯЁ ,-]{4,}\n)',t[t.index('ШУТКА 18+\n')+10:])[0].split('\n')
    kak=[l for l in t.split('\n') if re.match('рп 18',l)]
    h=json.loads(R('slova.json'))['hot']; assert not [x[1] for x in h if re.search('[её]б(?:а|у|ну)|ху[йеяё]|пизд|бля',x[1])]
    sp=lambda a:'<div class="rp">'+''.join(f'<p><i>{x[0]}</i>{E(x[1])}</p>' for x in a)+'</div>'
    ch=lambda s,p=None:next(i for i,x in enumerate(h) if x[1]==s)
    g=[Glava('Прежде чем открыть','<p>Эта книжка только для взрослых. Если вам нет восемнадцати, закройте её: в Эльтаре хватает других страниц.</p><p>Здесь слова для шуток в беседе. Бот отвечает на них намёком и усмешкой, без грубостей и без картинок.</p><aside>Шутят вдвоём. Человек не смеётся? Значит, хватит. Отказаться от таких шуток о себе можно одной командой, она ниже.</aside>'),
     Glava('Как это работает',telo(['Ответьте на сообщение человека и напишите «рп» и слово из списка: «рп обнять сзади».','']+kak+['Админ закрывает раздел словами «Эль, рп 18 выкл», открывает «Эль, рп 18 вкл».']))]
    kr=[('Намёки и объятия','раздеть',('gl-tavern',.5,.6)),('Игры для двоих','обыскать',None),('Шёпот и кружева','прикусить губу',('mr-sad',.5,.75)),('Роли и места','госпожа',('gl-home',.5,.5)),('Поздний вечер','тискать',None),('Совсем взрослое','руку в трусики',None)]
    gr=[ch(b) for _,b,_ in kr]+[len(h)]; assert gr[0]==0 and gr==sorted(gr)
    g+=[Glava(n,sp(h[gr[i]:gr[i+1]]),p) for i,(n,_,p) in enumerate(kr)]
    return g+[Glava('Шуточные размеры',telo(sh))]
CHASTI18=dict(id='vzr',f='rp-18',t='За закрытой дверью',s='РП-действия 18+. Только для взрослых',pic=('rp-18',.22,.96),gl=vzr)
RIM=['I','II','III','IV','V']

# ---------- страницы
def ugly(c='#d9b45f'):
    u=f'<path d="M2 26V2h24M7 26V7h19" fill="none" stroke="{c}" stroke-width="1.1"/><path d="M12 12l5-5 5 5-5 5z" fill="{c}"/>'
    return ''.join(f'<svg class="ug u{i}" viewBox="0 0 28 28">{u}</svg>' for i in range(4))
def oblozhka(pic,nad,t,pod,knigi=''):
    return f'<section class="obl"><img src="{obl_kart(*pic)}" alt=""><div class="ram"></div>{ugly()}<div class="obl-n"><p class="obl-v">{nad}</p><p class="obl-t">{t}</p>{VET.replace("#a9813b","#d9b45f")}<p class="obl-p">{pod}</p>{knigi}</div></section>'
def chast_html(ch,nomer,celaya):
    gl=ch['gl'](); o=[]
    if celaya: gl=[g for g in gl if (ch['id'],g.t)!=('beseda','РП-действия')]  # в большой книге это пятая часть
    if celaya: o.append(f'<section class="obl otkr"><img src="{obl_kart(*ch["pic"])}" alt=""><div class="ram"></div>{ugly()}<div class="obl-n"><p class="nom">Часть {RIM[nomer]}</p><h1 id="{ch["id"]}">{E(ch["t"])}</h1>{VET.replace("#a9813b","#d9b45f")}<p class="obl-p">{E(ch["vv"])}</p></div></section>')
    o.append(f'<div class="tekst t-{ch["id"]}">')
    per=True
    for n,g in enumerate(gl):
        z=f'<h2 id="{ch["id"]}-{n}">{E(g.t)}</h2>{VET}' if g.t else ''
        b=g.b
        b=re.sub(r'(действия по\s?разделам лежат) на\sстранице «РП-действия»',r'\1 дальше' if ch['id']=='rp' else r'\1 в книжке «РП-действия»',b)
        if per: b=re.sub(r'^((?:<h3>.*?</h3>)?)<p>([А-ЯЁ])',r'\1<p class="bukv"><span>\2</span>',b,count=1); per='bukv' not in b
        o.append(f'<section class="gl{" sk" if g.pic else ""}{" pervaya" if n==0 else ""}">{polosa(*g.pic) if g.pic else ""}<div class="zag">{z}</div>{b}</section>')
    o.append('</div>'); return ''.join(o),[(f'{ch["id"]}-{n}',g.t) for n,g in enumerate(gl) if g.t]
PISMO='''<section class="gl pismo"><div class="zag"><h2 id="pismo">Слово Летописца</h2>%s</div>
<p class="bukv"><span>М</span>еня зовут Эль. Сто лет назад в столице Эльтара погас последний огонь, и с тех пор я записываю всё, что случилось после. Кто вышел в поход, кто построил дом, кто кого обнял у костра.</p>
<p>Эту книжку я собрал для вас, чтобы не искать нужное слово по разным углам. Читать её подряд не обязательно. Откройте содержание, нажмите на главу, и страница найдётся сама.</p>
<p>Если пришли за приключением, начните с первой части. Если хотите позвать меня в свою беседу, вам во вторую. Дальше лежат все слова, на которые я откликаюсь.</p>
<aside>Помните кусочек команды? Откройте поиск в программе, где читаете книжку, и наберите его.</aside>
<p>Как читать команды:</p>
<div class="kom"><b>сумка</b><span>Жирным стоит то, что пишут боту. Дальше сказано, что будет.</span></div>
<div class="kom"><b>дружить 12</b><span>Числа и имена в примерах замените на свои.</span></div>
<div class="kom"><b>мут 30м флуд</b><span>«Ответом» значит так: нажмите на сообщение человека, выберите «Ответить» и напишите команду.</span></div>
<p>В беседе начинайте с имени, «Эль, стата», или с черты, «/стата». В личных сообщениях хватит одного слова.</p>
<p class="podpis">Ваш Эль, летописец Эльтара</p></section>'''%VET
# ---------- титул, его оборот и выходные сведения
DATA,GOD='декабрь 2026 года','2026'  # поменять, когда выходит новое издание
ANNOT={
 'kniga-letopisca':'Полный сборник инструкций к игре «Хроники Эльтара» и боту Элю. Внутри путь героя с первого дня, установка бота в беседу, команды участников и админов, РП-действия.',
 'put-geroya':'Книжка для тех, кто играет. Как создать героя и выбрать класс, как устроен бой, что откроется дальше и какие слова понимает игра.',
 'kak-postavit-elya':'Книжка для хозяина беседы. Как добавить бота, выдать ему права, включить защиту, написать правила и приветствие. Всё можно сделать с телефона.',
 'komandy-besedy':'Книжка для участников беседы. Игры, подарки, анкеты, цитаты, напоминания и другие команды. Герой для них не нужен.',
 'komandy-admina':'Книжка для админов и модераторов. Предупреждения и муты, защита от спама, помощники, награды, расписания и союзы бесед.',
 'rp-deystviya':'Все РП-действия Эля по разделам, от объятий до шуточных поединков. Удобно листать, когда не знаете, чем ответить другу.',
 'rp-18':'Взрослые РП-действия и шуточные игры Эля. Книжка для бесед, где всем есть восемнадцать.'}
def titul(f,t,pod,vz):
    d='<p class="t18">18+</p>' if vz else ''
    return f'''<section class="tit"><p class="t-nad">Хроники Эльтара</p><div class="t-mid"><p class="t-t">{t}</p>{VET}<p class="t-p">{pod}</p></div><div class="t-niz">{d}<p>Записал Эль, летописец Эльтара</p><p class="t-god">{GOD}</p></div></section>
<section class="tit obor"><div class="annot"><p><b>{t}.</b> {ANNOT[f]}</p>{'<p><b>Только для взрослых. 18+</b></p>' if vz else ''}</div>
<div class="prav"><p>Бот растёт, поэтому слова, цены и уровни со временем меняются. Здесь всё так, как было на {DATA}. Если книжка и бот спорят, прав бот.</p><p>Книжку можно пересылать друзьям целиком. Она бесплатная, и продавать её нельзя.</p><p>Герои и земли Эльтара выдуманы. Совпадения с настоящими людьми случайны, даже если паладин очень похож на вашего соседа.</p><p>«ВКонтакте» принадлежит своим владельцам. Эту книжку выпустила группа игры, а не они.</p><p class="kopi">© «Хроники Эльтара», {GOD}</p></div></section>'''
def vyhod(t,vz,n):
    st=lambda a,b:f'<p><b>{a}</b><span>{b}</span></p>'
    return f'''<section class="tit vyh"><div class="v-sh"><p class="v-z">Выходные сведения</p>{VET}<p class="v-t">{t}</p><p>Инструкция к игре и боту</p></div><div class="v-sp">
{st('Составитель','Эль, он же Летописец')}{st('Картинки','из игры «Хроники Эльтара»')}{st('Издание',f'первое, {DATA}')}{st('Формат',f'{W_} × {H_} мм, страниц: {n}')}{st('Шрифты','Alegreya, Philosopher, Cormorant SC')}{st('Тираж','сколько раз скачаете')}{st('Возраст','18+') if vz else ''}</div>
<div class="v-n"><p>Нашли ошибку или команда не сработала? Напишите боту «позвать человека», поправим в следующем издании.</p><p>При подготовке книжки ни один дракон не пострадал.</p></div></section>'''
KONEC=f'''<section class="konec"><div class="ram"></div>{ugly()}<img class="el" src="{{el}}" alt=""><p class="obl-t">До встречи в&nbsp;Эльтаре</p>{VET.replace("#a9813b","#d9b45f")}
<p>Играть и настраивать:<br><a href="{BOT}">vk.me/eltarhroniks</a></p><p>Группа:<br><a href="{GR}">vk.com/eltarhroniks</a></p><p>Сайт и свежие команды:<br><a href="{SAIT}">eltar.gitverse.site</a></p><p class="melko">Свежая версия этой книжки всегда лежит на сайте.</p></section>'''
def shr(im,f,w='400',st='truetype',ur=''): return f"@font-face{{font-family:{im};src:url('file://{f}') format('{st}');font-weight:{w};{ur}}}"
SH=''.join(shr('Al',f'{G}shrifty/alegreya-{a}-{w}-normal.woff2',w,'woff2',u) for w in ('400','700') for a,u in (('latin',''),('cyrillic','unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116;')))+shr('Ph',K+'assets/fonts/Philosopher-Bold.ttf','700')+shr('Co',K+'assets/fonts/CormorantSC-Bold.ttf','700')
def css(ids):
    shapki=''.join(f'@page p{c["id"]}{{@top-center{{content:"{c["t"]}"}}}}.t-{c["id"]}{{page:p{c["id"]}}}' for c in CHASTI+[CHASTI18] if c['id'] in ids)
    return SH+f'''@page{{size:{W_}mm {H_}mm;margin:17mm 12mm 16mm;@top-center{{content:"Хроники Эльтара";font:700 8pt Ph;color:#8a6a34;letter-spacing:.06em}}@bottom-center{{content:counter(page);font:700 9pt Ph;color:#7a5a28}}}}
{shapki}@page tit{{@top-center{{content:none}}@bottom-center{{content:none}}}}@page pol{{margin:0;@top-center{{content:none}}@bottom-center{{content:none}}}}'''+'''
*{box-sizing:border-box;margin:0;padding:0}html{-webkit-print-color-adjust:exact}
body{font:400 11.6pt/1.36 Al,"Noto Color Emoji",serif;color:#2c1d10;font-variant-numeric:lining-nums;hyphens:manual}
a{color:#7a2318;text-decoration:none}
.obl,.konec{page:pol;position:relative;width:105mm;height:170mm;overflow:hidden;break-after:page;break-before:page;background:#0b1026;color:#f6e7c1;text-align:center}
.obl>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ram{position:absolute;inset:5mm;border:.35mm solid #c79b45}.ram:after{content:"";position:absolute;inset:1mm;border:.15mm solid #c79b45}
.ug{position:absolute;width:11mm;height:11mm}.u0{left:7.4mm;top:7.4mm}.u1{right:7.4mm;top:7.4mm;transform:scaleX(-1)}.u2{left:7.4mm;bottom:7.4mm;transform:scaleY(-1)}.u3{right:7.4mm;bottom:7.4mm;transform:scale(-1)}
.obl-v{font:700 13pt/1.1 Ph;color:#f1cf7a;letter-spacing:.05em;margin-bottom:3.4mm!important}
.obl-n{position:absolute;left:12mm;right:12mm;top:84mm;bottom:15mm;display:flex;flex-direction:column;justify-content:center}
.obl-t,.otkr h1{font:700 33pt/1 Co;color:#ffdf92}.otkr h1{font-size:32pt}.nom{font:700 12pt Ph;color:#f1cf7a;letter-spacing:.12em;margin-bottom:3mm}
.obl-p,.obl-t,.otkr h1{text-wrap:balance}.obl-p{font-size:12.4pt;line-height:1.3;color:#f6e7c1}.vet{display:block;height:3.6mm;width:52mm;margin:2.6mm auto 3.4mm}
.zag{break-after:avoid;break-inside:avoid;text-align:center}.gl{margin-top:9mm}.gl.pervaya{margin-top:0}
h2{font:700 19pt/1.08 Co;color:#5e1d14;text-wrap:balance}
h3{font:700 13pt/1.2 Ph;color:#6d2b17;margin:4.4mm 0 1.6mm;break-after:avoid}h4{font:700 11.8pt/1.25 Al;color:#5e1d14;margin:3.2mm 0 .6mm;break-after:avoid}
p{margin:0 0 2.2mm;orphans:2;widows:2}
.bukv span{float:left;font:700 37pt/.78 Co;color:#8c1f16;padding:1.2mm 1.6mm 0 0}
.polosa{position:relative;margin:0 0 4mm;border:.5mm solid #a9813b;padding:.7mm;break-after:avoid;break-inside:avoid}.polosa img{display:block;width:100%}
.kom{margin:0 0 2.1mm;padding-left:4mm;position:relative;break-inside:avoid}.kom:before{content:"";position:absolute;left:0;top:1.75mm;width:1.7mm;height:1.7mm;background:#b18a3e;transform:rotate(45deg)}
.kom>b{display:block;font:700 11.8pt/1.25 Al,"Noto Color Emoji";color:#7a2318}.kom span{display:block;line-height:1.28;color:#3a2817}
ol,ul{margin:0 0 2.6mm;list-style:none;counter-reset:n}li{position:relative;padding-left:7.4mm;margin-bottom:1.6mm;break-inside:avoid}li p{margin:0}ol>li{break-inside:auto}
ol>li:before{counter-increment:n;content:counter(n);position:absolute;left:0;top:.1mm;width:5.2mm;height:5.2mm;border-radius:50%;background:#6d2b17;color:#ffe6ac;font:700 9pt/5.2mm Ph;text-align:center}
ul>li{padding-left:4.6mm}ul>li:before{content:"";position:absolute;left:.4mm;top:1.75mm;width:1.7mm;height:1.7mm;background:#b18a3e;transform:rotate(45deg)}
aside{margin:3mm 0;padding:2.4mm 3.2mm;border-left:1mm solid #a9813b;background:rgba(169,129,59,.17);break-inside:avoid;line-height:1.3}
.klass{display:flex;gap:3mm;align-items:center;margin-bottom:2.6mm;break-inside:avoid}.klass img{width:14mm;height:14mm;border:.5mm solid #a9813b;border-radius:50%}.klass p{margin:0;line-height:1.25}.klass p>b{display:block;color:#7a2318}
.rp{columns:2;column-gap:5mm}.rp p{margin:0 0 1mm;padding-left:6.4mm;position:relative;line-height:1.22;break-inside:avoid;font-size:11pt}.rp i{position:absolute;left:0;font-style:normal}
.sod{break-before:page}.sod .c1{display:flex;align-items:baseline;gap:2mm;font:700 13pt/1.2 Ph;margin:3.6mm 0 1.2mm;color:#5e1d14;break-after:avoid}.sod .c1 u{flex:0 0 7.6mm;text-decoration:none;color:#a9813b}
.sod .c2{display:flex;align-items:baseline;gap:1.4mm;line-height:1.34;color:#2c1d10;font-size:11pt}.sod .c1 span:nth-of-type(1){flex:1}.sod.bol .c2{padding-left:9.6mm}.sod .toch{flex:1;border-bottom:.25mm dotted #a9813b}
.podpis{text-align:right;font:700 12pt Ph;color:#6d2b17;margin-top:4mm}
.tit{page:tit;break-before:page;break-after:page;height:136.5mm;display:flex;flex-direction:column;text-align:center;overflow:hidden}.tit p{margin:0}
.t-nad{font:700 11.5pt Ph;color:#8a6a34;letter-spacing:.08em}.t-mid{margin:auto 0}.t-t{font:700 31pt/1.02 Co;color:#5e1d14;text-wrap:balance}.t-p{font-size:12.4pt;line-height:1.3;text-wrap:balance}
.t-niz{font-size:11pt;color:#4a3420}.t18{font:700 15pt Ph;color:#8c1f16;margin-bottom:2mm!important}.t-god{font:700 11.5pt Ph;color:#8a6a34;margin-top:1.4mm!important}
.obor{text-align:left;justify-content:space-between;font-size:9.4pt;line-height:1.34;color:#4a3420}.annot{padding-top:4mm}.annot p+p{margin-top:2mm}.prav p{margin-bottom:1.8mm}.prav .kopi{margin:3.4mm 0 0;font-weight:700}
.v-n p{text-wrap:balance}.vyh{font-size:9.6pt;line-height:1.34;color:#4a3420;justify-content:center}.v-z{font:700 9.4pt Ph;color:#8a6a34;letter-spacing:.06em}.v-t{font:700 17pt/1.1 Co;color:#5e1d14;margin-bottom:1.4mm!important}
.v-sp{margin:7mm 0;border-top:.2mm solid #b8934e;border-bottom:.2mm solid #b8934e;padding:3mm 0}.v-sp p{display:grid;grid-template-columns:23mm 1fr;text-align:left;padding:.7mm 0}.v-sp b{color:#6d2b17}.v-n p+p{margin-top:2.4mm;font-style:normal;color:#7a5a28}
.konec{break-after:auto;padding:17mm 14mm 0;background:#0b1026}
.konec .el{width:38mm;height:38mm;border-radius:50%;border:.8mm solid #c79b45;object-fit:cover}.konec .obl-t{font-size:23pt;margin-top:6mm}.konec p{font-size:11.6pt;margin-bottom:2.4mm}.konec a{color:#ffdf92;font-weight:700}.konec .melko{font-size:9.6pt;color:#cdbb92;margin-top:4mm;padding:0 4mm}
'''
JS=T+'pech.cjs'
open(JS,'w').write('''const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage();await p.goto('file://'+process.argv[2]);await p.evaluate(()=>document.fonts.ready);
await p.pdf({path:process.argv[3],preferCSSPageSize:true,printBackground:true,outline:true,tagged:true});await b.close()})()''')
def pechat(h,f):
    open(T+'k.html','w',encoding='utf-8').write(h); subprocess.run(['node',JS,T+'k.html',f],check=True); return pymupdf.open(f)
def fon():
    pergament(); u=ugly('#a9813b')
    return pechat(f'<!doctype html><meta charset=utf-8><style>@page{{size:{W_}mm {H_}mm;margin:0}}*{{margin:0;box-sizing:border-box}}body{{position:relative;width:{W_}mm;height:{H_}mm;overflow:hidden}}img{{position:absolute;inset:0;width:100%;height:100%}}.r{{position:absolute;inset:5mm;border:.3mm solid #b8934e}}.ug{{position:absolute;width:8mm;height:8mm}}.u0{{left:6.4mm;top:6.4mm}}.u1{{right:6.4mm;top:6.4mm;transform:scaleX(-1)}}.u2{{left:6.4mm;bottom:6.4mm;transform:scaleY(-1)}}.u3{{right:6.4mm;bottom:6.4mm;transform:scale(-1)}}</style><img src="file://{T}bumaga.jpg"><div class=r></div>{u}',T+'fon.pdf')
def sobrat(chasti,f,obl,title,pod,F):
    im,vz=title.split('. ')[0],f=='rp-18'
    cel=len(chasti)>1; ok=[chast_html(c,i,cel) for i,c in enumerate(chasti)]
    el=kart('el-pero',500,500,.42,.4)
    def stranica(num):
        nn=lambda i:num.get(i,'000')
        s=''.join((f'<a class="c1" href="#{c["id"]}"><u>{RIM[i]}</u><span>{E(c["t"])}</span><span>{nn(c["id"])}</span></a>' if cel else '')+''.join(f'<a class="c2" href="#{i2}"><span>{E(t)}</span><span class="toch"></span><span>{nn(i2)}</span></a>' for i2,t in g) for i,(c,(_,g)) in enumerate(zip(chasti,ok)))
        return f'<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>{E(title)}</title><style>{css([c["id"] for c in chasti])}</style></head><body>{obl}{titul(f,im,pod,vz)}{PISMO if cel else ""}<section class="gl sod{" bol" if cel else ""}{"" if cel else " pervaya"}"><div class="zag"><h2 id="sod">Содержание</h2>{VET}</div>{s}</section>{"".join(h for h,_ in ok)}{vyhod(im,vz,nn("N"))}{KONEC.format(el=el)}</body></html>'
    ids=lambda h:re.findall(r'<h[12] id="([\w-]+)"',h)
    h=stranica({})
    for _ in range(2):
        d=pechat(h,T+'a.pdf'); toc=[x for x in d.get_toc() if x[0]<=2]; z=ids(h)
        # у отдельных книжек h1 нет, уровень 1 у h2
        if not cel: toc=[x for x in toc if x[0]==1]
        assert len(toc)==len(z),(len(toc),len(z),toc[:4],z[:4])
        n=h; h=stranica({**{i:str(x[2]) for i,x in zip(z,toc)},'N':str(len(d))})
        if n==h: break
    d=pechat(h,T+'a.pdf')
    for p in d:
        krup=any((pymupdf.Rect(i['bbox'])&p.rect).get_area()>.9*p.rect.get_area() for i in p.get_image_info())
        temno=krup or p.number==len(d)-1
        if not temno: p.show_pdf_page(p.rect,F,0,overlay=False)
        p.draw_rect(p.rect,color=None,fill=(.035,.047,.125) if temno else (.86,.79,.66),overlay=False); p.set_cropbox(pymupdf.Rect(0,0,297.5,481.5))  # без белой нитки по краю
    d.set_metadata(dict(title=title,author='Хроники Эльтара',subject='Инструкции к боту ВКонтакте',creator='',producer=''))
    d.save(H+f+'.pdf',garbage=4,deflate=True,use_objstms=1)
    sys.path.insert(0,H); from oglavlenie import pochinit; pochinit(H+f+'.pdf')
    x=d[0].get_pixmap(dpi=145); Image.frombytes('RGB',(x.width,x.height),x.samples).crop((0,0,x.width-1,x.height-1)).resize((560,round(560*x.height/x.width)),Image.LANCZOS).save(G+f'risunki/kn-{f}.webp',quality=84,method=6)
    o=json.load(open(H+'polka.json')) if os.path.exists(H+'polka.json') else {}
    o[f]=dict(str=len(d),mb=round(os.path.getsize(H+f+'.pdf')/1e6,1)); json.dump(o,open(H+'polka.json','w'),indent=1,sort_keys=True)
    print(f,len(d),'стр.',round(os.path.getsize(H+f+'.pdf')/1e6,2),'МБ')
if __name__=='__main__':
    nado=sys.argv[1:]; F=fon()
    if not nado or 'kniga' in nado:
        sobrat(CHASTI,'kniga-letopisca',oblozhka(('gl-otryad',.35,1),'Хроники Эльтара','Книга Летописца','Все инструкции под одной обложкой: игра, беседа, команды админа и&nbsp;<span style="white-space:nowrap">РП-действия</span>'),'Книга Летописца. Хроники Эльтара','Все инструкции под одной обложкой',F)
    for c in CHASTI+[CHASTI18]:
        if not nado or c['id'] in nado: sobrat([c],c['f'],oblozhka(c['pic'],'Хроники Эльтара',E(c['t']),E(c['s'])),f'{c["t"]}. Хроники Эльтара',c['s'].replace(' Только для взрослых','').rstrip('.'),F)
