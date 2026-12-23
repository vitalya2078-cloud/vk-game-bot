// Охота на след: раз в день цепочка из пяти боёв. Перед каждым - развилка, после второго и четвёртого - привал.

import { BALANCE, LOCATIONS, SLOTS } from "./content.ts";
import type { Ctx } from "./features.ts";
import { plural } from "./foes.ts";
import {
  addToInventory, addXp, Battle, GameError, gatherYield, HuntState, Item, locationById, makeItem, Player, randInt, Rng, rollRarity, startBattle, stats, tierForLevel,
} from "./engine.ts";
import { mskDay, questReward } from "./progress.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const HUNT = {
  level: 5, fights: 5, camps: [2, 4],
  /** опасная тропа: враг крепче, вожак в конце ещё сильнее */
  risky: { hp: 1.5, atk: 1.15 }, leader: { hp: 2, atk: 1.2 },
  /** привал: лечение, доля здоровья */
  rest: 0.45,
  /** награда в долях задания дня: основа и за каждую опасную тропу */
  gold: [1, 0.3], xp: [2, 0.6],
};

/** Развилки по порядку боёв: приметы безопасной и опасной тропы. */
const FORKS: [string, string][] = [
  ["Следы ведут по ручью, вода их почти смыла", "Кровь на снегу, свежая"],
  ["Старая просека, видно далеко", "Узкая лощина, оттуда тянет дымом"],
  ["Обойти холм по тропе пастухов", "Спуститься прямо к логову по камням"],
  ["Зверь хромает: можно идти не спеша", "Срезать через бурелом, пока он не ушёл"],
  ["Подойти к вожаку против ветра", "Выйти к вожаку в лоб, он примет вызов"],
];

export const HUNT_WORDS: Record<string, string> = { "охота": "hn", "охота дня": "hn", "след": "hn", "охотиться": "hn" };

export function huntOf(p: Player, now: number): HuntState | undefined {
  const h = p.data.hn;
  return h && h.d === mskDay(now) ? h : undefined;
}

/** Ждёт ли охота героя сегодня. */
export function huntOpen(p: Player, now: number): boolean {
  return p.level >= HUNT.level && !huntOf(p, now)?.e;
}

export function huntStart(p: Player, now: number): void {
  if (p.level < HUNT.level) throw new GameError(`Охота открывается с ${HUNT.level} уровня.`);
  if (huntOf(p, now)) throw new GameError("Сегодня след уже взят.");
  const land = LOCATIONS.filter((l) => p.level >= l.minLevel).at(-1)!;
  p.data.hn = { d: mskDay(now), l: land.id, n: 0, r: 0 };
}

export function huntChoose(p: Player, n: number, risky: boolean, rng: Rng, now: number): Battle {
  const h = huntOf(p, now);
  if (!h || h.e || h.c || h.n !== n) throw new GameError("Эта развилка уже позади.");
  // выбор тропы нельзя поменять, отступив из боя
  const path = h.p ?? (risky ? 1 : 0);
  const b = startBattle(p, h.l, rng, false, true);
  const m = b.mob, last = h.n + 1 === HUNT.fights;
  const up = (k: { hp: number; atk: number }) => {
    m.hp = m.maxHp = Math.round(m.maxHp * k.hp);
    m.atk = Math.round(m.atk * k.atk);
    if (m.matk) m.matk = Math.round(m.matk * k.atk);
  };
  if (last) {
    up(HUNT.leader);
    m.elite = true;
  }
  if (path) up(HUNT.risky);
  b.hn = true;
  b.log = [last ? `🐾 След кончился. Перед вами вожак: ${m.emoji} ${m.name}!` : `🐾 ${path ? "Опасная" : "Спокойная"} тропа вывела к врагу: ${m.emoji} ${m.name}.`];
  if (h.p === undefined) {
    h.p = path;
    if (path) h.r++;
  }
  return b;
}

export interface HuntPrize { win: boolean; gold: number; xp: number; levelUps: number; stone?: boolean; item?: Item; lost?: boolean }

/** Бой охоты закончен: шаг вперёд, конец пути или награда. Отступили - развилка та же. */
export function huntDone(p: Player, end: "win" | "lose" | "fled", rng: Rng): HuntPrize | null {
  const h = p.data.hn;
  if (!h || h.e || end === "fled") return null;
  if (end === "win") {
    h.n++;
    delete h.p;
    if (h.n < HUNT.fights) {
      if (HUNT.camps.includes(h.n)) h.c = true;
      return null;
    }
  }
  h.e = end;
  const q = questReward(p.level), k = end === "win" ? 1 : 0.4 * h.n / HUNT.fights;
  const gold = Math.round(q.gold * (HUNT.gold[0] + HUNT.gold[1] * h.r) * k), xp = Math.round(q.xp * (HUNT.xp[0] + HUNT.xp[1] * h.r) * k);
  p.gold += gold;
  const out: HuntPrize = { win: end === "win", gold, xp, levelUps: xp ? addXp(p, xp) : 0 };
  if (out.win && h.r >= 3) {
    p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
    out.stone = true;
  }
  if (out.win && h.r >= HUNT.fights) {
    out.item = makeItem(p, rng, SLOTS[randInt(rng, 0, SLOTS.length - 1)], p.level + 1, tierForLevel(p.level), rollRarity(rng, 2, p.level), "own");
    out.lost = !addToInventory(p, out.item);
  }
  return out;
}

export function huntCamp(p: Player, n: number, chest: boolean, now: number): string {
  const h = huntOf(p, now);
  if (!h?.c || h.n !== n || h.e) throw new GameError("Привал уже позади.");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  delete h.c;
  if (chest) {
    const ore = gatherYield(p, "ore", 0.5), herb = gatherYield(p, "herb", 0.5);
    p.data.mats.ore += ore;
    p.data.mats.herb += herb;
    return `🧰 В тайнике: +${ore} ⛏, +${herb} 🌿`;
  }
  const max = stats(p).maxHp, heal = Math.min(max - p.data.hp, Math.round(max * HUNT.rest));
  p.data.hp += heal;
  return `🏕 Вы отдохнули: +${fmt(heal)} ❤`;
}

export class Hunt {
  constructor(private c: Ctx, private fight: (p: Player, b: Battle, o?: number) => View) {}

  view(p: Player, o?: number, pre: string[] = []): View {
    const now = this.c.now(), h = huntOf(p, now), s = stats(p);
    const lines = [...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "🐾 Охота на след"];
    const cb = (l: string, a: Record<string, string | number>, c?: "primary" | "positive" | "negative") => btn.cb(l, this.c.pl(a as { a: string }, o), c);
    const rows: Button[][] = [];
    const land = h ? locationById(h.l) : null;
    if (!h) {
      lines.push(
        "Раз в день: пять боёв и вожак в конце.", "",
        "📜 Правила", `• каждый бой: ${BALANCE.fightEnergy} ⚡`, "• перед боем выбираете тропу", "• опасная тропа: враг крепче, награда больше", "• после 2-го и 4-го боя привал",
        "• поражение обрывает охоту", "• за три опасные тропы - камень перемен", "• за все пять - ещё и вещь", "",
        p.level < HUNT.level ? `🔒 Откроется на ${HUNT.level} уровне` : "🎯 Сегодня вы ещё не охотились",
      );
      if (p.level >= HUNT.level) rows.push([cb("🐾 Взять след", { a: "hnS" }, "positive")]);
    } else {
      lines.push(
        `${land!.emoji} ${land!.name}`, "",
        `${"🟩".repeat(h.n)}${h.e === "lose" ? "🟥" : ""}${"⬜".repeat(HUNT.fights - h.n - (h.e === "lose" ? 1 : 0))} ${h.n} из ${HUNT.fights}`,
        `🔥 Опасных троп: ${h.r}`, "",
      );
      if (h.e) lines.push(h.e === "win" ? "🏆 Охота удалась. Новый след - завтра." : "🌫 След потерян. Новый - завтра.");
      else {
        lines.push(`❤ Здоровье: ${fmt(p.data.hp)}/${fmt(s.maxHp)}`, `⚡ Энергия: ${p.data.energy}`, "");
        if (h.c) {
          lines.push("🏕 Привал. Времени хватит на что-то одно:", `• отдых: +${Math.round(HUNT.rest * 100)}% ❤`, "• обыскать стоянку: руда и травы");
          rows.push([cb("🏕 Отдых", { a: "hnC", n: h.n, x: 0 }, "positive"), cb("🧰 Тайник", { a: "hnC", n: h.n, x: 1 }, "primary")]);
        } else {
          const f = FORKS[h.n];
          if (h.p === undefined) {
            lines.push("Куда пойдёте?", `🌿 Спокойная: ${f[0].toLowerCase()}`, `🔥 Опасная: ${f[1].toLowerCase()}`);
            rows.push([cb("🌿 Спокойная", { a: "hnF", n: h.n, x: 0 }, "positive"), cb("🔥 Опасная", { a: "hnF", n: h.n, x: 1 }, "negative")]);
          } else {
            lines.push(`Вы отступили, но зверь рядом. Тропа ${h.p ? "опасная" : "спокойная"}.`);
            rows.push([cb("⚔ Вернуться", { a: "hnF", n: h.n, x: h.p }, "primary")]);
          }
          const pots = p.data.potions.small + p.data.potions.big;
          if (pots && p.data.hp < s.maxHp) rows.push([cb(`🧪 Выпить${pots < 1000 ? ` ${pots}` : ""}`, { a: "drink", r: "hunt" })]);
        }
      }
    }
    return { text: lines.join("\n"), kb: inline(rows), photo: land ? this.c.attachment(`loc_${land.id}`) : undefined };
  }

  /** Строки после боя охоты. */
  lines(p: Player, x: HuntPrize | null, end: string): string[] {
    const h = p.data.hn!;
    if (!x) return end === "win" ? ["", `🐾 След: ${h.n} из ${HUNT.fights}${h.c ? ", впереди привал" : ""}`] : [];
    return [
      "", x.win ? "🏆 Вожак пал, охота удалась!" : `🌫 След потерян на ${h.n + 1}-м бою.`,
      ...(x.xp || x.gold ? [`• +${fmt(x.xp)} ✨`, `• +${fmt(x.gold)} 🪙`] : []),
      ...(x.stone ? ["• +1 🔮 камень перемен"] : []),
      ...(x.item ? [`• 🎁 ${this.c.itemLine(x.item)}${x.lost ? " - сумка полна, добыча потеряна" : ""}`] : []),
      ...(x.win ? [`• за ${h.r} ${plural(h.r, "опасную тропу", "опасные тропы", "опасных троп")}`] : []),
      ...(x.levelUps ? [`🎉 Новый уровень: ${p.level}!`] : []),
    ];
  }

  async start(u: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => huntStart(p, this.c.now()));
    return this.view(p, o);
  }

  async go(u: number, n: number, risky: boolean, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => p.data.battle ?? huntChoose(p, n, risky, this.c.rng, this.c.now()));
    return this.fight(p, r, o);
  }

  async camp(u: number, n: number, chest: boolean, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => huntCamp(p, n, chest, this.c.now()));
    return { ...this.view(p, o, [r]), snack: r };
  }
}
