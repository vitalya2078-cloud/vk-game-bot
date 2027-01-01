// Мировой босс: один на всех, общий запас здоровья, награда по вкладу.
// Появляется по расписанию (notify.ts → tick), бьют его из экрана «босс», награды забирают там же.

import { sendTo } from "./outbox.ts";
import { byName } from "./foes.ts";
import { CLASSES, RARITIES, SLOTS } from "./content.ts";
import {
  shopHero, addToInventory, addXp, bump, critK, free, makeItem, mixDamage, Player, randInt, Rng, rollRarity, sellPrice, skillOut, stats, tierForLevel,
} from "./engine.ts";
import { WB, WB_PET_CHANCE, WORLD_BOSSES, WorldBossDef } from "./meta.ts";
import { givePet, mskHour } from "./progress.ts";
import { addToys, eventActive, fair } from "./event.ts";
import { tokens } from "./fest.ts";
import { EXTRA_TITLES } from "./meta2.ts";
import type { Store, WbReward } from "./store.ts";
import { fmt } from "./vk.ts";
import type { VkApi } from "./vk.ts";

export function bossDef(key: string): WorldBossDef {
  return WORLD_BOSSES.find((b) => b.key === key) ?? WORLD_BOSSES[0];
}

/** Чем занят босс: у праздничного в дни ярмарки свой повод. */
export const bossAbout = (key: string, now: number): string => (eventActive(now) && fair(now).boss === key ? fair(now).bossAbout : bossDef(key).about);

/** Новогодний босс: один на игру и на все беседы, с 10 утра 30 декабря до 22 часов 3 января (МСК). */
export const NY_BOSS = "midnight";
const HOUR = 3_600_000;
/** Ближайшее новогоднее окно: идёт сейчас или впереди. */
export function nyWindow(now: number): { year: number; from: number; to: number } {
  const y0 = new Date(now + 3 * HOUR).getUTCFullYear();
  for (const y of [y0 - 1, y0]) {
    const to = Date.UTC(y + 1, 0, 3, 19);
    if (now < to) return { year: y, from: Date.UTC(y, 11, 30, 7), to };
  }
  return { year: y0 + 1, from: Date.UTC(y0 + 1, 11, 30, 7), to: Date.UTC(y0 + 2, 0, 3, 19) };
}
/** Замки новогоднего босса: до этого часа здоровье не падает ниже доли. Добить его можно только после полуночи 1 января. */
const NY_GATES: [hours: number, share: number, when: string][] = [[24, 0.6, "10 утра 31 декабря"], [38, 0.25, "полуночи 1 января"]];
/** Действующий замок: floor - ниже этого сейчас не сбить, shut - уже упёрлись, when - с какого часа бить дальше. */
export function nyGate(b: { key: string; hp: number; max_hp: number }, now: number): { floor: number; share: number; when: string; shut: boolean } | null {
  const { from } = nyWindow(now), g = b.key === NY_BOSS && now >= from ? NY_GATES.find(([h]) => now < from + h * HOUR) : undefined;
  if (!g) return null;
  const floor = Math.ceil(b.max_hp * g[1]);
  return { floor, share: g[1], when: g[2], shut: b.hp <= floor };
}
export const nyShut = (when: string) => `🔒 Часы замерли. Бить дальше можно с ${when}. Атаки целы.`;
export const nyGateLine = (g: { share: number; when: string; shut: boolean }) => g.shut ? nyShut(g.when) : `🔒 До ${g.when} здоровье не упадёт ниже ${Math.round(g.share * 100)}%.`;
export const hitsOf = (key: string): number => bossDef(key).hits ?? WB.maxHits;

/** Урон одной атаки по боссу: умение + два удара (броня босса - как у врага того же уровня). share - вклад для мирового босса. */
export function wbDamage(p: Player, rng: Rng): { dmg: number; share: number; lines: string[] } {
  const s = stats(p);
  const def = Math.round(2 + p.level * 1.5);
  const k = skillOut(p, s, { def, mdef: def }, p.data.hp, rng);
  let dmg = k.dmg;
  const lines = [k.text];
  for (let i = 0; i < 2; i++) {
    const crit = rng() * 100 < s.crit;
    const d = mixDamage(s, { def, mdef: def }, rng, crit ? critK(s) : 1);
    dmg += d;
    lines.push(crit ? `⚡ КРИТ! −${d}` : `🗡 Удар: −${d}`);
  }
  return { dmg, share: contribution(p, dmg), lines };
}

/**
 * Вклад в бой с мировым боссом: урон относительно обычного для своего уровня (герой в лавочных вещах - около WB.unit).
 * Новичок и ветеран полезны одинаково, решают вещи и число атак. Герой без лимитов бьёт не сильнее обычного: атак у него сколько угодно.
 */
export function contribution(p: Player, dmg: number): number {
  const k = Math.pow(dmg / Math.max(1, expectedDamage(shopHero(p))), WB.gear);
  return Math.max(1, Math.round(WB.unit * Math.max(0.3, Math.min(free(p) ? 1 : 3, k))));
}

/** Ожидаемый урон атаки (для расчёта здоровья босса). */
export function expectedDamage(p: Player): number {
  const s = stats(p);
  return Math.max(10, Math.round((s.atk + s.matk) * 3.6 - p.level * 1.5));
}

/**
 * Здоровье босса (в единицах вклада): на всех активных игроков, но не меньше, чем сильнейший снимет за все свои атаки, умноженное на soloFactor.
 * Так один герой (даже самый сильный) не одолеет босса в одиночку, а вдвоём с равным другом - уже можно.
 */
export function bossHp(players: Player[], crowd = 1, hits = WB.maxHits, solid = 1): number {
  const dmg = players.map((p) => contribution(p, expectedDamage(p)));
  const sum = dmg.reduce((a, d) => a + d, 0);
  const solo = Math.max(0, ...dmg) * hits * WB.soloFactor * solid;
  return Math.max(WB.minHp, Math.round(Math.max(sum * crowd * WB.hitsPerPlayer * (hits / WB.maxHits) * solid, solo) / 500) * 500);
}

/** Награды по вкладу. rank с 1. */
export function wbRewards(
  hitters: { id: number; dmg: number; level: number }[], killed: boolean, killer: number | null, rng: Rng,
): { id: number; reward: WbReward }[] {
  const total = hitters.reduce((a, h) => a + h.dmg, 0) || 1;
  const sorted = [...hitters].sort((a, b) => b.dmg - a.dmg);
  return sorted.map((h, i) => {
    const share = h.dmg / total;
    const rank = i + 1;
    const k = killed ? 1 : 0.3;
    const reward: WbReward = {
      gold: Math.round((150 + h.level * 25) * (1 + 4 * share) * k),
      xp: Math.round((80 + h.level * 20) * (1 + 4 * share) * k),
      gems: killed ? 1 + (rank <= 3 ? 3 : 0) + (h.id === killer ? 2 : 0) : 0,
      rank, share: Math.round(share * 1000) / 1000, killed,
      ...(killed && rank <= 3 ? { item: true } : {}),
      ...(killed && rank <= 3 && rng() < WB_PET_CHANCE ? { pet: true } : {}),
      ...(killed && h.id === killer ? { killer: true } : {}),
    };
    return { id: h.id, reward };
  });
}

/** Применить награду к герою (внутри mutate). Возвращает строки для экрана. */
export function applyWbReward(p: Player, bossId: number, r: WbReward, rng: Rng, note: Record<string, unknown> = {}, now = Date.now()): string[] {
  p.data.wbc = [...(p.data.wbc ?? []), bossId].slice(-30);
  const lines = [
    `🏅 Место: ${r.rank}`,
    `📊 Вклад: ${Math.round(r.share * 100)}%`,
    "",
    "🎁 Награда:",
    `• +${fmt(r.gold)} 🪙`,
    `• +${fmt(r.xp)} ✨`,
    ...(r.gems ? [`• +${r.gems} 💎`] : []),
  ];
  p.gold += r.gold;
  p.gems += r.gems;
  if (r.killed) bump(p, "wbWin");
  if (r.killer) bump(p, "wbKill");
  if (r.item) {
    const slots = SLOTS;
    const it = makeItem(p, rng, slots[randInt(rng, 0, slots.length - 1)], p.level + 2, tierForLevel(p.level), rollRarity(rng, 3, p.level));
    note.itemName = `${RARITIES[it.rarity].emoji} ${it.name}`;
    if (addToInventory(p, it)) lines.push(`• трофей: ${it.name}`);
    else {
      const g = sellPrice(it) * 2;
      p.gold += g;
      note.itemSold = g;
      lines.push(`• трофей не влез в сумку, выкуплен за ${fmt(g)} 🪙`);
    }
  }
  if (r.pet && givePet(p, "drake")) {
    note.petGot = true;
    lines.push("• 🐉 питомец: Пеплокрылый дракончик");
  }
  if (r.toys && eventActive(now)) { const e = fair(now), n = addToys(p, r.toys, now); lines.push(`• ${e.token.emoji} +${n} ${tokens(e, n)}`); }
  if (r.title && EXTRA_TITLES[r.title]) {
    p.data.xt = [...new Set([...(p.data.xt ?? []), r.title])];
    lines.push(`• 🎖 титул «${EXTRA_TITLES[r.title]}»`);
  }
  const ups = addXp(p, r.xp);
  if (ups) lines.push(`🎉 Новый уровень: ${p.level}!`);
  return lines;
}

export interface TickDeps {
  store: Store;
  vk: VkApi;
  rng: Rng;
  now: () => number;
  /** что было в мире: строки для письма вернувшемуся */
  news?: () => Promise<string[]>;
  /** боты заселены: странники зовут игроков сами */
  npc?: boolean;
  /** ставить ссылку на вход в «топе бесед» по умолчанию (toplink.ts) */
  topLink?: boolean;
  /** админы игры (тревога об ошибках) */
  admins?: number[];
  /** именная карточка первой тройке сезона; не вышла - уходит один текст */
  seasonCard?: (w: { id: number; rank: number; sp: number; gems: number; gift: number }, sid: number) => Promise<string>;
  /** исключить не прошедших капчу (беседы) */
  captcha?: () => Promise<number>;
  /** сверка подписок VK Доната (раз в сутки) */
  donut?: () => Promise<string>;
  /** платные функции бесед: раз в день продление Премиума из копилки и золото в казну (paid.ts) */
  paidDay?: (day: string) => Promise<string>;
  /** утренняя сводка владельцу (раз в день после 9:00 МСК) */
  report?: () => Promise<string>;
}

export { sendTo };

/** Раздать награды закончившимся боссам и сообщить участникам. */
export async function finalizeBosses(d: TickDeps): Promise<string[]> {
  const log: string[] = [];
  for (const b of await d.store.wbUnrewarded()) {
    const rewards = wbRewards(b.hitters, b.killed, b.killer, d.rng);
    if ((eventActive(d.now()) && b.key === fair(d.now()).boss) || b.key === NY_BOSS) for (const x of rewards) x.reward.toys = b.killed ? (x.reward.rank <= 3 ? 15 : 10) : 3;
    if (b.key === NY_BOSS && b.killed) for (const x of rewards) { x.reward.title = "noon"; x.reward.gems += 10; }
    if (!(await d.store.wbSetRewards(b.id, rewards))) continue;
    log.push(`босс «${b.name}»: ${b.killed ? "повержен" : "ушёл"}, участников ${b.hitters.length}`);
    if (!b.hitters.length) continue;
    const ids = await d.store.canWrite(b.hitters.map((h) => h.id));
    const def = bossDef(b.key);
    const text = b.killed
      ? `${def.emoji} ${b.name} ${byName(b.name, "повержен")}! Эльтар празднует.\nВаша награда ждёт: «босс» → «Забрать награду».\n\nОтключить напоминания: «уведомления выкл».`
      : `${def.emoji} ${b.name} ${byName(b.name, "ушёл")}, не дождавшись последнего удара.\nЗа участие положена небольшая награда: «босс».\n\nОтключить напоминания: «уведомления выкл».`;
    await sendTo(d.vk, d.store, ids, text);
  }
  return log;
}

/** Появление нового босса (днём по Москве) с объявлением активным игрокам. */
export async function maybeSpawn(d: TickDeps, force = false): Promise<string | null> {
  const h = mskHour(d.now());
  if (!force && (h < 10 || h >= 21)) return null;
  const st = await d.store.wbState(0);
  if (st && !st.ended_at) return null;
  // новогодний босс приходит вовремя: прочие к его приходу уже ушли
  const now = d.now(), ny = nyWindow(now), mark = `ny:${ny.year}`, big = now >= ny.from && ny.to - now > 24 * HOUR && !(await d.store.kvGet(mark));
  const free4 = now < ny.from ? Math.floor((ny.from - now) / HOUR) : WB.hours, hours = big ? Math.floor((ny.to - now) / HOUR) : Math.min(WB.hours, free4);
  if (!force && hours < 12) return null;
  // герои без лимитов (владелец) в расчёт здоровья не идут: иначе босс непосилен остальным
  // силу считаем по тысяче недавних, а число охотников - по всем
  const [all, crowd] = await Promise.all([d.store.activePlayers(3), d.store.activeIds(3)]);
  if (!force && all.length === 0) return null;
  const active = all.filter((p) => !p.data.nl);
  const regular = WORLD_BOSSES.filter((b) => !b.event);
  const idx = st ? (regular.findIndex((b) => b.key === st.key) + 1) % regular.length : randInt(d.rng, 0, regular.length - 1);
  // во время события приходит его босс
  const def = big ? bossDef(NY_BOSS) : eventActive(now) ? bossDef(fair(now).boss) : regular[idx];
  const hp = bossHp(active, Math.max(1, crowd.n / Math.max(1, all.length)), hitsOf(def.key), big ? 0.75 : 1); // времени много, а в праздники играют реже
  const b = await d.store.wbSpawn(def.key, def.name, hp, Math.max(1, hours), force || big ? 0 : WB.pause);
  if (!b) return null;
  if (big) await d.store.kvSet(mark, "1");
  const ids = crowd.ids;
  await sendTo(d.vk, d.store, ids, [
    `${def.emoji} МИРОВОЙ БОСС: ${def.name}!`,
    bossAbout(def.key, now),
    "",
    `Здоровье: ${hp.toLocaleString("ru-RU")}. Бить его можно вместе со всеми ${Math.max(1, hours)} ч, у каждого героя ${hitsOf(def.key)} атак.`,
    "В одиночку его не одолеть: зовите друзей.",
    "Удар считается по меркам вашего уровня: новичок и ветеран полезны одинаково.",
    "Награда каждому по вкладу, тройке лучших - трофеи. В бой: «босс».",
    ...(big ? ["Одолеем: всем участникам титул «Хранитель Полуночи». Бить можно и из беседы: «Эль, босс».", "Последний удар возможен только после полуночи 1 января."] : []),
    "",
    "Отключить напоминания: «уведомления выкл».",
  ].join("\n"));
  return `новый мировой босс: ${def.name}, ${hp} ❤, объявлено ${ids.length}`;
}

export function classEmoji(p: Player): string {
  return CLASSES[p.cls]?.emoji ?? "";
}
