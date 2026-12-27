// Как звать человека в беседе: прозвище, если он его взял, иначе имя из ВК. Здесь же склонение прозвищ.
import { AsyncLocalStorage } from "node:async_hooks";
import { SWEAR_RE } from "./meta.ts";

export type Case = "nom" | "gen" | "dat" | "acc" | "ins" | "abl";
const here = new AsyncLocalStorage<number>();
/** Всё, что бот пишет внутри fn, относится к этой беседе: в ней свои прозвища. */
export const within = <T>(peer: number, fn: () => Promise<T>): Promise<T> => here.run(peer, fn);
export const place = (): number | undefined => here.getStore();

const I: Record<Case, number> = { nom: 0, gen: 1, dat: 2, acc: 3, ins: 4, abl: 5 };
// род.|дат.|вин.|твор.|предл.
const pick = (stem: string, ends: string, c: Case) => stem + ends.split("|")[I[c] - 1];
/** Мягкий знак в конце: мужские слова, остальные женские («Тень», «Сталь»). */
const MASC = /(?:тель|арь|ырь|корол|звер|княз|рыцар|богатыр|медвед|голуб|гус|лос|ол|кон|огон|ден|лебед|якор|дожд|вожд|гвозд|ноготь|локоть|календар)ь?$/i;
const SIB = /[гкхжшчщ]$/i;

const NOUN_Y = /(?:герой|ковбой|изгой|бой|покой|зной|рой|строй|вой|гений|арсений|сценарий)$/i;
const adjective = (w: string): boolean => !NOUN_Y.test(w) && (/(?:ый|ой|ая|яя|ое|ее)$/i.test(w) && w.length > 4 || /[гкхжшчщн]ий$/i.test(w) && w.length > 4);
function adj(w: string, c: Case): string {
  const s = w.slice(0, -2), e = w.slice(-2).toLowerCase(), soft = e === "яя" || e === "ее" || (e === "ий" && !/[гкх]$/i.test(s));
  if (e === "ая" || e === "яя") return pick(s, soft ? "ей|ей|юю|ей|ей" : /[жшчщ]$/i.test(s) ? "ей|ей|ую|ей|ей" : "ой|ой|ую|ой|ой", c);
  const x = soft ? "его|ему|его|им|ем" : SIB.test(s) ? "ого|ому|ого|им|ом" : "ого|ому|ого|ым|ом";
  return (e === "ое" || e === "ее") && c === "acc" ? w : pick(s, x, c);
}
function noun(w: string, c: Case): string {
  const l = w.toLowerCase(), s = w.slice(0, -1);
  if (/ия$/.test(l)) return pick(s, "и|и|ю|ей|и", c);
  if (/я$/.test(l)) return pick(s, "и|е|ю|ей|е", c);
  if (/а$/.test(l)) return pick(s, `${/[гкхжшчщ]$/i.test(s) ? "и" : "ы"}|е|у|${/[жшчщц]$/i.test(s) ? "ей" : "ой"}|е`, c);
  if (/ий$/.test(l)) return pick(s, "я|ю|я|ем|и", c);
  if (/й$/.test(l)) return pick(s, "я|ю|я|ем|е", c);
  if (/ь$/.test(l)) return MASC.test(l) ? pick(/(?:огонь|день)$/.test(l) ? w.slice(0, -3) + w.at(-2) : s, "я|ю|я|ем|е", c) : pick(s, "и|и|ь|ью|и", c);
  if (!/[бвгджзклмнпрстфхцчшщ]$/.test(l)) return w; // Скайло, Киви, Кенгуру
  // беглая гласная: Боец → Бойца, Волчок → Волчка, Лев → Льва
  let t = w;
  if (l === "лев") t = `${w.slice(0, 1)}ьв`;
  else if (/[аеиоуы]ец$/.test(l)) t = `${w.slice(0, -2)}йц`;
  else if (/лец$/.test(l) && l.length > 4) t = `${w.slice(0, -2)}ьц`;
  else if (/(?:[нрвд]ец)$/.test(l) && l.length > 4 && !/знец$/.test(l)) t = `${w.slice(0, -2)}ц`;
  else if (/[чшж]ок$/.test(l)) t = `${w.slice(0, -2)}к`;
  return pick(t, `а|у|а|${/[жшчщ]$/i.test(t) ? "ем" : "ом"}|е`, c);
}
/** Прозвище в нужном падеже. Склоняем прилагательные впереди и первое существительное: «Тёмный Лорд», «Повелитель тьмы». Латиницу, цифры и значки не трогаем. */
export function decline(nick: string, c: Case): string {
  if (c === "nom") return nick;
  let done = false;
  return nick.split(" ").map((w) => {
    if (done) return w;
    if (!/^[А-Яа-яЁё]{3,}$/.test(w)) { if (/[\p{L}\p{N}]/u.test(w)) done = true; return w; }
    if (w === w.toUpperCase()) { done = true; return w; } // ТЬМА, ДПС
    if (adjective(w)) return adj(w, c);
    done = true;
    return noun(w, c);
  }).join(" ");
}
/** Можно ли звать так при всех: есть буквы, а грубое слово - только там, где мат не запрещён. */
export const callable = (n: string | undefined, strict = true): n is string => !!n && /[\p{L}\p{N}]/u.test(n) && !(strict && SWEAR_RE.test(n));

/** Прозвища бесед: читаем раз в минуту, после смены - сразу. */
export class CallNames {
  private m = new Map<number, { at: number; l: Promise<Map<number, string>> }>();
  constructor(private load: (peer: number) => Promise<{ id: number; nick: string; m?: boolean }[]>) {}
  forget(peer: number): void { this.m.delete(peer); }
  of(peer: number): Promise<Map<number, string>> {
    const x = this.m.get(peer);
    if (x && Date.now() - x.at < 60_000) return x.l;
    if (this.m.size > 200) this.m.clear();
    const l = this.load(peer).then((r) => new Map(r.filter((y) => callable(y.nick, y.m !== false)).map((y) => [Number(y.id), y.nick]))).catch((e) => {
      console.error("nicks", e);
      this.m.delete(peer);
      return new Map<number, string>();
    });
    this.m.set(peer, { at: Date.now(), l });
    return l;
  }
}
