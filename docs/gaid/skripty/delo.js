/* Страница «Своё дело»: что сегодня на рынке и счёт вложений. Числа из правил бота, расчёт сверяет tests/kniga.test.ts. */
var X=@DELO@,D=X.D;
function rnd(seed){var s=(Math.imul(seed,2654435761)^0x5bd1e995)>>>0;return function(){s=(s+0x6d2b79f5)>>>0;var t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296}}
function denNomer(t){return Math.floor((t+108e5)/864e5)}
function vest(n){return Math.floor(rnd(n*7919+5)()*X.news.length)}
function tsena(n){return X.prices[Math.floor(rnd(n*4243+11)()*X.prices.length)]}
/* v: f - ферма {код:сколько}, b - бизнес {код:ступень}, m - управляющие {код:1}, p - имущество {код:1} */
function schitat(v){
  var chas=0,cena=0,pr=1,reis=0;
  X.farm.forEach(function(x){var n=v.f[x.k]||0;chas+=n*x.h;for(var i=0;i<n;i++)cena+=Math.round(x.cost*Math.pow(1.35,i)/10)*10});
  X.biz.forEach(function(x){var s=v.b[x.k]||0;if(!s)return;chas+=Math.round(x.h*(1+.6*(s-1)))*(v.m[x.k]?1-D.wage:1);cena+=x.cost+(v.m[x.k]?Math.round(x.cost*D.man):0);for(var i=1;i<s;i++)cena+=Math.round(x.cost*.8*i)});
  X.props.forEach(function(x){if(!v.p[x.k])return;cena+=x.cost;if(x.rent)chas+=x.rent;if(x.all)pr+=x.all;if(x.go)reis+=x.go.pay*24/x.go.h-x.cost*D.repair*D.wear/100*24/x.go.h});
  return{chas:Math.round(chas*pr),cena:cena,reis:Math.round(reis)}
}
/*stranitsa*/
(function(){
var Q=document,$=function(s,r){return[].slice.call((r||Q).querySelectorAll(s))},F=function(n){return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'\u00a0')},id=function(i){return Q.getElementById(i)};
function segodnya(){
  var n=denNomer(Date.now()),w=X.news[vest(n)],c=tsena(n);id('vest').textContent=w[0]+' '+w[1];
  id('tsena').textContent=c+'%';id('sovet').textContent=c>=115?'Хороший день, чтобы открыть амбар.':c<95?'Лучше подождать с продажей.':'Обычная цена.';
  id('nedelya').innerHTML=[6,5,4,3,2,1,0].map(function(i){var p=tsena(n-i),d=new Date((n-i)*864e5);return'<li'+(i?'':' class="s"')+'><b>'+p+'</b><i style="height:'+Math.round((p-50)*.9)+'px"></i><span>'+(i?['вс','пн','вт','ср','чт','пт','сб'][d.getUTCDay()]:'сегодня')+'</span></li>'}).join('');
  id('segodnya').hidden=false}
segodnya();
var v={f:{bed:3},b:{},m:{},p:{}};
function pokaz(){
  var r=schitat(v),sutki=r.chas*24+r.reis;
  id('i-chas').textContent=F(r.chas);id('i-sutki').textContent=F(sutki);id('i-cena').textContent=F(r.cena);
  id('i-srok').textContent=sutki>0?(function(d){return d<1?'меньше суток':F(Math.ceil(d))+' '+(function(n){return n%10===1&&n%100!==11?'день':n%10>1&&n%10<5&&(n%100<10||n%100>20)?'дня':'дней'})(Math.ceil(d))})(r.cena/sutki):r.cena?'сами не окупаются':'ещё ничего нет';
  $('[data-r]').forEach(function(e){var a=e.dataset.r.split(':'),n=v[a[0]][a[1]]||0;e.querySelector('output').textContent=n;var b=$('button',e);b[0].disabled=!n;b[1].disabled=n>=5;e.classList.toggle('est',!!n);var u=e.querySelector('.upr');if(u){u.disabled=!n;if(!n)v.m[a[1]]=0;u.setAttribute('aria-pressed',v.m[a[1]]?'true':'false')}});
  $('[data-p]').forEach(function(e){e.setAttribute('aria-pressed',v.p[e.dataset.p]?'true':'false')})}
id('schet').addEventListener('click',function(e){
  var b=e.target.closest('button');if(!b)return;var r=b.closest('[data-r]');
  if(b.dataset.p)v.p[b.dataset.p]=v.p[b.dataset.p]?0:1;
  else if(b.classList.contains('upr')){var k=r.dataset.r.split(':')[1];v.m[k]=v.m[k]?0:1}
  else if(b.id==='s-nulya')v={f:{},b:{},m:{},p:{}};
  else if(r){var a=r.dataset.r.split(':');v[a[0]][a[1]]=Math.max(0,Math.min(5,(v[a[0]][a[1]]||0)+Number(b.dataset.d)))}
  pokaz()});
/* вошли на сайт: считаем от того, что уже есть */
window.moiVlozheniya=function(d){v={f:{},b:{},m:{},p:{}};for(var k in d.f)v.f[k]=d.f[k];for(k in d.b){v.b[k]=d.b[k][0];v.m[k]=d.b[k][1]}for(k in d.p)v.p[k]=1;pokaz()};
id('schet').hidden=false;pokaz()
})();
