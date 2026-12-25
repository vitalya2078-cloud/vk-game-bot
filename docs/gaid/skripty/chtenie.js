/* статья: сколько прочитано и какой раздел сейчас на экране */
(function(){var D=document,t=D.querySelector('.txt'),p=D.querySelector('.chtenie i'),h=[].slice.call(D.querySelectorAll('.txt h2[id]')),a=[].slice.call(D.querySelectorAll('.ogl a')),z=0;
function r(){z=0;var q=t.getBoundingClientRect(),v=innerHeight,k=Math.min(1,Math.max(0,(v*.5-q.top)/q.height)),n=-1;p.style.transform='scaleX('+(scrollY<8?0:k)+')';h.forEach(function(x,i){if(x.getBoundingClientRect().top<v*.35)n=i});a.forEach(function(x,i){if(i===n)x.setAttribute('aria-current','true');else x.removeAttribute('aria-current')})}
addEventListener('scroll',function(){if(!z)z=requestAnimationFrame(r)},{passive:true});r()})();
