// Порядок в беседе: запреты ссылок по видам, лимиты и расписание команд, своё имя бота, перенос настроек,
// уборка вышедших, символы и графики, прозвища, девиз и звание.

import { own } from "./call.ts";
import { CHAT_PEER, ChatModule, parseDuration } from "./chat.ts";
import { msk, norm, parseWhen } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import { plural } from "./foes.ts";
import { renderChart } from "./images.ts";
import { mskDay } from "./progress.ts";
import { type ChatExt, DbError, type Store } from "./store.ts";
import { fmt } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";

export const ORDER = { jobs: 10, limits: 20, jobMin: 60, fewMax: 1000, copyMs: 3_600_000 };
export interface Limit { n?: number; g?: number }
export interface Job { id: number; peer: number; u: number; cmd: string }

// ---------- ссылки по видам ----------

export type LinkKind = "s" | "g" | "c";
const LINKS: Record<LinkKind, { name: string; words: string[] }> = {
  s: { name: "ссылки на сайты", words: ["сайты", "сайт", "ссылки на сайты"] },
  g: { name: "ссылки на группы ВК", words: ["группы", "группу", "сообщества", "ссылки на группы"] },
  c: { name: "приглашения в другие беседы", words: ["беседы", "чужие беседы", "приглашения", "ссылки на беседы"] },
};
const URL_RE = /(?:https?:\/\/|www\.)[^\s]+|(?<![\p{L}\p{N}@.])(?:[a-z0-9-]+\.)+(?:ru|com|net|org|io|me|su|рф|info|xyz|gg|tk|cc|site|online|shop|pro|dev|app)(?:\/[^\s]*)?(?![\p{L}\p{N}])/giu;
const INVITE_RE = /(?:vk\.me\/join|vk\.(?:com|ru)\/join|t\.me\/(?:joinchat|\+))/i;
/** Какой запрет нарушает сообщение. own - номер нашего сообщества: обращение к боту не в счёт. */
export function linkHit(text: string, lb: ChatExt["lb"], own = 0): LinkKind | null {
  if (!lb || !text) return null;
  if (lb.c && INVITE_RE.test(text)) return "c";
  if (lb.g) {
    for (const m of text.matchAll(/(?:vk\.(?:com|ru)\/(?:club|public|event)|\[(?:club|public|event))(\d+)/gi)) if (Number(m[1]) !== own) return "g";
  }
  if (lb.s) {
    for (const m of text.matchAll(URL_RE)) {
      const host = m[0].toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[\/?#:]/)[0];
      if (!/(?:^|\.)vk\.(?:com|ru|me|cc)$/.test(host) || host === "vk.cc") if (!INVITE_RE.test(m[0])) return "s";
    }
  }
  return null;
}

// ---------- что можно ставить в расписание ----------

const JOB_RE = new RegExp(`^(?:${[
  "викторина", "набег", "клад", "крокодил", "компания", "забег", "тень", "слова", "города", "квиз", "вопрос дня",
  "герой дня", "пара дня", "газета", "итоги", "летопись", "звания", "дом беседы", "бинго", "питомец", "застава", "елка",
  "правила", "топ(?: [а-я ]{1,30})?", "актив(?: [а-я0-9 ]{1,20})?", "рейтинг бесед", "график(?: онлайна)?", "онлайн", "дни рождения", "праздники",
  "курс", "крипта", "погода [а-я -]{2,30}", "цитата", "кружки", "символы", "заметка [\\p{L}\\p{N}_-]{1,40}", "#[\\p{L}\\p{N}_-]{1,40}",
  "созыв(?: (?:активных|неактивных|онлайн))?(?: .{1,150})?", "напиши .{1,190}",
].join("|")})$`, "u");
export const jobOk = (cmd: string) => JOB_RE.test(norm(cmd));

/** «09:00 викторина» - каждый день, «каждые 3ч набег» - по кругу. */
export function parseJob(arg: string, now: number): { next: number; every: number; cmd: string } | null {
  const a = arg.match(/^(?:в |каждый день (?:в )?)?(\d{1,2})[:.](\d{2})\s+([\s\S]+)$/i);
  if (a) {
    const h = Number(a[1]), mi = Number(a[2]);
    if (h > 23 || mi > 59) return null;
    let t = Date.parse(`${mskDay(now)}T00:00:00Z`) - 3 * 3_600_000 + (h * 60 + mi) * 60_000;
    if (t <= now) t += 86_400_000;
    return { next: t, every: 1440, cmd: a[3].trim() };
  }
  const b = arg.match(/^кажд(?:ые|ый|ую)\s+(\d{1,3}\s*[а-яa-z]+|час|день|неделю)\s+([\s\S]+)$/i);
  if (!b) return null;
  const w = b[1].toLowerCase(), every = w === "час" ? 60 : w === "день" ? 1440 : w === "неделю" ? 10_080 : parseDuration(w.replace(/\s+/g, ""));
  return every ? { next: now + every * 60_000, every, cmd: b[2].trim() } : null;
}
const human = (min: number) => (min % 1440 === 0 ? (min === 1440 ? "каждый день" : `каждые ${min / 1440} ${plural(min / 1440, "день", "дня", "дней")}`)
  : min % 60 === 0 ? (min === 60 ? "каждый час" : `каждые ${min / 60} ${plural(min / 60, "час", "часа", "часов")}`) : `каждые ${min} мин`);

export class Order {
  constructor(private c: ChatModule, private store: Store) {}

  // ---------- проверки на каждое сообщение ----------

  /** Команда под лимитом? Строка - почему сейчас нельзя. Модераторов лимиты не касаются. */
  async blocked(peer: number, u: number, text: string): Promise<string | null> {
    const lim = (await this.c.extra.ext(peer)).lim;
    if (!lim) return null;
    const low = norm(this.c.cleanReason(text)), key = Object.keys(lim).find((k) => low === k || low.startsWith(`${k} `));
    if (!key || (await this.c.perms(peer, u)).rank >= 2) return null;
    const l = lim[key], now = this.c.clock(), r = await this.store.use(peer, u, key, l.n ?? 0, l.g ?? 0, mskDay(now), now);
    if (!r) return null;
    return r < 0 ? `⏳ «${key}»: на сегодня ваши ${l.n} ${plural(l.n!, "раз", "раза", "раз")} кончились. Завтра снова можно.` : `⏳ «${key}» можно вызывать раз в ${this.gap(l.g!)}. Ещё ${r < 60 ? `${r} мин` : `${Math.ceil(r / 60)} ч`}.`;
  }
  private gap(min: number): string {
    return min % 1440 === 0 ? `${min / 1440} дн.` : min % 60 === 0 ? `${min / 60} ч` : `${min} мин`;
  }

  /** Своё имя и знак команд беседы. null - обращения нет. */
  own(ext: ChatExt, raw: string): string | null {
    if (ext.nm) {
      const low = raw.toLowerCase().replace(/ё/g, "е"), nm = ext.nm.toLowerCase().replace(/ё/g, "е");
      if (low.startsWith(nm) && !/[\p{L}\p{N}]/u.test(low[nm.length] ?? "")) return raw.slice(nm.length).replace(/^[\s,:!.?]+/, "").trim() || "меню";
    }
    if (ext.pfx && raw.startsWith(ext.pfx)) {
      const t = raw.slice(ext.pfx.length).trim();
      if (/^[\p{L}#+-]/u.test(t)) return t;
    }
    return null;
  }

  // ---------- команды ----------

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const peer = m.peer_id, u = m.from_id, clean = this.c.cleanReason(text), low = norm(clean), words = low.split(" "), raw = clean.split(/\s+/);
    const w0 = words[0] ?? "", w01 = words.slice(0, 2).join(" "), w02 = words.slice(0, 3).join(" "), rest = (n: number) => raw.slice(n).join(" ").trim();
    const target = this.c.target(m, text);

    // --- ссылки ---
    const lk = low.match(/^(запретить|разрешить) (.+)$/);
    if (lk) {
      const on = lk[1] === "запретить";
      if (["ботов", "боты", "чужих ботов"].includes(lk[2])) return this.c.tools.command({ ...m, text: `антиботы ${on ? "вкл" : "выкл"}` }, `антиботы ${on ? "вкл" : "выкл"}`);
      const k = (Object.keys(LINKS) as LinkKind[]).find((x) => LINKS[x].words.includes(lk[2]));
      if (k) return this.link(peer, u, k, on);
    }
    if (low === "запреты ссылок") return this.links(peer);

    // --- имя и знак ---
    if (w0 === "префикс") {
      if (words.length === 1) {
        const p = (await this.c.extra.ext(peer)).pfx;
        return { text: `🔣 Команды можно начинать с «/», «!»${p ? ` и «${p}»` : ""}.\n\nСвой знак: «префикс ?», убрать: «префикс сброс».` };
      }
      await this.c.need(peer, u, "settings");
      const v = rest(1), off = /^(сброс|удалить|убрать)$/i.test(v);
      if (!off && !/^[^\p{L}\p{N}\s\[\]@#*]{1,3}$/u.test(v)) throw new GameError("Знак: от одного до трёх символов, без букв и цифр. Например «префикс ?».");
      await this.c.extra.setExt(peer, { pfx: off ? null : v });
      return { text: off ? "🔣 Свой знак убран." : `🔣 Готово: «${v}стата» теперь тоже команда.` };
    }
    if (w01 === "имя бота") {
      const v = rest(2).replace(/\s+/g, " ");
      if (!v) {
        const nm = (await this.c.extra.ext(peer)).nm;
        return { text: `🏷 Меня зовут Эль${nm ? `, а в этой беседе ещё и ${nm}` : ""}.\n\nДать своё имя: «имя бота Мудрец», убрать: «имя бота сброс».` };
      }
      await this.c.need(peer, u, "settings");
      const off = /^(сброс|удалить|убрать)$/i.test(v);
      if (!off && (!/^[\p{L}][\p{L}\p{N} -]{1,14}$/u.test(v) || SWEAR_RE.test(v))) throw new GameError("Имя: 2-15 букв. Например «имя бота Мудрец».");
      if (!off && /^(?:бот|кто|что|как|да|нет|все|всем|привет|ну|я|ты|он|она)$/i.test(v)) throw new GameError("Это слово часто пишут в разговоре, я буду откликаться невпопад. Выберите другое.");
      await this.c.extra.setExt(peer, { nm: off ? null : v });
      return { text: off ? "🏷 Снова отзываюсь только на «Эль»." : `🏷 Теперь я здесь ${v}. Проверьте: «${v}, помощь». На «Эль» тоже отзываюсь.` };
    }

    // --- лимиты ---
    if (w0 === "лимит" && /^варн/.test(words[1] ?? "")) return null; // это про наказания, не про команды
    if (w01 === "снять лимиты" && words.length === 2) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { lim: null });
      return { text: "⏳ Все лимиты сняты: команды снова можно вызывать сколько угодно." };
    }
    if (w0 === "лимиты" && words.length === 1) return this.limits(peer);
    if ((w0 === "лимит" && words.length >= 3) || (w01 === "снять лимит" && words.length > 2)) return this.limit(peer, u, w0 === "лимит" ? words.slice(1) : null, words.slice(2).join(" "));
    if (w0 === "лимит") return { text: "⏳ Лимит на команду\n\n«лимит викторина 5»: пять раз в день каждому\n«лимит набег 30м»: каждому не чаще раза в полчаса\n«снять лимит викторина»\n«лимиты»: что ограничено" };

    // --- расписание ---
    if (w0 === "расписание") return words.length === 1 ? this.jobs(peer) : this.jobAdd(peer, u, rest(1));
    if (w0 === "-расписание" || w01 === "удалить расписание") return this.jobDel(peer, u, words[w0 === "-расписание" ? 1 : 2]);
    if (w0 === "таймер") return this.timer(peer, u, rest(1));

    // --- перенос настроек ---
    if (w01 === "скопировать настройки" && words.length === 2) return this.copyFrom(peer, u);
    if (w01 === "вставить настройки") return this.copyTo(peer, u, words[2] ?? "");

    // --- вышедшие и тихони ---
    if (w01 === "кик вышедших") return this.c.tools.massKickAsk(peer, u, "left", 0);
    if (w01 === "чистка вышедших" || w01 === "убрать вышедших") {
      const v = await this.c.shield.cleanLeft(m);
      if (w0 === "чистка") return v;
      const k = await this.c.tools.massKickAsk(peer, u, "left", 0);
      return { ...k, text: `${v.text}\n\n${k.text}` };
    }
    const few = low.match(/^кик (?:меньше|менее|до) (\d{1,4})(?: сообщени[йея])?$/);
    if (few) return this.c.tools.massKickAsk(peer, u, "few", Math.max(1, Math.min(ORDER.fewMax, Number(few[1]))));

    // --- заметки по рангу ---
    const nr = low.match(/^(?:доступ к заметке|ранг заметки) #?([\p{L}\p{N}_-]{1,40}) (\d)$/u);
    if (nr) {
      const me = await this.c.need(peer, u, "notes"), rank = Number(nr[2]);
      if (rank > 5) throw new GameError("Ранги от 0 до 5. 0 откроет заметку всем.");
      if (rank > me.rank) throw new GameError(`Нельзя закрыть выше своего ранга (${me.rank}).`);
      await this.store.noteRank(peer, nr[1], rank).catch((e) => {
        throw e instanceof DbError && e.code === "NOT_FOUND" ? new GameError("Такой заметки нет. Список: «заметки».") : e;
      });
      return { text: rank ? `🔒 Заметку #${nr[1]} открывает ранг ${rank} и выше.` : `🔓 Заметку #${nr[1]} снова видят все.` };
    }

    // --- статистика ---
    if (/^(?:символы|топ символов|символы неделя)$/.test(low)) return this.chars(peer, 7);
    if (/^(?:символы|топ символов) (?:день|сегодня)$/.test(low)) return this.chars(peer, 1);
    if (/^(?:символы|топ символов) (?:месяц|30)$/.test(low)) return this.chars(peer, 30);
    if (low === "мой график" || (w0 === "график" && target && target > 0)) return this.graph(peer, target ?? u);
    if (low === "график онлайна") return this.online(peer);

    // --- прозвища, девиз, звание ---
    if (/^(?:прозвища|список прозвищ|все прозвища)$/.test(low)) {
      const l = await this.store.nicks(peer), n = await this.c.names(l.slice(0, 50).map((x) => x.id), "nom", true);
      return { text: l.length ? ["🏷 Прозвища беседы", "", ...l.slice(0, 50).map((x) => `• ${x.nick}: [id${x.id}|${n.get(x.id) ?? "Участник"}]`), ...(l.length > 50 ? [`и ещё ${l.length - 50}`] : [])].join("\n") : "🏷 Прозвищ пока нет. Взять себе: «прозвище Гроза таверн»." };
    }
    if (w0 === "девиз") {
      if (target && target > 0 && target !== u) throw new GameError("Девиз каждый пишет себе сам. Чтобы записать свой, отправьте его обычным сообщением, не ответом.");
      const v = this.line(rest(1), 80);
      if (!v) throw new GameError("Напишите свой девиз: «девиз Ни дня без приключений». Убрать: «девиз удалить».");
      const off = /^(удалить|сброс|убрать)$/i.test(v);
      await this.store.memberExt(peer, u, { motto: off ? null : v });
      return { text: off ? "🪶 Девиз убран." : `🪶 Девиз записан: «${own(v)}». Видно в карточке: «стата».` };
    }
    if (w01 === "присвоить звание" || w01 === "дать звание") {
      if (!target || target < 0) throw new GameError("Кому? Ответьте на сообщение: «присвоить звание Хранитель чата».");
      await this.c.need(peer, u, "award");
      const v = this.line(rest(2), 30);
      if (!v) throw new GameError("Какое звание? «присвоить звание Хранитель чата».");
      await this.store.memberExt(peer, target, { ttl: v });
      return { text: `🎖 ${await this.c.link(target)} отныне ${v}!` };
    }
    if (w01 === "снять звание") {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять звание».");
      await this.c.need(peer, u, "award");
      await this.store.memberExt(peer, target, { ttl: null });
      return { text: `🎖 Звание снято с ${await this.c.link(target, "gen")}.` };
    }
    return null;
  }

  private line(s: string, max: number): string {
    const v = s.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/[\[\]|@*]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
    if (SWEAR_RE.test(v) || URL_RE.test(v)) throw new GameError("Давайте без ругани и ссылок: это увидят все.");
    URL_RE.lastIndex = 0;
    return v;
  }

  // ---------- ссылки ----------

  private async link(peer: number, u: number, k: LinkKind, on: boolean): Promise<View> {
    const me = await this.c.need(peer, u, "settings"), lb = { ...((await this.c.extra.ext(peer)).lb ?? {}) };
    if (on) lb[k] = 1;
    else delete lb[k];
    await this.c.extra.setExt(peer, { lb: Object.keys(lb).length ? lb : null });
    return { text: `${on ? "🚫 Под запретом" : "✅ Снова можно"}: ${LINKS[k].name}.${on ? "\nСообщения участников с ними буду удалять, модерации это не касается." : ""}${on && !me.botAdmin ? "\n⚠ Сделайте бота администратором, иначе он не сможет удалять." : ""}\n\nВесь список: «запреты ссылок».` };
  }
  private async links(peer: number): Promise<View> {
    const c = await this.store.chat(peer), lb = (await this.c.extra.ext(peer)).lb ?? {};
    const row = (on: boolean, t: string) => `${on ? "🚫" : "▫"} ${t}`;
    return {
      text: ["🔗 Запреты ссылок", "", row(!!c.antilink, "все ссылки разом: «антиссылки вкл»"), row(!!lb.s, "сайты: «запретить сайты»"), row(!!lb.g, "группы ВК: «запретить группы»"),
        row(!!lb.c, "чужие беседы: «запретить беседы»"), row(!!c.antibots, "чужие боты: «запретить ботов»"), "", "Снять: то же самое со словом «разрешить»."].join("\n"),
      priv: true,
    };
  }

  // ---------- лимиты ----------

  private async limit(peer: number, u: number, args: string[] | null, off: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    const lim: Record<string, Limit> = { ...((await this.c.extra.ext(peer)).lim ?? {}) };
    if (!args) {
      if (!lim[off]) throw new GameError("На эту команду лимита нет. Список: «лимиты».");
      delete lim[off];
      await this.c.extra.setExt(peer, { lim: Object.keys(lim).length ? lim : null });
      return { text: `⏳ С команды «${off}» лимит снят.` };
    }
    const v = args.at(-1)!, cmd = args.slice(0, -1).join(" ").replace(/^[\/!]/, ""), n = /^\d{1,3}$/.test(v) ? Number(v) : 0, g = n ? 0 : parseDuration(v) ?? 0;
    if (!cmd || cmd.length > 40 || (!n && !g)) throw new GameError("Напишите: «лимит викторина 5» (раз в день) или «лимит набег 30м» (пауза).");
    if (["помощь", "настройки", "лимит", "лимиты", "меню"].includes(cmd)) throw new GameError("Эту команду ограничивать нельзя.");
    if (!lim[cmd] && Object.keys(lim).length >= ORDER.limits) throw new GameError(`Лимитов может быть до ${ORDER.limits}.`);
    lim[cmd] = n ? { n } : { g };
    await this.c.extra.setExt(peer, { lim });
    return { text: `⏳ «${cmd}»: ${n ? `${n} ${plural(n, "раз", "раза", "раз")} в день` : `раз в ${this.gap(g)}`} на каждого. Модерации не касается.` };
  }
  private async limits(peer: number): Promise<View> {
    const l = Object.entries((await this.c.extra.ext(peer)).lim ?? {});
    return { text: l.length ? ["⏳ Лимиты команд", "", ...l.map(([k, x]) => `• ${k}: ${x.n ? `${x.n} в день` : `раз в ${this.gap(x.g!)}`}`), "", "Снять: «снять лимит викторина»."].join("\n") : "⏳ Лимитов нет. Добавить: «лимит викторина 5» или «лимит набег 30м».", priv: true };
  }

  // ---------- расписание ----------

  private check(cmd: string): void {
    if (cmd.length > 200 || !jobOk(cmd)) throw new GameError("По часам умею игры, сводки, созывы и объявления. Например: викторина, набег, газета, правила, #заметка, созыв, «напиши Всем доброе утро!». Наказания и золото по часам не запускаю.");
    if (SWEAR_RE.test(cmd)) throw new GameError("Давайте без ругани: это увидят все.");
  }
  private async put(peer: number, u: number, cmd: string, next: number, every: number | null): Promise<number> {
    try {
      return await this.store.jobAdd(peer, u, cmd, next, every);
    } catch (e) {
      if (e instanceof DbError && e.code === "LIMIT") throw new GameError(`В расписании уже ${ORDER.jobs} дел. Уберите лишнее: «-расписание номер».`);
      throw e;
    }
  }
  private async jobAdd(peer: number, u: number, arg: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    const j = parseJob(arg, this.c.clock());
    if (!j) throw new GameError("Напишите: «расписание 19:00 викторина» (каждый день) или «расписание каждые 3ч набег».");
    if (j.every < ORDER.jobMin || j.every > 7 * 1440) throw new GameError("Повтор от часа до недели.");
    this.check(j.cmd);
    if (/^созыв/i.test(j.cmd)) {
      await this.c.need(peer, u, "call");
      if (j.every < 720) throw new GameError("Созыв по часам не чаще раза в 12 часов, иначе люди отключат уведомления.");
    }
    const id = await this.put(peer, u, j.cmd, j.next, j.every);
    return { text: `🗓 Записал: «${j.cmd}», ${human(j.every)}.\nПервый раз: ${msk(j.next)} (МСК).\n\nНомер ${id}, убрать: «-расписание ${id}».` };
  }
  private async timer(peer: number, u: number, arg: string): Promise<View> {
    const w = arg ? parseWhen(arg, this.c.clock()) : null;
    if (!w) throw new GameError("Напишите: «таймер 30м викторина» или «таймер 19:00 набег». Команда выполнится один раз.");
    await this.c.need(peer, u, "settings");
    if (w.at - this.c.clock() > 30 * 86_400_000) throw new GameError("Не дальше чем на 30 дней вперёд.");
    this.check(w.body);
    if (/^созыв/i.test(w.body)) await this.c.need(peer, u, "call");
    const id = await this.put(peer, u, w.body, w.at, null);
    return { text: `⏲ «${w.body}» запустится ${msk(w.at)} (МСК).\n\nПередумали? «-расписание ${id}».` };
  }
  private async jobs(peer: number): Promise<View> {
    const l = await this.store.jobs(peer);
    return {
      text: l.length
        ? ["🗓 Расписание беседы", "", ...l.flatMap((j) => [`${j.id}. ${j.cmd}`, `      ${j.every ? `${human(j.every)}, следующий раз` : "один раз"} ${msk(j.next)}`]), "", "Убрать: «-расписание номер»."].join("\n")
        : "🗓 Расписание пустое.\n\n«расписание 19:00 викторина»: каждый день\n«расписание каждые 3ч набег»: по кругу\n«таймер 30м викторина»: один раз",
      priv: true,
    };
  }
  private async jobDel(peer: number, u: number, id: string | undefined): Promise<View> {
    await this.c.need(peer, u, "settings");
    if (!/^\d{1,12}$/.test(id ?? "")) throw new GameError("Укажите номер: «-расписание 12». Список: «расписание».");
    await this.store.jobDel(peer, Number(id)).catch((e) => {
      throw e instanceof DbError && e.code === "NOT_FOUND" ? new GameError("Такого номера в расписании нет.") : e;
    });
    return { text: `🗓 Дело ${id} убрано из расписания.` };
  }

  // ---------- перенос настроек ----------

  private async copyFrom(peer: number, u: number): Promise<View> {
    await this.c.need(peer, u, "settings");
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900_000 + 100_000);
    await this.store.kvSet(`cpy:${u}`, JSON.stringify({ c: code, p: peer, at: this.c.clock() }));
    return { text: `📋 Настройки готовы к переносу.\n\nВ другой беседе, где вы тоже администратор, напишите в течение часа:\n«Эль, вставить настройки ${code}»\n\nПерейдут правила, приветствие, запреты, лимиты, доступы, заметки и автоответы. Участники, варны и баны не переносятся.` };
  }
  private async copyTo(peer: number, u: number, code: string): Promise<View> {
    await this.c.need(peer, u, "settings");
    const s = JSON.parse((await this.store.kvGet(`cpy:${u}`)) || "null") as { c: string; p: number; at: number } | null;
    if (!s || !code || s.c !== code || this.c.clock() - s.at > ORDER.copyMs) throw new GameError("Код не подошёл или устарел. В исходной беседе напишите «скопировать настройки» и возьмите новый.");
    if (s.p === peer) throw new GameError("Это та же самая беседа. Вставлять нужно в другой.");
    await this.c.need(s.p, u, "settings"); // права в исходной беседе могли забрать
    const r = await this.store.chatCopy(s.p, peer);
    await this.store.kvSet(`cpy:${u}`, "");
    await this.c.extra.setExt(peer, {});
    this.c.log(peer, u, 0, "copy", `из беседы ${s.p - CHAT_PEER}`);
    return { text: `📋 Настройки перенесены.\n\n📝 Заметок добавлено: ${r.notes}\n💬 Автоответов: ${r.trig}\n\nСвои заметки и автоответы этой беседы остались. Посмотреть всё: «настройки».` };
  }

  // ---------- статистика ----------

  private async chars(peer: number, days: number): Promise<View> {
    const l = await this.store.charTop(peer, days, 10), n = await this.c.names(l.map((x) => x.u)), when = days === 1 ? "сегодня" : days === 7 ? "за неделю" : "за месяц";
    return {
      text: l.length
        ? [`✍ Кто сколько написал ${when}`, "", ...l.flatMap((x, i) => [`${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${n.get(x.u) ?? "Участник"}`, `      ${fmt(x.n)} ${plural(x.n, "символ", "символа", "символов")}, в среднем ${Math.round(x.n / Math.max(1, x.m))} на сообщение`]), "", "Ещё: «символы сегодня», «символы месяц»."].join("\n")
        : `✍ Символы ${when} ещё не набрались. Считаю с последнего обновления.`,
      priv: true,
    };
  }
  private async graph(peer: number, who: number): Promise<View> {
    const d = await this.store.userGraph(peer, who, 14), all = d.reduce((a, x) => a + x.msgs, 0), ch = d.reduce((a, x) => a + x.chars, 0), name = (await this.c.names([who])).get(who) ?? "Участник";
    if (!all) return { text: `📊 ${await this.c.link(who)} за две недели: ни одного сообщения.` };
    const best = [...d].sort((a, b) => b.msgs - a.msgs)[0];
    const photo = await this.c.upload(peer, await renderChart(d, `${name}: 14 дней`)).catch((e) => (console.error("graph", e), undefined));
    return { text: `📊 ${await this.c.link(who)}, две недели\n\n💬 Сообщений: ${fmt(all)}\n${ch ? `✍ Символов: ${fmt(ch)}\n` : ""}🔥 Лучший день: ${best.day.split("-").reverse().slice(0, 2).join(".")}, ${fmt(best.msgs)}`, photo };
  }
  private async online(peer: number): Promise<View> {
    const now = this.c.clock();
    await this.c.extra.setExt(peer, { onl: new Date(now).toISOString() });
    const l = await this.store.onlineGet(peer, now);
    if (l.length < 2) return { text: "🟢 Начинаю считать, сколько людей в сети. Замер раз в час, первый график будет через пару часов.\n\nЕсли бот не администратор беседы, людей он не видит." };
    const top = [...l].sort((a, b) => b.n - a.n)[0], hour = (t: string) => `${String(new Date(Date.parse(t) + 3 * 3_600_000).getUTCHours()).padStart(2, "0")}:00`;
    const photo = await this.c.upload(peer, await renderChart(l.map((x) => ({ day: "", msgs: x.n, label: hour(x.at).slice(0, 2) })), "Кто в сети по часам, МСК")).catch((e) => (console.error("online chart", e), undefined));
    return { text: `🟢 В сети за сутки\n\n📈 Больше всего: ${top.n} в ${hour(top.at)}\n📊 В среднем: ${Math.round(l.reduce((a, x) => a + x.n, 0) / l.length)}`, photo };
  }
  /** Раз в 10 минут: беседы, которым нужен часовой замер. */
  async sweepOnline(): Promise<number> {
    const now = this.c.clock(), due = await this.store.onlineDue(now, 15);
    await Promise.all(due.map(async (peer) => {
      const n = await this.c.tools.members(peer).then((l) => l.filter((x) => x.id > 0 && x.online).length).catch(() => -1);
      await this.store.onlinePut(peer, now, n);
    }));
    return due.length;
  }
}
