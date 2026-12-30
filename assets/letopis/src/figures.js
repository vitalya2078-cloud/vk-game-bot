// Фигуры для замен: люди с разной одеждой, шапками, бородами и предметами. Ноги на y=0, рост ~200.
const {C,line,poly,circ,hatch}=require('./lib.js');
const SKIN='#f1dcc0',BROWN='#8a6a4a',DARK='#5a4634',STEEL='#cfc8b8';
const limb=(p,col,w)=>line(p,C.INK,w+5,0.5)+line(p,col,w,0.5);
function item(k,x,y){switch(k){
 case 'hammer':return line([[x,y],[x+10,y-70]],BROWN,6,0.3)+poly([[x-8,y-70],[x+30,y-76],[x+32,y-56],[x-6,y-52]],STEEL,C.INK,3);
 case 'ladle':return line([[x,y],[x-10,y+70]],BROWN,5,0.3)+circ(x-12,y+80,12,STEEL,C.INK,2.6);
 case 'scroll':return poly([[x-6,y-14],[x+34,y-18],[x+36,y+18],[x-4,y+22]],C.P,C.INK,2.6)+line([[x+2,y-4],[x+26,y-7]],C.RED,2)+line([[x+3,y+6],[x+27,y+3]],C.INK,1.6);
 case 'staff':return line([[x,y+60],[x+4,y-110]],BROWN,6,0.4)+circ(x+4,y-118,10,C.GRN,C.INK,2.4);
 case 'mug':return poly([[x-12,y-20],[x+14,y-20],[x+12,y+12],[x-10,y+12]],BROWN,C.INK,2.6)+line([[x-12,y-22],[x+14,y-22]],C.P,5,0.4)+line([[x+14,y-12],[x+22,y-6],[x+14,y+4]],C.INK,3,0.3);
 case 'basket':return `<path d="M${x-26} ${y} Q${x} ${y+40} ${x+26} ${y}Z" fill="${C.OCH}" stroke="${C.INK}" stroke-width="2.6"/>`+line([[x-26,y],[x,y-30],[x+26,y]],C.INK,2.4,0.3);
 case 'pick':return line([[x,y],[x+8,y-90]],BROWN,6,0.3)+`<path d="M${x-34} ${y-80} Q${x+8} ${y-104} ${x+50} ${y-80}" stroke="${C.INK}" stroke-width="7" fill="none"/>`;
 case 'lantern':return line([[x,y],[x,y+18]],C.INK,2)+poly([[x-12,y+18],[x+12,y+18],[x+10,y+46],[x-10,y+46]],C.OCH,C.INK,2.6)+line([[x-12,y+32],[x+12,y+32]],C.INK,1.4);
 case 'gift':return poly([[x-18,y-16],[x+18,y-16],[x+18,y+16],[x-18,y+16]],C.RED,C.INK,2.6)+line([[x,y-16],[x,y+16]],C.OCH,4)+line([[x-18,y],[x+18,y]],C.OCH,4);
 default:return '';}}
function person(x,y,s,o={}){const col=o.col||C.RED,col2=o.col2||C.OCH,hair=o.hair||DARK,w=o.w||1,dir=o.flip?-1:1;
 let g=`<g transform="translate(${x} ${y}) scale(${s*dir} ${s})">`;
 // ноги и сапоги
 if(!o.robe){g+=limb([[-12,-72],[-15,-10]],o.pants||BROWN,13)+limb([[12,-72],[15,-10]],o.pants||BROWN,13);}
 g+=poly([[-30,-12],[-6,-12],[-6,0],[-34,0]],C.INK,C.INK,2)+poly([[6,-12],[30,-12],[34,0],[6,0]],C.INK,C.INK,2);
 // руки сзади тела (дальняя)
 const hands=o.pose==='up'?[[-38,-86],[38,-176]]:o.pose==='offer'?[[-40,-100],[50,-108]]:o.pose==='hold'?[[-30,-104],[34,-104]]:[[-40,-80],[40,-82]];
 g+=limb([[-24*w,-138],hands[0]],col,13);
 // тело
 if(o.robe)g+=poly([[-24*w,-142],[24*w,-142],[44*w,-8],[-44*w,-8]],col,C.INK,3.5)+line([[-42*w,-26],[42*w,-26]],col2,6,0.6);
 else g+=poly([[-24*w,-142],[24*w,-142],[36*w,-64],[-36*w,-64]],col,C.INK,3.5)+line([[-35*w,-72],[35*w,-72]],col2,5,0.6);
 if(o.apron)g+=poly([[-18*w,-108],[18*w,-108],[24*w,(o.robe?-14:-40)],[-24*w,(o.robe?-14:-40)]],o.apron,C.INK,2.6);
 if(!o.robe&&!o.apron)g+=line([[-28*w,-104],[28*w,-104]],o.belt||C.OCH,7,0.4)+circ(0,-104,5,C.OCH,C.INK,1.6);
 if(o.cloak)g+=poly([[-24*w,-142],[-46*w,-20],[-30*w,-24]],o.cloak,C.INK,2.6);
 for(let k=-2;k<=2;k++)g+=circ(k*12*w,-130,2.4,col2,C.INK,1);
 // ближняя рука и кисти
 g+=limb([[24*w,-138],hands[1]],col,13)+circ(hands[0][0],hands[0][1],7,SKIN,C.INK,2.2)+circ(hands[1][0],hands[1][1],7,SKIN,C.INK,2.2);
 if(o.item)g+=item(o.item,hands[1][0],hands[1][1]);
 if(o.item2)g+=item(o.item2,hands[0][0],hands[0][1]);
 // голова
 g+=limb([[0,-146],[0,-150]],SKIN,10)+circ(0,-170,21,SKIN,C.INK,3);
 if(o.hat!=='bald')g+=`<path d="M-21 -172 Q-20 -196 0 -194 Q20 -196 21 -172 Q12 -184 0 -182 Q-12 -184 -21 -172Z" fill="${hair}" stroke="${C.INK}" stroke-width="2"/>`;
 g+=circ(-7,-170,2.4,C.INK,C.INK,1)+circ(7,-170,2.4,C.INK,C.INK,1)+line([[0,-167],[-2,-160],[2,-159]],C.INK,1.6,0.1);
 if(o.beard==='short')g+=`<path d="M-18 -164 Q-16 -142 0 -140 Q16 -142 18 -164 Q8 -152 0 -154 Q-8 -152 -18 -164Z" fill="${hair}" stroke="${C.INK}" stroke-width="2"/>`;
 else if(o.beard==='long')g+=`<path d="M-19 -166 Q-22 -126 0 -110 Q22 -126 19 -166 Q8 -152 0 -154 Q-8 -152 -19 -166Z" fill="${hair}" stroke="${C.INK}" stroke-width="2"/>`+line([[-4,-146],[-2,-124]],C.INK,1.2,0.3)+line([[5,-146],[4,-126]],C.INK,1.2,0.3);
 else g+=line([[-5,-155],[5,-155]],C.RED,1.8,0.1);
 if(o.mustache)g+=`<path d="M-12 -158 Q0 -164 12 -158" stroke="${hair}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
 const hc=o.hatCol||C.GRN;
 if(o.hat==='hood')g+=poly([[-26,-166],[-22,-190],[-4,-204],[22,-206],[28,-180],[26,-166],[14,-180],[-14,-180]],hc,C.INK,3);
 if(o.hat==='cap')g+=`<path d="M-22 -182 Q0 -214 22 -182Z" fill="${hc}" stroke="${C.INK}" stroke-width="3"/>`+line([[-24,-182],[24,-182]],'#d9c7a0',7,0.4);
 if(o.hat==='fur')g+=poly([[-22,-184],[-18,-222],[18,-222],[22,-184]],hc,C.INK,3)+line([[-24,-186],[24,-186]],'#d9c7a0',9,0.4);
 if(o.hat==='helm')g+=`<path d="M-24 -176 Q-22 -212 0 -222 Q22 -212 24 -176Z" fill="${STEEL}" stroke="${C.INK}" stroke-width="3"/>`+line([[0,-182],[0,-160]],C.INK,4)+line([[-24,-178],[24,-178]],C.INK,3);
 if(o.hat==='kerchief')g+=`<path d="M-24 -170 Q-20 -200 0 -200 Q20 -200 24 -170 Q0 -186 -24 -170Z" fill="${hc}" stroke="${C.INK}" stroke-width="3"/>`+circ(-8,-190,3,C.P,C.INK,1)+circ(8,-192,3,C.P,C.INK,1);
 if(o.hat==='pointed')g+=poly([[-28,-184],[28,-184],[6,-262]],hc,C.INK,3)+circ(4,-220,4,C.OCH,C.INK,1.4)+circ(-6,-200,3,C.OCH,C.INK,1.2);
 if(o.hat==='crown')g+=poly([[-18,-188],[-18,-204],[-9,-194],[0,-208],[9,-194],[18,-204],[18,-188]],C.OCH,C.INK,2.6);
 return g+'</g>';}
module.exports={person,item,SKIN,BROWN,DARK,STEEL,limb};
