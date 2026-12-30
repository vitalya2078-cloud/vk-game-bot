// Раздел «Мир»: лабиринт дня, выбор недели, отряд, головы, вести, битва сообществ, вызов по ссылке, награды группы.

import { CLASSES } from "./content.ts";
import { DARE, dareHit, dareNew, dareOver, DareState, dareSum, dareTip, MOVES } from "./dare.ts";
import { CLUB_FROM, isOpen } from "./levels.ts";
import { duelSim, free, GameError, Player } from "./engine.ts";
import { weekId } from "./event.ts";
import type { Ctx } from "./features.ts";
import { plural } from "./foes.ts";
import { HD, headDay } from "./heads.ts";
import { FROM, letterOf, mailClaim, mailDone, mailNew, mailReady, mailTake, ML } from "./letters.ts";
import { span } from "./life.ts";
import { mazeGo, mazeMap, mazeNow, mazeOf, mazeRisk, mazeStart, MZ } from "./maze.ts";
import { GOLD_SEND } from "./meta2.ts";
import { sendTo } from "./outbox.ts";
import { mskDay, mskHour, questReward } from "./progress.ts";
import { MERC_IDS, MercId, MERCS, PAIRS, pairsOf, SQ, squadSize } from "./squad.ts";
import { CV, cvRange } from "./trakt.ts";
import { bar, btn, Button, fmt, inline, Payload } from "./vk.ts";
import { dilemmaOf, DILEMMAS, WorldState, worldOutcome } from "./worldvote.ts";
import type { View } from "./bot.ts";

const H = 3_600_000, DAY = 24 * H, MSK = 3 * H;
export const MIR_WORDS: Record<string, string> = {
  "судьба": "wv", "судьба мира": "wv", "выбор": "wv", "голосование": "wv", "лабиринт": "mz", "отряд": "sq", "наемники": "sq", "наемник": "sq",
  "головы": "hd", "охотники": "hd", "молва": "mo", "слухи": "mo", "странники": "mo", "вести": "ml", "весть": "ml", "письма": "ml", "голова": "hd", "битва групп": "cu", "битва сообществ": "cu", "сообщество": "cu",
  "вызов": "vz", "бросить вызов": "vz", "группа": "ga", "активность": "ga", "мир": "cat:mir", "мир эльтара": "cat:mir",
};
/** Битва сообществ: боёв в день, очки за победу и участие, сколько лучших бойцов идут в счёт, боёв для награды. */
export const CU = { level: CLUB_FROM, perDay: 3, win: 3, loss: 1, best: 20, need: 3, gold: [3, 2, 1.5], rest: 0.75, gems: [5, 3, 2] };
/** Активность в группе: сколько в день и какая доля задания дня. */
export const GA = { c: 3, p: 2, talk: 0.12, poll: 0.15, len: 5 };
/** События ВК, за которые платим. */
export const GROUP_EVENTS = ["wall_reply_new", "poll_vote_new"] as const;
const WV = { level: 2, gold: 0.3 };
const MEDAL = ["🥇", "🥈", "🥉"];
const WHY = ["", "🐫 обидел купцов", "🏟 слишком знаменит"];

/** До утра понедельника по Москве. */
export const weekLeft = (now: number): number => {
  const t = now + MSK, wd = (new Date(t).getUTCDay() + 6) % 7;
  return (Math.floor(t / DAY) + 7 - wd) * DAY - t;
};
const days = (ms: number) => (ms >= DAY ? `${Math.floor(ms / DAY)} ${plural(Math.floor(ms / DAY), "день", "дня", "дней")}` : span(ms));
export const voteOpen = (p: Player, now: number): boolean => p.level >= WV.level && p.data.wvD !== weekId(now);
export const squadPrice = (level: number): number => Math.round(questReward(level).gold * SQ.price);
export const cuLeft = (p: Player, now: number): number => (free(p) ? CU.perDay : CU.perDay - (p.data.cu?.d === mskDay(now) ? p.data.cu.n ?? 0 : 0));
/** Ждёт ли награда за прошлую битву сообществ. */
export const cuPrize = (p: Player, now: number): boolean => !!p.data.cu?.w && p.data.cu.w < weekId(now);
const vzLeft = (p: Player, now: number) => (free(p) ? DARE.perDay : DARE.perDay - (p.data.vz?.d === mskDay(now) ? p.data.vz.n : 0));
const vzNow = (p: Player, now: number) => {
  const w = weekId(now), d = mskDay(now), v = p.data.vz;
  const x = v?.w === w ? v : { w, b: 0, d, n: 0, f: 0 };
  return (p.data.vz = x.d === d ? x : { ...x, d, n: 0, f: 0 });
};
/** Ссылка на чужое сообщество: vk.com/club1, vk.com/имя, @имя, просто номер. */
export function clubArg(s: string): string | null {
  const m = s.trim().match(/^(?:https?:\/\/)?(?:m\.)?(?:vk\.(?:com|ru|me)\/)?@?([A-Za-z0-9_.]{2,50})\/?$/) ?? s.match(/^\[(?:club|public)(\d+)\|/);
  if (!m) return null;
  return m[1].match(/^(?:club|public|event)(\d+)$/)?.[1] ?? m[1];
}

/** bg - действие не самого игрока: ему платят или его ищут. */
export type MirCtx = Omit<Ctx, "mutate"> & { mutate<R>(id: number, fn: (p: Player) => R, bg?: boolean): Promise<{ p: Player; r: R }> };

export class Mir {
  constructor(private c: MirCtx) {}
  private b(l: string, a: Payload, o?: number, color?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, this.c.pl(a, o), color);
  }
  private async tell(ids: number[], text: string): Promise<void> {
    const l = await Promise.all(ids.map((id) => this.c.store.getPlayer(id)));
    const to = l.filter((p) => p && !p.data.noN && !p.data.nb && !p.banned).map((p) => p!.id);
    if (to.length) await sendTo(this.c.vk, this.c.store, to, text).catch((e) => console.error("mir tell", (e as Error).message));
  }

  // ---------------- что происходит в мире ----------------

  private world: { w: number; t: number; x: WorldState | null } | null = null;
  /** Итог прошлой недели: действует до понедельника. База не ответила - живём по последнему известному. */
  async fate(): Promise<WorldState | null> {
    const now = this.c.now(), w = weekId(now);
    if (this.world?.w === w && Math.abs(now - this.world.t) < H) return this.world.x;
    try {
      const v = await this.c.store.wvView(w - 1, 0);
      this.world = { w, t: now, x: worldOutcome(w - 1, v.a, v.b) };
      return this.world.x;
    } catch (e) {
      console.error("world", (e as Error).message);
      return this.world?.x ?? null;
    }
  }
  /** Герой живёт в том же мире, что и все. */
  static sync(p: Player, x: WorldState | null): void {
    if (x) p.data.wv = x;
    else delete p.data.wv;
  }

  /** Что было, пока героя не видели: пара строк для письма вернувшемуся. */
  async news(): Promise<string[]> {
    const now = this.c.now(), x = await this.fate(), out: string[] = [];
    if (x) out.push(`${DILEMMAS[x.i].e} ${DILEMMAS[x.i].o[x.o].now}`);
    const s = await this.c.store.sgView(weekId(now), 0).catch(() => null);
    if (s?.owner) out.push(`🏰 Над замком флаг гильдии «${s.owner.name}».`);
    out.push(`${DILEMMAS[dilemmaOf(weekId(now))].e} Сейчас все спорят, что делать: ${DILEMMAS[dilemmaOf(weekId(now))].n.toLowerCase()}.`);
    return out;
  }

  // ---------------- раздел ----------------

  async menu(p: Player, o?: number): Promise<View> {
    const now = this.c.now(), x = await this.fate(), z = mazeNow(p, now);
    const k = (open: boolean) => (open ? "positive" : "primary") as "positive" | "primary";
    const all: [string, Button][] = [
      ["mz", this.b("🌀 Лабиринт", { a: "mz" }, o, k(!z?.e))], ["wv", this.b("⚖ Судьба", { a: "wv" }, o, k(voteOpen(p, now)))],
      ["sq", this.b("⚔ Отряд", { a: "sq" }, o)], ["hd", this.b("🎯 Головы", { a: "hd" }, o)],
      ["ml", this.b("📨 Вести", { a: "ml" }, o, mailReady(p) || mailNew(p) ? "positive" : "secondary")], ["cu", this.b("🚩 Битва групп", { a: "cu" }, o, cuPrize(p, now) ? "positive" : "secondary")],
      ["vz", this.b("🐉 Вызов", { a: "vz" }, o)], ["bd", this.b("🏗 Стройка", { a: "bd" }, o)], ["trk", this.b("🛤 Тракт", { a: "trk" }, o)],
    ];
    const list = all.filter(([k]) => isOpen(p, k) || (k === "cu" && p.data.cu?.c)).map((q) => q[1]), rows: Button[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
    return {
      text: [
        "🌍 Мир", "", ...(x ? [`${DILEMMAS[x.i].e} ${DILEMMAS[x.i].o[x.o].now}`] : ["Мир затаил дыхание. Что будет дальше, решать героям."]), "",
        ...(isOpen(p, "mz") ? [z?.e ? `🌀 Лабиринт пройден: ${z.s}` : "🌀 Лабиринт ждёт: один заход в день"] : []),
        ...(isOpen(p, "wv") ? [voteOpen(p, now) ? "⚖ Ваш голос ещё не отдан" : "⚖ Ваш голос учтён"] : []),
        ...(p.data.sq ? [`⚔ Отряд с вами ещё ${span(p.data.sq.u - now)}`] : []),
        ...(mailNew(p) ? ["📨 Пришло письмо"] : mailReady(p) ? ["📨 Поручение выполнено"] : []),
      ].join("\n"),
      kb: inline(rows),
    };
  }

  // ---------------- выбор недели ----------------

  private async vote(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), w = weekId(now), x = await this.fate(), d = DILEMMAS[dilemmaOf(w)], v = await this.c.store.wvView(w, p.id);
    const sum = v.a + v.b, pct = (n: number) => (sum ? Math.round(n / sum * 100) : 0);
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
        "⚖ Судьба мира", "",
        ...(x ? ["Прошлый выбор:", `${DILEMMAS[x.i].e} ${DILEMMAS[x.i].o[x.o].now}`, "", ...DILEMMAS[x.i].o[x.o].does.map((l) => `• ${l}`), "", "━━━━━━━━━━━━"] : []),
        `${d.e} ${d.n}`, "", d.text, "",
        ...d.o.flatMap((q, i) => [
          `${q.b}${v.my === i ? " ✅" : ""}`, `      ${q.t}`, ...q.does.map((l) => `      • ${l}`),
          ...(v.my !== null ? [`      ${bar(i ? v.b : v.a, Math.max(1, sum))} ${pct(i ? v.b : v.a)}%`] : []), "",
        ]),
        v.my === null ? "Голос один, передумать нельзя." : `Проголосовали: ${fmt(sum)}`, `⏳ Решение вступит в силу через ${days(weekLeft(now))}`,
      ].join("\n"),
      kb: inline(v.my === null ? [[this.b(d.o[0].b, { a: "wvV", x: 0, w }, o, "primary")], [this.b(d.o[1].b, { a: "wvV", x: 1, w }, o, "primary")]] : []),
    };
  }
  private async cast(u: number, x: number, w: number, o?: number): Promise<View> {
    const now = this.c.now(), me = (await this.c.store.getPlayer(u))!;
    if (me.level < WV.level) throw new GameError(`Голосовать можно со ${WV.level} уровня.`);
    if (w !== weekId(now) || (x !== 0 && x !== 1)) throw new GameError("Это голосование уже закончилось.");
    const ok = await this.c.store.wvCast(w, u, x);
    const { p, r } = await this.c.mutate(u, (q) => {
      q.data.wvD = w;
      const g = ok ? Math.round(questReward(q.level).gold * WV.gold) : 0;
      q.gold += g;
      return g;
    });
    return { ...(await this.vote(p, o, ok ? ["Летописец записал ваш голос.", `+${fmt(r)} 🪙 за неравнодушие`] : [])), snack: ok ? "Голос учтён" : "Вы уже голосовали" };
  }

  // ---------------- лабиринт ----------------

  private async maze(p: Player, o?: number, say = "", end?: { gold: number; xp: number; levelUps: number }): Promise<View> {
    const now = this.c.now(), z = mazeNow(p, now);
    if (!z) {
      return {
        text: [
          "🌀 Лабиринт", "", "Под старым городом каждую ночь сдвигаются стены. Утром карта новая, и у всех героев она одна.", "",
          `🔥 Факел: шагов на ${mazeOf(mskDay(now)).torch}`, `🎁 сундук: +${MZ.chest}`, `👹 страж: +${MZ.kill}, но сгорит ${MZ.beast} шага`, `🔑 ключ откроет сокровищницу: +${MZ.vault}`,
          `🕳 ловушка: сгорит ${MZ.trap} шага`, `🚪 выход: +${MZ.exit} и остаток факела`, "", "Факел погас в пути - половина добычи пропала.", "", "Один заход в день.",
        ].join("\n"),
        kb: inline([[this.b("🔥 Спуститься", { a: "mzS" }, o, "positive")]]),
      };
    }
    if (z.e) {
      const t = await this.c.store.mzTop(z.d, p.id, 5);
      return {
        text: [
          ...(say ? [say, ""] : []), z.e === "out" ? "🌀 Лабиринт пройден" : "🌀 Лабиринт оказался сильнее", "", ...mazeMap(z, true), "",
          `💰 Ваша добыча: ${z.s}`, ...(end ? [`      +${fmt(end.gold)} 🪙`, `      +${fmt(end.xp)} ✨`, ...(end.levelUps ? [`🎉 Новый уровень: ${p.level}!`] : [])] : []), "",
          "🏆 Лучшие сегодня:", ...t.top.map((x, i) => `${MEDAL[i] ?? `${i + 1}.`} ${x.name}: ${x.s}${x.id === p.id ? " ← вы" : ""}`),
          ...(t.rank > 5 ? [`      ваше место: ${t.rank} из ${t.total}`] : []), "", "Завтра стены сдвинутся снова.",
        ].join("\n"),
        kb: inline([]),
      };
    }
    const m = mazeOf(z.d), risk = mazeRisk(z);
    // все четыре стороны всегда на своих местах: где стена, там серая кнопка с кирпичом
    const go = (e: string, l: string, d: number): Button => {
      const open = m.open[z.r].includes(d);
      return this.b(`${open ? e : "🧱"} ${l}`, { a: "mzM", x: d, n: z.n }, o, open ? "primary" : "secondary");
    };
    return {
      text: [
        "🌀 Лабиринт", "", ...mazeMap(z), "", "⬜ проход   🧱 стена   ⬛ темнота", "", ...(say ? [say, ""] : []), `🔥 Факел: ${z.t} ${plural(z.t, "шаг", "шага", "шагов")}`, `💰 Добыча: ${z.s}`, ...(z.k ? ["🔑 Ключ у вас"] : []),
        ...(risk ? ["", "🌬 Тянет сквозняком: на соседней клетке ловушка."] : []),
      ].join("\n"),
      kb: inline([[go("⬆", "Вверх", 0)], [go("⬅", "Влево", 3), go("➡", "Вправо", 1)], [go("⬇", "Вниз", 2)]]),
    };
  }

  // ---------------- отряд ----------------

  private squad(p: Player, o?: number, pre: string[] = []): View {
    const now = this.c.now(), q = p.data.sq, size = squadSize(p.level), price = squadPrice(p.level), full = (q?.l.length ?? 0) >= size;
    const rest = MERC_IDS.filter((id) => !q?.l.includes(id)), rows: Button[][] = [];
    if (!full) for (let i = 0; i < rest.length; i += 2) rows.push(rest.slice(i, i + 2).map((id) => this.b(`${MERCS[id].e} ${MERCS[id].n}`, { a: "sqH", k: id }, o, "primary")));
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "⚔ Отряд", "",
        ...(q ? [`С вами ещё ${span(q.u - now)}:`, ...q.l.map((id) => `${MERCS[id].e} ${MERCS[id].n}, ${MERCS[id].t}`), ...pairsOf(q.l).map((x) => `✨ ${x.n}: ${x.does}`), ""] : ["Одному в поле просторно, но невесело. У костра сидят те, кто пойдёт с вами за плату.", ""]),
        ...(full ? ["Отряд полон."] : [`Плата: ${fmt(price)} 🪙 за сутки, каждому`, `Мест: ${size - (q?.l.length ?? 0)}`, "", ...rest.flatMap((id) => [`${MERCS[id].e} ${MERCS[id].n}, ${MERCS[id].t}`, `      ${MERCS[id].does}`])]), "",
        ...(full ? ["Новый отряд можно собрать, когда этот уйдёт."] : ["Вместе сильнее:", ...PAIRS.map((x) => `${MERCS[x.a].e}${MERCS[x.b].e} ${x.n}`)]), "",
        "Помогают в боях, на охоте и против боссов. В башне и автобое герой один.",
      ].join("\n"),
      kb: inline(rows),
    };
  }
  private async hire(u: number, id: MercId, o?: number): Promise<View> {
    if (!Object.hasOwn(MERCS, id)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const now = this.c.now();
    const { p } = await this.c.mutate(u, (q) => {
      if (q.level < SQ.level) throw new GameError(`Наёмники идут за героями с ${SQ.level} уровня.`);
      const s = q.data.sq, price = squadPrice(q.level);
      if (s?.l.includes(id)) throw new GameError("Этот спутник уже с вами.");
      if ((s?.l.length ?? 0) >= squadSize(q.level)) throw new GameError("В отряде больше нет места.");
      if (q.gold < price) throw new GameError(`Нужно ${fmt(price)} 🪙.`);
      q.gold -= price;
      // уходят все вместе: срок считается от первого найма, доплата за позднего меньше не становится
      q.data.sq = { l: [...(s?.l ?? []), id], u: s?.u ?? now + SQ.hours * H };
    });
    const m = MERCS[id], pr = pairsOf(p.data.sq!.l).filter((x) => x.a === id || x.b === id);
    return { ...this.squad(p, o, [`${m.e} ${m.n}: ${m.hi}`, ...pr.map((x) => `✨ ${x.n}: ${x.does}`)]), snack: `${m.n} в отряде` };
  }

  // ---------------- головы ----------------

  private async heads(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), [lo, hi] = cvRange(p.level), [list, me] = await Promise.all([this.c.store.bnList(p.id, lo, hi, 4), this.c.store.bnGet(p.id)]);
    const h = p.data.hd?.d === mskDay(now) ? p.data.hd : { n: 0 }, left = free(p) ? HD.perDay : HD.perDay - h.n;
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "🎯 Головы", "",
        ...(me ? [`❗ За вашу голову дают ${fmt(me.gold)} 🪙`, "Отобьётесь от охотника - получите плату за отпор.", ""] : []),
        ...(list.length ? ["На доске:", ...list.flatMap((x) => [`${CLASSES[x.cls].emoji} ${x.name}, ${x.level} уровень`, `      💰 ${fmt(x.gold)} 🪙`, ...(WHY[x.why] ? [`      ${WHY[x.why]}`] : [])])] : ["Доска пуста. Все ведут себя прилично, и это подозрительно."]), "",
        `Охот на сегодня: ${left}`, "", "Назначить награду:", "«голова 12 5000»", "      12 - ID игрока, 5000 - золото", "", `С награды гильдия берёт ${HD.fee * 100}%. Тот, за кем охотятся, своего золота не теряет.`,
      ].join("\n"),
      kb: inline(left > 0 ? list.map((x) => [this.b(`🎯 ${x.name.slice(0, 16)}: ${fmt(x.gold)}`, { a: "hdG", t: x.target }, o, "negative")]) : []),
    };
  }
  private async hunt(u: number, t: number, o?: number): Promise<View> {
    const now = this.c.now(), [me, foe, bn] = await Promise.all([this.c.store.getPlayer(u), this.c.store.getPlayer(t), this.c.store.bnGet(t)]);
    if (!me || !foe || !bn || foe.banned || t === u) throw new GameError("Эту награду уже забрали.");
    const [lo, hi] = cvRange(me.level);
    if (foe.level < lo || foe.level > hi) throw new GameError("Этот противник вам не ровня.");
    const { p, r } = await this.c.mutate(u, (q) => {
      if (q.level < HD.level) throw new GameError(`Доска открыта с ${HD.level} уровня.`);
      if (q.data.battle) throw new GameError("Сначала закончите бой.");
      const h = headDay(q, now);
      if (!free(q) && h.n >= HD.perDay) throw new GameError("На сегодня следы остыли.");
      h.n++;
      return duelSim(q, foe, this.c.rng);
    });
    const win = r.winner === 0, log = r.log.length > 5 ? [...r.log.slice(0, 2), "…", ...r.log.slice(-2)] : r.log;
    let gold = 0;
    if (win) {
      try {
        gold = await this.c.store.bnClaim(u, t, HD.fee, now, HD.calm);
      } catch (e) {
        await this.c.mutate(u, (q) => { headDay(q, now).n--; });
        throw e;
      }
      await this.tell([t], `🎯 Вас выследили: ${p.name} забирает награду, ${fmt(gold)} 🪙.\nВаше золото цело, и сутки за вами никто не придёт.`);
    } else {
      const pay = await this.c.mutate(t, (q) => {
        const h = headDay(q, now);
        if (h.w >= HD.repels) return 0;
        h.w++;
        const g = Math.round(questReward(q.level).gold * HD.repel);
        q.gold += g;
        return g;
      }, true).then((x) => x.r).catch(() => 0);
      if (pay) await this.tell([t], `🛡 Охотник за головами ушёл ни с чем: ${p.name}.\nПлата за отпор: +${fmt(pay)} 🪙`);
    }
    const again = (await this.c.store.getPlayer(u))!;
    return { ...(await this.heads(again, o, [`🎯 Охота: ${p.name} против ${foe.name}`, "", ...log, "", win ? `💰 Награда ваша: +${fmt(gold)} 🪙` : "💢 Добыча оказалась зубастой. Награда ещё на доске."])), snack: win ? "Награда ваша!" : "Не вышло…" };
  }
  /** «голова 12 5000»: золото снимаем сразу; не приняли - возвращаем. */
  async headSet(u: number, t: number, n: number): Promise<View> {
    const now = this.c.now(), foe = await this.c.store.getPlayer(t);
    if (t === u) throw new GameError("За свою голову награду не назначают. Хотя смело.");
    if (!foe || foe.banned) throw new GameError("Такого героя нет.");
    if (foe.level < HD.level) throw new GameError(`За новичков награду не дают: нужен ${HD.level} уровень.`);
    if (!Number.isInteger(n) || n < HD.min) throw new GameError(`Меньше ${HD.min} 🪙 охотники не встанут с лавки.`);
    await this.c.mutate(u, (q) => {
      if (q.level < HD.level) throw new GameError(`Доска открыта с ${HD.level} уровня.`);
      const h = headDay(q, now), cap = free(q) ? Infinity : q.level * GOLD_SEND.perLevel;
      if (h.s + n > cap) throw new GameError(`Сегодня можно обещать ещё ${fmt(Math.max(0, cap - h.s))} 🪙.`);
      if (q.gold < n) throw new GameError("Не хватает золота.");
      q.gold -= n;
      h.s += n;
    });
    let b: { gold: number };
    try {
      b = await this.c.store.bnAdd(t, n, 0, now);
    } catch (e) {
      await this.c.mutate(u, (q) => {
        q.gold += n;
        headDay(q, now).s -= n;
      });
      throw e;
    }
    await this.tell([t], `🎯 За вашу голову назначили награду: ${fmt(b.gold)} 🪙.\nКто именно, доска молчит. Проверьте снаряжение: «головы».`);
    return { text: `🎯 Листок на доске\n\n${CLASSES[foe.cls].emoji} ${foe.name}\n💰 Награда: ${fmt(b.gold)} 🪙\n\nВаше имя никто не узнает.`, kb: inline([[this.b("🎯 Доска", { a: "hd" }, undefined, "primary")]]) };
  }

  // ---------------- вести ----------------

  private mail(p: Player, o?: number, pre: string[] = []): View {
    const l = letterOf(p), now = this.c.now();
    if (!l) {
      const t = p.data.ml?.t ?? now;
      return { text: [...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "📨 Вести", "", "Новых писем нет.", t > now ? `Почтальон обещал быть через ${span(t - now)}.` : "Почтальон уже в пути."].join("\n"), kb: inline([[this.b("📯 Молва", { a: "mo" }, o)]]) };
    }
    const f = FROM[l.w], n = mailDone(p), ready = mailReady(p), on = !!p.data.ml!.ok, q = questReward(p.level);
    return {
      text: [
        `📨 ${f.e} ${f.n}, ${f.t}`, "", l.text(p), "", "━━━━━━━━━━━━", `📌 ${l.t}: ${on ? `${n} из ${l.k}` : l.k}`, "",
        "За помощь:", `• +${fmt(Math.round(q.gold * ML.gold))} 🪙`, `• +${fmt(Math.round(q.xp * ML.xp))} ✨`, `• +${ML.stones} 🔮`,
      ].join("\n"),
      kb: inline([ready ? [this.b("🎁 Получить ответ", { a: "mlG" }, o, "positive")] : on ? [this.b(l.b, l.a, o, "primary")] : [this.b("🤝 Помочь", { a: "mlA" }, o, "positive")], [this.b("📯 Молва", { a: "mo" }, o)]]),
    };
  }

  // ---------------- битва сообществ ----------------

  private async clubs(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), w = weekId(now), prize = cuPrize(p, now);
    let mine = await this.c.store.clMine(w, p.id);
    // команда сохраняется с прошлой недели
    if (!mine && p.data.cu?.c) mine = await this.c.store.clJoin(w, p.id, p.data.cu.c).then(() => this.c.store.clMine(w, p.id)).catch(() => null);
    const t = await this.c.store.clTable(w, CU.best, mine?.club ?? 0, 5), left = cuLeft(p, now);
    const gid = await this.c.groupId();
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "🚩 Битва групп", "", "Подписчики разных групп бьются стенка на стенку. Неделя, и только одна группа поднимет знамя.", "",
        ...(mine ? [
          `Ваше знамя: ${mine.name}`, `Ваши очки: ${mine.pts}`, `Боёв на сегодня: ${left}`,
          ...(t.my ? ["", `Счёт группы: ${t.my.pts}, место ${t.my.rank} из ${t.total}`] : []), ...(t.best.length ? ["", "Лучшие бойцы:", ...t.best.map((x, i) => `${MEDAL[i]} ${x.name}: ${x.pts}`)] : []),
          "", "Позвать своих:", `https://vk.me/club${gid}?ref=g${mine.club}`,
        ] : ["Выставить группу или встать под её знамя:", "«сообщество vk.com/имя»", "", "Подойдёт любая группа ВК, где вы свой."]),
        ...(t.top.length ? ["", "🏆 Таблица недели:", ...t.top.map((x, i) => `${MEDAL[i] ?? `${i + 1}.`} ${x.name}: ${x.pts}`)] : []), "",
        `Победа: +${CU.win}, поражение: +${CU.loss}`, `В счёт идут ${CU.best} лучших бойцов`, `Награда каждому, кто провёл ${CU.need} боя`, `⏳ До итогов: ${days(weekLeft(now))}`,
      ].join("\n"),
      kb: inline([...(prize ? [[this.b("🎁 Награда недели", { a: "cuG" }, o, "positive")]] : []), ...(mine && left > 0 ? [[this.b("⚔ В бой за своих", { a: "cuF" }, o, "negative")]] : []), [this.b("📣 Группа", { a: "ga" }, o)]]),
    };
  }
  /** «сообщество vk.com/имя»: выставить группу или вступить. */
  async clubJoin(u: number, arg: string): Promise<View> {
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (me.level < CU.level) throw new GameError(`Под знамя встают с ${CU.level} уровня.`);
    const key = clubArg(arg);
    if (!key) throw new GameError("Не узнаю группу. Пример: «сообщество vk.com/имя».");
    const r = await this.c.vk.call<{ groups?: { id: number; name: string; deactivated?: string }[] } | { id: number; name: string; deactivated?: string }[]>("groups.getById", { group_id: key }).catch(() => null);
    const g = Array.isArray(r) ? r[0] : r?.groups?.[0];
    if (!g?.id || g.deactivated) throw new GameError("Такой группы ВК нет. Проверьте ссылку.");
    const name = g.name.replace(/[\[\]|@*#\n]/g, " ").replace(/https?:\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 40) || `Группа ${g.id}`;
    await this.c.store.clOpen(g.id, name, u);
    return this.clubSet(u, g.id);
  }
  /** Встать под знамя уже выставленной группы (по ссылке или команде). */
  async clubSet(u: number, club: number): Promise<View> {
    await this.c.store.clJoin(weekId(this.c.now()), u, club);
    const { p } = await this.c.mutate(u, (q) => { q.data.cu = { ...q.data.cu, c: club }; });
    return { ...(await this.clubs(p, undefined, ["🚩 Вы встали под знамя!", "Позовите ещё своих: чем больше сильных бойцов, тем выше счёт."])), at: { a: "cu" } };
  }
  private async clubFight(u: number, o?: number): Promise<View> {
    const now = this.c.now(), w = weekId(now), d = mskDay(now), [me, mine] = await Promise.all([this.c.store.getPlayer(u), this.c.store.clMine(w, u)]);
    if (!me || !mine) throw new GameError("Сначала встаньте под знамя группы.");
    const f = await this.c.store.clFoe(w, mine.club, me.level), rival = f ? await this.c.store.getPlayer(f.id) : null;
    // соперников ещё нет или они не ровня: выходит наёмник, равный герою
    const fair = rival && rival.level <= me.level * 1.3 + 3 && rival.level >= me.level * 0.7 - 3;
    const foe: Player = fair ? rival : { ...structuredClone(me), id: 0, name: "Серый наёмник" };
    const { r } = await this.c.mutate(u, (q) => {
      if (q.level < CU.level) throw new GameError(`Бои открыты с ${CU.level} уровня.`);
      if (cuLeft(q, now) <= 0) throw new GameError("На сегодня бои окончены. Завтра снова в строй!");
      if (q.data.battle) throw new GameError("Сначала закончите бой.");
      q.data.cu = { ...q.data.cu, c: mine.club, d, n: (q.data.cu?.d === d ? q.data.cu.n ?? 0 : 0) + 1 };
      return duelSim(q, foe, this.c.rng);
    });
    const win = r.winner === 0, pts = win ? CU.win : CU.loss, x = await this.c.store.clHit(w, u, pts);
    // награду за прошлую неделю ещё не забрали - не затираем
    const { p } = await this.c.mutate(u, (q) => {
      if (x.n >= CU.need && !cuPrize(q, now)) q.data.cu = { ...q.data.cu, w };
    });
    const log = r.log.length > 5 ? [...r.log.slice(0, 2), "…", ...r.log.slice(-2)] : r.log;
    return { ...(await this.clubs(p, o, [`⚔ ${p.name} против ${foe.name}${fair ? ` («${f!.club}»)` : ""}`, "", ...log, "", win ? `🏆 Победа! +${pts} группе` : `💢 Поражение, но строй держится. +${pts} группе`])), snack: win ? "Победа!" : "Бой проигран" };
  }
  private async clubPrize(u: number, o?: number): Promise<View> {
    const now = this.c.now(), me = (await this.c.store.getPlayer(u))!, w = me.data.cu?.w;
    if (!w || w >= weekId(now)) throw new GameError("Награда уже забрана.");
    const mine = await this.c.store.clMine(w, u), t = await this.c.store.clTable(w, CU.best, mine?.club ?? 0, 1), rank = t.my?.rank ?? 99, cur = await this.c.store.clMine(weekId(now), u);
    const { p, r } = await this.c.mutate(u, (q) => {
      if (q.data.cu?.w !== w) throw new GameError("Награда уже забрана.");
      // бои новой недели уже сыграны - её награда на очереди
      if (cur && cur.n >= CU.need) q.data.cu.w = weekId(now);
      else delete q.data.cu.w;
      const gold = Math.round(questReward(q.level).gold * (CU.gold[rank - 1] ?? CU.rest));
      // кристаллы - только когда было с кем биться
      const gems = t.strong >= 2 ? CU.gems[rank - 1] ?? 0 : 0;
      q.gold += gold;
      q.gems += gems;
      return { gold, gems };
    });
    return { ...(await this.clubs(p, o, [`🚩 Битва окончена: ${mine?.name ?? "ваша группа"} на ${rank} месте`, "", `+${fmt(r.gold)} 🪙`, ...(r.gems ? [`+${r.gems} 💎`] : [])])), snack: "Награда ваша" };
  }

  // ---------------- активность в группе ----------------

  private async group(p: Player): Promise<View> {
    const d = mskDay(this.c.now()), w = p.data.wa?.d === d ? p.data.wa : { c: 0, p: 0 }, q = questReward(p.level).gold, gid = await this.c.groupId();
    return {
      text: [
        "📣 Группа", "", "Летописец читает, что пишут под постами, и платит за живое слово.", "",
        `💬 Комментарии: ${w.c} из ${GA.c}`, `      +${fmt(Math.round(q * GA.talk))} 🪙 за каждый`, `📊 Опросы: ${w.p} из ${GA.p}`, `      +${fmt(Math.round(q * GA.poll))} 🪙 за каждый`, "",
        "Под одним постом засчитается один комментарий. Счёт обновляется каждый день.",
      ].join("\n"),
      kb: inline(gid ? [[btn.link("📣 Открыть группу", `https://vk.com/club${gid}`)]] : []),
    };
  }
  /** Комментарий или голос в опросе из событий ВК. Молча: игрок увидит счёт в разделе. */
  async active(kind: "c" | "p", u: number, owner: number, id: number, text = ""): Promise<boolean> {
    const gid = await this.c.groupId(), now = this.c.now(), d = mskDay(now);
    if (!(u > 0) || !gid || owner !== -gid || !id || (kind === "c" && text.replace(/\[[^\]]*\]/g, "").trim().length < GA.len)) return false;
    const me = await this.c.store.getPlayer(u);
    if (!me || me.banned || (me.data.wa?.d === d && me.data.wa[kind] >= GA[kind])) return false;
    if (!(await this.c.store.claimEvent(`wa:${kind}:${id}:${u}`))) return false;
    return (await this.c.mutate(u, (q) => {
      const w = q.data.wa?.d === d ? q.data.wa : { d, c: 0, p: 0 };
      if (w[kind] >= GA[kind]) return false;
      q.data.wa = { ...w, [kind]: w[kind] + 1 };
      q.gold += Math.round(questReward(q.level).gold * (kind === "c" ? GA.talk : GA.poll));
      return true;
    }, true)).r;
  }

  // ---------------- вызов по ссылке ----------------

  /** Свой экран вызова. */
  private async dare(p: Player, o?: number): Promise<View> {
    const now = this.c.now(), v = p.data.vz?.w === weekId(now) ? p.data.vz : null, left = vzLeft(p, now), gid = await this.c.groupId();
    return {
      text: [
        "🐉 Вызов", "", "На площади сидит каменный дракон. Пять ударов, и он скажет, чего вы стоите.", "",
        ...MOVES.map((m) => `${m.e} ${m.n}`), "", "Дракон меняет стойку. Угадали оружие - удар сильнее, а серия верных ударов растит урон.", "",
        `🏅 Ваш рекорд недели: ${v?.b ? fmt(v.b) : "пока нет"}`, `Попыток на сегодня: ${left}`,
        ...(v?.b ? ["", "Перешлите другу:", `«Мой результат ${fmt(v.b)}. Побьёшь?»`, `https://vk.me/club${gid}?ref=v${p.num ?? ""}`, "", "Другу не нужен герой: бой начнётся сразу. За каждого ответившего вам заплатят."] : []),
      ].join("\n"),
      kb: inline([
        ...(left > 0 ? [[this.b("⚔ Бить дракона", { a: "vzS" }, o, "negative")]] : []),
        ...(v?.b ? [[btn.link("📤 Бросить вызов другу", `https://vk.com/share.php?url=${encodeURIComponent(`https://vk.me/club${gid}?ref=v${p.num ?? ""}`)}`)]] : []),
      ]),
    };
  }
  /** Человек пришёл по чужому вызову. Герой ему пока не нужен. */
  async dareCome(u: number, num: number): Promise<View | null> {
    const by = await this.c.store.playerByNum(num), foe = by && by !== u ? await this.c.store.getPlayer(by) : null;
    if (!foe || foe.banned) return null;
    const v = foe.data.vz?.w === weekId(this.c.now()) ? foe.data.vz.b : 0;
    return {
      text: [
        `🐉 ${foe.name} бросает вам вызов!`, "", "Посреди площади сидит каменный дракон. У вас пять ударов.", "", ...(v ? [`Результат соперника: ${fmt(v)}`, "Побьёте?"] : ["Покажите, на что вы способны."]),
      ].join("\n"),
      kb: inline([[btn.cb("⚔ Принять вызов", { a: "vzS", n: num }, "negative")]]),
      fresh: true,
    };
  }
  private dareView(x: DareState, pre: string[]): View {
    const i = x.h.length;
    return {
      text: [...pre, ...(pre.length ? [""] : []), `🐉 Удар ${i + 1} из ${DARE.hits}`, "", dareTip(x), "", `💥 Урон: ${dareSum(x)}`, ...(x.goal ? [`🎯 Надо побить: ${x.goal}`] : []), ...(x.c > 1 ? [`🔥 Серия: ${x.c}`] : [])].join("\n"),
      kb: inline([...MOVES.map((m, k) => [btn.cb(m.b, { a: "vzH", k, i }, "primary")])]),
    };
  }
  async dareStart(u: number, num: number | undefined): Promise<View> {
    const now = this.c.now(), me = await this.c.store.getPlayer(u);
    let by: number | undefined, goal: number | undefined;
    if (num) {
      by = await this.c.store.playerByNum(num) ?? undefined;
      const foe = by && by !== u ? await this.c.store.getPlayer(by) : null;
      if (!foe) throw new GameError("Этот вызов уже недействителен.");
      if (!(await this.c.store.claimEvent(`vzt:${num}:${u}:${mskDay(now)}`))) throw new GameError("Сегодня вы уже отвечали на этот вызов.");
      goal = foe.data.vz?.w === weekId(now) ? foe.data.vz.b : undefined;
    } else {
      if (!me) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      await this.c.mutate(u, (q) => {
        if (vzLeft(q, now) <= 0) throw new GameError("На сегодня дракон устал. Приходите завтра.");
        vzNow(q, now).n++;
      });
    }
    const x = dareNew(this.c.rng, num, goal);
    await this.c.store.noteSet("vz", u, x, now + H);
    return this.dareView(x, []);
  }
  async dareMove(u: number, k: number, i: number): Promise<View> {
    const now = this.c.now(), x = await this.c.store.noteGet<DareState>("vz", u, now);
    if (!x || dareOver(x) || x.h.length !== i || !MOVES[k]) throw new GameError("Этот удар уже позади.");
    const r = dareHit(x, k, this.c.rng), say = r.ok ? `${MOVES[k].e} Точно в цель! +${r.dmg}` : `${MOVES[k].e} Вскользь. +${r.dmg}`;
    await this.c.store.noteSet("vz", u, x, now + H);
    if (!dareOver(x)) return { ...this.dareView(x, [say]), snack: `+${r.dmg}` };
    return this.dareEnd(u, x, say);
  }
  private async dareEnd(u: number, x: DareState, say: string): Promise<View> {
    const now = this.c.now(), sum = dareSum(x), me = await this.c.store.getPlayer(u), win = x.goal === undefined || sum > x.goal;
    const out = [say, "", "🐉 Дракон кивает каменной головой.", "", `💥 Ваш результат: ${fmt(sum)}`];
    if (me) {
      const { r } = await this.c.mutate(u, (q) => {
        const v = vzNow(q, now), best = sum > v.b;
        if (best) v.b = sum;
        return best;
      });
      if (r) out.push("🏅 Новый рекорд недели!");
    }
    if (x.by) {
      const by = await this.c.store.playerByNum(x.by), foe = by ? await this.c.store.getPlayer(by) : null;
      if (x.goal) out.push(`🎯 Соперник: ${fmt(x.goal)}`, "", win ? "🏆 Вызов выигран!" : "Соперник пока впереди. Реванш - завтра.");
      if (foe && (await this.c.store.claimEvent(`vzr:${foe.id}:${u}`))) {
        const pay = await this.c.mutate(foe.id, (q) => {
          const v = vzNow(q, now);
          if (v.f >= DARE.perDay) return 0;
          v.f++;
          const g = Math.round(questReward(q.level).gold * 0.5);
          q.gold += g;
          return g;
        }, true).then((z) => z.r).catch(() => 0);
        if (pay) await this.tell([foe.id], `🐉 На ваш вызов ответили${me ? `: ${me.name}` : ""}!\nРезультат: ${fmt(sum)}${x.goal ? ` против ваших ${fmt(x.goal)}` : ""}\nПлата глашатая: +${fmt(pay)} 🪙`);
      }
    }
    if (me) return { text: out.join("\n"), kb: inline([[btn.cb("🐉 Позвать друга", { a: "vz" }, "primary")]]), snack: `Итого ${sum}` };
    // гостю - подарок к будущему герою
    const gift = win && x.goal ? 150 : 80;
    await this.c.store.noteSet("vzg", u, { gold: gift }, now + 14 * DAY);
    return {
      text: [...out, "", "━━━━━━━━━━━━", "Это только ворота. За ними Эльтар: земли, боссы, гильдии и друзья.", "", `🎁 Новому герою: +${gift} 🪙 к старту`].join("\n"),
      kb: inline([[btn.cb("🎭 Создать героя", { a: "clsV" }, "positive")]]), snack: `Итого ${sum}`,
    };
  }
  /** Новый герой: подарок за вызов и знамя из ссылки. */
  async newborn(u: number): Promise<string[]> {
    const now = this.c.now(), out: string[] = [], [g, cl] = await Promise.all([this.c.store.noteGet<{ gold: number }>("vzg", u, now), this.c.store.noteGet<{ c: number }>("cl", u, now)]);
    if (g) {
      await this.c.store.noteSet("vzg", u, {}, now);
      await this.c.mutate(u, (q) => { q.gold += g.gold; });
      out.push(`🐉 За бой с драконом: +${g.gold} 🪙`);
    }
    if (cl) {
      await this.c.store.noteSet("cl", u, {}, now);
      await this.c.mutate(u, (q) => { q.data.cu = { ...q.data.cu, c: cl.c }; });
      out.push(`🚩 Знамя вашей группы ждёт: битва откроется на ${CU.level} уровне`);
    }
    return out;
  }
  /** Ссылка-приглашение группы: герою - экран битвы, новичку запоминаем знамя. */
  async clubCome(u: number, club: number): Promise<View | null> {
    const now = this.c.now(), p = await this.c.store.getPlayer(u);
    if (!p) {
      await this.c.store.noteSet("cl", u, { c: club }, now + 30 * DAY);
      return null;
    }
    if (p.level < CU.level) {
      await this.c.mutate(u, (q) => { q.data.cu = { ...q.data.cu, c: club }; });
      return null;
    }
    return this.clubSet(u, club);
  }

  // ---------------- маршруты и расписание ----------------

  async route(u: number, p: Player, a: string, x: Payload, o?: number): Promise<View | null> {
    const again = async () => (await this.c.store.getPlayer(u))!;
    switch (a) {
      case "wv": return this.vote(p, o);
      case "wvV": return this.cast(u, Number(x.x), Number(x.w), o);
      case "mz": return this.maze(p, o);
      case "mzS": {
        const { p: q } = await this.c.mutate(u, (q) => mazeStart(q, this.c.now()));
        return this.maze(q, o, "Факел вспыхнул. За спиной лязгнула решётка.");
      }
      case "mzM": {
        const { p: q, r } = await this.c.mutate(u, (q) => mazeGo(q, Number(x.x), Number(x.n), this.c.now()));
        return this.maze(q, o, r.say, r.end);
      }
      case "sq": return this.squad((await this.c.mutate(u, () => {})).p, o);
      case "sqH": return this.hire(u, String(x.k) as MercId, o);
      case "hd": return this.heads(p, o);
      case "hdG": return this.hunt(u, Number(x.t), o);
      case "ml": return this.mail((await this.c.mutate(u, () => {})).p, o);
      case "mlA": return { ...this.mail((await this.c.mutate(u, (q) => mailTake(q))).p, o), snack: "Записано" };
      case "mlG": {
        const { p: q, r } = await this.c.mutate(u, (q) => mailClaim(q, this.c.now())), f = FROM[r.l.w];
        return { ...this.mail(q, o, [`${f.e} ${f.n}: «${r.l.ok}»`, "", ...r.got.map((l) => `• ${l}`), ...(r.levelUps ? [`🎉 Новый уровень: ${q.level}!`] : [])]), snack: "Награда ваша" };
      }
      case "cu": return this.clubs(await again(), o);
      case "cuF": return this.clubFight(u, o);
      case "cuG": return this.clubPrize(u, o);
      case "ga": return this.group(p);
      case "vz": return this.dare(p, o);
      default: return null;
    }
  }

  /** Раз в день гильдия охотников сама вешает листки на самых заметных героев. */
  async sweep(): Promise<string[]> {
    const now = this.c.now();
    if (mskHour(now) < 12 || mskHour(now) >= 21 || !(await this.c.store.claimEvent(`bn:stars:${mskDay(now)}`))) return [];
    let n = 0;
    for (const x of await this.c.store.bnStars(HD.level, HD.stars, mskDay(now - 3 * DAY), now)) {
      // герою, для которого доска ещё закрыта, о ней не пишем
      const hero = await this.c.store.getPlayer(x.id);
      if (!hero || !isOpen(hero, "hd")) continue;
      const b = await this.c.store.bnAdd(x.id, questReward(x.level).gold * HD.purse, 2, now).catch((e) => (console.error("stars", x.id, (e as Error).message), null));
      if (!b) continue;
      n++;
      await this.tell([x.id], `🎯 Слава догнала вас: гильдия охотников даёт ${fmt(b.gold)} 🪙 за вашу голову.\nОтобьётесь - заплатят вам. Доска: «головы».`);
    }
    return n ? [`головы: объявлено ${n}`] : [];
  }
}
