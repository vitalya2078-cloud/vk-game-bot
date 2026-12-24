/* полоса меню на компьютере становится плотной, когда страница сдвинулась */
(function(){function v(){document.body.classList.toggle('vniz',scrollY>8)}addEventListener('scroll',v,{passive:true});v()})();
