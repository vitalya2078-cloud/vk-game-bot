// Управление беседами: репутация, браки, модерация (мут, варны, кик, бан, модераторы),
// приветствие и правила, антиссылки, статистика активности, ролевые действия и развлечения.
//
// Доступ бота в беседе (dev.vk.com): «только упоминания» - видит команды через / и ответы боту;
// «полный» - видит все сообщения; «администратор» - ещё и участников беседы, может исключать и удалять сообщения.
// Мут в ВК для ботов не существует как отдельная функция - бот удаляет сообщения нарушителя, пока идёт мут.

import type { Durak } from "./durak.ts";
import { Order, linkHit } from "./order.ts";
import { Circle } from "./circle.ts";
import type { Hub } from "./hub.ts";
import { ask, type Pack } from "./packs.ts";
import type { NewYearBoss, Snow } from "./winter.ts";
import type { Pals } from "./pals.ts";
import type { QuickPack } from "./quick.ts";
import type { Music } from "./music.ts";
import type { Babble } from "./babble.ts";
import type { Halls } from "./halls.ts";
import type { Scene } from "./scene.ts";
import type { NewPage } from "./newpage.ts";
import type { Marathon } from "./mara.ts";
import type { Weddings } from "./wed.ts";
import type { Offers } from "./offers.ts";
import { closer, NEAR, WIN, winSparks } from "./glue.ts";
import { Shield, term } from "./shield.ts";
import { chatCommandsAll } from "./help.ts";
import { CLASSES } from "./content.ts";
import { QUIZ, QUIZ_GOLD, QUIZ_SECONDS, SWEAR_RE } from "./meta.ts";
import { GameError, withKb, Rng } from "./engine.ts";
import type { ChatExt, ChatRow } from "./store.ts";
import { ChatMember, ChatRatingRow, Store } from "./store.ts";
import { btn, Button, fmt, HIDE_KB, inline, type Payload, persistent, VkApi } from "./vk.ts";
import { PhotoUploader, renderChart } from "./images.ts";
import { messageMarks, type Sparks } from "./sparks.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ACCESS, ChatTools, norm, RANK_EMOJI, rankName } from "./chat2.ts";
import { ChatExtra, wordHit } from "./chat3.ts";
import { Newcomers } from "./newcomer.ts";
import { ChatPanel } from "./chat4.ts";
import { FLOOD } from "./options.ts";
import { Warden } from "./warden.ts";
import { RolePlay } from "./rp.ts";
import { Person, roleKeys, rolesOf, tail } from "./person.ts";

export const CHAT_PEER = 2_000_000_000;
/** Репутация: сколько голосов в день от одного одному и сколько своих сообщений нужно, чтобы голосовать. */
export const REP = { cap: 20, min: 5 };
/** Где в ВК выдают права. */
export const RIGHTS_PATH = "Где это: название беседы вверху → Участники → Хроники Эльтара → Назначить администратором.";
const EL: Record<string, string> = { nom: "Эль", gen: "Эля", dat: "Элю", acc: "Эля", ins: "Элем", abl: "Эле" };
const EL_PLUS = ["Приятно! Записал на первой странице летописи.", "Спасибо. Буду стараться и дальше.", "Ох, перо чуть не выронил. Благодарю!", "Тёплое слово и летописцу приятно."];
const EL_MINUS = ["Учту. Чернила, видно, были не те.", "Понял, исправлюсь. Скажите, что не так?", "Обидно, но справедливо. Записал."];
const MAX_MUTE_MIN = 30 * 24 * 60;
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(ru|com|net|org|io|me|su|рф|info|xyz|gg|tk)\b|t\.me\/|vk\.cc\/)/i;
/** Антифлуд: столько сообщений за 10 секунд - мут. */
/** Капча для новичков: минут на нажатие кнопки. */
export const CAPTCHA_MIN = 3;

const ACTION_NAME: Record<string, string> = {
  mute: "🔇 мут", unmute: "🔊 размут", warn: "⚠ варн", unwarn: "✅ снят варн", kick: "👢 кик", ban: "⛔ бан", unban: "✅ разбан",
  newpage: "🆕 новая страница", moder: "🛡 ранг", unmoder: "🛡 снят ранг", flood: "🌊 флуд", captcha: "🤖 капча", quiet: "⏳ молчал с входа", warnkick: "⛔ лимит варнов",
  leave: "🚪 автокик вышедшего", antibot: "🤖 антиботы", amnesty: "🕊 амнистия", clean: "🧹 чистка", access: "🔐 доступ",
  masskick: "👢 массовый кик", role: "🎭 роль", unrole: "🎭 снята роль", votekick: "🗳 кик голосованием",
  word: "🚫 запретное слово", wordban: "🚫 слово под запрет", wordok: "✅ слово разрешено", ignore: "🙈 игнор", unignore: "🙉 снят игнор",
  immune: "🛡 иммунитет", unimmune: "🛡 снят иммунитет", allow: "🔓 особый доступ", deny: "🔒 особый запрет", clear: "🧽 очистка",
  raid: "🚨 антирейд", copy: "📋 перенос настроек", ubanon: "🌐 бан союза", ubanoff: "🌐 снят бан союза", moving: "🚚 переезд",
  cmdoff: "🚫 команда отключена", cmdon: "✅ команда включена", rname: "🎖 название ранга",
};

/** Ответ викторины: строчные, ё→е, только буквы, цифры и пробелы. */
export function normAnswer(s: string): string {
  return s.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N} +]/gu, " ").replace(/\s+/g, " ").trim();
}

export type NameCase = "nom" | "gen" | "dat" | "acc" | "ins" | "abl";

const REP_PLUS = new Set(["+", "++", "+реп", "+rep", "спасибо", "спс", "благодарю", "👍", "респект", "+1"]);
const REP_MINUS = new Set(["-", "--", "-реп", "-rep", "👎", "-1"]);

export function parseDuration(s: string | undefined): number | null {
  if (!s) return null;
  const m = s.toLowerCase().match(/^(\d{1,4})\s*(м|мин|минут[аы]?|m|ч|час|часа|часов|h|д|дн|дня|дней|день|d|н|нед|w)?$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const u = m[2] ?? "м";
  const k = /^(ч|час|h)/.test(u) ? 60 : /^(д|дн|день|d)/.test(u) ? 1440 : /^(н|нед|w)/.test(u) ? 10080 : 1;
  return Math.min(MAX_MUTE_MIN, n * k);
}

export function humanMinutes(min: number): string {
  if (min % 1440 === 0) return `${min / 1440} дн.`;
  if (min % 60 === 0) return `${min / 60} ч`;
  return `${min} мин`;
}

export interface Perms {
  vkAdmin: boolean; moder: boolean; botAdmin: boolean;
  /** 0-4 - ранг бота, 5 - админ беседы ВК */
  rank: number; access: Record<string, number>;
  /** роли участника: редактор, ведущий, казначей */
  roles: string[];
  /** иммунитет участника, особые доступы и свои названия рангов беседы */
  immune: number; allow: string[]; deny: string[]; rnames: Record<string, string>;
}

export class ChatModule {
  readonly tools: ChatTools;
  readonly extra: ChatExtra;
  readonly panel: ChatPanel;
  readonly shield: Shield;
  readonly order: Order;
  readonly circles: Circle;
  /** карточка участника и дом беседы: подключает бот */
  hub!: Hub;
  durak?: Durak;
  readonly news: Newcomers;
  readonly rp: RolePlay;
  readonly person: Person;
  readonly warden: Warden;
  /** остальные команды по модулям; подключает бот */
  packs: Pack[] = [];
  snow?: Snow;
  nyBoss?: NewYearBoss;
  pals?: Pals;
  quick?: QuickPack;
  music?: Music;
  babble?: Babble;
  halls?: Halls;
  newpage?: NewPage;
  scene?: Scene;
  mara?: Marathon;
  wed?: Weddings;
  offers?: Offers;

  constructor(
    readonly store: Store,
    private vk: VkApi,
    private rng: Rng,
    readonly groupId: () => Promise<number>,
    readonly upload: PhotoUploader = () => Promise.reject(new Error("загрузка картинок не настроена")),
  ) {
    this.tools = new ChatTools(this, store, vk, rng);
    this.extra = new ChatExtra(this, store, vk, rng);
    this.panel = new ChatPanel(this, store);
    this.shield = new Shield(this, store, vk);
    this.order = new Order(this, store);
    this.circles = new Circle(this, store, () => this.clock());
    this.news = new Newcomers(this, store);
    this.rp = new RolePlay(this, rng, groupId);
    this.person = new Person(this, store);
    this.warden = new Warden(this, store);
  }

  /** Кнопка модуля: { a: "pk", m: имя }. */
  packPress(u: number, peer: number, p: Payload): Promise<View> {
    const x = this.packs.find((y) => y.id === p.m);
    if (!x?.press) throw new GameError("Кнопка устарела.");
    return x.press(u, peer, p);
  }

  log(peer: number, actor: number, target: number, action: string, detail = ""): void {
    this.store.modLog(peer, actor, target, action, detail.slice(0, 200)).catch((e) => console.error("modlog", e));
    this.extra.relay(peer, ACTION_NAME[action] ?? action, actor, target, detail.slice(0, 200)).catch((e) => console.error("relay", e));
  }

  // ---------- имена ----------

  /** искры и уровни: подключает бот */
  sparks?: Sparks;
  /** Приветствие беседе (hello.ts); подключает bot.ts, чтобы модули не ходили по кругу. */
  greeting: (again: boolean, rights?: boolean) => View = () => ({ text: "👋 Всем привет! Я Эль, летописец этой беседы." });
  clock: () => number = () => Date.now();

  async names(ids: number[], nameCase: NameCase = "nom"): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const uniq = [...new Set(ids.filter((i) => i > 0))];
    if (!uniq.length) return out;
    try {
      const r = await this.vk.call<{ id: number; first_name: string; last_name?: string }[]>("users.get", {
        user_ids: uniq.join(","), name_case: nameCase,
      });
      for (const u of r ?? []) out.set(Number(u.id), u.first_name);
    } catch (e) {
      console.error("users.get", e);
    }
    for (const id of uniq) if (!out.has(id)) out.set(id, `id${id}`);
    return out;
  }

  /** Имя сообщества: своё - Эль, у чужого - название из ВК. */
  private clubs = new Map<number, string>();
  async club(id: number, nameCase: NameCase = "nom"): Promise<string> {
    const g = Math.abs(id);
    if (g === (await this.groupId().catch(() => 0))) return `[club${g}|${EL[nameCase]}]`;
    if (!this.clubs.has(g)) {
      const r = await this.vk.call<{ groups?: { name: string }[] } | { name: string }[]>("groups.getById", { group_id: g }).catch(() => null);
      const n = (Array.isArray(r) ? r[0] : r?.groups?.[0])?.name;
      if (!n) return `[club${g}|сообщество]`;
      this.clubs.set(g, n.replace(/[\[\]|@*#\n]/g, " ").replace(/https?:\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 40) || "сообщество");
    }
    return `[club${g}|${this.clubs.get(g)}]`;
  }

  async link(id: number, nameCase: NameCase = "nom"): Promise<string> {
    if (id < 0) return this.club(id, nameCase);
    const n = (await this.names([id], nameCase)).get(id) ?? `id${id}`;
    return `[id${id}|${n.replace(/[\[\]|]/g, "")}]`;
  }

  // ---------- права ----------

  /** Когда список админов беседы читали из ВК. */
  private seenAdmins = new Map<number, number>();
  /** Какой доступ спрашивала последняя команда: по нему видно, что ответ только для админов. */
  private asked = new Map<string, string>();

  forget(peer: number, user: number): void {
    this.asked.delete(`${peer}:${user}`);
  }

  /**
   * Ответ нужен только тому, кто управляет беседой: журнал, списки, запретные слова, вопрос перед чисткой.
   * Итог («Ссылки теперь удаляются», «в муте на 30 мин.») остаётся в беседе: он касается всех.
   */
  forAdmin(peer: number, user: number, text: string, v: View): boolean {
    const key = this.asked.get(`${peer}:${user}`);
    return key === "log" || (key === "masskick" && /"a\\?":\\?"mk/.test(JSON.stringify(v.kb ?? ""))) ||
      /^(доступ|команды модерации|запретить слово|разрешить слово|запреты|запретные слова|алиас|алиасы|удалить алиас|отключ[её]нные команды|привязать|отвязать|скопировать настройки|расписание|таймер|лимиты?|снять лимит|запреты ссылок)(\s|$)/i.test(text);
  }

  /** Права у бота появились или пропали; was - кто был админом. Подключает bot.ts. */
  rights: (peer: number, on: boolean, was: ChatRow) => Promise<void> = () => Promise.resolve();
  /** Каждое сообщение беседы: не ждёт ли она настройки. */
  watch: (peer: number, ext: ChatExt) => Promise<void> = () => Promise.resolve();

  /** Перечитать админов беседы из ВК. true - бот сам администратор. */
  async refreshAdmins(peer: number): Promise<boolean> {
    this.seenAdmins.set(peer, Date.now());
    let admins: number[] = [];
    let botAdmin = false;
    try {
      const r = await this.vk.call<{ items: { member_id: number; is_admin?: boolean; is_owner?: boolean }[] }>(
        "messages.getConversationMembers", { peer_id: peer },
      );
      const gid = await this.groupId();
      for (const it of r.items ?? []) {
        if (it.is_admin || it.is_owner) {
          if (it.member_id > 0) admins.push(Number(it.member_id));
          if (gid && Number(it.member_id) === -gid) botAdmin = true;
        }
      }
    } catch (e) {
      if (/VK (1|6|9|10|29)\b/.test(String((e as Error)?.message)) || !/VK \d+/.test(String((e as Error)?.message))) { // подвела сеть или сам ВК: это не повод считать, что права забрали
        console.error("admins", e);
        return (await this.store.chat(peer)).bot_admin;
      }
      admins = []; // нет прав администратора - список участников недоступен
      botAdmin = false;
    }
    const was = await this.store.chat(peer);
    await this.store.chatSetAdmins(peer, admins, botAdmin);
    if (botAdmin !== was.bot_admin || (botAdmin && was.ext?.su?.s === "wait")) await this.rights(peer, botAdmin, was).catch((e) => console.error("rights", e));
    return botAdmin;
  }

  async perms(peer: number, user: number): Promise<Perms> {
    let chat = await this.store.chat(peer);
    if (!chat.admins_fresh) {
      await this.refreshAdmins(peer);
      chat = await this.store.chat(peer);
    }
    const member = await this.store.chatMember(peer, user);
    const vkAdmin = chat.admins.includes(user);
    const rank = vkAdmin ? 5 : Math.max(0, Math.min(4, member.role));
    const ext = member.ext ?? {};
    this.extra.remember(peer, chat.ext);
    const known = rolesOf(chat.ext), roles = (ext.rl ?? []).filter((r) => known[r]);
    return {
      vkAdmin, moder: rank >= 1, botAdmin: chat.bot_admin, rank, access: chat.access ?? {},
      immune: Number(ext.immune ?? 0), roles, allow: [...new Set([...(ext.allow ?? []), ...roles.flatMap((r) => roleKeys(r, chat.ext?.roles))])],
      deny: ext.deny ?? [], rnames: chat.ext?.rnames ?? {},
    };
  }

  /** С какого ранга доступна команда. Тексты раньше входили в «настройки»: беседа могла поменять их ранг. */
  private floor = (p: Perms, key: string) => p.access[key] ?? (key === "text" ? p.access.settings : undefined) ?? ACCESS[key]?.d ?? 2;
  can(p: Perms, key: string): boolean {
    return p.vkAdmin || (!p.deny.includes(key) && (p.rank >= this.floor(p, key) || p.allow.includes(key)));
  }

  /** Проверка доступа к команде по рангу (см. «доступ»). */
  async need(peer: number, user: number, key: string): Promise<Perms> {
    this.asked.set(`${peer}:${user}`, key);
    let p = await this.perms(peer, user);
    // человека могли назначить админом только что: прежде чем отказать, перечитываем список из ВК
    if (p.rank === 0 && !p.allow.includes(key) && Date.now() - (this.seenAdmins.get(peer) ?? 0) > 15_000) {
      await this.refreshAdmins(peer);
      p = await this.perms(peer, user);
    }
    const n = this.floor(p, key);
    if (!p.vkAdmin && p.deny.includes(key)) throw new GameError("Вам эта команда в беседе запрещена отдельно.");
    if (p.rank >= n || p.allow.includes(key)) return p;
    if (p.rank === 0) {
      if (!p.botAdmin) throw withKb(new GameError(`Сначала сделайте меня администратором беседы: без этого я не вижу, кто здесь админ.\n\n${RIGHTS_PATH}`), inline([[btn.cb("✅ Права выданы", { a: "su", k: "chk" }, "positive")]]));
      if (key === "settings") throw withKb(new GameError("Настройки только для администраторов и модераторов беседы.\n\nВам открыты игры, карточка, подарки и РП. Что сейчас включено: «все настройки»."), inline([[btn.cb("📋 Меню", { a: "cm", t: "root" })]]));
      throw new GameError("Эта команда только для администраторов и модераторов беседы.");
    }
    throw new GameError(`Нужен ранг ${n} (${rankName(n, p.rnames)}), у вас ${p.rank} (${rankName(p.rank, p.rnames)}).`);
  }

  // ---------- поток сообщений беседы ----------

  /** Вызывается для каждого сообщения в беседе. true - сообщение удалено/обработано, дальше не разбирать. */
  async guard(m: IncomingMessage & { conversation_message_id?: number }, text: string): Promise<boolean> {
    const st = await this.store.chatOnMessage(m.peer_id, m.from_id, messageMarks(m, text, this.clock()));
    this.extra.remember(m.peer_id, st.cext);
    if (st.banned) {
      await this.kick(m.peer_id, m.from_id).catch(() => {});
      return true;
    }
    await this.watch(m.peer_id, st.cext ?? {}).catch((e) => console.error("watch", e));
    if (st.muted || st.captcha) {
      await this.deleteMsg(m.peer_id, m.conversation_message_id);
      return true;
    }
    const staff = st.role >= 1;
    const fl = st.cext?.fl ?? FLOOD;
    if (st.antiflood && !staff && (st.flood_n ?? 0) >= fl.n) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin) {
        if (p.botAdmin) await this.deleteMsg(m.peer_id, m.conversation_message_id);
        if (st.flood_n === fl.n) {
          const term = humanMinutes(fl.m);
          await this.store.mute(m.peer_id, m.from_id, fl.m);
          this.log(m.peer_id, 0, m.from_id, "flood", term);
          await this.warden.send(m.peer_id, await this.warden.appealable(m.peer_id, 0, m.from_id, "mute", "флуд", `🔇 ${await this.link(m.from_id)}: слишком много сообщений подряд. Мут на ${term}.`));
        }
        return true;
      }
    }
    if (st.antimat && !staff && SWEAR_RE.test(text)) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin) {
        await this.deleteMsg(m.peer_id, m.conversation_message_id);
        await this.warden.hit(m, st.cext, "m");
        return true;
      }
    }
    if (st.antilink && LINK_RE.test(text) && st.role < 1) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin) {
        await this.deleteMsg(m.peer_id, m.conversation_message_id);
        await this.warden.hit(m, st.cext, "l");
        return true;
      }
    }
    if (st.cext?.lb && !staff && linkHit(text, st.cext.lb, await this.groupId().catch(() => 0) ?? 0)) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin) {
        await this.deleteMsg(m.peer_id, m.conversation_message_id);
        await this.warden.hit(m, st.cext, "l");
        return true;
      }
    }
    const words = st.cext?.words ?? [];
    if (words.length && !staff && !(st.immune ?? 0) && wordHit(text, words)) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin && !p.allow.includes("settings")) {
        await this.deleteMsg(m.peer_id, m.conversation_message_id);
        this.log(m.peer_id, 0, m.from_id, "word", wordHit(text, words) ?? "");
        await this.warden.hit(m, st.cext, "w");
        return true;
      }
    }
    if (st.cext?.age) await this.warden.heard(m, text, st.cext.age.v).catch((e) => console.error("voice", e));
    if (st.sp || st.bg) await this.sparks?.news(m.peer_id, m.from_id, st, st.cext ?? {}).catch((e) => console.error("sparks", e));
    if (st.ignore) return true; // бот не слушает этого участника
    const about = st.aw ? await this.news.input(m.peer_id, m.from_id, st.aw, text).catch((e) => (console.error("anketa", e), null)) : null;
    if (about) {
      await this.say(m.peer_id, about);
      return true;
    }
    if (m.attachments?.some((x) => x.type === "audio") && st.cext?.mus !== false) await this.music?.take(m.peer_id, m.from_id, m.attachments).catch((e) => console.error("songs", e));
    if (st.quick && (await this.quick?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("quick", e), false)))) return true;
    if (st.cext?.sc && (await this.scene?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("scene", e), false)))) return true;
    if (st.cext?.mr && (await this.mara?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("mara", e), false)))) return true;
    if (st.ask && !st.cext?.mr) await this.quick?.due(m.peer_id).catch((e) => console.error("quick", e));
    else if (st.say && !st.cext?.mr) await this.babble?.due(m.peer_id).catch((e) => console.error("babble", e));
    if (st.quiz && text.length <= 60) {
      const r = await this.store.quizAnswer(m.peer_id, m.from_id, normAnswer(text), QUIZ_SECONDS);
      if (r) {
        const hero = await this.store.adminGive(m.from_id, QUIZ_GOLD, 0).catch(() => null), sp = await winSparks(this.store, m.peer_id, m.from_id, WIN.game, this.clock());
        await this.say(m.peer_id, `🎉 ${await this.link(m.from_id)} отвечает первым за ${r.secs} с: «${QUIZ[r.q]?.a[0] ?? text}»!\n+1 к репутации${sp ? `, +${sp} 🎇` : ""}${hero ? `, +${QUIZ_GOLD} 🪙 герою` : ""}. Ещё вопрос: «/викторина».`);
        return true;
      }
    }
    if (st.trig && text && text.length <= 100) {
      const r = await this.store.trigger(m.peer_id, "get", norm(text));
      if (r?.answer) {
        await this.say(m.peer_id, r.answer);
        return true;
      }
    }
    return false;
  }

  /** ВК ответил «нет доступа» на сообщение в беседу: бота оттуда убрали. */
  lost(peer: number, e: unknown): void {
    if (peer >= CHAT_PEER && /\b7\b[\s\S]*kick/i.test(String((e as Error)?.message))) this.warden.gone(peer).catch((x) => console.error("gone", x));
  }

  /** mention - упоминания с уведомлением (созыв, напоминания). */
  async say(peer: number, text: string, mention = false): Promise<void> {
    await this.vk.call("messages.send", {
      peer_id: peer, random_id: Math.floor(Math.random() * 2e9), message: text, disable_mentions: mention ? 0 : 1,
    }).catch((e) => {
      console.error("say", e);
      this.lost(peer, e);
    });
  }

  /** Подсказка админу в личку: сначала тому, кто добавил бота. Кому ВК не даёт писать, пропускаем. */
  async tellAdmin(peer: number, text: string): Promise<boolean> {
    let c = await this.store.chat(peer);
    if (!c.admins.length) {
      await this.refreshAdmins(peer);
      c = await this.store.chat(peer);
    }
    const inv = c.ext?.inv;
    for (const id of [...new Set([...(inv && c.admins.includes(inv) ? [inv] : []), ...c.admins])].slice(0, 5)) {
      const ok = await this.vk.call("messages.send", { peer_id: id, random_id: Math.floor(Math.random() * 2e9), message: text, disable_mentions: 1 }).then(() => true).catch(() => false);
      if (ok) return true;
    }
    return false;
  }

  private async deleteMsg(peer: number, cmid?: number) {
    if (!cmid) return;
    await this.vk.call("messages.delete", { peer_id: peer, cmids: cmid, delete_for_all: 1 }).catch((e) => console.error("delete", e));
  }

  async kick(peer: number, user: number) {
    await this.vk.call("messages.removeChatUser", { chat_id: peer - CHAT_PEER, member_id: user });
  }

  /** Служебные события беседы: вход участника, добавление бота. */
  async onAction(m: IncomingMessage & { action?: { type: string; member_id?: number } }): Promise<View | null> {
    const a = m.action;
    if (!a) return null;
    if (a.type === "chat_kick_user") {
      // вышел сам: при «автокике вышедших» исключаем, чтобы вернуться можно было только по приглашению
      const member = Number(a.member_id ?? 0);
      if (member < 0 && member === -(await this.groupId())) {
        await this.warden.gone(m.peer_id, m.from_id);
        await this.extra.setExt(m.peer_id, { su: { s: "out" } }).catch((e) => console.error("su", e));
        return null;
      }
      if (member <= 0 || member !== m.from_id) return null;
      await this.store.memberExt(m.peer_id, member, { left_at: new Date().toISOString(), ag: null, av: null }).catch((e) => console.error("left_at", e));
      const chat = await this.store.chat(m.peer_id);
      if (chat.ext?.quiet) return null; // за входом и выходом смотрит другой бот
      const out = !!chat.leave_kick && await this.kick(m.peer_id, member).then(() => true).catch(() => false);
      if (out) this.log(m.peer_id, 0, member, "leave");
      return this.news.bye(m.peer_id, member, out);
    }
    const made = a.type === "chat_create"; // беседу собрали сразу вместе с ботом
    if (!made && a.type !== "chat_invite_user" && a.type !== "chat_invite_user_by_link") return null;
    const member = Number(a.member_id ?? m.from_id);
    const gid = await this.groupId();
    if (gid && (made || member === -gid)) {
      const x = (await this.store.chat(m.peer_id)).ext, rights = await this.refreshAdmins(m.peer_id), again = !!(x?.inv || x?.kb);
      return { ...this.greeting(again, rights), joined: m.from_id, rights };
    }
    if (member < 0) {
      // чужой бот или сообщество: при «антиботах» исключаем, если добавил не модератор
      const chat = await this.store.chat(m.peer_id);
      if (!chat.antibots) return null;
      const by = await this.perms(m.peer_id, m.from_id);
      if (by.rank >= 2) return null;
      const ok = await this.kick(m.peer_id, member).then(() => true).catch(() => false);
      this.log(m.peer_id, 0, member, "antibot", ok ? "исключён" : "не удалось");
      return { text: ok ? "🤖 Сторонние боты здесь запрещены: сообщество исключено." : "🤖 Сторонние боты здесь запрещены, но исключить не вышло: сделайте меня администратором." };
    }
    if (member === 0) return null;
    await this.store.memberExt(m.peer_id, member, { left_at: null }).catch((e) => console.error("left_at", e));
    if (m.from_id > 0 && m.from_id !== member) {
      await this.store.memberSet(m.peer_id, member, "invited_by", String(m.from_id)).catch((e) => console.error("invited_by", e));
    }
    const st = await this.store.chatMember(m.peer_id, member);
    if (st.banned) {
      try {
        await this.kick(m.peer_id, member);
        return { text: `⛔ ${await this.link(member)} в бане этой беседы и был исключён.` };
      } catch {
        return { text: `⛔ ${await this.link(member)} в бане этой беседы. Сделайте бота администратором, чтобы он мог исключать.` };
      }
    }
    const stop = await this.shield.join(m, member);
    if (stop) return stop;
    const fresh = await this.newpage?.join(m, member, (await this.store.chat(m.peer_id)).ext);
    if (fresh) return fresh;
    return this.meet(m.peer_id, member, m.from_id);
  }
  /** Обычная встреча новичка: приветствие, капча, вопрос о возрасте. */
  async meet(peer: number, member: number, by: number): Promise<View | null> {
    const chat = await this.store.chat(peer), age = await this.warden.ageStart(peer, member, chat.ext);
    if (chat.ext?.quiet) return age ? { text: `${age}\n\n👋 ${await this.link(member)}`, fresh: true } : null; // новичков встречает другой бот
    if (chat.captcha) await this.store.captchaAdd(peer, member, CAPTCHA_MIN);
    return this.news.greet(peer, member, by, CAPTCHA_MIN, age);
  }

  // ---------- команды ----------

  /** null - это не команда беседы. */
  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const inChat = m.peer_id >= CHAT_PEER;
    const lower = text.toLowerCase().replace(/ё/g, "е").trim();
    const words = lower.split(/\s+/);
    const w0 = words[0] ?? "";
    const w01 = words.slice(0, 2).join(" ");
    const argRaw = (n: number) => this.cleanReason(text).split(/\s+/).slice(n).join(" ").trim();
    const target = this.target(m, text);

    if (w01 === "команды беседы") return this.help();
    if (w01 === "команды модерации") return this.helpMod();
    if (w01 === "команды еще" || w01 === "команды ещё") return this.helpMore();
    if (inChat && /^(кнопки( все| вкл| выкл)?|все кнопки|клавиатура|убрать кнопки)$/.test(lower)) {
      await this.need(m.peer_id, m.from_id, "settings");
      return this.setBottom(m.peer_id, /убрать|выкл/.test(lower) ? "off" : /все/.test(lower) ? "all" : "four");
    }
    const od = inChat ? (await this.order.command(m, text)) ?? (await this.circles.command(m, text)) : null;
    if (od) return od;
    const sh = inChat ? await this.shield.command(m, text) : null;
    if (sh) return sh;
    const pn = inChat ? await this.person.command(m, text) : null;
    if (pn) return pn;
    const nc = inChat ? await this.news.command(m, text, target) : null;
    if (nc) return nc;
    const wd = inChat ? await this.warden.command(m, text) : null;
    if (wd) return wd;
    const q = ask(m, text, inChat, target);
    for (const p of this.packs) {
      const v = await p.command(q);
      if (v) return v;
    }
    const ex = await this.extra.command(m, text);
    if (ex) return ex;
    const tool = await this.tools.command(m, text);
    if (tool) return tool;
    if (w01 === "рейтинг бесед" || w01 === "топ бесед" || w01 === "рейтинг беседы") {
      const days = /^(?:день|сегодня|сутки)$/.test(words[2] ?? "") ? 1 : /^(?:месяц|30)$/.test(words[2] ?? "") ? 30 : 7;
      return { text: [...(await this.ratingLines(inChat ? m.peer_id : null, 10, days)), "", "Ещё: «топ бесед день», «топ бесед месяц»."].join("\n") };
    }
    const rp = await this.rp.command(m, text, inChat);
    if (rp) return rp;
    const isChatCmd = REP_PLUS.has(lower) || REP_MINUS.has(lower) || CHAT_WORDS.has(w0) || CHAT_WORDS.has(w01);
    if (!isChatCmd || (!inChat && lower === "настройки")) return null; // в личке это настройки игры
    if (inChat && lower === "все настройки") return { text: await this.panel.all(m.peer_id), priv: true };
    if (!inChat) {
      return { text: "Эта команда работает в беседах. Добавьте меня в беседу с друзьями - там и репутация, и браки, и модерация 🙂" };
    }
    const peer = m.peer_id, u = m.from_id;

    // --- репутация ---
    if (REP_PLUS.has(lower) || REP_MINUS.has(lower)) {
      if (!target) return REP_PLUS.has(lower) && lower.length > 2 ? { text: "" } : null; // «спасибо» без ответа - просто слово
      const delta = REP_PLUS.has(lower) ? 1 : -1, mode = (await this.extra.ext(peer)).rep;
      if (mode === 0) return { text: "" }; // выключена админом: просто слово
      if (target < 0) { // репутация только у людей; Эль отвечает сам
        if (-target !== (await this.groupId().catch(() => 0))) return { text: `Репутация бывает только у людей, а ${await this.club(target)} сообщество.`, note: true };
        const l = delta > 0 ? EL_PLUS : EL_MINUS;
        return { text: `${delta > 0 ? "😊" : "😔"} ${l[Math.floor(Math.random() * l.length)]}`, note: true };
      }
      try {
        // голос стоит под сообщением; у пересланного без номера - один на день
        const msg = Number(m.reply_message?.conversation_message_id ?? (m.fwd_messages?.[0] as { conversation_message_id?: number } | undefined)?.conversation_message_id) || -Math.floor(this.clock() / 86_400_000);
        const { st, rep, n } = await this.store.rep(peer, u, target, msg, delta, mode === 2 ? 0 : REP.cap, mode === 2 ? 0 : REP.min);
        if (/^[а-я]{3}/.test(lower) && (st === "same" || st === "new")) return { text: "" }; // «спасибо» - вежливость, а не голосование
        if (st === "same") return { text: `${delta > 0 ? "👍" : "👎"} Это сообщение вы уже оценили. Плюсуйте другие!`, note: true };
        if (st === "cap") return { text: `✋ На сегодня хватит: от вас ${await this.link(target, "dat")} уже ${REP.cap} голосов.`, note: true };
        if (st === "new") return { text: `🌱 Голос начнёт считаться после ${REP.min} ваших сообщений в беседе.`, note: true };
        if (delta > 0 && n === 1 && st === "ok") { // искры и близость - за первый плюс дня
          await winSparks(this.store, peer, target, WIN.thanks, this.clock());
          await closer(this.store, peer, u, target, NEAR.thanks, this.clock());
        }
        return { text: `${delta > 0 ? "👍" : "👎"} ${await this.link(u)} ${delta > 0 ? "повышает" : "понижает"} репутацию ${await this.link(target, "dat")}. Теперь: ${rep > 0 ? "+" : ""}${rep}`, card: "rep" }; // новый итог заменяет прошлый: в споре беседу не засоряем
      } catch (e) {
        const code = (e as Error).message;
        if (/SELF/.test(code)) return { text: "Себе репутацию не меняют 😉" };
        throw e;
      }
    }
    if ((w0 === "реп" || w0 === "репутация") && (words.length === 1 || target)) return this.hub.card(peer, target ?? u, u, true);
    if (w01 === "топ реп" || w01 === "топ репутации") return this.top(peer, "rep");
    if ((w0 === "актив" || w01 === "топ актив") && /^(день|сегодня|неделя|неделю)$/.test(words[w0 === "актив" ? 1 : 2] ?? "")) {
      const week = /^нед/.test(words[w0 === "актив" ? 1 : 2]);
      return this.topPeriod(peer, week ? 7 : 1);
    }
    if (w01 === "топ актив" || w0 === "актив" || w01 === "топ активности") return this.top(peer, "msgs");
    if (w0 === "стата" || w01 === "кто я" || w0 === "статистика") return this.stats(peer, target ?? u, u);

    // --- браки ---
    if (w0 === "брак" || w0 === "пожениться" || w01 === "сделать предложение") {
      if (!target) throw new GameError("Кому делаем предложение? Ответьте на сообщение: «брак».");
      if (target === u) throw new GameError("Жениться на себе - смело, но нет 🙂");
      if (await this.store.kinNear(peer, u, target)) throw new GameError("Вы родня, Летописец такой брак не запишет. Посмотрите «древо».");
      const pr = await this.store.propose(peer, u, target);
      return {
        text: `💍 ${await this.link(u)} делает предложение ${await this.link(target, "dat")}!\n${await this.link(target)}, согласны? (10 минут на ответ)`,
        kb: inline([[btn.cb("💍 Да!", { a: "mA", p: pr.id }, "positive"), btn.cb("💔 Нет", { a: "mD", p: pr.id }, "negative")]]),
      };
    }
    if (w0 === "развод" || w0 === "развестись") {
      const r = await this.store.divorce(peer, u);
      await this.store.loveOff(peer, u).catch((e) => console.error("love", e));
      return { text: `💔 ${await this.link(u)} и ${await this.link(r.partner)} больше не вместе. Брак продлился ${r.days} дн.` };
    }
    if (w0 === "браки") {
      const list = await this.store.marriages(peer), joke = (await this.wed?.today(peer)) ?? [];
      if (!list.length) return { text: ["💍 В этой беседе пока нет пар.", ...joke].join("\n") };
      const n = await this.names(list.flatMap((x) => [x.a, x.b]));
      const now = Date.now();
      return {
        text: ["💞 Пары беседы", "", ...list.map((x, i) => {
          const days = Math.floor((now - Date.parse(x.since)) / 86_400_000);
          return `${i + 1}. [id${x.a}|${n.get(x.a)}] + [id${x.b}|${n.get(x.b)}] - ${days} дн.${x.until ? `, до ${new Date(Date.parse(x.until) + 3 * 3_600_000).toISOString().slice(5, 10).split("-").reverse().join(".")}` : ""}`;
        }), ...joke].join("\n"),
      };
    }

    // --- развлечения ---
    if (w0 === "кто") {
      const q = argRaw(1).replace(/\?+$/, "");
      if (!q) return null;
      const id = await this.store.randomMember(peer);
      if (!id) return { text: "🔮 Звёзды молчат - в беседе пока тихо." };
      return { text: `🔮 Летописец сверился со звёздами: ${q} - ${await this.link(id)}` };
    }
    if (w0 === "шанс" || w0 === "вероятность") {
      const q = argRaw(1);
      if (!q) return null;
      return { text: `🎲 Шанс того, что ${q.replace(/\?+$/, "")}, - ${Math.floor(this.rng() * 101)}%` };
    }
    if (w0 === "выбери") {
      const parts = argRaw(1).split(/\s+или\s+|\s*,\s*/i).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) return { text: "Напишите: «выбери чай или кофе»." };
      return { text: `🤔 Летописец выбирает: ${parts[Math.floor(this.rng() * parts.length)]}` };
    }
    if (w0 === "викторина") {
      const i = Math.floor(this.rng() * QUIZ.length);
      const r = await this.store.quizStart(peer, i, QUIZ[i].a.map(normAnswer), QUIZ_SECONDS);
      const prev = r.prev_q != null && QUIZ[r.prev_q] ? `Прошлый вопрос остался без ответа. Ответ: «${QUIZ[r.prev_q].a[0]}».\n\n` : "";
      return {
        text: `${prev}❓ Викторина Летописца!\n\n${QUIZ[i].q}\n\nПервый верный ответ: +1 к репутации и ${QUIZ_GOLD} 🪙 герою. На ответ ${QUIZ_SECONDS / 60} мин.\n(Бот должен видеть все сообщения беседы.)`,
      };
    }
    if (w01 === "пара дня") {
      const ids = await this.store.dailyPick(peer, "pair", 2);
      if (ids.length < 2) return { text: "💞 Для пары дня нужно хотя бы двое, кто писал в беседу за неделю." };
      return { text: `💞 Пара дня по версии Летописца:\n${await this.link(ids[0])} + ${await this.link(ids[1])}\n\nЗвёзды сказали своё. Завтра - новая пара.` };
    }
    if (w01 === "герой дня") {
      const ids = await this.store.dailyPick(peer, "hero", 1);
      if (!ids.length) return { text: "🌟 В беседе пока тихо - некого выбрать." };
      return { text: `🌟 Герой дня: ${await this.link(ids[0])}!\nЛетописец записал это имя золотыми чернилами.` };
    }
    if (w0 === "рулетка") {
      const bang = Math.floor(this.rng() * 6) === 0;
      if (!bang) return { text: `🔫 ${await this.link(u)} крутит барабан... щёлк! Повезло, патрона не было.` };
      const p = await this.perms(peer, u);
      if (p.vkAdmin) return { text: `💥 Бах! ${await this.link(u)} ранен в самолюбие. Администраторов рулетка щадит.` };
      await this.store.mute(peer, u, 5);
      return { text: `💥 Бах! ${await this.link(u)} выбывает на 5 минут.${p.botAdmin ? "" : "\n(Мут не сработает: бот не администратор беседы.)"}` };
    }
    if (w0 === "ролл" || w0 === "roll") {
      const max = Math.max(2, Math.min(1_000_000, parseInt(words[1] ?? "100", 10) || 100));
      return { text: `🎲 ${await this.link(u)} бросает d${max}: ${1 + Math.floor(this.rng() * max)}` };
    }

    // --- правила и приветствие (смотреть - всем, менять - модерации) ---
    if (w0 === "график" || w01 === "график активности") return this.chart(peer);
    if (w0 === "правила" && words.length === 1) {
      const c = await this.store.chat(peer);
      return { text: c.rules ? `📜 Правила беседы\n\n${c.rules}` : "📜 Правила не заданы. Админ может: «правила текст»." };
    }

    // --- всё ниже - для модерации: ранг из «доступ» ---
    let key: string | null = null;
    if (w0 === "журнал") key = "log";
    else if (["правила", "приветствие", "прощание"].includes(w0)) key = "text";
    else if (w0 === "знакомство" && words.length === 1) key = "settings";
    else if (["настройки", "капча", "антиссылки", "антимат", "антифлуд"].includes(w0) || w01 === "лимит варнов") key = "settings";
    else if (w0 === "мут" || w0 === "размут") key = "mute";
    else if (["варн", "пред", "разварн", "варны"].includes(w0) || w01 === "снять варн") key = "warn";
    else if (w0 === "кик") key = "kick";
    else if (w0 === "бан" || w0 === "разбан") key = "ban";
    else if (["модер", "размодер", "ранг"].includes(w0) || w01 === "снять модер" || w01 === "снять ранг") key = "ranks";
    if (!key) return null;
    const me = await this.need(peer, u, key);

    if (w0 === "настройки") return this.settingsView(peer, u);
    if (w0 === "журнал") return this.modLogView(peer);
    if (w0 === "капча") {
      const on = words[1] === "вкл";
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError("«капча вкл» или «капча выкл».");
      await this.store.chatSet(peer, "captcha", on ? "on" : "off");
      return { text: on ? `🤖 Капча включена: новичок должен нажать кнопку за ${CAPTCHA_MIN} мин., иначе бот исключит его.${me.botAdmin ? "" : "\n⚠ Сделайте бота администратором, иначе он не сможет исключать."}` : "🤖 Капча выключена." };
    }
    if (w0 === "знакомство") return this.greeting(false);
    if (w0 === "правила") {
      const t = tail(this.cleanReason(text), 1).slice(0, 2000), off = /^(выкл|удалить)$/i.test(t);
      await this.store.chatSet(peer, "rules", off ? "" : t);
      return { text: off ? "📜 Правила убраны." : "📜 Правила обновлены." };
    }
    if (w0 === "приветствие" || w0 === "прощание") return { text: await this.news.setText(peer, w0 === "приветствие" ? "hi" : "bye", tail(this.cleanReason(text), 1)) };
    if (w0 === "антиссылки") {
      const on = words[1] === "вкл";
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError("«антиссылки вкл» или «антиссылки выкл».");
      await this.store.chatSet(peer, "antilink", on ? "on" : "off");
      return { text: on ? `🔗 Ссылки от участников теперь удаляются.${me.botAdmin ? "" : "\n⚠ Сделайте бота администратором, иначе он не сможет удалять."}` : "🔗 Ссылки снова разрешены." };
    }
    if (w0 === "антимат" || w0 === "антифлуд") {
      const on = words[1] === "вкл";
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError(`«${w0} вкл» или «${w0} выкл».`);
      await this.store.chatSet(peer, w0 === "антимат" ? "antimat" : "antiflood", on ? "on" : "off");
      const what = w0 === "антимат" ? (on ? "🧼 Сообщения с матом теперь удаляются." : "🧼 Антимат выключен.") : (on ? `🌊 Антифлуд включён: ${((await this.extra.ext(peer)).fl ?? FLOOD).n} сообщений за 10 секунд - мут на ${humanMinutes(((await this.extra.ext(peer)).fl ?? FLOOD).m)}.` : "🌊 Антифлуд выключен.");
      return { text: `${what}${on && !me.botAdmin ? "\n⚠ Сделайте бота администратором, иначе он не сможет удалять сообщения." : ""}` };
    }
    if (w01 === "лимит варнов") {
      const n = parseInt(words[2] ?? "", 10);
      if (!(n >= 1 && n <= 10)) throw new GameError("Лимит варнов - от 1 до 10.");
      await this.store.chatSet(peer, "warn_limit", String(n));
      return { text: `⚠ Теперь после ${n} варнов - исключение.` };
    }

    if (!target) throw new GameError("Укажите участника: ответьте на его сообщение или упомяните @ним.");
    if (target === u) throw new GameError("На себя - нельзя 🙂");
    const gid = await this.groupId();
    if (gid && target === -gid) throw new GameError("Летописца не наказать - он записывает историю 😏");
    const them = await this.perms(peer, target);
    if (them.vkAdmin) throw new GameError("Это администратор беседы - его не трогаем.");
    // особый доступ даёт силу ранга 1: можно трогать только обычных участников
    const power = Math.max(me.rank, me.allow.includes(key) ? 1 : 0);
    if (them.rank >= power) {
      throw new GameError(`У ${await this.link(target, "gen")} ранг ${them.rank} (${rankName(them.rank, me.rnames)}): трогать его может только тот, чей ранг выше.`);
    }
    if (them.immune >= power && key !== "ranks") {
      throw new GameError(`${await this.link(target)} под иммунитетом до ранга ${them.immune}: наказать может только ранг выше.`);
    }
    const who = await this.link(target);
    const reason = (s: string) => (s ? `\nПричина: ${s.slice(0, 200)}` : "");

    if (key === "ranks") {
      let n = 0;
      if (w0 === "модер") n = 2;
      else if (w0 === "ранг") {
        n = parseInt(words[1] ?? "", 10);
        if (!(n >= 0 && n <= 4)) throw new GameError("Ранг - от 0 до 4: «ранг 2» ответом на сообщение. Список: «ранги».");
      }
      if (n >= power) throw new GameError(`Выдать можно только ранг ниже своего: до ${power - 1}.`);
      await this.store.chatRole(peer, target, n);
      this.log(peer, u, target, n > 0 ? "moder" : "unmoder", `${n} - ${rankName(n, me.rnames)}`);
      return {
        text: n > 0
          ? `${RANK_EMOJI[n]} ${who} теперь ${rankName(n, me.rnames)} (ранг ${n}). Что доступно: «доступ».`
          : `🛡 ${who} больше не в составе модерации.`,
      };
    }
    if (w0 === "мут") {
      const d = this.durArgs(text);
      const minutes = d.minutes ?? 60;
      await this.store.mute(peer, target, minutes);
      this.log(peer, u, target, "mute", `${humanMinutes(minutes)} ${d.rest}`.trim());
      return this.warden.appealable(peer, u, target, "mute", d.rest, `🔇 ${who} в муте на ${humanMinutes(minutes)}.${reason(d.rest)}${me.botAdmin ? "" : "\n⚠ Бот не администратор беседы - удалять сообщения он не сможет."}`);
    }
    if (w0 === "размут") {
      await this.store.mute(peer, target, 0);
      this.log(peer, u, target, "unmute");
      return { text: `🔊 ${who} снова может писать.` };
    }
    if (w0 === "варн" || w0 === "пред") {
      const t = term(this.cleanReason(text).split(/\s+/).slice(1));
      return this.warden.warn(peer, u, target, t.rest, t.minutes);
    }
    if (w01 === "снять варн" || w0 === "разварн") {
      const r = await this.store.warn(peer, target, -1);
      this.log(peer, u, target, "unwarn");
      return { text: `✅ С ${await this.link(target, "gen")} снят варн: ${r.warns}/${r.limit}.` };
    }
    if (w0 === "варны") {
      const mem = await this.store.chatMember(peer, target);
      const c = await this.store.chat(peer);
      return { text: `⚠ Варны ${await this.link(target, "gen")}: ${mem.warns}/${c.warn_limit}` };
    }
    if (w0 === "кик") {
      if (!me.botAdmin) throw new GameError("Чтобы исключать, сделайте бота администратором беседы.");
      await this.kick(peer, target);
      this.log(peer, u, target, "kick", this.cleanReason(argRaw(1)));
      return this.warden.appealable(peer, u, target, "kick", this.cleanReason(argRaw(1)), `👢 ${who} исключён из беседы.${reason(this.cleanReason(argRaw(1)))}`);
    }
    if (w0 === "бан") {
      // «бан 3д причина» - на срок, «бан причина» - навсегда
      const d = this.durArgs(text);
      await this.store.banSet(peer, target, true, d.minutes ?? 0, d.rest, u);
      const term = d.minutes ? `на ${humanMinutes(d.minutes)}` : "навсегда";
      this.log(peer, u, target, "ban", `${term} ${d.rest}`.trim());
      const kicked = me.botAdmin ? await this.kick(peer, target).then(() => true).catch(() => false) : false;
      return this.warden.appealable(peer, u, target, "ban", d.rest, `⛔ ${who} забанен в беседе ${term}${kicked ? " и исключён" : ""}. При возвращении бот исключит снова.${reason(d.rest)}${me.botAdmin ? "" : "\n⚠ Бот не администратор - исключить не может."}`);
    }
    if (w0 === "разбан") {
      await this.store.banSet(peer, target, false, 0, "", u);
      this.log(peer, u, target, "unban");
      return { text: `✅ ${who} разбанен - можно пригласить обратно.` };
    }
    return null;
  }

  /** «мут 30м причина», «бан 2 ч спам», «мут @ник 1д»: срок (если есть) и остаток. */
  private durArgs(text: string): { minutes: number | null; rest: string } {
    const args = this.cleanReason(text).split(/\s+/).slice(1);
    const two = args.length > 1 && /^\d+$/.test(args[0]) ? parseDuration(`${args[0]}${args[1]}`) : null;
    const one = parseDuration(args[0]);
    if (two !== null) return { minutes: two, rest: args.slice(2).join(" ") };
    if (one !== null) return { minutes: one, rest: args.slice(1).join(" ") };
    return { minutes: null, rest: args.join(" ") };
  }

  // ---------- капча ----------

  async captchaPass(user: number, peer: number): Promise<View> {
    const ok = await this.store.captchaPass(peer, user);
    if (!ok) return { text: "", snack: "Проверка уже пройдена или время вышло." };
    return { text: `✅ ${await this.link(user)} прошёл проверку. Добро пожаловать!${(await this.store.chat(peer)).rules ? "\n📜 Правила: «правила»" : ""}`, snack: "Добро пожаловать!" };
  }

  /** Исключить тех, кто не нажал кнопку вовремя (расписание). */
  async captchaSweep(): Promise<number> {
    const rows = await this.store.captchaExpired();
    for (const r of rows) {
      const kicked = await this.kick(r.peer_id, r.user_id).then(() => true).catch(() => false);
      this.log(r.peer_id, 0, r.user_id, "captcha", kicked ? "исключён" : "не удалось исключить");
      await this.say(r.peer_id, kicked
        ? `🤖 ${await this.link(r.user_id)} не прошёл проверку и исключён.`
        : `🤖 ${await this.link(r.user_id)} не прошёл проверку. Исключить не вышло: сделайте бота администратором.`);
    }
    return rows.length;
  }

  // ---------- настройки кнопками, журнал, график ----------

  async settingsView(peer: number, u: number, note = ""): Promise<View> {
    const c = await this.store.chat(peer);
    const on = (v?: boolean) => (v ? "✅" : "❌");
    const lines = [
      "⚙ Настройки беседы",
      "",
      `${on(c.antilink)} Антиссылки`,
      `${on(c.antimat)} Антимат`,
      `${on(c.antiflood)} Антифлуд`,
      `${on(c.captcha)} Капча`,
      `${on(c.antibots)} Антиботы`,
      `${on(c.leave_kick)} Автокик вышедших`,
      `${on(!c.hidden)} В рейтинге бесед`,
      `${on(!!c.ext?.nk)} Автокик тихих новичков${c.ext?.nk ? `: ${c.ext.nk.d} дн.` : ""}`,
      `${on(this.news.buttons(c).card)} Карточка новичка`,
      "",
      `⚠ Лимит варнов: ${c.warn_limit}`,
      `👋 Приветствие: ${c.ext?.hi === false ? "выключено" : c.welcome ? "своё" : "обычное"}`,
      `🚪 Прощание: ${c.ext?.bye === false ? "выключено" : c.ext?.bt ? "своё" : "обычное"}`,
      `📜 Правила: ${c.rules ? "заданы" : "нет"}`,
      ...(c.bot_admin ? [] : ["", "⚠ Бот не администратор беседы: удалять и исключать он не сможет."]),
      ...(note ? ["", note] : []),
    ];
    const t = (k: string, label: string, v?: boolean) => btn.cb(`${on(v)} ${label}`, { a: "cs", k, o: u }, v ? "positive" : "secondary");
    return {
      text: lines.join("\n"),
      kb: inline([
        [t("antilink", "Ссылки", c.antilink), t("antimat", "Мат", c.antimat)],
        [t("antiflood", "Флуд", c.antiflood), t("captcha", "Капча", c.captcha)],
        [t("antibots", "Боты", c.antibots), t("leave_kick", "Выход", c.leave_kick)],
        [t("rating", "Рейтинг", !c.hidden)],
        [btn.cb("⚠ −1", { a: "cs", k: "w-", o: u }), btn.cb("⚠ +1", { a: "cs", k: "w+", o: u })],
      ]),
    };
  }

  async settingsToggle(u: number, peer: number, k: string): Promise<View> {
    if (peer < CHAT_PEER) throw new GameError("Это настройки беседы.");
    await this.need(peer, u, "settings");
    const c = await this.store.chat(peer);
    if (k === "w+" || k === "w-") {
      const n = Math.max(1, Math.min(10, c.warn_limit + (k === "w+" ? 1 : -1)));
      await this.store.chatSet(peer, "warn_limit", String(n));
      return { ...(await this.settingsView(peer, u)), snack: `Лимит варнов: ${n}` };
    }
    if (k === "rating") {
      await this.store.chatSet(peer, "hidden", c.hidden ? "off" : "on");
      return { ...(await this.settingsView(peer, u)), snack: c.hidden ? "Беседа снова в рейтинге" : "Беседа скрыта из рейтинга" };
    }
    const keys = ["antilink", "antimat", "antiflood", "captcha", "antibots", "leave_kick"] as const;
    const key = keys.find((x) => x === k);
    if (!key) throw new GameError("Неизвестная настройка.");
    const next = !c[key];
    await this.store.chatSet(peer, key, next ? "on" : "off");
    return { ...(await this.settingsView(peer, u)), snack: next ? "Включено" : "Выключено" };
  }

  private async modLogView(peer: number): Promise<View> {
    const rows = await this.store.modLogList(peer, 15);
    if (!rows.length) return { text: "📒 Журнал модерации пуст." };
    const n = await this.names(rows.flatMap((r) => [r.actor, r.target]));
    const lines = rows.map((r) => {
      const t = new Date(r.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const who = r.actor ? n.get(r.actor) ?? `id${r.actor}` : "бот";
      return `🕒 ${t}  ${ACTION_NAME[r.action] ?? r.action}\n      👤 ${n.get(r.target) ?? `id${r.target}`} (${who})${r.detail ? `\n      📝 ${r.detail}` : ""}`;
    });
    return { text: ["📒 Журнал модерации", "", ...lines].join("\n") };
  }

  private async chart(peer: number): Promise<View> {
    const days = await this.store.activityDays(peer, 14);
    if (!days.some((d) => d.msgs > 0)) return { text: "📊 За две недели в беседе пока тихо." };
    const total = days.reduce((a, d) => a + d.msgs, 0);
    const best = [...days].sort((a, b) => b.msgs - a.msgs)[0];
    const photo = await this.upload(peer, await renderChart(days, "Активность беседы за 14 дней")).catch((e) => (console.error("chart", e), undefined));
    return {
      text: `📊 Сообщений за 14 дней: ${fmt(total)}\n📈 В среднем: ${fmt(Math.round(total / days.length))} в день\n🔥 Самый шумный день: ${best.day.split("-").reverse().join(".")} (${fmt(best.msgs)})`,
      photo,
    };
  }

  cleanReason(s: string): string {
    return s.replace(/\[(id|club)\d+\|[^\]]*\]/g, "").trim();
  }

  async answerProposal(user: number, id: number, accept: boolean): Promise<View> {
    const r = await this.store.proposeAnswer(id, user, accept);
    if (r.status !== "accepted") {
      return { text: `💔 ${await this.link(r.to_id)} отказывает ${await this.link(r.from_id, "dat")}. Бывает…`, snack: "Предложение отклонено" };
    }
    await this.store.loveOn(r.peer_id, r.from_id, r.to_id, true).catch((e) => console.error("love", e));
    await closer(this.store, r.peer_id, r.from_id, r.to_id, NEAR.wed, this.clock(), NEAR.wedCap);
    return {
      text: `💒 Летописец торжественно записывает: ${await this.link(r.from_id)} и ${await this.link(r.to_id)} теперь в браке! 🎉\nГорько! 🥂`,
      snack: "Поздравляем!",
    };
  }

  // ---------- меню беседы ----------

  /** Кнопки меню, которые выполняют команды беседы. fresh - ответ отдельным сообщением. */
  static MENU_CMD: Record<string, { text: string; fresh?: boolean }> = {
    rep: { text: "топ реп" }, msgs: { text: "актив" }, week: { text: "актив неделя" },
    chats: { text: "рейтинг бесед" }, me: { text: "стата" }, bans: { text: "банлист" }, notes: { text: "заметки" },
    online: { text: "онлайн" }, trig: { text: "триггеры" }, staff: { text: "состав" },
    pairs: { text: "браки" }, pd: { text: "пара дня", fresh: true },
    quiz: { text: "викторина", fresh: true }, rr: { text: "рулетка", fresh: true },
    hd: { text: "герой дня", fresh: true }, chart: { text: "график", fresh: true },
    set: { text: "настройки" }, log: { text: "журнал" }, mods: { text: "модеры" }, rules: { text: "правила" },
  };

  /** Нижние кнопки беседы: их видят все участники, поэтому здесь только игры. */
  /** Версия нижней клавиатуры беседы: по старой кнопке бот один раз пришлёт новую. */
  static readonly KB_VER = 6;

  static bottomKeyboard(all = false) {
    // callback-кнопки: нажатие не пишет в беседу «@сообщество подпись», ответ приходит от бота
    const k = (label: string, key: string, color: "secondary" | "positive" | "primary" | "negative" = "secondary") => btn.cb(label, { a: "ck", k: key, v: ChatModule.KB_VER }, color);
    // большинство в беседе общается, а не играет: внизу только четыре кнопки, остальное в меню
    if (!all) return persistent([[k("👹 Набег", "raid", "negative"), k("🎲 Досуг", "dosug", "positive")], [k("🎭 РП", "rp"), k("📋 Меню", "menu")]]);
    return persistent([
      [k("👹 Набег", "raid", "negative"), k("🏹 Охота", "hunt", "positive"), k("🏇 Забег", "race", "primary")],
      [k("🗺 Клад", "dig", "primary"), k("🕳 Подземелье", "dun", "primary")],
      [k("🎭 Тень", "shadow"), k("🔤 Слова", "words"), k("⚔ Земли", "war")],
      [k("🐾 Питомец", "pet", "positive"), k("🏰 Застава", "fort")],
      [k("👤 Герой", "hero"), k("🐲 Рейд", "prd", "negative"), k("📋 Меню", "menu")],
    ]);
  }

  /** Нижние кнопки этой беседы: четыре или полный набор, если его включил админ. */
  async bottomFor(peer: number) {
    return ChatModule.bottomKeyboard(!!(await this.extra.ext(peer)).kbAll);
  }

  /** Сменить нижние кнопки беседы: четыре, все или убрать. */
  async setBottom(peer: number, mode: "four" | "all" | "off"): Promise<View> {
    await this.extra.setExt(peer, { kbAll: mode === "all" ? true : null, kbNo: mode === "off" ? true : null, kb: ChatModule.KB_VER });
    if (mode === "off") return { text: "⌨ Кнопки внизу убраны. Вернуть: «Эль, кнопки».", kb: HIDE_KB };
    return {
      text: mode === "all" ? "🎮 Внизу теперь все игры беседы." : "🎮 Внизу четыре кнопки. Остальные игры: «📋 Меню».",
      kb: ChatModule.bottomKeyboard(mode === "all"),
    };
  }

  async dmLink(): Promise<Button> {
    const gid = await this.groupId().catch(() => 0);
    return btn.link("🎮 Играть в личке", gid ? `https://vk.me/club${gid}` : "https://vk.com");
  }

  menuText(tab: string): string[] {
    switch (tab) {
      case "mar": return ["💞 Вместе", "",
        "• «подарить розу» ответом: подарки растят отношения",
        "• «встречаться» ответом: стать парой",
        "• «брак» ответом: предложение, «развод»: расстаться",
        "• питомца кормят всей беседой"];
      case "fun": return ["🎲 Досуг", "", "Герой не нужен, играют все.", "",
        "• викторина: первый верный ответ +1 к репутации",
        "• «кто …», «шанс …», «выбери A или B», «ролл 100»"];
      case "fun2": return ["🎇 Искры беседы", "",
        "Общайтесь, и за сообщения капают искры. На них дарят подарки и спорят.", "",
        "• «спорим 50 завтра снег»: спор на искры",
        "• «капсула 30д текст»: письмо в будущее",
        "• «кружки»: свои компании внутри беседы",
        "• «Эль, дурак»: партия на двоих"];
      case "game": return ["🎮 Игры беседы", "",
        "• набег: общий враг, герой не нужен",
        "• охота: крупнейшая добыча дня берёт приз",
        "• клад: карта с подсказками, найти может любой",
        "• забег: скачите сами или ставьте на друзей",
        "• «/дуэль 100» ответом: бой один на один"];
      case "game2": return ["🎮 Ещё игры", "",
        "• подземелье: группой 2-4 героя",
        "• рейд: до 10 героев на врага недели",
        "• турнир: сетка дуэлей на 4-8 героев",
        "• тень: найдите предателя среди своих",
        "• слова: цепочка из последней буквы",
        "• земли: война бесед за карту"];
      case "more": return ["🧰 Ещё", "",
        "• «напомни 30м текст», «опрос Вопрос? | да | нет»",
        "• «закладки», «заметки», «созыв»", "",
        "Все команды: «Эль, помощь». Админам: «Эль, настройки»."];
      case "act": return ["🏆 Топы беседы", "", "Репутацию поднимают «+» или «спасибо» ответом, понижают «-»."];
      default: return ["🏛 Меню беседы", "", "🎮 Игры: набег, охота, клад", "🎲 Досуг: викторина, компания, искры", "💞 Вместе: подарки, отношения, РП", "🧰 Ещё: топы, онлайн, правила"];
    }
  }

  /** Меню в два шага: разделы, а внутри раздела только его кнопки, не больше шести, и путь назад. */
  menuRows(tab: string): Button[][] {
    const t = (id: string, label: string, color: "secondary" | "primary" = "secondary") => btn.cb(label, { a: "cm", t: id }, color);
    const k = (key: string, label: string, color: "secondary" | "positive" | "negative" | "primary" = "secondary") => btn.cb(label, { a: "cmA", t: tab, k: key }, color);
    const back = (to = "root") => [t(to, "◀ Меню")];
    switch (tab) {
      case "game": return [[k("raid", "👹 Набег", "negative"), k("hunt", "🏹 Охота", "positive")], [k("dig", "🗺 Клад"), k("race", "🏇 Забег")], [k("hero", "👤 Мой герой"), t("game2", "🎮 Ещё игры")], back()];
      case "game2": return [[k("dun", "🕳 Подземелье"), k("prd", "🐲 Рейд", "negative")], [k("tour", "🏅 Турнир"), k("shadow", "🎭 Тень")], [k("words", "🔤 Слова"), k("war", "⚔ Земли")], back("game")];
      case "fun": return [[k("quiz", "❓ Викторина", "positive"), k("rr", "🔫 Рулетка", "negative")], [k("fun", "🎉 Компания", "positive"), k("hd", "🌟 Герой дня")], [t("fun2", "🎇 Искры беседы", "primary")], back()];
      case "fun2": return [[btn.cb("🏆 Топ уровней", { a: "isT" }), btn.cb("🎯 Бинго", { a: "isB" }, "primary")], [btn.cb("📰 Газета", { a: "npG" }), btn.cb("🎄 Ёлка", { a: "trV" }, "positive")], [btn.cb("💌 Записка", { a: "whA" })], back("fun")];
      case "mar": return [[btn.cb("🎁 Подарки", { a: "gfL" }, "positive"), btn.cb("💞 Отношения", { a: "gfR" })], [k("pet", "🐾 Питомец"), k("saga", "📜 Летопись")], [btn.cb("🎭 РП", { a: "rpl", t: "" })], back()];
      case "more": return [[btn.cb("📇 Моя карточка", { a: "isM" }, "primary"), t("act", "🏆 Топы")], [k("online", "🟢 Онлайн"), k("rules", "📜 Правила")], [btn.cb("🏡 Дом беседы", { a: "hb" }), k("union", "🌐 Союз бесед")], back()];
      case "act": return [[k("rep", "⭐ Топ реп"), k("msgs", "💬 Актив")], [k("week", "📅 За неделю"), k("chart", "📊 График")], [k("chats", "🏆 Беседы")], back("more")];
      default: return [[t("game", "🎮 Игры"), t("fun", "🎲 Досуг")], [t("mar", "💞 Вместе"), t("more", "🧰 Ещё")]];
    }
  }

  // ---------- рейтинг бесед ----------

  /** Название беседы для показа: без разметки ВК, упоминаний и ссылок. */
  static safeTitle(t: string | null | undefined): string {
    const s = (t ?? "").replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/gi, "$1").replace(/https?:\/\/\S+/gi, "").replace(/[\[\]|@*#]/g, "").replace(/\s+/g, " ").trim();
    return s ? (s.length > 40 ? `${s.slice(0, 39)}…` : s) : "Беседа без названия";
  }

  /** Подтянуть из ВК названия бесед, которых нет или они старше суток. */
  async freshTitles(rows: Pick<ChatRatingRow, "peer_id" | "title" | "title_ts">[]): Promise<void> {
    const day = 86_400_000;
    const need = rows.filter((r) => !r.title || !r.title_ts || Date.now() - Date.parse(r.title_ts) > day);
    if (!need.length) return;
    const got = new Map<number, string>();
    try {
      const res = await this.vk.call<{ items?: { peer?: { id: number }; chat_settings?: { title?: string } }[] }>(
        "messages.getConversationsById", { peer_ids: need.map((r) => r.peer_id).join(",") },
      );
      for (const it of res?.items ?? []) if (it.peer?.id && it.chat_settings?.title) got.set(Number(it.peer.id), it.chat_settings.title);
    } catch (e) {
      console.error("getConversationsById", e);
    }
    for (const r of need) if (got.has(r.peer_id)) r.title = got.get(r.peer_id)!;
    await this.store.chatTitles(need.map((r) => ({ peer_id: r.peer_id, title: got.get(r.peer_id) ?? "" }))).catch((e) => console.error("chatTitles", e));
  }

  /** Рейтинг бесед за 7 дней; peer - беседа, из которой смотрят (её место внизу). */
  async ratingLines(peer: number | null, limit = 10, days = 7): Promise<string[]> {
    const r = await this.store.chatRating(limit, peer, days);
    await this.freshTitles([...r.list, ...(r.me && !r.list.some((x) => x.peer_id === r.me!.peer_id) ? [r.me] : [])]);
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    const lines = [
      days === 1 ? "🏆 Рейтинг бесед за сегодня" : days === 30 ? "🏆 Рейтинг бесед за месяц" : "🏆 Рейтинг бесед за 7 дней",
      "Очки: сообщения + 50 за каждого, кто писал, + 100 за каждого героя игры.",
      "",
      ...(r.list.length
        ? r.list.flatMap((x, i) => [
          `${medal(i)} ${ChatModule.safeTitle(x.title)}${x.peer_id === peer ? " ⬅" : ""}`,
          `      ⭐ ${fmt(x.score)} очк.   💬 ${fmt(x.msgs)}   👥 ${x.active}   ⚔ ${x.heroes}`,
        ])
        : ["Пока пусто: в рейтинг попадают беседы, где писали хотя бы двое."]),
    ];
    if (peer) {
      lines.push("");
      if (r.hidden) lines.push("🙈 Эта беседа скрыта из рейтинга. Вернуть: «настройки» → «🏆 Рейтинг».");
      else if (r.me) lines.push(`📍 Эта беседа: ${r.me.place} место из ${r.total}, ⭐ ${fmt(r.me.score)} очк.`);
      else lines.push("📍 Эта беседа пока не в рейтинге: нужно, чтобы писали хотя бы двое.");
    }
    return lines;
  }

  private async top(peer: number, by: "rep" | "msgs"): Promise<View> {
    const rows = await this.store.chatTop(peer, by, 10);
    if (!rows.length) return { text: by === "rep" ? "⭐ Репутацию в беседе ещё никто не получал." : "💬 Статистики пока нет." };
    const n = await this.names(rows.map((r) => r.user_id));
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    return {
      text: [by === "rep" ? "⭐ Топ репутации" : "💬 Самые активные", "", ...rows.map((r, i) =>
        `${medal(i)} [id${r.user_id}|${n.get(r.user_id)}] - ${by === "rep" ? `${r.rep > 0 ? "+" : ""}${r.rep}` : `${fmt(r.msgs)} сообщ.`}`)].join("\n"),
    };
  }

  private async topPeriod(peer: number, days: number): Promise<View> {
    const rows = await this.store.chatTopPeriod(peer, days, 10);
    if (!rows.length) return { text: "💬 За этот срок пока тихо." };
    const n = await this.names(rows.map((r) => r.user_id));
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    return {
      text: [days === 1 ? "💬 Активные сегодня" : "💬 Активные за неделю", "", ...rows.map((r, i) => `${medal(i)} [id${r.user_id}|${n.get(r.user_id)}] - ${fmt(r.msgs)} сообщ.`)].join("\n"),
    };
  }

  private stats(peer: number, who: number, me: number): Promise<View> {
    return this.hub.card(peer, who, me);
  }

  target(m: IncomingMessage, text: string): number | null {
    const fromReply = m.reply_message?.from_id ?? m.fwd_messages?.[0]?.from_id;
    if (fromReply && fromReply > 0) return fromReply;
    const mm = text.match(/\[id(\d+)\|/) ?? text.match(/vk\.(?:com|ru)\/id(\d+)/);
    if (mm) return Number(mm[1]);
    if (fromReply && fromReply < 0) return fromReply;
    return null;
  }

  help(): View {
    return { text: chatCommandsAll() };
  }

  helpMore(): View {
    return {
      text: [
        "🧭 Ещё команды беседы",
        "",
        "📊 Статистика",
        "• актив 30 - топ за 30 дней, стата 30 - ваша (или ответом)",
        "",
        "🎲 Случай",
        "• выбери от 1 до 100, кубики 2d6, кубик",
        "• выбери онлайн - случайный из тех, кто в сети",
        "• крестики - ответом на сообщение соперника",
        "",
        "🎂 Люди",
        "• мой др 12.05, дни рождения",
        "• позвать @ник текст - позвать одного",
        "• не оповещать / оповещать - созывы без уведомления",
        "• айди - ваш или ответом",
        "",
        "🌍 Мир",
        "• погода Казань, курс, праздники",
        "",
        "📮 Почта бесед",
        "• почта - открытые беседы и их номера",
        "• письмо беседе 5 Привет из таверны!",
      ].join("\n"),
    };
  }

  helpMod(): View {
    return {
      text: [
        "🛡 Команды модерации",
        "Цель - ответом на сообщение, @упоминанием или именем: «мут Анна Речная 1ч».",
        "",
        "🎖 Ранги: 1 помощник, 2 модератор, 3 старший, 4 администратор бота, 5 админ беседы",
        "• ранг 2, снять ранг, состав, ранги",
        "• доступ - кто что может; доступ кик 3 - поменять",
        "• роль редактор (ведущий, казначей) - ответом, снять роль, роли",
        "• мои команды - что доступно вам",
        "• знакомство - рассказать беседе, что умеет бот",
        "",
        "⚖ Наказания",
        "• мут 30м [причина], размут, мутлист",
        "• варн 7д [причина], снять варн, снять варн 2, снять все варны",
        "• варны, варнлист, лимит варнов 3, срок варнов 30д",
        "• кик [причина]",
        "• бан 3д [причина] - на срок, бан [причина] - навсегда",
        "• разбан, банлист, причина, амнистия",
        "• голосование кик - беседа решает сама",
        "",
        "🧹 Порядок",
        "• удалить - ответом, чистка 20 - последние сообщения",
        "• чистка - ответом: сообщения одного человека",
        "• закреп - ответом, открепить",
        "• кик собачек - удалённые страницы, кик молчунов 30",
        "• ссылка - приглашение, название <текст>",
        "• созыв <текст> (или «калл»), созыв онлайн, созыв активных / неактивных",
        "• репорт - ответом: позвать модерацию, может каждый",
        "• коротко - все короткие слова",
        "",
        "⚙ Настройки",
        "• настройки - всё кнопками, проверка беседы - чего не хватает", "• журнал - кто кого наказал",
        "• кнопки - постоянные кнопки внизу экрана, убрать кнопки",
        "• рп 18 вкл / выкл - РП-действия для взрослых",
        "• рп создать - своя РП-команда беседы",
        "• рп создавать всем / админам",
        "• рп кнопки вкл / выкл",
        "• рп без приписки вкл / выкл - «обнять» ответом, без слова «рп»",
        "• правила <текст>, приветствие <текст с {имя}>, прощание <текст>",
        "• приветствие вкл/выкл, прощание вкл/выкл",
        "• антиссылки, антимат, антифлуд, капча - вкл/выкл",
        "• антиботы, автокик (вышедших) - вкл/выкл",
        "• антирейд вкл - закрыть вход, если вошла толпа",
        "• возраст текстом 24 - новичок называет возраст за сутки, текстом или голосовым",
        "• возраст голосом 24 - то же, но только голосовым",
        "• возраст - ответом: возраст подтверждён, награда «18+»",
        "• лестница 1ч 1д бан - что будет на каждом варне",
        "• жалобы вкл / выкл - кнопка «Не согласен» под наказанием",
        "• автокик молчунов 7 - раз в неделю предупредить и прислать вам список",
        "• переезд - перенести баны, варны и ранги из другого бота",
        "• тихий режим вкл - отвечать только на «Эль, …»",
        "• автокик новичков 7 - исключать, кто вошёл и молчит",
        "• карточка новичка - вкл/выкл",
        "• +триггер фраза = ответ, -триггер фраза",
        "• +заметка имя текст, -заметка имя",
        "• наградить 5 <название> 30д - степень и срок по желанию",
        "• снять награду 2, снять все награды",
        "",
        "🧩 Тонкая настройка",
        "• назвать ранг 2 Страж, иммунитет 3 и снять иммунитет - ответом",
        "• разрешить кик / запретить мут - ответом: особый доступ одному",
        "• доступы, сбросить доступы - ответом",
        "• отключить команду рулетка, включить команду …, отключенные команды",
        "• алиас ку = кто я, -алиас ку, алиасы",
        "• запретить слово …, запретить точное слово …, разрешить слово …, запреты",
        "• игнор 1д и снять игнор - ответом: бот не слушает, игнорлист",
        "• мут рандом 5м, варн рандом, кик рандом",
        "• масскик @один @два, кик новых 1ч, кик приглашённых - ответом",
        "• вышедшие, кик вышедших, чистка вышедших, кик меньше 10",
        "• снять ранги вышедших, развести вышедших",
        "• витрина вкл Описание, витрина выкл - пускать гостей",
        "• запретить / разрешить сайты, группы, беседы, ботов",
        "• лимит викторина 5, лимит набег 30м, лимиты",
        "• расписание 19:00 викторина, таймер 30м набег, расписание",
        "• имя бота Мудрец, префикс ?, скопировать настройки",
        "• доступ к заметке имя 2, присвоить звание - ответом",
        "• иммунитеты, значки",
        "• очистить баны / муты / варны / прозвища / значки / иммунитеты / игнор / доступы / ранги",
        "• привязать, отвязать - события модерации в личку (ранг 3+)",
        "• автозаметка имя 3ч - заметка сама приходит в беседу",
        "• почта выкл, почта блок 5 - письма между беседами",
        "• мир выкл - не принимать сообщения всех бесед",
        "• казна передать 5 1000, казна раздать 1000, казна застава 1000",
        "• ивент нашествие, ивент состязание - для бесед союза",
        "• союз баны вкл, союз бан, союз кик, союз разбан",
        "• союз модер, союз размодер, союз модеры",
        "",
        "Для удаления, кика и закрепа бот должен быть администратором беседы.",
      ].join("\n"),
    };
  }
}

export const CHAT_WORDS = new Set([
  "рп", "реп", "репутация", "топ реп", "топ репутации", "топ актив", "актив", "топ активности", "стата", "статистика", "кто я", "я", "моя карточка", "дом беседы",
  "брак", "пожениться", "сделать предложение", "развод", "развестись", "браки",
  "кто", "шанс", "вероятность", "выбери", "ролл", "roll",
  "викторина", "пара дня", "герой дня", "рулетка",
  "анкета", "знакомство", "роль", "роли", "снять роль", "создать роль", "новая роль", "все настройки", "мои команды", "закладка", "закладки", "+закладка", "мои закладки", "мои награды", "прощание", "автокик новичков", "карточка новичка", "правила", "приветствие", "антиссылки", "антимат", "антифлуд", "лимит варнов", "модеры", "команды беседы",
  "настройки", "возраст", "возраст голосом", "возраст текстом", "возраст спрашивать", "возраст выкл", "автокик молчунов", "жалобы вкл", "жалобы выкл", "лестница", "журнал", "капча", "график", "график активности", "команды модерации",
  "ранг", "снять ранг",

  "модер", "снять модер", "размодер", "мут", "размут", "варн", "пред", "снять варн", "разварн", "варны", "кик", "бан", "разбан",
]);
