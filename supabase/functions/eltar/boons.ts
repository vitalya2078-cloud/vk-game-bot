// Дары башни: после каждой пятой волны герой выбирает один из трёх. Действуют до конца восхождения.

import type { Battle, Rng, Stats } from "./engine.ts";

export interface Boon { id: string; e: string; n: string; about: string }
export const BOON = { every: 5, offer: 3, stack: 2, edge: 0.15, shell: 0.12, leech: 0.04, rush: 10, eagle: 10, breath: 0.15, purse: 0.1 };
export const BOONS: Boon[] = [
  { id: "edge", e: "🗡", n: "Жало", about: "ваш урон +15%" },
  { id: "shell", e: "🛡", n: "Панцирь", about: "враги бьют слабее на 12%" },
  { id: "leech", e: "🩸", n: "Жажда", about: "каждый ваш удар возвращает 4% здоровья" },
  { id: "rush", e: "⏩", n: "Вихрь", about: "второй ход +10%" },
  { id: "eagle", e: "🎯", n: "Зоркость", about: "крит +10%" },
  { id: "breath", e: "💚", n: "Дыхание", about: "передышка между волнами лечит сильнее" },
  { id: "flask", e: "🧪", n: "Фляга", about: "на одно зелье больше за волну" },
  { id: "purse", e: "💰", n: "Кошель", about: "в копилку падает на 10% больше" },
];
export const boonOf = (id: string) => BOONS.find((x) => x.id === id);
/** Сколько таких даров у героя в этом восхождении. */
export const has = (b: Battle, id: string): number => b.bn?.filter((x) => x === id).length ?? 0;

export function offerBoons(b: Battle, rng: Rng): string[] {
  const pool = BOONS.map((x) => x.id).filter((id) => has(b, id) < BOON.stack), out: string[] = [];
  while (out.length < BOON.offer && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

/** Характеристики героя с дарами. Максимум здоровья дары не меняют. */
export function boonStats(b: Battle, s: Stats): Stats {
  if (!b.bn?.length) return s;
  const k = 1 + BOON.edge * has(b, "edge");
  return { ...s, atk: s.atk * k, matk: s.matk * k, haste: s.haste + BOON.rush * has(b, "rush"), crit: s.crit + BOON.eagle * has(b, "eagle") };
}
