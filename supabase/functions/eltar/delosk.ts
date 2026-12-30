// «Своё дело»: экраны и слова. В беседе то же, что в личке: слова «улов» и «на смену» отвечают коротко, разделы открываются с кнопками того, кто позвал. Правила и числа - delo.ts.
import type { View } from "./bot.ts";
import * as d from "./delo.ts";
import { weekId } from "./event.ts";
import { GameError, type Player, type Rng } from "./engine.ts";
import { mskDay } from "./progress.ts";
import { ruled } from "./rich.ts";
import type { Store } from "./store.ts";
import { btn, type Button, fmt, inline, tag } from "./vk.ts";

const { D } = d;
/** Слова лички. С героем «бонус», «банк», «лавка», «рынок» остаются за игрой. */
const WORDS: Record<string, string> = {
  "свое дело": "", "дело": "", "мое дело": "", "бизнес": "biz", "мой бизнес": "biz", "предприятия": "biz", "работа": "job", "работать": "sh", "на смену": "sh", "смена": "sh", "улов": "fish", "фарма": "fish", "ферма": "farm", "моя ферма": "farm",
  "имущество": "prop", "мое имущество": "prop", "пожитки": "poz", "казначей": "bank", "базар": "baz", "богачи": "top", "топ богачей": "top", "паек": "ra", "случай": "case", "меценат": "pat", "амбар": "farm", "лоток": "biz",
  "баланс": "wal", "мой баланс": "wal", "кошелек": "wal", "мой кошелек": "wal", "деньги": "wal", "мои деньги": "wal", "кроны": "wal", "мои кроны": "wal", "счет": "wal", "мой счет": "wal", "золото": "wal", "монеты": "wal", "кристаллы": "wal", "алмазы": "wal", "сколько золота": "wal", "сколько денег": "wal", "сколько у меня денег": "wal",
};
const FREE_ONLY: Record<string, string> = { "бонус": "ra", "банк": "bank" };
/** Слова беседы: без «Эль» только те, что в обычной речи не скажешь отдельной фразой. */
const CHAT: Record<string, string> = {
  "улов": "fish", "на смену": "sh", "работать": "sh", "смена": "sh", "работа": "job", "сменить работу": "job", "ферма": "farm", "моя ферма": "farm", "собрать урожай": "all", "собрать доход": "all", "кошелек": "wal", "мой кошелек": "wal", "баланс": "wal", "мой баланс": "wal", "деньги": "wal", "кроны": "wal", "мои кроны": "wal", "счет": "wal", "золото": "wal", "монеты": "wal", "сколько денег": "wal",
  "паек": "ra", "бонус": "ra", "топ богачей": "top", "богачи": "top", "артель": "art", "свое дело": "", "мое дело": "", "бизнес": "biz", "мой бизнес": "biz", "предприятия": "biz", "имущество": "prop", "мое имущество": "prop", "казначей": "bank", "базар": "baz", "пожитки": "poz", "меценат": "pat", "амбар": "farm", "лавочка": "lav", "случай дня": "case",
};
const CHAT_SHORT = new Set(["sh", "fish", "ra", "all", "top", "art"]);
export const deloWord = (k: string): boolean => Object.hasOwn(WORDS, k);
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
const HOUR = 3_600_000;
const back = [btn.cb("◀ Своё дело", { a: "bz" })];
const per = (n: number) => `${fmt(n)} в час`;
const stars = (s: number) => "★".repeat(s) + "☆".repeat(D.stages - s);
/** Имя вещи одним словом, чтобы влезло на половину строки. */
const BRIEF: Record<string, string> = { scope: "Труба", penny: "Медяк", music: "Шкатулка", bird: "Птица", shell: "Ракушка", pearl: "Жемчужина", rod: "Удочка" };
const brief = (k: string) => { const w = d.THINGS[k].n.split(" "), x = BRIEF[k] ?? (/(?:ый|ой|ая|ое)$/.test(w[0]) ? w[1] : w[0]); return x[0].toUpperCase() + x.slice(1); };
const thing = (k: string) => `${d.THINGS[k].e} ${d.THINGS[k].n}`;

export class Delo {
  constructor(private c: {
    store: Store; now: () => number; rng: Rng; names(ids: number[]): Promise<Map<number, string>>; link(u: number, c?: "nom" | "dat"): Promise<string>;
    on(peer: number): Promise<boolean>;
  }) {}
  private b(l: string, x: string, color?: "primary" | "positive" | "negative", e: Record<string, string | number> = {}): Button { return btn.cb(l, { a: "bzx", x, ...e }, color); }
  private async get(u: number): Promise<d.Purse> {
    const r = await this.c.store.bzGet(u);
    return r ? { cash: Number(r.cash), data: r.data } : { cash: D.start, data: {} };
  }
  /** Перечитать, изменить, записать; если кто-то опередил, повторить. */
  private async edit<R>(u: number, fn: (p: d.Purse) => R, lot?: (p: d.Purse) => { item: string; price: number; until: string }): Promise<{ p: d.Purse; r: R }> {
    for (let i = 0; i < 5; i++) {
      const x = await this.c.store.bzGet(u), p: d.Purse = x ? { cash: Number(x.cash), data: x.data } : { cash: D.start, data: {} }, r = fn(p);
      if (await this.c.store.bzSave(u, p.cash, d.worth(p), p.data, x?.version ?? -1, lot?.(p))) return { p, r };
    }
    throw new GameError("Слишком быстро. Нажмите ещё раз.");
  }

  // ---------------- кошелёк и главный экран ----------------

  async wallet(u: number, h: Player | null): Promise<View> {
    const p = await this.get(u), m = p.data;
    return {
      text: [
        "👛 Ваш кошелёк", "", `💰 Кроны: ${fmt(p.cash)}`, ...(m.bk ? [`🏦 У казначея: ${fmt(m.bk.n + d.interest(m, this.c.now()))}`] : []), ...(d.hourly(m) ? [`📈 Доход: ${per(d.hourly(m))}`] : []),
        ...(h ? ["", "Герой:", `🪙 Золото: ${fmt(h.gold)}`, `💎 Кристаллы: ${fmt(h.gems)}`, `🌿 Травы: ${fmt(h.data.mats.herb)}`, `⛏ Руда: ${fmt(h.data.mats.ore)}`] : ["", "Кроны есть у каждого, герой не нужен. Зарабатывают их в «Своём деле»."]),
      ].join("\n"),
      kb: inline([[btn.cb("💼 Своё дело", { a: "bz" }, "positive")], [btn.cb("🏺 Биржа", { a: "pk", m: "ex", k: "p" }, "primary")], ...(h ? [[btn.cb("🏪 Лавка", { a: "shop" }, "primary")]] : [])]),
    };
  }

  /** «Баланс» в беседе: казна беседы и своё у человека. Героя здесь не касаемся. */
  async balance(peer: number, u: number): Promise<View> {
    const now = this.c.now(), [bank, sp, on] = await Promise.all([this.c.store.bankView(peer), this.c.store.sparkGet(peer, u, mskDay(now)), this.c.on(peer)]), p = on ? await this.get(u) : null;
    return {
      text: ruled([
        ["👛 Баланс"],
        ["🏦 Казна беседы", `🪙 Золото: ${fmt(bank.gold)}`, ...(bank.herb ? [`🌿 Травы: ${fmt(bank.herb)}`] : []), ...(bank.ore ? [`⛏ Руда: ${fmt(bank.ore)}`] : [])],
        ["👤 У вас", ...(p ? [`💰 Кроны: ${fmt(p.cash)}`, ...(p.data.bk ? [`🏦 У казначея: ${fmt(p.data.bk.n + d.interest(p.data, now))}`] : [])] : []), `🎇 Искры: ${fmt(sp.n)}`],
      ]),
      kb: inline([...(p ? [[btn.cb("💼 Своё дело", { a: "bz" }, "primary"), btn.cb("🏺 Биржа", { a: "pk", m: "ex", k: "p" }, "primary")]] : []), [btn.cb("🏦 Казна", { a: "ue", k: "bank" })]]), priv: true,
    };
  }

  private ready(p: d.Purse) {
    const now = this.c.now(), m = p.data, trips = d.PROPS.filter((x) => { const t = m.pr?.[x.k]?.t; return t !== undefined && t <= now; }).length;
    return { sh: d.shiftWait(m, now), fish: d.catchWait(m, now), got: d.farmDue(m, now) + d.bizDue(m, now), ra: d.rationReady(m, now), trips };
  }
  async menu(u: number, pre: string[] = []): Promise<View> {
    const now = this.c.now();
    let p = await this.get(u);
    if ((await this.c.store.bzBack(u, 0, now)) + (await this.c.store.bzUnask(u, 0, now))) p = await this.get(u);
    const news: string[] = [];
    if (p.data.sold?.length) {
      const l = p.data.sold;
      p = (await this.edit(u, (x) => { delete x.data.sold; })).p;
      news.push(...l.slice(-5).map((x) => x.n < 0 ? `🎁 По вашей заявке принесли «${d.THINGS[x.k]?.n ?? "вещь"}»` : `🤝 На базаре купили «${d.THINGS[x.k]?.n ?? "вещь"}»: +${fmt(x.n)} 💰`), "");
    }
    const r = this.ready(p), [, e, t] = d.titleOf(d.worth(p)), n = d.newsOf(now), fresh = !p.data.n;
    return {
      text: [
        ...pre, ...news, "💼 Своё дело", "", `${e} ${t}`, `💰 Кроны: ${fmt(p.cash)}`, ...(d.hourly(p.data) ? [`📈 Доход: ${per(d.hourly(p.data))}`] : []), "", `${n.e} ${n.t}`, "",
        ...(fresh ? ["Начните со смены: плата сразу в кошелёк. На первые кроны купите грядку, она приносит доход сама."] : [
          r.sh ? `💪 Смена через ${d.span(r.sh)}` : "💪 Смена ждёт", r.fish ? `🎣 Улов через ${d.span(r.fish)}` : "🎣 Рыба клюёт", ...(r.got ? [`📥 Накопилось: ${fmt(r.got)} 💰`] : []), ...(r.trips ? ["🛒 Вернулись из поездки, встречайте"] : []),
        ]),
      ].join("\n"),
      kb: inline([
        [this.b("💪 Смена", "sh", r.sh ? "primary" : "positive"), this.b("🎣 Улов", "fish", r.fish ? "primary" : "positive")],
        [this.b("🌾 Ферма", "farm", "primary"), this.b("🏭 Бизнес", "biz", "primary")],
        [this.b("🏡 Имущество", "prop", r.trips ? "positive" : "primary"), this.b("🧺 Пожитки", "poz", "primary")],
        [this.b("🏦 Казначей", "bank", "primary"), this.b("💰 Богачи", "top", "primary")],
        [this.b(r.ra ? "📥 Собрать доход и паёк" : "📥 Собрать доход", "all", r.got || r.ra ? "positive" : "primary")],
      ]),
    };
  }

  async open(u: number, h: Player | null, x: string, q: Record<string, unknown>): Promise<View> {
    const k = String(q.k ?? ""), n = Number(q.n ?? 0), now = this.c.now();
    switch (x) {
      case "wal": return this.wallet(u, h);
      case "sh": return this.shift(u);
      case "job": return this.jobs(u);
      case "jobS": {
        const j = d.JOBS.find((i) => i.k === k);
        if (!j) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
        await this.edit(u, (p) => { if ((p.data.n ?? 0) < j.need) throw new GameError(`${j.n}: нужно смен ${j.need}, у вас ${p.data.n ?? 0}.`); p.data.job = k; });
        return this.jobs(u, [`${j.e} Теперь вы ${j.n.toLowerCase()}.`, ""]);
      }
      case "fish": return this.fish(u);
      case "ra": { const { r } = await this.edit(u, (p) => d.ration(p, now)); return this.menu(u, [`🎁 Паёк: +${fmt(r.pay)} 💰`, `Дней подряд: ${r.n}`, ""]); }
      case "all": return this.all(u);
      case "case": return this.caseView(u);
      case "caseA": return this.caseDo(u, n === 1);
      case "farm": return this.farm(u);
      case "farmG": { const { r } = await this.edit(u, (p) => d.reapFarm(p, now)); return this.farm(u, [r ? `📥 Собрано: +${fmt(r)} 💰` : "Пока собирать нечего.", ""]); }
      case "barn": { const { r } = await this.edit(u, (p) => d.store(p, now)); return this.farm(u, [`🏚 В амбар убрано: ${fmt(r)}`, ""]); }
      case "barnS": { const { r } = await this.edit(u, (p) => d.sellBarn(p, now)); return this.farm(u, [`🤝 Запас продан: +${fmt(r)} 💰`, ""]); }
      case "farmB": { const { r } = await this.edit(u, (p) => d.buyFarm(p, k, now)); return this.farm(u, [`${r.e} ${r.n}: готово, доход пошёл.`, ""]); }
      case "biz": return this.biz(u);
      case "bizV": return this.bizOne(u, k);
      case "bizG": { const { r } = await this.edit(u, (p) => d.reapBiz(p, now)); return this.biz(u, [r ? `📥 В кассе было: +${fmt(r)} 💰` : "Касса пока пуста.", ""]); }
      case "bizB": { const { r } = await this.edit(u, (p) => d.buyBiz(p, k, now)); return this.bizOne(u, k, [r.s === 1 ? `🎉 Открыто: ${r.x.n}!` : `⬆ Новая ступень: ${r.x.st[r.s - 1]}.`, ""]); }
      case "bizM": await this.edit(u, (p) => d.hire(p, k, now)); return this.bizOne(u, k, ["🤵 Управляющий приступил.", ""]);
      case "prop": return this.props(u);
      case "propV": return this.propOne(u, k);
      case "propB": { const { r } = await this.edit(u, (p) => d.buyProp(p, k, now)); return this.propOne(u, k, [`🎉 ${r.e} ${r.n}: теперь ваше!`, ""]); }
      case "propR": { const { r } = await this.edit(u, (p) => d.repair(p, k, now)); return this.propOne(u, k, [`🔨 Починили за ${fmt(r)} 💰. Как новое!`, ""]); }
      case "propU": { const { r } = await this.edit(u, (p) => d.upgrade(p, k)); return this.propOne(u, k, [`🎉 Новое: ${r.x.up![r.l - 1]}! Рейсы выгоднее.`, ""]); }
      case "propT": await this.edit(u, (p) => d.trip(p, k, now)); return this.propOne(u, k, ["Счастливого пути!", ""]);
      case "propM": { const { r } = await this.edit(u, (p) => d.meet(p, k, now, this.c.rng)); return this.propOne(u, k, [`🎉 Вернулись с выручкой: +${fmt(r.pay)} 💰`, ...(r.item ? [`🎁 В грузе нашлось: ${thing(r.item)}`] : []), ""]); }
      case "poz": return this.bag(u, n);
      case "it": return this.item(u, k);
      case "itS": { const { r } = await this.edit(u, (p) => d.sellThing(p, k)); return this.bag(u, 0, [`🤝 Скупщик дал ${fmt(r)} 💰`, ""]); }
      case "itL": return this.lotPut(u, k, n);
      case "lav": return this.shop(u);
      case "shopB": { const { r } = await this.edit(u, (p) => d.buyThing(p, u, k, now)); return this.shop(u, [`✅ Куплено: ${r.e} ${r.n}`, ""]); }
      case "baz": return this.market(u, n);
      case "my": return this.mine(u);
      case "lot": return this.buy(u, n);
      case "ask": return this.asks(u, n);
      case "askS": return this.bring(u, n);
      case "askN": return this.askNew(u, k, n);
      case "askP": return this.askPut(u, k, n);
      case "askX": { const r = await this.c.store.bzUnask(u, n, now); return this.mine(u, [r ? `Заявка снята, кроны вернулись: +${fmt(r)} 💰` : "Этой заявки уже нет.", ""]); }
      case "lotX": { const r = await this.c.store.bzBack(u, n, now); return this.mine(u, [r ? "Вещь снова у вас." : "Этого лота уже нет.", ""]); }
      case "bank": return this.bank(u);
      case "bankG": return this.bankDo(u, n);
      case "pat": return this.patron(u);
      case "patG": { const { p, r } = await this.edit(u, (p) => d.patron(p)); return this.patron(u, [`🏛 Город благодарит вас: ${fmt(r)} 💰 пошли на доброе дело.`, `Даров всего: ${p.data.pat}`, ""]); }
      case "top": return this.top(0, u);
      default: throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    }
  }

  // ---------------- смена, улов, случай ----------------

  private shiftText(r: ReturnType<typeof d.shift>, p: d.Purse): string[] {
    return [
      `${r.job.e} ${r.job.n}: +${fmt(r.pay)} 💰`, r.say, ...(r.item ? [`🎁 Находка: ${thing(r.item)}`] : []), ...(r.up ? [`⬆ Вы теперь ${r.up}: плата выше.`] : []),
      ...(r.open ? [`🆕 Открылась работа: ${r.open.e} ${r.open.n}. Сменить: «работа».`] : []), "", `💰 Кроны: ${fmt(p.cash)}`,
    ];
  }
  private async shift(u: number): Promise<View> {
    const { p, r } = await this.edit(u, (p) => d.shift(p, this.c.now(), this.c.rng));
    return { text: [...this.shiftText(r, p), r.left ? `Смен на сегодня: ${r.left}, следующая через час` : "На сегодня смены кончились"].join("\n"), kb: inline([[this.b("🧰 Сменить работу", "job", r.open ? "positive" : "primary")], back]) };
  }
  private async jobs(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), n = p.data.n ?? 0, now = d.jobOf(p.data), open = d.JOBS.filter((x) => n >= x.need), next = d.JOBS.find((x) => n < x.need), w = d.shiftWait(p.data, this.c.now());
    const own = p.data.sk?.[now.k] ?? 0, rows: Button[][] = [];
    const pick = open.filter((x) => x !== now).slice(-6).map((x) => this.b(`${x.e} ${x.n}`, "jobS", "primary", { k: x.k }));
    for (let i = 0; i < pick.length; i += 2) rows.push(pick.slice(i, i + 2));
    return {
      text: [
        ...pre, "🧰 Работа", "", `Сейчас вы: ${now.e} ${now.n.toLowerCase()}, ${d.RANKS[d.rankOf(own)]}`, ...(d.rankNext(own) ? [`До нового звания смен: ${d.rankNext(own) - own}`] : []), `Всего смен: ${n}`, "",
        ...open.flatMap((x) => [`${x.e} ${x.n}: около ${x.pay} 💰`, `      ${x.t}`]), ...(next ? ["", `🔒 ${next.n} откроется после ${next.need} смен`] : []),
      ].join("\n"),
      kb: inline([[this.b("💪 На смену", "sh", w ? "primary" : "positive")], ...rows, back]),
    };
  }
  private async fish(u: number): Promise<View> {
    const { p, r } = await this.edit(u, (p) => d.fish(p, this.c.now(), this.c.rng));
    return { text: [...this.fishText(r, p), "Снова клюнет через 3 часа"].join("\n"), kb: inline([back]) };
  }
  private fishText(r: ReturnType<typeof d.fish>, p: d.Purse): string[] {
    return [`🎣 ${r.e} ${r.t}: +${fmt(r.pay)} 💰`, ...(r.item ? [`🎁 На крючке ещё и ${thing(r.item)}`] : []), ...(r.days > 1 ? [`🔥 Дней подряд: ${r.days}, улов растёт`] : []), "", `💰 Кроны: ${fmt(p.cash)}`];
  }
  private async take(u: number) {
    const now = this.c.now();
    return await this.edit(u, (p) => ({ ra: d.rationReady(p.data, now) ? d.ration(p, now) : null, f: d.reapFarm(p, now), b: d.reapBiz(p, now) }));
  }
  private async all(u: number): Promise<View> {
    const { p, r } = await this.take(u), day = p.data.cz !== d.dayNum(this.c.now()), any = r.ra || r.f || r.b;
    return {
      text: [
        ...(any ? ["📥 Собрано", "", ...(r.ra ? [`🎁 Паёк: +${fmt(r.ra.pay)}`, `      дней подряд: ${r.ra.n}`] : []), ...(r.f ? [`🌾 Ферма: +${fmt(r.f)}`] : []), ...(r.b ? [`🏭 Бизнес и жильцы: +${fmt(r.b)}`] : [])] : ["📥 Пока собирать нечего", "", d.hourly(p.data) ? "Доход копится до 8 часов, с управляющим до суток." : "Купите грядку: она приносит доход сама."]),
        "", `💰 Кроны: ${fmt(p.cash)}`, ...(day ? ["", "🎭 Сегодня вас ждёт случай."] : []),
      ].join("\n"),
      kb: inline([...(day ? [[this.b("🎭 Случай дня", "case", "positive")]] : []), back]),
    };
  }
  private async caseView(u: number): Promise<View> {
    const p = await this.get(u), now = this.c.now(), c = d.CASES[d.caseOf(u, now)];
    if (p.data.cz === d.dayNum(now)) return { text: "🎭 Сегодня вы уже решили.\n\nЗавтра будет новый случай.", kb: inline([back]) };
    return {
      text: ["🎭 Случай дня", "", c.t, "", `${c.a}: верные ${fmt(Math.round(d.caseHour(p.data) * 1.5))} 💰`, `${c.b}: вдвое больше или вещь, но в половине случаев ничего`].join("\n"),
      kb: inline([[this.b(c.a, "caseA", "positive", { n: 0 })], [this.b(c.b, "caseA", "primary", { n: 1 })], back]),
    };
  }
  private async caseDo(u: number, risk: boolean): Promise<View> {
    const { p, r } = await this.edit(u, (p) => d.decide(p, u, risk, this.c.now(), this.c.rng));
    return { text: ["🎭 Случай дня", "", r.say, ...(r.pay ? [`+${fmt(r.pay)} 💰`] : []), ...(r.item ? [`🎁 ${thing(r.item)}`] : []), "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"), kb: inline([back]) };
  }

  // ---------------- ферма, бизнес, имущество ----------------

  private async farm(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), m = p.data, due = d.farmDue(m, this.c.now()), can = d.FARM.filter((x) => (m.f?.[x.k] ?? 0) < D.units), rows: Button[][] = [];
    const gr = m.gr ?? 0, price = d.cropPrice(this.c.now()), own = d.farmHour(m) > 0;
    const l = can.map((x) => { const c = d.farmCost(x, m.f?.[x.k] ?? 0); return this.b(`${x.e} ${fmt(c)}`, "farmB", p.cash >= c ? "positive" : undefined, { k: x.k }); });
    for (let i = 0; i < l.length; i += 3) rows.push(l.slice(i, i + 3));
    return {
      text: [
        ...pre, "🌾 Ферма", "", ...d.FARM.flatMap((x) => { const n = m.f?.[x.k] ?? 0; return [`${x.e} ${x.n}: ${n} из ${D.units}`, `      ${n ? `даёт ${per(n * x.h)}` : `одно место даёт ${per(x.h)}`}${n < D.units ? `, цена ${fmt(d.farmCost(x, n))}` : ""}`]; }),
        "", ...(due ? [`📥 Накопилось: ${fmt(due)} 💰`] : []), ...(own ? [`🏚 В амбаре: ${fmt(gr)} из ${fmt(d.barnCap(m))}`, `📊 Цена из амбара сегодня: ${price}%${price >= 115 ? ", пора продавать" : price < 95 ? ", лучше подождать" : ""}`] : []), `💰 Кроны: ${fmt(p.cash)}`,
        own ? "Собрать можно сразу за полную цену или убрать в амбар и дождаться дня подороже." : "Урожай копится до 8 часов. Нажмите цену, чтобы купить.",
      ].join("\n"),
      kb: inline([own ? [this.b("📥 Собрать", "farmG", due ? "positive" : "primary"), this.b("🏚 В амбар", "barn", "primary")] : [this.b("📥 Собрать урожай", "farmG", "primary")], ...(gr ? [[this.b(`🤝 Продать запас: ${fmt(Math.floor(gr * price / 100))}`, "barnS", price >= 100 ? "positive" : "primary")]] : []), ...rows, back]),
    };
  }
  private async biz(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), m = p.data, due = d.bizDue(m, this.c.now()), rows: Button[][] = [], l = d.BIZ.map((x) => this.b(`${x.e} ${x.n}`, "bizV", m.b?.[x.k] ? "positive" : "primary", { k: x.k }));
    for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2));
    return {
      text: [
        ...pre, "🏭 Бизнес", "", ...d.BIZ.flatMap((x) => { const b = m.b?.[x.k]; return [`${x.e} ${x.n}`, `      ${b ? `${stars(b.s)} ${per(d.bizHour(x, b.s))}${b.m ? ", 🤵" : ""}` : `${fmt(x.cost)} 💰, даёт ${per(x.h)}`}`]; }),
        "", ...(due ? [`📥 В кассе: ${fmt(due)} 💰`] : []), `💰 Кроны: ${fmt(p.cash)}`,
      ].join("\n"),
      kb: inline([...rows, [this.b("📥 Забрать из кассы", "bizG", due ? "positive" : "primary")], back]),
    };
  }
  private async bizOne(u: number, k: string, pre: string[] = []): Promise<View> {
    const x = d.BIZ.find((i) => i.k === k), p = await this.get(u), b = p.data.b?.[k];
    if (!x) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const up = b && b.s < D.stages ? d.stageCost(x, b.s) : 0;
    return {
      text: [
        ...pre, `${x.e} ${x.n}`, "",
        ...(b ? [stars(b.s), x.st[b.s - 1][0].toUpperCase() + x.st[b.s - 1].slice(1), `📈 Доход: ${per(d.bizHour(x, b.s))}`, b.m ? "🤵 Управляющий: касса копит сутки, его доля 15%" : "⏳ Касса копит 8 часов", ...(up ? ["", `Следующая ступень: ${x.st[b.s]}`, `      ${per(d.bizHour(x, b.s + 1))} за ${fmt(up)} 💰`] : ["", "🏆 Высшая ступень!"]), ...(b.m ? [] : ["", `🤵 Нанять управляющего: ${fmt(d.manCost(x))} 💰`, "      касса станет копить сутки, но 15% он берёт себе"])]
          : [`Начало: ${x.st[0]}`, `📈 Доход: ${per(x.h)}`, `Цена: ${fmt(x.cost)} 💰`]),
        "", `💰 Кроны: ${fmt(p.cash)}`,
      ].join("\n"),
      kb: inline([...(!b ? [[this.b("🎉 Открыть", "bizB", p.cash >= x.cost ? "positive" : undefined, { k })]] : [...(up ? [[this.b(`⬆ Улучшить: ${fmt(up)}`, "bizB", p.cash >= up ? "positive" : undefined, { k })]] : []), ...(b.m ? [] : [[this.b(`🤵 Нанять: ${fmt(d.manCost(x))}`, "bizM", p.cash >= d.manCost(x) ? "positive" : undefined, { k })]])]), [this.b("🏭 Бизнес", "biz", "primary")], back]),
    };
  }
  private async props(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), now = this.c.now(), rows: Button[][] = [];
    const st = (x: d.Prop) => { const y = p.data.pr?.[x.k]; return !y ? `${fmt(x.cost)} 💰, ${x.t}` : y.t === undefined ? x.go ? `на месте, состояние ${y.w}%` : `ваше, ${x.t}` : y.t > now ? `в пути, вернётся через ${d.span(y.t - now)}` : "✅ вернулись, встречайте"; };
    const l = d.PROPS.map((x) => { const y = p.data.pr?.[x.k]; return this.b(`${x.e} ${x.k === "house" ? "Дом" : x.n}`.slice(0, 13), "propV", y ? "positive" : "primary", { k: x.k }); });
    for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2));
    return { text: [...pre, "🏡 Имущество", "", ...d.PROPS.flatMap((x) => [`${x.e} ${x.n}`, `      ${st(x)}`]), "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"), kb: inline([...rows, back]) };
  }
  private async propOne(u: number, k: string, pre: string[] = []): Promise<View> {
    const x = d.PROPS.find((i) => i.k === k), p = await this.get(u), y = p.data.pr?.[k], now = this.c.now();
    if (!x) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const fix = y && y.w < 100 && y.t === undefined ? d.repairCost(p.data, x, now) : 0;
    const lv = y?.l ?? 0, up = x.up && y && y.t === undefined && lv < d.D.levels ? d.levelCost(x, lv) : 0;
    const what = x.go ? `Поездка: ${x.go.h} ч, около ${fmt(d.tripPay(x, y?.l))} 💰` : x.rent ? `Жильцы платят ${per(x.rent)}, деньги приходят в кассу бизнеса` : `Доход фермы, бизнеса и жильцов больше на ${Math.round(x.all! * 100)}%`;
    return {
      text: [
        ...pre, `${x.e} ${x.n}`, "", what, ...(y ? x.go ? [...(lv ? [`🌟 Улучшено: ${x.up!.slice(0, lv).join(", ")}`] : []), `🔧 Состояние: ${y.w}%`, ...(y.t === undefined ? y.w <= D.wornOut ? ["Пора чинить, иначе не доедет."] : [] : [y.t > now ? `⏳ Вернётся через ${d.span(y.t - now)}` : "✅ Вернулись, встречайте!"]), ...(up ? ["", `Улучшение: ${x.up![lv]}`, `      рейс около ${fmt(d.tripPay(x, lv + 1))} за ${fmt(up)} 💰`] : [])] : ["✅ Это ваше"] : [`Цена: ${fmt(x.cost)} 💰`, ...(x.go ? [`Каждая поездка изнашивает на ${D.wear}%, потом нужен ремонт.`] : [])]),
        "", `💰 Кроны: ${fmt(p.cash)}`,
      ].join("\n"),
      kb: inline([
        ...(!y ? [[this.b("🎉 Купить", "propB", p.cash >= x.cost ? "positive" : undefined, { k })]] : x.go ? [...(y.t === undefined ? y.w > D.wornOut ? [[this.b(`${x.e} ${x.go.t}`, "propT", "positive", { k })]] : [] : y.t <= now ? [[this.b("🎉 Встретить", "propM", "positive", { k })]] : []), ...(up ? [[this.b(`⬆ Улучшить: ${fmt(up)}`, "propU", p.cash >= up ? "positive" : undefined, { k })]] : []), ...(fix ? [[this.b(`🔨 Починить: ${fmt(fix)}`, "propR", p.cash >= fix ? "primary" : undefined, { k })]] : [])] : []),
        [this.b("🏡 Имущество", "prop", "primary")], back,
      ]),
    };
  }

  // ---------------- вещи, лавка, базар ----------------

  private async bag(u: number, n: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), m = p.data, l = Object.keys(m.it ?? {}).filter((k) => d.THINGS[k]), size = 4, last = Math.max(0, Math.ceil(l.length / size) - 1), at = Math.min(Math.max(0, n), last), page = l.slice(at * size, at * size + size), rows: Button[][] = [];
    const b = page.map((k) => this.b(`${d.THINGS[k].e} ${brief(k)}`, "it", "primary", { k }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    const on = Object.entries(m.use ?? {}).filter(([k, x]) => x > 0 && d.THINGS[k]);
    return {
      text: [
        ...pre, "🧺 Пожитки", "", ...(page.length ? page.map((k) => `${thing(k)}: ${d.have(m, k)}`) : ["Пока пусто. Вещи находят на сменах, в улове и поездках."]), ...(last ? [`Страница ${at + 1} из ${last + 1}`] : []),
        ...(on.length ? ["", "В деле:", ...on.map(([k, x]) => `${thing(k)}, хватит ещё на ${x}`)] : []), "", "Собрания:", ...d.SETS.map((x, i) => { const s = d.RARE.filter((r) => r.set === i), h = s.filter((r) => d.have(m, r.k)).length; return `${h === s.length ? "✅" : "▫"} ${x}: ${h} из ${s.length}`; }), "Полное собрание прибавляет к доходу 3%.",
      ].join("\n"),
      kb: inline([...rows, ...(last ? [[this.b("▶ Дальше", "poz", "primary", { n: at >= last ? 0 : at + 1 })]] : []), [this.b("🏷 Лавочка", "lav", "primary"), this.b("🏪 Базар", "baz", "primary")], back]),
    };
  }
  private async item(u: number, k: string): Promise<View> {
    const x = d.THINGS[k], n = d.have((await this.get(u)).data, k);
    if (!x || !n) return this.bag(u, 0);
    const at = (z: number) => Math.round(x.v * z / 100), [ask] = x.use ? [] : await this.c.store.bzAsks(u, k, this.c.now(), 1, 0);
    return {
      text: [`${x.e} ${x.n}`, "", x.t ? `Работает сам: ${x.t}, хватит на ${x.use}` : `Собрание «${d.SETS[x.set!]}»`, `У вас: ${n}`, `Цена: ${fmt(x.v)} 💰`, "", `Скупщик берёт сразу за ${fmt(Math.floor(x.v * D.buyer))}. На базаре можно выручить больше, но ждать покупателя. Базар берёт десятую часть.`, ...(ask ? ["", `📣 Эту вещь ищут и дают ${fmt(ask.price)} 💰`] : [])].join("\n"),
      kb: inline([...(ask ? [[this.b(`📣 По заявке: ${fmt(ask.price)}`, "askS", "positive", { n: ask.id })]] : []), [this.b(`🤝 Скупщику: ${fmt(Math.floor(x.v * D.buyer))}`, "itS", "primary", { k })], [80, 100, 150].map((z) => this.b(`🏪 ${fmt(at(z))}`, "itL", "positive", { k, n: z })), [this.b("🧺 Пожитки", "poz", "primary")], back]),
    };
  }
  private async lotPut(u: number, k: string, z: number): Promise<View> {
    if (![80, 100, 150].includes(z) || !d.THINGS[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if ((await this.c.store.bzLots(-u, this.c.now(), D.lots, 0)).length >= D.lots) throw new GameError(`На базаре уже ${D.lots} ваших вещей. Больше не поместится.`);
    const price = Math.round(d.THINGS[k].v * z / 100);
    await this.edit(u, (p) => { if (!d.have(p.data, k)) throw new GameError("Такой вещи у вас нет."); d.give(p.data, k, -1); }, () => ({ item: k, price, until: new Date(this.c.now() + D.lotMs).toISOString() }));
    return this.mine(u, [`🏪 ${d.THINGS[k].n} на базаре за ${fmt(price)} 💰`, "Не купят за три дня, вещь вернётся к вам.", ""]);
  }
  private async shop(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), now = this.c.now(), day = d.shopOf(u, now), sold = p.data.sp?.d === d.dayNum(now) ? p.data.sp.k : [], rows: Button[][] = [];
    const cell = (k: string) => { const c = d.shopPrice(k, now); return this.b(`${d.THINGS[k].e} ${fmt(c)}`, "shopB", p.cash >= c ? "positive" : undefined, { k }); };
    const left = day.filter((k) => !sold.includes(k));
    rows.push(d.TOOLS.slice(0, 2).map((x) => cell(x.k)), d.TOOLS.slice(2).map((x) => cell(x.k)));
    if (left.length) rows.push(left.map(cell));
    return {
      text: [...pre, "🏷 Лавочка", "", ...d.TOOLS.flatMap((x) => [`${x.e} ${x.n}: ${fmt(d.shopPrice(x.k, now))} 💰`, `      ${x.t}, хватит на ${x.use}`]), "", "Редкости дня, по одной:", ...day.map((k) => `${thing(k)}: ${sold.includes(k) ? "куплено" : `${fmt(d.shopPrice(k, now))} 💰`}`), "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"),
      kb: inline([...rows, [this.b("🧺 Пожитки", "poz", "primary")], back]),
    };
  }
  private async market(u: number, n: number, pre: string[] = []): Promise<View> {
    const size = 4, at = Math.max(0, Math.floor(n)), l = await this.c.store.bzLots(u, this.c.now(), size + 1, at * size), p = await this.get(u), page = l.slice(0, size), rows: Button[][] = [];
    const b = page.map((x) => this.b(`${d.THINGS[x.item]?.e ?? "▫"} ${fmt(x.price)}`, "lot", p.cash >= x.price ? "positive" : undefined, { n: x.id }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [...pre, "🏪 Базар", "Здесь люди продают вещи друг другу.", "", ...(page.length ? page.map((x) => `${thing(x.item)}: ${fmt(x.price)} 💰`) : ["Прилавки пусты. Выставьте своё: «Пожитки», потом вещь."]), "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"),
      kb: inline([...rows, [...(l.length > size || at ? [this.b("▶ Дальше", "baz", "primary", { n: l.length > size ? at + 1 : 0 })] : []), this.b("📣 Заявки", "ask", "primary")], [this.b("📦 Моё", "my", "primary"), this.b("🧺 Пожитки", "poz", "primary")], back]),
    };
  }
  /** Своё на базаре: что продаю и что ищу. Нажатие снимает. */
  private async mine(u: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), [l, a] = [await this.c.store.bzLots(-u, now, D.lots, 0), await this.c.store.bzAsks(-u, null, now, D.asks, 0)], rows: Button[][] = [];
    const b = [...l.map((x) => this.b(`✖ ${d.THINGS[x.item].e} ${fmt(x.price)}`, "lotX", undefined, { n: x.id })), ...a.map((x) => this.b(`✖ 📣 ${fmt(x.price)}`, "askX", undefined, { n: x.id }))];
    for (let i = 0; i < b.length; i += 3) rows.push(b.slice(i, i + 3));
    return {
      text: [...pre, "📦 Моё на базаре", "", ...(l.length ? ["Продаю:", ...l.map((x) => `${thing(x.item)}: ${fmt(x.price)} 💰`)] : ["Вы ничего не продаёте."]), "", ...(a.length ? ["Ищу:", ...a.map((x) => `📣 ${d.THINGS[x.item].n}: ${fmt(x.price)} 💰`)] : ["Заявок нет."]), ...(b.length ? ["", "Нажмите, чтобы снять."] : [])].join("\n"),
      kb: inline([...rows, [this.b("🏪 Базар", "baz", "primary")], back]),
    };
  }
  private async asks(u: number, n: number, pre: string[] = []): Promise<View> {
    const size = 4, at = Math.max(0, Math.floor(n)), p = await this.get(u), l = await this.c.store.bzAsks(u, null, this.c.now(), size + 1, at * size), page = l.slice(0, size), rows: Button[][] = [];
    const b = page.map((x) => this.b(`${d.THINGS[x.item]?.e ?? "▫"} ${fmt(x.price)}`, "askS", d.have(p.data, x.item) ? "positive" : undefined, { n: x.id }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [...pre, "📣 Заявки", "Эти вещи люди ищут. Есть такая? Нажмите и отдайте.", "", ...(page.length ? page.map((x) => `${thing(x.item)}: ${fmt(x.price)} 💰${d.have(p.data, x.item) ? " ✅ есть у вас" : ""}`) : ["Пока никто ничего не ищет."]), "", "Не хватает вещи до собрания? Оставьте свою заявку."].join("\n"),
      kb: inline([...rows, [this.b("✍ Хочу купить", "askN", "positive"), ...(l.length > size || at ? [this.b("▶ Дальше", "ask", "primary", { n: l.length > size ? at + 1 : 0 })] : [])], [this.b("🏪 Базар", "baz", "primary")], back]),
    };
  }
  /** Новая заявка: собрание, потом вещь, потом цена. */
  private async askNew(u: number, k: string, set: number): Promise<View> {
    const p = await this.get(u), x = d.THINGS[k];
    if (x && !x.use) {
      return {
        text: [`📣 Ищу: ${thing(k)}`, "", `Обычная цена: ${fmt(x.v)} 💰`, "Кроны сразу уйдут в заявку. Не принесут за три дня, вернутся к вам.", "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"),
        kb: inline([[100, 130, 170].map((z) => { const c = Math.round(x.v * z / 100); return this.b(`💰 ${fmt(c)}`, "askP", p.cash >= c ? "positive" : undefined, { k, n: z }); }), [this.b("📣 Заявки", "ask", "primary")], back]),
      };
    }
    const at = [0, 1, 2].includes(set) ? set : 0, l = d.RARE.filter((r) => r.set === at), rows: Button[][] = [], b = l.map((r) => this.b(`${r.e} ${brief(r.k)}`, "askN", d.have(p.data, r.k) ? undefined : "positive", { k: r.k }));
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return {
      text: [`📣 Что ищете? Собрание «${d.SETS[at]}»`, "", ...l.map((r) => `${d.have(p.data, r.k) ? "✅" : "▫"} ${thing(r.k)}: около ${fmt(r.v)} 💰`)].join("\n"),
      kb: inline([...rows, [this.b("▶ Другое собрание", "askN", "primary", { n: (at + 1) % 3 })], [this.b("📣 Заявки", "ask", "primary")], back]),
    };
  }
  private async askPut(u: number, k: string, z: number): Promise<View> {
    const x = d.THINGS[k], now = this.c.now();
    if (!x || x.use || ![100, 130, 170].includes(z)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (!(await this.c.store.bzGet(u))) await this.edit(u, () => {});
    const price = Math.round(x.v * z / 100), r = await this.c.store.bzAsk(u, k, price, now + D.lotMs, D.asks, now);
    if (!r.ok) throw new GameError(r.why === "max" ? `У вас уже ${D.asks} заявки. Снимите одну из них.` : `Не хватает крон: нужно ${fmt(price)} 💰, у вас ${fmt(Number(r.cash))}.`);
    return this.mine(u, [`📣 Заявка висит: ${x.n} за ${fmt(price)} 💰`, ""]);
  }
  private async bring(u: number, id: number): Promise<View> {
    const r = await this.c.store.bzBring(u, id, D.lotFee, this.c.now());
    if (!r.ok) {
      if (r.why === "none") throw new GameError("Такой вещи у вас пока нет.");
      return this.asks(u, 0, ["Эту заявку уже закрыли.", ""]);
    }
    return this.asks(u, 0, [`🤝 Вы отдали: ${thing(r.item!)}, +${fmt(Number(r.pay))} 💰`, ""]);
  }
  /** Деревушка: жители приносят кроны, мастера берут. */
  async move(u: number, n: number): Promise<void> { await this.edit(u, (p) => { if (n < 0) d.spend(p, -n); else p.cash += n; }); }
  private async buy(u: number, id: number): Promise<View> {
    const r = await this.c.store.bzBuy(u, id, D.lotFee, this.c.now());
    if (!r.ok) {
      if (r.why === "cash") throw new GameError(`Не хватает крон: нужно ${fmt(Number(r.price))} 💰, у вас ${fmt(Number(r.cash))}.`);
      return this.market(u, 0, ["Эту вещь уже забрали.", ""]);
    }
    return this.market(u, 0, [`🎉 Ваше: ${thing(r.item!)} за ${fmt(Number(r.price))} 💰`, ""]);
  }

  // ---------------- казначей, меценат, богачи ----------------

  private async bank(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), add = d.interest(p.data, this.c.now()), n = (p.data.bk?.n ?? 0) + add;
    return {
      text: [...pre, "🏦 Казначей", "", `В сундуке: ${fmt(n)} 💰`, ...(add ? [`      из них наросло ${fmt(add)}`] : []), `💰 С собой: ${fmt(p.cash)}`, "", `Каждый день прибавляю 0,8%, с суммы до ${fmt(D.bankCap)}. Заглядывайте хотя бы раз в 10 дней, дальше не считаю.`, "Своя сумма: «казначей положить 500» или «казначей взять 500»."].join("\n"),
      kb: inline([...(p.cash > 1 ? [[this.b("📥 Половину", "bankG", "primary", { n: 1 }), this.b("📥 Всё", "bankG", "positive", { n: 2 })]] : []), ...(n > 0 ? [[this.b("📤 Забрать всё", "bankG", "primary", { n: 3 })]] : []), [this.b("🏛 Меценат", "pat", "primary")], back]),
    };
  }
  private async bankDo(u: number, how: number): Promise<View> {
    const now = this.c.now();
    const { r } = await this.edit(u, (p) => {
      const n = how === 1 ? Math.floor(p.cash / 2) : how === 2 ? p.cash : -((p.data.bk?.n ?? 0) + d.interest(p.data, now));
      if (!n) throw new GameError(how === 3 ? "Сундук пуст." : "Положить пока нечего.");
      d.bank(p, n, now);
      return n;
    });
    return this.bank(u, [r > 0 ? `✅ Положили ${fmt(r)} 💰` : `✅ Забрали ${fmt(-r)} 💰`, ""]);
  }
  private async patron(u: number, pre: string[] = []): Promise<View> {
    const p = await this.get(u), n = p.data.pat ?? 0, c = d.patronCost(n);
    return {
      text: [...pre, "🏛 Меценат", "", "Город строит фонтаны, школы и мосты. Кто помогает, того помнят.", "", `Ваших даров: ${n}`, `Следующий: ${fmt(c)} 💰`, "", "Доход это не прибавит, но подаренное остаётся в счёте нажитого, и место среди богачей вы не потеряете.", "", `💰 Кроны: ${fmt(p.cash)}`].join("\n"),
      kb: inline([[this.b(`🏛 Подарить: ${fmt(c)}`, "patG", p.cash >= c ? "positive" : undefined)], [this.b("🏦 Казначей", "bank", "primary")], back]),
    };
  }
  private async top(peer: number, u: number): Promise<View> {
    const l = await this.c.store.bzTop(peer, 10), n = await this.c.names(l.map((x) => x.u)), in10 = l.some((x) => x.u === u);
    const nm = (id: number) => tag(n, id);
    return {
      text: [peer ? "💰 Богачи беседы" : "💰 Богачи Эльтара", "", ...(l.length ? l.flatMap((x, i) => { const [, e, t] = d.titleOf(x.w); return [`${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${nm(x.u)}${x.u === u ? " (вы)" : ""}`, `      ${e} ${t}, ${fmt(x.w)} 💰`]; }) : ["Пока никого. Первое место свободно!"]), ...(!peer && l.length && !in10 ? ["", `Ваше место: ${fmt(await this.c.store.bzPlace(u))}`] : []), "", "Считаю кроны и всё, что на них куплено."].join("\n"),
      ...(peer ? { priv: true } : { kb: inline([back]) }),
    };
  }

  // ---------------- слова ----------------

  /** Личка: слово раздела или команда с числом. null - не наше. */
  async word(u: number, h: Player | null, raw: string): Promise<(View & { at: Record<string, string> }) | null> {
    const t = norm(raw), at = (x: string): Record<string, string> => (x ? { a: "bzx", x } : { a: "bz" });
    const k = WORDS[t] ?? (h ? undefined : FREE_ONLY[t]);
    if (k !== undefined) return { ...(k ? await this.open(u, h, k, {}) : await this.menu(u)), at: at(k) };
    const m = t.match(/^казначей (положить|взять|снять) (\d{1,12})$/);
    if (!m) return null;
    const n = Number(m[2]) * (m[1] === "положить" ? 1 : -1);
    if (!n) throw new GameError("Сколько крон?");
    await this.edit(u, (p) => d.bank(p, n, this.c.now()));
    return { ...(await this.bank(u, [n > 0 ? `✅ Положили ${fmt(n)} 💰` : `✅ Забрали ${fmt(-n)} 💰`, ""])), at: at("bank") };
  }

  /** Раздел в беседе: тот же экран, но кнопки слушаются только того, кто позвал. */
  async chat(peer: number, u: number, x: string, q: Record<string, unknown> = {}): Promise<View> {
    if (!(await this.c.on(peer))) throw new GameError("«Своё дело» в этой беседе выключили админы.");
    if (x === "wal") return this.balance(peer, u);
    if (x === "sh" || x === "fish" || x === "top") {
      const v = await this.say(peer, u, x);
      return { ...v, kb: v.kb ?? inline([...(x === "sh" ? [[this.b("🧰 Сменить работу", "job", "primary")]] : []), back]) };
    }
    return { ...(x ? await this.open(u, null, x, q) : await this.menu(u)), priv: true };
  }
  /** Беседа. Выключается админом: «Своё дело» в настройках. */
  async command(m: { peer_id: number; from_id: number }, text: string, to: number | null): Promise<View | null> {
    const t = norm(text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ")), peer = m.peer_id, u = m.from_id;
    const k = CHAT[t], give = t.match(/^артель (?:вложить|положить|дать) (\d{1,9})(?: крон[аыу]?)?$/), pay = t.match(/^(?:передать|дать|перевести) (\d{1,9}) крон[аыу]?$/), chest = /^казначей (?:положить|взять|снять) \d{1,12}$/.test(t);
    if (k === undefined && !give && !pay && !chest) return null;
    if (k === "wal") return this.balance(peer, u);
    if (!(await this.c.on(peer))) return { text: "🔕 «Своё дело» в этой беседе выключили админы. В личке оно работает.", priv: true };
    if (chest) return { ...(await this.word(u, null, t))!, priv: true };
    if (pay) return this.pay(u, to, Number(pay[1]));
    if (give) return this.artelGive(peer, u, Number(give[1]));
    return CHAT_SHORT.has(k) ? this.say(peer, u, k) : this.chat(peer, u, k);
  }
  /** Короткие ответы беседы, без кнопок. */
  private async say(peer: number, u: number, k: string): Promise<View> {
    const now = this.c.now(), mine = (l: string[]): View => ({ text: l.join("\n"), priv: true });
    switch (k) {
      case "sh": {
        const art = await this.c.store.artel(peer, u, weekId(now)), lvl = d.artelLevel(Number(art.sum)), goal = d.orderGoal(lvl), pays = d.orderPay(lvl);
        const { p, r } = await this.edit(u, (p) => d.shift(p, now, this.c.rng, lvl * D.artelBonus + (art.done ? D.orderBonus : 0))), a = await this.c.store.artelShift(peer, u, weekId(now), goal, pays, D.orderMin);
        const v = mine([...this.shiftText(r, p), r.left ? `Осталось смен: ${r.left}, следующая через час` : "На сегодня смены кончились", ...(a.n < goal ? [`⚒ Заказ беседы: ${a.n} из ${goal}`] : [])]);
        return a.fresh ? { text: `🎉 Беседа выполнила заказ недели!\n\nСмен отработано: ${goal}\nКаждому, кто вышел хотя бы ${D.orderMin} раза: +${pays} 💰\nТаких: ${a.who}\n\n🔥 До понедельника смены и улов в этой беседе богаче на 10%\n\nРешающая смена: ${await this.c.link(u)}, +${fmt(r.pay)} 💰` } : v;
      }
      case "fish": { const { done } = await this.c.store.artel(peer, u, weekId(now)), { p, r } = await this.edit(u, (p) => d.fish(p, now, this.c.rng, done ? D.orderBonus : 0)); return mine([...this.fishText(r, p), "Снова клюнет через 3 часа"]); }
      case "ra": { const { p, r } = await this.edit(u, (p) => d.ration(p, now)); return mine([`🎁 Паёк: +${fmt(r.pay)} 💰`, `Дней подряд: ${r.n}`, "", `💰 Кроны: ${fmt(p.cash)}`]); }
      case "all": {
        const p0 = await this.get(u);
        if (!d.hourly(p0.data)) return this.chat(peer, u, "farm"); // доход ещё не с чего: сразу показываем, что купить
        const { p, r } = await this.edit(u, (p) => ({ f: d.reapFarm(p, now), b: d.reapBiz(p, now) }));
        return mine([r.f + r.b ? `📥 Собрано: +${fmt(r.f + r.b)} 💰` : "🌾 Пока собирать нечего, зайдите позже.", `📈 Доход: ${per(d.hourly(p.data))}`, "", `💰 Кроны: ${fmt(p.cash)}`]);
      }
      case "top": return this.top(peer, u);
      case "art": return this.artel(peer, u);
      default: throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    }
  }
  private async pay(u: number, to: number | null, n: number): Promise<View> {
    if (!to || to < 0 || to === u) throw new GameError("Кому? Ответьте на сообщение человека: «передать 100 крон».");
    const fee = Math.ceil(n * D.payFee), r = await this.c.store.bzPay(u, to, n, fee, mskDay(this.c.now()), D.payOut, D.payIn, D.payShifts, D.start);
    if (!r.ok) {
      throw new GameError(r.why === "new" ? `Передавать кроны можно после ${D.payShifts} смен: так мы не пускаем накрутку.` : r.why === "out" ? `За день можно передать ${fmt(D.payOut)} 💰. Сегодня осталось ${fmt(Number(r.left))}.`
        : r.why === "in" ? "Этому человеку на сегодня хватит подарков: дневной предел." : r.why === "cash" ? `Не хватает крон: нужно ${fmt(n + fee)} 💰 вместе со сбором, у вас ${fmt(Number(r.cash))}.` : "Столько передать нельзя.");
    }
    return { text: `🤝 ${await this.c.link(u)} передаёт ${await this.c.link(to, "dat")} ${fmt(n)} 💰\nСбор: ${fmt(fee)}` };
  }
  private async artel(peer: number, u: number): Promise<View> {
    const a = await this.c.store.artel(peer, u, weekId(this.c.now())), l = d.artelLevel(Number(a.sum)), next = D.artel[l], goal = d.orderGoal(l), n = await this.c.names(a.top.map((x) => x.u));
    return {
      text: [
        "⚒ Артель беседы", "", `Уровень: ${l} из ${D.artel.length}`, `Смены здесь дороже на ${Math.round(l * D.artelBonus * 100)}%`, next ? `Общий вклад: ${fmt(Number(a.sum))} из ${fmt(next)} 💰` : `Общий вклад: ${fmt(Number(a.sum))} 💰`, "",
        ...(a.done ? ["✅ Заказ недели выполнен, новый в понедельник", "🔥 До тех пор смены и улов здесь богаче на 10%"] : [ `📋 Заказ недели: ${Math.min(a.n, goal)} из ${goal} смен`]), ...(a.done ? [] : [`      каждому от ${D.orderMin} смен: +${d.orderPay(l)} 💰`]), `Ваших смен: ${a.my}`,
        ...(a.top.length ? ["", "Больше всех вложили:", ...a.top.map((x, i) => `${["🥇", "🥈", "🥉"][i]} ${tag(n, x.u)}: ${fmt(Number(x.n))}`)] : []), "", "Помочь: «на смену» или «артель вложить 100»",
      ].join("\n"), priv: true,
    };
  }
  private async artelGive(peer: number, u: number, n: number): Promise<View> {
    if (n < 10) throw new GameError("Вклад от 10 крон.");
    if (!(await this.c.store.bzGet(u))) await this.edit(u, () => {});
    const r = await this.c.store.artelGive(peer, u, n);
    if (!r.ok) throw new GameError(`Не хватает крон: нужно ${fmt(n)} 💰, у вас ${fmt(Number(r.cash))}.`);
    const sum = Number(r.sum), l = d.artelLevel(sum);
    if (l > d.artelLevel(sum - n)) return { text: `🎉 Артель беседы теперь ${l} уровня!\n\nПоследний вклад: ${await this.c.link(u)}, ${fmt(n)} 💰\nСмены здесь дороже на ${Math.round(l * D.artelBonus * 100)}%` };
    return { text: `⚒ Вклад принят: ${fmt(n)} 💰\n${D.artel[l] ? `До нового уровня: ${fmt(D.artel[l] - sum)}` : `Всего в артели: ${fmt(sum)}`}`, priv: true };
  }
}
