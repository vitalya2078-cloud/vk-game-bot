// Письмо в бутылке: анонимно незнакомцу, он отвечает, автор может ответить ему, и так сколько захотят. Ссылки, телефоны и ругань не проходят, жалобы читает владелец.

import { GameError, Player, Rng } from "./engine.ts";
import { postcard } from "./finds.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const DAY = 86_400_000;
export const BOTTLE = { min: 10, short: 2, max: 400, send: 1, read: 3, replyMs: 15 * 60_000, stopDays: 7, banDays: 30 };
/** Почему текст не годится; пусто - можно отправлять. */
export function badLetter(raw: string, min = BOTTLE.min): string {
  const s = raw.trim(), flat = s.toLowerCase();
  if (s.length < min) return `Коротко: нужно хотя бы ${min} ${min < 5 ? "знака" : "знаков"}.`;
  if (s.length > BOTTLE.max) return `Длинно: ${s.length} знаков, а в бутылку влезает ${BOTTLE.max}.`;
  if (SWEAR_RE.test(s)) return "Без ругани: письмо может прочесть кто угодно.";
  if (/https?:|www\.|\[(id|club|public)\d|@\S|\*(id|club)|\b(?:id|club)\d+|[\p{L}\d]\.(ru|рф|com|net|org|me|cc|su|info|online|site|link)(?![\p{L}])/iu.test(s)) return "Ссылки и адреса в бутылку не влезают.";
  if ((s.replace(/[\s().+-]/g, "").match(/\d{5,}/) ?? []).length) return "Без телефонов и длинных номеров: берегите себя.";
  if (/телег|тг(?![\p{L}])|вотсап|ватсап|whats|telegram|вайбер|viber|инстаг|discord|дискорд|снэпч/u.test(flat)) return "Не зовите в другие мессенджеры: здесь пишут без имён.";
  return "";
}
export interface BottleInfo { sea: number; wait: number; mine: number; id: number | null; body: string | null; stop: string | null }

export class Bottle {
  constructor(private c: {
    store: Store; now: () => number; rng: Rng;
    mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
    sendView(to: number, v: View): Promise<unknown>;
    owner(): Promise<number | null>;
  }) {}
  private b(l: string, a: Record<string, string | number>, color?: "primary" | "positive" | "negative"): Button {
    return btn.cb(l, a as { a: string }, color);
  }

  async menu(p: Player, pre: string[] = []): Promise<View> {
    const x = await this.c.store.bottleInfo(p.id, this.c.now());
    return {
      text: [
        ...pre, "🍾 Письмо в бутылке", "Напишите незнакомцу. Имён не видно ни вам, ни ему.", "",
        `🌊 Плавает писем для вас: ${x.sea}`, ...(x.mine ? [`✉ Ваших ещё в море: ${x.mine}`] : []), ...(x.id ? ["📖 Одно письмо ждёт вашего ответа"] : []), ...(x.back ? ["", "💬 Незнакомец вам ответил:", `«${x.said}»`] : []), "",
        "О чём писать:", "• чем порадовал день", "• о чём некому рассказать", "• вопрос, на который нет ответа", "",
        `В день: ${BOTTLE.send} письмо и ${BOTTLE.read} чужих. Без ссылок, телефонов и ругани.`, "Обидели? Жалоба прячет автора от вас, а письмо читает хозяин игры.",
      ].join("\n"),
      kb: inline([...(x.back ? [[this.b("💬 Ответить незнакомцу", { a: "btR", i: x.back }, "positive")]] : []), [this.b("✍ Написать", { a: "btW" }, "primary"), this.b(x.id ? "📖 Дочитать" : "🌊 Выловить", { a: "btO" }, x.id || x.sea ? "positive" : undefined)]]),
    };
  }

  // ---------------- ввод ----------------

  /** Чего ждём: 0 - новое письмо, больше нуля - ответ на письмо с этим номером, меньше нуля - ответ автора на ответ. */
  waiting(p: Player): number | null {
    const w = p.data.btW;
    return w && this.c.now() - w.t < BOTTLE.replyMs ? w.id : null;
  }
  async ask(u: number, id: number): Promise<View> {
    await this.c.mutate(u, (p) => {
      p.data.btW = { id, t: this.c.now() };
      delete p.data.pmTo;
      delete p.data.ghW;
    });
    return {
      text: [id ? "✍ Напишите ответ одним сообщением." : "✍ Напишите письмо одним сообщением.", `От ${id ? BOTTLE.short : BOTTLE.min} до ${BOTTLE.max} знаков. Не называйте себя: так честнее.`, "Передумали? Кнопка ниже или слово «отмена»."].join("\n"),
      kb: inline([[this.b("✖ Отмена", { a: "btX" })]]), fresh: true, snack: "Пишите",
    };
  }
  async cancel(u: number): Promise<View> {
    return this.menu((await this.c.mutate(u, (p) => { delete p.data.btW; })).p);
  }
  async text(u: number, id: number, raw: string): Promise<View> {
    if (/^(отмена|отменить|стоп)$/i.test(raw.trim())) return this.cancel(u);
    const why = badLetter(raw, id ? BOTTLE.short : BOTTLE.min);
    if (why) return { text: `🍾 ${why}\n\nПопробуйте ещё раз или напишите «отмена».`, kb: inline([[this.b("✖ Отмена", { a: "btX" })]]) };
    const body = raw.trim(), now = this.c.now();
    const drop = () => this.c.mutate(u, (p) => { delete p.data.btW; });
    if (!id) {
      await this.c.store.bottleSend(u, body, BOTTLE.send, now).catch(async (e) => { await drop(); throw e; });
      return this.menu((await drop()).p, ["🌊 Бутылка качнулась и поплыла. Ответят - сразу принесу.", ""]);
    }
    if (id < 0) {
      const x = await this.c.store.bottleReply(u, -id, body, now).catch(async (e) => { await drop(); throw e; });
      await drop();
      return {
        text: "✅ Ответ уплыл. Напишут в ответ - сразу принесу.", kb: inline([[this.b("🍾 Бутылка", { a: "bt" })]]),
        after: () => this.carry(x.to, ["🍾 Бутылка вернулась! Автор письма отвечает:", "", `«${body}»`], [[this.b("✍ Ответить", { a: "btA", i: x.id }, "positive"), this.b("⚠ Жалоба", { a: "btB", i: x.id })]]),
      };
    }
    const author = await this.c.store.bottleAnswer(u, id, body, now).catch(async (e) => { await drop(); throw e; });
    const { r } = await this.c.mutate(u, (p) => { delete p.data.btW; return postcard(p, 0.3, this.c.rng); });
    return {
      // сперва говорим «уплыл», потом несём: если ВК думает над чужим письмом, свой ответ человек не ждёт
      after: () => this.carry(author, ["🍾 Бутылка вернулась! Незнакомец отвечает:", "", `«${body}»`], [[this.b("✍ Ответить", { a: "btR", i: id }, "positive"), this.b("⚠ Жалоба", { a: "btB", i: id })], [this.b("🌊 Новое письмо", { a: "btW" })]]),
      text: ["✅ Ответ уплыл к автору.", ...(r ? [`🖼 К бутылке прилипла открытка: «${r}»`] : [])].join("\n"), kb: inline([[this.b("🌊 Ещё письмо", { a: "btO" }, "primary"), this.b("🍾 Бутылка", { a: "bt" })]]) };
  }

  private async carry(to: number, text: string[], rows: Button[][]): Promise<void> {
    await this.c.sendView(to, { text: text.join("\n"), kb: inline(rows) }).catch((e) => console.error("bottle answer", e));
  }

  // ---------------- чтение ----------------

  async open(p: Player): Promise<View> {
    const x = await this.c.store.bottleTake(p.id, BOTTLE.read, this.c.now());
    if (!x) return this.menu(p, ["🌫 Пока ни одной бутылки. Напишите первым: море любит начинающих.", ""]);
    return {
      text: ["🍾 В бутылке записка:", "", `«${x.body}»`, "", "Ответьте, если хочется. Автор узнает только ваши слова и сможет написать ещё."].join("\n"),
      kb: inline([[this.b("✍ Ответить", { a: "btA", i: x.id }, "positive"), this.b("🌊 Отпустить", { a: "btN", i: x.id })], [this.b("⚠ Жалоба", { a: "btB", i: x.id }, "negative")]]),
    };
  }
  async pass(u: number, id: number): Promise<View> {
    await this.c.store.bottlePass(u, id);
    return this.cancel(u);
  }
  async complain(u: number, id: number): Promise<View> {
    const bad = await this.c.store.bottleBad(u, id, this.c.now());
    if (bad) {
      const o = await this.c.owner().catch(() => null);
      if (o) await this.c.sendView(o, await this.judge()).catch((e) => console.error("bottle owner", e));
    }
    const { p } = await this.c.mutate(u, (p) => { delete p.data.btW; });
    return this.menu(p, ["🙏 Спасибо. От этого человека писем больше не будет, а письмо прочтёт хозяин игры.", ""]);
  }

  // ---------------- владелец ----------------

  async judge(pre: string[] = []): Promise<View> {
    const { n, list } = await this.c.store.bottleCourt(1), x = list[0];
    if (!x) return { text: [...pre, "🍾 Жалоб на письма нет."].join("\n") };
    return {
      text: [...pre, `⚠ Жалоб на письма: ${n}`, "", `👤 Автор: №${x.num} ${x.name}`, `🚩 Всего жалоб на него: ${x.total}`, "", `«${x.body}»`].join("\n"),
      kb: inline([[this.b(`⛔ На ${BOTTLE.banDays} дней`, { a: "btJ", i: x.id, y: 1 }, "negative"), this.b("✅ Всё в порядке", { a: "btJ", i: x.id, y: 0 })]]),
    };
  }
  async verdict(id: number, stop: boolean): Promise<View> {
    const ok = await this.c.store.bottleJudge(id, stop ? this.c.now() + BOTTLE.banDays * DAY : null);
    return this.judge([!ok ? "Эту жалобу уже разобрали." : stop ? `⛔ Письма закрыты на ${BOTTLE.banDays} дней.` : "✅ Жалоба снята.", ""]);
  }
}
