"""Читалка: страница chitat.html, открывает любую книжку с полки прямо на сайте. chitat.html?k=put-geroya, место в книге: #s12"""
import json,shutil
from obshchee import *
from polka import P,N,POVEST,SROK_POVESTI,KNIGI
IC['skach']='<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>'; IC['sod']='<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'
def chitalka(O):
    """вид для экрана (k["c"]) есть только у повести: крупнее шрифт и уже поля"""
    os.makedirs(O+'pdfjs',exist_ok=True); os.makedirs(O+'knizhki/chitat',exist_ok=True)
    for f in ('pdf.min.js','pdf.worker.min.js','LICENSE'): shutil.copy(H+'pdfjs/'+f,O+'pdfjs/')
    shutil.copy(P+f'chitat/{POVEST}.pdf',O+'knizhki/chitat/')
    imya={k[0]:k[1] for k in KNIGI}|{'kniga-letopisca':'Книга Летописца','rp-18':'РП-действия, 18+',POVEST:'Сорок три фонаря'}
    kn={f:dict(t=imya[f],f=f'knizhki/{f}.pdf') for f in N}
    if 'rp-18' in kn: kn['rp-18']['v']=1
    kn[POVEST].update(c=f'knizhki/chitat/{POVEST}.pdf',srok=SROK_POVESTI,pust=json.load(open(P+'chitat/pustye.json')))
    return head('Читать книжку: Хроники Эльтара','Инструкции и повесть «Хроник Эльтара» открываются прямо на сайте, скачивать ничего не нужно.','chitat.html',og('gl-otryad',O),stil('osnova')+stil('chitalka'),'<link rel="preload" href="pdfjs/pdf.min.js" as="script">',golova='<meta name="robots" content="noindex">')+f'''<body class="p-chit">
<header id="verh"><a class="zn" href="knizhki.html">{ic("nazad")}<span>Полка</span></a><h1 id="imya">Книжка</h1><a class="zn" id="skach" href="knizhki.html" download aria-label="Скачать">{ic("skach")}<span>Скачать</span></a></header>
<main id="glavnoe"><div class="seredina" id="zhdem" role="status"><p>Открываю книгу…</p><noscript><p>Для чтения на сайте нужен JavaScript. Книжку можно скачать на <a href="knizhki.html">полке</a>.</p></noscript></div>
<div class="seredina" id="vozrast" hidden><h2>Книжка для взрослых</h2><p>Здесь пошлые шутки. Открывайте, только если вам есть 18.</p><button class="kn" id="est18" type="button">Мне есть 18</button><p><a class="dal" href="knizhki.html">Вернуться к полке</a></p></div>
<div id="okno"><div id="list"></div></div></main>
<div id="niz" role="group" aria-label="Управление книгой" hidden><div id="begun" hidden><span id="kuda"></span><input id="polz" type="range" min="1" value="1" aria-label="Перейти на страницу"></div>
<div class="ryad"><button class="zn" id="sod" type="button" aria-expanded="false" aria-controls="panel">{ic("sod")}<span>Главы</span></button><div class="str"><button class="zn" id="pred" type="button" aria-label="Предыдущая страница">{ic("nazad")}</button><button class="zn" id="nomer" type="button" aria-expanded="false" aria-controls="begun" aria-label="Выбрать страницу">1</button><button class="zn" id="sled" type="button" aria-label="Следующая страница">{ic("vpered")}</button></div><div class="buk"><button class="zn" id="men" type="button" aria-label="Мельче" disabled><small>А</small></button><button class="zn" id="bol" type="button" aria-label="Крупнее">А</button></div></div></div>
<nav id="panel" aria-label="Главы книги" hidden><div><h2>Главы</h2><button class="zn" id="zakr" type="button" aria-label="Закрыть">{ic("krest")}</button></div><ul id="glavy"></ul></nav>
<script type="application/json" id="knigi">{json.dumps(kn,ensure_ascii=False)}</script><script src="pdfjs/pdf.min.js" defer></script><script>{skript("chitalka")}</script></body></html>'''
