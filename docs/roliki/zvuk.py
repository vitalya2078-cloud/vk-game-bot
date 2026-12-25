# своя музыка: барабаны, низкий гул, аккорды, свист на сменах кадров
import numpy as np, wave
R=48000; D=15.0; N=int(R*D); rng=np.random.default_rng(7); mix=np.zeros((N,2))
def add(t,s,g=1,pan=0):
    i=int(t*R); s=s[:max(0,N-i)]; mix[i:i+len(s),0]+=s*g*(1-max(0,pan)); mix[i:i+len(s),1]+=s*g*(1+min(0,pan))
def lp(x,c):  # мягкий срез частот через спектр
    f=np.fft.rfftfreq(len(x),1/R); return np.fft.irfft(np.fft.rfft(x)/(1+(f/c)**4)**.5,len(x))
def hp(x,c):
    f=np.fft.rfftfreq(len(x),1/R); f[0]=1e-6; return np.fft.irfft(np.fft.rfft(x)/(1+(c/f)**4)**.5,len(x))
def boom(f=52,l=1.1):
    t=np.arange(int(R*l))/R; ph=2*np.pi*np.cumsum(f*(1+1.6*np.exp(-t*28)))/R
    return np.sin(ph)*np.exp(-t*4.2)+lp(rng.normal(0,1,len(t)),900)*np.exp(-t*30)*1.4
def tak(l=.18): t=np.arange(int(R*l))/R; return hp(rng.normal(0,1,len(t)),1800)*np.exp(-t*38)
def whoosh(l=.5): t=np.linspace(0,1,int(R*l)); return hp(lp(rng.normal(0,1,len(t)),5000),500)*(t**3)*np.where(t>.93,(1-t)/.07,1)
def pad(fr,l):
    t=np.arange(int(R*l))/R; s=sum(np.sin(2*np.pi*f*k*d*t+rng.random()*6)/k**1.5 for f in fr for k in range(1,7) for d in(.997,1.003))
    e=np.minimum(1,t/.12)*np.minimum(1,(l-t)/.25); return s*np.clip(e,0,1)/len(fr)
def bell(f,l=1.6): t=np.arange(int(R*l))/R; return (np.sin(2*np.pi*f*t)+.5*np.sin(2*np.pi*f*2.76*t)*np.exp(-t*5))*np.exp(-t*3.2)
A=[(110,130.8,164.8),(87.3,110,130.8),(130.8,164.8,196),(98,123.5,146.8)]  # Am F C G
for t,l,c in[(0,2.5,0),(2.5,2,0),(4.5,2,1),(6.5,1.25,2),(7.75,1.25,3),(9,2,1),(11,1.5,3),(12.5,2.5,0)]:
    ch=A[c]; q=.13 if t<2.5 else .19; add(t,pad(ch,l+.2),q,-.15); add(t,pad([ch[0]/2],l+.2),q*1.2,.1)
    if t>=6.5: add(t,pad([x*2 for x in ch],l+.2),q*.45,.2)
for t in(0,2.5,6.5,7.33,8.17,9,11,12.5): add(t,boom(44,1.8),.95)
for i in range(8): add(2.5+i*.5,boom(62,.7),.62,(-1)**i*.2); add(2.75+i*.5,tak(),.2,(-1)**i*.4)
for i in range(24): add(6.5+i*.25,boom(70 if i%4 else 55,.45),.36 if i%2 else .5,(-1)**i*.25)
for i in range(48): add(6.5+i*.125,tak(.08),.07+.05*(i%4==0),(-1)**i*.5)
for i in range(6): add(12.0+i*.083,boom(80,.3),.2+.08*i)
for t in(2.5,6.5,9,11,12.5): add(t-.5,whoosh(),.3)
for i,f in enumerate([440,523.3,659.3,880,784,659.3]): add(3+i*.5,bell(f),.07,(-1)**i*.4)
for i,f in enumerate([880,1046.5,1318.5,1760]): add(12.55+i*.16,bell(f,2.2),.1,(-1)**i*.4)
# эхо зала
for d,g in((.09,.22),(.17,.16),(.29,.11),(.43,.07)):
    k=int(d*R); mix[k:]+=mix[:-k][:,::-1]*g
mix[-int(R*.7):]*=np.linspace(1,0,int(R*.7))[:,None]**1.5
mix=np.tanh(mix/np.abs(mix).max()*2.0); mix=mix/np.abs(mix).max()*.89
w=wave.open('/tmp/claude-0/s/377766152836/scratchpad/rolik/m.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((mix*32767).astype('<i2').tobytes()); w.close()
