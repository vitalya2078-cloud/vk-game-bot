/* Мир: открыт всегда один класс, строка под пальцем не прыгает; огонь идёт по дороге за читателем. */
(function(){
var D=document,shir=matchMedia('(min-width:900px)'),K=[].slice.call(D.querySelectorAll('.kl')),box=D.querySelector('.klassy-m'),R=D.querySelector('.doroga'),zhd=0;
function vysota(){var o=D.querySelector('.kl[open] .kl-t');box.style.minHeight=shir.matches&&o?Math.max(o.offsetHeight,box.dataset.m||0)+'px':'';if(shir.matches&&o)box.dataset.m=Math.max(o.offsetHeight,box.dataset.m||0)}
K.forEach(function(d){d.querySelector('summary').addEventListener('click',function(e){
  if(shir.matches&&d.open){e.preventDefault();return}
  var s=this,y=s.getBoundingClientRect().top;K.forEach(function(x){if(x!==d)x.open=false});
  requestAnimationFrame(function(){var n=s.getBoundingClientRect().top;if(!shir.matches&&Math.abs(n-y)>1)scrollBy({top:n-y,behavior:'instant'});vysota()})});
  d.addEventListener('toggle',vysota)});
function put(){zhd=0;var r=R.getBoundingClientRect();R.style.setProperty('--svet',Math.max(0,Math.min(1,(innerHeight*.6-r.top)/r.height)).toFixed(4))}
function potom(){if(!zhd)zhd=requestAnimationFrame(put)}
addEventListener('scroll',potom,{passive:true});addEventListener('resize',function(){box.dataset.m=0;vysota();potom()});if(shir.addEventListener)shir.addEventListener('change',function(){if(shir.matches&&!D.querySelector('.kl[open]'))K[0].open=true});vysota();put();
})();
