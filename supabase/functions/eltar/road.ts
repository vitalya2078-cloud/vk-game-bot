// Дорога: встречи с выбором между ручными боями. Сцены глав дают улики к боссу, решения после босса отзываются в следующей главе.

import { BALANCE, ClassId, LOCATIONS, LocationDef } from "./content.ts";
import type { Ctx } from "./features.ts";
import { addXp, Battle, GameError, locationById, Player, Rng, startBattle, stats } from "./engine.ts";
import { CHAPTERS } from "./meta.ts";
import { mskDay, questReward } from "./progress.ts";
import { COMMON, FATES, Scene, SCENES, Way } from "./story.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const ROAD = {
  daily: 5,
  /** шанс встречи после стольких ручных побед с прошлой */
  chance: [0, 0, 0, 0.35, 0.6, 1],
  base: 50, own: 20, trust: 5, fate: 10, max: 85,
  safe: 0.15, win: 0.4, help: 0.3, hurt: 0.1, repeat: 0.1,
  steps: [2, 5, 9],
};
const WAY: Record<Way, { e: string; n: string; cls: ClassId[] }> = {
  str: { e: "💪", n: "Сила", cls: ["warrior", "paladin", "berserk"] },
  agi: { e: "🏹", n: "Ловкость", cls: ["ranger", "rogue"] },
  wis: { e: "📖", n: "Знание", cls: ["mage", "necro", "druid"] },
};
export const WHO = {
  zhdan: { e: "🧔", n: "Ждан", t: "егерь" }, mirra: { e: "🗺", n: "Мирра", t: "картограф" },
  kip: { e: "👺", n: "Кип", t: "меняла" }, orren: { e: "🛡", n: "Оррен", t: "караульный" },
} as const;

const chapterOf = (id: string): number => Number(Object.keys(SCENES).find((c) => SCENES[Number(c)].some((s) => s.id === id)) ?? 0);
const sceneOf = (id: string): Scene | undefined => COMMON.find((s) => s.id === id) ?? Object.values(SCENES).flat().find((s) => s.id === id);
const beaten = (p: Player, ch: number) => (p.data.bk?.[locationById(ch).boss.key] ?? 0) > 0;
export const trustStep = (p: Player, who?: string): number => (who ? ROAD.steps.filter((x) => (p.data.sg?.r?.[who] ?? 0) >= x).length : 0);

/** Глава, которую герой сейчас проходит: первая, чей босс ещё стоит. */
export function chapterNow(p: Player): LocationDef | null {
  const l = LOCATIONS.find((x) => !beaten(p, x.id));
  return l && p.level >= l.minLevel ? l : null;
}

export const clues = (p: Player, ch: number) => p.data.sg?.c?.[ch] ?? { s: 0, m: 0 };

/** Ручная победа над обычным врагом: пора ли кому-то выйти на дорогу. */
export function roadWin(p: Player, land: number, now: number, rng: Rng): boolean {
  const r = p.data.rd ??= { d: "", n: 0, w: 0, k: 0 };
  if (r.cur) return false;
  r.w++;
  const day = mskDay(now);
  if (r.d !== day) {
    r.d = day;
    r.n = 0;
  }
  if (r.n >= ROAD.daily) return false;
  if (!(r.k === 0 ? r.w >= 2 : rng() < ROAD.chance[Math.min(r.w, ROAD.chance.length - 1)])) return false;
  // нечётная встреча дня - сцена главы, чётная - обычная
  let sc: Scene | undefined;
  if (r.n % 2 === 0) {
    const ch = LOCATIONS.map((l) => l.id).find((id) => clues(p, id).s < 3 && (id === 1 || beaten(p, id - 1)));
    if (ch && p.level >= locationById(ch).minLevel) sc = SCENES[ch][clues(p, ch).s];
  }
  if (!sc) {
    const pool = COMMON.filter((s) => !r.last?.includes(s.id));
    sc = pool[Math.floor(rng() * pool.length)];
    r.last = [...(r.last ?? []), sc.id].slice(-6);
  }
  r.w = 0;
  r.n++;
  r.k++;
  r.cur = { id: sc.id, l: chapterOf(sc.id) || land };
  return true;
}

/** Решение прошлой главы: 1 - прибавка к проверкам, 2 - одна верная удача. */
function echo(p: Player, ch: number): { t: string; add: number; sure: boolean } | null {
  const f = FATES.find((x) => x.ch === ch - 1), c = f && p.data.sg?.f?.[f.ch];
  if (!f || !c) return null;
  if (c === 1) return { t: f.echoA, add: ROAD.fate, sure: false };
  return p.data.sg?.u?.includes(ch) ? null : { t: f.echoZ, add: 0, sure: true };
}

export function roadChance(p: Player, sc: Scene, w: Way): number {
  const e = echo(p, chapterOf(sc.id));
  if (e?.sure) return 100;
  return Math.min(ROAD.max, ROAD.base + (WAY[w].cls.includes(p.cls) ? ROAD.own : 0) + ROAD.trust * trustStep(p, sc.who) + (e?.add ?? 0));
}

/** x: 0 и 1 - рискнуть, 2 - без риска, 3 - помочь. */
export function roadChoose(p: Player, k: number, x: number, rng: Rng): { lines: string[]; battle?: Battle; levelUps: number } {
  const r = p.data.rd, sc = r?.cur && sceneOf(r.cur.id);
  if (!r?.cur || !sc || r.k !== k) throw new GameError("Эта встреча уже позади.");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  const q = questReward(p.level), ch = chapterOf(sc.id), lines: string[] = [], got: string[] = [];
  const sg = p.data.sg ??= {};
  let levelUps = 0, ok = false, fight = false;
  const pay = (g: number, e: number) => {
    const gold = Math.round(q.gold * g), xp = Math.round(q.xp * e);
    p.gold += gold;
    if (xp) levelUps += addXp(p, xp);
    if (gold) got.push(`+${fmt(gold)} 🪙`);
    if (xp) got.push(`+${fmt(xp)} ✨`);
  };
  const trust = () => {
    if (!sc.who) return;
    const was = trustStep(p, sc.who);
    sg.r = { ...sg.r, [sc.who]: (sg.r?.[sc.who] ?? 0) + 1 };
    got.push(`${WHO[sc.who].e} ${WHO[sc.who].n} доверяет вам больше`);
    if (trustStep(p, sc.who) > was) got.push(`🤝 Доверие выросло: с этим героем проверки легче на ${ROAD.trust}%`);
  };
  if (x === 3) {
    if (!sc.help) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (p.data.potions.small < 1) throw new GameError("Нужно малое зелье, а в сумке пусто.");
    p.data.potions.small--;
    lines.push(sc.help.ok);
    pay(0, ROAD.help);
    trust();
  } else if (x === 2) {
    lines.push(sc.safe.ok);
    pay(ROAD.safe, ROAD.safe);
  } else {
    const risk = sc.risks[x === 0 ? 0 : 1];
    ok = rng() * 100 < roadChance(p, sc, risk.w);
    if (echo(p, ch)?.sure) sg.u = [...(sg.u ?? []), ch];
    lines.push(ok ? risk.ok : risk.bad);
    if (ok) {
      pay(ROAD.win, ROAD.win);
      if (ch) trust();
    } else if (sc.ambush && p.data.hp >= stats(p).maxHp * 0.3) fight = true;
    else {
      const hurt = Math.min(p.data.hp - 1, Math.round(stats(p).maxHp * ROAD.hurt));
      if (hurt > 0) {
        p.data.hp -= hurt;
        got.push(`−${fmt(hurt)} ❤`);
      }
    }
  }
  if (ch) {
    const c = clues(p, ch), boss = locationById(ch).boss;
    sg.c = { ...sg.c, [ch]: { s: c.s + 1, m: c.m + (ok ? 1 : 0) } };
    lines.push("", `🔎 Улика ${c.s + 1} из 3: ${sc.clue ?? ""}`);
    if (ok && !beaten(p, ch)) got.push(`🎯 Слабость найдена: у босса ${boss.emoji} −${ROAD_WEAK * 100}% ❤`);
    else if (ok) pay(0, ROAD.repeat);
  }
  if (got.length) lines.push("", ...got);
  delete r.cur;
  const out: { lines: string[]; battle?: Battle; levelUps: number } = { lines, levelUps };
  if (levelUps) lines.push("", `🎉 НОВЫЙ УРОВЕНЬ: ${p.level}! Здоровье восстановлено.`);
  if (fight) {
    // засада сил на дорогу не тратит
    const en = p.data.energy;
    p.data.energy = en + BALANCE.fightEnergy;
    const land = LOCATIONS.filter((l) => p.level >= l.minLevel).at(-1)!;
    out.battle = startBattle(p, land.id, rng, false, true);
    p.data.energy = en;
    out.battle.log = [...sc.risks[x === 0 ? 0 : 1].bad.split("\n"), `⚔ Засада! ${out.battle.mob.emoji} ${out.battle.mob.name} уже рядом.`];
  }
  return out;
}

export const ROAD_WEAK = 0.05;

// ---------------- решения после босса ----------------

export function fateOpen(p: Player): number | null {
  return FATES.find((f) => beaten(p, f.ch) && !p.data.sg?.f?.[f.ch])?.ch ?? null;
}

export function fateChoose(p: Player, ch: number, x: number): string {
  const f = FATES.find((z) => z.ch === ch);
  if (!f || !beaten(p, ch)) throw new GameError("Эта глава ещё закрыта.");
  if (p.data.sg?.f?.[ch]) throw new GameError("Решение уже принято, и Летописец его записал.");
  const sg = p.data.sg ??= {};
  sg.f = { ...sg.f, [ch]: x === 1 ? 1 : 2 };
  if (x === 1) sg.r = { ...sg.r, [f.who]: (sg.r?.[f.who] ?? 0) + 1 };
  return x === 1 ? f.a.ok : f.z.ok;
}

// ---------------- экраны ----------------

/** Цель главы: первые строки «Что дальше». */
export function chapterLines(p: Player, progress: number): string[] {
  const l = chapterNow(p);
  if (!l) return [];
  const c = clues(p, l.id), ready = progress >= BALANCE.bossAfter;
  return [
    `📖 ${CHAPTERS[l.id].title}`,
    ready ? `👑 ${l.boss.emoji} ${l.boss.name} ждёт вашего вызова` : `👑 Путь к боссу: ${Math.min(progress, BALANCE.bossAfter)} из ${BALANCE.bossAfter}`,
    `🔎 Улики: ${c.s} из 3${c.m ? `, босс слабее на ${Math.round(c.m * ROAD_WEAK * 100)}%` : ""}`,
  ];
}

export class Road {
  constructor(private c: Ctx, private fight: (p: Player, b: Battle, o?: number) => View, private next: (p: Player, pre: string[]) => Promise<View>) {}

  view(p: Player, o?: number): View {
    const r = p.data.rd, sc = r?.cur && sceneOf(r.cur.id);
    if (!r?.cur || !sc) return { text: "🛤 На дороге пусто.\n\nПобеждайте врагов сами, без автобоя, и кто-нибудь выйдет навстречу.", kb: inline([[btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o), "primary")]]) };
    const land = locationById(r.cur.l), ch = chapterOf(sc.id), e = echo(p, ch);
    const b = (l: string, x: number, c?: "primary" | "positive") => btn.cb(l, this.c.pl({ a: "rdX", k: r.k, x }, o), c);
    const risks = sc.risks.map((q, i) => ({ q, i, n: roadChance(p, sc, q.w), own: WAY[q.w].cls.includes(p.cls) }));
    return {
      text: [
        ch ? `📖 ${CHAPTERS[ch].title}` : `${land.emoji} ${land.name}: встреча`, "", sc.text, "",
        ...(e ? [`✨ ${e.t}`, ""] : []),
        ...risks.flatMap(({ q, n, own }) => [`${WAY[q.w].e} ${q.t}: ${n}%`, ...(own ? [`      ${WAY[q.w].n}: сильная сторона класса`] : [])]),
        `🌿 ${sc.safe.t}: без риска, награда меньше`,
        ...(sc.help ? [`🧪 ${sc.help.t}: нужно малое зелье (есть ${p.data.potions.small})`] : []),
      ].join("\n"),
      kb: inline([
        risks.map(({ q, i, n }) => b(`${WAY[q.w].e} ${q.b}`, i, n >= 70 ? "positive" : "primary")),
        [b(`🌿 ${sc.safe.b}`, 2), ...(sc.help ? [b(`🧪 ${sc.help.b}`, 3)] : [])],
      ]),
      photo: this.c.attachment(`loc_${r.cur.l}`), who: sc.who,
    };
  }

  async choose(u: number, k: number, x: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => {
      const who = sceneOf(p.data.rd?.cur?.id ?? "")?.who;
      return { ...roadChoose(p, k, x, this.c.rng), who };
    });
    if (r.battle) return { ...this.fight(p, r.battle, o), snack: "Засада!" };
    const land = LOCATIONS.filter((l) => p.level >= l.minLevel).at(-1)!, weak = p.data.hp < stats(p).maxHp * 0.15;
    return {
      text: r.lines.join("\n"),
      kb: inline([[weak ? btn.cb("🧪 Подлечиться", this.c.pl({ a: "drink", r: "map" }, o), "positive") : btn.cb("⚔ В путь", this.c.pl({ a: "go", l: land.id }, o), "primary"), btn.cb("🧭 Что дальше", this.c.pl({ a: "nx" }, o))]]),
      snack: "Записано в летопись", who: r.who,
    };
  }

  fate(p: Player, ch: number, o?: number): View {
    const f = FATES.find((x) => x.ch === ch);
    if (!f || p.data.sg?.f?.[ch]) return { text: "📖 Решение уже принято, и Летописец его записал.", kb: inline([[btn.cb("📖 Летопись", this.c.pl({ a: "story" }, o))]]) };
    const b = (q: { b: string }, x: number) => btn.cb(q.b, this.c.pl({ a: "fateX", c: ch, x }, o), "primary");
    return { text: [`📖 ${CHAPTERS[ch].title}: решение`, "", f.text, "", `• ${f.a.t}`, `• ${f.z.t}`, "", "Выбор один, и в следующей главе он отзовётся."].join("\n"), kb: inline([[b(f.a, 1), b(f.z, 2)]]), who: f.who };
  }

  async fateGo(u: number, ch: number, x: number, _o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => fateChoose(p, ch, x));
    return { ...(await this.next(p, ["📖 Записано в летопись", "", r])), snack: "Решение принято" };
  }
}

/** Спутники: для экрана летописи. */
export function friendLines(p: Player): string[] {
  const r = p.data.sg?.r ?? {}, on = (Object.keys(WHO) as (keyof typeof WHO)[]).filter((w) => r[w]);
  return on.length ? ["", "🤝 Спутники:", ...on.map((w) => `${WHO[w].e} ${WHO[w].n}, ${WHO[w].t}: доверие ${trustStep(p, w)} из ${ROAD.steps.length}`)] : [];
}
