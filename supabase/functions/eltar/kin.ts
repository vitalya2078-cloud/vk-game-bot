// Родня беседы: усыновить, удочерить, уйти из семьи и древо. Только по согласию обоих.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import type { Ask, Pack } from "./packs.ts";
import { DbError, type Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";

const WAIT = 600_000;
const WHY: Record<string, string> = {
  ALREADY: "Вы и так одна семья.", SPOUSE: "Это ваша пара, а не ребёнок 🙂", TWO: "Двое родителей уже есть, больше не положено.",
  MANY: "Десять детей! Летописец просит пощады.", LOOP: "Так не выйдет: этот человек вам предок.",
};

export class Kin implements Pack {
  readonly id = "kin";
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x, to = x.to && x.to > 0 ? x.to : null;
    if (/^(?:усыновить|удочерить)$/.test(t)) {
      if (!to || to === u) throw new GameError(`Кого? Ответьте на сообщение человека: «${t}».`);
      const k = await this.st.kin(peer, u);
      if (k.kid.includes(to)) throw new GameError(WHY.ALREADY);
      const p = { a: "pk", m: this.id, w: u, t: to, d: t === "удочерить" ? 1 : 0, at: Math.floor(this.now() / 1000) };
      return {
        text: `👪 ${await this.c.link(u)} хочет ${t} ${await this.c.link(to, "acc")}.\n\n${await this.c.link(to)}, что скажете? Ответа ждём 10 минут.`,
        kb: inline([[btn.cb("👪 Да, в семью", { ...p, k: "y" }, "positive"), btn.cb("Нет", { ...p, k: "n" }, "negative")]]), fresh: true,
      };
    }
    if (/^(?:сбежать из дома|уйти из семьи|сбежать от родителей)$/.test(t)) {
      const l = await this.st.kinDel(peer, u, null);
      if (!l.length) throw new GameError("Сбегать не от кого: родителей в беседе у вас нет.");
      return { text: `🎒 ${await this.c.link(u)} собирает рюкзак и уходит из дома.\n\nБез ребёнка остались: ${await this.list(l)}.` };
    }
    if (/^(?:отпустить (?:ребенка|сына|дочь)|исключить ребенка|выгнать из дома)$/.test(t)) {
      if (!to || to === u) throw new GameError("Кого? Ответьте на сообщение ребёнка: «отпустить ребёнка».");
      const l = await this.st.kinDel(peer, to, u);
      if (!l.length) throw new GameError("Этот человек не ваш ребёнок.");
      return { text: `🧳 ${await this.c.link(to)} теперь живёт отдельно от ${await this.c.link(u, "gen")}. Чемодан собран, пирожки положены.` };
    }
    if (/^(?:древо|семейное древо|моя родня|родня|мои дети|дети|мои родители|родители)$/.test(t)) return this.tree(peer, /^мо[ия]/.test(t) ? u : to ?? u);
    return null;
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const w = Number(p.w), t = Number(p.t);
    if (u !== t) throw new GameError(u === w ? "Теперь решает другая сторона 🙂" : "Этот вопрос не вам 🙂");
    if (this.now() - Number(p.at) * 1000 > WAIT) throw new GameError("Прошло больше 10 минут. Пусть позовут ещё раз.");
    if (p.k === "n") return { text: `👪 ${await this.c.link(t)}: пока без новых родителей. Бывает.` };
    await this.st.kinAdd(peer, w, t).catch((e) => {
      if (e instanceof DbError && WHY[e.code]) throw new GameError(WHY[e.code]);
      throw e;
    });
    return { text: `👪 В семье прибавление!\n\n${await this.c.link(w)} и ${await this.c.link(t)}: теперь родитель и ${p.d ? "дочь" : "сын"}.\n\nВся родня: «древо».` };
  }

  private async list(ids: number[]): Promise<string> {
    const n = await this.c.names(ids);
    return ids.map((x) => `[id${x}|${n.get(x)}]`).join(", ");
  }
  private async tree(peer: number, who: number): Promise<View> {
    const [k, m] = await Promise.all([this.st.kin(peer, who), this.st.chatMember(peer, who)]);
    const row = async (t: string, l: number[]) => (l.length ? ["", t, ...(await Promise.all(l.map(async (x) => `      ${await this.c.link(x)}`)))] : []);
    const rows = [
      ...(await row("👴 Бабушки и дедушки", k.gp)), ...(await row("🧑 Родители", k.par)), ...(await row("💍 Пара", m.partner ? [m.partner] : [])),
      ...(await row("🤝 Братья и сёстры", k.sib)), ...(await row("🧒 Дети", k.kid)), ...(await row("🍼 Внуки", k.gk)),
    ];
    return {
      text: [`🌳 Родня ${await this.c.link(who, "gen")}`, ...(rows.length ? rows : ["", "Пока никого."]), "", "Принять в семью: ответом «усыновить» или «удочерить».", "Уйти: «сбежать из дома»."].join("\n"), priv: true,
    };
  }
}
