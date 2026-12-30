// «Пропуск Эльтара»: ежемесячная подписка VK Донат (уровни сообщества) → бонусы героя.
// ВК присылает события donut_subscription_* с суммой, уровень пропуска узнаём по цене.
// Сундук каждого платежа - «выплата» (eltar.donut_grants), приходит сразу целиком (PASS_GRANT_DAYS = 1;
// механизм умеет и раздавать по дням). Герой помнит последнюю полученную выплату (don.gl) и сколько
// по каждой выдано (gr[].c), поэтому повторная синхронизация ничего не удваивает, а запись героя защищена версией.
// Каждый день - подарок покровителя (кнопкой, не копится) и бесплатные восполнения энергии.

import { humanOnly } from "./npc.ts";
import { BALANCE } from "./content.ts";
import { GameError, Player } from "./engine.ts";
import { givePet, mskDay } from "./progress.ts";
import { btn, Button, inline, mention } from "./vk.ts";
import { Ctx } from "./features.ts";
import { PASS, PASS_GRANT_DAYS, PASS_TITLES, PassTier, passTier } from "./meta2.ts";
export { PASS, PASS_GRANT_DAYS, PASS_TITLES, passTier };
import type { DonorRow } from "./store.ts";
import type { View } from "./bot.ts";

/** Срок пропуска после платежа: месяц и пара дней запаса на задержку продления. */
export const PASS_DAYS = 33;

/** Уровень пропуска по сумме подписки (самый дорогой, что не дороже суммы). 0 - сумма меньше первого. */
export function tierByAmount(amount: number): number {
  let t = 0;
  for (const x of PASS) if (amount >= x.price) t = x.t;
  return t;
}

/** Активный уровень героя (0 - нет пропуска). */
export function passOf(p: Player, now: number): PassTier | undefined {
  const d = p.data.don;
  return d && d.t > 0 && d.until > now ? passTier(d.t) : undefined;
}

const MSK = 3 * 3_600_000;
const DAY = 86_400_000;
/** Номер дня по Москве. */
const dayNum = (ms: number) => Math.floor((ms + MSK) / DAY);

/** Сколько кристаллов выплаты положено к этому моменту: день платежа - первый, последний день добивает остаток. */
export function grantDue(a: number, start: number, days: number, now: number): number {
  const k = dayNum(now) - dayNum(start) + 1;
  if (k <= 0) return 0;
  if (k >= days) return a;
  return k * Math.floor(a / days);
}

/** Начислить набежавшие кристаллы пропуска. Возвращает, сколько добавлено. */
export function accruePass(p: Player, now: number): number {
  const gr = p.data.don?.gr;
  if (!gr?.length) return 0;
  let add = 0;
  for (const g of gr) {
    const due = grantDue(g.a, g.s, g.d, now);
    if (due > g.c) {
      add += due - g.c;
      g.c = due;
    }
  }
  // выплату убираем на следующий день после последнего (чтобы видеть «сегодня +N»)
  p.data.don!.gr = gr.filter((g) => g.c < g.a || dayNum(now) - dayNum(g.s) + 1 <= g.d);
  p.gems += add;
  return add;
}


/** Сколько набежало к выдаче прямо сейчас (для проверки без записи). */
export function passDue(p: Player, now: number): number {
  return (p.data.don?.gr ?? []).reduce((s, g) => s + Math.max(0, grantDue(g.a, g.s, g.d, now) - g.c), 0);
}


/** В начале каждого изменения героя: снять истёкший пропуск и начислить кристаллы за прошедшие дни. */
export function passTick(p: Player, now: number): void {
  const d = p.data.don;
  if (!d) return;
  if (d.t > 0 && d.until <= now) d.t = 0;
  accruePass(p, now);
}

/**
 * Перенести состояние подписки на героя: уровень, срок, кристаллы сундука, титулы, питомец.
 * Можно вызывать сколько угодно раз - выдаётся только ещё не выданное.
 */
export function applyDonor(p: Player, row: DonorRow, now: number): { gems: number; got: string[] } {
  const until = row.until ? Date.parse(row.until) : 0;
  const tier = row.active && until > now ? row.tier : 0;
  const d = p.data.don ?? { t: 0, until: 0 };
  d.t = tier;
  d.until = until;
  // выданное считается по аккаунту: новый герой не получит прошлые платежи повторно
  const gl = Math.max(d.gl ?? 0, row.credited ?? 0);
  d.gl = gl;
  const fresh = row.grants.filter((g) => g.id > gl);
  d.gr = [...(d.gr ?? []), ...fresh.map((g) => ({ i: g.id, a: g.amount, s: Date.parse(g.start), d: g.days, c: 0 }))];
  if (fresh.length) d.gl = Math.max(gl, ...fresh.map((g) => g.id));
  p.data.don = d;
  const gems = accruePass(p, now);
  const got: string[] = [];
  if (tier) {
    for (const x of PASS) {
      if (x.t > tier) break;
      if (x.title && !(p.data.xt ?? []).includes(x.title)) {
        p.data.xt = [...(p.data.xt ?? []), x.title];
        got.push(`🎖 титул «${PASS_TITLES[x.title]}»`);
      }
      if (x.pet && !(p.data.pets ?? []).includes(x.pet)) {
        givePet(p, x.pet);
        got.push("🌟 питомец «Звёздный феникс»");
      }
    }
  }
  return { gems, got };
}

/** Можно ли сейчас забрать подарок покровителя. */
export function giftReady(p: Player, now: number): boolean {
  return !!passOf(p, now) && p.data.don!.dg !== mskDay(now);
}

/** Состав подарка списком (строки «• ...»). */
export function giftList(g: PassTier["gift"], pad = ""): string[] {
  return giftText(g).split(", ").map((x) => `${pad}• ${x}`);
}

/** Состав подарка строкой. */
export function giftText(g: PassTier["gift"]): string {
  return [
    `${g.gems} 💎`, `${g.gold} 🪙`,
    ...(g.small ? [`🧪 ×${g.small}`] : []), ...(g.big ? [`⚗ ×${g.big}`] : []),
    ...(g.ore ? [`⛏ ×${g.ore}`] : []), ...(g.herb ? [`🌿 ×${g.herb}`] : []),
  ].join(", ");
}

/** Отметить подарок дня как отданный (себе или другу) и вернуть его состав. */
export function takeGift(p: Player, now: number): PassTier["gift"] {
  const t = passOf(p, now);
  if (!t) throw new GameError("Подарок покровителя - для владельцев пропуска Эльтара: «пропуск».");
  const day = mskDay(now);
  if (p.data.don!.dg === day) throw new GameError("Сегодняшний подарок уже забран. Новый - завтра!");
  p.data.don!.dg = day;
  return t.gift;
}

/** Положить подарок в сумку героя. */
export function addGift(p: Player, g: PassTier["gift"]): void {
  p.gems += g.gems;
  p.gold += g.gold;
  p.data.potions.small += g.small;
  p.data.potions.big += g.big;
  p.data.mats.ore += g.ore;
  p.data.mats.herb += g.herb;
}

/** Забрать подарок покровителя себе (раз в день по Москве). */
export function claimGift(p: Player, now: number): PassTier["gift"] {
  const g = takeGift(p, now);
  addGift(p, g);
  return g;
}

/** Сколько кристаллов покровитель может перевести друзьям сегодня (не больше сундука своего уровня в день). */
export function gemsGiftLeft(p: Player, now: number): number {
  if (p.data.nl) return 1_000_000;
  const t = passOf(p, now);
  if (!t) return 0;
  const gs = p.data.don!.gs;
  return Math.max(0, t.chest - (gs?.d === mskDay(now) ? gs.n : 0));
}

/** Списать кристаллы на подарок другу. */
export function takeGems(p: Player, n: number, now: number): void {
  if (p.data.nl) {
    if (!Number.isInteger(n) || n < 1) throw new GameError("Сколько кристаллов подарить? Пример: «подарить 12 50».");
    if (p.gems < n) throw new GameError(`У вас ${p.gems} 💎.`);
    p.gems -= n;
    return;
  }
  if (!passOf(p, now)) throw new GameError("Дарить кристаллы могут владельцы пропуска Эльтара: «пропуск».");
  if (!Number.isInteger(n) || n < 1) throw new GameError("Сколько кристаллов подарить? Пример: «подарить 12 50».");
  const left = gemsGiftLeft(p, now);
  if (n > left) throw new GameError(left ? `Сегодня можно подарить ещё ${left} 💎.` : "Сегодняшний лимит подарков кристаллами исчерпан. Завтра - снова.");
  if (p.gems < n) throw new GameError(`У вас ${p.gems} 💎.`);
  const day = mskDay(now);
  const gs = p.data.don!.gs?.d === day ? p.data.don!.gs! : { d: day, n: 0 };
  p.data.don!.gs = { d: day, n: gs.n + n };
  p.gems -= n;
}

/** Бесплатное восполнение энергии по пропуску. true - использовано, false - бесплатных нет. */
export function passRefill(p: Player, now: number): boolean {
  const t = passOf(p, now);
  if (!t || !t.refills) return false;
  if (p.data.energy >= BALANCE.energyMax) throw new GameError("Энергия и так полная.");
  const day = mskDay(now);
  const rf = p.data.don!.rf?.d === day ? p.data.don!.rf! : { d: day, n: 0 };
  if (rf.n >= t.refills) return false;
  p.data.don!.rf = { d: day, n: rf.n + 1 };
  p.data.energy = BALANCE.energyMax;
  return true;
}

export function passRefillsLeft(p: Player, now: number): number {
  const t = passOf(p, now);
  if (!t) return 0;
  const rf = p.data.don!.rf;
  return Math.max(0, t.refills - (rf?.d === mskDay(now) ? rf.n : 0));
}

/** Бесплатная смена имени раз в месяц (уровень 4 и выше). true - эта смена бесплатна. */
export function passRename(p: Player, now: number): boolean {
  const t = passOf(p, now);
  if (!t || t.t < 4) return false;
  const month = mskDay(now).slice(0, 7);
  if (p.data.don!.rn === month) return false;
  p.data.don!.rn = month;
  return true;
}

/** Рамка карточки героя (цвет) по пропуску. */
export function passFrame(p: Player, now: number): number | undefined {
  return passOf(p, now)?.frame;
}

const until = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10).split("-").reverse().join(".");


export interface DonutCtx extends Ctx {
  admins: () => number[];
  /** доля сундука пригласившим (один раз на выплату) */
  refShare?: (u: number, grantId: number, chest: number) => Promise<void>;
  send(peer: number, text: string): Promise<void>;
}

/** Типы событий Callback API, которые обрабатывает пропуск. */
export const DONUT_EVENTS = [
  "donut_subscription_create", "donut_subscription_prolonged", "donut_subscription_price_changed",
  "donut_subscription_cancelled", "donut_subscription_expired",
] as const;

export class Donut {
  constructor(private c: DonutCtx) {}

  /** Событие VK Доната (повторы уже отсеяны по event_id). */
  async onEvent(type: string, o: any): Promise<void> {
    const u = Number(o?.user_id);
    if (!Number.isInteger(u) || u <= 0) return;
    const pay = type === "donut_subscription_create" || type === "donut_subscription_prolonged";
    const amount = Math.round(Number(type === "donut_subscription_price_changed" ? o.amount_new : o.amount) || 0);
    const tier = tierByAmount(amount);
    let chest = 0;
    if (pay) chest = passTier(tier)?.chest ?? 0;
    if (type === "donut_subscription_price_changed") {
      // переход на дорогой уровень: доплата → разница сундуков
      const old = passTier(tierByAmount(Math.round(Number(o.amount_old) || 0)))?.chest ?? 0;
      chest = Math.max(0, (passTier(tier)?.chest ?? 0) - old);
    }
    const kind = type.replace("donut_subscription_", "");
    const row = await this.c.store.donutEvent(u, kind, amount, tier, chest, PASS_DAYS, PASS_GRANT_DAYS);
    const grant = chest ? row.grants[row.grants.length - 1] : undefined;
    const s = await this.sync(u).catch((e) => {
      console.error("donut sync", e);
      return null;
    });
    const t = passTier(tier);
    let text = "";
    if (type === "donut_subscription_create" || type === "donut_subscription_prolonged") {
      text = [
        type === "donut_subscription_create" ? "💛 Спасибо, что поддержали Эльтар!" : "💛 Пропуск продлён, спасибо!",
        t ? `${t.emoji} Пропуск «${t.name}» активен до ${until(Date.parse(row.until!))}.` : `Сумма ${amount} ₽ меньше первого уровня пропуска (${PASS[0].price} ₽), бонусов нет.`,
        ...(grant ? [s ? `🎁 Сундук: +${grant.amount} 💎 уже у героя.` : `🎁 Сундук: ${grant.amount} 💎 ждёт вас: создайте героя - «начать».`] : []),
        ...(t ? ["", "🎀 Каждый день - подарок покровителя:", ...giftList(t.gift), "Забрать: «подарок».", ""] : []),
        ...(s?.got.length ? ["Открыто:", ...s.got.map((x) => `• ${x}`)] : []),
        "Все бонусы: «пропуск».",
      ].join("\n");
    } else if (type === "donut_subscription_price_changed") {
      text = t ? [
        `${t.emoji} Теперь ваш пропуск: «${t.name}».`,
        ...(grant ? [`🎁 Доплата за уровень: +${grant.amount} 💎.`] : []),
        "🎀 Подарок покровителя теперь:",
        ...giftList(t.gift),
        ...(s?.got.length ? ["Открыто:", ...s.got.map((x) => `• ${x}`)] : []),
      ].join("\n") : "";
    } else if (type === "donut_subscription_cancelled") {
      text = row.until ? `Подписка отменена. Бонусы пропуска действуют до ${until(Date.parse(row.until))}. Спасибо за поддержку!` : "";
    } else if (type === "donut_subscription_expired") {
      text = "Пропуск Эльтара закончился. Титулы и питомец остаются с вами. Вернуть бонусы: «пропуск».";
    }
    if (text) await this.c.send(u, text);
    if (grant && this.c.refShare) await this.c.refShare(u, grant.id, grant.amount).catch((e) => console.error("ref share", e));
    if (type === "donut_subscription_create") {
      const p = await this.c.store.getPlayer(u).catch(() => null);
      const who = p ? `${mention(u, p.name)} (${p.level} ур.)` : `id${u} (без героя)`;
      for (const a of this.c.admins()) await this.c.send(a, `💛 Новый покровитель: ${who}\n💳 Сумма: ${amount} ₽\n🎟 Уровень: ${t ? `«${t.name}»` : "ниже первого"}`);
    }
  }

  /** Перенести подписку на героя. null - нет записи или нет героя. */
  async sync(u: number): Promise<{ gems: number; got: string[] } | null> {
    const row = await this.c.store.donutGet(u);
    if (!row) return null;
    if (!(await this.c.store.getPlayer(u))) return null;
    const { p, r } = await this.c.mutate(u, (p) => applyDonor(p, row, this.c.now()));
    const gl = p.data.don?.gl ?? 0;
    if (gl > row.credited) await this.c.store.donutCredit(u, gl);
    return r;
  }

  /** Подарок другу: подарок дня (gems не задано) или кристаллы со своего счёта. */
  async giftFriend(u: number, to: number, gems?: number): Promise<View> {
    if (to === u) throw new GameError("Себе подарок забирается кнопкой «🎀 Подарок» или командой «подарок».");
    humanOnly(to);
    const friend = await this.c.store.getPlayer(to);
    if (!friend) throw new GameError("У этого игрока ещё нет героя.");
    if (friend.banned) throw new GameError("Этот герой заблокирован.");
    const now = this.c.now();
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    let gift: PassTier["gift"] | undefined;
    if (gems === undefined) {
      gift = (await this.c.mutate(u, (p) => takeGift(p, now))).r;
      try {
        await this.c.mutate(to, (p) => addGift(p, gift!));
      } catch (e) {
        // не дошло - подарок дня возвращается дарителю
        await this.c.mutate(u, (p) => {
          if (p.data.don?.dg === mskDay(now)) delete p.data.don.dg;
        }).catch((x) => console.error("gift refund", x));
        throw e;
      }
    } else {
      await this.c.mutate(u, (p) => takeGems(p, gems, now));
      try {
        await this.c.mutate(to, (p) => {
          p.gems += gems;
        });
      } catch (e) {
        await this.c.mutate(u, (p) => {
          p.gems += gems;
          if (p.data.don?.gs?.d === mskDay(now)) p.data.don.gs.n = Math.max(0, p.data.don.gs.n - gems);
        }).catch((x) => console.error("gems refund", x));
        throw e;
      }
    }
    await this.c.store.donutGiftLog(u, to, gift ? "gift" : "gems", gift ? gift.gems : gems!).catch((e) => console.error("gift log", e));
    const what = gift ? `подарок покровителя:\n${giftList(gift).join("\n")}\n` : `${gems} 💎`;
    await this.c.send(to, `🎁 ${me.name} (ID ${me.num ?? "?"}) дарит вам ${what}!\nСпасибо можно сказать в ответ. Свой пропуск: «пропуск».`);
    const left = gemsGiftLeft((await this.c.store.getPlayer(u))!, now);
    return {
      text: [
        `🎁 Отправлено: ${friend.name} получает ${what}.`,
        gift ? "Свой подарок дня вы отдали другу, новый - завтра." : `Сегодня можно подарить ещё ${left} 💎.`,
      ].join("\n"),
      snack: "Подарок отправлен!",
    };
  }

  /** Забрать подарок покровителя. */
  async gift(u: number, o?: number): Promise<View> {
    const { r } = await this.c.mutate(u, (p) => claimGift(p, this.c.now()));
    const v = await this.view(u, o, ["🎀 Подарок покровителя:", ...giftList(r)]);
    return { ...v, snack: `+${r.gems} 💎 +${r.gold} 🪙` };
  }

  /** Экран «Пропуск Эльтара». */
  async view(u: number, o?: number, prefix: string[] = []): Promise<View> {
    const s = await this.sync(u).catch((e) => {
      console.error("donut view", e);
      return null;
    });
    const p = await this.c.store.getPlayer(u);
    if (!p) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    const now = this.c.now();
    const cur = passOf(p, now);
    const gid = await this.c.groupId().catch(() => 0);
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      "💳 Пропуск Эльтара",
      "Ежемесячная подписка VK Донат. За каждый платёж - сундук кристаллов сразу, а каждый день - подарок покровителя.",
      "",
      cur ? `Ваш пропуск: ${cur.emoji} «${cur.name}» до ${until(p.data.don!.until)}` : "У вас пока нет пропуска.",
      ...(s?.gems ? [`🎁 Получено: +${s.gems} 💎`] : []),
      ...(cur ? [giftReady(p, now) ? "🎀 Подарок покровителя ждёт вас!" : "🎀 Сегодняшний подарок забран, новый - завтра."] : []),
      ...(s?.got.length ? ["Открыто:", ...s.got.map((x) => `• ${x}`)] : []),
      ...(cur?.refills ? [`⚡ Бесплатных восполнений сегодня: ${passRefillsLeft(p, now)}`] : []),
      ...(cur ? [
        `🎁 Подарить другу: «подарить ID» - свой подарок дня, «подарить ID 50» - кристаллы (сегодня до ${gemsGiftLeft(p, now)} 💎).`,
      ] : []),
      "",
    ];
    for (const t of PASS) lines.push(`${t.emoji} ${t.name}: ${t.price} ₽ в месяц${cur?.t === t.t ? " ✅" : ""}`, `      сразу ${t.chest} 💎`, `      опыт +${Math.round(t.xp * 100)}%`);
    lines.push("", "Нажмите на уровень, чтобы увидеть всё, что в нём есть.", "Сила в бою за деньги не продаётся: только время и удобство.");
    const rows: Button[][] = [];
    if (cur && giftReady(p, now)) rows.push([btn.cb("🎀 Забрать подарок", this.c.pl({ a: "pgf" }, o), "positive")]);
    for (let i = 0; i < PASS.length; i += 2) rows.push(PASS.slice(i, i + 2).map((t) => btn.cb(`${t.emoji} ${t.name}`, this.c.pl({ a: "pass", t: t.t }, o))));
    if (gid) rows.push([btn.link("💛 Оформить пропуск", `https://vk.com/club${gid}`)]);
    rows.push([btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  /** Один уровень пропуска целиком. */
  async tier(u: number, n: number, o?: number): Promise<View> {
    const t = PASS.find((x) => x.t === n), p = await this.c.store.getPlayer(u);
    if (!t) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const gid = await this.c.groupId().catch(() => 0), mine = !!p && passOf(p, this.c.now())?.t === t.t;
    return {
      text: [
        `${t.emoji} ${t.name}: ${t.price} ₽ в месяц${mine ? " ✅" : ""}`, "", "🎁 Сразу:", `• ${t.chest} 💎`, "", "🎀 Каждый день:", ...giftList(t.gift), "", "⭐ Весь месяц:", `• опыт +${Math.round(t.xp * 100)}%`,
        ...(t.gold ? [`• золото +${Math.round(t.gold * 100)}%`] : []), ...(t.refills ? [`• бесплатных восполнений ⚡ в день: ${t.refills}`] : []), ...t.extra.map((x) => `• ${x}`),
        "", "Титулы и питомцы младших уровней тоже ваши.", "Оформить: в группе кнопка «VK Донат», там выберите уровень.",
      ].join("\n"),
      kb: inline([...(gid ? [[btn.link("💛 Оформить пропуск", `https://vk.com/club${gid}`)]] : []), [btn.cb("◀ Все уровни", this.c.pl({ a: "pass" }, o))]]),
    };
  }

  /**
   * Раз в сутки: сверка с ВК (groups.getMembers filter=donut). Ловит пропущенные события:
   * дон есть в списке, а срок вышел - продлеваем на сутки; нет в списке и срок вышел - снимаем.
   */
  async reconcile(): Promise<string> {
    const gid = await this.c.groupId();
    if (!gid) return "донат: нет id сообщества";
    const ids: number[] = [];
    for (let off = 0; off < 20000; off += 1000) {
      const r = await this.c.vk.call<any>("groups.getMembers", { group_id: gid, filter: "donut", offset: off, count: 1000 });
      const items: number[] = (r?.items ?? []).map(Number);
      ids.push(...items);
      if (items.length < 1000) break;
    }
    const changed = await this.c.store.donutReconcile(ids);
    for (const u of changed) await this.sync(u).catch((e) => console.error("donut reconcile sync", u, e));
    return `донат: донов ${ids.length}, исправлено ${changed.length}`;
  }
}

/** Строка пропуска в профиле. */
export function passLine(p: Player, now: number): string | null {
  const t = passOf(p, now);
  if (!t) return null;
  return `✦ Пропуск «${t.name}» ${t.emoji}${giftReady(p, now) ? "\n🎀 Подарок ждёт!" : ""}`;
}

