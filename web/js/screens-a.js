// Экраны каркаса: ворота, вступление, класс, имя, порог и первые шаги, лагерь, люди, настройки.
import { VK } from "./vk.js";
import { h, icon, img, num, settings, vibrate, sheet, confirmBox, pick, disk, press, calm, refresh } from "./core.js";
import { placesOf, placeTile, paintScene, lookOf, rails, IN_SETTINGS } from "./places.js";
import { book } from "./book.js";
import { words } from "./lines.js";
import { renderView, rich, speech } from "./view.js";
import { FORMS, NAME, field, openForm, searchBox } from "./forms.js";
import { GATE, INTRO, INTRO_BUTTONS, CLASSES, DIFF, CAMP, EMPTY, ERRORS, BATTLE, TIPS } from "./texts.js";

/** Первые шаги до Лагеря: бой, подарок, вещь, дар дня. Своего счётчика нет, всё решает state. */
export const isNewbie = (s) => { const x = s?.hero, t = x?.tut; return !!t && !x.askName && t.i < 3 && x.level <= 3; };

const cap = (s) => { s = String(s ?? ""); return s.charAt(0).toUpperCase() + s.slice(1); };
const noEmoji = (s) => String(s).replace(/^[^\p{L}\p{N}«+]+/u, "").trim() || String(s);
const mainBtn = (text, ic, fn, extra = {}) => { const el = h("button", { class: "btn btn--main btn--wide", type: "button", on: { click: () => fn(el) }, ...extra }, ic && icon(ic), h("span", { text })); return el; };

// ---------------- ворота ----------------

const gate = {
  id: "gate", stage: true,
  render(root, ctx) {
    if (ctx.kind === "net") {
      paintScene(ctx, { pic: "loc_99", blob: true, title: "Туман на дороге", sub: "Ответа от Летописца пока нет." });
      root.append(h("div", { class: "paper" }, h("p", { class: "saga", text: pick(ERRORS.net) + "." })), mainBtn(ERRORS.retry, "counter", (el) => { el.classList.add("is-busy"); ctx.retry(); }));
      return;
    }
    const g = GATE[ctx.kind] ?? GATE.guest;
    paintScene(ctx, { pic: g.pic, blob: true, title: g === GATE.guest ? ["Хроники ", h("em", { text: "Эльтара" })] : g.title });
    if (ctx.kind === "vk") return void root.append(h("div", { class: "paper" }, h("p", { class: "saga saga--cap", text: g.lines.join("\n") })));
    root.append(
      h("div", { class: "paper" }, h("p", { class: "saga saga--cap", text: g.lines.join("\n") })),
      h("a", { class: "btn btn--main btn--wide", href: GATE.link, target: "_blank", rel: "noopener noreferrer" }, icon("key"), h("span", { text: g.button })),
      h("div", { class: "pills" }, [["hero", "8 классов"], ["boss", "Бои и боссы"], ["guild", "Друзья и гильдии"]].map(([i, t]) => h("span", { class: "pill" }, icon(i), t))),
      h("button", { class: "btn btn--wide", type: "button", on: { click: () => sheet(h("div", { class: "stack" }, h("ol", { class: "steps-list" }, GATE.how.map((t, i) => h("li", null, h("span", { class: "ent__n", text: i + 1 }), h("span", { text: t })))),
        h("p", { class: "small muted", text: GATE.note }), h("p", { class: "small muted", text: GATE.safe })), { title: "Как войти" }) } }, icon("quest"), "Как войти"));
  },
};

// ---------------- вступление и выбор класса ----------------

const ORDER = ["warrior", "mage", "ranger", "paladin", "rogue", "necro", "druid", "berserk"];
const EASY = ["warrior", "paladin"];
let intro = 0, chosen = 0;

const klass = {
  id: "class", stage: true,
  render(root, ctx) { this.ctx = ctx; this.root = root; intro = disk.get("intro") ? INTRO.length : 0; intro < INTRO.length ? this.page() : this.card(); },
  update(ctx) { this.ctx = ctx; },
  page() {
    const x = INTRO[intro], end = intro === INTRO.length - 1;
    paintScene(this.ctx, { pic: x.pic });
    this.ctx.scene.classList.add("scene--tall");
    const next = () => { intro++; if (intro >= INTRO.length) this.done(); else this.page(); };
    this.root.replaceChildren(
      h("div", { class: "paper fade" }, h("p", { class: "saga saga--cap", text: x.text })),
      h("div", { class: "dots", aria: { hidden: "true" } }, INTRO.map((_, i) => h("i", { class: i === intro ? "is-on" : "" }))),
      mainBtn(end ? INTRO_BUTTONS.start : INTRO_BUTTONS.next, end ? "book" : null, next),
      !end ? h("button", { class: "btn btn--wide", type: "button", text: INTRO_BUTTONS.skip, on: { click: () => this.done() } }) : "");
    this.root.querySelector(".btn--main").focus({ preventScroll: true });
  },
  done() { disk.set("intro", "1"); this.card(); },
  list() { const l = this.ctx.state?.classes ?? []; return ORDER.map((id) => l.find((x) => x.id === id)).filter(Boolean); },
  turn(d) { const n = this.list().length; chosen = (chosen + d + n) % n; this.card(d); },
  card(dir = 0) {
    const all = this.list(), c = all[chosen];
    if (!c) { this.root.replaceChildren(mainBtn(ERRORS.retry, "counter", () => refresh())); return; }
    const t = CLASSES[c.id] ?? { line: c.about, play: c.about }, diff = Number(c.diff) || t.diff || 1;
    const badge = EASY.includes(c.id) ? h("span", { class: "tag tag--hot" }, icon("check"), "Для первого раза") : null;
    paintScene(this.ctx, { pic: c.pic, nodes: [h("div", { class: "scene__cap" }, badge, h("h1", { class: "h-title", text: c.name }), h("p", { text: t.line }))] });
    const open = h("button", { class: "btn", type: "button", text: "Числа", on: { click: async () => {
      const r = await press({ a: "clsV", c: c.id, f: 1 }, { from: open });
      if (!r?.view || !open.isConnected) return;
      const v = { ...r.view, rows: [], text: r.view.text.split("\n").slice(2).join("\n") };
      sheet(renderView(v, this.ctx, { title: false }), { title: c.name });
    } } });
    const play = mainBtn("Играть: " + c.name, null, (el) => press(c.p, { from: el }));
    const arrow = (d, name) => h("button", { class: "btn btn--icon", type: "button", aria: { label: name }, on: { click: () => this.turn(d) } }, icon(d < 0 ? "back" : "next"));
    this.root.replaceChildren(
      h("div", { class: "stack" + (dir ? dir > 0 ? " from-right" : " from-left" : "") },
        h("p", { class: "sr", role: "status", text: `${c.name}, класс ${chosen + 1} из ${all.length}` }),
        h("div", { class: "line diff" }, h("span", { class: "stars", aria: { hidden: "true" } }, [1, 2, 3].map((i) => h("i", { class: i <= diff ? "is-on" : "" }))), h("span", { text: DIFF[diff] }), h("span", { class: "grow" }), open),
        h("p", { class: "kplay", text: t.play }),
        h("section", { class: "panel" }, h("div", { class: "panel__head" }, icon("skill"), h("h2", { class: "h2", text: c.skill.name })), h("p", { text: cap(c.skill.about).replace(/×(\d+)\.(\d)/g, "×$1,$2") }),
          h("div", { class: "proscons" }, h("p", { class: "good" }, icon("up"), h("span", { text: cap(c.pros) })), h("p", { class: "bad" }, icon("close"), h("span", { text: cap(c.cons) }))))),
      h("div", { class: "dock dock--pick" }, h("div", { class: "dots", aria: { hidden: "true" } }, all.map((_, i) => h("i", { class: i === chosen ? "is-on" : "" }))),
        h("div", { class: "line" }, arrow(-1, "Предыдущий класс"), play, arrow(1, "Следующий класс"))));
    // листаем пальцем
    let x0 = null, y0 = 0;
    const box = this.root.closest(".app");
    box.ontouchstart = (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; };
    box.ontouchend = (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) this.turn(dx < 0 ? 1 : -1);
    };
    this.keys ??= (e) => { if (document.documentElement.classList.contains("has-sheet")) return; if (e.key === "ArrowRight") this.turn(1); else if (e.key === "ArrowLeft") this.turn(-1); };
    removeEventListener("keydown", this.keys);
    addEventListener("keydown", this.keys);
    new Image().src = img(all[(chosen + 1) % all.length].pic);
  },
  leave() { const box = document.querySelector(".app"); box.ontouchstart = box.ontouchend = null; if (this.keys) removeEventListener("keydown", this.keys); },
};

// ---------------- имя ----------------

const nameScreen = {
  id: "name", stage: true,
  render(root, ctx) {
    const x = ctx.state.hero, was = x.name;
    paintScene(ctx, { pic: "cls_" + x.cls, blob: true });
    const f = field({ ...NAME, name: "Имя героя" }, was);
    f.input.setAttribute("enterkeyhint", "done");
    const btn = h("button", { class: "btn btn--main btn--wide", type: "submit" }, icon("quest"), h("span", { text: "Вписать" }));
    root.append(h("form", { class: "stack", novalidate: true, on: { submit: (e) => {
      e.preventDefault();
      const v = f.check();
      if (v === null) return f.input.focus();
      f.input.blur();
      if (v === was) press({ a: "nmK" }, { from: btn }); else ctx.say("ник " + v, { from: btn });
    } } },
    h("div", { class: "paper" }, h("h1", { class: "h1", text: "Как вас запишет Летописец?" }), h("p", { class: "muted", text: "Под этим именем вас увидят другие герои." })),
    h("div", { class: "panel stack" }, f.el), btn));
  },
  update() { /* поле ввода не трогаем: там уже может быть текст */ },
};

// ---------------- порог и первые подарки ----------------

const gifts = (s) => h("p", { class: "gift" }, words(s));

const newbie = {
  id: "newbie", stage: true,
  render(root, ctx) {
    const s = ctx.state, x = s.hero, t = x.tut;
    const box = (...n) => root.replaceChildren(...n.filter(Boolean));
    if (t.i === 0 && !t.ready) {
      paintScene(ctx, { pic: "loc_1", title: "Порог", sub: "Шепчущий лес", land: 1 });
      ctx.scene.classList.add("scene--tall");
      return box(
        h("div", { class: "paper" }, h("p", { class: "saga saga--cap", text: "Ворота заставы скрипят и закрываются за спиной.\nИз тумана доносится вой. Близко." })),
        h("p", { class: "center" }, icon("weapon"), " За первую победу: редкое оружие"),
        x.hp < x.maxHp * .4 && x.potions?.small > 0 && h("button", { class: "btn btn--positive btn--wide", type: "button", on: { click: (e) => press({ a: "drink", r: "hero" }, { from: e.currentTarget }) } }, icon("potion"), "Выпить зелье"),
        mainBtn("Навстречу вою", "hunt", (el) => press(t.p, { from: el })));
    }
    if (t.i === 1 && !t.ready) {
      const it = [...(s.gear?.inv ?? [])].sort((a, b) => Number(b.better) - Number(a.better) || b.rar - a.rar)[0];
      paintScene(ctx, { pic: "treasure", title: "Ваша первая находка", low: true });
      return box(
        it && h("div", { class: "panel panel--rich find", data: { r: it.rar } }, h("span", { class: "cell cell--huge", data: { r: it.rar } }, icon(it.slot)),
          h("p", { class: "h2 item__name", text: it.name }), h("p", { class: "muted", text: it.rarName }),
          h("dl", { class: "pairs" }, it.stats.slice(0, 3).map((q) => h("div", { class: "pair" }, h("dt", { text: q.n }), h("dd", { class: "good", text: `+${num(q.v)}${q.pct ? "%" : ""}` }))))),
        h("p", { class: "center" }, "Сила героя сейчас: ", h("b", { text: num(x.power) })),
        mainBtn("Взять в руки", "weapon", (el) => press(t.p, { from: el })));
    }
    if (!t.ready) {
      paintScene(ctx, { pic: "treasure", title: "Летописец приготовил дар", low: true });
      return box(ctx.prev?.hero && ctx.prev.hero.power < x.power && h("p", { class: "center" }, "Сила героя: ", h("span", { class: "muted", text: num(ctx.prev.hero.power) }), " → ", h("b", { class: "good", text: num(x.power) })),
        h("div", { class: "paper" }, h("p", { class: "saga saga--cap", text: "Каждый день между страниц ждёт подарок. На седьмой день он дороже золота." }), h("div", { class: "steps steps--wide", aria: { label: "День 1 из 7" } }, [1, 2, 3, 4, 5, 6, 7].map((d) => h("i", { class: d === 1 ? "is-half" : "", text: d })))),
        mainBtn("Открыть дар дня", "chest", (el) => press(t.p, { from: el })));
    }
    paintScene(ctx, { pic: "treasure", title: "Подарок ждёт", low: true });
    vibrate([15, 40, 15]);
    const more = ctx.view?.at === "daily" ? { ...ctx.view, rows: [] } : null;
    box(more && book(renderView(more, ctx, { title: false }), { room: () => innerHeight * (innerHeight < 700 ? .2 : .3) }),
      h("div", { class: "panel panel--rich center chest" }, !more && h("span", { class: "empty__sign" }, icon("chest")), h("p", { class: "h2", text: t.i === 0 ? BATTLE.first.win : "Шаг пройден!" }), t.i > 0 && h("p", { class: "muted" }, icon("check"), " " + t.title), gifts(t.gift)),
      h("p", { class: "center small muted", text: `Первые шаги: ${t.i + 1} из ${t.n}` }),
      mainBtn(t.i === 0 ? "Открыть подарок" : "Забрать подарок", "chest", (el) => press(t.p, { from: el })));
  },
};

// ---------------- лагерь ----------------

let voice = { mood: "", line: null };
/** Кто сидит у костра: состояние важнее времени суток. */
function campLine(s) {
  const x = s.hero, hour = new Date().getHours();
  const time = hour >= 5 && hour < 11 ? "morning" : hour >= 11 && hour < 17 ? "day" : hour >= 17 && hour < 23 ? "evening" : "night";
  const mood = (s.away ?? 0) >= 48 && !voice.mood ? "away" : x.hp < x.maxHp * .3 ? "hurt" : s.daily?.ready ? "gift" : s.gear && s.gear.inv.length >= s.gear.invMax ? "bag" : x.energy >= x.energyMax && voice.mood !== time ? "energy" : time;
  if (voice.mood !== mood || !voice.line) {
    const fit = (CAMP[mood] ?? CAMP.day).filter((l) => !l.lv || x.level >= l.lv);
    const tips = TIPS.filter((t) => !t.lv || x.level >= t.lv);
    voice = { mood, line: mood === time && Math.random() < .35 ? { who: "chron", text: pick(tips).t } : pick(fit) };
  }
  return voice.line;
}

function goRow(t, ctx) {
  const el = h("button", { class: "go", type: "button", on: { click: () => ctx.press(t.p, { from: el }) } }, icon(iconOf(t.p)), h("span", null, h("b", { text: noEmoji(t.b) }), h("span", null, rich(cap(t.why)))), icon("next"));
  return el;
}
const iconOf = (p) => ({ go: p.b ? "boss" : "hunt", map: "map", eqB: "weapon", drink: "potion", rd: "compass", fate: "book", tal: "skill", ptc: "pet", gc: "key", hsG: "lantern", exC: "pet", bdC: "town", mnG: "book", faC: "lantern", wbC: "boss", bag: "bag", tut: "chest" })[p.a] ?? lookOf(p.a);

const camp = {
  id: "camp", tab: "camp", stage: true,
  update(ctx) { this.draw(ctx); },
  render(root, ctx) { this.root = root; this.draw(ctx); },
  draw(ctx) {
    const s = ctx.state, x = s.hero, t = x.tut, land = s.map?.find((l) => l.current);
    const pet = s.pet && h("button", { class: "camp__pet", type: "button", aria: { label: `${s.pet.name}, уровень ${s.pet.level}` }, on: { click: (e) => ctx.press({ a: "pets" }, { from: e.currentTarget }) } }, h("img", { src: img(s.pet.pic), alt: "" }), h("span", { class: "face__lvl", text: s.pet.level }));
    paintScene(ctx, { bg: land?.pic ?? "loc_1", pic: `cls_${x.cls}`, blob: true, title: x.name, sub: [x.clsName, `сила ${num(x.power)}`, x.title && `«${x.title}»`, x.guild && `гильдия «${x.guild.name ?? x.guild}»`].filter(Boolean).join(", "), nodes: [pet].filter(Boolean) });
    rails(ctx, "camp", "take", "free");

    const tips = (s.next ?? []).filter((n) => n.p?.a !== "tut" && !(s.battle && ["map", "go", "act"].includes(n.p?.a)) && !(t && !t.ready && n.p?.a === t.p.a));
    const out = [];
    let main = false;
    if (s.battle) { main = true; out.push(h("div", { class: "panel panel--rich stack" }, h("p", null, h("b", { text: s.battle.mob.name }), ": бой ждёт вашего хода"), mainBtn("Вернуться в бой", "strike", () => ctx.go("battle")))); }
    const line = campLine(s);
    if (line && (!t || innerHeight >= 780)) out.push(speech(line.who, h("p", { class: "say__text", text: line.text })));
    if (t) {
      const go = t.ready ? mainBtn("Забрать подарок", "chest", (el) => ctx.press(t.p, { from: el })) : mainBtn(noEmoji(t.b), iconOf(t.p), (el) => ctx.press(t.p, { from: el }));
      if (main) go.className = "btn btn--primary btn--wide";
      main = true;
      out.push(h("section", { class: "panel stack tut" + (t.ready ? " is-ready" : "") }, h("div", { class: "line" }, h("h2", { class: "h2 grow", text: t.ready ? "Шаг пройден!" : t.title }), h("span", { class: "tag", text: `${t.i + 1} из ${t.n}` })),
        h("span", { class: "bar bar--xp", role: "meter", aria: { label: "Первые шаги", valuemin: 0, valuemax: t.n, valuenow: t.i }, style: { "--v": (t.i + (t.ready ? 1 : 0)) / t.n } }), h("p", { class: "muted", text: t.ready ? t.title : t.hint }), gifts(t.gift), go));
    }
    if (!main && tips.length) { const n = tips.shift(); out.push(h("div", { class: "stack stack--tight" }, mainBtn(noEmoji(n.b), iconOf(n.p), (el) => ctx.press(n.p, { from: el })), n.why && h("p", { class: "center small muted" }, rich(cap(n.why))))); main = true; }
    if (tips.length) {
      const list = () => h("div", { class: "stack stack--tight" }, tips.slice(0, 5).map((n) => goRow(n, ctx)));
      out.push(h("section", { class: "stack only-wide" }, h("h2", { class: "rule", text: "Что дальше" }), h("div", { class: "stack stack--tight" }, tips.slice(0, 3).map((n) => goRow(n, ctx)))));
      out.push(h("button", { class: "goals only-phone", type: "button", on: { click: () => sheet(list(), { title: "Что дальше" }) } }, icon("quest"), h("span", { class: "grow", text: "Что дальше: " + noEmoji(tips[0].b).toLowerCase() }), h("span", { class: "tag", text: Math.min(5, tips.length) })));
    }
    if (!main) out.push(h("div", { class: "camp__rest" }, h("p", { class: "center muted", text: "Все дела сделаны. Костёр горит, можно отдыхать." + (x.energy < x.energyMax ? ` Полная энергия через ${span((x.energyMax - x.energy - 1) * 4 + x.energyIn)}.` : "") })));
    this.root.replaceChildren(...out);
  },
};
const span = (m) => m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;

// ---------------- люди ----------------

const people = {
  id: "people", tab: "people", stage: true,
  render(root, ctx) {
    paintScene(ctx, { pic: "guild", title: "Люди", sub: `Ваш номер: ${ctx.state.hero.num}. Назовите его другу` });
    const fr = ctx.state.places?.find((p) => p.key === "fr");
    const act = (kind) => h("button", { class: "tile", type: "button", on: { click: () => openForm(kind) } }, icon(FORMS[kind].icon), h("span", { text: FORMS[kind].title }));
    root.append(
      fr?.dot ? mainBtn("Ответить на заявки", "hero", (el) => ctx.press(fr.p, { from: el })) : mainBtn("Позвать друга", "guild", (el) => ctx.press({ a: "inv" }, { from: el })),
      h("div", { class: "tiles" }, placesOf(ctx.state, "people", "circle").map((q) => placeTile(q, ctx.press)), ["find", "pm", "gift", "send"].map(act)));
  },
};

// ---------------- настройки ----------------

function toggle(key, name, hint) {
  // «меньше движения» по умолчанию как в системе: показываем и меняем то, что действует на самом деле
  const isOn = () => key === "calm" ? calm() : !!settings[key];
  const el = h("button", { class: "switch", type: "button", role: "switch", aria: { checked: String(isOn()) }, on: { click: () => {
    settings[key] = !isOn();
    el.setAttribute("aria-checked", String(settings[key]));
    if (key === "vibro" && settings.vibro) vibrate(30);
  } } }, h("span", { class: "grow" }, h("b", { text: name }), h("span", { class: "small muted", text: hint })), h("i", { class: "switch__box" }));
  return el;
}

export function settingsSheet(ctx, { logout }) {
  const row = (ic, name, fn) => { const el = h("button", { class: "go", type: "button", on: { click: () => fn(el) } }, icon(ic), h("span", null, h("b", { text: name })), icon("next")); return el; };
  const places = IN_SETTINGS.map((k) => ctx.state.places?.find((x) => x.key === k)).filter((x) => x && !x.locked);
  sheet(h("div", { class: "stack" },
    searchBox(),
    h("div", { class: "panel" }, toggle("sound", "Звук", "Удары, монеты, победы"), "vibrate" in navigator && toggle("vibro", "Вибрация", "Замах врага и победа"), toggle("calm", "Меньше движения", "Без тряски и вспышек")),
    h("div", { class: "stack stack--tight" },
      row("quest", "Сменить имя", () => openForm("nick")), row("chest", "Промокод", () => openForm("promo")),
      row("clock", "Напоминания и справка", (el) => press({ a: "more" }, { from: el })),
      places.map((x) => row(lookOf(x.key), x.name, (el) => press(x.p, { from: el }))),
      row("book", "Об игре", (el) => press({ a: "about" }, { from: el }))),
    h("p", { class: "small muted center", text: "Звук, вибрация и движение хранятся на этом устройстве." }),
    !VK && h("button", { class: "btn btn--negative btn--wide", type: "button", on: { click: async () => { if (await confirmBox({ title: "Закрыть книгу?", text: "Герой останется цел. Чтобы вернуться, возьмите новую ссылку в сообщениях сообщества.", yes: "Выйти", no: "Остаться", danger: true })) logout(); } } }, icon("flee"), "Выйти"),
  ), { title: "Настройки" });
}

export const screens = { gate, class: klass, name: nameScreen, newbie, camp, people };
