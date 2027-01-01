// Посты группы без людей и нейросетей: четыре раза в неделю бот сам собирает запись из того, что у него уже есть.
// Вторник - загадка (составляет puzzle.ts) или вопрос викторины, четверг - знакомство с миром и ответ на загадку,
// суббота - живой текст (autobank.ts), воскресенье - итоги недели. В день праздника молчит: стена занята (festpost.ts).
import { AUTO_BANK, AUTO_WORLD } from "./autobank.ts";
import { eventActive, fair } from "./fest.ts";
import { FEST_OFF, festNext } from "./festpost.ts";
import { chatName, weekDays } from "./league.ts";
import { seasonName, seasonTheme } from "./meta.ts";
import { mskDay } from "./progress.ts";
import { dice, puzzle } from "./puzzle.ts";
import { BANK } from "./quizbank.ts";
import type { Store } from "./store.ts";
import { fmt } from "./vk.ts";
import { type WallKv, type WallVk, wallOnce } from "./wallonce.ts";
import { weekFocus, weekIndex } from "./weekfocus.ts";

/** До этого дня стену ведут старые отложенные записи. */
export const AUTO_FROM = "2027-01-25";
export const AUTO_OFF = "auto_posts_off";
const DAY = 86_400_000, HOUR = 3_600_000;

export type Kind = "riddle" | "world" | "bank" | "life";
/** День недели (0 - воскресенье), час по Москве, что выходит. */
export const SLOTS: { d: number; h: number; k: Kind; name: string }[] = [
  { d: 2, h: 18, k: "riddle", name: "загадка" }, { d: 4, h: 18, k: "world", name: "знакомство с миром" },
  { d: 6, h: 12, k: "bank", name: "живой текст" }, { d: 0, h: 19, k: "life", name: "итоги недели" },
];
interface State { q: number[]; w: number[]; b: number[]; /** сколько загадок и итогов вышло */ r: number; l: number; /** ответ на прошлую загадку */ a?: string }
export interface Made { text: string; pic: string | null; /** что запомнить, когда запись вышла */ next: State }
type LifeStore = Pick<Store, "weekTop" | "league" | "wbHistory" | "kvGet" | "getPlayer">;

/** Кто попросил не называть героя на стене группы: «имя в группе выкл» боту в личку. */
const HIDE = "wall_hide";
const hideList = async (kv: Pick<Store, "kvGet">): Promise<number[]> => JSON.parse((await kv.kvGet(HIDE)) || "[]");
export async function wallName(st: Pick<Store, "kvGet" | "kvSet">, u: number, op: string): Promise<string> {
  const l = await hideList(st), off = op.startsWith("выкл");
  if (op) await st.kvSet(HIDE, JSON.stringify(off ? [...new Set([...l, u])] : l.filter((x) => x !== u)));
  return (op ? off : l.includes(u)) ? "📌 В записях группы вашего героя не назовут.\n\nВернуть: «имя в группе вкл»" : "📌 Если герой отличится, его имя может попасть в итоги недели на стене группы.\n\nУбрать: «имя в группе выкл»";
}

/** Следующий из n: сначала всё, чего не было, потом новый круг. Порядок случайный, но при повторной попытке тот же. */
function take(used: number[], ids: number[], seed: number): { id: number; used: number[] } {
  let left = ids.filter((i) => !used.includes(i)), u = used;
  if (!left.length) { // круг закончен: забываем эти, кроме пяти последних
    const last = used.filter((i) => ids.includes(i)).slice(-Math.min(5, ids.length - 1));
    u = used.filter((i) => !ids.includes(i) || last.includes(i));
    left = ids.filter((i) => !last.includes(i));
  }
  const id = left[Math.floor(dice(seed)() * left.length)];
  return { id, used: [...u, id] };
}
const seasonOf = (day: string) => ["winter", "spring", "summer", "autumn"][Math.floor(Number(day.slice(5, 7)) % 12 / 3)];
const clean = (s: string) => chatName(s).replace(/\s+/g, " ").slice(0, 40);

const RIDDLE_END = ["Ответ скажем через пару дней.", "Пишите свои версии, ответ будет в следующей записи.", "Кто первый? Ответ дадим на этой неделе."];
const ASK_HEAD = ["Вопрос из викторины Летописца.", "Летописец Эль спрашивает.", "Один вопрос без подсказок.", "Проверим память."];
function riddle(st: State, seed: number): Made {
  const n = st.r, end = RIDDLE_END[n % 3];
  if (n % 3 === 2) { // каждая третья - вопрос из банка викторины
    const { id, used } = take(st.q, [...BANK.keys()], seed), q = BANK[id];
    return { text: `${ASK_HEAD[Math.floor(n / 3) % 4]}\n\n${q.q}${/[?.!…]$/.test(q.q) ? "" : "?"}\n\n${end}`, pic: "avto-vopros", next: { ...st, q: used, r: n + 1, a: `${q.a[0][0].toUpperCase()}${q.a[0].slice(1)}.` } };
  }
  const p = puzzle(Math.floor(n * 2 / 3));
  return { text: `${p.text}\n\n${end}`, pic: "avto-zagadka", next: { ...st, r: n + 1, a: `${p.answer[0].toUpperCase()}${p.answer.slice(1)}` } };
}
/** Ответ на загадку едет в хвосте первой же записи после неё. */
function withAnswer(m: Made): Made {
  if (!m.next.a) return m;
  const { a, ...next } = m.next;
  return { ...m, text: `${m.text}\n\nИ ответ на прошлую загадку. ${a}`, next };
}
function world(st: State, seed: number): Made {
  const { id, used } = take(st.w, [...AUTO_WORLD.keys()], seed), x = AUTO_WORLD[id];
  return withAnswer({ text: x.t, pic: `mir-${x.key}`, next: { ...st, w: used } });
}
function bank(st: State, seed: number, day: string): Made {
  const s = seasonOf(day), ids = [...AUTO_BANK.keys()].filter((i) => AUTO_BANK[i].s === s || AUTO_BANK[i].s === "any"), { id, used } = take(st.b, ids, seed), x = AUTO_BANK[id];
  return withAnswer({ text: x.t, pic: x.k === "scene" ? `avto-${s}` : null, next: { ...st, b: used } });
}

const LIFE_HEAD = ["Неделя в Эльтаре закончилась, Эль закрыл страницу летописи.", "Вот и вся неделя. Записываем, пока помним.", "Летописец Эль подвёл черту под неделей.", "Что случилось в Эльтаре за неделю, коротко и по делу."];
/** Итоги недели. null - рассказать почти нечего, пусть выйдет что-то другое. */
async function life(st: State, store: LifeStore, now: number): Promise<Made | null> {
  const w = weekIndex(now), { from, to } = weekDays(w), since = Date.parse(`${from}T00:00:00+03:00`), part: string[] = [];
  // итоги месяца - в первые воскресные итоги после его конца
  const hide = new Set((await Promise.all((await hideList(store)).map((u) => store.getPlayer(u)))).map((p) => clean(p?.name ?? "")));
  const sl = await store.kvGet("season_last").then((v) => v ? JSON.parse(v) as { sid: number; at: number; l: string[] } : null).catch(() => null);
  if (sl?.l) sl.l = sl.l.filter((x) => !hide.has(clean(x)));
  if (sl?.l?.length && sl.at >= since) part.push(`🏆 Сезон «${seasonName(sl.sid)}» завершён. ${sl.l.length > 1 ? "Лучшие" : "Лучший герой"}: ${sl.l.map(clean).join(", ")}.${seasonTheme(sl.sid) ? ` Первому достался титул «${seasonTheme(sl.sid)!.first}».` : ""}`);
  const top = (await store.weekTop(w, 10)).filter((x) => x.n > 0 && !hide.has(clean(x.name))).slice(0, 3);
  if (top.length) part.push(`⚔ Больше всех побед в походах: ${top.map((x) => `${clean(x.name)} (${fmt(x.n)})`).join(", ")}.`);
  const [lg] = await store.league(from, to, 1);
  if (lg?.title) part.push(`💬 Самая живая беседа недели: «${clean(lg.title)}».`);
  const wb = (await store.wbHistory(5, 0, 0)).list.find((b) => b.ended_at && Date.parse(b.ended_at) >= since);
  if (wb) part.push(wb.killed ? `🐉 ${wb.name}: повержен всем миром.${wb.killer_name && !hide.has(clean(wb.killer_name)) ? ` Последний удар записан за героем ${clean(wb.killer_name)}.` : ""}` : `🐉 ${wb.name}: в этот раз ушёл. Вернётся.`);
  if (part.length < 2) return null;
  const f = weekFocus(now + 2 * DAY), e = fair(now + DAY), soon = Date.parse(e.from) - now;
  const next = eventActive(now + DAY) ? `Идёт ярмарка: ${e.name}.` : soon > 0 && soon < 8 * DAY ? `Скоро ярмарка: ${e.name}.` : `Впереди ${f.name.toLowerCase()}: ${f.about}.`;
  return withAnswer({ text: [LIFE_HEAD[st.l % 4], "", ...part, "", next].join("\n"), pic: "avto-nedelya", next: { ...st, l: st.l + 1 } });
}

export const fresh = (): State => ({ q: [], w: [], b: [], r: 0, l: 0 });
/** Собрать запись. Нет данных для итогов - выходит знакомство с миром. */
export async function compose(k: Kind, st: State, store: LifeStore, now: number): Promise<Made> {
  const day = mskDay(now), seed = Math.floor(Date.parse(day) / DAY);
  if (k === "riddle") return riddle(st, seed);
  if (k === "bank") return bank(st, seed, day);
  return (k === "life" ? await life(st, store, now).catch((e) => (console.error("life", e), null)) : null) ?? world(st, seed);
}
/** Что и когда выйдет дальше. */
export function autoNext(now: number, n: number, fest = true): { day: string; h: number; name: string; k: Kind }[] {
  const out: { day: string; h: number; name: string; k: Kind }[] = [], t0 = Math.max(now, Date.parse(`${AUTO_FROM}T00:00:00+03:00`)), busy = new Set(fest ? festNext(t0, 40).map((x) => x.day) : []);
  for (let i = 0; i < 60 && out.length < n; i++) {
    const day = mskDay(t0 + i * DAY), s = SLOTS.find((x) => x.d === new Date(day).getUTCDay());
    if (s && !busy.has(day)) out.push({ day, h: s.h, name: s.name, k: s.k });
  }
  return out;
}

/** Зовётся раз в 10 минут. Пустая строка - сейчас писать нечего. */
export async function autoPost(vk: WallVk, store: LifeStore & WallKv, gid: () => Promise<number>, now: number, peer: () => Promise<number>, tell: (t: string) => Promise<unknown>, get: typeof fetch = fetch): Promise<string> {
  const day = mskDay(now), hour = new Date(now + 3 * HOUR).getUTCHours(), s = SLOTS.find((x) => x.d === new Date(day).getUTCDay());
  if (!s || day < AUTO_FROM || hour < s.h || (await store.kvGet(AUTO_OFF))) return "";
  if (festNext(now, 1)[0]?.day === day && !(await store.kvGet(FEST_OFF))) return "";
  return await wallOnce({ vk, kv: store, gid, peer, tell, get }, `auto_post:${day}`, s.name, async () => {
    const raw = await store.kvGet("auto_post"), m = await compose(s.k, raw ? { ...fresh(), ...JSON.parse(raw) } : fresh(), store, now);
    return { text: m.text, pic: m.pic, done: () => store.kvSet("auto_post", JSON.stringify(m.next)) };
  });
}
