// Вызов по ссылке: короткий бой с каменным драконом, пять ударов. Правила одинаковы для героя и для гостя без героя.

export const DARE = { hits: 5, perDay: 3, base: 100, miss: 45, block: 15, combo: 0.25, days: 7 };
/** st - стойка врага на каждый удар; h - урон по ударам; c - верных подряд; by - кто бросил вызов (игровой номер). */
export interface DareState { st: number[]; tip: number[]; h: number[]; c: number; by?: number; goal?: number }

export const MOVES = [
  { e: "⚔", n: "Меч", b: "⚔ Рубить" },
  { e: "🏹", n: "Лук", b: "🏹 Стрелять" },
  { e: "🔨", n: "Молот", b: "🔨 Крушить" },
];
/** Стойки: чем бить лучше всего. Подсказка называет верный удар (sure) или отсекает один неверный (not). */
export const STANCES = [
  { t: "Дракон поднял голову и открыл шею.", not: ["", "Крылья прикрывают бок: стрела не пройдёт.", "Он слишком подвижен для молота."] },
  { t: "Дракон взлетел и кружит над площадью.", not: ["До него не дотянуться клинком.", "", "Молотом небо не достать."] },
  { t: "Дракон свернулся, камень к камню.", not: ["Клинок скользит по чешуе.", "Стрелы отскакивают от чешуи.", ""] },
];
const r3 = (rng: () => number) => Math.floor(rng() * 3) % 3;

export function dareNew(rng: () => number, by?: number, goal?: number): DareState {
  const st = Array.from({ length: DARE.hits }, () => r3(rng));
  // подсказка: 1-2 раза за бой прямая, иначе отсекает один вариант из трёх
  const tip = st.map((s) => (rng() < 0.3 ? -1 : (s + 1 + Math.floor(rng() * 2)) % 3));
  return { st, tip, h: [], c: 0, ...(by ? { by } : {}), ...(goal ? { goal } : {}) };
}
export const dareSum = (x: DareState): number => x.h.reduce((a, b) => a + b, 0);
export const dareOver = (x: DareState): boolean => x.h.length >= DARE.hits;
export const dareTip = (x: DareState): string => {
  const i = x.h.length, s = STANCES[x.st[i]];
  return x.tip[i] < 0 ? s.t : s.not[x.tip[i]];
};
/** Удар k. Верно - полный урон и серия, иначе вскользь. */
export function dareHit(x: DareState, k: number, rng: () => number): { dmg: number; ok: boolean } {
  const ok = x.st[x.h.length] === k;
  const dmg = Math.round(((ok ? DARE.base * (1 + DARE.combo * x.c) : x.tip[x.h.length] === k ? DARE.block : DARE.miss)) * (0.9 + rng() * 0.2));
  x.c = ok ? x.c + 1 : 0;
  x.h.push(dmg);
  return { dmg, ok };
}
