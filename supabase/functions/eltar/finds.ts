// Находки: рыбы, цветы, открытки и концовки историй. За половину и за всю страницу - награда.

import { GameError, Player, Rng } from "./engine.ts";
import { FLOWERS, kin } from "./garden.ts";
import { FISH } from "./meta3.ts";
import { questReward } from "./progress.ts";
import { TALES } from "./tales.ts";

export const FINDS = { half: 1, full: 3, gems: 10 };
export const POSTCARDS: [string, string, string][] = [
  ["pc1", "Тихая заводь", "Здесь даже лягушки говорят шёпотом."], ["pc2", "Маяк на Соляном мысе", "Виден за три дня пути. За четыре уже кажется."],
  ["pc3", "Рынок в ярмарочный день", "Купил гуся. Гусь против."], ["pc4", "Старый мост", "Скрипит только под честными людьми."],
  ["pc5", "Чайная на перевале", "Дует так, что чай остывает раньше, чем нальют."], ["pc6", "Библиотека столицы", "Половина книг спит. Не будите."],
  ["pc7", "Поле подсолнухов", "Они повернулись посмотреть на меня. Все."], ["pc8", "Крыши заставы зимой", "Кот оставил здесь следы. И больше никто."],
  ["pc9", "Горячие источники", "Вылезать не хочу. Пишу прямо отсюда, простите за капли."], ["pc10", "Белая степь ночью", "Непонятно, где земля. И не надо."],
  ["pc11", "Дом на дереве", "Лестницу убрали. Спускаюсь третий день."], ["pc12", "Последняя пристань", "Дальше только море. Проверял."],
];
export type FindPage = "fish" | "fl" | "pc" | "end";
export const FIND_PAGES: { k: FindPage; e: string; n: string }[] = [
  { k: "fish", e: "🐟", n: "Рыбы" }, { k: "fl", e: "🌸", n: "Цветы" }, { k: "pc", e: "🖼", n: "Открытки" }, { k: "end", e: "🏁", n: "Концовки" },
];
const ENDS = TALES.flatMap((t) => Object.entries(t.at).filter(([, x]) => x.end).map(([k, x]) => ({ t, k, n: x.end! })));
/** Страница: строки и сколько найдено. */
export function findPage(p: Player, k: FindPage): { got: number; all: number; lines: string[] } {
  const d = p.data, row = (l: { ok: boolean; a: string; b?: string; no?: string }[]) => ({
    got: l.filter((x) => x.ok).length, all: l.length,
    lines: l.flatMap((x) => x.ok ? [x.a, ...(x.b ? [`      ${x.b}`] : [])] : x.no ? [`❔ ${x.no}`] : []),
  });
  if (k === "fish") return row(FISH.map((f) => ({ ok: !!d.fish?.rec[f.id], a: `${f.e} ${f.name}`, no: "ещё не поймана" })));
  if (k === "fl") return row(FLOWERS.map((f) => ({ ok: !!d.grd?.s[f.id], a: `${f.e} ${f.n}`, no: kin(p, f) || undefined })));
  if (k === "pc") return row(POSTCARDS.map(([id, n, t]) => ({ ok: !!d.fnd?.c[id], a: `🖼 ${n}`, b: `«${t}»` })));
  return row(ENDS.map((x) => ({ ok: !!d.tls?.e[x.t.id]?.includes(x.k), a: `${x.t.e} ${x.n}` })));
}
/** Какую награду страницы можно забрать: 1 - за половину, 2 - за всю, 0 - нечего. */
export function findReady(p: Player, k: FindPage): 0 | 1 | 2 {
  const s = findPage(p, k), r = p.data.fnd?.r[k] ?? 0;
  return r < 1 && s.got * 2 >= s.all ? 1 : r < 2 && s.got >= s.all ? 2 : 0;
}
export function findTake(p: Player, k: FindPage): { gold: number; gems: number } {
  if (!FIND_PAGES.some((x) => x.k === k)) throw new GameError("Такой страницы нет.");
  const w = findReady(p, k);
  if (!w) throw new GameError("Награда за эту страницу ещё впереди.");
  const gold = Math.round(questReward(p.level).gold * (w === 1 ? FINDS.half : FINDS.full)), gems = w === 2 ? FINDS.gems : 0;
  (p.data.fnd ??= { c: {}, r: {} }).r[k] = w;
  p.gold += gold;
  p.gems += gems;
  return { gold, gems };
}
/** Иногда вместе с наградой попадается открытка, которой ещё нет. */
export function postcard(p: Player, chance: number, rng: Rng): string | null {
  const c = p.data.fnd?.c ?? {}, left = POSTCARDS.filter(([id]) => !c[id]);
  if (!left.length || rng() >= chance) return null;
  const [id, n] = left[Math.floor(rng() * left.length)];
  (p.data.fnd ??= { c: {}, r: {} }).c[id] = 1;
  return n;
}
