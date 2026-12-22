// Где какой раздел: таблица «ключ места -> вкладка и группа». Ключа нет в таблице - он не теряется, а попадает в «Ещё» Лагеря.
import { h, icon, toast, img } from "./core.js";

/** [вкладка, группа, подпись группы, ключи] */
export const GROUPS = [
  ["camp", "take", "Забрать", "daily q ct wk rtG"],
  ["camp", "free", "Без энергии", "fsh gather ex hs bd"],
  ["camp", "book", "Летопись и праздники", "story ev"],
  ["map", "trials", "Испытания", "hn tri wb ab"],
  ["map", "heroes", "Герои", "arena dlF duo top wbL"],
  ["hero", "growth", "Рост", "tal aw pets heroF bst ach ttl set rf rb"],
  ["town", "shop", "Лавка", "shP elx bgV stk res chs lux"],
  ["town", "craft", "Мастера", "forge alch bnk"],
  ["town", "trade", "Торг с героями", "mkt auc"],
  ["town", "tavern", "Таверна", "tavern sl0 bj rc dr lk mi mg"],
  ["people", "circle", "Ваш круг", "fr inv guild mn fam"],
];
/** Живут в настройках, у вкладок их не показываем. */
export const IN_SETTINGS = ["ntf", "pass", "hlp", "help", "about"];
/** Сами вкладки и то, что есть в каркасе: плитка не нужна. */
const FRAME = ["map", "hero", "bag", "gear", "shop", "gm", "cat", "nx", "card", "brg", "web", "webX", "webOut", "fund", "tut", "it", "refill", "more"];

const known = new Set([...GROUPS.flatMap((g) => g[3].split(" ")), ...IN_SETTINGS, ...FRAME]);
const at = Object.fromEntries(GROUPS.flatMap((g) => g[3].split(" ").map((k) => [k, g[0]])));
export const tabOf = (key) => at[key] ?? null;

export const LOOK = {
  daily: "chest", q: "quest", ct: "hunt", wk: "clock", rtG: "chest", fsh: "fish", gather: "key", ex: "pet", hs: "lantern", bd: "town", ev: "crown", story: "book",
  hn: "hunt", tri: "tower", wb: "boss", ab: "auto", arena: "arena", dlF: "strike", duo: "guild", top: "crown", wbL: "book",
  tal: "skill", aw: "xp", pets: "pet", heroF: "power", bst: "book", ach: "crown", ttl: "quest", set: "armor", rf: "windup", rb: "counter",
  shP: "potion", elx: "potion", bgV: "armor", stk: "shop", res: "compass", chs: "chest", lux: "gem", forge: "forge", alch: "potion", bnk: "gold",
  mkt: "shop", auc: "forge", tavern: "dice", sl0: "gem", bj: "tavern", rc: "pet", dr: "key", lk: "lock", mi: "bomb", mg: "arena",
  fr: "hero", inv: "guild", guild: "guild", mn: "book", fam: "lantern", ntf: "clock", pass: "crown", hlp: "quest", help: "quest", about: "book",
};
export const lookOf = (key) => LOOK[key] ?? "compass";

/** Места группы: открытые и ближайшая закрытая ступень вкладки. */
export function placesOf(state, tab, group) {
  const all = state?.places ?? [];
  const list = group === "rest" ? all.filter((x) => !known.has(x.key))
    : (GROUPS.find((g) => g[0] === tab && g[1] === group)?.[3].split(" ") ?? []).map((k) => all.find((x) => x.key === k)).filter(Boolean);
  const shut = all.filter((x) => x.locked && (at[x.key] ?? "camp") === tab).map((x) => x.locked);
  const near = Math.min(...shut);
  return list.filter((x) => !x.locked || x.locked === near);
}
/** Есть ли на вкладке что забрать. */
export const tabDot = (state, tab) => (state?.places ?? []).some((x) => x.dot && !x.locked && (at[x.key] ?? (known.has(x.key) ? null : "camp")) === tab);

/** Плитка раздела. */
export function placeTile(x, press) {
  const el = h("button", { class: "tile" + (x.locked ? " is-locked" : ""), type: "button", data: { key: x.key }, aria: { disabled: x.locked ? "true" : undefined, label: x.dot && !x.locked ? `${x.name}, есть что забрать` : undefined },
    on: { click: () => x.locked ? toast(`Откроется с ${x.locked} уровня`) : press(x.p, { from: el }) } },
  icon(x.locked ? "lock" : lookOf(x.key)), h("span", { text: x.name }),
  x.locked && h("small", { text: `с ${x.locked} уровня` }),
  x.dot && !x.locked && h("i", { class: "dot" }));
  return el;
}

/** Все группы вкладки: заголовок и плитки. Пустые группы пропускает. skip - какие группы не рисовать. */
export function placeGroups(ctx, tab, { only, skip = [] } = {}) {
  const out = [];
  const list = [...GROUPS.filter((g) => g[0] === tab), ...(tab === "camp" ? [["camp", "rest", "Ещё"]] : [])];
  for (const [, id, name] of list) {
    if ((only && !only.includes(id)) || skip.includes(id)) continue;
    const items = placesOf(ctx.state, tab, id);
    if (items.length) out.push(h("section", { class: "stack", data: { group: id } }, h("h2", { class: "rule", text: name }), h("div", { class: "tiles" }, items.map((x) => placeTile(x, ctx.press)))));
  }
  return out;
}

/** Горы под картиной: видны только на широком экране. */
function hills() {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  for (const [k, v] of [["class", "scene__hills"], ["viewBox", "0 0 700 200"], ["preserveAspectRatio", "none"], ["aria-hidden", "true"]]) s.setAttribute(k, v);
  p.setAttribute("fill", "currentColor");
  p.setAttribute("d", "M0 90l40 14 50-26 60 34 70-10 60 18 80-40 50-10 40-22 60-6 40 26 70-20 80 34V200H0z");
  s.append(p);
  return s;
}

/** Нарисовать сцену экрана (картина над текстом, на компьютере - слева). Вызывать из render/update. */
export function paintScene(ctx, { pic, title, sub, low, blob, land, nodes = [] } = {}) {
  const s = ctx.scene;
  const old = s.querySelector(".scene__pic");
  const src = pic ? img(pic) : null;
  // ту же картину не перезагружаем: иначе мигает
  const p = old && old.dataset.pic === pic ? old : h("img", { class: "scene__pic", alt: "", data: { pic }, src, decoding: "async" });
  s.className = "scene" + (low ? " scene--low" : "") + (blob ? " scene--blob" : "");
  if (land) s.dataset.land = land; else delete s.dataset.land;
  s.replaceChildren(...[p, hills(), title || sub ? h("div", { class: "scene__cap" }, title && h("h1", { class: "h-title" }, title), sub && h("p", { text: sub })) : null, ...nodes].filter(Boolean));
}
