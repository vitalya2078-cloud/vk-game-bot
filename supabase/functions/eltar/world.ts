// Мировой босс: один на всех, общий запас здоровья, награда по вкладу.
// Появляется по расписанию (notify.ts → tick), бьют его из экрана «босс», награды забирают там же.

import { byName } from "./foes.ts";
import { CLASSES, RARITIES, SLOTS } from "./content.ts";
import {
  shopHero, addToInventory, addXp, bump, critK, free, makeItem, mixDamage, Player, randInt, Rng, rollRarity, sellPrice, skillOut, stats, tierForLevel,
} from "./engine.ts";
import { WB, WB_PET_CHANCE, WORLD_BOSSES, WorldBossDef } from "./meta.ts";
import { givePet, mskHour } from "./progress.ts";
import { addToys, eventActive } from "./event.ts";
import { EVENT } from "./meta2.ts";
import type { Store, WbReward } from "./store.ts";
import { fmt } from "./vk.ts";
import type { VkApi } from "./vk.ts";

export function bossDef(key: string): WorldBossDef {
  return WORLD_BOSSES.find((b) => b.key === key) ?? WORLD_BOSSES[0];
}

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
export function bossHp(players: Player[]): number {
  const dmg = players.map((p) => contribution(p, expectedDamage(p)));
  const sum = dmg.reduce((a, d) => a + d, 0);
  const solo = Math.max(0, ...dmg) * WB.maxHits * WB.soloFactor;
  return Math.max(WB.minHp, Math.round(Math.max(sum * WB.hitsPerPlayer, solo) / 500) * 500);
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
export function applyWbReward(p: Player, bossId: number, r: WbReward, rng: Rng, note: Record<string, unknown> = {}): string[] {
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
  if (r.toys) lines.push(`• ${EVENT.token.emoji} +${addToys(p, r.toys)} ёлочных игрушек`);
  const ups = addXp(p, r.xp);
  if (ups) lines.push(`🎉 Новый уровень: ${p.level}!`);
  return lines;
}

export interface TickDeps {
  store: Store;
  vk: VkApi;
  rng: Rng;
  now: () => number;
  /** админы игры (тревога об ошибках) */
  admins?: number[];
  /** исключить не прошедших капчу (беседы) */
  captcha?: () => Promise<number>;
  /** сверка подписок VK Доната (раз в сутки) */
  donut?: () => Promise<string>;
  /** утренняя сводка владельцу (раз в день после 9:00 МСК) */
  report?: () => Promise<string>;
}

export async function sendTo(vk: VkApi, store: Store, ids: number[], text: string): Promise<number> {
  let sent = 0;
  for (const id of ids) {
    try {
      await vk.call("messages.send", { peer_id: id, random_id: Math.floor(Math.random() * 2e9), message: text, dont_parse_links: 1 });
      sent++;
    } catch (e) {
      // 901: пользователь запретил сообщения от сообщества
      if (/VK 901/.test(String((e as Error).message))) await markBlocked(store, id).catch(() => {});
      else console.error("sendTo", id, e);
    }
  }
  return sent;
}

async function markBlocked(store: Store, id: number): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const p = await store.getPlayer(id);
    if (!p) return;
    p.data.nb = true;
    if (await store.playerMark(p)) return;
  }
}

/** Раздать награды закончившимся боссам и сообщить участникам. */
export async function finalizeBosses(d: TickDeps): Promise<string[]> {
  const log: string[] = [];
  for (const b of await d.store.wbUnrewarded()) {
    const rewards = wbRewards(b.hitters, b.killed, b.killer, d.rng);
    if (b.key === EVENT.boss) for (const x of rewards) x.reward.toys = b.killed ? (x.reward.rank <= 3 ? 15 : 10) : 3;
    if (!(await d.store.wbSetRewards(b.id, rewards))) continue;
    log.push(`босс «${b.name}»: ${b.killed ? "повержен" : "ушёл"}, участников ${b.hitters.length}`);
    if (!b.hitters.length) continue;
    const players = await Promise.all(b.hitters.map((h) => d.store.getPlayer(h.id)));
    const ids = players.filter((p): p is Player => !!p && !p.data.noN && !p.data.nb).map((p) => p.id);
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
  // герои без лимитов (владелец) в расчёт здоровья не идут: иначе босс непосилен остальным
  const all = await d.store.activePlayers(3);
  if (!force && all.length === 0) return null;
  const active = all.filter((p) => !p.data.nl);
  const regular = WORLD_BOSSES.filter((b) => !b.event);
  const idx = st ? (regular.findIndex((b) => b.key === st.key) + 1) % regular.length : randInt(d.rng, 0, regular.length - 1);
  // во время события приходит его босс
  const def = eventActive(d.now()) ? bossDef(EVENT.boss) : regular[idx];
  const hp = bossHp(active);
  const b = await d.store.wbSpawn(def.key, def.name, hp, WB.hours, force ? 0 : WB.pause);
  if (!b) return null;
  const ids = all.filter((p) => !p.data.noN && !p.data.nb).map((p) => p.id);
  await sendTo(d.vk, d.store, ids, [
    `${def.emoji} МИРОВОЙ БОСС: ${def.name}!`,
    def.about,
    "",
    `Здоровье: ${hp.toLocaleString("ru-RU")}. Бить его можно вместе со всеми ${WB.hours} ч, у каждого героя ${WB.maxHits} атак.`,
    "В одиночку его не одолеть: зовите друзей.",
    "Удар считается по меркам вашего уровня: новичок и ветеран полезны одинаково.",
    "Награда каждому по вкладу, тройке лучших - трофеи. В бой: «босс».",
    "",
    "Отключить напоминания: «уведомления выкл».",
  ].join("\n"));
  return `новый мировой босс: ${def.name}, ${hp} ❤, объявлено ${ids.length}`;
}

export function classEmoji(p: Player): string {
  return CLASSES[p.cls]?.emoji ?? "";
}
