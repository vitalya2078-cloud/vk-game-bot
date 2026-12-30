// Темы и цена вопросов викторины беседы. Цена растёт со сложностью: 100 - лёгкий, 200 - средний, 300 - трудный.
// Номера - места вопросов в BANK (quizbank.ts): банк разложен по темам подряд. Новый вопрос в BANK дописывать в конец и сюда.
import { BANK } from "./quizbank.ts";

export interface QuizTopic { k: string; e: string; n: string; r: [number, number][] }
export const TOPICS: QuizTopic[] = [
  { k: "geo", e: "🌍", n: "География", r: [[0, 35], [241, 251]] },
  { k: "sci", e: "🔬", n: "Наука и космос", r: [[36, 61], [185, 195], [209, 214]] },
  { k: "nat", e: "🐾", n: "Природа", r: [[62, 94]] },
  { k: "book", e: "📚", n: "Книги и сказки", r: [[104, 136]] },
  { k: "art", e: "🎨", n: "Искусство и спорт", r: [[137, 162]] },
  { k: "hist", e: "🏛", n: "История и мифы", r: [[163, 184]] },
  { k: "misc", e: "🎲", n: "Разное", r: [[95, 103], [196, 208], [215, 240], [252, 259]] },
];
/** Трудные (300) и лёгкие (100); остальные - 200. */
const HARD = new Set([4, 5, 6, 8, 10, 19, 44, 46, 48, 55, 56, 60, 61, 67, 85, 90, 102, 111, 115, 116, 118, 130, 134, 135, 136, 138, 139, 140, 141, 143, 147, 153, 165, 166, 174, 176, 179, 181, 194, 198, 208, 210, 211, 212, 221, 225, 226, 227, 230, 231, 232, 233, 234, 239, 247, 248, 249, 251, 257]);
const EASY = new Set([1, 2, 3, 7, 9, 14, 17, 25, 27, 28, 29, 30, 32, 39, 40, 41, 43, 45, 52, 63, 64, 65, 69, 73, 74, 75, 76, 77, 78, 79, 82, 86, 87, 91, 92, 93, 94, 97, 98, 100, 103, 104, 119, 121, 122, 125, 127, 129, 132, 145, 146, 155, 156, 158, 185, 187, 188, 190, 192, 193, 196, 197, 201, 202, 205, 209, 213, 216, 217, 228, 229, 237, 240, 242, 244, 253, 255]);
export const PRICES = [100, 200, 300] as const;

export const priceOf = (i: number): number => (HARD.has(i) ? 300 : EASY.has(i) ? 100 : 200);
export const topicOf = (i: number): QuizTopic => TOPICS.find((t) => t.r.some(([a, b]) => i >= a && i <= b)) ?? TOPICS[TOPICS.length - 1];
/** Номера вопросов темы (или всех) с этой ценой (или любой). */
export function pool(topic?: string, price?: number): number[] {
  return [...BANK.keys()].filter((i) => (!topic || topicOf(i).k === topic) && (!price || priceOf(i) === price));
}
/** «география», «наука», «300» в тексте команды. */
export function parseChoice(words: string[]): { topic?: string; price?: number } {
  const out: { topic?: string; price?: number } = {};
  for (const w of words) {
    const p = Number(w);
    if (PRICES.includes(p as 100)) out.price = p;
    const t = TOPICS.find((x) => x.n.toLowerCase().replace(/ё/g, "е").split(" ").some((y) => y.length > 3 && w.length > 3 && y.startsWith(w.slice(0, 5))));
    if (t) out.topic = t.k;
  }
  return out;
}
