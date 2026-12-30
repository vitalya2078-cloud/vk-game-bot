// Три стороны, карта войны и эпохи: правила и данные. Экраны - raskol.ts, база - g_war_*.

import { CLASSES, SLOTS } from "./content.ts";
import { addToInventory, counter, GameError, makeItem, Player, Rng, rollRarity, tierForLevel } from "./engine.ts";
import type { CounterKey } from "./meta.ts";
import { weekId } from "./event.ts";
import { mskDay } from "./progress.ts";
import { isNpc } from "./npc.ts";

const H = 3_600_000;
export interface Side { e: string; n: string; of: string; about: string; war: string; tasks: { k: CounterKey; n: number; t: string }[] }
export const SIDES: Side[] = [
  {
    e: "⚜", n: "Орден Рассвета", of: "Ордена", about: "Порядок, стены и честное слово. Орден хочет провести на новом берегу дороги и закон.", war: "держит строй",
    tasks: [{ k: "bosses", n: 1, t: "Одолеть босса любой земли" }, { k: "trial", n: 1, t: "Подняться в башню испытаний" }, { k: "kills", n: 12, t: "Очистить дороги: 12 побед" }],
  },
  {
    e: "🏴", n: "Вольница Семи Ветров", of: "Вольницы", about: "Капитаны, шулеры и беглые принцы. Вольнице нужен берег без хозяев и пошлин.", war: "бьёт с наскока",
    tasks: [{ k: "arena", n: 2, t: "Показать себя на арене: 2 боя" }, { k: "dice", n: 3, t: "Сыграть в таверне на золото: 3 раза" }, { k: "combo", n: 4, t: "Удивить врага: 4 связки в бою" }],
  },
  {
    e: "🌿", n: "Круг Корней", of: "Круга", about: "Друиды, травницы и те, кто слышит землю. Круг просит не трогать берег: он ещё не проснулся.", war: "заманивает в чащу",
    tasks: [{ k: "gather", n: 1, t: "Принести добычу с промысла" }, { k: "fish", n: 4, t: "Послушать реку: 4 заброса удочки" }, { k: "craft", n: 2, t: "Сварить два зелья из трав" }],
  },
];
export const WAR_LANDS = [
  "Маячный мыс", "Соляные холмы", "Гавань Семи Канатов", "Медные ворота", "Долина Звонов", "Ржавый брод",
  "Причал Облаков", "Хлебная гряда", "Мельница на краю", "Квартал Фонарей", "Площадь Тринадцати", "Мост над Расколом",
];
export const WAR = {
  level: 10, size: WAR_LANDS.length,
  /** вечерняя битва: часы по Москве, вылазок, очки за победу и поражение */
  from: 19, to: 21, hits: 5, win: 40, lose: 15,
  /** хозяину земли легче её удержать; отстающей стороне помогает новый берег */
  hold: 1.1, under: 0.08,
  /** бонус за каждую землю стороны; доблесть за день от обычных дел; дань за землю */
  bonus: 0.01, dayCap: 200, tribute: 8, task: 60,
};
export const RANKS = [
  { at: 0, n: "Новобранец" }, { at: 300, n: "Боец" }, { at: 1_000, n: "Знаменосец" }, { at: 2_500, n: "Сотник" }, { at: 5_000, n: "Воевода" }, { at: 9_000, n: "Легенда" },
];
export const rankOf = (pts: number): number => RANKS.reduce((r, x, i) => (pts >= x.at ? i : r), 0);

export const EPOCH = { from: 2973, weeks: 8, name: "Эпоха Раскола" };
export const epochOf = (now: number): number => Math.max(1, Math.floor((weekId(now) - EPOCH.from) / EPOCH.weeks) + 1);
/** Когда кончится эпоха: понедельник 00:00 по Москве. */
export const epochEnd = (now: number): number => ((EPOCH.from + epochOf(now) * EPOCH.weeks) * 7 - 3) * 24 * H - 3 * H;

/** День войны кончается с битвой, в 21:00: после неё очки идут уже в завтрашний счёт. */
export const warDay = (now: number): string => mskDay(now + (24 - WAR.to) * H);
const hour = (now: number) => new Date(now + 3 * H).getUTCHours();
export const battleOn = (now: number): boolean => hour(now) >= WAR.from && hour(now) < WAR.to;
export const battleWait = (now: number): number => {
  const t = now + 3 * H, day = Math.floor(t / (24 * H)) * 24 * H, at = day + WAR.from * H;
  return (at > t ? at : at + 24 * H) - t;
};

export interface WarState { owner: number[]; pts: number[][]; score: number[] }
export const emptyWar = (): WarState => ({ owner: WAR_LANDS.map((_, i) => i % 3), pts: WAR_LANDS.map(() => [0, 0, 0]), score: [0, 0, 0] });
export const landsOf = (w: WarState, k: number): number => w.owner.filter((x) => x === k).length;
/** Сила стороны на земле с учётом обороны и помощи отстающим. */
export function landPower(w: WarState, i: number, k: number): number {
  return w.pts[i][k] * (w.owner[i] === k ? WAR.hold : 1) * (1 + WAR.under * Math.max(0, WAR.size / 3 - landsOf(w, k)));
}
/** Кому достанется земля, если битва кончится сейчас. */
export function landWinner(w: WarState, i: number): number {
  let best = w.owner[i];
  for (let k = 0; k < 3; k++) if (landPower(w, i, k) > landPower(w, i, best)) best = k;
  return best;
}
/** Самая спорная земля для стороны: там её очки нужнее. */
export function hotLand(w: WarState, k: number): number {
  let best = 0, gap = Infinity;
  for (let i = 0; i < WAR.size; i++) {
    const foe = Math.max(...[0, 1, 2].filter((x) => x !== k).map((x) => landPower(w, i, x))), g = Math.abs(foe - landPower(w, i, k)) + (w.owner[i] === k ? 20 : 0);
    if (g < gap) [best, gap] = [i, g];
  }
  return best;
}

/** Служба герою: k - сторона, p - слава за эпоху, m - доблесть (тратится), l - земля для обычных дел. */
export interface Service {
  k: number; e: number; p: number; m: number; l: number;
  d?: string; n?: number; h?: number; tr?: 1; t?: { i: number; b: number; ok?: 1 };
  /** купленное за день */
  s?: Record<string, number>;
  /** земель у стороны: от них бонус */
  b?: number;
  /** итог прошлой эпохи, награда ждёт */
  r?: { e: number; p: number; k: number };
}
/** Сторона бота - по его номеру. */
export const sideOf = (p: Player): number | undefined => isNpc(p.id) ? p.id % 3 : p.data.fc?.k;

export function fcSync(p: Player, w: WarState | null, now: number): void {
  const f = p.data.fc;
  if (!f) return;
  const e = epochOf(now), d = warDay(now);
  if (f.e !== e) {
    if (f.p > 0) f.r = { e: f.e, p: f.p, k: f.k };
    f.e = e;
    f.p = 0;
  }
  if (f.d !== d) {
    f.d = d;
    f.n = 0;
    f.h = 0;
    delete f.tr;
    delete f.s;
    const i = Math.floor(Date.parse(d) / 86_400_000) % 3;
    f.t = { i, b: counter(p, SIDES[f.k].tasks[i].k) };
  }
  if (w) f.b = landsOf(w, f.k);
}
export const taskOf = (p: Player) => {
  const f = p.data.fc!, x = SIDES[f.k].tasks[f.t!.i];
  return { ...x, done: Math.min(x.n, counter(p, x.k) - f.t!.b), ok: !!f.t!.ok };
};
/** Обычные дела приносят стороне очки: сколько засчитано сейчас. */
export function serve(p: Player, pts: number): number {
  const f = p.data.fc;
  if (!f || pts <= 0) return 0;
  const n = Math.min(pts, Math.max(0, WAR.dayCap - (f.n ?? 0)));
  f.n = (f.n ?? 0) + n;
  f.p += n;
  f.m += n;
  return n;
}
export function join(p: Player, k: number, now: number): void {
  if (!SIDES[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (p.level < WAR.level) throw new GameError(`Стороны берут с ${WAR.level} уровня.`);
  const f = p.data.fc;
  if (f?.k === k) throw new GameError("Вы уже на этой стороне.");
  if (f && f.p > 0) throw new GameError("Клятву дают на эпоху. Сменить сторону можно в начале новой.");
  p.data.fc = { k, e: epochOf(now), p: 0, m: f?.m ?? 0, l: 0, ...(f?.r ? { r: f.r } : {}) };
  fcSync(p, null, now);
}

export const WAR_SHOP: Record<string, { b: string; t: string; cost: number; day: number; rank: number }> = {
  sh: { b: "💠 Осколки", t: "10 осколков для реликвий", cost: 150, day: 2, rank: 0 },
  st: { b: "🔮 Камень", t: "камень перемен", cost: 100, day: 2, rank: 0 },
  po: { b: "🧪 Зелья", t: "3 больших зелья", cost: 60, day: 2, rank: 0 },
  bx: { b: "🎁 Сундук", t: "вещь от редкой и выше", cost: 400, day: 1, rank: 1 },
};
export function warBuy(p: Player, id: string, rng: Rng): string {
  const f = p.data.fc, x = WAR_SHOP[id];
  if (!f || !x) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (rankOf(f.p) < x.rank) throw new GameError(`Нужно звание «${RANKS[x.rank].n}».`);
  if ((f.s?.[id] ?? 0) >= x.day) throw new GameError("На сегодня всё раскупили. Завтра привезут ещё.");
  if (f.m < x.cost) throw new GameError(`Не хватает доблести: нужно ${x.cost}, у вас ${f.m}.`);
  let got = x.t;
  if (id === "sh") (p.data.sh ??= { n: 0 }).n += 10;
  if (id === "st") p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
  if (id === "po") p.data.potions.big += 3;
  if (id === "bx") {
    const it = makeItem(p, rng, SLOTS[Math.floor(rng() * SLOTS.length)], p.level, tierForLevel(p.level), Math.max(2, rollRarity(rng, 2, p.level)), "own");
    if (!addToInventory(p, it)) throw new GameError("Сумка полна: освободите место.");
    got = it.name;
  }
  f.m -= x.cost;
  f.s = { ...f.s, [id]: (f.s?.[id] ?? 0) + 1 };
  return got;
}
/** Награда за прошлую эпоху: по званию. */
export const epochPrize = (rank: number, won: boolean) => ({ gems: rank * 4 + (won ? 5 : 0), shards: 20 + rank * 20, title: rank >= 3 });
export const clsE = (p: Player) => CLASSES[p.cls].emoji;
