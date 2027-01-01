const { Resvg } = require('@resvg/resvg-js');
const fs = require('fs');
const FONTS = require('path').join(__dirname,'../../fonts');
const C={P:'#EFE3C8',INK:'#2B2118',RED:'#B8321F',GRN:'#3E7666',OCH:'#C9962E'};
let seed=11; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;}; const j=a=>(rnd()-0.5)*2*a;
function wob(pts,a=1.4,step=6){const o=[];for(let i=0;i<pts.length-1;i++){const[x1,y1]=pts[i],[x2,y2]=pts[i+1];const n=Math.max(1,Math.round(Math.hypot(x2-x1,y2-y1)/step));for(let k=0;k<n;k++){const t=k/n;o.push([x1+(x2-x1)*t+j(a),y1+(y2-y1)*t+j(a)]);}}o.push(pts[pts.length-1]);return 'M'+o.map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' L');}
const line=(pts,col=C.INK,w=3,a=1.2,fill='none')=>`<path d="${wob(pts,a)}" stroke="${col}" stroke-width="${w}" fill="${fill}" stroke-linecap="round" stroke-linejoin="round"/>`;
const poly=(pts,fill,col=C.INK,w=3)=>line([...pts,pts[0]],col,w,1,fill);
function circ(cx,cy,r,fill=C.P,col=C.INK,w=2.6){const n=Math.max(12,Math.round(r));const p=[];for(let i=0;i<=n;i++){const a=i/n*Math.PI*2;p.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r]);}return line(p,col,w,Math.min(1,r/12),fill);}
function hatch(x,y,w,h,col=C.INK,gap=9){let s='';for(let k=-h;k<w;k+=gap){const x1=x+Math.max(k,0),y1=y+Math.max(0,-k),x2=x+Math.min(k+h,w),y2=y+Math.min(h,w-k);if(x2>x1)s+=line([[x1,y1+0],[x2,y2]],col,1.6,0.6);}return s;}
const T=(x,y,t,o={})=>`<text x="${x}" y="${y}" font-family="${o.sc?'Alegreya SC':'Alegreya'}" font-weight="${o.sc?800:700}" font-size="${o.size||30}" fill="${o.col||C.INK}" text-anchor="${o.anchor||'start'}" opacity="${o.op??1}">${t}</text>`;
const note=(x,y,t,col=C.RED,size=24,anchor='start')=>`<g transform="translate(${x} ${y}) skewX(-10)">${T(0,0,t,{col,size,anchor,op:0.88})}</g>`;
function braid(x1,y1,x2,y2){const L=Math.hypot(x2-x1,y2-y1),n=Math.round(L/22),ux=(x2-x1)/L,uy=(y2-y1)/L,nx=-uy,ny=ux;let s='';for(const ph of [0,Math.PI]){const p=[];for(let i=0;i<=n*4;i++){const t=i/(n*4);const o=Math.sin(t*n*Math.PI+ph)*7;p.push([x1+ux*L*t+nx*o,y1+uy*L*t+ny*o]);}s+=`<path d="${wob(p,0.4,4)}" stroke="${ph?C.RED:C.INK}" stroke-width="2.6" fill="none"/>`;}return s;}
function page(W,H,m=44){let s=`<defs><filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0.36  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 0.10 0"/></filter><filter id="blot" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="9"/><feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.40  0 0 0 0 0.20  0 0 0 0.16 -0.02"/></filter></defs><rect width="${W}" height="${H}" fill="${C.P}"/><rect width="${W}" height="${H}" filter="url(#blot)"/><rect width="${W}" height="${H}" filter="url(#paper)"/>`;
 const fw=W-2*m,fh=H-2*m;s+=line([[m,m],[m+fw,m],[m+fw,m+fh],[m,m+fh],[m,m]],C.INK,3,0.8)+line([[m+22,m+22],[m+fw-22,m+22],[m+fw-22,m+fh-22],[m+22,m+fh-22],[m+22,m+22]],C.INK,3,0.8);
 s+=braid(m+11,m+11,m+fw-11,m+11)+braid(m+11,m+fh-11,m+fw-11,m+fh-11)+braid(m+11,m+11,m+11,m+fh-11)+braid(m+fw-11,m+11,m+fw-11,m+fh-11);return s;}
// фигурка миниатюры: голова, рубаха, ноги; предмет в руке
function hero(x,y,s=1,o={}){const tunic=o.tunic||C.RED;let g=`<g transform="translate(${x} ${y}) scale(${s})">`;
 const limb=(p,col,w)=>line(p,C.INK,w+5,0.6)+line(p,col,w,0.6);
 g+=limb([[-14,118],[-18,166]],'#8a6a4a',12)+limb([[14,118],[18,166]],'#8a6a4a',12);
 g+=poly([[-30,166],[-6,166],[-8,178],[-32,178]],C.INK,C.INK,2)+poly([[6,166],[30,166],[32,178],[8,178]],C.INK,C.INK,2);
 g+=limb([[-24,50],[-46,96]],tunic,12)+limb([[24,50],[44,90]],tunic,12);
 g+=circ(-47,99,6,'#f1dcc0',C.INK,2.2)+circ(45,93,6,'#f1dcc0',C.INK,2.2);
 g+=poly([[-26,40],[26,40],[40,128],[-40,128]],tunic,C.INK,3.5);
 g+=line([[-36,112],[36,112]],C.INK,2)+line([[-38,122],[38,122]],C.INK,2);for(let k=-30;k<=30;k+=12)g+=circ(k,117,3,C.OCH,C.INK,1.2);
 g+=line([[-31,74],[31,74]],C.OCH,6)+line([[0,42],[0,72]],C.INK,2);
 if(o.item==='bow')g+=line([[48,20],[70,60],[70,100],[48,140]],C.INK,4,0.4)+line([[48,20],[48,140]],C.RED,1.6,0.2)+line([[28,82],[80,72]],C.INK,2.4,0.3)+poly([[80,72],[70,66],[72,78]],C.INK,C.INK,1);
 if(o.item==='sword')g+=line([[45,93],[90,0]],C.INK,4)+line([[36,82],[56,96]],C.INK,4);
 if(o.shield!==false)g+=line([[-84,64],[-40,64],[-40,102],[-62,126],[-84,102],[-84,64]],C.INK,3.5,0.8,C.GRN)+line([[-62,68],[-62,120]],C.OCH,3)+line([[-80,86],[-44,86]],C.OCH,3);
 g+=line([[-4,40],[-6,30],[6,30],[4,40]],C.INK,2,0.3,'#f1dcc0');
 g+=circ(0,8,24,'#f1dcc0',C.INK,3.2)+circ(-8,8,2.8,C.INK,C.INK,1)+circ(8,8,2.8,C.INK,C.INK,1)+line([[0,10],[-2,18],[2,19]],C.INK,1.8,0.2)+line([[-6,25],[6,25]],C.RED,2,0.2);
 g+=poly([[-28,6],[-24,-14],[-6,-30],[22,-34],[30,-10],[28,6],[16,-6],[-16,-6]],o.hood||C.GRN,C.INK,3)+line([[22,-34],[40,-44]],C.INK,3,0.3);
 if(o.crown)g+=poly([[-18,-8],[-18,-24],[-9,-14],[0,-28],[9,-14],[18,-24],[18,-8]],C.OCH,C.INK,2.6);
 return g+'</g>';}
function render(svg,file,w){const r=new Resvg(svg,{fitTo:w?{mode:'width',value:w}:undefined,font:{fontFiles:[`${FONTS}/Alegreya-Bold.ttf`,`${FONTS}/AlegreyaSC-ExtraBold.ttf`],loadSystemFonts:false,defaultFontFamily:'Alegreya'}});fs.writeFileSync(file,r.render().asPng());}
module.exports={reseed:(n=11)=>{seed=n;},C,j,wob,line,poly,circ,hatch,T,note,page,hero,render,braid};
