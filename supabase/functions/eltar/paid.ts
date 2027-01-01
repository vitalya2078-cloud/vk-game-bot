// Платные функции бесед (1.01.2027, выбор владельца «Все три»). Платят кристаллами 💎 героя, кристаллы приходят с Пропуска (VK Донат).
// Часть 1 - подъём беседы в «топе бесед»: блок «⭐ Рекомендуем» над рейтингом, с ссылкой на беседу.
// Купленное в беседах не возвращается и не идёт в азартные игры (казино - только золото).

import { ChatModule, publicLink } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { fmt } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const UP = {
  /** 💎 за сутки подъёма */
  price: 50,
  /** бесед в «Рекомендуем» одновременно */
  slots: 3,
  /** суток за одну покупку, не больше */
  maxDays: 7,
};

const MSK = 3 * 3_600_000;
/** «2 января, 21:05» по Москве. */
export function mskWhen(ms: number): string {
  const d = new Date(ms + MSK);
  const mon = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"][d.getUTCMonth()];
  return `${d.getUTCDate()} ${mon}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} МСК`;
}

/** «1 сутки», «2 суток». */
const days = (n: number) => `${n} ${n === 1 ? "сутки" : "суток"}`;

/** Строки блока «Рекомендуем» для «топа бесед» (пусто - никого не подняли). */
export async function upLines(store: Store, chat: ChatModule, now: number): Promise<string[]> {
  const list = (await store.upList(now)).filter((x) => x.link && publicLink(x.link));
  if (!list.length) return [];
  await chat.freshTitles(list);
  return [
    "⭐ РЕКОМЕНДУЕМ:",
    ...list.flatMap((x) => [`⭐ [${x.link}|${ChatModule.safeTitle(x.title)}]`, `   [${x.link}|Перейти к беседе]`]),
    "",
  ];
}

export class ChatPaid {
  constructor(private d: { store: Store; chat: ChatModule; now: () => number }) {}

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const t = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    const up = t.match(/^поднять беседу(?: (\d{1,2}))?(?: (да))?$/);
    if (up) return this.up(m.peer_id, m.from_id, up[1] ? Number(up[1]) : 1, !!up[2]);
    return null;
  }

  private async up(peer: number, u: number, n: number, yes: boolean): Promise<View> {
    if (n < 1 || n > UP.maxDays) throw new GameError(`Поднять можно на 1-${UP.maxDays} суток: «поднять беседу 3».`);
    const c = await this.d.store.chat(peer);
    const now = this.d.now(), until = await this.d.store.upGet(peer), on = until !== null && until > now;
    const link = (c.ext as { pl?: string } | undefined)?.pl;
    if (c.hidden) throw new GameError("Беседа скрыта из рейтинга, поэтому в «топе бесед» её не поднять. Вернуть в рейтинг может админ в настройках.");
    if (!link || !publicLink(link)) throw new GameError("Сначала нужна ссылка беседы, иначе в неё не попасть из топа. Админ беседы пишет: «ссылка для топа вкл».");
    const cost = n * UP.price;
    if (!yes) {
      return {
        text: [
          "⭐ Подъём в «топе бесед»",
          "",
          `Беседа встанет в блок «Рекомендуем» над рейтингом, со ссылкой «Перейти к беседе». Мест там ${UP.slots}.`,
          `Цена: ${UP.price} 💎 за сутки${n > 1 ? `, за ${days(n)} ${fmt(cost)} 💎` : ""}. Кристаллы не возвращаются.`,
          ...(on ? ["", `Сейчас беседа поднята до ${mskWhen(until!)}. Новая покупка продлит срок.`] : []),
          "",
          `Поднять: «поднять беседу${n > 1 ? ` ${n}` : ""} да»${n === 1 ? ` (или «поднять беседу 3 да» на трое суток)` : ""}.`,
        ].join("\n"),
        note: true,
      };
    }
    const r = await this.d.store.upBuy(peer, u, n, UP.price, UP.slots, now);
    if (!r.ok) {
      throw new GameError(
        r.reason === "hero" ? "Сначала создайте героя в личке сообщества: кристаллы хранятся у героя."
          : r.reason === "gems" ? `Нужно ${fmt(r.cost ?? cost)} 💎, у вас ${fmt(r.have ?? 0)} 💎. Кристаллы дают Пропуск Эльтара и награды игры.`
          : r.reason === "slots" ? `Все ${UP.slots} места в «Рекомендуем» заняты.${r.free_at ? ` Ближайшее освободится ${mskWhen(r.free_at)}.` : ""}`
          : r.reason === "hidden" ? "Беседа скрыта из рейтинга, поэтому в «топе бесед» её не поднять."
          : "Не получилось поднять беседу, попробуйте ещё раз.",
      );
    }
    this.d.chat.log(peer, u, 0, "up", `${n} сут, ${r.cost} 💎`);
    return { text: `⭐ Беседа поднята в «топе бесед» до ${mskWhen(r.until!)}. Потрачено ${fmt(r.cost!)} 💎, осталось ${fmt(r.left!)} 💎.\nПосмотреть: «топ бесед».` };
  }
}
