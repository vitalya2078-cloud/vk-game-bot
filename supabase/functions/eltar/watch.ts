// Чего у нас нет: до назначенного часа в фоне смотрим, на какие команды в беседах отвечают другие боты, потом владельцу приходит список.
// Идёт из общего расписания и ответы беседам не задерживает. Имён, номеров страниц и бесед не храним.
import type { View } from "./bot.ts";
import { rpFind } from "./rp.ts";
import { CMDS } from "./spravka.ts";
import type { Store } from "./store.ts";

export const WATCH = { until: Date.parse("2026-12-30T19:00:00+03:00"), keep: 10 * 86_400_000, back: 200, step: 100, gap: 3, calls: 8, secs: 30 };
export interface Seen { bot: number; cmd: string; n: number; ok: number; reply: string; btn: string }
export interface Msg {
  conversation_message_id: number; from_id: number; date?: number; text?: string; action?: unknown;
  reply_message?: { conversation_message_id?: number; from_id: number; text?: string };
  keyboard?: { buttons?: { action?: { label?: string } }[][] };
}
interface State { at: Record<string, number>; sent?: 1; clean?: 1 }

/** Строки анкет с личным: оставляем только название. */
const PRIVATE = /^([^\n:]{0,12}(?:имя|фамилия|ник|регистрация[^\n:]*|пол|город|страна|возраст|день рождения|дата рождения|др|о себе|описание|первое появление|последн[^\n:]*|статус|телефон|профиль)):[^\n]*/gimu;
/** Подсказки и зачёт ответов чужой викторины: это не команда. */
const QUIZ = /подсказка:|правильн\S* ответ|следующий вопрос/i;

/** Убрать всё, по чему можно узнать человека. */
export function plain(s: string, names: Set<string> = new Set()): string {
  return s.replace(/\[(?:id|club|public)\d+\|[^\]]*\]|\[(?:https?:\/\/)?(?:m\.)?vk\.(?:com|ru)\/[^|\]\s]*\|[^\]]*\]/g, "@имя").replace(PRIVATE, "$1: …").replace(/(?:https?:\/\/|www\.)\S+|\b(?:vk|t)\.(?:com|ru|me|cc)\/\S+/gi, "(ссылка)").replace(/[@*][a-z][\w.]{2,}/gi, "@имя")
    .replace(/\+?\d[\d\s()-]{8,}\d/g, "№").replace(/\d{6,}/g, "№").replace(/\p{L}[\p{L}'’-]*/gu, (w) => names.has(w.toLowerCase()) ? "@имя" : w)
    .replace(/@имя(?:\s+@имя)+/g, "@имя").replace(/[^\S\n]+/g, " ").trim();
}
/** Команда без обращения и чисел: по ней складываем одинаковые. */
export function keyOf(text: string, names?: Set<string>): string {
  const s = plain(text.split("\n")[0], names).toLowerCase().replace(/ё/g, "е").replace(/@имя|\(ссылка\)|№/g, " ")
    .replace(/^\s*(?:(?:ирис|iris|кай|kai|бот|леся|сглыпа|эль|летописец)(?:[\s,!.:]+|$)|[\/!.]+(?=\p{L}))/u, "").replace(/\d+/g, "N").replace(/[^\p{L}N+\-?!18 ]+/gu, " ").replace(/\s+/g, " ").trim();
  return s.split(" ").slice(0, 5).join(" ").slice(0, 60);
}
/** Ответы чужих ботов из куска переписки и то, на что они ответили. */
export function pairs(l: Msg[], gid: number, names?: Set<string>, after = 0): Seen[] {
  const m = [...l].sort((a, b) => a.conversation_message_id - b.conversation_message_id), by = new Map(m.map((x) => [x.conversation_message_id, x])), out = new Map<string, Seen>();
  for (const [i, x] of m.entries()) {
    if (x.conversation_message_id <= after || x.from_id >= 0 || x.from_id === -gid || x.action) continue;
    const r = x.reply_message;
    // ответ без пересылки: ближайшее сообщение человека прямо перед ним
    const prev = r ? undefined : m.slice(Math.max(0, i - 3), i).reverse().find((y) => y.from_id > 0 && !y.action);
    const near = prev && (x.date ?? 0) - (prev.date ?? 0) <= WATCH.secs && (prev.text ?? "").trim().split(/\s+/).length <= 6 ? prev : undefined;
    const q = r && r.from_id > 0 ? by.get(r.conversation_message_id ?? 0) ?? r : near, text = (q?.text ?? "").trim();
    const free = QUIZ.test(x.text ?? ""), said = !free && text && text.length <= 200 ? keyOf(text, names) : "", at = q?.conversation_message_id ?? 0;
    const ours = !!at && m.some((y) => y.from_id === -gid && y.conversation_message_id > at && (y.reply_message ? y.reply_message.conversation_message_id === at : y.conversation_message_id - at <= 4 && !m.some((h) => h.from_id > 0 && h.conversation_message_id > at && h.conversation_message_id < y.conversation_message_id)));
    const btn = plain((x.keyboard?.buttons ?? []).flat().map((b) => b.action?.label ?? "").filter(Boolean).slice(0, 8).join(" | "), names), reply = plain(x.text ?? "", names).slice(0, 400);
    // сам написал: «~» и начало текста, чтобы разные сообщения не слились
    const cmd = said || `~${keyOf(reply || btn).split(" ").slice(0, 3).join(" ")}`;
    if (!reply && !btn && !said) continue;
    const k = `${x.from_id}:${cmd}`, o = out.get(k);
    if (o) o.n++, o.ok += ours ? 1 : 0;
    else out.set(k, { bot: -x.from_id, cmd, n: 1, ok: ours ? 1 : 0, reply, btn });
  }
  return [...out.values()];
}

let dict: Set<string> | null = null;
/** Похоже ли это на то, что мы и так умеем. */
export function known(cmd: string): boolean {
  const norm = (s: string) => keyOf(s);
  dict ??= new Set(CMDS.flatMap(([name, , , forms, sho, syn]) => [name, ...forms.flatMap((f) => f[0]), ...sho, ...syn]).map(norm).filter(Boolean));
  const w = cmd.split(" ");
  if (dict.has(cmd)) return true;
  for (let n = Math.min(4, w.length - 1); n > 0; n--) if (dict.has(w.slice(0, n).join(" ")) && (n > 1 || w.length <= 3)) return true;
  return !!rpFind(cmd.replace(/^рп /, ""));
}

/** Список владельцу: несколькими сообщениями, если длинный. */
export function report(l: Seen[], bots: Map<number, string>): string[] {
  const nm = (id: number) => bots.get(id) ?? "Другой бот", one = (s: string, n: number) => { const x = s.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
  const asked = l.filter((x) => !x.cmd.startsWith("~")), group = new Map<string, Seen[]>();
  for (const x of asked) group.set(x.cmd, [...(group.get(x.cmd) ?? []), x]);
  const all = [...group].map(([cmd, v]) => ({ cmd, v, n: v.reduce((a, x) => a + x.n, 0), ok: v.some((x) => x.ok > 0) })).sort((a, b) => b.n - a.n);
  const none = all.filter((x) => !x.ok && !known(x.cmd)), shy = all.filter((x) => !x.ok && known(x.cmd)), self = l.filter((x) => x.cmd.startsWith("~"));
  const parts = [
    ["📋 Чего у нас нет", "", `Собрано до 19:00 МСК 30 декабря.`, `Разных команд другим ботам: ${all.length}`, `Мы на них не ответили и не узнали: ${none.length}`, `Похоже, у нас есть, но бот промолчал: ${shy.length}`, "", "Имён людей и названий бесед в списке нет."],
    ...(none.length ? [["❌ Не умеем", ""], ...none.slice(0, 150).map((x) => [`• «${x.cmd}», раз: ${x.n}`, ...x.v.slice(0, 2).map((y) => `   ${nm(y.bot)}: ${one(y.reply, 140) || "без текста"}${y.btn ? `\n   Кнопки: ${one(y.btn, 90)}` : ""}`)])] : []),
    ...(shy.length ? [["", "🤔 Похоже, умеем, но промолчали", ""], ...shy.slice(0, 80).map((x) => [`• «${x.cmd}», раз: ${x.n}`])] : []),
    ...(self.length ? [["", "📣 Что боты пишут сами", ""], ...self.slice(0, 25).map((x) => [`• ${nm(x.bot)}, раз: ${x.n}`, `   ${one(x.reply || x.btn, 160)}`])] : []),
    ...(all.length ? [] : [["", "За это время другие боты никому не ответили, или ВК не показал мне их сообщения."]]),
  ].map((x) => x.join("\n"));
  const out: string[] = [];
  for (const p of parts) if (out.length && (out[out.length - 1].length + p.length < 3500)) out[out.length - 1] += `\n${p}`; else out.push(p);
  return out;
}

export class Watch {
  constructor(private st: Store, private now: () => number, private call: <T>(m: string, p: Record<string, unknown>) => Promise<T>, private gid: () => Promise<number>, private owner: () => Promise<number>, private send: (u: number, v: View) => Promise<unknown>) {}

  async sweep(): Promise<string> {
    const s: State = JSON.parse((await this.st.kvGet("watch")) || '{"at":{}}'), save = () => this.st.kvSet("watch", JSON.stringify(s));
    if (s.clean) return "";
    if (s.sent) {
      if (this.now() < WATCH.until + WATCH.keep) return "";
      await this.st.watchClear();
      s.clean = 1;
      await save();
      return "сбор команд: данные стёрты";
    }
    const gid = await this.gid(), start = await this.st.watchStart();
    let n = 0;
    for (const [peer, card] of Object.entries(start)) {
      const from = s.at[peer] ?? (card ? Math.max(0, card - WATCH.back) : null);
      if (from === null) continue; // ждём, пока узнаем номер хоть одного сообщения
      const got = await this.read(Number(peer), from).catch(() => null); // из беседы вышли или ВК занят
      if (!got) continue;
      const l = pairs(got.items, gid, got.names, from);
      if (l.length) await this.st.watchAdd(l);
      n += l.length;
      if (s.at[peer] !== got.to) s.at[peer] = got.to, await save();
    }
    if (this.now() < WATCH.until) return n ? `сбор команд: ${n}` : "";
    const u = await this.owner(), l = await this.st.watchList();
    if (!u) return "";
    const ids = [...new Set(l.map((x) => x.bot))].slice(0, 100), bots = new Map<number, string>();
    for (const id of ids) {
      const g = await this.call<{ groups?: { name?: string }[] }>("groups.getById", { group_id: id }).catch(() => null);
      if (g?.groups?.[0]?.name) bots.set(id, g.groups[0].name.split("|")[0].trim().slice(0, 30));
    }
    for (const text of report(l, bots)) await this.send(u, { text, plain: true });
    s.sent = 1;
    await save();
    return "сбор команд: список отправлен";
  }
  /** Новые сообщения беседы после номера from. Удалённые пропускаем. */
  private async read(peer: number, from: number): Promise<{ items: Msg[]; names: Set<string>; to: number }> {
    const items: Msg[] = [], names = new Set<string>();
    let to = from, at = Math.max(0, from - 5), empty = 0; // чуть назад: команда могла прийти раньше ответа
    for (let i = 0; i < WATCH.calls && empty < WATCH.gap; i++, at += WATCH.step) {
      const r = await this.call<{ items?: Msg[]; profiles?: { first_name?: string; last_name?: string }[] }>("messages.getByConversationMessageId", {
        peer_id: peer, conversation_message_ids: Array.from({ length: WATCH.step }, (_, k) => at + 1 + k).join(","), extended: 1,
      });
      for (const p of r.profiles ?? []) for (const w of [p.first_name, p.last_name]) if (w && w.length > 2) names.add(w.toLowerCase());
      const l = r.items ?? [], fresh = l.some((x) => x.conversation_message_id > from);
      items.push(...l);
      for (const x of l) to = Math.max(to, x.conversation_message_id);
      empty = fresh ? 0 : empty + 1;
      if (fresh && to < at + WATCH.step) break; // дошли до конца
    }
    return { items, names, to };
  }
}
