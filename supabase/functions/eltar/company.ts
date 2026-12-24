// Игры для компании: играть может любой участник беседы, герой не нужен.

import type { ChatModule } from "./chat.ts";
import { GameError, Rng } from "./engine.ts";
import type { TableRow } from "./chatlife.ts";
import { chatWord, dayNo } from "./riddles.ts";
import type { Store } from "./store.ts";
import { btn, Button, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const MIN = 60_000;
export const FUN = { minutes: 30, who: 6, prize: 0.3, daily: 5 };
type Kind = "who" | "tf" | "gs";
/** i - номер вопроса, v - голоса, c - между кем выбираем, h - открыто подсказок, w - слово и подсказки, win - кто угадал */
export interface FunState { g: Kind; i: number; v: Record<string, number>; c?: { u: number; n: string }[]; h?: number; w?: string; hs?: string[]; win?: number }

export const WHO = [
  "первым уснёт на ночном дежурстве", "заблудится в трёх соснах и скажет, что так короче", "подружится с драконом за один вечер", "съест припасы всего отряда", "откроет сундук с надписью «Не открывать»",
  "уговорит разбойников отдать награбленное", "опоздает на собственную свадьбу", "заговорит с незнакомцем первым", "найдёт клад и забудет, где", "приручит дикую козу",
  "напишет песню про эту беседу", "проспит конец света", "откроет таверну и станет её лучшим гостем", "спасёт всех и постесняется признаться", "перепутает соль с сахаром на пиру",
  "выиграет спор, даже если неправ", "уйдёт за хлебом и вернётся с приключениями", "разболтает тайну, потому что его не просили молчать", "наденет доспехи задом наперёд", "станет королём и отменит понедельники",
];
/** [утверждение, правда ли, пояснение] */
export const FACTS: [string, boolean, string][] = [
  ["У осьминога три сердца.", true, "Два гонят кровь через жабры, третье по всему телу."],
  ["Для ботаника банан это ягода.", true, "А вот клубника, наоборот, ягодой не считается."],
  ["Мёд может храниться годами и не портиться.", true, "В нём почти нет воды, и микробам там не выжить."],
  ["У жирафа в шее больше позвонков, чем у человека.", false, "Поровну, по семь. Просто у жирафа они длинные."],
  ["Сутки на Венере длиннее её года.", true, "Вокруг своей оси она поворачивается медленнее, чем облетает Солнце."],
  ["Отпечатки пальцев коалы похожи на человеческие.", true, "Их непросто различить даже под микроскопом."],
  ["Самое глубокое озеро на Земле это Байкал.", true, "Больше полутора километров до дна."],
  ["Каланы спят, держась за лапы.", true, "Так их не разносит течением."],
  ["Птенцы фламинго рождаются розовыми.", false, "Они серые. Розовеют потом, от еды."],
  ["Молния горячее поверхности Солнца.", true, "Воздух в ней раскаляется примерно до 30 тысяч градусов."],
  ["Вомбат оставляет помёт кубиками.", true, "Так он не скатывается с камней, которыми вомбат метит дом."],
  ["Белые медведи охотятся на пингвинов.", false, "Медведи живут на севере, пингвины на юге. Они не встречаются."],
  ["Страус в страхе прячет голову в песок.", false, "Он ложится на землю или убегает. А голову опускает к гнезду."],
  ["Китайскую стену видно с Луны простым глазом.", false, "Она слишком узкая, с Луны её не разглядеть."],
  ["Летучие мыши слепые.", false, "Видят они хорошо, а в темноте им помогает ещё и слух."],
  ["Память золотой рыбки длится три секунды.", false, "Рыбки помнят кормушку и звуки месяцами."],
  ["В горбах верблюда хранится вода.", false, "Там жир, запас еды на долгую дорогу."],
  ["Быка злит красный цвет.", false, "Красного он почти не различает, его злит движение."],
  ["Человек использует только десятую часть мозга.", false, "Работает весь мозг, просто не весь сразу."],
  ["Столица Австралии это Сидней.", false, "Канберра. Её построили, чтобы Сидней и Мельбурн не спорили."],
  ["У паука шесть ног.", false, "Восемь. Шесть у насекомых, а паук не насекомое."],
  ["В космосе не слышно звука.", true, "Звуку нужен воздух или другая среда, а там почти пусто."],
  ["Акула это млекопитающее.", false, "Это рыба. А вот кит и дельфин млекопитающие."],
  ["Алмаз и грифель карандаша состоят из одного вещества.", true, "И там, и там углерод, только уложен по-разному."],
  ["С Земли всегда видна одна и та же сторона Луны.", true, "Луна делает оборот вокруг себя ровно за один облёт Земли."],
  ["Эйфелева башня летом выше, чем зимой.", true, "Железо от тепла расширяется, набегает больше десяти сантиметров."],
  ["Молния не бьёт дважды в одно место.", false, "Бьёт, и в высокие башни попадает много раз в год."],
  ["Бамбук может вырасти почти на метр за сутки.", true, "Это одно из самых быстрых растений."],
  ["Киты дышат жабрами.", false, "Лёгкими. Поэтому они всплывают за воздухом."],
  ["В России одиннадцать часовых поясов.", true, "Когда в Калининграде утро, на Камчатке уже вечер."],
];
export const CROC_TITLE = "🐊 Крокодил";
export const CASE_TITLE = "🕵 Общее дело";
const TITLE: Record<Kind, string> = { who: "🎯 Кто из нас", tf: "🤔 Правда или ложь", gs: "🔎 Угадай слово" };
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[^а-я-]/g, "");

export class Company {
  constructor(private d: {
    store: Store; chat: ChatModule; rng: Rng; now: () => number;
    names(ids: number[]): Promise<Map<number, string>>;
    turn<R>(peer: number, fn: (s: FunState, t: TableRow<FunState>) => { r: R; save?: boolean; done?: boolean; until?: number }): Promise<{ t: TableRow<FunState>; r: R; done: boolean; saved: boolean } | null>;
    drop(peer: number, slot: string): Promise<void>;
    pay(u: number, peer: number): Promise<string>;
  }) {}
  private b(l: string, x: string, color?: "primary" | "positive" | "negative" | "secondary", i?: number): Button {
    return btn.cb(l, { a: "cf", x, ...(i === undefined ? {} : { i }) }, color);
  }

  /** Витрина: что можно сыграть прямо сейчас. Если игра идёт, показываем её. */
  async menu(peer: number): Promise<View> {
    const t = await this.d.store.tblGet<FunState>(peer, "fun");
    if (t && Date.parse(t.until) > this.d.now()) return { ...(await this.view(t)), fresh: true };
    return {
      text: ["🎉 Игры для компании", "Герой не нужен, играют все.", "", TITLE.who, "      голосуем, про кого это", "", TITLE.tf, "      верите или нет", "", TITLE.gs, "      три подсказки, ответ пишите в беседу", "", CASE_TITLE, "      у каждого своя улика, вора ищем вместе", "", CROC_TITLE, "      один объясняет слово, остальные угадывают"].join("\n"),
      kb: inline([[this.b(TITLE.who, "who", "primary")], [this.b(TITLE.tf, "tf", "primary")], [this.b(TITLE.gs, "gs", "primary")], [this.b(CASE_TITLE, "case", "primary"), this.b(CROC_TITLE, "croc", "primary")], [btn.cb("🎉 Ещё игры", { a: "pt", x: "menu" }, "positive")]]), priv: true,
    };
  }

  async start(peer: number, g: Kind): Promise<View> {
    const pick = (n: number) => Math.floor(this.d.rng() * n), st: FunState = { g, i: 0, v: {} };
    if (g === "who") {
      // с таким большим числом база просто перемешивает всех, кто писал за неделю, и ничего не запоминает на день
      const ids = (await this.d.store.dailyPick(peer, "fun", 1000)).slice(0, FUN.who);
      if (ids.length < 2) return { text: "🎯 Нужны хотя бы двое, кто писал в беседу за неделю.", snack: "Пока мало участников" };
      const n = await this.d.names(ids);
      Object.assign(st, { i: pick(WHO.length), c: ids.map((u) => ({ u, n: (n.get(u) ?? "Участник").slice(0, 10) })) });
    } else if (g === "tf") st.i = pick(FACTS.length);
    else {
      const w = chatWord(dayNo(this.d.now()), this.d.rng);
      Object.assign(st, { w: w.w, hs: w.h, h: 1 });
    }
    const t = await this.d.store.tblOpen<FunState>(peer, "fun", st, this.d.now() + FUN.minutes * MIN);
    if (t.started && g === "gs") await this.d.chat.extra.setExt(peer, { fg: 1 });
    return { ...(await this.view(t)), fresh: true, ...(t.started ? {} : { snack: "Сначала закончим эту игру" }) };
  }

  private async view(t: TableRow<FunState>): Promise<View> {
    const s = t.state, n = Object.keys(s.v).length, base = { card: `fun:${t.id}`, until: Date.parse(t.until) };
    const end = this.b("🏁 Итог", "end", n ? "positive" : "secondary", t.id);
    if (s.g === "who") {
      const c = s.c!.map((x, i) => btn.cb(x.n, { a: "cf", x: "v", i: t.id, k: i }, "primary"));
      return { ...base, text: [TITLE.who, "", `Кто из нас ${WHO[s.i]}?`, "", `🗳 Голосов: ${n}`, "Передумали? Просто нажмите другое имя."].join("\n"), kb: inline([...[0, 2, 4].map((i) => c.slice(i, i + 2)).filter((r) => r.length), [end]]) };
    }
    if (s.g === "tf") {
      const b = (l: string, k: number, color: "positive" | "negative") => btn.cb(l, { a: "cf", x: "v", i: t.id, k }, color);
      return { ...base, text: [TITLE.tf, "", `💬 ${FACTS[s.i][0]}`, "", `🗳 Ответили: ${n}`, "Ответ один, менять нельзя."].join("\n"), kb: inline([[b("✅ Правда", 1, "positive"), b("❌ Ложь", 0, "negative")], [end]]) };
    }
    return {
      ...base, text: [TITLE.gs, "", ...s.hs!.slice(0, s.h).map((h) => `💡 ${h}`), "", `Букв: ${s.w!.length}. Пишите ответ прямо в беседу.`].join("\n"),
      kb: inline([[...(s.h! < s.hs!.length ? [this.b("💡 Ещё", "hint", "primary", t.id)] : []), this.b("🏳 Сдаёмся", "end", "secondary", t.id)]]),
    };
  }

  async press(u: number, peer: number, x: string, id: number, k: number): Promise<View> {
    if (x === "who" || x === "tf" || x === "gs") {
      const old = await this.d.store.tblGet<FunState>(peer, "fun");
      if (old && Date.parse(old.until) <= this.d.now()) await this.end(old);
      return this.start(peer, x);
    }
    if (x === "menu") return this.menu(peer);
    if (x === "end") {
      const t = await this.d.store.tblGet<FunState>(peer, "fun");
      if (!t || t.id !== id) return { text: "", snack: "Эта игра уже закончилась" };
      if (t.state.g !== "gs" && !(String(u) in t.state.v)) return { text: "", snack: "Сначала ответьте сами" };
      if (t.state.g === "gs" && t.state.h! < t.state.hs!.length) return { text: "", snack: "Рано сдаваться: есть ещё подсказки" };
      return (await this.end(t)) ?? { text: "", snack: "Эта игра уже закончилась" };
    }
    if (x !== "v" && x !== "hint") throw new GameError("Кнопка устарела.");
    const r = await this.d.turn<string>(peer, (s, t) => {
      if (t.id !== id || Date.parse(t.until) <= this.d.now()) return { r: "Эта игра уже закончилась", save: false };
      if (x === "hint") {
        if (s.g !== "gs" || s.h! >= s.hs!.length) return { r: "Подсказок больше нет", save: false };
        s.h!++;
        return { r: "" };
      }
      if (s.g === "gs" || !(s.g === "tf" ? k === 0 || k === 1 : s.c?.[k])) return { r: "Кнопка устарела", save: false };
      if (s.g === "tf" && String(u) in s.v) return { r: "Вы уже ответили", save: false };
      if (s.v[u] === k) return { r: "Ваш голос уже здесь", save: false };
      s.v[u] = k;
      return { r: "Голос принят" };
    });
    if (!r) return { text: "", snack: "Эта игра уже закончилась" };
    if (!r.saved) return { text: "", snack: r.r };
    return { ...(await this.view(r.t)), ...(r.r ? { snack: r.r } : {}) };
  }

  /** Сообщение беседы во время «Угадай слово». */
  async onText(u: number, peer: number, raw: string): Promise<View | null> {
    const w = norm(raw.trim());
    if (raw.length > 40 || w.length < 2 || !(await this.d.chat.extra.ext(peer)).fg) return null;
    const r = await this.d.turn<boolean>(peer, (s, t) => {
      if (s.g !== "gs" || Date.parse(t.until) <= this.d.now() || norm(s.w!) !== w) return { r: false, save: false };
      s.win = u;
      return { r: true, done: true };
    });
    return r?.done ? this.result(r.t) : null;
  }

  /** Закончить и показать итог. null - уже закончили без нас. */
  async end(t: TableRow<FunState>): Promise<View | null> {
    const x = await this.d.turn<null>(t.peer_id, (_s, q) => ({ r: null, done: q.id === t.id, save: q.id === t.id }));
    return x?.done ? this.result(x.t) : null;
  }
  private async result(t: TableRow<FunState>): Promise<View> {
    const s = t.state, lines: string[] = [];
    if (s.g === "gs") await this.d.chat.extra.setExt(t.peer_id, { fg: null });
    await this.d.drop(t.peer_id, `fun:${t.id}`);
    if (s.g === "who") {
      const n = s.c!.map((c, i) => ({ n: c.n, k: Object.values(s.v).filter((v) => v === i).length })).sort((a, b) => b.k - a.k), top = n.filter((x) => x.k && x.k === n[0].k);
      lines.push(TITLE.who, "", `Кто из нас ${WHO[s.i]}?`, "");
      if (top.length) lines.push(`👑 ${top.map((x) => x.n).join(" и ")}!`, "", ...n.filter((x) => x.k).map((x) => `▫ ${x.n}: ${x.k}`));
      else lines.push("Никто не проголосовал. Загадочно.");
    } else if (s.g === "tf") {
      const [q, ok, why] = FACTS[s.i], good = Object.keys(s.v).filter((u) => s.v[u] === (ok ? 1 : 0)).map(Number), n = await this.d.names(good.slice(0, 10));
      lines.push(TITLE.tf, "", `💬 ${q}`, "", ok ? "✅ Это правда." : "❌ Это ложь.", `      ${why}`, "");
      lines.push(...(good.length ? [`🎯 Угадали: ${good.length} из ${Object.keys(s.v).length}`, ...good.slice(0, 10).map((u) => `▫ ${n.get(u)}`)] : ["Никто не угадал."]));
    } else {
      lines.push(TITLE.gs, "", `Ответ: ${s.w}`, "");
      if (s.win) {
        const pay = await this.d.pay(s.win, t.peer_id);
        lines.push(`🏆 Угадывает ${(await this.d.names([s.win])).get(s.win)}!`, ...(pay.startsWith("+") ? [`      ${pay}`] : []));
      } else lines.push("В этот раз никто не догадался.");
    }
    return { text: lines.join("\n"), kb: inline([[this.b("▶ Ещё раз", s.g, "positive"), this.b("🎉 Другая", "menu")]]), fresh: true };
  }
}
