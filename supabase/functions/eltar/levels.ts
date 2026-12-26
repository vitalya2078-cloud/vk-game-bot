// На каком уровне что открывается: одна таблица на всю игру. По ней живут меню, замки, вести, уроки, задания дня и советы.
// Правила самих разделов (SQ.level, CV.level и другие) могут пускать раньше: там записано, с какого уровня дело вообще по силам.

import { CALM_OPEN, isCalm } from "./calm.ts";
import type { Player } from "./engine.ts";

/** Что нужно знать о герое, чтобы решить, что ему открыто. */
export type Look = { level: number; data: { rb?: number; clm?: { on?: 1 }; ot?: 1; mb?: string } };
/** Знамя группы ВК, взятое по ссылке, ведёт в бой с этого уровня: ждать остального «Мира» не нужно. */
export const CLUB_FROM = 5;
type Table = Record<string, number>;

/**
 * Новая таблица. На уровень не больше трёх новинок: сперва то, без чего не растут, потом люди, хозяйство и большой мир.
 * На 5, 10, 12, 15, 16, 20, 24, 25 и 30 уровнях приходят ещё земля, талант или умение: туда кладём поменьше.
 */
export const LEVELS: Table = {
  shop: 2, life: 2, fsh: 2,
  forge: 3, more: 3, find: 3,
  sk: 4, ab: 4,
  hn: 5, story: 5,
  uy: 6, rdl: 6,
  arena: 7, pets: 7,
  soc: 8, tri: 8, wbL: 8,
  gm: 9, ex: 9, mn: 9,
  guild: 10,
  hs: 11, bst: 11,
  ct: 12, tl: 12,
  duo: 13, dlF: 13,
  mkt: 14, card: 14,
  mir: 15, ml: 15,
  mz: 16, mo: 16,
  hr: 17, hrR: 17,
  inn: 18, ttl: 18,
  sq: 19, set: 19,
  aw: 20, fam: 20,
  wv: 21,
  rk: 22, nbr: 22, wr: 22, fc: 22, rl: 22, ep: 22,
  fw: 23, way: 23, wk: 23,
  auc: 24,
  trk: 25, cv: 25,
  ra: 26, fd: 26,
  rm: 27, rmS: 27, lg: 27,
  hd: 28, col: 28,
  bd: 29,
  lw: 30,
  sg: 31,
  bt: 32,
  cu: 34,
  rb: 80,
};

/**
 * Прежняя таблица. Герои, созданные до новой, живут по ней: открытое у них не закрывается, обещанное не отодвигается.
 * Не менять: это запись о прошлом.
 */
export const OLD_LEVELS: Table = {
  shop: 2, life: 2, forge: 2, fsh: 2,
  find: 3, more: 3, soc: 3, uy: 3, rdl: 3, tl: 3, story: 3, pets: 3, wbL: 3,
  sk: 4, fw: 4, fd: 4, gm: 4, ab: 4,
  mir: 5, inn: 5, hs: 5, tri: 5, arena: 5, wv: 5, mz: 5, hn: 5,
  bt: 6, ct: 6, ex: 6, mkt: 6, guild: 6, bst: 6, ml: 6, mo: 6,
  bd: 7, card: 7, ttl: 7, hr: 7, hrR: 7, duo: 7, dlF: 7, cu: 7,
  wk: 8, trk: 8, mn: 8, sq: 8, way: 8, lg: 8, cv: 8, set: 8,
  col: 9, auc: 9, fam: 9,
  sg: 10, rm: 10, rmS: 10, rk: 10, nbr: 10, wr: 10, fc: 10, rl: 10, ep: 10,
  hd: 12, ra: 15, aw: 20, lw: 30, rb: 80,
};

/** С какого уровня место открыто этому герою. Отметка ot стоит у всех, кто создан при новой таблице. */
export const needAt = (p: Look | undefined, k: string): number => (p && !p.data.ot ? OLD_LEVELS : LEVELS)[k] ?? 0;
/** Открыто ли место. Без героя открыто всё. Мирному герою спокойные дела доступны сразу, после перерождения открыто всё. */
export const isOpen = (p: Look | Player | undefined, k: string): boolean =>
  !p || !!p.data.rb || (isCalm(p) && CALM_OPEN.has(k)) || p.level >= needAt(p, k);
