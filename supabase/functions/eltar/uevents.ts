// Ивенты союза бесед: нашествие (общий враг на все беседы) и состязание (чья беседа наиграет больше за сутки).

import { plural } from "./foes.ts";
import { byName } from "./foes.ts";
import { CHAT_PEER, ChatModule } from "./chat.ts";
import { ChatGames, KINDS, MOBS, raidDamage, wait } from "./chatgames.ts";
import type { Cards } from "./cards.ts";
import { addXp, GameError, Player } from "./engine.ts";
import { mskDay, questReward } from "./progress.ts";
import type { Store } from "./store.ts";
import type { UnionModule } from "./union.ts";
import { bar, btn, fmt, inline } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const UEV = {
  raid: { base: 1000, per: 400, minutes: 120, gapMin: 12 * 60, cdSec: 20, daily: 2, fort: 20, bank: 500, best: 1000 },
  race: { minutes: 24 * 60, gapMin: 48 * 60, min: 10, prizes: [2000, 1000, 500] },
};

export interface UEvent {
  id: number; kind: "raid" | "race"; name: string; mob: number; hp: number; max_hp: number; weak: number; status: "active" | "won" | "gone"; ends_at: string;
  chats: { peer_id: number; title: string | null; title_ts: string | null; pts: number }[];
  hits: { u: number; peer: number; dmg: number }[];
  few?: boolean; busy?: boolean; wait?: number; over?: boolean; dealt?: number; good?: boolean;
}

const MEDAL = ["🥇", "🥈", "🥉"];

export class UnionEvents {
  constructor(private d: {
    store: Store; chat: ChatModule; union: UnionModule; games: ChatGames; cards: Cards; rng: () => number; now: () => number;
    mutate<R>(id: number, fn: (p: Player) => R): Promise<{ r: R }>;
    attachment(key: string): string | undefined;
  }) {}

  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const mm = text.toLowerCase().match(/^ивент(?:ы)?(?:\s+(\S+))?$/);
    if (!mm) return null;
    if (mm[1] === "нашествие") return this.start(m.peer_id, m.from_id, "raid");
    if (mm[1] === "состязание") return this.start(m.peer_id, m.from_id, "race");
    return !mm[1] || addressed ? this.view(m.peer_id) : null;
  }

  private title(e: UEvent, peer: number): string {
    return ChatModule.safeTitle(e.chats.find((c) => c.peer_id === peer)?.title);
  }

  private left(e: UEvent): string {
    return wait(Math.max(1, Math.ceil((Date.parse(e.ends_at) - this.d.now()) / 1000)));
  }

  private async table(e: UEvent, unit: string): Promise<string[]> {
    await this.d.chat.freshTitles(e.chats);
    return e.chats.slice(0, 10).map((c, i) => `${MEDAL[i] ?? "▫"} ${ChatModule.safeTitle(c.title)}: ${fmt(c.pts)}${unit}`);
  }

  async view(peer: number): Promise<View> {
    const e = await this.d.store.uevGet(peer, this.d.now());
    if (e?.kind === "raid") return { ...(await this.raidView(e)), fresh: true };
    if (e) {
      return {
        priv: true,
        text: [`🏁 Состязание союза «${e.name}»`, `⏳ Осталось: ${this.left(e)}`, "", ...(await this.table(e, "")), "", "Очки дают игры беседы: набег, охота, клад."].join("\n"),
      };
    }
    const un = await this.d.store.unionInfo(peer);
    return {
      priv: true,
      text: [
        "🎪 Ивенты союза",
        "",
        "👹 Нашествие",
        "Один сильный враг на все беседы союза, бьём вместе 2 часа. Героям золото, опыт и припасы, беседам золото в казну.",
        "",
        "🏁 Состязание",
        "Сутки беседы соревнуются в играх: набег, охота, клад. Лучшие три получают золото в казну.",
        "",
        un ? "Запускает модератор." : "Нужен союз хотя бы из двух бесед: «Эль, союз».",
      ].join("\n"),
      kb: un ? inline([[btn.cb("👹 Нашествие", { a: "ue", k: "raid" }, "negative"), btn.cb("🏁 Состязание", { a: "ue", k: "race" }, "positive")]]) : undefined,
    };
  }

  async start(peer: number, u: number, kind: "raid" | "race"): Promise<View> {
    await this.d.chat.need(peer, u, "event");
    await this.sweep(); // прошлый мог закончиться, но ещё не закрыться
    const x = UEV[kind], rnd = (n: number) => Math.floor(this.d.rng() * n);
    const e = await this.d.store.uevStart({
      peer, kind, mob: rnd(MOBS.length), weak: rnd(3), base: UEV.raid.base, per: UEV.raid.per, minutes: x.minutes, gap: x.gapMin, now: this.d.now(),
    });
    if (e.few) throw new GameError("В союзе пока одна беседа. Позвать другую: «союз код».");
    if (e.busy) throw new GameError("Ивент союза уже идёт. Посмотреть: «ивент».");
    if (e.wait) throw new GameError(`Такой ивент уже был недавно. Следующий через ${wait(e.wait)}.`);
    await this.d.chat.freshTitles(e.chats);
    const v: View = kind === "raid" ? await this.raidView(e, `Врага заметила беседа «${this.title(e, peer)}».`) : {
      text: [
        `🏁 Состязание союза «${e.name}» началось!`, "", `Участвуют беседы: ${e.chats.length}`, `⏳ Длится: ${this.left(e)}`, "",
        "Играйте в беседе: набег, охота, клад. Каждая игра приносит ей очки.",
        "", "Призы в казну:", ...UEV.race.prizes.map((n, i) => `${MEDAL[i]} ${fmt(n)} 🪙`), "", "Кто впереди: «ивент».",
      ].join("\n"),
      kb: inline([[btn.cb("👹 Набег", { a: "cgm", k: "raid" }, "negative"), btn.cb("🏹 Охота", { a: "cgm", k: "hunt" }, "positive"), btn.cb("🗺 Клад", { a: "cgm", k: "dig" }, "primary")]]),
    };
    await this.tell(e, peer, v);
    return { ...v, fresh: true };
  }

  /** Сообщение во все беседы союза, кроме одной. */
  private async tell(e: UEvent, except: number, v: View): Promise<void> {
    await Promise.all(e.chats.filter((c) => c.peer_id !== except).map((c) =>
      (e.kind === "raid" && e.status === "active" ? this.d.cards.show(c.peer_id, `uev:${e.id}`, v) : this.d.union.post(c.peer_id, v.text, v.kb ? { keyboard: v.kb } : {}))
        .catch((err) => console.error("uevent tell", c.peer_id, err))));
  }

  private async raidView(e: UEvent, note = ""): Promise<View> {
    const m = MOBS[e.mob % MOBS.length];
    return {
      until: Date.parse(e.ends_at), photo: this.d.attachment("raid"),
      text: [
        `🌋 Нашествие на союз «${e.name}»!`,
        `${m.e} ${m.n}, предводитель орды`,
        "",
        `❤ ${bar(e.hp, e.max_hp)} ${fmt(e.hp)}/${fmt(e.max_hp)}`,
        `🎯 Слабое место: ${KINDS[e.weak].e} ${KINDS[e.weak].n.toLowerCase()}`,
        `⏳ Осталось: ${this.left(e)}`,
        ...(note ? ["", note] : []),
        "",
        "🌐 Урон бесед:",
        ...(await this.table(e, "")),
        `Бойцов: ${e.hits.length}`,
      ].join("\n"),
      kb: inline([KINDS.map((k, i) => btn.cb(`${k.e} ${k.n}`, { a: "uh", i: e.id, w: i }, i === e.weak ? "positive" : "secondary"))]),
    };
  }

  async hit(u: number, peer: number, id: number, kind: number): Promise<View> {
    if (![0, 1, 2].includes(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const me = await this.d.store.getPlayer(u);
    if (me?.banned) throw new GameError("Ваш герой заблокирован.");
    const e = await this.d.store.uevHit({
      id, peer, user: u, dmg: raidDamage(me, kind, this.d.rng), kind, cd: UEV.raid.cdSec, next: Math.floor(this.d.rng() * 3), now: this.d.now(),
    });
    if (e.wait) return { text: "", snack: `Замах! Следующий удар через ${e.wait} сек` };
    if (e.over) return { text: "🌋 Это нашествие уже закончилось.", kb: inline([]), snack: "Нашествие закончилось" };
    if (e.status === "won") return this.win(e, peer);
    const v = await this.raidView(e, `${KINDS[kind].e} ${me ? me.name : "Новобранец"} наносит ${e.dealt}${e.good ? ", точно в слабое место!" : ""}`);
    const from = `${KINDS[kind].e} ${me ? me.name : "Новобранец"} из «${this.title(e, peer)}» наносит ${e.dealt}`;
    return { ...v, after: () => this.refresh(e, peer, from), snack: `−${e.dealt}${e.good ? ", в слабое место!" : ""}${me ? "" : ". С героем удар сильнее"}` };
  }

  /**
   * Показать удар во всех беседах союза. Пока правили, могли ударить ещё: тогда правим снова уже везде,
   * поэтому последней всегда остаётся свежая картина.
   */
  private async refresh(shown: UEvent, peer: number, note: string): Promise<void> {
    let skip = peer, hp = shown.hp;
    for (let i = 0; i < 4; i++) {
      const e = await this.d.store.uevGet(peer, this.d.now());
      if (!e || e.id !== shown.id || (i > 0 && e.hp === hp)) return;
      if (e.hp !== hp) skip = 0;
      const v = await this.raidView(e, e.hp === shown.hp ? note : "");
      const to = e.chats.filter((c) => c.peer_id !== skip);
      for (let k = 0; k < to.length; k += 10) await Promise.all(to.slice(k, k + 10).map((c) => this.d.cards.sync(c.peer_id, `uev:${e.id}`, v)));
      hp = e.hp;
    }
  }

  /** Золото в казну: не больше одного приза вида в день на беседу, чтобы не собирать его сменой союзов. */
  private async prize(peer: number, kind: string, n: number): Promise<string> {
    const day = mskDay(this.d.now());
    if (!(await this.d.store.claimEvent(`uep:${kind}:${peer}:${day}`))) return "приз за сегодня уже был";
    return (await this.d.store.bankEvent(peer, n, day, this.d.now())) ? `+${fmt(n)} 🪙 в казну` : "без приза";
  }

  private async win(e: UEvent, peer: number): Promise<View> {
    const m = MOBS[e.mob % MOBS.length];
    await this.d.chat.freshTitles(e.chats);
    const lines = [`🏆 Союз «${e.name}» отбил нашествие! ${m.e} ${m.n} ${byName(m.n, "повержен")}.`, "", "🌐 Беседы:"];
    for (const [i, c] of e.chats.entries()) {
      if (!c.pts) continue;
      const got = await this.prize(c.peer_id, "raid", i === 0 ? UEV.raid.best : UEV.raid.bank);
      await this.d.store.fortAdd(c.peer_id, UEV.raid.fort, 0, this.d.now());
      lines.push(`${MEDAL[i] ?? "▫"} ${ChatModule.safeTitle(c.title)}: урон ${fmt(c.pts)}`, `      ${got}, застава +${UEV.raid.fort}`);
    }
    lines.push("", "⚔ Лучшие бойцы:");
    let recruits = 0;
    for (const [i, h] of e.hits.entries()) {
      const p = await this.d.store.getPlayer(h.u);
      if (!p) {
        recruits++;
        continue;
      }
      const share = Math.min(1.5, 0.5 + (h.dmg / e.max_hp) * e.hits.length * 0.5);
      const got = await this.d.mutate(h.u, (q) => {
        if (!this.d.games.take(q, "u", UEV.raid.daily)) return null;
        const r = questReward(q.level), gold = Math.round(r.gold * 1.5 * share), xp = Math.round(r.xp * 1.5 * share);
        const herb = 2 + Math.floor(this.d.rng() * 4), ore = 2 + Math.floor(this.d.rng() * 4), stone = i < 3;
        q.gold += gold;
        q.data.mats.herb += herb;
        q.data.mats.ore += ore;
        if (stone) q.data.mats.stone = (q.data.mats.stone ?? 0) + 1;
        addXp(q, xp);
        return `+${fmt(gold)} 🪙 +${fmt(xp)} ✨ +${herb} 🌿 +${ore} ⛏${stone ? " +1 🔮" : ""}`;
      }).then((x) => x.r ?? "награды на сегодня собраны").catch((err) => {
        if (!(err instanceof GameError)) console.error("uevent reward", h.u, err);
        return "награда не дошла";
      });
      if (i < 10) lines.push(`${MEDAL[i] ?? "▫"} ${p.name}: ${fmt(h.dmg)}`, `      ${got}`);
    }
    if (e.hits.length > 10) lines.push("Остальные бойцы тоже получили награду.");
    if (recruits) lines.push("", `🔰 Новобранцев в бою: ${recruits}. Создайте героя в личке сообщества, и награда будет ваша.`);
    const text = lines.join("\n");
    await Promise.all(e.chats.filter((c) => c.peer_id !== peer).map((c) => this.close(e, c.peer_id, text)));
    return { text, kb: inline([]), fresh: true, snack: "Победа!" };
  }

  private async close(e: UEvent, peer: number, text: string): Promise<void> {
    const old = await this.d.store.cardDrop(peer, `uev:${e.id}`);
    if (old) await this.d.cards.remove(peer, [old]);
    await this.d.union.post(peer, text);
  }

  /** Время вышло: итоги состязаний и ушедшие нашествия. */
  async sweep(): Promise<number> {
    const due = await this.d.store.uevDue(this.d.now());
    for (const e of due) {
      try {
        await this.d.chat.freshTitles(e.chats);
        let text: string;
        if (e.kind === "raid") {
          const m = MOBS[e.mob % MOBS.length];
          text = `🌫 Нашествие на союз «${e.name}» закончилось: ${m.e} ${m.n} увёл орду.\nОставалось здоровья: ${fmt(e.hp)} из ${fmt(e.max_hp)}. В следующий раз позовите больше бойцов.`;
        } else {
          const lines = [`🏁 Состязание союза «${e.name}» завершено!`, ""];
          for (const [i, c] of e.chats.entries()) {
            const n = c.pts >= UEV.race.min ? UEV.race.prizes[i] : 0;
            lines.push(`${MEDAL[i] ?? "▫"} ${ChatModule.safeTitle(c.title)}: ${fmt(c.pts)} ${plural(c.pts, "очко", "очка", "очков")}`, ...(n ? [`      ${await this.prize(c.peer_id, "race", n)}`] : []));
          }
          text = lines.join("\n");
        }
        await Promise.all(e.chats.map((c) => this.close(e, c.peer_id, text)));
      } catch (err) {
        console.error("uevent sweep", e.id, err);
      }
    }
    return due.length;
  }
}
