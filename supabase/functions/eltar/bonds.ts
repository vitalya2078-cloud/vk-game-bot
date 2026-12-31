// Игра вместе: поход вдвоём, наставник и ученик, семья, личные итоги недели.

import { closer, NEAR } from "./glue.ts";
import { humanOnly, isNpc } from "./npc.ts";
import { byName } from "./foes.ts";
import { addXp, counter, free, GameError, Player, tierForLevel } from "./engine.ts";
import { dungeonReward, simulateDungeon } from "./party.ts";
import { DUNGEON } from "./meta2.ts";
import { weekId } from "./event.ts";
import { mskDay, questReward } from "./progress.ts";
import type { CounterKey } from "./meta.ts";
import { SWEAR_RE } from "./meta.ts";
import { who } from "./social.ts";
import type { SocialCtx } from "./social.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;

export const DUO = { daily: 3, energy: 10, hours: 6, bond: 2, bondMax: 20, over: 5, maxIn: 5 };
export const MENTOR = { from: 30, below: 15, max: 3, marks: [10, 20, 30], xp: 10, maxIn: 5 };
export const FAMILY = { max: 10, kid: 3, per: 8 };

export const BOND_WORDS: Record<string, string> = { "вдвоем": "duo", "вдвоём": "duo", "напарник": "duo", "наставник": "mn", "ученик": "mn", "ученики": "mn", "семья": "fam", "очаг": "fam", "неделя": "wk", "аукцион": "auc", "торги": "auc" };

// ================= правила =================

/** Близость с напарником: каждый поход вместе +2% золота, до +20%. */
export const bondOf = (p: Player, id: number) => Math.min(DUO.bondMax, (p.data.bond?.[id] ?? 0) * DUO.bond);
export const duoLeft = (p: Player, now: number) => free(p) ? DUO.daily : DUO.daily - (p.data.duo?.d === mskDay(now) ? p.data.duo.n : 0);
/** Живые приглашения в поход. */
export const duoCalls = (p: Player, now: number) => Object.entries(p.data.duoIn ?? {}).filter(([, t]) => now - t < DUO.hours * HOUR).map(([u]) => Number(u));

/** Ученик дошёл до новой ступени и ещё не забрал награду. */
export const mentorReady = (p: Player) => !!p.data.men && !p.data.men.own && p.data.men.g < MENTOR.marks.length && p.level >= MENTOR.marks[p.data.men.g];

export const famLevel = (fx: number) => Math.min(FAMILY.max, 1 + Math.floor(Math.sqrt(fx / FAMILY.per)));
export const famNeed = (lvl: number) => FAMILY.per * (lvl - 1) ** 2;

const WEEK_KEYS: [CounterKey, string][] = [["kills", "⚔ Побед в боях"], ["bosses", "👑 Боссов"], ["quests", "📜 Заданий"], ["arenaWin", "🏟 Побед на арене"], ["wb", "🐲 Ударов по мировому боссу"], ["gather", "⛏ Промыслов"]];

/** Новая неделя: прошлую откладываем для итогов, точку отсчёта сдвигаем. */
export function weekRoll(p: Player, now: number): void {
  const id = weekId(now), w = p.data.wk;
  if (w?.i === id) return;
  if (w) p.data.wkp = { i: w.i, ...weekDiff(p) };
  p.data.wk = { i: id, l: p.level, c: Object.fromEntries(WEEK_KEYS.map(([k]) => [k, counter(p, k)])) };
}

export function weekDiff(p: Player): { l: number; c: Partial<Record<CounterKey, number>> } {
  const w = p.data.wk;
  return { l: Math.max(0, p.level - (w?.l ?? p.level)), c: Object.fromEntries(WEEK_KEYS.map(([k]) => [k, Math.max(0, counter(p, k) - (w?.c[k] ?? counter(p, k)))])) };
}

export function weekLines(d: { l: number; c: Partial<Record<CounterKey, number>> }): string[] {
  return [...(d.l ? [`📈 Новых уровней: ${d.l}`] : []), ...WEEK_KEYS.filter(([k]) => d.c[k]).map(([k, t]) => `${t}: ${fmt(d.c[k]!)}`)];
}

// ================= экраны =================

export interface Family { peer_id: number; a: number; b: number; since: string; fx: number; da: string | null; db: string | null; kid: { n: string; at: string } | null; done?: boolean; both?: boolean }

export class Bonds {
  constructor(private c: SocialCtx & { owner?: () => Promise<number> }) {}

  /** Хозяин берёт себе наставника на любом уровне: без ступеней и наград, уйти и выбрать другого можно всегда. */
  private async own(u: number): Promise<boolean> { return !!this.c.owner && (await this.c.owner()) === u; }

  async route(u: number, p: Player, a: string, x: Record<string, unknown>): Promise<View | null> {
    const t = Number(x.t);
    switch (a) {
      case "duo": return this.duo(p);
      case "duA": return this.call(u, t);
      case "duY": return this.go(u, t);
      case "duN": {
        await this.c.mutate(u, (q) => { delete q.data.duoIn?.[t]; });
        return { text: "Приглашение отклонено.", snack: "Отклонено" };
      }
      case "mn": return this.mentor(p);
      case "mnQ": return this.ask(u, t);
      case "mnA": return this.adopt(u, t);
      case "mnD": {
        await this.c.mutate(u, (q) => { q.data.menIn = (q.data.menIn ?? []).filter((i) => i !== t); });
        return { text: "Просьба отклонена.", snack: "Отклонено" };
      }
      case "mnG": return this.mark(u);
      case "mnX": return this.leave(u, Number(x.y));
      case "fam": case "faC": return this.familyPress(u, a);
      case "wk": return this.week((await this.c.mutate(u, () => {})).p);
      default: return null;
    }
  }

  private tell(to: number, text: string, rows: Button[][] = []): Promise<boolean> {
    return this.c.sendView(to, { text, ...(rows.length ? { kb: inline(rows) } : {}) }).then(() => true, (e) => (console.error("bond notify", to, (e as Error).message), false));
  }
  private async load(ids: number[]): Promise<Player[]> {
    return (await Promise.all(ids.map((id) => this.c.store.getPlayer(id)))).filter((x): x is Player => !!x && !x.banned);
  }
  private grid(b: Button[]): Button[][] {
    const rows: Button[][] = [];
    for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
    return rows;
  }

  // ---------------- поход вдвоём ----------------

  private async duo(p: Player, pre: string[] = []): Promise<View> {
    const now = this.c.now(), calls = await this.load(duoCalls(p, now).slice(0, 2));
    const fam = await this.c.store.family(p.id), mate = fam ? (fam.a === p.id ? fam.b : fam.a) : 0;
    const fr = (await this.load([...new Set([...(mate ? [mate] : []), ...(p.data.fr ?? [])])])).filter((f) => !calls.some((q) => q.id === f.id));
    const list = fr.sort((a, b) => bondOf(p, b.id) - bondOf(p, a.id) || b.level - a.level).slice(0, calls.length ? 4 : 6);
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
        "👬 Поход вдвоём", "", "Позовите друга в подземелье. Он ответит, когда сможет, и бой пройдёт сразу для обоих.", "",
        `⚡ Энергия: ${DUO.energy} с каждого`, `📅 Походов сегодня: ${free(p) ? "без счёта" : `${duoLeft(p, now)} из ${DUO.daily}`}`,
        `💞 Близость: +${DUO.bond}% золота за каждый поход вместе, до +${DUO.bondMax}%`, "",
        ...(calls.length ? ["📨 Вас зовут:", ...calls.map((f) => `• ${who(f)}`), ""] : []),
        ...(list.length ? ["Кого позвать:", ...list.map((f) => `• ${who(f)}${bondOf(p, f.id) ? `, +${bondOf(p, f.id)}%` : ""}`)] : calls.length ? [] : ["Друзей пока нет. Добавить: «дружить 12», где 12 - ID игрока."]),
      ].join("\n"),
      kb: inline([
        ...calls.map((f) => [btn.cb(`⚔ Идти: ${f.name}`.slice(0, 28), { a: "duY", t: f.id }, "positive")]),
        ...this.grid(list.map((f) => btn.cb(f.name.slice(0, 13), { a: "duA", t: f.id }, "primary"))),
        [btn.cb("👥 Мои друзья", { a: "fr" })],
      ]),
    };
  }

  private async pair(u: number, to: number): Promise<{ me: Player; he: Player }> {
    if (u === to) throw new GameError("Нужен напарник.");
    const [me, he] = await Promise.all([this.c.store.getPlayer(u), this.c.store.getPlayer(to)]);
    if (!me || !he || he.banned) throw new GameError("У этого игрока нет героя.");
    if (!me.data.fr?.includes(to)) {
      const f = await this.c.store.family(u);
      if (!f || (f.a !== to && f.b !== to)) throw new GameError("Вдвоём ходят друзья и супруги. Сначала «дружить».");
    }
    return { me, he };
  }

  private async call(u: number, to: number): Promise<View> {
    const now = this.c.now(), { me, he } = await this.pair(u, to);
    if (duoCalls(me, now).includes(to)) return this.go(u, to); // он уже зовёт нас
    if (duoLeft(me, now) <= 0) throw new GameError("На сегодня походы вдвоём закончились.");
    if (duoLeft(he, now) <= 0) throw new GameError(`${he.name} сегодня уже находился. Завтра снова можно.`);
    if (me.data.energy < DUO.energy && !free(me)) throw new GameError(`Нужно ${DUO.energy} ⚡.`);
    const { r: fresh } = await this.c.mutate(to, (p) => {
      if (p.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас приглашения.");
      const live = Object.fromEntries(duoCalls(p, now).map((i) => [i, p.data.duoIn![i]]));
      if (live[u]) return false;
      if (Object.keys(live).length >= DUO.maxIn) throw new GameError(`${he.name}: слишком много приглашений, попробуйте позже.`);
      p.data.duoIn = { ...live, [u]: now };
      return true;
    }, true);
    if (isNpc(to)) { // бот отвечает сразу: идём
      await this.c.mutate(u, (p) => { p.data.duoIn = { ...p.data.duoIn, [to]: now }; });
      return this.go(u, to);
    }
    if (fresh && !(await this.tell(to, `👬 ${who(me)} зовёт вас в поход вдвоём!\n\n⚡ Энергия: ${DUO.energy}\nПриглашение действует ${DUO.hours} часов.`,
      [[btn.cb("⚔ Идём!", { a: "duY", t: u }, "positive"), btn.cb("❌ Не сейчас", { a: "duN", t: u })]]))) {
      await this.c.mutate(to, (p) => { delete p.data.duoIn?.[u]; }, true).catch(() => {});
      throw new GameError(`${he.name} закрыл мне личные сообщения, позвать не выйдет.`);
    }
    return { ...(await this.duo(me, [fresh ? `📨 Приглашение отправлено: ${he.name}` : `📨 ${he.name} уже получил приглашение`])), snack: "Ждём ответа" };
  }

  private async go(u: number, from: number): Promise<View> {
    const now = this.c.now(), day = mskDay(now);
    await this.pair(u, from);
    const pay = (id: number, other: number, taker: boolean) => this.c.mutate(id, (p) => {
      if (taker && !duoCalls(p, now).includes(other)) throw new GameError("Приглашение уже не действует.");
      if (duoLeft(p, now) <= 0) throw new GameError(`${p.name}: походы вдвоём на сегодня закончились.`);
      if (p.data.battle) throw new GameError(`${p.name} сейчас в бою. Попробуйте чуть позже.`);
      if (p.data.energy < DUO.energy) throw new GameError(`${p.name}: мало энергии, нужно ${DUO.energy} ⚡.`);
      if (!free(p)) p.data.energy -= DUO.energy;
      p.data.duo = { d: day, n: (p.data.duo?.d === day ? p.data.duo.n : 0) + 1 };
      if (taker) delete p.data.duoIn![other];
    }, !taker).then((x) => x.p);
    const me = await pay(u, from, true);
    let he: Player;
    try {
      he = await pay(from, u, false);
    } catch (e) {
      // напарник не может: возвращаем всё, приглашение остаётся
      await this.c.mutate(u, (p) => {
        if (!free(p)) p.data.energy += DUO.energy;
        if (p.data.duo) p.data.duo.n--;
        p.data.duoIn = { ...p.data.duoIn, [from]: now };
      });
      throw e;
    }
    const res = simulateDungeon([me, he], this.c.rng);
    const avg = Math.round((me.level + he.level) / 2) + 2;
    const got: string[] = [];
    for (const [p, o] of [[me, he], [he, me]] as const) {
      const { r } = await this.c.mutate(p.id, (x) => {
        const lvl = Math.min(avg, x.level + DUO.over); // слабому не платим как сильному
        const paid = (x.data.duo?.d === day ? x.data.duo.n : 0) <= DUO.daily;
        const text = dungeonReward(x, res.win, lvl, tierForLevel(lvl), this.c.rng, now, paid);
        const plus = Math.round((30 + lvl * 14) * (res.win ? 1 : 0.3) * bondOf(x, o.id) / 100) * (paid ? 1 : 0);
        x.gold += plus;
        x.data.bond = { ...x.data.bond, [o.id]: (x.data.bond?.[o.id] ?? 0) + 1 };
        return `${text}${plus ? `\n   • +${fmt(plus)} 🪙 за близость` : ""}`;
      }, p.id !== u);
      got.push(`👤 ${p.name}: урон ${fmt(res.dmg[p.id] ?? 0)}\n${r}`);
    }
    const text = ["👬 Поход вдвоём", "", ...res.log, "", res.win ? `🏆 ${res.boss.name} ${byName(res.boss.name, "повержен")} за ${res.rounds} раундов!` : `💀 Пришлось отступить. У босса осталось ${Math.round(res.boss.hp / res.boss.maxHp * 100)}% здоровья.`, "", got[0], "", got[1]].join("\n");
    const kb = (id: number) => [[btn.cb("⚔ Позвать ещё раз", { a: "duA", t: id }, "positive")], [btn.cb("👬 Вдвоём", { a: "duo" })]];
    await this.tell(from, text, kb(u));
    return { text, kb: inline(kb(from)), snack: res.win ? "Победа!" : "Отступление" };
  }

  // ---------------- наставник ----------------

  private marks(p: Player): string[] {
    return MENTOR.marks.map((l, i) => `${i < p.data.men!.g ? "✅" : p.level >= l ? "🎁" : "▫"} ${l} уровень: золото и ${i + 1} 💎 обоим`);
  }

  private async mentor(p: Player, pre: string[] = []): Promise<View> {
    const lines = [...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []), "🎓 Наставник и ученик", ""], rows: Button[][] = [];
    const men = p.data.men, own = await this.own(p.id);
    if (own && men?.own) {
      const [m] = await this.load([men.id]);
      lines.push(`👨‍🏫 Ваш наставник: ${m ? who(m) : "покинул мир"}`, "");
      if (m) rows.push([btn.cb("✉ Спросить совета", { a: "pmR", t: m.id }, "primary")]);
      rows.push([btn.cb("🚪 Уйти от наставника", { a: "mnX" })]);
    } else if (own) {
      const can = (await this.load(p.data.fr ?? [])).filter((f) => f.level >= MENTOR.from).slice(0, 4);
      lines.push("👨‍🏫 Выберите себе наставника: «наставник 12», где 12 - его ID.", "");
      rows.push(...this.grid(can.map((f) => btn.cb(f.name.slice(0, 13), { a: "mnQ", t: f.id }, "primary"))));
    }
    if (men && !men.own && men.g < MENTOR.marks.length) {
      const [m] = await this.load([men.id]);
      lines.push(`👨‍🏫 Ваш наставник: ${m ? who(m) : "покинул мир"}`, `✨ Пока вы ученик: +${MENTOR.xp}% опыта`, "", "Ступени:", ...this.marks(p));
      if (mentorReady(p)) rows.push([btn.cb("🎁 Забрать награду", { a: "mnG" }, "positive")]);
      if (m) rows.push([btn.cb("✉ Спросить совета", { a: "pmR", t: m.id }, "primary")]);
      rows.push([btn.cb("🚪 Уйти от наставника", { a: "mnX" })]);
    } else if (p.level >= MENTOR.from || p.data.rb) {
      const stu = await this.load(p.data.stu ?? []), ask = await this.load((p.data.menIn ?? []).slice(0, 3));
      lines.push(`Вы опытный герой и можете взять до ${MENTOR.max} учеников.`, "Ученик растёт, и награды получаете вы оба: на 10, 20 и 30 уровне.", "",
        `📚 Ученики: ${stu.length}/${MENTOR.max}`, ...stu.map((s) => `• ${who(s)}`));
      if (ask.length) lines.push("", "📨 Просятся в ученики:", ...ask.map((s) => `• ${who(s)}`));
      rows.push(...ask.map((s) => [btn.cb(`✅ ${s.name}`.slice(0, 13), { a: "mnA", t: s.id }, "positive"), btn.cb("❌ Отказать", { a: "mnD", t: s.id })]));
      if (!stu.length && !ask.length) lines.push("", `Новичок до ${MENTOR.below} уровня пишет боту «наставник ${p.num ?? 12}», и просьба придёт вам.`);
    } else if (p.level < MENTOR.below && !men) {
      const can = (await this.load(p.data.fr ?? [])).filter((f) => f.level >= MENTOR.from).slice(0, 6);
      lines.push("Опытный герой поможет освоиться, а вы оба получите награды.", "", `✨ Пока вы ученик: +${MENTOR.xp}% опыта`, "🎁 Золото и 💎 на 10, 20 и 30 уровне", "",
        can.length ? "Кого попросить:" : `Попросите героя с ${MENTOR.from} уровня: «наставник 12», где 12 - его ID.`);
      rows.push(...this.grid(can.map((f) => btn.cb(f.name.slice(0, 13), { a: "mnQ", t: f.id }, "primary"))));
    } else lines.push(men ? "Вы прошли весь путь ученика." : `В ученики берут до ${MENTOR.below} уровня.`, `С ${MENTOR.from} уровня сможете сами стать наставником.`);
    rows.push([btn.cb("👥 Люди", { a: "cat", c: "soc" })]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async ask(u: number, to: number): Promise<View> {
    if (u === to) throw new GameError("Себя учить не выйдет.");
    humanOnly(to);
    const [me, he] = await Promise.all([this.c.store.getPlayer(u), this.c.store.getPlayer(to)]);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (!he || he.banned) throw new GameError("У этого игрока нет героя.");
    const own = await this.own(u);
    if (own && me.data.men?.own) throw new GameError("Наставник у вас уже есть. Сначала уйдите от него: «наставник».");
    if (me.data.men && !own) throw new GameError("Наставник у вас уже был.");
    if (own && me.data.stu?.includes(to)) throw new GameError("Это ваш ученик.");
    if (!own && (me.level >= MENTOR.below || me.data.rb)) throw new GameError(`В ученики берут до ${MENTOR.below} уровня.`);
    if (he.level < MENTOR.from && !he.data.rb) throw new GameError(`Наставником становятся с ${MENTOR.from} уровня.`);
    const { r } = await this.c.mutate(to, (p) => {
      if (p.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас просьбы.");
      if ((p.data.stu?.length ?? 0) >= MENTOR.max) throw new GameError("У этого наставника нет свободных мест.");
      if (p.data.menIn?.includes(u)) return false;
      p.data.menIn = [...(p.data.menIn ?? []), u].slice(-MENTOR.maxIn);
      return true;
    }, true);
    if (r) await this.tell(to, `🎓 ${who(me)} просится к вам в ученики!${own ? "" : "\n\nНаграды на 10, 20 и 30 уровне получите вы оба."}`, [[btn.cb("✅ Взять", { a: "mnA", t: u }, "positive"), btn.cb("❌ Отказать", { a: "mnD", t: u })]]);
    return { text: `📨 Просьба ${r ? "отправлена" : "уже ждёт ответа"}: ${who(he)}`, kb: inline([[btn.cb("🧭 Что дальше", { a: "nx" }, "primary")]]), snack: "Ждём ответа" };
  }

  private async adopt(u: number, stu: number): Promise<View> {
    const own = await this.own(stu);
    const { p: me } = await this.c.mutate(u, (p) => {
      if (!p.data.menIn?.includes(stu)) throw new GameError("Просьба уже не действует.");
      if ((p.data.stu?.length ?? 0) >= MENTOR.max) throw new GameError(`Больше ${MENTOR.max} учеников не взять.`);
      p.data.menIn = p.data.menIn.filter((i) => i !== stu);
      p.data.stu = [...(p.data.stu ?? []), stu];
    });
    try {
      await this.c.mutate(stu, (p) => {
        if (own && !p.data.men?.own) return void (p.data.men = { id: u, g: 0, own: true });
        if (p.data.men) throw new GameError("У этого игрока уже есть наставник.");
        if (p.level >= MENTOR.marks[MENTOR.marks.length - 1]) throw new GameError("Этот герой уже вырос, наставник ему не нужен.");
        p.data.men = { id: u, g: MENTOR.marks.filter((l) => p.level >= l).length };
      }, true);
    } catch (e) {
      await this.c.mutate(u, (p) => { p.data.stu = (p.data.stu ?? []).filter((i) => i !== stu); });
      throw e;
    }
    await this.tell(stu, `🎓 ${who(me)} теперь ваш наставник!${own ? "" : `\n\n✨ +${MENTOR.xp}% опыта\n🎁 Награды обоим на 10, 20 и 30 уровне`}`, [[btn.cb("🎓 Наставник", { a: "mn" }, "primary")]]);
    return { ...(await this.mentor(me, ["✅ У вас новый ученик!"])), snack: "Ученик принят" };
  }

  private async mark(u: number): Promise<View> {
    const { p: me, r } = await this.c.mutate(u, (p) => {
      if (!mentorReady(p)) throw new GameError("Эта награда уже забрана или ступень не достигнута.");
      const men = p.data.men!, g = ++men.g, gold = questReward(p.level).gold * 2;
      p.gold += gold;
      p.gems += g;
      return { g, gold, id: men.id };
    });
    const end = r.g >= MENTOR.marks.length;
    const got = await this.c.mutate(r.id, (p) => {
      const gold = questReward(p.level).gold;
      p.gold += gold;
      p.gems += r.g;
      if (end) p.data.stu = (p.data.stu ?? []).filter((i) => i !== u);
      return gold;
    }, true).then((x) => x.r).catch(() => 0);
    if (got) await this.tell(r.id, `🎓 Ваш ученик ${me.name} дошёл до ${MENTOR.marks[r.g - 1]} уровня!${end ? "\nОбучение закончено, вы отличный наставник." : ""}\n\n+${fmt(got)} 🪙\n+${r.g} 💎`);
    return { ...(await this.mentor(me, [`🎁 +${fmt(r.gold)} 🪙`, `🎁 +${r.g} 💎`, ...(end ? ["🎓 Вы закончили обучение!"] : [])])), snack: "Награда ваша!" };
  }

  private async leave(u: number, yes: number): Promise<View> {
    const own = await this.own(u);
    if (yes !== 1) return { text: own ? "🚪 Уйти от наставника?\n\nПотом сможете выбрать другого." : "🚪 Уйти от наставника?\n\nДругого взять уже не получится, прибавка к опыту пропадёт.", kb: inline([[btn.cb("🚪 Уйти", { a: "mnX", y: 1 }, "negative"), btn.cb("◀ Остаться", { a: "mn" }, "positive")]]) };
    const { p: me, r } = await this.c.mutate(u, (p) => {
      const id = p.data.men?.id;
      if (!id || p.data.men!.g >= MENTOR.marks.length) throw new GameError("Наставника у вас нет.");
      if (p.data.men!.own) delete p.data.men;
      else p.data.men!.g = MENTOR.marks.length;
      return id;
    });
    await this.c.mutate(r, (p) => { p.data.stu = (p.data.stu ?? []).filter((i) => i !== u); }, true).catch(() => {});
    return this.mentor(me, ["🚪 Вы ушли от наставника."]);
  }

  // ---------------- семья ----------------

  /** Работает и в личке, и в беседе: брак заключают в беседе. */
  async familyPress(u: number, a: string): Promise<View> {
    const me = await this.c.store.getPlayer(u);
    if (!me) return { text: "", snack: "Сначала создайте героя в личке сообщества" };
    return a === "faC" ? this.care(me) : this.family(me);
  }

  async family(p: Player, pre: string[] = [], f?: Family | null): Promise<View> {
    f ??= await this.c.store.family(p.id);
    if (!f) {
      if (p.data.fam) await this.c.mutate(p.id, (q) => { delete q.data.fam; });
      return { text: ["💞 Семья", "", "Вы пока не в браке. Свадьбу играют в беседе: ответьте на сообщение словом «брак».", "", "Семье открывается общий очаг: забота каждый день, награды и ребёнок."].join("\n"), kb: inline([[btn.cb("👬 Вдвоём", { a: "duo" }, "primary")]]) };
    }
    const now = this.c.now(), day = mskDay(now), a = f.a === p.id, mate = a ? f.b : f.a;
    const m = await this.c.store.getPlayer(mate), l = famLevel(f.fx), did = (a ? f.da : f.db) === day, he = (a ? f.db : f.da) === day;
    const age = f.kid ? Math.max(0, Math.floor((now - Date.parse(f.kid.at)) / DAY)) : 0;
    return {
      text: [
        ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
        "💞 Семья", "", `👤 Супруг: ${m ? who(m) : `id${mate}, героя пока нет`}`, `💍 Вместе дней: ${Math.max(0, Math.floor((now - Date.parse(f.since)) / DAY))}`,
        `🔥 Очаг: ${l} уровень`, ...(l < FAMILY.max ? [`🌡 Тепло: ${f.fx} из ${famNeed(l + 1)}`] : []), "",
        ...(f.kid ? [`${age < 7 ? "👶" : age < 30 ? "🧒" : "🧑"} ${f.kid.n}, дней: ${age}`, `      помогает по дому: +${kidHelp(age)} 🌿 и ⛏ за заботу`, ""] : l >= FAMILY.kid ? ["👶 Можно завести ребёнка: «ребёнок Имя»", ""] : [`👶 Ребёнок с ${FAMILY.kid} уровня очага`, ""]),
        "Забота сегодня:", `${did ? "✅" : "▫"} вы`, `${he ? "✅" : "▫"} супруг`, "", "Позаботились оба за день: больше тепла и награда обоим.",
      ].join("\n"),
      kb: inline([[did ? btn.cb("✅ Сегодня готово", { a: "fam" }) : btn.cb("💞 Позаботиться", { a: "faC" }, "positive")], [btn.cb("👬 Вдвоём", { a: "duo" })]]),
    };
  }

  private async care(p: Player): Promise<View> {
    const now = this.c.now(), day = mskDay(now), f = await this.c.store.familyCare(p.id, day);
    if (!f) return this.family(p);
    if (f.done) return { ...(await this.family(p, [], f)), snack: "Сегодня вы уже позаботились" };
    await closer(this.c.store, f.peer_id, f.a, f.b, NEAR.care, now);
    const k = 1 + famLevel(f.fx) * 0.1, help = f.kid ? kidHelp(Math.floor((now - Date.parse(f.kid.at)) / DAY)) : 0;
    const { p: me, r } = await this.c.mutate(p.id, (q) => {
      const w = questReward(q.level), gold = Math.round(w.gold * 0.3 * k * (f.both ? 2 : 1)), xp = Math.round(w.xp * 0.3 * k);
      q.gold += gold;
      addXp(q, xp);
      q.data.mats.herb += help;
      q.data.mats.ore += help;
      q.data.fam = day;
      return [`+${fmt(gold)} 🪙`, `+${fmt(xp)} ✨`, ...(help ? [`+${help} 🌿`, `+${help} ⛏`] : [])];
    });
    const mate = f.a === p.id ? f.b : f.a;
    if (f.both) {
      const got = await this.c.mutate(mate, (q) => {
        const gold = Math.round(questReward(q.level).gold * 0.3 * k);
        q.gold += gold;
        return gold;
      }, true).then((x) => x.r).catch(() => 0);
      if (got) await this.tell(mate, `💞 ${me.name} тоже позаботился о доме. Сегодня вы оба молодцы!\n+${fmt(got)} 🪙`);
    } else if (await this.c.store.getPlayer(mate)) await this.tell(mate, `💞 ${me.name} заботится о вашем очаге. Загляните и вы: награда будет обоим.`, [[btn.cb("💞 Позаботиться", { a: "faC" }, "positive")]]);
    return { ...(await this.family(me, ["💞 В доме стало теплее!", ...r], f)), snack: "Стало теплее!" };
  }

  async kid(u: number, raw: string): Promise<View> {
    const name = raw.trim().replace(/\s+/g, " ");
    const p = await this.c.store.getPlayer(u);
    if (!p) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (!name) throw new GameError("Как назовёте? «ребёнок Мирослава».");
    if (!/^[\p{L}][\p{L} -]{1,14}$/u.test(name) || SWEAR_RE.test(name)) throw new GameError("Имя: 2-15 букв, без знаков.");
    const f = await this.c.store.familyKid(u, name, famNeed(FAMILY.kid), this.c.now());
    if (!f.ok) throw new GameError(f.reason === "none" ? "Сначала нужна семья: «брак» ответом в беседе." : `Ребёнок появится с ${FAMILY.kid} уровня очага. Заботьтесь о доме каждый день.`);
    return this.family(p, [`👶 В семье ${f.kid!.n}!`], f);
  }

  // ---------------- итоги недели ----------------

  private week(p: Player): View {
    const now = weekLines(weekDiff(p)), old = p.data.wkp ? weekLines(p.data.wkp) : [];
    return {
      text: ["📅 Ваша неделя", "", ...(now.length ? now : ["Пока тихо: сходите в поход!"]), ...(old.length ? ["", "Прошлая неделя:", ...old] : [])].join("\n"),
      kb: inline([[btn.cb("🧭 Что дальше", { a: "nx" }, "primary")]]),
    };
  }
}

const kidHelp = (age: number) => (age < 7 ? 1 : age < 30 ? 2 : 3);
