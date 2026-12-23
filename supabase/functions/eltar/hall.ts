// Двери гильдий: список и вступление, заявки, приглашения, отказ с причиной.

import { BALANCE, CLASSES, ClassId } from "./content.ts";
import { GameError, guildBonus, Player } from "./engine.ts";
import { isNpc } from "./npc.ts";
import { SocialCtx, who } from "./social.ts";
import type { View } from "./bot.ts";
import { btn, Button, fmt, inline, pager } from "./vk.ts";

const HOUR = 3_600_000;
export const HALL = { asks: 3, invites: 10, wait: 72 * HOUR, again: 24 * HOUR, page: 5, why: 100, reply: 10 * 60_000, level: 6 };
export const REASONS = ["Пока мал уровень", "Сейчас нет мест", "Ищем тех, кто играет каждый день", "Состав уже собран"];
export type Mode = "open" | "ask";
export const MODES: Record<Mode, { e: string; n: string; t: string }> = {
  open: { e: "🔓", n: "открытая", t: "вступают сразу" }, ask: { e: "📨", n: "по заявке", t: "решает лидер" },
};

export interface HallGuild {
  id: number; name: string; level: number; mode: Mode; leader: number; members: number; cap: number; power: number;
  leader_name: string | null; leader_num: number | null; kind: "ask" | "inv" | null; state: "wait" | "no" | null;
}
export interface HallHero { id: number; num: number | null; name: string; cls: ClassId; level: number }

const gain = (level: number) => guildBonus(level) ? `\n\n📈 Бонус гильдии: +${Math.round(guildBonus(level) * 100)}% золота и опыта` : "";

/** Причина своими словами: без ссылок, упоминаний и простыней. */
export function cleanReason(raw: string): string {
  return raw.replace(/\[[^\]|]*\|([^\]]*)\]/g, "$1")
    .replace(/\S*(?:https?:|www\.|[a-zа-яё0-9-]\.(?:ru|рф|com|net|org|me|cc|su|io|ly|site|link|xyz|online|club|shop|top)(?![a-zа-яё0-9]))\S*/giu, "")
    .replace(/[@*]\S+/g, "").replace(/\s+/g, " ").trim();
}

interface HallCtx extends SocialCtx {
  /** новость в беседу гильдии */
  news(peer: number | null | undefined, text: string, skip?: number): Promise<void>;
}

export class Hall {
  constructor(private c: HallCtx) {}

  async route(u: number, p: Player, a: string, x: Record<string, unknown>): Promise<View | null> {
    const g = Number(x.g), t = Number(x.t);
    switch (a) {
      case "ghL": return this.list(p, Number(x.pg ?? 0));
      case "ghV": return this.card(p, g);
      case "ghJ": return this.join(u, { id: g });
      case "ghX": return this.drop(u, g);
      case "ghA": return this.asks(p);
      case "ghC": return this.ask(p, t);
      case "ghY": return this.accept(u, t);
      case "ghN": return this.why(p, t);
      case "ghR": return this.refuse(u, t, x.r === undefined ? "" : REASONS[Number(x.r)] ?? "");
      case "ghO": return this.own(u, p, t);
      case "ghM": return this.mode(u, x.v === "ask" ? "ask" : "open");
      case "ghI": return this.invite(u, t);
      default: return null;
    }
  }

  private tell(to: number, text: string, rows: Button[][] = []): Promise<boolean> {
    if (isNpc(to)) return Promise.resolve(false);
    return this.c.sendView(to, { text, ...(rows.length ? { kb: inline(rows) } : {}) }).then(() => true, (e) => (console.error("hall notify", to, (e as Error).message), false));
  }
  private hero = (x: HallHero) => `${CLASSES[x.cls]?.emoji ?? ""} ${x.name} (ID ${x.num ?? "?"}, ${x.level} ур.)`;

  // ---------------- выбор гильдии ----------------

  async list(p: Player, page = 0): Promise<View> {
    page = Math.max(0, Math.floor(page) || 0);
    const r = await this.c.store.guildList(p.id, null, page * HALL.page, HALL.page, this.c.now()), pages = Math.ceil(r.total / HALL.page);
    if (page && !r.list.length) return this.list(p, 0);
    const mark = (g: HallGuild) => g.kind === "inv" && g.state === "wait" ? "   💌 вас зовут" : g.kind === "ask" && g.state === "wait" ? "   ⏳ заявка у лидера" : g.members >= g.cap ? "   🚫 нет мест" : "";
    return {
      text: [
        "🏰 Куда вступить", ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []), "",
        ...(r.list.length ? r.list.flatMap((g, i) => [`${i + 1}. ${MODES[g.mode].e} ${g.name}${mark(g)}`, `      ⭐ ур. ${g.level}   👥 ${g.members}/${g.cap}   📈 +${Math.round(guildBonus(g.level) * 100)}%`])
          : [`Гильдий пока нет. Основать свою: «гильдия создать Название», ${fmt(BALANCE.guildCost)} 🪙.`]), "",
        "🔓 вступают сразу", "📨 по заявке, решает лидер", "",
        ...(p.guild_id ? ["Вы уже в гильдии. Чтобы сменить её, сперва покиньте свою."] : ["Нажмите номер, чтобы посмотреть гильдию."]),
      ].join("\n"),
      kb: inline([r.list.map((g, i) => btn.cb(`${i + 1}`, { a: "ghV", g: g.id }, g.kind === "inv" && g.state === "wait" ? "positive" : "primary")), pager(page, pages, (pg) => ({ a: "ghL", pg }))]),
    };
  }

  async card(p: Player, id: number, pre: string[] = []): Promise<View> {
    const g = (await this.c.store.guildList(p.id, Number.isFinite(id) ? id : 0, 0, 1, this.c.now())).list[0];
    if (!g) throw new GameError("Этой гильдии больше нет.");
    const wait = g.state === "wait", full = g.members >= g.cap, rows: Button[][] = [];
    let note = "";
    if (p.guild_id) note = p.guild_id === g.id ? "Это ваша гильдия." : "Вы состоите в другой гильдии.";
    else if (wait && g.kind === "ask") {
      note = "⏳ Ваша заявка у лидера. Ответ придёт сюда.";
      rows.push([btn.cb("✖ Забрать заявку", { a: "ghX", g: g.id })]);
    } else if (wait && g.kind === "inv") {
      note = "💌 Лидер зовёт вас к себе!";
      rows.push([btn.cb("✅ Вступить", { a: "ghJ", g: g.id }, "positive"), btn.cb("✖ Отказаться", { a: "ghX", g: g.id })]);
    } else if (full) note = "🚫 Свободных мест нет.";
    else if (g.kind === "ask" && g.state === "no" && g.mode === "ask") note = "Недавно вам отказали. Новую заявку можно подать через сутки после отказа.";
    else rows.push([g.mode === "open" ? btn.cb("🏰 Вступить", { a: "ghJ", g: g.id }, "positive") : btn.cb("📨 Подать заявку", { a: "ghJ", g: g.id }, "positive")]);
    return {
      text: [
        ...pre, ...(pre.length ? [""] : []), `🏰 ${g.name}`, `🔢 Номер: ${g.id}`, `⭐ Уровень: ${g.level}`, `👥 Участников: ${g.members}/${g.cap}`, `💪 Сила: ${fmt(g.power)}`,
        `📈 Бонус: +${Math.round(guildBonus(g.level) * 100)}% золота и опыта`, `👑 Лидер: ${g.leader_name ?? "?"} (ID ${g.leader_num ?? "?"})`,
        `${MODES[g.mode].e} Приём: ${MODES[g.mode].n}, ${MODES[g.mode].t}`, ...(note ? ["", note] : []),
      ].join("\n"),
      kb: inline([...rows, [btn.cb("🏰 Все гильдии", { a: "ghL" })]]),
    };
  }

  /** Вступить: по номеру или по названию. peer - беседа, где это написали (туда новость не дублируем). */
  async join(u: number, by: { id?: number; name?: string }, peer = 0): Promise<View> {
    const now = this.c.now(), r = await this.c.store.guildEnter(u, by.id ?? null, by.name ?? null, HALL.asks, now + HALL.wait, now), g = r.guild;
    const p = (await this.c.store.getPlayer(u))!;
    if (r.joined) {
      await this.c.news(g.peer_id, `🏰 В гильдию «${g.name}» вступает ${p.name} (${CLASSES[p.cls].emoji} ${p.level} ур.)!`, peer);
      await this.tell(g.leader, `🏰 В вашу гильдию вступает ${who(p)}.`, [[btn.cb("👤 Профиль", { a: "pmP", t: u })]]);
      return { text: `🏰 Добро пожаловать в «${g.name}»!`, kb: inline([[btn.cb("🏰 Гильдия", { a: "guild" }, "primary")]]) };
    }
    if (r.again) return { text: `⏳ Заявка в «${g.name}» уже у лидера. Ответ придёт в личные сообщения.` };
    await this.tell(g.leader, `📨 Заявка в гильдию «${g.name}»\n\n${who(p)}\nхочет вступить к вам.`, this.decide(u));
    return { text: `📨 Заявка в «${g.name}» отправлена.\n\nРешает лидер. Ответ придёт в личные сообщения, ждём до 3 дней.`, kb: inline([[btn.cb("🏰 Все гильдии", { a: "ghL" })]]) };
  }
  private decide = (t: number): Button[][] => [
    [btn.cb("✅ Принять", { a: "ghY", t }, "positive"), btn.cb("✖ Отказать", { a: "ghN", t }, "negative")], [btn.cb("👤 Профиль", { a: "pmP", t })],
  ];

  private async drop(u: number, g: number): Promise<View> {
    const now = this.c.now(), r = await this.c.store.guildDrop(u, g, now + HALL.again, now);
    if (r.kind === "ask") return { text: `Заявка в «${r.guild.name}» забрана.`, kb: inline([[btn.cb("🏰 Все гильдии", { a: "ghL" })]]) };
    const p = (await this.c.store.getPlayer(u))!;
    await this.tell(r.guild.leader, `💌 Приглашение в «${r.guild.name}» отклонено: ${who(p)}.`);
    return { text: `Приглашение в «${r.guild.name}» отклонено.`, kb: inline([[btn.cb("🏰 Все гильдии", { a: "ghL" })]]) };
  }

  // ---------------- для лидера ----------------

  private async lead(p: Player) {
    const g = p.guild_id ? await this.c.store.guildInfo(p.guild_id) : null;
    if (!g) throw new GameError("Сначала вступите в гильдию или оснуйте свою.");
    if (g.leader !== p.id) throw new GameError("Это может только лидер гильдии.");
    return g;
  }

  async asks(p: Player, pre: string[] = []): Promise<View> {
    const g = await this.lead(p), r = await this.c.store.guildAsks(g.id, HALL.page, this.c.now()), m = MODES[g.mode ?? "open"], to: Mode = g.mode === "ask" ? "open" : "ask";
    return {
      text: [
        ...pre, ...(pre.length ? [""] : []), `📨 Приём в «${g.name}»`, `Сейчас: ${m.e} ${m.n}, ${m.t}`, "",
        ...(r.list.length ? [`Ждут ответа: ${r.n}`, "", ...r.list.map((x, i) => `${i + 1}. ${this.hero(x)}`), "", "Нажмите номер, чтобы ответить."] : ["Новых заявок нет."]), "",
        "Пригласить:", "«гильдия пригласить 12», 12 - ID игрока", "или кнопка в профиле игрока",
      ].join("\n"),
      kb: inline([r.list.map((x, i) => btn.cb(`${i + 1}`, { a: "ghC", t: x.id }, "primary")), [btn.cb(to === "ask" ? "📨 Сделать по заявке" : "🔓 Сделать открытой", { a: "ghM", v: to })]]),
    };
  }

  private async ask(p: Player, t: number): Promise<View> {
    await this.lead(p);
    const x = await this.c.store.getPlayer(t);
    if (!x) throw new GameError("Этого героя больше нет.");
    return { text: ["📨 Заявка", "", who(x), `🤺 Побед в дуэлях: ${x.pvp}`, `👑 Боссов: ${x.data.bosses}`, "", "Берём?"].join("\n"), kb: inline(this.decide(t)) };
  }

  private async accept(u: number, t: number): Promise<View> {
    const now = this.c.now(), r = await this.c.store.guildAnswer(u, t, true, now, now), x = await this.c.store.getPlayer(t), name = x ? who(x) : "Игрок";
    const more = [[btn.cb("📨 К заявкам", { a: "ghA" }, "primary")]];
    if (r.gone) return { text: `${name} уже в другой гильдии. Заявка снята.`, kb: inline(more) };
    await this.tell(t, `🏰 Вас приняли в гильдию «${r.guild.name}»!${gain(r.guild.level)}`, [[btn.cb("🏰 Гильдия", { a: "guild" }, "positive")]]);
    if (x) await this.c.news(r.guild.peer_id, `🏰 В гильдию «${r.guild.name}» вступает ${x.name} (${CLASSES[x.cls].emoji} ${x.level} ур.)!`);
    return { text: `✅ ${name} теперь в гильдии.`, kb: inline(more) };
  }

  private async why(p: Player, t: number): Promise<View> {
    await this.lead(p);
    const x = await this.c.store.getPlayer(t);
    return {
      text: ["✖ Отказ в гильдию", "", x ? who(x) : "Игрок", "", "Почему? Игрок увидит причину в сообщении.", "", ...REASONS.map((r, i) => `${i + 1}. ${r}`)].join("\n"),
      kb: inline([
        REASONS.map((_, r) => btn.cb(`${r + 1}`, { a: "ghR", t, r }, "primary")),
        [btn.cb("✏ Своя причина", { a: "ghO", t }, "primary")], [btn.cb("Без причины", { a: "ghR", t }), btn.cb("◀ Заявка", { a: "ghC", t })],
      ]),
    };
  }

  private async own(u: number, p: Player, t: number): Promise<View> {
    await this.lead(p);
    await this.c.mutate(u, (q) => {
      q.data.ghW = { id: t, t: this.c.now() };
      delete q.data.btW;
      delete q.data.pmTo;
    });
    return { text: `✏ Напишите причину одним сообщением, до ${HALL.why} знаков.\nПередумали: кнопка ниже или слово «отмена».`, kb: inline([[btn.cb("✖ Отмена", { a: "ghN", t })]]), fresh: true };
  }
  /** Ждём ли от лидера причину отказа. */
  waiting(p: Player): number | null {
    const w = p.data.ghW;
    return w && this.c.now() - w.t < HALL.reply ? w.id : null;
  }
  async reason(u: number, t: number, raw: string): Promise<View> {
    const { p } = await this.c.mutate(u, (q) => { delete q.data.ghW; });
    if (/^(отмена|отменить|стоп)$/i.test(raw.trim())) return this.why(p, t);
    const text = cleanReason(raw);
    if (!text || text.length > HALL.why) {
      const v = await this.own(u, p, t);
      return { ...v, text: `${text ? `Длинновато: ${text.length} знаков.` : "Ссылки и упоминания в причину не попадают."}\n\n${v.text}` };
    }
    return this.refuse(u, t, text, true);
  }

  private async refuse(u: number, t: number, why: string, own = false): Promise<View> {
    const now = this.c.now(), { p } = await this.c.mutate(u, (q) => { delete q.data.ghW; });
    const r = await this.c.store.guildAnswer(u, t, false, now + HALL.again, now), x = await this.c.store.getPlayer(t), name = x ? who(x) : "Игрок";
    const more = [[btn.cb("📨 К заявкам", { a: "ghA" }, "primary")]];
    if (r.gone) return { text: `${name} уже в другой гильдии. Заявка снята.`, kb: inline(more) };
    const mute = own && x?.data.blk?.includes(p.id); // заблокированному слова не передаём
    await this.tell(t, [`✖ Гильдия «${r.guild.name}» отказала в приёме.`, ...(why && !mute ? [`Причина: ${why}`] : []), "", "Другие гильдии ждут героев."].join("\n"),
      [[btn.cb("🏰 Все гильдии", { a: "ghL" }, "primary")], ...(own && !mute ? [[btn.cb("🚫 Блок лидеру", { a: "pmB", t: u })]] : [])]);
    return { text: [`✖ ${name}: отказано.`, ...(why ? [`Причина: ${why}`] : [])].join("\n"), kb: inline(more) };
  }

  async mode(u: number, v: Mode): Promise<View> {
    await this.c.store.guildMode(u, v);
    return this.asks((await this.c.store.getPlayer(u))!, [v === "open" ? "🔓 Теперь к вам вступают сразу." : "📨 Теперь новичков одобряете вы. Заявки придут в личные сообщения."]);
  }

  async invite(u: number, t: number): Promise<View> {
    if (t === u) throw new GameError("Вы и так в своей гильдии 🙂");
    if (isNpc(t)) throw new GameError("Странники сами выбирают себе гильдию. Позовите живого игрока.");
    const x = await this.c.store.getPlayer(t);
    if (!x || x.banned) throw new GameError("У этого игрока ещё нет героя.");
    if (x.level < HALL.level && !x.data.rb && !x.guild_id) throw new GameError(`Гильдии открываются с ${HALL.level} уровня, а у игрока пока ${x.level}.`);
    const now = this.c.now(), r = await this.c.store.guildInvite(u, t, HALL.invites, now + HALL.wait, now);
    if (r.ask) return this.accept(u, t); // уже просился сам
    if (r.again) return { text: `💌 ${who(x)} уже держит ваше приглашение. Ждём ответа.` };
    const me = (await this.c.store.getPlayer(u))!;
    const sent = await this.tell(t, `💌 ${who(me)} зовёт вас в гильдию «${r.guild.name}»!${gain(r.guild.level)}`,
      [[btn.cb("✅ Вступить", { a: "ghJ", g: r.guild.id }, "positive"), btn.cb("✖ Отказаться", { a: "ghX", g: r.guild.id })], [btn.cb("🏰 О гильдии", { a: "ghV", g: r.guild.id })]]);
    return { text: sent ? `💌 Приглашение отправлено: ${who(x)}.` : `💌 ${who(x)} не принимает сообщения. Приглашение ждёт в списке гильдий 3 дня.` };
  }

  /** Заявки, на которые за 3 дня никто не ответил. */
  async expire(): Promise<string> {
    const l = await this.c.store.guildExpire(20, this.c.now());
    for (const x of l) await this.tell(x.player, `⌛ Гильдия «${x.name}» не ответила на вашу заявку. Попробуйте другую.`, [[btn.cb("🏰 Все гильдии", { a: "ghL" }, "primary")]]);
    return l.length ? `заявки в гильдии: сгорело ${l.length}` : "";
  }
}
