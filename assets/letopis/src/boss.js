const { Resvg } = require('@resvg/resvg-js');
const fs = require('fs');
const OUT=(process.argv[2]||require('path').join(__dirname,'..','build'))+'/';require('fs').mkdirSync(OUT,{recursive:true});
const FONTS = require('path').join(__dirname,'../../fonts');
const P='#EFE3C8', INK='#2B2118', RED='#B8321F', GRN='#3E7666', OCH='#C9962E';
let seed=7; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
const j=(a)=> (rnd()-0.5)*2*a;
// плотная ломаная с дрожанием пера
function wob(pts, a=1.6, step=6){const out=[];for(let i=0;i<pts.length-1;i++){const [x1,y1]=pts[i],[x2,y2]=pts[i+1];const n=Math.max(1,Math.round(Math.hypot(x2-x1,y2-y1)/step));for(let k=0;k<n;k++){const t=k/n;out.push([x1+(x2-x1)*t+j(a),y1+(y2-y1)*t+j(a)]);}}out.push(pts[pts.length-1]);return 'M'+out.map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' L');}
// кривая по точкам (Catmull-Rom) -> точки
function spline(c, n=14){const r=[];for(let i=0;i<c.length-1;i++){const p0=c[i-1]||c[i],p1=c[i],p2=c[i+1],p3=c[i+2]||c[i+1];for(let k=0;k<n;k++){const t=k/n,t2=t*t,t3=t2*t;r.push([0,1].map(d=>0.5*((2*p1[d])+(-p0[d]+p2[d])*t+(2*p0[d]-5*p1[d]+4*p2[d]-p3[d])*t2+(-p0[d]+3*p1[d]-3*p2[d]+p3[d])*t3)));}}r.push(c[c.length-1]);return r;}
// тело змея: широкая чернильная обводка, внутри киноварь, чешуя дугами
function body(c, w=58, fill=RED){const pts=spline(c);const d=wob(pts,1.2);let s=`<path d="${d}" stroke="${INK}" stroke-width="${w+8}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;s+=`<path d="${d}" stroke="${fill}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
 // чешуя
 for(let i=2;i<pts.length-2;i+=3){const [x,y]=pts[i],[x2,y2]=pts[i+1];const a=Math.atan2(y2-y,x2-x);const nx=-Math.sin(a),ny=Math.cos(a);for(const o of [-w*0.28,0,w*0.28]){const cx=x+nx*o,cy=y+ny*o;const r=w*0.13;const ax=cx-Math.cos(a)*r,ay=cy-Math.sin(a)*r;s+=`<path d="M${(ax+nx*r).toFixed(1)} ${(ay+ny*r).toFixed(1)} Q${(cx+Math.cos(a)*r*0.9).toFixed(1)} ${(cy+Math.sin(a)*r*0.9).toFixed(1)} ${(ax-nx*r).toFixed(1)} ${(ay-ny*r).toFixed(1)}" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;}}
 // полоса брюха
 s+=`<path d="${wob(pts.map(([x,y],i)=>{const q=pts[Math.min(i+1,pts.length-1)],p=pts[Math.max(i-1,0)];const a=Math.atan2(q[1]-p[1],q[0]-p[0]);return [x-Math.sin(a)*w*0.42,y+Math.cos(a)*w*0.42];}),0.8)}" stroke="${OCH}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.9"/>`;
 return s;}
function head(x,y,ang,sc=1){return `<g transform="translate(${x} ${y}) rotate(${ang}) scale(${sc})">
 <path d="M-10 -34 C 40 -46, 92 -30, 108 -6 C 112 4, 104 14, 92 16 L 60 18 C 40 30, 0 40, -10 34 Z" fill="${RED}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
 <path d="M60 18 C 76 22, 92 20, 104 12" stroke="${INK}" stroke-width="3" fill="none"/>
 <path d="M104 6 L 140 0 L 150 -10 M140 0 L 152 8" stroke="${RED}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
 <path d="M104 6 L 140 0" stroke="${INK}" stroke-width="1" fill="none"/>
 <circle cx="58" cy="-14" r="9" fill="${P}" stroke="${INK}" stroke-width="3"/><circle cx="60" cy="-14" r="4" fill="${INK}"/>
 <path d="M20 -38 L 30 -62 L 40 -40 M44 -42 L 58 -64 L 64 -40" fill="${GRN}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
 <path d="M8 -20 l10 4 M8 -4 l10 4 M8 12 l10 4 M24 -24 l10 4 M24 8 l10 4" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
</g>`;}
const W=1080,H=1350;
let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0.36  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 0.10 0"/></filter>
<filter id="blot" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="9"/><feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.40  0 0 0 0 0.20  0 0 0 0.16 -0.02"/></filter></defs>
<rect width="${W}" height="${H}" fill="${P}"/><rect width="${W}" height="${H}" filter="url(#blot)"/><rect width="${W}" height="${H}" filter="url(#paper)"/>`;
// рамка-плетёнка
const fx=44,fy=44,fw=W-88,fh=H-88;
svg+=`<path d="${wob([[fx,fy],[fx+fw,fy],[fx+fw,fy+fh],[fx,fy+fh],[fx,fy]],0.8)}" stroke="${INK}" stroke-width="3" fill="none"/>`;
svg+=`<path d="${wob([[fx+22,fy+22],[fx+fw-22,fy+22],[fx+fw-22,fy+fh-22],[fx+22,fy+fh-22],[fx+22,fy+22]],0.8)}" stroke="${INK}" stroke-width="3" fill="none"/>`;
function braid(x1,y1,x2,y2){const L=Math.hypot(x2-x1,y2-y1),n=Math.round(L/22),ux=(x2-x1)/L,uy=(y2-y1)/L,nx=-uy,ny=ux;let s='';for(const ph of [0,Math.PI]){const pts=[];for(let i=0;i<=n*4;i++){const t=i/(n*4);const o=Math.sin(t*n*Math.PI+ph)*7;pts.push([x1+ux*L*t+nx*o,y1+uy*L*t+ny*o]);}s+=`<path d="${wob(pts,0.4,4)}" stroke="${ph?RED:INK}" stroke-width="2.6" fill="none"/>`;}return s;}
svg+=braid(fx+11,fy+11,fx+fw-11,fy+11)+braid(fx+11,fy+fh-11,fx+fw-11,fy+fh-11)+braid(fx+11,fy+11,fx+11,fy+fh-11)+braid(fx+fw-11,fy+11,fx+fw-11,fy+fh-11);
// пометы на полях
const note=(x,y,t,c=INK,size=24,anchor='start')=>`<g transform="translate(${x} ${y}) skewX(-10)"><text x="0" y="0" font-family="Alegreya" font-weight="700" font-size="${size}" fill="${c}" text-anchor="${anchor}" opacity="0.85">${t}</text></g>`;
svg+=note(130,128,'Мировой босс · лист тридцатого декабря',INK,26);
svg+=note(1000,128,'эскиз',RED,26,'end');
// буквица И из двух змеев
const L1=[[170,770],[160,640],[178,520],[158,400],[168,300]];
const R1=[[392,780],[400,660],[384,540],[402,420],[392,290]];
const D1=[[176,700],[250,600],[300,520],[340,430],[392,330]];
svg+=body(L1,58,RED)+body(R1,58,RED)+body(D1,46,GRN);
svg+=head(168,292,-112,0.95);   // голова левого змея смотрит вверх
svg+=head(392,286,-70,0.95);
// хвосты
svg+=`<path d="${wob(spline([[392,780],[430,812],[470,800],[460,770],[438,780]]),0.8)}" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/>`;
svg+=`<path d="${wob(spline([[170,770],[130,808],[96,790],[110,762],[132,772]]),0.8)}" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/>`;
// заголовок
svg+=`<text x="500" y="300" font-family="Alegreya SC" font-weight="800" font-size="58" fill="${RED}">Морозный</text>`;
svg+=`<text x="500" y="364" font-family="Alegreya SC" font-weight="800" font-size="58" fill="${RED}">Змей Илвир</text>`;
// строка летописи, съеденная на долю урона
const words='Где он прополз, реки встают льдом. Вышел змей с полей летописи и ест её строки. Беседы Эльтара бьют его словом и железом, и каждая строка отнимает у змея кусок. Кто ударит последним, того имя впишут киноварью.'.split(' ');
const hpLeft=0.41, eaten=Math.round(words.length*(1-hpLeft));
const lines=[];let cur=[],len=0;for(const w of words){if(len+w.length>27&&cur.length){lines.push(cur);cur=[];len=0;}cur.push(w);len+=w.length+1;}lines.push(cur);
let wi=0,y=440;
// шрифт моноширинно не считаем, ширину слова оцениваем грубо
for(const line of lines){let x=500;for(const w of line){const ww=w.length*16.2+12;const gone=wi<eaten;svg+=`<text x="${x}" y="${y}" font-family="Alegreya" font-weight="700" font-size="32" fill="${INK}" opacity="${gone?0.28:1}">${w}</text>`;if(gone){svg+=`<path d="${wob([[x-3,y-10],[x+ww-10,y-12]],1.6,5)}" stroke="${RED}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;}x+=ww;wi++;}y+=46;}
// следы зубов на границе съеденного
svg+=note(500,y+4,'Съедено 59 % строки.',RED,24)+note(500,y+36,'Здоровья осталось 410 тыс. из 1 млн.',RED,24);
// толпа голов
let by=975;svg+=`<text x="130" y="${by-40}" font-family="Alegreya SC" font-weight="800" font-size="38" fill="${INK}">Бьют змея</text>`;
const rows=[['Фарм уток',41,RED],['Таверна у моста',27,GRN],['Ночной дозор',12,INK]];
for(const [name,pct,col] of rows){svg+=`<text x="130" y="${by+12}" font-family="Alegreya" font-weight="700" font-size="30" fill="${INK}">${name}</text>`;
 const n=Math.round(pct*0.55);let hx=440;for(let i=0;i<n;i++){const hy=by+j(3);const r=13+j(1);svg+=`<path d="M${(hx-14).toFixed(1)} ${(hy+30).toFixed(1)} Q${hx} ${(hy+8).toFixed(1)} ${(hx+14).toFixed(1)} ${(hy+30).toFixed(1)}" fill="${P}" stroke="${INK}" stroke-width="2.4"/><circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${r.toFixed(1)}" fill="${P}" stroke="${INK}" stroke-width="2.6"/>`;if(i%3===0)svg+=`<path d="M${(hx-11).toFixed(1)} ${(hy-6).toFixed(1)} Q${hx} ${(hy-20).toFixed(1)} ${(hx+11).toFixed(1)} ${(hy-6).toFixed(1)}" fill="${col}" stroke="${INK}" stroke-width="2"/>`;hx+=20;}
 svg+=`<text x="${hx+30}" y="${by+12}" font-family="Alegreya" font-weight="700" font-size="30" fill="${col===INK?INK:col}">${pct} %</text>`;by+=96;}
svg+=note(130,1250,'Последний удар ещё не нанесён. Названия бесед для примера.',RED,24);
svg+='</svg>';
fs.writeFileSync(OUT+'eskiz-boss.svg',svg);
const r=new Resvg(svg,{font:{fontFiles:[`${FONTS}/Alegreya-Bold.ttf`,`${FONTS}/AlegreyaSC-ExtraBold.ttf`],loadSystemFonts:false,defaultFontFamily:'Alegreya'}});
fs.writeFileSync(OUT+'eskiz-boss.png',r.render().asPng());
console.log('ok', svg.length);
