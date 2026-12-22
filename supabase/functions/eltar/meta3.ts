// Занятия героя: уровни питомцев, комплекты, дом, рыбалка, экспедиции, контракты, перерождение - числа и бонусы.

import type { PlayerData } from "./engine.ts";
import type { TalentMod } from "./meta.ts";
import { SLOTS, TIER_WORDS } from "./content.ts";

const H = 3_600_000;

// ---------------- питомцы ----------------

export const PET = { maxLevel: 10, perLevel: 0.1, win: 1, fish: 3, herbs: 5, herbXp: 2 };

/** Сколько всего опыта нужно питомцу для уровня. */
export const petNeed = (lvl: number) => 5 * lvl * (lvl - 1);

export function petLevel(d: PlayerData, id: string): number {
  const x = d.px?.[id] ?? 0;
  let l = 1;
  while (l < PET.maxLevel && x >= petNeed(l + 1)) l++;
  return l;
}

/** Бонус питомца с учётом его уровня. */
export function petMod(mod: TalentMod, lvl: number): TalentMod {
  const k = 1 + PET.perLevel * (lvl - 1);
  return Object.fromEntries(Object.entries(mod).map(([a, v]) => [a, (v as number) * k]));
}

const MOD_NAME: Partial<Record<keyof TalentMod, string>> = { hp: "здоровья", atk: "атаки", def: "защиты", crit: "крита", dodge: "уклонения", gold: "золота", xp: "опыта" };

export function modText(m: TalentMod): string {
  return (Object.keys(m) as (keyof TalentMod)[]).filter((k) => m[k]).map((k) => {
    const v = k === "crit" || k === "dodge" ? m[k]! : m[k]! * 100;
    return `+${String(Math.round(v * 10) / 10).replace(".", ",")}% ${MOD_NAME[k] ?? k}`;
  }).join(", ");
}

// ---------------- комплекты ----------------

/** Вещи одного мастера: сколько надето и что это даёт (бонусы складываются). */
export const SET_BONUS: { n: number; mod: TalentMod }[] = [
  { n: 3, mod: { hp: 0.04 } },
  { n: 5, mod: { def: 0.05 } },
  { n: 6, mod: { atk: 0.06 } },
];

export const setName = (tier: number) => `Комплект ${TIER_WORDS[Math.max(1, Math.min(tier, TIER_WORDS.length)) - 1]}`;

/** Самый полный комплект героя. */
export function bestSet(d: PlayerData): { tier: number; n: number } | null {
  const c = new Map<number, number>();
  for (const s of SLOTS) {
    const it = d.eq[s];
    if (it) c.set(it.tier, (c.get(it.tier) ?? 0) + 1);
  }
  let best: { tier: number; n: number } | null = null;
  for (const [tier, n] of c) if (!best || n > best.n || (n === best.n && tier > best.tier)) best = { tier, n };
  return best;
}

// ---------------- дом ----------------

export type Room = "bed" | "hearth" | "hall" | "store" | "garden" | "mine";
export const HOME = { level: 5, max: 10, capHours: 48 };
export const ROOMS: Record<Room, { e: string; name: string; per: string; gives: (l: number) => string; mod?: TalentMod }> = {
  bed: { e: "🛏", name: "Спальня", per: "+1% здоровья", gives: (l) => `+${l}% здоровья`, mod: { hp: 0.01 } },
  hearth: { e: "🔥", name: "Очаг", per: "+1% опыта", gives: (l) => `+${l}% опыта`, mod: { xp: 0.01 } },
  hall: { e: "🏆", name: "Зал трофеев", per: "+1% золота", gives: (l) => `+${l}% золота`, mod: { gold: 0.01 } },
  store: { e: "📦", name: "Кладовая", per: "+2 места в сумке", gives: (l) => `+${l * 2} мест в сумке` },
  garden: { e: "🌿", name: "Грядка", per: "+3 травы в сутки", gives: (l) => `${l * 3} трав в сутки` },
  mine: { e: "⛏", name: "Мастерская", per: "+2 руды в сутки", gives: (l) => `${l * 2} руды в сутки` },
};
export const ROOM_KEYS = Object.keys(ROOMS) as Room[];
export const roomLevel = (d: PlayerData, r: Room) => d.home?.l[r] ?? 0;
/** Минут стройки: от 10 минут до полусуток. */
const BUILD_MIN = [10, 30, 60, 120, 180, 240, 360, 480, 600, 720];
/** Уровень комнаты: цена, время и какой нужен уровень героя (5, 10, 15 ... 50). */
export const roomCost = (next: number) => ({ gold: 300 * next * next, ore: 3 * next, min: BUILD_MIN[next - 1] ?? 720, hero: HOME.level * next });

/** Стройка закончилась: комната растёт, урожай до этого момента считается по старому уровню. */
export function homeSync(d: PlayerData, now: number): Room | null {
  const b = d.home?.b;
  if (!d.home || !b || now < b.e) return null;
  if (b.r === "garden" || b.r === "mine") {
    const s = homeStock(d, b.e), empty = !roomLevel(d, "garden") && !roomLevel(d, "mine");
    if (s.herb + s.ore > 0 || empty) {
      d.mats.herb += s.herb;
      d.mats.ore += s.ore;
      d.home.t = b.e;
    }
  }
  d.home.l = { ...d.home.l, [b.r]: roomLevel(d, b.r) + 1 };
  delete d.home.b;
  return b.r;
}

export function homeStock(d: PlayerData, now: number): { herb: number; ore: number } {
  if (!d.home) return { herb: 0, ore: 0 };
  const h = Math.max(0, Math.min(HOME.capHours, (now - d.home.t) / H));
  return { herb: Math.floor((roomLevel(d, "garden") * 3 * h) / 24), ore: Math.floor((roomLevel(d, "mine") * 2 * h) / 24) };
}

// ---------------- рыбалка ----------------

export const FISHING = { bait: 10, regenMin: 20, wrong: 0.35, catAfter: 10, chest: 0.05, stone: 0.03 };

export interface FishDef { id: string; name: string; e: string; w: number; g: [number, number]; k: number }
export const FISH: FishDef[] = [
  { id: "roach", name: "Плотвичка", e: "🐟", w: 30, g: [80, 400], k: 0.7 },
  { id: "perch", name: "Полосатый окунь", e: "🐟", w: 24, g: [150, 900], k: 0.9 },
  { id: "carp", name: "Прудовый карп", e: "🐠", w: 16, g: [800, 6000], k: 1.2 },
  { id: "pike", name: "Речная щука", e: "🐟", w: 11, g: [1000, 9000], k: 1.6 },
  { id: "eel", name: "Туманный угорь", e: "🪱", w: 7, g: [500, 4000], k: 2.1 },
  { id: "crab", name: "Краб-отшельник", e: "🦀", w: 5, g: [300, 2500], k: 2.6 },
  { id: "catfish", name: "Донный сом", e: "🐡", w: 3.5, g: [5000, 60000], k: 3.5 },
  { id: "moon", name: "Лунная рыба", e: "🌙", w: 2, g: [2000, 20000], k: 5 },
  { id: "star", name: "Звёздный скат", e: "✨", w: 1, g: [3000, 30000], k: 8 },
  { id: "king", name: "Царь-рыба Эльтара", e: "👑", w: 0.4, g: [20000, 150000], k: 15 },
];

export type Pull = "hook" | "wait" | "slack";
export const PULLS: Record<Pull, { b: string; tip: string; signs: string[] }> = {
  hook: { b: "🎣 Подсечь", tip: "поплавок утонул: подсекайте", signs: ["Поплавок резко ушёл под воду!", "Рывок! Удочка гнётся дугой.", "Бульк, и поплавка не видно."] },
  wait: { b: "✋ Ждать", tip: "поплавок дрожит: рыба только пробует, ждите", signs: ["Поплавок мелко дрожит.", "По воде идут слабые круги, леска молчит.", "Кто-то осторожно трогает наживку."] },
  slack: { b: "🌀 Отпустить", tip: "леску ведёт в сторону: дайте рыбе погулять", signs: ["Леску ведёт в сторону камышей.", "Рыба мощно тянет вбок, леска звенит.", "Удочку уводит влево, катушка трещит."] },
};
export const PULL_KEYS = Object.keys(PULLS) as Pull[];

export const kg = (g: number) => (g >= 1000 ? `${String(Math.round(g / 100) / 10).replace(".", ",")} кг` : `${g} г`);

// ---------------- экспедиции питомцев ----------------

export const TRIP = { hours: [2, 6, 12], gold: 1.5, mat: 0.5, stone: 0.04, item: 0.03, petXp: 1, perLevel: 0.05 };

// ---------------- контракты ----------------

export const CONTRACT = { need: [5, 8, 12], gold: 1.2, stone: 1, bonusGems: 3, minLevel: 3 };

// ---------------- перерождение ----------------

export const REBIRTH = { level: 100, max: 10, mod: { hp: 0.05, atk: 0.05, def: 0.05, xp: 0.1, gold: 0.1 } as TalentMod };

/** Все постоянные бонусы занятий (кроме питомца - он считается вместе со своим уровнем). */
export function lifeMods(d: PlayerData): TalentMod[] {
  const out: TalentMod[] = [];
  const set = bestSet(d);
  if (set) for (const b of SET_BONUS) if (set.n >= b.n) out.push(b.mod);
  const times = (m: TalentMod, n: number) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, (v as number) * n]));
  for (const r of ROOM_KEYS) {
    const l = roomLevel(d, r), m = ROOMS[r].mod;
    if (l && m) out.push(times(m, l));
  }
  if (d.rb) out.push(times(REBIRTH.mod, d.rb));
  return out;
}
