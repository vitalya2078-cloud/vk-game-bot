// Удержание в утренней сводке: сколько новичков вернулось и на каком шаге бросают.

import { STEPS } from "./nav.ts";
import { fmt } from "./vk.ts";

export interface Lost { level: number; wins: number; tut: number | null; name: boolean }
export interface Retention {
  d1: { n: number; back: number }; d7: { n: number; back: number };
  new: number; won: number; lvl2: number; lvl3: number; lvl5: number; lvl10: number; nohero: number;
  /** открывали хоть один урок и сколько из них дошло до 5 уровня */
  read: number; read5: number;
  /** новички, которых нет три полных дня и дольше */
  lost: Lost[];
}
/** Меньше стольких новичков - проценты ещё ничего не говорят. */
export const RET_MIN = 20;

/** Где остановился ушедший. */
export function lostAt(x: Lost): string {
  if (x.name) return "не выбрали имя";
  if (x.wins === 0) return "не провели ни одного боя";
  if (x.tut !== null && x.tut < STEPS.length) return `шаг «${STEPS[x.tut].t}»`;
  if (x.level < 5) return "до 5 уровня";
  if (x.level < 15) return "на 5-14 уровне";
  return x.level < 30 ? "на 15-29 уровне" : "с 30 уровня";
}

/** Путь новичка: каждая ступень - доля от прошлой; самый большой провал отмечен. */
export function pathLines(r: Retention): string[] {
  const steps: [string, number][] = [["создали героя", r.new], ["победили в бою", r.won], ["2 уровень", r.lvl2], ["3 уровень", r.lvl3], ["5 уровень", r.lvl5], ["10 уровень", r.lvl10]];
  if (!r.new) return [`• ${steps[0][0]}: 0`];
  const lost = steps.map(([, n], i) => (i ? steps[i - 1][1] - n : 0)), worst = Math.max(...lost);
  const others = r.new - r.read, pct = (a: number, b: number) => `${a} из ${b} (${Math.round((a / b) * 100)}%)`;
  return [
    ...steps.map(([k, n], i) => `• ${k}: ${fmt(n)}${i ? ` (${Math.round((n / r.new) * 100)}%)` : ""}${worst > 0 && lost[i] === worst && lost.indexOf(worst) === i ? ` 🔻 потеряли ${fmt(worst)}` : ""}`),
    ...(r.read ? [`• читали уроки: ${fmt(r.read)}`, `   ▫ дошли до 5 уровня: ${pct(r.read5, r.read)}`, ...(others > 0 ? [`   ▫ без уроков: ${pct(r.lvl5 - r.read5, others)}`] : [])] : []),
  ];
}

export function retentionLines(r: Retention): string[] {
  const part = (x: { n: number; back: number }) => (x.n ? `${x.back} из ${x.n} (${Math.round((x.back / x.n) * 100)}%)` : "пока не о ком судить");
  const by = new Map<string, number>();
  for (const x of r.lost) by.set(lostAt(x), (by.get(lostAt(x)) ?? 0) + 1);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4);
  return [
    "",
    "🔁 Новички за 4 недели",
    `• вернулись на следующий день: ${part(r.d1)}`,
    `• вернулись через неделю и позже: ${part(r.d7)}`,
    ...(r.nohero ? [`• написали боту, но героя не создали: ${fmt(r.nohero)}`] : []),
    ...pathLines(r),
    `• не заходят больше 3 дней: ${fmt(r.lost.length)}`,
    ...(top.length ? ["• где бросают:", ...top.map(([k, n]) => `   ▫ ${k}: ${n}`)] : []),
    ...(r.d1.n > 0 && r.d1.n < RET_MIN ? [`ℹ Новичков пока меньше ${RET_MIN}, проценты случайны`] : []),
  ];
}
