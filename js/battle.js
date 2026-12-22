// Бой: сцена, ход по времени (design §4), кнопки, дары башни. Правил здесь нет: показываем то, что решил сервер.
import { h, icon, img, num, calm, vibrate, confirmBox, sheet, sheetOpen, pick, toast } from "./core.js";
import { createFx, isLite } from "./fx.js";
import { foeFigure, harmOf, harmTag, prepare } from "./foe.js";
import { play } from "./sfx.js";
import { showEnd } from "./outcome.js";
import { readTurn, tidy } from "./lines.js";
import { BATTLE } from "./texts.js";

const HIT_COLOR = { warrior: "#ffd48a", mage: "#8fc4ff", ranger: "#c8f08a", paladin: "#ffe08a", rogue: "#c9a2ff", necro: "#7dffb4", druid: "#a8e06a", berserk: "#ff6a4a" };
const LAND_COLOR = { 1: "#7fb069", 2: "#d98a3d", 3: "#7d9be0", 4: "#ef6a36", 5: "#a97be8", 6: "#8fc7ee", 7: "#3fc0b8", 8: "#e8d9a6", 9: "#e6b04c", 10: "#e0609f", 99: "#d9483b" };
const WIND = { hit: ["windup", "!"], heal: ["hp", "+"], spike: ["counter", "✦"] };
const SMALL = { knife: "Нож", scroll: "Свиток" };

let B = null; // открытый бой: узлы, эффекты, таймеры

// ---------------- сцена ----------------

function build(root, ctx) {
  const scene = ctx.scene, hero = ctx.state.hero;
  const b = B = { root, scene, ctx, timers: new Set(), live: new Set(), step: null, el: {}, guardOff: 0, lastCls: hero.cls };
  const e = b.el;
  e.pic = h("img", { class: "scene__pic", alt: "", decoding: "async" });
  e.back = h("div", { class: "bback" }, e.pic);
  e.field = h("div", { class: "bfield" });
  e.stage = h("div", { class: "bstage" }, e.back, e.field);
  e.white = h("i", { class: "bwhite" });
  e.edge = h("i", { class: "bedge" });
  e.dark = h("i", { class: "bdark" });
  e.fx = h("div", { class: "bfxbox" });

  e.foeName = h("b");
  e.foeTags = h("span", { class: "line" });
  e.foeNum = h("span");
  e.foeBar = h("span", { class: "bar bar--big", role: "meter", aria: { label: "Здоровье врага", valuemin: 0 } }, h("i", { class: "bar__lag" }), h("span", { class: "bar__num" }, e.foeNum));
  e.foe = h("div", { class: "bplate" }, h("div", { class: "foe__name" }, e.foeName, e.foeTags), e.foeBar);

  e.face = h("span", { class: "bme__face" }, h("img", { src: img("cls_" + hero.cls), alt: "" }));
  e.meNum = h("span");
  e.meBar = h("span", { class: "bar bar--big", role: "meter", aria: { label: "Ваше здоровье", valuemin: 0 } }, h("i", { class: "bar__lag" }), h("span", { class: "bar__num" }, h("span", null, icon("hp"), " ", e.meNum)));
  e.meTop = h("div", { class: "bme__top" });
  e.me = h("div", { class: "bme" }, e.face, h("div", { class: "bme__side" }, e.meTop, e.meBar));
  scene.className = "scene bscene" + (isLite() ? " is-lite" : "");
  scene.replaceChildren(e.stage, e.dark, e.edge, e.white, e.foe, e.me, e.fx);
  b.fx = createFx(e.fx);

  e.msg = h("button", { class: "bmsg", type: "button", aria: { label: "Журнал боя" }, on: { click: () => skip() || openLog() } });
  e.live = h("p", { class: "sr", role: "status", aria: { live: "polite" } });
  e.log = h("ul", { class: "log blog" });
  e.acts = h("div", { class: "acts bacts" });
  e.dock = h("div", { class: "dock" }, e.acts);
  root.classList.remove("is-over");
  root.replaceChildren(e.msg, e.live, e.log, e.dock);
  makeButtons();

  // касание сцены пропускает анимацию; мышь или палец чуть двигают задний план
  b.tap = () => skip();
  b.tilt = (ev) => {
    if (calm() || b.tiltF) return;
    b.tiltF = requestAnimationFrame(() => {
      b.tiltF = 0;
      const r = scene.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - .5, y = (ev.clientY - r.top) / r.height - .5;
      e.back.style.transform = `translate3d(${(-x * 14).toFixed(1)}px,${(-y * 8).toFixed(1)}px,0)`;
      e.field.style.transform = `translate3d(${(x * 7).toFixed(1)}px,${(y * 3).toFixed(1)}px,0)`;
    });
  };
  b.key = (ev) => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || sheetOpen() || /INPUT|TEXTAREA/.test(ev.target?.tagName)) return;
    if (ev.key === " " && b.step) { ev.preventDefault(); skip(); return; }
    const x = ["hit", "skill", "guard", "potion"][Number(ev.key) - 1];
    if (x && !b.over) { ev.preventDefault(); b.btn[x].el.click(); }
  };
  scene.addEventListener("click", b.tap);
  scene.addEventListener("pointermove", b.tilt, { passive: true });
  document.addEventListener("keydown", b.key);
  document.addEventListener("visibilitychange", b.hide = () => { if (document.hidden) skip(); });
}

function drop() {
  if (!B) return;
  const b = B;
  stop(b);
  cancelAnimationFrame(b.tiltF);
  b.scene.removeEventListener("click", b.tap);
  b.scene.removeEventListener("pointermove", b.tilt);
  document.removeEventListener("keydown", b.key);
  document.removeEventListener("visibilitychange", b.hide);
  b.fx.destroy();
  b.end?.close();
  b.root.classList.remove("is-over");
  B = null;
}

/** Новый враг на сцене. */
function setFoe(bt, enter) {
  const b = B, e = b.el, m = bt.mob, boss = bt.pic.startsWith("boss_");
  b.boss = boss;
  b.mobId = foeId(bt);
  if (b.pic !== bt.pic) { b.pic = bt.pic; e.pic.src = img(bt.pic); }
  b.scene.dataset.land = bt.loc;
  b.scene.classList.toggle("is-bosspic", boss);
  if (b.land !== bt.loc) b.fx.land(b.land = bt.loc);
  e.field.replaceChildren();
  b.fig = null;
  if (!boss) { b.fig = foeFigure(m, bt.loc); e.field.append(b.fig.el); }
  b.sign = boss ? h("span", { class: "bfoe__sign bfoe__sign--boss" }) : b.fig.el.querySelector(".bfoe__sign");
  if (boss) e.field.append(b.sign);
  e.foeName.textContent = m.name;
  if (enter) {
    const el = boss ? e.back : b.fig.move;
    if (!calm()) b.fx.born(spot().foe, spot().R, LAND_COLOR[bt.loc] ?? "#e9c176");
    move(el, boss ? [{ opacity: 0, transform: "scale(1.14)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0, transform: "translate3d(0,26px,0) scale(.72)" }, { opacity: 1, transform: "translate3d(0,-5px,0) scale(1.05)", offset: .7 }, { opacity: 1, transform: "none" }], 420);
  }
}
const foeId = (bt) => bt.mob.key + bt.mob.maxHp + (bt.tower?.wave ?? "");

/** Точки для эффектов в координатах сцены. */
function spot() {
  const b = B, r = b.scene.getBoundingClientRect(), f = b.el.face.getBoundingClientRect(), d = b.el.field.getBoundingClientRect();
  const side = Math.min(d.width, d.height);
  return {
    me: { x: f.left - r.left + f.width / 2, y: f.top - r.top + f.height / 2 },
    foe: { x: d.left - r.left + d.width / 2, y: d.top - r.top + d.height * (b.boss ? .46 : .5) },
    R: b.boss ? Math.min(150, side * .4) : Math.min(150, side * .3),
  };
}

const setBar = (bar, label, hp, max) => {
  const v = Math.max(0, Math.min(1, hp / max));
  bar.style.setProperty("--v", v);
  bar.setAttribute("aria-valuenow", Math.max(0, hp));
  bar.setAttribute("aria-valuemax", max);
  label.textContent = `${num(Math.max(0, hp))} / ${num(max)}`;
  return v;
};
const foeHp = (hp, max) => setBar(B.el.foeBar, B.el.foeNum, hp, max);
function meHp(hp, max) {
  const v = setBar(B.el.meBar, B.el.meNum, hp, max), low = v < .3;
  B.el.meBar.classList.toggle("is-low", low);
  B.el.edge.classList.toggle("is-on", low);
}

// ---------------- кнопки ----------------

function makeButtons() {
  const b = B;
  b.btn = {};
  const mk = (x, cls, ic, name) => {
    const label = h("span", { text: name }), n = h("span", { class: "act__n", hidden: true }), sub = h("small", { class: "act__sub", hidden: true }), plus = h("small", { class: "act__sub act__plus", text: "сильнее", hidden: true });
    const el = h("button", { class: "act " + cls, type: "button", data: { x }, on: { click: () => tap(x) } }, icon(ic), h("span", { class: "act__t" }, label, sub, plus), n);
    b.btn[x] = { el, label, n, sub, plus };
    b.el.acts.append(el);
  };
  mk("hit", "act--strike", "strike", "Удар");
  mk("skill", "act--skill", "skill", b.ctx.state.hero.skill.name);
  mk("guard", "bact--mid", "guard", "Защита");
  mk("potion", "bact--mid", "potion", "Зелье");
  mk("knife", "bact--low", "atk", "Нож");
  mk("scroll", "bact--low", "quest", "Свиток");
  mk("auto", "bact--low", "auto", "Автобой");
  mk("flee", "bact--low", "flee", "Бежать");
}

const put = (x, on) => { x.hidden = !on; };
function buttons(st) {
  const b = B, bt = st.battle, q = b.btn, w = bt.wind?.k, first = bt.first;
  const early = first && bt.turn <= 2; // первые ходы - только урок удара и защиты
  const potions = Math.min(bt.potions.left, bt.potions.have);
  const hint = first ? (w ? "guard" : "hit") : "";
  const right = w === "hit" ? ["guard"] : w === "heal" ? ["skill", "knife", "scroll"] : w === "spike" ? ["guard", "potion"] : [];
  const why = {};
  if (bt.cd > 0) why.skill = `Умение будет готово через ${bt.cd} ${turns(bt.cd)}`;
  if (b.guardOff === bt.turn && !w) why.guard = "Дважды подряд не закрыться: нужен ход";
  if (!bt.potions.have) why.potion = "Зелий нет. Их продают в городе"; else if (!bt.potions.left) why.potion = `Больше нельзя: лимит ${bt.potions.limit}`;
  b.why = why;
  q.skill.n.textContent = bt.cd;
  put(q.skill.n, bt.cd > 0);
  q.potion.n.textContent = potions;
  put(q.potion.n, potions > 0);
  q.potion.sub.textContent = !bt.potions.have ? "нет с собой" : `лимит: ${bt.potions.limit}`;
  put(q.potion.sub, !potions);
  q.guard.sub.textContent = "нужен ход";
  put(q.guard.sub, why.guard);
  put(q.hit.plus, bt.counter);
  put(q.skill.plus, bt.counter && !bt.cd);
  for (const x of ["knife", "scroll"]) {
    const c = bt.cons.find((y) => y.k === x);
    put(q[x].el, c && !early);
    q[x].n.textContent = c?.n ?? "";
    put(q[x].n, c);
    q[x].label.textContent = SMALL[x];
  }
  put(q.skill.el, !early);
  q.hit.el.classList.toggle("is-whole", early);
  put(q.auto.el, bt.canAuto && !first);
  q.flee.label.textContent = bt.tower ? "Забрать" : bt.mob.boss ? "Отступить" : "Бежать";
  put(q.flee.el, !early);
  const low = ["knife", "scroll", "auto", "flee"].filter((x) => !q[x].el.hidden);
  for (const x of low) q[x].el.dataset.of = low.length;
  for (const [x, y] of Object.entries(q)) {
    const no = why[x];
    if (no) y.el.setAttribute("aria-disabled", "true"); else y.el.removeAttribute("aria-disabled");
    y.el.classList.toggle("is-hint", !no && (first ? hint === x && x !== "hit" : right.includes(x)));
    y.el.classList.toggle("is-pulse", !no && (first ? hint === x : right.includes(x) || (bt.counter && x === "hit")));
    y.el.classList.toggle("is-dim", !!hint && hint !== x);
    y.el.classList.toggle("is-ready", bt.counter && (x === "hit" || x === "skill") && !no);
  }
}
const turns = (n) => n % 10 === 1 && n % 100 !== 11 ? "ход" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "хода" : "ходов";

async function tap(x) {
  const b = B;
  if (!b || skip() || b.wait || b.over) return; // первое касание во время анимации только ставит итоговый вид
  const bt = b.ctx.state.battle, y = b.btn[x];
  if (!bt) return;
  if (b.why[x]) {
    play("miss");
    if (!calm()) y.el.animate([0, -5, 5, -3, 0].map((v) => ({ transform: `translateX(${v}px)` })), { duration: 220 });
    message([b.why[x]], "warn");
    return;
  }
  if (x === "flee" && bt.tower) return leaveTower();
  const p = x === "auto" ? { a: "ab" } : { a: "act", x };
  b.wait = true;
  play("tap");
  // полшага навстречу, пока ждём ответ
  if (["hit", "skill"].includes(x) && !calm()) b.pre = b.el.face.animate([{ transform: "none" }, { transform: "translate3d(7px,-6px,0) scale(1.05)" }], { duration: 120, fill: "forwards", easing: "ease-out" });
  const r = await b.ctx.press(p, { from: y.el });
  if (B !== b) return;
  b.wait = false;
  if (!r) b.pre?.cancel(); // хода не было или ответ потерян: сам ход не повторяем
}

async function leaveTower(from) {
  const b = B, t = b.ctx.state.battle.tower;
  const ok = await confirmBox({
    title: "Уйти из башни?", yes: "Забрать и уйти", no: "Остаться", danger: true,
    text: t.xp || t.gold ? `Копилка ваша целиком: ${num(t.xp)} опыта и ${num(t.gold)} золота. Восхождение на этом закончится.` : "Копилка пока пуста, а попытка сгорит.",
  });
  if (!ok || B !== b || b.wait) return;
  b.wait = true;
  await b.ctx.press({ a: "act", x: "leave" }, { from: from ?? b.btn.flee.el });
  if (B === b) b.wait = false;
}

// ---------------- строка под сценой ----------------

function message(lines, kind = "") {
  const e = B.el;
  e.msg.className = "bmsg" + (kind ? " bmsg--" + kind : "");
  delete e.msg.dataset.k;
  e.msg.replaceChildren(h("span", { class: "bmsg__in" }, lines.slice(-2).map((t) => h("span", { text: tidy(t) }))), icon("quest"));
  fitMsg();
}
/** Длинные строки мельче, а если и так тесно, остаётся только последняя. */
function fitMsg() {
  const box = B.el.msg.firstElementChild.className === "bmsg__in" ? B.el.msg.firstElementChild : B.el.msg.children[1], over = () => box.scrollHeight > box.clientHeight + 1;
  if (!over()) return;
  B.el.msg.classList.add("is-tight");
  if (over() && !B.el.msg.dataset.k && box.children.length > 1) box.firstElementChild.remove();
}
function windup(w) {
  const e = B.el, [ic] = WIND[w.k] ?? WIND.hit;
  e.msg.className = "bmsg bmsg--wind";
  e.msg.dataset.k = w.k;
  e.msg.replaceChildren(icon(ic), h("span", { class: "bmsg__in" }, h("b", { text: w.t + "!" }), h("span", { text: tidy(w.hint) })));
  fitMsg();
  e.live.textContent = `${w.t}! ${w.hint}`;
}
function say(st, lines) {
  const bt = st.battle, F = BATTLE.first;
  if (bt.wind) return windup(bt.wind);
  if (bt.first) return message([bt.counter ? F.counter : bt.turn <= 1 ? F.start : bt.turn === 3 ? F.skill : st.hero.hp < st.hero.maxHp * .4 && bt.potions.have ? F.potion : lines.at(-1) ?? "Добивайте!"], "tip");
  if (bt.counter) { message([...lines.slice(-1), "Ответный удар готов: бейте!"], "good"); return; }
  message(lines.length ? lines.slice(-2) : bt.log.slice(-2));
}
function logList(bt) { return [...bt.log].reverse().map((t) => h("li", { text: tidy(t) })); }
function openLog() { const bt = B?.ctx.state.battle; if (bt) sheet(h("ul", { class: "log" }, logList(bt)), { title: "Журнал боя" }); }

// ---------------- итоговый вид: ровно то, что в state ----------------

function settle(ctx, lines = []) {
  const b = B, st = ctx.state, bt = st.battle, e = b.el, x = st.hero;
  b.ctx = ctx;
  if (!bt) return;
  if (b.mobId !== foeId(bt)) setFoe(bt);
  foeHp(bt.mob.hp, bt.mob.maxHp);
  meHp(x.hp, x.maxHp);
  e.foeTags.replaceChildren(...[
    bt.rage && h("span", { class: "tag tag--hot brage", text: "в ярости" }),
    harmTag(bt.mob.type),
    h("span", { class: "tag" + (bt.mob.boss || bt.mob.elite ? " tag--hot" : "") }, (bt.mob.boss || bt.mob.elite) && icon("boss"), bt.mob.lvl + " ур."),
  ].filter(Boolean));
  e.foe.classList.toggle("is-rage", bt.rage);
  const t = bt.tower;
  e.meTop.replaceChildren(...[
    t && h("span", { class: "coin coin--xp" }, icon("xp"), num(t.xp)), t && h("span", { class: "coin" }, icon("gold"), num(t.gold)),
    ...(t?.boons ?? []).map((q) => h("button", { class: "bboon", type: "button", text: q.e, aria: { label: `${q.n}: ${q.about}` }, on: { click: (ev) => { ev.stopPropagation(); message([`${q.n}: ${q.about}`], "tip"); } } })),
    bt.rift && h("span", { class: "tag", text: tidy(bt.rift) }),
    bt.hunt && h("span", { class: "tag" }, icon("hunt"), "Охота дня"),
    bt.chain > 1 && h("span", { class: "tag tag--hot", text: "цепь " + bt.chain }),
    bt.counter && h("span", { class: "tag bcount" }, icon("counter"), "ответ готов"),
  ].filter(Boolean));
  e.face.classList.toggle("is-armed", bt.counter);
  const w = bt.wind;
  b.scene.classList.toggle("is-wind", !!w);
  b.scene.classList.toggle("is-rage", bt.rage);
  if (w) b.scene.dataset.wind = w.k; else delete b.scene.dataset.wind;
  b.sign.textContent = w ? (WIND[w.k] ?? WIND.hit)[1] : "";
  e.log.replaceChildren(...logList(bt));
  if (t?.offer) offer(ctx); else { b.offer = null; b.scene.classList.remove("is-offer"); e.dock.replaceChildren(e.acts); buttons(st); }
  say(st, lines);
  if (t?.offer) message([`Волна ${t.wave - 1} позади. Дальше: ${bt.mob.name}`]);
}

// ---------------- анимация ----------------

function move(el, frames, duration, opt = {}) {
  const b = B;
  if (calm() || document.hidden) return null;
  const a = el.animate(frames, { duration, easing: "cubic-bezier(.2,.75,.25,1)", ...opt });
  b.live.add(a);
  a.onfinish = a.oncancel = () => b.live.delete(a);
  return a;
}
function stop(b) {
  for (const t of b.timers) clearTimeout(t);
  b.timers.clear();
  for (const a of [...b.live]) a.cancel();
  b.live.clear();
  b.pre?.cancel();
  b.pre = null;
}
/** Поставить итоговый вид сразу. true - было что пропускать. */
function skip() {
  const b = B;
  if (!b?.step) return false;
  const done = b.step;
  b.step = null;
  stop(b);
  b.fx.clear();
  done();
  return true;
}
/** Раскадровка: [мс, что сделать]; в конце - итоговый вид. */
function run(list, total, done) {
  const b = B;
  b.step = done;
  if (document.hidden) { skip(); return; }
  for (const [ms, f] of list) {
    const t = setTimeout(() => { b.timers.delete(t); try { f(); } catch (e) { console.error(e); } }, ms);
    b.timers.add(t);
  }
  const t = setTimeout(() => { b.timers.delete(t); if (b.step === done) { b.step = null; done(); } }, total);
  b.timers.add(t);
}

const flashFoe = (k = .85) => { const b = B; b.fig ? move(b.fig.white, [{ opacity: k }, { opacity: 0 }], 190, { easing: "ease-out" }) : move(b.el.white, [{ opacity: k * .34 }, { opacity: 0 }], 200, { easing: "ease-out" }); };
const foeEl = () => B.fig?.move ?? B.el.back;
function recoil(big) {
  const s = B.boss ? .35 : 1, x = (big ? 26 : 13) * s;
  move(foeEl(), [{ transform: "none" }, { transform: `translate3d(${x}px,${-x * .45}px,0) scale(${1 - .05 * s}) rotate(${big ? 5 * s : 2 * s}deg)`, offset: .25 }, { transform: "none" }], big ? 300 : 220);
}
function shake(px) { move(B.el.stage, [0, -px, px * .8, -px * .5, px * .3, 0].map((v, i) => ({ transform: `translate3d(${v}px,${i % 2 ? v * .5 : -v * .3}px,0)` })), 230, { easing: "linear" }); }
function lunge(big) {
  const s = B.boss;
  move(foeEl(), s ? [{ transform: "none" }, { transform: "scale(.985)", offset: .3 }, { transform: `scale(${big ? 1.13 : 1.07}) translate3d(-6px,8px,0)`, offset: .62 }, { transform: "none" }]
    : [{ transform: "none" }, { transform: `translate3d(${big ? 22 : 12}px,${big ? -16 : -8}px,0) rotate(${big ? 9 : 4}deg) scale(1.02)`, offset: .3 }, { transform: `translate3d(${big ? -46 : -28}px,${big ? 52 : 30}px,0) scale(${big ? 1.32 : 1.16}) rotate(-5deg)`, offset: .6 }, { transform: "none" }], big ? 330 : 280);
}
function strike() { B.pre?.cancel(); move(B.el.face, [{ transform: "translate3d(7px,-6px,0) scale(1.05)" }, { transform: "translate3d(30px,-22px,0) scale(1.14)", offset: .4 }, { transform: "none" }], 240); }

/** Ход: показать, что произошло между prev и state. */
function turn(ctx, end) {
  const b = B, st = ctx.state, was = ctx.prev.battle, x = ctx.p?.x, hero = st.hero, old = ctx.prev.hero, bt = st.battle;
  const lines = (ctx.view?.turn ?? bt?.fresh ?? []).filter(Boolean);
  const t = readTurn(lines, x), wave = !!bt?.tower && bt.tower.wave !== was.tower?.wave, dead = wave || end === "win";
  const p = spot(), color = HIT_COLOR[hero.cls] ?? "#ffd48a", max = was.mob.maxHp, big = t.crit || t.first > max * .25, wind = was.wind?.k;
  if (x === "guard" && !was.wind) b.guardOff = bt?.turn ?? 0;
  // сколько снял герой: из строк; если строки не сошлись - по разнице здоровья
  const left = dead ? 0 : bt ? bt.mob.hp : was.mob.hp;
  let one = t.first, two = t.second;
  if (!one && dead) one = was.mob.hp;
  if (!one && !dead && bt && !t.frost && was.mob.hp > left) one = was.mob.hp - left;
  const mid = dead ? 0 : Math.max(left, left - t.foeHeal + 0), low = dead ? 0 : t.foeHeal ? Math.max(1, left - t.foeHeal) : mid;
  const meUp = Math.min(old.maxHp, old.hp + t.myHeal);
  const meEnd = end === "lose" ? 0 : end === "win" ? Math.max(1, meUp) : wave ? Math.max(1, hero.hp - t.breath) : hero.hp;
  b.step = null;
  b.pre?.cancel();
  b.scene.classList.remove("is-wind");
  for (const y of Object.values(b.btn)) y.el.classList.remove("is-pulse", "is-hint", "is-dim");
  message(lines.slice(0, 2));

  const done = () => {
    if (end) { b.over = true; return showEnd(b, ctx, end, { foeHp, meHp, was, dead }); }
    settle(ctx, lines);
    if (wave) { foeHp(bt.mob.hp, bt.mob.maxHp); }
    if (bt.wind) { play("wind"); vibrate(30); }
  };
  if (calm()) { // без движения: только цифры и полосы
    if (one) b.fx.number(p.foe, "−" + num(one + two), "foe", big);
    if (t.hurt) b.fx.number(p.me, "−" + num(t.hurt), "me", t.big);
    else if (t.myHeal) b.fx.number(p.me, "+" + num(t.myHeal), "heal");
    foeHp(left, max);
    meHp(meEnd, old.maxHp);
    return run([], end ? 350 : 150, done);
  }

  if (wave) prepare(bt.mob, bt.loc); // новая фигура посреди движения дала бы рывок
  const list = [];
  // --- герой
  const offensive = ["hit", "skill", "knife", "scroll"].includes(x);
  if (offensive) {
    const at = x === "skill" ? 130 : 110;
    list.push([0, () => {
      strike();
      if (x === "skill") { b.fx.skill(hero.cls, p.me, p.foe, p.R); play(hero.cls); flashScreen(color, .3); }
      else if (x === "knife") { b.fx.knife(p.me, p.foe); play("shot"); }
      else if (x === "scroll") { b.fx.scroll(p.me, p.foe, p.R); play("zap"); flashScreen("#a9c8ff", .35); }
      else { b.fx.hit(p.foe, p.R, color, big); play(big ? "crit" : "hit"); }
    }]);
    list.push([at, () => {
      if (!one) return;
      flashFoe(big || x === "skill" ? 1 : .8);
      recoil(big || x === "skill");
      if (big || x === "skill") shake(big && x === "skill" ? 7 : 4);
      foeHp(two ? Math.max(low, was.mob.hp - one) : low, max);
      b.fx.number({ x: p.foe.x, y: p.foe.y - p.R * .5 }, "−" + num(one), "foe", big);
      if (t.myHeal) { meHp(meUp, old.maxHp); b.fx.number(p.me, "+" + num(t.myHeal), "heal"); }
    }]);
    if (two) list.push([at + 130, () => { b.fx.second(p.foe, p.R, color); play("hit"); flashFoe(.6); recoil(false); foeHp(low, max); b.fx.number({ x: p.foe.x + p.R * .6, y: p.foe.y }, "−" + num(two), "foe"); }]);
  } else if (x === "guard") {
    list.push([0, () => { b.fx.guard(p.me, !!was.wind); move(b.el.face, [{ transform: "none" }, { transform: "scale(1.12)", offset: .3 }, { transform: "scale(1.05)" }], 380); }]);
  } else if (x === "potion") {
    list.push([0, () => { b.fx.potion(p.me); play("heal"); meHp(meUp, old.maxHp); b.fx.number(p.me, "+" + num(t.myHeal || Math.max(0, hero.hp - old.hp)), "heal"); }]);
  }
  if (t.frost) list.push([300, () => { b.fx.frost(p.me, p.foe, p.R); if (t.frostFoe) { b.fx.number({ x: p.foe.x - p.R * .6, y: p.foe.y }, "−" + num(t.frostFoe), "foe"); foeHp(low, max); } if (t.frostMe) b.fx.number(p.me, "−" + num(t.frostMe), "me"); }]);
  if (t.loopFoe) list.push([330, () => { b.fx.rewind(p.foe, p.R); foeHp(left, max); b.fx.number(p.foe, "Петля", "word"); }]);

  // --- враг повержен
  if (dead) {
    list.push([300, () => {
      b.fx.die(p.foe, p.R, LAND_COLOR[was.loc] ?? "#e9c176");
      const el = b.boss ? b.el.back : b.fig?.move;
      if (el) move(el, b.boss ? [{ opacity: 1, transform: "none" }, { opacity: .25, transform: "scale(1.06)" }] : [{ opacity: 1, transform: "none" }, { opacity: 1, transform: "translate3d(10px,-8px,0) rotate(6deg) scale(1.06)", offset: .25 }, { opacity: 0, transform: "translate3d(16px,40px,0) rotate(16deg) scale(.66)" }], 420, { fill: "forwards" });
      play(end ? "win" : "coin");
      vibrate(end ? 40 : 20);
    }]);
    if (wave) {
      if (t.breath) list.push([480, () => { meHp(hero.hp, hero.maxHp); b.fx.number(p.me, "+" + num(t.breath), "heal"); b.fx.number({ x: p.me.x + 70, y: p.me.y - 26 }, "Передышка", "word"); }]);
      list.push([560, () => { b.live.forEach((a) => a.effect?.target !== b.el.face && a.cancel()); setFoe(bt, true); foeHp(bt.mob.hp, bt.mob.maxHp); }]);
      return run(list, 900, done);
    }
    // босса провожаем чуть дольше
    return run(list, was.mob.boss ? 1000 : 720, done);
  }
  if (end === "fled") { list.push([0, () => move(b.el.stage, [{ opacity: 1, transform: "none" }, { opacity: .2, transform: "scale(.94)" }], 380, { fill: "forwards" })]); return run(list, 380, done); }

  // --- ответ врага
  const T = offensive || x === "potion" ? 400 : 260, hitAt = T + 130, heavy = t.big || t.spike;
  if (t.foeHeal) list.push([T, () => { b.fx.foeHeal(p.foe, p.R); play("heal"); foeHp(left, max); b.fx.number({ x: p.foe.x, y: p.foe.y - p.R * .4 }, "+" + num(t.foeHeal), "heal", true); }]);
  else if (t.hurt || t.dodge || end === "lose") {
    list.push([T, () => { t.spike ? b.fx.spike(p.foe, p.R) : lunge(heavy || wind === "hit"); if (harmOf(was.mob.type) === "magic" && !t.spike) b.fx.throwAt(p.foe, p.me, heavy); }]);
    list.push([hitAt, () => {
      if (t.dodge) { play("miss"); move(b.el.face, [{ transform: "none" }, { transform: "translate3d(-22px,4px,0) rotate(-7deg)", offset: .35 }, { transform: "none" }], 300); b.fx.number(p.me, "Мимо", "word"); return; }
      const lose = end === "lose", pain = t.hurt || Math.max(0, meUp - meEnd);
      meHp(t.loopMe ? 0 : meEnd, old.maxHp);
      b.fx.number(p.me, "−" + num(pain), "me", heavy || pain > old.maxHp * .25);
      if (t.held) { // приняли сильный удар на щит
        b.fx.clang(p.me); play("block"); vibrate([15, 40, 15]); shake(5);
        b.fx.number({ x: p.me.x + 92, y: p.me.y - 20 }, "Закрылись!", "word");
        move(b.el.face, [{ transform: "scale(1.05)" }, { transform: "translate3d(-9px,5px,0) scale(1.02)", offset: .3 }, { transform: "none" }], 260);
        return;
      }
      b.fx.claws(p.me, heavy || lose, harmOf(was.mob.type) === "magic");
      play(heavy || lose ? "slam" : x === "guard" ? "block" : "hurt");
      if (x === "guard") b.fx.number({ x: p.me.x + 74, y: p.me.y - 20 }, "Блок", "word");
      move(b.el.face, [{ transform: "none" }, { transform: `translate3d(${heavy ? -18 : -9}px,${heavy ? 12 : 6}px,0) rotate(-5deg)`, offset: .25 }, { transform: "none" }], 260);
      if (heavy || lose || t.foeCrit) { shake(heavy || lose ? 9 : 5); flashScreen("#d8341f", heavy || lose ? .42 : .25); }
      if (heavy) vibrate(80);
    }]);
    if (t.loopMe) list.push([hitAt + 160, () => { b.fx.rewind(p.me, 46); meHp(meEnd, old.maxHp); b.fx.number(p.me, "Петля", "word"); }]);
  } else if (t.stun) list.push([T, () => { b.fx.number({ x: p.foe.x, y: p.foe.y + p.R * .25 }, "Оглушён", "word"); move(foeEl(), [0, -5, 5, -3, 0].map((v) => ({ transform: `rotate(${B.boss ? v * .1 : v}deg)` })), 320); }]);
  if (t.answer && !t.held) list.push([T + 40, () => { play("good"); vibrate([15, 40, 15]); b.fx.number({ x: p.foe.x, y: p.foe.y - p.R * .8 }, wind === "heal" ? "Сбито!" : "Выждали!", "word", true); }]);
  if (t.rage) list.push([T + 260, () => { b.fx.rage(p.foe, p.R); play("rage"); shake(6); b.fx.number({ x: p.foe.x, y: p.foe.y }, "Ярость!", "me", true); }]);
  run(list, end === "lose" ? hitAt + 420 : t.hurt || t.dodge || t.foeHeal || t.rage ? 860 : 680, done);
}
function flashScreen(c, k) { const w = B.el.white; w.style.setProperty("--c", c); move(w, [{ opacity: k }, { opacity: 0 }], 240, { easing: "ease-out" }); }

// ---------------- дары башни ----------------

function offer(ctx) {
  const b = B, t = ctx.state.battle.tower;
  b.scene.classList.add("is-offer");
  let chosen = null;
  const go = h("button", { class: "btn btn--main", type: "button", disabled: true, text: "Выберите дар", on: { click: async () => {
    if (!chosen || b.wait) return;
    b.wait = true;
    b.gift = chosen;
    await b.ctx.press({ a: "trG", k: chosen.id }, { from: go });
    if (B === b) b.wait = false;
  } } });
  const leave = h("button", { class: "btn btn--negative", type: "button", text: "Уйти", aria: { label: "Забрать копилку и уйти" }, on: { click: () => !b.wait && leaveTower(leave) } });
  const cards = t.offer.map((x) => {
    const el = h("button", { class: "bgift", type: "button", aria: { pressed: "false" }, on: { click: () => {
      chosen = x;
      for (const c of cards) c.setAttribute("aria-pressed", String(c === el));
      go.disabled = false;
      go.textContent = "Взять: " + x.n;
      play("tap");
    } } }, h("span", { class: "bgift__e", text: x.e, aria: { hidden: "true" } }), h("b", { text: x.n }), h("span", { class: "bgift__a", text: x.about }),
    t.boons.some((y) => y.id === x.id) && h("span", { class: "tag", text: "уже есть" }));
    return el;
  });
  b.offer = { cards, list: t.offer };
  b.el.dock.replaceChildren(h("div", { class: "bgifts" }, h("p", { class: "bgifts__t", text: pick(BATTLE.boon) }), h("div", { class: "bgifts__row" }, cards), h("div", { class: "bgifts__go" }, go, leave)));
}

// ---------------- экран ----------------

export const battle = {
  id: "battle", tab: "map",
  render(root, ctx) {
    drop();
    if (!ctx.state.battle && !ctx.prev?.battle) { ctx.go("map"); return; }
    build(root, ctx);
    const bt = ctx.state.battle;
    if (!bt) { // открыли уже законченный бой (например, вернулись посреди ответа)
      setFoe(ctx.prev.battle);
      B.over = true;
      return showEnd(B, ctx, endOf(ctx), { foeHp, meHp, was: ctx.prev.battle });
    }
    const fresh = !ctx.prev?.battle && ctx.p?.a && ctx.p.a !== "map";
    setFoe(bt, fresh);
    settle(ctx, bt.log.slice(-2));
    if (fresh && bt.wind) play("wind");
  },
  update(ctx) {
    if (!B) return this.render(ctx.scene.parentNode.querySelector(".page"), ctx);
    const b = B, bt = ctx.state.battle, was = ctx.prev?.battle, a = ctx.p?.a;
    skip();
    b.pre?.cancel();
    b.ctx = ctx;
    if (b.over && bt) { drop(); return this.render(ctx.scene.parentNode.querySelector(".page"), ctx); } // «Ещё бой» с экрана итога
    if (!bt && !ctx.view && !b.over) { ctx.go("map"); return toast("Этот бой уже закончен"); }
    if (a === "act" && was && (!bt || foeTurn(was, bt))) return turn(ctx, bt ? "" : endOf(ctx));
    if (!bt) return;
    if (a === "trG" && b.gift) {
      const p = spot(), x = b.gift;
      b.gift = null;
      settle(ctx, [pick(BATTLE.boonTaken)]);
      b.fx.gift(p.me);
      b.fx.number({ x: p.me.x + 60, y: p.me.y - 14 }, `${x.e} ${x.n}`, "word", true);
      play("good");
      setFoe(bt, true);
      settle(ctx, [pick(BATTLE.boonTaken)]);
      return;
    }
    settle(ctx, bt.fresh?.length ? bt.fresh : bt.log.slice(-2));
  },
  /** Конец боя рисуем сами; «Дар принят» видно на сцене. */
  snack: (ctx) => ctx.p?.a === "trG" || (ctx.p?.a === "act" && !ctx.state.battle && !!ctx.view),
  leave: drop,
};
/** Это действительно следующий ход того же боя, а не чужая картинка. */
const foeTurn = (was, bt) => bt.turn > was.turn;
function endOf(ctx) {
  const s = ctx.snack ?? "";
  if (/побед/i.test(s)) return "win";
  if (/сбежал/i.test(s) || ctx.p?.x === "flee") return "fled";
  if (/пройдено волн/i.test(s)) return "left";
  if (/пораж|испытание окончено/i.test(s)) return "lose";
  return (ctx.view?.turn ?? []).some((l) => l.startsWith("🏆")) ? "win" : "lose";
}
