// Подарки и отношения в беседах: «подарить розу» ответом, привязанность двоих, «встречаться», полка подарков.
// Платные подарки - на золото героя, бесплатный - раз в день каждому: дарить может и тот, кто не играет.
import { own } from "./call.ts";
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { closest } from "./nav.ts";
import { mskDay } from "./progress.ts";
import type { BondRow, Store } from "./store.ts";
import { btn, type Button, fmt, inline, type Payload } from "./vk.ts";

/** w - слова команды, acc - «дарит …», list - в списке; c - цена в золоте (0 - бесплатно раз в день), x - привязанность. */
export interface Gift { k: string; e: string; w: string[]; acc: string; list: string; c: number; x: number }
const g = (k: string, e: string, w: string, acc: string, list: string, c: number, x: number): Gift => ({ k, e, w: w.split("/"), acc, list, c, x });
export const GIFTS: Gift[] = [
  g("daisy", "🌼", "ромашку/ромашка", "ромашку", "ромашка", 0, 5),
  g("card", "💌", "открытку/открытка", "открытку", "открытка", 0, 5),
  g("tea", "🍵", "чай/чаек/чашку чая", "чашку горячего чая", "чай", 0, 5),
  g("choc", "🍫", "шоколадку/шоколадка/шоколад", "шоколадку", "шоколадка", 100, 10),
  g("ice", "🍦", "мороженое/мороженку", "мороженое", "мороженое", 150, 14),
  g("candy", "🍬", "конфеты/конфету/конфета/коробку конфет/конфетку", "коробку конфет", "конфеты", 200, 18),
  g("rose", "🌹", "розу/роза/розочку", "розу", "роза", 300, 25),
  g("coffee", "☕", "кофе/кофеек", "кофе и время поболтать", "кофе", 400, 32),
  g("pizza", "🍕", "пиццу/пицца", "пиццу", "пицца", 600, 45),
  g("cake", "🎂", "торт/тортик", "торт", "торт", 1_000, 70),
  g("bear", "🧸", "мишку/мишка/медведя/плюшевого мишку", "плюшевого мишку", "мишка", 2_000, 120),
  g("bouquet", "💐", "букет/цветы/букет цветов", "букет цветов", "букет", 3_000, 170),
  g("movie", "🎬", "кино/билеты в кино/билет в кино", "билеты в кино на последний ряд", "кино", 5_000, 260),
  g("perfume", "🌸", "духи/парфюм", "духи", "духи", 8_000, 380),
  g("watch", "⌚", "часы", "часы", "часы", 15_000, 650),
  g("sneak", "👟", "кроссовки/кроссы", "кроссовки", "кроссовки", 20_000, 820),
  g("console", "🎮", "приставку/приставка/плойку", "игровую приставку", "приставка", 40_000, 1_450),
  g("ring", "💍", "кольцо/колечко", "кольцо", "кольцо", 60_000, 2_000),
  g("phone", "📱", "айфон/iphone/телефон/смартфон", "айфон", "айфон", 100_000, 3_000),
  g("laptop", "💻", "ноутбук/ноут", "ноутбук", "ноутбук", 150_000, 4_200),
  g("moto", "🏍", "мотоцикл/байк/мот", "мотоцикл", "мотоцикл", 400_000, 9_500),
  g("sea", "🏝", "отпуск/море/путевку", "отпуск на море", "отпуск", 700_000, 15_000),
  g("car", "🚗", "машину/машина/тачку/авто", "машину", "машина", 1_500_000, 28_000),
  g("dragon", "🐉", "дракона/дракон/дракончика", "дракона. Кормить два раза в день", "дракон", 5_000_000, 75_000),
  g("castle", "🏰", "замок", "замок у моря", "замок", 15_000_000, 180_000),
  g("star", "🌟", "звезду/звезда/звезду с неба", "звезду с неба", "звезда", 50_000_000, 450_000),
];
const BY_KEY = new Map(GIFTS.map((x) => [x.k, x]));
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
const BY_WORD = new Map(GIFTS.flatMap((x) => x.w.map((w) => [w, x] as [string, Gift])));

/** Подарок в начале строки и слова после него. */
export function giftFind(s: string): { gift: Gift; rest: string } | null {
  const w = s.trim().split(/\s+/);
  for (let n = Math.min(3, w.length); n > 0; n--) {
    const gift = BY_WORD.get(norm(w.slice(0, n).join(" ")).replace(/[+.,!?:;]+$/, ""));
    if (gift) return { gift, rest: w.slice(n).join(" ") };
  }
  return null;
}

/** Ступени: сколько привязанности, имя для друзей, имя для пары. */
export const STAGES: [need: number, friends: string, love: string][] = [
  [0, "Знакомые", "Симпатия"], [30, "Приятели", "Бабочки в животе"], [150, "Добрые друзья", "Прогулки до рассвета"],
  [600, "Близкие друзья", "Влюблённые"], [2_000, "Лучшие друзья", "Одна зубная паста на двоих"], [6_000, "Не разлей вода", "Счастливая пара"],
  [18_000, "Родственные души", "Большая любовь"], [50_000, "Как одна семья", "Две половинки"],
  [150_000, "Друзья на всю жизнь", "Любовь сильнее драконов"], [500_000, "Дружба из легенд", "Любовь из легенд"],
];
export const stageOf = (xp: number) => STAGES.findLastIndex(([n]) => xp >= n);
const stageName = (xp: number, love: boolean) => STAGES[stageOf(xp)][love ? 2 : 1];
const DAY = 86_400_000;
const ASK_MS = DAY;

export class Gifts {
  constructor(private c: ChatModule, private db: Store, private now: () => number) {}

  private giftsBtn(): Button {
    return btn.cb("🎁 Подарки", { a: "gfL" });
  }

  /** Слова беседы. null - не наша команда. */
  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const low = norm(text), w0 = low.split(" ")[0], peer = m.peer_id, u = m.from_id;
    const t = this.c.target(m, text);
    if (/^(?:подарки|список подарков|магазин подарков)$/.test(low)) return this.list();
    if (w0 === "подарить" || w0 === "дарю") {
      const body = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/(?:https?:\/\/)?vk\.(?:com|ru)\/id\d+/g, " ").trim().split(/\s+/).slice(1).join(" ");
      if (!body) return t || !addressed ? null : this.list(); // ответом без слов - подарок дня по пропуску
      const hit = giftFind(body);
      if (hit) return this.give(peer, u, t, hit.gift, hit.rest);
      if (/^\d/.test(body) || !addressed) return null; // кристаллы другу или просто разговор
      const near = closest(norm(body).split(" ")[0], [...BY_WORD.keys()]);
      return { text: `🎁 Такого подарка нет.${near ? ` Может быть, «подарить ${near}»?` : ""}\nВсе подарки: «Эль, подарки».`, note: true };
    }
    if (/^(?:мои подарки|полка подарков)(?: |$)/.test(low)) return this.shelf(peer, t ?? u);
    if (/^(?:топ пар|топ отношений|топ пары)$/.test(low)) return this.top(peer);
    if (w0 === "отношения" || w0 === "отношение") return low.includes(" ") && !t ? null : t && t !== u ? this.pair(peer, u, t) : this.mine(peer, u);
    if (/^(?:встречаться|давай встречаться|предложить встречаться)(?: |$)/.test(low)) return low !== "встречаться" && !t ? null : this.ask(peer, u, t);
    if (low === "расстаться") return this.part(peer, u);
    return null;
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    if (p.a === "gfL") return this.list(Number(p.n) || 0);
    if (p.a === "gfR") return this.mine(peer, Number(p.w) || u, u);
    if (p.a === "gfS") return this.shelf(peer, Number(p.w) || u);
    if (p.a === "gfT") return this.top(peer);
    if (p.a === "gfB") return { ...(await this.give(peer, u, Number(p.t), BY_KEY.get("daisy")!, "")), fresh: true };
    // ответ на «давай встречаться»
    if (this.now() - Number(p.d) * 1000 > ASK_MS) throw new GameError("Это было давно. Спросите ещё раз: «встречаться».");
    const from = Number(p.f);
    if (!from || from === u) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (p.a === "gfN") return { text: `💔 ${await this.c.link(u)} пока хочет остаться друзьями с ${await this.c.link(from, "ins")}.`, snack: "Ответ передан" };
    await this.love(peer, from, u);
    return {
      text: `💘 ${await this.c.link(from)} и ${await this.c.link(u)} теперь встречаются!\n\nПодарки приближают следующую ступень: «подарить розу».`,
      kb: inline([[this.giftsBtn()]]), snack: "Совет да любовь!",
    };
  }

  private async love(peer: number, a: number, b: number): Promise<void> {
    const r = await this.db.loveOn(peer, a, b, false);
    if (r.ok) return;
    if ([a, b].includes(Number(r.with))) throw new GameError("Вы и так вместе 💞");
    throw new GameError(`Не выйдет: ${await this.c.link(Number(r.who))} уже в паре.`);
  }

  // ---------- подарок ----------

  private async give(peer: number, u: number, to: number | null, x: Gift, raw: string): Promise<View> {
    const by = raw.match(/(?:^|\s)за (золото|искры)(?=\s|$)/i), words = by ? raw.replace(by[0], " ") : raw;
    to ??= (await this.db.chatMember(peer, u)).partner ?? await this.db.loveOf(peer, u);
    if (!to) throw new GameError(`Кому? Ответьте на сообщение: «подарить ${x.w[0]}».`);
    if (to === u) throw new GameError("Себя тоже надо баловать, но подарки здесь для других 😉");
    if (to < 0) throw new GameError("Сообщества подарков не берут. Дарите людям!");
    const r = await this.db.bondGift(peer, u, to, x.k, x.c, x.x, mskDay(this.now()), by ? (by[1].toLowerCase() === "искры" ? "spark" : "gold") : "auto", x.x);
    if (!r.ok) {
      if (r.reason === "day") return { text: "🌼 Бесплатный подарок этому человеку сегодня уже был. Завтра можно снова, а «роза» и другие подарки без ограничений.", snack: "Сегодня уже дарили, завтра снова", note: true };
      if (r.reason === "hero") return { text: `🪙 Такие подарки покупают на золото героя или искры беседы.\n\nИскрами: ${fmt(x.x)}, у вас ${fmt(Number(r.sparks ?? 0))}. Они капают за общение.\nБесплатно каждый день: «подарить ромашку». Героя создают в личке, это минута.`, kb: inline([[await this.c.dmLink()]]), note: true };
      return { text: `🪙 Не хватает ${by?.[1].toLowerCase() === "искры" ? "искр" : "золота"}.\n\n${x.e} ${x.list}: ${fmt(x.c)} 🪙\nУ вас: ${fmt(Number(r.gold ?? 0))} 🪙\n\nИли искры беседы: ${fmt(x.x)} 🎇\nУ вас: ${fmt(Number(r.sparks ?? 0))} 🎇`, note: true };
    }
    const was = Number(r.was), xp = Number(r.xp), love = !!r.love, up = stageOf(xp) > stageOf(was), next = STAGES[stageOf(xp) + 1];
    const said = words.replace(/^\+\s*/, "").replace(/[@*\[\]|]/g, "").trim().slice(0, 160);
    return {
      text: [
        `${x.e} ${await this.c.link(u)} дарит ${await this.c.link(to, "dat")} ${x.acc}`, ...(said ? [`💬 «${own(said)}»`] : []), "",
        ...(r.mad ? ["🕊 Обида забыта, мир!"] : []), `💗 Привязанность +${fmt(x.x)}`, ...(x.c ? [r.paid === "spark" ? `🎇 Потрачено искр: ${fmt(x.x)}` : `🪙 Потрачено: ${fmt(x.c)}`] : []),
        ...(up ? ["", `🎉 Новая ступень: «${stageName(xp, love)}»!`] : next ? [`📈 «${stageName(xp, love)}», до следующей ступени: ${fmt(next[0] - xp)}`] : []),
      ].join("\n"),
      kb: inline([[btn.cb("🌼 В ответ", { a: "gfB", t: u, o: to }, "positive"), this.giftsBtn()]]),
      snack: "Подарок вручён!",
    };
  }

  // ---------- экраны ----------

  list(page = 0): View {
    const free = GIFTS.filter((x) => !x.c), paid = GIFTS.filter((x) => x.c), size = 12, last = Math.ceil(paid.length / size) - 1, n = Math.max(0, Math.min(last, page));
    return {
      text: [
        "🎁 Подарки", "", "Ответьте на сообщение: «подарить розу». Своей паре можно без ответа.", "",
        ...(n ? [] : ["Бесплатно, раз в день каждому:", ...free.map((x) => `${x.e} ${x.list}`), ""]),
        "За золото героя или искры беседы:", ...paid.slice(n * size, n * size + size).map((x) => `${x.e} ${x.list}: ${fmt(x.c)} 🪙 или ${fmt(x.x)} 🎇`), "",
        "Искры капают за общение: «искры». Сначала трачу их, а если надо иначе, допишите «за золото».",
      ].join("\n"),
      kb: inline([
        [n < last ? btn.cb("▶ Дороже", { a: "gfL", n: n + 1 }) : btn.cb("◀ Проще", { a: "gfL", n: n - 1 })],
        [btn.cb("💞 Отношения", { a: "gfR" }), btn.cb("🧺 Полка", { a: "gfS" })],
      ]),
      priv: true,
    };
  }

  private async card(b: BondRow, mate: string, wed: boolean): Promise<string[]> {
    const love = !!b.love || wed, xp = Number(b.xp), next = STAGES[stageOf(xp) + 1];
    return [
      `${wed ? "💍" : love ? "💘" : "🤝"} ${mate}`, `      ${stageName(xp, love)}, 💗 ${fmt(xp)}`,
      ...(b.mad && b.mad_at && this.now() - Date.parse(b.mad_at) < 3 * DAY ? ["      😤 обида, поможет подарок или «помириться»"] : []),
      ...(b.love ? [`      вместе дней: ${Math.max(0, Math.floor((this.now() - Date.parse(b.love)) / DAY))}`] : []),
      ...(next ? [`      до «${next[love ? 2 : 1]}»: ${fmt(next[0] - xp)}`] : []),
    ];
  }

  private async pair(peer: number, u: number, t: number): Promise<View> {
    const b = await this.db.bondGet(peer, u, t), wed = (await this.db.chatMember(peer, u)).partner === t;
    if (!b || (!Number(b.xp) && !b.love && !wed)) return { text: `🤝 Вы с ${await this.c.link(t, "ins")} пока просто в одной беседе.\n\nНачните с малого: ответьте «подарить ромашку».`, kb: inline([[this.giftsBtn()]]), priv: true };
    return { text: ["💞 Ваши отношения", "", ...(await this.card(b, await this.c.link(t), wed))].join("\n"), kb: inline([[this.giftsBtn()]]), priv: true };
  }

  async mine(peer: number, u: number, me = u): Promise<View> {
    const l = await this.db.bondList(peer, u, 5), partner = (await this.db.chatMember(peer, u)).partner;
    const lines: string[] = [];
    for (const b of l) {
      const id = Number(b.a) === u ? Number(b.b) : Number(b.a);
      lines.push(...(await this.card(b, await this.c.link(id), id === partner)), "");
    }
    return {
      text: [u === me ? "💞 Ваши отношения" : `💞 Отношения ${await this.c.link(u, "gen")}`, "", ...(lines.length ? lines : ["Пока ни с кем. Ответьте кому-нибудь «подарить ромашку», это бесплатно.", ""]), "«встречаться» ответом: предложить быть парой", "«брак» ответом: сыграть свадьбу"].join("\n"),
      kb: inline([[this.giftsBtn(), btn.cb("🧺 Полка", { a: "gfS", w: u })], [btn.cb("🏆 Топ пар", { a: "gfT" }), btn.cb("💍 Браки", { a: "cmA", t: "mar", k: "pairs" })], [btn.cb("💞 Пара дня", { a: "cmA", t: "mar", k: "pd" }), this.c.person.back(u)]]),
      priv: true,
    };
  }

  private async shelf(peer: number, who: number): Promise<View> {
    const s = await this.db.giftShelf(peer, who), have = GIFTS.filter((x) => s[x.k]).reverse();
    return {
      text: [`🧺 Подарки ${await this.c.link(who, "gen")}`, "", ...(have.length ? have.map((x) => `${x.e} ${x.list}: ${fmt(s[x.k])}`) : ["Полка пока пустая."])].join("\n"),
      kb: inline([[this.giftsBtn(), btn.cb("💞 Отношения", { a: "gfR", w: who })], [this.c.person.back(who)]]), priv: true,
    };
  }

  private async top(peer: number): Promise<View> {
    const l = await this.db.bondList(peer, null, 10);
    if (!l.length) return { text: "🏆 Пар и друзей с подарками в беседе пока нет. Начните: «подарить ромашку» ответом.", priv: true };
    const n = await this.c.names(l.flatMap((b) => [Number(b.a), Number(b.b)])), nm = (id: number) => `[id${id}|${(n.get(id) ?? `id${id}`).replace(/[\[\]|]/g, "")}]`;
    const rows = [...l].sort((x, y) => Number(y.xp) - Number(x.xp));
    return {
      text: ["🏆 Самые близкие в беседе", "", ...rows.flatMap((b, i) => [`${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${nm(Number(b.a))} и ${nm(Number(b.b))}`, `      ${stageName(Number(b.xp), !!b.love)}, 💗 ${fmt(Number(b.xp))}`])].join("\n"),
      kb: inline([[this.giftsBtn(), btn.cb("💞 Отношения", { a: "gfR" })]]), priv: true,
    };
  }

  // ---------- встречаться ----------

  private async ask(peer: number, u: number, t: number | null): Promise<View> {
    if (!t) throw new GameError("С кем? Ответьте на сообщение: «встречаться».");
    if (t === u) throw new GameError("С собой вы и так всегда вместе 😉");
    if (t < 0) throw new GameError("С сообществом романа не выйдет.");
    const busy = async (id: number) => (await this.db.chatMember(peer, id)).partner ?? await this.db.loveOf(peer, id);
    const [a, b] = await Promise.all([busy(u), busy(t)]);
    if (a === t) throw new GameError("Вы и так вместе 💞");
    if (a) throw new GameError("У вас уже есть пара. Сначала «расстаться» или «развод».");
    if (b) throw new GameError("Это сердце уже занято.");
    const p = { f: u, d: Math.floor(this.now() / 1000), o: t };
    return {
      text: `💘 ${await this.c.link(u)} предлагает ${await this.c.link(t, "dat")} встречаться.\n${await this.c.link(t)}, что скажете?`,
      kb: inline([[btn.cb("💘 Да!", { a: "gfY", ...p }, "positive"), btn.cb("🤝 Друзья", { a: "gfN", ...p })]]),
    };
  }

  private async part(peer: number, u: number): Promise<View> {
    if ((await this.db.chatMember(peer, u)).partner) throw new GameError("Вы в браке. Это уже «развод».");
    const r = await this.db.loveOff(peer, u);
    if (!r) throw new GameError("Вы ни с кем не встречаетесь.");
    return { text: `💔 ${await this.c.link(u)} и ${await this.c.link(Number(r.partner))} больше не встречаются. Дней вместе: ${Math.floor((this.now() - Date.parse(r.since)) / DAY)}.\nПодарки и привязанность остаются с вами.` };
  }
}
