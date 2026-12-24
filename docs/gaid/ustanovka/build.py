import re,html,base64,io
from PIL import Image
inl=lambda s:re.sub(r'(https://[\w./#-]*[\w/])',r'<a href="\1">\1</a>',re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False)))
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
        n+=1;im=Image.open(f'img/{l[1:]}.jpg');q=io.BytesIO();im.save(q,'JPEG',quality=86);d=base64.b64encode(q.getvalue()).decode();im.save(f'out/{n:02d}-{l[1:]}.jpg',quality=92)
        out.append(f'<p data-m hidden>[картинка {n}]</p><figure data-x><img src="data:image/jpeg;base64,{d}" alt="Картинка {n}"><a download="{n:02d}-{l[1:]}.jpg" href="data:image/jpeg;base64,{d}">Скачать картинку {n}</a></figure>')
    elif l.startswith('> '): out.append(f'<blockquote>{inl(l[2:])}</blockquote>')
    else: out.append(f'<p>{inl(l)}</p>')
close()
css='''body{margin:0;background:#e9ebef;color:#1c1d20;font:18px/1.6 system-ui,sans-serif}.bar{position:sticky;top:0;z-index:2;background:#1b1430;color:#f6e6c4;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;justify-content:center;align-items:center}.bar button{font:600 16px system-ui;padding:11px 18px;border:0;border-radius:8px;background:#d9a441;color:#231405;cursor:pointer}article{max-width:680px;margin:auto;background:#fff;padding:28px clamp(16px,5vw,44px) 60px}h1{font-size:32px;line-height:1.2;margin:0 0 20px}h2{font-size:26px;line-height:1.25;margin:44px 0 14px}h3{font-size:20px;margin:28px 0 8px}p{margin:12px 0}ul,ol{padding-left:24px;margin:10px 0}li{margin:7px 0}blockquote{margin:20px 0;padding:4px 0 4px 18px;border-left:4px solid #d9a441;font-size:20px}figure{margin:18px 0}figure img{width:100%;display:block;border-radius:6px}figure a{display:inline-block;padding:9px 0;font-size:15px;color:#2a5885}'''
js='''const say=(b,t)=>{const o=b.dataset.t??=b.textContent;b.textContent=t;setTimeout(()=>b.textContent=o,1800)};
async function put(b,h,t){try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([h],{type:'text/html'}),'text/plain':new Blob([t],{type:'text/plain'})})]);say(b,'Скопировано')}catch{const d=document.createElement('div');d.innerHTML=h;d.style.cssText='position:absolute;left:-9999px';document.body.append(d);const r=document.createRange();r.selectNodeContents(d);const s=getSelection();s.removeAllRanges();s.addRange(r);const ok=document.execCommand('copy');s.removeAllRanges();d.remove();say(b,ok?'Скопировано':'Не вышло, выделите текст вручную')}}
document.querySelector('#h').onclick=e=>put(e.target,document.querySelector('h1').textContent,document.querySelector('h1').textContent);
document.querySelector('#a').onclick=e=>{const c=document.querySelector('#t').cloneNode(true);c.querySelectorAll('[data-x]').forEach(x=>x.remove());c.querySelectorAll('[data-m]').forEach(x=>x.hidden=false);put(e.target,c.innerHTML,c.innerText)}'''
open('ustanovka.html','w').write(f'<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Гайд: Летописец в беседе</title><style>{css}</style><div class="bar"><button id="h">1. Копировать заголовок</button><button id="a">2. Копировать статью</button></div><article><h1>{html.escape(title,quote=False)}</h1><div id="t">{"".join(out)}</div></article><script>{js}</script></html>')
