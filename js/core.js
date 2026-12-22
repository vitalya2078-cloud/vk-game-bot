// Ядро клиента: разметка, хранилище, связь с сервером, всплывашки и листы. Экранов здесь нет.
import { sheetBook } from "./book.js";
import { ERRORS } from "./texts.js";
import { VK } from "./vk.js";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const API = LOCAL ? "/api" : "https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/api";
const WAIT = 8000; // дольше ответа не ждём: показываем плашку и перечитываем состояние

// ---------------- разметка ----------------

const NS = "http://www.w3.org/2000/svg";

/** h("button", { class, text, on: { click }, data: { r: 2 }, aria: { label }, style: { "--v": .5 }, disabled }, ...дети) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "on") for (const [e, fn] of Object.entries(v)) fn && el.addEventListener(e, fn);
    else if (k === "data") { for (const [d, x] of Object.entries(v)) if (x !== undefined && x !== null && x !== false) el.dataset[d] = x; }
    else if (k === "aria") { for (const [d, x] of Object.entries(v)) if (x !== undefined && x !== null) el.setAttribute("aria-" + d, x); }
    else if (k === "style") { for (const [d, x] of Object.entries(v)) if (x !== undefined && x !== null) el.style.setProperty(d, x); }
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, children);
  return el;
}
function add(el, list) {
  for (const c of list) {
    if (Array.isArray(c)) add(el, c);
    else if (c !== undefined && c !== null && c !== false) el.append(c instanceof Node ? c : String(c));
  }
}

/** Значок из icons.svg: icon("map") или icon("i-map"). */
export function icon(id, cls = "ico") {
  const s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", "icons.svg#" + (id.startsWith("i-") ? id : "i-" + id));
  s.append(u);
  return s;
}

export const img = (key) => "./img/" + String(key).replace(/[^\w-]/g, "") + ".jpg";
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** 1 234, от миллиона 1,2 млн. */
export function num(n) {
  n = Number(n) || 0;
  const a = Math.abs(n), short = (d, s) => (Math.trunc(n / d * 10) / 10).toString().replace(".", ",") + "\u00a0" + s;
  if (a >= 1e9) return short(1e9, "млрд");
  if (a >= 1e6) return short(1e6, "млн");
  return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
}

// ---------------- то, что хранится на устройстве ----------------

const disk = {
  get(k) { try { return localStorage.getItem("eltar." + k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem("eltar." + k) : localStorage.setItem("eltar." + k, v); } catch { /* закрытый режим: живём без памяти */ } },
};
export { disk };

/** settings.sound = true сохраняется само. calm: null - как в системе, иначе решил игрок. */
export const settings = new Proxy({ sound: false, vibro: true, calm: null, ...JSON.parse(safe(disk.get("set"))) }, {
  set(t, k, v) {
    t[k] = v;
    disk.set("set", JSON.stringify(t));
    if (k === "calm") markCalm();
    return true;
  },
});
function safe(s) { try { return JSON.parse(s) && typeof JSON.parse(s) === "object" ? s : "{}"; } catch { return "{}"; } }

const less = matchMedia("(prefers-reduced-motion: reduce)");
export const calm = () => settings.calm ?? less.matches;
function markCalm() { document.documentElement.classList.toggle("is-calm", calm()); }
less.addEventListener?.("change", markCalm);
markCalm();

export function vibrate(ms) {
  if (settings.vibro && !document.hidden && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* нельзя без касания */ }
}

// ---------------- хранилище ----------------

/** state - последний ответ сервера, prev - предыдущий, at - когда пришёл (мс). */
// в ВК у каждого вошедшего своя запись: чужой герой с того же телефона не откроется
const SEAT = VK ? "s.vk" + VK.user : "s";
export const store = { state: null, prev: null, session: disk.get(SEAT), at: 0 };
const subs = new Set();
/** fn({ type: "answer"|"auth", view, snack, notes, state, prev, p, from }) после каждого ответа. Вернёт отписку. */
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
const emit = (e) => { for (const f of [...subs]) try { f(e); } catch (err) { console.error(err); } };

export function setSession(s) { store.session = s; disk.set(SEAT, s); if (!s) { store.state = store.prev = null; } }

// ---------------- связь ----------------

class Fail extends Error { constructor(code, text) { super(text || code); this.code = code; this.text = text; } }

export async function call(body) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), WAIT);
  const headers = { "Content-Type": "application/json" };
  const sent = store.session;
  if (sent && body.op !== "login") headers.Authorization = "Bearer " + sent;
  try {
    let r, d;
    try {
      r = await fetch(API, { method: "POST", headers, body: JSON.stringify(body), signal: stop.signal, cache: "no-store", credentials: "omit" });
      d = await r.json();
    } catch { throw new Fail("net"); }
    if (r.ok && d && !d.error) return d;
    const code = ["auth", "slow", "bad", "busy"].includes(d?.code) ? d.code : ({ 401: "auth", 429: "slow", 400: "bad" })[r.status] ?? "busy";
    throw new Fail(code, typeof d?.error === "string" ? d.error : "");
  } finally { clearTimeout(t); }
}

let busy = false, slowTill = 0;
export const isBusy = () => busy;

/** Нажатие кнопки игры. from - элемент кнопки: на нём видно ожидание. Второе нажатие, пока ждём первое, пропускается (null). */
export const press = (p, { from } = {}) => ask({ op: "press", p }, { p, from });
export const say = (text, { from } = {}) => ask({ op: "say", text: String(text) }, { from });
/** Перечитать состояние. quiet - без плашки о связи (фоновое обновление). */
export const refresh = ({ quiet } = {}) => ask({ op: "state" }, { quiet });

async function ask(body, { p, from, quiet } = {}) {
  if (busy || !store.session || Date.now() < slowTill) return null;
  busy = true;
  const root = document.documentElement;
  from?.classList.add("is-busy");
  from?.setAttribute("aria-busy", "true");
  root.classList.add("is-waiting");
  const late = setTimeout(() => root.classList.add("is-late"), 300);
  let fail = null, res = null;
  try {
    const d = await call(body);
    res = { view: d.view ?? null, snack: d.snack || "", notes: d.notes ?? [], state: d.state ?? store.state, prev: store.state, lost: !!bar };
    store.prev = store.state;
    store.state = res.state;
    store.at = Date.now();
    offline(false);
  } catch (e) { fail = e; }
  clearTimeout(late);
  root.classList.remove("is-waiting", "is-late");
  from?.classList.remove("is-busy");
  from?.removeAttribute("aria-busy");
  busy = false;
  if (!fail) { emit({ type: "answer", p, from, op: body.op, ...res }); return res; }
  if (!(fail instanceof Fail)) { console.error(fail); return null; }
  if (fail.code === "auth") { setSession(null); emit({ type: "auth" }); }
  else if (fail.code === "slow") { slowTill = Date.now() + 1000; if (!quiet) toast(fail.text || pick(ERRORS.slow), "bad"); }
  else if (fail.code === "bad") { toast(fail.text || pick(ERRORS.bad), "bad"); if (body.op !== "state") await refresh({ quiet: true }); }
  else if (!quiet) offline(true, fail.code === "busy" ? fail.text || pick(ERRORS.busy) : pick(ERRORS.net));
  return null;
}

/** Плашка «связь пропала». Повтор шлёт только state: сам ход мог сработать. */
let bar = null;
function offline(on, text) {
  bar?.remove();
  bar = null;
  if (!on) return;
  bar = h("div", { class: "netbar", role: "alert" }, h("span", { text }),
    h("button", { class: "btn btn--primary", type: "button", text: ERRORS.retry, on: { click: (e) => refresh_(e.currentTarget) } }));
  document.body.append(bar);
}
const refresh_ = (from) => ask({ op: "state" }, { from });
addEventListener("online", () => bar && ask({ op: "state" }, { quiet: true }));

// ---------------- всплывашка ----------------

let tray = null, toastT = 0;
/** kind: "", "good", "gold", "bad". Всегда одна: новая заменяет старую. Пустой текст убирает её. */
export function toast(text, kind = "") {
  if (!text) { clearTimeout(toastT); return tray?.replaceChildren(); }
  if (!tray) document.body.append(tray = h("div", { class: "toasts", role: "status", aria: { live: "polite" } }));
  const t = h("div", { class: "toast" + (kind ? " toast--" + kind : "") }, icon(kind === "bad" ? "close" : kind === "gold" ? "gold" : kind === "good" ? "check" : "book"), h("span", { text }));
  tray.replaceChildren(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.add("is-out"); toastT = setTimeout(() => t.remove(), 260); }, 2500 + Math.min(2500, text.length * 20));
}

// ---------------- лист снизу ----------------

const sheets = [];
export const sheetOpen = () => sheets.length > 0;
/** Закрыть верхний лист: системная «назад» и Esc. true - было что закрыть. */
export function closeTop() { const s = sheets[sheets.length - 1]; s?.close(); return !!s; }
export function closeSheets() { while (closeTop()); }

/** Лист поверх экрана. foot - узел в закреплённый низ. Вернёт { close, body }. */
export function sheet(node, { title = "", onClose, foot } = {}) {
  const back = document.activeElement;
  const id = "sh" + Math.random().toString(36).slice(2, 8);
  const x = h("button", { class: "btn btn--icon", type: "button", aria: { label: "Закрыть" }, on: { click: () => me.close() } }, icon("close"));
  const body = h("div", { class: "sheet__body", role: "dialog", tabindex: "-1", aria: { modal: "true", labelledby: id } },
    h("div", { class: "sheet__head" }, h("h2", { class: "h1", id, text: title }), x),
    h("div", { class: "sheet__scroll" }),
    foot && h("div", { class: "sheet__foot" }, foot));
  // формы оставляем как есть: они короткие, а клавиатура не любит перестановок
  const pages = node && !node.matches("form") ? sheetBook(node, body) : null;
  if (node) body.children[1].append(pages ?? node);
  const el = h("div", { class: "sheet" },
    h("button", { class: "sheet__veil", type: "button", tabindex: "-1", aria: { label: "Закрыть" }, on: { click: () => me.close() } }), body);
  let gone = false;
  const me = {
    el, body, book: pages,
    close() {
      if (gone) return;
      gone = true;
      sheets.splice(sheets.indexOf(me), 1);
      el.classList.remove("is-open");
      setTimeout(() => el.remove(), calm() ? 0 : 260);
      document.documentElement.classList.toggle("has-sheet", sheets.length > 0);
      if (back?.isConnected) back.focus({ preventScroll: true });
      pages?.dispatchEvent(new Event("gone"));
      onClose?.();
      document.dispatchEvent(new Event("sheets"));
    },
  };
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const all = [...body.querySelectorAll("a[href],button:not(:disabled),input,select,textarea")].filter((b) => b.offsetParent);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], now = document.activeElement;
    if (e.shiftKey && (now === first || now === body)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
  });
  document.body.append(el);
  sheets.push(me);
  document.documentElement.classList.add("has-sheet");
  void el.offsetWidth; // чтобы выезд был виден
  el.classList.add("is-open");
  body.focus({ preventScroll: true });
  document.dispatchEvent(new Event("sheets"));
  return me;
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && closeTop()) e.preventDefault(); });

/** Вопрос «точно?». true - согласились. */
export function confirmBox({ title, text, yes = "Да", no = "Нет", danger = false }) {
  return new Promise((done) => {
    let ok = false;
    const s = sheet(text ? h("p", { text }) : null, {
      title,
      onClose: () => done(ok),
      foot: h("div", { class: "row" },
        h("button", { class: "btn", type: "button", text: no, on: { click: () => s.close() } }),
        h("button", { class: "btn " + (danger ? "btn--negative" : "btn--primary"), type: "button", text: yes, on: { click: () => { ok = true; s.close(); } } })),
    });
  });
}
