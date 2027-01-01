// Казна беседы: герои складывают золото, травы и руду, беседа тратит их вместе.
// Передать другой беседе, раздать активным участникам, вложить золото в заставу.

import { CHAT_PEER, ChatModule } from "./chat.ts";
import { fortLevel } from "./chatgames.ts";
import { GameError } from "./engine.ts";
import { GOLD_SEND } from "./meta2.ts";
import { mskDay } from "./progress.ts";
import { goldLimit } from "./treasury.ts";
import type { Store } from "./store.ts";
import type { UnionModule } from "./union.ts";
import { fmt, tag } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export type Res = "gold" | "herb" | "ore";
export interface BankRow {
  gold: number; herb: number; ore: number;
  log: { user_id: number; kind: string; res: Res; n: number; other: number | null }[];
}

export const BANK = {
  /** раздача: не меньше героев и с какого уровня */
  heroes: 3, level: 5,
  /** столько золота = 1 опыт заставы */
  fortRate: 100,
  /** трав или руды в день: база + уровень */
  mats: 20,
};
const ICON: Record<Res, string> = { gold: "🪙", herb: "🌿", ore: "⛏" };
const KIND: Record<string, string> = { put: "вклад", share: "раздача", fort: "в заставу", send: "беседе", got: "от беседы", event: "приз ивента", build: "постройка", land: "доход с земель", prem: "Премиум беседы" };

/** «500», «20 руды», «10 трав» → число и ресурс. */
export function parseRes(s: string): { n: number; res: Res } | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,12})\s*(золот\p{L}*|🪙|трав\p{L}*|🌿|руд\p{L}*|⛏)?$/u);
  if (!m || !(Number(m[1]) > 0)) return null;
  return { n: Number(m[1]), res: !m[2] || /^(зол|🪙)/u.test(m[2]) ? "gold" : /^(тра|🌿)/u.test(m[2]) ? "herb" : "ore" };
}

export class ChatBank {
  constructor(private d: { store: Store; chat: ChatModule; union: UnionModule; now: () => number }) {}

  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const mm = text.match(/^казна(?:\s+([^\s]+)(?:\s+([\s\S]+))?)?$/i);
    if (!mm) return null;
    const k = (mm[1] ?? "").toLowerCase(), arg = (mm[2] ?? "").trim(), peer = m.peer_id, u = m.from_id;
    if (!k) return this.view(peer);
    if (k === "положить" || k === "внести") return this.put(peer, u, arg);
    if (k === "передать") return this.send(peer, u, arg);
    if (k === "раздать") return this.share(peer, u, arg);
    if (k === "застава" || k === "заставе") return this.fort(peer, u, arg);
    return addressed ? this.view(peer) : null;
  }

  async view(peer: number): Promise<View> {
    await this.d.store.chat(peer);
    const b = await this.d.store.bankView(peer);
    const names = new Map(await Promise.all([...new Set(b.log.map((l) => l.user_id))].filter((x) => x > 0)
      .map(async (id) => [id, (await this.d.store.getPlayer(id))?.name ?? "Участник"] as const)));
    return {
      priv: true,
      text: [
        `🏦 Казна беседы №${peer - CHAT_PEER}`,
        `🪙 Золото: ${fmt(b.gold)}`,
        `🌿 Травы: ${fmt(b.herb)}`,
        `⛏ Руда: ${fmt(b.ore)}`,
        ...(b.log.length ? ["", "Последнее:", ...b.log.map((l) =>
          `${l.kind === "put" || l.kind === "got" || l.kind === "event" || l.kind === "land" || l.kind === "prem" ? "+" : "−"}${fmt(l.n)} ${ICON[l.res]} ${KIND[l.kind] ?? l.kind}${l.other ? ` ${l.other - CHAT_PEER}` : ""}${names.has(l.user_id) ? `, ${tag(names, l.user_id)}` : ""}`)] : []),
        "",
        "Всем:",
        "• казна положить 500 (или 20 руды, 10 трав)",
        "",
        "Модераторам:",
        "• казна передать 5 1000 - беседе №5",
        "• казна раздать 1000 - поровну активным героям",
        `• казна застава 1000 - ${BANK.fortRate} 🪙 = 1 опыт заставы`,
      ].join("\n"),
    };
  }

  private async put(peer: number, u: number, arg: string): Promise<View> {
    const r = parseRes(arg);
    if (!r) throw new GameError("Напишите: «казна положить 500» или «казна положить 20 руды».");
    const p = await this.d.store.getPlayer(u);
    if (!p) throw new GameError("Сначала создайте героя в личке сообщества.");
    if (p.banned) throw new GameError("Ваш герой заблокирован.");
    const nl = p.data.nl === true;
    if (!nl && p.level < GOLD_SEND.fromLevel) throw new GameError(`Пополнять казну можно с ${GOLD_SEND.fromLevel} уровня (у вас ${p.level}).`);
    await this.d.store.chat(peer);
    const limit = nl ? 1e12 : r.res === "gold" ? goldLimit(p, this.d.now()) : BANK.mats + p.level;
    const x = await this.d.store.bankPut(peer, u, r.res, r.n, limit, mskDay(this.d.now()), this.d.now());
    if (!x.ok) throw new GameError(x.reason === "limit" ? `Сегодня можно положить ещё ${fmt(x.left ?? 0)} ${ICON[r.res]}.` : `Не хватает: у вас ${fmt(x.have ?? 0)} ${ICON[r.res]}.`);
    return { text: `🏦 ${p.name} кладёт в казну беседы ${fmt(r.n)} ${ICON[r.res]}. Спасибо!` };
  }

  private async send(peer: number, u: number, arg: string): Promise<View> {
    const m = arg.match(/^№?(\d{1,9})\s+([\s\S]+)$/), r = m && parseRes(m[2]);
    if (!m || !r) throw new GameError("Напишите: «казна передать 5 1000» или «казна передать 5 20 руды», где 5 - номер беседы. Номера: «мир».");
    await this.d.chat.need(peer, u, "bank");
    const to = CHAT_PEER + Number(m[1]);
    if (to === peer) throw new GameError("Это наша беседа 🙂");
    const c = await this.d.store.worldChat(to);
    if (!c) throw new GameError("Беседы с таким номером я не знаю. Номера: «мир».");
    const day = mskDay(this.d.now()), now = this.d.now();
    if (!(await this.d.store.bankSend(peer, to, u, r.res, r.n, day, now))) throw new GameError(`В казне нет ${fmt(r.n)} ${ICON[r.res]}. Сколько есть: «казна».`);
    const sum = `${fmt(r.n)} ${ICON[r.res]}`;
    const said = await this.d.union.post(to, `🎁 Беседа «${await this.d.union.titleOf(peer)}» (№${peer - CHAT_PEER}) передаёт нашей казне ${sum}!\n\nПосмотреть: «казна».`);
    if (said === null) {
      // бота в той беседе уже нет: возвращаем
      await this.d.store.bankSend(to, peer, u, r.res, r.n, day, now);
      throw new GameError("Меня в той беседе больше нет. Всё вернулось в казну.");
    }
    return { text: `🎁 Казна передала ${sum} беседе «${await this.d.union.titleOf(to)}».` };
  }

  private async share(peer: number, u: number, arg: string): Promise<View> {
    const r = parseRes(arg);
    if (!r) throw new GameError("Напишите: «казна раздать 1000» или «казна раздать 30 трав».");
    await this.d.chat.need(peer, u, "bank");
    const x = await this.d.store.bankShare(peer, u, r.res, r.n, BANK.heroes, BANK.level, mskDay(this.d.now()), this.d.now());
    if (!x.ok) {
      throw new GameError(x.reason === "few" ? `Для раздачи нужно хотя бы ${BANK.heroes} героя от ${BANK.level} уровня, которые писали здесь за неделю. Сейчас: ${x.heroes ?? 0}.`
        : x.reason === "small" ? `Слишком мало: получателей ${x.heroes}.` : "В казне столько нет.");
    }
    return { text: `🎉 Казна раздаёт ${fmt(x.each! * x.heroes!)} ${ICON[r.res]}!\n\nГероев: ${x.heroes}\nКаждому: ${fmt(x.each!)} ${ICON[r.res]}` };
  }

  private async fort(peer: number, u: number, arg: string): Promise<View> {
    const r = parseRes(arg);
    if (!r || r.res !== "gold" || r.n < BANK.fortRate) throw new GameError(`Напишите: «казна застава 1000». ${BANK.fortRate} 🪙 = 1 опыт заставы.`);
    await this.d.chat.need(peer, u, "bank");
    const xp = Math.floor(r.n / BANK.fortRate);
    if (xp > 1_000_000) throw new GameError("Слишком много за один раз.");
    const now = await this.d.store.bankFort(peer, u, xp, BANK.fortRate, mskDay(this.d.now()), this.d.now());
    if (now === null) throw new GameError("В казне столько золота нет.");
    const a = fortLevel(now - xp), b = fortLevel(now);
    return { text: `🏰 Вложено в заставу: ${fmt(xp * BANK.fortRate)} 🪙, +${xp} опыта.\n${b.lvl > a.lvl ? `Застава выросла до ${b.lvl} уровня!` : `Уровень заставы: ${b.lvl}`} Золото в играх беседы: +${b.bonus}%` };
  }
}
