// Поздравления с праздником в беседе: Эль отвечает и один раз за праздник дарит искры. Каждый год сам, герой не нужен.
// Поздравления подряд собираются в одно сообщение, чтобы в полночь не засыпать беседу.
import { easter, maslenitsa } from "./fest.ts";
import type { Store } from "./store.ts";
import { mskDay } from "./progress.ts";

export const NY = { gift: 100, join: 60_000, max: 12 };
const norm = (raw: string) => raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
const own = (re: string) => new RegExp(`(?:^|[^а-яa-z])(?:${re})`);

export interface Fest {
  id: string;
  /** идёт ли сегодня: «ММ-ДД» и год */
  on: (md: string, y: number, day: string) => boolean;
  /** чем поздравляют */
  re: RegExp;
  /** просто «с праздником» в этот день тоже про него */
  any?: boolean;
  e: string;
  hi: string;
  /** искр в подарок; 0 - только слова */
  gift: number;
  /** куда подарок: «Вам под ёлку» */
  to?: string;
  tails: string[];
}
const at = (...l: string[]) => (md: string) => l.includes(md);

export const FESTS: Fest[] = [
  { id: "ny", on: at("12-31", "01-01", "01-02"), re: /$^/, e: "🥂", hi: "С Новым годом", gift: NY.gift, to: "под ёлку", tails: [
    "Чай горячий, сугробы мягкие, враги в отпуске.", "Записал в летопись: год начался с добрых слов.", "Ёлка мигнула. Это она вам.",
    "Салат в холодильнике, вторая полка.", "Пусть всё загаданное найдёт ваш адрес.", "Мандарины делить поровну, я слежу.",
  ] },
  { id: "xmas", on: at("12-25", "01-06", "01-07"), re: own("с (?:наступающ\\S* |светл\\S* )?рождеств|христос (?:рождает|родил)|merry christmas"), any: true, e: "🌟", hi: "С Рождеством", gift: 100, to: "под ёлку", tails: [
    "Пусть в доме будет тепло, а в окне свет.", "Звезда над городом сегодня ярче обычного.", "Кто пришёл с колядками, тому пирог.",
  ] },
  { id: "oldny", on: at("01-13", "01-14"), re: own("со? стар\\S* новым годом|с новым старым годом|со стар\\S* нг(?![а-я])"), e: "🕰", hi: "Со старым Новым годом", gift: 50, tails: [
    "Год уже начался, но кто мешает начать его ещё раз?", "Ёлку можно не убирать до весны, я никому не скажу.",
  ] },
  { id: "love", on: at("02-14"), re: own("с дн[еe]м (?:всех )?(?:влюбленн|(?:святого )?валентин)|с 14 февраля|с валентин"), any: true, e: "💘", hi: "С днём всех влюблённых", gift: 50, tails: [
    "Валентинку писать никогда не поздно. Ну, до полуночи.", "Если сердце свободно, займите его пирогом.", "Любите друг друга. И Летописца немножко.",
  ] },
  { id: "feb23", on: at("02-23"), re: own("с 23 ?(?:-?[а-я]{1,2} )?феврал|с двадцать третьим|с 23[!.]*$|с дн[еe]м (?:защитник|советской армии)"), any: true, e: "🎖", hi: "С 23 февраля", gift: 50, tails: [
    "Носки выданы, пена для бритья на подходе.", "Мечи в ножны, сегодня отдыхаем.", "Спасибо всем, кто бережёт других.",
  ] },
  { id: "mar8", on: at("03-08"), re: own("с 8 ?(?:-?[а-я]{1,2} )?март|с восьмым|с 8[!.]*$|с (?:международным )?женским дн[еe]м"), any: true, e: "🌷", hi: "С 8 Марта", gift: 50, tails: [
    "Тюльпаны в вазе, посуда подождёт.", "Весна пришла. Кажется, за вами.", "Сегодня спорить с дамами запрещено летописью.",
  ] },
  { id: "masl", on: (_, y, day) => maslenitsa(y)[0] <= day && day <= maslenitsa(y)[1], re: own("с (?:широкой )?маслен(?:иц|ой)|с прощеным"), e: "🥞", hi: "С Масленицей", gift: 50, to: "к блинам", tails: [
    "Первый блин комом, зато второй с вареньем.", "Зиму проводили. Она обещала вернуться.", "Сметана справа, мёд слева, не перепутайте.",
  ] },
  { id: "apr1", on: at("04-01"), re: own("с 1 ?(?:-?[а-я]{1,2} )?апрел|с первым апрел|с дн[еe]м (?:смеха|дурак)"), e: "🤡", hi: "С днём смеха", gift: 50, tails: [
    "Искры настоящие. Честное летописное.", "У вас вся спина белая. Проверьте, я подожду.", "Сегодня я бы на вашем месте никому не верил. Даже мне.",
  ] },
  { id: "pasha", on: (_, y, day) => day === easter(y), re: own("христос вос?крес|со? (?:светл\\S* )?(?:праздником )?пасх|со? светл\\S* (?:христовым )?воскресен"), any: true, e: "🥚", hi: "Со светлой Пасхой", gift: 100, to: "в корзинку", tails: [
    "Кулич на столе, самое крепкое яйцо ещё не найдено.", "Пусть в доме будет светло и мирно.",
  ] },
  { id: "may9", on: at("05-09"), re: own("с (?:великим )?(?:дн[еe]м|праздником) (?:великой )?победы|с 9 ?(?:-?[а-я]{1,2} )?ма[яе]|с великой победой"), any: true, e: "🕯", hi: "С Днём Победы", gift: 0, tails: [
    "Помним всех, кто не вернулся. Спасибо тем, кто дошёл.",
  ] },
  { id: "sep1", on: at("09-01"), re: own("с 1 ?(?:-?[а-я]{1,2} )?сентябр|с первым сентябр|с дн[еe]м знаний"), any: true, e: "🔔", hi: "С Днём знаний", gift: 50, to: "в портфель", tails: [
    "Звонок прозвенел, можно делать вид, что слушаем.", "Ручка пишет, дневник пока чистый. Берегите этот миг.",
  ] },
  { id: "hal", on: at("10-31", "11-01"), re: own("с (?:наступающим )?х[еэ]л+о?у[иэ]н|сладость или|гадость или сладость|happy halloween|trick or treat"), any: true, e: "🎃", hi: "С Хэллоуином", gift: 100, to: "в корзинку", tails: [
    "Сладость выдана, гадость отменяется.", "Тыква на окне подмигнула. Не отвечайте ей.", "Призраки просили не шуметь после полуночи.", "Костюм страшный, хвалю. Ах, это не костюм?",
  ] },
];

/** Год, с которым поздравляем; null - праздник не сейчас. */
export function nyYear(now: number): number | null {
  const [y, md] = [Number(mskDay(now).slice(0, 4)), mskDay(now).slice(5)];
  return md === "12-31" ? y + 1 : md === "01-01" || md === "01-02" ? y : null;
}

export function isWish(raw: string): boolean {
  const t = norm(raw);
  if (!t || t.length > 250 || /наступающ\S* (?:дн|др |др$|выходн|рожд)/.test(t)) return false;
  return /(?:^|[^а-я])с (?:наступающ|наступивш|нг(?![а-я])|новым (?:\d{4}[- ]?(?:м |ым )?)?годом)/.test(t) || /happy new year/.test(t);
}

/** С каким праздником поздравляют прямо сейчас; null - не повод. */
export function festOf(raw: string, now: number): Fest | null {
  const t = norm(raw), day = mskDay(now), y = Number(day.slice(0, 4)), l = FESTS.filter((f) => f.on(day.slice(5), y, day));
  if (!l.length || !t || t.length > 250) return null;
  const hit = l.find((f) => (f.id === "ny" ? isWish(raw) : f.re.test(t)));
  if (hit) return hit;
  // «с праздником» без имени; день рождения сюда не относится
  return /(?:^|[^а-я])с (?:наступающим |светлым |великим )?праздни(?:ком|чком)/.test(t) && !/рождени|(?:^|[^а-я])др(?![а-я])|юбиле|свадьб/.test(t) ? l.find((f) => f.any) ?? null : null;
}

interface State { c: number; t: number; i: number; u: number[] }
interface Deps {
  store: Store; now: () => number; link: (u: number) => Promise<string>;
  post: (peer: number, text: string) => Promise<number | null>; edit: (peer: number, cmid: number, text: string) => Promise<unknown>;
}

export class NewYear {
  constructor(private d: Deps) {}

  private async text(f: Fest, s: State, now: number): Promise<string> {
    const n = await Promise.all(s.u.map((u) => this.d.link(u)));
    const who = n.length > 1 ? `${n.slice(0, -1).join(", ")} и ${n.at(-1)}` : n[0];
    const hi = f.id === "ny" && mskDay(now).endsWith("12-31") ? "С наступающим" : f.hi;
    return `${f.e} ${hi}, ${who}!\n${f.gift ? `🎁 ${n.length > 1 ? "Каждому" : "Вам"}${f.to ? ` ${f.to}` : ""}: +${f.gift} 🎇\n` : ""}\n${f.tails[s.i % f.tails.length]}`;
  }

  /** true - поздравили и подарили; false - не повод или подарок уже был. */
  async hear(peer: number, u: number, raw: string): Promise<boolean> {
    const now = this.d.now(), f = u > 0 ? festOf(raw, now) : null;
    if (!f) return false;
    // раз за праздник: у Нового года и Рождества ключ с годом, на который они приходятся
    const ny = f.id === "ny", year = ny ? nyYear(now)! : Number(mskDay(now).slice(0, 4));
    const mark = f.id === "xmas" && mskDay(now).endsWith("12-25") ? "xmas25" : f.id;
    if (await this.d.store.use(peer, u, ny ? "нгподарок" : `праздник:${mark}`, 1, 0, `${year}-01-01`, now)) return false;
    if (f.gift) await this.d.store.sparkAdd(peer, u, f.gift);
    const key = `${ny ? "ng" : f.id}:${peer}`, was = JSON.parse((await this.d.store.kvGet(key)) || "null") as State | null;
    if (was && now - was.t < NY.join && was.u.length < NY.max) {
      const s = { ...was, u: [...was.u, u] };
      if (await this.d.edit(peer, s.c, await this.text(f, s, now)).then(() => true, (e) => (console.error("newyear", e), false))) {
        await this.d.store.kvSet(key, JSON.stringify(s));
        return true;
      }
    }
    const s: State = { c: 0, t: now, i: was ? was.i + 1 : Math.abs(peer) % f.tails.length, u: [u] };
    s.c = (await this.d.post(peer, await this.text(f, s, now))) ?? 0;
    if (s.c) await this.d.store.kvSet(key, JSON.stringify(s));
    return true;
  }
}
