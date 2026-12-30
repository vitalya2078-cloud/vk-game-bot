// Свадьбы: шуточная на день, «свести» и «развести» от админа, срок брака и продление за искры.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { Ask, Pack } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload, tag, daysN } from "./vk.ts";

const DAY = 86_400_000;
/** Сколько искр стоит продлить брак на срок беседы. */
export const TERM_COST = 50;
const ru = (s: string) => new Date(Date.parse(s) + 3 * 3_600_000).toISOString().slice(0, 10).split("-").reverse().join(".");

export class Weddings implements Pack {
  readonly id = "wed";
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  /** Двое из упоминаний; назвали одного или ответили на сообщение - второй тот, кто пишет. */
  private pair(x: Ask): [number, number] | null {
    const ids = [...new Set([...(x.m.text ?? "").matchAll(/\[id(\d+)\|/g)].map((y) => Number(y[1])))];
    return ids.length > 1 ? [ids[0], ids[1]] : x.to && x.to > 0 && x.to !== x.u ? [x.u, x.to] : null;
  }
  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x;
    if (/^(?:свадьба на день|шуточная свадьба|свадьба понарошку)$/.test(t)) return this.joke(x);
    if (/^(?:свести|поженить|брак свести)$/.test(t)) {
      const p = this.pair(x);
      if (!p || p.includes(u)) { if (t === "поженить" && !p) return null; throw new GameError("Кого женим? «свести @один @два». Себе пару ищут словом «брак»."); }
      await this.c.need(peer, u, "settings");
      await this.check(peer, u, p);
      const pr = await this.st.propose(peer, p[0], p[1]), v = await this.c.answerProposal(p[1], pr.id, true);
      this.c.log(peer, u, p[0], "wed", `с id${p[1]}`);
      return { text: `${v.text}\n\nПару составил админ. Кто не согласен, пишет «развод».` };
    }
    if (/^(?:развести|брак развести)$/.test(t)) {
      const p = this.pair(x), a = p ? (p[0] === u ? p[1] : p[0]) : 0;
      if (!a) throw new GameError("Кого развести? Ответьте на сообщение одного из пары: «развести».");
      await this.c.need(peer, u, "settings");
      const b = (await this.st.chatMember(peer, a)).partner;
      if (!b) throw new GameError("Этот человек не в браке.");
      return {
        text: `💔 Развести: ${await this.c.link(a)} и ${await this.c.link(b)}?\n\nДни вместе и общий очаг пропадут, вернуть их нельзя.`,
        kb: inline([[btn.cb("💔 Развести", { a: "pk", m: this.id, k: "off", i: a, n: b }, "negative")]]), note: true,
      };
    }
    if (/^(?:продлить брак|брак продлить|возобновить брак)$/.test(t)) {
      const r = await this.st.wedExt(peer, u, TERM_COST);
      if (r.reason === "none") throw new GameError("Продлевать нечего: вы не в браке.");
      if (r.reason === "free") return { text: "💍 В этой беседе браки навсегда, продлевать не нужно.", note: true };
      if (r.reason === "max") return { text: `💍 Ваш брак продлён уже до ${ru(r.until!)}. Дальше чем на год вперёд не загадываем.`, note: true };
      if (r.reason === "poor") throw new GameError(`Продление стоит ${TERM_COST} 🎇, у вас ${r.n ?? 0}. Искры дают за общение и игры.`);
      if (r.back) await this.st.loveOn(peer, r.a!, r.b!, true).catch((e) => console.error("love", e));
      return { text: `💍 ${await this.c.link(r.a!)} и ${await this.c.link(r.b!)}: ${r.back ? "снова вместе, все прожитые дни на месте" : "брак продлён"}!\n\nСрок: до ${ru(r.until!)}` };
    }
    return null;
  }
  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k !== "off") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.c.need(peer, u, "settings");
    const a = Number(p.i), b = Number(p.n);
    if ((await this.st.chatMember(peer, a)).partner !== b) return { text: "", snack: "Они уже не в браке" };
    const r = await this.st.divorce(peer, a);
    await this.st.loveOff(peer, a).catch((e) => console.error("love", e));
    this.c.log(peer, u, a, "unwed", `с id${b}`);
    return { text: `💔 Админ развёл пару: ${await this.c.link(a)} и ${await this.c.link(b)}. Брак продлился ${daysN(r.days)}.` };
  }
  private async check(peer: number, u: number, [a, b]: [number, number]): Promise<void> {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (await this.c.extra.barred(peer, u === x ? y : u, x, "брак") || await this.c.extra.barred(peer, y, x, "брак")) throw new GameError("Один из них просил его не трогать. Пусть решает сам.");
    }
    if (await this.st.kinNear(peer, a, b)) throw new GameError("Они родня, Летописец такой брак не запишет.");
  }

  // ---------------- на день ----------------

  private live = (at: number) => at > this.now() - DAY;
  private async joke(x: Ask): Promise<View> {
    const { peer, u } = x, p = this.pair(x);
    if (!p) throw new GameError("Кого поженить на денёк? Ответьте на сообщение: «свадьба на день». Или назовите двоих: «свадьба на день @один @два».");
    await this.check(peer, u, p);
    for (const y of p) {
      const d = (await this.st.chatMember(peer, y)).ext?.dw;
      if (d && this.live(d.at)) throw new GameError(y === u ? "У вас сегодня уже была шуточная свадьба. Завтра можно ещё." : "Кто-то из них сегодня уже женат понарошку. Завтра можно ещё.");
    }
    const at = this.now();
    await this.st.memberExt(peer, p[0], { dw: { u: p[1], at } });
    await this.st.memberExt(peer, p[1], { dw: { u: p[0], at } });
    return { text: `🎩 Шуточная свадьба!\n\n${await this.c.link(p[0])} и ${await this.c.link(p[1])} женаты понарошку ровно сутки. Кольца из фольги, торт нарисован, гости уже спорят, кто поймал букет.\n\nНастоящий брак это не трогает.`, plain: true };
  }
  /** Строки для «браки». */
  async today(peer: number): Promise<string[]> {
    const l = (await this.st.extList(peer, "dw", 200)).filter((x) => x.v?.u && x.user_id < Number(x.v.u) && this.live(Number(x.v.at))).slice(0, 10), n = await this.c.names(l.flatMap((x) => [x.user_id, Number(x.v.u)]));
    return l.length ? ["", "🎩 Понарошку на сутки:", ...l.map((x) => `• ${tag(n, x.user_id)} и ${tag(n, Number(x.v.u))}`)] : [];
  }

  // ---------------- срок ----------------

  async tick(): Promise<void> {
    const h = new Date(this.now() + 3 * 3_600_000).getUTCHours();
    if (h < 10 || h > 21) return;
    for (const r of await this.st.wedDue(this.now())) {
      if (r.end) await this.st.loveOff(r.peer, r.a).catch((e) => console.error("love", e));
      const a = await this.c.link(r.a), b = await this.c.link(r.b);
      await this.c.say(r.peer, r.end ? `💔 Срок брака вышел: ${a} и ${b}.\n\nЕщё 30 дней его можно вернуть со всеми прожитыми днями: «продлить брак», ${TERM_COST} 🎇.` : `💍 ${a} и ${b}, через три дня кончается срок вашего брака.\n\nПродлить: «продлить брак», ${TERM_COST} 🎇.`).catch((e) => console.error("wed say", r.peer, e));
    }
  }
}
