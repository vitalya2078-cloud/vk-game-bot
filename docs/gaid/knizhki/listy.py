"""Страницы книжек картинками для читалки: str/<книжка>/<номер>.webp и str/<книжка>.json (главы и ссылки).
Так первая страница открывается сразу: сервер сайта не даёт хранить файлы, и pdf.js пришлось бы качать каждый раз.
python3 listy.py [книжка ...]  Запускать после sobrat.py. chitat/<книжка>.pdf, если есть, важнее: это вид для экрана"""
import hashlib,json,os,shutil,sys,pymupdf
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__))+'/'; SH=1000
def otkuda(f): c=H+f'chitat/{f}.pdf'; return c if os.path.exists(c) else H+f+'.pdf'
def otpechatok(f): return hashlib.sha256(open(otkuda(f),'rb').read()).hexdigest()[:16]
def pustaya(p): return not p.get_text().strip() and not p.get_image_info() and not p.get_drawings()
def list_(a):
    f,i=a; p=pymupdf.open(otkuda(f))[i]
    if pustaya(p): return i+1
    k=SH/p.rect.width; x=p.get_pixmap(matrix=pymupdf.Matrix(k,k),alpha=False)
    Image.frombytes('RGB',(x.width,x.height),x.samples).save(H+f'str/{f}/{i+1}.webp',quality=62,method=5)
def knizhka(f,ex):
    d=pymupdf.open(otkuda(f)); shutil.rmtree(H+f'str/{f}',ignore_errors=True); os.makedirs(H+f'str/{f}')
    pust=[n for n in ex.map(list_,[(f,i) for i in range(len(d))]) if n]
    s={}
    for p in d:
        w,h=p.rect.width,p.rect.height; m=p.rect; l=[]
        for x in p.get_links():
            r=x['from']&p.rect; kuda=x.get('uri') if x['kind']==2 else x['page']+1 if x['kind'] in(1,4) and x.get('page',-1)>=0 else None
            if kuda and not r.is_empty: l.append([round(v,1) for v in (r.x0/w*100,r.y0/h*100,r.width/w*100,r.height/h*100)]+[kuda])
        if l: s[p.number+1]=l
    g=[[l,t,n] for l,t,n in d.get_toc() if l<=2 and n>0]
    v=lambda p: round(p.rect.height/p.rect.width*100,2)
    json.dump(dict(pdf=otpechatok(f),n=len(d),v1=v(d[0]),v=v(d[2]),pust=pust,g=g,s=s),open(H+f'str/{f}.json','w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
    b=sum(os.path.getsize(H+f'str/{f}/{x}') for x in os.listdir(H+f'str/{f}')); print(f,len(d),'пустые',pust,'глав',len(g),'ссылок',sum(map(len,s.values())),round(b/1e6,1),'МБ',{v(p) for p in d})
if __name__=='__main__':
    with ProcessPoolExecutor() as ex:
        for f in sys.argv[1:] or json.load(open(H+'polka.json')): knizhka(f,ex)
