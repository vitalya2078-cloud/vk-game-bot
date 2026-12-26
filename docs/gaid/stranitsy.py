"""Новости, «С чего начать» и 404: разметка. Вызывается из sait.py, оформление в stili/vnutri.css и stili/stranitsy.css.
Текст «С чего начать» лежит в teksty/nachalo.md, про беседу и классы в statya/text.md."""
import os,re,sys,urllib.parse
from obshchee import *
from PIL import Image
sys.path.insert(0,H+'statya'); from page import razdely
CSS=stil('osnova')+stil('vnutri')+stil('stranitsy'); KOP=skript('kopiya')
def inl(s): return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
def mal(n,O,w=600,lazy=True,dop=''):
    """та же картинка поменьше: для разделов, плиток и строк, где рисунок не шире w"""
    f=O+f'img/m{w}-{n}.webp'; os.makedirs(O+'img',exist_ok=True)
    if not os.path.exists(f): im=Image.open(ishodnik(n)).convert('RGB'); im.thumbnail((w,w),Image.LANCZOS); im.save(f,quality=62,method=6)
    a,b=Image.open(f).size; return f'<img src="img/m{w}-{n}.webp" width="{a}" height="{b}" alt=""{" loading=lazy" if lazy else ""}{dop}>'
def art(n,O): return f'<div class="art">{img(n,O,lazy=False,dop=" fetchpriority=high")}</div>'

# --- новости. Лента: первая новость во всю ширину, две следующие с большими картинками, остальные строками
def lenta(O,items,den,schet,OG):
    def kart(x,k):
        return f'<article class="nov n{min(k,3)}" data-qa="news-card" id="{x["id"]}"><a class="foto" href="{x["u"]}" tabindex="-1" aria-hidden="true">{img(x["img"],O,lazy=k>0,dop="" if k else " fetchpriority=high")}</a><div><h2><a href="{x["u"]}">{E(x["t"])}</a></h2><p>{inl(x["lead"])}</p>{den(x,0)}</div></article>'
    return stranitsa(head('Новости Эльтара','Что нового в игре «Хроники Эльтара» и в беседах. Только важное.','novosti.html',OG(items[0]['img'],O),CSS),'p-novosti','novosti','novosti',
     f'<div class="golova" data-qa="hero"><h1>Новости</h1><p>Что изменилось в игре и в беседах. Только важное.</p></div><main class="lenta-nov" id="glavnoe" tabindex="-1">{"".join(kart(x,k) for k,x in enumerate(items))}</main>',schet)
# чем закончить статью: заголовок, пояснение, слово для бота, страница сайта и её кнопка. Нет записи: останется общая кнопка
DALSHE={'sayt':('Откройте Книгу','Найдите в ней хотя бы одно слово, которого не знали.','','kniga.html','Все команды'),
 'saga':('Начните с первой главы','Напишите боту в личные сообщения. Героя создавать не нужно.','сага','',''),
 'rp-deystviya':('Выберите, чем удивить беседу','Или доверьтесь случаю: ответьте этим словом на чьё-нибудь сообщение.','рп случайно','rp.html','Все РП-действия'),
 'bez-drak':('Устройте тихий вечер','Напишите боту в личные сообщения и выбирайте.','досуг','',''),
 'noviy-bereg':('Посмотрите на новый берег','С 22 уровня, в личных сообщениях.','раскол','',''),
 'yarmarka':('Проверьте, сколько у вас игрушек','Напишите боту в личные сообщения.','ярмарка','','')}
def novost(O,items,k,den,schet,OG):
    x=items[k]; share='https://vk.com/share.php?url='+urllib.parse.quote(U+x['u'],safe='')
    z,o,c,u,ut=DALSHE.get(x['id'],('Загляните в Эльтар','Всё происходит в сообщениях ВКонтакте.','','',''))
    kn=f'<a class="kn" href="{u}">{ut}</a>' if u else f'<a class="kn" data-qa="cta-bot" href="{BOT}novosti">Открыть бота</a>'
    dal=f'<aside class="dalshe-st"><h2>{z}</h2><p>{o}</p>{f"<p class=slovo>{cmd(c)}</p>" if c else ""}{kn}</aside>'
    sos=(items[k-1:k] if k else [])+items[k+1:]+(items[:k-1][::-1] if k>1 else [])
    esche=''.join(f'<a href="{y["u"]}">{mal(y["img"],O)}<span><b>{E(y["t"])}</b><small>{y["day"]}</small></span></a>' for y in sos[:3])
    gl=re.findall(r'<h2>(.*?)</h2>',x['b']); n=iter(range(1,99)); b=re.sub('<h2>',lambda _:f'<h2 id="t{next(n)}">',x['b'])
    ogl='<nav class="ogl" aria-label="В этой новости">'+''.join(f'<a href="#t{i}">{h}</a>' for i,h in enumerate(gl,1))+'</nav>'
    return stranitsa(head(x['t'],x['lead'],x['u'],OG(x['img'],O),CSS,tip='article'),'p-novost','novosti','novosti',f'''<div class="chtenie" aria-hidden="true"><i></i></div><div class="golova" data-qa="hero">{art(x["img"],O)}<a class="nazad" href="novosti.html">{ic("nazad")}Все новости</a><h1>{E(x["t"])}</h1></div>
<main id="glavnoe" tabindex="-1"><article class="stat">{ogl}<div class="txt">{den(x,1," чтения")}<p class="vvod">{inl(x["lead"])}</p>{b}
<div class="vote" data-n="{x["id"]}"><p>Понравилось?</p><button type="button" data-qa="like" data-v="1" aria-pressed="false" aria-label="Нравится">{ic("l")}<i></i></button><button type="button" data-qa="dislike" data-v="-1" aria-pressed="false" aria-label="Не нравится">{ic("l","vniz-ik")}<i></i></button><a class="dal" href="{share}" target="_blank" rel="noopener">Поделиться ВКонтакте</a><p class="vote-msg" data-qa="vote-msg" role="status"></p></div>{dal}</div></article>
<nav class="esche" aria-label="Другие новости"><h2>Что ещё нового</h2><div>{esche}</div></nav></main>''',schet+KOP+skript('chtenie'))

# --- «С чего начать»
def nachalo_md():
    """-> {заголовок раздела: [строки]}, до «Откуда»"""
    R={}; k=''
    for l in open(H+'teksty/nachalo.md',encoding='utf-8').read().split('## Откуда')[0].split('\n'):
        if l.startswith('### '): k=l[4:]; R[k]=[]
        elif l.startswith('## '): k=l[3:]; R[k]=[]
        elif k and l.strip(): R[k].append(l.strip())
    return R
def nachalo(O,OBL):
    M=nachalo_md(); _,R=razdely(); r={k+1:x for k,x in enumerate(R)}; sub={h:b for k in(2,4) for h,b,_ in r[k][1]}
    num=lambda k:[re.sub(r'^\d\. ','',l) for l in M[k] if re.match(r'\d\. ',l)]
    para=lambda l:re.match(r'(?:- )?\*\*(.+?)\*\*\s*(.*)',l).groups()
    kn=lambda t='Начать играть':f'<a class="kn" data-qa="cta-bot" href="{BOT}statya">{t}</a>'
    SLOVA={'начать','дальше','зелье','меню','позвать человека','вклад все','пригласить','уведомления выкл','сага','досуг','продать','заточка','питомец'}
    def zhivo(s):
        # первое слово для бота можно нажать и скопировать. Только первое: на телефоне две кнопки в соседних строках мешали бы друг другу
        m=next((m for m in re.finditer('«([а-я ]+)»',s) if m[1] in SLOVA),None)
        return inl(s[:m.start()])+cmd(m[1])+inl(s[m.end():]) if m else inl(s)
    def vop(k): return [(M[k][i].strip('*'),M[k][i+1]) for i in range(0,len(M[k]),2)]
    def otv(t,b,i=''): return f'<details class="otv"{f" id={i}" if i else ""}><summary><h3>{E(t)}</h3>{ic("vpered")}</summary><div class="txt">{b}</div></details>'
    kuski=lambda k:''.join((f'<h4>{E(h)}</h4>' if h else '')+b for h,b,_ in r[k][1])
    lica=[('warrior','Воин'),('mage','Маг'),('ranger','Следопыт'),('paladin','Паладин'),('rogue','Разбойник'),('necro','Некромант'),('druid','Друид'),('berserk','Берсерк')]
    lico=lambda k:img(f'gl-{k}-lico',O); kartinka('gl-el',O)
    opis=dict(re.findall(r'<li>\S+ <b>(.+?)</b> (.+?)</li>',sub['Кого выбрать'])); assert len(opis)==8,'классы в statya/text.md не разобрались'
    klass=''.join(f'<li>{lico(k)}<p><b>{n}</b>{opis[n]}</p></li>' for k,n in lica)
    el=lambda t,k='':f'<div class="msg el"><b>Хроники Эльтара</b><p>{t}</p>{f"<div class=klav>{k}</div>" if k else ""}</div>'
    vidy=[f'<div class="chat"><div class="chat-verh"><img src="img/gl-el.webp" width="112" height="112" alt="" loading="lazy"><p><b>Хроники Эльтара</b><small>бот</small></p></div><div class="perepiska"><p class="msg ya">начать</p></div></div>',
     '<div class="lica">'+''.join(f'<span>{lico(k)}{n}</span>' for k,n in lica)+f'</div>{otv("Кого выбрать",f"<ul class=klassy-s>{klass}</ul>","geroi")}',
     f'<div class="chat"><div class="perepiska">{el("✏ Как назовём героя?","<span class=k>✅ Оставить «Рина»</span>")}<p class="msg ya">Рина Лесная</p></div></div>',
     f'<div class="scena">{img("gl-zem1",O)}<span class="k zel">⚔ Навстречу вою</span></div>',
     f'<div class="scena">{img("treasure",O)}</div>']
    shagi=''.join(f'<li class="sh{n}"><div class="sh-t"><h3>{E(a.rstrip("."))}</h3><p>{zhivo(b)}</p></div><div class="sh-v">{v}</div></li>' for n,(l,v) in enumerate(zip(num('Первые шаги'),vidy),1) for a,b in [para(l)])
    assert len(num('Первые шаги'))==len(vidy)
    boy=''.join(f'<li><b>❗ {a.rstrip(".")}</b><p>{inl(b)}</p></li>' for l in M['Как устроен бой'] if l.startswith('- ') for a,b in [para(l)])
    bt=[l for l in M['Как устроен бой'] if not l.startswith('- ')]
    D=M['Первый день']; mir=M['Мирному герою'][0]
    urov=''.join(f'<li><b>{a.split()[0]}</b><span>{E(b)}</span></li>' for l in M['Что откроется дальше'] if l.startswith('- ') for a,b in [para(l)])
    zast=''.join(otv(a,f'<p>{zhivo(b)}</p>') for a,b in vop('Если застряли')); chast=''.join(otv(a,f'<p>{zhivo(b)}</p>') for a,b in vop('Частые вопросы'))
    bes=[l for l in razbor_voprosov(r[7]) if 'в беседе' in l[0] or 'Не удаляет' in l[0]]
    zast+=''.join(otv(a.rstrip('.'),f'<p>{b}</p>') for a,b in bes)
    slova=''.join(f'<li>{cmd(a,f"<span>{E(b)}</span>")}</li>' for a,b in re.findall(r'<li><b>([^<]+)</b>: ([^<]+)</li>',r[3][1][1][1]))
    ch=''.join(f'<li><span>{x}</span></li>' for x in r[4][1][0][2])
    N1='На странице группы нажмите «Добавить в чат»'; assert N1 in ch; ch=ch.replace(N1,'Нажмите кнопку ниже') # на сайте окно выбора беседы открывает сама кнопка
    besedy=f'<a class="dal" href="besedy.html">Подробнее про беседы</a>' if 'besedy' in GOTOVY else f'<a class="dal" href="kniga.html#beseda">Все команды беседы</a>'
    YAK='''(function(){function o(){var h=location.hash.slice(1),e=h&&document.getElementById(h);if(!e)return;if(e.tagName==='DETAILS')e.open=true;e.scrollIntoView()}if(location.hash)addEventListener('load',o);addEventListener('hashchange',o)})();'''
    return stranitsa(head('С чего начать: Хроники Эльтара','Как начать играть в «Хроники Эльтара» и как поставить бота в беседу ВКонтакте, по шагам.','statya.html',OBL,CSS),'p-nachalo','statya','statya',f'''<div class="golova" data-qa="hero">{art("gl-zem1",O)}<h1>Первый бой через пару минут</h1><p>Нужны только сообщения ВКонтакте.</p></div>
<main id="glavnoe" tabindex="-1"><nav class="puti" id="r1" aria-label="Выберите путь"><a href="#r2">{mal("gl-warrior",O,840,lazy=False)}<span><b>Хочу играть</b>Свой герой в личных сообщениях. Команды учить не надо, почти всё делается кнопками.</span></a><a href="#r4">{mal("koster-telefon",O)}<span><b>Хочу в беседу</b>Эль заведёт игры и присмотрит за порядком. Герой для этого не нужен.</span></a></nav>
<section class="sek tropa" id="r2"><div class="vnutri"><h2>Первые шаги</h2><ol>{shagi}</ol>{kn()}</div></section>
<section class="sek boy" id="boy"><div class="boy-art">{img("gl-berserk",O)}</div><div class="vnutri"><h2>Как устроен бой</h2><p class="vvodka">{inl(bt[0])}</p><ul class="priemy">{boy}</ul><p class="itog-b">{inl(bt[1])}</p></div></section>
<section class="sek svet den1" id="den"><div class="vnutri"><div><h2>Первый день</h2><p class="vvodka">{inl(D[0]).replace("<b>","").replace("</b>","")}. {zhivo(D[1])}</p><ol class="shagi">{"".join(f"<li><span>{inl(x)}</span></li>" for x in num("Первый день"))}</ol><p class="melko">{inl(D[-1])}</p></div><div class="mirnomu">{img("gl-fishing",O,"Ночной причал с удочкой и фонарём")}<div><h3>Мирному герою</h3><p>{inl(mir)}</p></div></div></div></section>
<section class="sek rost" id="rost"><div class="vnutri"><div><h2>Что откроется дальше</h2><p class="vvodka">{inl(M["Что откроется дальше"][0])}</p></div><ol class="urovni">{urov}</ol></div></section>
<section class="sek slova" id="r3"><div class="vnutri"><div><h2>Словом быстрее</h2><p class="vvodka">Играть можно одними кнопками. Но если написать «сумка», сумка откроется сразу. Нажмите на слово, и оно скопируется.</p></div><div><ul class="slova-s">{slova}</ul><a class="dalshe" href="kniga.html">Все команды в Книге Летописца{ic("vpered")}</a></div></div></section>
<section class="sek beseda-n" id="r4"><div class="beseda-art">{img("koster",O)}</div><div class="vnutri"><h2>Как поставить Эля в&nbsp;беседу</h2><ol class="shagi">{ch}</ol><div class="dve"><a class="kn" data-qa="cta-chat" href="{DOB}">Добавить в беседу</a>{besedy}</div><div class="podrobno">{otv("Как обращаться к Элю",sub["Как к нему обращаться"]+r[4][1][0][1],"obr")}{otv("Чем заняться в беседе",kuski(5),"r5")}{otv("Что пригодится админу",kuski(6),"r6")}</div></div></section>
<section class="sek vopr" id="r7"><div class="vnutri"><div><h2>Если застряли</h2>{zast}</div><div id="voprosy"><h2>Частые вопросы</h2>{chast}</div></div></section>
<section class="sek konec">{art("gl-zem1",O).replace(" fetchpriority=high"," loading=lazy")}<div class="vnutri"><h2>Из тумана доносится вой. Близко</h2>{kn()}</div></section></main>''',KOP+YAK)
def razbor_voprosov(R): return re.findall(r'<p><b>(.+?)</b> (.+?)</p>',''.join(b for _,b,_ in R[1]))

# --- 404. Хостинг отдаёт её и на /kniga, и на опечатку. Короткий адрес один раз отправляем на настоящий файл с .html;
# если нет и его, адрес уже кончается на .html, сюда он не подходит, и круга не выходит
def net(O,OBL):
    KOR='''<script>(function(){var m=/^\\/(%s|novost-[a-z0-9-]+)\\/?$/.exec(location.pathname);if(!m)return;document.documentElement.style.visibility='hidden';location.replace('/'+m[1]+'.html'+location.search+location.hash)})()</script>'''%'|'.join(k for k,_ in STRANITSY if k in GOTOVY)
    PRO={'delo':'работа, ферма, бизнес и цены на сегодня','mir':'герои, земли и боссы','besedy':'что умеет Эль','statya':'первый бой по шагам','kniga':'все слова, которые понимает бот','rp':'обнять, угостить, укусить','knizhki':'инструкции и повесть','novosti':'что изменилось'}
    tropy=''.join(f'<li><a href="{k}.html"><b>{t}</b><span>{PRO[k]}</span></a></li>' for k,t in STRANITSY if k in GOTOVY)
    t=stranitsa(head('Страница не найдена: Хроники Эльтара','Такой страницы нет. Ролевая игра в сообщениях ВКонтакте и бот для бесед.','',OBL,CSS,golova=KOR+'<meta name="robots" content="noindex">'),'p-net','','sait',f'<div class="golova" data-qa="hero">{art("gl-zem1",O)}<h1>Тут только туман</h1><p>Тропа вывела к тому же пню. Такой страницы в Эльтаре нет, но дороги рядом.</p></div><main class="tuman" id="glavnoe" tabindex="-1"><ul>{tropy}</ul><a class="kn" href="./">Вернуться на главную</a></main>')
    t=re.sub(r'<link rel="canonical"[^>]*>|<meta property="og:url"[^>]*>','',t)
    return re.sub(r'((?:href|src)="|url\()(?=\./|img/|fonts/|[a-z]+\.html)(?:\./)?',r'\1/',t) # открывается и на вложенных адресах, поэтому ссылки от корня
