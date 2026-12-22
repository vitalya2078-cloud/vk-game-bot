// Каркас: вход, шапка, вкладки, история и выбор экрана после ответа (design §0-1).
import * as core from "./core.js";
import { VK, vkAllow, vkInit } from "./vk.js";
import { h, disk, confirmBox, icon, img, num, store, subscribe, press, say, refresh, toast, sheet, closeSheets, closeTop, sheetOpen, call, setSession, isBusy, calm } from "./core.js";
import { paintScene, tabDot } from "./places.js";
import { renderView, viewTitle, parentPress } from "./view.js";
import { words } from "./lines.js";
import { screens as mine, settingsSheet, isNewbie } from "./screens-a.js";
import { ERRORS } from "./texts.js";

const $ = (s) => document.querySelector(s);
const app = $("#app"), top = $(".top"), scene = $(".scene"), page = $(".page"), tabs = $(".tabs");

/** Экраны соседнего модуля. Не загрузился - игра живёт на общем рендере. */
const screens = { ...mine };
try { Object.assign(screens, (await import("./screens-b.js")).screens); } catch (e) { console.warn("screens-b:", e.message); }

const TABS = [["camp", "lantern", "Лагерь"], ["map", "hunt", "Бой"], ["hero", "hero", "Герой"], ["town", "town", "Город"], ["people", "guild", "Люди"]];
const FIGHT = new Set(["go", "act", "trS", "trG", "hnF", "rdX", "map"]);
/** Что вернул сервер -> чей экран. */
const BY_AT = { map: "map", hero: "hero", bag: "hero", shop: "town", tri: "tower", nx: "camp", tut: "camp" };
/** Дело сделано, а бот отвечает целым экраном: у нас это видно на своём (вещи вспыхнут, полоска дольётся). */
const DONE = { eq: "hero", eqB: "hero", sell: "hero", junk: "hero" };
const BARE = new Set(["gate", "class", "name", "newbie"]);

let cur = { id: "", screen: null, view: null, over: false }, tab = "camp";
let item = null; // лист вещи: { sheet, root }
let hint = null; // лист с вопросом вместо экрана
const scrolls = {};
const notes = [];

// ---------------- контекст экрана ----------------

function ctxOf(extra = {}) {
  return {
    state: store.state, prev: store.prev, view: cur.view, snack: "", p: null, scene,
    press: (p, o) => press(p, o), say: (t, o) => say(t, o), go, openView, back, ...extra,
  };
}

/** Что показать, если у экрана нет своей реализации или он сломался. */
const plain = {
  id: "view",
  render(root, ctx) {
    const v = ctx.view, low = v?.pic;
    if (low) paintScene(ctx, { pic: v.pic, low: true });
    root.append(h("div", { class: "crumb" },
      h("button", { class: "btn btn--icon", type: "button", aria: { label: "Назад" }, on: { click: up } }, icon("back")),
      h("h1", { class: "h1 grow", text: v ? viewTitle(v) : TABS.find((t) => t[0] === tab)?.[2] ?? "Эльтар" })));
    if (v) root.append(renderView(v, ctx, { title: false }));
    else root.append(h("div", { class: "empty" }, h("span", { class: "empty__sign" }, icon("book")), h("p", { text: ERRORS.bad[1] }),
      h("button", { class: "btn btn--primary", type: "button", text: ERRORS.back, on: { click: () => go("camp") } })));
  },
};

function show(id, { view = cur.view, ctx, keep = false } = {}) {
  const same = cur.id === id && cur.screen, sc = id === "view" ? plain : screens[id] ?? plain;
  const sameView = same && id === "view" && cur.view?.at === view?.at;
  const y = scrollY;
  if (!same) {
    if (cur.id) { scrolls[cur.id] = y; try { cur.screen?.leave?.(); } catch (e) { console.error(e); } }
    closeSheets();
  }
  cur = { id, screen: sc, view, over: false };
  if (TABS.some((t) => t[0] === (sc.tab ?? id))) tab = sc.tab ?? id;
  const c = ctxOf({ ...ctx, view });
  frame();
  if (same && sc.update && !keep) { guarded(() => sc.update(c), c); }
  else {
    idleScene();
    page.replaceChildren();
    page.removeAttribute("aria-busy");
    page.dataset.screen = id;
    page.style.minHeight = same ? page.offsetHeight + "px" : "";
    guarded(() => sc.render(page, c), c);
    page.style.minHeight = "";
    if (same && (id !== "view" || sameView)) scrollTo(0, y);
    else {
      scrollTo(0, id === "view" ? 0 : scrolls[id] ?? 0);
      if (!calm()) { page.classList.remove("is-in"); void page.offsetWidth; page.classList.add("is-in"); }
      page.focus({ preventScroll: true });
    }
  }
  arm();
  flushNotes();
}
function guarded(fn, c) {
  try { fn(); } catch (e) {
    console.error(e);
    idleScene();
    page.replaceChildren();
    if (cur.screen !== plain) plain.render(page, c);
  }
}

function idleScene() {
  const land = store.state?.map?.find((l) => l.current);
  paintScene({ scene }, { pic: land?.pic ?? "loc_3" });
  scene.classList.add("scene--idle");
}

function go(id) {
  if (!store.state?.hero) return;
  if (id === "map" && store.state.battle) id = "battle";
  if (cur.id === id && !sheetOpen()) { scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); return; }
  closeSheets();
  show(id, { view: null });
}
function openView(view) { if (view) show("view", { view }); }
function back() {
  if (closeTop()) return;
  if (cur.id === "battle") return go("camp");
  if (TABS.some((t) => t[0] === cur.id)) return go("camp");
  up();
}

/** Стрелка экрана: к родителю внутри раздела, иначе на вкладку. Нет связи - на вкладку в любом случае. */
async function up() {
  const p = cur.id === "view" && parentPress(cur.view);
  if (!p || !(await press(p))) go(tab);
}

// ---------------- выбор экрана после ответа ----------------

function route(a) {
  const s = a.state, p = a.p, act = p?.a, ctx = { snack: a.snack, p };
  // приветствие нового героя здесь уже сказано вступлением, а до Лагеря оно успевает устареть
  if (a.notes?.length) notes.push(...a.notes.filter((t) => !/Летописец открывает новую страницу/.test(t)));
  if (!s?.hero) { settle(a); return show("class", { ctx, view: a.view }); }
  if (s.hero.askName) { settle(a); return show("name", { ctx, view: a.view }); }

  const ended = a.op === "press" && act === "act" && a.prev?.battle && !s.battle;
  if (ended) {
    if (screens.battle) {
      cur.view = a.view;
      show("battle", { ctx, view: a.view });
      cur.over = true;
      return;
    }
    settle(a);
    return show("view", { ctx, view: a.view });
  }
  if (s.battle && (FIGHT.has(act) || cur.id === "battle" || !cur.id || BARE.has(cur.id))) {
    if (cur.id !== "battle") toast(""); // прежняя всплывашка закрыла бы имя врага
    settle(a);
    return show("battle", { ctx, view: a.view });
  }
  if (cur.id === "battle" && a.op === "state") {
    frame();
    if (cur.over) return;
    show(isNewbie(s) ? "newbie" : "map", { view: null });
    if (!a.prev?.battle) return;
    // ход дошёл, а ответ нет: чем кончилось, видно по здоровью и кошельку
    const was = a.prev.hero, gold = s.hero.gold - was.gold, fell = s.hero.hp <= 1;
    toast((a.lost ? "Бой закончился, пока связи не было" : "Этот бой уже закончен") + (fell ? ": победил враг" : gold > 0 ? `: победа, +${num(gold)} золота` : ""), fell ? "" : "gold");
    return;
  }

  const v = a.view;
  // вместо боя пришёл вопрос («Всё равно в бой») или свой экран автобоя: показываем листом
  if (v && act === "go" && !s.battle && (cur.id !== "battle" || cur.over)) {
    settle(a);
    if (cur.id === "battle") show(isNewbie(s) ? "newbie" : "map", { view: null });
    frame();
    return ask(v, ctx);
  }
  if (isNewbie(s)) { settle(a); return show("newbie", { ctx, view: v }); }
  settle(a);
  if (BARE.has(cur.id) || !cur.id) return show("camp", { ctx, view: null });
  if (a.op === "state" || !v) return stay(ctx);

  if (v.at === "it" && screens.item) return showItem(v, ctx);
  if (a.snack && DONE[act]) { closeSheets(); return show(DONE[act], { ctx, view: null }); }
  if (a.snack && act === "drink" && ["hero", "map", "gear"].includes(p.r)) {
    if (p.r === "hero" && cur.id !== "battle" || cur.id === "map") return stay(ctx);
    return show(p.r === "gear" ? "hero" : "map", { ctx, view: null });
  }
  const own = BY_AT[v.at];
  if (own && screens[own]) return show(own, { ctx, view: v });
  closeSheets();
  show("view", { ctx, view: v });
}

/** Экран тот же, поменялись только числа. */
function stay(ctx) {
  frame();
  if (item) paintItem(ctx, item.view);
  if (cur.id === "view" || BARE.has(cur.id)) return;
  const sc = cur.screen, c = ctxOf({ ...ctx, view: cur.view });
  if (sc?.update) guarded(() => sc.update(c), c); else show(cur.id, { ctx });
}

function settle(a) {
  const gift = a.p?.a === "tut" && a.snack && a.prev?.hero?.tut?.gift;
  if (a.snack && !cur.screen?.snack?.(ctxOf({ snack: a.snack, p: a.p, view: a.view }))) toast(gift ? "Подарок ваш: " + words(gift) : words(a.snack), gift ? "gold" : mood(a.snack));
  const was = a.prev?.hero, is = a.state?.hero;
  if (was && is && was.num === is.num && is.level > was.level && !a.prev.battle) { toast(`Уровень ${is.level}! Раны затянулись`, "gold"); core.vibrate([40, 60, 40]); }
}
const mood = (t) => /не хвата|нельзя|мало|нет[ .!]|не |только|пуст|устарел|рано|уже|занят|заверш/i.test(t) ? "" : /\+|получ|наград|подар/i.test(t) ? "gold" : "good";

/** Экран листом поверх текущего. Любой ответ, который ведёт на другой экран, лист закроет. */
function ask(view, ctx) {
  closeSheets();
  hint = sheet(renderView(view, ctxOf({ ...ctx, view }), { title: false }), { title: viewTitle(view, "Вы уверены?"), onClose: () => { hint = null; } });
}

function showItem(view, ctx) {
  if (!item) {
    if (cur.id !== "hero" && cur.id !== "view" && screens.hero) show("hero", { view: null });
    closeSheets();
    const root = h("div", { class: "stack" });
    item = { root, view };
    item.sheet = sheet(root, { title: viewTitle(view), onClose: () => { screens.item?.leave?.(); item = null; } });
  }
  item.view = view;
  frame();
  paintItem(ctx, view);
}
function paintItem(ctx, view) {
  const c = ctxOf({ ...ctx, view });
  item.root.replaceChildren();
  try { screens.item.render(item.root, c); } catch (e) { console.error(e); item?.root.replaceChildren(renderView(view, c, { title: false })); }
}

/** Вести, которые бот прислал бы отдельным сообщением: по одной, и никогда поверх боя. */
function flushNotes() {
  if (!notes.length || BARE.has(cur.id) || cur.id === "battle" || sheetOpen() || !store.state?.hero) return;
  const text = notes.shift();
  const v = { at: "note", text, rows: [] };
  const s = sheet(renderView(v, ctxOf(), { title: false }), {
    title: viewTitle(v), onClose: () => setTimeout(flushNotes, 300),
    foot: h("button", { class: "btn btn--primary btn--wide", type: "button", text: "Понятно", on: { click: () => s.close() } }),
  });
}

// ---------------- шапка и вкладки ----------------

let topMode = "", ui = {};
function frame() {
  const s = store.state, hero = s?.hero, bare = BARE.has(cur.id) || !hero, fight = cur.id === "battle";
  app.classList.toggle("is-bare", bare);
  app.classList.toggle("is-battle", fight);
  app.classList.toggle("no-tabs", bare || (hero && isNewbie(s)));
  const land = fight && s.battle ? s.battle.loc : s?.map?.find((l) => l.current)?.id;
  if (land) app.dataset.land = land;
  top.hidden = !hero || cur.id === "gate" || cur.id === "class" || cur.id === "name" || (cur.id === "newbie" && !(hero.tut?.i > 0 || hero.tut?.ready));
  tabs.hidden = bare || fight || (hero && isNewbie(s));
  if (hero) { drawTop(s, fight); drawTabs(s); }
  drawRibbon(s, bare || fight);
  document.title = s?.battle ? "Бой ждёт - Хроники Эльтара" : "Хроники Эльтара";
}

/** Подарок первых шагов виден с любого экрана. */
let ribbon = null;
function drawRibbon(s, off) {
  const t = s?.hero?.tut, on = !off && t?.ready && !isNewbie(s) && cur.id !== "camp";
  app.classList.toggle("has-ribbon", !!on);
  ribbon?.remove();
  ribbon = null;
  if (!on) return;
  const b = h("button", { class: "btn btn--primary btn--wide", type: "button", on: { click: () => press(t.p, { from: b }) } }, icon("chest"), "Подарок ждёт");
  app.append(ribbon = h("div", { class: "ribbon" }, b));
}

function coin(ic, kind) {
  const n = h("span");
  const el = h("button", { class: "coin " + kind, type: "button" }, icon(ic), n);
  return { el, n };
}
function drawTop(s, fight) {
  const x = s.hero, mode = fight ? "fight" : "all";
  if (topMode !== mode) {
    topMode = mode;
    ui = { gold: coin("gold", ""), gem: coin("gem", "coin--gem"), energy: coin("energy", "coin--energy") };
    ui.gold.el.addEventListener("click", () => toast(`Золото: ${full(store.state.hero.gold)}`, "gold"));
    ui.gem.el.addEventListener("click", () => toast(`Кристаллы: ${full(store.state.hero.gems)}`, "gold"));
    ui.energy.el.addEventListener("click", () => toast(energyText()));
    if (fight) {
      ui.name = h("b", { class: "top__name" });
      ui.turn = h("span", { class: "small muted" });
      top.replaceChildren(
        h("button", { class: "btn btn--icon", type: "button", aria: { label: "Свернуть бой, он подождёт" }, on: { click: () => go("camp") } }, icon("back")),
        h("div", { class: "top__fight" }, ui.name, ui.turn),
        h("div", { class: "top__purse top__purse--row" }, ui.energy.el, ui.gold.el, ui.gem.el));
    } else {
      ui.face = h("button", { class: "face", type: "button", on: { click: () => go("hero") } }, h("img", { alt: "" }), h("span", { class: "face__lvl" }));
      const line = (cls, ic, lag, name) => {
        const n = h("span"), more = h("span", { class: "bar__more" });
        const b = h("button", { class: "bar bar--num " + cls, type: "button" }, lag && h("i", { class: "bar__lag" }), h("span", { class: "bar__num" }, h("span", null, icon(ic), n), more));
        return { b, n, more, name };
      };
      ui.hp = line("", "hp", true, "Здоровье");
      ui.en = line("bar--energy", "energy", false, "Энергия");
      ui.hp.b.addEventListener("click", () => tapHp(ui.hp.b));
      ui.en.b.addEventListener("click", () => press({ a: "refill" }, { from: ui.en.b }));
      top.replaceChildren(ui.face, h("div", { class: "top__bars" }, ui.hp.b, ui.en.b), h("div", { class: "top__purse" }, ui.gold.el, ui.gem.el),
        h("button", { class: "top__menu", type: "button", aria: { label: "Поиск и настройки" }, on: { click: () => settingsSheet(ctxOf(), { logout }) } }, icon("gear")));
    }
  }
  roll(ui.gold.n, x.gold); roll(ui.gem.n, x.gems); roll(ui.energy.n, x.energy);
  ui.gold.el.setAttribute("aria-label", `Золото: ${full(x.gold)}`);
  ui.gem.el.setAttribute("aria-label", `Кристаллы: ${full(x.gems)}`);
  ui.energy.el.setAttribute("aria-label", `Энергия: ${x.energy} из ${x.energyMax}`);
  if (fight) {
    const b = s.battle;
    if (b) { ui.name.textContent = b.locName; ui.turn.textContent = b.tower ? `волна ${b.tower.wave}` : `ход ${b.turn}`; }
    return;
  }
  const pic = ui.face.firstChild, src = img("cls_" + x.cls);
  if (pic.getAttribute("src") !== src) pic.src = src;
  ui.face.style.setProperty("--v", Math.min(1, x.xp / Math.max(1, x.xpNeed)));
  ui.face.lastChild.textContent = x.level;
  ui.face.setAttribute("aria-label", `Ваш герой ${x.name}, уровень ${x.level}, опыт ${full(x.xp)} из ${full(x.xpNeed)}`);
  ui.hp.b.style.setProperty("--v", x.hp / x.maxHp);
  ui.hp.b.classList.toggle("is-low", x.hp / x.maxHp < .3);
  ui.hp.n.textContent = `${num(x.hp)}/${num(x.maxHp)}`;
  ui.hp.b.setAttribute("aria-label", `Здоровье: ${x.hp} из ${x.maxHp}`);
  ui.en.b.style.setProperty("--v", Math.min(1, x.energy / x.energyMax));
  ui.en.n.textContent = `${x.energy}/${x.energyMax}`;
  tick();
}
const full = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
const minsLeft = () => { const x = store.state?.hero; return x && x.energy < x.energyMax && x.energyIn > 0 ? x.energyIn - (Date.now() - store.at) / 60000 : 0; };
function energyText() {
  const x = store.state.hero, m = minsLeft();
  return `Энергия ${x.energy} из ${x.energyMax}` + (m > 0 ? `, +1 через ${Math.max(1, Math.ceil(m))} мин` : "");
}
/** Между запросами идёт только подпись. */
function tick() {
  if (!ui.en || topMode !== "all") return;
  const m = minsLeft();
  ui.en.more.textContent = m > 0 ? `+1: ${Math.max(1, Math.ceil(m))} мин` : "";
  ui.en.b.setAttribute("aria-label", energyText() + ". Восполнить");
}
async function tapHp(b) {
  const x = store.state.hero;
  if (x.hp >= x.maxHp) return toast("Здоровье полное", "good");
  if (x.potions && x.potions.small + x.potions.big > 0) return press({ a: "drink", r: "hero" }, { from: b });
  toast(x.hpIn ? `Раны затянутся через ${x.hpIn} мин. Зелий в сумке нет` : "Раны затягиваются сами");
}
/** Число не прыгает, а прокручивается к новому. */
function roll(el, to) {
  const from = el._n;
  el._n = to;
  cancelAnimationFrame(el._f);
  if (from === undefined || from === to || calm() || document.hidden) { el.textContent = num(to); return; }
  const t0 = performance.now();
  el.parentNode.classList.remove("is-up", "is-down");
  void el.offsetWidth;
  el.parentNode.classList.add(to > from ? "is-up" : "is-down");
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 600);
    el.textContent = num(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
    if (k < 1) el._f = requestAnimationFrame(step);
  };
  el._f = requestAnimationFrame(step);
}

function drawTabs(s) {
  if (!tabs.childElementCount) {
    for (const [id, ic, name] of TABS) {
      tabs.append(h("button", { class: "tab", type: "button", data: { t: id }, on: { click: () => go(id) } }, icon(ic), h("span", { text: name }), h("i", { class: "dot", hidden: true })));
    }
  }
  for (const b of tabs.children) {
    const id = b.dataset.t, on = id === tab, dot = tabDot(s, id) || (id === "map" && !!s.battle) || (id === "hero" && !s.battle && s.gear?.inv.some((i) => i.better)) || (id === "camp" && !!s.hero.tut?.ready);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    b.querySelector(".dot").hidden = !dot;
    b.setAttribute("aria-label", TABS.find((t) => t[0] === id)[2] + (dot ? ", есть новое" : ""));
  }
}

// ---------------- «назад» телефона ----------------
// Держим одну запасную запись, пока есть откуда возвращаться. Адрес не меняется.

let armed = false;
const deep = () => sheetOpen() || (!BARE.has(cur.id) && cur.id !== "camp" && !!cur.id);
function arm() { if (deep() && !armed) { armed = true; history.pushState({ in: 1 }, ""); } }
addEventListener("popstate", () => {
  if (!armed) return;
  armed = false;
  if (deep()) { back(); arm(); }
  else history.back(); // запись была лишней
});
document.addEventListener("sheets", () => { arm(); if (!sheetOpen()) setTimeout(flushNotes, 0); });

// ---------------- вход и выход ----------------

function gate(kind, retry) {
  armed = false;
  topMode = "";
  notes.length = 0;
  show("gate", { ctx: { kind, retry }, view: null, keep: true });
}

async function logout() {
  try { await call({ op: "logout" }); } catch { /* сессия и так забыта на устройстве */ }
  setSession(null);
  closeSheets();
  cur.id = "";
  gate("left");
}

async function login(k) {
  try {
    const old = store.session, was = disk.get("hero"), d = await call({ op: "login", k });
    setSession(d.session);
    store.state = store.prev = null;
    if (old) await swapHero(old, d.session, was);
  } catch (e) {
    if (e.code === "auth" || e.code === "bad") {
      if (!store.session) return gate("stale");
      toast("Ссылка уже погасла, но вход на этом устройстве ещё живой");
    } else return gate("net", () => login(k));
  }
  await start();
}

/** На устройстве уже был вход: другого героя без вопроса не подставляем, лишнюю сессию закрываем. */
async function swapHero(old, fresh, was) {
  const h = (await call({ op: "state" }).catch(() => null))?.state?.hero;
  const other = was && h && String(h.num) !== was;
  const keep = !other || await confirmBox({ title: "Сменить героя?", text: `Ссылка ведёт к герою «${h.name}». Сейчас на этом устройстве играет другой.`, yes: "Сменить", no: "Оставить прежнего" });
  setSession(keep ? old : fresh);
  await call({ op: "logout" }).catch(() => {});
  setSession(keep ? fresh : old);
}

async function start() {
  if (!store.session) return gate("guest");
  if (!(await refresh({ quiet: true })) && store.session && !store.state) gate("net", start);
}

/** Ключ из ссылки: сразу убираем из адреса, чтобы не остался в истории. */
function takeKey() {
  const k = new URLSearchParams(location.hash.slice(1)).get("k");
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  return k;
}
/** Внутри ВК ссылка не нужна: игрока подтверждает сам ВК. */
let vkAt = 0;
async function vkEnter() {
  if (!store.session) {
    vkAt = Date.now();
    try { setSession((await call({ op: "vk", q: VK.query })).session); }
    catch (e) { return e.code === "auth" || e.code === "bad" ? gate("vk") : gate("net", vkEnter); }
  }
  await start();
}
/** Один раз спросить, можно ли присылать вести: без разрешения сообщество молчит. */
async function askNews(s) {
  if (!VK || cur.id !== "camp" || sheetOpen() || (s?.hero?.level ?? 0) < 3 || disk.get("vk.news")) return;
  disk.set("vk.news", "1");
  if (await confirmBox({ title: "Присылать вести?", text: "Друзья, дуэли, полная энергия и подарки: Летописец напишет в сообщения ВКонтакте.", yes: "Присылать", no: "Не нужно" })) await vkAllow();
}

function enter() { if (VK) return vkEnter(); const k = takeKey(); return k ? login(k) : start(); }
addEventListener("hashchange", () => { if (VK) return; const k = takeKey(); if (k) { closeSheets(); cur = { id: "", screen: null, view: null }; login(k); } });

subscribe((a) => {
  if (a.state?.hero) disk.set("hero", String(a.state.hero.num));
  if (a.type === "auth" && VK && Date.now() - vkAt > 60000) return void vkEnter();
  if (a.type === "auth") { closeSheets(); return gate(VK ? "vk" : "ended"); }
  try { route(a); } catch (e) { console.error(e); if (a.view) show("view", { view: a.view }); }
  if (VK) setTimeout(askNews, 1200, a.state);
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && store.state && !isBusy() && Date.now() - store.at > 30000) refresh({ quiet: true });
});
setInterval(() => {
  if (document.hidden || !store.state?.hero) return;
  tick();
  const x = store.state.hero;
  // набежала энергия: перечитать, но не посреди хода
  if (cur.id !== "battle" && !isBusy() && x.energy < x.energyMax && x.energyIn > 0 && minsLeft() <= -0.1) refresh({ quiet: true });
}, 10000);

vkInit();
enter();
