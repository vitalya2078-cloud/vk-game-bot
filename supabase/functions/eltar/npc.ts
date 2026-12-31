// Герои-боты: ими управляет сама игра. Растут, одеваются, сражаются на арене, водят караваны и торгуют на рынке,
// чтобы у живых игроков всегда были соперники, попутчики и товар. Призов у людей не отнимают, в отчётах не считаются.

import { CLASSES, ClassId, LOCATIONS, SLOTS } from "./content.ts";
import { battleTurn, duelSim, GameError, startBattle, invMax, locationById, makeItem, newPlayerData, Player, potionLimit, randInt, Rng, sellPrice, stats, tierForLevel } from "./engine.ts";
import { PETS, TALENT_TIERS } from "./meta.ts";
import { addRumors, awake, readRumors, Rumor, RUMOR, soulOf } from "./npclife.ts";
import type { Store } from "./store.ts";
import { CV, routeGold, ROUTES } from "./trakt.ts";
import type { VkApi } from "./vk.ts";

/** Номера ботов: выше любых страниц ВК, но ниже бесед (2 000 000 000). В базе то же число - функция is_npc. */
export const NPC = { from: 1_999_000_000, num: 10_001, batch: 20, cap: 280, guild: 0.45, lots: 14, caravans: 14, lotDays: 3 };
export const isNpc = (id: number): boolean => id >= NPC.from && id < 2_000_000_000;

const NAMES = (
  "Ратмир Лютобор Ведана Тихон_Зоркий Мглистый Стожар Рыжая_Искра Горислав Ясень Полынь Северин Вереск Каменный_Лоб Осока Дымок Воронёнок " +
  "Златогор Сова_из_Дупла Кречет Велимир Морошка Седой_Барсук Ночной_Гость Пересвет Ива Громобой Тень_Клёна Хмурый Медуница Огнеслав Быстрый_Ёж " +
  "Радмила Чернобурка Скиталец Железный_Боб Вьюжник Мирослава Лис_Полуночник Булат Зимородок Старый_Капкан Росомаха Дубыня Звонкая Туман_Туманыч " +
  "Белогор Крапива Семь_Дорог Рогволд Василиса_Нож Тихая_Заводь Бурелом Искорка Молчун Ястреб Пепельный Ольха Вепрь_с_Юга Светозар Кукушка " +
  "Лихой_Пряник Гроза_Гоблинов Агния Стрелок_Без_Стрел Мореход Весна Кремень Чёртополох Прохор_Метла Ледяница Борей Мышь_в_Латах Тарас_Топор Нежана " +
  "Полоз Сын_Кузнеца Рябина Всеслав Кот_Баюн Яромир Дикая_Мята Хранитель_Каши Зарница Волчий_Клык Лада Странный_Тип Гордей Сойка Последний_Рыцарь " +
  "Ингвар Капля_Яда Добрыня_Младший Зола Филин Маленький_Гром Ставр Берёзка Кость_в_Горле Милана Шорох Рудокоп_Захар Астра Чёрный_Плащ Елисей Метель " +
  "Копьё_Удачи Верба Лютый_Хомяк Богдан Синица Пивовар Эйнар Рассвет Дед_Мороз_Летом Ворожея Тугой_Лук Ждана Кузьма_Скала Лунный_Заяц Арина Барс " +
  "Полтора_Меча Любава Гром_Без_Дождя Ратибор Сонная_Тетеря Демид Плут Вихрь Меч_Напрокат Злата Угрюм Снежана Корень_Зла Тимофей_Щит Ночка Сокол " +
  "Рыцарь_Печального_Борща Глеб Мята_и_Сталь Ураган Захар_Два_Топора Дарина Ёжик_в_Доспехах Родион Ведьма_с_Болота Бродяга Маг_на_Полставки Варвара Тень Лесной_Кот Остап " +
  "Хозяйка_Перевала Пламень Не_Буди_Лихо Савва Луговая Гвоздь"
).split(" ").map((x) => x.replace(/_/g, " "));
export const NPC_COUNT = NAMES.length;

export const NPC_GUILDS = ["Серые Плащи", "Дети Рассвета", "Клык и Коготь", "Тихая Гавань", "Медный Котёл"];

/** Уровень i-го бота: половина - новички до 25, дальше всё реже, единицы - за 200. */
export function npcLevel(i: number, n = NPC_COUNT): number {
  const q = (i + 0.5) / n;
  return Math.max(2, Math.round(q < 0.5 ? 2 + q * 46 : q < 0.8 ? 25 + (q - 0.5) * 150 : q < 0.95 ? 70 + (q - 0.8) * 533 : 150 + (q - 0.95) * 2000));
}

function dress(p: Player, rng: Rng, only?: number): void {
  SLOTS.forEach((slot, i) => {
    if ((only !== undefined && only !== i) || (p.level < 5 && i > 2)) return;
    const r = rng(), lvl = p.level, rar = Math.min(r < 0.45 ? 1 : r < 0.8 ? 2 : r < 0.95 ? 3 : 4, lvl < 10 ? 2 : lvl < 30 ? 3 : 4);
    const it = makeItem(p, rng, slot, Math.max(1, lvl - randInt(rng, 0, 3)), tierForLevel(lvl), rar, "own");
    it.up = Math.min(12, Math.floor(rng() * Math.min(8, 1 + lvl / 12)));
    p.data.eq[slot] = it;
  });
}

/** Прожитое бота на его уровне: таланты, питомец, рейтинг, подвиги. */
function grow(p: Player, rng: Rng): void {
  const d = p.data, l = p.level;
  d.tal = TALENT_TIERS.filter((t) => l >= t.level).map((t, i) => d.tal?.[i] ?? t.opts[Math.floor(rng() * t.opts.length)].id);
  if (l >= 12 && !d.pet) {
    d.pet = PETS[Math.floor(rng() * Math.min(PETS.length, 2 + l / 15))].id;
    d.pets = [d.pet];
  }
  d.wins = Math.max(d.wins, l * randInt(rng, 12, 22));
  d.kills = d.wins;
  d.bosses = Math.max(d.bosses, Math.floor(l / 4));
  d.trB = Math.max(d.trB ?? 0, l >= 10 ? Math.round(4 + l ** 0.62 * (0.7 + rng() * 0.4)) : 0);
  p.pvp = Math.max(p.pvp, Math.floor(l * rng() * 0.6));
  d.hp = stats(p).maxHp;
}

export function newNpc(i: number, rng: Rng, now: number): Player {
  const ids = Object.keys(CLASSES) as ClassId[], level = npcLevel(i);
  const p: Player = {
    id: NPC.from + i, num: NPC.num + i, name: NAMES[i], cls: ids[(i * 5 + Math.floor(i / 8)) % ids.length], level, xp: 0, gold: Math.round(level * (80 + rng() * 300)), gems: 0, pvp: 0,
    guild_id: null, banned: false, version: 1,
    // места «Первопроходцев», напоминания и налоги - только людям
    data: { ...newPlayerData(now), pio: 0, refC: true, noN: true, kbv: 0, at: Math.floor(rng() * 3), nextItemId: 1 },
  };
  if (level >= 5) p.data.ar = Math.round(940 + Math.min(420, level * 3) + rng() * 160);
  dress(p, rng);
  grow(p, rng);
  return p;
}

/** Час жизни бота: немного опыта, иногда обновка, рейтинг плавает. */
export function liveNpc(p: Player, rng: Rng, now: number): void {
  const d = p.data;
  if (p.level < NPC.cap && rng() < 0.3 / (1 + p.level / 12)) {
    p.level++;
    dress(p, rng, Math.floor(rng() * SLOTS.length));
  }
  if (p.level >= 5) d.ar = Math.max(850, Math.min(1700, Math.round((d.ar ?? 1000) + (rng() - 0.49) * 24)));
  if (rng() < 0.2) d.at = Math.floor(rng() * 3);
  p.gold = Math.round(p.gold * 0.98 + p.level * rng() * 12);
  d.inv = d.inv.slice(-5);
  d.ls = now;
  d.energy = 30;
  d.enTs = now;
  delete d.duoIn;
  delete d.frIn;
  grow(p, rng);
}

/** Шаг расписания (раз в 10 минут): доселить недостающих, оживить часть, пополнить дорогу и рынок. */
/** Бот выходит на босса своей земли: обычный бой по правилам игры, только на копии героя. */
export function npcBoss(p: Player, loc: number, rng: Rng): boolean {
  const x = structuredClone(p), d = x.data;
  delete d.battle;
  d.energy = 30;
  d.hp = stats(x).maxHp;
  d.potions = { ...d.potions, big: 3 };
  d.bst = { ...d.bst, [locationById(loc).mobs[0].key]: 999 };
  delete d.bkK;
  d.bk = Object.fromEntries(LOCATIONS.map((l) => [l.boss.key, 1]));
  try {
    startBattle(x, loc, rng, true);
    for (let i = 0; i < 120; i++) {
      const b = d.battle!, low = d.hp < stats(x).maxHp * 0.35 && d.potions.big > 0 && (b.pu ?? 0) < potionLimit(b);
      const r = battleTurn(x, low ? "potion" : b.w && rng() < 0.7 ? "guard" : b.cd <= 0 ? "skill" : "hit", rng);
      if (r.end) return r.end === "win";
    }
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
  }
  return false;
}

export async function npcSweep(c: { store: Store; rng: Rng; now: () => number }): Promise<string> {
  const now = c.now(), have = await c.store.npcCount();
  if (have.n < NPC_COUNT) {
    const add: Player[] = [];
    for (let i = have.n; i < Math.min(NPC_COUNT, have.n + 60); i++) add.push(newNpc(i, c.rng, now));
    for (const p of add) await c.store.npcPut(p, p.level >= 8 && c.rng() < NPC.guild ? NPC_GUILDS[p.id % NPC_GUILDS.length] : null);
    return `боты: поселено ${add.length}`;
  }
  // у каждого свои часы: берём тех, кто дольше всех не показывался и сейчас на ногах
  const list = await c.store.npcNext(NPC.batch, Array.from({ length: NPC_COUNT }, (_, i) => NPC.from + i).filter((id) => awake(id, now))), got: Rumor[] = [], soon: Rumor[] = [];
  // весть расходится, только когда дело сохранено
  const tell = (k: Rumor["k"], p: Player, s: string, l = got) => l.push({ t: now, k, id: p.id, s });
  const levels = new Map(list.map((p) => [p.id, p.level]));
  await c.store.npcLots(NPC.lotDays).catch((e) => console.error("npc lots", (e as Error).message));
  let roads = have.cv, lots = have.lots;
  list.forEach((p) => liveNpc(p, c.rng, now));
  // дуэли между собой: пары близкой силы, задиры охотнее
  const free = list.filter((p) => p.level >= 7 && c.rng() < (soulOf(p.id) === "fighter" ? 0.6 : 0.2)).sort((a, b) => a.level - b.level);
  for (let i = 0; i + 1 < free.length; i += 2) {
    const [a, b] = [free[i], free[i + 1]];
    if (b.level > a.level * 1.3 + 2) continue;
    const [w, l] = duelSim(a, b, c.rng).winner === 0 ? [a, b] : [b, a];
    w.pvp++;
    l.data.pvpL++;
    tell("duel", w, `🤺 ${w.name} выигрывает дуэль. Соперник: ${l.name}`, soon);
  }
  for (const p of list) {
    const soul = soulOf(p.id), land = LOCATIONS.filter((x) => p.level >= x.minLevel).at(-1);
    if (land && c.rng() < (soul === "fighter" ? 0.2 : 0.08) && npcBoss(p, land.id, c.rng)) {
      p.data.bosses++;
      tell("boss", p, `👑 ${p.name} повергает босса: ${land.boss.emoji} ${land.boss.name}`, soon);
    }
    if (p.level > levels.get(p.id)! && (p.level % 5 === 0 || p.level > 30)) tell("lvl", p, `📈 ${p.name}: теперь ${p.level} уровень`, soon);
    if (p.level >= 7 && c.rng() < 0.06) tell("look", p, `👬 ${p.name} ищет попутчика в подземелье`, soon);
    const sell = lots < NPC.lots && p.level >= 5 && p.data.inv.length < invMax(p) && c.rng() < (soul === "trader" ? 0.7 : 0.25) ? makeItem(p, c.rng, SLOTS[Math.floor(c.rng() * SLOTS.length)], p.level, tierForLevel(p.level), c.rng() < 0.6 ? 2 : 3) : null;
    if (sell) p.data.inv.push(sell);
    if (!(await c.store.savePlayer(p))) continue;
    got.push(...soon.filter((x) => x.id === p.id));
    if (sell) {
      await c.store.marketList(p.id, sell.id, Math.max(50, sellPrice(sell) * [4, 6, 8][Math.floor(c.rng() * 3)]), 2).then(() => (lots++, tell("lot", p, `⚖ ${p.name} выставляет на рынок: ${sell.name}`)), (e) => console.error("npc lot", (e as Error).message));
    }
    if (roads < NPC.caravans && p.level >= CV.level && c.rng() < (soul === "trader" ? 0.9 : 0.5)) {
      const i = Math.floor(c.rng() * ROUTES.length), r = ROUTES[i], g = routeGold(p.level, r);
      if (p.gold >= g.cost) await c.store.cvSend({ user: p.id, route: i, ...g, risk: r.risk, fate: c.rng(), ends: now + r.h * 3_600_000 }).then(() => (roads++, tell("cv", p, `🐫 ${p.name} ведёт караван: ${r.n.toLowerCase()}`)), () => {});
    }
  }
  if (got.length) await c.store.kvSet(RUMOR.key, JSON.stringify(addRumors(readRumors(await c.store.kvGet(RUMOR.key), now), got)));
  return `боты: ожило ${list.length}`;
}

/** Подарки, переводы и ученичество - только между людьми. */
export function humanOnly(id: number): void {
  if (isNpc(id)) throw new GameError("Это странник Эльтара: он сам по себе, даров и клятв не принимает. Зато на бой придёт всегда!");
}

/** Страниц ВК у ботов нет: всё, что им адресовано, до ВК не доходит. */
export function npcSafe(vk: VkApi): VkApi {
  return {
    pack: vk.pack, // программы execute собираются только для живых игроков (tap.ts)
    ...(vk.other ? { other: (p: number) => vk.other!(p), clean: (p: Record<string, unknown>) => vk.clean!(p), photo: (p: number, j: Uint8Array) => vk.photo!(p, j) } : {}),
    call<T>(method: string, params: Record<string, unknown>): Promise<T> {
      if (method.startsWith("messages.") && params.peer_id !== undefined && isNpc(Number(params.peer_id))) return Promise.resolve(0 as T);
      return vk.call<T>(method, params);
    },
  };
}
