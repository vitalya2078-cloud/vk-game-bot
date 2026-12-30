// Забег в беседе: участники садятся верхом и выбирают, как скакать, остальные ставят игровое золото.
// Трасса - та же, что в скачках дня. Состояние в chat_tables, ставки снимаются сразу, банк делят угадавшие.

import { CLASSES } from "./content.ts";
import { GameError, Player, Rng } from "./engine.ts";
import type { ChatGames } from "./chatgames.ts";
import type { TableRow } from "./chatlife.ts";
import { mskDay, questReward } from "./progress.ts";
import { BREEDS, breedOf, GROUND, track } from "./stable.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const CR = { max: 6, min: 2, minutes: 10, bet: 200, maxBet: 1000, fee: 0.05, daily: 3, prize: [0.8, 0.4, 0.2], luck: 0.14 };
/** Манера скачки: множитель времени на первых двух, средних и последних двух участках. */
export const STYLES = [
  { e: "⚡", n: "Рывок", t: "мчит со старта", k: [0.88, 1, 1.09] },
  { e: "🎯", n: "Ровно", t: "держит темп", k: [0.985, 0.985, 0.985] },
  { e: "🏁", n: "Финиш", t: "бережёт силы", k: [1.07, 1, 0.89] },
];
export interface Rider { u: number; n: string; b: string; s: number; k: number }
/** w - номер победителя, когда забег закончен (для летописи недели) */
export interface RaceState { by: number; r: Rider[]; bets: { u: number; i: number; n: number }[]; day: string; w?: number }

export const raceBank = (s: RaceState) => s.bets.reduce((a, b) => a + b.n, 0);
export function raceJoin(s: RaceState, p: Player, k: number): void {
  if (!STYLES[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  const me = s.r.find((x) => x.u === p.id);
  if (me) {
    me.k = k;
    return;
  }
  if (s.r.length >= CR.max) throw new GameError("Все дорожки заняты. Можно сделать ставку!");
  if (s.bets.some((b) => b.u === p.id)) throw new GameError("Вы уже поставили на другого: сегодня вы зритель.");
  const b = p.data.hr?.hg ? undefined : breedOf(p.data);
  s.r.push({ u: p.id, n: p.name.slice(0, 14), b: b?.id ?? "", s: b?.speed ?? 0, k });
}
export function raceBet(s: RaceState, u: number, i: number): void {
  if (!s.r[i]) throw new GameError("Такого ездока нет.");
  if (s.r.some((x) => x.u === u)) throw new GameError("Ездоки не ставят.");
  const mine = s.bets.filter((b) => b.u === u).reduce((a, b) => a + b.n, 0);
  if (mine + CR.bet > CR.maxBet) throw new GameError(`Больше ${CR.maxBet} 🪙 на один забег не ставят.`);
  const x = s.bets.find((b) => b.u === u && b.i === i);
  if (x) x.n += CR.bet;
  else s.bets.push({ u, i, n: CR.bet });
}
/** Время каждого по участкам: резвость помогает, удача решает. */
export function raceRun(s: RaceState, rng: Rng): { i: number; t: number[] }[] {
  const tr = track(s.day);
  return s.r.map((x, i) => {
    let sum = 0;
    return { i, t: tr.map((g, n) => (sum += GROUND[g].r.t * (1 - 0.012 * x.s) * STYLES[x.k].k[Math.floor(n / 2)] * (1 + (rng() - 0.5) * 2 * CR.luck))) };
  });
}
/** Выигрыш ставок. Никто не угадал или все поставили на победителя - ставки возвращаются. */
export function racePay(s: RaceState, win: number): { u: number; n: number; back: boolean }[] {
  const bank = raceBank(s), hit = s.bets.filter((b) => b.i === win), sum = hit.reduce((a, b) => a + b.n, 0);
  if (!sum || sum === bank) return s.bets.map((b) => ({ u: b.u, n: b.n, back: true }));
  return hit.map((b) => ({ u: b.u, n: Math.floor(bank * (1 - CR.fee) * b.n / sum), back: false }));
}

const E = (id: string) => BREEDS.find((b) => b.id === id)?.e ?? "🐴";
const MEDAL = ["🥇", "🥈", "🥉"];

export class ChatRace {
  constructor(private d: {
    store: Store; games: ChatGames; rng: Rng; now: () => number;
    mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
    turn<R>(peer: number, fn: (s: RaceState, t: TableRow<RaceState>) => { r: R; save?: boolean; done?: boolean }): Promise<{ t: TableRow<RaceState>; r: R; done: boolean; saved: boolean } | null>;
    drop(peer: number, slot: string): Promise<void>;
  }) {}

  async open(u: number, peer: number): Promise<View> {
    const now = this.d.now();
    const t = await this.d.store.tblOpen<RaceState>(peer, "race", { by: u, r: [], bets: [], day: mskDay(now) }, now + CR.minutes * 60_000);
    return { ...this.view(t), fresh: true };
  }

  view(t: TableRow<RaceState>): View {
    const s = t.state, id = t.id, bank = raceBank(s);
    const b = (l: string, x: string, c: "secondary" | "positive" | "primary" | "negative" = "secondary", n?: number) => btn.cb(l, { a: "rcx", i: id, x, ...(n === undefined ? {} : { n }) }, c);
    const nums = s.r.map((_, i) => b(`${i + 1}`, "b", "primary", i));
    return {
      card: `race:${id}`, until: Date.parse(t.until),
      text: [
        "🏇 Забег беседы", "", "Трасса:", ...track(s.day).map((g, i) => `${i + 1}. ${GROUND[g].e} ${GROUND[g].name}`), "",
        ...(s.r.length ? ["Ездоки:", ...s.r.map((x, i) => { const n = s.bets.filter((q) => q.i === i).reduce((a, q) => a + q.n, 0); return `${i + 1}. ${E(x.b)} ${x.n}${n ? `, ставок ${fmt(n)} 🪙` : ""}`; })] : ["На старте пока пусто."]), "",
        ...(bank ? [`💰 Банк: ${fmt(bank)} 🪙`, ""] : []),
        "Скачите сами: выберите манеру, её никто не увидит.", ...STYLES.map((x) => `${x.e} ${x.n}: ${x.t}`),
        ...(s.r.length ? ["", `Не скачете? Номер ездока - ставка ${CR.bet} 🪙.`] : []), "", "Без лошади дадут почтовую кобылку.",
      ].join("\n"),
      kb: inline([STYLES.map((x, k) => b(`${x.e} ${x.n}`, "j", "positive", k)), nums.slice(0, 3), nums.slice(3), ...(s.r.length >= CR.min ? [[b("🚦 Старт", "s", "negative")]] : [])].filter((r) => r.length)),
    };
  }

  async press(u: number, peer: number, id: number, x: string, n: number): Promise<View> {
    const me = await this.d.store.getPlayer(u);
    if (!me) return { text: "", snack: "Сначала создайте героя в личке сообщества" };
    if (me.banned) throw new GameError("Ваш герой заблокирован.");
    const gone = { text: "", snack: "Этот забег уже закончился" };
    const live = (t: TableRow<RaceState>) => t.id === id && Date.parse(t.until) > this.d.now();
    if (x === "s") {
      const t = await this.d.store.tblGet<RaceState>(peer, "race");
      if (!t || t.id !== id) return gone;
      if (!t.state.r.some((r) => r.u === u) && t.state.by !== u) return { text: "", snack: "Старт дают те, кто скачет" };
      return (await this.finish(t)) ?? gone;
    }
    if (x === "j") {
      const r = await this.d.turn(peer, (s, t) => (live(t) ? (raceJoin(s, me, n), { r: true }) : { r: false, save: false }));
      if (!r?.r) return gone;
      return { ...this.view(r.t), snack: `${STYLES[n].e} Ваша манера: ${STYLES[n].n.toLowerCase()}` };
    }
    if (x !== "b") return gone;
    // ставка снимается сразу; не приняли - возвращаем
    await this.d.mutate(u, (p) => {
      if (p.gold < CR.bet) throw new GameError("Не хватает золота.");
      p.gold -= CR.bet;
    });
    const back = () => this.d.mutate(u, (p) => { p.gold += CR.bet; });
    let r;
    try {
      r = await this.d.turn(peer, (s, t) => (live(t) ? (raceBet(s, u, n), { r: true }) : { r: false, save: false }));
    } catch (e) {
      await back();
      throw e;
    }
    if (!r?.r) {
      await back();
      return gone;
    }
    return { ...this.view(r.t), snack: `Ставка ${CR.bet} 🪙: ${r.t.state.r[n].n}` };
  }

  /** Старт по кнопке или по времени. null - забег уже закончил кто-то другой. */
  async finish(t0: TableRow<RaceState>): Promise<View | null> {
    const x = await this.d.turn(t0.peer_id, (s, t) => {
      if (t.id !== t0.id) return { r: null, save: false };
      const run = s.r.length >= CR.min ? raceRun(s, this.d.rng) : null;
      if (run) s.w = [...run].sort((a, b) => a.t[5] - b.t[5])[0].i;
      return { r: run, done: true };
    });
    if (!x?.done) return null;
    await this.d.drop(t0.peer_id, `race:${t0.id}`);
    const s = x.t.state, again = inline([[btn.cb("🏇 Новый забег", { a: "cgm", k: "race" }, "positive")]]);
    if (!x.r) {
      for (const b of s.bets) await this.give(b.u, b.n);
      return { text: `🏇 Забег не собрался: нужно хотя бы ${CR.min} ездока.${s.bets.length ? "\nСтавки вернулись." : ""}`, kb: again, fresh: true };
    }
    const run = x.r, at = (n: number) => [...run].sort((a, b) => a.t[n] - b.t[n]), tr = track(s.day);
    const end = at(5), nm = (i: number) => `${E(s.r[i].b)} ${s.r[i].n}`, a1 = at(1)[0].i, a3 = at(3)[0].i, w = end[0].i;
    const gap = end[1].t[5] - end[0].t[5];
    const lines = [
      "🏇 Забег беседы", "", `${GROUND[tr[1]].e} ${GROUND[tr[1]].name}: вперёд вырывается ${nm(a1)}`,
      a3 === a1 ? `${GROUND[tr[3]].e} ${GROUND[tr[3]].name}: ${nm(a3)} не отдаёт первое место` : `${GROUND[tr[3]].e} ${GROUND[tr[3]].name}: теперь впереди ${nm(a3)}`,
      gap < 15 ? `🏁 Финиш голова в голову! Первым грудью ленту рвёт ${nm(w)}` : w === a3 ? `🏁 ${nm(w)} финиширует первым номером` : `🏁 Рывок на последней прямой! Побеждает ${nm(w)}`, "",
    ];
    for (const [i, q] of end.entries()) {
      const r = s.r[q.i];
      lines.push(`${MEDAL[i] ?? `${i + 1}.`} ${nm(q.i)}, ${STYLES[r.k].n.toLowerCase()}`);
      // за третье место платят, когда скачут хотя бы вчетвером: последнему награды нет
      if (i < CR.prize.length && i < s.r.length - 1) lines.push(`      ${await this.prize(r.u, CR.prize[i])}`);
    }
    if (s.bets.length) {
      const pay = racePay(s, w), sum = new Map<number, number>();
      for (const b of pay) sum.set(b.u, (sum.get(b.u) ?? 0) + b.n);
      lines.push("", pay[0].back ? "💰 Ставки вернулись: делить нечего." : `💰 Банк ${fmt(raceBank(s))} 🪙 делят угадавшие:`);
      for (const [u, n] of sum) {
        const p = await this.give(u, n);
        if (!pay[0].back) lines.push(`      ${p ? `${CLASSES[p.cls].emoji} ${p.name}` : "Зритель"}: +${fmt(n)} 🪙`);
      }
    }
    return { text: lines.join("\n"), kb: again, fresh: true };
  }

  private give(u: number, n: number): Promise<Player | null> {
    return this.d.mutate(u, (p) => { p.gold += n; }).then((x) => x.p).catch((e) => (console.error("race bet", u, n, e), null));
  }
  private prize(u: number, k: number): Promise<string> {
    return this.d.mutate(u, (p) => {
      if (!this.d.games.take(p, "c", CR.daily)) return "награды на сегодня собраны";
      const gold = Math.round(questReward(p.level).gold * k);
      p.gold += gold;
      return `+${fmt(gold)} 🪙`;
    }).then((x) => x.r).catch((e) => (console.error("race prize", u, e), "награда не дошла"));
  }
}
