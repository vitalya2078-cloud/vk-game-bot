// Рывок до 5 уровня: трое из четырёх новичков бросали игру на 4 уровне, на последнем шаге обучения «Дорастите до 5 уровня».
// На этом шаге новичку-бойцу предлагается простое задание: три победы в бою. Нажал «Рывок» - сразу эликсир опыта на час,
// а за три победы - награда: опыт, которого почти хватает на следующий уровень, и золото. Один раз на героя.

import { BALANCE } from "./content.ts";
import { addXp, type Player, xpToNext } from "./engine.ts";
import { isCalm } from "./calm.ts";

export const RUSH = { wins: 3, share: 0.6, gold: 100, hours: 1, until: 5 };

/** Где герой в рывке. null - рывок ему не положен или уже забран. */
export function rushOf(p: Player): { on: boolean; k: number; ready: boolean } | null {
  const r = p.data.rsh;
  if (r?.c || isCalm(p)) return null;
  if (!r) return p.level < RUSH.until && (p.data.tut?.n ?? 0) >= 5 ? { on: false, k: 0, ready: false } : null;
  const k = Math.min(RUSH.wins, Math.max(0, p.data.wins - r.w));
  return { on: true, k, ready: k >= RUSH.wins };
}

/** Начать: запомнить победы и дать эликсир опыта на час (если уже пьёт - продлить до часа). */
export function rushStart(p: Player, now: number): boolean {
  const x = rushOf(p);
  if (!x || x.on) return false;
  p.data.rsh = { w: p.data.wins };
  p.data.bf = { ...(p.data.bf ?? {}), xp: Math.max(p.data.bf?.xp ?? 0, now + RUSH.hours * 3_600_000) };
  return true;
}

/** Забрать награду за три победы. null - ещё рано или уже забрано. */
export function rushClaim(p: Player): { xp: number; gold: number; ups: number } | null {
  const x = rushOf(p);
  if (!x?.ready) return null;
  const xp = Math.max(1, Math.round(xpToNext(p.level) * RUSH.share)), ups = p.level < BALANCE.maxLevel ? addXp(p, xp) : 0;
  p.gold += RUSH.gold;
  p.data.rsh!.c = 1;
  return { xp, gold: RUSH.gold, ups };
}

/** Строки и кнопка рывка для экрана «Что дальше». */
export function rushLines(p: Player): { lines: string[]; b?: { label: string; k: string } } {
  const x = rushOf(p);
  if (!x) return { lines: [] };
  if (!x.on) return { lines: ["🚀 Рывок до 5 уровня: одержите 3 победы в бою, и Летописец добавит опыта почти на целый уровень.", `      Начнёте - сразу +20% опыта на ${RUSH.hours} ч.`], b: { label: "🚀 Рывок", k: "s" } };
  if (x.ready) return { lines: ["🚀 Рывок выполнен: 3 победы из 3!"], b: { label: "🎁 Награда за рывок", k: "c" } };
  return { lines: [`🚀 Рывок: ${x.k} из ${RUSH.wins} побед. За последнюю - опыт почти на уровень и ${RUSH.gold} 🪙.`] };
}
