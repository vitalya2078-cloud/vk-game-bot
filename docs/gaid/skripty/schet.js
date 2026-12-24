/* Просмотры, лайки и дизлайки новостей. Код браузера случайный, лежит только у читателя.
   Запрос прежний: {s:[новости], who, see?, v?}, ответ {новость:{s,l,d,me}}. Сервер не ответил: страница просто без цифр. */
(function(){var A="@API@",D=document,w;function kod(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),function(b){return b.toString(16).padStart(2,"0")}).join("")}
try{w=localStorage.who||(localStorage.who=kod())}catch(e){w=kod()}
var c=[].slice.call(D.querySelectorAll(".cnt")),V=D.querySelector(".vote"),M=D.querySelector(".vote-msg"),s=c.map(function(x){return x.dataset.n}),me=0,zhdem=false;if(!s.length)return;
function ask(b){b.s=s;b.who=w;return fetch(A,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(show)}
function show(r){c.forEach(function(x){var q=r[x.dataset.n];if(!q)return;x.classList.add("on");[].forEach.call(x.querySelectorAll("[data-k]"),function(i){i.textContent=q[i.dataset.k].toLocaleString("ru")})});
if(V){var q=r[V.dataset.n];if(!q)return;me=q.me;V.classList.add("on");[].forEach.call(V.querySelectorAll("button"),function(b){var v=+b.dataset.v;b.setAttribute("aria-pressed",String(me===v));b.querySelector("i").textContent=(v>0?q.l:q.d).toLocaleString("ru")})}}
ask(V?{see:V.dataset.n}:{}).catch(function(){});
if(V)V.addEventListener("click",function(e){var b=e.target.closest("button");if(!b||zhdem)return;var v=+b.dataset.v;zhdem=true;ask({see:V.dataset.n,v:me===v?0:v}).then(function(){M.textContent=""},function(){M.textContent="Не получилось сохранить. Попробуйте ещё раз чуть позже."}).then(function(){zhdem=false})})})();
