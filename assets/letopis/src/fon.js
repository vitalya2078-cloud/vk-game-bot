// Подложки карточек бота, 1280×720: рамка и рисунок без единого слова. Имена и цифры пишет бот (letopis.ts), у каждого свои.
const L=require('./lib.js');const {C,line,poly,circ,hatch,T,page,hero,render}=L;
const {ground,tree,W,H}=require('./sheet.js');
const DIR=require('path').join(__dirname,'..','fon')+'/';require('fs').mkdirSync(DIR,{recursive:true});
const svg=(w,h,s)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${s}</svg>`;
const k=0.88,sx=60-130*k,sy=(H-620*k)/2-330*k+6;
const fon=(f,scene,split=true)=>render(svg(W,H,page(W,H,26)+`<g transform="translate(${sx} ${sy}) scale(${k})">${scene}</g>`+(split?line([[790,90],[790,630]],C.INK,2,1.5):'')),DIR+f+'.png');
const roll=(x,y,w,h)=>poly([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],C.P,C.INK,3.5)+poly([[x-14,y-18],[x+w+14,y-18],[x+w+14,y+10],[x-14,y+10]],'#e6d7b6',C.INK,3)+poly([[x-14,y+h-10],[x+w+14,y+h-10],[x+w+14,y+h+18],[x-14,y+h+18]],'#e6d7b6',C.INK,3);
// стата: широкий свиток под список имён
render(svg(W,H,page(W,H,26)+roll(96,174,1088,410)),DIR+'stata.png');
// город вдали: стена, башни, ворота
const town=(x,y,z=1)=>{let g=`<g transform="translate(${x} ${y}) scale(${z})">`;
 const tw=(tx,h,c)=>poly([[tx,0],[tx+64,0],[tx+64,-h],[tx,-h]],'#e6d7b6',C.INK,3)+poly([[tx-10,-h],[tx+74,-h],[tx+32,-h-64]],c,C.INK,3)+poly([[tx+24,-h+30],[tx+40,-h+30],[tx+40,-h+56],[tx+24,-h+56]],C.INK,C.INK,1);
 g+=poly([[0,0],[330,0],[330,-96],[0,-96]],'#e6d7b6',C.INK,3);for(let i=0;i<11;i++)g+=poly([[i*30+4,-96],[i*30+22,-96],[i*30+22,-114],[i*30+4,-114]],'#e6d7b6',C.INK,2.2);
 g+=tw(-20,150,C.GRN)+tw(133,210,C.RED)+tw(286,150,C.GRN)+`<path d="M140 0 L140 -44 Q165 -78 190 -44 L190 0Z" fill="#3a2f26" stroke="${C.INK}" stroke-width="3"/>`;
 return g+'</g>';};
const sun=(x,y,r)=>{let g=circ(x,y,r,C.OCH,C.INK,3.5)+circ(x-r*0.32,y-r*0.1,3.5,C.INK,C.INK,1)+circ(x+r*0.32,y-r*0.1,3.5,C.INK,C.INK,1)+line([[x-r*0.3,y+r*0.35],[x,y+r*0.5],[x+r*0.3,y+r*0.35]],C.INK,3,0.3);
 for(let i=0;i<16;i++){const a=i/16*Math.PI*2,q=i%2?1.45:1.7;g+=line([[x+Math.cos(a)*r*1.18,y+Math.sin(a)*r*1.18],[x+Math.cos(a)*r*q,y+Math.sin(a)*r*q]],i%2?C.INK:C.RED,4,0.4);}return g;};
const bird=(x,y,z=1)=>line([[x-22*z,y-8*z],[x-8*z,y-14*z],[x,y],[x+8*z,y-14*z],[x+22*z,y-8*z]],C.INK,3,0.4);
// репутация: крупный герой у города, над ним бот расставит печати
fon('rep',town(160,884,0.72)+town(675,884,0.72)+ground(884)+tree(420,888,0.95)+tree(672,888,0.95)+hero(540,560,1.8,{item:'sword'}));
// новый уровень: ступени, на верхней герой; числа на ступенях пишет бот
{let sc=sun(310,480,82)+bird(560,420,1.4)+bird(640,470)+bird(520,520,0.9);for(let i=0;i<6;i++){const x=150+i*132,y=925-(i+1)*57;sc+=poly([[x,y],[x+132,y],[x+132,925],[x,925]],i%2?C.P:'#e6d7b6',C.INK,3)+(i<5?hatch(x+8,925-34,116,26,i%2?C.GRN:C.INK,13).replace(/<path/g,'<path opacity="0.5"'):'');}
 fon('uroven',sc+tree(195,870,0.85)+tree(256,870,0.65)+hero(866,580-218,1.2,{item:'sword'}));}
// викторина: доска под вопрос, внизу трое думают над ответом
fon('vikt',poly([[165,334],[915,334],[932,722],[148,722]],C.P,C.INK,3.5)+[[165,334],[915,334],[148,722],[932,722]].map(([x,y])=>circ(x,y,20,'#e6d7b6',C.INK,3)).join('')
 +ground(926)+tree(210,930,0.9)+tree(870,930,0.9)+[330,540,750].map((x,i)=>hero(x,773,0.85,{shield:false,item:i===1?'sword':undefined,tunic:[C.GRN,C.RED,C.OCH][i],hood:[C.RED,C.GRN,C.RED][i]})).join(''));
render(svg(58,66,poly([[4,4],[54,4],[54,62],[4,62]],C.P,C.INK,3)),DIR+'kletka.png');
// мелочь: печать, черта чернилами и киноварью
render(svg(56,56,circ(28,28,24,C.RED,C.INK,3)+line([[17,28],[39,28]],C.P,4,0.4)+line([[28,17],[28,39]],C.P,4,0.4)),DIR+'pechat.png');
render(svg(14,38,line([[4,3],[10,35]],C.INK,3.4,0.7)),DIR+'cherta.png');
render(svg(14,38,line([[4,3],[10,35]],C.RED,3.4,0.7)),DIR+'cherta-k.png');
render(svg(56,56,`<g opacity="0.55">${circ(28,28,24,'none',C.INK,2.4)}</g>`),DIR+'mesto.png');
