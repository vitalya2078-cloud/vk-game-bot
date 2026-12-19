// «Пропуск Эльтара»: ежемесячная подписка VK Донат (уровни сообщества) → бонусы героя.
// ВК присылает события donut_subscription_* с суммой, уровень пропуска узнаём по цене.
// Кристаллы сундука копятся в eltar.donors (chest_total), герой получает разницу с уже выданным (don.cg),
// поэтому повторная синхронизация ничего не удваивает, а запись героя защищена версией.

import { BALANCE } from "./content.ts";
import { GameError, Player } from "./engine.ts";
import { givePet, mskDay } from "./progress.ts";
import { btn, Button, inline, mention } from "./vk.ts";
import { Ctx } from "./features.ts";
import { PASS, PASS_TITLES, PassTier, passTier } from "./meta2.ts";
export { PASS, PASS_TITLES, passTier };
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

/** Снять истёкший пропуск (в начале каждого изменения героя). */
export function expirePass(p: Player, now: number): void {
  const d = p.data.don;
  if (d && d.t > 0 && d.until <= now) d.t = 0;
}

/**
 * Перенести состояние подписки на героя: уровень, срок, кристаллы сундука, титулы, питомец.
 * Можно вызывать сколько угодно раз - выдаётся только ещё не выданное.
 */
export function applyDonor(p: Player, row: DonorRow, now: number): { gems: number; got: string[] } {
  const until = row.until ? Date.parse(row.until) : 0;
  const tier = row.active && until > now ? row.tier : 0;
  const d = p.data.don ?? { t: 0, until: 0, cg: 0 };
  const gems = Math.max(0, row.chest_total - (d.cg ?? 0));
  d.t = tier;
  d.until = until;
  d.cg = row.chest_total;
  p.data.don = d;
  p.gems += gems;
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

/** Кристаллы пропуска к ежедневному дару (один раз в день). */
export function passDaily(p: Player, now: number): number {
  const t = passOf(p, now);
  if (!t) return 0;
  const day = mskDay(now);
  if (p.data.don!.dg === day) return 0;
  p.data.don!.dg = day;
  p.gems += t.daily;
  return t.daily;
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
    const row = await this.c.store.donutEvent(u, kind, amount, tier, chest, PASS_DAYS);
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
        ...(chest ? [s ? `🎁 Сундук: +${chest} 💎 уже у героя.` : `🎁 Сундук: ${chest} 💎 ждёт вас: создайте героя - «начать».`] : []),
        ...(s?.got.length ? [`Открыто: ${s.got.join(", ")}`] : []),
        "Все бонусы: «пропуск».",
      ].join("\n");
    } else if (type === "donut_subscription_price_changed") {
      text = t ? [`${t.emoji} Теперь ваш пропуск: «${t.name}».`, ...(chest ? [`🎁 Доплата за уровень: +${chest} 💎.`] : []), ...(s?.got.length ? [`Открыто: ${s.got.join(", ")}`] : [])].join("\n") : "";
    } else if (type === "donut_subscription_cancelled") {
      text = row.until ? `Подписка отменена. Бонусы пропуска действуют до ${until(Date.parse(row.until))}. Спасибо за поддержку!` : "";
    } else if (type === "donut_subscription_expired") {
      text = "Пропуск Эльтара закончился. Титулы и питомец остаются с вами. Вернуть бонусы: «пропуск».";
    }
    if (text) await this.c.send(u, text);
    if (type === "donut_subscription_create") {
      const p = await this.c.store.getPlayer(u).catch(() => null);
      const who = p ? `${mention(u, p.name)} (${p.level} ур.)` : `id${u} (без героя)`;
      for (const a of this.c.admins()) await this.c.send(a, `💛 Новый покровитель: ${who}, ${amount} ₽, уровень ${t ? `«${t.name}»` : "ниже первого"}.`);
    }
  }

  /** Перенести подписку на героя. null - нет записи или нет героя. */
  async sync(u: number): Promise<{ gems: number; got: string[] } | null> {
    const row = await this.c.store.donutGet(u);
    if (!row) return null;
    if (!(await this.c.store.getPlayer(u))) return null;
    const { r } = await this.c.mutate(u, (p) => applyDonor(p, row, this.c.now()));
    return r;
  }

  /** Экран «Пропуск Эльтара». */
  async view(u: number, o?: number): Promise<View> {
    const s = await this.sync(u).catch((e) => {
      console.error("donut view", e);
      return null;
    });
    const p = await this.c.store.getPlayer(u);
    if (!p) throw new GameError("Сначала создайте героя - напишите «начать».");
    const now = this.c.now();
    const cur = passOf(p, now);
    const gid = await this.c.groupId().catch(() => 0);
    const lines = [
      "💳 Пропуск Эльтара",
      "Ежемесячная подписка VK Донат. Каждый платёж - сундук кристаллов, а весь месяц - бонусы героя.",
      "",
      cur ? `Ваш пропуск: ${cur.emoji} «${cur.name}» до ${until(p.data.don!.until)}` : "У вас пока нет пропуска.",
      ...(s?.gems ? [`🎁 Получено: +${s.gems} 💎`] : []),
      ...(s?.got.length ? [`Открыто: ${s.got.join(", ")}`] : []),
      ...(cur?.refills ? [`⚡ Бесплатных восполнений сегодня: ${passRefillsLeft(p, now)}`] : []),
      "",
    ];
    for (const t of PASS) {
      const perks = [
        `сундук ${t.chest} 💎`, `+${t.daily} 💎 к дару`, `опыт +${Math.round(t.xp * 100)}%`,
        ...(t.gold ? [`золото +${Math.round(t.gold * 100)}%`] : []),
        ...(t.refills ? [`⚡ ×${t.refills} в день бесплатно`] : []),
        ...t.extra,
      ];
      lines.push(`${t.emoji} ${t.name} · ${t.price} ₽/мес${cur?.t === t.t ? " ✅" : ""}`, `   ${perks.join(", ")}`);
    }
    lines.push(
      "",
      "Каждый уровень включает титулы и питомца уровней ниже. Сила в бою за деньги не продаётся: только время и удобство.",
      "Оформить: на странице сообщества кнопка «VK Донат», выберите уровень.",
    );
    const rows: Button[][] = [];
    if (gid) rows.push([btn.link("💛 Оформить пропуск", `https://vk.com/club${gid}`)]);
    rows.push([btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows) };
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
  return t ? `✦ Пропуск «${t.name}» ${t.emoji}` : null;
}

