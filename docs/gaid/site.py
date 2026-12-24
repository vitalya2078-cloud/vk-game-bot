import re,html,os
from PIL import Image
import sys
S=os.path.dirname(os.path.abspath(__file__))+'/'; G=os.path.abspath(sys.argv[1])+'/'; A=S+'../../assets/media/'  # python3 docs/gaid/site.py <папка с fonts>
E=html.escape
ART={'ПЕРВЫЙ ДЕНЬ':'loc_1','КОГДА ОСВОИЛИСЬ':'forge','ЗОЛОТО':'treasure','ДРУЗЬЯ':'pet_cat','ГИЛЬДИИ':'guild','БЕЗ БОЁВ':'fishing','ЕЩЁ':'quests',
'КАК ПОДКЛЮЧИТЬ':'quests','ИГРЫ НА ВСЕХ':'raid','РП-ДЕЙСТВИЯ':'tavern','РЕПУТАЦИЯ И АКТИВ':'arena','ПАРЫ И СЕМЬЯ':'home','ПОЛЕЗНОЕ':'market','НА УДАЧУ':'fair',
'С ЧЕГО НАЧАТЬ':'sides','НАКАЗАНИЯ':'guard','ПОРЯДОК':'warmap','ЗАЩИТА':'raskol','ПОМОЩНИКИ':'guild','ЕСЛИ ЧТО-ТО МЕШАЕТ':'alch','ПОЛЕЗНЫЕ МЕЛОЧИ':'gather'}
B=[('1-igra','igra','Игра','Как играть и какие слова открывают нужный раздел','cls_warrior'),('2-beseda','beseda','Беседа','Летописец в вашем чате: игры, РП и польза','tavern'),('3-admin','admin','Админу','Порядок в беседе, защита и помощники','cls_paladin')]
used=set(ART.values())|{b[4] for b in B}|{'loc_8'}
os.makedirs(G+'img',exist_ok=True)
for n in used:
    im=Image.open(A+n+'.jpg').convert('RGB'); im.thumbnail((1000,620)); im.save(G+'img/'+n+'.webp',quality=80,method=6)
CORNER='<svg class="c {k}" viewBox="0 0 64 64" aria-hidden="true"><path d="M3 62V17C3 9 9 3 17 3h45" /><path d="M10 62V24c0-8 6-14 14-14h38"/><path d="M10 34c12 0 24-12 24-24M18 18l9 9"/><circle cx="30" cy="30" r="3.2"/><circle cx="17" cy="17" r="2.4"/></svg>'
CORN=''.join(CORNER.format(k=k) for k in('tl','tr','bl','br'))
RULE='<svg class="rule" viewBox="0 0 320 24" aria-hidden="true"><path d="M0 12h118M202 12h118"/><path d="M118 12c10-12 22-12 30 0-8 12-20 12-30 0zM202 12c-10-12-22-12-30 0 8 12 20 12 30 0z"/><path class="f" d="M160 3l8 9-8 9-8-9z"/></svg>'
def row(l):
    c,d=l.split(' - ',1); 
    cs=[c] if c.startswith('Эль') else re.split(r', | или (?=спасибо)',c)
    return '<li><div class="cs">'+''.join(f'<button class="cmd" data-c="{E(x)}">{E(x)}</button>' for x in cs)+f'</div><span>{E(d)}</span></li>'
def body(t):
    out=[];ul=None;ol=False
    def close():
        nonlocal ul,ol
        if ul: out.append('</ul>');ul=None
        if ol: out.append('</ol>');ol=False
    for l in t.split('\n'):
        if not l.strip(): close(); continue
        if re.match(r'\d\. ',l):
            if not ol: close(); out.append('<ol class="steps">');ol=True
            out.append(f'<li>{E(l[3:])}</li>'); continue
        m=re.match(r'^([а-яё+/#-]|Эль).*? - ',l,re.I) and l[0]==l[0].lower() or l.startswith('Эль')
        if l.startswith('- - '): close() if not ul else 0; m=True; l2='\u002d - ответом, понизить'; l=l2
        if m and ' - ' in l:
            if not ul: close(); out.append('<ul class="cmds">');ul=True
            out.append(row(l)); continue
        if re.match(r'^(правила|приветствие|рп создать) ',l):
            close(); out.append(f'<p class="one"><button class="cmd" data-c="{E(l)}">{E(l)}</button></p>'); continue
        close(); out.append(f'<p>{E(l)}</p>')
    close(); return ''.join(out)
tabs='';books=''
for f,i,n,sub,pic in B:
    t=open(S+f+'.txt').read().strip().split('\n\n',1)
    parts=re.split(r'\n\n([А-ЯЁ][А-ЯЁ \-?]{2,})\n\n','\n\n'+t[1]+'\n')
    tabs+=f'<a href="#{i}" data-b="{i}"><b>{n}</b><i>{E(sub)}</i></a>'
    toc='';sec=''
    for k in range(1,len(parts),2):
        h=parts[k].strip();sid=f'{i}-{k//2+1}';H=h[0]+h[1:].lower(); H=H.replace('Рп-','РП-').replace('Бот','Бот')
        toc+=f'<a href="#{sid}">{E(H)}</a>'
        art=ART.get(h); fig=f'<div class="art a-{art}"><img src="img/{art}.webp" alt="" loading="lazy" width="650" height="400"></div>' if art else ''
        sec+=f'<section id="{sid}">{fig}<h3>{E(H)}</h3>{body(parts[k+1].strip())}</section>'
    books+=f'<article class="book" id="{i}">{CORN}<header><h2>{E(t[0])}</h2>{RULE}<div class="intro">{body(parts[0].strip())}</div><nav class="toc" aria-label="Содержание">{toc}</nav></header>{sec}</article>'
css='''
@font-face{font-family:Al;src:url(fonts/alegreya-cyrillic-400-normal.woff2);unicode-range:U+0301,U+0400-045F,U+0490-0491,U+2116;font-display:swap}
@font-face{font-family:Al;src:url(fonts/alegreya-latin-400-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+2190-2215;font-display:swap}
@font-face{font-family:Al;font-weight:700;src:url(fonts/alegreya-cyrillic-700-normal.woff2);unicode-range:U+0301,U+0400-045F,U+0490-0491,U+2116;font-display:swap}
@font-face{font-family:Al;font-weight:700;src:url(fonts/alegreya-latin-700-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+2190-2215;font-display:swap}
@font-face{font-family:AlSC;font-weight:800;src:url(fonts/alegreya-sc-cyrillic-800-normal.woff2);unicode-range:U+0301,U+0400-045F,U+0490-0491,U+2116;font-display:swap}
@font-face{font-family:AlSC;font-weight:800;src:url(fonts/alegreya-sc-latin-800-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F;font-display:swap}
:root{--night:#17122b;--wood:#2a1a14;--pg:#efdfb9;--pg2:#e3cd9b;--ink:#33200f;--ink2:#6b4a28;--red:#8b1f1c;--gold:#d9a441;--gold2:#8a5a16}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:84px;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--night);color:var(--ink);font:19px/1.5 Al,Georgia,serif}
button,input{font:inherit;color:inherit}h1,h2,h3,.tabs b{font-family:AlSC,Al,Georgia,serif;font-weight:800;line-height:1.1;margin:0;text-wrap:balance}
.hero{position:relative;min-height:min(74vh,600px);display:flex;align-items:flex-end;justify-content:center;text-align:center;padding:40px 20px 110px;color:#fff3d6;background:linear-gradient(#17122b22 20%,#17122be6 78%,var(--night)),url(img/loc_8.webp) center/cover}
.hero h1{font-size:clamp(44px,11vw,92px);color:#f6d58a;text-shadow:0 2px 0 #6d4310,0 5px 22px #000}
.hero p{margin:10px auto 0;max-width:30em;font-size:clamp(19px,2.4vw,23px);text-shadow:0 1px 6px #000}
main{max-width:940px;margin:-78px auto 0;padding:0 14px 60px;position:relative}
.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:0 8px}
.tabs a{color:#f8e6bd;text-decoration:none;text-align:center;padding:16px 8px 34px;background:linear-gradient(#a32a24,#6d1614);clip-path:polygon(0 0,100% 0,100% 100%,50% calc(100% - 18px),0 100%);display:block;transition:padding .2s}
.tabs a:nth-child(2){background:linear-gradient(#2c4c86,#182c57)}.tabs a:nth-child(3){background:linear-gradient(#2f6a45,#173e28)}
.tabs b{display:block;font-size:clamp(22px,4.4vw,30px)}.tabs i{font-style:normal;font-size:16px;line-height:1.25;display:block;margin-top:4px;opacity:.92}
.tabs a[aria-current]{padding-bottom:46px;box-shadow:inset 0 5px 0 var(--gold)}
.find{position:sticky;top:0;z-index:5;padding:10px 0;margin:8px 0 6px}
.find label{display:flex;align-items:center;gap:10px;background:var(--wood);border:2px solid var(--gold2);border-radius:6px;padding:0 14px;color:#f3dcae;box-shadow:0 6px 18px #0009}
.find svg{width:22px;flex:none;fill:none;stroke:var(--gold);stroke-width:2.2}
.find input{flex:1;min-width:0;background:none;border:0;outline:0;padding:12px 0;color:#fff3d6}.find input::placeholder{color:#cfae78}.find label:focus-within{border-color:var(--gold)}
.book{position:relative;padding:46px clamp(18px,6vw,64px) 54px;margin-top:8px;background:radial-gradient(circle at 12% 8%,#fff6dc88,transparent 38%),radial-gradient(circle at 90% 96%,#a8762f55,transparent 42%),linear-gradient(160deg,var(--pg),var(--pg2));border:3px solid var(--gold2);outline:9px solid var(--wood);box-shadow:0 0 0 12px var(--gold2),0 24px 60px #000b;border-radius:3px;margin-inline:12px}
.js .book{display:none}.js .book.on{display:block}
.c{position:absolute;width:clamp(46px,9vw,74px);fill:none;stroke:var(--gold2);stroke-width:2}.c circle{fill:var(--red);stroke:none}
.tl{left:6px;top:6px}.tr{right:6px;top:6px;transform:scaleX(-1)}.bl{left:6px;bottom:6px;transform:scaleY(-1)}.br{right:6px;bottom:6px;transform:scale(-1)}
.book header{text-align:center;padding:0 clamp(18px,5vw,40px)}h2{font-size:clamp(30px,6vw,46px);color:var(--red)}
.rule{width:min(320px,80%);margin:10px auto 4px;display:block;fill:none;stroke:var(--gold2);stroke-width:1.6}.rule .f{fill:var(--red);stroke:none}
.intro{max-width:34em;margin:auto}.intro p{margin:10px 0}
.toc{display:flex;flex-wrap:wrap;gap:4px 18px;justify-content:center;margin:16px 0 0}.toc a{color:var(--red);padding:6px 0;text-underline-offset:4px;text-decoration-color:var(--gold2)}
section{margin-top:44px}.art{border:2px solid var(--gold2);outline:5px solid var(--wood);margin:5px 5px 18px;height:clamp(150px,30vw,250px);overflow:hidden}.a-raid img,.a-pet_cat img,.a-guard img{object-position:50% 8%!important}.art img{width:100%;height:100%;object-fit:cover;object-position:50% 35%;display:block}
h3{font-size:clamp(25px,4.6vw,33px);margin-bottom:10px;color:var(--ink)}section p{margin:10px 0;max-width:38em}
.cmds{list-style:none;padding:0;margin:14px 0}.cmds li{display:grid;grid-template-columns:minmax(0,14.5em) 1fr;gap:4px 18px;align-items:center;padding:7px 0;border-bottom:1px dashed #8a5a1677}
.cs{display:flex;flex-wrap:wrap;gap:6px}.cmd{justify-self:start;text-align:left;font-weight:700;background:#fff8e2;border:1px solid var(--gold2);border-radius:5px;padding:7px 12px;min-height:42px;cursor:pointer;box-shadow:0 2px 0 var(--gold2);overflow-wrap:anywhere}
.cmd:hover{background:#fff}.cmd:active{transform:translateY(2px);box-shadow:none}.cmd.ok{background:#2f6a45;color:#fff;border-color:#173e28}
.cmd:focus-visible,a:focus-visible{outline:3px solid var(--red);outline-offset:2px}.one{margin:8px 0}
.steps{padding:0;margin:14px 0;list-style:none;counter-reset:n}.steps li{counter-increment:n;position:relative;padding:5px 0 9px 50px;max-width:38em}.steps li:before{content:counter(n);position:absolute;left:0;top:1px;width:36px;height:36px;line-height:35px;text-align:center;background:var(--red);color:#fbe7bd;border-radius:50%;font-weight:700;box-shadow:0 0 0 2px var(--pg),0 0 0 3px var(--gold2)}
.none{display:none;text-align:center;color:#f3dcae;padding:30px}.searching .book header,.searching section>:not(.cmds):not(h3):not(.one){display:none}.searching section{margin-top:24px}.js .searching .book{display:none}.js .searching .book.hit{display:block}.searching .no{display:none!important}
footer{text-align:center;color:#e9d3a3;padding:50px 16px 10px}.go{display:inline-block;margin-top:14px;font:800 24px/1 AlSC,serif;color:#fff1cf;text-decoration:none;padding:17px 34px;background:linear-gradient(#b0302a,#741816);border:2px solid var(--gold);border-radius:6px;box-shadow:0 4px 0 #3e0c0b}
@media(max-width:620px){body{font-size:18px}.cmds{margin:10px 0}.cmds li{display:flex;flex-wrap:wrap;gap:2px 9px;padding:4px 0}.cs{flex:0 1 auto;min-width:5.1em}.cmds li>span{flex:1 1 7.4em;line-height:1.2;font-size:16px}.cmd{padding:3px 8px;min-height:34px;font-size:16.5px;border-radius:4px}.tabs{gap:6px;margin:0 4px}.tabs i{display:none}.tabs a{padding:14px 4px 30px}.tabs a[aria-current]{padding-bottom:40px}main{padding:0 6px 40px}.book{padding:54px 12px 60px;margin-inline:11px}.book header{padding:0}.hero{min-height:58vh;padding-bottom:104px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
'''
js='''
const D=document,$=s=>[...D.querySelectorAll(s)],books=$('.book'),tabs=$('.tabs a'),q=D.querySelector('#q'),main=D.querySelector('main'),none=D.querySelector('.none');D.documentElement.classList.add('js');
function turn(h,go){const el=h?D.getElementById(h):null,b=el?.closest('.book')||books[0];books.forEach(x=>x.classList.toggle('on',x===b));tabs.forEach(t=>t.dataset.b===b.id?t.setAttribute('aria-current','true'):t.removeAttribute('aria-current'));if(go&&el&&el!==b)el.scrollIntoView()}
const N=s=>s.toLowerCase().replace(/ё/g,'е');
addEventListener('hashchange',()=>{q.value='';find();turn(location.hash.slice(1),1)});turn(location.hash.slice(1),1);
function find(){const v=N(q.value.trim());main.classList.toggle('searching',!!v);let any=0;books.forEach(b=>{let hb=0;b.querySelectorAll('section').forEach(s=>{let h=0;s.querySelectorAll('.cmds li,.one').forEach(l=>{const m=!v||N(l.textContent).includes(v);l.classList.toggle('no',!m);h+=m});s.classList.toggle('no',!!v&&!h);hb+=h});b.classList.toggle('hit',!!v&&hb>0);any+=hb});none.style.display=v&&!any?'block':'none'}
q.addEventListener('input',find);
D.addEventListener('click',async e=>{const b=e.target.closest('.cmd');if(!b)return;try{await navigator.clipboard.writeText(b.dataset.c)}catch{const t=D.createElement('textarea');t.value=b.dataset.c;D.body.append(t);t.select();D.execCommand('copy');t.remove()}b.classList.add('ok');b.style.minWidth=b.offsetWidth+'px';b.textContent='Скопировано';setTimeout(()=>{b.textContent=b.dataset.c;b.classList.remove('ok')},900)});
'''
page=f'''<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Хроники Эльтара: гайды и команды</title><meta name="description" content="Все команды игры и бота для бесед: первый день, РП, модерация."><meta property="og:title" content="Хроники Эльтара: гайды и команды"><meta property="og:image" content="https://vitalya2078-cloud.github.io/vk-game-bot/gaid/img/loc_8.webp"><meta name="theme-color" content="#17122b"><style>{css}</style></head><body>
<div class="hero"><div><h1>Книга Летописца</h1><p>Главные слова, которые понимает бот «Хроники Эльтара». Нажмите на команду, и она скопируется.</p></div></div>
<main><nav class="tabs" aria-label="Гайды">{tabs}</nav><div class="find"><label><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg><input id="q" type="search" placeholder="Найти команду" aria-label="Найти команду"></label></div>
<p class="none">Такой команды в книге нет. Попробуйте слово короче.</p>{books}<footer><a class="go" href="https://vk.me/club244347792?ref=gaid">Открыть бота</a></footer></main><script>{js}</script></body></html>'''
open(G+'index.html','w').write(page); print(len(page),sum(os.path.getsize(G+'img/'+x) for x in os.listdir(G+'img')))

