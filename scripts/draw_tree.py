# Ёлка беседы: пять нарядов. python3 draw.py <папка>
import sys, random, math
from PIL import Image, ImageDraw, ImageFilter
S=2; W,H=1300,800
def draw(st):
    r=random.Random(5)
    im=Image.new("RGB",(W*S,H*S))
    d=ImageDraw.Draw(im)
    for y in range(H*S):
        k=y/(H*S); d.line([(0,y),(W*S,y)],fill=(int(22+50*k),int(30+62*k),int(74+82*k)))
    def e(x,y,a,c,o=None,w=0): d.ellipse([(x-a)*S,(y-a)*S,(x+a)*S,(y+a)*S],fill=c,outline=o,width=w*S)
    def poly(p,c): d.polygon([(x*S,y*S) for x,y in p],fill=c)
    for _ in range(90): e(r.randint(0,W),r.randint(0,430),r.choice([1,1.5,2.5]),(235,240,255))
    e(1090,130,62,(255,244,205)); e(1112,115,54,(33,42,90))
    # холмы и домики
    d.ellipse([-300*S,560*S,700*S,1100*S],fill=(170,192,230)); d.ellipse([560*S,540*S,1700*S,1150*S],fill=(186,206,240))
    for hx,hy,c in [(170,520,(150,84,70)),(1130,505,(92,104,150)),(1010,540,(140,110,72))]:
        poly([(hx-62,hy),(hx+62,hy),(hx+62,hy+90),(hx-62,hy+90)],c); poly([(hx-84,hy+6),(hx,hy-70),(hx+84,hy+6)],(240,246,255))
        for k in (-26,26): d.rounded_rectangle([(hx+k-15)*S,(hy+26)*S,(hx+k+15)*S,(hy+60)*S],5*S,fill=(255,214,110))
    d.ellipse([-200*S,640*S,1500*S,1200*S],fill=(238,245,255))
    glow=Image.new("RGB",im.size)
    if st:
        g=ImageDraw.Draw(glow); q=26+st*14; g.ellipse([(650-380)*S,60*S,(650+380)*S,760*S],fill=(q*2,int(q*1.5),q//2))
        glow=glow.filter(ImageFilter.GaussianBlur(120*S//2))
        from PIL import ImageChops
        im=ImageChops.add(im,glow); d=ImageDraw.Draw(im)
    cx=650
    d.rounded_rectangle([(cx-28)*S,640*S,(cx+28)*S,728*S],8*S,fill=(104,66,40))
    tiers=[(630,262,215),(520,222,190),(410,178,168),(306,130,146)]
    for i,(by,hw,h) in enumerate(tiers):
        top=by-h; c=[(24,104,74),(30,120,84),(38,136,94),(48,152,104)][i]
        pts=[(cx,top)]; n=9
        pts+=[(cx+hw,by)]
        for k in range(n):
            x0=cx+hw-2*hw*k/n; x1=cx+hw-2*hw*(k+1)/n
            pts+=[((x0+x1)/2,by+26),(x1,by)]
        poly(pts,tuple(int(v*.72) for v in c)); poly([(x-0 if abs(x-cx)<1 else cx+(x-cx)*.93,y-9) for x,y in pts],c)
        if st<4 or True:
            poly([(cx,top),(cx+hw*.24,top+h*.24),(cx+hw*.08,top+h*.2),(cx-hw*.05,top+h*.27),(cx-hw*.24,top+h*.24)],(240,248,255))
    cols=[(232,66,72),(255,196,60),(76,152,240),(206,96,220),(255,132,60),(120,224,190)]
    if st>=1:  # гирлянды
        for i,(by,hw,h) in enumerate(tiers):
            if st==1 and i%2: continue
            w=hw*.74; y0=by-h*.38
            for k in range(41):
                t=k/40; x=cx-w+2*w*t*1; y=y0+math.sin(math.pi*t)*46-abs(t-.5)*-10
                if abs(x-cx)>hw*(y-(by-h))/h*.93: continue
                if k%4==0:
                    e(x,y,13,tuple(min(255,int(v*.6+60)) for v in cols[(k//4+i)%6])); e(x,y,8,(255,250,215))
                else: e(x,y,2,(250,214,120))
    n=[0,5,15,28,42][st]; got=[]; r=random.Random(11); tries=0
    while len(got)<n and tries<9000:
        tries+=1; by,hw,h=tiers[r.randint(0,3)]; y=r.uniform(by-h*.6,by-6); m=hw*(y-(by-h))/h*.86; x=cx+r.uniform(-m,m)
        if any((x-a)**2+(y-b)**2<44**2 for a,b in got): continue
        got.append((x,y)); a=r.randint(13,19); c=cols[len(got)%6]
        d.rectangle([(x-4)*S,(y-a-7)*S,(x+4)*S,(y-a+2)*S],fill=(236,200,110)); e(x,y,a,tuple(int(v*.72) for v in c)); e(x-1.5,y-1.5,a-2.5,c); e(x-a*.35,y-a*.4,a*.24,(255,255,255))
    def star(x,y,R,c): poly([(x+(R if k%2==0 else R*.45)*math.sin(math.pi*k/5),y-(R if k%2==0 else R*.45)*math.cos(math.pi*k/5)) for k in range(10)],c)
    if st>=2: star(cx,160,[0,0,42,52,62][st],(196,130,20)); star(cx,160,[0,0,35,44,53][st],(255,214,84))
    gifts=[(-250,92,74),(210,104,84),(-150,70,58),(330,72,62),(-350,76,66),(120,62,52)][:[0,1,2,4,6][st]]
    for k,(gx,gw,gh) in enumerate(gifts):
        x=cx+gx; y=744+(k%2)*14; c=cols[(k*2+k//3)%6]; q=cols[(k*2+k//3+2)%6]
        d.rounded_rectangle([(x-gw/2)*S,(y-gh)*S,(x+gw/2)*S,y*S],6*S,fill=c); d.rectangle([(x-7)*S,(y-gh)*S,(x+7)*S,y*S],fill=q)
        e(x-13,y-gh-7,12,q); e(x+13,y-gh-7,12,q); e(x,y-gh-3,7,tuple(int(v*.7) for v in q))
    r=random.Random(9)
    for _ in range(130): e(r.randint(0,W),r.randint(0,H),r.choice([2,3,4,5]),(255,255,255))
    return im.resize((W,H),Image.LANCZOS)
out=sys.argv[1]
for i in range(5): draw(i).save(f"{out}/tree_{i}.jpg",quality=88)
