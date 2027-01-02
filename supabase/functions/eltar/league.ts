// Лига бесед: неделя за неделей (с понедельника по Москве) беседы меряются живым общением.
// Очки беседы - сообщения тех, кто писал в ней хотя бы 2 разных дня недели: накрутка за один вечер не идёт.
// Лидер недели виден на обложке группы, победитель прошлой недели получает золото в казну беседы.
// Скрытые из рейтинга беседы в Лиге не участвуют («скрыть из рейтинга» у админа беседы).

import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { Ask, Pack } from "./packs.ts";
import { MEDALS } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload } from "./vk.ts";
import { leagueCard } from "./letopis.ts";
import { isChat } from "./peers.ts";
import { weekIndex } from "./weekfocus.ts";

export const LEAGUE = { gold: 1000, show: 5 };

const DAY = 86_400_000;
/** Понедельник и воскресенье недели с номером w (weekIndex) как даты YYYY-MM-DD. */
export function weekDays(w: number): { from: string; to: string } {
  const mon = (7 * w - 3) * DAY;
  return { from: new Date(mon).toISOString().slice(0, 10), to: new Date(mon + 6 * DAY).toISOString().slice(0, 10) };
}
/** Название беседы для списков: без разметки ВК. */
export const chatName = (t: string | null) => (t ?? "").replace(/[\[\]|@*]/g, "").trim() || "Беседа без названия";

export class League implements Pack {
  readonly id = "lgb";
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    // просто «лига» - это скачки и арена (trakt.ts), здесь только «лига бесед»
    if (/^(?:карточка лиги|картинка лиги|лига бесед карточка|лига бесед картинка|карточка лиги бесед)$/.test(x.t)) return this.card(x.peer, x.inChat);
    if (!/^(?:лига бесед|лига беседы|лига недели|топ лиги бесед)$/.test(x.t)) return null;
    return this.view(x.inChat ? x.peer : 0);
  }

  async press(_u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "c") return { ...(await this.card(peer, isChat(peer))), fresh: true };
    return { ...(await this.view(isChat(peer) ? peer : 0)), fresh: true };
  }

  /** Карточка недели картинкой: пятёрка лучших бесед, удобно переслать в другие беседы. Без картинки - тот же список текстом. */
  async card(peer: number, inChat: boolean): Promise<View> {
    const w = weekIndex(this.now()), { from, to } = weekDays(w), all = await this.st.league(from, to, 200);
    const dm = (d: string) => `${Number(d.slice(8, 10))}.${d.slice(5, 7)}`, when = `Неделя ${dm(from)} - ${dm(to)}`;
    const i = inChat ? all.findIndex((x) => x.peer === peer) : -1;
    const rows = all.slice(0, LEAGUE.show).map((x) => ({ name: chatName(x.title), score: x.score, people: x.people }));
    const photo = await leagueCard({ when, rows, ...(i >= LEAGUE.show ? { mine: { place: i + 1, name: chatName(all[i].title), score: all[i].score } } : {}) })
      .then((jpg) => this.c.upload(peer, jpg)).catch((e) => (console.error("league card", e), undefined));
    return {
      text: [
        `🏆 Лига бесед, ${when.toLowerCase()}`, "",
        ...(rows.length ? rows.map((r, k) => `${MEDALS(k)} ${r.name}: ${fmt(r.score)}`) : ["Пока никто не набрал очков."]),
        "", "Перешлите карточку в другие беседы: пусть знают, кто ведёт.", "Летописец придёт и в вашу беседу: добавьте сообщество в беседу и напишите «лига бесед».",
      ].join("\n"),
      ...(photo ? { photo } : {}), snack: "Карточка готова",
      kb: inline([[await this.c.dmLink()]]),
    };
  }

  async view(peer: number): Promise<View> {
    const w = weekIndex(this.now()), { from, to } = weekDays(w);
    const all = await this.st.league(from, to, 200);
    const mine = peer ? all.findIndex((x) => x.peer === peer) : -1;
    const last = await this.st.kvGet("league_last").then((v) => (v ? JSON.parse(v) as { title: string | null } : null)).catch(() => null);
    const lines = [
      "🏆 Лига бесед, эта неделя",
      "Очки: сообщения тех, кто писал в беседе хотя бы 2 дня за неделю. Таких людей нужно хотя бы трое.",
      "",
      ...(all.length ? all.slice(0, LEAGUE.show).map((x, i) => `${MEDALS(i)} ${chatName(x.title)}: ${fmt(x.score)} (людей ${x.people})`) : ["Пока никто не набрал очков. Беседа войдёт в Лигу, когда трое и больше напишут в ней в два разных дня."]),
      ...(mine >= LEAGUE.show ? ["", `📍 Ваша беседа: ${mine + 1} место, ${fmt(all[mine].score)}`] : []),
      ...(peer && mine < 0 && all.length ? ["", "📍 Вашей беседы в Лиге пока нет."] : []),
      "",
      `Лидер недели попадает на обложку группы, победитель получает ${fmt(LEAGUE.gold)} 🪙 в казну беседы.`,
      ...(last ? [`Прошлая неделя: ${chatName(last.title)}`] : []),
    ];
    return { text: lines.join("\n"), kb: inline([[btn.cb("🖼 Карточка недели", { a: "pk", m: this.id, k: "c" }, "primary")]]) };
  }
}

/** Итог прошлой недели: раз в неделю, в понедельник. null - уже подвели или некого награждать. */
export async function leagueClose(st: Store, now: number): Promise<{ peer: number; title: string | null; score: number } | null> {
  const w = weekIndex(now) - 1, key = "league_w", was = await st.kvGet(key);
  if (was && Number(was) >= w) return null;
  await st.kvSet(key, String(w));
  if (!was) return null; // первый запуск: Лига началась с этой недели, прошлую не судим
  const { from, to } = weekDays(w);
  const [top] = await st.league(from, to, 1);
  if (!top) return null;
  await st.leaguePay(top.peer, LEAGUE.gold);
  await st.kvSet("league_last", JSON.stringify({ w, peer: top.peer, title: top.title, score: top.score }));
  return top;
}
