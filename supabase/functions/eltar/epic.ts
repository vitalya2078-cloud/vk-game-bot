// Сага «Сорок три фонаря»: большая история с памятью. Правила здесь, тексты в epic1.ts и epic2.ts.
// Работает без героя: место в истории лежит в личных записях (таблица me).

import { EPIC1 } from "./epic1.ts";
import { EPIC2 } from "./epic2.ts";
import { GameError } from "./engine.ts";

/** t - текст; if - добавка, если условие верно; o - ответы [подпись, куда, что меняется, когда виден].
 * go - развилка: при ответах срабатывает на входе, без ответов - по кнопке «Дальше». end - название концовки.
 * Условие: слова через пробел, все сразу: «key !left r>=2». Перемена: «key» взять, «-key» убрать, «r+1» отношение. */
export interface Page { t: string; if?: [string, string][]; o?: [string, string, string?, string?][]; go?: [string, string][]; end?: string }
export interface EpicSave { at: string; f: string[]; v: Record<string, number> }
export interface EpicState extends EpicSave { seen: string[]; ends: string[]; sv: Record<string, EpicSave>; q?: 1 }

export const EPIC: Record<string, Page> = { ...EPIC1, ...EPIC2 };
export const EPIC_NAME = "Сорок три фонаря";
export const EPIC_START = "1s";
export const EPIC_CH = ["Дом с зажжённой лампой", "Та сторона", "Город без имён", "Последний день", "День Имени"];
/** Когда открываются главы: первые две сразу, дальше раз в четыре дня в полдень по Москве. */
export const EPIC_OPEN = [0, 0, Date.UTC(2026, 11, 27, 9), Date.UTC(2026, 11, 31, 9), Date.UTC(2027, 0, 4, 9)];
export const chOf = (id: string): number => Number(id[0]);
export const epicOpen = (now: number): number => EPIC_OPEN.filter((x) => now >= x).length;
/** Концовки по порядку и подсказка к тем, что ещё не найдены. */
export const EPIC_ENDS: [string, string][] = [
  ["День Имени", "вспомните то, чего не помнит река, и не один на один с ней"], ["Один голос", "верное слово, но рядом никого"], ["Поровну", "нужен весь город"],
  ["Двое на переправе", "пусть вас будет кому звать"], ["Сорок четвёртый фонарь", "верните долг сами"], ["Последняя подпись", "старику есть что исправить"],
  ["Город на холме", "порвите бумагу, но сначала предупредите"], ["Большая вода", "порвите бумагу, никого не предупредив"], ["Тихий договор", "сделайте как всегда"],
  ["Двадцать первый год", "суп каждый день свежий"], ["Чистый лист", "отпустите"],
];

export function epicTest(s: EpicSave, cond?: string): boolean {
  return (cond ?? "").split(" ").filter(Boolean).every((c) => {
    const m = c.match(/^([a-z])(>=|<|=)(-?\d+)$/);
    if (m) { const v = s.v[m[1]] ?? 0, n = Number(m[3]); return m[2] === ">=" ? v >= n : m[2] === "<" ? v < n : v === n; }
    return c[0] === "!" ? !s.f.includes(c.slice(1)) : s.f.includes(c);
  });
}
const WHO: Record<string, string> = { r: "Рута", a: "Аким", m: "Марек" };
/** Применить перемены; вернуть, кто что запомнил. */
export function epicApply(s: EpicSave, eff?: string): string[] {
  const out: string[] = [];
  for (const c of (eff ?? "").split(" ").filter(Boolean)) {
    const m = c.match(/^([a-z])([+-])(\d+)$/);
    if (m) {
      s.v[m[1]] = (s.v[m[1]] ?? 0) + Number(m[2] + m[3]);
      if (WHO[m[1]]) out.push(`${m[2] === "+" ? "💛" : "🌫"} ${WHO[m[1]]} это запомнит.`);
    } else if (c[0] === "-") s.f = s.f.filter((x) => x !== c.slice(1));
    else if (!s.f.includes(c)) s.f.push(c);
  }
  return out;
}
export const NEXT = 99;
/** Видимые ответы: номер в тексте и подпись. */
export function epicOptions(s: EpicSave): [number, string][] {
  const p = EPIC[s.at];
  if (!p.o) return p.go ? [[NEXT, "▶ Дальше"]] : [];
  return p.o.flatMap((o, i) => (epicTest(s, o[3]) ? [[i, o[0]] as [number, string]] : []));
}
export const epicText = (s: EpicSave): string => { const p = EPIC[s.at]; return [p.t, ...(p.if ?? []).filter((x) => epicTest(s, x[0])).map((x) => x[1])].join("\n\n"); };
export const epicNew = (old?: EpicState): EpicState => ({ at: EPIC_START, f: [], v: {}, seen: old?.seen.length ? old.seen : [EPIC_START], ends: old?.ends ?? [], sv: old?.sv ?? {}, ...(old?.q ? { q: 1 } : {}) });

/** Ответ со страницы from: старая кнопка сюжет не перепрыгнет. Первая находка концовки - fresh. */
export function epicGo(s: EpicState, from: string, i: number, now: number): { notes: string[]; end?: string; fresh?: boolean } {
  const p = EPIC[from];
  if (s.at !== from || !p) throw new GameError("Эта страница уже перевёрнута.");
  if (chOf(from) > epicOpen(now)) throw new GameError("Эта глава ещё не вышла.");
  if (!epicOptions(s).some((o) => o[0] === i)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  const o = p.o?.[i], notes = epicApply(s, o?.[2]);
  let to = o ? o[1] : p.go!.find((g) => epicTest(s, g[0]))![1];
  const skip = EPIC[to].o && EPIC[to].go?.find((g) => epicTest(s, g[0]));
  if (skip) to = skip[1];
  s.at = to;
  if (!s.seen.includes(to)) s.seen.push(to);
  if (chOf(to) !== chOf(from)) s.sv[chOf(to)] = { at: to, f: [...s.f], v: { ...s.v } };
  const end = EPIC[to].end, fresh = !!end && !s.ends.includes(end);
  if (fresh) s.ends.push(end!);
  return { notes, end, fresh };
}
/** Вернуться к началу главы с теми решениями, что были тогда. */
export function epicBack(s: EpicState, ch: number): void {
  const x = s.sv[ch];
  if (ch !== 1 && !x) throw new GameError("До этой главы вы ещё не дошли.");
  Object.assign(s, ch === 1 ? { at: EPIC_START, f: [], v: {} } : { at: x.at, f: [...x.f], v: { ...x.v } });
}
