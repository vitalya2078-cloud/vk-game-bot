// Подкидной дурак на двоих: в беседе друг с другом или с Эль, в личке с Эль.
// В беседе руку видит только хозяин: кнопка «Карты» показывает её всплывашкой, ходят номерами.

import type { ChatModule } from "./chat.ts";
import { GameError, type Rng } from "./engine.ts";
import { WIN, winSparks } from "./glue.ts";
import type { TableRow } from "./chatlife.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";
import type { View } from "./bot.ts";

/** Карта: достоинство * 4 + масть, 0..35. */
const RANKS = ["6", "7", "8", "9", "10", "В", "Д", "К", "Т"], SUITS = ["♠", "♣", "♦", "♥"];
export const cardName = (c: number) => RANKS[c >> 2] + SUITS[c & 3];
export const BOT = -1;
export const DK = { waitMin: 10, idleMin: 20, show: 7 };
/** d - колода (козырь лежит последним), t - козырь, h - руки, p - игроки, a - кто ходит (номер в p), tb - стол, s - какие карты человек видел под номерами. */
export interface DurakState { d: number[]; t: number; h: Record<string, number[]>; p: number[]; a: number; tb: number[][]; s: Record<string, number[]>; log?: string; to?: number; on?: boolean }

export function deal(p: number[], rng: Rng): DurakState {
  const d = Array.from({ length: 36 }, (_, i) => i);
  for (let i = 35; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  const h: Record<string, number[]> = { [p[0]]: d.splice(0, 6), [p[1]]: d.splice(0, 6) }, t = d.at(-1)!;
  // первым ходит младший козырь; нет ни у кого - начинает тот, кого позвали
  const low = (u: number) => Math.min(99, ...h[u].filter((c) => (c & 3) === (t & 3)));
  return { d, t, h, p, a: low(p[0]) < low(p[1]) ? 0 : 1, tb: [], s: {}, on: true };
}
const trump = (s: DurakState, c: number) => (c & 3) === (s.t & 3);
export const beats = (s: DurakState, c: number, by: number) => ((c & 3) === (by & 3) ? by > c : trump(s, by) && !trump(s, c));
const weight = (s: DurakState, c: number) => c + (trump(s, c) ? 100 : 0);
export const sorted = (s: DurakState, l: number[]) => [...l].sort((x, y) => weight(s, x) - weight(s, y));
/** Стол ждёт, чтобы отбились? */
const open = (s: DurakState) => s.tb.length > 0 && s.tb.at(-1)!.length === 1;
export const turnOf = (s: DurakState) => s.p[open(s) ? 1 - s.a : s.a];

/** Чем можно пойти сейчас, от слабых к сильным. */
export function options(s: DurakState, u: number): number[] {
  if (turnOf(s) !== u) return [];
  const h = sorted(s, s.h[u]);
  if (open(s)) return h.filter((c) => beats(s, s.tb.at(-1)![0], c));
  if (!s.tb.length) return h;
  if (s.tb.length >= 6 || !s.h[s.p[1 - s.a]].length) return [];
  const on = new Set(s.tb.flat().map((c) => c >> 2));
  return h.filter((c) => on.has(c >> 2));
}
function refill(s: DurakState, order: number[]): void {
  for (const u of order) while (s.h[u].length < 6 && s.d.length) s.h[u].push(s.d.shift()!);
  s.tb = [];
  s.s = {};
}
/** Ход: номер карты, take - беру, done - бито. */
export function move(s: DurakState, u: number, x: number | "take" | "done"): void {
  if (turnOf(s) !== u) throw new GameError("Сейчас ход соперника.");
  const A = s.p[s.a], D = s.p[1 - s.a];
  if (x === "take") {
    if (!open(s)) throw new GameError("Брать пока нечего.");
    s.h[D].push(...s.tb.flat());
    s.log = "take";
    return refill(s, [A]);
  }
  if (x === "done") {
    if (open(s) || !s.tb.length) throw new GameError("Сначала нужно пойти.");
    s.log = "done";
    refill(s, [A, D]);
    s.a = 1 - s.a;
    return;
  }
  if (!options(s, u).includes(x)) throw new GameError("Этой картой сейчас не пойти.");
  const was = open(s);
  s.h[u] = s.h[u].filter((c) => c !== x);
  if (was) s.tb.at(-1)!.push(x);
  else s.tb.push([x]);
  s.s = {};
  s.log = "";
  if (was && !options(s, A).length) move(s, A, "done"); // подкинуть нечего: бито само
}
/** Кто проиграл: номер, 0 - ничья, null - игра идёт. */
export function loser(s: DurakState): number | null {
  if (s.d.length || s.tb.length) return null;
  const e = s.p.map((u) => !s.h[u].length);
  return e[0] && e[1] ? 0 : e[0] ? s.p[1] : e[1] ? s.p[0] : null;
}
/** Как ходит Эль: слабой картой, козыри бережёт. */
export function botMove(s: DurakState): number | "take" | "done" {
  const o = options(s, BOT), early = s.d.length > 6;
  if (open(s)) return !o.length || (early && trump(s, o[0]) && o[0] >> 2 >= 5 && !trump(s, s.tb.at(-1)![0])) ? "take" : o[0];
  if (!s.tb.length) return o[0];
  const c = o.find((x) => !early || (!trump(s, x) && x >> 2 < 7));
  return c ?? "done";
}
function botPlay(s: DurakState): string[] {
  const say: string[] = [];
  for (let i = 0; i < 30 && loser(s) === null && turnOf(s) === BOT; i++) {
    const x = botMove(s), was = open(s);
    move(s, BOT, x);
    say.push(x === "take" ? "Эль берёт" : x === "done" ? "Эль: бито" : `Эль ${was ? "бьёт" : "ходит"}: ${cardName(x)}`);
  }
  return say;
}

export class Durak {
  constructor(private c: ChatModule, private store: Store, private rng: Rng, private now: () => number) {}

  async command(peer: number, u: number, low: string, target: number | null, addressed: boolean): Promise<View | null> {
    if (!/^(?:в дурака|игра в дурака|играть в дурака|сыграть в дурака|сыграем в дурака|дурак с эль|в дурака с эль)$/.test(low) && !(addressed && low === "дурак")) return null;
    if (target === u) throw new GameError("С собой в дурака не сыграть. Можно со мной: «дурак с Эль».");
    const solo = low.endsWith("с эль") || (target ?? 0) < 0;
    const s: DurakState = solo ? deal([u, BOT], this.rng) : { d: [], t: 0, h: {}, p: [u, 0], a: 0, tb: [], s: {}, ...(target ? { to: target } : {}) };
    if (solo) botPlay(s);
    const r = await this.store.tblOpen<DurakState>(peer, `dk${u}`, s, this.now() + (solo ? DK.idleMin : DK.waitMin) * 60_000);
    if (!r.started && r.state.on && Date.parse(r.until) > this.now()) return { ...(await this.view(r, ["Ваша прошлая партия ещё идёт.", ""])), fresh: true };
    return { ...(await this.view(r)), fresh: true };
  }

  private async who(u: number): Promise<string> {
    return u === BOT ? "Эль" : await this.c.link(u);
  }
  private async view(r: { id: number; kind: string; state: DurakState }, pre: string[] = []): Promise<View> {
    const s = r.state, p = { a: "dk", i: r.id, k: r.kind };
    const b = (label: string, x: string, color: "secondary" | "positive" | "negative" | "primary" = "secondary"): Button => btn.cb(label, { ...p, x }, color);
    if (!s.on) {
      return {
        text: [...pre, "🃏 Подкидной дурак", "", s.to ? `${await this.who(s.p[0])} зовёт сыграть. ${await this.who(s.to)}, садитесь?` : `${await this.who(s.p[0])} тасует колоду. Кто сядет напротив?`].join("\n"),
        kb: inline([[b("🃏 Сяду", "join", "positive"), b("✖ Отмена", "no")]]),
      };
    }
    const at = turnOf(s), def = open(s);
    return {
      text: [
        ...pre, "🃏 Подкидной дурак", "", `Козырь: ${s.d.length ? cardName(s.t) : SUITS[s.t & 3]}, в колоде ${s.d.length}`,
        ...(await Promise.all(s.p.map(async (u) => `▫ ${await this.who(u)}: карт ${s.h[u].length}`))), "",
        ...(s.tb.length ? ["На столе:", ...s.tb.map(([x, y]) => `${cardName(x)} ${y === undefined ? "ждёт ответа" : `побита ${cardName(y)}`}`)] : [s.log === "take" ? "Карты забрали, стол пуст." : s.log === "done" ? "Бито, стол пуст." : "Стол пуст."]), "",
        `${def ? "Отбивается" : "Ходит"} ${await this.who(at)}`, "«Карты» покажет руку только вам, ходите номером.",
      ].join("\n"),
      kb: inline([
        [b("🃏 Карты", "c", "primary"), def ? b("✋ Беру", "take") : b("✅ Бито", "done")],
        [1, 2, 3, 4].map((n) => b(String(n), `${n}`)), [5, 6, 7].map((n) => b(String(n), `${n}`)), [b("🏳 Сдаться", "out", "negative")],
      ]),
    };
  }
  /** Рука для всплывашки: чем можно пойти - под номерами, остальное хвостом. До 90 знаков. */
  private hand(s: DurakState, u: number): string {
    const o = options(s, u).slice(0, DK.show), left = sorted(s, s.h[u].filter((c) => !o.includes(c))).map(cardName).join(" ");
    s.s[u] = o;
    const main = o.length ? o.map((c, i) => `${i + 1}) ${cardName(c)}`).join("  ") : turnOf(s) === u ? (open(s) ? "Бить нечем, жмите «Беру»." : "Подкинуть нечего.") : "Ход соперника.";
    const t = left ? `${main} | ${o.length ? "ещё" : "рука"}: ${left}` : main;
    return t.length > 90 ? `${t.slice(0, 89)}…` : t;
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    const kind = String(p.k), x = String(p.x), gone: View = { text: "", snack: "Эта партия уже закончилась" };
    if (!/^dk\d+$/.test(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    for (let i = 0; i < 5; i++) {
      const r = await this.store.tblGet<DurakState>(peer, kind);
      if (!r || r.id !== Number(p.i)) return gone;
      const s = r.state, save = (done = false) => this.store.tblSave(r.id, r.version, s, done, this.now() + DK.idleMin * 60_000);
      if (!s.on) {
        if (x === "no") {
          if (u !== s.p[0] && u !== s.to) throw new GameError("Отменить может тот, кто позвал.");
          if (await save(true)) return { text: "🃏 Партия не состоялась. Собрать новую: «Эль, дурак»." };
          continue;
        }
        if (x !== "join") return gone;
        if (u === s.p[0]) throw new GameError("Ждём соперника. Не хотите ждать? «Дурак с Эль».");
        if (s.to && u !== s.to) throw new GameError("За этот стол позвали другого.");
        Object.assign(s, deal([s.p[0], u], this.rng));
        if (await save()) return { ...(await this.view(r)), snack: this.hand(s, u) };
        continue;
      }
      if (!s.p.includes(u)) throw new GameError("Вы не за этим столом. Свой: «Эль, дурак».");
      const n = Number(x);
      if (x === "out") {
        if (!(await save(true))) continue;
        return this.over(peer, s, u, ["🏳 Сдача!", ""]);
      }
      if (x === "c" || (n >= 1 && n <= DK.show && turnOf(s) === u && !s.s[u])) { // номер вслепую - сначала покажем карты
        const t = this.hand(s, u);
        if (await save()) return { text: "", snack: t };
        continue;
      }
      if (n >= 1 && n <= DK.show && turnOf(s) === u && s.s[u][n - 1] === undefined) throw new GameError("Под этим номером карты нет. Нажмите «Карты».");
      move(s, u, x === "take" || x === "done" ? x : s.s[u]?.[n - 1] ?? -1);
      const say = s.p.includes(BOT) ? botPlay(s) : [], end = loser(s);
      if (!(await save(end !== null))) continue;
      if (end !== null) return this.over(peer, s, end, say.length ? [...say, ""] : []);
      const mine = turnOf(s) === u ? this.hand({ ...s, s: {} }, u) : x === "take" ? "Карты у вас" : x === "done" ? "Бито" : "Ход сделан";
      return { ...(await this.view(r, say.length ? [...say, ""] : [])), snack: mine };
    }
    throw new GameError("Все нажали сразу. Попробуйте ещё раз.");
  }

  private async over(peer: number, s: DurakState, lose: number, pre: string[]): Promise<View> {
    const kb = inline([[btn.cb("🃏 Ещё партию", { a: "dkN" }, "positive")]]);
    if (!lose) return { text: [...pre, "🤝 Ничья! Обе руки опустели разом."].join("\n"), kb, snack: "Ничья" };
    const win = s.p.find((x) => x !== lose)!, got = win !== BOT && lose !== BOT ? await winSparks(this.store, peer, win, WIN.game, this.now()) : 0;
    return { text: [...pre, `🏆 Победа: ${await this.who(win)}${got ? `, +${got} 🎇` : ""}`, `🃏 В дураках: ${await this.who(lose)}`].join("\n"), kb, snack: "Партия окончена" };
  }

  // ---------- личка: играем с Эль, рука видна целиком ----------

  async solo(u: number, p: Payload | null): Promise<View> {
    const key = `dk:${u}`, x = String(p?.x ?? "");
    let s = JSON.parse((await this.store.kvGet(key)) || "null") as DurakState | null;
    let say: string[] = [];
    if (!s || x === "new") {
      s = deal([u, BOT], this.rng);
      say = botPlay(s);
    } else if (x) {
      const st: DurakState = s;
      if (Number(p?.v) !== this.ver(st)) return this.soloView(st, u, [], "Стол изменился, посмотрите карты");
      if (x === "out") {
        await this.store.kvSet(key, "");
        return this.soloEnd(["🏳 Сдача принимается.", "", "🃏 В дураках: вы"]);
      }
      move(st, u, x === "take" || x === "done" ? x : Number(x));
      say = botPlay(st);
      const end = loser(st);
      if (end !== null) {
        await this.store.kvSet(key, "");
        return this.soloEnd([...say, "", end === 0 ? "🤝 Ничья! Обе руки опустели разом." : end === u ? "🃏 В дураках: вы. Эль улыбается и тасует снова." : "🏆 Вы победили! Эль остаётся в дураках."]);
      }
    }
    await this.store.kvSet(key, JSON.stringify(s));
    return this.soloView(s, u, say);
  }
  private ver(s: DurakState): number {
    return s.d.length * 1000 + s.tb.flat().length * 100 + s.h[s.p[0]].length;
  }
  private soloEnd(l: string[]): View {
    return { text: l.join("\n"), kb: inline([[btn.cb("🃏 Ещё партию", { a: "dkS", x: "new" }, "positive"), btn.cb("🎈 Забавы", { a: "zz" })]]) };
  }
  private soloView(s: DurakState, u: number, say: string[], snack?: string): View {
    const v = this.ver(s), o = options(s, u).slice(0, 8), def = open(s), b = (l: string, x: string, c: "secondary" | "positive" | "negative" | "primary" = "secondary") => btn.cb(l, { a: "dkS", x, v }, c);
    const cards = o.map((c) => b(cardName(c), `${c}`, trump(s, c) ? "positive" : "primary"));
    return {
      text: [
        ...say, ...(say.length ? [""] : []), "🃏 Дурак с Эль", "", `Козырь: ${s.d.length ? cardName(s.t) : SUITS[s.t & 3]}, в колоде ${s.d.length}`, `У Эль карт: ${s.h[BOT].length}`, "",
        ...(s.tb.length ? ["На столе:", ...s.tb.map(([x, y]) => `${cardName(x)} ${y === undefined ? "ждёт ответа" : `побита ${cardName(y)}`}`)] : ["Стол пуст."]), "",
        "Ваша рука:", sorted(s, s.h[u]).map(cardName).join("  "), "", def ? (o.length ? "Отбивайтесь или берите." : "Бить нечем, придётся брать.") : s.tb.length ? "Подкиньте ещё или скажите «бито»." : "Ваш ход.",
      ].join("\n"),
      kb: inline([...[cards.slice(0, 4), cards.slice(4, 8)].filter((r) => r.length), [...(def ? [b("✋ Беру", "take")] : s.tb.length ? [b("✅ Бито", "done")] : []), b("🏳 Сдаться", "out", "negative")]]),
      ...(snack ? { snack } : {}),
    };
  }

  end(r: TableRow<DurakState>): Promise<View | null> {
    return this.store.tblSave(r.id, r.version, r.state, true, Date.parse(r.until)).then((ok) => (ok ? { text: r.state.on ? "🃏 Партия в дурака закрыта: долго никто не ходил." : "🃏 За стол никто не сел, колода убрана." } : null));
  }
}
