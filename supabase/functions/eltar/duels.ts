// Игры с другом по ссылке: крестики, морской бой, дуэль знаний. Герой не нужен.
// Партия лежит в link_games; версия не даёт двум ходам затереть друг друга.

import { GameError, Player, Rng } from "./engine.ts";
import { KNOW } from "./know.ts";
import { quizOrder } from "./salon.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export type LinkKind = "ttt" | "sea" | "quiz";
export const LK_TITLE: Record<LinkKind, string> = { ttt: "❌ Крестики", sea: "🚢 Морской бой", quiz: "🧠 Дуэль знаний" };
export const LK = { max: 5, questions: 7, size: 5, ships: [3, 2, 1] };
/** t - чей ход (0 или 1); bd - поле крестиков; f - корабли обоих; h - выстрелы каждого по чужому полю; q - вопросы, r - ответы (1 верно) */
export interface LinkState { k: LinkKind; an: string; bn?: string; bot?: true; t: number; bd?: string; f?: string[]; h?: string[]; q?: number[]; r?: string[]; w?: number }
export interface LinkRow { code: string; a: number; b: number | null; state: LinkState; version: number; done: boolean }

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
export const tttWin = (b: string, c: string): boolean => LINES.some((l) => l.every((i) => b[i] === c));
/** Ход Летописца: выиграть, помешать, занять середину; иногда зевает, чтобы его можно было победить. */
export function tttBot(b: string, rng: Rng): number {
  const free = [...b].flatMap((c, i) => (c === "." ? [i] : [])), put = (i: number, c: string) => b.slice(0, i) + c + b.slice(i + 1);
  const win = free.find((i) => tttWin(put(i, "o"), "o")), stop = free.find((i) => tttWin(put(i, "x"), "x"));
  if (win !== undefined) return win;
  if (stop !== undefined && rng() < 0.8) return stop;
  return free.includes(4) && rng() < 0.7 ? 4 : free[Math.floor(rng() * free.length)];
}
const N = LK.size, near = (i: number, diag: boolean) => {
  const x = i % N, y = Math.floor(i / N), out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if ((!dx && !dy) || (!diag && dx && dy) || x + dx < 0 || x + dx >= N || y + dy < 0 || y + dy >= N) continue;
    out.push(i + dx + dy * N);
  }
  return out;
};
/** Расставить корабли так, чтобы они не касались друг друга даже углами. */
export function seaField(rng: Rng): string {
  for (;;) {
    const f = Array(N * N).fill(".");
    let ok = true;
    for (const [no, len] of LK.ships.entries()) {
      const spots: number[][] = [];
      for (let i = 0; i < N * N; i++) for (const d of [1, N]) {
        const c = Array.from({ length: len }, (_, k) => i + k * d);
        if ((d === 1 ? i % N + len > N : c.at(-1)! >= N * N) || c.some((q) => f[q] !== "." || near(q, true).some((z) => f[z] !== "."))) continue;
        spots.push(c);
      }
      if (!spots.length) { ok = false; break; }
      for (const q of spots[Math.floor(rng() * spots.length)]) f[q] = String(no);
    }
    if (ok) return f.join("");
  }
}
const sunk = (f: string, h: string, i: number) => [...f].every((c, k) => c !== f[i] || h[k] === "x");
const allSunk = (f: string, h: string) => [...f].every((c, k) => c === "." || h[k] === "x");
/** Выстрел: h с отметкой; вокруг потопленного корабля клетки открываются сами. */
export function seaShot(f: string, h: string, i: number): { h: string; hit: boolean; sunk: boolean } {
  const a = [...h], hit = f[i] !== ".";
  a[i] = hit ? "x" : "o";
  const s = hit && sunk(f, a.join(""), i);
  if (s) [...f].forEach((c, k) => { if (c === f[i]) for (const z of near(k, true)) if (a[z] === ".") a[z] = "o"; });
  return { h: a.join(""), hit, sunk: s };
}
export function seaBot(f: string, h: string, rng: Rng): number {
  const open = [...h].flatMap((c, i) => (c === "." ? [i] : []));
  const hunt = open.filter((i) => near(i, false).some((z) => h[z] === "x" && !sunk(f, h, z)));
  const l = hunt.length ? hunt : open;
  return l[Math.floor(rng() * l.length)];
}
const ROWS = "АБВГД", spot = (i: number) => `${ROWS[Math.floor(i / N)]}${i % N + 1}`;
const field = (cell: (i: number) => string) => ["▫ 1⃣2⃣3⃣4⃣5⃣", ...Array.from({ length: N }, (_, y) => `${ROWS[y]} ${Array.from({ length: N }, (_, x) => cell(y * N + x)).join("")}`)];

export class Duels {
  constructor(private c: {
    store: Store; now: () => number; rng: Rng; groupId(): Promise<number>;
    sendView(to: number, v: View): Promise<unknown>; name(u: number): Promise<string>;
  }) {}
  private b(l: string, x: string, e: Record<string, string | number> = {}, color?: "primary" | "positive" | "negative"): Button {
    return btn.cb(l, { a: "zx", x, ...e }, color);
  }
  private back = () => this.b("👥 Другая игра", "gm");
  private tail = (p: Player | null, home = true): Button[][] => [...(home ? [[this.back()]] : []), ...(p ? [] : [[btn.cb("🎮 Начать игру", { a: "start" }, "positive")]])];

  async menu(u: number, p: Player | null): Promise<View> {
    const l = (await this.c.store.linkMine(u, 2)).filter((g) => g.b || g.state.bot);
    const vs = (g: LinkRow) => (g.a === u ? g.state.bn : g.state.an) ?? "друг";
    return {
      text: [
        "👥 Игры с другом", "Пришлите другу ссылку, и он сразу в игре. Герой не нужен.", "", LK_TITLE.ttt, "      три в ряд", LK_TITLE.sea, "      поле 5×5, три корабля", LK_TITLE.quiz, `      ${LK.questions} одинаковых вопросов, кто больше знает`, "",
        "Друг занят? В первые две можно сыграть с Летописцем.",
      ].join("\n"),
      kb: inline([...l.map((g) => [this.b(`▶ ${LK_TITLE[g.state.k].split(" ")[0]} Против: ${vs(g)}`.slice(0, 26), "gv", { c: g.code }, "positive")]), ...(["ttt", "sea", "quiz"] as const).map((k) => [this.b(LK_TITLE[k], "gk", { k }, "primary")]), [btn.cb("🃏 Дурак с Эль", { a: "dkS" }, "primary")], ...this.tail(p, false)]),
    };
  }
  pick(k: LinkKind): View {
    if (!Object.hasOwn(LK_TITLE, k)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return {
      text: [LK_TITLE[k], "", ...(k === "ttt" ? ["Поставьте три знака в ряд раньше соперника."] : k === "sea" ? ["У каждого три корабля: на три, две и одну клетку. Стоят сами, друг друга не касаются.", "Попали: стреляете ещё раз."] : ["Вы ответите на семь вопросов, потом друг ответит на те же. Подглядывать нечестно, но мы не узнаем."]), "", "С кем сыграем?"].join("\n"),
      kb: inline([[this.b("👥 С другом", "gn", { k }, "positive")], ...(k === "quiz" ? [] : [[this.b("📜 С Летописцем", "gn", { k, z: 1 }, "primary")]]), [this.back()]]),
    };
  }
  async create(u: number, p: Player | null, k: LinkKind, bot: boolean): Promise<View> {
    if (!Object.hasOwn(LK_TITLE, k) || (bot && k === "quiz")) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const r = this.c.rng, st: LinkState = { k, an: await this.c.name(u), t: 0, ...(bot ? { bot: true, bn: "Летописец" } : {}) };
    if (k === "ttt") st.bd = ".........";
    if (k === "sea") Object.assign(st, { f: [seaField(r), seaField(r)], h: [".".repeat(N * N), ".".repeat(N * N)] });
    if (k === "quiz") {
      const q = new Set<number>();
      while (q.size < LK.questions) q.add(Math.floor(r() * KNOW.length));
      Object.assign(st, { q: [...q], r: ["", ""] });
    }
    const code = Array.from({ length: 9 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("");
    await this.c.store.linkNew(code, u, st, LK.max);
    return this.view(u, p, code);
  }
  private async get(code: string): Promise<LinkRow> {
    const g = /^[a-z0-9]{9}$/.test(code) ? await this.c.store.linkGet(code) : null;
    if (!g) throw new GameError("Этой партии уже нет. Начните новую: «игры с другом».");
    return g;
  }
  /** Пришли по ссылке: сесть на свободное место или вернуться в свою партию. */
  async join(u: number, p: Player | null, code: string): Promise<View> {
    const g = await this.get(code);
    if (g.a !== u && g.b !== u) {
      const busy = { text: "👥 В этой партии уже двое. Начните свою и позовите друга.", kb: inline([[this.back()]]) };
      if (g.b || g.state.bot || g.done) return busy;
      const bn = await this.c.name(u);
      if (!(await this.c.store.linkSave(code, g.version, u, { ...g.state, bn }, false))) return busy;
      if (g.state.k !== "quiz") await this.c.sendView(g.a, { text: `${LK_TITLE[g.state.k]}\n\n${bn} принимает вызов! Первый ход ваш.`, kb: inline([[this.b("▶ К партии", "gv", { c: code }, "positive")]]) }).catch((e) => console.error("duel join", e));
    }
    return this.view(u, p, code);
  }

  async view(u: number, p: Player | null, code: string, pre: string[] = [], row = -1): Promise<View> {
    const g = await this.get(code), s = g.state, me = g.a === u ? 0 : g.b === u ? 1 : -1;
    if (me < 0) throw new GameError("Это не ваша партия.");
    const link = `https://vk.me/club${await this.c.groupId()}?ref=${p?.num ? `r${p.num}-` : ""}pg_${code}`, foe = (me ? s.an : s.bn) ?? "друг";
    const share = btn.link("📤 Позвать друга", `https://vk.com/share.php?url=${encodeURIComponent(link)}`);
    if (s.k === "quiz") return this.quizView(g, me, foe, link, share, p, pre);
    if (!g.b && !s.bot) {
      return { text: [LK_TITLE[s.k], "", "Партия готова. Отправьте ссылку другу:", "", `Сыграем? ${link}`, "", "Как только друг откроет её, я напишу."].join("\n"), kb: inline([[share], [this.back()]]) };
    }
    const mine = s.t === me && !g.done, head = [...pre, LK_TITLE[s.k], `Против: ${foe}`, ""];
    const say = g.done ? s.w === undefined ? "🤝 Ничья!" : s.w === me ? "🏆 Победа за вами!" : `Победа за соперником: ${foe}.` : mine ? "Ваш ход." : `Ходит ${foe}. Я напишу, когда настанет ваш черёд.`;
    const again = [[this.b("🔄 Ещё партию", "gn", { k: s.k, ...(s.bot ? { z: 1 } : {}) }, "positive")], ...this.tail(p)];
    if (s.k === "ttt") {
      const M: Record<string, string> = { ".": "▫", x: "❌", o: "⭕" }, sign = me ? "⭕" : "❌";
      const cells = [0, 3, 6].map((r) => [0, 1, 2].map((c) => this.b(M[s.bd![r + c]], "gm1", { c: code, i: r + c }, s.bd![r + c] === "." ? undefined : s.bd![r + c] === "x" ? "negative" : "primary")));
      const grid = [0, 3, 6].map((r) => [...s.bd!.slice(r, r + 3)].map((c) => (c === "." ? "⬜" : M[c])).join(""));
      return { text: [...head, ...(mine ? [`Ваш знак: ${sign}`] : [...grid, ""]), say].join("\n"), kb: inline(g.done ? again : mine ? cells : [[this.b("🔄 Обновить", "gv", { c: code })], [this.back()]]) };
    }
    const f = s.f![me], got = s.h![1 - me], shot = s.h![me], ef = s.f![1 - me];
    const text = [
      ...head, "Чужое море:", ...field((i) => (shot[i] === "x" ? "💥" : shot[i] === "o" ? "💧" : g.done && ef[i] !== "." ? "🚢" : "⬜")), "", "Ваше море:",
      ...field((i) => (got[i] === "x" ? "💥" : got[i] === "o" ? "💧" : f[i] !== "." ? "🚢" : "⬜")), "", mine ? row < 0 ? "Ваш выстрел. Сначала буква, потом номер." : `Ряд ${ROWS[row]}. Теперь номер.` : say,
    ].join("\n");
    if (!mine) return { text, kb: inline(g.done ? again : [[this.b("🔄 Обновить", "gv", { c: code })], [this.back()]]) };
    const idx = [0, 1, 2, 3, 4];
    return { text, kb: inline([idx.map((y) => this.b(ROWS[y], "gv", { c: code, y }, y === row ? "positive" : "primary")), idx.map((x) => this.b(String(x + 1), "gm1", { c: code, i: row < 0 ? -1 : row * N + x }, row < 0 || shot[row * N + x] !== "." ? undefined : "negative"))]) };
  }

  /** Ход в крестиках или выстрел. */
  async move(u: number, p: Player | null, code: string, i: number): Promise<View> {
    const g = await this.get(code), s = structuredClone(g.state), me = g.a === u ? 0 : g.b === u ? 1 : -1, rng = this.c.rng;
    if (me < 0) throw new GameError("Это не ваша партия.");
    if (g.done || s.t !== me) return { ...(await this.view(u, p, code)), snack: g.done ? "Партия окончена" : "Сейчас ход соперника" };
    if (!g.b && !s.bot) throw new GameError("Соперник ещё не пришёл.");
    const pre: string[] = [], note: string[] = [];
    let done = false;
    if (s.k === "ttt") {
      if (s.bd![i] !== ".") return { text: "", snack: "Клетка занята" };
      const put = (k: number, c: string) => { s.bd = s.bd!.slice(0, k) + c + s.bd!.slice(k + 1); };
      const check = (c: string, w: number) => {
        if (tttWin(s.bd!, c)) { s.w = w; done = true; } else if (!s.bd!.includes(".")) done = true;
      };
      put(i, me ? "o" : "x");
      check(me ? "o" : "x", me);
      if (!done && s.bot) { put(tttBot(s.bd!, rng), "o"); check("o", 1); } else if (!done) s.t = 1 - me;
    } else if (s.k === "sea") {
      if (i < 0) return { text: "", snack: "Сначала выберите букву" };
      if (s.h![me][i] !== ".") return { text: "", snack: "Сюда уже стреляли" };
      const at = spot(i), x = seaShot(s.f![1 - me], s.h![me], i);
      s.h![me] = x.h;
      pre.push(x.sunk ? `💥 ${at}: корабль потоплен!` : x.hit ? `💥 ${at}: попадание! Стреляйте ещё.` : `💧 ${at}: мимо.`);
      note.push(x.sunk ? `💥 ${at}: ваш корабль потоплен.` : `💧 ${at}: соперник промахивается.`);
      if (allSunk(s.f![1 - me], x.h)) { s.w = me; done = true; }
      if (!done && !x.hit && s.bot) {
        for (;;) {
          const k = seaBot(s.f![0], s.h![1], rng), y = seaShot(s.f![0], s.h![1], k), w = spot(k);
          s.h![1] = y.h;
          pre.push(y.sunk ? `💥 Летописец бьёт ${w}: ваш корабль потоплен.` : y.hit ? `💥 Летописец бьёт ${w}: попадание.` : `💧 Летописец бьёт ${w}: мимо.`);
          if (allSunk(s.f![0], y.h)) { s.w = 1; done = true; }
          if (done || !y.hit) break;
        }
      } else if (!done && !x.hit) s.t = 1 - me;
      pre.push("");
    } else throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (!(await this.c.store.linkSave(code, g.version, g.b, s, done))) return { ...(await this.view(u, p, code)), snack: "Ход уже сделан" };
    const foe = me ? g.a : g.b;
    // сопернику пишем, только когда ход перешёл к нему или партия окончена
    if (!s.bot && foe && (done || s.t !== me)) await this.view(foe, null, code, [...note, ...(note.length ? [""] : [])]).then((v) => this.c.sendView(foe, { ...v, kb: v.kb })).catch((e) => console.error("duel move", e));
    return this.view(u, p, code, pre);
  }

  // ---------------- дуэль знаний ----------------

  private quizView(g: LinkRow, me: number, foe: string, link: string, share: Button, p: Player | null, pre: string[]): View {
    const s = g.state, r = s.r![me], his = s.r![1 - me], n = r.length, sum = (x: string) => [...x].filter((c) => c === "1").length;
    if (n < LK.questions) {
      const k = s.q![n], q = KNOW[k];
      return { text: [...pre, `${LK_TITLE.quiz}: вопрос ${n + 1} из ${LK.questions}`, "", q.q].join("\n"), kb: inline(quizOrder(k, n).map((j) => [this.b(q.a[j], "gq", { c: g.code, n, j }, "primary")])) };
    }
    const row = (x: string) => [...x].map((c) => (c === "1" ? "🟢" : "🔴")).join("");
    if (his.length < LK.questions) {
      return { text: [...pre, LK_TITLE.quiz, "", `Ваш результат: ${sum(r)} из ${LK.questions}`, row(r), "", ...(g.b ? [`${foe} ещё отвечает. Я напишу, когда всё решится.`] : ["Теперь очередь друга. Отправьте ему ссылку:", "", `Сможешь лучше? ${link}`])].join("\n"), kb: inline([...(g.b ? [] : [[share]]), ...this.tail(p)]) };
    }
    const [a, b] = [sum(r), sum(his)];
    return { text: [...pre, LK_TITLE.quiz, "", `Вы: ${a}  ${row(r)}`, `${foe}: ${b}  ${row(his)}`, "", a === b ? "🤝 Ничья! Знаете одинаково много." : a > b ? "🏆 Победа за вами!" : "В этот раз соперник знает больше. Реванш?"].join("\n"), kb: inline([[this.b("🔄 Ещё дуэль", "gn", { k: "quiz" }, "positive")], ...this.tail(p)]) };
  }
  async answer(u: number, p: Player | null, code: string, n: number, j: number): Promise<View> {
    for (let i = 0; i < 4; i++) {
      const g = await this.get(code), s = structuredClone(g.state), me = g.a === u ? 0 : g.b === u ? 1 : -1;
      if (me < 0 || s.k !== "quiz") throw new GameError("Это не ваша партия.");
      if (s.r![me].length !== n || n >= LK.questions || !(j >= 0 && j < 4)) return this.view(u, p, code);
      const q = KNOW[s.q![n]];
      s.r![me] += j === 0 ? "1" : "0";
      const done = s.r!.every((x) => x.length >= LK.questions);
      if (!(await this.c.store.linkSave(code, g.version, g.b, s, done))) continue;
      const foe = me ? g.a : g.b;
      if (done && foe) await this.view(foe, null, code).then((v) => this.c.sendView(foe, v)).catch((e) => console.error("duel quiz", e));
      return this.view(u, p, code, [j === 0 ? "✅ Верно!" : `❌ Нет. Ответ: ${q.a[0]}`, ""]);
    }
    throw new GameError("Не успел записать ответ. Нажмите ещё раз.");
  }
}
