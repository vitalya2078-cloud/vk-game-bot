// Человек в беседе: награды со степенями, закладки, роли (редактор, ведущий, казначей) и «мои команды».
// Экраны открываются из карточки «кто я»: w в кнопке - чьи данные показать, кто бы ни нажал.

import { AGE_AWARD } from "./warden.ts";
import type { ChatModule, Perms } from "./chat.ts";
import { ACCESS, RANK_EMOJI, rankName } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import { PLUS } from "./intro.ts";
import { SWEAR_RE } from "./meta.ts";
import { type Award, type ChatExt, DbError, type Store } from "./store.ts";
import { btn, Button, inline, type Payload } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

const DAY = 86_400_000;
/** Значки степеней 1-8. */
export const DEGREE = ["", "🎗", "🥉", "🥈", "🥇", "🏅", "🎖", "🏆", "👑"];
/** До какой степени награждает ранг 0-5; роль и особый доступ дают до четвёртой. */
const BY_RANK = [0, 2, 4, 6, 8, 8], BY_ROLE = 4;
const PER = 8;

export interface Role { b: string; n: string; what: string; keys: string[] }
export const ROLES: Record<string, Role> = {
  ed: { b: "✏", n: "Редактор", what: "правила, приветствие, заметки, автоответы, закреп", keys: ["text", "notes", "trig", "pin"] },
  ho: { b: "🎤", n: "Ведущий", what: "созыв, ивенты, награды", keys: ["call", "event", "award"] },
  tr: { b: "💰", n: "Казначей", what: "казна беседы", keys: ["bank"] },
};
/** Что можно доверить роли. Наказаний здесь нет: они только по рангу. */
export const ROLE_KEYS = ["text", "notes", "trig", "pin", "call", "event", "award", "bank", "invite", "rename", "announce", "clean"];
export const roleKeys = (r: string, own?: Record<string, string[]> | null): string[] => own?.[r] ?? ROLES[r]?.keys ?? [];
/** Сколько своих ролей можно завести. */
export const OWN_ROLES = 10;
/** Все роли беседы: три обычные (может быть, под своим именем) и свои. */
export function rolesOf(x: ChatExt | null | undefined): Record<string, Role> {
  const out: Record<string, Role> = { ...ROLES };
  for (const [id, r] of Object.entries(x?.ro ?? {})) out[id] = { ...(ROLES[id] ?? { what: "", keys: [] }), ...r };
  return out;
}
/** «🎧 Диджей» → значок и название. */
export function parseRole(raw: string): { b: string; n: string } {
  const s = raw.replace(/\s+/g, " ").trim(), e = s.match(/^\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]{0,6}/u)?.[0] ?? "";
  const n = s.slice(e.length).replace(/[^\p{L}\p{N} \-]/gu, "").replace(/ - /g, " ").trim();
  if (n.length < 2 || n.length > 20) throw new GameError("Название роли от 2 до 20 букв. Например: 🎧 Диджей");
  if (SWEAR_RE.test(n)) throw new GameError("Придумайте название без грубых слов.");
  return { b: e || "🎭", n: n[0].toUpperCase() + n.slice(1) };
}
const plainRole = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();
export function findRole(all: Record<string, Role>, s: string): string | null {
  const w = plainRole(s);
  return Object.keys(all).find((id) => plainRole(all[id].n) === w) ?? roleId(w);
}
const roleId = (s: string): string | null =>
  /^редактор/.test(s) ? "ed" : /^ведущ/.test(s) ? "ho" : /^казначе/.test(s) ? "tr" : null;

/** Текст после первых n слов; переносы строк целы. */
export const tail = (s: string, n: number) => s.trim().replace(new RegExp(`^(?:\\S+\\s*){${n}}`), "").trim();
const clean = (s: string, max: number) => s.replace(/[\[\]|@*]/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, max);
/** Живые награды: сроком вышедшие не показываем и не нумеруем. */
export const alive = (a: Award[] | undefined, now: number) => (a ?? []).filter((x) => !x.un || Date.parse(x.un) > now);
export const awardIcon = (a: Award) => DEGREE[a.d ?? 1] ?? DEGREE[1];
const date = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });

/** «5 Душа компании 30д» + причина с новой строки. */
export function parseAward(body: string): { d: number; n: string; days?: number; why: string } {
  const [first, ...rest] = body.trim().split("\n");
  let n = first.replace(/\s+/g, " ").trim(), d = 1, days: number | undefined;
  const g = n.match(/^([1-8])(?:\s+(?!мест)(.*))?$/);
  if (g) { d = Number(g[1]); n = (g[2] ?? "").trim(); }
  const t = n.match(/^(.*\S)\s+(\d{1,3})(д|дн|нед|мес)$/i);
  if (t && Number(t[2]) > 0) {
    days = Math.min(730, Number(t[2]) * (/^н/i.test(t[3]) ? 7 : /^м/i.test(t[3]) ? 30 : 1));
    n = t[1];
  }
  return { d, n: clean(n, 40), ...(days ? { days } : {}), why: clean(rest.join("\n"), 200) };
}

export class Person {
  constructor(private c: ChatModule, private st: Store) {}
  private now = () => this.c.clock();

  /** Назад к карточке того же человека. */
  back = (who: number): Button => btn.cb("◀ В профиль", { a: "isM", w: who });
  private fail(e: unknown, x: Record<string, string>): never {
    if (e instanceof DbError && x[e.code]) throw new GameError(x[e.code]);
    throw e;
  }

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id, raw = this.c.cleanReason(text), low = raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim(), t = this.c.target(m, text);
    if (low === "кто ты" && t) return this.c.hub.brief(peer, t);
    // «+о себе …»: всё, что дальше, в анкету. С плюсом это точно не разговор, поэтому имя не нужно
    const plus = raw.trim().match(PLUS);
    if (plus) {
      const v = raw.trim().slice(plus[0].length).trim();
      return v ? { text: await this.c.news.save(peer, u, v) } : this.c.news.ask(u, peer);
    }
    if (/^о себе(?: |$)/.test(low)) {
      const v = tail(raw, 2);
      return v ? { text: await this.c.news.save(peer, u, v) } : this.c.news.profile(peer, t && t > 0 ? t : u, u);
    }
    if (/^(?:мое )?описание(?: |$)/.test(low)) {
      const v = tail(raw, low.startsWith("мое") ? 2 : 1);
      if (!v || (t && t > 0 && t !== u)) return this.c.news.profile(peer, t && t > 0 ? t : u, u);
      // «описание товара…» бывает и в разговоре: написанное раньше так не затираем
      if ((await this.st.cardOf(peer, u)).about) return { text: "📝 Рассказ о себе у вас уже есть.\n\nЗаменить: «+описание» и новый текст\nПосмотреть: «Эль, анкета»", note: true };
      return { text: await this.c.news.save(peer, u, v) };
    }
    if (/^(?:удалить|убрать|снять) (?:описание|анкету|о себе)$/.test(low)) {
      const who = t && t > 0 ? t : u;
      if (who !== u) await this.above(peer, u, who, "clean");
      await this.st.memberSet(peer, who, "about", "");
      await this.st.memberExt(peer, who, { ng: true }); // и общую анкету здесь больше не показываем
      return { text: who === u ? "📝 Анкета убрана." : `📝 Анкета ${await this.c.link(who, "gen")} убрана.` };
    }
    // --- награды ---
    if (/^наградить(?: |$)/.test(low)) return this.award(peer, u, t, tail(raw, 1));
    let r = low.match(/^(?:снять|забрать) (?:награду(?: (\d+))?|все награды)$/);
    if (r) {
      if (!t) throw new GameError("Ответьте на сообщение участника: «снять награду 2».");
      await this.c.need(peer, u, "award");
      const n = r[0].endsWith("все награды") ? -1 : Number(r[1] ?? 0);
      if (!n) throw new GameError("Напишите номер награды из списка «награды».");
      await this.st.awardPut(peer, t, null, n, this.now()).catch((e) => this.fail(e, { NOT_FOUND: "Награды с таким номером нет." }));
      return { text: n < 0 ? `🏅 С ${await this.c.link(t, "gen")} сняты все награды.` : `🏅 С ${await this.c.link(t, "gen")} снята награда №${n}.` };
    }
    if (low === "награды" || low === "мои награды") return this.awards(peer, low === "награды" && t && t > 0 ? t : u);
    // --- закладки ---
    if (/^(?:\+ ?|новая |добавить )закладк[ау](?: |$)/.test(low)) return this.markAdd(m, tail(raw, /^\+закл/.test(low) ? 1 : 2));
    r = low.match(/^(?:[-−] ?|удалить |убрать )закладк[ау] (\d+)$/);
    if (r) return this.markDel(peer, u, Number(r[1]));
    r = low.match(/^закладка (\d+)$/);
    if (r) return this.mark(peer, Number(r[1]));
    if (low === "мои закладки") return this.marks(peer, u, 0);
    if (/^(?:закладки|чатбук)$/.test(low)) return this.marks(peer, t && t > 0 ? t : 0, 0);
    // --- роли ---
    if (/^(?:роли|роль)$/.test(low)) return this.roles(peer);
    if (low === "мои команды") return this.mineCan(peer, u);
    if (/^(?:создать|новая|добавить) роль(?: |$)/.test(low)) return this.c.kit.add(peer, u, t, tail(raw, 2));
    if (/^удалить роль(?: |$)/.test(low)) return this.c.kit.drop(peer, u, t, tail(raw, 2));
    if (/^переименовать роль(?: |$)/.test(low)) return { text: "🎭 Название роли меняют в личке: «Эль, настройки», там «🔐 Доступ» и «🎭 Роли».", note: true };
    r = low.match(/^(снять роль|роль) ?(.*)$/);
    if (r) {
      const give = r[1] === "роль", x = (await this.st.chat(peer)).ext, id = findRole(rolesOf(x), r[2]);
      // без такой роли это фраза разговора, а во время «Сцены» - имя героя
      if (give && !id && (x?.sc || r[2].includes(" ") || !(t && t > 0))) return null;
      if (give && x?.sc && !(t && t > 0)) return null;
      return this.setRole(peer, u, t, r[2], give);
    }
    return null;
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    const who = Number(p.w) || u;
    if (p.a === "anV") return this.c.news.profile(peer, who, u);
    if (p.a === "awV") return this.awards(peer, who);
    if (p.a === "bkO") return this.mark(peer, Number(p.n));
    if (p.a === "bkV") return this.marks(peer, p.w === 0 ? 0 : who, Number(p.f) || 0);
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  /** Право есть, и тот, кого трогаем, ниже рангом. */
  private async above(peer: number, u: number, who: number, key: string): Promise<Perms> {
    const me = await this.c.need(peer, u, key), them = await this.c.perms(peer, who);
    if (them.rank >= Math.max(me.rank, 1)) throw new GameError("Это можно только с тем, чей ранг ниже вашего.");
    return me;
  }

  // ---------------- награды ----------------

  private async award(peer: number, u: number, t: number | null, body: string): Promise<View> {
    if (!t || t < 0) throw new GameError("Кого? Ответьте на сообщение: «наградить Душа компании».");
    const me = await this.c.need(peer, u, "award"), a = parseAward(body);
    if (!a.n) throw new GameError("За что награда? Название придумайте сами: «наградить Душа компании» или «наградить 5 Душа компании 30д».");
    if (a.n.replace(/\s/g, "") === AGE_AWARD) throw new GameError("Эту награду дают после проверки возраста: ответьте человеку словом «возраст».");
    if (SWEAR_RE.test(`${a.n} ${a.why}`)) throw new GameError("Давайте без ругани: награду увидят все.");
    const top = Math.max(BY_RANK[me.rank], me.allow.includes("award") ? BY_ROLE : 0);
    if (a.d > top) throw new GameError(`Вам доступны награды до ${top} степени.`);
    if (await this.c.extra.barred(peer, u, t, "награды")) throw new GameError("Этот человек просит его не награждать.");
    const list = await this.st.awardPut(peer, t, {
      n: a.n, d: a.d, by: u, ...(a.why ? { w: a.why } : {}), ...(a.days ? { un: new Date(this.now() + a.days * DAY).toISOString() } : {}),
    }, 0, this.now()).catch((e) => this.fail(e, { LIMIT: "У участника уже 20 наград. Сначала снимите старую: «снять награду 1»." }));
    return {
      text: [
        `${DEGREE[a.d]} ${await this.c.link(t)} получает награду «${a.n}»!`, "", `Степень: ${a.d} из 8`, ...(a.why ? [`За что: ${a.why}`] : []),
        ...(a.days ? [`На срок: ${a.days} ${plural(a.days, "день", "дня", "дней")}`] : []), `Всего наград: ${list.length}`,
      ].join("\n"),
      kb: inline([[btn.cb("🏅 Награды", { a: "awV", w: t }), this.back(t)]]), fresh: true,
    };
  }

  private async awards(peer: number, who: number): Promise<View> {
    const a = alive((await this.st.chatMember(peer, who)).awards, this.now()), name = await this.c.link(who, "gen");
    const by = await this.c.names(a.flatMap((x) => (x.by ? [x.by] : [])));
    return {
      text: a.length
        ? [`🏅 Награды ${name}`, "", ...a.flatMap((x, i) => [
          `${i + 1}. ${awardIcon(x)} ${x.n}`, `      степень ${x.d ?? 1}, ${date(x.at)}${x.by ? `, вручает ${by.get(x.by)}` : ""}`,
          ...(x.w ? [`      ${x.w.replace(/\n+/g, " ")}`] : []), ...(x.un ? [`      до ${date(x.un)}`] : []),
        ])].join("\n")
        : `🏅 У ${name} пока нет наград.`,
      kb: inline([[this.back(who)]]), priv: true,
    };
  }

  // ---------------- закладки ----------------

  private async markAdd(m: IncomingMessage, body: string): Promise<View> {
    const r = m.reply_message ?? m.fwd_messages?.[0], [first, ...rest] = body.split("\n");
    const title = clean(first.replace(/\s+/g, " "), 60), text = clean(r ? r.text ?? "" : rest.join("\n"), 2000);
    const att = files((r ?? m).attachments);
    if (!title) throw new GameError("Как назвать? Ответьте на сообщение: «+закладка Правила похода».");
    if (!text && !att) throw new GameError("Что сохранить? Ответьте на нужное сообщение или напишите текст с новой строки.");
    if (SWEAR_RE.test(title)) throw new GameError("Давайте без ругани в названии: его увидят все.");
    const n = await this.st.markAdd(m.peer_id, m.from_id, title, text, att).catch((e) =>
      this.fail(e, { LIMIT: "У вас уже 30 закладок. Удалите лишнюю: «удалить закладку 3».", FULL: "В беседе уже 300 закладок. Пора убрать старые." }));
    return { text: `🔖 Закладка ${n}: «${title}»\n\nОткрыть: «Эль, закладка ${n}».`, kb: inline([[btn.cb("🔖 Все закладки", { a: "bkV", w: 0 })]]) };
  }

  /** who = 0 - закладки всей беседы. */
  private async marks(peer: number, who: number, off: number): Promise<View> {
    const { n, list } = await this.st.markList(peer, who || null, off, PER), rows: Button[][] = [];
    for (let i = 0; i < list.length; i += 4) rows.push(list.slice(i, i + 4).map((x) => btn.cb(`🔖 ${x.n}`, { a: "bkO", n: x.n })));
    const nav = [...(off > 0 ? [btn.cb("◀ Новее", { a: "bkV", w: who, f: Math.max(0, off - PER) })] : []), ...(off + PER < n ? [btn.cb("Старее ▶", { a: "bkV", w: who, f: off + PER })] : [])];
    const by = who ? null : await this.c.names(list.map((x) => x.u));
    return {
      text: [
        who ? `🔖 Закладки ${await this.c.link(who, "gen")}` : "🔖 Закладки беседы", "",
        ...(list.length ? list.map((x) => `${x.n}. ${x.t}${by ? `, ${by.get(x.u)}` : ""}`) : ["Пока пусто."]),
        "", "Сохранить: ответьте на сообщение «Эль, +закладка Название».",
      ].join("\n"),
      kb: inline([...rows, ...(nav.length ? [nav] : []), who ? [this.back(who), btn.cb("🔖 Все", { a: "bkV", w: 0 })] : [btn.cb("📇 Профиль", { a: "isM" })]]), priv: true,
    };
  }

  private async mark(peer: number, n: number): Promise<View> {
    const x = await this.st.markGet(peer, n);
    if (!x) throw new GameError("Такой закладки нет. Весь список: «закладки».");
    return {
      text: [`🔖 ${x.n}. ${x.t}`, ...(x.b ? ["", x.b] : []), "", `${await this.c.link(x.u)}, ${date(x.at)}`].join("\n"),
      ...(x.att ? { photo: x.att } : { priv: true }), kb: inline([[btn.cb("🔖 Все закладки", { a: "bkV", w: 0 })]]),
    };
  }

  private async markDel(peer: number, u: number, n: number): Promise<View> {
    const adm = await this.c.need(peer, u, "clean").then(() => true).catch(() => false);
    if (!(await this.st.markDel(peer, n, u, adm))) throw new GameError("Удалить может автор закладки или модератор. Проверьте номер: «закладки».");
    return { text: `🗑 Закладка ${n} удалена.` };
  }

  // ---------------- роли ----------------

  private async roles(peer: number): Promise<View> {
    const x = (await this.st.chat(peer)).ext, own = x?.roles;
    return {
      text: [
        "🎭 Роли беседы", "", ...Object.entries(rolesOf(x)).flatMap(([id, r]) => [`${r.b} ${r.n}`, ...roleKeys(id, own).map((k) => `      ${ACCESS[k]?.what ?? k}`), ""]),
        "Назначить: ответом «роль редактор».", "Снять: ответом «снять роль».", "Создать свою: «+роль 🎧 Диджей», ответом роль сразу достанется человеку.", "Удалить: «-роль диджей».", "", "Мут, кик и бан идут только по рангу: «ранги».",
      ].join("\n"), priv: true, kb: inline([[btn.cb("➕ Своя роль", { a: "rol", k: "m", c: peer }, "positive")]]),
    };
  }

  async setRole(peer: number, u: number, t: number | null, name: string, give: boolean): Promise<View> {
    const chat = await this.st.chat(peer), all = rolesOf(chat.ext), id = findRole(all, name);
    if (!id && (give || name)) throw new GameError(`Есть роли: ${Object.values(all).map((r) => r.n.toLowerCase()).join(", ")}. Подробнее: «роли».`);
    if (!t || t < 0) throw new GameError(give ? "Кому? Ответьте на сообщение: «роль редактор»." : "С кого? Ответьте на сообщение: «снять роль».");
    const me = await this.c.need(peer, u, "ranks"), them = await this.c.perms(peer, t);
    if (t !== u && them.rank >= me.rank) throw new GameError("Роли выдают тем, чей ранг ниже вашего.");
    if (give && id && roleKeys(id, chat.ext?.roles).some((k) => (chat.access?.[k] ?? ACCESS[k]?.d ?? 2) > me.rank)) throw new GameError("В этой роли есть права выше вашего ранга.");
    const has = new Set((await this.st.chatMember(peer, t)).ext?.rl ?? []), keys = id ? roleKeys(id, chat.ext?.roles) : [];
    for (const r of has) if (!all[r]) has.delete(r); // роль удалили
    if (give) has.add(id!); else if (id) has.delete(id); else has.clear();
    await this.st.memberExt(peer, t, { rl: has.size ? [...has] : null });
    this.c.log(peer, u, t, give ? "role" : "unrole", id ? all[id].n : "все");
    if (!give) return { text: `🎭 С ${await this.c.link(t, "gen")} ${id ? `снята роль «${all[id].n}»` : "сняты роли"}.` };
    return { text: [`${all[id!].b} ${await this.c.link(t)}: новая роль «${all[id!].n}»`, "", ...(keys.length ? ["Теперь доступно:", ...keys.map((k) => `• ${ACCESS[k]?.what ?? k}`)] : ["Почётная: прав эта роль не даёт."]), "", "Все свои права: «Эль, мои команды»."].join("\n") };
  }

  /** Только то, что доступно спросившему. */
  private async mineCan(peer: number, u: number): Promise<View> {
    const p = await this.c.perms(peer, u), can = Object.entries(ACCESS).filter(([k]) => this.c.can(p, k)).map(([, v]) => v.what);
    const all = rolesOf((await this.st.chat(peer)).ext);
    return {
      text: [
        "🔐 Что вам доступно", "", `${RANK_EMOJI[p.rank]} ${rankName(p.rank, p.rnames)}`, ...p.roles.map((r) => `${all[r].b} ${all[r].n}`), "",
        ...can.map((x) => `• ${x}`), "", p.rank ? "Все команды: «Эль, команды модерации»." : "Игры и общение доступны всем: «Эль, помощь».",
      ].join("\n"), priv: true,
    };
  }

  /** Строки ролей для «состава». */
  async roleLines(peer: number): Promise<string[]> {
    const rows = await this.st.extList(peer, "rl", 100), n = await this.c.names(rows.map((r) => r.user_id));
    const x = (await this.st.chat(peer)).ext;
    return Object.entries(rolesOf(x)).flatMap(([id, r]) => {
      const l = rows.filter((x) => (x.v as string[]).includes(id));
      return l.length ? ["", `${r.b} ${r.n}${r.what ? `: ${r.what}` : ""}`, ...l.map((x) => `      [id${x.user_id}|${n.get(x.user_id)}]`)] : [];
    });
  }
}

/** Вложения сообщения строкой для ВК: photo1_2_ключ,doc3_4. */
export function files(list: unknown): string {
  const out: string[] = [];
  for (const a of (Array.isArray(list) ? list : []) as Record<string, any>[]) {
    const x = a?.[a.type];
    if (["photo", "video", "doc", "audio", "wall", "poll"].includes(a?.type) && x?.id && (x.owner_id || x.from_id)) out.push(`${a.type}${x.owner_id ?? x.from_id}_${x.id}${x.access_key ? `_${x.access_key}` : ""}`);
  }
  return out.slice(0, 10).join(",");
}
