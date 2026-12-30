// Тракт: караваны, осада замка, лиги, ремесло и лавка мастеров. Правила - чистые функции, общее золото - в SQL (g_cv_*, g_sg_*, g_gd_*).

import { HD, robHeat } from "./heads.ts";
import { BALANCE, CLASSES } from "./content.ts";
import { duelSim, free, GameError, Player, power, Rng } from "./engine.ts";
import { weekId } from "./event.ts";
import type { Ctx } from "./features.ts";
import { plural } from "./foes.ts";
import { isOpen } from "./levels.ts";
import { span } from "./life.ts";
import { arenaRating, mskDay, mskHour, questReward } from "./progress.ts";
import { horseMax, horseSync, raceTime, BREEDS, STABLE } from "./stable.ts";
import { bar, btn, Button, fmt, inline, Payload } from "./vk.ts";
import { sendTo } from "./outbox.ts";
import type { View } from "./bot.ts";

const H = 3_600_000, MSK = 3 * H;

export const TRAKT_WORDS: Record<string, string> = {
  "тракт": "trk", "караван": "cv", "караваны": "cv", "обоз": "cv", "охрана": "cvL", "ограбить": "cvL",
  "осада": "sg", "замок гильдий": "sg", "штурм": "sg", "лига": "lg", "лиги": "lg", "лига скачек": "lg",
  "ремесло": "rm", "профессия": "rm", "профессии": "rm", "лавка мастеров": "rmS", "мастера": "rmS",
};

// ================= караваны =================

export interface Route { n: string; e: string; h: number; cost: number; value: number; risk: number }
/** cost и value - в наградах за задание дня; risk - шанс встретить разбойников, если охраны нет. */
export const ROUTES: Route[] = [
  { n: "До ярмарки", e: "🎪", h: 1, cost: 1, value: 1.6, risk: 0.1 },
  { n: "К горным заставам", e: "⛰", h: 3, cost: 2, value: 3.5, risk: 0.3 },
  { n: "Через пустошь", e: "🏜", h: 6, cost: 3, value: 5.6, risk: 0.5 },
];
export const CV = { perDay: 1, rides: 2, guards: 2, robs: 2, part: 0.2, loss: 0.3, pay: 0.4, robDay: 3, guardDay: 3, minH: 10 * 60_000, level: 8, list: 3 };

const day = (p: Player, now: number) => {
  const d = mskDay(now);
  return p.data.cv?.d === d ? p.data.cv : (p.data.cv = { d, n: 0, r: 0, g: 0 });
};
const ride = (p: Player, n: number, now: number) => {
  horseSync(p.data, now);
  const h = p.data.hr;
  if (!h) throw new GameError("Нужна лошадь. Она продаётся в конюшне.");
  if (h.hg) throw new GameError("Лошадь голодна. Сначала накормите её.");
  if (h.n < n && !p.data.nl) throw new GameError(`Нужно выездов: ${n}, а есть ${h.n}. Дайте лошади отдохнуть.`);
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  if (!p.data.nl) h.n -= n;
};
export const cvLeft = (p: Player, now: number, k: "n" | "r" | "g") => {
  const c = p.data.cv?.d === mskDay(now) ? p.data.cv[k] : 0;
  return Math.max(0, (k === "n" ? CV.perDay : k === "r" ? CV.robDay : CV.guardDay) - (free(p) ? 0 : c));
};
export const routeGold = (level: number, r: Route) => {
  const q = questReward(level).gold;
  return { cost: Math.round(q * r.cost), value: Math.round(q * r.value), pay: Math.round(q * CV.pay) };
};
/** Чьи караваны видны: близкие по уровню хозяева. */
export const cvRange = (level: number): [number, number] => [Math.max(1, Math.floor(level / 1.5) - 3), Math.ceil(level * 1.5) + 5];
/** Занять место в дневной норме и потратить выезды. */
export function cvSpend(p: Player, k: "n" | "r" | "g", now: number): void {
  if (p.level < CV.level) throw new GameError(`Караваны открываются с ${CV.level} уровня.`);
  if (!cvLeft(p, now, k)) throw new GameError(k === "n" ? "Сегодня караван уже ходил. Завтра соберём новый." : k === "r" ? "На сегодня налётов хватит." : "На сегодня с охраной всё.");
  ride(p, k === "n" ? CV.rides : 1, now);
  day(p, now)[k]++;
}
export function cvReturn(p: Player, k: "n" | "r" | "g", now: number): void {
  const c = day(p, now);
  c[k] = Math.max(0, c[k] - 1);
  if (p.data.hr) p.data.hr.n = Math.min(horseMax(p.data), p.data.hr.n + (k === "n" ? CV.rides : 1));
}
export interface Caravan { id: number; owner: number; route: number; value: number; pay: number; risk: number; guards: number[]; foes: number[]; robbed: number; ends_at: string; name?: string; level?: number; loot?: number; lost?: number }

// ================= осада =================

export const SG = { perDay: 5, energy: 2, hold: 1.1, gold: 5_000, tribute: 1, level: 10, hit: 1.6, miss: 0.6 };
export const SPOTS = [
  { e: "🚪", n: "Ворота", hot: "у ворот скрипит разбитая петля", cold: "у ворот стоит лучшая стража" },
  { e: "🧱", n: "Стена", hot: "по стене пошла трещина", cold: "на стене кипятят смолу" },
  { e: "⛏", n: "Подкоп", hot: "под башней осыпается земля", cold: "подземный ход засыпан камнем" },
];
/** Осада идёт в субботу и воскресенье по Москве. */
export const sgOpen = (now: number) => [6, 0].includes(new Date(now + MSK).getUTCDay());
/** Сколько до начала осады, мс. */
export const sgWait = (now: number) => {
  const t = now + MSK, d = Math.floor(t / 86_400_000), wd = (new Date(t).getUTCDay() + 6) % 7;
  return (d + 5 - wd) * 86_400_000 - t;
};
export const sgLeft = (p: Player, now: number) => (free(p) ? SG.perDay : Math.max(0, SG.perDay - (p.data.sge?.d === mskDay(now) ? p.data.sge.n : 0)));
/** Где у замка слабо и где крепко перед следующим ударом героя. Подсказка называет что-то одно. */
export function sgSpot(p: Player, now: number): { weak: number; hard: number; tip: string } {
  let h = 7;
  for (const c of `sg${p.id}:${mskDay(now)}:${p.data.sge?.d === mskDay(now) ? p.data.sge.n : 0}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  const weak = h % 3, hard = (weak + 1 + ((h >>> 5) % 2)) % 3;
  // слабое место дозорный замечает реже: обычно он видит, куда лезть не стоит
  return { weak, hard, tip: (h >>> 9) % 3 === 0 ? SPOTS[weak].hot : SPOTS[hard].cold };
}
/** Очки удара: уровень помогает мягко, чтобы новичок в гильдии был полезен. */
export function sgHit(p: Player, spot: number, hold: boolean, now: number, rng: Rng): { pts: number; k: "weak" | "hard" | "mid" } {
  if (p.level < SG.level) throw new GameError(`На стены пускают с ${SG.level} уровня.`);
  if (!p.guild_id) throw new GameError("За замок бьются гильдии. Сначала вступите в одну из них.");
  if (!SPOTS[spot]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (!sgOpen(now)) throw new GameError("Осада идёт в субботу и воскресенье.");
  if (!sgLeft(p, now)) throw new GameError("На сегодня силы кончились. Гильдия ещё держится!");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  if (p.data.energy < SG.energy && !p.data.nl) throw new GameError(`Нужно ${SG.energy} ⚡.`);
  const s = sgSpot(p, now), k = spot === s.weak ? "weak" : spot === s.hard ? "hard" : "mid", d = mskDay(now);
  if (!p.data.nl) p.data.energy -= SG.energy;
  p.data.sge = { ...p.data.sge, d, n: (p.data.sge?.d === d ? p.data.sge.n : 0) + 1 };
  const pts = (20 + 6 * Math.sqrt(p.level)) * (0.85 + rng() * 0.3) * (k === "weak" ? SG.hit : k === "hard" ? SG.miss : 1) * (hold ? SG.hold : 1);
  return { pts: Math.round(pts), k };
}
export interface SiegeState { owner: { id: number; name: string; since: number } | null; top: { id: number; name: string; pts: number }[]; my: number }

// ================= лиги =================

export const LEAGUES = [
  { e: "🥉", n: "Бронзовая" }, { e: "🥈", n: "Серебряная" }, { e: "🥇", n: "Золотая" }, { e: "💠", n: "Алмазная" },
];
export const LG = { up: 9, stay: 3, arena: [0, 1100, 1250, 1450], fights: 10, gems: [0, 1, 2, 3] };
/** Лига арены - по рейтингу. */
export const arenaLeague = (rating: number) => LG.arena.reduce((l, x, i) => (rating >= x ? i : l), 0);
export const raceLeague = (p: Player) => p.data.lg?.l ?? 0;
/** Новая неделя: прошлая превращается в награду, лига скачек меняется по набранным очкам. */
export function lgSync(p: Player, now: number): void {
  const w = weekId(now), g = p.data.lg;
  if (!g) {
    if (p.data.hr?.rc || p.data.ar !== undefined) p.data.lg = { w, l: 0, p: 0, a: 0 };
    return;
  }
  if (g.w === w) return;
  const next = g.p >= LG.up ? Math.min(3, g.l + 1) : g.p < LG.stay && g.w === w - 1 || g.w < w - 1 ? Math.max(0, g.l - 1) : g.l;
  const race = g.p >= LG.stay ? g.l : -1, arena = g.a >= LG.fights ? arenaLeague(arenaRating(p)) : -1;
  p.data.lg = { w, l: next, p: 0, a: 0, ...(race >= 0 || arena >= 0 || g.r ? { r: race >= 0 || arena >= 0 ? { race, arena, was: g.l } : g.r } : {}) };
}
/** Очки недели: p - скачки, a - бои на арене. */
export function lgAdd(p: Player, now: number, k: "p" | "a", n: number): void {
  lgSync(p, now);
  const g = p.data.lg ??= { w: weekId(now), l: 0, p: 0, a: 0 };
  g[k] += n;
}
export const lgPrize = (level: number, l: number) => ({ gold: Math.round(questReward(level).gold * (1 + l)), gems: LG.gems[l] });
export function lgClaim(p: Player): string[] {
  const r = p.data.lg?.r;
  if (!r) throw new GameError("Награды пока нет.");
  delete p.data.lg!.r;
  const out: string[] = [];
  for (const [n, l] of [["Скачки", r.race], ["Арена", r.arena]] as const) {
    if (l < 0) continue;
    const z = lgPrize(p.level, l);
    p.gold += z.gold;
    p.gems += z.gems;
    out.push(`${LEAGUES[l].e} ${n}: +${fmt(z.gold)} 🪙${z.gems ? `, +${z.gems} 💎` : ""}`);
  }
  return out;
}

// ================= ремесло =================

export type Good = "wh" | "br" | "ot";
export const CRAFTS: Record<Good, { n: string; e: string; it: string; ie: string; about: string; res: "ore" | "herb"; use: string }> = {
  wh: { n: "Кузнец", e: "⚒", it: "Точильный камень", ie: "🪨", about: "следующая заточка удаётся чаще, а неудача ничего не портит", res: "ore", use: "Смочить камень" },
  br: { n: "Алхимик", e: "⚗", it: "Бодрящий отвар", ie: "🍵", about: "треть запаса энергии, один раз в день", res: "herb", use: "Выпить" },
  ot: { n: "Конюх", e: "🐎", it: "Сытный овёс", ie: "🌾", about: "лошадь отдохнула и сыта на день дольше, один раз в день", res: "herb", use: "Дать лошади" },
};
export const GOODS = Object.keys(CRAFTS) as Good[];
export const PF = { level: 10, perDay: 2, change: 5, max: 10, fee: 0.05, lots: 3, carry: 20, base: 0.5, whet: 1.25, brew: 0.3 };
export const pfLevel = (x: number) => Math.min(PF.max, 1 + Math.floor(Math.sqrt(x / 4)));
export const pfYield = (l: number) => 2 + (l >= 4 ? 1 : 0) + (l >= 8 ? 1 : 0);
export const pfCost = (level: number) => Math.round(10 * (1 + level * 0.04));
export const pfLeft = (p: Player, now: number) => (free(p) ? PF.perDay : Math.max(0, PF.perDay - (p.data.pf?.d === mskDay(now) ? p.data.pf.n : 0)));
export const goodPriceOf = (level: number) => Math.round(questReward(level).gold * PF.base);
const have = (p: Player, k: Good) => p.data.gd?.[k] ?? 0;
const good = (k: unknown): Good => {
  if (!GOODS.includes(k as Good)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  return k as Good;
};

export function pfPick(p: Player, k: Good): number {
  if (p.level < PF.level) throw new GameError(`Ремеслу учат с ${PF.level} уровня.`);
  if (p.data.pf?.k === k) throw new GameError("Вы уже владеете этим ремеслом.");
  const cost = p.data.pf ? questReward(p.level).gold * PF.change : 0;
  if (p.gold < cost) throw new GameError(`Не хватает золота: нужно ${fmt(cost)} 🪙`);
  p.gold -= cost;
  // дневная норма общая: сменой ремесла её не обойти
  p.data.pf = { k, x: 0, d: p.data.pf?.d ?? "", n: p.data.pf?.n ?? 0 };
  return cost;
}
export function pfWork(p: Player, now: number): { k: Good; n: number; up: number } {
  const f = p.data.pf;
  if (!f) throw new GameError("Сначала выберите ремесло.");
  const c = CRAFTS[f.k], cost = pfCost(p.level), l = pfLevel(f.x), n = pfYield(l), d = mskDay(now);
  if (!pfLeft(p, now)) throw new GameError("На сегодня работа сделана. Завтра продолжим.");
  if (have(p, f.k) + n > PF.carry) throw new GameError("Полки забиты. Продайте или потратьте готовое.");
  if (p.data.mats[c.res] < cost) throw new GameError(`Нужно ${cost} ${c.res === "ore" ? "⛏ руды" : "🌿 трав"} (есть ${p.data.mats[c.res]}).`);
  p.data.mats[c.res] -= cost;
  f.n = (f.d === d ? f.n : 0) + 1;
  f.d = d;
  f.x++;
  p.data.gd = { ...p.data.gd, [f.k]: have(p, f.k) + n };
  return { k: f.k, n, up: pfLevel(f.x) > l ? pfLevel(f.x) : 0 };
}
export function goodUse(p: Player, k: Good, now: number): string {
  if (!have(p, k)) throw new GameError("Этого у вас нет.");
  const d = mskDay(now), used = p.data.gdU ?? {};
  if (k === "wh") {
    if (p.data.whet) throw new GameError("Камень уже наготове: идите точить.");
    p.data.whet = 1;
  } else {
    if (used[k] === d) throw new GameError("Сегодня уже было. Завтра можно снова.");
    if (k === "br") {
      if (p.data.energy >= BALANCE.energyMax) throw new GameError("Энергия и так полная ⚡");
      p.data.energy = Math.min(BALANCE.energyMax, p.data.energy + Math.round(BALANCE.energyMax * PF.brew));
    } else {
      const h = p.data.hr;
      if (!h) throw new GameError("Кормить некого: лошади ещё нет.");
      h.fd = Math.min(now + STABLE.feedAhead * 24 * H, Math.max(now, h.fd) + 24 * H);
      delete h.hg;
      h.n = horseMax(p.data);
      h.t = now;
    }
    p.data.gdU = { ...used, [k]: d };
  }
  p.data.gd = { ...p.data.gd, [k]: have(p, k) - 1 };
  return k === "wh" ? "Следующая заточка пройдёт с камнем" : k === "br" ? `⚡ Энергия: ${p.data.energy}` : "Лошадь сыта и полна сил";
}
export interface GoodsState { best: Partial<Record<Good, { price: number; n: number }>>; mine: { id: number; kind: Good; qty: number; price: number }[] }

// ================= экраны =================

const MEDAL = ["🥇", "🥈", "🥉"];
const cls = (p: Player) => CLASSES[p.cls].emoji;

export class Trakt {
  constructor(private c: Ctx) {}

  private b(l: string, p: Payload, o?: number, c?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, this.c.pl(p, o), c);
  }
  private pre = (x: string[]) => (x.length ? [...x, "", "━━━━━━━━━━━━"] : []);
  private left = (t: string) => span(Math.max(60_000, Date.parse(t) - this.c.now()));
  private tell(ids: number[], text: string): Promise<unknown> {
    return sendTo(this.c.vk, this.c.store, ids, text).catch((e) => console.error("trakt tell", (e as Error).message));
  }
  private async canTell(ids: number[]): Promise<number[]> {
    const l = await Promise.all(ids.map((id) => this.c.store.getPlayer(id)));
    return l.filter((p) => p && !p.data.noN && !p.data.nb && !p.banned).map((p) => p!.id);
  }

  /** Раздел «Тракт». */
  async menu(p: Player, o?: number): Promise<View> {
    const now = this.c.now(), mine = await this.c.store.cvMine(p.id);
    return {
      text: [
        "🛤 Тракт", "", "Пыль, скрип колёс и чужие костры вдалеке.", "",
        mine ? `🐫 Караван в пути: ещё ${this.left(mine.ends_at)}` : cvLeft(p, now, "n") ? "🐫 Караван готов в дорогу" : "🐫 Караван уже ходил сегодня",
        sgOpen(now) ? `🏰 Идёт осада, ударов: ${sgLeft(p, now)}` : `🏰 До осады: ${this.days(sgWait(now))}`,
        `🏇 Лига скачек: ${LEAGUES[raceLeague(p)].n.toLowerCase()}`,
        p.data.pf ? `${CRAFTS[p.data.pf.k].e} ${CRAFTS[p.data.pf.k].n}, уровень ${pfLevel(p.data.pf.x)}` : "⚒ Ремесло не выбрано",
      ].join("\n"),
      kb: inline([
        [this.b("🐫 Караваны", { a: "cv" }, o, "primary"), this.b("🏰 Осада", { a: "sg" }, o, sgOpen(now) ? "negative" : "primary")],
        [this.b("🏆 Лиги", { a: "lg" }, o), this.b("⚒ Ремесло", { a: "rm" }, o)],
        [this.b("🗡 Легенда", { a: "lw" }, o), this.b("🏪 Мастера", { a: "rmS" }, o)],
      ]),
    };
  }
  private days(ms: number): string {
    const d = Math.floor(ms / (24 * H));
    return d ? `${d} ${plural(d, "день", "дня", "дней")}` : span(ms);
  }

  // ---------------- караваны ----------------

  private async caravan(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), m = await this.c.store.cvMine(p.id), n = cvLeft(p, now, "n");
    const others = this.b("🔭 Чужие караваны", { a: "cvL" }, o, "primary");
    if (m) {
      const r = ROUTES[m.route], names = await this.names(m.guards);
      return {
        text: [
          ...this.pre(pre), `${r.e} ${r.n}`, "", `⏳ Дойдёт через ${this.left(m.ends_at)}`, `💰 Выручка: ${fmt(m.value)} 🪙`,
          `🛡 Охрана: ${m.guards.length} из ${CV.guards}`, ...names.map((x) => `      ${x}`),
          ...(m.robbed ? [`🏴 Ограблен: ${m.robbed} из ${CV.robs}`] : []), "", "Золото придёт само, когда караван дойдёт.",
        ].join("\n"),
        kb: inline([[others]]),
      };
    }
    if (!p.data.hr) {
      return { text: "🐫 Караваны\n\nТелегу нужно кому-то тянуть. Сначала купите лошадь.", kb: inline([[this.b("🐎 В конюшню", { a: "hr" }, o, "positive")]]) };
    }
    return {
      text: [
        ...this.pre(pre), "🐫 Караваны", "", "Купите товар, отправьте телегу и ждите выручку. Дальняя дорога щедрее, но опаснее.", "",
        ...ROUTES.flatMap((r) => {
          const g = routeGold(p.level, r);
          return [`${r.e} ${r.n}, ${r.h} ч`, `      товар: ${fmt(g.cost)} 🪙`, `      выручка: ${fmt(g.value)} 🪙`, `      разбойники: ${Math.round(r.risk * 100)}%`];
        }), "",
        `🧲 Нужно выездов: ${CV.rides}, есть ${p.data.hr.n}`, n ? "Караван в день один." : "На сегодня караван уже ходил.", `🪙 У вас: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([...(n ? [ROUTES.map((r, i) => this.b(`${r.e} ${r.h} ч`, { a: "cvS", r: i }, o, p.gold >= routeGold(p.level, r).cost ? "positive" : "secondary"))] : []), [others]]),
    };
  }
  private async names(ids: number[]): Promise<string[]> {
    const l = await Promise.all(ids.map((id) => this.c.store.getPlayer(id)));
    return l.filter((x) => x).map((x) => `${cls(x!)} ${x!.name}, ${x!.level} ур.`);
  }

  private async send(u: number, i: number, o?: number): Promise<View> {
    const r = ROUTES[i], now = this.c.now();
    if (!r) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const { p } = await this.c.mutate(u, (q) => {
      if (q.gold < routeGold(q.level, r).cost) throw new GameError("Не хватает золота на товар.");
      cvSpend(q, "n", now);
    });
    const g = routeGold(p.level, r);
    try {
      await this.c.store.cvSend({ user: u, route: i, ...g, risk: r.risk, fate: this.c.rng(), ends: now + r.h * H });
    } catch (e) {
      await this.c.mutate(u, (q) => cvReturn(q, "n", now));
      throw e;
    }
    return { ...(await this.caravan((await this.c.store.getPlayer(u))!, o, ["🐫 Колёса скрипнули, караван тронулся."])), snack: "Караван в пути!" };
  }

  private async road(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), [lo, hi] = cvRange(p.level);
    const l = await this.c.store.cvList(p.id, lo, hi, now);
    const q = Math.round(questReward(p.level).gold * 2);
    return {
      text: [
        ...this.pre(pre), "🔭 На дороге", "",
        ...(l.length ? l.flatMap((x, i) => [`${i + 1}. ${ROUTES[x.route].e} ${x.name}, ${x.level} ур.`, `      охрана: ${x.guards.length} из ${CV.guards}`, `      добыча: до ${fmt(Math.min(q, Math.floor(x.value * CV.part)))} 🪙`, `      плата охране: ${fmt(x.pay)} 🪙`])
          : ["Пусто. Только ветер гоняет пыль.", "Загляните позже или отправьте свой караван."]), "",
        `🏴 Налётов осталось: ${cvLeft(p, now, "r")}`, `🛡 Наймов осталось: ${cvLeft(p, now, "g")}`, `🧲 Выездов: ${p.data.hr?.n ?? 0}, на дело уходит один`,
      ].join("\n"),
      kb: inline([
        ...(l.length ? [l.map((x, i) => this.b(`${i + 1}`, { a: "cvV", i: x.id }, o, "primary"))] : []),
        [this.b("🔄 Осмотреться", { a: "cvL" }, o), this.b("🐫 Мой караван", { a: "cv" }, o)],
      ]),
    };
  }

  private async one(p: Player, id: number, o?: number): Promise<View> {
    const x = await this.c.store.cvGet(id);
    if (!x || Date.parse(x.ends_at) <= this.c.now()) return { ...(await this.road(p, o)), snack: "Караван уже ушёл" };
    const def = await this.defender(x);
    return {
      text: [
        `${ROUTES[x.route].e} Караван: ${x.name}`, "", `⏳ Будет в пути ещё ${this.left(x.ends_at)}`, `🛡 Охрана: ${x.guards.length} из ${CV.guards}`,
        `⚔ Навстречу выйдет: ${cls(def)} ${def.name}`, `      сила ${fmt(power(def))}, ваша ${fmt(power(p))}`, "",
        "Налёт: победите и заберёте пятую часть груза.", "Охрана: получите плату, когда караван дойдёт. Напасть на него вы уже не сможете.",
      ].join("\n"),
      kb: inline([[this.b("🏴 Напасть", { a: "cvR", i: id }, o, "negative"), this.b("🛡 Охранять", { a: "cvG", i: id }, o, "positive")], [this.b("◀ На дорогу", { a: "cvL" }, o)]]),
    };
  }
  /** Груз защищает сильнейший из хозяина и охраны. */
  private async defender(x: Caravan): Promise<Player> {
    const l = (await Promise.all([x.owner, ...x.guards].map((id) => this.c.store.getPlayer(id)))).filter((q): q is Player => !!q);
    if (!l.length) throw new GameError("Караван уже ушёл.");
    return l.reduce((a, b) => (power(b) > power(a) ? b : a));
  }

  private async guard(u: number, id: number, o?: number): Promise<View> {
    const now = this.c.now();
    await this.c.mutate(u, (q) => cvSpend(q, "g", now));
    let x: Caravan;
    try {
      x = await this.c.store.cvGuard(u, id, now);
    } catch (e) {
      await this.c.mutate(u, (q) => cvReturn(q, "g", now));
      throw e;
    }
    const p = (await this.c.store.getPlayer(u))!;
    return { ...(await this.road(p, o, [`🛡 Вы в охране. Плата: ${fmt(x.pay)} 🪙, придёт через ${this.left(x.ends_at)}.`])), snack: "Вы в охране!" };
  }

  private async rob(u: number, id: number, o?: number): Promise<View> {
    const now = this.c.now(), x = await this.c.store.cvGet(id);
    if (!x || Date.parse(x.ends_at) <= now) throw new GameError("Караван уже ушёл.");
    const me0 = (await this.c.store.getPlayer(u))!, [lo, hi] = cvRange(me0.level);
    if (x.level! < lo || x.level! > hi) throw new GameError("Этот караван вам не ровня.");
    if (me0.data.fr?.includes(x.owner)) throw new GameError("Это караван вашего друга. Рука не поднимется.");
    const foe = await this.defender(x);
    const { p, r } = await this.c.mutate(u, (q) => {
      cvSpend(q, "r", now);
      return duelSim(q, foe, this.c.rng);
    });
    const win = r.winner === 0;
    let h: Caravan;
    try {
      h = await this.c.store.cvHit(u, id, win, Math.round(questReward(p.level).gold * 2), now);
    } catch (e) {
      await this.c.mutate(u, (q) => cvReturn(q, "r", now));
      throw e;
    }
    // третий удачный налёт подряд злит купцов: они сами назначают награду за голову
    if (win && p.level >= HD.level && isOpen(p, "hd") && (await this.c.mutate(u, (q) => robHeat(q, now))).r) {
      const b = await this.c.store.bnAdd(u, questReward(p.level).gold * HD.purse, 1, now).catch((e) => (console.error("rob bounty", (e as Error).message), null));
      if (b) r.log.push(`🎯 Купцы сложились: за вашу голову дают ${fmt(b.gold)} 🪙`);
    }
    const to = await this.canTell([x.owner]);
    await this.tell(to, win ? `🏴 На ваш караван напали: ${p.name}.\nПотеряно: ${fmt(h.loot ?? 0)} 🪙. Остальное едет дальше.` : `🛡 Налёт на ваш караван отбит!\nНападал: ${p.name}.\nЗащитник: ${foe.name}.`);
    const log = r.log.length > 5 ? [...r.log.slice(0, 2), "…", ...r.log.slice(-2)] : r.log;
    const me = (await this.c.store.getPlayer(u))!;
    return {
      ...(await this.road(me, o, [`🏴 Налёт: ${p.name} против ${foe.name}`, "", ...log, "", win ? `💰 Добыча: +${fmt(h.loot ?? 0)} 🪙` : "💢 Охрана отбилась. Уносим ноги!"])),
      snack: win ? "Груз наш!" : "Отбились…",
    };
  }

  // ---------------- осада ----------------

  private async siege(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), st = await this.c.store.sgView(weekId(now), p.guild_id ?? 0), open = sgOpen(now), left = sgLeft(p, now);
    const ours = !!p.guild_id && st.owner?.id === p.guild_id, paid = p.data.sge?.t === mskDay(now), can = open && !!p.guild_id && left > 0 && p.level >= SG.level;
    return {
      text: [
        ...this.pre(pre), "🏰 Замок на холме", "", st.owner ? `👑 Хозяева: ${st.owner.name}${ours ? " (мы!)" : ""}` : "👑 Хозяев пока нет", "",
        ...(open ? [`⚔ Осада до конца воскресенья`, "", ...(st.top.length ? st.top.map((g, i) => `${MEDAL[i] ?? `${i + 1}.`} ${g.name}: ${fmt(g.pts)}${g.id === p.guild_id ? " ⬅" : ""}`) : ["Стены ещё целы. Ударьте первыми!"])]
          : [`⏳ Осада начнётся через ${this.days(sgWait(now))}`, "      суббота и воскресенье, весь день"]), "",
        ...(can ? [`👁 Дозорный шепчет: ${sgSpot(p, now).tip}.`, "", `🎯 Ударов сегодня: ${left}`, `⚡ Удар: ${SG.energy}, у вас ${p.data.energy}`]
          : !p.guild_id ? ["За замок бьются гильдии: вступите в любую."] : p.level < SG.level ? [`🔒 На стены пускают с ${SG.level} уровня.`] : open ? ["На сегодня ваши удары кончились."] : []),
        "", "Хозяева замка:", `💰 ${fmt(SG.gold)} 🪙 в казну за победу`, "👛 дань каждому каждый день", `🛡 +${Math.round((SG.hold - 1) * 100)}% к очкам в обороне`,
      ].join("\n"),
      kb: inline([
        ...(can ? [SPOTS.map((x, i) => this.b(`${x.e} ${x.n}`, { a: "sgH", s: i, n: SG.perDay - left }, o, "negative"))] : []),
        ...(ours && !paid ? [[this.b("👛 Забрать дань", { a: "sgT" }, o, "positive")]] : []),
        [this.b("🏰 Гильдия", { a: "guild" }, o)],
      ]),
    };
  }

  private async siegeHit(u: number, spot: number, o?: number): Promise<View> {
    const now = this.c.now(), g = (await this.c.store.getPlayer(u))?.guild_id ?? 0;
    const st = await this.c.store.sgView(weekId(now), g);
    const { p, r } = await this.c.mutate(u, (q) => ({ ...sgHit(q, spot, !!q.guild_id && st.owner?.id === q.guild_id, now, this.c.rng), g: q.guild_id! }));
    try {
      await this.c.store.sgHit(r.g, weekId(now), r.pts);
    } catch (e) {
      await this.c.mutate(u, (q) => {
        if (q.data.sge) q.data.sge.n = Math.max(0, q.data.sge.n - 1);
        if (!q.data.nl) q.data.energy += SG.energy;
      });
      throw e;
    }
    const x = SPOTS[spot];
    return {
      ...(await this.siege(p, o, [r.k === "weak" ? `💥 ${x.e} Слабое место! Камень трещит.` : r.k === "hard" ? `🛡 ${x.e} Здесь ждали. Удар вышел слабым.` : `⚔ ${x.e} Удар достиг цели.`, `+${r.pts} очков гильдии`])),
      snack: `+${r.pts} очков`,
    };
  }

  private async tribute(u: number, o?: number): Promise<View> {
    const now = this.c.now(), p0 = (await this.c.store.getPlayer(u))!, st = await this.c.store.sgView(weekId(now), p0.guild_id ?? 0);
    const { p, r } = await this.c.mutate(u, (q) => {
      if (!q.guild_id || st.owner?.id !== q.guild_id) throw new GameError("Дань получают хозяева замка.");
      if (q.data.sge?.t === mskDay(now)) throw new GameError("Дань за сегодня уже у вас.");
      const gold = Math.round(questReward(q.level).gold * SG.tribute);
      q.gold += gold;
      q.data.sge = { d: q.data.sge?.d ?? "", n: q.data.sge?.n ?? 0, t: mskDay(now) };
      return gold;
    });
    return { ...(await this.siege(p, o, [`👛 Дань: +${fmt(r)} 🪙`])), snack: `+${fmt(r)} 🪙` };
  }

  // ---------------- лиги ----------------

  private async league(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now();
    lgSync(p, now);
    const g = p.data.lg ?? { w: 0, l: 0, p: 0, a: 0 }, L = LEAGUES[g.l], rt = arenaRating(p), al = arenaLeague(rt), next = LG.arena[al + 1];
    const top = await this.c.store.raceLeague(mskDay(now), p.id, g.l, 5);
    const z = (l: number) => { const x = lgPrize(p.level, l); return `${fmt(x.gold)} 🪙${x.gems ? ` и ${x.gems} 💎` : ""}`; };
    return {
      text: [
        ...this.pre(pre), "🏆 Лиги", "Соперники в вашей лиге вам ровня.", "",
        `🏇 Скачки: ${L.e} ${L.n.toLowerCase()} лига`, `      очки недели: ${g.p}`,
        ...(g.l < 3 ? [`      ${LG.up} очков - шаг вверх`] : []), ...(g.l ? [`      меньше ${LG.stay} - шаг вниз`] : []), `      награда: ${z(g.l)}`,
        "      бронза 1, серебро 2, золото 3 очка", "",
        `🏟 Арена: ${LEAGUES[al].e} ${LEAGUES[al].n.toLowerCase()} лига`, `      рейтинг: ${rt}${next ? `, дальше ${next}` : ""}`, `      боёв за неделю: ${Math.min(g.a, LG.fights)} из ${LG.fights}`, `      награда: ${z(al)}`, "",
        ...(top.top.length ? ["🏇 Лучшие сегодня в вашей лиге:", ...top.top.map((x, i) => `${MEDAL[i] ?? `${i + 1}.`} ${x.name}: ${raceTime(x.t)} ${BREEDS.find((b) => b.id === x.b)?.e ?? ""}${x.id === p.id ? " (вы)" : ""}`), ...(top.rank > 5 ? [`Ваше место: ${top.rank} из ${top.total}`] : []), ""] : []),
        "Награды приходят в понедельник.",
      ].join("\n"),
      kb: inline([...(g.r ? [[this.b("🎁 Забрать награду", { a: "lgC" }, o, "positive")]] : []), [this.b("🏇 Скачки", { a: "hrR" }, o, "primary"), this.b("🏟 Арена", { a: "arena" }, o, "primary")]]),
    };
  }

  // ---------------- ремесло ----------------

  private craft(p: Player, o?: number, pre: string[] = []): View {
    const f = p.data.pf, now = this.c.now();
    if (!f || p.level < PF.level) return this.pick(p, o, pre);
    const c = CRAFTS[f.k], l = pfLevel(f.x), left = pfLeft(p, now), cost = pfCost(p.level), e = c.res === "ore" ? "⛏" : "🌿";
    const own = GOODS.filter((k) => have(p, k));
    return {
      text: [
        ...this.pre(pre), `${c.e} ${c.n}, уровень ${l}`, l < PF.max ? `      ${bar(f.x - 4 * (l - 1) ** 2, 4 * l ** 2 - 4 * (l - 1) ** 2, 10)}` : "      🏆 выше некуда", "",
        `${c.ie} ${c.it}`, `      ${c.about}`, "", `За работу выходит: ${pfYield(l)}`, `Уйдёт: ${cost} ${e}, есть ${fmt(p.data.mats[c.res])}`, `Работ на сегодня: ${left}`, "",
        "🎒 На полке:", ...(own.length ? own.map((k) => `      ${CRAFTS[k].ie} ${CRAFTS[k].it}: ${have(p, k)}`) : ["      пусто"]), ...(p.data.whet ? ["", "🪨 Камень наготове: точите смело"] : []),
        "", "Мастерство растёт от работы и от продаж.",
      ].join("\n"),
      kb: inline([
        ...(left ? [[this.b(`${c.ie} Сделать`, { a: "rmW" }, o, "positive")]] : []),
        ...(own.length ? [own.map((k) => this.b(own.length > 1 ? CRAFTS[k].ie : `${CRAFTS[k].ie} ${CRAFTS[k].use}`, { a: "rmU", k }, o, "primary"))] : []),
        [this.b("🏪 Мастера", { a: "rmS" }, o, "primary")], [this.b("🔁 Сменить ремесло", { a: "rmP" }, o)],
      ]),
    };
  }
  private pick(p: Player, o?: number, pre: string[] = []): View {
    const cost = p.data.pf ? questReward(p.level).gold * PF.change : 0, list = GOODS.filter((k) => k !== p.data.pf?.k);
    return {
      text: [
        ...this.pre(pre), "⚒ Ремесло", "", "Мастер делает то, чего не купишь в лавке, и продаёт другим героям.", "",
        ...list.flatMap((k) => [`${CRAFTS[k].e} ${CRAFTS[k].n}`, `      ${CRAFTS[k].ie} ${CRAFTS[k].it}`, `      ${CRAFTS[k].about}`]), "",
        ...(p.level < PF.level ? [`🔒 Ремеслу учат с ${PF.level} уровня.`, "Купить готовое можно уже сейчас."] : p.data.pf ? [`Сменить: ${fmt(cost)} 🪙, мастерство начнётся заново.`] : ["Первый выбор бесплатный."]),
      ].join("\n"),
      kb: inline([...(p.level >= PF.level ? [list.map((k) => this.b(`${CRAFTS[k].e} ${CRAFTS[k].n}`, { a: "rmP", k }, o, "positive"))] : []), [this.b("🏪 Мастера", { a: "rmS" }, o, "primary")], ...(p.data.pf ? [[this.b("◀ Ремесло", { a: "rm" }, o)]] : [])]),
    };
  }

  private async store(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const s = await this.c.store.gdList(p.id), f = p.data.pf, sell = GOODS.filter((k) => have(p, k));
    return {
      text: [
        ...this.pre(pre), "🏪 Лавка мастеров", "Всё это сделали другие герои.", "",
        ...GOODS.flatMap((k) => { const b = s.best[k], c = CRAFTS[k]; return [`${c.ie} ${c.it}: ${b ? `${fmt(b.price)} 🪙` : "нет"}`, `      ${c.about}`, ...(b ? [`      на прилавке: ${b.n}`] : [])]; }), "",
        ...(s.mine.length ? ["📦 Ваш товар:", ...s.mine.map((m, i) => `${i + 1}. ${CRAFTS[m.kind].ie} ${m.qty} по ${fmt(m.price)} 🪙`), ""] : []),
        `🪙 У вас: ${fmt(p.gold)}`, ...(f ? [] : ["", `Свой товар делают мастера: ремеслу учат с ${PF.level} уровня.`]),
      ].join("\n"),
      kb: inline([
        GOODS.filter((k) => s.best[k]).map((k) => this.b(`🛒 ${CRAFTS[k].ie}`, { a: "rmB", k, v: s.best[k]!.price }, o, p.gold >= s.best[k]!.price ? "positive" : "secondary")),
        sell.map((k) => this.b(`🏷 ${CRAFTS[k].ie}`, { a: "rmL", k }, o, "primary")),
        s.mine.slice(0, PF.lots).map((m, i) => this.b(`↩ ${i + 1}`, { a: "rmX", i: m.id }, o)),
        [this.b("◀ Ремесло", { a: "rm" }, o)],
      ].filter((r) => r.length)),
    };
  }
  /** Выставить на прилавок: всё, что есть этого вида, по одной из трёх цен. */
  private async lay(p: Player, k: Good, o?: number): Promise<View> {
    const n = have(p, k);
    if (!n) throw new GameError("Продавать пока нечего.");
    const best = (await this.c.store.gdList(p.id)).best[k]?.price, base = goodPriceOf(p.level), c = CRAFTS[k];
    const prices = [...new Set([...(best ? [Math.max(1, Math.floor(best * 0.95))] : []), base, base * 2, Math.max(1, Math.round(base / 2))])].slice(0, 3).sort((a, b) => a - b);
    return {
      text: [`🏷 ${c.ie} ${c.it}`, "", `На прилавок: ${n}`, best ? `Сейчас дешевле всего: ${fmt(best)} 🪙` : "Такого товара больше ни у кого нет.", `Лавка берёт ${Math.round(PF.fee * 100)}% с продажи.`, "", "Цена за штуку:"].join("\n"),
      kb: inline([prices.map((v) => this.b(`${fmt(v)} 🪙`, { a: "rmL", k, n, v }, o, "positive")), [this.b("◀ Мастера", { a: "rmS" }, o)]]),
    };
  }

  // ---------------- кнопки ----------------

  async route(u: number, p: Player, a: string, x: Record<string, unknown>, o?: number): Promise<View | undefined> {
    const now = this.c.now();
    horseSync(p.data, now);
    const again = async () => (await this.c.store.getPlayer(u))!;
    switch (a) {
      case "cv": return this.caravan(p, o);
      case "cvS": return this.send(u, Number(x.r), o);
      case "cvL": return this.road(p, o);
      case "cvV": return this.one(p, Number(x.i), o);
      case "cvG": return this.guard(u, Number(x.i), o);
      case "cvR": return this.rob(u, Number(x.i), o);
      case "sg": return this.siege(p, o);
      case "sgH": {
        // подсказка относилась к другому удару: показываем свежую
        if (Number(x.n) !== SG.perDay - sgLeft(p, now)) return { ...(await this.siege(p, o)), snack: "Дозорный вернулся с новыми вестями" };
        return this.siegeHit(u, Number(x.s), o);
      }
      case "sgT": return this.tribute(u, o);
      case "lg": return this.league(p, o);
      case "lgC": {
        const { p: q, r } = await this.c.mutate(u, lgClaim);
        return { ...(await this.league(q, o, ["🎁 Награда лиги", ...r])), snack: "Награда ваша!" };
      }
      case "rm": return this.craft(p, o);
      case "rmP": {
        if (!x.k) return this.pick(p, o);
        const k = good(x.k);
        const { p: q } = await this.c.mutate(u, (q) => pfPick(q, k));
        return { ...this.craft(q, o, [`${CRAFTS[k].e} Теперь вы ${CRAFTS[k].n.toLowerCase()}.`]), snack: "Ремесло выбрано!" };
      }
      case "rmW": {
        const { p: q, r } = await this.c.mutate(u, (q) => pfWork(q, now));
        return { ...this.craft(q, o, [`${CRAFTS[r.k].ie} Готово: ${r.n}`, ...(r.up ? [`🎉 Мастерство: уровень ${r.up}!`] : [])]), snack: `Готово: ${r.n}` };
      }
      case "rmU": {
        const k = good(x.k), { p: q, r } = await this.c.mutate(u, (q) => goodUse(q, k, now));
        return { ...this.craft(q, o, [`${CRAFTS[k].ie} ${r}`]), snack: r.slice(0, 90) };
      }
      case "rmS": return this.store(p, o);
      case "rmB": {
        const k = good(x.k), v = Number(x.v), n = have(p, k);
        if (!(v > 0)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
        if (n >= PF.carry) throw new GameError("Больше не унести. Сначала потратьте.");
        const r = await this.c.store.gdBuy(u, k, v);
        if (!r.left) await this.tell(await this.canTell([r.seller]), `🏪 Ваш товар раскупили: ${CRAFTS[k].ie} ${CRAFTS[k].it}.\nЗа последний: +${fmt(r.pay)} 🪙.`);
        return { ...(await this.store(await again(), o, [`${CRAFTS[k].ie} ${CRAFTS[k].it} теперь у вас. Использовать: «ремесло».`])), snack: `−${fmt(r.price)} 🪙` };
      }
      case "rmL": {
        const k = good(x.k), v = Math.floor(Number(x.v)), n = Math.floor(Number(x.n));
        if (!x.v) return this.lay(p, k, o);
        // цену присылает кнопка: держим её в разумных пределах
        if (!(v > 0) || v > 1e7 || !(n > 0)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
        await this.c.store.gdPut(u, k, n, v, PF.lots);
        return { ...(await this.store(await again(), o, [`🏷 На прилавке: ${CRAFTS[k].ie} ${n} по ${fmt(v)} 🪙`])), snack: "Товар на прилавке" };
      }
      case "rmX": {
        await this.c.store.gdBack(u, Number(x.i));
        return { ...(await this.store(await again(), o)), snack: "Товар вернулся на полку" };
      }
    }
  }

  // ---------------- расписание ----------------

  /** Дошедшие караваны и итог осады. */
  async sweep(): Promise<string[]> {
    const now = this.c.now(), log: string[] = [];
    const done = await this.c.store.cvDue(now);
    for (const c of done) {
      const to = await this.canTell([c.owner]);
      await this.tell(to, [`${ROUTES[c.route].e} Караван дошёл!`, "", `💰 Выручка: ${fmt(c.value)} 🪙`, ...(c.lost ? [`🏴 Разбойники отняли: ${fmt(c.lost)} 🪙`] : []), ...(c.robbed ? [`🏴 Налётов в пути: ${c.robbed}`] : []), "", "Завтра можно отправить новый: «караван»."].join("\n"));
      if (c.guards.length) await this.tell(await this.canTell(c.guards), `🛡 Караван под вашей охраной дошёл.\nПлата: +${fmt(c.pay)} 🪙`);
    }
    if (done.length) log.push(`караваны: дошло ${done.length}`);
    // будить гильдию среди ночи незачем: итог подводим с утра понедельника
    if (mskHour(now) >= 10 && mskHour(now) < 22) {
      const r = await this.c.store.sgClose(weekId(now) - 1, SG.gold);
      if (r?.id) {
        log.push(`осада: замок у гильдии ${r.id}`);
        await this.tell(await this.canTell(r.members ?? []), `🏰 ${r.held ? "Замок устоял!" : "Замок наш!"}\n\nГильдия «${r.name}» набрала ${fmt(r.pts!)} очков.\n💰 В казну: +${fmt(SG.gold)} 🪙\n👛 Каждый день вас ждёт дань: «осада».`);
      }
    }
    return log;
  }
}

/** Лига для экрана скачек. */
export const leagueLine = (p: Player) => `${LEAGUES[raceLeague(p)].e} ${LEAGUES[raceLeague(p)].n} лига`;
