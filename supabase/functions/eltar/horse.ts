// Конюшня и скачки дня: правила и экраны. Числа - в stable.ts.

import { addXp, free, GameError, Player, Rng } from "./engine.ts";
import {
  Breed, BREEDS, breedOf, feedCost, GAITS, Gait, GROUND, horseCharge, horseGather, horseMax, horseSync, leg, medal, MEDALS, par, RACE, raceTime, spurt, STABLE,
  Tack, TACK, TACK_KEYS, tackCost, tackOf, track,
} from "./stable.ts";
import { mskDay, questReward } from "./progress.ts";
import { span } from "./life.ts";
import { leagueLine, lgAdd } from "./trakt.ts";
import { btn, Button, fmt, inline, Payload, daysN } from "./vk.ts";
import type { Ctx } from "./features.ts";
import type { View } from "./bot.ts";

const H = 3_600_000, DAY = 24 * H;

export const HORSE_WORDS: Record<string, string> = {
  "лошадь": "hr", "лошадка": "hr", "конь": "hr", "кони": "hr", "лошади": "hrS", "конюшня": "hr", "сбруя": "hrG", "скачки": "hrR", "скачка": "hrR", "забег": "hrR",
};

type Rc = NonNullable<NonNullable<Player["data"]["hr"]>["rc"]>;

// ================= правила =================

const horse = (p: Player) => {
  if (!p.data.hr) throw new GameError("Сначала купите лошадь.");
  return p.data.hr;
};
/** Сегодняшние скачки героя. */
const today = (p: Player, now: number): Rc => {
  const d = mskDay(now), rc = p.data.hr?.rc;
  return rc?.d === d ? rc : { d, n: 0 };
};
export const raceLeft = (p: Player, now: number): number => !p.data.hr ? 0 : free(p) ? RACE.tries : Math.max(0, RACE.tries - today(p, now).n);
export const raceMedal = (p: Player, now: number): number => today(p, now).m ?? 0;

export function buyHorse(p: Player, id: string, now: number): { b: Breed; back: number } {
  const b = BREEDS.find((x) => x.id === id), was = breedOf(p.data);
  if (!b) throw new GameError("Такой лошади на рынке нет.");
  if (was?.id === id) throw new GameError("Она уже стоит в вашей конюшне.");
  if (p.level < b.level) throw new GameError(`Эту лошадь доверят с ${b.level} уровня.`);
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  const back = was ? Math.round(was.price * STABLE.resale) : 0;
  if (p.gold + back < b.price) throw new GameError(`Не хватает золота: нужно ${fmt(b.price - back)} 🪙`);
  p.gold -= b.price - back;
  const old = p.data.hr, rc = old?.rc;
  if (rc) delete rc.run;
  p.data.hr = { b: b.id, n: 0, t: now, fd: Math.max(old?.fd ?? 0, now + STABLE.feedDays * DAY), on: 1, ...(old?.g ? { g: old.g } : {}), ...(rc ? { rc } : {}) };
  p.data.hr.n = horseMax(p.data);
  return { b, back };
}

export function feedHorse(p: Player, now: number): number {
  const h = horse(p), cost = feedCost(p.level);
  if (h.fd - now > (STABLE.feedAhead - STABLE.feedDays) * DAY) throw new GameError("Кормушка полна, больше не съест.");
  if (p.data.mats.herb < cost) throw new GameError(`Нужно ${cost} 🌿 трав (есть ${p.data.mats.herb}). Их собирают на промысле.`);
  p.data.mats.herb -= cost;
  if (h.fd <= now) h.t = now;
  h.fd = Math.max(now, h.fd) + STABLE.feedDays * DAY;
  horseSync(p.data, now);
  return cost;
}

export function buyTack(p: Player, k: Tack, next: number): number {
  const h = horse(p);
  if (!Object.hasOwn(TACK, k)) throw new GameError("Такой сбруи нет.");
  const l = tackOf(p.data, k) + 1;
  if (l > STABLE.tackMax) throw new GameError("Лучше уже не сделать.");
  if (next !== l) throw new GameError("Это уже куплено.");
  const c = tackCost(l);
  if (p.gold < c.gold) throw new GameError(`Не хватает золота: нужно ${fmt(c.gold)} 🪙`);
  if (p.data.mats.ore < c.ore) throw new GameError(`Нужно ${c.ore} ⛏ руды (есть ${p.data.mats.ore}).`);
  p.gold -= c.gold;
  p.data.mats.ore -= c.ore;
  h.g = { ...h.g, [k]: l };
  return l;
}

export function startRace(p: Player, now: number): void {
  const h = horse(p), rc = today(p, now);
  if (rc.run) return;
  if (h.hg) throw new GameError("Голодная лошадь не побежит. Накормите её.");
  if (!raceLeft(p, now)) throw new GameError("На сегодня заезды кончились. Завтра будет новая трасса.");
  rc.n++;
  rc.run = { i: 0, b: RACE.breath, t: 0, log: [] };
  h.rc = rc;
}

export interface Finish { t: number; spurt: number; medal: number; record: boolean; gold: number; xp: number; levelUps: number }
/** Проехать участок i. Возвращает итог, если это был последний. */
export function rideLeg(p: Player, i: number, gait: Gait, now: number, rng: Rng): Finish | null {
  const h = horse(p), rc = today(p, now), run = rc.run;
  if (!run) throw new GameError("Заезд уже закончен.");
  if (run.i !== i) throw new GameError("Этот участок уже позади.");
  if (!Object.hasOwn(GAITS, gait)) throw new GameError("Так лошади не ходят.");
  const g = track(rc.d)[i], x = GROUND[g], b = breedOf(p.data)!;
  const fall = !!x[gait].risk && rng() < x[gait].risk!;
  const r = leg(g, gait, run.b, b.speed, fall);
  run.t += r.t;
  run.b = r.b;
  run.i++;
  run.log.push(`${x.e} ${GAITS[gait].name}: ${(r.t / 10).toFixed(1).replace(".", ",")} с${fall ? " 💥" : ""}${r.tired ? " 😮‍💨" : ""}`);
  h.rc = rc;
  if (run.i < RACE.legs) return null;
  const sp = spurt(run.b), t = run.t - sp, m = medal(t, par(rc.d, b.speed)), q = questReward(p.level), was = rc.m ?? 0;
  const k = Math.max(0, RACE.pay[m] - RACE.pay[was]);
  const gold = Math.round(q.gold * k), xp = Math.round(q.xp * k * 0.5);
  const record = rc.best === undefined || t < rc.best;
  p.gold += gold;
  if (record) rc.best = t;
  if (m > was) {
    rc.m = m;
    lgAdd(p, now, "p", m - was);
  }
  delete rc.run;
  return { t, spurt: sp, medal: m, record, gold, xp, levelUps: xp ? addXp(p, xp) : 0 };
}

// ================= экраны =================

const pc = (x: number) => `${Math.round(x * 100)}%`;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
const breath = (b: number) => "🟩".repeat(Math.round(b / 10)) + "⬜".repeat(10 - Math.round(b / 10));

export class Stable {
  constructor(private c: Ctx) {}

  private b(l: string, p: Payload, o?: number, c?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, this.c.pl(p, o), c);
  }
  private back(o?: number): Button {
    return this.b("◀ Конюшня", { a: "hr" }, o);
  }

  home(p: Player, o?: number, pre: string[] = []): View {
    const d = p.data, h = d.hr, b = breedOf(d), now = this.c.now(), head = pre.length ? [...pre, ""] : [];
    if (!h || !b) return this.market(p, o, head);
    const max = horseMax(d), cost = feedCost(p.level), full = h.fd - now > (STABLE.feedAhead - STABLE.feedDays) * DAY, left = raceLeft(p, now);
    return {
      text: [
        ...head, `${b.e} ${b.name}`, "",
        h.hg ? "🌿 Голодна: не возит и не бегает" : `🌿 Сыта ещё ${h.fd - now >= DAY ? daysN(Math.floor((h.fd - now) / DAY)) : span(h.fd - now)}`,
        `🧲 Выездов: ${h.n} из ${max}${h.n < max && !h.hg ? `, +1 через ${span(h.t + STABLE.regenH * H - now)}` : ""}`,
        h.on ? "🐎 Под седлом: в бой поедете верхом" : "🚶 Отдыхает: в бой пойдёте пешком", "",
        "Бой верхом тратит выезд вместо ⚡:",
        `⚔ враг сразу теряет ${pc(horseCharge(d))} здоровья`,
        "🏃 из боя всегда можно уйти",
        "🪙 при поражении золото цело", "",
        `⛏ Промысел короче на ${pc(horseGather(d) || b.gather + 0.01 * tackOf(d, "g"))}`,
        `🏇 Резвость: ${stars(b.speed)}`,
      ].join("\n"),
      kb: inline([
        [this.b(left ? `🏇 Скачки · ${left}` : "🏇 Скачки", { a: "hrR" }, o, h.hg ? "secondary" : "primary"), ...(full ? [] : [this.b(`🌿 Корм · ${cost}`, { a: "hrF" }, o, h.hg ? "positive" : "secondary")])],
        [this.b(h.on ? "🚶 Пешком" : "🐎 Под седло", { a: "hrT", v: h.on ? 0 : 1 }, o), this.b("🧰 Сбруя", { a: "hrG" }, o)],
        [this.b("🐴 Лошади", { a: "hrS" }, o), this.b("🎒 Вещи", { a: "cat", c: "gear" }, o)],
      ]),
    };
  }

  market(p: Player, o?: number, pre: string[] = []): View {
    const was = breedOf(p.data), back = was ? Math.round(was.price * STABLE.resale) : 0;
    const open = BREEDS.filter((b) => p.level >= b.level), next = BREEDS.find((b) => p.level < b.level);
    const rows = open.filter((b) => b.id !== was?.id).map((b) => this.b(`${b.e} ${b.name}`, { a: "hrB", b: b.id }, o, p.gold + back >= b.price ? "positive" : "secondary"));
    return {
      text: [
        ...pre, "🐴 Конный рынок", was ? `За вашу лошадь дадут ${fmt(back)} 🪙, сбруя останется.` : "Верхом бьются без ⚡, быстрее ходят на промысел и участвуют в скачках.", "",
        ...open.flatMap((b) => [`${b.e} ${b.name}${b.id === was?.id ? " ✅" : ""}`, `      ${b.about}`, `      🪙 ${fmt(b.price)}`]),
        ...(next ? ["", `🔒 ${next.name}: с ${next.level} уровня`] : []), "", `🪙 Золото: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([...rows.map((x) => [x]), [was ? this.back(o) : this.b("🎒 Вещи", { a: "cat", c: "gear" }, o)]].slice(-6)),
    };
  }

  private look(p: Player, id: string, o?: number): View {
    const b = BREEDS.find((x) => x.id === id);
    if (!b) return this.market(p, o);
    const was = breedOf(p.data), back = was ? Math.round(was.price * STABLE.resale) : 0;
    return {
      text: [
        `${b.e} ${b.name}`, `«${b.about[0].toUpperCase()}${b.about.slice(1)}», - говорит торговец.`, "",
        `🧲 Выездов про запас: ${b.max}`, `⚔ Натиск: ${pc(b.charge)} здоровья врага`, `⛏ Промысел короче на ${pc(b.gather)}`, `🏇 Резвость: ${stars(b.speed)}`, "",
        `🌿 Корм: ${feedCost(p.level)} травы на ${STABLE.feedDays} дня`, "",
        `🪙 Цена: ${fmt(b.price)}`, ...(was ? [`↩ За прежнюю лошадь: −${fmt(back)}`, `Итого: ${fmt(b.price - back)}`] : []), `У вас: ${fmt(p.gold)}`,
      ].join("\n"),
      kb: inline([[this.b(was ? "🤝 Обменять" : "🤝 Купить", { a: "hrB", b: b.id, ok: 1 }, o, "positive")], [this.b("◀ Лошади", { a: "hrS" }, o)]]),
    };
  }

  tack(p: Player, o?: number, pre: string[] = []): View {
    if (!p.data.hr) return this.market(p, o);
    const rows = TACK_KEYS.filter((k) => tackOf(p.data, k) < STABLE.tackMax).map((k) => [this.b(`${TACK[k].e} ${TACK[k].name}: ур. ${tackOf(p.data, k) + 1}`, { a: "hrG", k, l: tackOf(p.data, k) + 1 }, o, "primary")]);
    return {
      text: [
        ...(pre.length ? [...pre, ""] : []), "🧰 Сбруя", "Остаётся с вами, даже если сменить лошадь.", "",
        ...TACK_KEYS.flatMap((k) => {
          const l = tackOf(p.data, k), c = tackCost(l + 1);
          return [`${TACK[k].e} ${TACK[k].name}: ${l} из ${STABLE.tackMax}`, `      за уровень: ${TACK[k].per}`, l < STABLE.tackMax ? `      дальше: ${fmt(c.gold)} 🪙, ${c.ore} ⛏` : "      🏆 лучше не бывает"];
        }), "", `🪙 Золото: ${fmt(p.gold)}`, `⛏ Руда: ${fmt(p.data.mats.ore)}`,
      ].join("\n"),
      kb: inline([...rows, [this.back(o)]]),
    };
  }

  async race(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const h = p.data.hr, now = this.c.now(), day = mskDay(now);
    if (!h) return { text: "🏇 Скачки дня\n\nНа трассу пускают только верхом. Лошадь продаётся на конном рынке.", kb: inline([[this.b("🐴 Лошади", { a: "hrS" }, o, "positive")]]) };
    const tr = track(day), rc = today(p, now), run = rc.run;
    if (run) {
      const g = GROUND[tr[run.i]];
      return {
        text: [
          `🏇 Участок ${run.i + 1} из ${RACE.legs}`, "", ...run.log, ...(run.log.length ? [""] : []),
          `⏱ ${raceTime(run.t)}`, `💨 ${breath(run.b)} ${run.b}`, "",
          `Сейчас: ${g.e} ${g.name}`, `      ${g.hint}`, ...(["g", "r", "w"] as Gait[]).map((m) => `      ${GAITS[m].e} ${GAITS[m].name.toLowerCase()}: дыхание ${g[m].b > 0 ? "+" : "−"}${Math.abs(g[m].b)}${g[m].b + run.b < 0 ? ", не хватит" : ""}${g[m].risk ? `, риск ${pc(g[m].risk!)}` : ""}`),
          ...(run.i + 1 < RACE.legs ? ["", "Дальше:", ...tr.slice(run.i + 1).map((x) => `      ${GROUND[x].e} ${GROUND[x].name}`)] : ["", "Дальше финиш: остаток дыхания уйдёт в рывок."]),
        ].join("\n"),
        kb: inline([(["g", "r", "w"] as Gait[]).map((m) => this.b(`${GAITS[m].e} ${GAITS[m].name}`, { a: "hrM", i: run.i, m }, o, m === "g" ? "negative" : m === "r" ? "primary" : "secondary"))]),
      };
    }
    const best = par(day, breedOf(p.data)!.speed), left = raceLeft(p, now), q = questReward(p.level).gold;
    const top = rc.best === undefined ? null : await this.c.store.raceTop(day, p.id, 1);
    return {
      text: [
        ...(pre.length ? [...pre, ""] : []), "🏇 Скачки дня", "Трасса одна на всех и меняется в полночь.", "",
        ...tr.map((x, i) => `${i + 1}. ${GROUND[x].e} ${GROUND[x].name}`), "",
        "Время для вашей лошади:",
        ...([[3, RACE.gold], [2, RACE.silver], [1, RACE.bronze]] as const).map(([m, k]) => `${MEDALS[m]}: ${raceTime(Math.floor(best * k))}, ${fmt(Math.round(q * RACE.pay[m]))} 🪙${(rc.m ?? 0) >= m ? " ✅" : ""}`), "",
        ...(rc.best === undefined ? [] : [`⏱ Ваше лучшее: ${raceTime(rc.best)}`, ...(top?.rank ? [`🏆 Место сегодня: ${top.rank} из ${top.total}`] : [])]),
        leagueLine(p),
        `🎯 Заездов осталось: ${free(p) ? "без счёта" : left}`,
      ].join("\n"),
      kb: inline([...(left ? [[this.b("🏁 На старт", { a: "hrN" }, o, "positive")]] : []), [this.b("🏆 Лучшие", { a: "hrL" }, o), this.b("🏆 Лиги", { a: "lg" }, o)], [this.back(o)]]),
    };
  }

  private async ride(u: number, i: number, m: Gait, o?: number): Promise<View> {
    let log: string[] = [];
    const { p, r } = await this.c.mutate(u, (p) => {
      const run = p.data.hr?.rc?.run;
      const f = rideLeg(p, i, m, this.c.now(), this.c.rng);
      log = run?.log ?? [];
      return f;
    });
    if (!r) return this.race(p, o);
    return this.race(p, o, [
      ...log, ...(r.spurt ? [`🏁 Рывок на финише: −${(r.spurt / 10).toFixed(1).replace(".", ",")} с`] : []), "",
      `⏱ Итог: ${raceTime(r.t)}${r.record ? ", лучшее за день!" : ""}`, r.medal ? MEDALS[r.medal] : "Без медали. Берегите дыхание для ровных участков.",
      ...(r.gold ? [`+${fmt(r.gold)} 🪙`, `+${fmt(r.xp)} ✨`] : r.medal ? ["Награда за эту медаль сегодня уже получена."] : []), ...(r.levelUps ? [`🎉 Новый уровень: ${p.level}!`] : []),
      "━━━━━━━━━━━━",
    ]);
  }

  async best(p: Player, o?: number): Promise<View> {
    const r = await this.c.store.raceTop(mskDay(this.c.now()), p.id, 10);
    return {
      text: [
        "🏆 Лучшие на трассе дня", "",
        ...(r.top.length ? r.top.map((x, i) => `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${x.name}: ${raceTime(x.t)} ${BREEDS.find((b) => b.id === x.b)?.e ?? ""}${x.id === p.id ? " (вы)" : ""}`) : ["Сегодня ещё никто не доскакал. Место первого свободно."]),
        ...(r.rank > 10 ? ["", `Вы на ${r.rank} месте из ${r.total}.`] : []),
      ].join("\n"),
      kb: inline([[this.b("🏇 К трассе", { a: "hrR" }, o, "primary"), this.back(o)]]),
    };
  }

  route(u: number, p: Player, a: string, x: Record<string, unknown>, o?: number): View | Promise<View> | undefined {
    const now = this.c.now();
    // показываем то, что есть сейчас: силы и сытость считаются временем
    horseSync(p.data, now);
    const run = async <R>(fn: (p: Player) => R, view: (p: Player, r: R) => View | Promise<View>) => {
      const { p, r } = await this.c.mutate(u, fn);
      return view(p, r);
    };
    switch (a) {
      case "hr": return this.home(p, o);
      case "hrS": return this.market(p, o);
      case "hrB": {
        if (!x.ok) return this.look(p, String(x.b), o);
        return run((p) => buyHorse(p, String(x.b), now), (p, r) => ({ ...this.home(p, o, [`🤝 По рукам! ${r.b.e} ${r.b.name} теперь в вашей конюшне.`]), snack: "Лошадь ваша!" }));
      }
      case "hrF": return run((p) => feedHorse(p, now), (p, r) => ({ ...this.home(p, o), snack: `−${r} 🌿, лошадь сыта` }));
      case "hrT": return run((p) => { const h = horse(p); if (Number(x.v)) h.on = 1; else delete h.on; }, (p) => this.home(p, o));
      case "hrG": {
        if (!x.k) return this.tack(p, o);
        const k = String(x.k) as Tack;
        return run((p) => buyTack(p, k, Number(x.l)), (p, r) => ({ ...this.tack(p, o), snack: `${TACK[k].name}: уровень ${r}` }));
      }
      case "hrR": return this.race(p, o);
      case "hrN": return run((p) => startRace(p, now), (p) => this.race(p, o));
      case "hrM": return this.ride(u, Number(x.i), String(x.m) as Gait, o);
      case "hrL": return this.best(p, o);
    }
  }
}
