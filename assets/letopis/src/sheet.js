// Общие части листов: перо, деревья, звери и раскладка листа 1280×720.
const L=require('./lib.js');const {C,line,poly,circ,hatch,T,note,page,hero,render,j}=L;
const OUT=(process.argv[2]||require('path').join(__dirname,'..','build'))+'/';require('fs').mkdirSync(OUT,{recursive:true});
const band=(p,c,w=40)=>`<path d="${L.wob(p,0.8)}" stroke="${C.INK}" stroke-width="${w+8}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${L.wob(p,0.8)}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const tree=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,0],[0,-40]],C.INK,5)+poly([[-30,-30],[30,-30],[0,-110]],C.GRN,C.INK,3)+poly([[-24,-62],[24,-62],[0,-130]],C.GRN,C.INK,3)+'</g>';
const coin=(x,y,r=16)=>circ(x,y,r,C.OCH,C.INK,2.4)+circ(x,y,r*0.55,'none',C.INK,1.4);
function beast(x,y,s=1,col='#9a8a76'){return `<g transform="translate(${x} ${y}) scale(${s})">`+
 line([[-50,30],[-56,80]],C.INK,9)+line([[-20,34],[-16,82]],C.INK,9)+line([[30,34],[26,82]],C.INK,9)+line([[56,28],[62,80]],C.INK,9)+
 `<path d="M-80 0 Q-70 -50 0 -46 Q60 -44 76 -14 Q84 30 40 40 L-50 40 Q-86 36 -80 0Z" fill="${col}" stroke="${C.INK}" stroke-width="3.5"/>`+
 hatch(-60,4,110,30,C.INK,10).replace(/<path/g,'<path opacity="0.45"')+
 `<path d="M60 -30 L118 -40 L140 -18 L112 0 L74 -2Z" fill="${col}" stroke="${C.INK}" stroke-width="3.5"/>`+poly([[70,-36],[78,-70],[92,-38]],col,C.INK,3)+circ(112,-24,4,C.INK,C.INK,1)+
 line([[124,-6],[132,0],[140,-8]],C.P,2.4,0.2)+line([[-80,-4],[-118,-36]],C.INK,7)+'</g>';}
// Горизонтальный лист 1280×720: сцена слева, текст справа. Сцены нарисованы в поле 130..950 × 330..950.
const W=1280,H=720;
function wrap(t,n){const out=[];let cur='';for(const w of t.split(' ')){if(cur&&(cur+' '+w).length>n){out.push(cur);cur=w;}else cur=cur?cur+' '+w:w;}if(cur)out.push(cur);return out;}
function sheet(file,head,title,sub,scene,rows,nb){let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H,26);
 const k=0.88,sx=60-130*k,sy=(H-620*k)/2-330*k+6;
 s+=`<g transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)}) scale(${k})">${scene}</g>`;
 s+=line([[790,90],[790,630]],C.INK,2,1.5);
 const X=820;let y=110;
 s+=note(X,y,head,C.INK,24);y+=60;
 for(const l of wrap(title,13)){s+=T(X,y,l,{sc:1,size:48,col:C.RED});y+=54;}
 if(sub){y+=4;for(const l of wrap(sub,30)){s+=note(X,y,l,C.INK,26);y+=34;}}
 y+=26;for(const r of rows)for(const l of wrap(r,23)){s+=T(X,y,l,{size:34});y+=44;}
 if(nb){let ny=H-62-(wrap(nb,34).length-1)*30;for(const l of wrap(nb,34)){s+=note(X,ny,l,C.RED,23);ny+=30;}}
 s+='</svg>';require('fs').writeFileSync(OUT+file+'.svg',s);render(s,OUT+file+'.png');}
const ground=(y=880)=>line([[130,y],[300,y-14],[520,y+6],[760,y-12],[950,y]],C.INK,3)+hatch(130,y+8,820,50,C.GRN,16);
module.exports={OUT,band,tree,coin,beast,wrap,sheet,ground,W,H};
