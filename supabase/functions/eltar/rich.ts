// Оформление текста ВК (format_data): название экрана и заголовки частей - жирным, советы и речь - курсивом.
// Правила одни на все экраны, сами тексты без разметки. Смещения - в знаках UTF-16, как длина строки в JS.

export interface Mark { type: "bold" | "italic" | "url"; offset: number; length: number; url?: string }
/** Больше выделений в одном сообщении не ставим (40 ВК принял проверкой 30.12.2026). */
export const RICH_MAX = 40;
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
  return out.slice(0, RICH_MAX);
}

const MARKUP = /\[((?:id|club|public)\d+|https?:\/\/[^\]|\s]+)\|([^\]\n]+)\]/g;
const URL_RE = /(?<![\p{L}\p{N}@./])(?:https?:\/\/[^\s«»]+|(?:vk\.(?:ru|com|me|cc)|eltar\.gitverse\.site)(?:\/[^\s«»]*)?)/gu;

/**
 * Оформление сообщения: заменяет message и добавляет format_data.
 * Ссылки «[id5|Аня]» уходят полем оформления, а в тексте остаётся одно имя: рядом с разметкой ВК считает знаки
 * по-своему, и жирный уезжал на чужие слова. Любая ссылка - жирным. titles = false - выделяем только ссылки.
 */
export function rich(text: string, titles = true): { message?: string; format_data?: { version: number; items: Mark[] } } {
  const urls: Mark[] = [];
  let shown = "", from = 0;
  for (const m of text.matchAll(MARKUP)) {
    shown += text.slice(from, m.index);
    urls.push({ type: "url", offset: shown.length, length: m[2].length, url: m[1].startsWith("http") ? m[1] : `https://vk.ru/${m[1]}` });
    shown += m[2];
    from = m.index! + m[0].length;
  }
  shown += text.slice(from);
  // ссылок больше, чем влезает: пусть остаются разметкой ВК, работать они важнее, чем быть жирными
  if (urls.length > RICH_MAX) return {};
  const heads = titles ? marks(shown) : [], bold: Mark[] = [];
  const inside = (o: number, l: number) => heads.some((h) => h.type === "bold" && h.offset <= o && o + l <= h.offset + h.length);
  for (const u of urls) if (!inside(u.offset, u.length)) bold.push({ type: "bold", offset: u.offset, length: u.length });
  for (const m of shown.matchAll(URL_RE)) {
    const length = m[0].replace(/[.,;:!?)]+$/, "").length;
    if (!inside(m.index!, length) && !urls.some((u) => u.offset <= m.index! && m.index! < u.offset + u.length)) bold.push({ type: "bold", offset: m.index!, length });
  }
  // место кончается - сначала уступают заголовки, потом жирный у ссылок; сами ссылки остаются всегда
  const items = [...urls, ...bold, ...heads].slice(0, RICH_MAX).sort((a, b) => a.offset - b.offset);
  return items.length ? { ...(urls.length ? { message: shown } : {}), format_data: { version: 1, items } } : {};
}
