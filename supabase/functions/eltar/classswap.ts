// Смена класса игроком за кристаллы (раньше только командой хозяина). Уровень, вещи, золото и всё нажитое остаются,
// заново начинаются только умения класса, путь пробуждения (первый путь нового класса) и легенда класса.
// Кристаллы и класс меняет одна функция базы g_class_buy: оплата и смена не разойдутся.

import { CLASSES, type ClassId } from "./content.ts";
import type { Player } from "./engine.ts";
import { btn, fmt, inline, type Button } from "./vk.ts";
import type { View } from "./bot.ts";

export const SWAP = { price: 100 };
const ALL = Object.keys(CLASSES) as ClassId[];

/** Класс по слову: «маг», «воином», «в друиды». */
export function swapWord(w: string): ClassId | null {
  const t = w.toLowerCase().replace(/ё/g, "е").replace(/^(?:на|в|во)\s+/, "").trim();
  if (!t) return null;
  return ALL.find((k) => { const n = CLASSES[k].name.toLowerCase().replace(/ё/g, "е"); return t === n || t.startsWith(n.slice(0, Math.max(3, n.length - 2))); }) ?? null;
}

const LOSE = ["🔁 Заново начнутся: умения класса, путь пробуждения и легенда класса.", "✅ Останутся: уровень, вещи, золото, питомцы, дом и всё остальное."];

/** Список классов: текущий отмечен, остальные - кнопками. */
export function swapList(p: Player, pre: string[] = []): View {
  const rows: Button[][] = [];
  const other = ALL.filter((k) => k !== p.cls);
  for (let i = 0; i < other.length; i += 2) rows.push(other.slice(i, i + 2).map((k) => btn.cb(`${CLASSES[k].emoji} ${CLASSES[k].name}`, { a: "ccl", k })));
  rows.push([btn.cb("🏠 Главная", { a: "home" })]);
  return {
    text: [
      ...pre, ...(pre.length ? [""] : []),
      "🔄 Смена класса", "", `Сейчас: ${CLASSES[p.cls].emoji} ${CLASSES[p.cls].name}`, `Цена: ${fmt(SWAP.price)} 💎 (у вас ${fmt(p.gems)})`, "", ...LOSE, "",
      "Выберите новый класс, перед оплатой я переспрошу.",
    ].join("\n"),
    kb: inline(rows),
  };
}

/** Подтверждение с описанием класса. */
export function swapAsk(p: Player, c: ClassId): View {
  const d = CLASSES[c], can = p.gems >= SWAP.price;
  return {
    text: [
      `${d.emoji} ${d.name}`, d.about, "", `Стать ${d.name.toLowerCase()}ом за ${fmt(SWAP.price)} 💎?`, "", ...LOSE,
      ...(can ? [] : ["", `💎 Не хватает ${fmt(SWAP.price - p.gems)} кристаллов. Их дают достижения, дар седьмого дня и пропуск.`]),
    ].join("\n"),
    kb: inline([...(can ? [[btn.cb(`✅ Сменить за ${fmt(SWAP.price)} 💎`, { a: "ccl", k: c, ok: 1 }, "positive")]] : []), [btn.cb("↩ Другие классы", { a: "ccl" })]]),
  };
}
