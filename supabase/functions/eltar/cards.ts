// Порядок в беседе. ВК не умеет показывать сообщение одному участнику, поэтому:
// у каждого участника одно личное сообщение (стата, меню, герой, списки): новый ответ заменяет прежний;
// у каждой общей игры (набег, клад, лобби, крестики) одна карточка, её бот держит внизу чата. Личные ответы сам не переприсылает.

import { callText } from "./call.ts";
import { rich } from "./rich.ts";
import type { Store } from "./store.ts";
import { inline, spaced } from "./vk.ts";
import type { Keyboard, VkApi } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
/** Карточка поднимается, когда её отделяет столько сообщений, но не чаще раза в SECS секунд. */
export const STICK = { gap: 10, secs: 60 };

type P = Record<string, unknown>;

/** Кнопки, которые относятся к карточке, → её слот. */
export function slotOf(p: P | undefined): string | null {
  switch (p?.a) {
    case "rh": return `raid:${p.i}`;
    case "uh": return `uev:${p.i}`;
    case "sh": return `shadow:${p.i}`;
    case "rcx": return `race:${p.i}`;
    case "cpx": return "pet";
    case "dg": return `dig:${p.i}`;
    case "pj": case "pq": case "ps": return `party:${p.i}`;
    case "tA": case "tM": case "tQ": return `ttt:${p.i}`;
    case "su": return "su";
    case "pk": return p.m === "sc" && p.c ? `scene:${p.c}` : p.m === "ny" && p.c ? `ny:${p.c}` : p.m === "vq" && p.c ? `quiz:${p.c}` : p.m === "gun" && p.i ? `gun:${p.i}` : null;
    default: return null;
  }
}

function payloads(kb: unknown): P[] {
  return ((kb as Keyboard | undefined)?.buttons ?? []).flat().map((b) => {
    const raw = (b.action as { payload?: string }).payload;
    return raw ? JSON.parse(raw) as P : {};
  });
}

/** Слот по кнопкам самой карточки. null - обычное сообщение или игра закончена. */
export function viewSlot(v: View): string | null {
  if (v.card) return v.card;
  for (const p of payloads(v.kb)) {
    const s = slotOf(p);
    if (s) return s;
  }
  return null;
}

const PERSONAL_KEYS = new Set(["menu", "hero", "top", "fort", "prey", "build", "war", "me", "rep", "msgs", "week", "chats", "bans", "notes", "online", "trig", "staff", "pairs", "log", "mods", "rules", "union", "saga"]);

/** Одни переходы между страницами: листает тот, кто открыл. */
export function pagesOnly(v: View): boolean {
  const l = payloads(v.kb);
  return l.length > 0 && l.every((p) => p.a === "npG" || (p.a === "cgm" && /^(?:saga|ttl|wk)/.test(String(p.k))) || (p.a === "pt" && ["menu", "use", "sr", "ti"].includes(String(p.x))));
}

/** Личное сообщение живое (кнопки правят его на месте) столько минут после последнего обращения. */
export const OWN_MIN = 3;

/** Кнопка с личным ответом? */
export function personalPress(p: P): boolean {
  if (["cm", "cc", "rpl", "hlp", "bks", "help", "top", "start", "hero", "bld", "lnd", "fam", "faC", "gfL", "gfR", "gfS", "gfT", "isM", "isT", "isB", "isH", "whA", "hb", "crl", "crm", "anV", "anG", "awV", "bkV", "bkO", "anq", "knT"].includes(String(p.a))) return true;
  if (p.a === "ue") return ["bank", "event", "world"].includes(String(p.k));
  return ["cmA", "ck", "cgm"].includes(String(p.a)) && PERSONAL_KEYS.has(String(p.k));
}

// Справка, списки и личные данные: идут в личное сообщение участника. Игры, действия, браки, модерация и правила - общие.
const PERSONAL_RE = new RegExp(`^(?:${[
  "инструкци[яи]", "книжк[аи]", "книг[аиу]", "полка", "(?:по)?читать", "сайт", "повесть", "книга команд", "книга летописца", "гайды?", "руководство", "pdf", "пдф",
  "рп(?: (?:команды|действия|список|помощь|18\\+?|пошлое|пошлые|свои|мои|любимые|последние|создать))?", "рп (?:найти|поиск|искать) .*", "меню", "помощь", "справка", "help", "команды.*", "застава", "добыча", "семья", "очаг", "постройки", "земли", "война", "начать", "старт", "start",
  "реп", "репутация", "топ(?: .*)?", "рейтинг(?: .*)?", "стата(?: .*)?", "моя стата", "статистика(?: .*)?", "кто я", "я", "моя карточка", "карточка", "дом", "дом беседы", "хозяйство", "актив(?: .*)?",
  "браки", "подарки", "мои подарки(?: .*)?", "отношения(?: .*)?", "топ пар", "награды", "значки", "дни рожден.*", "мой (?:др|день)(?: .*)?", "айди", "ид", "id",
  "напоминания", "напомни(?:ть)? .*", "-напоминание.*", "удалить напоминание.*", "заметки", "триггеры",
  "праздники", "какой праздник.*", "праздник сегодня", "погода(?: .*)?", "курс(?: .*)?",
  "онлайн", "кто (?:в сети|онлайн)\\??", "население", "участники", "что тут\\??", "старожилы", "новички", "молчуны(?: .*)?",
  "состав", "администрация", "персонал", "модеры", "ранги", "названия рангов", "почта",
  "герой", "профиль(?: .*)?", "проф(?: .*)?", "прозвище(?: .*)?", "о себе(?: .*)?", "анкета(?: .*)?", "(?:не )?оповещать", "(?:мои )?награды", "(?:мои )?закладки", "роли", "мои команды",
  "мутлист", "банлист", "варны", "журнал", "доступ", "доступы", "алиасы", "запреты", "запретные слова",
  "игнорлист", "иммунитеты", "вышедшие", "отключенные команды", "летопись", "летопись беседы", "хроника",
].join("|")})$`);

export function personalText(text: string): boolean {
  return PERSONAL_RE.test(text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim());
}

const styled = (peer: number, text: string) => {
  const message = spaced(callText(text, peer));
  return { message, ...rich(message) };
};

export class Cards {
  constructor(private vk: VkApi, private store: Store, private now: () => number) {}

  /** Отправка с номером сообщения в беседе: ВК возвращает его только для peer_ids, ошибка приходит внутри ответа. */
  async post(peer: number, v: { text: string; kb?: unknown; photo?: string; fwd?: View["fwd"] }): Promise<number> {
    const r = await this.vk.call<unknown>("messages.send", {
      peer_ids: String(peer), random_id: Math.floor(Math.random() * 2_000_000_000), ...styled(peer, v.text),
      disable_mentions: 1, dont_parse_links: 1, ...(v.kb ? { keyboard: v.kb } : {}), ...(v.photo ? { attachment: v.photo } : {}),
      ...(v.fwd ? { forward: JSON.stringify({ peer_id: v.fwd.peer, conversation_message_ids: v.fwd.ids }) } : {}),
    });
    const x = Array.isArray(r) ? r[0] : null;
    if (x?.error) throw new Error(`card: ${JSON.stringify(x.error).slice(0, 200)}`);
    return Number(x?.conversation_message_id ?? 0);
  }

  async remove(peer: number, ids: number[]): Promise<void> {
    const list = ids.filter((x) => x > 0);
    if (!list.length) return;
    await this.vk.call("messages.delete", { peer_id: peer, cmids: list.join(","), delete_for_all: 1 }).catch((e) => console.error("card delete", e));
  }

  private until(slot: string, v: View): number {
    if (v.until) return v.until;
    const kind = slot.split(":")[0];
    return this.now() + (kind === "party" ? 10 : kind === "ttt" ? 15 : kind === "u" ? OWN_MIN : 24 * 60) * MIN;
  }

  private stick(slot: string, v: View): boolean {
    return !v.note && /^(raid|uev|dig|party|ttt|word|shadow|race|quiz):/.test(slot);
  }

  /** Новая карточка внизу чата, прежняя исчезает. */
  async show(peer: number, slot: string, v: View): Promise<void> {
    const cmid = await this.post(peer, v);
    // сообщение уже в беседе: если базе не до нас, оно просто останется обычным, без замены прежнего
    const old = await this.store.cardSet(peer, slot, {
      cmid, body: { text: v.text, kb: v.kb, ...(v.photo ? { photo: v.photo } : {}) }, stick: this.stick(slot, v), solo: /^(raid|dig):/.test(slot), until: this.until(slot, v), now: this.now(),
    }).catch((e) => (console.error("card set", e), [] as number[]));
    await this.remove(peer, old.filter((x) => x !== cmid));
  }

  live(peer: number, slot: string): Promise<number | null> {
    return this.store.cardGet(peer, slot, this.now());
  }

  /** Запомнить новый вид, вернуть номер живого сообщения (0 - карточки нет). */
  update(peer: number, slot: string, v: View): Promise<number> {
    return this.store.cardBody(peer, slot, { text: v.text, kb: v.kb, ...(v.photo ? { photo: v.photo } : {}) }, this.until(slot, v));
  }

  /** Обновить живую карточку на месте, откуда бы её ни меняли. Нет карточки - ничего. */
  async sync(peer: number, slot: string, v: View): Promise<void> {
    const cmid = await this.update(peer, slot, v);
    if (!cmid) return;
    await this.vk.call("messages.edit", {
      peer_id: peer, conversation_message_id: cmid, cmid, ...styled(peer, v.text), disable_mentions: 1, dont_parse_links: 1, ...(v.kb ? { keyboard: v.kb } : {}), ...(v.photo ? { attachment: v.photo } : {}),
    }).catch((e) => console.error("card sync", peer, e));
  }

  /** Игра закончилась сама: её карточка превращается в итог. false - карточки уже нет или ВК не дал её править. */
  async close(peer: number, slot: string, v: View): Promise<boolean> {
    const cmid = await this.store.cardDrop(peer, slot);
    if (!cmid) return false;
    return this.vk.call("messages.edit", {
      peer_id: peer, conversation_message_id: cmid, cmid, ...styled(peer, v.text), disable_mentions: 1, dont_parse_links: 1, keyboard: v.kb ?? inline([]),
    }).then(() => true, (e) => (console.error("card close", peer, (e as Error).message), false));
  }

  /** Поднять карточки, которые увело вверх перепиской. */
  async bump(peer: number, cmid: number): Promise<void> {
    const due = (await this.store.cardDue(peer, cmid, STICK.gap, STICK.secs, this.now())).sort((a, b) => b.cmid - a.cmid);
    // поднимаем только последнюю игру: иначе карточки толкают друг друга и засоряют чат. Личные ответы не трогаем
    for (const c of due.filter((x) => !x.slot.startsWith("u:")).slice(0, 1)) {
      const fresh = await this.post(peer, c.body);
      if (!fresh) continue;
      const cur = await this.store.cardMove(peer, c.slot, c.cmid, fresh);
      if (!cur) {
        await this.remove(peer, [fresh]); // игра закончилась, пока отправляли
        continue;
      }
      if (JSON.stringify(cur) !== JSON.stringify(c.body)) {
        await this.vk.call("messages.edit", {
          peer_id: peer, conversation_message_id: fresh, cmid: fresh, ...styled(peer, cur.text), disable_mentions: 1, dont_parse_links: 1, ...(cur.kb ? { keyboard: cur.kb } : {}), ...(cur.photo ? { attachment: cur.photo } : {}),
        }).catch((e) => console.error("card sync", e));
      }
      await this.remove(peer, [c.cmid]);
    }
  }
}
