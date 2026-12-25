// «Забрать всё»: готовые награды одним нажатием. Выбор (талант, сюжет, сторона) остаётся за человеком.

import type { Player } from "./engine.ts";
import type { Tip } from "./nav.ts";
import { fmt } from "./vk.ts";

/** Действия-награды: забрать можно без единого вопроса. Ключ - действие подсказки, значение - чем забрать и как назвать. */
export const COLLECT: Record<string, [string, string]> = {
  gc: ["gc", "⛏ Добыча с промысла"], rtG: ["rtG", "🎁 Гостинец"], daily: ["daily", "🎁 Дар дня"], wbC: ["wbC", "👑 Награда за босса"], bdC: ["bdC", "🔨 Награда строителю"],
  q: ["rw", "🧭 Награды за дела"], ct: ["rw", "🧭 Награды за дела"], exC: ["exC", "🐾 Добыча питомца"], hsG: ["hsG", "🧺 Урожай дома"], pgf: ["pgf", "🎀 Подарок покровителя"],
  faC: ["faC", "💞 Забота о семье"], mnG: ["mnG", "🎓 Награда ученика"], epG: ["epG", "🏆 Награда эпохи"], fcT: ["fcT", "⚑ Поручение стороны"],
};

export const isPrize = (t: Tip) => t.c === "positive" && Object.hasOwn(COLLECT, String(t.a.a));
/** Что ждёт героя: без повторов, дела и контракты забираются вместе. */
export const prizes = (all: Tip[]): [string, string][] => [...new Map(all.filter(isPrize).map((t) => COLLECT[String(t.a.a)])).entries()];

const COUNT: [string, (p: Player) => number][] = [
  ["🪙", (p) => p.gold], ["💎", (p) => p.gems], ["🧪", (p) => p.data.potions.small], ["⚗", (p) => p.data.potions.big], ["⛏", (p) => p.data.mats.ore], ["🌿", (p) => p.data.mats.herb],
  ["🔮", (p) => p.data.mats.stone ?? 0], ["⚡", (p) => p.data.energy], ["🎒", (p) => p.data.inv.length],
];
/** Сколько всего прибавилось: считаем по герою, а не по словам каждой награды. */
export function gained(was: Player, now: Player): string[] {
  const l = COUNT.map(([e, f]) => [e, f(now) - f(was)] as const).filter(([, n]) => n > 0).map(([e, n]) => `+${fmt(n)} ${e}`);
  return [...l, ...(now.level > was.level ? ["", `🎉 Новый уровень: ${now.level}!`] : [])];
}
