// Книга: содержимое, которое не влезло в экран, само делится на страницы. Прокрутки в игре нет.
// Листают стрелками, пальцем, колесом и клавишами. Узлы переносятся живьём: нажатия и поля остаются.
import { h, icon, calm } from "./core.js";

const SPLIT = ".view,.stack,.panel,.ents,.prose,.outcome,.paper,.tiles,.rows,.cards,.pairs,.stats,.bagged,.log,.steps-list,.say,.say__box,section";
const HEAD = ".panel__head,.rule,.ent__head,.say__who,h1,h2,h3";
const places = new Map(); // ключ экрана -> на какой странице были
export const forget = (key) => void places.delete(key);

/** Длинный абзац делим по словам. */
function carveText(p, fits, log) {
  const tail = p.cloneNode(false);
  while (p.lastChild && !fits()) tail.prepend(p.lastChild);
  const next = tail.firstChild;
  if (next?.nodeType === 3) {
    const parts = next.data.split(/(?<=\s)/), rest = document.createTextNode(""), keep = document.createTextNode("");
    p.append(keep);
    let lo = 0, hi = parts.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; keep.data = parts.slice(0, m).join(""); if (fits()) lo = m; else hi = m - 1; }
    keep.data = parts.slice(0, lo).join("");
    rest.data = parts.slice(lo).join("");
    next.replaceWith(rest);
    if (!keep.data) keep.remove();
  }
  if (!p.textContent.trim()) { p.append(...tail.childNodes); return null; }
  log.push([p, tail]);
  return tail;
}
/** Отрезать от блока то, что не влезло. null - блок неделим. */
function carve(el, fits, log) {
  if (el.matches("p:not(.item__name)") && el.textContent.length > 60) return carveText(el, fits, log);
  if (!el.matches(SPLIT) || !el.childElementCount) return null;
  const tail = el.cloneNode(false);
  while (el.lastElementChild && !fits()) tail.prepend(el.lastElementChild);
  const next = tail.firstElementChild;
  if (next && !next.matches(HEAD)) { el.append(next); tail.prepend(carve(next, fits, log) ?? next); }
  while (el.lastElementChild?.matches(HEAD)) tail.prepend(el.lastElementChild);
  if (!el.childElementCount) { el.append(...tail.childNodes); return null; }
  log.push([el, tail]);
  return tail;
}

const isPin = (n) => n.matches(".view__main,.is-pin"), isTop = (n) => n.matches(".signs,.is-top") || n.matches(".outcome") && n.textContent.length < 140;

/**
 * root - .view/.stack с содержимым. fill: занять всё место родителя (экран); иначе высота по содержимому, но не больше room().
 * Закреплены: .view__main и .is-pin внизу, .signs, .is-top и короткий итог сверху.
 */
export function book(root, { key = "", fill = false, room } = {}) {
  let items = [], log = [], leaves = [], at = places.get(key) ?? 0, cls = "", wide = 0, tall = 0;
  const top = h("div", { class: "book__top" }), view = h("div", { class: "book__view" }), foot = h("div", { class: "book__foot" });
  const dots = h("span", { class: "book__dots" });
  const arrow = (d, name) => h("button", { class: "book__go", type: "button", aria: { label: name }, on: { click: () => turn(d) } }, icon(d < 0 ? "back" : "next"));
  const prev = arrow(-1, "Предыдущая страница"), next = arrow(1, "Следующая страница");
  const nav = h("div", { class: "book__nav", role: "group", aria: { label: "Страницы" }, hidden: true }, prev, dots, next);
  const el = h("div", { class: "book" + (fill ? " book--fill" : "") }, top, view, nav, foot);

  function put(node) {
    undo();
    cls = node.className;
    if (node.dataset.at) view.dataset.at = node.dataset.at;
    const kids = [...node.children], pins = kids.filter(isPin), tops = kids.filter(isTop);
    items = kids.filter((n) => !pins.includes(n) && !tops.includes(n));
    top.replaceChildren(...(tops.length ? [h("div", { class: cls }, tops)] : []));
    foot.replaceChildren(...(pins.length ? [h("div", { class: cls }, pins)] : []));
    view.replaceChildren(...items);
    if (el.isConnected) flow();
  }
  function undo() {
    for (const [a, b] of log.reverse()) { a.append(...b.childNodes); a.normalize(); b.remove(); }
    log = [];
    for (const n of rows) items.push(n);
    rows = [];
  }
  let rows = [];
  const leaf = (nodes = []) => h("div", { class: `leaf ${cls}` }, nodes);
  const limit = () => fill ? view.clientHeight : Math.floor(room());

  function flow() {
    const order = [...items, ...rows];
    undo();
    items = order.filter((n, i) => order.indexOf(n) === i);
    foot.querySelector(".book__rows")?.remove();
    nav.hidden = true;
    if (!fill) view.style.height = "0px";
    let one = leaf(items), max = limit();
    view.replaceChildren(one);
    if (max < 40) return;
    if (one.offsetHeight <= max + 1) { leaves = [one]; return done(one.offsetHeight); }
    // не влезло: короткие действия закрепляем, остальное делим на страницы
    nav.hidden = false;
    const acts = items.filter((n) => n.matches(".rows"));
    if (acts.length === 1 && acts[0].offsetHeight <= max * .3 && items.length > 1) {
      rows = acts;
      items = items.filter((n) => n !== acts[0]);
      foot.prepend(h("div", { class: `book__rows ${cls}` }, acts));
    }
    max = limit();
    leaves = [];
    const wait = [...items];
    let cur = leaf(), high = 0;
    view.replaceChildren(cur);
    const fits = () => cur.offsetHeight <= max;
    const close = () => { high = Math.max(high, cur.getBoundingClientRect().height); leaves.push(cur); cur.hidden = true; cur = leaf(); view.append(cur); };
    for (let guard = 0; wait.length && guard < 400; guard++) {
      const n = wait.shift(), room = max - cur.offsetHeight;
      cur.append(n);
      if (fits()) continue;
      const solid = n.offsetHeight <= max && room < max * (n.matches(".cards,.tiles,.bagged") || n.matches(SPLIT) && n.querySelectorAll(".ent,.pair,.card,.btn").length > 2 ? .2 : .42) && cur.childElementCount > 1; // целиком ляжет на новую страницу
      const tail = solid ? null : carve(n, fits, log);
      if (tail) { wait.unshift(tail); close(); continue; }
      if (cur.childElementCount > 1) {
        wait.unshift(n);
        n.remove();
        while (cur.childElementCount > 1 && cur.lastElementChild.matches(HEAD)) wait.unshift(cur.removeChild(cur.lastElementChild));
      } else squeeze(cur, max); // один неделимый блок выше экрана
      close();
    }
    if (cur.childElementCount) close();
    cur.remove();
    done(Math.min(max, high));
  }
  function done(height) {
    if (!fill) view.style.height = height + "px";
    show(Math.min(at, leaves.length - 1));
  }
  function show(i, dir = 0) {
    at = Math.max(0, i);
    if (key) places.set(key, at);
    leaves.forEach((l, k) => { l.hidden = k !== at; });
    prev.setAttribute("aria-disabled", String(at === 0));
    next.setAttribute("aria-disabled", String(at === leaves.length - 1));
    dots.replaceChildren(...(leaves.length <= 7 ? leaves.map((_, k) => h("i", { class: k === at ? "is-on" : "" })) : [h("b", { text: `${at + 1} / ${leaves.length}` })]), h("span", { class: "sr", text: `Страница ${at + 1} из ${leaves.length}` }));
    if (dir && !calm() && !leaves[at].style.transform) leaves[at].animate([{ transform: `translate3d(${dir * 46}px,0,0) rotateY(${dir * 14}deg)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "cubic-bezier(.2,.75,.25,1)" });
  }
  function turn(d) { const to = at + d; if (to < 0 || to >= leaves.length) return false; show(to, d); return true; }

  // палец: вбок или вверх-вниз, как привыкли
  let x0 = null, y0 = 0;
  el.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 === null || leaves.length < 2) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0, d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    x0 = null;
    if (Math.abs(d) > 48 && !leaves[at].classList.contains("is-tall")) turn(d < 0 ? 1 : -1);
  }, { passive: true });
  let quiet = 0;
  el.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) < 8 || e.timeStamp < quiet || leaves.length < 2) return; quiet = e.timeStamp + 320; turn(e.deltaY > 0 ? 1 : -1); }, { passive: true });

  const typing = () => el.contains(document.activeElement) && document.activeElement.matches("input,textarea");
  new ResizeObserver(() => {
    if (!el.isConnected || typing() && leaves.length) return;
    const w = el.clientWidth, t = fill ? el.clientHeight : innerHeight;
    if (!w || w === wide && t === tall) return;
    wide = w; tall = t;
    flow();
  }).observe(el);
  if (!fill) { const re = () => { if (!el.isConnected) return; if (typing() || tall === innerHeight) return; tall = innerHeight; flow(); }; addEventListener("resize", re); el.addEventListener("gone", () => removeEventListener("resize", re), { once: true }); }
  document.fonts?.ready.then(() => { if (el.isConnected && !typing()) flow(); });
  Object.assign(el, { put, turn, flow });
  put(root);
  return el;
}

/** Неделимый блок ужимаем под страницу. Прокрутка остаётся только на случай совсем крошечного экрана. */
function squeeze(el, max) {
  for (let k = .96; k >= .62; k -= .04) {
    Object.assign(el.style, { width: 100 / k + "%", transform: `scale(${k})`, transformOrigin: "0 0" });
    if (el.offsetHeight * k <= max) return;
  }
  Object.assign(el.style, { width: "", transform: "" });
  el.classList.add("is-tall");
}

/** Книга внутри листа снизу: растёт по содержимому, выше листа не вырастает. */
export function sheetBook(node, body) {
  const wrap = h("div", { class: "stack" }, node), one = node.matches?.(".stack,.view") ? node : wrap;
  const b = book(one, { room: () => innerHeight * .84 - (body.offsetHeight - b.querySelector(".book__view").offsetHeight) });
  return b;
}
addEventListener("keydown", (e) => {
  if (e.target.matches?.("input,textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
  const d = ({ ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 })[e.key];
  if (!d) return;
  const all = [...document.querySelectorAll(".sheet.is-open .book")], b = all.at(-1) ?? (document.querySelector(".sheet.is-open") ? null : document.querySelector(".page .book"));
  if (b?.turn(d)) e.preventDefault();
});
