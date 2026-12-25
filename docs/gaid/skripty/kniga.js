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

/* --- разделы: на компьютере список слева и один раздел, на телефоне раскрываются на месте --- */
function pokaz(s,svern){var k=s.dataset.kniga;
  chasti.forEach(function(c){c.hidden=c.id!==k});
  secs.forEach(function(x){var on=x===s&&!svern;x.classList.toggle('on',on);x.classList.toggle('byl',x===s);var b=x.querySelector('.lenta button');if(b)b.setAttribute('aria-expanded',String(on))});
  $('[data-dlya]').forEach(function(x){x.hidden=x.dataset.dlya!==k});
  tabs.forEach(function(t){if(t.dataset.k===k)t.setAttribute('aria-current','true');else t.removeAttribute('aria-current')});
  $('.razdely a').forEach(function(a){if(a.hash==='#'+s.id)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')})}
function kRazdelu(s){if(shir.matches)return kNachalu();var y=s.getBoundingClientRect().top;scrollTo(0,Math.max(0,y+scrollY-otstup()-4))}
/* id: раздел (admin-3) или часть книги (admin) */
function otkryt(id,go){var s=D.getElementById(id),chast=0;if(s&&s.classList.contains('chast')){s=s.querySelector('.razdel');chast=1}
  if(!s||!s.classList.contains('razdel')){if(id&&go)return;s=secs[0];go=0}
  pokaz(s);if(go){if(chast)kNachalu();else kRazdelu(s)}}
function yakor(){try{return decodeURIComponent(location.hash.slice(1))}catch(e){return ''}}
function sbros(){if(q.value){q.value='';iskat()}}
/* на телефоне заголовок раздела становится кнопкой */
function knopki(){secs.forEach(function(s){var h=s.querySelector('.lenta'),b=h.querySelector('button');
  if(shir.matches){if(b){while(b.firstChild)h.append(b.firstChild);b.remove()}if(s.classList.contains('byl'))s.classList.add('on')}
  else if(!b){b=D.createElement('button');b.type='button';while(h.firstChild)b.append(h.firstChild);h.append(b);b.setAttribute('aria-expanded',String(s.classList.contains('on')));
    b.onclick=function(){if(s.classList.contains('on'))return pokaz(s,1);pokaz(s);history.replaceState(null,'','#'+s.id);kRazdelu(s)}}})}
otkryt(yakor());knopki();if(shir.addEventListener)shir.addEventListener('change',function(){knopki();pril()});
function poAdresu(){otkryt(yakor(),1);pril()}
if(location.hash){poAdresu();addEventListener('load',function(){setTimeout(poAdresu)});if(D.fonts&&D.fonts.ready)D.fonts.ready.then(function(){if(scrollY||!shir.matches)poAdresu()})}
addEventListener('hashchange',function(){sbros();poAdresu()});
D.addEventListener('click',function(e){var a=e.target.closest('.knigi a,.razdely a,.itogi a[href^="#"]');if(!a)return;e.preventDefault();sbros();history.replaceState(null,'',a.hash);otkryt(a.hash.slice(1),1)});

/* --- поиск: точное слово первым --- */
var N=function(s){return s.toLowerCase().replace(/ё/g,'е').replace(/[«»"!?.,]/g,'').replace(/\s+/g,' ').trim()},Z=function(s){return N(s).replace(/[\s-]+/g,'')};
var baza=[],vyd=one('.itogi'),pusto=one('.pusto'),skolko=one('#skolko'),steret=one('.steret');
function sobrat(){baza=[];secs.forEach(function(s){$('.cmd',s).forEach(function(b){if(b.closest('.spisok[hidden]'))return;var li=b.closest('li'),sp=li.querySelector('span'),c=N(b.dataset.cmd);if(rp)c=c.replace(/^рп /,'');
  baza.push({b:b,c:c,z:Z(c),d:sp?N(sp.textContent):'',s:(li.dataset.s||'').split('|').map(N).filter(Boolean),k:s.dataset.kniga,syn:/slova$/.test(s.id)?1:0,t:sp?sp.textContent:'',n:baza.length})})})}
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
function bezObr(s){var w=N(s);w=w.replace(/^эль (?=.)|^\/ ?(?=.)/,'');return rp?w.replace(/^рп (?=.)/,''):w}
function stroka(p,w){var x=p[1],li=D.createElement('li'),b=x.b.cloneNode(true),c=x.b.dataset.cmd,t,m;b.classList.remove('ok','dl');li.dataset.kniga=x.k;li.dataset.qa='row';
  if(!rp){b.innerHTML='<b></b><span><em></em> </span>';b.firstChild.textContent=c;b.lastChild.firstChild.textContent=IM[x.k];b.lastChild.append(x.t);if(c.length>13)b.classList.add('dl')}
  else if(!b.querySelector('i')){b.innerHTML='<i></i><b></b>';b.lastChild.textContent=c}
  else if(p[0]>=2&&x.c.indexOf(w)<0){t=x.s.filter(function(s){return s.indexOf(w)>=0&&!/[её]б(а|у|ну)|ху[йеяё]|пизд|бля/.test(s)})[0];if(t){m=D.createElement('small');m.textContent=t;b.querySelector('b').append(m)}}
  li.append(b);return li}
function iskat(){var w=bezObr(q.value),est2=!!N(q.value);B.classList.toggle('ishchet',est2);steret.hidden=!q.value;telo.hidden=est2;vyd.hidden=!est2;pusto.hidden=true;vyd.textContent='';if(!est2){skolko.textContent='';return}
  if(!baza.length)sobrat();
  var r=nayti(w,ball),pochti=0,rz=w.length<3?[]:secs.filter(function(s){return est((s.dataset.imya+'|'+(s.dataset.s||'')).split('|'),function(t){return (' '+N(t)).indexOf(' '+w)>=0})}).slice(0,3);
  if(!r.length&&!rz.length&&/[a-z]/i.test(q.value)){var w2=bezObr(raskladka(q.value));r=nayti(w2,ball);if(r.length)w=w2}
  if(!r.length&&!rz.length&&w.length>2){pochti=1;r=nayti(w,opechatka).slice(0,20)}
  var n=r.length+rz.length;skolko.textContent=n?'Нашёл: '+n:'';pusto.hidden=n>0;vyd.hidden=!n;if(!n)return;
  var i=D.createElement('p');i.className='itog';i.textContent=pochti?'Точно такого нет, вот похожее':'Нашёл: '+n;vyd.append(i);
  rz.forEach(function(s){var a=D.createElement('a');a.className='dalshe';a.href='#'+s.id;a.textContent='Раздел «'+s.dataset.imya+'»'+(rp?'':', '+IM[s.dataset.kniga].toLowerCase());vyd.append(a)});
  if(!r.length)return;var o=D.createElement('div'),ul=D.createElement('ul'),M=60;ul.className=rp?'deys':'cmds';o.className='spisok';r.slice(0,M).forEach(function(p){ul.append(stroka(p,w))});o.append(ul);vyd.append(o);
  if(r.length>M){i=D.createElement('p');i.className='zametka';i.textContent='Показаны первые '+M+'. Допишите слово, и список станет короче.';vyd.append(i)}}
q.addEventListener('input',function(){iskat();kNachalu();pril()});
function ochistit(){sbros();q.focus();kNachalu()}
steret.onclick=ochistit;pusto.querySelector('button').onclick=ochistit;
q.addEventListener('keydown',function(e){if(e.key==='Enter')q.blur();if(e.key==='Escape')sbros()});
if(q.value)iskat(); /* браузер вернул набранное после «назад» */

/* --- взрослый раздел --- */
var ad=one('#adult');if(ad)ad.onclick=function(){var l=one('#rp-18 .spisok');l.hidden=false;one('#rp-18 .ask').remove();baza=[];pokaz(D.getElementById('rp-18'));l.focus({preventScroll:true})};
})();
