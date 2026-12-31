// Общее для всех бесед с проверкой владельца: копилка РП-действий, картинки к действиям и витрина бесед.
import { isChat } from "./peers.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { GameError, type Rng } from "./engine.ts";
import { plural } from "./foes.ts";
import { fetchPhoto, photoUrl } from "./memes.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { rpFind } from "./rp.ts";
import { DbError, type Offer, type RpRow, type Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";

const TTL = 60_000, MAX_WAIT = 5, ABOUT = 200;
const key = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
const KIND: Record<string, string> = { act: "РП-действие в общую копилку", pic: "Картинка к действию", show: "Беседа на витрину" };

/** Уровень беседы: 100, 400, 900 сообщений и так далее. Купить нельзя, только наговорить. */
export const chatLevel = (all: number): { lvl: number; left: number } => { const lvl = Math.floor(Math.sqrt(all / 100)) + 1; return { lvl, left: 100 * lvl * lvl - all }; };

export class Offers implements Pack {
  readonly id = "off";
  owner: () => Promise<number> = () => Promise.resolve(0);
  isOwner: (u: number) => Promise<boolean> = () => Promise.resolve(false);
  send: (peer: number, v: View) => Promise<unknown> = () => Promise.resolve();
  link: (peer: number) => Promise<string> = () => Promise.reject(new Error("нет ссылки"));
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private upload: (peer: number, jpg: Uint8Array) => Promise<string>) {}

  // ---------------- что уже одобрено ----------------

  private at = 0;
  private acts: RpRow[] = [];
  private pics = new Map<string, string[]>();
  private async load(): Promise<void> {
    if (Date.now() - this.at < TTL) return;
    try {
      const [a, p] = await Promise.all([this.st.offers("act", "ok", 1000), this.st.offers("pic", "ok", 1000)]);
      this.acts = a.map((o) => ({ id: o.id, word: o.word, emoji: String(o.body.emoji), body: String(o.body.body), hot: !!o.body.hot, off: false, author: o.by_id }));
      this.pics = new Map();
      for (const o of p) this.pics.set(o.word, [...(this.pics.get(o.word) ?? []), String(o.body.att)]);
      this.at = Date.now();
    } catch (e) {
      console.error("offers", e);
    }
  }
  /** Действия из общей копилки. */
  async common(): Promise<RpRow[]> {
    await this.load();
    return this.acts;
  }
  /** Картинка к действию: не каждый раз, чтобы беседа не превращалась в альбом. */
  async pic(word: string): Promise<string | undefined> {
    await this.load();
    const l = this.pics.get(word);
    return l && this.rng() < 0.5 ? l[Math.floor(this.rng() * l.length)] : undefined;
  }

  private async put(kind: string, word: string, body: Record<string, unknown>, peer: number, u: number, show: (id: number) => View): Promise<void> {
    const o = await this.owner();
    if (!o) throw new GameError("Проверять предложения сейчас некому. Попробуйте позже.");
    const id = await this.st.offerNew(kind, word, body, peer, u, MAX_WAIT).catch((e) => {
      if (e instanceof DbError && e.code === "WAIT") throw new GameError(`На проверке уже ${MAX_WAIT} ваших предложений. Дождитесь ответа.`);
      if (e instanceof DbError && e.code === "EXISTS") throw new GameError("Такое уже есть или ждёт проверки.");
      throw e;
    });
    const v = show(id), p = { a: "pk", m: this.id, i: id };
    await this.send(o, { ...v, text: `📥 ${KIND[kind]}\n\n${v.text}\n\nСнять потом: adm-снять ${id}`, kb: inline([[btn.cb("✅ Взять", { ...p, k: "y" }, "positive"), btn.cb("❌ Не брать", { ...p, k: "n" }, "negative")]]) });
  }

  /** Действие на проверку владельцу. */
  async suggest(peer: number, u: number, r: { word: string; emoji: string; body: string }, hot: boolean): Promise<View> {
    await this.put("act", r.word, { emoji: r.emoji, body: r.body, hot }, peer, u, () => ({ text: [`${r.emoji} рп ${r.word}${hot ? " 🔞" : ""}`, r.body, "", `Беседа ${peer}, предложил id${u}`].join("\n"), plain: true }));
    return { text: `🌍 «рп ${r.word}» отправлено на проверку. Понравится, и действие заработает во всех беседах.` };
  }

  // ---------------- команды ----------------

  /** «рп …»: общая копилка и картинки. null - не наше. */
  async service(m: IncomingMessage, low: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id;
    if (/^(?:общие|копилка|общая копилка)$/.test(low)) {
      const l = await this.common(), hot = (await this.c.extra.ext(peer)).rp18 !== false, open = l.filter((x) => hot || !x.hot);
      return {
        text: ["🌍 Общая копилка", "Лучшие действия из разных бесед, работают везде.", "", ...(open.length ? open.slice(-40).map((x) => `${x.emoji} ${x.word}${x.hot ? " 🔞" : ""}`) : ["Пока пусто, ваше может стать первым."]),
          "", "Предложить своё: «рп предложить».",
          "Действие своей беседы: «рп в копилку слово».", "Предложить картинку: пришлите её с подписью «рп картинка обнять».", "Каждое предложение сначала проверяют."].join("\n"), priv: true,
      };
    }
    const r = low.match(/^(в копилку|картинка)(?: (.+))?$/);
    if (!r) return null;
    const word = key(r[2] ?? "").replace(/[.!?,]+$/, "");
    if (r[1] === "в копилку") {
      const row = (await this.st.rpList(peer)).find((x) => x.word === word && !x.off);
      if (!row) return { text: "🌍 Какое действие? Назовите своё из списка «рп свои»: «рп в копилку подкинуть».", note: true };
      if (row.author !== u) await this.c.need(peer, u, "settings");
      return this.suggest(peer, u, row, row.hot);
    }
    const hit = rpFind(word, true), act = hit && !hit.rest ? hit.act : null, name = act ? key(act.words[0]) : (await this.common()).find((x) => x.word === word && !x.hot)?.word;
    if (!name) return { text: "🖼 К какому действию? Пришлите картинку с подписью «рп картинка обнять».", note: true };
    if (act?.group === "hot") return { text: "🖼 К действиям 18+ картинки не беру.", note: true };
    const url = photoUrl(m);
    if (!url) return { text: "🖼 А где картинка? Приложите её к команде или ответьте на сообщение с ней.", note: true };
    const o = await this.owner(), att = await this.upload(o || peer, await fetchPhoto(url));
    await this.put("pic", name, { att }, peer, u, () => ({ text: `рп ${name}\nБеседа ${peer}, предложил id${u}`, plain: true, photo: att }));
    return { text: `🖼 Картинка для «рп ${name}» отправлена на проверку. Спасибо!` };
  }

  async command(x: Ask): Promise<View | null> {
    if (/^(?:витрина|витрина бесед|найти беседу|куда зайти)$/.test(x.t)) return this.pick(x.inChat ? x.peer : 0, 0);
    if (!x.inChat) return null;
    if (/^(?:уровень беседы|беседа уровень)$/.test(x.t)) {
      const l = await this.st.chatLvl(x.peer), v = chatLevel(l.all);
      return { text: [`🏅 Уровень беседы: ${v.lvl}`, "", `До следующего: ${v.left} ${plural(v.left, "сообщение", "сообщения", "сообщений")}`, `За неделю: ${l.people} ${plural(l.people, "человек", "человека", "человек")}, ${l.msgs} ${plural(l.msgs, "сообщение", "сообщения", "сообщений")}`, "", "Чем живее беседа, тем чаще её показывает «витрина»."].join("\n") };
    }
    const r = x.raw.match(/^витрина (вкл|выкл)(?:\s+([\s\S]+))?$/i);
    if (!r) return null;
    await this.c.need(x.peer, x.u, "settings");
    return { text: await this.show(x.peer, x.u, r[1].toLowerCase() === "вкл", r[2] ?? ""), note: true };
  }

  /** Поставить беседу на витрину или убрать. Ссылку-приглашение отдаём только тому, кому беседа выпала. */
  async show(peer: number, u: number, on: boolean, about: string): Promise<string> {
    const c = await this.st.chat(peer);
    if (!on) {
      await this.st.offerDrop("show", String(peer));
      await this.c.extra.setExt(peer, { show: null });
      return "🚪 Беседы на витрине больше нет.";
    }
    const pr = await this.c.perms(peer, u);
    if (!pr.vkAdmin || pr.rank < 4) throw new GameError("Поставить беседу на витрину может только её администратор: туда придут незнакомые люди.");
    if (!c.bot_admin) throw new GameError("Чтобы пускать гостей по ссылке, мне нужны права администратора беседы.");
    const text = about.replace(/[@*\[\]|]/g, "").replace(/\s+/g, " ").trim().slice(0, ABOUT), title = ChatModule.safeTitle(c.title);
    if (SWEAR_RE.test(`${text} ${title}`)) throw new GameError("Без грубых слов, пожалуйста: описание увидят незнакомые люди.");
    if (/https?:|vk\.(?:com|ru)|t\.me/i.test(text)) throw new GameError("Ссылки в описании не нужны, приглашение я сделаю сам.");
    await this.put("show", String(peer), { title, about: text }, peer, u, () => ({ text: [`«${title}»`, text || "Без описания", "", `Беседа ${peer}, админ id${u}`].join("\n"), plain: true }));
    await this.c.extra.setExt(peer, { show: true });
    return `🚪 «${title}» ждёт проверки, потом беседу увидят те, кто напишет «витрина».\n\nОписание: ${text || "нет. Добавить: «витрина вкл Уютная беседа про кино»"}\nУбрать: «витрина выкл»`;
  }

  private async pick(peer: number, skip: number): Promise<View> {
    const s = await this.st.showPick(peer, skip);
    if (!s) return { text: "🚪 На витрине пока пусто.\n\nАдмин беседы может поставить туда свою: «витрина вкл Описание».", priv: true };
    const url = await this.link(s.peer).catch(() => "");
    if (!url) return { text: "🚪 Эта беседа сейчас закрыта для гостей.", kb: inline([[btn.cb("🎲 Другая", { a: "pk", m: this.id, k: "s", i: s.id }, "primary")]]), priv: true };
    return {
      text: [`🚪 «${s.title}»${s.all ? `, ${chatLevel(s.all).lvl} уровень` : ""}`, ...(s.about ? ["", s.about] : []), "", `За неделю: ${s.people} ${plural(s.people, "человек", "человека", "человек")}, ${s.msgs} ${plural(s.msgs, "сообщение", "сообщения", "сообщений")}`, "", "Правила там свои, начните с «привет»."].join("\n"),
      kb: inline([[btn.link("🚪 Зайти", url), btn.cb("🎲 Другая", { a: "pk", m: this.id, k: "s", i: s.id }, "primary")], [btn.cb("🚩 Пожаловаться", { a: "pk", m: this.id, k: "bad", i: s.id })]]), priv: true,
    };
  }

  // ---------------- кнопки ----------------

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const i = Number(p.i) || 0;
    if (p.k === "s") return this.pick(isChat(peer) ? peer : 0, i);
    if (p.k === "bad") {
      if (!(await this.st.use(0, u, `жалоба:${i}`, 1, 0, "2020-01-01", Date.now()))) await this.c.rp.report(`🚩 Жалоба на беседу с витрины, номер ${i}, от id${u}.\n\nСнять: adm-снять ${i}`);
      return { text: "", snack: "Спасибо, проверим." };
    }
    if (!(await this.isOwner(u)) || peer !== u) throw new GameError("Эта кнопка только для владельца бота.");
    if (p.k !== "y" && p.k !== "n") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return { text: await this.judge(i, p.k === "y") };
  }

  /** Решение владельца. Автору пишем в личку, если она открыта. */
  async judge(id: number, ok: boolean): Promise<string> {
    const o = await this.st.offerSet(id, ok ? "ok" : "no");
    if (!o) return "Уже решено.";
    this.at = 0;
    const what = this.name(o);
    if (!ok && o.kind === "show") await this.c.extra.setExt(o.peer_id, { show: null }).catch((e) => console.error("show", e));
    await this.send(o.by_id, { text: ok ? `✅ Проверку прошло: ${what}. Спасибо!` : `Проверку не прошло: ${what}.` }).catch(() => {}); // личка закрыта
    return `${ok ? "✅ Взяли" : "❌ Не берём"}: ${what}`;
  }
  private name(o: Offer): string {
    return o.kind === "act" ? `действие «рп ${o.word}»` : o.kind === "pic" ? `картинка к «рп ${o.word}»` : `беседа «${o.body.title}» на витрине`;
  }
}
