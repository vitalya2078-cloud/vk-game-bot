/* Читалка: показывает книжку страница за страницей прямо на сайте (pdf.js, лежит в pdfjs/) */
(function(){
var D=document,$=function(i){return D.getElementById(i)},K=JSON.parse($('knigi').textContent),id=(/[?&]k=([a-z0-9-]+)/.exec(location.search)||[])[1],k=K.hasOwnProperty(id)&&K[id];
if(!k||(k.srok&&Date.now()<k.srok)){location.replace('knizhki.html'+(k?'#povest':''));return}
var doc=null,list=$('list'),nom=$('nomer'),st=[],mash=1,tek=0,shir=0,klyuch='chit-'+id,pust=k.pust||[],MASH=[1,1.25,1.5,2,2.5],vidno={},ochered=[],risuyu=0;
function pam(v){try{if(v===undefined)return +localStorage.getItem(klyuch)||0;localStorage.setItem(klyuch,v)}catch(e){return 0}}
D.title=k.t+': читать онлайн';$('imya').textContent=k.t;$('skach').href=k.f;$('skach').setAttribute('aria-label','Скачать: '+k.t);
function beda(){$('zhdem').innerHTML='';var p=D.createElement('p');p.textContent='Книга не открылась. Проверьте связь и обновите страницу или скачайте файл.';var a=D.createElement('a');a.className='kn';a.href=k.f;a.textContent='Скачать';$('zhdem').appendChild(p);$('zhdem').appendChild(a);$('zhdem').hidden=false}

function nachat(){
  if(!window.pdfjsLib)return beda();
  pdfjsLib.GlobalWorkerOptions.workerSrc='pdfjs/pdf.worker.min.js';
  var z=pdfjsLib.getDocument({url:k.c||k.f,isEvalSupported:false,disableAutoFetch:true,disableStream:true,rangeChunkSize:262144});
  z.promise.then(function(d){doc=d;return d.getPage(1)}).then(function(p){return Promise.all([p,doc.getPage(Math.min(3,doc.numPages))])}).then(function(a){
    var v=a[1].getViewport({scale:1}),v1=a[0].getViewport({scale:1});
    for(var n=1;n<=doc.numPages;n++){var e=D.createElement('div'),w=n===1?v1:v;e.className='list';e.id='s'+n;if(pust.indexOf(n)>=0)e.hidden=true;e.style.paddingBottom=(w.height/w.width*100)+'%';list.appendChild(e);st[n]={e:e,r:0}}
    $('zhdem').hidden=true;$('niz').hidden=false;razmer();
    smotr=new IntersectionObserver(function(x){x.forEach(function(i){var n=+i.target.id.slice(1);if(i.isIntersecting){vidno[n]=1;prosit(n)}else{delete vidno[n];ubrat(n)}})},{rootMargin:'120% 0px'});
    for(n=1;n<st.length;n++)smotr.observe(st[n].e);
    var h=+(/^#s?(\d+)$/.exec(location.hash)||[])[1]||pam();if(h>1&&st[h])k_str(h);gde();
    doc.getOutline().then(oglavl)
  }).catch(function(e){if(window.console)console.error(e);beda()})}
var smotr;

/* --- рисуем только то, что рядом с экраном, остальное убираем: на слабых телефонах мало памяти --- */
function razmer(){shir=Math.min(list.parentNode.clientWidth,820);list.style.width=shir*mash+'px'}
function prosit(n){if(ochered.indexOf(n)<0)ochered.push(n);dalshe()}
function dalshe(){if(risuyu>1||!ochered.length)return;
  ochered.sort(function(a,b){return Math.abs(b-tek)-Math.abs(a-tek)});var n=ochered.pop();if(!vidno[n])return dalshe();
  var s=st[n],w=Math.round(shir*mash);if(s.r===w)return dalshe();
  risuyu++;var konec=function(){risuyu--;dalshe()};
  doc.getPage(n).then(function(p){
    var o=p.getViewport({scale:1}),v=p.getViewport({scale:w/o.width}),q=Math.min(window.devicePixelRatio||1,2.5);
    q=Math.min(q,Math.sqrt(9e6/(v.width*v.height)));
    var c=D.createElement('canvas');c.width=Math.floor(v.width*q);c.height=Math.floor(v.height*q);c.setAttribute('role','img');c.setAttribute('aria-label','Страница '+n);
    s.e.style.paddingBottom=(o.height/o.width*100)+'%';
    return p.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:v,transform:[q,0,0,q,0,0]}).promise.then(function(){
      if(!vidno[n]){c.width=c.height=0;return}
      ubrat(n);s.e.appendChild(c);s.r=w;return p.getAnnotations().then(function(a){ssylki(s.e,a,o)})})
  }).then(konec,konec)}
function ubrat(n){var e=st[n].e,c=e.querySelector('canvas');if(c)c.width=c.height=0;e.innerHTML='';st[n].r=0}
function ssylki(e,a,v){a.forEach(function(x){if(x.subtype!=='Link'||!(x.url||x.dest))return;
  var r=v.convertToViewportRectangle(x.rect),l=D.createElement('a');l.style.left=Math.min(r[0],r[2])/v.width*100+'%';l.style.top=Math.min(r[1],r[3])/v.height*100+'%';l.style.width=Math.abs(r[2]-r[0])/v.width*100+'%';l.style.height=Math.abs(r[3]-r[1])/v.height*100+'%';
  if(x.url){if(!/^https?:/.test(x.url))return;l.href=x.url;l.target='_blank';l.rel='noopener';l.setAttribute('aria-label',x.url)}
  else{l.href='#';l.setAttribute('aria-label','Перейти к главе');l.onclick=function(t){t.preventDefault();kuda(x.dest)}}
  e.appendChild(l)})}

/* --- переходы --- */
function k_str(n){if(st[n].e.hidden)n++;var y=st[n].e.getBoundingClientRect().top+scrollY-$('verh').offsetHeight-8;scrollTo(0,Math.max(0,y))}
function nomerPo(d){return (typeof d==='string'?doc.getDestination(d):Promise.resolve(d)).then(function(d){if(!d)throw 0;return typeof d[0]==='number'?d[0]:doc.getPageIndex(d[0])}).then(function(i){return i+1})}
function kuda(d){nomerPo(d).then(k_str).catch(function(){})}
function oglavl(o){if(!o||!o.length)return;var u=$('glavy');
  (function sp(l,g){l.forEach(function(x){if(x.dest){var i=D.createElement('li'),b=D.createElement('button');b.type='button';b.textContent=x.title.replace(/^(.{4,})\1$/,'$1');if(g)b.className='g';b.onclick=function(){zakr();kuda(x.dest)};i.appendChild(b);u.appendChild(i)}if(x.items&&g<1)sp(x.items,g+1)})})(o,0);
  $('sod').hidden=false}
function zakr(){$('panel').hidden=true;$('sod').setAttribute('aria-expanded','false')}
$('sod').onclick=function(){var p=$('panel');p.hidden=!p.hidden;this.setAttribute('aria-expanded',String(!p.hidden));if(!p.hidden)p.querySelector('button').focus()};
$('zakr').onclick=function(){zakr();$('sod').focus()};
D.addEventListener('keydown',function(e){if(e.key==='Escape'&&!$('panel').hidden){zakr();$('sod').focus()}});

/* --- где читаем: счётчик и закладка --- */
var t=0;function gde(){t=0;if(!doc)return;var y=innerHeight*.4,n=tek||1;
  while(n>1&&(st[n].e.hidden||st[n].e.getBoundingClientRect().top>y))n--;
  while(n<doc.numPages&&(st[n].e.hidden||st[n].e.getBoundingClientRect().bottom<y))n++;
  if(n!==tek){tek=n;nom.textContent=n+' из '+doc.numPages;pam(n)}}
addEventListener('scroll',function(){if(!t)t=requestAnimationFrame(gde)},{passive:true});
function zum(d){var i=MASH.indexOf(mash)+d;if(!MASH[i]||!doc)return;var e=st[tek].e,r=e.getBoundingClientRect(),ch=(innerHeight*.4-r.top)/r.height;mash=MASH[i];peresch(ch);
  $('men').disabled=!i;$('bol').disabled=i===MASH.length-1}
function peresch(ch){razmer();var r=st[tek].e.getBoundingClientRect();scrollTo(0,r.top+scrollY+ch*r.height-innerHeight*.4);var p=list.parentNode;p.scrollLeft=(p.scrollWidth-p.clientWidth)/2;
  for(var n in vidno)prosit(+n)}
$('men').onclick=function(){zum(-1)};$('bol').onclick=function(){zum(1)};
var pov=0;addEventListener('resize',function(){clearTimeout(pov);pov=setTimeout(function(){if(!doc||!tek||Math.min(list.parentNode.clientWidth,820)===shir)return;var r=st[tek].e.getBoundingClientRect();peresch((innerHeight*.4-r.top)/r.height)},200)});

/* --- взрослая книжка сначала спрашивает возраст --- */
var mozhno=0;try{mozhno=sessionStorage.getItem('let18')}catch(e){}
if(k.v&&!mozhno){$('skach').hidden=true;$('zhdem').hidden=true;$('vozrast').hidden=false;$('est18').onclick=function(){$('skach').hidden=false;try{sessionStorage.setItem('let18','1')}catch(e){}$('vozrast').hidden=true;$('zhdem').hidden=false;nachat()}}
else if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',nachat);else nachat()
})();
