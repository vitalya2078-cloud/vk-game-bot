// Сад: сажаем цветы, скрещиваем и выводим редкие. Обмен с другими садовниками - в базе (g_sw_*).

import { bump, GameError, Player } from "./engine.ts";
import { calmXp } from "./calm.ts";
import { questReward } from "./progress.ts";

const H = 3_600_000;
export const GARDEN = { level: 4, beds: 4, seed: 0.02, sell: 0.04, keep: 2, xp: 0.05, swapDays: 7 };
/** t - ступень редкости, from - родители. */
export interface Flower { id: string; e: string; n: string; s: string; t: 1 | 2 | 3 | 4; from?: [string, string] }
export const FLOWERS: Flower[] = [
  { id: "rom", e: "🌼", n: "Луговая ромашка", s: "Ромашка", t: 1 },
  { id: "tul", e: "🌷", n: "Тюльпан заставы", s: "Тюльпан", t: 1 },
  { id: "sun", e: "🌻", n: "Рыжий подсолнух", s: "Подсолнух", t: 1 },
  { id: "ros", e: "🌹", n: "Дикий шиповник", s: "Шиповник", t: 1 },
  { id: "bel", e: "🌸", n: "Утренний звонец", s: "Звонец", t: 2, from: ["rom", "tul"] },
  { id: "hon", e: "🌼", n: "Медовик", s: "Медовик", t: 2, from: ["rom", "sun"] },
  { id: "sno", e: "💮", n: "Снежница", s: "Снежница", t: 2, from: ["rom", "ros"] },
  { id: "amb", e: "🌷", n: "Янтарный кубок", s: "Кубок", t: 2, from: ["tul", "sun"] },
  { id: "vel", e: "🌺", n: "Бархатница", s: "Бархатница", t: 2, from: ["tul", "ros"] },
  { id: "fir", e: "🌻", n: "Костровик", s: "Костровик", t: 2, from: ["sun", "ros"] },
  { id: "mis", e: "🌸", n: "Туманная вуаль", s: "Вуаль", t: 3, from: ["bel", "sno"] },
  { id: "lan", e: "🏵", n: "Фонарик гнома", s: "Фонарик", t: 3, from: ["hon", "amb"] },
  { id: "blo", e: "🌹", n: "Сердце дракона", s: "Сердце", t: 3, from: ["vel", "fir"] },
  { id: "sil", e: "💮", n: "Серебряный сон", s: "Сон", t: 3, from: ["sno", "hon"] },
  { id: "moo", e: "🌺", n: "Лунная гостья", s: "Гостья", t: 4, from: ["mis", "sil"] },
  { id: "daw", e: "🏵", n: "Корона рассвета", s: "Корона", t: 4, from: ["lan", "blo"] },
];
export const GROW = { 1: 4 * H, 2: 8 * H, 3: 12 * H, 4: 20 * H };
export const flowerOf = (id: string): Flower | undefined => FLOWERS.find((f) => f.id === id);
export type GardenState = NonNullable<Player["data"]["grd"]>;
export const gardenOf = (p: Player): GardenState => p.data.grd ??= { b: [], f: {}, s: {} };
export const have = (p: Player, id: string): number => p.data.grd?.f[id] ?? 0;
export const ripeAt = (x: { k: string; t: number }): number => x.t + GROW[flowerOf(x.k)!.t];
export const ripe = (p: Player, now: number): number => (p.data.grd?.b ?? []).filter((x) => ripeAt(x) <= now).length;
export const seedGold = (p: Player): number => Math.max(1, Math.round(questReward(p.level).gold * GARDEN.seed));

function bed(p: Player, k: string, now: number): void {
  const g = gardenOf(p);
  if (g.b.length >= GARDEN.beds) throw new GameError("Все грядки заняты. Соберите то, что выросло.");
  g.b.push({ k, t: now });
}
export function plant(p: Player, id: string, now: number): Flower {
  const f = flowerOf(id);
  if (!f || f.t !== 1) throw new GameError("Таких семян в лавке нет: редкие цветы выводят сами.");
  const gold = seedGold(p);
  if (p.gold < gold) throw new GameError(`Семена стоят ${gold} 🪙, у вас ${p.gold}.`);
  bed(p, id, now);
  p.gold -= gold;
  return f;
}
export function gather(p: Player, now: number): { list: Flower[]; fresh: Flower[]; xp: number } {
  const g = gardenOf(p), done = g.b.filter((x) => ripeAt(x) <= now), fresh: Flower[] = [];
  if (!done.length) throw new GameError("Пока ничего не распустилось.");
  g.b = g.b.filter((x) => ripeAt(x) > now);
  for (const x of done) {
    g.f[x.k] = (g.f[x.k] ?? 0) + 1;
    if (!g.s[x.k]) fresh.push(flowerOf(x.k)!);
    g.s[x.k] = 1;
  }
  bump(p, "flower", done.length);
  return { list: done.map((x) => flowerOf(x.k)!), fresh, xp: calmXp(p, GARDEN.xp * done.length, now) };
}
export const childOf = (a: string, b: string): Flower | undefined => FLOWERS.find((f) => f.from && (f.from[0] === a && f.from[1] === b || f.from[0] === b && f.from[1] === a));
/** Скрестить два срезанных цветка. Не сошлись - цветы остаются, пропадает только время на раздумья. */
export function cross(p: Player, a: string, b: string, now: number): { f: Flower | null; fresh: boolean } {
  if (a === b || !flowerOf(a) || !flowerOf(b)) throw new GameError("Нужны два разных цветка.");
  const g = gardenOf(p);
  if (!have(p, a) || !have(p, b)) throw new GameError("Одного из цветков уже нет.");
  const f = childOf(a, b);
  if (!f) return { f: null, fresh: false };
  bed(p, f.id, now);
  g.f[a]--;
  g.f[b]--;
  return { f, fresh: !g.s[f.id] };
}
/** Лишнее: всё, чего больше двух. */
export function surplus(p: Player): { n: number; gold: number } {
  let n = 0, k = 0;
  for (const f of FLOWERS) {
    const x = Math.max(0, have(p, f.id) - GARDEN.keep);
    n += x;
    k += x * f.t;
  }
  return { n, gold: Math.round(questReward(p.level).gold * GARDEN.sell * k) };
}
export function sellSurplus(p: Player): { n: number; gold: number } {
  const s = surplus(p), g = gardenOf(p);
  if (!s.n) throw new GameError("Лишних цветов нет: по два каждого вида оставляем.");
  for (const f of FLOWERS) if (have(p, f.id) > GARDEN.keep) g.f[f.id] = GARDEN.keep;
  p.gold += s.gold;
  return s;
}
/** Подсказка, как вывести: называем родителя, которого герой уже растил. */
export function kin(p: Player, f: Flower): string {
  const s = p.data.grd?.s ?? {}, l = f.from ?? [], k = l.filter((x) => s[x]);
  return !l.length ? "семена продаются" : k.length ? `в родне ${flowerOf(k[0])!.n.toLowerCase()} и кто-то ещё` : "";
}
