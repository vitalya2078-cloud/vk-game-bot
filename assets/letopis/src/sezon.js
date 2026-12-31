// Подложки сезонов, 1280×720: у каждого месяца своя сцена слева, справа пусто под текст бота (месяц, титул, места).
// Без слов и цифр. Победитель месяца в короне (hero crown). Запуск: node src/sezon.js → fon/sezon-01.png … sezon-12.png, fon/sezon.png
const L=require('./lib.js');const {C,line,poly,circ,hatch,page,hero,render,j}=L;
const {ground,tree,W,H}=require('./sheet.js');
const DIR=require('path').join(__dirname,'..','fon')+'/';require('fs').mkdirSync(DIR,{recursive:true});
const svg=(w,h,s)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${s}</svg>`;
const k=0.88,sx=60-130*k,sy=(H-620*k)/2-330*k+6;
const fon=(f,scene)=>render(svg(W,H,page(W,H,26)+`<g transform="translate(${sx} ${sy}) scale(${k})">${scene}</g>`+line([[790,90],[790,630]],C.INK,2,1.5)),DIR+f+'.png');
const PALE='#e6d7b6',SKIN='#f1dcc0',NIGHT='#3a3550';
const op=(s,o)=>`<g opacity="${o}">${s}</g>`;

// ---- мелочи ----
const flake=(x,y,r=9,col=C.INK)=>{let g='';for(let i=0;i<3;i++){const a=i*Math.PI/3;g+=line([[x-Math.cos(a)*r,y-Math.sin(a)*r],[x+Math.cos(a)*r,y+Math.sin(a)*r]],col,2.2,0.2);}return g;};
const star=(x,y,r=10,col=C.OCH)=>{const p=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,q=i%2?r*0.45:r;p.push([x+Math.cos(a)*q,y+Math.sin(a)*q]);}return poly(p,col,C.INK,2);};
const spiral=(x,y,r,turns=1.6,col=C.INK,w=3,dir=1)=>{const p=[];const n=Math.round(40*turns);for(let i=0;i<=n;i++){const t=i/n,a=dir*t*turns*Math.PI*2,q=r*(1-t*0.85);p.push([x+Math.cos(a)*q,y+Math.sin(a)*q]);}return line(p,col,w,0.4);};
const gust=(x,y,len,col=C.INK,w=3)=>line([[x,y],[x+len*0.5,y-6],[x+len*0.85,y],[x+len,y+12],[x+len*0.86,y+22],[x+len*0.74,y+14]],col,w,0.5);
const snowTree=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,0],[0,-40]],C.INK,5)+poly([[-30,-30],[30,-30],[0,-110]],C.GRN,C.INK,3)+poly([[-24,-62],[24,-62],[0,-130]],C.GRN,C.INK,3)
 +poly([[-12,-104],[12,-104],[0,-130]],C.P,C.INK,2.4)+line([[-30,-30],[-18,-40],[-6,-33],[6,-41],[18,-33],[30,-30]],C.P,5,0.3)+line([[-24,-62],[-12,-70],[0,-64],[12,-71],[24,-62]],C.P,5,0.3)+'</g>';
const bare=(x,y,s=1,col=C.INK)=>{let g=`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,0],[-4,-70],[2,-130]],col,7,0.6);
 for(const [a,b,c] of [[-60,-40,-120],[-95,40,-150],[-115,-30,-170],[-80,30,-105]])g+=line([[0,a],[b,c]],col,4,0.6)+line([[b*0.6,a+(c-a)*0.6],[b*0.6+(b>0?18:-18),a+(c-a)*0.6-26]],col,2.6,0.4);return g+'</g>';};
const cloud=(x,y,s=1,fill=PALE)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-90 20 Q-110 -10 -78 -22 Q-80 -62 -36 -58 Q-18 -92 22 -76 Q60 -96 78 -56 Q118 -54 108 -14 Q126 16 90 24 Z" fill="${fill}" stroke="${C.INK}" stroke-width="3.2"/></g>`;
const moon=(x,y,r)=>circ(x,y,r,PALE,C.INK,3)+circ(x+r*0.38,y-r*0.2,r*0.86,C.P,'none',0)+line(Array.from({length:21},(_,i)=>{const a=-1.25+i*2.5/20;return [x+r*0.38+Math.cos(a+Math.PI)*r*0.86,y-r*0.2+Math.sin(a+Math.PI)*r*0.86];}),C.INK,2.4,0.3);
const sunFace=(x,y,r,rays=16)=>{let g=circ(x,y,r,C.OCH,C.INK,3.5)+circ(x-r*0.32,y-r*0.1,3.5,C.INK,C.INK,1)+circ(x+r*0.32,y-r*0.1,3.5,C.INK,C.INK,1)+line([[x-r*0.3,y+r*0.35],[x,y+r*0.5],[x+r*0.3,y+r*0.35]],C.INK,3,0.3);
 for(let i=0;i<rays;i++){const a=i/rays*Math.PI*2,q=i%2?1.45:1.7;g+=line([[x+Math.cos(a)*r*1.18,y+Math.sin(a)*r*1.18],[x+Math.cos(a)*r*q,y+Math.sin(a)*r*q]],i%2?C.INK:C.RED,4,0.4);}return g;};
const flame=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 Q-34 -10 -26 -52 Q-18 -78 -4 -104 Q2 -76 14 -70 Q20 -96 30 -110 Q46 -70 34 -32 Q30 -6 0 0Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/><path d="M2 -8 Q-14 -18 -8 -42 Q0 -56 6 -66 Q12 -46 20 -40 Q26 -18 2 -8Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2.2"/></g>`;
const logs=(x,y)=>line([[x-60,y],[x+60,y-26]],C.INK,14,0.4)+line([[x-60,y],[x+60,y-26]],'#8a6a4a',8,0.4)+line([[x-60,y-26],[x+60,y]],C.INK,14,0.4)+line([[x-60,y-26],[x+60,y]],'#8a6a4a',8,0.4);
const flower=(x,y,r=9,col=C.RED)=>{let g='';for(let i=0;i<5;i++){const a=i/5*Math.PI*2;g+=circ(x+Math.cos(a)*r,y+Math.sin(a)*r,r*0.62,col,C.INK,1.8);}return g+circ(x,y,r*0.5,C.OCH,C.INK,1.6);};
const bush=(x,y,s=1)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-70 0 Q-86 -40 -50 -56 Q-40 -96 0 -88 Q40 -100 52 -58 Q90 -44 72 0Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/></g>`+[[-40,-50],[0,-70],[34,-40],[-10,-30],[50,-64]].map(([a,b])=>flower(x+a*s,y+b*s,8*s)).join('');
const sheaf=(x,y,s=1)=>{let g=`<g transform="translate(${x} ${y}) scale(${s})">`;for(let i=-4;i<=4;i++)g+=line([[i*3,0],[i*11,-120]],C.INK,3,0.3);
 for(let i=-4;i<=4;i++){const tx=i*11,ty=-120;g+=`<ellipse cx="${tx+i*2}" cy="${ty-14}" rx="7" ry="18" transform="rotate(${i*6} ${tx+i*2} ${ty-14})" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2"/>`;}
 return g+line([[-26,-52],[26,-52]],C.RED,7,0.3)+'</g>';};
const lantern=(x,y,s=1,lit=true)=>`<g transform="translate(${x} ${y}) scale(${s})">`+line([[0,-46],[0,-60]],C.INK,3,0.2)+poly([[-16,-46],[16,-46],[12,0],[-12,0]],lit?C.OCH:PALE,C.INK,3)+line([[-20,-46],[20,-46]],C.INK,4,0.2)+line([[-16,0],[16,0]],C.INK,4,0.2)+(lit?flame(0,-8,0.18):'')+'</g>';
const hill=(x1,x2,y,h,fill=C.GRN)=>`<path d="M${x1} ${y} Q${(x1+x2)/2} ${y-h*2} ${x2} ${y}Z" fill="${fill}" stroke="${C.INK}" stroke-width="3"/>`;
const snowGround=(y=905)=>line([[130,y],[300,y-14],[520,y+6],[760,y-12],[950,y]],C.INK,3)+op(hatch(130,y+8,820,44,'#8fa6b0',18),0.6);
// длинный плащ (рисуется под героем), развевается вправо или влево
const cloak=(x,y,s,col,dir=1)=>`<g transform="translate(${x} ${y}) scale(${s*dir} ${s})"><path d="M-22 44 Q-60 110 -96 150 Q-50 160 -20 132 Q0 150 30 140 Z" fill="${col}" stroke="${C.INK}" stroke-width="3.2"/></g>`;

const scenes=[];
// 1 Январь — Повелитель вьюг: герой в короне поднял посох, вокруг закручена вьюга
scenes.push(()=>{let s=snowGround(905);
 s+=snowTree(185,905,1.05)+snowTree(250,905,0.75)+snowTree(860,905,1.1)+snowTree(915,905,0.7);
 s+=spiral(330,520,90,1.7,'#5b7f8c',4)+spiral(690,470,80,1.5,'#5b7f8c',4,-1)+spiral(560,400,46,1.4,C.INK,3);
 s+=gust(190,620,180,'#5b7f8c',4)+gust(700,640,190,'#5b7f8c',4)+gust(250,450,120,C.INK,3);
 for(const [x,y,r] of [[210,380,10],[420,360,8],[640,350,9],[820,420,11],[300,700,8],[770,560,9],[480,640,7],[880,620,8],[170,520,7],[600,720,9]])s+=flake(x,y,r);
 s+=hero(520,546,1.95,{shield:false,crown:true,tunic:'#5b7f8c',hood:C.P});
 s+=line([[596,830],[646,420]],C.INK,6,0.4)+flake(648,404,18,C.RED)+circ(648,404,6,C.P,C.INK,2);
 return s;});
// 2 Февраль — Страж костра: ночь, луна, костёр, герой с копьём стоит на страже
scenes.push(()=>{let s=snowGround(905);
 s+=moon(250,440,52);for(const [x,y] of [[400,380],[700,360],[860,430],[160,560],[560,330]])s+=star(x,y,7,PALE);
 s+=snowTree(820,905,1.15)+snowTree(890,905,0.8)+snowTree(170,905,0.8);
 s+=logs(400,900)+flame(392,880,1.35)+line([[350,770],[338,740]],C.RED,3,0.3)+line([[450,760],[464,728]],C.OCH,3,0.3)+line([[400,720],[404,690]],C.RED,3,0.3);
 for(const [x,y] of [[300,905],[500,900]])s+=circ(x,y,14,'#9a8a76',C.INK,2.6);
 s+=cloak(650,560,1.9,C.GRN,-1)+hero(650,560,1.9,{shield:false,crown:true,tunic:C.RED,hood:C.GRN});
 s+=line([[722,500],[744,906]],C.INK,6,0.4)+poly([[722,500],[710,462],[726,440],[736,478]],C.RED,C.INK,2.4);
 return s;});
// 3 Март — Будящий реки: река ломает лёд, герой трубит в рог, солнце
scenes.push(()=>{let s=sunFace(820,430,56,14);
 s+=`<path d="M130 760 Q400 720 520 770 Q700 820 950 770 L950 950 L130 950Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/>`;
 for(let i=0;i<5;i++)s+=line([[170+i*150,820+i%2*30],[230+i*150,812+i%2*30],[280+i*150,824+i%2*30]],C.P,3,0.5);
 for(const [x,y,w,h] of [[220,800,90,26],[420,850,110,30],[640,808,80,24],[760,880,120,30],[300,900,70,22]])s+=poly([[x,y],[x+w,y-6],[x+w-10,y+h],[x+12,y+h+4]],C.P,C.INK,3)+line([[x+20,y+h*0.5],[x+w*0.6,y+h*0.4]],'#8fa6b0',2,0.3);
 s+=`<path d="M130 736 Q300 716 460 734 Q520 748 500 790 Q380 812 130 822Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3"/>`+op(hatch(140,744,330,60,C.GRN,16),0.5);
 s+=bare(880,740,0.9);
 s+=`<g transform="translate(-170 -12)">`+hero(470,476,1.6,{shield:false,crown:true,tunic:C.GRN,hood:C.RED});
 s+=`<path d="M480 512 Q540 506 586 470 Q600 462 606 478 L618 506 Q606 514 594 506 Q548 522 482 524Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3"/>`+line([[530,508],[534,520]],C.OCH,4,0.2)+line([[560,496],[566,510]],C.OCH,4,0.2);
 s+=line([[636,460],[676,440]],C.RED,3,0.4)+line([[642,490],[690,488]],C.RED,3,0.4)+line([[636,520],[676,536]],C.RED,3,0.4)+'</g>';
 return s;});
// 4 Апрель — Ловец первых гроз: туча, молния киноварью, герой ловит её в кувшин
scenes.push(()=>{let s=ground(905)+cloud(380,420,1.6)+cloud(700,400,1.25,'#cfc2a4');
 for(let i=0;i<14;i++){const x=200+i*52,y=480+(i%3)*20;s+=line([[x,y],[x-14,y+46]],'#5b7f8c',2.4,0.3);}
 s+=poly([[560,450],[620,450],[580,550],[640,550],[540,724],[566,588],[516,588]],C.RED,C.INK,3);
 s+=bush(190,905,0.8)+tree(880,910,0.95);
 s+=`<g transform="translate(0 36)"><path d="M502 700 Q470 730 486 770 Q500 800 548 800 Q596 800 610 770 Q626 730 594 700 L592 684 L504 684Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3.4"/>`+line([[498,684],[598,684]],C.INK,5,0.2)+line([[520,740],[560,722],[580,760]],C.RED,3,0.3)+'</g>';
 s+=hero(420,636,1.5,{shield:false,crown:true,tunic:'#5b7f8c',hood:C.OCH});
 return s;});
// 5 Май — Хозяин цветущих троп: тропа уходит через цветущий луг, яблоня в цвету
scenes.push(()=>{let s=`<path d="M130 800 Q500 770 950 800 L950 950 L130 950Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3"/>`+op(hatch(130,800,820,150,C.GRN,16),0.55);
 s+=`<path d="M440 950 Q520 880 600 860 Q660 840 610 812 Q590 800 604 790 L618 790 Q612 804 640 816 Q720 850 660 880 Q610 910 700 950Z" fill="${C.P}" stroke="${C.INK}" stroke-width="3"/>`;
 s+=line([[260,860],[256,730]],C.INK,9,0.5)+`<path d="M160 730 Q150 610 260 590 Q380 570 380 690 Q380 760 260 750 Q170 770 160 730Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/>`;
 for(const [x,y] of [[200,660],[250,620],[310,640],[340,700],[230,710],[290,690],[190,710],[330,610]])s+=flower(x,y,7,'#f1d6d0');
 s+=bush(800,860,0.9)+bush(900,820,0.55)+bush(400,900,0.6);
 for(const [x,y] of [[470,920],[720,930],[540,870],[690,860],[560,825],[660,820],[380,840],[860,900]])s+=flower(x,y,7);
 s+=line([[420,520],[440,510],[450,524]],C.INK,2.4,0.2)+line([[760,480],[780,470],[790,484]],C.INK,2.4,0.2);
 s+=hero(560,720,1.25,{shield:false,crown:true,tunic:C.GRN,hood:C.RED});
 s+=line([[616,840],[636,600]],C.INK,5,0.4)+flower(638,594,9);
 return s;});
// 6 Июнь — Хранитель белых ночей: солнце у самого края земли, светлая ночь, герой с фонарём на холме
scenes.push(()=>{let s='';
 s+=`<path d="M130 800 L950 800 L950 950 L130 950Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="3"/>`;
 for(let i=0;i<6;i++)s+=line([[180+i*130,830+i%2*40],[260+i*130,826+i%2*40]],C.P,3,0.5);
 s+=`<path d="M620 800 A70 70 0 0 1 760 800Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3.2"/>`+line([[650,860],[730,860]],PALE,6,0.3)+line([[666,900],[714,900]],PALE,5,0.3);
 for(let i=0;i<7;i++){const a=Math.PI+i*Math.PI/6;s+=line([[690+Math.cos(a)*86,800+Math.sin(a)*86],[690+Math.cos(a)*112,800+Math.sin(a)*112]],i%2?C.INK:C.RED,3,0.3);}
 for(const [x,y] of [[300,420],[480,380],[860,450],[200,520],[560,470]])s+=star(x,y,6,PALE);
 s+=hill(130,560,805,95,'#5b7f8c')+bare(200,725,0.6,C.INK);
 s+=hero(340,532,1.5,{shield:false,crown:true,tunic:C.RED,hood:PALE})+lantern(410,690,1.4);
 s+=line([[820,560],[842,550],[852,566]],C.INK,2.4,0.2);
 return s;});
// 7 Июль — Укротитель зноя: огромное солнце, сухая земля, герой поднял щит
scenes.push(()=>{let s=sunFace(300,470,84,18);
 s+=`<path d="M130 880 Q500 868 950 880 L950 950 L130 950Z" fill="${PALE}"/>`+line([[130,880],[500,868],[950,880]],C.INK,3);
 for(const p of [[[200,890],[240,910],[230,940]],[[400,895],[380,920],[420,940]],[[600,888],[640,912],[630,945]],[[800,892],[770,918],[810,942]],[[240,910],[290,905]],[[640,912],[690,920]]])s+=line(p,C.INK,2.2,0.4);
 for(let i=0;i<3;i++)s+=line([[520+i*34,700],[530+i*34,680],[520+i*34,660],[530+i*34,640]],C.RED,2.6,0.4);
 s+=`<path d="M820 880 Q812 820 840 790 Q850 760 836 730 M840 790 Q870 780 880 750 M824 830 Q796 820 790 790" fill="none" stroke="${C.INK}" stroke-width="7" stroke-linecap="round"/>`+circ(880,744,9,C.GRN,C.INK,2)+circ(790,784,9,C.GRN,C.INK,2);
 s+=poly([[880,880],[910,880],[920,840],[870,840]],'#9a8a76',C.INK,3)+line([[868,838],[922,838]],C.INK,4,0.2);
 s+=hero(640,566,1.8,{crown:true,tunic:C.RED,hood:C.GRN});
 return s;});
// 8 Август — Собиратель звёзд: ночь, падающие звёзды, герой ловит их в корзину
scenes.push(()=>{let s=ground(905);
 for(const [x,y,r] of [[200,400,8],[340,360,6],[520,340,7],[840,380,8],[900,520,6],[170,560,6],[720,330,6]])s+=star(x,y,r,PALE);
 for(const [x,y,dx,dy] of [[380,450,-150,-70],[660,420,130,-80],[790,560,-110,-120]])s+=line([[x,y],[x+dx,y+dy]],C.INK,2.4,0.4)+line([[x+dx*0.2,y+dy*0.2+8],[x+dx*0.7,y+dy*0.7+6]],C.RED,2,0.3)+star(x,y,14);
 s+=moon(860,440,36);
 s+=tree(190,910,1.0)+tree(250,910,0.7)+tree(880,910,0.9);
 s+=`<path d="M520 760 L640 760 L626 830 Q580 850 534 830Z" fill="#c8a776" stroke="${C.INK}" stroke-width="3.2"/>`+line([[524,780],[636,780]],C.INK,2,0.3)+line([[528,800],[632,800]],C.INK,2,0.3)+`<path d="M520 760 Q580 690 640 760" fill="none" stroke="${C.INK}" stroke-width="4"/>`+star(560,754,9)+star(600,748,10)+star(582,740,7);
 s+=hero(470,600,1.6,{shield:false,crown:true,tunic:'#5b7f8c',hood:C.RED});
 return s;});
// 9 Сентябрь — Владыка урожая: снопы, тыквы, яблоки, герой с серпом
scenes.push(()=>{let s=ground(905);
 for(let i=0;i<26;i++){const x=150+i*31;s+=line([[x,902],[x+4,884]],C.OCH,3,0.3);}
 s+=sheaf(220,900,1.1)+sheaf(320,900,0.9)+sheaf(830,900,1.2);
 for(const [x,y,r] of [[700,890,30],[750,900,22]])s+=`<ellipse cx="${x}" cy="${y-r*0.7}" rx="${r*1.2}" ry="${r*0.85}" fill="${C.RED}" stroke="${C.INK}" stroke-width="3"/>`+line([[x,y-r*1.5],[x+6,y-r*1.9]],C.INK,4,0.2)+line([[x-r*0.5,y-r*1.4],[x-r*0.6,y-r*0.1]],C.INK,1.8,0.3)+line([[x+r*0.5,y-r*1.4],[x+r*0.6,y-r*0.1]],C.INK,1.8,0.3);
 s+=`<path d="M400 900 L470 900 L480 860 L390 860Z" fill="#c8a776" stroke="${C.INK}" stroke-width="3"/>`+[[410,850],[436,846],[462,852],[424,830],[450,830]].map(([x,y])=>circ(x,y,12,C.RED,C.INK,2.2)).join('');
 s+=hero(570,566,1.85,{shield:false,crown:true,tunic:C.RED,hood:C.OCH});
 s+=line([[652,740],[684,640]],C.INK,9,0.3)+line([[652,740],[684,640]],'#8a6a4a',5,0.3)+`<path d="M682 646 Q772 630 752 540 Q744 520 730 528 Q756 600 680 626Z" fill="${PALE}" stroke="${C.INK}" stroke-width="3"/>`;
 return s;});
// 10 Октябрь — Ходок туманов: полосы тумана, голые деревья, герой с посохом и фонарём
scenes.push(()=>{let s=ground(905);
 s+=bare(210,905,1.1)+bare(860,905,1.2)+op(bare(400,850,0.7),0.5)+op(bare(720,840,0.65),0.45);
 for(const [x,y] of [[300,880],[640,890],[180,860],[760,870]]){s+=`<path d="M${x} ${y} l10 -14 l10 14 l-10 6Z" fill="${[C.RED,C.OCH][x%2]}" stroke="${C.INK}" stroke-width="2"/>`;}
 s+=hero(560,560,1.75,{shield:false,crown:true,tunic:C.GRN,hood:'#7d6e86'})+line([[480,720],[470,910]],C.INK,6,0.4)+lantern(640,780,1.3);
 const fog=(y,x1,x2,o)=>{let d=`M${x1} ${y}`;const n=Math.max(3,Math.round((x2-x1)/70)),st=(x2-x1)/n;for(let i=0;i<n;i++)d+=` Q${x1+st*(i+0.5)} ${y-30} ${x1+st*(i+1)} ${y}`;d+=` Q${(x1+x2)/2} ${y+30} ${x1} ${y}Z`;return op(`<path d="${d}" fill="${C.P}" stroke="${C.INK}" stroke-width="2.4"/>`,o);};
 s+=fog(820,140,560,0.9)+fog(860,480,950,0.9)+fog(760,620,940,0.85)+fog(700,150,420,0.8)+fog(620,520,860,0.7)+fog(560,170,470,0.6);
 return s;});
// 11 Ноябрь — Говорящий с ветром: ликом-туча дует ветер, листья кружат, деревья гнутся, герой поднял руку
scenes.push(()=>{let s=ground(905);
 s+=cloud(260,450,1.15)+circ(232,438,4,C.INK,C.INK,1)+circ(272,432,4,C.INK,C.INK,1)+circ(318,452,12,'#3a2f26',C.INK,2.4);
 s+=gust(340,450,190)+gust(360,500,240,C.INK,3.2)+gust(330,410,150,'#5b7f8c',3);
 for(const [x,y,c] of [[560,450,C.RED],[640,520,C.OCH],[720,470,C.RED],[600,590,C.RED],[800,560,C.OCH],[690,640,C.RED],[860,450,C.OCH]])s+=`<path d="M${x} ${y} q14 -18 30 -4 q-12 18 -30 4Z" fill="${c}" stroke="${C.INK}" stroke-width="2"/>`+line([[x,y],[x-8,y+6]],C.INK,1.6,0.2);
 s+=`<g transform="translate(850 905) skewX(-14)">${bare(0,0,1.0)}</g><g transform="translate(180 905) skewX(-10)">${bare(0,0,0.8)}</g>`;
 s+=cloak(560,580,1.8,'#7d6e86',1)+hero(560,580,1.8,{shield:false,crown:true,tunic:'#5b7f8c',hood:C.RED});
 s+=line([[530,630],[500,616],[470,624]],'#5b7f8c',3,0.4)+line([[526,646],[490,646],[456,656]],'#5b7f8c',3,0.4)+line([[530,660],[500,672],[474,690]],'#5b7f8c',3,0.4);
 return s;});
// 12 Декабрь — Последний огонь года: ночь, снег, герой держит факел, ель со звездой, огонёк в окне
scenes.push(()=>{let s=snowGround(905);
 for(const [x,y] of [[240,380],[420,350],[620,360],[880,400],[180,520],[760,470]])s+=star(x,y,6,PALE);
 s+=moon(320,470,34);
 s+=`<g transform="translate(250 905)">`+poly([[-90,0],[90,0],[90,-120],[-90,-120]],'#8a6a4a',C.INK,3)+poly([[-110,-118],[110,-118],[0,-210]],C.P,C.INK,3)+poly([[-26,-40],[26,-40],[26,-86],[-26,-86]],C.OCH,C.INK,3)+line([[0,-40],[0,-86]],C.INK,2.4,0.2)+line([[-26,-63],[26,-63]],C.INK,2.4,0.2)+line([[20,-140],[20,-250]],'none',0)+'</g>';
 s+=snowTree(860,905,1.45)+star(860,700,16,C.RED)+flake(780,620,10)+flake(920,580,9)+flake(470,420,8)+flake(560,700,9);
 s+=line([[640,600],[662,700]],C.INK,9,0.3)+line([[640,600],[662,700]],'#8a6a4a',5,0.3)+flame(640,600,0.9);
 s+=cloak(560,560,1.85,C.RED,-1)+hero(560,560,1.85,{shield:false,crown:true,tunic:C.GRN,hood:C.RED});
 return s;});

const only=process.argv[2]?process.argv[2].split(',').map(Number):null;
scenes.forEach((f,i)=>{if(only&&!only.includes(i+1))return;fon('sezon-'+String(i+1).padStart(2,'0'),f());});

// общая шапка сезона: колесо года, двенадцать клейм по кругу, в середине корона
if(!only||only.includes(0)){let s='';const cx=470,cy=640,R=230;
 s+=circ(cx,cy,R+44,'none',C.INK,3)+circ(cx,cy,R-44,'none',C.INK,3);
 const ico=[ (x,y)=>flake(x,y,14,'#5b7f8c'), (x,y)=>flame(x,y+16,0.4), (x,y)=>line([[x-18,y],[x-6,y-8],[x+6,y],[x+18,y-8]],C.GRN,4,0.3)+line([[x-18,y+10],[x-6,y+2],[x+6,y+10],[x+18,y+2]],C.GRN,4,0.3),
  (x,y)=>poly([[x-4,y-20],[x+10,y-20],[x,y-2],[x+12,y-2],[x-8,y+22],[x-2,y+4],[x-12,y+4]],C.RED,C.INK,2), (x,y)=>flower(x,y,8), (x,y)=>`<path d="M${x-18} ${y+8} A18 18 0 0 1 ${x+18} ${y+8}Z" fill="${PALE}" stroke="${C.INK}" stroke-width="2.4"/>`,
  (x,y)=>circ(x,y,13,C.OCH,C.INK,2.4), (x,y)=>star(x,y,15,PALE), (x,y)=>sheaf(x,y+22,0.32), (x,y)=>op(line([[x-20,y-6],[x+20,y-6]],C.INK,4,0.4)+line([[x-14,y+6],[x+16,y+6]],C.INK,4,0.4),0.7), (x,y)=>`<path d="M${x-10} ${y} q14 -18 30 -4 q-12 18 -30 4Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="2"/>`, (x,y)=>star(x,y,15,C.RED)];
 for(let i=0;i<12;i++){const a=-Math.PI/2+i*Math.PI/6;const x=cx+Math.cos(a)*R,y=cy+Math.sin(a)*R;
  s+=line([[cx+Math.cos(a+Math.PI/12)*(R-44),cy+Math.sin(a+Math.PI/12)*(R-44)],[cx+Math.cos(a+Math.PI/12)*(R+44),cy+Math.sin(a+Math.PI/12)*(R+44)]],C.INK,2.4,0.5);
  s+=circ(x,y,30,i===0?'#f3e9d6':C.P,i===0?C.RED:C.INK,i===0?3.4:2.4)+ico[i](x,y);}
 s+=circ(cx,cy,R-60,PALE,C.INK,3)+hero(cx,cy-120,1.1,{shield:false,crown:true,tunic:C.RED,hood:C.GRN});
 fon('sezon',s);}
