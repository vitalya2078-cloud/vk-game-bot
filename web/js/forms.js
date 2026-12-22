// Формы вместо «напишите боту»: письмо, подарок, перевод, поиск, имя, промокод и любая команда из текста.
import { h, icon, sheet, say, disk } from "./core.js";

const ID = { k: "id", name: "Номер героя", mode: "numeric", max: 10, test: (v) => /^\d+$/.test(v), bad: "Номер - это цифры, он виден в профиле героя" };
const SUM = (name) => ({ k: "n", name, mode: "numeric", max: 9, test: (v) => /^[1-9]\d*$/.test(v), bad: "Нужно целое число больше нуля" });
export const NAME = { k: "name", name: "Имя героя", max: 20, test: (v) => /^[\p{L}\p{N}][\p{L}\p{N} -]{2,19}$/u.test(v), bad: "От 3 до 20 знаков: буквы, цифры, пробел и дефис" };

export const FORMS = {
  pm: { title: "Письмо", icon: "quest", hint: "Гонец отнесёт письмо другому герою.", go: "Отправить", fields: [ID, { k: "t", name: "Текст", max: 500, area: true, test: (v) => !!v, bad: "Напишите хоть слово" }], make: (v) => `лс ${v.id} ${v.t}` },
  gift: { title: "Подарок", icon: "chest", hint: "Кристаллы для друга.", go: "Подарить", fields: [ID, SUM("Сколько кристаллов")], make: (v) => `подарить ${v.id} ${v.n}` },
  send: { title: "Перевод", icon: "gold", hint: "Золото дойдёт сразу, небольшая комиссия идёт в казну.", go: "Перевести", fields: [ID, SUM("Сколько золота")], make: (v) => `перевести ${v.id} ${v.n}` },
  find: { title: "Найти героя", icon: "search", hint: "Откроется страница героя.", go: "Найти", fields: [ID], make: (v) => `профиль ${v.id}` },
  nick: { title: "Сменить имя", icon: "quest", hint: "Первый раз бесплатно, потом за золото.", go: "Вписать", fields: [NAME], make: (v) => `ник ${v.name}` },
  promo: { title: "Промокод", icon: "chest", hint: "Введите код, и подарок ваш.", go: "Забрать", fields: [{ k: "c", name: "Код", max: 40, test: (v) => !!v, bad: "Введите код" }], make: (v) => `промокод ${v.c}` },
};

let n = 0;
/** Поле с подписью и ошибкой под ним. Вернёт { el, input, check() }. */
export function field(f, value = "") {
  const id = "f" + ++n;
  const input = h(f.area ? "textarea" : "input", { class: "input", id, maxlength: f.max, inputmode: f.mode, rows: f.area ? 4 : undefined, autocomplete: "off", autocapitalize: f.k === "c" ? "characters" : "sentences", enterkeyhint: "send", aria: { describedby: id + "e" } });
  input.value = value;
  const err = h("p", { class: "field__err", id: id + "e", role: "alert" });
  const check = () => {
    const v = input.value.trim().replace(/\s+/g, f.area ? "$&" : " "), ok = f.test(v);
    input.setAttribute("aria-invalid", String(!ok));
    err.textContent = ok ? "" : f.bad;
    return ok ? v : null;
  };
  input.addEventListener("input", () => { if (input.getAttribute("aria-invalid") === "true") check(); });
  // клавиатура телефона не должна закрывать поле
  input.addEventListener("focus", () => setTimeout(() => input.isConnected && input.scrollIntoView({ block: "center" }), 300));
  return { el: h("div", { class: "field" }, h("label", { class: "field__name", for: id, text: f.name }), input, err), input, check };
}

/** Форма листом. kind - ключ FORMS, preset - { id: 12 }. */
export function openForm(kind, preset = {}) {
  const f = FORMS[kind];
  const list = f.fields.map((x) => ({ k: x.k, ...field(x, preset[x.k] ?? (x.k === "id" ? disk.get("pal") ?? "" : "")) }));
  const btn = h("button", { class: "btn btn--main btn--wide", type: "submit" }, icon(f.icon), h("span", { text: f.go }));
  const form = h("form", { class: "stack", novalidate: true, on: { submit: async (e) => {
    e.preventDefault();
    const v = {};
    let bad = null;
    for (const x of list) { v[x.k] = x.check(); if (v[x.k] === null) bad ??= x; }
    if (bad) return bad.input.focus();
    if (v.id) disk.set("pal", v.id);
    const r = await say(f.make(v), { from: btn });
    if (r && !r.view) s.close();
  } } }, h("p", { class: "muted", text: f.hint }), list.map((x) => x.el), btn);
  const s = sheet(form, { title: f.title });
  (list.find((x) => !x.input.value) ?? list[0]).input.focus();
}

/** Команда из текста: «дуэль 12 100». Пример внутри выделен, его осталось заменить. */
export function openCommand(cmd) {
  const f = field({ k: "x", name: "Что сказать", max: 200, test: (v) => !!v, bad: "Напишите хоть слово" }, cmd);
  const btn = h("button", { class: "btn btn--main btn--wide", type: "submit", text: "Сказать" });
  const s = sheet(h("form", { class: "stack", novalidate: true, on: { submit: async (e) => {
    e.preventDefault();
    const v = f.check();
    if (v === null) return f.input.focus();
    const r = await say(v, { from: btn });
    if (r && !r.view) s.close();
  } } }, h("p", { class: "muted", text: /\d/.test(cmd) ? "Замените число в примере на своё." : "Впишите своё и отправьте." }), f.el, btn), { title: "Слово Летописцу" });
  f.input.focus();
  const m = /\d+/.exec(cmd) ?? / .+$/.exec(cmd);
  if (m) f.input.setSelectionRange(m.index + (m[0][0] === " " ? 1 : 0), m.index + m[0].length);
}

/** Поиск раздела по слову. */
export function searchBox() {
  const input = h("input", { class: "input", type: "search", maxlength: 60, placeholder: "Например: рыбалка", enterkeyhint: "search", autocomplete: "off", aria: { label: "Что найти" } });
  const btn = h("button", { class: "btn btn--icon", type: "submit", aria: { label: "Найти" } }, icon("search"));
  return h("form", { class: "line search", role: "search", on: { submit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) say(v, { from: btn }); else input.focus(); } } }, input, btn);
}
