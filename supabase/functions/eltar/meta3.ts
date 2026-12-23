// Занятия героя: уровни питомцев, комплекты, дом, рыбалка, экспедиции, контракты, перерождение - числа и бонусы.

import type { PlayerData } from "./engine.ts";
import type { TalentMod } from "./meta.ts";
import { NAMED_SETS, SLOT_INFO, SLOTS, TIER_WORDS } from "./content.ts";

const H = 3_600_000;

// ---------------- питомцы ----------------

/** stage - уровней в стадии; очко навыка - каждые pointEvery уровней; tripLevel - прибавка добычи похода от уровня. */
export const PET = {
  maxLevel: 30, stage: 10, win: 1, fish: 3, herbs: 5, herbXp: 2, pointEvery: 3, skillMax: 5, resetGold: 2000,
  tripLevel: (l: number) => 0.05 * (Math.min(l, 10) - 1) + 0.02 * Math.max(0, l - 10),
};

/** Стадии: каждая открывает ещё 10 уровней. */
export const STAGES: { name: string; cost?: { gold: number; herb: number; stone: number; hero: number } }[] = [
  { name: "малыш" },
  { name: "взрослый", cost: { gold: 5000, herb: 40, stone: 2, hero: 10 } },
  { name: "матёрый", cost: { gold: 30_000, herb: 120, stone: 6, hero: 30 } },
];

export type PetSkill = "str" | "nose" | "fast";
export const SKILLS: Record<PetSkill, { e: string; name: string; about: string; k: number; sign: string }> = {
  str: { e: "🎒", name: "Выносливость", about: "больше добычи из походов", k: 0.08, sign: "+" },
  nose: { e: "👃", name: "Нюх", about: "чаще удача, камни и вещи", k: 0.2, sign: "+" },
  fast: { e: "💨", name: "Резвость", about: "походы короче", k: 0.05, sign: "−" },
};
export const SKILL_KEYS = Object.keys(SKILLS) as PetSkill[];

/** Сколько всего опыта нужно питомцу для уровня. */
export const petNeed = (lvl: number) => 5 * lvl * (lvl - 1);
export const petStage = (d: PlayerData, id: string) => Math.min(STAGES.length - 1, d.pst?.[id] ?? 0);
/** Предел уровня на нынешней стадии. */
export const petCap = (d: PlayerData, id: string) => Math.min(PET.maxLevel, PET.stage * (petStage(d, id) + 1));

export function petLevel(d: PlayerData, id: string): number {
  const x = d.px?.[id] ?? 0, cap = petCap(d, id);
  let l = 1;
  while (l < cap && x >= petNeed(l + 1)) l++;
  return l;
}

/** Опыт питомцу; сверх предела стадии не копится. */
export function addPetXp(d: PlayerData, id: string, n: number): void {
  const x = d.px?.[id] ?? 0;
  d.px = { ...(d.px ?? {}), [id]: Math.max(x, Math.min(x + n, petNeed(petCap(d, id)))) };
}

export const petSkills = (d: PlayerData, id: string): [number, number, number] => d.psk?.[id] ?? [0, 0, 0];
export const petPoints = (d: PlayerData, id: string) => Math.floor(petLevel(d, id) / PET.pointEvery) - petSkills(d, id).reduce((a, b) => a + b, 0);

/** Бонус питомца с учётом его уровня: до 10-го по 10% за уровень, дальше по 3%. */
export function petMod(mod: TalentMod, lvl: number): TalentMod {
  const k = 1 + 0.1 * (Math.min(lvl, 10) - 1) + 0.03 * Math.max(0, lvl - 10);
  return Object.fromEntries(Object.entries(mod).map(([a, v]) => [a, (v as number) * k]));
}

const MOD_NAME: Partial<Record<keyof TalentMod, string>> = { hp: "здоровья", atk: "атаки", def: "защиты", crit: "крита", dodge: "уклонения", gold: "золота", xp: "опыта", haste: "второго хода", potion: "силы зелий", skill: "урона умения", critp: "силы крита", ctr: "ответного удара" };

export function modText(m: TalentMod): string {
  return (Object.keys(m) as (keyof TalentMod)[]).filter((k) => m[k]).map((k) => {
    const v = k === "crit" || k === "dodge" || k === "haste" ? m[k]! : m[k]! * 100;
    return `+${String(Math.round(v * 10) / 10).replace(".", ",")}% ${MOD_NAME[k] ?? k}`;
  }).join(", ");
}

// ---------------- комплекты ----------------

/** Вещи одной земли: у каждой свой нрав. Бонусы за 3, 5 и 6 вещей складываются. */
const LAND_SETS: [TalentMod, TalentMod, TalentMod][] = [
  [{ xp: 0.04 }, { hp: 0.05 }, { atk: 0.06 }], // странника
  [{ hp: 0.04 }, { crit: 3 }, { atk: 0.06 }], // налётчика
  [{ hp: 0.04 }, { def: 0.05 }, { atk: 0.06 }], // Эльтара
  [{ atk: 0.03 }, { hp: 0.05 }, { atk: 0.05 }], // пепла
  [{ hp: 0.04 }, { crit: 4 }, { atk: 0.06 }], // Бездны
  [{ def: 0.05 }, { hp: 0.05 }, { atk: 0.06 }], // инея
  [{ hp: 0.05 }, { potion: 0.2 }, { atk: 0.07 }], // глубин
  [{ haste: 2 }, { crit: 4 }, { atk: 0.06 }], // грозы
  [{ hp: 0.04 }, { haste: 3 }, { atk: 0.06 }], // эпох
  [{ crit: 3 }, { def: 0.06 }, { atk: 0.07 }], // Изнанки
];
export interface SetStep { n: number; mod: TalentMod }
export const landSet = (tier: number): SetStep[] => LAND_SETS[Math.max(1, Math.min(tier, LAND_SETS.length)) - 1].map((mod, i) => ({ n: [3, 5, 6][i], mod }));
export const namedSet = (id: string): SetStep[] => ([2, 4, 6] as const).map((n) => ({ n, mod: (NAMED_SETS[id]?.mod[n] ?? {}) as TalentMod }));

/** Самый полный именной комплект героя. */
export function bestNamed(d: PlayerData): { id: string; n: number } | null {
  const c = new Map<string, number>();
  for (const s of SLOTS) {
    const st = d.eq[s]?.st;
    if (st && NAMED_SETS[st]) c.set(st, (c.get(st) ?? 0) + 1);
  }
  let best: { id: string; n: number } | null = null;
  for (const [id, n] of c) if (!best || n > best.n) best = { id, n };
  return best;
}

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
/**
 * Налог на дом, раз в неделю. Оплачен - бонус и двойной урожай. Неделю не платят - дом запущен: бонусы и урожай
 * вполовину. Две - опечатан: не работает ничего, кроме кладовой (иначе лишние вещи некуда деть).
 * Комнаты не пропадают, долг не копится: оплата одной недели возвращает всё.
 */
export const HOME_TAX = { level: 20, rooms: 6, days: 7 };
export const ROOMS: Record<Room, { e: string; name: string; per: string; gives: (l: number) => string; mod?: TalentMod }> = {
  bed: { e: "🛏", name: "Спальня", per: "+1% здоровья", gives: (l) => `+${l}% здоровья`, mod: { hp: 0.01 } },
  hearth: { e: "🔥", name: "Очаг", per: "+1% опыта", gives: (l) => `+${l}% опыта`, mod: { xp: 0.01 } },
  hall: { e: "🏆", name: "Зал трофеев", per: "+1% золота", gives: (l) => `+${l}% золота`, mod: { gold: 0.01 } },
  store: { e: "📦", name: "Кладовая", per: "+2 места в сумке", gives: (l) => `мест в сумке +${l * 2}` },
  garden: { e: "🌿", name: "Грядка", per: "+3 травы в сутки", gives: (l) => `трава, ${l * 3} в сутки` },
  mine: { e: "⛏", name: "Мастерская", per: "+2 руды в сутки", gives: (l) => `руда, ${l * 2} в сутки` },
};
export const ROOM_KEYS = Object.keys(ROOMS) as Room[];
export const roomLevel = (d: PlayerData, r: Room) => d.home?.l[r] ?? 0;
/** Минут стройки: от 10 минут до полусуток. */
const BUILD_MIN = [10, 30, 60, 120, 180, 240, 360, 480, 600, 720];
/** Уровень комнаты: цена, время и какой нужен уровень героя (5, 10, 15 ... 50). */
export const roomCost = (next: number) => ({ gold: 300 * next * next, ore: 3 * next, min: BUILD_MIN[next - 1] ?? 720, hero: HOME.level * next });

export const roomSum = (d: PlayerData) => ROOM_KEYS.reduce((s, r) => s + roomLevel(d, r), 0);
/** Бонус ухоженного дома к опыту и здоровью, доля. Золота в нём нет: иначе налог окупал бы сам себя. */
export const tidyBonus = (d: PlayerData) => Math.floor(roomSum(d) / 6) / 100;
export const tidyNow = (d: PlayerData) => !!d.home?.tx && !d.home.tx.off;

export const taxNeeded = (d: PlayerData, level: number) => (level >= HOME_TAX.level || !!d.rb) && roomSum(d) >= HOME_TAX.rooms;
const WEEK = HOME_TAX.days * 24 * H;
/** Во сколько раз слабее бонусы комнат. */
export const homeRate = (d: PlayerData) => [1, 0.5, 0][d.home?.st ?? 0];
/** С какого времени не платят: сохранённое или только что вышедший срок. */
export const debtOf = (d: PlayerData, now: number) => d.home?.debt ?? (d.home?.tx && now >= d.home.tx.e ? d.home.tx.e : undefined);
/** Сколько до следующей беды (запустения, печати); 0 - хуже уже не будет. */
export function taxLeft(d: PlayerData, now: number): number {
  const x = debtOf(d, now);
  return x === undefined ? 0 : now < x + WEEK ? x + WEEK - now : Math.max(0, x + 2 * WEEK - now);
}
/** Состояние дома: кто ещё ни разу не платил, тому неделя с первого захода. */
export function taxSync(d: PlayerData, level: number, now: number): void {
  const h = d.home;
  if (!h) return;
  if (!taxNeeded(d, level) || tidyNow(d)) {
    delete h.debt;
    delete h.st;
    return;
  }
  h.debt ??= debtOf(d, now) ?? now;
  const n = Math.min(2, Math.floor((now - h.debt) / WEEK));
  if (n > 0) h.st = n as 1 | 2;
  else delete h.st;
}

/** Стройка закончилась: комната растёт, урожай до этого момента считается по старому уровню. */
export function homeSync(d: PlayerData, now: number): Room | null {
  if (d.home?.tx && now >= d.home.tx.e) d.home.tx.off = 1;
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
  const x = d.home.tx, end = Math.min(now, d.home.t + HOME.capHours * H);
  const t = d.home.t, part = (a: number, b: number) => Math.max(0, Math.min(end, b) - Math.max(t, a));
  // под ухоженным домом урожай вдвое больше, под запущенным вдвое меньше, под печатью не растёт
  const debt = d.home.debt, bad = debt === undefined ? 0 : part(debt + WEEK, debt + 2 * WEEK) / 2 + part(debt + 2 * WEEK, Infinity);
  const h = Math.max(0, end - t + (x ? part(x.f, x.e) : 0) - bad) / H;
  return { herb: Math.floor((roomLevel(d, "garden") * 3 * h) / 24), ore: Math.floor((roomLevel(d, "mine") * 2 * h) / 24) };
}

// ---------------- рыбалка ----------------

/** paid - улов за день, за который платят герою без ограничений: столько наживки набегает за сутки у всех */
export const FISHING = { bait: 10, regenMin: 20, paid: 72, wrong: 0.35, catAfter: 10, chest: 0.05, stone: 0.03 };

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

// ---------------- походы питомцев ----------------

/** slots - с какого уровня героя открывается каждое место в пути. */
export const TRIP = { hours: [2, 6, 12], slots: [1, 20, 40], gold: 1.6, mat: 1, fish: 0.6, stone: 0.02, item: 0.015, ruin: 4, petXp: 1.5, fav: 1.25, lucky: 0.1, luckyK: 1.5 };

export type TripGoal = "gold" | "ore" | "herb" | "fish" | "ruin";
export interface Trip { id: string; g: TripGoal; h: number; e: number }
export const TRIP_GOALS: Record<TripGoal, { e: string; name: string; about: string; luck: string; min: number; fav: string[] }> = {
  gold: { e: "🪙", name: "Тракт", about: "золото за помощь караванам", luck: "Купец расщедрился!", min: 1, fav: ["porter", "phoenix"] },
  ore: { e: "⛏", name: "Рудник", about: "руда для кузницы и дома", luck: "Попалась богатая жила!", min: 1, fav: ["sala", "drake"] },
  herb: { e: "🌿", name: "Луга", about: "травы для зелий и корма", luck: "Нашлась цветущая поляна!", min: 1, fav: ["wolf", "fox"] },
  fish: { e: "🐟", name: "Берег", about: "рыба в садок: на продажу или на корм", luck: "Рыба шла косяком!", min: 1, fav: ["cat"] },
  ruin: { e: "🏚", name: "Руины", about: "камни перемен и вещи, немного золота", luck: "Открылся забытый тайник!", min: 10, fav: ["owl", "shard"] },
};

/** Кто в пути. pex - старая запись с одним питомцем. */
export const tripsOf = (d: PlayerData): Trip[] => d.trips ?? (d.pex ? [{ ...d.pex, g: "gold" }] : []);
export const petAway = (d: PlayerData, id: string) => tripsOf(d).some((t) => t.id === id);

// ---------------- контракты ----------------

export const CONTRACT = { need: [5, 8, 12], gold: 1.2, stone: 1, bonusGems: 3, minLevel: 3 };

// ---------------- перерождение ----------------

export const REBIRTH = { level: 100, max: 10, mod: { hp: 0.05, atk: 0.05, def: 0.05, xp: 0.1, gold: 0.1 } as TalentMod };

/** Все постоянные бонусы занятий (кроме питомца - он считается вместе со своим уровнем). */
export function lifeMods(d: PlayerData): TalentMod[] {
  const out: TalentMod[] = [];
  const set = bestSet(d);
  if (set) for (const b of landSet(set.tier)) if (set.n >= b.n) out.push(b.mod);
  // бонусы малых именных наборов тоже работают: можно носить два по 3 вещи или три по 2
  const own = new Map<string, number>();
  for (const s of SLOTS) if (d.eq[s]?.st) own.set(d.eq[s]!.st!, (own.get(d.eq[s]!.st!) ?? 0) + 1);
  for (const [id, n] of own) for (const b of namedSet(id)) if (n >= b.n) out.push(b.mod);
  const times = (m: TalentMod, n: number) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, (v as number) * n]));
  for (const r of ROOM_KEYS) {
    const l = roomLevel(d, r), m = ROOMS[r].mod;
    if (l && m && homeRate(d)) out.push(times(m, l * homeRate(d)));
  }
  if (tidyNow(d) && tidyBonus(d)) out.push({ xp: tidyBonus(d), hp: tidyBonus(d) });
  out.push(...colMods(d));
  if (d.rb) out.push(times(REBIRTH.mod, d.rb));
  return out;
}

// ================= альбом вещей: страницы и их бонусы =================

/** Страницы: по одной на слот и одна с именными комплектами. mod - бонус навсегда. */
export interface Page { id: string; e: string; n: string; gems: number; mod: TalentMod }
export const PAGES: Page[] = [
  ...SLOTS.map((s): Page => ({ id: s, e: SLOT_INFO[s].emoji, n: SLOT_INFO[s].name, gems: s === "weapon" ? 15 : 5, mod: s === "weapon" ? { atk: 0.02 } : { hp: 0.01 } })),
  { id: "sets", e: "🎖", n: "Именные комплекты", gems: 15, mod: { def: 0.02 } },
];
export const colMods = (d: PlayerData): TalentMod[] => (d.col?.g ?? []).map((id) => PAGES.find((x) => x.id === id)?.mod ?? {});
