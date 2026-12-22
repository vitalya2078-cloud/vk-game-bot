// Экраны: карта земель, башня, герой со снаряжением и сумкой, вещь, город. Бой - в battle.js.
import { tidy } from "./lines.js";
import { h, icon, img, num, call, press as rawPress, sheet, closeSheets, confirmBox, toast, calm, pick, vibrate } from "./core.js";
import { placeGroups, placeTile, placesOf, paintScene, rails } from "./places.js";
import { book } from "./book.js";
import { renderView } from "./view.js";
import { battle } from "./battle.js";
import { emptyCell, itemCell, itemSub, statIcon } from "./items.js";
import { play } from "./sfx.js";
import { EMPTY, LANDS, SECTIONS } from "./texts.js";

const btn = (text, on, cls = "", ic) => h("button", { class: "btn " + cls, type: "button", on: { click: on } }, ic && icon(ic), typeof text === "string" ? h("span", { text }) : text);
const go = (ctx, p) => (e) => ctx.press(p, { from: e.currentTarget });
const bar = (v, cls = "") => h("span", { class: "bar " + cls, style: { "--v": Math.max(0, Math.min(1, v)) } });
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
const mins = (m) => m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ""}`;

// ---------------- карта ----------------

let pickLand = 0; // выбранная земля
const map = {
  id: "map", tab: "map", stage: true,
  render(root, ctx) { pickLand = 0; this.root = root; draw(root, ctx); },
  update(ctx) { draw(this.root, ctx); },
};
function draw(root, ctx) {
  const { state } = ctx, open = state.map.filter((l) => l.open), next = state.map.find((l) => !l.open);
  const l = open.find((q) => q.id === pickLand) ?? open.find((q) => q.current) ?? open.at(-1);
  pickLand = l.id;
  paintScene(ctx, { pic: l.pic, title: l.name, sub: LANDS[l.id]?.mood ?? l.about, land: l.id });
  rails(ctx, "map", "trials", "heroes");
  const step = (d) => { const to = open[open.indexOf(l) + d]; if (to) { pickLand = to.id; draw(root, ctx); } };
  let x0 = null;
  ctx.scene.ontouchstart = (e) => { x0 = e.touches[0].clientX; };
  ctx.scene.ontouchend = (e) => { const dx = x0 === null ? 0 : e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1); };

  const meet = state.next?.find((n) => n.p?.a === "rd");
  const signal = state.auto ? h("button", { class: "go", type: "button", on: { click: go(ctx, { a: "ab" }) } }, icon("auto"), h("span", null, h("b", { text: "Герой в пути" }), h("span", { text: !state.auto.left ? "Автобой идёт" : state.auto.unit === "min" ? `Вернётся через ${mins(state.auto.left)}` : `Осталось ${state.auto.left} ${plural(state.auto.left, "бой", "боя", "боёв")}` })), icon("next"))
    : meet ? h("button", { class: "go mmeet", type: "button", on: { click: go(ctx, meet.p) } }, icon("lantern"), h("span", null, h("b", { text: "Вас кто-то ждёт" }), h("span", { text: meet.why || SECTIONS.rd })), icon("next")) : null;
  root.replaceChildren(...[
    trail(ctx, root, open, next, l), signal,
    h("p", { class: "line mfacts" }, h("span", { class: "grow", text: l.mobs ? `Враги ${l.mobs[0]}-${l.mobs[1]} ур.` : "" }), h("span", { class: "tag" }, icon("energy"), "бой за 1")),
    l.boss && h("div", { class: "meter mboss" }, h("p", { class: "meter__cap" }, h("span", { text: l.boss.name }), h("b", { text: l.bossReady ? "ждёт вызова" : l.bossDone ? `повержен, снова через ${Math.max(0, l.boss.need - l.boss.done)}` : `${l.boss.done} из ${l.boss.need}` })), bar(l.boss.done / l.boss.need)),
    ...fightButtons(ctx, l),
  ].filter(Boolean));
}
/** Тропа: пять ближайших земель, выбранная в середине. */
function trail(ctx, root, open, next, l) {
  const all = next ? [...open, next] : open, i = all.indexOf(l), from = Math.max(0, Math.min(i - 2, all.length - 5));
  return h("nav", { class: "trail", aria: { label: "Карта земель" } }, all.slice(from, from + 5).map((q) => {
    const sign = !q.open ? "lock" : q.bossReady ? "boss" : q.bossDone ? "check" : null;
    return h("button", { class: "spot" + (q === l ? " is-here" : "") + (q.open ? "" : " is-shut"), type: "button", data: { land: q.id }, aria: { current: q === l ? "true" : null, disabled: q.open ? null : "true", label: `${q.name}, ${q.open ? `уровни ${q.mobs?.[0] ?? q.minLevel}-${q.mobs?.[1] ?? ""}${q.bossReady ? ", босс ждёт" : ""}` : `откроется с ${q.minLevel} уровня`}` },
      on: { click: () => { if (!q.open) return toast(`${q.name}: с ${q.minLevel} уровня`); pickLand = q.id; draw(root, ctx); } } },
    h("img", { src: img(q.pic), alt: "" }), sign && h("span", { class: "spot__sign" }, icon(sign)));
  }));
}
function fightButtons(ctx, l) {
  const { state } = ctx, x = state.hero, hp = x.hp / x.maxHp, pots = (x.potions?.small ?? 0) + (x.potions?.big ?? 0);
  if (state.auto) return [btn("К автобою", go(ctx, { a: "ab" }), "btn--main btn--wide", "auto")];
  if (x.energy < 1) {
    const free = ["fsh", "gather"].map((k) => state.places.find((p) => p.key === k && !p.locked)).filter(Boolean);
    return [btn(`Привал: бой через ${mins(x.energyIn || 1)}`, () => toast("Силы вернутся сами, по одной"), "btn--wide", "clock"), free.length && h("div", { class: "row" }, free.map((p) => btn(p.name, go(ctx, p.p), "", p.key === "fsh" ? "fish" : "key")))].filter(Boolean);
  }
  if (hp < .15) {
    const out = [pots ? btn("Выпить зелье", go(ctx, { a: "drink", r: "map" }), "btn--main btn--wide", "potion") : btn("Купить зелье", go(ctx, { a: "shP" }), "btn--main btn--wide", "potion")];
    out.push(h("p", { class: "small bad", text: `Сил почти нет.${x.hpIn ? ` Раны затянутся через ${mins(x.hpIn)}` : ""}` }));
    return out;
  }
  const fight = { a: "go", l: l.id }, first = l.bossReady && !l.bossDone;
  const a = btn("В бой", go(ctx, fight), first ? "btn--wide" : "btn--main btn--wide", "strike");
  const b = l.bossReady && btn("Бросить вызов", go(ctx, l.boss?.p ?? { a: "go", l: l.id, b: 1 }), first ? "btn--main btn--wide" : "btn--negative btn--wide", "boss");
  return [h("div", { class: "mduel" }, first ? b : a, first ? a : b), hp < .3 && h("p", { class: "small warn", text: "Вы ранены. Лучше сначала подлечиться" })].filter(Boolean);
}
// ---------------- башня ----------------

const tower = {
  id: "tower", tab: "map",
  render(page, ctx) {
    const root = h("div", { class: "stack" });
    const { state, view } = ctx, t = state.tower ?? { best: 0, left: 0, energy: 3 }, x = state.hero;
    paintScene(ctx, { pic: "loc_99", title: "Башня Испытаний", sub: LANDS[99].mood, land: 99, low: true });
    const free = t.left >= 99, no = t.left < 1 ? "Башня закрыта до полуночи по Москве" : x.energy < t.energy ? `Нужно ${t.energy} энергии, у вас ${x.energy}.${x.energyIn ? ` Хватит через ${mins(x.energyIn + (t.energy - x.energy - 1) * 4)}` : ""}` : "";
    const lines = (view?.text ?? "").split("\n"), part = (head) => { const i = lines.findIndex((s) => s.includes(head)); if (i < 0) return []; const e = lines.findIndex((s, j) => j > i && !s.trim()); return lines.slice(i + 1, e < 0 ? undefined : e); };
    const rules = part("📜 Правила").map((s) => s.replace(/^•\s*/, "")), top = part("🏆 Лучшие"), links = (view?.rows ?? []).flat().filter((r) => r.p?.a === "top");
    root.append(h("section", { class: "panel panel--rich stack tgate" },
      h("p", { class: "bwaves" }, t.best ? h("b", { text: num(t.best) }) : null, h("span", { text: t.best ? `${plural(t.best, "волна", "волны", "волн")}, ваш рекорд` : "Первое восхождение впереди" })),
      free ? null : h("p", { class: "ttries", aria: { label: `Попыток сегодня: ${t.left}` } }, h("span", { class: "muted small", text: "Попыток сегодня" }), h("b", { text: t.left })),
      btn(no ? "Войти" : h("span", null, "Войти", h("small", { text: `за ${t.energy} энергии, здоровье восполнится` })), no ? () => toast(no) : go(ctx, { a: "trS" }), "btn--main btn--wide", "tower"),
      no && h("p", { class: "small warn", text: no })));
    if (no) root.querySelector(".btn--main").setAttribute("aria-disabled", "true");
    if (rules.length) root.append(h("section", { class: "panel" }, h("h2", { class: "panel__head h2" }, icon("book"), h("span", { text: "Правила" })), h("ul", { class: "log" }, rules.map((s) => h("li", { text: s })))));
    if (top.length) root.append(h("section", { class: "panel" }, h("h2", { class: "panel__head h2" }, icon("crown"), h("span", { text: "Лучшие" })), top.map((s) => h("p", { class: "tline", text: s }))));
    root.append(h("div", { class: "row is-pin" }, links.map((r) => btn("Топ башни", go(ctx, r.p), "", "crown")), btn("К карте", () => ctx.go("map"), "", "map")));
    page.append(book(root, { fill: true, key: "tower" }));
  },
};

// ---------------- герой ----------------

let sub = "gear", filter = "", heroRoot = null;
const hero = {
  id: "hero", tab: "hero",
  render(root, ctx) { heroRoot = root; paintHero(root, ctx); },
  update(ctx) {
    const old = ctx.prev, a = ctx.p?.a;
    paintHero(heroRoot, ctx);
    if (!old?.gear || !(a === "eq" || a === "eqB" || a === "fgT" || a === "fg")) return;
    // изменённые ячейки вспыхивают по очереди
    let n = 0;
    ctx.state.gear.slots.forEach((s, i) => {
      const was = old.gear.slots[i]?.item;
      if (!s.item || (was?.i === s.item.i && was.up === s.item.up)) return;
      const c = heroRoot.querySelector(`[data-slot="${s.slot}"] .cell`);
      if (c && !calm()) c.animate([{ transform: "scale(1)" }, { transform: "scale(1.22)", offset: .35 }, { transform: "scale(1)" }], { duration: 420, delay: n * 110, easing: "cubic-bezier(.2,.75,.25,1)" });
      n++;
    });
    if (n) { play("block"); vibrate(20); }
    const was = old.hero.power, is = ctx.state.hero.power, el = heroRoot.querySelector(".hpower b");
    if (el && was !== is) {
      if (!calm()) { const t0 = performance.now(), f = (t) => { const k = Math.min(1, (t - t0) / 700); el.textContent = num(Math.round(was + (is - was) * (1 - (1 - k) ** 3))); if (k < 1 && el.isConnected) requestAnimationFrame(f); }; requestAnimationFrame(f); }
      if (is > was) heroRoot.querySelector(".hpower")?.append(h("span", { class: "good", text: "+" + num(is - was) }));
    }
  },
  leave() { heroRoot = null; },
};
function paintHero(root, ctx) {
  const { state } = ctx, x = state.hero, g = state.gear, fight = !!state.battle;
  paintScene(ctx, { pic: "cls_" + x.cls, title: x.name, sub: `${x.clsName}, ${x.level} уровень${x.title ? `, «${x.title}»` : ""}` });
  ctx.scene.classList.add("scene--wide");
  const grow = placesOf(state, "hero", "growth").some((p) => p.dot && !p.locked);
  const tabs = h("div", { class: "htabs", role: "tablist" }, [["gear", "Герой", false], ["bag", "Сумка", g.inv.some((i) => i.better)], ["stats", "Свойства", false], ["grow", "Рост", grow]].map(([id, name, dot]) =>
    h("button", { class: "htab", type: "button", role: "tab", aria: { selected: String(sub === id) }, on: { click: () => { sub = id; filter = ""; paintHero(root, ctx); } } }, h("span", { text: name }), dot && sub !== id && h("i", { class: "dot" }))));
  const power = h("p", { class: "hpower" }, icon("power"), h("span", { class: "muted", text: "Сила" }), h("b", { text: num(x.power) }));
  if (sub === "grow") {
    return void root.replaceChildren(tabs, book(h("div", { class: "stack" }, placeGroups(ctx, "hero").map((q) => q.lastElementChild)), { fill: true, key: "hero-grow" }));
  }
  if (sub === "stats") return void root.replaceChildren(tabs, power, book(h("div", { class: "stack" }, stats(x)), { fill: true, key: "hero-stats" }));
  const slot = (s) => h("div", { class: "hslot", data: { slot: s.slot } }, s.item ? itemCell(s.item, { on: () => openItem(ctx, s.item, s) }) : emptyCell(s, () => { sub = "bag"; filter = s.slot; paintHero(root, ctx); }), h("span", { class: "hslot__n", text: s.name }));
  const doll = h("div", { class: "doll hdoll" }, g.slots.slice(0, 3).map(slot), h("div", { class: "doll__hero" }, h("img", { src: img("cls_" + x.cls), alt: "" })), g.slots.slice(3).map(slot));
  const better = g.inv.filter((i) => i.better).length;
  const full = g.inv.length >= g.invMax;
  const shown = g.inv.filter((i) => !filter || i.slot === filter);
  const slots = [["", "Все", "bag"], ...g.slots.map((s) => [s.slot, s.name, s.slot])];
  if (sub === "bag") {
    root.replaceChildren(...[tabs,
      h("div", { class: "line" }, h("span", { class: "tag" + (full ? " tag--hot" : "") }, icon("bag"), `${g.inv.length} из ${g.invMax}`), h("span", { class: "grow small bad", text: full ? "Сумка полна" : "" }),
        g.inv.some((i) => i.rar < 2) && h("button", { class: "btn", type: "button", on: { click: (e) => junk(ctx, e.currentTarget) }, disabled: fight }, "Продать старьё")),
      g.inv.length ? h("div", { class: "hfilter", role: "group", aria: { label: "Показать" } }, slots.map(([id, name, ic]) => h("button", { class: "hfil", type: "button", aria: { pressed: String(filter === id), label: name }, on: { click: () => { filter = id; paintHero(root, ctx); } } }, icon(ic)))) : null,
      shown.length ? book(h("div", { class: "stack" }, h("div", { class: "bagged" }, shown.map((i) => itemCell(i, { level: x.level, on: () => openItem(ctx, i) })))), { fill: true, key: "bag" + filter })
        : h("div", { class: "empty" }, h("span", { class: "empty__sign" }, icon("bag")), h("p", { text: g.inv.length ? "Таких вещей в сумке нет" : pick(EMPTY.bag) }), g.inv.length ? btn("Показать все", () => { filter = ""; paintHero(root, ctx); }) : btn("В бой", () => ctx.go("map"), "btn--primary", "strike"))].filter(Boolean));
    return;
  }
  root.replaceChildren(...[tabs, fight && h("p", { class: "small warn center", text: "Переодеться можно после боя" }), doll, power,
    better && !fight ? btn(better === 1 ? "Надеть лучшее" : `Надеть лучшее: ${better} ${plural(better, "вещь", "вещи", "вещей")}`, go(ctx, { a: "eqB" }), "btn--main btn--wide", "up") : null].filter(Boolean));
}
function stats(x) {
  const s = x.stats, r = (v) => Math.round(v * 10) / 10;
  const list = [["hp", "Здоровье", num(x.maxHp)], ["atk", "Физ. атака", num(s.atk)], ["matk", "Маг. атака", num(s.matk)], ["def", "Физ. защита", num(s.def)], ["mdef", "Маг. защита", num(s.mdef)],
    ["crit", "Крит", r(s.crit) + "%"], ["crit", "Сила крита", "×" + r(s.critK)], ["dodge", "Уклонение", r(s.dodge) + "%"], ["haste", "Второй ход", r(s.haste) + "%"]];
  return h("section", { class: "panel" }, h("dl", { class: "stats" }, list.map(([ic, n, v]) => h("div", null, icon(ic), h("dt", { text: n }), h("dd", { text: String(v).replace(".", ",") })))));
}
async function junk(ctx, from) {
  if (await confirmBox({ title: "Продать старьё?", text: "Уйдут обычные и необычные вещи хуже надетых.", yes: "Продать", no: "Оставить" })) ctx.press({ a: "junk" }, { from });
}

// ---------------- вещь ----------------

/** Лист рисуем сразу из того, что есть: без запроса. Редкие действия - по кнопке «Ещё». */
function openItem(ctx, x, slot) {
  const box = h("div", { class: "stack" }), own = { close: () => s.close() };
  itemBody(box, ctx, x, slot, null, own);
  const s = sheet(box, { title: x.name });
}
/** Продажа насовсем: про редкую и заточенную вещь спрашиваем всегда. */
async function sell(ctx, x, from) {
  const dear = x.rar >= 2 || x.up > 0;
  if (dear && !(await confirmBox({ title: "Продать насовсем?", text: `«${x.name}»${x.up ? " +" + x.up : ""} уйдёт за ${num(x.sell)} золота. Вернуть вещь будет нельзя.`, yes: "Продать", no: "Оставить", danger: true }))) return;
  const r = await rawPress({ a: "sell", i: x.i, ...(dear ? { ok: 1 } : {}) }, { from: from.isConnected ? from : undefined });
  if (r && !r.state.gear.inv.some((q) => q.i === x.i)) { closeSheets(); play("coin"); }
}
function itemBody(box, ctx, x, slot, rows, own) {
  const { state } = ctx, me = state.hero, fight = !!state.battle, shut = (x.need ?? 0) > me.level, worn = slot?.item?.i === x.i;
  const sign = (d) => (d.v > 0 ? "+" : "−") + num(Math.abs(d.v)) + (d.pct ? "%" : "");
  const diff = new Map((x.diff ?? []).map((d) => [d.n, d]));
  const lines = x.stats.map((s) => { const d = diff.get(s.n); diff.delete(s.n); return [s.n, num(s.v) + (s.pct ? "%" : ""), d]; });
  for (const d of diff.values()) lines.push([d.n, d.pct ? "0%" : "0", d]); // чего лишимся
  const act = async (p, from) => { const r = await rawPress(p, { from }); if (r) closeSheets(); return r; };
  box.append(...[
    h("div", { class: "item", data: { r: x.rar } }, itemCell(x, { tag: "span", level: me.level }), h("div", null, h("p", { class: "item__name", text: x.name + (x.up ? " +" + x.up : "") }), h("p", { class: "item__sub", text: itemSub(x) }))),
    shut && h("p", { class: "small warn", text: `Можно надеть с ${x.need} уровня` }),
    x.foreign && h("p", { class: "small muted", text: "Вещь другого класса: у вас она слабее" }),
    h("div", { class: "panel" }, h("dl", { class: "stats" }, lines.map(([n, v, d]) => h("div", null, icon(statIcon(n)), h("dt", { text: n }), h("dd", null, v, d && h("span", { class: "idiff " + (d.v > 0 ? "good" : "bad"), text: " " + sign(d) }))))),
      !worn && x.diff?.length ? h("p", { class: "small muted inote", text: "Рядом - разница с надетой вещью" }) : null),
    fight && h("p", { class: "small warn", text: "Переодеться можно после боя" }),
    worn ? btn("Заточить", (e) => act({ a: "fgV", s: slot.slot }, e.currentTarget), "btn--main btn--wide is-pin", "forge")
      : btn("Надеть", (e) => shut ? toast(`Можно надеть с ${x.need} уровня`) : act({ a: "eq", i: x.i }, e.currentTarget), (x.better ? "btn--main" : "btn--primary") + " btn--wide is-pin", "up"),
  ].filter(Boolean));
  const main = box.lastElementChild;
  if (!worn && (shut || fight)) main.setAttribute("aria-disabled", "true");
  if (fight) main.disabled = true;
  if (worn) return;
  const extra = rows?.flat().filter((r) => r.p && !["eq", "sell", "bag", "hero", "map", "it", "brg", "nx"].includes(r.p.a)) ?? null;
  box.append(h("div", { class: "row is-pin" }, h("button", { class: "btn", type: "button", disabled: fight, on: { click: (e) => sell(ctx, x, e.currentTarget) } }, icon("gold"), h("span", null, "Продать", h("small", { text: `за ${num(x.sell)}` }))),
    !extra && btn("Ещё", async (e) => { const f = e.currentTarget; const r = await rawPress({ a: "it", i: x.i }, { from: f }); if (r) own?.close(); }, "", "gear")));
  if (extra?.length) box.append(h("div", { class: "rows" }, extra.map((r) => btn(r.l.replace(/^[^\p{L}\p{N}]+/u, ""), go(ctx, r.p), "btn--wide"))));
}
/** Лист, который открывает каркас после {a:"it"}: та же вещь и редкие действия из ответа. */
const item = {
  id: "item",
  render(root, ctx) {
    const g = ctx.state.gear, i = ctx.p?.i ?? item.last, x = g.inv.find((q) => q.i === i), slot = g.slots.find((s) => s.item?.i === i);
    item.last = i;
    if (x || slot) itemBody(root, ctx, x ?? slot.item, slot, ctx.view?.rows ?? []);
    else root.append(renderView(ctx.view, ctx, { title: false }));
  },
};

// ---------------- город ----------------

let deal = null; // { day, state: "wait"|"ok"|"no", text, p, l }
const town = {
  id: "town", tab: "town", stage: true,
  render(root, ctx) { this.root = root; paintTown(root, ctx); },
  update(ctx) { paintTown(this.root, ctx); },
  leave() { this.root = null; },
};
const day = () => new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
function readDeal(view) {
  const lines = (view?.text ?? "").split("\n"), i = lines.findIndex((s) => /скидка дня/i.test(s));
  const main = (view?.rows ?? []).flat().find((r) => r.c === "positive" && r.p);
  if (i < 0) return { day: day(), state: "no" };
  // «Скидка дня 30%:», а товар с ценой строкой ниже (или сразу после двоеточия)
  const [, off = "", own = ""] = lines[i].match(/скидка дня\s*(\d+\s*%)?\s*[:.]?\s*(.*)$/i) ?? [];
  return { day: day(), state: "ok", off, text: tidy(own || lines[i + 1] || ""), p: main?.p };
}
let block = "shop"; // квартал
const BLOCKS = [["shop", "Лавка", "market", "Торговый квартал", ["shop"]], ["craft", "Мастера", "forge", "Улица мастеров", ["craft", "trade"]], ["tavern", "Таверна", "tavern", "Таверна", ["tavern"]]];
function paintTown(root, ctx) {
  if (ctx.view?.at === "shop") { deal = readDeal(ctx.view); block = "shop"; }
  const list = BLOCKS.map((b) => ({ id: b[0], name: b[1], pic: b[2], title: b[3], items: b[4].flatMap((g) => placesOf(ctx.state, "town", g)) })).filter((b) => b.items.length);
  const now = list.find((b) => b.id === block) ?? list[0];
  if (!now) return void root.replaceChildren(h("p", { class: "center muted", text: "Город ещё спит" }));
  const zel = (ctx.state.hero.potions?.small ?? 0) + (ctx.state.hero.potions?.big ?? 0);
  paintScene(ctx, { pic: now.pic, title: now.title, sub: now.id === "tavern" ? "Играют только на игровое золото" : now.id === "craft" ? "Сталь, зелья и честный торг" : SECTIONS.shop, nodes: [h("span", { class: "tag tpots" }, icon("potion"), String(zel), h("span", { class: "sr", text: " зелий в сумке" }))] });
  const spot = h("div", { class: "tdeal" });
  const show = () => {
    if (!deal || deal.state === "wait") spot.replaceChildren(h("div", { class: "panel", aria: { busy: "true" } }, h("span", { class: "bone" })));
    else if (deal.state === "no" || !deal.text) spot.replaceChildren();
    else spot.replaceChildren(h("button", { class: "go", type: "button", on: { click: (e) => ctx.press(deal.p ?? { a: "shop" }, { from: e.currentTarget }) } }, icon("chest"), h("span", null, h("b", { text: deal.off ? `Скидка дня: ${deal.off}` : "Скидка дня" }), h("span", { text: deal.text })), icon("next")));
  };
  show();
  const tabs = h("div", { class: "htabs", role: "tablist" }, list.map((b) => h("button", { class: "htab", type: "button", role: "tab", aria: { selected: String(b === now) }, on: { click: () => { block = b.id; paintTown(root, { ...ctx, view: null }); } } }, h("span", { text: b.name }), b !== now && b.items.some((q) => q.dot && !q.locked) && h("i", { class: "dot" }))));
  root.replaceChildren(...[list.length > 1 && tabs, now.id === "shop" && spot, h("div", { class: "tiles" }, now.items.map((q) => placeTile(q, ctx.press)))].filter(Boolean));
  if (deal?.day !== day()) {
    // тихий вопрос о скидке: кнопки при этом живые
    deal = { day: day(), state: "wait" };
    show();
    call({ op: "press", p: { a: "shop" } }).then((d) => { deal = readDeal(d.view); }, () => { deal = { day: "", state: "no" }; }).then(() => { if (spot.isConnected) show(); });
  }
}

export const screens = { map, battle, tower, hero, item, town };
