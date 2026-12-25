// Что сейчас идёт в беседе: название игры, кто в ней, как её зовут в команде «стоп». Правила самих игр в своих файлах.

import type { CaseState } from "./casework.ts";
import type { TableRow, ShadowState, WordState } from "./chatlife.ts";
import { type CrocState, CROC } from "./croc.ts";
import type { FunState } from "./company.ts";

/** Игры, которые можно начать и сменить: ключ → название, вид стола, команда (по ней проверяем «отключить команду»). */
export const GAMES: Record<string, { e: string; n: string; kind: string; w: string }> = {
  w: { e: "🔤", n: "Слова", kind: "word", w: "слова" }, c: { e: "🏙", n: "Города", kind: "word", w: "города" },
  who: { e: "🎯", n: "Кто из нас", kind: "fun", w: "кто из нас" }, tf: { e: "🤔", n: "Правда или ложь", kind: "fun", w: "правда или ложь" }, gs: { e: "🔎", n: "Угадай слово", kind: "fun", w: "угадай слово" },
  nv: { e: "🙊", n: "Я никогда не", kind: "party", w: "я никогда не" }, bt: { e: "⚔", n: "Батл мнений", kind: "party", w: "батл" }, fm: { e: "🎬", n: "Угадай фильм", kind: "party", w: "фильм" },
  st: { e: "📖", n: "Сказка", kind: "party", w: "сказка" }, as: { e: "🔗", n: "Ассоциации", kind: "party", w: "ассоциации" }, tq: { e: "🧠", n: "Квиз команд", kind: "party", w: "квиз" },
  croc: { e: "🐊", n: "Крокодил", kind: "croc", w: "крокодил" }, case: { e: "🕵", n: "Общее дело", kind: "case", w: "общее дело" }, shadow: { e: "🎭", n: "Тень", kind: "shadow", w: "тень" },
  chair: { e: "🪑", n: "Стулья", kind: "chair", w: "стулья" }, find: { e: "🏠", n: "Найди дома", kind: "find", w: "найди дома" }, quiz: { e: "❓", n: "Викторина", kind: "quiz", w: "викторина" },
  mara: { e: "🏃", n: "Марафон", kind: "mara", w: "марафон" },
  /** витрины вместо одной игры */
  fun: { e: "🎉", n: "Игры для компании", kind: "fun", w: "компания" }, menu: { e: "🎉", n: "Ещё игры", kind: "party", w: "еще игры" },
};

/** Слово из «крокодил стоп» → ключ игры или вид стола. */
const STOP_NAMES: [RegExp, string][] = [
  [/^(?:игра в )?слова$/, "word"], [/^(?:игра в )?города$/, "word"], [/^крокодил$/, "croc"], [/^компания$/, "fun"], [/^(?:кто из нас|правда или ложь|угадай слово|слово)$/, "fun"],
  [/^(?:еще игры|я никогда не|никогда|батл|батл мнений|фильм|фильмы|угадай фильм|сказка|ассоциации|квиз|квиз команд)$/, "party"], [/^(?:общее дело|расследование|дело)$/, "case"],
  [/^(?:тень|мафия)$/, "shadow"], [/^стулья$/, "chair"], [/^(?:найди дома|найди вещь)$/, "find"], [/^(?:викторина|вопрос)$/, "quiz"],
];
export type StopAsk = { bare: boolean; kind: string | null };
/** «стоп», «закончить игру», «крокодил стоп». null - это не просьба закончить. named - позвали по имени: понимаем и «хватит». */
export function stopAsk(t: string, named: boolean): StopAsk | null {
  const s = t.replace(/[.!]+$/, "").trim();
  if (named && /^(?:стой|хватит|достаточно)$/.test(s)) return { bare: true, kind: null };
  if (/^(?:стоп|стоп игр[ау]|(?:за)?кончай(?:те)? игру|закончи(?:ть|те)? игру|останови(?:ть|те)? игру|конец игры)$/.test(s)) return { bare: true, kind: null };
  const w = s.match(/^стоп (.+)$/)?.[1] ?? s.match(/^(.+) стоп$/)?.[1], hit = w && STOP_NAMES.find(([re]) => re.test(w));
  return hit ? { bare: false, kind: hit[1] } : null;
}

export interface Live { key: string; title: string; /** играет или начал */ in: (u: number) => boolean; /** есть что показать в итоге */ played: boolean }
const has = (o: unknown, u: number) => !!o && String(u) in (o as object);
const size = (o: unknown) => Object.keys(o ?? {}).length;

/** null - этот стол командой «стоп» не закрывают (санта, розыгрыш, сбор, забег, сцена, босс, партии двоих). */
export function liveGame(t: TableRow<unknown>, now: number): Live | null {
  const of = (key: string, member: (u: number) => boolean, played: boolean): Live => ({ key, title: `${GAMES[key].e} ${GAMES[key].n}`, in: member, played });
  switch (t.kind) {
    case "word": { const s = t.state as WordState; return of(s.m, (u) => s.by === u || has(s.s, u), size(s.s) > 0); }
    // слово или вопрос без единого ответа может убрать любой: никому не помешает
    case "fun": { const s = t.state as FunState, n = size(s.v); return of(s.g, (u) => s.o === u || has(s.v, u) || (s.g !== "gs" && !n), s.g === "gs" || n > 0); }
    case "party": {
      const s = t.state as { g: string; o?: number; v: object; s?: object; l?: { u: number }[] }, n = size(s.v) + size(s.s) + (s.l ?? []).filter((x) => x.u).length;
      return of(s.g, (u) => s.o === u || has(s.v, u) || has(s.s, u) || !!s.l?.some((x) => x.u === u), n > 0);
    }
    case "croc": { const s = t.state as CrocState, n = size(s.s); return of("croc", (u) => s.l === u || has(s.s, u) || (!n && now - s.t > CROC.leadMin * 60_000), n > 0); }
    case "case": { const s = t.state as CaseState, n = size(s.g); return of("case", (u) => has(s.g, u) || !n, n > 0); }
    case "quiz": { const s = t.state as { by: number; t: number }; return of("quiz", (u) => s.by === u || now - s.t > 30_000, true); }
    // игру с ролями посреди партии закрывает только начавший (или модератор): проигравший не должен ломать её остальным
    case "shadow": { const s = t.state as ShadowState; return of("shadow", (u) => s.by === u || (s.ph === "join" && s.p.some((x) => x.u === u)), s.ph !== "join"); }
    case "chair": { const s = t.state as { by: number; ph: string; p: number[] }; return of("chair", (u) => s.by === u || (s.ph === "l" && s.p.includes(u)), s.ph !== "l"); }
    case "find": { const s = t.state as { by: number; f: { u: number }[] }; return of("find", (u) => s.by === u || s.f.some((x) => x.u === u), s.f.length > 0); }
    case "mara": { const s = t.state as { by: number }; return of("mara", (u) => s.by === u, true); }
    default: return null;
  }
}
