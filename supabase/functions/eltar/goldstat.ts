// Золото в утренней сводке: сколько появилось, сколько потрачено, есть ли перекос.

import { fmt } from "./vk.ts";

export interface GoldReport {
  made: number; spent: number; total: number;
  /** последние 7 суток и сколько часов учёта за них есть */
  week_made: number; week_spent: number; hours: number;
  /** на сколько дней дохода хватит запаса обычного героя (медиана, 10 уровень и выше) */
  stock: number | null;
  top: { name: string; num: number; level: number; made: number; spent: number; nl: boolean }[];
}
/** Сигналы: доля неистраченного за неделю, доход героя за сутки в заданиях дня, запас в днях. */
export const GOLD_ALARM = { net: 0.6, hero: 300, stock: 20 };

export function goldLines(g: GoldReport): string[] {
  const net = g.made - g.spent, warn: string[] = [];
  if (g.hours >= 24 * 6 && g.week_made > 0 && (g.week_made - g.week_spent) / g.week_made > GOLD_ALARM.net) {
    warn.push("золото копится: за неделю потрачено меньше 40% заработанного");
  }
  for (const x of g.top) if (x.made > GOLD_ALARM.hero * (60 + 20 * x.level)) warn.push(`${x.name} (ID ${x.num}) получил очень много: проверьте, откуда`);
  if (g.stock !== null && g.stock > GOLD_ALARM.stock) warn.push(`у героев запас на ${Math.round(g.stock)} дней: нужны новые траты`);
  return [
    "",
    "🪙 Золото игры",
    `• появилось: ${fmt(g.made)}`,
    `• потрачено: ${fmt(g.spent)}`,
    `• разница: ${net < 0 ? "−" : "+"}${fmt(Math.abs(net))}`,
    `• всего у героев: ${fmt(g.total)}`,
    ...(g.top.length ? ["• больше всех получили:", ...g.top.map((x) => `   ▫ ${x.name} (ID ${x.num}${x.nl ? ", без лимитов" : ""}): ${fmt(x.made)}`)] : []),
    ...warn.map((x) => `⚠ ${x}`),
  ];
}
