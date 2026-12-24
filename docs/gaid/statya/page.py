import re,html,os,shutil,runpy
from PIL import Image
S='/tmp/claude-0/s/377766152836/scratchpad/'; O=S+'pages/gaid/statya/'; os.makedirs(O,exist_ok=True)
src=open(S+'gaid/site.py').read(); css=re.search(r"css='''(.*?)'''",src,re.S)[1].replace('url(fonts/','url(../fonts/').replace('url(img/','url(../img/')
CORN=re.search(r"CORNER='(.*?)'\n",src)[1]; CORN=''.join(CORN.format(k=k) for k in('tl','tr','bl','br'))
RULE=re.search(r"RULE='(.*?)'\n",src)[1]
for f in os.listdir('kartinki'):
    im=Image.open('kartinki/'+f); im.save(O+f[:-4]+'.webp',quality=84,method=6)
shutil.copy('kartinki/oblozhka.jpg',O+'oblozhka.jpg')
U='https://vitalya2078-cloud.github.io/vk-game-bot/gaid/'
def inl(s):
    s=re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
    s=s.replace('«Книга Летописца», там их больше и работает поиск: vitalya2078-cloud.github.io/vk-game-bot/gaid','<a href="../">«Книга Летописца»</a>, там их больше и работает поиск.')
    return s.replace(': vk.me/club244347792','.')
out=[];toc='';mode=None;pend='';n=0;opened=False
def close():
    global mode
    if mode: out.append(f'</{mode}>');mode=None
for l in open('text.md').read().split('\n'):
    if not l.strip(): close();continue
    m=re.match(r'(\d\. |- )(.*)',l)
    if m:
        k='ol' if m[1][0].isdigit() else 'ul'
        if mode!=k: close();out.append('<ol class="steps">' if k=='ol' else '<ul class="l">');mode=k
        out.append(f'<li><span>{inl(m[2])}</span></li>');continue
    close()
    if l.startswith('# '): title=l[2:]
    elif l.startswith('## '):
        n+=1;pend=l[3:];toc+=f'<a href="#r{n}">{inl(pend)}</a>'
        if opened: out.append('</section>')
        opened=True;out.append(f'<section id="r{n}">')
    elif l.startswith('### '): out.append(f'<h4>{inl(l[4:])}</h4>')
    elif l.startswith('!'):
        if n: out.append(f'<h3 class="ban"><img src="{l[1:]}.webp" width="1280" height="500" alt="{html.escape(pend)}" {"loading=lazy" if n>1 else ""}></h3>')
    elif l.startswith('> '): out.append(f'<blockquote>{inl(l[2:])}</blockquote>')
    elif n==0: lead=inl(l)
    else: out.append(f'<p>{inl(l)}</p>')
close();out.append('</section>')
css+='''.hero{min-height:min(60vh,480px);background-image:linear-gradient(#17122b22 20%,#17122be6 78%,var(--night)),url(../img/loc_8.webp)}.hero h1{font-size:clamp(40px,9vw,80px)}main{margin-top:-60px}.book{display:block!important}
.lead{max-width:34em;margin:12px auto;text-align:center}.ban{margin:0 0 20px}.ban img{width:100%;height:auto;display:block;border-radius:2px;box-shadow:0 5px 18px #3a210e66}
h4{font:800 25px/1.2 AlSC,serif;color:var(--red);margin:30px 0 8px}section b{color:#6d1614}.l{list-style:none;padding:0;margin:12px 0;max-width:38em}.l li{position:relative;padding:6px 0 6px 28px;border-bottom:1px dashed #8a5a1755}.l li:before{content:"";position:absolute;left:5px;top:17px;width:8px;height:8px;background:var(--red);transform:rotate(45deg)}
blockquote{margin:20px 0;padding:14px 20px;background:#fff8e2;border-left:5px solid var(--red);font-weight:700;max-width:36em}section a{color:var(--red)}.alt{display:block;margin-top:22px;color:#f6d58a}'''
p=f'''<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(title)}</title><meta name="description" content="Как начать играть, как поставить бота в беседу и какими словами с ним говорить."><meta property="og:type" content="article"><meta property="og:title" content="{html.escape(title)}"><meta property="og:description" content="Как начать играть, как поставить бота в беседу и какими словами с ним говорить."><meta property="og:url" content="{U}statya/"><meta property="og:image" content="{U}statya/oblozhka.jpg"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="720"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#17122b"><style>{css}</style></head><body>
<div class="hero"><div><h1>Хроники Эльтара</h1><p>Что это за бот и как им пользоваться</p></div></div><main><article class="book">{CORN}<header>{RULE}<p class="lead">{lead}</p><nav class="toc" aria-label="Содержание">{toc}</nav></header>{"".join(out)}</article><footer><a class="go" href="https://vk.me/club244347792?ref=statya">Открыть бота</a><a class="alt" href="../">Все команды с поиском: «Книга Летописца»</a></footer></main></body></html>'''
open(O+'index.html','w').write(p)
# запись для стены
t=[];cap=None
for l in open('text.md').read().split('\n'):
    if l.startswith('# ') or l.startswith('!') or 'рп 18' in l: continue
    l=l.replace('**','')
    if l.startswith('## '): l='\n📜 '+l[3:].upper()
    elif l.startswith('### '): l='▫ '+l[4:]
    elif l.startswith('> '): l='❗ '+l[2:]
    elif l.startswith('- '): l=re.sub(r'^- ','• ',l) if not re.match(r'- [^\w«+]',l) else l[2:]
    t.append(l)
t=re.sub(r'\n{3,}','\n\n','\n'.join(t)).strip()
t=t.replace('Это одна страничка','Это одна запись').replace(': vitalya2078-cloud.github.io/vk-game-bot/gaid',f': {U}').replace('vk.me/club244347792','https://vk.me/club244347792?ref=statya')
t=title+'\n\n'+t.replace('ищите нужный заголовок.','ищите нужный заголовок. Та же статья с картинками открывается по карточке под записью.')
open('post.txt','w').write(t); print(len(t)); print(t[:1500]); print('...'); print(t[-900:])
