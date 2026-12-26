"""Сборка всего сайта eltar.gitverse.site одной командой:
    python3 docs/gaid/build.py <папка>
Нужны Python 3.10+ и Pillow (pip install -r docs/gaid/requirements.txt). Всё остальное лежит в репозитории.
Папка должна быть новой, пустой или прошлой сборкой: её содержимое заменяется целиком. Выкладка - vykladka.sh."""
import os,re,shutil,subprocess,sys,tempfile
H=os.path.dirname(os.path.abspath(__file__))
if len(sys.argv)!=2: sys.exit(__doc__)
try: import PIL
except ImportError: sys.exit('Нет Pillow: pip install -r docs/gaid/requirements.txt')
O=os.path.abspath(sys.argv[1])
if os.path.isdir(O) and os.listdir(O):
    if os.path.exists(O+'/.git'): sys.exit(f'{O}: это репозиторий. Собирайте в отдельную папку, в репозиторий кладёт vykladka.sh')
    if not all(os.path.exists(f'{O}/{f}') for f in('index.html','404.html','.nojekyll')): sys.exit(f'{O}: папка не пустая и не похожа на прошлую сборку, не трогаю')

def run(f,*a): subprocess.run([sys.executable,'-B',f'{H}/{f}',*a],check=True)
# чего в отданных файлах быть не должно: пути машины, старый адрес, ключи
LISHNEE=re.compile(rb'/tmp/|/home/|/root/|/Users/|scratchpad|file://|github\.io|vk1\.a\.|sb_secret_|service_role|eyJ[\w-]{15,}\.|-----BEGIN|(?:api[_-]?key|access_token|password)["\']?\s*[:=]\s*["\'][\w.-]{8,}',re.I)
with tempfile.TemporaryDirectory() as T:
    D=T+'/sait'; os.makedirs(D); run('site.py',D); run('sait.py',D)
    files=sorted(os.path.relpath(os.path.join(r,f),D) for r,_,fs in os.walk(D) for f in fs)
    text={f:open(f'{D}/{f}','rb').read() for f in files if f.endswith(('.html','.js','.css','.md','.txt','.json','.svg'))}
    bad=[f'{f}: {m[0][:60].decode(errors="replace")}' for f,b in text.items() for m in [LISHNEE.search(b.replace(b'file://',b'') if f.startswith('pdfjs/') else b)] if m]  # pdf.js сама упоминает file://
    if bad: sys.exit('В собранных файлах лишнее:\n'+'\n'.join(bad))
    # картинка, на которую не ссылается ни одна страница, на сайт не едет. Кроме обложки статьи: на неё ведут старые посты
    vse=b''.join(text.values())
    for f in files:
        if f.startswith(('img/','statya/')) and f.endswith(('.webp','.jpg','.png')) and f.encode() not in vse and f!='statya/oblozhka.jpg': os.remove(f'{D}/{f}'); print('не нужна, убрана:',f)
    os.makedirs(O,exist_ok=True)
    for f in os.listdir(O): shutil.rmtree(f'{O}/{f}') if os.path.isdir(f'{O}/{f}') and not os.path.islink(f'{O}/{f}') else os.remove(f'{O}/{f}')
    shutil.copytree(D,O,dirs_exist_ok=True)
print('Готово:',O)
