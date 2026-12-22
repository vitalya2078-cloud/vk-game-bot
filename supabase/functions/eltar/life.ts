// Занятия героя: рыбалка, дом, экспедиции питомцев, контракты, комплекты, перерождение, корм питомцам.

import { LOCATIONS, SLOTS, SLOT_INFO } from "./content.ts";
import { addToInventory, addXp, free, GameError, gatherYield, Item, makeItem, Player, randInt, Rng, rollRarity, stats, tierForLevel } from "./engine.ts";
import { eventActive, weekId } from "./event.ts";
import { EVENT } from "./meta2.ts";
import { achLines, Ctx } from "./features.ts";
import { PETS } from "./meta.ts";
import {
  bestSet, CONTRACT, FISH, FISHING, FishDef, HOME, homeStock, homeSync, kg, modText, PET, petLevel, petMod, petNeed, Pull, PULL_KEYS, PULLS, REBIRTH,
  Room, ROOM_KEYS, roomCost, roomLevel, ROOMS, SET_BONUS, setName, TRIP,
} from "./meta3.ts";
import { givePet, questProgress } from "./progress.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
const SEP = ["", "━━━━━━━━━━━━"];

export const LIFE_WORDS: Record<string, string> = {
  "занятия": "act0", "рыбалка": "fsh", "рыбачить": "fsh", "удочка": "fsh", "дом": "hs", "домик": "hs",
  "экспедиция": "ex", "экспедиции": "ex", "контракты": "ct", "контракт": "ct", "комплект": "set", "комплекты": "set", "набор": "set",
  "перерождение": "rb", "переродиться": "rb", "кормить": "pets", "покормить": "pets",
};

// ================= правила =================

type Fish = NonNullable<Player["data"]["fish"]>;

/** Наживка восстанавливается сама. */
export function fishSync(p: Player, now: number): Fish {
  const f = p.data.fish ??= { c: FISHING.bait, t: now, n: 0, v: 0, got: 0, rec: {} };
  if (f.c >= FISHING.bait || free(p)) {
    f.c = Math.max(f.c, FISHING.bait);
    f.t = now;
    return f;
  }
  const step = FISHING.regenMin * MIN, k = Math.max(0, Math.floor((now - f.t) / step));
  f.c = Math.min(FISHING.bait, f.c + k);
  f.t = f.c >= FISHING.bait ? now : f.t + k * step;
  return f;
}

export function baitLeft(p: Player, now: number): number {
  const f = p.data.fish;
  if (!f || free(p)) return FISHING.bait;
  return Math.min(FISHING.bait, f.c + Math.max(0, Math.floor((now - f.t) / (FISHING.regenMin * MIN))));
}

export function castRod(p: Player, rng: Rng, now: number): void {
  const f = fishSync(p, now);
  if (f.q) return; // уже клюёт
  if (f.c <= 0) throw new GameError("Наживка кончилась. Новая будет через несколько минут.");
  if (!free(p)) f.c--;
  const x = PULL_KEYS[randInt(rng, 0, PULL_KEYS.length - 1)];
  f.q = { x, s: randInt(rng, 0, PULLS[x].signs.length - 1) };
}

export interface Catch { right: Pull; ok: boolean; fish?: FishDef; g?: number; record?: boolean; first?: boolean; gold?: number; chest?: { gold: number; ore: number }; stone?: boolean; cat?: boolean }

export function pullRod(p: Player, x: Pull, rng: Rng, now: number): Catch {
  const f = fishSync(p, now);
  if (!f.q) throw new GameError("Сначала забросьте удочку.");
  const right = f.q.x, ok = x === right;
  delete f.q;
  if (!ok && rng() > FISHING.wrong) return { right, ok: false };
  const out: Catch = { right, ok: true };
  let r = rng() * FISH.reduce((s, a) => s + a.w, 0);
  const def = FISH.find((a) => (r -= a.w) < 0) ?? FISH[0];
  // опытный рыбак чаще тянет крупную; промах с движением - мелочь
  const size = Math.pow(rng(), Math.max(1.2, 2.2 - f.got / 200)) * (ok ? 1 : 0.4);
  const g = Math.round(def.g[0] + (def.g[1] - def.g[0]) * size);
  const gold = Math.max(1, Math.round((6 + p.level * 3) * def.k * (0.7 + 0.6 * size)));
  Object.assign(out, { fish: def, g, gold, first: !f.rec[def.id], record: g > (f.rec[def.id] ?? 0) });
  if (out.record) f.rec[def.id] = g;
  f.n++;
  f.v += gold;
  f.got++;
  if (rng() < FISHING.chest) {
    out.chest = { gold: Math.round((6 + p.level * 4.5) * 5), ore: 3 };
    p.gold += out.chest.gold;
    p.data.mats.ore += 3;
  }
  if (rng() < FISHING.stone) {
    out.stone = true;
    p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
  }
  if (f.got >= FISHING.catAfter) out.cat = givePet(p, "cat");
  return out;
}

export function sellFish(p: Player): { n: number; gold: number } {
  const f = p.data.fish;
  if (!f?.n) throw new GameError("Садок пуст. Сначала наловите рыбы.");
  const r = { n: f.n, gold: f.v };
  p.gold += f.v;
  f.n = f.v = 0;
  return r;
}

export function feedPet(p: Player, what: "f" | "h"): { name: string; xp: number; lvl: number; up: boolean } {
  const pet = PETS.find((x) => x.id === p.data.pet && p.data.pets?.includes(x.id));
  if (!pet) throw new GameError("Сначала возьмите питомца с собой.");
  const was = petLevel(p.data, pet.id);
  if (was >= PET.maxLevel) throw new GameError(`${pet.name} уже вырос до предела!`);
  let xp = PET.herbXp;
  if (what === "f") {
    const f = p.data.fish;
    if (!f?.n) throw new GameError("Рыбы нет. Наловите её на рыбалке.");
    const cost = Math.round(f.v / f.n);
    f.n--;
    f.v = f.n ? Math.max(0, f.v - cost) : 0;
    xp = PET.fish;
  } else {
    if (p.data.mats.herb < PET.herbs) throw new GameError(`Нужно ${PET.herbs} 🌿 трав (есть ${p.data.mats.herb}).`);
    p.data.mats.herb -= PET.herbs;
  }
  p.data.px = { ...(p.data.px ?? {}), [pet.id]: (p.data.px?.[pet.id] ?? 0) + xp };
  const lvl = petLevel(p.data, pet.id);
  return { name: pet.name, xp, lvl, up: lvl > was };
}

/** Начать стройку. Комната заработает, когда мастера закончат (homeSync). */
export function buildRoom(p: Player, r: Room, now: number): number {
  if (!ROOMS[r]) throw new GameError("Такой комнаты нет.");
  homeSync(p.data, now);
  const b = p.data.home?.b;
  if (b) throw new GameError(`Мастера заняты: ${ROOMS[b.r].name.toLowerCase()}, ещё ${span(b.e - now)}.`);
  const next = roomLevel(p.data, r) + 1;
  if (next > HOME.max) throw new GameError("Эта комната уже улучшена до предела.");
  const c = roomCost(next);
  if (heroFor(p) < c.hero) throw new GameError(`Для этого нужен ${c.hero} уровень героя, у вас ${p.level}.`);
  if (p.gold < c.gold) throw new GameError(`Не хватает золота: нужно ${fmt(c.gold)} 🪙, у вас ${fmt(p.gold)}.`);
  if (p.data.mats.ore < c.ore) throw new GameError(`Не хватает руды: нужно ${c.ore}, у вас ${p.data.mats.ore}. Её добывают на промысле.`);
  p.gold -= c.gold;
  p.data.mats.ore -= c.ore;
  p.data.home ??= { l: {}, t: now };
  p.data.home.b = { r, e: now + c.min * MIN };
  return next;
}

/** Переродившийся уже доказал свой уровень: стройка для него открыта. */
const heroFor = (p: Player) => (p.data.rb ? Math.max(p.level, REBIRTH.level) : p.level);

/** Можно ли сейчас что-то построить. */
export function canBuild(p: Player): boolean {
  return !p.data.home?.b && ROOM_KEYS.some((r) => {
    const n = roomLevel(p.data, r) + 1, c = roomCost(n);
    return n <= HOME.max && heroFor(p) >= c.hero && p.gold >= c.gold && p.data.mats.ore >= c.ore;
  });
}

export function collectHome(p: Player, now: number): { herb: number; ore: number } {
  const s = homeStock(p.data, now);
  if (s.herb + s.ore <= 0) throw new GameError("Урожай ещё не созрел. Загляните позже.");
  p.data.mats.herb += s.herb;
  p.data.mats.ore += s.ore;
  p.data.home!.t = now;
  return s;
}

export function startTrip(p: Player, id: string, h: number, now: number): void {
  if (p.data.pex) throw new GameError("Питомец уже в экспедиции.");
  if (!(p.data.pets ?? []).includes(id)) throw new GameError("Этого питомца у вас нет.");
  if (!TRIP.hours.includes(h)) throw new GameError("Неверный срок.");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  p.data.pex = { id, h, e: now + h * 60 * MIN };
  p.data.hp = Math.min(p.data.hp, stats(p).maxHp);
}

export interface TripLoot { id: string; gold: number; ore: number; herb: number; stone: number; item?: Item; lvl: number; up: boolean }

export function claimTrip(p: Player, rng: Rng, now: number): TripLoot {
  const t = p.data.pex;
  if (!t) throw new GameError("Питомец не в экспедиции.");
  if (now < t.e) throw new GameError(`Питомец вернётся через ${span(t.e - now)}.`);
  const was = petLevel(p.data, t.id), k = 1 + TRIP.perLevel * (was - 1);
  const roll = (c: number) => Array.from({ length: t.h }, () => rng() < c).filter(Boolean).length;
  const mat = (g: "ore" | "herb") => Math.max(1, Math.round(gatherYield(p, g, t.h) * TRIP.mat * k * (0.8 + rng() * 0.4)));
  const out: TripLoot = {
    id: t.id, gold: Math.round((6 + p.level * 4.5) * TRIP.gold * t.h * k), ore: mat("ore"), herb: mat("herb"),
    stone: Math.min(2, roll(TRIP.stone)), lvl: was, up: false,
  };
  p.gold += out.gold;
  p.data.mats.ore += out.ore;
  p.data.mats.herb += out.herb;
  p.data.mats.stone = (p.data.mats.stone ?? 0) + out.stone;
  if (roll(TRIP.item * k)) {
    const it = makeItem(p, rng, SLOTS[randInt(rng, 0, SLOTS.length - 1)], p.level, tierForLevel(p.level), rollRarity(rng, 1, p.level));
    if (addToInventory(p, it)) out.item = it;
  }
  p.data.px = { ...(p.data.px ?? {}), [t.id]: (p.data.px?.[t.id] ?? 0) + t.h * TRIP.petXp };
  out.lvl = petLevel(p.data, t.id);
  out.up = out.lvl > was;
  delete p.data.pex;
  return out;
}

/** Контракты недели: три чудища из открытых земель. Старые с понедельника сменяются. */
export function contracts(p: Player, now: number): NonNullable<Player["data"]["ct"]> {
  const w = weekId(now);
  if (p.data.ct?.w === w) return p.data.ct;
  const lands = LOCATIONS.filter((l) => p.level >= l.minLevel).slice(-3);
  const pool = lands.flatMap((l) => l.mobs.map((m) => ({ m: m.key, l: l.id })));
  let seed = (w * 7919 + p.id * 31) >>> 0;
  const l: NonNullable<Player["data"]["ct"]>["l"] = [];
  for (let i = 0; i < CONTRACT.need.length && pool.length; i++) {
    seed = (Math.imul(seed ^ (seed >>> 13), 1103515245) + 12345) >>> 0;
    const x = pool.splice((seed >>> 8) % pool.length, 1)[0];
    l.push({ ...x, need: CONTRACT.need[i], n: 0, lv: p.level });
  }
  return p.data.ct = { w, l };
}

export const contractGold = (c: { need: number; lv: number }) => Math.round(c.need * 3 * (6 + c.lv * 4.5) * CONTRACT.gold / 2);

export function claimContract(p: Player, i: number, now: number): { gold: number; gems: number } {
  const c = contracts(p, now), x = c.l[i];
  if (!x) throw new GameError("Такого контракта уже нет.");
  if (x.d) throw new GameError("Награда за этот контракт уже получена.");
  if (x.n < x.need) throw new GameError(`Пока ${x.n} из ${x.need}.`);
  x.d = 1;
  const gold = contractGold(x), gems = c.l.every((k) => k.d) ? CONTRACT.bonusGems : 0;
  p.gold += gold;
  p.gems += gems;
  p.data.mats.stone = (p.data.mats.stone ?? 0) + CONTRACT.stone;
  return { gold, gems };
}

export function rebirth(p: Player): number {
  if (p.level < REBIRTH.level) throw new GameError(`Переродиться можно с ${REBIRTH.level} уровня.`);
  if ((p.data.rb ?? 0) >= REBIRTH.max) throw new GameError("У вас уже все звёзды перерождения!");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  if (p.data.ab?.run) throw new GameError("Сначала остановите автобой.");
  p.data.rb = (p.data.rb ?? 0) + 1;
  p.level = 1;
  p.xp = 0;
  p.data.hp = stats(p).maxHp;
  return p.data.rb;
}

export function span(ms: number): string {
  const m = Math.max(1, Math.ceil(ms / MIN));
  return m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин.` : ""}` : `${m} мин.`;
}

const mobOf = (key: string) => LOCATIONS.flatMap((l) => l.mobs.map((m) => ({ ...m, land: l }))).find((m) => m.key === key);

// ================= экраны =================

export class Life {
  constructor(private c: Ctx) {}

  private back(o?: number): Button {
    return btn.cb("◀ Дела", this.c.pl({ a: "cat", c: "life" }, o));
  }
  private next(): Button {
    return btn.cb("🧭 Что дальше", { a: "nx" });
  }
  private pre(prefix: string[]): string[] {
    return prefix.length ? [...prefix, ...SEP] : [];
  }

  /** Раздел «Занятия»: всё, что делают без энергии. Готовое помечено. */
  menu(p: Player, o?: number): View {
    const now = this.c.now(), d = p.data;
    const stock = homeStock(d, now), ct = contracts(p, now).l.filter((x) => !x.d && x.n >= x.need).length;
    const trip = d.pex ? (now >= d.pex.e ? "❗ вернулась" : `вернётся через ${span(d.pex.e - now)}`) : "питомец ищет добычу";
    const gift = now - (d.daily?.last ?? 0) >= 20 * 3_600_000, qr = d.q?.list.filter((k) => !k.done && questProgress(p, k) >= k.need).length ?? 0;
    const mark = (x: unknown) => (x ? " ❗" : "");
    const b = (l: string, a: string, on?: unknown) => btn.cb(l + mark(on), this.c.pl({ a }, o), on ? "positive" : "secondary");
    return {
      text: [
        "📜 Дела", "Всё это не тратит энергию. ❗ - можно забрать.", "",
        `🎁 Дар - ${gift ? "❗ подарок дня ждёт" : "сегодня получен"}`,
        `📜 Задания - ${qr ? `❗ готово: ${qr}` : "три дела на день"}`,
        `🎯 Контракты - охота недели${ct ? ` ❗ готово: ${ct}` : ""}`,
        `🎣 Рыбалка - наживок: ${free(p) ? "без счёта" : `${baitLeft(p, now)}/${FISHING.bait}`}`,
        `🐾 Экспедиция - ${trip}`,
        `🏡 Дом - ${stock.herb + stock.ore ? "❗ урожай созрел" : d.home?.b ? `стройка, ещё ${span(d.home.b.e - now)}` : d.home ? "комнаты и бонусы" : "постройте свой"}`,
        "⛏ Промысел - руда и травы",
        "📅 Неделя - ваши успехи",
      ].join("\n"),
      kb: inline([
        [b("🎁 Дар", "daily", gift), b("📜 Задания", "q", qr)],
        [b("🎯 Контракты", "ct", ct), b("⛏ Промысел", "gather", d.gather && now >= d.gather.end)],
        [b("🎣 Рыбалка", "fsh"), b("🏡 Дом", "hs", stock.herb + stock.ore)],
        [b("🐾 Экспедиция", "ex", d.pex && now >= d.pex.e), b("📅 Неделя", "wk")],
        ...(eventActive(now) ? [[btn.cb(`${EVENT.emoji} ${EVENT.name}`, this.c.pl({ a: "ev" }, o), "positive")]] : []),
      ]),
    };
  }

  // ---------- рыбалка ----------

  fishing(p: Player, o?: number, prefix: string[] = []): View {
    const now = this.c.now(), f = p.data.fish, left = baitLeft(p, now);
    if (f?.q) {
      return {
        text: ["🎣 Клюёт!", "", `🌊 ${PULLS[f.q.x].signs[f.q.s]}`, "", "Что делаете?"].join("\n"),
        kb: inline(PULL_KEYS.map((x) => [btn.cb(PULLS[x].b, this.c.pl({ a: "fsP", x }, o), "primary")])),
      };
    }
    const lines = [
      ...this.pre(prefix), "🎣 Рыбалка у Тихой заводи", "",
      `🪱 Наживка: ${free(p) ? "без счёта" : `${left}/${FISHING.bait}`}`,
      ...(left < FISHING.bait && f ? [`      новая через ${span(f.t + FISHING.regenMin * MIN * (1 + Math.floor((now - f.t) / (FISHING.regenMin * MIN))) - now)}`] : []),
      `🧺 В садке: ${f?.n ?? 0} шт. на ${fmt(f?.v ?? 0)} 🪙`,
      `📖 Видов поймано: ${Object.keys(f?.rec ?? {}).length}/${FISH.length}`,
    ];
    if (!f?.got) lines.push("", "Следите за поплавком:", ...PULL_KEYS.map((x) => `• ${PULLS[x].tip}`));
    if (!(p.data.pets ?? []).includes("cat")) lines.push("", `🐈 На ${FISHING.catAfter}-ю рыбу придёт кот (поймано ${f?.got ?? 0})`);
    return {
      text: lines.join("\n"),
      kb: inline([
        ...(left > 0 ? [[btn.cb("🎣 Забросить", this.c.pl({ a: "fsC" }, o), "positive")]] : []),
        [...(f?.n ? [btn.cb("💰 Продать улов", this.c.pl({ a: "fsS" }, o))] : []), btn.cb("📖 Мой улов", this.c.pl({ a: "fsR" }, o))],
        [this.back(o), this.next()],
      ]),
    };
  }

  async cast(u: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => castRod(p, this.c.rng, this.c.now()));
    return this.fishing(p, o);
  }

  async pull(u: number, x: string, o?: number): Promise<View> {
    if (!(x in PULLS)) throw new GameError("Кнопка устарела.");
    const { p, r, ach } = await this.c.mutate(u, (p) => pullRod(p, x as Pull, this.c.rng, this.c.now()));
    if (!r.ok) return { ...this.fishing(p, o, ["💦 Сорвалась!", `Запомните: ${PULLS[r.right].tip}.`]), snack: "Сорвалась!" };
    const f = r.fish!;
    return {
      ...this.fishing(p, o, [
        `${f.e} ${f.name}!`, `⚖ Вес: ${kg(r.g!)}${r.first ? " (новый вид!)" : r.record ? " (рекорд!)" : ""}`, `🪙 Цена: ${fmt(r.gold!)}`,
        ...(r.chest ? ["", "🧰 На крючке ещё и сундучок:", `+${fmt(r.chest.gold)} 🪙`, `+${r.chest.ore} ⛏ руды`] : []),
        ...(r.stone ? ["🔮 В рыбе блеснул камень перемен!"] : []),
        ...(r.cat ? ["", "🐈 На запах рыбы пришёл Рыжий кот и остался с вами!"] : []),
        ...achLines(ach),
      ]),
      snack: `${f.name}, ${kg(r.g!)}`,
    };
  }

  catches(p: Player, o?: number): View {
    const rec = p.data.fish?.rec ?? {};
    return {
      text: [
        "📖 Мой улов", `Всего поймано: ${p.data.fish?.got ?? 0}`, "",
        ...FISH.map((f) => (rec[f.id] ? `${f.e} ${f.name}\n      рекорд: ${kg(rec[f.id])}` : "❔ ещё не пойман")),
      ].join("\n"),
      kb: inline([[btn.cb("⬅ К рыбалке", this.c.pl({ a: "fsh" }, o))]]),
    };
  }

  async sell(u: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, sellFish);
    return { ...this.fishing(p, o, [`💰 Улов продан: ${r.n} шт.`, `+${fmt(r.gold)} 🪙`, ...achLines(ach)]), snack: `+${fmt(r.gold)} 🪙` };
  }

  // ---------- питомцы ----------

  pets(p: Player, o?: number, prefix: string[] = []): View {
    const d = p.data, own = PETS.filter((x) => d.pets?.includes(x.id)), cur = own.find((x) => x.id === d.pet);
    const lines = [...this.pre(prefix), `🐾 Питомцы: ${own.length}/${PETS.length}`, ""];
    if (cur) {
      const l = petLevel(d, cur.id), xp = d.px?.[cur.id] ?? 0, away = d.pex?.id === cur.id;
      lines.push(`⭐ С вами: ${cur.emoji} ${cur.name}`, `      уровень ${l}${l >= PET.maxLevel ? " (предел)" : `, опыт ${xp - petNeed(l)}/${petNeed(l + 1) - petNeed(l)}`}`,
        `      ${away ? "в экспедиции, бонус ждёт возвращения" : modText(petMod(cur.mod, l))}`, "",
        "Питомец растёт от корма и ваших побед в походах. Каждый уровень усиливает бонус.", "");
    } else lines.push("Питомец даёт бонус и растёт вместе с вами.", "");
    for (const x of own) if (x !== cur) lines.push(`${x.emoji} ${x.name}, ур. ${petLevel(d, x.id)}`, `      ${modText(petMod(x.mod, petLevel(d, x.id)))}`);
    const rest = PETS.filter((x) => !own.includes(x));
    if (rest.length) lines.push("", "Где искать остальных:", ...rest.map((x) => `❔ ${x.source}`));
    const rows: Button[][] = [];
    if (cur && petLevel(d, cur.id) < PET.maxLevel) {
      rows.push([
        btn.cb(`🐟 Рыба (${d.fish?.n ?? 0})`, this.c.pl({ a: "pf", x: "f" }, o), d.fish?.n ? "positive" : "secondary"),
        btn.cb(`🌿 Травы (${PET.herbs})`, this.c.pl({ a: "pf", x: "h" }, o), d.mats.herb >= PET.herbs ? "positive" : "secondary"),
      ]);
    }
    const swap = own.filter((x) => x !== cur).map((x) => btn.cb(x.emoji, this.c.pl({ a: "pp", t: x.id }, o)));
    // до 8 кнопок смены: ряды по 4, всего на экране не больше 10
    const room = 10 - rows.flat().length - 3;
    const list = swap.slice(0, room);
    for (let i = 0; i < list.length; i += 4) rows.push(list.slice(i, i + 4));
    rows.push([btn.cb("🐾 Экспедиция", this.c.pl({ a: "ex" }, o)), btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))]);
    if (!d.fish?.n) rows.push([btn.cb("🎣 На рыбалку", this.c.pl({ a: "fsh" }, o))]);
    if (list.length) lines.push("", "Сменить питомца: кнопки со зверями.");
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async feed(u: number, x: string, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => feedPet(p, x === "f" ? "f" : "h"));
    return { ...this.pets(p, o, [`🍖 ${r.name} сыт: +${r.xp} опыта`, ...(r.up ? [`🎉 Новый уровень: ${r.lvl}!`] : [])]), snack: r.up ? `Уровень ${r.lvl}!` : `+${r.xp} опыта` };
  }

  // ---------- экспедиции ----------

  trip(p: Player, o?: number, prefix: string[] = [], pick?: string): View {
    const d = p.data, now = this.c.now(), own = PETS.filter((x) => d.pets?.includes(x.id));
    const lines = [...this.pre(prefix), "🐾 Экспедиция", ""];
    if (d.pex) {
      const pet = PETS.find((x) => x.id === d.pex!.id)!, ready = now >= d.pex.e;
      lines.push(`${pet.emoji} ${pet.name}`, ready ? "Вернулся с добычей!" : `Вернётся через ${span(d.pex.e - now)}`);
      return { text: lines.join("\n"), kb: inline([...(ready ? [[btn.cb("🎁 Забрать добычу", this.c.pl({ a: "exC" }, o), "positive")]] : []), [this.back(o), this.next()]]) };
    }
    if (!own.length) {
      lines.push("Нужен питомец. Проще всего завести кота: он придёт на десятую пойманную рыбу.");
      return { text: lines.join("\n"), kb: inline([[btn.cb("🎣 На рыбалку", this.c.pl({ a: "fsh" }, o), "positive")], [this.back(o)]]) };
    }
    // по умолчанию идёт тот, кто сейчас отдыхает: бонус активного остаётся
    const pet = own.find((x) => x.id === pick) ?? own.find((x) => x.id !== d.pet) ?? own[0];
    lines.push(`Пойдёт: ${pet.emoji} ${pet.name}, ур. ${petLevel(d, pet.id)}`, "", "Что принесёт:", "• золото, руду и травы", "• иногда камень перемен или вещь", "• сам получит опыт", "", "Чем дольше путь и выше уровень, тем больше добычи.");
    if (pet.id === d.pet) lines.push("", "⚠ Пока он в пути, его бонус не действует.");
    const others = own.filter((x) => x !== pet).slice(0, 4);
    return {
      text: lines.join("\n"),
      kb: inline([
        TRIP.hours.map((h) => btn.cb(`${h} ч`, this.c.pl({ a: "exG", t: pet.id, h }, o), "positive")),
        others.map((x) => btn.cb(x.emoji, this.c.pl({ a: "ex", t: x.id }, o))),
        [this.back(o)],
      ]),
    };
  }

  async tripStart(u: number, id: string, h: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => startTrip(p, id, h, this.c.now()));
    return { ...this.trip(p, o, ["🐾 Питомец отправился в путь!"]), snack: "В путь!" };
  }

  async tripClaim(u: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => claimTrip(p, this.c.rng, this.c.now()));
    return {
      ...this.trip(p, o, [
        "🎁 Добыча экспедиции:", `+${fmt(r.gold)} 🪙`, `+${r.ore} ⛏ руды`, `+${r.herb} 🌿 трав`,
        ...(r.stone ? [`+${r.stone} 🔮 камень перемен`] : []), ...(r.item ? [this.c.itemLine(r.item)] : []),
        ...(r.up ? [`🎉 Питомец вырос: уровень ${r.lvl}!`] : []), ...achLines(ach),
      ]),
      snack: "Добыча ваша!",
    };
  }

  // ---------- дом ----------

  home(p: Player, o?: number, prefix: string[] = []): View {
    const now = this.c.now(), d = p.data, s = homeStock(d, now), b = d.home?.b;
    const lines = [...this.pre(prefix), "🏡 Дом героя", "", `🪙 Золото: ${fmt(p.gold)}`, `⛏ Руда: ${d.mats.ore}`, ""];
    if (b) lines.push(`🔨 Строится: ${ROOMS[b.r].name.toLowerCase()}, ур. ${roomLevel(d, b.r) + 1}`, `⏳ Осталось: ${span(b.e - now)}`, "");
    const btns: Button[] = [];
    for (const r of ROOM_KEYS) {
      const R = ROOMS[r], l = roomLevel(d, r), c = roomCost(l + 1);
      lines.push(`${R.e} ${R.name}${l ? `, ур. ${l}` : ""}`, `      ${l ? R.gives(l) : R.per}`);
      if (b?.r === r) lines.push("      🔨 идёт стройка");
      else if (l >= HOME.max) lines.push("      лучше некуда");
      else if (heroFor(p) < c.hero) lines.push(`      🔒 ур. ${l + 1} с ${c.hero} уровня героя`);
      else {
        lines.push(`      ${l ? "улучшить" : "построить"}: ${fmt(c.gold)} 🪙, ${c.ore} ⛏`, `      время: ${span(c.min * MIN)}`);
        if (!b) btns.push(btn.cb(`${R.e} ${l ? `Ур. ${l + 1}` : "Построить"}`, this.c.pl({ a: "hsU", r }, o), p.gold >= c.gold && d.mats.ore >= c.ore ? "positive" : "secondary"));
      }
      lines.push("");
    }
    const rows: Button[][] = [];
    if (s.herb + s.ore) {
      lines.push("🧺 Созрело:", ...(s.herb ? [`+${s.herb} 🌿 трав`] : []), ...(s.ore ? [`+${s.ore} ⛏ руды`] : []));
      rows.push([btn.cb("🧺 Собрать урожай", this.c.pl({ a: "hsG" }, o), "positive")]);
    }
    for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
    rows.push([this.back(o)]);
    return { text: lines.join("\n").trimEnd(), kb: inline(rows) };
  }

  async homeUp(u: number, r: string, o?: number): Promise<View> {
    const { p, r: l } = await this.c.mutate(u, (p) => buildRoom(p, r as Room, this.c.now()));
    const R = ROOMS[r as Room];
    return { ...this.home(p, o, [`🔨 Мастера взялись за дело: ${R.name.toLowerCase()}, ур. ${l}`, `Будет готово через ${span(roomCost(l).min * MIN)}`]), snack: `Готово через ${span(roomCost(l).min * MIN)}` };
  }

  async homeGet(u: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => collectHome(p, this.c.now()));
    return { ...this.home(p, o, ["🧺 Урожай собран:", ...(r.herb ? [`+${r.herb} 🌿 трав`] : []), ...(r.ore ? [`+${r.ore} ⛏ руды`] : [])]), snack: "Собрано!" };
  }

  // ---------- контракты ----------

  contracts(p: Player, o?: number, prefix: string[] = []): View {
    const c = contracts(p, this.c.now());
    const lines = [...this.pre(prefix), "🎯 Контракты недели", "Охота на чудищ в походах. Автобой не считается.", ""];
    const claim: Button[] = [];
    c.l.forEach((x, i) => {
      const m = mobOf(x.m);
      lines.push(`${i + 1}. ${m ? `${m.emoji} ${m.name}` : "Чудище"}: ${Math.min(x.n, x.need)}/${x.need}${x.d ? " ✅" : ""}`, ...(m ? [`      где: ${m.land.emoji} ${m.land.name}`] : []), `      награда: ${fmt(contractGold(x))} 🪙, ${CONTRACT.stone} 🔮`);
      if (!x.d && x.n >= x.need) claim.push(btn.cb(`🎁 № ${i + 1}`, this.c.pl({ a: "ctC", i }, o), "positive"));
    });
    lines.push("", c.l.every((x) => x.d) ? "🏆 Все выполнены! Новые в понедельник." : `💎 За все три: +${CONTRACT.bonusGems} кристалла`);
    return { text: lines.join("\n"), kb: inline([claim, [btn.cb("⚔ В поход", this.c.pl({ a: "map" }, o), "primary")], [this.back(o)]]) };
  }

  async contractGet(u: number, i: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => claimContract(p, i, this.c.now()));
    return {
      ...this.contracts(p, o, ["🎯 Контракт закрыт!", `+${fmt(r.gold)} 🪙`, `+${CONTRACT.stone} 🔮 камень перемен`, ...(r.gems ? [`🏆 Все три: +${r.gems} 💎`] : []), ...achLines(ach)]),
      snack: `+${fmt(r.gold)} 🪙`,
    };
  }

  // ---------- комплекты и перерождение ----------

  set(p: Player, o?: number): View {
    const b = bestSet(p.data);
    return {
      text: [
        "🧩 Комплекты", "Носите вещи одной земли: у них одно слово в конце, например «Меч Бездны» и «Латы Бездны».", "",
        ...(b ? [`Собрано: ${setName(b.tier)}, ${b.n}/${SLOTS.length}`] : ["Пока ничего не надето."]), "",
        ...SET_BONUS.map((x) => `${b && b.n >= x.n ? "✅" : "⬜"} ${x.n} вещей${x.n < 5 ? "и" : ""}: ${modText(x.mod)}`.replace("вещейи", "вещи")), "",
        "Сейчас надето:",
        ...SLOTS.map((s) => `${SLOT_INFO[s].emoji} ${p.data.eq[s] ? `${p.data.eq[s]!.name}${b && b.n > 1 && p.data.eq[s]!.tier === b.tier ? " ✅" : ""}` : "-"}`),
      ].join("\n"),
      kb: inline([[btn.cb("🎒 Сумка", this.c.pl({ a: "bag" }, o)), btn.cb("🏪 Лавка", this.c.pl({ a: "shop" }, o))], [btn.cb("🌟 Развитие", this.c.pl({ a: "cat", c: "dev" }, o))]]),
    };
  }

  rebirthView(p: Player, o?: number, sure = false): View {
    const n = p.data.rb ?? 0, can = p.level >= REBIRTH.level && n < REBIRTH.max;
    const back = [btn.cb(sure ? "✖ Не сейчас" : "🌟 Развитие", this.c.pl(sure ? { a: "rb" } : { a: "cat", c: "dev" }, o))];
    if (sure && can) {
      return {
        text: ["♻ Точно переродиться?", "", `Уровень ${p.level} станет 1. Вернуть его нельзя, только набрать заново.`, "", "Место в топе по уровню тоже опустится."].join("\n"),
        kb: inline([[btn.cb("♻ Да, переродиться", this.c.pl({ a: "rbY" }, o), "negative")], back]),
      };
    }
    return {
      text: [
        "♻ Перерождение", `⭐ Звёзд: ${n}/${REBIRTH.max}`, "",
        `С ${REBIRTH.level} уровня герой может начать путь заново и получить звезду.`, "",
        "Каждая звезда навсегда:", "• +5% здоровья, атаки и защиты", "• +10% опыта и золота", "",
        "Останется:", "• надетые вещи и сумка", "• золото, кристаллы, питомцы, дом", "• таланты и достижения", "",
        "Обнулится:", "• уровень и опыт", "• доступ к дальним землям, пока не дорастёте", "",
        "Снятую сильную вещь снова надеть можно только на её уровне.",
        ...(can ? [] : ["", n >= REBIRTH.max ? "🏆 Все звёзды собраны!" : `🔒 Ваш уровень: ${p.level}`]),
      ].join("\n"),
      kb: inline([...(can ? [[btn.cb("♻ Переродиться", this.c.pl({ a: "rb", s: 1 }, o), "primary")]] : []), back]),
    };
  }

  async rebirthDo(u: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, rebirth);
    const v = this.rebirthView(p, o);
    return { ...v, text: [`⭐ Герой переродился! Звёзд: ${r}`, ...achLines(ach), ...SEP, v.text].join("\n"), kb: inline([[this.next()], [btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))]]), snack: "Новый путь начался!" };
  }

  /** Маршруты раздела; undefined - не наша кнопка. */
  route(u: number, p: Player, a: string, x: Record<string, unknown>, o?: number): View | Promise<View> | undefined {
    switch (a) {
      case "act0": return this.menu(p, o);
      case "fsh": return this.fishing(p, o);
      case "fsC": return this.cast(u, o);
      case "fsP": return this.pull(u, String(x.x), o);
      case "fsS": return this.sell(u, o);
      case "fsR": return this.catches(p, o);
      case "pf": return this.feed(u, String(x.x), o);
      case "ex": return this.trip(p, o, [], x.t === undefined ? undefined : String(x.t));
      case "exG": return this.tripStart(u, String(x.t), Number(x.h), o);
      case "exC": return this.tripClaim(u, o);
      case "hs": return this.home(p, o);
      case "hsU": return this.homeUp(u, String(x.r), o);
      case "hsG": return this.homeGet(u, o);
      case "ct": return this.contracts(p, o);
      case "ctC": return this.contractGet(u, Number(x.i), o);
      case "set": return this.set(p, o);
      case "rb": return this.rebirthView(p, o, !!x.s);
      case "rbY": return this.rebirthDo(u, o);
    }
  }
}
