// Ёлка беседы (20 декабря - 10 января), капсула времени и газета недели.
import { weekTabs } from "./glue.ts";
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError, type Rng } from "./engine.ts";
import { renderPaper } from "./images.ts";
import { plural } from "./foes.ts";
import { STAGES, stageOf } from "./gifts.ts";
import { SWEAR_RE } from "./meta.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, tag } from "./vk.ts";

const msgs = (n: number) => `${fmt(n)} ${plural(n, "сообщение", "сообщения", "сообщений")}`;

const DAY = 86_400_000, MSK = 3 * 3_600_000;
export const TREE = { gift: 50, perToy: 10, candy: 10, stages: [0, 10, 30, 60, 100], names: ["Ёлочка из леса", "Первые огоньки", "Нарядная ёлка", "Пышная ёлка", "Ёлка всем на зависть"] };
const TOYS: [string, string][] = [
  ["🔴", "красный шар"], ["🔵", "синий шар"], ["⭐", "звёздочку"], ["🔔", "колокольчик"], ["🍬", "конфету в фантике"], ["🎀", "бант"], ["🍪", "имбирный пряник"],
  ["🦉", "стеклянную сову"], ["🐻", "мишку из ваты"], ["🚂", "жестяной паровозик"], ["🌙", "серебряный месяц"], ["🍊", "мандарин на ниточке"], ["🐟", "золотую рыбку"],
  ["🏠", "картонный домик"], ["🎈", "маленький воздушный шар"], ["🥨", "крендель"], ["🦊", "лисёнка из фетра"], ["🍄", "расписной гриб"], ["🧦", "вязаный носок"], ["🗝", "старый ключ на удачу"],
];
/** y - год, который встречаем; n - игрушек всего; u - кто сколько и когда последний раз; l - последние; g - подарки розданы; c - день последней конфеты */
interface TreeState { y: number; n: number; u: Record<string, [n: number, day: string]>; l: { u: number; e: string }[]; g?: 1; c?: Record<string, string> }

/** Какой Новый год встречаем; null - не сезон. */
export function treeYear(now: number): number | null {
  const d = mskDay(now), y = Number(d.slice(0, 4)), md = d.slice(5);
  return md >= "12-20" ? y + 1 : md <= "01-10" ? y : null;
}
const midnight = (y: number) => Date.UTC(y, 0, 1) - MSK;
export const treeStage = (n: number) => TREE.stages.findLastIndex((x) => n >= x);

/** «30д текст», «2 недели …», «1 год …», «25.12 …» → когда вернуть и что. */
export function capsuleTime(raw: string, now: number): { at: number; t: string } | null {
  const s = raw.trim().replace(/^(?:на|через|до)\s+/i, "");
  const n = s.match(/^(\d{1,3})?\s*(дней|день|дня|дн|д|недель|недели|неделю|нед|месяцев|месяца|месяц|мес|года|год)(?![а-яё])[.,:]?\s*([\s\S]*)$/i);
  if (n) {
    const k = n[2].toLowerCase(), days = Number(n[1] ?? 1) * (k[0] === "д" ? 1 : k[0] === "н" ? 7 : k[0] === "м" ? 30 : 365);
    return { at: now + days * DAY, t: n[3].trim() };
  }
  const d = s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?[.,:]?\s*([\s\S]*)$/);
  if (!d) return null;
  const cur = new Date(now + MSK), at = (y: number) => Date.UTC(y, Number(d[2]) - 1, Number(d[1]), 9);
  let t = at(Number(d[3] ?? cur.getUTCFullYear()));
  if (new Date(t).getUTCDate() !== Number(d[1])) return null; // 31.02
  if (!d[3] && t <= now) t = at(cur.getUTCFullYear() + 1);
  return { at: t, t: d[4].trim() };
}
/** Метка капсулы в напоминаниях: по ней напоминание приходит письмом из прошлого. */
export const CAP_RE = /^\u2063cap (\d{4}-\d{2}-\d{2})\u2063([\s\S]*)$/;
const dmy = (d: string) => d.split("-").reverse().join(".");

export class Season {
  constructor(private d: {
    chat: ChatModule; store: Store; rng: Rng; now: () => number;
    turn<R>(peer: number, fn: (s: TreeState, t: TableRow<TreeState>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<TreeState>; r: R } | null>;
    week(back: number): { from: string; to: string }; title(peer: number): Promise<string>;
    pic(key: string): string | undefined;
  }) {}

  async command(m: IncomingMessage, text: string): Promise<View | null> {
    const low = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim(), peer = m.peer_id, u = m.from_id;
    if (/^(?:елка|наша елка|елка беседы|повесить игрушку|игрушка на елку)$/.test(low)) return this.tree(peer);
    if (/^(?:газета|газета беседы|свежая газета)$/.test(low)) return { ...(await this.paper(peer, true)), fresh: true };
    if (/^(?:итоги года|год беседы|наш год|итоги года беседы)$/.test(low)) return { ...(await this.year(peer)), fresh: true };
    if (/^капсула(?: времени)?$/.test(low)) return { text: "📦 Капсула времени\n\nНапишите: «капсула 30д привет из прошлого». Верну её сюда в назначенный день.\n\nМожно «2 недели», «6 месяцев», «год» или дату: «капсула 31.12 как мы встретим Новый год». Самое дальнее: год вперёд.", note: true };
    if (low.startsWith("капсула ")) return this.capsule(peer, u, text.trim().replace(/^\S+(?:\s+времени)?\s+/i, ""));
    return null;
  }

  // ---------------- ёлка ----------------

  async tree(peer: number): Promise<View> {
    const now = this.d.now(), y = treeYear(now);
    if (!y) return { text: "🎄 Ёлка беседы стоит с 20 декабря по 10 января. А пока игрушки лежат в коробке на чердаке." };
    let t = await this.d.store.tblGet<TreeState>(peer, "tree");
    if (!t || t.state.y !== y) {
      const eve = midnight(y) > now;
      t = await this.d.store.tblOpen<TreeState>(peer, "tree", { y, n: 0, u: {}, l: [], ...(eve ? {} : { g: 1 }) }, eve ? midnight(y) : midnight(y) + 10 * DAY);
    }
    return this.treeView(t.state);
  }

  private async treeView(s: TreeState, note = ""): Promise<View> {
    const st = treeStage(s.n), next = TREE.stages[st + 1], n = await this.d.chat.names(s.l.map((x) => x.u));
    const days = Math.ceil((midnight(s.y) - this.d.now()) / DAY);
    return {
      text: [
        "🎄 Ёлка беседы", "", `${TREE.names[st]}`, `🎀 Игрушек: ${s.n}${next ? `, до следующего наряда: ${next - s.n}` : ""}`, `👥 Украшали: ${Object.keys(s.u).length}`,
        ...(s.l.length ? ["", "Последние игрушки:", ...s.l.map((x) => `${x.e} ${tag(n, x.u)}`)] : []), "",
        s.g ? `🍬 Каждый день до 10 января с ёлки можно снять конфету: +${TREE.candy} 🎇` : `🎁 В полночь на 1 января под ёлкой будут подарки: ${TREE.gift} искр и ещё по ${TREE.perToy} за каждую вашу игрушку. ${days > 1 ? `Осталось дней: ${days}.` : "Уже совсем скоро!"}`,
        ...(note ? ["", note] : []),
      ].join("\n"),
      photo: this.d.pic(`tree_${st}`),
      kb: inline([[s.g ? btn.cb("🍬 Снять конфету", { a: "trC" }, "positive") : btn.cb("🎄 Повесить игрушку", { a: "trH" }, "positive")]]),
    };
  }

  async press(peer: number, u: number, a: string): Promise<View> {
    const day = mskDay(this.d.now()), y = treeYear(this.d.now());
    if (!y) throw new GameError("Ёлку уже убрали. Ждём следующего декабря!");
    const toy = TOYS[Math.floor(this.d.rng() * TOYS.length)];
    const r = await this.d.turn<"ok" | "day" | "late" | "early">(peer, (s) => {
      if (a === "trC") {
        if (!s.g) return { r: "early", save: false };
        if (s.c?.[u] === day) return { r: "day", save: false };
        s.c = { ...(s.c ?? {}), [u]: day };
        return { r: "ok" };
      }
      if (s.g || this.d.now() >= midnight(s.y)) return { r: "late", save: false };
      const me = s.u[u];
      if (me?.[1] === day) return { r: "day", save: false };
      s.u[u] = [(me?.[0] ?? 0) + 1, day];
      s.n++;
      s.l = [{ u, e: toy[0] }, ...s.l].slice(0, 5);
      return { r: "ok" };
    });
    if (!r) return this.tree(peer);
    if (r.r === "early") throw new GameError("Конфеты появятся после полуночи 1 января.");
    if (r.r === "late") throw new GameError("Игрушки вешали до Нового года. Напишите «ёлка», там теперь конфеты.");
    if (r.r === "day") return { text: "", snack: a === "trC" ? "Сегодня конфета уже была. Завтра ещё!" : "Сегодня вы игрушку повесили. Завтра ещё!" };
    if (a === "trC") {
      await this.d.store.sparkAdd(peer, u, TREE.candy);
      return { ...(await this.treeView(r.t.state)), snack: `🍬 Вкусно! +${TREE.candy} искр` };
    }
    const s = r.t.state, up = treeStage(s.n) > treeStage(s.n - 1);
    return { ...(await this.treeView(s, `${toy[0]} ${await this.d.chat.link(u)} вешает ${toy[1]}.${up ? `\n🎉 Новый наряд: «${TREE.names[treeStage(s.n)]}»!` : ""}`)), snack: "Красота!" };
  }

  /** Полночь: раздать подарки. После 10 января: убрать ёлку. */
  async treeEnd(t: TableRow<TreeState>): Promise<View | null> {
    const s = t.state;
    if (s.g) {
      await this.d.store.tblSave(t.id, t.version, s, true, Date.parse(t.until));
      return null;
    }
    const list = Object.entries(s.u).map(([u, [n]]) => ({ u: Number(u), n: TREE.gift + n * TREE.perToy }));
    s.g = 1;
    if (!(await this.d.store.tblSave(t.id, t.version, s, !list.length, midnight(s.y) + 10 * DAY))) return null;
    if (!list.length) return null;
    await this.d.store.sparkMany(t.peer_id, list);
    const best = [...list].sort((a, b) => b.n - a.n)[0], w = list.length;
    return {
      text: [`🎆 С Новым ${s.y} годом!`, "", "Под ёлкой нашлись подарки для каждого, кто её украшал.", `👥 Подарков: ${w}`, `🎁 Самый большой достался ${await this.d.chat.link(best.u, "dat")}: ${best.n} 🎇`, "", "Посмотреть свои: «искры». А на ёлке теперь конфеты, по одной в день."].join("\n"),
      photo: this.d.pic(`tree_${treeStage(s.n)}`), kb: inline([[btn.cb("🍬 Снять конфету", { a: "trC" }, "positive")]]),
    };
  }

  // ---------------- капсула времени ----------------

  private async capsule(peer: number, u: number, arg: string): Promise<View> {
    const now = this.d.now(), w = capsuleTime(arg, now);
    if (!w) throw new GameError("Не понял срок. Например: «капсула 30д привет из прошлого» или «капсула 31.12 текст».");
    if (w.at - now < DAY / 2) throw new GameError("Капсулу закапывают хотя бы на день.");
    if (w.at - now > 366 * DAY) throw new GameError("Самое дальнее: год вперёд.");
    const t = w.t.replace(/[@*\u2063]/g, "").replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1").trim();
    if (t.length < 3) throw new GameError("А что положить внутрь? Напишите текст после срока.");
    if (t.length > 400) throw new GameError(`Длинно: ${t.length} знаков, а влезает 400.`);
    if (SWEAR_RE.test(t)) throw new GameError("Давайте без ругани: капсулу откроют при всех.");
    try {
      await this.d.store.remindAdd(peer, u, new Date(w.at), `\u2063cap ${mskDay(now)}\u2063${t}`);
    } catch (e) {
      if (String((e as Error).message).includes("LIMIT")) throw new GameError("У вас уже 20 напоминаний и капсул. Лишние удаляют так: «напоминания».");
      throw e;
    }
    return { text: `📦 ${await this.d.chat.link(u)} закапывает капсулу времени.\n\nОткроем её ${dmy(mskDay(w.at))}. А что внутри, к тому дню все забудут.` };
  }

  // ---------------- газета ----------------

  /** Картинка-газета. cur - неделя ещё идёт. Не нарисовалась - придёт текстом. */
  async paper(peer: number, cur: boolean): Promise<View> {
    const w = this.d.week(cur ? 0 : 1), st = this.d.store;
    const [r, s, pair, q, title] = await Promise.all([st.weekReport(peer, w.from, w.to), st.weekSaga(peer, w.from, w.to), st.bondList(peer, null, 1), st.quoteGet(peer), this.d.title(peer)]);
    if (!r.msgs) return { kb: weekTabs("np", cur), text: "📰 Газете пока не о чем писать: на этой неделе тихо." };
    const p = pair[0], ids = [...r.top.map((t) => t.u), ...(p ? [Number(p.a), Number(p.b)] : []), ...(q ? [q.who] : [])], n = await this.d.chat.names([...new Set(ids)]);
    const nm = (id: number) => tag(n, id);
    const to = mskDay(Date.parse(w.to) - DAY), dates = `с ${dmy(w.from).slice(0, 5)} по ${dmy(to).slice(0, 5)}`;
    const top = r.top[0], heads: { h: string; t: string }[] = [
      ...(top ? [{ h: "Голос недели", t: `${nm(top.u)}: ${msgs(top.n)}. Редакция пробовала вставить слово, но не успела.` }] : []),
      ...(p && Number(p.xp) > 0 ? [{ h: "Самые близкие", t: `${nm(Number(p.a))} и ${nm(Number(p.b))}. ${STAGES[stageOf(Number(p.xp))][p.love ? 2 : 1]}. Соседи не удивлены.` }] : []),
      ...(q ? [{ h: "Сказано в беседе", t: `«${q.body.slice(0, 140)}» ${nm(q.who)}` }] : []),
      ...(s.loud && s.loud.n >= 20 ? [{ h: "Горячий день", t: `${dmy(s.loud.day).slice(0, 5)} беседа написала ${msgs(s.loud.n)}. О чём спорили, уже никто не помнит.` }] : []),
      ...(r.raids ? [{ h: "С заставы", t: `Отбито набегов: ${r.raids}. Чудища просят перерыв.` }] : []),
      ...(r.digs ? [{ h: "Находки", t: `Выкопано кладов: ${r.digs}. Ямы просим закапывать.` }] : []),
      ...(top ? [] : [{ h: "Тихая неделя", t: "Новостей мало. Зато все выспались." }]),
    ].slice(0, 5);
    const foot = `Сообщений: ${fmt(r.msgs)}, участников: ${r.users}`;
    const text = ["📰 Газета беседы", "", ...(cur ? ["Черновик: неделя ещё идёт."] : [`Неделя ${dates}`])];
    try {
      return { text: text.join("\n"), kb: weekTabs("np", cur), photo: await this.d.chat.upload(peer, await renderPaper({ title, dates, heads, foot })) };
    } catch (e) {
      console.error("paper", e);
      return { kb: weekTabs("np", cur), text: [...text, "", ...heads.flatMap((x) => [`▪ ${x.h}`, x.t, ""]), foot].join("\n") };
    }
  }

  // ---------------- итоги года беседы ----------------

  /** Год беседы одной картинкой: с какого дня бот с вами, с того и считаем. */
  async year(peer: number): Promise<View> {
    const now = this.d.now(), today = mskDay(now), y = Number(today.slice(0, 4)) - (today.slice(5) <= "01-31" ? 1 : 0), st = this.d.store, from = `${y}-01-01`, to = `${y + 1}-01-01`;
    const [r, s, pair, q, title, aw, rep] = await Promise.all([st.weekReport(peer, from, to), st.weekSaga(peer, from, to), st.bondList(peer, null, 1), st.quoteGet(peer), this.d.title(peer), st.awardTop(peer, `${from}T00:00:00Z`), st.chatTop(peer, "rep", 1)]);
    if (!r.msgs) return { text: "🎆 Итоги года подводить пока не по чему: сообщений ещё нет." };
    const p = pair[0], best = rep[0], n = await this.d.chat.names([...new Set([...r.top.map((t) => t.u), ...(p ? [Number(p.a), Number(p.b)] : []), ...(q ? [q.who] : []), ...(best ? [best.user_id] : [])])]);
    const nm = (id: number) => tag(n, id), top = r.top[0];
    const heads: { h: string; t: string }[] = [
      { h: "Голос года", t: `${nm(top.u)}: ${msgs(top.n)}.${r.top[1] ? ` Следом ${r.top.slice(1).map((t) => `${nm(t.u)} (${fmt(t.n)})`).join(" и ")}.` : ""}` },
      ...(p && Number(p.xp) > 0 ? [{ h: p.love ? "Пара года" : "Дружба года", t: `${nm(Number(p.a))} и ${nm(Number(p.b))}. ${STAGES[stageOf(Number(p.xp))][p.love ? 2 : 1]}.` }] : []),
      ...(aw ? [{ h: "Награда года", t: `«${aw.n}»: вручили ${aw.c} ${plural(aw.c, "раз", "раза", "раз")}.` }] : []),
      ...(best && best.rep > 0 ? [{ h: "Больше всех уважения", t: `${nm(best.user_id)}: репутация ${fmt(best.rep)}.` }] : []),
      ...(q ? [{ h: "Цитата года", t: `«${q.body.slice(0, 140)}» ${nm(q.who)}` }] : []),
      ...(s.loud ? [{ h: "Самый шумный день", t: `${dmy(s.loud.day)}: ${msgs(s.loud.n)}.` }] : []),
      ...(r.raids ? [{ h: "На заставе", t: `Отбито набегов: ${fmt(r.raids)}.` }] : []),
    ].slice(0, 7);
    const foot = `Сообщений: ${fmt(r.msgs)}, участников: ${r.users}`, text = [`🎆 ${y} год в нашей беседе`, "", "Считаю с того дня, как пришёл к вам."];
    try {
      return { text: text.join("\n"), photo: await this.d.chat.upload(peer, await renderPaper({ title, dates: `${y} год`, year: true, heads, foot })) };
    } catch (e) {
      console.error("year", e);
      return { text: [...text, "", ...heads.flatMap((x) => [`▪ ${x.h}`, x.t, ""]), foot].join("\n") };
    }
  }
}
