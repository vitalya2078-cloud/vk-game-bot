// Новички беседы: приветствие с карточкой одним сообщением, анкета «о себе» и автокик тех, кто вошёл и молчит.

import { alive } from "./person.ts";
import { bdLine } from "./chat3.ts";
import type { PersonCard } from "./store.ts";
import type { ChatModule } from "./chat.ts";
import { CLASSES } from "./content.ts";
import { GameError } from "./engine.ts";
import type { View } from "./bot.ts";
import type { ChatRow, Store } from "./store.ts";
import { btn, Button, fmt, inline } from "./vk.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Сколько ждём текст анкеты после кнопки; варианты срока на пульте (0 - выключено). */
const ASK_MS = 10 * 60_000;
export const QUIET_STEPS = [0, 3, 7, 14, 30];
/** За сколько до исключения предупреждаем: за сутки, при сроке в один день - за полдня. */
const LINE = "━━━━━━━━━━━━";
export const warnLead = (d: number) => (d > 1 ? DAY : DAY / 2);
const days = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "день" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "дня" : "дней"}`;

export class Newcomers {
  constructor(private c: ChatModule, private store: Store, private now: () => number = Date.now) {}

  /** Показывать ли, кто пришёл: да, пока админ не выключил. */
  private on = (c: ChatRow) => c.ext?.card !== false;

  /** Вошёл участник. null - админ выключил приветствие. */
  async greet(peer: number, user: number, by: number, captchaMin: number, ask: string | null = null): Promise<View | null> {
    const chat = await this.store.chat(peer), nk = chat.ext?.nk;
    await this.store.memberExt(peer, user, { jn: new Date(this.now()).toISOString(), jw: null }).catch((e) => console.error("jn", e));
    const hi = chat.ext?.hi !== false;
    if (!hi && !chat.captcha && !nk && !ask) return null;
    if (hi) await this.hint(peer, chat);
    const [who, me] = await Promise.all([this.c.link(user), this.store.cardOf(peer, user)]), own = hi ? chat.welcome : null;
    const hello = own ? own.replace(/\{имя\}|\{name\}/gi, who) + (/\{имя\}|\{name\}/i.test(own) ? "" : `\n\n👋 ${who}`) : `👋 ${who}, ${me.msgs ? "с возвращением" : "добро пожаловать"}!`;
    const lines = [hello], rows: Button[][] = [], rules = btn.cb("📜 Правила", { a: "cmA", t: "-", k: "rules" });
    if (hi) {
      const f = this.on(chat) ? await this.facts(user) : null;
      if (f) lines.push("", ...(by > 0 && by !== user ? [`🤝 По приглашению: ${await this.c.link(by)}`] : []), ...f.lines);
      const old = !!me.about || !!(await this.store.saved(user, peer))?.about;
      if (old) lines.push("", "📜 Ваша анкета сохранилась. Показать её здесь или написать новую?");
      else lines.push("", ...(own ? [] : ["Расскажите о себе: как зовут, откуда, чем увлекаетесь."]), "Нажмите «📝 О себе» и напишите ответ, анкету увидят все в беседе."); // в своём тексте админ уже сказал, о чём рассказать
      if (old) rows.push([btn.cb("📜 Показать мою анкету", { a: "anU" }, "positive")], [btn.cb("✏ Создать новую", { a: "anq" }), ...(chat.rules ? [rules] : [])]);
      else rows.push([btn.cb("📝 О себе", { a: "anq" }, "primary"), ...(chat.rules ? [rules] : f && !f.hero ? [await this.c.dmLink()] : [])]);
    }
    if (ask) lines.push("", ask);
    if (nk) lines.push("", `⏳ Напишите в беседу хотя бы одно сообщение за ${days(nk.d)}, иначе место освободится.`);
    if (chat.captcha) {
      lines.push("", `🤖 Подтвердите, что вы человек: нажмите кнопку в течение ${captchaMin} мин., иначе я исключу вас из беседы.`);
      rows.unshift([btn.cb("✅ Я не бот", { a: "cap", o: user }, "positive")]);
    }
    return { text: lines.join("\n"), ...(rows.length ? { kb: inline(rows) } : {}), fresh: true };
  }

  /** Участник вышел сам. out - уже исключён, вернуться можно только по приглашению. */
  async bye(peer: number, user: number, out: boolean): Promise<View | null> {
    const chat = await this.store.chat(peer);
    if (chat.ext?.bye === false) return null;
    await this.hint(peer, chat);
    const [who, m] = await Promise.all([this.c.link(user), this.store.chatMember(peer, user)]), from = m.ext?.jn ?? m.first_seen;
    const n = from ? Math.floor((this.now() - Date.parse(from)) / DAY) : 0, was = n > 0 ? days(n) : "меньше дня";
    const own = chat.ext?.bt;
    return {
      text: [
        own ? own.replace(/\{имя\}|\{name\}/gi, who).replace(/\{дней\}|\{дни\}/gi, was) + (/\{имя\}|\{name\}/i.test(own) ? "" : `\n\n🚪 ${who}`) : `🚪 ${who} покидает беседу.\nВместе с нами: ${was}.`,
        ...(out ? ["Вернуться можно только по приглашению."] : []),
      ].join("\n"),
    };
  }

  /** Один раз на беседу: рассказать админу в личке, что встречаем и провожаем, и как это выключить. */
  private async hint(peer: number, c: ChatRow): Promise<void> {
    if (c.ext?.hh) return;
    await this.c.extra.setExt(peer, { hh: true });
    const t = c.title ? `беседе «${c.title.replace(/[\[\]|@*]/g, "")}»` : "вашей беседе";
    await this.c.tellAdmin(peer, [
      `👋 Теперь я встречаю новичков и прощаюсь с вышедшими в ${t}.`, "", ...(c.leave_kick ? ["Кто вышел сам, того исключаю: вернуться можно по приглашению.", ""] : []),
      "Свой текст или выключить, пишите прямо в беседе:", "«Эль, приветствие Привет, {имя}!»", "«Эль, прощание Пока, {имя}!»", "«Эль, приветствие выкл»", "«Эль, прощание выкл»", ...(c.leave_kick ? ["«Эль, автокик выкл»"] : []),
    ].join("\n")).catch((e) => console.error("hint", e));
  }

  /** Свой текст встречи и прощания: «вкл» - обычный, «выкл» - молчать. */
  async setText(peer: number, k: "hi" | "bye", v: string): Promise<string> {
    const hi = k === "hi", name = hi ? "👋 Приветствие" : "🚪 Прощание";
    if (!v) throw new GameError(hi ? "Напишите: «приветствие Добро пожаловать, {имя}!», «приветствие вкл» или «приветствие выкл»." : "Напишите: «прощание Пока, {имя}! Вместе: {дней}», «прощание вкл» или «прощание выкл».");
    const off = /^(выкл|удалить)$/i.test(v), on = /^вкл$/i.test(v), t = off || on ? "" : v.slice(0, 1000);
    if (hi) await this.store.chatSet(peer, "welcome", t);
    await this.c.extra.setExt(peer, { [k]: off ? false : null, ...(hi ? {} : { bt: t || null }), hh: true });
    return off ? `${name} выключено.` : on ? `${name} включено, текст обычный.` : `${name} сохранено. {имя} заменится на имя человека.`;
  }

  private async facts(user: number): Promise<{ hero: boolean; lines: string[] }> {
    const [n, p] = await Promise.all([this.store.newcomer(user), this.store.getPlayer(user)]);
    const h = p && !p.banned ? p : null;
    return {
      hero: !!h,
      lines: [
        h ? `⚔ Герой: ${CLASSES[h.cls].emoji} ${h.name}, ${CLASSES[h.cls].name}, ${h.level} ур.` : "⚔ Героя в Эльтаре пока нет",
        ...(n.all ? [`💬 Сообщений в беседах со мной: ${fmt(n.all)}, за месяц ${fmt(n.month)}`] : []),
      ],
    };
  }

  /** Кнопка «О себе»: следующее сообщение нажавшего станет его анкетой. */
  async ask(user: number, peer: number): Promise<View> {
    await this.store.memberExt(peer, user, { aw: new Date(this.now() + ASK_MS).toISOString() });
    return { text: `📝 ${await this.c.link(user)}, расскажите о себе следующим сообщением: как зовут, откуда, чем увлекаетесь. Пишите только то, что готовы показать всем.\n\nЖду 10 минут. Передумали: «отмена».`, priv: true };
  }

  /** Сообщение того, от кого ждём анкету. null - это не анкета. */
  async input(peer: number, user: number, until: string | undefined, text: string): Promise<string | null> {
    if (!until || !text || /^[\/!]|^(эль|летописец)(?![а-яё])/i.test(text)) return null;
    await this.store.memberExt(peer, user, { aw: null });
    if (Date.parse(until) < this.now()) return null;
    if (/^(отмена|отменить|стоп)$/i.test(text)) return "✖ Хорошо, в другой раз.";
    return this.save(peer, user, text);
  }

  async save(peer: number, user: number, text: string): Promise<string> {
    const drop = /^(удалить|сброс|-)$/i.test(text);
    // чужие упоминания в анкете никого не должны звать
    const v = drop ? "" : text.replace(/[\[\]|@*]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000);
    if (!drop && !v) throw new GameError("Напишите пару слов о себе.");
    await this.store.memberSet(peer, user, "about", v);
    await this.store.memberExt(peer, user, { ng: drop ? true : null });
    return drop ? "📝 Анкета убрана." : `📝 ${await this.c.link(user)}, записал. Посмотреть: «Эль, анкета».`;
  }

  /** Анкета: свою можно менять, чужую читать. */
  async profile(peer: number, id: number, u: number): Promise<View> {
    const me = id === u, [who, x, f] = await Promise.all([this.c.link(id), this.store.cardOf(peer, id), this.facts(id)]), e = x.ext ?? {}, g = x.shared;
    const aw = alive(x.awards, this.now()).length;
    const live = !!g && !e.ng, same = live && (["about", "nick"] as const).every((k) => (x[k] ?? "") === (g[k] ?? "")) && (e.motto ?? "") === (g.motto ?? "") && (e.bd ?? "") === (g.bd ?? "") && (e.by ?? 0) === (g.by ?? 0);
    const any = !!(x.about || x.nick || e.motto || e.bd);
    const all = !me ? [] : [...(!same && any ? [btn.cb("🌍 Показать везде", { a: "anG", on: 1 }, "positive")] : []), ...(g ? [btn.cb("🔒 Только здесь", { a: "anG", on: 0 })] : [])];
    return {
      text: [
        `📜 Анкета: ${who}`, ...(e.motto ? [`🪶 «${e.motto}»`] : []), LINE, "",
        ...(x.nick || e.bd ? [...(x.nick ? [`🏷 Прозвище: ${x.nick}`] : []), ...(e.bd ? [`🎂 День рождения: ${bdLine(e.bd, e.by, this.now())}`] : []), ""] : []),
        x.about || (me ? "Вы пока ничего о себе не рассказали." : "Пока ничего о себе не рассказывает."), "", LINE,
        ...f.lines, ...(aw ? [`🏅 Наград в этой беседе: ${aw}`] : []), ...(x.rep ? [`⭐ Репутация: ${x.rep > 0 ? "+" : ""}${x.rep}`] : []),
        ...(all.length ? ["", same ? "🌍 Эту анкету видно во всех беседах со мной." : g ? "🌍 Во всех беседах видна ваша общая анкета, а здесь своя." : "🌍 Можно показывать её во всех беседах со мной: заполнять заново не придётся."] : []),
      ].join("\n"),
      kb: inline([[...(me ? [btn.cb(x.about ? "✏ Изменить" : "📝 О себе", { a: "anq" }, "primary"), ...(any ? [btn.cb("🖼 Открыткой", { a: "pk", m: "pal", k: "mk" })] : [])] : []), ...(me && any ? [] : [this.c.person.back(id)])], ...(all.length ? [all] : []), ...(me && any ? [[this.c.person.back(id)]] : [])]), priv: true,
    };
  }

  /** «Показать мою анкету» под приветствием: сохранённая появляется и в этой беседе, видят её все. */
  async use(peer: number, u: number): Promise<View> {
    const [m, v] = await Promise.all([this.store.chatMember(peer, u), this.store.saved(u, peer)]);
    if (!m.about && !v?.about) return { text: "", snack: "Сохранённой анкеты у вас пока нет: нажмите «О себе»" };
    if (!m.about && (await this.store.person(u))?.about) await this.store.memberExt(peer, u, { ng: null }); // общая и так видна, копия не нужна
    else if (!m.about && v) {
      await this.store.memberSet(peer, u, "about", v.about!);
      if (v.nick && !m.nick) await this.store.memberSet(peer, u, "nick", v.nick);
      const e = m.ext ?? {};
      await this.store.memberExt(peer, u, { ng: null, ...(v.motto && !e.motto ? { motto: v.motto } : {}), ...(v.bd && !e.bd ? { bd: v.bd, by: v.by ?? null } : {}) });
    }
    return { ...(await this.profile(peer, u, 0)), priv: undefined, fresh: true };
  }

  /** Общая анкета: on - то, что видно здесь, показывать во всех беседах; иначе оставить только в этой. */
  async share(peer: number, u: number, on: boolean): Promise<View> {
    const x = await this.store.cardOf(peer, u), e = x.ext ?? {};
    if (on) {
      const v: PersonCard = { ...(x.about ? { about: x.about } : {}), ...(x.nick ? { nick: x.nick } : {}), ...(e.motto ? { motto: e.motto } : {}), ...(e.bd ? { bd: e.bd } : {}), ...(e.by ? { by: e.by } : {}) };
      if (!Object.keys(v).length) throw new GameError("Сначала расскажите о себе: «анкета Имя, город, чем увлекаетесь».");
      await this.store.personSet(u, v);
      await this.store.memberExt(peer, u, { ng: null });
    } else if (x.shared) {
      // здесь всё остаётся как было
      if (!e.ng) {
        if (x.about) await this.store.memberSet(peer, u, "about", x.about);
        if (x.nick) await this.store.memberSet(peer, u, "nick", x.nick);
        await this.store.memberExt(peer, u, { motto: e.motto ?? null, bd: e.bd ?? null, by: e.by ?? null });
      }
      await this.store.personSet(u, null);
    }
    return { ...(await this.profile(peer, u, u)), snack: on ? "🌍 Теперь анкету видно везде" : "🔒 Анкета только в этой беседе" };
  }

  /** null - это не команда новичков. */
  async command(m: { peer_id: number; from_id: number }, text: string, target: number | null): Promise<View | null> {
    const s = text.toLowerCase().replace(/ё/g, "е").trim(), peer = m.peer_id, u = m.from_id;
    if (s === "анкета везде" || s === "анкета только здесь") return this.share(peer, u, s === "анкета везде");
    if (s === "анкета" || /^анкета[\s@\[]/.test(s)) {
      const v = this.c.cleanReason(text).slice(6).trim();
      if (v && !target) return { text: await this.save(peer, u, v), priv: true };
      return this.profile(peer, target && target > 0 ? target : u, u);
    }
    let r = s.match(/^автокик (?:новичков|новых|тихих)(?: (\S+))?/);
    if (r) {
      const me = await this.c.need(peer, u, "settings"), off = /^(выкл|0)$/.test(r[1] ?? "");
      const d = off ? 0 : r[1] === "вкл" ? 7 : Number(r[1]);
      if (!off && !(Number.isInteger(d) && d >= 1 && d <= 60)) throw new GameError("Например: «автокик новичков 7» (от 1 до 60 дней) или «автокик новичков выкл».");
      await this.setQuiet(peer, d);
      return {
        text: d ? `⏳ Кто войдёт и промолчит ${days(d)}, того исключу. Предупрежу заранее. Старых участников и модерацию не трогаю.${me.botAdmin ? "" : "\n⚠ Сделайте меня администратором беседы, иначе исключать не смогу."}` : "⏳ Тихих новичков больше не исключаю.",
      };
    }
    r = s.match(/^карточка нович\S+(?: (\S+))?/);
    if (r) {
      await this.c.need(peer, u, "settings");
      if (r[1] !== "вкл" && r[1] !== "выкл") throw new GameError("«карточка новичка вкл» или «карточка новичка выкл».");
      await this.c.extra.setExt(peer, { card: r[1] === "вкл" });
      return { text: r[1] === "вкл" ? "📇 Теперь встречаю новичков карточкой." : "📇 Карточку новичка больше не показываю." };
    }
    return null;
  }

  async setQuiet(peer: number, d: number): Promise<void> {
    await this.c.extra.setExt(peer, { nk: d ? { d, at: new Date(this.now()).toISOString() } : null });
  }

  /** Кнопки пульта: по кругу меняют срок и карточку. */
  async press(peer: number, key: string): Promise<string> {
    const c = await this.store.chat(peer);
    if (key === "card") {
      const on = !this.on(c);
      await this.c.extra.setExt(peer, { card: on });
      return on ? "📇 Карточка новичка: включена" : "📇 Карточка новичка: выключена";
    }
    const d = QUIET_STEPS[(QUIET_STEPS.indexOf(c.ext?.nk?.d ?? 0) + 1) % QUIET_STEPS.length];
    await this.setQuiet(peer, d);
    return d ? `⏳ Новичков, которые молчат ${days(d)}, исключаю. За сутки предупрежу.${c.bot_admin ? "" : "\n⚠ Для этого я должен быть администратором беседы."}` : "⏳ Тихих новичков не исключаю.";
  }

  buttons(c: ChatRow): { quiet: string; card: boolean } {
    const d = c.ext?.nk?.d;
    return { quiet: `⏳ Тихие ${d ? `${d} д` : "выкл"}`, card: this.on(c) };
  }

  /** Расписание: кому пора - предупреждаем, кто не ответил и на это - исключаем. */
  async sweep(): Promise<number> {
    const now = this.now(), by = new Map<number, Awaited<ReturnType<Store["newbiesDue"]>>>();
    for (const x of await this.store.newbiesDue(new Date(now).toISOString())) by.set(x.peer_id, [...(by.get(x.peer_id) ?? []), x]);
    let kicked = 0;
    for (const [peer, list] of by) {
      try {
        const warn: number[] = [], out: number[] = [];
        for (const x of list) {
          const p = await this.c.perms(peer, x.user_id);
          if (!p.botAdmin) break;
          if (p.rank >= 1 || p.immune >= 1) {
            await this.store.memberExt(peer, x.user_id, { jn: null, jw: null }); // модерацию и иммунитет не трогаем
            continue;
          }
          if (!x.warned) {
            await this.store.memberExt(peer, x.user_id, { jw: new Date(now).toISOString() });
            warn.push(x.user_id);
            continue;
          }
          const ok = await this.c.kick(peer, x.user_id).then(() => true).catch(() => false);
          await this.store.memberExt(peer, x.user_id, { jn: null, jw: null });
          this.c.log(peer, 0, x.user_id, "quiet", ok ? "исключён" : "не удалось исключить");
          if (ok) out.push(x.user_id);
        }
        const names = async (ids: number[]) => (await Promise.all(ids.map((id) => this.c.link(id)))).join(", ");
        const d = list[0].d;
        if (warn.length) await this.c.say(peer, `⏳ ${await names(warn)}\n\nВы ещё ничего не написали. Скажите беседе хоть слово за ${d > 1 ? "сутки" : "12 часов"}, иначе место освободится.`, true);
        if (out.length) await this.c.say(peer, `🚪 Так и не сказали ни слова и покинули беседу: ${await names(out)}`);
        kicked += out.length;
      } catch (e) {
        console.error("quiet", peer, e);
      }
    }
    return kicked;
  }
}
