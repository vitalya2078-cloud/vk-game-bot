// Занятия героя: рыбалка, дом, контракты, комплекты, перерождение, корм питомцам.

import { LOCATIONS, NAMED, NAMED_SETS, Slot, SLOTS, SLOT_INFO, TIER_WORDS } from "./content.ts";
import { bump, addToInventory, addXp, craftCost, free, GameError, gatherYield, Item, makeItem, Player, randInt, Rng, rollRarity, stats, tierForLevel } from "./engine.ts";
import { weekId } from "./event.ts";
import { achLines, Ctx } from "./features.ts";
import {
  bestSet, CONTRACT, FISH, FISHING, FishDef, HOME, HOME_TAX, homeStock, roomSum, taxLeft, taxNeeded, taxSync, tidyBonus, tidyNow, homeSync, kg, modText, PET, petLevel, petMod, petNeed, Pull, PULL_KEYS, PULLS, REBIRTH, tripsOf,
  Room, ROOM_KEYS, roomCost, roomLevel, ROOMS, bestNamed, landSet, namedSet, setName, SetStep, TRIP,
} from "./meta3.ts";
import { CALM, calmXp, isCalm } from "./calm.ts";
import { isOpen } from "./levels.ts";
import { deed, deedLine } from "./energy.ts";
import { givePet, mskDay, questProgress, questReward } from "./progress.ts";
import { btn, Button, fmt, inline, daysN } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000, DAY = 1440 * MIN;
const SEP = ["", "━━━━━━━━━━━━"];

export const LIFE_WORDS: Record<string, string> = {
  "занятия": "act0", "рыбалка": "fsh", "рыбачить": "fsh", "удочка": "fsh", "дом": "hs", "домик": "hs", "налог": "hsT", "налоги": "hsT",
  "экспедиция": "ex", "экспедиции": "ex", "контракты": "ct", "контракт": "ct", "комплект": "set", "комплекты": "set", "набор": "set",
  "перерождение": "rb", "переродиться": "rb", "кормить": "pets", "покормить": "pets", "походы питомцев": "ex", "поход питомца": "ex",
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

export interface Catch { free?: boolean; right: Pull; ok: boolean; fish?: FishDef; g?: number; record?: boolean; first?: boolean; gold?: number; xp?: number; chest?: { gold: number; ore: number }; stone?: boolean; cat?: boolean }

export function pullRod(p: Player, x: Pull, rng: Rng, now: number): Catch {
  const f = fishSync(p, now);
  if (!f.q) throw new GameError("Сначала забросьте удочку.");
  bump(p, "fish");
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
  // герой без ограничений ловит сколько хочет, но сверх дневной нормы - только ради рекордов
  const day = mskDay(now);
  if (f.d?.d !== day) f.d = { d: day, n: 0 };
  const paid = !free(p) || ++f.d.n <= FISHING.paid;
  Object.assign(out, { fish: def, g, gold: paid ? gold : 0, ...(paid ? {} : { free: true }), first: !f.rec[def.id], record: g > (f.rec[def.id] ?? 0) });
  if (out.record) f.rec[def.id] = g;
  f.got++;
  if (f.got >= FISHING.catAfter) out.cat = givePet(p, "cat");
  if (!paid) return out;
  f.n++;
  f.v += gold;
  out.xp = calmXp(p, CALM.fish, now);
  if (rng() < FISHING.chest) {
    out.chest = { gold: Math.round((6 + p.level * 4.5) * 5), ore: 3 };
    p.gold += out.chest.gold;
    p.data.mats.ore += 3;
  }
  if (rng() < FISHING.stone) {
    out.stone = true;
    p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
  }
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

/** Начать стройку. Комната заработает, когда мастера закончат (homeSync). */
export function buildRoom(p: Player, r: Room, now: number): number {
  if (!ROOMS[r]) throw new GameError("Такой комнаты нет.");
  homeSync(p.data, now);
  const b = p.data.home?.b;
  if (p.data.home?.st === 2) throw new GameError("Дом опечатан. Заплатите налог, и мастера вернутся.");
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

/** Переродившийся уже доказал свой уровень: стройка для него открыта. Мирному герою первые комнаты доступны сразу. */
const heroFor = (p: Player) => (p.data.rb ? Math.max(p.level, REBIRTH.level) : isCalm(p) ? Math.max(p.level, HOME.level) : p.level);

/** Можно ли сейчас что-то построить. */
export function canBuild(p: Player): boolean {
  return !p.data.home?.b && p.data.home?.st !== 2 && ROOM_KEYS.some((r) => {
    const n = roomLevel(p.data, r) + 1, c = roomCost(n);
    return n <= HOME.max && heroFor(p) >= c.hero && p.gold >= c.gold && p.data.mats.ore >= c.ore;
  });
}

export function collectHome(p: Player, now: number): { herb: number; ore: number; xp: number } {
  const s = homeStock(p.data, now);
  if (s.herb + s.ore <= 0) throw new GameError(p.data.home?.st === 2 ? "Дом опечатан, урожай не растёт. Заплатите налог." : "Урожай ещё не созрел. Загляните позже.");
  p.data.mats.herb += s.herb;
  p.data.mats.ore += s.ore;
  p.data.home!.t = now;
  return { ...s, xp: calmXp(p, Math.min(CALM.cropMax, (s.herb + s.ore) * CALM.crop), now) };
}

/** Налог за неделю: уровень героя и комнаты. */
export const homeTax = (p: Player) => questReward(p.level).gold * roomSum(p.data);
/** Долгий срок: дни, а меньше суток - часы. */
const days = (ms: number) => ms >= DAY ? daysN(Math.ceil(ms / DAY)) : span(ms);
export const taxOpen = (p: Player) => taxNeeded(p.data, p.level);
/** Можно ли платить сейчас: вперёд - не больше чем на две недели. */
export const taxDue = (p: Player, now: number) => taxOpen(p) && (p.data.home?.tx?.e ?? 0) - now <= HOME_TAX.days * DAY;

export function payTax(p: Player, now: number, seen: number): { gold: number; until: number } {
  homeSync(p.data, now);
  taxSync(p.data, p.level, now);
  if (!taxOpen(p)) throw new GameError(`Налог платят с ${HOME_TAX.level} уровня, когда в доме есть ${HOME_TAX.rooms} уровней комнат.`);
  if (!taxDue(p, now)) throw new GameError("Уже оплачено вперёд. Загляните позже.");
  const gold = homeTax(p), h = p.data.home!;
  if (seen !== gold) throw new GameError("Сумма изменилась. Откройте налог заново.");
  if (p.gold < gold) throw new GameError(`Не хватает золота: нужно ${fmt(gold)} 🪙, у вас ${fmt(p.gold)}.`);
  p.gold -= gold;
  if (h.tx && now < h.tx.e) h.tx = { f: h.tx.f, e: h.tx.e + HOME_TAX.days * DAY };
  else {
    // старый срок прошёл: урожай по нему убираем в запасы, новый считается с нуля
    const s = homeStock(p.data, now);
    p.data.mats.herb += s.herb;
    p.data.mats.ore += s.ore;
    if (s.herb + s.ore > 0 || h.st) h.t = now; // время под печатью урожаем не станет
    h.tx = { f: now, e: now + HOME_TAX.days * DAY };
  }
  taxSync(p.data, p.level, now);
  return { gold, until: h.tx.e };
}

/** Контракты недели: три чудища из открытых земель. Старые с понедельника сменяются. */
export function contracts(p: Player, now: number): NonNullable<Player["data"]["ct"]> {
  const w = weekId(now);
  // до открытия раздела охота не идёт: иначе весть о награде ведёт в закрытое
  if (!isOpen(p, "ct")) return { w, l: [] };
  if (p.data.ct?.w === w && !(p.data.ct.l.length && p.data.ct.l[0].lv < CONTRACT.minLevel && p.level >= CONTRACT.minLevel)) return p.data.ct;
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

export const mobOf = (key: string) => LOCATIONS.flatMap((l) => l.mobs.map((m) => ({ ...m, land: l }))).find((m) => m.key === key);

const setLines = (l: SetStep[], n: number) => l.map((x) => `${n >= x.n ? "✅" : "⬜"} ${x.n} ${x.n < 5 ? "вещи" : "вещей"}: ${modText(x.mod)}`);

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
    this.fresh(p);
    const now = this.c.now(), d = p.data;
    const stock = homeStock(d, now), ct = contracts(p, now).l.filter((x) => !x.d && x.n >= x.need).length;
    const on = tripsOf(d), back = on.filter((t) => now >= t.e).length;
    const trip = back ? `❗ вернулись: ${back}` : on.length ? `в пути ${on.length}, ближайший через ${span(Math.min(...on.map((t) => t.e)) - now)}` : "питомцы принесут ресурсы";
    const gift = now - (d.daily?.last ?? 0) >= 20 * 3_600_000, qr = d.q?.list.filter((k) => !k.done && questProgress(p, k) >= k.need).length ?? 0;
    const mark = (x: unknown) => (x ? " ❗" : "");
    const b = (l: string, a: string, on?: unknown) => btn.cb(l + mark(on), this.c.pl({ a }, o), on ? "positive" : "secondary");
    return {
      text: [
        "📜 Дела", "Всё это не тратит энергию. ❗ - можно забрать.", "",
        `🎁 Дар - ${gift ? "❗ подарок дня ждёт" : "сегодня получен"}`,
        `🧭 Сегодня - ${qr ? `❗ готово: ${qr}` : "пять дел на день"}`,
        `🎯 Контракты - охота недели${ct ? ` ❗ готово: ${ct}` : ""}`,
        `🎣 Рыбалка - наживок: ${free(p) ? "без счёта" : `${baitLeft(p, now)}/${FISHING.bait}`}`,
        `🐾 Вылазки питомцев - ${trip}`,
        `🏡 Дом - ${d.home?.st === 2 ? "🔒 опечатан за неуплату" : d.home?.st === 1 ? "🕸 запущен, пора платить налог" : stock.herb + stock.ore ? "❗ урожай созрел" : d.home?.b ? `стройка, ещё ${span(d.home.b.e - now)}` : d.home ? "комнаты и бонусы" : "постройте свой"}`,
        "⛏ Промысел - руда и травы",
        "📆 Путь месяца - награды за дела",
        "💼 Своё дело - работа, ферма, бизнес",
      ].join("\n"),
      kb: inline([
        [b("🎁 Дар", "daily", gift), b("🧭 Сегодня", "q", qr)],
        [b("🎯 Контракты", "ct", ct), b("⛏ Промысел", "gather", d.gather && now >= d.gather.end)],
        [b("🎣 Рыбалка", "fsh"), b("🏡 Дом", "hs", stock.herb + stock.ore)],
        [b("🐾 Вылазки", "ex", back), b("📆 Путь", "way")],
        [b("💼 Своё дело", "bz")],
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
    if (!Object.hasOwn(PULLS, x)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      const r = pullRod(p, x as Pull, this.c.rng, this.c.now());
      return { ...r, en: r.ok ? deed(p, "f", this.c.now()) : 0 };
    });
    if (!r.ok) return { ...this.fishing(p, o, ["💦 Сорвалась!", `Запомните: ${PULLS[r.right].tip.replace(": ", ", ")}.`]), snack: "Сорвалась!" };
    const f = r.fish!;
    return {
      ...this.fishing(p, o, [
        `${f.e} ${f.name}!`, `⚖ Вес: ${kg(r.g!)}${r.first ? " (новый вид!)" : r.record ? " (рекорд!)" : ""}`, r.free ? "🎭 Дневная норма позади: рыбу отпустили" : `🪙 Цена: ${fmt(r.gold!)}`, ...(r.xp ? [`✨ Опыт: +${fmt(r.xp)}`] : []),
        ...deedLine(r.en),
        ...(r.chest ? ["", "🧰 На крючке ещё и сундучок:", `+${fmt(r.chest.gold)} 🪙`, `+${r.chest.ore} ⛏ руды`] : []),
        ...(r.stone ? ["🔮 В рыбе блеснул камень перемен!"] : []),
        ...(r.cat ? ["", "🐈 На запах рыбы пришёл Рыжий кот и остался с вами!"] : []),
        ...achLines(ach),
      ]),
      snack: `${f.name}, ${kg(r.g!)}`,
    };
  }

  catches(p: Player, o?: number): View {
    const rec = p.data.fish?.rec ?? {}, left = FISH.filter((f) => !rec[f.id]).length;
    return {
      text: [
        "📖 Мой улов", `Всего поймано: ${p.data.fish?.got ?? 0}`, "",
        ...FISH.filter((f) => rec[f.id]).map((f) => `${f.e} ${f.name}\n      рекорд: ${kg(rec[f.id])}`),
        ...(left ? [...(left < FISH.length ? [""] : []), `❔ Ждут в реке: ${left} из ${FISH.length}`] : []),
      ].join("\n"),
      kb: inline([[btn.cb("◀ К рыбалке", this.c.pl({ a: "fsh" }, o))]]),
    };
  }

  async sell(u: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, sellFish);
    return { ...this.fishing(p, o, [`💰 Улов продан: ${r.n} шт.`, `+${fmt(r.gold)} 🪙`, ...achLines(ach)]), snack: `+${fmt(r.gold)} 🪙` };
  }

  // ---------- дом ----------

  /** Дом коротко: комната - одна строка. Цена, время и стройка - на экране комнаты. */
  home(p: Player, o?: number, prefix: string[] = []): View {
    const now = this.c.now(), d = p.data, s = homeStock(d, now), b = d.home?.b;
    const lines = [...this.pre(prefix), "🏡 Дом героя", "", ...this.taxState(p)];
    if (b) lines.push(`🔨 Строится: ${ROOMS[b.r].name.toLowerCase()}, ур. ${roomLevel(d, b.r) + 1}`, `⏳ Осталось: ${span(b.e - now)}`, "");
    if (s.herb + s.ore) lines.push("🧺 Созрело:", ...(s.herb ? [`+${s.herb} 🌿 трав`] : []), ...(s.ore ? [`+${s.ore} ⛏ руды`] : []), "");
    const can = (r: Room) => {
      const n = roomLevel(d, r) + 1, c = roomCost(n);
      return !b && d.home?.st !== 2 && n <= HOME.max && heroFor(p) >= c.hero && p.gold >= c.gold && d.mats.ore >= c.ore;
    };
    for (const r of ROOM_KEYS) {
      const R = ROOMS[r], l = roomLevel(d, r);
      lines.push(`${R.e} ${R.name}: ${l ? R.gives(l) : "не построено"}`);
    }
    if (tidyNow(d)) lines.push("", `✨ Дом ухожен ещё ${days(d.home!.tx!.e - now)}`);
    if (ROOM_KEYS.some(can)) lines.push("", "Зелёная кнопка: хватает на стройку.");
    const top = [
      ...(s.herb + s.ore ? [btn.cb("🧺 Собрать", this.c.pl({ a: "hsG" }, o), "positive")] : []),
      ...(taxOpen(p) ? [btn.cb("🕯 Налог", this.c.pl({ a: "hsT" }, o), tidyNow(d) ? "secondary" : d.home?.st ? "positive" : "primary")] : []),
    ];
    const rooms = ROOM_KEYS.map((r) => btn.cb(`${ROOMS[r].e} ${r === "hall" ? "Трофеи" : ROOMS[r].name}`, this.c.pl({ a: "hsR", r }, o), can(r) ? "positive" : "secondary"));
    const rows: Button[][] = top.length ? [top] : [];
    for (let i = 0; i < rooms.length; i += 2) rows.push(rooms.slice(i, i + 2));
    return { text: lines.join("\n"), kb: inline([...rows, [this.back(o)]]) };
  }

  /** Дом на эту минуту: стройка и налог могли измениться, пока игрок не заходил. */
  private fresh(p: Player): Player {
    homeSync(p.data, this.c.now());
    taxSync(p.data, p.level, this.c.now());
    return p;
  }

  /** Что с домом, если налог не платят. */
  private taxState(p: Player): string[] {
    const d = p.data, left = taxLeft(d, this.c.now());
    if (!taxOpen(p) || tidyNow(d)) return [];
    if (d.home?.st === 2) return ["🔒 Дом опечатан за неуплату", "      бонусы и урожай не работают", "      заплатите за неделю, и всё вернётся", ""];
    if (d.home?.st === 1) return ["🕸 Дом запущен: налог не уплачен", "      бонусы и урожай вполовину", `      опечатают через ${days(left)}`, ""];
    return ["🕯 Пора платить налог", `      дом обветшает через ${days(left)}`, ""];
  }

  /** Одна комната: что даёт, что даст дальше и сколько стоит. */
  room(p: Player, r: string, o?: number): View {
    if (!Object.hasOwn(ROOMS, r)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const k = r as Room, R = ROOMS[k], d = p.data, l = roomLevel(d, k), c = roomCost(l + 1), b = d.home?.b;
    const lines = [`${R.e} ${R.name}${l ? `, ур. ${l}` : ""}`, "", l ? `Сейчас: ${R.gives(l)}` : "Ещё не построено"];
    let go: Button | null = null;
    if (l >= HOME.max) lines.push("", "Лучше некуда: мастера только разводят руками.");
    else {
      lines.push(`На ур. ${l + 1}: ${R.gives(l + 1)}`, "");
      if (b?.r === k) lines.push("🔨 Идёт стройка", `⏳ Осталось: ${span(b.e - this.c.now())}`);
      else if (d.home?.st === 2) lines.push("🔒 Дом опечатан: сначала заплатите налог.");
      else if (heroFor(p) < c.hero) lines.push(`🔒 Откроется на ${c.hero} уровне героя`);
      else {
        lines.push(
          l ? "Улучшение:" : "Постройка:", `🪙 ${fmt(c.gold)} (у вас ${fmt(p.gold)})`, `⛏ ${c.ore} (у вас ${fmt(d.mats.ore)})`, `⏳ ${span(c.min * MIN)}`,
          ...(b ? ["", `Мастера заняты: ${ROOMS[b.r].name.toLowerCase()}, ещё ${span(b.e - this.c.now())}`] : []),
        );
        if (!b) go = btn.cb(l ? `🔨 Улучшить до ур. ${l + 1}` : "🔨 Построить", this.c.pl({ a: "hsU", r: k }, o), p.gold >= c.gold && d.mats.ore >= c.ore ? "positive" : "secondary");
      }
    }
    return { text: lines.join("\n"), kb: inline([...(go ? [[go]] : []), [btn.cb("◀ Дом", this.c.pl({ a: "hs" }, o))]]) };
  }

  async homeUp(u: number, r: string, o?: number): Promise<View> {
    const { p, r: l } = await this.c.mutate(u, (p) => buildRoom(p, r as Room, this.c.now()));
    return { ...this.home(p, o, ["🔨 Мастера взялись за дело!"]), snack: `Готово через ${span(roomCost(l).min * MIN)}` };
  }

  /** Налог на дом: что даёт и сколько стоит. */
  tax(p: Player, o?: number, prefix: string[] = []): View {
    const now = this.c.now(), d = p.data, on = tidyNow(d), cost = homeTax(p), b = Math.round(tidyBonus(d) * 100);
    const back = btn.cb("🏡 Дом", this.c.pl({ a: "hs" }, o));
    if (!taxOpen(p)) {
      return {
        text: ["🕯 Налог на дом", "", "Откроется, когда:", `• герой дорастёт до ${HOME_TAX.level} уровня`, `• уровни комнат в сумме дадут ${HOME_TAX.rooms}, сейчас ${roomSum(d)}`].join("\n"),
        kb: inline([[back]]),
      };
    }
    return {
      text: [
        ...this.pre(prefix), "🕯 Налог на дом", "",
        ...(d.home?.st ? this.taxState(p) : []),
        "Заплатите за неделю, и слуги приведут дом в порядок:", `• +${b}% опыта`, `• +${b}% здоровья`, "• грядка и мастерская дают вдвое больше", "",
        `🪙 Цена: ${fmt(cost)}`, `🪙 С собой: ${fmt(p.gold)}`, on ? `✨ Оплачено: ещё ${days(d.home!.tx!.e - now)}` : "✨ Сейчас: не оплачено", "",
        "Если не платить:", "🕸 через неделю бонусы и урожай вполовину", "🔒 через две дом опечатают", "",
        "Комнаты не отберут, долг не копится: заплатите за одну неделю, и всё вернётся.",
      ].join("\n"),
      kb: inline([...(taxDue(p, now) ? [[btn.cb(on ? "🕯 Продлить на неделю" : "🕯 Оплатить неделю", this.c.pl({ a: "hsP", s: cost }, o), p.gold >= cost ? "positive" : "secondary")]] : []), [back]]),
    };
  }

  async taxPay(u: number, seen: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => payTax(p, this.c.now(), seen));
    return { ...this.tax(p, o, ["✨ Дом сияет чистотой!", `−${fmt(r.gold)} 🪙`]), snack: "Налог оплачен" };
  }

  async homeGet(u: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => collectHome(p, this.c.now()));
    return { ...this.home(p, o, ["🧺 Урожай собран:", ...(r.herb ? [`+${r.herb} 🌿 трав`] : []), ...(r.ore ? [`+${r.ore} ⛏ руды`] : []), ...(r.xp ? [`+${fmt(r.xp)} ✨`] : [])]), snack: "Собрано!" };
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
    return { text: lines.join("\n"), kb: inline([claim, [btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o), "primary")], [this.back(o)]]) };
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
    const b = bestSet(p.data), own = bestNamed(p.data), N = own && NAMED_SETS[own.id];
    return {
      text: [
        "🧩 Комплекты", "Два вида, бонусы складываются.", "",
        "🌍 Вещи одной земли",
        ...(b ? [`${setName(b.tier)}: ${b.n} из ${SLOTS.length}`, ...setLines(landSet(b.tier), b.n)] : ["Пока ничего не надето."]), "",
        "🎖 Именной комплект",
        ...(N ? [`${N.e} ${N.b}: ${own.n} из ${SLOTS.length}`, ...setLines(namedSet(own.id), own.n)] : [`Ни одной части. Они попадаются среди 🔵 редких вещей и лучше, а с ${NAMED.level} уровня их куёт Бран.`]), "",
        "🎽 Надето",
        ...SLOTS.map((s) => `${SLOT_INFO[s].emoji} ${p.data.eq[s]?.name ?? "-"}`),
      ].join("\n"),
      kb: inline([
        [btn.cb("🎖 Именные", this.c.pl({ a: "setL" }, o), "primary"), btn.cb("🌍 По землям", this.c.pl({ a: "setW" }, o), "primary")],
        [btn.cb("🎒 Сумка", this.c.pl({ a: "bag" }, o)), btn.cb("⚒ Кузница", this.c.pl({ a: "forge" }, o))],
      ]),
    };
  }

  /** Комплекты земель: что даёт каждая из открытых. */
  landSets(p: Player, o?: number): View {
    const open = LOCATIONS.filter((l) => p.level >= l.minLevel || p.data.rb), next = LOCATIONS.find((l) => !open.includes(l));
    const list = open.slice(-5);
    return {
      text: [
        "🌍 Комплекты земель", "Слово в конце названия выдаёт, откуда вещь: «Меч Бездны», «Латы Бездны».", "",
        ...list.flatMap((l) => [`${l.emoji} ${l.name}: вещи ${TIER_WORDS[l.tier - 1]}`, ...landSet(l.tier).map((x) => `      ${x.n} ${x.n < 5 ? "вещи" : "вещей"}: ${modText(x.mod)}`)]),
        ...(next ? ["", `🔒 ${next.name}: с ${next.minLevel} уровня`] : []),
      ].join("\n"),
      kb: inline([[btn.cb("◀ Комплекты", this.c.pl({ a: "set" }, o))]]),
    };
  }

  /** Именные комплекты: сначала подходящие классу. */
  namedList(p: Player, page: number, o?: number): View {
    const ids = Object.keys(NAMED_SETS), mine = (id: string) => NAMED_SETS[id].for.includes(p.cls);
    const all = [...ids.filter(mine), ...ids.filter((x) => !mine(x))], per = 6, last = Math.ceil(all.length / per) - 1;
    const pg = Math.max(0, Math.min(last, Math.floor(page) || 0)), list = all.slice(pg * per, pg * per + per);
    const n = (id: string) => SLOTS.filter((s) => p.data.eq[s]?.st === id).length;
    const b = list.map((id) => btn.cb(`${NAMED_SETS[id].e} ${NAMED_SETS[id].b}`, this.c.pl({ a: "setV", s: id }, o), n(id) ? "positive" : "secondary"));
    return {
      text: [
        `🎖 Именные комплекты, лист ${pg + 1} из ${last + 1}`, "⭐ подходит вашему классу", "",
        ...list.flatMap((id) => [`${NAMED_SETS[id].e} ${NAMED_SETS[id].b}${mine(id) ? " ⭐" : ""}${n(id) ? `, надето ${n(id)}` : ""}`, `      за все шесть: ${modText(namedSet(id)[2].mod)}`]),
      ].join("\n"),
      kb: inline([b.slice(0, 2), b.slice(2, 4), b.slice(4, 6), [
        pg < last ? btn.cb("▶ Ещё", this.c.pl({ a: "setL", pg: pg + 1 }, o)) : btn.cb("◀ Назад", this.c.pl({ a: "setL", pg: pg - 1 }, o)), btn.cb("🧩 Комплекты", this.c.pl({ a: "set" }, o)),
      ]]),
    };
  }

  /** Один именной комплект: бонусы, что собрано, ковка недостающей части. */
  namedView(p: Player, id: string, o?: number): View {
    const S = Object.hasOwn(NAMED_SETS, id) ? NAMED_SETS[id] : undefined;
    if (!S) return this.namedList(p, 0, o);
    const c = craftCost(p, id), on = SLOTS.filter((s) => p.data.eq[s]?.st === id), bag = (s: Slot) => p.data.inv.filter((x) => x.slot === s && x.st === id).length;
    const can = p.level >= NAMED.level;
    const b = SLOTS.map((s) => btn.cb(`${SLOT_INFO[s].emoji} ${SLOT_INFO[s].name.split(" ")[0]}`, this.c.pl({ a: "cgV", s, st: id }, o), on.includes(s) ? "secondary" : "primary"));
    return {
      text: [
        `${S.e} ${S.b} комплект`, `Вещи ${S.of}.`, "", ...setLines(namedSet(id), on.length), "",
        ...SLOTS.map((s) => `${SLOT_INFO[s].emoji} ${SLOT_INFO[s].name}: ${on.includes(s) ? "надето ✅" : bag(s) ? "есть в сумке" : "нет"}`), "",
        ...(can ? ["⚒ Бран скуёт часть на выбор, не хуже 🔵 редкой:", `      ⛏ ${fmt(c.ore)} руды (есть ${fmt(p.data.mats.ore)})`, `      🪙 ${fmt(c.gold)} золота (есть ${fmt(p.gold)})`, `      🔮 ${c.stone} камня (есть ${p.data.mats.stone ?? 0})`] : [`🔒 Бран куёт такие с ${NAMED.level} уровня.`]),
      ].join("\n"),
      kb: inline([...(can ? [b.slice(0, 3), b.slice(3)] : []), [btn.cb("◀ Именные", this.c.pl({ a: "setL" }, o)), btn.cb("🧩 Комплекты", this.c.pl({ a: "set" }, o))]]),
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
      case "hs": return this.home(this.fresh(p), o);
      case "hsR": return this.room(this.fresh(p), String(x.r), o);
      case "hsU": return this.homeUp(u, String(x.r), o);
      case "hsT": return this.tax(this.fresh(p), o);
      case "hsP": return this.taxPay(u, Number(x.s), o);
      case "hsG": return this.homeGet(u, o);
      case "ct": return this.contracts(p, o);
      case "ctC": return this.contractGet(u, Number(x.i), o);
      case "set": return this.set(p, o);
      case "setW": return this.landSets(p, o);
      case "setL": return this.namedList(p, Number(x.pg ?? 0), o);
      case "setV": return this.namedView(p, String(x.s), o);
      case "rb": return this.rebirthView(p, o, !!x.s);
      case "rbY": return this.rebirthDo(u, o);
    }
  }
}
