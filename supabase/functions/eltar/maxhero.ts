// Герой и хозяйство на пределе: для владельца игры (пульт, «прокачай игрока 1 до максимума»).
import { ACHIEVEMENTS, PETS, TALENT_TIERS } from "./meta.ts";
import { fair } from "./fest.ts";
import { AWAKEN, PASS } from "./meta2.ts";
import { BALANCE, GEAR, KINDS, LOCATIONS, NAMED_SETS, RARITIES, SLOTS, STAT_KEYS, TIER_WORDS } from "./content.ts";
import type { Kind, Slot, StatKey } from "./content.ts";
import { type Affix, type Item, kindsFor, makeItem, named, type Player, power, statBudget, stats } from "./engine.ts";
import { BIZ, D, FARM, JOBS, type Me, PROPS, RARE, TOOLS } from "./delo.ts";
import { FLOWERS } from "./garden.ts";
import { INN } from "./inn.ts";
import { LUXURY, BAG_UP } from "./economy.ts";
import { HOME, PAGES, PET, petNeed, REBIRTH, ROOM_KEYS, STAGES } from "./meta3.ts";
import { BREEDS, horseMax, STABLE, TACK_KEYS } from "./stable.ts";
import { FIND_PAGES, POSTCARDS } from "./finds.ts";
import { RANKS } from "./war.ts";
import { relicIds, RL } from "./shore.ts";

/** Запасы, которых хватит с головой. gems - целое число базы, поэтому без лишних нулей. */
export const RICH = { gold: 1_000_000_000, gems: 1_000_000, mats: 1_000_000, potions: 100_000, toys: 100_000, cash: 1_000_000_000 };
const YEAR = 365 * 86_400_000;
const UP = 15;

/** Лучшая вещь вида: верх разброса, самые сильные доп. свойства, полная заточка. */
function topItem(p: Player, slot: Slot, kind: Kind, set?: string): Item {
  const it = makeItem(p, () => 0.999999, slot, BALANCE.maxLevel, TIER_WORDS.length, RARITIES.length - 1, kind);
  delete it.st;
  it.name = `${KINDS[kind].name} ${TIER_WORDS[TIER_WORDS.length - 1]}`;
  if (set) named(it, set);
  it.up = Math.min(UP, BALANCE.forgeMax);
  const m = RARITIES[it.rarity].mult, v = (k: StatKey) => Math.max(1, Math.round(statBudget(k, it.ilvl) * GEAR.affixK[k] * m * 1.2));
  it.ax = [];
  for (let i = 0; i < (GEAR.affixes[it.rarity] ?? 0); i++) {
    let best: Affix | null = null, pow = -1;
    for (const k of STAT_KEYS) {
      if (it.ax.some((a) => a.k === k)) continue;
      const t: Player = { ...p, data: { ...p.data, eq: { ...p.data.eq, [slot]: { ...it, ax: [...it.ax, { k, v: v(k) }] } } } }, x = power(t);
      if (x > pow) [best, pow] = [{ k, v: v(k) }, x];
    }
    it.ax.push(best!);
  }
  return it;
}

/** Всё на предел: уровень, вещи, питомцы, дом, реликвии, запасы. Рекорды и рейтинги боёв не трогаем: их добывают руками. */
export function maxHero(p: Player, now: number): void {
  const d = p.data;
  p.level = BALANCE.maxLevel;
  p.xp = 0;
  p.gold = Math.max(p.gold, RICH.gold);
  p.gems = Math.max(p.gems, RICH.gems);
  d.rb = REBIRTH.max;
  d.sn = p.level;
  delete d.tut;
  delete d.clm;
  d.tal = TALENT_TIERS.map((t) => t.opts.find((o) => d.tal?.includes(o.id))?.id ?? t.opts[0].id);
  d.aw ??= AWAKEN[p.cls][0].id;
  d.pets = PETS.map((x) => x.id);
  d.pet ??= "drake";
  for (const id of d.pets) {
    (d.px ??= {})[id] = petNeed(PET.maxLevel);
    (d.pst ??= {})[id] = STAGES.length - 1;
    (d.psk ??= {})[id] = [PET.skillMax, PET.skillMax, PET.skillMax];
  }
  d.rl = { on: d.rl?.on ?? "seal", l: Object.fromEntries(relicIds.map((k) => [k, RL.max])) };
  d.sh = { ...(d.sh ?? {}), n: RICH.potions };
  d.home = { l: Object.fromEntries(ROOM_KEYS.map((r) => [r, HOME.max])), t: d.home?.t ?? now, tx: { f: now, e: now + 10 * YEAR } };
  const br = BREEDS[BREEDS.length - 1];
  d.hr = { ...(d.hr ?? {}), b: br.id, n: 0, t: now, fd: now + 10 * YEAR, on: 1, g: Object.fromEntries(TACK_KEYS.map((k) => [k, STABLE.tackMax])) };
  delete d.hr.hg;
  d.hr.n = horseMax(d);
  d.mats = { ore: RICH.mats, herb: RICH.mats, stone: RICH.potions };
  d.potions = { small: RICH.potions, big: RICH.potions };
  d.bagX = BAG_UP.length;
  const ev = fair(Date.now()).id;
  d.ev = { ...(d.ev?.id === ev ? d.ev : {}), id: ev, toys: Math.max(d.ev?.toys ?? 0, RICH.toys) };
  d.xt = [...new Set([...(d.xt ?? []), ...LUXURY.map((x) => x.t)])];
  d.ach = ACHIEVEMENTS.map((x) => x.id);
  if (d.fc) d.fc.p = Math.max(d.fc.p, RANKS[RANKS.length - 1].at);
  d.inn = { c: d.inn?.c ?? 0, t: d.inn?.t ?? now, n: d.inn?.n ?? 0, h: d.inn?.h, l: Math.max(d.inn?.l ?? 0, INN.max) };
  d.grd = { b: d.grd?.b ?? [], f: Object.fromEntries(FLOWERS.map((x) => [x.id, 999])), s: Object.fromEntries(FLOWERS.map((x) => [x.id, 1 as const])) };
  d.fnd = { c: Object.fromEntries(POSTCARDS.map(([k]) => [k, 1 as const])), r: { ...(d.fnd?.r ?? {}) } };
  for (const l of LOCATIONS) {
    for (const m of l.mobs) (d.bst ??= {})[m.key] = Math.max(d.bst[m.key] ?? 0, 1000);
    (d.bst ??= {})[l.boss.key] = Math.max(d.bst[l.boss.key] ?? 0, 100);
    (d.bk ??= {})[l.boss.key] = Math.max(d.bk[l.boss.key] ?? 0, 1);
  }
  d.col = { k: Object.keys(KINDS) as Kind[], s: Object.fromEntries(Object.keys(NAMED_SETS).map((s) => [s, [...SLOTS]])), g: PAGES.map((x) => x.id) };
  const pass = PASS[PASS.length - 1];
  d.don = { ...(d.don ?? {}), t: pass.t, until: now + 10 * YEAR };
  gear(p);
  d.hp = stats(p).maxHp;
  d.hpTs = now;
  d.energy = Math.max(d.energy, BALANCE.energyMax);
}

/** Лучший набор: комплект одной земли, поверх него именной или без него - что сильнее. Прежние вещи остаются в сумке. */
function gear(p: Player): void {
  const d = p.data, old = Object.values(d.eq).filter((x): x is Item => !!x);
  let best: Player["data"]["eq"] = {}, pow = -1;
  const id = d.nextItemId;
  for (const set of [undefined, ...Object.keys(NAMED_SETS)]) {
    const t: Player = { ...p, data: { ...d, eq: {} } };
    for (const slot of SLOTS) {
      const list = kindsFor(slot, p.cls).map((k) => topItem(t, slot, k, set));
      t.data.eq = { ...t.data.eq, [slot]: list.reduce((a, b) => (at(t, slot, b) > at(t, slot, a) ? b : a)) };
    }
    if (power(t) > pow) [best, pow] = [t.data.eq, power(t)];
  }
  if (power(p) >= pow) return; // уже надето не хуже
  d.nextItemId = id;
  for (const slot of SLOTS) best[slot]!.id = d.nextItemId++;
  d.inv.push(...old);
  d.eq = best;
}
const at = (p: Player, slot: Slot, it: Item): number => power({ ...p, data: { ...p.data, eq: { ...p.data.eq, [slot]: it } } });

/** «Своё дело» на пределе. */
export function maxPurse(m: Me, now: number): number {
  m.n = Math.max(m.n ?? 0, 1000);
  m.sk = Object.fromEntries(JOBS.map((x) => [x.k, 200]));
  m.f = Object.fromEntries(FARM.map((x) => [x.k, D.units]));
  m.ft ??= now;
  m.b = Object.fromEntries(BIZ.map((x) => [x.k, { s: D.stages, m: 1 as const }]));
  m.bt ??= now;
  m.pr = Object.fromEntries(PROPS.map((x) => [x.k, { ...(m.pr?.[x.k] ?? {}), w: 100, ...(x.up ? { l: x.up.length } : {}) }]));
  m.it = Object.fromEntries([...TOOLS, ...RARE].map((x) => [x.k, Math.max(m.it?.[x.k] ?? 0, 5)]));
  return RICH.cash;
}
