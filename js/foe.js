// Облик врага без картинки: резная маска в цвет земли (masks.js) и рунный круг в цвете его урона.
import { h, icon } from "./core.js";
import { MASKS } from "./masks.js";

const NS = "http://www.w3.org/2000/svg";
/** Цвета земли: тень, тело, свет. */
const INKS = {
  1: [[14, 26, 16], [104, 158, 84], [236, 250, 206]], 2: [[30, 17, 10], [196, 116, 54], [255, 226, 172]], 3: [[14, 18, 40], [104, 132, 214], [228, 238, 255]],
  4: [[34, 11, 8], [222, 92, 44], [255, 226, 160]], 5: [[20, 11, 38], [146, 98, 214], [240, 222, 255]], 6: [[14, 28, 44], [116, 172, 216], [246, 253, 255]],
  7: [[6, 30, 34], [48, 158, 154], [214, 255, 244]], 8: [[32, 28, 22], [194, 176, 122], [255, 252, 228]], 9: [[34, 23, 8], [204, 148, 58], [255, 242, 190]],
  10: [[32, 9, 28], [198, 78, 142], [255, 220, 242]], 99: [[34, 10, 10], [198, 66, 54], [255, 220, 184]],
};
/** Чем бьёт: цвет круга, значок, слово. */
export const HARM = { phys: ["#e3a85f", "atk", "бьёт оружием"], magic: ["#8fa6ff", "matk", "бьёт чарами"], mixed: ["#d98be8", "skill", "бьёт и колдует"] };
/** Знаки новее старых телефонов: чем заменить. */
const OLD = { "🧌": "👺", "🪱": "🐛", "🧊": "🗿", "🕳": "🌑" };

const S = 320;
let probe = null;
/** Есть ли у системы такой знак: пустые квадраты у всех неизвестных одинаковы. */
function drawable(e) {
  probe ??= h("canvas", { width: 24, height: 24 }).getContext("2d", { willReadFrequently: true });
  const shot = (t) => {
    probe.clearRect(0, 0, 24, 24);
    probe.font = "18px sans-serif";
    probe.fillText(t, 0, 19);
    return probe.getImageData(0, 0, 24, 24).data.join();
  };
  return shot(e) !== shot("\u{1FFFE}") && shot(e) !== shot("");
}

const mix = (a, b, k) => a + (b - a) * k, rgb = (c, k = 1) => `rgba(${c.map(Math.round)},${k})`, blend = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
const board = () => { const c = h("canvas", { width: S, height: S }); return [c, c.getContext("2d")]; };
/** Нарисовать половину и её зеркало. */
function both(g, f) {
  for (const x of [1, -1]) {
    g.save();
    g.translate(S / 2, S / 2);
    g.scale(x * S / 228, S / 228);
    f();
    g.restore();
  }
}

/** Резная маска: тёмное тело, грани в цвет земли, светлая кромка, глаза отдельным слоем. */
function carve(m, land) {
  const [lo, mid, hi] = INKS[land] ?? INKS[3], [c, g] = board(), [eyes, y] = board();
  const paths = (list) => (list ?? []).map((d) => new Path2D(d));
  const body = new Path2D(m.b), up = (a, b) => { const q = g.createLinearGradient(0, -100, 0, 100); q.addColorStop(0, rgb(a)); q.addColorStop(1, rgb(b)); return q; };
  both(g, () => { g.fillStyle = up(blend(lo, mid, .62), blend(lo, mid, .1)); g.fill(body); });
  both(g, () => {
    g.save();
    g.clip(body);
    for (const p of paths(m.m)) { g.fillStyle = up(mid, blend(lo, mid, .3)); g.fill(p); }
    for (const p of paths(m.d)) { g.fillStyle = rgb(lo.map((v) => v * .35)); g.fill(p); }
    g.restore();
    for (const p of paths(m.s)) { g.fillStyle = up(blend(mid, hi, .8), blend(mid, hi, .15)); g.fill(p); }
    // ось не обводим: половины срастаются без шва
    g.beginPath();
    g.rect(.8, -120, 120, 240);
    g.clip();
    g.lineWidth = 1.5;
    g.strokeStyle = rgb(blend(mid, hi, .62), .85);
    g.stroke(body);
    g.lineWidth = 1;
    g.strokeStyle = rgb(hi, .22);
    for (const p of paths(m.m)) g.stroke(p);
  });
  // свет сверху слева, снизу фигура уходит в тень
  g.globalCompositeOperation = "source-atop";
  const l = g.createLinearGradient(S * .15, 0, S * .85, S);
  l.addColorStop(0, rgb(hi, .3));
  l.addColorStop(.45, rgb(hi, 0));
  l.addColorStop(.55, "rgba(4,4,9,0)");
  l.addColorStop(1, "rgba(4,4,9,.62)");
  g.fillStyle = l;
  g.fillRect(0, 0, S, S);
  both(y, () => {
    y.shadowColor = rgb(blend(mid, hi, .4));
    y.shadowBlur = 22;
    y.fillStyle = rgb(hi);
    for (const p of paths(m.e)) { y.fill(p); y.fill(p); }
    if (!m.p) return;
    y.shadowBlur = 0;
    y.fillStyle = "#08060c";
    y.fill(new Path2D(m.p));
  });
  return { c, eyes };
}

/** Запасной путь для незнакомого врага: его знак двумя красками. */
function duotone(emoji, land) {
  const c = h("canvas", { width: S, height: S }), g = c.getContext("2d", { willReadFrequently: true });
  const sign = drawable(emoji) ? emoji : OLD[emoji] ?? "👹";
  g.font = `${S * .66}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(sign, S / 2, S * .54);
  const d = g.getImageData(0, 0, S, S), p = d.data, [lo, mid, hi] = INKS[land] ?? INKS[3];
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const v = (i / 4 / S | 0) / S, k = Math.max(0, Math.min(1, (p[i] * .3 + p[i + 1] * .56 + p[i + 2] * .14) / 255 - Math.max(0, v - .5)));
    const a = k < .5 ? lo : mid, b = k < .5 ? mid : hi, q = k < .5 ? k * 2 : k * 2 - 1;
    for (let j = 0; j < 3; j++) p[i + j] = mix(mix(a[j], b[j], q), p[i + j], .15);
  }
  g.putImageData(d, 0, 0);
  return { c, eyes: null };
}

const cache = new Map();
/** Холсты: облик, глаза и белый силуэт для вспышки. */
function engrave(mob, land) {
  const id = mob.key + mob.emoji + land + mob.elite;
  if (cache.has(id)) return cache.get(id);
  const { c, eyes } = MASKS[mob.key] ? carve(MASKS[mob.key], land) : duotone(mob.emoji, land);
  const [, mid] = INKS[land] ?? INKS[3], [body, b] = board(), [white, w] = board();
  b.shadowColor = mob.elite ? "#ff8a3d" : rgb(mid);
  b.shadowBlur = 26;
  b.drawImage(c, 0, 0);
  b.shadowBlur = 0;
  b.drawImage(c, 0, 0);
  w.drawImage(c, 0, 0);
  w.globalCompositeOperation = "source-in";
  w.fillStyle = "#fff6df";
  w.fillRect(0, 0, S, S);
  const res = { body, eyes, white };
  if (cache.size > 7) cache.delete(cache.keys().next().value);
  cache.set(id, res);
  return res;
}
/** Враг на сцене один, поэтому готовые холсты ставим прямо в неё, без копий. */
function layer(c, cls) { c.className = cls; c.getAnimations?.().forEach((a) => a.cancel()); return c; }
/** Нарисовать заранее, до начала движения. */
export const prepare = (mob, land) => void engrave(mob, land);

/** Рунный круг: кольца, засечки и знаки, похожие на резьбу. */
export function runes(seed) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "-100 -100 200 200");
  s.setAttribute("class", "brune");
  s.setAttribute("aria-hidden", "true");
  const add = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); s.append(e); };
  add("circle", { r: 95, "stroke-width": 2 });
  add("circle", { r: 74, "stroke-width": 1.2 });
  const R = ["M-4-7V7M-4-7L4-2L-4 2", "M-4-7V7M-4 0L4-6M-4 0L4 6", "M0-7V7M-5-3L0-7L5-3", "M-4-7V7M4-7V7M-4-2L4 2", "M-4-7L4 0L-4 7", "M0-7V7M-4-4L4 1M-4 1L4 6", "M-5 7L0-7L5 7M-3 2H3", "M0-7L5 0L0 7L-5 0Z"];
  let n = seed;
  for (let i = 0; i < 12; i++) {
    n = (n * 73 + 41) % 997;
    add("path", { d: R[n % R.length], transform: `rotate(${i * 30}) translate(0 -84.5)`, "stroke-width": 1.9 });
    add("path", { d: "M0-93V-88", transform: `rotate(${i * 30 + 15})`, "stroke-width": 1.5 });
  }
  return s;
}

/** Фигура врага. Слои: move - выпады, wind - замах, breath - дыхание. */
export function foeFigure(mob, land) {
  const art = engrave(mob, land), harm = HARM[harmOf(mob.type)] ?? HARM.phys;
  const white = layer(art.white, "bfoe__white");
  const breath = h("div", { class: "bfoe__breath" }, layer(art.body, "bfoe__art"), art.eyes && layer(art.eyes, "bfoe__eyes"), white);
  const move = h("div", { class: "bfoe__move" }, h("div", { class: "bfoe__wind" }, breath));
  const seed = [...mob.key].reduce((a, c) => a * 7 % 991 + c.charCodeAt(0), 3);
  const el = h("div", { class: "bfoe" + (mob.elite ? " is-elite" : ""), style: { "--harm": harm[0] }, aria: { hidden: "true" } },
    h("i", { class: "bfoe__disk" }), runes(seed), h("i", { class: "bfoe__shade" }), move, h("span", { class: "bfoe__sign" }));
  return { el, move, white };
}
/** Сервер шлёт тип урона буквой, договор - словом: понимаем оба. */
export const harmOf = (type) => ({ p: "phys", m: "magic", x: "mixed" })[type] ?? type;
export const harmTag = (type) => { const x = HARM[harmOf(type)] ?? HARM.phys; return h("span", { class: "tag", title: x[2] }, icon(x[1]), h("span", { class: "sr", text: x[2] })); };
