/* шапка: плотная, когда страница сдвинулась; меню на телефоне */
(function(){var D=document,H=D.documentElement,b=D.querySelector('.burger'),m=D.getElementById('menu'),shir=matchMedia('(min-width:900px)');
function v(){D.body.classList.toggle('vniz',scrollY>8)}addEventListener('scroll',v,{passive:true});v();
var fon=[].slice.call(D.querySelectorAll('body>main,body>.podval,body>[data-qa="hero"]'));
b.setAttribute('role','button');b.setAttribute('aria-controls','menu');
function menu(da,fokus){H.classList.toggle('menu-otkr',da);b.setAttribute('aria-expanded',String(da));b.setAttribute('aria-label',da?'Закрыть меню':'Меню');fon.forEach(function(x){x.inert=da});if(fokus)(da?m.querySelector('a'):b).focus()}
menu(false);
function est(){return H.classList.contains('menu-otkr')}
b.addEventListener('click',function(e){e.preventDefault();menu(!est())});
b.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();menu(!est(),1)}});
D.addEventListener('keydown',function(e){if(e.key==='Escape'&&est())menu(false,1)});
m.addEventListener('click',function(e){if(e.target.closest('a')&&est())menu(false)});
if(shir.addEventListener)shir.addEventListener('change',function(){menu(false)})})();
/* костёр и фонарь: только по именной ссылке из бота */
if(/[?&]sila=/.test(location.search)){var ogon=document.createElement('script');ogon.src='sila.js';document.body.appendChild(ogon)}
