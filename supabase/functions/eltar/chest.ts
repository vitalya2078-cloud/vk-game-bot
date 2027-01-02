// Сундук в беседе: обычная жизнь беседы роняет человеку находки, а открыть сундук может только герой.
// Мостик из беседы в игру: в беседах пишут десятки людей, а героя заводит один из тринадцати.
// Находки падают на 10, 30 и 60 засчитанном сообщении за день (как искры: без команд и «.»), сундук держит до 30.
// Эль говорит о сундуке редко: человеку без героя - на 1, 5 и 15 находке, герою - на 3 и 10. Чаще - уже спам.

import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { Player } from "./engine.ts";
import { plural } from "./foes.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload } from "./vk.ts";
import { isChat } from "./peers.ts";
import { ROAD, type ChatRoad } from "./chatroad.ts";
import { CP, petBack } from "./chatpet.ts";
import { weekIndex } from "./weekfocus.ts";

export const CHEST = {
  /** на каком по счёту засчитанном сообщении за день падает находка */
  marks: [10, 30, 60],
  /** когда Эль напомнит: без героя и с героем */
  tellNew: [1, 5, 15], tellHero: [3, 10],
  /** одна находка: золото (растёт с уровнем, но не выше), руда, травы; каждая третья - малое зелье */
  gold: 30, goldPerLevel: 2, goldMax: 150, ore: 2, herb: 2,
};

export const finds = (n: number) => `${fmt(n)} ${plural(n, "находка", "находки", "находок")}`;

/** Что дают n находок герою такого уровня. */
export function chestPrize(level: number, n: number): { gold: number; ore: number; herb: number; potions: number } {
  const one = Math.min(CHEST.goldMax, CHEST.gold + CHEST.goldPerLevel * Math.max(0, level - 1));
  return { gold: one * n, ore: CHEST.ore * n, herb: CHEST.herb * n, potions: Math.floor(n / 3) };
}

/** Положить находки герою. Возвращает строки для экрана. */
export function chestGive(p: Player, n: number): string[] {
  if (n <= 0) return [];
  const x = chestPrize(p.level, n);
  p.gold += x.gold;
  p.data.mats.ore += x.ore;
  p.data.mats.herb += x.herb;
  p.data.potions.small += x.potions;
  return [`🎁 Сундук из бесед: ${finds(n)}`, `      +${fmt(x.gold)} 🪙, +${fmt(x.ore)} ⛏ руды, +${fmt(x.herb)} 🌿 трав${x.potions ? `, +${x.potions} 🧪` : ""}`];
}

interface Deps {
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
}

export class Chest implements Pack {
  readonly id = "chest";
  d?: Deps;
  /** говорить ли в беседе о находках (в тестах молчит: там проверяют, что бот не лезет в разговор) */
  tell = true;
  /** дорога беседы (chatroad.ts): шаг считается тем же обращением к базе, что и сундук */
  road?: ChatRoad;
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  /** Засчитанное сообщение в беседе. Ничего не отвечает, кроме редкой вести о сундуке и стоянке дороги. */
  async hear(peer: number, u: number): Promise<void> {
    if (u <= 0) return;
    const now = this.now();
    const r = await this.st.pulse(u, isChat(peer) ? peer : 0, mskDay(now), CHEST.marks, weekIndex(now), ROAD.cap, ROAD.need, !!this.road, CP.msgCap, now);
    if (r.stop && this.road) await this.road.reached(peer, r.stop, r.fork).catch((e) => console.error("road", e));
    // питомец скучал сутки и больше, а беседа ожила: одна строка, дальше он просто растёт
    if (r.pet && this.tell && r.pet.lvl >= 2) await this.c.say(peer, petBack(r.pet)).catch((e) => console.error("pet back", e));
    if (!r.drop || r.n <= r.told || !this.tell) return;
    const hero = await this.st.getPlayer(u);
    const marks = hero ? CHEST.tellHero : CHEST.tellNew;
    if (!marks.includes(r.n)) return;
    await this.st.chestTold(u, r.n);
    const who = await this.c.link(u);
    if (hero) {
      await this.c.say(peer, `🎁 ${who}, в вашем сундуке из бесед уже ${finds(r.n)}. Забрать: «сундук».`);
      return;
    }
    const text = r.n === 1
      ? `🎁 ${who}, за разговоры в беседе вам выпала находка из летописи! Она лежит в сундуке.\nОткрыть сундук может герой: заведите его в личке за минуту, находки придут сами.`
      : `🎁 ${who}, в сундуке ждут уже ${finds(r.n)}. Их заберёт ваш герой: заведите его в личке, находки придут сами.`;
    await this.c.say(peer, text, false, inline([[await this.c.dmLink()]]));
  }

  async command(x: Ask): Promise<View | null> {
    if (!/^(?:сундук|мой сундук|сундук из бесед|находки|мои находки)$/.test(x.t)) return null;
    return this.view(x.u, x.inChat);
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "take") return { ...(await this.take(u)), fresh: isChat(peer) };
    return this.view(u, isChat(peer));
  }

  private async view(u: number, inChat: boolean): Promise<View> {
    const [n, hero] = await Promise.all([this.st.chestGet(u), this.st.getPlayer(u)]);
    const how = `Находки падают за общение в беседах: до ${CHEST.marks.length} в день, сундук держит до 30.`;
    if (!hero) {
      return {
        text: [`🎁 Сундук из бесед: ${n ? finds(n) : "пока пусто"}.`, how, "", "Открыть сундук может только герой. Заведите его в личке, и всё из сундука придёт само."].join("\n"),
        kb: inline([[await this.c.dmLink()]]), priv: true,
      };
    }
    if (!n) return { text: [`🎁 Сундук из бесед пуст.`, how].join("\n"), priv: true };
    const x = chestPrize(hero.level, n);
    return {
      text: [`🎁 В сундуке из бесед ${finds(n)}:`, `      ${fmt(x.gold)} 🪙, ${fmt(x.ore)} ⛏ руды, ${fmt(x.herb)} 🌿 трав${x.potions ? `, ${x.potions} 🧪` : ""}`].join("\n"),
      kb: inline([[btn.cb("🎁 Забрать", { a: "pk", m: this.id, k: "take" }, "positive")]]), priv: true,
    };
  }

  private async take(u: number): Promise<View> {
    if (!this.d) return { text: "Сундук сейчас не открывается.", priv: true };
    if (!(await this.st.getPlayer(u))) return this.view(u, true);
    const n = await this.st.chestTake(u);
    if (!n) return { text: "🎁 Сундук уже пуст.", snack: "Сундук пуст", priv: true };
    const { r } = await this.d.mutate(u, (p) => chestGive(p, n));
    return { text: r.join("\n"), snack: `Забрано: ${finds(n)}`, priv: true };
  }
}
