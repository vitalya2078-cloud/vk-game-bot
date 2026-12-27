// Стикеры Эля: к месту, вперемешку и нечасто. Наборы проверены командой «!стикеры» и присланы владельцем;
// в набор иногда замешан чужой номер, поэтому после отказа ВК берём другой стикер.
import { isChat } from "./peers.ts";
import type { ChatExt, Store } from "./store.ts";
import { mskDay } from "./progress.ts";

export const ST = { gap: 10, back: 1, chance: 0.5, tries: 3 };
const S = {
  hi: [21, 4275, 17220, 102, 9008, 18748, 19910, 773130, 773134, 115523, 86046, 63262, 63263, 59743, 74410, 53098, 74646, 80788, 50645, 50646, 13905],
  love: [29, 30, 50, 68, 113, 130, 4276, 9018, 9047, 3372, 18176, 18194, 19802, 19917, 115525, 109723, 61408, 74382, 8180, 53099, 53371, 11673, 51610, 19667, 62682, 90760, 84646, 16419],
  thanks: [29, 30, 37, 63, 126, 4276, 9008, 9047, 7380, 16996, 16996, 19834, 18202, 3367, 90724, 90758, 73687, 74381, 50263, 53374, 74382],
  top: [37, 63, 126, 4282, 7245, 9045, 11115, 17662, 19899, 3367, 17018, 18756, 19822, 19826, 115524, 90753, 90732, 78111, 74379, 72888, 59744, 59745, 58584, 50259, 19666, 19668, 51606, 51608, 109732, 16420, 16421, 13902, 58586],
  gift: [30, 92, 17662, 17672, 17018, 19914, 90744, 78117, 59745],
  year: [17232, 17251, 92, 17672, 17662, 16942, 772884, 772886],
  laugh: [1, 107, 9011, 19937, 95115, 79390, 78119, 60485, 58590, 8186],
  sad: [7560, 17666, 17242, 4304, 130, 18177, 19783, 61412, 90706, 83070, 68996, 773135, 70915],
  wait: [19828, 4310, 17656, 19918, 109726, 11664, 90704, 86048],
  huh: [4286, 17254, 17958, 19938, 18773, 17016, 74412, 80790, 90750, 50648, 53370, 70397, 61409, 13906],
  oops: [19520, 100, 17016, 19806, 109724, 90728, 90702, 61166, 19187],
  morning: [52, 4309, 17012, 17669, 17220, 18198, 772885, 60479],
  night: [97, 9040, 17670, 18196, 19940, 70405, 61411, 110876, 90726, 772886],
  food: [16924, 18772, 17669, 19784, 4309, 17954, 3372, 18198, 62679, 772885, 13907],
} as const;
/** Зайка: только беседам с открытым разделом 18+, никогда в личке. */
export const HOT = [16947, 16948, 16949, 16950, 16952];
export type Mood = keyof typeof S;
export const STICKERS: Record<Mood, readonly number[]> = S;
/** Чем ответить на чужой стикер: доброе и весёлое. */
const BACK: Mood[] = ["hi", "love", "top", "laugh", "huh"];

const RE: [Mood, RegExp][] = [
  ["year", /с (?:новым|наступающ)|новогодн/],
  ["gift", /(?:день|дн[а-я]+) рожд|(?:^| )днюх|^с др(?: |!|$)/],
  ["morning", /добр[а-я]+ утр|^утречк/],
  ["night", /(?:спокойной|доброй|сладких) (?:ночи|снов)|спать (?:пора|пойду|иду)|^споки/],
  ["thanks", /спасиб|благодар|^спс(?: |$)|от души/],
  ["love", /(?:люблю|обожаю|скучал[аи]?) (?:тебя|по тебе)|(?:тебя|вас) (?:люблю|обожаю)|(?:ты|эль) (?:милый|лапочка|няша|котик|прелесть|лучший друг)/],
  ["top", /(?:ты|эль) (?:молодец|умница|крут|лучш|топ|гений|красав)|^(?:молодец|красавчик|умница|круто|класс|огонь)(?:[ !.]|$)/],
  ["laugh", /ахах|хаха|ржу|(?:^| )лол(?: |$)|ору с|😂|🤣/],
  ["sad", /(?:мне|так|очень) (?:груст|плохо|одинок|тоскл)|устал[аи]?(?: |$|[.!])|плач[уе]т?(?: |$)/],
  ["wait", /(?:долго|сколько) (?:еще|ждать)|^жд[уе]м?(?: |$)|где ты(?: |$|\?)/],
  ["oops", /фейспалм|ты (?:тупой|глупый|дурак)|опять не (?:то|так)|что ты несешь/],
  ["food", /(?:хочу|хочется|пора|пойду) (?:есть|кушать|жрать|поесть|обедать|ужинать|чаю|кофе)|проголодал|что (?:поесть|съесть|приготовить)/],
  ["hi", /^(?:привет|здравствуй|хай|ку(?: |$)|салют|здарова|прив(?: |$)|добрый (?:день|вечер))/],
];
/** Повод для стикера в словах человека. null - обычный разговор, стикер ни к чему. */
export function moodOf(text: string): Mood | null {
  const t = text.toLowerCase().replace(/ё/g, "е").replace(/^(?:эль|летописец)[, ]+/, "").trim();
  if (!t || t.length > 120) return null;
  return RE.find(([, re]) => re.test(t))?.[0] ?? null;
}
/** Повод в своём сообщении беседе: поздравления и победы. */
export function eventOf(text: string): Mood | null {
  if (/^🎂.*(?:сегодня|с дн[её]м)/iu.test(text)) return "gift";
  if (/^(?:🎇|🎉|🏆)[^]*(?:уровень|победил|победа|выиграл)/iu.test(text)) return "top";
  return null;
}

export class Stickers {
  /** Как часто добавлять стикер к месту; 0 - только в ответ на стикер. Случайность своя, чтобы не сдвигать броски игры. */
  chance = ST.chance;
  constructor(private d: { store: Store; now: () => number; ext: (peer: number) => Promise<ChatExt>; call: (m: string, p: Record<string, unknown>) => Promise<unknown> }) {}

  private pick(m: Mood, hot: boolean): number {
    const l = m === "love" && hot ? [...S[m], ...HOT] : S[m];
    return l[Math.floor(Math.random() * l.length)];
  }
  /** true - стикер ушёл. Любой отказ молча: стикер только украшение. */
  private async put(peer: number, m: Mood): Promise<boolean> {
    const hot = isChat(peer) && (await this.d.ext(peer)).rp18 !== false;
    for (let i = 0; i < ST.tries; i++) {
      try {
        const r = await this.d.call("messages.send", { peer_ids: peer, sticker_id: this.pick(m, hot), random_id: Math.floor(Math.random() * 2e9) }) as { error?: unknown }[] | undefined;
        return !(Array.isArray(r) && r[0]?.error); // отказ получателя (много сообщений, вышел): другой стикер не поможет
      } catch (e) {
        if (!/sticker/i.test((e as Error).message)) return console.error("sticker", (e as Error).message), false;
      }
    }
    return false;
  }
  private async may(peer: number, gap: number): Promise<boolean> {
    if ((await this.d.ext(peer)).stk === false) return false;
    return !(await this.d.store.use(peer, 0, "стикер", 0, gap, mskDay(this.d.now()), this.d.now()));
  }

  /** После ответа Эля в беседе: если слова человека дают повод. */
  async after(peer: number, text: string): Promise<void> {
    const m = moodOf(text);
    if (m && Math.random() < this.chance && await this.may(peer, ST.gap)) await this.put(peer, m);
  }
  /** После своего объявления в беседе. */
  async event(peer: number, text: string): Promise<void> {
    const m = eventOf(text);
    if (m && this.chance && await this.may(peer, ST.gap)) await this.put(peer, m);
  }
  /** Стикер владельца: запоминаем номер и набор, чтобы можно было добавить его Элю. */
  async seen(a: unknown): Promise<void> {
    const s = (a as { sticker?: { sticker_id?: number; product_id?: number } })?.sticker;
    if (!s?.sticker_id) return;
    const was = ((await this.d.store.kvGet("own_st")) ?? "").split(" ").filter(Boolean), id = `${s.sticker_id}:${s.product_id ?? 0}`;
    if (!was.includes(id)) await this.d.store.kvSet("own_st", [...was, id].slice(-60).join(" "));
  }
  /** Элю прислали стикер: отвечаем тем же. В личке без ограничений беседы. */
  async back(peer: number, dm: boolean): Promise<boolean> {
    if (!dm && !(await this.may(peer, ST.back))) return false;
    return await this.put(peer, BACK[Math.floor(Math.random() * BACK.length)]);
  }
}
