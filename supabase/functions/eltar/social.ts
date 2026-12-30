// Общение героев: личные сообщения через бота по игровому ID и друзья.
// Всё хранится в jsonb героя: fr (друзья), frIn (заявки), blk (чёрный список), pm (лимит), pmTo (режим ответа).
// Письма идут только в личку с ботом; ВК-страница отправителя не раскрывается, только имя героя и ID.

import { isNpc } from "./npc.ts";
import { answer } from "./npclife.ts";
import { CLASSES } from "./content.ts";
import { GameError, Player } from "./engine.ts";
import { mskDay } from "./progress.ts";
import { btn, Button, inline } from "./vk.ts";
import type { AchDef } from "./meta.ts";
import type { Ctx } from "./features.ts";
import type { View } from "./bot.ts";

export const SOCIAL = {
  maxLen: 1000, // символов в письме
  perDay: 40, // писем в день
  asksPerDay: 20, // заявок в друзья в день
  gapMs: 3_000, // не чаще раза в 3 секунды
  replyMs: 10 * 60_000, // режим ответа держится 10 минут
  maxFriends: 50,
  maxIn: 20,
  maxBlk: 100,
};

export interface SocialCtx extends Ctx {
  /** bg - герой меняется не по своему нажатию */
  mutate<R>(id: number, fn: (p: Player) => R, bg?: boolean): Promise<{ p: Player; r: R; ach: AchDef[] }>;
  /** отправить сообщение в личку (ошибки ВК пробрасываются) */
  sendView(peer: number, v: View): Promise<void>;
}

export const who = (p: Player) => `${CLASSES[p.cls]?.emoji ?? ""} ${p.name} (ID ${p.num ?? "?"}, ${p.level} ур.)`.trim();
const add = (list: number[] | undefined, id: number, max: number) => [...(list ?? []).filter((x) => x !== id), id].slice(-max);
const del = (list: number[] | undefined, id: number) => (list ?? []).filter((x) => x !== id);

export class Social {
  constructor(private c: SocialCtx) {}

  private async other(id: number): Promise<Player> {
    const p = await this.c.store.getPlayer(id);
    if (!p) throw new GameError("У этого игрока ещё нет героя.");
    if (p.banned) throw new GameError("Этот герой заблокирован.");
    return p;
  }

  // ---------------- личные сообщения ----------------

  /** Включён ли режим ответа (следующее сообщение в личке уйдёт письмом). */
  replyTarget(p: Player): number | null {
    const r = p.data.pmTo;
    return r && this.c.now() - r.t < SOCIAL.replyMs ? r.id : null;
  }

  async write(u: number, to: number, raw: string): Promise<View> {
    if (to === u) throw new GameError("Себе писать не нужно 🙂");
    const text = raw.trim();
    if (!text) return this.startReply(u, to);
    if (text.length > SOCIAL.maxLen) throw new GameError(`Слишком длинно: не больше ${SOCIAL.maxLen} символов.`);
    const friend = await this.other(to);
    const now = this.c.now();
    const day = mskDay(now);
    // лимиты и чёрный список проверяются до отправки, счётчик пишем сразу
    const { p: me } = await this.c.mutate(u, (p) => {
      if (friend.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас письма.");
      const pm = p.data.pm && p.data.pm.d === day ? p.data.pm : { d: day, n: 0, t: 0 };
      if (pm.n >= SOCIAL.perDay && !p.data.nl) throw new GameError(`На сегодня писем хватит: ${SOCIAL.perDay} в день. Завтра снова можно.`);
      if (now - pm.t < SOCIAL.gapMs && !p.data.nl) throw new GameError("Не так быстро: подождите пару секунд.");
      p.data.pm = { d: day, n: pm.n + 1, t: now };
      delete p.data.pmTo;
    });
    const friends = !!me.data.fr?.includes(to);
    const rows: Button[][] = [
      [btn.cb("✉ Ответить", { a: "pmR", t: u }, "primary"), btn.cb("👤 Профиль", { a: "pmP", t: u })],
      friends ? [btn.cb("🚫 Не получать от него", { a: "pmB", t: u }, "negative")]
        : [btn.cb("🤝 В друзья", { a: "frQ", t: u }, "positive"), btn.cb("🚫 Блок", { a: "pmB", t: u }, "negative")],
    ];
    try {
      await this.c.sendView(to, {
        text: [`✉ Письмо от ${friends ? "друга " : ""}${who(me)}:`, "", text].join("\n"),
        kb: inline(rows),
      });
    } catch (e) {
      // письмо не ушло - возвращаем попытку в счётчик
      await this.c.mutate(u, (p) => {
        if (p.data.pm && p.data.pm.n > 0) p.data.pm.n--;
      }).catch(() => {});
      if (/VK 901|VK 902/.test(String((e as Error).message))) throw new GameError("Игрок закрыл сообщения от сообщества, письмо не доставить.");
      throw e;
    }
    const left = SOCIAL.perDay - (me.data.pm?.n ?? 0), again = btn.cb("✉ Написать ещё", { a: "pmR", t: to });
    if (isNpc(to)) { // странник отвечает сам, по смыслу письма
      const { r } = await this.c.mutate(u, (p) => answer(friend, p, text, now, this.c.rng), true);
      return { text: [`✉ ${who(friend)} отвечает:`, `«${r.text}»`, ...(left <= 5 ? ["", `Писем на сегодня: ${left}`] : [])].join("\n"), kb: inline([...r.rows, [again]]) };
    }
    return {
      text: `✅ Письмо доставлено: ${who(friend)}.${left <= 5 ? `\nСегодня можно ещё ${left}.` : ""}`,
      kb: inline([[again]]),
    };
  }

  /** Кнопка «Ответить»/«Написать»: следующее сообщение в личке уйдёт этому игроку. */
  async startReply(u: number, to: number): Promise<View> {
    if (to === u) throw new GameError("Себе писать не нужно 🙂");
    const friend = await this.other(to);
    await this.c.mutate(u, (p) => {
      p.data.pmTo = { id: to, t: this.c.now() };
      delete p.data.ghW;
      delete p.data.btW;
    });
    return {
      text: `✏ Напишите письмо для ${who(friend)} одним сообщением.\nОтменить: кнопка ниже или слово «отмена».`,
      kb: inline([[btn.cb("✖ Отмена", { a: "pmC" })]]),
      fresh: true,
      snack: "Пишите письмо",
    };
  }

  async cancelReply(u: number): Promise<View> {
    await this.c.mutate(u, (p) => {
      delete p.data.pmTo;
    });
    return { text: "Письмо отменено.", snack: "Отменено" };
  }

  async block(u: number, to: number, on: boolean): Promise<View> {
    if (to === u) throw new GameError("Себя не заблокировать 🙂");
    const friend = await this.c.store.getPlayer(to);
    await this.c.mutate(u, (p) => {
      p.data.blk = on ? add(p.data.blk, to, SOCIAL.maxBlk) : del(p.data.blk, to);
      if (!p.data.blk.length) delete p.data.blk;
      if (on) {
        p.data.frIn = del(p.data.frIn, to);
        if (p.data.pmTo?.id === to) delete p.data.pmTo;
      }
    });
    const name = friend ? who(friend) : `игрок ${to}`;
    return on
      ? { text: `🚫 ${name} больше не сможет писать вам и звать в друзья.\nВернуть: «разблок ${friend?.num ?? ""}».`, snack: "Заблокирован", fresh: true }
      : { text: `✅ ${name} снова может вам писать.` };
  }

  // ---------------- друзья ----------------

  async request(u: number, to: number): Promise<View> {
    if (to === u) throw new GameError("С собой дружить проще всего 🙂");
    const friend = await this.other(to);
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    if (me.data.fr?.includes(to)) return { text: `🤝 ${who(friend)} уже у вас в друзьях.` };
    // встречная заявка - сразу дружба
    if (me.data.frIn?.includes(to)) return this.accept(u, to);
    if ((me.data.fr?.length ?? 0) >= SOCIAL.maxFriends) throw new GameError(`Друзей уже ${SOCIAL.maxFriends} - больше не поместится.`);
    const now = this.c.now(), d = mskDay(now);
    if (!me.data.frIn?.includes(to) && !friend.data.frIn?.includes(u)) {
      if (friend.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас заявки.");
      await this.c.mutate(u, (p) => {
        const q = p.data.frq?.d === d ? p.data.frq : { d, n: 0, t: 0 };
        if (q.n >= SOCIAL.asksPerDay && !p.data.nl) throw new GameError(`На сегодня заявок хватит: ${SOCIAL.asksPerDay} в день. Завтра снова можно.`);
        if (now - q.t < SOCIAL.gapMs && !p.data.nl) throw new GameError("Не так быстро: подождите пару секунд.");
        p.data.frq = { d, n: q.n + 1, t: now };
      });
    }
    let fresh = true;
    await this.c.mutate(to, (p) => {
      if (p.data.blk?.includes(u)) throw new GameError("Этот игрок не принимает от вас заявки.");
      if ((p.data.frIn ?? []).includes(u)) fresh = false;
      p.data.frIn = add(p.data.frIn, u, SOCIAL.maxIn);
    });
    if (isNpc(to)) { // боты в дружбе не отказывают
      await this.c.mutate(u, (p) => { p.data.frIn = add(p.data.frIn, to, SOCIAL.maxIn); });
      return this.accept(u, to);
    }
    if (fresh) {
      await this.c.sendView(to, {
        text: `🤝 ${who(me)} зовёт вас в друзья!\nДрузья видят друг друга в списке «друзья» и пишут письма в одно касание.`,
        kb: inline([[btn.cb("✅ Принять", { a: "frA", t: u }, "positive"), btn.cb("❌ Отклонить", { a: "frD", t: u })], [btn.cb("👤 Профиль", { a: "pmP", t: u })]]),
      }).catch((e) => console.error("friend notify", e));
    }
    return { text: fresh ? `📨 Заявка отправлена: ${who(friend)}. Как только примет - придёт весть.` : `📨 Заявка уже ждёт ответа: ${who(friend)}.` };
  }

  async accept(u: number, from: number): Promise<View> {
    const friend = await this.other(from);
    const { p: me } = await this.c.mutate(u, (p) => {
      if (!(p.data.frIn ?? []).includes(from) && !p.data.fr?.includes(from)) throw new GameError("Заявка уже не действует.");
      if ((p.data.fr?.length ?? 0) >= SOCIAL.maxFriends && !p.data.fr?.includes(from)) throw new GameError(`Друзей уже ${SOCIAL.maxFriends} - больше не поместится.`);
      p.data.frIn = del(p.data.frIn, from);
      if (!p.data.frIn.length) delete p.data.frIn;
      p.data.fr = add(p.data.fr, from, SOCIAL.maxFriends);
    });
    await this.c.mutate(from, (p) => {
      p.data.frIn = del(p.data.frIn, u);
      if (!p.data.frIn.length) delete p.data.frIn;
      p.data.fr = add(p.data.fr, u, SOCIAL.maxFriends);
    });
    await this.c.sendView(from, {
      text: `🤝 ${who(me)} принимает вашу заявку. Теперь вы друзья!`,
      kb: inline([[btn.cb("✉ Написать", { a: "pmR", t: u }, "primary"), btn.cb("👥 Мои друзья", { a: "fr" })]]),
    }).catch((e) => console.error("friend accept notify", e));
    return { text: `🤝 Теперь вы друзья с ${who(friend)}!`, kb: inline([[btn.cb("✉ Написать", { a: "pmR", t: from }, "primary"), btn.cb("👥 Мои друзья", { a: "fr" })]]), snack: "Новый друг!" };
  }

  async decline(u: number, from: number): Promise<View> {
    await this.c.mutate(u, (p) => {
      p.data.frIn = del(p.data.frIn, from);
      if (!p.data.frIn.length) delete p.data.frIn;
    });
    return { text: "Заявка отклонена.", snack: "Отклонено" };
  }

  async remove(u: number, to: number): Promise<View> {
    const friend = await this.c.store.getPlayer(to);
    const { p: me } = await this.c.mutate(u, (p) => {
      if (!p.data.fr?.includes(to)) throw new GameError("Этого игрока нет в ваших друзьях.");
      p.data.fr = del(p.data.fr, to);
    });
    if (friend) await this.c.mutate(to, (p) => {
      p.data.fr = del(p.data.fr, u);
    }).catch(() => {});
    void me;
    return { text: `Вы больше не друзья${friend ? ` с ${who(friend)}` : ""}.` };
  }

  /** Экран «Друзья»: список, заявки с кнопками, подсказки. */
  async list(u: number): Promise<View> {
    const me = await this.c.store.getPlayer(u);
    if (!me) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    const load = async (ids: number[]) => (await Promise.all(ids.map((id) => this.c.store.getPlayer(id).catch(() => null)))).filter((x): x is Player => !!x);
    const friends = (await load(me.data.fr ?? [])).sort((a, b) => b.level - a.level);
    const incoming = await load((me.data.frIn ?? []).slice(-3));
    const lines = [`👥 Друзья: ${friends.length}/${SOCIAL.maxFriends}`, ""];
    if (friends.length) lines.push(...friends.map((f, i) => `${i + 1}. ${who(f)}`));
    else lines.push("За вашим столом пока пусто. Позовите героя: «дружить 12», где 12 - его ID из профиля.");
    if (incoming.length) lines.push("", `📨 Заявки (${me.data.frIn?.length ?? 0}):`, ...incoming.map((f) => `• ${who(f)}`));
    lines.push(
      "",
      "Команды (12 - ID игрока):",
      "✉ «лс 12 текст» - письмо",
      "🤝 «дружить 12» - заявка в друзья",
      "➖ «удалить друга 12»",
      "🚫 «блок 12», «разблок 12» - письма, заявки и вызовы",
      "🤺 «дуэль 12 100» - вызов на дуэль со ставкой 100 🪙",
    );
    const rows: Button[][] = incoming.map((f) => [
      btn.cb(`✅ ${f.name}`.slice(0, 40), { a: "frA", t: f.id }, "positive"),
      btn.cb("❌", { a: "frD", t: f.id }),
    ]);
    const space = Math.max(0, 9 - rows.flat().length);
    const quick = friends.slice(0, Math.min(space, 6)).map((f) => btn.cb(`✉ ${f.name}`.slice(0, 40), { a: "pmR", t: f.id }));
    for (let i = 0; i < quick.length; i += 2) rows.push(quick.slice(i, i + 2));
    const tail = [
      ...(friends.length ? [btn.cb("🤺 Вызвать на дуэль", { a: "dlF" }, "negative")] : []),
      btn.cb("🤝 Пригласить", { a: "inv" }),
    ].slice(0, Math.max(0, 10 - rows.flat().length));
    if (rows.length < 6 && tail.length) rows.push(tail);
    return { text: lines.join("\n"), kb: inline(rows.slice(0, 6)) };
  }

  /** Кнопки для чужого профиля (в личке). */
  profileButtons(me: Player | null, target: Player): Button[] {
    if (!me || me.id === target.id) return [];
    const isFriend = !!me.data.fr?.includes(target.id);
    return [
      btn.cb("✉ Написать", { a: "pmR", t: target.id }, "primary"),
      isFriend ? btn.cb("✅ В друзьях", { a: "fr" }) : btn.cb("🤝 В друзья", { a: "frQ", t: target.id }, "positive"),
      btn.cb("🤺 Дуэль", { a: "dlS", t: target.id }, "negative"),
    ];
  }
}
