// Охрана беседы: антирейд, варны со сроком, общие баны союза, чистка сообщений одного человека, тихий режим.

import { tag } from "./vk.ts";
import { ChatModule, humanMinutes, parseDuration } from "./chat.ts";
import { GameError } from "./engine.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const RAID = { n: 10, min: 4, max: 50, lockMin: 30 };
/** сколько последних сообщений смотрим, когда чистим за одним человеком */
const LOOK = 200;

const NAMED = /^(мут|размут|варн|пред|снять варн|снять все варны|разварн|варны|кик|бан|разбан|модер|снять модер|ранг [0-5]|снять ранг|повысить|понизить|чистка|стата|иммунитет)\s+(\p{L}[\s\S]*)$/iu;

const day = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(5, 10).split("-").reverse().join(".");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Срок с обязательной единицей: «7д», «2 часа». Просто число - это уже причина («варн 3 предупреждение»). */
export function term(args: string[]): { minutes: number | null; rest: string } {
  const two = /^\d+$/.test(args[0] ?? "") && args[1] ? parseDuration(`${args[0]}${args[1]}`) : null;
  if (two !== null) return { minutes: two, rest: args.slice(2).join(" ") };
  const one = /\p{L}/u.test(args[0] ?? "") ? parseDuration(args[0]) : null;
  return one !== null ? { minutes: one, rest: args.slice(1).join(" ") } : { minutes: null, rest: args.join(" ") };
}

export class Shield {
  constructor(private c: ChatModule, private store: Store, private vk: VkApi, private now: () => number) {}

  // ---------- вход в беседу ----------

  /** Общий бан союза и антирейд. null - пусть входит. */
  async join(m: IncomingMessage, member: number): Promise<View | null> {
    const peer = m.peer_id, ext = await this.c.extra.ext(peer);
    if (ext.ub === "1") {
      const b = await this.store.unionBanned(peer, member);
      if (b && await this.c.kick(peer, member).then(() => true).catch(() => false)) {
        return { text: `⛔ ${await this.c.link(member)} в бане союза «${b.name}», вход закрыт.${b.why ? `\nПричина: ${b.why}` : ""}` };
      }
    }
    // один участник без ранга позвал слишком многих за день
    const by = m.from_id;
    if (ext.il && by > 0 && by !== member && (await this.c.perms(peer, by)).rank < 1 && (await this.c.perms(peer, member)).rank < 1 && await this.store.use(peer, by, "приглашение", ext.il, 0, mskDay(this.now()), this.now())) {
      const out = await this.c.kick(peer, member).then(() => true).catch(() => false);
      this.c.log(peer, 0, member, "invlimit", out ? "исключён" : "не удалось");
      return {
        text: [`✋ ${await this.c.link(by)}, на сегодня приглашений хватит: здесь можно позвать ${ext.il} в день.`, "", out ? `${await this.c.link(member)} пока не с нами. Вернуть может админ: пусть пригласит сам.` : "Исключить лишнего не вышло: сделайте меня администратором беседы."].join("\n"),
        note: true,
      };
    }
    if (!ext.raid) return null;
    // кого позвал модератор, тот не набег
    if (m.from_id !== member && (await this.c.perms(peer, m.from_id)).rank >= 1) return null;
    if ((await this.c.perms(peer, member)).rank >= 1) return null;
    const r = await this.store.raidJoin(peer, member, ext.raid, RAID.lockMin);
    if (!r.locked) return null;
    const ids = r.ids ?? [member];
    let out = 0;
    for (const id of ids) if (await this.c.kick(peer, id).then(() => true).catch(() => false)) out++;
    if (!r.ids) return { text: "" }; // вход закрыт: молча провожаем
    this.c.log(peer, 0, 0, "raid", `${out} из ${ids.length}`);
    // старая ссылка-приглашение перестаёт работать
    const link = await this.vk.call("messages.getInviteLink", { peer_id: peer, reset: 1 }).then(() => true).catch(() => false);
    return {
      text: [
        `🚨 Антирейд: за минуту вошло ${ids.length}. Вход закрыт на ${RAID.lockMin} минут.`,
        out ? `Исключено: ${out}. Они не в бане, позже смогут вернуться.` : "Исключить не вышло: сделайте меня администратором беседы.",
        ...(link ? ["Старая ссылка в беседу больше не действует."] : []),
        "", "Открыть раньше: «антирейд снять»",
      ].join("\n"),
    };
  }

  /** «лимит приглашений 3», «лимит приглашений выкл». */
  async invites(peer: number, u: number, s: string): Promise<View | null> {
    const r = s.match(/^лимит приглашени[йя](?: (\S+))?$/);
    if (!r) return null;
    const v = r[1] ?? "", cur = (await this.c.extra.ext(peer)).il;
    if (!v) return { text: cur ? `📨 Один участник может позвать ${cur} в день. Модераторов это не касается.\n\nВыключить: «лимит приглашений выкл»` : "📨 Приглашать можно без предела.\n\nВключить: «лимит приглашений 3»" };
    await this.c.need(peer, u, "settings");
    const n = /^(?:выкл|0|нет)$/.test(v) ? 0 : Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 50) throw new GameError("Число от 1 до 50: «лимит приглашений 3». Или «лимит приглашений выкл».");
    await this.c.extra.setExt(peer, { il: n || null });
    return { text: n ? `📨 Готово: один участник может позвать ${n} в день. Лишних буду исключать, без бана. Модераторов это не касается.` : "📨 Приглашать снова можно без предела." };
  }

  // ---------- имя вместо @ ----------

  /** «мут Петя 2 часа»: находим Петю среди участников и подставляем ссылку. Только для модерации и «стата». */
  async byName(m: IncomingMessage, text: string): Promise<string> {
    const v = text.match(NAMED);
    if (!v || this.c.target(m, text)) return text;
    const args = v[2].split(/\s+/);
    if (term(args).minutes !== null || /^\d|^(?:вкл|выкл|рандом|новы|новичк|собач|молчун|неактив|приглаш|удален|вышед)/i.test(args[0])) return text;
    if ((await this.c.perms(m.peer_id, m.from_id)).rank < 1) return text;
    const free = /^разбан/i.test(v[1]);
    const list = free
      ? await this.store.chatList(m.peer_id, "banned", 0, 100).then(async (r) => {
        const n = await this.c.names(r.map((x) => x.user_id));
        return r.map((x) => ({ id: x.user_id, name: n.get(x.user_id) ?? "", last: "" }));
      })
      : await this.c.tools.members(m.peer_id).catch(() => []);
    const nicks = new Map((await this.store.nicks(m.peer_id)).map((x) => [x.id, x.nick]));
    const l = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();
    for (const k of [3, 2, 1]) {
      if (args.length < k) continue;
      const want = l(args.slice(0, k).join(" ").replace(/[,:]$/, ""));
      const hit = list.filter((x) => x.id > 0 && [x.name, x.last, `${x.name} ${x.last}`, `${x.last} ${x.name}`, nicks.get(x.id) ?? ""].some((n) => n && l(n) === want));
      if (hit.length > 1) {
        throw new GameError(`Таких несколько, уточните фамилию или ответьте на сообщение:\n${hit.slice(0, 8).map((x) => `• ${`${x.name} ${x.last}`.trim()}`).join("\n")}`);
      }
      if (hit.length) return `${v[1]} [id${hit[0].id}|x] ${args.slice(k).join(" ")}`.trim();
    }
    return text;
  }

  // ---------- команды ----------

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    const clean = this.c.cleanReason(text), words = clean.toLowerCase().replace(/ё/g, "е").split(/\s+/);
    const w0 = words[0] ?? "", w01 = words.slice(0, 2).join(" "), w02 = words.slice(0, 3).join(" ");

    if (w0 === "антирейд") return this.raid(peer, u, words[1] ?? "");
    if (w01 === "тихий режим") return this.quiet(peer, u, words[2] ?? "");
    if (w01 === "срок варнов") return this.warnTerm(peer, u, words.slice(2));
    if (w0 === "варнлист" && words.length === 1) {
      await this.c.need(peer, u, "log");
      const list = await this.store.warns(peer) as { id: number; n: number }[];
      const c = await this.store.chat(peer), n = await this.c.names(list.map((x) => x.id));
      return { text: list.length ? ["⚠ У кого есть варны", "", ...list.map((x) => `• [id${x.id}|${n.get(x.id) ?? `id${x.id}`}]: ${x.n}/${c.warn_limit}`)].join("\n") : "⚠ Варнов ни у кого нет." };
    }
    const target = this.c.target(m, text);
    if (w0 === "варны" && words.length === 1) {
      const who = target ?? u; // свои варны видит каждый
      if (who !== u) await this.c.need(peer, u, "warn");
      return this.warnsOf(peer, who);
    }
    if (w02 === "снять все варны" && words.length === 3) {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять все варны».");
      const me = await this.c.need(peer, u, "warn");
      await this.stronger(peer, me.rank, target);
      const none = await this.c.noWarns(peer, target);
      if (none) return none;
      const r = await this.store.warn(peer, target, -100);
      this.c.log(peer, u, target, "unwarn", "все");
      return { text: `✅ С ${await this.c.link(target, "gen")} сняты все варны: ${r.warns}/${r.limit}.` };
    }
    const few = clean.toLowerCase().match(/^снять (?:варн\S* (\d{1,2})|(\d{1,2}) варн\S*)$/);
    if (few) {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять варн 2».");
      const me = await this.c.need(peer, u, "warn"), had = (await this.store.chatMember(peer, target)).warns, k = Math.min(Math.max(1, Number(few[1] ?? few[2])), had);
      await this.stronger(peer, me.rank, target);
      const none = await this.c.noWarns(peer, target);
      if (none) return none;
      const r = await this.store.warn(peer, target, -Math.max(1, k));
      this.c.log(peer, u, target, "unwarn", `${k}`);
      return { text: `✅ С ${await this.c.link(target, "gen")} снято варнов: ${k}. Осталось: ${r.warns}/${r.limit}.` };
    }
    if ((w0 === "повысить" || w0 === "понизить") && words.length <= 2 && (words.length === 1 || /^\d$/.test(words[1]))) {
      if (!target) throw new GameError(`Кого? Ответьте на сообщение человека: «${w0}» или сразу с рангом, «${w0} 3».`);
      const me = await this.c.need(peer, u, "ranks"), them = await this.c.perms(peer, target);
      if (them.own) throw new GameError("Это создатель беседы: у него всегда высший ранг.");
      // с числом - сразу до этого ранга
      const up = w0 === "повысить", to = words[1] ? Number(words[1]) : null, n = to === null ? them.rank + (up ? 1 : -1) : to;
      if (n < 0) throw new GameError("Ранга и так нет.");
      if (n === them.rank) return { text: this.c.rankNews(await this.c.link(target), them, n) };
      if (to !== null && (up ? n < them.rank : n > them.rank)) throw new GameError(`Сейчас ранг ${them.rank}. Поставить другой: «ранг 2», убрать совсем: «снять ранг».`);
      if (n > 5) throw new GameError("Выше пятого ранга не бывает.");
      if (n === 5 ? !me.chief : n >= me.rank) throw new GameError(n === 5 ? "Пятый ранг даёт только создатель беседы." : `Выше ${me.rank - 1} ранга вы назначить не можете.`);
      return this.c.command(m, n ? `ранг ${n} [id${target}|x]` : `снять ранг [id${target}|x]`);
    }
    // «чистка @кто-то [50]» и «чистка» ответом с числом не путаем: нужен человек
    if (w0 === "чистка" && target && words.length <= 2 && (words.length === 1 || /^\d+$/.test(words[1]))) return this.cleanOf(m, target, Number(words[1] ?? 100));
    return null;
  }

  /** Трогать можно только того, чей ранг ниже. */
  private async stronger(peer: number, rank: number, target: number): Promise<void> {
    const them = await this.c.perms(peer, target);
    if (them.vkAdmin || them.rank >= Math.max(1, rank)) throw new GameError("У этого участника ранг не ниже вашего.");
  }

  private async raid(peer: number, u: number, arg: string): Promise<View> {
    const me = await this.c.need(peer, u, "settings");
    if (arg === "снять") {
      await this.store.raidOpen(peer);
      return { text: "✅ Вход снова открыт. Если ссылка в беседу сменилась, новая: «ссылка»." };
    }
    if (arg === "выкл") {
      await this.c.extra.setExt(peer, { raid: null });
      await this.store.raidOpen(peer);
      return { text: "🚨 Антирейд выключен." };
    }
    const n = arg === "вкл" ? RAID.n : parseInt(arg, 10);
    if (!n) {
      const cur = (await this.c.extra.ext(peer)).raid;
      return { text: `🚨 Антирейд: ${cur ? `включён, ${cur} входов за минуту` : "выключен"}\n\nКогда за минуту входит толпа, закрываю вход на ${RAID.lockMin} минут и вывожу вошедших.\n\n• антирейд вкл\n• антирейд 7 - своё число\n• антирейд снять - открыть вход\n• антирейд выкл` };
    }
    if (n < RAID.min || n > RAID.max) throw new GameError(`Входов за минуту: от ${RAID.min} до ${RAID.max}.`);
    await this.c.extra.setExt(peer, { raid: n });
    return { text: `🚨 Антирейд включён: ${n} входов за минуту закроют беседу на ${RAID.lockMin} минут. Кого позвали модераторы, не считаю.${me.botAdmin ? "" : "\n⚠ Дайте мне права администратора, иначе не смогу исключать."}` };
  }

  private async quiet(peer: number, u: number, arg: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    if (arg !== "вкл" && arg !== "выкл") throw new GameError("«тихий режим вкл» или «тихий режим выкл».");
    await this.c.extra.setExt(peer, { quiet: arg === "вкл" || null });
    return {
      text: arg === "вкл"
        ? "🤫 Тихий режим: отвечаю на кнопки и когда зовут по имени, «Эль, стата». Новичков встречает другой бот."
        : "🔔 Тихий режим выключен: сам встречаю новичков. Команды понимаю и без имени.",
    };
  }

  private async warnTerm(peer: number, u: number, args: string[]): Promise<View> {
    await this.c.need(peer, u, "settings");
    const off = /^(выкл|навсегда|нет)$/.test(args[0] ?? ""), t = off ? 0 : term(args).minutes;
    if (t === null) throw new GameError("Напишите: «срок варнов 30д» или «срок варнов выкл».");
    await this.c.extra.setExt(peer, { wmin: t || null });
    return { text: t ? `⏳ Новые варны сгорают сами через ${humanMinutes(t).replace(/\.$/, "")}. Другой срок одному: «варн 7д причина».` : "⏳ Варны теперь без срока." };
  }

  private async warnsOf(peer: number, who: number): Promise<View> {
    const list = await this.store.warns(peer, who) as { by: number; why: string | null; at: string; until: string | null }[];
    const mem = await this.store.chatMember(peer, who), c = await this.store.chat(peer);
    const n = await this.c.names(list.map((x) => x.by).filter((x) => x > 0));
    return {
      text: [
        `⚠ Варны ${await this.c.link(who, "gen")}: ${mem.warns}/${c.warn_limit}`,
        ...(list.length ? [""] : []),
        ...list.flatMap((x, i) => [
          `${i + 1}. ${x.why ?? "без причины"}`,
          `      ${day(x.at)}${x.by ? `, выдал ${tag(n, x.by)}` : ""}${x.until ? `, сгорит ${day(x.until)}` : ""}`,
        ]),
      ].join("\n"),
    };
  }

  /** Сообщения всех, кто вышел сам. */
  async cleanLeft(m: IncomingMessage): Promise<View> {
    const ids = (await this.store.extList(m.peer_id, "left_at", 200)).map((r) => Number(r.user_id));
    await this.c.need(m.peer_id, m.from_id, "clean");
    return ids.length ? this.cleanOf(m, 0, LOOK, new Set(ids)) : { text: "🧹 Вышедших в списке нет, убирать нечего." };
  }
  private async cleanOf(m: IncomingMessage, target: number, max: number, many?: Set<number>): Promise<View> {
    const peer = m.peer_id, u = m.from_id, me = await this.c.need(peer, u, "clean");
    if (!me.botAdmin) throw new GameError("Удалять сообщения я смогу, когда стану администратором беседы.");
    if (target > 0 && target !== u) await this.stronger(peer, me.rank, target);
    const last = m.conversation_message_id;
    if (!last) throw new GameError("Не вижу, какое сообщение убирать. Попробуйте ещё раз.");
    const ids: number[] = [];
    for (let from = last; from > Math.max(0, last - LOOK); from -= 100) {
      const part = Array.from({ length: Math.min(100, from) }, (_, i) => from - i);
      const r = await this.vk.call<{ items?: { conversation_message_id: number; from_id: number }[] }>("messages.getByConversationMessageId", { peer_id: peer, conversation_message_ids: part.join(",") })
        .catch(() => { throw new GameError("ВК не показал сообщения беседы, попробуйте позже."); });
      for (const x of r.items ?? []) if ((many ? many.has(Number(x.from_id)) : x.from_id === target) && ids.length < Math.min(LOOK, max)) ids.push(x.conversation_message_id);
      if (from <= 100) break;
    }
    const who = many ? "вышедших" : await this.c.link(target, "gen");
    if (!ids.length) return { text: `🧹 Среди последних ${LOOK} сообщений нет ни одного от ${who}.` };
    let done = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      await this.vk.call("messages.delete", { peer_id: peer, cmids: part.join(","), delete_for_all: 1 }).then(() => done += part.length).catch((e) => console.error("clean of", e));
    }
    if (!done) throw new GameError("ВК не дал удалить: сообщения администраторов и старше суток удалить нельзя.");
    this.c.log(peer, u, target, "clean", `${done}`);
    return { text: `🧹 Убрал сообщения ${who}: ${done}. Те, что старше суток, ВК удалять не даёт.` };
  }

  // ---------- союз: общие баны ----------

  /** «союз бан …», «союз модер …», «союз баны». null - не наше. */
  async union(m: IncomingMessage, rest: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    const args = this.c.cleanReason(rest).split(/\s+/), k = (args.shift() ?? "").toLowerCase().replace(/ё/g, "е"), a0 = (args[0] ?? "").toLowerCase();
    if (!["бан", "разбан", "кик", "баны", "модер", "размодер", "модеры"].includes(k)) return null;
    const un = await this.store.unionGuard(peer);
    if (!un) throw new GameError("Беседа не в союзе. Как создать или вступить: «Эль, союз».");

    if (k === "баны" && (a0 === "вкл" || a0 === "выкл")) {
      const me = await this.c.need(peer, u, "union");
      await this.c.extra.setExt(peer, { ub: a0 === "вкл" ? "1" : null });
      return { text: a0 === "вкл" ? `🌐 Общие баны союза действуют и здесь: кого забанят модераторы союза, сюда не войдёт.${me.botAdmin ? "" : "\n⚠ Дайте мне права администратора, иначе не смогу исключать."}` : "🌐 Общие баны союза здесь больше не действуют." };
    }
    if (k === "баны") {
      await this.c.need(peer, u, "log");
      const n = await this.c.names(un.bans.map((x) => x.id));
      return {
        priv: true,
        text: [
          `🌐 Баны союза «${un.name}»`, "",
          ...(un.bans.length ? un.bans.map((x) => `• [id${x.id}|${n.get(x.id) ?? `id${x.id}`}]${x.until ? ` до ${day(x.until)}` : ""}${x.why ? `, ${clip(x.why, 60)}` : ""}`) : ["Никого."]),
          "", un.on.includes(peer) ? "В этой беседе действуют. Отключить: «Эль, союз баны выкл»." : "В этой беседе не действуют. Включить: «Эль, союз баны вкл».",
        ].join("\n"),
      };
    }
    if (k === "модеры") {
      const n = await this.c.names(un.staff);
      return { priv: true, text: [`🌐 Модераторы союза «${un.name}»`, "", ...un.staff.map((x) => `• [id${x}|${n.get(x) ?? `id${x}`}]`), "• администраторы главной беседы", "", "Они банят сразу во всех беседах, где включено «союз баны вкл»."].join("\n") };
    }
    const target = this.c.target(m, rest);
    if (!target || target < 0) throw new GameError(`Кого? Ответьте на сообщение: «Эль, союз ${k}».`);
    const bp = await this.c.perms(un.owner, u), boss = bp.vkAdmin && bp.rank >= 4;
    if (k === "модер" || k === "размодер") {
      if (peer !== un.owner || !boss) throw new GameError("Модераторов союза назначает администратор главной беседы, прямо в ней.");
      await this.store.unionStaff(peer, target, k === "модер");
      return { text: k === "модер" ? `🌐 ${await this.c.link(target)} теперь модератор союза «${un.name}»: «Эль, союз бан».` : `🌐 ${await this.c.link(target)} больше не модератор союза.` };
    }
    if (!boss && !un.staff.includes(u)) throw new GameError("Это для модераторов союза. Их назначает администратор главной беседы: «Эль, союз модер».");
    if (target === u) throw new GameError("Себя нельзя 🙂");
    if (un.staff.includes(target) || (await this.c.perms(un.owner, target)).vkAdmin) throw new GameError("Это модератор союза или администратор главной беседы.");
    const on = un.on;
    if (!on.length) throw new GameError("Ни одна беседа союза не включила общие баны. В каждой беседе: «Эль, союз баны вкл».");
    const t = term(args), who = await this.c.link(target);
    if (k === "разбан") {
      const was = await this.store.unionBan(un.id, target, false, 0, "", u);
      for (const p of on) await this.store.banSet(p, target, false, 0, "", u);
      this.c.log(peer, u, target, "ubanoff", un.name);
      return { text: was ? `✅ ${who} больше не в бане союза «${un.name}».` : `${who} и так не в бане союза.` };
    }
    if (k === "бан") await this.store.unionBan(un.id, target, true, t.minutes ?? 0, t.rest, u);
    let done = 0, kept = 0;
    for (const p of on) {
      const them = await this.c.perms(p, target);
      if (them.rank >= 1 || them.immune >= 1) { kept++; continue; } // своих модераторов каждая беседа судит сама
      if (k === "бан") await this.store.banSet(p, target, true, t.minutes ?? 0, `Союз: ${t.rest || "без причины"}`, u);
      if (await this.c.kick(p, target).then(() => true).catch(() => false)) done++;
      this.c.log(p, u, target, k === "бан" ? "ubanon" : "kick", `союз ${t.rest}`.trim());
    }
    return {
      text: [
        k === "бан" ? `⛔ ${who} в бане союза «${un.name}» ${t.minutes ? `на ${humanMinutes(t.minutes)}` : "навсегда"}.` : `👢 ${who}: кик по союзу «${un.name}».`,
        ...(t.rest ? [`Причина: ${clip(t.rest, 200)}`] : []),
        `Бесед с общими банами: ${on.length}, исключён из: ${done}.`,
        ...(kept ? [`Не тронут, где он модератор: ${kept}.`] : []),
      ].join("\n"),
    };
  }
}

