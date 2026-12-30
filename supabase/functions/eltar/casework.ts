// «Общее дело»: у каждого своя улика, вора ищут всей беседой. Герой не нужен.

import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, Rng } from "./engine.ts";
import { casePuzzle, Puzzle } from "./riddles.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline, tag } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
export const CASE = { hours: 3, openMin: 5, votes: 2, prize: 0.5, daily: 5 };
/** s - зерно дела, g - у кого какая улика, o - открытые всем, t - когда открывали, v - голоса, w - оправданные промахом */
export interface CaseState { s: number; g: Record<string, number>; o: number[]; t: number; v: Record<string, number>; w: number[] }

/** Сколько голосов нужно: больше половины сыщиков, но не меньше двух. */
export const needVotes = (n: number): number => Math.max(CASE.votes, Math.floor(n / 2) + 1);
/** Кому какую улику: сперва новые, потом повторы по кругу. */
export function dealClue(s: CaseState, n: number): number {
  const count = Array.from({ length: n }, (_, i) => Object.values(s.g).filter((x) => x === i).length + (s.o.includes(i) ? 1 : 0));
  return count.indexOf(Math.min(...count));
}
export const clueText = (z: Puzzle, i: number): string => `${z.opts[i]}: ${z.said![i]}`;

export class Casework {
  constructor(private d: {
    store: Store; chat: ChatModule; rng: Rng; now: () => number;
    names(ids: number[]): Promise<Map<number, string>>;
    turn<R>(peer: number, fn: (s: CaseState, t: TableRow<CaseState>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<CaseState>; r: R; done: boolean; saved: boolean } | null>;
    drop(peer: number, slot: string): Promise<void>;
    pay(u: number, peer: number): Promise<string>;
  }) {}
  private b(l: string, x: string, i: number, color?: "primary" | "positive" | "negative", k?: number): Button {
    return btn.cb(l, { a: "cf", x, i, ...(k === undefined ? {} : { k }) }, color);
  }

  async start(peer: number): Promise<View> {
    // зёрна далеко от номеров дней: ответ загадки дня здесь не встретится
    const st: CaseState = { s: 1_000_000 + Math.floor(this.d.rng() * 1_000_000), g: {}, o: [], t: this.d.now(), v: {}, w: [] };
    const t = await this.d.store.tblOpen<CaseState>(peer, "case", st, this.d.now() + CASE.hours * 60 * MIN);
    return { ...this.view(t), fresh: true, started: t.started };
  }

  view(t: TableRow<CaseState>): View {
    const s = t.state, z = casePuzzle(s.s), n = Object.keys(s.g).length, out = z.opts.length - new Set([...Object.values(s.g), ...s.o]).size;
    const votes = z.opts.map((o, i) => ({ o, i, n: Object.values(s.v).filter((x) => x === i).length })).filter((x) => x.n);
    const who = z.opts.map((o, i) => ({ o, i })).filter((x) => !s.w.includes(x.i)).map((x) => this.b(o6(x.o), "kv", t.id, "primary", x.i));
    return {
      card: `case:${t.id}`, until: Date.parse(t.until),
      text: [
        "🕵 Общее дело", "", z.text[0], "Врёт только вор, остальные говорят правду.", "",
        "1. Возьмите улику: её увидите только вы.", "2. Перескажите её в беседе.", "3. Сложите всё вместе и назовите вора.", "",
        `🔎 Сыщиков: ${n}`, `📜 Улик не найдено: ${out}`,
        ...(s.o.length ? ["", "Открыто всем:", ...s.o.map((i) => `▫ ${clueText(z, i)}`)] : []),
        ...(votes.length ? ["", `Голоса (нужно ${needVotes(n)}):`, ...votes.map((x) => `▫ ${x.o}: ${x.n}`)] : []),
        ...(s.w.length ? ["", `✖ Не виноват: ${s.w.map((i) => z.opts[i]).join(", ")}. Осталась одна попытка.`] : []),
      ].join("\n"),
      kb: inline([[this.b("🔎 Улика", "kc", t.id, "positive"), this.b("📜 Открыть", "ko", t.id)], who.slice(0, 3), who.slice(3)].filter((r) => r.length)),
    };
  }

  async press(u: number, peer: number, x: string, id: number, k: number): Promise<View> {
    const gone: View = { text: "", snack: "Это дело уже закрыто" };
    const r = await this.d.turn<string>(peer, (s, t) => {
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return { r: gone.snack!, save: false };
      const z = casePuzzle(s.s), me = String(u);
      if (x === "kc") {
        if (me in s.g) return { r: clueText(z, s.g[me]), save: false };
        s.g[me] = dealClue(s, z.opts.length);
        return { r: clueText(z, s.g[me]) };
      }
      if (!(me in s.g)) return { r: "Сначала возьмите улику", save: false };
      if (x === "ko") {
        const left = z.opts.map((_, i) => i).filter((i) => !s.o.includes(i) && !Object.values(s.g).includes(i)), wait = s.t + CASE.openMin * MIN - this.d.now();
        if (!left.length) return { r: "Все улики уже у сыщиков: спросите друг друга", save: false };
        if (wait > 0) return { r: `Летописец ищет улику. Ещё ${Math.ceil(wait / MIN)} мин.`, save: false };
        s.o.push(left[0]);
        s.t = this.d.now();
        return { r: "Нашлась ещё одна улика!" };
      }
      if (x !== "kv") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      if (!z.opts[k] || s.w.includes(k)) return { r: "Кнопка устарела", save: false };
      if (s.v[me] === k) return { r: "Ваш голос уже здесь", save: false };
      s.v[me] = k;
      if (Object.values(s.v).filter((v) => v === k).length < needVotes(Object.keys(s.g).length)) return { r: "Голос принят" };
      if (k === z.ans) return { r: "", done: true };
      s.w.push(k);
      s.v = {};
      return s.w.length > 1 ? { r: "", done: true } : { r: `${z.opts[k]} говорит правду!` };
    });
    if (!r) return gone;
    if (r.done) return this.result(r.t);
    return r.saved ? { ...this.view(r.t), snack: r.r } : { text: "", snack: r.r };
  }

  async end(t: TableRow<CaseState>, why?: string): Promise<View | null> {
    const x = await this.d.turn<null>(t.peer_id, (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    return x?.done ? this.result(x.t, why) : null;
  }
  private async result(t: TableRow<CaseState>, why = "Дело закрыто: время вышло."): Promise<View> {
    const s = t.state, z = casePuzzle(s.s), all = Object.keys(s.g).map(Number), win = Object.values(s.v).includes(z.ans) && s.w.length < 2 &&
      Object.values(s.v).filter((v) => v === z.ans).length >= needVotes(all.length);
    await this.d.drop(t.peer_id, `case:${t.id}`);
    const pays = win ? await Promise.all(all.slice(0, 20).map(async (u) => [u, await this.d.pay(u, t.peer_id)] as const)) : [], n = await this.d.names(pays.map((x) => x[0]));
    return {
      text: [
        "🕵 Общее дело", "", win ? `🎉 Дело раскрыто! Вор: ${z.opts[z.ans]}.` : s.w.length > 1 ? `🌫 Вор улизнул. Врёт в этом деле ${z.opts[z.ans]}.` : `🌫 ${why} Врёт здесь ${z.opts[z.ans]}.`, "",
        "Кто что говорил:", ...z.opts.map((_, i) => `${i === z.ans ? "🤥" : "▫"} ${clueText(z, i)}`),
        ...(pays.length ? ["", "🔎 Сыщики:", ...pays.map(([u, g]) => `▫ ${tag(n, u)}${g.startsWith("+") ? `: ${g}` : ""}`)] : []),
      ].join("\n"),
      kb: inline([[this.b("▶ Новое дело", "case", 0, "positive"), this.b("🎉 Другая", "menu", 0)]]), fresh: true,
    };
  }
}
const o6 = (s: string) => s.slice(0, 8);
