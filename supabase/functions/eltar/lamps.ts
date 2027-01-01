// Событие «Город без фонарщика» по повести «Сорок три фонаря»: все беседы и игроки вместе зажигают 43 фонаря.
// Каждую ночь Летописец считает зажигавших за прошлый день (писали в беседах не меньше LAMPS.min сообщений
// или заходили в игру в личке) и зажигает до LAMPS.perDay фонарей: по одному на каждые LAMPS.per человек.
// Каждые два фонаря открывают страницу - серию сериала. Когда горят все 43, героям, кто зажигал не меньше
// LAMPS.need дней, - титул «Фонарщик». Состояние - kv «lamps»: { lit, d: последний посчитанный день, end }.

import type { View } from "./bot.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { fmt, type Payload, btn, inline } from "./vk.ts";

export const LAMPS = { all: 43, perDay: 3, per: 5, min: 5, need: 5, from: "2027-01-01" };

/** Страницы: номер серии, название и пара слов без развязки. Открывается страница k, когда горят 2k фонарей. */
export const PAGES: [string, string][] = [
  ["Сорок три", "В городе не горит ни один фонарь, и никто не помнит, кто их зажигал."],
  ["Угловой стол", "Дарья накрывает стол для того, кого никто не ждёт."],
  ["Два пряника", "Рута держит два пряника и говорит, что брата у неё нет."],
  ["Лампа в окне", "Тёплая чашка, зарубки на косяке и тетрадь фонарщика."],
  ["Лоскут", "Вещи уплывают по реке, а с того берега зовёт знакомый голос."],
  ["Пустые строки", "В книге имён двадцать пустых строк."],
  ["Большая вода", "Давний договор с рекой, записанный на обороте меню."],
  ["На середине реки", "Паром, песня и буквы, которые уходят под воду."],
  ["Плата", "Лодочница берёт не деньги, а правду."],
  ["Город без имён", "На том берегу девочка рисует дверь."],
  ["Вам посветить?", "Фонарщик нашёлся, но не узнаёт своих."],
  ["Первая", "Суп забвения и песня, которую никто не помнит."],
  ["Две лестницы", "Одна дорога ведёт наверх, другая к истоку."],
  ["Ложка", "Одно вспомненное имя идёт по городу."],
  ["Три двери", "Склад подписанных вещей и песня с дыркой."],
  ["Меню", "Договор с рекой прочитан до конца."],
  ["Исток", "У истока не слышно даже реки."],
  ["Колокол", "Город сам зажигает сорок три фонаря."],
  ["Срок", "Река пришла за долгом."],
  ["Трижды", "Весь город зовёт одно имя."],
  ["Мокрые венки", "Венки у порогов. Все горят."],
];
/** Вышедшие серии на канале «Хроники Эльтара». Новые можно дописать в kv «lamp_links»: {"4":"id"}. */
const LINKS: Record<number, string> = { 1: "MIvFjiPJizM", 2: "QtHE7CbIsJc", 3: "RUzsGJdYR0c" };

export interface LampState { lit: number; d: string; end?: boolean }

export const pagesOpen = (lit: number) => Math.min(PAGES.length, Math.floor(lit / 2));
/** Сколько фонарей зажечь за день, когда зажигали n человек. */
export const lampsFor = (n: number) => Math.min(LAMPS.perDay, Math.floor(n / LAMPS.per));

export async function lampState(st: Store): Promise<LampState> {
  const v = await st.kvGet("lamps").catch(() => null);
  return v ? JSON.parse(v) as LampState : { lit: 0, d: "" };
}

/** Ночной подсчёт за вчера. Возвращает, что изменилось, или null. */
export async function lampTick(st: Store, now: number): Promise<{ lit: number; add: number; people: number; page: number | null; titles: number[] } | null> {
  const yday = mskDay(now - 86_400_000);
  if (yday < LAMPS.from) return null;
  const s = await lampState(st);
  if (s.end || s.d >= yday) return null;
  const people = await st.lampDay(yday, LAMPS.min);
  const add = Math.min(LAMPS.all - s.lit, lampsFor(people)), was = pagesOpen(s.lit);
  const lit = s.lit + add, done = lit >= LAMPS.all;
  await st.kvSet("lamps", JSON.stringify({ lit, d: yday, ...(done ? { end: true } : {}) } satisfies LampState));
  const titles = done ? await st.lampTitles(LAMPS.need, "lamp") : [];
  return { lit, add, people, page: pagesOpen(lit) > was ? pagesOpen(lit) : null, titles };
}

const bar = (lit: number) => {
  const on = Math.round((lit / LAMPS.all) * 10);
  return "🏮".repeat(on) + "▫".repeat(10 - on);
};

export const lampLine = (s: LampState) => s.end ? "🏮 Город снова горит: все 43 фонаря зажжены." : `🏮 Город без фонарщика: горит ${s.lit} из ${LAMPS.all} («фонари»).`;

export class Lamps implements Pack {
  readonly id = "lamp";
  constructor(private st: Store, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!/^(?:фонари|фонарь|город без фонарщика|сорок три фонаря|43 фонаря|страницы фонарей)$/.test(x.t)) return null;
    return this.view(x.u);
  }

  async press(u: number, _peer: number, p: Payload): Promise<View> {
    if (p.k === "pg") return { ...(await this.pages()), fresh: true };
    return { ...(await this.view(u)), fresh: true };
  }

  private async view(u: number): Promise<View> {
    const [s, mine] = await Promise.all([lampState(this.st), this.st.lampMe(u).catch(() => 0)]);
    const open = pagesOpen(s.lit);
    const lines = [
      "🏮 Город без фонарщика",
      "По повести «Сорок три фонаря»: в городе погасли все фонари, и никто не помнит фонарщика.",
      "",
      `${bar(s.lit)} ${s.lit} из ${LAMPS.all}`,
      "",
      s.end ? "✨ Все фонари горят. Спасибо всем, кто зажигал!" : `Каждую ночь я зажигаю до ${LAMPS.perDay} фонарей: по одному на каждые ${LAMPS.per} человек, кто вчера писал в беседах (от ${LAMPS.min} сообщений) или заходил в игру.`,
      `📖 Открыто страниц: ${open} из ${PAGES.length}`,
      `🙋 Вы зажигали дней: ${fmt(mine)}${s.end ? "" : `. С ${LAMPS.need} дней герой получит титул «Фонарщик», когда загорятся все 43.`}`,
    ];
    return { text: lines.join("\n"), kb: inline([[btn.cb("📖 Страницы", { a: "pk", m: this.id, k: "pg" }, "primary")]]) };
  }

  private async pages(): Promise<View> {
    const s = await lampState(this.st), open = pagesOpen(s.lit);
    const extra = await this.st.kvGet("lamp_links").then((v) => (v ? JSON.parse(v) as Record<string, string> : {})).catch(() => ({} as Record<string, string>));
    const link = (i: number) => {
      const id = extra[String(i)] ?? LINKS[i];
      return id && /^[\w-]{6,20}$/.test(id) ? `\n      ▶ youtube.com/shorts/${id}` : "";
    };
    const lines = ["📖 Страницы «Сорока трёх фонарей»", ""];
    if (!open) lines.push("Пока ни одной: первая откроется, когда загорятся 2 фонаря.");
    PAGES.slice(0, open).forEach(([t, about], i) => lines.push(`${i + 1}. ${t}: ${about}${link(i + 1)}`));
    if (open < PAGES.length) lines.push("", `Следующая страница откроется на ${(open + 1) * 2} фонаре.`);
    return { text: lines.join("\n"), kb: inline([[btn.cb("🏮 Фонари", { a: "pk", m: this.id, k: "v" })]]) };
  }
}
