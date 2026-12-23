// Летопись беседы: шуточная хроника недели по настоящим событиям. Тексты без имён из базы, имена подставляет вызвавший.

import type { WeekReport } from "./chatlife.ts";
import type { RaceState } from "./chatrace.ts";
import { fmt } from "./vk.ts";

export interface SagaData { quiet: number[]; loud: { day: string; n: number } | null; races: RaceState[]; pet?: { n: string; w: number; l: number; lvl: number } | null }
const WD = ["в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу", "в воскресенье"];

/** Кто больше всех проиграл на ставках и кто чаще побеждал в забегах. */
export function raceFacts(races: RaceState[]): { loser?: { u: number; n: number }; champ?: { u: number; name: string; n: number } } {
  const lost = new Map<number, number>(), won = new Map<number, { name: string; n: number }>();
  for (const r of races) {
    if (r.w === undefined || !r.r[r.w]) continue;
    const x = r.r[r.w], was = won.get(x.u);
    won.set(x.u, { name: x.n, n: (was?.n ?? 0) + 1 });
    // никто не угадал - ставки вернулись, проигравших нет
    if (r.bets.some((b) => b.i === r.w)) for (const b of r.bets) if (b.i !== r.w) lost.set(b.u, (lost.get(b.u) ?? 0) + b.n);
  }
  const l = [...lost].sort((a, b) => b[1] - a[1])[0], c = [...won].sort((a, b) => b[1].n - a[1].n)[0];
  return { ...(l ? { loser: { u: l[0], n: l[1] } } : {}), ...(c ? { champ: { u: c[0], ...c[1] } } : {}) };
}
export const sagaIds = (r: WeekReport, s: SagaData): number[] => {
  const f = raceFacts(s.races);
  return [...new Set([...r.top.map((t) => t.u), ...(r.def ? [r.def.u] : []), ...(r.hunt ? [r.hunt.u] : []), ...s.quiet, ...(f.loser ? [f.loser.u] : [])])];
};

/** seed - номер недели и беседы: у соседей и через неделю слова другие. */
export function chronicle(title: string, r: WeekReport, s: SagaData, name: (u: number) => string, seed: number): string {
  let k = seed;
  const pick = (l: string[]) => l[(k++ % l.length + l.length) % l.length];
  const out: string[] = [], [a, b] = r.top, f = raceFacts(s.races);
  if (a) {
    out.push(`🗣 ${pick([
      `${name(a.u)} говорил за всех и для всех: ${fmt(a.n)} сообщений. Чернила кончились дважды.`,
      `Громче всех звучал голос по имени ${name(a.u)}: ${fmt(a.n)} сообщений. Птицы улетели на юг раньше срока.`,
      `Слово держит ${name(a.u)}. Держит давно, уже ${fmt(a.n)} сообщений, и отдавать не собирается.`,
    ])}`);
  }
  if (b) out.push(`🥈 ${pick([`Следом шёл голос ${name(b.u)}: ${fmt(b.n)}. Почти догнал, но отвлёкся на еду.`, `${name(b.u)} не отстаёт: ${fmt(b.n)}. Летописец подозревает сговор.`])}`);
  if (s.loud && s.loud.n >= 20) out.push(`🔥 Жарче всего было ${WD[(new Date(`${s.loud.day}T12:00:00Z`).getUTCDay() + 6) % 7]}: ${fmt(s.loud.n)} сообщений за день. О чём спорили, уже никто не помнит.`);
  if (s.quiet.length) {
    const q = s.quiet.map(name).join(" и ");
    out.push(`🤫 ${pick([`${q}: ни слова за неделю. Летописец поставил свечку у окна.`, `Пропажа: ${q}. Нашедшему просьба вернуть в беседу.`, `Обет молчания: ${q}. Монахи завидуют.`])}`);
  }
  if (r.raids) out.push(`👹 ${pick([`Набегов отбито: ${r.raids}. Чудища жалуются на грубый приём.`, `На заставу шли ${r.raids} раз. Столько же раз уходили, но быстрее.`])}`);
  if (r.def) out.push(`🛡 ${pick([`Больше всех врагам досталось от героя по имени ${name(r.def.u)}. Враги просили передать, что всё поняли.`, `Щит недели: ${name(r.def.u)}. Щит, правда, теперь похож на миску.`])}`);
  if (r.hunt) out.push(`🏹 ${name(r.hunt.u)} приносит добычу: ${r.hunt.prey.toLowerCase()}, ${fmt(r.hunt.kg)} кг. ${pick(["Каждый вечер рассказ прибавляет ещё десять.", "Свидетелей нет, но верим."])}`);
  if (f.champ) out.push(`🏇 В забегах первым был ${f.champ.name}${f.champ.n > 1 ? `, и так ${f.champ.n} раза подряд или вразнобой` : ""}. Лошадь просит не называть её имя.`);
  if (f.loser) out.push(`💸 ${pick([`${name(f.loser.u)}: проиграно на ставках ${fmt(f.loser.n)} 🪙. Зато какие были эмоции.`, `На бегах похудел один кошелёк: ${name(f.loser.u)}, минус ${fmt(f.loser.n)} 🪙. Букмекер шлёт открытку.`])}`);
  if (r.digs) out.push(`🗺 Кладов выкопано: ${r.digs}. Ям осталось больше, смотрите под ноги.`);
  if (s.pet && s.pet.w + s.pet.l) out.push(`🐾 Питомец ${s.pet.n} дорос до ${s.pet.lvl} уровня. Побед ${s.pet.w}, поражений ${s.pet.l}, погрызенных сапог не считали.`);
  return [`📜 Летопись беседы «${title}»`, "", ...out.flatMap((l) => [l, ""]), pick(["Записано при свече. Свеча тоже смеялась.", "Всё правда, кроме того, что вы отрицаете.", "Продолжение следует, если не помешает драка."])].join("\n");
}
