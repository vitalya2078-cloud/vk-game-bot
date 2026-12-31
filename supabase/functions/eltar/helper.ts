// «Позвать человека»: вопрос из лички уходит помощнику, ответ возвращается игроку через бота.
// Помощник видит статистику, ошибки и вопросы, находит игрока. Наград, банов и рассылок у него нет.
import type { View } from "./bot.ts";
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Payload } from "./vk.ts";
import type { Draft } from "./whisper.ts";

export const HELP = { perDay: 3, min: 5, max: 1000, key: "helpers", list: 5 };
/** Команды админа, которые можно помощнику: только посмотреть. */
export const HELPER_OPS = new Set(["adm", "adm-stat", "adm-find", "adm-errors"]);
const b = (l: string, k: string, i?: number, c?: "primary" | "positive" | "negative"): Button => btn.cb(l, { a: "hp", k, ...(i ? { i } : {}) }, c);
export const callHuman = (): Button => b("🙋 Позвать человека", "ask");
/** Чужой текст в письме: упоминания никого не зовут. */
const quiet = (s: string) => s.replace(/[\[\]|@*]/g, " ").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

interface Ask { id: number; user_id: number; body: string; at: string; state?: string; answer?: string | null }

export class Helpers {
  constructor(private d: {
    store: Store; owner(): Promise<number>; isAdmin(u: number): Promise<boolean>;
    who(u: number): Promise<string>; hero(u: number): Promise<string>;
    send(u: number, v: View): Promise<unknown>; draft(u: number, x: Draft | null): Promise<unknown>; now(): number;
  }) {}

  async list(): Promise<number[]> {
    const raw = await this.d.store.kvGet(HELP.key).catch(() => null);
    try { return raw ? (JSON.parse(raw) as number[]).map(Number).filter((x) => x > 0) : []; } catch { return []; }
  }
  is = async (u: number) => (await this.list()).includes(u);
  private async staff(u: number): Promise<void> {
    if (!(await this.is(u)) && !(await this.d.isAdmin(u))) throw new GameError("Это кнопка помощника.");
  }

  /** Назначить или снять: одна и та же команда. */
  async toggle(id: number): Promise<View> {
    const l = await this.list(), on = !l.includes(id), next = on ? [...l, id] : l.filter((x) => x !== id);
    if (next.length > 10) throw new GameError("Помощников может быть до десяти.");
    await this.d.store.kvSet(HELP.key, JSON.stringify(next));
    const who = await this.d.who(id);
    if (!on) return { text: `🙋 ${who} больше не помощник.` };
    const ok = await this.d.send(id, { ...this.menuView(0), text: `🙋 Вас назначили помощником бота.\n\n${this.menuView(0).text}` }).then(() => true, () => false);
    return { text: `🙋 ${who} теперь помощник: получает вопросы игроков и отвечает через бота. Выдавать, банить и рассылать не может.${ok ? "" : "\n\n⚠ Написать этому человеку не получилось. Пусть откроет переписку с сообществом и нажмёт «Начать»."}` };
  }
  async all(): Promise<View> {
    const l = await this.list();
    return { text: ["🙋 Помощники", "", ...(l.length ? await Promise.all(l.map(async (x) => `▫ ${await this.d.who(x)}`)) : ["Пока никого: вопросы игроков приходят вам."]), "", "Назначить или снять: «adm-помощник 12», где 12 - ID игрока, id ВК или пересланное сообщение."].join("\n") };
  }

  private menuView(n: number): View {
    return {
      text: ["🙋 Помощник", "", `Ждут ответа: ${n}`, "", "Вопросы игроков приходят сюда сами. Жмёте «Ответить» и пишете текст, игрок получит его от имени бота.", "", "Ещё можно написать:", "• adm-find имя: найти героя", "• adm: статистика", "• adm-errors: последние ошибки"].join("\n"),
      kb: inline([[b("📨 Вопросы", "list", undefined, "primary")], [b("📊 Статистика", "st"), b("⚠ Ошибки", "er")]]),
    };
  }

  /** Слова в личке. null - не про это. */
  async command(u: number, t: string): Promise<View | null> {
    if (/^(?:позвать человека|позови человека|живой человек|оператор|поддержка|вопрос человеку)$/.test(t)) return this.ask(u);
    if (/^(?:помощник|вопросы игроков)$/.test(t) && ((await this.is(u)) || (await this.d.isAdmin(u)))) return t.startsWith("пом") ? this.menuView((await this.d.store.askOpen(1)).n) : this.open(u);
    return null;
  }

  private async ask(u: number): Promise<View> {
    await this.d.draft(u, { peer: 0, at: this.d.now(), k: "ask" });
    return { text: "🙋 Напишите вопрос одним сообщением: что случилось и где.\n\nЕго прочтёт человек и ответит сюда же. Обычно в течение дня.\n\nПередумали: «отмена»." };
  }
  private card(x: Ask, head: string, hero: string, who: string): View {
    return {
      text: [`${head} №${x.id}`, "", who, ...(hero ? [hero] : []), "", `«${x.body.slice(0, HELP.max)}»`].join("\n"),
      kb: inline([[b("✍ Ответить", "an", x.id, "positive"), b("✖ Закрыть", "no", x.id)]]),
    };
  }
  private async open(u: number): Promise<View> {
    const r = await this.d.store.askOpen(HELP.list) as { n: number; list: Ask[] };
    if (!r.n) return { text: "📨 Все вопросы разобраны.", kb: inline([[b("🔄 Проверить", "list")]]) };
    for (const x of r.list.slice(1)) await this.d.send(u, this.card(x, "📨 Вопрос", await this.d.hero(x.user_id), await this.d.who(x.user_id)));
    const x = r.list[0];
    return this.card(x, `📨 Ждут ответа: ${r.n}\n\nВопрос`, await this.d.hero(x.user_id), await this.d.who(x.user_id));
  }

  /** Текст, которого ждали: вопрос игрока или ответ помощника. */
  async input(u: number, x: Draft, raw: string): Promise<View | null> {
    const t = quiet(raw).slice(0, HELP.max);
    if (x.k === "ask") {
      if (t.length < HELP.min) return { text: "🙋 Слишком коротко. Опишите вопрос парой слов или напишите «отмена»." };
      await this.d.draft(u, null);
      const id = await this.d.store.askNew(u, t, HELP.perDay);
      if (!id) return { text: `🙋 За сутки можно задать ${HELP.perDay} вопроса. На прежние ещё ответят.` };
      const v = this.card({ id, user_id: u, body: t, at: "" }, "🙋 Вопрос", await this.d.hero(u), await this.d.who(u));
      let sent = 0;
      for (const h of await this.list()) sent += await this.d.send(h, v).then(() => 1, () => 0);
      if (!sent) { // помощников нет или они недоступны: вопрос не должен пропасть
        const o = await this.d.owner();
        if (o) await this.d.send(o, v).catch((e) => console.error("ask", e));
      }
      return { text: `🙋 Вопрос №${id} передан. Ответ придёт сюда.` };
    }
    if (x.k === "ans") {
      await this.staff(u);
      if (t.length < 2) return { text: "✍ Напишите ответ текстом или «отмена»." };
      await this.d.draft(u, null);
      const r = await this.d.store.askDone(x.id!, u, t) as Ask | null;
      if (!r) return { text: "Этот вопрос уже закрыт: ответил кто-то другой." };
      const ok = await this.d.send(r.user_id, {
        text: `💬 Ответ на ваш вопрос №${r.id}\n\nВы спрашивали:\n«${r.body.slice(0, 200)}${r.body.length > 200 ? "…" : ""}»\n\n${t}`, kb: inline([[b("🙋 Спросить ещё", "ask")]]),
      }).then(() => true, () => false);
      return { text: ok ? `✅ Ответ на вопрос №${r.id} отправлен.` : `⚠ Ответ на вопрос №${r.id} не дошёл: игрок закрыл сообщения.`, kb: inline([[b("📨 Другие вопросы", "list")]]) };
    }
    return null;
  }

  async press(u: number, p: Payload, admin: (op: string) => Promise<View>): Promise<View> {
    if (p.k === "ask") return { ...(await this.ask(u)), fresh: true };
    await this.staff(u);
    if (p.k === "list") return { ...(await this.open(u)), fresh: true };
    if (p.k === "st") return { ...(await admin("adm")), fresh: true };
    if (p.k === "er" || p.k === "era") return { ...(await admin(p.k === "er" ? "adm-errors" : "adm-errors все")), fresh: true };
    const id = Number(p.i), x = await this.d.store.askGet(id) as Ask | null;
    if (!x) throw new GameError("Такого вопроса нет.");
    if (x.state !== "open") return { text: "", snack: "Этот вопрос уже закрыт" };
    if (p.k === "an") {
      await this.d.draft(u, { peer: 0, at: this.d.now(), k: "ans", id });
      return { text: `✍ Напишите ответ на вопрос №${id} следующим сообщением. Жду 15 минут.\n\nИгрок увидит только текст, без вашего имени. Передумали: «отмена».`, fresh: true };
    }
    if (p.k === "no") {
      await this.d.store.askDone(id, u, null);
      return { text: `✖ Вопрос №${id} закрыт без ответа.` };
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }
}
