/* Читалка: показывает книжку страница за страницей. Страницы - готовые картинки (knizhki/listy.py), поэтому первая видна сразу */
(function(){
var D=document,$=function(i){return D.getElementById(i)},K=JSON.parse($('knigi').textContent),id=(/[?&]k=([a-z0-9-]+)/.exec(location.search)||[])[1],k=K.hasOwnProperty(id)&&K[id];
if(!k||(k.srok&&Date.now()<k.srok)){location.replace('knizhki.html'+(k?'#povest':''));return}
var vsego=k.n,list=$('list'),nom=$('nomer'),st=[],mash=1,tek=0,shir=0,klyuch='chit-'+id,pust=k.pust||[],MASH=[1,1.25,1.5,2,2.5],dannye=null;
function pam(v){try{if(v===undefined)return +localStorage.getItem(klyuch)||0;localStorage.setItem(klyuch,v)}catch(e){return 0}}
D.title=k.t+': читать онлайн';$('imya').textContent=k.t;$('skach').href=k.f;$('skach').setAttribute('aria-label','Скачать: '+k.t);
function beda(){$('zhdem').innerHTML='';var p=D.createElement('p');p.textContent='Книга не открылась. Проверьте связь и обновите страницу или скачайте файл.';var a=D.createElement('a');a.className='kn';a.href=k.f;a.textContent='Скачать';$('zhdem').appendChild(p);$('zhdem').appendChild(a);$('zhdem').hidden=false}

function nachat(){
  $('zhdem').hidden=true;$('niz').hidden=false;
  for(var n=1;n<=vsego;n++){var e=D.createElement('div');e.className='list';e.id='s'+n;if(pust.indexOf(n)>=0)e.hidden=true;e.style.paddingBottom=(n===1?k.v1:k.v)+'%';list.appendChild(e);st[n]={e:e,i:null,ok:0,raz:0}}
  razmer();
  var h=+(/^#s?(\d+)$/.exec(location.hash)||[])[1]||pam();if(h>1&&st[h])k_str(h);gde();gruzi(tek);
  var smotr=new IntersectionObserver(function(x){x.forEach(function(i){var n=+i.target.id.slice(1);if(i.isIntersecting)gruzi(n);else bros(n)})},{rootMargin:'100% 0px 250%'});
  for(n=1;n<=vsego;n++)smotr.observe(st[n].e)}
/* то, что уже пришло, не выкидываем: сервер отдаст заново только по сети. Недогруженное, что проскочили, отменяем */
function gruzi(n){var s=st[n];if(s.i||s.e.hidden)return;var i=new Image();s.i=i;i.alt='Страница '+n;i.decoding='async';i.width=1000;i.height=Math.round(10*(n===1?k.v1:k.v));if(n===tek)i.fetchPriority='high';
  i.onload=function(){s.ok=1;s.e.appendChild(i);svyazi(n);if(!dannye)glavy_i_ssylki()};
  i.onerror=function(){s.i=null;if(++s.raz<4)setTimeout(function(){gruzi(n)},600*s.raz);else if(n===tek)beda()};
  i.src='knizhki/str/'+id+'/'+n+'.webp'+(s.raz?'?'+s.raz:'')}
function bros(n){var s=st[n];if(s.i&&!s.ok){s.i.onload=s.i.onerror=null;s.i.src='';s.i=null}}
/* главы и ссылки: отдельным файлом, после первой страницы */
function glavy_i_ssylki(){dannye={g:[],s:{}};fetch('knizhki/str/'+id+'.json').then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(d){dannye=d;oglavl(d.g);for(var n=1;n<=vsego;n++)if(st[n].ok)svyazi(n)}).catch(function(){dannye=null})}
function svyazi(n){var e=st[n].e,a=dannye&&dannye.s[n];if(!a||e.querySelector('a'))return;a.forEach(function(x){var l=D.createElement('a'),z=x[4];
  ['left','top','width','height'].forEach(function(c,i){l.style[c]=x[i]+'%'});
  if(typeof z==='string'){if(!/^https?:/.test(z))return;l.href=z;l.target='_blank';l.rel='noopener';l.setAttribute('aria-label',z)}
  else{l.href='#s'+z;l.setAttribute('aria-label','Перейти на страницу '+z);l.onclick=function(t){t.preventDefault();k_str(z)}}
  e.appendChild(l)})}
function razmer(){shir=Math.min(list.parentNode.clientWidth,820);list.style.width=shir*mash+'px'}

/* --- переходы --- */
function k_str(n){if(st[n].e.hidden)n++;sam=Date.now()+400;pan(true);var y=st[n].e.getBoundingClientRect().top+scrollY-$('verh').offsetHeight-8;scrollTo(0,Math.max(0,y))}

/* главы: крупные видны сразу, мелкие раскрываются */
var gl=[];
function oglavl(o){if(!o.length)return;$('sod').hidden=false;var m=null;
  o.forEach(function(x){if(x[0]===1||!m){m=punkt(x,$('glavy'));return}if(!m.u)razdely(m);punkt(x,m.u).mat=m})}
function razdely(g){var u=D.createElement('ul'),b=D.createElement('button');u.hidden=true;b.type='button';b.className='rask';b.setAttribute('aria-expanded','false');b.setAttribute('aria-label','Показать разделы: '+g.t);
  b.onclick=function(){raskr(g,u.hidden)};g.b=b;g.u=u;g.li.appendChild(b);g.li.appendChild(u)}
function raskr(g,da){g.u.hidden=!da;g.b.setAttribute('aria-expanded',String(da))}
function punkt(x,u){var i=D.createElement('li'),b=D.createElement('button'),s=D.createElement('span'),n=D.createElement('i'),g={t:x[1],li:i,go:b,p:x[2]};
  s.textContent=g.t;n.textContent=g.p;b.type='button';b.className='gl';b.appendChild(s);b.appendChild(n);b.onclick=function(){zakr();k_str(g.p)};i.appendChild(b);u.appendChild(i);gl.push(g);return g}
function gdeya(){var c=null;gl.forEach(function(g){g.go.removeAttribute('aria-current');if(g.p<=tek)c=g});if(!c)return;c.go.setAttribute('aria-current','true');if(c.mat)raskr(c.mat,true);
  var p=$('panel');p.scrollTop+=c.go.getBoundingClientRect().top-p.getBoundingClientRect().top-p.clientHeight/3}
function zakr(){$('panel').hidden=true;$('sod').setAttribute('aria-expanded','false')}
$('sod').onclick=function(){begun(false);$('panel').hidden=false;this.setAttribute('aria-expanded','true');$('zakr').focus();gdeya()};
$('zakr').onclick=function(){zakr();$('sod').focus()};
D.addEventListener('keydown',function(e){if(e.key==='Escape'){if(!$('panel').hidden){zakr();$('sod').focus()}begun(false)}else if(tek&&$('panel').hidden&&e.target.id!=='polz'){if(e.key==='ArrowRight')shag(1);if(e.key==='ArrowLeft')shag(-1)}});

/* --- по страницам: стрелки, а по номеру открывается бегунок --- */
function shag(d){var n=tek+d;while(st[n]&&st[n].e.hidden)n+=d;if(st[n])k_str(n)}
$('pred').onclick=function(){shag(-1)};$('sled').onclick=function(){shag(1)};
function begun(da){$('begun').hidden=!da;nom.setAttribute('aria-expanded',String(da))}
nom.onclick=function(){var p=$('polz');p.max=vsego;p.value=tek;$('kuda').textContent='Страница '+tek;begun($('begun').hidden)};
$('polz').oninput=function(){$('kuda').textContent='Страница '+this.value};$('polz').onchange=function(){k_str(+this.value)};

/* --- листаем вниз: панели прячутся и не закрывают текст. Чуть вверх или касание страницы: возвращаются --- */
var byl=0,sam=0;function pan(da){D.body.classList.toggle('chitaem',!da)}
addEventListener('scroll',function(){var y=scrollY,d=y-byl;if(Math.abs(d)<12)return;byl=y;if(Date.now()<sam||!$('begun').hidden)return;pan(d<0||y<80||y+innerHeight>D.body.scrollHeight-40)},{passive:true});
list.addEventListener('click',function(e){if(e.target.tagName!=='A'){if($('begun').hidden)pan(D.body.classList.contains('chitaem'));begun(false)}});

/* --- где читаем: счётчик и закладка --- */
var t=0;function gde(){t=0;if(!st.length)return;var y=innerHeight*.4,n=tek||1;
  while(n>1&&(st[n].e.hidden||st[n].e.getBoundingClientRect().top>y))n--;
  while(n<vsego&&(st[n].e.hidden||st[n].e.getBoundingClientRect().bottom<y))n++;
  if(n!==tek){tek=n;nom.textContent=n+' из '+vsego;$('pred').disabled=n===1;$('sled').disabled=n===vsego;pam(n)}}
addEventListener('scroll',function(){if(!t)t=requestAnimationFrame(gde)},{passive:true});
function zum(d){var i=MASH.indexOf(mash)+d;if(!MASH[i]||!tek)return;var e=st[tek].e,r=e.getBoundingClientRect(),ch=(innerHeight*.4-r.top)/r.height;mash=MASH[i];peresch(ch);
  $('men').disabled=!i;$('bol').disabled=i===MASH.length-1}
function peresch(ch){sam=Date.now()+400;razmer();var r=st[tek].e.getBoundingClientRect();scrollTo(0,r.top+scrollY+ch*r.height-innerHeight*.4);var p=list.parentNode;p.scrollLeft=(p.scrollWidth-p.clientWidth)/2;}
$('men').onclick=function(){zum(-1)};$('bol').onclick=function(){zum(1)};
var pov=0;addEventListener('resize',function(){clearTimeout(pov);pov=setTimeout(function(){if(!tek||Math.min(list.parentNode.clientWidth,820)===shir)return;var r=st[tek].e.getBoundingClientRect();peresch((innerHeight*.4-r.top)/r.height)},200)});

/* --- взрослая книжка сначала спрашивает возраст --- */
var mozhno=0;try{mozhno=sessionStorage.getItem('let18')}catch(e){}
if(k.let18&&!mozhno){$('skach').hidden=true;$('zhdem').hidden=true;$('vozrast').hidden=false;$('est18').onclick=function(){$('skach').hidden=false;try{sessionStorage.setItem('let18','1')}catch(e){}$('vozrast').hidden=true;$('zhdem').hidden=false;nachat()}}
else nachat()
})();
