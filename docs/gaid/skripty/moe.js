/* «Моё хозяйство»: вход через ВК и свои данные. Сервер: supabase/functions/eltar/lk.ts. Без входа страница такая же, как была. */
(function(){
var A='@API@',Q=document,el=Q.getElementById('moe'),K='eltar_lk',V='eltar_vhod',mem={},tam=0;if(!el||!window.fetch)return;
function get(k){try{return localStorage.getItem(k)}catch(e){return mem[k]||null}}
function set(k,v){mem[k]=v;try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}
function E(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function N(n){return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'\u00a0')}
function T(ms){var m=Math.ceil(ms/6e4),h=Math.floor(m/60);return h?h+' ч'+(m%60?' '+m%60+' мин':''):m+' мин'}
function api(b){return fetch(A,{method:'POST',body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw{t:j.error,c:j.code};return j})},function(){throw{t:'Нет связи. Проверьте интернет и попробуйте ещё раз.'}})}
function $(s){return el.querySelector(s)}
function gost(t){el.dataset.vid='gost';$('.m-gost').hidden=false;$('.m-dom').hidden=true;var o=$('.m-osh');o.textContent=t||'';o.hidden=!t;$('#voyti').disabled=false}
function po(l,k){return l.filter(function(x){return x.k===k})[0]}
function stroki(l){return l.map(function(x){return'<li><i aria-hidden="true">'+x[0]+'</i><span>'+x[1]+'</span><b>'+x[2]+'</b></li>'}).join('')}
function blok(z,l,pusto){return'<div class="m-bl"><h3>'+z+'</h3>'+(l.length?'<ul>'+stroki(l)+'</ul>':'<p>'+pusto+'</p>')+'</div>'}
function dom(d){
  el.dataset.vid='dom';$('.m-gost').hidden=true;$('.m-dom').hidden=false;tam=Date.now();
  var h=d.hero,veshi=X.rare.concat(X.tools),s=d.shifts,dela=[];
  if(d.got)dela.push(['📥','Накопилось, можно забрать',N(d.got)]);
  dela.push(['💪','Смена'+(s.wait?'':', осталось на сегодня '+s.left),s.wait?'через '+T(s.wait):'ждёт'],['🎣','Улов',d.fish?'через '+T(d.fish):'клюёт'],['🎁','Паёк',d.ration?'ждёт':'завтра']);
  if(d.barn)dela.push(['🌾','Урожая в амбаре',N(d.barn)]);
  var f=X.farm.filter(function(x){return d.f[x.k]}).map(function(x){return[x.e,x.n,'×'+d.f[x.k]]});
  var b=X.biz.filter(function(x){return d.b[x.k]}).map(function(x){var y=d.b[x.k];return[x.e,x.n+(y[1]?', есть управляющий':''),y[0]+' ступень']});
  var p=X.props.filter(function(x){return d.p[x.k]}).map(function(x){var y=d.p[x.k];return[x.e,x.n+(y.l?', улучшений '+y.l:''),!x.go?'ваше':y.t===undefined?(y.w<100?'цело на '+y.w+'%':'готово к рейсу'):y.t?'в пути '+T(y.t):'вернулось']});
  var it=veshi.filter(function(x){return d.it[x.k]}).map(function(x){return[x.e,x.n,d.it[x.k]>1?'×'+d.it[x.k]:N(x.v)]});
  var br=[];d.lots.forEach(function(l){var x=po(veshi,l[0]);if(x)br.push([x.e,'Продаёте: '+x.n,N(l[1])])});d.asks.forEach(function(l){var x=po(veshi,l[0]);if(x)br.push([x.e,'Ищете: '+x.n,N(l[1])])});
  $('.m-dom').innerHTML='<div class="m-glav"><p class="m-tit">'+d.title[0]+' '+E(d.title[1])+'</p><p class="m-kr"><b>'+N(d.cash)+'</b> крон</p><dl>'+
    '<div><dt>Доход в час</dt><dd>'+N(d.hour)+'</dd></div><div><dt>Всё нажитое</dt><dd>'+N(d.worth)+'</dd></div>'+(d.bank?'<div><dt>У казначея</dt><dd>'+N(d.bank)+'</dd></div>':'')+
    '<div><dt>Работа</dt><dd>'+E(d.job.n)+', '+E(d.job.rank)+'</dd></div><div><dt>Смен всего</dt><dd>'+N(s.all)+'</dd></div></dl>'+
    '<div class="m-kn"><a class="kn" href="@BOT@delo">Открыть в боте</a><button type="button" class="m-vyyti">Выйти</button></div></div>'+
    '<div class="m-ryad">'+blok('Прямо сейчас',dela)+
    (h?'<div class="m-bl m-geroy"><h3>'+E(h.name)+'</h3><ul>'+stroki([[h.e,E(h.cls),h.level+' ур.'],['⚔','Сила',N(h.power)],['🪙','Золото',N(h.gold)],['💎','Кристаллы',N(h.gems)]].concat(h.guild?[['🏰','Гильдия',E(h.guild)]]:[]))+'</ul></div>'
      :'<div class="m-bl"><h3>Герой</h3><p>Героя пока нет, и для своего дела он не нужен. Захотите подраться, напишите боту «начать».</p></div>')+
    blok('Ферма',f,'Пока пусто. Первая грядка стоит '+X.farm[0].cost+' крон.')+blok('Бизнес',b,'Первый лоток обойдётся в '+N(X.biz[0].cost)+' крон.')+blok('Имущество',p,'Начинают обычно с повозки за '+N(X.props[0].cost)+' крон.')+
    blok('Пожитки',it,'Находки со смен, улова и рейсов появятся здесь.')+(br.length?blok('На базаре',br):'')+'</div>';
  if(window.moiVlozheniya)window.moiVlozheniya(d);
}
function pokazat(){var t=get(K);if(!t)return gost();return api({op:'me',t:t}).then(dom,function(e){if(e.c==='auth'){set(K,null);gost(e.t)}else if(el.dataset.vid!=='dom')gost(e.t)})}
$('#voyti').addEventListener('click',function(){var b=this;b.disabled=true;$('.m-osh').hidden=true;api({op:'start'}).then(function(r){set(V,new URL(r.url).searchParams.get('state'));location.href=r.url},function(e){gost(e.t)})});
el.addEventListener('click',function(e){if(!e.target.closest('.m-vyyti'))return;var t=get(K);set(K,null);gost();if(t)api({op:'exit',t:t}).catch(function(){})});
Q.addEventListener('visibilitychange',function(){if(!Q.hidden&&el.dataset.vid==='dom'&&Date.now()-tam>3e4)pokazat()});
/* возврат из ВК: простые параметры или payload */
var q=new URLSearchParams(location.search),b={};['code','state','device_id','error'].forEach(function(k){b[k]=q.get(k)||''});
if(q.get('payload'))try{var j=JSON.parse(q.get('payload'));for(var k in b)if(j[k])b[k]=String(j[k])}catch(e){}
if(b.code||b.error){
  var zhdal=get(V);set(V,null);history.replaceState(null,'',location.pathname+'#moe');
  if(b.error)gost('Вход отменён.');else if(!zhdal||zhdal!==b.state)gost('Вход начали в другом окне. Нажмите кнопку ещё раз.');
  else{el.dataset.vid='zhdem';$('#voyti').disabled=true;api({op:'login',code:b.code,state:b.state,device_id:b.device_id}).then(function(r){set(K,r.session);return pokazat()}).catch(function(e){gost(e.t)}).then(function(){el.scrollIntoView()})}
}else pokazat();
})();
