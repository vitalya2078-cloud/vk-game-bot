// Календарь праздников: подвижные даты и ярмарки. Всё считается само, каждый год.
import { type EventDef, FAIR, FAIRS, fairTitle } from "./meta2.ts";
import { mskDay } from "./progress.ts";

const DAY = 86_400_000;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Православная Пасха, «ГГГГ-ММ-ДД». Верно для 1900-2099. */
export function easter(y: number): string {
  const d = (19 * (y % 19) + 15) % 30, e = (2 * (y % 4) + 4 * (y % 7) + 6 * d + 6) % 7;
  return ymd(Date.UTC(y, 2, 22 + d + e + 13));
}
/** Масленица: с понедельника по Прощёное воскресенье. */
export const maslenitsa = (y: number): [string, string] => [ymd(Date.parse(easter(y)) - 55 * DAY), ymd(Date.parse(easter(y)) - 49 * DAY)];

/** День матери: последнее воскресенье ноября. */
export function mothersDay(y: number): string {
  const t = Date.UTC(y, 10, 30);
  return ymd(t - new Date(t).getUTCDay() * DAY);
}
/** День программиста: 256-й день года. */
export const coderDay = (y: number): string => ymd(Date.UTC(y, 0, 256));

/** Ярмарка года: зимняя носит номер года, в котором кончается. */
function make(f: (typeof FAIRS)[number], year: number): EventDef {
  const { title, rest, ...d } = f;
  const [from, to] = f.key === "winter" ? [`${year - 1}-12-19`, `${year}-01-10`] : f.key === "hal" ? [`${year}-10-24`, `${year}-11-02`] : maslenitsa(year);
  const late = FAIR.to >= from && FAIR.to <= ymd(Date.parse(to) + 30 * DAY);
  return { ...d, ...(FAIR.dropChance > 0 ? { dropChance: FAIR.dropChance } : {}), id: `${f.key}${year % 100}`, year, from, to: late ? FAIR.to : to, prizes: [...rest.slice(0, 1), { id: "keeper", name: `🎖 Титул «${title[0]}${fairTitle(f.key, year) === "winter" ? "" : ` ${year}`}»`, cost: title[1], kind: "title", value: fairTitle(f.key, year), limit: 1 }, ...rest.slice(1)] };
}
/** Ярмарка, которая идёт сейчас, а если никакая - ближайшая впереди. */
export function fair(now: number): EventDef {
  const day = mskDay(now);
  const y = Number(day.slice(0, 4));
  return [y, y + 1].flatMap((n) => FAIRS.map((f) => make(f, n))).filter((e) => e.to >= day).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
}
/** Идёт ли ярмарка (по Москве, включительно). */
export const eventActive = (now: number): boolean => mskDay(now) >= fair(now).from;
/** Рождественские дни: на зимней ярмарке игрушек вдвое больше. */
export const yule = (now: number): boolean => /-(?:12-25|01-06|01-07)$/.test(mskDay(now));
/** «1 тыква», «3 тыквы», «5 тыкв». */
export function tokens(e: EventDef, n: number): string {
  const a = n % 100, b = n % 10;
  return e.token.forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b > 1 && b < 5 ? 1 : 2];
}
