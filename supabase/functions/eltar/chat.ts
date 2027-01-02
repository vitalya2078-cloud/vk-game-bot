// Управление беседами: репутация, браки, модерация (мут, варны, кик, бан, модераторы),
// приветствие и правила, антиссылки, статистика активности, ролевые действия и развлечения.
//
// Доступ бота в беседе (dev.vk.com): «только упоминания» - видит команды через / и ответы боту;
// «полный» - видит все сообщения; «администратор» - ещё и участников беседы, может исключать и удалять сообщения.
// Мут в ВК для ботов не существует как отдельная функция - бот удаляет сообщения нарушителя, пока идёт мут.

import type { Greet } from "./greet.ts";
import { rich } from "./rich.ts";
import { callText } from "./call.ts";
import { RoleKit } from "./rolekit.ts";
import { Templates } from "./template.ts";
import { CallNames, type Case, decline, place } from "./callname.ts";
import { messy } from "./tidyrules.ts";
import { CHAT_PEER, isChat } from "./peers.ts";
import type { Durak } from "./durak.ts";
import { Order, linkHit } from "./order.ts";
import { Circle } from "./circle.ts";
import type { Hub } from "./hub.ts";
import { ask, type Pack } from "./packs.ts";
import type { NewYearBoss, Snow } from "./winter.ts";
import type { Pals } from "./pals.ts";
import type { QuickPack } from "./quick.ts";
import type { Music } from "./music.ts";
import type { Stickers } from "./stickers.ts";
import type { Babble } from "./babble.ts";
import type { Halls } from "./halls.ts";
import type { Scene } from "./scene.ts";
import type { NewPage } from "./newpage.ts";
import type { Marathon } from "./mara.ts";
import type { Barrier } from "./barrier.ts";
import type { ChatQuiz } from "./chatquiz.ts";
import type { Weddings } from "./wed.ts";
import type { Offers } from "./offers.ts";
import { closer, NEAR, WIN, winSparks } from "./glue.ts";
import { Shield, term } from "./shield.ts";
import { chatCommands } from "./help.ts";
import { CLASSES } from "./content.ts";
import { SWEAR_RE } from "./meta.ts";
import { GameError, withKb, Rng } from "./engine.ts";
import type { ChatExt, ChatRow } from "./store.ts";
import { ChatMember, ChatRatingRow, Store } from "./store.ts";
import { btn, Button, fmt, HIDE_KB, inline, type Keyboard, type Payload, persistent, VkApi, tag, daysN } from "./vk.ts";
import { PhotoUploader, renderChart } from "./images.ts";
import { stataCard } from "./letopis.ts";
import { messageMarks, type Sparks } from "./sparks.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ACCESS, ChatTools, headOf, norm, RANK_EMOJI, rankName, rankOf } from "./chat2.ts";
import { ChatExtra, wordHit } from "./chat3.ts";
import { Newcomers } from "./newcomer.ts";
import { ChatPanel } from "./chat4.ts";
import { FLOOD } from "./options.ts";
import { Warden } from "./warden.ts";
import { RolePlay } from "./rp.ts";
import { Person, roleKeys, rolesOf, tail } from "./person.ts";
import type { Chest } from "./chest.ts";
import type { Secret } from "./secret.ts";
import { upLines } from "./paid.ts";

export { CHAT_PEER };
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

export const ACTION_NAME: Record<string, string> = {
  mute: "🔇 мут", unmute: "🔊 размут", warn: "⚠ варн", unwarn: "✅ снят варн", kick: "👢 кик", ban: "⛔ бан", unban: "✅ разбан",
  newpage: "🆕 новая страница", invlimit: "📨 лишнее приглашение", moder: "🛡 ранг", unmoder: "🛡 снят ранг", flood: "🌊 флуд", captcha: "🤖 капча", quiet: "⏳ молчал с входа", warnkick: "⛔ лимит варнов",
  leave: "🚪 автокик вышедшего", antibot: "🤖 антиботы", amnesty: "🕊 амнистия", clean: "🧹 чистка", access: "🔐 доступ",
  masskick: "👢 массовый кик", role: "🎭 роль", unrole: "🎭 снята роль", votekick: "🗳 кик голосованием",
  word: "🚫 запретное слово", wordban: "🚫 слово под запрет", wordok: "✅ слово разрешено", ignore: "🙈 игнор", unignore: "🙉 снят игнор",
  immune: "🛡 иммунитет", unimmune: "🛡 снят иммунитет", allow: "🔓 особый доступ", deny: "🔒 особый запрет", clear: "🧽 очистка",
  raid: "🚨 антирейд", copy: "📋 перенос настроек", ubanon: "🌐 бан союза", ubanoff: "🌐 снят бан союза", moving: "🚚 переезд",
  cmdoff: "🚫 команда отключена", cmdon: "✅ команда включена", rname: "🎖 название ранга", nick: "🏷 прозвище",
};

/** Ответ викторины: строчные, ё→е, только буквы, цифры и пробелы. */
export function normAnswer(s: string): string {
  return s.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N} +]/gu, " ").replace(/\s+/g, " ").trim();
}

export type NameCase = "nom" | "gen" | "dat" | "acc" | "ins" | "abl";

const REP_PLUS = new Set(["+", "++", "+реп", "+rep", "спасибо", "спс", "благодарю", "👍", "респект", "красава", "красавчик", "+1"]);
const REP_MINUS = new Set(["-", "--", "-реп", "-rep", "👎", "-1"]);
/** Публичная ссылка беседы для топа: только https на vk.me/join или страницу vk.com, без переходов и параметров. */
export function publicLink(url: string): boolean {
  return /^https:\/\/(?:vk\.me\/join\/[A-Za-z0-9_\-=/]{6,120}|vk\.(?:com|ru)\/(?!away\.php)[A-Za-z0-9_.]{2,60}|t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]{6,60}|t\.me\/[A-Za-z][A-Za-z0-9_]{4,31})$/.test(url);
}

/** Больше голосов за одно сообщение не засчитываем. */
export const REP_MAX = 3;
/** Сколько плюсов или минусов подряд в сообщении, без предела; 0 - не ряд из них. */
const repRow = (s: string) => s.replace(/\s/g, "").match(/^(?:\++|[-−]+)$/)?.[0].length ?? 0;
/** Сколько голосов в сообщении: «+» один, «+++» три, больше трёх не бывает. 0 - это не голос. */
export function repOf(s: string): number {
  const row = repRow(s), n = Math.min(REP_MAX, row);
  return row ? (s.trim()[0] === "+" ? n : -n) : REP_PLUS.has(s) ? 1 : REP_MINUS.has(s) ? -1 : 0;
}
/** Хотел больше, чем можно за раз. */
export const repOver = (s: string) => repRow(s) > REP_MAX;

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
  if (min % 1440 === 0) return daysN(min / 1440);
  if (min % 60 === 0) return `${min / 60} ч`;
  return `${min} мин`;
}

export interface Perms {
  vkAdmin: boolean; moder: boolean; botAdmin: boolean;
  /** создатель беседы; может раздавать ранги админам и пятый ранг */
  own: boolean; chief: boolean;
  /** 0-4 - ранг в боте, 5 - создатель и те, кому он дал пятый; у админа ВК сначала 4 */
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
  readonly kit: RoleKit;
  readonly tpl: Templates;
  readonly warden: Warden;
  /** остальные команды по модулям; подключает бот */
  packs: Pack[] = [];
  gun?: Barrier;
  snow?: Snow;
  nyBoss?: NewYearBoss;
  pals?: Pals;
  quick?: QuickPack;
  music?: Music;
  babble?: Babble;
  sticks?: Stickers;
  halls?: Halls;
  newpage?: NewPage;
  scene?: Scene;
  mara?: Marathon;
  vq?: ChatQuiz;
  wed?: Weddings;
  offers?: Offers;

  constructor(
    readonly store: Store,
    readonly vk: VkApi,
    private rng: Rng,
    readonly groupId: () => Promise<number>,
    readonly upload: PhotoUploader = () => Promise.reject(new Error("загрузка картинок не настроена")),
  ) {
    this.tools = new ChatTools(this, store, vk, rng);
    this.extra = new ChatExtra(this, store, vk, rng);
    this.panel = new ChatPanel(this, store);
    this.shield = new Shield(this, store, vk, () => this.clock());
    this.order = new Order(this, store);
    this.circles = new Circle(this, store, () => this.clock());
    this.news = new Newcomers(this, store);
    this.rp = new RolePlay(this, rng, groupId);
    this.person = new Person(this, store);
    this.kit = new RoleKit(this, store);
    this.tpl = new Templates(this, store);
    this.warden = new Warden(this, store);
  }

  /** Кнопка модуля: { a: "pk", m: имя }. */
  packPress(u: number, peer: number, p: Payload): Promise<View> {
    const x = this.packs.find((y) => y.id === p.m);
    if (!x?.press) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return x.press(u, peer, p);
  }

  log(peer: number, actor: number, target: number, action: string, detail = ""): void {
    this.store.modLog(peer, actor, target, action, detail.slice(0, 200)).catch((e) => console.error("modlog", e));
    this.extra.relay(peer, action, ACTION_NAME[action] ?? action, actor, target, detail.slice(0, 200)).catch((e) => console.error("relay", e));
  }

  // ---------- имена ----------

  /** искры и уровни: подключает бот */
  sparks?: Sparks;
  /** сундук из бесед: подключает бот */
  chest?: Chest;
  /** тайное слово дня: подключает бот */
  secret?: Secret;
  greet?: Greet;
  /** Приветствие беседе (hello.ts); подключает bot.ts, чтобы модули не ходили по кругу. */
  greeting: (again: boolean, rights?: boolean) => View = () => ({ text: "👋 Всем привет! Я Эль, летописец этой беседы." });
  clock: () => number = () => Date.now();

  /** Прозвища бесед. */
  readonly calls = new CallNames((peer) => this.store.callNames(peer));
  /** Имена для ответа: в беседе - прозвища, у кого они есть. real - только имена из ВК: списки, где важно, кто это на самом деле. */
  async names(ids: number[], nameCase: NameCase = "nom", real = false): Promise<Map<number, string>> {
    const out = new Map<number, string>(), peer = place();
    let uniq = [...new Set(ids.filter((i) => i > 0))];
    if (!uniq.length) return out;
    if (!real && peer && isChat(peer)) {
      const nick = await this.calls.of(peer);
      for (const id of uniq) if (nick.has(id)) out.set(id, decline(nick.get(id)!, nameCase as Case));
      uniq = uniq.filter((id) => !out.has(id));
      if (!uniq.length) return out;
    }
    try {
      const r = await this.vk.call<{ id: number; first_name: string; last_name?: string }[]>("users.get", {
        user_ids: uniq.join(","), name_case: nameCase,
      });
      for (const u of r ?? []) if (u.first_name?.trim()) out.set(Number(u.id), u.first_name); // у несуществующей страницы имени нет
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

  async link(id: number, nameCase: NameCase = "nom", real = false): Promise<string> {
    if (id < 0) return this.club(id, nameCase);
    const n = (await this.names([id], nameCase, real)).get(id) ?? `id${id}`;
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
      /^(доступ|команды модерации|запретить слово|разрешить слово|запреты|запретные слова|алиас|алиасы|удалить алиас|отключ[её]нные команды|привязать|отвязать|скопировать настройки|вставить настройки|шаблоны?|мои шаблоны|(?:[+\-\u2212] ?|сохранить |удалить )шаблон|расписание|таймер|лимиты?|снять лимит|запреты ссылок)(\s|$)/i.test(text);
  }

  /** Права у бота появились или пропали; was - кто был админом. Подключает bot.ts. */
  rights: (peer: number, on: boolean, was: ChatRow) => Promise<void> = () => Promise.resolve();
  /** Каждое сообщение беседы: не ждёт ли она настройки. */
  watch: (peer: number, ext: ChatExt) => Promise<void> = () => Promise.resolve();

  /** Перечитать админов беседы из ВК. true - бот сам администратор. */
  async refreshAdmins(peer: number): Promise<boolean> {
    this.seenAdmins.set(peer, Date.now());
    let admins: number[] = [], own: number | null = null;
    let botAdmin = false;
    try {
      const r = await this.vk.call<{ items: { member_id: number; is_admin?: boolean; is_owner?: boolean }[] }>(
        "messages.getConversationMembers", { peer_id: peer },
      );
      const gid = await this.groupId();
      for (const it of r.items ?? []) {
        if (it.is_admin || it.is_owner) {
          if (it.member_id > 0) admins.push(Number(it.member_id));
          if (it.is_owner && it.member_id > 0) own = Number(it.member_id);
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
    if (botAdmin && (was.ext?.own ?? null) !== own) await this.extra.setExt(peer, { own });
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
    const ext = member.ext ?? {}, rank = rankOf(chat, user, member.role, ext.ar), head = headOf(chat);
    this.extra.remember(peer, chat.ext);
    const known = rolesOf(chat.ext), roles = (ext.rl ?? []).filter((r) => known[r]);
    return {
      vkAdmin, own: head === user, chief: head ? head === user : vkAdmin && rank === 5, moder: rank >= 1, botAdmin: chat.bot_admin, rank, access: chat.access ?? {},
      immune: Number(ext.immune ?? 0), roles, allow: [...new Set([...(ext.allow ?? []), ...roles.flatMap((r) => roleKeys(r, chat.ext?.roles))])],
      deny: ext.deny ?? [], rnames: chat.ext?.rnames ?? {},
    };
  }

  /** С какого ранга доступна команда. Тексты раньше входили в «настройки»: беседа могла поменять их ранг. */
  private floor = (p: Perms, key: string) => p.access[key] ?? (key === "text" ? p.access.settings : undefined) ?? ACCESS[key]?.d ?? 2;
  can(p: Perms, key: string): boolean {
    return p.rank >= 5 || (!p.deny.includes(key) && (p.rank >= this.floor(p, key) || p.allow.includes(key)));
  }

  /** Что человек может с этим рангом сверх обычного участника. */
  private powers(p: Perms, rank: number): string[] {
    const can = (r: number, k: string) => this.can({ ...p, rank: r }, k);
    return Object.keys(ACCESS).filter((k) => can(rank, k) && !can(0, k)).map((k) => k === "ranks" && rank > 1 ? `ranks:${rank - 1}` : k);
  }
  /** Права коротко, по темам: пятнадцать строк подряд в беседе никто не прочтёт. */
  private powerLines(l: string[]): string[] {
    const G: [string, string][] = [["⚖ Порядок", "mute warn kick ban clean log amnesty masskick"], ["⚙ Беседа", "settings text notes trig pin call invite rename poll"], ["🎖 Люди", "award ranks"], ["🌐 Союз и соседи", "union announce event relay bank air"]];
    const W: Record<string, string> = {
      mute: "мут", warn: "варны", kick: "кик", ban: "бан", clean: "удаление сообщений", log: "журнал наказаний", amnesty: "амнистия", masskick: "массовый кик",
      settings: "настройки", text: "правила и приветствие", notes: "заметки", trig: "триггеры", pin: "закреп", call: "созыв", invite: "ссылка", rename: "название", poll: "опросы",
      award: "награды", union: "управление союзом", announce: "объявления", event: "ивенты", relay: "пересылка", bank: "казна", air: "письма",
    };
    return G.map(([h, ks]) => {
      const x = l.filter((k) => ks.split(" ").includes(k.split(":")[0])).map((k) => k.startsWith("ranks") ? `ранги${k[6] ? ` до ${k[6]}` : ""}` : W[k] ?? ACCESS[k].what);
      return x.length ? `${h}: ${x.join(", ")}` : "";
    }).filter(Boolean);
  }
  /** Ответ на смену ранга: кому, с какого на какой и что изменилось. */
  rankNews(who: string, them: Perms, to: number): string {
    const from = them.rank, name = (r: number) => `${rankName(r, them.rnames)} (ранг ${r})`, a = this.powers(them, from), b = this.powers(them, to);
    const list = (head: string, l: string[]) => l.length ? `\n\n${head}\n${this.powerLines(l).join("\n")}` : "";
    if (to === from) return to ? `${RANK_EMOJI[to]} ${who} уже ${name(to)}.${list("Доступно:", b)}\n\nПоменять: «ранг ${to === 2 ? 3 : 2}», убрать: «снять ранг».` : `🛡 ${who} и так без ранга.`;
    if (to > from) return `⬆ Ранг повышен\n\n${RANK_EMOJI[to]} ${who} теперь ${name(to)}\nРаньше: ${name(from)}${list(from ? "Добавилось:" : "Теперь доступно:", b.filter((x) => !a.includes(x)))}${from ? "\n\nВсё, что можно: «мдк»" : ""}`;
    return `⬇ Ранг понижен\n\n${to ? `${RANK_EMOJI[to]} ${who} теперь ${name(to)}` : `🛡 ${who} больше не в составе модерации`}\nРаньше: ${name(from)}${list("Больше недоступно:", a.filter((x) => !b.includes(x) && !(to > 1 && x.startsWith("ranks") && b.some((y) => y.startsWith("ranks")))))}`;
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
    if (p.rank < 5 && p.deny.includes(key)) throw new GameError("Вам эта команда в беседе запрещена отдельно.");
    if (p.rank >= n || p.allow.includes(key)) return p;
    if (p.rank === 0) {
      if (!p.botAdmin) throw withKb(new GameError(`Сначала сделайте меня администратором беседы: без этого я не вижу, кто здесь админ.\n\n${RIGHTS_PATH}`), inline([[btn.cb("✅ Права выданы", { a: "su", k: "chk" }, "positive")]]));
      if (key === "settings") throw withKb(new GameError("🔒 Настройки только для админов.\nЧто сейчас включено: «все настройки»"), inline([[btn.cb("📋 Меню", { a: "cm", t: "root" })]]));
      throw new GameError("🔒 Только для админов");
    }
    throw new GameError(`Нужен ранг ${n} (${rankName(n, p.rnames)}), у вас ${p.rank} (${rankName(p.rank, p.rnames)}).`);
  }

  // ---------- поток сообщений беседы ----------

  /** Вызывается для каждого сообщения в беседе. true - сообщение удалено/обработано, дальше не разбирать. */
  async guard(m: IncomingMessage & { conversation_message_id?: number }, text: string): Promise<boolean> {
    const mk = messageMarks(m, text, this.clock());
    const st = await this.store.chatOnMessage(m.peer_id, m.from_id, mk);
    this.extra.remember(m.peer_id, st.cext);
    if (st.cext?.shut) return true; // добавил человек из чёрного списка (blacklist.ts)
    if (st.banned) {
      const out = await this.kick(m.peer_id, m.from_id).then(() => true).catch(() => false);
      if (out) await this.say(m.peer_id, `⛔ ${await this.link(m.from_id)} в бане этой беседы, поэтому исключён.`, true);
      return true;
    }
    await this.watch(m.peer_id, st.cext ?? {}).catch((e) => console.error("watch", e));
    if (st.muted || st.captcha) {
      await this.deleteMsg(m.peer_id, m.conversation_message_id);
      if (st.captcha && !st.muted) await this.captchaHint(m.peer_id, m.from_id).catch((e) => console.error("captcha", e));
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
        const gone = await this.deleteMsg(m.peer_id, m.conversation_message_id);
        // просил себе прозвище: не наказываем, а говорим, почему нельзя
        if (/^(?:эль[\s,]+)?(?:\+ ?|мне |сменить |поменять |нов\S+ )?(?:ник|прозвище)\s/iu.test(text.trim())) {
          await this.say(m.peer_id, `🤬 ${await this.link(m.from_id)}, такое прозвище здесь нельзя: админы запретили мат. Придумайте другое.`);
          return true;
        }
        await this.warden.hit(m, st.cext, "m", gone).catch((e) => console.error("hit", e));
        return true;
      }
    }
    if (st.antilink && LINK_RE.test(text) && st.role < 1) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin) {
        const gone = await this.deleteMsg(m.peer_id, m.conversation_message_id);
        await this.warden.hit(m, st.cext, "l", gone).catch((e) => console.error("hit", e));
        return true;
      }
    }
    if (st.cext?.lb && !staff && linkHit(text, st.cext.lb, await this.groupId().catch(() => 0) ?? 0)) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin) {
        const gone = await this.deleteMsg(m.peer_id, m.conversation_message_id);
        await this.warden.hit(m, st.cext, "l", gone).catch((e) => console.error("hit", e));
        return true;
      }
    }
    const words = st.cext?.words ?? [];
    if (words.length && !staff && !(st.immune ?? 0) && wordHit(text, words)) {
      const p = await this.perms(m.peer_id, m.from_id);
      if (!p.vkAdmin && p.botAdmin && !p.allow.includes("settings")) {
        const gone = await this.deleteMsg(m.peer_id, m.conversation_message_id);
        this.log(m.peer_id, 0, m.from_id, "word", wordHit(text, words) ?? "");
        await this.warden.hit(m, st.cext, "w", gone).catch((e) => console.error("hit", e));
        return true;
      }
    }
    if (st.cext?.age) await this.warden.heard(m, text, st.cext.age.v).catch((e) => console.error("voice", e));
    if (st.sp || st.bg) await this.sparks?.news(m.peer_id, m.from_id, st, st.cext ?? {}).catch((e) => console.error("sparks", e));
    if (mk.spark && !st.ignore) await this.chest?.hear(m.peer_id, m.from_id).catch((e) => console.error("chest", e));
    if (mk.spark && !st.ignore) await this.secret?.hear(m.peer_id, m.from_id, text).catch((e) => console.error("secret", e));
    if (st.ignore) return true; // бот не слушает этого участника
    const about = st.aw ? await this.news.input(m.peer_id, m.from_id, st.aw, text).catch((e) => (console.error("anketa", e), null)) : null;
    if (about) {
      await this.warden.send(m.peer_id, about);
      return true;
    }
    if (m.attachments?.some((x) => x.type === "audio") && st.cext?.mus !== false) await this.music?.take(m.peer_id, m.from_id, m.attachments, m.conversation_message_id).catch((e) => console.error("songs", e));
    if (st.quick && (await this.quick?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("quick", e), false)))) return true;
    if (st.cext?.sc && (await this.scene?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("scene", e), false)))) return true;
    if (st.cext?.mr && (await this.mara?.hear(m.peer_id, m.from_id, text).catch((e) => (console.error("mara", e), false)))) return true;
    if (st.cext?.vq && (await this.vq?.hear(m.peer_id, m.from_id, text, !!m.reply_message).catch((e) => (console.error("quiz", e), false)))) return true;
    if (st.ask && !st.cext?.mr) await this.quick?.due(m.peer_id).catch((e) => console.error("quick", e));
    else if (st.say && !st.cext?.mr) await this.babble?.due(m.peer_id).catch((e) => console.error("babble", e));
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
    if (isChat(peer) && /\b7\b[\s\S]*kick/i.test(String((e as Error)?.message))) this.warden.gone(peer).catch((x) => console.error("gone", x));
  }

  /** mention - упоминания с уведомлением (созыв, напоминания). */
  /** Короткая ссылка vk.cc. ВК не дал - остаётся длинная. */
  async shortLink(url: string): Promise<string> {
    const r = await this.vk.call<{ short_url?: string }>("utils.getShortLink", { url, private: 0 }).catch((e) => (console.error("vk.cc", e), null));
    return r?.short_url || url;
  }
  async inviteLink(peer: number): Promise<string> {
    const r = await this.vk.call<{ link: string }>("messages.getInviteLink", { peer_id: peer, reset: 0 }).catch(() => null);
    if (!r?.link) throw new GameError("Не могу взять ссылку: дайте мне права администратора беседы.");
    return r.link;
  }
  async say(peer: number, text: string, mention = false, keyboard?: Keyboard): Promise<boolean> {
    // с упоминаниями нужен номер сообщения: ВК отдаёт его только для peer_ids, а отказ кладёт внутрь ответа
    const ping = mention && isChat(peer);
    return await this.vk.call<unknown>("messages.send", {
      ...(ping ? { peer_ids: String(peer) } : { peer_id: peer }), random_id: Math.floor(Math.random() * 2e9), message: isChat(peer) ? callText(text, peer) : text, disable_mentions: mention ? 0 : 1, ...(mention ? {} : rich(isChat(peer) ? callText(text, peer) : text, false)), ...(keyboard ? { keyboard } : {}),
    }).then(async (r) => {
      const x = ping && Array.isArray(r) ? r[0] : null;
      if (x?.error) throw new Error(`VK ${x.error.code}: ${x.error.description ?? "отказ"}`);
      if (x?.conversation_message_id) await this.mend(peer, Number(x.conversation_message_id)).catch((e) => console.error("mend", e));
    }).then(async () => (await this.sticks?.event(peer, text).catch((e) => console.error("sticker", e)), true)).catch((e) => {
      console.error("say", e);
      this.lost(peer, e);
      return false;
    });
  }

  /** Кого-то ВК упомянуть не даёт и оставляет в тексте голое «@id5 (Аня)». Тогда правим своё сообщение: имя становится обычной ссылкой. */
  async mend(peer: number, cmid: number): Promise<boolean> {
    const r = await this.vk.call<{ items?: { from_id: number; text?: string }[] }>("messages.getByConversationMessageId", { peer_id: peer, conversation_message_ids: String(cmid) });
    const m = r?.items?.[0], text = m?.text?.replace(/[@*]((?:id|club)\d+) \(([^()\n]+)\)/g, "[$1|$2]");
    if (!m || !text || text === m.text || m.from_id >= 0) return false;
    await this.vk.call("messages.edit", { peer_id: peer, conversation_message_id: cmid, cmid, message: text, ...rich(text, false), disable_mentions: 1, dont_parse_links: 1 });
    return true;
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
      const ok = await this.vk.call("messages.send", { peer_id: id, random_id: Math.floor(Math.random() * 2e9), message: text, ...rich(text), disable_mentions: 1 }).then(() => true).catch(() => false);
      if (ok) return true;
    }
    return false;
  }

  /** true - сообщение удалено. ВК может отказать и внутри удачного ответа. */
  private async deleteMsg(peer: number, cmid?: number): Promise<boolean> {
    if (!cmid) return false;
    return await this.vk.call("messages.delete", { peer_id: peer, cmids: cmid, delete_for_all: 1 }).then((r) => !JSON.stringify(r ?? "").includes('"error"')).catch((e) => (console.error("delete", e), false));
  }

  async kick(peer: number, user: number) {
    await this.vk.call("messages.removeChatUser", { chat_id: peer - CHAT_PEER, member_id: user }).catch((e) => {
      console.error("kick", peer, user, (e as Error).message); // зовущие отказ глотают, а причину знать надо
      throw e;
    });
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
      // убрал кто-то другой: молчуна больше не ждём, иначе предупредим и станем исключать того, кого нет
      if (member > 0 && member !== m.from_id) await this.store.memberExt(m.peer_id, member, { jn: null, jw: null }).catch((e) => console.error("jn", e));
      if (member > 0 && member !== m.from_id && (await this.store.chat(m.peer_id)).ext?.aq) await this.store.memberExt(m.peer_id, member, { aq: null }).catch((e) => console.error("aq", e));
      if (member <= 0 || member !== m.from_id) return null;
      await this.store.memberExt(m.peer_id, member, { left_at: new Date().toISOString(), ag: null, av: null, aq: null }).catch((e) => console.error("left_at", e));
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
        return { text: `⛔ ${await this.link(member)} в бане этой беседы. Дайте мне права администратора, чтобы я мог исключать.` };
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
    await this.warden.introStart(peer, member, chat.ext).catch((e) => console.error("aq", e));
    if (chat.ext?.quiet) return age ? { text: `${age}\n\n👋 ${await this.link(member)}`, fresh: true } : null; // новичков встречает другой бот
    if (chat.captcha) {
      await this.store.memberExt(peer, member, { cp: null });
      this.hinted.delete(`${peer}:${member}`);
      await this.store.captchaAdd(peer, member, CAPTCHA_MIN);
    }
    return this.news.greet(peer, member, by, CAPTCHA_MIN, age);
  }

  // ---------- команды ----------

  /** null - это не команда беседы. */
  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const inChat = isChat(m.peer_id);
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
    const inv = inChat ? await this.shield.invites(m.peer_id, m.from_id, lower) : null;
    if (inv) return inv;
    const od = inChat ? (await this.order.command(m, text)) ?? (await this.circles.command(m, text)) : null;
    if (od) return od;
    const sh = inChat ? await this.shield.command(m, text) : null;
    if (sh) return sh;
    const put = inChat ? lower.match(/^задать (правила|приветствие|прощание)$/) : null;
    if (put) return this.textAsk(m, put[1]);
    const wd = inChat ? await this.warden.command(m, text) : null;
    if (wd) return wd;
    const pn = inChat ? await this.person.command(m, text) : null;
    if (pn) return pn;
    const nc = inChat ? await this.news.command(m, text, target) : null;
    if (nc) return nc;
    const q = ask(m, text, inChat, target);
    for (const p of this.packs) {
      const v = await p.command(q);
      if (v) return v;
    }
    const ex = await this.extra.command(m, text);
    if (ex) return ex;
    const tool = await this.tools.command(m, text);
    if (tool) return tool;
    if (/^что тут\??$/.test(lower) && inChat) return this.about(m.peer_id);
    if (w01 === "рейтинг беседы" && words.length === 2 && inChat) return { text: await this.placeToday(m.peer_id) };
    if (w01 === "рейтинг бесед" || w01 === "топ бесед" || w01 === "рейтинг беседы") {
      const days = /^(?:неделя|неделю|7)$/.test(words[2] ?? "") ? 7 : /^(?:месяц|30)$/.test(words[2] ?? "") ? 30 : 1;
      if (days === 1) return { text: await this.todayLines(10) };
      return { text: [...(await this.ratingLines(inChat ? m.peer_id : null, 10, days)), "", "Ещё: «топ бесед» за сегодня, «топ бесед месяц»."].join("\n") };
    }
    // «топ» в беседе - только про эту беседу (кто сегодня писал больше всех); игровой топ героев - в личке
    if (lower === "топ" && inChat) return this.topPeriod(m.peer_id, 1);
    const rp = await this.rp.command(m, text, inChat);
    if (rp) return rp;
    const vote = repOf(lower), isChatCmd = vote !== 0 || CHAT_WORDS.has(w0) || CHAT_WORDS.has(w01);
    if (!isChatCmd || (!inChat && lower === "настройки")) return null; // в личке это настройки игры
    if (inChat && lower === "все настройки") return { text: await this.panel.all(m.peer_id), priv: true };
    if (!inChat) {
      return { text: "Эта команда работает в беседах. Добавьте меня в беседу с друзьями - там и репутация, и браки, и модерация 🙂" };
    }
    const peer = m.peer_id, u = m.from_id;

    // --- репутация ---
    if (vote) {
      if (!target) return vote > 0 && /[^+\s]/.test(lower) ? { text: "" } : null; // «спасибо» без ответа - просто слово
      const delta = vote, mode = (await this.extra.ext(peer)).rep;
      if (mode === 0) return { text: "" }; // выключена админом: просто слово
      if (target < 0) { // репутация только у людей; Эль отвечает сам
        if (-target !== (await this.groupId().catch(() => 0))) return { text: `Репутация бывает только у людей, а ${await this.club(target)} сообщество.`, note: true };
        const l = delta > 0 ? EL_PLUS : EL_MINUS;
        return { text: `${delta > 0 ? "😊" : "😔"} ${l[Math.floor(Math.random() * l.length)]}`, note: true };
      }
      try {
        // голос стоит под сообщением; у пересланного без номера - один на день
        const msg = Number(m.reply_message?.conversation_message_id ?? (m.fwd_messages?.[0] as { conversation_message_id?: number } | undefined)?.conversation_message_id) || -Math.floor(this.clock() / 86_400_000);
        const { st, rep, n, d = delta } = await this.store.rep(peer, u, target, msg, delta, mode === 2 ? 0 : REP.cap, mode === 2 ? 0 : REP.min);
        if (/^[а-я]{3}/.test(lower) && (st === "same" || st === "new")) return { text: "" }; // «спасибо» - вежливость, а не голосование
        if (st === "same") return { text: `${delta > 0 ? "👍" : "👎"} Это сообщение вы уже оценили`, note: true };
        if (st === "cap") return { text: `✋ На сегодня хватит: ${REP.cap} голосов ${await this.link(target, "dat")} уже есть`, note: true };
        if (st === "new") return { text: `🌱 Голосовать можно после ${REP.min} своих сообщений`, note: true };
        if (delta > 0 && n === Math.abs(d) && st === "ok") { // искры и близость - за первый плюс дня
          await winSparks(this.store, peer, target, WIN.thanks, this.clock());
          await closer(this.store, peer, u, target, NEAR.thanks, this.clock());
        }
        const step = st === "ok" ? ` (${delta > 0 ? "+" : "-"}${Math.abs(d)})` : "";
        return { text: `${delta > 0 ? "👍" : "👎"} Репутация ${await this.link(target, "gen")}: ${rep}${step}${repOver(lower) && st === "ok" ? `\n✋ За раз не больше ${REP_MAX}` : ""}`, card: "rep" }; // новый итог заменяет прошлый: в споре беседу не засоряем
      } catch (e) {
        const code = (e as Error).message;
        if (/SELF/.test(code)) return { text: "Себе репутацию не меняют 😉" };
        throw e;
      }
    }
    if ((w0 === "реп" || w0 === "репутация") && (words.length === 1 || target)) return this.hub.rep(peer, target ?? u);
    if (w01 === "топ реп" || w01 === "топ репутации") return this.top(peer, "rep");
    if ((w0 === "актив" || w01 === "топ актив") && /^(день|сегодня|неделя|неделю)$/.test(words[w0 === "актив" ? 1 : 2] ?? "")) {
      const week = /^нед/.test(words[w0 === "актив" ? 1 : 2]);
      return this.topPeriod(peer, week ? 7 : 1);
    }
    if (w01 === "топ актив" || w0 === "актив" || w01 === "топ активности") return this.top(peer, "msgs");
    if (w01 === "кто я") return this.hub.brief(peer, target ?? u);
    // «стата» - рейтинг беседы за сегодня; ответом на сообщение или «моя стата» - профиль человека
    if (/^(?:стата|статистика)(?: (?:беседы|дня|день|сегодня))?$/.test(lower) && !target) return this.topPeriod(peer, 1);
    if (/^(?:стата|статистика) (?:беседы )?(?:за )?недел[яюи]$/.test(lower) && !target) return this.topPeriod(peer, 7);
    if (w0 === "стата" || w0 === "статистика" || w01 === "моя стата") return this.stats(peer, target ?? u, u);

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
      if (words.length > 1) return null; // «развод на деньги» - разговор
      const w = (await this.store.chatMember(peer, u)).partner;
      if (!w) throw new GameError("Разводиться не с кем: в этой беседе вы не в браке.");
      return {
        text: `💔 ${await this.link(u)}, закончить брак? Ваша пара: ${await this.link(w)}.\n\nДни вместе пропадут, вернуть их нельзя.`,
        kb: inline([[btn.cb("💔 Да, развестись", { a: "dv", y: 1, w, o: u }, "negative"), btn.cb("Остаёмся", { a: "dv", y: 0, w, o: u })]]), fresh: true,
      };
    }
    if (w0 === "браки") {
      const list = await this.store.marriages(peer), joke = (await this.wed?.today(peer)) ?? [];
      if (!list.length) return { text: ["💍 В этой беседе пока нет пар.", ...joke].join("\n") };
      const n = await this.names(list.flatMap((x) => [x.a, x.b]));
      const now = Date.now();
      return {
        text: ["💞 Пары беседы", "", ...list.map((x, i) => {
          const days = Math.floor((now - Date.parse(x.since)) / 86_400_000);
          return `${i + 1}. [id${x.a}|${n.get(x.a)}] + [id${x.b}|${n.get(x.b)}] - ${daysN(days)}${x.until ? `, до ${new Date(Date.parse(x.until) + 3 * 3_600_000).toISOString().slice(5, 10).split("-").reverse().join(".")}` : ""}`;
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
      const q = argRaw(1).replace(/^(?:того[\s,]+)?что\s+/i, "").replace(/[?!.\s]+$/, "");
      if (!q) return null;
      return { text: `🎲 Шанс того, что ${q}, - ${Math.floor(this.rng() * 101)}%` };
    }
    if (w0 === "выбери") {
      const parts = argRaw(1).split(/\s+или\s+|\s*,\s*/i).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) return { text: "Напишите: «выбери чай или кофе»." };
      return { text: `🤔 Летописец выбирает: ${parts[Math.floor(this.rng() * parts.length)]}` };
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
      return { text: `💥 Бах! ${await this.link(u)} выбывает на 5 минут.${p.botAdmin ? "" : "\n(Мут не сработает: у меня нет прав администратора.)"}` };
    }
    if (w0 === "ролл" || w0 === "roll") {
      const max = Math.max(2, Math.min(1_000_000, parseInt(words[1] ?? "100", 10) || 100));
      return { text: `🎲 ${await this.link(u)} бросает кубик на ${max}: ${1 + Math.floor(this.rng() * max)}` };
    }

    // --- правила и приветствие (смотреть - всем, менять - модерации) ---
    if (w0 === "график" || w01 === "график активности") return this.chart(peer);
    if (w0 === "правила" && words.length === 1) {
      const c = await this.store.chat(peer);
      return { text: c.rules ? `📜 Правила беседы\n\n${c.rules}` : "📜 Правила не заданы. Админ может: «Эль, правила текст»." };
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
      return { text: on ? `🤖 Капча включена: новичок должен нажать кнопку за ${CAPTCHA_MIN} мин., иначе исключу.${me.botAdmin ? "" : "\n⚠ Дайте мне права администратора, иначе не смогу исключать."}` : "🤖 Капча выключена." };
    }
    if (w0 === "знакомство") return this.greeting(false);
    const kind = ({ "правила": "r", "приветствие": "h", "прощание": "b" } as Record<string, "r" | "h" | "b">)[w0];
    if (kind && words.length > 1) return this.textSet(peer, kind, tail(text, 1));
    if (w0 === "приветствие" || w0 === "прощание") return { text: await this.news.setText(peer, w0 === "приветствие" ? "hi" : "bye", "") }; // подскажет, как писать
    if (w0 === "антиссылки") {
      const on = words[1] === "вкл";
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError("«антиссылки вкл» или «антиссылки выкл».");
      await this.store.chatSet(peer, "antilink", on ? "on" : "off");
      return { text: on ? `🔗 Ссылки от участников теперь удаляются.${me.botAdmin ? "" : "\n⚠ Дайте мне права администратора, иначе не смогу удалять."}` : "🔗 Ссылки снова разрешены." };
    }
    if (w0 === "антимат" || w0 === "антифлуд") {
      const on = words[1] === "вкл";
      if (words[1] !== "вкл" && words[1] !== "выкл") throw new GameError(`«${w0} вкл» или «${w0} выкл».`);
      await this.store.chatSet(peer, w0 === "антимат" ? "antimat" : "antiflood", on ? "on" : "off");
      const what = w0 === "антимат" ? (on ? "🧼 Сообщения с матом теперь удаляются." : "🧼 Антимат выключен.") : (on ? `🌊 Антифлуд включён: ${((await this.extra.ext(peer)).fl ?? FLOOD).n} сообщений за 10 секунд - мут на ${humanMinutes(((await this.extra.ext(peer)).fl ?? FLOOD).m)}.` : "🌊 Антифлуд выключен.");
      return { text: `${what}${on && !me.botAdmin ? "\n⚠ Дайте мне права администратора, иначе не смогу удалять сообщения." : ""}` };
    }
    if (w01 === "лимит варнов") {
      const n = parseInt(words[2] ?? "", 10);
      if (!(n >= 1 && n <= 10)) throw new GameError("Лимит варнов - от 1 до 10.");
      await this.warden.setLimit(peer, n);
      return { text: `⚠ Теперь после ${n} варнов - исключение.` };
    }

    if (!target) throw new GameError("Кого? Ответьте на сообщение человека или отметьте его через @.");
    if (target === u) throw new GameError("На себя - нельзя 🙂");
    const gid = await this.groupId();
    if (gid && target === -gid) throw new GameError("Летописца не наказать - он записывает историю 😏");
    const them = await this.perms(peer, target);
    if (them.vkAdmin && key !== "ranks") throw new GameError("Это администратор беседы - его не трогаем.");
    if (them.own) throw new GameError("Это создатель беседы: у него всегда высший ранг.");
    // особый доступ даёт силу ранга 1: можно трогать только обычных участников
    const power = Math.max(me.rank, me.allow.includes(key) ? 1 : 0);
    // свой пятый ранг можно и забрать: иначе доверенного уже не снять
    if (them.rank >= power && !me.own && !(me.chief && !them.vkAdmin)) {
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
        if (!(n >= 0 && n <= 5)) throw new GameError("Ранг - от 0 до 5: «ранг 2» ответом на сообщение. Список: «ранги».");
      }
      if (n === 5 && !me.chief) throw new GameError(`Пятый ранг даёт только создатель беседы. Вам можно выдавать до ${power - 1}.`);
      if (n >= power && n < 5) throw new GameError(`Выдать можно только ранг ниже своего: до ${power - 1}.`);
      if (them.vkAdmin) await this.store.memberExt(peer, target, { ar: n });
      else {
        await this.store.chatRole(peer, target, Math.min(4, n));
        if (n === 5 || them.rank === 5) await this.store.memberExt(peer, target, { ar: n === 5 ? 5 : null });
      }
      const vk = them.vkAdmin ? "\n\nЭто ранг у меня. Права админа в самом ВК остаются, их меняет создатель в настройках беседы." : "";
      this.log(peer, u, target, n > 0 ? "moder" : "unmoder", `${n} - ${rankName(n, me.rnames)}`);
      return { text: `${this.rankNews(who, them, n)}${vk}` };
    }
    if (w0 === "мут") {
      const d = this.durArgs(text);
      const minutes = d.minutes ?? 60;
      await this.store.mute(peer, target, minutes);
      this.log(peer, u, target, "mute", `${humanMinutes(minutes)} ${d.rest}`.trim());
      return this.warden.appealable(peer, u, target, "mute", d.rest, `🔇 ${who} в муте на ${humanMinutes(minutes)}.${reason(d.rest)}${me.botAdmin ? "" : "\n⚠ У меня нет прав администратора: удалять его сообщения не смогу."}`);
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
      const none = await this.noWarns(peer, target);
      if (none) return none;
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
      if (!me.botAdmin) throw new GameError("Чтобы исключать, мне нужны права администратора беседы.");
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
      return this.warden.appealable(peer, u, target, "ban", d.rest, `⛔ ${who} забанен в беседе ${term}${kicked ? " и исключён" : ""}. Вернётся, исключу снова.${reason(d.rest)}${me.botAdmin ? "" : "\n⚠ Бот не администратор - исключить не может."}`);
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

  /** Снимать нечего: так и говорим, в журнал не пишем. */
  async noWarns(peer: number, who: number): Promise<View | null> {
    const [m, c] = await Promise.all([this.store.chatMember(peer, who), this.store.chat(peer)]);
    return m.warns > 0 ? null : { text: `⚠ У ${await this.link(who, "gen")} варнов и так нет: 0/${c.warn_limit}.` };
  }

  // ---------- тексты беседы ----------

  /** Правила, приветствие, прощание: записать новое и дать вернуть прежнее. */
  /** «+правила» без текста: берём сообщение, на которое ответили, иначе показываем, как написать. */
  private async textAsk(m: IncomingMessage, w: string): Promise<View> {
    await this.need(m.peer_id, m.from_id, "text");
    const t = String(m.reply_message?.text ?? "").trim();
    if (t) return this.textSet(m.peer_id, w === "правила" ? "r" : w === "приветствие" ? "h" : "b", t);
    const how = { "правила": "Не ругаемся\nНе спамим", "приветствие": "Привет, {имя}! Рады видеть.", "прощание": "Пока, {имя}! Вместе: {дней}" }[w];
    return { text: `✏ Напишите одним сообщением «+${w}», а дальше ваш текст:\n\n+${w}\n${how}\n\nТекст уже есть в беседе? Ответьте на него: «+${w}».\nУбрать совсем: «-${w}».` };
  }
  private async textSet(peer: number, k: "r" | "h" | "b", t: string): Promise<View> {
    // скопировали из старого бота вместе с командой и заголовком: заголовок у нас свой
    if (k === "r") for (let was = ""; was !== t;) was = t, t = t.replace(/^\s*(?:\+\s*правила|[^\p{L}\n]*правила (?:беседы|чата)\s*:?)[^\S\n]*(?:\n|$)/iu, "").trim() || t;
    const c = await this.store.chat(peer), n = this.clock();
    const was = { n, t: (k === "r" ? c.rules : k === "h" ? c.welcome : c.ext?.bt) ?? "", on: (k === "h" ? c.ext?.hi : k === "b" ? c.ext?.bye : null) ?? null };
    let text: string;
    if (k === "r") {
      const off = /^(выкл|удалить)$/i.test(t);
      await this.store.chatSet(peer, "rules", off ? "" : t.slice(0, 2000));
      text = off ? "📜 Правила убраны." : "📜 Правила обновлены.";
      if (!off && messy(t) && this.nice) {
        await this.store.kvSet(`txt:${peer}:r`, JSON.stringify(was));
        const v = await this.niceRules(peer, t.slice(0, 2000), n, !!was.t);
        if (v) return v;
      }
    } else text = await this.news.setText(peer, k === "h" ? "hi" : "bye", t);
    await this.store.kvSet(`txt:${peer}:${k}`, JSON.stringify(was));
    return { text, kb: inline([[btn.cb(was.t ? (k === "r" ? "↩ Вернуть прежние" : "↩ Вернуть прежнее") : "↩ Как было", { a: "txB", k, n, c: peer })]]) };
  }
  /** Нейросеть беседы: подключает бот. can: auto - беседу уже предупредили, ask - только по кнопке, null - выключена. */
  nice?: { can(peer: number): Promise<"auto" | "ask" | null>; run(peer: number, t: string): Promise<string | null> };
  /** Правила уже сохранены как написаны; здесь только наводим красоту. */
  private async niceRules(peer: number, raw: string, n: number, had: boolean, go = false): Promise<View | null> {
    const can = await this.nice!.can(peer);
    if (!can) return null;
    const undo = btn.cb(had ? "↩ Вернуть прежние" : "↩ Как было", { a: "txB", k: "r", n, c: peer });
    if (can === "ask" && !go) {
      return { text: "📜 Правила обновлены.\n\nМогу разложить их по пунктам и убрать ошибки. Поможет нейросеть: текст уйдёт внешнему сервису без имён и ссылок.", kb: inline([[btn.cb("✨ Оформить красиво", { a: "rlF", n, c: peer }, "positive")], [undo]]) };
    }
    const t = await this.nice!.run(peer, raw).catch((e) => (console.error("rules", e), null));
    if (!t || (await this.store.chat(peer)).rules !== raw) return null; // не вышло или правила успели сменить
    await this.store.kvSet(`txt:${peer}:w`, JSON.stringify({ n, t: raw, on: null }));
    await this.store.chatSet(peer, "rules", t);
    return {
      text: `📜 Правила беседы\n\n${t}\n\n✨ Правила сохранены. Оформила нейросеть, проверьте, всё ли верно.`,
      kb: inline([[btn.cb("✏ Оставить мой текст", { a: "txB", k: "w", n, c: peer })], [undo]]),
    };
  }
  /** Кнопка «✨ Оформить красиво». */
  async niceAsk(u: number, peer: number, n: number): Promise<View> {
    if (!isChat(peer) || !this.nice) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.need(peer, u, "text");
    const raw = await this.store.kvGet(`txt:${peer}:r`), was = raw ? JSON.parse(raw) as { n: number; t: string } : null, now = (await this.store.chat(peer)).rules;
    if (!was || was.n !== n || !now) return { text: "", snack: "Правила с тех пор меняли" };
    return (await this.niceRules(peer, now, n, !!was.t, true)) ?? { text: "", snack: "Не вышло. Правила остались как написаны" };
  }
  /** Кнопка под «Правила обновлены». Возвращает только то, что заменила именно эта запись. */
  async textBack(u: number, peer: number, k: string, n: number): Promise<View> {
    if (!isChat(peer) || !/^[rhbw]$/.test(k)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.need(peer, u, "text");
    const key = `txt:${peer}:${k}`, raw = await this.store.kvGet(key), was = raw ? JSON.parse(raw) as { n: number; t: string; on: boolean | null } : null;
    if (!was || was.n !== n) return { text: "", snack: "Уже не вернуть: текст с тех пор меняли" };
    await this.store.kvSet(key, "");
    const rl = k === "r" || k === "w";
    if (k !== "b") await this.store.chatSet(peer, rl ? "rules" : "welcome", was.t);
    if (!rl) await this.extra.setExt(peer, k === "h" ? { hi: was.on } : { bye: was.on, bt: was.t || null });
    const name = rl ? "📜 Правила" : k === "h" ? "👋 Приветствие" : "🚪 Прощание", show = was.t ? `\n\n${was.t.slice(0, 600)}${was.t.length > 600 ? "…" : ""}` : "";
    return { text: `↩ ${name}: снова как было.${was.on === false ? " Сейчас выключено." : show}`, snack: "Вернул как было" };
  }

  /** Ответ на «закончить брак?». */
  async divorceAnswer(u: number, peer: number, w: number, yes: boolean): Promise<View> {
    if (!yes) return { text: "💞 Остаётесь вместе. Летописец закрывает эту страницу." };
    if ((await this.store.chatMember(peer, u)).partner !== w) return { text: "", snack: "Вы уже не в браке" };
    const r = await this.store.divorce(peer, u);
    await this.store.loveOff(peer, u).catch((e) => console.error("love", e));
    return { text: `💔 ${await this.link(u)} и ${await this.link(r.partner)} больше не вместе. Брак продлился ${daysN(r.days)}.` };
  }

  // ---------- капча ----------

  async captchaPass(user: number, peer: number): Promise<View> {
    const ok = await this.store.captchaPass(peer, user);
    if (!ok) return { text: "", snack: "Проверка уже пройдена или время вышло." };
    const [x, chat] = await Promise.all([this.store.chatMember(peer, user), this.store.chat(peer)]);
    const done = "Проверка пройдена. Добро пожаловать!", ask = x.ext?.ag ? this.warden.ageAsk(chat.ext?.age?.v) : null;
    const v = chat.ext?.quiet ? null : await this.news.greet(peer, user, x.invited_by ?? user, CAPTCHA_MIN, ask, true);
    return { ...(v ?? { text: `👋 ${await this.link(user)}, добро пожаловать!` }), fresh: undefined, snack: done };
  }
  private hinted = new Set<string>();
  /** Пока кнопка не нажата, сообщения удаляются: один раз объясняем почему. */
  private async captchaHint(peer: number, user: number): Promise<void> {
    const k = `${peer}:${user}`;
    if (this.hinted.has(k)) return;
    if (this.hinted.size > 5000) this.hinted.clear();
    this.hinted.add(k);
    if ((await this.store.chatMember(peer, user)).ext?.cp || !(await this.store.chat(peer)).bot_admin) return;
    await this.store.memberExt(peer, user, { cp: true });
    await this.warden.send(peer, { text: `🤖 ${await this.link(user)}, сначала нажмите кнопку. До этого сообщения не проходят.`, kb: inline([[btn.cb("✅ Я не бот", { a: "cap", o: user }, "positive")]]) });
  }

  /** Исключить тех, кто не нажал кнопку вовремя (расписание). */
  async captchaSweep(): Promise<number> {
    const rows = await this.store.captchaExpired();
    for (const r of rows) {
      const kicked = await this.kick(r.peer_id, r.user_id).then(() => true).catch(() => false);
      this.log(r.peer_id, 0, r.user_id, "captcha", kicked ? "исключён" : "не удалось исключить");
      await this.say(r.peer_id, kicked
        ? `🤖 ${await this.link(r.user_id)}: проверка не пройдена, место в беседе освободилось.`
        : `🤖 ${await this.link(r.user_id)}: проверка не пройдена. Исключить не могу: дайте мне права администратора.`);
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
      `${on(!!c.ext?.nk)} Автокик тихих новичков${c.ext?.nk ? `: ${daysN(c.ext.nk.d)}` : ""}`,
      `${on(this.news.buttons(c).card)} Карточка новичка`,
      "",
      `⚠ Лимит варнов: ${c.warn_limit}`,
      `👋 Приветствие: ${c.ext?.hi === false ? "выключено" : c.welcome ? "своё" : "обычное"}`,
      `🚪 Прощание: ${c.ext?.bye === false ? "выключено" : c.ext?.bt ? "своё" : "обычное"}`,
      `📜 Правила: ${c.rules ? "заданы" : "нет"}`,
      ...(c.bot_admin ? [] : ["", "⚠ У меня нет прав администратора: удалять и исключать не смогу."]),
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
    if (!isChat(peer)) throw new GameError("Это настройки беседы.");
    await this.need(peer, u, "settings");
    const c = await this.store.chat(peer);
    if (k === "w+" || k === "w-") {
      const n = Math.max(1, Math.min(10, c.warn_limit + (k === "w+" ? 1 : -1)));
      await this.warden.setLimit(peer, n);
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
    const n = await this.names(rows.flatMap((r) => [r.actor, r.target]), "nom", true);
    const lines = rows.map((r) => {
      const t = new Date(r.at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const who = r.actor ? tag(n, r.actor) : "Эль";
      return `🕒 ${t}  ${ACTION_NAME[r.action] ?? r.action}\n      👤 ${tag(n, r.target)} (${who})${r.detail ? `\n      📝 ${r.detail}` : ""}`;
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
    chats: { text: "рейтинг бесед" }, me: { text: "моя стата" }, bans: { text: "банлист" }, notes: { text: "заметки" },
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
        "• викторина: вопрос на две минуты, есть подсказки",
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
        "• «дуэль» ответом: выстрелы по очереди"];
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
      case "more": return [[btn.cb("📇 Профиль", { a: "isM" }, "primary"), t("act", "🏆 Топы")], [k("online", "🟢 Онлайн"), k("rules", "📜 Правила")], [btn.cb("🏡 Дом беседы", { a: "hb" }), k("union", "🌐 Союз бесед")], back()];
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

  /** «Рейтинг беседы»: только та беседа, где спросили, - её место за сегодня среди всех бесед и её цифры. */
  async placeToday(peer: number): Promise<string> {
    const [r, c] = await Promise.all([this.store.chatToday(100_000), this.store.chat(peer)]);
    const x = r.list.find((y) => y.peer_id === peer);
    if (x) await this.freshTitles([x]);
    const head = `🏆 МЕСТО БЕСЕДЫ ЗА СЕГОДНЯ: ${ChatModule.safeTitle(x?.title ?? c.title)}`;
    if (c.hidden) return `${head}\n\n🙈 Беседа скрыта из рейтинга. Вернуть: «настройки» → «🏆 Рейтинг».`;
    if (!x) return `${head}\n\nСегодня здесь пока не писали, места ещё нет.`;
    return [head, "", `📍 Место: ${fmt(x.place)} из ${fmt(r.chats)}`, `💬 Сообщений: ${fmt(x.msgs)}`, `🎇 Искр: ${fmt(x.sparks)}`, "", "Все беседы: «топ бесед»."].join("\n");
  }

  /** «Что тут»: беседа на одном экране. Чего бот не знает (нет прав, правил, места), того в ответе нет. */
  async about(peer: number): Promise<View> {
    const [c, today, days, staff, people] = await this.store.together(() => Promise.all([
      this.store.chat(peer), this.store.chatToday(100_000), this.store.activityDays(peer, 7), // весь счёт беседы, как в рейтинге и графике
      this.store.chatList(peer, "staff", 0, 100), this.tools.members(peer).catch(() => null),
    ]));
    const x = c.hidden ? undefined : today.list.find((r) => r.peer_id === peer), row = x ?? { peer_id: peer, title: c.title ?? null, title_ts: c.title_ts ?? null };
    await this.freshTitles([row]);
    // скрытого из топов человека создателем не называем
    const [own] = await this.store.openIds(headOf(c) ? [headOf(c)] : []), name = own ? (await this.names([own])).get(own) : "";
    const week = days.reduce((a, d) => a + d.msgs, 0), on = people?.filter((p) => p.id > 0 && p.online).length ?? 0;
    const mods = new Set([...c.admins, ...staff.map((r) => r.user_id)]).size;
    const since = c.created_at ? new Date(c.created_at).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric" }).replace(/\s*г\.?$/, "") : "";
    const b = (label: string, k: string) => btn.cb(label, { a: "cmA", t: "-", k });
    return {
      text: [
        `🏠 ${row.title ? ChatModule.safeTitle(row.title) : "Наша беседа"}`, "",
        ...(people ? [`👥 Участников: ${fmt(people.filter((p) => p.id > 0).length)}`] : []), ...(on ? [`🟢 Сейчас в сети: ${fmt(on)}`] : []),
        ...(own ? [`👑 Создатель: [id${own}|${name}]`] : []), ...(mods ? [`🛡 Следят за порядком: ${fmt(mods)}`] : []), "",
        `💬 Сообщений сегодня: ${fmt(x?.msgs ?? days.at(-1)?.msgs ?? 0)}`, `📅 За неделю: ${fmt(week)}`,
        ...(x ? [`🏆 Место среди бесед: ${fmt(x.place)} из ${fmt(today.chats)}`, `🎇 Искр за сегодня: ${fmt(x.sparks)}`] : []),
        ...(since ? ["", `🪶 Летописец здесь с ${since}`] : []),
      ].join("\n"),
      kb: inline([[...(c.rules ? [b("📜 Правила", "rules")] : []), b("🛡 Модеры", "mods")], [b("🟢 Онлайн", "online"), b("💬 Актив", "week")]]),
    };
  }

  /** «Топ бесед»: за сегодня по Москве, место по сообщениям; искры беседы за сегодня место не меняют. */
  async todayLines(limit = 10): Promise<string> {
    const r = await this.store.chatToday(limit);
    await this.freshTitles(r.list);
    const prem = await this.store.premList(this.clock());
    // Ссылку показываем только ту, что админ беседы сам задал для топа («ссылка для топа …»); без неё название - обычный текст.
    return [
      ...(await upLines(this.store, this, this.clock())),
      "🏆 РЕЙТИНГ ВСЕХ БЕСЕД ПО КОЛ-ВУ СООБЩЕНИЙ ЗА СЕГОДНЯ:", "",
      ...(r.list.length
        ? r.list.flatMap((x) => {
          const link = x.link && publicLink(x.link) ? x.link : null, title = ChatModule.safeTitle(x.title);
          return [
            `${prem.get(x.peer_id) || (["🥇", "🥈", "🥉"][x.place - 1] ?? `${x.place}.`)} ${link ? `[${link}|${title}]` : title}${prem.has(x.peer_id) ? ` 💎${prem.get(x.peer_id) ? ` (${x.place} место)` : ""}` : ""}`,
            `   💬 Сообщений: ${fmt(x.msgs)}`, `   🎇 Искр: ${fmt(x.sparks)}`, ...(link ? [`   [${link}|Перейти к беседе]`] : []), "",
          ];
        })
        : ["Сегодня в беседах пока тихо.", ""]),
      `🌍 Всего бесед: ${fmt(r.chats)}`,
      `💬 Всего сообщений: ${fmt(r.msgs)}`,
      ...(r.list.some((x) => !(x.link && publicLink(x.link))) ? ["", "🔗 Чтобы название беседы в топе вело в неё, админ беседы пишет там: «ссылка для топа вкл»."] : []),
      "⭐ Поднять свою беседу в «Рекомендуем»: «поднять беседу».",
    ].join("\n");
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
          `      ⭐ ${fmt(x.score)}   💬 ${fmt(x.msgs)}   👥 ${x.active}   ⚔ ${x.heroes}`,
        ])
        : ["Пока пусто: в рейтинг попадают беседы, где писали хотя бы двое."]),
    ];
    if (peer) {
      lines.push("");
      if (r.hidden) lines.push("🙈 Эта беседа скрыта из рейтинга. Вернуть: «настройки» → «🏆 Рейтинг».");
      else if (r.me) lines.push(`📍 Эта беседа: ${r.me.place} место из ${r.total}, ⭐ ${fmt(r.me.score)}`);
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
      text: [by === "rep" ? "⭐ Топ репутации" : "💬 Самые активные за всё время", "", ...rows.map((r, i) =>
        `${medal(i)} [id${r.user_id}|${n.get(r.user_id)}] - ${by === "rep" ? `${r.rep > 0 ? "+" : ""}${r.rep}` : `${fmt(r.msgs)} 💬`}`)].join("\n"),
    };
  }

  /** Название беседы, каким его знает бот; пусто - ещё не читали. */
  async titleOf(peer: number): Promise<string> {
    const t = (await this.store.chat(peer)).title;
    return t ? ChatModule.safeTitle(t) : "";
  }

  /** Рейтинг участников по сообщениям за сегодня или за неделю: десятка лучших и итоги по всем, кто писал. */
  private async topPeriod(peer: number, days: number): Promise<View> {
    const all = await this.store.chatTopPeriod(peer, days, 5000), rows = all.slice(0, 10);
    if (!rows.length) return { text: days === 1 ? "💬 Сегодня в беседе пока тихо." : "💬 За неделю в беседе пока тихо." };
    const n = await this.names(rows.map((r) => r.user_id));
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    const total = all.reduce((a, r) => a + r.msgs, 0), day = (t: number) => new Date(t).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long" });
    // Картинка с настоящими числами рисуется уже после ответа: текст ждать её не должен.
    const few = rows.length < 3 ? async () => (await this.store.openDays(peer, 6 - rows.length)).reverse().map((d) => ({ name: day(Date.parse(`${d.day}T09:00:00Z`)), n: d.msgs })) : null;
    const draw = async () => this.upload(peer, await stataCard({
      ...(few ? { days: await few() } : {}), // писали один или двое: свободные строки занимают последние дни
      chat: await this.titleOf(peer), when: days === 1 ? `Кто сколько написал сегодня, ${day(this.clock())}` : `Кто сколько написал с ${day(this.clock() - (days - 1) * 86_400_000)} по ${day(this.clock())}`,
      rows: rows.slice(0, 6).map((r) => ({ name: n.get(r.user_id) ?? "", n: r.msgs })), people: all.length, total,
    }));
    return {
      pic: draw,
      text: [
        `🔥 АКТИВНОСТЬ БЕСЕДЫ ${days === 1 ? "ЗА СЕГОДНЯ" : "ЗА НЕДЕЛЮ"}:`, "",
        ...rows.map((r, i) => `${medal(i)} [id${r.user_id}|${n.get(r.user_id)}] - ${fmt(r.msgs)} 💬`),
"", `👥 Писали ${days === 1 ? "сегодня" : "за неделю"}: ${fmt(all.length)}`, `💬 Всего сообщений: ${fmt(total)}`,
      ].join("\n"),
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
    return chatCommands("game");
  }

  helpMore(): View {
    return chatCommands("use");
  }

  helpMod(): View {
    return chatCommands("mod");
  }
}

export const CHAT_WORDS = new Set([
  "что тут", "рп", "реп", "репутация", "топ реп", "топ репутации", "топ актив", "актив", "топ активности", "стата", "моя стата", "статистика", "кто я", "я", "моя карточка", "дом беседы",
  "брак", "пожениться", "сделать предложение", "развод", "развестись", "браки",
  "кто", "шанс", "вероятность", "выбери", "ролл", "roll",
  "викторина", "пара дня", "герой дня", "рулетка",
  "анкета", "скрыть анкету", "показать анкету", "+о себе", "скрыть город", "скрыть пол и город", "показать пол и город", "знакомство", "роль", "роли", "снять роль", "создать роль", "новая роль", "добавить роль", "удалить роль", "переименовать роль", "все настройки", "мои команды", "закладка", "закладки", "+закладка", "мои закладки", "мои награды", "прощание", "автокик новичков", "карточка новичка", "правила", "приветствие", "антиссылки", "антимат", "антифлуд", "лимит варнов", "модеры", "команды беседы",
  "настройки", "анкета новичка", "причина удаления", "возраст", "возраст голосом", "возраст текстом", "возраст спрашивать", "возраст выкл", "автокик молчунов", "жалобы вкл", "жалобы выкл", "лестница", "журнал", "капча", "график", "график активности", "команды модерации",
  "ранг", "снять ранг",

  "модер", "снять модер", "размодер", "мут", "размут", "варн", "пред", "снять варн", "разварн", "варны", "кик", "бан", "разбан",
]);
