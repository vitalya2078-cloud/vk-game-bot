// Порядок без ручной работы: лестница наказаний, обжалование, возраст новичка, чистка молчунов, «почему убрали».
// Всё выключено, пока админ не настроит (кроме кнопки «Не согласен»: её можно убрать в настройках).

import { isChat } from "./peers.ts";
import { CHAT_PEER, type ChatModule, humanMinutes, parseDuration } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import type { Appeal, ChatExt, Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";
import { autoMark } from "./newcomer.ts";
import type { IncomingMessage, View } from "./bot.ts";

const H = 3_600_000, DAY = 24 * H;
/** Мут за нарушение, минут; сколько ждём голосовое после напоминания; сколько ждём молчунов; срок на объяснение. */
export const WARD = { mute: 30, ageMore: 12 * H, wait: DAY, explain: H, told: 10 * 60_000 };
/** Анкета новичка: первое напоминание, следующие, срок после последнего. */
export const INTRO = { first: 3 * H, next: 10 * H, last: 12 * H };
export const AGE_AWARD = "18+";
/** Ступени лестницы: число - мут в минутах. */
export const STEPS = ["0", "60", "360", "1440", "4320", "10080", "kick", "ban"];
export const stepName = (s: string) => (s === "0" ? "без мута" : s === "kick" ? "исключить" : s === "ban" ? "бан" : `мут ${humanMinutes(Number(s))}`);
export const LADDERS: Record<string, string[]> = { soft: ["0", "60", "kick"], mid: ["60", "1440", "ban"], hard: ["1440", "10080", "ban"] };
/** Что сделать на варне №n. Последний варн без лестницы - исключение, как было всегда. */
export const stepOf = (ld: string[] | undefined, n: number, limit: number) => ld?.[n - 1] ?? (n >= limit ? (ld ? ld.at(-1)! : "kick") : "0");
/** Другое число варнов: последнее наказание остаётся последним, середину укорачиваем или повторяем. */
export function fitLadder(ld: string[], n: number): string[] {
  const mid = ld.slice(0, -1);
  return [...Array.from({ length: n - 1 }, (_, i) => mid[i] ?? mid.at(-1) ?? "0"), ld.at(-1)!];
}
const PUNISH: Record<string, string> = { mute: "мут", warn: "варн", kick: "исключение", ban: "бан" };
const WHY: Record<string, string> = { many: "много сообщений", hard: "непонятно, как пользоваться", other: "нужен был другой бот", test: "просто пробовали" };
/** Возраст словами: «23», «мне 23», «23 года», «Маша, 23, Москва». Числа про другое («в 18 часов») не в счёт. */
export function ageIn(text: string): number | null {
  if (!text || text.length > 1000) return null;
  const n = "(?<![\\d.,:])([1-9]\\d)(?!\\d)", end = "(?=\\s*(?:$|[,.!?;)\\n]))";
  const m = text.match(new RegExp(`^[^\\p{L}\\p{N}]*${n}[^\\p{L}\\p{N}]*$`, "um")) ?? text.match(new RegExp(`${n}\\s*(?:лет|годик|года?(?![а-яё])|г\\.)`, "iu")) ??
    text.match(new RegExp(`(?:мне|возраст)\\s*(?:[:=]|[-–—])?\\s*(?:уже |полных |есть )?${n}${end}`, "iu")) ?? text.match(new RegExp(`,\\s*([1-9]\\d)\\s*(?=,|$|\\n)`, "u")) ??
    text.match(/^[^\p{L}]*\p{Lu}\p{Ll}+\s+([1-9]\d)(?=\s*$|\s*\n|\s+\p{Lu})/u); // «Диана 23 Казань»
  return m ? Number(m[1]) : null;
}
const days = (n: number) => `${n} ${plural(n, "день", "дня", "дней")}`;

export class Warden {
  /** Отправка с кнопками, ссылка в личку с меткой и номер владельца: подключает bot.ts. */
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();
  link: (ref: string) => Promise<string> = () => Promise.resolve("");
  owner: () => Promise<number> = () => Promise.resolve(0);
  constructor(private c: ChatModule, private st: Store) {}
  private now = () => this.c.clock();

  // ---------------- варны и лестница ----------------

  /** Варн со всеми последствиями. by = 0 - выдал бот. */
  async warn(peer: number, by: number, target: number, why: string, minutes: number | null = null): Promise<View> {
    const r = await this.st.warn(peer, target, 1, by, why, minutes), ld = (await this.st.chat(peer)).ext?.ld;
    const who = await this.c.link(target), n = r.kick ? r.limit : r.warns, s = stepOf(ld, n, r.limit), out = s === "kick" || s === "ban";
    this.c.log(peer, by, target, r.kick ? "warnkick" : "warn", why);
    let tail = "";
    if (s === "ban") await this.st.banSet(peer, target, true, 0, why || "варны", by);
    if (out) {
      const ok = await this.c.kick(peer, target).then(() => true).catch(() => false);
      tail = ok ? (s === "ban" ? " и получает бан" : " и исключён из беседы") : ". Исключить не могу: дайте мне права администратора";
    } else if (Number(s)) {
      await this.st.mute(peer, target, Number(s));
      tail = `, мут на ${humanMinutes(Number(s))}`;
    }
    const text = r.kick
      ? `⛔ ${who} получил ${r.limit}/${r.limit} варнов${tail}.${out ? "" : " Счёт варнов начинается заново."}`
      : `⚠ ${who}: варн ${r.warns}/${r.limit}${tail}${r.minutes ? `, сгорит через ${humanMinutes(r.minutes)}` : ""}.`;
    return this.appealable(peer, by, target, s === "ban" ? "ban" : s === "kick" ? "kick" : "warn", why, `${text}${why ? `\n📝 Причина: ${why}` : ""}`);
  }

  /** Нарушение поймал бот: сообщение уже удалено, теперь варн или мут, если админ так настроил. l - ссылка, m - мат, w - запретное слово. */
  async hit(m: IncomingMessage, ext: ChatExt | undefined, k: "l" | "m" | "w", gone = true): Promise<void> {
    const a = ext?.act?.[k], why = { l: "ссылка", m: "мат", w: "запретное слово" }[k];
    if (!a && gone && ext?.dw !== false) await this.told(m.peer_id, m.from_id, `${{ l: "🔗", m: "🤬", w: "🚫" }[k]} ${await this.c.link(m.from_id)}, сообщение удалено! Причина: ${why}`);
    if (a === "w") await this.send(m.peer_id, await this.warn(m.peer_id, 0, m.from_id, why));
    if (a === "m") {
      await this.st.mute(m.peer_id, m.from_id, WARD.mute);
      this.c.log(m.peer_id, 0, m.from_id, "mute", `${humanMinutes(WARD.mute)} ${why}`);
      await this.send(m.peer_id, await this.appealable(m.peer_id, 0, m.from_id, "mute", why, `🔇 ${await this.c.link(m.from_id)} в муте на ${humanMinutes(WARD.mute)}.\n📝 Причина: ${why}`));
    }
  }

  private lately = new Map<string, number>();
  /** Почему удалил: одному человеку не чаще раза в 10 минут, остальное удаляем молча. */
  private async told(peer: number, user: number, text: string): Promise<void> {
    const k = `${peer}:${user}`, now = this.now(), fresh = (t?: number) => !!t && now - t < WARD.told;
    if (fresh(this.lately.get(k))) return;
    if (this.lately.size > 5000) this.lately.clear();
    this.lately.set(k, now);
    if (fresh((await this.st.chatMember(peer, user)).ext?.dt)) return;
    await this.st.memberExt(peer, user, { dt: now });
    await this.c.say(peer, text);
  }

  // ---------------- обжалование ----------------

  /** Под наказанием кнопка «Не согласен»; исключённому она приходит в личку, если он открыл её боту. */
  async appealable(peer: number, by: number, target: number, kind: Appeal["kind"], why: string, text: string): Promise<View> {
    if ((await this.st.chat(peer)).ext?.apl === false) return { text };
    const i = await this.st.aplNew(peer, target, by, kind, why).catch((e) => (console.error("appeal", e), 0));
    if (!i) return { text };
    const kb = inline([[btn.cb("⚖ Не согласен", { a: "ap", i })]]);
    if (kind === "kick" || kind === "ban") {
      await this.send(target, { text: `⚖ Вас исключили из беседы${await this.title(peer)}.${why ? `\nПричина: ${why}` : ""}\n\nСчитаете, что это ошибка? Объясните админам, как было.`, kb }).catch(() => {});
      return { text };
    }
    return { text, kb };
  }

  private async title(peer: number): Promise<string> {
    const t = (await this.st.chat(peer)).title;
    return t ? ` «${t.replace(/[\[\]|@*]/g, "")}»` : "";
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.a === "why") return this.whyAnswer(u, Number(p.p), String(p.k));
    if (p.a === "ag") return this.ageAnswer(u, isChat(peer) ? peer : Number(p.c), Number(p.w), !!Number(p.y), String(p.n ?? ""));
    const a = await this.st.aplGet(Number(p.i));
    if (!a) throw new GameError("Прошло больше недели: обжаловать уже нельзя.");
    if (p.a === "apy") return this.decide(u, a, !!Number(p.y));
    if (a.user_id !== u) return { text: "", snack: "Эта кнопка для того, кого наказали" };
    if (a.state !== "new") return { text: "", snack: a.state === "sent" ? "Объяснение уже у админов" : "Решение уже принято" };
    const v = await this.ask(u, a);
    if (!isChat(peer)) return v;
    try {
      await this.send(u, v);
      return { text: "", snack: "⚖ Напишите мне в личку, как всё было" };
    } catch {
      return { text: "⚖ Объяснение принимаю в личке. Откройте её кнопкой и напишите, как всё было.", note: true, kb: inline([[btn.link("⚖ Написать объяснение", await this.link(`apel_${a.id}`))]]) };
    }
  }

  /** Ждём объяснение следующим сообщением в личке. */
  async ask(u: number, a: Appeal): Promise<View> {
    await this.st.kvSet(`panel:${u}`, JSON.stringify({ peer: a.peer_id, k: "apl", i: a.id, at: this.now() }));
    return { text: [`⚖ Обжалование: ${PUNISH[a.kind]}${await this.title(a.peer_id)}`, ...(a.why ? [`Причина: ${a.why}`] : []), "", "Напишите одним сообщением, как всё было. Его прочтут админы беседы и решат.", "", "Жду час. Передумали: «отмена»."].join("\n") };
  }
  /** Пришли в личку по ссылке из беседы. */
  async open(u: number, id: number): Promise<View> {
    const a = await this.st.aplGet(id);
    if (!a || a.user_id !== u || a.state !== "new") throw new GameError("Обжаловать здесь нечего: ссылка чужая или решение уже принято.");
    return this.ask(u, a);
  }

  /** Текст в личке, которого ждали. null - ждали слишком давно, это обычное сообщение. */
  async explain(u: number, x: { i?: number; at: number }, raw: string): Promise<View | null> {
    if (this.now() - x.at > WARD.explain) return null;
    const t = raw.replace(/[\[\]|@*]/g, " ").trim();
    if (/^(отмена|отменить|стоп)$/i.test(t)) return { text: "✖ Хорошо, без обжалования. Передумаете: кнопка под наказанием работает неделю." };
    const a = await this.st.aplSend(Number(x.i), u, t.slice(0, 1000));
    if (!a) return { text: "⚖ Объяснение уже отправлено или решение принято." };
    const who = await this.c.link(u), by = a.by_id ? await this.c.link(a.by_id) : "бот";
    const n = await this.toAdmins(a.peer_id, () => ({
      text: [`⚖ ${who} не согласен с наказанием`, "", `Что: ${PUNISH[a.kind]}`, `Кто выдал: ${by}`, ...(a.why ? [`Причина: ${a.why}`] : []), "", `💬 ${a.body}`].join("\n"),
      kb: inline([[btn.cb("✅ Снять", { a: "apy", i: a.id, y: 1 }, "positive"), btn.cb("❌ Оставить", { a: "apy", i: a.id, y: 0 }, "negative")]]),
    }), u);
    return { text: n ? "⚖ Передал админам беседы. О решении напишу сюда." : "⚖ Записал, но админам этой беседы я пока писать не могу: они не открыли мне личку. Напишите им сами." };
  }

  private async decide(u: number, a: Appeal, yes: boolean): Promise<View> {
    if (u === a.user_id) throw new GameError("Своё наказание судить нельзя.");
    await this.c.need(a.peer_id, u, a.kind);
    const d = await this.st.aplDone(a.id, u, yes);
    if (!d) return { text: "⚖ Решение по этому случаю уже принято." };
    const who = await this.c.link(a.user_id);
    if (yes) {
      if (a.kind === "mute" || a.kind === "warn") await this.st.mute(a.peer_id, a.user_id, 0);
      if (a.kind === "warn") await this.st.warn(a.peer_id, a.user_id, -1);
      if (a.kind === "ban") await this.st.banSet(a.peer_id, a.user_id, false, 0, "", u);
      this.c.log(a.peer_id, u, a.user_id, a.kind === "ban" ? "unban" : a.kind === "warn" ? "unwarn" : "unmute", "обжалование");
    }
    const back = a.kind === "ban" || a.kind === "kick";
    await this.send(a.user_id, { text: yes ? `⚖ Админы согласились с вами: ${PUNISH[a.kind]} снят${a.kind === "kick" ? "о" : ""}.${back ? " Попросите пригласить вас обратно." : ""}` : `⚖ Админы оставили наказание в силе: ${PUNISH[a.kind]}.` }).catch(() => {});
    if (yes) await this.c.say(a.peer_id, `⚖ Обжалование принято. ${who}: ${PUNISH[a.kind]} снят${a.kind === "kick" ? "о, можно пригласить обратно" : ""}.`);
    return { text: yes ? `✅ Снято: ${PUNISH[a.kind]}, ${who}.${back ? " Пригласите человека обратно." : ""}` : `❌ Оставили: ${PUNISH[a.kind]}, ${who}.` };
  }

  /** Одно сообщение всем админам беседы, кому можно писать. Возвращает, скольким дошло. */
  async toAdmins(peer: number, make: (admin: number) => View, except = 0): Promise<number> {
    const c = await this.st.chat(peer), ids = [...new Set([...c.admins, ...(c.ext?.linked ?? [])])].filter((x) => x !== except && x > 0).slice(0, 10), t = await this.title(peer);
    const r = await Promise.all(ids.map((id) => {
      const v = make(id);
      return this.send(id, { ...v, text: `🔒 Беседа${t}\n\n${v.text}` }).then(() => 1).catch(() => 0);
    }));
    return r.reduce((a: number, b) => a + b, 0);
  }

  // ---------------- возраст новичка ----------------

  /** Чем назвать возраст: обычно как удобно, админ может оставить только голосовое. */
  private how = (v?: number) => v ? "голосовым сообщением" : "голосовым или текстом";

  /** Новичок: ждём возраст. Строка уйдёт в приветствие. */
  async ageStart(peer: number, user: number, ext: ChatExt | undefined): Promise<string | null> {
    if (!ext?.age) return null;
    const m = await this.st.chatMember(peer, user);
    if (m.awards?.some((a) => a.n === AGE_AWARD) || (await this.c.perms(peer, user)).rank >= 1) return null;
    await this.st.memberExt(peer, user, { ag: new Date(this.now()).toISOString() });
    return this.ageAsk(ext.age.v);
  }
  /** Просьба, когда рассказ о себе не нужен. О сроке напомню отдельно и заранее. */
  ageAsk = (v?: number) => v ? "🎙 Назовите свой возраст голосовым сообщением." : "🎙 Назовите свой возраст: «мне 23» или голосовым.";

  /** Возраст от того, кого ждём: зовём админа решить. */
  async heard(m: IncomingMessage, text: string, only?: number): Promise<void> {
    const voice = !!m.attachments?.some((a) => a.type === "audio_message"), n = voice || only ? null : ageIn(text);
    if (!voice && n === null) return;
    const x = await this.st.chatMember(m.peer_id, m.from_id);
    if (!x.ext?.ag) return;
    const n0 = String(this.now()), peer = m.peer_id, w = m.from_id, who = await this.c.link(w);
    await this.st.memberExt(peer, w, { ag: null, av: n0 });
    const kb = (c?: number) => inline([[1, 0].map((y) => btn.cb(y ? "✅ Есть 18" : "❌ Исключить", { a: "ag", w, y, n: n0, ...(c ? { c } : {}) }, y ? "positive" : "negative"))]);
    const what = voice ? `🎙 ${who}: возраст назван голосовым.` : `📝 ${who}: возраст ${n}, со слов новичка.`;
    // решают админы в личке; беседу зовём, только если написать некому
    if (await this.toAdmins(peer, () => ({ text: `${what}\n\n${voice ? "Послушайте его в беседе и решите" : "Решите"}: оставить или исключить?`, kb: kb(peer) }))) return;
    await this.send(peer, { text: `${what}\n\nАдмины, ${voice ? "послушайте и " : ""}решите.`, kb: kb() });
  }

  /** Два админа нажали разом: решает первый. */
  private deciding = new Set<string>();
  private async ageAnswer(u: number, peer: number, who: number, yes: boolean, n = ""): Promise<View> {
    if (!isChat(peer)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.c.need(peer, u, "kick");
    const k = `${peer}:${who}`, done = { text: `🎙 ${await this.c.link(who)}: здесь уже решили.` };
    if (this.deciding.has(k)) return done;
    this.deciding.add(k);
    try {
      const av = (await this.st.chatMember(peer, who)).ext?.av;
      if (!av || (n && av !== n)) return done;
      await this.st.memberExt(peer, who, { av: null });
      if (yes) return { text: await this.ageOk(peer, u, who) };
      const ok = await this.c.kick(peer, who).then(() => true).catch(() => false);
      if (ok) this.c.log(peer, u, who, "kick", "возраст");
      else await this.st.memberExt(peer, who, { av }); // не вышло: решение ещё впереди
      return { text: ok ? `👢 ${await this.c.link(who)}: исключение по возрасту.` : "Исключить не могу: дайте мне права администратора." };
    } finally {
      this.deciding.delete(k);
    }
  }

  private async ageOk(peer: number, u: number, who: number): Promise<string> {
    await this.st.memberExt(peer, who, { ag: null, av: null });
    if (!(await this.st.chatMember(peer, who)).awards?.some((a) => a.n === AGE_AWARD)) await this.st.awardPut(peer, who, { n: AGE_AWARD, d: 1, by: u, w: "возраст подтверждён" }, 0, this.now());
    return `🔞 ${await this.c.link(who)}: возраст подтверждён, в карточке награда «${AGE_AWARD}».`;
  }

  // ---------------- по расписанию ----------------

  async sweep(): Promise<number> {
    let n = 0;
    for (const { peer, ext } of await this.st.wardChats()) {
      if (ext.age) n += await this.ageSweep(peer, ext.age).catch((e) => (console.error("age", peer, e), 0));
      if (ext.aq) n += await this.introSweep(peer, ext.aq).catch((e) => (console.error("intro", peer, e), 0));
      if (ext.sl) n += await this.silentSweep(peer, ext.sl).catch((e) => (console.error("silent", peer, e), 0));
    }
    return n;
  }

  /** ag: время входа; «!время» - уже напомнили. */
  private async ageSweep(peer: number, age: { h: number; k?: number; v?: number }): Promise<number> {
    const now = this.now(), late: number[] = [], out: number[] = [];
    for (const r of await this.st.extList(peer, "ag", 200)) {
      const v = String(r.v), told = v[0] === "!", t = Date.parse(told ? v.slice(1) : v);
      if (!told && now >= t + age.h * H) late.push(r.user_id);
      if (told && now >= t + WARD.ageMore) out.push(r.user_id);
    }
    const names = async (ids: number[]) => (await Promise.all(ids.map((x) => this.c.link(x)))).join(", ");
    // срок пошёл, только когда напоминание дошло: без него никого не исключаем
    if (late.length && await this.c.say(peer, `🎙 ${await names(late)}\n\nЖдём ваш возраст ${this.how(age.v)}. ${age.k ? "Через 12 часов без него придётся попрощаться." : "Через 12 часов позову админов."}`, true)) for (const x of late) await this.st.memberExt(peer, x, { ag: `!${new Date(now).toISOString()}` });
    if (!out.length) return late.length;
    for (const x of out) await this.st.memberExt(peer, x, { ag: null });
    if (age.k) {
      const gone: number[] = [];
      for (const x of out) if (await this.c.kick(peer, x).then(() => true).catch(() => false)) gone.push(x), this.c.log(peer, 0, x, "kick", "без возраста");
      if (gone.length) await this.c.say(peer, `🚪 Не назвали возраст и покинули беседу: ${await names(gone)}`);
    } else {
      const list = await names(out);
      await this.toAdmins(peer, () => ({ text: `🎙 Не назвали возраст: ${list}\n\nРешать вам: «кик» ответом или «Эль, возраст» ответом, если всё в порядке.` }));
    }
    return late.length + out.length;
  }

  /** Новичок без анкеты в беседе, где она обязательна: начинаем отсчёт. */
  async introStart(peer: number, user: number, ext: ChatExt | undefined): Promise<void> {
    if (!ext?.aq || (await this.st.cardOf(peer, user)).about || (await this.c.perms(peer, user)).rank >= 1) return;
    await this.st.memberExt(peer, user, { aq: `0|${new Date(this.now()).toISOString()}` });
  }

  private async introSweep(peer: number, q: { n: number; k?: 1; at: string }): Promise<number> {
    const now = this.now(), due = new Map<number, number[]>(), out: number[] = [];
    for (const r of await this.st.extList(peer, "aq", 200)) {
      const [c, at] = String(r.v).split("|"), n = Number(c), t = Date.parse(at), end = n >= q.n;
      const stale = !n && t < Date.parse(q.at);
      if (!stale && now < t + (end ? INTRO.last : n ? INTRO.next : INTRO.first)) continue;
      const m = stale ? null : await this.st.cardOf(peer, r.user_id);
      if (!m || m.about || (await this.c.perms(peer, r.user_id)).rank >= 1) await this.st.memberExt(peer, r.user_id, { aq: null });
      else if (!end) due.set(n + 1, [...(due.get(n + 1) ?? []), r.user_id]);
      else if (!m.ext?.aw || Date.parse(m.ext.aw) < now) out.push(r.user_id); // нажал «О себе» и пишет: подождём
    }
    const names = async (ids: number[]) => (await Promise.all(ids.map((x) => this.c.link(x)))).join(", "), at = new Date(now).toISOString();
    let sent = 0;
    for (const [n, all] of due) for (let i = 0; i < all.length; i += 20) {
      const ids = all.slice(i, i + 20), last = n >= q.n;
      const text = [`📝 ${await names(ids)}`, "", last ? "Последнее напоминание: анкета всё ещё пустая." : "Расскажите о себе: как зовут, откуда, чем увлекаетесь.",
        "Нажмите кнопку или напишите: «+о себе» и дальше ваш рассказ.", ...(last ? ["", q.k ? "Через 12 часов без анкеты придётся попрощаться." : "Через 12 часов без анкеты позову админов."] : [])].join("\n");
      // счёт идёт, только когда напоминание дошло
      if (!await this.c.say(peer, text, true, inline([[btn.cb("📝 О себе", { a: "anq" }, "primary")]]))) continue;
      sent += ids.length;
      for (const x of ids) await this.st.memberExt(peer, x, { aq: `${n}|${at}`, aw: autoMark(now) });
    }
    if (!out.length) return sent;
    const gone: number[] = [], stay: number[] = [];
    for (const x of out) {
      await this.st.memberExt(peer, x, { aq: null });
      const ok = !!q.k && await this.c.kick(peer, x).then(() => true).catch(() => false);
      if (ok) this.c.log(peer, 0, x, "kick", "без анкеты");
      (ok ? gone : stay).push(x);
    }
    if (gone.length) await this.c.say(peer, `🚪 Не рассказали о себе и покинули беседу: ${await names(gone)}\n\nВернуться можно по приглашению.`);
    if (stay.length) {
      const list = await names(stay);
      await this.toAdmins(peer, () => ({ text: `📝 Не заполнили анкету после ${q.n} напоминаний: ${list}\n\n${q.k ? "Исключить не вышло: проверьте мои права администратора." : "Решать вам: «кик» ответом на сообщение."}` }));
    }
    return sent + out.length;
  }

  /** Обязательная анкета: n напоминаний, 0 - выключить. */
  async setIntro(peer: number, n: number, k: boolean): Promise<string> {
    if (n && (n < 2 || n > 3)) throw new GameError("Напоминаний может быть два или три.");
    const was = (await this.c.extra.ext(peer)).aq;
    await this.c.extra.setExt(peer, { aq: n ? { n, ...(k ? { k: 1 as const } : {}), at: was?.at ?? new Date(this.now()).toISOString() } : null });
    return n ? `📝 Анкета новичка обязательна. Напомню ${n} раза за первые сутки с небольшим, потом ещё через 12 часов ${k ? "исключу" : "позову админов"}. Тех, кто уже в беседе, не трогаю.` : "📝 Анкета теперь по желанию.";
  }

  /** Раз в d дней: предупредить молчунов, через сутки прислать админам список с кнопкой. Сам бот никого не исключает. */
  private async silentSweep(peer: number, sl: { d: number; at: string; w?: string }): Promise<number> {
    const now = this.now(), iso = new Date(now).toISOString();
    if (!sl.w) {
      if (now < Date.parse(sl.at) + sl.d * DAY) return 0;
      const l = await this.c.tools.massList(peer, "silent", sl.d);
      await this.c.extra.setExt(peer, { sl: { d: sl.d, at: iso, ...(l.length ? { w: iso } : {}) } });
      if (l.length) await this.c.say(peer, `⏳ ${(await Promise.all(l.slice(0, 30).map((x) => this.c.link(x.id)))).join(", ")}\n\nВас не слышно ${days(sl.d)}. Напишите хоть слово за сутки: потом список молчунов уйдёт админам.`, true);
      return l.length;
    }
    if (now < Date.parse(sl.w) + WARD.wait) return 0;
    await this.c.extra.setExt(peer, { sl: { d: sl.d, at: iso } });
    const l = await this.c.tools.massList(peer, "silent", sl.d);
    if (!l.length) return 0;
    const names = (await Promise.all(l.slice(0, 30).map((x) => this.c.link(x.id)))).join("\n");
    const sent = await this.toAdmins(peer, (id) => ({
      text: `⏳ Молчат дольше ${days(sl.d)} и не ответили на предупреждение: ${l.length}\n\n${names}`,
      kb: inline([[btn.cb("👢 Исключить всех", { a: "mk", k: "silent", d: sl.d, o: id, c: peer }, "negative")], [btn.cb("Пусть остаются", { a: "mkN", o: id })]]),
    }));
    if (!sent) await this.c.say(peer, `⏳ Молчунов осталось: ${l.length}. Админы, решайте: «Эль, кик молчунов ${sl.d}».`);
    return l.length;
  }

  // ---------------- бота убрали ----------------

  /** Спросить того, кто звал: один раз на уход. */
  async gone(peer: number, by = 0): Promise<void> {
    const ext = await this.c.extra.ext(peer), who = ext.inv ?? by;
    if (ext.gone || !(who > 0)) return;
    await this.c.extra.setExt(peer, { gone: true });
    const b = (k: string, l: string) => btn.cb(l, { a: "why", k, p: peer });
    await this.send(who, {
      text: `👋 Меня убрали из беседы${await this.title(peer)}. Без обид, но подскажите, что было не так? Одно нажатие поможет мне стать лучше.`,
      kb: inline([[b("many", "💬 Много сообщений")], [b("hard", "🤔 Непонятно, как пользоваться")], [b("other", "🔁 Нужен был другой бот")], [b("test", "🙂 Просто пробовали")]]),
    }).catch(() => {});
  }

  private async whyAnswer(u: number, peer: number, k: string): Promise<View> {
    if (!WHY[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const x = await this.c.extra.ext(peer);
    if (x.inv && x.inv !== u) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const o = await this.owner();
    if (o && o !== u) await this.send(o, { text: `📮 Бота убрали из беседы${await this.title(peer)} №${peer - CHAT_PEER}.\nПричина: ${WHY[k]}.` }).catch(() => {});
    return { text: `Спасибо, учту: ${WHY[k]}.\n\nЗахотите вернуть: настройки и награды беседы сохранились.${k === "many" ? "\nЛишнее убирается: «Эль, настройки», раздел «Общение»." : ""}` };
  }

  // ---------------- команды ----------------

  /** null - это не про порядок. */
  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const s = this.c.cleanReason(text).toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim(), peer = m.peer_id, u = m.from_id;
    if (s === "возраст") {
      const t = this.c.target(m, text);
      if (!t || t < 0) throw new GameError("Ответьте на сообщение человека: «Эль, возраст». Он получит награду «18+».");
      await this.c.need(peer, u, "kick");
      return { text: await this.ageOk(peer, u, t) };
    }
    let r = s.match(/^возраст(?: (голосом|текстом|спрашивать))? (выкл|\d{1,2})$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      return { text: await this.setAge(peer, r[2] === "выкл" ? 0 : Number(r[2]), r[1] === "голосом" ? 1 : r[1] === "текстом" ? 0 : undefined) };
    }
    r = s.match(/^анкета новичка (выкл|[23])( админам)?$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      return { text: await this.setIntro(peer, r[1] === "выкл" ? 0 : Number(r[1]), !r[2]) };
    }
    r = s.match(/^автокик молчунов (выкл|\d{1,3})$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      return { text: await this.setSilent(peer, r[1] === "выкл" ? 0 : Number(r[1])) };
    }
    r = s.match(/^причина удаления (вкл|выкл)$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { dw: r[1] === "выкл" ? false : null });
      return { text: r[1] === "вкл" ? "💬 Удалю мат, ссылку или запретное слово и напишу почему. Одному человеку не чаще раза в 10 минут." : "💬 Буду удалять молча." };
    }
    r = s.match(/^жалобы (вкл|выкл)$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { apl: r[1] === "выкл" ? false : null });
      return { text: r[1] === "вкл" ? "⚖ Под наказаниями кнопка «Не согласен»: объяснение придёт админам в личку." : "⚖ Кнопки «Не согласен» под наказаниями больше нет." };
    }
    r = s.match(/^лестница(?: (.+))?$/);
    if (r) {
      await this.c.need(peer, u, "settings");
      if (!r[1]) return { text: this.ladderText((await this.st.chat(peer)).ext?.ld, (await this.st.chat(peer)).warn_limit) };
      if (r[1] === "выкл") {
        await this.setLadder(peer, null);
        return { text: "⚖ Лестница выключена: на последнем варне исключаю, до него только считаю." };
      }
      const ld = r[1].split(" ").slice(0, 10).map((x) => /^(кик|исключить)$/.test(x) ? "kick" : x === "бан" ? "ban" : /^(нет|0|-)$/.test(x) ? "0" : String(parseDuration(x) ?? "?"));
      if (ld.includes("?")) throw new GameError("По слову на каждый варн: «лестница 1ч 1д бан». Можно: срок мута, «нет», «кик», «бан».");
      await this.setLadder(peer, ld);
      return { text: this.ladderText(ld, (await this.st.chat(peer)).warn_limit) };
    }
    return null;
  }

  ladderText(ld: string[] | undefined, limit: number): string {
    return ["⚖ Лестница наказаний", "", ...Array.from({ length: limit }, (_, i) => `      варн ${i + 1}: ${stepName(stepOf(ld, i + 1, limit))}`), "", "Своя: «лестница 1ч 1д бан», по слову на каждый варн."].join("\n");
  }
  /** Лестница задаёт и лимит варнов: сколько ступеней, столько и варнов. */
  async setLadder(peer: number, ld: string[] | null): Promise<void> {
    if (ld) await this.st.chatSet(peer, "warn_limit", String(Math.max(1, Math.min(10, ld.length))));
    await this.c.extra.setExt(peer, { ld });
  }
  /** Число варнов до исключения: если наказания расписаны, подгоняем и их. */
  async setLimit(peer: number, n: number): Promise<void> {
    const ld = (await this.st.chat(peer)).ext?.ld;
    if (ld?.length) await this.setLadder(peer, fitLadder(ld, n));
    else await this.st.chatSet(peer, "warn_limit", String(n));
  }
  async setAge(peer: number, h: number, only?: number): Promise<string> {
    if (!h) {
      await this.c.extra.setExt(peer, { age: null });
      return "🎙 Возраст больше не спрашиваю.";
    }
    const was = (await this.c.extra.ext(peer)).age, k = was?.k, v = only ?? was?.v;
    await this.c.extra.setExt(peer, { age: { h, ...(k ? { k } : {}), ...(v ? { v } : {}) } });
    return `🎙 Новичок называет возраст ${this.how(v)} за ${h} ч. Потом напомню и ${k ? "через 12 часов исключу" : "через 12 часов позову админов"}. Тех, кто уже в беседе, не трогаю.`;
  }
  async setSilent(peer: number, d: number): Promise<string> {
    if (d > 365) throw new GameError("Срок до 365 дней.");
    await this.c.extra.setExt(peer, { sl: d ? { d, at: new Date(this.now()).toISOString() } : null });
    return d ? `⏳ Раз в ${days(d)} предупрежу тех, кто всё это время молчал, а через сутки пришлю админам список с кнопкой. Сам никого не исключу.` : "⏳ Чистку молчунов по расписанию выключил.";
  }
}
