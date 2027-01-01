// Платные функции бесед (1.01.2027, выбор владельца «Все три»). Платят кристаллами 💎 героя, кристаллы приходят с Пропуска (VK Донат).
// Часть 1 - подъём беседы в «топе бесед»: блок «⭐ Рекомендуем» над рейтингом, с ссылкой на беседу.
// Часть 2 - копилка беседы: участники кладут свои 💎, модераторы (право «bank», как у казны) тратят на подъём и Премиум.
// Часть 3 - Премиум беседы на 30 дней: знак беседы в «топе бесед», золото в казну каждый день, продление из копилки.
// Купленное в беседах не возвращается и не идёт в азартные игры (казино - только золото).

import { ChatModule, publicLink } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { fmt, tag } from "./vk.ts";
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

export const PREM = {
  /** 💎 за срок */
  price: 150,
  /** дней за покупку */
  days: 30,
  /** 🪙 в казну беседы каждый день */
  gold: 200,
};

/** Знак беседы: одна-две эмодзи, без букв, цифр и ссылок. */
export function markOk(s: string): boolean {
  return s.length <= 12 && /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*){1,2}$/u.test(s);
}

/** «1 сутки», «2 суток». */
const days = (n: number) => `${n} ${n === 1 ? "сутки" : "суток"}`;

/** Строки блока «Рекомендуем» для «топа бесед» (пусто - никого не подняли). */
export async function upLines(store: Store, chat: ChatModule, now: number): Promise<string[]> {
  const list = (await store.upList(now)).filter((x) => x.link && publicLink(x.link));
  if (!list.length) return [];
  await chat.freshTitles(list);
  const prem = await store.premList(now);
  return [
    "⭐ РЕКОМЕНДУЕМ:",
    ...list.flatMap((x) => [`${prem.get(x.peer_id) || "⭐"} [${x.link}|${ChatModule.safeTitle(x.title)}]${prem.has(x.peer_id) ? " 💎" : ""}`, `   [${x.link}|Перейти к беседе]`]),
    "",
  ];
}

export class ChatPaid {
  constructor(private d: { store: Store; chat: ChatModule; now: () => number }) {}

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const t = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    const up = t.match(/^поднять беседу(?: (\d{1,2}))?(?: (да))?$/);
    if (up) return this.up(m.peer_id, m.from_id, up[1] ? Number(up[1]) : 1, !!up[2], false);
    const upp = t.match(/^поднять беседу из копилки(?: (\d{1,2}))?(?: (да))?$/);
    if (upp) return this.up(m.peer_id, m.from_id, upp[1] ? Number(upp[1]) : 1, !!upp[2], true);
    const pr = t.match(/^премиум беседы(?: (купить|из копилки))?(?: (да))?$/);
    if (pr) return this.prem(m.peer_id, m.from_id, pr[1] ?? "", !!pr[2]);
    const mk = text.trim().match(/^знак беседы(?:\s+(\S+))?$/i);
    if (mk) return this.mark(m.peer_id, m.from_id, mk[1] ?? "");
    const pot = t.match(/^копилка(?: беседы)?(?: (?:положить|внести|вложить) (\d{1,6}))?$/);
    if (pot) return pot[1] ? this.potPut(m.peer_id, m.from_id, Number(pot[1])) : this.potView(m.peer_id);
    return null;
  }

  private async potView(peer: number): Promise<View> {
    await this.d.store.chat(peer);
    const v = await this.d.store.potView(peer);
    const ids = [...new Set(v.log.map((x) => x.user_id))].filter((x) => x > 0);
    const names = new Map(await Promise.all(ids.map(async (id) => [id, (await this.d.store.getPlayer(id))?.name ?? "Участник"] as const)));
    const what: Record<string, string> = { pot: "вклад", up_pot: "подъём в топе", up: "подъём в топе (свои)", prem: "Премиум (свои)", prem_pot: "Премиум", prem_auto: "Премиум, продлил сам" };
    return {
      text: [
        `🐷 Копилка беседы: ${fmt(v.pot)} 💎`,
        "",
        "Сюда все скидываются кристаллами на общее: Премиум беседы и подъём в «топе бесед». Из копилки кристаллы не возвращаются.",
        ...(v.log.length ? ["", "Последнее:", ...v.log.map((x) => `${x.kind === "pot" ? "+" : "−"}${fmt(x.gems)} 💎 ${what[x.kind] ?? x.kind}${names.has(x.user_id) ? `, ${tag(names, x.user_id)}` : ""}`)] : []),
        "",
        "Всем: «копилка положить 20»",
        `Модераторам: «премиум беседы из копилки» (${PREM.price} 💎 на ${PREM.days} дней), «поднять беседу из копилки» (${UP.price} 💎 за сутки)`,
        `Кончился Премиум, а в копилке есть ${PREM.price} 💎 - продлю сам.`,
      ].join("\n"),
      note: true,
    };
  }

  private async potPut(peer: number, u: number, n: number): Promise<View> {
    if (!(n > 0)) throw new GameError("Напишите: «копилка положить 20».");
    await this.d.store.chat(peer);
    const r = await this.d.store.potPut(peer, u, n, this.d.now());
    if (!r.ok) {
      throw new GameError(r.reason === "hero" ? "Сначала создайте героя в личке сообщества: кристаллы хранятся у героя."
        : r.reason === "gems" ? `Не хватает: у вас ${fmt(r.have ?? 0)} 💎.` : "Не получилось, попробуйте ещё раз.");
    }
    const p = await this.d.store.getPlayer(u);
    return { text: `🐷 ${p?.name ?? "Участник"} кладёт в копилку беседы ${fmt(n)} 💎. Теперь в копилке ${fmt(r.pot!)} 💎. Спасибо!` };
  }

  private async prem(peer: number, u: number, how: string, yes: boolean): Promise<View> {
    await this.d.store.chat(peer);
    const now = this.d.now(), g = await this.d.store.premGet(peer), on = g.until !== null && g.until > now;
    const fromPot = how === "из копилки";
    if (fromPot) await this.d.chat.need(peer, u, "bank");
    if (!how || !yes) {
      return {
        text: [
          `💎 Премиум беседы${on ? `: есть до ${mskWhen(g.until!)}` : ""}`,
          "",
          `• свой знак беседы в «топе бесед» вместо места и 💎 рядом с названием: «знак беседы 🐉»`,
          `• каждый день ${fmt(PREM.gold)} 🪙 в казну беседы`,
          `• кончился, а в копилке есть ${PREM.price} 💎 - продлю сам`,
          "",
          `Цена: ${PREM.price} 💎 на ${PREM.days} дней${on ? ", новая покупка продлит срок" : ""}. Кристаллы не возвращаются.`,
          `В копилке беседы: ${fmt(g.pot)} 💎.`,
          "",
          `Купить своими: «премиум беседы купить да»`,
          `Из копилки (модераторам): «премиум беседы из копилки да»`,
        ].join("\n"),
        note: true,
      };
    }
    const r = await this.d.store.premBuy(peer, u, PREM.price, PREM.days, fromPot, now);
    if (!r.ok) {
      throw new GameError(r.reason === "hero" ? "Сначала создайте героя в личке сообщества: кристаллы хранятся у героя."
        : r.reason === "gems" ? `Нужно ${PREM.price} 💎, у вас ${fmt(r.have ?? 0)} 💎. Можно скинуться всей беседой: «копилка».`
        : r.reason === "pot" ? `В копилке ${fmt(r.have ?? 0)} 💎, нужно ${PREM.price} 💎. Положить: «копилка положить 20».`
        : "Не получилось, попробуйте ещё раз.");
    }
    this.d.chat.log(peer, u, 0, "prem", `${PREM.price} 💎${fromPot ? " из копилки" : ""}`);
    return {
      text: `💎 У беседы Премиум до ${mskWhen(r.until!)}! Потрачено ${PREM.price} 💎${fromPot ? " из копилки" : ""}, осталось ${fromPot ? "в копилке " : ""}${fmt(r.left!)} 💎.\n` +
        `Каждый день ${fmt(PREM.gold)} 🪙 в казну. Знак беседы в «топе бесед» ставит админ: «знак беседы 🐉».`,
    };
  }

  private async mark(peer: number, u: number, arg: string): Promise<View> {
    await this.d.store.chat(peer);
    const g = await this.d.store.premGet(peer), now = this.d.now();
    if (!arg) return { text: g.mark ? `Знак беседы: ${g.mark}\nУбрать: «знак беседы убрать».` : "У беседы нет знака. Поставить (админ, с Премиумом беседы): «знак беседы 🐉».", note: true };
    await this.d.chat.need(peer, u, "settings");
    if (/^(?:убрать|удалить|нет|-)$/i.test(arg)) {
      await this.d.store.premMark(peer, null);
      return { text: "Знак беседы убран." };
    }
    if (!(g.until !== null && g.until > now)) throw new GameError(`Знак беседы - часть Премиума беседы. Подробности: «премиум беседы».`);
    if (!markOk(arg)) throw new GameError("Знак - одна или две эмодзи, без букв и цифр: «знак беседы 🐉».");
    await this.d.store.premMark(peer, arg);
    this.d.chat.log(peer, u, 0, "mark", arg);
    return { text: `${arg} Знак беседы поставлен: он виден в «топе бесед».` };
  }

  /** Раз в день из расписания: продлить Премиум из копилки и положить золото в казну. */
  async tick(day: string): Promise<string> {
    const r = await this.d.store.premTick(PREM.price, PREM.days, PREM.gold, day, this.d.now());
    return `премиум бесед: продлено ${r.renewed.length}, золото ${r.paid}`;
  }

  private async up(peer: number, u: number, n: number, yes: boolean, fromPot: boolean): Promise<View> {
    if (n < 1 || n > UP.maxDays) throw new GameError(`Поднять можно на 1-${UP.maxDays} суток: «поднять беседу 3».`);
    const c = await this.d.store.chat(peer);
    const now = this.d.now(), until = await this.d.store.upGet(peer), on = until !== null && until > now;
    const link = (c.ext as { pl?: string } | undefined)?.pl;
    if (c.hidden) throw new GameError("Беседа скрыта из рейтинга, поэтому в «топе бесед» её не поднять. Вернуть в рейтинг может админ в настройках.");
    if (!link || !publicLink(link)) throw new GameError("Сначала нужна ссылка беседы, иначе в неё не попасть из топа. Админ беседы пишет: «ссылка для топа вкл».");
    const cost = n * UP.price;
    if (fromPot) await this.d.chat.need(peer, u, "bank");
    if (!yes) {
      return {
        text: [
          "⭐ Подъём в «топе бесед»",
          "",
          `Беседа встанет в блок «Рекомендуем» над рейтингом, со ссылкой «Перейти к беседе». Мест там ${UP.slots}.`,
          `Цена: ${UP.price} 💎 за сутки${n > 1 ? `, за ${days(n)} ${fmt(cost)} 💎` : ""}. Кристаллы не возвращаются.`,
          ...(on ? ["", `Сейчас беседа поднята до ${mskWhen(until!)}. Новая покупка продлит срок.`] : []),
          "",
          ...(fromPot ? [`В копилке: ${fmt((await this.d.store.potView(peer)).pot)} 💎.`, ""] : []),
          `Поднять: «поднять беседу${fromPot ? " из копилки" : ""}${n > 1 ? ` ${n}` : ""} да»${n === 1 ? ` (или «поднять беседу${fromPot ? " из копилки" : ""} 3 да» на трое суток)` : ""}.`,
          ...(fromPot ? [] : ["Скинуться всей беседой: «копилка»."]),
        ].join("\n"),
        note: true,
      };
    }
    const r = fromPot ? await this.d.store.upPot(peer, u, n, UP.price, UP.slots, now) : await this.d.store.upBuy(peer, u, n, UP.price, UP.slots, now);
    if (!r.ok) {
      throw new GameError(
        r.reason === "hero" ? "Сначала создайте героя в личке сообщества: кристаллы хранятся у героя."
          : r.reason === "gems" ? `Нужно ${fmt(r.cost ?? cost)} 💎, у вас ${fmt(r.have ?? 0)} 💎. Кристаллы дают Пропуск Эльтара и награды игры. Можно скинуться всей беседой: «копилка».`
          : r.reason === "pot" ? `В копилке ${fmt(r.have ?? 0)} 💎, нужно ${fmt(r.cost ?? cost)} 💎. Положить: «копилка положить 20».`
          : r.reason === "slots" ? `Все ${UP.slots} места в «Рекомендуем» заняты.${r.free_at ? ` Ближайшее освободится ${mskWhen(r.free_at)}.` : ""}`
          : r.reason === "hidden" ? "Беседа скрыта из рейтинга, поэтому в «топе бесед» её не поднять."
          : "Не получилось поднять беседу, попробуйте ещё раз.",
      );
    }
    this.d.chat.log(peer, u, 0, "up", `${n} сут, ${r.cost} 💎${fromPot ? " из копилки" : ""}`);
    return { text: `⭐ Беседа поднята в «топе бесед» до ${mskWhen(r.until!)}. Потрачено ${fmt(r.cost!)} 💎${fromPot ? " из копилки" : ""}, осталось ${fromPot ? "в копилке " : ""}${fmt(r.left!)} 💎.\nПосмотреть: «топ бесед».` };
  }
}
