// Шумные игры на всю беседу: «Стулья» (кто не успел сесть, вылетает) и «Найди дома» (ищем вещь, шлём фото, голосуем).
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { WIN, winSparks } from "./glue.ts";
import { type Ask, MEDALS, type Pack } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";

const MIN = 60_000, SEC = 1000;
/** Стулья: от скольких до скольких человек, сколько ждём сбора, сколько играет музыка, сколько даём сесть. */
export const CHAIR = { min: 3, max: 12, lobby: 10 * MIN, song: [5 * SEC, 12 * SEC], sit: 15 * SEC };
export const FIND = { minutes: 10, max: 10, down: 2, prize: 3 };

/** ph: l - сбор, m - музыка, s - садимся; o - музыка стихла в это время; f - поторопились; sit - кто уже сел; last - вылетели только что */
export interface ChairState { by: number; p: number[]; ph: "l" | "m" | "s"; n: number; o: number; f: number[]; sit: number[]; out: number[]; last?: number[] }
/** t - начали; f - что прислали: кто, когда, фото, голоса против */
export interface FindState { by: number; w: string; t: number; f: { u: number; t: number; id: string; no: number[] }[] }

export const THINGS = `ложка с узором; носок без пары; старая батарейка; ключ, от которого вы не помните замок; книга с закладкой; что-нибудь жёлтое; пуговица; кружка с рисунком; магнит с холодильника; катушка ниток;
открытка; игрушка из детства; линейка; крышка от банки; свечка; прищепка; монетка не из рубля; самая маленькая вещь на столе; что-нибудь в клетку; расчёска; лампочка; журнал или газета; скрепка;
тёрка; комнатное растение; что-нибудь деревянное; старый провод; варежка или перчатка; фантик; игральная карта или кубик; что-нибудь круглое и синее; зонт; пакет с пакетами; отвёртка; губка; ёлочная игрушка;
чайная ложка; что-нибудь полосатое; наклейка; самый старый предмет в комнате; карандаш короче пальца; рулетка или сантиметр; вещь, которую вы давно хотели выбросить; напёрсток или иголка; скотч; лупа или очки;
что-нибудь с цифрой семь; мыло необычной формы; то, чем вы пользуетесь раз в год; мягкая игрушка`.split(/;\s*/).map((x) => x.replace(/\s+/g, " ").trim());

const gone: View = { text: "", snack: "Эта игра уже закончилась" };
export class Halls implements Pack {
  readonly id = "hal";
  /** убрать карточку законченной игры */
  drop: (peer: number, slot: string) => Promise<unknown> = () => Promise.resolve();
  /** подключает бот: показать сообщение, ждать, не дать серверу уснуть, пока ждём */
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.reject(new Error("нет отправки"));
  wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  bg: (job: Promise<unknown>) => void = (job) => {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(job);
  };
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    if (/^(?:стулья|игра стулья|музыкальные стулья)$/.test(x.t)) return this.chairs(x.u, x.peer);
    if (/^(?:найди дома|найди вещь|ищем дома)$/.test(x.t)) return this.find(x.u, x.peer);
    return null;
  }
  press(u: number, peer: number, p: Payload): Promise<View> {
    const k = String(p.k), i = Number(p.i);
    if (k === "new") return this.chairs(u, peer);
    if (k === "fnew") return this.find(u, peer);
    if (k === "sit") return this.sit(u, peer, i, Number(p.n));
    if (k === "no") return this.down(u, peer, i, Number(p.n));
    if (k === "fend") return this.findEnd(u, peer, i);
    return this.lobby(u, peer, i, k);
  }
  /** Долго никто не ходил: расписание закрывает игру. */
  async end(t: TableRow<unknown>): Promise<View | null> {
    if (t.kind === "find") return this.found(t as TableRow<FindState>);
    const s = t.state as ChairState;
    if (!(await this.st.tblSave(t.id, t.version, s, true, Date.parse(t.until)))) return null;
    return { text: s.ph === "l" ? "🪑 Стулья так и не собрались. Позвать снова: «Эль, стулья»." : "🪑 Музыканты разошлись, игра закрыта. Ещё раз: «Эль, стулья»." };
  }

  private b(label: string, k: string, i = 0, color?: "primary" | "positive" | "negative", n?: number): Button {
    return btn.cb(label, { a: "pk", m: this.id, k, ...(i ? { i } : {}), ...(n === undefined ? {} : { n }) }, color);
  }
  /** Перечитать, сделать ход, записать, если никто не опередил. */
  private async turn<S, R>(peer: number, kind: string, id: number, fn: (s: S) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<S>; r: R; saved: boolean } | null> {
    for (let i = 0; i < 12; i++) {
      const t = await this.st.tblGet<S>(peer, kind);
      if (!t || t.id !== id) return null;
      const x = fn(t.state);
      if (x.save === false) return { t, r: x.r, saved: false };
      if (await this.st.tblSave(t.id, t.version, t.state, !!x.done, x.until ?? Date.parse(t.until))) return { t, r: x.r, saved: true };
    }
    throw new GameError("Все нажали сразу. Попробуйте ещё раз.");
  }
  private async list(ids: number[]): Promise<string[]> {
    const n = await this.c.names(ids);
    return ids.map((x) => n.get(x) ?? "Участник");
  }
  /** Прошлая игра уже просрочена: закрываем и начинаем новую. */
  private async sweep(peer: number, kind: string): Promise<void> {
    const t = await this.st.tblGet<unknown>(peer, kind);
    if (t && Date.parse(t.until) <= this.now()) await this.st.tblSave(t.id, t.version, t.state, true, Date.parse(t.until));
  }

  // ---------------- стулья ----------------

  private async chairs(u: number, peer: number): Promise<View> {
    await this.sweep(peer, "chair");
    const t = await this.st.tblOpen<ChairState>(peer, "chair", { by: u, p: [u], ph: "l", n: 0, o: 0, f: [], sit: [], out: [] }, this.now() + CHAIR.lobby);
    if (!t.started && t.state.ph !== "l") return { text: "🪑 Стулья уже идут, досмотрим эту игру. Прервать: «Эль, стоп».", note: true };
    const v = await this.lobbyView(t);
    return { ...v, fresh: true, ...(t.started ? {} : { text: `⏳ Сбор уже идёт, вступайте.\n\n${v.text}`, snack: "Сбор уже идёт" }) };
  }
  private async lobbyView(t: TableRow<ChairState>): Promise<View> {
    const s = t.state;
    return {
      text: ["🪑 Стулья", "", "Стульев на один меньше, чем игроков. Когда музыка стихнет, жмите «Сесть». Кто не успел, вылетает.", "", `Играют: ${s.p.length}`, ...(await this.list(s.p)).map((x) => `• ${x}`), "", s.p.length < CHAIR.min ? `Нужно хотя бы ${CHAIR.min} человека.` : "Можно начинать."].join("\n"),
      kb: inline([[this.b("🪑 Играю", "in", t.id, "positive"), this.b("▶ Начать", "go", t.id, "primary")]]),
    };
  }
  private async lobby(u: number, peer: number, id: number, k: string): Promise<View> {
    if (k !== "in" && k !== "go") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const r = await this.turn<ChairState, string>(peer, "chair", id, (s) => {
      if (s.ph !== "l") return { r: "Уже начали. Следующая игра ваша!", save: false };
      if (k === "in") {
        if (s.p.includes(u)) return { r: "Вы уже в игре", save: false };
        if (s.p.length >= CHAIR.max) return { r: "Все места заняты", save: false };
        s.p.push(u);
        return { r: "Вы в игре!", until: this.now() + CHAIR.lobby };
      }
      if (!s.p.includes(u)) return { r: "Начинают те, кто играет", save: false };
      if (s.p.length < CHAIR.min) return { r: `Нужно хотя бы ${CHAIR.min} человека`, save: false };
      this.music(s);
      return { r: "", until: this.now() + 3 * MIN };
    });
    if (!r) return gone;
    if (!r.saved) return { text: "", snack: r.r };
    if (k === "in") return { ...(await this.lobbyView(r.t)), snack: r.r };
    this.run(peer, r.t.id, r.t.state.n);
    return { text: `🎶 Музыка играет!\n\nИгроков: ${r.t.state.p.length}, стульев: ${r.t.state.p.length - 1}\nЖдите тишины. Кто поторопится, споткнётся.`, kb: inline([[this.b("🪑 Сесть", "sit", id, "primary", r.t.state.n)]]) };
  }
  private music(s: ChairState): void {
    const [a, b] = CHAIR.song;
    Object.assign(s, { ph: "m", n: s.n + 1, o: this.now() + a + Math.floor(this.rng() * (b - a)), f: [], sit: [] });
  }
  /** Круг идёт сам: ждём тишину, объявляем, ждём опоздавших. */
  private run(peer: number, id: number, n: number): void {
    this.bg(this.round(peer, id, n).catch((e) => console.error("chairs", peer, e)));
  }
  private async round(peer: number, id: number, n: number): Promise<void> {
    const t = await this.st.tblGet<ChairState>(peer, "chair");
    if (!t || t.id !== id || t.state.n !== n || t.state.ph !== "m") return;
    await this.wait(Math.max(0, t.state.o - this.now()));
    if (!(await this.quiet(peer, id, n))) return;
    await this.wait(CHAIR.sit);
    const r = await this.turn<ChairState, boolean>(peer, "chair", id, (s) => (s.n === n && s.ph === "s" ? { r: true, ...this.judge(s) } : { r: false, save: false }));
    if (r?.saved) await this.told(peer, r.t);
  }
  /** Музыка стихла: объявляет тот, кто первым это заметил. */
  private async quiet(peer: number, id: number, n: number): Promise<boolean> {
    const r = await this.turn<ChairState, null>(peer, "chair", id, (s) => {
      if (s.n !== n || s.ph !== "m") return { r: null, save: false };
      s.ph = "s";
      return { r: null, until: this.now() + 3 * MIN };
    });
    if (!r?.saved) return false;
    await this.send(peer, { text: `🛑 Тишина! Садимся!\n\nСтульев: ${r.t.state.p.length - 1}`, kb: inline([[this.b("🪑 Сесть", "sit", id, "positive", n)]]), fresh: true });
    return true;
  }
  /** Кто сел, остаётся. Не сел никто - круг не считается. */
  private judge(s: ChairState): { done: boolean; until: number } {
    if (s.sit.length) {
      s.last = s.p.filter((x) => !s.sit.includes(x));
      s.out.push(...s.last);
      s.p = [...s.sit];
    }
    const idle = !s.sit.length;
    if (s.p.length > 1 && !idle) this.music(s);
    return { done: s.p.length < 2 || idle, until: this.now() + 3 * MIN };
  }
  private async told(peer: number, t: TableRow<ChairState>): Promise<void> {
    const s = t.state;
    if (s.p.length > 1 && !s.sit.length && s.ph === "s") return void (await this.send(peer, { text: "🪑 Никто не сел! Похоже, все ушли танцевать. Игра закрыта, ещё раз: «Эль, стулья».", fresh: true }));
    if (s.p.length === 1) {
      const n = await winSparks(this.st, peer, s.p[0], WIN.game, this.now()), back = await this.list([...s.out].reverse().slice(0, 3));
      return void (await this.send(peer, {
        text: ["🏆 Последний стул занят!", "", `Победа: ${await this.c.link(s.p[0])}${n ? `, +${n} 🎇` : ""}`, ...(back.length ? ["", "Почти успели:", ...back.map((x) => `• ${x}`)] : [])].join("\n"),
        kb: inline([[this.b("▶ Ещё раз", "new", 0, "positive")]]), fresh: true,
      }));
    }
    const lost = await this.list(s.last ?? []);
    await this.send(peer, {
      text: ["🪑 Без стула:", ...lost.map((x) => `• ${x}`), "", `🎶 Музыка снова играет. Игроков: ${s.p.length}, стульев: ${s.p.length - 1}`].join("\n"),
      kb: inline([[this.b("🪑 Сесть", "sit", t.id, "primary", s.n)]]), fresh: true,
    });
    this.run(peer, t.id, s.n);
  }
  private async sit(u: number, peer: number, id: number, n: number): Promise<View> {
    const at = this.now();
    // сервер мог уснуть, пока играла музыка: тишину объявит первый, кто нажал
    const cur = await this.st.tblGet<ChairState>(peer, "chair");
    if (cur?.id === id && cur.state.n === n && cur.state.ph === "m" && at > cur.state.o + 4 * SEC) await this.quiet(peer, id, n);
    let full = false;
    const r = await this.turn<ChairState, string>(peer, "chair", id, (s) => {
      full = false;
      if (s.n !== n || s.ph === "l") return { r: "Этот круг уже закончился", save: false };
      if (!s.p.includes(u)) return { r: s.out.includes(u) ? "Вы уже без стула. Болейте за друзей!" : "Вы не в игре. Ждём в следующей!", save: false };
      if (s.ph === "m") {
        if (s.f.includes(u)) return { r: "Рано! Музыка ещё играет", save: false };
        s.f.push(u);
        return { r: "Рано! Споткнулись: теперь садиться придётся в два нажатия" };
      }
      if (s.sit.includes(u)) return { r: "Вы уже сидите", save: false };
      if (s.f.includes(u)) {
        s.f = s.f.filter((x) => x !== u);
        return { r: "Встали на ноги. Ещё раз, скорее!" };
      }
      s.sit.push(u);
      if (s.sit.length < s.p.length - 1) return { r: "Сели! 🪑" };
      full = true;
      return { r: "Успели! 🪑", ...this.judge(s) };
    });
    if (!r) return gone;
    return { text: "", snack: r.r, ...(r.saved && full ? { after: () => this.told(peer, r.t) } : {}) };
  }

  // ---------------- найди дома ----------------

  private async find(u: number, peer: number): Promise<View> {
    await this.sweep(peer, "find");
    const w = THINGS[Math.floor(this.rng() * THINGS.length)];
    const t = await this.st.tblOpen<FindState>(peer, "find", { by: u, w, t: this.now(), f: [] }, this.now() + FIND.minutes * MIN);
    if (t.started) await this.c.extra.setExt(peer, { fd: 1 });
    return { ...(await this.findView(t, t.started ? [] : ["⏳ Поиск уже идёт, вот он.", ""])), fresh: true, ...(t.started ? {} : { snack: "Уже ищем" }) };
  }
  private async findView(t: TableRow<FindState>, pre: string[] = []): Promise<View> {
    const s = t.state, n = await this.list(s.f.map((x) => x.u)), votes = s.f.map((x, i) => ({ x, i })).filter(({ x }) => x.no.length < FIND.down).slice(-6);
    const rows: Button[][] = [];
    for (let i = 0; i < votes.length; i += 3) rows.push(votes.slice(i, i + 3).map(({ i: k }) => this.b(`👎 ${k + 1}`, "no", t.id, undefined, k)));
    return {
      card: `find:${t.id}`, until: Date.parse(t.until),
      text: [...pre, "🏠 Найди дома", "", `Ищем: ${s.w}`, "", `Сфотографируйте и пришлите сюда. Времени: ${FIND.minutes} минут.`, ...(s.f.length ? ["", "Нашли:", ...s.f.map((x, i) => `${i + 1}. ${n[i]}, ${took(x.t - s.t)}${x.no.length >= FIND.down ? ", ❌ не засчитано" : ""}`), "", `Не то на фото? Жмите 👎 с этим номером. Два голоса, и находка не считается.`] : [])].join("\n"),
      kb: inline([...rows, [this.b("🏁 Итог", "fend", t.id, "positive")]]),
    };
  }
  /** Фото в беседе, пока идёт игра. */
  async photo(m: IncomingMessage): Promise<View | null> {
    // deno-lint-ignore no-explicit-any
    const p = (m.attachments as any[] | undefined)?.find((x) => x?.type === "photo")?.photo;
    if (!p?.id || !(await this.c.extra.ext(m.peer_id)).fd) return null;
    const t = await this.st.tblGet<FindState>(m.peer_id, "find");
    if (!t || Date.parse(t.until) <= this.now()) return null;
    const id = `${p.owner_id}_${p.id}`, old = Number(p.date) > 0 && Number(p.date) * 1000 < t.state.t - 30 * SEC;
    if (old) return { text: "🕰 Это фото сделано до начала игры. Нужно свежее!", note: true };
    const r = await this.turn<FindState, boolean>(m.peer_id, "find", t.id, (s) => {
      if (s.f.length >= FIND.max || s.f.some((x) => x.u === m.from_id || x.id === id)) return { r: false, save: false };
      s.f.push({ u: m.from_id, t: this.now(), id, no: [] });
      return { r: true };
    });
    if (!r?.saved) return null;
    return { ...(await this.findView(r.t, [`📸 ${(await this.list([m.from_id]))[0]} находит!`, ""])), fresh: true };
  }
  private async down(u: number, peer: number, id: number, k: number): Promise<View> {
    const r = await this.turn<FindState, string>(peer, "find", id, (s) => {
      const x = s.f[k];
      if (!x) return { r: "Кнопка устарела", save: false };
      if (x.u === u) return { r: "Свою находку не судят", save: false };
      if (x.no.includes(u)) return { r: "Ваш голос уже здесь", save: false };
      x.no.push(u);
      return { r: x.no.length >= FIND.down ? "Находка не засчитана" : "Голос принят" };
    });
    if (!r) return gone;
    return r.saved ? { ...(await this.findView(r.t)), snack: r.r } : { text: "", snack: r.r };
  }
  private async findEnd(u: number, peer: number, id: number): Promise<View> {
    const t = await this.st.tblGet<FindState>(peer, "find");
    if (!t || t.id !== id) return gone;
    if (t.state.by !== u && !t.state.f.some((x) => x.u === u)) return { text: "", snack: "Итог подводит тот, кто начал, или кто нашёл" };
    return (await this.found(t)) ?? gone;
  }
  private async found(t: TableRow<FindState>): Promise<View | null> {
    const r = await this.turn<FindState, null>(t.peer_id, "find", t.id, () => ({ r: null, done: true }));
    if (!r?.saved) return null;
    await this.c.extra.setExt(t.peer_id, { fd: null });
    await this.drop(t.peer_id, `find:${t.id}`);
    const s = r.t.state, ok = s.f.filter((x) => x.no.length < FIND.down), out: string[] = [];
    for (const [i, x] of ok.entries()) {
      const n = i < FIND.prize ? await winSparks(this.st, t.peer_id, x.u, WIN.game, this.now()) : 0;
      out.push(`${MEDALS(i)} ${await this.c.link(x.u)}, ${took(x.t - s.t)}${n ? `, +${n} 🎇` : ""}`);
    }
    return { text: ["🏠 Найди дома: итог", "", `Искали: ${s.w}`, "", ...(out.length ? out : ["Никто не нашёл. Может, оно и к лучшему."])].join("\n"), kb: inline([[this.b("▶ Ещё вещь", "fnew", 0, "positive")]]), fresh: true };
  }
}
const took = (ms: number) => { const s = Math.max(1, Math.round(ms / SEC)); return s < 60 ? `${s} с` : `${Math.floor(s / 60)} ${plural(Math.floor(s / 60), "минута", "минуты", "минут")} ${s % 60} с`; };
