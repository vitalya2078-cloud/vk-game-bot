// Питомцы: рост и стадии, навыки, походы за ресурсами. Числа и формулы - в meta3.ts.

import { deed, deedLine } from "./energy.ts";
import { SLOTS } from "./content.ts";
import { addToInventory, free, GameError, gatherYield, Item, makeItem, Player, randInt, Rng, rollRarity, stats, tierForLevel } from "./engine.ts";
import { achLines, Ctx } from "./features.ts";
import { PetDef, PETS } from "./meta.ts";
import {
  addPetXp, modText, PET, petAway, petCap, petLevel, petMod, petNeed, petPoints, petSkills, petStage, SKILL_KEYS, SKILLS, STAGES, Trip, TRIP, TRIP_GOALS,
  TripGoal, tripsOf,
} from "./meta3.ts";
import { selectPet } from "./progress.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
export const PET_ROUTES = new Set(["pets", "ptc", "pp", "pf", "pE", "pS", "pSk", "pSr", "ex", "exG", "exC", "exR"]);

const mine = (p: Player) => PETS.filter((x) => p.data.pets?.includes(x.id));
function petOf(p: Player, id?: string): PetDef {
  const pet = mine(p).find((x) => x.id === id);
  if (!pet) throw new GameError("Этого питомца у вас нет.");
  return pet;
}
function span(ms: number): string {
  const m = Math.max(1, Math.ceil(ms / MIN)), h = Math.floor(m / 60);
  return h ? `${h} ч${m % 60 ? ` ${m % 60} мин` : ""}` : `${m} мин`;
}

// ---------------- рост ----------------

/** Накормить: до n порций, но не больше, чем есть, и не дальше предела стадии. */
export function feedPet(p: Player, what: "f" | "h", id = p.data.pet, n = 1): { id: string; name: string; xp: number; lvl: number; up: boolean; used: number } {
  if (!id) throw new GameError("Сначала возьмите питомца с собой.");
  const pet = petOf(p, id), d = p.data, was = petLevel(d, id);
  if (was >= PET.maxLevel) throw new GameError(`${pet.name} уже вырос до предела!`);
  if (was >= petCap(d, id)) throw new GameError("Корм больше не помогает: пора переходить на новую стадию.");
  if (petAway(d, id)) throw new GameError("Питомец в походе. Покормите, когда вернётся.");
  const one = what === "f" ? PET.fish : PET.herbXp;
  const have = what === "f" ? d.fish?.n ?? 0 : Math.floor(d.mats.herb / PET.herbs);
  if (!have) throw new GameError(what === "f" ? "Рыбы нет. Наловите её на рыбалке." : `Нужно ${PET.herbs} 🌿 трав (есть ${d.mats.herb}).`);
  const need = Math.ceil((petNeed(petCap(d, id)) - (d.px?.[id] ?? 0)) / one);
  const used = Math.max(1, Math.min(n, have, need));
  if (what === "f") {
    const f = d.fish!;
    const cost = Math.round((f.v / f.n) * used);
    f.n -= used;
    f.v = f.n ? Math.max(0, f.v - cost) : 0;
  } else d.mats.herb -= PET.herbs * used;
  addPetXp(d, id, one * used);
  const lvl = petLevel(d, id);
  return { id, name: pet.name, xp: one * used, lvl, up: lvl > was, used };
}

/** Чего не хватает для новой стадии; пусто - можно. null - расти сейчас некуда или рано. */
export function stageLack(p: Player, id: string): string[] | null {
  const d = p.data, next = STAGES[petStage(d, id) + 1];
  if (!next?.cost || petLevel(d, id) < petCap(d, id)) return null;
  const c = next.cost;
  return [
    ...(p.level < c.hero && !d.rb ? [`герой ${c.hero} уровня`] : []),
    ...(p.gold < c.gold ? [`${fmt(c.gold - p.gold)} 🪙`] : []),
    ...(d.mats.herb < c.herb ? [`${c.herb - d.mats.herb} 🌿`] : []),
    ...((d.mats.stone ?? 0) < c.stone ? [`${c.stone - (d.mats.stone ?? 0)} 🔮`] : []),
  ];
}

export function growPet(p: Player, id: string): string {
  petOf(p, id);
  const lack = stageLack(p, id);
  if (!lack) throw new GameError(`Для новой стадии питомец должен дорасти до ${petCap(p.data, id)} уровня.`);
  if (petAway(p.data, id)) throw new GameError("Питомец в походе. Подождите его.");
  if (lack.length) throw new GameError(`Не хватает: ${lack.join(", ")}.`);
  const s = petStage(p.data, id) + 1, c = STAGES[s].cost!;
  p.gold -= c.gold;
  p.data.mats.herb -= c.herb;
  p.data.mats.stone = (p.data.mats.stone ?? 0) - c.stone;
  p.data.pst = { ...(p.data.pst ?? {}), [id]: s };
  return STAGES[s].name;
}

export function learnSkill(p: Player, id: string, i: number): number {
  petOf(p, id);
  if (!SKILL_KEYS[i]) throw new GameError("Такого навыка нет.");
  if (petPoints(p.data, id) < 1) throw new GameError(`Нет очков. Очко даётся за каждые ${PET.pointEvery} уровня.`);
  const s = [...petSkills(p.data, id)] as [number, number, number];
  if (s[i] >= PET.skillMax) throw new GameError("Навык уже развит полностью.");
  s[i]++;
  p.data.psk = { ...(p.data.psk ?? {}), [id]: s };
  return s[i];
}

export function resetSkills(p: Player, id: string): void {
  petOf(p, id);
  if (!petSkills(p.data, id).some(Boolean)) throw new GameError("Навыки ещё не развиты.");
  if (petAway(p.data, id)) throw new GameError("Питомец в походе. Подождите его.");
  if (p.gold < PET.resetGold) throw new GameError(`Нужно ${fmt(PET.resetGold)} 🪙.`);
  p.gold -= PET.resetGold;
  p.data.psk = { ...(p.data.psk ?? {}), [id]: [0, 0, 0] };
}

// ---------------- походы ----------------

/** Сколько питомцев может быть в пути сразу. */
export const tripSlots = (p: Player) => (free(p) || p.data.rb ? 3 : TRIP.slots.filter((l) => p.level >= l).length);
/** Кто свободен и может выйти прямо сейчас. */
export const idlePets = (p: Player) => (tripsOf(p.data).length < tripSlots(p) ? mine(p).filter((x) => !petAway(p.data, x.id)) : []);
export const tripsReady = (p: Player, now: number) => tripsOf(p.data).filter((t) => now >= t.e).length;

const power = (p: Player, id: string, g: TripGoal) =>
  (1 + PET.tripLevel(petLevel(p.data, id))) * (1 + SKILLS.str.k * petSkills(p.data, id)[0]) * (TRIP_GOALS[g].fav.includes(id) ? TRIP.fav : 1);
export const tripTime = (p: Player, id: string, h: number) => Math.round(h * 60 * (1 - SKILLS.fast.k * petSkills(p.data, id)[2])) * MIN;

/** Обычная добыча похода без удачи и находок. */
export function tripBase(p: Player, id: string, g: TripGoal, h: number): { gold: number; ore: number; herb: number; fish: number } {
  const k = power(p, id, g) * h, coin = (6 + p.level * 4.5) * k;
  const mat = (m: "ore" | "herb") => Math.max(1, Math.round((gatherYield(p, m, 100) / 100) * k * TRIP.mat));
  return {
    gold: Math.round(coin * (g === "gold" ? TRIP.gold : g === "ruin" ? TRIP.gold / 3 : 0)),
    ore: g === "ore" ? mat("ore") : 0, herb: g === "herb" ? mat("herb") : 0,
    fish: g === "fish" ? Math.max(1, Math.round(k * TRIP.fish)) : 0,
  };
}

export function startTrip(p: Player, id: string, g: string, h: number, now: number): Trip {
  petOf(p, id);
  const goal = TRIP_GOALS[g as TripGoal];
  if (!goal) throw new GameError("Неизвестная цель похода.");
  if (!TRIP.hours.includes(h)) throw new GameError("Такого срока нет. Выберите из предложенных.");
  if (petAway(p.data, id)) throw new GameError("Этот питомец уже в пути.");
  if (tripsOf(p.data).length >= tripSlots(p)) throw new GameError("Все места в пути заняты. Дождитесь возвращения.");
  if (petLevel(p.data, id) < goal.min) throw new GameError(`${goal.name}: нужен питомец ${goal.min} уровня.`);
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  const t: Trip = { id, g: g as TripGoal, h, e: now + tripTime(p, id, h) };
  p.data.trips = [...tripsOf(p.data), t];
  delete p.data.pex;
  p.data.hp = Math.min(p.data.hp, stats(p).maxHp);
  return t;
}

export interface TripLoot { id: string; g: TripGoal; h: number; gold: number; ore: number; herb: number; fish: number; stone: number; item?: Item; lucky: boolean; lvl: number; up: boolean }

/** Забрать добычу у всех, кто вернулся. */
export function claimTrips(p: Player, rng: Rng, now: number): TripLoot[] {
  const all = tripsOf(p.data), back = all.filter((t) => now >= t.e), d = p.data;
  if (!all.length) throw new GameError("Все питомцы дома.");
  if (!back.length) throw new GameError(`Питомец вернётся через ${span(Math.min(...all.map((t) => t.e)) - now)}.`);
  const out = back.map((t): TripLoot => {
    const was = petLevel(d, t.id), nose = 1 + SKILLS.nose.k * petSkills(d, t.id)[1], b = tripBase(p, t.id, t.g, t.h);
    const lucky = rng() < TRIP.lucky * nose, k = (lucky ? TRIP.luckyK : 1) * (0.85 + rng() * 0.3);
    const roll = (c: number) => Array.from({ length: t.h }, () => rng() < c * nose).filter(Boolean).length;
    const deep = t.g === "ruin" ? TRIP.ruin : 1, n = (x: number) => (x ? Math.max(1, Math.round(x * k)) : 0);
    const r: TripLoot = {
      id: t.id, g: t.g, h: t.h, gold: n(b.gold), ore: n(b.ore), herb: n(b.herb), fish: n(b.fish),
      stone: Math.min(t.g === "ruin" ? 3 : 1, roll(TRIP.stone * deep)), lucky, lvl: was, up: false,
    };
    p.gold += r.gold;
    d.mats.ore += r.ore;
    d.mats.herb += r.herb;
    d.mats.stone = (d.mats.stone ?? 0) + r.stone;
    if (r.fish) {
      const f = d.fish ??= { c: 0, t: now, n: 0, v: 0, got: 0, rec: {} };
      f.n += r.fish;
      f.v += r.fish * Math.round((6 + p.level * 3) * 0.7);
    }
    if (roll(TRIP.item * deep)) {
      const it = makeItem(p, rng, SLOTS[randInt(rng, 0, SLOTS.length - 1)], p.level, tierForLevel(p.level), rollRarity(rng, 1, p.level));
      if (addToInventory(p, it)) r.item = it;
    }
    addPetXp(d, t.id, t.h * TRIP.petXp);
    r.lvl = petLevel(d, t.id);
    r.up = r.lvl > was;
    return r;
  });
  d.trips = all.filter((t) => now < t.e);
  delete d.pex;
  d.tl = out.map((r) => ({ id: r.id, g: r.g, h: r.h }));
  return out;
}

/** Отправить тех же туда же. Кто не может - остаётся дома. */
export function repeatTrips(p: Player, now: number): number {
  let n = 0, why: unknown = null;
  for (const t of p.data.tl ?? []) {
    try {
      startTrip(p, t.id, t.g, t.h, now);
      n++;
    } catch (e) {
      why = e;
    }
  }
  if (!n) throw why ?? new GameError("Повторять пока нечего.");
  return n;
}

// ---------------- экраны ----------------

export class Pets {
  constructor(private c: Ctx) {}

  private k(label: string, a: Record<string, string | number>, o?: number, color?: Button["color"]): Button {
    return btn.cb(label, this.c.pl(a as { a: string }, o), color);
  }
  private pre = (x: string[]) => (x.length ? [...x, "", "━━━━━━━━━━━━"] : []);
  private status(p: Player, id: string): string {
    const t = tripsOf(p.data).find((x) => x.id === id), now = this.c.now();
    return t ? (now >= t.e ? "🎁 вернулся с добычей" : `🧭 в пути ещё ${span(t.e - now)}`) : p.data.pet === id ? "⭐ рядом с вами" : "🏡 дома";
  }
  private todo = (p: Player, id: string) => petPoints(p.data, id) > 0 || stageLack(p, id)?.length === 0;

  list(p: Player, o?: number, prefix: string[] = [], page = 0): View {
    const d = p.data, own = mine(p), now = this.c.now(), cur = own.find((x) => x.id === d.pet);
    const lines = [...this.pre(prefix), `🐾 Питомцы: ${own.length}/${PETS.length}`, ""];
    if (cur) lines.push(`⭐ С вами: ${cur.emoji} ${cur.name}`, "");
    if (own.length) lines.push("Нажмите на питомца, чтобы кормить его, учить и отправлять в поход.", "");
    else lines.push("Питомец усиливает героя и ходит в походы за ресурсами.", "Проще всего завести кота: он придёт на десятую пойманную рыбу.", "");
    for (const x of own) lines.push(`${x.emoji} ${x.name}, ур. ${petLevel(d, x.id)}${this.todo(p, x.id) ? " ❗" : ""}`, `      ${modText(petMod(x.mod, petLevel(d, x.id)))}`, `      ${this.status(p, x.id)}`);
    const rest = PETS.filter((x) => !own.includes(x));
    if (rest.length) lines.push("", "Где искать остальных:", ...rest.map((x) => `❔ ${x.source}`));
    // вместе с нижним рядом не больше 10 кнопок: до 7 зверей, иначе по 6 и листалка
    const per = own.length > 7 ? 6 : 7, pages = Math.max(1, Math.ceil(own.length / per)), pg = Math.min(Math.max(0, page || 0), pages - 1);
    const b = own.slice(pg * per, pg * per + per).map((x) => this.k(x.emoji, { a: "ptc", t: x.id }, o, this.todo(p, x.id) ? "positive" : "primary"));
    if (pages > 1) b.push(this.k("➡", { a: "pets", pg: (pg + 1) % pages }, o));
    const ready = tripsReady(p, now);
    return {
      text: lines.join("\n"), photo: cur ? this.c.attachment(`pet_${cur.id}`) : undefined,
      kb: inline([
        b.slice(0, 4), b.slice(4),
        [!own.length ? this.k("🎣 На рыбалку", { a: "fsh" }, o, "positive") : ready ? this.k("🎁 Забрать добычу", { a: "exC" }, o, "positive") : this.k("🧭 Походы", { a: "ex" }, o, "positive")],
      ]),
    };
  }

  card(p: Player, id: string, o?: number, prefix: string[] = []): View {
    const pet = petOf(p, id), d = p.data, l = petLevel(d, id), cap = petCap(d, id), st = petStage(d, id), xp = d.px?.[id] ?? 0;
    const next = STAGES[st + 1], lack = stageLack(p, id), pts = petPoints(d, id), away = petAway(d, id);
    const fav = Object.values(TRIP_GOALS).find((g) => g.fav.includes(id))!;
    const lines = [
      ...this.pre(prefix), `${pet.emoji} ${pet.name}`, `${l >= PET.maxLevel ? "легендарный" : STAGES[st].name}, ${l} уровень`, "",
      ...(l >= PET.maxLevel ? ["✨ Вырос до предела"] : l >= cap ? ["✨ Готов к новой стадии"] : [`✨ Опыт: ${xp - petNeed(l)}/${petNeed(l + 1) - petNeed(l)}`]),
      `💪 Бонус герою: ${modText(petMod(pet.mod, l))}`, `❤ Любимый поход: ${fav.e} ${fav.name.toLowerCase()} (добычи +${Math.round((TRIP.fav - 1) * 100)}%)`, this.status(p, id),
      ...(away && d.pet === id ? ["⚠ Бонус вернётся вместе с питомцем."] : []),
    ];
    if (lack && next?.cost) {
      const c = next.cost;
      lines.push("", `Стадия «${next.name}»: уровни до ${(st + 2) * PET.stage}, бонус растёт дальше.`, "Нужно:", `🪙 ${fmt(c.gold)}`, `🌿 травы: ${c.herb}`, `🔮 камни перемен: ${c.stone}`, `👤 уровень героя: ${c.hero}`,
        ...(lack.length ? ["", `Не хватает: ${lack.join(", ")}`] : []));
    } else if (l < PET.maxLevel) lines.push("", "Растёт от корма, походов и ваших ручных побед.");
    const rows: Button[][] = [];
    if (lack) rows.push([this.k("✨ Новая стадия", { a: "pE", t: id }, o, lack.length ? "secondary" : "positive")]);
    else if (l < PET.maxLevel && !away) {
      const f = Math.min(5, d.fish?.n ?? 0), h = Math.min(5, Math.floor(d.mats.herb / PET.herbs));
      rows.push([
        this.k(f ? `🐟 Рыба ×${f}` : "🐟 Нет рыбы", { a: "pf", x: "f", t: id, n: 5 }, o, f ? "positive" : "secondary"),
        this.k(h ? `🌿 Травы ×${h * PET.herbs}` : "🌿 Мало трав", { a: "pf", x: "h", t: id, n: 5 }, o, h ? "positive" : "secondary"),
      ]);
    }
    rows.push([
      d.pet === id ? this.k("🏡 Домой", { a: "pp", t: "-" }, o) : this.k("⭐ Взять", { a: "pp", t: id }, o, "primary"),
      this.k(`🎓 Навыки${pts ? "❗" : ""}`, { a: "pS", t: id }, o, pts ? "positive" : "primary"),
    ]);
    if (!away) rows.push([this.k("🧭 Отправить в поход", { a: "ex", t: id }, o, "primary")]);
    return { text: lines.join("\n"), kb: inline(rows), photo: this.c.attachment(`pet_${id}`) };
  }

  skills(p: Player, id: string, o?: number, prefix: string[] = []): View {
    const pet = petOf(p, id), s = petSkills(p.data, id), pts = petPoints(p.data, id);
    return {
      text: [
        ...this.pre(prefix), `🎓 Навыки: ${pet.emoji} ${pet.name}`, `Свободных очков: ${pts}`, "",
        ...SKILL_KEYS.flatMap((k, i) => [`${SKILLS[k].e} ${SKILLS[k].name}: ${s[i]}/${PET.skillMax}`, `      ${SKILLS[k].about} (сейчас ${SKILLS[k].sign}${Math.round(SKILLS[k].k * s[i] * 100)}%)`]),
        "", `Очко даётся за каждые ${PET.pointEvery} уровня. Всего за жизнь ${PET.maxLevel / PET.pointEvery}: на всё не хватит, выбирайте.`,
        ...(s.some(Boolean) ? [`Забыть навыки и вернуть очки: ${fmt(PET.resetGold)} 🪙`] : []),
      ].join("\n"),
      photo: this.c.attachment(`pet_${id}`),
      kb: inline([
        ...(pts ? [SKILL_KEYS.map((k, i) => ({ k, i })).filter((x) => s[x.i] < PET.skillMax).map((x) => this.k(`${SKILLS[x.k].e} +1`, { a: "pSk", t: id, i: x.i }, o, "positive"))] : []),
        ...(s.some(Boolean) ? [[this.k("♻ Забыть навыки", { a: "pSr", t: id }, o)]] : []),
        [this.k(`${pet.emoji} К питомцу`, { a: "ptc", t: id }, o)],
      ]),
    };
  }

  trips(p: Player, o?: number, prefix: string[] = [], pick?: string, goal?: string): View {
    const d = p.data, now = this.c.now(), own = mine(p), on = tripsOf(d), slots = tripSlots(p), ready = tripsReady(p, now);
    const lines = [...this.pre(prefix), "🧭 Походы питомцев", `В пути: ${on.length} из ${slots}`, ""];
    for (const t of on) {
      const x = PETS.find((q) => q.id === t.id)!, g = TRIP_GOALS[t.g];
      lines.push(`${x.emoji} ${x.name}`, `      ${g.e} ${g.name}: ${now >= t.e ? "вернулся с добычей!" : `ещё ${span(t.e - now)}`}`);
    }
    const more = TRIP.slots.find((l) => p.level < l);
    const hint = more && slots < TRIP.slots.length ? [`🔒 Ещё одно место откроется на ${more} уровне героя`] : [];
    if (ready) return { text: [...lines, ...hint].join("\n"), kb: inline([[this.k("🎁 Забрать добычу", { a: "exC" }, o, "positive")]]) };
    if (!own.length) {
      return { text: [...lines, "Нужен питомец. Проще всего завести кота: он придёт на десятую пойманную рыбу."].join("\n"), kb: inline([[this.k("🎣 На рыбалку", { a: "fsh" }, o, "positive")]]) };
    }
    const idle = idlePets(p);
    if (!idle.length) return { text: [...lines, "", ...(on.length >= slots ? ["Все места заняты. Напишу, когда кто-то вернётся."] : ["Все питомцы в пути."]), ...hint].join("\n"), kb: inline([[this.k("🔄 Обновить", { a: "ex" }, o)]]) };
    // по умолчанию идёт тот, кто отдыхает: бонус активного остаётся с героем
    const pet = idle.find((x) => x.id === pick) ?? idle.find((x) => x.id !== d.pet) ?? idle[0], l = petLevel(d, pet.id);
    const warn = pet.id === d.pet ? ["", "⚠ Пока он в пути, его бонус герою не действует."] : [];
    const g = TRIP_GOALS[goal as TripGoal];
    if (on.length) lines.push("");
    lines.push(`Пойдёт: ${pet.emoji} ${pet.name}, ур. ${l}`, "");
    if (g && l >= g.min) {
      const say = (h: number) => {
        const b = tripBase(p, pet.id, goal as TripGoal, h);
        return [b.gold && `~${fmt(b.gold)} 🪙`, b.ore && `~${fmt(b.ore)} ⛏`, b.herb && `~${fmt(b.herb)} 🌿`, b.fish && `~${b.fish} 🐟`].filter(Boolean).join(", ");
      };
      lines.push(`${g.e} ${g.name}`, g.about, "", "На сколько отправить?", ...TRIP.hours.flatMap((h) => [`⏳ ${span(tripTime(p, pet.id, h))}`, `      ${say(h)}`]), "", "В удачный день добычи в полтора раза больше.", ...warn);
      return {
        text: lines.join("\n"),
        kb: inline([TRIP.hours.map((h) => this.k(`${h} ч`, { a: "exG", t: pet.id, g: goal!, h }, o, "positive")), [this.k("🧭 Другая цель", { a: "ex", t: pet.id }, o)]]),
      };
    }
    const keys = Object.keys(TRIP_GOALS) as TripGoal[];
    lines.push("Куда отправить?", ...keys.flatMap((k) => {
      const x = TRIP_GOALS[k];
      return [`${x.e} ${x.name}${x.fav.includes(pet.id) ? " ❤ любимое" : ""}`, `      ${l < x.min ? `🔒 нужен питомец ${x.min} уровня` : x.about}`];
    }), ...warn, ...(hint.length ? ["", ...hint] : []));
    const can = keys.filter((k) => l >= TRIP_GOALS[k].min).map((k) => this.k(`${TRIP_GOALS[k].e} ${TRIP_GOALS[k].name}`, { a: "ex", t: pet.id, g: k }, o, TRIP_GOALS[k].fav.includes(pet.id) ? "positive" : "primary"));
    const others = idle.filter((x) => x !== pet);
    if (others.length) lines.push("", others.length > 3 ? "Другой питомец: кнопки со зверями или его карточка." : "Другой питомец: кнопки со зверями.");
    return { text: lines.join("\n"), kb: inline([can.slice(0, 2), can.slice(2, 4), can.slice(4), others.slice(0, 3).map((x) => this.k(x.emoji, { a: "ex", t: x.id }, o))]) };
  }

  private lootLines(r: TripLoot): string[] {
    const x = PETS.find((q) => q.id === r.id)!, g = TRIP_GOALS[r.g];
    return [
      `${x.emoji} ${x.name}: ${g.name.toLowerCase()}`, ...(r.lucky ? [`      🍀 ${g.luck}`] : []),
      ...(r.gold ? [`      +${fmt(r.gold)} 🪙`] : []), ...(r.ore ? [`      +${fmt(r.ore)} ⛏ руды`] : []), ...(r.herb ? [`      +${fmt(r.herb)} 🌿 трав`] : []),
      ...(r.fish ? [`      +${r.fish} 🐟 рыбы в садок`] : []), ...(r.stone ? [`      +${r.stone} 🔮 камень перемен`] : []), ...(r.item ? [`      ${this.c.itemLine(r.item)}`] : []),
      ...(r.up ? [`      🎉 вырос до ${r.lvl} уровня!`] : []),
    ];
  }

  async claim(u: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      const l = claimTrips(p, this.c.rng, this.c.now());
      return Object.assign(l, { en: deed(p, "t", this.c.now()) });
    });
    return {
      text: ["🎁 Добыча похода", "", ...r.flatMap((x) => this.lootLines(x)), ...deedLine(r.en), ...achLines(ach), "", `В пути: ${tripsOf(p.data).length} из ${tripSlots(p)}`].join("\n"),
      photo: this.c.attachment(`pet_${r[0].id}`), snack: "Добыча ваша!",
      kb: inline([[this.k("🔁 Отправить снова", { a: "exR" }, o, "positive")], [this.k("🧭 Другой поход", { a: "ex" }, o), this.k("🐾 Питомец", { a: "ptc", t: r[0].id }, o)]]),
    };
  }

  route(u: number, p: Player, a: string, x: Record<string, unknown>, o?: number): View | Promise<View> {
    const t = x.t === undefined ? undefined : String(x.t);
    const act = async (fn: (p: Player) => string[], show: (p: Player, pre: string[]) => View, snack?: string): Promise<View> => {
      const { p: q, r, ach } = await this.c.mutate(u, fn);
      return { ...show(q, [...r, ...achLines(ach)]), snack: snack ?? r[0] };
    };
    switch (a) {
      case "ptc": return this.card(p, t ?? "", o);
      case "pp":
        return act((q) => {
          const n = selectPet(q, t ?? "");
          return [n ? `⭐ Теперь с вами: ${n}` : "🏡 Питомец отдыхает дома."];
        }, (q, pre) => (t === "-" ? this.list(q, o, pre) : this.card(q, t!, o, pre)));
      case "pf": {
        let id = "";
        return act((q) => {
          const r = feedPet(q, x.x === "f" ? "f" : "h", t, Math.max(1, Math.min(5, Number(x.n) || 1)));
          id = r.id;
          return [`🍖 ${r.name} сыт: +${r.xp} опыта`, ...(r.up ? [`🎉 Новый уровень: ${r.lvl}!`] : [])];
        }, (q, pre) => this.card(q, id, o, pre));
      }
      case "pE": return act((q) => [`🎉 Новая стадия: ${growPet(q, t ?? "")}!`], (q, pre) => this.card(q, t!, o, pre));
      case "pS": return this.skills(p, t ?? "", o);
      case "pSk": return act((q) => [`🎓 ${SKILLS[SKILL_KEYS[Number(x.i)]]?.name ?? "Навык"}: теперь ${learnSkill(q, t ?? "", Number(x.i))}`], (q, pre) => this.skills(q, t!, o, pre));
      case "pSr": return act((q) => (resetSkills(q, t ?? ""), ["♻ Навыки забыты, очки вернулись."]), (q, pre) => this.skills(q, t!, o, pre));
      case "ex": return this.trips(p, o, [], t, x.g === undefined ? undefined : String(x.g));
      case "exG": return act((q) => (startTrip(q, t ?? "", String(x.g ?? "gold"), Number(x.h), this.c.now()), ["🐾 Питомец отправился в путь!"]), (q, pre) => this.trips(q, o, pre), "В путь!");
      case "exR": return act((q) => [`🐾 Отправились в путь: ${repeatTrips(q, this.c.now())}`], (q, pre) => this.trips(q, o, pre), "В путь!");
      case "exC": return this.claim(u, o);
      default: return this.list(p, o, [], Number(x.pg ?? 0));
    }
  }
}
