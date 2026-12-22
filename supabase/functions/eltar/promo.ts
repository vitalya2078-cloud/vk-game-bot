// Промокоды: владелец создаёт и выкладывает в группу, игрок вводит в личке.

import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export interface PromoRow { code: string; gold: number; gems: number; max_uses: number; used: number; until: string }

const CODE_RE = /^[А-ЯA-Z0-9]{3,20}$/;
const norm = (s: string) => s.trim().toUpperCase().replace(/Ё/g, "Е");
const prize = (x: { gold: number; gems: number }) => [...(x.gold ? [`+${fmt(x.gold)} 🪙`] : []), ...(x.gems ? [`+${fmt(x.gems)} 💎`] : [])];

export class Promo {
  constructor(private d: { store: Store; now: () => number; owner: (u: number) => Promise<boolean> }) {}

  /** manage - можно ли владельцу создавать и закрывать коды (на сайте нельзя). */
  async command(u: number, args: string[], manage = true): Promise<View> {
    const owner = manage && (await this.d.owner(u));
    if (!args.length) return owner ? this.list() : { text: "🎟 Напишите: «промокод КОД»." };
    const w = args[0].toLowerCase();
    if (owner) {
      if (w === "создать") return this.create(args.slice(1));
      if (w === "закрыть") {
        const ok = await this.d.store.promoStop(norm(args[1] ?? ""), this.d.now());
        if (!ok) throw new GameError("Такого действующего кода нет. Список: «промокод».");
        return { text: `🎟 Промокод ${norm(args[1])} закрыт.` };
      }
    }
    return this.use(u, args[0]);
  }

  private async use(u: number, raw: string): Promise<View> {
    if (!(await this.d.store.claimEvent(`prm:${u}:${Math.floor(this.d.now() / 5000)}`))) throw new GameError("Подождите 5 секунд и попробуйте снова.");
    const code = norm(raw);
    if (!CODE_RE.test(code)) throw new GameError("Такого промокода нет. Проверьте буквы.");
    const r = await this.d.store.promoUse(code, u, this.d.now());
    return {
      text: ["🎟 Промокод принят!", "", ...prize(r).map((x) => `• ${x}`)].join("\n"),
      kb: inline([[btn.cb("🧭 Что дальше", { a: "nx" }, "primary")]]),
    };
  }

  private async create(a: string[]): Promise<View> {
    const code = norm(a[0] ?? ""), [gold, gems, max, days] = a.slice(1, 5).map(Number);
    if (!CODE_RE.test(code) || ["СОЗДАТЬ", "ЗАКРЫТЬ"].includes(code) || a.length < 5 || ![gold, gems, max, days].every((n) => Number.isInteger(n) && n >= 0)) {
      throw new GameError("Напишите: «промокод создать ЗИМА 500 10 100 7»\n\nПо порядку: код, золото, кристаллы, сколько человек, сколько дней. Код из 3-20 букв и цифр.");
    }
    if (!gold && !gems) throw new GameError("Укажите золото или кристаллы.");
    if (gold > 1_000_000 || gems > 1000 || max < 1 || max > 100_000 || days < 1 || days > 90) throw new GameError("Пределы: до 1 000 000 🪙, до 1000 💎, 1-100000 человек, 1-90 дней.");
    if (!(await this.d.store.promoCreate({ code, gold, gems, max, until: this.d.now() + days * 86_400_000, now: this.d.now() }))) throw new GameError("Такой код уже был. Придумайте другой.");
    return {
      text: [
        `🎟 Промокод ${code} готов`, "", ...prize({ gold, gems }).map((x) => `• ${x}`), `• на ${fmt(max)} чел., дней: ${days}`,
        "", "Текст для поста:", "", `🎁 Промокод ${code}! Напишите боту в личные сообщения «промокод ${code}» и заберите ${prize({ gold, gems }).join(" и ")}.`,
      ].join("\n"),
    };
  }

  private async list(): Promise<View> {
    const rows = await this.d.store.promoList(10);
    return {
      text: [
        "🎟 Промокоды", "",
        ...(rows.length ? rows.map((x) => `${Date.parse(x.until) > this.d.now() && x.used < x.max_uses ? "🟢" : "⚪"} ${x.code}: ${prize(x).join(" ")}\n      взяли ${x.used} из ${x.max_uses}`) : ["Пока ни одного."]),
        "", "• промокод создать ЗИМА 500 10 100 7", "  (золото, кристаллы, человек, дней)", "• промокод закрыть ЗИМА",
      ].join("\n"),
    };
  }
}
