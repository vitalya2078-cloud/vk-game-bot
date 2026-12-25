// Торговый квартал: эликсиры, ресурсы с ценой дня, сундуки за золото, роскошь, гномий банк.
// Зелья, снаряжение и товар дня - в bot.ts. Всё только за игровое золото, цены растут вместе с героем.

import { addToInventory, free, GameError, invMax, Item, makeItem, Player, potionPrice, Rng, seeded, shopGearPrice, tierForLevel } from "./engine.ts";
import { mskDay, questReward } from "./progress.ts";
import { EXTRA_TITLES } from "./meta2.ts";
import { btn, Button, fmt, inline, Payload } from "./vk.ts";
import { randInt } from "./engine.ts";
import type { SocialCtx } from "./social.ts";
import type { View } from "./bot.ts";
import type { Slot } from "./content.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;

/** Мера цен: золото за одно задание дня на этом уровне. */
export const unit = (p: Player) => questReward(p.level).gold;

export type Elixir = "xp" | "atk" | "hp";
export const ELIXIRS: Record<Elixir, { name: string; e: string; mod: number; about: string; k: number }> = {
  xp: { name: "Эликсир мудрости", e: "📘", mod: 0.2, about: "+20% опыта", k: 1.5 },
  atk: { name: "Эликсир мощи", e: "💪", mod: 0.1, about: "+10% атаки", k: 1.5 },
  hp: { name: "Эликсир стойкости", e: "🛡", mod: 0.15, about: "+15% здоровья", k: 1.2 },
};
export const ELIXIR = { hours: 2, max: 8 };

export type Mat = "ore" | "herb" | "stone";
export const MATS: Record<Mat, { name: string; e: string; lots: [number, number]; day: number }> = {
  ore: { name: "Руда", e: "⛏", lots: [10, 50], day: 100 },
  herb: { name: "Травы", e: "🌿", lots: [10, 50], day: 100 },
  stone: { name: "Камни перемен", e: "🔮", lots: [1, 3], day: 3 },
};
/** Скупщик платит эту долю цены дня: перепродажа между днями невыгодна при любых ценах. */
export const RESALE = 0.45;

export type Chest = "wood" | "iron" | "royal";
export const CHESTS: Record<Chest, { name: string; e: string; k: number; level: number; day?: number; odds: [string, number][] }> = {
  wood: { name: "Деревянный сундук", e: "📦", k: 1, level: 1, odds: [["gold", 35], ["pot", 30], ["mat", 20], ["r1", 15]] },
  iron: { name: "Железный сундук", e: "🧰", k: 4, level: 5, odds: [["gold", 35], ["pot", 15], ["mat", 25], ["r2", 25]] },
  royal: { name: "Королевский сундук", e: "👑", k: 15, level: 15, day: 1, odds: [["gold", 35], ["mat", 20], ["r2", 30], ["r3", 15]] },
};
const ODD: Record<string, string> = { gold: "🪙 золото", pot: "🧪 зелья", mat: "⛏ ресурсы", r1: "🟢 вещь", r2: "🔵 вещь", r3: "🟣 вещь" };

export const BAG_UP = [5_000, 15_000, 40_000, 100_000, 250_000];
export const LUXURY: { t: string; price: number }[] = [{ t: "rich1", price: 50_000 }, { t: "rich2", price: 250_000 }, { t: "rich3", price: 1_000_000 }];

export const BANK = { rate: 0.01, days: 7, min: 10 };

// ================= правила =================

function hash(s: string): number {
  let h = 7;
  for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return h;
}

export type Good = `e:${Elixir}` | `c:${Chest}`;
const GOODS: Good[] = ["e:xp", "c:wood", "e:atk", "c:iron", "e:hp", "c:royal"];
/** Скидка дня: один товар на 30% дешевле. */
export const saleOf = (day: string): Good => GOODS[Math.floor(seeded(hash(`sale${day}`))() * GOODS.length)];

export function goodPrice(p: Player, g: Good, day: string): number {
  const k = g[0] === "e" ? ELIXIRS[g.slice(2) as Elixir].k : CHESTS[g.slice(2) as Chest].k;
  return Math.round(unit(p) * k * (saleOf(day) === g ? 0.7 : 1));
}

/** Цена ресурса сегодня: плавает от 0,8 до 1,25 обычной. */
export function matPrice(p: Player, m: Mat, day: string): { buy: number; sell: number; f: number } {
  const f = 0.8 + 0.45 * seeded(hash(m + day))();
  const base = m === "ore" ? 12 : m === "herb" ? 8 : 200 + p.level * 10;
  const buy = Math.max(2, Math.round(base * f));
  return { buy, sell: Math.floor(buy * RESALE), f };
}

const boughtToday = (p: Player, m: string, day: string) => p.data.eco?.d === day ? p.data.eco.n[m] ?? 0 : 0;
function markBought(p: Player, m: string, n: number, day: string): void {
  if (p.data.eco?.d !== day) p.data.eco = { d: day, n: {} };
  p.data.eco!.n[m] = (p.data.eco!.n[m] ?? 0) + n;
}

function pay(p: Player, price: number, seen?: number): void {
  if (seen !== undefined && Number.isFinite(seen) && seen !== price) throw new GameError("Цена обновилась. Откройте товар заново.");
  if (p.gold < price) throw new GameError(`Не хватает золота: нужно ${fmt(price)} 🪙`);
  p.gold -= price;
}

export function buyElixir(p: Player, k: Elixir, now: number, seen?: number): number {
  if (!Object.hasOwn(ELIXIRS, k)) throw new GameError("Нет такого товара.");
  const cur = Math.max(now, p.data.bf?.[k] ?? 0);
  if (cur + ELIXIR.hours * HOUR > now + ELIXIR.max * HOUR) throw new GameError(`Запас действия - до ${ELIXIR.max} ч. Подождите немного.`);
  const price = goodPrice(p, `e:${k}`, mskDay(now));
  pay(p, price, seen);
  p.data.bf = { ...p.data.bf, [k]: cur + ELIXIR.hours * HOUR };
  return price;
}

export function tradeMat(p: Player, m: Mat, n: number, day: string, seen?: number): number {
  if (!Object.hasOwn(MATS, m) || !Number.isInteger(n) || !n) throw new GameError("Нет такого товара.");
  const pr = matPrice(p, m, day), have = p.data.mats[m] ?? 0;
  if (seen !== undefined && Number.isFinite(seen) && seen !== pr.buy) throw new GameError("Цена обновилась. Откройте товар заново.");
  if (n > 0) {
    const left = MATS[m].day - boughtToday(p, m, day);
    if (n > left) throw new GameError(`Сегодня можно купить ещё ${Math.max(0, left)}.`);
    pay(p, pr.buy * n);
    markBought(p, m, n, day);
    p.data.mats[m] = have + n;
    return -pr.buy * n;
  }
  if (have < -n) throw new GameError(`Столько нет: есть ${have}.`);
  p.data.mats[m] = have + n;
  p.gold += pr.sell * -n;
  return pr.sell * -n;
}

export interface Loot { text: string; item?: Item }
export function openChest(p: Player, k: Chest, day: string, rng: Rng, seen?: number): Loot {
  if (!Object.hasOwn(CHESTS, k)) throw new GameError("Нет такого товара.");
  const c = CHESTS[k];
  if (p.level < c.level) throw new GameError(`Этот сундук продают с ${c.level} уровня.`);
  if (c.day && !free(p) && boughtToday(p, `c${k}`, day) >= c.day) throw new GameError("Сегодня такой сундук уже куплен. Завтра будет новый.");
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна - продайте лишнее.");
  const full = Math.round(unit(p) * c.k);
  pay(p, goodPrice(p, `c:${k}`, day), seen);
  markBought(p, `c${k}`, 1, day);
  let x = rng() * 100, what = c.odds[0][0];
  for (const [id, w] of c.odds) {
    what = id;
    if ((x -= w) < 0) break;
  }
  if (what === "gold") {
    const g = Math.round(full * (0.5 + rng() * 0.8));
    p.gold += g;
    return { text: `🪙 Золото: ${fmt(g)}` };
  }
  if (what === "pot") {
    const big = Math.max(1, Math.min(8, Math.round(full * 0.6 / (potionPrice(p.level, "small", p.data.wv) + potionPrice(p.level, "big", p.data.wv))))), small = Math.max(1, Math.min(12, big));
    p.data.potions.big += big;
    p.data.potions.small += small;
    return { text: `🧪 Зелья: ${small} малых, ${big} больших` };
  }
  if (what === "mat") {
    const m: Mat = k === "wood" || rng() < 0.6 ? (rng() < 0.5 ? "ore" : "herb") : "stone";
    const n = Math.max(1, Math.round(full * 0.7 / matPrice(p, m, day).buy));
    p.data.mats[m] = (p.data.mats[m] ?? 0) + n;
    return { text: `${MATS[m].e} ${MATS[m].name}: ${fmt(n)}` };
  }
  const slots: Slot[] = ["weapon", "offhand", "armor", "gloves", "boots", "amulet"];
  const item = makeItem(p, rng, slots[randInt(rng, 0, 5)], p.level, tierForLevel(p.level), Number(what[1]), "own");
  addToInventory(p, item);
  return { text: "", item };
}

export function buyBag(p: Player, i: number): void {
  const n = p.data.bagX ?? 0;
  if (n >= BAG_UP.length) throw new GameError("Сумка уже самая большая.");
  if (i !== n) throw new GameError("Это расширение уже куплено.");
  pay(p, BAG_UP[n]);
  p.data.bagX = n + 1;
}

export function buyTitle(p: Player, t: string): void {
  const x = LUXURY.find((l) => l.t === t);
  if (!x) throw new GameError("Нет такого товара.");
  if (p.data.xt?.includes(t)) throw new GameError("Этот титул уже ваш.");
  pay(p, x.price);
  p.data.xt = [...(p.data.xt ?? []), t];
  p.data.title = `x:${t}`;
}

/** Проценты за полные сутки. Начисляются не больше чем за BANK.days дней отсутствия. */
export function bankSync(p: Player, now: number): number {
  const b = p.data.bnk;
  if (!b) return 0;
  const days = Math.floor((now - b.t) / DAY);
  if (days <= 0) return 0;
  let got = 0;
  for (let i = 0; i < Math.min(days, BANK.days); i++) got += Math.min(unit(p), Math.floor((b.g + got) * BANK.rate));
  b.g += got;
  b.t += days * DAY;
  b.s = (b.s ?? 0) + got;
  return got;
}

export function bankMove(p: Player, n: number, now: number): void {
  bankSync(p, now);
  const b = p.data.bnk ?? { g: 0, t: now };
  if (!Number.isInteger(n) || Math.abs(n) < 1) throw new GameError("Укажите сумму целым числом.");
  if (n > 0) {
    if (n < BANK.min) throw new GameError(`Вклад - от ${BANK.min} 🪙`);
    if (p.gold < n) throw new GameError("Столько золота с собой нет.");
    b.t = Math.round(now - (now - b.t) * b.g / (b.g + n)); // новое золото ждёт свои сутки
  } else if (b.g < -n) throw new GameError(`На вкладе только ${fmt(b.g)} 🪙`);
  p.gold -= n;
  b.g += n;
  p.data.bnk = b;
}

export const leftText = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;
};
/** Действующие эликсиры - строками. */
export const buffLines = (p: Player, now: number) => (Object.keys(ELIXIRS) as Elixir[]).filter((k) => (p.data.bf?.[k] ?? 0) > now)
  .map((k) => `${ELIXIRS[k].e} ${ELIXIRS[k].about}, ещё ${leftText(p.data.bf![k]! - now)}`);

export const ECO_WORDS: Record<string, string> = {
  "банк": "bnk", "вклад": "bnk", "эликсир": "elx", "эликсиры": "elx", "бафф": "elx", "сундук": "chs", "сундуки": "chs",
  "ресурсы": "res", "скупщик": "res", "роскошь": "lux", "зелья": "shP", "снаряжение": "bgV",
};

// ================= экраны =================

export class Economy {
  constructor(private c: SocialCtx) {}

  private day = () => mskDay(this.c.now());
  private b(label: string, a: Payload, o?: number, color?: "primary" | "positive" | "negative") {
    return btn.cb(label, this.c.pl(a, o), color);
  }
  private back(o?: number): Button {
    return this.b("◀ Лавка", { a: "shop" }, o);
  }
  private pre(x: string[]): string[] {
    return x.length ? [...x, "", "━━━━━━━━━━━━"] : [];
  }

  /** Главный экран: отделы. */
  hub(p: Player, o?: number): View {
    const day = this.day(), g = saleOf(day), id = g.slice(2);
    const s = g[0] === "e" ? ELIXIRS[id as Elixir] : CHESTS[id as Chest];
    const on = buffLines(p, this.c.now());
    return {
      text: [
        "🏪 Торговый квартал", "«Заходи, путник. У меня честные цены… почти», - щурится старый Гримс.", "",
        `🪙 Золото: ${fmt(p.gold)}`, ...(p.data.bnk?.g ? [`🏦 В банке: ${fmt(p.data.bnk.g)}`] : []), "",
        "🔥 Скидка дня 30%:", `${s.e} ${s.name} за ${fmt(goodPrice(p, g, day))} 🪙`, "",
        ...(on.length ? ["Действует сейчас:", ...on, ""] : []),
        "🧪 Зелья, ножи и свитки", "⚗ Алхимик - зелья из трав", "✨ Эликсиры - усиления на 2 часа", "🎽 Снаряжение вашего класса", "🛒 Товар дня - вещи получше",
        "🌿 Ресурсы - купить и продать", "🎁 Сундуки - что внутри, решит удача", "🏦 Банк - хранит и растит золото", "👑 Роскошь - сумка и титулы",
      ].join("\n"),
      kb: inline([
        [this.b("🧪 Зелья", { a: "shP" }, o, "primary"), this.b("✨ Эликсиры", { a: "elx" }, o, g[0] === "e" ? "positive" : undefined)],
        [this.b("🎽 Снаряжение", { a: "bgV" }, o), this.b("🛒 Товар дня", { a: "stk" }, o, "primary")],
        [this.b("🌿 Ресурсы", { a: "res" }, o), this.b("🎁 Сундуки", { a: "chs" }, o, g[0] === "c" ? "positive" : undefined)],
        [this.b("🏦 Банк", { a: "bnk" }, o), this.b("👑 Роскошь", { a: "lux" }, o)],
        [this.b("⚗ Алхимик", { a: "alch" }, o)],
      ]),
    };
  }

  private priceText(p: Player, g: Good): string {
    const day = this.day(), pr = goodPrice(p, g, day);
    return `${fmt(pr)} 🪙${saleOf(day) === g ? " 🔥 скидка 30%" : ""}`;
  }

  elixirs(p: Player, o?: number, pre: string[] = []): View {
    const now = this.c.now(), keys = Object.keys(ELIXIRS) as Elixir[];
    return {
      text: [
        ...this.pre(pre), "✨ Эликсиры", `Каждый действует ${ELIXIR.hours} часа, время складывается до ${ELIXIR.max} ч.`, "",
        ...keys.flatMap((k) => {
          const e = ELIXIRS[k], t = (p.data.bf?.[k] ?? 0) - now;
          return [`${e.e} ${e.name}: ${e.about}`, `      ${this.priceText(p, `e:${k}`)}${t > 0 ? `, действует ещё ${leftText(t)}` : ""}`];
        }),
        "", `🪙 Золото: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([...keys.map((k) => [this.b(`${ELIXIRS[k].e} Выпить: ${ELIXIRS[k].about}`, { a: "elB", k, v: goodPrice(p, `e:${k}`, this.day()) }, o, "positive")]), [this.back(o)]]),
    };
  }

  resources(p: Player, m: Mat = "ore", o?: number, pre: string[] = []): View {
    if (!Object.hasOwn(MATS, m)) m = "ore";
    const day = this.day(), keys = Object.keys(MATS) as Mat[], pr = matPrice(p, m, day), v = pr.buy, [lo, hi] = MATS[m].lots;
    const have = p.data.mats[m] ?? 0;
    return {
      text: [
        ...this.pre(pre), "🌿 Ресурсы", "Цена меняется каждый день: дёшево - запасайтесь, дорого - продавайте.", "",
        ...keys.flatMap((k) => {
          const x = matPrice(p, k, day);
          return [`${k === m ? "👉 " : ""}${MATS[k].e} ${MATS[k].name}: ${fmt(p.data.mats[k] ?? 0)}`,
            `      купить ${fmt(x.buy)} 🪙, продать ${fmt(x.sell)} 🪙 ${x.f < 0.95 ? "📉 дёшево" : x.f > 1.1 ? "📈 дорого" : "обычная цена"}`];
        }),
        "", `Сегодня можно купить ещё: ${Math.max(0, MATS[m].day - boughtToday(p, m, day))} ${MATS[m].e}`, `🪙 Золото: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([
        keys.map((k) => this.b(k === "stone" ? "🔮 Камни" : `${MATS[k].e} ${MATS[k].name}`, { a: "res", k }, o, k === m ? "primary" : undefined)),
        [this.b(`Купить ${lo}`, { a: "rsT", k: m, n: lo, v }, o, "positive"), this.b(`Купить ${hi}`, { a: "rsT", k: m, n: hi, v }, o, "positive")],
        ...(have ? [[this.b(`Продать ${Math.min(lo, have)}`, { a: "rsT", k: m, n: -Math.min(lo, have), v }, o), this.b("Продать всё", { a: "rsT", k: m, n: 0, v }, o)]] : []),
        [this.back(o)],
      ]),
    };
  }

  chests(p: Player, o?: number, pre: string[] = []): View {
    const day = this.day(), keys = (Object.keys(CHESTS) as Chest[]);
    const can = keys.filter((k) => p.level >= CHESTS[k].level);
    return {
      text: [
        ...this.pre(pre), "🎁 Сундуки", "Шансы честные и написаны под каждым.", "",
        ...keys.flatMap((k) => {
          const c = CHESTS[k];
          return [`${c.e} ${c.name}`, `      ${p.level < c.level ? `с ${c.level} уровня` : this.priceText(p, `c:${k}`)}${c.day ? ", один в день" : ""}`,
            ...c.odds.map(([id, w]) => `      ${ODD[id]}: ${w}%`)];
        }),
        "", `🪙 Золото: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([...can.map((k) => [this.b(`${CHESTS[k].e} Открыть за ${fmt(goodPrice(p, `c:${k}`, day))}`, { a: "chO", k, v: goodPrice(p, `c:${k}`, day) }, o, "positive")]),
        [this.back(o), this.b("🎒 Сумка", { a: "bag" }, o)]]),
    };
  }

  luxury(p: Player, o?: number, pre: string[] = []): View {
    const n = p.data.bagX ?? 0;
    const rest = LUXURY.filter((l) => !p.data.xt?.includes(l.t));
    return {
      text: [
        ...this.pre(pre), "👑 Роскошь", "Для тех, у кого золото звенит.", "",
        `🎒 Место в сумке: ${invMax(p)}`, `      ${n < BAG_UP.length ? `ещё +5 мест за ${fmt(BAG_UP[n])} 🪙` : "расширена до предела"}`,
        ...LUXURY.flatMap((l) => [`🎖 Титул «${EXTRA_TITLES[l.t]}»`, `      ${p.data.xt?.includes(l.t) ? "✅ ваш" : `${fmt(l.price)} 🪙`}`]),
        "", `🪙 Золото: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([
        ...(n < BAG_UP.length ? [[this.b("🎒 Расширить сумку", { a: "lxB", i: n }, o, "positive")]] : []),
        ...rest.map((l) => [this.b(`🎖 ${EXTRA_TITLES[l.t]}`, { a: "lxT", t: l.t }, o)]), [this.back(o)],
      ]),
    };
  }

  bank(p: Player, o?: number, pre: string[] = []): View {
    const b = p.data.bnk, g = b?.g ?? 0, inc = Math.min(unit(p), Math.floor(g * BANK.rate));
    const pc = (n: number, k: number) => Math.floor(n * k);
    const put = p.gold >= BANK.min * 4, take = g >= 4;
    return {
      text: [
        ...this.pre(pre), "🏦 Гномий банк", "«Золото любит тишину», - ворчит казначей Торвальд.", "",
        `💰 На вкладе: ${fmt(g)} 🪙`, `🪙 С собой: ${fmt(p.gold)}`, "",
        ...(g ? [`📈 Прибыль за сутки: ${fmt(inc)} 🪙`, `⏳ Начислят через ${leftText(b!.t + DAY - this.c.now())}`, `🧮 Всего заработано: ${fmt(b!.s ?? 0)} 🪙`, ""] : []),
        "• погибший герой теряет 10% золота, но только того, что с собой",
        `• вклад растёт на 1% в сутки, не больше ${fmt(unit(p))} 🪙 за день`, "• снять можно в любой момент", "",
        "Своя сумма: «вклад 500», «снять 500».",
      ].join("\n"),
      kb: inline([
        ...(put ? [[this.b("⬇ Половину", { a: "bkM", n: pc(p.gold, 0.5) }, o, "positive"), this.b("⬇ Положить всё", { a: "bkM", n: p.gold }, o, "positive")]] : []),
        ...(take ? [[this.b("⬆ Половину", { a: "bkM", n: -pc(g, 0.5) }, o), this.b("⬆ Снять всё", { a: "bkM", n: -g }, o)]] : []),
        [this.back(o)],
      ]),
    };
  }

  async move(u: number, n: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => bankMove(p, n, this.c.now()));
    const s = n > 0 ? `⬇ На вклад: ${fmt(n)} 🪙` : `⬆ Снято: ${fmt(-n)} 🪙`;
    return { ...this.bank(p, o, [s]), snack: s };
  }

  async route(u: number, p: Player, a: string, x: Payload, o?: number): Promise<View | null> {
    const now = this.c.now(), day = this.day();
    switch (a) {
      case "shop": return this.hub(p, o);
      case "elx": return this.elixirs(p, o);
      case "elB": {
        const k = String(x.k) as Elixir;
        const { p: q } = await this.c.mutate(u, (q) => buyElixir(q, k, now, Number(x.v)));
        return { ...this.elixirs(q, o, [`${ELIXIRS[k].e} Выпито: ${ELIXIRS[k].about}`]), snack: "Сила разливается по телу!" };
      }
      case "res": return this.resources(p, String(x.k ?? "ore") as Mat, o);
      case "rsT": {
        const k = String(x.k) as Mat;
        const { p: q, r } = await this.c.mutate(u, (q) => tradeMat(q, k, Number(x.n) || -(q.data.mats[k] ?? 0), day, Number(x.v)));
        const s = r > 0 ? `Продано: +${fmt(r)} 🪙` : `Куплено за ${fmt(-r)} 🪙`;
        return { ...this.resources(q, k, o, [s]), snack: s };
      }
      case "chs": return this.chests(p, o);
      case "chO": {
        const k = String(x.k) as Chest;
        const { p: q, r } = await this.c.mutate(u, (q) => openChest(q, k, day, this.c.rng, Number(x.v)));
        return { ...this.chests(q, o, [`${CHESTS[k].e} Сундук открыт!`, r.item ? this.c.itemLine(r.item) : r.text, ...(r.item ? ["Вещь уже в сумке."] : [])]), snack: "Крышка со скрипом поднялась" };
      }
      case "lux": return this.luxury(p, o);
      case "lxB": {
        const { p: q } = await this.c.mutate(u, (q) => buyBag(q, Number(x.i)));
        return { ...this.luxury(q, o, ["🎒 В сумке стало на 5 мест больше"]), snack: "Сумка расширена" };
      }
      case "lxT": {
        const t = String(x.t), l = LUXURY.find((i) => i.t === t);
        if (l && !x.y) {
          return { text: `🎖 Титул «${EXTRA_TITLES[t]}»\n\nЦена: ${fmt(l.price)} 🪙\nУ вас: ${fmt(p.gold)} 🪙\n\nКупить?`,
            kb: inline([[this.b("✅ Купить", { a: "lxT", t, y: 1 }, o, "positive"), this.b("◀ Назад", { a: "lux" }, o)]]) };
        }
        const { p: q } = await this.c.mutate(u, (q) => buyTitle(q, t));
        return { ...this.luxury(q, o, [`🎖 Теперь вы «${EXTRA_TITLES[t]}»!`]), snack: "Титул надет" };
      }
      case "bnk": {
        const q = p.data.bnk && now - p.data.bnk.t >= DAY ? (await this.c.mutate(u, () => {})).p : p;
        return this.bank(q, o);
      }
      case "bkM": return this.move(u, Number(x.n), o);
    }
    return null;
  }
}
