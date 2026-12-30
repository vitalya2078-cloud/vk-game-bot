// Цитаты: у каждого свой список. Фраза ложится на карточку с лицом, именем, беседой и датой.
import { isChat } from "./peers.ts";
import type { View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plain } from "./images.ts";
import { fetchPhoto, quoteCard } from "./memes.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { QuoteRow, Store } from "./store.ts";
import { type Button, btn, inline, type Payload } from "./vk.ts";
import { own } from "./call.ts";

export const QUOTES = { max: 1000, len: 400, u: 40, chat: 300 };
const dmy = (at: string) => { const d = mskDay(Date.parse(at)); return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`; };

export class Quotes implements Pack {
  readonly id = "qt";
  constructor(private c: ChatModule, private st: Store, private vk: { call<T>(m: string, p: Record<string, unknown>): Promise<T> }, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    const { t, peer, u, m, inChat } = x, to = x.to && x.to > 0 ? x.to : null;
    if (/^(?:мои цитаты|мой цитатник)$/.test(t)) return this.page(inChat ? peer : null, u, 0, true);
    if (!inChat) return /^(?:цитаты|цитатник)$/.test(t) ? this.page(null, u, 0, true) : null;
    const src = m.reply_message ? [m.reply_message] : m.fwd_messages ?? [];
    if (/^(?:\+ ?цитата|цитата|цитировать|в цитаты|в цитатник|запиши цитату|запомни цитату|цитат[ау] картинкой|цитата картинка)$/.test(t)) {
      if (src.length) return this.add(peer, u, src);
      if (/картин|запомни|запиши|^в |^\+|цитировать/.test(t)) throw new GameError("Ответьте на сообщение с текстом: «цитата».");
      return this.random(peer);
    }
    if (/^(?:цитаты|цитатник|(?:его|ее|твои) цитаты|цитаты (?:его|ее|этого человека))$/.test(t) && to) return this.page(peer, to, 0, true);
    if (/^(?:цитаты|цитатник|цитаты беседы|все цитаты)$/.test(t)) return this.page(peer, null, 0, true);
    if (/^(?:случайная цитата|цитата беседы)$/.test(t)) return this.random(peer);
    return null;
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const inChat = isChat(peer), who = inChat ? (Number(p.w) || null) : u;
    if (p.k === "s") return this.page(inChat ? peer : null, who, Number(p.i) || 0, false);
    if (p.k === "r" && inChat) return this.random(peer);
    if (p.k === "d") {
      const q = await this.st.quoteOne(Number(p.i));
      if (!q || (inChat && q.peer !== peer)) return { text: "", snack: "Этой цитаты уже нет" };
      const adm = inChat && await this.c.need(peer, u, "settings").then(() => true).catch(() => false);
      if (!(await this.st.quoteDel(q.peer, q.id, u, adm))) return { text: "", snack: "Убрать может автор слов, тот, кто записал, или админ" };
      return { text: "🗑 Цитата убрана.", kb: inline([[this.b("📜 Все цитаты", { k: "s", i: 0, ...(p.w ? { w: p.w } : {}) }, "primary")]]) };
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }
  private b(l: string, p: Record<string, unknown>, color?: "primary" | "positive" | "negative"): Button {
    return btn.cb(l, { a: "pk", m: this.id, ...p }, color);
  }

  private async add(peer: number, u: number, src: { from_id: number; text?: string }[]): Promise<View> {
    const who = src[0].from_id;
    // несколько пересланных подряд от одного человека - одна цитата
    const body = src.filter((r) => r.from_id === who).map((r) => (r.text ?? "").replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1")).join(" ").replace(/\s+/g, " ").trim();
    if (who <= 0) throw new GameError("Цитируем только людей.");
    if (who === u) throw new GameError("Себя не цитируют. Пусть это сделает кто-нибудь другой.");
    if (body.length < 3 || body.length > QUOTES.len) throw new GameError(`Цитата: от 3 до ${QUOTES.len} знаков текста.`);
    if (plain(body, QUOTES.len).length < 2) throw new GameError("Тут одни смайлики, цитировать нечего.");
    if (await this.c.extra.barred(peer, u, who, "цитаты")) return { text: `🙅 ${await this.c.link(who)} просит себя не цитировать.`, note: true };
    const id = await this.st.quoteAdd(peer, who, u, body, QUOTES.max);
    if (!id) return { text: "🗣 Эта цитата уже записана.", kb: inline([[this.b("📜 Все цитаты", { k: "s", i: 0, w: who }, "primary")]]) };
    const q = await this.st.quoteOne(id);
    if (!q) throw new GameError("Цитата не записалась. Попробуйте ещё раз.");
    const photo = await this.pic(q, peer, u);
    return {
      text: photo ? `🗣 Записал в цитаты: ${await this.c.link(who)}` : `🗣 Записал!\n\n${this.words(q)}\n${await this.c.link(who)}`, photo, fresh: true,
      kb: inline([[this.b("📜 Все цитаты", { k: "s", i: 0, w: who }, "primary"), this.b("🗑 Убрать", { k: "d", i: id, w: who })]]),
    };
  }
  /** Одна цитата из списка: чьего-то или всей беседы. Без беседы - личка, там свои изо всех бесед. */
  private async page(peer: number | null, who: number | null, i: number, fresh: boolean): Promise<View> {
    const q = await this.st.quotePage(peer, who, i), name = who && peer ? await this.c.link(who) : "";
    if (!q) {
      return {
        text: [who ? (peer ? `🗣 ${name}: цитат пока нет` : "🗣 Ваших цитат пока нет") : "🗣 Цитатник пуст", "", "Хорошая фраза? Ответьте на неё словом «цитата»."].join("\n"), ...(fresh ? { fresh: true } : {}),
      };
    }
    const at = q.i ?? 0, n = q.n ?? 1, w = who ? { w: who } : {}, photo = await this.pic(q, peer ?? q.who, q.who);
    const head = `${who ? (peer ? `🗣 Цитаты: ${name}` : "🗣 Мои цитаты") : "🗣 Цитаты беседы"}\n${at + 1} из ${n}`;
    return {
      text: photo ? head : `${head}\n\n${this.words(q)}\n${who ? "" : `${await this.c.link(q.who)}, `}${dmy(q.at)}`, photo, ...(fresh ? { fresh: true } : {}),
      kb: inline([...(n > 1 ? [[this.b("⬅ Назад", { k: "s", i: (at + n - 1) % n, ...w }, "primary"), this.b("Дальше ➡", { k: "s", i: (at + 1) % n, ...w }, "primary")]] : []), [this.b("🗑 Убрать", { k: "d", i: q.id, ...w })]]),
    };
  }
  private async random(peer: number): Promise<View> {
    const r = await this.st.quoteGet(peer), q = r && await this.st.quoteOne(r.id);
    if (!q) return this.page(peer, null, 0, true);
    const photo = await this.pic(q, peer, q.who);
    return {
      text: photo ? "🗣 Цитата беседы" : `🗣 Цитата беседы\n\n${this.words(q)}\n${await this.c.link(q.who)}, ${dmy(q.at)}`, photo, fresh: true,
      kb: inline([[this.b("🎲 Ещё одна", { k: "r" }, "primary"), this.b("📜 Все цитаты", { k: "s", i: 0 }, "primary")]]),
    };
  }
  private words = (q: QuoteRow) => `«${own(q.body)}»`;

  /** Картинка цитаты: рисуем один раз. undefined - картинки выключены, кончились на сегодня или ВК не принял: тогда словами. */
  private async pic(q: QuoteRow, peer: number, u: number): Promise<string | undefined> {
    if (isChat(peer) && (await this.c.extra.ext(peer)).mem === false) return undefined;
    if (q.pic) return q.pic;
    const day = mskDay(this.now());
    if (await this.st.use(q.peer, u, "цитаты", QUOTES.u, 0, day, this.now()) || await this.st.use(q.peer, 0, "цитаты", QUOTES.chat, 0, day, this.now())) return undefined;
    try {
      if (!q.title) { // беседа новая, название ещё не спрашивали
        const r = { peer_id: q.peer, title: null as string | null, title_ts: null };
        await this.c.freshTitles([r]);
        q.title = r.title;
      }
      const p = (await this.vk.call<{ first_name: string; last_name?: string; photo_200?: string }[]>("users.get", { user_ids: q.who, fields: "photo_200" }).catch(() => []))?.[0];
      const face = p?.photo_200 ? await fetchPhoto(p.photo_200).catch(() => null) : null;
      const jpg = await quoteCard({ text: q.body, who: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || `id${q.who}`, day: dmy(q.at), chat: q.title ? ChatModule.safeTitle(q.title) : "", face });
      const pic = await this.c.upload(peer, jpg);
      await this.st.quotePic(q.id, pic);
      return pic;
    } catch (e) {
      console.error("quote", e);
      return undefined;
    }
  }
}
