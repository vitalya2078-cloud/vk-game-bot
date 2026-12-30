// Паб и пруд: каждому своя кружка раз в час и своя уточка раз в два часа. Счёт у каждой беседы свой, герой не нужен.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { type Ask, MEDALS, type Pack } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload } from "./vk.ts";

export const PUB = { beerMin: 60, duckMin: 120, keg: 50 };
type Kind = "beer" | "duck";

/** Кружки считаем в десятых долях литра: дробей в базе нет. */
const MUG = [
  "🍺 {а} сдувает пену и пьёт за здоровье беседы: {л}.", "🍺 {а} садится у камина с кружкой: {л}.", "🍺 Трактирщик молча двигает кружку, {а} молча кивает: {л}.",
  "🍺 {а} берёт кружку и воблу. Вобла подозрительно смотрит. Выпито {л}.", "🍺 {а} рассказывает байку и между делом осушает {л}.", "🍺 «За тех, кто в чате!» {а}: {л}.",
  "🍺 {а} пробует тёмное, светлое и то, что без вывески: {л}.", "🍺 {а} спорит с бочкой, кто кого. Пока счёт {л}.", "🍺 Менестрель фальшивит, но с кружкой терпимо. {а}: {л}.",
];
const KEG = ["🛢 Хозяин паба сегодня добрый и выкатывает бочонок! {а}: сразу {л}.", "🛢 {а} угадывает вес тролля на ярмарке. Приз: бочонок, {л}."];
const SPILL = ["💦 Кот запрыгивает на стол, и кружка летит на пол. {а} остаётся с воблой.", "💦 {а} чокается слишком душевно. Всё на скатерти, ни глотка.", "💦 Кружка с дыркой! {а} мрачно смотрит на сапоги."];

/** k - ключ в базе, менять нельзя; w - как часто встречается. */
export const DUCKS: { k: string; e: string; n: string; w: number; t: string }[] = [
  { k: "gray", e: "🦆", n: "Кряква", w: 30, t: "крякает и требует хлеба" },
  { k: "rub", e: "🛁", n: "Резиновая", w: 22, t: "пищит, если нажать" },
  { k: "baby", e: "🐥", n: "Утёнок", w: 18, t: "идёт следом и считает вас мамой" },
  { k: "chef", e: "🍞", n: "Хлебная", w: 10, t: "съела весь батон и просит второй" },
  { k: "pir", e: "🏴‍☠️", n: "Пиратская", w: 7, t: "с повязкой на глазу и картой пруда" },
  { k: "kni", e: "🛡", n: "Рыцарская", w: 5, t: "в шлеме из напёрстка" },
  { k: "mag", e: "🔮", n: "Чародейская", w: 4, t: "превратила лягушку в другую лягушку" },
  { k: "gho", e: "👻", n: "Призрачная", w: 2.5, t: "крякает из прошлого века" },
  { k: "gold", e: "👑", n: "Золотая", w: 1.5, t: "одна такая на весь пруд" },
];

export const litres = (n: number) => `${fmt(Math.floor(n / 10))}${n % 10 ? `,${n % 10}` : ""} л`;
const ducks = (n: number) => `${fmt(n)} ${plural(n, "уточка", "уточки", "уточек")}`;
const left = (sec: number) => {
  const m = Math.max(1, Math.ceil(sec / 60)), h = Math.floor(m / 60);
  return h ? `${h} ч${m % 60 ? ` ${m % 60} мин` : ""}` : `${m} мин`;
};

export class Pub implements Pack {
  readonly id = "pub";
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    if (/^(?:топ (?:пива|по пиву|пивных|любителей пива)|пиво топ|паб|топ паба)$/.test(x.t)) return this.top(x.peer, x.u, "beer");
    if (/^(?:топ (?:уточек|уток|утят)|(?:уточки|утки) топ)$/.test(x.t)) return this.top(x.peer, x.u, "duck");
    if (/^(?:мое пиво|пиво стата|сколько (?:я )?выпито?|сколько я выпила?)$/.test(x.t)) return this.mine(x.peer, x.u);
    // «пиво» ответом - это РП: угостить человека
    if (!x.to && /^(?:пиво|пивко|пивас|пивасик|по пиву|по пивку|выпить пива|пить пиво|выпить пиво|хлопнуть пива|кружка пива|кружку пива)$/.test(x.t)) return this.beer(x.peer, x.u);
    if (/^(?:уточки|утки|мои (?:уточки|утки)|пруд)$/.test(x.t)) return this.pond(x.peer, x.u);
    if (!x.to && /^(?:уточка|утка|кря|кря кря|поймать (?:уточку|утку)|найти (?:уточку|утку)|(?:по)?кормить (?:уток|уточек|утку|уточку))$/.test(x.t)) return this.duck(x.peer, x.u);
    return null;
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    switch (p.k) {
      case "beer": return { ...(await this.beer(peer, u, true)), fresh: true };
      case "duck": return { ...(await this.duck(peer, u, true)), fresh: true };
      case "tb": return { ...(await this.top(peer, u, "beer")), fresh: true };
      default: return { ...(await this.top(peer, u, "duck")), fresh: true };
    }
  }

  private b = (label: string, k: string, green = false) => btn.cb(label, { a: "pk", m: this.id, k }, green ? "positive" : "secondary");
  private one = (l: string[]) => l[Math.floor(this.rng() * l.length)];

  private async beer(peer: number, u: number, tap = false): Promise<View> {
    const luck = this.rng(), n = luck < 0.06 ? PUB.keg : luck < 0.13 ? 0 : 3 + Math.floor(this.rng() * 18);
    const r = await this.st.funGo(peer, u, "beer", n, null, PUB.beerMin, this.now());
    if (r.wait) return this.later(`🍺 Вы свою уже выпили. Вам следующая через ${left(r.wait)}.`, tap);
    const t = await this.st.funTop(peer, u, "beer", 1), text = this.one(n === PUB.keg ? KEG : n ? MUG : SPILL).replace("{а}", await this.c.link(u)).replace("{л}", litres(n));
    return {
      text: [text, "", `📊 Всего в этой беседе: ${litres(r.n)}${t.place ? `, место ${t.place}` : ""}`, "⏳ Вам следующая через час, остальные могут пить сейчас"].join("\n"),
      open: true,
      kb: inline([[this.b("🍻 И мне!", "beer", true), this.b("🏆 Топ", "tb")]]),
    };
  }

  private async duck(peer: number, u: number, tap = false): Promise<View> {
    let w = this.rng() * DUCKS.reduce((a, d) => a + d.w, 0);
    const d = DUCKS.find((x) => (w -= x.w) < 0) ?? DUCKS[0], n = d.w >= 18 ? 1 + Math.floor(this.rng() * 3) : 1;
    const r = await this.st.funGo(peer, u, "duck", n, d.k, PUB.duckMin, this.now());
    if (r.wait) return this.later(`🦆 Вы уже кормили уток. Вам снова через ${left(r.wait)}.`, tap);
    const kinds = DUCKS.filter((q) => r.x[q.k]).length, isNew = r.x[d.k] === n;
    return {
      text: [
        `${d.e} ${await this.c.link(u)} бросает хлеб в пруд, и приплывает ${n > 1 ? `стайка: ${n}` : "гостья"}.`, "", `${d.n}: ${d.t}.${isNew ? " Новый вид!" : ""}`, "",
        `📊 У вас ${ducks(r.n)}, видов ${kinds} из ${DUCKS.length}`, "⏳ Вам к пруду через 2 часа, остальные могут идти сейчас",
      ].join("\n"),
      open: true,
      kb: inline([[this.b("🦆 И мне!", "duck", true), this.b("🏆 Топ", "td")]]),
    };
  }

  private later(text: string, tap: boolean): View {
    if (tap) throw new GameError(text);
    return { text, note: true };
  }

  private async mine(peer: number, u: number): Promise<View> {
    const t = await this.st.funTop(peer, u, "beer", 1);
    if (!t.at) return { text: "🍺 Ваша кружка пока сухая. Напишите «пиво».", note: true };
    return { text: [`🍺 ${await this.c.link(u)}: выпито ${litres(t.n)}`, ...(t.best ? [`🥇 Больше всего за раз: ${litres(t.best)}`] : []), ...(t.place ? [`📍 Место в беседе: ${t.place} из ${t.people}`] : [])].join("\n") };
  }

  private async pond(peer: number, u: number): Promise<View> {
    const t = await this.st.funTop(peer, u, "duck", 1), rest = t.at ? PUB.duckMin * 60 - (this.now() - Date.parse(t.at)) / 1000 : 0, got = DUCKS.filter((d) => t.x[d.k]);
    return {
      text: [
        `🦆 Пруд: ${await this.c.link(u)}`, "",
        ...(got.length ? [...got.map((d) => `${d.e} ${d.n}: ${fmt(t.x[d.k])}`), "", `📊 Всего ${ducks(t.n)}, видов ${got.length} из ${DUCKS.length}`, ...(t.place ? [`📍 Место в беседе: ${t.place} из ${t.people}`] : [])] : ["Пока пусто. Напишите «уточка», и кто-нибудь приплывёт на хлеб."]),
        ...(rest > 0 ? ["", `⏳ К пруду через ${left(rest)}`] : got.length ? ["", "Пора к пруду: «уточка»"] : []),
      ].join("\n"),
      kb: inline([[...(rest > 0 ? [] : [this.b("🍞 К пруду", "duck", true)]), this.b("🏆 Топ", "td")]]),
    };
  }

  private async top(peer: number, u: number, k: Kind): Promise<View> {
    const t = await this.st.funTop(peer, u, k, 10), beer = k === "beer", say = beer ? litres : ducks;
    // кто скрыт из топов, видит хотя бы свой счёт, чтобы не казалось, что кружка пропала
    const own = !t.place && t.n > 0 ? [`👤 У вас: ${say(t.n)}`] : [];
    if (!t.list.length) return { text: [beer ? "🍺 В топе паба пока никого. Первая кружка: «пиво»" : "🦆 В топе пруда пока никого. Первая гостья: «уточка»", ...own].join("\n") };
    const n = await this.c.names(t.list.map((x) => x.u));
    return {
      text: [
        beer ? "🍺 ПАБ БЕСЕДЫ" : "🦆 ПРУД БЕСЕДЫ", "", ...t.list.map((x, i) => `${MEDALS(i)} [id${x.u}|${n.get(x.u)}]: ${say(x.n)}`), "",
        `📊 Вместе: ${say(t.all)}`, ...own, ...(t.place && t.place > 10 ? [`📍 Вы на месте ${t.place}`] : []),
      ].join("\n"),
      open: true,
      kb: inline([[beer ? this.b("🍺 Кружку!", "beer", true) : this.b("🍞 К пруду", "duck", true)]]),
    };
  }
}
