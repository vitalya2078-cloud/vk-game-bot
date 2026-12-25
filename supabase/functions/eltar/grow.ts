// Игра открывается по мере роста героя: весть о новом и короткие уроки.
import { CALM_OPEN, isCalm } from "./calm.ts";
import type { Player } from "./engine.ts";
import { LESSONS } from "./lessons.ts";
import { ALL, EARLY, Look, NEST, openedAt, Place, PLACES, SECT, secOpen, shutAt, TREE } from "./nav.ts";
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
const levelOf = (k: string) => isPlace(k) ? SECT[k]! : EARLY[k]?.l ?? 1;
const known = (p: Player, k: string) => !!LESSONS[k] && (!!p.data.rb || (isCalm(p) && CALM_OPEN.has(k)) || p.level >= levelOf(k));

/** Короткие подписи парами, длинные - на весь ряд. */
function pairs(list: Button[]): Button[][] {
  const short = list.filter((b) => rowFits([b, b])), rows = list.filter((b) => !short.includes(b)).map((b) => [b]);
  for (let i = 0; i < short.length; i += 2) rows.push(short.slice(i, i + 2));
  return rows;
}
const open = (k: string) => btn.cb(lessonName(k), { a: "ls", k }, "primary");

/** Весть о новом уровне: какие разделы и дела открылись. null - рассказать нечего. */
export function growNews(p: Player, from: number, fair = false): { sect: Place[]; low?: string; news: Screen } | null {
  if (p.data.rb) return null;
  const x = openedAt(from, p.level, isCalm(p)), list = [...x.sect, ...x.fn].filter((k) => LESSONS[k]);
  if (!list.length) return null;
  const line = (k: string) => {
    const b = isPlace(k) ? null : leafOf(k)?.b;
    // настройки живут на Главной, а в праздник туда уходит и карта: её место внизу занимает ярмарка
    if (k === "more" || (k === "find" && fair)) return [lessonName(k), `      ${about(k)}: кнопка на «Главной»`];
    return [lessonName(k), `      ${about(k)}${b ? `, раздел «${PLACES[b.k].b}»` : ""}`];
  };
  // много нового сразу (герой вырос на несколько уровней): кнопок не больше восьми, остальное в «Уроках»
  const show = list.slice(0, 8);
  return {
    sect: x.sect,
    ...(x.sect.length ? { low: [`🔓 ${p.level} уровень: внизу новые кнопки`, "", ...x.sect.flatMap(line)].join("\n") } : {}),
    news: {
      text: [
        `🎓 ${p.level} уровень: Летописец учит новому`, "", ...x.fn.filter((k) => show.includes(k)).flatMap(line), ...(x.fn.some((k) => show.includes(k)) ? [""] : []),
        "Нажмите, и расскажу в трёх строках, как это работает.", ...(list.length > show.length ? ["Остальное ждёт в «Уроках»."] : []),
      ].join("\n"),
      kb: inline([...pairs(show.map(open)), ...(list.length > show.length ? [[btn.cb("🎓 Уроки", { a: "ls" })]] : [])].slice(0, 6)),
    },
  };
}

/** Один урок: зачем, с чего начать, совет. */
export function lessonView(p: Player, k: string): Screen {
  const t = LESSONS[k];
  if (!t) return lessonsView(p);
  if (!known(p, k)) return { text: `🔒 ${lessonName(k)}\n\nЭта страница откроется на ${levelOf(k)} уровне.`, kb: inline([[btn.cb("🎓 Уроки", { a: "ls" })]]) };
  // следующий - из того, что открылось на том же уровне
  const same = [...Object.keys(SECT), ...Object.keys(EARLY)].filter((x, i, a) => a.indexOf(x) === i && levelOf(x) === levelOf(k) && known(p, x)), next = same[same.indexOf(k) + 1];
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
