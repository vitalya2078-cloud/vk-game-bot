// Инструменты бесед: ранги и доступ к командам, бан на срок, списки участников, чистка и закреп,
// ссылка и название беседы, массовый кик, созыв и «кто в сети», профиль (прозвище, о себе, награды),
// триггеры-автоответы, заметки, напоминания, опросы и голосование за исключение, монетка и шар.
// Всё своими словами: команды похожи на привычные чат-менеджерам, тексты и оформление - Летописца.

import { SWEAR_RE } from "./meta.ts";
import { isChat } from "./peers.ts";
import { own } from "./call.ts";
import { CAP_RE } from "./season.ts";
import { GameError, Rng } from "./engine.ts";
import { type ChatExt, ChatListRow, ChatPoll, DbError, Store } from "./store.ts";
import { btn, Button, inline, VkApi, tag, daysN, daysG, fmt } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { CHAT_PEER, ChatModule, humanMinutes, parseDuration } from "./chat.ts";

/** Ранги: 0-4 хранит бот, 5 - создатель и администраторы беседы ВК. */
export const RANK_NAME = ["участник", "помощник", "модератор", "старший модератор", "администратор бота", "главный админ"];
export const RANK_EMOJI = ["👤", "🔰", "🛡", "⚔", "👑", "🏛"];
/** Название ранга с учётом своих названий беседы («назвать ранг 2 Страж»). */
export function rankName(n: number, custom?: Record<string, string> | null): string {
  return custom?.[String(n)] ?? RANK_NAME[n] ?? String(n);
}

/** Создатель сейчас в беседе: тогда у остальных админов ВК ранг 4, пока он не даст другой. Без создателя все админы ВК главные. */
export const headOf = (c: { admins: number[]; ext?: ChatExt | null }) => (c.ext?.own && c.admins.includes(c.ext.own) ? c.ext.own : 0);
export function rankOf(c: { admins: number[]; ext?: ChatExt | null }, user: number, role: number, ar?: number | null): number {
  const head = headOf(c);
  if (head === user || ar === 5) return 5;
  return c.admins.includes(user) ? ar ?? (head ? 4 : 5) : Math.max(0, Math.min(4, role));
}
/** Минимальный ранг для команд по умолчанию; беседа меняет: «доступ кик 3». */
export const ACCESS: Record<string, { d: number; name: string; what: string }> = {
  mute: { d: 1, name: "мут", what: "мут и размут" },
  warn: { d: 1, name: "варн", what: "варны" },
  log: { d: 1, name: "журнал", what: "журнал, банлист, мутлист" },
  kick: { d: 2, name: "кик", what: "исключение" },
  ban: { d: 2, name: "бан", what: "бан и разбан" },
  clean: { d: 2, name: "чистка", what: "удаление сообщений" },
  pin: { d: 2, name: "закреп", what: "закреп" },
  call: { d: 2, name: "созыв", what: "созыв всех" },
  invite: { d: 2, name: "ссылка", what: "ссылка-приглашение" },
  settings: { d: 2, name: "настройки", what: "настройки беседы" },
  text: { d: 2, name: "тексты", what: "правила, приветствие, прощание" },
  notes: { d: 2, name: "заметки", what: "добавлять заметки" },
  trig: { d: 2, name: "триггеры", what: "добавлять триггеры" },
  poll: { d: 0, name: "опросы", what: "опросы и голосования" },
  air: { d: 0, name: "эфир", what: "сообщения в другие беседы: эфир, мир, письма" },
  relay: { d: 2, name: "пересылка", what: "пересылка сообщений в другие беседы" },
  announce: { d: 3, name: "объявления", what: "объявления союза" },
  bank: { d: 3, name: "казна", what: "передать, раздать, вложить в заставу" },
  event: { d: 2, name: "ивент", what: "запуск ивентов союза" },
  union: { d: 3, name: "союз", what: "создать союз, вступить, выйти" },
  rename: { d: 3, name: "название", what: "название беседы" },
  award: { d: 3, name: "награды", what: "выдавать награды" },
  ranks: { d: 4, name: "ранги", what: "выдавать ранги" },
  amnesty: { d: 4, name: "амнистия", what: "разбанить всех" },
  masskick: { d: 4, name: "чистка участников", what: "массовый кик" },
};
export const ACCESS_ALIAS: Record<string, string> = Object.fromEntries([
  ...Object.entries(ACCESS).map(([k, v]) => [v.name, k]),
  ["массовый", "masskick"], ["масскик", "masskick"], ["опрос", "poll"], ["заметка", "notes"], ["триггер", "trig"],
  ["награда", "award"], ["ранг", "ranks"], ["удаление", "clean"], ["приглашение", "invite"],
]);

export const BALL = [
  "Звёзды говорят: да.", "Без сомнений.", "Летописец уже записал это как факт.", "Скорее да, чем нет.",
  "Туман густой, спросите позже.", "Сейчас лучше не знать.", "Руны легли криво: не уверен.",
  "Скорее нет.", "Летописец качает головой: нет.", "Даже дракон бы не рискнул.", "Знаки добрые.", "Шансы есть, но маленькие.",
];

const MASS_MAX = 50;
const CALL_COOLDOWN_MS = 10 * 60_000;

export const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

/** Дата по Москве: 05.01 18:30. */
export function msk(t: string | number): string {
  return new Date(t).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .replace(",", "");
}

/** Текст пользователя без разметки ВК, ссылок и переносов (для прозвищ, названий кнопок). */
export function plain(s: string, max: number): string {
  return s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/gi, "$1").replace(/https?:\/\/\S+/gi, "").replace(/[\[\]|@*#\n\r]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

/** «30м текст», «2 ч текст», «в 18:30 текст», «завтра в 9:00 текст» → время и текст. */
export function parseWhen(arg: string, now: number): { at: number; body: string } | null {
  const a = arg.replace(/^через\s+/i, "").replace(/^(?:часик|час(?!\S))/i, "1 ч").replace(/^полчаса(?!\S)/i, "30 мин").replace(/^полтора часа(?!\S)/i, "90 мин").replace(/^(?:минуту|минутку)(?!\S)/i, "1 мин").trim();
  const tm = a.match(/^(завтра\s+)?в\s*(\d{1,2})[:.](\d{2})\s+([\s\S]+)$/i);
  if (tm) {
    const hh = Number(tm[2]), mm = Number(tm[3]);
    if (hh > 23 || mm > 59) return null;
    const m = new Date(now + 3 * 3_600_000);
    let at = Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate(), hh, mm) - 3 * 3_600_000;
    if (tm[1]) at += 86_400_000;
    else if (at <= now) at += 86_400_000;
    return { at, body: tm[4].trim() };
  }
  const parts = a.split(/\s+/);
  const two = parts.length > 2 && /^\d+$/.test(parts[0]) ? parseDuration(`${parts[0]}${parts[1]}`) : null;
  const one = parseDuration(parts[0]);
  const [min, from] = two !== null ? [two, 2] : one !== null ? [one, 1] : [null, 0];
  if (!min || min < 1) return null;
  const body = parts.slice(from).join(" ").trim();
  return body ? { at: now + min * 60_000, body } : null;
}

export interface VkMember { id: number; admin: boolean; join: number; online: boolean; deact: boolean; name: string; last: string }

export class ChatTools {
  private callTs = new Map<number, number>();

  constructor(private c: ChatModule, private store: Store, private vk: VkApi, private rng: Rng) {}

  /** null - не команда инструментов. */
  /** Человек называет себя сам, поэтому грубое прозвище можно. Но не там, где админы включили антимат. */
  private async goodNick(peer: number, n: string): Promise<string> {
    if (!/[\p{L}\p{N}]/u.test(n)) throw new GameError("В прозвище нужна хотя бы одна буква или цифра. Например: «+прозвище Сабля».");
    if (SWEAR_RE.test(n) && (await this.store.chat(peer)).antimat) throw new GameError("🤬 Такое прозвище здесь нельзя: админы запретили мат. Придумайте другое.");
    return n;
  }

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const inChat = isChat(m.peer_id);
    const clean = this.c.cleanReason(text);
    const lower = norm(clean);
    const words = lower.split(" ");
    const w0 = words[0] ?? "", w01 = words.slice(0, 2).join(" ");
    const raw = clean.split(/\s+/);
    const rest = (n: number) => raw.slice(n).join(" ").trim();
    const peer = m.peer_id, u = m.from_id;

    // --- везде: напоминания и мелочи ---
    if (w0 === "напомни" || w0 === "напомнить") return this.remindAdd(peer, u, rest(1));
    if (w0 === "напоминания") return this.remindList(peer, u);
    if (w01 === "удалить напоминание" || w0 === "-напоминание") return this.remindDel(peer, u, words[w0 === "-напоминание" ? 1 : 2]);
    if ((w0 === "монетка" || w0 === "монета") && words.length === 1) {
      return { text: `🪙 Монета взлетает... ${this.rng() < 0.5 ? "Орёл!" : "Решка!"}` };
    }
    if (w0 === "шар" && words.length > 1) return { text: `🔮 ${BALL[Math.floor(this.rng() * BALL.length)]}` };
    if (w0 === "пинг" && words.length === 1) return { text: "🏓 Понг! Летописец на посту." };
    if (!inChat) return null;

    const target = this.c.target(m, text);
    const reply = m.reply_message;

    // --- состав, ранги, доступ ---
    if (w0 === "модеры" || w0 === "персонал" || w0 === "администрация" || w0 === "состав") return this.staff(peer);
    if (w0 === "ранги" && words.length === 1) return this.ranksHelp(peer);
    if (w0 === "доступ") return this.access(peer, u, words.slice(1));

    // --- списки ---
    if (w0 === "банлист") return (await this.c.need(peer, u, "log"), this.list(peer, "banned"));
    if (w0 === "мутлист") return (await this.c.need(peer, u, "log"), this.list(peer, "muted"));
    if (w0 === "старожилы" && words.length === 1) return this.list(peer, "old");
    if (w0 === "новички" && words.length === 1) return this.list(peer, "new");
    if (w0 === "молчуны") return this.list(peer, "silent", Math.max(1, Math.min(365, parseInt(words[1] ?? "", 10) || 7)));
    if ((w0 === "население" || w0 === "участники") && words.length === 1) return this.population(peer);
    if (w0 === "причина" && words.length === 1) {
      if (!target) return null;
      return this.banInfo(peer, target);
    }
    if (w0 === "амнистия" && words.length === 1) {
      await this.c.need(peer, u, "amnesty");
      const n = await this.store.amnesty(peer);
      this.c.log(peer, u, 0, "amnesty", `${n}`);
      return { text: n ? `🕊 Амнистия! Разбанено: ${n}. Их можно снова пригласить.` : "🕊 Банлист и так пуст." };
    }

    // --- сообщения и беседа ---
    if ((w0 === "удалить" || w0 === "дел" || w0 === "del") && words.length === 1) {
      if (!reply) return null;
      const me = await this.c.need(peer, u, "clean");
      if (!me.botAdmin) throw new GameError("Удалять сообщения я смогу, когда стану администратором беседы.");
      const ids = [reply.conversation_message_id, m.conversation_message_id].filter((x): x is number => !!x);
      if (!ids.length) throw new GameError("Не вижу, какое сообщение удалить.");
      await this.vk.call("messages.delete", { peer_id: peer, cmids: ids.join(","), delete_for_all: 1 }).catch(() => {
        throw new GameError("ВК не дал удалить: сообщения администраторов и старше суток удалить нельзя.");
      });
      return { text: "" };
    }
    if (w0 === "чистка" || w0 === "очистить") {
      if (words.length > 2 || (words[1] && !/^\d+$/.test(words[1]))) return null;
      const me = await this.c.need(peer, u, "clean");
      if (!me.botAdmin) throw new GameError("Удалять сообщения я смогу, когда стану администратором беседы.");
      const n = Math.max(1, Math.min(100, parseInt(words[1] ?? "20", 10) || 20));
      const last = m.conversation_message_id;
      if (!last) throw new GameError("Не вижу, какое сообщение убирать. Попробуйте ещё раз.");
      const ids = Array.from({ length: n + 1 }, (_, i) => last - n + i).filter((x) => x > 0);
      await this.vk.call("messages.delete", { peer_id: peer, cmids: ids.join(","), delete_for_all: 1 }).catch((e) => console.error("clean", e));
      this.c.log(peer, u, 0, "clean", `${n}`);
      return { text: `🧹 Убрал сообщений: ${n} (сообщения админов и старше суток ВК не даёт удалить).` };
    }
    if (w0 === "закреп" || w0 === "закрепить") {
      if (!reply?.conversation_message_id) throw new GameError("Ответьте на сообщение, которое закрепить: «закреп».");
      await this.c.need(peer, u, "pin");
      await this.vk.call("messages.pin", { peer_id: peer, conversation_message_id: reply.conversation_message_id }).catch(() => {
        throw new GameError("Не могу закрепить: дайте мне права администратора беседы.");
      });
      return { text: "📌 Закреплено." };
    }
    if ((w0 === "открепить" || w0 === "открепи") && words.length === 1) {
      await this.c.need(peer, u, "pin");
      await this.vk.call("messages.unpin", { peer_id: peer }).catch(() => {
        throw new GameError("Не могу открепить: дайте мне права администратора беседы.");
      });
      return { text: "📌 Откреплено." };
    }
    if ((w0 === "ссылка" && words.length === 1) || w01 === "ссылка беседы") {
      await this.c.need(peer, u, "invite");
      return { text: `🔗 Приглашение в беседу:\n${await this.c.inviteLink(peer)}` };
    }
    if (w0 === "название" && words.length > 1) {
      // «название чата Таверна»: слово «чата» - про что, а не само имя
      const title = plain(rest(1).replace(/^(?:этого |нашего |этой |нашей )?(?:чата|беседы|группы|конфы)(?![\p{L}\p{N}])/iu, "").replace(/^\s*[=:]\s*/, ""), 100);
      if (!title && words.length <= 3) return { text: `✏ Название беседы: ${(await this.c.titleOf(peer)) || "пока не вижу"}\nСменить: «название Таверна у дороги»` };
      await this.c.need(peer, u, "rename");
      if (!title) throw new GameError("Напишите: «название Таверна у дороги».");
      await this.vk.call("messages.editChat", { chat_id: peer - CHAT_PEER, title }).catch(() => {
        throw new GameError("Не могу сменить название: дайте мне права администратора беседы.");
      });
      return { text: `✏ Новое название беседы: ${title}` };
    }
    if (w01 === "кик собачек" || w01 === "кик удаленных" || w01 === "кик удаленные") return this.massKickAsk(peer, u, "dogs", 0);
    if (w01 === "кик молчунов" || w01 === "кик неактивных") {
      return this.massKickAsk(peer, u, "silent", Math.max(1, Math.min(365, parseInt(words[2] ?? "", 10) || 30)));
    }
    if (w0 === "созыв" || w01 === "позвать всех") return this.callAll(peer, u, rest(w0 === "созыв" ? 1 : 2), target);
    if ((w0 === "онлайн" && words.length === 1) || w01 === "кто онлайн" || w01 === "кто в сети") return this.online(peer);
    if (w0 === "антиботы" || w0 === "автокик" || w0 === "антивыход") {
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError(`«${w0} вкл» или «${w0} выкл».`);
      const me = await this.c.need(peer, u, "settings");
      const on = words[1] === "вкл";
      const bots = w0 === "антиботы";
      await this.store.chatSet(peer, bots ? "antibots" : "leave_kick", on ? "on" : "off");
      const what = bots
        ? (on ? "🤖 Антиботы включены: чужих ботов и сообщества, добавленных не модерацией, исключаю сразу." : "🤖 Антиботы выключены.")
        : (on ? "🚪 Автокик вышедших включён: кто вышел сам, вернётся только по приглашению." : "🚪 Автокик вышедших выключен.");
      return { text: `${what}${on && !me.botAdmin ? "\n⚠ Дайте мне права администратора, иначе не смогу исключать." : ""}` };
    }

    // --- профиль ---
    if (w0 === "прозвище") {
      // ответом или с упоминанием - это прозвище тому человеку, а не себе
      const him = target && target > 0 && target !== u ? target : 0, v = (him ? rest(1).replace(/\[id\d+\|[^\]]*\]|@\S+/gi, " ") : rest(1)).trim();
      if (him && !v) {
        const nick = (await this.store.chatMember(peer, him)).nick;
        return { text: nick ? `🏷 Прозвище ${await this.c.link(him, "gen", true)}: ${nick}.` : `🏷 У ${await this.c.link(him, "gen", true)} прозвища нет. Дать: ответом «прозвище Гроза таверн».` };
      }
      if (him) {
        await this.c.need(peer, u, "award").catch((e) => {
          throw e instanceof GameError ? new GameError("Давать прозвища другим могут только админы. Себе: напишите то же самое обычным сообщением, не ответом.") : e;
        });
        const nick = /^(удалить|сброс|-)$/i.test(v) ? "" : await this.goodNick(peer, plain(v, 30));
        await this.store.memberSet(peer, him, "nick", nick);
        this.c.calls.forget(peer);
        this.c.log(peer, u, him, "nick", nick || "убрано");
        return { text: nick ? `🏷 ${await this.c.link(him, "nom", true)} теперь зовётся «${nick}».` : `🏷 Прозвище ${await this.c.link(him, "gen", true)} убрано.` };
      }
      if (!v) {
        const mem = await this.store.chatMember(peer, u);
        return { text: mem.nick ? `🏷 Ваше прозвище: ${mem.nick}. Сменить: «прозвище Гроза таверн», убрать: «прозвище удалить».` : "🏷 Прозвища нет. Задать: «прозвище Гроза таверн»." };
      }
      const nick = /^(удалить|сброс|-)$/i.test(v) ? "" : await this.goodNick(peer, plain(v, 30));
      await this.store.memberSet(peer, u, "nick", nick);
        this.c.calls.forget(peer);
      return { text: nick ? `🏷 ${await this.c.link(u, "nom", true)} теперь зовётся «${nick}».` : "🏷 Прозвище убрано." };
    }
    // --- триггеры ---
    if (w0 === "+триггер" || w01 === "добавить триггер") {
      await this.c.need(peer, u, "trig");
      const body = rest(w0 === "+триггер" ? 1 : 2);
      const i = body.indexOf("=");
      const word = i > 0 ? norm(body.slice(0, i)) : "";
      const answer = i > 0 ? body.slice(i + 1).trim() : "";
      if (!word || !answer) throw new GameError("Напишите: «+триггер привет = И тебе не хворать!»");
      if (/^[\/!]/.test(word) || word.length > 100) throw new GameError("Фраза триггера - до 100 символов, без / и ! в начале.");
      try {
        await this.store.trigger(peer, "set", word, answer.slice(0, 1000), u);
      } catch (e) {
        if (e instanceof DbError && e.code === "LIMIT") throw new GameError("В беседе уже 50 триггеров - удалите лишние: «-триггер фраза».");
        throw e;
      }
      return { text: `🔁 Триггер сохранён: на «${word}» отвечаю «${answer.slice(0, 200)}».\nЧтобы я слышал такие слова, мне нужны права администратора.` };
    }
    if (w0 === "-триггер" || w01 === "удалить триггер") {
      await this.c.need(peer, u, "trig");
      const word = norm(rest(w0 === "-триггер" ? 1 : 2));
      try {
        await this.store.trigger(peer, "del", word);
      } catch (e) {
        if (e instanceof DbError && e.code === "NOT_FOUND") throw new GameError("Такого триггера нет. Список: «триггеры».");
        throw e;
      }
      return { text: `🔁 Триггер «${word}» удалён.` };
    }
    if (w0 === "триггеры" && words.length === 1) {
      const list: { word: string; answer: string }[] = (await this.store.trigger(peer, "list")) ?? [];
      if (!list.length) return { text: "🔁 Триггеров нет. Добавить: «+триггер привет = И тебе не хворать!»" };
      return { text: ["🔁 Триггеры беседы", "", ...list.map((x) => `• ${x.word} → ${x.answer.length > 60 ? `${x.answer.slice(0, 59)}…` : x.answer}`)].join("\n") };
    }

    // --- заметки ---
    if (w0 === "+заметка") {
      await this.c.need(peer, u, "notes");
      const name = (words[1] ?? "").replace(/^#/, "");
      const body = rest(2);
      if (!/^[\p{L}\p{N}_-]{1,40}$/u.test(name) || !body) throw new GameError("Напишите: «+заметка рейд Сбор в 20:00 у ворот».");
      try {
        await this.store.note(peer, "set", name, body.slice(0, 3000), u);
      } catch (e) {
        if (e instanceof DbError && e.code === "LIMIT") throw new GameError("В беседе уже 100 заметок - удалите лишние.");
        throw e;
      }
      return { text: `📝 Заметка #${name} сохранена. Открыть: «#${name}».` };
    }
    if (w0 === "-заметка") {
      await this.c.need(peer, u, "notes");
      const name = (words[1] ?? "").replace(/^#/, "");
      try {
        await this.store.note(peer, "del", name);
      } catch (e) {
        if (e instanceof DbError && e.code === "NOT_FOUND") throw new GameError("Такой заметки нет. Список: «заметки».");
        throw e;
      }
      return { text: `📝 Заметка #${name} удалена.` };
    }
    if (w0 === "заметки" && words.length === 1) {
      const list: string[] = (await this.store.note(peer, "list")) ?? [];
      if (!list.length) return { text: "📝 Заметок нет. Добавить: «+заметка рейд Сбор в 20:00 у ворот»." };
      const lock = await this.store.noteRanks(peer);
      return { text: ["📝 Заметки беседы", "", ...list.map((n) => `• #${n}${lock[n] ? ` 🔒 с ранга ${lock[n]}` : ""}`), "", "Открыть: «#имя»."].join("\n") };
    }
    const noteName = w0 === "заметка" && words.length === 2 ? words[1].replace(/^#/, "") : /^#[\p{L}\p{N}_-]{1,40}$/u.test(lower) ? lower.slice(1) : null;
    if (noteName) {
      const n = await this.store.note(peer, "get", noteName);
      if (!n) return w0 === "заметка" ? { text: "📝 Такой заметки нет. Список: «заметки»." } : null;
      const need = (await this.store.noteRanks(peer))[n.name] ?? 0;
      if (need && (await this.c.perms(peer, u)).rank < need) throw new GameError(`🔒 Эту заметку открывает ранг ${need} и выше.`);
      return { text: `📝 #${n.name}\n\n${n.body}` };
    }

    // --- опросы и голосование за исключение ---
    if (w0 === "опрос") {
      await this.c.need(peer, u, "poll");
      const parts = rest(1).split("|").map((s) => plain(s, 200)).filter(Boolean);
      if (parts.length < 3) throw new GameError("Напишите: «опрос Куда идём? | В подземелье | На арену» (2-5 вариантов).");
      const p = await this.store.pollCreate(peer, u, "poll", parts[0], parts.slice(1, 6).map((s) => s.slice(0, 60)), null, null);
      return this.pollView(p);
    }
    if (w01 === "голосование кик" || w0 === "вотекик" || w01 === "голосование исключить") {
      await this.c.need(peer, u, "poll");
      if (!target || target < 0) throw new GameError("Кого? Ответьте на сообщение: «голосование кик».");
      if (target === u) throw new GameError("Голосовать против себя - это уже философия 🙂");
      const them = await this.c.perms(peer, target);
      if (them.vkAdmin || them.rank >= 1) throw new GameError("Состав модерации голосованием не исключают.");
      const active = (await this.store.chatTopPeriod(peer, 7, 100)).length;
      const need = Math.max(3, Math.min(10, Math.ceil(active * 0.3)));
      try {
        const p = await this.store.pollCreate(peer, u, "kick", `Исключить ${await this.c.link(target, "acc")}?`, ["За", "Против"], target, need);
        return this.pollView(p);
      } catch (e) {
        if (e instanceof DbError && e.code === "EXISTS") throw new GameError("Голосование по этому участнику уже идёт.");
        throw e;
      }
    }
    return null;
  }

  // ---------- состав и доступ ----------

  async staff(peer: number): Promise<View> {
    const rows = await this.store.chatList(peer, "staff", 0, 30);
    const chat = await this.store.chat(peer);
    const ids = [...new Set([...chat.admins, ...rows.map((r) => r.user_id)])];
    const roles = await this.c.person.roleLines(peer);
    if (!ids.length && !roles.length) return { text: "🛡 Помощников пока нет. Ранги выдаёт админ беседы: «ранг 2» ответом на сообщение." };
    const n = await this.c.names(ids);
    const lines = ["🛡 Состав модерации", ""];
    const rn = chat.ext?.rnames;
    const own = new Map((await this.store.extList(peer, "ar", 100)).map((x) => [x.user_id, Number(x.v)])), role = new Map(rows.map((x) => [x.user_id, x.role]));
    const rank = (id: number) => rankOf(chat, id, role.get(id) ?? 0, own.get(id));
    for (let r = 5; r >= 0; r--) {
      const list = ids.filter((id) => rank(id) === r);
      if (list.length) lines.push(...(lines.length > 2 ? [""] : []), r ? `${RANK_EMOJI[r]} ${rankName(r, rn)}, ранг ${r}` : "👤 Админы ВК без ранга у меня", ...list.map((id) => `      [id${id}|${n.get(id)}]${id === headOf(chat) ? ", создатель" : ""}`));
    }
    return { text: [...lines, ...roles, "", "Кто что может: «доступ» и «роли». Своё: «мои команды»."].join("\n") };
  }

  private async ranksHelp(peer: number): Promise<View> {
    const rn = (await this.store.chat(peer)).ext?.rnames;
    return {
      text: [
        "🎖 Ранги беседы",
        "",
        ...RANK_NAME.map((_, i) => `${RANK_EMOJI[i]} ${i} - ${rankName(i, rn)}`),
        "",
        "Выдать: «ранг 2» ответом на сообщение (только ниже своего ранга).",
        "Создатель беседы меняет ранг и админам ВК, а пятый может дать доверенному человеку.",
        "Снять: «снять ранг». Кто что может: «доступ».",
        "Свои названия: «назвать ранг 2 Страж». Защита: «иммунитет 3» ответом.",
      ].join("\n"),
    };
  }

  private async access(peer: number, u: number, args: string[]): Promise<View> {
    const chat = await this.store.chat(peer);
    const acc = chat.access ?? {};
    if (!args.length) {
      return {
        text: [
          "🔐 Доступ к командам (минимальный ранг)",
          "",
          ...Object.entries(ACCESS).map(([k, v]) => {
            const n = acc[k] ?? v.d;
            return `${RANK_EMOJI[n]} ${n} - ${v.what}${acc[k] !== undefined && acc[k] !== v.d ? " ✏" : ""}`;
          }),
          "",
          "Изменить (ранг 4+): «доступ кик 3». Ранги: «ранги».",
        ].join("\n"),
      };
    }
    const n = parseInt(args[args.length - 1], 10);
    const key = ACCESS_ALIAS[args.slice(0, -1).join(" ")];
    if (!key || !(n >= 0 && n <= 5)) throw new GameError("Напишите: «доступ кик 3». Команды и ранги: «доступ».");
    const me = await this.c.need(peer, u, "ranks");
    if (n > me.rank) throw new GameError(`Нельзя поднять выше своего ранга (${me.rank}).`);
    if (n === 0 && key !== "poll" && key !== "air") throw new GameError("Команды модерации нельзя открыть всем: минимум ранг 1.");
    if (key === "ranks" && n < 2) throw new GameError("Выдавать ранги - минимум со 2-го ранга.");
    await this.store.chatSet(peer, "access", JSON.stringify({ ...acc, [key]: n }));
    this.c.log(peer, u, 0, "access", `${ACCESS[key].name}: ${n}`);
    return { text: `🔐 «${ACCESS[key].what}» теперь с ранга ${n} (${RANK_NAME[n]}).` };
  }

  // ---------- списки ----------

  private async list(peer: number, kind: "banned" | "muted" | "old" | "new" | "silent", days = 7): Promise<View> {
    const rows: ChatListRow[] = await this.store.chatList(peer, kind, days, 20);
    const head: Record<string, string> = {
      banned: "⛔ Банлист", muted: "🔇 Сейчас в муте", old: "🏛 Старожилы беседы", new: "🌱 Новички беседы",
      silent: `🤐 Молчат дольше ${daysG(days)}`,
    };
    if (!rows.length) {
      const empty: Record<string, string> = {
      left: "🚪 Вышедших, которых ещё не исключили, нет.", few: `💬 Меньше ${days} сообщений нет ни у кого (модерацию и вошедших за три дня не считаю).`,
        banned: "⛔ Банлист пуст.", muted: "🔇 Никто не в муте.", old: "🏛 Я ещё никого не запомнил.", new: "🌱 Я ещё никого не запомнил.",
        silent: `🤐 Все, кого я знаю, писали за последние ${daysN(days)}.`,
      };
      return { text: empty[kind] };
    }
    const n = await this.c.names(rows.flatMap((r) => [r.user_id, r.ban_by ?? 0]), "nom", true);
    const line = (r: ChatListRow, i: number) => {
      const who = `${i + 1}. [id${r.user_id}|${n.get(r.user_id)}]`;
      if (kind === "banned") {
        return `${who}\n      ⏳ ${r.ban_until ? `до ${msk(r.ban_until)}` : "навсегда"}${r.ban_reason ? `\n      📝 ${r.ban_reason}` : ""}${r.ban_by ? `\n      🛡 ${tag(n, r.ban_by)}` : ""}`;
      }
      if (kind === "muted") return `${who} - до ${msk(r.muted_until!)}`;
      if (kind === "silent") return `${who} - ${r.last_msg_at ? `последнее: ${msk(r.last_msg_at).slice(0, 5)}` : "не писал"}`;
      return `${who} - с ${r.first_seen ? msk(r.first_seen).slice(0, 5) : "?"}, ${fmt(r.msgs)} 💬`;
    };
    return { text: [head[kind], "", ...rows.map(line)].join("\n") };
  }

  private async population(peer: number): Promise<View> {
    const all = await this.store.chatList(peer, "all", 0, 1000);
    const day = (await this.store.chatTopPeriod(peer, 1, 1000)).length;
    const week = (await this.store.chatTopPeriod(peer, 7, 1000)).length;
    const members = await this.members(peer).catch(() => null);
    return {
      text: [
        "👥 Население беседы",
        "",
        ...(members ? [`🏠 Участников: ${members.filter((x) => x.id > 0).length}`, `🟢 Сейчас в сети: ${members.filter((x) => x.online).length}`] : []),
        `📜 Знаю в лицо: ${all.length}`,
        `💬 Писали сегодня: ${day}`,
        `📅 Писали за неделю: ${week}`,
      ].join("\n"),
    };
  }

  private async banInfo(peer: number, who: number): Promise<View> {
    const m = await this.store.chatMember(peer, who);
    if (!m.banned) return { text: `✅ ${await this.c.link(who)} не в бане.` };
    return {
      text: [
        `⛔ ${await this.c.link(who)} в бане`,
        `⏳ ${m.ban_until ? `до ${msk(m.ban_until)}` : "навсегда"}`,
        `📝 Причина: ${m.ban_reason ?? "не указана"}`,
        ...(m.ban_by ? [`🛡 Забанил: ${await this.c.link(m.ban_by)}`] : []),
      ].join("\n"),
    };
  }

  // ---------- участники из ВК ----------

  async members(peer: number): Promise<VkMember[]> {
    const r = await this.vk.call<{
      items?: { member_id: number; is_admin?: boolean; is_owner?: boolean; join_date?: number }[];
      profiles?: { id: number; first_name: string; last_name?: string; deactivated?: string; online?: number }[];
    }>("messages.getConversationMembers", { peer_id: peer, fields: "online" });
    const prof = new Map((r.profiles ?? []).map((p) => [Number(p.id), p]));
    return (r.items ?? []).map((it) => {
      const id = Number(it.member_id), p = prof.get(id);
      return {
        id, admin: !!(it.is_admin || it.is_owner), join: Number(it.join_date ?? 0) * 1000,
        online: !!p?.online, deact: !!p?.deactivated, name: p?.first_name ?? `id${id}`, last: p?.last_name ?? "",
      };
    });
  }

  private async online(peer: number): Promise<View> {
    let list: VkMember[];
    try {
      list = await this.members(peer);
    } catch {
      throw new GameError("Чтобы видеть, кто в беседе, мне нужны права администратора.");
    }
    const on = list.filter((x) => x.id > 0 && x.online);
    if (!on.length) {
      // ВК часто прячет, кто в сети: тогда показываем, кто недавно писал
      const now = Date.now(), here = new Set(list.map((x) => x.id)), ago = (t: number) => t < 60_000 ? "только что" : t < 3_600_000 ? `${Math.floor(t / 60_000)} мин назад` : `${Math.floor(t / 3_600_000)} ч назад`;
      const last = (await this.store.chatList(peer, "all", 0, 1000)).filter((r) => r.last_msg_at && here.has(r.user_id))
        .map((r) => ({ u: r.user_id, t: Math.max(0, now - Date.parse(r.last_msg_at!)) })).filter((r) => r.t < 86_400_000).sort((a, b) => a.t - b.t).slice(0, 15);
      const name = new Map(list.map((x) => [x.id, x.name.replace(/[\[\]|]/g, "")]));
      return { text: last.length ? ["💬 Недавно писали", "", ...last.map((r) => `[id${r.u}|${name.get(r.u)}]: ${ago(r.t)}`), "", "Кто сейчас в сети, ВК не показывает."].join("\n") : "💬 За сутки в беседе никто не писал, а кто сейчас в сети, ВК не показывает." };
    }
    return { text: [`🟢 В сети: ${on.length}`, "", on.slice(0, 50).map((x) => `[id${x.id}|${x.name.replace(/[\[\]|]/g, "")}]`).join(", ")].join("\n") };
  }

  private adminTs = new Map<number, number>();
  /** Позвать только модерацию: может каждый, когда в беседе непорядок. */
  private async callAdmins(peer: number, u: number, what: string, target: number | null): Promise<View> {
    const wait = CALL_COOLDOWN_MS - (Date.now() - (this.adminTs.get(peer) ?? 0));
    if (wait > 0) throw new GameError(`Модерацию уже звали. Снова можно через ${Math.ceil(wait / 60_000)} мин.`);
    let list: VkMember[];
    try {
      list = await this.members(peer);
    } catch {
      throw new GameError("Чтобы звать модерацию, мне нужны права администратора беседы.");
    }
    const rank = new Set((await this.store.chatList(peer, "all", 0, 1000)).filter((r) => r.role > 0).map((r) => r.user_id));
    const ids = list.filter((x) => x.id > 0 && x.id !== u && !x.deact && (x.admin || rank.has(x.id)));
    if (!ids.length) throw new GameError("Звать некого: других админов и модераторов в беседе нет.");
    this.adminTs.set(peer, Date.now());
    const on = target && target > 0 && target !== u ? `\nСообщение: ${await this.c.link(target)}` : "";
    await this.c.say(peer, `🚨 ${await this.c.link(u)} зовёт модерацию${what ? `:\n${plain(what, 300)}` : "!"}${on}\n\n${ids.slice(0, 40).map((x) => `[id${x.id}|${x.name.replace(/[\[\]|]/g, "")}]`).join(" ")}`, true);
    return { text: "" };
  }
  private async callAll(peer: number, u: number, arg: string, target: number | null): Promise<View> {
    // «созыв активных текст»: только те, кто писал за неделю, кто молчит неделю или кто сейчас в сети
    const adm = arg.match(/^(?:админов|модеров|модерации|модерацию)(?=\s|$)/i);
    if (adm) return this.callAdmins(peer, u, arg.slice(adm[0].length).trim(), target);
    const pick = arg.match(/^(активных|актив|неактивных|неактив|спящих|онлайн)(?=\s|$)/i)?.[1].toLowerCase(), what = pick ? arg.slice(pick.length).trim() : arg;
    await this.c.need(peer, u, "call");
    const last = this.callTs.get(peer) ?? 0;
    if (Date.now() - last < CALL_COOLDOWN_MS) throw new GameError("Созыв - не чаще раза в 10 минут.");
    let list: VkMember[];
    try {
      list = await this.members(peer);
    } catch {
      throw new GameError("Чтобы созвать всех, мне нужны права администратора беседы.");
    }
    const quiet = new Set((await this.store.extList(peer, "quiet", 1000)).map((r) => r.user_id));
    let ids = list.filter((x) => x.id > 0 && x.id !== u && !x.deact && !quiet.has(x.id));
    if (pick === "онлайн") ids = ids.filter((x) => x.online);
    else if (pick) {
      const edge = Date.now() - 7 * 86_400_000, live = new Set((await this.store.chatList(peer, "all", 0, 1000)).filter((r) => r.last_msg_at && Date.parse(r.last_msg_at) >= edge).map((r) => r.user_id));
      ids = ids.filter((x) => live.has(x.id) === pick.startsWith("актив"));
    }
    if (!ids.length) throw new GameError("Созывать некого.");
    this.callTs.set(peer, Date.now());
    const head = `📣 ${await this.c.link(u)} созывает беседу${what ? `:\n${plain(what, 300)}` : "!"}`;
    for (let i = 0; i < ids.length; i += 40) {
      const chunk = ids.slice(i, i + 40).map((x) => `[id${x.id}|${x.name.replace(/[\[\]|]/g, "")}]`).join(" ");
      await this.c.say(peer, i === 0 ? `${head}\n\n${chunk}` : chunk, true);
    }
    return { text: "" };
  }

  // ---------- массовый кик ----------

  async massList(peer: number, kind: string, days: number): Promise<VkMember[]> {
    if (kind === "left") { // вышли сами: из беседы их не видно, но вернуться они могут, пока не исключены
      return (await this.store.extList(peer, "left_at", 200)).filter((r) => r.role < 1).slice(0, MASS_MAX)
        .map((r) => ({ id: Number(r.user_id), admin: false, join: 0, online: false, deact: false, name: "", last: "" }));
    }
    let list: VkMember[];
    try {
      list = await this.members(peer);
    } catch {
      throw new GameError("Чтобы видеть, кто в беседе, мне нужны права администратора.");
    }
    const users = list.filter((x) => x.id > 0 && !x.admin);
    if (kind === "dogs") return users.filter((x) => x.deact).slice(0, MASS_MAX);
    if (kind === "new" || kind === "inv") {
      // новички за N минут или приглашённые участником; модерацию и иммунитет не трогаем
      const inv = kind === "inv" ? new Set(await this.store.invited(peer, days)) : null;
      const edge = Date.now() - days * 60_000;
      const pick = users.filter((x) => (inv ? inv.has(x.id) : x.join > edge));
      const out: VkMember[] = [];
      for (const x of pick) {
        const p = await this.c.perms(peer, x.id);
        if (p.rank < 1 && p.immune < 1) out.push(x);
        if (out.length >= MASS_MAX) break;
      }
      return out;
    }
    const known = new Map((await this.store.chatList(peer, "all", 0, 1000)).map((r) => [r.user_id, r]));
    if (kind === "few") { // меньше N сообщений; вошедших за последние три дня не трогаем
      const fresh = Date.now() - 3 * 86_400_000;
      return users.filter((x) => (known.get(x.id)?.role ?? 0) < 1 && !(x.join && x.join > fresh) && (known.get(x.id)?.msgs ?? 0) < days).slice(0, MASS_MAX);
    }
    const edge = Date.now() - days * 86_400_000;
    return users.filter((x) => {
      const r = known.get(x.id);
      if (r && r.role >= 1) return false;
      if (x.join && x.join > edge) return false; // недавно вошёл - ещё не успел
      return !r?.last_msg_at || Date.parse(r.last_msg_at) < edge;
    }).slice(0, MASS_MAX);
  }

  async massKickAsk(peer: number, u: number, kind: "dogs" | "silent" | "new" | "inv" | "left" | "few", days: number): Promise<View> {
    const me = await this.c.need(peer, u, "masskick");
    if (!me.botAdmin) throw new GameError("Исключать я смогу, когда стану администратором беседы.");
    const list = await this.massList(peer, kind, days);
    const empty: Record<string, string> = {
      left: "🚪 Вышедших, которых ещё не исключили, нет.", few: `💬 Меньше ${days} сообщений нет ни у кого (модерацию и вошедших за три дня не считаю).`,
      dogs: "🐶 Удалённых и заблокированных страниц в беседе нет.", silent: `🤐 Нет тех, кто молчит дольше ${daysG(days)}.`,
      new: `🌱 За последние ${humanMinutes(days)} новых участников нет.`, inv: "🤝 Из приглашённых им в беседе никого нет (или меня тогда не было).",
    };
    if (!list.length) return { text: empty[kind] };
    const ask: Record<string, string> = {
      left: `🚪 Вышли сами: ${list.length}. Исключить, чтобы вернуться можно было только по приглашению?`,
      few: `💬 Меньше ${days} сообщений: ${list.length} (модерацию и вошедших за три дня не трогаю). Исключить?`,
      dogs: `🐶 Найдено удалённых и заблокированных страниц: ${list.length}. Исключить?`,
      silent: `🤐 Молчат дольше ${daysG(days)}: ${list.length} (модерацию и новичков не трогаю). Исключить?`,
      new: `🌱 Вошли за последние ${humanMinutes(days)}: ${list.length} (модерацию не трогаю). Исключить?`,
      inv: `🤝 Приглашённых ${await this.c.link(days, "ins")}: ${list.length} в беседе. Исключить?`,
    };
    return {
      text: ask[kind],
      kb: inline([[btn.cb("✅ Исключить", { a: "mk", k: kind, d: days, o: u, c: peer }, "negative"), btn.cb("❌ Отмена", { a: "mkN", o: u })]]),
    };
  }

  async massKickRun(u: number, peer: number, kind: string, days: number): Promise<View> {
    if (!isChat(peer)) throw new GameError("Это для бесед.");
    await this.c.need(peer, u, "masskick");
    const k = ["dogs", "silent", "new", "inv", "left", "few"].includes(kind) ? kind : "silent";
    const list = await this.massList(peer, k, days);
    let n = 0;
    for (const x of list) if (await this.c.kick(peer, x.id).then(() => true).catch(() => false)) n++;
    if (k === "left") for (const x of list) await this.store.memberExt(peer, x.id, { left_at: null }).catch(() => {});
    const what: Record<string, string> = { left: "вышедшие", few: `меньше ${days} сообщений`, dogs: "удалённые", silent: `молчуны ${daysN(days)}`, new: `новички за ${humanMinutes(days)}`, inv: `приглашённые id${days}` };
    this.c.log(peer, u, 0, "masskick", `${what[k]}: ${n}`);
    // в беседе видно только «бот исключил такого-то»: говорим, за что
    const why: Record<string, string> = {
      left: "вышли из беседы сами. Вернуться можно по приглашению", few: `написали меньше ${days} сообщений`, dogs: "страницы удалены или заблокированы",
      silent: `молчали дольше ${daysG(days)}`, new: `вошли за последние ${humanMinutes(days)}`, inv: k === "inv" ? `пригласил(а) ${await this.c.link(days, "nom")}` : "",
    };
    return { text: `👢 Исключено: ${n}${n < list.length ? ` из ${list.length}` : ""}${n ? `\n📝 Причина: ${why[k]}` : "\nВК не дал никого исключить: проверьте мои права администратора."}`, snack: `Исключено: ${n}` };
  }

  // ---------- напоминания ----------

  private async remindAdd(peer: number, u: number, arg: string): Promise<View> {
    const w = parseWhen(arg, Date.now());
    if (!w) throw new GameError("Например: «напомни 30м проверить босса», «напомни 2 ч рейд» или «напомни в 18:30 сбор».");
    if (w.at - Date.now() > 30 * 86_400_000) throw new GameError("Напоминаю не дальше чем на 30 дней вперёд.");
    try {
      const id = await this.store.remindAdd(peer, u, new Date(w.at), plain(w.body, 500));
      return { text: `⏰ Напомню ${msk(w.at)} по Москве: «${own(plain(w.body, 500))}».\nНомер ${id}. Список: «напоминания».` };
    } catch (e) {
      if (e instanceof DbError && e.code === "LIMIT") throw new GameError("У вас уже 20 напоминаний - удалите лишние: «-напоминание номер».");
      throw e;
    }
  }

  private async remindList(peer: number, u: number): Promise<View> {
    const list = await this.store.remindList(peer, u);
    if (!list.length) return { text: "⏰ Напоминаний нет. Добавить: «напомни 30м проверить босса»." };
    return { text: ["⏰ Ваши напоминания", "", ...list.map((r) => `${r.id}. ${msk(r.at)} - ${CAP_RE.test(r.body) ? "📦 капсула времени" : r.body}`), "", "Удалить: «-напоминание номер»."].join("\n") };
  }

  private async remindDel(peer: number, u: number, idRaw?: string): Promise<View> {
    const id = parseInt(idRaw ?? "", 10);
    if (!(id > 0)) throw new GameError("Напишите номер: «-напоминание 12».");
    try {
      await this.store.remindDel(peer, u, id);
    } catch (e) {
      if (e instanceof DbError && e.code === "NOT_FOUND") throw new GameError("Такого напоминания нет.");
      throw e;
    }
    return { text: `⏰ Напоминание ${id} удалено.` };
  }

  /** Разослать наступившие напоминания (расписание каждую минуту). */
  async remindSweep(): Promise<number> {
    const rows = await this.store.remindDue(50);
    for (const r of rows) {
      const cap = r.body.match(CAP_RE);
      const text = cap ? `📦 Капсула времени\n\n${cap[1].split("-").reverse().join(".")} ${await this.c.link(r.user_id)} оставляет послание:\n\n«${cap[2]}»` : isChat(r.peer_id) ? `⏰ ${await this.c.link(r.user_id)}, напоминание:\n${r.body}` : `⏰ Напоминание:\n${r.body}`;
      await this.c.say(r.peer_id, text, true);
    }
    return rows.length + (await this.c.extra.autonoteSweep());
  }

  // ---------- опросы ----------

  private async pollView(p: ChatPoll, note = ""): Promise<View> {
    const counts = p.options.map((_, i) => Object.values(p.votes).filter((v) => Number(v) === i).length);
    const total = counts.reduce((a, b) => a + b, 0);
    const bar = (n: number) => "▰".repeat(total ? Math.round((n / total) * 8) : 0).padEnd(8, "▱");
    const lines = p.kind === "kick"
      ? [`🗳 Голосование: ${p.question}`, "", `✅ За: ${counts[0]}   ❌ Против: ${counts[1]}`, `Нужно «За»: ${p.need}, и больше, чем «Против». Срок - 1 час.`]
      : [`📊 Опрос от ${await this.c.link(p.author, "gen")}`, "", p.question, "", ...p.options.map((o, i) => `${i + 1}. ${o}\n      ${bar(counts[i])} ${counts[i]}`), "", `Голосов: ${total}`];
    if (p.closed) lines.push("", "🔒 Голосование закрыто.");
    if (note) lines.push("", note);
    const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    const rows: Button[][] = p.closed ? [] : p.kind === "kick"
      ? [[btn.cb(`✅ За (${counts[0]})`, { a: "pv", i: p.id, v: 0 }, "positive"), btn.cb(`❌ Против (${counts[1]})`, { a: "pv", i: p.id, v: 1 }, "negative")]]
      : p.options.map((o, i) => [btn.cb(cut(`${i + 1}. ${o}`, 22), { a: "pv", i: p.id, v: i })]);
    if (!p.closed) rows.push([btn.cb("🔒 Закрыть", { a: "pc", i: p.id })]);
    return { text: lines.join("\n"), kb: rows.length ? inline(rows) : undefined, fresh: false };
  }

  async vote(u: number, peer: number, id: number, opt: number): Promise<View> {
    let p: ChatPoll;
    try {
      p = await this.store.pollVote(id, u, opt);
    } catch (e) {
      if (e instanceof DbError && (e.code === "CLOSED" || e.code === "NOT_FOUND")) {
        const old = await this.store.pollGet(id);
        return old ? { ...(await this.pollView(old)), snack: "Голосование закрыто" } : { text: "", snack: "Голосование закрыто" };
      }
      throw e;
    }
    if (p.peer_id !== peer) return { text: "", snack: "Это голосование другой беседы" };
    const voted = p.votes[String(u)] !== undefined;
    if (p.kind === "kick" && p.target) {
      const za = Object.values(p.votes).filter((v) => Number(v) === 0).length;
      const pr = Object.values(p.votes).length - za;
      if (za >= (p.need ?? 3) && za > pr) {
        const closed = (await this.store.pollClose(p.id)) ?? p;
        const kicked = await this.c.kick(peer, p.target).then(() => true).catch(() => false);
        this.c.log(peer, 0, p.target, "votekick", `за ${za}, против ${pr}`);
        const who = await this.c.link(p.target);
        return { ...(await this.pollView(closed, kicked ? `👢 Беседа решила: ${who} исключён.` : `Беседа решила исключить ${who}, но у меня нет прав администратора.`)), snack: "Решение принято" };
      }
    }
    return { ...(await this.pollView(p)), snack: voted ? "Голос учтён" : "Голос снят" };
  }

  async closePoll(u: number, peer: number, id: number): Promise<View> {
    const p = await this.store.pollGet(id);
    if (!p || p.peer_id !== peer) return { text: "", snack: "Голосование не найдено" };
    if (p.author !== u) {
      const me = await this.c.perms(peer, u);
      if (me.rank < 2) return { text: "", snack: "Закрыть может автор или модерация" };
    }
    const closed = (await this.store.pollClose(id)) ?? p;
    return { ...(await this.pollView(closed)), snack: "Закрыто" };
  }
}
