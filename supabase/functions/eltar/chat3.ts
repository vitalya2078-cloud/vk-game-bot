// Беседы, часть 3: то, что привыкли видеть в чат-менеджерах, но своими словами Летописца.
// Статистика за N дней, названия рангов, иммунитет, особые доступы, алиасы и отключение команд,
// запретные слова, игнор, случайные наказания, масскик, кик новичков и приглашённых, вышедшие, очистки,
// привязка событий в личку, «не оповещать», позвать, крестики-нолики, дни рождения, значки,
// погода, курс, праздники, айди, автозаметки и почта между беседами.

import { coderDay, easter, eventActive, fair, maslenitsa, mothersDay } from "./fest.ts";
import { rich } from "./rich.ts";
import { byName } from "./call.ts";
import { isChat } from "./peers.ts";
import { mskDay as mskDate } from "./progress.ts";
import { GameError, Rng } from "./engine.ts";
import { ChatExt, DbError, Store, Ttt } from "./store.ts";
import { btn, fmt, inline, VkApi, tag, daysN } from "./vk.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ACTION_NAME, CHAT_PEER, ChatModule, humanMinutes, parseDuration, publicLink } from "./chat.ts";
import { ACCESS, ACCESS_ALIAS, msk, norm, plain, rankName } from "./chat2.ts";

const EXT_TTL_MS = 60_000;
const MAX_ALIASES = 30;
const MAX_WORDS = 50;
const MAX_OFF = 40;
const MAX_LINKED = 5;
const MASS_MENTIONS = 25;
const CALL_ONE_MS = 60_000;
const AUTONOTE_MIN = 30;
/** Команды, которые нельзя отключить: иначе их не включить обратно. */
const NEVER_OFF = ["включить команду", "отключить команду", "отключенные команды", "команды", "команды беседы", "команды модерации", "доступ", "настройки"];
const CLEAR_KIND: Record<string, { k: string; what: string }> = {
  баны: { k: "bans", what: "баны" }, муты: { k: "mutes", what: "муты" }, варны: { k: "warns", what: "варны" },
  прозвища: { k: "nicks", what: "прозвища" }, значки: { k: "badge", what: "значки" }, иммунитеты: { k: "immune", what: "иммунитеты" },
  игнор: { k: "ignore_until", what: "игнор" }, доступы: { k: "perms", what: "особые доступы" }, ранги: { k: "ranks", what: "ранги" },
};

/** Праздники и памятные дни (ММ-ДД). Короткий список: государственные, профессиональные и весёлые. */
export const HOLIDAYS: Record<string, string[]> = {
  "01-01": ["Новый год"], "01-07": ["Рождество Христово"], "01-13": ["Старый Новый год (вечер)"], "01-25": ["Татьянин день, день студентов"],
  "02-08": ["День российской науки"], "02-14": ["День всех влюблённых"], "02-23": ["День защитника Отечества"],
  "03-01": ["День кошек в России"], "03-08": ["Международный женский день"], "03-14": ["День числа пи"], "03-20": ["День счастья"],
  "03-27": ["Всемирный день театра"], "04-01": ["День смеха"], "04-07": ["Всемирный день здоровья"], "04-12": ["День космонавтики"],
  "04-22": ["День Земли"], "05-01": ["Праздник Весны и Труда"], "05-04": ["День звёздных войн"], "05-09": ["День Победы"],
  "05-15": ["Международный день семьи"], "05-24": ["День славянской письменности и культуры"], "05-25": ["День гика", "День полотенца"],
  "06-01": ["День защиты детей"], "06-06": ["Пушкинский день, день русского языка"], "06-12": ["День России"],
  "06-27": ["День молодёжи"], "07-08": ["День семьи, любви и верности"], "07-17": ["Всемирный день эмодзи"], "07-30": ["День дружбы"],
  "08-08": ["Всемирный день кошек"], "08-12": ["День молодёжи (международный)"], "08-22": ["День флага России"],
  "09-01": ["День знаний"], "09-21": ["Международный день мира"],
  "09-27": ["День туризма"], "10-01": ["День пожилых людей", "День музыки"], "10-04": ["День животных"], "10-05": ["День учителя"],
  "10-31": ["Хэллоуин"], "11-04": ["День народного единства"], "11-13": ["День доброты"], "11-21": ["День приветствий"],
  "12-03": ["День неизвестного солдата"], "12-04": ["День информатики"],
  "12-09": ["День героев Отечества"], "12-12": ["День Конституции"], "12-31": ["Канун Нового года"],
};

const WMO: Record<number, string> = {
  0: "☀ ясно", 1: "🌤 почти ясно", 2: "⛅ переменная облачность", 3: "☁ пасмурно", 45: "🌫 туман", 48: "🌫 изморозь",
  51: "🌦 морось", 53: "🌦 морось", 55: "🌧 сильная морось", 61: "🌧 небольшой дождь", 63: "🌧 дождь", 65: "🌧 ливень",
  66: "🧊 ледяной дождь", 67: "🧊 ледяной дождь", 71: "🌨 небольшой снег", 73: "🌨 снег", 75: "❄ снегопад", 77: "🌨 снежная крупа",
  80: "🌦 ливни", 81: "🌧 ливни", 82: "⛈ сильные ливни", 85: "🌨 снегопад", 86: "❄ сильный снегопад", 95: "⛈ гроза", 96: "⛈ гроза с градом", 99: "⛈ гроза с градом",
};

/** Дата по Москве: ММ-ДД. */
function mskDay(t: number): string {
  const d = new Date(t + 3 * 3_600_000);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** «12.05» или «12.05.1999» → «05-12». */
export function parseBd(s: string): string | null {
  const m = s.match(/^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-]\d{2,4})?$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]) return null;
  return `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Полных лет по московскому дню. */
export function ageOf(bd: string, by: number, now: number): number {
  const d = new Date(now + 3 * 3_600_000).toISOString();
  return Number(d.slice(0, 4)) - by - (d.slice(5, 10) < bd ? 1 : 0);
}
/** «20.10, 26 лет» */
export function bdLine(bd: string, by: number | null | undefined, now: number): string {
  const n = by ? ageOf(bd, by, now) : 0;
  return `${bd.slice(3)}.${bd.slice(0, 2)}${n > 0 ? `, ${n} ${n % 10 === 1 && n % 100 !== 11 ? "год" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "года" : "лет"}` : ""}`;
}

/** Сколько дней от сегодняшнего ММ-ДД до ММ-ДД (0 - сегодня). */
export function daysUntil(today: string, md: string, year: number): number {
  const at = (y: number, s: string) => Date.UTC(y, Number(s.slice(0, 2)) - 1, Number(s.slice(3, 5)));
  const t = at(year, today);
  let x = at(year, md);
  if (x < t) x = at(year + 1, md);
  return Math.round((x - t) / 86_400_000);
}

/** Проверка слова: точное - целым словом, иначе - вхождение. */
export function wordHit(text: string, words: { w: string; x?: boolean }[]): string | null {
  if (!words.length || !text) return null;
  const t = norm(text);
  for (const it of words) {
    if (!it.w) continue;
    if (it.x) {
      const esc = it.w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "u").test(t)) return it.w;
    } else if (t.includes(it.w)) return it.w;
  }
  return null;
}

/** Все упомянутые [id…|…] и ссылки vk.com/id… */
function mentions(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\[id(\d+)\|/g)) out.add(Number(m[1]));
  for (const m of text.matchAll(/vk\.(?:com|ru)\/id(\d+)/g)) out.add(Number(m[1]));
  return [...out].filter((x) => x > 0);
}

const BOARD_MARK: Record<string, string> = { ".": "⬜", x: "❌", o: "⭕" };

export class ChatExtra {
  /** Для погоды и курса; в тестах подменяется. */
  fetchFn: (url: string) => Promise<Response> = (url) => fetch(url, { signal: AbortSignal.timeout(8000) });
  private cache = new Map<number, { ext: ChatExt; ts: number }>();
  private callTs = new Map<string, number>();
  private rates: { ts: number; text: string } | null = null;

  constructor(private c: ChatModule, private store: Store, private vk: VkApi, private rng: Rng) {}

  // ---------- настройки беседы (кеш) ----------

  remember(peer: number, ext: ChatExt | undefined): void {
    byName(peer, !!ext?.quiet || ext?.loose === false);
    if (ext) this.cache.set(peer, { ext, ts: Date.now() });
  }

  async ext(peer: number): Promise<ChatExt> {
    const hit = this.cache.get(peer);
    if (hit && Date.now() - hit.ts < EXT_TTL_MS) return hit.ext;
    let ext: ChatExt;
    try {
      ext = (await this.store.chat(peer)).ext ?? {};
    } catch (e) {
      if (hit) return hit.ext; // база не отвечает: прежние настройки лучше, чем никаких
      throw e;
    }
    this.remember(peer, ext);
    return ext;
  }

  async setExt(peer: number, patch: Record<string, unknown>): Promise<ChatExt> {
    const ext = await this.store.chatExt(peer, patch);
    this.remember(peer, ext);
    return ext;
  }

  /** Участник попросил не трогать его действиями 18+. */
  async no18(peer: number, user: number): Promise<boolean> {
    return !!(await this.store.chatMember(peer, user)).ext?.no18;
  }
  /** Человек просил его не трогать: никому, этому участнику или этим действием. */
  async barred(peer: number, from: number, to: number, what: string): Promise<boolean> {
    if (to <= 0 || to === from || !(await this.ext(peer)).nt) return false;
    const nt = (await this.store.chatMember(peer, to)).ext?.nt;
    return !!nt && (!!nt.all || !!nt.u?.includes(from) || !!nt.w?.includes(what));
  }
  async set18(peer: number, user: number, no: boolean): Promise<void> {
    await this.store.memberExt(peer, user, { no18: no || null });
  }

  /** Алиасы и отключённые команды. off - команда отключена, отвечать не нужно. */
  async prepare(peer: number, text: string): Promise<{ text: string; off?: string }> {
    if (!text) return { text };
    const ext = await this.ext(peer);
    let out = text;
    const low = norm(text);
    const aliases = ext.aliases ?? {};
    for (const [a, to] of Object.entries(aliases)) {
      if (low === a || low.startsWith(`${a} `)) {
        out = `${to}${text.trim().slice(a.length)}`;
        break;
      }
    }
    const off = ext.off ?? [];
    if (off.length) {
      const l2 = norm(this.c.cleanReason(out));
      if (!NEVER_OFF.some((n) => l2 === n || l2.startsWith(`${n} `))) {
        const hit = off.find((o) => l2 === o || l2.startsWith(`${o} `));
        if (hit) return { text: out, off: hit };
      }
    }
    return { text: out };
  }

  /** Отправить события модерации тем, кто «привязал» беседу. */
  async relay(peer: number, action: string, what: string, actor: number, target: number, detail: string): Promise<void> {
    const ext = await this.ext(peer);
    const to = (ext.linked ?? []).filter((x) => x !== actor && !ext.lq?.[x]?.includes(action));
    if (!to.length) return;
    const chat = await this.store.chat(peer);
    const n = await this.c.names([actor, target]);
    const title = ChatModule.safeTitle(chat.title);
    const text = [
      `🛡 Беседа «${title}»: ${what}`,
      ...(target ? [`👤 ${tag(n, target)}`] : []),
      `🖋 ${actor ? tag(n, actor) : "Летописец"}`,
      ...(detail ? [`📝 ${detail}`] : []),
    ].join("\n");
    for (const id of to) {
      await this.vk.call("messages.send", { peer_id: id, random_id: Math.floor(Math.random() * 2e9), message: text, ...rich(text), disable_mentions: 1, keyboard: JSON.stringify(inline([[btn.cb("🔕 Не присылать такое", { a: "lq", c: peer, k: action })]])) })
        .catch((e) => console.error("relay", e));
    }
  }

  /** Не слать человеку этот вид событий или слать снова. Само событие в беседе работает как прежде. */
  async hush(u: number, peer: number, action: string, off: boolean): Promise<View> {
    const ext = await this.ext(peer), title = ChatModule.safeTitle((await this.store.chat(peer)).title);
    if (!ext.linked?.includes(u)) return { text: `🔕 События беседы «${title}» и так не приходят вам в личку.` };
    const name = ACTION_NAME[action], was = (ext.lq?.[u] ?? []).filter((x) => x !== action);
    if (!name) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const mine = off ? [...was, action] : was, all = { ...ext.lq };
    if (mine.length) all[u] = mine;
    else delete all[u];
    await this.setExt(peer, { lq: Object.keys(all).length ? all : null });
    return {
      text: [off ? `🔕 Больше не присылаю в личку: ${name}` : `🔔 Снова присылаю в личку: ${name}`, `Беседа «${title}»`, "", "В самой беседе всё работает как раньше.", ...(mine.length ? ["", "Сейчас отключены:", ...mine.map((x) => ACTION_NAME[x] ?? x)] : [])].join("\n"),
      kb: inline([[btn.cb(off ? "🔔 Присылать снова" : "🔕 Не присылать такое", { a: "lq", c: peer, k: action, ...(off ? { v: 1 } : {}) })]]),
    };
  }

  // ---------- команды ----------

  /** null - не команда этой части. */
  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const inChat = isChat(m.peer_id);
    const clean = this.c.cleanReason(text);
    const lower = norm(clean);
    const words = lower.split(" ");
    const w0 = words[0] ?? "", w01 = words.slice(0, 2).join(" ");
    const raw = clean.split(/\s+/);
    const rest = (n: number) => raw.slice(n).join(" ").trim();
    const peer = m.peer_id, u = m.from_id;

    // --- везде ---
    const range = lower.match(/^(?:выбери|число|рандом) (?:от )?(-?\d{1,9})(?: до | )(-?\d{1,9})$/);
    if (range) {
      const a = Math.min(Number(range[1]), Number(range[2])), b = Math.max(Number(range[1]), Number(range[2]));
      return { text: `🎲 Летописец тянет число от ${fmt(a)} до ${fmt(b)}: ${fmt(a + Math.floor(this.rng() * (b - a + 1)))}` };
    }
    const dice = lower.match(/^(?:кубик|кубики)(?: (\d{1,2})?[dдк](\d{1,4}))?$/);
    if (dice) {
      const n = Math.max(1, Math.min(10, Number(dice[1] ?? 1) || 1)), f = Math.max(2, Math.min(1000, Number(dice[2] ?? 6) || 6));
      const r = Array.from({ length: n }, () => 1 + Math.floor(this.rng() * f));
      return { text: `🎲 ${n === 1 ? "Выпало" : `Кубиков ${n}`}${f === 6 ? "" : `, граней ${f}`}: ${r.join(" + ")}${n > 1 ? ` = ${r.reduce((x, y) => x + y, 0)}` : ""}` };
    }
    if (w0 === "погода") return this.weather(rest(1));
    if (/^(?:крипта|криптовалюта|курс (?:крипты|криптовалют|криптовалюты|биткоина|биткойна|btc|ton|eth))$/.test(lower)) return this.crypto();
    if (w0 === "курс" && words.length <= 2) return this.rate();
    if (w0 === "праздники" || w01 === "какой праздник" || w01 === "праздник сегодня") return this.holidays();
    if ((w0 === "айди" || w0 === "id" || w0 === "ид") && words.length <= 2) {
      const who = this.c.target(m, text) ?? u;
      const hero = who > 0 ? await this.store.getPlayer(who) : null;
      return { text: `🆔 ${who > 0 ? `[id${who}|${(await this.c.names([who], "nom", true)).get(who)}]` : "Сообщество"}: ${who > 0 ? `id${who}` : `club${-who}`}${hero ? `\n⚔ Номер героя: ${hero.num}` : ""}` };
    }
    if (!inChat) return null;

    const target = this.c.target(m, text);

    // --- публичная ссылка беседы для «топа бесед» (задаёт админ с правом «настройки») ---
    if (w01 === "ссылка для" && words[2] === "топа") {
      const arg = raw.slice(3).join(" ").trim();
      if (!arg) {
        const pl = (await this.ext(peer)).pl;
        return { text: pl ? `🔗 Ссылка беседы в «топе бесед»: ${pl}\nУбрать: «ссылка для топа удалить».` : "🔗 В «топе бесед» эта беседа без ссылки.\nДобавить (админ): «ссылка для топа вкл» - бот возьмёт ссылку-приглашение сам, или «ссылка для топа https://vk.me/join/…»", note: true };
      }
      await this.c.need(peer, u, "settings");
      // «вкл»: бот сам берёт ссылку-приглашение беседы (нужны его права админа) и ставит её в топ
      if (/^(?:вкл|включить|создать|сделать|авто|\+)$/i.test(arg)) {
        const link = await this.vk.call<{ link: string }>("messages.getInviteLink", { peer_id: peer, reset: 0 }).then((r) => String(r?.link ?? "")).catch(() => "");
        if (!publicLink(link)) throw new GameError("Не получилось взять ссылку-приглашение: боту нужны права администратора беседы. Можно вставить ссылку самому: «ссылка для топа https://vk.me/join/…».");
        await this.setExt(peer, { pl: link, plo: null, plx: null });
        this.c.log(peer, u, 0, "pl", link);
        return { text: `🔗 Готово: в «топе бесед» название этой беседы ведёт в неё, ниже «Перейти к беседе». Ссылку увидят все, кто смотрит топ.\nУбрать: «ссылка для топа удалить».` };
      }
      if (/^(?:удалить|убрать|выкл|выключить|нет|-)$/i.test(arg)) {
        // выключено админом: и сама ссылка уходит, и бот больше не поставит её по умолчанию
        await this.setExt(peer, { pl: null, plo: true });
        this.c.log(peer, u, 0, "pl", "удалена");
        return { text: "🔗 Ссылку выключил: в «топе бесед» название беседы будет обычным текстом, сам я её больше не поставлю. Включить: «ссылка для топа вкл»." };
      }
      if (!publicLink(arg)) throw new GameError("Подходит только ссылка ВК: https://vk.me/join/… или https://vk.com/… без лишних символов. Или «ссылка для топа вкл»: бот возьмёт ссылку сам.");
      await this.setExt(peer, { pl: arg, plo: null, plx: null });
      this.c.log(peer, u, 0, "pl", arg);
      return { text: "🔗 Готово: в «топе бесед» название этой беседы станет ссылкой, и под ней будет «Перейти к беседе». Ссылку увидят все, кто смотрит топ." };
    }

    // --- статистика за N дней ---
    const act = lower.match(/^(?:актив|топ актив|топ активности)(?: за)? (\d{1,3})(?: (?:дн|дней|дня|день|д)\.?)?$/);
    if (act) return this.topDays(peer, Math.max(1, Math.min(365, Number(act[1]))));
    const st = lower.match(/^(?:стата|статистика)(?: за)? (\d{1,3})(?: (?:дн|дней|дня|день|д)\.?)?$/);
    if (st) return this.userDays(peer, target ?? u, Math.max(1, Math.min(365, Number(st[1]))));

    // --- ранги: названия, иммунитет, особые доступы ---
    if (w01 === "назвать ранг") {
      const n = parseInt(words[2] ?? "", 10);
      const name = plain(rest(3), 24);
      if (!(n >= 0 && n <= 5) || !name) throw new GameError("Напишите: «назвать ранг 2 Страж ворот» (ранги 0-5).");
      await this.c.need(peer, u, "ranks");
      const cur = (await this.ext(peer)).rnames ?? {};
      const ext = await this.setExt(peer, { rnames: { ...cur, [n]: name } });
      this.c.log(peer, u, 0, "rname", `${n}: ${name}`);
      return { text: `🎖 Ранг ${n} теперь зовётся «${rankName(n, ext.rnames)}».` };
    }
    if (w01 === "названия рангов" && /^(сброс|сбросить|удалить)$/.test(words[2] ?? "")) {
      await this.c.need(peer, u, "ranks");
      await this.setExt(peer, { rnames: null });
      return { text: "🎖 Названия рангов снова обычные." };
    }
    if (w0 === "иммунитет" && words.length <= 2 + mentions(text).length) {
      if (!target) throw new GameError("Кому? Ответьте на сообщение: «иммунитет 3».");
      const me = await this.c.need(peer, u, "ranks");
      const n = Math.max(1, parseInt(words[1] ?? "", 10) || me.rank - 1 || 1);
      if (n > me.rank) throw new GameError(`Иммунитет можно дать не выше своего ранга (${me.rank}).`);
      await this.store.memberExt(peer, target, { immune: n });
      this.c.log(peer, u, target, "immune", `${n}`);
      return { text: `🛡 ${await this.c.link(target)} под защитой: наказать его может только ранг ${n + 1} и выше.` };
    }
    if (w01 === "снять иммунитет") {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять иммунитет».");
      await this.c.need(peer, u, "ranks");
      await this.store.memberExt(peer, target, { immune: null });
      this.c.log(peer, u, target, "unimmune");
      return { text: `🛡 С ${await this.c.link(target, "gen")} снят иммунитет.` };
    }
    if (w0 === "иммунитеты" && words.length === 1) return this.extListView(peer, "immune", "🛡 Иммунитет", (v) => `до ранга ${v}`);
    if ((w0 === "разрешить" || w0 === "запретить") && words[1] !== "слово" && words[1] !== "точное" && words.length >= 2) {
      const keyWords = words.slice(1).filter((x) => !x.startsWith("[id") && !x.startsWith("@"));
      const key = ACCESS_ALIAS[keyWords.join(" ")] ?? ACCESS_ALIAS[keyWords[0] ?? ""];
      if (!key) return null;
      if (!target) throw new GameError(`Кому? Ответьте на сообщение: «${w0} ${ACCESS[key].name}».`);
      const me = await this.c.need(peer, u, "ranks");
      const them = await this.c.perms(peer, target);
      if (them.rank >= me.rank) throw new GameError("Особые доступы - только тем, чей ранг ниже вашего.");
      const mem = await this.store.chatMember(peer, target);
      const allow = new Set(mem.ext?.allow ?? []), deny = new Set(mem.ext?.deny ?? []);
      if (w0 === "разрешить") {
        if (ACCESS[key].d > me.rank) throw new GameError("Нельзя разрешить то, что выше вашего ранга.");
        allow.add(key); deny.delete(key);
      } else { deny.add(key); allow.delete(key); }
      await this.store.memberExt(peer, target, { allow: allow.size ? [...allow] : null, deny: deny.size ? [...deny] : null });
      this.c.log(peer, u, target, w0 === "разрешить" ? "allow" : "deny", ACCESS[key].name);
      return {
        text: w0 === "разрешить"
          ? `🔓 ${await this.c.link(target, "dat")} теперь можно: ${ACCESS[key].what}.`
          : `🔒 ${await this.c.link(target, "dat")} теперь нельзя: ${ACCESS[key].what}.`,
      };
    }
    if (w0 === "доступы" && words.length <= 1 + mentions(text).length) {
      const who = target ?? u;
      const mem = await this.store.chatMember(peer, who);
      const a = mem.ext?.allow ?? [], d = mem.ext?.deny ?? [];
      if (!a.length && !d.length) return { text: `🔐 У ${await this.c.link(who, "gen")} нет особых доступов: всё по рангу.` };
      return {
        text: [`🔐 Особые доступы ${await this.c.link(who, "gen")}`, "",
          ...a.map((k) => `🔓 ${ACCESS[k]?.what ?? k}`), ...d.map((k) => `🔒 ${ACCESS[k]?.what ?? k}`)].join("\n"),
      };
    }
    if (w01 === "сбросить доступы") {
      if (!target) throw new GameError("Кому? Ответьте на сообщение: «сбросить доступы».");
      await this.c.need(peer, u, "ranks");
      await this.store.memberExt(peer, target, { allow: null, deny: null });
      return { text: `🔐 У ${await this.c.link(target, "gen")} снова всё по рангу.` };
    }

    // --- управление командами: отключение и алиасы ---
    if (w01 === "отключить команду" || w01 === "включить команду") {
      const cmd = norm(rest(2)).replace(/^[\/!]/, "");
      if (!cmd || cmd.length > 40) throw new GameError(`Напишите: «${w01} рулетка».`);
      await this.c.need(peer, u, "settings");
      if (NEVER_OFF.some((n) => cmd === n || n.startsWith(cmd))) throw new GameError("Эту команду отключить нельзя.");
      const off = new Set((await this.ext(peer)).off ?? []);
      if (w0 === "отключить") {
        if (off.size >= MAX_OFF) throw new GameError(`Отключить можно до ${MAX_OFF} команд.`);
        off.add(cmd);
      } else if (!off.delete(cmd)) throw new GameError("Эта команда и так включена. Список: «отключенные команды».");
      await this.setExt(peer, { off: off.size ? [...off] : null });
      this.c.log(peer, u, 0, w0 === "отключить" ? "cmdoff" : "cmdon", cmd);
      return { text: w0 === "отключить" ? `🚫 Команда «${cmd}» отключена, отвечать на неё не буду.` : `✅ Команда «${cmd}» снова работает.` };
    }
    if (w01 === "отключенные команды" || w01 === "отключённые команды") {
      const off = (await this.ext(peer)).off ?? [];
      return { text: off.length ? ["🚫 Отключённые команды", "", ...off.map((x) => `• ${x}`), "", "Включить: «включить команду рулетка»."].join("\n") : "🚫 Все команды включены." };
    }
    if (w0 === "алиас" || w0 === "+алиас") {
      const [a, b] = rest(1).split("=").map((s) => norm(s).replace(/^[\/!]/, ""));
      if (!a || !b || a.length > 30 || b.length > 100 || /[\[\]]/.test(a + b)) throw new GameError("Напишите: «алиас ку = кто я». Слева - новое слово, справа - команда.");
      await this.c.need(peer, u, "settings");
      const al = { ...((await this.ext(peer)).aliases ?? {}) };
      if (!al[a] && Object.keys(al).length >= MAX_ALIASES) throw new GameError(`Алиасов может быть до ${MAX_ALIASES}.`);
      al[a] = b;
      await this.setExt(peer, { aliases: al });
      return { text: `🔀 Теперь «${a}» работает как «${b}».` };
    }
    if (w0 === "-алиас" || w01 === "удалить алиас") {
      const a = norm(rest(w0 === "-алиас" ? 1 : 2));
      await this.c.need(peer, u, "settings");
      const al = { ...((await this.ext(peer)).aliases ?? {}) };
      if (!al[a]) throw new GameError("Такого алиаса нет. Список: «алиасы».");
      delete al[a];
      await this.setExt(peer, { aliases: Object.keys(al).length ? al : null });
      return { text: `🔀 Алиас «${a}» удалён.` };
    }
    if (w0 === "алиасы" && words.length === 1) {
      const al = Object.entries((await this.ext(peer)).aliases ?? {});
      return { text: al.length ? ["🔀 Алиасы беседы", "", ...al.map(([a, b]) => `• ${a} → ${b}`), "", "Добавить: «алиас ку = кто я», убрать: «-алиас ку»."].join("\n") : "🔀 Алиасов нет. Добавить: «алиас ку = кто я»." };
    }

    // --- запретные слова ---
    if (w01 === "запретить слово" || (w01 === "запретить точное" && words[2] === "слово") || w01 === "разрешить слово") {
      const exact = words[1] === "точное";
      const w = norm(rest(exact ? 3 : 2));
      if (!w || w.length > 40) throw new GameError("Напишите: «запретить слово реклама» или «запретить точное слово кот».");
      const me = await this.c.need(peer, u, "settings");
      const list = ((await this.ext(peer)).words ?? []).filter((x) => x.w !== w);
      if (w0 === "запретить") {
        if (list.length >= MAX_WORDS) throw new GameError(`Запретных слов может быть до ${MAX_WORDS}.`);
        list.push(exact ? { w, x: true } : { w });
      }
      await this.setExt(peer, { words: list.length ? list : null });
      this.c.log(peer, u, 0, w0 === "запретить" ? "wordban" : "wordok", w);
      return {
        text: w0 === "запретить"
          ? `🚫 «${w}» под запретом${exact ? " (целым словом)" : ""}: такие сообщения участников буду удалять.${me.botAdmin ? "" : "\n⚠ Дайте мне права администратора, иначе не смогу удалять."}`
          : `✅ «${w}» снова можно писать.`,
      };
    }
    if (w0 === "запреты" || w01 === "запретные слова") {
      await this.c.need(peer, u, "settings");
      const list = (await this.ext(peer)).words ?? [];
      return { text: list.length ? ["🚫 Запретные слова", "", ...list.map((x) => `• ${x.w}${x.x ? " (целым словом)" : ""}`), "", "Снять: «разрешить слово …»."].join("\n") : "🚫 Запретных слов нет. Добавить: «запретить слово реклама»." };
    }

    // --- игнор: бот не слушает участника ---
    if (w0 === "игнор" && words.length <= 3 + mentions(text).length) {
      if (!target) throw new GameError("Кого? Ответьте на сообщение: «игнор 1д» или «игнор» (навсегда).");
      const me = await this.c.need(peer, u, "ban");
      await this.guardTarget(peer, u, target, me.rank);
      const d = this.durArg(words.slice(1).filter((x) => !x.startsWith("[id")));
      const until = new Date(Date.now() + (d ?? 3650 * 1440) * 60_000).toISOString();
      await this.store.memberExt(peer, target, { ignore_until: until });
      this.c.log(peer, u, target, "ignore", d ? humanMinutes(d) : "навсегда");
      return { text: `🙈 Не слушаю ${await this.c.link(target, "acc")} ${d ? `${humanMinutes(d)}` : "до отмены"}: его команды пропускаю.` };
    }
    if (w01 === "снять игнор") {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять игнор».");
      await this.c.need(peer, u, "ban");
      await this.store.memberExt(peer, target, { ignore_until: null });
      this.c.log(peer, u, target, "unignore");
      return { text: `🙉 ${await this.c.link(target)} снова может давать команды.` };
    }
    if (w0 === "игнорлист" && words.length === 1) {
      await this.c.need(peer, u, "log");
      return this.extListView(peer, "ignore_until", "🙈 Кого не слушаю", (v) => (Date.parse(v) - Date.now() > 3000 * 86_400_000 ? "до отмены" : `до ${msk(v)}`),
        (v) => Date.parse(v) > Date.now());
    }

    // --- случайные наказания ---
    if ((w0 === "мут" || w0 === "кик" || w0 === "варн") && words[1] === "рандом") return this.randomPunish(peer, u, w0, words.slice(2));

    // --- массовые исключения ---
    if (w0 === "масскик") return this.massKick(peer, u, text);
    if (w01 === "кик новых" || w01 === "кик новичков") {
      const d = this.durArg(words.slice(2)) ?? 60;
      if (d > 30 * 1440) throw new GameError("Не дальше 30 дней: «кик новых 1ч».");
      return this.c.tools.massKickAsk(peer, u, "new", d);
    }
    if (w01 === "кик приглашенных" || w01 === "кик приглашённых") {
      if (!target) throw new GameError("Чьих? Ответьте на сообщение пригласившего: «кик приглашённых».");
      return this.c.tools.massKickAsk(peer, u, "inv", target);
    }
    if (w0 === "вышедшие" && words.length === 1) {
      await this.c.need(peer, u, "log");
      return this.extListView(peer, "left_at", "🚪 Вышли сами", (v) => msk(v));
    }

    // --- очистки ---
    if (w0 === "очистить" && CLEAR_KIND[words[1] ?? ""] && words.length === 2) {
      const me = await this.c.need(peer, u, "amnesty");
      const k = CLEAR_KIND[words[1]];
      const n = await this.store.chatClear(peer, k.k, me.rank);
      this.c.calls.forget(peer);
      this.c.log(peer, u, 0, "clear", `${k.what}: ${n}`);
      return { text: `🧽 Убрал ${k.what}: ${n}.${k.k === "nicks" || k.k === "ranks" ? " Ранги не ниже вашего не тронуты." : ""}` };
    }

    // --- оповещения ---
    if (w0 === "привязать" || w0 === "отвязать") {
      if (words.length > 1) return null;
      const me = await this.c.perms(peer, u);
      if (me.rank < 3) throw new GameError("Привязать беседу может ранг 3 и выше.");
      const linked = new Set((await this.ext(peer)).linked ?? []);
      if (w0 === "привязать") {
        if (!linked.has(u) && linked.size >= MAX_LINKED) throw new GameError(`К беседе можно привязать до ${MAX_LINKED} человек.`);
        linked.add(u);
      } else linked.delete(u);
      await this.setExt(peer, { linked: linked.size ? [...linked] : null });
      return {
        text: w0 === "привязать"
          ? "🔔 Готово: мут, бан, кик, варны и другие события модерации буду присылать вам в личные сообщения сообщества.\nЧтобы письма доходили, напишите сообществу хоть раз. Отменить: «отвязать»."
          : "🔕 Беседа отвязана: события в личку больше не шлю.",
        kb: w0 === "привязать" ? inline([[await this.c.dmLink()]]) : undefined,
      };
    }
    if (w01 === "не оповещать" || (w0 === "оповещать" && words.length === 1)) {
      const quiet = w0 === "не";
      await this.store.memberExt(peer, u, { quiet: quiet ? true : null });
      return { text: quiet ? "🔕 Созывы и «позвать» больше не будут вас тревожить уведомлением." : "🔔 Снова получаете уведомления о созывах." };
    }
    if (w0 === "позвать" && !(words[1] === "всех")) {
      if (!target || target < 0) throw new GameError("Кого? Ответьте на сообщение или упомяните: «позвать @ник текст».");
      if (target === u) throw new GameError("Себя звать не нужно 🙂");
      const k = `${peer}:${u}`;
      if (Date.now() - (this.callTs.get(k) ?? 0) < CALL_ONE_MS) throw new GameError("Звать можно раз в минуту.");
      this.callTs.set(k, Date.now());
      const quiet = !!(await this.store.chatMember(peer, target)).ext?.quiet;
      const what = plain(rest(1).replace(/^@\S+\s*/, ""), 300);
      await this.c.say(peer, `📣 ${await this.c.link(target)}, вас зовёт ${await this.c.link(u)}${what ? `:\n${what}` : "!"}`, !quiet);
      return { text: "" };
    }

    // --- крестики-нолики ---
    if (w0 === "крестики" || w0 === "крестики-нолики" || w0 === "кн") {
      if (!target || target < 0) throw new GameError("С кем играем? Ответьте на сообщение соперника: «крестики».");
      if (target === u) throw new GameError("Сам с собой - это пасьянс, а не крестики 🙂");
      try {
        const g = await this.store.ttt("new", peer, 0, u, target);
        return this.tttView(g);
      } catch (e) {
        if (e instanceof DbError && e.code === "BUSY") throw new GameError("Кто-то из вас уже в партии. Доиграйте или сдайтесь.");
        throw e;
      }
    }

    // --- дни рождения и значки ---
    if (w01 === "мой др" || w01 === "мой день" || (w0 === "др" && words.length === 2 && parseBd(words[1]))) {
      const v = w0 === "др" ? words[1] : words[w01 === "мой день" ? 3 : 2] ?? "";
      if (/^(удалить|сброс|-)$/.test(v)) {
        await this.store.memberExt(peer, u, { bd: null, by: null });
        return { text: "🎂 День рождения убран." };
      }
      const bd = parseBd(v);
      if (!bd) throw new GameError("Напишите дату: «мой др 12.05».");
      const y = Number(v.match(/[.\/-](\d{4})$/)?.[1]), by = y >= 1920 && ageOf(bd, y, this.c.clock()) >= 5 ? y : null;
      await this.store.memberExt(peer, u, { bd, by });
      return { text: `🎂 Записал: ${bdLine(bd, by, this.c.clock())}. Список: «дни рождения».${by ? "\nНе хотите показывать возраст? Напишите дату без года." : ""}` };
    }
    if (w01 === "дни рождения" || (w0 === "др" && words.length === 1) || w01 === "дни рожденья") return this.birthdays(peer);
    if ((w0 === "значок" && words.length >= 2) || /^мне значок \S/.test(lower)) {
      const mine = w0 === "мне", target = mine ? u : this.c.target(m, text);
      if (mine) raw.shift();
      if (!target) throw new GameError("Кому? Ответьте на сообщение: «значок 🐉».");
      await this.c.need(peer, u, "award");
      const b = plain(raw.slice(1).filter((x) => !x.startsWith("@")).join(" "), 8);
      if (!b) throw new GameError("Напишите значок: «значок 🐉» (до 8 знаков).");
      await this.store.memberExt(peer, target, { badge: b });
      return { text: `${b} ${await this.c.link(target)} получает значок.` };
    }
    if (w01 === "снять значок") {
      if (!target) throw new GameError("С кого? Ответьте на сообщение: «снять значок».");
      await this.c.need(peer, u, "award");
      await this.store.memberExt(peer, target, { badge: null });
      return { text: `🏷 Значок снят с ${await this.c.link(target, "gen")}.` };
    }
    if (w0 === "значки" && words.length === 1) return this.extListView(peer, "badge", "🏷 Значки беседы", (v) => String(v));

    // --- случайный участник в сети ---
    if (w01 === "выбери онлайн" || w01 === "кто онлайн?") {
      const list = await this.c.tools.members(peer).catch(() => null);
      if (!list) throw new GameError("Чтобы видеть, кто в беседе, мне нужны права администратора.");
      const on = list.filter((x) => x.id > 0 && x.online);
      if (!on.length) return { text: "🟢 Сейчас в сети никого." };
      const x = on[Math.floor(this.rng() * on.length)];
      return { text: `🎯 Летописец указывает на того, кто в сети: [id${x.id}|${x.name.replace(/[\[\]|]/g, "")}]` };
    }

    // --- автозаметки ---
    if (w0 === "автозаметка") {
      const name = (words[1] ?? "").replace(/^#/, "");
      const v = words[2] ?? "";
      if (!name || !v) throw new GameError("Напишите: «автозаметка правила 180» (каждые 180 мин) или «автозаметка правила выкл».");
      await this.c.need(peer, u, "notes");
      const every = /^(выкл|стоп|0)$/.test(v) ? 0 : this.durArg(words.slice(2)) ?? NaN;
      if (Number.isNaN(every) || (every > 0 && (every < AUTONOTE_MIN || every > 7 * 1440))) {
        throw new GameError(`Интервал от ${AUTONOTE_MIN} минут до 7 дней: «автозаметка ${name} 3ч».`);
      }
      try {
        await this.store.autonote(peer, name, every);
      } catch (e) {
        if (e instanceof DbError && e.code === "NOT_FOUND") throw new GameError(`Заметки #${name} нет. Сначала: «+заметка ${name} текст».`);
        if (e instanceof DbError && e.code === "LIMIT") throw new GameError("Автозаметок в беседе может быть до 5.");
        throw e;
      }
      return { text: every ? `🔁 Заметка #${name} будет приходить в беседу каждые ${humanMinutes(every)}.` : `🔁 Автоповтор #${name} выключен.` };
    }

    // --- почта между беседами ---
    if (w0 === "почта") return this.mail(peer, u, words.slice(1));

    return null;
  }

  /** «1ч», «30 м», «2д» из слов. */
  private durArg(args: string[]): number | null {
    const two = args.length > 1 && /^\d+$/.test(args[0]) ? parseDuration(`${args[0]}${args[1]}`) : null;
    return two ?? parseDuration(args[0]);
  }

  /** Можно ли трогать участника: не админ ВК, ранг и иммунитет ниже. */
  private async guardTarget(peer: number, u: number, target: number, power: number): Promise<void> {
    if (target === u) throw new GameError("На себя - нельзя 🙂");
    if (target < 0) throw new GameError("Это сообщество, а не участник.");
    const them = await this.c.perms(peer, target);
    if (them.vkAdmin) throw new GameError("Это администратор беседы - его не трогаем.");
    if (Math.max(them.rank, them.immune) >= power) throw new GameError(`${await this.c.link(target)} под защитой ранга или иммунитета.`);
  }

  // ---------- статистика ----------

  private async topDays(peer: number, days: number): Promise<View> {
    const rows = await this.store.chatTopPeriod(peer, days, 10);
    if (!rows.length) return { text: `💬 За ${daysN(days)} в беседе тихо.` };
    const n = await this.c.names(rows.map((r) => r.user_id));
    const medal = (i: number) => ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`;
    return { text: [`💬 Самые активные за ${daysN(days)}`, "", ...rows.map((r, i) => `${medal(i)} [id${r.user_id}|${n.get(r.user_id)}] - ${fmt(r.msgs)} 💬`)].join("\n") };
  }

  private async userDays(peer: number, who: number, days: number): Promise<View> {
    const r = await this.store.userDays(peer, who, days);
    const share = r.total ? Math.round((r.msgs / r.total) * 1000) / 10 : 0;
    return {
      text: [
        `📇 ${await this.c.link(who)} за ${daysN(days)}`,
        `💬 Сообщений: ${fmt(r.msgs)}${r.msgs ? ` (#${r.place} в беседе)` : ""}`,
        `📅 Дней с сообщениями: ${r.days} из ${days}`,
        `📊 Доля в беседе: ${share}%`,
      ].join("\n"),
    };
  }

  private async extListView(peer: number, key: string, head: string, show: (v: any) => string, keep: (v: any) => boolean = () => true): Promise<View> {
    const rows = (await this.store.extList(peer, key, 50)).filter((r) => keep(r.v));
    if (!rows.length) return { text: `${head}: никого.` };
    const n = await this.c.names(rows.map((r) => r.user_id));
    return { text: [head, "", ...rows.slice(0, 30).map((r, i) => `${i + 1}. [id${r.user_id}|${n.get(r.user_id)}] - ${show(r.v)}`)].join("\n") };
  }

  // ---------- наказания ----------

  private async randomPunish(peer: number, u: number, what: string, args: string[]): Promise<View> {
    const key = what === "мут" ? "mute" : what === "кик" ? "kick" : "warn";
    const me = await this.c.need(peer, u, key);
    if (key === "kick" && !me.botAdmin) throw new GameError("Чтобы исключать, мне нужны права администратора беседы.");
    let pick = 0;
    // в маленькой беседе жребий часто падает на одних и тех же: повторы не в счёт
    const seen = new Set([u]);
    for (let i = 0; i < 30 && seen.size < 9 && !pick; i++) {
      const id = await this.store.randomMember(peer);
      if (!id) break;
      if (seen.has(id)) continue;
      seen.add(id);
      const them = await this.c.perms(peer, id);
      if (!them.vkAdmin && Math.max(them.rank, them.immune) < me.rank) pick = id;
    }
    if (!pick) return { text: "🎲 Жребий никого не нашёл: все под защитой или в беседе тихо." };
    const who = await this.c.link(pick);
    if (key === "mute") {
      const min = Math.min(60, this.durArg(args) ?? 5);
      await this.store.mute(peer, pick, min);
      this.c.log(peer, u, pick, "mute", `рандом ${humanMinutes(min)}`);
      return { text: `🎲 Жребий брошен... 🔇 ${who} молчит ${humanMinutes(min)}.` };
    }
    if (key === "warn") {
      const r = await this.store.warn(peer, pick, 1, u, "жребий");
      this.c.log(peer, u, pick, r.kick ? "warnkick" : "warn", "рандом");
      if (r.kick) await this.c.kick(peer, pick).catch(() => {});
      return { text: `🎲 Жребий брошен... ⚠ ${who}: варн ${r.warns}/${r.limit}${r.kick ? ", исключён." : "."}` };
    }
    await this.c.kick(peer, pick).catch(() => {
      throw new GameError("ВК не дал исключить.");
    });
    this.c.log(peer, u, pick, "kick", "рандом");
    return { text: `🎲 Жребий брошен... 👢 ${who} покидает беседу.` };
  }

  private async massKick(peer: number, u: number, text: string): Promise<View> {
    const me = await this.c.need(peer, u, "masskick");
    if (!me.botAdmin) throw new GameError("Исключать я смогу, когда стану администратором беседы.");
    const ids = mentions(text).filter((x) => x !== u).slice(0, MASS_MENTIONS);
    if (!ids.length) throw new GameError(`Упомяните до ${MASS_MENTIONS} человек: «масскик @один @два».`);
    let ok = 0;
    const skip: number[] = [];
    for (const id of ids) {
      const them = await this.c.perms(peer, id);
      if (them.vkAdmin || Math.max(them.rank, them.immune) >= me.rank) { skip.push(id); continue; }
      if (await this.c.kick(peer, id).then(() => true).catch(() => false)) ok++;
    }
    const why = plain(text.replace(/^\s*\S+/, "").replace(/\[(?:id|club)\d+\|[^\]]*\]|[@*][\w.]+(?:\s*\([^)]*\))?|(?:https?:\/\/)?vk\.(?:com|ru)\/\S+|https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim(), 200);
    this.c.log(peer, u, 0, "masskick", `по списку: ${ok}${why ? `, ${why}` : ""}`);
    return { text: `👢 Исключено: ${ok} из ${ids.length}.\n📝 Причина: ${why || "решение админа"}${skip.length ? `\n🛡 Под защитой: ${skip.length}.` : ""}` };
  }

  // ---------- крестики-нолики ----------

  async tttView(g: Ttt, note = ""): Promise<View> {
    const n = await this.c.names([g.x, g.o]);
    const X = `[id${g.x}|${n.get(g.x)}]`, O = `[id${g.o}|${n.get(g.o)}]`;
    const head = `❌⭕ Крестики-нолики\n❌ ${X}  против  ⭕ ${O}`;
    if (g.status === "wait") {
      return {
        text: `${head}\n\n${O}, вас вызывают на партию. Играем?`,
        kb: inline([[btn.cb("✅ Играть", { a: "tA", i: g.id }, "positive"), btn.cb("❌ Отказ", { a: "tQ", i: g.id }, "negative")]]),
      };
    }
    const cells = [...g.board];
    if (g.status === "done") {
      const grid = [0, 3, 6].map((r) => cells.slice(r, r + 3).map((ch) => BOARD_MARK[ch]).join("")).join("\n");
      const end = g.winner ? `🏆 Победа: ${g.winner === g.x ? X : O}!` : cells.includes(".") ? "Партия отменена." : "🤝 Ничья!";
      return { text: `${head}\n\n${grid}\n\n${note ? `${note}\n` : ""}${end}`, kb: inline([]) };
    }
    const rows = [0, 3, 6].map((r) => cells.slice(r, r + 3).map((ch, i) => btn.cb(BOARD_MARK[ch], { a: "tM", i: g.id, c: r + i + 1 }, ch === "." ? "secondary" : ch === "x" ? "negative" : "primary")));
    return {
      text: `${head}\n\nХодит: ${g.turn === g.x ? `❌ ${X}` : `⭕ ${O}`}`,
      kb: inline([...rows, [btn.cb("🏳 Сдаться", { a: "tQ", i: g.id })]]),
    };
  }

  async tttAction(u: number, peer: number, op: "accept" | "move" | "quit", id: number, cell = 0): Promise<View> {
    const snack: Record<string, string> = {
      NOT_YOU: "Это не ваша партия", NOT_TURN: "Сейчас ход соперника", BUSY_CELL: "Клетка занята", DONE: "Партия окончена",
      WAIT: "Соперник ещё не принял вызов", STARTED: "Партия уже идёт", NOT_FOUND: "Партия не найдена",
    };
    try {
      const g = await this.store.ttt(op, peer, id, u, 0, cell);
      const note = op === "quit" && g.winner ? `🏳 ${await this.c.link(u)} сдаётся.` : op === "quit" ? `❌ ${await this.c.link(u)} отказывается.` : "";
      return { ...(await this.tttView(g, note)), snack: op === "move" ? "Ход сделан" : undefined };
    } catch (e) {
      if (e instanceof DbError && snack[e.code]) return { text: "", snack: snack[e.code] };
      throw e;
    }
  }

  // ---------- дни рождения ----------

  private async birthdays(peer: number): Promise<View> {
    const rows = await this.store.extList(peer, "bd", 500);
    if (!rows.length) return { text: "🎂 Никто не записал день рождения. Записать: «мой др 12.05»." };
    const now = Date.now();
    const today = mskDay(now);
    const year = new Date(now + 3 * 3_600_000).getUTCFullYear();
    const list = rows.map((r) => ({ ...r, d: daysUntil(today, String(r.v), year) })).sort((a, b) => a.d - b.d).slice(0, 15);
    const n = await this.c.names(list.map((r) => r.user_id));
    return {
      text: ["🎂 Ближайшие дни рождения", "", ...list.map((r) => {
        const v = String(r.v);
        return `${r.d === 0 ? "🎉" : "•"} [id${r.user_id}|${n.get(r.user_id)}] - ${v.slice(3)}.${v.slice(0, 2)}${r.d === 0 ? " - сегодня!" : r.d === 1 ? " - завтра" : `, через ${daysN(r.d)}`}`;
      }), "", "Записать свой: «мой др 12.05»."].join("\n"),
    };
  }

  // ---------- погода, курс, праздники ----------

  private async getJson(url: string): Promise<any> {
    const r = await this.fetchFn(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  }

  private async weather(said: string): Promise<View> {
    // «Казань завтра», «Казань на 3 дня», «завтра Казань»: срок отдельно, город отдельно
    const WHEN = /(?:^|\s)(?:на )?(послезавтра|завтра|сегодня|недел[юя]|(\d{1,2}) (?:дня|дней|день|сут[а-я]+))(?=\s|$)/i, w = said.match(WHEN);
    const q = plain(said.replace(WHEN, " ").replace(/^\s*(?:в|во) /i, ""), 60), k = (w?.[1] ?? "").toLowerCase();
    const from = /^завтра/.test(k) ? 1 : /^после/.test(k) ? 2 : 0, n = from ? 1 : /^нед/.test(k) ? 7 : w?.[2] ? Math.max(1, Math.min(7, Number(w[2]))) : 0;
    if (!q) throw new GameError("Напишите город: «погода Казань», «погода Казань завтра» или «погода Казань на 3 дня».");
    try {
      const g = await this.getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=ru&name=${encodeURIComponent(q)}`);
      const p = g?.results?.[0];
      if (!p) return { text: `🌍 Не нашёл город «${q}».` };
      const f = await this.getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,wind_speed_10m_max&forecast_days=${Math.max(2, from + n)}&timezone=auto&wind_speed_unit=ms`);
      const c = f?.current ?? {};
      const t = (x: number) => `${Math.round(x) > 0 ? "+" : ""}${Math.round(x) || 0}°`;
      if (n) {
        const d = f?.daily ?? {}, days = (d.time ?? []).slice(from, from + n) as string[];
        if (!days.length) throw new Error("нет прогноза");
        const name = (s: string, i: number) => `${["Сегодня", "Завтра", "Послезавтра"][i] ?? ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(s).getUTCDay()]}, ${s.slice(8, 10)}.${s.slice(5, 7)}`;
        return {
          text: [`🌍 Прогноз: ${p.name}${p.country ? `, ${p.country}` : ""}`, ...days.flatMap((s, j) => {
            const i = from + j, rain = d.precipitation_probability_max?.[i], wind = d.wind_speed_10m_max?.[i];
            return ["", `📅 ${name(s, i)}`, `${WMO[Number(d.weather_code?.[i])] ?? "🌡"}, от ${t(d.temperature_2m_min[i])} до ${t(d.temperature_2m_max[i])}`,
              ...(n <= 3 ? [[rain != null ? `☔ осадки ${Math.round(rain)}%` : "", wind != null ? `💨 ветер до ${Math.round(wind)} м/с` : ""].filter(Boolean).join(", ")].filter(Boolean) : [])];
          })].join("\n"),
        };
      }
      return {
        text: [
          `🌍 Погода: ${p.name}${p.country ? `, ${p.country}` : ""}`,
          "",
          `${WMO[Number(c.weather_code)] ?? "🌡"}`,
          `🌡 Сейчас ${t(Number(c.temperature_2m))}, ощущается как ${t(Number(c.apparent_temperature))}`,
          ...(f?.daily?.temperature_2m_min ? [`📈 Днём от ${t(f.daily.temperature_2m_min[0])} до ${t(f.daily.temperature_2m_max[0])}`] : []),
          ...(f?.daily?.temperature_2m_min?.[1] != null ? [`📅 Завтра от ${t(f.daily.temperature_2m_min[1])} до ${t(f.daily.temperature_2m_max[1])}`] : []),
          `💨 Ветер ${Math.round(Number(c.wind_speed_10m) * 10) / 10} м/с, 💧 влажность ${Math.round(Number(c.relative_humidity_2m))}%`,
        ].join("\n"),
      };
    } catch (e) {
      console.error("weather", e);
      return { text: "🌍 Метеослужба сейчас не отвечает. Попробуйте позже." };
    }
  }

  private coins: { ts: number; text: string } | null = null;
  private async crypto(): Promise<View> {
    if (this.coins && Date.now() - this.coins.ts < 10 * 60_000) return { text: this.coins.text };
    try {
      const d = await this.getJson("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,the-open-network,solana,tether&vs_currencies=rub,usd&include_24hr_change=true");
      const lines = [["bitcoin", "🟠 Биткоин"], ["ethereum", "🔷 Эфир"], ["the-open-network", "💎 TON"], ["solana", "🟣 Solana"], ["tether", "💵 USDT"]].flatMap(([k, name]) => {
        const v = d?.[k], ch = Number(v?.usd_24h_change ?? 0), num = (n: number) => (n >= 1000 ? fmt(Math.round(n)) : n.toFixed(2));
        return v?.usd ? [name, `      ${num(Number(v.usd))} $, ${num(Number(v.rub))} ₽  ${ch >= 0 ? "▲" : "▼"} ${Math.abs(ch).toFixed(1)}%`] : [];
      });
      if (!lines.length) throw new Error("пусто");
      const text = ["🪙 Курс криптовалют", "Стрелка показывает, что было за сутки.", "", ...lines, "", "По данным CoinGecko. Это справка, а не совет покупать."].join("\n");
      this.coins = { ts: Date.now(), text };
      return { text };
    } catch (e) {
      console.error("crypto", e);
      return { text: "🪙 Курсы криптовалют сейчас не загрузились. Попробуйте чуть позже." };
    }
  }
  private val: { ts: number; date: string; v: Record<string, number> } | null = null;
  /** Рублей за единицу каждой валюты по ЦБ. null - не загрузилось. */
  async valutes(): Promise<{ ts: number; date: string; v: Record<string, number> } | null> {
    if (this.val && Date.now() - this.val.ts < 30 * 60_000) return this.val;
    try {
      const d = await this.getJson("https://www.cbr-xml-daily.ru/daily_json.js"), v: Record<string, number> = {};
      for (const [k, x] of Object.entries((d?.Valute ?? {}) as Record<string, { Nominal: number; Value: number }>)) v[k] = Number(x.Value) / (Number(x.Nominal) || 1);
      if (!Object.keys(v).length) throw new Error("пусто");
      return this.val = { ts: Date.now(), v, date: d?.Date ? new Date(d.Date).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }) : "" };
    } catch (e) {
      console.error("valutes", e);
      return null;
    }
  }
  private async rate(): Promise<View> {
    if (this.rates && Date.now() - this.rates.ts < 30 * 60_000) return { text: this.rates.text };
    try {
      const d = await this.getJson("https://www.cbr-xml-daily.ru/daily_json.js");
      const line = (code: string, emoji: string, name: string) => {
        const v = d?.Valute?.[code];
        if (!v) return null;
        const per = Number(v.Nominal) || 1;
        const val = Number(v.Value) / per, prev = Number(v.Previous) / per;
        const diff = val - prev;
        return `${emoji} ${name}: ${val.toFixed(2)} ₽ ${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff).toFixed(2)}`;
      };
      const lines = [line("USD", "💵", "Доллар"), line("EUR", "💶", "Евро"), line("CNY", "💴", "Юань"), line("KZT", "🇰🇿", "Тенге"), line("BYN", "🇧🇾", "Белорусский рубль")].filter(Boolean);
      if (!lines.length) throw new Error("пусто");
      const date = d?.Date ? new Date(d.Date).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" }) : "";
      const text = ["💱 Курс ЦБ РФ" + (date ? ` на ${date}` : ""), "", ...lines].join("\n");
      this.rates = { ts: Date.now(), text };
      return { text };
    } catch (e) {
      console.error("rate", e);
      return { text: "💱 Курсы сейчас не загрузились. Попробуйте позже." };
    }
  }

  private holidays(): View {
    const now = Date.now();
    const today = mskDay(now);
    const year = new Date(now + 3 * 3_600_000).getUTCFullYear();
    // подвижные праздники: у каждого года свои даты
    const all: Record<string, string[]> = { ...HOLIDAYS }, add = (d: string, n: string) => { const k = d.slice(5); all[k] = [...(all[k] ?? []), n]; };
    for (const y of [year, year + 1]) for (const [d, n] of [[easter(y), "Пасха"], [maslenitsa(y)[0], "Начало Масленицы"], [coderDay(y), "День программиста"], [mothersDay(y), "День матери"]]) if (d >= `${year}-${today}` && d < `${year + 1}-${today}`) add(d, n);
    const next = Object.keys(all).map((k) => ({ k, d: daysUntil(today, k, year) })).filter((x) => x.d > 0).sort((a, b) => a.d - b.d).slice(0, 3);
    const fmtDay = (k: string) => `${k.slice(3)}.${k.slice(0, 2)}`;
    return {
      text: [
        "🎉 Праздники",
        "",
        all[today] ? `Сегодня: ${all[today].join(", ")}` : "Сегодня в календаре Летописца праздника нет. Но это повод придумать свой!",
        "",
        "Скоро:",
        ...next.map((x) => `• ${fmtDay(x.k)} - ${all[x.k].join(", ")} (через ${daysN(x.d)})`),
        "", eventActive(now) ? `${fair(now).emoji} Идёт ярмарка до ${fmtDay(fair(now).to.slice(5))}: «ярмарка»` : `🎪 Ближайшая ярмарка с ${fmtDay(fair(now).from.slice(5))}: ${fair(now).name}`,
      ].join("\n"),
    };
  }

  // ---------- почта между беседами ----------

  private async mail(peer: number, u: number, args: string[]): Promise<View> {
    const ext = await this.ext(peer);
    if (args[0] === "вкл" || args[0] === "выкл") {
      await this.c.need(peer, u, "settings");
      await this.setExt(peer, { letters: args[0] === "вкл" ? null : false });
      return {
        text: args[0] === "вкл"
          ? `📮 Почта беседы открыта. Номер этой беседы: ${peer - CHAT_PEER}.\nПисать другим: «письмо беседе номер текст». Список бесед: «почта».`
          : "📮 Почта закрыта: письма не принимаем и не отправляем.",
      };
    }
    if ((args[0] === "блок" || args[0] === "разблок") && /^\d+$/.test(args[1] ?? "")) {
      await this.c.need(peer, u, "settings");
      const n = Number(args[1]);
      const set = new Set(ext.lblock ?? []);
      if (args[0] === "блок") set.add(n); else set.delete(n);
      await this.setExt(peer, { lblock: set.size ? [...set].slice(0, 100) : null });
      return { text: args[0] === "блок" ? `📮 Письма от беседы ${n} больше не принимаем.` : `📮 Беседа ${n} снова может писать.` };
    }
    const list = (await this.store.worldList(false, 31, mskDate(Date.now()))).filter((x) => x.peer_id !== peer);
    await this.c.freshTitles(list);
    return {
      text: [
        `📮 Почта беседы: ${ext.letters !== false ? "открыта" : "закрыта"} (номер вашей беседы ${peer - CHAT_PEER})`,
        "",
        ...(list.length ? ["Открытые беседы:", ...list.map((x) => `• ${x.peer_id - CHAT_PEER} - ${ChatModule.safeTitle(x.title)}`)] : ["Других бесед с открытой почтой пока нет."]),
        "",
        "Написать: «письмо беседе номер текст».",
        "Модерация: «почта вкл/выкл», «почта блок номер».",
      ].join("\n"),
    };
  }

  // ---------- автозаметки ----------

  async autonoteSweep(): Promise<number> {
    const rows = await this.store.autonoteDue(50);
    for (const r of rows) await this.c.say(r.peer_id, `📝 #${r.name}\n\n${r.body}`);
    return rows.length;
  }
}

