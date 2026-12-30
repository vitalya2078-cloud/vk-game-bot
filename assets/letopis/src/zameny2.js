// Замены картинок классов (assets/media/cls_*.jpg, 650×400): у каждого свой силуэт, одежда и оружие.
const fs=require('fs'),path=require('path');
const L=require('./lib.js');const {C,line,poly,circ,hatch,page,render,j}=L;
const {person,SKIN,BROWN,DARK,STEEL}=require('./figures.js');
const OUT=(process.argv[2]||path.join(__dirname,'..','build'))+'/zameny/';fs.mkdirSync(OUT,{recursive:true});
const W=1300,H=800;
const sv=(name,body)=>{const s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H,20)+body+'</svg>';fs.writeFileSync(OUT+name+'.svg',s);render(s,OUT+name+'.png',650);};
const HANDS={down:[[-40,-80],[40,-82]],up:[[-38,-86],[38,-176]],offer:[[-40,-100],[50,-108]],hold:[[-30,-104],[34,-104]]};
const hp=(x,y,s,pose,i,flip)=>{const [hx,hy]=HANDS[pose||'down'][i];return [x+hx*s*(flip?-1:1),y+hy*s];};
const sky=(c='#f3ead2')=>`<rect x="62" y="62" width="1176" height="676" fill="${c}"/>`;
const ground=(y=740,c=C.GRN)=>line([[62,y-10],[400,y-24],[800,y-6],[1238,y-20]],C.INK,3,1.4)+hatch(62,y-6,1176,60,c,18);
const hills=(c='#d9cba8')=>`<path d="M62 560 Q250 420 480 520 Q700 380 940 500 Q1100 420 1238 480 L1238 740 L62 740Z" fill="${c}" stroke="${C.INK}" stroke-width="3"/>`;
const sword=(x,y,a=-60,len=230)=>{const r=a*Math.PI/180,ex=x+Math.cos(r)*len,ey=y+Math.sin(r)*len,gx=Math.cos(r+Math.PI/2)*30,gy=Math.sin(r+Math.PI/2)*30;return line([[x-Math.cos(r)*30,y-Math.sin(r)*30],[x,y]],BROWN,10,0.3)+line([[x,y],[ex,ey]],STEEL,14,0.6)+line([[x,y],[ex,ey]],C.INK,2,0.6)+line([[x-gx,y-gy],[x+gx,y+gy]],C.OCH,10,0.3);};
const shield=(x,y,s,c,c2)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[-70,-90],[70,-90],[70,10],[0,90],[-70,10],[-70,-90]],C.INK,5,0.8,c)+line([[0,-84],[0,80]],c2,9)+line([[-64,-30],[64,-30]],c2,9)+'</g>';
const tree=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,0],[0,-40]],BROWN,10)+[0,1,2,3].map(k=>poly([[-80+k*16,-30-k*60],[80-k*16,-30-k*60],[0,-120-k*60]],C.GRN,C.INK,3)).join('')+'</g>';
const flame=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-40 0 Q-50 -60 -10 -110 Q-6 -60 20 -80 Q50 -40 40 0 Q20 20 -40 0Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/><path d="M-18 0 Q-22 -36 0 -60 Q20 -30 18 0Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2.4"/></g>`;
const skull=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})">`+circ(0,0,26,'#f6efdc',C.INK,3)+poly([[-14,18],[14,18],[12,34],[-12,34]],'#f6efdc',C.INK,2.6)+circ(-9,-2,7,C.INK,C.INK,1)+circ(9,-2,7,C.INK,C.INK,1)+line([[-6,26],[-6,34]],C.INK,2)+line([[6,26],[6,34]],C.INK,2)+'</g>';
const axe=(x,y,a=-80)=>{const r=a*Math.PI/180,ex=x+Math.cos(r)*170,ey=y+Math.sin(r)*170;return line([[x,y],[ex,ey]],BROWN,10,0.4)+`<path d="M${ex-10} ${ey+10} Q${ex+60} ${ey-10} ${ex+50} ${ey+60} Q${ex+20} ${ey+40} ${ex} ${ey+40}Z" fill="${STEEL}" stroke="${C.INK}" stroke-width="3"/>`;};
const dagger=(x,y,a)=>{const r=a*Math.PI/180;return line([[x,y],[x+Math.cos(r)*90,y+Math.sin(r)*90]],STEEL,8,0.3)+line([[x,y],[x+Math.cos(r)*90,y+Math.sin(r)*90]],C.INK,1.4,0.3)+line([[x-Math.cos(r)*24,y-Math.sin(r)*24],[x,y]],DARK,9,0.2)+line([[x+Math.cos(r+1.57)*16,y+Math.sin(r+1.57)*16],[x-Math.cos(r+1.57)*16,y-Math.sin(r+1.57)*16]],C.OCH,6,0.2);};
const leaf=(x,y,a,s=1,c=C.GRN)=>`<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})"><path d="M0 0 Q20 -24 0 -52 Q-20 -24 0 0Z" fill="${c}" stroke="${C.INK}" stroke-width="2.4"/>`+line([[0,0],[0,-48]],C.INK,1.2,0.2)+'</g>';
const S=2.55,FY=730,X=650;

// Воин
{let s=sky()+hills()+ground()+line([[230,700],[230,240]],BROWN,10)+poly([[230,250],[400,270],[370,330],[400,390],[230,380]],C.RED,C.INK,4)+circ(300,320,30,C.OCH,C.INK,3);
 s+=person(X,FY,S,{col:'#9a9284',col2:C.RED,hat:'helm',beard:'short',hair:'#5a4634',pose:'hold',w:1.15,belt:BROWN});
 for(let k=0;k<6;k++)s+=line([[X-50,FY-330+k*28],[X+50,FY-330+k*28]],C.INK,1.6,0.6).replace(/<path/,'<path opacity="0.6"');
 s+=sword(...hp(X,FY,S,'hold',1),-75,280)+shield(...hp(X,FY,S,'hold',0),1.25,C.RED,C.OCH);
 sv('cls_warrior',s);}
// Маг
{let s=sky('#e9e2cf');for(let k=0;k<26;k++)s+=circ(90+(k*173)%1120,90+(k*97)%360,3+(k%3)*2,C.OCH,C.INK,1);
 s+=ground(740,C.RED)+poly([[920,740],[1120,740],[1120,700],[920,700]],C.RED,C.INK,3)+poly([[930,700],[1110,700],[1100,660],[940,660]],C.GRN,C.INK,3);
 s+=person(X,FY,S,{robe:true,col:'#4b5e86',col2:C.OCH,hat:'pointed',hatCol:'#4b5e86',beard:'long',hair:'#e8e1d2',pose:'offer'});
 const [lx,ly]=hp(X,FY,S,'offer',0),[rx,ry]=hp(X,FY,S,'offer',1);s+=line([[lx,ly+140],[lx-6,ly-260]],BROWN,10,0.4)+circ(lx-6,ly-276,20,'#9fd0c3',C.INK,3)+flame(rx+40,ry-20,1.1);
 sv('cls_mage',s);}
// Следопыт
{let s=sky()+tree(170,720,1.3)+tree(320,700,1.0)+tree(1060,720,1.2)+tree(1180,690,0.9)+ground();
 s+=person(X,FY,S,{col:'#5d7a4c',col2:BROWN,hat:'hood',hatCol:'#5d7a4c',cloak:'#4a5e3c',beard:'short',hair:'#8a5a3a',pose:'offer',belt:BROWN});
 const [lx,ly]=hp(X,FY,S,'offer',0),[rx,ry]=hp(X,FY,S,'offer',1);
 s+=`<path d="M${lx+10} ${ly-200} Q${lx-90} ${ly} ${lx+10} ${ly+200}" stroke="${BROWN}" stroke-width="12" fill="none"/>`+line([[lx+10,ly-200],[rx,ry],[lx+10,ly+200]],C.INK,2,0.3)+line([[lx-30,ly],[rx+40,ry-6]],C.INK,3,0.3)+poly([[rx+40,ry-6],[rx+20,ry-18],[rx+22,ry+6]],STEEL,C.INK,2);
 s+=poly([[X-110,FY-400],[X-60,FY-420],[X-30,FY-260],[X-80,FY-250]],BROWN,C.INK,3)+[0,1,2].map(k=>line([[X-90+k*16,FY-410],[X-110+k*16,FY-470]],C.INK,3)+poly([[X-110+k*16,FY-470],[X-120+k*16,FY-490],[X-100+k*16,FY-480]],C.RED,C.INK,1.6)).join('');
 sv('cls_ranger',s);}
// Паладин
{let s=sky('#f6efdc');for(let k=0;k<14;k++){const a=-Math.PI+k*Math.PI/13;s+=line([[X+Math.cos(a)*240,FY-470+Math.sin(a)*240],[X+Math.cos(a)*400,FY-470+Math.sin(a)*400]],C.OCH,4,1);}
 s+=hills('#e6d7b6')+ground();
 s+=person(X,FY,S,{col:'#f1ead6',col2:C.OCH,hat:'helm',beard:'none',hair:'#c9a05a',pose:'up',w:1.1,belt:C.OCH});
 s+=line([[X-40,FY-360],[X-40,FY-200]],C.RED,10)+line([[X-80,FY-300],[X,FY-300]],C.RED,10);
 const [rx,ry]=hp(X,FY,S,'up',1);s+=line([[rx,ry+40],[rx+10,ry-150]],BROWN,10,0.3)+circ(rx+12,ry-170,30,C.OCH,C.INK,3.5)+[0,1,2,3,4,5].map(k=>{const a=k*Math.PI/3;return poly([[rx+12+Math.cos(a)*28,ry-170+Math.sin(a)*28],[rx+12+Math.cos(a+0.3)*44,ry-170+Math.sin(a+0.3)*44],[rx+12+Math.cos(a-0.3)*44,ry-170+Math.sin(a-0.3)*44]],STEEL,C.INK,2);}).join('');
 s+=shield(...hp(X,FY,S,'up',0),1.15,'#f1ead6',C.RED);
 sv('cls_paladin',s);}
// Разбойник
{let s=sky('#2f3a4a');for(let k=0;k<30;k++)s+=circ(80+(k*197)%1140,80+(k*131)%260,2+(k%3),'#fbf7ec','#fbf7ec',0.5);s+=circ(1080,170,50,'#f3ead2',C.INK,3);
 [[62,420,240],[302,470,200],[502,440,0],[880,460,180],[1060,400,178]].forEach(([x,y,w])=>{if(w)s+=poly([[x,y],[x+w,y],[x+w,740],[x,740]],'#4a4238',C.INK,3)+poly([[x-10,y],[x+w+10,y],[x+w/2,y-80]],'#3a2f26',C.INK,3)+poly([[x+w/2-18,y+60],[x+w/2+18,y+60],[x+w/2+18,y+100],[x+w/2-18,y+100]],C.OCH,C.INK,2);});
 s+=line([[62,740],[1238,740]],C.INK,3);
 s+=person(X,FY,S,{col:'#3b3a3f',col2:C.RED,hat:'hood',hatCol:'#26252a',cloak:'#26252a',hair:'#26252a',pose:'offer',pants:'#2f2b28',belt:C.RED});
 s+=poly([[X-24*S/2.55*2.55/1,FY-160*S],[X+24*S,FY-160*S],[X+22*S,FY-150*S],[X-22*S,FY-150*S]],'#26252a',C.INK,2);
 const [lx,ly]=hp(X,FY,S,'offer',0),[rx,ry]=hp(X,FY,S,'offer',1);s+=dagger(lx,ly,-120)+dagger(rx,ry,-40);
 sv('cls_rogue',s);}
// Некромант
{let s=sky('#d9d4c4')+hills('#bfb6a0');for(const [x,y] of [[180,690],[300,670],[1000,680],[1130,700]])s+=`<path d="M${x-30} ${y} L${x-30} ${y-70} Q${x} ${y-110} ${x+30} ${y-70} L${x+30} ${y}Z" fill="#9a9284" stroke="${C.INK}" stroke-width="3"/>`+line([[x-14,y-50],[x+14,y-50]],C.INK,2)+line([[x-10,y-34],[x+10,y-34]],C.INK,2);
 s+=ground(740,C.INK);
 s+=person(X,FY,S,{robe:true,col:'#2f2b33',col2:C.GRN,hat:'hood',hatCol:'#1f1c22',cloak:'#1f1c22',hair:'#1f1c22',pose:'offer'});
 const [lx,ly]=hp(X,FY,S,'offer',0),[rx,ry]=hp(X,FY,S,'offer',1);s+=line([[lx,ly+140],[lx-6,ly-240]],DARK,10,0.4)+skull(lx-6,ly-266,1.1);
 for(let k=0;k<5;k++)s+=`<path d="M${rx+20} ${ry} q${20+k*14} ${-30-k*16} ${60+k*10} ${-20-k*30}" stroke="${C.GRN}" stroke-width="5" fill="none" opacity="0.8"/>`;
 sv('cls_necro',s);}
// Друид
{let s=sky()+tree(150,720,1.2)+tree(1150,720,1.25);for(let k=0;k<22;k++)s+=leaf(100+(k*151)%1100,120+(k*89)%300,(k*47)%360,1,k%3?C.GRN:C.OCH);
 s+=ground();
 s+=person(X,FY,S,{robe:true,col:'#6b7d4a',col2:C.OCH,hat:'bald',beard:'long',hair:'#9a8a6a',pose:'hold'});
 const hy=FY-190*S;s+=line([[X-14,hy+6],[X-50,hy-60],[X-80,hy-70]],BROWN,8,0.4)+line([[X-40,hy-40],[X-70,hy-90]],BROWN,6,0.4)+line([[X+14,hy+6],[X+50,hy-60],[X+80,hy-70]],BROWN,8,0.4)+line([[X+40,hy-40],[X+70,hy-90]],BROWN,6,0.4)+`<path d="M${X-22} ${hy+18} Q${X} ${hy-4} ${X+22} ${hy+18}" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/>`;
 const [rx,ry]=hp(X,FY,S,'hold',1);s+=line([[rx+30,FY],[rx+40,FY-560]],BROWN,12,1)+leaf(rx+40,FY-560,-30,1.4)+leaf(rx+40,FY-560,30,1.4)+leaf(rx+36,FY-520,90,1.1,C.OCH);
 s+=`<g transform="translate(320 740)"><path d="M-60 0 Q-70 -60 -20 -70 Q20 -100 50 -60 L70 -70 L66 -40 Q60 0 -60 0Z" fill="#9a7a5a" stroke="${C.INK}" stroke-width="3"/>`+poly([[40,-66],[48,-96],[60,-64]],'#9a7a5a',C.INK,2.6)+circ(50,-50,3,C.INK,C.INK,1)+'</g>';
 sv('cls_druid',s);}
// Берсерк
{let s=sky('#eef0ee')+`<path d="M62 560 L260 300 L400 460 L560 260 L760 520 L920 330 L1238 600 L1238 740 L62 740Z" fill="#cfd4d6" stroke="${C.INK}" stroke-width="3"/>`+`<path d="M200 380 L260 300 L320 370 L290 360 L260 390Z M500 330 L560 260 L620 340 L590 330 L560 360Z M860 400 L920 330 L980 410 L950 400 L920 420Z" fill="#fbf7ec" stroke="${C.INK}" stroke-width="2"/>`;
 for(let k=0;k<40;k++)s+=circ(80+(k*197)%1140,80+(k*131)%600,2+(k%2),'#fbf7ec',C.INK,0.6);
 s+=ground(740,'#9aa3a6');
 s+=person(X,FY,S,{col:'#a8714a',col2:C.RED,hat:'fur',hatCol:'#7a5a3a',beard:'long',hair:C.RED,pose:'up',w:1.3,belt:DARK,pants:'#5a4634',mustache:true});
 s+=`<path d="M${X-34*S} ${FY-150*S} Q${X} ${FY-110*S} ${X+34*S} ${FY-150*S} L${X+30*S} ${FY-128*S} Q${X} ${FY-96*S} ${X-30*S} ${FY-128*S}Z" fill="#c9b28a" stroke="${C.INK}" stroke-width="3"/>`;
 const [lx,ly]=hp(X,FY,S,'up',0),[rx,ry]=hp(X,FY,S,'up',1);s+=axe(rx,ry+40,-80)+axe(lx,ly,-150);
 sv('cls_berserk',s);}
console.log('ok');
