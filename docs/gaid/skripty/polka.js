
/* Повесть: отсчёт до открытия. Перед тем как показать кнопки, проверяем, что PDF на месте */
(function(){
var b=document.getElementById('schet');if(!b)return;
var K=+b.dataset.srok,n=[].slice.call(b.querySelectorAll('b')),s=[].slice.call(b.querySelectorAll('i')),sl=[['день','дня','дней'],['час','часа','часов'],['минута','минуты','минут'],['секунда','секунды','секунд']],t=0;
function f(k,a){var d=k%10,h=k%100;return a[h>10&&h<15?2:d===1?0:d>1&&d<5?1:2]}
function est(){fetch(b.dataset.pdf,{method:'HEAD',cache:'no-store'}).then(function(r){if(!r.ok)throw 0;
  var z=document.createElement('div');z.className='dve';
  [['kn','Читать'],['kn v','Скачать']].forEach(function(x,i){var a=document.createElement('a');a.className=x[0];a.href=b.dataset.pdf;a.textContent=x[1];if(i)a.download='';else{a.target='_blank';a.rel='noopener'}z.appendChild(a)});
  b.parentNode.replaceChild(z,b);var p=document.getElementById('kogda');if(p)p.textContent='Книга открыта. Приятного чтения.'})
 .catch(function(){document.getElementById('kogda').textContent='Время пришло, книгу уже ставят на полку. Страница обновится сама.';b.hidden=true;setTimeout(est,30000)})}
function tik(){var o=Math.ceil((K-Date.now())/1000);if(o<=0){clearInterval(t);return est()}
  [Math.floor(o/86400),Math.floor(o/3600)%24,Math.floor(o/60)%60,o%60].forEach(function(v,i){n[i].textContent=i?('0'+v).slice(-2):v;s[i].textContent=f(v,sl[i])})}
t=setInterval(tik,1000);tik();b.classList.add('idet')
})();
