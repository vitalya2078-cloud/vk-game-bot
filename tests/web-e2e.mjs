// Сквозная проверка сайта на стенде server/webdev.ts в настоящем браузере.
//   node tests/web-e2e.mjs [http://127.0.0.1:4190] [--shots папка] [--only 12] [--wide] [--vk] [--size 360x600]
// Новичок: ворота -> класс -> имя -> бой -> подарки -> Лагерь. Затем каждый раздел героями 1, 12, 60 и 200 уровня.
// Ловит: ошибки консоли, любую прокрутку и обрезанные экраны, потерянные слова и кнопки, мелкие кнопки, служебные слова на экране.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = require("/opt/node-tools/node_modules/playwright"); }
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const BASE = (args.find((a) => /^http/.test(a)) ?? "http://127.0.0.1:4190").replace(/\/$/, "");
const SHOTS = opt("--shots"), ONLY = opt("--only"), WIDE = args.includes("--wide"), VK = args.includes("--vk") ? `&vk=${WIDE ? "desktop_web" : "mobile_android"}` : "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SIZE = opt("--size")?.split("x").map(Number);
const view = SIZE ? { width: SIZE[0], height: SIZE[1] } : WIDE ? { width: 1280, height: 800 } : { width: 360, height: 740 };
const problems = [];
const bad = (where, what) => { problems.push(`${where}: ${what}`); console.log(`  ✗ ${where}: ${what}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let uid = 100000 + Math.floor(Math.random() * 1e8);

const browser = await pw.chromium.launch();
async function open(name) {
  const c = await browser.newContext({ viewport: view, locale: "ru-RU", ...(WIDE ? {} : { hasTouch: true, isMobile: true }) }), page = await c.newPage();
  page.where = name;
  if (VK) await page.addInitScript(() => { try { localStorage.setItem("eltar.vk.news", "1"); } catch { /* пустая страница */ } }); // вопрос о вестях проверяем отдельно
  page.on("console", (m) => { if (m.type() === "error" && !/status of (400|401|429)|INTERNET_DISCONNECTED/.test(m.text())) bad(page.where, "консоль: " + m.text().slice(0, 200)); });
  page.on("pageerror", (e) => bad(page.where, "ошибка: " + e.message));
  return page;
}
async function check(page) {
  await page.evaluate(() => Promise.all(document.querySelector(".page").getAnimations().map((a) => a.finished.catch(() => {})))); // выезд экрана закончился
  for (const x of await page.evaluate(() => {
    const out = [], d = document.documentElement, main = document.querySelector(".page");
    if (d.scrollWidth > innerWidth + 1) out.push(`горизонтальная прокрутка: ${d.scrollWidth}`);
    const seen = (e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden";
    for (const e of main.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (r.width && seen(e) && !e.closest(".cards,.sr,svg,[class*=scroll]") && (r.right > innerWidth + 2 || r.left < -2)) { out.push(`вылез за край: ${e.className} «${e.textContent.slice(0, 30)}»`); break; }
    }
    // игра живёт на одном экране: ни прокрутки, ни обрезанного
    if (d.scrollHeight > innerHeight + 1) out.push(`страница прокручивается: ${d.scrollHeight}`);
    const box = main.getBoundingClientRect(), base = document.querySelector(".tabs"), floor = base && !base.hidden && innerWidth < 960 && base.offsetWidth > base.offsetHeight ? base.getBoundingClientRect().top : innerHeight;
    if (box.bottom > floor + 1.5) out.push(`пульт ниже экрана на ${Math.round(box.bottom - floor)}`);
    for (const e of main.children) { const r = e.getBoundingClientRect(); if (r.height && seen(e) && r.bottom > floor + 1.5) { out.push(`не влезло по высоте: ${e.className} на ${Math.round(r.bottom - floor)}`); break; } }
    for (const e of document.querySelectorAll(".book")) {
      if (!seen(e)) continue;
      if (e.querySelector(".leaf.is-tall:not([hidden])")) out.push("неделимый блок выше страницы");
      const v = e.querySelector(".book__view"), l = e.querySelector(".leaf:not([hidden])");
      if (l && l.getBoundingClientRect().height > v.clientHeight + 2) out.push(`страница книги обрезана: ${l.offsetHeight} из ${v.clientHeight}, ${e.closest(".sheet") ? "лист" : main.dataset.screen} «${l.textContent.slice(0, 40)}»`);
    }
    const sc = document.querySelector(".is-stage > .scene");
    if (sc && seen(sc) && sc.offsetHeight < 84) out.push(`сцены почти не видно: ${sc.offsetHeight}`);
    for (const b of document.querySelectorAll(".btn,.tile,.go,.tab,.act,.ent.is-link,.medal")) {
      const r = b.getBoundingClientRect();
      if (seen(b) && r.width && (r.height < 43.5 || r.width < 40)) { out.push(`мелкая кнопка ${Math.round(r.width)}×${Math.round(r.height)} «${b.textContent.slice(0, 30)}»`); break; }
      if (seen(b) && !b.textContent.trim() && !b.getAttribute("aria-label")) { out.push(`кнопка без имени: ${b.className}`); break; }
      if (seen(b) && !b.matches('.act') && !b.querySelector('.dot') && b.scrollWidth > b.clientWidth + 3) { out.push(`подпись не влезла: «${b.textContent.slice(0, 40)}»`); break; }
    }
    const t = main.innerText, m = /undefined|\bNaN\b|\[object|\bnull\b|\[id\d+\||—/.exec(t);
    if (m) out.push(`служебное на экране: ${m[0]}`);
    if (!t.trim() && !document.querySelector(".is-battle")) out.push("пустой экран");
    return out;
  })) bad(page.where, x);
}
const shot = (page, name) => SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null;
const screen = (page) => page.evaluate(() => document.querySelector(".page").dataset.screen);
const login = async (page, q) => { await page.goto(`${BASE}/dev/login?u=${++uid}&${q}${VK}`); await page.waitForSelector(".page:not([aria-busy])"); };
/** Нажать так же, как это делает кнопка. Вернёт ответ сервера. */
const press = (page, p) => page.evaluate(async (p) => {
  const c = await import(new URL("./js/core.js", document.baseURI).href);
  for (let i = 0; i < 6; i++) { const r = await c.press(p); if (r) return { view: r.view, snack: r.snack }; await new Promise((f) => setTimeout(f, 1200)); }
  return null;
}, p);

async function newcomer() {
  const page = await open("новичок");
  await page.goto(BASE + "/");
  await page.waitForSelector("a.btn--main");
  if (!/^https:\/\/vk\.me\//.test(await page.getAttribute("a.btn--main", "href"))) bad("ворота", "кнопка ведёт не в бота");
  await check(page); await shot(page, "00-gate");
  await login(page, "lv=0");
  if (new URL(page.url()).hash) bad("вход", "ключ остался в адресе");
  await check(page); await shot(page, "01-intro");
  await page.click("text=Пропустить");
  for (let i = 0; i < 8; i++) { await sleep(230); await check(page); if (i < 2) await shot(page, `02-class${i}`); await page.click('[aria-label="Следующий класс"]'); }
  await page.click('[aria-label="Следующий класс"]');
  await page.click(".dock .btn--main");
  await page.waitForSelector("input.input"); await check(page);
  await page.fill("input.input", "аб"); await page.click(".btn--main");
  if ((await page.getAttribute("input.input", "aria-invalid")) !== "true") bad("имя", "короткое имя не отмечено");
  await page.fill("input.input", "Проверка"); await shot(page, "03-name"); await page.click(".btn--main");
  await page.waitForSelector("text=Навстречу вою"); await check(page); await shot(page, "04-porog");
  await page.reload(); await page.waitForSelector("text=Навстречу вою");
  await page.click("text=Навстречу вою");
  await page.waitForSelector(".is-battle .act"); await sleep(400); await check(page); await shot(page, "05-battle");
  for (let i = 0; i < 40 && await page.evaluate(async () => !!(await import(new URL("./js/core.js", document.baseURI).href)).store.state.battle); i++) {
    const hint = await page.$(".act.is-hint:not(:disabled)"), hit = hint ?? await page.$(".act--strike:not(:disabled)");
    await hit?.click({ timeout: 1500 }).catch(() => {});
    await sleep(500);
  }
  await sleep(1800); await check(page); await shot(page, "06-end");
  for (const [n, wait] of [["07-chest", 0], ["08-item", 0], ["09-gift", 0], ["10-daily", 0], ["11-gift", 0], ["12-camp", 0]]) {
    if (await screen(page) === "camp") break;
    const b = await page.$('.page .btn--main, .dock .btn--main, .btn:has-text("подарок")');
    if (!b) { bad("новичок", `нет главной кнопки перед ${n}`); break; }
    await b.click(); await sleep(700 + wait); page.where = n; await check(page); await shot(page, n);
  }
  if (await screen(page) !== "camp") bad("новичок", `не дошёл до Лагеря, остался на ${await screen(page)}`);
  await page.context().close();
}

const words = (s) => s.replace(/ - /g, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
async function hero(lv, cls) {
  const page = await open(`${lv} ур.`), tag = (k) => `${String(lv).padStart(3, "0")}-${k}`;
  await login(page, `lv=${lv}&cls=${cls}`);
  if (lv === 1) { // первые шаги закрывают разделы: проходим их нажатиями
    for (let i = 0; i < 60; i++) {
      const s = await page.evaluate(async () => { const { store } = await import(new URL("./js/core.js", document.baseURI).href), x = store.state; return { t: x.hero.tut, b: x.battle && { w: x.battle.wind?.k } }; });
      if (!s.b && (!s.t || s.t.i > 2)) break;
      await press(page, s.b ? { a: "act", x: s.b.w === "hit" ? "guard" : "hit" } : s.t.p);
      await sleep(420);
    }
    await page.reload(); await page.waitForSelector(".tab");
  }
  for (const t of ["camp", "map", "hero", "town", "people"]) {
    page.where = `${lv} ур., вкладка ${t}`;
    await page.click(`.tab[data-t="${t}"]`); await sleep(350);
    await check(page); await shot(page, tag("tab-" + t));
  }
  page.where = `${lv} ур., настройки`;
  await page.click(".top__menu"); await sleep(350); await shot(page, tag("settings")); await page.keyboard.press("Escape");
  const places = await page.evaluate(async () => (await import(new URL("./js/core.js", document.baseURI).href)).store.state.places.filter((x) => !x.locked).map((x) => ({ key: x.key, p: x.p })));
  const lost = await page.evaluate(async () => { const { GROUPS, IN_SETTINGS } = await import(new URL("./js/places.js", document.baseURI).href); return [...GROUPS.flatMap((g) => g[3].split(" ")), ...IN_SETTINGS]; });
  for (const { key, p } of places) {
    page.where = `${lv} ур., ${key}`;
    const t0 = Date.now(), r = await press(page, p);
    if (!r) { bad(page.where, "нет ответа"); continue; }
    await sleep(230);
    await check(page);
    if (!lost.includes(key) && !["map", "hero", "bag", "shop", "gm", "more", "gear", "web"].includes(key)) console.log(`  · ${key}: нет в таблице мест, лежит в «Ещё»`);
    if (r.view && await screen(page) === "view") {
      const got = await page.evaluate(() => [...document.querySelectorAll(".page, .sheet.is-open, .toasts")].map((x) => x.textContent + " " + [...x.querySelectorAll("*")].map((e) => e.children.length ? "" : e.textContent).join(" ")).join(" "));
      const gems = await page.evaluate(async () => (await import(new URL("./js/core.js", document.baseURI).href)).store.state.hero.gems);
      const have = new Set(words(got)), glued = got.toLowerCase(), hero = await page.evaluate(() => document.querySelector(".top").textContent);
      const gone = r.view.text.split("\n").filter((l) => !/^(✅ Шаг|🪙 Золото:|💎 Кристаллы:)/u.test(l)).flatMap(words).filter((w) => !have.has(w) && !glued.includes(w) && !hero.includes(w) && w !== String(gems) && !/^(золото|кристаллы|энергия|собой|у|вас|с|надеть)$/.test(w));
      if (gone.length) bad(page.where, "потеряны слова: " + [...new Set(gone)].slice(0, 8).join(", "));
      const need = r.view.rows.flat().filter((b) => !/^◀/.test(b.l) && !["nx", "cat", "card", "brg", "tut", "web"].includes(b.p?.a)).length, drawn = await page.evaluate(() => document.querySelectorAll(".view button:not(.cmd), .view a").length);
      if (drawn < need) bad(page.where, `кнопок ${drawn} из ${need}`);
    }
    // пролистать книгу до конца: каждая страница должна влезать
    for (let i = 0; i < 40 && await page.evaluate(() => { const b = [...document.querySelectorAll(".page .book,.sheet.is-open .book")].at(-1); const on = !!b?.turn(1); b?.getAnimations({ subtree: true }).forEach((a) => a.playState === "running" && a.effect.getTiming().iterations === 1 && a.finish()); return on; }); i++) await check(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag(key)}.png` });
    await sleep(Math.max(0, 440 - (Date.now() - t0))); // сервер отвечает не чаще 12 раз за 5 секунд
  }
  // назад из раздела, обрыв связи и повтор, выход
  page.where = `${lv} ур., назад`;
  await sleep(1000); await press(page, { a: "daily" }); await sleep(300); await page.goBack(); await sleep(600);
  if (await screen(page) === "view") bad(page.where, "кнопка «назад» не вернула на вкладку");
  page.where = `${lv} ур., связь`;
  await page.context().setOffline(true);
  await page.evaluate(async () => { await (await import(new URL("./js/core.js", document.baseURI).href)).press({ a: "q" }); });
  if (!await page.$(".netbar")) bad(page.where, "нет плашки «связь пропала»");
  await shot(page, tag("offline"));
  await page.context().setOffline(false); await sleep(1200);
  if (await page.$(".netbar")) { await page.click(".netbar .btn").catch(() => {}); await sleep(600); }
  if (await page.$(".netbar")) bad(page.where, "плашка не исчезла после повтора");
  page.where = `${lv} ур., выход`;
  await page.click('.tab[data-t="camp"]'); await sleep(250); await page.click(".top__menu"); await sleep(300);
  if (VK) { // в ВК выходить незачем: игрока подтверждает сам ВК
    if (await page.$("text=Выйти")) bad(page.where, "в ВК лишняя кнопка «Выйти»");
    return void await page.context().close();
  }
  await page.evaluate(() => { const b = document.querySelector(".sheet.is-open .book"); while (b?.turn(1)); });
  await page.click("text=Выйти"); await sleep(350); await page.click(".sheet.is-open >> nth=-1 >> .btn--negative >> nth=-1"); await sleep(500);
  if (await page.evaluate(() => localStorage.getItem("eltar.s")) || await screen(page) !== "gate") bad(page.where, "сессия не забыта");
  await page.context().close();
}

const t0 = Date.now();
const run = async (name, fn) => { try { await fn(); } catch (e) { bad(name, "проверка упала: " + String(e.message).split("\n")[0]); } };
await Promise.all([
  ...(ONLY ? [] : [run("новичок", newcomer)]),
  ...[[1, "mage"], [12, "ranger"], [60, "paladin"], [200, "berserk"]].filter(([l]) => !ONLY || ONLY.split(",").includes(String(l))).map(([l, c]) => run(`${l} ур.`, () => hero(l, c))),
]);
await browser.close();
console.log(problems.length ? `\nПроблем: ${problems.length}` : "\nВсё хорошо", `(${Math.round((Date.now() - t0) / 1000)} с)`);
process.exit(problems.length ? 1 : 0);
