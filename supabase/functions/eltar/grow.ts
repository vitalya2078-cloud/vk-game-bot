// Игра открывается по мере роста героя: весть о новом и короткие уроки.
import { isCalm } from "./calm.ts";
import type { Player } from "./engine.ts";
import { LESSONS } from "./lessons.ts";
import { isOpen, needAt } from "./levels.ts";
import { ALL, EARLY, Look, NEST, openedAt, panel, Place, PLACES, SECT, secOpen, shutAt, TREE } from "./nav.ts";
import { btn, Button, inline, Keyboard, rowFits } from "./vk.ts";

type P = Record<string, string | number>;
interface Screen { text: string; kb: Keyboard }

const leafOf = (k: string) => ALL.flatMap((b) => b.in.map((l) => ({ l, b }))).find((x) => x.l.a.a === k && x.l.a.a !== "cat");
const isPlace = (k: string): k is Place => k in SECT;
const FIND = { e: "🗺", t: "что в каком разделе лежит" };
const sect = (k: Place) => k === "find" ? FIND : TREE.find((b) => b.k === k)!;

/** Имя урока - то же, что на кнопке. */
export function lessonName(k: string): string {
  return isPlace(k) ? `${sect(k).e} ${PLACES[k].b}` : leafOf(k)?.l.b ?? EARLY[k]?.t ?? k;
}
const about = (k: string) => isPlace(k) ? sect(k).t : leafOf(k)?.l.t ?? "";
const known = (p: Player, k: string) => !!LESSONS[k] && isOpen(p, k);

/** Короткие подписи парами, длинные - на весь ряд. */
function pairs(list: Button[]): Button[][] {
  const short = list.filter((b) => rowFits([b, b])), rows = list.filter((b) => !short.includes(b)).map((b) => [b]);
  for (let i = 0; i < short.length; i += 2) rows.push(short.slice(i, i + 2));
  return rows;
}
const open = (k: string) => btn.cb(lessonName(k), { a: "ls", k }, "primary");

/**
 * Весть о новом уровне: одно сообщение на всё, что открылось. null - рассказать нечего.
 * low - открылся раздел: вместе с вестью приходят новые нижние кнопки, а их ВК с кнопками под текстом не совмещает.
 */
export function growNews(p: Player, from: number, fair = false): { low: boolean; text: string; kb?: Keyboard } | null {
  if (p.data.rb) return null;
  const x = openedAt(p, from), list = [...x.sect, ...x.fn].filter((k) => LESSONS[k]), low = x.sect.length > 0;
  if (!list.length) return null;
  // много нового сразу (герой вырос на несколько уровней): не больше восьми, остальное в «Уроках»
  const show = list.slice(0, 8), more = list.length > show.length;
  const fresh = new Set<string>(x.fn);
  const line = (k: string) => {
    const b = isPlace(k) ? null : leafOf(k)?.b;
    // настройки живут на Главной, а в праздник туда уходит и карта: её место внизу занимает ярмарка
    const where = k === "more" || (k === "find" && fair) ? ", кнопка на «Главной»" : isPlace(k) ? ", кнопка внизу" : b ? `, раздел «${PLACES[b.k].b}»` : "";
    // у раздела называем то, что в нём уже открыто, а не всё, что когда-нибудь будет
    const what = isPlace(k) && k !== "find" && k !== "more" ? panel(p, k).filter((l) => !fresh.has(String(l.a.a))).slice(0, 3).map((l) => l.b.replace(/^[^\p{L}]+/u, "").toLowerCase()).join(", ") : about(k);
    return [lessonName(k), `      ${what || about(k)}${where}`];
  };
  return {
    low,
    text: [
      `🔓 ${p.level} уровень: открылось новое`, "", ...show.flatMap(line), "",
      ...(more ? ["Остальное ждёт в «Уроках»."] : []), low ? "🎓 Как это работает? Напишите «уроки»." : "🎓 Нажмите, и расскажу в трёх строках, как это работает.",
    ].join("\n"),
    ...(low ? {} : { kb: inline([...pairs(show.map(open)), ...(more ? [[btn.cb("🎓 Уроки", { a: "ls" })]] : [])].slice(0, 6)) }),
  };
}

/** Один урок: зачем, с чего начать, совет. */
export function lessonView(p: Player, k: string): Screen {
  const t = LESSONS[k];
  if (!t) return lessonsView(p);
  if (!known(p, k)) return { text: `🔒 ${lessonName(k)}\n\nЭта страница откроется на ${needAt(p, k)} уровне.`, kb: inline([[btn.cb("🎓 Уроки", { a: "ls" })]]) };
  // следующий - из того, что открылось на том же уровне
  const same = [...Object.keys(SECT), ...Object.keys(EARLY)].filter((x, i, a) => a.indexOf(x) === i && needAt(p, x) === needAt(p, k) && known(p, x)), next = same[same.indexOf(k) + 1];
  const go: P = isPlace(k) ? PLACES[k].a : leafOf(k)?.l.a ?? { a: k };
  return {
    text: [`🎓 Урок: ${lessonName(k)}`, "", `✨ ${t[0]}`, "", `👣 ${t[1]}`, "", `💡 ${t[2]}`].join("\n"),
    kb: inline([[btn.cb("▶ Попробовать", go, "positive")], ...(next ? [[btn.cb(`Дальше: ${lessonName(next)}`, { a: "ls", k: next }, "primary")]] : []), [btn.cb("🎓 Уроки", { a: "ls" })]]),
  };
}

/** Все уроки: сначала разделы, внутри - по одному на каждое дело. */
export function lessonsView(p: Player, s?: string): Screen {
  const GROUPS: { k: string; b: string; in: string[] }[] = [
    { k: "menu", b: "🧭 Разделы", in: Object.keys(SECT).filter((k) => k !== "uy") },
    ...TREE.map((b) => ({ k: b.k as string, b: `${b.e} ${PLACES[b.k].b}`, in: [...(b.k === "uy" ? ["uy"] : []), ...b.in.filter((l) => l.a.a !== "trk").flatMap((l) => [String(l.a.a), ...(NEST.find((n) => n.k === l.a.a)?.in ?? []).map((n) => String(n.a.a))])].filter((a, i, l) => l.indexOf(a) === i && (a === "uy" || !(a in SECT))) })),
    { k: "trk", b: "🛤 Тракт", in: ["trk", ...NEST.find((n) => n.k === "trk")!.in.map((l) => String(l.a.a))] },
  ].map((g) => ({ ...g, in: g.in.filter((k) => known(p, k)) })).filter((g) => g.in.length);
  const g = GROUPS.find((x) => x.k === s);
  if (g) return { text: [`🎓 Уроки: ${g.b}`, "", ...g.in.flatMap((k) => [lessonName(k), `      ${about(k)}`])].join("\n"), kb: inline([...pairs(g.in.map(open)), [btn.cb("◀ Уроки", { a: "ls" })]]) };
  return {
    text: GROUPS.length
      ? "🎓 Уроки\n\nКаждый урок - три строки: зачем это нужно, с чего начать и один совет.\nС новыми уровнями страниц станет больше."
      : "🎓 Уроки\n\nПервая страница откроется на 2 уровне. Пока всё просто: идите в бой, а перед сильным ударом закрывайтесь.",
    kb: inline([...pairs(GROUPS.map((x) => btn.cb(x.b, { a: "ls", s: x.k }, "primary"))), ...(GROUPS.length ? [] : [[btn.cb("🗺 Земли", { a: "map" }, "positive")]])]),
  };
}
/** Какие разделы видит герой: по ним узнаём, что нижние кнопки пора обновить. */
export const stage = (p: Look): string => {
  const n = Object.keys(SECT).filter((k) => secOpen(p, k)).length, calm = isCalm(p) ? "c" : "";
  return n === Object.keys(SECT).length ? `home${calm}` : `home${calm}:${n}`;
};

/** Место ещё закрыто: когда откроется и что делать сейчас. null - открыто. */
export function shutView(p: Player, x: P): Screen | null {
  const l = shutAt(p, x);
  if (!l) return null;
  const a = String(x.a), k = a === "cat" ? String(x.c) : a === "dice" ? "gm" : a, name = lessonName(k), left = l - p.level;
  return {
    text: [
      `🔒 ${name === k ? "Эта страница" : name}`, "", `Откроется на ${l} уровне. Сейчас у вас ${p.level}, осталось: ${left}.`, "",
      isCalm(p) ? "Опыт дают рыбалка, гости и загадки. Летописец сам позовёт, когда придёт время." : "Быстрее всего уровень растёт в боях. Летописец сам позовёт, когда придёт время.",
    ].join("\n"),
    kb: inline([[isCalm(p) ? btn.cb("🎲 Досуг", { a: "cat", c: "uy" }, "positive") : btn.cb("⚔ В бой", { a: "map" }, "positive"), btn.cb("🏠 Главная", { a: "home" }, "primary")]]),
  };
}
