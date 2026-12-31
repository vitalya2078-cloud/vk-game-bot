// Правила мета-игры (чистые функции над игроком): задания дня, достижения, титулы,
// таланты, питомцы, сезонные очки, арена, напоминания.

import { CALM_DEALS, isCalm } from "./calm.ts";
import { debtOf, HOME_TAX, taxNeeded, tripsOf } from "./meta3.ts";
import { BALANCE, TRIAL } from "./content.ts";
import { isOpen } from "./levels.ts";
import { addXp, Battle, bump, counter, GameError, landsStudied, Player, Rng, stats, trialBegin } from "./engine.ts";
import { EXTRA_TITLES } from "./meta2.ts";
import {
  AchDef, ACHIEVEMENTS, ARENA, CounterKey, PETS, QUEST_COUNT, QUESTS, SEASON_POINTS, seasonName, seasonTheme, TALENT_RESET_GEMS,
  TALENT_TIERS,
} from "./meta.ts";

const HOUR = 3_600_000;
const MSK = 3 * HOUR;

/** Дата по Москве: «2026-12-19». */
export function mskDay(now: number): string {
  return new Date(now + MSK).toISOString().slice(0, 10);
}

/** Час по Москве (0..23). */
export function mskHour(now: number): number {
  return new Date(now + MSK).getUTCHours();
}

/** Номер сезона: год*12 + месяц (0..11) по Москве. */
export function seasonId(now: number): number {
  const d = new Date(now + MSK);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------------- задания дня ----------------

/** Выдаёт задания на сегодня (одинаковые при повторном вызове в тот же день). */
export function ensureQuests(p: Player, now: number): NonNullable<Player["data"]["q"]> {
  const day = mskDay(now);
  if (p.data.q?.day === day) return p.data.q;
  const calm = isCalm(p); // мирному герою - только мирные дела, и открыты они раньше
  const pool = QUESTS.filter((q) => (calm ? CALM_DEALS.has(q.counter) && (q.id !== "craft" || p.level >= 3) : p.level >= (q.minLevel ?? 1) && (!q.at || isOpen(p, q.at))));
  const picked: typeof pool = [];
  let seed = hash(`${day}:${p.id}`);
  const used = new Set<string>(), max = Math.min(QUEST_COUNT, new Set(pool.map((q) => q.counter)).size);
  while (picked.length < max) {
    seed = Math.imul(seed ^ (seed >>> 13), 1103515245) + 12345 >>> 0;
    const q = pool[seed % pool.length];
    // два задания на один счётчик не даём
    if (used.has(q.counter)) continue;
    used.add(q.counter);
    picked.push(q);
  }
  p.data.q = { day, list: picked.map((q) => ({ id: q.id, need: q.need(p.level), base: counter(p, q.counter), ...(q.counter === "kills" ? { ab: counter(p, "autoKills") } : {}) })) };
  return p.data.q;
}

export function questProgress(p: Player, q: { id: string; need: number; base: number; ab?: number }): number {
  const def = QUESTS.find((x) => x.id === q.id);
  if (!def) return 0;
  // победы автобоя засчитываются за половину
  const auto = def.counter === "kills" ? Math.floor((counter(p, "autoKills") - (q.ab ?? 0)) * BALANCE.autoLoot.questShare) : 0;
  return Math.max(0, Math.min(q.need, counter(p, def.counter) - q.base + auto));
}

export function questReward(level: number): { gold: number; xp: number } {
  return { gold: 60 + level * 20, xp: 30 + level * 14 };
}

/** Награда за одно дело дня: дел пять, а вместе они дают чуть больше прежних трёх. */
export function dealReward(level: number): { gold: number; xp: number } {
  const r = questReward(level);
  return { gold: Math.round(r.gold * 0.65), xp: Math.round(r.xp * 0.65) };
}

export const QUEST_BONUS_GEMS = 2;

export function claimQuest(p: Player, idx: number, now: number): { gold: number; xp: number; gems: number; levelUps: number; text: string } {
  const qs = ensureQuests(p, now);
  const q = qs.list[idx];
  if (!q) throw new GameError("Такого задания нет.");
  if (q.done) throw new GameError("Награда за это задание уже получена.");
  if (questProgress(p, q) < q.need) throw new GameError("Задание ещё не выполнено.");
  q.done = true;
  const r = dealReward(p.level);
  p.gold += r.gold;
  bump(p, "quests");
  let gems = 0;
  if (!qs.bonus && qs.list.every((x) => x.done)) {
    qs.bonus = true;
    gems = QUEST_BONUS_GEMS;
    p.gems += gems;
  }
  const levelUps = addXp(p, r.xp);
  return { ...r, gems, levelUps, text: QUESTS.find((x) => x.id === q.id)!.text(q.need) };
}

// ---------------- достижения ----------------

function maxForge(p: Player): number {
  let m = 0;
  for (const it of [...p.data.inv, ...Object.values(p.data.eq)]) if (it && it.up > m) m = it.up;
  return m;
}

const ACH_CHECK: Record<string, (p: Player) => boolean> = {
  k10: (p) => p.data.kills >= 10,
  k100: (p) => p.data.kills >= 100,
  k1000: (p) => p.data.kills >= 1000,
  k5000: (p) => p.data.kills >= 5000,
  b1: (p) => p.data.bosses >= 1,
  b25: (p) => p.data.bosses >= 25,
  treant: (p) => (p.data.bk?.treant ?? 0) > 0,
  chief: (p) => (p.data.bk?.chief ?? 0) > 0,
  fallen: (p) => (p.data.bk?.fallen ?? 0) > 0,
  wyvern: (p) => (p.data.bk?.wyvern ?? 0) > 0,
  lord: (p) => (p.data.bk?.lord ?? 0) > 0,
  l10: (p) => p.level >= 10,
  l25: (p) => p.level >= 25,
  l40: (p) => p.level >= 40,
  f10: (p) => maxForge(p) >= 10,
  leg: (p) => counter(p, "legend") > 0,
  pvp10: (p) => p.pvp >= 10,
  ar25: (p) => counter(p, "arenaWin") >= 25,
  q30: (p) => counter(p, "quests") >= 30,
  wb1: (p) => counter(p, "wbWin") > 0,
  wbk: (p) => counter(p, "wbKill") > 0,
  pet3: (p) => (p.data.pets?.length ?? 0) >= 3,
  d10: (p) => p.data.deaths >= 10,
  dice25: (p) => counter(p, "diceWin") >= 25,
  trade: (p) => counter(p, "market") > 0,
  dun1: (p) => counter(p, "dungeonWin") >= 1,
  dun10: (p) => counter(p, "dungeonWin") >= 10,
  tour1: (p) => counter(p, "tourWin") >= 1,
  best1: (p) => landsStudied(p) >= 1,
  aw: (p) => !!p.data.aw,
  gb1: (p) => counter(p, "gbossWin") >= 1,
  l100: (p) => p.level >= 100,
  l250: (p) => p.level >= 250,
  l500: (p) => p.level >= 500,
  l1000: (p) => p.level >= 1000,
  rimequeen: (p) => (p.data.bk?.rimequeen ?? 0) > 0,
  leviathan: (p) => (p.data.bk?.leviathan ?? 0) > 0,
  archon: (p) => (p.data.bk?.archon ?? 0) > 0,
  devourer_ages: (p) => (p.data.bk?.devourer_ages ?? 0) > 0,
  chaos: (p) => (p.data.bk?.chaos ?? 0) > 0,
  tr10: (p) => (p.data.trB ?? 0) >= 10,
  tr25: (p) => (p.data.trB ?? 0) >= 25,
  tr50: (p) => (p.data.trB ?? 0) >= 50,
  toy50: (p) => counter(p, "toys") >= 50,
};

/** Открывает новые достижения, начисляет кристаллы. */
export function checkAchievements(p: Player): AchDef[] {
  const have = new Set(p.data.ach ?? []);
  const fresh = ACHIEVEMENTS.filter((a) => !have.has(a.id) && ACH_CHECK[a.id]?.(p));
  if (!fresh.length) return [];
  p.data.ach = [...have, ...fresh.map((a) => a.id)];
  for (const a of fresh) p.gems += a.gems;
  return fresh;
}

// ---------------- титулы ----------------

export function seasonTitle(code: string): string | null {
  const m = code.match(/^([cpt]):(\d+)$/);
  if (!m) return null;
  const sid = Number(m[2]), n = seasonName(sid), th = seasonTheme(sid);
  if (th && m[1] !== "t") return `${m[1] === "c" ? th.first : th.next} ${Math.floor(sid / 12)}`;
  return m[1] === "c" ? `Чемпион сезона ${n}` : m[1] === "p" ? `Призёр сезона ${n}` : `Десятка сезона ${n}`;
}

/** Доступные титулы: [код, текст]. */
export function availableTitles(p: Player): [string, string][] {
  const out: [string, string][] = [];
  for (const code of p.data.st ?? []) {
    const t = seasonTitle(code);
    if (t) out.push([`s${code}`, t]);
  }
  for (const id of p.data.ach ?? []) {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a?.title) out.push([id, a.title]);
  }
  for (const x of p.data.xt ?? []) if (EXTRA_TITLES[x]) out.push([`x:${x}`, EXTRA_TITLES[x]]);
  return out;
}

export function titleOf(p: Player): string | null {
  const t = p.data.title;
  if (!t) return null;
  return availableTitles(p).find(([k]) => k === t)?.[1] ?? null;
}

export function setTitle(p: Player, code: string): string | null {
  if (code === "-") {
    delete p.data.title;
    return null;
  }
  const t = availableTitles(p).find(([k]) => k === code);
  if (!t) throw new GameError("Этот титул ещё не получен.");
  p.data.title = code;
  return t[1];
}

// ---------------- таланты ----------------

/** Ярус, в котором можно выбрать талант сейчас (или null). */
export function openTalentTier(p: Player): number | null {
  const tal = p.data.tal ?? [];
  for (let i = 0; i < TALENT_TIERS.length; i++) {
    const t = TALENT_TIERS[i];
    if (p.level < t.level) return null;
    if (!t.opts.some((o) => tal.includes(o.id))) return i;
  }
  return null;
}

export function chooseTalent(p: Player, id: string): string {
  const i = openTalentTier(p);
  if (i === null) throw new GameError("Сейчас нечего выбирать: следующий талант откроется позже.");
  const o = TALENT_TIERS[i].opts.find((x) => x.id === id);
  if (!o) throw new GameError("Этот талант из другого яруса.");
  p.data.tal = [...(p.data.tal ?? []), o.id];
  const max = stats(p).maxHp;
  if (p.data.hp > max) p.data.hp = max;
  return o.name;
}

export function resetTalents(p: Player): void {
  if (!(p.data.tal?.length)) throw new GameError("Таланты ещё не выбраны.");
  if (p.gems < TALENT_RESET_GEMS) throw new GameError(`Сброс стоит ${TALENT_RESET_GEMS} 💎`);
  p.gems -= TALENT_RESET_GEMS;
  p.data.tal = [];
  const max = stats(p).maxHp;
  if (p.data.hp > max) p.data.hp = max;
}

// ---------------- питомцы ----------------

export function selectPet(p: Player, id: string): string {
  if (id === "-") {
    delete p.data.pet;
    return "";
  }
  if (!(p.data.pets ?? []).includes(id)) throw new GameError("Этого питомца у вас нет.");
  p.data.pet = id;
  const max = stats(p).maxHp;
  if (p.data.hp > max) p.data.hp = max;
  return PETS.find((x) => x.id === id)!.name;
}

export function givePet(p: Player, id: string): boolean {
  if ((p.data.pets ?? []).includes(id)) return false;
  p.data.pets = [...(p.data.pets ?? []), id];
  p.data.pet ??= id;
  return true;
}

// ---------------- Испытание ----------------

/** Сколько попыток Испытания осталось сегодня. */
export function trialLeft(p: Player, now: number): number {
  if (p.data.nl) return 99;
  const day = mskDay(now);
  return Math.max(0, TRIAL.perDay - (p.data.trD?.d === day ? p.data.trD.n : 0));
}

/** Войти в башню: попытка дня и энергия. */
export function trialStart(p: Player, rng: Rng, now: number): Battle {
  if (p.data.battle) throw new GameError("Сначала закончите текущий бой.");
  if (trialLeft(p, now) <= 0) throw new GameError("Попытки Испытания на сегодня закончились. Новые - после полуночи по Москве.");
  if (p.data.energy < TRIAL.energy) throw new GameError(`Для Испытания нужно ${TRIAL.energy} ⚡.`);
  p.data.energy -= TRIAL.energy;
  const day = mskDay(now);
  p.data.trD = { d: day, n: (p.data.trD?.d === day ? p.data.trD.n : 0) + 1 };
  bump(p, "trial");
  return trialBegin(p, rng);
}

// ---------------- арена ----------------

export function arenaRating(p: Player): number {
  return p.data.ar ?? ARENA.start;
}

export function arenaLeft(p: Player, now: number): number {
  const day = mskDay(now);
  if (p.data.nl) return 99;
  return ARENA.perDay - (p.data.arD?.day === day ? p.data.arD.n : 0);
}

export function arenaUse(p: Player, now: number): void {
  if (p.level < ARENA.minLevel) throw new GameError(`Арена открывается с ${ARENA.minLevel} уровня.`);
  const day = mskDay(now);
  const n = p.data.arD?.day === day ? p.data.arD.n : 0;
  if (n >= ARENA.perDay && !p.data.nl) throw new GameError("Попытки арены на сегодня закончились. Новые - после полуночи по Москве.");
  p.data.arD = { day, n: n + 1 };
}

/** Изменение рейтинга по Эло для победителя (проигравшему - с минусом). */
export function eloDelta(winner: number, loser: number): number {
  const expected = 1 / (1 + Math.pow(10, (loser - winner) / 400));
  return Math.max(1, Math.round(ARENA.k * (1 - expected)));
}

export function arenaReward(level: number): number {
  return 20 + level * 6;
}

// ---------------- после каждого изменения героя ----------------

export type Snapshot = Partial<Record<CounterKey, number>>;

export function snapshot(p: Player): Snapshot {
  const s: Snapshot = {};
  for (const k of Object.keys(SEASON_POINTS) as CounterKey[]) s[k] = counter(p, k);
  return s;
}

/**
 * Вызывается внутри mutate после действия: сезонные очки, достижения, отметка о приглашении.
 * Чистая функция над p (может повториться при гонке).
 */
export function afterAction(p: Player, before: Snapshot, now: number): { ach: AchDef[]; refTrigger: boolean; pts: number } {
  const sid = seasonId(now);
  if (p.data.sid !== sid) {
    // сезон закрывается по расписанию чуть позже полуночи: прежние очки храним до подсчёта
    if (p.data.sid && p.data.sp) p.data.sl = { i: p.data.sid, n: p.data.sp };
    p.data.sid = sid;
    p.data.sp = 0;
  }
  let pts = 0;
  for (const [k, w] of Object.entries(SEASON_POINTS) as [CounterKey, number][]) {
    pts += Math.max(0, counter(p, k) - (before[k] ?? 0)) * w;
  }
  if (pts) p.data.sp = (p.data.sp ?? 0) + pts;
  const ach = checkAchievements(p);
  let refTrigger = false;
  if (p.level >= 5 && !p.data.refC) {
    p.data.refC = true;
    refTrigger = true;
  }
  delete p.data.nb; // игрок пишет боту - значит, ему снова можно писать
  return { ach, refTrigger, pts };
}

// ---------------- напоминания ----------------

/** Когда вернулся последний из дошедших питомцев (0 - никто). */
const tripBack = (d: Player["data"], now: number) => Math.max(0, ...tripsOf(d).filter((t) => now >= t.e).map((t) => t.e));

const TAX_WEEK = HOME_TAX.days * 24 * HOUR;
/** Время последнего предупреждения о налоге: за сутки до запустения и за сутки до печати (0 - рано или уже поздно). */
function taxStep(p: Player, now: number): number {
  const x = debtOf(p.data, now);
  if (x === undefined || !taxNeeded(p.data, p.level)) return 0;
  return [2, 1].map((n) => x + n * TAX_WEEK).find((t) => now >= t - 24 * HOUR && now < t) ?? 0;
}

export type NoticeKind = "energy" | "gather" | "home" | "tax" | "trip" | "daily";

/** Какие напоминания пора отправить (по сохранённым данным, без tick). */
export function dueNotices(p: Player, now: number): NoticeKind[] {
  const d = p.data;
  if (d.noN || d.nb || p.banned) return [];
  const out: NoticeKind[] = [];
  const step = BALANCE.energyRegenMin * 60_000;
  // энергия: только если тратили заметно (иначе спам), и время полного восстановления прошло
  if (d.energy <= BALANCE.energyMax - 10) {
    const fullAt = d.enTs + (BALANCE.energyMax - d.energy) * step;
    if (now >= fullAt && (d.nt?.en ?? 0) < fullAt) out.push("energy");
  }
  if (d.gather && now >= d.gather.end && d.nt?.g !== d.gather.end) out.push("gather");
  if (d.home?.b && now >= d.home.b.e && d.nt?.h !== d.home.b.e) out.push("home");
  if (taxStep(p, now) > (d.nt?.tx ?? 0)) out.push("tax");
  if (tripBack(d, now) > (d.nt?.x ?? 0)) out.push("trip");
  if (d.daily && d.daily.streak >= 1) {
    const age = now - d.daily.last;
    if (age >= 40 * HOUR && age < 47 * HOUR && d.nt?.d !== d.daily.last) out.push("daily");
  }
  return out;
}

export function markNotices(p: Player, kinds: NoticeKind[], now: number): void {
  const nt = { ...(p.data.nt ?? {}) };
  for (const k of kinds) {
    if (k === "energy") nt.en = now;
    if (k === "gather") nt.g = p.data.gather?.end;
    if (k === "home") nt.h = p.data.home?.b?.e;
    if (k === "tax") nt.tx = taxStep(p, now);
    if (k === "trip") nt.x = tripBack(p.data, now);
    if (k === "daily") nt.d = p.data.daily?.last;
  }
  p.data.nt = nt;
}

export function noticeText(p: Player, kinds: NoticeKind[], now: number): string {
  const lines: string[] = [];
  for (const k of kinds) {
    if (k === "energy") lines.push(`⚡ Энергия восполнена: ${BALANCE.energyMax}/${BALANCE.energyMax}. Земли Эльтара ждут: «поход».`);
    if (k === "gather") lines.push("📦 Промысел закончен, добыча ждёт: «промыслы».");
    if (k === "home") lines.push("🏡 Стройка закончена, комната готова: «дом».");
    if (k === "tax") lines.push(now < debtOf(p.data, now)! + TAX_WEEK ? "🕯 Завтра дом обветшает: бонусы и урожай станут вполовину. Заплатить: «налог»." : "🕯 Завтра дом опечатают за неуплату: бонусы и урожай остановятся. Заплатить: «налог».");
    if (k === "trip") lines.push("🐾 Питомец вернулся из похода с добычей: «походы питомцев».");
    if (k === "daily") {
      const left = Math.max(1, Math.round((p.data.daily!.last + 48 * HOUR - now) / HOUR));
      lines.push(`🎁 Серия дара (день ${p.data.daily!.streak} из 7) сгорит через ~${left} ч. Заберите: «дар».`);
    }
  }
  return lines.join("\n");
}

/** Кнопки к напоминаниям: каждая сразу делает то, о чём речь. */
export const NOTICE_GO: Record<NoticeKind, [string, { a: string }]> = {
  gather: ["📦 Забрать добычу", { a: "gc" }], trip: ["🐾 Встретить питомца", { a: "exC" }], daily: ["🎁 Забрать дар", { a: "daily" }],
  tax: ["🕯 Заплатить налог", { a: "hsT" }], home: ["🏡 В дом", { a: "hs" }], energy: ["⚔ В бой", { a: "map" }],
};

/** Тихие часы: 23:00-09:00 по Москве напоминания не шлём. */
export function quietHours(now: number): boolean {
  const h = mskHour(now);
  return h >= 23 || h < 9;
}
