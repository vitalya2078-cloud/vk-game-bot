const L=require('./lib.js');const {C,line,poly,circ,hatch,T,note,page,hero,render,j}=L;
const OUT=(process.argv[2]||require('path').join(__dirname,'..','build'))+'/';require('fs').mkdirSync(OUT,{recursive:true});
// ---------- 1. Опись добычи ----------
{const W=1080,H=1350;let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H);
s+=note(130,128,'Добыча после змея · Таверна у моста',C.INK,26)+note(1000,128,'кадр 2',C.RED,26,'end');
s+=T(130,230,'Опись добычи',{sc:1,size:64,col:C.RED});
s+=note(130,278,'Вклад беседы в бой: 27 %. Делится по ударам.',C.INK,26);
const items=[
 ['Зубец Илвира','меч','легендарный',C.OCH,'Атака +412 · крит +6 %','sword'],
 ['Щит речной стражи','щит','редкий',C.RED,'Защита +188','shield'],
 ['Кольцо инея','кольцо','необычный',C.GRN,'Маг. защита +64','ring'],
 ['Склянка лечебная ×3','зелье','обычный',C.INK,'Здоровье +30 %','potion'],
 ['Чешуя змея ×12','припас','обычный',C.INK,'для кузни','scale']];
let y=340;
for(const [name,kind,rar,col,stat,pic] of items){
 // клеймо с наброском
 s+=poly([[130,y],[260,y],[260,y+130],[130,y+130]],C.P,C.INK,3);
 if(rar==='легендарный'){s+=poly([[124,y-6],[266,y-6],[266,y+136],[124,y+136]],'none',C.OCH,3);for(let k=0;k<6;k++)s+=circ(130+k*26,y-6,4,C.OCH,C.INK,1.4)+circ(130+k*26,y+136,4,C.OCH,C.INK,1.4);}
 const cx=195,cy=y+65;
 if(pic==='sword')s+=line([[cx-40,cy+40],[cx+38,cy-42]],C.INK,7)+line([[cx-40,cy+40],[cx+38,cy-42]],'#d9d0bb',3)+line([[cx-30,cy+14],[cx-14,cy+30]],C.OCH,9)+circ(cx-46,cy+46,7,C.OCH);
 if(pic==='shield')s+=line([[cx-38,cy-44],[cx+38,cy-44],[cx+38,cy+6],[cx,cy+48],[cx-38,cy+6],[cx-38,cy-44]],C.INK,4,0.8,C.RED)+line([[cx,cy-40],[cx,cy+40]],C.P,5)+line([[cx-34,cy-12],[cx+34,cy-12]],C.P,5);
 if(pic==='ring')s+=circ(cx,cy+10,30,'none',C.INK,7)+circ(cx,cy+10,30,'none',C.GRN,3)+poly([[cx-12,cy-26],[cx+12,cy-26],[cx+6,cy-12],[cx-6,cy-12]],'#9fd0c3',C.INK,2.5);
 if(pic==='potion')s+=line([[cx-10,cy-44],[cx+10,cy-44],[cx+10,cy-22],[cx+32,cy+8],[cx+26,cy+40],[cx-26,cy+40],[cx-32,cy+8],[cx-10,cy-22],[cx-10,cy-44]],C.INK,3.5,0.8,C.P)+line([[cx-28,cy+14],[cx+28,cy+14],[cx+24,cy+36],[cx-24,cy+36],[cx-28,cy+14]],C.RED,2,0.6,C.RED);
 if(pic==='scale')for(const [dx,dy] of [[-20,-12],[16,-16],[-4,14],[22,20],[-26,26]])s+=`<path d="M${cx+dx-14} ${cy+dy} Q${cx+dx} ${cy+dy-22} ${cx+dx+14} ${cy+dy} Q${cx+dx} ${cy+dy+10} ${cx+dx-14} ${cy+dy}Z" fill="${C.GRN}" stroke="${C.INK}" stroke-width="2.4"/>`;
 // название с буквицей
 const big=col===C.INK?C.INK:col;
 const wide='ШЩЖМЮ'.includes(name[0])?62:'З'===name[0]?38:44;s+=T(300,y+62,name[0],{sc:1,size:66,col:big})+T(300+wide,y+62,name.slice(1),{size:40});
 s+=T(300,y+108,stat,{size:28,op:0.8});
 s+=note(960,y+60,rar,col===C.INK?C.INK:col,26,'end');
 if(rar!=='обычный')s+=line([[300,y+124],[300+Math.min(560,rar==='легендарный'?560:rar==='редкий'?380:240),y+124]],col,2.5,1.2);
 y+=172;}
s+=line([[130,1222],[950,1222]],C.INK,2,1.5)+T(130,1262,'Злоты +4 200   ·   Искры беседы +35',{size:30})+note(950,1262,'вписано пером',C.RED,24,'end');
render(s+'</svg>',OUT+'kadr-2-dobycha.png');}
// ---------- 2. Города летописи (топ бесед) ----------
{const W=1080,H=1350;let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H);
s+=note(130,128,'Топ бесед · за сегодня',C.INK,26)+note(1000,128,'кадр 3',C.RED,26,'end');
s+=T(130,230,'Города летописи',{sc:1,size:64,col:C.RED});
const rows=[['Фарм уток',14124,7],['Таверна у моста',9870,6],['Ночной дозор',6402,5],['Сад камней',3015,4],['Пятый этаж',1288,3]];
let y=500;
rows.forEach(([name,n,towers],i)=>{const base=y,x0=150,max=rows[0][1];
 // стена
 s+=poly([[x0,base-60],[x0+300,base-60],[x0+300,base],[x0,base]],C.P,C.INK,3);
 for(let k=0;k<15;k++)s+=poly([[x0+k*20+2,base-60],[x0+k*20+12,base-60],[x0+k*20+12,base-72],[x0+k*20+2,base-72]],C.P,C.INK,2);
 s+=line([[x0+130,base],[x0+130,base-34],[x0+150,base-46],[x0+170,base-34],[x0+170,base]],C.INK,3,0.8,i===0?C.RED:C.INK);
 // башни: высота главной = искры
 for(let t=0;t<towers;t++){const tx=x0+12+t*(276/towers),tw=Math.min(36,240/towers);const h=t===Math.floor(towers/2)?80*n/max+30:20+((t*37)%30);
  s+=poly([[tx,base-60],[tx+tw,base-60],[tx+tw,base-60-h],[tx,base-60-h]],t%2?C.P:'#e6d7b6',C.INK,3);
  s+=poly([[tx-5,base-60-h],[tx+tw+5,base-60-h],[tx+tw/2,base-60-h-34]],t===Math.floor(towers/2)&&i===0?C.RED:C.GRN,C.INK,2.6);
  s+=line([[tx+tw/2,base-80-h/2],[tx+tw/2,base-64-h/2]],C.INK,3,0.3);}
 
 s+=T(510,base-46,`${i+1}.`,{sc:1,size:44,col:i===0?C.RED:C.INK})+T(570,base-46,name,{size:40});
 s+=T(570,base-6,`${n.toLocaleString('ru-RU')} искр`,{size:30,col:i===0?C.RED:C.INK,op:0.85});
 y+=168;});
s+=line([[130,1196],[950,1196]],C.INK,2,1.5)+T(130,1240,'Всего бесед: 3 765   ·   Всего сообщений: 797 581',{size:30})+note(130,1280,'Высота главной башни = искры беседы за сегодня. Названия для примера.',C.RED,22);
render(s+'</svg>',OUT+'kadr-3-goroda.png');}
// ---------- 3. Профиль героя ----------
{const W=1080,H=1350;let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H);
s+=note(130,128,'Профиль героя',C.INK,26)+note(1000,128,'кадр 4',C.RED,26,'end');
s+=T(540,226,'Ратибор Следопыт',{sc:1,size:60,col:C.RED,anchor:'middle'});
s+=note(540,270,'уровень 87 · гильдия «Ночной дозор»',C.INK,26,'middle');
// средник и клейма
const bx=270,by=320,bw=540,bh=640;
s+=poly([[bx,by],[bx+bw,by],[bx+bw,by+bh],[bx,by+bh]],'#e9dcbd',C.INK,4);
s+=hatch(bx+4,by+bh-120,bw-8,116,C.GRN,14);
s+=line([[bx+20,by+bh-120],[bx+120,by+bh-150],[bx+260,by+bh-128],[bx+400,by+bh-160],[bx+bw-20,by+bh-130]],C.INK,3);
s+=hero(540,by+260,2.1,{tunic:C.RED,item:'bow',crown:false});
const kl=[[bx-190,by+20,'питомец'],[bx-190,by+330,'гильдия'],[bx+bw+30,by+20,'последний босс'],[bx+bw+30,by+330,'арена']];
kl.forEach(([x,y,lab],i)=>{s+=poly([[x,y],[x+160,y],[x+160,y+190],[x,y+190]],C.P,C.INK,3);const cx=x+80,cy=y+90;
 if(i===0){s+=circ(cx,cy+10,40,C.OCH,C.INK,3)+line([[cx-30,cy-22],[cx-22,cy-48],[cx-8,cy-28]],C.INK,3,0.4,C.OCH)+line([[cx+30,cy-22],[cx+22,cy-48],[cx+8,cy-28]],C.INK,3,0.4,C.OCH)+circ(cx-14,cy-4,11,C.P)+circ(cx+14,cy-4,11,C.P)+circ(cx-14,cy-4,4,C.INK)+circ(cx+14,cy-4,4,C.INK)+poly([[cx-5,cy+6],[cx+5,cy+6],[cx,cy+16]],C.RED,C.INK,2);for(let k=-1;k<=1;k++)s+=`<path d="M${cx+k*14-7} ${cy+30} Q${cx+k*14} ${cy+22} ${cx+k*14+7} ${cy+30}" stroke="${C.INK}" stroke-width="2" fill="none"/>`;s+=line([[cx-20,cy+52],[cx+20,cy+52]],C.INK,4);}
 if(i===1)s+=line([[cx-30,cy+56],[cx-30,cy-56]],C.INK,4)+poly([[cx-30,cy-56],[cx+44,cy-50],[cx+30,cy-20],[cx+44,cy+6],[cx-30,cy]],C.GRN,C.INK,3)+circ(cx+6,cy-26,9,C.OCH);
 if(i===2){const band=(p,c)=>`<path d="${L.wob(p,0.6)}" stroke="${C.INK}" stroke-width="22" fill="none" stroke-linecap="round"/><path d="${L.wob(p,0.6)}" stroke="${c}" stroke-width="15" fill="none" stroke-linecap="round"/>`;s+=band([[cx-32,cy+58],[cx-36,cy],[cx-30,cy-58]],C.RED)+band([[cx+32,cy+58],[cx+36,cy],[cx+30,cy-58]],C.RED)+band([[cx-30,cy+40],[cx+30,cy-40]],C.GRN)+line([[cx-62,cy+70],[cx+62,cy-70]],C.INK,3);}
 if(i===3)s+=line([[cx-46,cy+46],[cx+40,cy-40]],C.INK,6)+line([[cx+46,cy+46],[cx-40,cy-40]],C.INK,6)+line([[cx-34,cy+20],[cx-20,cy+34]],C.OCH,7)+line([[cx+34,cy+20],[cx+20,cy+34]],C.OCH,7);
 s+=note(x+80,y+225,lab,C.INK,22,'middle');});

// цифры на полях
const st=[['Сила','48 210'],['Побед','3 112'],['Боссов','41'],['Место на арене','17']];
st.forEach(([k,v],i)=>{const x=150+i*215;s+=T(x,1100,v,{sc:1,size:46,col:i===0?C.RED:C.INK})+note(x,1140,k,C.INK,22);});
s+=line([[130,1180],[950,1180]],C.INK,2,1.5)+note(130,1230,'Класс читается по силуэту и предмету: у Следопыта лук. Имя для примера.',C.RED,22);
render(s+'</svg>',OUT+'kadr-4-geroy.png');}
console.log('ok');
