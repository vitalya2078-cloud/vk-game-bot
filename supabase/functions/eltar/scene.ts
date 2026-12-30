// «Сцена»: текстовая ролевая в беседе. Эль ведёт очередь, напоминает, подбрасывает события и бросает кубик.
// Пост начинается со звёздочки, остальные сообщения - обычный разговор. База та же, что у других игр: chat_tables.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { WIN, winSparks } from "./glue.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { ANY_EV, PLACES } from "./places.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload, tag } from "./vk.ts";

const H = 3_600_000;
/** lobby - сколько ждём начала, часов; wait - на пост, часов; post - самый короткий пост; log - сколько постов помним и по сколько знаков; paid - с какого поста искры */
export const SC = { lobby: 24, wait: 12, min: 2, max: 8, post: 10, log: 12, cut: 300, paid: 3 };
export interface SceneState {
  by: number; i: number; e: string; t: string; about: string;
  /** u - кто, r - роль, n - сколько постов */
  p: { u: number; r: string; n: number }[];
  /** чей ход, круг, когда начался ход, напомнили ли, сколько пропусков подряд */
  on: boolean; k: number; c: number; at: number; told: boolean; miss: number; w: number;
  log: { u: number; s: string }[]; ev: string[];
}
const clean = (s: string, n: number) => s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1").replace(/[\[\]|@*#\u0000-\u001f\u200b\u202a-\u202e]/g, " ").replace(/\s+[-–—]\s+/g, ", ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const hour = (now: number) => new Date(now + 3 * H).getUTCHours();
/** Ночью людей не тревожим: срок переезжает на девять утра. */
export function awake(at: number): number {
  const h = hour(at);
  return h >= 9 && h < 23 ? at : at + ((h >= 23 ? 33 - h : 9 - h) * H);
}
const luck = (n: number) => n === 20 ? "Невероятно. Об этом сложат песню." : n >= 15 ? "Получилось, и красиво." : n >= 10 ? "Получилось, но с заминкой." : n >= 5 ? "Не вышло." : n > 1 ? "Не вышло, и стало хуже." : "Полный провал. Зато весело.";

export class Scene implements Pack {
  readonly id = "sc";
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.reject(new Error("нет отправки"));
  note: (u: number, peer: number, text: string) => Promise<unknown> = () => Promise.resolve();
  drop: (peer: number, slot: string) => Promise<unknown> = () => Promise.resolve();
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}
  private any = <X>(l: X[]) => l[Math.floor(this.rng() * l.length)];
  private get = (peer: number) => this.st.tblGet<SceneState>(peer, "scene");

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u } = x;
    if (/^(?:проверка|роль|выйти из сцены)(?: |$)/.test(t) && !(await this.c.extra.ext(peer)).sc) return t === "выйти из сцены" ? { text: "🎬 Сцены сейчас нет. Начать: «сцена».", note: true } : null; // без сцены это обычные слова
    if (t === "сцена" || t === "сцены") {
      const s = await this.get(peer);
      return s ? { ...(await this.view(s)), fresh: true } : this.menu(u);
    }
    if (/^сцена (?:помощь|как играть|правила)$/.test(t)) return { text: this.rules(), priv: true };
    if (/^сцена (?:что было|пересказ)$/.test(t)) return this.recap(peer);
    if (/^сцена начать$/.test(t)) return this.begin(u, peer);
    if (/^сцена (?:стоп|закончить|конец)$/.test(t)) return this.stop(u, peer);
    if (t === "сцена пропустить") return this.skip(u, peer);
    if (t === "выйти из сцены") return this.leave(u, peer);
    let r = t.match(/^сцена ждать (\d{1,2})$/);
    if (r) return this.pace(u, peer, Number(r[1]));
    r = x.raw.match(/^сцена\s*=\s*([^]+)$/i);
    if (r) {
      const [a, ...b] = r[1].split(/[.\n]/), title = clean(a, 60), about = clean(b.join(". "), 300);
      if (title.length < 3) throw new GameError("Назовите место: «сцена = Маяк на краю света. Огонь погас, смотритель пропал».");
      if (SWEAR_RE.test(title + about)) throw new GameError("Без грубых слов, пожалуйста: это название буду писать я.");
      return this.open(u, peer, { i: -1, e: "🎬", t: title, about });
    }
    r = x.raw.match(/^роль\s+([^]+)$/i);
    if (r) return this.enter(u, peer, clean(r[1], 40));
    r = t.match(/^проверка(?: (.{1,40}))?$/);
    if (r) return this.dice(u, peer, r[1] ? clean(r[1], 40) : "");
    return null;
  }
  press(u: number, peer: number, p: Payload): Promise<View> {
    const i = Number(p.i);
    if (p.k === "new" && PLACES[i]) {
      const { e, t, about } = PLACES[i];
      return this.open(u, peer, { i, e, t, about }).then((v) => ({ ...v, after: async () => void (await this.drop(peer, `u:${u}`)) }));
    }
    if (p.k === "in") return this.enter(u, peer, "");
    if (p.k === "go") return this.begin(u, peer);
    if (p.k === "skip") return this.skip(u, peer);
    if (p.k === "stop") return this.stop(u, peer);
    if (p.k === "how") return Promise.resolve({ text: this.rules(), priv: true });
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  private menu(u: number): View {
    const b = PLACES.map((x, i) => btn.cb(`${x.e} ${i + 1}`, { a: "pk", m: this.id, k: "new", i, o: u }));
    return {
      text: ["🎬 Сцена", "Разыграйте историю всей беседой: каждый пишет за своего персонажа, а я веду.", "", ...PLACES.map((x, i) => `${i + 1}. ${x.e} ${x.t}`), "", "Своё место: «сцена = Маяк на краю света. Огонь погас, смотритель пропал»."].join("\n"),
      kb: inline([b.slice(0, 4), b.slice(4, 8), [btn.cb("📖 Как играть", { a: "pk", m: this.id, k: "how", o: u })]]), priv: true,
    };
  }
  private rules = () => [
    "🎬 Как играть сцену", "", "1. Займите роль: «роль хромой рыбак» или кнопкой, тогда роль дам я.", "2. Кто открыл сцену, тот нажимает «Начать».", "3. В свой ход напишите пост. Он начинается со звёздочки:",
    "*толкает дверь и замирает на пороге", "", "Без звёздочки пишите что угодно: это просто разговор.", "",
    "🎲 «проверка ловкость»: брошу кубик на двадцать", "📖 «сцена что было»: последние посты", "⏳ «сцена ждать 6»: сколько часов ждать пост", "🚪 «выйти из сцены»", "⏹ «сцена стоп»", "",
    `После каждого круга я подброшу событие. Если долго молчать, напомню, а потом передам ход дальше. Последние ${SC.log} постов храню, пока сцена идёт.`,
  ].join("\n");

  private async open(u: number, peer: number, x: { i: number; e: string; t: string; about: string }): Promise<View> {
    const s: SceneState = { by: u, ...x, p: [], on: false, k: 0, c: 1, at: this.now(), told: false, miss: 0, w: SC.wait, log: [], ev: [] };
    s.p.push({ u, r: this.role(s), n: 0 });
    const t = await this.st.tblOpen<SceneState>(peer, "scene", s, this.now() + SC.lobby * H);
    if (!t.started) return { text: "🎬 В беседе уже идёт сцена. Посмотреть: «сцена», закончить: «сцена стоп».", note: true };
    await this.c.extra.setExt(peer, { sc: 1 });
    return { ...(await this.view(t)), fresh: true };
  }
  /** Свободная роль этого места. */
  private role(s: SceneState): string {
    const free = (PLACES[s.i]?.roles ?? ["странник", "местный житель", "тот, кто всё видел", "случайный прохожий", "незваный гость", "старый друг", "чужак", "хозяин места"]).filter((r) => !s.p.some((y) => y.r === r));
    return free.length ? this.any(free) : "незнакомец";
  }

  /** Изменить сцену; если кто-то успел раньше, пробуем на свежей. */
  private async edit<R>(peer: number, fn: (s: SceneState) => { r: R; done?: boolean }): Promise<{ t: TableRow<SceneState>; r: R }> {
    for (let i = 0; i < 8; i++) {
      const t = await this.get(peer);
      if (!t) {
        await this.c.extra.setExt(peer, { sc: null });
        throw new GameError("Сцены сейчас нет. Начать: «сцена».");
      }
      const x = fn(t.state), until = x.done ? this.now() : this.due(t.state);
      if (await this.st.tblSave(t.id, t.version, t.state, !!x.done, until)) return { t: { ...t, until: new Date(until).toISOString() }, r: x.r };
    }
    throw new GameError("Все пишут разом. Попробуйте ещё раз.");
  }
  private due = (s: SceneState) => Math.max(this.now() + 60_000, awake(s.at + (s.on ? (s.told ? s.w : s.w / 2) : SC.lobby) * H));
  private inside(s: SceneState, u: number) {
    const i = s.p.findIndex((x) => x.u === u);
    if (i < 0) throw new GameError("Вы не в этой сцене. Войти: «роль странник».");
    return i;
  }
  /** Ход дальше. Возвращает событие, если закончился круг. */
  private next(s: SceneState, missed: boolean): string {
    Object.assign(s, { k: s.k + 1, at: this.now(), told: false, miss: missed ? s.miss + 1 : 0 });
    if (s.k < s.p.length) return "";
    [s.k, s.c] = [0, s.c + 1];
    if (missed || (s.p.length === 2 && s.c % 2 === 0)) return ""; // вдвоём круг короткий: событие через раз
    const own = (PLACES[s.i]?.ev ?? []).filter((x) => !s.ev.includes(x)), l = own.length ? own : ANY_EV.filter((x) => !s.ev.includes(x));
    if (!l.length) return "";
    s.ev.push(this.any(l));
    return s.ev.at(-1)!;
  }

  private async enter(u: number, peer: number, want: string): Promise<View> {
    if (want && SWEAR_RE.test(want)) throw new GameError("Придумайте роль без грубых слов.");
    if (want && want.length < 2) throw new GameError("Роль хотя бы из двух букв: «роль кузнец».");
    const { t, r } = await this.edit(peer, (s) => {
      const me = s.p.find((x) => x.u === u);
      if (me && !want) throw new GameError(`Вы уже в сцене, роль: ${me.r}. Сменить: «роль кузнец».`);
      if (want && s.p.some((x) => x.u !== u && x.r.toLowerCase() === want.toLowerCase())) throw new GameError("Эта роль занята, придумайте другую.");
      if (me) me.r = want;
      else {
        if (s.p.length >= SC.max) throw new GameError(`В сцене уже ${SC.max} человек, мест нет.`);
        s.p.push({ u, r: want || this.role(s), n: 0 });
      }
      return { r: !me };
    });
    if (!t.state.on) return this.view(t);
    return { text: `🎭 ${await this.c.link(u)} ${r ? "входит в сцену" : "меняет роль"}: ${t.state.p.find((x) => x.u === u)!.r}.${r ? " Ход дойдёт в свою очередь." : ""}`, fresh: true };
  }
  private async begin(u: number, peer: number): Promise<View> {
    const { t } = await this.edit(peer, (s) => {
      if (s.on) throw new GameError("Сцена уже идёт.");
      if (s.by !== u) throw new GameError("Начинает тот, кто открыл сцену.");
      if (s.p.length < SC.min) throw new GameError("Нужен хотя бы ещё один участник.");
      Object.assign(s, { on: true, at: this.now(), k: 0 });
      return { r: null };
    });
    return { ...(await this.view(t, [`${t.state.e} ${t.state.t}`, ...(t.state.about ? [t.state.about] : []), ""])), fresh: true };
  }
  /** Пропускает сам ходящий, ведущий сцены или админ. */
  private async skip(u: number, peer: number): Promise<View> {
    const now = await this.get(peer);
    if (now?.state.on && now.state.p[now.state.k].u !== u && now.state.by !== u) await this.c.need(peer, u, "settings");
    const { t, r } = await this.edit(peer, (s) => {
      if (!s.on) throw new GameError("Сцена ещё не началась.");
      const who = s.p[s.k].u;
      this.next(s, true);
      return { r: who };
    });
    return { ...(await this.view(t, [`⏭ ${await this.c.link(r)} пропускает ход.`, ""])), fresh: true };
  }
  private async leave(u: number, peer: number): Promise<View> {
    const { t, r } = await this.edit(peer, (s) => {
      const i = this.inside(s, u);
      s.p.splice(i, 1);
      if (s.by === u && s.p.length) s.by = s.p[0].u;
      const end = !s.p.length || (s.on && s.p.length < SC.min);
      if (i < s.k) s.k--;
      else if (i === s.k) Object.assign(s, { at: this.now(), told: false });
      if (s.k >= s.p.length) s.k = 0;
      return { r: end, done: end };
    });
    const pre = `🚪 ${await this.c.link(u)} уходит со сцены.`;
    return r ? this.over(peer, t, pre) : { ...(await this.view(t, [pre, ""])), fresh: true };
  }
  private async pace(u: number, peer: number, h: number): Promise<View> {
    if (h < 1 || h > 72) throw new GameError("От 1 до 72 часов: «сцена ждать 6».");
    const s = (await this.get(peer))?.state;
    if (s && s.by !== u) await this.c.need(peer, u, "settings");
    await this.edit(peer, (x) => (x.w = h, { r: null }));
    return { text: `⏳ Жду пост ${h} ${plural(h, "час", "часа", "часов")}, на половине срока напоминаю. Ночью никого не зову.` };
  }
  private async stop(u: number, peer: number): Promise<View> {
    const s = (await this.get(peer))?.state;
    if (s && s.by !== u) await this.c.need(peer, u, "settings");
    return this.over(peer, (await this.edit(peer, () => ({ r: null, done: true }))).t, "");
  }
  private async over(peer: number, t: TableRow<SceneState>, pre: string): Promise<View> {
    const s = t.state, on = s.p.filter((x) => x.n), n = on.reduce((a, x) => a + x.n, 0), stars = on.filter((x) => x.n >= SC.paid), names = await this.c.names(on.map((x) => x.u));
    await this.c.extra.setExt(peer, { sc: null });
    await this.drop(peer, `scene:${t.id}`);
    if (stars.length > 1) for (const x of stars) await winSparks(this.st, peer, x.u, WIN.game, this.now());
    return {
      text: [...(pre ? [pre, ""] : []), `🎬 Занавес: ${s.t}`, "", ...(n ? [`Постов: ${n}`, `Кругов: ${s.c}`, "", ...on.sort((a, b) => b.n - a.n).map((x) => `🎭 ${tag(names, x.u)}, ${x.r}: ${x.n}`), ...(stars.length > 1 ? ["", `Кто написал ${SC.paid} поста и больше, получает искры 🎇`] : [])] : ["Сцена закрыта, так и не начавшись."])].join("\n"), fresh: true,
    };
  }
  private async recap(peer: number): Promise<View> {
    const t = await this.get(peer);
    if (!t) throw new GameError("Сцены сейчас нет. Начать: «сцена».");
    const s = t.state;
    if (!s.log.length) return { text: "📖 Пока никто ничего не написал.", note: true };
    const l = s.log.slice(-SC.log).map((x) => `🎭 ${s.p.find((y) => y.u === x.u)?.r ?? "ушедший герой"}: ${x.s}`);
    while (l.join("\n\n").length > 3500) l.shift();
    return { text: [`📖 ${s.t}`, "", l.join("\n\n")].join("\n"), priv: true, plain: true };
  }
  private async dice(u: number, peer: number, what: string): Promise<View> {
    const s = (await this.get(peer))?.state;
    if (!s?.on || !s.p.some((x) => x.u === u)) throw new GameError("Кубик бросают участники, когда сцена идёт.");
    const n = 1 + Math.floor(this.rng() * 20);
    return { text: `🎲 ${await this.c.link(u)}${what ? `, ${what}` : ""}: ${n} из 20\n${luck(n)}`, fresh: true };
  }

  private async view(t: TableRow<SceneState>, pre: string[] = []): Promise<View> {
    const s = t.state, b = (l: string, k: string, c?: "positive" | "negative") => btn.cb(l, { a: "pk", m: this.id, k, c: t.id }, c), base = { card: `scene:${t.id}`, until: Date.parse(t.until) };
    if (!s.on) {
      const n = await this.c.names(s.p.map((x) => x.u));
      return {
        ...base, text: [...pre, `${s.e} Сцена: ${s.t}`, ...(s.about ? ["", s.about] : []), "", "На сцене:", ...s.p.map((x) => `🎭 ${tag(n, x.u)}, ${x.r}`), "", "Своя роль: «роль хромой рыбак»."].join("\n"),
        kb: inline([[b("🎭 Войти", "in", "positive"), b("▶ Начать", "go")], [b("📖 Как играть", "how"), b("⏹ Закрыть", "stop")]]),
      };
    }
    const x = s.p[s.k];
    return { ...base, text: [...pre, `✍ Круг ${s.c}, пишет ${await this.c.link(x.u)}`, `Роль: ${x.r}`, "", "Пост начинается со звёздочки: *открывает дверь"].join("\n"), kb: inline([[b("⏭ Пропустить", "skip"), b("🎭 Войти", "in")]]) };
  }

  /** Сообщение в беседе, пока идёт сцена. true - это был пост. */
  async hear(peer: number, u: number, text: string): Promise<boolean> {
    if (!/^\s*\*(?!(?:id|club|public)\d)/.test(text)) return false;
    const now = await this.get(peer);
    if (!now) { await this.c.extra.setExt(peer, { sc: null }); return false; }
    const s0 = now.state;
    if (!s0.on || !s0.p.some((x) => x.u === u)) return false;
    if (s0.p[s0.k].u !== u) {
      const who = await this.c.link(s0.p[s0.k].u);
      await this.note(u, peer, `✋ Сейчас пишет ${who}. Ваш ход впереди.`);
      return true;
    }
    const post = clean(text, SC.cut);
    if (post.length < SC.post) {
      await this.note(u, peer, "✍ Слишком коротко для поста. Добавьте пару слов.");
      return true;
    }
    const c0 = s0.c, k0 = s0.k, r = await this.edit(peer, (s) => {
      if (s.c !== c0 || s.k !== k0) return { r: null }; // ход уже сменился
      s.p[s.k].n++;
      s.log = [...s.log, { u, s: post }].slice(-SC.log);
      return { r: this.next(s, false) };
    });
    if (r.r !== null) await this.send(peer, { ...(await this.view(r.t, r.r ? [`🌀 ${r.r}`, ""] : [])), fresh: true });
    return true;
  }
  /** Вышел срок: напомнить, передать ход или закрыть. */
  async end(t: TableRow<unknown>): Promise<View | null> {
    const peer = t.peer_id, s = t.state as SceneState;
    if (hour(this.now()) < 9 || hour(this.now()) >= 23) {
      await this.st.tblSave(t.id, t.version, s, false, awake(this.now()));
      return null;
    }
    const close = async (why: string) => await this.st.tblSave(t.id, t.version, s, true, this.now()) ? this.over(peer, t as TableRow<SceneState>, why) : null;
    if (!s.on) return close("");
    const who = s.p[s.k];
    if (!s.told) {
      s.told = true;
      if (!(await this.st.tblSave(t.id, t.version, s, false, this.due(s)))) return null;
      return { text: `⏰ ${await this.c.link(who.u)}, сцена ждёт ваш пост. Роль: ${who.r}.\nНе до игры? «сцена пропустить».` };
    }
    if (s.miss + 1 >= s.p.length) return close("😴 Все замолчали.");
    this.next(s, true);
    const until = this.due(s);
    if (!(await this.st.tblSave(t.id, t.version, s, false, until))) return null;
    await this.send(peer, { ...(await this.view({ ...t, state: s, until: new Date(until).toISOString() } as TableRow<SceneState>, [`⏭ ${await this.c.link(who.u)} молчит, ход идёт дальше.`, ""])), fresh: true });
    return null;
  }
}
