// Конец боя: победа, поражение, башня, новый уровень. Награды и кнопки приходят от сервера, здесь только показ.
import { h, icon, num, calm, settings, disk, toast, pick, vibrate } from "./core.js";
import { itemCell, itemSub } from "./items.js";
import { play } from "./sfx.js";
import { book } from "./book.js";
import { tidy } from "./lines.js";
import { BATTLE } from "./texts.js";

const bare = (s) => s.replace(/^[^\p{L}\p{N}«+−-]+/u, "").trim();
const val = (s) => Number((s.match(/\+([\d\s\u00a0\u202f]+)/)?.[1] ?? "").replace(/\D/g, "")) || 0;

/** Текст итога → награды, новости, совет. Нераспознанная строка не теряется, она уходит в news. */
export function readEnd(view, state) {
  const o = { xp: 0, gold: 0, gems: 0, stones: 0, news: [], saga: [], opened: [], lands: [], tip: "", fall: "", path: null };
  const turn = view?.turn ?? [], cut = turn.indexOf("");
  if (cut >= 0) o.saga = turn.slice(cut + 1).filter(Boolean);
  const seen = new Map();
  for (const l of turn) if (l) seen.set(l, (seen.get(l) ?? 0) + 1);
  o.fall = turn.find((l) => l.startsWith("☠")) ?? "";
  // последняя строка поражения в походе - голос земли
  const at = turn.indexOf(o.fall);
  if (o.fall && at >= 0 && turn[at + 1]) o.saga = turn.slice(at + 1).filter(Boolean);
  let list = false, land = false;
  for (const raw of (view?.text ?? "").split("\n")) {
    const s = raw.trim();
    if (!s) { list = false; continue; }
    if (seen.get(raw) > 0) { seen.set(raw, seen.get(raw) - 1); continue; }
    if (/^• \+/.test(s) && /[✨🪙💎🔮]/u.test(s)) {
      if (s.includes("✨")) o.xp = val(s); else if (s.includes("🪙")) o.gold = val(s); else if (s.includes("💎")) o.gems = val(s); else o.stones = val(s);
    } else if (/^🎁 Награда/.test(s) || /^🗼 Итог/u.test(s) || /^❤ Здоровье|^⚡ Энергия|^🪙 Золото/u.test(s) || /^🎉 НОВЫЙ УРОВЕНЬ/u.test(s) || /^• пройдено волн/.test(s) || /Летописец оставляет место/.test(s)) { /* это рисуем сами */ }
    else if (/^🎁 Добыча:/u.test(s)) { /* вещь показана карточкой */ }
    else if (/^🔓/u.test(s)) list = true;
    else if (list && /^\s{3,}/.test(raw)) o.opened.push(s);
    else if (/^🗺 Открыта новая земля/u.test(s)) { o.lands.push(bare(s)); land = true; }
    else if (land) { o.lands.push(s); land = false; }
    else if (/^💡/u.test(s)) o.tip = bare(s);
    else if (/^👑 Путь к боссу/u.test(s)) { const m = s.match(/(\d+)\D+(\d+)/); if (m) o.path = [+m[1], +m[2]]; }
    else if (/^✅ Шаг/u.test(s) && state.hero.tut) { /* подарок - главной кнопкой */ }
    else if (/^(О вас уже говорят|Чернила не успевают|Тьма запомнила)/.test(s)) { /* своя фраза на экране уровня */ }
    else o.news.push(s);
  }
  return o;
}

/** Число набегает. */
function count(el, to, ms = 650) {
  if (calm() || !to) { el.textContent = "+" + num(to); return; }
  const t0 = performance.now();
  const f = (t) => { const k = Math.min(1, (t - t0) / ms); el.textContent = "+" + num(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1 && el.isConnected) requestAnimationFrame(f); };
  el.textContent = "+0";
  requestAnimationFrame(f);
}

export function showEnd(b, ctx, end, { foeHp, meHp, was }) {
  const { state } = ctx, x = state.hero, old = ctx.prev?.hero ?? x, view = ctx.view, o = readEnd(view, state);
  if (end === "fled") {
    toast(pick(BATTLE.fled));
    // новичку карта ещё не нужна: дорогу подскажет его шаг
    return x.tut?.i === 0 ? void ctx.press({ a: "map" }) : ctx.go("map");
  }
  const win = end === "win", left = end === "left", tower = !!was?.tower, up = x.level > old.level, boss = !!was?.mob.boss && !tower;
  if (win) foeHp(0, was.mob.maxHp);
  if (end === "lose") { meHp(0, old.maxHp); play("lose"); }
  b.scene.classList.remove("is-wind", "is-offer");
  b.scene.classList.add("is-end", win || left ? "is-won" : "is-lost");
  b.sign.textContent = "";
  b.root.classList.add("is-over");

  const press = (p) => (e) => ctx.press(p, { from: e.currentTarget });
  const btn = (text, on, cls = "", ic) => h("button", { class: "btn " + cls, type: "button", on: { click: on } }, ic && icon(ic), h("span", { text }));
  const all = (view?.rows ?? []).flat().filter((r) => r.p), find = (a, q = () => true) => all.find((r) => r.p.a === a && q(r.p));
  const gift = x.tut?.ready ? { a: "tut", i: x.tut.i } : null;
  const loot = (state.gear?.inv ?? []).filter((i) => !(ctx.prev?.gear?.inv ?? []).some((q) => q.i === i.i));

  // ---- главное действие: одно, первое подходящее
  const pool = [], pots = (x.potions?.small ?? 0) + (x.potions?.big ?? 0);
  const add = (p, text, ic) => { if (p) pool.push([p, text, ic]); };
  const rowOf = (a, q) => find(a, q)?.p;
  if (end === "lose") {
    add(rowOf("eqB"), "Надеть лучшее", "up");
    add(rowOf("drink"), "Выпить зелье", "potion");
    if (!pots && x.tut?.i !== 0) add({ a: "shP" }, "Купить зелья", "potion");
  } else {
    add(gift, x.tut?.i === 0 ? "Открыть подарок" : "Забрать подарок", "chest");
    add(rowOf("rd"), "Вас кто-то ждёт", "lantern");
    add(rowOf("ch"), "Читать главу", "book");
    add(rowOf("fate"), "Решение", "key");
    add(rowOf("hn"), "Дальше по следу", "hunt");
    if (!boss) add(rowOf("go", (p) => !p.b), "Ещё бой", "strike");
    add(rowOf("go", (p) => p.b), "Бросить вызов", "boss");
    add(rowOf("drink"), "Выпить зелье", "potion");
    if (boss) add(rowOf("go", (p) => !p.b), "Ещё бой", "strike");
  }
  add(rowOf("tri"), "К башне", "tower");
  const newbie = x.tut?.i === 0;
  const home = newbie ? null : btn("К карте", () => ctx.go("map"), "", "map");
  const main = pool.shift();
  const mainBtn = main ? btn(main[1], press(main[0]), "btn--main btn--wide", main[2]) : newbie ? btn("Дальше", press({ a: "map" }), "btn--main btn--wide", "next") : btn("К карте", () => ctx.go("map"), "btn--main btn--wide", "map");
  const more = [...(newbie && gift ? [] : pool.slice(0, end === "lose" ? 2 : 1).map(([p, t, ic]) => btn(t, press(p), p.b ? "btn--negative" : "", ic))), main && home].filter(Boolean);
  const dock = h("div", { class: "dock" }, more.length ? h("div", { class: "row" }, more) : null, mainBtn);

  // ---- содержимое
  const title = win ? (newbie ? BATTLE.first.win.split(". ")[0] : boss ? "Победа" : pick(BATTLE.win)) : left ? "Вы спустились с башни" : pick(BATTLE.lose);
  const box = h("div", { class: "stack bend__in" }), bend = h("div", { class: "bend" }, h("h1", { class: "h-title bend__t", text: title }));
  const saga = o.saga.length ? h("div", { class: "paper" }, h("p", { class: "saga" + (win && o.saga.join("").length > 90 && /^[\p{L}]/u.test(o.saga[0]) ? " saga--cap" : ""), text: o.saga.join("\n") })) : null;
  if (win && saga) box.append(saga);
  else if (newbie && win) box.append(h("p", { class: "muted bend__s", text: BATTLE.first.win.split(". ").slice(1).join(". ") }));
  if (tower) {
    const waves = Math.max(0, (was.tower.wave ?? 1) - 1), best = state.tower?.best ?? waves, rec = /новый рекорд/.test(view?.text ?? "");
    box.append(h("p", { class: "bwaves" }, h("b", { text: num(waves) }), h("span", { text: waveWord(waves) + " позади" })), h("p", { class: "bend__s " + (rec ? "warn" : "muted"), text: rec ? "Новый рекорд!" : `Ваш рекорд: ${best}` }));
  }
  const pay = [["xp", "coin--xp", o.xp, "опыта"], ["gold", "", o.gold, "золота"], ["gem", "coin--gem", o.gems, many(o.gems, "кристалл", "кристалла", "кристаллов")], ["skill", "coin--gem", o.stones, many(o.stones, "камень", "камня", "камней") + " перемен"]].filter((r) => r[2]);
  if (pay.length) box.append(h("div", { class: "bpay" }, pay.map(([ic, cls, n, name]) => { const v = h("b"); count(v, n); return h("span", { class: "coin " + cls, aria: { label: `${n} ${name}` } }, icon(ic), v, h("small", { text: name })); })));
  if (pay.length) setTimeout(() => play("coin"), 260);
  if (win || left) {
    const bar = h("span", { class: "bar bar--xp", style: { "--v": up ? 0 : Math.min(1, old.xp / Math.max(1, old.xpNeed)) } });
    box.append(h("div", { class: "meter" }, h("p", { class: "meter__cap" }, h("span", { text: `Уровень ${x.level}` }), h("span", { class: "muted", text: `ещё ${num(Math.max(0, x.xpNeed - x.xp))} опыта` })), bar));
    requestAnimationFrame(() => requestAnimationFrame(() => bar.style.setProperty("--v", Math.min(1, x.xp / Math.max(1, x.xpNeed)))));
  }
  for (const it of loot.slice(0, 2)) box.append(h("div", { class: "panel bloot" }, h("div", { class: "item", data: { r: it.rar } }, itemCell(it, { tag: "span" }), h("div", null, h("p", { class: "item__name", text: it.name }), h("p", { class: "item__sub", text: itemSub(it) })),
    it.better && !(newbie && gift) && btn("Надеть", press({ a: "eq", i: it.i }), "btn--positive"))));
  if (o.path) box.append(h("div", { class: "meter" }, h("p", { class: "meter__cap" }, h("span", { text: "Путь к боссу" }), h("b", { text: `${o.path[0]} из ${o.path[1]}` })), h("span", { class: "bar", style: { "--v": o.path[0] / o.path[1] } })));
  if (o.fall) box.append(h("p", { class: "bend__s bad", text: tidy(o.fall) }));
  if (!win && saga) box.append(saga);
  if (o.tip) box.append(h("p", { class: "bmsg bmsg--tip" }, h("span", { class: "bmsg__in" }, h("span", { text: o.tip }))));
  if (o.news.length) box.append(h("ul", { class: "log bnews" }, o.news.map((t) => h("li", { text: tidy(t) })).filter((x) => x.textContent)));
  // звук предлагаем один раз, после победы
  if (win && !newbie && !settings.sound && !disk.get("ask-sound")) {
    disk.set("ask-sound", "1");
    const row = h("div", { class: "line bsound" }, icon("sound"), h("span", { class: "grow small", text: "Включить звуки боя?" }), btn("Включить", () => { settings.sound = true; play("level"); row.remove(); }));
    box.append(row);
  }
  const rise = [bend.firstChild, ...box.children];
  bend.append(book(box, { room: () => innerHeight * (innerHeight <= 480 ? .93 : .76) - 76 - dock.offsetHeight - bend.firstChild.offsetHeight - 34 }));
  b.root.replaceChildren(bend, dock);
  if (!calm()) rise.forEach((c, i) => c.animate([{ opacity: 0, transform: "translate3d(0,14px,0)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: Math.min(6, i) * 60, fill: "backwards", easing: "cubic-bezier(.2,.75,.25,1)" }));
  bend.setAttribute("tabindex", "-1");
  bend.focus({ preventScroll: true });
  if (up) { const t = setTimeout(() => { b.timers.delete(t); if (b.root.contains(bend)) levelUp(b, ctx, o); }, calm() ? 0 : 900); b.timers.add(t); }
}
const many = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
const waveWord = (n) => many(n, "волна", "волны", "волн");

/** Новый уровень: золотая волна и что открылось. */
function levelUp(b, ctx, o) {
  const x = ctx.state.hero, talent = o.news.some((s) => /новый талант/.test(s));
  const close = () => { el.remove(); document.removeEventListener("keydown", esc, true); b.end = null; };
  const ok = h("button", { class: "btn btn--main btn--wide", type: "button", text: "Дальше", on: { click: close } });
  const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } else if (e.key === "Tab" && !el.contains(e.target)) { e.preventDefault(); ok.focus(); } };
  const el = h("div", { class: "blevel", role: "dialog", aria: { modal: "true", label: `Уровень ${x.level}` } }, h("i", { class: "blevel__wave" }), h("div", { class: "blevel__in" },
    h("span", { class: "seal blevel__seal" }, h("b", { text: x.level })),
    h("h2", { class: "h-title", text: `Уровень ${x.level}` }), h("p", { class: "muted", text: pick(BATTLE.level) }),
    o.opened.length ? h("div", { class: "stack" }, h("p", { class: "rule", text: "Теперь доступно" }), h("div", { class: "wrap blevel__new" }, o.opened.filter((t) => !/^\P{L}*Карточка/u.test(t)).map((t) => h("span", { class: "tag", text: tidy(t) })))) : null,
    o.lands.length ? h("div", { class: "paper" }, h("p", { class: "saga", text: o.lands.map(tidy).join("\n") })) : null,
    talent && h("button", { class: "btn btn--primary", type: "button", text: "Выбрать талант", on: { click: (e) => ctx.press({ a: "tal" }, { from: e.currentTarget }) } }), ok));
  document.body.append(el);
  document.addEventListener("keydown", esc, true);
  b.end = { close };
  ok.focus({ preventScroll: true });
  play("level");
  vibrate([40, 60, 40]);
}
