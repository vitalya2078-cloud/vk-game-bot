// Загадки для стены: составляет и решает код, поэтому ответ всегда верный и единственный. Лист без зависимостей от бота.
import { CROC_WORDS } from "./croc.ts";
import { WORDS } from "./words.ts";

export interface Puzzle { kind: "liar" | "row" | "scales" | "word"; text: string; answer: string }
/** Случайность от числа: одна и та же загадка при повторной попытке. */
export function dice(seed: number): () => number {
  let a = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T>(r: () => number, l: readonly T[]): T => l[Math.floor(r() * l.length)];
function mix<T>(r: () => number, l: readonly T[]): T[] {
  const a = [...l];
  for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; }
  return a;
}

// ---------- кто врёт ----------
const FOLK: [string, string][] = [["Борн", "Борна"], ["Гримс", "Гримса"], ["Кип", "Кипа"], ["Бран", "Брана"], ["Ждан", "Ждана"]];
const LOSS = ["Из кладовой пропал окорок.", "Со стола исчез последний кренделёк.", "Кто-то унёс из кузницы новый молот.", "Из погреба пропала банка варенья.", "С верёвки исчезли шерстяные носки.", "Кто-то съел начинку и оставил пирог пустым.", "С полки пропала самая красивая кружка.", "Кто-то забрал фонарь от ворот."];
/** who[i] сказал: «это X» (yes) или «X ни при чём». Вор врёт, остальные говорят правду. */
interface Say { x: number; yes: boolean }
const honest = (s: Say, thief: number) => (s.x === thief) === s.yes;
/** Кто может быть вором при таких словах. */
export const thieves = (l: Say[]): number[] => l.map((_, t) => t).filter((t) => l.every((s, i) => honest(s, t) === (i !== t)));
function liar(r: () => number): Puzzle {
  for (;;) {
    const n = int(r, 3, 4), who = mix(r, FOLK).slice(0, n);
    const say: Say[] = who.map((_, i) => ({ x: pick(r, who.map((_, k) => k).filter((k) => k !== i)), yes: r() < .4 })), t = thieves(say);
    if (t.length !== 1 || !say.some((s) => s.yes) || say.every((s) => s.yes)) continue;
    const no = who.map((_, c) => c).filter((c) => c !== t[0]).map((c) => {
      const bad = say.findIndex((s, i) => i !== c && !honest(s, c));
      return bad < 0 ? `Будь это ${who[c][0]}, вор сказал бы правду, а он врёт.` : `Будь это ${who[c][0]}, врал бы ещё и ${who[bad][0]}.`;
    });
    return {
      kind: "liar",
      text: [pick(r, LOSS), "", ...who.map((w, i) => `${w[0]}: «${say[i].yes ? `Это ${who[say[i].x][0]}` : `${who[say[i].x][0]} ни при чём`}».`), "", "Врёт только тот, кто взял. Остальные говорят правду. Кто это сделал?"].join("\n"),
      answer: `это ${who[t[0]][0]}. ${no.join(" ")}`,
    };
  }
}

// ---------- ряд чисел ----------
function row(r: () => number): Puzzle {
  const k = int(r, 0, 3), l: number[] = [];
  let why = "";
  if (k === 0) { const a = int(r, 2, 9), b = int(r, 1, 7), c = b + int(r, 1, 5); l.push(int(r, 2, 12)); for (let i = 0; i < 6; i++) l.push(l[i] + (i % 2 ? c : a + c)); why = `прибавляем по очереди ${a + c} и ${c}`; }
  if (k === 1) { const b = int(r, 1, 5); l.push(int(r, 1, 6)); for (let i = 0; i < 5; i++) l.push(l[i] * 2 + b); why = `каждое число удваиваем и прибавляем ${b}`; }
  if (k === 2) { const a = int(r, 1, 5); l.push(a, a + int(r, 1, 6)); for (let i = 0; i < 5; i++) l.push(l[i] + l[i + 1]); why = "каждое число равно сумме двух прошлых"; }
  if (k === 3) { const d = int(r, 1, 4), s = int(r, 2, 5); l.push(int(r, 1, 9)); for (let i = 0; i < 6; i++) l.push(l[i] + s + d * i); why = `прибавка растёт: сначала ${s}, потом каждый раз на ${d} больше`; }
  const last = l.pop()!;
  return { kind: "row", text: `${pick(r, ["Меняла Кип нашёл в старой книге ряд чисел. Последнее размыло дождём.", "На воротах склада кодовый замок. Кто-то записал числа и забыл последнее.", "Мирра рисовала на полях карты числа, а последнее закрыла чернильная клякса."])}\n\n${l.join(", ")}, ?\n\nКакое число следующее?`, answer: `${last}. ${why[0].toUpperCase()}${why.slice(1)}.` };
}

// ---------- весы ----------
const GEAR: [string, string, string][] = [["щит", "щита", "весит щит"], ["меч", "меча", "весит меч"], ["топор", "топора", "весит топор"], ["шлем", "шлема", "весит шлем"], ["молот", "молота", "весит молот"]];
function scales(r: () => number): Puzzle {
  const [a, b] = mix(r, GEAR), x = int(r, 2, 9);
  let y = int(r, 2, 9);
  if (y === x) y = x + 1;
  const n = (k: number, g: typeof a) => k === 1 ? g[0] : `${k} ${g[1]}`, both = (p: number, q: number) => `${n(p, a)} и ${n(q, b)}`, s = pick(r, [[2, 1, 1, 1], [1, 2, 1, 1], [3, 1, 1, 1], [2, 3, 1, 1], [3, 2, 1, 2], [2, 1, 1, 3]]);
  const w1 = s[0] * x + s[1] * y, w2 = s[2] * x + s[3] * y, cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  return {
    kind: "scales",
    text: `${pick(r, ["Бран взвешивает товар только парами: говорит, так веселее.", "У Брана в кузнице весы показывают вес, лишь когда на них лежит всё сразу.", "Гримс принимает железо на вес и опять перепутал все бирки."])}\n\n${cap(both(s[0], s[1]))} вместе: ${w1} кг.\n${cap(both(s[2], s[3]))} вместе: ${w2} кг.\n\nСколько ${a[2]} и сколько ${b[2]}?`,
    answer: `${a[0]} ${x} кг, ${b[0]} ${y} кг. Проверка: ${both(s[0], s[1])} дают ${w1}, ${both(s[2], s[3])} дают ${w2}.`,
  };
}

// ---------- перепутанные буквы ----------
const key = (w: string) => [...w.replace(/ё/g, "е")].sort().join("");
function word(r: () => number): Puzzle {
  const dict = WORDS.split(" ");
  const pool = mix(r, (Array.isArray(CROC_WORDS) ? CROC_WORDS as string[] : String(CROC_WORDS).split(" ")).filter((w) => /^[а-яё]{6,9}$/.test(w)));
  for (const w of pool) {
    const k = key(w), same = dict.filter((x) => x.length === w.length && key(x) === k && x.replace(/ё/g, "е") !== w.replace(/ё/g, "е"));
    if (same.length) continue; // складывается и другое слово: ответ был бы не один
    let t = w;
    for (let i = 0; i < 20 && (t === w || t[0] === w[0]); i++) t = mix(r, [...w]).join("");
    if (t === w) continue;
    return { kind: "word", text: `${pick(r, ["Ветер рассыпал буквы с вывески над лавкой Гримса.", "Ждан прибивал к воротам табличку и уронил коробку с буквами.", "Эль пролил чай на страницу, и буквы расползлись кто куда."])}\n\n${[...t.toUpperCase()].join(" ")}\n\nКакое слово тут было? Первая буква «${w[0].toUpperCase()}».`, answer: `${w}.` };
  }
  return row(r);
}

/** Загадка номер n: виды идут по очереди. */
export function puzzle(n: number): Puzzle {
  const r = dice(n * 7919 + 13);
  return [liar, row, scales, word][n % 4](r);
}
