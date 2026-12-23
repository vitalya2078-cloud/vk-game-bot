// Конюшня: породы, сбруя, скачки - числа и правила без экранов. Лошадь ничего не даёт сама по себе:
// она возит, а за это ест и устаёт. Бонусы работают, только пока лошадь сыта.

import type { PlayerData } from "./engine.ts";

const H = 3_600_000;

export interface Breed { id: string; e: string; name: string; about: string; level: number; price: number; max: number; charge: number; gather: number; speed: number }
/** max - подков (выездов) про запас; charge - урон натиска от здоровья врага; gather - на сколько короче промысел; speed - класс в скачках. */
export const BREEDS: Breed[] = [
  { id: "farm", e: "🐴", name: "Деревенская кобылка", about: "смирная и ест что дают", level: 5, price: 3_000, max: 5, charge: 0.08, gather: 0.1, speed: 0 },
  { id: "steppe", e: "🐎", name: "Степной скакун", about: "лёгкий, рождён для скачек", level: 15, price: 15_000, max: 7, charge: 0.08, gather: 0.12, speed: 3 },
  { id: "hill", e: "⛰", name: "Горный тяжеловоз", about: "увезёт целую телегу руды", level: 25, price: 45_000, max: 10, charge: 0.1, gather: 0.25, speed: 1 },
  { id: "war", e: "🏇", name: "Боевой конь", about: "не боится ни рёва, ни огня", level: 40, price: 120_000, max: 10, charge: 0.16, gather: 0.15, speed: 2 },
  { id: "wind", e: "🌪", name: "Ветрогрив", about: "говорят, его отцом была буря", level: 60, price: 350_000, max: 12, charge: 0.15, gather: 0.2, speed: 5 },
];
export const breedOf = (d: PlayerData): Breed | undefined => BREEDS.find((b) => b.id === d.hr?.b);

export type Tack = "s" | "g" | "h";
export const TACK: Record<Tack, { e: string; name: string; per: string }> = {
  s: { e: "🏇", name: "Седло", per: "натиск +1%" },
  g: { e: "👝", name: "Сумы", per: "промысел короче на 1%" },
  h: { e: "🧲", name: "Подковы", per: "+1 выезд про запас" },
};
export const TACK_KEYS = Object.keys(TACK) as Tack[];
export const STABLE = { level: 5, tackMax: 5, regenH: 2, feedDays: 3, feedAhead: 9, resale: 0.4 };
export const tackCost = (next: number) => ({ gold: 2_000 * next * next, ore: 10 * next });
export const tackOf = (d: PlayerData, k: Tack) => d.hr?.g?.[k] ?? 0;
/** Трав на одну кормёжку: растёт так же, как добыча промысла. */
export const feedCost = (level: number) => Math.round(12 * (1 + level * 0.04));

export const horseMax = (d: PlayerData) => (breedOf(d)?.max ?? 0) + tackOf(d, "h");
export const horseCharge = (d: PlayerData) => (breedOf(d)?.charge ?? 0) + 0.01 * tackOf(d, "s");
/** На какую долю короче промысел. Голодная лошадь не возит. */
export const horseGather = (d: PlayerData) => (d.hr && !d.hr.hg ? breedOf(d)!.gather + 0.01 * tackOf(d, "g") : 0);
/** Поедет ли герой в следующий бой верхом. */
export const mounted = (d: PlayerData) => !!d.hr && !!d.hr.on && !d.hr.hg && d.hr.n > 0;

/** Сытость и силы лошади со временем. */
export function horseSync(d: PlayerData, now: number): void {
  const h = d.hr;
  if (!h) return;
  const max = horseMax(d), step = STABLE.regenH * H;
  // силы копятся только пока лошадь сыта
  const until = Math.min(now, h.fd);
  if (h.n >= max) h.t = now;
  else if (until > h.t) {
    const k = Math.floor((until - h.t) / step);
    h.n = Math.min(max, h.n + k);
    h.t = h.n >= max ? now : h.t + k * step;
  }
  if (d.nl) h.n = max;
  if (now >= h.fd) {
    h.hg = 1;
    h.t = Math.max(h.t, now);
  } else delete h.hg;
}

// ---------------- скачки ----------------

export type Ground = "field" | "road" | "wood" | "ford" | "hill" | "slope";
export type Gait = "g" | "r" | "w";
interface Leg { t: number; b: number; risk?: number; fall?: number }
/** Участок: время (в десятых секунды), дыхание, риск споткнуться и сколько тогда теряют. */
export const GROUND: Record<Ground, { e: string; name: string; hint: string } & Record<Gait, Leg>> = {
  field: { e: "🌾", name: "Поле", hint: "простор для галопа", g: { t: 120, b: -26 }, r: { t: 168, b: -9 }, w: { t: 210, b: 22 } },
  road: { e: "🛤", name: "Тракт", hint: "ровно и быстро", g: { t: 115, b: -22 }, r: { t: 162, b: -7 }, w: { t: 210, b: 22 } },
  wood: { e: "🌲", name: "Лес", hint: "галопом легко налететь на ветку", g: { t: 130, b: -24, risk: 0.35, fall: 60 }, r: { t: 163, b: -8 }, w: { t: 205, b: 20 } },
  ford: { e: "🌊", name: "Брод", hint: "галоп в воде почти не помогает", g: { t: 168, b: -32, risk: 0.2, fall: 50 }, r: { t: 172, b: -10 }, w: { t: 200, b: 18 } },
  hill: { e: "⛰", name: "Подъём", hint: "вытягивает дыхание", g: { t: 155, b: -38 }, r: { t: 194, b: -17 }, w: { t: 230, b: 12 } },
  slope: { e: "🏞", name: "Спуск", hint: "несёт само, но круто", g: { t: 108, b: -14, risk: 0.2, fall: 70 }, r: { t: 157, b: 0 }, w: { t: 205, b: 26 } },
};
export const GAITS: Record<Gait, { e: string; name: string }> = { g: { e: "🏇", name: "Галоп" }, r: { e: "🐎", name: "Рысь" }, w: { e: "🚶", name: "Шаг" } };
export const RACE = { legs: 6, tries: 3, breath: 60, tired: 1.45, spare: 0.4, speed: 0.02, bronze: 1.3, silver: 1.1, gold: 1.02, pay: [0, 0.5, 1, 1.6] };
export const MEDALS = ["", "🥉 бронза", "🥈 серебро", "🥇 золото"];

/** Трасса дня: одна для всех героев. */
export function track(day: string): Ground[] {
  let h = 17;
  for (const c of `race${day}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  const all = Object.keys(GROUND) as Ground[], out: Ground[] = [];
  for (let i = 0; i < RACE.legs; i++) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = (h ^ (h >>> 12)) >>> 0;
    let g = all[h % all.length];
    if (g === out.at(-1)) g = all[(all.indexOf(g) + 1 + (h >>> 8) % (all.length - 1)) % all.length];
    out.push(g);
  }
  return out;
}

/** Один участок: сколько ушло времени и осталось дыхания. fall - споткнулись ли. */
export function leg(g: Ground, gait: Gait, breath: number, speed: number, fall: boolean): { t: number; b: number; tired: boolean } {
  const x = GROUND[g][gait];
  const tired = breath + x.b < 0;
  return { t: Math.round(x.t * (1 - RACE.speed * speed) * (tired ? RACE.tired : 1)) + (fall ? x.fall ?? 0 : 0), b: Math.max(0, Math.min(100, breath + x.b)), tired };
}
/** Остаток дыхания уходит в рывок на финише. */
export const spurt = (breath: number) => Math.round(breath * RACE.spare);

/** Хорошее время для этой породы на этой трассе: лучший план со средними потерями на падениях. */
export function par(day: string, speed: number): number {
  let st = new Map<number, number>([[RACE.breath, 0]]);
  for (const g of track(day)) {
    const nx = new Map<number, number>();
    for (const [b, t] of st) for (const m of ["g", "r", "w"] as Gait[]) {
      const r = leg(g, m, b, speed, false), x = GROUND[g][m], v = t + r.t + (x.risk ?? 0) * (x.fall ?? 0);
      if (v < (nx.get(r.b) ?? Infinity)) nx.set(r.b, v);
    }
    st = nx;
  }
  return Math.round(Math.min(...[...st].map(([b, t]) => t - spurt(b))));
}
export const medal = (t: number, best: number): number => (t <= best * RACE.gold ? 3 : t <= best * RACE.silver ? 2 : t <= best * RACE.bronze ? 1 : 0);
/** 1:23,4 */
export const raceTime = (t: number) => `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, "0")},${t % 10}`;
