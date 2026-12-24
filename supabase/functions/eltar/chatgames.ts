// Игры беседы, связанные с героями: набег (бьют все вместе), охота (добыча дня), клад (карта 3×3), застава.
// Награды уходят герою в основную игру. Дневная норма наград считается на героя по всем беседам сразу.

import { WIN, winSparks } from "./glue.ts";
import { byName } from "./foes.ts";
import { ClassId, CLASSES } from "./content.ts";
import { addXp, free, GameError, Player, Rng } from "./engine.ts";
import type { AchDef } from "./meta.ts";
import { mskDay, questReward } from "./progress.ts";
import type { ChatRow, Store } from "./store.ts";
import { bar, btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const RAID = { base: 250, per: 120, minutes: 30, gapMin: 120, cdSec: 20, daily: 3, recruit: 15, fort: 10 };
export const HUNT = { daily: 3, cdMin: 30, fort: 1 };
export const DIG = { minutes: 60, gapMin: 60, perMap: 3, daily: 9, fort: 3 };

export interface RaidRow {
  id: number; mob: number; hp: number; max_hp: number; weak: number; status: "active" | "won" | "gone"; ends_at: string;
  hits: { u: number; dmg: number; n: number }[];
  /** что врага не берёт и верные удары подряд; нет - старая база */
  shut?: number[]; chain?: number;
  started?: boolean; wait?: number; over?: boolean; dealt?: number; good?: boolean;
}
export interface DigRow {
  id: number; cells: string; opened: Record<string, number>; status: "active" | "done" | "gone"; ends_at: string;
  wait?: number; over?: boolean; taken?: boolean; limit?: boolean; got?: string; left?: number;
}
export interface HuntRow { u: number; prey: string; kg: number }

export const MOBS = [
  { e: "🐗", n: "Вепрь-таран", t: "ломает ворота заставы" },
  { e: "🕷", n: "Паучиха Мглы", t: "оплетает стены паутиной" },
  { e: "🧟", n: "Могильный полк", t: "поднимается из старых курганов" },
  { e: "🐺", n: "Стая Кривого Клыка", t: "кружит у костров" },
  { e: "🗿", n: "Каменный бродяга", t: "идёт прямо через частокол" },
  { e: "🔥", n: "Пепельный дух", t: "поджигает крыши" },
  { e: "🦇", n: "Рой Чёрной башни", t: "закрывает небо" },
  { e: "🐍", n: "Болотный змей", t: "выползает к колодцу" },
];
export const KINDS = [
  { e: "⚔", n: "Сталь" },
  { e: "🔮", n: "Магия" },
  { e: "🏹", n: "Стрелы" },
];
/** Родной вид удара класса: +20% урона. */
const CLASS_KIND: Record<ClassId, number> = { warrior: 0, paladin: 0, berserk: 0, mage: 1, necro: 1, druid: 1, ranger: 2, rogue: 2 };

const PREY = [
  { e: "🐇", n: "Серебряный заяц", kg: [2, 6], w: 30, g: 0.15 },
  { e: "🦊", n: "Лис-огневик", kg: [5, 14], w: 25, g: 0.2 },
  { e: "🐗", n: "Чёрный вепрь", kg: [60, 180], w: 19, g: 0.25 },
  { e: "🦌", n: "Лунный олень", kg: [90, 230], w: 14, g: 0.3 },
  { e: "🐻", n: "Пещерный медведь", kg: [200, 450], w: 8, g: 0.4 },
  { e: "🦅", n: "Горный грифон", kg: [260, 520], w: 3, g: 0.6 },
  { e: "🐉", n: "Молодой дракон", kg: [600, 1500], w: 1, g: 1 },
];

const NO_HERO = "На это нужен герой: его создают в личке сообщества за минуту";

/** Доля новобранца за набег: золото и руда новому герою. null - не ждёт или вышел срок. */
export async function recruitShare(store: Store, u: number, now: number): Promise<{ gold: number; ore: number } | null> {
  const v = await store.kvGet(`rec:${u}`);
  if (!v) return null;
  await store.kvSet(`rec:${u}`, "");
  return now - Number(v) < 24 * 3_600_000 ? { gold: 60, ore: 3 } : null;
}

export function fortLevel(xp: number): { lvl: number; bonus: number; from: number; to: number } {
  const lvl = 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 10));
  return { lvl, bonus: Math.min(20, (lvl - 1) * 2), from: 10 * (lvl - 1) ** 2, to: 10 * lvl ** 2 };
}

/** Удар по врагу беседы: зависит от уровня мягко, чтобы новичок рядом с ветераном был полезен. */
export function raidDamage(p: Player | null, kind: number, rng: Rng): number {
  const base = p ? (20 + 6 * Math.sqrt(p.level)) * (CLASS_KIND[p.cls] === kind ? 1.2 : 1) : RAID.recruit;
  return Math.max(1, Math.round(base * (0.8 + rng() * 0.4)));
}

/** Карта: клад, две находки с золотом, травы, руда, ловушка и три пустых. */
export function digCells(rng: Rng): string {
  const a = [..."TCCHOXEEE"];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.join("");
}

/** Подсказка пустой клетки: далеко ли клад (по шагам, без диагоналей). */
export function digHint(cells: string, i: number): string {
  const t = cells.indexOf("T");
  const d = Math.abs(Math.floor(i / 3) - Math.floor(t / 3)) + Math.abs(i % 3 - t % 3);
  return d <= 1 ? "🔥" : d === 2 ? "🌤" : "❄";
}

export function wait(sec: number): string {
  if (sec < 60) return `${sec} сек`;
  const m = Math.ceil(sec / 60);
  return m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ""}`;
}

interface Deps {
  store: Store;
  rng: Rng;
  now: () => number;
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R; ach: AchDef[] }>;
}

type Limit = "c" | "r" | "h" | "g" | "u" | "w" | "m" | "p";

export class ChatGames {
  constructor(private d: Deps) {}

  /** Слова команд → игра. */
  static WORDS: Record<string, string> = { "компания": "fun", "для компании": "fun", "правда или ложь": "fun:tf", "кто из нас": "fun:who", "угадай слово": "fun:gs", "общее дело": "case", "крокодил": "croc", "расследование": "case", "набег": "raid", "охота": "hunt", "клад": "dig", "застава": "fort", "добыча": "prey",
    "постройки": "build", "земли": "war", "война": "war", "слова": "words", "тень": "shadow", "мафия": "shadow", "забег": "race", "скачки": "race", "питомец": "pet", "зверь": "pet" };
  static LABEL: Record<string, string> = { raid: "👹 Набег", hunt: "🏹 Охота", dig: "🗺 Клад", fort: "🏰 Застава", prey: "🏆 Добыча дня",
    build: "🔨 Постройки", war: "⚔ Земли", words: "🔤 Слова", shadow: "🎭 Тень", race: "🏇 Забег", pet: "🐾 Питомец", fun: "🎉 Компания", case: "🕵 Общее дело", croc: "🐊 Крокодил" };

  private b(key: string, color: "secondary" | "positive" | "negative" | "primary" = "secondary"): Button {
    return btn.cb(ChatGames.LABEL[key], { a: "cgm", k: key }, color);
  }

  async play(u: number, peer: number, key: string): Promise<View> {
    switch (key) {
      case "raid": return this.raid(peer);
      case "hunt": return this.hunt(u, peer);
      case "dig": return this.dig(peer);
      case "fort": return this.fort(peer);
      case "prey": return this.prey(peer);
      default: throw new GameError("Кнопка устарела.");
    }
  }

  /** Норма наград в день на героя. false - на сегодня хватит. */
  take(p: Player, k: Limit, max: number): boolean {
    const day = mskDay(this.d.now());
    const c = p.data.cg?.d === day ? p.data.cg : { ...p.data.cg, d: day, r: 0, h: 0, g: 0, u: 0, w: 0, m: 0, c: 0, p: 0 };
    if ((c[k] ?? 0) >= max) return false;
    p.data.cg = { ...c, [k]: (c[k] ?? 0) + 1 };
    return true;
  }

  /** Множитель золота от заставы и её постройки. */
  private async base(peer: number): Promise<{ k: number; b: NonNullable<ChatRow["build"]> }> {
    const c = await this.d.store.chat(peer);
    return { k: 1 + fortLevel(c.fort_xp ?? 0).bonus / 100, b: c.build ?? {} };
  }

  private async bonus(peer: number): Promise<number> {
    return (await this.base(peer)).k;
  }

  private async names(ids: number[]): Promise<Map<number, string>> {
    const ps = await Promise.all(ids.map((id) => this.d.store.getPlayer(id)));
    return new Map(ids.map((id, i) => [id, ps[i] ? `${CLASSES[ps[i]!.cls].emoji} ${ps[i]!.name}` : "🔰 Новобранец"]));
  }

  private async grow(peer: number, xp: number, won = 0): Promise<string[]> {
    const now = await this.d.store.fortAdd(peer, xp, won, this.d.now());
    const a = fortLevel(now - xp), b = fortLevel(now);
    return b.lvl > a.lvl ? ["", `🏰 Застава выросла до ${b.lvl} уровня! Золото в играх беседы: +${b.bonus}%`] : [];
  }

  // ---------------- набег ----------------

  private async raidView(r: RaidRow, note = ""): Promise<View> {
    const m = MOBS[r.mob % MOBS.length];
    const top = r.hits.slice(0, 5);
    const names = await this.names(top.map((h) => h.u));
    const left = Math.max(1, Math.ceil((Date.parse(r.ends_at) - this.d.now()) / 1000));
    return {
      until: Date.parse(r.ends_at),
      text: [
        "👹 Набег на беседу!",
        `${m.e} ${m.n} ${m.t}`,
        "",
        `❤ ${bar(r.hp, r.max_hp)} ${fmt(r.hp)}/${fmt(r.max_hp)}`,
        ...(r.shut ? [`🚫 Не берёт: ${r.shut.map((k) => `${KINDS[k].e} ${KINDS[k].n.toLowerCase()}`).join(", ")}`, ...((r.chain ?? 0) > 1 ? [`🔗 Цепь ударов: ${r.chain} (урон +${Math.min(50, (r.chain! - 1) * 10)}%)`] : [])]
          : [`🎯 Слабое место: ${KINDS[r.weak].e} ${KINDS[r.weak].n.toLowerCase()}`]),
        `⏳ Осталось: ${wait(left)}`,
        ...(note ? ["", note] : []),
        "",
        ...(top.length ? ["🛡 Защитники:", ...top.map((h, i) => `${i + 1}. ${names.get(h.u)}: ${fmt(h.dmg)}`), ...(r.hits.length > 5 ? [`и ещё ${r.hits.length - 5}`] : [])]
          : ["Одно из трёх врага точно не берёт. Из двух других угадайте слабое место.", "Верные удары подряд от разных людей складываются в цепь: урон растёт.", `Между своими ударами ждать ${RAID.cdSec} секунд.`]),
      ].join("\n"),
      kb: inline([KINDS.map((k, i) => btn.cb(`${k.e} ${k.n}`, { a: "rh", i: r.id, w: i }, r.shut ? (r.shut.includes(i) ? "secondary" : r.shut.length > 1 ? "positive" : "primary") : i === r.weak ? "positive" : "secondary"))]),
    };
  }

  private async raid(peer: number): Promise<View> {
    const rnd = (n: number) => Math.floor(this.d.rng() * n);
    const r = await this.d.store.raidStart(peer, {
      mob: rnd(MOBS.length), weak: rnd(3), base: RAID.base, per: RAID.per, minutes: RAID.minutes, gap: RAID.gapMin, now: this.d.now(),
    });
    if (r.wait) {
      return {
        priv: true, snack: `Новый набег через ${wait(r.wait)}`,
        text: `🏕 Враг зализывает раны. Вернётся через ${wait(r.wait)}.\n\nПока тихо, можно выйти на охоту или поискать клад.`,
        kb: inline([[this.b("hunt", "positive"), this.b("dig", "primary")]]),
      };
    }
    return this.raidView(r);
  }

  async raidHit(u: number, peer: number, id: number, kind: number): Promise<View> {
    if (![0, 1, 2].includes(kind)) throw new GameError("Кнопка устарела.");
    const me = await this.d.store.getPlayer(u);
    if (me?.banned) throw new GameError("Ваш герой заблокирован.");
    const tower = (await this.base(peer)).b.tower ?? 0;
    const r = await this.d.store.raidHit({
      id, peer, user: u, dmg: Math.round(raidDamage(me, kind, this.d.rng) * (1 + tower * 0.05)), kind, cd: RAID.cdSec, next: Math.floor(this.d.rng() * 3), now: this.d.now(),
    });
    if (r.wait) return { text: "", snack: `Замах! Следующий удар через ${r.wait} сек` };
    if (r.over) {
      if (r.status === "won") return { text: "", snack: "Враг уже повержен" };
      return { text: "🌫 Не удержали. Враг унёс кур и вашу гордость.\nОтыграемся в следующем набеге!", kb: inline([]), snack: "Набег закончился" };
    }
    if (r.status === "won") return this.raidWin(peer, r);
    const who = me ? me.name : "Новобранец";
    const v = await this.raidView(r, `${KINDS[kind].e} ${who} наносит ${r.dealt}${r.good ? ", точно в слабое место!" : r.shut ? ", мимо слабого места" : ""}`);
    return { ...v, snack: `−${r.dealt}${r.good ? ", в слабое место" : ""}${me ? "!" : "! С героем удар сильнее"}` };
  }

  private async raidWin(peer: number, r: RaidRow): Promise<View> {
    const m = MOBS[r.mob % MOBS.length];
    const { k, b } = await this.base(peer), mine = b.mine ?? 0;
    const names = await this.names(r.hits.slice(0, 15).map((h) => h.u));
    const lines = [`🏆 Набег отбит! ${m.e} ${m.n} ${byName(m.n, "повержен")}.`, ""];
    let recruits = 0;
    for (const [i, h] of r.hits.entries()) {
      if (!(await this.d.store.getPlayer(h.u))) {
        recruits++;
        // герой, созданный за сутки, получит эту долю сразу
        await this.d.store.kvSet(`rec:${h.u}`, String(this.d.now())).catch((e) => console.error("recruit", e));
        continue;
      }
      const share = Math.min(1.5, 0.5 + (h.dmg / r.max_hp) * r.hits.length * 0.5);
      const got = await this.d.mutate(h.u, (p) => {
        if (!this.take(p, "r", RAID.daily)) return null;
        const q = questReward(p.level);
        const gold = Math.round(q.gold * 0.7 * share * k), xp = Math.round(q.xp * 0.7 * share);
        const herb = mine + 1 + Math.floor(this.d.rng() * 3), ore = mine + 1 + Math.floor(this.d.rng() * 3);
        const stone = i === 0 && this.d.rng() < 0.3;
        p.gold += gold;
        p.data.mats.herb += herb;
        p.data.mats.ore += ore;
        if (stone) p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
        addXp(p, xp);
        return `+${fmt(gold)} 🪙 +${fmt(xp)} ✨ +${herb} 🌿 +${ore} ⛏${stone ? " +1 🔮" : ""}`;
      }).then((x) => x.r ?? "награды на сегодня собраны").catch((e) => {
        if (!(e instanceof GameError)) console.error("raid reward", h.u, e);
        return "награда не дошла";
      });
      if (i < 15) lines.push(`${["🥇", "🥈", "🥉"][i] ?? "▫"} ${names.get(h.u)}: урон ${fmt(h.dmg)}`, `      ${got}`);
    }
    await Promise.all(r.hits.slice(0, 50).map((h) => winSparks(this.d.store, peer, h.u, WIN.raid, this.d.now())));
    lines.push("", `🎇 Каждому, кто бил: искры беседы, +${WIN.raid}`);
    if (recruits) lines.push("", `🔰 Новобранцев в бою: ${recruits}. Их доля ждёт сутки: создайте героя в личке сообщества и заберёте.`);
    lines.push(...(await this.grow(peer, RAID.fort, 1)), "", `Следующий набег через ${wait(RAID.gapMin * 60)}.`);
    return { text: lines.join("\n"), kb: inline([[this.b("hunt", "positive"), this.b("fort")]]), fresh: true, snack: "Победа!" };
  }

  // ---------------- охота ----------------

  private async hunt(u: number, peer: number): Promise<View> {
    if (!(await this.d.store.getPlayer(u))) return { text: "", snack: NO_HERO };
    const now = this.d.now(), day = mskDay(now);
    const base = await this.base(peer), k = base.k * (1 + 0.1 * (base.b.camp ?? 0));
    // приз за вчера выдаём до новой охоты
    const prize = await this.prize(peer, day);
    let x = this.d.rng() * PREY.reduce((a, q) => a + q.w, 0);
    const q = PREY.find((z) => (x -= z.w) < 0) ?? PREY[0];
    const { p, r } = await this.d.mutate(u, (p) => {
      const last = p.data.cg?.ht ?? 0;
      if (!free(p) && now - last < HUNT.cdMin * 60_000) throw new GameError(`Герой отдыхает. Охота через ${wait(Math.ceil((last + HUNT.cdMin * 60_000 - now) / 1000))}`);
      const paid = this.take(p, "h", HUNT.daily);
      if (!paid && !free(p)) throw new GameError(`На сегодня охота закончена: ${HUNT.daily} из ${HUNT.daily}`);
      p.data.cg = { ...p.data.cg!, ht: now };
      const gold = paid ? Math.round(questReward(p.level).gold * q.g * k) : 0; // без ограничений охотятся сколько угодно, платят по норме
      p.gold += gold;
      return { gold, kg: Math.round((q.kg[0] + this.d.rng() * (q.kg[1] - q.kg[0])) * (1 + Math.min(0.2, p.level / 500))), left: HUNT.daily - (p.data.cg!.h ?? 0) };
    });
    const top = await this.d.store.huntAdd(peer, day, u, `${q.e} ${q.n}`, r.kg);
    const names = await this.names(top.slice(0, 1).map((t) => t.u));
    const fort = await this.grow(peer, HUNT.fort);
    return {
      text: [
        ...prize,
        `🏹 ${p.name} выходит на охоту`,
        "",
        `${q.e} Добыча: ${q.n}, ${fmt(r.kg)} кг`,
        r.gold ? `🪙 Скупщик даёт: ${fmt(r.gold)}` : "🎭 Сверх дневной нормы: охота ради рекорда",
        "",
        top[0]?.u === u ? "🏆 Это лучшая добыча дня!" : `🏆 Лучшая добыча дня: ${names.get(top[0].u)}, ${fmt(top[0].kg)} кг`,
        "Кто добудет крупнее?",
        ...(free(p) ? [] : [`Осталось охот сегодня: ${Math.max(0, r.left)}`]),
        ...fort,
      ].join("\n"),
      kb: inline([[btn.cb("🏹 И я!", { a: "cgm", k: "hunt" }, "positive"), this.b("prey")]]),
      fresh: true, card: "hunt", snack: `${q.n}, ${fmt(r.kg)} кг`,
    };
  }

  private async prize(peer: number, day: string): Promise<string[]> {
    const w = await this.d.store.huntPrize(peer, day);
    if (!w) return [];
    try {
      const { p, r } = await this.d.mutate(w.u, (p) => {
        const gold = questReward(p.level).gold;
        p.gold += gold;
        p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
        return gold;
      });
      return [`🎖 Охотник прошлого дня: ${p.name} (${w.prey}, ${fmt(w.kg)} кг)`, `Приз: +${fmt(r)} 🪙 +1 🔮`, ""];
    } catch (e) {
      console.error("hunt prize", w.u, e);
      return [];
    }
  }

  private async prey(peer: number): Promise<View> {
    const top = await this.d.store.huntAdd(peer, mskDay(this.d.now()), 0, "", 0);
    const names = await this.names(top.map((t) => t.u));
    return {
      text: ["🏆 Добыча дня", "", ...(top.length ? top.map((t, i) => `${["🥇", "🥈", "🥉"][i] ?? "▫"} ${names.get(t.u)}\n      ${t.prey}, ${fmt(t.kg)} кг`) : ["Сегодня ещё никто не охотился."]),
        "", "Лучший за день получит золото и камень перемен. Приз приходит с первой охотой следующего дня. Нужны хотя бы двое."].join("\n"),
      kb: inline([[this.b("hunt", "positive")]]),
      fresh: true,
    };
  }

  // ---------------- клад ----------------

  private digView(d: DigRow, note: string[] = []): View {
    const face = (i: number): string => {
      const c = d.cells[i];
      return c === "T" ? "💰" : c === "C" ? "🪙" : c === "H" ? "🌿" : c === "O" ? "⛏" : c === "X" ? "🕸" : digHint(d.cells, i);
    };
    const cell = (i: number) => {
      const open = d.opened[String(i)] !== undefined;
      return btn.cb(open ? face(i) : "❔", { a: "dg", i: d.id, c: i }, open ? "secondary" : "primary");
    };
    const on = d.status === "active";
    return {
      until: Date.parse(d.ends_at),
      text: [
        "🗺 Карта клада",
        "",
        ...(note.length ? [...note, ""] : []),
        ...(on ? [
          `Под одной клеткой клад. Копайте: у каждого ${DIG.perMap} попытки.`,
          "Пустая клетка подскажет: 🔥 клад рядом, 🌤 в двух шагах, ❄ далеко.",
          "Попадаются монеты, травы, руда и ловушки.",
        ] : []),
      ].join("\n").trim(),
      kb: on ? inline([0, 3, 6].map((r) => [cell(r), cell(r + 1), cell(r + 2)])) : inline([[this.b("raid", "negative"), this.b("hunt", "positive")]]),
    };
  }

  private async dig(peer: number): Promise<View> {
    const d = await this.d.store.digStart(peer, digCells(this.d.rng), DIG.minutes, DIG.gapMin, this.d.now());
    if (d.wait) {
      return { priv: true, snack: `Новая карта через ${wait(d.wait)}`, text: `🗺 Клад уже выкопан. Новую карту принесут через ${wait(d.wait)}.`, kb: inline([[this.b("raid", "negative"), this.b("hunt", "positive")]]) };
    }
    return this.digView(d);
  }

  async digOpen(u: number, peer: number, id: number, cell: number): Promise<View> {
    const me = await this.d.store.getPlayer(u);
    if (!me) return { text: "", snack: NO_HERO };
    if (me.banned) throw new GameError("Ваш герой заблокирован.");
    const day = mskDay(this.d.now());
    if (!free(me) && me.data.cg?.d === day && (me.data.cg.g ?? 0) >= DIG.daily) throw new GameError("Лопата сломалась: на сегодня раскопок хватит");
    const k = await this.bonus(peer);
    const d = await this.d.store.digOpen(id, peer, u, cell, DIG.perMap, this.d.now());
    if (d.over) return { text: "🗺 Эта карта уже закрыта. Новая: «🗺 Клад».", kb: inline([]), snack: "Карта закрыта" };
    if (d.taken) return { text: "", snack: "Здесь уже копали" };
    if (d.limit) return { text: "", snack: "Ваши попытки кончились, теперь очередь друзей" };
    const { p, r } = await this.d.mutate(u, (p) => {
      if (!this.take(p, "g", DIG.daily)) return "сверх дневной нормы, без награды";
      const gold = (x: number) => {
        const g = Math.round(questReward(p.level).gold * x * k);
        p.gold += g;
        return `+${fmt(g)} 🪙`;
      };
      const mats = (m: "herb" | "ore") => {
        const n = 2 + Math.floor(this.d.rng() * 3);
        p.data.mats[m] += n;
        return `+${n} ${m === "herb" ? "🌿" : "⛏"}`;
      };
      switch (d.got) {
        case "T": {
          const stone = this.d.rng() < 0.25;
          if (stone) p.data.mats.stone = (p.data.mats.stone ?? 0) + 1;
          return `${gold(1.2)}${stone ? " +1 🔮" : ""}`;
        }
        case "C": return gold(0.25);
        case "H": return mats("herb");
        case "O": return mats("ore");
        default: return "";
      }
    });
    if (d.got === "T") {
      const v = this.digView(d, [`💰 ${p.name} находит клад!`, r, `Раскопано клеток: ${Object.keys(d.opened).length} из 9`, ...(await this.grow(peer, DIG.fort)), "", `Новая карта через ${wait(DIG.gapMin * 60)}.`]);
      await winSparks(this.d.store, peer, u, WIN.dig, this.d.now());
      return { ...v, snack: `Клад ваш! ${r}` };
    }
    const hint = digHint(d.cells, cell);
    const say = d.got === "X" ? `🕸 ${p.name} угодил в старую ловушку. Хорошо, что она ржавая` : d.got === "E"
      ? `${hint} ${p.name}: пусто, клад ${hint === "🔥" ? "рядом" : hint === "🌤" ? "в двух шагах" : "далеко"}`
      : `✨ ${p.name} находит ${d.got === "C" ? "монеты" : d.got === "H" ? "травы" : "руду"}: ${r}`;
    return { ...this.digView(d, [say]), snack: `${r || say.slice(0, 60)}. Попыток: ${d.left}` };
  }

  // ---------------- застава ----------------

  private async fort(peer: number): Promise<View> {
    const [c, top]: [ChatRow, { u: number; dmg: number }[]] = await Promise.all([this.d.store.chat(peer), this.d.store.fortTop(peer, this.d.now())]);
    const f = fortLevel(c.fort_xp ?? 0);
    const names = await this.names(top.map((t) => t.u));
    return {
      text: [
        `🏰 Застава беседы, ${f.lvl} уровень`,
        `${bar((c.fort_xp ?? 0) - f.from, f.to - f.from)} ${fmt((c.fort_xp ?? 0) - f.from)}/${fmt(f.to - f.from)}`,
        "",
        `🪙 Золото в играх беседы: +${f.bonus}%`,
        `👹 Набегов отбито: ${fmt(c.raids_won ?? 0)}`,
        "",
        "🛡 Защитники недели:",
        ...(top.length ? top.map((t, i) => `${i + 1}. ${names.get(t.u)}: ${fmt(t.dmg)}`) : ["пока никого"]),
        "",
        "Застава растёт от общих дел:",
        `• отбитый набег: +${RAID.fort}`,
        `• найденный клад: +${DIG.fort}`,
        `• охота: +${HUNT.fort}`,
      ].join("\n"),
      kb: inline([[this.b("raid", "negative"), this.b("dig", "primary")], [this.b("build", "positive"), this.b("war")]]),
    };
  }
}
