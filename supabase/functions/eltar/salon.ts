// Беседа без героя: ещё игры для компании, Тайный Санта, розыгрыш, сбор, цитаты, звания, вопрос дня, поздравления.
// Состояние игр - chat_tables: party (одна игра за раз), santa, raf, meet.

import { weekTabs } from "./glue.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";

import { GameError, Rng } from "./engine.ts";
import { FILMS, KNOW } from "./know.ts";
import { SWEAR_RE } from "./meta.ts";
import { ASSOC, BATTLE, DARE, DAYQ, GREET, NEVER, STORY, TRUTH } from "./salontext.ts";
import { mskDay, mskHour } from "./progress.ts";
import { dayNo, seedRng } from "./riddles.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { WORDS } from "./words.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const PT = { minutes: 60, phrases: 20, questions: 7, teamDaily: 3, prize: 0.2, quotes: 300, doubt: 2, santaMin: 3 };
export type PartyKind = "nv" | "bt" | "fm" | "st" | "as" | "tq";
export const PT_TITLE: Record<PartyKind | "td" | "sa", string> = {
  td: "🎭 Правда или действие", nv: "🙊 Я никогда не", fm: "🎬 Угадай фильм", bt: "⚔ Батл мнений", st: "📖 Сказка", as: "🔗 Ассоциации", tq: "🧠 Квиз команд", sa: "🎅 Санта",
};
/** Подписи кнопок витрины: по две в ряд. */
const SHORT: typeof PT_TITLE = { td: "🎭 Правда", nv: "🙊 Никогда не", fm: "🎬 Фильм", bt: "⚔ Батл", st: "📖 Сказка", as: "🔗 Ассоциации", tq: "🧠 Квиз", sa: "🎅 Санта" };
/** g - игра; i - номер вопроса; v - голоса или команды; x - что уже было; l - фразы и слова; s - счёт */
interface PartyState {
  g: PartyKind; i: number; v: Record<string, number>; x: number[]; h?: number;
  l?: { u: number; t: string }[]; no?: number[]; s?: Record<string, number>;
  on?: boolean; tr?: number[]; t?: number; sc?: [number, number]; o?: number;
}
interface SantaState { o: number; m: number[]; to?: Record<string, number>; done?: number[] }
interface RafState { o: number; p: string; m: number[] }
interface MeetState { o: number; t: string; at: number; v: Record<string, number>; r?: 1 }
const TYPED = new Set<PartyKind>(["fm", "st", "as"]);
let dict: Set<string> | null = null;
const known = (w: string) => (dict ??= new Set(WORDS.split(" "))).has(w);
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const squash = (s: string) => norm(s).replace(/[^а-яa-z0-9]+/g, " ").trim();
/** Ответ на фильм: без кавычек, дефисов и ё. */
export const filmOk = (i: number, text: string): boolean => {
  const t = squash(text);
  return FILMS[i].a.some((a) => squash(a) === t);
};
/** «19:30», «завтра 12:00», «25.12 18:00» → время начала, остальное - о чём сбор. */
export function meetTime(raw: string, now: number): { at: number; t: string } | null {
  const m = raw.trim().match(/^(?:(сегодня|завтра|\d{1,2}\.\d{1,2})\s+)?(?:в\s+)?(\d{1,2}):(\d{2})(?:\s+([\s\S]+))?$/i);
  if (!m || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  const base = new Date(now + 3 * HOUR), d = (m[1] ?? "").toLowerCase();
  let y = base.getUTCFullYear(), mo = base.getUTCMonth(), day = base.getUTCDate();
  if (d === "завтра") day++;
  else if (d.includes(".")) {
    const [dd, mm] = d.split(".").map(Number);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    if (mm - 1 < mo || (mm - 1 === mo && dd < day)) y++;
    [mo, day] = [mm - 1, dd];
  }
  let at = Date.UTC(y, mo, day, Number(m[2]) - 3, Number(m[3]));
  if (!d && at <= now) at += DAY;
  return at > now && at < now + 60 * DAY ? { at, t: (m[4] ?? "").trim() } : null;
}
const when = (at: number) => {
  const d = new Date(at + 3 * HOUR), z = (n: number) => String(n).padStart(2, "0");
  return `${z(d.getUTCDate())}.${z(d.getUTCMonth() + 1)} в ${z(d.getUTCHours())}:${z(d.getUTCMinutes())} мск`;
};
const many = (n: number, a: string, b: string, c: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c}`;
export const quizOrder = (no: number, i: number): number[] => {
  const r = seedRng(no * 31 + i), l = [0, 1, 2, 3];
  for (let k = 3; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [l[k], l[j]] = [l[j], l[k]]; }
  return l;
};

export class Party {
  constructor(private d: {
    store: Store; chat: ChatModule; rng: Rng; now: () => number;
    names(ids: number[]): Promise<Map<number, string>>;
    turn<S, R>(peer: number, kind: string, fn: (s: S, t: TableRow<S>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<S>; r: R; done: boolean; saved: boolean } | null>;
    drop(peer: number, slot: string): Promise<void>;
    sweep(peer: number, kind: string): Promise<void>;
    pay(u: number, peer: number): Promise<string>;
    post(peer: number, v: View): Promise<unknown>;
  }) {}
  private b(l: string, x: string, color?: "primary" | "positive" | "negative", i?: number, k?: number): Button {
    return btn.cb(l, { a: "pt", x, ...(i === undefined ? {} : { i }), ...(k === undefined ? {} : { k }) }, color);
  }
  private rnd = (n: number) => Math.floor(this.d.rng() * n);
  private link = async (u: number) => `[id${u}|${(await this.d.names([u])).get(u)}]`;
  /** Следующий номер, которого в этой игре ещё не было. */
  private fresh(n: number, x: number[]): number {
    const l = Array.from({ length: n }, (_, i) => i).filter((i) => !x.includes(i));
    return l.length ? l[this.rnd(l.length)] : this.rnd(n);
  }

  // ---------------- витрины ----------------

  menu(): View {
    const t = PT_TITLE, g = (k: keyof typeof t) => this.b(SHORT[k], `g_${k}`, "primary");
    return {
      text: [
        "🎉 Ещё игры", "Герой не нужен, играют все.", "", t.td, "      вопрос или задание", t.nv, "      у кого было, а у кого нет", t.fm, "      по эмодзи, ответ пишите в беседу", t.bt, "      две стороны, голосуем",
        t.st, "      сочиняем вместе по фразе", t.as, "      слово за словом", t.tq, "      две команды, семь вопросов", t.sa, "      каждому свой тайный друг", "", "А ещё пошумнее: «Эль, стулья» и «Эль, найди дома».",
      ].join("\n"),
      kb: inline([[g("td"), g("nv")], [g("fm"), g("bt")], [g("st"), g("as")], [g("tq"), g("sa")], [this.b("🧰 Для беседы", "use")]]), fresh: true,
    };
  }
  tools(): View {
    return {
      text: [
        "🧰 Для беседы", "", "🏅 Звания", "      кто отличился за неделю", "🔥 Серия", "      сколько дней подряд беседа не молчит", "💬 Вопрос дня", "      повод поговорить", "🗣 Цитаты", "      ответьте на сообщение словом «цитата»", "",
        "Пишите словами:", "• сбор 19:30 идём в кино", "• розыгрыш 2ч Набор конфет", "• вопрос дня вкл", "• поздравления выкл",
      ].join("\n"),
      kb: inline([[this.b("🏅 Звания", "ti", "primary"), this.b("🔥 Серия", "sr", "primary")], [this.b("💬 Вопрос дня", "qd", "primary"), this.b("🗣 Цитата", "qt", "primary")], [this.b("🎉 Ещё игры", "menu")]]), fresh: true,
    };
  }

  // ---------------- команды ----------------

  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const t = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim(), peer = m.peer_id, u = m.from_id, rest = (n: number) => text.trim().split(/\s+/).slice(n).join(" ");
    if (t === "цитата" && m.reply_message) return this.quote(peer, u, m.reply_message);
    if (!addressed && !t.includes(" ")) return null;
    const g: Record<string, string> = {
      "еще игры": "menu", "правда или действие": "g_td", "я никогда не": "g_nv", "никогда": "g_nv", "фильм": "g_fm", "угадай фильм": "g_fm", "фильмы": "g_fm", "батл": "g_bt", "батл мнений": "g_bt",
      "сказка": "g_st", "сказка по кругу": "g_st", "ассоциации": "g_as", "квиз": "g_tq", "квиз команд": "g_tq", "санта": "g_sa", "тайный санта": "g_sa", "звания": "ti", "звания недели": "ti",
      "серия": "sr", "серия беседы": "sr", "вопрос дня": "qd", "цитаты": "qt", "цитата": "qt", "для беседы": "use",
    };
    if (Object.hasOwn(g, t)) return { ...(await this.press(u, peer, g[t], 0, 0)), fresh: true };
    const sw = t.match(/^(вопрос дня|поздравления) (вкл|выкл)$/);
    if (sw) {
      await this.d.chat.need(peer, u, "settings");
      const on = sw[2] === "вкл";
      if (sw[1] === "вопрос дня") {
        await this.d.chat.extra.setExt(peer, { qd: on ? true : null });
        return { text: on ? "💬 Каждый день после полудня буду задавать беседе вопрос. Выключить: «вопрос дня выкл»." : "💬 Больше не задаю вопрос дня сам. Посмотреть: «Эль, вопрос дня»." };
      }
      await this.d.chat.extra.setExt(peer, { bdg: on ? null : false });
      return { text: on ? "🎂 Буду поздравлять с днём рождения. Записать дату: «мой др 12.05»." : "🎂 Поздравления выключены." };
    }
    if (/^сбор( |$)/.test(t)) return this.meetNew(peer, u, rest(1));
    if (/^розыгрыш( |$)/.test(t)) return this.rafNew(peer, u, rest(1));
    return null;
  }

  async press(u: number, peer: number, x: string, i: number, k: number): Promise<View> {
    if (x === "menu") return this.menu();
    if (x === "use") return this.tools();
    if (x === "ti") return this.titles(peer);
    if (x === "sr") return this.streak(peer);
    if (x === "qd") return this.dayQuestion();
    if (x === "qt") return this.quoteShow(peer);
    if (x === "qx") return this.quoteDel(peer, u, i);
    if (x === "tdT" || x === "tdD") return this.truth(u, x === "tdT");
    if (x === "g_td") return this.truthMenu();
    if (x === "g_sa") return this.santaOpen(u, peer);
    if (x.startsWith("g_") && Object.hasOwn(PT_TITLE, x.slice(2))) return this.start(u, peer, x.slice(2) as PartyKind);
    if (x[0] === "s" && x.length === 2) return this.santaPress(u, peer, x, i);
    if (x[0] === "r" && x.length === 2) return this.rafPress(u, peer, x, i);
    if (x[0] === "m" && x.length === 2) return this.meetPress(u, peer, x, i, k);
    return this.play(u, peer, x, i, k);
  }

  // ---------------- правда или действие ----------------

  private truthMenu(): View {
    return { text: [PT_TITLE.td, "", "Жмите кнопку: вопрос или задание достанется вам.", "Не хочется? Нажмите ещё раз, никто не осудит."].join("\n"), kb: this.tdKb(), fresh: true };
  }
  private tdKb = () => inline([[this.b("🗣 Правда", "tdT", "positive"), this.b("🎬 Действие", "tdD", "negative")]]);
  private async truth(u: number, truth: boolean): Promise<View> {
    const l = truth ? TRUTH : DARE;
    return { text: [`${truth ? "🗣 Правда" : "🎬 Действие"} для ${await this.link(u)}`, "", l[this.rnd(l.length)]].join("\n"), kb: this.tdKb(), fresh: true };
  }

  // ---------------- одна игра за раз ----------------

  private async start(u: number, peer: number, g: PartyKind): Promise<View> {
    await this.d.sweep(peer, "party");
    const st: PartyState = { g, i: 0, v: {}, x: [], o: u };
    if (g === "nv") st.i = this.rnd(NEVER.length);
    if (g === "bt") st.i = this.rnd(BATTLE.length);
    if (g === "fm") Object.assign(st, { i: this.rnd(FILMS.length), s: {}, h: 0 });
    if (g === "st") Object.assign(st, { i: this.rnd(STORY.length), l: [] });
    if (g === "as") Object.assign(st, { l: [{ u: 0, t: ASSOC[this.rnd(ASSOC.length)] }], s: {}, no: [] });
    if (g === "tq") Object.assign(st, { i: this.rnd(KNOW.length), tr: [], sc: [0, 0] });
    const t = await this.d.store.tblOpen<PartyState>(peer, "party", st, this.d.now() + PT.minutes * MIN);
    if (t.started && TYPED.has(g)) await this.d.chat.extra.setExt(peer, { pg: 1 });
    return { ...(await this.view(t)), fresh: true, ...(t.started ? {} : { snack: "Сначала закончим эту игру" }) };
  }

  private async view(t: TableRow<PartyState>, pre: string[] = []): Promise<View> {
    const s = t.state, base = { card: `party:${t.id}`, until: Date.parse(t.until) }, end = this.b("🏁 Конец", "end", undefined, t.id), n = Object.keys(s.v).length;
    if (s.g === "nv" || s.g === "bt") {
      const l = s.g === "nv" ? ["🙋 Было", "🙅 Не было"] : BATTLE[s.i].map((x) => x);
      return {
        ...base, text: [...pre, PT_TITLE[s.g], "", s.g === "nv" ? `Я никогда не ${NEVER[s.i]}.` : `${l[0]} или ${l[1][0].toLowerCase()}${l[1].slice(1)}?`, "", `🗳 Ответили: ${n}`].join("\n"),
        kb: inline([...(l.some((x) => x.length > 12) ? l.map((x, i) => [this.b(x, "v", i ? "primary" : "positive", t.id, i)]) : [l.map((x, i) => this.b(x, "v", i ? "primary" : "positive", t.id, i))]), [this.b("▶ Дальше", "nq", undefined, t.id), end]]),
      };
    }
    if (s.g === "fm") {
      const f = FILMS[s.i], first = f.a[0];
      return {
        ...base, text: [...pre, PT_TITLE.fm, "", f.e, "", `Слов: ${first.split(" ").length}${s.h ? `, начинается на «${first[0].toUpperCase()}»` : ""}. Пишите название прямо в беседу.`].join("\n"),
        kb: inline([[...(s.h ? [] : [this.b("💡 Буква", "hint", "primary", t.id)]), this.b("🏳 Сдаёмся", "nq", undefined, t.id)], [end]]),
      };
    }
    if (s.g === "st") {
      const names = await this.d.names([...new Set(s.l!.map((x) => x.u))]), last = s.l!.at(-1);
      return {
        ...base, text: [...pre, PT_TITLE.st, "", [STORY[s.i], ...s.l!.map((x) => x.t)].join(" "), "", ...(last ? [`Последняя фраза: ${names.get(last.u)}`] : []), `Фраз: ${s.l!.length} из ${PT.phrases}`, "", "Продолжайте: начните сообщение с двух точек.", ".. и тут вошёл кот"].join("\n"),
        kb: inline([[this.b("🏁 Конец сказки", "end", undefined, t.id)]]),
      };
    }
    if (s.g === "as") {
      const last = s.l!.at(-1)!;
      return {
        ...base, text: [...pre, PT_TITLE.as, "", s.l!.slice(-5).map((x) => x.t).join(" → "), "", `С чем связано слово «${last.t}»? Напишите одно слово.`, ...(last.u ? ["Связь непонятна? Жмите «Не верю»."] : [])].join("\n"),
        kb: inline([[...(last.u ? [this.b("🤨 Не верю", "no", "primary", t.id)] : []), end]]),
      };
    }
    const names = await this.d.names(Object.keys(s.v).map(Number)), team = (k: number) => Object.keys(s.v).filter((u) => s.v[u] === k).map((u) => names.get(Number(u)));
    if (!s.on) {
      return {
        ...base, text: [...pre, PT_TITLE.tq, "", "Выбирайте команду. Нужен хотя бы один человек с каждой стороны.", "", `🔴 Красные: ${team(0).join(", ") || "пока никого"}`, `🔵 Синие: ${team(1).join(", ") || "пока никого"}`].join("\n"),
        kb: inline([[this.b("🔴 Красные", "v", "negative", t.id, 0), this.b("🔵 Синие", "v", "primary", t.id, 1)], [this.b("▶ Начать", "go", "positive", t.id), end]]),
      };
    }
    const q = KNOW[s.i];
    return {
      ...base, text: [...pre, `${PT_TITLE.tq}: вопрос ${s.x.length + 1} из ${PT.questions}`, `🔴 ${s.sc![0]} : ${s.sc![1]} 🔵`, "", q.q, "", "Отвечайте кнопкой. У каждого одна попытка."].join("\n"),
      kb: inline([...quizOrder(s.i, t.id).map((k) => [this.b(q.a[k], "q", "primary", t.id, k)]), [this.b("⏭ Дальше", "nq", undefined, t.id), end]]),
    };
  }
  /** Итог голосования одной строкой. */
  private async voted(s: PartyState): Promise<string[]> {
    const by = (k: number) => Object.keys(s.v).filter((u) => s.v[u] === k).map(Number), a = by(0), b = by(1);
    if (!a.length && !b.length) return [];
    if (s.g === "bt") {
      const [x, y] = BATTLE[s.i];
      return [a.length === b.length ? `🤝 ${x} и ${y}: поровну, по ${a.length}` : `🏆 ${a.length > b.length ? x : y}: ${Math.max(a.length, b.length)} против ${Math.min(a.length, b.length)}`, ""];
    }
    const n = await this.d.names(a.slice(0, 10));
    return [`🙊 «${NEVER[s.i]}»`, a.length ? `🙋 Было: ${a.slice(0, 10).map((u) => n.get(u)).join(", ")}` : "🙅 Ни у кого не было. Подозрительно.", ""];
  }
  private step(s: PartyState, n: number): void {
    s.x = [...s.x, s.i].slice(-Math.floor(n * 0.8));
    s.i = this.fresh(n, s.x);
    s.t = this.d.now();
  }

  private async play(u: number, peer: number, x: string, id: number, k: number): Promise<View> {
    const gone = "Эта игра уже закончилась", until = this.d.now() + PT.minutes * MIN;
    const r = await this.d.turn<PartyState, { snack?: string; pre?: string[]; old?: PartyState }>(peer, "party", (s, t) => {
      const no = (snack: string) => ({ r: { snack }, save: false });
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return no(gone);
      const old = structuredClone(s), mine = String(u) in s.v;
      if (x === "end") {
        const took = s.o === u || mine || String(u) in (s.s ?? {}) || s.l?.some((l) => l.u === u);
        return took ? { r: { old }, done: true } : no("Закончить могут те, кто играл");
      }
      if (x === "v" && (k === 0 || k === 1) && ["nv", "bt", "tq"].includes(s.g)) {
        if (s.on) return no("Команды уже собраны");
        if (s.v[u] === k) return no("Ваш голос уже здесь");
        s.v[u] = k;
        return { r: { snack: s.g === "tq" ? "Вы в команде" : "Голос принят" }, until };
      }
      if (x === "nq" && (s.g === "nv" || s.g === "bt")) {
        if (!mine) return no("Сначала ответьте сами");
        this.step(s, s.g === "nv" ? NEVER.length : BATTLE.length);
        s.v = {};
        return { r: { old }, until };
      }
      if (s.g === "fm" && x === "hint" && !s.h) {
        s.h = 1;
        return { r: {}, until };
      }
      if (s.g === "fm" && x === "nq") {
        if (!s.h) return no("Сначала попросите букву");
        this.step(s, FILMS.length);
        s.h = 0;
        return { r: { pre: [`🏳 Это был «${FILMS[old.i].a[0]}».`, ""] }, until };
      }
      if (s.g === "as" && x === "no") {
        const last = s.l!.at(-1)!;
        if (!last.u || last.u === u) return no("Своё слово не судят");
        if (s.no!.includes(u)) return no("Ваш голос уже учтён");
        s.no!.push(u);
        if (s.no!.length < PT.doubt) return { r: { snack: "Нужен ещё один голос" }, until };
        s.l!.pop();
        s.no = [];
        s.s![last.u] = Math.max(0, (s.s![last.u] ?? 0) - 1);
        return { r: { pre: [`🤨 Слово «${last.t}» не засчитано.`, ""] }, until };
      }
      if (s.g !== "tq") return no("Кнопка устарела");
      if (x === "go") {
        if (s.on) return no("Уже играем");
        if (!mine) return no("Сначала выберите команду");
        if (new Set(Object.values(s.v)).size < 2) return no("Нужны обе команды");
        Object.assign(s, { on: true, t: this.d.now() });
        return { r: {}, until };
      }
      if (!s.on || (x !== "q" && x !== "nq")) return no("Кнопка устарела");
      const ans = `Ответ: ${KNOW[s.i].a[0]}`, next = (pre: string[]) => {
        s.x.push(s.i);
        s.i = this.fresh(KNOW.length, s.x);
        Object.assign(s, { tr: [], t: this.d.now() });
        return { r: { pre, old }, done: s.x.length >= PT.questions, until };
      };
      if (!mine) return no("Вы не в команде");
      if (x === "nq") return this.d.now() - s.t! < 30_000 ? no("Дайте всем полминуты подумать") : next([`⏭ ${ans}`, ""]);
      if (s.tr!.includes(u)) return no("Ваша попытка уже была");
      s.tr!.push(u);
      if (k === 0) {
        s.sc![s.v[u]]++;
        return next([`✅ ${s.v[u] ? "🔵 Синие" : "🔴 Красные"} отвечают верно! ${ans}`, ""]);
      }
      return s.tr!.length >= Object.keys(s.v).length ? next([`🌫 Никто не угадал. ${ans}`, ""]) : { r: { snack: "Не то" }, until };
    });
    if (!r) return { text: "", snack: gone };
    if (!r.saved) return { text: "", snack: r.r.snack };
    if (r.done) return this.result(r.t, r.r.pre);
    const pre = r.r.pre ?? (r.r.old ? await this.voted(r.r.old) : []);
    return { ...(await this.view(r.t, pre)), ...(r.r.snack ? { snack: r.r.snack } : {}) };
  }

  /** Обычное сообщение беседы: название фильма, фраза сказки или ассоциация. */
  async onText(u: number, peer: number, raw: string): Promise<View | null> {
    if (raw.length > 300 || !(await this.d.chat.extra.ext(peer)).pg) return null;
    const until = this.d.now() + PT.minutes * MIN, no = { r: null, save: false };
    const r = await this.d.turn<PartyState, { pre: string[]; win?: true } | null>(peer, "party", (s, t) => {
      if (Date.parse(t.until) <= this.d.now()) return no;
      if (s.g === "fm") {
        if (!filmOk(s.i, raw)) return no;
        const was = FILMS[s.i];
        s.s![u] = (s.s![u] ?? 0) + 1;
        this.step(s, FILMS.length);
        s.h = 0;
        return { r: { pre: [`${was.e} «${was.a[0]}»`], win: true }, until };
      }
      if (s.g === "st") {
        const p = raw.match(/^(?:\.\.+|…)\s*([\s\S]{3,200})$/)?.[1].replace(/\s+/g, " ").trim();
        if (!p || s.l!.at(-1)?.u === u || SWEAR_RE.test(p) || /https?:|vk\.(com|me|ru)|\[(id|club)/i.test(p)) return no;
        s.l!.push({ u, t: /[.!?…]$/.test(p) ? p : `${p}.` });
        return { r: { pre: [] }, done: s.l!.length >= PT.phrases, until };
      }
      if (s.g !== "as") return no;
      const w = norm(raw.trim());
      if (!/^[а-я]{2,20}$/.test(w) || !known(w) || s.l!.at(-1)!.u === u || s.l!.some((x) => norm(x.t) === w)) return no;
      s.l = [...s.l!, { u, t: w }].slice(-200);
      s.no = [];
      s.s![u] = (s.s![u] ?? 0) + 1;
      return { r: { pre: [] }, until };
    });
    if (!r?.saved || !r.r) return null;
    if (r.done) return this.result(r.t);
    const pre = [...r.r.pre];
    if (r.r.win) {
      const pay = await this.d.pay(u, peer);
      pre[0] = `🎉 ${(await this.d.names([u])).get(u)} угадывает: ${pre[0]}${pay.startsWith("+") ? ` ${pay}` : ""}`;
      pre.push("");
    }
    return { ...(await this.view(r.t, pre)), fresh: true };
  }

  async end(t: TableRow<PartyState>): Promise<View | null> {
    const x = await this.d.turn<PartyState, null>(t.peer_id, "party", (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    return x?.done ? this.result(x.t) : null;
  }
  private async result(t: TableRow<PartyState>, pre: string[] = []): Promise<View> {
    const s = t.state, out: string[] = [...pre];
    if (TYPED.has(s.g)) await this.d.chat.extra.setExt(t.peer_id, { pg: null });
    await this.d.drop(t.peer_id, `party:${t.id}`);
    if (s.g === "st") {
      const n = await this.d.names([...new Set(s.l!.map((x) => x.u))]);
      out.push("📖 Сказка дописана", "", [STORY[s.i], ...s.l!.map((x) => x.t)].join(" "), "", s.l!.length ? `✍ Авторы: ${[...n.values()].join(", ")}` : "Авторов пока нет, только начало.");
    } else if (s.g === "tq") {
      const [a, b] = s.sc!;
      out.push("🧠 Квиз окончен", "", `🔴 ${a} : ${b} 🔵`, "", !s.on ? "Команды не собрались." : a === b ? "🤝 Ничья! Обе команды молодцы." : `🏆 Победили ${a > b ? "🔴 Красные" : "🔵 Синие"}!`);
    } else if (s.g === "nv" || s.g === "bt") out.push(...(await this.voted(s)), `${PT_TITLE[s.g]}: на сегодня всё.`);
    else {
      const top = Object.entries(s.s ?? {}).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10), n = await this.d.names(top.map((x) => Number(x[0])));
      out.push(`${PT_TITLE[s.g]}: итог`, "", ...(s.g === "fm" ? [`Последним был «${FILMS[s.i].a[0]}».`, ""] : [`Слов в цепочке: ${s.l!.length}`, ""]));
      out.push(...(top.length ? top.map(([u, k], i) => `${i ? "▫" : "🥇"} ${n.get(Number(u))}: ${k}`) : ["Счёт не открыт."]));
    }
    return { text: out.join("\n"), kb: inline([[this.b("▶ Ещё раз", `g_${s.g}`, "positive"), this.b("🎉 Другая", "menu")]]), fresh: true };
  }

  // ---------------- тайный санта ----------------

  private async santaOpen(u: number, peer: number): Promise<View> {
    await this.d.sweep(peer, "santa");
    const t = await this.d.store.tblOpen<SantaState>(peer, "santa", { o: u, m: [] }, this.d.now() + 30 * DAY);
    return { ...(await this.santaView(t)), fresh: true };
  }
  private async santaView(t: TableRow<SantaState>): Promise<View> {
    const s = t.state, n = await this.d.names([s.o, ...s.m]), base = { card: `santa:${t.id}`, until: Math.min(Date.parse(t.until), this.d.now() + HOUR) };
    if (!s.to) {
      return {
        ...base, text: ["🎅 Тайный Санта", "", "Каждый получит тайного друга: ему и готовите подарок или тёплые слова.", "", `🎁 Участвуют: ${s.m.length}`, ...s.m.slice(0, 30).map((u) => `▫ ${n.get(u)}`), "", `Жеребьёвку проводит ${n.get(s.o)}, когда соберутся все. Нужно от ${PT.santaMin} человек.`].join("\n"),
        kb: inline([[this.b("🎁 Участвую", "sj", "positive", t.id), this.b("🎲 Жребий", "sd", "primary", t.id)], [this.b("🏁 Отменить", "sx", undefined, t.id)]]),
      };
    }
    return {
      ...base, text: ["🎅 Тайный Санта: жребий брошен!", "", "Жмите «Кому дарю»: имя увидите только вы.", "Подарили? Отметьте, но имя не выдавайте.", "", `🎁 Подарено: ${s.done?.length ?? 0} из ${s.m.length}`].join("\n"),
      kb: inline([[this.b("🎁 Кому дарю", "sw", "positive", t.id), this.b("✅ Подарок отдан", "sg", undefined, t.id)], [this.b("🎉 Раскрыть всех", "sx", "primary", t.id)]]),
    };
  }
  private async santaPress(u: number, peer: number, x: string, id: number): Promise<View> {
    const r = await this.d.turn<SantaState, { snack?: string; who?: number }>(peer, "santa", (s, t) => {
      const no = (snack: string) => ({ r: { snack }, save: false });
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return no("Этот Санта уже закончился");
      if (x === "sj") {
        if (s.to) return no("Жребий уже брошен");
        if (s.m.length >= 50 && !s.m.includes(u)) return no("Мест больше нет");
        const was = s.m.includes(u);
        s.m = was ? s.m.filter((q) => q !== u) : [...s.m, u];
        return { r: { snack: was ? "Вы вышли" : "Вы участвуете" } };
      }
      if (x === "sd") {
        if (s.to) return no("Жребий уже брошен");
        if (s.o !== u) return no("Жребий бросает тот, кто начал");
        if (s.m.length < PT.santaMin) return no(`Нужно хотя бы ${PT.santaMin} участника`);
        // один круг на всех: никто не выпадет сам себе
        const l = [...s.m];
        for (let i = l.length - 1; i > 0; i--) { const j = this.rnd(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
        s.to = Object.fromEntries(l.map((q, i) => [q, l[(i + 1) % l.length]]));
        return { r: { snack: "Жребий брошен" } };
      }
      if (x === "sw") return s.to?.[u] ? { r: { who: s.to[u] }, save: false } : no("Вы не участвуете");
      if (x === "sg") {
        if (!s.to?.[u]) return no("Вы не участвуете");
        if (s.done?.includes(u)) return no("Уже отмечено");
        s.done = [...s.done ?? [], u];
        return { r: { snack: "Отмечено" } };
      }
      if (x !== "sx") return no("Кнопка устарела");
      return s.o === u ? { r: {}, done: true } : no("Закончить может тот, кто начал");
    });
    if (!r) return { text: "", snack: "Этот Санта уже закончился" };
    if (r.r.who) return { text: "", snack: `Ваш тайный друг: ${(await this.d.names([r.r.who])).get(r.r.who)}` };
    if (!r.saved) return { text: "", snack: r.r.snack };
    if (r.done) return this.santaEnd(r.t);
    return { ...(await this.santaView(r.t)), ...(x === "sd" ? { fresh: true } : {}), snack: r.r.snack };
  }
  private async santaEnd(t: TableRow<SantaState>): Promise<View> {
    const s = t.state, n = await this.d.names(s.m);
    await this.d.drop(t.peer_id, `santa:${t.id}`);
    if (!s.to) return { text: "🎅 Тайный Санта отменён. Собрать заново: «Эль, санта».", fresh: true };
    return { text: ["🎅 Маски сняты! Кто кому дарил:", "", ...s.m.map((u) => `🎁 ${n.get(u)} → ${n.get(s.to![u])}`), "", "С праздником!"].join("\n"), fresh: true };
  }

  // ---------------- розыгрыш ----------------

  private async rafNew(peer: number, u: number, arg: string): Promise<View> {
    await this.d.chat.need(peer, u, "settings");
    const m = arg.match(/^(\d{1,3})\s*(м|мин|ч|час|часа|часов|д|дн|день|дня|дней)\.?\s+([\s\S]{2,200})$/i);
    if (!m) throw new GameError("Напишите срок и приз: «розыгрыш 2ч Набор конфет». Срок: 30м, 2ч или 3д.");
    const ms = Number(m[1]) * (/^м/i.test(m[2]) ? MIN : /^ч/i.test(m[2]) ? HOUR : DAY);
    if (ms < 5 * MIN || ms > 14 * DAY) throw new GameError("Срок от 5 минут до 14 дней.");
    await this.d.sweep(peer, "raf");
    const t = await this.d.store.tblOpen<RafState>(peer, "raf", { o: u, p: m[3].replace(/\s+/g, " ").trim(), m: [] }, this.d.now() + ms);
    return { ...this.rafView(t), fresh: true, ...(t.started ? {} : { snack: "Розыгрыш уже идёт" }) };
  }
  private rafView(t: TableRow<RafState>): View {
    const s = t.state, end = Date.parse(t.until);
    return {
      card: `raf:${t.id}`, until: end,
      text: ["🎁 Розыгрыш", "", `Приз: ${s.p}`, `⏳ Итог: ${when(end)}`, `👥 Участвуют: ${s.m.length}`, "", "Участвуют те, кто в беседе больше суток и хоть раз писал. Победителя выберет жребий."].join("\n"),
      kb: inline([[this.b("🎟 Участвую", "rj", "positive", t.id), this.b("🏁 Итог сейчас", "rx", undefined, t.id)]]),
    };
  }
  private async rafPress(u: number, peer: number, x: string, id: number): Promise<View> {
    const adm = x === "rx" && await this.d.chat.need(peer, u, "settings").then(() => true).catch(() => false), seen = x === "rj" ? await this.d.store.chatSeen(peer, u) : null;
    const r = await this.d.turn<RafState, string>(peer, "raf", (s, t) => {
      const no = (r: string) => ({ r, save: false });
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return no("Розыгрыш уже закончился");
      if (x === "rx") return adm ? { r: "", done: true } : no("Итог раньше срока подводит админ");
      if (x !== "rj") return no("Кнопка устарела");
      if (s.m.includes(u)) return no("Вы уже участвуете");
      if (!seen?.msgs || this.d.now() - Date.parse(seen.first) < DAY) return no("Нужно быть в беседе больше суток и хоть раз написать");
      s.m.push(u);
      return { r: "Вы участвуете" };
    });
    if (!r) return { text: "", snack: "Розыгрыш уже закончился" };
    if (!r.saved) return { text: "", snack: r.r };
    return r.done ? this.rafEnd(r.t) : { ...this.rafView(r.t), snack: r.r };
  }
  private async rafEnd(t: TableRow<RafState>): Promise<View> {
    const s = t.state;
    await this.d.drop(t.peer_id, `raf:${t.id}`);
    if (!s.m.length) return { text: `🎁 Розыгрыш «${s.p}» закончен: никто не записался.`, fresh: true };
    return { text: ["🎁 Розыгрыш окончен!", "", `Приз: ${s.p}`, `👥 Участвовали: ${s.m.length}`, "", `🏆 Победа: ${await this.link(s.m[this.rnd(s.m.length)])}`, `Приз вручает ${await this.link(s.o)}.`].join("\n"), fresh: true };
  }

  // ---------------- сбор ----------------

  private async meetNew(peer: number, u: number, arg: string): Promise<View> {
    const m = meetTime(arg, this.d.now());
    if (!m || m.t.length < 2) {
      const cur = !arg.trim() ? await this.d.store.tblGet<MeetState>(peer, "meet") : null;
      if (cur) return { ...(await this.meetView(cur)), fresh: true };
      throw new GameError("Напишите время и повод: «сбор 19:30 идём в кино», «сбор завтра 12:00 шашлыки», «сбор 31.12 22:00 у Маши». Время московское.");
    }
    await this.d.sweep(peer, "meet");
    const now = this.d.now(), soon = m.at - 30 * MIN <= now;
    const t = await this.d.store.tblOpen<MeetState>(peer, "meet", { o: u, t: m.t.replace(/\s+/g, " ").slice(0, 200), at: m.at, v: { [u]: 0 }, ...(soon ? { r: 1 } : {}) }, soon ? m.at : m.at - 30 * MIN);
    return { ...(await this.meetView(t)), fresh: true, ...(t.started ? {} : { snack: "Сбор уже назначен" }) };
  }
  private async meetView(t: TableRow<MeetState>, pre: string[] = []): Promise<View> {
    const s = t.state, n = await this.d.names(Object.keys(s.v).map(Number)), by = (k: number) => Object.keys(s.v).filter((u) => s.v[u] === k).map((u) => n.get(Number(u)));
    return {
      card: `meet:${t.id}`, until: Math.min(s.at, this.d.now() + 3 * HOUR),
      text: [...pre, `📅 Сбор: ${s.t}`, `🕒 ${when(s.at)}`, "", ...[["✅ Идут", 0], ["🤔 Думают", 1], ["❌ Не смогут", 2]].map(([l, k]) => `${l}: ${by(k as number).join(", ") || "пока никого"}`), "", ...(s.r ? [] : ["Напомню за полчаса."])].join("\n").trimEnd(),
      kb: inline([[this.b("✅ Иду", "mv", "positive", t.id, 0), this.b("🤔 Думаю", "mv", undefined, t.id, 1)], [this.b("❌ Не смогу", "mv", undefined, t.id, 2), this.b("🏁 Отменить", "mx", undefined, t.id)]]),
    };
  }
  private async meetPress(u: number, peer: number, x: string, id: number, k: number): Promise<View> {
    const adm = x === "mx" && await this.d.chat.need(peer, u, "settings").then(() => true).catch(() => false);
    const r = await this.d.turn<MeetState, string>(peer, "meet", (s, t) => {
      if (t.id !== id || s.at <= this.d.now()) return { r: "Этот сбор уже прошёл", save: false };
      if (x === "mx") return s.o === u || adm ? { r: "", done: true } : { r: "Отменяет тот, кто собирал", save: false };
      if (x !== "mv" || !(k >= 0 && k <= 2)) return { r: "Кнопка устарела", save: false };
      if (s.v[u] === k) return { r: "Уже записано", save: false };
      s.v[u] = k;
      return { r: "Записано" };
    });
    if (!r) return { text: "", snack: "Этот сбор уже прошёл" };
    if (!r.saved) return { text: "", snack: r.r };
    if (!r.done) return { ...(await this.meetView(r.t)), snack: r.r };
    await this.d.drop(peer, `meet:${id}`);
    return { text: `📅 Сбор отменён: ${r.t.state.t}`, fresh: true };
  }

  /** Время вышло (расписание): итог игры, жребий, напоминание о сборе. */
  async finish(t: TableRow<unknown>): Promise<View | null> {
    if (t.kind === "party") return this.end(t as TableRow<PartyState>);
    if (t.kind === "meet") {
      const r = await this.d.turn<MeetState, boolean>(t.peer_id, "meet", (s, q) => {
        if (q.id !== t.id) return { r: false, save: false };
        if (s.r || s.at <= this.d.now()) return { r: false, done: true };
        s.r = 1;
        return { r: true, until: s.at };
      });
      if (!r?.saved) return null;
      if (r.done) { await this.d.drop(t.peer_id, `meet:${t.id}`); return null; }
      const go = Object.entries(r.t.state.v).filter((x) => x[1] === 0).map((x) => Number(x[0])), n = await this.d.names(go);
      return { ...(await this.meetView(r.t, ["⏰ Скоро сбор!", ...(go.length ? [go.map((u) => `[id${u}|${n.get(u)}]`).join(", "), ""] : [""])])), fresh: true };
    }
    const r = await this.d.turn<unknown, null>(t.peer_id, t.kind, (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    if (!r?.done) return null;
    return t.kind === "raf" ? this.rafEnd(r.t as TableRow<RafState>) : this.santaEnd(r.t as TableRow<SantaState>);
  }

  // ---------------- цитаты ----------------

  private async quote(peer: number, u: number, r: { from_id: number; text?: string }): Promise<View> {
    const body = (r.text ?? "").replace(/\s+/g, " ").trim();
    if (r.from_id <= 0) throw new GameError("Цитируем только людей.");
    if (r.from_id === u) throw new GameError("Себя не цитируют. Пусть это сделает кто-нибудь другой.");
    if (body.length < 3 || body.length > 400) throw new GameError("Цитата: от 3 до 400 знаков текста.");
    if (await this.d.chat.extra.barred(peer, u, r.from_id, "цитаты")) throw new GameError("Этот человек просит себя не цитировать.");
    const id = await this.d.store.quoteAdd(peer, r.from_id, u, body, PT.quotes);
    if (!id) return { text: "🗣 Эта цитата уже записана." };
    return { text: `🗣 Записано!\n\n«${body}»\n${await this.link(r.from_id)}\n\nАвтор слов может убрать цитату.`, kb: inline([[this.b("🗑 Убрать", "qx", undefined, id), this.b("🗣 Ещё цитата", "qt", "primary")]]) };
  }
  private async quoteShow(peer: number): Promise<View> {
    const q = await this.d.store.quoteGet(peer);
    if (!q) return { text: "🗣 Цитатник пуст.\n\nСмешная фраза? Ответьте на неё словом «цитата».", fresh: true };
    return { text: ["🗣 Цитата беседы", "", `«${q.body}»`, `${(await this.d.names([q.who])).get(q.who)}, ${q.at.slice(8, 10)}.${q.at.slice(5, 7)}.${q.at.slice(0, 4)}`, "", `Всего записано: ${q.n}`].join("\n"), kb: inline([[this.b("🗣 Ещё цитата", "qt", "primary"), this.b("🗑 Убрать", "qx", undefined, q.id)]]), fresh: true };
  }
  private async quoteDel(peer: number, u: number, id: number): Promise<View> {
    const adm = await this.d.chat.need(peer, u, "settings").then(() => true).catch(() => false);
    if (!(await this.d.store.quoteDel(peer, id, u, adm))) return { text: "", snack: "Убрать может автор слов, тот, кто записал, или админ" };
    return { text: "🗑 Цитата убрана.", kb: inline([[this.b("🗣 Ещё цитата", "qt", "primary")]]) };
  }

  // ---------------- звания, серия, вопрос дня ----------------

  /** Строки званий за неделю; пусто - наградить некого. */
  async titleLines(peer: number, from: string, to: string): Promise<string[]> {
    const r = await this.d.store.weekTitles(peer, from, to), n = await this.d.names([...new Set(Object.values(r).filter((x) => x).map((x) => x!.u))]);
    const l = (k: keyof typeof r, t: string, f: (n: number) => string) => r[k] ? [`${t}: ${n.get(r[k]!.u)}`, `      ${f(r[k]!.n)}`] : [];
    const msg = (k: number) => many(k, "сообщение", "сообщения", "сообщений");
    return [
      ...l("msgs", "🗣 Голос недели", msg), ...l("days", "💛 Душа беседы", (k) => `${many(k, "день", "дня", "дней")} из семи`), ...l("night", "🦉 Сова", (k) => `${msg(k)} после полуночи`),
      ...l("morn", "🌅 Ранняя пташка", (k) => `${msg(k)} до девяти утра`), ...l("quote", "✒ Мастер слова", (k) => many(k, "цитата", "цитаты", "цитат")),
    ];
  }
  async titles(peer: number, cur = true): Promise<View> {
    const now = this.d.now(), wd = (new Date(now + 3 * HOUR).getUTCDay() + 6) % 7, mon = now - wd * DAY;
    const l = await this.titleLines(peer, mskDay(cur ? mon : mon - 7 * DAY), mskDay(cur ? now + DAY : mon));
    return {
      text: cur
        ? ["🏅 Звания недели", "Неделя ещё идёт, всё может поменяться.", "", ...(l.length ? l : ["Пока все молчат. Любое слово может стать званием."]), "", "В понедельник объявлю победителей."].join("\n")
        : ["🏅 Звания прошлой недели", "", ...(l.length ? l : ["Никто не отличился."])].join("\n"),
      kb: weekTabs("ttl", cur, [[this.b("🔥 Серия", "sr")]]), fresh: true,
    };
  }
  private async streak(peer: number): Promise<View> {
    const s = await this.d.store.chatStreak(peer, mskDay(this.d.now()));
    return {
      text: ["🔥 Серия беседы", "", `Дней подряд: ${s.now}`, `Рекорд: ${s.best}`, "", s.today >= 2 ? "✅ Сегодняшний день засчитан." : "⏳ Сегодня ещё не засчитано: нужны хотя бы двое, кто написал.", "", "Количество сообщений не важно, флудить незачем."].join("\n"),
      kb: inline([[this.b("🏅 Звания", "ti", "primary")]]), fresh: true,
    };
  }
  dayQuestion(): View {
    return { text: ["💬 Вопрос дня", "", DAYQ[dayNo(this.d.now()) % DAYQ.length], "", "Отвечайте прямо в беседу."].join("\n"), fresh: true };
  }
  /** Поздравления и вопрос дня по расписанию. */
  async tick(): Promise<string[]> {
    const now = this.d.now(), h = mskHour(now), day = mskDay(now), log: string[] = [];
    if (h >= 10 && h < 21) {
      let n = 0;
      for (const { peer, ids } of await this.d.store.birthdaysDue(day.slice(5), 200)) {
        if (!(await this.d.store.claimEvent(`bd:${peer}:${day}`))) continue;
        const names = await this.d.names(ids);
        await this.d.post(peer, { text: ["🎂 Сегодня день рождения!", "", ...ids.map((u) => `🎉 [id${u}|${names.get(u)}]`), "", GREET[(dayNo(now) + peer) % GREET.length], "", "Поздравляем всей беседой!"].join("\n") });
        if (++n >= 20) break;
      }
      if (n) log.push(`дни рождения: ${n}`);
    }
    if (h >= 12 && h < 20) {
      let n = 0;
      for (const peer of await this.d.store.dayQuestionDue(500)) {
        if (!(await this.d.store.claimEvent(`qd:${peer}:${day}`))) continue;
        await this.d.post(peer, this.dayQuestion());
        if (++n >= 25) break;
      }
      if (n) log.push(`вопрос дня: ${n}`);
    }
    return log;
  }
}
