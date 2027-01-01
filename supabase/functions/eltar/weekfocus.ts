// Неделя Эльтара: каждую неделю (с понедельника по Москве) один готовый режим становится главным и платит в полтора раза больше.
// Режимы чередуются по кругу. Множитель только у одного режима и только на эту неделю, копить на потом нечего:
// промысел считается в момент сбора, подземелье - в момент награды.

export interface Focus { id: "gather" | "dungeon"; e: string; name: string; about: string }

export const WEEK_FOCUS: Focus[] = [
  { id: "gather", e: "⛏", name: "Неделя промысла", about: "руды и трав с промысла в полтора раза больше" },
  { id: "dungeon", e: "🕳", name: "Неделя подземелий", about: "опыта и золота за подземелья в полтора раза больше" },
];
export const WEEK_K = 1.5;

const DAY = 86_400_000, MSK = 3 * 3_600_000;
/** Номер недели с понедельника по Москве (1 января 1970 - четверг). */
export const weekIndex = (now: number): number => Math.floor((Math.floor((now + MSK) / DAY) + 3) / 7);
export const weekFocus = (now: number): Focus => WEEK_FOCUS[weekIndex(now) % WEEK_FOCUS.length];
/** Множитель награды режима сейчас. */
export const focusK = (id: Focus["id"], now: number): number => (weekFocus(now).id === id ? WEEK_K : 1);
/** Строка для экранов: что главное на этой неделе. */
export const focusLine = (now: number): string => {
  const f = weekFocus(now);
  return `${f.e} ${f.name}: ${f.about}.`;
};
