// «помощь мут» - справка по одной команде, и чего людям у нас не хватило: слова, которые просили у других ботов.
// Пишем только само слово и сколько раз его просили: ни кто, ни где, ни остальной текст не хранится.
import type { View } from "./bot.ts";
import { ACCESS, rankName } from "./chat2.ts";
import { GameError } from "./engine.ts";
import { weekId } from "./event.ts";
import { habit } from "./habit.ts";
import { closest, norm } from "./nav.ts";
import { rpFind, type RpAct, rpShort } from "./rp.ts";
import { CMDS, type Row } from "./spravka.ts";
import { slug } from "./slug.ts";
import type { Store } from "./store.ts";
import { btn, inline, type Payload } from "./vk.ts";

export const SITE = "https://eltar.gitverse.site/";
const clean = (s: string) => norm(s).replace(/^эль, |^\//, "").replace(/[«»"!?.,]+$/g, "").replace(/\s+/g, " ").trim();

// слово → команда. В беседе и в личке одно слово может значить разное, поэтому словаря два
const index = (chat: boolean) => {
  const m = new Map<string, Row>(), put = (w: string, r: Row) => { if (w && !m.has(clean(w))) m.set(clean(w), r); };
  const rows = CMDS.filter((r) => (r[1] !== "igra") === chat);
  for (const r of rows) put(r[0], r);
  for (const r of rows) for (const w of [...r[3].flatMap((f) => f[0]), ...r[4], ...r[5]]) put(w, r);
  return m;
};
const CHAT = index(true), GAME = index(false);
/** Начала команд с примером: «мут 30м флуд» узнаём и по «мут». */
const HEADS = new Set([...CHAT.keys(), ...GAME.keys()].map((w) => w.split(" ")[0]));

export function findCmd(q: string, chat: boolean): Row | null {
  const w = clean(q), first = chat ? CHAT : GAME, second = chat ? GAME : CHAT;
  for (const x of [w, clean(habit(w))]) for (const m of [first, second]) {
    const r = m.get(x);
    if (r) return r;
  }
  return null;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const tell = (d: string) => cap(d.replace(/^ответом[,:] /, "ответом на сообщение: "));
const whose = (k?: string) => !k ? "" : k === "adm" || !ACCESS[k] ? " 🛡" : ACCESS[k].d ? ` 🛡${ACCESS[k].d}` : "";

function cmdView(r: Row, chat: boolean): View {
  const [name, part, id, forms, sho, syn] = r, inBook = part !== "igra", MAX = 7;
  const ranks = [...new Set(forms.map((f) => f[2]).filter((k): k is string => !!k && !!ACCESS[k]?.d).map((k) => ACCESS[k].d))].sort();
  const others = syn.filter((x) => /^[а-яё]/i.test(x)).slice(0, 5);
  return {
    text: [
      `❓ ${cap(name)}`, "",
      ...forms.slice(0, MAX).flatMap(([w, d, k]) => [`▫ «${w.slice(0, 3).join("», «")}»${whose(k)}`, `      ${tell(d)}`]),
      ...(forms.length > MAX ? [`И ещё ${forms.length - MAX} на странице команды.`] : []),
      ...(sho.length || others.length ? [""] : []),
      ...(sho.length ? [`⚡ Короче: ${sho.join(", ")}`] : []),
      ...(others.length ? [`🔁 То же самое: ${others.join(", ")}`] : []),
      ...(ranks.length ? ["", ...ranks.map((n) => `🛡${n} с ранга ${n} (${rankName(n)})`)] : []),
      ...(chat !== inBook ? ["", inBook ? "Это команда для беседы." : "Это команда игры: её пишут в сообщения сообщества."] : []),
    ].join("\n"),
    kb: inline([[btn.link("📖 Страница команды", `${SITE}komanda/${id}.html`)]]), priv: true,
  };
}
export const rpPage = (a: RpAct) => a.group === "hot" ? `${SITE}rp.html#rp-18` : `${SITE}rp/${slug(a.words[0])}.html`;
function rpHelp(a: RpAct): View {
  const w = a.words[0], also = a.words.slice(1).filter((x) => norm(x) !== norm(w)).slice(0, 5), s = rpShort(a);
  return {
    text: [`${a.emoji} Рп ${w}`, "", "Ответьте на сообщение и напишите:", `▫ «рп ${w}»`, ...(s ? [`▫ «рп ${s}», это короче`] : []), `▫ «рп ${w} с праздником!», если хотите добавить слова`,
      ...(also.length ? ["", `🔁 То же самое: ${also.join(", ")}`] : [])].join("\n"),
    kb: inline([[btn.link("📖 Страница действия", rpPage(a))]]), priv: true,
  };
}

const ASK = /^(?:помощь|справка|хелп|help|как работает)\s+(?:по команде\s+|по\s+|команда\s+)?(\S.{0,50})$/iu;
/** «помощь мут», «помощь рп обнять». null - спросили не так; hot - включён ли в беседе раздел 18+. */
export function helpOn(text: string, chat: boolean, hot = false): View | null {
  const q = text.trim().match(ASK)?.[1].trim();
  if (!q) return null;
  const rp = /^рп\s+/i.test(q), row = findCmd(q, chat);
  const act = rpFind(q.replace(/^рп\s+/i, ""), hot);
  if (row && !(rp && row[0] === "рп" && act && !act.rest)) return cmdView(row, chat);
  if (act && !act.rest) return rpHelp(act.act);
  const near = rp ? null : closest(clean(q), [...(chat ? CHAT : GAME).keys()]), r = near && findCmd(near, chat);
  return r ? cmdView(r, chat) : null;
}

// ---------------- чего не хватило ----------------

const OTHERS = /^(?:кай|ирис|iris|kai|сглыпа)[,!]?\s+(?=\S)/i;
const TALK = /^(?:ты|а|и|не|но|да|нет|что|кто|как|где|когда|почему|зачем|это|вот|ну|он|она|оно|они|мы|вы|я|мне|меня|тебя|тебе|ему|ей|там|тут|здесь|опять|снова|уже|еще|просто|привет|пока|спасибо|молчит|сломался|сломалась|работает|бот|у|в|на|с|за|по|из|от|до|для|был|была|было|будет|такой|такая|можно|надо|хочу)$/;
export class Missed {
  private seen = new Set<string>();
  private words: Record<string, string> = {};
  private at = 0;
  constructor(private st: Store, private now: () => number) {}

  /** Что просили у другого бота: обращение к нему по имени, «!слово», «.слово», «/слово» или упоминание чужой группы. */
  ask(raw: string, own: number): string | null {
    const s = raw.trim();
    if (!s || s.length > 120 || s.includes("\n")) return null;
    const club = s.match(/^\[(?:club|public)(\d+)\|[^\]]*\][\s,:]*(.*)$/i);
    if (club) return Number(club[1]) === own ? null : club[2].replace(/^[!./]/, "");
    if (OTHERS.test(s)) return s.replace(OTHERS, "").replace(/^[!./]/, "");
    return /^[!./](?=\p{L})/u.test(s) ? s.slice(1) : null;
  }
  /** Само слово, без людей, чисел и остального текста. Второе слово берём, только если оно из наших же команд. */
  word(said: string): string | null {
    const w = norm(said).replace(/[«»"!?.,:;]+/g, " ").trim().split(/\s+/);
    if (!/^[+-]?[а-я][а-я-]{1,19}$/.test(w[0] ?? "") || TALK.test(w[0])) return null;
    return w[1] && HEADS.has(w[1]) && !TALK.test(w[1]) ? `${w[0]} ${w[1]}` : w[0];
  }
  known(said: string): boolean {
    const w = clean(said).split(" ");
    if (HEADS.has(w[0]) || clean(habit(clean(said))) !== clean(said) || rpFind(said, true)) return true;
    return [1, 2, 3].some((n) => w.length >= n && (!!CHAT.get(w.slice(0, n).join(" ")) || !!this.words[w.slice(0, n).join(" ")]));
  }
  /** Слышим каждое сообщение беседы, в базу идём только за незнакомым словом. */
  async hear(peer: number, u: number, raw: string, own: number): Promise<void> {
    const s = this.ask(raw, own);
    if (!s || this.known(s)) return;
    await this.note(peer, u, s);
  }
  /** Одному человеку одно слово считаем раз в час. */
  async note(peer: number, u: number, said: string): Promise<void> {
    await this.load();
    const w = this.known(said) ? null : this.word(said), k = `${peer}:${u}:${w}:${Math.floor(this.now() / 3_600_000)}`;
    if (!w || this.seen.has(k)) return;
    if (this.seen.size > 3000) this.seen.clear();
    this.seen.add(k);
    await this.st.missAdd(w);
  }

  // ---------------- слова, которые владелец привязал к нашим командам ----------------

  private async load(force = false): Promise<void> {
    if (!force && this.now() - this.at < 60_000) return;
    this.at = this.now();
    try { this.words = JSON.parse((await this.st.kvGet("own_words")) || "{}"); } catch { this.words = {}; }
  }
  /** «репы» → «топ реп», если слово привязали. */
  async fix(text: string): Promise<string> {
    const w = clean(text).split(" ");
    if (CHAT.has(w[0]) || CHAT.has(w.slice(0, 2).join(" "))) return text; // своё слово: в базу не идём
    await this.load();
    for (const n of [2, 1]) {
      const to = w.length >= n && this.words[w.slice(0, n).join(" ")];
      if (to) return [to, ...text.trim().split(/\s+/).slice(n)].join(" ");
    }
    return text;
  }
  async bind(word: string, to: string): Promise<string> {
    const w = clean(word), t = to.trim().toLowerCase();
    if (!/^[а-я][а-я -]{1,29}$/.test(w)) throw new GameError("Слово пишите буквами: «adm-слово репы = топ реп».");
    const own = CHAT.get(w) ?? CHAT.get(w.split(" ")[0]);
    if (own) throw new GameError(`Слово «${w}» уже занято: это «${own[0]}».`);
    if (!findCmd(t, true) || !this.known(t)) throw new GameError(`Не знаю команды «${t}». Проверьте: «Эль, помощь ${t}» в беседе.`);
    await this.load(true);
    if (Object.keys(this.words).length >= 200 && !this.words[w]) throw new GameError("Своих слов уже 200. Сначала уберите лишние.");
    this.words[w] = t;
    await this.st.kvSet("own_words", JSON.stringify(this.words));
    return `🔗 Готово: «Эль, ${w}» теперь то же, что «${t}».\n\nУбрать: «adm-слово ${w} удалить»`;
  }
  /** «adm-слово репы = топ реп», «adm-слово репы удалить», «adm-слова». */
  async admin(body: string): Promise<View> {
    const set = body.match(/^(.+?)\s*=\s*(.+)$/), off = body.match(/^(.+?)\s+удалить$/i);
    if (set) return { text: await this.bind(set[1], set[2]) };
    await this.load(true);
    if (off) {
      const w = clean(off[1]);
      if (!this.words[w]) throw new GameError(`Слово «${w}» никуда не привязано.`);
      delete this.words[w];
      await this.st.kvSet("own_words", JSON.stringify(this.words));
      return { text: `🔗 Слово «${w}» убрано.` };
    }
    const now = await this.report(), mine = Object.entries(this.words);
    return { text: [now?.text ?? "📮 На этой неделе пока ничего не просили из того, чего у нас нет.", "", mine.length ? "🔗 Привязанные слова" : "🔗 Привязанных слов нет.", ...mine.map(([w, t]) => `• ${w}: ${t}`)].join("\n"), kb: now?.kb };
  }
  press(p: Payload): Promise<View> {
    return this.bind(String(p.w ?? ""), String(p.t ?? "")).then((text) => ({ text }));
  }

  // ---------------- письмо раз в неделю ----------------

  async report(): Promise<View | null> {
    await this.load();
    const l = (await this.st.missTop(20)).filter((x) => !this.known(x.word));
    if (!l.length) return null;
    const vocab = [...CHAT.keys()].filter((w) => !w.includes(" ") && w.length > 3);
    const near = l.map((x) => ({ ...x, to: closest(x.word.split(" ")[0], vocab) })), b = near.filter((x) => x.to).slice(0, 5);
    return {
      text: ["📮 Чего не хватило за неделю", "Эти слова писали в беседах другим ботам или мне, а у нас таких нет.", "",
        ...near.map((x) => `• ${x.word}: ${x.n}${x.to ? `, похоже на «${x.to}»` : ""}`), "",
        ...(b.length ? ["Кнопка сделает слово вторым именем нашей команды."] : []), "Привязать самому: «adm-слово репы = топ реп»"].join("\n"),
      kb: b.length ? inline(b.map((x) => [btn.cb(`🔗 ${x.word} = ${x.to}`.slice(0, 40), { a: "ms", w: x.word, t: x.to! })])) : undefined,
    };
  }
  /** По понедельникам после полудня. Пустой список не шлём. */
  async weekly(send: (v: View) => Promise<unknown>): Promise<string> {
    const wk = weekId(this.now()), d = new Date(this.now() + 3 * 3_600_000), was = await this.st.kvGet("miss_week");
    if (was === null) {
      await this.st.kvSet("miss_week", String(wk));
      return "";
    }
    if (Number(was) >= wk || (d.getUTCDay() === 1 && d.getUTCHours() < 12)) return "";
    const v = await this.report();
    if (v) await send(v);
    await this.st.kvSet("miss_week", String(wk));
    await this.st.missClear();
    return v ? "не хватило команд: список у владельца" : "";
  }
}
