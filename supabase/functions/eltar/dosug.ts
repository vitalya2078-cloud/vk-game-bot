// Раздел «Досуг»: слово дня, дело недели, пятнашки, дневник, привычки, письмо себе, сказка, гороскоп, деревушка, малыш.
// Работает и без героя: личные записи лежат в таблице me.

import { chOf, EPIC, EPIC_CH, EPIC_ENDS, EPIC_NAME, EPIC_OPEN, epicBack, epicGo, epicNew, epicOpen, epicOptions, EpicState, epicText } from "./epic.ts";
import { D } from "./delo.ts";
import { BABIES, BIG, HOMES, SIGNS, SKY, TALES_NIGHT, WEAR } from "./dosugtext.ts";
import { Duels, LinkKind } from "./duels.ts";
import { bump, GameError, Player, Rng } from "./engine.ts";
import { weekId } from "./event.ts";
import type { VictoryCard } from "./images.ts";
import { taleBook } from "./help.ts";
import { FIVE } from "./know.ts";
import { SWEAR_RE } from "./meta.ts";
import { mskDay, mskHour, questReward } from "./progress.ts";
import { QUIZZES } from "./quiz.ts";
import { dayNo, seedRng } from "./riddles.ts";
import type { Store } from "./store.ts";
import { bar, btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";
import { WORDS } from "./words.ts";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const DS = {
  tries: 6, waitMs: 15 * MIN, wordGold: 0.15, sagaGold: 0.8, caseGold: 0.5, habits: 5, letters: 5, note: 200, letter: 1500, days: 60,
  warmMs: 4 * HOUR, warmMax: 3, warm: 3, feedMs: 6 * HOUR, playMs: 3 * HOUR, wearEvery: 8,
};
export const DOSUG_WORDS: Record<string, string> = {
  "досуг": "zz", "слово дня": "zx:wd", "угадать слово": "zx:wd", "дело недели": "zx:bc", "пятнашки": "zx:pz", "игры с другом": "zx:gm", "с другом": "zx:gm", "морской бой": "zx:gk:sea", "крестики": "zx:gk:ttt", "дуэль знаний": "zx:gk:quiz",
  "дневник": "zx:di", "настроение": "zx:di", "привычки": "zx:hb", "письмо себе": "zx:ls", "сказка": "zx:tl", "сага": "zx:sg", "саги": "zx:sg", "сорок три фонаря": "zx:sg", "фонари": "zx:sg", "сказка на ночь": "zx:tl", "гороскоп": "zx:hs", "деревушка": "zx:vl", "деревня": "zx:vl", "малыш": "zx:bb", "итоги года": "zx:yr",
};
type Wait = "wd" | "di" | "hb" | "ls" | "hs" | "bn";
/** Личные записи человека. */
export interface Me {
  w?: { k: Wait; t: number; n?: number };
  wd?: { d: number; g: string[]; ok?: 1; s: number; b: number; n: number; l?: number };
  di?: Record<string, [number, string?]>;
  hb?: { id: number; n: string; d: string[]; c: number }[];
  hs?: string;
  bc?: { w: number; a: number; d: number }; bcN?: number;
  pz?: number;
  vl?: { t: number; w: number; h: number[]; l?: number };
  sg?: EpicState;
  bb?: { k: string; n: string; f: number; p: number; l: number; w: number };
}
export interface MeRow { data: Me; version: number; tale: boolean }

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();
let five: Set<string> | null = null;
const isFive = (w: string) => (five ??= new Set(WORDS.split(" ").filter((x) => x.length === 5))).has(w);
/** Слово дня: одно на всех, круг без повторов. */
export function wordOf(day: number): string {
  const r = seedRng(Math.floor(day / FIVE.length) + 77), l = FIVE.map((_, i) => i);
  for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  return FIVE[l[day % FIVE.length]];
}
/** 2 - буква на месте, 1 - есть, но не там, 0 - нет. Повторы считаются честно. */
export function marks(word: string, guess: string): number[] {
  const left: Record<string, number> = {}, out: number[] = [...guess].map((c, i) => (c === word[i] ? 2 : 0));
  [...word].forEach((c, i) => { if (out[i] !== 2) left[c] = (left[c] ?? 0) + 1; });
  [...guess].forEach((c, i) => { if (out[i] !== 2 && left[c]) { out[i] = 1; left[c]--; } });
  return out;
}
const SQ = ["⬜", "🟨", "🟩"], row = (w: string, g: string) => marks(w, g).map((x) => SQ[x]).join("");
/** Пятнашки 3×3: перемешиваем честными ходами, поэтому решение есть всегда. */
export const slide = (s: string, i: number): string | null => {
  const e = s.indexOf("0"), d = Math.abs(e - i);
  if (!(d === 3 || (d === 1 && Math.floor(e / 3) === Math.floor(i / 3)))) return null;
  const a = [...s];
  [a[e], a[i]] = [a[i], a[e]];
  return a.join("");
};
export function shuffled(rng: Rng): string {
  let s = "123456780", last = -1;
  for (let k = 0; k < 60 || s === "123456780"; k++) {
    const e = s.indexOf("0"), l = [e - 3, e + 3, e - 1, e + 1].filter((i) => i >= 0 && i < 9 && i !== last && slide(s, i));
    s = slide(s, l[Math.floor(rng() * l.length)])!;
    last = e;
  }
  return s;
}
const MOOD = ["😢", "🙁", "😐", "🙂", "😄"], WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const TREE = ["🌰 Семечко", "🌱 Росток", "🌿 Саженец", "🌳 Дерево", "🌳🌳 Роща", "🌲🌳🌲 Лес"], TREE_AT = [0, 3, 10, 30, 75, 150];
export const treeOf = (n: number): number => TREE_AT.filter((x) => n >= x).length - 1;
export const homeCost = (no: number, lvl: number): number => 4 + no * 3 + lvl * (6 + no * 2);
const STAGE: [number, string][] = [[0, "кроха"], [10, "непоседа"], [30, "любимец семьи"], [70, "почти взрослый"], [150, "мудрый друг"]];
const TERMS: [string, number][] = [["Через неделю", 7], ["Через месяц", 30], ["Через полгода", 182], ["Через год", 365]];
const ago = (ms: number) => { const m = Math.max(1, Math.ceil(ms / MIN)); return m < 60 ? `${m} мин.` : `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин.` : "."}`; };
/** Сколько тепла ждёт в деревушке. */
export const warmNow = (v: { t: number }, now: number): number => Math.min(DS.warmMax, Math.floor((now - v.t) / DS.warmMs));
/** Сколько крон берут мастера за единицу недостающего тепла. */
const HANDS = D.hands;
const plural = (n: number, a: string, b: string, c: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c}`;

export class Dosug {
  readonly duels: Duels;
  constructor(private c: {
    store: Store; now: () => number; rng: Rng; groupId(): Promise<number>;
    mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R }>;
    sendView(to: number, v: View): Promise<unknown>; name(u: number): Promise<string>;
    /** Кроны: + жители принесли, - мастерам; не хватает - отказ. */ crowns(u: number, n: number): Promise<void>;
    draw(peer: number, card: VictoryCard): Promise<string | undefined>;
  }) {
    this.duels = new Duels(c);
  }
  private b(l: string, x: string, color?: "primary" | "positive" | "negative", e: Record<string, string | number> = {}): Button {
    return btn.cb(l, { a: "zx", x, ...e }, color);
  }
  private hub = () => btn.cb("🎈 Забавы", { a: "zz" });
  private share = (link: string): Button => btn.link("📤 Поделиться", `https://vk.com/share.php?url=${encodeURIComponent(link)}`);
  private link = async (p: Player | null, tag: string) => `https://vk.me/club${await this.c.groupId()}?ref=${p?.num ? `r${p.num}-` : ""}${tag}`;
  private async me(u: number): Promise<Me> { return (await this.c.store.meGet(u))?.data ?? {}; }
  /** Перечитать, изменить, записать; если кто-то опередил, повторить. */
  private async edit<R>(u: number, fn: (m: Me, row: { tale: boolean }) => R): Promise<{ m: Me; r: R; tale: boolean }> {
    for (let i = 0; i < 5; i++) {
      const x = await this.c.store.meGet(u) ?? { data: {}, version: -1, tale: false }, t = { tale: x.tale }, r = fn(x.data, t);
      if (await this.c.store.meSave(u, x.data, x.version, t.tale)) return { m: x.data, r, tale: t.tale };
    }
    throw new GameError("Слишком быстро. Нажмите ещё раз.");
  }
  private async gold(u: number, p: Player | null, k: number): Promise<string[]> {
    if (!p) return [];
    const { r } = await this.c.mutate(u, (h) => { const g = Math.round(questReward(h.level).gold * k); h.gold += g; return g; });
    return [`🪙 Герою: +${fmt(r)}`];
  }
  private wait(u: number, k: Wait, n?: number) { return this.edit(u, (m) => { m.w = { k, t: this.c.now(), ...(n === undefined ? {} : { n }) }; }); }
  private year = (): number | null => { const d = new Date(this.c.now() + 3 * HOUR), y = d.getUTCFullYear(); return d.getUTCMonth() === 11 && d.getUTCDate() >= 15 ? y : d.getUTCMonth() === 0 ? y - 1 : null; };

  // ---------------- витрина ----------------

  async menu(u: number, p: Player | null): Promise<View> {
    const m = await this.me(u), now = this.c.now(), d = dayNo(now), wd = m.wd?.d === d ? m.wd : null, wordOn = !wd || (!wd.ok && wd.g.length < DS.tries), caseOn = m.bc?.w !== weekId(now), y = this.year();
    return {
      text: [
        "🎈 Забавы", "Без боёв и без спешки. Герой не нужен.", "", "🔤 Слово дня", `      ${wordOn ? "пять букв, шесть попыток" : wd!.ok ? "сегодня угадано" : "завтра новое"}`, "🕵 Дело недели", `      ${caseOn ? "каждый день новая улика" : "вы дали ответ"}`,
        "👥 С другом", "      морской бой, крестики, знания", "🔢 Пятнашки", "      соберите ряд от 1 до 8", "🏘 Деревушка", "      строить и знакомиться с жителями", "🐣 Малыш", "      кормить, играть, наряжать", "✨ Для себя", "      дневник, привычки, сказка на ночь", "🏮 Сага", "      большая история, где всё решаете вы",
        ...(y ? ["🎆 Итоги года", p ? `      ваш ${y} в Эльтаре` : `      ваш ${y} в Эльтаре, в «Для себя»`] : []),
      ].join("\n"),
      kb: inline([
        [this.b("🔤 Слово дня", "wd", wordOn ? "positive" : "primary"), this.b("🕵 Дело", "bc", caseOn ? "positive" : "primary")], [this.b("👥 С другом", "gm", "primary"), this.b("🔢 Пятнашки", "pz", "primary")],
        [this.b("🏘 Деревушка", "vl", "primary"), this.b("🐣 Малыш", "bb", "primary")], [this.b("✨ Для себя", "se", "primary"), ...(y && p ? [this.b("🎆 Итоги", "yr", "positive")] : [])], [this.b("🏮 Сага", "sg", "positive"), btn.cb("💼 Своё дело", { a: "bz" }, "positive")],
        ...(p ? [] : [[btn.cb("🎮 Начать игру", { a: "start" }, "positive")]]),
      ]),
    };
  }
  private self(hero: boolean): View {
    return {
      text: ["✨ Для себя", "", "📔 Дневник", "      настроение дня, видите только вы", "✅ Привычки", "      отмечайте, и дерево растёт", "⏳ Письмо себе", "      вернётся через неделю или год", "🌙 Сказка", "      на ночь, каждый день другая", "🌌 Гороскоп", "      по звёздам Эльтара", "🥠 Печенька", "      предсказание на день", "🔮 Тесты", "      кто вы и на кого похожи"].join("\n"),
      kb: inline([[this.b("📔 Дневник", "di", "primary"), this.b("✅ Привычки", "hb", "primary")], [this.b("⏳ Письмо", "ls", "primary"), this.b("🌙 Сказка", "tl", "primary")], [this.b("🌌 Гороскоп", "hs", "primary"), btn.cb("🥠 Печенька", { a: "luk" }, "primary")], [btn.cb("🔮 Тесты", { a: "qz" }, "primary"), ...(!hero && this.year() ? [this.b("🎆 Итоги", "yr", "positive")] : [])], [this.hub()]]),
    };
  }

  async open(u: number, p: Player | null, peer: number, x: string, q: Record<string, unknown>): Promise<View> {
    const n = Number(q.n ?? 0), i = Number(q.i ?? -1), s = String(q.s ?? ""), code = String(q.c ?? "");
    switch (x) {
      case "se": return this.self(!!p);
      case "stop": await this.edit(u, (m) => { delete m.w; }); return this.menu(u, p);
      case "wd": return this.word(u, p);
      case "pz": return this.puzzle(u, s, i, n);
      case "bc": return this.big(u);
      case "bcA": return this.bigAnswer(u, p, Number(q.w), i);
      case "di": return this.diary(u);
      case "diM": return this.mood(u, i);
      case "diX": return this.diaryWipe(u, n === 1);
      case "hb": return this.habits(u);
      case "hbN": return this.habitAsk(u);
      case "hbT": return this.habitTick(u, i);
      case "hbX": return this.habitDel(u, i);
      case "ls": return this.letter(u);
      case "lsN": return this.letterAsk(u, i);
      case "tl": return this.tale(u);
      case "tlS": return this.taleSub(u, n === 1);
      case "hs": return this.stars(u, p);
      case "hsN": return this.starsAsk(u);
      case "sg": return this.saga(u, p);
      case "sgP": return this.sagaPage(u, p);
      case "sgG": return this.sagaGo(u, p, String(q.k), i);
      case "sgM": return this.sagaMap(u);
      case "sgC": return this.sagaChapters(u);
      case "sgB": return this.sagaBack(u, p, i, n === 1);
      case "sgR": return this.sagaRing(u, i);
      case "sgQ": await this.edit(u, (m) => { if (m.sg) m.sg.q = 1; }); return { text: "🔕 Больше не зову. Сага ждёт по слову «сага», закладка на месте.", kb: inline([[this.b("🏮 Сага", "sg", "primary")]]) };
      case "sgI": return this.sagaPhoto(u, p, peer, i);
      case "vl": return this.village(u);
      case "vlG": return this.gather(u);
      case "vlB": return this.build(u, i, n);
      case "vlH": return this.hands(u, i, n, Number(q.c));
      case "vlV": return this.visit(u);
      case "bb": return this.baby(u);
      case "bbN": return this.babyNew(u, s);
      case "bbF": case "bbP": return this.babyCare(u, x === "bbF");
      case "bbW": return this.babyWear(u);
      case "yr": return this.yearView(u, p);
      case "yrP": return this.yearPhoto(p, peer);
      case "qzP": return this.quizPhoto(u, p, peer, String(q.t), i);
      case "gm": return this.duels.menu(u, p);
      case "gk": return this.duels.pick(String(q.k) as LinkKind);
      case "gn": return this.duels.create(u, p, String(q.k) as LinkKind, Number(q.z) === 1);
      case "gv": return this.duels.view(u, p, code, [], q.y === undefined ? -1 : Math.min(4, Math.max(0, Number(q.y))));
      case "gm1": return this.duels.move(u, p, code, i);
      case "gq": return this.duels.answer(u, p, code, n, Number(q.j));
      default: throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    }
  }

  // ---------------- ввод ----------------

  /** Обычное сообщение: null - мы его не ждали. */
  async input(u: number, p: Player | null, raw: string, cmd = false): Promise<View | null> {
    const m = await this.me(u), w = m.w, t = raw.replace(/\s+/g, " ").trim();
    if (!w || this.c.now() - w.t > (w.k === "ls" ? HOUR : DS.waitMs)) return null;
    const drop = () => this.edit(u, (m) => { delete m.w; });
    if (/^(отмена|отменить|стоп)$/i.test(t)) { await drop(); return this.menu(u, p); }
    if (w.k === "wd") return /^[а-яё]{5}$/i.test(t) && (!cmd || FIVE.includes(norm(t))) ? this.guess(u, p, norm(t)) : null; // остальные слова - обычные команды
    // ушли в другое место и пишут название раздела: это команда, а не запись в дневник
    if (cmd && w.k !== "ls") { await drop(); return null; }
    if (/^(меню|главная)$/i.test(t)) { await drop(); return this.menu(u, p); }
    // ждём дату или имя, а пишут «промокод ЕЛЬ»: это тоже команда
    if ((w.k === "hs" || w.k === "bn") && /^(ник|промокод|промо|уведомления) \S/i.test(t)) { await drop(); return null; }
    if (w.k === "di") return this.note(u, t);
    if (w.k === "hb") return this.habitNew(u, t);
    if (w.k === "ls") return this.letterSave(u, raw.trim(), w.n ?? 0);
    if (w.k === "hs") return this.starsSave(u, p, t);
    return this.babyName(u, t);
  }

  // ---------------- слово дня ----------------

  private async word(u: number, p: Player | null, pre: string[] = [], got?: Me): Promise<View> {
    const d = dayNo(this.c.now()), w = wordOf(d), m = got ?? await this.me(u), s = m.wd?.d === d ? m.wd : null, g = s?.g ?? [], no = Math.max(1, d - 20810), rows = g.map((x) => `${row(w, x)}  ${x.toUpperCase()}`);
    if (s?.ok || g.length >= DS.tries) {
      const link = await this.link(p, "slovo");
      if (m.w?.k === "wd") await this.edit(u, (m) => { delete m.w; });
      return {
        text: [...pre, `🔤 Слово дня №${no}`, "", ...rows, "", s?.ok ? `🎉 Угадано с ${g.length}-й попытки!` : `🌫 Это было слово «${w}».`, `🔥 Подряд: ${s!.s}, рекорд: ${s!.b}`, "", "Завтра новое слово. Друзьям, без подсказок:", `Слово дня №${no}: ${s?.ok ? g.length : "мимо"}/${DS.tries}`, ...g.map((x) => row(w, x)), `А ты? ${link}`].join("\n"),
        kb: inline([[this.share(link)], [this.hub()]]),
      };
    }
    if (!got) await this.wait(u, "wd");
    const miss = [...new Set(g.flatMap((x) => [...x].filter((c) => !w.includes(c))))].sort();
    return {
      text: [...pre, `🔤 Слово дня №${no}`, "", ...(g.length ? rows : ["Загадано слово из пяти букв. Пишите любое, я подскажу:", "🟩 буква на своём месте", "🟨 буква есть, но не здесь", "⬜ такой буквы нет"]), "", ...(miss.length ? [`Нет букв: ${miss.join(" ")}`] : []), `Осталось попыток: ${DS.tries - g.length}. Жду слово сообщением.`].join("\n"),
      kb: inline([[this.b("✖ Выйти", "stop")]]),
    };
  }
  private async guess(u: number, p: Player | null, w: string): Promise<View> {
    const d = dayNo(this.c.now()), ans = wordOf(d);
    if (!isFive(w)) return this.word(u, p, [`Слова «${w}» нет в моём словаре. Попытка не потрачена.`, ""]);
    const { m, r } = await this.edit(u, (m) => {
      const old = m.wd, s = m.wd = old?.d === d ? old : { d, g: [], s: old?.ok && old.d === d - 1 ? old.s : 0, b: old?.b ?? 0, n: old?.n ?? 0 };
      if (s.ok || s.g.length >= DS.tries) return "end";
      if (s.g.includes(w)) return "dup";
      s.g.push(w);
      m.w = { k: "wd", t: this.c.now() };
      if (w === ans) { s.ok = 1; s.s++; s.n++; s.b = Math.max(s.b, s.s); return "win"; }
      if (s.g.length >= DS.tries) s.s = 0;
      return "";
    });
    const pre = r === "dup" ? ["Это слово уже было.", ""] : r === "win" ? [...(await this.gold(u, p, DS.wordGold)), ""].slice(p ? 0 : 1) : [];
    return this.word(u, p, pre, m);
  }

  // ---------------- пятнашки ----------------

  private async puzzle(u: number, s: string, i: number, n: number): Promise<View> {
    const ok = /^[0-8]{9}$/.test(s) && new Set(s).size === 9;
    let bd = ok ? s : shuffled(this.c.rng), k = ok ? Math.max(0, Math.floor(n)) : 0;
    if (ok && i >= 0) {
      const x = slide(bd, i);
      if (!x) return { text: "", snack: "Двигается только соседняя с пустой" };
      [bd, k] = [x, k + 1];
    }
    if (bd === "123456780") {
      const { r } = await this.edit(u, (m) => { const was = m.pz; m.pz = Math.min(was ?? k, k); return was === undefined || k < was; });
      return { text: ["🔢 Пятнашки", "", `🎉 Собрано! Ходов: ${k}`, r ? "🏅 Это ваш рекорд." : `Рекорд: ${(await this.me(u)).pz}`].join("\n"), kb: inline([[this.b("🔄 Ещё раз", "pz", "positive")], [this.hub()]]) };
    }
    return {
      text: ["🔢 Пятнашки", "", "Соберите числа по порядку от 1 до 8, пустая клетка в конце.", "", `Ходов: ${k}`].join("\n"),
      kb: inline([...[0, 3, 6].map((r) => [0, 1, 2].map((c) => this.b(bd[r + c] === "0" ? "▫" : bd[r + c], "pz", bd[r + c] === "0" ? undefined : bd[r + c] === String(r + c + 1) ? "positive" : "primary", { s: bd, i: r + c, n: k }))), [this.b("🔄 Заново", "pz")]]),
    };
  }

  // ---------------- дело недели ----------------

  private async big(u: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), w = weekId(now), c = BIG[w % BIG.length], day = (new Date(now + 3 * HOUR).getUTCDay() + 6) % 7, n = Math.min(6, day + 1), m = await this.me(u), a = m.bc?.w === w ? m.bc : null;
    const open = a || day === 6;
    return {
      text: [...pre, `🕵 Дело недели: ${c.n.toLowerCase()}`, "", c.intro, "", "Улики:", ...c.clues.slice(0, open ? 6 : n).map((x, i) => `${i + 1}. ${x}`), "", ...(open ? [a ? a.a === c.ans ? `✅ Вы указали верно: ${c.who[c.ans]}` : `❌ Вы указали: ${c.who[a.a]}` : `Ответ: ${c.who[c.ans]}`, "", c.why, "", "Новое дело в понедельник."] : ["Подозреваемые:", ...c.who, "", "Ответ один и навсегда. Чем раньше раскроете, тем больше награда.", n < 6 ? "Завтра появится новая улика." : "Завтра всё раскроется."]), ...(m.bcN ? ["", `📁 Раскрыто дел: ${m.bcN}`] : [])].join("\n"),
      kb: inline(open ? [[this.hub()]] : [...[0, 2, 4].map((i) => c.who.slice(i, i + 2).map((x, k) => this.b(x.replace(/^(\S+) .*?(\S+)$/, "$1 $2"), "bcA", "primary", { w, i: i + k }))), [this.hub()]]),
    };
  }
  private async bigAnswer(u: number, p: Player | null, w: number, i: number): Promise<View> {
    const now = this.c.now(), c = BIG[w % BIG.length], day = (new Date(now + 3 * HOUR).getUTCDay() + 6) % 7;
    if (w !== weekId(now) || day === 6) return this.big(u, ["Это дело уже закрыто.", ""]);
    if (!c.who[i]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const { r } = await this.edit(u, (m) => {
      if (m.bc?.w === w) return "was";
      m.bc = { w, a: i, d: day };
      if (i !== c.ans) return "no";
      m.bcN = (m.bcN ?? 0) + 1;
      return "yes";
    });
    if (r === "was") return this.big(u, ["Ответ уже дан, менять нельзя.", ""]);
    return this.big(u, r === "yes" ? ["🎉 Дело раскрыто!", ...(await this.gold(u, p, DS.caseGold * (6 - day) / 6)), ""] : ["🌫 Увы, не тот человек.", ""]);
  }

  // ---------------- дневник ----------------

  private async diary(u: number, pre: string[] = []): Promise<View> {
    const m = await this.me(u), di = m.di ?? {}, now = this.c.now(), today = mskDay(now), t = di[today], days = Array.from({ length: 14 }, (_, i) => mskDay(now - (13 - i) * DAY)), have = days.filter((d) => di[d]);
    const line = (d: string) => { const x = di[d], wd = WD[new Date(`${d}T00:00:00Z`).getUTCDay()]; return `${wd} ${d.slice(8)}  ${x ? `${MOOD[x[0]]} ${"▮".repeat(x[0] + 1)}${"▯".repeat(4 - x[0])}${x[1] ? `  ${x[1].slice(0, 40)}${x[1].length > 40 ? "…" : ""}` : ""}` : "·"}`; };
    const last = Object.keys(di).sort().slice(-5), low = last.length === 5 && last.every((d) => di[d][0] <= 1);
    return {
      text: [
        ...pre, "📔 Дневник настроения", "Записи видите только вы.", "", ...(have.length ? [...days.slice(days.indexOf(have[0])).map(line), "", `В среднем за две недели: ${MOOD[Math.round(have.reduce((a, d) => a + di[d][0], 0) / have.length)]}`, ""] : []),
        ...(low ? ["Похоже, дни идут тяжёлые. Поговорите с тем, кому доверяете. Если тяжесть не уходит, врач тоже умеет помогать.", ""] : []), t ? `Сегодня: ${MOOD[t[0]]}. Можно дописать пару слов сообщением.` : "Как прошёл день?",
      ].join("\n"),
      kb: inline([MOOD.map((e, i) => this.b(e, "diM", t?.[0] === i ? "positive" : "primary", { i })), [...(Object.keys(di).length ? [this.b("🗑 Стереть всё", "diX")] : []), this.b("✨ Для себя", "se")]]),
    };
  }
  private async mood(u: number, i: number): Promise<View> {
    if (!(i >= 0 && i < 5)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const day = mskDay(this.c.now());
    await this.edit(u, (m) => {
      const di = m.di ??= {};
      di[day] = di[day]?.[1] ? [i, di[day][1]] : [i];
      for (const d of Object.keys(di).sort().slice(0, -DS.days)) delete di[d];
      m.w = { k: "di", t: this.c.now() };
    });
    return this.diary(u);
  }
  private async note(u: number, t: string): Promise<View> {
    const day = mskDay(this.c.now());
    await this.edit(u, (m) => { if (m.di?.[day]) m.di[day][1] = t.slice(0, DS.note); delete m.w; });
    return this.diary(u, ["✍ Записал.", ""]);
  }
  private async diaryWipe(u: number, sure: boolean): Promise<View> {
    if (!sure) return { text: "🗑 Стереть все записи дневника? Вернуть их будет нельзя.", kb: inline([[this.b("🗑 Да, стереть", "diX", "negative", { n: 1 }), this.b("📔 Дневник", "di", "primary")]]) };
    await this.edit(u, (m) => { delete m.di; delete m.w; });
    return this.diary(u, ["🗑 Дневник пуст.", ""]);
  }

  // ---------------- привычки ----------------

  private async habits(u: number, pre: string[] = []): Promise<View> {
    const l = (await this.me(u)).hb ?? [], now = this.c.now(), today = mskDay(now), sum = l.reduce((a, h) => a + h.c, 0), k = treeOf(sum), next = TREE_AT[k + 1];
    const streak = (d: string[]) => { let n = 0, t = d.includes(today) ? now : now - DAY; while (d.includes(mskDay(t))) { n++; t -= DAY; } return n; };
    return {
      text: [
        ...pre, "✅ Привычки", "", TREE[k], ...(next ? [`${bar(sum - TREE_AT[k], next - TREE_AT[k], 10)} ещё ${plural(next - sum, "отметка", "отметки", "отметок")}`] : []), "", ...(l.length ? l.flatMap((h) => [`${h.d.includes(today) ? "✅" : "▫"} ${h.n}`, `      подряд: ${streak(h.d)}, всего: ${h.c}`]) : ["Добавьте маленькое дело на каждый день: стакан воды, прогулка, десять страниц."]), "",
        "Пропустили день? Дерево не засохнет.",
      ].join("\n"),
      kb: inline([...l.map((h) => [this.b(`${h.d.includes(today) ? "✅" : "▫"} ${h.n}`.slice(0, 26), "hbT", h.d.includes(today) ? undefined : "positive", { i: h.id })]), [...(l.length < DS.habits ? [this.b("➕ Добавить", "hbN", "primary")] : []), ...(l.length ? [this.b("🗑 Убрать", "hbX")] : [this.b("✨ Для себя", "se")])]]),
    };
  }
  private async habitAsk(u: number): Promise<View> {
    await this.wait(u, "hb");
    return { text: "✅ Напишите привычку одним сообщением, до 22 знаков. Например: «10 минут чтения».", kb: inline([[this.b("✖ Отмена", "hb")]]) };
  }
  private async habitNew(u: number, t: string): Promise<View> {
    const n = t.slice(0, 22).trim();
    if (n.length < 2) return { text: "Слишком коротко. Напишите привычку словами, до 22 знаков." };
    const { r } = await this.edit(u, (m) => {
      const l = m.hb ??= [];
      delete m.w;
      if (l.length >= DS.habits) return false;
      l.push({ id: Math.max(0, ...l.map((h) => h.id)) + 1, n, d: [], c: 0 });
      return true;
    });
    return this.habits(u, [r ? `🌱 Добавлено: ${n}` : `Больше ${DS.habits} привычек за раз не удержать.`, ""]);
  }
  private async habitTick(u: number, id: number): Promise<View> {
    const day = mskDay(this.c.now()), { r } = await this.edit(u, (m) => {
      const h = m.hb?.find((x) => x.id === id);
      if (!h) throw new GameError("Этой привычки уже нет.");
      const was = treeOf(m.hb!.reduce((a, x) => a + x.c, 0));
      if (h.d.includes(day)) { h.d = h.d.filter((x) => x !== day); h.c--; return null; }
      h.d = [...h.d, day].slice(-60);
      h.c++;
      const k = treeOf(m.hb!.reduce((a, x) => a + x.c, 0));
      return k > was ? TREE[k] : null;
    });
    return this.habits(u, r ? [`🎉 Ваше дерево подросло: ${r}`, ""] : []);
  }
  private async habitDel(u: number, id: number): Promise<View> {
    const l = (await this.me(u)).hb ?? [];
    if (id < 0) return { text: "🗑 Какую привычку убрать? Её отметки тоже пропадут.", kb: inline([...l.map((h) => [this.b(h.n, "hbX", "negative", { i: h.id })]), [this.b("✅ Привычки", "hb", "primary")]]) };
    await this.edit(u, (m) => { m.hb = (m.hb ?? []).filter((h) => h.id !== id); });
    return this.habits(u);
  }

  // ---------------- письмо себе ----------------

  private async letter(u: number, pre: string[] = []): Promise<View> {
    const x = await this.c.store.selfInfo(u);
    return {
      text: [...pre, "⏳ Письмо себе", "", "Напишите себе будущему. Письмо придёт сюда же, в этот диалог, в выбранный срок.", "", ...(x.n ? [`✉ В пути: ${x.n}`, `      ближайшее ${x.next!.slice(8, 10)}.${x.next!.slice(5, 7)}.${x.next!.slice(0, 4)}`, ""] : []), "Когда вернуть?"].join("\n"),
      kb: inline([...[0, 2].map((k) => TERMS.slice(k, k + 2).map(([l], i) => this.b(l, "lsN", "primary", { i: k + i }))), [this.b("✨ Для себя", "se")]]),
    };
  }
  private async letterAsk(u: number, i: number): Promise<View> {
    if (!TERMS[i]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.wait(u, "ls", i);
    return { text: `⏳ ${TERMS[i][0]}. Напишите письмо одним сообщением, до ${DS.letter} знаков.\n\nО чём вы сейчас думаете? Чего ждёте? Что хочется напомнить?`, kb: inline([[this.b("✖ Отмена", "ls")]]) };
  }
  private async letterSave(u: number, raw: string, i: number): Promise<View> {
    if (raw.length < 5) return { text: "Слишком коротко. Напишите хотя бы пару слов." };
    if (raw.length > DS.letter) return { text: `Слишком длинно: ${raw.length} знаков, а помещается ${DS.letter}. Сократите и пришлите ещё раз.` };
    try {
      await this.c.store.selfAdd(u, raw, this.c.now() + TERMS[i][1] * DAY, DS.letters);
    } catch (e) {
      if (!/LS_MAX/.test((e as Error).message)) throw e;
      await this.edit(u, (m) => { delete m.w; });
      return this.letter(u, [`В пути уже ${DS.letters} писем. Дождитесь ближайшего.`, ""]);
    }
    await this.edit(u, (m) => { delete m.w; });
    return this.letter(u, [`✅ Запечатано. Вернётся ${TERMS[i][0].toLowerCase()}.`, ""]);
  }

  // ---------------- сказка на ночь ----------------

  private taleText(): string[] {
    const [n, t] = TALES_NIGHT[dayNo(this.c.now()) % TALES_NIGHT.length];
    return [`🌙 ${n}`, "", t, "", "Спокойной ночи."];
  }
  private async tale(u: number, pre: string[] = []): Promise<View> {
    const on = (await this.c.store.meGet(u))?.tale;
    return { text: [...pre, ...this.taleText()].join("\n"), kb: inline([[on ? this.b("🔕 Не присылать", "tlS", undefined, { n: 0 }) : this.b("🔔 Присылать в 21:00", "tlS", "positive", { n: 1 })], [this.b("✨ Для себя", "se")]]) };
  }
  private async taleSub(u: number, on: boolean): Promise<View> {
    await this.edit(u, (_m, r) => { r.tale = on; });
    return this.tale(u, [on ? "🔔 Буду приносить сказку каждый вечер в 21:00 мск." : "🔕 Больше не присылаю. Сказка всегда ждёт здесь.", ""]);
  }

  // ---------------- гороскоп ----------------

  private async stars(u: number, p: Player | null): Promise<View> {
    const m = await this.me(u);
    if (!m.hs) return this.starsAsk(u);
    const now = this.c.now(), d = dayNo(now), k = Number(m.hs.slice(3)) - 1, [e, n, about] = SIGNS[k], r = seedRng(d * 13 + k), pick = (l: string[]) => l[Math.floor(r() * l.length)], link = await this.link(p, "zvezdy");
    const bd = mskDay(now).slice(5) === `${m.hs.slice(3)}-${m.hs.slice(0, 2)}`;
    return {
      text: [...(bd ? ["🎂 С днём рождения! Сегодня звёзды светят для вас.", ""] : []), `${e} Ваш знак: ${n}`, `Вы ${about}.`, "", "На сегодня:", `☀ ${pick(SKY.day)}`, `💛 ${pick(SKY.heart)}`, `🍀 ${pick(SKY.luck)}, цвет: ${pick(SKY.color)}`, "", "Узнать знак друга:", `${e} По звёздам Эльтара я ${n}. А ты? ${link}`].join("\n"),
      kb: inline([[this.share(link)], [this.b("🗓 Другая дата", "hsN"), this.b("✨ Для себя", "se")]]),
    };
  }
  private async starsAsk(u: number): Promise<View> {
    await this.wait(u, "hs");
    return { text: "🌌 Гороскоп Эльтара\n\nНапишите день и месяц рождения, например 12.05. Год не нужен.", kb: inline([[this.b("✖ Отмена", "stop")]]) };
  }
  private async starsSave(u: number, p: Player | null, t: string): Promise<View> {
    const m = t.match(/^(\d{1,2})[.\/ ](\d{1,2})$/), d = Number(m?.[1]), mo = Number(m?.[2]);
    if (!m || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(2024, mo, 0)).getUTCDate()) return { text: "Не понял дату. Напишите день и месяц через точку: 12.05" };
    await this.edit(u, (x) => { x.hs = `${String(d).padStart(2, "0")}.${String(mo).padStart(2, "0")}`; delete x.w; });
    return this.stars(u, p);
  }

  // ---------------- сага ----------------

  private sagaDate = (ch: number) => { const d = new Date(EPIC_OPEN[ch - 1] + 3 * HOUR); return `${d.getUTCDate()} ${d.getUTCMonth() === 0 ? "января" : "декабря"}`; };
  private async saga(u: number, p: Player | null): Promise<View> {
    const s = (await this.me(u)).sg, now = this.c.now(), open = epicOpen(now), ch = s ? chOf(s.at) : 1, wait = !!s && ch > open, done = !!s && !!EPIC[s.at].end;
    if (!s) return {
      text: [`🏮 Сага «${EPIC_NAME}»`, "", "В Вересковом Броде каждый вечер горели сорок три фонаря. Сегодня не горит ни один.", "", "Фонарщика никто не помнит. Его дом стоит, чай на столе ещё тёплый, но имя знаете только вы.", "", "📖 Пять глав, два разных пути, одиннадцать концовок", "🧠 История помнит всё, что вы сделали", "🤝 Герой не нужен, боёв нет"].join("\n"),
      kb: inline([[this.b("📖 Начать сагу", "sgP", "positive")], [this.hub()]]),
    };
    return {
      text: [`🏮 Сага «${EPIC_NAME}»`, "", ...EPIC_CH.map((n, i) => `${i + 1 > open ? "🔒" : s.sv[i + 1] || !i ? "📖" : "▫"} ${i + 1}. ${i + 1 > open || s.sv[i + 1] || !i ? n : "ещё впереди"}${i + 1 > open ? `, ${this.sagaDate(i + 1)}` : ""}`), "", `🏁 Концовок найдено: ${s.ends.length} из ${EPIC_ENDS.length}`, done ? `Последняя: «${EPIC[s.at].end}»` : wait ? `Глава ${ch} откроется ${this.sagaDate(ch)} в 12:00 мск.` : `Закладка: глава ${ch}`].join("\n"),
      kb: inline([[done ? this.b("🔄 Пройти иначе", "sgC", "positive") : this.b(wait ? `🔔 Позвать на главу ${ch}` : "📖 Читать дальше", wait ? "sgR" : "sgP", "positive", wait ? { i: ch } : {})], [this.b("🗺 Пути", "sgM", "primary"), ...(done ? [] : [this.b("📑 Главы", "sgC", "primary")])], ...(done ? taleBook(now) : []), [p ? btn.cb("📚 Истории", { a: "tl" }) : this.hub()]]),
    };
  }
  private async sagaPage(u: number, p: Player | null, pre: string[] = [], got?: EpicState): Promise<View> {
    const s = got ?? (await this.edit(u, (m) => { m.sg ??= epicNew(); return m.sg; })).r, now = this.c.now(), ch = chOf(s.at), pg = EPIC[s.at];
    if (ch > epicOpen(now)) return {
      text: [...pre, `🏮 Глава ${ch}. ${EPIC_CH[ch - 1]}`, "", `Откроется ${this.sagaDate(ch)} в 12:00 мск. Всё, что вы решили, сохранено.`, "", "А пока можно вернуться и пойти другой дорогой: вторая глава у каждого пути своя."].join("\n"),
      kb: inline([[this.b(`🔔 Позвать на главу ${ch}`, "sgR", "positive", { i: ch })], [this.b("📑 Главы", "sgC", "primary"), this.b("🗺 Пути", "sgM", "primary")]]),
    };
    const first = s.at === s.sv[ch]?.at || s.at === "1s", head = first ? [`🏮 Глава ${ch}. ${EPIC_CH[ch - 1]}`, ""] : [];
    if (pg.end) {
      const k = EPIC_ENDS.findIndex((e) => e[0] === pg.end), link = await this.link(p, "saga");
      return {
        text: [...pre, epicText(s), "", `🏁 Концовка: «${pg.end}»`, `Найдено: ${s.ends.length} из ${EPIC_ENDS.length}`, "", `Друзьям: у меня сага кончилась так: «${pg.end}». А как будет у тебя? ${link}`].join("\n"),
        kb: inline([[this.b("🔄 Пройти иначе", "sgC", "positive")], [this.b("🗺 Пути", "sgM", "primary"), this.b("🖼 Картинкой", "sgI", "primary", { i: k })], ...taleBook(now), [this.share(link)]]),
      };
    }
    return { text: [...pre, ...head, epicText(s)].join("\n"), kb: inline(epicOptions(s).map(([i, l]) => [this.b(l, "sgG", "primary", { k: s.at, i })])) };
  }
  private async sagaGo(u: number, p: Player | null, from: string, i: number): Promise<View> {
    const { m, r } = await this.edit(u, (m) => { if (!m.sg) throw new GameError("Сначала откройте сагу."); return epicGo(m.sg, from, i, this.c.now()); });
    if (p && r.fresh) await this.c.mutate(u, (h) => { bump(h, "tale"); });
    const pre = [...r.notes, ...(r.fresh ? await this.gold(u, p, DS.sagaGold) : [])];
    return this.sagaPage(u, p, pre.length ? [...pre, ""] : [], m.sg);
  }
  private async sagaMap(u: number): Promise<View> {
    const s = (await this.me(u)).sg ?? epicNew(), all = Object.keys(EPIC).filter((k) => !EPIC[k].end), way = (n: string, t: (k: string) => boolean) => { const l = all.filter(t), g = l.filter((k) => s.seen.includes(k)).length; return [n, `      ${bar(g, l.length, 8)} ${g} из ${l.length}`]; };
    return {
      text: [
        "🗺 Пройденные пути", "", ...way("1. Город", (k) => k[0] === "1"), ...way("2. По реке", (k) => k.startsWith("2r")), ...way("2. Под башней", (k) => k.startsWith("2a")), ...way("3. Та сторона", (k) => k[0] === "3"), ...way("4. Вверх, к людям", (k) => k.startsWith("4u")), ...way("4. Вниз, к реке", (k) => k.startsWith("4d")), ...way("5. Мост", (k) => k[0] === "5"),
        "", "🏁 Концовки", ...EPIC_ENDS.map(([n, h]) => (s.ends.includes(n) ? `✅ ${n}` : `▫ ???  ${h}`)),
      ].join("\n"),
      kb: inline([[this.b("🏮 Сага", "sg", "primary")]]),
    };
  }
  private async sagaChapters(u: number): Promise<View> {
    const s = (await this.me(u)).sg ?? epicNew(), l = EPIC_CH.map((n, i) => [i + 1, n] as const).filter(([c]) => c === 1 || s.sv[c]);
    return { text: ["📑 С какой главы пойти?", "", "Начнёте с теми решениями, что были у вас тогда. Найденные концовки останутся.", "", ...l.map(([c, n]) => `${c}. ${n}`)].join("\n"), kb: inline([l.map(([c]) => this.b(String(c), "sgB", "primary", { i: c })), [this.b("🏮 Сага", "sg")]]) };
  }
  private async sagaBack(u: number, p: Player | null, ch: number, sure: boolean): Promise<View> {
    const s = (await this.me(u)).sg;
    if (s && !sure && !EPIC[s.at].end) return { text: `📑 Вернуться к началу главы ${ch}? Нынешняя закладка в главе ${chOf(s.at)} пропадёт.`, kb: inline([[this.b("📑 Да, вернуться", "sgB", "positive", { i: ch, n: 1 })], [this.b("📖 Читать дальше", "sgP", "primary")]]) };
    const { m } = await this.edit(u, (m) => { m.sg ??= epicNew(); epicBack(m.sg, ch); });
    return this.sagaPage(u, p, [], m.sg);
  }
  private async sagaRing(u: number, ch: number): Promise<View> {
    if (!(ch > 2 && ch <= EPIC_CH.length)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (ch <= epicOpen(this.c.now())) return this.sagaPage(u, null);
    await this.edit(u, (m) => { delete m.sg?.q; });
    await this.c.store.meRing(u, EPIC_OPEN[ch - 1]);
    return { text: `🔔 Договорились. Позову ${this.sagaDate(ch)}, как только глава откроется.`, kb: inline([[this.b("🗺 Пути", "sgM", "primary"), this.b("📑 Главы", "sgC", "primary")], [this.hub()]]) };
  }
  private async sagaPhoto(u: number, p: Player | null, peer: number, k: number): Promise<View> {
    const e = EPIC_ENDS[k];
    if (!e || !(await this.me(u)).sg?.ends.includes(e[0])) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return this.photo(peer, { head: e[0], sub: `Сага «${EPIC_NAME}»`, art: "fishing", color: 0xe9c478ff, foot: p?.name ?? await this.c.name(u) }, await this.link(p, "saga"), "А как закончится у тебя?");
  }
  /** Владельцу: где читают и где бросают. */
  async sagaStats(): Promise<string> {
    const s = await this.c.store.sagaStats(), n = s.all, pct = (k: number) => (n ? ` (${Math.round(k / n * 100)}%)` : "");
    return ["🏮 Сага: кто докуда дошёл", "", `Начали: ${n}`, ...[2, 3, 4, 5].map((c) => `Дошли до главы ${c}: ${s.ch[c] ?? 0}${pct(s.ch[c] ?? 0)}`), `Нашли хоть одну концовку: ${s.fin}${pct(s.fin)}`, ...(s.stop.length ? ["", "Где стоят дольше двух дней:", ...s.stop.map((x) => `• ${x.at}: ${x.n}, «${EPIC[x.at]?.t.slice(0, 50).replace(/\s+/g, " ")}…»`)] : []), ...(Object.keys(s.ends).length ? ["", "Концовки:", ...Object.entries(s.ends).sort((a, b) => b[1] - a[1]).map(([e, k]) => `• ${e}: ${k}`)] : [])].join("\n");
  }

  // ---------------- деревушка ----------------

  /** Что можно строить: новый дом и следующий уровень самого скромного. */
  private plans(h: number[]): { i: number; n: number; cost: number }[] {
    const out: { i: number; n: number; cost: number }[] = [];
    if (h.length < HOMES.length) out.push({ i: h.length, n: 1, cost: homeCost(h.length, 0) });
    const low = h.map((l, i) => ({ l, i })).filter((x) => x.l < 3).sort((a, b) => a.l - b.l || a.i - b.i)[0];
    if (low) out.push({ i: low.i, n: low.l + 1, cost: homeCost(low.i, low.l) });
    return out;
  }
  private async village(u: number, pre: string[] = []): Promise<View> {
    const now = this.c.now(), m = (await this.me(u)).vl ? await this.me(u) : (await this.edit(u, (m) => { m.vl ??= { t: now - DS.warmMs * DS.warmMax, w: 0, h: [1] }; })).m, v = m.vl!, w = warmNow(v, now), plans = this.plans(v.h);
    const map = Array.from({ length: Math.ceil(HOMES.length / 5) }, (_, r) => HOMES.slice(r * 5, r * 5 + 5).map((h, i) => (v.h[r * 5 + i] ? h.e : "🌱")).join(" "));
    return {
      text: [
        ...pre, "🏘 Ваша деревушка", "", ...map, "", `👥 Жителей: ${v.h.length} из ${HOMES.length}`, `🔆 Тепло: ${v.w}`, "", ...(w ? [`В домах скопилось тепло: +${w * DS.warm}`] : [`Новое тепло через ${ago(v.t + DS.warmMs - now)}`]), "",
        ...(plans.length ? ["Можно построить:", ...plans.map((x) => `${HOMES[x.i].e} ${HOMES[x.i].n}${x.n > 1 ? `, уровень ${x.n}` : ""}: ${x.cost} 🔆`)] : ["Всё построено. Осталось жить."]),
      ].join("\n"),
      kb: inline([[...(w ? [this.b("🔆 Собрать", "vlG", "positive")] : []), this.b("🚪 В гости", "vlV", "primary")], ...plans.map((x) => [this.b(x.n > 1 ? `⬆ ${HOMES[x.i].n}` : `🔨 ${HOMES[x.i].n}`, "vlB", v.w >= x.cost ? "positive" : undefined, { i: x.i, n: x.n })]), [this.hub()]]),
    };
  }
  private async gather(u: number): Promise<View> {
    const now = this.c.now(), { r } = await this.edit(u, (m) => {
      const v = m.vl;
      const k = v ? warmNow(v, now) : 0;
      if (!v || !k) return null;
      v.t = k >= DS.warmMax ? now : v.t + k * DS.warmMs;
      v.w += k * DS.warm;
      return { w: k * DS.warm, c: 2 * k * v.h.reduce((s, x) => s + x, 0) };
    });
    if (r) await this.c.crowns(u, r.c);
    return this.village(u, r ? [`🔆 Собрано тепла: ${r.w}`, `💰 Жители принесли крон: ${r.c}`, ""] : []);
  }
  private async build(u: number, i: number, n: number, pay = 0): Promise<View> {
    const { r } = await this.edit(u, (m) => {
      const v = m.vl, x = v && this.plans(v.h).find((q) => q.i === i && q.n === n);
      if (!v || !x) return "Это уже построено.";
      const lack = Math.max(0, x.cost - v.w);
      if (lack * HANDS > pay) return lack;
      v.w = Math.max(0, v.w - x.cost);
      v.h[i] = n;
      return null;
    });
    if (pay && r) await this.c.crowns(u, pay);
    const h = HOMES[i];
    if (typeof r === "number") {
      return {
        text: [`${h.e} ${h.n}`, "", `Не хватает тепла: нужно ещё ${r} 🔆`, "", `Можно подождать или нанять мастеров. Они возьмут ${fmt(r * HANDS)} 💰 и построят сразу.`].join("\n"),
        kb: inline([[this.b(`🔨 Нанять: ${fmt(r * HANDS)} 💰`, "vlH", "positive", { i, n, c: r * HANDS })], [this.b("🏘 Деревушка", "vl", "primary")]]),
      };
    }
    if (r) return { text: "", snack: r };
    return this.village(u, [n > 1 ? `⬆ ${h.n} теперь ${n}-го уровня!` : `🎉 Новый житель: ${h.who}`, `«${h.say[n - 1]}»`, ""]);
  }
  /** Мастера: сначала берём кроны, не вышло - build вернёт. */
  private async hands(u: number, i: number, n: number, c: number): Promise<View> {
    if (!Number.isInteger(c) || c < HANDS || c > 100_000) return { text: "", snack: "Эта кнопка уже не работает. Откройте экран заново." };
    await this.c.crowns(u, -c);
    return this.build(u, i, n, c);
  }
  private async visit(u: number): Promise<View> {
    const { r } = await this.edit(u, (m) => {
      const v = m.vl;
      if (!v) return null;
      v.l = ((v.l ?? -1) + 1) % v.h.length;
      return { i: v.l, l: v.h[v.l] };
    });
    if (!r) return this.village(u);
    const h = HOMES[r.i];
    return {
      text: [`${h.e} ${h.n}, уровень ${r.l}`, "", `${h.who}:`, `«${h.say[Math.floor(this.c.rng() * r.l)]}»`, ...(r.l < 3 ? ["", "Улучшите дом, и житель расскажет новое."] : [])].join("\n"),
      kb: inline([[this.b("🚪 К соседу", "vlV", "primary"), this.b("🏘 Деревушка", "vl")]]),
    };
  }

  // ---------------- малыш ----------------

  private async baby(u: number, pre: string[] = []): Promise<View> {
    const b = (await this.me(u)).bb, now = this.c.now();
    if (!b) {
      const k = Object.entries(BABIES);
      return { text: ["🐣 Малыш", "", "Маленький друг, который ничего не требует. Не дерётся, не голодает до беды и всегда рад вам.", "", "Кого возьмёте?"].join("\n"), kb: inline([...[0, 2, 4].map((i) => k.slice(i, i + 2).map(([s, x]) => this.b(`${x.e} ${x.n}`, "bbN", "primary", { s }))), [this.hub()]]) };
    }
    const x = BABIES[b.k], st = STAGE.filter((q) => b.l >= q[0]).at(-1)!, nx = STAGE.find((q) => b.l < q[0]), f = b.f + DS.feedMs - now, pl = b.p + DS.playMs - now, wears = Math.min(WEAR.length, 1 + Math.floor(b.l / DS.wearEvery)), away = now - Math.max(b.f, b.p) > 2 * DAY;
    return {
      text: [
        ...pre, `${x.e} ${b.n}`, `${x.n}, ${st[1]}`, ...(b.w ? [`Носит: ${WEAR[b.w]}`] : []), "", `💛 Дружба: ${b.l}`, ...(nx ? [`${bar(b.l - st[0], nx[0] - st[0], 10)} дальше: ${nx[1]}`] : []), "",
        ...(away && !pre.length ? ["Он дремал и ждал вас. Как хорошо, что вы пришли!", ""] : []), f > 0 ? `🍎 Проголодается через ${ago(f)}` : "🍎 Не прочь перекусить", pl > 0 ? `🎾 Захочет играть через ${ago(pl)}` : "🎾 Хочет играть", ...(wears < WEAR.length ? ["", `Новый наряд при дружбе ${wears * DS.wearEvery}`] : []),
      ].join("\n"),
      kb: inline([[this.b("🍎 Покормить", "bbF", f > 0 ? undefined : "positive"), this.b("🎾 Поиграть", "bbP", pl > 0 ? undefined : "positive")], [...(wears > 1 ? [this.b("🎀 Нарядить", "bbW", "primary")] : []), this.hub()]]),
    };
  }
  private async babyNew(u: number, k: string): Promise<View> {
    if (!Object.hasOwn(BABIES, k)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.edit(u, (m) => {
      m.bb ??= { k, n: BABIES[k].n, f: 0, p: 0, l: 0, w: 0 };
      m.w = { k: "bn", t: this.c.now() };
    });
    return { text: `${BABIES[k].e} ${BABIES[k].n} уже у вас!\n\nКак его зовут? Напишите имя, до 14 букв.`, kb: inline([[this.b("🐣 Без имени", "bb")]]) };
  }
  private async babyName(u: number, t: string): Promise<View> {
    if (!/^[а-яёa-z][а-яёa-z \-]{0,13}$/i.test(t) || SWEAR_RE.test(t)) return { text: "Имя из букв, до 14 знаков. Попробуйте ещё раз." };
    await this.edit(u, (m) => { if (m.bb) m.bb.n = t; delete m.w; });
    return this.baby(u, [`💛 ${t}! Кажется, имя нравится.`, ""]);
  }
  private async babyCare(u: number, food: boolean): Promise<View> {
    const now = this.c.now(), rng = this.c.rng, { r } = await this.edit(u, (m) => {
      const b = m.bb;
      if (!b) throw new GameError("Сначала выберите малыша.");
      const left = (food ? b.f + DS.feedMs : b.p + DS.playMs) - now;
      if (left > 0) return { left };
      if (food) b.f = now; else b.p = now;
      b.l++;
      const l = BABIES[b.k][food ? "food" : "play"];
      return { say: `${b.n}: ${l[Math.floor(rng() * l.length)]}.`, dress: b.l % DS.wearEvery === 0 && b.l / DS.wearEvery < WEAR.length ? WEAR[b.l / DS.wearEvery] : "" };
    });
    if ("left" in r) return { text: "", snack: food ? `Ещё не голоден: ${ago(r.left!)}` : `Отдыхает: ${ago(r.left!)}` };
    return this.baby(u, [r.say!, ...(r.dress ? [`🎁 Новый наряд: ${r.dress}`] : []), ""]);
  }
  private async babyWear(u: number): Promise<View> {
    await this.edit(u, (m) => { if (m.bb) m.bb.w = (m.bb.w + 1) % Math.min(WEAR.length, 1 + Math.floor(m.bb.l / DS.wearEvery)); });
    return this.baby(u);
  }

  // ---------------- итоги года и картинки ----------------

  private yearLines(p: Player, m: Me): string[] {
    const c = p.data.c ?? {}, l: [string, number | undefined][] = [
      ["⚔ Побед над врагами", c.kills], ["👹 Повержено боссов", c.bosses], ["🕳 Пройдено подземелий", c.dungeon], ["🎣 Поймано рыбы", c.fish], ["🔨 Заточек в кузнице", c.forge], ["🧩 Разгадано загадок", c.riddle], ["📚 Концовок в историях", c.tale],
      ["🍲 Накормлено гостей", c.guest], ["🌻 Выращено цветов", c.flower], ["📋 Выполнено заданий", c.quests], ["🏅 Достижений", p.data.ach?.length], ["🔤 Угадано слов дня", m.wd?.n], ["🕵 Раскрыто дел", m.bcN],
    ];
    return l.filter((x) => (x[1] ?? 0) > 0).sort((a, b) => b[1]! - a[1]!).slice(0, 8).map(([n, k]) => `${n}: ${fmt(k!)}`);
  }
  private async yearView(u: number, p: Player | null): Promise<View> {
    const y = this.year();
    if (!y) return { text: "🎆 Итоги года открываются 15 декабря и ждут до конца января.", kb: inline([[this.hub()]]) };
    if (!p) return { text: "🎆 Итоги года считаю по герою, а его пока нет. Ещё есть время начать историю.", kb: inline([[btn.cb("🎮 Начать игру", { a: "start" }, "positive")]]) };
    const l = this.yearLines(p, await this.me(u)), link = await this.link(p, "itogi");
    return {
      text: [`🎆 ${p.name}: ${y} год в Эльтаре`, "", `⭐ Уровень героя: ${p.level}`, ...l, "", l.length > 3 ? "Славный год. Летописец исписал три пера." : "История только началась. Дальше будет больше.", "", `А как прошёл твой год? ${link}`].join("\n"),
      kb: inline([[this.b("🖼 Картинкой", "yrP", "positive")], [this.share(link)], [this.hub()]]),
    };
  }
  private async yearPhoto(p: Player | null, peer: number): Promise<View> {
    const y = this.year();
    if (!p || !y) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const c = p.data.c ?? {}, sub = [`Побед: ${fmt(c.kills ?? 0)}`, `боссов: ${fmt(c.bosses ?? 0)}`, ...(c.riddle ? [`загадок: ${fmt(c.riddle)}`] : [])].join(", ");
    return this.photo(peer, { head: `Мой ${y} год в Эльтаре`, sub, art: `cls_${p.cls}`, color: 0xe9c478ff, foot: `${p.name}, ${p.level} уровень` }, await this.link(p, "itogi"), "А как прошёл твой год?");
  }
  private async quizPhoto(u: number, p: Player | null, peer: number, id: string, k: number): Promise<View> {
    const q = QUIZZES.find((x) => x.id === id), r = q?.r[k];
    if (!q || !r) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    return this.photo(peer, { head: r[1], sub: `Тест «${q.n}»`, art: QUIZ_ART[id][k], color: 0xe9c478ff, foot: p?.name ?? await this.c.name(u) }, await this.link(p, `test_${id}`), "А ты кто?");
  }
  private async photo(peer: number, card: VictoryCard, link: string, ask: string): Promise<View> {
    const photo = await this.c.draw(peer, card).catch((e) => (console.error("dosug photo", e), undefined));
    if (!photo) throw new GameError("Картинка не получилась. Попробуйте чуть позже.");
    return { text: `${card.head}\n${card.sub}\n\n${ask} ${link}\n\nПерешлите это сообщение другу или на стену.`, photo, fresh: true, snack: "Картинка готова", kb: inline([[this.share(link)], [this.hub()]]) };
  }

  // ---------------- расписание ----------------

  /** Письма себе и вечерние сказки. */
  async tick(): Promise<string[]> {
    const now = this.c.now(), log: string[] = [], h = mskHour(now);
    const l = await this.c.store.selfDue(now, 30);
    for (const x of l) await this.c.sendView(x.user_id, { text: `⏳ Письмо от вас самих, ${x.at.slice(8, 10)}.${x.at.slice(5, 7)}.${x.at.slice(0, 4)}:\n\n${x.body}`, plain: true, kb: inline([[this.b("⏳ Ответить себе", "ls", "primary")]]) }).catch((e) => console.error("self letter", x.user_id, e));
    if (l.length) log.push(`письма себе: ${l.length}`);
    if (now >= EPIC_OPEN[2] && now < EPIC_OPEN.at(-1)! + 3 * DAY) {
      const ch = epicOpen(now);
      if (now < EPIC_OPEN[ch - 1] + DAY) await this.c.store.sagaCall(ch, now); // новую главу объявляем всем, кто начал сагу
      const r = await this.c.store.meRings(now, 60);
      for (const u of r) await this.c.sendView(u, { text: `🏮 Глава ${ch}. ${EPIC_CH[ch - 1]}\n\nДорога открыта. Фонарь пока горит.`, kb: inline([[this.b("📖 Читать дальше", "sgP", "positive")], [this.b("🔕 Больше не звать", "sgQ")]]) }).catch((e) => console.error("saga ring", u, e));
      if (r.length) log.push(`сага: позвали ${r.length}`);
    }
    if (h === 21 || h === 22) {
      const t = await this.c.store.talesDue(mskDay(now), 40);
      for (const u of t) await this.c.sendView(u, { text: this.taleText().join("\n"), kb: inline([[this.b("🔕 Не присылать", "tlS", undefined, { n: 0 })]]) }).catch((e) => console.error("tale", u, e));
      if (t.length) log.push(`сказки: ${plural(t.length, "письмо", "письма", "писем")}`);
    }
    return log;
  }
}
/** Картинка к каждому итогу теста: из уже нарисованных. */
export const QUIZ_ART: Record<string, string[]> = {
  who: ["fishing", "cls_rogue", "tavern", "pet_owl", "cls_ranger", "quests"],
  pet: ["pet_cat", "pet_owl", "pet_fox", "loc_1", "fishing", "home"],
  sky: ["wb_moon", "loc_1", "home", "fair", "pet_cat", "fishing"],
};
