// Правила игры. Чистые функции над объектом игрока - без сети и базы,
// поэтому их легко проверять тестами. Случайность передаётся параметром rng.

import {
  BALANCE, CLASSES, ClassId, GATHER, GATHER_HOURS, GatherKind, ITEM_NAMES, ITEM_SUFFIXES,
  LOCATIONS, LocationDef, RARITIES, SCALE, SHOP_GEAR_PRICE_PER_LEVEL, Slot, TRIAL,
} from "./content.ts";
import { BOSS_PET, CounterKey, GEAR_CRAFT, PET_DROP_CHANCE, PETS, TALENT_TIERS, TalentMod } from "./meta.ts";
import { AWAKEN, BESTIARY, passTier } from "./meta2.ts";

export type Rng = () => number;

export interface Item {
  id: number;
  slot: Slot;
  tier: number;
  ilvl: number;
  rarity: number;
  name: string;
  atk: number;
  def: number;
  hp: number;
  crit: number;
  up: number; // заточка +N
}

export interface Mob {
  key: string;
  name: string;
  emoji: string;
  lvl: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  boss: boolean;
  /** мини-босс: случайный усиленный враг земли */
  elite?: boolean;
  /** во сколько раз враг усилен под силу героя (нет - обычный) */
  pw?: number;
}

export interface Battle {
  loc: number;
  mob: Mob;
  turn: number;
  cd: number; // ходов до готовности умения
  stun: boolean;
  weak?: boolean; // враг ослаблен (Друид): следующий удар вдвое слабее
  log: string[];
  /** Испытание: номер текущей волны и копилка наград за пройденные */
  tw?: number;
  tb?: { xp: number; gold: number };
  /** выпито зелий в этом бою (в Башне - на этой волне) */
  pu?: number;
}

export interface PlayerData {
  hp: number;
  hpTs: number;
  energy: number;
  enTs: number;
  inv: Item[];
  eq: Partial<Record<Slot, Item>>;
  potions: { small: number; big: number };
  mats: { ore: number; herb: number };
  battle?: Battle | null;
  gather?: { kind: GatherKind; start: number; end: number } | null;
  daily?: { last: number; streak: number };
  wins: number;
  kills: number;
  bosses: number;
  deaths: number;
  pvpL: number;
  nextItemId: number;
  renamed?: boolean;
  /** ждём ник после создания героя (время создания, мс); ник принимается в течение часа */
  askName?: number;
  /** полученные ступени наград за приглашения (число друзей) */
  refM?: number[];
  /** без лимитов (владелец игры): энергия, атаки, попытки, сумка, ставки, переводы */
  nl?: boolean;
  /** Испытание: лучший результат (пройдено волн) и попытки за день (МСК) */
  trB?: number;
  trD?: { d: string; n: number };
  /** друзья (id ВК), входящие заявки, чёрный список личных сообщений */
  fr?: number[];
  frIn?: number[];
  blk?: number[];
  /** личные сообщения: счётчик за день (МСК) и время последнего; режим ответа (кому, когда включён) */
  pm?: { d: string; n: number; t: number };
  pmTo?: { id: number; t: number };
  /** вызовы на дуэль в личке за день (МСК) */
  dl?: { d: string; n: number };
  /** счётчики действий (для заданий, достижений, сезона) */
  c?: Partial<Record<CounterKey, number>>;
  /** победы над боссами земель по ключу */
  bk?: Record<string, number>;
  /** задания дня */
  q?: { day: string; list: { id: string; need: number; base: number; done?: boolean }[]; bonus?: boolean } | null;
  /** открытые достижения */
  ach?: string[];
  /** выбранный титул (id достижения или сезонный «s:...») */
  title?: string;
  /** сезонные награды: «c:<sid>» чемпион, «p:<sid>» призёр, «t:<sid>» десятка */
  st?: string[];
  /** выбранные таланты (id) */
  tal?: string[];
  /** питомцы и активный питомец */
  pets?: string[];
  pet?: string;
  /** очки и номер сезона */
  sp?: number;
  sid?: number;
  /** рейтинг арены и попытки за день */
  ar?: number;
  arD?: { day: string; n: number };
  /** напоминания: когда что отправлено; noN - выключены; nb - ВК не даёт писать */
  nt?: { en?: number; g?: number; d?: number };
  noN?: boolean;
  nb?: boolean;
  /**
   * пропуск Эльтара: уровень (0 - нет), срок (мс), последний полученный платёж (gl),
   * выплаты сундуков (gr: id платежа, сумма, начало мс, дней, уже выдано), восполнения, месяц смены имени, подарок дня
   */
  don?: {
    t: number; until: number; gl?: number;
    gr?: { i: number; a: number; s: number; d: number; c: number }[];
    rf?: { d: string; n: number }; rn?: string;
    /** день, когда забран подарок покровителя */
    dg?: string;
    /** подарено друзьям кристаллами за день */
    gs?: { d: string; n: number };
  };
  /** награды мировых боссов, уже полученные (id боссов) */
  wbc?: number[];
  /** проверка приглашения пройдена */
  refC?: boolean;
  /** выбранный путь пробуждения (id) */
  aw?: string;
  /** бестиарий: побед над каждым видом врага */
  bst?: Record<string, number>;
  /** событие: валюта и взятые призы */
  ev?: { id: string; toys: number; got?: Record<string, number> };
  /** особые титулы (событие, конкурс) */
  xt?: string[];
  /** конкурс «Первопроходец»: место (0 - мест не осталось) */
  pio?: number;
}

export interface Player {
  id: number;
  /** игровой ID (короткий номер по порядку регистрации) */
  num?: number;
  name: string;
  cls: ClassId;
  level: number;
  xp: number;
  gold: number;
  gems: number;
  pvp: number;
  guild_id: number | null;
  /** уровень гильдии - только для чтения, приходит из g_player_get */
  guild_level?: number | null;
  banned: boolean;
  version: number;
  data: PlayerData;
}

export class GameError extends Error {}

const MIN = 60_000;

export function randInt(rng: Rng, a: number, b: number): number {
  return a + Math.floor(rng() * (b - a + 1));
}

export function newPlayerData(now: number): PlayerData {
  return {
    hp: 1e9, hpTs: now, energy: BALANCE.energyMax, enTs: now,
    inv: [], eq: {}, potions: { small: BALANCE.startPotions, big: 0 }, mats: { ore: 0, herb: 0 },
    battle: null, gather: null, wins: 0, kills: 0, bosses: 0, deaths: 0, pvpL: 0, nextItemId: 1,
  };
}

// ---------- характеристики ----------

export interface Stats { maxHp: number; atk: number; def: number; crit: number; dodge: number }

export function upMult(item: Item): number {
  return 1 + item.up * 0.08;
}

export function stats(p: Player): Stats {
  const c = CLASSES[p.cls];
  const l = p.level - 1;
  let maxHp = c.base.hp + c.perLevel.hp * l;
  let atk = c.base.atk + c.perLevel.atk * l;
  let def = c.base.def + c.perLevel.def * l;
  let crit = c.base.crit;
  for (const it of Object.values(p.data.eq)) {
    if (!it) continue;
    const m = upMult(it);
    maxHp += it.hp * m;
    atk += it.atk * m;
    def += it.def * m;
    crit += it.crit * m;
  }
  const md = mods(p);
  return {
    maxHp: Math.round(maxHp * (1 + md.hp)), atk: Math.round(atk * (1 + md.atk)), def: Math.round(def * (1 + md.def)),
    crit: Math.min(60, Math.round(crit + md.crit)), dodge: Math.min(40, c.dodge + md.dodge),
  };
}

/** Сумма бонусов талантов и активного питомца. */
export function mods(p: Player): Required<TalentMod> {
  const m: Required<TalentMod> = { hp: 0, atk: 0, def: 0, crit: 0, dodge: 0, gold: 0, xp: 0, potion: 0, cd: 0, skill: 0 };
  const add = (x: TalentMod) => {
    for (const k of Object.keys(x) as (keyof TalentMod)[]) m[k] += x[k] ?? 0;
  };
  const tal = p.data.tal ?? [];
  for (const t of TALENT_TIERS) for (const o of t.opts) if (tal.includes(o.id)) add(o.mod);
  const pet = p.data.pet ? PETS.find((x) => x.id === p.data.pet && p.data.pets?.includes(x.id)) : undefined;
  if (pet) add(pet.mod);
  const aw = p.data.aw ? AWAKEN[p.cls]?.find((x) => x.id === p.data.aw) : undefined;
  if (aw) add(aw.mod);
  const lands = landsStudied(p);
  for (let i = 0; i < lands; i++) add(BESTIARY.landMod);
  // пропуск: срок проверяется в начале каждого изменения героя (expirePass)
  const pass = passTier(p.data.don?.t);
  if (pass) add({ xp: pass.xp, gold: pass.gold });
  return m;
}

/** Сколько земель бестиария изучено полностью. */
export function landsStudied(p: Player): number {
  const b = p.data.bst;
  if (!b) return 0;
  let n = 0;
  for (const l of LOCATIONS) {
    if (l.mobs.every((m) => (b[m.key] ?? 0) >= BESTIARY.mob) && (b[l.boss.key] ?? 0) >= BESTIARY.boss) n++;
  }
  return n;
}

/** Урон умения с учётом пробуждения. */
export function skillOut(p: Player, s: Stats, foeDef: number, hp: number, rng: Rng): SkillOut {
  const k = useSkill(p.cls, s, foeDef, hp, rng);
  const m = mods(p).skill;
  if (m) k.dmg = Math.round(k.dmg * (1 + m));
  return k;
}

export function counter(p: Player, k: CounterKey): number {
  if (k === "kills") return p.data.kills;
  if (k === "bosses") return p.data.bosses;
  return p.data.c?.[k] ?? 0;
}

export function bump(p: Player, k: CounterKey, n = 1): void {
  if (k === "kills") p.data.kills += n;
  else if (k === "bosses") p.data.bosses += n;
  else {
    p.data.c ??= {};
    p.data.c[k] = (p.data.c[k] ?? 0) + n;
  }
}

export function power(p: Player): number {
  const s = stats(p);
  return Math.round(s.maxHp / 4 + s.atk * 3 + s.def * 2 + s.crit * 2);
}

// Восстановление здоровья и энергии со временем (считается при каждом обращении).
/** Герой без лимитов (владелец игры). */
export function free(p: Player): boolean {
  return p.data.nl === true;
}

/** Размер сумки героя. */
export function invMax(p: Player): number {
  return free(p) ? 500 : BALANCE.inventoryMax;
}

export function tick(p: Player, now: number): void {
  const d = p.data;
  if (d.nl) {
    d.energy = BALANCE.energyMax;
    d.enTs = now;
  }
  const s = stats(p);
  if (d.hp > s.maxHp) d.hp = s.maxHp;
  if (!d.battle && d.hp < s.maxHp) {
    const perMin = s.maxHp / BALANCE.hpRegenFullMin;
    const gained = Math.floor(((now - d.hpTs) / MIN) * perMin);
    if (gained > 0) {
      d.hp = Math.min(s.maxHp, d.hp + gained);
      d.hpTs = now;
    }
  } else {
    d.hpTs = now;
  }
  if (d.energy >= BALANCE.energyMax) {
    d.enTs = now;
  } else {
    const step = BALANCE.energyRegenMin * MIN;
    const gained = Math.floor((now - d.enTs) / step);
    if (gained > 0) {
      d.energy = Math.min(BALANCE.energyMax, d.energy + gained);
      d.enTs = d.energy >= BALANCE.energyMax ? now : d.enTs + gained * step;
    }
  }
}

export function minutesToEnergy(p: Player, now: number): number {
  if (p.data.energy >= BALANCE.energyMax) return 0;
  const step = BALANCE.energyRegenMin * MIN;
  return Math.max(1, Math.ceil((p.data.enTs + step - now) / MIN));
}

// ---------- опыт ----------

export function xpToNext(level: number): number {
  // после 100 уровня кривая положе: дорога до 1000 должна быть проходимой
  if (level > 100) return Math.round(40 * Math.pow(100, 1.65) * Math.pow(level / 100, 1.2));
  return Math.round(40 * Math.pow(level, 1.65));
}

export function addXp(p: Player, xp: number): number {
  p.xp += xp;
  let ups = 0;
  while (p.xp >= xpToNext(p.level) && p.level < BALANCE.maxLevel) {
    p.xp -= xpToNext(p.level);
    p.level++;
    ups++;
  }
  if (ups > 0) p.data.hp = stats(p).maxHp;
  return ups;
}

// ---------- предметы ----------

export function rollRarity(rng: Rng, minRarity = 0): number {
  const pool = RARITIES.map((r, i) => ({ i, w: i < minRarity ? 0 : r.weight }));
  const total = pool.reduce((a, b) => a + b.w, 0);
  let x = rng() * total;
  for (const e of pool) {
    if ((x -= e.w) < 0) return e.i;
  }
  return pool[pool.length - 1].i;
}

export function tierForLevel(level: number): number {
  let t = 1;
  for (const l of LOCATIONS) if (level >= l.minLevel) t = l.tier;
  return t;
}

export function makeItem(p: Player, rng: Rng, slot: Slot, ilvl: number, tier: number, rarity: number): Item {
  const m = RARITIES[rarity].mult;
  const v = 0.9 + rng() * 0.2;
  const names = ITEM_NAMES[slot];
  const base = names[Math.max(1, Math.min(tier, names.length)) - 1];
  const name = rarity >= 2 ? `${base} ${ITEM_SUFFIXES[randInt(rng, 0, ITEM_SUFFIXES.length - 1)]}` : base;
  const it: Item = { id: p.data.nextItemId++, slot, tier, ilvl, rarity, name, atk: 0, def: 0, hp: 0, crit: 0, up: 0 };
  if (slot === "weapon") {
    it.atk = Math.round((3 + ilvl * 1.7) * m * v);
    if (rarity >= 3) it.crit = Math.round(2 * m);
  } else if (slot === "armor") {
    it.def = Math.round((2 + ilvl * 1.25) * m * v);
    it.hp = Math.round(ilvl * 4 * m * v);
  } else {
    it.crit = Math.round((2 + ilvl * 0.18) * m * v);
    it.hp = Math.round(ilvl * 2.5 * m * v);
    if (rarity >= 3) it.atk = Math.round(ilvl * 0.5 * m);
  }
  return it;
}

export function itemScore(it: Item): number {
  const m = upMult(it);
  return (it.atk * 3 + it.def * 2 + it.hp / 4 + it.crit * 2) * m;
}

export function sellPrice(it: Item): number {
  return Math.round((4 + it.ilvl * 3) * RARITIES[it.rarity].mult * (1 + it.up * 0.25));
}

export function addToInventory(p: Player, it: Item): boolean {
  if (p.data.inv.length >= invMax(p)) return false;
  p.data.inv.push(it);
  if (it.rarity >= 4) bump(p, "legend");
  return true;
}

export function equip(p: Player, itemId: number): { item: Item; old?: Item } {
  const idx = p.data.inv.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new GameError("Такого предмета нет в сумке.");
  const it = p.data.inv[idx];
  if (p.data.battle) throw new GameError("Во время боя не переодеться!");
  const old = p.data.eq[it.slot];
  p.data.inv.splice(idx, 1);
  if (old) p.data.inv.push(old);
  p.data.eq[it.slot] = it;
  const max = stats(p).maxHp;
  if (p.data.hp > max) p.data.hp = max;
  return { item: it, old };
}

/**
 * Подбор лучших вещей: для каждого слота - вещь (из сумки или надетая), с которой «Сила героя» выше всего.
 * Учитывает заточку, класс, таланты и питомца (через stats). Возвращает, что поменялось.
 */
export function bestGear(p: Player): { slot: Slot; item: Item; old?: Item }[] {
  const trial: Player = structuredClone(p);
  const picks: { slot: Slot; item: Item; old?: Item }[] = [];
  for (const slot of Object.keys(trial.data.eq).concat(["weapon", "armor", "amulet"]).filter((x, i, a) => a.indexOf(x) === i) as Slot[]) {
    const worn = trial.data.eq[slot];
    let best = worn, bestPow = power(trial);
    for (const it of trial.data.inv.filter((i) => i.slot === slot)) {
      trial.data.eq[slot] = it;
      const pw = power(trial);
      if (pw > bestPow) {
        best = it;
        bestPow = pw;
      }
    }
    trial.data.eq[slot] = worn;
    if (best && best !== worn) {
      trial.data.eq[slot] = best;
      picks.push({ slot, item: best, old: worn });
    }
  }
  return picks;
}

/** Надеть лучшее сразу во все слоты. */
export function autoEquip(p: Player): { changed: { slot: Slot; item: Item; old?: Item }[]; before: number; after: number } {
  if (p.data.battle) throw new GameError("Во время боя не переодеться!");
  const before = power(p);
  const changed = bestGear(p);
  for (const c of changed) equip(p, c.item.id);
  return { changed, before, after: power(p) };
}

/**
 * Зелье вне боя. Без выбора - самое экономное: малое, если его хватает до полного здоровья (или большого нет),
 * иначе большое. В бою пьют кнопкой боя.
 */
export function drinkPotion(p: Player, want?: "small" | "big"): { kind: "small" | "big"; heal: number; hp: number; max: number } {
  const d = p.data;
  if (d.battle) throw new GameError("Вы в бою: пейте зелье кнопкой «🧪 Зелье» в бою.");
  const max = stats(p).maxHp;
  if (d.hp >= max) throw new GameError("Здоровье и так полное ❤");
  const mult = 1 + mods(p).potion;
  const healOf = (k: "small" | "big") => Math.round(max * (k === "big" ? BALANCE.potionBig.heal : BALANCE.potionSmall.heal) * mult);
  let kind: "small" | "big" | null;
  if (want) kind = d.potions[want] > 0 ? want : null;
  else if (d.potions.small > 0 && (healOf("small") >= max - d.hp || d.potions.big <= 0)) kind = "small";
  else kind = d.potions.big > 0 ? "big" : d.potions.small > 0 ? "small" : null;
  if (!kind) throw new GameError(want === "big" ? "Больших зелий нет. Купите в лавке или сварите у алхимика." : "Зелий нет. Купите в лавке или сварите у алхимика.");
  d.potions[kind]--;
  const before = d.hp;
  d.hp = Math.min(max, d.hp + healOf(kind));
  return { kind, heal: d.hp - before, hp: d.hp, max };
}

export function sellItem(p: Player, itemId: number): { item: Item; price: number } {
  const idx = p.data.inv.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new GameError("Такого предмета нет в сумке.");
  const it = p.data.inv[idx];
  const price = sellPrice(it);
  p.data.inv.splice(idx, 1);
  p.gold += price;
  return { item: it, price };
}

export function sellJunk(p: Player): { count: number; gold: number } {
  // Продаёт всё, что хуже надетого в том же слоте и ниже редкого качества.
  let count = 0, gold = 0;
  p.data.inv = p.data.inv.filter((it) => {
    const worn = p.data.eq[it.slot];
    if (it.rarity <= 1 && worn && itemScore(it) <= itemScore(worn)) {
      const price = sellPrice(it);
      count++;
      gold += price;
      return false;
    }
    return true;
  });
  p.gold += gold;
  return { count, gold };
}

// ---------- бой ----------

/** Башня Испытаний как «земля»: враги из всех земель, уровень по герою. */
export const TRIAL_LOC: LocationDef = {
  id: TRIAL.id, name: TRIAL.name, emoji: TRIAL.emoji, tier: 1,
  about: "Волна за волной, каждая сильнее прошлой.",
  minLevel: 1, mobLevel: [1, BALANCE.maxLevel], mobs: LOCATIONS.flatMap((l) => l.mobs), boss: LOCATIONS[0].boss,
};

export function locationById(id: number): LocationDef {
  if (id === TRIAL.id) return TRIAL_LOC;
  const l = LOCATIONS.find((x) => x.id === id);
  if (!l) throw new GameError("Такой земли нет на карте.");
  return l;
}

/** Сколько обычных врагов этой земли герой уже победил (по бестиарию). */
export function landKills(p: Player, loc: LocationDef): number {
  return loc.mobs.reduce((n, m) => n + (p.data.bst?.[m.key] ?? 0), 0);
}

/** boss - босс земли по вызову; иначе обычный враг, изредка мини-босс (если canElite). */
export function spawnMob(loc: LocationDef, playerLevel: number, rng: Rng, boss = false, canElite = true): Mob {
  const roll = rng();
  const elite = !boss && canElite && roll < BALANCE.elite.chance;
  const M = boss ? BALANCE.boss : elite ? BALANCE.elite : { hp: 1, atk: 1, def: 1, lvl: 0 };
  const [lo, hi] = loc.mobLevel;
  const lvl = Math.max(lo, Math.min(hi, playerLevel + randInt(rng, -1, 1))) + M.lvl;
  const def = boss ? loc.boss : loc.mobs[randInt(rng, 0, loc.mobs.length - 1)];
  const hp = Math.round((34 + lvl * 21) * M.hp);
  return {
    key: def.key, name: def.name, emoji: def.emoji, lvl, boss, ...(elite ? { elite: true } : {}),
    hp, maxHp: hp,
    atk: Math.round((6 + lvl * 3.3) * M.atk),
    def: Math.round((2 + lvl * 1.5) * M.def),
  };
}

/** Можно ли вызвать босса земли (побед над обычными врагами хватает). */
export function bossReady(p: Player, loc: LocationDef): boolean {
  return landKills(p, loc) >= BALANCE.bossAfter;
}

/**
 * Обычная сила героя его уровня: то же самое, но в лавочном снаряжении (обычное, без заточки).
 * Таланты, питомцы и пробуждение остаются - усиление врага зависит только от снаряжения.
 */
export function refPower(p: Player): number {
  const fake: Player = { ...p, data: { ...p.data, eq: {} } };
  const mid = () => 0.5;
  const tier = tierForLevel(p.level);
  let id = 0;
  for (const slot of ["weapon", "armor", "amulet"] as Slot[]) {
    const it = makeItem({ ...fake, data: { ...fake.data, nextItemId: id++ } }, mid, slot, p.level, tier, 0);
    fake.data.eq[slot] = it;
  }
  return power(fake);
}

/** Во сколько раз усилить врага под героя (1 - обычный враг). */
export function mobScale(p: Player): number {
  const k = Math.pow(power(p) / Math.max(1, refPower(p)), SCALE.exp);
  return Math.round(Math.max(1, Math.min(SCALE.max, k)) * 100) / 100;
}

/** Усиливает врага: здоровье, атака и защита растут в k раз. */
export function scaleMob(mob: Mob, k: number): Mob {
  if (k <= 1) return mob;
  mob.hp = mob.maxHp = Math.round(mob.maxHp * k);
  mob.atk = Math.round(mob.atk * k);
  mob.def = Math.round(mob.def * k);
  mob.pw = k;
  return mob;
}

/** Множитель награды за усиленного врага. */
export function scaleReward(k: number | undefined): number {
  return k && k > 1 ? 1 + (k - 1) * SCALE.reward : 1;
}

/** boss - вызов босса земли (по кнопке, когда герой готов). */
export function startBattle(p: Player, locId: number, rng: Rng, boss = false): Battle {
  const d = p.data;
  if (d.battle) throw new GameError("Вы уже в бою!");
  if (locId === TRIAL.id) throw new GameError("В башню входят через «Испытание».");
  const loc = locationById(locId);
  if (p.level < loc.minLevel) throw new GameError(`Эта земля открывается с ${loc.minLevel} уровня.`);
  if (boss && !bossReady(p, loc)) {
    throw new GameError(`${loc.boss.emoji} ${loc.boss.name} примет вызов после ${BALANCE.bossAfter} побед в этой земле: пока ${landKills(p, loc)}/${BALANCE.bossAfter}.`);
  }
  if (d.energy < BALANCE.fightEnergy) throw new GameError("Нет сил для вылазки - отдохните или выпейте эликсир энергии.");
  const max = stats(p).maxHp;
  if (d.hp < max * 0.15) throw new GameError("Вы едва стоите на ногах. Подлечитесь зельем или отдохните.");
  d.energy -= BALANCE.fightEnergy; // отсчёт восстановления уже выставил tick()
  const mob = scaleMob(spawnMob(loc, p.level, rng, boss, landKills(p, loc) >= BALANCE.elite.after), mobScale(p));
  d.battle = {
    loc: locId, mob, turn: 1, cd: 0, stun: false,
    log: [
      mob.boss
        ? `‼ Вы бросаете вызов: БОСС ${mob.emoji} ${mob.name}!`
        : mob.elite ? `💢 Дорогу преграждает мини-босс - ${mob.emoji} ${mob.name}!` : `На пути - ${mob.emoji} ${mob.name}.`,
    ],
  };
  return d.battle;
}

/** Сколько зелий можно выпить в этом бою (в Башне - за волну). */
export function potionLimit(b: Battle): number {
  const l = BALANCE.potionLimit;
  return b.tw ? l.trialWave : b.mob.boss ? l.boss : b.mob.elite ? l.elite : l.mob;
}

export type BattleAction = "hit" | "skill" | "potion" | "flee" | "leave";

export interface Rewards {
  xp: number; gold: number; item?: Item; itemLost?: boolean; gems: number; levelUps: number;
  /** первая победа над этим боссом земли (открыта глава летописи) */
  firstBoss?: string;
  /** выпал питомец */
  pet?: string;
}

export interface TrialResult {
  /** пройдено волн, начислено (с учётом гибели), новый рекорд */
  waves: number; xp: number; gold: number; gems: number; levelUps: number; best: boolean; died: boolean;
}

export interface TurnResult {
  lines: string[];
  end?: "win" | "lose" | "fled";
  rewards?: Rewards;
  goldLost?: number;
  trial?: TrialResult;
}

export function hitDamage(atk: number, def: number, rng: Rng, mult = 1, pierce = false): number {
  const raw = atk * mult * (0.85 + rng() * 0.3);
  const armor = pierce ? 0 : def * 0.5;
  return Math.max(1, Math.round(raw - armor));
}

export interface SkillOut { dmg: number; heal: number; stun?: boolean; weak?: boolean; text: string }

/** Умение класса - общее для походов и дуэлей. */
export function useSkill(cls: ClassId, s: Stats, foeDef: number, hp: number, rng: Rng): SkillOut {
  const name = CLASSES[cls].skill.name;
  switch (cls) {
    case "warrior": {
      const dmg = hitDamage(s.atk, foeDef, rng, 2.2);
      return { dmg, heal: 0, stun: true, text: `💥 ${name}: −${dmg}, враг оглушён!` };
    }
    case "mage": {
      const dmg = hitDamage(s.atk, foeDef, rng, 2.6, true);
      return { dmg, heal: 0, text: `☄ ${name}: −${dmg}` };
    }
    case "paladin": {
      const dmg = hitDamage(s.atk, foeDef, rng, 1.7);
      const heal = Math.round(s.maxHp * 0.25);
      return { dmg, heal, text: `✨ ${name}: −${dmg}, +${heal} ❤` };
    }
    case "rogue": {
      const dmg = hitDamage(s.atk, foeDef, rng, 2.5);
      return { dmg, heal: 0, text: `🌑 ${name}: КРИТ −${dmg}‼` };
    }
    case "necro": {
      const dmg = hitDamage(s.atk, foeDef, rng, 2.1);
      const heal = Math.round(dmg * 0.75);
      return { dmg, heal, text: `🩸 ${name}: −${dmg}, +${heal} ❤` };
    }
    case "druid": {
      const dmg = hitDamage(s.atk, foeDef, rng, 1.9);
      return { dmg, heal: 0, weak: true, text: `🌪 ${name}: −${dmg}, враг опутан корнями!` };
    }
    case "berserk": {
      const lost = 1 - Math.max(0, hp) / s.maxHp;
      const dmg = hitDamage(s.atk, foeDef, rng, 1.8 + 1.6 * lost);
      return { dmg, heal: 0, text: `🪓 ${name}: −${dmg}${lost > 0.5 ? " - в глазах кровь!" : ""}` };
    }
    default: {
      let dmg = 0;
      const parts: string[] = [];
      for (let i = 0; i < 2; i++) {
        const crit = rng() * 100 < s.crit * 1.5;
        const d = hitDamage(s.atk, foeDef, rng, 1.1 * (crit ? 2 : 1));
        dmg += d;
        parts.push(crit ? `${d}‼` : `${d}`);
      }
      return { dmg, heal: 0, text: `🏹 ${name}: −${parts.join(" и −")}` };
    }
  }
}

export function skillCooldown(p: Player): number {
  return Math.max(1, CLASSES[p.cls].skill.cooldown - mods(p).cd);
}

export function battleTurn(p: Player, action: BattleAction, rng: Rng, bonus = 0): TurnResult {
  const d = p.data;
  const b = d.battle;
  if (!b) throw new GameError("Бой уже закончен.");
  const s = stats(p);
  const c = CLASSES[p.cls];
  const mob = b.mob;
  const lines: string[] = [];

  // ход героя
  if (action === "leave") {
    if (!b.tw) throw new GameError("Это не Испытание.");
    const tr = trialFinish(p, false);
    return { lines: [`🏁 Вы покидаете башню после ${tr.waves} ${wavesWord(tr.waves)}.`], end: "fled", trial: tr };
  }
  if (action === "flee") {
    if (b.tw) throw new GameError("Из башни не сбежать: заберите копилку кнопкой «Забрать».");
    if (mob.boss) {
      // от босса земли отступают всегда: он ждёт, пока герой подготовится
      d.battle = null;
      return { lines: [`🚪 Вы отступаете. ${mob.emoji} ${mob.name} подождёт, пока вы будете готовы.`], end: "fled" };
    } else if (rng() < BALANCE.fleeChance) {
      d.battle = null;
      return { lines: ["🏃 Вы скрылись в тенях."], end: "fled" };
    } else {
      lines.push("🏃 Сбежать не вышло!");
    }
  } else if (action === "potion") {
    const lim = potionLimit(b);
    if ((b.pu ?? 0) >= lim) {
      throw new GameError(`В этом ${b.tw ? "раунде башни" : "бою"} больше нельзя: лимит ${lim} ${lim === 1 ? "зелье" : lim < 5 ? "зелья" : "зелий"}.`);
    }
    const kind = d.potions.big > 0 && d.hp < s.maxHp * 0.4 ? "big" : d.potions.small > 0 ? "small" : d.potions.big > 0 ? "big" : null;
    if (!kind) throw new GameError("Зелья кончились! Загляните к алхимику.");
    d.potions[kind]--;
    b.pu = (b.pu ?? 0) + 1;
    const heal = Math.round(s.maxHp * (kind === "big" ? BALANCE.potionBig.heal : BALANCE.potionSmall.heal) * (1 + mods(p).potion));
    d.hp = Math.min(s.maxHp, d.hp + heal);
    lines.push(`🧪 ${kind === "big" ? "Большое зелье" : "Зелье"}: +${heal} ❤`);
  } else if (action === "skill") {
    if (b.cd > 0) throw new GameError(`«${c.skill.name}» будет готово через ${b.cd} ход.`);
    b.cd = skillCooldown(p);
    const k = skillOut(p, s, mob.def, d.hp, rng);
    mob.hp -= k.dmg;
    if (k.heal) d.hp = Math.min(s.maxHp, d.hp + k.heal);
    if (k.stun) b.stun = true;
    if (k.weak) b.weak = true;
    lines.push(k.text);
  } else {
    const crit = rng() * 100 < s.crit;
    const dmg = hitDamage(s.atk, mob.def, rng, crit ? 1.8 : 1);
    mob.hp -= dmg;
    lines.push(crit ? `⚡ КРИТ! Удар: −${dmg}` : `🗡 Удар: −${dmg}`);
  }
  if (action !== "skill" && b.cd > 0) b.cd--;

  // победа
  if (mob.hp <= 0 && b.tw) {
    lines.push(`🏆 ${mob.emoji} ${mob.name} повержен!`);
    return { lines: [...lines, ...trialNextWave(p, rng, bonus)] };
  }
  if (mob.hp <= 0) {
    mob.hp = 0;
    const rewards = winRewards(p, rng, bonus);
    lines.push(`🏆 ${mob.emoji} ${mob.name} повержен!`);
    d.battle = null;
    return { lines, end: "win", rewards };
  }

  // ход монстра
  if (b.stun) {
    b.stun = false;
    lines.push(`💫 ${mob.name} оглушён и пропускает ход.`);
  } else if (rng() * 100 < s.dodge) {
    lines.push(`💨 Вы увернулись от атаки!`);
  } else {
    const crit = rng() < (mob.boss ? 0.15 : 0.08);
    const weak = b.weak ? 0.5 : 1;
    b.weak = false;
    const dmg = hitDamage(mob.atk * weak, s.def, rng, crit ? 1.6 : 1);
    d.hp -= dmg;
    lines.push(crit ? `🩸 ${mob.name} бьёт наотмашь: −${dmg}` : `${mob.emoji} ${mob.name} атакует: −${dmg}`);
  }

  if (d.hp <= 0 && b.tw) {
    d.hp = 1;
    d.deaths++;
    const tr = trialFinish(p, true);
    lines.push(`☠ Вы пали на ${tr.waves + 1}-й волне. Из копилки уцелела половина.`);
    return { lines, end: "lose", trial: tr };
  }
  if (d.hp <= 0) {
    d.hp = 1;
    const lost = Math.floor(p.gold * BALANCE.deathGoldLoss);
    p.gold -= lost;
    d.deaths++;
    d.battle = null;
    lines.push(`☠ Вы пали в бою.${lost ? ` Мародёры унесли ${lost} 🪙` : ""}`);
    return { lines, end: "lose", goldLost: lost };
  }

  b.turn++;
  b.log = [...b.log, ...lines].slice(-6);
  return { lines };
}

function winRewards(p: Player, rng: Rng, bonus: number): Rewards {
  const b = p.data.battle!;
  const mob = b.mob;
  const loc = locationById(b.loc);
  const k = (mob.boss ? BALANCE.boss.reward : mob.elite ? BALANCE.elite.reward : 1) * scaleReward(mob.pw);
  const md = mods(p);
  const xp = Math.round((12 + mob.lvl * 7) * k * (1 + bonus + md.xp));
  const gold = Math.round((6 + mob.lvl * 4.5) * k * (0.75 + rng() * 0.5) * (1 + bonus + md.gold));
  p.gold += gold;
  p.data.wins++;
  bump(p, "kills");
  p.data.bst = { ...(p.data.bst ?? {}), [mob.key]: (p.data.bst?.[mob.key] ?? 0) + 1 };
  let gems = 0;
  if (mob.boss && rng() < BALANCE.gemFromBossChance) gems = 1;
  p.gems += gems;
  const r: Rewards = { xp, gold, gems, levelUps: 0 };
  if (mob.boss) {
    bump(p, "bosses");
    p.data.bk ??= {};
    const was = p.data.bk[mob.key] ?? 0;
    p.data.bk[mob.key] = was + 1;
    if (was === 0) r.firstBoss = mob.key;
    const pet = BOSS_PET[mob.key];
    if (pet && !(p.data.pets ?? []).includes(pet) && rng() < PET_DROP_CHANCE) {
      p.data.pets = [...(p.data.pets ?? []), pet];
      p.data.pet ??= pet;
      r.pet = pet;
    }
  }
  if (mob.boss || mob.elite || rng() < BALANCE.lootChance) {
    const slots: Slot[] = ["weapon", "armor", "amulet"];
    const slot = slots[randInt(rng, 0, 2)];
    const item = makeItem(p, rng, slot, mob.lvl, loc.tier, rollRarity(rng, mob.boss ? 2 : mob.elite ? 1 : 0));
    if (addToInventory(p, item)) r.item = item;
    else {
      r.item = item;
      r.itemLost = true;
    }
  }
  r.levelUps = addXp(p, xp);
  return r;
}

// ---------- Испытание ----------

function wavesWord(n: number): string {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? "волны" : "волн";
}

/** Враг волны w: уровень героя (+1 за каждые 5 волн), сила растёт с каждой волной. */
export function trialMob(p: Player, w: number, rng: Rng): Mob {
  const boss = w % TRIAL.bossEvery === 0;
  const lands = LOCATIONS.filter((l) => p.level >= l.minLevel);
  const land = lands[randInt(rng, 0, lands.length - 1)];
  const def = boss ? land.boss : land.mobs[randInt(rng, 0, land.mobs.length - 1)];
  const lvl = p.level + Math.floor((w - 1) / 5);
  // боссы башни мягче походных: волна за волной без отдыха
  const hp = Math.round((34 + lvl * 21) * (boss ? TRIAL.bossHp : 1));
  const mob: Mob = {
    key: def.key, name: def.name, emoji: def.emoji, lvl, boss, hp, maxHp: hp,
    atk: Math.round((6 + lvl * 3.3) * (boss ? TRIAL.bossAtk : 1)),
    def: Math.round((2 + lvl * 1.5) * (boss ? 1.1 : 1)),
  };
  return scaleMob(mob, Math.round(mobScale(p) * (1 + TRIAL.growth * (w - 1)) * 100) / 100);
}

/** Награда за волну (идёт в копилку). */
export function trialWaveReward(p: Player, mob: Mob, w: number, bonus = 0): { xp: number; gold: number } {
  const md = mods(p);
  const k = (TRIAL.rewardBase + TRIAL.rewardGrowth * (w - 1)) * (mob.boss ? 2 : 1);
  return {
    xp: Math.round((12 + mob.lvl * 7) * k * (1 + bonus + md.xp)),
    gold: Math.round((6 + mob.lvl * 4.5) * k * (1 + bonus + md.gold)),
  };
}

/** Начало Испытания (проверки попыток и энергии - снаружи). Здоровье восполняется. */
export function trialBegin(p: Player, rng: Rng): Battle {
  const d = p.data;
  if (d.battle) throw new GameError("Вы уже в бою!");
  d.hp = stats(p).maxHp;
  const mob = trialMob(p, 1, rng);
  d.battle = {
    loc: TRIAL.id, mob, turn: 1, cd: 0, stun: false, tw: 1, tb: { xp: 0, gold: 0 },
    log: [`🗼 Волна 1: ${mob.emoji} ${mob.name}.`],
  };
  return d.battle;
}

function trialNextWave(p: Player, rng: Rng, bonus: number): string[] {
  const b = p.data.battle!;
  const w = b.tw!;
  const r = trialWaveReward(p, b.mob, w, bonus);
  b.tb = { xp: (b.tb?.xp ?? 0) + r.xp, gold: (b.tb?.gold ?? 0) + r.gold };
  bump(p, "kills");
  p.data.wins++;
  if (b.mob.boss) bump(p, "bosses");
  const s = stats(p);
  const heal = Math.min(s.maxHp - p.data.hp, Math.round(s.maxHp * TRIAL.heal));
  p.data.hp += heal;
  b.tw = w + 1;
  b.mob = trialMob(p, w + 1, rng);
  b.stun = false;
  b.weak = false;
  b.pu = 0;
  b.turn++;
  const lines = [
    `✅ Волна ${w} пройдена: +${r.xp} ✨ +${r.gold} 🪙 в копилку`,
    ...(heal > 0 ? [`💚 Передышка: +${heal} ❤`] : []),
    `${b.mob.boss ? "👑 " : ""}🗼 Волна ${w + 1}: ${b.mob.emoji} ${b.mob.name}`,
  ];
  b.log = [...b.log, ...lines].slice(-6);
  return lines;
}

/** Конец Испытания: выдать копилку (при гибели - часть), кристаллы за волны, рекорд. */
export function trialFinish(p: Player, died: boolean): TrialResult {
  const b = p.data.battle!;
  const waves = (b.tw ?? 1) - 1;
  const keep = died ? TRIAL.loseKeep : 1;
  const xp = Math.round((b.tb?.xp ?? 0) * keep);
  const gold = Math.round((b.tb?.gold ?? 0) * keep);
  const gems = Math.floor(waves / TRIAL.gemsEvery);
  p.gold += gold;
  p.gems += gems;
  const best = waves > (p.data.trB ?? 0);
  if (best) p.data.trB = waves;
  p.data.battle = null;
  const levelUps = addXp(p, xp);
  return { waves, xp, gold, gems, levelUps, best, died };
}

// ---------- лавка, алхимия, кузница ----------

export function buyPotion(p: Player, kind: "small" | "big", qty: number): number {
  const price = (kind === "big" ? BALANCE.potionBig.price : BALANCE.potionSmall.price) * qty;
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${price} 🪙`);
  p.gold -= price;
  p.data.potions[kind] += qty;
  return price;
}

export function craftPotion(p: Player, kind: "small" | "big"): void {
  const cfg = kind === "big" ? BALANCE.potionBig : BALANCE.potionSmall;
  if (p.data.mats.herb < cfg.herbs) throw new GameError(`Нужно ${cfg.herbs} 🌿 трав (есть ${p.data.mats.herb}).`);
  if (p.gold < cfg.craftGold) throw new GameError(`Нужно ${cfg.craftGold} 🪙 за работу алхимика.`);
  p.data.mats.herb -= cfg.herbs;
  p.gold -= cfg.craftGold;
  p.data.potions[kind]++;
  bump(p, "craft");
}

export function shopGearPrice(level: number): number {
  return 40 + level * SHOP_GEAR_PRICE_PER_LEVEL;
}

export function buyGear(p: Player, slot: Slot, rng: Rng): Item {
  const price = shopGearPrice(p.level);
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${price} 🪙`);
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  p.gold -= price;
  const it = makeItem(p, rng, slot, p.level, tierForLevel(p.level), 0);
  p.data.inv.push(it);
  return it;
}

export function forgeCost(it: Item): { ore: number; gold: number; chance: number } {
  const n = it.up + 1;
  return {
    ore: 4 * n + it.tier * 2,
    gold: Math.round(25 * n * it.tier * (1 + it.rarity * 0.3)),
    chance: n <= 4 ? 1 : [0.75, 0.6, 0.45, 0.35, 0.25, 0.2][n - 5] ?? 0.2,
  };
}

export function forge(p: Player, slot: Slot, rng: Rng): { ok: boolean; item: Item } {
  const it = p.data.eq[slot];
  if (!it) throw new GameError("В этом слоте ничего не надето.");
  if (it.up >= BALANCE.forgeMax) throw new GameError(`Предмет уже заточен до +${BALANCE.forgeMax}.`);
  const c = forgeCost(it);
  if (p.data.mats.ore < c.ore) throw new GameError(`Нужно ${c.ore} ⛏ руды (есть ${p.data.mats.ore}).`);
  if (p.gold < c.gold) throw new GameError(`Нужно ${c.gold} 🪙 кузнецу.`);
  p.data.mats.ore -= c.ore;
  p.gold -= c.gold;
  const ok = rng() < c.chance;
  if (ok) it.up++;
  bump(p, "forge");
  if (ok) bump(p, "forgeOk");
  return { ok, item: it };
}

export function gearCraftCost(p: Player): { ore: number; gold: number; tier: number } {
  const tier = tierForLevel(p.level);
  return { ore: GEAR_CRAFT.ore(tier), gold: shopGearPrice(p.level) * GEAR_CRAFT.goldMult, tier };
}

/** Выковать вещь из руды: качество не ниже необычного. */
export function craftGear(p: Player, slot: Slot, rng: Rng): Item {
  const c = gearCraftCost(p);
  if (p.data.mats.ore < c.ore) throw new GameError(`Нужно ${c.ore} ⛏ руды (есть ${p.data.mats.ore}).`);
  if (p.gold < c.gold) throw new GameError(`Нужно ${c.gold} 🪙 кузнецу.`);
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  p.data.mats.ore -= c.ore;
  p.gold -= c.gold;
  const it = makeItem(p, rng, slot, p.level, c.tier, rollRarity(rng, 1));
  addToInventory(p, it);
  bump(p, "gearCraft");
  return it;
}

// ---------- промыслы ----------

export function startGather(p: Player, kind: GatherKind, hoursIdx: number, now: number): void {
  if (p.data.gather) throw new GameError("Вы уже на промысле - заберите добычу.");
  const h = GATHER_HOURS[hoursIdx];
  if (h === undefined) throw new GameError("Неверный срок.");
  p.data.gather = { kind, start: now, end: now + h * 60 * MIN };
}

export function gatherYield(p: Player, kind: GatherKind, hours: number): number {
  return Math.max(1, Math.round(GATHER[kind].perHour * hours * (1 + p.level * 0.04)));
}

export function claimGather(p: Player, now: number): { kind: GatherKind; amount: number; xp: number; levelUps: number } {
  const g = p.data.gather;
  if (!g) throw new GameError("Вы не на промысле.");
  if (now < g.end) {
    const left = Math.ceil((g.end - now) / MIN);
    throw new GameError(`Ещё ${left} мин. до конца промысла.`);
  }
  const hours = (g.end - g.start) / (60 * MIN);
  const amount = gatherYield(p, g.kind, hours);
  p.data.mats[g.kind] += amount;
  p.data.gather = null;
  bump(p, "gather");
  const xp = Math.round(hours * (8 + p.level * 2));
  const levelUps = addXp(p, xp);
  return { kind: g.kind, amount, xp, levelUps };
}

// ---------- ежедневная награда ----------

export function claimDaily(p: Player, now: number): { gold: number; gems: number; streak: number; energy: boolean } {
  const d = p.data.daily ?? { last: 0, streak: 0 };
  const DAY = 24 * 60 * MIN;
  if (now - d.last < 20 * 60 * MIN) {
    const left = Math.ceil((d.last + 20 * 60 * MIN - now) / (60 * MIN));
    throw new GameError(`Летописец уже вручил дар. Приходите через ~${left} ч.`);
  }
  const streak = now - d.last < 2 * DAY ? Math.min(d.streak + 1, 7) : 1;
  const gold = 40 * streak + p.level * 15;
  const gems = streak === 7 ? 3 : 0;
  p.gold += gold;
  p.gems += gems;
  const energy = streak === 7;
  if (energy) p.data.energy = BALANCE.energyMax;
  p.data.daily = { last: now, streak: streak === 7 ? 0 : streak };
  return { gold, gems, streak, energy };
}

export function refillEnergy(p: Player, now: number): void {
  if (p.data.energy >= BALANCE.energyMax) throw new GameError("Энергия и так полная.");
  if (p.gems < BALANCE.energyRefillGems) throw new GameError(`Нужно ${BALANCE.energyRefillGems} 💎`);
  p.gems -= BALANCE.energyRefillGems;
  p.data.energy = BALANCE.energyMax;
  p.data.enTs = now;
}

// ---------- таверна ----------

export function dice(p: Player, stake: number, rng: Rng): { me: [number, number]; foe: [number, number]; delta: number } {
  if (!Number.isInteger(stake) || stake < BALANCE.diceMin) throw new GameError(`Ставка - от ${BALANCE.diceMin} 🪙`);
  if (stake > BALANCE.diceMax && !free(p)) throw new GameError(`Ставка - не больше ${BALANCE.diceMax} 🪙`);
  if (p.gold < stake) throw new GameError("Столько золота у вас нет.");
  const me: [number, number] = [randInt(rng, 1, 6), randInt(rng, 1, 6)];
  const foe: [number, number] = [randInt(rng, 1, 6), randInt(rng, 1, 6)];
  const a = me[0] + me[1], b = foe[0] + foe[1];
  const delta = a > b ? stake : a < b ? -stake : 0;
  p.gold += delta;
  bump(p, "dice");
  if (delta > 0) bump(p, "diceWin");
  return { me, foe, delta };
}

// ---------- дуэль ----------

export function duelSim(a: Player, b: Player, rng: Rng): { winner: 0 | 1; log: string[] } {
  const P = [a, b];
  const st = [stats(a), stats(b)];
  const hp = [st[0].maxHp, st[1].maxHp];
  // умение готово не сразу: первый ход - обычный удар
  const cd = [1, 1];
  const weak = [false, false];
  const log: string[] = [];
  const say = (t: string) => { if (log.length < 40) log.push(t); };
  let turn = rng() < 0.5 ? 0 : 1;
  for (let round = 0; round < 80; round++) {
    const me = turn, foe = 1 - turn;
    turn = foe;
    const mult = weak[me] ? 0.5 : 1;
    weak[me] = false;
    if (rng() * 100 < st[foe].dodge) {
      say(`💨 ${P[foe].name} уклоняется`);
    } else if (cd[me] === 0) {
      cd[me] = skillCooldown(P[me]);
      const k = skillOut(P[me], { ...st[me], atk: st[me].atk * mult }, st[foe].def, hp[me], rng);
      hp[foe] -= k.dmg;
      if (k.heal) hp[me] = Math.min(st[me].maxHp, hp[me] + k.heal);
      // в дуэли оглушение не отнимает ход, а ослабляет следующий удар (иначе Воин слишком силён)
      if (k.stun || k.weak) weak[foe] = true;
      say(`${P[me].name} - ${k.text}`);
    } else {
      cd[me]--;
      const crit = rng() * 100 < st[me].crit;
      const dmg = hitDamage(st[me].atk * mult, st[foe].def, rng, crit ? 1.8 : 1);
      hp[foe] -= dmg;
      say(`${crit ? "⚡" : "🗡"} ${P[me].name}: −${dmg}`);
    }
    if (hp[foe] <= 0) return { winner: me as 0 | 1, log };
  }
  // затянулось - побеждает тот, у кого больше доля здоровья
  return { winner: hp[0] / st[0].maxHp >= hp[1] / st[1].maxHp ? 0 : 1, log };
}

export function guildBonus(level: number | null | undefined): number {
  if (!level || level < 2) return 0;
  return (level - 1) * BALANCE.guildBonusPerLevel;
}
