import re
B='https://borubfgvjhntepnijxxo.supabase.co/storage/v1/object/public/eltar-media/gaid/'
s=open('ustanovka.html').read()
u=lambda n:f'{B}{int(n):02d}.jpg'
s=re.sub(r'<p data-m hidden>\[картинка (\d+)\]</p>',lambda m:f'<p data-m hidden>{u(m[1])}</p>',s)
s=re.sub(r'<a download="[^"]*" href="data:[^"]*">Скачать картинку (\d+)</a>',lambda m:f'<button class="c" data-u="{u(m[1])}">Копировать ссылку на картинку {m[1]}</button>',s)
s=s.replace('<title>Гайд: Летописец в беседе</title>','<title>Гайд для статьи ВК</title><meta name="claude:search" content="Готовый текст гайда по установке и настройке бота Летописец в беседе ВКонтакте. Кнопки копируют заголовок, статью с картинками, статью со ссылками на картинки и каждую ссылку отдельно.">')
s=s.replace('</style>','.c{margin:8px 0;padding:12px 14px;border:0;border-radius:8px;background:#e3ebf5;color:#1f4a73;font:600 15px system-ui}</style>',1)
s=s.replace('<button id="a">2. Копировать статью</button>','<button id="i">2. Статья с картинками</button><button id="a">Запасной: со ссылками</button>')
s=s.replace('</script>','''
document.querySelector('#i').onclick=e=>{const c=document.querySelector('#t').cloneNode(true);c.querySelectorAll('[data-x]').forEach(x=>x.remove());c.querySelectorAll('[data-m]').forEach(x=>{const i=document.createElement('img');i.src=x.textContent;x.replaceWith(i)});put(e.target,c.innerHTML,c.textContent)};
document.querySelectorAll('.c').forEach(b=>b.onclick=()=>put(b,'<p>'+b.dataset.u+'</p>',b.dataset.u))
</script>''',1)
# запасной способ копирования не должен красть картинки из-за кадра
open('telefon.html','w').write(s)
n=0;out=[]
for l in open('text.md').read().split('\n'):
    if l.startswith('!'): n+=1;out+=['',u(n),'']
    else: out.append(re.sub(r'\*\*(.+?)\*\*',r'\1',re.sub(r'^- ','• ',re.sub(r'^#+ ','',re.sub(r'^> ','❗ ',l)))))
open('statya-gotovaya.txt','w').write(re.sub(r'\n{3,}','\n\n','\n'.join(out)).strip()+'\n'); print(n)
