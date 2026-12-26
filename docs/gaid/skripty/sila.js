/* Бодрость для бота: костёр на странице дня и фонарь в Книге. Просыпается только по именной ссылке из бота (?sila=…). Сервер: supabase/functions/eltar/energy.ts */
(function(){
var Q=document,m=/[?&]sila=([sb])\.(\d{1,9})\.([0-9a-f]{20})(?:&|$)/.exec(location.search);if(!m||!window.fetch)return;
var fonar=m[1]==='b',k=Q.createElement('aside'),bot=Q.body.dataset.bot;k.className='vspl on ogon';k.setAttribute('role','status');
function kart(t,kn){k.innerHTML='<p>'+t+'</p>';if(kn)k.appendChild(kn)}
function knopka(t){var b=Q.createElement('button');b.type='button';b.className='kn m';b.textContent=t;b.onclick=function(){vzyat(b)};return b}
function vBota(){var a=Q.createElement('a');a.href=bot;a.textContent='В бота';return a}
function vzyat(b){b.disabled=true;
  fetch('https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/sila',{method:'POST',body:JSON.stringify({k:m[1],n:+m[2],c:m[3]})})
  .then(function(r){return r.json().then(function(j){if(!r.ok)throw j.error;return j})},function(){throw 'Нет связи. Проверьте интернет и попробуйте ещё раз.'})
  .then(function(j){kart(j.n?'<b>+'+j.n+' ⚡</b> Герой бодр. Теперь энергии: '+j.energy+'.':'Сегодня вы здесь уже грелись. Завтра огонь разгорится снова.',vBota());if(fonar)b.remove()})
  .catch(function(e){b.disabled=false;kart(typeof e==='string'?e:'Огонь погас. Попробуйте ещё раз чуть позже.',fonar?null:b)})}
if(fonar){var g=[].slice.call(Q.querySelectorAll('.chast#igra .glava,.chast#beseda .glava')).filter(function(x){return x.querySelector('.glava-verh')});if(!g.length)return;
  var c=g[Math.floor((Date.now()+108e5)/864e5)%g.length],ch=c.closest('.chast').id==='igra'?'Игра':'Беседа',h=c.querySelector('h2').textContent,b=knopka('🏮 Зажечь фонарь');b.classList.add('fonar');
  c.querySelector('.glava-verh').appendChild(b);kart('🏮 Фонарь спрятан в части «'+ch+'», в главе «'+h+'». Найдите и зажгите: +15 ⚡')}
else kart('🔥 Присядьте у костра, герой отдохнёт: +15 ⚡',knopka('Погреться'));
Q.body.appendChild(k)})();
