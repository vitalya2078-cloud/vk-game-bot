// Викторина беседы: один вопрос на две минуты. Живёт одной карточкой: подсказки и ответ появляются в ней же.
// Не успели - по расписанию карточка сама показывает ответ. Вопросы общие с марафоном, эльтарские только тем, у кого есть герой.

import { habit } from "./habit.ts";
import { rpBare } from "./rp.ts";
import { modWord } from "./speech.ts";
import type { View } from "./bot.ts";
import { FREE, needName, own } from "./call.ts";
import type { ChatModule } from "./chat.ts";
import { normAnswer } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { WIN, winSparks } from "./glue.ts";
import { QUIZ_GOLD, QUIZ_SECONDS } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import { BANK } from "./quizbank.ts";
import { parseChoice, pool, PRICES, priceOf, topicOf, TOPICS } from "./quizcat.ts";
import { legible, quizCard } from "./letopis.ts";
import type { Store } from "./store.ts";
import { btn, type Button, fmt, inline, type Payload, tag } from "./vk.ts";

/** last - сколько прошлых вопросов помним; hints - сколько подсказок, каждая открывает одну букву и приходит сама раз в QUIZ_SECONDS; give - через сколько секунд сдаться может любой; daily - верных ответов с наградой в день */
export const VQ = { miss: 8, last: 120, hints: 5, give: 30, daily: 20 };
/** by - кто спросил; i - вопрос; o - открытые места в ответе; h - подсказок дано; t - когда спросили. Цена и тема - по номеру вопроса (quizcat.ts). */
export interface QuizState { by: number; i: number; o: number[]; h: number; t: number }
/** Очки викторины за день в беседе: кто сколько набрал. */
const pointsKey = (peer: number, day: string) => `vqp:${peer}:${day}`;

export const quizOf = (i: number): { q: string; a: string[] } => BANK[i] ?? BANK[0];
export const quizRight = (i: number, text: string): boolean => {
  const said = normAnswer(text).replace(/^(?:это|ответ|наверное|может|думаю)(?: это)? /, ""), w = said.split(" ");
  if (!said) return false;
  return quizOf(i).a.map(normAnswer).some((a) => a === said || near(a, said) || (a.length > 3 && !/\d/.test(a) && w.length <= 3 && !w.includes("не") && !w.includes("или") && ` ${said} `.includes(` ${a} `)));
};
/** Одна опечатка в длинном слове: «канбера», «микроскап». */
function near(a: string, b: string): boolean {
  if (a.length < 6 || /\d/.test(a) || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** Похоже на ответ, а не на разговор: одно-два слова не из болтовни и не команда. */
const CHAT = /^(?:да|нет|не|ага|угу|ок|окей|хз|не знаю|привет|всем привет|пока|лол|кек|ха+|ха(?: ?ха)*х?|(?:ах)+а?|ого|ну|че|что|чего|кто|как|где|спасибо|пж|го|блин|жесть|круто|класс|легко|сложно|сдаюсь|\+|щас|сейчас|погоди|стоп|эль|дальше|ладно|понял|ясно|точно|верно)$/;
const OTHER = /^(?:меню|игры|досуг|помощь|справка|команды|настройки|правила|репорт|реп|админы|викторина|проверка|переезд|коротко|сокращения|начать|старт)(?: |$)/;
export function guess(text: string): boolean {
  const s = normAnswer(text);
  return !!s && s.length <= 30 && s.split(" ").length <= 2 && !/[?\n]/.test(text) && !CHAT.test(s) && habit(s) === s && !needName(text, false) && !FREE.has(s) && !modWord(s) && !OTHER.test(s) && !rpBare(text, true);
}
const SIGN = /[\p{L}\p{N}]/u;
const word = (i: number) => quizOf(i).a[0].toUpperCase();
const hidden = (s: QuizState) => [...word(s.i)].flatMap((c, j) => (SIGN.test(c) && !s.o.includes(j) ? [j] : []));
const mask = (s: QuizState) => [...word(s.i)].map((c, j) => (!SIGN.test(c) ? (c === " " ? "  " : c) : s.o.includes(j) ? c : "▪")).join(" ");
/** «5 букв»: сколько букв и цифр в ответе. */
const letters = (i: number) => {
  const n = [...word(i)].filter((c) => SIGN.test(c)).length, d = n % 10, h = n % 100;
  return `${n} ${d === 1 && h !== 11 ? "буква" : d >= 2 && d <= 4 && (h < 12 || h > 14) ? "буквы" : "букв"}`;
};
const HINT = /^(?:подсказка|подскажи|подскажите)$/, GIVE = /^(?:сдаюсь|сдаемся|сдаёмся|викторина стоп|стоп викторина)$/;

export class ChatQuiz implements Pack {
  readonly id = "vq";
  /** подключает бот */
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.reject(new Error("нет отправки"));
  drop: (peer: number, slot: string) => Promise<unknown> = () => Promise.resolve();
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    if (x.t === "викторина") return this.start(x.u, x.peer);
    if (/^(?:викторина команды|викторина командами|командная викторина)$/.test(x.t)) return this.lobby(x.peer);
    if (/^(?:викторина конец|викторина закончить|конец викторины)$/.test(x.t)) return this.teamEnd(x.peer);
    if (/^(?:викторина темы|темы викторины|викторина категории)$/.test(x.t)) return this.menu();
    if (/^(?:очки викторины|викторина очки|счет викторины|викторина счет)$/.test(x.t.replace(/ё/g, "е"))) return this.points(x.peer);
    const w = x.t.replace(/ё/g, "е").split(" ");
    if (w[0] === "викторина" && w.length <= 4) {
      const ch = parseChoice(w.slice(1));
      if (ch.topic || ch.price) return this.start(x.u, x.peer, ch.topic, ch.price);
    }
    return null;
  }
  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "menu") return this.menu();
    if (p.k === "tm") return this.lobby(peer, false);
    if (p.k === "jr" || p.k === "jb") return this.join(peer, u, p.k === "jr" ? "r" : "b");
    if (p.k === "tgo") return this.teamGo(u, peer);
    if (p.k === "tend") return this.teamEnd(peer);
    if (p.k === "tp") return this.prices(String(p.x ?? ""));
    if (p.k === "new" || p.k === "go") {
      if ((await this.c.extra.prepare(peer, "викторина")).off) return { text: "", snack: "Викторину в беседе отключили" };
      const wait = await this.c.order.blocked(peer, u, "викторина");
      const topic = TOPICS.some((t) => t.k === p.x) ? String(p.x) : undefined, price = PRICES.includes(Number(p.v) as 100) ? Number(p.v) : undefined;
      return wait ? { text: "", snack: wait.slice(0, 90) } : this.start(u, peer, topic, price);
    }
    const t = await this.st.tblGet<QuizState>(peer, "quiz");
    if (!t || t.id !== Number(p.c)) return { text: "", snack: "Этот вопрос уже закрыт" };
    if (p.k === "hint") return this.hint(t);
    if (p.k === "give") return this.give(u, t);
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  private b(label: string, k: string, c = 0, color?: Button["color"], extra: Payload = {}): Button {
    return btn.cb(label, { a: "pk", m: this.id, k, ...(c ? { c } : {}), ...extra }, color);
  }
  private again = () => inline([[this.b("▶ Ещё вопрос", "new", 0, "positive"), this.b("📚 Выбрать тему", "menu")]]);

  /** Выбор темы: семь тем и «любая». */
  private menu(): View {
    const all = [...TOPICS.map((t) => this.b(`${t.e} ${t.n}`, "tp", 0, undefined, { x: t.k })), this.b("🎲 Любая тема", "tp", 0, undefined, { x: "any" })];
    return {
      text: ["📚 Викторина: выберите тему", "", "Потом цену вопроса: чем дороже, тем труднее и больше награда.", "Текстом: «викторина география 300»."].join("\n"),
      kb: inline([all.slice(0, 2), all.slice(2, 4), all.slice(4, 6), all.slice(6, 8), [this.b("👥 Играть командами", "tm", 0, "primary")]]), fresh: true,
    };
  }

  // ---------- командами: красные против синих ----------
  private teamLine = (n: string, ids: number[], names: Map<number, string>) => `${n}: ${ids.length ? ids.map((u) => tag(names, u)).join(", ") : "пока никого"}`;
  /** Сбор команд или счёт, если игра уже идёт. */
  private async lobby(peer: number, fresh = true): Promise<View> {
    const t = (await this.c.extra.ext(peer)).vqt ?? { r: [], b: [], s: { r: 0, b: 0 } };
    const names = await this.c.names([...t.r, ...t.b]);
    return {
      text: [
        t.on ? "👥 Викторина командами идёт" : "👥 Викторина командами: выбирайте команду", "",
        this.teamLine("🔴 Красные", t.r, names), this.teamLine("🔵 Синие", t.b, names), "",
        ...(t.on ? [`Счёт: 🔴 ${t.s.r} 💎 : ${t.s.b} 💎 🔵`, "Верный ответ игрока приносит его команде цену вопроса."] : ["Когда в каждой команде есть хотя бы один человек, жмите «Начать»."]),
      ].join("\n"),
      kb: inline([[this.b("🔴 В красные", "jr", 0, "negative"), this.b("🔵 В синие", "jb", 0, "primary")], t.on ? [this.b("▶ Вопрос", "new", 0, "positive"), this.b("🏁 Закончить", "tend")] : [this.b("▶ Начать", "tgo", 0, "positive")]]),
      ...(fresh ? { fresh: true } : {}),
    };
  }
  private async join(peer: number, u: number, side: "r" | "b"): Promise<View> {
    const t = (await this.c.extra.ext(peer)).vqt ?? { r: [], b: [], s: { r: 0, b: 0 } };
    const other = side === "r" ? "b" : "r";
    await this.c.extra.setExt(peer, { vqt: { ...t, [side]: [...new Set([...t[side], u])], [other]: t[other].filter((x) => x !== u) } });
    return this.lobby(peer, false);
  }
  private async teamGo(u: number, peer: number): Promise<View> {
    const t = (await this.c.extra.ext(peer)).vqt;
    if (!t?.r.length || !t?.b.length) return { text: "", snack: "Нужен хотя бы один игрок в каждой команде" };
    if (!t.on) await this.c.extra.setExt(peer, { vqt: { ...t, s: { r: 0, b: 0 }, on: 1 } });
    return this.start(u, peer);
  }
  private async teamEnd(peer: number): Promise<View> {
    const t = (await this.c.extra.ext(peer)).vqt;
    if (!t?.on) return { text: "👥 Командная викторина сейчас не идёт. Начать: «викторина команды».", note: true };
    await this.c.extra.setExt(peer, { vqt: null });
    const win = t.s.r === t.s.b ? "🤝 Ничья!" : t.s.r > t.s.b ? "🏆 Победили 🔴 Красные!" : "🏆 Победили 🔵 Синие!";
    return { text: ["🏁 Викторина командами закончена", "", `Счёт: 🔴 ${t.s.r} 💎 : ${t.s.b} 💎 🔵`, win].join("\n"), kb: this.again(), fresh: true };
  }
  /** Верный ответ в командной игре: очки команде игрока. Строка для итога или пусто. */
  private async teamScore(peer: number, u: number, price: number): Promise<string> {
    const t = (await this.c.extra.ext(peer)).vqt;
    if (!t?.on) return "";
    const side = t.r.includes(u) ? "r" : t.b.includes(u) ? "b" : null;
    if (!side) return `👥 Счёт: 🔴 ${t.s.r} 💎 : ${t.s.b} 💎 🔵 (вы не в команде: «викторина команды»)`;
    const s = { ...t.s, [side]: t.s[side] + price };
    await this.c.extra.setExt(peer, { vqt: { ...t, s } });
    return `👥 ${side === "r" ? "🔴 Красным" : "🔵 Синим"} +${price} 💎. Счёт: 🔴 ${s.r} : ${s.b} 🔵`;
  }
  /** Выбор цены после темы. */
  private prices(topic: string): View {
    const t = TOPICS.find((x) => x.k === topic);
    return {
      text: [`${t ? `${t.e} ${t.n}` : "🎲 Любая тема"}: выберите цену`, "", "💎 100 - лёгкий, 200 - средний, 300 - трудный."].join("\n"),
      kb: inline([[...PRICES.map((v) => this.b(`💎 ${v}`, "go", 0, v === 300 ? "negative" : v === 200 ? "primary" : "positive", { ...(t ? { x: t.k } : {}), v }))], [this.b("◀ Темы", "menu")]]),
    };
  }
  /** Очки викторины за сегодня в беседе. */
  private async points(peer: number): Promise<View> {
    const day = mskDay(this.now()), map: Record<string, number> = await this.st.kvGet(pointsKey(peer, day)).then((x) => JSON.parse(x ?? "{}"), () => ({}));
    const seen = new Set(await this.st.openIds(Object.keys(map).map(Number)));
    const rows = Object.entries(map).map(([u, n]) => [Number(u), n] as const).filter(([u]) => seen.has(u)).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!rows.length) return { text: "💎 Сегодня очков викторины ещё никто не набрал. Начать: «викторина».", note: true };
    const names = await this.c.names(rows.map(([u]) => u));
    return { text: ["💎 ОЧКИ ВИКТОРИНЫ ЗА СЕГОДНЯ:", "", ...rows.map(([u, n], i) => `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} [id${u}|${names.get(u)}] - ${n} 💎`)].join("\n") };
  }

  private async start(u: number, peer: number, topic?: string, price?: number): Promise<View> {
    const old = await this.st.tblGet<QuizState>(peer, "quiz");
    if (old) {
      if (Date.parse(old.until) > this.now()) return { ...this.view(old, ["⏳ Этот вопрос ещё ждёт ответа.", ""]), fresh: true };
      const h = this.goes(old) ? await this.hint(old) : null; // срок буквы настал только что: заодно открываем её
      if (h?.text) return h;
      await this.late(old);
    }
    if ((await this.c.extra.ext(peer)).mr) return { text: "🏃 Сейчас идёт марафон: отвечайте на его вопросы. Закончить его: «Эль, стоп».", note: true };
    const key = `vq:${peer}`, was: number[] = await this.st.kvGet(key).then((x) => JSON.parse(x ?? "[]"), () => []);
    // тема и цена по выбору; не осталось новых - берём любые этой темы, потом любые вообще
    const fresh = (l: number[]) => l.filter((i) => !was.includes(i));
    const free = [fresh(pool(topic, price)), fresh(pool(topic)), pool(topic, price), fresh([...BANK.keys()])].find((l) => l.length) ?? [...BANK.keys()];
    const i = free[Math.floor(this.rng() * free.length)] ?? 0;
    const t = await this.st.tblOpen<QuizState>(peer, "quiz", { by: u, i, o: [], h: 0, t: this.now() }, this.now() + QUIZ_SECONDS * 1000);
    if (!t.started) return { ...this.view(t, ["⏳ Этот вопрос ещё ждёт ответа.", ""]), fresh: true };
    await this.c.extra.setExt(peer, { vq: 1 });
    await this.st.kvSet(key, JSON.stringify([...was, i].slice(-VQ.last))).catch((e) => console.error("quiz last", e));
    return { ...this.view(t), fresh: true };
  }

  /** Лист летописи к вопросу: рисуется уже после текста. */
  private async draw(peer: number, s: QuizState): Promise<string> {
    const map: Record<string, number> = await this.st.kvGet(pointsKey(peer, mskDay(this.now()))).then((x) => JSON.parse(x ?? "{}"), () => ({}));
    const [best] = (await this.st.openIds(Object.keys(map).map(Number))).sort((a, b) => map[b] - map[a]), name = best ? (await this.c.names([best])).get(best) ?? "" : "";
    const left = Math.max(0, Math.min(VQ.hints - s.h, hidden(s).length - 1));
    return this.c.upload(peer, await quizCard({
      topic: topicOf(s.i).n, price: priceOf(s.i), q: quizOf(s.i).q, word: word(s.i), open: s.o,
      rows: [["Награда герою", `${fmt(QUIZ_GOLD * priceOf(s.i) / 100)} золота`], ["Подсказок осталось", String(left)], ["Лидер сегодня", best ? `${legible(name, "Участник")}, ${fmt(map[best])}` : "пока никого"]],
    }));
  }

  private view(t: TableRow<QuizState>, pre: string[] = []): View {
    const s = t.state, n = hidden(s).length, more = s.h < VQ.hints && n > 1, wait = `⏱ ${more ? "Следующая буква" : "Покажу ответ"} через ${QUIZ_SECONDS / 60} мин`;
    return {
      card: `quiz:${t.id}`, until: Date.parse(t.until), pic: () => this.draw(t.peer_id, { ...s, o: [...s.o] }),
      short: `❓ ${quizOf(s.i).q}\n\n${wait}`, // тема, буквы, цена и награда - на картинке
      text: [
        ...pre, `❓ Викторина · ${topicOf(s.i).e} ${topicOf(s.i).n} · 💎 ${priceOf(s.i)}`, "", quizOf(s.i).q, "",
        `🔤 ${mask(s)}   (${letters(s.i)})`, "",
wait,
      ].join("\n"),
      kb: inline([[...(more ? [this.b("💡 Подсказка", "hint", t.id, "primary")] : []), this.b("🏳 Сдаёмся", "give", t.id)]]),
    };
  }

  private async hint(t: TableRow<QuizState>): Promise<View> {
    const s = t.state, hid = hidden(s);
    if (s.h >= VQ.hints || hid.length < 2) return { text: "", snack: "Больше подсказывать нечем" };
    s.o.push(hid[Math.floor(this.rng() * hid.length)]);
    s.h++;
    const until = this.now() + QUIZ_SECONDS * 1000; // следующая буква или ответ - через полный срок
    if (!(await this.st.tblSave(t.id, t.version, s, false, until))) return { text: "", snack: "Подсказку уже открыли" };
    return { ...this.view({ ...t, until: new Date(until).toISOString() }, [`💡 Подсказка ${s.h}: открываю букву`, ""]), fresh: true };
  }

  private async give(u: number, t: TableRow<QuizState>): Promise<View> {
    const left = Math.ceil((t.state.t + VQ.give * 1000 - this.now()) / 1000);
    if (t.state.by !== u && left > 0) return { text: "", snack: `Дайте другим подумать ещё ${left} сек` };
    return (await this.stop(t)) ?? { text: "", snack: "Этот вопрос уже закрыт" };
  }
  /** Закрыть вопрос и показать ответ. null - уже закрыли без нас. */
  async stop(t: TableRow<unknown>, how = "🏳 Сдаёмся! Вот ответ."): Promise<View | null> {
    const s = t.state as QuizState;
    // подсказка или соседнее нажатие могли сменить версию: перечитываем
    for (let i = 0, x: TableRow<unknown> | null = t; i < 5 && x?.id === t.id; i++, x = await this.st.tblGet(t.peer_id, "quiz")) {
      if (!(await this.st.tblSave(x.id, x.version, x.state, true, Date.parse(x.until)))) continue;
      await this.c.extra.setExt(t.peer_id, { vq: null });
      return { text: [how, "", quizOf(s.i).q, "", `✅ Ответ: ${quizOf(s.i).a[0]}`].join("\n"), kb: this.again(), fresh: true };
    }
    return null;
  }

  /** Итог приходит новым сообщением внизу, прежний вопрос исчезает. */
  private async finish(peer: number, id: number, v: View): Promise<void> {
    await this.send(peer, { ...v, fresh: true });
    await this.drop(peer, `quiz:${id}`);
  }
  private goes = (t: TableRow<QuizState>) => t.state.h < VQ.hints && hidden(t.state).length > 1 && this.now() - Date.parse(t.until) < 5 * 60_000;
  /** Срок вышел: открываем ещё букву новым сообщением, а когда подсказки кончились - ответ. Сервер долго стоял - сразу ответ. */
  private async late(t: TableRow<unknown>, pic = true): Promise<void> {
    const q = t as TableRow<QuizState>;
    if (this.goes(q)) {
      const h = await this.hint(q);
      if (h.text) await this.send(q.peer_id, pic ? h : { ...h, pic: undefined });
      return;
    }
    const v = await this.stop(t, "⌛ Время вышло. В этот раз никто не угадал.");
    if (v) await this.finish(t.peer_id, t.id, v);
  }
  /** Раз в минуту по расписанию. */
  async sweep(): Promise<number> {
    const l = await this.st.tblLate("quiz", this.now());
    // бесед много - картинку получают первые, чтобы расписание не ждало рисунков
    for (const [i, t] of l.entries()) await this.late(t, i < 2).catch((e) => console.error("quiz late", t.peer_id, e));
    return l.length;
  }
  end(t: TableRow<unknown>): Promise<null> {
    return this.late(t).then(() => null);
  }

  private missed = new Map<number, number>();
  /** Мимо: говорим об этом, но не больше восьми раз за вопрос. */
  private async miss(peer: number, id: number, text: string): Promise<boolean> {
    const n = (this.missed.get(id) ?? 0) + 1;
    if (this.missed.size > 500) this.missed.clear();
    this.missed.set(id, n);
    if (n > VQ.miss) return false;
    await this.send(peer, { text: `❌ «${own(text.replace(/[\[\]|@*«»]/g, "").slice(0, 30))}» мимо.${n % 3 === 0 ? " Нужна помощь? Напишите «подсказка»." : " Думаем дальше!"}`, fresh: true });
    return true;
  }
  /** Сообщение беседы, пока вопрос открыт. true - это был ответ или просьба, дальше не разбираем. */
  async hear(peer: number, u: number, raw: string, reply = false): Promise<boolean> {
    const text = raw.replace(/^(?:\[(?:club|public)\d+\|[^\]]*\][\s,]*|(?:эль|летописец)[\s,]+|[\/!]\s*)/i, "").trim(), low = text.toLowerCase().replace(/[.!?]+$/, "");
    if (!text || text.length > 60) return false;
    const t = await this.st.tblGet<QuizState>(peer, "quiz");
    if (!t) { await this.c.extra.setExt(peer, { vq: null }); return false; }
    if (HINT.test(low) || GIVE.test(low)) {
      const v = HINT.test(low) ? await this.hint(t) : await this.give(u, t);
      if (!v.text) await this.send(peer, { text: `✋ ${v.snack}.`, note: true });
      else if (v.card) await this.send(peer, v);
      else await this.finish(peer, t.id, v);
      return true;
    }
    if (!quizRight(t.state.i, text)) return !reply && guess(text) && await this.miss(peer, t.id, text);
    let x: TableRow<QuizState> | null = t, won = false;
    for (let i = 0; i < 5 && x?.id === t.id && !won; i++) {
      won = await this.st.tblSave(x.id, x.version, x.state, true, Date.parse(x.until));
      if (!won) x = await this.st.tblGet<QuizState>(peer, "quiz");
    }
    if (!won) return true; // опередили на мгновение
    await this.c.extra.setExt(peer, { vq: null });
    const q = quizOf(t.state.i), secs = Math.max(1, Math.round((this.now() - t.state.t) / 1000)), got = await this.prize(peer, u, priceOf(t.state.i));
    const team = await this.teamScore(peer, u, priceOf(t.state.i)).catch((e) => (console.error("quiz team", e), ""));
    await this.send(peer, {
      text: ["🎉 Верно!", "", q.q, `✅ Ответ: «${own(q.a[0])}»`, "", `🏆 Первый ответ за ${secs} с: ${await this.c.link(u)}`, `      ${got}`, ...(team ? ["", team] : [])].join("\n"),
      kb: team ? inline([[this.b("▶ Ещё вопрос", "new", 0, "positive"), this.b("👥 Команды", "tm"), this.b("🏁 Закончить", "tend")]]) : this.again(), fresh: true,
    });
    await this.drop(peer, `quiz:${t.id}`);
    return true;
  }
  /** Награда растёт с ценой вопроса: очки, искры и золото ×1, ×2, ×3. Дневная норма та же. */
  private async prize(peer: number, u: number, price = 100): Promise<string> {
    const k = price / 100, day = mskDay(this.now());
    if (await this.st.use(peer, u, "верный ответ", VQ.daily, 0, day, this.now())) return "награды за викторину на сегодня собраны";
    const key = pointsKey(peer, day), map: Record<string, number> = await this.st.kvGet(key).then((x) => JSON.parse(x ?? "{}"), () => ({}));
    map[u] = (map[u] ?? 0) + price;
    await this.st.kvSet(key, JSON.stringify(map)).catch((e) => console.error("quiz points", e));
    await this.st.repGive(peer, u, 1);
    const hero = await this.st.adminGive(u, QUIZ_GOLD * k, 0).catch(() => null), sp = await winSparks(this.st, peer, u, WIN.game * k, this.now());
    return [`+${price} 💎 очков (сегодня ${map[u]})`, "+1 к репутации", ...(sp ? [`+${sp} 🎇`] : []), ...(hero ? [`+${QUIZ_GOLD * k} 🪙 герою`] : [])].join(", ");
  }
}
