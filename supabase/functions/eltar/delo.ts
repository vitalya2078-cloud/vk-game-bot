// «Своё дело»: правила и числа. Кроны есть у каждого, герой не нужен; на золото и кристаллы их не меняют.
// Доход копится не дольше CAP часов, цены растут быстрее дохода: так деньги не обесцениваются. Полгода игры считает tests/delo.test.ts.
import { GameError, type Rng } from "./engine.ts";
import { mskDay } from "./progress.ts";
import { seedRng } from "./riddles.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const D = {
  start: 100, shiftMs: HOUR, shifts: 10, catchMs: 3 * HOUR, cap: 8, capMan: 24,
  ration: 50, rationStep: 10, rationMax: 120,
  bankDay: 0.008, bankCap: 50_000, bankDays: 10,
  payOut: 2_000, payIn: 5_000, payFee: 0.05, payShifts: 20,
  lots: 5, lotMs: 3 * DAY, lotFee: 0.1, buyer: 0.5, shopUp: 1.3,
  wage: 0.15, man: 0.2, stages: 5, units: 5,
  wear: 10, wornOut: 20, repair: 0.25,
  artel: [5_000, 20_000, 60_000, 150_000, 400_000], artelBonus: 0.03, orderMin: 3, orderBonus: 0.1,
  barn: 72, asks: 3, levels: 3, levelPay: 0.25, levelCost: 0.6, hands: 40,
};

// ---------------- работы ----------------
export interface Job { k: string; e: string; n: string; need: number; pay: number; t: string; s: string[] }
export const JOBS: Job[] = [
  { k: "load", e: "📦", n: "Грузчик", need: 0, pay: 20, t: "просто и надёжно", s: ["Мешки кончились раньше, чем силы.", "Бочка укатилась, но недалеко.", "Ящик с надписью «не ронять» доехал целым."] },
  { k: "cart", e: "🐎", n: "Возчик", need: 15, pay: 28, t: "со своей повозкой на 20% больше", s: ["Дорога сухая, колёса не скрипят.", "Подвезли старушку, она оставила пирожок.", "Объехали лужу глубиной с колодец."] },
  { k: "herb", e: "🌿", n: "Травник", need: 35, pay: 34, t: "чаще находит вещи", s: ["Нашлась поляна, о которой никто не знал.", "Корень тянули втроём, как репку.", "Пчёлы были против, но договорились."] },
  { k: "pen", e: "📜", n: "Писарь", need: 70, pay: 46, t: "плата всегда ровная", s: ["Переписано двенадцать прошений, все о заборе.", "Клякса вышла красивой, решили оставить.", "Почерк похвалил сам староста."] },
  { k: "guard", e: "🛡", n: "Стражник", need: 120, pay: 58, t: "то густо, то пусто", s: ["Ночь прошла тихо, если не считать кота.", "Поймали вора. Вор попросил автограф.", "Ворота закрыты, ключ на месте."] },
  { k: "smith", e: "🔨", n: "Мастер", need: 200, pay: 72, t: "хорошая плата за ремесло", s: ["Заказчик ушёл довольный и вернулся с соседом.", "Подкова вышла счастливой.", "Починили мельничное колесо, вода пошла."] },
  { k: "trade", e: "⚖", n: "Купец", need: 320, pay: 90, t: "за каждое ваше дело ещё 5%", s: ["Продали снег зимой. Не спрашивайте как.", "Торговались час, расстались друзьями.", "Весы честные, покупатели удивлены."] },
];
const RANK_AT = [0, 10, 30, 60, 100, 150];
export const RANKS = ["новичок", "подмастерье", "умелец", "знаток", "старшина", "легенда ремесла"];
export const rankOf = (n: number): number => RANK_AT.filter((x) => n >= x).length - 1;
export const rankNext = (n: number): number => RANK_AT[rankOf(n) + 1] ?? 0;

// ---------------- ферма, бизнес, имущество ----------------
export interface Farm { k: string; e: string; n: string; cost: number; h: number }
export const FARM: Farm[] = [
  { k: "bed", e: "🥕", n: "Грядка", cost: 150, h: 2 }, { k: "hen", e: "🐔", n: "Курятник", cost: 500, h: 5 }, { k: "goat", e: "🐐", n: "Козий двор", cost: 1_200, h: 10 },
  { k: "bee", e: "🐝", n: "Пасека", cost: 3_000, h: 20 }, { k: "vine", e: "🍇", n: "Виноградник", cost: 8_000, h: 45 },
];
export interface Biz { k: string; e: string; n: string; cost: number; h: number; st: string[] }
export const BIZ: Biz[] = [
  { k: "stall", e: "🥧", n: "Лоток", cost: 1_000, h: 9, st: ["пирожки у ворот", "лоток с навесом", "две торговки", "ряд на рынке", "пироги на весь город"] },
  { k: "bake", e: "🥖", n: "Пекарня", cost: 5_000, h: 40, st: ["печь во дворе", "лавка с вывеской", "пекарня на площади", "хлебный ряд", "поставщик двора"] },
  { k: "mill", e: "🌬", n: "Мельница", cost: 12_000, h: 85, st: ["старый жёрнов", "мельница у ручья", "два колеса", "мучной двор", "хозяин помола"] },
  { k: "iron", e: "⚒", n: "Литейня", cost: 30_000, h: 190, st: ["горн под навесом", "малая литейня", "цех с мехами", "литейный двор", "железный дом"] },
  { k: "tavern", e: "🍺", n: "Трактир", cost: 75_000, h: 430, st: ["три стола", "зал с очагом", "постоялый двор", "дом у тракта", "трактир на весь край"] },
  { k: "yard", e: "⚓", n: "Верфь", cost: 200_000, h: 1_000, st: ["сарай и лодки", "малый причал", "сухой док", "верфь", "верфь короны"] },
];
export interface Prop { k: string; e: string; n: string; cost: number; t: string; go?: { h: number; pay: number; t: string }; up?: string[]; rent?: number; all?: number }
export const PROPS: Prop[] = [
  { k: "wagon", e: "🛒", n: "Повозка", cost: 2_000, t: "возит грузы", go: { h: 4, pay: 150, t: "В рейс" }, up: ["кованые колёса", "крытый кузов", "вторая лошадь"] },
  { k: "house", e: "🏘", n: "Доходный дом", cost: 9_000, t: "жильцы платят каждый час", rent: 60 },
  { k: "boat", e: "⛵", n: "Ладья", cost: 15_000, t: "ходит по реке с товаром", go: { h: 8, pay: 900, t: "В плавание" }, up: ["просмолённый борт", "новый парус", "просторный трюм"] },
  { k: "ship", e: "🚢", n: "Корабль", cost: 60_000, t: "уходит за море на сутки", go: { h: 24, pay: 4_200, t: "За море" }, up: ["медная обшивка", "третья мачта", "опытный лоцман"] },
  { k: "manor", e: "🏡", n: "Усадьба", cost: 90_000, t: "к любому доходу 5%", all: 0.05 },
  { k: "castle", e: "🏰", n: "Замок", cost: 400_000, t: "к любому доходу 10% и почёт", all: 0.1 },
];

// ---------------- вещи ----------------
export interface Thing { k: string; e: string; n: string; v: number; t?: string; use?: number; set?: number }
export const TOOLS: Thing[] = [
  { k: "glove", e: "🧤", n: "Рукавицы", v: 180, use: 30, t: "смена +15%" }, { k: "rod", e: "🎣", n: "Складная удочка", v: 220, use: 20, t: "улов +25%" },
  { k: "crate", e: "🧺", n: "Плетёный короб", v: 260, use: 20, t: "сбор с фермы +10%" }, { k: "kit", e: "🧰", n: "Набор плотника", v: 400, use: 6, t: "ремонт дешевле на 30%" },
];
export const SETS = ["Берег", "Старина", "Диковины"];
export const RARE: Thing[] = [
  { k: "shell", e: "🐚", n: "Поющая ракушка", v: 60, set: 0 }, { k: "amber", e: "🟠", n: "Янтарь с мошкой", v: 150, set: 0 }, { k: "scope", e: "🔭", n: "Подзорная труба", v: 400, set: 0 }, { k: "pearl", e: "⚪", n: "Лунная жемчужина", v: 1_200, set: 0 },
  { k: "penny", e: "🟤", n: "Стёртый медяк", v: 50, set: 1 }, { k: "key", e: "🗝", n: "Ключ без замка", v: 140, set: 1 }, { k: "watch", e: "⏱", n: "Часы с гравировкой", v: 450, set: 1 }, { k: "ring", e: "💍", n: "Перстень с гербом", v: 1_500, set: 1 },
  { k: "globe", e: "🔮", n: "Шар с метелью", v: 80, set: 2 }, { k: "music", e: "🎶", n: "Музыкальная шкатулка", v: 200, set: 2 }, { k: "bird", e: "🐦", n: "Заводная птица", v: 600, set: 2 }, { k: "stars", e: "🌌", n: "Карта звёзд", v: 2_000, set: 2 },
];
export const THINGS: Record<string, Thing> = Object.fromEntries([...TOOLS, ...RARE].map((x) => [x.k, x]));
export const SET_ALL = 0.03;

// ---------------- улов ----------------
export const FISH: [w: number, pay: number, e: string, t: string][] = [
  [14, 4, "👢", "Старый сапог. Левый"], [30, 14, "🐟", "Плотва, на уху хватит"], [26, 26, "🐠", "Полосатый окунь"], [16, 44, "🐡", "Щука с характером"],
  [9, 75, "🐋", "Сом размером с лодку"], [5, 140, "📦", "Сундучок со дна"],
];

// ---------------- день ----------------
type Mod = "catch" | "farm" | "biz" | "shift" | "trip" | "repair" | "shop";
export const NEWS: { e: string; t: string; m?: Mod; x: number }[] = [
  { e: "🎪", t: "На площади ярмарка: смены дороже на 20%", m: "shift", x: 1.2 }, { e: "🌧", t: "Тёплый дождь: ферма даёт на 25% больше", m: "farm", x: 1.25 },
  { e: "🌊", t: "Рыба пошла косяком: улов богаче на 30%", m: "catch", x: 1.3 }, { e: "🎺", t: "Приехал посол со свитой: бизнес даёт на 20% больше", m: "biz", x: 1.2 },
  { e: "🍃", t: "Попутный ветер: рейсы выгоднее на 25%", m: "trip", x: 1.25 }, { e: "🪵", t: "Лес подешевел: ремонт дешевле на 30%", m: "repair", x: 0.7 },
  { e: "🏷", t: "День скидок: в лавке вещи дешевле на 20%", m: "shop", x: 0.8 }, { e: "☁", t: "Обычный тихий день", x: 1 },
];
export const dayNum = (now: number): number => Math.floor((now + 3 * HOUR) / DAY);
export const newsOf = (now: number) => NEWS[Math.floor(seedRng(dayNum(now) * 7919 + 5)() * NEWS.length)];
export const mod = (now: number, m: Mod): number => { const n = newsOf(now); return n.m === m ? n.x : 1; };

/** Случай дня: верные кроны или риск. В убытке не остаётся никто. */
export const CASES: { t: string; a: string; b: string; ok: string; no: string }[] = [
  { t: "Заезжий купец просится на ночлег.", a: "Взять плату", b: "Пустить даром", ok: "Утром на подоконнике нашёлся подарок.", no: "Утром купца и след простыл. Зато кровать заправил." },
  { t: "Сосед продаёт запертый ларец. Ключа нет.", a: "Перепродать", b: "Вскрыть", ok: "Внутри и правда кое-что было.", no: "Внутри второй ларец. В нём третий. Пусто." },
  { t: "Мальчишка принёс карту с крестиком.", a: "Продать карту", b: "Пойти копать", ok: "Крестик не соврал!", no: "Крестиком была отмечена кузня. Вкусных пирожков у кузнеца не водится." },
  { t: "Ваш товар хвалят на площади.", a: "Продать сразу", b: "Ждать цены", ok: "К вечеру цену подняли втрое.", no: "К вечеру пошёл дождь, и все разошлись." },
  { t: "Бард предлагает сложить о вас песню.", a: "Позвать гостей", b: "Заказать балладу", ok: "Песню запел весь город.", no: "Рифма к вашему имени так и не нашлась." },
  { t: "На реке застряла баржа с товаром.", a: "Помочь за плату", b: "Помочь за долю", ok: "Доля вышла царской.", no: "На барже везли солому. Доля вам положена." },
  { t: "Коллекционер ищет старую вещицу.", a: "Дать совет", b: "Искать вместе", ok: "Нашли сразу две, одна ваша.", no: "Нашли только пыль. Много пыли." },
  { t: "Староста просит взаймы людей на день.", a: "Дать за плату", b: "Дать за услугу", ok: "Староста долг помнит и вернул с лихвой.", no: "Староста сказал спасибо. Два раза." },
];

/** pr.t - когда вернётся; pr.w - износ, 100 - как новое. st, man - бизнес. */
export interface Me {
  /** сколько смен всего */ n?: number; job?: string; sk?: Record<string, number>; sh?: { t: number; d: string; n: number };
  ct?: number; cs?: { d: number; n: number }; ra?: { d: number; n: number };
  f?: Record<string, number>; ft?: number; b?: Record<string, { s: number; m?: 1 }>; bt?: number;
  /** gr - урожай в амбаре */ gr?: number; pr?: Record<string, { w: number; t?: number; l?: number }>; it?: Record<string, number>; use?: Record<string, number>;
  bk?: { n: number; t: number }; cz?: number; sp?: { d: number; k: string[] }; pat?: number;
  out?: { d: string; n: number }; in?: { d: string; n: number }; sold?: { k: string; n: number }[];
}
export interface Purse { cash: number; data: Me }

// ---------------- чистые правила ----------------
const by = <T extends { k: string }>(l: T[], k: string): T => { const x = l.find((i) => i.k === k); if (!x) throw new GameError("Эта кнопка уже не работает. Откройте экран заново."); return x; };
export const have = (m: Me, k: string): number => m.it?.[k] ?? 0;
export const give = (m: Me, k: string, n = 1): void => { const i = m.it ??= {}; i[k] = (i[k] ?? 0) + n; if (i[k] <= 0) delete i[k]; };
export const setDone = (m: Me, s: number): boolean => RARE.filter((x) => x.set === s).every((x) => have(m, x.k) > 0);
/** Прибавка к любому доходу от фермы, бизнеса и жильцов. */
export const allBonus = (m: Me): number => 1 + PROPS.reduce((s, x) => s + (x.all && m.pr?.[x.k] ? x.all : 0), 0) + SETS.filter((_, i) => setDone(m, i)).length * SET_ALL;
export const farmCost = (x: Farm, n: number): number => Math.round(x.cost * 1.35 ** n / 10) * 10;
export const bizHour = (x: Biz, s: number): number => Math.round(x.h * (1 + 0.6 * (s - 1)));
export const stageCost = (x: Biz, s: number): number => Math.round(x.cost * 0.8 * s);
export const manCost = (x: Biz): number => Math.round(x.cost * D.man);
export const farmHour = (m: Me): number => FARM.reduce((s, x) => s + (m.f?.[x.k] ?? 0) * x.h, 0);
export const patronCost = (n: number): number => Math.round(5_000 * 1.6 ** n / 100) * 100;
/** Доход в час без событий дня: ферма, бизнес, жильцы. */
export const hourly = (m: Me): number => Math.round((farmHour(m) + BIZ.reduce((s, x) => { const b = m.b?.[x.k]; return s + (b ? bizHour(x, b.s) * (b.m ? 1 - D.wage : 1) : 0); }, 0) + rent(m)) * allBonus(m));
const rent = (m: Me): number => PROPS.reduce((s, x) => s + (x.rent && m.pr?.[x.k] ? x.rent : 0), 0);
const hrs = (t: number | undefined, now: number, cap: number): number => (t === undefined ? 0 : Math.max(0, Math.min(cap, (now - t) / HOUR)));
export const farmDue = (m: Me, now: number): number => Math.floor(farmHour(m) * hrs(m.ft, now, D.cap) * allBonus(m) * mod(now, "farm") * ((m.use?.crate ?? 0) > 0 || have(m, "crate") ? 1.1 : 1));
export const bizDue = (m: Me, now: number): number => Math.floor(((BIZ.reduce((s, x) => { const b = m.b?.[x.k]; return s + (b ? bizHour(x, b.s) * hrs(m.bt, now, b.m ? D.capMan : D.cap) * (b.m ? 1 - D.wage : 1) : 0); }, 0)) * mod(now, "biz") + rent(m) * hrs(m.bt, now, D.cap)) * allBonus(m));

/** Инструмент работает, пока есть: каждое дело тратит одно применение. */
function tool(m: Me, k: string, x: number): number {
  const u = m.use ??= {};
  if (!u[k]) { if (!have(m, k)) return 1; give(m, k, -1); u[k] = THINGS[k].use!; }
  if (--u[k] <= 0) delete u[k];
  return x;
}
/** Случайная вещь: дешёвые чаще. */
export function find(rng: Rng): string {
  const w = RARE.map((x) => 1 / x.v), s = w.reduce((a, b) => a + b, 0);
  let r = rng() * s;
  for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return RARE[i].k;
  return RARE[0].k;
}
export function spend(p: Purse, n: number): void {
  if (p.cash < n) throw new GameError(`Не хватает крон: нужно ${n.toLocaleString("ru-RU").replace(/\s/g, " ")} 💰, у вас ${p.cash.toLocaleString("ru-RU").replace(/\s/g, " ")}.`);
  p.cash -= n;
}
const span = (ms: number): string => { const m = Math.max(1, Math.ceil(ms / 60_000)); return m < 60 ? `${m} мин.` : `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин.` : "."}`; };
export { span };

export const shiftWait = (m: Me, now: number): number => {
  if (m.sh?.d === mskDay(now) && m.sh.n >= D.shifts) return (dayNum(now) + 1) * DAY - 3 * HOUR - now;
  return Math.max(0, (m.sh?.t ?? 0) + D.shiftMs - now);
};
export const jobOf = (m: Me): Job => JOBS.find((x) => x.k === m.job) ?? JOBS[0];
/** Смена. bonus - прибавка артели беседы. */
export function shift(p: Purse, now: number, rng: Rng, bonus = 0): { pay: number; job: Job; say: string; item?: string; up?: string; open?: Job; left: number } {
  const m = p.data, wait = shiftWait(m, now), day = mskDay(now);
  if (wait > 0) throw new GameError(m.sh?.d === day && m.sh.n >= D.shifts ? `Сегодня уже ${D.shifts} смен, пора отдыхать. Завтра снова в дело.` : `Передохните: следующая смена через ${span(wait)}`);
  const job = jobOf(m), sk = m.sk ??= {}, was = sk[job.k] ?? 0, r = rankOf(was);
  const luck = job.k === "pen" ? 1 : job.k === "guard" ? 0.4 + rng() * 1.3 : 0.85 + rng() * 0.3;
  let pay = job.pay * (1 + 0.08 * r) * luck * mod(now, "shift") * (1 + bonus) * tool(m, "glove", 1.15);
  if (job.k === "cart" && m.pr?.wagon) pay *= 1.2;
  if (job.k === "trade") pay *= 1 + 0.05 * Object.keys(m.b ?? {}).length;
  pay = Math.round(pay);
  p.cash += pay;
  sk[job.k] = was + 1;
  const n = m.n = (m.n ?? 0) + 1;
  m.sh = { t: now, d: day, n: (m.sh?.d === day ? m.sh.n : 0) + 1 };
  const item = rng() < (job.k === "herb" ? 0.12 : 0.04) ? find(rng) : undefined;
  if (item) give(m, item);
  return { pay, job, say: job.s[Math.floor(rng() * job.s.length)], item, up: rankOf(was + 1) > r ? RANKS[r + 1] : undefined, open: JOBS.find((x) => x.need === n && n > 0), left: D.shifts - m.sh.n };
}
export const catchWait = (m: Me, now: number): number => Math.max(0, (m.ct ?? 0) + D.catchMs - now);
export function fish(p: Purse, now: number, rng: Rng, bonus = 0): { pay: number; e: string; t: string; item?: string; days: number } {
  const m = p.data, wait = catchWait(m, now), d = dayNum(now);
  if (wait > 0) throw new GameError(`Рыба пока не клюёт. Забросьте снова через ${span(wait)}`);
  const cs = m.cs = m.cs?.d === d ? m.cs : { d, n: m.cs?.d === d - 1 ? m.cs.n + 1 : 1 };
  let r = rng() * FISH.reduce((s, x) => s + x[0], 0), i = 0;
  while ((r -= FISH[i][0]) >= 0 && i < FISH.length - 1) i++;
  const [, base, e, t] = FISH[i], pay = Math.round(base * Math.min(1.5, 1 + 0.05 * (cs.n - 1)) * mod(now, "catch") * (1 + bonus) * tool(m, "rod", 1.25));
  p.cash += pay;
  m.ct = now;
  const item = rng() < 0.05 ? find(rng) : undefined;
  if (item) give(m, item);
  return { pay, e, t, item, days: cs.n };
}
export const rationReady = (m: Me, now: number): boolean => m.ra?.d !== dayNum(now);
export function ration(p: Purse, now: number): { pay: number; n: number } {
  const m = p.data, d = dayNum(now);
  if (m.ra?.d === d) throw new GameError("Сегодняшний паёк уже у вас. Следующий после полуночи.");
  const n = m.ra?.d === d - 1 ? m.ra.n + 1 : 1, pay = Math.min(D.rationMax, D.ration + D.rationStep * (n - 1));
  m.ra = { d, n };
  p.cash += pay;
  return { pay, n };
}
/** Забрать с фермы и из бизнеса. Перед любой покупкой тоже: новое не считает прошлые часы. */
export function reapFarm(p: Purse, now: number): number {
  const m = p.data, n = farmDue(m, now);
  if (n > 0) { tool(m, "crate", 1); p.cash += n; }
  if (farmHour(m) && (n > 0 || m.ft === undefined)) m.ft = now;
  return n;
}
export function reapBiz(p: Purse, now: number): number {
  const m = p.data, n = bizDue(m, now);
  p.cash += n;
  if (n > 0 || m.bt === undefined) m.bt = now;
  return n;
}
/** Цена урожая на рынке, в процентах: своя каждый день, одна на весь Эльтар. Скупщик у ворот всегда даёт 100. */
export const PRICES = [70, 80, 90, 95, 100, 105, 115, 130, 150];
export const cropPrice = (now: number): number => PRICES[Math.floor(seedRng(dayNum(now) * 4243 + 11)() * PRICES.length)];
export const barnCap = (m: Me): number => Math.round(farmHour(m) * D.barn);
/** Урожай в амбар вместо продажи. Что не влезло, остаётся на грядках. */
export function store(p: Purse, now: number): number {
  const m = p.data, due = farmDue(m, now), room = barnCap(m) - (m.gr ?? 0);
  if (!due) throw new GameError("Пока собирать нечего.");
  if (due > room) throw new GameError(room > 0 ? `В амбаре осталось места на ${room}, а урожая ${due}. Продайте запас.` : "Амбар полон. Продайте запас.");
  tool(m, "crate", 1);
  m.gr = (m.gr ?? 0) + due;
  m.ft = now;
  return due;
}
export function sellBarn(p: Purse, now: number): number {
  const n = Math.floor((p.data.gr ?? 0) * cropPrice(now) / 100);
  if (!n) throw new GameError("В амбаре пусто.");
  p.cash += n;
  delete p.data.gr;
  return n;
}
export function buyFarm(p: Purse, k: string, now: number): Farm {
  const x = by(FARM, k), f = p.data.f ??= {}, n = f[k] ?? 0;
  if (n >= D.units) throw new GameError(`${x.n}: больше ${D.units} не поместится.`);
  reapFarm(p, now);
  spend(p, farmCost(x, n));
  f[k] = n + 1;
  p.data.ft = now;
  return x;
}
export function buyBiz(p: Purse, k: string, now: number): { x: Biz; s: number } {
  const x = by(BIZ, k), b = p.data.b ??= {}, s = b[k]?.s ?? 0;
  if (s >= D.stages) throw new GameError("Лучше уже некуда: это высшая ступень.");
  reapBiz(p, now);
  spend(p, s ? stageCost(x, s) : x.cost);
  b[k] = { ...b[k], s: s + 1 };
  p.data.bt = now;
  return { x, s: s + 1 };
}
export function hire(p: Purse, k: string, now: number): Biz {
  const x = by(BIZ, k), b = p.data.b?.[k];
  if (!b) throw new GameError("Сначала откройте это дело.");
  if (b.m) throw new GameError("Управляющий здесь уже есть.");
  reapBiz(p, now);
  spend(p, manCost(x));
  b.m = 1;
  p.data.bt = now;
  return x;
}
export function buyProp(p: Purse, k: string, now: number): Prop {
  const x = by(PROPS, k), pr = p.data.pr ??= {};
  if (pr[k]) throw new GameError(`${x.n} у вас уже есть.`);
  reapFarm(p, now);
  reapBiz(p, now);
  spend(p, x.cost);
  pr[k] = { w: 100 };
  p.data.bt = now;
  return x;
}
export const repairCost = (m: Me, x: Prop, now: number): number => Math.ceil(x.cost * D.repair * (100 - (m.pr?.[x.k]?.w ?? 100)) / 100 * mod(now, "repair") * ((m.use?.kit ?? 0) > 0 || have(m, "kit") ? 0.7 : 1));
export function repair(p: Purse, k: string, now: number): number {
  const x = by(PROPS, k), y = p.data.pr?.[k];
  if (!y || y.w >= 100) throw new GameError("Чинить пока нечего.");
  if (y.t !== undefined) throw new GameError("Сначала дождитесь возвращения.");
  const n = repairCost(p.data, x, now);
  spend(p, n);
  tool(p.data, "kit", 1);
  y.w = 100;
  return n;
}
/** Рейс приносит на четверть больше за каждую ступень. */
export const tripPay = (x: Prop, l = 0): number => Math.round((x.go?.pay ?? 0) * (1 + D.levelPay * l));
export const levelCost = (x: Prop, l: number): number => Math.round(x.cost * D.levelCost * (l + 1) / 100) * 100;
export function upgrade(p: Purse, k: string): { x: Prop; l: number } {
  const x = by(PROPS, k), y = p.data.pr?.[k], l = y?.l ?? 0;
  if (!y || !x.up) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (y.t !== undefined) throw new GameError("Сначала дождитесь возвращения.");
  if (l >= D.levels) throw new GameError("Лучше уже некуда.");
  spend(p, levelCost(x, l));
  y.l = l + 1;
  return { x, l: l + 1 };
}
export function trip(p: Purse, k: string, now: number): Prop {
  const x = by(PROPS, k), y = p.data.pr?.[k];
  if (!y || !x.go) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (y.t !== undefined) throw new GameError(y.t > now ? `Ещё в пути. Вернётся через ${span(y.t - now)}` : "Уже вернулись, встречайте.");
  if (y.w <= D.wornOut) throw new GameError(`${x.n}: пора чинить, иначе не доедет.`);
  y.t = now + x.go.h * HOUR;
  return x;
}
export function meet(p: Purse, k: string, now: number, rng: Rng): { x: Prop; pay: number; item?: string } {
  const x = by(PROPS, k), y = p.data.pr?.[k];
  if (!y || y.t === undefined || !x.go) throw new GameError("Встречать пока некого.");
  if (y.t > now) throw new GameError(`Ещё в пути. Вернётся через ${span(y.t - now)}`);
  const pay = Math.round(tripPay(x, y.l) * (0.9 + rng() * 0.2) * mod(now, "trip"));
  delete y.t;
  y.w = Math.max(0, y.w - D.wear);
  p.cash += pay;
  const item = rng() < 0.08 ? find(rng) : undefined;
  if (item) give(p.data, item);
  return { x, pay, item };
}
export const interest = (m: Me, now: number): number => (m.bk ? Math.floor(Math.min(m.bk.n, D.bankCap) * D.bankDay * Math.min(D.bankDays, Math.max(0, (now - m.bk.t) / DAY))) : 0);
/** n > 0 положить, n < 0 взять. Проценты прибавляются к вкладу. */
export function bank(p: Purse, n: number, now: number): void {
  const add = interest(p.data, now), b = { n: (p.data.bk?.n ?? 0) + add, t: now };
  if (n > 0) spend(p, n);
  else { if (b.n < -n) throw new GameError("Столько у казначея нет."); p.cash -= n; }
  b.n += n;
  if (b.n > 0) p.data.bk = b; else delete p.data.bk;
}
export const caseOf = (u: number, now: number): number => Math.floor(seedRng((dayNum(now) * 31 + u) % 1_000_000_007)() * CASES.length);
export const caseHour = (m: Me): number => Math.max(20, hourly(m));
export function decide(p: Purse, u: number, risk: boolean, now: number, rng: Rng): { pay: number; item?: string; say: string } {
  const m = p.data, d = dayNum(now), c = CASES[caseOf(u, now)];
  if (m.cz === d) throw new GameError("Сегодня вы уже решили. Завтра будет новый случай.");
  m.cz = d;
  if (!risk) { const pay = Math.round(caseHour(m) * 1.5); p.cash += pay; return { pay, say: "Верные кроны в кармане." }; }
  if (rng() >= 0.5) return { pay: 0, say: c.no };
  if (rng() < 0.4) { const item = find(rng); give(m, item); return { pay: 0, item, say: c.ok }; }
  const pay = Math.round(caseHour(m) * 3.2);
  p.cash += pay;
  return { pay, say: c.ok };
}
/** Три редкости дня в лавке: у каждого свои. */
export function shopOf(u: number, now: number): string[] {
  const r = seedRng((dayNum(now) * 97 + u * 13) % 1_000_000_007), out = new Set<string>();
  while (out.size < 3) out.add(find(r));
  return [...out];
}
export const shopPrice = (k: string, now: number): number => Math.round(THINGS[k].v * (THINGS[k].use ? 1 : D.shopUp) * mod(now, "shop"));
export function buyThing(p: Purse, u: number, k: string, now: number): Thing {
  const x = THINGS[k], d = dayNum(now);
  if (!x || (!x.use && !shopOf(u, now).includes(k))) throw new GameError("Этой вещи сегодня нет в лавке.");
  const sp = p.data.sp = p.data.sp?.d === d ? p.data.sp : { d, k: [] };
  if (!x.use && sp.k.includes(k)) throw new GameError("Такая была одна, и она уже ваша.");
  spend(p, shopPrice(k, now));
  if (!x.use) sp.k.push(k);
  give(p.data, k);
  return x;
}
export function sellThing(p: Purse, k: string): number {
  if (!have(p.data, k) || !THINGS[k]) throw new GameError("Такой вещи у вас нет.");
  const n = Math.floor(THINGS[k].v * D.buyer);
  give(p.data, k, -1);
  p.cash += n;
  return n;
}
export function patron(p: Purse): number {
  const n = patronCost(p.data.pat ?? 0);
  spend(p, n);
  p.data.pat = (p.data.pat ?? 0) + 1;
  return n;
}
/** Всё нажитое: кроны, вклад и цена того, что куплено. */
export function worth(p: Purse): number {
  const m = p.data;
  let s = p.cash + (m.bk?.n ?? 0);
  for (const x of FARM) for (let i = 0; i < (m.f?.[x.k] ?? 0); i++) s += farmCost(x, i);
  for (const x of BIZ) { const b = m.b?.[x.k]; if (b) { s += x.cost + (b.m ? manCost(x) : 0); for (let i = 1; i < b.s; i++) s += stageCost(x, i); } }
  for (const x of PROPS) { const y = m.pr?.[x.k]; if (y) { s += x.cost; for (let i = 0; i < (y.l ?? 0); i++) s += levelCost(x, i); } }
  s += m.gr ?? 0;
  for (const [k, n] of Object.entries(m.it ?? {})) s += (THINGS[k]?.v ?? 0) * n;
  for (let i = 0; i < (m.pat ?? 0); i++) s += patronCost(i);
  return Math.round(s);
}
export const TITLES: [number, string, string][] = [[0, "🚶", "Прохожий"], [1_000, "🏠", "Горожанин"], [10_000, "🧺", "Лавочник"], [50_000, "⚖", "Купец"], [200_000, "🎩", "Богатей"], [750_000, "👑", "Воротила"], [2_500_000, "🌟", "Хозяин города"]];
export const titleOf = (w: number) => TITLES.findLast(([n]) => w >= n)!;
export const artelLevel = (sum: number): number => D.artel.filter((x) => sum >= x).length;
export const orderGoal = (l: number): number => 40 + 10 * l;
export const orderPay = (l: number): number => 150 + 50 * l;
