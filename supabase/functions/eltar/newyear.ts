// «С наступающим» и «с новым годом» в беседе: Эль поздравляет в ответ и один раз дарит искры. С 31 декабря по 2 января.
// Герой не нужен. Поздравления подряд собираются в одно сообщение, чтобы в полночь не засыпать беседу.
import type { Store } from "./store.ts";
import { mskDay } from "./progress.ts";

export const NY = { gift: 100, join: 60_000, max: 12 };
const TAILS = [
  "Чай горячий, сугробы мягкие, враги в отпуске.", "Записал в летопись: год начался с добрых слов.", "Ёлка мигнула. Это она вам.",
  "Салат в холодильнике, вторая полка.", "Пусть всё загаданное найдёт ваш адрес.", "Мандарины делить поровну, я слежу.",
];

/** Год, с которым поздравляем; null - праздник не сейчас. */
export function nyYear(now: number): number | null {
  const [y, md] = [Number(mskDay(now).slice(0, 4)), mskDay(now).slice(5)];
  return md === "12-31" ? y + 1 : md === "01-01" || md === "01-02" ? y : null;
}

export function isWish(raw: string): boolean {
  const t = raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  if (!t || t.length > 250 || /наступающ\S* (?:дн|др |др$|выходн|рожд)/.test(t)) return false;
  return /(?:^|[^а-я])с (?:наступающ|наступивш|нг(?![а-я])|новым (?:\d{4}[- ]?(?:м |ым )?)?годом)/.test(t) || /happy new year/.test(t);
}

interface State { c: number; t: number; i: number; u: number[] }
interface Deps {
  store: Store; now: () => number; link: (u: number) => Promise<string>;
  post: (peer: number, text: string) => Promise<number | null>; edit: (peer: number, cmid: number, text: string) => Promise<unknown>;
}

export class NewYear {
  constructor(private d: Deps) {}

  private async text(s: State, now: number): Promise<string> {
    const n = await Promise.all(s.u.map((u) => this.d.link(u)));
    const who = n.length > 1 ? `${n.slice(0, -1).join(", ")} и ${n.at(-1)}` : n[0];
    return `🥂 ${mskDay(now).endsWith("12-31") ? "С наступающим" : "С Новым годом"}, ${who}!\n🎁 ${n.length > 1 ? "Каждому" : "Вам"} под ёлку: +${NY.gift} 🎇\n\n${TAILS[s.i % TAILS.length]}`;
  }

  /** true - поздравили и подарили; false - не повод или подарок уже был. */
  async hear(peer: number, u: number, raw: string): Promise<boolean> {
    const now = this.d.now(), year = nyYear(now);
    if (!year || u <= 0 || !isWish(raw)) return false;
    if (await this.d.store.use(peer, u, "нгподарок", 1, 0, `${year}-01-01`, now)) return false;
    await this.d.store.sparkAdd(peer, u, NY.gift);
    const key = `ng:${peer}`, was = JSON.parse((await this.d.store.kvGet(key)) || "null") as State | null;
    if (was && now - was.t < NY.join && was.u.length < NY.max) {
      const s = { ...was, u: [...was.u, u] };
      if (await this.d.edit(peer, s.c, await this.text(s, now)).then(() => true, (e) => (console.error("newyear", e), false))) {
        await this.d.store.kvSet(key, JSON.stringify(s));
        return true;
      }
    }
    const s: State = { c: 0, t: now, i: was ? was.i + 1 : Math.abs(peer) % TAILS.length, u: [u] };
    s.c = (await this.d.post(peer, await this.text(s, now))) ?? 0;
    if (s.c) await this.d.store.kvSet(key, JSON.stringify(s));
    return true;
  }
}
