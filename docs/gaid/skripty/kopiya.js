/* Хроники Эльтара: нажатие на команду копирует её. «Скопировано» пишем, только если правда скопировалось. */
(function(){
var D=document,B=D.body,v=D.createElement('div'),s=D.createElement('p'),x=D.createElement('button'),dop,vt;
v.className='vspl';s.setAttribute('role','status');x.type='button';x.className='zakryt';x.setAttribute('aria-label','Закрыть подсказку');x.innerHTML='<svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
v.append(s);B.append(v);
function spryatat(){v.classList.remove('on');s.textContent=''}
function pokazat(uzly,el,ms){s.textContent='';uzly.forEach(function(u){s.append(u)});if(dop)dop.remove();dop=el;if(el)v.append(el);v.classList.add('on');clearTimeout(vt);vt=setTimeout(spryatat,ms)}
x.onclick=spryatat;D.addEventListener('input',spryatat);D.addEventListener('keydown',function(e){if(e.key==='Escape')spryatat()});
function zhir(t){var b=D.createElement('b');b.textContent=t.length>34?t.slice(0,32)+'…':t;return b}
function poluchilos(c,gde){var a=null;if(gde==='igra'&&B.dataset.bot){a=D.createElement('a');a.href=B.dataset.bot;a.textContent='Открыть бота'}
  pokazat(['Скопировано: ',zhir(c)].concat(gde==='igra'?[]:[D.createElement('br'),gde==='rp'?'Вставьте в беседе ответом на сообщение':/^Эль,/.test(c)?'Вставьте в беседе':'Вставьте в беседе после «Эль,» или «/»']),a,4500)}
/* не вышло: даём готовое поле, где слово уже выделено */
function neVyshlo(c){var o=D.createElement('div'),i=D.createElement('input');o.className='rukami';i.readOnly=true;i.value=c;i.setAttribute('aria-label','Команда, чтобы скопировать вручную');o.append(i,x);
  pokazat(['Браузер не дал скопировать. Задержите палец на слове и выберите «Копировать»:'],o,20000);i.focus({preventScroll:true});i.setSelectionRange(0,c.length)}
/* запасной способ для встроенных браузеров */
function staro(t){var y=D.createElement('textarea'),byl=D.activeElement,ok=false;y.value=t;y.readOnly=true;y.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px';B.append(y);
  try{y.focus({preventScroll:true});y.select();y.setSelectionRange(0,t.length);ok=D.execCommand('copy')}catch(e){}y.remove();if(byl&&byl.focus)byl.focus({preventScroll:true});return ok}
function kopiya(t){var p;try{p=navigator.clipboard&&window.isSecureContext&&navigator.clipboard.writeText(t)}catch(e){}
  return p?p.then(function(){return true},function(){return staro(t)}):Promise.resolve(staro(t))}
D.addEventListener('click',function(e){var b=e.target.closest('.cmd');if(!b)return;var k=b.closest('[data-kniga]'),c=b.dataset.cmd;
  kopiya(c).then(function(ok){if(!ok)return neVyshlo(c);b.classList.add('ok');setTimeout(function(){b.classList.remove('ok')},1500);poluchilos(c,k?k.dataset.kniga:B.dataset.gde||'igra')})});
})();
