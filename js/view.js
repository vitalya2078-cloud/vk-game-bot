// Общий рендер экрана бота (design §5): текст разбирается на списки, пары, полосы и цитаты, кнопки приклеиваются к своим строкам.
// Правило: чего не узнали - показываем абзацем. Ни строка, ни кнопка не теряются.
import { h, icon, img, num, store, press, disk } from "./core.js";
import { WHO } from "./texts.js";
import { FORMS, openForm, openCommand } from "./forms.js";

const EMO = "(?:\\p{Extended_Pictographic}|[🇦-🇿]{2})(?:[\\u{1F3FB}-\\u{1F3FF}]|\\uFE0F|\\u200D\\p{Extended_Pictographic})*\\uFE0F?";
const LEAD = new RegExp(`^(?:(?:${EMO}|[▫▪⬜👉➖➕]|\\d\\uFE0F?\\u20E3)\\s*)+`, "u");
const FIRST = new RegExp(`^(${EMO})`, "u");
const ONLY = new RegExp(`^(?:${EMO}|[▪▫⬜])$`, "u");
const BAR = /[▰▱]{3,}|[🟩🟥⬜🟨]{3,}/u;
const LINE = /^━{5,}$/;
const MARK = { "✅": "done", "❗": "hot", "🔒": "shut", "⬜": "todo", "▫": "todo" };
const MONEY = { "🪙": ["gold", ""], "💎": ["gem", "coin--gem"], "⚡": ["energy", "coin--energy"], "❤": ["hp", "coin--hp"], "✨": ["xp", "coin--xp"] };
const WORDS = "дружить|дуэль|гильдия|вклад|снять|ник|лс|подарить|перевести|профиль|промокод|зелье|таланты|титулы|ёлка|уведомления|кости|удалить|блок|разблок|наставник|меня пригласил";
const RICH = new RegExp(`«((?:${WORDS})(?=[ »])[^»]*)»|(🪙|💎|⚡|❤|✨)\\uFE0F?`, "gu");
/** подпись кнопки, у которой на экране бота был только номер */
const BY_NUMBER = { arF: "Вызвать", it: "Смотреть", lot: "Смотреть", auL: "Смотреть", evB: "Обменять", buy: "Купить", frA: "Принять", lxT: "Купить" };

/** глагол, если от подписи после приклеивания осталось одно число */
const VERB = { fg: "Заточить", rcG: "Поставить,", bdG: "Дать", bp: "Купить", bc: "Купить" };
const RAR = ["⚪", "🟢", "🔵", "🟣", "🟠", "🔴", "🌟"];
const GEAR = new RegExp(`^(?:(${EMO})\\s*)?(${RAR.join("|")})\\s*(.+?)\\s*\\[ур\\. (\\d+)(?:; надеть с (\\d+) ур\\.)?\\]\\s*(?:\\((.*)\\))?(.*)$`, "u");
const bare = (s) => s.replace(LEAD, "").trim();
const lead = (s) => FIRST.exec(s)?.[1].replace(/\uFE0F/g, "") ?? "";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const low = (s) => s.toLowerCase().replace(/ё/g, "е");

/** Строка с нажимаемыми командами и значками валют. */
export function rich(s) {
  s = s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1").replace(/ — /g, " - ").replace(/—/g, "-").replace(/(\d) (?=\d{3}(?!\d))/g, "$1\u00a0").replace(/×(\d+)\.(\d)/g, "×$1,$2");
  const out = [];
  let at = 0;
  for (const m of s.matchAll(RICH)) {
    if (m.index > at) out.push(s.slice(at, m.index));
    if (m[1]) { const c = m[1]; out.push(h("button", { class: "cmd", type: "button", text: `«${c}»`, on: { click: () => openCommand(c) } })); }
    else { const [i, k] = MONEY[m[2]]; out.push(h("span", { class: "sym " + k }, icon(i), h("span", { class: "sr", text: m[2] }))); }
    at = m.index + m[0].length;
  }
  out.push(s.slice(at));
  return out.filter((x) => x !== "");
}

// ---------------- разбор текста ----------------

/** Текст -> { title, head, notes: блоки над чертой, blocks } ; блок - список записей. */
export function parse(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.replace(/\s+$/, ""));
  let cut = -1;
  lines.forEach((l, i) => { if (LINE.test(l.trim())) cut = i; });
  const above = lines.slice(0, Math.max(0, cut)).filter((l) => !LINE.test(l.trim())), main = lines.slice(cut + 1);
  const k = main.findIndex((l) => l.trim());
  const first = k < 0 ? "" : main[k].trim();
  // длинная первая строка - не заголовок, а уже рассказ
  const isHead = first && bare(first).length <= 44 && !BAR.test(first) && !/^«/.test(first) && !/^[•✅]/.test(first);
  return { title: isHead ? (bare(first) || first).replace(/([^.])(?<!\sур)\.$/, "$1") : "", sign: isHead ? lead(first) : "", above: blocksOf(above), blocks: blocksOf(isHead ? main.slice(k + 1) : main) };
}

function blocksOf(lines) {
  const out = [];
  let b = [];
  for (const raw of [...lines, ""]) {
    if (!raw.trim()) { if (b.length) out.push(b); b = []; continue; }
    const t = raw.trim(), deep = /^(\s{3,}|\s*→)/.test(raw), last = b[b.length - 1];
    if (BAR.test(t)) {
      const m = BAR.exec(t), cells = [...m[0]].filter((c) => c !== "\uFE0F");
      const bar = { full: cells.filter((c) => c === "▰" || c === "🟩").length, bad: cells.filter((c) => c === "🟥").length, all: cells.length, cells: cells[0] !== "▰" && cells[0] !== "▱" && cells.length <= 7 ? cells : null };
      const before = t.slice(0, m.index).trim(), after = t.slice(m.index + m[0].length).trim();
      if (!before && last && !last.bar) { last.bar = bar; last.barText = after; }
      else b.push({ kind: "bar", text: before, bar, barText: after, subs: [] });
      continue;
    }
    if (deep && last) {
      // пункты второго уровня собираем в строку: «каждый день: 2 💎, 100 🪙»
      const k = last.subs.length - 1;
      if (/^\s{6,}•/.test(raw) && k >= 0 && /^•/.test(last.subs[k])) last.subs[k] += (last.subs[k].endsWith(":") ? " " : ", ") + t.replace(/^•\s*/, "");
      else last.subs.push(t);
      continue;
    }
    let m, n = 0, row = t;
    if ((m = /^(\d{1,3})\.\s+(.+)$/.exec(t))) { n = +m[1]; row = m[2]; }
    if ((m = GEAR.exec(row))) {
      // вещь: имя цветом редкости, уровень и свойства - второй строкой
      const [, sign = "", rar, name, lvl, need, props, tail] = m;
      b.push({ kind: n ? "num" : "gear", n, r: RAR.indexOf(rar), text: `${sign} ${name}`.trim(), subs: [`${lvl} уровень${need && need !== lvl ? `, надеть с ${need}` : ""}${tail ? " " + tail.trim() : ""}`, props].filter(Boolean) });
    } else if (/^•\s*/.test(t)) b.push({ kind: "item", text: t.replace(/^•\s*/, ""), subs: [] });
    else if ((m = /^(\d{1,3})\.\s+(.+)$/.exec(t))) b.push({ kind: "num", n: +m[1], text: m[2], subs: [] });
    else if (/^«[^»]{12,}»/.test(t) && !new RegExp(`^«(?:${WORDS}) `, "u").test(t)) b.push({ kind: "quote", text: t, subs: [] });
    else if (!/^[▫▪]\s*[▫▪\p{Extended_Pictographic}]/u.test(t) && MARK[lead(t) || t[0]]) b.push({ kind: "mark", mark: MARK[lead(t) || t[0]], text: t.replace(/^(✅|❗|🔒|⬜|▫)\uFE0F?\s*/u, ""), subs: [] });
    else if (/:$/.test(t) && t.length < 60) b.push({ kind: "head", text: t.slice(0, -1), subs: [] });
    else if ((m = /^([^:«]{2,34}):\s+(.{1,24})$/u.exec(t)) && !/ - /.test(m[1]) && !/[.!?]$/.test(t)) b.push({ kind: "pair", name: m[1], value: m[2], text: t, subs: [] });
    else if ((m = /^(.{2,40}?) - (.+)$/u.exec(t)) && lead(t)) b.push({ kind: "menu", name: m[1], about: m[2], text: t, subs: [] });
    else b.push({ kind: "text", text: t, subs: [] });
  }
  return out;
}

const placeName = (at) => store.state?.places?.find((x) => x.key === at)?.name;
export function viewTitle(v, other = "Летописец пишет") { return parse(v?.text).title || placeName(v?.at) || other; }

// ---------------- кнопки ----------------

/** Кнопка «◀», которая ведёт на экран-родитель, а не на вкладку: её роль берёт стрелка в шапке экрана. */
export function parentPress(v) {
  const b = (v?.rows ?? []).flat().find((x) => /^◀/.test(x.l) && x.p && x.p.a !== v.at);
  return b && !["cat", "hero", "map", "shop", "gm", "nx"].includes(b.p.a) ? b.p : null;
}
function isFrame(b, v) {
  if (!b.p) return !b.url;
  if (["nx", "cat", "card", "brg", "tut", "web", "webX", "webOut", "fund"].includes(b.p.a)) return true;
  return /^☰/.test(b.l) || /^◀/.test(b.l) && b.p.a !== v.at;
}

function split(label) {
  const m = /^(.*?)(?:\s+за|\s*·|\s+-)\s+(\d[\d\s\u00a0]*)\s*(🪙|💎|⚡)?$/u.exec(label);
  return m ? { l: m[1].trim() || "Купить", price: Number(m[2].replace(/\D/g, "")), cur: m[3] ?? "" } : { l: label };
}

export function viewButton(b, ctx, { main = false, label, cls = "" } = {}) {
  const say = split(label ?? b.l), hero = ctx.state?.hero;
  if (label !== undefined) say.l = VERB[b.p?.a] && !/^\p{L}/u.test(say.l) ? `${VERB[b.p.a]} ${say.l}` : cap(say.l);
  if (/^[▶◀]$/.test(b.l.trim())) say.l = b.l.trim() === "▶" ? "Дальше" : "Раньше";
  const color = main ? "btn--main btn--wide" : b.c && b.c !== "secondary" ? "btn--" + b.c : "";
  let small = null;
  if (say.price) {
    const purse = say.cur === "💎" ? hero?.gems : say.cur === "⚡" ? hero?.energy : hero?.gold;
    const less = purse !== undefined && say.price > purse ? say.price - purse : 0;
    small = h("small", null, rich(`${num(say.price)} ${say.cur || "🪙"}`), less ? ` · не хватает ${num(less)}` : "");
  }
  const kids = [h("span", { class: "btn__in" }, say.l, small), b.url && icon("next")];
  if (b.url) return h("a", { class: `btn ${color} ${cls}`, href: b.url, target: "_blank", rel: "noopener noreferrer" }, kids);
  const el = h("button", { class: `btn ${color} ${cls}`, type: "button", on: { click: () => tap(b, ctx, el) } }, kids);
  return el;
}
function tap(b, ctx, el) {
  if (b.p.a === "how" && FORMS[b.p.k]) return openForm(b.p.k, b.p.id ? { id: b.p.id } : {});
  (ctx?.press ?? press)(b.p, { from: el });
}

/** Раздать кнопки строкам. Возвращает оставшиеся ряды и верхние вкладки. */
function attach(rows, blocks) {
  const all = blocks.flat().filter((e) => e.kind !== "head" && e.kind !== "quote" && e.kind !== "bar");
  const strong = all.filter((e) => e.kind !== "item" && (e.subs.length || e.bar || e.kind === "menu" || e.kind === "num"));
  const byLead = (list, e) => list.filter((x) => lead(x.text.replace(/^👉\s*/u, "")) === e);
  const byName = (list, w) => list.filter((x) => { const t = low(bare(x.text)); return t.startsWith(w) && !/[\p{L}\p{N}]/u.test(t[w.length] ?? " "); });
  const find = (b) => {
    let m = /^(?:\D{0,4}№\s*)?(\d{1,2})$/u.exec(bare(b.l) || b.l);
    if (m && !/[+×]/.test(b.l)) { const x = all.filter((e) => e.kind === "num" && e.n === +m[1]); if (x.length === 1) return { e: x[0], label: BY_NUMBER[b.p?.a] ?? "Выбрать" }; }
    m = /^До (\+\d+)$/u.exec(bare(b.l)); // «Точить до»: кнопка живёт у своей цены
    if (m) { const x = all.filter((e) => e.text.startsWith(m[1] + ":")); if (x.length === 1) return { e: x[0], label: "Точить до " + m[1] }; }
    const only = b.p && Object.keys(b.p).length === 1; // переход в раздел, а не действие со строкой
    const w = low(bare(split(b.l).l)).replace(/\s*[(❗].*$/u, ""), e = lead(b.l);
    if (w.length > 1) {
      for (const list of [strong, all.filter((x) => x.kind === "text")]) { const x = byName(list, w); if (x.length === 1) return { e: x[0], same: true }; }
      const q = all.filter((x) => low(x.text).includes(`«${w}»`));
      if (q.length === 1) return { e: q[0], label: BY_NUMBER[b.p?.a] ?? "Выбрать" };
    }
    if (w.length > 3) { const x = all.filter((q) => q.subs.some((z) => low(z).startsWith(w + " - "))); if (x.length === 1) return { e: x[0], label: bare(b.l) || b.l }; }
    if (e && (!only || /^\d+$/.test(w))) {
      for (const list of [strong, all.filter((x) => x.kind === "mark" || x.kind === "text" || (x.kind === "pair" && /^\d+%$/.test(x.value)))]) {
        const x = byLead(list, e);
        if (x.length === 1 && only) return { e: x[0], same: true };
        if (x.length === 1) return { e: x[0], label: ONLY.test(b.l.trim()) ? "Открыть" : bare(b.l) || b.l };
        if (x.length > 1) return null;
      }
    }
    return null;
  };
  const rest = [], tabs = [];
  for (const row of rows) {
    const signs = row.filter((b) => ONLY.test(b.l.trim()) && !/^[▪▫⬜]/.test(b.l));
    if (signs.length > 1 && !signs.every((b) => find(b))) { tabs.push(...signs); const x = row.filter((b) => !signs.includes(b)); if (x.length) rest.push(x); continue; }
    const left = [];
    for (const b of row) {
      const f = b.p ? find(b) : null;
      if (f) (f.e.btns ??= []).push({ b, label: f.label, same: f.same }); else left.push(b);
    }
    if (left.length) rest.push(left);
  }
  return { rest, tabs };
}

// ---------------- рисуем ----------------

const signOf = (e) => e ? h("span", { class: "ent__sign", aria: { hidden: "true" } }, MONEY[e] ? icon(MONEY[e][0], "ico " + MONEY[e][1]) : e) : null;
const line = (cls, s) => h("p", { class: cls }, rich(s));

function drawBar(e) {
  const { bar } = e;
  const g = bar.cells
    ? h("span", { class: "steps", aria: { hidden: "true" } }, bar.cells.map((c) => h("i", { class: c === "🟩" ? "is-on" : c === "🟥" ? "is-bad" : c === "🟨" ? "is-half" : "" })))
    : h("span", { class: "bar " + (/здоров|❤/i.test(e.text) ? "" : "bar--xp"), aria: { hidden: "true" }, style: { "--v": bar.all ? bar.full / bar.all : 0 } });
  return h("div", { class: "meter" }, (e.kind === "bar" ? e.text : "") || e.barText ? h("p", { class: "meter__cap" }, h("span", null, e.kind === "bar" ? rich(e.text.replace(/:$/, "")) : ""), h("b", null, rich(e.barText ?? ""))) : null, g);
}

function drawPair(e, was) {
  const s = lead(e.name), v = h("dd", null, rich(e.value));
  if (was && was[bare(e.name)] !== undefined && was[bare(e.name)] !== e.value) v.classList.add("flash");
  return h("div", { class: "pair" }, signOf(s), h("dt", null, rich(s ? bare(e.name) : e.name)), v);
}

function drawEntry(e, ctx) {
  // барабаны таверны: знаки крупно, каждый в своём окошке
  if (/^┃/.test(e.text)) return h("p", { class: "reels" }, e.text.split("┃").map((x) => x.trim()).filter(Boolean).map((x) => h("span", { text: x })));
  const btns = e.btns ?? [], one = btns.length === 1 && (btns[0].same || e.kind === "menu" && !/\d/.test(btns[0].label ?? "")) ? btns[0].b : null;
  let text = e.kind === "menu" ? e.name : e.text, s = "", on = false;
  if (e.kind !== "item" && (e.kind !== "text" || e.subs.length || btns.length)) {
    if (/^👉/u.test(text)) { text = text.replace(/^👉\s*/u, ""); on = true; }
    s = lead(text);
    if (s && bare(text)) text = text.slice(FIRST.exec(text)[0].length).trim(); else s = "";
  }
  const body = h("div", { class: "ent__body" },
    h("p", { class: "ent__name", data: { r: e.r } }, rich(text)),
    e.kind === "menu" && line("ent__sub", e.about),
    e.subs.map((x) => line("ent__sub" + (/^•/.test(x) ? " is-item" : ""), x)),
    e.bar && drawBar(e));
  const cls = `ent ent--${e.kind}` + (e.mark ? " is-" + e.mark : "") + (e.subs.length || e.kind === "menu" || btns.length ? " is-big" : "") + (on ? " is-on" : "");
  const sign = e.kind === "num" ? h("span", { class: "ent__n", text: e.n }) : e.kind === "mark" ? h("span", { class: "ent__mark" }, e.mark === "done" ? icon("check") : e.mark === "shut" ? icon("lock") : null, e.mark === "done" && h("span", { class: "sr", text: "готово" })) : null;
  if (one) {
    const el = h("button", { class: cls + " is-link" + (one.c === "positive" ? " is-good" : one.c === "primary" ? " is-gold" : ""), type: "button", on: { click: () => tap(one, ctx, el) } }, h("span", { class: "ent__left" }, sign, signOf(s)), body, icon("next"));
    // внутри кнопки абзацы и другие кнопки не нужны
    for (const c of el.querySelectorAll(".cmd")) c.replaceWith(c.textContent);
    return el;
  }
  // одно короткое действие - справа от строки, как в лавке
  const side = btns.length === 1 && [...(btns[0].label ?? btns[0].b.l)].length <= 13;
  return h("div", { class: cls + (side ? " is-side" : "") }, sign || s ? h("span", { class: "ent__left" }, sign, signOf(s)) : null, body,
    btns.length ? h("div", { class: "ent__btns" }, btns.map((x) => viewButton(x.b, ctx, { label: x.label }))) : null);
}

/** Список записей блока: подряд идущие пары - сеткой, остальное - строками. */
function drawEntries(list, ctx, was) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const plainPair = (e) => e?.kind === "pair" && !e.subs.length && !e.btns && !e.bar;
    if (plainPair(list[i])) {
      const run = [];
      while (plainPair(list[i])) run.push(list[i++]);
      i--;
      out.push(h("dl", { class: "pairs" + (run.length > 1 && run.every((e) => bare(e.text).length <= 15 && !/^−/.test(e.value)) ? " pairs--two" : "") }, run.map((e) => drawPair(e, was))));
    } else if (list[i].kind === "bar") out.push(drawBar(list[i]));
    else if (list[i].kind === "head") out.push(h("h3", { class: "ent__head" }, rich(list[i].text)));
    else if (list[i].kind === "quote") out.push(line("quote", list[i].text));
    else out.push(drawEntry(list[i], ctx));
  }
  return out;
}

const listy = (e) => e.kind !== "text" && e.kind !== "quote" || e.subs.length || e.btns || e.bar;
/** Первая строка блока - его заголовок? */
function headOf(b) {
  const [a, c] = b;
  if (a.kind === "head") return a.text;
  if (b.length > 1 && a.kind === "text" && !a.subs.length && !a.btns && !a.bar && a.text.length < 44 && !/[.!?»]$/.test(a.text) && ["item", "num", "pair", "mark", "menu", "gear"].includes(c.kind)) return a.text;
  return "";
}

function drawBlocks(blocks, ctx, was) {
  const out = [];
  let merge = null; // подряд идущие карточки одного списка живут в одной панели
  for (const b of blocks) {
    const head = headOf(b), rest = head ? b.slice(1) : b;
    if (!head && b.length === 1 && b[0].kind === "quote") { out.push(h("div", { class: "paper" }, line("saga", b[0].text))); merge = null; continue; }
    if (!head && b.every((e) => !listy(e))) { out.push(h("div", { class: "prose" }, b.map((e) => e.kind === "quote" ? line("quote", e.text) : line("", e.text)))); merge = null; continue; }
    const cards = !head && b.every((e) => e.subs.length || e.btns);
    if (cards && merge) { merge.append(...drawEntries(b, ctx, was)); continue; }
    if (head && /^\S*\s*Правила$/u.test(head)) {
      out.push(h("section", { class: "panel rules" }, h("div", { class: "panel__head" }, icon("book"), h("h2", { class: "h2", text: bare(head) })), h("div", { class: "ents" }, drawEntries(rest, ctx, was))));
      merge = null;
      continue;
    }
    // короткие вступления перед списком не прячем в панель
    const intro = [];
    if (!head) while (rest.length && !listy(rest[0])) intro.push(rest.shift());
    if (intro.length) out.push(h("div", { class: "prose" }, intro.map((e) => e.kind === "quote" ? line("quote", e.text) : line("", e.text))));
    const ents = h("div", { class: "ents" }, drawEntries(rest, ctx, was));
    out.push(h("section", { class: "panel" }, head && h("div", { class: "panel__head" }, signOf(lead(head)), h("h2", { class: "h2", text: bare(head) || head })), ents));
    merge = cards ? ents : null;
  }
  return out;
}

/** Строки, которые и так видны в шапке. */
function inTop(e, hero) {
  if (e.kind !== "pair" || e.subs.length || !hero) return false;
  const n = e.value.replace(/[\s\u00a0]/g, ""), s = lead(e.name);
  return (s === "🪙" && n === String(hero.gold)) || (s === "💎" && n === String(hero.gems)) || (s === "⚡" && n === `${hero.energy}/${hero.energyMax}`)
    || (e.name === "У вас" && n.replace("🪙", "") === String(hero.gold)) || (s === "🪙" && /^С собой|^У вас/.test(bare(e.name)) && n === String(hero.gold));
}

/** Реплика жителя Эльтара. */
export function speech(who, nodes, { small = false } = {}) {
  const w = WHO[who] ?? WHO.chron, sign = { chron: "book", zhdan: "antler", mirra: "compass", kip: "goblin", orren: "lantern", bran: "forge", grims: "shop", ivetta: "potion", born: "dice", torvald: "key" };
  return h("figure", { class: "say" + (small ? " say--small" : "") }, h("span", { class: "seal", data: { who: WHO[who] ? who : "chron" } }, icon(sign[who] ?? "book")),
    h("blockquote", { class: "say__box" }, h("p", { class: "say__who" }, h("b", { text: w.name }), h("span", { text: w.role })), nodes));
}

let last = { at: "", vals: {} };

/** view -> элемент. title: false - заголовок нарисовал каркас. */
export function renderView(view, ctx, { title = true } = {}) {
  const t = parse(view.text), hero = ctx.state?.hero, root = h("div", { class: "view stack", data: { at: view.at } });
  const was = last.at === view.at ? last.vals : null;
  const fit = (list) => list.map((b) => b.filter((e) => !inTop(e, hero) && !(e.mark === "done" && /^Шаг «.*пройден/.test(e.text)))).filter((b) => b.length);
  const above = fit(t.above), blocks = fit(t.blocks);
  last = { at: view.at, vals: Object.fromEntries(blocks.flat().filter((e) => e.kind === "pair").map((e) => [bare(e.name), e.value])) };
  const rows = (view.rows ?? []).map((r) => r.filter((b) => !isFrame(b, view))).filter((r) => r.length);
  const { rest, tabs } = attach(rows, blocks);

  if (title && t.title) root.append(h("h1", { class: "h1", text: t.title }));
  const one = tabs.filter((b) => b.c === "primary").length === 1; // выбранная вкладка, а не набор равных
  if (tabs.length) root.append(h("div", { class: "signs", role: "group", aria: { label: "Выбор" } }, tabs.map((b) => {
    const el = h("button", { class: "sign" + (one && b.c === "primary" ? " is-on" : ""), type: "button", text: b.l, aria: { pressed: one ? String(b.c === "primary") : undefined }, on: { click: () => tap(b, ctx, el) } });
    return el;
  })));
  if (above.length) root.append(h("div", { class: "outcome", role: "status" }, above.map((b) => h("div", null, drawEntries(b, ctx)))));

  if (view.who && WHO[view.who]) {
    // сценка: слова жителя - на пергаменте, списки ниже - как обычно
    const k = blocks.findIndex((b) => b.some(listy)), said = k < 0 ? blocks : blocks.slice(0, k);
    if (said.length) root.append(speech(view.who, said.map((b) => h("p", { class: "say__text" }, b.flatMap((e, i) => [i ? "\n" : "", ...rich(e.text)])))));
    root.append(...drawBlocks(k < 0 ? [] : blocks.slice(k), ctx, was));
  } else root.append(...drawBlocks(blocks, ctx, was));

  if (view.cards?.length) root.append(h("div", { class: "cards" }, view.cards.map((c) => h("article", { class: "card" }, c.pic && h("img", { src: img(c.pic), alt: "", loading: "lazy" }),
    h("div", { class: "card__body" }, h("h3", { class: "h2", text: c.title }), h("p", { class: "small muted keep" }, rich(c.text)), h("div", { class: "rows" }, c.buttons.filter((b) => b.p || b.url).map((b) => viewButton(b, ctx))))))));

  // главная кнопка: одна согласная на экран; несколько - это выбор, золотые - просто переходы
  const free = rest.flat(), greens = free.filter((b) => b.c === "positive"), golds = free.filter((b) => b.c === "primary");
  const main = greens.length === 1 && !(golds.length && rest.some((r) => r.includes(greens[0]) && r.length > 1)) ? greens[0] : null;
  let list = rest.map((r) => r.filter((b) => b !== main)).filter((r) => r.length);
  // одиночки вперемешку с парами складываем по двое; ставки «меньше - больше» не разлучаем
  if (list.length > 2 && list.every((r) => r.length < 3) && list.some((r) => r.length === 1) && !list.flat().some((b) => /[➖➕◀▶]/u.test(b.l) || b.l.length > 20)) { const all = list.flat(); list = []; while (all.length) list.push(all.splice(0, 2)); }
  if (list.length) root.append(h("div", { class: "rows" }, list.map((r) => h("div", { class: "row" + (r.length > 2 && r.every((b) => [...b.l].length <= 3) ? " row--grid" : "") }, r.map((b) => viewButton(b, ctx))))));
  if (main) root.append(h("div", { class: "view__main" }, viewButton(main, ctx, { main: true })));

  if (view.at === "abask") setTimeout(() => openCommand("50"), 0);
  return root;
}
