// Русская речь владельца → действие. Не нейросеть: разбираем глагол, кому, сколько и чего. Опечатки в глаголах прощаем.
import { closest } from "./nav.ts";

export type Who = { all: true } | { self: true } | { ref: true } | { num: number } | { link: string } | { name: string };
export interface Res { k: string; path: string; b: string; init?: Record<string, unknown>; max?: number; min?: number; where?: "purse" | "spark" | "msgs" | "rep"; re: RegExp }
const r = (re: string) => new RegExp(`(?:^|\\s)(?:${re})(?=\\s|$)`);

/** Что можно назвать словом. Порядок важен: «камни перемен» раньше «камней», «большие зелья» раньше «зелий». */
export const RES: Res[] = [
  { k: "toys", path: "data.ev.toys", b: "🔔 Игрушки", re: r("(?:новогодн\\S+ |елочн\\S+ )?игруш\\S*") },
  { k: "stone", path: "data.mats.stone", b: "🔮 Камни перемен", re: r("кам(?:ень|н\\S*|ней)(?: перемен)?") },
  { k: "big", path: "data.potions.big", b: "⚗ Большие зелья", re: r("больш\\S* зель\\S*|больш\\S* зелий") },
  { k: "small", path: "data.potions.small", b: "🧪 Малые зелья", re: r("(?:мал\\S* )?(?:зель\\S*|зелий)") },
  { k: "gems", path: "gems", b: "💎 Кристаллы", max: 2_000_000_000, re: r("кристал\\S*|алмаз\\S*|💎") },
  { k: "gold", path: "gold", b: "🪙 Золото", max: 1e15, re: r("золот\\S*|монет\\S*|ден(?:ег|ьги|ьгами)|🪙") },
  { k: "cash", path: "cash", b: "💰 Кроны", where: "purse", max: 1e15, re: r("крон\\S*") },
  { k: "spark", path: "n", b: "🎇 Искры", where: "spark", max: 1e12, re: r("искр\\S*|искор\\S*") },
  { k: "msgs", path: "msgs", b: "💬 Сообщения", where: "msgs", max: 2_000_000_000, re: r("сообщени\\S*") },
  { k: "rep", path: "rep", b: "👍 Репутация", where: "rep", max: 2_000_000_000, min: -2_000_000_000, re: r("репутаци\\S*|реп[ыу]?") },
  { k: "ore", path: "data.mats.ore", b: "⛏ Руда", re: r("руд\\S*") },
  { k: "herb", path: "data.mats.herb", b: "🌿 Травы", re: r("трав\\S*") },
  { k: "sh", path: "data.sh.n", b: "💠 Осколки", re: r("оскол\\S*") },
  { k: "knife", path: "data.cons.knife", b: "🔪 Ножи", re: r("нож\\S*") },
  { k: "scroll", path: "data.cons.scroll", b: "📜 Свитки", re: r("свит\\S*") },
  { k: "energy", path: "data.energy", b: "⚡ Энергия", max: 100_000, re: r("энерги\\S*") },
  { k: "hp", path: "data.hp", b: "❤ Здоровье", max: 2_000_000_000, re: r("здоровь\\S*|хп") },
  { k: "xp", path: "xp", b: "✨ Опыт", max: 2_000_000_000, re: r("опыт\\S*") },
  { k: "level", path: "level", b: "🆙 Уровень", min: 1, max: 1000, re: r("уровень|уровня|уровни|уровней|уровнем|уровнями|лвл|ур") },
  { k: "bank", path: "data.bnk.g", b: "🏦 Вклад в банке", re: r("вклад\\S*|банк\\S*") },
  { k: "arena", path: "data.ar", b: "🏟 Рейтинг арены", max: 100_000, re: r("рейтинг\\S*(?: арен\\S*)?|арен\\S*") },
  { k: "season", path: "data.sp", b: "🍂 Очки сезона", max: 100_000_000, re: r("очк\\S*(?: сезон\\S*)?|сезон\\S*") },
  { k: "stars", path: "data.rb", b: "⭐ Звёзды перерождения", max: 10, re: r("звезд\\S*") },
  { k: "tower", path: "data.trB", b: "🗼 Рекорд Башни", max: 100_000, re: r("башн\\S*") },
  { k: "bag", path: "data.bagX", b: "🎒 Расширения сумки", max: 5, re: r("расширени\\S*") },
  { k: "honor", path: "data.fc.p", b: "⚑ Доблесть", re: r("доблест\\S*") },
  { k: "wins", path: "data.wins", b: "🏆 Победы", re: r("побед\\S*") },
  { k: "bosses", path: "data.bosses", b: "👑 Победы над боссами", re: r("босс\\S*") },
  { k: "pvp", path: "pvp", b: "🤺 Выигранные дуэли", max: 2_000_000_000, re: r("дуэл\\S*") },
];
export const RES_MAX = 2_000_000_000;

/** Настройки игры, у которых есть имя по-русски. Остальные - по пути из «Пульт → Игра». */
export const GAME: { re: RegExp; path: string; b: string }[] = [
  [r("(?:максимум|предел|запас) энергии"), "content.BALANCE.energyMax", "Запас энергии"],
  [r("(?:скорость|время|восстановление) энергии"), "content.BALANCE.energyRegenMin", "Минут на 1 энергию"],
  [r("(?:цена|расход|стоимость) боя|энергии? за бой"), "content.BALANCE.fightEnergy", "Энергии за бой"],
  [r("восстановление здоровья"), "content.BALANCE.hpRegenFullMin", "Минут до полного здоровья"],
  [r("стартов\\S* золот\\S*"), "content.BALANCE.startGold", "Золото новичка"],
  [r("стартов\\S* зель\\S*"), "content.BALANCE.startPotions", "Зелья новичка"],
  [r("шанс добычи|шанс дропа|дроп"), "content.BALANCE.lootChance", "Шанс добычи"],
  [r("награда автобоя"), "content.BALANCE.autoReward", "Доля награды в автобое"],
  [r("боев до босса"), "content.BALANCE.bossAfter", "Боёв до босса"],
  [r("шанс мини ?босса"), "content.BALANCE.elite.chance", "Шанс мини-босса"],
  [r("потеря золота"), "content.BALANCE.deathGoldLoss", "Потеря золота при поражении"],
  [r("размер сумки"), "content.BALANCE.inventoryMax", "Мест в сумке"],
  [r("цена имени|цена ника|смена ника"), "content.BALANCE.renameCost", "Цена смены ника"],
  [r("предел уровня"), "content.BALANCE.maxLevel", "Предел уровня"],
  [r("здоровье врагов"), "content.BALANCE.mob.hp", "Здоровье врагов, множитель"],
  [r("атака врагов|урон врагов"), "content.BALANCE.mob.atk", "Атака врагов, множитель"],
  [r("здоровье боссов"), "content.BALANCE.boss.hp", "Здоровье боссов, множитель"],
  [r("атака боссов|урон боссов"), "content.BALANCE.boss.atk", "Атака боссов, множитель"],
  [r("награда боссов"), "content.BALANCE.boss.reward", "Награда боссов, множитель"],
  [r("предел заточки"), "content.BALANCE.forgeMax", "Предел заточки"],
  [r("шанс игрушки"), "meta2.FAIR.dropChance", "Шанс игрушки за победу, 0 - обычный"],
  [r("конец праздника"), "meta2.FAIR.to", "Последний день ярмарки"],
  [r("комиссия перевода|комиссия переводов"), "meta2.GOLD_SEND.fee", "Комиссия перевода"],
  [r("комиссия рынка"), "meta.MARKET.fee", "Комиссия рынка"],
  [r("комиссия аукциона"), "auction.AUC.fee", "Комиссия аукциона"],
  [r("процент банка"), "economy.BANK.rate", "Процент банка в день"],
  [r("удары по боссу"), "meta.WB.maxHits", "Ударов по мировому боссу"],
  [r("энергия за босса"), "meta.WB.energy", "Энергии за удар по боссу"],
  [r("бои на арене|попытки арены"), "meta.ARENA.perDay", "Боёв на арене в день"],
  [r("наживка"), "meta3.FISHING.bait", "Запас наживки"],
  [r("комиссия базара"), "delo.D.lotFee", "Сбор базара «Своего дела»"],
  [r("смен в день"), "delo.D.shifts", "Смен в день в «Своём деле»"],
  [r("стартов\\S* крон\\S*"), "delo.D.start", "Кроны новичка"],
].map(([re, path, b]) => ({ re: re as RegExp, path: path as string, b: b as string }));

const VERBS: Record<string, string[]> = {
  give: ["передай", "выдай", "дай", "добавь", "подари", "начисли", "накинь", "отсыпь", "прибавь", "подними", "повысь", "увеличь", "восполни", "верни", "отдай", "скинь", "закинь", "кинь"],
  take: ["забери", "отними", "спиши", "убери", "убавь", "уменьши", "понизь", "отбери", "сними"],
  set: ["поставь", "установи", "сделай", "измени", "замени", "смени", "назначь", "поменяй", "задай", "включи", "выключи", "отключи", "переименуй", "назови"],
  show: ["покажи", "сколько", "посмотри", "открой", "какой", "какая", "какие", "глянь"],
  max: ["прокачай", "максимум", "выкачай"], heal: ["вылечи", "исцели", "полечи"], done: ["закончи", "заверши", "доделай"],
  ban: ["забань", "заблокируй"], unban: ["разбань", "разблокируй"], write: ["напиши", "отправь", "сообщи", "разошли"], undo: ["отмени", "откати"], reset: ["сбрось", "обнули"], run: ["запусти", "вызови", "призови"],
};
const VERB = new Map(Object.entries(VERBS).flatMap(([k, l]) => l.map((w) => [w, k] as const)));
export function verbOf(word: string): string | undefined {
  const w = word.replace(/(.)\1{2,}/g, "$1$1");
  if (VERB.has(w)) return VERB.get(w);
  if (w.length < 5 || /ть(?:ся)?$/.test(w)) return undefined; // «подарить», «написать» - обычные команды игроков
  const one = w.replace(/(.)\1/g, "$1"), hit = VERB.has(one) ? one : closest(one, VERB.keys());
  return hit ? VERB.get(hit) : undefined;
}

/** Число: «23», «1 000 000», «5к», «2.5 млн», «полмиллиона» не нужно. */
export function numOf(s: string): { n: number; pct: boolean; cut: string } | null {
  const m = s.match(/(?:^|\s|[+:=])([+-]?\d{1,3}(?: \d{3})+(?!\d)|[+-]?\d+(?:[.,]\d+)?)\s*(тысяч\S*|тыс|к|млн|миллион\S*|млрд|миллиард\S*|%|процент\S*)?(?=\s|$|[.,;!])/);
  if (!m) {
    const w = s.match(/(?:^|\s)(тысяч[уа]|миллион|миллиард)(?=\s|$)/);
    return w ? { n: w[1][0] === "т" ? 1e3 : w[1] === "миллион" ? 1e6 : 1e9, pct: false, cut: s.replace(w[1], " ") } : null;
  }
  const u = m[2] ?? "", k = /^(?:к|тыс)/.test(u) ? 1e3 : /^(?:млн|миллион)/.test(u) ? 1e6 : /^(?:млрд|миллиард)/.test(u) ? 1e9 : 1, pct = /^(?:%|процент)/.test(u);
  return { n: Number(m[1].replace(/ /g, "").replace(",", ".")) * k / (pct ? 100 : 1), pct, cut: s.replace(m[0], " ") };
}

const LINK = /\[(?:id|club|public)\d+\|[^\]]*\]|https?:\/\/(?:m\.)?vk\.(?:com|ru|me)\/\S+|@[a-z0-9_.]+/i;
/** Кому: вырезаем из фразы и возвращаем остаток. Имя без кавычек - одно слово после «игроку». */
export function whoOf(s: string): { who: Who | null; rest: string } {
  const cut = (m: RegExpMatchArray) => s.replace(m[0], " ").replace(/\s+/g, " ").trim();
  let m = s.match(LINK);
  if (m) return { who: { link: m[0] }, rest: cut(m).replace(/(?:^|\s)(?:игрок\S*|геро\S*|у)(?=\s|$)/, " ").trim() };
  if ((m = s.match(/(?:^|\s)(?:у |для )?(?:всех|всем|каждому|каждого)(?: игрок\S*| геро\S*)?(?=\s|$)/))) return { who: { all: true }, rest: cut(m) };
  if ((m = s.match(/(?:^|\s)(?:у |для )?(?:игрок[ауо]?м?|геро[йяюе]м?|номер[ауо]?)\s+(?:номер |№ ?|#|id ?|ид )?(\d+)(?=\s|$)/)) || (m = s.match(/(?:^|\s)(?:№ ?|#)(\d+)(?=\s|$)/)) || (m = s.match(/(?:^|\s)у (\d+)(?=\s|$)/))) return { who: { num: Number(m[1]) }, rest: cut(m) };
  if ((m = s.match(/(?:^|\s)(?:у |для )?(?:игрок[ауо]?м?|геро[йяюе]м?)\s+[«"]([^»"]+)[»"]/))) return { who: { name: m[1].trim() }, rest: cut(m) };
  if ((m = s.match(/(?:^|\s)(?:у меня|себе|мне|меня|себя|мой профиль|моему герою|моего героя|моего|моему|мой|мою|мои|мое)(?=\s|$)/))) return { who: { self: true }, rest: cut(m) };
  if ((m = s.match(/(?:^|\s)(?:у |для )?(?:игрок[ауо]?м?|геро[йяюе]м?)\s+(\S+)/))) return { who: { name: m[1] }, rest: cut(m) };
  if ((m = s.match(/(?:^|\s)(?:ему|ей|у него|у нее|его|ее)(?=\s|$)/))) return { who: { ref: true }, rest: cut(m) };
  return { who: null, rest: s.trim() };
}
export const tidyText = (s: string): string => s.toLowerCase().replace(/ё/g, "е").replace(/[\u00a0\s]+/g, " ").replace(/[!?.]+$/, "").trim();

/** «пожалуйста, можешь выдать игроку 5…» и «игроку 5 выдай…» приводим к виду «выдай игроку 5…». */
const INF: Record<string, string> = {
  выдать: "выдай", дать: "дай", передать: "передай", отдать: "отдай", подарить: "подари", начислить: "начисли", добавить: "добавь", накинуть: "накинь", забрать: "забери", отнять: "отними", снять: "сними", убрать: "убери",
  поставить: "поставь", установить: "установи", сделать: "сделай", изменить: "измени", заменить: "замени", поменять: "поменяй", сменить: "смени", показать: "покажи", прокачать: "прокачай", вылечить: "вылечи",
  забанить: "забань", разбанить: "разбань", написать: "напиши", отправить: "отправь", запустить: "запусти", переименовать: "переименуй",
};
const SOMEONE = /(?:^|\s)(?:игрок\S*|геро[йяюе]м?|всем|всех|мне|меня|себе|ему|ей)(?=\s|$)/i;
export function plainly(raw: string): string {
  let s = raw.trim().replace(/,?\s*(?:пожалуйста|плиз)(?=[\s,.!]|$),?/gi, " ").trim();
  for (let was = ""; was !== s;) { was = s; s = s.replace(/^(?:эль|слушай|ну|а|можешь|сможешь|можно|нужно|надо|давай|я хочу|хочу чтобы|хочу|мне нужно|мне надо)[,\s]+(?=\S)/i, ""); }
  if (!SOMEONE.test(s)) return s;
  const w = s.split(/\s+/), low = w.map((x) => tidyText(x).replace(/[,:;]$/, "")), i = low.slice(0, 5).findIndex((x) => VERB.has(x) || Object.hasOwn(INF, x));
  if (i < 0 || (i > 0 && !/^(?:игрок|геро|всем|всех|мне|себе|ему|ей|у$)/.test(low[0]))) return s;
  const v = INF[low[i]] ?? low[i];
  return i ? [v, ...w.slice(0, i), ...w.slice(i + 1)].join(" ") : [v, ...w.slice(1)].join(" ");
}
/** Похоже ли слово на имя в падеже: «страннику» и «Странник», «ане» и «Аня». */
export function sameName(word: string, name: string): boolean {
  const a = tidyText(word), b = tidyText(name);
  if (a === b) return true;
  const n = Math.min(a.length, b.length), k = b.length <= 3 ? b.length - 1 : b.length - (/[аяоейьы]$/.test(b) ? 1 : 0);
  return n >= 2 && k >= 2 && Math.abs(a.length - b.length) <= 3 && a.slice(0, k) === b.slice(0, k);
}
