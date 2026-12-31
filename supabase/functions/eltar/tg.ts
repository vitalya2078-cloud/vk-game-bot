// Зеркало в Телеграме: тот же бот говорит словами ВК, а здесь они переводятся в Bot API (core.telegram.org/bots/api).
// Tg - перевод вызовов, Net - кому какая сеть: по номеру получателя. Приём событий - tgin.ts.

import { MEDIA_BASE } from "./media.ts";
import { type Case, decline } from "./callname.ts";
import { CHAT_PEER, isTg, isTgChat, isTgUser } from "./peers.ts";
import { type Mark, rich } from "./rich.ts";
import type { Store } from "./store.ts";
import { type Keyboard, type VkApi, VkError } from "./vk.ts";

type P = Record<string, unknown>;
export interface TgUser { id: number; tg: number; name: string; login: string | null }
/** Запрос к Телеграму; files - картинки, которые уходят вместе с ним. */
export type TgCall = (method: string, params: P, files?: Record<string, Uint8Array>) => Promise<any>;

export class TgError extends Error {
  constructor(public code: number, message: string, public after = 0, public moved = 0) { super(`TG ${code}: ${message}`); }
}

/** Настоящий клиент. Ключ стоит в адресе, поэтому ни адрес, ни ошибку fetch наружу не отдаём. */
export function tgCall(token: string, base = "https://api.telegram.org"): TgCall {
  return async (method, params, files) => {
    for (let i = 0; ; i++) {
      let r: any;
      try {
        const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null));
        let body: BodyInit, headers: Record<string, string> = {};
        if (files) {
          const f = new FormData();
          for (const [k, v] of Object.entries(clean)) f.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
          for (const [k, v] of Object.entries(files)) f.set(k, new Blob([v as BlobPart], { type: "image/jpeg" }), `${k}.jpg`);
          body = f;
        } else [body, headers] = [JSON.stringify(clean), { "content-type": "application/json" }];
        r = await (await fetch(`${base}/bot${token}/${method}`, { method: "POST", body, headers, signal: AbortSignal.timeout(20_000) })).json();
      } catch (e) {
        throw new TgError(0, `нет связи (${(e as Error).name})`);
      }
      if (r?.ok) return r.result;
      const e = new TgError(Number(r?.error_code ?? 0), String(r?.description ?? "без описания"), Number(r?.parameters?.retry_after ?? 0), Number(r?.parameters?.migrate_to_chat_id ?? 0));
      // просят подождать пару секунд - ждём; дольше - пусть решает бот
      if (e.code !== 429 || e.after > 3 || i >= 2) throw e;
      await new Promise((ok) => setTimeout(ok, e.after * 1000 + 100));
    }
  };
}

/** Ошибка Телеграма словами ВК: бот знает, что делать с кодами 9, 901, 917, 15. */
export function vkError(e: unknown): VkError {
  if (e instanceof VkError) return e;
  const x = e instanceof TgError ? e : new TgError(0, String((e as Error)?.message ?? e)), s = x.message;
  const code = x.code === 429 ? 9 : x.code === 403 || /chat not found|user is deactivated|PEER_ID_INVALID/i.test(s) ? 901
    : /not enough rights|administrator|CHAT_ADMIN_REQUIRED/i.test(s) ? 15 : x.code === 0 ? 10 : 100;
  return new VkError(code, s);
}

// ---------- текст ----------

export interface Ent { type: string; offset: number; length: number; url?: string }
const MARKUP = /\[((?:id|club|public)\d+|https?:\/\/[^\]|\s]+)\|([^\]\n]+)\]/g;
const SELF = /(?:https?:\/\/)?vk\.me\/(?:club\d+|eltarhroniks)(?:\?ref=([\w-]+))?/g;

/** Слова ВК, которым здесь не место. Чужие страницы и группы ВК в текстах остаются как есть. */
const WORDS: [RegExp, string][] = [
  [/личные сообщения сообщества/g, "личку бота"], [/сообщениях сообщества|личке сообщества/g, "личке бота"], [/([Лл])ичка сообщества/g, "$1ичка бота"],
  [/([Нн])апишите сообществу/g, "$1апишите боту"], [/админ(ам|ы|ов|ами)? ВК(?![а-яё])/g, "админ$1 группы"], [/ВК (?=не |просит|разреша|прячет|показыва|отда|пуска)/g, "Телеграм "], [/, ВК(?=[.,])/g, ", Телеграм"],
];

/** Замена куска текста: оформление вокруг едет вместе с ним. */
function swap(t: { text: string; ents: Ent[] }, at: number, len: number, to: string): void {
  const d = to.length - len;
  t.text = t.text.slice(0, at) + to + t.text.slice(at + len);
  for (const e of t.ents) {
    if (e.offset >= at + len) e.offset += d;
    else if (e.offset + e.length > at) e.length = Math.max(0, e.length + d);
  }
}

/** Ссылка на бота ВК - на бота здесь; «поделиться» - тоже местное. */
export function tgUrl(url: string, bot: string): string {
  const share = url.match(/^https:\/\/vk\.(?:com|ru)\/share\.php\?url=(.+)$/);
  if (share) return `https://t.me/share/url?url=${encodeURIComponent(tgUrl(decodeURIComponent(share[1]), bot))}`;
  if (/^https:\/\/vk\.(?:com|ru)\/app\d+_-\d+/.test(url)) return `https://t.me/${bot}?startgroup=1`;
  return url.replace(SELF, (_, ref) => `https://t.me/${bot}${ref ? `?start=${String(ref).slice(0, 64)}` : ""}`);
}

// ---------- клавиатуры ----------

const STYLE: Record<string, string> = { primary: "primary", positive: "success", negative: "danger" };
const bytes = (s: string) => new TextEncoder().encode(s).length;
async function hash(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).slice(0, 18);
  return `#${btoa(String.fromCharCode(...h)).replace(/\+/g, "-").replace(/\//g, "_")}`;
}

const parse = <T>(x: unknown): T | null => {
  if (typeof x !== "string") return (x ?? null) as T | null;
  try { return JSON.parse(x) as T; } catch { return null; }
};
const key = (id: number, m: number) => `${id}:${m}`;

export class Tg {
  constructor(private api: TgCall, private store: Store, private me: () => Promise<{ id: number; login: string }>, private gid: () => Promise<number>) {}

  // ---------- номера ----------

  private byId = new Map<number, TgUser>();
  private byTg = new Map<number, number>();

  /** Номер Телеграма -> внутренний; имя запоминаем. */
  async in(list: { tg: number; chat?: boolean; name?: string; login?: string }[]): Promise<Map<number, number>> {
    const need = list.filter((x) => { const id = this.byTg.get(x.tg), k = id && this.byId.get(id); return !k || (x.name && (k.name !== x.name || (k.login ?? "") !== (x.login ?? ""))); });
    if (need.length) {
      const uniq = [...new Map(need.map((x) => [x.tg, x])).values()];
      for (const r of (await this.store.tg<any>("t_in", { p_list: uniq })) as { tg: number; id: number }[]) {
        const x = uniq.find((u) => u.tg === Number(r.tg))!;
        if (this.byId.size > 5000) { this.byId.clear(); this.byTg.clear(); }
        this.byTg.set(x.tg, Number(r.id));
        if (x.name) this.byId.set(Number(r.id), { id: Number(r.id), tg: x.tg, name: x.name, login: x.login ?? null });
      }
    }
    return new Map(list.map((x) => [x.tg, this.byTg.get(x.tg)!]));
  }

  async users(ids: number[]): Promise<Map<number, TgUser>> {
    const need = [...new Set(ids)].filter((i) => isTg(i) && !this.byId.has(i));
    if (need.length) for (const r of (await this.store.tg<any>("t_out", { p_ids: need })) as TgUser[]) this.byId.set(Number(r.id), { ...r, id: Number(r.id), tg: Number(r.tg) });
    return new Map(ids.flatMap((i) => (this.byId.has(i) ? [[i, this.byId.get(i)!] as const] : [])));
  }

  private async tgId(id: number): Promise<number> {
    const x = (await this.users([id])).get(id);
    if (!x) throw new VkError(901, `нет такого получателя: ${id}`);
    return x.tg;
  }

  /** Группа переехала в супергруппу. */
  async moved(from: number, to: number): Promise<void> {
    await this.store.tg<any>("t_move", { p_from: from, p_to: to });
    this.byId.clear(); this.byTg.clear();
  }

  // ---------- текст ----------

  /** Текст и оформление ВК -> текст и entities. quiet - имена без уведомления людям. */
  async text(message: unknown, format: unknown, quiet: boolean): Promise<{ text: string; ents: Ent[] }> {
    let src = String(message ?? ""), items = parse<{ items?: Mark[] }>(format)?.items;
    if (!items) {
      const r = rich(src, false);
      if (r.format_data) [src, items] = [r.message ?? src, r.format_data.items];
    }
    const t = { text: src, ents: (items ?? []).map((m): Ent => (m.type === "url" ? { type: "text_link", offset: m.offset, length: m.length, url: m.url } : { type: m.type, offset: m.offset, length: m.length })) };
    for (let m; (m = [...t.text.matchAll(MARKUP)][0]);) { // разметка, которую бот оставил как есть
      swap(t, m.index!, m[0].length, m[2]);
      t.ents.push({ type: "text_link", offset: m.index!, length: m[2].length, url: m[1].startsWith("http") ? m[1] : `https://vk.ru/${m[1]}` });
    }
    for (const [re, to] of WORDS) for (const m of [...t.text.matchAll(re)].reverse()) swap(t, m.index!, m[0].length, to.replace("$1", m[1] ?? ""));
    const bot = (await this.me()).login;
    for (const m of [...t.text.matchAll(SELF)].reverse()) swap(t, m.index!, m[0].length, tgUrl(m[0], bot).replace(/^https:\/\//, m[0].startsWith("http") ? "https://" : ""));
    const who = (u?: string) => Number(u?.match(/^https:\/\/vk\.(?:ru|com)\/id(\d+)$/)?.[1] ?? 0);
    const known = await this.users(t.ents.map((e) => who(e.url)).filter(isTgUser)), gid = await this.gid();
    t.ents = t.ents.flatMap((e): Ent[] => {
      if (e.length <= 0) return [];
      if (e.type !== "text_link") return [e];
      const id = who(e.url), x = known.get(id);
      if (x) return !quiet ? [{ ...e, url: `tg://user?id=${x.tg}` }] : x.login ? [{ ...e, url: `https://t.me/${x.login}` }] : [];
      if (isTgUser(id)) return [];
      if (e.url === `https://vk.ru/club${gid}`) return [{ ...e, url: `https://t.me/${bot}` }];
      return [{ ...e, url: tgUrl(e.url!, bot) }];
    }).sort((a, b) => a.offset - b.offset || b.length - a.length).slice(0, 100);
    return t;
  }

  // ---------- кнопки ----------

  private async data(payload: string, long: Map<string, string>): Promise<string> {
    if (bytes(payload) <= 64 && !payload.startsWith("#")) return payload;
    const k = await hash(payload);
    long.set(k, payload);
    return k;
  }
  /** Что было в кнопке: короткое лежит в ней самой, длинное - в базе. */
  async payload(data: string): Promise<string | null> {
    return data.startsWith("#") ? (await this.store.tg<any>("t_btn_get", { p_k: data })) as string | null : data;
  }

  private async keyboard(peer: number, kb: unknown): Promise<P | undefined> {
    const k = parse<Keyboard>(kb);
    if (!k) return undefined;
    const bot = (await this.me()).login;
    if (!k.inline) {
      // нижние кнопки: в группе каждое нажатие - сообщение на глазах у всех, поэтому они только в личке
      if (isTgChat(peer)) return undefined;
      const rows = k.buttons.filter((r) => r.length), map: Record<string, string> = {};
      for (const b of rows.flat()) if (b.action.payload) map[String(b.action.label)] = String(b.action.payload);
      await this.store.tg<any>("t_kb", { p_id: peer, p_kb: rows.length ? map : null });
      if (!rows.length) return { remove_keyboard: true };
      return { keyboard: rows.map((r) => r.map((b) => ({ text: String(b.action.label), ...(STYLE[b.color ?? ""] ? { style: STYLE[b.color!] } : {}) }))), resize_keyboard: true, is_persistent: true };
    }
    const long = new Map<string, string>(), rows: P[][] = [];
    for (const r of k.buttons) {
      const row: P[] = [];
      for (const b of r) {
        const a = b.action as { type: string; label: string; payload?: string; link?: string }, style = STYLE[b.color ?? ""];
        if (a.type === "open_link") row.push({ text: a.label, url: tgUrl(String(a.link), bot) });
        else if (a.payload && a.type !== "open_app") row.push({ text: a.label, callback_data: await this.data(a.payload, long), ...(style ? { style } : {}) });
      }
      if (row.length) rows.push(row);
    }
    if (long.size) await this.store.tg<any>("t_btn_put", { p_list: [...long].map(([k, p]) => ({ k, p })) });
    return { inline_keyboard: rows };
  }

  // ---------- картинки ----------

  /** Нарисованные картинки ждут отправки в памяти; после первой Телеграм помнит их сам. */
  private pics = new Map<string, Uint8Array | string>();
  private n = 0;
  photo(jpg: Uint8Array): string {
    if (this.pics.size > 30) this.pics.delete(this.pics.keys().next().value!);
    const k = `tgpic${++this.n}`;
    this.pics.set(k, jpg);
    return k;
  }
  private media: Map<string, string> | null = null;
  /** Вложение ВК: своя картинка, картинка бота из хранилища или ничего (чужое фото ВК здесь не показать). */
  private async picture(a: unknown): Promise<{ k: string; bytes?: Uint8Array; ref?: string } | null> {
    const s = String(a ?? "").split(",")[0];
    if (!s) return null;
    const own = this.pics.get(s);
    if (own) return typeof own === "string" ? { k: s, ref: own } : { k: s, bytes: own };
    this.media ??= new Map(Object.entries(await this.store.mediaList()).map(([k, m]) => [m.p, k]));
    const m = this.media.get(s.match(/^photo(-?\d+_\d+)/)?.[1] ?? "");
    return m ? { k: s, ref: `${MEDIA_BASE}/${m}.jpg` } : null;
  }

  // ---------- вызовы ----------

  /** Сообщение переслали заново под другим номером: правки по старому номеру идут туда же. */
  private now = new Map<string, number>();

  private async send(peer: number, p: P): Promise<number> {
    if (p.sticker_id) throw new VkError(100, "стикеров ВК в Телеграме нет");
    if (p.template) throw new VkError(911, "каруселей в Телеграме нет");
    const chat = await this.tgId(peer), fwd = parse<{ peer_id?: number; conversation_message_ids?: number[]; is_reply?: boolean }>(p.forward);
    if (fwd && !fwd.is_reply && isTg(Number(fwd.peer_id))) {
      const from = await this.tgId(Number(fwd.peer_id));
      await this.api("forwardMessages", { chat_id: chat, from_chat_id: from, message_ids: fwd.conversation_message_ids }).catch((e) => console.error("tg forward", (e as Error).message));
    }
    const t = await this.text(p.message, p.format_data, isTgChat(peer) && Number(p.disable_mentions) === 1), pic = await this.picture(p.attachment);
    const reply = fwd?.is_reply && Number(fwd.peer_id) === peer ? { message_id: fwd.conversation_message_ids![0], allow_sending_without_reply: true } : undefined;
    const common = { chat_id: chat, reply_markup: await this.keyboard(peer, p.keyboard), reply_parameters: reply };
    const text = () => this.api("sendMessage", { ...common, text: t.text, entities: t.ents, link_preview_options: pic?.ref?.startsWith("http") ? { url: pic.ref, prefer_large_media: true, show_above_text: true } : { is_disabled: true } });
    const shot = (extra: P) => this.shot(pic!, (photo, files) => this.api("sendPhoto", { ...extra, photo }, files));
    let r: any;
    if (!pic) r = await text();
    else if (t.text.length <= 1024) r = await shot({ ...common, caption: t.text, caption_entities: t.ents });
    else {
      // под картинкой помещается 1024 знака: длинный текст идёт следом, а картинка из хранилища - прямо над ним
      if (!pic.ref?.startsWith("http")) await shot({ chat_id: chat, disable_notification: true });
      r = await text();
    }
    return Number(r.message_id);
  }

  private async shot(pic: { k: string; bytes?: Uint8Array; ref?: string }, go: (photo: string, files?: Record<string, Uint8Array>) => Promise<any>): Promise<any> {
    const r = pic.bytes ? await go("attach://pic", { pic: pic.bytes }) : await go(pic.ref!);
    const id = r?.photo?.at?.(-1)?.file_id;
    if (pic.bytes && id) this.pics.set(pic.k, id);
    return r;
  }

  private async edit(peer: number, p: P): Promise<number> {
    const chat = await this.tgId(peer), old = Number(p.conversation_message_id ?? p.cmid), id = this.now.get(key(peer, old)) ?? old;
    const t = await this.text(p.message, p.format_data, isTgChat(peer)), pic = await this.picture(p.attachment), kb = parse<Keyboard>(p.keyboard);
    const at = { chat_id: chat, message_id: id, reply_markup: kb?.inline ? await this.keyboard(peer, kb) : undefined };
    try {
      if (pic && t.text.length <= 1024) {
        await this.shot(pic, (media, files) => this.api("editMessageMedia", { ...at, media: { type: "photo", media, caption: t.text, caption_entities: t.ents } }, files));
      } else {
        await this.api("editMessageText", { ...at, text: t.text, entities: t.ents, link_preview_options: pic?.ref?.startsWith("http") ? { url: pic.ref, prefer_large_media: true, show_above_text: true } : { is_disabled: true } });
      }
      return 1;
    } catch (e) {
      if (/message is not modified/i.test(String((e as Error).message))) return 1;
      // под прежней картинкой текст не поменять на обычный: присылаем экран заново, старый убираем
      if (!/there is no text in the message/i.test(String((e as Error).message))) throw e;
      const fresh = await this.send(peer, { ...p, forward: undefined, disable_mentions: 1 });
      if (this.now.size > 1000) this.now.clear();
      this.now.set(key(peer, old), fresh);
      await this.api("deleteMessage", { chat_id: chat, message_id: id }).catch(() => {});
      return 1;
    }
  }

  private async members(peer: number): Promise<unknown> {
    const chat = await this.tgId(peer), me = await this.me(), gid = await this.gid();
    let admins: any[];
    try {
      admins = await this.api("getChatAdministrators", { chat_id: chat });
    } catch (e) {
      const x = vkError(e);
      throw x.code === 9 || x.code === 10 ? x : new VkError(917, "You don't have access to this chat");
    }
    // в Телеграме список админов видят все, а боту для работы нужны права
    if (!admins.some((a) => Number(a.user?.id) === me.id)) throw new VkError(917, "You don't have access to this chat");
    const people = admins.filter((a) => !a.user.is_bot);
    const ids = await this.in(people.map((a) => person(a.user)));
    const top = people.map((a) => ({ member_id: ids.get(Number(a.user.id))!, is_admin: true, ...(a.status === "creator" ? { is_owner: true } : {}) }));
    const seen = new Set(top.map((x) => x.member_id)), rest = ((await this.store.tg<any>("t_members", { p_chat: peer })) as { id: number; at: number }[]).filter((x) => !seen.has(Number(x.id)));
    const names = await this.users([...seen, ...rest.map((x) => Number(x.id))]);
    return {
      items: [...top, { member_id: -gid, is_admin: true }, ...rest.map((x) => ({ member_id: Number(x.id), join_date: Number(x.at) }))],
      profiles: [...names.values()].map((x) => ({ id: x.id, first_name: x.name, last_name: "" })),
    };
  }

  /** Вызов ВК для человека или группы Телеграма. */
  async call(method: string, p: P): Promise<unknown> {
    const peer = Number(p.peer_id ?? (p.chat_id !== undefined ? Number(p.chat_id) + CHAT_PEER : 0));
    try {
      return await this.run(method, p, peer);
    } catch (e) {
      if (e instanceof TgError && e.moved) {
        await this.moved(await this.tgId(peer), e.moved);
        return await this.run(method, p, peer).catch((x) => { throw vkError(x); });
      }
      throw vkError(e);
    }
  }

  private async run(method: string, p: P, peer: number): Promise<unknown> {
    const ids = (x: unknown) => String(x ?? "").split(",").map(Number).filter((n) => n > 0);
    switch (method) {
      case "messages.send": return await this.send(peer, p);
      case "messages.edit": return await this.edit(peer, p);
      case "messages.delete": {
        const l = ids(p.cmids ?? p.conversation_message_ids).map((i) => this.now.get(key(peer, i)) ?? i);
        for (let i = 0; i < l.length; i += 100) await this.api("deleteMessages", { chat_id: await this.tgId(peer), message_ids: l.slice(i, i + 100) });
        return l.map((i) => ({ conversation_message_id: i, response: 1 }));
      }
      case "messages.sendMessageEventAnswer": {
        const d = parse<{ type?: string; text?: string }>(p.event_data), text = d?.type === "show_snackbar" ? (await this.text(d.text, undefined, true)).text : undefined, id = String(p.event_id ?? "");
        // нижние кнопки - обычные сообщения, всплывашки у них нет
        if (id.startsWith("kb")) return text ? await this.send(peer, { message: text }) : 1;
        await this.api("answerCallbackQuery", { callback_query_id: id, text });
        return 1;
      }
      case "messages.setActivity": await this.api("sendChatAction", { chat_id: await this.tgId(peer), action: "typing" }); return 1;
      case "messages.getConversationMembers": return await this.members(peer);
      case "messages.getInviteLink": {
        const chat = await this.tgId(peer), link = Number(p.reset) ? null : (await this.api("getChat", { chat_id: chat }))?.invite_link;
        return { link: link ?? await this.api("exportChatInviteLink", { chat_id: chat }) };
      }
      case "messages.removeChatUser": {
        const who = Number(p.member_id ?? p.user_id), chat = await this.tgId(peer);
        if (who < 0) { await this.api("leaveChat", { chat_id: chat }); return 1; }
        // исключить, но не закрыть вход: бан бот ведёт сам
        const user = await this.tgId(who);
        await this.api("banChatMember", { chat_id: chat, user_id: user });
        await this.api("unbanChatMember", { chat_id: chat, user_id: user, only_if_banned: true }).catch((e) => console.error("tg unban", (e as Error).message));
        await this.store.tg<any>("t_seen", { p_chat: peer, p_user: who, p_in: false });
        return 1;
      }
      case "messages.pin": await this.api("pinChatMessage", { chat_id: await this.tgId(peer), message_id: Number(p.conversation_message_id), disable_notification: true }); return 1;
      case "messages.unpin": await this.api("unpinChatMessage", { chat_id: await this.tgId(peer) }); return 1;
      case "messages.editChat": await this.api("setChatTitle", { chat_id: await this.tgId(peer), title: String(p.title) }); return 1;
      // прошлых сообщений Телеграм ботам не отдаёт
      case "messages.getHistory": case "messages.getByConversationMessageId": return { items: [], profiles: [], count: 0 };
      default: throw new VkError(3, `в Телеграме нет ${method}`);
    }
  }

  async titles(ids: number[]): Promise<unknown[]> {
    return [...(await this.users(ids)).values()].map((x) => ({ peer: { id: x.id }, chat_settings: { title: x.name } }));
  }
  async names(ids: number[], c: Case): Promise<unknown[]> {
    return [...(await this.users(ids)).values()].map((x) => ({ id: x.id, first_name: decline(x.name, c), last_name: "" }));
  }
}

/** Имя человека без скобок и невидимых знаков: они ломают ссылки. */
export function person(u: { id: number; first_name?: string; last_name?: string; username?: string }): { tg: number; name: string; login?: string } {
  const name = String(u.first_name ?? "").replace(/[\[\]|\n\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return { tg: Number(u.id), name: name || (u.username ?? "Странник"), ...(u.username ? { login: u.username } : {}) };
}

// ---------- две сети ----------

const TG_LINK = /\[id(19\d{8})\|([^\]\n]+)\]/g;
/** В ВК людей Телеграма зовём просто по имени: страницы с таким номером там нет или она чужая. */
export function vkClean(p: P): P {
  let message = p.message, f = parse<{ version: number; items: Mark[] }>(p.format_data);
  if (typeof message === "string" && message.includes("[id19")) message = message.replace(TG_LINK, (s, id, n) => (isTgUser(Number(id)) ? n : s));
  if (f?.items.some((x) => x.url && isTgUser(Number(x.url.match(/\/id(\d+)$/)?.[1])))) {
    f = { ...f, items: f.items.filter((x) => !x.url || !isTgUser(Number(x.url.match(/\/id(\d+)$/)?.[1]))) };
    return { ...p, message, format_data: f.items.length ? f : undefined };
  }
  return message === p.message ? p : { ...p, message };
}

/** Один бот на две сети: кому письмо, та сеть и отвечает. Без Телеграма бот работает с ВК напрямую, как раньше. */
export class Net implements VkApi {
  readonly pack: boolean;
  constructor(private vk: VkApi, readonly tg: Tg) { this.pack = !!vk.pack; }
  other = (peer: number): boolean => isTg(peer);
  clean = vkClean;
  photo = (peer: number, jpg: Uint8Array): string | null => (isTg(peer) ? this.tg.photo(jpg) : null);

  async call<T = any>(method: string, p: P): Promise<T> {
    const list = (x: unknown) => String(x ?? "").split(",").filter(Boolean);
    if (method === "users.get") {
      const all = list(p.user_ids), tg = all.map(Number).filter(isTgUser), vk = all.filter((x) => !isTgUser(Number(x)));
      if (!tg.length) return this.vk.call<T>(method, p);
      const [a, b] = await Promise.all([this.tg.names(tg, String(p.name_case ?? "nom") as Case), vk.length ? this.vk.call<unknown[]>(method, { ...p, user_ids: vk.join(",") }) : []]);
      return [...a, ...b] as T;
    }
    if (p.peer_ids !== undefined) {
      const all = list(p.peer_ids).map(Number), tg = all.filter(isTg), vk = all.filter((x) => !isTg(x));
      if (method === "messages.getConversationsById" && tg.length) {
        const [a, b] = await Promise.all([this.tg.titles(tg), vk.length ? this.vk.call<{ items?: unknown[] }>(method, { ...p, peer_ids: vk.join(",") }) : { items: [] }]);
        return { items: [...a, ...(b.items ?? [])] } as T;
      }
      if (!tg.length) return this.vk.call<T>(method, vkClean(p));
      const out: unknown[] = vk.length ? await this.vk.call<unknown[]>(method, { ...vkClean(p), peer_ids: vk.join(",") }) : [];
      // Телеграм просит не больше 30 сообщений в секунду на всех
      for (const [i, peer_id] of tg.entries()) {
        if (i && i % 25 === 0) await new Promise((r) => setTimeout(r, 1000));
        const { peer_ids: _, ...one } = p;
        out.push(await this.tg.call(method, { ...one, peer_id }).then((id) => ({ peer_id, message_id: id, conversation_message_id: id }),
          (e: VkError) => { if (all.length === 1) throw e; return { peer_id, message_id: 0, error: { code: e.code, description: e.message } }; }));
      }
      return out as T;
    }
    const peer = Number(p.peer_id ?? (p.chat_id !== undefined ? Number(p.chat_id) + CHAT_PEER : 0));
    if (isTg(peer)) return await this.tg.call(method, p) as T;
    return this.vk.call<T>(method, vkClean(p));
  }
}

/** ВК для мира Телеграма: людей ВК здесь нет, поэтому наружу можно только спросить номер сообщества (он стоит в ссылках на бота). */
export class NoVk implements VkApi {
  constructor(private vk: VkApi) {}
  call<T = any>(method: string, p: P): Promise<T> {
    return method === "groups.getById" ? this.vk.call<T>(method, p) : Promise.reject(new VkError(100, `${method}: в Телеграме этого нет`));
  }
}
