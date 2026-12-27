// Полезное в беседе: калькулятор, пересчёт валют, перевод на другой язык и дембельский счётчик.
import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import { font, frameOnly, plain } from "./images.ts";
import { type Memes, put } from "./memes.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";

// ---------------- калькулятор ----------------

type Tok = number | string;
/** Пример на части. null - это не пример, а обычные слова. */
function tokens(s: string): Tok[] | null {
  let x = s.toLowerCase().replace(/ё/g, "е").replace(/[−–—]/g, "-").replace(/корень (?:квадратный )?(?:из )?/g, "√").replace(/%\s*от/g, "%*")
    .replace(/(?<=[\d)%])\s*[хx]\s*(?=[\d(√])/g, "*").replace(/[×·]/g, "*").replace(/[÷:]/g, "/").replace(/\*\*/g, "^").replace(/\s*(?:=\s*)?\??\s*$/, "").trim();
  const out: Tok[] = [];
  while (x) {
    const m = x.match(/^(?:(\d{1,3}(?:[ \u00a0]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)?)|([-+*/^()√%]))\s*/);
    if (!m || out.length > 80) return null;
    out.push(m[1] ? Number(m[1].replace(/[ \u00a0]/g, "").replace(",", ".")) : m[2]);
    x = x.slice(m[0].length);
  }
  return out;
}
/** Точный ответ. null - не пример; ошибка в самом примере - GameError. */
export function calc(s: string): number | null {
  const t = tokens(s);
  if (!t || !t.some((x) => typeof x === "number") || !t.some((x) => typeof x === "string" && "+-*/^√%".includes(x)) || (t.length === 2 && typeof t[0] === "string" && "+-".includes(t[0]))) return null;
  const bad = () => new GameError("Не могу разобрать пример. Проверьте скобки и знаки: «реши (3 + 4) * 2».");
  let i = 0;
  const eat = (...c: string[]) => typeof t[i] === "string" && c.includes(t[i] as string) ? t[i++] as string : null;
  const atom = (): number => {
    if (typeof t[i] === "number") return t[i++] as number;
    if (eat("√")) { const v = atom(); if (v < 0) throw new GameError("Корень из отрицательного числа не беру."); return Math.sqrt(v); }
    if (eat("(")) { const v = sum(); if (!eat(")")) throw bad(); return v; }
    throw bad();
  };
  const pow = (): number => { const a = atom(); return eat("^") ? a ** sign() : a; };
  const sign = (): number => eat("-") ? -sign() : eat("+") ? sign() : pow();
  /** p - голый процент: «500 + 10%» прибавляет десятую часть пятисот */
  const mul = (): { v: number; p: boolean } => {
    let v = sign(), p = false;
    if (eat("%")) { v /= 100; p = true; }
    for (let o = eat("*", "/"); o; o = eat("*", "/")) {
      let w = sign();
      if (eat("%")) w /= 100;
      if (o === "/" && w === 0) throw new GameError("На ноль делить нельзя: перо ломается.");
      v = o === "*" ? v * w : v / w;
      p = false;
    }
    return { v, p };
  };
  const sum = (): number => {
    let v = mul().v;
    for (let o = eat("+", "-"); o; o = eat("+", "-")) { const w = mul(), d = w.p ? v * w.v : w.v; v = o === "+" ? v + d : v - d; }
    return v;
  };
  const v = sum();
  if (i < t.length) throw bad();
  if (!Number.isFinite(v) || Math.abs(v) >= 1e15) throw new GameError("Число вышло слишком большим, в книгу не влезает.");
  return Number(v.toPrecision(13));
}
/** 1234567.5 - «1 234 567,5»: до десяти знаков после запятой, у совсем малых чисел - сколько есть. */
export function num(v: number, d = 10): string {
  const s = Math.abs(v) < 1e-6 && v ? v.toPrecision(3) : v.toFixed(d).replace(/\.?0+$/, ""), [a, b] = (s === "-0" ? "0" : s).split(".");
  return /e/.test(s) ? s : a.replace(/\B(?=(\d{3})+$)/g, " ") + (b ? `,${b}` : "");
}
const SOLVE = /^(?:реши|решить|посчитай|посчитать|сосчитай|вычисли|калькулятор|сколько будет)(?:\s*[:,]\s*|\s+)(?=\S)/i;
/** Голый пример: «2+2», «15% от 300». Даты и телефоны не считаем. */
const BARE = /^(?=.*\d\s*(?:[-+*\/:×÷^]|%\s*от|[хx])\s*\(?\d)[\d\s.,()+*\/:×÷^%=?хxот√-]+$/i;
export function solve(raw: string): string | null {
  const cmd = SOLVE.test(raw), s = raw.replace(SOLVE, "").trim();
  if (s.length > 200 || (!cmd && (!BARE.test(s) || /^\d+(?:-\d+){2,}$|^\d+:\d+$/.test(s)))) return null;
  const v = calc(s);
  return v === null ? null : `🧮 ${s.replace(/\s*(?:=\s*)?\??\s*$/, "").replace(/\s+/g, " ")} = ${num(v)}`;
}

// ---------------- валюты ----------------

const COIN: [RegExp, string][] = [
  [/^(?:доллар(?:ы|а|ов|у|е|ах)?|бакс(?:ы|а|ов|ах)?|usd|\$)$/, "USD"], [/^(?:евро|eur|€)$/, "EUR"], [/^(?:рубл[а-я]{1,3}|руб|р|rub|₽)$/, "RUB"],
  [/^(?:юан[а-я]{1,3}|cny|¥)$/, "CNY"], [/^(?:тенге|kzt|₸)$/, "KZT"], [/^(?:белруб[а-я]{0,4}|byn)$/, "BYN"], [/^(?:гривн[а-я]{1,2}|гривен|грн|uah|₴)$/, "UAH"],
  [/^(?:фунт[а-я]{0,2}|gbp|£)$/, "GBP"], [/^(?:[ий]ен[а-я]{0,2}|jpy)$/, "JPY"], [/^(?:лир[а-я]{0,2}|try|₺)$/, "TRY"], [/^(?:сум(?:а|ов|ы|ах)?|uzs)$/, "UZS"],
  [/^(?:сом(?:а|ов|ы|ах)?|kgs)$/, "KGS"], [/^(?:сомони|tjs)$/, "TJS"], [/^(?:драм[а-я]{0,2}|amd)$/, "AMD"], [/^(?:лари|gel)$/, "GEL"], [/^(?:манат[а-я]{0,2}|azn)$/, "AZN"],
  [/^(?:дирхам[а-я]{0,2}|aed)$/, "AED"], [/^(?:бат(?:а|ов|ы|ах)?|thb)$/, "THB"], [/^(?:рупи[а-я]{1,2}|inr)$/, "INR"], [/^(?:злот[а-я]{2,3}|pln)$/, "PLN"], [/^(?:франк[а-я]{0,2}|chf)$/, "CHF"],
  [/^(?:вон[а-я]?|krw)$/, "KRW"], [/^(?:донг[а-я]{0,2}|vnd)$/, "VND"], [/^(?:ле[йяев]{1,2}|mdl)$/, "MDL"],
];
const SIGN: Record<string, string> = { USD: "$", EUR: "€", RUB: "₽", CNY: "юаней", KZT: "тенге", BYN: "бел. руб.", UAH: "гривен", GBP: "фунтов", JPY: "иен", TRY: "лир", UZS: "сумов", KGS: "сомов", TJS: "сомони", AMD: "драмов", GEL: "лари", AZN: "манатов", AED: "дирхамов", THB: "батов", INR: "рупий", PLN: "злотых", CHF: "франков", KRW: "вон", VND: "донгов", MDL: "леев" };
export const coin = (w: string): string | null => COIN.find(([re]) => re.test(w.replace(/белорусск[а-я]+ рубл[а-я]+/, "byn")))?.[1] ?? null;
/** «100 долларов в рублях», «курс евро в тенге», «сколько 5к $ в евро». null - не про деньги. */
export function money(t: string): { n: number; from: string; to: string } | null {
  const s = t.replace(/белорусск[а-я]+ рубл[а-я]+/g, "byn").replace(/([$€₽₸₴£¥₺])/g, " $1 ").replace(/\s+/g, " ").trim();
  const m = s.match(/^(курс |сколько (?:будет |стоит |стоят )?|конвертируй |конвертировать |переведи |перевести )?(?:([$€₽₸₴£¥₺]) )?(?:(\d{1,3}(?: \d{3})+|\d{1,12})(?:[.,](\d{1,4}))? ?(к|тыс\.?|тысяч[а-я]?|млн|миллион[а-я]{0,2})? ?)?([$€₽₸₴£¥₺]|[a-zа-я]+)?(?: (?:в|на|к|to|in) ([$€₽₸₴£¥₺]|[a-zа-я]+))?$/);
  if (!m) return null;
  const a = coin(m[2] ?? m[6] ?? ""), b = m[7] ? coin(m[7]) : null;
  if (!a || (m[7] && !b) || (!m[1] && !(m[3] && b)) || (/^перев/.test(m[1] ?? "") && !b)) return null;
  const n = m[3] ? Number(`${m[3].replace(/ /g, "")}.${m[4] ?? 0}`) * (/^(?:к|тыс)/.test(m[5] ?? "") ? 1e3 : m[5] ? 1e6 : 1) : 1;
  return { n, from: a, to: b ?? (a === "RUB" ? "USD" : "RUB") };
}

/** Голый пример или сумма: «2+2», «100 долларов в рублях». Люди пишут такое и друг другу, поэтому считаем только с «Эль». */
export const figures = (s: string): boolean => /^[-+(√\d$€₽₸₴£¥₺]/.test(s) && (!!money(s.toLowerCase()) || BARE.test(s));

/** Из них не спутать с разговором: «2+2», «5*7», «100 долларов в рублях». «24/7» и «5-6» молчим. */
export const clearSum = (s: string): boolean => /\d\s*[+*×^]\s*[\d(√]|^√\d/.test(s) || / (?:в|на|to|in) /.test(s) && !!money(s.toLowerCase());

// ---------------- перевод ----------------

const LANG = "русский|английский|немецкий|французский|испанский|итальянский|португальский|китайский|японский|корейский|турецкий|арабский|греческий|латинский|польский|чешский|сербский|болгарский|финский|шведский|украинский|белорусский|казахский|татарский|башкирский|узбекский|киргизский|таджикский|армянский|грузинский|азербайджанский|хинди|иврит|латынь";
/** Что и на какой язык. null - это перевод золота или просто слова. */
export function toLang(raw: string, reply = ""): { text: string; to: string } | null {
  const m = raw.match(/^(переведите|переведи|перевести|перевод)(?:\s*[:,]\s*|\s+|$)([\s\S]*)$/i);
  if (!m) return null;
  let s = m[2].trim(), to = "";
  if (/^(?:\d[\d\s]*|вс[её])$/i.test(s) || (!s && !/^переведи/i.test(m[1]))) return null;
  s = s.replace(/^с [а-яё]+(?:ого|и)(?:\s+языка)?(?=\s|$)\s*/i, "").replace(new RegExp(`^на (${LANG})(?: язык)?(?:\\s*[:,]\\s*|\\s+|$)`, "i"), (_, l) => (to = l.toLowerCase(), ""));
  if (!to) s = s.replace(new RegExp(`(?:^|\\s+)на (${LANG})(?: язык)?[.!?]*$`, "i"), (_, l) => (to = l.toLowerCase(), ""));
  if (!s.trim() || (reply && /^(?:это|текст|сообщение|это сообщение|этот текст)$/i.test(s.trim()))) s = reply;
  s = s.trim();
  if (!s) throw new GameError("Что перевести? «переведи good morning», «переведи на английский: доброе утро» или ответьте на чужое сообщение словом «переведи».");
  if (!to) to = (s.match(/[а-яё]/gi)?.length ?? 0) > (s.match(/\p{L}/gu)?.length ?? 0) / 2 ? "английский" : "русский";
  return { text: s, to };
}

// ---------------- дембель ----------------

const MON = ["янв", "фев", "мар", "апр", "ма[йя]", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"], DAY = 86_400_000;
export function dateOf(s: string): { day: string; rest: string } | null {
  const a = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:\s*г(?:ода|\.)?)?(?=\s|$)/i), b = a ? null : s.match(/^(\d{1,2}) ([а-яё]+) (\d{4})(?:\s*г(?:ода|\.)?)?(?=\s|$)/i);
  const mo = a ? Number(a[2]) : b ? MON.findIndex((x) => new RegExp(`^${x}`, "i").test(b[2])) + 1 : 0, x = a ?? b;
  if (!x || !mo) return null;
  const y = Number(x[3].length === 2 ? `20${x[3]}` : x[3]), d = new Date(Date.UTC(y, mo - 1, Number(x[1])));
  if (d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== Number(x[1])) return null;
  return { day: d.toISOString().slice(0, 10), rest: s.slice(x[0].length).trim() };
}
export interface Dmb { from: string; to: string; all: number; gone: number; left: number; pct: number }
/** Срочная служба - ровно год от призыва. */
export function dmb(from: string, today: string): Dmb {
  const a = Date.parse(from), z = new Date(a);
  z.setUTCFullYear(z.getUTCFullYear() + 1);
  const all = Math.round((z.getTime() - a) / DAY), gone = Math.round((Date.parse(today) - a) / DAY);
  return { from, to: z.toISOString().slice(0, 10), all, gone, left: all - gone, pct: Math.max(0, Math.min(100, Math.floor(gone / all * 100))) };
}
const ru = (d: string) => d.split("-").reverse().join("."), days = (n: number) => `${num(n)} ${plural(n, "день", "дня", "дней")}`;
export function dmbLines(x: Dmb, name: string): string[] {
  const who = name || "Боец";
  if (x.gone < 0) return [`🎖 ${who}: до призыва ${days(-x.gone)}`, "", `Призыв: ${ru(x.from)}`, `Дембель: ${ru(x.to)}`];
  if (x.left <= 0) return [x.left ? `🎖 ${who} уже дома: ${days(-x.left)} на гражданке` : `🎖 ${who}: дембель сегодня! Встречайте`, "", `Призыв: ${ru(x.from)}`, `Дембель: ${ru(x.to)}`];
  return [`🎖 ${who}: до дембеля ${days(x.left)}`, "", `Отслужено: ${days(x.gone)} из ${x.all}, это ${x.pct}%`, `Призыв: ${ru(x.from)}`, `Дембель: ${ru(x.to)}`];
}
export async function dmbCard(x: Dmb, name: string): Promise<Uint8Array> {
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const W = 900, H = 560, GOLD = 0xe9c478ff, CREAM = 0xf5ecd2ff, img = new Image(W, H).fill(0x1c2a1cff);
  img.composite(frameOnly(W - 24, H - 24, GOLD, 4), 12, 12).composite(frameOnly(W - 48, H - 48, 0x5d7347ff, 2), 24, 24);
  put(img, regular, 32, name || "Боец", CREAM, 48, W - 120);
  const [top, big] = x.gone < 0 ? ["до призыва", days(-x.gone)] : x.left > 0 ? ["до дембеля осталось", days(x.left)] : x.left ? ["уже дома", days(-x.left)] : ["дембель", "сегодня!"];
  put(img, regular, 34, top, 0xb9c9a4ff, 112, W - 120);
  put(img, bold, 104, big, GOLD, 160, W - 120);
  const bx = 70, bw = W - 140, by = 335, bh = 46, fill = Math.round((bw - 10) * x.pct / 100);
  img.drawBox(bx, by, bw, bh, 0x0f170fff);
  img.composite(frameOnly(bw, bh, GOLD, 2), bx, by);
  if (fill > 0) img.drawBox(bx + 5, by + 5, fill, bh - 10, 0x7da04eff);
  for (let i = 1; i < 12; i++) img.drawBox(bx + Math.round(bw * i / 12), by + 5, 2, bh - 10, 0x0f170fff);
  put(img, bold, 34, x.gone < 0 ? "ещё не началось" : `отслужено ${Math.min(x.all, x.gone)} из ${x.all}, это ${x.pct}%`, CREAM, 400, W - 140);
  const l = Image.renderText(regular, 28, `призыв ${ru(x.from)}`, 0xb9c9a4ff), r = Image.renderText(regular, 28, `дембель ${ru(x.to)}`, 0xb9c9a4ff);
  img.composite(l, bx, 470).composite(r, W - bx - r.width, 470);
  return await img.encodeJPEG(90);
}

export class Handy implements Pack {
  readonly id = "hnd";
  constructor(private c: ChatModule, private st: Store, private now: () => number, private memes: Memes, private translate: (m: IncomingMessage, text: string, to: string) => Promise<View>) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const got = money(x.t) ?? null;
    if (got) return this.change(got);
    const s = solve(x.raw);
    if (s) return { text: s };
    const tr = toLang(x.raw, x.m.reply_message?.text ?? "");
    if (tr) return this.translate(x.m, tr.text, tr.to);
    const d = x.raw.match(/^(?:дмб|дембель)(?:\s+([\s\S]+))?$/i);
    return d ? this.army(x, (d[1] ?? "").trim()) : null;
  }
  private async change({ n, from, to }: { n: number; from: string; to: string }): Promise<View> {
    const r = await this.c.extra.valutes();
    if (!r) return { text: "💱 Курсы сейчас не загрузились. Попробуйте позже." };
    const per = (k: string) => k === "RUB" ? 1 : r.v[k];
    if (!per(from) || !per(to)) return { text: "💱 Курса этой валюты у ЦБ нет." };
    const v = n * per(from) / per(to), show = (y: number, k: string) => `${num(y, y && Math.abs(y) < 1 ? 4 : 2).replace(/,(\d)$/, ",$10")} ${SIGN[k] ?? k}`;
    return { text: `💱 ${show(n, from)} = ${show(v, to)}\n\nПо курсу ЦБ${r.date ? ` на ${r.date}` : ""}. В обменнике будет немного иначе.` };
  }
  private async army(x: Ask, arg: string): Promise<View> {
    const { peer, u } = x, keep = /^(?:запомни|запомнить|сохрани|сохранить)(?:\s+|$)/i, save = keep.test(arg);
    if (/^(?:удалить|забыть|забудь|убрать)$/i.test(arg)) {
      await this.st.memberExt(peer, u, { dmb: null });
      return { text: "🎖 Забыл. Записать снова: «дмб запомнить 1 ноября 2026 Илья»." };
    }
    const s = arg.replace(keep, "").trim();
    let from = "", name = "";
    if (s) {
      const d = dateOf(s);
      if (!d) throw new GameError("Не понял дату. Напишите день призыва: «дмб 1 ноября 2026» или «дмб 01.11.2026 Илья».");
      const y = Number(d.day.slice(0, 4)), now = Number(mskDay(this.now()).slice(0, 4));
      if (y < 1950 || y > now + 3) throw new GameError("Год какой-то не наш. Проверьте дату призыва.");
      from = d.day; name = plain(d.rest.replace(/[\[\]|@]/g, ""), 24);
      if (name && (await this.st.chat(peer)).antimat && SWEAR_RE.test(name)) throw new GameError("В этой беседе договорились без мата.");
    } else {
      const who = x.to && x.to > 0 ? x.to : u, v = (await this.st.chatMember(peer, who)).ext?.dmb;
      if (save || !v) throw new GameError(who !== u ? "Этот человек свою дату не записывал." : "Когда призвали? «дмб 1 ноября 2026 Илья», и я посчитаю, сколько осталось. Чтобы запомнил: «дмб запомнить 1 ноября 2026 Илья».");
      [from, name = ""] = v.split("|");
    }
    if (save) await this.st.memberExt(peer, u, { dmb: `${from}|${name}` });
    const y = dmb(from, mskDay(this.now())), text = dmbLines(y, name).join("\n") + (save ? "\n\nЗапомнил. Теперь хватит слова «дмб»." : "");
    try {
      return await this.memes.drawn(peer, u, () => dmbCard(y, name), text);
    } catch (e) { // картинки выключены или кончились: цифры всё равно нужны
      if (!(e instanceof GameError)) console.error("dmb", e);
      return { text };
    }
  }
}
