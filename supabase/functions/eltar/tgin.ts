// События Телеграма -> события ВК: дальше их ведёт тот же бот.

import type { Bot, IncomingMessage } from "./bot.ts";
import { person, type Tg } from "./tg.ts";
import type { Store } from "./store.ts";

/** Лицо бота в Телеграме: имя, текст до «Начать», строка в профиле и ссылках. Поменяли - поднять v и открыть /eltar/tg?face=1. */
export const FACE = {
  v: "1",
  name: "Хроники Эльтара",
  about: "Эль, летописец Эльтара: ведёт группы, игры и викторины. А в личке ждёт целый мир: герои, битвы и питомцы.",
  text: "Привет! Я Эль, летописец мира Эльтар.\n\n💬 В группе: правила и порядок, топы, викторины, игры и тёплые действия. Герой для этого не нужен.\n\n⚔ В личке: создайте героя, ходите в походы, бейте боссов, растите питомцев.\n\nНажмите «Начать» или добавьте меня в свою группу.",
  photo: "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/tg/bot.jpg",
};

/** Команды с косой чертой: Телеграм разрешает в них только латиницу. */
export const COMMANDS: { c: string; to: string; about: string; chat?: boolean }[] = [
  { c: "menu", to: "меню", about: "Главное меню", chat: true },
  { c: "help", to: "помощь", about: "Что умеет Эль", chat: true },
  { c: "top", to: "топ", about: "Кто сколько написал", chat: true },
  { c: "me", to: "кто я", about: "Моя карточка", chat: true },
  { c: "info", to: "что тут", about: "Всё о группе", chat: true },
  { c: "rules", to: "правила", about: "Правила группы", chat: true },
  { c: "rp", to: "рп", about: "Обнять, угостить, дать пять", chat: true },
  { c: "quiz", to: "викторина", about: "Викторина", chat: true },
  { c: "settings", to: "настройки", about: "Настройки", chat: true },
  { c: "hero", to: "герой", about: "Мой герой" },
  { c: "bonus", to: "бонус", about: "Подарок дня" },
];

const KIND: Record<string, string> = { photo: "photo", video: "video", animation: "doc", document: "doc", audio: "audio", voice: "audio_message", video_note: "video_message", sticker: "sticker", poll: "poll", story: "story" };
const kinds = (m: any) => Object.keys(KIND).filter((k) => m[k]).map((k) => ({ type: KIND[k], [KIND[k]]: {} }));

export class TgIn {
  constructor(private d: { bot: Bot; tg: Tg; store: Store; me: () => Promise<{ id: number; login: string }>; gid: () => Promise<number> }) {}

  async on(x: any): Promise<void> {
    if (x?.update_id !== undefined && !(await this.d.store.claimEvent(`tg${x.update_id}`))) return;
    if (x.message) return this.message(x.message);
    if (x.callback_query) return this.press(x.callback_query);
    if (x.my_chat_member) return this.rights(x.my_chat_member);
  }

  private chat(c: any): { tg: number; chat: boolean; name: string } {
    return { tg: Number(c.id), chat: c.type !== "private", name: String(c.title ?? "").slice(0, 200) };
  }

  /** Кто и где. Аноним и канал пишут от имени группы: кто это, не узнать. */
  private async who(from: any, chat: any): Promise<{ u: number; peer: number } | null> {
    if (!from || !chat || chat.type === "channel") return null;
    if (from.is_bot) return null;
    const p = person(from), dm = chat.type === "private", ids = await this.d.tg.in(dm ? [p] : [p, this.chat(chat)]);
    const u = ids.get(p.tg)!, peer = dm ? u : ids.get(Number(chat.id))!;
    if (!dm) await this.here(peer, u, true);
    return { u, peer };
  }

  private met = new Set<string>();
  private async here(peer: number, u: number, on: boolean): Promise<void> {
    const k = `${peer}:${u}`;
    if (on && this.met.has(k)) return;
    if (this.met.size > 20_000) this.met.clear();
    if (on) this.met.add(k); else this.met.delete(k);
    await this.d.store.tg<any>("t_seen", { p_chat: peer, p_user: u, p_in: on });
  }

  /** Упоминания - ссылками, как в ВК; своё имя - обращение к боту. */
  private async words(m: any): Promise<string> {
    let s = String(m.text ?? m.caption ?? "");
    const me = await this.d.me(), gid = await this.d.gid();
    for (const e of [...(m.entities ?? m.caption_entities ?? [])].sort((a: any, b: any) => b.offset - a.offset)) {
      const part = s.slice(e.offset, e.offset + e.length);
      let to: string | null = null;
      if (e.type === "text_mention" && e.user && !e.user.is_bot) {
        const p = person(e.user);
        to = `[id${(await this.d.tg.in([p])).get(p.tg)}|${part.replace(/[\[\]|]/g, "")}]`;
      } else if (e.type === "mention") {
        if (part.slice(1).toLowerCase() === me.login.toLowerCase()) to = `[club${gid}|${part}]`;
        else {
          const id = await this.d.store.tg<any>("t_find", { p_login: part.slice(1) });
          if (id) to = `[id${Number(id)}|${part}]`;
        }
      } else if (e.type === "text_link" && e.url) to = `${part} ${e.url}`; // спрятанную ссылку антиссылки тоже должны видеть
      if (to) s = s.slice(0, e.offset) + to + s.slice(e.offset + e.length);
    }
    return s;
  }

  private async author(x: any): Promise<number> {
    if (!x) return 0;
    if (Number(x.id) === (await this.d.me()).id) return -(await this.d.gid());
    if (x.is_bot) return 0;
    const p = person(x);
    return (await this.d.tg.in([p])).get(p.tg)!;
  }

  private async message(m: any): Promise<void> {
    if (m.migrate_to_chat_id) return this.d.tg.moved(Number(m.chat.id), Number(m.migrate_to_chat_id));
    if (m.migrate_from_chat_id) return;
    const w = await this.who(m.from, m.chat);
    if (!w) return;
    const { u, peer } = w, base: IncomingMessage = { from_id: u, peer_id: peer, conversation_message_id: Number(m.message_id), text: "" }, bot = this.d.bot, gid = await this.d.gid();
    if (m.group_chat_created || m.supergroup_chat_created) return bot.onMessage({ ...base, action: { type: "chat_invite_user", member_id: -gid } });
    if (m.new_chat_members) {
      for (const x of m.new_chat_members) {
        const id = await this.author(x);
        if (!id) continue;
        if (id > 0) await this.here(peer, id, true);
        await bot.onMessage({ ...base, action: { type: id === u ? "chat_invite_user_by_link" : "chat_invite_user", member_id: id } });
      }
      return;
    }
    if (m.left_chat_member) {
      const id = await this.author(m.left_chat_member);
      if (id > 0) {
        await this.here(peer, id, false);
        await bot.onMessage({ ...base, action: { type: "chat_kick_user", member_id: id } });
      }
      return;
    }
    if (m.new_chat_title) return bot.onMessage({ ...base, action: { type: "chat_title_update" } });
    const attachments = kinds(m);
    if (!m.text && !m.caption && !attachments.length) return; // прочие служебные записи

    let text = await this.words(m);
    const cmd = text.match(/^\/([a-z0-9_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i);
    if (cmd) {
      if (cmd[2] && cmd[2].toLowerCase() !== (await this.d.me()).login.toLowerCase()) return; // команда другому боту
      const name = cmd[1].toLowerCase(), rest = (cmd[3] ?? "").trim();
      if (name === "start") {
        if (peer !== u) return; // бота добавили по ссылке: об этом придёт своё событие
        return bot.onMessage({ ...base, text: "начать", ...(/^[\w-]{1,64}$/.test(rest) ? { ref: rest } : {}) });
      }
      const k = COMMANDS.find((x) => x.c === name);
      if (k) text = `${peer === u ? "" : "/"}${k.to}${rest ? ` ${rest}` : ""}`;
    } else if (peer === u && text && text.length <= 40) {
      // нижняя кнопка приходит простым текстом: узнаём её по подписи
      const p = await this.d.store.tg<any>("t_key", { p_id: u, p_label: text }) as string | null;
      if (p) return bot.onEvent({ user_id: u, peer_id: peer, event_id: `kb${m.message_id}`, payload: p });
    }
    const r = m.reply_to_message, topic = r?.forum_topic_created, from = r && !topic ? await this.author(r.from) : 0;
    const origin = m.forward_origin?.type === "user" ? await this.author(m.forward_origin.sender_user) : 0;
    await bot.onMessage({
      ...base, text, attachments,
      ...(from ? { reply_message: { from_id: from, conversation_message_id: Number(r.message_id), text: String(r.text ?? r.caption ?? ""), attachments: kinds(r) } } : {}),
      ...(origin ? { fwd_messages: [{ from_id: origin, text, attachments }] } : {}),
    });
  }

  private async press(q: any): Promise<void> {
    const w = q.message ? await this.who(q.from, q.message.chat) : null, payload = w && q.data ? await this.d.tg.payload(String(q.data)) : null;
    if (!w) return;
    await this.d.bot.onEvent({ user_id: w.u, peer_id: w.peer, event_id: String(q.id), payload: payload ?? "{}", conversation_message_id: Number(q.message.message_id) });
  }

  /** Боту дали или забрали права: ВК о таком не сообщает, а здесь узнаём сразу. */
  private async rights(x: any): Promise<void> {
    if (x.chat?.type === "private" || x.chat?.type === "channel") return;
    const was = x.old_chat_member?.status, now = x.new_chat_member?.status;
    if (was === now || (was !== "administrator" && now !== "administrator") || now === "left" || now === "kicked") return;
    const peer = (await this.d.tg.in([this.chat(x.chat)])).get(Number(x.chat.id))!;
    await this.d.bot.chat.refreshAdmins(peer);
  }
}
