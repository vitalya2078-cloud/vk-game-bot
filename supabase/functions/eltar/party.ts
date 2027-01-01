// Групповые занятия в беседах: подземелье (2-4 героя против босса) и турнир (сетка дуэлей, 4-8 героев).
// Лобби хранится в eltar.parties, вступление и старт - атомарные SQL-функции. Бой считается сразу,
// без ходов: в беседе никто не ждёт друг друга.

import { focusK } from "./weekfocus.ts";
import { byName } from "./foes.ts";
import { BALANCE, CLASSES, SLOTS } from "./content.ts";
import {
  addToInventory, addXp, bump, duelSim, GameError, makeItem, mixDamage, Player, randInt, Rng, rollRarity, skillCooldown,
  critK, skillOut, stats, tick, tierForLevel,
  paidToday,
} from "./engine.ts";
import { RAID, raidBoss, Role, roleOf, ROLES, teamAdvice } from "./raid.ts";
import { weekId } from "./event.ts";
import { DUNGEON, DUNGEONS, TOURNAMENT } from "./meta2.ts";
import { addToys, eventActive, fair } from "./event.ts";
import type { AchDef } from "./meta.ts";
import type { Party, Store } from "./store.ts";
import { btn, fmt, inline, mention } from "./vk.ts";
import type { View } from "./bot.ts";

// ---------------- подземелье: расчёт боя ----------------

export interface DungeonResult {
  win: boolean;
  rounds: number;
  log: string[];
  dmg: Record<number, number>;
  boss: { name: string; maxHp: number; hp: number };
}

/** Сила подземелья - по среднему уровню группы. */
export function dungeonFor(players: Player[]) {
  const avg = Math.round(players.reduce((a, p) => a + p.level, 0) / players.length);
  const tier = tierForLevel(avg);
  return { def: DUNGEONS[Math.min(tier, DUNGEONS.length) - 1], level: avg + 2, tier };
}

/**
 * Бой группы с боссом. Босс бьёт одного (воин и паладин чаще принимают удар на себя),
 * каждый четвёртый раунд - удар по всем. Паладин лечит самого раненого, друид ослабляет босса.
 */
export const DUNGEON_SOFT = 0.8;

export function simulateDungeon(players: Player[], rng: Rng): DungeonResult {
  const { def, level } = dungeonFor(players);
  const st = players.map((p) => stats(p));
  const hp = st.map((s) => s.maxHp);
  const cd = players.map(() => 1);
  const sumAtk = st.reduce((a, s) => a + s.atk + s.matk, 0);
  // новичкам босс по силам: полную силу набирает к 8 уровню группы
  const soft = Math.min(1, DUNGEON_SOFT + (1 - DUNGEON_SOFT) * (level - 1) / 7);
  const bossMax = Math.round((sumAtk * (8 + 1.5 * players.length) + level * 50) * soft);
  let boss = bossMax;
  const bossAtk = Math.round((6 + level * 3.3) * (0.95 + 0.3 * players.length) * BALANCE.mob.atk * soft);
  const bossDef = Math.round(2 + level * 1.5);
  const bd = { def: bossDef, mdef: bossDef };
  // босс подземелья бьёт и оружием, и чарами поровну
  const bossHit = (k: number) => ({ atk: bossAtk * k * 0.5, matk: bossAtk * k * 0.5 });
  const dmg: Record<number, number> = {};
  const log: string[] = [`${def.emoji} ${def.name}: ${def.boss} (ур. ${level}), ❤ ${fmt(bossMax)}`];
  let weak = false;
  let round = 0;
  const alive = () => players.map((_, i) => i).filter((i) => hp[i] > 0);
  for (round = 1; round <= DUNGEON.rounds; round++) {
    for (const i of alive()) {
      const p = players[i];
      let d: number;
      if (cd[i] === 0) {
        cd[i] = skillCooldown(p);
        const k = skillOut(p, st[i], bd, hp[i], rng);
        d = k.dmg;
        if (k.heal) {
          if (p.cls === "paladin") {
            // свет небес достаётся самому раненому
            const t = alive().sort((a, b) => hp[a] / st[a].maxHp - hp[b] / st[b].maxHp)[0];
            hp[t] = Math.min(st[t].maxHp, hp[t] + k.heal);
          } else hp[i] = Math.min(st[i].maxHp, hp[i] + k.heal);
        }
        if (k.weak || k.stun) weak = true;
      } else {
        cd[i]--;
        const crit = rng() * 100 < st[i].crit;
        d = mixDamage(st[i], bd, rng, crit ? critK(st[i]) : 1);
      }
      boss -= d;
      dmg[p.id] = (dmg[p.id] ?? 0) + d;
      if (boss <= 0) break;
    }
    if (boss <= 0) break;
    const mult = weak ? 0.5 : 1;
    weak = false;
    const live = alive();
    if (round % 4 === 0) {
      for (const i of live) {
        if (rng() * 100 < st[i].dodge) continue;
        hp[i] -= mixDamage(bossHit(0.6 * mult), st[i], rng);
      }
      if (log.length < 6) log.push(`🌪 Раунд ${round}: ${def.boss} бьёт по всем!`);
    } else {
      const tanks = live.filter((i) => players[i].cls === "warrior" || players[i].cls === "paladin");
      const t = tanks.length && rng() < 0.5 ? tanks[randInt(rng, 0, tanks.length - 1)] : live[randInt(rng, 0, live.length - 1)];
      if (rng() * 100 >= st[t].dodge) hp[t] -= mixDamage(bossHit(mult), st[t], rng, rng() < 0.12 ? 1.6 : 1);
    }
    for (const i of live) {
      if (hp[i] <= 0 && log.length < 8) log.push(alive().length ? `☠ ${players[i].name} падает, но группа держится.` : `☠ ${players[i].name} падает последним.`);
    }
    if (!alive().length) break;
  }
  const win = boss <= 0;
  return { win, rounds: Math.min(round, DUNGEON.rounds), log, dmg, boss: { name: def.boss, maxHp: bossMax, hp: Math.max(0, boss) } };
}

/** Награда участнику подземелья (внутри mutate). */
export function dungeonReward(p: Player, win: boolean, level: number, tier: number, rng: Rng, now: number, paid = true): string {
  bump(p, "dungeon");
  const k = (win ? 1 : 0.3) * focusK("dungeon", now);
  const xp = Math.round((40 + level * 18) * k);
  const gold = paid ? Math.round((30 + level * 14) * k) : 0; // сверх дневной нормы - только опыт
  p.gold += gold;
  const parts = [`+${fmt(xp)} ✨`, paid ? `+${fmt(gold)} 🪙` : "🎭 сверх дневной нормы, без золота и вещей"];
  if (win) bump(p, "dungeonWin");
  if (win && paid) {
    if (rng() < 0.5) {
      const slots = SLOTS;
      const it = makeItem(p, rng, slots[randInt(rng, 0, slots.length - 1)], level, tier, rollRarity(rng, 2, p.level));
      if (addToInventory(p, it)) parts.push(`🎁 ${it.name}`);
    }
    if (rng() < 0.15) {
      p.gems += 1;
      parts.push("+1 💎");
    }
    if (eventActive(now)) parts.push(`+${addToys(p, 2, now)} ${fair(now).token.emoji}`);
  }
  const ups = addXp(p, xp);
  if (ups) parts.push(`🎉 ${p.level} ур.!`);
  return parts.map((x) => `   • ${x}`).join("\n");
}

// ---------------- турнир: сетка ----------------

export interface Bracket { rounds: string[][]; winner: Player; second: Player | null }

export function runBracket(players: Player[], rng: Rng): Bracket {
  let alive = [...players];
  for (let i = alive.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [alive[i], alive[j]] = [alive[j], alive[i]];
  }
  const rounds: string[][] = [];
  let second: Player | null = null;
  while (alive.length > 1) {
    const next: Player[] = [];
    const lines: string[] = [];
    for (let i = 0; i < alive.length; i += 2) {
      const a = alive[i], b = alive[i + 1];
      if (!b) {
        next.push(a);
        lines.push(`${a.name} проходит дальше без боя`);
        continue;
      }
      const w = duelSim(a, b, rng).winner === 0 ? a : b;
      const l = w === a ? b : a;
      if (alive.length === 2) second = l;
      next.push(w);
      lines.push(`${a.name} ⚔ ${b.name} → 🏆 ${w.name}`);
    }
    rounds.push(lines);
    alive = next;
  }
  return { rounds, winner: alive[0], second };
}

// ---------------- лобби ----------------

export interface PartyDeps {
  raid(ids: number[]): Promise<View>;
  photo(key: string): string | undefined;
  store: Store;
  rng: Rng;
  now: () => number;
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R; ach: AchDef[] }>;
}

const KIND_IN: Record<string, string> = { dungeon: "подземелье", tour: "турнире", raid: "рейде" };

export class PartyModule {
  constructor(private d: PartyDeps) {}

  private async members(ids: number[]): Promise<Player[]> {
    const list = await Promise.all(ids.map((id) => this.d.store.getPlayer(id)));
    return list.filter((p): p is Player => !!p);
  }

  /** Сбор рейда: роли, враг недели и чего не хватает отряду. */
  private async raidLobby(party: Party): Promise<View> {
    const ps = await this.members(party.members), boss = raidBoss(weekId(this.d.now()));
    return {
      text: [
        `🐲 Рейд: ${boss.e} ${boss.n}`, "", boss.about, "", `Героев: до ${RAID.max}. Вход: ${RAID.energy} ⚡ с каждого.`, "", "Отряд:",
        ...ps.map((p, i) => `${i + 1}. ${ROLES[roleOf(p)].e} ${mention(p.id, p.name)}, ${p.level} ур.${p.id === party.leader ? " 👑" : ""}`), "", teamAdvice(ps),
        ...(ps.length < RAID.min ? [`🎭 Свободные места до ${RAID.min} займут странники`] : []), "", `Начинает создатель. Сбор длится ${RAID.lobbyMin} минут.`,
      ].join("\n"),
      kb: inline([
        [btn.cb("➕ Вступить", { a: "pj", i: party.id }, "positive"), btn.cb("▶ Начать", { a: "ps", i: party.id }, "primary")],
        (Object.keys(ROLES) as Role[]).map((r) => btn.cb(`${ROLES[r].e} ${ROLES[r].n}`, { a: "pr", i: party.id, r })),
        [btn.cb("🚪 Выйти", { a: "pq", i: party.id }, "negative")],
      ]),
      photo: this.d.photo(boss.key),
    };
  }
  /** Сменить роль прямо в сборе. */
  async role(u: number, id: number, r: Role): Promise<View> {
    const cur = await this.d.store.partyGet(id);
    if (!ROLES[r] || cur?.kind !== "raid" || cur.status !== "open") throw new GameError("Этот сбор уже закрыт.");
    if (!cur.members.map(Number).includes(u)) throw new GameError("Сначала вступите в рейд.");
    await this.d.mutate(u, (p) => { p.data.rr = r; });
    return { ...(await this.raidLobby(cur)), snack: `Ваша роль: ${ROLES[r].n}` };
  }

  async lobbyView(party: Party, note = ""): Promise<View> {
    if (party.kind === "raid") return this.raidLobby(party);
    const ps = await this.members(party.members);
    const dun = party.kind === "dungeon";
    const max = dun ? DUNGEON.max : TOURNAMENT.max;
    const min = dun ? DUNGEON.min : TOURNAMENT.min;
    const lines: string[] = [];
    if (dun) {
      const info = ps.length ? dungeonFor(ps) : null;
      lines.push(`${info?.def.emoji ?? "🕳"} Подземелье${info ? `: ${info.def.name}` : ""}`);
      if (info) lines.push(info.def.about);
      lines.push("", `Вход: ${DUNGEON.energy} ⚡ с каждого. Героев: ${min}-${max}.`);
    } else {
      lines.push("🏆 Турнир беседы", `🪙 Взнос: ${fmt(party.fee)}`, "🏆 Призовой фонд: победителю и финалисту", `Героев: ${min}-${max}.`);
    }
    lines.push("", "Участники:");
    ps.forEach((p, i) => lines.push(`${i + 1}. ${CLASSES[p.cls].emoji} ${mention(p.id, p.name)}, ${p.level} ур.${p.id === party.leader ? " 👑" : ""}`));
    if (note) lines.push("", note);
    lines.push("", `Начать может создатель, когда наберётся ${min}. Сбор длится ${dun ? DUNGEON.lobbyMin : TOURNAMENT.lobbyMin} минут.`);
    return {
      text: lines.join("\n"),
      kb: inline([
        [btn.cb("➕ Вступить", { a: "pj", i: party.id }, "positive"), btn.cb("▶ Начать", { a: "ps", i: party.id }, "primary")],
        [btn.cb("🚪 Выйти", { a: "pq", i: party.id }, "negative")],
      ]),
    };
  }

  async open(u: number, peer: number, kind: "dungeon" | "tour" | "raid", feeArg?: string): Promise<View> {
    const p = await this.d.store.getPlayer(u);
    if (!p) throw new GameError("Сюда пускают только героев. Создать своего - минута: личка сообщества.");
    let fee = 0;
    if (kind === "raid") {
      this.raidOk(p);
      return { ...(await this.raidLobby(await this.d.store.partyOpen(peer, kind, u, 0, RAID.lobbyMin))), fresh: true };
    }
    if (kind === "tour") {
      fee = feeArg ? parseInt(feeArg, 10) : TOURNAMENT.defaultFee;
      if (!(fee >= 0 && fee <= TOURNAMENT.maxFee)) throw new GameError(`Взнос: от 0 до ${fmt(TOURNAMENT.maxFee)} 🪙. Например: «/турнир 100».`);
      if (p.gold < fee) throw new GameError(`На взнос не хватает золота: нужно ${fmt(fee)} 🪙.`);
    } else {
      tick(p, this.d.now());
      if (p.data.energy < DUNGEON.energy) throw new GameError(`Для подземелья нужно ${DUNGEON.energy} ⚡.`);
    }
    const party = await this.d.store.partyOpen(peer, kind, u, fee, kind === "dungeon" ? DUNGEON.lobbyMin : TOURNAMENT.lobbyMin);
    return { ...(await this.lobbyView(party)), fresh: true };
  }

  private raidOk(p: Player): void {
    if (p.level < RAID.level) throw new GameError(`В рейд берут с ${RAID.level} уровня.`);
    tick(p, this.d.now());
    if (p.data.energy < RAID.energy && !p.data.nl) throw new GameError(`Для рейда нужно ${RAID.energy} ⚡.`);
  }

  async join(u: number, id: number): Promise<View> {
    const cur = await this.d.store.partyGet(id);
    if (!cur) throw new GameError("Этого похода уже нет: собрали или отменили.");
    const p = await this.d.store.getPlayer(u);
    if (!p) throw new GameError("Сюда пускают только героев. Создать своего - минута: личка сообщества.");
    if (cur.kind === "tour" && p.gold < cur.fee) throw new GameError(`Не хватает на взнос: ${fmt(cur.fee)} 🪙.`);
    if (cur.kind === "dungeon") {
      tick(p, this.d.now());
      if (p.data.energy < DUNGEON.energy) throw new GameError(`Нужно ${DUNGEON.energy} ⚡.`);
    }
    if (cur.kind === "raid") this.raidOk(p);
    const max = { dungeon: DUNGEON.max, tour: TOURNAMENT.max, raid: RAID.max }[cur.kind];
    const age = { dungeon: DUNGEON.lobbyMin, tour: TOURNAMENT.lobbyMin, raid: RAID.lobbyMin }[cur.kind];
    const party = await this.d.store.partyJoin(id, u, max, age);
    return { ...(await this.lobbyView(party)), snack: `Вы в ${KIND_IN[party.kind]}!` };
  }

  async leave(u: number, id: number): Promise<View> {
    const party = await this.d.store.partyLeave(id, u);
    if (party.status !== "open") return { text: `🚪 Поход отменён: его создатель вышел.`, snack: "Лобби закрыто" };
    return { ...(await this.lobbyView(party)), snack: "Вы вышли" };
  }

  async start(u: number, id: number): Promise<View> {
    const cur = await this.d.store.partyGet(id);
    if (!cur) throw new GameError("Этого похода уже нет: собрали или отменили.");
    const min = { dungeon: DUNGEON.min, tour: TOURNAMENT.min, raid: 1 }[cur.kind];
    const party = await this.d.store.partyStart(id, u, min);
    if (party.kind === "raid") return this.d.raid(party.members.map(Number));
    return party.kind === "dungeon" ? this.runDungeon(party) : this.runTour(party);
  }

  private async runDungeon(party: Party): Promise<View> {
    // списываем энергию; кто не смог - не идёт
    const ready: Player[] = [];
    const out: string[] = [];
    for (const id of party.members) {
      try {
        const { p } = await this.d.mutate(id, (p) => {
          if (p.data.battle) throw new GameError("в бою");
          if (p.data.energy < DUNGEON.energy) throw new GameError("нет сил");
          p.data.energy -= DUNGEON.energy;
        });
        ready.push(p);
      } catch (e) {
        const p = await this.d.store.getPlayer(id);
        out.push(`${p?.name ?? id}: ${(e as Error).message}, остаётся у входа`);
      }
    }
    if (ready.length < DUNGEON.min) {
      for (const p of ready) await this.d.mutate(p.id, (x) => { x.data.energy += DUNGEON.energy; }).catch(() => {});
      return { text: ["🕳 Подземелье отменено: готовых героев меньше двух.", ...out, "Энергия возвращена."].join("\n"), fresh: true };
    }
    const res = simulateDungeon(ready, this.d.rng);
    const { level, tier } = dungeonFor(ready);
    const lines = [...res.log, "━━━━━━━━━━━━"];
    lines.push(res.win
      ? `🏆 ${res.boss.name} ${byName(res.boss.name, "повержен")} за ${res.rounds} раундов!`
      : `💀 Группа отступила. У босса осталось ${Math.max(1, Math.round(res.boss.hp / res.boss.maxHp * 100))}% здоровья.${ready.length < DUNGEON.max ? " Ещё один герой мог решить дело." : ""}`);
    lines.push("");
    const sorted = [...ready].sort((a, b) => (res.dmg[b.id] ?? 0) - (res.dmg[a.id] ?? 0));
    for (const p of sorted) {
      const { r, ach } = await this.d.mutate(p.id, (x) => dungeonReward(x, res.win, level, tier, this.d.rng, this.d.now(), paidToday(x, "dungeon", BALANCE.paid.dungeon)));
      lines.push(`${CLASSES[p.cls].emoji} ${p.name}: урон ${fmt(res.dmg[p.id] ?? 0)}`, r, ...ach.map((a) => `   • 🏅 ${a.name}`), "");
    }
    if (out.length) lines.push("", ...out);
    lines.push("", "Ещё раз: «/подземелье».");
    return { text: lines.join("\n"), fresh: true, snack: res.win ? "Победа!" : "Отступление" };
  }

  private async runTour(party: Party): Promise<View> {
    const paid: Player[] = [];
    const out: string[] = [];
    for (const id of party.members) {
      try {
        const { p } = await this.d.mutate(id, (p) => {
          if (p.gold < party.fee) throw new GameError("нет золота на взнос");
          p.gold -= party.fee;
        });
        paid.push(p);
      } catch (e) {
        out.push(`${(await this.d.store.getPlayer(id))?.name ?? id}: ${(e as Error).message}`);
      }
    }
    if (paid.length < TOURNAMENT.min) {
      for (const p of paid) await this.d.mutate(p.id, (x) => { x.gold += party.fee; }).catch(() => {});
      return { text: `🏆 Турнир отменён: заплатили взнос меньше ${TOURNAMENT.min}. Золото возвращено.`, fresh: true };
    }
    const pool = party.fee * paid.length;
    const br = runBracket(paid, this.d.rng);
    const first = Math.round(pool * TOURNAMENT.winShare);
    const second = pool - first;
    const lines = ["🏆 Турнир беседы!", `👥 Участников: ${paid.length}`, `💰 Фонд: ${fmt(pool)} 🪙`, ""];
    const stage = (left: number) => left <= 2 ? "Финал" : left <= 4 ? "Полуфинал" : "Четвертьфинал";
    let left = paid.length;
    for (const r of br.rounds) {
      lines.push(`${stage(left)}:`, ...r.map((x) => `  ${x}`));
      left = Math.ceil(left / 2);
    }
    lines.push("", `🥇 ${mention(br.winner.id, br.winner.name)}: +${fmt(first)} 🪙`);
    if (br.second && second) lines.push(`🥈 ${mention(br.second.id, br.second.name)}: +${fmt(second)} 🪙`);
    for (const p of paid) {
      const { ach } = await this.d.mutate(p.id, (x) => {
        bump(x, "tour");
        if (x.id === br.winner.id) {
          if (party.fee > 0) bump(x, "tourWin");
          x.gold += first;
        } else if (br.second && x.id === br.second.id) x.gold += second;
      });
      if (ach.length) lines.push(`🏅 ${p.name}: ${ach.map((a) => a.name).join(", ")}`);
    }
    if (out.length) lines.push("", ...out);
    return { text: lines.join("\n"), fresh: true, snack: "Турнир сыгран!" };
  }
}
