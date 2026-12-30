// Экран «Умения»: какие три из шести взять в бой, и книга связок.

import { CLASSES } from "./content.ts";
import { GameError, Player } from "./engine.ts";
import { COMBOS, ELS, elOf, loadout, SKILL, SKILLS, skillOpen, takeSkill } from "./skills.ts";
import { btn, Button, inline, Payload } from "./vk.ts";
import type { View } from "./bot.ts";

interface BookCtx {
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
  pl(p: Payload, o?: number): Payload;
}

const nameOf = (p: Player, i: number) => i ? SKILLS[p.cls][i - 1].n : CLASSES[p.cls].skill.name;
const aboutOf = (p: Player, i: number) => {
  if (!i) return CLASSES[p.cls].skill.about;
  const k = SKILLS[p.cls][i - 1];
  return `урон ×${k.x}, ${k.about}`;
};

export class SkillBook {
  constructor(private c: BookCtx) {}

  view(p: Player, o?: number, pre: string[] = []): View {
    const on = loadout(p), open = SKILL.open.map((_, i) => i).filter((i) => skillOpen(p, i));
    const next = SKILL.open.findIndex((_, i) => !skillOpen(p, i));
    const line = (i: number) => [`${ELS[elOf(p.cls, i)].e} ${nameOf(p, i)}`, `      ${aboutOf(p, i)}`];
    const rest = open.filter((i) => !on.includes(i));
    const key = (i: number, mark: string, color?: "primary" | "positive"): Button => btn.cb(`${mark} ${nameOf(p, i)}`, this.c.pl({ a: "skS", i }, o), color);
    const buttons = [...on.slice(1).map((i) => key(i, "🔝", "primary")), ...rest.map((i) => key(i, ELS[elOf(p.cls, i)].e, "positive"))];
    const rows: Button[][] = [];
    for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
    return {
      text: [
        ...pre, ...(pre.length ? [""] : []), "🔥 Умения", "", "В бой идут три:", ...on.flatMap((i, n) => { const [a, b] = line(i); return [`${n + 1}. ${a}`, b]; }),
        ...(rest.length ? ["", "В запасе:", ...rest.flatMap(line)] : []), "",
        "Первое умение главное: им герой бьёт в автобое.",
        ...(rest.length ? ["Нажмите на запасное, и оно сменит третье."] : []),
        ...(on.length > 1 ? ["🔝 сделает умение главным."] : []),
        ...(next > 0 ? ["", `🔓 С ${SKILL.open[next]} уровня: ${ELS[elOf(p.cls, next)].e} ${nameOf(p, next)}`] : []),
      ].join("\n"),
      kb: inline([...rows, [btn.cb("🔗 Связки", this.c.pl({ a: "skC" }, o), "primary"), btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o))]]),
    };
  }

  async take(u: number, i: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => {
      if (p.data.battle) throw new GameError("Сначала закончите бой.");
      if (!Number.isInteger(i) || i < 0 || i >= SKILL.open.length) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      if (!takeSkill(p, i)) throw new GameError(`Это умение откроется с ${SKILL.open[i]} уровня.`);
    });
    return { ...this.view(p, o), snack: loadout(p)[0] === i ? `${nameOf(p, i)}: теперь главное` : `${nameOf(p, i)}: взято в бой` };
  }

  /** Книга связок: сверху те, что доступны с нынешними умениями. */
  combos(p: Player, o?: number): View {
    const mine = new Set(loadout(p).map((i) => elOf(p.cls, i)));
    const show = ([a, b, x]: (typeof COMBOS)[number]) => {
      const fx = [`урон ×${x.x}`, ...(x.heal ? [`лечит ${x.heal * 100}%`] : []), ...(x.stun ? ["враг пропустит ход"] : []), ...(x.weak ? ["враг ослабнет"] : [])];
      return [`${ELS[a].e} + ${ELS[b].e} ${x.n}`, `      ${fx.join(", ")}`];
    };
    const own = COMBOS.filter(([a, b]) => mine.has(a) && mine.has(b)), other = COMBOS.filter((x) => !own.includes(x));
    return {
      text: [
        "🔗 Связки стихий", "", "Умение оставляет на враге след на пару ходов. Ударьте по следу подходящей стихией, и сработает связка. Порядок любой.", "",
        ...(own.length ? ["✅ Вам доступны сейчас:", ...own.flatMap(show), ""] : []), own.length ? "Остальные:" : "Все связки:", ...other.flatMap(show), "",
        `🎯 Удар в слабость врага сильнее на ${Math.round((SKILL.weak - 1) * 100)}%. Она видна в бою.`,
      ].join("\n"),
      kb: inline([[btn.cb("🔥 Умения", this.c.pl({ a: "sk" }, o), "primary"), btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o))]]),
    };
  }
}
