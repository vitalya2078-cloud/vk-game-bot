// Союз бесед: несколько бесед обмениваются сообщениями.
// Эфир (пишет любой участник), объявление и пересылка (модерация), «ответ …» возвращается к исходному сообщению.
// Вне союза - все беседы, где стоит бот: «мир текст» и «письмо беседе N текст».
// Модерация, баны и игры у каждой беседы остаются своими.

import { rich } from "./rich.ts";
import { CHAT_PEER, ChatModule, publicLink } from "./chat.ts";
import { plain } from "./chat2.ts";
import { wordHit } from "./chat3.ts";
import { GameError } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, inline, type VkApi } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const UNION = { max: 20, codeHours: 24, airSec: 60, chatSec: 10, text: 700, announce: 2000, worldSec: 600, worldChatSec: 180, world: 100, letterSec: 180 };

export interface UnionChat {
  peer_id: number; air: boolean; link: string | null; title: string | null; title_ts: string | null;
  antimat: boolean; words: { w: string; x?: boolean }[];
}
export interface WorldChat extends UnionChat { open: boolean; block: number[] }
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
    const letter = w === "письмо" && rest.match(/^беседе(?:\s+№?(\d+))?(?:\s+([\s\S]*))?$/i);
    if (letter) return this.letter(m, letter[1], letter[2] ?? "");
    if (w === "союз" && (addressed || !rest)) return (await this.d.chat.shield.union(m, rest)) ?? this.manage(peer, u, rest);
    if (!addressed) return null;
    if (w === "мир") return this.world(m, rest);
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

  /** Ссылка на вход в беседу, если её дала сама беседа: «союз ссылка вкл» или «ссылка для топа». Иначе null. */
  private async linkOf(c: UnionChat): Promise<string | null> {
    if (c.link && publicLink(c.link)) return c.link;
    const pl = (await this.d.store.chat(c.peer_id)).ext?.pl;
    return typeof pl === "string" && publicLink(pl) ? pl : null;
  }

  /** Название беседы ссылкой на неё; ссылки нет - просто название. */
  private async named(un: Union, peer: number): Promise<string> {
    const c = un.chats.find((x) => x.peer_id === peer), title = this.title(un, peer), link = c ? await this.linkOf(c) : null;
    return link ? `[${link}|${title}]` : title;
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
          "",
          "Без союза тоже можно общаться: «Эль, мир».",
        ].join("\n"),
        kb: this.buttons(),
      };
    }
    await this.d.chat.freshTitles(un.chats);
    const links = await Promise.all(un.chats.map((c) => this.linkOf(c)));
    return {
      priv: true,
      text: [
        `🌐 Союз «${un.name}»`,
        "",
        ...un.chats.map((c, i) => {
          const title = ChatModule.safeTitle(c.title), link = links[i];
          return `${c.peer_id === un.owner ? "👑" : "•"} ${c.peer_id - CHAT_PEER}. ${link ? `[${link}|${title}]` : title}${c.peer_id === peer ? " ⬅" : ""}${c.air ? "" : " 🔕"}`;
        }),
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
        "• союз баны вкл - общие баны в этой беседе",
        "• союз бан, союз кик, союз разбан",
        "• союз модер, союз модеры",
        "• союз выйти",
      ].join("\n"),
      kb: this.buttons(),
    };
  }

  private buttons() {
    return inline([[btn.cb("🏦 Казна", { a: "ue", k: "bank" }), btn.cb("🎪 Ивент", { a: "ue", k: "event" }), btn.cb("🌍 Мир", { a: "ue", k: "world" })]]);
  }

  // ---------------- все беседы ----------------

  /** Беседы бота с открытой почтой и подсказки. */
  async worldView(peer: number): Promise<View> {
    const list = (await this.d.store.worldList(false, 21, mskDay(this.d.now()))).filter((c) => c.peer_id !== peer).slice(0, 20);
    await this.d.chat.freshTitles(list);
    return {
      priv: true,
      text: [
        `🌍 Все беседы Эльтара (ваша под номером ${peer - CHAT_PEER})`,
        "",
        ...(list.length ? list.map((c) => `• ${c.peer_id - CHAT_PEER}. ${ChatModule.safeTitle(c.title)}`) : ["Других живых бесед пока нет."]),
        "",
        "Всем:",
        "• Эль, мир текст - сразу во все беседы",
        "• письмо беседе 5 текст - в одну",
        "• ответ текст - ответом на пришедшее",
        "",
        "Модераторам:",
        "• переслать 5 - ответом на сообщение",
        "• казна передать 5 1000 - подарок беседе",
        "• мир выкл, почта выкл, почта блок 5",
      ].join("\n"),
    };
  }

  private async world(m: IncomingMessage, rest: string): Promise<View> {
    const peer = m.peer_id;
    if (!rest) return this.worldView(peer);
    if (/^(вкл|выкл)$/i.test(rest)) {
      await this.d.chat.need(peer, m.from_id, "settings");
      const on = /^вкл$/i.test(rest);
      await this.d.store.chatExt(peer, { world: on ? null : false });
      return { text: on ? "🌍 Сообщения из всех бесед снова приходят." : "🔕 Общий эфир всех бесед выключен: не принимаем и не отправляем.", priv: true };
    }
    await this.d.chat.need(peer, m.from_id, "air");
    const me = await this.own(peer);
    if (!me.air) throw new GameError("Общий эфир в этой беседе выключен. Включить: «Эль, мир вкл».");
    const text = cleanLines(rest, UNION.text);
    if (!text) throw new GameError("Что передать? «Эль, мир Привет всем беседам!» (ссылки вырезаются).");
    if (SWEAR_RE.test(text)) throw new GameError("Для всех бесед без ругани 🙂");
    const others = (await this.d.store.worldList(true, UNION.world, mskDay(this.d.now()))).filter((c) => c.peer_id !== peer);
    if (!others.length) throw new GameError("Других живых бесед с общим эфиром пока нет.");
    await this.pace(peer, m.from_id, UNION.worldSec, UNION.worldChatSec);
    const to = others.filter((c) => !this.refuses(c, text) && !c.block.includes(peer - CHAT_PEER));
    return this.done(await this.spread(null, m, to, `🌍 ${await this.name(m.from_id)}, «${ChatModule.safeTitle(me.title)}» (№${peer - CHAT_PEER})\n\n${text}`), others.length);
  }

  private async letter(m: IncomingMessage, num: string | undefined, body: string): Promise<View> {
    const peer = m.peer_id;
    if (!num) throw new GameError("Напишите: «письмо беседе 5 Привет из таверны!». Номера: «почта».");
    if (CHAT_PEER + Number(num) === peer) throw new GameError("Это наша беседа 🙂");
    await this.d.chat.need(peer, m.from_id, "air");
    const me = await this.own(peer);
    if (!me.open) throw new GameError("Почта этой беседы закрыта. Открыть: «почта вкл».");
    const c = await this.other(peer, CHAT_PEER + Number(num));
    const text = cleanLines(body, UNION.text);
    if (!text) throw new GameError("Пустое письмо (ссылки вырезаются).");
    if (this.refuses(c, text)) throw new GameError("Та беседа не пропускает такие слова.");
    await this.pace(peer, m.from_id, UNION.letterSec, UNION.chatSec);
    const n = peer - CHAT_PEER;
    if (!(await this.spread(null, m, [c], `✉ Письмо из беседы «${ChatModule.safeTitle(me.title)}» (№${n})\nот ${await this.name(m.from_id)}\n\n${text}\n\nОтветить: «ответ текст» ответом на это сообщение.`))) {
      throw new GameError("Письмо не дошло: возможно, меня убрали из той беседы.");
    }
    return { text: `✉ Письмо отправлено в беседу №${num}.`, priv: true };
  }

  /** Наша беседа со свежим названием. */
  private async own(peer: number): Promise<WorldChat> {
    await this.d.store.chat(peer);
    const c = (await this.d.store.worldChat(peer))!;
    await this.d.chat.freshTitles([c]);
    return c;
  }

  async titleOf(peer: number): Promise<string> {
    return ChatModule.safeTitle((await this.own(peer)).title);
  }

  /** Чужая беседа, которая принимает наши сообщения. */
  private async other(peer: number, to: number): Promise<WorldChat> {
    const c = await this.d.store.worldChat(to);
    if (!c) throw new GameError("Беседы с таким номером я не знаю. Номера: «мир».");
    if (!c.open) throw new GameError("У той беседы почта закрыта.");
    if (c.block.includes(peer - CHAT_PEER)) throw new GameError("Та беседа не принимает наши письма.");
    return c;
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
      await this.news(un, peer, `🌐 К союзу «${un.name}» присоединилась беседа «${await this.named(un, peer)}».`);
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
        throw new GameError("Не могу взять ссылку: дайте мне права администратора беседы.");
      });
    }
    await this.d.store.unionSet(peer, "link", link);
    if (on) return note("🔗 Название беседы в списке союза («союз») теперь ведёт в неё.");
    const pl = (await this.d.store.chat(peer)).ext?.pl;
    return note(typeof pl === "string" && publicLink(pl)
      ? "🔗 Ссылка союза убрана. Но у беседы есть ссылка для топа, и название в союзе по-прежнему ведёт в беседу. Убрать и её: «ссылка для топа выкл»."
      : "🔗 Ссылка на беседу убрана из списка союза.");
  }

  // ---------------- сообщения ----------------

  /** Отправка в одну беседу. Возвращает номер сообщения; ВК отказал - null. */
  async post(peer: number, message: string, extra: Record<string, unknown> = {}): Promise<number | null> {
    try {
      const r = await this.d.vk.call<any>("messages.send", {
        peer_ids: String(peer), random_id: Math.floor(Math.random() * 2_000_000_000), message: message.replaceAll("\u2060", "").slice(0, 4000), ...rich(message.replaceAll("\u2060", "").slice(0, 4000), false),
        disable_mentions: 1, dont_parse_links: 1, ...extra,
      });
      const x = Array.isArray(r) ? r[0] : null;
      if (x?.error) throw new Error(JSON.stringify(x.error).slice(0, 200));
      return Number(x?.conversation_message_id ?? 0);
    } catch (e) {
      console.error("union post", peer, (e as Error).message);
      this.d.chat.lost(peer, e);
      return null;
    }
  }

  private async news(un: Union, except: number, text: string): Promise<void> {
    await Promise.all(un.chats.filter((c) => c.peer_id !== except).map((c) => this.post(c.peer_id, text)));
  }

  private async name(u: number): Promise<string> {
    return (await this.d.chat.names([u], "nom", true)).get(u) ?? "Участник";
  }

  /** Паузы: sec - от человека, chat - от беседы. У каждого вида сообщений свои. */
  private async pace(peer: number, u: number, sec: number, chat = UNION.chatSec): Promise<void> {
    const t = this.d.now() / 1000;
    if (!(await this.d.store.claimEvent(`unu:${sec}:${u}:${Math.floor(t / sec)}`))) throw new GameError(`Не так быстро: можно раз в ${sec < 120 ? `${sec} секунд` : `${sec / 60} минут`}.`);
    if (!(await this.d.store.claimEvent(`unc:${chat}:${peer}:${Math.floor(t / chat)}`))) throw new GameError(`Из беседы только что уже писали. Можно раз в ${chat < 120 ? `${chat} секунд` : `${chat / 60} минуты`}.`);
  }

  /** Беседа не примет такой текст: антимат или свои запретные слова. */
  private refuses(c: UnionChat, text: string): boolean {
    return (c.antimat && SWEAR_RE.test(text)) || !!wordHit(text, c.words ?? []);
  }

  /** un = null - вне союза. Отправляем пачками, чтобы не упереться в лимит ВК. */
  private async spread(un: Union | null, m: IncomingMessage, to: UnionChat[], text: string, extra?: Record<string, unknown>, plan?: string): Promise<number> {
    const one = async (c: UnionChat) => {
      let cmid = await this.post(c.peer_id, text, extra);
      if (cmid === null && plan) cmid = await this.post(c.peer_id, plan); // пересылку ВК не дал - отправляем текстом
      if (cmid) await this.d.store.unionCopy(un?.id ?? null, c.peer_id, cmid, m, this.d.now());
      return cmid !== null;
    };
    let ok = 0;
    for (let i = 0; i < to.length; i += 10) ok += (await Promise.all(to.slice(i, i + 10).map(one))).filter(Boolean).length;
    return ok;
  }

  private done(sent: number, all: number): View {
    if (!sent) throw new GameError("Не дошло ни до одной беседы: приём выключен, не прошёл фильтр или бота убрали.");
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
    const un = arg ? await this.d.store.unionInfo(m.peer_id) : await this.info(m.peer_id);
    await this.d.chat.need(m.peer_id, m.from_id, "relay");
    const src = m.reply_message;
    if (!src?.conversation_message_id) throw new GameError("Ответьте на сообщение, которое передать: «Эль, переслать» или «Эль, переслать 5».");
    let to: UnionChat[] = (un?.chats ?? []).filter((c) => c.peer_id !== m.peer_id && c.air);
    if (arg) {
      if (!/^№?\d+$/.test(arg)) throw new GameError("Напишите номер беседы: «Эль, переслать 5». Номера: «мир».");
      const id = CHAT_PEER + Number(arg.replace("№", ""));
      if (id === m.peer_id) throw new GameError("Это наша беседа 🙂");
      to = (un?.chats ?? []).filter((c) => c.peer_id === id);
      if (!to.length) to = [await this.other(m.peer_id, id)]; // не из союза
    }
    const body = cleanLines(src.text ?? "", UNION.announce);
    const all = to.length;
    to = to.filter((c) => !this.refuses(c, src.text ?? ""));
    await this.pace(m.peer_id, m.from_id, UNION.chatSec);
    const head = `📨 Из беседы «${await this.titleOf(m.peer_id)}»`;
    const who = src.from_id > 0 ? `${await this.name(src.from_id)}:\n` : "";
    // ответ на пересланное вернётся к самому сообщению и его автору
    const origin = { ...m, conversation_message_id: src.conversation_message_id, from_id: src.from_id > 0 ? src.from_id : m.from_id };
    const sent = await this.spread(un?.chats.some((c) => c.peer_id === to[0]?.peer_id) ? un : null, origin, to, head,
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
    const un = src.union ? await this.info(m.peer_id) : null;
    const c = un ? un.chats.find((x) => x.peer_id === src.peer) : await this.d.store.worldChat(src.peer);
    if (c && "block" in c && (c as WorldChat).block.includes(m.peer_id - CHAT_PEER)) throw new GameError("Та беседа не принимает наши письма.");
    if (!c || this.refuses(c, text)) throw new GameError("Та беседа не пропускает такие слова.");
    await this.pace(m.peer_id, m.from_id, UNION.chatSec);
    const msg = `↩ ${await this.name(m.from_id)}, «${await this.titleOf(m.peer_id)}»\n\n${text}`;
    const at = src.cmid ? { forward: { peer_id: src.peer, conversation_message_ids: [src.cmid], is_reply: 1 } } : undefined;
    if (!(await this.spread(un, m, [c], msg, at, msg))) throw new GameError("Ответ не дошёл: возможно, меня убрали из той беседы.");
    return { text: "↩ Ответ отправлен.", priv: true };
  }
}
