"""Страница каждой команды (komanda/*.html) и каждого РП-действия (rp/*.html). Вызывается из site.py.
Данные: komandy.json (собирает komandy.ts из книги), otvety.json (живые ответы бота), rpkor.ts (короткие слова РП).
Страниц больше тысячи, поэтому стили и скрипт у них общие, файлами, а не внутри каждой."""
import json,os,re
from obshchee import *
CMDS=json.load(open(H+'komandy.json',encoding='utf-8')); OTV=json.load(open(H+'otvety.json',encoding='utf-8'))
EL=H+'../../supabase/functions/eltar/'
KOR=json.loads(re.search(r'= (\{.*\});',open(EL+'rpkor.ts',encoding='utf-8').read(),re.S)[1])
TR=dict(re.findall(r'([а-яё]): "(\w*)"',open(EL+'slug.ts',encoding='utf-8').read()))
N=lambda x:x.lower().replace('ё','е').strip()
TOLKO_RP=set(map(N,re.search(r'RP_ONLY = new Set\(`([^`]+)`',open(EL+'rp.ts',encoding='utf-8').read())[1].split('|')))
RANG={m[1]:(int(m[2]),m[3]) for m in re.finditer(r'(\w+): \{ d: (\d), name: "([^"]+)"',open(EL+'chat2.ts',encoding='utf-8').read())}
RIM=re.search(r'RANK_NAME = \[(.*?)\]',open(EL+'chat2.ts',encoding='utf-8').read())[1].replace('"','').split(', ')
def slug(s): return re.sub('-+','-',''.join(TR.get(x,x if re.match('[a-z0-9]',x) else '-') for x in s.lower())).strip('-')
def big(s): return s[:1].upper()+s[1:]
def rovno(d): return re.sub(r'^ответом[,:] ','ответом на сообщение: ',d).replace(' - ',': ')
# команда книги -> её страница. В книге беседы и админа слово одно, в игре может быть другое
KUDA_K={}
for c in CMDS:
    for w in [x for f in c['forms'] for x in f[0]]+c['sho']+c['syn']: KUDA_K.setdefault(('igra' if c['part']=='igra' else 'chat',w),c['id'])
def podr(f,c):
    i=KUDA_K.get(('igra' if f=='1-igra' else 'chat',c)); return f'<a class="podr" href="komanda/{i}.html" aria-label="Подробнее: {E(c)}"></a>' if i else ''
def rpurl(w,vz): return ('18-' if vz else '')+slug(w)

def vverh(p): return re.sub(r'(href|src)="(?!https?:|#|/|\.\./|data:)(?:\./)?([^"]*)"',r'\1="../\2"',p)
def list_(t,d,papka,f,ogi,k,telo,h1,pod,nazad,noindex=''):
    g=re.sub(r'<style>.*?</style>','<link rel="stylesheet" href="stranitsa.css">',head(t,d,f'{papka}/{f}.html',ogi,'',golova=noindex),flags=re.S)
    g=re.sub(r'<style>\s*','<link rel="stylesheet" href="stranitsa.css">',g) if '<style>' in g else g
    p=f'''{g}<body class="p-kom" data-bot="{BOT}{k}" data-gde="{'rp' if k=='rp' else 'igra' if 'igra' in nazad[0] else 'beseda'}"><a class="k-delu" href="#glavnoe">К содержанию</a>{menu(k,k).replace(' aria-current=page','')}
<div class="golova" data-qa="hero"><a class="nazad" href="{nazad[0]}">{ic("nazad")}{E(nazad[1])}</a><h1>{h1}</h1><p>{E(pod)}</p></div><main id="glavnoe" tabindex="-1">{telo}</main>
{podval(k,k)}<script src="stranitsa.js" defer></script></body></html>'''
    return vverh(p)
def ryad(c,d,m=''): return f'<li data-qa="row">{cmd(c)}<p>{E(d)}{m}</p></li>'
def blok(z,t): return f'<section class="bl"><h2>{z}</h2>{t}</section>'
def slova(l): return '<p class="sl">'+''.join(cmd(x) for x in l)+'</p>'
def sosedi(z,l): return f'<nav class="bl ryadom" aria-label="{z}"><h2>{z}</h2><p>{"".join(f"""<a href="{u}">{E(t)}</a>""" for u,t in l)}</p></nav>'
def chat(kto,chto,otvet,knopki='',cit=''):
    return f'''<section class="bl"><h2>Как это выглядит</h2><div class="chat"><div class="perepiska"><p class="msg ya">{cit}<span>{E(chto)}</span></p><div class="msg el"><b>{kto}</b><p data-otvet>{E(otvet)}</p>{knopki}</div></div></div></section>'''
def okolo(l,i,n=8):
    """соседи по разделу: сначала следующие, потом с начала"""
    return (l[i+1:]+l[:i])[:n]

def komandy(O,og):
    os.makedirs(O+'komanda',exist_ok=True); ogi=og('svitok',O); sec={}
    for c in CMDS: sec.setdefault(c['sec'],[]).append(c)
    for c in CMDS:
        ig=c['part']=='igra'; im=c['name']; r=''; kljuchi=[]
        for f in c['forms']:
            k=f[2] if len(f)>2 else ''; m=''
            if k: n=RANG.get(k,(0,))[0]; m=f' <em>{"ранг "+str(n) if n else "админу"}</em>' if n or k=='adm' else ''; kljuchi+=[k] if n else []
            r+=''.join(ryad(x,big(rovno(f[1])),m) for x in f[0])
        gde='Напишите это слово боту в личные сообщения.' if ig else f'В беседе начните с имени: <b>Эль, {E(im)}</b>. Или короче, через черту: <b>/{E(im)}</b>'
        t=blok('Как писать',f'<p class="gde">{gde}</p><ul class="kak-p">{r}</ul>')
        if c['id'] in OTV: a=OTV[c['id']]; t+=chat('Летописец' if ig else 'Эль',a['c'] if ig or a['c'].startswith('Эль') else 'Эль, '+a['c'],a['o'])
        if c['sho']: t+=blok('Короче',slova(c['sho']))
        syn=[x for x in c['syn'] if re.match('[а-яё]',x)]
        if syn: t+=blok('То же самое',f'<p class="gde">Бот поймёт и эти слова.</p>{slova(syn)}')
        if kljuchi:
            u=list(dict.fromkeys(kljuchi)); s=''.join(f'<li><b>Ранг {n}</b> {RIM[n]}</li>' for n in sorted({RANG[k][0] for k in u}))
            t+=blok('Кому можно',f'<ul class="l">{s}</ul><p class="gde">Так настроено сразу. Поменять может админ беседы: {cmd(f"доступ {RANG[u[0]][1]} 3")}</p>')
        ryadom=okolo(sec[c['sec']],sec[c['sec']].index(c))
        if ryadom: t+=sosedi('Рядом в книге',[(f'komanda/{x["id"]}.html',x['name']) for x in ryadom])
        d0=rovno(c['forms'][0][1]); gd='в игре «Хроники Эльтара»' if ig else 'для беседы ВКонтакте'
        d=f'Команда «{im}» {gd}: {d0}.'; d=d if len(d)<195 else d[:190].rsplit(' ',1)[0]+'…'
        open(O+f'komanda/{c["id"]}.html','w',encoding='utf-8').write(list_(f'{big(im)}: команда {"игры" if ig else "бота для беседы"}'+(' ВКонтакте' if c['id'].endswith(('-v-besede','-admin')) else ''),d,'komanda',c['id'],ogi,'kniga',t,E(big(im)),big(d0),(f'kniga.html#{c["sec"]}',c['secName'])))
    print('страниц команд',len(CMDS))

def rp_stranitsy(O,og,RP,HOT,FRAZY,GOR,fraza,mat,pary):
    """RP: [(якорь, раздел, [[смайлик, слово, другие…]])], фразы и подстановка имён приходят из site.py"""
    os.makedirs(O+'rp',exist_ok=True); ogi=og('obnyat',O); n=0; bylo=set()
    for sid,razd,acts in RP+[('rp-18','Для взрослых',HOT)]:
        vz=acts is HOT
        for i,(e,w,*o) in enumerate(acts):
            u=rpurl(w,vz); assert u not in bylo,'две страницы с одним адресом: '+u; bylo.add(u)
            F=[x.split(' ',1)[1] for x in (GOR if vz else FRAZY)[w] if not re.search(mat,x)] or ['@ улыбается']
            kto,kogo=pary[1 if vz else 0]; f=lambda x:fraza(x,kto,kogo); komu=[x for x in F if '#' in x]; sam=[x for x in F if '#' not in x]
            s=KOR.get(('18 ' if vz else '')+N(w)); o=[x for x in o if not re.search(mat,x)]
            r='' if N(w) in TOLKO_RP or vz else ryad(w,'Ответом на сообщение человека, без приписки.')
            r+=ryad('рп '+w,'Ответом на сообщение. Или с упоминанием человека в той же строке.')
            if s: r+=ryad('рп '+s,'То же самое, но короче.')
            r+=ryad(f'рп {w} с праздником!','Ваши слова встанут после действия.')
            if not vz: r+=ryad(f'рп {w} всех','Сразу со всей беседой.')
            t=chat('Эль','рп '+(s or w),f'{e} {f(F[0])}','',f'<q><b>{kogo["@"]}</b>Как у вас дела?</q>')
            t+=blok('Как писать',f'<ul class="kak-p">{r}</ul>')
            if len(F)>1: t+=blok('Что ещё напишет бот','<p class="gde">Каждый раз выбирает случайно.</p><ul class="l">'+''.join(f'<li>{E(f(x))}</li>' for x in komu+sam if x!=F[0])+'</ul>')
            if o: t+=blok('То же самое',slova([x if N(x) not in TOLKO_RP and not vz else 'рп '+x for x in o]))
            t+=sosedi('Ещё из раздела',[(f'rp/{rpurl(x[1],vz)}.html',f'{x[0]} {x[1]}') for x in okolo(acts,i)])
            if vz: t=f'<div class="ask bl"><p>Здесь пошлые шутки. Открывайте, только если вам есть 18.</p><button class="kn v" id="adult" type="button">Мне есть 18, показать</button><noscript><p>Страница откроется, если включить в браузере JavaScript.</p></noscript></div><div id="vzr" hidden>{t}</div>'
            d=f'РП-действие для взрослых в боте для бесед ВКонтакте «Хроники Эльтара».' if vz else f'РП-действие «{w}» для беседы ВКонтакте: как написать и что ответит бот. Например: {f(F[0])}'
            open(O+f'rp/{u}.html','w',encoding='utf-8').write(list_(f'РП «{w}»'+(' 18+' if vz else ': действие для беседы'),d if len(d)<195 else d[:190].rsplit(' ',1)[0]+'…','rp',u,ogi,'rp',t,f'<i aria-hidden="true">{e}</i> {E(big(w))}','РП-действие для беседы',(f'rp.html#{sid}',razd),'<meta name="robots" content="noindex">' if vz else '')); n+=1
    print('страниц РП',n)
def obshchie(O):
    open(O+'stranitsa.css','w',encoding='utf-8').write(stil('osnova')+stil('vnutri')+stil('komanda'))
    open(O+'sila.js','w',encoding='utf-8').write(skript('sila'))
    open(O+'stranitsa.js','w',encoding='utf-8').write(skript('obshchee')+skript('kopiya')+skript('komanda'))
