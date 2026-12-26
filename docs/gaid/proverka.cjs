#!/usr/bin/env node
/* Проверка собранного сайта «Хроники Эльтара».
   Запуск:  node check.cjs <папка сайта> [--texts <папка с 1-igra.txt, 2-beseda.txt, 3-admin.txt, novosti.md, slova.json>] [--strict]
   Выход:   0 - ошибок нет, 1 - есть ошибки, 2 - сама проверка не запустилась. --strict: предупреждения тоже считаются ошибками.
   Сеть:    всё, кроме локального сервера, подменяется. На живой сервер бота не уходит ни одного запроса.

   ДОГОВОРЁННОСТЬ data-qa (классы вёрстки скрипт не знает, ставьте эти атрибуты):
     nav          <nav aria-label> главного меню, на всех страницах сайта; текущий пункт с aria-current="page"
     cta-bot      ссылка «Открыть бота» / «Начать играть» (vk.me/eltarhroniks?ref=…); все страницы
     cta-chat     ссылка «Позвать в беседу»; главная, мир, для бесед, книга, РП, начало, новости
     menu-knopka  кнопка, открывающая меню на телефоне; если пункты меню скрыты, проверка сначала нажимает её
     hero         шапка страницы без липкой полосы; все страницы (по ней меряется высота; на главной в ней должны быть h1 и оба действия)
     search       <input> поиска; книга, РП
     search-empty блок «ничего не нашлось», role="status"; книга, РП. Есть в разметке всегда, при находках скрыт
     search-clear кнопка «Очистить» внутри search-empty
     tab          вкладки «Игра / Беседа / Админу», 3 штуки; книга
     row          строка списка: команда (или несколько равных) и описание; книга, РП
     cmd          <button>, нажатие копирует; книга, РП. Копируемый текст в data-cmd, если он не равен тексту кнопки
     more         кнопка или <summary>, раскрывающие остаток раздела (если есть); у кнопки нужен aria-expanded
     adult        кнопка «Мне есть 18»; РП
     adult-list   скрытый до неё список; РП
     news-card    карточка новости; лента новостей
     views, likes числа просмотров и лайков (внутри элемента с data-n="<id>"); лента, новость
     like, dislike <button aria-pressed>; страница новости
     vote-msg     строка для ответа «не получилось сохранить», role="status"; страница новости
   Ничего из этого не нужно на 404.html, vidzhet.html и страницах-переадресациях. */
const fs = require('fs'), path = require('path'), http = require('http'), { chromium } = require('playwright');
const t0 = Date.now(), arg = process.argv.slice(2), val = k => { const i = arg.indexOf(k); return i < 0 ? null : arg[i + 1] };
const DIR = arg[0] && !arg[0].startsWith('--') ? path.resolve(arg[0]) : null;
const TXT = path.resolve(val('--texts') || __dirname);
if (!DIR || !fs.existsSync(DIR + '/index.html')) { console.error('Нужна папка собранного сайта с index.html: node check.cjs <папка>'); process.exit(2) }
const SITE = 'https://eltar.gitverse.site/', WIDTHS = [320, 360, 390, 768, 1280, 1920];
const REF = { 'index.html': 'sait', 'mir.html': 'mir', 'besedy.html': 'besedy', 'delo.html': 'delo', 'kniga.html': 'gaid', 'rp.html': 'rp', 'statya.html': 'statya', 'novosti.html': 'novosti', 'knizhki.html': 'gaid' };
const seq = (p, n) => Array.from({ length: n }, (_, i) => p + (i + 1));
// якоря, на которые уже ведут ссылки из бота, постов и новостей
const OLD = { 'kniga.html': ['igra', 'beseda', 'admin'], 'rp.html': [...seq('rp-', 10), 'rp-18', 'rp-own'], 'statya.html': [...seq('r', 7), 'geroi', 'boy', 'obr'], 'novosti.html': [],
  'mir.html': ['voin', 'mag', 'sledopyt', 'paladin', 'razboynik', 'nekromant', 'druid', 'berserk', 'klassy', 'zemli', 'bereg', 'bossy', 'pitomtsy', 'mirno', 'gildii', ...seq('zemlya-', 10)], 'besedy.html': ['zachem', 'umeet', 'dobavit', 'nastroit', 'voprosy'] };

const found = { E: new Map, W: new Map };
const add = (k, what, where) => { const m = found[k]; if (!m.has(what)) m.set(what, new Set); if (where) m.get(what).add(where) };
const err = (what, where) => add('E', what, where), warn = (what, where) => add('W', what, where);
const N = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[\s\u00a0]+/g, ' ').trim();
const read = f => fs.readFileSync(f, 'utf8');

// ---------- исходные тексты
function commands(file) {
  const out = [];
  for (const l0 of read(file).split('\n')) {
    const l = l0.replace(/\r$/, ''); if (!l.trim() || l === '+++' || /^\d\. /.test(l)) continue;
    if (l.startsWith('- - ')) { out.push('-'); continue }
    if (l.includes(' - ') && (/^(?:[а-яё+/#-]).* - /.test(l) || l.startsWith('Эль'))) {
      const c = l.split(' - ')[0]; out.push(...(c.startsWith('Эль') || c.includes('{имя}') ? [c] : c.split(/, | или (?=спасибо)/)));
    } else if (/^(правила|приветствие|рп создать) /.test(l)) out.push(l);
  }
  return out;
}
const need = {}; for (const f of ['1-igra.txt', '2-beseda.txt', '3-admin.txt']) {
  if (!fs.existsSync(path.join(TXT, f))) { console.error('Нет файла с командами: ' + path.join(TXT, f) + ' (укажите --texts)'); process.exit(2) }
  need[f] = commands(path.join(TXT, f));
  const pre = { '1': 'igra', '2': 'beseda', '3': 'admin' }[f[0]], parts = read(path.join(TXT, f)).match(/\n\n[А-ЯЁ][А-ЯЁ ,\-?]{2,}(?=\n\n)/g) || [];
  OLD['kniga.html'].push(...seq(pre + '-', parts.length), pre + '-slova');
}
let rp = null; try { rp = JSON.parse(read(path.join(TXT, 'slova.json'))) } catch { }
let news = []; try { news = [...read(path.join(TXT, 'novosti.md')).matchAll(/^@(\S+)/gm)].map(m => m[1]) } catch { }
OLD['novosti.html'] = news;

// ---------- страницы
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (f.name === '.git') continue; const p = path.join(d, f.name); f.isDirectory() ? walk(p) : files.push(path.relative(DIR, p).split(path.sep).join('/')) } })(DIR);
const has = f => files.includes(f), html = files.filter(f => f.endsWith('.html'));
for (const p of [...Object.keys(REF), '404.html', 'vidzhet.html', 'chitat.html', 'bridge.js', 'statya/index.html', ...news.map(n => `novost-${n}.html`)]) if (!has(p)) err('Нет файла: адрес существовал или заявлен в novosti.md', p);
const redirect = html.filter(p => /http-equiv=["']?refresh/i.test(read(path.join(DIR, p))));
// страниц команд и РП-действий больше тысячи: в браузере смотрим образцы, остальные проверяем по тексту
const MAL = html.filter(p => /^(komanda|rp)\//.test(p)), OBR = ['komanda/mut.html', 'komanda/bank.html', 'rp/obnyat.html', ...MAL.filter(p => /^rp\/18-/.test(p)).slice(0, 1)];
{ const T = {}, D = {}, id = {}, ids = f => id[f] ||= new Set([...read(path.join(DIR, f)).matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  for (const p of MAL) { const h = read(path.join(DIR, p)), t = h.match(/<title>([^<]*)/)?.[1], d = h.match(/name="?description"? content="([^"]*)"/)?.[1];
    if (!t || !d || !/<h1>/.test(h)) err('Страница команды без названия, описания или h1', p); if (t && T[t]) err('Одинаковое название у страниц команд', `${p} и ${T[t]}: ${t}`); T[t] = p;
    if (/undefined|None|\{\w+\}<|—|–/.test(h.replace(/<script[\s\S]*?<\/script>|\{имя\}|\{дней\}/g, ''))) err('Мусор или длинное тире на странице команды', p);
    if (/^rp\/18-/.test(p) && !(/noindex/.test(h) && /id="vzr" hidden/.test(h))) err('Страница 18+ открыта без вопроса о возрасте', p);
    for (const m of h.matchAll(/(?:href|src)="(?!https?:|#|data:|mailto:)([^"]*)"/g)) { const [f0, x] = m[1].split('#'), f = path.posix.normalize(path.posix.join(path.posix.dirname(p), f0)).replace(/^\.?\/?$/, 'index.html'); if (!has(f)) err('Битая ссылка на странице команды: ' + m[1], p); else if (x && !ids(f).has(x)) err('Нет такого места: ' + m[1], p) } }
  if (MAL.length < 1200) err('Мало страниц команд и действий: ' + MAL.length); }
const PAGES = html.filter(p => !redirect.includes(p) && p !== 'vidzhet.html' && p !== 'chitat.html' && p !== '404.html' && (!MAL.includes(p) || OBR.includes(p))), NEWS = PAGES.filter(p => /^novost-/.test(p));
for (const p of ['vidzhet.html', 'bridge.js']) if (has(p) && fs.existsSync(path.join(TXT, p)) && read(path.join(DIR, p)) !== read(path.join(TXT, p))) warn('Файл мини-приложения ВК отличается от исходника, проверьте, что это намеренно', p);

// ---------- сервер ведёт себя как GitVerse: /kniga -> 301 /kniga/ -> 404.html с кодом 200, index.html в папках сам не открывается
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', avif: 'image/avif', gif: 'image/gif', ico: 'image/x-icon', woff2: 'font/woff2', json: 'application/json', xml: 'application/xml', pdf: 'application/pdf', txt: 'text/plain' };
const srv = http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(q.url.split('?')[0]) } catch { p = '/404' } const f = p === '/' ? 'index.html' : p.slice(1);
  if (has(f)) { r.writeHead(200, { 'content-type': MIME[f.split('.').pop().toLowerCase()] || 'application/octet-stream' }); return r.end(fs.readFileSync(path.join(DIR, f))) }
  if (!p.endsWith('/') && !/\.[a-z0-9]+$/i.test(p)) { r.writeHead(301, { location: p + '/' }); return r.end() }
  r.writeHead(200, { 'content-type': MIME.html, 'x-miss': '1' }); r.end(has('404.html') ? fs.readFileSync(path.join(DIR, '404.html')) : 'нет');
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const O = `http://localhost:${srv.address().port}/`;
  const br = await chromium.launch();
  const cut = (s, n = 34) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s };
  // ctx.api: ok | down; ctx.posts: что страница послала бы боту
  async function mk(o = {}) {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, ...o }); c.api = 'ok'; c.posts = []; c.me = {};
    c.setDefaultTimeout(6000);
    // буфер обмена у браузера один на все вкладки, поэтому записываем копирование сами: __clip - что скопировано, __no - какие способы запрещены
    await c.addInitScript(() => { window.__clip = null; window.__no = ''; const e0 = document.execCommand.bind(document); try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => /a/.test(window.__no) ? Promise.reject(new Error('запрещено')) : (window.__clip = String(t), Promise.resolve()), readText: () => Promise.resolve(window.__clip) } }) } catch { }
      document.execCommand = (k, ...a) => { if (k !== 'copy') return e0(k, ...a); if (/b/.test(window.__no)) return false; const e = document.activeElement; window.__clip = /INPUT|TEXTAREA/.test(e?.tagName || '') ? e.value.slice(e.selectionStart, e.selectionEnd) : String(getSelection()); return true } });
    await c.route(u => u.hostname !== 'localhost', async r => {
      const q = r.request(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (q.method() === 'POST') {
        let j = {}; try { j = JSON.parse(q.postData()) } catch { } c.posts.push(j); if (c.api === 'down') return r.abort();
        if (j.see && 'v' in j) c.me[j.see] = j.v; const b = {}; for (const k of j.s || []) { const m = c.me[k] || 0; b[k] = { s: 12345, l: 678 + (m === 1), d: 9 + (m === -1), me: m } }
        return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(b) });
      }
      if (q.method() === 'GET' && q.resourceType() !== 'document') warn('Страница грузит чужой ресурс, без него она должна жить', new URL(q.url()).hostname);
      return r.fulfill({ status: 204, headers: H, body: '' });
    });
    return c;
  }
  async function open(c, url, o = {}) {
    const g = await c.newPage(), p = o.name || url; g.sent = 0;
    g.on('pageerror', e => err('Ошибка JS: ' + cut(String(e), 110), p));
    g.on('console', m => { if (m.type() === 'error' && c.api === 'ok') err('Ошибка в консоли: ' + cut(m.text(), 110), p) });
    g.on('request', () => g.sent++);
    g.on('response', r => { if (r.headers()['x-miss'] && r.request().resourceType() !== 'document') err('Файл не найден: ' + decodeURI(new URL(r.url()).pathname), p) });
    await g.goto(O + url, { waitUntil: 'load' }); await g.waitForTimeout(o.wait ?? 120); return g;
  }
  const qa = k => `[data-qa="${k}"]`;
  const shown = (g, k) => g.evaluate(k => [...document.querySelectorAll(`[data-qa="${k}"]`)].filter(e => e.checkVisibility({ visibilityProperty: true })).length, k);
  const job = (name, f) => async () => { try { await f() } catch (e) { err(`Проверка «${name}» прервана: ${cut(String(e.message || e).replace(/\u001b\[\d+m/g, ''), 160)}`) } };

  // ---------- 1. каждая страница: разметка, ссылки, ширины, фокус, контраст
  const titles = {}, descs = {}, inbound = new Set, ids = {}, links = [], sizes = {};
  const pageJob = p => job('страница ' + p, async () => {
    const c = await mk(), tech = p === 'vidzhet.html' || p === 'chitat.html' || p === '404.html', g = await open(c, p === 'chitat.html' ? p + '?k=put-geroya' : p);
    const res = await g.evaluate(async () => (await Promise.all(performance.getEntriesByType('resource').map(r => r.name)))); sizes[p] = res;
    const d = await g.evaluate(() => {
      const $ = s => [...document.querySelectorAll(s)], m = k => document.querySelector(`meta[property="${k}"],meta[name="${k}"]`)?.content, vis = e => e.checkVisibility({ visibilityProperty: true });
      const name = e => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(' ').map(i => document.getElementById(i)?.textContent || '').join('') || [...e.childNodes].map(function t(n) { return n.nodeType === 3 ? n.data : n.nodeType !== 1 || n.getAttribute('aria-hidden') === 'true' || n.hidden ? '' : n.tagName === 'IMG' ? n.alt : n.getAttribute('aria-label') || (n.tagName === 'svg' ? n.querySelector('title')?.textContent || '' : [...n.childNodes].map(t).join('')) }).join('') || e.title || '').trim();
      const id = $('[id]').map(e => e.id), ctl = $('a[href],button,summary,[role=button],[role=tab]').filter(e => !e.closest('[aria-hidden=true]'));
      return {
        lang: document.documentElement.lang, title: document.title.trim(), desc: m('description')?.trim(), og: ['og:title', 'og:description', 'og:url', 'og:image'].map(k => [k, m(k)]), vp: m('viewport') || '', canon: document.querySelector('link[rel=canonical]')?.href, icon: !!document.querySelector('link[rel~=icon]'), tw: m('twitter:card'),
        h1: $('h1').filter(vis).length, heads: $('h1,h2,h3,h4,h5,h6').filter(vis).map(e => [+e.tagName[1], e.textContent.trim().slice(0, 30)]),
        dup: id.filter((x, i) => id.indexOf(x) !== i), id, main: $('main').length,
        noname: ctl.filter(e => !name(e)).map(e => e.outerHTML.slice(0, 80)), nolabel: $('input:not([type=hidden]),select,textarea').filter(e => !e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')).length,
        nolabelText: $('input').filter(e => !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.title && ![...(e.labels || [])].some(l => l.textContent.trim())).length,
        noalt: $('img:not([alt])').map(e => e.getAttribute('src')), hiddenFocus: $('[aria-hidden=true]').flatMap(e => [e, ...e.querySelectorAll('*')]).filter(e => e.matches('a[href]:not([tabindex="-1"]),button:not([tabindex="-1"]),input:not([tabindex="-1"])')).length, tabi: $('[tabindex]').filter(e => e.tabIndex > 0).length,
        links: $('a').map(a => ({ h: a.getAttribute('href'), u: a.href, t: a.textContent.trim().slice(0, 30), blank: a.target === '_blank' && !/noopener|noreferrer/.test(a.rel) })),
        junk: (document.body.innerText.match(/undefined|\bNaN\b|\[object|\{\{|\$\{|lorem ipsum/gi) || []), fem: (document.body.innerText.match(/(?:Эль|Летописец) [а-яё]+(?:ла|лась)(?![а-яё])/g) || []),
        qa: [...new Set($('[data-qa]').map(e => e.dataset.qa))], cur: $('[data-qa="nav"] [aria-current="page"]').map(e => e.getAttribute('href')), navLinks: $('[data-qa="nav"] a').map(a => new URL(a.href).pathname), navTag: $('[data-qa="nav"]').every(e => e.closest('nav')?.getAttribute('aria-label')),
        bot: $('[data-qa="cta-bot"]').map(a => a.getAttribute('href') || ''), chat: $('[data-qa="cta-chat"]').map(a => a.getAttribute('href') || ''), allBot: $('a[href*="vk.me/"]').map(a => a.getAttribute('href')),
      };
    });
    ids[p] = new Set(d.id); if (!/^ru/.test(d.lang)) err('У <html> нет lang="ru"', p);
    if (!d.title) err('Нет <title>', p); else (titles[d.title] ??= []).push(p);
    if (d.h1 !== 1) err(`Видимых заголовков h1 должно быть ровно один, сейчас ${d.h1}`, p);
    if (!d.main && p !== '404.html') err('Нет <main>', p); if (d.dup.length) err('Повторяются id: ' + [...new Set(d.dup)].slice(0, 5).join(', '), p);
    if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*[1-4]\b/.test(d.vp)) err('Запрещено увеличение пальцами (viewport)', p); if (!/width=device-width/.test(d.vp)) err('Нет meta viewport', p);
    if (d.noname.length) err('Кнопка или ссылка без названия для чтеца: ' + d.noname[0], p); if (d.nolabelText) err('Поле ввода без подписи (label или aria-label)', p);
    if (d.noalt.length) err('Картинка без атрибута alt: ' + d.noalt[0], p); if (d.hiddenFocus) err('Внутри aria-hidden есть элементы, доступные с клавиатуры', p); if (d.tabi) err('tabindex больше нуля ломает порядок обхода', p);
    if (d.junk.length) err('Мусор в тексте: ' + d.junk[0], p); for (const x of d.fem) err('Эль мужского рода, а в тексте: ' + x, p);
    for (let i = 1; i < d.heads.length; i++) if (d.heads[i][0] - d.heads[i - 1][0] > 1) { warn('Пропущен уровень заголовка', `${p}: h${d.heads[i - 1][0]} → h${d.heads[i][0]} «${d.heads[i][1]}»`); break }
    for (const l of d.links) links.push({ p, ...l });
    if (!tech) {
      if (!d.desc) err('Нет meta description', p); else { (descs[d.desc] ??= []).push(p); if (d.desc.length < 40 || d.desc.length > 200) warn(`description ${d.desc.length} знаков, лучше 40-200`, p) }
      for (const [k, v] of d.og) if (!v) err('Нет метки ' + k, p); const og = Object.fromEntries(d.og);
      if (og['og:title'] && og['og:title'] !== d.title) warn('og:title не совпадает с title', p);
      if (og['og:url']) { const w = SITE + (p === 'index.html' ? '' : p); if (og['og:url'] !== w) err(`og:url ведёт не на эту страницу: ${og['og:url']}`, p) }
      if (og['og:image']) { if (!og['og:image'].startsWith(SITE)) err('og:image должен быть полным адресом сайта: ' + og['og:image'], p); else { const f = og['og:image'].slice(SITE.length); inbound.add(f); if (!has(f)) err('Нет файла для og:image: ' + f, p); else { const s = await g.evaluate(async u => { const i = new Image; i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight] }, O + f).catch(() => [0, 0]); if (s[0] < 1000) warn('Картинка og:image мелкая, нужно около 1200×630', `${p}: ${f} ${s.join('×')}`) } } }
      if (!d.tw) warn('Нет twitter:card', p); if (!d.icon) warn('Нет значка сайта (link rel="icon")', p); if (d.canon && d.canon !== SITE + (p === 'index.html' ? '' : p)) err('canonical ведёт не туда: ' + d.canon, p);
      const list = ['nav', 'cta-bot', 'hero', ...(REF[p] ? ['cta-chat'] : []), ...(/^(kniga|rp)\./.test(p) ? ['search', 'search-empty', 'search-clear', 'cmd', 'row'] : []), ...(p === 'kniga.html' ? ['tab'] : []), ...(p === 'rp.html' ? ['adult', 'adult-list'] : []), ...(p === 'novosti.html' ? ['news-card', 'views', 'likes'] : []), ...(NEWS.includes(p) ? ['views', 'likes', 'like', 'dislike', 'vote-msg'] : [])];
      const miss = list.filter(k => !d.qa.includes(k)); if (miss.length) for (const k of miss) err(`Нет data-qa="${k}": связанные с ним проверки пропущены`, p);
      if (d.qa.includes('nav')) {
        for (const t of ['/mir.html', '/besedy.html', '/kniga.html', '/rp.html', '/statya.html', '/novosti.html']) if (!d.navLinks.includes(t)) err('В меню нет ссылки на ' + t, p);
        if (!d.navTag) err('Меню должно быть <nav aria-label="…">', p); const want = NEWS.includes(p) ? 'novosti.html' : p; if (p !== 'index.html' && p !== 'knizhki.html' && REF[want] && !d.cur.some(x => x.endsWith(want))) err('Текущий пункт меню не отмечен aria-current="page"', p);
      }
      const ref = REF[p] || (p.startsWith('komanda/') ? 'kniga' : p.startsWith('rp/') ? 'rp' : 'novosti'); if (d.bot.length && !d.bot.every(h => h.startsWith('https://vk.me/eltarhroniks?ref=' + ref))) err(`cta-bot должен вести на https://vk.me/eltarhroniks?ref=${ref}…, сейчас ${d.bot.find(h => !h.startsWith('https://vk.me/eltarhroniks?ref=' + ref))}`, p);
      if (!d.allBot.length) err('На странице нет ни одной ссылки на бота vk.me', p); if (d.chat.some(h => !/^https:\/\/vk\.(com|me|ru)\/|^(statya\.html)?#/.test(h))) err('cta-chat ведёт не в ВК и не на шаги установки: ' + d.chat[0], p);
      if (REF[p] && await shown(g, 'cta-bot')) { // кнопка бота под рукой из любого места
        const ok = await g.evaluate(async () => { const r = []; for (const k of [0, .5, 1]) { scrollTo({ top: k * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }); await new Promise(f => setTimeout(f, 60)); r.push([...document.querySelectorAll('[data-qa="cta-bot"]')].some(e => { const q = e.getBoundingClientRect(); return q.width && q.top >= 0 && q.bottom <= innerHeight && e.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)) })) } scrollTo({ top: 0, behavior: 'instant' }); return r });
        ['вверху', 'в середине', 'внизу'].forEach((t, i) => { if (!ok[i]) err(`На 390 кнопки бота нет на экране ${t} страницы`, p) });
      }
      for (const w of [390, 1280]) { await g.setViewportSize({ width: w, height: w === 390 ? 844 : 800 }); const h = await g.evaluate(() => { const e = document.querySelector('[data-qa="hero"]'); return e ? Math.round(e.getBoundingClientRect().bottom + scrollY) : 0 }); if (p === 'index.html') continue; const max = w === 390 ? 200 : 240; if (h > max) err(`Шапка кончается на ${h} px, норма до ${max} (ширина ${w})`, p) }
      // главная: заставка во весь экран, но имя игры и оба действия видны целиком без прокрутки
      if (p === 'index.html') for (const [w, vh] of [[390, 844], [360, 740], [360, 640], [1280, 800], [1366, 768], [1920, 1080]]) { await g.setViewportSize({ width: w, height: vh }); const bad = await g.evaluate(() => [['имя игры', 'h1'], ['«Начать играть»', '[data-qa="hero"] [data-qa="cta-bot"]'], ['«Позвать в беседу»', '[data-qa="hero"] [data-qa="cta-chat"]']].filter(([, s]) => { const e = document.querySelector(s); if (!e) return 1; const r = e.getBoundingClientRect(); return !e.checkVisibility() || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth }).map(x => x[0])); if (bad.length) err(`На первом экране не видно целиком: ${bad.join(', ')}`, `${p} ${w}x${vh}`) }
    }
    // раскрываем всё спрятанное: дальше важны даже закрытые куски
    await g.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}' });
    const layout = () => g.evaluate(() => {
      const V = document.documentElement.clientWidth, vis = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }), sn = e => (e.innerText || e.getAttribute('aria-label') || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 28), o = { sw: document.documentElement.scrollWidth - V, out: [], ov: [], cut: [], small: [], small2: [] };
      const fixed = e => { for (; e && e !== document.body; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true; return false }, scr = e => { for (; e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowX)) return true; return false };
      const T = [], w = document.createTreeWalker(document.body, 4); let n; while (n = w.nextNode()) {
        const e = n.parentElement; if (!n.data.trim() || !e || e.closest('script,style,noscript,[aria-hidden=true],svg') || !vis(e)) continue; const r = document.createRange(); r.selectNodeContents(n); const s = getComputedStyle(e);
        if (s.clip !== 'auto' || s.clipPath === 'inset(50%)' || e.getBoundingClientRect().width < 3) continue; let first = 1; const fx = fixed(e), sc = scr(e);
        for (const q of r.getClientRects()) { if (q.width < 3) continue; if (first && !sc && (q.right > V + 1 || q.left < -1)) { o.out.push(sn(e)); first = 0 } if (!fx && !sc) T.push([q.left, q.top + q.height * .15, q.right, q.bottom - q.height * .15, n.data.trim().slice(0, 24), e]) }
      }
      T.sort((a, b) => a[1] - b[1]); for (let i = 0; i < T.length && o.ov.length < 3; i++)for (let j = i + 1; j < T.length && T[j][1] < T[i][3]; j++) { const a = T[i], b = T[j], ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), iy = Math.min(a[3], b[3]) - b[1]; if (ix > 4 && iy > .35 * Math.min(a[3] - a[1], b[3] - b[1])) o.ov.push(`«${a[4]}» и «${b[4]}»`) }
      const C = [...document.querySelectorAll('a[href],button,summary,input,[role=button],[role=tab]')].filter(e => vis(e) && !e.closest('[aria-hidden=true]')), R = C.filter(e => !fixed(e) && getComputedStyle(e).display !== 'inline').map(e => [e.getBoundingClientRect(), e]).sort((a, b) => a[0].top - b[0].top);
      for (let i = 0; i < R.length && o.ov.length < 3; i++)for (let j = i + 1; j < R.length && R[j][0].top < R[i][0].bottom - 2; j++) { const [a, x] = R[i], [b, y] = R[j]; if (x.contains(y) || y.contains(x)) continue; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2) o.ov.push(`кнопки «${sn(x)}» и «${sn(y)}»`) }
      for (const e of C) { const q = e.getBoundingClientRect(), s = getComputedStyle(e); if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth && /hidden|clip/.test(s.overflowX)) o.cut.push(sn(e)); if (s.display === 'inline' && e.closest('p,li') && !e.dataset.qa) continue; /* строки содержания внутри страницы книги: те же главы есть крупно в панели «Главы» */ if (e.closest('#list .list')) continue; const main = /^(nav|tab|cta-bot|cta-chat|like|dislike|adult)$/.test(e.dataset.qa || '') || e.closest('[data-qa="nav"]'); if (q.width < 24 || q.height < 24) o.small.push(`${sn(e)} ${Math.round(q.width)}×${Math.round(q.height)}`); else if (V < 500 && (main ? Math.min(q.width, q.height) < 43.5 : e.dataset.qa === 'cmd' && q.height < 35.5)) o.small2.push(`${sn(e)} ${Math.round(q.width)}×${Math.round(q.height)}`) }
      return o;
    });
    const look = async (w, st) => { const o = await layout(), W = `${p} ${w}${st}`; if (o.sw > 0) err(`Горизонтальная прокрутка`, `${W} (+${o.sw} px)`); if (o.out.length) err('Текст уходит за край экрана', `${W}: «${o.out[0]}»`); if (o.ov.length) err('Налезает друг на друга: ' + o.ov[0], W); if (o.cut.length) err('Обрезан текст кнопки', `${W}: «${o.cut[0]}»`); if (o.small.length) err('Кнопка меньше 24 px', `${W}: ${o.small[0]}`); if (o.small2.length && w === 390) warn('На телефоне мелкая кнопка (меню и главные от 44×44, команда от 36)', `${W}: ${o.small2.length} шт., напр. ${o.small2[0]}`) };
    const states = p === 'kniga.html' ? ['', '#beseda', '#admin'] : [''];
    for (const st of states) { if (st) { await g.evaluate(h => { location.hash = h }, st); await g.waitForTimeout(80) } await g.evaluate(() => { document.querySelectorAll('details').forEach(d => d.open = true); document.querySelectorAll('[data-qa="more"][aria-expanded="false"]').forEach(b => b.click()) }); for (const w of WIDTHS) { await g.setViewportSize({ width: w, height: 800 }); await look(w, st) } }
    await g.setViewportSize({ width: 640, height: 450 }); await look(640, ' (масштаб 200% на 1280)');
    // картинки: загрузились ли, не растянуты ли
    for (const w of [390, 1920]) {
      await g.setViewportSize({ width: w, height: 900 });
      const im = await g.evaluate(async () => {
        const o = { bad: [], up: [], nosize: [], used: [] }; for (const i of document.images) { i.loading = 'eager' } await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000) })));
        for (const i of document.images) { const q = i.getBoundingClientRect(); o.used.push(i.currentSrc || i.src); if (!i.naturalWidth) { o.bad.push(i.getAttribute('src')); continue } if (!q.width) continue; const cover = getComputedStyle(i).objectFit === 'contain' ? Math.min(q.width / i.naturalWidth, q.height / i.naturalHeight) : Math.max(q.width / i.naturalWidth, q.height / i.naturalHeight); if (cover > 1.5 && !/\.svg/.test(i.src)) o.up.push(`${i.src.split('/').pop()} ×${cover.toFixed(1)}`); if (!(i.getAttribute('width') && i.getAttribute('height')) && getComputedStyle(i).aspectRatio === 'auto') o.nosize.push(i.getAttribute('src')) }
        for (const e of document.querySelectorAll('body,body *')) for (const s of [getComputedStyle(e), getComputedStyle(e, '::before'), getComputedStyle(e, '::after')]) { const m = s.backgroundImage.match(/url\("([^"]+)"\)/); if (!m || m[1].startsWith('data:')) continue; o.used.push(m[1]); const q = e.getBoundingClientRect(); if (!q.width || !/cover/.test(s.backgroundSize) || /\.svg/.test(m[1])) continue; const i = new Image; i.src = m[1]; await i.decode().catch(() => { }); if (!i.naturalWidth) { o.bad.push(m[1]); continue } const k = Math.max(q.width / i.naturalWidth, q.height / i.naturalHeight); if (k > 1.5) o.up.push(`${m[1].split('/').pop()} ×${k.toFixed(1)}`) }
        return o;
      });
      for (const x of im.bad) err('Картинка не загрузилась: ' + x, p); for (const x of new Set(im.up)) warn(`Картинка растянута и мылит: ${x} (ширина ${w})`, p); if (im.nosize.length && w === 390) warn('У картинки нет width/height, текст будет прыгать: ' + im.nosize[0], p); for (const u of im.used) if (u.startsWith(O)) inbound.add(decodeURI(new URL(u).pathname.slice(1)));
    }
    // фокус: рамка обязана появляться
    await g.setViewportSize({ width: 1280, height: 800 }); await g.evaluate(() => scrollTo(0, 0)); await g.keyboard.press('Tab');
    const fo = await g.evaluate(() => {
      const S = e => { const f = x => { const s = getComputedStyle(x); return [s.outlineStyle === 'none' ? '' : s.outlineStyle + s.outlineColor + s.outlineWidth, s.boxShadow, s.border, s.backgroundColor, s.backgroundImage, s.color, s.textDecorationLine].join('|') }; return f(e) + (/INPUT|TEXTAREA/.test(e.tagName) ? f(e.parentElement) + f(e.parentElement.parentElement) : '') };
      const seen = {}, bad = []; for (const e of document.querySelectorAll('a[href],button:not([disabled]),input,summary')) { if (e.tabIndex < 0 || !e.checkVisibility({ visibilityProperty: true })) continue; document.activeElement?.blur(); const a = S(e), k = e.tagName + a; if (seen[k]) continue; seen[k] = 1; e.focus({ preventScroll: true }); if (document.activeElement === e && S(e) === a) bad.push((e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 28)) } return bad
    }); if (fo.length) err('При обходе с клавиатуры не видно, где фокус: «' + fo[0].replace(/\n/g, ' ') + '»', p);
    // контраст по настоящим пикселям фона
    for (const w of [390, 1280]) {
      await g.setViewportSize({ width: w, height: 900 }); await g.evaluate(() => scrollTo(0, 0)); await g.waitForTimeout(60);
      const items = await g.evaluate(() => {
        const o = [], fx = [...document.querySelectorAll('body *')].filter(e => /fixed|sticky/.test(getComputedStyle(e).position) && e.checkVisibility()).map(e => [e, e.getBoundingClientRect()]), t = document.createTreeWalker(document.body, 4); let n;
        while (n = t.nextNode()) { const e = n.parentElement; if (!n.data.trim() || !/[а-яёa-z0-9]/i.test(n.data) || e.closest('script,style,noscript,[disabled]') || !e.checkVisibility({ visibilityProperty: true })) continue; const r = document.createRange(); r.selectNodeContents(n); const q = r.getClientRects()[0]; if (!q || q.width < 5 || q.right < 0 || q.left > innerWidth) continue; if (fx.some(([f, b]) => !f.contains(e) && q.bottom > b.top && q.top < b.bottom && q.right > b.left && q.left < b.right)) continue; const s = getComputedStyle(e); if (s.clipPath === 'inset(50%)' || /text/.test(s.webkitBackgroundClip)) continue; let a = 1; for (let x = e; x; x = x.parentElement) a *= +getComputedStyle(x).opacity; o.push({ t: n.data.trim().slice(0, 28), x: q.x, y: q.y + scrollY, w: q.width, h: q.height, c: s.color, a, big: parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && +s.fontWeight >= 700) }) } return o
      });
      const st = await g.addStyleTag({ content: '*,*::before,*::after{-webkit-text-fill-color:transparent!important;text-shadow:none!important}' }), png = (await g.screenshot({ fullPage: true })).toString('base64'); await st.evaluate(e => e.remove());
      const bad = await lab.evaluate(async ({ png, items }) => {
        const im = new Image; im.src = 'data:image/png;base64,' + png; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
        const l = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, L = (r, g, b) => .2126 * l(r) + .7152 * l(g) + .0722 * l(b), out = [];
        for (const i of items) { const m = i.c.match(/[\d.]+/g).map(Number), A = (m[3] ?? 1) * i.a, d = x.getImageData(Math.max(0, i.x | 0), (i.y + i.h * .2) | 0, Math.max(1, i.w | 0), Math.max(1, (i.h * .6) | 0)).data, a = []; if (A < .05) continue; for (let j = 0; j < d.length; j += 28 * 4 + 4) { const k = c => m[c] * A + d[j + c] * (1 - A), T = L(k(0), k(1), k(2)), B = L(d[j], d[j + 1], d[j + 2]); a.push((Math.max(T, B) + .05) / (Math.min(T, B) + .05)) } a.sort((p, q) => p - q); const nd = i.big ? 3 : 4.5, md = a[a.length >> 1], lo = a[a.length * .1 | 0]; if (md < nd - .02) out.push([1, i.t, md, nd]); else if (lo < nd - .3) out.push([0, i.t, lo, nd]) } return out
      }, { png, items });
      const E = bad.filter(b => b[0]).sort((a, b) => a[2] - b[2]), Wn = bad.filter(b => !b[0]).sort((a, b) => a[2] - b[2]);
      if (E.length) err('Низкий контраст текста', `${p} ${w}: ${E.length} шт., худший «${E[0][1]}» ${E[0][2].toFixed(1)} при норме ${E[0][3]}`); if (Wn.length) warn('Текст местами теряется на картинке', `${p} ${w}: ${Wn.length} шт., худший «${Wn[0][1]}» ${Wn[0][2].toFixed(1)} при норме ${Wn[0][3]}`);
    }
    // только текст вдвое крупнее, на телефоне
    await g.setViewportSize({ width: 390, height: 844 }); await g.evaluate(() => { [...document.querySelectorAll('body,body *')].map(e => [e, parseFloat(getComputedStyle(e).fontSize)]).forEach(([e, f]) => e.style.setProperty('font-size', f * 2 + 'px', 'important')) });
    const z = await g.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (z > 0) warn('Текст 200% на телефоне: появилась горизонтальная прокрутка', `${p} (+${z} px)`);
    await c.close();
  });

  // ---------- 2. поиск, копирование, раскрытие
  const vis = `(e=>e.checkVisibility({visibilityProperty:true}))`;
  const listJob = p => job('список ' + p, async () => {
    const c = await mk(), g = await open(c, p), K = p === 'kniga.html', q = g.locator(qa('search')).first();
    const st = () => g.evaluate(v => { const V = eval(v), T = e => e.dataset.cmd || e.textContent.replace(/\s+/g, ' ').trim(), a = [...document.querySelectorAll('[data-qa="cmd"]')].filter(V), r = a[0]?.getBoundingClientRect(), e = document.querySelector('[data-qa="search-empty"]'); return { n: a.length, t: a.map(T), top: r ? r.top : null, seen: !!r && r.top >= 0 && r.bottom <= innerHeight && a[0].contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), empty: !!e && V(e), live: !!e && (!!e.closest('[role=status],[aria-live]') || !!e.querySelector('[role=status],[aria-live]')) } }, vis);
    const S = async v => { await q.fill(v); await g.waitForTimeout(260); return st() };
    const cmds = await shown(g, 'cmd');
    if (cmds) { // первый экран и плотность, 390×844
      const f = await g.evaluate(v => { const V = eval(v), a = [...document.querySelectorAll('[data-qa="row"]')].filter(V).map(e => e.getBoundingClientRect()), h = [...document.querySelectorAll('[data-qa="row"]')].filter(e => V(e) && e.querySelectorAll('[data-qa="cmd"]').length < 3).map(e => Math.round(e.getBoundingClientRect().height)).sort((x, y) => x - y); return { top: Math.round(a[0]?.top ?? 0), n: a.filter(r => r.bottom <= innerHeight).length, med: h[h.length >> 1], max: h.at(-1) } }, vis);
      if (f.top > 480) err(`Первая строка списка на ${f.top} px, норма до 480 (390×844)`, p); if (K && f.n < 7) err(`На первом экране ${f.n} строк команд, норма от 7 (390×844)`, p); if (f.med > 64) err(`Средняя строка ${f.med} px, норма до 64`, p); if (f.max > 84) warn(`Самая высокая строка ${f.max} px, норма до 84`, p);
    }
    if (await q.count()) {
      const all = (await st()).n, starts = K ? ['мут', 'кик', 'бан', 'созыв', 'стата', 'поход', 'сумка'] : ['торт', 'кусь', 'обнять'];
      const w0 = s => N(s).replace(/^рп /, '').replace(/^[^а-яёa-z0-9/+#-]+/i, '');
      for (const v of starts) { const r = await S(v); if (!r.n) err(`Поиск «${v}»: ничего не найдено`, p); else { if (!w0(r.t[0]).startsWith(N(v))) err(`Поиск «${v}»: первой стоит «${cut(r.t[0])}», а не сама команда`, p); else if (w0(r.t[0]).split(' ')[0] !== N(v) && r.t.some(t => w0(t).split(' ')[0] === N(v))) err(`Поиск «${v}»: точное слово не первое, выше стоит «${cut(r.t[0])}»`, p); if (!r.seen) err(`Поиск «${v}»: первая находка не на экране`, p) } if (r.t.includes('-')) err(`Поиск «${v}»: вылезает чужая строка «-»`, p) }
      if (K) for (const v of ['брак', 'правила']) if ((await S(v)).t.includes('-')) err(`Поиск «${v}»: вылезает чужая строка «-»`, p);
      const pair = K ? ['ёлка', 'елка'] : ['щёчки', 'щечки'], a = await S(pair[0]), b = await S(pair[1]); if (!a.n || a.n !== b.n) err(`Поиск не равняет «ё» и «е»: «${pair[0]}» ${a.n}, «${pair[1]}» ${b.n}`, p);
      for (const [v, w] of K ? [['  СУМКА ', 'сумка'], ['инвентарь', 'сумка'], ['Эль, стата', 'стата'], ['эль стата', 'стата'], ['забанить', 'бан'], ['как выгнать человека', 'кик'], ['продать вещь', 'сумка'], ['пропали кнопки', 'меню']] : [['  ТОРТ ', 'торт'], ['рп обнять', 'обнять'], ['обнимашки', 'обнять']]) { const r = await S(v); if (!r.t.some(t => w0(t).includes(w))) err(`Поиск «${v}» должен находить «${w}»`, p) }
      for (const [v, w] of K ? [['сумкк', 'сумка'], ['баан', 'бан'], ['моя стата', 'стата'], ['преды', 'варн'], ['cevrf', 'сумка']] : [['абнять', 'обнять'], ['тортик', 'торт']]) { const r = await S(v); if (!r.t.some(t => w0(t).includes(w))) warn(`Поиск «${v}» (опечатка, другое слово или раскладка) не находит «${w}»`, p) }
      const e = await S('ъъъъ'); if (e.n) err('Поиск бессмыслицы что-то находит', p); if (await g.locator(qa('search-empty')).count()) { if (!e.empty) err('Пустая выдача без пояснения', p); if (!e.live) err('Пустую выдачу не услышит чтец: нужен role="status"', p) }
      const cl = g.locator(qa('search-clear')).first(); if (await cl.count()) { await cl.click(); await g.waitForTimeout(200); if ((await st()).n !== all || await q.inputValue()) err('«Очистить» не возвращает весь список', p) }
      const back = await S(''); if (back.n !== all) err(`После очистки поиска видно ${back.n} команд, а было ${all}`, p); if (back.empty) err('Пояснение пустой выдачи висит без поиска', p);
      await g.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight * .7, behavior: 'instant' })); await g.waitForTimeout(80); await q.evaluate(e => e.focus({ preventScroll: true })); const v = K ? 'мут' : 'об'; await q.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })) }, v); await g.waitForTimeout(500); if (!(await st()).seen) err(`Искали «${v}», прокрутив страницу вниз: начало выдачи за экраном`, p);
      if (K && await g.locator(qa('tab')).count() >= 3) { const t = g.locator(qa('tab')); await g.goto(O + p + '#igra'); await S('сумка'); if (await t.first().isVisible()) { await t.first().click(); await g.waitForTimeout(250); if (await q.inputValue()) err('Во время поиска нажатие на вкладку ничего не делает', p) } }
    }
    await g.goto(O + p); await g.waitForTimeout(120);
    const T = b => b.evaluate(e => e.dataset.cmd || e.textContent.replace(/\s+/g, ' ').trim()), clip = () => g.evaluate(() => window.__clip);
    if (cmds) {
      const V = g.locator(qa('cmd')).filter({ visible: true });
      for (const [i, how] of [[0, 'нажатием'], [Math.min(cmds - 1, 12), 'нажатием'], [Math.min(cmds - 1, 5), 'клавишей Enter']]) {
        const b = V.nth(i), h = await b.elementHandle(), want = await T(b); await g.evaluate(() => { window.__clip = 'ничего' }); const box = () => h.evaluate(e => { const r = (e.closest('[data-qa="row"]') || e).getBoundingClientRect(); return Math.round(r.height) }), h0 = await box(), text0 = await h.evaluate(e => e.textContent);
        how === 'нажатием' ? await b.click() : (await h.evaluate(e => e.focus()), await g.keyboard.press('Enter')); await g.waitForTimeout(150); const got = await clip(); if (got !== want) err(`Копирование ${how}: ждали «${want}», в буфере «${cut(got)}»`, p); if (!K && !got.startsWith('рп ')) err(`В РП копируется без «рп »: «${got}»`, p);
        if (!await g.evaluate(() => /скопирован/i.test([...document.querySelectorAll('[data-qa="cmd"],[role=status],[aria-live]')].filter(e => e.checkVisibility()).map(e => e.textContent).join(' ')))) err('После нажатия на команду нет «Скопировано»', p);
        if (!await g.evaluate(() => [...document.querySelectorAll('[role=status],[aria-live]')].some(e => /скопирован/i.test(e.textContent)))) warn('«Скопировано» не услышит чтец: нужна строка role="status"', p);
        if (Math.abs(await box() - h0) > 1) err('Строка прыгает при «Скопировано»', p); await g.waitForTimeout(2600); if (await h.evaluate(e => e.textContent) !== text0) err('Кнопка команды не вернула свой текст за 2,6 с', p);
      }
      const V1 = V.nth(Math.min(cmds - 1, 2)), w1 = await T(V1); await g.evaluate(() => { window.__no = 'a'; window.__clip = 'ничего' }); await V1.click(); await g.waitForTimeout(200); if (await clip() !== w1) err('Если браузер запретил clipboard (бывает во встроенном браузере ВК), запасного копирования нет', p); await g.waitForTimeout(2600);
      await g.evaluate(() => { window.__no = 'ab' }); await V.first().click(); await g.waitForTimeout(200);
      if (await g.evaluate(() => /(^|[^е] )скопирован/i.test([...document.querySelectorAll('[data-qa="cmd"],[role=status],[aria-live]')].filter(e => e.checkVisibility()).map(e => e.textContent).join(' | ')))) err('Копирование не удалось, а страница пишет «Скопировано»', p);
    }
    await g.goto(O + p); await g.waitForTimeout(120); const m = g.locator(`${qa('more')}:visible`).first();
    if (await m.count()) { const a = await shown(g, 'cmd'), b0 = await m.evaluate(e => e.tagName); await m.click(); await g.waitForTimeout(400); const b = await shown(g, 'cmd'); if (b <= a) err('Кнопка «ещё» ничего не раскрывает', p); if (b0 === 'BUTTON' && await g.locator(`${qa('more')}[aria-expanded]`).count() === 0) err('У кнопки «ещё» нет aria-expanded', p) }
    // вход: нужные слова стоят до разделов, у каждой части книги свои; оглавление на компьютере липкое и ведёт к разделу
    if (K) { const w = await g.evaluate(() => [...document.querySelectorAll('.chast')].map(c => [c.id, c.querySelectorAll('.vazhno [data-qa="cmd"]').length, c.querySelectorAll('.temy a').length, [...c.querySelectorAll('.temy a')].filter(a => !document.getElementById(a.hash.slice(1))).length])); for (const [i, n, t, b] of w) if (n < 6 || t < 4 || b) err(`Часть «${i}»: нужных слов ${n}, входов по темам ${t}, битых ${b}`, p); if (w.length !== 3) err('В книге должно быть три части', p) }
    await g.setViewportSize({ width: 1440, height: 900 }); await g.goto(O + p); await g.waitForTimeout(150); const ogl = g.locator('.razdely a:visible'); if (await ogl.count() < 10) err('На компьютере нет оглавления сбоку', p); else { const a = ogl.nth(5), id = (await a.getAttribute('href')).slice(1); await a.click(); await g.waitForTimeout(300); const r = await g.evaluate(id => { const h = document.querySelector('#' + id + ' .lenta').getBoundingClientRect(), v = document.querySelector('.verh').getBoundingClientRect(), o = document.querySelector('.razdely:not([hidden]) [aria-current]'); return { y: h.top - v.bottom, cur: o?.hash.slice(1), bok: document.querySelector('.bok').getBoundingClientRect().top } }, id); if (r.y < 0 || r.y > 200) err(`Оглавление: заголовок раздела встал на ${Math.round(r.y)} px от полосы поиска`, p); if (r.cur !== id) err(`Оглавление отметило «${r.cur}», а открыт «${id}»`, p); if (r.bok < 60 || r.bok > 260) err('Оглавление не прилипло', p) }
    if (!K) { const o = g.locator('[data-otvet]'), b = g.locator('.proba [data-qa="cmd"]'), t0 = await o.textContent(); await b.nth(2).click(); const t1 = await o.textContent(); await g.locator('.klav button').first().click(); const t2 = await o.textContent(); if (t0 === t1 || t2 === t1 || /[@#]/.test(t1 + t2)) err(`Пример переписки не отвечает: «${cut(t1)}», «${cut(t2)}»`, p) }
    await g.setViewportSize({ width: 390, height: 844 }); await g.goto(O + p); await g.waitForTimeout(120);
    const ad = g.locator(qa('adult')).first(); if (await ad.count() && await g.locator(qa('adult-list')).count()) {
      if (await shown(g, 'adult-list')) err('Раздел 18+ открыт без нажатия', p); await ad.focus(); await g.keyboard.press('Enter'); await g.waitForTimeout(400); if (!await shown(g, 'adult-list')) err('Кнопка «Мне есть 18» ничего не открывает', p); if (await g.evaluate(() => document.activeElement === document.body)) warn('После «Мне есть 18» фокус с клавиатуры теряется', p);
    }
    await c.close();
  });

  // ---------- 3. полнота текстов
  const fullJob = job('полнота команд', async () => {
    const c = await mk();
    const grab = async p => { const g = await open(c, p); const a = await g.evaluate(() => { const s = new Set; for (const e of document.querySelectorAll('body *')) { const t = e.textContent; if (t.length < 160 && !/^(SCRIPT|STYLE)$/.test(e.tagName)) s.add(t); for (const k in e.dataset) if (/^(cmd|c|copy)$/.test(k)) s.add(e.dataset[k]) } return [...s] }); return new Set(a.map(N)) };
    if (has('kniga.html')) { const h = await grab('kniga.html'); for (const f in need) { const miss = need[f].filter(x => !h.has(N(x))); if (miss.length) err(`В книге нет ${miss.length} из ${need[f].length} команд ${f}: ${miss.slice(0, 6).map(x => `«${x}»`).join(', ')}${miss.length > 6 ? '…' : ''}`, 'kniga.html'); found['n' + f] = need[f].length } }
    if (rp && has('rp.html')) { const h = await grab('rp.html'), miss = [...rp.rp.flatMap(g => g.acts), ...rp.hot].map(a => 'рп ' + a[1]).filter(x => !h.has(N(x))); found.rp = rp.rp.reduce((n, g) => n + g.acts.length, 0) + rp.hot.length; if (miss.length) err(`В РП нет ${miss.length} из ${found.rp} действий: ${miss.slice(0, 6).join(', ')} (текст для копирования ищется в data-cmd)`, 'rp.html') }
    await c.close();
  });

  // ---------- 4. новости: просмотры и лайки (на подменённом сервере)
  const newsJob = job('новости и лайки', async () => {
    let c = await mk(); if (has('novosti.html')) { const g = await open(c, 'novosti.html', { wait: 300 }); if (c.posts.some(x => x.see)) err('Лента новостей засчитывает просмотр: в запросе лишний see', 'novosti.html'); const s = new Set(c.posts.flatMap(x => x.s || [])); for (const n of news) if (!s.has(n)) err(`Лента не спрашивает счётчики новости «${n}»`, 'novosti.html'); await g.close() }
    const p = NEWS[0]; if (!p) return c.close(); const id = p.slice(7, -5); c.posts.length = 0; let g = await open(c, p, { wait: 300 });
    const see = c.posts.filter(x => x.see); if (see.length !== 1 || see[0].see !== id || !(see[0].s || []).includes(id)) err(`Открытие новости должно послать ровно один запрос с see="${id}", послано: ${JSON.stringify(c.posts).slice(0, 120)}`, p); if (see[0] && !/^[0-9a-f]{24}$/.test(see[0].who || '')) err('В запросе нет who прежнего вида (24 знака 0-9a-f)', p);
    const num = k => g.locator(qa(k)).first().textContent().then(t => +t.replace(/\D/g, '')), L = g.locator(qa('like')).first(), D = g.locator(qa('dislike')).first(); if (await g.locator(qa('views')).count() && await num('views') !== 12345) err('Число просмотров не показано', p);
    if (await L.count() && await D.count()) {
      const last = () => c.posts.at(-1) || {}, on = b => b.getAttribute('aria-pressed'), hit = async b => { await b.click(); await g.waitForTimeout(200) }, msg = () => g.locator(qa('vote-msg')).first().textContent().catch(() => '');
      await hit(L); if (last().v !== 1 || last().see !== id) err('Лайк должен слать v:1', p); if (await on(L) !== 'true') err('После лайка кнопка не нажата (aria-pressed)', p); if (await num('likes') !== 679) err('После лайка число не выросло', p);
      await g.reload(); await g.waitForTimeout(300); if (await on(L) !== 'true') err('После обновления страницы лайк забыт', p); if (last().who !== see[0]?.who) err('После обновления сменился who: один человек накрутит просмотры', p);
      await hit(D); if (last().v !== -1 || await on(L) === 'true' || await on(D) !== 'true') err('Дизлайк после лайка: нужен v:-1 и снятый лайк', p); await hit(D); if (last().v !== 0 || await on(D) === 'true') err('Повторное нажатие должно снимать отметку (v:0)', p);
      c.api = 'down'; const m0 = await msg(); await hit(L); const m1 = await msg(); if (m0 === m1) err('Лайк не сохранился, а читателю об этом не сказано (vote-msg)', p); if (await on(L) === 'true') err('Лайк не сохранился, а кнопка осталась нажатой', p); c.api = 'ok'; await hit(L); if (m0 !== m1 && await msg() === m1) err('После удачной попытки висит старое «не получилось»', p);
      const nm = await L.evaluate(e => (e.getAttribute('aria-label') || e.textContent).trim()); if (!/[а-яё]/i.test(nm)) err('Кнопка лайка без названия для чтеца', p);
    }
    await c.close(); c = await mk(); c.api = 'down'; for (const u of ['novosti.html', p]) if (has(u)) { g = await open(c, u, { wait: 350 }); const z = await g.evaluate(() => [...document.querySelectorAll('[data-qa="views"],[data-qa="likes"],[data-qa="like"]')].filter(e => e.checkVisibility({ visibilityProperty: true }) && /\d/.test(e.textContent)).length); if (z) err('Сервер бота молчит, а страница показывает нули вместо того, чтобы спрятать счётчики', u); if (await g.locator('h1:visible').count() !== 1) err('Без сервера бота страница сломалась', u) } await c.close();
  });

  // ---------- 5. адреса: старые якоря, короткие адреса, 404, меню
  const urlJob = job('адреса', async () => {
    const c = await mk();
    const land = async (u, id, wantH1) => { const g = await open(c, u, { wait: 400 }); if (wantH1) await g.waitForFunction(t => document.querySelector('h1')?.innerText === t, wantH1, { timeout: 5000 }).catch(() => { }); await g.evaluate(async id => { let y = -1, k = 0; for (let i = 0; i < 70; i++) { k = scrollY === y ? k + 1 : 0; y = scrollY; const t = id && document.getElementById(id)?.getBoundingClientRect().top; if (k > 3 && (!id || i > 45 || t < 420)) break; await new Promise(r => setTimeout(r, 100)) } }, id); const r = await g.evaluate(id => { const e = id && document.getElementById(id), q = e?.getBoundingClientRect(); let top = 0; for (const f of document.querySelectorAll('body *')) { const s = getComputedStyle(f); if (/fixed|sticky/.test(s.position) && f.checkVisibility() && (!e || !e.contains(f) && !f.contains(e))) { const b = f.getBoundingClientRect(); if (b.top <= top + 1 && b.bottom < innerHeight / 2 && b.width > innerWidth / 2) top = Math.max(top, b.bottom) } } return { h1: document.querySelector('h1')?.innerText || '', e: !!e, vis: !!e && e.checkVisibility(), y: q ? Math.round(q.top) : null, top: Math.round(top), end: scrollY + innerHeight >= document.documentElement.scrollHeight - 3 } }, id);
      if (wantH1 && r.h1 !== wantH1) err(`Адрес /${u} открывает «${cut(r.h1)}», а не «${cut(wantH1)}»`); if (id) { if (!r.e || !r.vis) err(`По ссылке /${u} раздел не виден`); else if (r.y < r.top - 2) err(`По ссылке /${u} начало раздела спрятано (y=${r.y}, под полосой ${r.top})`); else if (r.y > 675 && !r.end) err(`По ссылке /${u} страница не прокрутилась к разделу (y=${r.y})`) } await g.close() };
    const H = {}; for (const p of PAGES) { const g = await open(c, p, { wait: 0 }); H[p] = await g.evaluate(() => document.querySelector('h1')?.innerText || ''); const u = new URL(g.url()).pathname; if (u !== '/' + p && u !== '/' && !has(u.slice(1))) warn('Страница убирает из адреса .html: такого файла на хостинге нет, при обновлении и пересылке ссылки сервер отдаёт 404.html (общий заголовок и картинка, без JS «не найдено»)', p); await g.close() }
    const tests = [['kniga.html#beseda', 'beseda'], ['kniga.html#admin-3', 'admin-3'], ['kniga.html#igra-slova', 'igra-slova'], ['index.html#beseda-2', 'beseda-2'], ['#igra', 'igra'], ['rp.html#rp-5', 'rp-5'], ['statya.html#r4', 'r4'], ['mir.html#nekromant', 'nekromant'], ['mir.html#zemlya-7', 'zemlya-7'], ['mir.html#pitomtsy', 'pitomtsy'], ['besedy.html#dobavit', 'dobavit'], ['mir', null], ['besedy', null], ['statya.html#boy', 'boy'], ['statya.html#geroi', 'geroi'], ['kniga.html#admin-g3', 'admin-g3'], ['kniga', null], ['kniga#beseda', 'beseda'], ['rp', null], ['statya/', null], ['statya/index.html', null], ['novosti', null]];
    if (NEWS[0]) tests.push([NEWS[0].slice(0, -5), null]);
    const page = u => { const b = u.split('#')[0]; if (/^(index\.html)?$/.test(b)) return 'kniga.html'; return b.replace(/\/(index\.html)?$/, '').replace(/\.html$/, '') + '.html' };
    await Promise.all(tests.map(([u, id]) => H[page(u)] === undefined ? 0 : land(u, id, H[page(u)])));
    for (const u of ['net-takoy-stranicy', 'novost-net-takoy', 'net/takoy/stranicy.html']) {
      const g = await c.newPage(); let n = 0; g.on('request', () => n++); await g.goto(O + u, { waitUntil: 'commit' }).catch(() => { }); await new Promise(r => setTimeout(r, 1500));
      if (n > 40) { err(`Адрес /${u}: страница зациклилась, ${n} запросов за 1,5 с, экран пустой`, '404.html'); await Promise.race([g.close(), new Promise(r => setTimeout(r, 1500))]); continue }
      const r = await g.evaluate(() => ({ t: document.body.innerText.trim(), home: [...document.querySelectorAll('a')].some(a => a.checkVisibility() && /^\/(index\.html)?$/.test(new URL(a.href).pathname)), h: document.querySelectorAll('h1').length })); if (!r.t) err(`Адрес /${u}: пустой экран вместо «не найдено»`, '404.html'); else if (!r.home) err(`Адрес /${u}: нет ссылки на главную`, '404.html'); await g.close();
    }
    const g = await open(c, 'index.html'); for (const p of ['mir.html', 'besedy.html', 'kniga.html', 'rp.html', 'statya.html', 'novosti.html']) { const l = g.locator(`${qa('nav')} a[href$="${p}"]`).first(); if (!await l.count()) continue; const mk = g.locator(qa('menu-knopka')).first(); if (!await l.isVisible() && await mk.isVisible()) { await mk.click(); await g.waitForTimeout(350) } if (!await l.isVisible()) { err('На 390 пункт меню не виден: ' + p, new URL(g.url()).pathname); continue } await l.click(); await g.waitForTimeout(250); const h = await g.evaluate(() => document.querySelector('h1')?.innerText); if (h !== H[p]) err(`Пункт меню ${p} открыл «${h}»`) }
    await c.close();
  });

  // ---------- 6. без JS и с «меньше движения»
  const plainJob = job('без JS', async () => {
    // праздник: до, во время и после. Прошедшее должно исчезнуть само
    for (const [d, est, net] of [['2026-12-25T12:00:00+03:00', '.v-do', '.obych'], ['2026-12-31T12:00:00+03:00', '.v-idet', '.obych'], ['2027-01-03T22:01:00+03:00', '.obych', '.prazd']]) { const k = await mk(), g = await k.newPage(); await g.clock.install({ time: new Date(d) }); await g.goto(O + 'index.html'); await g.clock.runFor(1500); const r = await g.evaluate(([a, b]) => { const n = s => [...document.querySelectorAll(s)].filter(e => e.checkVisibility()).length; return [n(a), n(b)] }, [est, net]); if (!r[0]) err(`На ${d.slice(0, 10)} не видно блока ${est}`, 'index.html'); if (r[1]) err(`На ${d.slice(0, 10)} остался лишний блок ${net}`, 'index.html'); await k.close() }
    // главы саги открываются по часам, фонари до прокрутки погашены
    for (const [d, n] of [['2026-12-27T11:59:00+03:00', 2], ['2026-12-27T12:00:30+03:00', 3], ['2026-12-31T12:00:30+03:00', 4], ['2027-01-04T12:00:30+03:00', 5]]) { const k = await mk(), g = await k.newPage(); await g.clock.install({ time: new Date(d) }); await g.goto(O + 'index.html'); await g.clock.runFor(500); const r = await g.evaluate(() => [document.querySelectorAll('.glavy .otkryta').length, document.querySelectorAll('.fonari .gor').length]); if (r[0] !== n) err(`На ${d.slice(0, 16)} открыто глав саги: ${r[0]}, а должно быть ${n}`, 'index.html'); if (r[1]) err('Фонари саги горят ещё до прокрутки', 'index.html'); await k.close() }
    // мир: гости уходят по часам, в том числе на открытой странице
    if (has('mir.html')) {
      const vid = g => g.evaluate(() => ['.chas', '.stuzhen', '.staya .zim'].map(s => +[...document.querySelectorAll(s)].some(e => e.checkVisibility())).join(''));
      for (const [d, w] of [['2027-01-03T21:59:00+03:00', '111'], ['2027-01-03T22:01:00+03:00', '011'], ['2027-01-10T23:59:00+03:00', '011'], ['2027-01-11T00:01:00+03:00', '000']]) { const k = await mk(), g = await k.newPage(); await g.clock.install({ time: new Date(d) }); await g.goto(O + 'mir.html'); const v = await vid(g); if (v !== w) err(`Мир ${d.slice(0, 16)}: Часохват, Стужень, лис видны как ${v}, а должно быть ${w}`, 'mir.html'); if (w === '111') { await g.clock.runFor(150000); const v2 = await vid(g); if (v2 !== '011') err('Часохват не ушёл с открытой страницы в 22:00', 'mir.html') } await k.close() }
      const k = await mk(), g = await open(k, 'mir.html'); for (const w of [390, 1280]) { await g.setViewportSize({ width: w, height: 800 }); for (const id of ['mag', 'berserk']) { await g.click(`#${id} summary`); await g.waitForTimeout(200); const o = await g.evaluate(() => [...document.querySelectorAll('.kl')].filter(e => e.open).map(e => e.id).join()); if (o !== id) err(`Нажали класс «${id}», а открыто «${o}»`, `mir.html ${w}`) } }
      await g.goto(O + 'index.html'); for (const h of ['mir.html#voin', 'mir.html#zemli', 'mir.html#mirno', 'besedy.html#dobavit']) if (!await g.locator(`main a[href="${h}"]`).count()) err('С главной пропала ссылка на ' + h, 'index.html'); await k.close();
    }
    // для бесед: в показанную беседу можно написать, команды копируются
    if (has('besedy.html')) {
      const k = await mk(), g = await open(k, 'besedy.html'), L = () => g.locator('.b-lenta').innerText();
      await g.click('[data-d="votvet"]'); if (!/Тихон обнимает Рину/.test(await L())) err('Кнопка «В ответ» не отвечает', 'besedy.html');
      for (const [d, t] of [['spasibo', /повышает репутацию/], ['vyberi', /Летописец выбирает: (пицца|суши)/], ['napomni', /Напомню \d\d\.\d\d \d\d:\d\d/], ['mut', /в муте на 30 мин/]]) { await g.click(`[data-d="${d}"]`); await g.waitForTimeout(650); if (!t.test(await L())) err(`Беседа не ответила на «${d}»`, 'besedy.html') }
      const b = g.locator(qa('cmd')).first(), w = await b.getAttribute('data-cmd'); await b.click(); await g.waitForTimeout(150); if (await g.evaluate(() => window.__clip) !== w) err('Команда не скопировалась', 'besedy.html'); await k.close();
    }
    const c = await mk({ javaScriptEnabled: false });
    for (const p of PAGES) { const g = await open(c, p, { wait: 0 }); const h = await g.locator('h1').first().isVisible().catch(() => false), t = await g.locator('main').first().innerText().catch(() => ''); if (!/^rp\/18-/.test(p) && (!h || t.length < 300)) err('Без JS страница пустая', p); const dead = []; for (const k of ['search', 'like', 'adult']) if (await g.locator(qa(k)).first().isVisible().catch(() => false)) dead.push(k); if (dead.length) warn('Без JS видны неработающие элементы: ' + dead.join(', '), p); if (p === 'kniga.html') { const all = N(t); const miss = need['3-admin.txt'].filter(x => x.length > 3 && !all.includes(N(x))).length, body = N(await g.locator('main').first().textContent()); if (miss && need['3-admin.txt'].some(x => !body.includes(N(x)))) err('Без JS в книге нет части команд', p) } await g.close() } await c.close();
    const m = await mk({ reducedMotion: 'reduce' }); for (const p of PAGES.filter(x => REF[x])) { const g = await open(m, p, { wait: 250 }); const r = await g.evaluate(() => ({ run: document.getAnimations().filter(a => a.playState === 'running').length, sm: getComputedStyle(document.documentElement).scrollBehavior })); if (r.run) err(`При «меньше движения» работают анимации: ${r.run}`, p); if (r.sm === 'smooth') err('При «меньше движения» осталась плавная прокрутка', p); await g.close() } await m.close();
  });

  // ---------- запуск
  const lc = await mk(), lab = await lc.newPage(); await lab.goto('about:blank');
  const q = [fullJob, newsJob, urlJob, plainJob, ...['kniga.html', 'rp.html'].filter(has).map(listJob), ...[...PAGES, ...['404.html', 'vidzhet.html', 'chitat.html'].filter(has)].sort((a, b) => fs.statSync(path.join(DIR, b)).size - fs.statSync(path.join(DIR, a)).size).map(pageJob)];
  await Promise.all(Array.from({ length: 5 }, async () => { while (q.length) await q.shift()() }));

  // ---------- 7. ссылки, повторы, вес
  for (const [m, n] of [[titles, 'title'], [descs, 'description']]) for (const k in m) if (m[k].length > 1) err(`Одинаковый ${n}: «${cut(k)}»`, m[k].join(', '));
  for (const l of links) {
    if (!l.h || l.h === '#' || /^javascript:/.test(l.h)) { err(`Пустая ссылка «${l.t}»`, l.p); continue } if (l.blank) warn('target="_blank" без rel="noopener"', l.p);
    const u = new URL(l.h, l.p === '404.html' ? O : O + l.p), own = u.origin + '/' === O || u.href.startsWith(SITE); if (!own) { if (u.protocol === 'http:') err('Ссылка по http: ' + l.h, l.p); continue }
    const f = decodeURI(u.pathname).slice(1) || 'index.html'; if (!has(f)) { err('Битая ссылка на ' + f, l.p); continue } const h = decodeURIComponent(u.hash.slice(1)); if (h && ids[f] && !ids[f].has(h)) err('Ссылка на место, которого нет на странице', `${l.p} → ${l.h}`);
  }
  for (const p in OLD) if (ids[p]) { const miss = OLD[p].filter(x => !ids[p].has(x)); if (miss.length) err('Пропали якоря старых ссылок: ' + miss.map(x => '#' + x).join(' '), p) }
  const gz = b => require('zlib').gzipSync(b).length;
  for (const p of PAGES) if (sizes[p]) { let s = gz(fs.readFileSync(path.join(DIR, p))); for (const u of new Set(sizes[p])) if (u.startsWith(O)) { const f = decodeURI(new URL(u).pathname.slice(1)); inbound.add(f); if (has(f)) { const b = fs.readFileSync(path.join(DIR, f)); s += /\.(js|css|svg|json)$/.test(f) ? gz(b) : b.length } } const kb = Math.round(s / 1024); if (kb > 500) err('До прокрутки грузится больше 500 КБ', `${p} ${kb} КБ`) }
  for (const f of files) if (/\.(webp|png|jpe?g|avif|gif)$/i.test(f)) { const kb = Math.round(fs.statSync(path.join(DIR, f)).size / 1024); if (kb > 400) err('Картинка тяжелее 400 КБ', `${f} ${kb} КБ`); else if (kb > 200) warn('Картинка тяжелее 200 КБ', `${f} ${kb} КБ`); if (!inbound.has(f) && !f.startsWith('knizhki/str/')) warn('Картинка нигде не используется (на неё могут вести старые посты)', f) }
  await br.close(); srv.close();

  const show = (m, t) => { if (!m.size) return; console.log(`\n${t}: ${m.size}`); let i = 0; for (const [k, s] of m) { const a = [...s]; console.log(` ${++i}. ${k}`); if (a.length) console.log(`     ${a.slice(0, 6).join('; ')}${a.length > 6 ? `; и ещё ${a.length - 6}` : ''}`) } };
  show(found.E, 'ОШИБКИ'); show(found.W, 'ПРЕДУПРЕЖДЕНИЯ');
  console.log(`\nСтраниц: ${PAGES.length}, служебных: ${html.length - PAGES.length}. Команд сверено: ${Object.values(need).map(a => a.length).join(' + ')}, РП-действий: ${found.rp ?? 'нет slova.json'}. Время: ${((Date.now() - t0) / 1000).toFixed(0)} с.`);
  const bad = found.E.size + (arg.includes('--strict') ? found.W.size : 0); console.log(bad ? `ИТОГ: не готово, ошибок ${found.E.size}, предупреждений ${found.W.size}` : `ИТОГ: ошибок нет, предупреждений ${found.W.size}`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('Проверка сломалась:', e); process.exit(2) });
