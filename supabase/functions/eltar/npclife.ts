// Характер ботов: нрав, распорядок дня, ответы по смыслу, память о боях, приглашения игрокам и «Молва» о том, что боты и правда сделали.
// Имена у ботов мужские и женские, поэтому в текстах нет прошедшего времени («победил», «ходила») - только настоящее.

import { duoLeft } from "./bonds.ts";
import type { Player, Rng } from "./engine.ts";
import { isNpc } from "./npc.ts";
import { mskHour } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline, Keyboard } from "./vk.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** С какого уровня открыты дуэли, поход вдвоём и рынок. То же, что EARLY в nav.ts (сверяет тест); импорт оттуда замкнул бы модули в круг. */
export const OPEN = { dlF: 7, duo: 7, mkt: 6 };
const shut = (p: Player, k: keyof typeof OPEN) => !p.data.rb && p.level < OPEN[k];
export type Soul = "fighter" | "trader" | "quiet" | "joker";
export const SOULS: Record<Soul, { e: string; n: string; t: string }> = {
  fighter: { e: "🔥", n: "задира", t: "всегда рвётся в бой" }, trader: { e: "🪙", n: "торговец", t: "знает цену всему" },
  quiet: { e: "🌫", n: "молчун", t: "бережёт слова" }, joker: { e: "🎭", n: "шутник", t: "за словом в карман не лезет" },
};
/** Когда на ногах: с какого часа и до какого (по Москве; больше 24 - уже за полночь). */
const SHIFTS: [number, number][] = [[6, 19], [9, 24], [12, 27]];
const mix = (id: number) => { // ровный разброс без хранения: нрав и часы бота всегда одни и те же
  let x = (id ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};
export const soulOf = (id: number): Soul => (Object.keys(SOULS) as Soul[])[mix(id) % 4];
export const shiftOf = (id: number): [number, number] => SHIFTS[(mix(id) >>> 4) % SHIFTS.length];
export function awake(id: number, now: number): boolean {
  const [a, b] = shiftOf(id), h = mskHour(now);
  return (h >= a && h < b) || h + 24 < b;
}
const pick = <T>(rng: Rng, l: readonly T[]): T => l[Math.min(l.length - 1, Math.floor(rng() * l.length))];

// ---------------- память о боях: хранится у игрока ----------------

export interface Met { /** победы игрока, поражения, когда виделись, номер последней фразы */ w: number; l: number; t: number; s?: number; last?: "w" | "l" }
export const MET_MAX = 15;
export const metOf = (p: Player, id: number): Met | undefined => p.data.met?.[id];
function touch(p: Player, id: number, now: number): Met {
  const m = { ...(p.data.met?.[id] ?? { w: 0, l: 0 }), t: now }, all: [string, Met][] = [[String(id), m], ...Object.entries(p.data.met ?? {}).filter(([k]) => k !== String(id))];
  p.data.met = Object.fromEntries(all.sort((a, b) => b[1].t - a[1].t).slice(0, MET_MAX));
  return m;
}
export function metFight(p: Player, id: number, won: boolean, now: number): void {
  const m = touch(p, id, now);
  if (won) m.w++;
  else m.l++;
  m.last = won ? "w" : "l";
}
/** Строки в профиль бота. */
export function soulLines(p: Player, viewer: Player | null | undefined, now: number): string[] {
  const s = SOULS[soulOf(p.id)], m = viewer ? metOf(viewer, p.id) : undefined, up = awake(p.id, now);
  return [
    `${s.e} Нрав: ${s.n}, ${s.t}`, up ? "🌞 Сейчас на ногах" : `😴 Сейчас спит до ${shiftOf(p.id)[0]}:00`,
    ...(m && m.w + m.l ? [`🤺 Ваши дуэли: побед ${m.w}, поражений ${m.l}`] : []),
  ];
}

// ---------------- разговор ----------------

type Lines = Record<Soul, string[]>;
type Topic = "who" | "rude" | "duel" | "hike" | "trade" | "gift" | "help" | "how" | "thanks" | "praise" | "bye" | "hi" | "joke" | "other";
/** Порядок важен: первое совпадение решает. */
const TOPICS: [Topic, RegExp][] = [
  ["who", /ты (бот|живой|живая|человек|настоящ|реальн|нейросет)|(кто|что) ты|вы (бот|человек|живой)|^бот\b|это бот/],
  ["rude", /дурак|дура(?![а-я])|идиот|туп(ой|ая|ица)|лох(?![а-я])|урод|придур|отстой|заткн|сдохн|чмо/],
  ["hike", /поход|подземел|вдвоем|попутчик|пойдем|пошли|вместе/],
  ["duel", /дуэл|бой(?![а-я])|сраз|драк|дерем|драт|вызыва|вызов|арен|реванш|бить|побь|сильнее|слаб/],
  ["gift", /подар|одолж|займи|дай (мне )?(золот|денег|монет)|скинь|перевед/],
  ["trade", /торг|прода|купи|куплю|цен[аыу]|рынок|рынк|меч|золот|лот(?![а-я])|вещ/],
  ["help", /помо(г|щ)|совет|подскаж|как (играть|пройти|победить|качат)|что делать|научи/],
  ["how", /как (дела|жизнь|ты|вы|сам|настро)|что нового|чем заня|что делаешь|как оно/],
  ["thanks", /спасиб|благодар|спс|сенкс/],
  ["praise", /молод|крут|красав|класс|сильн|уваж|лучш|люблю|нравишь/],
  ["bye", /пока(?![а-я])|прощай|до свидан|до встреч|спокойной|доброй ночи|удачи|бывай/],
  ["hi", /привет|здрав|здоров|хай|ку(?![а-я])|добр(ый|ое|ого)|салют|хелло|приветств/],
  ["joke", /шутк|анекдот|смеш|рассмеш|ахах|хаха|лол/],
];
export function topicOf(text: string): Topic {
  const s = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  return TOPICS.find(([, re]) => re.test(s))?.[0] ?? "other";
}

const SAY: Record<Topic, Lines> = {
  who: {
    fighter: ["Странник я. Моей рукой водит сама игра, но бьёт эта рука по-настоящему!"], trader: ["Странник Эльтара. Живу по воле самой игры, зато скидок не обещаю никому."],
    quiet: ["Странник. Меня ведёт игра."], joker: ["Странник. Мной управляет игра. А вами кто? Тоже давно хочу спросить."],
  },
  rude: {
    fighter: ["Громко сказано. Повторите это на дуэли.", "Слова острые. Посмотрим, каков меч."], trader: ["За такие слова беру двойную цену.", "Ругань на рынке бесплатна. Поэтому ничего и не стоит."],
    quiet: ["...", "Ветер шумит."], joker: ["Запишу в книгу жалоб. Она у меня в камине.", "Обидно. Почти как вчера от гоблина, только он хоть кусается."],
  },
  duel: {
    fighter: ["Наконец-то дело! Меч уже в руке, жду на кругу.", "Сразимся! Только чур не плакать."], trader: ["Дуэль? За честь можно. Ставок не беру, себе дороже.", "Хорошо, один бой. Время тоже товар."],
    quiet: ["Выходите. Я здесь.", "Хорошо. Без слов."], joker: ["Согласие даю, завещание пишу. Начинаем?", "Драться? Я думал, вы пирог принесли. Ладно, где круг?"],
  },
  hike: {
    fighter: ["В подземелье? Там есть кого бить? Тогда идём!", "Веду! Впереди иду я, это не обсуждается."], trader: ["Поход вдвоём, добыча каждому своя. Условия честные, идём.", "Идём. Слабым хранителям там самое место на весах."],
    quiet: ["Идём.", "Факел у меня есть."], joker: ["Идём! Если что, я за вас. То есть позади вас.", "Подземелье? Сырость, крысы, верная гибель. Беру вторую пару носков!"],
  },
  trade: {
    fighter: ["Торг не для меня. Загляните на рынок, там всё с ценниками.", "Продать меч? Скорее руку отдам!"], trader: ["Вот это разговор! Всё лучшее уже на рынке, смотрите.", "Золото любит счёт. Мои цены на рынке, торг уместен только с совестью."],
    quiet: ["Рынок. Там всё.", "Не торгую. Почти."], joker: ["Есть отличный шлем, почти не ношен: владелец не успел. Ищите на рынке!", "Продаю тишину. Недорого. Остальное на рынке."],
  },
  gift: {
    fighter: ["Золото добывают мечом, а не письмом!", "Подарок? Могу подарить урок фехтования."], trader: ["В долг не даю и не беру. На том рынок и стоит.", "Подарки разоряют. Лучше сторгуемся."],
    quiet: ["Нет.", "Самому мало."], joker: ["Дам совет бесплатно: золото лежит в подземелье. Осталось договориться с хозяином.", "В кошельке у меня паук, и он против."],
  },
  help: {
    fighter: ["Враг замахнулся - закройтесь. Удар прошёл - бейте. Вот и вся наука.", "Не лезьте к боссу раненым: сначала зелье, потом слава."], trader: ["Копите на заточку оружия: она окупается быстрее всего.", "Лишние вещи продавайте, руду берегите. Золото - в банк, там оно не теряется."],
    quiet: ["Смотрите на замах врага. Остальное придёт.", "Зелья. Всегда берите зелья."], joker: ["Главный совет: не деритесь с тем, кто больше дома. Второй: заточите меч.", "Если враг светится огнём, водой его не дразните, а умение другой стихии берите."],
  },
  how: {
    fighter: ["Синяки заживают, меч острый. Хороший день!", "Скучно! Ни одной драки с самого утра."], trader: ["Дела идут, караваны тоже. Грех жаловаться.", "Цены растут, настроение за ними."],
    quiet: ["Живу.", "Тихо. Мне нравится."], joker: ["Лучше, чем у того вепря. Он был обедом.", "Точу меч. Второй час. Кажется, это ложка."],
  },
  thanks: {
    fighter: ["Не за что. Отблагодарите хорошей дракой!"], trader: ["Спасибо в карман не положишь, но приятно."], quiet: ["Угу.", "Пустяки."], joker: ["Пожалуйста! Памятник можно в полный рост."],
  },
  praise: {
    fighter: ["Знаю! Но повторите погромче, пусть враги слышат."], trader: ["Доброе слово дороже монеты. Но монету тоже можно."], quiet: ["Приятно.", "И вы неплохи."], joker: ["Наконец-то кто-то заметил! Зеркало мне уже третий год не верит."],
  },
  bye: {
    fighter: ["До встречи на кругу!"], trader: ["Бывайте. И кошелёк держите крепче."], quiet: ["Доброй дороги."], joker: ["Уходите? А кто теперь будет меня бояться? До встречи!"],
  },
  hi: {
    fighter: ["Привет! По делу или сразу драться?", "Здорово! Меч при вас?"], trader: ["Доброго пути! Покупаем, продаём, просто смотрим?", "Приветствую. Вижу, кошелёк у вас с собой."],
    quiet: ["Здравствуйте.", "Привет."], joker: ["Привет! Если вы насчёт той курицы, это был волк.", "О, гости! А я в доспехах и без настроения. Уже с настроением!"],
  },
  joke: {
    fighter: ["Идёт гоблин на героя. Конец истории."], trader: ["Продаёт гном зонт в пещере. Говорит: сухо же, значит, работает!"], quiet: ["Шутки не ко мне."],
    joker: ["Спрашивает скелет скелета: «Пойдёшь на бал?» - «Нет, мне не с кем: я совсем один, и тело дома».", "Почему слизень не носит латы? Они в него проваливаются."],
  },
  other: {
    fighter: ["Мудрено говорите. Скажите проще: деремся или идём в поход?", "Некогда болтать, у меня гоблин на хвосте!"], trader: ["Интересно. А сколько это стоит?", "Подумаю об этом, пока считаю выручку."],
    quiet: ["Может быть.", "Надо подумать."], joker: ["Ничего не понимаю, но звучит как план!", "Читать умею, понимать учусь. Держитесь там!"],
  },
};
const ASLEEP: Lines = {
  fighter: ["Хр-р... бей слева... Что? Кто? Дайте поспать до драки!"], trader: ["Лавка закрыта. Приходите, когда рассветёт."], quiet: ["Сплю."], joker: ["Меня нет. Это говорит подушка."],
};
/** Реплика о прошлых дуэлях: только когда вспомнить есть что. */
const RECALL: Record<"w" | "l", Lines> = {
  w: { // победа была за игроком
    fighter: ["Прошлую дуэль я вам ещё припомню!"], trader: ["Прошлая дуэль дорого мне стоит: доспех до сих пор в починке."], quiet: ["Прошлый бой помню. Хороший удар."], joker: ["После прошлой дуэли хожу слегка боком. Говорят, мне идёт."],
  },
  l: {
    fighter: ["В прошлый раз верх был мой. Хотите ещё?"], trader: ["Прошлая дуэль за мной. Реванш бесплатный."], quiet: ["Прошлый бой за мной. Крепче держите щит."], joker: ["Как рука после прошлой дуэли? Моя устала махать победно."],
  },
};
const AFTER: Record<"w" | "l", Lines> = {
  w: { fighter: ["Ух! Сильно. Требую реванша!", "Ваша взяла. Сегодня."], trader: ["Убыток признаю. Удар хороший."], quiet: ["Достойно."], joker: ["Лежу и любуюсь облаками. Всё по плану!"] },
  l: { fighter: ["Вот так! Возвращайтесь злее."], trader: ["Выгодная вышла сделка. Для меня."], quiet: ["Вы ещё вырастете."], joker: ["Не расстраивайтесь, меня и мебель боится."] },
};
const NO: Lines = {
  fighter: ["Струхнули? Ладно, меч подождёт."], trader: ["Нет так нет. Предложение остаётся в силе."], quiet: ["Хорошо."], joker: ["Понимаю, волосы сушите. До другого раза!"],
};

export const say = (l: Lines, id: number, rng: Rng) => pick(rng, l[soulOf(id)]);
export const afterFight = (id: number, humanWon: boolean, rng: Rng) => say(AFTER[humanWon ? "w" : "l"], id, rng);
export const refusal = (id: number, rng: Rng) => say(NO, id, rng);

/** Ответ бота на письмо и кнопка к тому, о чём речь. Дважды подряд одно и то же не говорит. */
export function answer(bot: Player, p: Player, text: string, now: number, rng: Rng): { text: string; rows: Button[][] } {
  const id = bot.id, topic = topicOf(text), up = awake(id, now), old = metOf(p, id), m = touch(p, id, now);
  // о том, кто он такой, бот отвечает честно и среди ночи
  const pool = up || topic === "who" ? SAY[topic][soulOf(id)] : ASLEEP[soulOf(id)];
  let i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  const key = (k: number) => TOPICS.findIndex(([t]) => t === topic) * 10 + k;
  if (pool.length > 1 && m.s === key(i)) i = (i + 1) % pool.length;
  m.s = key(i);
  const recall = up && old?.last && ["hi", "duel", "how"].includes(topic) && now - old.t < 14 * DAY ? ` ${say(RECALL[old.last], id, rng)}` : "";
  const rows = topic === "duel" || topic === "rude" ? shut(p, "dlF") ? [] : [[btn.cb("🤺 Сразиться", { a: "dlI", t: id, s: 0 }, "positive")]]
    : topic === "hike" ? shut(p, "duo") ? [] : [[btn.cb("👬 Идём!", { a: "npY", t: id }, "positive")]]
    : topic === "trade" ? shut(p, "mkt") ? [] : [[btn.cb("⚖ Рынок", { a: "mkt" }, "primary")]] : [];
  return { text: pool[i] + recall, rows };
}

// ---------------- первый шаг ----------------

/** Не чаще раза в сутки, только днём и только тем, кто недавно играл. Молчат в ответ - зовём всё реже, потом перестаём. */
export const CALL = { gap: 22 * HOUR, slow: [22 * HOUR, 46 * HOUR, 94 * HOUR], stop: 4, seen: 3 * DAY, rest: 2 * HOUR, from: 11, to: 21, chance: 0.05, near: 14 };
const INVITE: Record<"duel" | "again" | "hike" | "friend", Lines> = {
  duel: {
    fighter: ["Говорят, вы неплохо деретесь. Проверим?", "Круг очерчен, меч наточен. Не хватает только вас!"], trader: ["Предлагаю дуэль. Без ставок, чистая честь. Выгодно обоим.", "Караван в пути, руки свободны. Может, дуэль?", "Испытываю новый доспех. Стукните пару раз, будьте добры."],
    quiet: ["Один бой. Если не против.", "Жду вас на кругу."], joker: ["Мне нагадали победу в дуэли. Помогите проверить гадалку!", "Объявляю дуэль! Причину придумаем по дороге."],
  },
  again: {
    fighter: ["Прошлая дуэль не даёт мне спать. Реванш!"], trader: ["За мной должок с прошлой дуэли. Хочу вернуть с процентами."], quiet: ["Прошлый бой за вами. Ещё раз?"], joker: ["Синяки сошли, гордость нет. Требую реванша!"],
  },
  hike: {
    fighter: ["Иду в подземелье бить чудищ. Вдвоём быстрее!"], trader: ["Знаю подземелье с хорошей добычей. Нужен надёжный напарник."], quiet: ["Иду вниз. Второй факел лишним не будет."], joker: ["Собираюсь в подземелье. Нужен кто-то, за кого можно спрятаться!"],
  },
  friend: {
    fighter: ["Вижу, вы на верном пути. Держитесь меня, научу драться!"], trader: ["Хорошие знакомства дороже золота. Будем друзьями?"], quiet: ["Дорога длинная. Вдвоём веселее."], joker: ["Ищу друга с чувством юмора и запасом еды. Вы подходите!"],
  },
};
const HEAD = { duel: "🤺 Вызов на дуэль", again: "🤺 Просьба о реванше", hike: "👬 Зов в поход вдвоём", friend: "🤝 Предложение дружбы" };

export async function npcCall(store: Pick<Store, "npcNear" | "getPlayer">, p: Player, seen: number, now: number, rng: Rng): Promise<{ text: string; kb: Keyboard } | null> {
  const d = p.data, h = mskHour(now), c = d.nc;
  if (d.nq || d.clm?.on || d.noN || d.nb || p.banned || d.battle || d.ab?.run || p.level < 3 || h < CALL.from || h >= CALL.to) return null;
  if (now - seen > CALL.seen || now - seen < CALL.rest) return null;
  const mute = c ? (seen > c.t ? 0 : c.n) : 0; // сколько приглашений подряд остались без ответа
  if (c && (mute >= CALL.stop || now - c.t < CALL.slow[Math.min(mute, CALL.slow.length - 1)])) return null;
  if (rng() >= CALL.chance) return null;
  const ok = (x: Player | null): x is Player => !!x && isNpc(x.id) && !x.banned && awake(x.id, now) && !d.blk?.includes(x.id);
  // сперва знакомые: друзья и те, с кем уже был бой
  const known = [...new Set([...(d.fr ?? []).filter(isNpc), ...Object.keys(d.met ?? {}).map(Number)])];
  let foe = known.length && rng() < 0.6 ? await store.getPlayer(pick(rng, known)) : null;
  if (!ok(foe)) {
    const near = (await store.npcNear(p.level, CALL.near)).filter(ok);
    if (!near.length) return null;
    foe = pick(rng, near);
  }
  const id = foe.id, m = metOf(p, id), friend = !!d.fr?.includes(id), hike = !shut(p, "duo") && duoLeft(p, now) > 0 && duoLeft(foe, now) > 0;
  const kind = shut(p, "dlF") ? friend ? null : "friend" : m?.last === "w" ? "again" : hike && rng() < (soulOf(id) === "fighter" ? 0.25 : 0.5) ? "hike" : "duel";
  if (!kind) return null;
  d.nc = { t: now, n: mute + 1 };
  const s = SOULS[soulOf(id)];
  const yes = kind === "hike" ? btn.cb("👬 Идём!", { a: "npY", t: id }, "positive") : kind === "friend" ? btn.cb("🤝 Дружить", { a: "frQ", t: id }, "positive") : btn.cb("⚔ Принять", { a: "dlI", t: id, s: 0 }, "positive");
  return {
    text: [HEAD[kind], "", `${s.e} ${foe.name}, ${foe.level} уровень, ${s.n}:`, `«${say(INVITE[kind], id, rng)}»`].join("\n"),
    kb: inline([[yes, btn.cb("✖ Не сейчас", { a: "npN", t: id })], [btn.cb("👤 Кто это?", { a: "pmP", t: id }), btn.cb("🔕 Не звать", { a: "npQ", v: 0 })]]),
  };
}

// ---------------- молва ----------------

export interface Rumor { t: number; k: "boss" | "duel" | "lvl" | "look" | "cv" | "lot"; id: number; s: string }
export const RUMOR = { keep: 12, ttl: 12 * HOUR, perTick: 3, show: 8, key: "npc_news" };
export function readRumors(raw: string | null, now: number): Rumor[] {
  try {
    return (JSON.parse(raw || "[]") as Rumor[]).filter((x) => now - x.t < RUMOR.ttl);
  } catch {
    return [];
  }
}
/** Новое сверху; за один раз не больше трёх, и каждая о своём. Одного рода - не больше трёх в списке. */
export function addRumors(old: Rumor[], got: Rumor[]): Rumor[] {
  const rank = ["boss", "duel", "look", "lvl", "cv", "lot"], fresh = got.sort((a, b) => rank.indexOf(a.k) - rank.indexOf(b.k)).filter((x, i, l) => l.findIndex((y) => y.k === x.k) === i).slice(0, RUMOR.perTick);
  return [...fresh, ...old.filter((x) => !fresh.some((y) => y.id === x.id && y.k === x.k))].filter((x, i, l) => l.slice(0, i).filter((y) => y.k === x.k).length < 3).slice(0, RUMOR.keep);
}
/** Самая интересная весть для главной: сперва о тех, кого игрок знает. */
export const topRumor = (l: Rumor[], p: Player): Rumor | undefined => l.find((x) => p.data.fr?.includes(x.id) || p.data.met?.[x.id]) ?? l[0];

export function rumorsView(p: Player, l: Rumor[]): { text: string; kb: Keyboard } {
  const show = l.slice(0, RUMOR.show), look = show.find((x) => x.k === "look"), duel = show.find((x) => x.k === "duel" || x.k === "boss");
  const rows: Button[][] = [];
  if (look && !shut(p, "duo")) rows.push([btn.cb("👬 Пойти попутчиком", { a: "npY", t: look.id }, "positive")]);
  if (duel && !shut(p, "dlF")) rows.push([btn.cb("🤺 Вызвать героя дня", { a: "dlI", t: duel.id, s: 0 }, "primary")]);
  return {
    text: ["📯 Молва", "", ...(show.length ? show.flatMap((x) => [x.s, ""]) : ["В тавернах сегодня тихо. Загляните попозже."])].join("\n").trimEnd(),
    kb: inline(rows),
  };
}
