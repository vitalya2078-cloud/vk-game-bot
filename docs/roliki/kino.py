import sys,subprocess,numpy as np,math
from multiprocessing import Pool
from PIL import Image,ImageDraw,ImageFont,ImageFilter,ImageChops
FMT={'9x16':(1080,1920),'4x5':(1080,1350),'1x1':(1080,1080),'16x9':(1920,1080)}
name=sys.argv[1]; W,H=FMT[name]; FPS=30; DUR=15; NF=FPS*DUR
S='/tmp/claude-0/s/377766152836/scratchpad/'; P='/home/user/vk-game-bot/docs/gaid/risunki/'; FT='/home/user/vk-game-bot/assets/fonts/'
wide=W>H; tall=H/W>1.5; U=min(W,H)/1080
KEY='/home/user/vk-game-bot/docs/roliki/geroy.jpg'
def ramp(n,a,b): return np.clip((np.arange(n)-a)/(b-a),0,1)
def plate(path,focus=(.5,.5),share=None):
    """кадр с запасом 12% под движение камеры: рисунок крупно, края уходят в размытую копию"""
    m=Image.open(path).convert('RGB'); w,h=m.size; Z=1.12; PW,PH=int(W*Z)//2*2,int(H*Z)//2*2
    s=max(PW/w,PH/h); b=m.resize((math.ceil(w*s),math.ceil(h*s)),1); x,y=(b.width-PW)//2,(b.height-PH)//2
    b=b.crop((x,y,x+PW,y+PH)).resize((PW//8,PH//8),1).filter(ImageFilter.GaussianBlur(8)).resize((PW,PH),Image.BICUBIC).point(lambda v:int(v*.5))
    if share: s=max(PW/w,PH*share/h)
    f=m.resize((math.ceil(w*s),math.ceil(h*s)),Image.LANCZOS).filter(ImageFilter.UnsharpMask(2,60,2))
    x=int(-(f.width-PW)*focus[0]); y=int(-(f.height-PH)*focus[1]) if f.height>=PH else int((PH-f.height)*(.36 if tall else .3))
    a=np.ones((f.height,f.width))
    if f.height<PH: a*=(ramp(f.height,0,f.height*.12)*ramp(f.height,0,f.height*.2)[::-1])[:,None]
    b.paste(f,(x,y),Image.fromarray((a*255).astype('uint8'))); return b
def key():
    m=Image.open(KEY).convert('RGB'); Z=1.12; PW,PH=int(W*Z)//2*2,int(H*Z)//2*2
    if wide:
        b=Image.open(P+'gl-otryad.webp').convert('RGB').crop((0,60,690,700)).resize((int(PW*.61),PH),1).filter(ImageFilter.GaussianBlur(4)).point(lambda v:int(v*.7))
        o=Image.new('RGB',(PW,PH),(10,8,34)); o.paste(b,(0,0)); f=m.resize((PH,PH),1); a=np.tile(ramp(PH,0,PH*.23),(PH,1)); o.paste(f,(PW-PH,0),Image.fromarray((a*255).astype('uint8'))); return o
    s=int(PW*1.08) if tall else max(PW,PH); f=m.resize((s,s),1)
    if s>=PH: return f.crop(((s-PW)//2,0,(s-PW)//2+PW,PH))
    o=Image.new('RGB',(PW,PH),(13,10,34)); y=int((PH-s)*(.32 if tall else .0)); a=ramp(s,0,s*.14 if y else -1)*ramp(s,0,s*.2)[::-1]
    o.paste(f,((PW-s)//2,y),Image.fromarray((np.tile(a[:,None],(1,s))*255).astype('uint8'))); return o
F=lambda n,s:ImageFont.truetype(FT+n,max(8,int(s)))
def zoloto(lines,sub=None):
    """lines: [(текст, кегль)], золото с тёмной обводкой и свечением; sub - светлая строка снизу"""
    k=U; pad=int(70*k); fs=[F('CormorantSC-Bold.ttf',s*k) for _,s in lines]; sp=[(14 if s<100 else 5)*k for _,s in lines]
    wd=[sum(f.getlength(c) for c in t)+q*(len(t)-1) for (t,_),f,q in zip(lines,fs,sp)]
    sf=F('Philosopher-Bold.ttf',(sub[1] if sub else 10)*k); sw=(sum(sf.getlength(c) for c in sub[0])+7*k*(len(sub[0])-1)) if sub else 0
    w=int(max(wd+[sw])+pad*2); h=int(sum(s*.86*k for _,s in lines)+(sub[1]*1.35*k if sub else 0)+pad*2)
    m=Image.new('L',(w,h)); d=ImageDraw.Draw(m); g=np.zeros((h,1,3)); y=pad
    st=np.array([0,.42,.54,.62,1]); col=np.array([(255,250,214),(255,205,96),(200,118,32),(255,190,80),(255,236,160)])
    for (t,s),f,q,ww in zip(lines,fs,sp,wd):
        y2=y+s*.70*k; x=(w-ww)/2
        for c in t: d.text((x,y2),c,font=f,fill=255,anchor='ls'); x+=f.getlength(c)+q
        r=np.arange(int(y-s*.1*k),min(h,int(y+s*.86*k))); r=r[r>=0]; tt=np.clip((r-(y+.06*s*k))/(s*.64*k),0,1)
        for c in range(3): g[r,0,c]=np.interp(tt,st,col[:,c])
        y+=s*.86*k
    n=Image.new('L',(w,h))
    if sub:
        d=ImageDraw.Draw(n); x=(w-sw)/2
        for c in sub[0]: d.text((x,y+sub[1]*.95*k),c,font=sf,fill=255,anchor='ls'); x+=sf.getlength(c)+7*k
    odd=lambda v:max(3,int(v)//2*2+1); o=Image.new('RGBA',(w,h))
    def lay(mask,c,al=1): 
        nonlocal o; l=Image.new('RGBA',(w,h),c+(0,)); l.putalpha(mask.point(lambda v:int(v*al))); o=Image.alpha_composite(o,l)
    al=ImageChops.lighter(m,n); fat=al.filter(ImageFilter.MaxFilter(odd(9*k)))
    lay(fat.filter(ImageFilter.GaussianBlur(24*k)),(6,4,18),.9); lay(fat.filter(ImageFilter.GaussianBlur(14*k)),(190,86,20),.4)
    lay(m.filter(ImageFilter.MaxFilter(odd(7*k))),(58,22,10)); lay(n.filter(ImageFilter.MaxFilter(odd(6*k))),(24,12,52))
    G=Image.fromarray(np.tile(g,(1,w,1)).astype('uint8')).convert('RGBA'); G.putalpha(m); o=Image.alpha_composite(o,G); lay(n,(242,234,255)); return o
def knopka(t):
    f=F('Philosopher-Bold.ttf',50*U); w=int(f.getlength(t)+110*U); h=int(104*U); p=int(30*U); o=Image.new('RGBA',(w+2*p,h+2*p))
    gl=Image.new('L',o.size); ImageDraw.Draw(gl).rounded_rectangle((p,p,p+w,p+h),h//2,fill=210); l=Image.new('RGBA',o.size,(255,150,40,0)); l.putalpha(gl.filter(ImageFilter.GaussianBlur(14*U))); o=Image.alpha_composite(o,l)
    m=Image.new('L',(w*2,h*2)); ImageDraw.Draw(m).rounded_rectangle((0,0,w*2-1,h*2-1),h,fill=255); m=m.resize((w,h),1)
    q=ramp(h,0,h)[:,None,None]; g=np.array([255,214,110])*(1-q)+np.array([232,136,36])*q; o.paste(Image.fromarray(np.tile(g,(1,w,1)).astype('uint8')),(p,p),m)
    ImageDraw.Draw(o).text((p+w/2,p+h/2),t,font=f,fill=(52,20,8),anchor='mm'); return o
CL=[('mage','Маг'),('warrior','Воин'),('paladin','Паладин'),('ranger','Следопыт'),('berserk','Берсерк'),('rogue','Разбойник'),('necro','Некромант'),('druid','Друид')]
B={'key':key()}
for k,_ in CL: B[k]=plate(P+(f'gl-{k}.webp' if wide else f'gl-{k}-tel.webp'),(.5,.0 if not wide else .12),.74 if tall else None)
fo={'colossus':(P+'gl-raid-colossus.webp',(.5,.2)),'moon':(P+'gl-wb-moon.webp',(.72,.2)),'lord':(P+'mr-boss-lord.webp',(.58,.0)),'drake':(P+'gl-p-drake.webp',(.5,.0)),'fox':(P+'gl-p-fox.webp',(.5,.0)),'home':(P+'gl-home.webp',(.55,.4)),'koster':(P+'koster-telefon.webp',(.5,.5))}
for k,(p,f) in fo.items(): B[k]=plate(p,f,.66 if tall else None)
B={k:v.convert('RGB') for k,v in B.items()}
T={'hook':zoloto([('Фэнтези РПГ',150)],('прямо в сообщениях',62)),'eight':zoloto([('8 классов',120)]),'boss':zoloto([('Огромные',120),('боссы',176)]),
 'pets':zoloto([('Питомцы',160)],('и свой дом',62)),'chat':zoloto([('Для бесед',150)],('игры, РП и порядок',62)),'logo':zoloto([('ХРОНИКИ',84),('ЭЛЬТАРА',176)],('БОТ ДЛЯ БЕСЕД',58)),'btn':knopka('Напишите «Начать»')}
for k,n in CL: T[k]=zoloto([(n,190 if len(n)<8 else 160)])
SC=[(0,2.5,'key')]+[(2.5+i*.5,3+i*.5,k) for i,(k,_) in enumerate(CL)]+[(6.5,7.33,'colossus'),(7.33,8.17,'moon'),(8.17,9,'lord'),(9,9.6,'drake'),(9.6,10.2,'fox'),(10.2,11,'home'),(11,12.5,'koster'),(12.5,15,'key')]
CX=.5; TY={'9x16':.70,'4x5':.80,'1x1':.80,'16x9':.80}[name]  # середина надписи
rng=np.random.default_rng(3); NP=90; pp=rng.random((NP,6))
def spr(r):
    n=int(r*8)|1; y,x=np.mgrid[:n,:n]-(n//2); d=np.hypot(x,y); return np.clip(np.exp(-(d/r)**2)+.35*np.exp(-(d/(r*2.2))**2)-.02,0,1)
SP=[spr(r*U) for r in(1.6,2.6,4,6.5)]
def sparks(a,t,cold):
    c=np.array([150,120,255] if cold else [255,150,50],float)
    for q in pp:
        z=q[2]; s=SP[int(z*3.99)]; v=.10+.22*z; y=(q[1]-t*v)%1.1-.05; x=q[0]+.03*math.sin(t*(1+q[3]*2)+q[4]*6); al=(.45+.55*math.sin(t*7*q[3]+q[5]*6)**2)
        n=s.shape[0]; X,Y=int(x*W)-n//2,int(y*H)-n//2; x0,y0,x1,y1=max(X,0),max(Y,0),min(X+n,W),min(Y+n,H)
        if x0<x1 and y0<y1: a[y0:y1,x0:x1]+=(s[y0-Y:y1-Y,x0-X:x1-X]*al)[...,None]*c
def put(im,t,cx,cy,sc,al):
    if al<=0: return
    if abs(sc-1)>.002: t=t.resize((max(1,int(t.width*sc)),max(1,int(t.height*sc))),Image.BILINEAR)
    m=t.getchannel('A'); m=m if al>=1 else m.point(lambda v:int(v*al)); im.paste(t.convert('RGB'),(int(cx*W-t.width/2),int(cy*H-t.height/2)),m)
def pop(t,d=.28):  # вылет надписи: крупно и быстро на место
    if t<0: return 1,0
    q=min(1,t/d); return 1+.55*(1-q)**3,min(1,q*1.8)
yy,xx=np.mgrid[:H,:W]; vig=1-.42*np.clip(((xx/W-.5)**2+(yy/H-.5)**2)*2.0,0,1); dark=1-.62*np.clip((yy/H-(TY-.2))/.16,0,1); del yy,xx
fin=1-.80*np.clip((np.arange(H)[:,None]/H-(TY-.27))/.16,0,1); VF=(vig*fin)[...,None].astype('float32'); V=vig[...,None].astype('float32'); VD=(vig*dark)[...,None].astype('float32'); 
cxl=np.linspace(0,1,W)[None,:]; VL=(vig*(1-.5*np.clip((.5-cxl)/.25,0,1)))[...,None].astype('float32')
def frame(i):
    t=i/FPS; n=next(j for j,s in enumerate(SC) if t<s[1]-1e-6); a,b,k=SC[n]; u=(t-a)/(b-a); lt=t-a; img=B[k]; PW,PH=img.size
    # камера: наезд, на боссах тряска
    if k=='key': z=(1.0+.10*u) if n==0 else 1.10-.09*(1-(1-u)**3); dx=dy=0
    else: z=1.0+.11*(u if n%2 else 1-u); dx=.02*(1 if n%2 else -1)*(u-.5); dy=0
    sh=(.016*math.exp(-lt*7) if k in('colossus','moon','lord') else .009*math.exp(-lt*9)); dx+=sh*math.sin(t*71); dy+=sh*math.cos(t*83)
    w,h=PW/1.0/z,PH/z; w=min(w,PW); h=min(h,PH); x=min(max(0,(PW-w)*.5+dx*PW),PW-w); y=min(max(0,(PH-h)*(.35 if k!='key' else .5)+dy*PH),PH-h)
    arr=np.asarray(img.resize((W,H),Image.BICUBIC,box=(x,y,x+w,y+h)),dtype='float32')
    last=n==len(SC)-1; ar=arr*((VL if last or n==0 else VD) if wide else VF if last else VD)
    sparks(ar,t,k in('moon','lord','necro','rogue'))
    fl=(.85 if n in(0,1,9,12,15,16) else .45)*math.exp(-lt*13) if i else 0
    if fl>.01: ar=ar+(np.array([255,236,205],'float32')-ar)*fl
    if t<.25: ar*=t/.25
    if t>14.75: ar*=max(0,(15-t)/.25)
    im=Image.fromarray(np.clip(ar,0,255).astype('uint8'))
    LX=.26 if wide else .5; ky=.47 if wide else TY
    if n==0: s,al=pop(t-.45); put(im,T['hook'],LX if wide else .5,ky,s*(.86 if wide else 1),al)
    elif t<6.5:
        s,al=pop(lt,.16); put(im,T[k],.5,TY,s,al); s,al=pop(t-2.5); put(im,T['eight'],.5,{'9x16':.15,'4x5':.09,'1x1':.1,'16x9':.1}[name],s*.8,al)
    elif t<9: s,al=pop(t-6.6); put(im,T['boss'],.5,TY,s*(1+.012*math.sin(t*40)*math.exp(-lt*5)),al)
    elif t<11: s,al=pop(t-9.05); put(im,T['pets'],.5,TY,s,al)
    elif t<12.5: s,al=pop(t-11.05); put(im,T['chat'],.5,TY,s,al)
    else:
        r=.92 if wide else 1; Y=.42 if wide else (.69 if tall else .70); s,al=pop(t-12.55,.35); put(im,T['logo'],LX if wide else .5,Y,s*r,al)
        s,al=pop(t-13.2,.3); put(im,T['btn'],LX if wide else .5,{'9x16':.81,'4x5':.885,'1x1':.915,'16x9':.66}[name],s*(1+.025*math.sin((t-13.2)*2*math.pi*1.6)),al)
    return im.tobytes()
if __name__=='__main__':
    if len(sys.argv)>2:
        ts=[1.6,2.8,5.3,6.9,7.7,8.7,9.4,10.8,11.8,14]; r=[Image.frombytes('RGB',(W,H),frame(int(t*FPS))).resize((int(W*420/H),420),1) for t in ts]
        o=Image.new('RGB',(sum(x.width+6 for x in r[:5]),850)); 
        for j,x in enumerate(r): o.paste(x,(j%5*(x.width+6),j//5*425))
        o.save(f'k_{name}.png'); sys.exit()
    p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-i','m.wav','-c:v','libx264','-preset','medium','-crf','19','-pix_fmt','yuv420p','-profile:v','high','-c:a','aac','-b:a','192k','-shortest','-movflags','+faststart',f'eltar-{name}.mp4'],stdin=subprocess.PIPE)
    with Pool(4) as q:
        for f in q.imap(frame,range(NF),chunksize=4): p.stdin.write(f)
    p.stdin.close(); print(name,p.wait())
