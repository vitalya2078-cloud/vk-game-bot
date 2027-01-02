// Общий питомец беседы: кормят все вместе, он растёт и дерётся с питомцами других бесед.

import { CLASSES } from "./content.ts";
import { GameError, Player, Rng } from "./engine.ts";
import type { ChatGames } from "./chatgames.ts";
import { wait } from "./chatgames.ts";
import { plural } from "./foes.ts";
import { mskDay, questReward } from "./progress.ts";
import type { Store } from "./store.ts";
import { bar, btn, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

/** msgCap - очков роста за сообщения в день (база считает их сама, c_pulse_pet; за игры +3 в c_spark_win), per - очков на 1 опыта,
 *  bored и sad - через сколько часов тишины питомец скучает и грустит. */
export const CP = { perDay: 3, good: 4, bad: 1, need: 3, gapMin: 180, win: 12, lose: 5, prize: 0.3, daily: 2, fed: 0.6, msgCap: 150, per: 10, bored: 6, sad: 24 };
/** n - имя, k - кто вылупился, f - кто сколько кормил сегодня, m - чего хочет (подсказка по счёту кормёжек), w и l - победы и поражения, t - когда дрался,
 *  mc - сколько очков роста от разговоров и игр (mx в базе) уже превращено в опыт. */
export interface PetState { n: string; k: string; f?: { d: string; u: Record<string, number> }; m: number; w: number; l: number; t?: number; mc?: number }
/** mx - очки роста от разговоров и игр, их пишет только база; seen - последнее засчитанное сообщение беседы. */
export interface PetRow { peer_id: number; lvl: number; xp: number; state: PetState; version: number; mx?: number; seen?: number | null }

/** Вид зверя по стадиям: яйцо, малыш, взрослый, легенда. */
export const KINDS: Record<string, { n: string; e: string[] }> = {
  drake: { n: "Уголёк", e: ["🥚", "🦎", "🐲", "🐉"] }, wolf: { n: "Буран", e: ["🥚", "🐶", "🐺", "🐺"] },
  owl: { n: "Полночь", e: ["🥚", "🐥", "🦉", "🦅"] }, bear: { n: "Валун", e: ["🥚", "🐻", "🐻", "🐻‍❄"] },
};
const STAGE = [1, 2, 6, 12], STAGE_N = ["яйцо", "малыш", "взрослый", "легенда"];
export const FOODS = [
  { b: "🍖 Мясо", like: "принюхивается к костру", no: "от мяса воротит нос" },
  { b: "🐟 Рыба", like: "смотрит в сторону реки", no: "фыркает на рыбу" },
  { b: "🍓 Ягоды", like: "роет носом у кустов", no: "ягоды выплёвывает" },
];
export const petLvl = (xp: number) => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 12));
export const petStage = (lvl: number) => STAGE.filter((x) => lvl >= x).length - 1;
export const petPic = (k: string, lvl: number) => (KINDS[k] ?? KINDS.drake).e[petStage(lvl)];
const from = (lvl: number) => 12 * (lvl - 1) ** 2;
const hash = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
/** Чего зверь хочет сейчас и что об этом видно: иногда прямо, чаще - чего он точно не хочет. */
export function craving(peer: number, m: number): { want: number; tip: string } {
  const h = hash(`cp${peer}:${m}`), want = h % 3;
  return { want, tip: (h >>> 4) % 3 === 0 ? FOODS[want].like : FOODS[(want + 1 + ((h >>> 7) % 2)) % 3].no };
}
export const petNew = (peer: number): PetState => {
  const k = Object.keys(KINDS)[hash(`kind${peer}`) % 4];
  return { n: KINDS[k].n, k, m: 0, w: 0, l: 0 };
};
export const fedToday = (s: PetState, day: string) => (s.f?.d === day ? Object.values(s.f.u).reduce((a, b) => a + b, 0) : 0);

/** Покормить. Угадал - растёт быстрее. */
export function petFeed(r: PetRow, u: number, food: number, day: string): { ok: boolean; up: boolean; left: number } {
  const s = r.state;
  if (!FOODS[food]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (s.f?.d !== day) s.f = { d: day, u: {} };
  const n = s.f.u[u] ?? 0;
  if (n >= CP.perDay) throw new GameError("Из ваших рук сегодня уже не ест. Пусть покормят друзья!");
  s.f.u[u] = n + 1;
  const ok = craving(r.peer_id, s.m).want === food, was = r.lvl;
  s.m++;
  r.xp += ok ? CP.good : CP.bad;
  r.lvl = petLvl(r.xp);
  return { ok, up: r.lvl > was, left: CP.perDay - n - 1 };
}
/** Очки роста от разговоров и игр - в опыт: по CP.per очков за единицу. Сколько опыта добавилось. */
export function petAbsorb(r: PetRow): number {
  const s = r.state, have = Math.max(0, (r.mx ?? 0) - (s.mc ?? 0)), g = Math.floor(have / CP.per);
  if (g <= 0) return 0;
  s.mc = (s.mc ?? 0) + g * CP.per;
  r.xp += g;
  r.lvl = petLvl(r.xp);
  return g;
}
/** Настроение по тишине в беседе. */
export function petMood(seen: number | null | undefined, now: number): { e: string; t: string; sad: boolean } {
  if (!seen) return { e: "🥚", t: "ждёт первых разговоров: растёт от сообщений беседы", sad: false };
  const h = (now - seen) / 3_600_000;
  if (h < CP.bored) return { e: "😊", t: "весел: беседа живая", sad: false };
  if (h < CP.sad) return { e: "🥱", t: "скучает: давно никто не писал", sad: false };
  const d = Math.floor(h / 24);
  return { e: "😢", t: `грустит: беседа молчит ${d} ${plural(d, "день", "дня", "дней")}`, sad: true };
}
/** Беседа ожила после тишины: одна строка в беседу. */
export function petBack(x: { gap: number; lvl: number; n: string; k: string }): string {
  const d = Math.max(1, Math.floor(x.gap / 86_400));
  return `🐾 ${petPic(x.k, x.lvl)} ${x.n || "Питомец"} ${d > 1 ? `${d} ${plural(d, "день", "дня", "дней")} грустил` : "весь день скучал"}, а теперь снова весел: беседа ожила! Покормить: «питомец».`;
}

/** Шанс победить: уровень решает, а сытость помогает. */
export function petChance(a: { lvl: number; fed: number }, b: { lvl: number; fed: number }): number {
  const p = (x: { lvl: number; fed: number }) => 6 + x.lvl + Math.min(10, x.fed) * CP.fed;
  return p(a) ** 2 / (p(a) ** 2 + p(b) ** 2);
}

export class ChatPet {
  constructor(private d: { store: Store; games: ChatGames; rng: Rng; now: () => number; mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>; title(peer: number): Promise<string> }) {}

  private row(peer: number): Promise<PetRow> {
    return this.d.store.petGet(peer, petNew(peer));
  }
  /** Перечитать, изменить, записать, если никто не опередил. */
  private async change<R>(peer: number, fn: (r: PetRow) => R): Promise<{ r: PetRow; x: R }> {
    for (let i = 0; i < 6; i++) {
      const r = await this.row(peer);
      petAbsorb(r);
      const x = fn(r);
      if (await this.d.store.petSave(r)) return { r, x };
    }
    throw new GameError("Все кормят сразу. Попробуйте ещё раз.");
  }

  async view(peer: number, pre: string[] = [], row?: PetRow): Promise<View> {
    const r = row ?? await this.row(peer), s = r.state, now = this.d.now(), fed = fedToday(s, mskDay(now)), ready = !s.t || now - s.t >= CP.gapMin * 60_000;
    if (!row) petAbsorb(r); // показать с опытом от разговоров; запишется при первой кормёжке
    const a = from(r.lvl), b = from(r.lvl + 1), t = await this.d.store.petTop(peer, 0), mood = petMood(r.seen, now);
    return {
      card: "pet",
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
        `${petPic(s.k, r.lvl)} ${s.n}, питомец беседы`, `${STAGE_N[petStage(r.lvl)]}, ${r.lvl} уровень`, `${bar(r.xp - a, b - a)} ${r.xp - a}/${b - a}`, "",
        `${mood.e} ${s.n} ${mood.t}`,
        `🍽 Покормлен сегодня: ${fed} ${plural(fed, "раз", "раза", "раз")}`, `⚔ Победы: ${s.w}, поражения: ${s.l}`, ...(t.rank ? [`🏆 Место среди бесед: ${t.rank} из ${t.total}`] : []), "",
        `👀 ${s.n} ${craving(peer, s.m).tip}.`, "", `Угадайте угощение: у каждого ${CP.perDay} в день. Растёт и сам: от разговоров в беседе и игр.`,
        fed < CP.need ? `В бой пойдёт, когда покормят ${CP.need} раза.` : ready ? "Рвётся в бой!" : `Отдыхает после боя ещё ${wait(Math.ceil((s.t! + CP.gapMin * 60_000 - now) / 1000))}.`,
      ].join("\n"),
      kb: inline([FOODS.map((f, i) => btn.cb(f.b, { a: "cpx", x: "f", k: i, m: s.m }, "primary")), [...(fed >= CP.need && ready ? [btn.cb("⚔ В бой!", { a: "cpx", x: "b" }, "negative")] : []), btn.cb("🏆 Лучшие", { a: "cpx", x: "t" })]]),
    };
  }

  async press(u: number, peer: number, x: string, k: number, m: number): Promise<View> {
    if (x === "t") return this.top(peer);
    if (x === "b") return this.fight(peer);
    const day = mskDay(this.d.now());
    const { r, x: f } = await this.change(peer, (r) => {
      if (r.state.m !== m) throw new GameError("Его только что покормили. Посмотрите, чего он хочет теперь.");
      return petFeed(r, u, k, day);
    });
    const me = await this.d.store.getPlayer(u), who = me ? `${CLASSES[me.cls].emoji} ${me.name}` : "🔰 Гость";
    const say = [f.ok ? `😋 ${who} угадывает! +${CP.good} к росту` : `😐 ${who} кормит, но без восторга. +${CP.bad} к росту`];
    if (f.up) say.push(petStage(r.lvl) > petStage(r.lvl - 1) ? (r.lvl === STAGE[1] ? `🐣 Скорлупа треснула! Встречайте: ${petPic(r.state.k, r.lvl)} ${r.state.n}` : `🌟 ${r.state.n} вырос: теперь ${petPic(r.state.k, r.lvl)} ${STAGE_N[petStage(r.lvl)]}!`) : `🎉 Новый уровень: ${r.lvl}`);
    return { ...(await this.view(peer, say, r)), snack: `${f.ok ? "В точку!" : "Съедено."} Угощений у вас: ${f.left}` };
  }

  private async fight(peer: number): Promise<View> {
    const now = this.d.now(), day = mskDay(now), me = await this.row(peer), foe = await this.d.store.petFoe(peer, me.lvl);
    const wild: PetRow = { peer_id: 0, lvl: Math.max(1, me.lvl), xp: 0, state: { n: "Дикий вепрь", k: "", m: 0, w: 0, l: 0 }, version: 0 }, f = foe ?? wild;
    const p = petChance({ lvl: me.lvl, fed: fedToday(me.state, day) }, { lvl: f.lvl, fed: foe ? fedToday(foe.state, day) : 4 }), win = this.d.rng() < p;
    const { r } = await this.change(peer, (r) => {
      if (fedToday(r.state, day) < CP.need) throw new GameError("На голодный желудок не дерётся.");
      if (r.state.t && now - r.state.t < CP.gapMin * 60_000) throw new GameError("Ещё отдыхает после боя.");
      r.state.t = now;
      r.state[win ? "w" : "l"]++;
      r.xp += win ? CP.win : CP.lose;
      r.lvl = petLvl(r.xp);
    });
    const a = `${petPic(r.state.k, r.lvl)} ${r.state.n}`, b = `${foe ? petPic(f.state.k, f.lvl) : "🐗"} ${f.state.n}`, close = Math.abs(p - 0.5) < 0.1;
    const say = [
      `⚔ ${a} против ${b}`, ...(foe ? [`      беседа «${await this.d.title(foe.peer_id)}»`] : []), "",
      win ? (close ? "Долго кружили, никто не уступал. Решил один прыжок." : "Соперник отступал с первой минуты.") : close ? "Не хватило самую малость." : "Соперник оказался крупнее и злее.", "",
      win ? `🏆 ${r.state.n} победил! +${CP.win} к росту` : `💢 ${r.state.n} проиграл, но стал опытнее: +${CP.lose} к росту`,
    ];
    if (win) {
      let n = 0;
      for (const u of Object.keys(r.state.f?.u ?? {}).map(Number).slice(0, 20)) {
        if (!(await this.d.store.getPlayer(u))) continue;
        n += await this.d.mutate(u, (q) => {
          if (!this.d.games.take(q, "p", CP.daily)) return 0;
          q.gold += Math.round(questReward(q.level).gold * CP.prize);
          return 1;
        }).then((x) => x.r).catch((e) => (console.error("pet prize", u, e), 0));
      }
      if (n) say.push(`🪙 Золото получили все, кто кормил сегодня: ${fmt(n)}`);
    }
    return { ...(await this.view(peer, say, r)), snack: win ? "Победа!" : "Поражение…" };
  }

  private async top(peer: number): Promise<View> {
    const t = await this.d.store.petTop(peer, 8), names = await Promise.all(t.top.map((x) => this.d.title(x.peer)));
    return {
      card: "pet",
      text: ["🏆 Лучшие питомцы бесед", "", ...(t.top.length ? t.top.map((x, i) => `${x.rank}. ${petPic(x.k, x.lvl)} ${x.n}, ${x.lvl} уровень${x.peer === peer ? " ← ваш" : ""}\n      ${names[i]}`) : ["Пока никто никого не покормил."]), ...(t.rank > 8 ? ["", `Ваш: ${t.rank} из ${t.total}`] : [])].join("\n"),
      kb: inline([[btn.cb("🐾 К питомцу", { a: "cgm", k: "pet" }, "primary")]]),
    };
  }

  async rename(peer: number, name: string): Promise<View> {
    const n = name.trim().replace(/\s+/g, " ");
    if (!/^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9 -]{1,15}$/.test(n)) throw new GameError("Имя питомца: 2-16 букв. Пример: «Эль, назвать питомца Уголёк».");
    const { r } = await this.change(peer, (r) => { r.state.n = n; });
    return this.view(peer, [`✏ Теперь его зовут ${n}. Кажется, доволен.`], r);
  }
}
