// Аукцион: торги за вещи. Ставка сразу снимает золото, перебитому оно возвращается; всё в SQL одной транзакцией.

import { RARITIES, SLOT_INFO } from "./content.ts";
import { free, GameError, invMax, Item, itemRequiredLevel, Player, sellPrice } from "./engine.ts";
import { span } from "./life.ts";
import { lwKeep } from "./saga.ts";
import type { SocialCtx } from "./social.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const AUC = { fee: 0.05, step: 0.1, hours: 12, extendMin: 10, max: 3, page: 5, start: 2, buyout: 30 };
export interface AucLot { id: number; seller: number; item: Item; start: number; buyout: number; bid: number | null; bidder: number | null; ends_at: string; status: string; name?: string | null }

/** Наименьшая следующая ставка (та же формула в g_auc_bid). */
export const minBid = (l: AucLot) => Math.min(l.buyout, l.bid === null ? l.start : Math.ceil(Math.round(l.bid * (1 + AUC.step) * 1e6) / 1e6));

export class Auction {
  constructor(private c: SocialCtx) {}

  private left = (l: AucLot) => span(Math.max(60_000, Date.parse(l.ends_at) - this.c.now()));

  async route(u: number, p: Player, a: string, x: Record<string, unknown>): Promise<View | null> {
    const i = Number(x.i);
    switch (a) {
      case "auc": return this.list(p, Number(x.pg ?? 0));
      case "auL": return this.lot(p, i);
      case "auB": return this.bid(u, i, Number(x.n));
      case "auM": return this.mine(p);
      case "auT": return this.take(u, i);
      case "auS": return this.sell(p, i);
      case "auY": return this.put(u, i);
      default: return null;
    }
  }

  async list(p: Player, page = 0): Promise<View> {
    page = Math.max(0, Math.floor(page) || 0);
    const r = await this.c.store.aucPage(page * AUC.page, AUC.page, this.c.now());
    return {
      text: [
        "🔨 Аукцион", "", "Кто даст больше, тот и заберёт вещь.", "",
        ...(r.lots.length ? r.lots.map((l, k) => `${k + 1}. ${SLOT_INFO[l.item.slot].emoji} ${this.c.itemLine(l.item)}\n      📏 ${l.item.ilvl} ур.\n      💰 ${l.bid === null ? `от ${fmt(l.start)}` : `ставка ${fmt(l.bid)}`} 🪙\n      ⏳ ${this.left(l)}`)
          : ["Торгов пока нет.", "", "Выставить вещь: сумка, вещь, «На рынок», «На аукцион»."]),
        "", `🪙 У вас: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([
        r.lots.map((l, k) => btn.cb(`${k + 1}`, { a: "auL", i: l.id }, "primary")),
        [...(page ? [btn.cb("◀", { a: "auc", pg: page - 1 })] : []), ...((page + 1) * AUC.page < r.total ? [btn.cb("▶", { a: "auc", pg: page + 1 })] : [])],
        [btn.cb("📦 Мои торги", { a: "auM" }), btn.cb("⚖ Рынок", { a: "mkt" })],
      ].filter((x) => x.length)),
    };
  }

  private async lot(p: Player, id: number, pre: string[] = []): Promise<View> {
    const l = await this.c.store.aucGet(id);
    if (!l || l.status !== "open" || Date.parse(l.ends_at) <= this.c.now()) return { ...(await this.list(p)), snack: "Торги закончились" };
    const it = l.item, need = itemRequiredLevel(it), n = minBid(l), mine = l.bidder === p.id;
    const more = Math.min(l.buyout, n * 2);
    const b = (x: number, c: "primary" | "positive" | "secondary", t = `💰 ${fmt(x)}`) => btn.cb(t, { a: "auB", i: id, n: x }, c);
    return {
      text: [
        ...pre, ...(pre.length ? [""] : []),
        `🔨 Торги №${l.id}`, "", `${SLOT_INFO[it.slot].emoji} ${this.c.itemLine(it)}`, `💠 Редкость: ${RARITIES[it.rarity].name}`,
        `📏 Уровень вещи: ${need}${p.level < need ? " 🔒" : ""}`, `👤 Продавец: ${l.name ?? "герой"}`, "",
        l.bid === null ? `💰 Начальная цена: ${fmt(l.start)} 🪙` : `💰 Ставка: ${fmt(l.bid)} 🪙${mine ? " (ваша)" : ""}`,
        `⚡ Купить сразу: ${fmt(l.buyout)} 🪙`, `⏳ Осталось: ${this.left(l)}`, "",
        `🪙 У вас: ${fmt(p.gold)}`, "", "Ставка сразу снимает золото. Перебьют, и оно вернётся.",
      ].join("\n"),
      kb: inline([
        l.seller === p.id || mine ? [] : [b(n, "positive"), ...(more > n && more < l.buyout ? [b(more, "primary")] : [])],
        l.seller === p.id ? [] : [b(l.buyout, "secondary", "⚡ Купить сразу")],
        [btn.cb("◀ Аукцион", { a: "auc" })],
      ].filter((x) => x.length)),
    };
  }

  private async bid(u: number, id: number, n: number): Promise<View> {
    if (!(n > 0)) throw new GameError("Неверная ставка.");
    const r = await this.c.store.aucBid(u, id, Math.floor(n), this.c.now());
    const p = (await this.c.store.getPlayer(u))!;
    if (!r.ok) {
      const v = await this.lot(p, id);
      return { ...v, snack: r.reason === "mine" ? "Ваша ставка и так последняя" : `Уже перебили: нужно от ${fmt(r.min ?? 0)} 🪙` };
    }
    const name = r.item.name;
    if (r.prev) await this.tell(r.prev, `🔨 Вашу ставку на «${name}» перебили.\nЗолото вернулось, новая ставка: ${fmt(r.bid!)} 🪙.`, r.status === "open" ? [[btn.cb("💰 Поднять ставку", { a: "auL", i: id }, "positive")]] : []);
    if (r.status === "sold") {
      await this.sold(r);
      return { ...(await this.mine(p, [`🎉 Вещь ваша: ${this.c.itemLine(r.item)}`])), snack: "Куплено!" };
    }
    return { ...(await this.lot(p, id, ["✅ Ставка принята."])), snack: `Ставка: ${fmt(r.bid!)} 🪙` };
  }

  private async mine(p: Player, pre: string[] = []): Promise<View> {
    const l = await this.c.store.aucMine(p.id), take: Button[] = [];
    const lines = l.map((x) => {
      const state = x.status === "sold" ? "🎉 вы выиграли, заберите" : x.status === "back" ? "↩ не купили, заберите"
        : `${x.seller === p.id ? "продаёте" : "ваша ставка"}: ${x.bid === null ? `от ${fmt(x.start)}` : fmt(x.bid)} 🪙\n      ⏳ ${this.left(x)}`;
      if (x.status !== "open" && take.length < 5) take.push(btn.cb(`📦 Забрать ${take.length + 1}`, { a: "auT", i: x.id }, "positive"));
      return `${x.status === "open" ? "•" : `${take.length}.`} ${this.c.itemLine(x.item)}\n      ${state}`;
    });
    return {
      text: [...pre, ...(pre.length ? [""] : []), "📦 Мои торги", "", ...(lines.length ? lines : ["Пока ничего."])].join("\n"),
      kb: inline([take.slice(0, 2), take.slice(2, 4), take.slice(4), [btn.cb("🔨 Аукцион", { a: "auc" }), btn.cb("🎒 Сумка", { a: "bag" })]].filter((x) => x.length)),
    };
  }

  private async take(u: number, id: number): Promise<View> {
    const r = await this.c.store.aucTake(u, id, invMax((await this.c.store.getPlayer(u))!));
    return { ...(await this.mine((await this.c.store.getPlayer(u))!, [`📦 В сумке: ${this.c.itemLine(r.item)}`])), snack: "Вещь в сумке" };
  }

  private prices(it: Item) {
    const base = Math.max(5, sellPrice(it));
    return { start: base * AUC.start, buyout: base * AUC.buyout };
  }

  private sell(p: Player, id: number): View {
    const it = p.data.inv.find((x) => x.id === id);
    if (!it) throw new GameError("Этой вещи уже нет в сумке.");
    lwKeep(it);
    const c = this.prices(it);
    return {
      text: ["🔨 На аукцион", "", this.c.itemLine(it), "", `💰 Начальная цена: ${fmt(c.start)} 🪙`, `⚡ Купить сразу: ${fmt(c.buyout)} 🪙`, `⏳ Торги: ${AUC.hours} часов`, `📉 Комиссия: ${AUC.fee * 100}%`, "",
        "Снять вещь с торгов нельзя. Не купят, и она вернётся к вам."].join("\n"),
      kb: inline([[btn.cb("🔨 Выставить", { a: "auY", i: id }, "positive")], [btn.cb("◀ К вещи", { a: "it", i: id })]]),
    };
  }

  private async put(u: number, id: number): Promise<View> {
    const p = await this.c.store.getPlayer(u), it = p?.data.inv.find((x) => x.id === id);
    if (!p || !it) throw new GameError("Этой вещи уже нет в сумке.");
    if (p.data.battle) throw new GameError("Сначала закончите бой.");
    lwKeep(it);
    const c = this.prices(it);
    await this.c.store.aucNew(u, id, c.start, c.buyout, free(p) ? 1000 : AUC.max, this.c.now() + AUC.hours * 3_600_000);
    return { ...(await this.mine((await this.c.store.getPlayer(u))!, ["🔨 Торги начались!"])), snack: "Вещь на торгах" };
  }

  private tell(to: number, text: string, rows: Button[][] = []): Promise<void> {
    return this.c.sendView(to, { text, ...(rows.length ? { kb: inline(rows) } : {}) }).catch((e) => console.error("auction notify", to, (e as Error).message));
  }

  private sold(l: AucLot): Promise<void> {
    return this.tell(l.seller, `🔨 Продано на аукционе: ${l.item.name}\n💰 Вам: +${fmt(l.bid! - Math.floor(l.bid! * AUC.fee))} 🪙`);
  }

  /** Завершить торги, у которых вышло время. */
  async sweep(): Promise<number> {
    const done = await this.c.store.aucDue(this.c.now());
    const row = [[btn.cb("📦 Забрать", { a: "auM" }, "positive")]];
    for (const l of done) {
      if (l.status === "sold") {
        await this.sold(l);
        await this.tell(l.bidder!, `🎉 Вы выиграли торги: ${l.item.name}\n💰 Цена: ${fmt(l.bid!)} 🪙`, row);
      } else await this.tell(l.seller, `🔨 Торги закончились без ставок: ${l.item.name}\nВещь можно забрать.`, row);
    }
    return done.length;
  }
}
