const L=require('./lib.js');const {C,line,poly,circ,T,page,hero,render}=L;
const F=+process.argv[3]||0,NF=20;const W=1280,H=960,N='#1f2a3f',SN='#F7F1E2';
let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g"><stop offset="0" stop-color="#F2C45A" stop-opacity="0.55"/><stop offset="1" stop-color="#F2C45A" stop-opacity="0"/></radialGradient><clipPath id="c"><rect x="60" y="60" width="1160" height="840"/></clipPath></defs>`+page(W,H,26);
s+=`<g clip-path="url(#c)"><rect x="60" y="60" width="1160" height="840" fill="${N}"/>`;
let q=7;const r=()=>(q=(q*16807)%2147483647)/2147483647;
const star=(x,y,R,f=C.OCH,w=3)=>{const p=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,k=i%2?R*.42:R;p.push([x+Math.cos(a)*k,y+Math.sin(a)*k]);}return poly(p,f,C.INK,w);};
// месяц
s+=`<path d="M1120 262 a52 52 0 1 0 34 74 a42 42 0 1 1 -34 -74Z" fill="#F0DDA6" stroke="${C.INK}" stroke-width="3"/>`;
let SNOW='';for(let i=0;i<34;i++){const x=70+r()*1140,y0=r()*180,R=1.8+r()*3,o=.55+r()*.45;for(let m=0;m<5;m++){const y=60+(y0+F/NF*180)%180+m*180;SNOW+=`<circle cx="${x+(m*53+i*7)%60+6*Math.sin((F/NF+i/9)*2*Math.PI)}" cy="${y}" r="${R}" fill="${SN}" opacity="${o}"/>`;}}
const fire=(x,y,R,ph,col)=>{const t=((F/NF+ph)%1);if(t>.62)return'';const k=t/.62,e=1-Math.pow(1-k,2.4);let g='';for(let a=0;a<14;a++){const A=a/14*2*Math.PI,l=R*e,l0=Math.max(0,l-R*.34*(1-k*.6));g+=`<line x1="${x+Math.cos(A)*l0}" y1="${y+Math.sin(A)*l0+22*k*k}" x2="${x+Math.cos(A)*l}" y2="${y+Math.sin(A)*l+26*k*k}" stroke="${col}" stroke-width="${6-3.5*k}" stroke-linecap="round" opacity="${k<.6?1:(1-k)/.4}"/>`;}return g;};
s+=fire(250,320,92,0,'#F0B93A')+fire(430,350,74,.42,'#D8553F')+fire(860,330,84,.22,'#7FA9D6')+fire(985,390,70,.66,'#F7F1E2')+fire(350,440,60,.75,'#6FB79F');
// башни
const tower=(x,y,w,h,win=[[0,.3]])=>{let g=poly([[x-w/2,y],[x-w/2,y-h],[x+w/2,y-h],[x+w/2,y]],'#CFC09A');g+=poly([[x-w/2-14,y-h],[x,y-h-w*1.05],[x+w/2+14,y-h]],SN);for(let k=1;k<h/34;k++)g+=line([[x-w/2+8+(k%2)*16,y-k*34],[x-w/2+34+(k%2)*16,y-k*34]],C.INK,1.5,.4)+line([[x+w/2-36+(k%2)*12,y-k*34+14],[x+w/2-12,y-k*34+14]],C.INK,1.5,.4);for(const[a,b]of win)g+=poly([[x+a*w-13,y-h*(1-b)+18],[x+a*w-13,y-h*(1-b)-18],[x+a*w+13,y-h*(1-b)-18],[x+a*w+13,y-h*(1-b)+18]],'#E8B13C');return g;};
const wall=(x1,x2,y,h)=>{let p=[[x1,y],[x1,y-h]];for(let x=x1;x<x2;x+=40)p.push([x,y-h-18],[x+20,y-h-18],[x+20,y-h],[x+40,y-h]);p.push([x2,y-h],[x2,y]);return poly(p,'#B9AA84');};
s+=wall(50,1230,760,96);
s+=tower(150,770,104,250,[[0,.28],[0,.62]])+tower(300,770,84,190,[[0,.35]])+tower(980,770,84,200,[[0,.35]])+tower(1125,770,104,270,[[0,.25],[0,.6]]);
// снег
s+=`<path d="${L.wob([[40,760],[260,738],[640,752],[1000,736],[1250,758],[1250,920],[40,920],[40,760]],1)}" fill="${SN}" stroke="${C.INK}" stroke-width="3"/>`;
for(const[x,y,w]of[[110,820,90],[330,868,120],[900,872,130],[1080,812,80],[560,884,80]])s+=line([[x,y],[x+w*.5,y-7],[x+w,y]],'#B7B4A8',2.4,.6);
// ёлка
s+=`<circle cx="640" cy="560" r="${315+22*Math.sin(F/NF*4*Math.PI)}" fill="url(#g)"/>`;
s+=poly([[622,830],[622,772],[658,772],[658,830]],'#7a5638');
const tier=(y,w,h)=>poly([[640-w,y],[640-w*.72,y+12],[640-w*.45,y],[640-w*.2,y+13],[640+w*.08,y],[640+w*.35,y+13],[640+w*.62,y],[640+w*.82,y+12],[640+w,y],[640+16,y-h],[640-16,y-h]],C.GRN,C.INK,4);
s+=tier(780,200,170)+tier(676,160,150)+tier(578,122,140)+tier(488,82,125);
const gar=(y,w)=>{let p=[];for(let i=0;i<=16;i++){const t=i/16;p.push([640-w+2*w*t,y+Math.sin(t*Math.PI)*22]);}return line(p,C.OCH,4,.5);};
s+=gar(735,150)+gar(634,112)+gar(538,78);
const cols=[C.RED,C.OCH,'#5C7FA8',SN];let k=0;
for(const[y,w,n]of[[758,166,8],[704,118,5],[656,128,6],[604,84,4],[560,92,5],[512,52,3],[470,54,3],[425,24,2]])for(let i=0;i<n;i++)s+=circ(640-w+2*w*i/(n-1),y+(i%2)*8,10,(k++,(k*7+Math.floor(F/2.5))%4===0?'#FFE98A':cols[k%4]),C.INK,2.4);
s+=star(640,352,42+5*Math.sin(F/NF*4*Math.PI),'#F0B93A',4);
// подарки
const gift=(x,y,w,h,a,b)=>poly([[x,y],[x,y-h],[x+w,y-h],[x+w,y]],a)+poly([[x+w/2-6,y],[x+w/2-6,y-h],[x+w/2+6,y-h],[x+w/2+6,y]],b,C.INK,2)+line([[x,y-h*.55],[x+w,y-h*.55]],b,8,.4)+poly([[x+w/2,y-h],[x+w/2-22,y-h-20],[x+w/2-26,y-h-2]],b,C.INK,2.4)+poly([[x+w/2,y-h],[x+w/2+22,y-h-20],[x+w/2+26,y-h-2]],b,C.INK,2.4);
s+=gift(470,846,84,62,C.RED,C.OCH)+gift(566,862,56,44,'#5C7FA8',SN)+gift(668,858,74,56,C.OCH,C.RED)+gift(754,842,62,72,C.GRN,C.OCH);
s+=hero(340,660,1.12,{shield:false,hood:C.RED,tunic:'#5C7FA8'})+hero(930,655,1.12,{shield:false,hood:C.OCH,tunic:C.RED});
for(const[x,y]of[[340,660],[930,655]])s+=`<path d="M${x-9} ${y+24} h18 v8 h-18Z" fill="#f1dcc0"/>`+line([[x-8,y+26],[x-3,y+30],[x+3,y+30],[x+8,y+26]],C.RED,2.4,.1)+circ(x-15,y+20,3.4,'#e59a80','#e59a80',1)+circ(x+15,y+20,3.4,'#e59a80','#e59a80',1);
s+=gift(368,770,40,34,C.OCH,C.RED);
s+=SNOW+'</g>'+line([[60,60],[1220,60],[1220,900],[60,900],[60,60]],C.INK,3,.6);
// лента с надписью
s+=poly([[170,108],[1110,108],[1080,160],[1110,212],[170,212],[200,160]],C.P,C.INK,4)+T(640,183,'С Новым 2027 годом!',{sc:1,size:74,col:C.RED,anchor:'middle'});
s+='</svg>';

render(s,process.argv[2]);