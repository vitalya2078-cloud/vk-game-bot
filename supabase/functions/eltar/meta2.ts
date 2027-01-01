// Данные второй волны: праздничные ярмарки, конкурс «Первопроходец», пробуждение классов, бестиарий,
// подземелья и турниры в беседах, войны и страж гильдий. Только данные - правила в extra.ts / party.ts.
// Все тексты свои, без длинных тире.

import type { ClassId } from "./content.ts";
import type { TalentMod } from "./meta.ts";

// ---------------- праздничные ярмарки: каждый год сами ----------------

export interface EventDef {
  id: string;
  key: "winter" | "masl" | "hal";
  year: number;
  name: string;
  emoji: string;
  /** начало и конец по Москве, включительно: «ГГГГ-ММ-ДД» */
  from: string;
  to: string;
  /** валюта: имя и формы «1 игрушка, 2 игрушки, 5 игрушек» */
  token: { name: string; forms: [string, string, string]; emoji: string };
  /** шанс за победу в походе и сколько с босса земли */
  dropChance: number;
  bossDrop: number;
  /** сколько за ежедневный дар */
  dailyDrop: number;
  /** мировой босс события и чем он занят в этот праздник */
  boss: string;
  bossAbout: string;
  /** строка на обложке группы */
  cover: string;
  about: string[];
  prizes: EventPrize[];
}

export interface EventPrize {
  id: string;
  name: string;
  cost: number;
  /** что даёт: питомец, титул, золото, кристаллы, зелья, энергия */
  kind: "pet" | "title" | "gems" | "potions" | "energy" | "gold";
  value: number | string;
  /** сколько раз можно взять (0 - без ограничения) */
  limit: number;
}

const prizes = (k: number, gems: number): EventPrize[] => [
  { id: "gem", name: "💎 Кристалл", cost: 12 - k, kind: "gems", value: 1, limit: gems },
  { id: "pot", name: "🧪 5 зелий", cost: 5, kind: "potions", value: 5, limit: 0 },
  { id: "en", name: "⚡ Полная энергия", cost: 8, kind: "energy", value: 1, limit: 20 },
  { id: "gold", name: "🪙 Мешочек золота (200 × уровень)", cost: 6, kind: "gold", value: 200, limit: 0 },
];
/** Горсть кристаллов: главный приз рядом с титулом, раз за ярмарку. */
export const HANDFUL: EventPrize = { id: "hand", name: "💎 Горсть: 5 кристаллов", cost: 45, kind: "gems", value: 5, limit: 1 };

type FairDef = Omit<EventDef, "id" | "year" | "from" | "to" | "prizes"> & { title: [name: string, cost: number]; rest: EventPrize[] };
export const FAIRS: FairDef[] = [
  {
    key: "winter", name: "Зимняя ночь Эльтара", emoji: "🎄",
    token: { name: "Ёлочные игрушки", forms: ["ёлочная игрушка", "ёлочные игрушки", "ёлочных игрушек"], emoji: "🔔" },
    dropChance: 0.3, bossDrop: 3, dailyDrop: 3, boss: "blizzard", bossAbout: "Хочет задуть огни Звёздной ели и заморозить праздник.", cover: "Зимняя ночь!",
    about: [
      "В самую длинную ночь года над Эльтаром зажигают Звёздную ель.",
      "Говорят, пока на ней горят игрушки, Тьма не смеет подойти к городу.",
      "Собирайте игрушки в походах, у босса и в ежедневном даре, меняйте их на ярмарке.",
    ],
    title: ["Хранитель зимы", 40],
    rest: [{ id: "fox", name: "🦊 Снежный лис (питомец: +6% здоровья и защиты)", cost: 60, kind: "pet", value: "fox", limit: 1 }, ...prizes(0, 10)],
  },
  {
    key: "masl", name: "Масленица в Эльтаре", emoji: "🥞",
    token: { name: "Блины", forms: ["блин", "блина", "блинов"], emoji: "🥞" },
    dropChance: 0.5, bossDrop: 5, dailyDrop: 5, boss: "blizzard", bossAbout: "Зиму провожают, а он уходить не хочет. Требует блинов и ещё месяц метелей.", cover: "Масленица!",
    about: ["Неделю на площади пекут блины и провожают зиму.", "Зима упирается. Помогите ей найти дверь.", "Собирайте блины в походах и меняйте их на ярмарке."],
    title: ["Мастер блинов", 30], rest: [{ ...HANDFUL, cost: 35 }, ...prizes(2, 5)],
  },
  {
    key: "hal", name: "Ночь тыквенных огней", emoji: "🎃",
    token: { name: "Тыквы", forms: ["тыква", "тыквы", "тыкв"], emoji: "🎃" },
    dropChance: 0.45, bossDrop: 4, dailyDrop: 4, boss: "lich", bossAbout: "В эту ночь мёртвые гуляют по её приказу. Говорят, сама она вышла за конфетами.", cover: "Хэллоуин!",
    about: ["Раз в году духи стучатся в двери и просят сладкого.", "На окнах зажигают тыквы: так гости видят, где им рады.", "Собирайте тыквы в походах и меняйте их на ярмарке."],
    title: ["Гроза привидений", 35], rest: [{ ...HANDFUL, cost: 40 }, ...prizes(1, 5)],
  },
];
/** Правка владельца для идущей ярмарки: последний день и шанс находки. Пусто и 0 - как обычно. */
export const FAIR = { to: "", dropChance: 0 };
/** Титул ярмарки: каждый год новый. Самый первый остаётся без года. */
export const fairTitle = (key: string, year: number): string => (key === "winter" && year === 2027 ? "winter" : `${key}${year}`);

// ---------------- особые титулы (не из достижений) ----------------

export const EXTRA_TITLES: Record<string, string> = {
  winter: "Хранитель зимы",
  rs0: "Щит Рассвета",
  rs1: "Капитан Семи Ветров",
  rs2: "Голос Корней",
  pio: "Первопроходец",
  vest: "Вестник Эльтара",
  lamp: "Фонарщик",
  road: "Путеводец",
  noon: "Хранитель Полуночи",
  champ: "Чемпион турнира",
  delver: "Покоритель подземелий",
  pass1: "Покровитель Эльтара",
  pass3: "Рыцарь Пропуска",
  pass5: "Хранитель Эльтара",
  pass6: "Легенда Эльтара",
  rich1: "Меценат Эльтара",
  rich2: "Золотой барон",
  rich3: "Хранитель казны",
  ref5: "Вербовщик Эльтара",
  ref10: "Глашатай Эльтара",
  w0: "Белая тропа",
  w1: "Северный ветер",
  w2: "Первая трава",
  w3: "Дождевой странник",
  w4: "Садовник весны",
  w5: "Долгий день",
  w6: "Говорящий с грозой",
  w7: "Мастер жатвы",
  w8: "Рыжий лис",
  w9: "Идущий в тумане",
  w10: "Хранитель костра",
  w11: "Зимняя звезда",
};

for (const f of FAIRS) for (let y = 2027; y < 2050; y++) if (fairTitle(f.key, y) !== "winter") EXTRA_TITLES[fairTitle(f.key, y)] = `${f.title[0]} ${y}`;

// ---------------- конкурс «Первопроходец» ----------------

export const PIONEER = { level: 10, places: 10, gems: 20 };

// ---------------- пробуждение класса ----------------

export interface AwakenPath { id: string; name: string; about: string; mod: TalentMod }

export const AWAKEN_LEVEL = 20;
export const AWAKEN_SWAP_GEMS = 30;

/** Два пути на класс: первый - сила умения, второй - стойкость. */
export const AWAKEN: Record<ClassId, [AwakenPath, AwakenPath]> = {
  warrior: [
    { id: "w1", name: "Путь Сокрушителя", about: "умение +25%, атака +4%", mod: { skill: 0.25, atk: 0.04 } },
    { id: "w2", name: "Путь Бастиона", about: "здоровье +12%, защита +12%", mod: { hp: 0.12, def: 0.12 } },
  ],
  mage: [
    { id: "m1", name: "Путь Пламени", about: "умение +30%, крит +3%", mod: { skill: 0.3, crit: 3 } },
    { id: "m2", name: "Путь Льда", about: "здоровье +14%, защита +12%, перезарядка −1", mod: { hp: 0.14, def: 0.12, cd: 1 } },
  ],
  ranger: [
    { id: "r1", name: "Путь Соколиного глаза", about: "умение +20%, крит +4%", mod: { skill: 0.2, crit: 4 } },
    { id: "r2", name: "Путь Тени леса", about: "уклонение +6%, здоровье +8%", mod: { dodge: 6, hp: 0.08 } },
  ],
  paladin: [
    { id: "p1", name: "Путь Карающего света", about: "умение +30%, атака +5%", mod: { skill: 0.3, atk: 0.05 } },
    { id: "p2", name: "Путь Хранителя", about: "здоровье +12%, защита +10%", mod: { hp: 0.12, def: 0.1 } },
  ],
  rogue: [
    { id: "g1", name: "Путь Убийцы", about: "умение +30%, атака +7%", mod: { skill: 0.3, atk: 0.07 } },
    { id: "g2", name: "Путь Призрака", about: "уклонение +9%, здоровье +10%, перезарядка −1", mod: { dodge: 9, hp: 0.1, cd: 1 } },
  ],
  necro: [
    { id: "n1", name: "Путь Жнеца", about: "умение +30%, атака +4%", mod: { skill: 0.3, atk: 0.04 } },
    { id: "n2", name: "Путь Костяного трона", about: "здоровье +16%, защита +10%", mod: { hp: 0.16, def: 0.1 } },
  ],
  druid: [
    { id: "d1", name: "Путь Бури", about: "умение +40%, крит +5%", mod: { skill: 0.4, crit: 5 } },
    { id: "d2", name: "Путь Древнего дуба", about: "здоровье +15%, защита +14%", mod: { hp: 0.15, def: 0.14 } },
  ],
  berserk: [
    { id: "b1", name: "Путь Бойни", about: "умение +25%, атака +6%", mod: { skill: 0.25, atk: 0.06 } },
    { id: "b2", name: "Путь Неукротимого", about: "здоровье +18%, защита +10%", mod: { hp: 0.18, def: 0.1 } },
  ],
};

// ---------------- бестиарий ----------------

/** Сколько побед над обычным врагом и над боссом нужно, чтобы изучить их. */
export const BESTIARY = { mob: 30, boss: 3, landMod: { atk: 0.01, gold: 0.03 } as TalentMod };

// ---------------- подземелья (беседы, 2-4 героя) ----------------

export const DUNGEON = {
  min: 2,
  max: 4,
  energy: 3,
  /** лобби живёт минут */
  lobbyMin: 10,
  rounds: 30,
};

export interface DungeonDef { tier: number; name: string; emoji: string; boss: string; about: string }

export const DUNGEONS: DungeonDef[] = [
  { tier: 1, name: "Логово Волчьей Матери", emoji: "🐺", boss: "Волчья Мать Седогривая", about: "Под корнями Шепчущего леса воет что-то большое." },
  { tier: 2, name: "Сокровищница Кривого Клыка", emoji: "💰", boss: "Казначей Скрипозуб", about: "Гоблины прячут здесь всё, что украли за сто лет." },
  { tier: 3, name: "Склеп Последнего короля", emoji: "⚰", boss: "Страж короля Аэрина", about: "Мёртвая стража до сих пор хранит пустой трон." },
  { tier: 4, name: "Кузня Пепла", emoji: "🔥", boss: "Пламенный кузнец Ургал", about: "Здесь ковали оружие для драконов." },
  { tier: 5, name: "Сердце Бездны", emoji: "🌌", boss: "Око Бездны", about: "Оттуда на мир смотрит сама Тьма." },
  { tier: 6, name: "Ледяной склеп Ярла", emoji: "🧊", boss: "Ярл Хладобород", about: "Мёртвый ярл сторожит сундуки, вмёрзшие в лёд." },
  { tier: 7, name: "Колокольня Аркана", emoji: "🔔", boss: "Звонарь Глубин", about: "Каждый удар колокола поднимает со дна новых мертвецов." },
  { tier: 8, name: "Тронный зал Бури", emoji: "⚡", boss: "Громовержец Азаил", about: "Молнии здесь бьют по приказу." },
  { tier: 9, name: "Обсерватория Эпох", emoji: "🔭", boss: "Хранитель Мгновений", about: "Время здесь течёт в обе стороны." },
  { tier: 10, name: "Сердце Хаоса", emoji: "🌀", boss: "Безымянный", about: "Его не видел никто из вернувшихся." },
];

// ---------------- турнир (беседы, 4-8 героев) ----------------

export const TOURNAMENT = { min: 4, max: 8, lobbyMin: 10, defaultFee: 50, maxFee: 100_000, winShare: 0.7 };

// ---------------- войны и страж гильдий ----------------

export const GUILD_WAR = {
  /** кристаллы каждому участнику гильдий-призёров недели */
  gems: [5, 3, 2],
  /** золото в казну призёров */
  treasury: [3000, 1500, 800],
};

export const GUILD_BOSS = {
  /** здоровье стража: на каждого участника гильдии */
  hpPerMember: 6000,
  energy: 1,
  /** награда каждому, кто бил, при победе */
  gold: 300,
  gems: 1,
  treasury: 2000,
  /** очков войны за удар */
  points: 2,
};

// ---------------- пропуск Эльтара (VK Донат) ----------------
// Цены совпадают с уровнями VK Доната в сообществе: уровень пропуска узнаётся по сумме подписки.

export interface PassTier {
  /** номер уровня, с 1 */
  t: number;
  name: string;
  emoji: string;
  /** цена уровня VK Доната, ₽ в месяц (уровни в сообществе - с такими же ценами) */
  price: number;
  /** сундук кристаллов: сразу при каждом платеже */
  chest: number;
  /** подарок покровителя: раз в день (по Москве), забирается кнопкой, не копится */
  gift: { gems: number; small: number; big: number; ore: number; herb: number; gold: number };
  /** прибавка к опыту и золоту в походах */
  xp: number;
  gold: number;
  /** бесплатные восполнения энергии в день */
  refills: number;
  /** что ещё даёт уровень (для экрана) */
  extra: string[];
  /** титул, питомец, рамка карточки */
  title?: string;
  pet?: string;
  frame?: number;
}

export const PASS: PassTier[] = [
  { t: 1, name: "Странник", emoji: "🌱", price: 99, chest: 40, gift: { gems: 2, small: 1, big: 0, ore: 1, herb: 1, gold: 100 }, xp: 0.10, gold: 0, refills: 0, title: "pass1", extra: ["титул «Покровитель Эльтара»", "значок ✦ в профиле"] },
  { t: 2, name: "Следопыт", emoji: "🔥", price: 199, chest: 90, gift: { gems: 3, small: 2, big: 0, ore: 2, herb: 2, gold: 200 }, xp: 0.15, gold: 0.10, refills: 1, extra: [] },
  { t: 3, name: "Рыцарь", emoji: "⭐", price: 349, chest: 170, gift: { gems: 4, small: 2, big: 1, ore: 3, herb: 3, gold: 350 }, xp: 0.20, gold: 0.15, refills: 1, title: "pass3", frame: 0xe8b84aff, extra: ["титул «Рыцарь Пропуска»", "золотая рамка карточки"] },
  { t: 4, name: "Лорд", emoji: "👑", price: 599, chest: 320, gift: { gems: 5, small: 2, big: 2, ore: 4, herb: 4, gold: 500 }, xp: 0.25, gold: 0.20, refills: 2, pet: "phoenix", frame: 0xe8b84aff, extra: ["питомец «Звёздный феникс»", "смена имени бесплатно раз в месяц"] },
  { t: 5, name: "Хранитель", emoji: "💠", price: 999, chest: 600, gift: { gems: 7, small: 3, big: 2, ore: 5, herb: 5, gold: 800 }, xp: 0.30, gold: 0.25, refills: 2, title: "pass5", frame: 0xb57cffff, extra: ["титул «Хранитель Эльтара»", "лиловая рамка карточки"] },
  { t: 6, name: "Легенда", emoji: "🐉", price: 1999, chest: 1300, gift: { gems: 10, small: 3, big: 3, ore: 6, herb: 6, gold: 1200 }, xp: 0.35, gold: 0.30, refills: 3, title: "pass6", frame: 0xff7a3cff, extra: ["титул «Легенда Эльтара»", "огненная рамка карточки"] },
];

/** Титулы пропуска (лежат в EXTRA_TITLES). */
export const PASS_TITLES = EXTRA_TITLES;

/** За сколько дней приходят кристаллы одного платежа (1 - сразу целиком). */
export const PASS_GRANT_DAYS = 1;

export function passTier(t: number | undefined): PassTier | undefined {
  return t ? PASS.find((x) => x.t === t) : undefined;
}


// ---------------- перевод золота ----------------
// Пороги по уровню и лимит дня - против перекачки золота с фейковых аккаунтов; комиссия идёт в фонд владельца.

export const GOLD_SEND = {
  /** с какого уровня можно отправлять и получать */
  fromLevel: 10,
  toLevel: 5,
  /** лимит отправки в день: уровень × столько; с пропуском Эльтара - ×passMul */
  perLevel: 200,
  passMul: 2,
  /** комиссия (доля), не меньше 1 🪙 */
  fee: 0.05,
  /** самый маленький перевод */
  min: 10,
};

export function goldFee(amount: number): number {
  return Math.max(1, Math.ceil(amount * GOLD_SEND.fee));
}
