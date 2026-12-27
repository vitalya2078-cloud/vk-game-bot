// Оформление текста ВК (format_data): название экрана и заголовки частей - жирным, советы и речь - курсивом.
// Правила одни на все экраны, сами тексты без разметки. Смещения - в знаках UTF-16, как длина строки в JS.

export interface Mark { type: "bold" | "italic"; offset: number; length: number }
export const RICH_MAX = 20;
/** Черта между разделами экрана. Строка под ней - заголовок раздела, как после пустой. */
export const RULE = "━━━━━━ ✦ ━━━━━━";
/** Разделы через черту, пустые пропускаем. */
export const ruled = (parts: string[][]): string => parts.filter((p) => p.length).map((p) => p.join("\n")).join(`\n${RULE}\n`);

const ICON = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|⚑)/u;
const LIST = /^(?:\s|[•▫▪◦✅☑⬜◻✔✖]|\d+[.)])/u;
/** Заголовок: коротко, со значком, без точки в конце. */
const title = (s: string, max: number) => s.length <= max && ICON.test(s) && !LIST.test(s) && !/[.,;]$/.test(s);

export function marks(text: string): Mark[] {
  const lines = text.split("\n"), out: Mark[] = [];
  // над названием бывает путь «📍 Вещи › Сумка»: он обычным, название - первая строка под ним
  const top = lines[0].startsWith("📍") ? lines.findIndex((s, i) => i > 0 && s.trim()) : 0;
  let at = 0;
  lines.forEach((s, i) => {
    const add = (type: Mark["type"], from = 0, to = s.trimEnd().length) => to > from && out.push({ type, offset: at + from, length: to - from });
    const next = lines[i + 1]?.trim(), alone = i === 0 || !lines[i - 1].trim() || lines[i - 1] === RULE;
    if (/^(?:💡|ℹ)/u.test(s)) add("italic");
    else if (/^\s*«/.test(s) && s.length > 25) add("italic", s.length - s.trimStart().length);
    // название экрана: первая строка, под ней что-то есть
    else if (i === top) lines.length > 1 && title(s, 60) && add("bold");
    else if (i < top || !next || next === RULE || !title(s, 40) || /^🔒|: .|[!?]$/u.test(s)) { /* обычная строка */ }
    // пункт с пояснением под ним
    else if (/^ {6}\S/.test(lines[i + 1])) add("bold");
    // заголовок части: отбит пустой строкой, а под ним не такая же строка списка
    else if (alone && (lines[i - 1] === RULE || s.endsWith(":") || !ICON.test(next) || /: | - |^❤/.test(next))) add("bold");
    at += s.length + 1;
  });
  // после ссылки на человека ВК считает знаки иначе, и жирный уезжает на чужие слова: выделяем только до неё
  const m = text.search(/\[(?:id|club|public|https?:)[^\]|]*\|/), end = m < 0 ? Infinity : m;
  return out.flatMap((x) => {
    const length = Math.min(x.length, end - x.offset), left = text.slice(x.offset, x.offset + Math.max(0, length)).trimEnd();
    return x.offset + x.length <= end ? [x] : /\p{L}/u.test(left) ? [{ ...x, length: left.length }] : [];
  }).slice(0, RICH_MAX);
}

/** Поле для messages.send и messages.edit; нечего выделять - пусто. */
export function rich(text: string): { format_data?: { version: number; items: Mark[] } } {
  const items = marks(text);
  return items.length ? { format_data: { version: 1, items } } : {};
}
