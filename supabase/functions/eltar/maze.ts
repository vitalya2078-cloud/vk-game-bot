// Лабиринт дня: одна карта на всех, один заход. Здесь правила и карта, экраны - в mir.ts.

import { GameError, Player, addXp } from "./engine.ts";
import { mskDay, questReward } from "./progress.ts";

export const MZ = { level: 3, side: 7, torch: 12, min: 24, trap: 3, beast: 2, chest: 10, kill: 8, vault: 25, exit: 20, lost: 0.5, walls: 17 };
/** Стороны: вверх, вправо, вниз, влево. */
const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export type Room = "" | "chest" | "trap" | "beast" | "key" | "vault" | "exit";
/** open - куда можно шагнуть из клетки; wall - клетки-стены. */
export interface Maze { open: number[][]; wall: boolean[]; what: Room[]; start: number; exit: number; torch: number }
/** m - вид карты (2: шаг равен клетке), r - клетка, t - сколько шагов горит факел, n - номер хода, v - где был, o - что уже собрано, k - ключ, s - счёт, e - чем кончилось. */
export interface MazeState { m?: 2; d: string; r: number; t: number; n: number; v: number[]; o: number[]; k?: 1; s: number; e?: "out" | "dark" }

function seeded(text: string): () => number {
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const S = MZ.side, N = S * S;
export const step = (r: number, d: number): number => {
  const x = r % S + DIR[d][0], y = Math.floor(r / S) + DIR[d][1];
  return x < 0 || y < 0 || x >= S || y >= S ? -1 : y * S + x;
};
/** Сколько шагов от комнаты до каждой другой. */
export function steps(open: number[][], from: number): number[] {
  const d = Array(N).fill(-1), q = [from];
  d[from] = 0;
  for (const r of q) for (const k of open[r]) if (d[step(r, k)] < 0) {
    d[step(r, k)] = d[r] + 1;
    q.push(step(r, k));
  }
  return d;
}

const made = new Map<string, Maze>();
/** Карта дня: один шаг - одна клетка, до любой свободной клетки есть путь. */
export function mazeOf(day: string): Maze {
  const old = made.get(day);
  if (old) return old;
  const rng = seeded(`mz2:${day}`), start = N - S, wall: boolean[] = Array(N).fill(false);
  const mix = (l: number[]) => {
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  const paths = () => wall.map((w, r) => (w ? [] : [0, 1, 2, 3].filter((d) => step(r, d) >= 0 && !wall[step(r, d)])));
  let walls = 0;
  // ставим стену, только если она никого не запирает
  for (const r of mix(Array.from({ length: N }, (_, i) => i).filter((r) => r !== start))) {
    if (walls >= MZ.walls) break;
    wall[r] = true;
    if (steps(paths(), start).some((d, q) => d < 0 && !wall[q])) wall[r] = false;
    else walls++;
  }
  const open = paths(), far = steps(open, start), exit = far.indexOf(Math.max(...far));
  const rest = mix(Array.from({ length: N }, (_, i) => i).filter((r) => r !== start && r !== exit && !wall[r]));
  const what: Room[] = Array(N).fill("");
  what[exit] = "exit";
  (["key", "vault", "chest", "chest", "chest", "chest", "chest", "trap", "trap", "trap", "beast", "beast", "beast"] as Room[]).forEach((w, i) => what[rest[i]] = w);
  // у самого входа ловушек нет
  for (const d of open[start]) if (what[step(start, d)] === "trap") what[step(start, d)] = "";
  const m = { open, wall, what, start, exit, torch: Math.max(MZ.min, far[exit] + MZ.torch) };
  if (made.size > 4) made.clear();
  made.set(day, m);
  return m;
}

export const mazeNow = (p: Player, now: number): MazeState | undefined => (p.data.mz?.m === 2 && p.data.mz.d === mskDay(now) ? p.data.mz : undefined);
export function mazeStart(p: Player, now: number): MazeState {
  if (p.level < MZ.level) throw new GameError(`Лабиринт пускает с ${MZ.level} уровня.`);
  if (mazeNow(p, now)) throw new GameError("Сегодня вы уже спускались. Завтра стены сдвинутся.");
  const m = mazeOf(mskDay(now));
  return (p.data.mz = { m: 2, d: mskDay(now), r: m.start, t: m.torch, n: 0, v: [m.start], o: [], s: 0 });
}
export interface MazeEnd { gold: number; xp: number; levelUps: number }

/** Шаг. n - номер хода с кнопки: двойное нажатие не тратит факел. */
export function mazeGo(p: Player, d: number, n: number, now: number): { say: string; end?: MazeEnd } {
  const z = mazeNow(p, now);
  if (!z) throw new GameError("Этот лабиринт уже закрыт. Войдите в сегодняшний.");
  if (z.e || z.n !== n) throw new GameError("Этот шаг уже сделан.");
  const m = mazeOf(z.d);
  if (!m.open[z.r].includes(d)) throw new GameError("Там стена.");
  z.r = step(z.r, d);
  z.n++;
  z.t--;
  if (!z.v.includes(z.r)) z.v.push(z.r);
  let say = "Шаги гаснут в темноте.";
  const w = m.what[z.r], fresh = !z.o.includes(z.r), take = () => z.o.push(z.r);
  if (w === "exit") {
    z.s += MZ.exit + Math.max(0, z.t);
    z.e = "out";
    say = "🚪 Воздух! Вы выбрались наружу.";
  } else if (fresh && w === "chest") {
    take();
    z.s += MZ.chest;
    say = `🎁 Сундук: +${MZ.chest} к добыче.`;
  } else if (fresh && w === "trap") {
    take();
    z.t -= MZ.trap;
    say = `🕳 Пол провалился! Факел едва не погас: −${MZ.trap} шага.`;
  } else if (fresh && w === "beast") {
    take();
    z.t -= MZ.beast;
    z.s += MZ.kill;
    say = `👹 Страж коридора повержен: +${MZ.kill} к добыче, −${MZ.beast} шага.`;
  } else if (fresh && w === "key") {
    take();
    z.k = 1;
    say = "🔑 Ключ! Где-то рядом должен быть замок.";
  } else if (fresh && w === "vault") {
    if (z.k) {
      take();
      z.s += MZ.vault;
      say = `💎 Ключ подошёл. Сокровищница: +${MZ.vault} к добыче!`;
    } else say = "🔒 Железная дверь. Нужен ключ.";
  }
  if (!z.e && z.t <= 0) {
    z.t = 0;
    z.e = "dark";
    z.s = Math.floor(z.s * MZ.lost);
    say += "\n\n🌑 Факел погас. Наружу вы выползли на ощупь, половина добычи осталась внизу.";
  }
  if (!z.e) return { say };
  const q = questReward(p.level), k = z.s / 60, gold = Math.round(q.gold * k), xp = Math.round(q.xp * k);
  p.gold += gold;
  return { say, end: { gold, xp, levelUps: addXp(p, xp) } };
}

const PIC: Record<Room, string> = { "": "⬜", chest: "🎁", trap: "🕳", beast: "👹", key: "🔑", vault: "🔒", exit: "🚪" };
/** Карта: видно, где был, и клетки рядом. Ловушки видны только пройденные. */
export function mazeMap(z: MazeState, all = false): string[] {
  const m = mazeOf(z.d), see = new Set(z.v), near = new Set(z.v.flatMap((r) => [0, 1, 2, 3].map((d) => step(r, d))));
  const cell = (r: number) => {
    if (r === z.r && !z.e) return "🧙";
    if (!all && !see.has(r) && !near.has(r)) return "⬛";
    if (m.wall[r]) return "🧱";
    const w = m.what[r];
    if (w === "trap" && !all && !see.has(r)) return "⬜";
    return z.o.includes(r) && w !== "trap" ? "⬜" : PIC[w];
  };
  return Array.from({ length: S }, (_, y) => Array.from({ length: S }, (_, x) => cell(y * S + x)).join(""));
}
/** Рядом непройденная ловушка? */
export const mazeRisk = (z: MazeState): number => {
  const m = mazeOf(z.d);
  return m.open[z.r].filter((d) => m.what[step(z.r, d)] === "trap" && !z.o.includes(step(z.r, d))).length;
};
