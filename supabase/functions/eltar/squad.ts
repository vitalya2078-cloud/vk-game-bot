// Отряд наёмников: кого можно нанять, как спутники помогают в ручном бою и какие пары сильнее вместе. Чистые функции.

import type { TalentMod } from "./meta.ts";

export type MercId = "tank" | "heal" | "bow" | "mage" | "thief" | "bard";
export interface Merc { e: string; n: string; t: string; does: string; hi: string }
export const MERCS: Record<MercId, Merc> = {
  tank: { e: "🛡", n: "Гордей", t: "щитоносец", does: "враг бьёт слабее на 10%", hi: "«Стой за мной. И не толкайся.»" },
  heal: { e: "🌿", n: "Веда", t: "травница", does: "лечит 3% здоровья каждый ход", hi: "«Пей. Не спрашивай, из чего.»" },
  bow: { e: "🏹", n: "Рысь", t: "лучница", does: "стреляет каждый ход", hi: "«Я уже попала. Ты просто ещё не видел.»" },
  mage: { e: "🔥", n: "Искра", t: "огневица", does: "каждый третий ход бьёт пламенем", hi: "«Отойди на шаг. Нет, на три.»" },
  thief: { e: "🗝", n: "Щегол", t: "взломщик", does: "золота больше на 8%", hi: "«Карманы у них глубокие. Были.»" },
  bard: { e: "🎻", n: "Тихон", t: "сказитель", does: "опыта больше на 8%", hi: "«Я запишу, что ты был храбрее.»" },
};
export const MERC_IDS = Object.keys(MERCS) as MercId[];
export const SQ = { level: 8, hours: 24, max: 2, more: [20, 3], price: 0.8, tank: 0.1, heal: 0.03, bow: 0.16, mage: 0.55, fire: 3, gold: 0.08, xp: 0.08 };
export interface Squad { l: MercId[]; u: number }

/** Пары, которые вместе сильнее. */
export const PAIRS: { a: MercId; b: MercId; n: string; does: string }[] = [
  { a: "tank", b: "heal", n: "Живая стена", does: "враг бьёт слабее ещё на 5%" },
  { a: "bow", b: "mage", n: "Огненные стрелы", does: "лучница и огневица бьют сильнее на 30%" },
  { a: "thief", b: "bard", n: "Байки у костра", does: "ещё +4% золота и опыта" },
  { a: "tank", b: "bow", n: "Из-за щита", does: "лучница бьёт сильнее на 25%" },
  { a: "heal", b: "mage", n: "Тёплый пепел", does: "травница лечит в полтора раза больше" },
];
export const pairsOf = (l: MercId[]) => PAIRS.filter((x) => l.includes(x.a) && l.includes(x.b));
export const squadSize = (level: number) => (level >= SQ.more[0] ? SQ.more[1] : SQ.max);
const pair = (l: MercId[], a: MercId, b: MercId) => l.includes(a) && l.includes(b);

/** Бонусы к награде: работают, пока отряд нанят. */
export function squadMod(q?: Squad): TalentMod {
  if (!q) return {};
  const k = pair(q.l, "thief", "bard") ? 0.04 : 0;
  return { gold: (q.l.includes("thief") ? SQ.gold : 0) + k, xp: (q.l.includes("bard") ? SQ.xp : 0) + k };
}
/** Во сколько раз слабее удар врага. */
export const squadShield = (q?: Squad): number => (q?.l.includes("tank") ? 1 - SQ.tank - (pair(q.l, "tank", "heal") ? 0.05 : 0) : 1);

/** Ход отряда после хода героя: урон (в долях силы героя) и лечение (в долях здоровья). */
export function squadAct(q: Squad | undefined, turn: number): { hit: number; heal: number; who: string[] } {
  const l = q?.l ?? [], out = { hit: 0, heal: 0, who: [] as string[] };
  const fire = pair(l, "bow", "mage") ? 1.3 : 1;
  if (l.includes("bow")) {
    out.hit += SQ.bow * fire * (pair(l, "tank", "bow") ? 1.25 : 1);
    out.who.push(MERCS.bow.n);
  }
  if (l.includes("mage") && turn % SQ.fire === 0) {
    out.hit += SQ.mage * fire;
    out.who.push(MERCS.mage.n);
  }
  if (l.includes("heal")) out.heal = SQ.heal * (pair(l, "heal", "mage") ? 1.5 : 1);
  return out;
}
