// Игры беседы, связанные с героями: набег (бьют все вместе), охота (добыча дня), клад (карта 3×3), застава.
// Награды уходят герою в основную игру. Дневная норма наград считается на героя по всем беседам сразу.

import { WIN, winSparks } from "./glue.ts";
import { byName } from "./foes.ts";
import { ClassId, CLASSES } from "./content.ts";
import { addXp, free, GameError, Player, Rng } from "./engine.ts";
import type { AchDef } from "./meta.ts";
import { mskDay, questReward } from "./progress.ts";
import type { ChatRow, Store } from "./store.ts";
import { bar, btn, Button, fmt, inline, tag } from "./vk.ts";
import type { View } from "./bot.ts";

/** first, more - сколько обычных ударов здоровья приносят врагу первый защитник и каждый следующий; cap - скольких считаем; late - в последние секунды не растёт */
export const RAID = { first: 10, more: 7, cap: 12, late: 300, minutes: 30, gapMin: 120, cdSec: 20, daily: 3, recruit: 15, fort: 10, solo: 0.5, lostGold: 0.1 };
export const HUNT = { daily: 3, cdMin: 30, fort: 1 };
/** coin, find - искры тем, кто копает без героя */
export const DIG = { minutes: 60, gapMin: 60, perMap: 3, daily: 9, fort: 3, coin: 2, find: 1 };

export interface RaidRow {
  id: number; mob: number; hp: number; max_hp: number; weak: number; status: "active" | "won" | "gone"; ends_at: string;
  hits: { u: number; dmg: number; n: number }[];
  /** что врага не берёт и верные удары подряд; нет - старая база */
  shut?: number[]; chain?: number;
  started?: boolean; wait?: number; over?: boolean; dealt?: number; good?: boolean;
  /** closed - время вышло, и закрыл именно этот вызов; old - вышло давно, писать поздно; grew - врагу прибыло здоровья */
  closed?: boolean; old?: boolean; peer_id?: number; grew?: number;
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

export const NO_HERO = "На это нужен герой: его создают в личке сообщества за минуту";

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

/** Обычный удар без случайностей: по нему же прибывает здоровье врагу, поэтому бой одинаково долгий и новичкам, и ветеранам. */
export const raidForce = (p: Player | null): number => (p ? 20 + 6 * Math.sqrt(p.level) : RAID.recruit);
/** Удар по врагу беседы: зависит от уровня мягко, чтобы новичок рядом с ветераном был полезен. */
export function raidDamage(p: Player | null, kind: number, rng: Rng): number {
  const base = raidForce(p) * (p && CLASS_KIND[p.cls] === kind ? 1.2 : 1);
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

const MIN = 60_000;
interface Deps {
  store: Store;
  rng: Rng;
  now: () => number;
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R; ach: AchDef[] }>;
  /** имена людей в ВК, одним запросом */
  vkNames(ids: number[]): Promise<Map<number, string>>;
  /** карточка игры превращается в итог; false - карточки нет */
  close(peer: number, slot: string, v: View): Promise<boolean>;
  post(peer: number, v: View): Promise<unknown>;
}

type Limit = "l" | "c" | "r" | "h" | "g" | "u" | "w" | "m" | "p";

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
      default: throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    }
  }

  /** Норма наград в день на героя. false - на сегодня хватит. */
  take(p: Player, k: Limit, max: number): boolean {
    const day = mskDay(this.d.now());
    const c = p.data.cg?.d === day ? p.data.cg : { ...p.data.cg, d: day, r: 0, h: 0, g: 0, u: 0, w: 0, m: 0, c: 0, p: 0, l: 0 };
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
    const vk = await this.d.vkNames(ids.filter((_, i) => !ps[i]));
    return new Map(ids.map((id, i) => [id, ps[i] ? `${CLASSES[ps[i]!.cls].emoji} ${ps[i]!.name}` : `🔰 ${vk.get(id) ?? "Новобранец"}`]));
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
        ...(top.length ? ["🛡 Защитники:", ...top.map((h, i) => `${i + 1}. ${tag(names, h.u)}: ${fmt(h.dmg)}`), ...(r.hits.length > 5 ? [`и ещё ${r.hits.length - 5}`] : [])]
          : ["Одно из трёх врага точно не берёт. Из двух других угадайте слабое место.", "Верные удары подряд от разных людей складываются в цепь: урон растёт.", "Чем больше защитников, тем крепче враг. Справятся и один, и десять.", `Между своими ударами ждать ${RAID.cdSec} секунд.`]),
      ].join("\n"),
      kb: inline([KINDS.map((k, i) => btn.cb(`${k.e} ${k.n}`, { a: "rh", i: r.id, w: i }, r.shut ? (r.shut.includes(i) ? "secondary" : r.shut.length > 1 ? "positive" : "primary") : i === r.weak ? "positive" : "secondary"))]),
    };
  }

  private async raid(peer: number): Promise<View> {
    await this.raidSweep(peer);
    const rnd = (n: number) => Math.floor(this.d.rng() * n);
    const r = await this.d.store.raidStart(peer, {
      mob: rnd(MOBS.length), weak: rnd(3), hp: RAID.first * RAID.recruit, minutes: RAID.minutes, gap: RAID.gapMin, now: this.d.now(),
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
    if (![0, 1, 2].includes(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const me = await this.d.store.getPlayer(u);
    if (me?.banned) throw new GameError("Ваш герой заблокирован.");
    const tower = (await this.base(peer)).b.tower ?? 0, force = raidForce(me), start = RAID.first * RAID.recruit;
    const r = await this.d.store.raidHit({
      id, peer, user: u, dmg: Math.round(raidDamage(me, kind, this.d.rng) * (1 + tower * 0.05)), kind, cd: RAID.cdSec, next: Math.floor(this.d.rng() * 3),
      first: Math.max(0, Math.round(RAID.first * force) - start), more: Math.round(RAID.more * force), cap: RAID.cap, late: RAID.late, now: this.d.now(),
    });
    if (r.wait) return { text: "", snack: `Замах! Следующий удар через ${r.wait} сек` };
    if (r.over) {
      if (r.status === "won") return { text: "", snack: "Враг уже повержен" };
      if (!r.hits) return { text: "", snack: "Этот набег уже закончился" };
      if (r.closed) await this.raidComfort(peer, r);
      return { ...(await this.raidLost(r)), snack: "Набег закончился" };
    }
    if (r.status === "won") return this.raidWin(peer, r);
    const who = me ? me.name : (await this.d.vkNames([u])).get(u) ?? "Новобранец";
    const v = await this.raidView(r, [
      `${KINDS[kind].e} ${who} наносит ${r.dealt}${r.good ? ", точно в слабое место!" : r.shut ? ", мимо слабого места" : ""}`,
      ...(r.grew && r.hits.length > 1 ? [`👣 Защитников стало больше, и врагу подошла подмога: +${fmt(r.grew)} ❤`] : []),
    ].join("\n"));
    return { ...v, snack: `−${r.dealt}${r.good ? ", в слабое место" : ""}${me ? "!" : "! С героем удар сильнее"}` };
  }

  /** Время набегов вышло: карточка сама становится итогом. Раз в минуту по расписанию и перед новым набегом. */
  async raidSweep(peer: number | null = null): Promise<number> {
    const l = await this.d.store.raidClose(this.d.now(), peer);
    for (const r of l) {
      if (r.old) continue; // прошло больше суток: молча
      const at = Number(r.peer_id);
      try {
        await this.raidComfort(at, r);
        const v = await this.raidLost(r);
        // карточки нет (удалили вручную): пишем заново, только если кто-то бился
        if (!(await this.d.close(at, `raid:${r.id}`, v)) && r.hits.length) await this.d.post(at, v);
      } catch (e) {
        console.error("raid lost", at, e);
      }
    }
    return l.length;
  }

  /** Утешение тем, кто бил: искра каждому, герою ещё немного золота. Своя дневная норма, чтобы не съедать награды за победы. */
  private async raidComfort(peer: number, r: RaidRow): Promise<void> {
    const k = r.hits.length ? await this.bonus(peer) : 1;
    for (const h of r.hits.slice(0, 50)) {
      await winSparks(this.d.store, peer, h.u, WIN.lost, this.d.now());
      if (!(await this.d.store.getPlayer(h.u))) continue;
      await this.d.mutate(h.u, (p) => {
        if (this.take(p, "l", RAID.daily)) p.gold += Math.max(1, Math.round(questReward(p.level).gold * RAID.lostGold * k));
      }).catch((e) => { if (!(e instanceof GameError)) console.error("raid comfort", h.u, e); });
    }
  }

  /** Итог проигранного набега. Зависит только от самого набега: повторный показ ничего не меняет. */
  private async raidLost(r: RaidRow): Promise<View> {
    const m = MOBS[r.mob % MOBS.length], at = new Date(Date.parse(r.ends_at) + RAID.gapMin * MIN + 3 * 60 * MIN).toISOString().slice(11, 16);
    const kb = inline([[this.b("hunt", "positive"), this.b("dig", "primary")]]), next = `Следующий набег можно звать с ${at} по Москве.`;
    if (!r.hits.length) return { text: [`🌫 ${m.e} ${m.n}: набег прошёл мимо.`, "", next].join("\n"), kb };
    const top = r.hits.slice(0, 10), n = await this.names(top.map((h) => h.u));
    return {
      text: [
        `🌫 Набег окончен. ${m.e} ${m.n} на этот раз ${byName(m.n, "ушёл")}.`,
        `${r.hp * 4 <= r.max_hp ? "Не хватило совсем чуть-чуть" : "Не хватило"}: ${fmt(r.hp)} из ${fmt(r.max_hp)} ❤`, "",
        "🛡 Кто бил:", ...top.map((h, i) => `${i + 1}. ${tag(n, h.u)}: ${fmt(h.dmg)}`), ...(r.hits.length > 10 ? [`и ещё ${r.hits.length - 10}`] : []), "",
        `🎇 За смелость каждому, кто бил: искра беседы, а героям ещё и немного золота (до ${RAID.daily} раз в день).`, next,
      ].join("\n"), kb,
    };
  }

  private async raidWin(peer: number, r: RaidRow): Promise<View> {
    const m = MOBS[r.mob % MOBS.length];
    const { k, b } = await this.base(peer), mine = b.mine ?? 0;
    const names = await this.names(r.hits.slice(0, 15).map((h) => h.u));
    const lines = [`🏆 Набег отбит! ${m.e} ${m.n} ${byName(m.n, "повержен")}.`, ""];
    const solo = r.hits.length === 1, part = solo ? RAID.solo : 1; // в одиночку победить можно, но выгоднее звать друзей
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
        const gold = Math.round(q.gold * 0.7 * share * k * part), xp = Math.round(q.xp * 0.7 * share * part);
        const herb = mine + 1 + Math.floor(this.d.rng() * 3), ore = mine + 1 + Math.floor(this.d.rng() * 3);
        const stone = i === 0 && this.d.rng() < 0.3 * part;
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
      if (i < 15) lines.push(`${["🥇", "🥈", "🥉"][i] ?? "▫"} ${tag(names, h.u)}: урон ${fmt(h.dmg)}`, `      ${got}`);
    }
    const sp = solo ? WIN.solo : WIN.raid;
    await Promise.all(r.hits.slice(0, 50).map((h) => winSparks(this.d.store, peer, h.u, sp, this.d.now())));
    lines.push("", ...(solo ? ["💪 Победа в одиночку! Вдвоём и больше награда выше.", `🎇 Искры беседы: +${sp}`] : [`🎇 Каждому, кто бил: искры беседы, +${sp}`]));
    if (recruits) lines.push("", `🔰 Новобранцев в бою: ${recruits}. Их доля ждёт сутки: создайте героя в личке сообщества и заберёте.`);
    lines.push(...(await this.grow(peer, Math.round(RAID.fort * part), 1)), "", `Следующий набег через ${wait(RAID.gapMin * 60)}.`);
    return { text: lines.join("\n"), kb: inline([[this.b("hunt", "positive"), this.b("fort")]]), fresh: true, snack: "Победа!" };
  }

  // ---------------- охота ----------------

  private async hunt(u: number, peer: number): Promise<View> {
    if (!(await this.d.store.getPlayer(u))) return { text: `🎮 ${NO_HERO}.`, snack: NO_HERO, note: true };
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
        // скрытого из топов в списке нет: пока охотился только он, лучшей добычи ещё не бывает
        ...(!top[0] ? [] : [top[0].u === u ? "🏆 Это лучшая добыча дня!" : `🏆 Лучшая добыча дня: ${tag(names, top[0].u)}, ${fmt(top[0].kg)} кг`]),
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
      text: ["🏆 Добыча дня", "", ...(top.length ? top.map((t, i) => `${["🥇", "🥈", "🥉"][i] ?? "▫"} ${tag(names, t.u)}\n      ${t.prey}, ${fmt(t.kg)} кг`) : ["Сегодня ещё никто не охотился."]),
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
          "Герой не нужен: без него находки идут искрами беседы.",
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

  /** Копать может любой: герою золото, травы и руда, без героя - искры беседы. */
  async digOpen(u: number, peer: number, id: number, cell: number): Promise<View> {
    const me = await this.d.store.getPlayer(u);
    if (me?.banned) throw new GameError("Ваш герой заблокирован.");
    const day = mskDay(this.d.now());
    if (me && !free(me) && me.data.cg?.d === day && (me.data.cg.g ?? 0) >= DIG.daily) throw new GameError("Лопата сломалась: на сегодня раскопок хватит");
    const k = await this.bonus(peer);
    const d = await this.d.store.digOpen(id, peer, u, cell, DIG.perMap, this.d.now());
    if (d.over) return { text: "🗺 Эта карта уже закрыта. Новая: «🗺 Клад».", kb: inline([]), snack: "Карта закрыта" };
    if (d.taken) return { text: "", snack: "Здесь уже копали" };
    if (d.limit) return { text: "", snack: "Ваши попытки кончились, теперь очередь друзей" };
    const name = me?.name ?? (await this.d.vkNames([u])).get(u) ?? "Участник", r = me ? await this.digPay(u, d.got!, k) : await this.digSparks(u, peer, d.got!);
    if (d.got === "T") {
      const top = me ? await winSparks(this.d.store, peer, u, WIN.dig, this.d.now()) : 0;
      const v = this.digView(d, [`💰 ${name} находит клад!`, [r, ...(top ? [`+${top} 🎇`] : [])].join(" "), `Раскопано клеток: ${Object.keys(d.opened).length} из 9`, ...(await this.grow(peer, DIG.fort)), "", `Новая карта через ${wait(DIG.gapMin * 60)}.`]);
      return { ...v, snack: `Клад ваш! ${r}` };
    }
    const hint = digHint(d.cells, cell);
    const say = d.got === "X" ? `🕸 ${name}: старая ловушка! Хорошо, что она ржавая` : d.got === "E"
      ? `${hint} ${name}: пусто, клад ${hint === "🔥" ? "рядом" : hint === "🌤" ? "в двух шагах" : "далеко"}`
      : `✨ ${name} находит ${d.got === "C" ? "монеты" : d.got === "H" ? "травы" : "руду"}: ${r}`;
    return { ...this.digView(d, [say]), snack: `${r || say.slice(0, 60)}. Попыток: ${d.left}` };
  }
  private async digSparks(u: number, peer: number, got: string): Promise<string> {
    const n = got === "T" ? WIN.dig : got === "C" ? DIG.coin : got === "H" || got === "O" ? DIG.find : 0;
    if (!n) return "";
    const sp = await winSparks(this.d.store, peer, u, n, this.d.now());
    return sp ? `+${sp} 🎇` : "искр на сегодня хватит";
  }
  private async digPay(u: number, got: string, k: number): Promise<string> {
    const { r } = await this.d.mutate(u, (p) => {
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
      switch (got) {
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
    return r;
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
        ...(top.length ? top.map((t, i) => `${i + 1}. ${tag(names, t.u)}: ${fmt(t.dmg)}`) : ["пока никого"]),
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
