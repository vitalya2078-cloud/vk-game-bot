// Кружки внутри беседы и дуэли, где проигравший отправляется молчать или выходит. Только по согласию обоих.

import { ChatModule, humanMinutes, parseDuration } from "./chat.ts";
import { GameError } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import { plural } from "./foes.ts";
import type { TableRow } from "./chatlife.ts";
import { DbError, type Store } from "./store.ts";
import { btn, fmt, inline, type Payload, tag } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

const MOVES = [{ b: "🗡 Выпад", n: "выпад" }, { b: "🛡 Блок", n: "блок" }, { b: "🤺 Финт", n: "финт" }];
/** Выпад сильнее финта, финт обманывает блок, блок держит выпад. 1 - победил первый, -1 - второй, 0 - ничья. */
export const clash = (a: number, b: number) => (a === b ? 0 : (a === 0 && b === 2) || (a === 2 && b === 1) || (a === 1 && b === 0) ? 1 : -1);
export const PD = { waitMin: 10, playMin: 5, muteMax: 180 };
/** p - дуэлянты, m - минут мута (0 - кик), ok - вызов принят, v - выбор, n - раунд */
export interface DuelState { p: [number, number]; m: number; ok?: boolean; v: Record<string, number>; n: number }

export class Circle {
  private callTs = new Map<number, number>();
  constructor(private c: ChatModule, private store: Store, private now: () => number) {}

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id, raw = this.c.cleanReason(text).trim(), low = raw.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " "), t = this.c.target(m, text);
    const d = low.match(/^дуэль на (мут|кик)(?: (\d{1,3} ?[а-яa-z]*))?/);
    if (d) return this.call(peer, u, t, d[1] === "кик" ? 0 : Math.max(1, Math.min(PD.muteMax, parseDuration((d[2] ?? "10м").replace(/ /g, "")) ?? 10)));
    if (/^(?:кружки|кружки беседы|кланы беседы|список кружков)$/.test(low)) return this.list(peer);
    const w = low.match(/^(?:кружок|мой кружок|клан беседы)(?: ([а-я]+))?(?: ([\s\S]+))?$/);
    if (!w) return null;
    const rest = raw.split(/\s+/).slice(low.startsWith("мой") || low.startsWith("клан") ? 3 : 2).join(" ");
    switch (w[1]) {
      case undefined: return this.mine(peer, t && t > 0 ? t : u, u);
      case "создать": return this.add(peer, u, rest);
      case "вступить": return this.join(peer, u, await this.find(peer, rest));
      case "выйти": return this.leave(peer, u);
      case "выгнать": return this.kick(peer, u, t);
      case "распустить": return this.drop(peer, u, rest);
      case "созыв": return this.gather(peer, u, rest);
      default: return null;
    }
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    if (p.a === "crj") return this.join(peer, u, Number(p.i));
    if (p.a === "crl") return this.list(peer);
    if (p.a === "crm") return this.mine(peer, Number(p.w) || u, u);
    return this.duel(peer, u, p);
  }

  // ---------- кружки ----------

  private fail(e: unknown, x: Record<string, string>): never {
    if (e instanceof DbError && x[e.code]) throw new GameError(x[e.code]);
    throw e;
  }
  async list(peer: number): Promise<View> {
    const l = await this.store.circles(peer);
    return {
      text: l.length
        ? ["⛺ Кружки беседы", "Места по сообщениям за неделю.", "", ...l.slice(0, 10).flatMap((x, i) => [`${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${x.name}`, `      ${x.n} ${plural(x.n, "участник", "участника", "участников")}, сообщений ${fmt(x.msgs)}`]), "", "Вступить: «кружок вступить название».", "Свой: «кружок создать Ночная смена»."].join("\n")
        : "⛺ Кружков пока нет.\n\nСоберите своих по интересам: «кружок создать Ночная смена». Друзья вступят, а вы сможете созывать только их.",
      kb: inline([[btn.cb("⛺ Мой кружок", { a: "crm" }, "primary")]]), priv: true,
    };
  }
  private async mine(peer: number, u: number, me: number): Promise<View> {
    const c = await this.store.circleOf(peer, u);
    if (!c && u !== me) return { text: `⛺ ${await this.c.link(u)} пока не в кружке.`, kb: inline([[btn.cb("🏆 Все кружки", { a: "crl" }), this.c.person.back(u)]]), priv: true };
    if (!c) return { ...(await this.list(peer)), kb: undefined };
    const n = await this.c.names(c.who), all = (await this.store.circles(peer)), place = all.findIndex((x) => x.id === c.id) + 1;
    return {
      text: [`⛺ Кружок «${c.name}»`, `${place}-е место в беседе, сообщений за неделю ${fmt(all[place - 1]?.msgs ?? 0)}`, "", ...c.who.map((x) => `${x === c.owner ? "👑" : "▫"} ${tag(n, x)}`), "",
        "«кружок созыв текст»: позвать только своих", "«кружок выйти»", ...(c.owner === u ? ["«кружок выгнать» ответом", "«кружок распустить»"] : [])].join("\n"),
      kb: inline([[btn.cb("🏆 Все кружки", { a: "crl" })]]), priv: true,
    };
  }
  private async add(peer: number, u: number, raw: string): Promise<View> {
    const name = raw.replace(/[\[\]|@#*«»"]/g, "").replace(/\s+/g, " ").trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} !?.'-]{1,23}$/u.test(name) || SWEAR_RE.test(name)) throw new GameError("Название: 2-24 знака, без ругани. Например «кружок создать Ночная смена».");
    const c = await this.store.circle(peer, "add", { u, name }).catch((e) => this.fail(e, { BUSY: "Вы уже в кружке. Сначала «кружок выйти».", LIMIT: "В беседе уже 20 кружков. Вступите в один из них: «кружки».", TAKEN: "Кружок с таким названием уже есть." }));
    return { text: `⛺ ${await this.c.link(u)} собирает кружок «${c.name}»! Вход свободный.`, kb: inline([[btn.cb("⛺ Вступить", { a: "crj", i: c.id }, "positive"), btn.cb("🏆 Кружки", { a: "crl" })]]), fresh: true };
  }
  private async find(peer: number, raw: string): Promise<number> {
    const k = raw.toLowerCase().replace(/[«»"]/g, "").trim(), l = await this.store.circles(peer);
    const hit = l.find((x) => x.name.toLowerCase() === k) ?? (k.length > 2 ? l.find((x) => x.name.toLowerCase().startsWith(k)) : undefined);
    if (!hit) throw new GameError(l.length ? "Такого кружка нет. Все кружки: «кружки»." : "Кружков пока нет. Соберите первый: «кружок создать название».");
    return hit.id;
  }
  private async join(peer: number, u: number, id: number): Promise<View> {
    const c = await this.store.circle(peer, "join", { u, id }).catch((e) => this.fail(e, { BUSY: "Вы уже в кружке. Сначала «кружок выйти».", LIMIT: "Кружок полон: 30 человек.", NOT_FOUND: "Этого кружка уже нет." }));
    return { text: `⛺ ${await this.c.link(u)} теперь в кружке «${c.name}»!`, kb: inline([[btn.cb("⛺ Вступить", { a: "crj", i: c.id }, "positive"), btn.cb("🏆 Кружки", { a: "crl" })]]), fresh: true, snack: "Вы в кружке!" };
  }
  private async leave(peer: number, u: number): Promise<View> {
    const c = await this.store.circle(peer, "leave", { u }).catch((e) => this.fail(e, { NOT_FOUND: "Вы не в кружке." }));
    return { text: `⛺ ${await this.c.link(u)} покидает кружок «${c.name}».` };
  }
  private async kick(peer: number, u: number, t: number | null): Promise<View> {
    if (!t) throw new GameError("Кого? Ответьте на сообщение: «кружок выгнать».");
    const c = await this.store.circle(peer, "kick", { u, who: t }).catch((e) => this.fail(e, { NOT_FOUND: "Выгонять может только глава и только из своего кружка." }));
    return { text: `⛺ ${await this.c.link(t)} больше не в кружке «${c.name}».` };
  }
  private async drop(peer: number, u: number, raw: string): Promise<View> {
    let id: number;
    if (raw) { // модератор закрывает чужой кружок по названию
      await this.c.need(peer, u, "settings");
      id = await this.find(peer, raw);
    } else {
      const c = await this.store.circleOf(peer, u);
      if (!c || c.owner !== u) throw new GameError("Распустить может только глава кружка.");
      id = c.id;
    }
    const c = await this.store.circle(peer, "drop", { id }).catch((e) => this.fail(e, { NOT_FOUND: "Этого кружка уже нет." }));
    return { text: `⛺ Кружок «${c.name}» распущен.` };
  }
  private async gather(peer: number, u: number, raw: string): Promise<View> {
    const c = await this.store.circleOf(peer, u);
    if (!c) throw new GameError("Вы не в кружке. Вступить: «кружки».");
    if (this.now() - (this.callTs.get(c.id) ?? 0) < 30 * 60_000) throw new GameError("Кружок созывают раз в полчаса.");
    const quiet = new Set((await this.store.extList(peer, "quiet", 1000)).map((r) => r.user_id)), ids = c.who.filter((x) => x !== u && !quiet.has(x));
    if (!ids.length) throw new GameError("Звать пока некого: в кружке только вы.");
    const what = raw.replace(/[@*\[\]|]/g, "").trim().slice(0, 300), n = await this.c.names(ids);
    if (SWEAR_RE.test(what)) throw new GameError("Давайте без ругани.");
    this.callTs.set(c.id, this.now());
    await this.c.say(peer, `⛺ ${await this.c.link(u)} созывает кружок «${c.name}»${what ? `:\n${what}` : "!"}\n\n${ids.map((x) => `[id${x}|${(n.get(x) ?? "Участник").replace(/[\[\]|]/g, "")}]`).join(" ")}`, true);
    return { text: "" };
  }

  // ---------- дуэль на мут или кик ----------

  async fit(peer: number, u: number, m: number): Promise<void> {
    const p = await this.c.perms(peer, u);
    if (p.vkAdmin) throw new GameError(`${await this.c.link(u)} администратор беседы: ВК не даст ни заглушить, ни исключить. Такая дуэль нечестная.`);
    if (!p.botAdmin) throw new GameError(`${m ? "Заглушить" : "Исключить"} проигравшего я смогу, когда стану администратором беседы.`);
  }
  private stake(m: number): string {
    return m ? `молчит ${humanMinutes(m)}` : "покидает беседу";
  }
  private async call(peer: number, u: number, t: number | null, m: number): Promise<View> {
    if (!t || t < 0) throw new GameError("С кем? Ответьте на сообщение: «дуэль на мут 10м» или «дуэль на кик».");
    if (t === u) throw new GameError("Дуэль с собой заканчивается ничьей. Всегда.");
    await this.fit(peer, u, m);
    await this.fit(peer, t, m);
    const r = await this.store.tblOpen<DuelState>(peer, `pd${u}`, { p: [u, t], m, v: {}, n: 1 }, this.now() + PD.waitMin * 60_000);
    if (!r.started) throw new GameError("Ваш прошлый вызов ещё в силе. Дождитесь ответа.");
    return { ...(await this.view(r)), fresh: true };
  }
  private async view(r: TableRow<DuelState>, pre: string[] = []): Promise<View> {
    const s = r.state, [A, B] = await Promise.all(s.p.map((x) => this.c.link(x))), p = { a: "pd", i: r.id, k: r.kind };
    if (!s.ok) {
      return {
        text: ["⚔ Вызов на дуэль", "", `${A} против ${B}`, `Проигравший ${this.stake(s.m)}.`, "", `${B}, согласны? Без вашего «да» ничего не будет.`].join("\n"),
        kb: inline([[btn.cb("⚔ Согласие", { ...p, x: "y" }, "negative"), btn.cb("✖ Отказ", { ...p, x: "n" })]]),
      };
    }
    return {
      text: [...pre, `⚔ Дуэль, раунд ${s.n}`, "", `${s.v[s.p[0]] === undefined ? "⏳" : "✅"} ${A}`, `${s.v[s.p[1]] === undefined ? "⏳" : "✅"} ${B}`, "", `Проигравший ${this.stake(s.m)}.`, "", "Выпад опережает финт, финт обходит блок, блок держит выпад. Выбор соперника не виден."].join("\n"),
      kb: inline([MOVES.slice(0, 2).map((x, i) => btn.cb(x.b, { ...p, x: `${i}` }, "primary")), [btn.cb(MOVES[2].b, { ...p, x: "2" }, "primary"), btn.cb("🏳 Мир", { ...p, x: "p" })]]),
    };
  }
  private async duel(peer: number, u: number, p: Payload): Promise<View> {
    const kind = String(p.k), x = String(p.x);
    if (!/^pd\d+$/.test(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    for (let i = 0; i < 5; i++) {
      const r = await this.store.tblGet<DuelState>(peer, kind);
      if (!r || r.id !== Number(p.i)) return { text: "", snack: "Эта дуэль уже закончилась" };
      const s = r.state, save = (done = false) => this.store.tblSave(r.id, r.version, s, done, this.now() + PD.playMin * 60_000);
      if (!s.p.includes(u)) throw new GameError("Это чужая дуэль. Своя: «дуэль на мут 10м» ответом.");
      if (!s.ok) {
        if (x === "n") {
          if (await save(true)) return { text: `⚔ Дуэли не будет: ${await this.c.link(u)} выбирает мир.` };
          continue;
        }
        if (x !== "y") return { text: "", snack: "Вызов ещё не принят" };
        if (u !== s.p[1]) throw new GameError("Согласиться должен тот, кого вызвали.");
        s.ok = true;
        if (await save()) return this.view(r);
        continue;
      }
      if (x === "p") { // мир - пока никто не выбрал удар: увидев беду, не сбежать
        if (Object.keys(s.v).length || s.n > 1) throw new GameError("Клинки уже скрещены, мира поздно просить.");
        if (await save(true)) return { text: "🕊 Дуэль закончилась миром." };
        continue;
      }
      const k = Number(x);
      if (!MOVES[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      if (s.v[u] !== undefined) return { text: "", snack: "Вы уже выбрали, ждём соперника" };
      s.v[u] = k;
      const [a, b] = s.p.map((id) => s.v[id]);
      if (a === undefined || b === undefined) {
        if (await save()) return { ...(await this.view(r)), snack: `Ваш выбор: ${MOVES[k].n}` };
        continue;
      }
      const w = clash(a, b), said = `${await this.c.link(s.p[0])}: ${MOVES[a].n}\n${await this.c.link(s.p[1])}: ${MOVES[b].n}`;
      if (!w) {
        s.v = {};
        s.n++;
        if (await save()) return this.view(r, [said, "", "Ничья, ещё раз!", ""]);
        continue;
      }
      if (!(await save(true))) continue;
      return this.finish(peer, s, w > 0 ? s.p[0] : s.p[1], w > 0 ? s.p[1] : s.p[0], said);
    }
    throw new GameError("Оба нажали сразу. Попробуйте ещё раз.");
  }
  private async finish(peer: number, s: DuelState, win: number, lose: number, said: string): Promise<View> {
    let end = `🔇 ${await this.c.link(lose)} молчит ${humanMinutes(s.m)}.`;
    if (s.m) await this.store.mute(peer, lose, s.m);
    else {
      const ok = await this.c.kick(peer, lose).then(() => true).catch(() => false);
      end = ok ? `👢 ${await this.c.link(lose)} покидает беседу. Вернуться можно по приглашению.` : "ВК не дал исключить проигравшего. Пусть уйдёт сам, как обещал.";
    }
    this.c.log(peer, 0, lose, s.m ? "mute" : "kick", "дуэль по согласию");
    return { text: ["⚔ Дуэль окончена", "", said, "", `🏆 Победа: ${await this.c.link(win)}`, end].join("\n"), snack: "Дуэль окончена" };
  }
  /** Время вышло: без наказаний. */
  async end(r: TableRow<DuelState>): Promise<View | null> {
    if (!(await this.store.tblSave(r.id, r.version, r.state, true, Date.parse(r.until)))) return null;
    return { text: r.state.ok ? "⚔ Дуэль прервана: кто-то не вышел к барьеру. Обошлось без наказаний." : "⚔ Вызов остался без ответа, дуэли не будет." };
  }
}
