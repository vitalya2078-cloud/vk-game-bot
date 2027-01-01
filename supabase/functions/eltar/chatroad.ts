// Дорога беседы: каждую неделю (с понедельника по Москве) беседа идёт к Башне Летописца через семь стоянок.
// Шаг - обычное засчитанное сообщение (как искры: без команд и «.»), у каждого до ROAD.cap шагов в день,
// поэтому быстрее идёт беседа, где пишут многие, а не один. Шаг считает SQL c_pulse вместе с сундуком (chest.ts).
// На стоянке казна беседы получает золото, руду и травы, а беседа выбирает развилку к следующей (кнопки под вестью).
// В конце путникам с ROAD.finder шагами - находка в сундук (мостик в игру для тех, у кого нет героя), героям - титул.
// Эль говорит о дороге только когда беседа дошла до стоянки: до семи вестей в неделю, и все - в ответ на сообщение.

import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { plural } from "./foes.ts";
import { chatName, weekDays } from "./league.ts";
import type { Ask, Pack } from "./packs.ts";
import { MEDALS } from "./packs.ts";
import { isChat } from "./peers.ts";
import type { Store } from "./store.ts";
import { bar, btn, fmt, inline, tag, type Payload } from "./vk.ts";
import { weekIndex } from "./weekfocus.ts";

export interface Stop { name: string; line: string }

export const ROAD = {
  /** стоянки по порядку, последняя - конец дороги */
  stops: [
    { name: "Старый колодец", line: "Вода в нём ледяная, а на дне блестят чьи-то медяки." },
    { name: "Туманный брод", line: "Речка шепчет, и каждый слышит в ней своё." },
    { name: "Лавка у перевала", line: "Хозяин лавки помнит всех путников и верит в долг только весёлым." },
    { name: "Сторожевой курган", line: "Ветер гудит в старых щитах, а с вершины видно полмира." },
    { name: "Мельница ветров", line: "Мельник мелет не муку, а новости. Их тут больше, чем зерна." },
    { name: "Мост фонарщиков", line: "На перилах горят фонари, и каждый зажёг кто-то из путников." },
    { name: "Башня Летописца", line: "Летописец записывает в книгу: эта беседа дошла до конца дороги." },
  ] as Stop[],
  /** сколько всего шагов нужно, чтобы дойти до каждой стоянки */
  need: [25, 60, 105, 160, 225, 300, 390],
  /** шагов в день у одного человека */
  cap: 12,
  /** в казну беседы на каждой стоянке */
  gold: [60, 90, 120, 150, 180, 220, 380],
  ore: [5, 6, 8, 10, 12, 14, 20],
  herb: [5, 6, 8, 10, 12, 14, 20],
  /** развилка удваивает руду или травы следующей стоянки */
  forkK: 2,
  /** сколько шагов за неделю нужно, чтобы в конце получить находку в сундук */
  finder: 10,
  /** первой беседе, дошедшей до конца за неделю, - ещё золота в казну */
  firstGold: 300,
  /** титул героям-путникам в конце дороги (EXTRA_TITLES) */
  title: "road",
  /** сколько путников и бесед показывать в списках */
  top: 3, list: 5,
};

export const FORKS: Record<string, { b: string; t: string; res: "herb" | "ore" }> = {
  h: { b: "🌿 Через луга", t: "через луга: трав на следующей стоянке вдвое больше", res: "herb" },
  o: { b: "⛏ Через скалы", t: "через скалы: руды на следующей стоянке вдвое больше", res: "ore" },
};

const steps = (n: number) => `${fmt(n)} ${plural(n, "шаг", "шага", "шагов")}`;

/** Что получает казна на стоянке k (1..7) с учётом развилки, выбранной до неё. */
export function stopPrize(k: number, fork: string | null): { gold: number; ore: number; herb: number } {
  const i = Math.max(0, Math.min(ROAD.stops.length - 1, k - 1));
  const f = fork ? FORKS[fork] : undefined;
  return {
    gold: ROAD.gold[i],
    ore: ROAD.ore[i] * (f?.res === "ore" ? ROAD.forkK : 1),
    herb: ROAD.herb[i] * (f?.res === "herb" ? ROAD.forkK : 1),
  };
}

/** Где беседа: пройдено стоянок stop, сколько шагов до следующей и сколько в этом отрезке всего. */
export function roadLeg(total: number): { stop: number; done: number; len: number } {
  const stop = ROAD.need.filter((x) => x <= total).length;
  if (stop >= ROAD.need.length) return { stop, done: 0, len: 0 };
  const from = stop ? ROAD.need[stop - 1] : 0;
  return { stop, done: total - from, len: ROAD.need[stop] - from };
}

const prizeLine = (x: { gold: number; ore: number; herb: number }) => `+${fmt(x.gold)} 🪙, +${fmt(x.ore)} ⛏ руды, +${fmt(x.herb)} 🌿 трав`;

export class ChatRoad implements Pack {
  readonly id = "rd";
  /** весть о стоянках в беседе (в тестах молчит: там проверяют, что бот не лезет в разговор) */
  tell = true;
  /** выдать титул герою: true - впервые */
  title?: (u: number, code: string) => Promise<boolean>;
  constructor(private c: ChatModule, private st: Store, private now: () => number) {}

  week(): number {
    return weekIndex(this.now());
  }

  /** Беседа дошла до стоянки k этим сообщением: казна, весть, развилка; в конце - находки и титулы. */
  async reached(peer: number, k: number, fork: string | null): Promise<void> {
    const w = this.week(), stop = ROAD.stops[k - 1];
    if (!stop) return;
    const prize = stopPrize(k, fork);
    await this.st.roadPay(peer, prize.gold, prize.ore, prize.herb);
    const last = k >= ROAD.stops.length;
    if (!last) {
      if (!this.tell) return;
      const next = ROAD.stops[k], left = ROAD.need[k] - ROAD.need[k - 1];
      const text = [
        `🛤 Беседа дошла до стоянки «${stop.name}» (${k} из ${ROAD.stops.length})!`,
        stop.line, "",
        `💰 В казну беседы: ${prizeLine(prize)}`,
        ...(fork ? [`🔀 Путь ${FORKS[fork].t.split(":")[0]} окупился.`] : []),
        "", `➡ Дальше «${next.name}», ещё ${steps(left)}. Куда свернуть? Решает тот, кто нажмёт первым.`,
      ].join("\n");
      await this.c.say(peer, text, false, inline([Object.entries(FORKS).map(([v, f]) => btn.cb(f.b, { a: "pk", m: this.id, k: "f", s: k, v }, "primary"))]));
      return;
    }
    const fin = await this.st.roadFinish(peer, w, ROAD.finder);
    if (fin.first) await this.st.roadPay(peer, ROAD.firstGold, 0, 0);
    if (fin.ids.length) await this.st.chestAdd(fin.ids, 1);
    let titled = 0, fresh = 0;
    for (const u of fin.ids) {
      const hero = await this.st.getPlayer(u).catch(() => null);
      if (!hero) { fresh++; continue; }
      if (this.title && (await this.title(u, ROAD.title).catch(() => false))) titled++;
    }
    if (!this.tell) return;
    const text = [
      `🏰 Беседа дошла до Башни Летописца! Дорога этой недели пройдена.`,
      stop.line, "",
      `💰 В казну беседы: ${prizeLine(prize)}`,
      ...(fin.first ? [`🥇 Первой из всех бесед на этой неделе: ещё +${fmt(ROAD.firstGold)} 🪙`] : []),
      ...(fin.ids.length ? [`🎁 Путникам, у кого ${ROAD.finder}+ шагов, по находке в сундук: ${fin.ids.length} ${plural(fin.ids.length, "человек", "человека", "человек")}. Забрать: «сундук».`] : []),
      ...(titled ? [`🏅 Новых титулов «Путеводец»: ${titled}. Выбрать титул: «титулы» в личке.`] : []),
      "", "Новая дорога начнётся в понедельник.",
    ].join("\n");
    await this.c.say(peer, text, false, fresh ? inline([[await this.c.dmLink()]]) : undefined);
  }

  async command(x: Ask): Promise<View | null> {
    if (/^(?:дороги бесед|дороги|топ дорог|рейтинг дорог)$/.test(x.t)) return this.list(x.inChat ? x.peer : 0);
    if (!x.inChat) return null;
    if (!/^(?:дорога|дорога беседы|поход беседы|путь беседы|наша дорога|моя дорога)$/.test(x.t)) return null;
    return this.view(x.peer, x.u);
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.k === "l") return { ...(await this.list(isChat(peer) ? peer : 0)), fresh: true };
    if (p.k === "v") return { ...(await this.view(peer, u)), fresh: true };
    if (p.k !== "f" || !isChat(peer)) return { text: "Эта кнопка работает в беседе.", snack: "Только в беседе", priv: true };
    const f = FORKS[String(p.v)], s = Number(p.s);
    if (!f) return { text: "Такой развилки нет.", snack: "Нет такой развилки", priv: true };
    if (!(await this.st.roadFork(peer, this.week(), s, String(p.v)))) {
      return { text: "Развилку уже выбрали, или беседа ушла дальше.", snack: "Путь уже выбран", priv: true };
    }
    const next = ROAD.stops[s]?.name ?? "следующей стоянки";
    return {
      text: `🔀 ${await this.c.link(u)} выбирает путь: беседа идёт к стоянке «${next}» ${f.t}.`,
      snack: `Путь выбран: ${f.b.slice(2).trim()}`, open: true,
    };
  }

  async view(peer: number, u: number): Promise<View> {
    const w = this.week(), r = await this.st.roadView(peer, w, ROAD.top), mine = await this.st.roadMe(peer, w, u);
    const leg = roadLeg(r.steps), { to } = weekDays(w);
    const names = r.top.length ? await this.c.names(r.top.map((x) => x.u)) : new Map<number, string>();
    const at = leg.stop ? `📍 Стоянка: «${ROAD.stops[leg.stop - 1].name}» (${leg.stop} из ${ROAD.stops.length})` : "📍 Беседа ещё у ворот: первая стоянка впереди.";
    const lines = [
      `🛤 Дорога беседы, неделя до ${to.slice(8, 10)}.${to.slice(5, 7)}`, "",
      at,
      ...(r.done
        ? [`🏰 Дорога недели пройдена${r.first ? ", и первой из всех бесед" : ""}. Новая начнётся в понедельник.`]
        : [`➡ Дальше «${ROAD.stops[leg.stop].name}»: ${bar(leg.done, leg.len)} ${fmt(leg.done)} из ${steps(leg.len)}`]),
      ...(r.fork && !r.done ? [`🔀 Путь выбран ${FORKS[r.fork].t}`] : []),
      `👣 Путников за неделю: ${fmt(r.walkers)}`,
      ...r.top.map((x, i) => `${MEDALS(i)} ${tag(names, x.u)}: ${steps(x.n)}`),
      ...(mine ? [`🧭 Ваши шаги: ${fmt(mine)}${mine < ROAD.finder ? `, до находки в конце ещё ${steps(ROAD.finder - mine)}` : ", находка в конце ваша"}`] : []),
      "",
      `Шаг - ваше обычное сообщение в беседе, у каждого до ${ROAD.cap} шагов в день. Чем больше людей пишет, тем быстрее идёт беседа.`,
      `На стоянках казна получает золото, руду и травы. В конце путники с ${ROAD.finder}+ шагами получают находку в сундук, а герои - титул «Путеводец».`,
    ];
    return { text: lines.join("\n"), kb: inline([[btn.cb("🛤 Дороги бесед", { a: "pk", m: this.id, k: "l" }, "secondary")]]) };
  }

  async list(peer: number): Promise<View> {
    const w = this.week(), all = await this.st.roadList(w, 200), i = peer ? all.findIndex((x) => x.peer === peer) : -1;
    const lines = [
      "🛤 Дороги бесед, эта неделя", "",
      ...(all.length
        ? all.slice(0, ROAD.list).map((x, k) => `${MEDALS(k)} ${chatName(x.title)}${x.peer === peer ? " ⬅" : ""}: ${x.done ? "🏰 дошла до Башни" : `стоянка ${x.stop} из ${ROAD.stops.length}`}, ${steps(x.steps)}`)
        : ["Пока ни одна беседа не вышла в путь. Дорога начнётся с первых сообщений."]),
      ...(i >= ROAD.list ? ["", `📍 Ваша беседа: ${i + 1} место, ${steps(all[i].steps)}`] : []),
      "", `Первой беседе, дошедшей до Башни Летописца, ещё +${fmt(ROAD.firstGold)} 🪙 в казну. Своя дорога: «дорога».`,
    ];
    return { text: lines.join("\n") };
  }
}

