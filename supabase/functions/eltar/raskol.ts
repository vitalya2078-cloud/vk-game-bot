// Раздел «Раскол»: новый берег, стороны, карта войны, рейды из лички, реликвии и эпоха.

import { bossProgress, bossReady, duelSim, GameError, Player, stanceEdge, STANCE, STANCES, stancePick } from "./engine.ts";
import { BALANCE } from "./content.ts";
import type { Ctx } from "./features.ts";
import { weekId } from "./event.ts";
import { span } from "./life.ts";

import { plural } from "./foes.ts";
import { fmt, btn, Button, inline, Payload } from "./vk.ts";
import {
  ENDINGS, isShore, RELICS, relicCost, RelicId, relicIds, relicPow, RL, SH, SHORE, SHORE_CHAPTERS, shoreOpen, SIDE_END,
} from "./shore.ts";
import {
  battleOn, battleWait, clsE, EPOCH, epochEnd, epochOf, epochPrize, hotLand, join, landPower, landsOf, landWinner, RANKS, rankOf, SIDES, taskOf,
  WAR, WAR_LANDS, WAR_SHOP, warBuy, warDay, WarState,
} from "./war.ts";
import { RAID, raidBoss, raidReward, Role, roleOf, ROLES, simulateRaid, teamAdvice } from "./raid.ts";
import type { View } from "./bot.ts";

export const RASKOL_WORDS: Record<string, string> = {
  "раскол": "rk", "берег": "nbr", "материк": "nbr", "сторона": "fc", "фракция": "fc", "война": "wr", "реликвии": "rl", "реликвия": "rl", "эпоха": "ep", "рейд": "ra", "рейды": "ra",
};
const DAY = 86_400_000;
const left = (ms: number) => ms >= 2 * DAY ? `${Math.floor(ms / DAY)} ${plural(Math.floor(ms / DAY), "день", "дня", "дней")}` : span(ms);
const land = (n: number) => `${n} ${plural(n, "земля", "земли", "земель")}`;

export class Raskol {
  constructor(private c: Ctx) {}
  private b(l: string, a: Payload, o?: number, color?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, this.c.pl(a, o), color);
  }
  private pre(l: string[]): string[] {
    return l.length ? [...l, "", "━━━━━━━━━━━━"] : [];
  }

  // ---------------- состояние войны ----------------

  private war: { t: number; d: string; x: WarState } | null = null;
  /** Карта войны; держим минуту, чтобы не ходить в базу на каждое нажатие. */
  async state(force = false): Promise<WarState> {
    const now = this.c.now(), d = warDay(now);
    if (!force && this.war?.d === d && Math.abs(now - this.war.t) < 60_000) return this.war.x;
    this.war = { t: now, d, x: await this.c.store.warState(d, epochOf(now)) };
    return this.war.x;
  }
  /** Для обычных действий: последняя известная карта, ошибка базы игре не мешает. */
  async quiet(p: Player): Promise<WarState | null> {
    if (!p.data.fc) return null;
    try {
      return await this.state();
    } catch (e) {
      console.error("war", (e as Error).message);
      return this.war?.x ?? null;
    }
  }

  // ---------------- вход ----------------

  async hub(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), f = p.data.fc, w = await this.state(), next = SHORE.find((l) => !p.data.bk?.[l.boss.key]);
    const ask = this.pending(p);
    const lines = [
      ...this.pre(pre), "🌋 Раскол", "", "Хаос отступил, но мир треснул. Из трещины поднялся новый берег, и три стороны уже спорят, чей он.", "",
      `📆 ${EPOCH.name}: ещё ${left(epochEnd(now) - now)}`, "",
      f ? `${SIDES[f.k].e} Вы с ${["Орденом", "Вольницей", "Кругом"][f.k]}: ${RANKS[rankOf(f.p)].n.toLowerCase()}` : "❗ Вы ещё не выбрали сторону",
      ...SIDES.map((s, i) => `      ${s.e} ${land(landsOf(w, i))}`), "",
      battleOn(now) ? "🔥 Большая битва идёт прямо сейчас!" : `⏳ Большая битва через ${span(battleWait(now))}`,
      ...(next ? [`🏖 На берегу вас ждёт: ${next.name}`] : ["🏖 Берег пройден до самого сердца"]),
    ];
    return {
      text: lines.join("\n"),
      kb: inline([
        ...(ask ? [[this.b("⚖ Решить судьбу берега", { a: "nbC", l: ask }, o, "positive")]] : f?.r ? [[this.b("🏆 Награда эпохи", { a: "epG" }, o, "positive")]] : []),
        [this.b("🏖 Берег", { a: "nbr" }, o, "primary"), this.b("⚔ Война", { a: "wr" }, o, battleOn(now) && f && (f.h ?? 0) < WAR.hits ? "positive" : "primary")],
        [f ? this.b(`${SIDES[f.k].e} Моя сторона`, { a: "fc" }, o, "primary") : this.b("⚑ Выбрать сторону", { a: "fc" }, o, "positive"), this.b("🐲 Рейд", { a: "ra" }, o, "primary")],
        [this.b("💠 Реликвии", { a: "rl" }, o), this.b("📆 Эпоха", { a: "ep" }, o)],
      ]),
      photo: this.c.attachment("raskol"),
    };
  }

  // ---------------- новый берег ----------------

  /** Глава, по которой герой ещё не ответил. */
  pending(p: Player): number | null {
    return SHORE_CHAPTERS.find((c) => p.data.bk?.[SHORE[c.land - 11].boss.key] && !p.data.sh?.c?.[c.land])?.land ?? null;
  }

  shore(p: Player, o?: number, pre: string[] = []): View {
    if (p.level < SH.level) throw new GameError(`На новый берег пускают с ${SH.level} уровня.`);
    const open = SHORE.filter((l) => shoreOpen(p, l.id)), ask = this.pending(p), next = SHORE[open.length];
    const cur = [...open].reverse(), rows: Button[][] = [];
    for (let i = 0; i < cur.length; i += 2) rows.push(cur.slice(i, i + 2).map((l) => this.b(`${l.emoji} ${l.name}`, { a: "go", l: l.id }, o, i === 0 && l === cur[0] ? "positive" : "primary")));
    const boss = cur.find((l) => !p.data.bk?.[l.boss.key] && bossReady(p, l));
    return {
      text: [
        ...this.pre(pre), "🏖 Новый берег", "", `⚡ Энергия: ${p.data.energy}/${BALANCE.energyMax}`, `💠 Осколки: ${fmt(p.data.sh?.n ?? 0)}`, "",
        ...open.flatMap((l) => {
          const n = bossProgress(p, l), done = !!p.data.bk?.[l.boss.key];
          return [`${l.emoji} ${l.name}${done ? " ✅" : ""}`, `      ${l.about}`, `      ${n >= BALANCE.bossAfter ? `👑 ${l.boss.name} ждёт вызова` : `👑 ${done ? "Новый вызов" : "До босса"}: ${n} из ${BALANCE.bossAfter} побед`}`];
        }),
        ...(next ? [`🔒 ${next.name}`, "      откроется за победу над боссом"] : []), "",
        "Враги здесь под ваш уровень, а каждая победа приносит осколки 💠. Боссы дерутся в три фазы: на второй панцирь раскалывает только связка умений.",
      ].join("\n"),
      kb: inline([
        ...(ask ? [[this.b("⚖ Ваше решение", { a: "nbC", l: ask }, o, "positive")]] : []), ...(boss ? [[this.b(`👑 Вызвать: ${boss.boss.name}`, { a: "go", l: boss.id, b: 1 }, o, "negative")]] : []),
        ...rows, [this.b("🔥 Умения", { a: "sk" }, o), this.b("💠 Реликвии", { a: "rl" }, o)],
      ]),
      photo: this.c.attachment(`loc_${cur[0].id}`),
    };
  }

  /** Глава берега: рассказ и выбор, а после ответа - что из него вышло. */
  chapter(p: Player, id: number, o?: number): View {
    const c = SHORE_CHAPTERS.find((x) => x.land === id);
    if (!c || !p.data.bk?.[SHORE[id - 11].boss.key]) throw new GameError("Эта глава ещё впереди.");
    const x = p.data.sh?.c?.[id];
    return {
      text: [`📖 ${c.title}`, "", c.text, "", ...(x ? [`Вы решили: ${c.o[x - 1].b}`, "", c.o[x - 1].t] : [c.ask, "", "Ваш ответ услышат все: из решений героев сложится конец эпохи."])].join("\n"),
      kb: inline(x ? [[this.b("🏖 Берег", { a: "nbr" }, o, "primary"), this.b("📆 Эпоха", { a: "ep" }, o)]] : [c.o.map((q, i) => this.b(q.b, { a: "nbC", l: id, x: i + 1 }, o, i ? "primary" : "positive"))]),
      photo: this.c.attachment(`boss_${SHORE[id - 11].boss.key}`),
    };
  }
  private async decide(u: number, id: number, x: number, o?: number): Promise<View> {
    if (x !== 1 && x !== 2) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const { p, r } = await this.c.mutate(u, (p) => {
      if (!isShore(id) || !p.data.bk?.[SHORE[id - 11].boss.key]) throw new GameError("Эта глава ещё впереди.");
      if (p.data.sh?.c?.[id]) return false;
      const s = p.data.sh ??= { n: 0 };
      s.c = { ...s.c, [id]: x };
      return true;
    });
    if (r) await this.c.store.epochVote(epochOf(this.c.now()), id, x).catch((e) => console.error("epochVote", (e as Error).message));
    return { ...this.chapter(p, id, o), snack: "Летописец записал ваш ответ" };
  }

  // ---------------- реликвии ----------------

  relics(p: Player, o?: number, pre: string[] = []): View {
    const r = p.data.rl, own = relicIds.filter((x) => r?.l[x]), on = r?.on, n = p.data.sh?.n ?? 0;
    const lvl = on ? r!.l[on]! : 0, cost = relicCost(lvl);
    const rows: Button[][] = [], other = own.filter((x) => x !== on);
    for (let i = 0; i < other.length; i += 2) rows.push(other.slice(i, i + 2).map((x) => this.b(`${RELICS[x].e} ${RELICS[x].n}`, { a: "rlO", k: x }, o, "primary")));
    const show = (x: RelicId) => [`${RELICS[x].e} ${RELICS[x].n}, ${r!.l[x]} ур.`, `      ${RELICS[x].about(relicPow(x, r!.l[x]!))}`];
    const wait = relicIds.filter((x) => !own.includes(x));
    return {
      text: [
        ...this.pre(pre), "💠 Реликвии", "", "В бой берут одну. Каждая меняет сам способ драться, а не только цифры.", "", `💠 Осколки: ${fmt(n)}`, "",
        ...(on ? ["✅ С вами:", ...show(on), ...(lvl < RL.max ? [`      дальше: ${RELICS[on].about(relicPow(on, lvl + 1))}`] : ["      ✨ предел силы"]), ""] : []),
        ...(other.length ? ["🎒 В запасе:", ...other.flatMap(show), ""] : []),
        ...(wait.length ? ["🔒 Ещё не найдены:", ...wait.map((x) => `      ${RELICS[x].e} ${RELICS[x].n}: ${RELICS[x].from === "raid" ? "добыча рейдов" : SHORE[RELICS[x].land! - 11].name}`)] : ["Все реликвии у вас!"]),
      ].join("\n"),
      kb: inline([
        ...(on && lvl < RL.max ? [[this.b(`⬆ Усилить: ${cost} 💠`, { a: "rlU" }, o, n >= cost ? "positive" : "secondary")]] : []), ...rows.slice(0, 4),
        own.length ? [this.b("🏖 Берег", { a: "nbr" }, o), this.b("🐲 Рейд", { a: "ra" }, o)] : [this.b("🏖 За первой реликвией", { a: "nbr" }, o, "positive")],
      ]),
    };
  }
  private async relicUp(u: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => {
      const x = p.data.rl, on = x?.on;
      if (!x || !on) throw new GameError("Сначала найдите реликвию.");
      const l = x.l[on]!, cost = relicCost(l);
      if (l >= RL.max) throw new GameError("Эта реликвия уже на пределе силы.");
      if ((p.data.sh?.n ?? 0) < cost) throw new GameError(`Нужно ${cost} осколков 💠. Их дают берег, рейды и лавка вашей стороны.`);
      p.data.sh!.n -= cost;
      x.l[on] = l + 1;
      return `${RELICS[on].e} ${RELICS[on].n}: теперь ${l + 1} уровень!`;
    });
    return { ...this.relics(p, o, [r]), snack: "Реликвия стала сильнее" };
  }
  private async relicOn(u: number, k: RelicId, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => {
      if (p.data.battle) throw new GameError("Сначала закончите бой.");
      if (!RELICS[k] || !p.data.rl?.l[k]) throw new GameError("Этой реликвии у вас нет.");
      p.data.rl.on = k;
    });
    return { ...this.relics(p, o), snack: `С вами ${RELICS[k].n}` };
  }

  // ---------------- стороны ----------------

  private async side(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const f = p.data.fc, w = await this.state();
    if (!f) {
      return {
        text: [
          "⚑ Выберите сторону", "", "Клятву дают до конца эпохи. Любые ваши дела будут приносить стороне очки, а вам - доблесть.", "",
          ...SIDES.flatMap((s, i) => [`${s.e} ${s.n}`, `      ${s.about}`, `      сейчас ${land(landsOf(w, i))}`]), "", "Отстающей стороне помогает сам берег, так что силы всегда близки.",
        ].join("\n"),
        kb: inline(SIDES.map((s, i) => [this.b(`${s.e} ${s.n}`, { a: "fcJ", k: i }, o, "primary")])),
        photo: this.c.attachment("sides"),
      };
    }
    const s = SIDES[f.k], rk = rankOf(f.p), up = RANKS[rk + 1], t = taskOf(p), n = landsOf(w, f.k), done = t.done >= t.n && !t.ok;
    return {
      text: [
        ...this.pre(pre), `${s.e} ${s.n}`, "", `🎖 Звание: ${RANKS[rk].n}`, `⭐ Слава за эпоху: ${fmt(f.p)}`, ...(up ? [`      до звания «${up.n}» ещё ${fmt(up.at - f.p)}`] : []), `🏵 Доблесть: ${fmt(f.m)}`, "",
        `🗺 У вас ${land(n)}`, `      +${n}% опыта и золота всем своим`, "",
        "📌 Поручение дня", `${t.ok ? "✅" : done ? "🎁" : "⬜"} ${t.t}`, ...(t.ok ? [] : [`      сделано: ${Math.max(0, t.done)} из ${t.n}`, `      награда: ${WAR.task} 🏵`]), "",
        `Сегодня делами добыто ${f.n ?? 0} из ${WAR.dayCap} 🏵`,
      ].join("\n"),
      kb: inline([
        ...(done ? [[this.b("🎁 Сдать поручение", { a: "fcT" }, o, "positive")]] : []),
        ...(n && !f.tr ? [[this.b(`💰 Дань с земель: ${n * WAR.tribute} 🏵`, { a: "fcD" }, o, "positive")]] : []),
        [this.b("⚔ Война", { a: "wr" }, o, "primary"), this.b("🏪 Лавка стороны", { a: "fcS" }, o, "primary")], [this.b("🏆 Лучшие", { a: "fcL" }, o), this.b("📆 Эпоха", { a: "ep" }, o)],
      ]),
      photo: this.c.attachment(`side_${f.k}`) ?? this.c.attachment("sides"),
    };
  }
  private async joinSide(u: number, k: number, ok: boolean, o?: number): Promise<View> {
    const s = SIDES[k];
    if (!s) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (!ok) return { text: `${s.e} ${s.n}\n\n${s.about}\n\nДать клятву до конца эпохи?`, kb: inline([[this.b("✋ Клянусь", { a: "fcJ", k, ok: 1 }, o, "positive"), this.b("◀ Подумать", { a: "fc" }, o)]]) };
    const { p } = await this.c.mutate(u, (p) => join(p, k, this.c.now()));
    return { ...(await this.side(p, o, [`${s.e} Клятва дана. Добро пожаловать, ${p.name}!`])), snack: "Клятва дана" };
  }
  private async task(u: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => {
      if (!p.data.fc) throw new GameError("Сначала выберите сторону.");
      const t = taskOf(p);
      if (t.ok) throw new GameError("Поручение уже сдано. Завтра будет новое.");
      if (t.done < t.n) throw new GameError("Поручение ещё не выполнено.");
      p.data.fc.t!.ok = 1;
      p.data.fc.p += WAR.task;
      p.data.fc.m += WAR.task;
    });
    return { ...(await this.side(p, o, [`✅ Поручение сдано: +${WAR.task} 🏵`])), snack: `+${WAR.task} 🏵` };
  }
  private async tribute(u: number, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => {
      const f = p.data.fc;
      if (!f) throw new GameError("Сначала выберите сторону.");
      if (f.tr) throw new GameError("Дань за сегодня уже собрана.");
      if (!f.b) throw new GameError("У вашей стороны пока нет земель.");
      f.tr = 1;
      f.m += f.b * WAR.tribute;
      return f.b * WAR.tribute;
    });
    return { ...(await this.side(p, o, [`💰 Дань собрана: +${r} 🏵`])), snack: `+${r} 🏵` };
  }
  private shop(p: Player, o?: number, pre: string[] = []): View {
    const f = p.data.fc;
    if (!f) throw new GameError("Сначала выберите сторону.");
    const keys = Object.keys(WAR_SHOP), rk = rankOf(f.p);
    return {
      text: [
        ...this.pre(pre), `🏪 Лавка ${SIDES[f.k].of}`, "", `🏵 Доблесть: ${fmt(f.m)}`, "",
        ...keys.flatMap((k) => { const x = WAR_SHOP[k], n = x.day - (f.s?.[k] ?? 0); return [`${x.b}: ${x.cost} 🏵`, `      ${x.t}`, `      ${rk < x.rank ? `🔒 со звания «${RANKS[x.rank].n}»` : n ? `сегодня осталось: ${n}` : "на сегодня всё"}`]; }),
      ].join("\n"),
      kb: inline([0, 2].map((i) => keys.slice(i, i + 2).map((k) => this.b(WAR_SHOP[k].b, { a: "fcB", k }, o, f.m >= WAR_SHOP[k].cost && rk >= WAR_SHOP[k].rank && (f.s?.[k] ?? 0) < WAR_SHOP[k].day ? "positive" : "secondary")))),
    };
  }
  private async leaders(p: Player, o?: number): Promise<View> {
    const f = p.data.fc;
    if (!f) throw new GameError("Сначала выберите сторону.");
    const list = await this.c.store.warTop(epochOf(this.c.now()), f.k, 10);
    return {
      text: [`🏆 Лучшие ${SIDES[f.k].of}`, "", ...(list.length ? list.map((x, i) => `${i + 1}. ${x.name}, ${RANKS[rankOf(x.p)].n.toLowerCase()}: ${fmt(x.p)} ⭐`) : ["Список пуст. Первая строка может стать вашей."]), "", `Ваша слава: ${fmt(f.p)} ⭐`].join("\n"),
      kb: inline([[this.b(`${SIDES[f.k].e} Моя сторона`, { a: "fc" }, o, "primary")]]),
    };
  }

  // ---------------- карта войны ----------------

  private async map(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), w = await this.state(true), f = p.data.fc, on = battleOn(now), hits = WAR.hits - (f?.h ?? 0);
    const hot = f ? hotLand(w, f.k) : 0;
    const lines = [
      ...this.pre(pre), "🗺 Карта войны", "", on ? `🔥 Битва идёт! До конца ${span(battleWait(now) - 22 * 3_600_000)}` : `⏳ Большая битва через ${span(battleWait(now))}`, `      каждый вечер с ${WAR.from}:00 до ${WAR.to}:00 по Москве`, "",
      ...WAR_LANDS.map((n, i) => { const t = landWinner(w, i); return `${i + 1}. ${SIDES[w.owner[i]].e} ${n}${t !== w.owner[i] ? ` ← ${SIDES[t].e}` : ""}${f?.l === i ? " 📍" : ""}`; }), "",
      "Стрелка: кому земля достанется, если битва кончится сейчас.", ...(f ? ["📍 сюда идут очки ваших обычных дел."] : []),
    ];
    const nums = WAR_LANDS.map((_, i) => this.b(String(i + 1), { a: "wrL", l: i }, o, f && i === hot ? "positive" : "secondary"));
    return {
      text: lines.join("\n"),
      // десять кнопок - предел: самая горячая земля и своя позиция всегда под рукой
      kb: inline(f ? [
        [this.b(on && hits > 0 ? `⚔ В битву: ${WAR_LANDS[hot]}` : `📍 Горячее всего: ${WAR_LANDS[hot]}`, { a: "wrL", l: hot }, o, "positive")],
        [this.b("◀ Земля", { a: "wrL", l: (hot + WAR.size - 1) % WAR.size }, o), this.b("Земля ▶", { a: "wrL", l: (hot + 1) % WAR.size }, o)], [this.b(`${SIDES[f.k].e} Моя сторона`, { a: "fc" }, o, "primary")],
      ] : [[this.b("⚑ Выбрать сторону", { a: "fc" }, o, "positive")], nums.slice(0, 5)]),
      photo: this.c.attachment(on ? "warfight" : "warmap"),
    };
  }

  private async landView(p: Player, i: number, o?: number, pre: string[] = []): Promise<View> {
    if (!WAR_LANDS[i]) throw new GameError("Такой земли на карте нет.");
    const now = this.c.now(), w = await this.state(true), f = p.data.fc, own = w.owner[i], win = landWinner(w, i), on = battleOn(now), hits = WAR.hits - (f?.h ?? 0);
    const pow = [0, 1, 2].map((k) => landPower(w, i, k)), max = Math.max(1, ...pow);
    return {
      text: [
        ...this.pre(pre), `📍 ${WAR_LANDS[i]}`, "", `Держит: ${SIDES[own].e} ${SIDES[own].n}`, ...(win !== own ? [`Сейчас берёт: ${SIDES[win].e} ${SIDES[win].n}`] : ["Пока держится"]), "", "Силы сторон:",
        ...SIDES.map((s, k) => `${s.e} ${"▰".repeat(Math.round(pow[k] / max * 8)).padEnd(8, "▱")} ${fmt(Math.round(pow[k]))}`), "",
        ...(!f ? [] : on ? [hits > 0 ? `⚔ Вылазок осталось: ${hits}. Выберите, как пойти:` : "Ваши вылазки на сегодня кончились. Держим кулаки до 21:00.", ...(hits > 0 ? STANCES.map((s) => `      ${s.e} ${s.n}: ${s.t}`) : [])] : [`⏳ Битва через ${span(battleWait(now))}: ${WAR.hits} вылазок на героя.`]),
        ...(f && f.l !== i ? ["", "📍 «Мой рубеж» направит сюда очки ваших обычных дел."] : []),
      ].join("\n"),
      kb: inline([
        ...(f && on && hits > 0 ? [STANCES.map((s, k) => this.b(`${s.e} ${s.n}`, { a: "wrB", l: i, x: k }, o, "positive"))] : []),
        ...(f && f.l !== i ? [[this.b("📍 Мой рубеж", { a: "wrS", l: i }, o, "primary")]] : []),
        [this.b("◀ Земля", { a: "wrL", l: (i + WAR.size - 1) % WAR.size }, o), this.b("Земля ▶", { a: "wrL", l: (i + 1) % WAR.size }, o)], [this.b("⚔ Война", { a: "wr" }, o)],
      ]),
      photo: this.c.attachment(on ? "warfight" : "warmap"),
    };
  }
  private async front(u: number, i: number, o?: number): Promise<View> {
    if (!WAR_LANDS[i]) throw new GameError("Такой земли на карте нет.");
    const { p } = await this.c.mutate(u, (p) => {
      if (!p.data.fc) throw new GameError("Сначала выберите сторону.");
      p.data.fc.l = i;
    });
    return { ...(await this.landView(p, i, o)), snack: `Ваш рубеж: ${WAR_LANDS[i]}` };
  }

  /** Вылазка: дуэль с героем той стороны, что сильнее всех мешает. */
  private async strike(u: number, i: number, k: number, o?: number): Promise<View> {
    const now = this.c.now();
    if (!WAR_LANDS[i] || !STANCES[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (!battleOn(now)) throw new GameError(`Битва идёт каждый вечер с ${WAR.from}:00 до ${WAR.to}:00 по Москве.`);
    const me = await this.c.store.getPlayer(u), f = me?.data.fc;
    if (!me || !f) throw new GameError("Сначала выберите сторону.");
    const w = await this.state(true), rival = [0, 1, 2].filter((x) => x !== f.k).sort((a, b) => landPower(w, i, b) + (w.owner[i] === b ? 30 : 0) - landPower(w, i, a) - (w.owner[i] === a ? 30 : 0))[0];
    const foes = await this.c.store.warFoes(u, me.level, rival, 6), foe = foes[Math.floor(this.c.rng() * foes.length)];
    if (!foe) throw new GameError("Врагов на этой земле не видно. Попробуйте чуть позже.");
    const { p, r } = await this.c.mutate(u, (p) => {
      const f = p.data.fc!;
      if (p.data.battle) throw new GameError("Сначала закончите бой.");
      if ((f.h ?? 0) >= WAR.hits && !p.data.nl) throw new GameError("Ваши вылазки на сегодня кончились.");
      f.h = (f.h ?? 0) + 1;
      const his = stancePick(foe, this.c.rng), edge = stanceEdge(k, his) * STANCE.edge, sim = duelSim(p, foe, this.c.rng, [1 + edge, 1 - edge]), win = sim.winner === 0, pts = win ? WAR.win : WAR.lose;
      f.p += pts;
      f.m += pts;
      return { win, pts, his, edge, log: sim.log, paid: f.h <= WAR.hits };
    });
    if (r.paid && !p.data.nl) await this.c.store.warAdd(warDay(now), i, f.k, r.pts);
    const log = r.log.length > 5 ? [...r.log.slice(0, 2), "…", ...r.log.slice(-2)] : r.log;
    return {
      ...(await this.landView(p, i, o, [
        `⚔ Вылазка: ${WAR_LANDS[i]}`, `${SIDES[rival].e} Навстречу ${clsE(foe)} ${foe.name}, ${foe.level} ур.`, `${STANCES[k].e} ${STANCES[k].n} против ${STANCES[r.his].e} ${STANCES[r.his].n}: ${r.edge > 0 ? "вы угадали!" : r.edge < 0 ? "вас ждали" : "равные начала"}`, "",
        ...log, "", r.win ? `🏆 Победа! +${r.pts} земле и вам 🏵` : `💢 Вас оттеснили, но время выиграно: +${r.pts} 🏵`,
      ])),
      snack: r.win ? "Победа!" : "Вас оттеснили",
    };
  }

  // ---------------- рейд из лички ----------------

  async raid(p: Player, o?: number, pre: string[] = []): Promise<View> {
    if (p.level < RAID.level) throw new GameError(`В рейд берут с ${RAID.level} уровня.`);
    const now = this.c.now(), boss = raidBoss(weekId(now)), role = roleOf(p), taken = p.data.rdD === new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
    return {
      text: [
        ...this.pre(pre), `🐲 Рейд недели: ${boss.e} ${boss.n}`, "", boss.about, "", "Как пойдёт бой:", ...boss.phases.map((x, i) => `${i + 1}. ${x}`), "",
        `Ваша роль: ${ROLES[role].e} ${ROLES[role].n}`, "      🛡 танк держит удар на себе", "      💚 лекарь поднимает раненых", "      ⚔ боец бьёт сильнее всех", "",
        `⚡ Вход: ${RAID.energy}, у вас ${p.data.energy}`, taken ? "🎁 Добыча дня уже взята: сегодня рейд даст только опыт" : `🎁 Добыча: вещь от редкой, ${RAID.shards} 💠 и шанс на реликвию`, "",
        "В одиночку с вами пойдут странники. А с друзьями собирайтесь в беседе словом «рейд»: до десяти героев.",
      ].join("\n"),
      kb: inline([
        [this.b("⚔ Собрать отряд", { a: "raG" }, o, "positive")],
        (Object.keys(ROLES) as Role[]).map((r) => this.b(`${ROLES[r].e} ${ROLES[r].n}`, { a: "raR", r }, o, r === role ? "primary" : "secondary")),
        [this.b("💠 Реликвии", { a: "rl" }, o)],
      ]),
      photo: this.c.attachment(boss.key),
    };
  }
  async setRole(u: number, r: Role): Promise<Player> {
    if (!ROLES[r]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return (await this.c.mutate(u, (p) => { p.data.rr = r; })).p;
  }
  /** Добрать отряд странниками: сначала те роли, которых не хватает. */
  private async fill(team: Player[], to: number): Promise<Player[]> {
    const out = [...team], avg = Math.round(team.reduce((a, p) => a + p.level, 0) / team.length);
    const pool = (await this.c.store.npcNear(avg, 24)).filter((x) => !out.some((p) => p.id === x.id));
    while (out.length < to && pool.length) {
      const n = (r: Role) => out.filter((p) => roleOf(p) === r).length, want: Role = !n("t") ? "t" : n("h") < Math.max(1, Math.floor(to / 4)) ? "h" : "d";
      const i = Math.max(0, pool.findIndex((p) => roleOf(p) === want));
      out.push(pool.splice(i, 1)[0]);
    }
    return out;
  }

  async raidRun(ids: number[], solo: boolean, o?: number): Promise<View> {
    const now = this.c.now(), boss = raidBoss(weekId(now)), ready: Player[] = [], out: string[] = [];
    for (const id of ids) {
      try {
        ready.push((await this.c.mutate(id, (p) => {
          if (p.level < RAID.level) throw new GameError(`нужен ${RAID.level} уровень`);
          if (p.data.battle) throw new GameError("ещё в бою");
          if (p.data.energy < RAID.energy && !p.data.nl) throw new GameError("мало энергии");
          if (!p.data.nl) p.data.energy -= RAID.energy;
        })).p);
      } catch (e) {
        if (!(e instanceof GameError)) throw e;
        if (solo) throw new GameError(`В рейд пока не выйти: ${e.message}.`);
        out.push(`${(await this.c.store.getPlayer(id))?.name ?? "Герой"}: ${e.message}, остаётся в лагере`);
      }
    }
    if (!ready.length) return { text: ["🐲 Рейд не вышел из лагеря.", "", ...out].join("\n"), fresh: true };
    const team = await this.fill(ready, Math.max(RAID.min, ready.length)), res = simulateRaid(team, boss, this.c.rng);
    const lines = [`🐲 Рейд: ${boss.e} ${boss.n}`, "", "Отряд:", ...team.map((p) => `${ROLES[roleOf(p)].e} ${p.name}, ${p.level} ур.`), teamAdvice(team), "", ...res.log, "━━━━━━━━━━━━"];
    for (const h of [...ready].sort((a, b) => (res.dmg[b.id] ?? 0) - (res.dmg[a.id] ?? 0))) {
      const { r } = await this.c.mutate(h.id, (x) => raidReward(x, res.win, this.c.rng, now));
      lines.push(`👤 ${h.name}`, `   • урон: ${fmt(Math.round(res.dmg[h.id] ?? 0))}`, ...(res.heal[h.id] ? [`   • лечение: ${fmt(Math.round(res.heal[h.id]))}`] : []), ...r.map((x) => `   • ${x}`));
    }
    if (out.length) lines.push("", ...out);
    return {
      text: lines.join("\n"), snack: res.win ? "Победа!" : "Отступление", photo: this.c.attachment(boss.key),
      ...(solo ? { kb: inline([[this.b("🐲 Рейд", { a: "ra" }, o, "primary"), this.b("💠 Реликвии", { a: "rl" }, o)]]) } : { fresh: true }),
    };
  }

  // ---------------- эпоха ----------------

  private async epoch(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), e = epochOf(now), x = await this.c.store.epochView(e), f = p.data.fc, was = e > 1 ? await this.c.store.epochView(e - 1) : null;
    const lead = [0, 1, 2].sort((a, b) => x.score[b] - x.score[a]), v = x.votes[0] + x.votes[1], k = v ? Math.round(x.votes[0] / v * 100) : 50;
    return {
      text: [
        ...this.pre(pre), `📆 ${EPOCH.name} ${"I".repeat(Math.min(3, e))}`, "", `⏳ До конца ${left(epochEnd(now) - now)}`, "",
        "🏁 Кто удержит берег", "Очко за каждую землю после вечерней битвы:", ...lead.map((i, n) => `${n + 1}. ${SIDES[i].e} ${SIDES[i].n}: ${fmt(x.score[i])}`), "",
        "⚖ Чем кончится история", `🧵 сшить мир: ${k}%`, `🌅 оставить два: ${100 - k}%`, "      решают ответы в главах нового берега", "",
        ...(was ? ["📖 Прошлая эпоха", ENDINGS[was.votes[1] > was.votes[0] ? 1 : 0], SIDE_END[[0, 1, 2].sort((a, b) => was.score[b] - was.score[a])[0]], ""] : []),
        "Герои, вещи и доблесть останутся с вами. Обнулится только слава, а за звание дадут награду.",
        ...(f ? ["", `Ваше звание: ${RANKS[rankOf(f.p)].n}`] : []),
      ].join("\n"),
      kb: inline([...(f?.r ? [[this.b("🏆 Награда эпохи", { a: "epG" }, o, "positive")]] : []), [this.b("🏖 Берег", { a: "nbr" }, o, "primary"), this.b("⚔ Война", { a: "wr" }, o, "primary")]]),
      photo: this.c.attachment("raskol"),
    };
  }
  private async prize(u: number, o?: number): Promise<View> {
    const me = await this.c.store.getPlayer(u), r0 = me?.data.fc?.r;
    if (!r0) throw new GameError("Награда уже забрана.");
    const x = await this.c.store.epochView(r0.e), won = r0.k === [0, 1, 2].sort((a, b) => x.score[b] - x.score[a])[0];
    const { p, r } = await this.c.mutate(u, (p) => {
      const r = p.data.fc?.r;
      if (!r) throw new GameError("Награда уже забрана.");
      const z = epochPrize(rankOf(r.p), won);
      p.gems += z.gems;
      (p.data.sh ??= { n: 0 }).n += z.shards;
      if (z.title) p.data.xt = [...new Set([...(p.data.xt ?? []), `rs${r.k}`])];
      delete p.data.fc!.r;
      return { z, rank: RANKS[rankOf(r.p)].n };
    });
    return {
      ...(await this.epoch(p, o, ["🏆 Эпоха завершена!", `Вы закончили её в звании «${r.rank}».`, ...(won ? ["Ваша сторона удержала берег!"] : []), `• +${r.z.shards} 💠`, ...(r.z.gems ? [`• +${r.z.gems} 💎`] : []), ...(r.z.title ? ["• 🎖 памятный титул: «титулы»"] : [])])),
      snack: "Награда ваша",
    };
  }

  // ---------------- маршруты и расписание ----------------

  async route(u: number, p: Player, a: string, x: Payload, o?: number): Promise<View | null> {
    if (a.startsWith("fc") || a.startsWith("wr") || a === "rk") {
      if (p.level < WAR.level) throw new GameError(`Раскол откроется с ${WAR.level} уровня.`);
      if (p.data.fc && ["fc", "fcS", "wr", "wrL", "rk"].includes(a)) p = (await this.c.mutate(u, () => {})).p; // новый день войны
    }
    switch (a) {
      case "rk": return this.hub(p, o);
      case "nbr": return this.shore((await this.c.mutate(u, () => {})).p, o);
      case "nbC": return x.x === undefined ? this.chapter(p, Number(x.l), o) : this.decide(u, Number(x.l), Number(x.x), o);
      case "rl": return this.relics(p, o);
      case "rlO": return this.relicOn(u, String(x.k) as RelicId, o);
      case "rlU": return this.relicUp(u, o);
      case "fc": return this.side(p, o);
      case "fcJ": return this.joinSide(u, Number(x.k), !!x.ok, o);
      case "fcT": return this.task(u, o);
      case "fcD": return this.tribute(u, o);
      case "fcS": return this.shop(p, o);
      case "fcB": {
        const { p: q, r } = await this.c.mutate(u, (q) => warBuy(q, String(x.k), this.c.rng));
        return { ...this.shop(q, o, [`✅ Куплено: ${r}`]), snack: "Куплено" };
      }
      case "fcL": return this.leaders(p, o);
      case "wr": return this.map(p, o);
      case "wrL": return this.landView(p, Number(x.l), o);
      case "wrS": return this.front(u, Number(x.l), o);
      case "wrB": return this.strike(u, Number(x.l), Number(x.x), o);
      case "ra": return this.raid((await this.c.mutate(u, () => {})).p, o);
      case "raR": return { ...(await this.raid(await this.setRole(u, String(x.r) as Role), o)), snack: `Ваша роль: ${ROLES[String(x.r) as Role].n}` };
      case "raG": return this.raidRun([u], true, o);
      case "ep": return this.epoch(p, o);
      case "epG": return this.prize(u, o);
      default: return null;
    }
  }

  /** Раз в 10 минут: странники воюют понемногу, а после 21:00 закрывается день и земли меняют хозяев. */
  async sweep(npc: boolean): Promise<string[]> {
    const now = this.c.now(), out: string[] = [], was = warDay(now - DAY), e = epochOf(now - 3_600_000 * 3);
    const w = await this.c.store.warState(was, e);
    if (!w.closed) {
      const owner = WAR_LANDS.map((_, i) => landWinner(w, i)), n = owner.filter((x, i) => x !== w.owner[i]).length;
      if (await this.c.store.warClose(was, e, owner)) out.push(`война: день закрыт, земель сменило хозяев ${n}`);
      this.war = null;
    }
    if (npc) {
      const st = await this.c.store.warState(warDay(now), epochOf(now)), rng = this.c.rng;
      for (let i = 0; i < 6; i++) {
        const k = i % 3;
        await this.c.store.warAdd(warDay(now), rng() < 0.5 ? hotLand(st, k) : Math.floor(rng() * WAR.size), k, 3 + Math.floor(rng() * (battleOn(now) ? 20 : 7)));
      }
    }
    return out;
  }
}
