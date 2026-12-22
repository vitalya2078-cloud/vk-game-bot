// Игорный дом «Пьяный грифон» (ставки только игровым золотом, шансы видны игроку) и мини-игры на смекалку без ставок.
// Кости - в bot.ts (они есть и в беседах). Начатая партия лежит в герое: можно уйти и вернуться.
// Правила - чистые функции, выплаты проверяет tests/economy.test.ts.

import { bump, free, GameError, Player, randInt, Rng } from "./engine.ts";
import { BALANCE } from "./content.ts";
import { mskDay } from "./progress.ts";
import { baitLeft } from "./life.ts";
import { unit } from "./economy.ts";
import { btn, Button, fmt, inline, Payload } from "./vk.ts";
import type { SocialCtx } from "./social.ts";
import type { View } from "./bot.ts";

type GameState = NonNullable<Player["data"]["gm"]>;

export const STAKES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
/** Клад дракона: начальная сумма, доля каждой ставки в клад; весь клад берут со ставки full и выше. */
export const JACKPOT = { base: 10_000, feed: 0.02, full: 1000 };
/** Мини-игры: попыток в день. */
export const TRIES = 3;

// ================= ставки =================

function today(p: Player, day: string): GameState {
  const g = p.data.gm ??= {};
  if (g.d !== day) {
    g.d = day;
    g.lost = 0;
    g.f = {};
  }
  return g;
}

/** Больше этого за день не проиграть: примерно заработок одного дня. */
export const lossCap = (p: Player) => unit(p) * 20;
export const lostToday = (p: Player, day: string) => p.data.gm?.d === day ? Math.max(0, p.data.gm.lost ?? 0) : 0;
export const stakeOf = (p: Player) => p.data.gm?.st ?? 50;

/** Можно ли поставить столько сегодня. */
export function checkStake(p: Player, s: number, day: string): void {
  if (!Number.isInteger(s) || s < BALANCE.diceMin) throw new GameError(`Ставка - от ${BALANCE.diceMin} 🪙`);
  if (s > BALANCE.diceMax && !free(p)) throw new GameError(`Ставка - не больше ${fmt(BALANCE.diceMax)} 🪙`);
  if (p.gold < s) throw new GameError("Столько золота с собой нет.");
  if (!free(p) && lostToday(p, day) + s > lossCap(p)) throw new GameError("Борн: «На сегодня хватит, друг». Меньше ставка или до завтра.");
}
/** Учесть итог игры в дневном счёте (delta - изменение золота). */
export function countGame(p: Player, delta: number, day: string): void {
  const g = today(p, day);
  g.lost = (g.lost ?? 0) - delta;
}

function bet(p: Player, s: number, day: string): void {
  checkStake(p, s, day);
  p.gold -= s;
  countGame(p, -s, day);
  bump(p, "dice");
}
function win(p: Player, sum: number, day: string): void {
  p.gold += sum;
  countGame(p, sum, day);
}

// ================= руны =================

/** Символ, вес из 100, выплата за пару и за тройку (в ставках). */
export const REEL: { e: string; w: number; two: number; three: number }[] = [
  { e: "🗡", w: 30, two: 1, three: 4 }, { e: "🛡", w: 24, two: 1, three: 6 }, { e: "🧪", w: 18, two: 1, three: 10 },
  { e: "🏺", w: 12, two: 2, three: 25 }, { e: "👑", w: 8, two: 3, three: 60 }, { e: "🐉", w: 8, two: 3, three: 60 },
];
export function runes(rng: Rng): { r: number[]; k: number; jack: boolean } {
  const r = [0, 0, 0].map(() => {
    let x = rng() * 100, i = 0;
    while ((x -= REEL[i].w) >= 0 && i < REEL.length - 1) i++;
    return i;
  });
  const [a, b, c] = r;
  if (a === b && b === c) return { r, k: REEL[a].three, jack: a === 5 };
  const two = a === b || a === c ? a : b === c ? b : -1;
  return { r, k: two < 0 ? 0 : REEL[two].two, jack: false };
}

// ================= двадцать одно =================

const CARD = ["", "", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Рыцарь", "Дама", "Король", "Дракон"];
const draw = (rng: Rng) => randInt(rng, 2, 14);
/** Очки: Рыцарь, Дама и Король по 10, Дракон - 11 или 1. */
export function score(h: number[]): number {
  let s = h.reduce((a, c) => a + (c === 14 ? 11 : Math.min(c, 10)), 0);
  for (let n = h.filter((c) => c === 14).length; s > 21 && n > 0; n--) s -= 10;
  return s;
}
export type Bj = { s: number; me: number[]; foe: number[] };
/** Борн добирает до 17. Возвращает выплату в ставках: 0 - проигрыш, 1 - ничья, 2 - победа, 2.5 - 21 с раздачи. */
export function bjEnd(b: Bj, rng: Rng): number {
  const me = score(b.me);
  if (me > 21) return 0;
  while (score(b.foe) < 17) b.foe.push(draw(rng));
  const foe = score(b.foe), nat = me === 21 && b.me.length === 2, fnat = foe === 21 && b.foe.length === 2;
  if (nat !== fnat) return nat ? 2.5 : 0;
  return foe > 21 || me > foe ? 2 : me === foe ? 1 : 0;
}

// ================= гонки и лестница =================

export const RACERS: { n: string; e: string; x: number }[] = [
  { n: "Серый волк", e: "🐺", x: 2.1 }, { n: "Лунный олень", e: "🦌", x: 3.5 },
  { n: "Старый вепрь", e: "🐗", x: 6 }, { n: "Боевая улитка", e: "🐌", x: 8 },
];
export const RACE_P = (() => {
  const s = RACERS.reduce((a, r) => a + 1 / r.x, 0);
  return RACERS.map((r) => 1 / r.x / s);
})();
export function race(rng: Rng): number {
  let x = rng(), i = 0;
  while ((x -= RACE_P[i]) >= 0 && i < RACERS.length - 1) i++;
  return i;
}
/** Выплата после каждой пройденной ступени; за одной из трёх дверей спит дракон. */
export const LADDER = [1.45, 2.15, 3.2, 4.7, 7, 10.3];

// ================= мини-игры =================

export const RUNES = ["🔥", "💧", "🌿", "⚡", "🌙"];
export const LOCK_TRIES = 5;
/** Подсказка замка: сколько рун на месте и сколько есть, но не там. */
export function lockHint(code: number[], g: number[]): [number, number] {
  const at = g.filter((x, i) => code[i] === x).length;
  return [at, g.filter((x) => code.includes(x)).length - at];
}
const nearTraps = (t: number[], i: number) =>
  t.filter((x) => Math.abs((x % 3) - (i % 3)) <= 1 && Math.abs(Math.floor(x / 3) - Math.floor(i / 3)) <= 1).length;
const MAGIC = ["🔥 Огонь", "❄ Лёд", "⚡ Гроза"];
const SIGNS = ["от его ладоней пышет жаром", "его дыхание стынет в воздухе", "между пальцев трещат искры"];
/** Огонь бьёт лёд, лёд бьёт грозу, гроза бьёт огонь. 1 - победа a, -1 - поражение, 0 - ничья. */
export const clash = (a: number, b: number) => a === b ? 0 : (a + 1) % 3 === b ? 1 : -1;
/** Верная примета в 65% случаев. */
const mood = (rng: Rng) => randInt(rng, 0, 2);
function mageMove(h: number, rng: Rng): number {
  return rng() < 0.65 ? h : (h + randInt(rng, 1, 2)) % 3;
}

export const triesLeft = (p: Player, k: string, day: string) => free(p) ? TRIES : Math.max(0, TRIES - (p.data.gm?.d === day ? p.data.gm.f?.[k] ?? 0 : 0));
function useTry(p: Player, k: string, day: string): GameState {
  if (triesLeft(p, k, day) <= 0) throw new GameError("На сегодня попытки закончились. Завтра будут новые.");
  const g = today(p, day);
  g.f = { ...g.f, [k]: (g.f?.[k] ?? 0) + 1 };
  return g;
}

/** Герой без ограничений играет без счёта, но награда - только за попытки дневной нормы. */
export const triesPaid = (g: GameState, k: string) => (g.f?.[k] ?? 0) <= TRIES;
const NO_PAY = "🎭 Сверх дневной нормы играем без награды";

export const GAME_WORDS: Record<string, string> = {
  "игры": "gm", "казино": "gm", "миниигры": "gm", "играть": "gm", "руны": "sl0", "слоты": "sl0", "автомат": "sl0", "барабаны": "sl0",
  "очко": "bj", "21": "bj", "карты": "bj", "блэкджек": "bj", "гонки": "rc", "скачки": "rc", "лестница": "dr", "двери": "dr",
  "взлом": "lk", "замок": "lk", "копи": "mi", "сапер": "mi", "маг": "mg", "дуэль магов": "mg",
};
const STALE = "Этот ход уже сделан.";

// ================= экраны =================

export class Casino {
  constructor(private c: SocialCtx) {}

  private day = () => mskDay(this.c.now());
  private b(label: string, a: Payload, o?: number, color?: "primary" | "positive" | "negative") {
    return btn.cb(label, this.c.pl(a, o), color);
  }
  private home(o?: number): Button {
    return this.b("◀ Игры", { a: "gm" }, o);
  }
  private prize = (gold: number) => (gold ? `🪙 +${fmt(gold)}` : NO_PAY);
  private pre(x: string[]): string[] {
    return x.length ? [...x, "", "━━━━━━━━━━━━"] : [];
  }
  private pool = async () => (await this.c.store.jackpot(0, 0, JACKPOT.base)).pool;
  private async feed(stake: number): Promise<void> {
    const n = Math.floor(stake * JACKPOT.feed);
    if (n > 0) await this.c.store.jackpot(n, 0, JACKPOT.base).catch((e) => console.error("jackpot", e));
  }
  /** Ряд выбора ставки. */
  private stakeRow(p: Player, g: string, o?: number): Button[] {
    const s = stakeOf(p), dn = STAKES.filter((x) => x < s).pop(), up = STAKES.find((x) => x > s && x <= p.gold);
    return [...(dn ? [this.b(`➖ ${fmt(dn)}`, { a: "gmS", g, v: dn }, o)] : []), ...(up ? [this.b(`➕ ${fmt(up)}`, { a: "gmS", g, v: up }, o)] : [])];
  }
  private purse(p: Player): string[] {
    return [`🎯 Ставка: ${fmt(stakeOf(p))} 🪙`, `🪙 С собой: ${fmt(p.gold)}`];
  }

  async hub(p: Player, o?: number): Promise<View> {
    const day = this.day(), t = (k: string) => free(p) ? "без счёта" : `попыток: ${triesLeft(p, k, day)}`;
    const g = p.data.gm, on = (x: unknown) => (x ? " ❗ партия начата" : "");
    return {
      text: [
        "🎲 Игры таверны «Пьяный грифон»", "", `🐉 Клад дракона: ${fmt(await this.pool())} 🪙`, `🪙 С собой: ${fmt(p.gold)}`, "",
        "На золото:",
        "🎲 Кости - кто выбросит больше", "🎰 Руны - три в ряд, а три 🐉 откроют клад", `🃏 Двадцать одно - обыграйте Борна${on(g?.bj)}`,
        "🐺 Гонки - выберите зверя", `🚪 Двери - чем дальше, тем богаче${on(g?.dr)}`, "",
        "На смекалку, без ставок:",
        `🔐 Замок - подберите руны, ${t("lk")}`, `💣 Копи - поле с ловушками, ${t("mi")}`, `🧙 Фальк - разгадайте его чары, ${t("mg")}`,
        `🎣 Рыбалка - наживок: ${free(p) ? "без счёта" : baitLeft(p, this.c.now())}`,
      ].join("\n"),
      kb: inline([
        [this.b("🎲 Кости", { a: "tavern" }, o), this.b("🎰 Руны", { a: "sl0" }, o, "primary")],
        [this.b("🃏 21", { a: "bj" }, o), this.b("🐺 Гонки", { a: "rc" }, o), this.b("🚪 Двери", { a: "dr" }, o)],
        [this.b("🔐 Замок", { a: "lk" }, o, "positive"), this.b("💣 Копи", { a: "mi" }, o, "positive")],
        [this.b("🧙 Фальк", { a: "mg" }, o, "positive"), this.b("🎣 Рыбалка", { a: "fsh" }, o)],
      ]),
    };
  }

  // ---------- руны ----------

  private async slots(p: Player, o?: number, pre: string[] = [], pool?: number): Promise<View> {
    return {
      text: [
        ...this.pre(pre), "🎰 Рунные барабаны", "", `🐉 Клад дракона: ${fmt(pool ?? await this.pool())} 🪙`, "",
        "Выплаты в ставках:", ...REEL.map((r) => `${r.e} пара ×${r.two}, тройка ×${r.three}${r.e === "🐉" ? " и клад" : ""}`), "",
        `Весь клад берут со ставки от ${fmt(JACKPOT.full)}, с меньшей - его часть.`, "", ...this.purse(p),
      ].join("\n"),
      kb: inline([[this.b(`🎰 Крутить за ${fmt(stakeOf(p))}`, { a: "slG", s: stakeOf(p) }, o, "positive")], this.stakeRow(p, "sl0", o), [this.home(o)]]),
    };
  }

  private async spin(u: number, s: number, o?: number): Promise<View> {
    const day = this.day();
    const { r } = await this.c.mutate(u, (p) => {
      bet(p, s, day);
      const r = runes(this.c.rng);
      if (r.k) win(p, s * r.k, day);
      if (r.k > 1) bump(p, "diceWin");
      return r;
    });
    let jack = 0, pool: number;
    if (r.jack) {
      const j = await this.c.store.jackpot(0, Math.min(1, s / JACKPOT.full), JACKPOT.base);
      jack = j.won;
      pool = j.pool;
      await this.c.mutate(u, (p) => { p.gold += jack; });
    } else pool = (await this.c.store.jackpot(Math.floor(s * JACKPOT.feed), 0, JACKPOT.base)).pool;
    const p = (await this.c.store.getPlayer(u))!;
    const res = jack ? `🐉 КЛАД ДРАКОНА! +${fmt(jack + s * r.k)} 🪙` : r.k > 1 ? `🎉 Выигрыш ×${r.k}: ${fmt(s * r.k)} 🪙` : r.k ? "🤝 Пара: ставка вернулась" : `💸 Мимо: −${fmt(s)} 🪙`;
    return { ...(await this.slots(p, o, [`┃ ${r.r.map((i) => REEL[i].e).join(" ┃ ")} ┃`, "", res], pool)), snack: res };
  }

  // ---------- двадцать одно ----------

  private hand = (h: number[]) => h.map((c) => CARD[c]).join(", ");
  private table(p: Player, o?: number, pre: string[] = []): View {
    const b = p.data.gm?.bj;
    if (b) {
      const n = b.me.length;
      return {
        text: ["🃏 Двадцать одно", "", `🧔 Борн: ${CARD[b.foe[0]]} и закрытая карта`, "", `🫵 Вы: ${this.hand(b.me)}`, `      очков: ${score(b.me)}`, "", `🎯 Ставка: ${fmt(b.s)} 🪙`].join("\n"),
        kb: inline([[this.b("🃏 Ещё карту", { a: "bjH", n }, o, "primary"), this.b("✋ Хватит", { a: "bjS", n }, o, "positive")], [this.home(o)]]),
      };
    }
    return {
      text: [
        ...this.pre(pre), "🃏 Двадцать одно", "", "Наберите больше очков, чем Борн, но не больше 21.", "",
        "• Рыцарь, Дама и Король - по 10", "• Дракон - 11 или 1, как выгоднее", "• Борн добирает до 17", "• победа ×2, а 21 с раздачи ×2,5", "", ...this.purse(p),
      ].join("\n"),
      kb: inline([[this.b(`🃏 Раздать за ${fmt(stakeOf(p))}`, { a: "bjG", s: stakeOf(p) }, o, "positive")], this.stakeRow(p, "bj", o), [this.home(o)]]),
    };
  }

  private async bj(u: number, act: "G" | "H" | "S", x: Payload, o?: number): Promise<View> {
    const day = this.day(), rng = this.c.rng;
    const { p, r } = await this.c.mutate(u, (p) => {
      const g = today(p, day);
      if (act === "G") {
        if (g.bj) return null; // партия уже идёт: просто показать её
        bet(p, Number(x.s), day);
        g.bj = { s: Number(x.s), me: [draw(rng), draw(rng)], foe: [draw(rng), draw(rng)] };
      } else {
        if (!g.bj || g.bj.me.length !== Number(x.n)) throw new GameError(STALE);
        if (act === "H") g.bj.me.push(draw(rng));
      }
      const b = g.bj, me = score(b.me);
      if (act !== "S" && me < 21) return null;
      const k = bjEnd(b, rng), sum = Math.floor(b.s * k);
      if (sum) win(p, sum, day);
      if (k > 1) bump(p, "diceWin");
      delete g.bj;
      return { b, k, sum };
    });
    if (act === "G" && (p.data.gm?.bj || r)) await this.feed(Number(x.s));
    if (!r) return this.table(p, o);
    const res = r.k > 2 ? `🌟 21 с раздачи! +${fmt(r.sum - r.b.s)} 🪙` : r.k > 1 ? `🎉 Победа! +${fmt(r.sum - r.b.s)} 🪙` : r.k ? "🤝 Ничья, ставка вернулась" : `💸 ${score(r.b.me) > 21 ? "Перебор" : "Проигрыш"}: −${fmt(r.b.s)} 🪙`;
    return { ...this.table(p, o, [`🫵 Вы: ${this.hand(r.b.me)}`, `      очков: ${score(r.b.me)}`, `🧔 Борн: ${this.hand(r.b.foe)}`, `      очков: ${score(r.b.foe)}`, "", res]), snack: res };
  }

  // ---------- гонки ----------

  private races(p: Player, o?: number, pre: string[] = []): View {
    const s = stakeOf(p);
    return {
      text: [
        ...this.pre(pre), "🐺 Звериные гонки", "Поставьте на того, кто придёт первым.", "",
        ...RACERS.flatMap((r, i) => [`${r.e} ${r.n}`, `      шанс ${Math.round(RACE_P[i] * 100)}%, выплата ×${String(r.x).replace(".", ",")}`]), "", ...this.purse(p),
      ].join("\n"),
      kb: inline([
        RACERS.slice(0, 2).map((r, i) => this.b(`${r.e} ×${String(r.x).replace(".", ",")}`, { a: "rcG", i, s }, o, "primary")),
        RACERS.slice(2).map((r, i) => this.b(`${r.e} ×${r.x}`, { a: "rcG", i: i + 2, s }, o, "primary")),
        this.stakeRow(p, "rc", o), [this.home(o)],
      ]),
    };
  }

  private async run(u: number, i: number, s: number, o?: number): Promise<View> {
    if (!RACERS[i]) throw new GameError("Такого зверя нет.");
    const day = this.day();
    const { p, r } = await this.c.mutate(u, (p) => {
      bet(p, s, day);
      const w = race(this.c.rng), sum = w === i ? Math.floor(s * RACERS[i].x) : 0;
      if (sum) {
        win(p, sum, day);
        bump(p, "diceWin");
      }
      return { w, sum };
    });
    await this.feed(s);
    const track = RACERS.map((x, k) => `${"▰".repeat(k === r.w ? 9 : 4 + ((k * 3 + r.w * 2 + p.version) % 5))}${x.e}${k === r.w ? "🏁" : ""}`);
    const res = r.sum ? `🎉 ${RACERS[i].n} первый! +${fmt(r.sum - s)} 🪙` : `💸 Первым пришёл ${RACERS[r.w].e}: −${fmt(s)} 🪙`;
    return { ...this.races(p, o, [...track, "", `Ваш выбор: ${RACERS[i].e} ${RACERS[i].n}`, res]), snack: res };
  }

  // ---------- двери ----------

  private ladder(p: Player, o?: number, pre: string[] = []): View {
    const d = p.data.gm?.dr;
    const steps = LADDER.map((x, i) => `${d && i < d.k ? "✅" : d && i === d.k ? "👉" : "▫"} ${i + 1} зал: ×${String(x).replace(".", ",")}`).reverse();
    if (d) {
      return {
        text: ["🚪 Залы дракона", "", ...steps, "", d.k ? `💰 Можно забрать: ${fmt(Math.floor(d.s * LADDER[d.k - 1]))} 🪙` : `🎯 Ставка: ${fmt(d.s)} 🪙`, "", "За одной из трёх дверей спит дракон. Какую откроете?"].join("\n"),
        kb: inline([[1, 2, 3].map((n) => this.b(`🚪 ${n}`, { a: "drP", k: d.k }, o, "primary")), ...(d.k ? [[this.b("💰 Забрать и уйти", { a: "drT", k: d.k }, o, "positive")]] : []), [this.home(o)]]),
      };
    }
    return {
      text: [...this.pre(pre), "🚪 Залы дракона", "", "В каждом зале три двери, за одной спит дракон. Прошли - идите дальше или забирайте золото.", "", ...steps, "", ...this.purse(p)].join("\n"),
      kb: inline([[this.b(`🚪 Войти за ${fmt(stakeOf(p))}`, { a: "drG", s: stakeOf(p) }, o, "positive")], this.stakeRow(p, "dr", o), [this.home(o)]]),
    };
  }

  private async doors(u: number, act: "G" | "P" | "T", x: Payload, o?: number): Promise<View> {
    const day = this.day();
    const { p, r } = await this.c.mutate(u, (p) => {
      const g = today(p, day);
      if (act === "G") {
        if (g.dr) return null;
        bet(p, Number(x.s), day);
        g.dr = { s: Number(x.s), k: 0 };
        return { s: g.dr.s, got: -1 };
      }
      const d = g.dr;
      if (!d || d.k !== Number(x.k)) throw new GameError(STALE);
      if (act === "P") {
        if (this.c.rng() < 1 / 3) {
          delete g.dr;
          return { s: d.s, got: 0 };
        }
        d.k++;
        if (d.k < LADDER.length) return null;
      } else if (!d.k) throw new GameError("Сначала пройдите хотя бы один зал.");
      const got = Math.floor(d.s * LADDER[d.k - 1]);
      win(p, got, day);
      bump(p, "diceWin");
      delete g.dr;
      return { s: d.s, got };
    });
    if (r?.got === -1) await this.feed(r.s);
    if (!r || r.got < 0) return { ...this.ladder(p, o), ...(act === "P" ? { snack: "✅ Тихо! Дверь безопасна" } : {}) };
    const res = r.got ? `🎉 Вы ушли с добычей: +${fmt(r.got - r.s)} 🪙` : `🐉 Дракон проснулся! −${fmt(r.s)} 🪙`;
    return { ...this.ladder(p, o, [res]), snack: res };
  }

  // ---------- замок ----------

  private lock(p: Player, o?: number, pre: string[] = []): View {
    const l = p.data.gm?.lk, day = this.day();
    if (!l) {
      return {
        text: [
          ...this.pre(pre), "🔐 Рунный замок", "", "Откройте сундук: угадайте три разные руны и их порядок.", "",
          "🟢 руна на своём месте", "🟡 руна есть, но не там", "", `Попыток угадать: ${LOCK_TRIES}. Чем быстрее, тем больше награда.`, `Сундуков сегодня: ${free(p) ? "без счёта" : triesLeft(p, "lk", day)}`,
        ].join("\n"),
        kb: inline([...(triesLeft(p, "lk", day) ? [[this.b("🔐 Взяться за замок", { a: "lkG" }, o, "positive")]] : []), [this.home(o)]]),
      };
    }
    const n = l.t.length * 4 + l.g.length;
    return {
      text: [
        "🔐 Рунный замок", "", ...l.t.map((g) => {
          const [a, b] = lockHint(l.c, g);
          return `${g.map((i) => RUNES[i]).join(" ")}  ${"🟢".repeat(a)}${"🟡".repeat(b)}${a + b ? "" : "пусто"}`;
        }), `${[0, 1, 2].map((i) => l.g[i] === undefined ? "▫" : RUNES[l.g[i]]).join(" ")}  👈 ваш набор`, "", `Попыток осталось: ${LOCK_TRIES - l.t.length}`, "", "🟢 на месте, 🟡 есть, но не там",
      ].join("\n"),
      kb: inline([
        RUNES.slice(0, 3).map((e, i) => this.b(l.g.includes(i) ? `✓ ${e}` : e, { a: "lkP", i, n }, o, "primary")),
        [...RUNES.slice(3).map((e, i) => this.b(l.g.includes(i + 3) ? `✓ ${e}` : e, { a: "lkP", i: i + 3, n }, o, "primary")), this.b("↩ Снять", { a: "lkX", n }, o)],
        [this.home(o)],
      ]),
    };
  }

  private async pick(u: number, act: "G" | "P" | "X", x: Payload, o?: number): Promise<View> {
    const day = this.day(), rng = this.c.rng;
    const { p, r } = await this.c.mutate(u, (p) => {
      if (act === "G") {
        if (p.data.gm?.lk) return null;
        const g = useTry(p, "lk", day), all = [0, 1, 2, 3, 4];
        g.lk = { c: [0, 1, 2].map(() => all.splice(randInt(rng, 0, all.length - 1), 1)[0]), t: [], g: [] };
        return null;
      }
      const g = today(p, day), l = g.lk;
      if (!l || Number(x.n) !== l.t.length * 4 + l.g.length) throw new GameError(STALE);
      if (act === "X") {
        l.g = l.g.slice(0, -1);
        return null;
      }
      const i = Number(x.i);
      if (!RUNES[i]) throw new GameError("Такой руны нет.");
      if (l.g.includes(i)) throw new GameError("Руны в замке не повторяются.");
      l.g.push(i);
      if (l.g.length < 3) return null;
      l.t.push(l.g);
      l.g = [];
      const ok = lockHint(l.c, l.t[l.t.length - 1])[0] === 3;
      if (!ok && l.t.length < LOCK_TRIES) return null;
      const paid = triesPaid(g, "lk"), gold = ok && paid ? Math.round(unit(p) * [1.4, 1.2, 1, 0.8, 0.6][l.t.length - 1]) : 0;
      p.gold += gold;
      delete g.lk;
      return { ok, gold, paid, n: l.t.length, c: l.c };
    });
    if (!r) return this.lock(p, o);
    const code = r.c.map((i) => RUNES[i]).join(" ");
    return { ...this.lock(p, o, r.ok ? ["🔓 Замок открыт!", `Руны: ${code}`, `Попыток: ${r.n}`, this.prize(r.gold)] : ["🔒 Замок заклинило.", `Верные руны: ${code}`]), snack: r.ok ? `🔓 Открыто!${r.gold ? ` +${fmt(r.gold)} 🪙` : ""}` : "🔒 Не вышло" };
  }

  // ---------- копи ----------

  private mines(p: Player, o?: number, pre: string[] = []): View {
    const m = p.data.gm?.mn, day = this.day();
    if (!m) {
      return {
        text: [
          ...this.pre(pre), "💣 Гномьи копи", "", "В поле 3×3 спрятаны 2 ловушки. Число в открытой клетке: сколько ловушек рядом, считая углы.", "",
          "• каждая чистая клетка приносит золото", "• первая клетка всегда безопасна", "• попались в ловушку - половина добычи пропала", "• всё поле - ещё и руда", "",
          `Спусков сегодня: ${free(p) ? "без счёта" : triesLeft(p, "mi", day)}`,
        ].join("\n"),
        kb: inline([...(triesLeft(p, "mi", day) ? [[this.b("⛏ Спуститься", { a: "miG" }, o, "positive")]] : []), [this.home(o)]]),
      };
    }
    const cell = (i: number) => m.o.includes(i) ? this.b(`${nearTraps(m.t, i)}`, { a: "miP", i }, o, "positive") : this.b("▪", { a: "miP", i }, o);
    return {
      text: ["💣 Гномьи копи", "", `💰 Добыча: ${fmt(this.haul(p, m.o.length))} 🪙`, `▪ Чистых клеток осталось: ${7 - m.o.length}`, "", "Число: сколько ловушек рядом. Всего их 2."].join("\n"),
      kb: inline([[0, 1, 2].map(cell), [3, 4, 5].map(cell), [6, 7, 8].map(cell), [m.o.length ? this.b("💰 Подняться с добычей", { a: "miT" }, o, "primary") : this.home(o)]]),
    };
  }
  private haul = (p: Player, n: number) => Math.round(unit(p) * 0.12 * n);

  private async mine(u: number, act: "G" | "P" | "T", x: Payload, o?: number): Promise<View> {
    const day = this.day(), rng = this.c.rng;
    const { p, r } = await this.c.mutate(u, (p) => {
      if (act === "G") {
        if (!p.data.gm?.mn) useTry(p, "mi", day).mn = { t: [], o: [] };
        return null;
      }
      const g = today(p, day), m = g.mn;
      if (!m) throw new GameError("Этот спуск уже закончен.");
      let boom = false;
      if (act === "P") {
        const i = Number(x.i);
        if (!Number.isInteger(i) || i < 0 || i > 8) throw new GameError("Такой клетки нет.");
        if (m.o.includes(i)) throw new GameError("Эта клетка уже открыта.");
        if (!m.o.length) {
          const all = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((k) => k !== i);
          m.t = [0, 1].map(() => all.splice(randInt(rng, 0, all.length - 1), 1)[0]);
        }
        boom = m.t.includes(i);
        if (!boom) {
          m.o.push(i);
          if (m.o.length < 7) return null;
        }
      } else if (!m.o.length) throw new GameError("Сначала откройте клетку.");
      const paid = triesPaid(g, "mi"), gold = paid ? Math.round(this.haul(p, m.o.length) * (boom ? 0.5 : 1)) : 0, ore = paid && m.o.length === 7 ? 10 : 0;
      p.gold += gold;
      p.data.mats.ore += ore;
      delete g.mn;
      return { boom, gold, ore, paid, m };
    });
    if (!r) return this.mines(p, o);
    const map = [0, 3, 6].map((k) => [k, k + 1, k + 2].map((i) => r.m.t.includes(i) ? "💣" : r.m.o.includes(i) ? "🟩" : "⬜").join(""));
    const head = r.boom ? "💥 Ловушка! Половина добычи пропала." : r.ore ? "🏆 Копи пройдены целиком!" : "⛏ Вы поднялись с добычей.";
    return { ...this.mines(p, o, [head, "", ...map, "", this.prize(r.gold), ...(r.ore ? [`⛏ Руда: +${r.ore}`] : [])]), snack: `${r.boom ? "💥 Ловушка!" : r.paid ? "⛏ Добыча ваша!" : "⛏ Спуск окончен"}${r.gold ? ` +${fmt(r.gold)} 🪙` : ""}` };
  }

  // ---------- маг ----------

  private mage(p: Player, o?: number, pre: string[] = []): View {
    const m = p.data.gm?.mg, day = this.day();
    const rules = ["🔥 Огонь топит ❄ Лёд", "❄ Лёд гасит ⚡ Грозу", "⚡ Гроза рвёт 🔥 Огонь"];
    if (!m) {
      return {
        text: [
          ...this.pre(pre), "🧙 Поединок с магом", "", "Седой Фальк загадывает чары. Угадайте по приметам и ответьте сильнейшими.", "", ...rules, "",
          "До трёх побед. Приметы верны примерно в двух случаях из трёх: старик любит хитрить.", "", `Поединков сегодня: ${free(p) ? "без счёта" : triesLeft(p, "mg", day)}`,
        ].join("\n"),
        kb: inline([...(triesLeft(p, "mg", day) ? [[this.b("🧙 Бросить вызов", { a: "mgG" }, o, "positive")]] : []), [this.home(o)]]),
      };
    }
    return {
      text: [...this.pre(pre), "🧙 Поединок с магом", "", `Счёт: вы ${m.a} : ${m.b} Фальк`, "", `👁 Примета: ${SIGNS[m.h]}`, "", ...rules, "", "Чем ответите?"].join("\n"),
      kb: inline([MAGIC.map((x, i) => this.b(x, { a: "mgP", i, n: m.n }, o, "primary")), [this.home(o)]]),
    };
  }

  private async cast(u: number, act: "G" | "P", x: Payload, o?: number): Promise<View> {
    const day = this.day(), rng = this.c.rng;
    const { p, r } = await this.c.mutate(u, (p) => {
      if (act === "G") {
        if (!p.data.gm?.mg) useTry(p, "mg", day).mg = { a: 0, b: 0, h: mood(rng), n: 0 };
        return null;
      }
      const g = today(p, day), m = g.mg, i = Number(x.i);
      if (!m || m.n !== Number(x.n)) throw new GameError(STALE);
      if (!MAGIC[i]) throw new GameError("Таких чар нет.");
      const foe = mageMove(m.h, rng), w = clash(i, foe);
      if (w > 0) m.a++;
      if (w < 0) m.b++;
      m.n++;
      m.h = mood(rng);
      const end = m.a >= 3 || m.b >= 3, paid = triesPaid(g, "mg"), gold = end && paid ? Math.round(unit(p) * (m.a >= 3 ? 1 : 0.1 * m.a)) : 0;
      if (end) {
        p.gold += gold;
        delete g.mg;
      }
      return { i, foe, w, end, gold, a: m.a, b: m.b };
    });
    if (!r) return this.mage(p, o);
    const s = `${MAGIC[r.i]} против: ${MAGIC[r.foe]}`, res = r.w > 0 ? "✅ Раунд ваш!" : r.w < 0 ? "❌ Раунд за магом" : "🤝 Чары равны";
    return { ...this.mage(p, o, [s, res, ...(r.end ? ["", r.a >= 3 ? `🏆 Победа ${r.a}:${r.b}!` : `Фальк победил ${r.b}:${r.a}`, ...(r.gold ? [`🪙 +${fmt(r.gold)}`] : r.a >= 3 ? [NO_PAY] : [])] : [])]), snack: r.end ? (r.a >= 3 ? `🏆 Победа!${r.gold ? ` +${fmt(r.gold)} 🪙` : ""}` : "Фальк победил") : res };
  }

  // ================= маршруты =================

  async route(u: number, p: Player, a: string, x: Payload, o?: number): Promise<View | null> {
    switch (a) {
      case "gm": return this.hub(p, o);
      case "gmS": {
        const v = Number(x.v), g = String(x.g);
        if (!STAKES.includes(v)) throw new GameError("Такой ставки нет.");
        const { p: q } = await this.c.mutate(u, (q) => { q.data.gm = { ...q.data.gm, st: v }; });
        return ["sl0", "bj", "rc", "dr"].includes(g) ? this.route(u, q, g, {}, o) : this.hub(q, o);
      }
      case "sl0": return this.slots(p, o);
      case "slG": return this.spin(u, Number(x.s), o);
      case "bj": return this.table(p, o);
      case "bjG": case "bjH": case "bjS": return this.bj(u, a[2] as "G" | "H" | "S", x, o);
      case "rc": return this.races(p, o);
      case "rcG": return this.run(u, Number(x.i), Number(x.s), o);
      case "dr": return this.ladder(p, o);
      case "drG": case "drP": case "drT": return this.doors(u, a[2] as "G" | "P" | "T", x, o);
      case "lk": return this.lock(p, o);
      case "lkG": case "lkP": case "lkX": return this.pick(u, a[2] as "G" | "P" | "X", x, o);
      case "mi": return this.mines(p, o);
      case "miG": case "miP": case "miT": return this.mine(u, a[2] as "G" | "P" | "T", x, o);
      case "mg": return this.mage(p, o);
      case "mgG": case "mgP": return this.cast(u, a[2] as "G" | "P", x, o);
    }
    return null;
  }
}
