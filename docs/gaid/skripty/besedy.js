/* Для бесед: переписка, в которую можно написать за Рину. Ответы и подписи кнопок взяты из кода бота (chat.ts, chat2.ts, rp.ts). */
(function(){
var D=document,B=D.querySelector('[data-beseda]'),L=B.querySelector('.b-lenta'),rep=3,num=0,OB='🤗 Рина обнимает Тихона';
var MIMO=['Тихон прячется за Летописца','Тихон исчезает в облаке дыма','Тихон прикрывается подушкой от Рины','Тихон притворяется деревом. Помогает','Тихон убегает, теряя тапки','Тихон говорит Рине: «Не сегодня»'];
function rnd(a){return a[Math.floor(Math.random()*a.length)]}
function vniz(){L.scrollTop=L.scrollHeight}
function msg(kto,t,ya,kn){var li=D.createElement('li'),b=D.createElement('b'),p=D.createElement('p');li.className=(ya?'b-ya':'b-el')+' b-novoe';b.textContent=kto;p.textContent=t;li.append(b,p);
  if(kn){var d=D.createElement('div'),i=D.createElement('i');i.textContent=kn;d.append(i);li.append(d)}L.append(li);while(L.children.length>14)L.firstElementChild.remove();vniz()}
/* через полчаса, по Москве, как пишет бот */
function msk(){var d=new Date(Date.now()+1.8e6+1.08e7),z=function(n){return String(n).padStart(2,'0')};return z(d.getUTCDate())+'.'+z(d.getUTCMonth()+1)+' '+z(d.getUTCHours())+':'+z(d.getUTCMinutes())}
var O={spasibo:['спасибо',function(){return '👍 Рина повышает репутацию Тихону. Теперь: +'+(++rep)}],vyberi:['Эль, выбери пицца или суши',function(){return '🤔 Летописец выбирает: '+rnd(['пицца','суши'])}],
 napomni:['Эль, напомни 30м выключить суп',function(){return '⏰ Напомню '+msk()+' (МСК): «выключить суп».\nНомер '+(++num)+'. Список: «напоминания».'}],mut:['Эль, мут 30м флуд',function(){return '🔇 Тихон в муте на 30 мин.\nПричина: флуд'},'⚖ Не согласен']};
B.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var d=b.dataset.d,x=O[d],kl=e.detail===0;
  if(!x){b.closest('li').querySelector('p').textContent=OB+'\n'+(d==='votvet'?'↩ 🤗 Тихон обнимает Рину':'💨 '+rnd(MIMO));b.parentNode.remove();L.tabIndex=-1;if(kl)L.focus({preventScroll:true});return}
  if(b.getAttribute('aria-disabled'))return;msg('Рина',x[0],1);b.setAttribute('aria-disabled','true');setTimeout(function(){msg('Эль',x[1](),0,x[2]);b.removeAttribute('aria-disabled')},450)});
vniz();
})();
