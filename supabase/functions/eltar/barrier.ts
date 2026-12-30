// Дуэль у барьера: двое из беседы по очереди стреляют, целятся и сбивают друг другу прицел. Герой не нужен.
// Приз выбирает тот, кто вызвал. Перед первым ходом остальные 20 секунд ставят искры на дуэлянтов.
// Дуэль героев на золото («дуэль 100») живёт в bot.ts, дуэль на мут и кик - в circle.ts.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { own } from "./call.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { WIN, winSparks } from "./glue.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload } from "./vk.ts";

/** call, turn - минут на ответ и на ход; hit - попадание с прицелом 0..3 в процентах; jam - осечка; push - удалось сбить прицел; late - с этого хода светает: каждые два хода попасть легче на soft */
export const GUN = { call: 5, turn: 3, wait: 1, hit: [7, 20, 40, 65], jam: 5, push: 75, late: 12, soft: 8, bets: 20, sums: [10, 25, 50, 100], min: 5, max: 500, mute: 10 };
/** Ставки зрителей: суммы на кнопках и предел одного человека */
export const FANS = { sums: [10, 25, 50], cap: 100 };
/** h - честь, w - желание, s - искры (n с каждого), q - молчание, t - свой приз словами */
export interface Prize { k: "h" | "w" | "s" | "q" | "t"; n?: number; t?: string }
/** z - приз; ph - b: идут ставки; b - кто на кого (0 или 1) и сколько поставил; p - вызвал и вызван; ok - принято; a - прицел обоих; t - чей ход; n - ход по счёту; l - что было */
export interface GunState { z?: Prize; ph?: "b"; b?: Record<string, [0 | 1, number]>; p: [number, number]; ok?: boolean; a: [number, number]; t: 0 | 1; n: number; l: string[] }
type Row = TableRow<GunState>;
export const chance = (s: GunState, i: 0 | 1): number => Math.min(95, GUN.hit[s.a[i]] + (s.n >= GUN.late ? (Math.floor((s.n - GUN.late) / 2) + 1) * GUN.soft : 0));

const HIT = [
  "💥 {a} стреляет. Шляпа улетает в сугроб, следом туда садится {b}.", "💥 {a} стреляет почти не глядя. Попадание!", "💥 Хлопок, дым, тишина. {b} медленно садится на землю.",
  "💥 {a} попадает точно в пуговицу. {b} признаёт: красиво.", "💥 Выстрел! {b} машет белым платком.",
];
const MISS = [
  "💨 {a} стреляет мимо. Ворона на заборе очень недовольна.", "💨 {a} промахивается на целый шаг.", "💨 Пуля свистит над ухом. {b} даже не моргает.", "💨 {a} попадает в самовар секунданта. Не в счёт.",
  "💨 {a} стреляет в сторону заката. Закат цел.", "💨 Мимо! {b} подбирает пулю на память.",
];
const JAM = ["🫖 Щелчок, и ничего. {a} дует в ствол: порох отсырел.", "🫖 Осечка! {a} трясёт пистолет, оттуда сыплется песок.", "🫖 {a} жмёт на курок, а пистолет чихает и передумывает."];
const AIM = ["👁 {a} прищуривается и берёт прицел получше.", "👁 {a} задерживает дыхание и целится.", "👁 {a} не спешит: рука становится твёрже."];
const PUSH = ["🍃 {a} бросает горсть листьев. {b} чихает, прицел сбит.", "🍃 {a} громко кричит «Сзади!». {b} оборачивается, прицел пропал.", "🍃 {a} пускает зайчика зеркальцем. {b} жмурится и теряет прицел."];
const DULL = ["🪨 {a} корчит рожи, но {b} не отвлекается.", "🪨 {a} кидает камешек и не добрасывает. {b} целится дальше."];

const prize = (z: Prize = { k: "h" }): string => ({ h: "честь", w: "желание победителя", s: `${fmt((z.n ?? 0) * 2)} 🎇, по ${fmt(z.n ?? 0)} с каждого`, q: `проигравший молчит ${GUN.mute} минут`, t: own(z.t ?? "") })[z.k];
const zOf = (p: Payload): Prize | null => p.z === "s" ? { k: "s", n: Number(p.n) } : p.z === "h" || p.z === "w" || p.z === "q" ? { k: p.z } : null;
/** Без ответа человеку откликаемся только на явный вызов, а не на «дуэль на закате». */
const needy = (s: string) => /^(?:\d+(?: ?искр[а-я]*)?|честь|желание|молчание)$/.test(s);
/** Угадавшие делят искры ошибшихся по размеру ставки, остаток от деления достаётся крупнейшей. null - делить нечего. */
export function share(l: { u: number; on: 0 | 1; n: number }[], win: 0 | 1): { u: number; n: number; up: number }[] | null {
  const ok = l.filter((x) => x.on === win).sort((a, b) => b.n - a.n), W = ok.reduce((a, x) => a + x.n, 0), L = l.reduce((a, x) => a + x.n, 0) - W;
  if (!W || !L) return null;
  const r = ok.map((x) => ({ u: x.u, n: x.n, up: Math.floor((x.n * L) / W) }));
  r[0].up += L - r.reduce((a, x) => a + x.up, 0);
  return r;
}

export class Barrier implements Pack {
  readonly id = "gun";
  /** подключает бот: поправить сообщение дуэли на месте (end - это итог), убрать карточку, ждать, не дать серверу уснуть, пока ждём */
  put: (peer: number, slot: string, v: View, end: boolean) => Promise<unknown> = () => Promise.resolve();
  drop: (peer: number, slot: string) => Promise<unknown> = () => Promise.resolve();
  wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  bg: (job: Promise<unknown>) => void = (job) => {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(job);
  };
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    if (/^дуэль (?:помощь|правила)$/.test(x.t)) return this.about();
    if (x.t === "дуэль") {
      if (!x.to || x.to < 0) return { ...this.about(["Кого вызываем? Ответьте словом «дуэль» на сообщение человека.", ""]), note: true };
      return this.pick(x.peer, x.u, x.to);
    }
    const on = x.t.match(/^дуэль на (.+)$/)?.[1];
    if (on) {
      const n = on.match(/^(\d{1,6})(?: ?(?:искр[а-я]*|🎇))?$/), raw = x.raw.replace(/^дуэль\s+на\s+/i, "").replace(/[@*\[\]|]/g, "").trim();
      if (!x.to || x.to < 0) return needy(on) ? { text: "Кого вызываем? Ответьте этими же словами на сообщение человека.", note: true } : null;
      return this.call(x.peer, x.u, x.to, n ? { k: "s", n: Number(n[1]) } : /^(?:честь|интерес)$/.test(on) ? { k: "h" } : /^желание$/.test(on) ? { k: "w" } : /^(?:молчание|тишину)$/.test(on) ? { k: "q" } : { k: "t", t: raw });
    }
    const k = x.t.match(/^дуэль (да|принять|согласен|согласна|нет|отказ|отказаться)$/)?.[1];
    const w = k ? (/^(?:да|при|сог)/.test(k) ? "y" : "n") : ({ "выстрел": "s", "стреляю": "s", "прицелиться": "a", "целюсь": "a", "сбить прицел": "d", "сдаюсь": "g" } as Record<string, string>)[x.t];
    if (!w) return null;
    const r = await this.st.tblGet<GunState>(x.peer, "gun");
    if (!r || !r.state.p.includes(x.u)) return k ? { text: "Вас сейчас никто не вызывал.", note: true } : null;
    const v = await this.act(x.peer, x.u, r.id, w);
    if (v.text && !v.card) await this.drop(x.peer, `gun:${r.id}`).catch((e) => console.error("duel card", e)); // итог словами идёт новым сообщением
    return v;
  }
  press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "r") {
      const l = [Number(p.x), Number(p.y)];
      if (!l.includes(u)) throw new GameError("Реванш берут сами дуэлянты.");
      const to = l[0] === u ? l[1] : l[0], z = zOf(p);
      return z ? this.call(peer, u, to, z, true) : this.pick(peer, u, to);
    }
    if (p.k === "w") {
      const z = zOf(p);
      if (!z) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      return this.call(peer, u, Number(p.x), z).then(async (v) => (await this.drop(peer, `u:${u}`).catch((e) => console.error("duel menu", e)), v));
    }
    if (p.k === "b") return this.stake(peer, u, Number(p.i), p.x ? 1 : 0, Number(p.n) || 0);
    return this.act(peer, u, Number(p.i), String(p.k));
  }

  /** Вызвавший выбирает приз. */
  private async pick(peer: number, u: number, to: number): Promise<View> {
    this.other(u, to);
    const b = (l: string, z: string, c?: "primary" | "positive", n?: number) => btn.cb(l, { a: "pk", m: this.id, k: "w", x: to, z, ...(n ? { n } : {}) }, c);
    const s = GUN.sums.map((n) => b(`🎇 ${n}`, "s", "primary", n));
    return {
      text: [
        "🧤 На что стреляетесь?", "", `Соперник: ${await this.c.link(to)}`, "", "🎖 Честь: победа и немного искр от меня", "🙇 Желание: проигравший исполняет просьбу победителя",
        "🎇 Искры: ставят оба, победитель забирает всё", `🔇 Молчание: проигравший молчит ${GUN.mute} минут`, "", "Свой приз словами, ответом: «дуэль на шоколадку».",
      ].join("\n"),
      kb: inline([[b("🎖 Честь", "h", "positive"), b("🙇 Желание", "w", "positive")], s.slice(0, 2), s.slice(2), [b("🔇 Молчание", "q")]]), priv: true,
    };
  }
  private other(u: number, to: number): void {
    if (to === u) throw new GameError("Стреляться с собой нельзя: некому считать шаги.");
  }
  private async call(peer: number, u: number, to: number, z: Prize, again = false): Promise<View> {
    this.other(u, to);
    if (!(to > 0)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (z.k === "s") {
      if (!Number.isInteger(z.n) || z.n! < GUN.min || z.n! > GUN.max) throw new GameError(`Искр в приз: от ${GUN.min} до ${GUN.max} с каждого.`);
      const have = (await this.st.sparkGet(peer, u, mskDay(this.now()))).n;
      if (have < z.n!) throw new GameError(`Не хватает искр: у вас ${fmt(have)} 🎇.`);
    }
    if (z.k === "t") {
      if (z.t!.length < 2 || z.t!.length > 60) throw new GameError("Приз словами: до 60 знаков.");
      if (SWEAR_RE.test(z.t!) || /https?:|\.(?:ru|com|me|cc)\b/i.test(z.t!)) throw new GameError("Такой приз не объявлю. Назовите другой.");
    }
    if (z.k === "q") for (const x of [u, to]) await this.c.circles.fit(peer, x, GUN.mute);
    const old = await this.st.tblGet<GunState>(peer, "gun");
    if (old && Date.parse(old.until) <= this.now()) await this.late(old);
    else if (old) throw new GameError("У барьера уже стоят двое. Дождитесь конца их дуэли.");
    if (!again && (await this.st.use(peer, u, "к барьеру", 0, GUN.wait, mskDay(this.now()), this.now()))) throw new GameError("Не так часто. Новый вызов через минуту.");
    const r = await this.st.tblOpen<GunState>(peer, "gun", { z, p: [u, to], a: [0, 0], t: 0, n: 1, l: [] }, this.now() + GUN.call * 60_000);
    if (!r.started) throw new GameError("У барьера уже стоят двое. Дождитесь конца их дуэли.");
    return this.view(r);
  }

  private async view(r: Row): Promise<View> {
    const s = r.state, [A, B] = await this.names(s), b = (l: string, k: string, c?: "primary" | "positive" | "negative") => btn.cb(l, { a: "pk", m: this.id, k, i: r.id }, c);
    const base = { card: `gun:${r.id}`, until: Date.parse(r.until) + 30 * 60_000 }; // с запасом: когда срок вышел, правим это же сообщение
    if (!s.ok) {
      return {
        ...base,
        text: ["🧤 Вызов на дуэль", "", `${A} бросает перчатку.`, `🎁 Приз: ${prize(s.z)}`, "", `${B}, вы выйдете к барьеру?`, "", "Ответ: кнопкой или словами «дуэль да», «дуэль нет».", `Жду ${GUN.call} минут.`].join("\n"),
        kb: inline([[b("🧤 Поднять", "y", "positive"), b("🍵 Отказаться", "n", "negative")]]),
      };
    }
    if (s.ph === "b") {
      const l = Object.values(s.b ?? {}), sum = (i: 0 | 1) => l.filter((x) => x[0] === i).reduce((a, x) => a + x[1], 0);
      const k = (i: 0 | 1) => FANS.sums.map((n) => btn.cb(`${i ? "🔵" : "🔴"} ${n}`, { a: "pk", m: this.id, k: "b", i: r.id, x: i, n }, i ? "primary" : "negative"));
      return {
        ...base,
        text: [
          "🧤 Перчатка поднята!", `🎁 Приз: ${prize(s.z)}`, "", `🎲 Ставки зрителей, ${GUN.bets} секунд:`, `🔴 ${A}: ${fmt(sum(0))} 🎇`, `🔵 ${B}: ${fmt(sum(1))} 🎇`, "",
          "Кто угадал победителя, вернёт своё и поделит искры тех, кто ошибся.",
        ].join("\n"),
        kb: inline([k(0), k(1)]),
      };
    }
    const line = (i: 0 | 1) => `${s.t === i ? "👉" : "      "} ${i ? B : A}: ${"●".repeat(s.a[i])}${"○".repeat(3 - s.a[i])}`;
    return {
      ...base,
      text: [
        ...(s.l.length ? s.l : ["🧤 Перчатка поднята. Секунданты отсчитали десять шагов."]), "", "Прицел:", line(0), line(1), "",
        `Ход: ${s.t ? B : A}`, `🎁 Приз: ${prize(s.z)}`,
      ].join("\n"),
      kb: inline([[b("💥 Выстрел", "s", "negative")], [b("👁 Целиться", "a", "primary"), b("🍃 Сбить прицел", "d", "primary")], [b("🏳 Сдаться", "g")]]),
    };
  }
  private names = (s: GunState): Promise<string[]> => Promise.all(s.p.map((x) => this.c.link(x)));
  private say(l: string[], a: string, b: string): string {
    return l[Math.floor(this.rng() * l.length)].replaceAll("{a}", a).replaceAll("{b}", b);
  }

  private async act(peer: number, u: number, id: number, k: string): Promise<View> {
    const r = await this.st.tblGet<GunState>(peer, "gun");
    if (!r || r.id !== id) return { text: "", snack: "Эта дуэль уже закончилась" };
    const s = r.state, me = s.p.indexOf(u) as 0 | 1 | -1;
    if (me < 0) throw new GameError("Это чужая дуэль. Своя: «дуэль» ответом человеку.");
    if (s.ph === "b") return { text: "", snack: "Ждём ставки зрителей, сейчас начнём" };
    if (Date.parse(r.until) <= this.now()) {
      await this.late(r);
      return { text: "", snack: "Время вышло" };
    }
    const save = (done = false) => this.st.tblSave(r.id, r.version, s, done, this.now() + GUN.turn * 60_000);
    const busy = { text: "", snack: "Ход уже сделан" }, nm = await this.names(s);
    if (!s.ok) {
      if (k === "n") return (await save(true)) ? { text: me ? `🍵 ${nm[1]} выбирает чай вместо дуэли.` : `🍵 ${nm[0]} забирает перчатку обратно. Дуэли не будет.` } : busy;
      if (k !== "y") return { text: "", snack: "Вызов ещё не принят" };
      if (me !== 1) throw new GameError("Поднять перчатку должен тот, кого вызвали.");
      const z = s.z ?? { k: "h" }, back = () => z.k === "s" ? this.st.sparkMany(peer, s.p.map((x) => ({ u: x, n: z.n! }))) : Promise.resolve();
      if (z.k === "q") for (const x of s.p) await this.c.circles.fit(peer, x, GUN.mute);
      if (z.k === "s") {
        if ((await this.st.sparkAdd(peer, u, -z.n!)) === null) throw new GameError(`Не хватает искр: нужно ${z.n} 🎇.`);
        if ((await this.st.sparkAdd(peer, s.p[0], -z.n!)) === null) {
          await this.st.sparkAdd(peer, u, z.n!);
          throw new GameError(`У соперника уже нет ${z.n} 🎇 на приз.`);
        }
      }
      s.ok = true;
      s.ph = "b";
      s.b = {};
      const until = this.now() + GUN.bets * 1000;
      if (!(await this.st.tblSave(r.id, r.version, s, false, until).catch(async (e) => { await back(); throw e; }))) {
        await back();
        return busy;
      }
      this.bg(this.wait(GUN.bets * 1000).then(() => this.begin(peer, r.id)).catch((e) => console.error("duel begin", e)));
      return this.view({ ...r, until: new Date(until).toISOString() });
    }
    if (k === "y" || k === "n") return { text: "", snack: "Дуэль уже идёт" };
    if (k === "g") return (await save(true)) ? this.over(peer, r, (1 - me) as 0 | 1, [`🏳 ${nm[me]} опускает пистолет и сдаётся.`], false) : busy;
    if (s.t !== me) return { text: "", snack: "Сейчас ход соперника" };
    const foe = (1 - me) as 0 | 1, a = nm[me], b = nm[foe];
    if (k === "s") {
      const x = this.rng() * 100, hit = chance(s, me);
      s.a[me] = 0;
      if (x < GUN.jam) s.l = [this.say(JAM, a, b)];
      else if (this.rng() * 100 < hit) return (await save(true)) ? this.over(peer, r, me, [this.say(HIT, a, b)]) : busy;
      else s.l = [this.say(MISS, a, b)];
    } else if (k === "a") {
      if (s.a[me] >= 3) return { text: "", snack: "Точнее уже некуда. Стреляйте!" };
      s.a[me]++;
      s.l = [this.say(AIM, a, b)];
    } else if (k === "d") {
      if (!s.a[foe]) return { text: "", snack: "Соперник ещё не целится, сбивать нечего" };
      if (this.rng() * 100 < GUN.push) s.a[foe] = 0, s.l = [this.say(PUSH, a, b)];
      else s.l = [this.say(DULL, a, b)];
    } else throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    s.t = foe;
    s.n++;
    if (s.n === GUN.late) s.l.push("🌅 Светает. Теперь с каждым кругом попасть всё легче.");
    return (await save()) ? this.view({ ...r, until: new Date(this.now() + GUN.turn * 60_000).toISOString() }) : busy;
  }

  /** Ставки закончились: монета решает, кто ходит первым. */
  private async begin(peer: number, id: number): Promise<void> {
    for (let i = 0; i < 6; i++) { // последняя ставка могла прийти одновременно
      const r = await this.st.tblGet<GunState>(peer, "gun");
      if (!r || r.id !== id || r.state.ph !== "b") return;
      const s = r.state, until = this.now() + GUN.turn * 60_000;
      delete s.ph;
      s.t = this.rng() < 0.5 ? 0 : 1;
      s.l = ["🧤 Секунданты отсчитали десять шагов.", `🪙 Монета решила: первый ход за ${(await this.names(s))[s.t]}.`];
      if (await this.st.tblSave(r.id, r.version, s, false, until)) return void (await this.put(peer, `gun:${id}`, await this.view({ ...r, until: new Date(until).toISOString() }), false));
    }
  }
  private async stake(peer: number, u: number, id: number, on: 0 | 1, n: number): Promise<View> {
    if (!FANS.sums.includes(n)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    for (let i = 0; i < 6; i++) {
      const r = await this.st.tblGet<GunState>(peer, "gun");
      if (!r || r.id !== id || r.state.ph !== "b") return { text: "", snack: "Ставки уже закрыты" };
      const s = r.state, mine = s.b![u];
      if (s.p.includes(u)) throw new GameError("Дуэлянты не ставят: ваше дело стрелять.");
      if (mine && mine[0] !== on) throw new GameError("Вы уже поставили на другого.");
      const all = (mine?.[1] ?? 0) + n;
      if (all > FANS.cap) throw new GameError(`Больше ${FANS.cap} 🎇 на одну дуэль не ставят.`);
      if ((await this.st.sparkAdd(peer, u, -n)) === null) throw new GameError(`Не хватает искр: нужно ${n} 🎇.`);
      s.b![u] = [on, all];
      if (await this.st.tblSave(r.id, r.version, s, false, Date.parse(r.until)).catch(async (e) => { await this.st.sparkAdd(peer, u, n); throw e; })) return { ...(await this.view(r)), snack: `Ставка принята: ${all} 🎇` };
      await this.st.sparkAdd(peer, u, n);
    }
    throw new GameError("Слишком много ставок разом. Нажмите ещё раз.");
  }
  /** Раздать искры зрителям. Сдался или не вышел - ставки возвращаются: иначе проигрывали бы нарочно. */
  private async fans(peer: number, s: GunState, win: 0 | 1, fair: boolean): Promise<string[]> {
    const l = Object.entries(s.b ?? {}).map(([u, [on, n]]) => ({ u: Number(u), on, n }));
    if (!l.length) return [];
    const pay = share(l, win), back = !fair || !pay;
    await this.st.sparkMany(peer, back ? l.map((x) => ({ u: x.u, n: x.n })) : pay!.map((x) => ({ u: x.u, n: x.n + x.up })));
    if (back) return ["", fair ? "🎲 Ставки были только на одного, искры вернулись." : "🎲 Боя не вышло, ставки вернулись."];
    return ["", "🎲 Угадали:", ...(await Promise.all(pay!.slice(0, 5).map(async (x) => `${await this.c.link(x.u)}: +${fmt(x.up)} 🎇`))), ...(pay!.length > 5 ? [`и ещё ${pay!.length - 5}`] : [])];
  }

  private async over(peer: number, r: Row, win: 0 | 1, l: string[], fair = true): Promise<View> {
    const s = r.state, w = s.p[win], o = s.p[1 - win], nm = await this.names(s);
    const z = s.z ?? { k: "h" }, n = z.k === "h" && fair ? await winSparks(this.st, peer, w, WIN.raid, this.now()) : 0, got: string[] = n ? [`+${n} 🎇`] : [];
    if (z.k === "s") await this.st.sparkAdd(peer, w, z.n! * 2), got.push(`🎁 Забирает ${fmt(z.n! * 2)} 🎇`);
    if (z.k === "w") got.push(`🙇 ${nm[1 - win]} исполняет одно желание победителя.`);
    if (z.k === "t") got.push(`🎁 Приз: ${prize(z)}`);
    if (z.k === "q") {
      got.push(await this.st.mute(peer, o, GUN.mute).then(() => `🔇 ${nm[1 - win]} молчит ${GUN.mute} минут.`, (e) => (console.error("duel mute", e), "")));
      this.c.log(peer, 0, o, "mute", "дуэль по согласию");
    }
    const bets = await this.fans(peer, s, win, fair).catch((e) => (console.error("duel bets", e), [] as string[]));
    const count = async (u: number, k: "w" | "l") => {
      const d = ((await this.st.memberExt(peer, u, {})) as { du?: { w: number; l: number } })?.du ?? { w: 0, l: 0 };
      d[k]++;
      await this.st.memberExt(peer, u, { du: d });
      return d;
    };
    const d = await Promise.all([count(w, "w"), count(o, "l")]).then((q) => q[0]).catch((e) => (console.error("duel count", e), null));
    return {
      text: [...l, "", `🏆 Победа: ${nm[win]}`, ...got.filter(Boolean), ...bets, ...(d ? ["", `Все дуэли победителя: ${d.w} ${plural(d.w, "победа", "победы", "побед")}, ${d.l} ${plural(d.l, "поражение", "поражения", "поражений")}`] : [])].join("\n"),
      kb: inline([[btn.cb("🧤 Реванш", { a: "pk", m: this.id, k: "r", x: s.p[0], y: s.p[1], z: z.k, ...(z.n ? { n: z.n } : {}) }, "primary")]]),
    };
  }

  /** Время вышло: вызов без ответа гаснет, а кто не сделал ход, проигрывает. */
  private async late(r: Row): Promise<void> {
    const s = r.state;
    if (s.ph === "b") return this.begin(r.peer_id, r.id); // сервер уснул, пока шли ставки
    if (!(await this.st.tblSave(r.id, r.version, s, true, Date.parse(r.until)))) return;
    const nm = await this.names(s);
    const v = s.ok ? await this.over(r.peer_id, r, (1 - s.t) as 0 | 1, [`⌛ ${nm[s.t]} не делает ход слишком долго. Секунданты расходятся.`], false)
      : { text: `⌛ ${nm[1]} не отвечает на вызов. Перчатка так и лежит.` };
    await this.put(r.peer_id, `gun:${r.id}`, v, true);
  }
  async sweep(): Promise<void> {
    for (const t of await this.st.tblLate("gun", this.now())) await this.end(t).catch((e) => console.error("duel late", t.peer_id, e));
  }
  end(t: TableRow<unknown>): Promise<void> {
    return this.late(t as Row);
  }

  private about(pre: string[] = []): View {
    return {
      text: [
        ...pre, "🧤 Дуэль", "", "Ответьте человеку словом «дуэль». Выберите приз, и пусть он поднимет перчатку.", `Дальше ${GUN.bets} секунд беседа ставит на вас искры, и дуэль начинается.`, "",
        `💥 Выстрел: без прицела попадает ${GUN.hit[0]} раз из 100`, `👁 Целиться: следующий выстрел точнее, до ${GUN.hit[3]} из 100`, "🍃 Сбить прицел: соперник целится заново", "",
        "После выстрела прицел пропадает. Если долго никто не попал, светает, и попасть всё легче.", "Первое попадание решает всё.", "", "Приз сразу словами: «дуэль на 50 искр», «дуэль на желание», «дуэль на шоколадку».", "", "Есть и другие:", "• дуэль 100: бой героев на золото", "• дуэль на мут 10м: проигравший молчит",
      ].join("\n"),
      priv: true,
    };
  }
}
