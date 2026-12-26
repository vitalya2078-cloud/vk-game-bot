"""Книжная полка: страница knizhki.html и сами книжки PDF. Книжки собирает knizhki/sobrat.py, вызывается из sait.py"""
import json,shutil
import time
from obshchee import *
P=H+'knizhki/'; N=json.load(open(P+'polka.json'))
POVEST='sorok-tri-fonarya'  # повесть по саге. PDF уже на сайте, но до срока вместо кнопок отсчёт; сборка после срока ставит обычные кнопки
SROK_POVESTI=1799056800000  # 4 января 2027, 13:00 мск; то же время в боте: help.ts, TALE_BOOK_AT
KNIGI=[('put-geroya','Путь героя','Для тех, кто играет','Как создать героя, как устроен бой, что откроется дальше и все команды игры.'),
 ('kak-postavit-elya','Эль у ваших ворот','Для хозяина беседы','Как добавить бота, выдать права и настроить беседу. По шагам, хватит телефона.'),
 ('komandy-besedy','Жизнь беседы','Для участников','Игры, подарки, анкеты, цитаты, напоминания и остальные команды беседы.'),
 ('komandy-admina','Щит и порядок','Для админов','Наказания, защита от спама, помощники, награды, расписания и союзы.'),
 ('rp-deystviya','РП-действия','Для всей компании','Все действия по разделам. Удобно листать, когда не знаете, чем ответить.')]
def polka(O):
    os.makedirs(O+'knizhki',exist_ok=True)
    for f in N: shutil.copy(P+f+'.pdf',O+'knizhki/')
    ves=lambda f:f'{plural(N[f]["str"],"страница","страницы","страниц")}, {f"{N[f]['mb']:g}".replace(".",",")} МБ'
    def kn(f,t,a=''): return f'<div class="dve"><a class="kn{a}" href="knizhki/{f}.pdf" target="_blank" rel="noopener" aria-label="Читать: {t}">Читать</a><a class="kn v" href="knizhki/{f}.pdf" download aria-label="Скачать: {t}">Скачать</a></div>'
    b='kniga-letopisca'
    li=''.join(f'<li><a class="obl" href="knizhki/{f}.pdf" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">{img("kn-"+f,O)}</a><div><p class="komu">{k}</p><h3>{t}</h3><p>{o}</p><p class="ves">PDF, {ves(f)}</p>{kn(f,t)}</div></li>' for f,t,k,o in KNIGI)+'<li class="odno"><div><h3>Ищете одно слово?</h3><p>На странице «Команды» есть поиск. Он быстрее, чем листать книжку.</p><a class="dal" href="kniga.html">Открыть команды</a></div></li>'
    gotova=time.time()*1000>=SROK_POVESTI; o=img("kn-"+POVEST,O,alt="" if gotova else "Обложка повести «Сорок три фонаря»",lazy=False); pdf=f'knizhki/{POVEST}.pdf'
    obl=f'<a class="obl" href="{pdf}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">{o}</a>' if gotova else f'<div class="obl">{o}</div>'
    niz=f'<p>Внутри двенадцать иллюстраций и настоящий финал. Если ещё проходите сагу, лучше сначала дойдите до конца.</p><p class="ves">PDF, {ves(POVEST)}, 12+</p>{kn(POVEST,"Сорок три фонаря")}' if gotova else f'''<p id="kogda">Книга откроется 4 января в 13:00 по Москве, через час после последней главы саги.</p>
<div id="schet" role="timer" aria-label="До открытия книги" data-srok="{SROK_POVESTI}" data-pdf="{pdf}">{"<span><b>0</b><i></i></span>"*4}</div><p class="ves">PDF, {ves(POVEST)}, двенадцать иллюстраций, 12+</p>'''
    pv=f'''<section class="glavn" id="povest">{obl}<div><h2>Сорок три фонаря</h2><p>Повесть Виталия Кравченко по саге из игры. Город забыл фонарщика, который двадцать лет зажигал огни. Помнит его только друг, и дорога к нему идёт через реку без имени.</p>{niz}</div></section>'''
    return f'''<div class="golova" data-qa="hero"><div class="art">{img("bs-doska",O,lazy=False)}</div><h1>Книжная полка</h1><p>Все инструкции к игре и к боту. Читаются без интернета.</p></div>
<main id="glavnoe" tabindex="-1">{pv}<section class="glavn"><a class="obl" href="knizhki/{b}.pdf" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">{img("kn-"+b,O,lazy=True)}</a><div><h2>Книга Летописца</h2><p>Всё под одной обложкой: игра, установка, команды беседы и админа, РП-действия. В содержании можно нажать на главу, и страница откроется сама.</p><p class="ves">PDF, {ves(b)}</p>{kn(b,"Книга Летописца")}</div></section>
<section class="otdel"><h2>Или только нужное</h2><ul>{li}</ul><p class="vzr">Есть и взрослая книжка, 18+. <a class="dal" href="rp.html#rp-18">Она за вопросом о возрасте</a></p></section></main>'''
