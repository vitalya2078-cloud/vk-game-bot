// Полка музыки: песни, которые прислали в беседу, и те, что люди сами положили на общую полку в личке.
import { isChat } from "./peers.ts";
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import type { Ask, Pack } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";

const MAX_CHAT = 500, MAX_ALL = 3000;
/** Песен на странице. */
export const SONGS = 5;
export interface Song { att: string; title: string }
export interface ShelfSong extends Song { id: number; cmid: number | null }
/** Песни из вложений сообщения. Песню каталога берём по номеру каталога: копию с чужой страницы ВК от сообщества молча выбрасывает. */
export function songs(list: unknown): Song[] {
  return ((Array.isArray(list) ? list : []) as Record<string, any>[]).flatMap((a) => {
    const x = a?.type === "audio" ? a.audio : null;
    if (!x?.id || !x.owner_id) return [];
    const clean = (s: unknown) => String(s ?? "").replace(/[\[\]|@*\n]/g, " ").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
    const own = `${x.owner_id}_${x.id}${x.access_key ? `_${x.access_key}` : ""}`, rel = /^-?\d+_\d+/.test(String(x.release_audio_id ?? "")) ? String(x.release_audio_id) : "";
    return [{ att: `audio${rel || own}`, title: [clean(x.artist), clean(x.title)].filter(Boolean).join(": ").slice(0, 120) || "Без названия" }];
  });
}

const LAT: Record<string, string> = Object.fromEntries("а a,б b,в v,г g,д d,е e,ё e,ж zh,з z,и i,й i,к k,л l,м m,н n,о o,п p,р r,с s,т t,у u,ф f,х h,ц ts,ч ch,ш sh,щ sh,ъ ,ы i,ь ,э e,ю yu,я ya".split(",").map((x) => x.split(" ") as [string, string]));
/** Слова для сравнения: без регистра и знаков, русское и английское написание сводим к одному. */
const parts = (s: string): string[] =>
  s.toLowerCase().normalize("NFD").replace(/и\u0306/g, "й").replace(/\u0308|[\u0300-\u036f]/g, "").replace(/[а-яё]/g, (c) => LAT[c] ?? c)
    .replace(/ph/g, "f").replace(/ck|c(?!h)/g, "k").replace(/w/g, "v").replace(/y/g, "i").replace(/x/g, "ks").replace(/([a-z])\1+/g, "$1").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Сколько букв нужно поправить; больше max - дальше не считаем. */
function typos(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** Насколько название подходит запросу: 0 - не подходит. Хватает части слов, начала слова и слова с опечаткой. */
export function fits(title: string, query: string): number {
  const have = parts(title), want = parts(query);
  if (!want.length || !have.length) return 0;
  let sum = 0, hit = 0;
  for (const w of want) {
    const max = w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0;
    const best = Math.max(...have.map((h) => {
      if (h === w) return 4;
      if (w.length >= 2 && h.startsWith(w)) return 3;
      if (w.length >= 3 && h.includes(w)) return 2;
      return max && (typos(w, h, max) <= max || typos(w, h.slice(0, w.length), max) <= max) ? 1 : 0;
    }));
    if (best) hit++;
    sum += best;
  }
  return hit * 3 >= want.length * 2 ? sum / want.length : 0;
}

export class Music implements Pack {
  readonly id = "mus";
  owner: () => Promise<number> = () => Promise.resolve(0);
  isOwner: (u: number) => Promise<boolean> = () => Promise.resolve(false);
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    const one = /^(?:случайная песня|случайная музыка|включи музыку|песня)$/.test(x.t), all = /^(?:музыка|музыку|наша музыка|музыка беседы|плейлист)$/.test(x.t);
    const q = one || all ? "" : (x.t.match(/^(?:музыка|(?:найди|найти|поиск|включи|поставь) (?:песн[юи]|музык[уи]|трек)|поиск музыки|трек) (.{2,60})$/)?.[1] ?? "");
    if (!one && !all && !q) return null;
    if (x.inChat && (await this.c.extra.ext(x.peer)).mus === false) return { text: "🎵 Музыкальная полка в этой беседе выключена.", note: true };
    const peer = x.inChat ? x.peer : 0;
    return one ? this.play(peer, 0) : this.page(peer, 0, q);
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const chat = isChat(peer) ? peer : 0;
    if (p.k === "n") return this.play(chat, Number(p.i) || 0);
    if (p.k === "l") return this.page(chat, Number(p.i) || 0, String(p.q ?? ""));
    if (p.k === "put") {
      const raw = await this.st.kvGet(`song:${u}`), l = raw ? JSON.parse(raw) as Song[] : [];
      if (!l.length || chat) throw new GameError("Эта кнопка уже не работает. Пришлите песню ещё раз.");
      await this.st.kvSet(`song:${u}`, "");
      let n = 0;
      for (const s of l) if (await this.st.songAdd(0, s.att, s.title, u, MAX_ALL)) n++;
      return { text: n ? "🎵 Спасибо! Теперь песня может попасться любому, кто напишет «музыка». Имя не показываю." : "🎵 Такая песня на полке уже стоит.", kb: inline([[btn.cb("🎵 Послушать", { a: "pk", m: this.id, k: "n" }, "primary")]]) };
    }
    if (p.k === "del") {
      const adm = !!chat && (await this.c.need(peer, u, "clean").then(() => true).catch(() => false));
      if (!(await this.st.songDel(Number(p.i), chat, u, adm, await this.isOwner(u)))) throw new GameError("Убрать может тот, кто принёс песню. Песни беседы убирает ещё и модератор.");
      return { text: "🗑 Песня снята с полки.", kb: inline([[btn.cb("🎵 Другая", { a: "pk", m: this.id, k: "n" }, "primary")]]) };
    }
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  /** Сами треки: что можно - вложением, остальное пересылкой сообщения, где песня лежит. */
  private tracks(peer: number, l: ShelfSong[]): Pick<View, "photo" | "fwd"> {
    // «audio-…» - номер каталога, такие видны всем
    const fwd = l.filter((s) => !s.att.startsWith("audio-") && s.cmid).map((s) => s.cmid!), att = l.filter((s) => s.att.startsWith("audio-") || !s.cmid).map((s) => s.att);
    return { ...(att.length ? { photo: att.join(",") } : {}), ...(fwd.length ? { fwd: { peer, ids: [...new Set(fwd)] } } : {}) };
  }

  /** Полка по страницам, новые сверху; q - поиск по исполнителю и названию. */
  private async page(peer: number, at: number, q: string): Promise<View> {
    const empty = { text: `🎵 Полка пока пустая.\n\n${peer ? "Пришлите в беседу любую песню, и она появится здесь." : "Пришлите мне песню, и я предложу поставить её на полку."}` };
    let n = 0, l: ShelfSong[] = [];
    if (q) {
      const got = await this.st.songList(peer, 0, peer ? MAX_CHAT : MAX_ALL);
      if (!got.n) return empty;
      const good = got.list.map((s) => ({ s, f: fits(s.title, q) })).filter((x) => x.f).sort((a, b) => b.f - a.f || b.s.id - a.s.id).map((x) => x.s);
      n = good.length;
      if (!n) return { text: `🔎 «${q.replace(/[\[\]|@*«»]/g, "").slice(0, 40)}» на полке ${peer ? "беседы " : ""}не нашлось.\n\nИщу среди песен, которые сюда присылали.`, note: true };
      at = Math.max(0, Math.min(at, Math.ceil(n / SONGS) - 1));
      l = good.slice(at * SONGS, (at + 1) * SONGS);
    } else {
      let got = await this.st.songList(peer, Math.max(0, at) * SONGS, SONGS);
      if (!got.n) return empty;
      if (!got.list.length) got = await this.st.songList(peer, (at = 0), SONGS); // песни успели убрать
      ({ n, list: l } = got);
    }
    const pages = Math.ceil(n / SONGS), b = (label: string, i: number) => btn.cb(label, { a: "pk", m: this.id, k: "l", i, ...(q ? { q: q.slice(0, 40) } : {}) }, "primary");
    return {
      text: [
        q ? `🔎 Нашлось: ${n} ${plural(n, "песня", "песни", "песен")}` : peer ? "🎵 Музыка беседы" : "🎵 Общая полка", "",
        ...(q ? [] : [`На полке ${n} ${plural(n, "песня", "песни", "песен")}`]), ...(pages > 1 ? [`Страница ${at + 1} из ${pages}`] : []), ...l.filter((s) => !s.att.startsWith("audio-") && !s.cmid).map((s) => `• ${s.title}`), ...(q ? [] : ["Поиск: «музыка» и дальше исполнитель или название"]),
      ].join("\n").trim(),
      ...this.tracks(peer, l), card: "songs", until: this.now() + 6 * 3600_000, fresh: true,
      kb: inline([...(pages > 1 ? [[b("◀ Назад", (at + pages - 1) % pages), b("Дальше ▶", (at + 1) % pages)]] : []), [btn.cb("🎲 Случайная", { a: "pk", m: this.id, k: "n" })]]),
    };
  }

  private async play(peer: number, skip: number): Promise<View> {
    const s = await this.st.songGet(peer, skip);
    if (!s) return { text: `🎵 Полка пока пустая.\n\n${peer ? "Пришлите в беседу любую песню, и она появится здесь." : "Пришлите мне песню, и я предложу поставить её на полку."}` };
    return {
      text: [`🎵 ${s.title}`, "", s.peer ? `С полки беседы, всего ${s.n} ${plural(s.n, "песня", "песни", "песен")}` : `С общей полки, всего ${s.all} ${plural(s.all, "песня", "песни", "песен")}`].join("\n"),
      ...this.tracks(s.peer, [s]), fresh: true,
      kb: inline([[btn.cb("🎵 Другая", { a: "pk", m: this.id, k: "n", i: s.id }, "primary"), btn.cb("🗑 Убрать", { a: "pk", m: this.id, k: "del", i: s.id })], [btn.cb("📚 Вся полка", { a: "pk", m: this.id, k: "l" })]]),
    };
  }

  /** Песни из беседы встают на полку этой беседы. */
  async take(peer: number, u: number, list: unknown, cmid?: number): Promise<void> {
    for (const s of songs(list).slice(0, 5)) await this.st.songAdd(peer, s.att, s.title, u, MAX_CHAT, cmid);
  }
  /** Песня в личке: сама никуда не попадает, спрашиваем. */
  async offer(u: number, list: unknown): Promise<View | null> {
    const l = songs(list).slice(0, 5);
    if (!l.length) return null;
    await this.st.kvSet(`song:${u}`, JSON.stringify(l));
    return {
      text: ["🎵 Хорошая песня!", "", ...l.map((s) => `• ${s.title}`), "", "Поставить на общую полку? Она будет случайно попадаться тем, кто напишет «музыка». Ваше имя никто не увидит."].join("\n"),
      kb: inline([[btn.cb("🎵 Поставить", { a: "pk", m: this.id, k: "put" }, "positive"), btn.cb("🎲 Послушать", { a: "pk", m: this.id, k: "n" })]]),
    };
  }
}
