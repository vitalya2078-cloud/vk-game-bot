/* РП: переписка, в которой видно, что ответит Эль. Фразы настоящие, их кладёт сборка из словаря бота */
(function(){var p=document.getElementById('proba');if(!p)return;
var DODGE=['Тихон ловко уворачивается от Рины','Тихон делает шаг в сторону. Мимо!','Тихон прячется за Летописца','Тихон исчезает в облаке дыма','Тихон притворяется деревом. Помогает','Тихон говорит Рине: «Не сегодня»'];
var o=p.querySelector('[data-otvet]'),el=p.querySelector('.msg.el'),kl=p.querySelector('.klav'),slovo=p.querySelector('[data-slovo]'),byl={},f=['',''],d=0;
function novoe(x){x.classList.remove('novoe');void x.offsetWidth;x.classList.add('novoe')}
function vybor(b){var a=JSON.parse(b.dataset.f),w=b.dataset.cmd.slice(3),n=byl[w]||0;byl[w]=n+1;f=a[n%a.length];slovo.textContent=w;o.textContent=f[0];p.querySelector('[data-emo]').textContent=b.querySelector('i').textContent;kl.hidden=false;novoe(slovo.parentNode);novoe(el)}
var vse=[].slice.call(document.querySelectorAll('.proba .cmd'));f=JSON.parse(vse[0].dataset.f)[0];
vse.forEach(function(b){b.addEventListener('click',function(){vybor(b)})});
kl.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;o.textContent=f[0]+'\n'+(b.dataset.hod==='1'?f[1]:'💨 '+DODGE[d++%DODGE.length]);kl.hidden=true;novoe(o)});
})();
