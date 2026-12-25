# короткие клипы 9:16 из того же материала: python3 klipy.py <имя> [k]
import sys; which=sys.argv[1]; proba=len(sys.argv)>2; sys.argv=['x','9x16']
src=open('kino.py').read(); exec(src[:src.index("CL=[(")])
exec(src[src.index("rng=np.random"):src.index("yy,xx=np.mgrid")])
G=P+'gl-'; M=P+'mr-'; TY=.66
def pet(k): return (G+f'p-{k}.webp',(.5,0))
Z=lambda i:(G+f'zem{i}.webp',(.5,.3))
END=('Напишите «Начать»',('БОТ ДЛЯ БЕСЕД',58))
KL={
'klassy':dict(hook=[('Кем станете',120),('вы?',190)],fon='key',step=1.0,top='8 классов',mood='boi',btn='Напишите «Начать»',sc=[(G+k+'-tel.webp',(.5,0),n,t) for k,n,t in[
 ('warrior','Воин','много здоровья и брони'),('mage','Маг','огненный шар сквозь броню'),('ranger','Следопыт','две стрелы подряд'),('paladin','Паладин','сам себя лечит'),('rogue','Разбойник','уклоняется лучше всех'),('necro','Некромант','забирает чужое здоровье'),('druid','Друид','враг бьёт слабее'),('berserk','Берсерк','чем больше ран, тем сильнее')]]),
'bossy':dict(hook=[('Кого боится',120),('Эльтар',176)],fon='key',step=1.5,top=None,mood='boi',btn='Напишите «Начать»',sc=[
 (M+'wb-colossus.webp',(.5,.2),'Колосс','каждый шаг рушит деревню'),(M+'wb-hive.webp',(.5,.2),'Королева Роя','её рой затмевает солнце'),(M+'wb-frost.webp',(.62,.2),'Морозный Змей','за ним реки встают льдом'),(M+'wb-lich.webp',(.5,0),'Королева-Лич','мёртвые зовут её госпожой'),(G+'wb-moon.webp',(.72,.2),'Пожиратель Луны','хочет погасить ночное небо')]),
'pitomtsy':dict(hook=[('Кого возьмёте',112),('с собой?',150)],fon=G+'p-fox.webp',step=1.25,top=None,mood='tiho',btn='Напишите «Начать»',sc=[
 (*pet('wolf'),'Волчонок','прибавит здоровья'),(*pet('owl'),'Сова','точнее удары в бою'),(*pet('cat'),'Рыжий кот','приходит на десятую рыбу'),(*pet('sala'),'Саламандра','добавит силы атаке'),(*pet('porter'),'Гоблин','больше золота из походов'),(*pet('drake'),'Дракончик','лучшим в бою с боссом')]),
'zemli':dict(hook=[('10 земель',150),('Эльтара',150)],fon=G+'zem3.webp',step=.9,top=None,mood='boi',btn='Напишите «Начать»',sc=[(*Z(i+1),n,t) for i,(n,t) in enumerate([
 ('Лес','он шепчет, не отвечайте'),('Пещеры','под ногами звенят чужие ложки'),('Руины','город Тысячи Окон'),('Пустоши','с неба идёт тёплый пепел'),('Чертог Бездны','лестница длиннее горы'),('Ледяной хребет','великаны спят, тише'),('Затонувший город','внизу бьёт колокол'),('Цитадель','не смотрите вниз'),('Пределы Времени','часы лучше не сверять'),('Изнанка мира','ни верха, ни дна')])]),
'besedy':dict(hook=[('В беседе',150),('тихо?',170)],fon=G+'tavern.webp',step=1.7,top=None,mood='boi',btn='Добавьте бота в беседу',sc=[
 (M+'wb-colossus.webp',(.5,.2),'Набег','бьют все, герой не нужен'),(P+'koster-telefon.webp',(.5,.5),'РП-действия','больше 800, от обнять до тапка'),(G+'tavern.webp',(.45,.5),'Игры','крокодил, викторина, города, тень'),(G+'home.webp',(.55,.4),'Браки','семьи, питомец беседы, награды'),(G+'guild.webp',(.45,.5),'Порядок','защита от спама и рекламы')]),
'saga':dict(hook=[('Он зажигал',112),('фонари',176)],fon=(G+'loc-14.webp',(.98,.5)),step=2.0,top=None,mood='tiho',btn='Напишите «сага»',sc=[
 (G+'loc-14.webp',(.27,.5),'Он пропал','и никто этого не заметил'),(G+'loc-14.webp',(.5,.5),'43 фонаря','ни один не горит'),(G+'loc-14.webp',(.8,.5),'Помните вы','больше никто'),(G+'zem3.webp',(.5,.3),'11 концовок','и ни одного боя')]),
}
q=KL[which]; H0=1.8; E0=2.6; ns=len(q['sc']); st=q['step']; DUR=round(H0+ns*st+E0,2); NF=int(DUR*FPS)
def fit(t):
    m=W*.87+140*U; return t if t.width<=m else t.resize((int(m),int(t.height*m/t.width)),1)
B={'end':key()}; f=q['fon']; B['hook']=B['end'] if f=='key' else plate(*(f if isinstance(f,tuple) else (f,(.5,0))),.70)
T={'hook':fit(zoloto(q['hook'])),'logo':zoloto([('ХРОНИКИ',84),('ЭЛЬТАРА',176)],END[1]),'btn':knopka(q['btn'])}
if q['top']: T['top']=zoloto([(q['top'],110)])
for i,(p,fo,n,t) in enumerate(q['sc']): B[i]=plate(p,fo,.74); T[i]=fit(zoloto([(n,170 if len(n)<9 else 136)],(t,54)))
SC=[(0,H0,'hook')]+[(H0+i*st,H0+(i+1)*st,i) for i in range(ns)]+[(H0+ns*st,DUR,'end')]
yy,xx=np.mgrid[:H,:W]; vig=1-.42*np.clip(((xx/W-.5)**2+(yy/H-.5)**2)*2.0,0,1); dk=1-.66*np.clip((yy/H-(TY-.2))/.16,0,1); fin=1-.8*np.clip((yy/H-.43)/.16,0,1); VD=(vig*dk)[...,None].astype('float32'); VF=(vig*fin)[...,None].astype('float32'); del yy,xx,vig,dk,fin
soft=q['mood']=='tiho'
def frame(i):
    t=i/FPS; n=next((j for j,s in enumerate(SC) if t<s[1]-1e-6),len(SC)-1); a,b,k=SC[n]; u=(t-a)/(b-a); lt=t-a; img=B[k]; PW,PH=img.size; last=k=='end'
    z=1.10-.09*(1-(1-u)**3) if last else 1.0+.11*(u if n%2 else 1-u); dx=0 if last else .022*(1 if n%2 else -1)*(u-.5); sh=(.002 if soft else .014 if which in('bossy','besedy') else .009)*math.exp(-lt*7); dx+=sh*math.sin(t*71); dy=sh*math.cos(t*83)
    w,h=PW/z,PH/z; x=min(max(0,(PW-w)*.5+dx*PW),PW-w); y=min(max(0,(PH-h)*.4+dy*PH),PH-h)
    ar=np.asarray(img.resize((W,H),Image.BICUBIC,box=(x,y,x+w,y+h)),dtype='float32')*(VF if last else VD); sparks(ar,t,soft)
    fl=(.25 if soft else .6)*math.exp(-lt*12) if n else 0
    if fl>.01: ar+=(np.array([255,236,205],'float32')-ar)*fl
    if t<.2: ar*=.35+.65*t/.2
    if t>DUR-.25: ar*=max(0,(DUR-t)/.25)
    im=Image.fromarray(np.clip(ar,0,255).astype('uint8'))
    if last:
        s,al=pop(lt-.05,.35); put(im,T['logo'],.5,.64,s,al); s,al=pop(lt-.6,.3); put(im,T['btn'],.5,.765,s*(1+.025*math.sin((lt-.6)*10)),al)
    else:
        s,al=pop(lt-(.12 if n==0 else 0),.3 if soft else .18); put(im,T[k],.5,TY,s,al)
        if n and 'top' in T: s,al=pop(t-H0); put(im,T['top'],.5,.15,s*.8,al)
    return im.tobytes()
def zvuk():
    s=open('zvuk.py').read(); g={}; s=s.replace('D=15.0',f'D={DUR}'); exec(s[:s.index("A=[(110")],g); add,boom,tak,whoosh,pad,bell,R=[g[x] for x in('add','boom','tak','whoosh','pad','bell','R')]
    A=[(110,130.8,164.8),(87.3,110,130.8),(130.8,164.8,196),(98,123.5,146.8)]; cu=[s[0] for s in SC]; sg=[0,H0]; 
    while sg[-1]+2.4<cu[-1]: sg.append(sg[-1]+max(st,2*st if st<1.3 else st))
    sg=[x for x in sg if x<cu[-1]-.3]+[cu[-1],DUR]
    for i,(a,b) in enumerate(zip(sg,sg[1:])):
        ch=A[0] if a==cu[-1] else A[i%4]; add(a,pad(ch,b-a+.2),.17,-.15); add(a,pad([ch[0]/2],b-a+.2),.12 if soft else .22,.1)
        if soft: add(a,pad([x*2 for x in ch],b-a+.2),.07,.2)
    pt=st/2 if st<1.3 else st/4
    if soft:
        nn=[440,523.3,659.3,523.3,349.2,440,523.3,440,523.3,659.3,784,659.3,392,493.9,587.3,493.9]; t=0; i=0
        while t<cu[-1]: add(t,bell(nn[i%16],2),.17,(-1)**i*.35); i+=1; t+=pt
        for c in cu: add(c,boom(44,1.4),.35)
    else:
        for c in cu: add(c,boom(44,1.6),.95)
        t=H0; i=0
        while t<cu[-1]-.01: add(t,boom(62 if i%2 else 54,.6),.5 if i%2==0 else .34,(-1)**i*.2); add(t+pt/2,tak(),.17,(-1)**i*.4); i+=1; t+=pt
        for i in range(5): add(cu[-1]-.45+i*.09,boom(80,.3),.2+.08*i)
    for c in cu[1:]: add(c-.5,whoosh(),.12 if soft else .26)
    for i,f in enumerate([880,1046.5,1318.5,1760]): add(cu[-1]+.05+i*.16,bell(f,2.2),.1,(-1)**i*.4)
    exec(s[s.index("# эхо зала"):].replace('m.wav',f'm_{which}.wav'),g)
if proba:
    r=[Image.frombytes('RGB',(W,H),frame(int((a+min(1.2,(b-a)*.6))*FPS))).resize((270,480),1) for a,b,_ in SC]; o=Image.new('RGB',(276*len(r),480)); [o.paste(x,(j*276,0)) for j,x in enumerate(r)]; o.save(f'p_{which}.png'); sys.exit()
zvuk(); p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','30','-i','-','-i',f'm_{which}.wav','-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-shortest','-movflags','+faststart',f'klip-{which}.mp4'],stdin=subprocess.PIPE)
with Pool(4) as pl:
    for f in pl.imap(frame,range(NF),chunksize=4): p.stdin.write(f)
p.stdin.close(); print(which,DUR,p.wait())
