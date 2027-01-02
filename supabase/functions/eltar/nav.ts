// Чтобы не искать кнопки: «Что дальше» (готовые дела героя), первые шаги новичка с подарками, поиск раздела по слову.

import { CALM_OPEN, isCalm, WARLIKE } from "./calm.ts";
import { CLUB_FROM, isOpen, LEVELS, Look, needAt } from "./levels.ts";
import { INN, innNow } from "./inn.ts";
import { GARDEN, ripe } from "./garden.ts";
import { FIND_PAGES, findReady } from "./finds.ts";
import { nextChapter } from "./tales.ts";
import { riddleOpen } from "./riddles.ts";
import { petPoints } from "./meta3.ts";
import { idlePets, stageLack, tripsReady } from "./pets.ts";
import { BALANCE, LOCATIONS, TRIAL } from "./content.ts";
import { giftReady } from "./donut.ts";
import { addXp, bestGear, bossReady, canFight, free, invMax, makeItem, minutesToEnergy, minutesToFull, minutesToHp, Player, Rng, stats, xpToNext } from "./engine.ts";
import { awakenOpen, weekId } from "./event.ts";
import { duoCalls, mentorReady } from "./bonds.ts";
import { HUNT, huntOf, huntOpen } from "./hunt.ts";
import { baitLeft, canBuild, contracts, homeTax, taxOpen } from "./life.ts";
import { homeStock, HOME, tidyNow } from "./meta3.ts";
import { BREEDS, feedCost, mounted, STABLE } from "./stable.ts";
import { raceLeft, raceMedal } from "./horse.ts";
import { FROM, letterOf, mailNew, mailReady, ML } from "./letters.ts";
import { mazeNow, MZ } from "./maze.ts";
import { SQ } from "./squad.ts";
import { RAID } from "./raid.ts";
import { battleOn, taskOf, WAR, warDay } from "./war.ts";
import { SHORE, SHORE_CHAPTERS } from "./shore.ts";
import { HD } from "./heads.ts";
import { CV, cvLeft, PF, pfCost, pfLeft, CRAFTS, SG, sgLeft, sgOpen } from "./trakt.ts";
import { LW, lwCanWake, lwReady, pageReady, wayReady } from "./saga.ts";
import { PAGES } from "./meta3.ts";
import { ARENA, WB, WORLD_BOSSES } from "./meta.ts";
import { AWAKEN_LEVEL } from "./meta2.ts";
import { arenaLeft, mskDay, openTalentTier, questProgress, questReward, trialLeft } from "./progress.ts";
import { fateOpen } from "./road.ts";
import { comebackReady } from "./comeback.ts";
import { fmt, Keyboard } from "./vk.ts";

type P = Record<string, string | number>;
type Color = "primary" | "positive" | "negative" | "secondary";
export interface Tip { b: string; a: P; why: string; c?: Color }

/** Версия нижней клавиатуры: подняли - каждый игрок один раз получит новую при следующем нажатии. */
export const KB_VER = 13;

// ---------------- где что лежит ----------------

/**
 * Дерево игры: 🏠 Главная → 8 разделов и настройки → экраны. У каждого экрана ровно одно место, туда и ведёт «◀».
 * По этому же дереву рисуются «🗺 Карта» и строка «📍 Вещи › Кузница» над экраном.
 */
export const PLACES = {
  home: { b: "Главная", a: { a: "home" } }, find: { b: "Всё", a: { a: "find" } }, mb: { b: "Моя кнопка", a: { a: "mb" } }, ow: { b: "Пульт", a: { a: "ow" } },
  map: { b: "Походы", a: { a: "map" } }, arena: { b: "Арена", a: { a: "arena" } }, pvp: { b: "Все бои", a: { a: "cat", c: "pvp" } },
  hero: { b: "Герой", a: { a: "hero" } }, dev: { b: "Развитие", a: { a: "cat", c: "dev" } },
  gear: { b: "Вещи", a: { a: "cat", c: "gear" } }, shop: { b: "Лавка", a: { a: "shop" } },
  life: { b: "Дела", a: { a: "cat", c: "life" } }, gm: { b: "Игры", a: { a: "gm" } },
  trk: { b: "Тракт", a: { a: "trk" } }, way: { b: "Путь месяца", a: { a: "way" } }, ml: { b: "Вести", a: { a: "ml" } }, cu: { b: "Битва групп", a: { a: "cu" } }, cv: { b: "Караваны", a: { a: "cv" } }, lg: { b: "Лиги", a: { a: "lg" } }, rm: { b: "Ремесло", a: { a: "rm" } }, col: { b: "Альбом", a: { a: "col" } },
  mir: { b: "Мир", a: { a: "cat", c: "mir" } }, uy: { b: "Досуг", a: { a: "cat", c: "uy" } }, tl: { b: "Истории", a: { a: "tl" } }, inn: { b: "Харчевня", a: { a: "inn" } }, sr: { b: "Соль и звёзды", a: { a: "sr" } }, fw: { b: "Сад", a: { a: "fw" } }, fwE: { b: "Обмен", a: { a: "fwE" } }, fd: { b: "Находки", a: { a: "fd" } }, zz: { b: "Забавы", a: { a: "zz" } }, bz: { b: "Своё дело", a: { a: "bz" } }, qz: { b: "Тесты", a: { a: "qz" } }, bt: { b: "Бутылка", a: { a: "bt" } },
  rk: { b: "Раскол", a: { a: "rk" } }, nbr: { b: "Берег", a: { a: "nbr" } }, fc: { b: "Сторона", a: { a: "fc" } }, wr: { b: "Война", a: { a: "wr" } },
  soc: { b: "Люди", a: { a: "cat", c: "soc" } }, more: { b: "Настройки", a: { a: "cat", c: "more" } },
  hs: { b: "Дом", a: { a: "hs" } }, hr: { b: "Конюшня", a: { a: "hr" } }, set: { b: "Комплекты", a: { a: "set" } },
  pets: { b: "Питомцы", a: { a: "pets" } }, bag: { b: "Сумка", a: { a: "bag" } }, forge: { b: "Кузница", a: { a: "forge" } }, mkt: { b: "Рынок", a: { a: "mkt" } }, auc: { b: "Аукцион", a: { a: "auc" } },
  wb: { b: "Босс мира", a: { a: "wb" } }, wbL: { b: "История", a: { a: "wbL" } }, guild: { b: "Гильдия", a: { a: "guild" } }, ghL: { b: "Гильдии", a: { a: "ghL" } }, ghA: { b: "Заявки", a: { a: "ghA" } }, ach: { b: "Достижения", a: { a: "ach" } },
} satisfies Record<string, { b: string; a: P }>;
export type Place = keyof typeof PLACES;

/** Экраны каждого места. */
const INSIDE: Partial<Record<Place, string>> = {
  home: "map hero shop nx find ev evB ow", ow: "owS",
  find: "mb", mb: "mbS",
  map: "rd rdX ab abl abloc hn hnS hnC rf wb wbH wbC tri arena top duo rk", arena: "arF dlF",
  hero: "sk skS skC tal tp tr pets ach heroF aw awP bst story ch rb card", pets: "ptc pp pf pE pS pSk pSr",
  hs: "hsR hsT hsP",
  bz: "bzx",
  gear: "bag forge mkt auc set eqB junk hr col", hr: "hrS hrB hrF hrG hrT hrR hrN hrM hrL", set: "setL setW setV",
  bag: "it eq sell sl", forge: "cgV cg rrV fg fgV fgT", mkt: "lot my buy cnl", auc: "auL auM",
  shop: "shP bgV bg stk bc bp elx elB res rsT chs chO lux lxB lxT bnk bkM alch cr",
  life: "daily q qc ct fsh fsC hs hsG hsU gather gs gc ex exG exC exR pgf way bz", way: "wayC wk",
  gm: "tavern gmS sl0 slG bj bjG bjH bjS rc rcG dr drG drP drT lk lkG lkP lkX mi miG miP miT mg mgG mgP",
  trk: "cv sg sgH sgT lg rm lw lwS lwN lwU", cv: "cvS cvL cvV cvG cvR", lg: "lgC", rm: "rmP rmW rmU rmS rmB rmL rmX", col: "colC",
  mir: "trk mz mzS mzM wv wvV sq sqH hd hdG ml cu vz vzS vzH bd bdG bdC bdL", ml: "mlA mlG mo npN", cu: "cuF cuG ga",
  rk: "nbr rl rlO rlU fc fcJ fcT fcD wr ra raR raG ep epG", nbr: "nbC", fc: "fcS fcB fcL", wr: "wrL wrS wrB",
  soc: "fr inv mn fam faC guild", guild: "gb gbH gw ghL ghA", ghL: "ghV", ghA: "ghC ghN", wb: "wbL", wbL: "wbD", ach: "ttl ts",
  uy: "gm uyM uyS rdl rdlH rdlA tl inn fw fd bt zz", zz: "zx qz luk", qz: "qzQ mtQ", tl: "sr tlO tlG", fw: "fwP fwH fwC fwS fwE", fwE: "fwG fwT fwB", fd: "fdV fdR", bt: "btW btO btA btR btN btB btX", inn: "innS innU innY",
  more: "pass hlp help about pio fund brg",
};
const PARENT: Record<string, Place> = {};
for (const [k, v] of Object.entries(INSIDE)) for (const a of v.split(" ")) PARENT[a] = k as Place;
/** Куда вернуться с экрана. */
export function parentOf(x: P): Place | undefined {
  const a = String(x.a);
  if (a === "cat") return x.c === "dev" ? "hero" : x.c === "pvp" ? "map" : x.c === "trk" ? "mir" : "home";
  if (a === "find" && x.s) return "find";
  if (a === "how") return x.k === "nick" || x.k === "promo" ? "more" : "soc";
  return PARENT[a];
}
/** Путь от главной до места экрана: [Вещи, Кузница]. Самой главной в нём нет. */
export function pathOf(x: P): Place[] {
  const out: Place[] = [];
  for (let k = parentOf(x); k && k !== "home"; k = parentOf(PLACES[k].a)) out.unshift(k);
  return out;
}

export interface Leaf { b: string; a: P; t: string }
export interface Branch { k: Place; e: string; t: string; in: Leaf[] }
const leaf = (b: string, a: string | P, t: string): Leaf => ({ b, a: typeof a === "string" ? { a } : a, t });
/** Карта игры: что в каком разделе лежит. До 9 строк в разделе - столько кнопок помещается на экран. */
export const TREE: Branch[] = [
  { k: "map", e: "⚔", t: "земли, новый берег, боссы, арена", in: [
    leaf("🗺 Земли", "map", "бои за опыт и вещи"), leaf("🌋 Раскол", "rk", "новый берег, война сторон, рейды"), leaf("🐾 Охота дня", "hn", "пять боёв и вожак"), leaf("🤖 Автобой", "ab", "герой сражается сам"),
    leaf(`${TRIAL.emoji} Башня`, "tri", "волны врагов"), leaf("🐲 Босс мира", "wb", "бьём всем миром"), leaf("🏟 Арена", "arena", "бои по рейтингу и дуэли"),
    leaf("👬 Вдвоём", "duo", "подземелье с другом"), leaf("🏆 Топ", "top", "лучшие герои"),
  ] },
  { k: "hero", e: "👤", t: "сила, таланты, питомцы", in: [
    leaf("📊 Характеристики", "heroF", "всё о герое"), leaf("🔥 Умения", "sk", "три умения для боя"), leaf("🌟 Таланты", "tal", "бонусы по мере роста"), leaf("🐾 Питомцы", "pets", "спутники с бонусами"),
    leaf("🏅 Достижения", "ach", "награды и титулы"), leaf("✨ Пробуждение", "aw", "путь класса"), leaf("📚 Бестиарий", "bst", "изученные враги"),
    leaf("📖 Летопись", "story", "сюжет Эльтара"), leaf("♻ Новый путь", "rb", "начать заново сильнее"),
  ] },
  { k: "gear", e: "🎒", t: "сумка, кузница, рынок", in: [
    leaf("🎒 Сумка", "bag", "надеть и продать"), leaf("⚡ Надеть лучшее", "eqB", "соберёт сильный набор"), leaf("⚒ Кузница", "forge", "заточить и выковать"),
    leaf("🧩 Комплекты", "set", "бонусы за набор вещей"), leaf("🐎 Конюшня", "hr", "лошадь для дороги"), leaf("🏇 Скачки", "hrR", "трасса дня и медали"), leaf("⚖ Рынок", "mkt", "вещи от игроков"), leaf("🔨 Аукцион", "auc", "кто больше даст"),
    leaf("📔 Альбом", "col", "все виды вещей"),
  ] },
  { k: "shop", e: "🏪", t: "зелья, вещи, банк", in: [
    leaf("🧪 Зелья", "shP", "а ещё ножи и свитки"), leaf("⚗ Алхимик", "alch", "зелья из трав"), leaf("✨ Эликсиры", "elx", "усиления на 2 часа"),
    leaf("🎽 Снаряжение", "bgV", "вещи вашего класса"), leaf("🛒 Товар дня", "stk", "вещи получше"), leaf("🌿 Ресурсы", "res", "купить и продать"),
    leaf("🎁 Сундуки", "chs", "что внутри, решит удача"), leaf("🏦 Банк", "bnk", "хранит и растит золото"), leaf("👑 Роскошь", "lux", "место в сумке, титулы"),
  ] },
  { k: "life", e: "📜", t: "дар, задания, дом, своё дело", in: [
    leaf("🎁 Дар", "daily", "подарок каждый день"), leaf("🧭 Сегодня", "q", "пять дел на день"), leaf("🎯 Контракты", "ct", "охота недели"),
    leaf("⛏ Промысел", "gather", "руда и травы"), leaf("🎣 Рыбалка", "fsh", "ловите рыбу без энергии"), leaf("🏡 Дом", "hs", "комнаты и урожай"),
    leaf("🐾 Вылазки", "ex", "питомцы ищут ресурсы"), leaf("📆 Путь месяца", "way", "награды за дела и ваша неделя"), leaf("💼 Своё дело", "bz", "работа, ферма, бизнес"),
  ] },
  { k: "mir", e: "🌍", t: "тракт, лабиринт, судьба мира", in: [
    leaf("🛤 Тракт", "trk", "караваны, осада, лиги, ремесло"),
    leaf("🌀 Лабиринт", "mz", "новая карта каждый день"), leaf("⚖ Судьба мира", "wv", "решаем вместе, куда идёт сюжет"), leaf("⚔ Отряд", "sq", "нанять спутников в бой"),
    leaf("🎯 Головы", "hd", "охота за наградой"), leaf("📨 Вести", "ml", "письма и поручения"), leaf("🚩 Битва групп", "cu", "ваша группа ВК против других"),
    leaf("🐉 Вызов", "vz", "пять ударов и ссылка другу"), leaf("🏗 Стройка", "bd", "строим всем миром"),
  ] },
  { k: "uy", e: "🎲", t: "игры, загадка, истории, харчевня", in: [
    leaf("🎲 Игры", "gm", "таверна и мини-игры"),
    leaf("🧩 Загадка", "rdl", "одна на всех, каждый день"), leaf("📚 Истории", "tl", "решают ваши ответы"), leaf("🍲 Харчевня", "inn", "накормить гостей"),
    leaf("🌻 Сад", "fw", "вывести редкие цветы"), leaf("🖼 Находки", "fd", "рыбы, цветы, открытки"), leaf("🍾 Бутылка", "bt", "письмо незнакомцу"),
    leaf("🎈 Забавы", "zz", "слово дня, игры с другом, тесты"),
    leaf("🌾 Мирно", "uyM", "играть без боёв"),
  ] },
  { k: "soc", e: "👥", t: "гильдия, семья, письма", in: [
    leaf("👥 Мои друзья", "fr", "список и заявки"), leaf("🤝 Пригласить", "inv", "награды за друзей"), leaf("🏰 Гильдия", "guild", "союз героев"),
    leaf("🎓 Наставник", "mn", "награды обоим"), leaf("💞 Семья", "fam", "общий очаг"), leaf("✉ Письмо", { a: "how", k: "pm" }, "написать игроку"),
    leaf("🎁 Подарить", { a: "how", k: "gift" }, "кристаллы другу"), leaf("💰 Перевод", { a: "how", k: "send" }, "золото другу"), leaf("🔎 Игрок", { a: "how", k: "find" }, "профиль по ID"),
  ] },
  { k: "more", e: "⚙", t: "ник, напоминания, помощь", in: [
    leaf("🔔 Напоминания", { a: "cat", c: "more" }, "включить и выключить"), leaf("💳 Пропуск", "pass", "кристаллы и подарки"), leaf("✏ Ник", { a: "how", k: "nick" }, "сменить имя"),
    leaf("🎟 Промокод", { a: "how", k: "promo" }, "ввести код"), leaf("❓ Помощь", "hlp", "с чего начать"), leaf("📜 Команды", "help", "все команды"),
    leaf("🏁 Конкурс", "pio", "первые герои Эльтара"), leaf("📖 Об игре", "about", "что это за мир"),
  ] },
];
/** Большие экраны внутри разделов: своих нижних кнопок у них нет, всё открывается под сообщением. */
export const NEST: Branch[] = [
  { k: "gm", e: "🎲", t: "таверна и мини-игры", in: [
    leaf("🎲 Кости", "tavern", "кто выбросит больше"), leaf("🎰 Руны", "sl0", "три в ряд и клад дракона"), leaf("🃏 Двадцать одно", "bj", "обыграйте Борна"),
    leaf("🐺 Гонки", "rc", "ставка на зверя"), leaf("🚪 Двери", "dr", "чем дальше, тем богаче"), leaf("🔐 Замок", "lk", "подберите руны"),
    leaf("💣 Копи", "mi", "поле с ловушками"), leaf("🧙 Фальк", "mg", "разгадайте чары"),
  ] },
  { k: "trk", e: "🛤", t: "караваны, осада, ремесло", in: [
    leaf("🐫 Караваны", "cv", "везти товар, грабить, охранять"), leaf("🏰 Осада", "sg", "гильдии бьются за замок"), leaf("🏆 Лиги", "lg", "скачки и арена с равными"),
    leaf("⚒ Ремесло", "rm", "делать товар и продавать"), leaf("🏪 Мастера", "rmS", "товары от игроков"), leaf("🗡 Легенда", "lw", "оружие класса с историей"),
  ] },
  { k: "rk", e: "🌋", t: "новый берег, война сторон, рейды", in: [
    leaf("🏖 Берег", "nbr", "пять земель и боссы в три фазы"), leaf("⚔ Война", "wr", "чьи земли и битва каждый вечер"), leaf("⚑ Моя сторона", "fc", "звание, поручение, лавка"),
    leaf("🐲 Рейд", "ra", "отрядом на врага недели"), leaf("💠 Реликвии", "rl", "вещи, меняющие бой"), leaf("📆 Эпоха", "ep", "кто удержит берег"),
  ] },
  { k: "arena", e: "🏟", t: "", in: [leaf("🤺 Дуэль", "dlF", "вызов другу")] },
  { k: "way", e: "📆", t: "", in: [leaf("📅 Неделя", "wk", "ваши успехи")] },
  { k: "ml", e: "📨", t: "", in: [leaf("📯 Молва", "mo", "чем заняты странники")] },
  { k: "cu", e: "🚩", t: "", in: [leaf("📣 Группа", "ga", "золото за комментарии")] },
];
export const ALL = [...TREE, ...NEST];
const same = (x: P, y: P) => x.a === y.a && (x.a !== "how" || x.k === y.k) && x.a !== "cat";
const words = (s: string) => s.replace(/^[^\p{L}]+/u, "");
/** Короткие подписи для нижних кнопок: по две в ряд, до 13 знаков. */
const SHORT: Record<string, string> = { way: "📆 Путь",  heroF: "👤 Герой", aw: "✨ Пробудить", eqB: "⚡ Лучшее", bj: "🃏 21", wv: "⚖ Судьба", cu: "🚩 Битва", fc: "⚑ Сторона" };
/** Нижние кнопки, которые владелец назначил всем (tune.ts). Пусто - обычный набор. */
export const LOW: { over: string[] } = { over: [] };
/** Имя кнопки для хранения: «fsh», «cat:gear», «how:pm». */
export const keyOf = (a: P): string => [a.a, ...(a.a === "cat" ? [a.c] : a.a === "how" ? [a.k] : [])].join(":");
/** Пульт владельца: такая своя кнопка есть только у него. */
export const OWN_KEY = "ow";
/** Всё, что можно поставить вниз: разделы и функции. */
let keys: Map<string, { b: string; a: P }> | null = null;
export function lowKeys(): Map<string, { b: string; a: P }> {
  if (keys) return keys;
  keys = new Map([["home", { b: "🏠 Главная", a: PLACES.home.a }], ["find", { b: "☰ Всё", a: PLACES.find.a }]]);
  for (const b of TREE) keys.set(keyOf(PLACES[b.k].a), { b: `${b.e} ${PLACES[b.k].b}`, a: PLACES[b.k].a });
  // «Арена» и «Рынок» раньше разделов с тем же адресом: берём подпись функции
  for (const b of ALL) for (const l of b.in) if (l.a.a !== "cat") keys.set(keyOf(l.a), { b: shortOf(l), a: l.a.a === "heroF" ? { a: "hero" } : l.a });
  keys.set("hero", { b: "👤 Герой", a: PLACES.hero.a });
  keys.set("map", { b: "⚔ В бой", a: PLACES.map.a });
  keys.set("ev", { b: "🎪 Ярмарка", a: { a: "ev" } });
  return keys;
}
/** Своя кнопка героя: выбранная или приглашение выбрать. */
export function mineOf(p: Look | undefined): { b: string; a: P } {
  const k = p?.data.mb;
  if (k === OWN_KEY) return { b: "👑 Пульт", a: { a: "ow" } };
  const x = k ? lowKeys().get(k) : undefined;
  return x && !lockOf(p as Player, x.a) ? x : { b: "⭐ Моя кнопка", a: { a: "mb" } };
}
/**
 * Нижние кнопки: одни и те же, где бы герой ни был. Внизу дела, а разделы живут в «Всё».
 * Новичку четыре кнопки, остальные приходят до 5 уровня. У мирного героя вместо боя рыбалка, вместо сумки досуг.
 */
export function lowList(p: Look | undefined): { b: string; a: P; c: Color }[] {
  const calm = !!p && isCalm(p as Player), lv = !p || p.data.rb ? 99 : p.level, all = secOpen(p, "find"), K = lowKeys();
  const own = mineOf(p), last = all ? { ...K.get("find")!, c: "primary" as Color } : { b: "❓ Помощь", a: { a: "hlp" }, c: "secondary" as Color };
  if (LOW.over.length) {
    const mid = LOW.over.map((k) => k === "mb" ? own : K.get(k)).filter((x): x is { b: string; a: P } => !!x && !(p && lockOf(p as Player, x.a)));
    return [{ ...K.get("home")!, c: "positive" }, ...mid.slice(0, 8).map((x) => ({ ...x, c: "primary" as Color })), last];
  }
  return ([
    [1, { ...K.get("home")!, c: "positive" }],
    [1, calm ? { ...K.get("fsh")!, c: "primary" } : { ...K.get("map")!, c: "negative" }],
    [2, { ...K.get("q")!, c: "primary" }],
    [3, { ...K.get("daily")!, c: "primary" }],
    [1, { ...K.get("hero")!, c: "primary" }],
    [3, { ...K.get(calm ? "cat:uy" : "bag")!, c: "primary" }],
    [4, { ...K.get("bz")!, c: "primary" }],
    [2, { ...K.get("shop")!, c: "primary" }],
    [4, { ...own, c: own.a.a === "mb" ? "secondary" : "primary" }],
    [1, last],
  ] as [number, { b: string; a: P; c: Color }][]).filter(([l]) => lv >= l).map(([, x]) => x);
}
/** Отпечаток набора: изменился - пора прислать новые кнопки. */
export const lowMark = (l: { b: string }[]): string => {
  let h = 7;
  for (const c of l.map((x) => x.b).join("|")) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return `low:${h.toString(36)}`;
};
const bare = (s: string) => words(s).toLowerCase().replace(/ё/g, "е").trim();
/** Подписи нижних кнопок: набранная руками, с эмодзи или без, подпись открывает то же, что и сама кнопка. */
let labels: Map<string, P> | null = null;
export function byLabel(text: string): P | undefined {
  if (!labels) {
    labels = new Map();
    const add = (b: string, a: P) => { if (!labels!.has(bare(b))) labels!.set(bare(b), a); };
    for (const l of lowList(undefined)) add(l.b, l.a);
    for (const b of TREE) add(PLACES[b.k].b, PLACES[b.k].a);
    add("Карта", PLACES.find.a);
    for (const b of TREE) for (const l of b.in) if (l.a.a !== "cat") add(shortOf(l), l.a.a === "heroF" ? { a: "hero" } : l.a);
    add("❓ Помощь", { a: "hlp" });
  }
  // «⚔ Походы» и «походы», но не «!походы» и не «походы 5»
  return /^[^\p{L}\p{N}!/.,?«"(-]*\p{L}[\p{L} ]*$/u.test(text.trim()) ? labels.get(bare(text)) : undefined;
}
export const shortOf = (l: Leaf): string => SHORT[String(l.a.a)] ?? l.b;
/** Нижние кнопки раздела: всё, что в нём открыто. */
export function panel(p: Player, k: Place): { b: string; a: P }[] {
  return (TREE.find((x) => x.k === k)?.in ?? []).filter((l) => !lockOf(p, l.a) && l.a.a !== "cat")
    .map((l) => ({ b: SHORT[String(l.a.a)] ?? l.b, a: l.a.a === "heroF" ? { a: "hero" } : l.a }));
}
/** Раздел, если экран - его первая страница (на ней и меняются нижние кнопки). */
export function hubOf(x: P): Place | undefined {
  const a = String(x.a);
  return a === "home" ? "home" : a === "more" ? "more" : ["map", "hero", "shop"].includes(a) || (a === "cat" && x.c !== "trk") ? rootOf(x) : undefined;
}
/** Строка над экраном: «📍 Вещи › Кузница». Пусто, если экран открыт прямо с главной. */
export function crumb(x: P): string {
  const own = ALL.flatMap((b) => b.in).find((l) => same(l.a, x) && l.a.a !== "map");
  const names = [...pathOf(x).map((k) => PLACES[k].b as string), ...(own ? [words(own.b)] : x.a === "cat" && (x.c === "dev" || x.c === "pvp") ? [PLACES[x.c as Place].b] : [])];
  const uniq = names.filter((n, i) => n !== names[i - 1]);
  return uniq.length > 1 && x.a !== "find" ? `📍 ${uniq.join(" › ")}` : "";
}
/** Раздел, в котором лежит экран: для ❗ на главной. */
export const rootOf = (x: P): Place => pathOf(x)[0] ?? (TREE.find((b) => JSON.stringify(PLACES[b.k].a) === JSON.stringify({ a: x.a, ...(x.c ? { c: x.c } : {}) }))?.k ?? "home");
/** Разделы, которые появляются внизу, на главной и на карте не сразу. Новичку сначала хватает боя, героя и вещей. */
export const SECT: Partial<Record<Place, number>> = Object.fromEntries((["shop", "life", "more", "uy", "find", "soc", "mir"] as Place[]).map((k) => [k, LEVELS[k]]));
export type { Look };
/** Открыт ли раздел герою. Без героя - всё меню целиком. */
export const secOpen = (p: Look | undefined, k: string): boolean => !(k in SECT) || isOpen(p, k);
/** С какого уровня откроется строка карты; 0 - уже открыта. */
export const lockOf = (p: Player, x: P): number => tooEarly(p, x.a) ? needAt(p, String(x.a)) : 0;

// ---------------- разделы открываются по мере роста ----------------

/**
 * Что открывается по уровню и как называется в вестях; без имени - молча. l - уровень новой таблицы (levels.ts), у прежних героев свой: needAt.
 */
export const EARLY: Record<string, { l: number; t: string }> = Object.fromEntries(Object.entries({
  rdl: "🧩 Загадка дня", tl: "📚 Истории", inn: "🍲 Харчевня", fw: "🌻 Сад", fd: "🖼 Находки", bt: "🍾 Бутылка",
  sk: "🔥 Второе умение", forge: "⚒ Кузница", fsh: "🎣 Рыбалка", story: "📖 Летопись",
  ct: "🎯 Контракты", wk: "📅 Неделя", gm: "🎲 Игры", trk: "🛤 Тракт", bd: "🏗 Стройка", pets: "🐾 Питомцы", ex: "🐾 Вылазки", wbL: "", card: "🖼 Карточка", ttl: "🎖 Титулы",
  hs: "🏡 Дом", hr: "🐎 Конюшня", hrR: "🏇 Скачки", mkt: "⚖ Рынок", tri: "🗼 Башня", duo: "👬 Поход вдвоём", arena: "🏟 Арена", dlF: "🤺 Дуэли", guild: "🏰 Гильдия", bst: "📚 Бестиарий", mn: "🎓 Наставник",
  wv: "⚖ Судьба мира", mz: "🌀 Лабиринт", ml: "📨 Вести", mo: "📯 Молва", cu: "🚩 Битва групп", sq: "⚔ Отряд", hd: "🎯 Головы",
  way: "📆 Путь месяца", col: "📔 Альбом", lg: "🏆 Лиги", cv: "🐫 Караваны", sg: "🏰 Осада", rm: "⚒ Ремесло", rmS: "", lw: "🗡 Легенда",
  auc: "🔨 Аукцион", set: "🧩 Комплекты", fam: "", nbr: "", wr: "", fc: "", ra: "🐲 Рейды", rl: "", ep: "", rk: "🌋 Раскол",
  ab: "🤖 Автобой", hn: "🐾 Охота дня", aw: "✨ Пробуждение", rb: "♻ Новый путь",
}).map(([k, t]) => [k, { l: LEVELS[k], t }]));
const tooEarly = (p: Player, a: unknown) => String(a) in EARLY && !isOpen(p, String(a)) && !owned(p, String(a));

/** Это нужно новичку с первых минут или ничего не открывает: никогда не запираем. */
const ALWAYS = new Set(["ga", "daily", "gather", "q", "inv", "how", "map", "hero", "home"]);
/** Герой уже владеет этим: запирать своё нельзя, даже если уровень мал. */
const owned = (p: Player, a: string): boolean => {
  const d = p.data;
  if (a === "ab") return !!d.ab;
  if (a === "guild" || a === "gb" || a === "gw") return !!p.guild_id;
  if (a === "hr" || a === "hrR") return !!d.hr;
  if (a === "hs") return !!d.home;
  if (a === "pets" || a === "ex") return !!d.pets?.length;
  if (a === "mn") return !!(d.men || d.menIn?.length);
  if (a === "fam") return !!d.fam;
  // знамя взяли по ссылке группы: битва ждёт, даже если остальной «Мир» ещё закрыт
  if (a === "cu") return !!d.cu?.c && p.level >= CLUB_FROM;
  return a === "fr" && !!(d.frIn?.length || d.fr?.length);
};
/** Закрыто ли место: уровень, на котором откроется, или 0. Кнопки внутри уже открытых экранов и ответы другим игрокам не трогаем. */
export function shutAt(p: Player, x: P): number {
  const a = String(x.a);
  // мирной жизнью можно заняться на любом уровне: так просят те, кому не по душе бои
  if (p.data.rb || a === "uyM" || ALWAYS.has(a) || owned(p, a)) return 0;
  const k = a === "dice" ? "gm" : ALL.find((b) => JSON.stringify(PLACES[b.k].a) === JSON.stringify({ a, ...(x.c ? { c: x.c } : {}) }) || b.in.some((l) => l.a.a === a && a !== "cat"))?.k;
  // настройки, пропуск и помощь нужны всем и всегда
  return Math.max(...[a, k && k !== "more" ? k : ""].map((x) => (x in EARLY || x in SECT) && !isOpen(p, x) ? needAt(p, x) : 0));
}

/** Меню раздела для этого героя: без кнопок и строк, до которых он ещё не дорос. */
export function gradual<V extends { text: string; kb?: unknown }>(p: Player, v: V): V {
  const kb = v.kb as Keyboard | undefined;
  if (!kb?.inline) return v;
  const word = (s: string) => s.replace(/[^\p{L} ]/gu, "").trim().split(" ")[0].toLowerCase();
  const hidden = new Map<string, string>();
  const rows = kb.buttons.map((r) => r.filter((b) => {
    const x = b.action as { payload?: string; label?: string }, a = JSON.parse(String(x.payload ?? "{}")).a;
    if (!tooEarly(p, a)) return true;
    hidden.set(word(String(x.label)), a);
    return false;
  })).filter((r) => r.length);
  if (!hidden.size) return v;
  const next = Math.min(...[...hidden.values()].map((a) => needAt(p, a)));
  const soon = [...hidden.values()].filter((a) => needAt(p, a) === next && EARLY[a].t).map((a) => EARLY[a].t);
  // строка раздела: «⚒ Кузница - ...»; сводки вида «Друзей: 0» не трогаем
  const text = v.text.split("\n").filter((l) => !(/ - /.test(l) && hidden.has(word(l)))).join("\n").replace(/\n{3,}/g, "\n\n");
  return { ...v, text: soon.length ? `${text.trimEnd()}\n\n🔓 С ${next} уровня:\n${soon.map((x) => `      ${x}`).join("\n")}` : text, kb: { ...kb, buttons: rows } };
}

/** Что открылось с новыми уровнями: разделы и функции (ключи для уроков). */
export function openedAt(p: Player, from: number): { sect: Place[]; fn: string[] } {
  const calm = isCalm(p), fresh = (k: string) => needAt(p, k) > from && needAt(p, k) <= p.level && !(calm && (CALM_OPEN.has(k) || WARLIKE.has(k)));
  return { sect: (Object.keys(SECT) as Place[]).filter(fresh), fn: Object.keys(EARLY).filter((k) => EARLY[k].t && fresh(k) && !(k in SECT)) };
}

// ---------------- первые шаги ----------------

interface Step { t: string; hint: string; b: string; a: P; done: (p: Player) => boolean; gold: number; gems?: number; weapon?: boolean; potion?: number; xp?: number }

export const STEPS: Step[] = [
  { t: "Победите первого врага", hint: "Враг замахнётся - закройтесь защитой и бейте в ответ.", b: "⚔ В бой!", a: { a: "go", l: LOCATIONS[0].id }, done: (p) => p.data.wins >= 1, gold: 50, weapon: true },
  { t: "Наденьте снаряжение", hint: "Герой сам выберет лучшее из сумки.", b: "⚡ Надеть лучшее", a: { a: "eqB" }, done: (p) => Object.keys(p.data.eq).length > 0, gold: 50, potion: 2 },
  { t: "Заберите дар дня", hint: "Он ждёт каждый день, на седьмой дают кристаллы.", b: "🎁 Забрать дар", a: { a: "daily" }, done: (p) => !!p.data.daily, gold: 50, xp: 20 },
  { t: "Отправьте героя на промысел", hint: "Руда и травы копятся, пока вас нет.", b: "⛏ На промысел", a: { a: "gather" }, done: (p) => !!p.data.gather || (p.data.c?.gather ?? 0) > 0, gold: 80 },
  { t: "Выполните задание дня", hint: "Откройте «Сегодня», сделайте одно дело и заберите награду.", b: "🧭 Сегодня", a: { a: "q" }, done: (p) => (p.data.c?.quests ?? 0) > 0 || !!p.data.q?.list.some((q) => q.done), gold: 100, potion: 2 },
  { t: "Дорастите до 5 уровня", hint: "Откроются новые земли и первый талант.", b: "🗺 Земли", a: { a: "map" }, done: (p) => p.level >= 5, gold: 200, gems: 5 },
];

/** Первые шаги мирного героя: столько же, но без единого боя. */
export const CALM_STEPS: Step[] = [
  { t: "Поймайте первую рыбу", hint: "Забросьте удочку и следите за поплавком.", b: "🎣 К заводи", a: { a: "fsh" }, done: (p) => (p.data.fish?.got ?? 0) > 0, gold: 50, xp: 20 },
  { t: "Накормите гостя", hint: "Послушайте, что он говорит, и угадайте блюдо.", b: "🍲 Харчевня", a: { a: "inn" }, done: (p) => (p.data.c?.guest ?? 0) > 0, gold: 80, xp: 20 },
  { t: "Ответьте на загадку дня", hint: "Она одна на весь Эльтар и меняется каждую ночь.", b: "🧩 Загадка", a: { a: "rdl" }, done: (p) => (p.data.c?.riddle ?? 0) > 0, gold: 80 },
  { t: "Заберите дар дня", hint: "Он ждёт каждый день, на седьмой дают кристаллы.", b: "🎁 Забрать дар", a: { a: "daily" }, done: (p) => !!p.data.daily, gold: 50, xp: 20 },
  { t: "Дочитайте историю", hint: "Пять минут, без боёв, а чем кончится, решаете вы.", b: "📚 Истории", a: { a: "tl" }, done: (p) => (p.data.c?.tale ?? 0) > 0, gold: 100 },
  { t: "Дорастите до 5 уровня", hint: "Рыба, гости и загадки дают опыт каждый день.", b: "🎲 Досуг", a: { a: "cat", c: "uy" }, done: (p) => p.level >= 5, gold: 200, gems: 5 },
];
export const stepsOf = (p: Player): Step[] => (isCalm(p) ? CALM_STEPS : STEPS);

/** Последний шаг самый долгий: показываем, сколько осталось, и ведём сразу к делу, а не на карту. */
function lastStep(p: Player, s: Step): Step {
  const need = Math.max(1, xpToNext(p.level) - p.xp), left = 5 - p.level;
  const hint = `${left > 1 ? `Осталось уровней: ${left}. ` : ""}До ${p.level + 1} уровня ${fmt(need)} ✨ опыта.`;
  if (isCalm(p)) return { ...s, hint };
  const land = LOCATIONS.filter((l) => p.level >= l.minLevel).at(-1)!;
  return canFight(p.data)
    ? { ...s, hint: `${hint} За него откроется первый талант.`.replace("За него", left > 1 ? "На 5 уровне" : "Там"), b: "⚔ В бой!", a: { a: "go", l: land.id } }
    : { ...s, hint: `${hint} Энергия восстановится сама, а пока опыт дают дела дня.`, b: "🧭 Сегодня", a: { a: "q" } };
}

/** Текущий шаг новичка или null (шаги пройдены или герой создан раньше). */
export function step(p: Player): { i: number; s: Step; ready: boolean } | null {
  const t = p.data.tut;
  const l = stepsOf(p);
  if (!t || t.n >= l.length) return null;
  const ready = !!t.ok || l[t.n].done(p);
  return { i: t.n, s: t.n === l.length - 1 && !ready ? lastStep(p, l[t.n]) : l[t.n], ready };
}

/** Запомнить, что шаг сделан: награду можно забрать и позже. */
export function stepSync(p: Player): void {
  const x = step(p);
  if (x?.ready) p.data.tut!.ok = true;
}

export function stepReward(s: Step): string {
  return [`+${s.gold} 🪙`, ...(s.xp ? [`+${s.xp} ✨`] : []), ...(s.gems ? [`+${s.gems} 💎`] : []), ...(s.potion ? [`+${s.potion} 🧪`] : []), ...(s.weapon ? ["🔵 редкое оружие"] : [])].join(", ");
}

/** Забрать подарок шага. null - шаг ещё не сделан или уже забран. */
export function stepClaim(p: Player, i: number, rng: Rng): Step | null {
  const x = step(p);
  if (!x || x.i !== i || !x.ready) return null;
  const s = x.s;
  p.gold += s.gold;
  p.gems += s.gems ?? 0;
  p.data.potions.small += s.potion ?? 0;
  // первое оружие заметно сильнее стартового: редкое и своего класса
  if (s.weapon && p.data.inv.length < invMax(p)) p.data.inv.push({ ...makeItem(p, rng, "weapon", 2, 1, 2, "own"), ilvl: 1 });
  if (s.xp) addXp(p, s.xp);
  p.data.tut = { n: i + 1 };
  return s;
}

// ---------------- что делать дальше ----------------

export interface TipCtx { now: number; boss?: { active: boolean; left: number; prize: boolean }; build?: { prize: boolean } }

const bossOf = (k?: string) => WORLD_BOSSES.find((b) => b.key === k);
export function tipCtx(p: Player, now: number, wb: { active: boolean; my_hits: number; key?: string } | null, pend: number[], built: number[]): TipCtx {
  return {
    now,
    boss: { active: !!wb?.active, left: p.data.nl ? 1 : (bossOf(wb?.key)?.hits ?? WB.maxHits) - (wb?.my_hits ?? 0), prize: pend.some((x) => !(p.data.wbc ?? []).includes(x)) },
    build: { prize: built.some((x) => !(p.data.bld ?? []).includes(x)) },
  };
}

/** Короткий список «что дальше»: новичку - шаг и три дела, остальным - четыре. */
export function nextTips(p: Player, all: Tip[]): Tip[] {
  const st = step(p);
  return all.filter((t) => !st || st.ready || t.a.a !== st.s.a.a).slice(0, st ? 3 : 4);
}

/** Дела героя по важности: сначала то, что можно просто забрать. */
export function tips(p: Player, x: TipCtx): Tip[] {
  const d = p.data, out: Tip[] = [], s = stats(p), calm = isCalm(p);
  const add = (cond: unknown, b: string, a: P, why: string, c?: Color) => {
    // мирного героя в бой не зовём; своё готовое и начатый бой видны всегда
    if (cond && !(calm && !d.battle && c !== "positive" && WARLIKE.has(String(a.a)))) out.push({ b, a, why, c });
  };
  add(d.battle, "⚔ Продолжить бой", { a: "map" }, "враг ждёт вашего хода", "negative");
  add(d.gather && x.now >= d.gather.end, "⛏ Забрать добычу", { a: "gc" }, "промысел закончен", "positive");
  add(comebackReady(p, x.now), "🎁 Забрать гостинец", { a: "rtG" }, "за возвращение в Эльтар", "positive");
  add(d.rd?.cur, "❗ Встреча на дороге", { a: "rd" }, "кто-то ждёт вашего решения", "positive");
  add(fateOpen(p), "⚖ Принять решение", { a: "fate", c: fateOpen(p) ?? 0 }, "босс пал, но глава не закончена", "positive");
  const verdict = SHORE_CHAPTERS.find((c) => d.bk?.[SHORE[c.land - 11].boss.key] && !d.sh?.c?.[c.land]), fc = d.fc;
  add(verdict, "⚖ Решить судьбу берега", { a: "nbC", l: verdict?.land ?? 11 }, "босс берега пал, слово за вами", "positive");
  add(p.level >= WAR.level && !fc, "⚑ Выбрать сторону", { a: "fc" }, "три силы спорят за новый берег", "positive");
  add(fc?.r, "🏆 Награда эпохи", { a: "epG" }, "за службу своей стороне", "positive");
  if (fc?.d === warDay(x.now)) {
    const t = taskOf(p);
    add(!t.ok && t.done >= t.n, "🎁 Сдать поручение", { a: "fcT" }, "ваша сторона довольна", "positive");
  }
  add(fc && battleOn(x.now) && (fc.d !== warDay(x.now) || (fc.h ?? 0) < WAR.hits), "🔥 Битва за берег", { a: "wr" }, "идёт до 21:00, вас ждут", "negative");
  add(x.boss?.prize, "🎁 Награда за босса", { a: "wbC" }, "мировой босс побеждён", "positive");
  add(x.now - (d.daily?.last ?? 0) >= 20 * 3_600_000, "🎁 Забрать дар", { a: "daily" }, "подарок дня готов", "positive");
  add(x.build?.prize, "🎁 Награда строителю", { a: "bdC" }, "общая стройка закончена", "positive");
  const q = d.q?.list.filter((k) => !k.done && questProgress(p, k) >= k.need).length ?? 0;
  add(q, "🧭 Награды за дела", { a: "q" }, `выполнено: ${q}`, "positive");
  const ct = contracts(p, x.now).l.filter((k) => !k.d && k.n >= k.need).length, home = homeStock(d, x.now);
  add(ct, "🎯 Награда контракта", { a: "ct" }, `выполнено: ${ct}`, "positive");
  add(tripsReady(p, x.now), "🐾 Добыча питомца", { a: "exC" }, "вернулся из похода", "positive");
  add(!!d.home?.st && p.gold >= homeTax(p), "🕯 Заплатить налог", { a: "hsT" }, d.home?.st === 2 ? "дом опечатан, бонусы не работают" : "дом запущен, бонусы вполовину", "positive");
  add(home.herb + home.ore >= 5, "🧺 Собрать урожай", { a: "hsG" }, "в доме созрели запасы", "positive");
  add(giftReady(p, x.now), "🎀 Подарок покровителя", { a: "pgf" }, "подарок по пропуску", "positive");
  add(mentorReady(p), "🎓 Награда ученика", { a: "mnG" }, "новая ступень пройдена", "positive");
  add(d.menIn?.length, "🎓 Просятся в ученики", { a: "mn" }, `новых: ${d.menIn?.length}`, "positive");
  add(duoCalls(p, x.now).length, "👬 Зовут в поход", { a: "duo" }, "друг ждёт вас в подземелье", "positive");
  add(d.fam && d.fam !== mskDay(x.now), "💞 Забота о семье", { a: "faC" }, "награда вам и супругу", "positive");
  add(d.frIn?.length, "👥 Заявки в друзья", { a: "fr" }, `новых: ${d.frIn?.length}`, "positive");
  add(openTalentTier(p) !== null, "🌟 Выбрать талант", { a: "tal" }, "постоянный бонус герою", "positive");
  add(awakenOpen(p), "✨ Пробудить героя", { a: "aw" }, "открылся путь класса", "positive");
  add(!d.battle && bestGear(p).length > 0, "⚡ Надеть лучшее", { a: "eqB" }, "в сумке есть вещи сильнее", "positive");
  add(!d.battle && d.hp < s.maxHp * 0.4 && d.potions.small + d.potions.big > 0, "🧪 Выпить зелье", { a: "drink", r: "hero" }, `здоровье ${fmt(d.hp)} из ${fmt(s.maxHp)}`);
  // на ногах еле стоит: в бой не зовём, сначала лечиться
  const weak = !d.battle && d.hp < s.maxHp * 0.3, rest = `здоровье полное через ${minutesToHp(p)} мин`;
  add(weak && d.potions.small + d.potions.big === 0, "❤ Купить зелье", { a: "shP" }, `${rest}, зелье лечит сразу`);
  add(d.ab?.run, "🤖 Автобой идёт", { a: "ab" }, "посмотреть, как дела");
  if (!d.battle && !d.ab?.run) {
    const boss = !weak && (d.energy >= BALANCE.fightEnergy || d.sgu) && LOCATIONS.find((l) => p.level >= l.minLevel && !d.bk?.[l.boss.key] && bossReady(p, l));
    add(x.boss?.active && x.boss.left > 0 && d.energy >= 2, "🐲 Бить мирового босса", { a: "wb" }, `осталось атак: ${x.boss?.left}`, "negative");
    add(boss, "👑 Вызвать босса", boss ? { a: "go", l: boss.id, b: 1 } : { a: "map" }, boss ? `${boss.emoji} ${boss.name}: новая глава` : "", "negative");
    const hunt = huntOf(p, x.now), go = canFight(d);
    add(!weak && go && huntOpen(p, x.now), "🐾 Охота дня", { a: "hn" }, hunt ? `след: ${hunt.n} из ${HUNT.fights}` : "пять боёв, развилки и вожак", "primary");
    add(!weak && go, "🗺 Земли", { a: "map" }, d.sgu ? "прилив сил: без энергии" : mounted(d) ? `верхом: ${d.hr!.n} без энергии` : `энергии: ${d.energy}`, "primary");
    add(d.energy >= TRIAL.energy && trialLeft(p, x.now) > 0, "🗼 Башня Испытаний", { a: "tri" }, `попыток: ${free(p) ? "без счёта" : trialLeft(p, x.now)}`);
  }
  add(!d.bnk?.g && p.gold > questReward(p.level).gold * 15, "🏦 Спрятать золото", { a: "bnk" }, "в банке оно в безопасности и растёт");
  add(riddleOpen(p, x.now), "🧩 Загадка дня", { a: "rdl" }, "одна на весь Эльтар");
  add(innNow(p, x.now).c >= 2, "🍲 Гости в харчевне", { a: "inn" }, `ждут ужина: ${innNow(p, x.now).c}`);
  add(ripe(p, x.now) > 0, "🧺 Собрать цветы", { a: "fw" }, `распустилось: ${ripe(p, x.now)}`, "positive");
  add(FIND_PAGES.some((f) => findReady(p, f.k)), "🎁 Награда находок", { a: "fd" }, "страница собрана", "positive");
  add(!!d.tls?.e.z1 && !!nextChapter(p, x.now), "📖 Новая глава", { a: "sr" }, `«${nextChapter(p, x.now)?.n}»`);
  add(!d.gather, "⛏ Начать промысел", { a: "gather" }, "ресурсы, пока вас нет");
  const grow = (d.pets ?? []).find((id) => stageLack(p, id)?.length === 0), wise = (d.pets ?? []).find((id) => petPoints(d, id) > 0);
  add(grow, "✨ Вырастить питомца", { a: "ptc", t: grow ?? "" }, "готов к новой стадии", "positive");
  add(wise, "🎓 Обучить питомца", { a: "pS", t: wise ?? "" }, "есть очки навыков");
  add(idlePets(p).length, "🐾 Поход питомца", { a: "ex" }, "принесёт золото, руду или травы");
  add(!d.battle && !mazeNow(p, x.now)?.e, "🌀 Лабиринт дня", { a: "mz" }, mazeNow(p, x.now) ? "факел ещё горит" : "одна карта на всех, один заход", "primary");
  add(mailNew(p), "📨 Прочитать письмо", { a: "ml" }, `пишет ${letterOf(p) ? FROM[letterOf(p)!.w].n : ""}`, "primary");
  add(d.wvD !== weekId(x.now), "⚖ Решить судьбу мира", { a: "wv" }, "голос раз в неделю", "primary");
  add(baitLeft(p, x.now) >= 3, "🎣 Порыбачить", { a: "fsh" }, `наживок: ${free(p) ? "без счёта" : baitLeft(p, x.now)}, без энергии`);
  add(mailReady(p), "📨 Ответ на письмо", { a: "ml" }, "поручение выполнено", "positive");
  add(d.cu?.w && d.cu.w < weekId(x.now), "🚩 Награда битвы групп", { a: "cu" }, "неделя окончена", "positive");
  add(d.lg?.r, "🏆 Награда лиги", { a: "lg" }, "за прошлую неделю", "positive");
  add(wayReady(p, x.now), "📆 Путь месяца", { a: "way" }, "награды за пройденные шаги", "positive");
  add(PAGES.some((q) => pageReady(d, q.id)), "📔 Альбом", { a: "col" }, "страница заполнена", "positive");
  add(lwReady(p), "🗡 Легенда", { a: "lw" }, "глава пройдена", "positive");
  add(d.lw?.done && lwCanWake(p), "🗡 Пробудить оружие", { a: "lw" }, "оно готово вырасти");
  add(p.guild_id && p.level >= SG.level && sgOpen(x.now) && sgLeft(p, x.now), "🏰 Осада замка", { a: "sg" }, "гильдии нужны ваши удары");
  add(d.hr && !d.hr.hg && d.hr.n >= CV.rides && p.level >= CV.level && cvLeft(p, x.now, "n"), "🐫 Караван", { a: "cv" }, "отправьте товар и ждите выручку");
  add(d.pf && pfLeft(p, x.now) && d.mats[CRAFTS[d.pf.k].res] >= pfCost(p.level), "⚒ Ремесло", { a: "rm" }, "есть работа на сегодня");
  add(!d.lw && p.level >= LW.level, "🗡 Легенда", { a: "lw" }, "оружие вашего класса ждёт хозяина");
  add(!d.pf && p.level >= PF.level, "⚒ Выбрать ремесло", { a: "rm" }, "свой товар и покупатели");
  add(d.hr?.hg && d.mats.herb >= feedCost(p.level), "🌿 Накормить лошадь", { a: "hr" }, "голодная она не возит");
  add(d.hr && !d.hr.hg && raceLeft(p, x.now) > 0 && raceMedal(p, x.now) < 3, "🏇 Скачки", { a: "hrR" }, `трасса дня, заездов: ${free(p) ? "без счёта" : raceLeft(p, x.now)}`);
  add(!d.hr && p.level >= STABLE.level && p.gold >= BREEDS[0].price, "🐎 Купить лошадь", { a: "hr" }, "бои без энергии, быстрый промысел и скачки");
  add((calm || p.level >= HOME.level) && canBuild(p), d.home ? "🏡 Улучшить дом" : "🏡 Построить дом", { a: "hs" }, d.home ? "мастера свободны, ресурсов хватает" : "бонусы и свой урожай");
  add(taxOpen(p) && !tidyNow(d) && !d.home?.st && p.gold >= homeTax(p) * 2, "🕯 Налог на дом", { a: "hsT" }, "неделя бонусов к опыту и здоровью");
  add(arenaLeft(p, x.now) > 0, "🏟 Арена", { a: "arena" }, "бои за рейтинг, без энергии");
  add(!p.guild_id, "🏰 Вступить в гильдию", { a: "guild" }, "прибавка к золоту и опыту");
  // во что герой ещё не посвящён, туда не зовём
  return out.filter((t) => !shutAt(p, t.a));
}

export function restText(p: Player, now: number, all = false): string {
  const m = minutesToFull(p, now);
  return `🌙 ${all ? "Все дела сделаны! Костёр горит, можно отдыхать. " : "Привал. "}Новый бой через ${minutesToEnergy(p, now)} мин, полная энергия через ${m >= 60 ? `${Math.floor(m / 60)} ч ` : ""}${m % 60} мин.`;
}

// ---------------- поиск ----------------

/** Раздел: начала слов, по которым его ищут, подпись кнопки, действие, пояснение. */
export const ANSWERS: { re: RegExp; t: string; b: [string, P][] }[] = [
  { re: /(мало|нет|восстанов|полечи|лечи|вылечи).*(хп|здоров|жизн|hp)|как.*леч|^леч/, t: "❤ Раны затягиваются сами, даже пока вас нет. Быстрее поможет зелье: малое лечит часть здоровья, большое почти всё.", b: [["🧪 Выпить зелье", { a: "drink", r: "hero" }], ["🏪 Купить", { a: "shP" }]] },
  { re: /(как|где).*(босс)|босс.*(убит|побед|найти)|босс земли/, t: "👑 У каждой земли свой босс. Побеждайте её врагов: когда путь пройден, на карте появится кнопка «👑 Босс». Встречи на дороге дают улики и ослабляют его.\n\nНа замах отвечайте «🛡 Защитой», потом бейте в ответ.", b: [["⚔ К карте", { a: "map" }]] },
  { re: /(смен|помен|друг).*(класс)/, t: `🎭 Класс выбирают один раз, на всю историю героя. Зато с ${AWAKEN_LEVEL} уровня открывается пробуждение: новый путь внутри класса.`, b: [["👤 Герой", { a: "hero" }]] },
  { re: /(почему|как).*(проигр|умер|умира|пал)|не могу (побед|убит)/, t: "☠ Чаще всего герой падает по трём причинам:\n\n• не надеты вещи из сумки\n• удар по врагу вместо «🛡 Защиты», когда тот замахнулся\n• бой с полупустым здоровьем", b: [["⚡ Надеть лучшее", { a: "eqB" }], ["🧪 Зелье", { a: "drink", r: "hero" }]] },
  { re: /(где|как).*(золот|деньг|монет)|заработ/, t: "🪙 Золото приносят бои, задания дня, охота, рыбалка и промысел. Лишние вещи покупает лавка.", b: [["🧭 Сегодня", { a: "q" }], ["🎣 Рыбалка", { a: "fsh" }]] },
  { re: /(где|как).*(кристал|алмаз)/, t: "💎 Кристаллы дают за все задания дня, седьмой дар, достижения, башню и друзей, которые дошли до 5 уровня.", b: [["🧭 Сегодня", { a: "q" }], ["🤝 Пригласить", { a: "inv" }]] },
  { re: /(нет|мало|кончил|восстанов|как.*получ|где.*взять).*(энерг)/, t: "⚡ Энергия возвращается сама, понемногу и без вас. А пока можно порыбачить, отправить питомца в поход или выйти на арену.", b: [["🎣 Рыбалка", { a: "fsh" }], ["🏟 Арена", { a: "arena" }]] },
  { re: /(как|где).*(прокач|качат|уровень|опыт)/, t: "✨ Больше всего опыта дают ручные бои в самой дальней открытой земле, охота дня, задания и встречи на дороге.", b: [["🗺 Земли", { a: "map" }], ["🧭 Сегодня", { a: "q" }]] },
  { re: /(как|где).*(над(е|э)т|экипир|одет)|^лучшее$/, t: "🎽 «Надеть лучшее» само выберет из сумки самые сильные вещи вашего уровня.", b: [["⚡ Надеть лучшее", { a: "eqB" }], ["🎒 Сумка", { a: "bag" }]] },
  { re: /^(стоп|хватит|отпис\S*|не пиши\S*|отстань)$/, t: "🔕 Понимаю. Чтобы я не присылал напоминаний, напишите: «уведомления выкл». Герой никуда не денется и дождётся вас.", b: [["⚙ Настройки", { a: "cat", c: "more" }]] },
];
/** Короткий ответ на частый вопрос. */
export function answer(text: string): (typeof ANSWERS)[number] | null {
  const t = text.toLowerCase().replace(/ё/g, "е").trim();
  return ANSWERS.find((x) => x.re.test(t)) ?? null;
}

export const FIND: { w: string[]; b: string; a: P; t: string }[] = [
  { w: ["начат", "новичк", "обучен", "играт", "правил", "помо", "справк", "непонятн"], b: "❓ Помощь", a: { a: "hlp" }, t: "с чего начать" },
  { w: ["главн", "домой"], b: "🏠 Главная", a: { a: "home" }, t: "герой и важное сейчас" },
  { w: ["карта", "меню", "раздел"], b: "☰ Всё", a: { a: "find" }, t: "все дела по разделам" },
  { w: ["дальш", "делат", "скучн", "занят"], b: "🧭 Что дальше", a: { a: "nx" }, t: "готовые дела героя" },
  { w: ["охот", "развилк", "вожак", "тропа"], b: "🐾 Охота дня", a: { a: "hn" }, t: "пять боёв с развилками" },
  { w: ["стройк", "строим", "строите", "мост", "маяк"], b: "🏗 Стройка", a: { a: "bd" }, t: "строим всем миром" },
  { w: ["перелом", "страж", "стуж", "прилив", "гроза", "петл"], b: "🌋 Переломы", a: { a: "rf" }, t: "новые правила земель" },
  { w: ["крит", "уклон", "второй", "второго", "характерист"], b: "📊 Характеристики", a: { a: "heroF" }, t: "крит, уклонение, второй ход" },
  { w: ["умер", "умир", "погиб", "пал", "воскре", "проигра"], b: "🧪 Выпить зелье", a: { a: "drink", r: "hero" }, t: "восстановить здоровье" },
  { w: ["поход", "бой", "бит", "драт", "враг", "монстр", "земл", "локац", "сраж", "прокач", "опыт", "уровен"], b: "🗺 Земли", a: { a: "map" }, t: "бои, опыт и вещи" },
  { w: ["автоб", "авто", "сам", "фарм"], b: "🤖 Автобой", a: { a: "ab" }, t: "герой сражается сам" },
  { w: ["башн", "испытан", "волн"], b: "🗼 Башня", a: { a: "tri" }, t: "волны врагов" },
  { w: ["геро", "профил", "стат", "характерист", "персонаж", "айди", "сил"], b: "👤 Герой", a: { a: "hero" }, t: "сила, вещи, ID" },
  { w: ["сумк", "инвентар", "вещ", "прода", "хлам", "предмет", "рюкзак"], b: "🎒 Сумка", a: { a: "bag" }, t: "вещи, надеть и продать" },
  { w: ["наде", "экипир", "снаряж", "оружи", "меч", "брон", "шлем", "сапог"], b: "⚡ Надеть лучшее", a: { a: "eqB" }, t: "собрать сильный набор" },
  { w: ["лавк", "магазин", "купи", "покуп", "товар", "нож", "свитк", "торгов", "скидк"], b: "🏪 Лавка", a: { a: "shop" }, t: "зелья, вещи, сундуки, банк" },
  { w: ["кузниц", "заточ", "улучш", "ковк", "скова", "руд", "перековк"], b: "⚒ Кузница", a: { a: "forge" }, t: "заточка и ковка" },
  { w: ["зель", "лечи", "здоров", "выпи", "хил", "жизн"], b: "🧪 Выпить зелье", a: { a: "drink", r: "hero" }, t: "восстановить здоровье" },
  { w: ["алхим", "трав", "свари"], b: "⚗ Алхимик", a: { a: "alch" }, t: "зелья из трав" },
  { w: ["энерг", "устал", "восполн"], b: "⚡ Энергия", a: { a: "en" }, t: "как пополнить" },
  { w: ["промыс", "добыч", "ресурс", "шахт", "собира"], b: "⛏ Промысел", a: { a: "gather" }, t: "руда и травы по таймеру" },
  { w: ["рынок", "рынк", "торг", "лот"], b: "⚖ Рынок", a: { a: "mkt" }, t: "вещи между игроками" },
  { w: ["аукцион", "торги"], b: "🔨 Аукцион", a: { a: "auc" }, t: "торги за вещи" },
  { w: ["вдвоем", "напарн", "вместе"], b: "👬 Вдвоём", a: { a: "duo" }, t: "поход с другом" },
  { w: ["наставн", "учен", "учител"], b: "🎓 Наставник", a: { a: "mn" }, t: "учёба и награды обоим" },
  { w: ["семь", "супруг", "жен", "муж", "брак", "ребен", "очаг"], b: "💞 Семья", a: { a: "fam" }, t: "общий очаг" },
  { w: ["недел", "итог", "успех"], b: "📅 Неделя", a: { a: "wk" }, t: "ваши успехи" },
  { w: ["задан", "квест", "мисси"], b: "🧭 Сегодня", a: { a: "q" }, t: "пять дел на день" },
  { w: ["дар", "бонус", "ежедневн", "награ"], b: "🎁 Дар", a: { a: "daily" }, t: "подарок каждый день" },
  { w: ["баланс", "кошел", "деньг", "денег", "крон", "счет"], b: "👛 Кошелёк", a: { a: "bzx", x: "wal" }, t: "кроны, золото, кристаллы" },
  { w: ["бирж", "стакан", "обмен"], b: "🏺 Биржа", a: { a: "pk", m: "ex", k: "p" }, t: "искры за кроны" },
  { w: ["работ", "ферм", "бизнес", "имуществ", "предприят", "предприним", "зарплат", "свое дело", "казначе", "базар", "купец"], b: "💼 Своё дело", a: { a: "bz" }, t: "работа, ферма, бизнес, имущество" },
  { w: ["золот", "монет", "заработ"], b: "🗺 Земли", a: { a: "map" }, t: "золото за победы" },
  { w: ["кристал", "алмаз"], b: "🧭 Сегодня", a: { a: "q" }, t: "кристаллы за все дела дня" },
  { w: ["кристал", "алмаз"], b: "🗼 Башня", a: { a: "tri" }, t: "кристаллы за каждые 10 волн" },
  { w: ["кристал", "алмаз", "донат", "пропуск", "подписк"], b: "💳 Пропуск", a: { a: "pass" }, t: "кристаллы и подарки" },
  { w: ["мирово", "босс", "дракон"], b: "🐲 Мировой босс", a: { a: "wb" }, t: "бьём всем миром" },
  { w: ["арен", "рейтинг", "пвп"], b: "🏟 Арена", a: { a: "arena" }, t: "бои с героями" },
  { w: ["дуэл", "вызва", "вызов"], b: "🤺 Дуэль", a: { a: "dlF" }, t: "бой с другом" },
  { w: ["топ", "лучши", "сезон", "мест"], b: "🏆 Топ", a: { a: "top" }, t: "рейтинги игры" },
  { w: ["игр", "казино", "ставк", "таверн", "азарт", "развлеч", "мини"], b: "🎲 Игры", a: { a: "gm" }, t: "казино и мини-игры" },
  { w: ["кост", "кубик"], b: "🎲 Кости", a: { a: "tavern" }, t: "бросок против Борна" },
  { w: ["рун", "слот", "автомат", "барабан", "джекпот", "клад"], b: "🎰 Руны", a: { a: "sl0" }, t: "три в ряд и клад дракона" },
  { w: ["очк", "карты", "блэк", "блек"], b: "🃏 Двадцать одно", a: { a: "bj" }, t: "карты с Борном" },
  { w: ["лошад", "конь", "коня", "кони", "конюш", "верхом", "седл", "сбру"], b: "🐎 Конюшня", a: { a: "hr" }, t: "купить лошадь и ухаживать" },
  { w: ["скачк", "трасс", "забег"], b: "🏇 Скачки", a: { a: "hrR" }, t: "трасса дня и медали" },
  { w: ["лабирин", "подземел", "факел"], b: "🌀 Лабиринт", a: { a: "mz" }, t: "новая карта каждый день" },
  { w: ["судьб", "голосов", "выбор"], b: "⚖ Судьба мира", a: { a: "wv" }, t: "решаем вместе, что будет" },
  { w: ["отряд", "наемн", "спутник"], b: "⚔ Отряд", a: { a: "sq" }, t: "нанять спутников" },
  { w: ["голов", "охотник"], b: "🎯 Головы", a: { a: "hd" }, t: "награды за героев" },
  { w: ["вест", "письм", "почт", "морр", "бран"], b: "📨 Вести", a: { a: "ml" }, t: "письма и поручения" },
  { w: ["битва", "групп", "сообществ", "знам"], b: "🚩 Битва групп", a: { a: "cu" }, t: "ваша группа против других" },
  { w: ["вызов", "ссылк"], b: "🐉 Вызов", a: { a: "vz" }, t: "пять ударов и ссылка другу" },
  { w: ["коммент", "опрос"], b: "📣 Группа", a: { a: "ga" }, t: "золото за активность" },
  { w: ["молв", "слух", "сплетн", "странник", "новост"], b: "📯 Молва", a: { a: "mo" }, t: "чем заняты странники" },
  { w: ["загад", "ребус", "головолом", "детектив"], b: "🧩 Загадка", a: { a: "rdl" }, t: "одна на всех, каждый день" },
  { w: ["сага", "сагу", "больш истор", "фонари", "фонарщ"], b: "🏮 Сага", a: { a: "zx", x: "sg" }, t: "пять глав, одиннадцать концовок" },
  { w: ["рассказ", "сказк", "новелл", "почита"], b: "📚 Истории", a: { a: "tl" }, t: "решают ваши ответы" },
  { w: ["сад", "цвет", "растен"], b: "🌻 Сад", a: { a: "fw" }, t: "вывести редкие цветы" },
  { w: ["находк", "открытк"], b: "🖼 Находки", a: { a: "fd" }, t: "рыбы, цветы, открытки" },
  { w: ["бутыл", "незнаком", "аноним"], b: "🍾 Бутылка", a: { a: "bt" }, t: "письмо незнакомцу" },
  { w: ["тест", "похож", "совместим"], b: "🔮 Тесты", a: { a: "qz" }, t: "кто вы и на кого похожи" },
  { w: ["слово дня", "вордли"], b: "🔤 Слово дня", a: { a: "zx", x: "wd" }, t: "пять букв, шесть попыток" },
  { w: ["дурак"], b: "🃏 Дурак", a: { a: "dkS" }, t: "подкидной с Эль" },
  { w: ["морск", "крестик", "дуэль знан"], b: "👥 С другом", a: { a: "zx", x: "gm" }, t: "морской бой, крестики, знания" },
  { w: ["досуг", "дневник", "привычк", "гороскоп", "деревушк", "малыш", "пятнаш", "сказк"], b: "🎈 Забавы", a: { a: "zz" }, t: "слово дня, игры, дневник, сказка" },
  { w: ["предсказ", "печень", "гадан"], b: "🥠 Печенька", a: { a: "luk" }, t: "предсказание на день" },
  { w: ["харчев", "гост", "готов", "кухн", "повар"], b: "🍲 Харчевня", a: { a: "inn" }, t: "накормить гостей" },
  { w: ["мирн", "спокой", "уют"], b: "🎲 Досуг", a: { a: "cat", c: "uy" }, t: "игры, загадка, истории, харчевня" },
  { w: ["мир"], b: "🌍 Мир", a: { a: "cat", c: "mir" }, t: "тракт, лабиринт, судьба мира" },
  { w: ["тракт"], b: "🛤 Тракт", a: { a: "trk" }, t: "караваны, осада, ремесло" },
  { w: ["караван", "обоз", "граб", "разбой", "охран"], b: "🐫 Караваны", a: { a: "cv" }, t: "везти товар, грабить, охранять" },
  { w: ["осад", "штурм", "крепост"], b: "🏰 Осада", a: { a: "sg" }, t: "гильдии бьются за замок" },
  { w: ["лиг"], b: "🏆 Лиги", a: { a: "lg" }, t: "скачки и арена с равными" },
  { w: ["ремес", "професс", "мастер", "конюх", "точильн"], b: "⚒ Ремесло", a: { a: "rm" }, t: "делать товар и продавать" },
  { w: ["легенд"], b: "🗡 Легенда", a: { a: "lw" }, t: "оружие класса с историей" },
  { w: ["альбом", "коллекц"], b: "📔 Альбом", a: { a: "col" }, t: "все виды вещей" },
  { w: ["путь", "месяц", "поручен"], b: "📆 Путь месяца", a: { a: "way" }, t: "награды за дела" },
  { w: ["гонк", "улитк"], b: "🐺 Гонки", a: { a: "rc" }, t: "ставка на зверя" },
  { w: ["двер", "лестниц", "залы"], b: "🚪 Двери", a: { a: "dr" }, t: "залы дракона" },
  { w: ["замок", "замк", "взлом", "отмыч"], b: "🔐 Замок", a: { a: "lk" }, t: "подобрать руны" },
  { w: ["копи", "сапер", "ловуш", "мины"], b: "💣 Копи", a: { a: "mi" }, t: "поле с ловушками" },
  { w: ["магич", "магия", "магом", "магу", "чары", "фальк"], b: "🧙 Фальк", a: { a: "mg" }, t: "поединок на смекалку" },
  { w: ["банк", "вклад", "процент", "копит", "хранил"], b: "🏦 Банк", a: { a: "bnk" }, t: "хранит и растит золото" },
  { w: ["эликс", "бафф", "усилен", "буст"], b: "✨ Эликсиры", a: { a: "elx" }, t: "усиления на 2 часа" },
  { w: ["сундук", "кейс", "лутбокс"], b: "🎁 Сундуки", a: { a: "chs" }, t: "вещи и золото на удачу" },
  { w: ["скупщ", "камн", "камен", "обмен"], b: "🌿 Ресурсы", a: { a: "res" }, t: "купить и продать" },
  { w: ["роскош", "расшир", "богат"], b: "👑 Роскошь", a: { a: "lux" }, t: "место в сумке и титулы" },
  { w: ["гильд", "клан", "союз"], b: "🏰 Гильдия", a: { a: "guild" }, t: "играть вместе" },
  { w: ["умени", "навык", "связк", "стихи", "закл"], b: "🔥 Умения", a: { a: "sk" }, t: "три умения для боя" },
  { w: ["талант", "перк"], b: "🌟 Таланты", a: { a: "tal" }, t: "бонусы по мере роста" },
  { w: ["пробужд", "класс"], b: "✨ Пробуждение", a: { a: "aw" }, t: "путь класса" },
  { w: ["класс", "смена класс", "сменить класс"], b: "🔄 Смена класса", a: { a: "ccl" }, t: "другой класс за кристаллы" },
  { w: ["питом", "животн", "зверь"], b: "🐾 Питомцы", a: { a: "pets" }, t: "спутники с бонусами" },
  { w: ["рыб", "удоч", "порыбач", "наживк"], b: "🎣 Рыбалка", a: { a: "fsh" }, t: "лови рыбу без энергии" },
  { w: ["дом", "комнат", "постро", "грядк", "урожа", "кладов", "налог"], b: "🏡 Дом", a: { a: "hs" }, t: "комнаты и бонусы" },
  { w: ["экспедиц", "путешеств"], b: "🐾 Вылазки", a: { a: "ex" }, t: "питомцы ищут ресурсы" },
  { w: ["корм", "покорм"], b: "🐾 Питомцы", a: { a: "pets" }, t: "накормить и вырастить" },
  { w: ["контракт"], b: "🎯 Контракты", a: { a: "ct" }, t: "охота недели" },
  { w: ["комплект", "набор", "сет"], b: "🧩 Комплекты", a: { a: "set" }, t: "бонусы за набор вещей" },
  { w: ["перерожд", "перерод", "звезд"], b: "♻ Перерождение", a: { a: "rb" }, t: "звёзды силы" },
  { w: ["дела"], b: "📜 Дела", a: { a: "cat", c: "life" }, t: "дела без энергии" },
  { w: ["бестиар", "чудищ"], b: "📚 Бестиарий", a: { a: "bst" }, t: "изученные враги" },
  { w: ["достиж", "ачив", "подвиг"], b: "🏅 Достижения", a: { a: "ach" }, t: "награды за подвиги" },
  { w: ["титул", "звани"], b: "🎖 Титулы", a: { a: "ttl" }, t: "звание у имени" },
  { w: ["летопис", "сюжет", "истор", "глав"], b: "📖 Летопись", a: { a: "story" }, t: "сюжет Эльтара" },
  { w: ["карточк", "картинк"], b: "🖼 Карточка", a: { a: "card" }, t: "герой картинкой" },
  { w: ["друз", "друг", "заявк"], b: "👥 Мои друзья", a: { a: "fr" }, t: "список и заявки" },
  { w: ["приглас", "реферал", "ссылк", "позва"], b: "🤝 Пригласить", a: { a: "inv" }, t: "награды за друзей" },
  { w: ["письм", "написа", "сообщен"], b: "✉ Письмо", a: { a: "how", k: "pm" }, t: "написать игроку" },
  { w: ["подар"], b: "🎁 Подарок другу", a: { a: "how", k: "gift" }, t: "кристаллы другу" },
  { w: ["перев", "отправ", "передат"], b: "💰 Перевод", a: { a: "how", k: "send" }, t: "золото другу" },
  { w: ["ник", "имя", "переимен"], b: "✏ Ник", a: { a: "how", k: "nick" }, t: "сменить имя" },
  { w: ["промо", "код"], b: "🎟 Промокод", a: { a: "how", k: "promo" }, t: "ввести код" },
  { w: ["напомин", "уведомл", "настро", "отключ"], b: "⚙ Настройки", a: { a: "cat", c: "more" }, t: "напоминания и прочее" },
];

const STOP = new Set(["где", "как", "что", "мне", "мой", "моя", "мои", "это", "для", "можно", "нужно", "хочу", "найти", "есть", "тут", "или", "его", "она", "они"]);

/** Сколько правок (замена, пропуск, лишняя буква, соседние местами) между словами; больше max - max + 1. */
export function dist(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2: number[] = [], p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p1[j] + 1, c[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
    }
    p2 = p1;
    p1 = c;
  }
  return Math.min(p1[b.length], max + 1);
}

export const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();

const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
/** Забыли переключить раскладку: «kfdrf» → «лавка». */
export function fixLayout(s: string): string {
  if (!/[a-z]/i.test(s) || /[а-яё]/i.test(s)) return s;
  return s.toLowerCase().replace(/./g, (c) => EN.includes(c) ? RU[EN.indexOf(c)] : c);
}

/** Самое похожее слово словаря: до 3 букв только точно, 4-6 - одна ошибка, длиннее - две. */
export function closest(word: string, vocab: Iterable<string>): string | null {
  const w = norm(word), lim = w.length < 4 ? 0 : w.length < 7 ? 1 : 2;
  let best: string | null = null, bd = lim + 1;
  for (const v of vocab) {
    const k = norm(v);
    if (k.length < 3) continue;
    const d = dist(w, k, lim) + (d1(w, k) ? 0 : 0.5); // первая буква редко бывает ошибкой
    if (d < bd) [best, bd] = [v, d];
  }
  return best;
}
const d1 = (a: string, b: string) => a[0] === b[0];

function scoreWord(w: string, k: string): number {
  if (w.startsWith(k)) return 2 + k.length / 10;
  if (k.startsWith(w)) return 1.5;
  if (k.length < 4 || w.length < k.length - 1) return 0;
  if (k.length < 5 && w[0] !== k[0]) return 0;
  const lim = k.length >= 7 ? 2 : 1;
  // от короткого слова отрезать нечего: иначе «книга» похожа на «кони»
  const d = Math.min(...(k.length < 5 ? [0, 1] : [-1, 0, 1]).map((x) => dist(w.slice(0, k.length + x), k, lim)));
  return d <= lim ? 1.2 - d * 0.2 : 0;
}

const uniq = (l: typeof FIND) => l.filter((f, i) => l.findIndex((x) => x.b === f.b) === i);

/** Разделы по словам игрока, самые подходящие первыми. sure - только верные совпадения, без догадок по опечаткам. */
export function find(text: string, max = 5, sure = false): typeof FIND {
  const words = norm(text).match(/[\p{L}]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? [];
  const scored = FIND.map((f) => ({ f, n: words.reduce((sum, w) => sum + Math.max(0, ...f.w.map((k) => scoreWord(w, k))), 0) }))
    .filter((x) => x.n >= (sure ? 1.5 : 0.1)).sort((a, b) => b.n - a.n);
  return uniq(scored.map((x) => x.f)).slice(0, max);
}

const pairs = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
/** Когда ничего не нашлось: разделы, чьи слова больше всего похожи по звучанию букв. */
export function similar(text: string, max = 3): typeof FIND {
  const words = norm(text).match(/[\p{L}]{4,}/gu)?.filter((w) => !STOP.has(w)) ?? [];
  const like = (w: string, k: string) => {
    if (k.length < 5) return 0;
    const a = pairs(w.slice(0, k.length + 2)), b = pairs(k), n = b.filter((x) => a.includes(x)).length;
    return n / Math.max(a.length, b.length);
  };
  return uniq(FIND.map((f) => ({ f, n: Math.max(0, ...words.flatMap((w) => f.w.map((k) => like(w, k)))) }))
    .filter((x) => x.n >= 0.5).sort((a, b) => b.n - a.n).map((x) => x.f)).slice(0, max);
}

// ---------------- картинки экранов ----------------

/** Какая картинка (assets/media) у экрана. Свои картинки (боссы, питомцы, герой) экраны ставят сами. */
const PICS: Record<string, string> = {
  shop: "shop shP bgV bg stk bc bp elx res lux bnk", forge: "forge fg fgV fgT cgV cg rrV", alch: "alch cr", market: "mkt lot my auc auL auM", arena: "arena arF dlF",
  guild: "guild gd gu gw", guard: "gb gbH", home: "hs hsR hsU hsG hsT hsP", fishing: "fsh fsC fsP fsS fsR", gather: "gather gs gc", treasure: "daily chs chO pgf", quests: "q qc ct ctC wk",
  fair: "ev evB",
};
const PIC: Record<string, string> = {};
for (const [k, v] of Object.entries(PICS)) for (const a of v.split(" ")) PIC[a] = k;
export const picOf = (a: string): string | undefined => PIC[a];
