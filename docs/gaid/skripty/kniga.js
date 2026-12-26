/* Книга команд и РП: разделы и поиск */
(function(){
var D=document,$=function(s,r){return [].slice.call((r||D).querySelectorAll(s))},one=function(s){return D.querySelector(s)};
var B=D.body,rp=B.dataset.gde==='rp',secs=$('.razdel'),chasti=$('.chast'),tabs=$('.knigi a'),q=one('#q'),verh=one('.verh'),telo=one('.telo'),glav=one('main'),shir=matchMedia('(min-width:900px)'),shap=one('.shapka');
var IM={igra:'Игра',beseda:'Беседа',admin:'Админу',rp:'РП'};

/* липкая полоса становится плотной, только когда прилипла */
function pril(){var l=shap.offsetHeight;verh.classList.toggle('pril',verh.getBoundingClientRect().top<=l+.5&&scrollY>8)}
addEventListener('scroll',pril,{passive:true});
function otstup(){return shap.offsetHeight+verh.offsetHeight}
function kNachalu(){var l=shap.offsetHeight,y=glav.getBoundingClientRect().top;if(y<l-1)scrollTo(0,y+scrollY-l)}

/* --- разделы: на компьютере идут подряд, оглавление слева следит за прокруткой; на телефоне раскрываются на месте --- */
var kniga='';
function chast(k){kniga=k;
  chasti.forEach(function(c){c.hidden=c.id!==k});$('[data-dlya]').forEach(function(x){x.hidden=x.dataset.dlya!==k});
  tabs.forEach(function(t){if(t.dataset.k===k)t.setAttribute('aria-current','true');else t.removeAttribute('aria-current')})}
function otmet(id){$('.razdely a').forEach(function(a){var on=a.hash==='#'+id;if(on===a.hasAttribute('aria-current'))return;if(!on)return a.removeAttribute('aria-current');
  a.setAttribute('aria-current','true');var b=one('.bok'),y=a.getBoundingClientRect(),z=b.getBoundingClientRect();if(y.top<z.top+40||y.bottom>z.bottom-40)b.scrollTop+=y.top-z.top-z.height/3})}
function pokaz(s,svern){chast(s.dataset.kniga);
  secs.forEach(function(x){var on=x===s&&!svern;x.classList.toggle('on',on);var b=x.querySelector('.lenta button');if(b)b.setAttribute('aria-expanded',String(on))});otmet(s.id)}
/* какой раздел сейчас читают */
var zhdet=0;function gde(){zhdet=0;if(!shir.matches||telo.hidden)return;var y=otstup()+60,id='';secs.forEach(function(s){if(s.dataset.kniga===kniga&&s.getBoundingClientRect().top<=y)id=s.id});otmet(id)}
addEventListener('scroll',function(){if(!zhdet)zhdet=requestAnimationFrame(gde)},{passive:true});
function kRazdelu(s){var y=(shir.matches&&s.classList.contains('razdel')?s.querySelector('.lenta'):s).getBoundingClientRect().top-(shir.matches?22:0);scrollTo(0,Math.max(0,y+scrollY-otstup()-4))}
/* id: раздел (admin-3), глава (admin-g2) или часть книги (admin) */
function otkryt(id,go){var s=id&&D.getElementById(id),k=s&&s.classList;
  if(k&&k.contains('chast')){chast(id);otmet('');if(go)kNachalu();return}
  if(k&&k.contains('glava')){var r=$('.razdel',s);if(r.length===1&&!shir.matches)pokaz(r[0]);else chast(r[0].dataset.kniga);if(go)kRazdelu(s);return}
  if(k&&k.contains('razdel')){pokaz(s);if(go)kRazdelu(s);return}
  if(!go)chast(secs[0].dataset.kniga)}
function yakor(){try{return decodeURIComponent(location.hash.slice(1))}catch(e){return ''}}
function sbros(){if(q.value){q.value='';iskat()}}
/* на телефоне заголовок раздела становится кнопкой */
function knopki(){secs.forEach(function(s){var h=s.querySelector('.lenta'),b=h.querySelector('button');
  if(shir.matches){if(b){while(b.firstChild)h.append(b.firstChild);b.remove()}}
  else if(!b){b=D.createElement('button');b.type='button';while(h.firstChild)b.append(h.firstChild);h.append(b);b.setAttribute('aria-expanded',String(s.classList.contains('on')));
    b.onclick=function(){if(s.classList.contains('on'))return pokaz(s,1);pokaz(s);history.replaceState(null,'','#'+s.id);kRazdelu(s)}}})}
otkryt(yakor());knopki();if(shir.addEventListener)shir.addEventListener('change',function(){knopki();pril()});
function poAdresu(){otkryt(yakor(),1);pril();gde()}
if(location.hash){poAdresu();addEventListener('load',function(){setTimeout(poAdresu)});if(D.fonts&&D.fonts.ready)D.fonts.ready.then(function(){if(scrollY||!shir.matches)poAdresu()})}
addEventListener('hashchange',function(){sbros();poAdresu()});
D.addEventListener('click',function(e){var a=e.target.closest('.knigi a,.razdely a,.temy a,.itogi a[href^="#"]');if(!a)return;e.preventDefault();sbros();history.replaceState(null,'',a.hash);otkryt(a.hash.slice(1),1)});

/* --- поиск: точное слово первым --- */
var N=function(s){return s.toLowerCase().replace(/ё/g,'е').replace(/[«»"!?.,]/g,'').replace(/\s+/g,' ').trim()},Z=function(s){return N(s).replace(/[\s-]+/g,'')};
var baza=[],vyd=one('.itogi'),pusto=one('.pusto'),skolko=one('#skolko'),steret=one('.steret');
function sobrat(){baza=[];secs.forEach(function(s){$('.cmd',s).forEach(function(b){if(b.closest('.spisok[hidden]'))return;var li=b.closest('li'),sp=li.querySelector('span'),c=N(b.dataset.cmd);if(rp)c=c.replace(/^рп /,'');
  baza.push({b:b,c:c,z:Z(c),d:sp?N(sp.textContent):'',s:(li.dataset.s||'').split('|').map(N).filter(Boolean),k:s.dataset.kniga,syn:/slova$/.test(s.id)?1:0,t:sp?sp.textContent:'',r:s.dataset.imya,n:baza.length})})})}
function est(a,f){for(var i=0;i<a.length;i++)if(f(a[i]))return true;return false}
function ball(x,w,z){if(x.c===w)return 0;if(x.c.indexOf(w)===0)return x.c.charAt(w.length)===' '?1:2.5;if(x.s.indexOf(w)>=0)return 2;if((' '+x.c).indexOf(' '+w)>=0)return 3;
  if(z.length>1&&x.z.indexOf(z)===0)return 3.2;if(est(x.s,function(s){return s.indexOf(w)===0||z.length>2&&Z(s)===z}))return 4;if(w.length<3)return 9;if(z.length>2&&x.z.indexOf(z)>=0)return 5;if(est(x.s,function(s){return s.indexOf(w)>=0}))return 6;if((' '+x.d).indexOf(' '+w)>=0)return 7;return 9}
/* опечатка: слова отличаются на одну букву, длинные на две */
function pohozhi(a,b){var m=a.length>6?2:1;if(Math.abs(a.length-b.length)>m)return 9;var p=[],i,j,t,u;for(j=0;j<=b.length;j++)p[j]=j;for(i=1;i<=a.length;i++){t=p[0];p[0]=i;for(j=1;j<=b.length;j++){u=p[j];p[j]=Math.min(p[j]+1,p[j-1]+1,t+(a.charAt(i-1)===b.charAt(j-1)?0:1));t=u}}return p[b.length]<=m?p[b.length]:9}
function opechatka(x,w){var r=9;[x.c].concat(x.s).forEach(function(s){s=s.split(' ')[0];if(s.length<3)return;var p=pohozhi(w,s);if(p===9&&s.length>3&&w.indexOf(s)===0)p=1.5;if(p<r)r=p});return r}
var LAT="qwertyuiop[]asdfghjkl;'zxcvbnm,.`",RUS='йцукенгшщзхъфывапролджэячсмитьбюё';
function raskladka(s){return s.toLowerCase().split('').map(function(c){var i=LAT.indexOf(c);return i<0?c:RUS.charAt(i)}).join('')}
function nayti(w,f){var bylo={},r=[];baza.forEach(function(x){var b=f(x,w,Z(w));if(b<9)r.push([b+x.syn*.3,x])});r.sort(function(a,b){return a[0]-b[0]||a[1].n-b[1].n});
  return r.filter(function(p){var c=p[1].b.dataset.cmd;if(bylo[c])return false;return bylo[c]=1})}
/* целая фраза: «как выгнать человека». Берём основы слов и ищем строки, где их больше всего */
var LISHNIE=/^(как|стать|есть|был|быть|почему|зачем|где|что|чтобы|мне|меня|мой|моя|мою|можно|нужно|надо|хочу|для|или|если|это|его|она|они|нет|все|всё|бот|бота|боту|эль|эля|команда|команду|человека|человек|кого|кто|сделать|написать|из|на|в|с|и|у|о|от|по|за|не|к)$/;
function osnova(w){return w.length<4?w+' ':w.length>7?w.slice(0,-3):w.length>4?w.slice(0,-2):w.slice(0,-1)}
function fraza(w){var o=w.split(' ').filter(function(x){return x.length>2&&!LISHNIE.test(x)}).map(osnova);if(!o.length)return [];
  var r=baza.map(function(x){var t=' '+x.c+' '+x.s.join(' ')+' '+x.d+' '+N(x.r)+' ',c=' '+x.c+' '+x.s.join(' '),n=0;o.forEach(function(k){if(t.indexOf(' '+k)>=0)n+=[x.c].concat(x.s).some(function(v){return v.indexOf(k)===0&&v.indexOf(' ')<0})?1.5:c.indexOf(' '+k)>=0?1.2:1});return [n?20-n*5+x.syn:9,x,n]}).filter(function(p){return p[2]});
  var m=r.reduce(function(a,p){return Math.max(a,Math.floor(p[2]))},0),bylo={};if(o.length>1&&m<2&&o.length>2)return [];r=r.filter(function(p){return Math.floor(p[2])===m});r.sort(function(a,b){return a[0]-b[0]||a[1].n-b[1].n});return r.filter(function(p){var c=p[1].b.dataset.cmd;return bylo[c]?0:bylo[c]=1}).slice(0,24)}
function bezObr(s){var w=N(s);w=w.replace(/^эль (?=.)|^\/ ?(?=.)/,'');return rp?w.replace(/^рп (?=.)/,''):w}
function stroka(p,w){var x=p[1],li=D.createElement('li'),b=x.b.cloneNode(true),c=x.b.dataset.cmd,t,m;b.classList.remove('ok','dl');li.dataset.kniga=x.k;li.dataset.qa='row';
  if(!rp){b.innerHTML='<b></b><span><em></em> </span>';b.firstChild.textContent=c;b.lastChild.firstChild.textContent=IM[x.k];b.lastChild.append(x.t);if(c.length>13)b.classList.add('dl')}
  else if(!b.querySelector('i')){b.innerHTML='<i></i><b></b>';b.lastChild.textContent=c}
  else if(p[0]>=2&&x.c.indexOf(w)<0){t=x.s.filter(function(s){return s.indexOf(w)>=0&&!/[её]б(а|у|ну)|ху[йеяё]|пизд|бля/.test(s)})[0];if(t){m=D.createElement('small');m.textContent=t;b.querySelector('b').append(m)}}
  li.append(b);if(rp&&x.t){m=D.createElement('span');m.textContent=x.t;li.append(m)}m=x.b.closest('li').querySelector('.podr');if(m)li.append(m.cloneNode());return li}
function iskat(){var w=bezObr(q.value),est2=!!N(q.value);B.classList.toggle('ishchet',est2);steret.hidden=!q.value;telo.hidden=est2;vyd.hidden=!est2;pusto.hidden=true;vyd.textContent='';if(!est2){skolko.textContent='';return}
  if(!baza.length)sobrat();
  var r=nayti(w,ball),pochti=0,rz=w.length<3?[]:secs.filter(function(s){return est((s.dataset.imya+'|'+(s.dataset.s||'')).split('|'),function(t){return (' '+N(t)).indexOf(' '+w)>=0})}).slice(0,3);
  if(!r.length&&!rz.length&&/[a-z]/i.test(q.value)){var w2=bezObr(raskladka(q.value));r=nayti(w2,ball);if(r.length)w=w2}
  if(!r.length&&!rz.length&&w.indexOf(' ')>0||w.split(' ').length>2&&r.length<2){r=r.concat(fraza(w).filter(function(p){return !r.some(function(o){return o[1]===p[1]})}));if(r.length)pochti=2}
  if(!r.length&&!rz.length&&w.length>2){pochti=1;r=nayti(w,opechatka).slice(0,20)}
  var n=r.length+rz.length;skolko.textContent=n?'Нашёл: '+n:'';pusto.hidden=n>0;vyd.hidden=!n;if(!n)return;
  var i=D.createElement('p');i.className='itog';i.textContent=pochti===2?'Похоже, вам это':pochti?'Точно такого нет, вот похожее':'Нашёл: '+n;vyd.append(i);
  rz.forEach(function(s){var a=D.createElement('a');a.className='dalshe';a.href='#'+s.id;a.textContent='Раздел «'+s.dataset.imya+'»'+(rp?'':', '+IM[s.dataset.kniga].toLowerCase());vyd.append(a)});
  if(!r.length)rz.forEach(function(s){r=r.concat(baza.filter(function(x){return x.r===s.dataset.imya&&x.k===s.dataset.kniga}).slice(0,6).map(function(x){return [7,x]}))});
  if(!r.length)return;var o=D.createElement('div'),ul=D.createElement('ul'),M=60;ul.className=rp?'deys':'cmds';o.className='spisok';r.slice(0,M).forEach(function(p){ul.append(stroka(p,w))});o.append(ul);vyd.append(o);
  if(r.length>M){i=D.createElement('p');i.className='zametka';i.textContent='Показаны первые '+M+'. Допишите слово, и список станет короче.';vyd.append(i)}}
q.addEventListener('input',function(){iskat();kNachalu();pril()});
D.addEventListener('click',function(e){var b=e.target.closest('[data-ishchi]');if(!b)return;q.value=b.dataset.ishchi;iskat();kNachalu();pril()});
function ochistit(){sbros();q.focus();kNachalu()}
steret.onclick=ochistit;pusto.querySelector('button').onclick=ochistit;
q.addEventListener('keydown',function(e){if(e.key==='Enter')q.blur();if(e.key==='Escape')sbros()});
if(q.value)iskat(); /* браузер вернул набранное после «назад» */

/* --- взрослый раздел --- */
var ad=one('#adult');if(ad)ad.onclick=function(){try{sessionStorage.setItem('let18','1')}catch(e){}var l=one('#rp-18 .spisok');l.hidden=false;one('#rp-18 .ask').remove();one('.knizhka18').hidden=false;baza=[];pokaz(D.getElementById('rp-18'));l.focus({preventScroll:true})};
})();
