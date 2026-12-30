// Биржа: люди в беседах меняют искры на кроны друг с другом. Героя не нужно. Цену назначают сами, бот только сводит заявки.
// Бирж две: общая на все беседы (mk = 0) и своя у каждой беседы (mk = её номер). Сами искры лежат в той беседе, где человек оставил заявку.
import type { View } from "./bot.ts";
import { GameError } from "./engine.ts";
import type { Ask, Pack } from "./packs.ts";
import { isChat } from "./peers.ts";
import { mskDay } from "./progress.ts";
import type { ExBook, Store } from "./store.ts";
import { btn, type Button, fmt, inline, type Payload } from "./vk.ts";

/** rows - строк стакана с каждой стороны; cap - искр в день купить и столько же продать; orders - заявок сразу; цена - крон за искру; usual - с какой цены начать, пока сделок не было */
export const EX = { rows: 5, min: 1, max: 20, usual: 4, cap: 200, orders: 5, start: 100, packs: [10, 25, 50, 100] };
type Side = "s" | "b";
const clock = (at: number) => new Date(at + 3 * 3_600_000).toISOString().slice(11, 19);
const dayOf = (at: string, now: number) => { const d = mskDay(Date.parse(at)); return d === mskDay(now) ? clock(Date.parse(at)).slice(0, 5) : `${d.slice(8, 10)}.${d.slice(5, 7)}`; };
const WHAT = "(?:искр(?:а|у|ы)?|🎇)";
const TRADE = new RegExp(`^(биржа )?(купить|куплю|покупаю|продать|продам|продаю) (\\d{1,6}) ?(${WHAT})?(?: ?(?:по|за|x|х) ?(\\d{1,7})(?: ?(?:крон[а-я]*|💰))?)?( в беседе)?$`);
const NAME = (mk: number) => mk ? "🏡 Биржа беседы" : "🌍 Общая биржа";
const HOME = "Искры лежат в беседах, поэтому торгуют ими там. Напишите в своей беседе: «биржа».";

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
/** Четыре цены на кнопки вокруг нынешней. */
export function prices(b: ExBook, s: Side): number[] {
  const mid = (s === "s" ? b.s[0]?.p ?? b.last?.p ?? b.b[0]?.p : b.b[0]?.p ?? b.last?.p ?? b.s[0]?.p) ?? EX.usual;
  const from = Math.min(Math.max(EX.min, mid - (s === "s" ? 1 : 2)), EX.max - 3);
  return [0, 1, 2, 3].map((i) => from + i);
}

export class Exchange implements Pack {
  readonly id = "ex";
  constructor(private st: Store, private now: () => number, private tell: (u: number, text: string) => Promise<unknown>, private on: (peer: number) => Promise<boolean>) {}

  async command(x: Ask): Promise<View | null> {
    const { t, u, peer } = x, m = t.match(TRADE), trade = m && (m[1] || m[4]) ? m : null;
    const off = t.match(/^(?:биржа )?снять заявку (\d{1,12})$/) ?? t.match(/^биржа (?:снять|отменить) (\d{1,12})$/);
    const w = /^(?:биржа|биржа искр|общая биржа|биржа общая|биржа беседы|наша биржа|биржа помощь|описание биржи|как торговать)$/.test(t) ? "p" : /^(?:стакан|стакан заявок|общий стакан|стакан беседы|наш стакан|биржа стакан|курс искр)$/.test(t) ? "b" : /^(?:мои заявки|биржа (?:мои )?заявки|мои сделки|биржа сделки)$/.test(t) ? "m" : "";
    if (!w && !off && !trade) return null;
    if (x.inChat && !(await this.on(peer))) return null; // кроны в беседе выключены
    const mk = isChat(peer) && (/(?:^| )(?:беседы|наш|наша)(?: |$)/.test(t) || trade?.[6]) ? peer : 0;
    if (w === "p") return this.main(u, peer, mk);
    if (w === "b") return { ...(await this.book(mk)), fresh: true };
    if (w === "m") return this.mine(u, peer, mk);
    if (off) return this.drop(u, peer, mk, Number(off[1]));
    const s: Side = trade![2].startsWith("про") ? "s" : "b", n = Number(trade![3]);
    return trade![5] ? this.put(u, peer, mk, s, Number(trade![5]), n) : this.confirm(u, peer, mk, s, n);
  }

  press(u: number, peer: number, p: Payload): Promise<View> {
    const n = Number(p.n) || 0, s: Side = p.s === "s" ? "s" : "b", g = Number(p.g) || 0, mk = p.c && isChat(peer) ? peer : 0;
    switch (p.k) {
      case "p": return this.main(u, peer, mk);
      case "b": return this.book(mk);
      case "t": return this.amount(u, peer, mk, s);
      case "q": return this.price(u, peer, mk, s, n);
      case "o": return this.put(u, peer, mk, s, Number(p.p) || 0, n, g);
      case "y": return this.put(u, peer, mk, s, Number(p.p) || 0, n, g, true);
      case "m": return this.mine(u, peer, mk);
      case "x": return this.drop(u, peer, mk, n);
      case "h": return Promise.resolve(this.about(mk));
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  private b(l: string, k: string, color?: "primary" | "positive" | "negative", e: Record<string, string | number> = {}): Button {
    return btn.cb(l, { a: "pk", m: this.id, k, ...e }, color);
  }
  /** Кнопки одной биржи: c - биржа беседы. */
  private at = (mk: number) => (l: string, k: string, color?: "primary" | "positive" | "negative", e: Record<string, string | number> = {}) => this.b(l, k, color, mk ? { ...e, c: 1 } : e);
  private async have(u: number, peer: number) {
    const w = await this.st.bzGet(u), sp = isChat(peer) ? (await this.st.sparkGet(peer, u, mskDay(this.now()))).n : null;
    return { cash: w ? Number(w.cash) : EX.start, sp };
  }

  // ---------------- главный экран ----------------

  private async main(u: number, peer: number, mk: number): Promise<View> {
    const b = await this.st.exBook(1, mk), me = await this.have(u, peer), s = b.s[0], q = b.b[0], bt = this.at(mk);
    return {
      text: [
        NAME(mk), "", mk ? "Меняются только люди этой беседы." : "Меняются люди из всех бесед, где есть биржа.", "", "Здесь люди меняют искры 🎇 на кроны 💰.", "",
        "🎇 Искры дают за общение и игры в беседе. На них дарят подарки и спорят.", "💰 Кроны дают «улов» и «на смену». На них покупают ферму и бизнес.", "",
        "Цена сейчас:", s ? `Купить: 1 🎇 за ${s.p} 💰` : "Купить: никто не продаёт", q ? `Продать: 1 🎇 за ${q.p} 💰` : "Продать: никто не покупает", "",
        ...(me.sp === null ? [HOME, "", `💰 Кроны: ${fmt(me.cash)}`] : [
          "Как сделать заявку:", "1. Нажмите «Купить» или «Продать»", "2. Выберите, сколько искр", "3. Выберите цену", "Как только она кому-то подойдёт, обмен пройдёт сам.", "",
          "У вас:", `🎇 Искры: ${fmt(me.sp)}`, `💰 Кроны: ${fmt(me.cash)}`,
        ]),
      ].join("\n"),
      kb: inline([
        ...(me.sp === null ? [] : [
          [this.b(mk ? "🌍 Общая" : "🌍 Общая ✓", "p", mk ? undefined : "primary"), this.b(mk ? "🏡 Беседы ✓" : "🏡 Беседы", "p", mk ? "primary" : undefined, { c: 1 })],
          [bt("🎇 Купить", "t", "positive", { s: "b" }), bt("💰 Продать", "t", "negative", { s: "s" })],
        ]),
        [bt("🏺 Стакан", "b"), bt("🧾 Мои заявки", "m")], [bt("📖 Подробнее", "h")],
      ]),
      priv: true,
    };
  }
  private async book(mk: number): Promise<View> {
    const b = await this.st.exBook(EX.rows, mk), w = Math.max(0, ...[...b.s, ...b.b].map((x) => fmt(x.p).length)), bt = this.at(mk);
    const row = (e: string) => (x: { p: number; n: number }) => `${e} по ${fmt(x.p).padStart(w, "\u2007")} 💰 × ${fmt(x.n)} 🎇`;
    return {
      text: [
        NAME(mk), "", "Продают искры:", ...(b.s.length ? [...b.s].reverse().map(row("🔸")) : ["пока нет"]), "",
        "Покупают искры:", ...(b.b.length ? b.b.map(row("🔹")) : ["пока нет"]), "",
        ...(b.last ? [`🤝 Последняя сделка: ${fmt(b.last.n)} 🎇 по ${fmt(b.last.p)} 💰, ${dayOf(b.last.at, this.now())}`] : []), `🕯 ${clock(this.now())} МСК`,
      ].join("\n"),
      kb: inline([[bt("🌀 Обновить", "b")], [bt("🏺 Купить или продать", "p", "primary")]]),
    };
  }

  // ---------------- заявка по шагам ----------------

  private async amount(u: number, peer: number, mk: number, s: Side): Promise<View> {
    const me = await this.have(u, peer);
    if (me.sp === null) throw new GameError(HOME);
    const ns = EX.packs.filter((n) => s === "b" || n <= me.sp!), all = Math.min(me.sp, EX.cap);
    const l = ns.length ? ns : s === "s" && all > 0 ? [all] : [], bt = this.at(mk);
    return {
      text: [
        NAME(mk), s === "b" ? "🎇 Купить искры" : "💰 Продать искры", "", ...(l.length ? ["Шаг 1 из 2. Сколько искр?"] : ["Искр пока нет. Они капают за сообщения и победы в играх беседы."]), "",
        `🎇 Искры: ${fmt(me.sp)}`, `💰 Кроны: ${fmt(me.cash)}`, "", "Другое число можно написать словами:", `«${s === "b" ? "купить 15 искр по 4" : "продать 15 искр по 6"}${mk ? " в беседе" : ""}»`,
      ].join("\n"),
      kb: inline([...(l.length ? [l.map((n) => bt(`🎇 ${n}`, "q", s === "b" ? "positive" : "negative", { s, n }))] : []), [bt("◀ Биржа", "p", "primary")]]), priv: true,
    };
  }
  private async price(u: number, peer: number, mk: number, s: Side, n: number): Promise<View> {
    this.size(n);
    const b = await this.st.exBook(50, mk), bt = this.at(mk), q = sweep(s === "b" ? b.s : b.b, n), me = await this.have(u, peer), g = await this.used(u, s);
    if (me.sp === null) throw new GameError(HOME);
    return {
      text: [
        NAME(mk), `${s === "b" ? "🎇 Купить" : "💰 Продать"} ${n} 🎇`, "", "Шаг 2 из 2. Почём за одну искру?", "",
        ...(q.n === n ? [`⚡ Сразу: ${s === "b" ? "отдадите" : "получите"} ${fmt(q.sum)} 💰`, ""] : [s === "b" ? "Столько сразу никто не продаёт." : "Столько сразу никто не покупает.", "Назовите цену, заявка подождёт.", ""]),
        "Своя цена:", ...prices(b, s).map((p) => `по ${p} 💰, всего ${fmt(p * n)} 💰`), "", `${s === "b" ? "💰 Кроны" : "🎇 Искры"}: ${fmt(s === "b" ? me.cash : me.sp)}`,
      ].join("\n"),
      kb: inline([
        ...(q.n === n ? [[bt(`⚡ Сразу за ${fmt(q.sum)} 💰`, "y", "positive", { s, n, p: q.to, g })]] : []),
        prices(b, s).map((p) => bt(`💰 ${p}`, "o", s === "s" || me.cash >= p * n ? "primary" : undefined, { s, n, p, g })), [bt("◀ Назад", "t", undefined, { s })],
      ]),
      priv: true,
    };
  }
  /** Словами без цены: показать, во что обойдётся, и спросить. */
  private async confirm(u: number, peer: number, mk: number, s: Side, n: number): Promise<View> {
    this.size(n);
    const b = await this.st.exBook(50, mk), bt = this.at(mk), q = sweep(s === "b" ? b.s : b.b, n), me = await this.have(u, peer);
    if (me.sp === null) throw new GameError(HOME);
    if (!q.n) throw new GameError(s === "b" ? "Сейчас никто не продаёт. Назовите свою цену: «купить 10 искр по 4»." : "Сейчас никто не покупает. Назовите свою цену: «продать 10 искр по 6».");
    return {
      text: [
        NAME(mk), s === "b" ? "🎇 Покупка" : "💰 Продажа", "", ...(q.n < n ? [`По заявкам нашлось только ${q.n} 🎇.`, ""] : []),
        s === "b" ? `Получите: ${fmt(q.n)} 🎇` : `Отдадите: ${fmt(q.n)} 🎇`, s === "b" ? `Отдадите: ${fmt(q.sum)} 💰` : `Получите: ${fmt(q.sum)} 💰`, "",
        s === "b" ? `💰 Кроны: ${fmt(me.cash)}` : `🎇 Искры: ${fmt(me.sp)}`,
      ].join("\n"),
      kb: inline([[bt(s === "b" ? "✅ Купить" : "✅ Продать", "y", "positive", { s, n: q.n, p: q.to, g: await this.used(u, s) }), bt("✖ Отмена", "p", "negative")]]), priv: true,
    };
  }
  private size(n: number): void {
    if (!Number.isInteger(n) || n < 1 || n > EX.cap) throw new GameError(`В одной заявке от 1 до ${EX.cap} 🎇.`);
  }
  /** Сколько сегодня уже занято: сделки и заявки. По этому числу база узнаёт второе нажатие подряд. */
  private async used(u: number, s: Side): Promise<number> {
    const m = await this.st.exMine(u, mskDay(this.now()), 0);
    return Number(s === "b" ? m.got : m.sold) + m.o.filter((x) => x.s === s).reduce((a, x) => a + x.n, 0);
  }
  private async put(u: number, peer: number, mk: number, s: Side, price: number, n: number, seen: number | null = null, only = false): Promise<View> {
    if (!isChat(peer)) throw new GameError(HOME);
    this.size(n);
    if (!Number.isInteger(price) || price < EX.min || price > EX.max) throw new GameError(`Цена одной искры: от ${EX.min} до ${EX.max} 💰.`);
    const r = await this.st.exPut(u, peer, mk, s, price, n, only, mskDay(this.now()), EX, seen);
    if (!r.ok) {
      const why: Record<string, string> = {
        self: "По этой цене стоит ваша же встречная заявка. Снимите её: «мои заявки».",
        cap: r.left ? `На сегодня осталось ${r.left} 🎇. Заявки в стакане тоже считаются.` : `Норма на день: ${EX.cap} 🎇 вместе с заявками в стакане. Приходите завтра.`,
        max: `У вас уже ${EX.orders} заявок. Снимите лишнюю: «мои заявки».`, sparks: `Не хватает искр: в этой беседе у вас ${fmt(r.have ?? 0)} 🎇.`,
        cash: `Нужно ${fmt(r.need ?? 0)} 💰, а у вас ${fmt(r.have ?? 0)} 💰.`, none: "Заявка уже принята или цена изменилась. Посмотрите: «мои заявки».",
      };
      throw new GameError(why[r.why ?? ""] ?? "Не вышло. Попробуйте ещё раз.");
    }
    await this.news(s, r.fills ?? []);
    const done = r.done ?? 0, sum = r.sum ?? 0, rest = r.rest ?? 0, bt = this.at(mk);
    return {
      text: [
        done ? "🤝 Обмен прошёл!" : "🧾 Заявка ждёт на бирже", NAME(mk), "",
        ...(done ? [s === "b" ? `Куплено: ${fmt(done)} 🎇 за ${fmt(sum)} 💰` : `Продано: ${fmt(done)} 🎇 за ${fmt(sum)} 💰`] : []),
        ...(rest ? [`${s === "b" ? "Покупаю" : "Продаю"}: ${fmt(rest)} 🎇 по ${fmt(price)} 💰`, "", "Подойдёт кому-то цена, обмен пройдёт сам. Если мне можно писать вам в личку, сразу сообщу.", "Передумали? «Мои заявки»."] : []),
      ].join("\n"),
      kb: inline([[bt("🏺 Стакан", "b", "primary"), bt("🧾 Мои заявки", "m", "primary")], [bt("◀ Биржа", "p")]]), priv: true,
    };
  }
  /** Тем, чьи заявки сработали: одно сообщение на человека. */
  private async news(s: Side, fills: { u: number; p: number; n: number; left: number }[]): Promise<void> {
    for (const u of new Set(fills.map((x) => x.u))) {
      const l = fills.filter((x) => x.u === u), n = l.reduce((a, x) => a + x.n, 0), sum = l.reduce((a, x) => a + x.n * x.p, 0), left = l.reduce((a, x) => a + x.left, 0);
      const text = ["🏺 Ваша заявка на бирже сработала.", "", s === "b" ? `Продано: ${fmt(n)} 🎇, получено ${fmt(sum)} 💰` : `Куплено: ${fmt(n)} 🎇 за ${fmt(sum)} 💰`, ...(left ? [`Ещё ждёт: ${fmt(left)} 🎇`] : [])].join("\n");
      await this.tell(u, text).catch((e) => console.error("exchange tell", e));
    }
  }

  // ---------------- моё и описание ----------------

  private async mine(u: number, peer: number, mk: number, pre: string[] = []): Promise<View> {
    const m = await this.st.exMine(u, mskDay(this.now()), 5), rows: Button[][] = [], bt = this.at(mk);
    const b = m.o.map((x, i) => bt(`✖ Снять ${i + 1}`, "x", undefined, { n: x.id }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [
        ...pre, "🧾 Мои заявки", "", ...(m.o.length ? m.o.map((x, i) => `${i + 1}. ${!x.mk ? "🌍" : x.mk === peer ? "🏡" : "🏘"} ${x.s === "b" ? "Покупаю" : "Продаю"} ${fmt(x.n)} 🎇 по ${fmt(x.p)} 💰`) : ["Заявок нет."]),
        ...(m.o.length ? ["", "🌍 общая биржа", ...(m.o.some((x) => x.mk === peer) ? ["🏡 биржа этой беседы"] : []), ...(m.o.some((x) => x.mk && x.mk !== peer) ? ["🏘 биржа другой беседы"] : [])] : []),
        ...(m.t.length ? ["", "🤝 Прошлые сделки:", ...m.t.map((x) => `${x.s === "b" ? "Куплено" : "Продано"} ${fmt(x.n)} 🎇 по ${fmt(x.p)} 💰, ${dayOf(x.at, this.now())}`)] : []),
        "", `Сегодня куплено: ${m.got} из ${EX.cap} 🎇`, `Сегодня продано: ${m.sold} из ${EX.cap} 🎇`,
      ].join("\n"),
      kb: inline([...rows, [bt("◀ Биржа", "p", "primary"), bt("🏺 Стакан", "b", "primary")]]), priv: true,
    };
  }
  private async drop(u: number, peer: number, mk: number, id: number): Promise<View> {
    const r = await this.st.exOff(u, id);
    return this.mine(u, peer, mk, [r.ok ? `✅ Заявка снята, вернулось ${r.s === "s" ? `${fmt(r.n!)} 🎇` : `${fmt(r.n! * r.p!)} 💰`}` : "Этой заявки уже нет: сработала или снята.", ""]);
  }
  private about(mk: number): View {
    const bt = this.at(mk);
    return {
      text: [
        "📖 Биржа подробнее", "",
        "🌍 Общая биржа: одна на все беседы, где есть биржа. Людей больше, обмен быстрее.", "🏡 Биржа беседы: только для своих, чужие её не видят.", "",
        "🏺 Стакан: список заявок.", "🔸 Продают искры. Дешевле всего нижняя строчка.", "🔹 Покупают искры. Дороже всего верхняя строчка.", "",
        "Искры или кроны из заявки лежат в ней до обмена. Снимете заявку, всё вернётся.", "",
        "✍ То же словами:", "«купить 10 искр по 4»", "«продать 10 искр по 6»", "«купить 10 искр по 4 в беседе»", "«биржа купить 10», сразу по лучшей цене", "«биржа беседы», «стакан беседы»", "«мои заявки»", "",
        "Пределы:", `Цена: от ${EX.min} до ${EX.max} 💰 за искру`, `В день: до ${EX.cap} 🎇 купить и столько же продать`, `Заявок сразу: до ${EX.orders}`, "Они общие на обе биржи.",
      ].join("\n"),
      kb: inline([[bt("◀ Биржа", "p", "primary"), bt("🏺 Стакан", "b", "primary")]]), priv: true,
    };
  }
}
