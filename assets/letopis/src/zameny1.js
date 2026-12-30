// Замены картинок мест (assets/media, 650×400): лавка, кузница, алхимия, рынок, клад, сбор, сокровища, задания, ярмарка, таверна.
const fs=require('fs'),path=require('path');
const L=require('./lib.js');const {C,line,poly,circ,hatch,page,render,j}=L;
const {person,item,SKIN,BROWN,DARK,STEEL}=require('./figures.js');
const OUT=(process.argv[2]||path.join(__dirname,'..','build'))+'/zameny/';fs.mkdirSync(OUT,{recursive:true});
const W=1300,H=800;
const sv=(name,body)=>{const s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H,20)+body+'</svg>';fs.writeFileSync(OUT+name+'.svg',s);render(s,OUT+name+'.png',650);};
const wall=(y2=600)=>`<rect x="62" y="62" width="1176" height="${y2-62}" fill="#e6d7b6"/>`+hatch(62,62,1176,y2-62,C.INK,22).replace(/<path/g,'<path opacity="0.18"');
const floor=(y=600)=>line([[62,y],[1238,y]],C.INK,3.5,1)+[1,2,3,4,5,6,7].map(k=>{const x=62+k*147;return line([[x,y],[Math.min(1230,Math.max(70,x+(k-4)*40)),738]],C.INK,1.6,1);}).join('');
const flask=(x,y,c,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[-6,-44],[6,-44],[6,-28],[20,-8],[16,10],[-16,10],[-20,-8],[-6,-28],[-6,-44]],C.INK,3,0.4,'#f6efdc')+poly([[-18,-6],[18,-6],[15,8],[-15,8]],c,C.INK,1.6)+line([[-8,-48],[8,-48]],BROWN,6,0.2)+'</g>';
const jar=(x,y,c)=>poly([[x-16,y-34],[x+16,y-34],[x+20,y],[x-20,y]],c,C.INK,2.6)+line([[x-18,y-36],[x+18,y-36]],C.INK,4,0.3);
const shelf=(x,y,w)=>poly([[x,y],[x+w,y],[x+w,y+12],[x,y+12]],BROWN,C.INK,2.6)+line([[x+12,y+12],[x+20,y+40]],C.INK,2.4,0.3)+line([[x+w-12,y+12],[x+w-20,y+40]],C.INK,2.4,0.3);
const barrel=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-36 0 Q-46 -50 -36 -100 L36 -100 Q46 -50 36 0Z" fill="${BROWN}" stroke="${C.INK}" stroke-width="3"/>`+line([[-42,-24],[42,-24]],C.INK,4,0.4)+line([[-42,-76],[42,-76]],C.INK,4,0.4)+line([[-14,-100],[-16,0]],C.INK,1.4,0.6)+line([[14,-100],[16,0]],C.INK,1.4,0.6)+'</g>';
const candle=(x,y)=>poly([[x-8,y],[x+8,y],[x+8,y-40],[x-8,y-40]],C.P,C.INK,2.4)+`<path d="M${x} ${y-42} Q${x-8} ${y-56} ${x} ${y-70} Q${x+8} ${y-56} ${x} ${y-42}Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2"/>`;
const coin=(x,y,r=12)=>circ(x,y,r,C.OCH,C.INK,2)+circ(x,y,r*0.5,'none',C.INK,1);
const coins=(cx,cy,n,spread=90)=>{let s='';for(let i=0;i<n;i++){const a=i*2.4,r=Math.sqrt(i/n)*spread;s+=coin(cx+Math.cos(a)*r,cy-Math.abs(Math.sin(a)*r)*0.6+i*0.2,11+(i%3));}return s;};
const crystal=(x,y,s=1,c=C.GRN)=>`<g transform="translate(${x} ${y}) scale(${s})">`+poly([[-14,0],[-18,-40],[0,-70],[16,-42],[12,0]],c,C.INK,2.6)+line([[0,-70],[-2,0]],C.INK,1.4,0.2)+poly([[10,0],[22,-30],[34,-24],[30,0]],c,C.INK,2.2)+'</g>';
const tree=(x,y,s=1,snow=false)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,0],[0,-40]],BROWN,10)+[0,1,2,3].map(k=>poly([[-80+k*16,-30-k*60],[80-k*16,-30-k*60],[0,-120-k*60]],C.GRN,C.INK,3)+(snow?line([[-60+k*14,-34-k*60],[60-k*14,-34-k*60]],'#fbf7ec',6,0.6):'')).join('')+'</g>';
const awning=(x,y,w,c)=>{let s='';const n=6;for(let i=0;i<n;i++){const xx=x+i*w/n;s+=`<path d="M${xx} ${y} L${xx+w/n} ${y} L${xx+w/n} ${y+40} Q${xx+w/2/n} ${y+58} ${xx} ${y+40}Z" fill="${i%2?C.P:c}" stroke="${C.INK}" stroke-width="2.6"/>`;}return s;};

// Лавка
{let s=wall(560)+floor(560);
 s+=shelf(110,200,420)+shelf(110,330,420)+shelf(770,200,420);
 [[C.RED],[C.GRN],[C.OCH],[C.RED],[C.GRN]].forEach(([c],i)=>{s+=flask(150+i*80,196,c);s+=jar(150+i*80,326,[C.OCH,C.P,C.GRN,C.RED,C.P][i]);});
 for(let i=0;i<4;i++)s+=poly([[800+i*100,196],[870+i*100,196],[870+i*100,150],[800+i*100,150]],i%2?C.P:'#d9c7a0',C.INK,2.4)+line([[810+i*100,170],[860+i*100,170]],C.INK,1.6);
 s+=person(650,520,1.45,{col:C.GRN,col2:C.OCH,apron:'#e6d7b6',beard:'long',hair:'#7a6a5a',hat:'cap',hatCol:C.RED,pose:'hold'});
 s+=poly([[200,470],[1100,470],[1100,640],[200,640]],BROWN,C.INK,4)+line([[200,500],[1100,500]],C.INK,3)+hatch(204,504,892,132,C.INK,16).replace(/<path/g,'<path opacity="0.3"');
 s+=line([[560,460],[560,380]],C.INK,4)+line([[500,390],[620,390]],C.INK,3)+line([[500,390],[490,440],[510,440],[500,390]],C.INK,2,0.3,C.OCH)+line([[620,390],[610,430],[630,430],[620,390]],C.INK,2,0.3,C.OCH)+poly([[540,470],[580,470],[570,456],[550,456]],BROWN,C.INK,2);
 s+=coins(820,462,7,40)+poly([[300,470],[400,462],[404,430],[304,438]],C.P,C.INK,2.6)+line([[312,448],[392,442]],C.RED,2);
 sv('shop',s);}
// Кузница
{let s=wall(580)+floor(580);
 s+=`<path d="M100 580 L100 260 Q240 120 380 260 L380 580Z" fill="#b7a687" stroke="${C.INK}" stroke-width="4"/>`+`<path d="M150 580 L150 330 Q240 230 330 330 L330 580Z" fill="#3a2f26" stroke="${C.INK}" stroke-width="3"/>`;
 s+=`<path d="M170 580 Q180 470 220 430 Q230 480 250 450 Q280 400 270 360 Q320 440 310 580Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/><path d="M200 580 Q210 520 240 490 Q260 530 280 580Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2.4"/>`;
 for(let k=0;k<8;k++)s+=circ(420+k*40+j(20),330+((k*53)%120),4,C.RED,C.INK,1);
 s+=poly([[480,560],[700,560],[680,600],[500,600]],DARK,C.INK,3)+poly([[440,470],[760,470],[720,510],[480,520],[440,500]],'#6f6458',C.INK,4)+poly([[560,520],[640,520],[630,560],[570,560]],DARK,C.INK,3);
 s+=line([[540,462],[700,450]],C.RED,9,0.6)+line([[700,450],[730,446]],C.INK,4);
 s+=person(820,580,1.6,{col:'#7a6a5a',col2:C.RED,apron:DARK,beard:'short',hat:'bald',hair:'#3a2f26',pose:'up',item:'hammer',w:1.25,mustache:true,flip:true});
 for(let i=0;i<5;i++){const x=990+i*42;s+=line([[x,520],[x,250+i*8]],STEEL,7,0.3)+line([[x,520],[x,250+i*8]],C.INK,1.6,0.3)+line([[x-14,470],[x+14,470]],C.INK,4)+line([[x,470],[x,520]],BROWN,6);}
 s+=line([[960,520],[1220,520]],BROWN,10)+barrel(1060,640,0.9);
 sv('forge',s);}
// Алхимия
{let s=wall(580)+floor(580);
 for(let k=0;k<6;k++)s+=line([[160+k*70,62],[160+k*70,120+(k%3)*20]],C.INK,2)+[0,1,2].map(m=>`<path d="M${160+k*70} ${110+(k%3)*20+m*14} q-14 10 -6 22 q10 -6 6 -22" fill="${k%2?C.GRN:C.OCH}" stroke="${C.INK}" stroke-width="1.6"/>`).join('');
 s+=shelf(800,180,380)+[C.GRN,C.RED,C.OCH,C.GRN].map((c,i)=>flask(840+i*90,176,c,1.1)).join('');
 s+=`<path d="M380 560 Q370 420 560 420 Q750 420 740 560Z" fill="${DARK}" stroke="${C.INK}" stroke-width="4"/>`+line([[370,430],[750,430]],C.INK,10)+`<path d="M400 430 Q560 400 720 430" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/>`;
 for(let k=0;k<6;k++)s+=circ(440+k*50,400-((k*37)%60),9+(k%3)*4,'#9fd0c3',C.INK,2);
 s+=`<path d="M470 380 Q440 300 500 250 Q520 200 480 150" stroke="${C.GRN}" stroke-width="5" fill="none" opacity="0.7"/><path d="M640 380 Q680 300 620 240 Q600 190 650 150" stroke="${C.GRN}" stroke-width="5" fill="none" opacity="0.7"/>`;
 s+=line([[420,560],[400,620]],C.INK,6)+line([[700,560],[720,620]],C.INK,6)+`<path d="M470 620 Q500 580 560 600 Q620 580 650 620" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/>`;
 s+=person(900,600,1.5,{robe:true,col:C.GRN,col2:C.OCH,hat:'pointed',hatCol:C.RED,beard:'long',hair:'#d9cfc0',pose:'offer',item:'ladle',flip:true});
 s+=poly([[120,600],[300,600],[300,500],[120,500]],BROWN,C.INK,3)+`<path d="M160 500 Q170 440 210 450 Q236 420 260 450 Q280 470 270 500Z" fill="${C.INK}"/>`+poly([[200,452],[206,424],[220,446]],C.INK,C.INK,1)+poly([[236,446],[248,420],[256,446]],C.INK,C.INK,1)+circ(222,466,3,C.OCH,C.OCH,1)+circ(240,466,3,C.OCH,C.OCH,1)+line([[270,494],[310,470],[300,440]],C.INK,6,0.4);
 sv('alch',s);}
// Рынок
{let s=`<rect x="62" y="62" width="1176" height="400" fill="#f3ead2"/>`;
 [[200,300,90],[330,240,140],[480,280,100],[820,260,120],[980,230,150],[1120,290,90]].forEach(([x,y,h])=>{s+=poly([[x-40,y],[x+40,y],[x+40,462],[x-40,462]],'#e6d7b6',C.INK,3)+poly([[x-50,y],[x+50,y],[x,y-h*0.6]],C.GRN,C.INK,3);});
 s+=line([[62,462],[1238,462]],C.INK,3)+hatch(62,466,1176,272,C.INK,30).replace(/<path/g,'<path opacity="0.15"');
 [[110,C.RED],[520,C.GRN],[900,C.RED]].forEach(([x,c],i)=>{s+=line([[x,700],[x,420]],BROWN,8)+line([[x+300,700],[x+300,420]],BROWN,8)+awning(x-10,400,320,c)+poly([[x,600],[x+300,600],[x+300,640],[x],640].map?[[x,600],[x+300,600],[x+300,640],[x,640]]:[],BROWN,C.INK,3);
  if(i===0)s+=[0,1,2,3,4].map(k=>line([[x+30+k*55,590],[x+60+k*55,480]],STEEL,7,0.3)+line([[x+30+k*55,590],[x+60+k*55,480]],C.INK,1.4,0.3)).join('');
  if(i===1)s+=[0,1,2,3].map(k=>circ(x+50+k*65,570,24,[C.RED,C.OCH,C.GRN,C.RED][k],C.INK,2.6)).join('')+[0,1,2].map(k=>circ(x+82+k*65,536,22,[C.OCH,C.RED,C.OCH][k],C.INK,2.6)).join('');
  if(i===2)s+=[0,1,2,3].map(k=>crystal(x+50+k*65,596,0.8,[C.GRN,'#9fd0c3',C.GRN,'#9fd0c3'][k])).join('');});
 s+=person(470,740,1.25,{col:C.OCH,col2:C.RED,hat:'fur',hatCol:BROWN,beard:'short',hair:'#5a4634',pose:'offer',item:'basket'});
 s+=person(820,740,1.2,{robe:true,col:C.RED,col2:C.GRN,hat:'kerchief',hatCol:C.GRN,hair:'#7a5a3a',flip:true,pose:'hold'});
 sv('market',s);}
// Страж клада (дракон на золоте)
{let s=`<rect x="62" y="62" width="1176" height="676" fill="#e6d7b6"/>`+hatch(62,62,1176,676,C.INK,24).replace(/<path/g,'<path opacity="0.15"');
 s+=`<path d="M120 738 Q300 520 650 540 Q1000 520 1180 738Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="4"/>`+coins(650,700,60,420);
 const band=(p,c,w)=>`<path d="${L.wob(p,1)}" stroke="${C.INK}" stroke-width="${w+8}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${L.wob(p,1)}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
 s+=`<path d="M560 420 Q420 200 260 160 Q340 260 300 300 Q380 300 400 380 Q470 340 520 440Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="4"/>`+line([[560,420],[260,160]],C.INK,3,1)+line([[540,430],[300,300]],C.INK,2,1)+line([[530,440],[400,380]],C.INK,2,1);
 s+=`<path d="M740 420 Q880 200 1040 160 Q960 260 1000 300 Q920 300 900 380 Q830 340 780 440Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="4"/>`+line([[740,420],[1040,160]],C.INK,3,1)+line([[760,430],[1000,300]],C.INK,2,1);
 const body=L.wob?[[300,640],[420,560],[560,560],[650,480],[740,560],[880,600],[1000,560],[1080,600]]:[];
 s+=band(body,C.GRN,70);for(let k=0;k<20;k++){const t=k/20,i=Math.floor(t*(body.length-1)),f=t*(body.length-1)-i;const [x1,y1]=body[i],[x2,y2]=body[i+1];const x=x1+(x2-x1)*f,y=y1+(y2-y1)*f;s+=`<path d="M${x-10} ${y-6} Q${x} ${y-18} ${x+10} ${y-6}" stroke="${C.INK}" stroke-width="2.4" fill="none"/>`;}
 s+=band([[650,480],[640,380],[660,300]],C.GRN,60);
 s+=`<g transform="translate(660 280)"><path d="M-46 20 Q-60 -40 0 -60 Q70 -60 110 -20 Q120 10 90 24 L40 30 Q0 50 -46 20Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="4"/>`+poly([[-20,-56],[-40,-110],[0,-62]],C.OCH,C.INK,3)+poly([[20,-60],[30,-116],[46,-58]],C.OCH,C.INK,3)+circ(48,-24,12,C.P,C.INK,3)+circ(50,-24,5,C.RED,C.INK,1)+line([[60,18],[110,14]],C.INK,3)+[0,1,2,3].map(k=>poly([[62+k*12,16],[68+k*12,4],[72+k*12,16]],C.P,C.INK,1.4)).join('')+'</g>';
 s+=crystal(220,700,1,'#9fd0c3')+crystal(1100,700,0.9,C.GRN)+L.circ(1000,690,20,C.RED,C.INK,2.6);
 sv('guard',s);}
// Сбор
{let s=`<rect x="62" y="62" width="1176" height="676" fill="#f3ead2"/>`;
 s+=`<path d="M62 520 Q200 200 420 160 Q560 140 640 300 L640 738 L62 738Z" fill="#b7a687" stroke="${C.INK}" stroke-width="4"/>`+hatch(70,300,560,430,C.INK,16).replace(/<path/g,'<path opacity="0.3"');
 s+=`<path d="M250 738 L250 440 L470 440 L470 738Z" fill="#3a2f26" stroke="${C.INK}" stroke-width="3"/>`+poly([[230,420],[490,420],[490,450],[230,450]],BROWN,C.INK,3)+poly([[230,450],[262,450],[262,738],[230,738]],BROWN,C.INK,3)+poly([[458,450],[490,450],[490,738],[458,738]],BROWN,C.INK,3);
 s+=item('lantern',360,450)+line([[280,738],[440,600]],C.INK,3,1)+line([[330,738],[470,610]],C.INK,3,1);
 s+=crystal(150,640,1.3,'#9fd0c3')+crystal(560,560,1.1,C.GRN)+crystal(100,738,1)+item('pick',560,720);
 for(let k=0;k<9;k++){const x=720+k*55,y=700-(k%3)*20;s+=line([[x,y+30],[x,y-40]],C.GRN,4,0.4)+circ(x,y-46,10,[C.RED,C.OCH,'#8f7fbf'][k%3],C.INK,2);}
 s+=person(1060,700,1.3,{col:C.GRN,col2:C.OCH,hat:'kerchief',hatCol:C.RED,hair:'#7a5a3a',pose:'hold',item:'basket',flip:true});
 s+=tree(800,420,0.8)+tree(960,380,0.95)+line([[640,738],[1238,738]],C.INK,3);
 sv('gather',s);}
// Сокровища и дар
{let s=wall(560)+floor(560);
 s+=poly([[380,440],[820,440],[800,640],[400,640]],BROWN,C.INK,4)+line([[380,500],[820,500]],C.OCH,8)+line([[600,440],[600,640]],C.OCH,8)+circ(600,540,22,C.OCH,C.INK,3);
 s+=poly([[380,440],[820,440],[860,260],[420,260]],DARK,C.INK,4)+line([[420,260],[860,260]],C.OCH,8)+line([[640,260],[600,440]],C.OCH,6);
 s+=coins(600,436,40,200)+crystal(500,420,0.9,'#9fd0c3')+crystal(700,410,1,C.RED)+crystal(600,400,0.8,C.GRN);
 s+=`<path d="M880 600 Q960 570 1040 600 L1040 640 Q960 610 880 640Z" fill="${C.P}" stroke="${C.INK}" stroke-width="3"/><path d="M1040 600 Q1120 570 1200 600 L1200 640 Q1120 610 1040 640Z" fill="${C.P}" stroke="${C.INK}" stroke-width="3"/>`+line([[900,608],[1020,596]],C.INK,1.6)+line([[1060,596],[1180,606]],C.INK,1.6)+line([[1100,560],[1170,470]],C.P,4)+line([[1100,560],[1170,470]],C.INK,1.4);
 s+=candle(180,560)+candle(240,560)+coins(240,620,8,50)+item('scroll',120,600);
 sv('treasure',s);}
// Задания (доска объявлений)
{let s=`<rect x="62" y="62" width="1176" height="676" fill="#f3ead2"/>`+[[150,260,120],[300,220,160],[1000,240,140],[1140,280,110]].map(([x,y,h])=>poly([[x-50,y],[x+50,y],[x+50,620],[x-50,620]],'#e6d7b6',C.INK,3)+poly([[x-60,y],[x+60,y],[x,y-h*0.5]],C.RED,C.INK,3)).join('')+line([[62,620],[1238,620]],C.INK,3)+hatch(62,624,1176,114,C.INK,24).replace(/<path/g,'<path opacity="0.2"');
 s+=line([[420,700],[420,180]],BROWN,14)+line([[860,700],[860,180]],BROWN,14)+poly([[400,180],[880,180],[880,560],[400,560]],BROWN,C.INK,4)+poly([[380,150],[900,150],[880,190],[400,190]],DARK,C.INK,3);
 [[440,220,0],[580,210,1],[720,230,2],[460,390,1],[620,380,0],[740,400,2]].forEach(([x,y,k])=>{s+=poly([[x,y],[x+110,y+4],[x+106,y+140],[x-4,y+136]],C.P,C.INK,2.6)+circ(x+55,y+10,5,C.RED,C.INK,1.2);for(let m=0;m<4;m++)s+=line([[x+12,y+40+m*22],[x+90-m*8,y+42+m*22]],m===0&&k===1?C.RED:C.INK,2.2,0.6);});
 s+=line([[810,240],[860,330]],STEEL,8)+line([[810,240],[860,330]],C.INK,1.4)+line([[800,232],[826,218]],C.INK,4)+item('lantern',880,150);
 s+=person(1000,700,1.3,{col:C.GRN,col2:C.OCH,hat:'hood',hatCol:BROWN,cloak:BROWN,beard:'short',hair:'#3a2f26',pose:'hold',item:'staff',flip:true});
 sv('quests',s);}
// Ярмарка (зимняя)
{let s=`<rect x="62" y="62" width="1176" height="676" fill="#2f3a4a"/>`;
 for(let k=0;k<60;k++)s+=circ(80+(k*197)%1140,80+(k*131)%520,2.5+(k%3),'#fbf7ec','#fbf7ec',0.5);
 [[160,300],[300,260],[1000,250],[1140,300]].forEach(([x,y])=>s+=poly([[x-50,y],[x+50,y],[x+50,560],[x-50,560]],'#cfc4a8',C.INK,3)+poly([[x-60,y],[x+60,y],[x,y-90]],'#fbf7ec',C.INK,3)+poly([[x-14,y+60],[x+14,y+60],[x+14,y+100],[x-14,y+100]],C.OCH,C.INK,2));
 s+=`<path d="M62 560 Q650 520 1238 560 L1238 738 L62 738Z" fill="#fbf7ec" stroke="${C.INK}" stroke-width="3"/>`;
 s+=tree(650,600,1.35,true)+poly([[650,96],[662,128],[696,128],[668,148],[680,182],[650,162],[620,182],[632,148],[604,128],[638,128]],C.OCH,C.INK,3);
 for(let k=0;k<8;k++)s+=circ(560+(k*47)%190,480-(k*61)%300,9,[C.RED,C.OCH,'#fbf7ec'][k%3],C.INK,2);
 s+=item('gift',560,620)+item('gift',610,640)+item('gift',720,630)+item('gift',760,650);
 s+=line([[220,690],[220,560]],BROWN,8)+line([[440,690],[440,560]],BROWN,8)+awning(210,540,240,C.RED)+line([[860,690],[860,560]],BROWN,8)+line([[1080,690],[1080,560]],BROWN,8)+awning(850,540,240,C.GRN);
 s+=person(330,730,1.05,{col:C.RED,col2:'#fbf7ec',hat:'fur',hatCol:'#7a5a3a',beard:'long',hair:'#fbf7ec',pose:'offer',item:'gift'})+person(970,730,1.0,{robe:true,col:C.GRN,col2:'#fbf7ec',hat:'kerchief',hatCol:C.RED,hair:'#7a5a3a',flip:true,pose:'hold'});
 sv('fair',s);}
// Таверна
{let s=wall(560)+floor(560);
 s+=poly([[880,560],[1180,560],[1180,180],[880,180]],'#b7a687',C.INK,4)+poly([[930,560],[1130,560],[1130,380],[930,380]],'#3a2f26',C.INK,3)+`<path d="M960 560 Q980 470 1020 440 Q1030 490 1050 470 Q1080 430 1070 400 Q1110 470 1100 560Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/>`+poly([[870,180],[1190,180],[1190,150],[870,150]],BROWN,C.INK,3);
 s+=line([[620,62],[620,140]],C.INK,3)+`<path d="M520 160 Q620 130 720 160" stroke="${C.INK}" stroke-width="6" fill="none"/>`+candle(530,166)+candle(620,150)+candle(710,166);
 s+=poly([[160,140],[320,140],[320,300],[160,300]],C.GRN,C.INK,3)+circ(240,220,30,C.OCH,C.INK,2.6)+line([[160,300],[240,340],[320,300]],C.INK,3,0.5,C.GRN);
 s+=poly([[260,520],[860,520],[840,560],[280,560]],BROWN,C.INK,4)+line([[300,560],[320,700]],C.INK,10)+line([[820,560],[800,700]],C.INK,10);
 s+=item('mug',420,500)+item('mug',700,500)+circ(560,506,12,C.P,C.INK,2)+circ(590,510,12,C.P,C.INK,2)+circ(567,500,3,C.INK,C.INK,1)+circ(593,504,3,C.INK,C.INK,1);
 s+=person(230,700,1.35,{col:C.RED,col2:C.OCH,hat:'cap',hatCol:C.GRN,beard:'long',hair:'#c9b28a',pose:'offer',item:'mug'})+person(900,700,1.3,{col:C.OCH,col2:C.GRN,hat:'hood',hatCol:C.RED,beard:'short',mustache:true,hair:'#3a2f26',flip:true,pose:'hold'});
 s+=barrel(120,720,0.9)+barrel(1150,720,0.8);
 sv('tavern',s);}
console.log('ok');
