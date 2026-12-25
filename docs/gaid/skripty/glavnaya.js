/* Главная: переписка, которую можно понажимать, выбор героя, земли, часы до босса, фонари.
   Ответы в сценах сняты с настоящего бота (docs/gaid/teksty/glavnaya.md), числа ударов примерные. */
(function(){
var D=document,H=D.documentElement,V=@VREMYA@,$=function(s,r){return [].slice.call((r||D).querySelectorAll(s))},shir=matchMedia('(min-width:900px)'),tiho=matchMedia('(prefers-reduced-motion:reduce)');
function rnd(a){return a[Math.floor(Math.random()*a.length)]}
function bar(h,m){var n=h<=0?0:Math.max(1,Math.round(h/m*10));return '▰'.repeat(n)+'▱'.repeat(10-n)}

/* --- вкладки: стрелки, Home, End --- */
function vkladki(sp,kak){var t=$('[role=tab]',sp);function vidny(){return t.filter(function(x){return x.offsetParent})}
  function vkl(b,fokus){t.forEach(function(x){var on=x===b;x.setAttribute('aria-selected',String(on));x.tabIndex=on?0:-1;D.getElementById(x.getAttribute('aria-controls')).hidden=!on});if(fokus)b.focus();if(kak)kak(b)}
  t.forEach(function(b){b.addEventListener('click',function(){vkl(b)})});
  sp.addEventListener('keydown',function(e){var v=vidny(),i=v.indexOf(D.activeElement),n={ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:v.length-1}[e.key];if(i<0||n===undefined)return;e.preventDefault();vkl(v[(n+v.length)%v.length],1)})}
vkladki(D.querySelector('.vkladki'),function(b){niz(D.getElementById(b.getAttribute('aria-controls')))});vkladki(D.querySelector('.vybor-k'));

/* --- переписка --- */
function niz(r){var p=(r||D).querySelector('.perepiska');if(p)p.scrollTop=p.scrollHeight}
/* до первой прокрутки переписка, классы и земли не рисуются, и их картинки не грузятся (stili/glavnaya.css) */
addEventListener('scroll',function(){H.classList.add('pokr');niz(D.querySelector('.stsena:not([hidden])'))},{once:true,passive:true});
addEventListener('resize',function(){[].forEach.call(D.querySelectorAll('.stsena,.chat'),niz)});
var S={};
/* o: {t: текст, k: ряды кнопок [подпись, цвет, действие], foto: оставить картинку, novoe: отдельным сообщением} */
function otvet(chat,o){var p=chat.querySelector('.perepiska'),m=$('[data-bot]',p).pop(),f;
  if(o.novoe){f=m;m=f.cloneNode(true);$('.klav',f).forEach(function(x){x.textContent=''});p.append(m);m.classList.add('novoe')}
  if(!o.foto)$('.pz>img,.pz>picture',m).forEach(function(x){x.remove()});
  m.querySelector('.pz>p').textContent=o.t;var k=m.querySelector('.klav');k.textContent='';
  (o.k||[]).forEach(function(r){var d=D.createElement('div');r.forEach(function(b){var e=D.createElement('button');e.type='button';e.className='k '+(b[1]||'');e.textContent=b[0];e.dataset.d=b[2];if(b[3])e.setAttribute('aria-label',b[3]);d.append(e)});k.append(d)});niz(chat);return m}

/* поход: один бой с вепрем */
S.pohod=function(){var h,ya,zam,otv,cd,z,hod;
  function kn(){return [[['🗡 Удар','sin','hit'],['🛡 Защита',zam?'zel':'','guard']],[['⚔ Сокрушение'+(cd>0?' '+cd:''),cd>0?'':'sin','skill'],['🧪 '+z,'uz','potion','Зелье, осталось '+z],['🏃','kra uz','flee','Бежать']]]}
  function vid(chto,sovet){return '🌲 Шепчущий лес\n\n🐗 Дикий вепрь (ур. 1)\n❤ '+bar(h,26)+' '+h+'/26\n\n🛡 Ваш герой (ур. 1)\n❤ '+bar(ya,130)+' '+ya+'/130\n\n'+chto+(sovet?'\n\n'+sovet:'')}
  function udar(){var s=zam?18:4+Math.floor(Math.random()*4);ya-=s;return zam?'💢 Дикий вепрь бьёт с разбега: −'+s:'🐗 Дикий вепрь атакует: −'+s}
  return function(d){
    if(d==='boy'){h=26;ya=ya>60?ya:130;zam=otv=false;cd=0;z=3;hod=1;return {t:vid('Кусты трещат. Из них выходит 🐗 Дикий вепрь.','👉 Ваш первый бой. Начните с «🗡\u00a0Удар».'),k:kn()}}
    if(d==='flee')return {t:'🏃 Вы ушли. Смелость подождёт.',k:[[['⚔ Вернуться в лес','zel','boy']]]};
    if(d==='skill'&&cd>0)return {t:vid('⚔ «Сокрушение» ещё не готово. Ходов до него: '+cd+'.'),k:kn()};
    var s='',n;hod++;if(cd>0)cd--;
    if(d==='potion'){if(!z)return {t:vid('🧪 Зелья кончились.'),k:kn()};z--;n=Math.min(130-ya,45);ya+=n;s='🧪 Горько, зато жить можно: +'+n+' ❤\n'+udar();zam=false}
    else if(d==='guard'){n=zam?4:2;ya-=n;s='🛡 Удар принят на защиту: −'+n+'. Следующий ваш сильнее!';otv=true;zam=false}
    else{n=d==='skill'?22:otv?14:8+Math.floor(Math.random()*3);if(d==='skill')cd=3;h=Math.max(0,h-n);
      s=(otv?'↩ Ответный удар! Враг открылся.\n':'')+(d==='skill'?'💥 Сокрушение! Удар как обвал: −'+n+', враг оглушён!':'🗡 '+rnd(['Есть, достали','Коротко и метко','Точно в брешь'])+': −'+n);otv=false;
      if(!h)return {t:s+'\n🏆 🐗 Дикий вепрь повержен. Туман редеет.\n\n🎁 Награда:\n• +19 ✨\n• +12 🪙\n\n👑 До босса: 1/15 побед',k:[[['⚔ Ещё бой','sin','boy']]],konec:1};
      if(d==='skill')zam=false;else{s+='\n'+udar();zam=!zam}}
    return {t:vid(s,zam?'👉 Враг замахнулся! Жмите «🛡\u00a0Защита».':''),k:kn()}}};

/* мировой босс: атак сорок, здоровье общее, поэтому полосы здоровья тут нет */
S.boss=function(){var a=0,vk=0,L=[['💥 Сокрушение: −68, враг оглушён!\n🗡 Удар: −28\n🗡 Удар: −26\n💥 Урон: 122',609],['💥 Сокрушение! Земля гудит: −113, враг оглушён!\n🗡 Удар: −40\n🗡 Удар: −39\n💥 Урон: 192',616],['💥 Сокрушение! Удар как обвал: −102, враг оглушён!\n🗡 Удар: −34\n🗡 Удар: −44\n💥 Урон: 180',588]];
  return function(d){var n=Math.min(+d,40-a),x,sum=0;for(var i=0;i<n;i++){x=L[(a+i)%3];sum+=x[1]}a+=n;vk+=sum;
    return {foto:1,t:(n>1?'⚔ Ударов подряд: '+n+', общий вклад: −'+sum.toLocaleString('ru')+' ❤\n\n':'')+x[0]+'\n🎯 Вклад: −'+x[1]+' ❤ боссу\n\n🕛 Часохват, Похититель Полуночи\nВаш вклад: '+vk.toLocaleString('ru')+'\n⚔ Ваши атаки: '+a+'/40',k:a<40?[[['⚔ Атаковать (−2 ⚡)','kra','1']],[['⚔ ×5','kra','5']]]:[]}}};

/* сага: начало первой главы */
S.saga=function(){var DOM=['🏠 Идти к дому Марека','sin','house'],ZAL=['👀 Осмотреть зал','sin','hall'],G={
  inn:['В трактире тепло и шумно. Хозяйка Дарья обнимает вас и ставит кружку: «С возвращением!»\n\nВы спрашиваете про Марека. Дарья вежливо ждёт, что вы продолжите. «А это кто?»',['🍲 Он ужинал тут каждый день','sin','table'],['😄 Перевести в шутку','sin','joke'],ZAL],
  lamp:['Стекло чистое, фитиль подрезан, масло залито под край. Фонарь ждал огня сегодня и вчера.\n\nНа столбе, на высоте плеча, вырезаны маленькие буквы: «М. зажёг». Под ними зарубки, сотни зарубок.\n\nПроходит стражник, щурится: «Красивая штука. И кто их только понаставил?»',['💬 Как кто? Марек!','sin','guard'],DOM,['🍺 Зайти в трактир','sin','inn']],
  guard:['Стражник отвечает без злости, без хитрости: «Не знаю такого». Просто не знает.\n\nПотом он трогает зарубки пальцем и хмурится, как человек, который забыл, зачем вошёл в комнату.\n\n«Шли бы вы домой. У реки нынче сыро».',DOM,['🍺 Зайти в трактир','sin','inn']],
  table:['Вы показываете на угловой стол: «Каждый день. Вот его место».\n\nСтол накрыт: ложка, миска, хлеб под салфеткой. Дарья смотрит на него и бледнеет.\n\n«Я ведь каждый вечер накрываю. И каждый вечер убираю. А для кого, хоть убейте...»\n\nВ зале становится тихо. За вами следят.',['🤝 Успокоить Дарью','sin','darya'],['👀 Посмотреть, кто следит','sin','hall'],DOM],
  darya:['Вы накрываете её руку своей. Дарья выдыхает и суёт вам узелок: хлеб, сыр и огарок свечи.\n\n«Если найдёте, для кого я накрываю... пусть приходит. Скажите, суп каждый день свежий».\n\nОна утирает глаза и сердится на себя: плакать вроде бы не о ком.',DOM,ZAL],
  joke:['Вы смеётесь: «Да так, приснился». Дарья смеётся тоже, но уходит на кухню слишком быстро.\n\nСедой человек за дальним столом медленно закрывает книгу. Он единственный, кто не улыбнулся.',DOM,ZAL],
  hall:['Обычный вечер, обычные лица. Только двое не веселятся.\n\nСедой человек в чернильных нарукавниках. Это Аким, городской архивариус. Он уткнулся в книгу и держит её вверх ногами.\n\nИ женщина у двери, широкоплечая, в мокром плаще. Рута, паромщица. Она смотрит на пустой угловой стол так, будто у неё болит зуб.',DOM],
  house:['Дом Марека стоит на краю, у самой воды. Дверь не заперта. В окне горит лампа, единственный огонь на весь город.\n\nВнутри прибрано. На гвозде его куртка, на столе две чашки. Чай в одной ещё тёплый.',['📓 Обыскать стол','sin','konec'],['👂 Прислушаться','sin','konec'],['↩ Вернуться к началу','','start']],
  start:['Город тёмный. Сорок три фонаря стоят вдоль улиц, и ни один не горит. Такого не бывало: их каждый вечер зажигал Марек, ваш друг.\n\nПрохожие идут на ощупь и, кажется, не видят в этом ничего странного.',['🍺 Спросить в трактире','sin','inn'],DOM,['🏮 Осмотреть фонарь','sin','lamp']]};
  return function(d){if(d==='konec')return {novoe:1,konec:1,t:'📖 Дальше история пойдёт уже у вас в сообщениях. Напишите мне «сага», и лампа в окне не погаснет.',k:[[['↩ Прочитать начало ещё раз','','start']]]};
    var x=G[d];return {t:x[0],k:x.slice(1).map(function(b){return [b]})}}};

/* набег в беседе: вы и двое соседей */
S.nabeg=function(){var h=490,u={},T=['⚔','🔮','🏹'],posl=-1,cep=0,zhdu=0;
  function vid(z){var l=Object.keys(u).sort(function(a,b){return u[b]-u[a]});return '👹 Набег на беседу!\n🗿 Каменный бродяга идёт прямо через частокол\n\n❤ '+bar(h,490)+' '+h+'/490\n🚫 Не берёт: 🏹 стрелы'+(cep>1?'\n🔗 Цепь ударов: '+cep+' (урон +'+Math.min(50,(cep-1)*10)+'%)':'')+'\n\n'+z+'\n\n🛡 Защитники:\n'+l.map(function(x,i){return (i+1)+'. '+x+': '+u[x]}).join('\n')}
  var KN=[[['⚔ Сталь','sin','0'],['🔮 Магия','sin','1'],['🏹 Стрелы','','2']]];
  function bit(kto,k){var n;if(k===2){n=4+Math.floor(Math.random()*4);cep=0}else if(k===1){cep++;n=Math.round((36+Math.random()*12)*(1+Math.min(.5,(cep-1)*.1)))}else{cep=0;n=30+Math.floor(Math.random()*10)}n=Math.min(h,n);h-=n;u[kto]=(u[kto]||0)+n;return T[k]+' '+(kto==='Вы'?'Вы наносите ':kto+' наносит ')+n+(k===1?', точно в слабое место!':', мимо слабого места')}
  function itog(){var r={novoe:1,konec:1,t:'🏆 Набег отбит! 🗿 Каменный бродяга повержен.\n\n'+Object.keys(u).sort(function(a,b){return u[b]-u[a]}).map(function(x,i){return ['🥇','🥈','🥉'][i]+' '+x+': урон '+u[x]}).join('\n'),k:[[['👹 Ещё набег','sin','snova']]]};h=490;u={};cep=0;return r}
  return function(d,chat){if(d==='snova')return {t:'👹 Набег на беседу!\n🗿 Каменный бродяга идёт прямо через частокол\n\n❤ '+bar(h,490)+' 490/490\n🚫 Не берёт: 🏹 стрелы\n⏳ Осталось: 30 мин',k:KN};
    var s=bit('Вы',+d);if(h<=0)return itog();if(!zhdu){zhdu=1;[['Рина',700],['Тихон',1500]].forEach(function(x,i){setTimeout(function(){if(i)zhdu=0;if(h<=0||!Object.keys(u).length)return;var z=bit(x[0],1);otvet(chat,h<=0?itog():{t:vid(z),k:KN})},x[1])})}
    return {t:vid(s),k:KN}}};

$('.chat').forEach(function(c){var f=S[c.dataset.stsena]();niz(c);c.addEventListener('click',function(e){var b=e.target.closest('.k');if(!b)return;var kl=e.detail===0,o=f(b.dataset.d,c),m=otvet(c,o);if(kl){var x=m.querySelector('.k');(x||c.querySelector('.chat-niz')).focus({preventScroll:true})}})});

/* --- земли: на компьютере раскрывается та, на которую смотрят --- */
var Z=$('.karty li');function zemlya(li){Z.forEach(function(x){var on=x===li;x.classList.toggle('otkr',on);x.querySelector('button').setAttribute('aria-expanded',String(on))})}
function zemli(){Z.forEach(function(x){var b=x.querySelector('button');b.tabIndex=shir.matches?0:-1;if(shir.matches)b.setAttribute('aria-expanded',String(x.classList.contains('otkr')));else b.removeAttribute('aria-expanded')})}zemli();
if(shir.addEventListener)shir.addEventListener('change',zemli);
Z.forEach(function(li){li.addEventListener('mouseenter',function(){if(shir.matches)zemlya(li)});li.addEventListener('focusin',function(){if(shir.matches)zemlya(li)});li.addEventListener('click',function(){if(shir.matches)zemlya(li)})});

/* --- часы Часохвата. Сам праздник прячется классом b-posle, его ставит скрипт в начале страницы --- */
var C=$('[data-chasy]'),slova=[['день','дня','дней'],['час','часа','часов'],['минута','минуты','минут'],['секунда','секунды','секунд']];
function sl(n,a){return n%10===1&&n%100!==11?a[0]:n%10>1&&n%10<5&&(n%100<12||n%100>14)?a[1]:a[2]}
function shag(){var n=Date.now(),kl=n<V.ot?'b-do':n<V.do?'b-idet':'b-posle';
  if(!H.classList.contains(kl)){H.classList.remove('b-do','b-idet','b-posle');H.classList.add(kl);if(kl==='b-posle'&&D.getElementById('t-boss').getAttribute('aria-selected')==='true')D.getElementById('t-pohod').click()}
  $('.vehi li').forEach(function(x,i){x.classList.toggle('byl',n>=V.shagi[i])});
  if(kl==='b-posle'){C.forEach(function(c){c.hidden=true});return}
  var s=Math.max(0,Math.floor(((kl==='b-do'?V.ot:V.do)-n)/1000)),a=[Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60];
  C.forEach(function(c){var t=c.querySelector('.chasy-t'),z=c.querySelector('.tsif');c.hidden=false;var nt=kl==='b-do'?'До его прихода':'Уйдёт через';if(t.textContent!==nt)t.textContent=nt;
    if(!z.children.length)a.forEach(function(_,i){var e=D.createElement('i'),m=D.createElement('small');e.append('',m);z.append(e)});
    a.forEach(function(v,i){var e=z.children[i],q=i?String(v).padStart(2,'0'):String(v);if(e.firstChild.nodeType!==3)e.prepend(D.createTextNode(''));if(e.firstChild.data!==q){e.firstChild.data=q;e.lastChild.textContent=sl(v,slova[i])}})});
  setTimeout(shag,1000-n%1000)}
shag();

/* --- снег над афишей. После праздника вместо снега искры от костров. Рисуем, только пока первый экран виден --- */
(function(){var c=D.querySelector('.sneg'),x=c.getContext&&c.getContext('2d'),P=[],w,h,vid=true,rab=0,isk=H.classList.contains('b-posle');if(!x||tiho.matches)return;
  function raz(){var k=Math.min(devicePixelRatio||1,1.5);w=c.clientWidth;h=c.clientHeight;c.width=w*k;c.height=h*k;x.setTransform(k,0,0,k,0,0);var n=Math.min(90,Math.round(w*h/9000));P=[];for(var i=0;i<n;i++)P.push({x:Math.random()*w,y:Math.random()*h,r:.5+Math.random()*Math.random()*1.7,f:Math.random()*6})}
  function shag(t){rab=0;if(!vid||D.hidden)return;x.clearRect(0,0,w,h);x.fillStyle=isk?'#FFB45A':'#EAF0FF';P.forEach(function(p){p.y+=(isk?-1:1)*(.15+p.r*.22);p.x+=Math.sin(t/1700+p.f)*.25-.08;if(p.y>h+4)p.y=-4;if(p.y<-4)p.y=h+4;if(p.x<-4)p.x=w+4;x.globalAlpha=isk?.25+.5*Math.abs(Math.sin(t/900+p.f)):.3+p.r*.16;x.beginPath();x.arc(p.x,p.y,isk?p.r*.7:p.r,0,7);x.fill()});rab=requestAnimationFrame(shag)}
  function pusk(){if(!rab)rab=requestAnimationFrame(shag)}raz();pusk();addEventListener('resize',raz);D.addEventListener('visibilitychange',pusk);
  if(window.IntersectionObserver)new IntersectionObserver(function(e){vid=e[0].isIntersecting;if(vid)pusk()}).observe(c)})();

/* --- сага: какие главы уже открыты. Фонари стоят погашенные; когда ряд целиком на виду, кто-то идёт и зажигает их один за другим --- */
(function glavy(){$('.glavy li').forEach(function(x){if(Date.now()>=V.glavy[+x.dataset.g]&&!x.classList.contains('otkryta')){x.classList.add('otkryta');x.lastChild.textContent='открыта'}});setTimeout(glavy,30000)})();
var F=$('.fonari svg'),dom=D.querySelector('.fonari'),gor=0;
function zazhech(){if(gor<F.length){F[gor++].classList.add('gor');setTimeout(zazhech,75)}}
if(window.IntersectionObserver){var smotr=new IntersectionObserver(function(e){if(!e[0].isIntersecting)return;smotr.disconnect();if(tiho.matches)F.forEach(function(x){x.classList.add('gor')});else setTimeout(zazhech,1100)},{threshold:1,rootMargin:'0px 0px -18% 0px'});smotr.observe(dom)}
})();
