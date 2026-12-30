// Автобой: герой сам сражается с обычными врагами выбранной земли, пока не выйдет число боёв или время.
// Запуск хранится в eltar.auto_battle_runs, шаги делает cron раз в минуту (?autobattle=1), первый шаг - сразу.
// Награда: 2/3 золота, опыта и камней (80% в день ручной победы над боссом земли), травы, руда, изредка зелье, трофеи сразу в золото, сундук за чистый поход.
// Не даёт: вещи, кристаллы, питомцев, игрушки, очки сезона и гильдии, достижения за победы. Задания дня - вполовину.

import { BALANCE, LOCATIONS, TRIAL } from "./content.ts";
import {
  autoBattle, GameError, guildBonus, locationById, minutesToAutoEnergy, Player, stats, autoEnergy, autoFights, autoTired,
} from "./engine.ts";
import { msk } from "./chat2.ts";
import { achLines, Ctx } from "./features.ts";
import type { AchDef } from "./meta.ts";
import { pool } from "./outbox.ts";
import { mskDay, questReward } from "./progress.ts";
import type { View } from "./bot.ts";
import { btn, Button, inline } from "./vk.ts";

export const AUTO = {
  daily: 10, // запусков в сутки (по Москве)
  maxFights: 300,
  counts: [10, 25, 50],
  minutes: [30, 60, 120, 180],
  countCapMin: 24 * 60, // запуск «по числу боёв» не живёт дольше суток
  timeCapFights: 18_000,
  lossStreak: 3, // поражений подряд - и герой возвращается
  thresholds: [0, 20, 30, 40, 50, 60, 70, 80],
  threshold: 40,
  askMs: 5 * 60_000,
  maxErrors: 5,
  /** за один заход расписания: сколько походов брать и сколько вести одновременно */
  batch: 40,
  atOnce: 6,
};

/** Надбавка к награде за время в походе. */
export const longBonus = (min: number): number => BALANCE.autoLong.steps.find((x) => min >= x.min)?.k ?? 0;
/** Доля ручной награды: основа (или за босса) и надбавка за время, но не выше потолка. */
export const autoShare = (boss: boolean, min: number): number =>
  Math.min(BALANCE.autoLong.cap, (boss ? BALANCE.autoRewardBoss : BALANCE.autoReward) * (1 + longBonus(min)));
/** Пауза до следующего боя: запас энергии ровно ложится на оставшееся время, но не чаще боя в минуту. */
export const pace = (leftMin: number, energy: number): number => Math.max(1, leftMin / Math.max(1, energy + leftMin / BALANCE.energyRegenMin));

const BOSS_PCT = `${Math.round(BALANCE.autoRewardBoss * 100)}%`;

type Mode = "count" | "time";

export interface AutoRun {
  player_id: number;
  loc_id: number;
  started_at: string;
  ends_at: string;
  next_at: string;
  status: "active" | "completed" | "stopped";
  stats: Partial<AutoStats>;
  reason: string | null;
  finished_at: string | null;
  fight_limit: number;
  limit_mode: Mode;
  /** сундук похода, выданный при завершении (в базе не хранится) */
  chest?: Chest;
}

export interface Chest { gold: number; herb: number; ore: number; stone: number }

interface AutoStats {
  fights: number;
  wins: number;
  losses: number;
  streak: number;
  potionsUsed: number;
  gold: number;
  goldLost: number;
  xp: number;
  stones: number;
  levels: number;
  herb: number;
  ore: number;
  potions: number;
  trophies: number;
  trophyGold: number;
  /** чего ждёт герой: энергии или здоровья */
  wait: "energy" | "hp" | null;
  err: number;
  ach: string[];
  /** последний враг */
  foe?: { e: string; n: string; ok: boolean };
}

const EMPTY: AutoStats = { fights: 0, wins: 0, losses: 0, streak: 0, potionsUsed: 0, gold: 0, goldLost: 0, xp: 0, stones: 0, levels: 0, herb: 0, ore: 0, potions: 0, trophies: 0, trophyGold: 0, wait: null, err: 0, ach: [] };
const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU").replace(/\u00a0/g, " ");

export function fightsWord(n: number): string {
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? "бой" : d >= 2 && d <= 4 && (h < 12 || h > 14) ? "боя" : "боёв";
}

function span(min: number): string {
  const m = Math.max(1, Math.round(min));
  const h = Math.floor(m / 60);
  return [h ? `${h} ч` : "", m % 60 ? `${m % 60} мин` : ""].filter(Boolean).join(" ");
}

function chestLines(c: Chest): string[] {
  return ["🧰 Сундук похода: ни одного поражения!", `• +${fmt(c.gold)} 🪙`, `• +${c.herb} 🌿`, `• +${c.ore} ⛏`, ...(c.stone ? [`• +${c.stone} 🔮 камень перемен`] : [])];
}

export const autoThreshold = (p: Player) => p.data.ab?.potionThresholdPct ?? AUTO.threshold;

export interface AutoCtx extends Ctx {
  /** изменение героя без участия игрока (шаг по расписанию) */
  mutateBg: Ctx["mutate"];
  send(peer: number, v: View): Promise<void>;
}

export class AutoModule {
  constructor(private c: AutoCtx) {}

  private run(u: number): Promise<AutoRun | null> {
    return this.c.store.autoBattleGet(u);
  }

  private async active(u: number): Promise<AutoRun | null> {
    const r = await this.run(u);
    return r?.status === "active" ? r : null;
  }

  /** Метка в данных героя: пока она стоит, ручной бой закрыт. База решает, метка только избавляет от лишних запросов. */
  private async mark(u: number, on: boolean): Promise<Player> {
    const { p } = await this.c.mutateBg(u, (p) => {
      const ab = { ...p.data.ab };
      delete ab.ask;
      delete ab.setup;
      if (on) ab.run = true;
      else delete ab.run;
      p.data.ab = ab;
    });
    return p;
  }

  /** Экран вместо ручного боя, если автобой идёт. null - играть можно. */
  async busy(p: Player, o?: number): Promise<View | null> {
    if (!p.data.ab?.run) return null;
    const r = await this.active(p.id);
    if (r) return { ...this.status(p, r, o), snack: "Идёт автобой: сначала остановите его" };
    await this.mark(p.id, false);
    return null;
  }

  // ---------------- экраны ----------------

  /** Вход: идёт автобой - его ход; начат бой - настройка для его земли; иначе выбор земли. */
  async open(p: Player, o?: number, page?: number): Promise<View> {
    const r = await this.active(p.id);
    if (r) return this.status(p, r, o);
    if (p.data.battle && !p.data.battle.tw) return this.setup(p, p.data.battle.loc, o);
    return this.lands(p, o, page);
  }

  lands(p: Player, o?: number, page?: number): View {
    const open = LOCATIONS.filter((l) => l.id !== TRIAL.id && p.level >= l.minLevel);
    const per = 3;
    const pages = Math.max(1, Math.ceil(open.length / per));
    const pg = page !== undefined && Number.isFinite(page) ? Math.max(0, Math.min(pages - 1, page)) : pages - 1;
    const end = open.length - (pages - 1 - pg) * per;
    const shown = open.slice(Math.max(0, end - per), end);
    const rows: Button[][] = shown.map((l) => [btn.cb(`${l.emoji} ${l.name}`, this.c.pl({ a: "abloc", l: l.id }, o), "primary")]);
    const nav: Button[] = [];
    if (pg > 0) nav.push(btn.cb("⬇ Слабее", this.c.pl({ a: "ab", pg: pg - 1 }, o)));
    if (pg < pages - 1) nav.push(btn.cb("⬆ Сильнее", this.c.pl({ a: "ab", pg: pg + 1 }, o)));
    if (nav.length) rows.push(nav);
    rows.push([btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o))]);
    return {
      text: [
        "🤖 Автобой", "",
        "Герой сам сражается с обычными врагами земли, даже когда вы не в сети.",
        "Боссы, башня и ручной бой ждут вас.", "",
        "Где сражаться?",
        ...shown.map((l) => `${l.emoji} ${l.name}: враги ${l.mobLevel[0]}-${l.mobLevel[1]} ур.`),
      ].join("\n"),
      kb: inline(rows),
    };
  }

  private bossToday(p: Player): boolean {
    return p.data.ab?.bd === mskDay(this.c.now());
  }

  /** Усталость: сколько автобоёв сегодня и какая доля награды. */
  private tired(p: Player, rules = false): string[] {
    const n = autoFights(p, mskDay(this.c.now())), k = autoTired(n), [low, mid] = BALANCE.autoTired;
    return [
      ...(rules ? [`Усталость: с ${mid.from + 1}-го автобоя за день половина награды, с ${low.from + 1}-го четверть. В полночь по Москве сбрасывается.`] : []),
      ...(k < 1 || rules ? [`😮‍💨 Автобоёв сегодня: ${n}${k < 1 ? `, награда ×${String(k).replace(".", ",")}` : ""}`] : []),
    ];
  }

  private check(p: Player, locId: number) {
    const loc = locationById(locId);
    if (loc.id === TRIAL.id || p.data.battle?.tw) throw new GameError("В башне автобоя нет: сначала завершите Испытание.");
    if (p.level < loc.minLevel) throw new GameError(`Эта земля открывается с ${loc.minLevel} уровня.`);
    if (p.data.battle?.mob.boss) throw new GameError("Босса бьют своими руками: завершите этот бой или отступите.");
    if (p.data.battle && p.data.battle.loc !== loc.id) throw new GameError("Сначала завершите начатый бой в другой земле.");
    return loc;
  }

  /** Один экран: условия и кнопки, каждая сразу запускает автобой. */
  async setup(p: Player, locId: number, o?: number): Promise<View> {
    const r = await this.active(p.id);
    if (r) return this.status(p, r, o);
    const loc = this.check(p, locId);
    if (p.data.ab?.ask) await this.c.mutate(p.id, (x) => { delete x.data.ab?.ask; }); // вернулись с «своего числа»
    const pots = p.data.potions.small + p.data.potions.big;
    const th = autoThreshold(p);
    const left = p.data.nl ? null : Math.max(0, AUTO.daily - await this.c.store.autoBattleUsed(p.id, this.c.now()));
    const text = [
      "🤖 Автобой",
      `${loc.emoji} ${loc.name}`,
      "",
      `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(stats(p).maxHp)}`,
      `⚡ Энергия${p.data.nl ? " автобоя" : ""}: ${autoEnergy(p, this.c.now())}/${BALANCE.energyMax}`,
      `🧪 Зелья: ${pots}, ${th ? `пить при здоровье до ${th}%` : "не пить"}`,
      ...(left === null ? [] : [`🎟 Запусков на сегодня: ${left} из ${AUTO.daily}`]),
      "",
      "🎁 Награда:",
      `• ${this.bossToday(p) ? `${BOSS_PCT} золота и опыта (👑 бонус за босса до полуночи)` : "2/3 золота и опыта"}, реже камни перемен`,
      ...(this.bossToday(p) ? [] : [`• победите босса земли сами: до полуночи будет ${BOSS_PCT}`]),
      `• за время: ${[...BALANCE.autoLong.steps].reverse().map((x) => `+${Math.round(x.k * 100)}% после ${span(x.min)}`).join(", ")}`,
      "• травы, руда, иногда зелье",
      "• трофеи: сразу продаются за золото",
      `• сундук похода: от ${BALANCE.autoChest.fights} боёв без поражений, до ${BALANCE.autoChest.daily} в день`,
      "Вещи, кристаллы, очки сезона и достижения за победы даёт только ручной бой.",
      "",
      `Бои идут по одному, не чаще раза в минуту. Если выбрать время, герой растянет силы до конца похода.`,
      `Один бой стоит ${BALANCE.fightEnergy} ⚡. Кончится энергия, герой подождёт: +1 каждые ${BALANCE.energyRegenMin} мин.`,
      ...this.tired(p, true),
      `После ${AUTO.lossStreak} поражений подряд герой вернётся сам.`,
      "",
      left === 0 ? "На сегодня запуски кончились, новые будут после полуночи по Москве." : "Сколько сражаться? Нажмите, и бой начнётся.",
    ].join("\n");
    const tail: Button[][] = [
      [btn.cb("◀ Другая земля", this.c.pl({ a: "abl" }, o))],
    ];
    const potB = btn.cb("🧪 Зелья", this.c.pl({ a: "abset", l: loc.id }, o));
    if (left === 0) return { text, kb: inline([[potB], ...tail]) };
    return {
      text,
      kb: inline([
        AUTO.counts.map((n) => btn.cb(`${n} боёв`, this.c.pl({ a: "abgo", l: loc.id, n }, o), "positive")),
        AUTO.minutes.map((t) => btn.cb(t < 60 ? `${t} м` : `${t / 60} ч`, this.c.pl({ a: "abgo", l: loc.id, t }, o), "primary")),
        [btn.cb("✏ Своё число", this.c.pl({ a: "abask", l: loc.id }, o)), potB],
        ...tail,
      ]),
    };
  }

  settings(p: Player, locId: number | undefined, o?: number): View {
    const th = autoThreshold(p);
    const l: Record<string, number> = locId ? { l: locId } : {};
    const key = (v: number) => btn.cb(v ? `${v}%` : "Нет", this.c.pl({ a: "abp", v, ...l }, o), v === th ? "positive" : "secondary");
    return {
      text: [
        "🧪 Зелья в автобое", "",
        th ? `Сейчас: пить, когда здоровья ${th}% или меньше.` : "Сейчас: не пить, беречь для ручных боёв.",
        "Зелье в бою занимает ход, за бой действует обычный лимит.",
        "Нет зелий - герой отдыхает между боями, пока не подлечится.",
      ].join("\n"),
      kb: inline([
        AUTO.thresholds.slice(0, 4).map(key), AUTO.thresholds.slice(4).map(key),
        [btn.cb("◀ Назад", this.c.pl(locId ? { a: "abloc", l: locId } : { a: "ab" }, o))],
      ]),
    };
  }

  async setThreshold(u: number, v: number, locId: number | undefined, o?: number): Promise<View> {
    if (!AUTO.thresholds.includes(v)) throw new GameError("Выберите порог кнопкой.");
    const { p } = await this.c.mutate(u, (p) => { p.data.ab = { ...p.data.ab, potionThresholdPct: v }; });
    return { ...this.settings(p, locId, o), snack: v ? `Зелье при ${v}% здоровья` : "Зелья не тратим" };
  }

  async ask(u: number, locId: number, o?: number): Promise<View> {
    await this.c.mutate(u, (p) => {
      this.check(p, locId);
      p.data.ab = { ...p.data.ab, ask: { l: locId, until: this.c.now() + AUTO.askMs } };
    });
    return {
      text: `✏ Напишите число боёв от 1 до ${AUTO.maxFights}, и автобой начнётся.`,
      kb: inline([[btn.cb("◀ Назад", this.c.pl({ a: "abloc", l: locId }, o))]]),
    };
  }

  /** Ответ на «своё число». Не число - значит, игрок передумал: сообщение идёт дальше как обычная команда. */
  async input(u: number, raw: string): Promise<View | null> {
    if (!/^\d{1,6}$/.test(raw)) return null;
    const p = await this.c.store.getPlayer(u);
    const ask = p?.data.ab?.ask;
    if (!ask || this.c.now() > ask.until) return null;
    const n = Number(raw);
    if (n < 1 || n > AUTO.maxFights) return { text: `Нужно число от 1 до ${AUTO.maxFights}.` };
    return this.start(u, ask.l, "count", n);
  }

  // ---------------- запуск, ход, остановка ----------------

  async start(u: number, locId: number, mode: Mode, value: number, o?: number): Promise<View> {
    if (mode === "count" && (!Number.isInteger(value) || value < 1 || value > AUTO.maxFights)) throw new GameError(`Число боёв: от 1 до ${AUTO.maxFights}.`);
    if (mode === "time" && !AUTO.minutes.includes(value)) throw new GameError("Выберите время кнопкой.");
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (me.banned) throw new GameError("Ваш герой заблокирован.");
    this.check(me, locId);
    const r = await this.c.store.autoBattleStart({
      player: u, loc: locId, mode, now: this.c.now(),
      minutes: mode === "time" ? value : AUTO.countCapMin,
      fights: mode === "count" ? value : AUTO.timeCapFights,
      daily: me.data.nl ? null : AUTO.daily,
    });
    if (r.quota) throw new GameError(`На сегодня запуски кончились: ${AUTO.daily} из ${AUTO.daily}. Новые после полуночи.`);
    if (!r.started) return { ...this.status(me, r, o), snack: "Автобой уже идёт" };
    await this.mark(u, true);
    // первый шаг сразу: ждать минуту до расписания незачем
    const [mine] = await this.c.store.autoBattleClaim(this.c.now(), 1, u);
    const done = mine ? await this.step(mine) : null;
    if (done) return { ...this.report(done, o), snack: "Автобой завершён" };
    const [p, now] = await Promise.all([this.c.store.getPlayer(u), this.run(u)]);
    return { ...this.status(p!, now ?? r, o), snack: "Автобой запущен" };
  }

  async stop(u: number, o?: number): Promise<View> {
    const done = await this.finish(u, "stopped", "Остановлен вами.");
    if (done) return { ...this.report(done, o), snack: "Автобой остановлен" };
    const last = await this.run(u);
    return last ? { ...this.report(last, o), snack: "Автобой уже завершён" } : { text: "Автобой не запущен.", kb: this.endKb(null, o) };
  }

  private async finish(u: number, status: "completed" | "stopped", reason: string): Promise<AutoRun | null> {
    const done = await this.c.store.autoBattleFinish(u, status, reason, this.c.now());
    if (!done) return null;
    await this.mark(u, false).catch((e) => console.error("autobattle mark", u, e));
    const chest = await this.chest(u, { ...EMPTY, ...done.stats }).catch((e) => (console.error("autobattle chest", u, e), null));
    return chest ? { ...done, chest } : done;
  }

  /** Сундук похода: достаточно боёв, ни одного поражения, не больше нормы за день. */
  private async chest(u: number, s: AutoStats): Promise<Chest | null> {
    const cfg = BALANCE.autoChest;
    if (s.fights < cfg.fights || s.losses) return null;
    const day = mskDay(this.c.now());
    const { r } = await this.c.mutateBg(u, (p) => {
      const n = p.data.ab?.ch?.d === day ? p.data.ab.ch.n : 0;
      if (n >= cfg.daily) return null;
      const mats = () => cfg.mats[0] + Math.floor(this.c.rng() * (cfg.mats[1] - cfg.mats[0] + 1));
      const c: Chest = { gold: questReward(p.level).gold, herb: mats(), ore: mats(), stone: this.c.rng() < cfg.stone ? 1 : 0 };
      p.gold += c.gold;
      p.data.mats.herb += c.herb;
      p.data.mats.ore += c.ore;
      if (c.stone) p.data.mats.stone = (p.data.mats.stone ?? 0) + c.stone;
      p.data.ab = { ...p.data.ab, ch: { d: day, n: n + 1 } };
      return c;
    });
    return r;
  }

  /** Минут в походе. */
  private gone(r: AutoRun): number {
    return (new Date(r.finished_at ?? this.c.now()).getTime() - new Date(r.started_at).getTime()) / 60_000;
  }
  private limitReason(r: AutoRun, fights: number): string | null {
    if (r.limit_mode === "count" && fights >= r.fight_limit) return "Все бои проведены.";
    if (new Date(r.ends_at).getTime() <= this.c.now()) return r.limit_mode === "time" ? "Время вышло." : "Прошли сутки, герой вернулся отдохнуть.";
    return fights >= r.fight_limit ? "Герой устал и вернулся." : null;
  }

  /** Один шаг запуска. Возвращает строку, если на нём автобой закончился. */
  private async step(r: AutoRun): Promise<AutoRun | null> {
    const id = Number(r.player_id);
    const s: AutoStats = { ...EMPTY, ...r.stats };
    let reason = this.limitReason(r, s.fights);
    if (reason) return this.finish(id, "completed", reason);
    let next = this.c.now() + 50_000; // чуть меньше минуты, чтобы не пропускать запуск расписания
    try {
      const { p, r: x, ach } = await this.c.mutateBg(id, (p) =>
        autoBattle(p, {
          locId: Number(r.loc_id), potionThresholdPct: autoThreshold(p), streak: s.streak, maxStreak: AUTO.lossStreak,
          maxBattles: 1, // по одному: время похода должно что-то значить
          now: this.c.now(), day: mskDay(this.c.now()),
          reward: autoShare(this.bossToday(p), this.gone(r)),
        }, this.c.rng, guildBonus(p.guild_level)));
      s.fights += x.fights;
      s.wins += x.wins;
      s.losses += x.losses;
      s.streak = x.streak;
      s.potionsUsed += x.potionsUsed;
      s.gold += x.gold;
      s.goldLost += x.goldLost;
      s.xp += x.xp;
      s.stones += x.stones;
      s.levels += x.levels;
      for (const k of ["herb", "ore", "potions", "trophies", "trophyGold"] as const) s[k] += x[k];
      s.wait = x.wait;
      if (x.foe) s.foe = x.foe;
      s.err = 0;
      s.ach = [...s.ach, ...achLines(ach as AchDef[]).filter(Boolean)].slice(-12);
      if (r.limit_mode === "time" && !x.wait) next = Math.max(next, this.c.now() + pace((new Date(r.ends_at).getTime() - this.c.now()) / 60_000, autoEnergy(p, this.c.now())) * 60_000 - 30_000); // расписание идёт по минутам: округляем до ближайшей
      if (x.wait === "energy") next = Math.max(next, this.c.now() + minutesToAutoEnergy(p, this.c.now()) * 60_000);
      reason = x.halt ?? this.limitReason(r, s.fights);
    } catch (e) {
      if (!(e instanceof GameError)) await this.c.store.logError("autobattle", `player ${id}: ${String((e as Error)?.stack ?? e)}`).catch(() => {});
      s.err++;
      if (s.err >= AUTO.maxErrors) reason = "Автобой прервался. Запустите его ещё раз.";
    }
    // время вышло раньше следующего шага - прийти ровно к концу
    next = Math.min(next, new Date(r.ends_at).getTime());
    await this.c.store.autoBattleSave(id, s as unknown as Record<string, unknown>, new Date(next).toISOString());
    return reason ? this.finish(id, "completed", reason) : null;
  }

  /** Расписание: шаг для всех, кому пора. */
  async sweep(): Promise<string> {
    let ended = 0, errors = 0, steps = 0;
    const one = async (r: AutoRun) => {
      steps++;
      try {
        const done = await this.step(r);
        if (!done) return;
        ended++;
        await this.c.send(Number(r.player_id), this.report(done)).catch((e) => console.error("autobattle report", r.player_id, e));
      } catch (e) {
        errors++;
        console.error("autobattle", r.player_id, e);
      }
    };
    // берём частями, пока есть время: каждому герою хватает одного шага в минуту
    for (const end = Date.now() + 40_000; Date.now() < end;) {
      const runs = await this.c.store.autoBattleClaim(this.c.now(), AUTO.batch);
      await pool(runs, AUTO.atOnce, one);
      if (runs.length < AUTO.batch) break;
    }
    return `автобой: шагов ${steps}, завершено ${ended}, ошибок ${errors}`;
  }

  // ---------------- ход и итоги ----------------

  private loot(s: AutoStats): string[] {
    return [
      `✨ Опыт: +${fmt(s.xp)}`,
      `🪙 Золото: +${fmt(s.gold)}`,
      ...(s.stones ? [`🔮 Камни перемен: +${fmt(s.stones)}`] : []),
      ...(s.trophies ? [`🎒 Трофеи: ${fmt(s.trophies)}, проданы за ${fmt(s.trophyGold)} 🪙`] : []),
      ...(s.herb ? [`🌿 Травы: +${fmt(s.herb)}`] : []),
      ...(s.ore ? [`⛏ Руда: +${fmt(s.ore)}`] : []),
      ...(s.potions ? [`🧪 Найдено зелий: ${fmt(s.potions)}`] : []),
      ...(s.levels ? [`🎉 Новых уровней: ${s.levels}`] : []),
      ...(s.goldLost ? [`💸 Потеряно при поражениях: ${fmt(s.goldLost)} 🪙`] : []),
      ...(s.potionsUsed ? [`🧪 Выпито зелий: ${fmt(s.potionsUsed)}`] : []),
    ];
  }

  status(p: Player, r: AutoRun, o?: number): View {
    const s: AutoStats = { ...EMPTY, ...r.stats };
    const loc = locationById(Number(r.loc_id));
    const leftMin = (new Date(r.ends_at).getTime() - this.c.now()) / 60_000;
    const state = s.wait === "energy"
      ? `💤 Ждёт энергию: следующий бой примерно через ${span(Math.max(1, minutesToAutoEnergy(p, this.c.now())))}`
      : s.wait === "hp" ? "💤 Отдыхает и лечится перед следующим боем" : `⚔ Сражается, следующий бой примерно через ${span(Math.max(1, (new Date(r.next_at).getTime() - this.c.now()) / 60_000))}`;
    const more = longBonus(this.gone(r)), step = [...BALANCE.autoLong.steps].reverse().find((x) => x.min > this.gone(r) && (r.limit_mode === "count" || x.min < this.gone(r) + leftMin));
    return {
      text: [
        "🤖 Автобой идёт",
        `${loc.emoji} ${loc.name}`,
        state,
        ...(s.foe ? [`${s.foe.e} Последний враг: ${s.foe.n}, ${s.foe.ok ? "победа" : "поражение"}`] : []),
        ...(more ? [`⏳ Надбавка за время: +${Math.round(more * 100)}%`] : []),
        ...(step ? [`⏳ Через ${span(step.min - this.gone(r))} надбавка станет +${Math.round(step.k * 100)}%`] : []),
        ...(this.bossToday(p) ? [`👑 Бонус за босса: ${BOSS_PCT} награды до полуночи`] : []),
        "",
        r.limit_mode === "count" ? `⚔ Бои: ${fmt(s.fights)} из ${fmt(r.fight_limit)}` : `⏱ Осталось: ${span(leftMin)} (до ${msk(r.ends_at)} МСК)`,
        ...(r.limit_mode === "count" ? [] : [`⚔ Бои: ${fmt(s.fights)}`]),
        `🏆 Победы: ${fmt(s.wins)}`,
        ...(s.losses ? [`☠ Поражения: ${fmt(s.losses)}`] : []),
        "",
        ...this.loot(s),
        "",
        `❤ Здоровье: ${fmt(p.data.hp)}/${fmt(stats(p).maxHp)}`,
        `⚡ Энергия${p.data.nl ? " автобоя" : ""}: ${autoEnergy(p, this.c.now())}/${BALANCE.energyMax}`,
        ...this.tired(p),
        "",
        "Можно закрыть чат: итоги придут сообщением.",
      ].join("\n"),
      kb: inline([
        [btn.cb("🔄 Обновить", this.c.pl({ a: "ab" }, o)), btn.cb("⏹ Стоп", this.c.pl({ a: "abstop" }, o), "negative")],
        [btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))],
      ]),
      photo: this.c.attachment(`loc_${loc.id}`),
    };
  }

  private endKb(r: AutoRun | null, o?: number) {
    const again: Record<string, number> | null = r && r.limit_mode === "count" ? { n: r.fight_limit } : r
      ? { t: Math.round((new Date(r.ends_at).getTime() - new Date(r.started_at).getTime()) / 60_000) } : null;
    return inline([
      ...(r && again ? [[btn.cb("🔁 Ещё раз", this.c.pl({ a: "abgo", l: Number(r.loc_id), ...again }, o), "positive")]] : []),
      [btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o)), btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o))],
    ]);
  }

  report(r: AutoRun, o?: number): View {
    const s: AutoStats = { ...EMPTY, ...r.stats };
    const loc = locationById(Number(r.loc_id));
    const min = (new Date(r.finished_at ?? this.c.now()).getTime() - new Date(r.started_at).getTime()) / 60_000;
    return {
      text: [
        "📜 Автобой завершён",
        `${loc.emoji} ${loc.name}`,
        r.reason ?? "",
        "",
        `⏱ Длился: ${min < 1 ? "меньше минуты" : span(min)}`,
        ...(longBonus(min) ? [`⏳ Надбавка за время дошла до +${Math.round(longBonus(min) * 100)}%`] : []),
        `⚔ Бои: ${fmt(s.fights)}`,
        `🏆 Победы: ${fmt(s.wins)}`,
        ...(s.losses ? [`☠ Поражения: ${fmt(s.losses)}`] : []),
        "",
        ...this.loot(s),
        ...(r.chest ? ["", ...chestLines(r.chest)] : []),
        ...(s.ach.length ? ["", ...s.ach] : []),
      ].join("\n"),
      kb: this.endKb(r, o),
    };
  }
}
