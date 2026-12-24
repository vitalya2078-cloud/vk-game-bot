import json,re,html,subprocess
O='/tmp/claude-0/s/377766152836/scratchpad/gv/'; F=O+'../gaid/site/fonts/'
N={'501':'Маша','602':'Дима','603':'Лена','604':'Костя'}
FONT=''.join(f"@font-face{{font-family:{n};src:url(file://{F}{p}-{k}-{w}-normal.woff2);unicode-range:{r}}}" for n,p,w in(('S','alegreya-sc',800),('R','alegreya',700)) for k,r in(('cyrillic','U+0400-045F'),('latin','U+0000-00FF,U+2000-206F')))
CSS=FONT+'''*{box-sizing:border-box}body{margin:0;background:#e4e8f4}
.b{position:relative;width:1280px;height:480px;overflow:hidden;margin-bottom:20px;color:#fff4d6}.b.o{height:720px}
.bg{position:absolute;inset:-30px;background:url(file://'''+O+'''oform/osnova.jpg);background-size:1920px;filter:blur(7px) saturate(1.1)}
.b:before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(90deg,#160c42f2 20%,#160c42a8 60%,#160c4240)}
.b:after{content:"";position:absolute;inset:14px;z-index:3;border:4px solid #ffc95c;border-radius:22px;box-shadow:0 0 0 14px #1c1366,inset 0 0 0 3px #7a4410,inset 0 0 40px #0008}
.t{position:absolute;z-index:4;left:70px;top:0;bottom:0;width:600px;display:flex;flex-direction:column;justify-content:center}
.t i{font:32px/1 R;color:#a9c2ff;margin-bottom:16px}.t b{font:800 78px/1.02 S;color:#ffc84f;background:linear-gradient(#fff0aa,#ffac28);-webkit-background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 4px 0 #3e1c10) drop-shadow(0 0 12px #150a3c)}
.p{position:absolute;z-index:4;right:64px;top:50%;transform:translateY(-50%) rotate(1.5deg);width:480px;height:324px;border-radius:20px;background-size:cover;background-position:center;border:6px solid #ffc95c;box-shadow:0 0 0 4px #5b2d10,0 16px 40px #000a}
.o .bg{filter:none;inset:0;background-size:1280px;background-position:0 -60px}.o:before{background:linear-gradient(#160c4288,#160c4200 40%,#160c42f0 78%)}.o .t{left:60px;right:60px;width:auto;text-align:center;justify-content:flex-end;padding-bottom:52px}.o .t b{font-size:92px}.o .t i{font-size:40px;color:#fff4d6;margin:14px 0 0}
.e{width:640px;padding:22px;margin-bottom:21px;min-height:10px;background:#e4e8f4 url(none);font:18px/1.42 "Noto Sans","DejaVu Sans","Noto Color Emoji",system-ui,sans-serif;color:#1d2130}
.m{display:flex;gap:10px;margin:0 0 12px}.m.me{justify-content:flex-end}.a{flex:0 0 42px;height:42px;border-radius:50%;background-size:cover;display:grid;place-items:center;color:#fff;font-weight:700}.w{max-width:490px;background:#fff;border-radius:16px 16px 16px 5px;padding:10px 15px 12px;white-space:pre-wrap;box-shadow:0 1px 2px #0002;overflow-wrap:break-word}.me .w{background:#cfe0ff;border-radius:16px 16px 5px 16px}.w u{display:block;text-decoration:none;font-weight:700;font-size:16px;color:#2b4cc4;margin-bottom:2px}.w a{color:#2b5fb8}.q{border-left:3px solid #6f8ae0;padding-left:9px;margin:4px 0 7px;font-size:16px;color:#555e75}
.k{display:flex;gap:7px;margin-top:8px}.k span{flex:1;text-align:center;background:#e6ebf7;border-radius:9px;padding:9px 6px;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;color:#24407f}.k span.g{background:#3fa65a;color:#fff}.k span.r{background:#d5463c;color:#fff}.k span.p1{background:#3d6fd1;color:#fff}'''
Z=[('z-ustanovka','beseda','шаг 1','Добавить в беседу'),('z-admin','shchit','шаг 2','Права админа'),('z-master','kak-igrat','шаг 3','Первая настройка'),('z-nastroyki','komandy','шаг 4','Настройки кнопками'),('z-privet','rp','для новичков','Приветствие и правила'),('z-zashchita','boss','порядок','Защита от спама'),('z-rangi','kubok','команда беседы','Помощники и ранги'),('z-igry','bez-boev','отдых','Игры и РП'),('z-nabory','saga','готовые рецепты','Три набора настроек'),('z-pomoshch','z','если застряли','Что-то не работает?')]
h=[f'<!DOCTYPE html><meta charset=utf-8><style>{CSS}</style><div class="b o" id="b-oblozhka"><div class="bg"></div><div class="t"><b>Летописец в беседе</b><i>как поставить и настроить</i></div></div>']
for f,p,i,t in Z: h.append(f'<div class="b" id="b-{f}"><div class="bg" style="background-position:{-(sum(map(ord,f))%7)*90}px {-(len(f)%4)*70-120}px"></div><div class="t"><i>{i}</i><b>{t}</b></div><div class="p" style="background-image:url(file://{O}ustanovka/raw/{p}.jpg)"></div></div>')
E={o['k']:o for o in json.load(open('ekr.json'))}
esc=lambda s:re.sub(r'\[id(\d+)\|[^\]]*\]',lambda m:f'<a>{N.get(m[1],"Гость")}</a>',html.escape(s,quote=False))
def kb(k,only=None):
    k=json.loads(k) if isinstance(k,str) else k
    if not k or not k.get('inline'): return ''
    C={'positive':'g','negative':'r','primary':'p1'}
    return ''.join('<div class="k">'+''.join(f'<span class="{C.get(b.get("color"),"")}">{html.escape(b["action"]["label"])}</span>' for b in r)+'</div>' for r in k['buttons'])
def bot(m,k=None): return f'<div class="m"><div class="a" style="background-image:url(file://{O}oform/avatarka.jpg)"></div><div class="w"><u>Хроники Эльтара</u>{esc(m)}{kb(k)}</div></div>'
COL={'Маша':'#b4538f','Дима':'#3f8a63','Лена':'#8a6bd0'}
def man(n,s,q=None,me=False):
    qq=f'<div class="q"><b>{q[0]}</b><br>{q[1]}</div>' if q else ''
    return f'<div class="m {"me" if me else ""}">'+('' if me else f'<div class="a" style="background:{COL[n]}">{n[0]}</div>')+f'<div class="w">{"" if me else f"<u>{n}</u>"}{qq}{html.escape(s)}</div></div>'
r=lambda k,i=0:E[k]['r'][i]
st=[r('proverka')[0].replace('Сообщений: 2','Сообщений: 248').replace('Репутация: 0','Репутация: 12'),None]
PR=json.load(open('pr.json'))
SC={'e-master':bot(*r('master',1))+bot(*r('master2',1)),'e-proverka':''.join(man('Маша',PR[k][0],me=True)+''.join(bot(m) for m in PR[k][1]) for k in ('p1','p2','p3')),
'e-nastroyki':man('Маша',E['nastroyki']['s'],me=True)+bot(*r('nastroyki')),
'e-pravila':man('Маша',E['pravila']['s'],me=True)+bot(*r('pravila'))+man('Дима',E['pravila2']['s'])+bot(*r('pravila2')),
'e-privet':man('Маша',E['privet0']['s'],me=True)+bot(*r('privet0'))+bot(*r('privet')),
'e-mut':man('Маша',E['mut']['s'],('Дима','КУПИТЕ КУПИТЕ КУПИТЕ'),True)+bot(*r('mut')),
'e-varn':man('Маша',E['varn']['s'],('Дима','Заходите в мой канал!'),True)+bot(*r('varn')),
'e-rp':man('Лена',E['rp']['s'],('Дима','всем привет'))+bot(r('rp')[0].replace('[id602|Игрок602]','Диму'),r('rp')[1])}
h+=[f'<div class="e" id="b-{k}">{v}</div>' for k,v in SC.items()]
open('img.html','w').write(''.join(h))
open('img.cjs','w').write("const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();for(const [q,s] of [['.b',1],['.e',2]]){const p=await b.newPage({viewport:{width:1280,height:900},deviceScaleFactor:s});await p.goto('file://'+__dirname+'/img.html');await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(500);for(const e of await p.$$(q)){const i=(await e.getAttribute('id')).slice(2);await e.screenshot({path:__dirname+'/img/'+i+'.jpg',type:'jpeg',quality:91})}}await b.close()})()")
subprocess.run(['node','img.cjs'],check=True)
