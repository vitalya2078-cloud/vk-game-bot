/* Общее для длинных страниц mir и besedy: где мы сейчас в строке разделов, раскрытие по ссылке, уход гостей по часам. */
(function(){
var D=document,H=D.documentElement,$=function(s,r){return [].slice.call((r||D).querySelectorAll(s))},K=@KONETS@;
/* отметка раздела */
var P=D.querySelector('.tropa>div'),A=$('a[href^="#"]',P),S=A.map(function(a){return D.getElementById(a.hash.slice(1))}),byl=-1,zhd=0;
function gde(){zhd=0;var y=P.getBoundingClientRect().bottom+innerHeight*.3,n=-1;S.forEach(function(s,i){if(s.getBoundingClientRect().top<y)n=i});
  if(n===byl)return;byl=n;A.forEach(function(a,i){if(i===n)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')});
  var a=A[Math.max(0,n)];P.scrollLeft=a.offsetLeft-P.offsetLeft-(P.clientWidth-a.offsetWidth)/2}
function potom(){if(!zhd)zhd=requestAnimationFrame(gde)}addEventListener('scroll',potom,{passive:true});addEventListener('resize',potom);gde();
/* ссылка на закрытый раскрывающийся кусок открывает его */
function yakor(){var e=location.hash.length>1&&D.getElementById(decodeURIComponent(location.hash.slice(1)));if(e&&e.tagName==='DETAILS'){e.open=true;e.scrollIntoView()}}
addEventListener('hashchange',yakor);if(location.hash)addEventListener('load',yakor);
/* гости уходят сами, даже если страница открыта */
(function chas(){var n=Date.now();Object.keys(K).forEach(function(k){H.classList.toggle('est-'+k,n<K[k])});setTimeout(chas,30000)})();
})();
