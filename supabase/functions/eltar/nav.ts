// Чтобы не искать кнопки: «Что дальше» (готовые дела героя), первые шаги новичка с подарками, поиск раздела по слову.

import { BALANCE, LOCATIONS, TRIAL } from "./content.ts";
import { giftReady } from "./donut.ts";
import { addXp, bestGear, bossReady, free, invMax, makeItem, minutesToEnergy, Player, Rng, stats } from "./engine.ts";
import { awakenOpen } from "./event.ts";
import { duoCalls, mentorReady } from "./bonds.ts";
import { baitLeft, canBuild, contracts } from "./life.ts";
import { homeStock, HOME } from "./meta3.ts";
import { ARENA } from "./meta.ts";
import { arenaLeft, mskDay, openTalentTier, questProgress, trialLeft } from "./progress.ts";
import { fmt } from "./vk.ts";

type P = Record<string, string | number>;
type Color = "primary" | "positive" | "negative" | "secondary";
export interface Tip { b: string; a: P; why: string; c?: Color }

/** Версия нижней клавиатуры: подняли - каждый игрок один раз получит новую при следующем нажатии. */
export const KB_VER = 2;

// ---------------- первые шаги ----------------

interface Step { t: string; hint: string; b: string; a: P; done: (p: Player) => boolean; gold: number; gems?: number; weapon?: boolean; potion?: number; xp?: number }

export const STEPS: Step[] = [
  { t: "Победите первого врага", hint: "Жмите «Удар», а когда готово, умение класса.", b: "⚔ В бой!", a: { a: "go", l: LOCATIONS[0].id }, done: (p) => p.data.wins >= 1, gold: 50, weapon: true },
  { t: "Наденьте снаряжение", hint: "Герой сам выберет лучшее из сумки.", b: "⚡ Надеть лучшее", a: { a: "eqB" }, done: (p) => Object.keys(p.data.eq).length > 0, gold: 50, potion: 2 },
  { t: "Заберите дар дня", hint: "Он ждёт каждый день, на седьмой дают кристаллы.", b: "🎁 Забрать дар", a: { a: "daily" }, done: (p) => !!p.data.daily, gold: 50, xp: 20 },
  { t: "Отправьте героя на промысел", hint: "Руда и травы копятся, пока вас нет.", b: "⛏ На промысел", a: { a: "gather" }, done: (p) => !!p.data.gather || (p.data.c?.gather ?? 0) > 0, gold: 80 },
  { t: "Выполните задание дня", hint: "Откройте задания, сделайте одно и заберите награду.", b: "📜 К заданиям", a: { a: "q" }, done: (p) => (p.data.c?.quests ?? 0) > 0 || !!p.data.q?.list.some((q) => q.done), gold: 100, potion: 2 },
  { t: "Дорастите до 5 уровня", hint: "Откроются новые земли и первый талант.", b: "⚔ В поход", a: { a: "map" }, done: (p) => p.level >= 5, gold: 200, gems: 5 },
];

/** Текущий шаг новичка или null (шаги пройдены или герой создан раньше). */
export function step(p: Player): { i: number; s: Step; ready: boolean } | null {
  const t = p.data.tut;
  if (!t || t.n >= STEPS.length) return null;
  return { i: t.n, s: STEPS[t.n], ready: !!t.ok || STEPS[t.n].done(p) };
}

/** Запомнить, что шаг сделан: награду можно забрать и позже. */
export function stepSync(p: Player): void {
  const x = step(p);
  if (x?.ready) p.data.tut!.ok = true;
}

export function stepReward(s: Step): string {
  return [`+${s.gold} 🪙`, ...(s.xp ? [`+${s.xp} ✨`] : []), ...(s.gems ? [`+${s.gems} 💎`] : []), ...(s.potion ? [`+${s.potion} 🧪`] : []), ...(s.weapon ? ["🗡 оружие"] : [])].join(", ");
}

/** Забрать подарок шага. null - шаг ещё не сделан или уже забран. */
export function stepClaim(p: Player, i: number, rng: Rng): Step | null {
  const x = step(p);
  if (!x || x.i !== i || !x.ready) return null;
  const s = x.s;
  p.gold += s.gold;
  p.gems += s.gems ?? 0;
  p.data.potions.small += s.potion ?? 0;
  if (s.weapon && p.data.inv.length < invMax(p)) p.data.inv.push(makeItem(p, rng, "weapon", 1, 1, 1, "own"));
  if (s.xp) addXp(p, s.xp);
  p.data.tut = { n: i + 1 };
  return s;
}

// ---------------- что делать дальше ----------------

export interface TipCtx { now: number; boss?: { active: boolean; left: number; prize: boolean } }

/** Дела героя по важности: сначала то, что можно просто забрать. */
export function tips(p: Player, x: TipCtx): Tip[] {
  const d = p.data, out: Tip[] = [], s = stats(p);
  const add = (cond: unknown, b: string, a: P, why: string, c?: Color) => {
    if (cond) out.push({ b, a, why, c });
  };
  add(d.battle, "⚔ Продолжить бой", { a: "map" }, "враг ждёт вашего хода", "negative");
  add(d.gather && x.now >= d.gather.end, "⛏ Забрать добычу", { a: "gc" }, "промысел закончен", "positive");
  add(x.boss?.prize, "🎁 Награда за босса", { a: "wbC" }, "мировой босс побеждён", "positive");
  add(x.now - (d.daily?.last ?? 0) >= 20 * 3_600_000, "🎁 Забрать дар", { a: "daily" }, "подарок дня готов", "positive");
  const q = d.q?.list.filter((k) => !k.done && questProgress(p, k) >= k.need).length ?? 0;
  add(q, "📜 Награды за задания", { a: "q" }, `выполнено: ${q}`, "positive");
  const ct = contracts(p, x.now).l.filter((k) => !k.d && k.n >= k.need).length, home = homeStock(d, x.now);
  add(ct, "🎯 Награда контракта", { a: "ct" }, `выполнено: ${ct}`, "positive");
  add(d.pex && x.now >= d.pex.e, "🐾 Добыча питомца", { a: "exC" }, "экспедиция вернулась", "positive");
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
  add(d.ab?.run, "🤖 Автобой идёт", { a: "ab" }, "посмотреть, как дела");
  if (!d.battle && !d.ab?.run) {
    const boss = d.energy >= BALANCE.fightEnergy && LOCATIONS.find((l) => p.level >= l.minLevel && !d.bk?.[l.boss.key] && bossReady(p, l));
    add(x.boss?.active && x.boss.left > 0 && d.energy >= 2, "🐲 Бить мирового босса", { a: "wb" }, `осталось атак: ${x.boss?.left}`, "negative");
    add(boss, "👑 Вызвать босса", { a: "map" }, boss ? `${boss.emoji} ${boss.name}: новая глава` : "", "negative");
    add(d.energy >= BALANCE.fightEnergy, "⚔ В поход", { a: "map" }, `энергии: ${d.energy}`, "primary");
    add(d.energy >= TRIAL.energy && p.level >= 5 && trialLeft(p, x.now) > 0, "🗼 Башня Испытаний", { a: "tri" }, `попыток: ${free(p) ? "без счёта" : trialLeft(p, x.now)}`);
  }
  add(!d.gather, "⛏ Начать промысел", { a: "gather" }, "ресурсы, пока вас нет");
  add(d.pets?.length && !d.pex, "🐾 Экспедиция", { a: "ex" }, "питомец принесёт добычу");
  add(baitLeft(p, x.now) >= 3, "🎣 Порыбачить", { a: "fsh" }, `наживок: ${free(p) ? "без счёта" : baitLeft(p, x.now)}, без энергии`);
  add(p.level >= HOME.level && canBuild(p), d.home ? "🏡 Улучшить дом" : "🏡 Построить дом", { a: "hs" }, d.home ? "мастера свободны, ресурсов хватает" : "бонусы и свой урожай");
  add(p.level >= ARENA.minLevel && arenaLeft(p, x.now) > 0, "🏟 Арена", { a: "arena" }, "бои за рейтинг, без энергии");
  add(p.level >= 5 && !p.guild_id, "🏰 Вступить в гильдию", { a: "guild" }, "прибавка к золоту и опыту");
  return out;
}

export function restText(p: Player, now: number): string {
  const m = minutesToEnergy(p, now);
  return `🌙 Все дела сделаны! Энергия восполнится через ${m >= 60 ? `${Math.floor(m / 60)} ч ` : ""}${m % 60} мин.`;
}

// ---------------- поиск ----------------

/** Раздел: начала слов, по которым его ищут, подпись кнопки, действие, пояснение. */
export const FIND: { w: string[]; b: string; a: P; t: string }[] = [
  { w: ["поход", "бой", "бит", "драт", "враг", "монстр", "карт", "земл", "локац", "сраж", "прокач", "опыт", "уровен"], b: "⚔ Поход", a: { a: "map" }, t: "бои, опыт и вещи" },
  { w: ["автоб", "авто", "сам", "фарм"], b: "🤖 Автобой", a: { a: "ab" }, t: "герой сражается сам" },
  { w: ["башн", "испытан", "волн"], b: "🗼 Башня", a: { a: "tri" }, t: "волны врагов" },
  { w: ["геро", "профил", "стат", "характерист", "персонаж", "айди", "сил"], b: "👤 Герой", a: { a: "hero" }, t: "сила, вещи, ID" },
  { w: ["сумк", "инвентар", "вещ", "прода", "хлам", "предмет", "рюкзак"], b: "🎒 Сумка", a: { a: "bag" }, t: "вещи, надеть и продать" },
  { w: ["наде", "экипир", "снаряж", "оружи", "меч", "брон", "шлем", "сапог"], b: "⚡ Надеть лучшее", a: { a: "eqB" }, t: "собрать сильный набор" },
  { w: ["лавк", "магазин", "купи", "покуп", "товар", "нож", "свитк"], b: "🏪 Лавка", a: { a: "shop" }, t: "зелья, вещи, товар дня" },
  { w: ["кузниц", "заточ", "улучш", "ковк", "скова", "руд", "перековк"], b: "⚒ Кузница", a: { a: "forge" }, t: "заточка и ковка" },
  { w: ["зель", "лечи", "здоров", "выпи", "хил", "жизн"], b: "🧪 Выпить зелье", a: { a: "drink", r: "hero" }, t: "восстановить здоровье" },
  { w: ["алхим", "трав", "свари"], b: "⚗ Алхимик", a: { a: "alch" }, t: "зелья из трав" },
  { w: ["энерг", "устал", "восполн"], b: "🔋 Энергия", a: { a: "refill" }, t: "восполнить за кристаллы" },
  { w: ["промыс", "добыч", "работ", "ресурс", "шахт", "собира"], b: "⛏ Промыслы", a: { a: "gather" }, t: "руда и травы по таймеру" },
  { w: ["рынок", "рынк", "торг", "лот"], b: "⚖ Рынок", a: { a: "mkt" }, t: "вещи между игроками" },
  { w: ["аукцион", "торги"], b: "🔨 Аукцион", a: { a: "auc" }, t: "торги за вещи" },
  { w: ["вдвоем", "напарн", "вместе"], b: "👬 Вдвоём", a: { a: "duo" }, t: "поход с другом" },
  { w: ["наставн", "учен", "учител"], b: "🎓 Наставник", a: { a: "mn" }, t: "учёба и награды обоим" },
  { w: ["семь", "супруг", "жен", "муж", "брак", "ребен", "очаг"], b: "💞 Семья", a: { a: "fam" }, t: "общий очаг" },
  { w: ["недел", "итог", "успех"], b: "📅 Неделя", a: { a: "wk" }, t: "ваши успехи" },
  { w: ["задан", "квест", "мисси"], b: "📜 Задания", a: { a: "q" }, t: "три дела на день" },
  { w: ["дар", "бонус", "ежедневн", "награ", "сундук"], b: "🎁 Дар", a: { a: "daily" }, t: "подарок каждый день" },
  { w: ["золот", "деньг", "монет", "заработ"], b: "⚔ Поход", a: { a: "map" }, t: "золото за победы" },
  { w: ["кристал", "алмаз", "донат", "пропуск", "подписк"], b: "💳 Пропуск", a: { a: "pass" }, t: "кристаллы и подарки" },
  { w: ["мирово", "босс", "дракон"], b: "🐲 Мировой босс", a: { a: "wb" }, t: "бьём всем миром" },
  { w: ["арен", "рейтинг", "пвп"], b: "🏟 Арена", a: { a: "arena" }, t: "бои с героями" },
  { w: ["дуэл", "вызва", "вызов"], b: "🤺 Дуэль", a: { a: "dlF" }, t: "бой с другом" },
  { w: ["топ", "лучши", "сезон", "мест"], b: "🏆 Топ", a: { a: "top" }, t: "рейтинги игры" },
  { w: ["таверн", "кост", "казино", "ставк"], b: "🍺 Таверна", a: { a: "tavern" }, t: "кости на золото" },
  { w: ["гильд", "клан", "союз"], b: "🏰 Гильдия", a: { a: "guild" }, t: "играть вместе" },
  { w: ["талант", "навык", "умени", "перк"], b: "🌟 Таланты", a: { a: "tal" }, t: "бонус каждые 5 уровней" },
  { w: ["пробужд", "класс"], b: "✨ Пробуждение", a: { a: "aw" }, t: "путь класса" },
  { w: ["питом", "животн", "зверь"], b: "🐾 Питомцы", a: { a: "pets" }, t: "спутники с бонусами" },
  { w: ["рыб", "удоч", "порыбач", "наживк", "улов"], b: "🎣 Рыбалка", a: { a: "fsh" }, t: "лови рыбу без энергии" },
  { w: ["дом", "комнат", "постро", "грядк", "урожа", "кладов"], b: "🏡 Дом", a: { a: "hs" }, t: "комнаты и бонусы" },
  { w: ["экспедиц", "путешеств"], b: "🐾 Экспедиция", a: { a: "ex" }, t: "питомец ищет добычу" },
  { w: ["корм", "покорм"], b: "🐾 Питомцы", a: { a: "pets" }, t: "накормить и вырастить" },
  { w: ["контракт", "охот"], b: "🎯 Контракты", a: { a: "ct" }, t: "охота недели" },
  { w: ["комплект", "набор", "сет"], b: "🧩 Комплекты", a: { a: "set" }, t: "бонус за вещи одной земли" },
  { w: ["перерожд", "перерод", "звезд"], b: "♻ Перерождение", a: { a: "rb" }, t: "звёзды силы" },
  { w: ["занят", "делат", "скучн"], b: "🎣 Занятия", a: { a: "cat", c: "life" }, t: "дела без энергии" },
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
  { w: ["напомин", "уведомл", "настро"], b: "⚙ Настройки", a: { a: "cat", c: "more" }, t: "напоминания и прочее" },
  { w: ["помо", "справк", "непонятн", "начат", "правил"], b: "❓ Помощь", a: { a: "hlp" }, t: "с чего начать" },
];

const STOP = new Set(["где", "как", "что", "мне", "мой", "моя", "мои", "это", "для", "можно", "нужно", "хочу", "найти", "есть", "тут", "или", "его", "она", "они"]);

/** Отличаются не больше чем на одну букву (замена, пропуск, лишняя). */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}

/** Разделы по словам игрока, самые подходящие первыми. */
export function find(text: string, max = 5): typeof FIND {
  const words = text.toLowerCase().replace(/ё/g, "е").match(/[\p{L}]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? [];
  const scored = FIND.map((f) => ({
    f, n: words.reduce((sum, w) => sum + Math.max(0, ...f.w.map((k) =>
      w.startsWith(k) ? 2 + k.length / 10 : k.startsWith(w) && w.length >= 3 ? 1.5 : k.length >= 4 && near(w.slice(0, k.length), k) ? 1 : 0)), 0),
  })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const seen = new Set<string>();
  return scored.map((x) => x.f).filter((f) => !seen.has(f.b) && seen.add(f.b)).slice(0, max);
}
