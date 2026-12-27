// РП-действия беседы: «рп обнять» ответом, пересылкой или с @упоминанием. Тексты - rptext.ts и rptext2.ts.
// Свои команды бесед и счётчики - таблицы chat_rp и chat_rp_n.
import { own } from "./call.ts";
import type { Offers } from "./offers.ts";
import { closer, NEAR } from "./glue.ts";
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule, NameCase } from "./chat.ts";
import type { Rng } from "./engine.ts";
import { GameError } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";
import { book18Btn } from "./help.ts";
import { closest } from "./nav.ts";
import type { RpRow } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";
import { RP_GROUPS, RP_HOT } from "./rptext.ts";
import { RP_MORE, RP_MORE_HOT } from "./rptext2.ts";
import { RP_ALSO, RP_CALM, RP_HARSH, RP_SAME, RP_THIRD, RP_THIRD_HOT } from "./rptext3.ts";
import { RP_SHORT } from "./rpkor.ts";

export interface RpAct { words: string[]; emoji: string; to: string[]; solo: string[]; group: string }
const key = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

const parse = (group: string, rows: string): RpAct[] => rows.trim().split("\n").map((l) => {
  const [w, emoji, ...t] = l.split("|");
  return { words: w.split("/"), emoji, to: t.filter((x) => x.includes("#")), solo: t.filter((x) => !x.includes("#")), group };
});
const index = (l: RpAct[]) => new Map<string, RpAct>(l.flatMap((a) => a.words.map((w) => [key(w), a] as [string, RpAct])));
export const RP_LIST: RpAct[] = RP_GROUPS.flatMap(([group, , , rows]) => parse(group, `${rows.trim()}\n${(RP_MORE[group] ?? "").trim()}\n${(RP_THIRD[group] ?? "").trim()}`.trim()));
/** Раздел 18+: работает, пока администратор его не выключил. Его слова важнее обычных: «раздеть» станет другим. */
export const RP_HOT_LIST: RpAct[] = parse("hot", `${RP_HOT.trim()}\n${RP_MORE_HOT.trim()}\n${RP_THIRD_HOT.trim()}`);
const BY_WORD = index(RP_LIST), HOT_WORD = index(RP_HOT_LIST);
for (const [w, also] of Object.entries(RP_ALSO)) for (const a of also.split("|")) if (!HOT_WORD.has(a)) HOT_WORD.set(a, HOT_WORD.get(w)!);
const ALONE = new Set<string>();
for (const [w, same] of Object.entries(RP_SAME)) for (const s of same.split("|")) {
  const a = s.replace("!", ""), act = BY_WORD.get(w);
  if (s !== a) ALONE.add(a);
  if (act && !BY_WORD.has(a)) BY_WORD.set(a, act);
}
/** Обычные ответы в разговоре и слова других команд: такие действия работают только с припиской «рп». */
export const RP_ONLY = new Set(`скипидар|выгребная яма|на свалку|на помойку|в табло|в утиль|помои|какашка|чмо|завали|закрой рот|говно|бомж|мусор|понос|сопли|клизма|обоссаться|в карман|в жопу|пошел в жопу|пошёл в жопу|ты воняешь|жополиз|голая жопа|крапива|крапивой|туалетная бумага|подмышка|под мышку|в тапки|зассал|на горшок|подгузник|отрыжка|ершик|ёршик|вантуз|лошара|обосраться|обделаться|унижать|вонять|провонять|козявка|харчок|струсить|в навоз|слабительное|привет|пока|спасибо|жалко|рядом|люблю|замуж|в нос|язык|шутка|анекдот|мем|кринж|яд|словарь|взгляд|вопрос|совет|подарок|сюрприз|скучно|не знаю|вздох|ура|класс|лайк|дизлайк|осуждаю|тишина|такси|душ|школа|работа|на работу|кино|песня|поезд|машина|автобус|самолет|самолёт|лифт|интернет|звонок|ремонт|отпуск|футбол|карты|дурак|книга|сериал|магазин|экзамен|уроки|домашка|зарплата|аванс|ипотека|день рождения|понимаю|слушаюсь|фото|селфи|врач|доктор|собака|кот|пес|пёс|родители|командир|суд|драка|письмо|голосовое|удача|сердце|звезда|луна|температура|лекарство|быстро|по быстрому|всю ночь|сверху|сзади|ниже|пальцы|губа|шея|стол|на стол|на кухне|в лифте|на пляже|рубашка|туфли|ремень|игрушка|доставка|награда|наказание|лента|перо|намек|намёк|фантазия|марафон|плохая компания|приснилось|дыхание|эль|спать|есть|пить|ждать|молчать|думать|работать|играть|помочь|сказать|понять|знать|быть|жить|сказка|покормить|печенье|печенька|зелье|эликсир|цветы|свадьба|игнор|крокодил|ответить|рыбалка|гороскоп|барабаны|поход|таверна|кости|сундук|лошадь|осада|турнир|налог|ограбить|караван|торг|клад|загадка|ёлка|елка|наградить|в печали|плечо|рядом|ресторан|кафе|томат|шашлык|гусь|рэп|дура|носок|отстань|все равно|всё равно|мне все равно|мне всё равно|аниме|тусовка|спортик|медляк|близость|интим|финиш|пробка|хвостик|дрожь|втроем|втроём|валетом|вибратор|секс|порно|минет|куни|анал|69|раком|оргазм|соси|золотая рыбка|трогать`.split("|").map(key));
const VERB = /(?:ть|ться|чь|чься|ти|тись)$/, SPEECH = /^(?:бы|б|же|ли|не|надо|нужно|можно|нельзя|хочу|хочется|могу|буду|будем|пора|лень|или|и|а|но|это|что|как|его бы|тебя бы)(?=\s|$)/i;
/** Пожелания: после них можно добавить пару слов, «доброе утро, солнышко». */
const WISH = new Set("доброе утро|добрый день|добрый вечер|спокойной ночи|приятного аппетита|будь здоров|с днем рождения|с праздником|выздоравливай|добро пожаловать|удачи|счастливого пути|хорошей работы|хороших выходных|с легким паром|с новым годом".split("|"));
/** Без «рп»: ответом или пересылкой, и только если всё сообщение - действие. После глагола можно пару слов: «обнять с праздником». */
export function rpBare(text: string, hot: boolean): boolean {
  const s = text.trim();
  if (!s || s.length > 80 || /[?\n]/.test(s)) return false;
  const hit = rpFind(s, hot);
  if (!hit || (!hot && (hit.act.group === "rude" || hotOnly(s)))) return false;
  const said = key(s.split(/\s+/).slice(0, s.split(/\s+/).length - (hit.rest ? hit.rest.split(/\s+/).length : 0)).join(" ")).replace(/[.,!:;()]+$/, "");
  if (hit.rest && WISH.has(key(hit.act.words[0]))) return hit.rest.split(/\s+/).length <= 4 && !SPEECH.test(hit.rest);
  if (RP_ONLY.has(said) || (hit.rest && ALONE.has(said))) return false;
  return !hit.rest || (VERB.test(said.split(" ")[0]) && !SPEECH.test(hit.rest) && hit.rest.split(/\s+/).length <= 5);
}
const ownAct = (r: RpRow): RpAct => ({ words: [r.word], emoji: r.emoji, to: r.body.includes("#") ? [r.body] : [], solo: r.body.includes("#") ? [] : [r.body], group: r.hot ? "hot" : "own" });
/** Эти разделы живут под одним выключателем: «рп 18 выкл» и «рп 18 без меня». */
const adultAct = (a: RpAct) => a.group === "hot" || a.group === "rude";
const OFF_18 = "🔞 Раздел 18+ в этой беседе выключен. Администратор может включить: «рп 18 вкл».";
const MAX_TARGETS = 5, MAX_WORDS = 160;
const CASES: Record<string, NameCase> = { "": "acc", g: "gen", d: "dat", i: "ins", p: "abl" };
const SELF: Record<string, string> = { "": "себя", g: "себя", d: "себе", i: "собой", p: "себе" };
const ALL: Record<string, string> = { "": "всю беседу", g: "всей беседы", d: "всей беседе", i: "всей беседой", p: "всей беседе" };
const BOT: Record<string, string> = { "": "Летописца", g: "Летописца", d: "Летописцу", i: "Летописцем", p: "Летописце" };
const join = (l: string[]) => l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} и ${l[l.length - 1]}`;

/** Самое длинное название действия в начале строки. */
export function rpFind(s: string, hot = false): { act: RpAct; rest: string } | null {
  const w = s.trim().split(/\s+/);
  for (let n = Math.min(4, w.length); n > 0; n--) {
    const k = key(w.slice(0, n).join(" ")).replace(/[.,!?:;()]+$/, "");
    const act = (hot ? HOT_WORD.get(k) : undefined) ?? BY_WORD.get(k);
    if (act) return { act, rest: w.slice(n).join(" ") };
  }
  return null;
}
const LONG = new Map(Object.entries(RP_SHORT).map(([w, s]) => [s, w]));
/** Короткое слово действия: «рп обн» вместо «рп обнять». Без «рп» не работает, чтобы не путать с разговором. */
export const rpShort = (a: RpAct): string | null => RP_SHORT[`${a.group === "hot" ? "18 " : ""}${key(a.words[0])}`] ?? null;
function rpByShort(s: string): { act: RpAct; rest: string } | null {
  const w = s.trim().split(/\s+/), to = LONG.get(key(w[0] ?? "").replace(/[.,!?:;]+$/, ""));
  const act = to && (to.startsWith("18 ") ? HOT_WORD.get(to.slice(3)) : BY_WORD.get(to));
  return act ? { act, rest: w.slice(1).join(" ") } : null;
}
/** Слова раздела 18+, даже если они начинаются с обычного: «потрогать» можно, «потрогать за грудь» только там. */
const hotOnly = (s: string) => {
  const h = rpFind(s, true), o = rpFind(s);
  return h?.act.group === "hot" && (!o || h.rest.length < o.rest.length);
};

/** Разделы списка: восемь на десять групп, рядом 18+ и свои. */
export const RP_TABS: [key: string, label: string, groups: string[]][] = [
  ["warm", "🤗 Тепло", ["warm"]], ["food", "🍰 Угощения", ["food"]],
  ["love", "💞 Нежное", ["love"]], ["funny", "😜 Шалости", ["funny"]],
  ["fight", "👊 Драки", ["fight"]], ["talk", "🏠 Общение и быт", ["polite", "life"]],
  ["elt", "🎉 Магия", ["elt", "mage", "snow"]], ["rude", "💩 Гадости", ["rude"]],
];
const PAGE = 25, MAX_OWN = 50;
/** Есть ли в тексте слово, которое начинается с q: «кот» находит «котик», но не «скотч» */
const fromStart = (text: string, q: string) => ` ${key(text).replace(/[^а-яёa-z0-9]+/g, " ")}`.includes(` ${q}`);
/** В самих фразах ищем слово с коротким окончанием: «кот» находит «котом», но не «который» */
const inText = (text: string, q: string) => key(text).replace(/[^а-яёa-z0-9]+/g, " ").split(" ").some((w) => w.startsWith(q) && w.length <= q.length + 3) || (q.includes(" ") && fromStart(text, q));
const line = (a: RpAct) => `${lineOf(a)}${rpShort(a) ? ` · ${rpShort(a)}` : ""}`;
const lineOf = (a: RpAct) => `${a.emoji} ${a.words.filter((w, i) => a.words.findIndex((x) => key(x) === key(w)) === i).slice(0, 2).join(", ")}`;

/** Список действий: сначала разделы, внутри раздела - страницы. */
export function rpView(tab = "", hot = false, page = 0, own: RpRow[] = [], common: RpRow[] = []): View {
  const mine = own.filter((r) => !r.off && (hot || !r.hot));
  if (tab === "snow") tab = "elt"; // кнопки в старых сообщениях
  const tabs = RP_TABS.filter(([k]) => hot || k !== "rude"), t = tabs.find(([k]) => k === tab);
  if (!t && !(tab === "own" || (tab === "hot" && hot))) {
    const b = tabs.map(([k, l]) => btn.cb(l, { a: "rpl", t: k }));
    b.push(btn.cb(`✍ Свои: ${mine.length}`, { a: "rpl", t: "own" }, "positive"));
    if (hot) b.push(btn.cb("🔞 18+", { a: "rpl", t: "hot" }, "negative"));
    return {
      text: [
        `🎭 РП-действия: ${RP_LIST.filter((a) => hot || a.group !== "rude").length + (hot ? RP_HOT_LIST.length : 0) + mine.length}`, "",
        "Ответьте на сообщение или перешлите его:",
        "«рп обнять» или коротко «рп обн»", "«рп букет с праздником!»", "«рп обнять всех»", "«рп случайно»", "",
        "🔎 «рп найти торт» - поиск по списку",
        "⭐ «рп мои» - любимые и последние",
        "🏆 «рп топ» - неделя беседы",
        "🔢 «рп счёт» ответом - счёт между вами",
        "✍ «рп создать» - своя команда", "",
        "Выберите раздел:",
      ].join("\n"),
      kb: inline([0, 2, 4, 6, 8].map((i) => b.slice(i, i + 2)).filter((x) => x.length)),
    };
  }
  const rows = t ? RP_LIST.filter((a) => t[2].includes(a.group)).map(line) : tab === "hot" ? RP_HOT_LIST.map(line) : mine.map((r) => `${r.emoji} ${r.word}${r.hot ? " 🔞" : ""}`);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), n = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1);
  const nav = pages > 1 ? [[btn.cb("⬅ Назад", { a: "rpl", t: tab, n: (n + pages - 1) % pages }), btn.cb("Дальше ➡", { a: "rpl", t: tab, n: (n + 1) % pages })]] : [];
  return {
    text: [
      `${t ? t[1] : tab === "hot" ? "🔞 Только для взрослых" : "✍ Свои команды беседы"}${pages > 1 ? ` · ${n + 1} из ${pages}` : ""}`, "",
      ...(rows.length ? rows.slice(n * PAGE, (n + 1) * PAGE) : ["Пока ни одной."]), "",
      ...(tab === "own" ? [...(common.length ? [`🌍 И ещё ${common.length} из общей копилки: «рп общие»`, ""] : []), ...HOW_OWN] : tab === "hot" ? ["«рп 18 случайно» - пусть решит судьба", "Не хотите таких шуток о себе: «рп 18 без меня»", "Админ может убрать раздел: «рп 18 выкл»"] : ["Пишите «рп» и слово из списка."]),
    ].join("\n"),
    kb: inline([...nav, [...(tab === "hot" ? [book18Btn] : []), btn.cb("🎭 РП", { a: "rpl", t: "" }, "primary")]]),
  };
}

const HOW_OWN = [
  "Создать:",
  "«рп создать подкинуть = (кто) подкидывает (кого) до потолка»", "",
  "Имена склоняются по падежам:",
  "• (кто), (кого), (кому), (кем)",
  "• (чей), (у кого), (о ком)", "",
  "Перед словом можно поставить смайлик.",
  "Удалить: «рп удалить подкинуть»",
  "Пожаловаться: «рп жалоба подкинуть»",
  "Поделиться со всеми: «рп в копилку подкинуть»",
  "Сразу для всех бесед: «рп предложить»",
];
const PARTS: Record<string, string> = { "кто": "@", "кого": "#", "кому": "#d", "кем": "#i", "чей": "#g", "чья": "#g", "чье": "#g", "чьи": "#g", "у кого": "у #g", "о ком": "о #p" };
const LINK_RE = /https?:|www\.|[\p{L}\d]\.(?:ru|рф|com|net|org|me|cc|su|gg|link|site|online|shop|xyz|io)(?![\p{L}\d])/iu;
const EMOJI_RE = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})[\p{Emoji_Modifier}\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f]*)\s*/u;
/** Не для открытой стены группы. */
const LOOSE = /раздет|полапать|трусик|отшлёп|убить|зарезать|суицид|повесить/;
const RESERVED = /^(?:предложить|создать|добавить|удалить|убрать|свои|создавать|общие|копилка|общая копилка|в копилку|картинка|найти|поиск|искать|топ|рейтинг|мои|любимые|последние|счет|счетчик|кнопки|жалоба|случайно|случайное|рандом|команды|действия|список|помощь|пошлое|пошлые|18\+?)(?: |$)/;

/** «🎈 подкинуть = (кто) подкидывает (кого)» → слово, смайлик и шаблон. */
export function rpParse(s: string): { word: string; emoji: string; body: string } {
  const at = s.indexOf("=");
  if (at < 0) throw new GameError("Нужен знак «=»: слово слева, текст справа.\n«рп создать подкинуть = (кто) подкидывает (кого) до потолка»");
  let left = s.slice(0, at).trim(), emoji = "🎭";
  const e = left.match(EMOJI_RE);
  if (e) [emoji, left] = [e[1].slice(0, 16), left.slice(e[0].length)];
  const word = key(left);
  if (!/^[а-яa-z0-9][а-яa-z0-9 -]{1,23}$/.test(word) || word.split(" ").length > 4) throw new GameError("Слово команды: от 2 до 24 букв, не больше четырёх слов.");
  if (RESERVED.test(word)) throw new GameError("Это слово занято самим ботом, возьмите другое.");
  if (rpFind(word)?.rest === "" || rpFind(word, true)?.rest === "") throw new GameError(`«рп ${word}» уже есть в общем списке, возьмите другое слово.`);
  // deno-lint-ignore no-control-regex
  const raw = s.slice(at + 1).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069\u200b]/g, " ").replace(/\s+/g, " ").trim();
  if (raw.length < 5 || raw.length > 200) throw new GameError("Текст команды: от 5 до 200 знаков.");
  if (LINK_RE.test(raw) || /\[(?:id|club|public)\d+\|/.test(raw)) throw new GameError("Ссылки и упоминания в своих командах нельзя.");
  if (SWEAR_RE.test(raw) || SWEAR_RE.test(word)) throw new GameError("Без грубых слов, пожалуйста: этот текст буду писать я.");
  let body = raw.replace(/[@#*|\[\]]/g, "")
    .replace(/[({]\s*([а-яё ]+?)\s*[)}](?=([a-z])?)/gi, (x, p, lat) => PARTS[key(p)] ? PARTS[key(p)] + (lat ? " " : "") : x).trim();
  if (!body.includes("@")) body = `@ ${body}`;
  return { word, emoji, body };
}

/** Как увернуться от удара или шалости: @ - кто уворачивается, #g - от кого. */
const DODGE = [
  "@ ловко уворачивается от #g", "@ делает шаг в сторону. Мимо!", "@ прячется за Летописца", "@ исчезает в облаке дыма",
  "@ прикрывается подушкой от #g", "@ притворяется деревом. Помогает", "@ говорит #d: «Не сегодня»", "@ убегает, теряя тапки",
  "@ ставит щит. Дзынь!", "@ показывает #d язык и отскакивает",
];
/** Отказ от доброго: угощения, подарка, объятий, приглашения. */
const REFUSE = [
  "@ вежливо отказывается", "@ говорит #d: «Спасибо, но нет»", "@ качает головой: «Не сегодня»", "@ говорит #d: «Приятно, но не надо»",
  "@ разводит руками: «Давайте в другой раз»", "@ прикладывает руку к сердцу и отказывается", "@ отвечает #d: «Нет». Коротко и ясно",
  "@ делает вид, что не слышит. Это отказ", "@ пишет #d официальный отказ. С печатью",
];
/** Чем ответить кроме «В ответ»: от удара увернуться, от доброго отказаться, на вздох или «привет» второй кнопки нет. */
export function escapeOf(a: RpAct): "dodge" | "no" | null {
  const w = key(a.words[0]);
  if (a.group === "hot" || a.group === "own") return "no";
  if (RP_CALM.has(w)) return null;
  return a.group === "fight" || a.group === "rude" || a.group === "funny" || RP_HARSH.has(w) ? "dodge" : "no";
}
interface Shot { line: string; act: string; emoji: string; v: number }

export class RolePlay {
  constructor(private c: ChatModule, private rng: Rng, private groupId: () => Promise<number>) {}
  /** Весть владельцу бота о жалобе. */
  report: (text: string) => Promise<void> = () => Promise.resolve();
  /** общая копилка и картинки к действиям: подключает бот */
  pool?: Offers;

  async view(peer: number, tab: string, page = 0): Promise<View> {
    const hot = (await this.c.extra.ext(peer)).rp18 !== false;
    return rpView(tab, hot, page, tab === "" || tab === "own" || !RP_TABS.some(([k]) => k === tab) ? await this.c.store.rpList(peer) : [], tab === "own" ? await this.pool?.common() : []);
  }

  /** Кому: ответ, все пересланные (до пяти) или упоминания. */
  private targets(m: IncomingMessage, text: string): number[] {
    const ids = m.reply_message?.from_id ? [m.reply_message.from_id]
      : m.fwd_messages?.length ? m.fwd_messages.map((x) => x.from_id)
      : [...text.matchAll(/\[(id|club|public)(\d+)\||vk\.(?:com|ru)\/id(\d+)/g)].map((x) => x[3] ? Number(x[3]) : Number(x[2]) * (x[1] === "id" ? 1 : -1));
    return [...new Set(ids.filter((x) => !!x))].slice(0, MAX_TARGETS);
  }

  /** null - это не РП. */
  async command(m: IncomingMessage, text: string, inChat: boolean): Promise<View | null> {
    let low = key(text);
    const first = low.split(" ")[0];
    const bare = first !== "рп";
    if (bare) {
      if (!inChat) return null;
      const clean = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/\s+/g, " ").trim(), ids = this.targets(m, text);
      if (!ids.length || !rpBare(clean, true)) return null;
      const ext = await this.c.extra.ext(m.peer_id);
      if (ext.rpb === false || !rpBare(clean, ext.rp18 !== false)) return null;
      if (ids.every((x) => x < 0) && !VERB.test(first)) return null; // слово в ответ на вопрос бота
      text = `рп ${text}`;
      low = key(text);
    }
    if (!inChat) return { text: "🎭 РП-действия работают в беседах. Добавьте меня к друзьям и напишите там «рп»." };
    const hot = (await this.c.extra.ext(m.peer_id)).rp18 !== false;
    const mode = low.match(/^рп без приписки (вкл|выкл)$/);
    if (mode) {
      await this.c.need(m.peer_id, m.from_id, "settings");
      await this.c.extra.setExt(m.peer_id, { rpb: mode[1] === "выкл" ? false : null });
      return { text: mode[1] === "выкл" ? "🎭 Теперь действия работают только с припиской: «рп обнять»." : "🎭 Ответьте на сообщение и напишите просто «обнять»: приписка «рп» не нужна." };
    }
    if (/^рп(?: (?:команды|действия|список|помощь))?$/.test(low)) return this.view(m.peer_id, "");
    if (/^рп (?:18\+?|пошлое|пошлые)(?: (?:вкл|выкл|включить|выключить|без меня|со мной))?$/.test(low)) return this.adult(m, low, hot);
    const s = bare ? null : await this.service(m, text, low.slice(3), hot);
    if (s) return s;
    // упоминания и ссылки - это адресат, а не слова
    const body = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/(?:https?:\/\/)?vk\.(?:com|ru)\/id\d+/g, " ").replace(/\s+/g, " ").trim();
    const tail = body.split(" ").slice(1).join(" ");
    const said = tail.replace(/^18\+?\s+/, ""), only = said !== tail; // «рп 18 случайно»
    if (only && !hot) return { text: OFF_18, note: true };
    const ids = this.targets(m, text);
    const luck = /^(?:случайно|случайное|рандом)(?: |$)/.test(key(said));
    if (!hot && hotOnly(said)) return { text: OFF_18, note: true };
    let hit = rpFind(said, hot);
    if (luck) {
      const pool = (only ? RP_HOT_LIST : RP_LIST.filter((a) => a.group !== "rude")).filter((a) => ids.length ? a.to.length : a.solo.length);
      hit = { act: pool[Math.floor(this.rng() * pool.length)], rest: said.split(" ").slice(1).join(" ") };
    }
    if (!hit) {
      const own = await this.c.store.rpList(m.peer_id), k = key(said).replace(/[.,!?:;]+(?= |$)/g, "");
      const pick = (l: RpRow[]) => l.filter((r) => k === r.word || k.startsWith(`${r.word} `)).sort((x, y) => y.word.length - x.word.length)[0];
      const short = rpByShort(said), row = pick(own) ?? pick((await this.pool?.common()) ?? []);
      if (row?.off) return { text: "🎭 Эту команду скрыли по жалобам.", note: true };
      if (row) hit = { act: ownAct(row), rest: said.trim().split(/\s+/).slice(row.word.split(" ").length).join(" ") };
      else if (!bare && short) hit = short;
      else if (rpFind(said, true)) return { text: OFF_18, note: true };
      else {
        // «сделать массажик ножек»: ищем знакомое действие внутри фразы, потом опечатку в первом слове
        const parts = key(said).split(" "), inside = parts.slice(1, 6).map((_, i) => rpFind(parts.slice(i + 1).join(" "), hot)?.act).find((a) => !!a && a.words[0].length > 3);
        const typo = closest(parts[0] ?? "", [...BY_WORD.keys(), ...(hot ? HOT_WORD.keys() : []), ...own.filter((r) => !r.off && (hot || !r.hot)).map((r) => r.word)]);
        const near = inside?.words[0] ?? (typo && key(typo).slice(0, parts[0].length > 6 ? 3 : 2) === parts[0].slice(0, parts[0].length > 6 ? 3 : 2) ? typo : null);
        return { text: near ? `🎭 Такого действия нет. Может быть, «рп ${near}»?\nПоиск: «рп найти ${near.split(" ")[0]}»` : "🎭 Такого действия нет. Весь список: «рп».", note: true };
      }
    }
    const { act } = hit, word = key(act.words[0]);
    if (adultAct(act) && !hot) return { text: OFF_18, note: true };
    if (await this.isOff(m.peer_id, act)) return bare ? null : { text: "🎭 Это действие в беседе отключили.", note: true };
    let extra = hit.rest, all = false;
    if (/^(?:всех|всем|всеми)(?=$|[\s,.!])/i.test(extra)) { // «всех» важнее того, на чьё сообщение ответили
      [all, extra] = [true, extra.replace(/^\S+\s*/, "")];
      ids.length = 0;
    }
    if (act.group === "hot") {
      if (all) throw new GameError("Со всей беседой сразу? Выберите кого-то одного 😏");
      for (const id of ids) {
        if (id > 0 && id !== m.from_id && (await this.c.extra.no18(m.peer_id, id))) return { text: `🙅 ${await this.c.link(id)} не участвует в шутках 18+.`, note: true };
        if (id > 0 && id !== m.from_id && (await this.c.store.kinNear(m.peer_id, m.from_id, id))) return { text: "🙅 Вы родня. Для такого поищите кого-нибудь не из семейного древа.", note: true };
      }
    }
    if (act.group === "rude") for (const id of ids) {
      if (id > 0 && id !== m.from_id && (await this.c.extra.no18(m.peer_id, id))) return { text: `🙅 ${await this.c.link(id)} не участвует в грубых шутках.`, note: true };
    }
    for (const id of ids) if (await this.c.extra.barred(m.peer_id, m.from_id, id, word)) return { text: `🙅 ${await this.c.link(id)} просит не трогать.`, note: true };
    // слова автора: без упоминаний всей беседы и разметки ВК
    extra = extra.replace(/[@*]/g, "").replace(/[\[\]|]/g, "").replace(/^[\s,.:;-]+/, "").trim().slice(0, MAX_WORDS);
    const shot = await this.shoot(act, m.from_id, ids, all);
    const one = ids.length === 1 && ids[0] > 0 && ids[0] !== m.from_id ? ids[0] : 0;
    const n = await this.hit(m.peer_id, m.from_id, ids, shot.act);
    const said2 = extra ? `\n💬 «${own(extra)}»` : "", mark = one && (n === 10 || n === 25 || n === 50 || (n > 0 && n % 100 === 0)) ? `\n🔁 Уже ${n}-й раз!` : "";
    const buttons = one && act.to.length && extra.length <= 60 && !(await this.c.extra.ext(m.peer_id)).rpnk;
    const p = { a: "rpb", w: shot.act, v: shot.v, u: m.from_id, t: one, ...(extra ? { s: extra } : {}) };
    const esc = escapeOf(act);
    const photo = act.group === "hot" || (await this.c.extra.ext(m.peer_id)).rpic === false ? undefined : await this.pool?.pic(word);
    return {
      text: `${shot.line}${said2}${mark}`, plain: true, ...(photo ? { photo } : {}),
      ...(buttons ? { kb: inline([[btn.cb(`${act.emoji} В ответ`, { ...p, k: 1 }, "positive"), ...(esc ? [btn.cb(esc === "dodge" ? "💨 Увернуться" : "🙅 Отказаться", { ...p, k: 0 })] : [])]]) } : {}),
    };
  }

  private async isOff(peer: number, act: RpAct): Promise<boolean> {
    const off = (await this.c.extra.ext(peer)).off ?? [];
    return act.words.some((w) => off.includes(`рп ${key(w)}`)) || off.includes("рп");
  }
  private hit(peer: number, a: number, ids: number[], act: string): Promise<number> {
    const b = ids.filter((x) => x > 0);
    if (b.length === 1) closer(this.c.store, peer, a, b[0], NEAR.rp, this.c.clock());
    return this.c.store.rpHit(peer, a, b.length ? b : [0], act).catch((e) => (console.error("rpHit", e), 0));
  }

  /** Собрать строку действия. v - номер текста, чтобы повторить её после нажатия кнопки. */
  private async shoot(act: RpAct, from: number, ids: number[], all = false, v?: number): Promise<Shot> {
    const aimed = ids.length > 0 || all;
    const pool = aimed ? (act.to.length ? act.to : act.solo) : act.solo;
    if (!pool.length) throw new GameError(`Кого? Ответьте на сообщение или перешлите его: «рп ${act.words[0]}».`);
    const i = v !== undefined && pool[v] ? v : Math.floor(this.rng() * pool.length);
    return { line: `${act.emoji} ${await this.fill(pool[i], from, ids, all)}`, act: key(act.words[0]), emoji: act.emoji, v: i };
  }
  /** Действие вне беседы, для комментариев группы: без взрослого раздела и вольностей. null - такого нет. */
  async outside(text: string, from: number, to: number): Promise<string | null> {
    const act = rpFind(text, false)?.act;
    if (!act || LOOSE.test(act.words.join(" "))) return null;
    return (await this.shoot(act, from, to && to !== from ? [to] : [])).line;
  }
  private async fill(t: string, from: number, ids: number[], all = false): Promise<string> {
    const who: Record<string, string> = {};
    if (ids.length || all) for (const [, c] of t.matchAll(/#([gdip]?)(?![a-z])/g)) who[c] ??= all ? ALL[c] : await this.list(ids, from, c);
    const me = await this.c.link(from);
    return t.replace(/@|#([gdip]?)(?![a-z])/g, (x, c) => x === "@" ? me : who[c ?? ""] ?? "");
  }

  /** Кнопки под действием: ответить тем же, увернуться или отказаться. Только тот, кому оно адресовано. */
  async back(u: number, peer: number, p: Payload): Promise<View> {
    const from = Number(p.u), to = Number(p.t), w = String(p.w ?? "");
    if (u !== to) throw new GameError(u === from ? "Теперь ход за другой стороной 🙂" : "Эти кнопки не для вас 🙂");
    const hot = (await this.c.extra.ext(peer)).rp18 !== false;
    const row = rpFind(w, hot)?.rest === "" ? null : [...(await this.c.store.rpList(peer)), ...((await this.pool?.common()) ?? [])].find((r) => r.word === w && !r.off);
    const act = row ? ownAct(row) : rpFind(w, hot)?.act;
    if (!act || (adultAct(act) && !hot) || (await this.isOff(peer, act))) throw new GameError("Это действие в беседе отключили.");
    const was = await this.shoot(act, from, [to], false, Number(p.v) || 0);
    let line: string;
    if (Number(p.k)) {
      if (await this.c.extra.barred(peer, to, from, key(act.words[0]))) throw new GameError("Этот человек просит его не трогать.");
      if (adultAct(act) && (await this.c.extra.no18(peer, from))) throw new GameError("Этот человек не участвует в шутках 18+.");
      line = `↩ ${(await this.shoot(act, to, [from])).line}`;
      await this.hit(peer, to, [from], was.act);
    } else {
      const dodge = escapeOf(act) === "dodge", l = dodge ? DODGE : REFUSE;
      line = `${dodge ? "💨" : "🙅"} ${await this.fill(l[Math.floor(this.rng() * l.length)], to, [from])}`;
    }
    return { text: `${was.line}${p.s ? `\n💬 «${own(String(p.s))}»` : ""}\n${line}`, plain: true };
  }

  /** Служебные слова после «рп»: поиск, топ, свои команды. */
  private async service(m: IncomingMessage, text: string, low: string, hot: boolean): Promise<View | null> {
    const [cmd, ...more] = low.split(" "), rest = more.join(" "), peer = m.peer_id, u = m.from_id, store = this.c.store;
    const raw = text.trim().split(/\s+/).slice(2).join(" ");
    const show = (w: string) => rpFind(w, hot)?.act.emoji ?? "🎭";
    const open = (w: string) => hot || !HOT_WORD.has(w) || BY_WORD.has(w);
    const shared = await this.pool?.service(m, low);
    if (shared) return shared;
    if (/^(?:найти|поиск|искать)$/.test(cmd)) {
      const q = rest.replace(/[«»"]/g, "");
      if (q.length < 2) return { text: "🔎 Что ищем? Напишите слово: «рп найти торт» покажет все действия с тортом.", note: true };
      const hits = [...RP_LIST.filter((a) => hot || a.group !== "rude"), ...(hot ? RP_HOT_LIST : [])].map((a) => ({ a, r: a.words.some((w) => key(w).startsWith(q)) ? 0 : a.words.some((w) => fromStart(w, q)) ? 1 : [...a.to, ...a.solo].some((x) => inText(x, q)) ? 2 : 9 }))
        .filter((x) => x.r < 9).sort((x, y) => x.r - y.r).map((x) => line(x.a));
      const own = (await store.rpList(peer)).filter((r) => !r.off && (hot || !r.hot) && fromStart(r.word, q)).map((r) => `${r.emoji} ${r.word}`);
      const out = [...own, ...hits];
      return { text: out.length ? [`🔎 «${q.slice(0, 30)}»: нашлось ${out.length}`, "", ...out.slice(0, 20), ...(out.length > 20 ? ["", "Уточните слово, чтобы увидеть остальные."] : [])].join("\n") : `🔎 По слову «${q.slice(0, 30)}» ничего нет. Можно создать своё: «рп создать».`, note: true };
    }
    if (/^(?:топ|рейтинг)$/.test(cmd) && !rest) {
      const t = await store.rpTop(peer);
      if (!t.n) return { text: "🏆 На этой неделе РП-действий ещё не было. Начните: «рп обнять» ответом." };
      const n = await this.c.names([...t.who, ...t.got].map((x) => x.id).concat(t.pairs.flatMap((x) => [x.a, x.b])));
      const nm = (id: number) => n.get(id) ?? `id${id}`, med = ["🥇", "🥈", "🥉"], place = (i: number) => med[i] ?? "▫";
      return {
        text: [
          `🏆 РП-неделя беседы: ${t.n}`, "", "🎭 Чаще всего:", ...t.acts.filter((x) => open(x.act)).slice(0, 5).map((x) => `${show(x.act)} ${x.act}: ${x.n}`),
          "", "⚡ Активнее всех:", ...t.who.map((x, i) => `${place(i)} ${nm(x.id)}: ${x.n}`),
          ...(t.got.length ? ["", "💫 Больше всего внимания:", ...t.got.map((x, i) => `${place(i)} ${nm(x.id)}: ${x.n}`)] : []),
          ...(t.pairs.length ? ["", "👥 Пары недели:", ...t.pairs.map((x, i) => `${place(i)} ${nm(x.a)} и ${nm(x.b)}: ${x.n}`)] : []),
        ].join("\n"),
      };
    }
    if (/^(?:мои|любимые|последние)$/.test(cmd) && !rest) {
      const t = await store.rpMine(peer, u);
      if (!t.did && !t.got) return { text: "⭐ Вы ещё не пробовали. Ответьте кому-нибудь: «рп обнять».", note: true };
      return {
        text: ["⭐ Ваши РП-действия", "", `Сделано: ${t.did}`, `Получено: ${t.got}`,
          ...(t.fav.length ? ["", "❤ Любимые:", ...t.fav.filter((x) => open(x.act)).slice(0, 5).map((x) => `${show(x.act)} ${x.act}: ${x.n}`), "", "🕒 Последние:", ...t.last.filter(open).slice(0, 5).map((x) => `${show(x)} ${x}`)] : []),
        ].join("\n"), note: true,
      };
    }
    if (/^(?:счет|счетчик)$/.test(cmd)) {
      const id = this.targets(m, text)[0];
      if (!id || id < 0 || id === u) return { text: "🔢 С кем считаем? Ответьте на сообщение: «рп счёт».", note: true };
      const l = (await store.rpPair(peer, u, id)).filter((x) => open(x.act)), n = await this.c.names([u, id]);
      if (!l.length) return { text: `🔢 Между вами с ${await this.c.link(id, "ins")} пока ничего не было.`, note: true };
      const side = (a: number, b: number) => {
        const x = l.filter((r) => r.a === a);
        return x.length ? ["", `${n.get(a)} → ${n.get(b)}: ${x.reduce((s, r) => s + r.n, 0)}`, ...x.slice(0, 7).map((r) => `${show(r.act)} ${r.act}: ${r.n}`)] : [];
      };
      return { text: ["🔢 Кто кого сколько раз", ...side(u, id), ...side(id, u)].join("\n"), plain: true };
    }
    if (cmd === "свои" && (!rest || rest === "команды")) return this.view(peer, "own");
    if (cmd === "кнопки" && /^(?:вкл|выкл|включить|выключить)$/.test(rest)) {
      await this.c.need(peer, u, "settings");
      const on = !rest.startsWith("вык");
      await this.c.extra.setExt(peer, { rpnk: on ? null : true });
      return { text: on ? "🎭 Под РП-действиями снова есть кнопки: ответить тем же, увернуться или отказаться." : "🎭 Кнопок под РП-действиями больше не будет. Вернуть: «рп кнопки вкл»." };
    }
    if (cmd === "создавать" && /^(?:всем|админам)$/.test(rest)) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { rpall: rest === "всем" || null });
      return { text: rest === "всем" ? "✍ Теперь свои РП-команды могут создавать все участники." : "✍ Теперь свои РП-команды создают только администраторы." };
    }
    if (cmd === "создать" || (cmd === "добавить" && (!rest || rest.includes("=")))) {
      if (!rest) return { text: ["✍ Своя РП-команда", "", ...HOW_OWN].join("\n"), note: true };
      if (!(await this.c.extra.ext(peer)).rpall) await this.c.need(peer, u, "settings");
      const adult = /^18\+?\s+/.test(raw);
      if (adult && !hot) return { text: OFF_18, note: true };
      const r = rpParse(raw.replace(/^18\+?\s+/, ""));
      const res = await store.rpAdd(peer, r.word, r.emoji, r.body, adult, u, MAX_OWN);
      if (res === "dup") throw new GameError(`Команда «рп ${r.word}» в беседе уже есть. Сначала: «рп удалить ${r.word}».`);
      if (res === "full") throw new GameError(`В беседе уже ${MAX_OWN} своих команд. Удалите лишнюю: «рп свои».`);
      this.c.log(peer, u, 0, "rp", `создана «рп ${r.word}»`);
      const demo = (await this.fill(r.body, u, [])).replace(/ {2,}/g, " ");
      return { text: `✍ Готово: «рп ${r.word}»${adult ? " 🔞" : ""}\n${r.body.includes("#") ? "Ответьте кому-нибудь этими словами." : `${r.emoji} ${demo}`}`, plain: true };
    }
    if (cmd === "предложить") {
      if (!rest.includes("=")) return { text: ["🌍 Предложить действие для всех бесед", "", "«рп предложить подкинуть = (кто) подкидывает (кого) до потолка»", "", "Предлагать может любой. Каждое проверяют вручную.", "Имена по падежам: «рп создать» покажет как."].join("\n"), note: true };
      const adult = /^18\+?\s+/.test(raw);
      if (adult && !hot) return { text: OFF_18, note: true };
      return (await this.pool?.suggest(peer, u, rpParse(raw.replace(/^18\+?\s+/, "")), adult)) ?? null;
    }
    if (/^(?:удалить|убрать)$/.test(cmd) && rest) {
      const row = (await store.rpList(peer)).find((r) => r.word === rest);
      if (!row) return cmd === "убрать" ? null : { text: `✍ Своей команды «рп ${rest.slice(0, 30)}» в беседе нет. Список: «рп свои».`, note: true };
      if (row.author !== u) await this.c.need(peer, u, "settings");
      await store.rpDel(peer, row.word);
      this.c.log(peer, u, 0, "rp", `удалена «рп ${row.word}»`);
      return { text: `✍ Команда «рп ${row.word}» удалена.` };
    }
    if (cmd === "жалоба") {
      const r = rest ? await store.rpBad(peer, rest, u) : null;
      if (!r) return { text: "🚩 На какую команду? «рп жалоба слово». Список: «рп свои».", note: true };
      if (r.again) return { text: "🚩 Ваша жалоба уже учтена.", note: true };
      if (r.n === 1 || r.n === 3) {
        await this.report(`🚩 Жалоба на РП-команду беседы ${peer}\n\nСлово: ${r.word}\nТекст: ${r.body}\nАвтор: id${r.author}\nЖалоб: ${r.n}${r.off ? ", скрыта" : ""}\n\nУдалить: adm-rpdel ${r.id}`).catch((e) => console.error("rp report", e));
      }
      return { text: r.off ? "🚩 Команда скрыта: на неё пожаловались трое." : "🚩 Жалоба принята, спасибо.", note: true };
    }
    return null;
  }

  /** «рп 18»: список, включение администратором, отказ участника. */
  private async adult(m: IncomingMessage, low: string, hot: boolean): Promise<View> {
    if (/(без меня|со мной)$/.test(low)) {
      const no = low.endsWith("без меня");
      await this.c.extra.set18(m.peer_id, m.from_id, no);
      return { text: no ? "🙅 Хорошо, действия 18+ на вас больше не сработают. Вернуть: «рп 18 со мной»." : "🔞 Вы снова участвуете в шутках 18+.", note: true };
    }
    if (/вкл|выкл/.test(low)) {
      const on = !/выкл/.test(low);
      await this.c.need(m.peer_id, m.from_id, "settings");
      await this.c.extra.setExt(m.peer_id, { rp18: on ? null : false });
      return { text: on ? "🔞 Раздел 18+ включён. Он для бесед, где одни взрослые.\n\nСписок: «рп 18»\nНе участвовать: «рп 18 без меня»\nВыключить: «рп 18 выкл»" : "🔞 Раздел 18+ выключен." };
    }
    return hot ? this.view(m.peer_id, "hot") : { text: OFF_18, note: true };
  }

  private async list(ids: number[], me: number, c: string): Promise<string> {
    const gid = ids.some((x) => x < 0) ? await this.groupId().catch(() => 0) : 0;
    const n = await this.c.names(ids.filter((x) => x > 0 && x !== me), CASES[c]);
    const other = new Map<number, string>();
    for (const x of ids) if (x < 0 && -x !== gid) other.set(x, await this.c.club(x));
    return join(ids.map((x) => x === me ? SELF[c] : x > 0 ? `[id${x}|${(n.get(x) ?? `id${x}`).replace(/[\[\]|]/g, "")}]` : -x === gid ? BOT[c] : other.get(x)!));
  }
}
