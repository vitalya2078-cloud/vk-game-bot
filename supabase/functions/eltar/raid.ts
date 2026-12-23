// Рейд: 5-10 героев против одного врага. Роли: танк держит удар, лекарь держит отряд, боец бьёт. Бой считается сразу.

import { ClassId } from "./content.ts";
import { addToInventory, addXp, critK, makeItem, mixDamage, Player, Rng, rollRarity, stats, tierForLevel } from "./engine.ts";
import { byName } from "./foes.ts";
import { giveRelic, RelicId, RELICS, relicIds } from "./shore.ts";
import { SLOTS } from "./content.ts";
import { mskDay, questReward } from "./progress.ts";
import { fmt } from "./vk.ts";

export type Role = "t" | "h" | "d";
export const ROLES: Record<Role, { e: string; n: string }> = { t: { e: "🛡", n: "танк" }, h: { e: "💚", n: "лекарь" }, d: { e: "⚔", n: "боец" } };
const ROLE_OF: Record<ClassId, Role> = { warrior: "t", paladin: "t", druid: "h", necro: "h", mage: "d", ranger: "d", rogue: "d", berserk: "d" };
export const roleOf = (p: Player): Role => p.data.rr ?? ROLE_OF[p.cls];
export const RAID = { level: 15, energy: 6, min: 5, max: 10, lobbyMin: 20, rounds: 24, shards: 12, lose: 4, relic: 0.2 };

export interface RaidBoss { key: string; e: string; n: string; about: string; phases: [string, string, string] }
export const RAID_BOSSES: RaidBoss[] = [
  { key: "raid_tide", e: "🐙", n: "Прародитель Глубин", about: "Поднялся вместе с берегом и не понимает, почему стало сухо.", phases: ["щупальца ищут того, кто впереди", "волна накрывает всех разом", "вода уходит, и он торопится"] },
  { key: "raid_colossus", e: "🗿", n: "Колосс без хозяина", about: "Его строили охранять город. Город забыли достроить.", phases: ["каменный кулак выбирает одну цель", "рушатся своды, камни летят повсюду", "внутри загорается последний огонь"] },
  { key: "raid_wyrm", e: "🐲", n: "Змей Шва", about: "Он держит края мира зубами и очень устал.", phases: ["пасть смыкается на первом ряду", "пламя идёт по кругу", "Змей разжимает зубы. Времени мало"] },
];
/** Враг недели: меняется каждый понедельник. */
export const raidBoss = (week: number): RaidBoss => RAID_BOSSES[((week % 3) + 3) % 3];

export interface RaidResult { win: boolean; log: string[]; dmg: Record<number, number>; heal: Record<number, number>; left: number; fallen: number }

export function simulateRaid(team: Player[], boss: RaidBoss, rng: Rng): RaidResult {
  const st = team.map((p) => stats(p)), role = team.map(roleOf), n = team.length;
  const hp = st.map((s) => s.maxHp), dmg: Record<number, number> = {}, heal: Record<number, number> = {}, log: string[] = [];
  const pow = st.map((s) => s.atk + s.matk), avg = (l: number[]) => l.reduce((a, x) => a + x, 0) / n;
  // враг меряется с отрядом: здоровье - по силе ударов, удары - по живучести
  const max = Math.round(avg(st.map((s, i) => pow[i] * (1 + Math.min(1, s.crit / 100) * (critK(s) - 1)))) * n * 7.6), hit = avg(st.map((s) => s.maxHp)) * 0.55, wave = avg(st.map((s) => s.maxHp)) * 0.14;
  let left = max, ph = 0;
  const live = () => team.map((_, i) => i).filter((i) => hp[i] > 0);
  const say = (k: number) => log.push(`${["1️⃣", "2️⃣", "3️⃣"][k]} ${boss.phases[k][0].toUpperCase()}${boss.phases[k].slice(1)}.`);
  say(0);
  let first = 0;
  for (let r = 1; r <= RAID.rounds && left > 0 && live().length; r++) {
    for (const i of live()) {
      const crit = rng() * 100 < st[i].crit ? critK(st[i]) : 1, soft = { def: pow[i] * 0.25, mdef: pow[i] * 0.25 };
      const x = Math.max(1, Math.round(mixDamage(st[i], soft, rng, crit) * (role[i] === "d" ? 1.3 : role[i] === "t" ? 0.6 : 0.45)));
      left -= x;
      dmg[team[i].id] = (dmg[team[i].id] ?? 0) + x;
      if (role[i] === "h") {
        // лекарь поднимает двух самых раненых
        for (const t of live().sort((a, b) => hp[a] / st[a].maxHp - hp[b] / st[b].maxHp).slice(0, 2)) {
          const h = Math.round(Math.min(st[t].maxHp - hp[t], st[t].maxHp * 0.13));
          hp[t] += h;
          heal[team[i].id] = (heal[team[i].id] ?? 0) + h;
        }
      }
    }
    if (left <= 0) break;
    const now = left > max * 0.66 ? 0 : left > max * 0.3 ? 1 : 2;
    if (now > ph) say(ph = now);
    const rage = 1 + (ph === 2 ? 0.25 : 0) + Math.max(0, r - 12) * 0.12;
    const was = live(), tanks = was.filter((i) => role[i] === "t");
    // танк закрывает собой: удар в него слабее вдвое
    for (let k = 0; k < (n > 7 ? 2 : 1); k++) {
      const pool = tanks.filter((i) => hp[i] > 0).length ? tanks.filter((i) => hp[i] > 0) : live();
      if (!pool.length) break;
      const t = pool[Math.floor(rng() * pool.length)];
      if (rng() * 100 >= st[t].dodge) hp[t] -= hit * rage * (0.85 + rng() * 0.3) * (role[t] === "t" ? 0.42 : 1) / (1 - st[t].dodge / 100);
    }
    if (ph === 1 || r % 4 === 0) for (const i of live()) hp[i] -= wave * rage * (0.8 + rng() * 0.4) * (role[i] === "t" ? 0.7 : 1);
    for (const i of was) if (hp[i] <= 0 && first++ < 3) log.push(`☠ ${team[i].name} ${tanks.includes(i) ? "держал строй до конца" : "падает"}.`);
  }
  const win = left <= 0;
  log.push("", win ? `🏆 ${boss.n} ${byName(boss.n, "повержен")}!` : `💀 Отряд отступил. У врага осталось ${Math.max(1, Math.round(left / max * 100))}% здоровья.`);
  return { win, log, dmg, heal, left: Math.max(0, left / max), fallen: n - live().length };
}

/** Чего не хватает отряду: подсказка до боя. */
export function teamAdvice(team: Player[]): string {
  const n = (r: Role) => team.filter((p) => roleOf(p) === r).length;
  if (!n("t")) return "🛡 Нет танка: первый удар примет кто попало";
  if (n("h") < Math.floor(team.length / 4)) return "💚 Мало лекарей: вторую волну не пережить";
  if (n("d") < team.length / 3) return "⚔ Мало бойцов: врага не успеют добить";
  return "✅ Отряд собран по уму";
}

/** Награда за рейд (внутри mutate). Полная - за первый рейд дня. */
export function raidReward(p: Player, win: boolean, rng: Rng, now: number): string[] {
  const day = mskDay(now), paid = p.data.rdD !== day, q = questReward(p.level), out: string[] = [];
  const xp = Math.round(q.xp * (win ? 2.5 : 0.8) * (paid ? 1 : 0.3));
  const ups = addXp(p, xp);
  out.push(`+${fmt(xp)} ✨`);
  if (paid) {
    p.data.rdD = day;
    const gold = Math.round(q.gold * (win ? 2 : 0.5)), sh = win ? RAID.shards : RAID.lose;
    p.gold += gold;
    (p.data.sh ??= { n: 0 }).n += sh;
    out.push(`+${fmt(gold)} 🪙`, `+${sh} 💠`);
    if (win) {
      const it = makeItem(p, rng, SLOTS[Math.floor(rng() * SLOTS.length)], p.level, tierForLevel(p.level), Math.max(2, rollRarity(rng, 3, p.level)), "own");
      out.push(addToInventory(p, it) ? `🎁 ${it.name}` : "🎁 вещь не влезла в сумку");
      if (rng() < RAID.relic) {
        const list = relicIds.filter((x) => RELICS[x].from === "raid"), fresh = list.filter((x) => !p.data.rl?.l[x]), pool: RelicId[] = fresh.length ? fresh : list;
        out.push(giveRelic(p, pool[Math.floor(rng() * pool.length)]));
      }
    }
  } else out.push("Добыча дня уже взята: только опыт");
  if (ups) out.push(`🎉 ${p.level} ур.!`);
  return out;
}
