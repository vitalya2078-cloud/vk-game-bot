// Марафон: вопросы один за другим, буквы открываются по одной. Чем меньше букв открыто, тем больше очков.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { normAnswer } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { WIN, winSparks } from "./glue.ts";
import { type Ask, MEDALS, type Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import { BANK } from "./quizbank.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload, tag } from "./vk.ts";

const SEC = 1000, DAY = 86_400_000;
/** step - через сколько подсказка; hints - сколько подсказок; quiet - сколько вопросов без ответа, и стоп; max - вопросов в марафоне */
export const MARA = { step: 15 * SEC, hints: 3, quiet: 2, max: 40, idle: 3 * 60 * SEC, prize: 3 };

/** i - вопрос; o - открытые места в ответе; h - подсказок дано; at - когда следующий шаг; n - номер; m - подряд без ответа; k - чей черёд вести время; s - очки; was - что уже спрашивали */
export interface MaraState { by: number; i: number; o: number[]; h: number; at: number; n: number; m: number; k: number; s: Record<string, number>; was: number[] }
const LETTER = /[\p{L}\p{N}]/u;
const word = (i: number) => BANK[i].a[0].toUpperCase();
const letters = (i: number) => [...word(i)].map((c, j) => (LETTER.test(c) ? j : -1)).filter((j) => j >= 0);
export const mask = (i: number, o: number[]) => [...word(i)].map((c, j) => (!LETTER.test(c) ? (c === " " ? "  " : c) : o.includes(j) ? c : "▪")).join(" ");
/** Очки: сколько букв ещё закрыто. */
export const worth = (s: { i: number; o: number[] }) => Math.max(1, letters(s.i).length - s.o.length);

export class Marathon implements Pack {
  readonly id = "mar";
  /** подключает бот */
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.reject(new Error("нет отправки"));
  sync: (peer: number, slot: string, v: View) => Promise<unknown> = () => Promise.resolve();
  drop: (peer: number, slot: string) => Promise<unknown> = () => Promise.resolve();
  wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  bg: (job: Promise<unknown>) => void = (job) => {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(job);
  };
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x;
    if (/^(?:марафон|викторина нон-?стоп|квиз марафон)$/.test(t)) return this.start(u, peer);
    if (/^(?:стоп|марафон стоп|стоп марафон)$/.test(t)) return (await this.c.extra.ext(peer)).mr ? this.stop(u, peer) : t === "стоп" ? null : { text: "🏃 Марафон сейчас не идёт. Начать: «марафон».", note: true };
    const r = t.match(/^топ марафона(?: (?:за )?(день|сегодня|недел[юя]|месяц|год|все время))?$/);
    if (r) return this.top(peer, r[1] ?? "неделя");
    return null;
  }
  press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "go") return this.start(u, peer);
    if (p.k === "stop") return this.stop(u, peer);
    if (p.k === "top") return this.top(peer, String(p.d ?? "неделя"));
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }
  private async start(u: number, peer: number): Promise<View> {
    if (!(await this.c.extra.ext(peer)).mra && !(await this.c.need(peer, u, "settings").then(() => true, () => false))) {
      throw new GameError("🏁 Марафон запускают админы беседы. Позовите их, а играть смогут все.");
    }
    const old = await this.st.tblGet<MaraState>(peer, "mara");
    if (old && Date.parse(old.until) <= this.now()) await this.st.tblSave(old.id, old.version, old.state, true, Date.parse(old.until));
    const s: MaraState = { by: u, i: 0, o: [], h: 0, at: 0, n: 0, m: 0, k: 1, s: {}, was: [] };
    this.next(s);
    const t = await this.st.tblOpen<MaraState>(peer, "mara", s, this.now() + MARA.idle);
    if (!t.started) return { text: "🏃 Марафон уже идёт. Закончить: «Эль, стоп».", note: true };
    await this.c.extra.setExt(peer, { mr: 1 });
    this.run(peer, t.id, t.state.k);
    return { ...this.view(t, ["🏃 Марафон начинается!", "Отвечайте прямо в беседу. Чем меньше букв открыто, тем больше очков.", ""]), fresh: true };
  }
  /** Следующий вопрос: не из тех, что уже были. */
  private next(s: MaraState): void {
    const free = BANK.map((_, i) => i).filter((i) => !s.was.includes(i)), i = free[Math.floor(this.rng() * free.length)];
    Object.assign(s, { i, o: [], h: 0, at: this.now() + MARA.step, n: s.n + 1 });
    s.was.push(i);
  }
  private view(t: TableRow<MaraState>, pre: string[] = []): View {
    const s = t.state;
    return {
      card: `mara:${t.id}`, until: Date.parse(t.until),
      text: [...pre, `❓ Вопрос ${s.n} из ${MARA.max}`, "", BANK[s.i].q, "", mask(s.i, s.o), "", `За ответ: ${worth(s)} ${plural(worth(s), "очко", "очка", "очков")}`].join("\n"),
      kb: inline([[btn.cb("⏹ Стоп", { a: "pk", m: this.id, k: "stop" })]]),
    };
  }
  private async turn<R>(peer: number, id: number, fn: (s: MaraState) => { r: R; done?: boolean } | null): Promise<{ t: TableRow<MaraState>; r: R } | null> {
    for (let i = 0; i < 8; i++) {
      const t = await this.st.tblGet<MaraState>(peer, "mara");
      if (!t || t.id !== id) return null;
      const x = fn(t.state);
      if (!x) return null;
      const until = this.now() + MARA.idle;
      if (await this.st.tblSave(t.id, t.version, t.state, !!x.done, until)) return { t: { ...t, until: new Date(until).toISOString() }, r: x.r };
    }
    return null;
  }

  // ---------------- время ----------------

  private run(peer: number, id: number, k: number): void {
    this.bg(this.loop(peer, id, k).catch((e) => console.error("marathon", peer, e)));
  }
  /** Ведёт время, пока не сменили. Долго не живёт: молчание само закончит марафон за два вопроса. */
  private async loop(peer: number, id: number, k: number): Promise<void> {
    for (let i = 0; i < MARA.quiet * (MARA.hints + 1) + 1; i++) {
      const t = await this.st.tblGet<MaraState>(peer, "mara");
      if (!t || t.id !== id || t.state.k !== k) return;
      await this.wait(Math.max(0, t.state.at - this.now()));
      if (!(await this.step(peer, id, k))) return;
    }
  }
  /** Подсказка, а когда они кончились, ответ и новый вопрос. false - марафон закончен или время ведёт другой. */
  private async step(peer: number, id: number, k: number): Promise<boolean> {
    const r = await this.turn<{ e: "hint" | "miss" | "end"; a: string }>(peer, id, (s) => {
      if (s.k !== k || this.now() < s.at) return null;
      if (s.h < MARA.hints) {
        const all = letters(s.i), hid = all.filter((j) => !s.o.includes(j)), open = Math.min(hid.length - 1, Math.max(1, Math.floor(all.length / 5)));
        for (let j = 0; j < open; j++) s.o.push(hid.splice(Math.floor(this.rng() * hid.length), 1)[0]);
        s.h++;
        s.at = this.now() + MARA.step;
        return { r: { e: "hint", a: "" } };
      }
      const a = word(s.i);
      s.m++;
      if (s.m >= MARA.quiet || s.n >= MARA.max) return { r: { e: "end", a }, done: true };
      this.next(s);
      return { r: { e: "miss", a } };
    });
    if (!r) return false;
    if (r.r.e === "hint") await this.sync(peer, `mara:${id}`, this.view(r.t));
    else if (r.r.e === "miss") await this.send(peer, { ...this.view(r.t, [`⌛ Никто не ответил. Это было: ${r.r.a}`, ""]), fresh: true });
    else await this.send(peer, await this.over(r.t, [`⌛ Это было: ${r.r.a}`, r.t.state.m >= MARA.quiet ? "Все притихли, марафон окончен." : "Вопросы закончились."]));
    return r.r.e !== "end";
  }

  // ---------------- ответы ----------------

  async hear(peer: number, u: number, text: string): Promise<boolean> {
    const t = await this.st.tblGet<MaraState>(peer, "mara");
    if (!t) { await this.c.extra.setExt(peer, { mr: null }); return false; }
    const s0 = t.state, said = normAnswer(text);
    if (!text || text.length > 60 || !BANK[s0.i].a.some((a) => normAnswer(a) === said)) {
      // сервер мог уснуть посреди вопроса: время снова пойдёт от любого сообщения
      if (this.now() > s0.at + 20 * SEC) {
        const r = await this.turn<null>(peer, t.id, (s) => (this.now() > s.at + 20 * SEC ? (s.k++, s.at = this.now(), { r: null }) : null));
        if (r) this.run(peer, t.id, r.t.state.k);
      }
      return false;
    }
    const n0 = s0.n, r = await this.turn<{ pts: number; a: string }>(peer, t.id, (s) => {
      if (s.n !== n0) return null; // кто-то ответил раньше
      const pts = worth(s), a = word(s.i);
      s.s[u] = (s.s[u] ?? 0) + pts;
      s.m = 0;
      s.k++;
      if (s.n >= MARA.max) return { r: { pts, a }, done: true };
      this.next(s);
      return { r: { pts, a } };
    });
    if (!r) return true;
    await this.st.maraAdd(peer, u, mskDay(this.now()), r.r.pts);
    const pre = [`✅ ${await this.c.link(u)}: ${r.r.a}, +${r.r.pts}`];
    if (n0 >= MARA.max) await this.send(peer, await this.over(r.t, [...pre, "Вопросы закончились."]));
    else {
      this.run(peer, t.id, r.t.state.k);
      await this.send(peer, { ...this.view(r.t, [...pre, ...(await this.lead(r.t.state)), ""]), fresh: true });
    }
    return true;
  }
  private async lead(s: MaraState): Promise<string[]> {
    const l = Object.entries(s.s).sort((a, b) => b[1] - a[1]).slice(0, 3), n = await this.c.names(l.map(([u]) => Number(u)));
    return l.length > 1 ? l.map(([u, p], i) => `${MEDALS(i)} ${tag(n, Number(u))}: ${p}`) : [];
  }

  // ---------------- конец ----------------

  async stop(u: number, peer: number): Promise<View> {
    const t = await this.st.tblGet<MaraState>(peer, "mara");
    if (!t) return { text: "", snack: "Марафон уже закончен" };
    if (t.state.by !== u) await this.c.need(peer, u, "settings");
    const r = await this.turn<null>(peer, t.id, () => ({ r: null, done: true }));
    return r ? this.over(r.t, ["⏹ Марафон остановлен."]) : { text: "", snack: "Марафон уже закончен" };
  }
  async end(t: TableRow<unknown>): Promise<View | null> {
    const r = await this.turn<null>(t.peer_id, t.id, () => ({ r: null, done: true }));
    return r ? this.over(r.t, ["Все притихли, марафон окончен."]) : null;
  }
  private async over(t: TableRow<MaraState>, pre: string[]): Promise<View> {
    await this.c.extra.setExt(t.peer_id, { mr: null });
    await this.drop(t.peer_id, `mara:${t.id}`);
    const l = Object.entries(t.state.s).map(([u, p]) => ({ u: Number(u), p })).sort((a, b) => b.p - a.p), n = await this.c.names(l.map((x) => x.u)), rows: string[] = [];
    for (const [i, x] of l.slice(0, 10).entries()) {
      // искры за марафон, а не за одиночную прогулку по вопросам
      const sp = l.length > 1 && i < MARA.prize ? await winSparks(this.st, t.peer_id, x.u, WIN.game, this.now()) : 0;
      rows.push(`${MEDALS(i)} ${tag(n, x.u)}: ${x.p}${sp ? `, +${sp} 🎇` : ""}`);
    }
    return {
      text: ["🏁 Итог марафона", ...pre, "", ...(rows.length ? rows : ["Очков никто не взял."])].join("\n"),
      kb: inline([[btn.cb("▶ Ещё раз", { a: "pk", m: this.id, k: "go" }, "positive"), btn.cb("🏆 Топ", { a: "pk", m: this.id, k: "top" })]]), fresh: true,
    };
  }
  private async top(peer: number, d: string): Promise<View> {
    const days = /^(?:день|сегодня)$/.test(d) ? 1 : /^нед/.test(d) ? 7 : d === "месяц" ? 30 : d === "год" ? 365 : 0;
    const r = await this.st.maraTop(peer, days ? mskDay(this.now() - (days - 1) * DAY) : "2020-01-01"), n = await this.c.names(r.top.map((x) => x.id));
    const name = days === 1 ? "за сегодня" : days === 7 ? "за неделю" : days === 30 ? "за 30 дней" : days === 365 ? "за год" : "за всё время";
    return {
      text: [`🏆 Топ марафона ${name}`, "", ...(r.top.length ? r.top.map((x, i) => `${MEDALS(i)} ${tag(n, x.id)}: ${x.pts} ${plural(x.pts, "очко", "очка", "очков")}, верных ${x.n}`) : ["Пока пусто. Начать: «марафон»."]), ...(r.place && r.of > 1 ? ["", `Беседа на ${r.place} месте из ${r.of}`] : [])].join("\n"),
      kb: inline([(["день", "неделя", "месяц"] as const).map((x) => btn.cb(x[0].toUpperCase() + x.slice(1), { a: "pk", m: this.id, k: "top", d: x }, (/^нед/.test(d) ? "неделя" : d === "сегодня" ? "день" : d) === x ? "primary" : "secondary"))]), priv: true,
    };
  }
}
