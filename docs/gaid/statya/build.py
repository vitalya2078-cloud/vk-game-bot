# Картинки статьи (kartinki/) и её копия для вставки в редактор ВК. В сборке сайта не участвует, запуск из этой папки, нужен playwright.
import re,html,base64,io,os
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__))+'/'; A=H+'../../../assets/'
B=[('oblozhka','loc_8','Хроники Эльтара','что это за бот и как им пользоваться','50% 40%'),('1-chto-za-bot','loc_1','Что это за бот','','50% 45%'),('2-kak-nachat','forge','Как начать играть','','50% 60%'),('3-komandy-igry','treasure','Команды игры','','50% 45%'),('4-v-besedu','quests','Как поставить в беседу','','50% 45%'),('5-komandy-besedy','tavern','Команды для беседы','','50% 40%'),('6-adminu','guard','Для админа беседы','','50% 20%'),('7-voprosy','alch','Если что-то не работает','','50% 45%')]
F=H+'../shrifty/'
C='<svg class="{k}" viewBox="0 0 64 64"><path d="M3 62V17C3 9 9 3 17 3h45"/><path d="M10 62V24c0-8 6-14 14-14h38"/><path d="M10 34c12 0 24-12 24-24M18 18l9 9"/><circle cx="30" cy="30" r="3.2"/><circle cx="17" cy="17" r="2.4"/></svg>'
o=[f'''<!DOCTYPE html><meta charset=utf-8><style>@font-face{{font-family:S;src:url(file://{F}alegreya-sc-cyrillic-800-normal.woff2);unicode-range:U+0400-045F}}@font-face{{font-family:S;src:url(file://{F}alegreya-sc-latin-800-normal.woff2);unicode-range:U+0000-00FF}}@font-face{{font-family:R;src:url(file://{F}alegreya-cyrillic-400-normal.woff2)}}
body{{margin:0;background:#000}}.b{{position:relative;width:1280px;height:500px;overflow:hidden;margin-bottom:20px;color:#ffe2a0;display:flex;align-items:flex-end;justify-content:center;text-align:center}}.b.o{{height:720px}}.b img{{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}}.b:before{{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(#120b2222 35%,#120b22f0)}}.b:after{{content:"";position:absolute;inset:0;z-index:2;border:10px solid #2a1a14;outline:3px solid #d9a441;outline-offset:-15px}}
.t{{position:relative;z-index:3;padding:0 60px 46px;font:800 84px/1 S;text-shadow:0 3px 0 #5b3510,0 4px 30px #000,0 0 60px #000}}.o .t{{font-size:132px;padding-bottom:64px}}.t i{{display:block;font:46px/1.2 R;color:#fff0d2;text-shadow:0 2px 12px #000;margin-top:14px}}
svg{{position:absolute;z-index:3;width:78px;fill:none;stroke:#d9a441;stroke-width:2.4}}circle{{fill:#b3282a;stroke:none}}.tl{{left:20px;top:20px}}.tr{{right:20px;top:20px;transform:scaleX(-1)}}.bl{{left:20px;bottom:20px;transform:scaleY(-1)}}.br{{right:20px;bottom:20px;transform:scale(-1)}}</style>''']
for f,a,t,s,p in B:
    o.append(f'<div class="b {"o" if s else ""}" id="b-{f}"><img src="file://{A}media/{a}.jpg" style="object-position:{p}">{"".join(C.format(k=k) for k in("tl","tr","bl","br"))}<div class="t">{t}{f"<i>{s}</i>" if s else ""}</div></div>')
open('banner.html','w').write(''.join(o))
import subprocess
open('b.cjs','w').write("const {chromium}=require('playwright');(async()=>{const b=await chromium.launch(),p=await b.newPage({viewport:{width:1280,height:900}});await p.goto('file://'+__dirname+'/banner.html');await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(400);for(const e of await p.$$('.b')){const i=(await e.getAttribute('id')).slice(2);await e.screenshot({path:__dirname+'/kartinki/'+i+'.jpg',type:'jpeg',quality:92})}await b.close()})()")
subprocess.run(['node','b.cjs'],check=True)
for f in os.listdir('kartinki'):  # сайту нужны webp
    if f.endswith('.jpg') and f!='oblozhka.jpg': Image.open('kartinki/'+f).save('kartinki/'+f[:-4]+'.webp',quality=84,method=6)
inl=lambda s:re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
out=[];mode=None;title='';n=0
def close():
    global mode
    if mode: out.append(f'</{mode}>');mode=None
for l in open('text.md').read().split('\n'):
    if not l.strip(): close();continue
    m=re.match(r'(\d\. |- )(.*)',l)
    if m:
        k='ol' if m[1][0].isdigit() else 'ul'
        if mode!=k: close();out.append(f'<{k}>');mode=k
        out.append(f'<li>{inl(m[2])}</li>');continue
    close()
    if l.startswith('# '): title=l[2:]
    elif l.startswith('## '): out.append(f'<h2>{inl(l[3:])}</h2>')
    elif l.startswith('### '): out.append(f'<h3>{inl(l[4:])}</h3>')
    elif l.startswith('!'):
        n+=1;d=base64.b64encode(open(f'kartinki/{l[1:]}.jpg','rb').read()).decode()
        out.append(f'<figure data-x><img src="data:image/jpeg;base64,{d}" alt="Картинка {n}"><a download="{l[1:]}.jpg" href="data:image/jpeg;base64,{d}">Скачать картинку {n}</a></figure>')
    elif l.startswith('> '): out.append(f'<blockquote>{inl(l[2:])}</blockquote>')
    else: out.append(f'<p>{inl(l)}</p>')
close()
css='''body{margin:0;background:#e9ebef;color:#1c1d20;font:18px/1.6 system-ui,sans-serif}.bar{position:sticky;top:0;z-index:2;background:#1b1430;color:#f6e6c4;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;justify-content:center;align-items:center}.bar button{font:600 16px system-ui;padding:11px 18px;border:0;border-radius:8px;background:#d9a441;color:#231405;cursor:pointer}article{max-width:680px;margin:auto;background:#fff;padding:28px clamp(16px,5vw,44px) 60px}h1{font-size:32px;line-height:1.2;margin:0 0 20px}h2{font-size:26px;line-height:1.25;margin:44px 0 14px}h3{font-size:20px;margin:28px 0 8px}p{margin:12px 0}ul,ol{padding-left:24px;margin:10px 0}li{margin:7px 0}blockquote{margin:20px 0;padding:4px 0 4px 18px;border-left:4px solid #d9a441;font-size:20px}figure{margin:18px 0}figure img{width:100%;display:block;border-radius:6px}figure a{display:inline-block;padding:9px 0;font-size:15px;color:#2a5885}'''
js='''const say=(b,t)=>{const o=b.dataset.t??=b.textContent;b.textContent=t;setTimeout(()=>b.textContent=o,1800)};
async function put(b,h,t){try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([h],{type:'text/html'}),'text/plain':new Blob([t],{type:'text/plain'})})]);say(b,'Скопировано')}catch{const d=document.createElement('div');d.innerHTML=h;d.style.cssText='position:absolute;left:-9999px';document.body.append(d);const r=document.createRange();r.selectNodeContents(d);const s=getSelection();s.removeAllRanges();s.addRange(r);const ok=document.execCommand('copy');s.removeAllRanges();d.remove();say(b,ok?'Скопировано':'Не вышло, выделите текст вручную')}}
document.querySelector('#h').onclick=e=>put(e.target,document.querySelector('h1').textContent,document.querySelector('h1').textContent);
document.querySelector('#a').onclick=e=>{const c=document.querySelector('#t').cloneNode(true);c.querySelectorAll('[data-x]').forEach(x=>x.remove());put(e.target,c.innerHTML,document.querySelector('#t').innerText)}'''
open('statya.html','w').write(f'<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Статья о боте</title><style>{css}</style><div class="bar"><button id="h">1. Копировать заголовок</button><button id="a">2. Копировать статью</button></div><article><h1>{html.escape(title,quote=False)}</h1><div id="t">{"".join(out)}</div></article><script>{js}</script></html>')
