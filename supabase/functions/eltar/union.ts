// Союз бесед: несколько бесед обмениваются сообщениями.
// Эфир (пишет любой участник), объявление и пересылка (модерация), «ответ …» возвращается к исходному сообщению.
// Модерация, баны и игры у каждой беседы остаются своими.

import { CHAT_PEER, ChatModule } from "./chat.ts";
import { plain } from "./chat2.ts";
import { wordHit } from "./chat3.ts";
import { GameError } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const UNION = { max: 20, codeHours: 24, airSec: 60, chatSec: 10, text: 700, announce: 2000 };

export interface UnionChat {
  peer_id: number; air: boolean; link: string | null; title: string | null; title_ts: string | null;
  antimat: boolean; words: { w: string; x?: boolean }[];
}
export interface Union { id: number; name: string; owner: number; chats: UnionChat[] }

const ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const NAME_RE = /^[\p{L}\p{N} _\-!.]{3,30}$/u;
const DOMAIN_RE = /\b[a-z0-9-]+\.(ru|com|net|org|io|me|su|рф|info|xyz|gg|tk|cc)\b\S*/gi;

/** Текст с сохранением строк; ссылки и упоминания вырезаны, если links не разрешены. */
export function cleanLines(s: string, max: number, links = false): string {
  return s.split("\n").map((l) => links
    ? l.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/gi, "$1").replace(/[@*](all|everyone|online|here|все|онлайн)\b/giu, "$1").trimEnd()
    : plain(l.replace(DOMAIN_RE, ""), max)).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

const count = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "беседу" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "беседы" : "бесед"}`;

export class UnionModule {
  constructor(private d: { store: Store; vk: VkApi; chat: ChatModule; rng: () => number; now: () => number }) {}

  /** null - не команда союза. addressed - обратились к боту: без этого рассылку не начинаем, чтобы не принять разговор за команду. */
  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    const mm = text.match(/^(\S+)(?:\s+([\s\S]*))?$/);
    const w = (mm?.[1] ?? "").toLowerCase().replace(/ё/g, "е"), rest = (mm?.[2] ?? "").trim();
    if (w === "ответ" || w === "ответить") return this.reply(m, rest);
    if (w === "союз" && (addressed || !rest)) return this.manage(peer, u, rest);
    if (!addressed) return null;
    if (w === "эфир") return this.air(m, rest);
    if (w === "объявление") return this.announce(m, rest);
    if (w === "переслать") return this.forward(m, rest);
    return null;
  }

  private async info(peer: number): Promise<Union> {
    const un = await this.d.store.unionInfo(peer);
    if (!un) throw new GameError("Беседа не в союзе. Как создать или вступить: «Эль, союз».");
    return un;
  }

  private title(un: Union, peer: number): string {
    return ChatModule.safeTitle(un.chats.find((c) => c.peer_id === peer)?.title);
  }

  // ---------------- союз ----------------

  async view(peer: number): Promise<View> {
    const un = await this.d.store.unionInfo(peer);
    if (!un) {
      return {
        priv: true,
        text: [
          "🌐 Союз бесед",
          "",
          "Несколько бесед общаются между собой: общий эфир, объявления, пересылка сообщений.",
          "",
          "Модераторам:",
          "• союз создать Название",
          "• союз вступить КОД - код даёт главная беседа",
        ].join("\n"),
      };
    }
    await this.d.chat.freshTitles(un.chats);
    return {
      priv: true,
      text: [
        `🌐 Союз «${un.name}»`,
        "",
        ...un.chats.flatMap((c) => [
          `${c.peer_id === un.owner ? "👑" : "•"} ${c.peer_id - CHAT_PEER}. ${ChatModule.safeTitle(c.title)}${c.peer_id === peer ? " ⬅" : ""}${c.air ? "" : " 🔕"}`,
          ...(c.link ? [`      ${c.link}`] : []),
        ]),
        "",
        "Всем:",
        "• эфир текст - во все беседы союза",
        "• ответ текст - ответом на сообщение из союза",
        "",
        "Модераторам:",
        "• объявление текст",
        "• переслать - ответом на сообщение, «переслать 5» - в одну беседу",
        "• союз эфир выкл, союз ссылка вкл",
        ...(un.owner === peer ? ["• союз код, союз название Имя, союз исключить 5"] : []),
        "• союз выйти",
      ].join("\n"),
    };
  }

  private async manage(peer: number, u: number, rest: string): Promise<View> {
    if (!rest) return this.view(peer);
    const [w0 = "", ...args] = rest.split(/\s+/);
    const k = w0.toLowerCase().replace(/ё/g, "е"), arg = args.join(" ").trim(), on = /^вкл/i.test(arg);
    if (!["создать", "код", "вступить", "выйти", "исключить", "название", "эфир", "ссылка"].includes(k)) return this.view(peer);
    await this.d.chat.need(peer, u, "union");
    const note = (text: string): View => ({ text, priv: true });
    if (k === "создать" || k === "название") {
      if (!NAME_RE.test(arg) || SWEAR_RE.test(arg)) throw new GameError("Название союза: 3-30 букв, цифр и пробелов, без ругани. Пример: «союз создать Северный ветер».");
      if (k === "название") {
        await this.d.store.unionSet(peer, "name", arg);
        return { text: `🌐 Союз теперь называется «${arg}».` };
      }
      const un = await this.d.store.unionCreate(peer, arg, this.d.now());
      return { text: `🌐 Союз «${un.name}» создан, эта беседа главная.\n\nПозвать другую беседу: «Эль, союз код».` };
    }
    if (k === "код") {
      const code = Array.from({ length: 8 }, () => ABC[Math.floor(this.d.rng() * ABC.length)]).join("");
      await this.d.store.unionCode(peer, code, this.d.now() + UNION.codeHours * 3_600_000);
      return note(`🔑 Код союза: ${code}\n\nВ другой беседе её модератор пишет:\nЭль, союз вступить ${code}\n\nКод на одну беседу, живёт ${UNION.codeHours} часа.`);
    }
    if (k === "вступить") {
      const tries = `unj:${peer}:${Math.floor(this.d.now() / 10_000)}`;
      if (!(await this.d.store.claimEvent(tries))) throw new GameError("Подождите 10 секунд и попробуйте снова.");
      const un = await this.d.store.unionJoin(peer, arg.toUpperCase(), UNION.max, this.d.now());
      await this.d.chat.freshTitles(un.chats);
      await this.news(un, peer, `🌐 К союзу «${un.name}» присоединилась беседа «${this.title(un, peer)}».`);
      return { text: `🌐 Мы в союзе «${un.name}»! Бесед: ${un.chats.length}.\n\nНаписать всем: «Эль, эфир Привет!». Подробнее: «Эль, союз».` };
    }
    const un = await this.info(peer);
    if (k === "выйти") {
      await this.d.store.unionLeave(peer);
      await this.news(un, peer, `🌐 Беседа «${this.title(un, peer)}» вышла из союза «${un.name}».`);
      return { text: `🌐 Беседа вышла из союза «${un.name}».` };
    }
    if (k === "исключить") {
      if (un.owner !== peer) throw new GameError("Исключает только главная беседа союза.");
      const to = CHAT_PEER + Number(arg);
      if (to === peer || !un.chats.some((c) => c.peer_id === to)) throw new GameError("Такой беседы в союзе нет. Номера: «союз».");
      await this.d.store.unionLeave(to);
      await this.news(un, 0, `🌐 Беседа «${this.title(un, to)}» больше не в союзе «${un.name}».`);
      return { text: "" };
    }
    if (!/^(вкл|выкл)/i.test(arg)) throw new GameError(`Напишите: «союз ${k} вкл» или «союз ${k} выкл».`);
    if (k === "эфир") {
      await this.d.store.unionSet(peer, "air", on ? "1" : "0");
      return note(on ? "📡 Эфир союза снова приходит в беседу." : "🔕 Эфир союза в беседу не приходит. Объявления остаются.");
    }
    let link = "";
    if (on) {
      link = await this.d.vk.call<{ link: string }>("messages.getInviteLink", { peer_id: peer, reset: 0 }).then((r) => String(r.link)).catch(() => {
        throw new GameError("ВК не выдал ссылку: сделайте бота администратором беседы.");
      });
    }
    await this.d.store.unionSet(peer, "link", link);
    return note(on ? "🔗 Ссылка на беседу видна в списке союза: «союз»." : "🔗 Ссылка на беседу убрана из списка союза.");
  }

  // ---------------- сообщения ----------------

  /** Отправка в одну беседу. Возвращает номер сообщения; ВК отказал - null. */
  private async post(peer: number, message: string, extra: Record<string, unknown> = {}): Promise<number | null> {
    try {
      const r = await this.d.vk.call<any>("messages.send", {
        peer_ids: String(peer), random_id: Math.floor(Math.random() * 2_000_000_000), message: message.slice(0, 4000),
        disable_mentions: 1, dont_parse_links: 1, ...extra,
      });
      const x = Array.isArray(r) ? r[0] : null;
      if (x?.error) throw new Error(JSON.stringify(x.error).slice(0, 200));
      return Number(x?.conversation_message_id ?? 0);
    } catch (e) {
      console.error("union post", peer, (e as Error).message);
      return null;
    }
  }

  private async news(un: Union, except: number, text: string): Promise<void> {
    await Promise.all(un.chats.filter((c) => c.peer_id !== except).map((c) => this.post(c.peer_id, text)));
  }

  private async name(u: number): Promise<string> {
    return (await this.d.chat.names([u])).get(u) ?? "Участник";
  }

  /** Не чаще раза в минуту от человека и раза в 10 секунд от беседы. */
  private async pace(peer: number, u: number, sec: number): Promise<void> {
    const t = this.d.now() / 1000;
    if (!(await this.d.store.claimEvent(`unu:${u}:${Math.floor(t / sec)}`))) throw new GameError(`Не так быстро: в союз можно писать раз в ${sec} секунд.`);
    if (!(await this.d.store.claimEvent(`unc:${peer}:${Math.floor(t / UNION.chatSec)}`))) throw new GameError("Из беседы только что уже писали. Подождите 10 секунд.");
  }

  /** Беседа не примет такой текст: антимат или свои запретные слова. */
  private refuses(c: UnionChat, text: string): boolean {
    return (c.antimat && SWEAR_RE.test(text)) || !!wordHit(text, c.words ?? []);
  }

  private async spread(un: Union, m: IncomingMessage, to: UnionChat[], text: string, extra?: Record<string, unknown>, plan?: string): Promise<number> {
    const ok = await Promise.all(to.map(async (c) => {
      let cmid = await this.post(c.peer_id, text, extra);
      if (cmid === null && plan) cmid = await this.post(c.peer_id, plan); // пересылку ВК не дал - отправляем текстом
      if (cmid) await this.d.store.unionCopy(un.id, c.peer_id, cmid, m, this.d.now());
      return cmid !== null;
    }));
    return ok.filter(Boolean).length;
  }

  private done(sent: number, all: number): View {
    if (!sent) throw new GameError("Не дошло ни до одной беседы: эфир там выключен, не прошёл фильтр или бота убрали.");
    return { text: `📡 Доставлено в ${count(sent)}${sent < all ? ` из ${all}` : ""}.`, priv: true };
  }

  private async air(m: IncomingMessage, body: string): Promise<View> {
    const un = await this.info(m.peer_id);
    await this.d.chat.need(m.peer_id, m.from_id, "air");
    const text = cleanLines(body, UNION.text);
    if (!text) throw new GameError("Что передать? «Эль, эфир Всем привет!» (ссылки вырезаются).");
    const others = un.chats.filter((c) => c.peer_id !== m.peer_id);
    if (!others.length) throw new GameError("В союзе пока только ваша беседа. Позвать другую: «союз код».");
    await this.pace(m.peer_id, m.from_id, UNION.airSec);
    await this.d.chat.freshTitles(un.chats);
    const to = others.filter((c) => c.air && !this.refuses(c, text));
    return this.done(await this.spread(un, m, to, `📡 ${await this.name(m.from_id)}, «${this.title(un, m.peer_id)}»\n\n${text}`), others.length);
  }

  private async announce(m: IncomingMessage, body: string): Promise<View> {
    const un = await this.info(m.peer_id);
    await this.d.chat.need(m.peer_id, m.from_id, "announce");
    const text = cleanLines(body, UNION.announce, true);
    if (!text) throw new GameError("Напишите: «Эль, объявление Сегодня в 20:00 общий турнир».");
    const others = un.chats.filter((c) => c.peer_id !== m.peer_id);
    if (!others.length) throw new GameError("В союзе пока только ваша беседа. Позвать другую: «союз код».");
    await this.pace(m.peer_id, m.from_id, UNION.chatSec);
    await this.d.chat.freshTitles(un.chats);
    return this.done(await this.spread(un, m, others, `📢 Объявление союза «${un.name}»\nот «${this.title(un, m.peer_id)}»\n\n${text}`), others.length);
  }

  private async forward(m: IncomingMessage, arg: string): Promise<View> {
    const un = await this.info(m.peer_id);
    await this.d.chat.need(m.peer_id, m.from_id, "relay");
    const src = m.reply_message;
    if (!src?.conversation_message_id) throw new GameError("Ответьте на сообщение, которое передать: «Эль, переслать» или «Эль, переслать 5».");
    let to = un.chats.filter((c) => c.peer_id !== m.peer_id && c.air);
    if (arg) {
      to = un.chats.filter((c) => c.peer_id !== m.peer_id && c.peer_id === CHAT_PEER + Number(arg));
      if (!to.length) throw new GameError("Такой беседы в союзе нет. Номера: «союз».");
    }
    const body = cleanLines(src.text ?? "", UNION.announce);
    const all = to.length;
    to = to.filter((c) => !this.refuses(c, src.text ?? ""));
    await this.pace(m.peer_id, m.from_id, UNION.chatSec);
    await this.d.chat.freshTitles(un.chats);
    const head = `📨 Из беседы «${this.title(un, m.peer_id)}»`;
    const who = src.from_id > 0 ? `${await this.name(src.from_id)}:\n` : "";
    // ответ на пересланное вернётся к самому сообщению и его автору
    const origin = { ...m, conversation_message_id: src.conversation_message_id, from_id: src.from_id > 0 ? src.from_id : m.from_id };
    const sent = await this.spread(un, origin, to, head,
      { forward: { peer_id: m.peer_id, conversation_message_ids: [src.conversation_message_id] } }, body ? `${head}\n${who}\n${body}` : undefined);
    return this.done(sent, all);
  }

  /** «ответ текст» на сообщение из союза. Не на копию - обычный разговор, молчим. */
  private async reply(m: IncomingMessage, body: string): Promise<View | null> {
    const cmid = m.reply_message?.conversation_message_id;
    if (!cmid) return null;
    const src = await this.d.store.unionSource(m.peer_id, cmid);
    if (!src) return null;
    await this.d.chat.need(m.peer_id, m.from_id, "air");
    const text = cleanLines(body, UNION.text);
    if (!text) throw new GameError("Что ответить? «ответ Привет, мы за!»");
    const un = await this.info(m.peer_id);
    const c = un.chats.find((x) => x.peer_id === src.peer);
    if (!c || this.refuses(c, text)) throw new GameError("Та беседа не пропускает такие слова.");
    await this.pace(m.peer_id, m.from_id, UNION.chatSec);
    await this.d.chat.freshTitles(un.chats);
    const msg = `↩ ${await this.name(m.from_id)}, «${this.title(un, m.peer_id)}»\n\n${text}`;
    const at = src.cmid ? { forward: { peer_id: src.peer, conversation_message_ids: [src.cmid], is_reply: 1 } } : undefined;
    if (!(await this.spread(un, m, [c], msg, at, msg))) throw new GameError("Ответ не дошёл: возможно, бота убрали из той беседы.");
    return { text: "↩ Ответ отправлен.", priv: true };
  }
}
