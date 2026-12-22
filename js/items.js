// Вещи: ячейка, подпись, сравнение. Общие для сумки, итога боя и листа вещи.
import { h, icon, num } from "./core.js";

export const RAR = ["обычная", "необычная", "редкая", "эпическая", "легендарная", "мифическая", "героическая"];
/** Характеристика сервера -> значок. */
export function statIcon(n) {
  const s = n.toLowerCase();
  return /маг.*атак/.test(s) ? "matk" : /маг.*защ/.test(s) ? "mdef" : /атак/.test(s) ? "atk" : /защ/.test(s) ? "def" : /здоров/.test(s) ? "hp" : /крит/.test(s) ? "crit" : /уклон/.test(s) ? "dodge" : /скор|ход/.test(s) ? "haste" : "power";
}
export const itemSub = (x) => [RAR[x.rar] ?? x.rarName, x.lvl + " ур.", "сила " + num(x.power)].join(", ");

export function itemCell(x, { tag = "button", level = 999, on, sel } = {}) {
  const shut = (x.need ?? 0) > level, mark = shut ? "lock" : x.foreign ? "close" : x.better ? "up" : null;
  return h(tag, { class: "cell" + (x.foreign ? " is-foreign" : "") + (shut ? " is-shut" : "") + (sel ? " is-on" : ""), type: tag === "button" ? "button" : null, data: { r: x.rar, i: x.i }, on: on && { click: on },
    aria: { label: [x.name, RAR[x.rar], x.up ? "+" + x.up : "", x.lvl + " уровень", x.better ? "лучше надетой" : "", x.foreign ? "вещь другого класса" : "", shut ? `нужен ${x.need} уровень` : ""].filter(Boolean).join(", ") }, role: tag === "button" ? null : "img" },
  icon(x.slot), x.up ? h("span", { class: "cell__up", text: "+" + x.up }) : null, h("span", { class: "cell__lvl", text: x.lvl }), mark && h("span", { class: "cell__mark" }, icon(mark)));
}
export const emptyCell = (s, on) => h("button", { class: "cell is-empty", type: "button", aria: { label: `${s.name}: пусто` }, on: { click: on } }, icon(s.slot));
