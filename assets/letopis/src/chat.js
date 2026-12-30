const L=require('./lib.js');const {C,line,poly,circ,T,note,page,hero,render}=L;const fs=require('fs');
const OUT=(process.argv[2]||require('path').join(__dirname,'..','build'))+'/';require('fs').mkdirSync(OUT,{recursive:true});
// полоска удара
{const W=1080,H=480;let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`+page(W,H,24);
 const band=(p,c,w)=>`<path d="${L.wob(p,1)}" stroke="${C.INK}" stroke-width="${w+8}" fill="none" stroke-linecap="round"/><path d="${L.wob(p,1)}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
 s+=band([[560,430],[620,330],[700,300],[780,340],[860,300],[960,250]],C.RED,58);
 for(let k=0;k<9;k++){const x=600+k*40,y=355-k*9;s+=`<path d="M${x-8} ${y} Q${x} ${y-12} ${x+8} ${y}" stroke="${C.INK}" stroke-width="2.2" fill="none"/>`;}
 // клякса удара
 let b='';for(let i=0;i<=22;i++){const a=i/22*Math.PI*2;const r=46+(i%2?22:0)+L.j(8);b+=(i?'L':'M')+(760+Math.cos(a)*r).toFixed(1)+' '+(300+Math.sin(a)*r).toFixed(1);}
 s+=`<path d="${b}Z" fill="${C.RED}" stroke="${C.INK}" stroke-width="3" opacity="0.92"/>`;
 for(const [dx,dy,r] of [[90,-60,9],[110,20,6],[-80,-70,7],[60,80,5]])s+=circ(760+dx,300+dy,r,C.RED,C.INK,1.6);
 s+=hero(470,150,1.45,{tunic:C.RED,item:'sword'});
 s+=line([[600,110],[700,220]],C.INK,3,1.5)+line([[620,90],[730,200]],C.INK,2,1.5);
 s+=T(80,140,'Ратибор',{sc:1,size:48,col:C.RED})+T(80,196,'бьёт змея',{size:38});
 s+=T(80,300,'−1 240',{sc:1,size:72,col:C.INK});
 s+=note(80,350,'за беседу «Таверна у моста»',C.INK,24)+note(80,392,'зачёркнуто ещё одно слово',C.RED,24);
 render(s+'</svg>',OUT+'hit.png');}
// экран беседы
{const W=1080,H=2250;const b64=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64');
 const F='font-family="Alegreya"';const tx=(x,y,t,size=34,col='#222',w=400)=>`<text x="${x}" y="${y}" ${F} font-weight="${w}" font-size="${size}" fill="${col}">${t}</text>`;
 let s=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#edeef0"/>`;
 s+=`<rect width="${W}" height="150" fill="#ffffff"/><rect y="150" width="${W}" height="2" fill="#d7d8db"/>`+tx(150,72,'Таверна у моста',38,'#222',700)+tx(150,116,'23 участника',28,'#818c99');
 s+=`<path d="M60 75 L85 50 M60 75 L85 100" stroke="#5b7fa6" stroke-width="6" stroke-linecap="round" fill="none"/>`;
 const av=(x,y,c,l)=>`<circle cx="${x}" cy="${y}" r="34" fill="${c}"/>`+`<text x="${x}" y="${y+12}" ${F} font-weight="700" font-size="34" fill="#fff" text-anchor="middle">${l}</text>`;
 const msg=(y,name,text,c,l)=>av(70,y+40,c,l)+`<rect x="125" y="${y}" width="${Math.max(text.length*17+60,name.length*17+60)}" height="100" rx="26" fill="#fff"/>`+tx(150,y+38,name,28,c,700)+tx(150,y+80,text,32);
 let y=190;
 s+=msg(y,'Лёха','Змей опять вылез, бьём?','#c0703f','Л');y+=130;
 // сообщение бота с карточкой
 s+=`<circle cx="70" cy="${y+40}" r="34" fill="${C.RED}"/>`+`<text x="70" y="${y+52}" ${F} font-weight="700" font-size="34" fill="${C.P}" text-anchor="middle">Э</text>`;
 const cw=780,ch=975;s+=`<rect x="125" y="${y}" width="${cw+20}" height="${ch+90}" rx="26" fill="#fff"/>`+tx(150,y+38,'Хроники Эльтара',28,C.RED,700);
 s+=`<image x="135" y="${y+60}" width="${cw}" height="${ch}" href="${b64(OUT+'eskiz-boss.png')}"/>`;
 y+=ch+100;
 const btn=(x,y,w,t)=>`<rect x="${x}" y="${y}" width="${w}" height="76" rx="18" fill="#fff" stroke="#d7d8db" stroke-width="2"/>`+`<text x="${x+w/2}" y="${y+50}" ${F} font-weight="700" font-size="32" fill="#2a5885" text-anchor="middle">${t}</text>`;
 s+=btn(125,y,390,'Ударить змея')+btn(530,y,390,'Кто бьёт');y+=100;
 s+=`<rect x="${W-360}" y="${y}" width="320" height="86" rx="26" fill="#cce4ff"/>`+tx(W-330,y+56,'Ударить змея',32);y+=110;
 s+=`<circle cx="70" cy="${y+40}" r="34" fill="${C.RED}"/>`+`<text x="70" y="${y+52}" ${F} font-weight="700" font-size="34" fill="${C.P}" text-anchor="middle">Э</text>`;
 const hw=780,hh=347;s+=`<rect x="125" y="${y}" width="${hw+20}" height="${hh+20}" rx="26" fill="#fff"/><image x="135" y="${y+10}" width="${hw}" height="${hh}" href="${b64(OUT+'hit.png')}"/>`;
 s+=`<rect y="${H-120}" width="${W}" height="120" fill="#fff"/><rect x="40" y="${H-95}" width="${W-80}" height="70" rx="35" fill="#f2f3f5"/>`+tx(80,H-48,'Сообщение',32,'#99a2ad');
 s+=`<text x="${W-50}" y="${H-150}" ${F} font-weight="700" font-size="24" fill="#99a2ad" text-anchor="end" >кадр 1 · макет экрана беседы, не настоящий интерфейс</text>`;
 render(s+'</svg>',OUT+'kadr-1-boy-v-besede.png');}
console.log('ok');
