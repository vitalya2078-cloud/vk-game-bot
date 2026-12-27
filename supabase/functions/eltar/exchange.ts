// Биржа: люди меняют кристаллы на кроны друг с другом. Цену назначают сами, бот только сводит заявки.
import type { View } from "./bot.ts";
import { GameError } from "./engine.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { ExBook, Store } from "./store.ts";
import { btn, type Button, fmt, inline, type Payload } from "./vk.ts";

/** rows - строк стакана с каждой стороны; cap - кристаллов в день купить и столько же продать; max - заявок сразу; цена - крон за кристалл */
export const EX = { rows: 5, min: 5, max: 500, cap: 100, orders: 5, level: 10, start: 100, packs: [5, 10, 25, 50] };
type Side = "s" | "b";
const clock = (at: number) => new Date(at + 3 * 3_600_000).toISOString().slice(11, 19);
const dayOf = (at: string, now: number) => { const d = mskDay(Date.parse(at)); return d === mskDay(now) ? clock(Date.parse(at)).slice(0, 5) : `${d.slice(8, 10)}.${d.slice(5, 7)}`; };
const WHAT = "(?:кристалл(?:ов|а|ы)?|крис|💎)";
const TRADE = new RegExp(`^(биржа )?(купить|куплю|покупаю|продать|продам|продаю) (\\d{1,6}) ?(${WHAT})?(?: ?(?:по|за|x|х) ?(\\d{1,7})(?: ?(?:крон[а-я]*|💰))?)?$`);

/** Сколько можно взять сразу и за сколько: идём по стакану от лучшей цены. */
export function sweep(l: { p: number; n: number }[], want: number): { n: number; sum: number; to: number } {
  let n = 0, sum = 0, to = 0;
  for (const x of l) {
    const k = Math.min(want - n, x.n);
    if (k <= 0) break;
    n += k; sum += k * x.p; to = x.p;
  }
  return { n, sum, to };
}

export class Exchange implements Pack {
  readonly id = "ex";
  constructor(private st: Store, private now: () => number, private tell: (u: number, text: string) => Promise<unknown>) {}

  async command(x: Ask): Promise<View | null> {
    const { t, u } = x;
    if (/^(?:биржа|биржа кристаллов|стакан|стакан заявок|курс кристаллов|курс кристалла)$/.test(t)) return { ...(await this.book()), fresh: true };
    if (/^(?:биржа помощь|описание биржи|как торговать|правила биржи)$/.test(t)) return this.about();
    if (/^(?:мои заявки|биржа (?:мои )?заявки|мои сделки|биржа сделки)$/.test(t)) return this.mine(u);
    const off = t.match(/^(?:биржа )?снять заявку (\d{1,12})$/) ?? t.match(/^биржа (?:снять|отменить) (\d{1,12})$/);
    if (off) return this.drop(u, Number(off[1]));
    const m = t.match(TRADE);
    if (!m || (!m[1] && !m[4])) return null;
    const s: Side = m[2].startsWith("про") ? "s" : "b", n = Number(m[3]);
    return m[5] ? this.put(u, s, Number(m[5]), n) : this.confirm(u, s, n);
  }

  async press(u: number, _peer: number, p: Payload): Promise<View> {
    const n = Number(p.n) || 0, s: Side = p.s === "s" ? "s" : "b";
    switch (p.k) {
      case "b": return this.book();
      case "p": return this.panel(u);
      case "t": return this.side(u, s);
      case "c": return this.confirm(u, s, n);
      case "y": return this.put(u, s, Number(p.p) || 0, n, Number(p.g) || 0);
      case "m": return this.mine(u);
      case "x": return this.drop(u, n);
      case "h": return this.about();
    }
    throw new GameError("Кнопка устарела.");
  }

  private b(l: string, k: string, color?: "primary" | "positive" | "negative", e: Record<string, string | number> = {}): Button {
    return btn.cb(l, { a: "pk", m: this.id, k, ...e }, color);
  }
  private lines(b: ExBook): string[] {
    const w = Math.max(0, ...[...b.s, ...b.b].map((x) => fmt(x.p).length)), row = (x: { p: number; n: number }) => `${fmt(x.p).padStart(w, "\u2007")} 💰 | ${fmt(x.n)} 💎`;
    return [
      "⚖ Биржа Эльтара. Стакан заявок", "",
      "🔽 Заявки на продажу", ...(b.s.length ? [...b.s].reverse().map(row) : ["пока нет"]), "",
      "🔼 Заявки на покупку", ...(b.b.length ? b.b.map(row) : ["пока нет"]), "",
      ...(b.last ? [`🤝 Последняя сделка: ${fmt(b.last.n)} 💎 по ${fmt(b.last.p)} 💰, ${dayOf(b.last.at, this.now())}`] : []),
    ];
  }
  private async book(): Promise<View> {
    const b = await this.st.exBook(EX.rows);
    return {
      text: [...this.lines(b), ...(b.s.length || b.b.length ? [] : ["Начните первым: «продать 10 кристаллов по 50»", ""]), `🕰 ${clock(this.now())} МСК`].join("\n"),
      kb: inline([[this.b("🔄 Обновить", "b")], [this.b("🔽 Расширенная панель", "p")]]),
    };
  }
  private async purse(u: number) {
    const [h, w] = [await this.st.getPlayer(u), await this.st.bzGet(u)];
    return { h, gems: h?.gems ?? 0, cash: w ? Number(w.cash) : EX.start };
  }
  private async panel(u: number, pre: string[] = []): Promise<View> {
    const b = await this.st.exBook(EX.rows), me = await this.purse(u), my = await this.st.exMine(u, mskDay(this.now()), 0);
    return {
      text: [...pre, ...this.lines(b), ...(b.last ? [""] : []), "У вас:", `💎 Кристаллы: ${fmt(me.gems)}`, `💰 Кроны: ${fmt(me.cash)}`, ...(my.o.length ? [`📋 Заявок: ${my.o.length}`] : []), "", `🕰 ${clock(this.now())} МСК`].join("\n"),
      kb: inline([
        [this.b("💎 Купить", "t", "positive", { s: "b" }), this.b("💰 Продать", "t", "negative", { s: "s" })],
        [this.b("📋 Мои заявки", "m", "primary"), this.b("📖 Описание", "h", "primary")],
        [this.b("🔄 Обновить", "p")], [this.b("🔼 Свернуть", "b")],
      ]),
    };
  }
  /** Купить или продать сразу: готовые количества по лучшим ценам стакана. */
  private async side(u: number, s: Side): Promise<View> {
    const b = await this.st.exBook(50), me = await this.purse(u), l = s === "b" ? b.s : b.b;
    const can = EX.packs.filter((n) => sweep(l, n).n === n), all = sweep(l, EX.packs[0]).n, ns = can.length ? can : all ? [all] : [];
    const ok = (n: number) => (s === "b" ? me.cash >= sweep(l, n).sum : me.gems >= n);
    return {
      text: [
        s === "b" ? "💎 Купить кристаллы" : "💰 Продать кристаллы", "",
        ...(ns.length ? ["Сразу, по лучшей цене:", ...ns.map((n) => `${n} 💎 за ${fmt(sweep(l, n).sum)} 💰`)] : [s === "b" ? "Сейчас никто не продаёт." : "Сейчас никто не покупает."]), "",
        "Своя цена, напишите словами:", s === "b" ? "«купить 10 кристаллов по 40»" : "«продать 10 кристаллов по 60»", "Заявка ждёт в стакане, пока цена кому-то не подойдёт.", "",
        s === "b" ? `💰 Кроны: ${fmt(me.cash)}` : `💎 Кристаллы: ${fmt(me.gems)}`,
      ].join("\n"),
      kb: inline([...(ns.length ? [ns.map((n) => this.b(`💎 ${n}`, "c", ok(n) ? "positive" : undefined, { s, n }))] : []), [this.b("◀ Назад", "p", "primary")]]),
    };
  }
  /** Без цены: показать, во что обойдётся, и спросить. */
  private async confirm(u: number, s: Side, n: number): Promise<View> {
    this.size(n);
    const b = await this.st.exBook(50), q = sweep(s === "b" ? b.s : b.b, n), me = await this.purse(u), my = await this.st.exMine(u, mskDay(this.now()), 0);
    if (!q.n) throw new GameError(s === "b" ? "Сейчас никто не продаёт. Назовите свою цену: «купить 10 кристаллов по 40»." : "Сейчас никто не покупает. Назовите свою цену: «продать 10 кристаллов по 60».");
    return {
      text: [
        s === "b" ? "💎 Покупка" : "💰 Продажа", "", ...(q.n < n ? [`По заявкам нашлось только ${q.n} 💎.`, ""] : []),
        s === "b" ? `Получите: ${fmt(q.n)} 💎` : `Отдадите: ${fmt(q.n)} 💎`, s === "b" ? `Отдадите: ${fmt(q.sum)} 💰` : `Получите: ${fmt(q.sum)} 💰`, "",
        s === "b" ? `💰 Кроны: ${fmt(me.cash)}` : `💎 Кристаллы: ${fmt(me.gems)}`,
      ].join("\n"),
      kb: inline([[this.b(s === "b" ? "✅ Купить" : "✅ Продать", "y", "positive", { s, n: q.n, p: q.to, g: s === "b" ? my.got : my.sold }), this.b("✖ Отмена", "p", "negative")]]),
      fresh: true,
    };
  }
  private size(n: number): void {
    if (!Number.isInteger(n) || n < 1 || n > EX.cap) throw new GameError(`В одной заявке от 1 до ${EX.cap} 💎.`);
  }
  private async put(u: number, s: Side, price: number, n: number, seen: number | null = null): Promise<View> {
    this.size(n);
    if (!Number.isInteger(price) || price < EX.min || price > EX.max) throw new GameError(`Цена одного кристалла: от ${EX.min} до ${EX.max} 💰.`);
    const r = await this.st.exPut(u, s, price, n, seen !== null, mskDay(this.now()), EX, seen);
    if (!r.ok) {
      const why: Record<string, string> = {
        hero: "Кристаллы хранит герой, а у вас его пока нет. Напишите мне в личку «начать».", level: `Биржа открыта героям с ${EX.level} уровня.`,
        self: "По этой цене стоит ваша же встречная заявка. Снимите её: «мои заявки».",
        cap: r.left ? `На сегодня осталось ${r.left} 💎. Заявки в стакане тоже считаются.` : `Норма на день: ${EX.cap} 💎 вместе с заявками в стакане. Приходите завтра.`,
        max: `У вас уже ${EX.orders} заявок. Снимите лишнюю: «мои заявки».`, gems: `Не хватает кристаллов: у вас ${fmt(r.have ?? 0)} 💎.`,
        cash: `Нужно ${fmt(r.need ?? 0)} 💰, а у вас ${fmt(r.have ?? 0)} 💰.`, none: "Цена уже изменилась, сделки не было. Откройте стакан ещё раз.",
      };
      throw new GameError(why[r.why ?? ""] ?? "Не вышло. Попробуйте ещё раз.");
    }
    await this.news(s, r.fills ?? []);
    const done = r.done ?? 0, sum = r.sum ?? 0, rest = r.rest ?? 0;
    return {
      text: [
        done ? "🤝 Сделка!" : "📋 Заявка в стакане", "",
        ...(done ? [s === "b" ? `Куплено: ${fmt(done)} 💎 за ${fmt(sum)} 💰` : `Продано: ${fmt(done)} 💎 за ${fmt(sum)} 💰`] : []),
        ...(rest ? [`${s === "b" ? "Покупаю" : "Продаю"}: ${fmt(rest)} 💎 по ${fmt(price)} 💰`, `Номер заявки: ${r.id}`, "", "Как только цена подойдёт, напишу в личку. Передумали? «Мои заявки»."] : []),
      ].join("\n"),
      kb: inline([[this.b("⚖ Стакан", "b", "primary"), this.b("📋 Мои заявки", "m", "primary")]]), fresh: true,
    };
  }
  /** Тем, чьи заявки сработали: одно сообщение на человека. */
  private async news(s: Side, fills: { u: number; p: number; n: number; left: number }[]): Promise<void> {
    for (const u of new Set(fills.map((x) => x.u))) {
      const l = fills.filter((x) => x.u === u), n = l.reduce((a, x) => a + x.n, 0), sum = l.reduce((a, x) => a + x.n * x.p, 0), left = l.reduce((a, x) => a + x.left, 0);
      const text = [`⚖ Ваша заявка на бирже сработала.`, "", s === "b" ? `Продано: ${fmt(n)} 💎, получено ${fmt(sum)} 💰` : `Куплено: ${fmt(n)} 💎 за ${fmt(sum)} 💰`, ...(left ? [`Ещё ждёт: ${fmt(left)} 💎`] : [])].join("\n");
      await this.tell(u, text).catch((e) => console.error("exchange tell", e));
    }
  }
  private async mine(u: number, pre: string[] = []): Promise<View> {
    const m = await this.st.exMine(u, mskDay(this.now()), 5), rows: Button[][] = [];
    const b = m.o.map((x, i) => this.b(`✖ Снять ${i + 1}`, "x", undefined, { n: x.id }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [
        ...pre, "📋 Мои заявки", "", ...(m.o.length ? m.o.map((x, i) => `${i + 1}. ${x.s === "b" ? "Покупаю" : "Продаю"} ${fmt(x.n)} 💎 по ${fmt(x.p)} 💰`) : ["Заявок нет."]),
        ...(m.t.length ? ["", "🤝 Прошлые сделки:", ...m.t.map((x) => `${x.s === "b" ? "Куплено" : "Продано"} ${fmt(x.n)} 💎 по ${fmt(x.p)} 💰, ${dayOf(x.at, this.now())}`)] : []),
        "", `Сегодня куплено: ${m.got} из ${EX.cap} 💎`, `Сегодня продано: ${m.sold} из ${EX.cap} 💎`,
      ].join("\n"),
      kb: inline([...rows, [this.b("⚖ Стакан", "p", "primary")]]),
    };
  }
  private async drop(u: number, id: number): Promise<View> {
    const r = await this.st.exOff(u, id);
    return this.mine(u, [r.ok ? `✅ Заявка снята, вернулось ${r.s === "s" ? `${fmt(r.n!)} 💎` : `${fmt(r.n! * r.p!)} 💰`}` : "Этой заявки уже нет: сработала или снята.", ""]);
  }
  private about(): View {
    return {
      text: [
        "📖 Как устроена биржа", "", "Здесь люди меняют кристаллы 💎 на кроны 💰. Цену назначаете вы, я свожу заявки.", "",
        "🔽 Продажа: «продать 10 кристаллов по 60»", "🔼 Покупка: «купить 10 кристаллов по 40»", "Без цены, сразу по лучшей: «биржа купить 10»", "Свои заявки: «мои заявки»", "",
        "Если цена подходит, сделка сразу. Не подходит, заявка ждёт в стакане, а кристаллы или кроны лежат в ней. Снимете заявку, всё вернётся.", "",
        `Герой с ${EX.level} уровня`, `Цена: от ${EX.min} до ${EX.max} 💰`, `В день: до ${EX.cap} 💎 купить и столько же продать`, `Заявок сразу: до ${EX.orders}`,
      ].join("\n"),
      kb: inline([[this.b("⚖ Стакан", "p", "primary")]]),
    };
  }
}
