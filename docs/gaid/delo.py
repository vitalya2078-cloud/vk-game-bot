"""Страница delo.html «Своё дело»: рынок дня, работы, счёт вложений, имущество, собрания, артель.
Вызывается из sait.py. Все числа из delo.json (его пишет delo.ts прямо из правил бота), оформление в stili/delo.css, оживление в skripty/delo.js."""
import json
from obshchee import *
from glavnaya import kart
from mir import tropa
X=json.load(open(H+'delo.json',encoding='utf-8'))
# знаки без цветного вида по умолчанию (щит, весы, ключ) просим показать цветными
for r in('jobs','farm','biz','props','tools','rare'):
    for x in X[r]: x['e']+='' if len(x['e'])>1 or ord(x['e'])>0x1F000 and x['e'] not in '🛡🏘🌬🗝' else '\ufe0f'
X['titles']=[[n,e+('\ufe0f' if e=='⚖' else ''),t] for n,e,t in X['titles']]
D=X['D']
N=lambda n:f'{round(n):,}'.replace(',','\u00a0')
LK='https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/lk'
RAZDELY=[('nachalo','С чего начать'),('raboty','Работы'),('schetovod','Счёт вложений'),('imuschestvo','Имущество'),('sobraniya','Собрания и базар'),('artel','В беседе')]
def telo_(t): return t[0].upper()+t[1:]
def delo(O):
    bot=lambda t='Открыть своё дело':f'<a class="kn" data-qa="cta-bot" href="{BOT}delo">{t}</a>'
    rab=''.join(f'<li><i aria-hidden="true">{j["e"]}</i><div><h3>{j["n"]}</h3><p>{telo_(j["t"])}</p></div><p class="plata"><b>{j["pay"]}</b> за смену</p><p class="kogda">{"сразу" if not j["need"] else f"после {j["need"]} смен"}</p></li>' for j in X['jobs'])
    shag=lambda n,k,x,dop='':f'<li data-r="{k}:{x["k"]}"><span class="im"><i aria-hidden="true">{x["e"]}</i><span><b>{x["n"]}</b><small>{n}</small></span></span>{dop}<span class="sch"><button type="button" data-d="-1" aria-label="{x["n"]}: меньше">−</button><output>0</output><button type="button" data-d="1" aria-label="{x["n"]}: больше">+</button></span></li>'
    fer=''.join(shag(f'от {N(x["cost"])} крон','f',x) for x in X['farm'])
    biz=''.join(shag(f'от {N(x["cost"])} крон','b',x,f'<button type="button" class="upr" aria-pressed="false" aria-label="{x["n"]}: управляющий">управляющий</button>') for x in X['biz'])
    imu=''.join(f'<li><button type="button" data-p="{x["k"]}" aria-pressed="false"><i aria-hidden="true">{x["e"]}</i><b>{x["n"]}</b><small>{N(x["cost"])}</small></button></li>' for x in X['props'])
    def tr(x):
        g=x['go']; st=''.join(f'<li><span>{telo_(u)}</span><b>{N(g["pay"]*(1+D["levelPay"]*(i+1)))}</b></li>' for i,u in enumerate(x['up']))
        return f'<li><p class="zn" aria-hidden="true">{x["e"]}</p><h3>{x["n"]}</h3><p>{N(x["cost"])} крон. Рейс {plural(g["h"],"час","часа","часов")}, около {N(g["pay"])}.</p><ol>{st}</ol></li>'
    trans=''.join(tr(x) for x in X['props'] if x.get('go'))
    doma=''.join(f'<li><i aria-hidden="true">{x["e"]}</i><div><h3>{x["n"]}</h3><p>{N(x["cost"])} крон. {f"Жильцы платят {x["rent"]} в час." if x.get("rent") else f"Прибавляет {round(x["all"]*100)}% ко всему доходу."}</p></div></li>' for x in X['props'] if not x.get('go'))
    polki=''.join(f'<li><h3>{s}</h3><ul>{"".join(f"<li><i aria-hidden=true>{r["e"]}</i><span>{r["n"]}</span><b>{N(r["v"])}</b></li>" for r in X["rare"] if r["set"]==i)}</ul></li>' for i,s in enumerate(X['sets']))
    tit=''.join(f'<li><i aria-hidden="true">{e}</i><b>{t}</b><span>{"с первого дня" if not n else f"от {N(n)}"}</span></li>' for n,e,t in X['titles'])
    slovo=lambda c,t:f'<li>{cmd(c)}<span>{t}</span></li>'
    telo=f'''<div class="golova" data-qa="hero"><h1>Своё дело</h1></div>
<main id="glavnoe" tabindex="-1">
<section class="pervyy"><div class="p-vid">{kart("bs-rynok",O,"Рыночная площадь Эльтара",tel="bs-rynok-tel",lazy=False)}</div>
<div class="p-t"><p>Начните со ста крон и смены грузчика. Закончите верфью, замком и артелью на всю беседу. Героя создавать не нужно, драться тоже.</p><div class="dve">{bot()}<a class="dal" href="#schetovod">Посчитать доход</a></div></div>
<aside class="segodnya" id="segodnya" hidden aria-label="Сегодня на рынке"><h2>Сегодня в Эльтаре</h2><p id="vest"></p><p class="ts">Урожай из амбара берут за <b id="tsena"></b> цены. <span id="sovet"></span></p><ol id="nedelya" aria-label="Цена урожая за неделю, в процентах"></ol></aside></section>
<section class="moe" id="moe" data-vid="gost" aria-label="Моё хозяйство"><div class="vnutri"><h2>Моё хозяйство</h2>
<div class="m-gost"><p>Войдите через ВКонтакте и увидите свои кроны, ферму, корабли и героя. Всё прямо из бота.</p><button type="button" class="kn" id="voyti">Войти через ВКонтакте</button><p class="m-osh" role="alert" hidden></p><p class="m-mel">Сохраняем только номер вашей страницы. Пароль и сообщения нам не видны.</p></div>
<div class="m-dom" hidden></div></div></section>
{tropa(RAZDELY,bot("Открыть").replace('class="kn"','class="kn m"').replace(' data-qa="cta-bot"',''))}
<section class="sek nachalo" id="nachalo"><div class="vnutri"><h2>Первый вечер</h2><p class="vvodka">Напишите боту в личные сообщения. Слова можно нажать, они скопируются.</p>
<ol class="shagi"><li><div>{cmd("паёк")} Заберите {D["ration"]} крон. Каждый день подряд прибавляет ещё по {D["rationStep"]}, до {D["rationMax"]}.</div></li><li><div>{cmd("на смену")} Плата сразу в кошелёк. Раз в час, до {D["shifts"]} смен в день.</div></li><li><div>{cmd("улов")} Закиньте сеть. Клюёт раз в три часа, и сапог тоже улов.</div></li><li><div>{cmd("ферма")} Купите грядку за {X["farm"][0]["cost"]} крон. С этого вечера что-то растёт само.</div></li></ol>
<ol class="tituly" aria-label="Звания по нажитому">{tit}</ol></div></section>
<section class="sek svet raboty" id="raboty"><div class="vnutri"><h2>Семь работ</h2><p class="vvodka">Чем дольше держитесь одного ремесла, тем лучше платят: от новичка до легенды ремесла прибавка 40%.</p><ul class="rab">{rab}</ul></div></section>
<section class="sek schetovod" id="schetovod"><div class="vnutri"><h2>Счёт вложений</h2><p class="vvodka">Соберите хозяйство мечты и посмотрите, когда оно окупится. Цены те же, что в боте.</p>
<noscript><p>Чтобы посчитать, включите в браузере JavaScript.</p></noscript>
<div id="schet" hidden><div class="vybor"><h3>Ферма, мест</h3><ul class="ryady">{fer}</ul><h3>Бизнес, ступень</h3><ul class="ryady">{biz}</ul><h3>Имущество</h3><ul class="imu">{imu}</ul></div>
<div class="itog" role="status"><dl><div class="gl"><dt>В сутки</dt><dd><b id="i-sutki">0</b> крон</dd></div><div><dt>В час</dt><dd id="i-chas">0</dd></div><div><dt>Вложено</dt><dd id="i-cena">0</dd></div><div><dt>Окупится за</dt><dd id="i-srok"></dd></div></dl><button type="button" class="kn v" id="s-nulya">Начать с нуля</button></div></div>
<p class="melko">Считаем, что вы забираете доход вовремя: ферма и касса копят {D["cap"]} часов, с управляющим касса копит сутки, а он берёт себе {round(D["wage"]*100)}%. Рейсы посчитаны подряд, ремонт уже вычтен. Смены и улов сюда не входят.</p></div></section>
<section class="sek imuschestvo" id="imuschestvo"><div class="i-vid">{kart("gl-home",O)}</div><div class="vnutri"><h2>Имущество, которое работает</h2><p class="vvodka">Повозка и корабли ходят в рейсы, изнашиваются и ждут ремонта. Каждое улучшение поднимает выручку на четверть.</p>
<ul class="trans">{trans}</ul><ul class="doma">{doma}</ul></div></section>
<section class="sek svet sobraniya" id="sobraniya"><div class="vnutri"><h2>Собрания и базар</h2><p class="vvodka">Редкие вещи попадаются на сменах, в улове и в рейсах. Соберёте полку целиком, и весь доход вырастет на {round(X["setAll"]*100)}%.</p>
<ul class="polki">{polki}</ul><div class="bazar"><div><h3>Лишнее продайте</h3><p>Выставьте вещь на базар за свою цену. Купят, и кроны придут сами. Базар берёт десятую часть.</p></div><div><h3>Недостающее закажите</h3><p>Оставьте заявку «ищу», кроны подождут в ней три дня. Кто-нибудь принесёт вещь, а нет, так всё вернётся.</p></div><div><h3>Урожай придержите</h3><p>Скупщик у ворот всегда даёт полную цену. Из амбара можно продать дороже, если дождаться хорошего дня: рынок гуляет от {min(X["prices"])} до {max(X["prices"])}%.</p></div></div></div></section>
<section class="sek artel" id="artel"><div class="a-vid">{kart("gl-tavern",O)}</div><div class="vnutri"><h2>Артель на всю беседу</h2><p class="vvodka">Позовите Эля к друзьям: кошелёк у каждого общий с личкой, а дело появляется одно на всех. Отработали заказ недели, и до понедельника смены и улов у вас богаче на {round(D["orderBonus"]*100)}%.</p>
<ul class="slova">{slovo("на смену","отработать, смена пойдёт и в заказ беседы")}{slovo("улов","закинуть сеть прямо в чате")}{slovo("Эль, артель","уровень, заказ недели и кто больше вложил")}{slovo("артель вложить 100","помочь общему делу")}{slovo("передать 100 крон","ответом на сообщение человека")}{slovo("топ богачей","самые состоятельные в беседе")}</ul>
<div class="dve"><a class="kn" data-qa="cta-chat" href="{DOB}">Позвать в беседу</a>{bot("Начать одному").replace('class="kn"','class="kn v"')}</div></div></section>
</main>'''
    js=skript('kopiya')+skript('tropa').replace('@KONETS@','{}')+skript('delo').replace('@DELO@',json.dumps({k:X[k] for k in('D','farm','biz','props','news','prices','rare','tools')},ensure_ascii=False,separators=(',',':')))
    js+=skript('moe').replace('@API@',LK).replace('@BOT@',BOT)
    return telo,js
