// Зимнее в беседе: снежки с итогом дня и карточка новогоднего босса, которого бьют все беседы сразу.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { byName, plural } from "./foes.ts";
import { WB } from "./meta.ts";
import { type Ask, MEDALS, type Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload, tag } from "./vk.ts";
import { bossDef, hitsOf, NY_BOSS, nyGate, nyGateLine, nyShut } from "./world.ts";

const H = 3_600_000, MSK = 3 * H;
export const SNOW = { perDay: 10, hit: 0.6, sparks: 20, minThrows: 5, hour: 22 };
/** Снежки лепятся с декабря по февраль. */
export const snowTime = (now: number) => ["12", "01", "02"].includes(mskDay(now).slice(5, 7));
/** u → [бросков, попаданий, сколько раз попали в него] */
interface SnowState { p: Record<string, [number, number, number]> }

const HIT = [
  "❄ {а} лепит снежок и точно попадает в {б}.", "❄ Снежок от {а} прилетает прямо в шапку: {б} весь день будет вытряхивать снег.", "❄ {а} прячется за сугробом, ждёт и попадает. {б} в снегу по уши.",
  "❄ Бросок с разворота! {а} попадает, {б} грозит кулаком из сугроба.", "❄ {а} кидает не глядя. {б} ловит снежок за воротник.", "❄ Свист, шлепок, и {б} теперь снеговик. Работа {а}.",
];
const MISS = [
  "💨 {а} промахивается: {б} пригибается вовремя.", "💨 Снежок от {а} сбивает сосульку, а {б} даже не замечает.", "💨 {а} бросает слишком высоко. {б} машет снежку вслед.",
  "💨 Снежок рассыпается в полёте. {а} лепит новый, {б} смеётся.", "💨 {б} уворачивается, и снежок {а} достаётся фонарю.",
];
const times = (n: number) => `${n} ${plural(n, "раз", "раза", "раз")}`;

export class Snow implements Pack {
  readonly id = "snow";
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat || !snowTime(this.now())) return null;
    if (/^(?:снежки|бой снежками|топ снежков)$/.test(x.t)) return this.board(x.peer);
    if (!/^(?:снежок|снежком|(?:кинуть|кидаю|бросить|бросаю|запустить) снеж(?:ок|ком))$/.test(x.t)) return null;
    if ((await this.c.extra.ext(x.peer)).snow === false) return null;
    const r = x.m.reply_message?.from_id ?? x.m.fwd_messages?.[0]?.from_id;
    if (r && r < 0) return { text: `❄ ${await this.c.link(x.u)} бросает снежок в сообщество. Оно большое, промахнуться трудно, но и обидеться некому.` };
    if (!x.to) return x.t === "снежок" ? null : { text: "❄ В кого? Ответьте на сообщение словом «снежок».", note: true };
    return this.toss(x.peer, x.u, x.to);
  }

  /** Сегодняшний бой: итог в десять вечера, поздние броски идут в завтрашний. */
  private due(): number {
    const d = new Date(this.now() + MSK), at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), SNOW.hour) - MSK;
    return at > this.now() ? at : at + 24 * H;
  }

  private async toss(peer: number, u: number, to: number): Promise<View> {
    if (to === u) return { text: "❄ Снежок в себя? Это уже умывание.", note: true };
    if (await this.c.extra.barred(peer, u, to, "снежок")) return { text: `🙅 ${await this.c.link(to)} просит не трогать.`, note: true };
    const now = this.now(), old = await this.st.tblGet<SnowState>(peer, "snow");
    if (old && Date.parse(old.until) <= now) { // прошлый бой ещё не подведён
      const v = await this.end(old);
      if (v) await this.c.say(peer, v.text);
    }
    const hit = this.rng() < SNOW.hit;
    for (let i = 0; i < 6; i++) {
      const t = await this.st.tblOpen<SnowState>(peer, "snow", { p: {} }, this.due()), p = t.state.p, me = p[u] ??= [0, 0, 0];
      if (me[0] >= SNOW.perDay) return { text: `❄ Руки замёрзли: ${SNOW.perDay} снежков за день уже улетели. Завтра снова.`, note: true };
      me[0]++;
      if (hit) { me[1]++; (p[to] ??= [0, 0, 0])[2]++; }
      if (!(await this.st.tblSave(t.id, t.version, t.state, false, Date.parse(t.until)))) continue;
      const l = hit ? HIT : MISS, [a, b] = await Promise.all([this.c.link(u), this.c.link(to)]);
      const text = l[Math.floor(this.rng() * l.length)].replaceAll("{а}", a).replaceAll("{б}", b);
      return { text: me[0] === SNOW.perDay ? `${text}\nЭто был последний снежок на сегодня: попаданий ${me[1]} из ${me[0]}.` : text };
    }
    throw new GameError("Снежков в воздухе слишком много. Попробуйте ещё раз.");
  }

  private order = (s: SnowState) => Object.entries(s.p).filter(([, x]) => x[0]).sort(([, a], [, b]) => b[1] - a[1] || b[1] / b[0] - a[1] / a[0]);
  private async board(peer: number): Promise<View> {
    const t = await this.st.tblGet<SnowState>(peer, "snow"), l = t ? this.order(t.state).slice(0, 10) : [];
    if (!l.length) return { text: "❄ Снежки\n\nСегодня ещё никто не бросал. Ответьте на любое сообщение словом «снежок».\n\nВ десять вечера назову самого меткого.", priv: true };
    const n = await this.c.names(l.map(([u]) => Number(u)));
    return { text: ["❄ Снежки сегодня", "", ...l.map(([u, x], i) => `${MEDALS(i)} ${tag(n, Number(u))}: ${x[1]} из ${x[0]}`), "", "Итог в десять вечера."].join("\n"), priv: true };
  }

  /** Итог дня. Пара случайных бросков итога не стоит: молчим. */
  async end(t: TableRow<unknown>): Promise<View | null> {
    const s = t.state as SnowState;
    if (!(await this.st.tblSave(t.id, t.version, s, true, Date.parse(t.until)))) return null;
    const l = this.order(s), all = l.reduce((a, [, x]) => a + x[0], 0);
    if (l.length < 2 || all < SNOW.minThrows || !l[0][1][1] || (await this.c.extra.ext(t.peer_id)).snow === false) return null;
    const best = Number(l[0][0]), prey = Object.entries(s.p).sort(([, a], [, b]) => b[2] - a[2])[0];
    await this.st.sparkMany(t.peer_id, [{ u: best, n: SNOW.sparks }]);
    return {
      text: [
        "❄ Итоги снежного боя", "", `🎯 Меткость дня: ${await this.c.link(best)}, ${l[0][1][1]} из ${l[0][1][0]}. +${SNOW.sparks} 🎇`,
        ...(prey[1][2] > 1 ? [`⛄ Снеговик дня: ${await this.c.link(Number(prey[0]))}, попали ${times(prey[1][2])}`] : []), `☁ Всего брошено: ${all}`,
      ].join("\n"),
    };
  }
}

// ---------------- новогодний босс ----------------

/** b - какой это босс; n - урон беседы; p - урон участников */
interface NyState { b: number; n: number; p: Record<string, number> }
const LIST = "ny_chats";

export class NewYearBoss implements Pack {
  readonly id = "ny";
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}
  hit: (u: number) => Promise<{ dealt: number; killed: boolean }> = () => Promise.reject(new GameError("Босса сейчас нет."));
  post: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();
  drop: (peer: number, slot: string) => Promise<void> = () => Promise.resolve();
  pic: (key: string) => string | undefined = () => undefined;

  private async boss(u = 0) {
    const b = await this.st.wbState(u);
    return b?.active && b.key === NY_BOSS ? b : null;
  }

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat || !/^(?:новогодний босс|босс года|босс)$/.test(x.t)) return null;
    const b = await this.boss();
    if (!b) return x.t === "босс" ? null : { text: "🕛 Новогодний босс приходит 30 декабря в десять утра и уходит 3 января. Бить его будут все беседы сразу.", note: true };
    return { ...(await this.view(await this.table(x.peer, b), b)), fresh: true };
  }

  private table = (peer: number, b: { id: number; ends_at: string }) => this.st.tblOpen<NyState>(peer, "ny", { b: b.id, n: 0, p: {} }, Date.parse(b.ends_at));

  private async view(t: TableRow<NyState>, b: NonNullable<Awaited<ReturnType<Store["wbState"]>>>, last = ""): Promise<View> {
    const d = bossDef(b.key), left = Math.max(0, Date.parse(b.ends_at) - this.now()), pct = Math.max(1, Math.ceil(b.hp / b.max_hp * 100)), full = Math.round(pct / 10), gate = nyGate(b, this.now());
    const top = Object.entries(t.state.p).sort((x, y) => y[1] - x[1]).slice(0, 5), n = await this.c.names(top.map(([u]) => Number(u))), k = Object.keys(t.state.p).length;
    return {
      text: [
        `${d.emoji} ${b.name}`, d.about, "", `❤ ${"▰".repeat(full)}${"▱".repeat(10 - full)} ${pct}%`, ...(gate ? [nyGateLine(gate)] : []), `⏳ Уйдёт через ${Math.floor(left / 24 / H)} д ${Math.floor(left / H) % 24} ч`, "",
        `⚔ Урон нашей беседы: ${fmt(t.state.n)}`, ...(k ? [`👥 Бойцов отсюда: ${k}`, "", ...top.map(([u, x], i) => `${MEDALS(i)} ${tag(n, Number(u))}: ${fmt(x)}`)] : []), "",
        ...(last ? [last, ""] : []), `Его бьют все беседы и вся игра сразу. У каждого героя ${hitsOf(b.key)} атак.`, "Одолеем: участникам титул «Хранитель Полуночи».",
      ].join("\n"),
      kb: inline([[btn.cb(`⚔ Ударить (−${WB.energy} ⚡)`, { a: "pk", m: this.id, k: "hit", c: t.id }, "negative")]]), photo: this.pic(d.img), card: `ny:${t.id}`, until: Date.parse(t.until),
    };
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const b = await this.boss(u);
    if (!b || p.k !== "hit") return { text: "", snack: "Этот босс уже ушёл" };
    const me = await this.st.getPlayer(u);
    if (!me) return { text: "", snack: "Нужен герой: напишите мне в личку «начать»" };
    const gate = nyGate(b, this.now());
    if (gate?.shut) return { text: "", snack: nyShut(gate.when) };
    const r = await this.hit(u);
    for (let i = 0; i < 8; i++) {
      const t = await this.table(peer, b);
      if (t.state.b !== b.id) t.state = { b: b.id, n: 0, p: {} }; // карточка прошлого босса
      t.state.n += r.dealt;
      t.state.p[u] = (t.state.p[u] ?? 0) + r.dealt;
      if (!(await this.st.tblSave(t.id, t.version, t.state, false, Date.parse(b.ends_at)))) continue;
      if (r.killed) return { text: "", snack: "Последний удар за вами!", after: () => this.tick().then(() => {}) };
      return { ...(await this.view(t, { ...b, hp: Math.max(0, b.hp - r.dealt) }, `💥 ${me.name}: −${fmt(r.dealt)}`)), snack: `−${fmt(r.dealt)}. Осталось атак: ${Math.max(0, hitsOf(b.key) - b.my_hits - 1)}` };
    }
    return { text: "", snack: `−${fmt(r.dealt)} боссу` };
  }

  /** Расписание: показать босса живым беседам, а когда он пал или ушёл, подвести итог в каждой. */
  async tick(): Promise<string[]> {
    const b = await this.st.wbState(0);
    if (!b || b.key !== NY_BOSS) return [];
    const raw = await this.st.kvGet(LIST), was = raw ? JSON.parse(raw) as { id: number; l: number[]; end?: 1 } : null, x = was?.id === b.id ? was : { id: b.id, l: [] as number[] };
    if (b.active) {
      const day = (d: number) => mskDay(this.now() - d * 24 * H), more = (await this.st.weekDue(day(7), day(-1), 30)).filter((q) => !x.l.includes(q)).slice(0, 15);
      if (!more.length) return [];
      await this.st.kvSet(LIST, JSON.stringify({ ...x, l: [...x.l, ...more] })); // сначала запоминаем: второй раз не звать
      for (const peer of more) await this.post(peer, { ...(await this.view(await this.table(peer, b), b)), fresh: true }).catch((e) => console.error("ny", peer, e));
      return [`новогодний босс: беседам ${more.length}`];
    }
    if (!was || was.id !== b.id || x.end) return [];
    await this.st.kvSet(LIST, JSON.stringify({ ...x, end: 1 }));
    const rows: TableRow<NyState>[] = [];
    for (const peer of x.l) {
      const t = await this.st.tblGet<NyState>(peer, "ny");
      if (!t || !(await this.st.tblSave(t.id, t.version, t.state, true, Date.parse(t.until)))) continue;
      await this.drop(peer, `ny:${t.id}`).catch(() => {});
      if (t.state.n) rows.push(t);
    }
    rows.sort((p, q) => q.state.n - p.state.n);
    for (const [i, t] of rows.entries()) {
      const top = Object.entries(t.state.p).sort((p, q) => q[1] - p[1]).slice(0, 3), n = await this.c.names(top.map(([u]) => Number(u)));
      await this.post(t.peer_id, {
        text: [
          `${bossDef(b.key).emoji} ${b.name} ${byName(b.name, b.killed ? "повержен" : "ушёл")}!`, "", `⚔ Наша беседа нанесла ${fmt(t.state.n)} урона`, `🏆 Место среди бесед: ${i + 1} из ${rows.length}`, "",
          ...top.map(([u, d], k) => `${MEDALS(k)} ${tag(n, Number(u))}: ${fmt(d)}`), "", b.killed ? "Награды ждут героев в личке: «босс»." : "За участие положена небольшая награда, в личке: «босс».",
        ].join("\n"), fresh: true,
      }).catch((e) => console.error("ny end", t.peer_id, e));
    }
    return [`новогодний босс: итоги ${rows.length}`];
  }
  /** Срок карточки вышел: сам итог подводит tick. */
  end(t: TableRow<unknown>): Promise<View | null> {
    return Promise.resolve(void t).then(() => null);
  }
}
