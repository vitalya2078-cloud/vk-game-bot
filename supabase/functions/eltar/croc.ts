// Крокодил: ведущий видит слово только у себя и объясняет его, угадавший становится ведущим.

import { own } from "./call.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, Rng } from "./engine.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline, tag } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
export const CROC = { idleMin: 20, leadMin: 3, prize: 0.2, daily: 5 };
export const CROC_WORDS = ("арбуз бабушка балкон банан барабан бассейн батарейка белка библиотека блин бутерброд велосипед верблюд вертолёт весы виноград водолаз волк ворона врач вулкан гитара гном голубь горка грибник гром губка дельфин диван дирижёр дождь дракон ёжик ёлка жираф жонглёр забор зайка замок зарядка зебра зеркало зонт игла йога кактус календарь камин капуста карусель касса качели кенгуру кит клей клоун ключ книга ковёр комар компас конфета корона космонавт костёр кот кофеварка краб кран кресло крокодил кузнечик кукла лабиринт лампа ластик лебедь лестница лёд лимон лифт ложка лопата лошадь луна лыжи лягушка магнит маляр мармелад матрёшка маяк медведь метла микрофон молоток мороженое мост муравей мыло наушники невеста ножницы носки облако обезьяна огурец одеяло олень омлет орех осьминог открытка охранник очки павлин палатка парашют паровоз паук пельмени пингвин пират пицца плита повар подсолнух подушка пожарный попугай почтальон прачечная принцесса пробка пугало пчела радуга рак ракета расчёска робот рояль рыбак рюкзак самовар самолёт свеча светофор сковорода скрипка слон снеговик собака сова солнце спагетти спичка стоматолог страус суп танцор телевизор телескоп тигр торт трамвай трактор туман тыква улитка утюг учитель фонарик фотограф футбол хвост холодильник хомяк цирк чайник часы чемодан черепаха чихание шарф шахматы швабра шкаф шоколад штора щётка экскаватор эскимо юла якорь ящерица").split(" ");
/** l - ведущий, t - когда начался ход, w - слово, x - уже были, s - счёт */
export interface CrocState { l: number; t: number; w: string; x: string[]; s: Record<string, number> }
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[^а-я]/g, " ").trim();
/** Есть ли в сообщении слово целиком. */
export const hasWord = (text: string, w: string): boolean => norm(text).split(/\s+/).includes(norm(w));

export class Croc {
  constructor(private d: {
    store: Store; chat: ChatModule; rng: Rng; now: () => number;
    names(ids: number[]): Promise<Map<number, string>>;
    turn<R>(peer: number, fn: (s: CrocState, t: TableRow<CrocState>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<CrocState>; r: R; done: boolean; saved: boolean } | null>;
    drop(peer: number, slot: string): Promise<void>;
    pay(u: number, peer: number): Promise<string>;
  }) {}
  private b(l: string, x: string, i: number, color?: "primary" | "positive"): Button {
    return btn.cb(l, { a: "cf", x, i }, color);
  }
  private word(s: { x: string[] }): string {
    const l = CROC_WORDS.filter((w) => !s.x.includes(w));
    return l[Math.floor(this.d.rng() * l.length)];
  }
  /** Сменить слово; помним последние сто, чтобы не повторяться. */
  private next(s: CrocState, u: number): void {
    s.x = [...s.x, s.w].slice(-100);
    s.w = this.word(s);
    s.l = u;
    s.t = this.d.now();
  }

  async start(u: number, peer: number): Promise<View> {
    const w = this.word({ x: [] }), t = await this.d.store.tblOpen<CrocState>(peer, "croc", { l: u, t: this.d.now(), w, x: [], s: {} }, this.d.now() + CROC.idleMin * MIN);
    if (t.started) await this.d.chat.extra.setExt(peer, { cr: 1 });
    return { ...(await this.view(t)), fresh: true, started: t.started };
  }
  async view(t: TableRow<CrocState>, pre: string[] = []): Promise<View> {
    const s = t.state, top = Object.entries(s.s).sort((a, b) => b[1] - a[1]).slice(0, 5), n = await this.d.names([s.l, ...top.map((x) => Number(x[0]))]);
    return {
      card: `croc:${t.id}`, until: Date.parse(t.until),
      text: [
        ...pre, "🐊 Крокодил", "", `🎤 Объясняет: ${tag(n, s.l)}`, "", "Ведущий смотрит слово кнопкой ниже и объясняет его, не называя. Остальные пишут догадки прямо в беседу.",
        ...(top.length ? ["", "Счёт:", ...top.map(([u, k]) => `▫ ${tag(n, Number(u))}: ${k}`)] : []),
      ].join("\n"),
      kb: inline([[this.b("👁 Слово", "cw", t.id, "positive"), this.b("🔄 Другое", "cn", t.id)], [this.b("🎤 Я ведущий", "cl", t.id, "primary"), this.b("🏁 Конец", "ce", t.id)]]),
    };
  }

  async press(u: number, peer: number, x: string, id: number): Promise<View> {
    const gone: View = { text: "", snack: "Эта игра уже закончилась" }, r = await this.d.turn<string>(peer, (s, t) => {
      const until = this.d.now() + CROC.idleMin * MIN;
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return { r: gone.snack!, save: false };
      if (x === "cw") return { r: s.l === u ? `Ваше слово: ${s.w}` : "Слово видит только ведущий", save: false };
      if (x === "cn") {
        if (s.l !== u) return { r: "Слово меняет ведущий", save: false };
        this.next(s, u);
        return { r: `Новое слово: ${s.w}`, until };
      }
      if (x === "cl") {
        if (s.l === u) return { r: "Вы и так ведущий", save: false };
        const left = s.t + CROC.leadMin * MIN - this.d.now();
        if (left > 0) return { r: `Ведущий ещё объясняет. Сменить можно через ${Math.ceil(left / MIN)} мин.`, save: false };
        this.next(s, u);
        return { r: `Ваше слово: ${s.w}`, until };
      }
      if (x !== "ce") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      if (s.l !== u && !(String(u) in s.s)) return { r: "Закончить могут ведущий и те, кто угадывал", save: false };
      return { r: "", done: true };
    });
    if (!r) return gone;
    if (r.done) return this.result(r.t);
    // слово видно только тому, кто нажал; карточку перерисовываем, если сменился ведущий
    return r.saved && x === "cl" ? { ...(await this.view(r.t)), snack: r.r } : { text: "", snack: r.r };
  }

  /** Обычное сообщение беседы: вдруг это ответ. */
  async onText(u: number, peer: number, raw: string): Promise<View | null> {
    if (raw.length > 200 || !(await this.d.chat.extra.ext(peer)).cr) return null;
    const r = await this.d.turn<{ w: string; own?: true } | null>(peer, (s, t) => {
      if (Date.parse(t.until) <= this.d.now() || !hasWord(raw, s.w)) return { r: null, save: false };
      const w = s.w, until = this.d.now() + CROC.idleMin * MIN;
      if (s.l === u) { // проговорился: слово сгорает, ход остаётся за ним
        this.next(s, u);
        return { r: { w, own: true }, until };
      }
      s.s[u] = (s.s[u] ?? 0) + 1;
      this.next(s, u);
      return { r: { w }, until };
    });
    if (!r?.saved || !r.r) return null;
    if (r.r.own) return { ...(await this.view(r.t, [`🙊 Ведущий проговорился: «${own(r.r.w)}». Слово новое!`, ""])), fresh: true };
    const pay = await this.d.pay(u, peer), n = tag(await this.d.names([u]), u);
    return { ...(await this.view(r.t, [`🎉 ${n} угадывает: «${own(r.r.w)}»!${pay.startsWith("+") ? ` ${pay}` : ""}`, ""])), fresh: true };
  }

  async end(t: TableRow<CrocState>): Promise<View | null> {
    const x = await this.d.turn<null>(t.peer_id, (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    return x?.done ? this.result(x.t) : null;
  }
  private async result(t: TableRow<CrocState>): Promise<View> {
    await this.d.chat.extra.setExt(t.peer_id, { cr: null });
    await this.d.drop(t.peer_id, `croc:${t.id}`);
    const top = Object.entries(t.state.s).sort((a, b) => b[1] - a[1]).slice(0, 10), n = await this.d.names(top.map((x) => Number(x[0])));
    return {
      text: ["🐊 Крокодил окончен", "", `Последнее слово: ${t.state.w}`, "", ...(top.length ? ["🏆 Счёт:", ...top.map(([u, k], i) => `${i ? "▫" : "🥇"} ${tag(n, Number(u))}: ${k}`)] : ["Никто ничего не угадал. Бывает."])].join("\n"),
      kb: inline([[this.b("▶ Ещё раз", "croc", 0, "positive"), this.b("🎉 Другая", "menu", 0)]]), fresh: true,
    };
  }
}
