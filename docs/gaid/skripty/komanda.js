/* страница РП 18+: открывается один раз за посещение */
(function(){var b=document.getElementById('adult'),v=document.getElementById('vzr');if(!b)return;
function da(){v.hidden=false;b.closest('.ask').remove()}
try{if(sessionStorage.getItem('vzr'))return da()}catch(e){}
b.onclick=function(){try{sessionStorage.setItem('vzr','1')}catch(e){}da();var h=v.querySelector('h2');h.tabIndex=-1;h.focus({preventScroll:true})}})();
