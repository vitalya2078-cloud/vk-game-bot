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
export interface Song { att: string; title: string }
/** Песни из вложений сообщения. */
export function songs(list: unknown): Song[] {
  return ((Array.isArray(list) ? list : []) as Record<string, any>[]).flatMap((a) => {
    const x = a?.type === "audio" ? a.audio : null;
    if (!x?.id || !x.owner_id) return [];
    const clean = (s: unknown) => String(s ?? "").replace(/[\[\]|@*\n]/g, " ").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
    return [{ att: `audio${x.owner_id}_${x.id}${x.access_key ? `_${x.access_key}` : ""}`, title: [clean(x.artist), clean(x.title)].filter(Boolean).join(": ").slice(0, 120) || "Без названия" }];
  });
}

export class Music implements Pack {
  readonly id = "mus";
  owner: () => Promise<number> = () => Promise.resolve(0);
  constructor(private c: ChatModule, private st: Store) {}

  async command(x: Ask): Promise<View | null> {
    if (!/^(?:музыка|музыку|случайная песня|включи музыку|песня)$/.test(x.t)) return null;
    if (x.inChat && (await this.c.extra.ext(x.peer)).mus === false) return { text: "🎵 Музыкальная полка в этой беседе выключена.", note: true };
    return this.play(x.inChat ? x.peer : 0, 0);
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    const chat = isChat(peer) ? peer : 0;
    if (p.k === "n") return this.play(chat, Number(p.i) || 0);
    if (p.k === "put") {
      const raw = await this.st.kvGet(`song:${u}`), l = raw ? JSON.parse(raw) as Song[] : [];
      if (!l.length || chat) throw new GameError("Кнопка устарела. Пришлите песню ещё раз.");
      await this.st.kvSet(`song:${u}`, "");
      let n = 0;
      for (const s of l) if (await this.st.songAdd(0, s.att, s.title, u, MAX_ALL)) n++;
      return { text: n ? "🎵 Спасибо! Теперь песня может попасться любому, кто напишет «музыка». Имя не показываю." : "🎵 Такая песня на полке уже стоит.", kb: inline([[btn.cb("🎵 Послушать", { a: "pk", m: this.id, k: "n" }, "primary")]]) };
    }
    if (p.k === "del") {
      const adm = !!chat && (await this.c.need(peer, u, "clean").then(() => true).catch(() => false));
      if (!(await this.st.songDel(Number(p.i), chat, u, adm, u === await this.owner()))) throw new GameError("Убрать может тот, кто принёс песню. Песни беседы убирает ещё и модератор.");
      return { text: "🗑 Песня снята с полки.", kb: inline([[btn.cb("🎵 Другая", { a: "pk", m: this.id, k: "n" }, "primary")]]) };
    }
    throw new GameError("Кнопка устарела.");
  }

  private async play(peer: number, skip: number): Promise<View> {
    const s = await this.st.songGet(peer, skip);
    if (!s) return { text: `🎵 Полка пока пустая.\n\n${peer ? "Пришлите в беседу любую песню, и она появится здесь." : "Пришлите мне песню, и я предложу поставить её на полку."}` };
    return {
      text: [`🎵 ${s.title}`, "", s.peer ? `С полки беседы, всего ${s.n} ${plural(s.n, "песня", "песни", "песен")}` : `С общей полки, всего ${s.all} ${plural(s.all, "песня", "песни", "песен")}`].join("\n"),
      photo: s.att, fresh: true, kb: inline([[btn.cb("🎵 Другая", { a: "pk", m: this.id, k: "n", i: s.id }, "primary"), btn.cb("🗑 Убрать", { a: "pk", m: this.id, k: "del", i: s.id })]]),
    };
  }

  /** Песни из беседы встают на полку этой беседы. */
  async take(peer: number, u: number, list: unknown): Promise<void> {
    for (const s of songs(list).slice(0, 5)) await this.st.songAdd(peer, s.att, s.title, u, MAX_CHAT);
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
