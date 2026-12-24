"""Текст страницы «Начало» из text.md: razdely() зовёт sait.py. Отдельно запускается только запись для стены ВК:
    python3 docs/gaid/statya/page.py --post <файл.txt>"""
import re,html,os,sys
H=os.path.dirname(os.path.abspath(__file__))+'/'
U='https://eltar.gitverse.site/'
def inl(s):
    s=re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',html.escape(s,quote=False))
    s=s.replace('«Книга Летописца», там их больше и работает поиск: eltar.gitverse.site','<a href="kniga.html">«Книга Летописца»</a>, там их больше и работает поиск.')
    return s.replace(': vk.me/eltarhroniks','.')
def razdely():
    """-> (вступление, [(заголовок, [(подзаголовок, html, пункты нумерованного списка)])]): раздел номер k это якорь #rk"""
    R=[]; lead=''; mode=None
    def kus(x): R[-1][1][-1][1].append(x)
    def close():
        nonlocal mode
        if mode=='ul': kus('</ul>')
        mode=None
    for l in open(H+'text.md',encoding='utf-8').read().split('\n'):
        if not l.strip(): close(); continue
        if m:=re.match(r'\d\. (.*)',l): R[-1][1][-1][2].append(inl(m[1])); continue
        if l.startswith('- '):
            if mode!='ul': kus('<ul class="l">'); mode='ul'
            kus(f'<li>{inl(l[2:])}</li>'); continue
        close()
        if l.startswith('## '): R.append((l[3:],[('',[],[])]))
        elif l.startswith('### '): R[-1][1].append((l[4:],[],[]))
        elif l.startswith(('# ','!')): continue
        elif l.startswith('> '): kus(f'<blockquote>{inl(l[2:])}</blockquote>')
        elif not R: lead=inl(l)
        else: kus(f'<p>{inl(l)}</p>')
    close(); return lead,[(t,[(h,''.join(k),o) for h,k,o in ks]) for t,ks in R]
if __name__=='__main__':
    if sys.argv[1:2]!=['--post'] or len(sys.argv)!=3: sys.exit(__doc__)
    title=next(l[2:] for l in open(H+'text.md',encoding='utf-8') if l.startswith('# ')).strip()
    # запись для стены
    t=[];cap=None
    for l in open(H+'text.md').read().split('\n'):
        if l.startswith('# ') or l.startswith('!') or 'рп 18' in l: continue
        l=l.replace('**','')
        if l.startswith('## '): l='\n📜 '+l[3:].upper()
        elif l.startswith('### '): l='▫ '+l[4:]
        elif l.startswith('> '): l='❗ '+l[2:]
        elif l.startswith('- '): l=re.sub(r'^- ','• ',l) if not re.match(r'- [^\w«+]',l) else l[2:]
        t.append(l)
    t=re.sub(r'\n{3,}','\n\n','\n'.join(t)).strip()
    t=t.replace('Это одна страничка','Это одна запись').replace(': eltar.gitverse.site',f': {U}').replace('vk.me/eltarhroniks','https://vk.me/eltarhroniks?ref=statya')
    t=title+'\n\n'+t.replace('ищите нужный заголовок.','ищите нужный заголовок. Отдельной страницей она тоже есть: '+U+'statya/index.html')
    open(sys.argv[2],'w').write(t); print(len(t)); print(t[:1500]); print('...'); print(t[-900:])
