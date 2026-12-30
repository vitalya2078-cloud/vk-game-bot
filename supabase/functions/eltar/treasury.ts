// Перевод золота другу (с подтверждением, порогами, лимитом и комиссией) и фонд владельца бота:
// комиссия копится в eltar.treasury, видит и тратит её только владелец (ELTAR_OWNER_ID).

import { humanOnly } from "./npc.ts";
import { GameError, Player } from "./engine.ts";
import { GOLD_SEND, goldFee } from "./meta2.ts";
import { passOf } from "./donut.ts";
import { btn, fmt, inline, mention } from "./vk.ts";
import type { Ctx } from "./features.ts";
import type { View } from "./bot.ts";

export interface TreasuryCtx extends Ctx {
  /** id ВК владельца бота (0 - не задан) */
  owner: () => Promise<number>;
  send(peer: number, text: string): Promise<void>;
}

/** Лимит перевода в день для героя. */
export function goldLimit(p: Player, now: number): number {
  return p.level * GOLD_SEND.perLevel * (passOf(p, now) ? GOLD_SEND.passMul : 1);
}

const KIND: Record<string, string> = { fee: "комиссия", withdraw: "вывод себе", give: "выдано" };

export class Treasury {
  constructor(private c: TreasuryCtx) {}

  async isOwner(u: number): Promise<boolean> {
    const o = await this.c.owner().catch(() => 0);
    return o > 0 && u === o;
  }

  private async check(u: number, to: number, amount: number): Promise<{ me: Player; friend: Player; fee: number; limit: number; left: number }> {
    if (to === u) throw new GameError("Себе переводить не нужно 🙂");
    if (!Number.isInteger(amount) || amount < GOLD_SEND.min) throw new GameError(`Сколько перевести? Не меньше ${GOLD_SEND.min} 🪙. Пример: «перевести 12 500».`);
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    const friend = await this.c.store.getPlayer(to);
    if (!friend) throw new GameError("У этого игрока ещё нет героя.");
    if (friend.banned) throw new GameError("Этот герой заблокирован.");
    const unl = me.data.nl === true;
    if (!unl && me.level < GOLD_SEND.fromLevel) throw new GameError(`Переводить золото можно с ${GOLD_SEND.fromLevel} уровня (у вас ${me.level}).`);
    if (!unl && friend.level < GOLD_SEND.toLevel) throw new GameError(`Получать переводы можно с ${GOLD_SEND.toLevel} уровня (у ${friend.name} ${friend.level}).`);
    const limit = unl ? 1e12 : goldLimit(me, this.c.now());
    const left = Math.max(0, limit - (await this.c.store.goldSentToday(u)));
    if (amount > left) throw new GameError(left ? `Сегодня можно перевести ещё ${fmt(left)} 🪙 (лимит ${fmt(limit)}).` : `Лимит переводов на сегодня исчерпан (${fmt(limit)} 🪙). Завтра - снова.`);
    const fee = unl ? 0 : goldFee(amount);
    if (me.gold < amount + fee) throw new GameError(`Нужно ${fmt(amount + fee)} 🪙 (перевод ${fmt(amount)} + комиссия ${fmt(fee)}), у вас ${fmt(me.gold)}.`);
    return { me, friend, fee, limit, left };
  }

  /** Шаг 1: показать перевод и попросить подтверждения кнопкой. */
  async prompt(u: number, to: number, amount: number, o?: number): Promise<View> {
    humanOnly(to);
    const { friend, fee, left } = await this.check(u, to, amount);
    return {
      text: [
        "💰 Перевод золота",
        `Кому: ${friend.name} (ID ${friend.num ?? "?"}, ${friend.level} ур.)`,
        `🪙 Сумма: ${fmt(amount)}`,
        `💸 Комиссия ${Math.round(GOLD_SEND.fee * 100)}%: ${fmt(fee)} 🪙`,
        `Спишется: ${fmt(amount + fee)} 🪙`,
        `После перевода сегодня можно ещё ${fmt(left - amount)} 🪙.`,
      ].join("\n"),
      kb: inline([[
        // k - одноразовая метка: двойное нажатие не переведёт дважды
        btn.cb("✅ Перевести", this.c.pl({ a: "gsY", t: to, n: amount, k: `${Math.floor(this.c.now() / 1000).toString(36)}.${Math.floor(this.c.rng() * 2 ** 31).toString(36)}` }, o), "positive"),
        btn.cb("✖ Отмена", this.c.pl({ a: "gsN" }, o), "negative"),
      ]]),
      fresh: true,
    };
  }

  /** Шаг 2: перевод (всё одним действием в базе). */
  async confirm(u: number, to: number, amount: number, key: string): Promise<View> {
    const { me, friend, fee, limit } = await this.check(u, to, amount);
    // метка живёт сутки (отметки о нажатиях база хранит 3 дня - старую кнопку повторно не нажать)
    const born = parseInt(key.split(".")[0] ?? "", 36) * 1000;
    if (!key.includes(".") || !(born > 0) || this.c.now() - born > 86_400_000) throw new GameError("Эта кнопка уже не работает. Напишите перевод заново.");
    if (!(await this.c.store.claimEvent(`gs:${u}:${key}`))) throw new GameError("Этот перевод уже выполнен.");
    const r = await this.c.store.goldSend(u, to, amount, fee, limit);
    if (!r.ok) {
      if (r.reason === "limit") throw new GameError(`Сегодня можно перевести ещё ${fmt(r.left ?? 0)} 🪙.`);
      if (r.reason === "gold") throw new GameError(`Не хватает золота: нужно ${fmt(amount + fee)} 🪙.`);
      throw new GameError("Перевод не прошёл. Попробуйте ещё раз.");
    }
    await this.c.send(to, `💰 ${me.name} (ID ${me.num ?? "?"}) переводит вам ${fmt(amount)} 🪙!`);
    return {
      text: [
        `✅ Переведено: ${friend.name} получает ${fmt(amount)} 🪙.`,
        `Комиссия: ${fmt(fee)} 🪙. Сегодня можно ещё ${fmt(r.left ?? 0)} 🪙.`,
      ].join("\n"),
      snack: "Перевод выполнен",
    };
  }

  // ================= фонд владельца =================

  private async own(u: number): Promise<void> {
    if (!(await this.isOwner(u))) throw new GameError("Эта команда только для владельца бота.");
  }

  /** Экран фонда. */
  async view(u: number, prefix: string[] = []): Promise<View> {
    await this.own(u);
    const t = await this.c.store.treasury();
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      "🏦 Фонд владельца",
      `Баланс: ${fmt(t.gold)} 🪙`,
      `• комиссия сегодня: ${fmt(t.feeToday)} 🪙`,
      `• за всё время: ${fmt(t.feeTotal)} 🪙`,
      `• переводов сегодня: ${t.sendsToday}`,
      "",
      "Команды:",
      "фонд вывести 1000 (или «фонд вывести все») - себе на героя",
      "фонд выдать 12 500 - игроку с ID 12 (в беседе можно ответом: «фонд выдать 500»)",
    ];
    if (t.log.length) {
      lines.push("", "Последнее:");
      for (const x of t.log) lines.push(`${x.kind === "fee" ? "+" : "−"}${fmt(x.amount)} 🪙 ${KIND[x.kind] ?? x.kind}${x.name ? `\n      👤 ${x.name}` : ""}`);
    }
    return {
      text: lines.join("\n"),
      kb: t.gold > 0 ? inline([[btn.cb(`📥 Вывести всё (${fmt(t.gold)})`, { a: "trW" }, "positive")]]) : undefined,
    };
  }

  /** Вывести из фонда себе на героя. amount = 0 - всё. */
  async withdraw(u: number, amount: number): Promise<View> {
    await this.own(u);
    if (!(await this.c.store.getPlayer(u))) throw new GameError("Сначала создайте героя: вывод идёт на его счёт.");
    const t = await this.c.store.treasury();
    const n = amount > 0 ? amount : t.gold;
    if (n <= 0) throw new GameError("В фонде пока пусто.");
    const r = await this.c.store.treasuryPay(u, n, "withdraw");
    if (!r.ok) throw new GameError(r.reason === "treasury" ? `В фонде только ${fmt(r.gold ?? 0)} 🪙.` : "Не получилось вывести.");
    return { ...(await this.view(u, [`📥 Выведено себе: ${fmt(n)} 🪙`])), snack: `+${fmt(n)} 🪙` };
  }

  /** Выдать из фонда игроку. */
  async give(u: number, to: number, amount: number): Promise<View> {
    humanOnly(to);
    await this.own(u);
    if (!Number.isInteger(amount) || amount <= 0) throw new GameError("Сколько выдать? Пример: «фонд выдать 12 500».");
    const p = await this.c.store.getPlayer(to);
    if (!p) throw new GameError("У этого игрока ещё нет героя.");
    const r = await this.c.store.treasuryPay(to, amount, to === u ? "withdraw" : "give");
    if (!r.ok) throw new GameError(r.reason === "treasury" ? `В фонде только ${fmt(r.gold ?? 0)} 🪙.` : "Не получилось выдать.");
    if (to !== u) await this.c.send(to, `🎁 Подарок от создателя Эльтара: ${fmt(amount)} 🪙!`);
    return this.view(u, [`🎁 Выдано: ${mention(to, p.name)} получает ${fmt(amount)} 🪙`]);
  }
}
