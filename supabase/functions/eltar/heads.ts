// Награды за головы: дневной счёт героя и числа. Общее золото - в SQL (g_bn_*).

import type { Player } from "./engine.ts";
import { mskDay } from "./progress.ts";

export const HD = { level: 12, perDay: 3, fee: 0.1, calm: 24, min: 500, robs: 3, purse: 3, repel: 0.3, repels: 3, stars: 3 };
/** Сегодняшний счёт: n - охоты, w - отбитые охотники, s - обещано золота. Грабежи (r) копятся между днями. */
export function headDay(p: Player, now: number): NonNullable<Player["data"]["hd"]> {
  const d = mskDay(now), h = p.data.hd;
  return h?.d === d ? h : (p.data.hd = { d, n: 0, w: 0, s: 0, ...(h?.r ? { r: h.r } : {}) });
}
/** Ещё один удачный налёт. true - терпение купцов кончилось. */
export function robHeat(p: Player, now: number): boolean {
  const h = headDay(p, now);
  h.r = (h.r ?? 0) + 1;
  if (h.r < HD.robs) return false;
  h.r = 0;
  return true;
}
