// Дуэль у барьера: двое из беседы по очереди стреляют, целятся и сбивают друг другу прицел. Герой не нужен, ставок нет.
// Дуэль героев на золото («дуэль 100») живёт в bot.ts, дуэль на мут и кик - в circle.ts.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { WIN, winSparks } from "./glue.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";

/** call, turn - минут на ответ и на ход; hit - попадание с прицелом 0..3 в процентах; jam - осечка; push - удалось сбить прицел; late - с этого хода стрелять легче на soft */
export const GUN = { call: 5, turn: 3, wait: 1, hit: [25, 45, 65, 85], jam: 5, push: 75, late: 12, soft: 20 };
/** p - вызвал и вызван; ok - принято; a - прицел обоих; t - чей ход; n - ход по счёту; l - что было */
export interface GunState { p: [number, number]; ok?: boolean; a: [number, number]; t: 0 | 1; n: number; l: string[] }
type Row = TableRow<GunState>;
export const chance = (s: GunState, i: 0 | 1): number => Math.min(95, GUN.hit[s.a[i]] + (s.n >= GUN.late ? GUN.soft : 0));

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

export class Barrier implements Pack {
  readonly id = "gun";
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    if (/^дуэль (?:помощь|правила)$/.test(x.t)) return this.about();
    if (x.t === "дуэль") {
      if (!x.to || x.to < 0) return { ...this.about(["Кого вызываем? Ответьте словом «дуэль» на сообщение человека.", ""]), note: true };
      return this.call(x.peer, x.u, x.to);
    }
    const k = x.t.match(/^дуэль (да|принять|согласен|согласна|нет|отказ|отказаться)$/)?.[1];
    const w = k ? (/^(?:да|при|сог)/.test(k) ? "y" : "n") : ({ "выстрел": "s", "стреляю": "s", "прицелиться": "a", "целюсь": "a", "сбить прицел": "d", "сдаюсь": "g" } as Record<string, string>)[x.t];
    if (!w) return null;
    const r = await this.st.tblGet<GunState>(x.peer, "gun");
    if (!r || !r.state.p.includes(x.u)) return k ? { text: "Вас сейчас никто не вызывал.", note: true } : null;
    return this.act(x.peer, x.u, r.id, w);
  }
  press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "r") {
      const l = [Number(p.x), Number(p.y)];
      if (!l.includes(u)) throw new GameError("Реванш берут сами дуэлянты.");
      return this.call(peer, u, l[0] === u ? l[1] : l[0], true);
    }
    return this.act(peer, u, Number(p.i), String(p.k));
  }

  private async call(peer: number, u: number, to: number, again = false): Promise<View> {
    if (to === u) throw new GameError("Стреляться с собой нельзя: некому считать шаги.");
    const old = await this.st.tblGet<GunState>(peer, "gun");
    if (old && Date.parse(old.until) <= this.now()) await this.late(old);
    else if (old) throw new GameError("У барьера уже стоят двое. Дождитесь конца их дуэли.");
    if (!again && (await this.st.use(peer, u, "к барьеру", 0, GUN.wait, mskDay(this.now()), this.now()))) throw new GameError("Не так часто. Новый вызов через минуту.");
    const r = await this.st.tblOpen<GunState>(peer, "gun", { p: [u, to], a: [0, 0], t: 0, n: 1, l: [] }, this.now() + GUN.call * 60_000);
    if (!r.started) throw new GameError("У барьера уже стоят двое. Дождитесь конца их дуэли.");
    return this.view(r);
  }

  private async view(r: Row): Promise<View> {
    const s = r.state, [A, B] = await this.names(s), b = (l: string, k: string, c?: "primary" | "positive" | "negative") => btn.cb(l, { a: "pk", m: this.id, k, i: r.id }, c);
    const base = { card: `gun:${r.id}`, until: Date.parse(r.until), fresh: true };
    if (!s.ok) {
      return {
        ...base,
        text: ["🧤 Вызов на дуэль", "", `${A} бросает перчатку.`, `${B}, вы выйдете к барьеру?`, "", "Ответ: кнопкой или словами «дуэль да», «дуэль нет».", `Жду ${GUN.call} минут.`].join("\n"),
        kb: inline([[b("🧤 Поднять", "y", "positive"), b("🍵 Отказаться", "n", "negative")]]),
      };
    }
    const line = (i: 0 | 1) => `${s.t === i ? "👉" : "      "} ${i ? B : A}: ${"●".repeat(s.a[i])}${"○".repeat(3 - s.a[i])}`;
    return {
      ...base,
      text: [
        ...(s.l.length ? s.l : ["🧤 Перчатка поднята. Секунданты отсчитали десять шагов."]), "", "Прицел:", line(0), line(1), "",
        `Ход: ${s.t ? B : A}`, `Попадёт с шансом ${chance(s, s.t)} из 100.`,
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
    if (Date.parse(r.until) <= this.now()) {
      await this.late(r);
      return { text: "", snack: "Время вышло" };
    }
    const save = (done = false) => this.st.tblSave(r.id, r.version, s, done, this.now() + GUN.turn * 60_000);
    const busy = { text: "", snack: "Ход уже сделан" }, card = { card: `gun:${r.id}`, fresh: true }, nm = await this.names(s);
    if (!s.ok) {
      if (k === "n") return (await save(true)) ? { ...card, text: me ? `🍵 ${nm[1]} выбирает чай вместо дуэли.` : `🍵 ${nm[0]} забирает перчатку обратно. Дуэли не будет.` } : busy;
      if (k !== "y") return { text: "", snack: "Вызов ещё не принят" };
      if (me !== 1) throw new GameError("Поднять перчатку должен тот, кого вызвали.");
      s.ok = true;
      s.t = this.rng() < 0.5 ? 0 : 1; // кому стрелять первым, решает монета
      s.l = ["🧤 Перчатка поднята. Секунданты отсчитали десять шагов.", `🪙 Монета решила: первый ход за ${nm[s.t]}.`];
      return (await save()) ? this.view({ ...r, until: new Date(this.now() + GUN.turn * 60_000).toISOString() }) : busy;
    }
    if (k === "y" || k === "n") return { text: "", snack: "Дуэль уже идёт" };
    if (k === "g") return (await save(true)) ? this.over(peer, r, (1 - me) as 0 | 1, [`🏳 ${nm[me]} опускает пистолет и сдаётся.`]) : busy;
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
    } else throw new GameError("Кнопка устарела.");
    s.t = foe;
    s.n++;
    if (s.n === GUN.late) s.l.push("🌅 Светает, целиться теперь легче обоим.");
    return (await save()) ? this.view({ ...r, until: new Date(this.now() + GUN.turn * 60_000).toISOString() }) : busy;
  }

  private async over(peer: number, r: Row, win: 0 | 1, l: string[], pay = true): Promise<View> {
    const s = r.state, w = s.p[win], o = s.p[1 - win], nm = await this.names(s);
    const n = pay ? await winSparks(this.st, peer, w, WIN.raid, this.now()) : 0;
    const count = async (u: number, k: "w" | "l") => {
      const d = ((await this.st.memberExt(peer, u, {})) as { du?: { w: number; l: number } })?.du ?? { w: 0, l: 0 };
      d[k]++;
      await this.st.memberExt(peer, u, { du: d });
      return d;
    };
    const d = await Promise.all([count(w, "w"), count(o, "l")]).then((q) => q[0]).catch((e) => (console.error("duel count", e), null));
    return {
      card: `gun:${r.id}`, fresh: true,
      text: [...l, "", `🏆 Победа: ${nm[win]}`, ...(n ? [`+${n} 🎇`] : []), ...(d ? [`За всё время: ${d.w} ${plural(d.w, "победа", "победы", "побед")}, ${d.l} ${plural(d.l, "поражение", "поражения", "поражений")}`] : [])].join("\n"),
      kb: inline([[btn.cb("🧤 Реванш", { a: "pk", m: this.id, k: "r", x: s.p[0], y: s.p[1] }, "primary")]]),
    };
  }

  /** Время вышло: вызов без ответа гаснет, а кто не сделал ход, проигрывает. */
  private async late(r: Row): Promise<void> {
    const s = r.state;
    if (!(await this.st.tblSave(r.id, r.version, s, true, Date.parse(r.until)))) return;
    const nm = await this.names(s);
    const v = s.ok ? await this.over(r.peer_id, r, (1 - s.t) as 0 | 1, [`⌛ ${nm[s.t]} не делает ход слишком долго. Секунданты расходятся.`], false)
      : { text: `⌛ ${nm[1]} не отвечает на вызов. Перчатка так и лежит.`, card: `gun:${r.id}`, fresh: true };
    await this.send(r.peer_id, v);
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
        ...pre, "🧤 Дуэль", "", "Ответьте человеку словом «дуэль». Он поднимет перчатку, и вы ходите по очереди.", "",
        `💥 Выстрел: без прицела попадает ${GUN.hit[0]} раз из 100`, `👁 Целиться: следующий выстрел точнее, до ${GUN.hit[3]} из 100`, "🍃 Сбить прицел: соперник целится заново", "",
        "После выстрела прицел пропадает. Первое попадание решает всё.", "", "Есть и другие:", "• дуэль 100: бой героев на золото", "• дуэль на мут 10м: проигравший молчит",
      ].join("\n"),
      priv: true,
    };
  }
}
