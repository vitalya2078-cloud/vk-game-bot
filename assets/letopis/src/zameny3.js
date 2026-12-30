// Замены картинок мировых боссов (assets/media/wb_*.jpg, 650×400).
const fs=require('fs'),path=require('path');
const L=require('./lib.js');const {C,line,poly,circ,hatch,page,render,j}=L;
const {person,SKIN,BROWN,DARK,STEEL}=require('./figures.js');
const OUT=(process.argv[2]||path.join(__dirname,'..','build'))+'/zameny/';fs.mkdirSync(OUT,{recursive:true});
const W=1300,H=800,ICE='#cfe0e3',SNOW='#fbf7ec',NIGHT='#2f3a4a';
const sv=(name,body)=>{const s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H,20)+body+'</svg>';fs.writeFileSync(OUT+name+'.svg',s);render(s,OUT+name+'.png',650);};
const sky=(c)=>`<rect x="62" y="62" width="1176" height="676" fill="${c}"/>`;
const band=(p,c,w)=>`<path d="${L.wob(p,1)}" stroke="${C.INK}" stroke-width="${w+8}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${L.wob(p,1)}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const scales=(pts,w,n=24)=>{let s='';for(let k=1;k<n;k++){const t=k/n,i=Math.floor(t*(pts.length-1)),f=t*(pts.length-1)-i;const [x1,y1]=pts[i],[x2,y2]=pts[i+1];const x=x1+(x2-x1)*f,y=y1+(y2-y1)*f;s+=`<path d="M${x-w*0.2} ${y-4} Q${x} ${y-w*0.32} ${x+w*0.2} ${y-4}" stroke="${C.INK}" stroke-width="2.4" fill="none"/>`;}return s;};
const house=(x,y,s=1,c='#e6d7b6')=>`<g transform="translate(${x} ${y}) scale(${s})">`+poly([[-30,0],[30,0],[30,-44],[-30,-44]],c,C.INK,2.6)+poly([[-38,-44],[38,-44],[0,-80]],C.RED,C.INK,2.6)+poly([[-8,0],[8,0],[8,-20],[-8,-20]],DARK,C.INK,1.6)+'</g>';
const stars=(n,col=SNOW,ymax=420)=>{let s='';for(let k=0;k<n;k++)s+=circ(80+(k*197)%1140,80+(k*131)%ymax,2+(k%3),col,col,0.5);return s;};

// Каменный Колосс
{let s=sky('#f3ead2')+`<path d="M62 600 Q300 520 650 560 Q1000 520 1238 600 L1238 738 L62 738Z" fill="#d9cba8" stroke="${C.INK}" stroke-width="3"/>`;
 const blk=(pts,c='#a89c86')=>poly(pts,c,C.INK,4)+hatch(Math.min(...pts.map(p=>p[0]))+6,Math.min(...pts.map(p=>p[1]))+6,30,30,C.INK,9).replace(/<path/g,'<path opacity="0.25"');
 s+=blk([[520,600],[600,600],[610,700],[500,700]])+blk([[700,600],[780,600],[800,700],[690,700]]);
 s+=blk([[470,330],[830,330],[850,610],[450,610]],'#9a8e78')+blk([[560,170],[700,150],[780,200],[770,330],[530,330],[520,230]],'#b0a48c');
 s+=blk([[330,330],[470,340],[460,440],[340,560],[280,520],[360,430]])+blk([[830,340],[970,330],[1040,430],[1000,470],[930,420],[850,450]]);
 s+=blk([[250,520],[340,560],[310,640],[220,610]],'#8a7e68')+blk([[1000,470],[1080,430],[1110,520],[1040,540]],'#8a7e68');
 s+=circ(600,250,18,C.OCH,C.INK,3)+circ(700,250,18,C.OCH,C.INK,3)+line([[590,300],[710,300]],C.INK,6,2);
 for(let k=0;k<12;k++)s+=line([[480+k*30,350+((k*37)%200)],[500+k*30,370+((k*53)%200)]],C.INK,2.6,2);
 s+=[[600,165],[640,152],[690,150],[730,175],[470,340],[520,335],[800,340],[880,345]].map(([x,y],i)=>`<path d="M${x-20} ${y+6} q20 -24 40 0" fill="${C.GRN}" stroke="${C.INK}" stroke-width="2"/>`).join('')+line([[620,200],[640,240],[630,280]],C.INK,3,1)+line([[740,380],[700,450],[720,520]],C.INK,3,1)+house(170,700,1.2)+house(260,710,1)+house(1080,700,1.2)+house(1170,712,0.9);
 s+=line([[880,700],[960,640],[1000,700]],C.INK,3,2)+line([[420,705],[380,650],[340,700]],C.INK,3,2);
 sv('wb_colossus',s);}
// Королева Роя
{let s=sky('#efe2bd')+`<path d="M62 600 Q260 540 480 590 Q760 520 1000 590 Q1140 560 1238 590 L1238 738 L62 738Z" fill="#e2c98e" stroke="${C.INK}" stroke-width="3"/>`;
 for(let k=0;k<70;k++){const x=80+(k*173)%1140,y=80+(k*97)%330;s+=`<g transform="translate(${x} ${y}) rotate(${(k*37)%360})"><ellipse cx="0" cy="0" rx="7" ry="4" fill="${C.INK}"/><ellipse cx="-2" cy="-6" rx="6" ry="3" fill="${SNOW}" stroke="${C.INK}" stroke-width="1"/></g>`;}
 const seg=[[380,600],[480,580],[580,570],[680,575],[780,590]];seg.forEach(([x,y],i)=>s+=`<ellipse cx="${x}" cy="${y}" rx="${70-i*4}" ry="${50-i*3}" fill="#8a5a3a" stroke="${C.INK}" stroke-width="4"/>`+line([[x-30,y-20],[x+30,y-20]],C.OCH,4,0.6));
 for(let i=0;i<4;i++){const x=420+i*110;s+=line([[x,620],[x-30,690],[x-50,720]],C.INK,8,0.6)+line([[x+20,620],[x+50,690],[x+70,720]],C.INK,8,0.6);}
 const tail=[[800,590],[900,520],[940,420],[900,320],[820,270]];s+=band(tail,'#8a5a3a',46)+scales(tail,46,12)+poly([[820,270],[780,230],[800,290]],C.RED,C.INK,3)+poly([[820,270],[770,250],[790,236]],C.RED,C.INK,3);
 s+=`<ellipse cx="300" cy="560" rx="80" ry="60" fill="#8a5a3a" stroke="${C.INK}" stroke-width="4"/>`+poly([[256,520],[270,460],[290,515]],C.OCH,C.INK,3)+poly([[300,505],[318,440],[332,512]],C.OCH,C.INK,3)+poly([[338,515],[360,465],[364,526]],C.OCH,C.INK,3)+circ(270,555,10,C.RED,C.INK,2)+circ(300,548,10,C.RED,C.INK,2)+circ(330,556,10,C.RED,C.INK,2);
 s+=band([[260,600],[180,560],[140,480]],'#8a5a3a',26)+`<path d="M140 480 L90 420 L130 440 L120 400 L170 470Z" fill="#8a5a3a" stroke="${C.INK}" stroke-width="3"/>`;
 s+=band([[350,610],[300,680],[220,690]],'#8a5a3a',24)+`<path d="M220 690 L160 650 L190 700 L150 720 L230 710Z" fill="#8a5a3a" stroke="${C.INK}" stroke-width="3"/>`;
 sv('wb_hive',s);}
// Морозный Змей
{let s=sky('#eef3f2')+`<path d="M62 520 Q300 460 650 500 Q1000 450 1238 520 L1238 738 L62 738Z" fill="${ICE}" stroke="${C.INK}" stroke-width="3"/>`;
 for(let k=0;k<10;k++)s+=line([[90+k*120,560+(k%3)*40],[160+k*120,580+(k%3)*40]],'#8fb3bb',3,1)+line([[100+k*120,600+(k%2)*50],[150+k*120,640+(k%2)*50]],C.INK,1.6,2);
 const b=[[150,700],[280,620],[420,660],[540,560],[440,420],[560,320],[760,300],[900,380],[1020,320]];s+=band(b,C.GRN,72)+scales(b,72,40);
 s+=`<path d="${L.wob(b.map(([x,y])=>[x,y+26]),0.8)}" stroke="${SNOW}" stroke-width="8" fill="none"/>`;
 s+=`<g transform="translate(1030 300)"><path d="M-50 30 Q-70 -40 0 -64 Q80 -70 130 -20 Q140 16 100 30 L50 36 Q0 56 -50 30Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="4"/>`+[0,1,2,3,4].map(k=>poly([[-30+k*22,-56],[-22+k*22,-110-k*6],[-10+k*22,-58]],ICE,C.INK,2.6)).join('')+circ(54,-24,13,SNOW,C.INK,3)+circ(57,-24,5,'#4b7fa0',C.INK,1)+line([[70,28],[130,22]],C.INK,3)+`<path d="M130 6 q40 0 60 -14 M130 10 q40 6 62 2" stroke="${ICE}" stroke-width="6" fill="none"/>`+'</g>';
 for(let k=0;k<30;k++)s+=circ(80+(k*197)%1140,80+(k*131)%300,3,SNOW,C.INK,0.8);
 sv('wb_frost',s);}
// Пожиратель Луны
{let s=sky(NIGHT)+stars(70);
 s+=`<path d="M780 250 A130 130 0 1 1 780 251Z" fill="#f3ead2" stroke="${C.INK}" stroke-width="4"/>`+circ(860,230,20,'#e0d4b2',C.INK,2)+circ(900,320,14,'#e0d4b2',C.INK,2)+`<path d="M700 240 L760 300 L700 330 L770 360 L690 390" fill="${NIGHT}" stroke="${NIGHT}" stroke-width="40"/>`;
 s+=`<path d="M200 738 L240 520 L180 460 L280 400 L300 300 L380 360 L460 280 L520 360 L600 300 L640 400 L700 380 L660 470 L720 560 L680 738Z" fill="#1d1a22" stroke="${C.INK}" stroke-width="4"/>`;
 for(let k=0;k<10;k++)s+=line([[260+k*40,700-k*20],[300+k*40,520-((k*37)%120)]],'#5a5068',2.4,1);
 s+=`<path d="M560 300 Q660 260 720 330 L690 360 L700 380 L640 400 Q600 360 560 380Z" fill="#1d1a22" stroke="${C.INK}" stroke-width="4"/>`+[0,1,2,3,4].map(k=>poly([[600+k*20,330+k*8],[610+k*20,356+k*6],[620+k*20,332+k*8]],SNOW,C.INK,1.6)).join('');
 s+=circ(470,420,22,C.RED,C.INK,3)+circ(540,410,16,C.RED,C.INK,3)+circ(472,420,8,'#f3ead2',C.INK,1)+circ(541,410,6,'#f3ead2',C.INK,1);
 for(let k=0;k<6;k++)s+=poly([[300+k*60,300-((k*29)%60)],[316+k*60,250-((k*41)%60)],[330+k*60,300-((k*29)%60)]],'#5a5068',C.INK,2.6);
 sv('wb_moon',s);}
// Королева-Лич
{let s=sky('#d9d4c4')+`<path d="M62 560 L62 140 L200 140 L200 100 L260 100 L260 140 L1040 140 L1040 100 L1100 100 L1100 140 L1238 140 L1238 560Z" fill="#b8b09c" stroke="${C.INK}" stroke-width="3"/>`;
 for(let k=0;k<4;k++)s+=`<path d="M${180+k*300} 560 L${180+k*300} 300 Q${240+k*300} 220 ${300+k*300} 300 L${300+k*300} 560Z" fill="#6b6455" stroke="${C.INK}" stroke-width="3"/>`;
 s+=line([[62,560],[1238,560]],C.INK,3)+hatch(62,564,1176,174,C.INK,22).replace(/<path/g,'<path opacity="0.2"');
 for(let k=0;k<14;k++){const x=120+k*82;s+=circ(x,690,18,'#e8e2d2',C.INK,2.4)+circ(x-6,688,3,C.INK,C.INK,1)+circ(x+6,688,3,C.INK,C.INK,1)+line([[x-14,714],[x+14,714]],C.INK,10);}
 s+=person(650,640,2.2,{robe:true,col:'#2f2b33',col2:C.GRN,hat:'crown',hair:'#e8e2d2',pose:'up',cloak:'#1f1c22'});
 s+=`<g transform="translate(650 ${640-170*2.2}) scale(2.2)">`+circ(0,0,21,'#e8e2d2',C.INK,3)+circ(-8,-2,6,C.INK,C.INK,1)+circ(8,-2,6,C.INK,C.INK,1)+circ(-8,-2,2,C.GRN,C.GRN,1)+circ(8,-2,2,C.GRN,C.GRN,1)+poly([[-2,6],[2,6],[0,10]],C.INK,C.INK,1)+[-8,-3,2,7].map(x=>line([[x,14],[x,20]],C.INK,1.6,0.1)).join('')+`<path d="M-24 -6 Q-30 40 -20 80 M24 -6 Q30 40 20 80" stroke="#e8e2d2" stroke-width="5" fill="none"/>`+'</g>';
 s+=`<path d="M${650+38*2.2} ${640-176*2.2} q20 -60 -10 -110 q40 30 30 70 q30 -40 10 -90 q50 50 10 130Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3" opacity="0.9"/>`;
 sv('wb_lich',s);}
// Стужень, Владыка Метели
{let s=sky('#e8eef0');for(let k=0;k<5;k++)s+=`<path d="M${80+k*40} ${120+k*110} q200 -60 420 0 q80 30 160 -10" stroke="#9fb6bc" stroke-width="5" fill="none"/>`;
 s+=`<path d="M62 620 Q400 560 800 610 Q1050 580 1238 620 L1238 738 L62 738Z" fill="${SNOW}" stroke="${C.INK}" stroke-width="3"/>`;
 s+=`<g transform="translate(420 380)"><path d="M-170 -60 Q-160 -220 0 -230 Q160 -220 170 -60 Q160 60 0 70 Q-160 60 -170 -60Z" fill="${ICE}" stroke="${C.INK}" stroke-width="5"/>`+poly([[-150,-170],[-120,-300],[-70,-210],[-30,-320],[10,-220],[60,-310],[90,-200],[140,-280],[150,-160]],ICE,C.INK,4)+`<path d="M-90 -90 Q-60 -110 -30 -90 M30 -90 Q60 -110 90 -90" stroke="${C.INK}" stroke-width="6" fill="none"/>`+circ(-60,-60,12,'#4b7fa0',C.INK,2)+circ(60,-60,12,'#4b7fa0',C.INK,2)+`<path d="M-120 0 Q-80 50 0 40 Q80 50 120 0 Q140 120 60 200 Q20 150 0 230 Q-20 150 -60 200 Q-140 120 -120 0Z" fill="${SNOW}" stroke="${C.INK}" stroke-width="4"/>`+`<ellipse cx="40" cy="10" rx="18" ry="14" fill="#2f3a4a" stroke="${C.INK}" stroke-width="3"/><path d="M-110 -120 Q-60 -150 -20 -118 M20 -118 Q60 -150 110 -120" stroke="${SNOW}" stroke-width="14" fill="none" stroke-linecap="round"/>`+'</g>';
 for(let k=0;k<5;k++)s+=`<path d="M${460+k*12} ${400+k*10} q${120+k*30} -40 ${260+k*40} ${-10+k*20}" stroke="#9fb6bc" stroke-width="${8-k}" fill="none" stroke-linecap="round"/>`;
 s+=`<g transform="translate(1020 640)">`+line([[0,0],[0,-40]],BROWN,10)+[0,1,2,3].map(k=>poly([[-80+k*16,-30-k*60],[80-k*16,-30-k*60],[0,-120-k*60]],C.GRN,C.INK,3)+line([[-60+k*14,-34-k*60],[60-k*14,-34-k*60]],SNOW,6,0.6)).join('')+poly([[0,-310],[10,-286],[34,-286],[14,-270],[22,-246],[0,-262],[-22,-246],[-14,-270],[-34,-286],[-10,-286]],C.OCH,C.INK,2.6)+[[-40,-100],[30,-160],[-20,-210],[44,-60],[-56,-50]].map(([x,y],i)=>circ(x,y,8,i%2?C.RED:C.OCH,C.INK,2)).join('')+'</g>';
 for(let k=0;k<50;k++)s+=circ(80+(k*197)%1140,80+(k*131)%560,2+(k%3),SNOW,C.INK,0.7);
 sv('wb_blizzard',s);}
// Часохват
{let s=sky(NIGHT)+stars(40);
 s+=poly([[820,738],[1120,738],[1120,240],[820,240]],'#6b6455',C.INK,4)+poly([[800,240],[1140,240],[970,90]],C.RED,C.INK,4)+circ(970,380,100,'#f3ead2',C.INK,5);
 for(let k=0;k<12;k++){const a=k*Math.PI/6;s+=line([[970+Math.cos(a)*80,380+Math.sin(a)*80],[970+Math.cos(a)*92,380+Math.sin(a)*92]],C.INK,4);}
 s+=line([[970,380],[970,300]],C.INK,7)+line([[970,380],[978,312]],C.INK,4)+circ(970,380,8,C.INK);
 s+=hatch(824,500,292,234,C.INK,18).replace(/<path/g,'<path opacity="0.3"');
 s+=`<g transform="translate(470 470)"><path d="M-150 260 Q-190 40 -110 -80 Q0 -180 110 -80 Q190 40 150 260Z" fill="#3a2f26" stroke="${C.INK}" stroke-width="5"/>`+circ(0,40,90,C.OCH,C.INK,5)+[0,1,2,3,4,5,6,7,8,9,10,11].map(k=>{const a=k*Math.PI/6;return line([[Math.cos(a)*70,40+Math.sin(a)*70],[Math.cos(a)*82,40+Math.sin(a)*82]],C.INK,4);}).join('')+line([[0,40],[-40,-10]],C.INK,6)+line([[0,40],[50,60]],C.INK,4)+circ(-50,-110,16,C.RED,C.INK,3)+circ(50,-110,16,C.RED,C.INK,3)+`<path d="M-60 -60 Q0 -30 60 -60" stroke="${C.P}" stroke-width="5" fill="none"/>`+'</g>';
 s+=band([[580,450],[700,400],[820,380],[900,350]],'#3a2f26',30)+[0,1,2].map(k=>line([[900,350],[930+k*14,320-k*12]],C.INK,6)).join('');
 s+=band([[360,450],[240,380],[180,300]],'#3a2f26',30)+line([[180,300],[200,180]],C.INK,10)+poly([[190,180],[210,180],[200,140]],C.INK,C.INK,2);
 sv('wb_midnight',s);}
console.log('ok');
