// Мирная жизнь: опыт за спокойные дела и всё, что в этом режиме открыто сразу или убрано с глаз.

import { addXp, Player } from "./engine.ts";
import { mskDay, questReward } from "./progress.ts";

/** За день мирные дела дают опыта не больше, чем столько заданий дня. Бои растят героя быстрее. */
export const CALM = { cap: 4, fish: 0.06, crop: 0.04, cropMax: 0.4, guest: 0.15, miss: 0.07, star: 0.2, tale: 0.6 };
/** Кем становится мирный герой: класс можно не выбирать. */
export const CALM_CLASS = "druid";
export const isCalm = (p: { data: { clm?: { on?: 1 } } }): boolean => !!p.data.clm?.on;

/** Опыт за мирное дело, k - доля задания дня. Возвращает, сколько дали: дневная норма общая. */
export function calmXp(p: Player, k: number, now: number): number {
  const day = mskDay(now), c = p.data.clm ??= {};
  if (c.d !== day) Object.assign(c, { d: day, x: 0 });
  const u = Math.max(0, Math.min(k, CALM.cap - (c.x ?? 0)));
  c.x = (c.x ?? 0) + u;
  const xp = Math.round(questReward(p.level).xp * u);
  if (xp > 0) addXp(p, xp);
  return xp;
}

/** Мирному герою открыто с первого дня. */
export const CALM_OPEN = new Set(["shop", "life", "find", "more", "soc", "gm", "uy", "fsh", "hs", "pets", "ex", "rdl", "tl", "inn", "fw", "fd"]);
/** Про это мирному герою не напоминаем: ни советов, ни вестей. Найти можно на карте. */
export const WARLIKE = new Set("map go act sk tri trS arena dlF duo ab hn wb wbL sq hd cu sg lw ct aw nbr wr fc ra rl ep rk drink shP forge eqB".split(" "));
/** Дела дня для мирного героя. */
export const CALM_DEALS = new Set(["gather", "craft", "dice", "fish", "riddle", "guest", "flower"]);
