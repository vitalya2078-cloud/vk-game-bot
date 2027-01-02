// Искры беседы: капают за общение, на них дарят подарки и спорят. Уровни участников и бинго недели.
// Искры живут внутри своей беседы и на золото героя не меняются. На кроны их меняют люди между собой (exchange.ts).
import { own } from "./call.ts";
import { cleanPhrase } from "./phrases.ts";
import type { IncomingMessage, View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import type { TableRow } from "./chatlife.ts";
import { GameError } from "./engine.ts";
import { weekId } from "./event.ts";
import { WIN } from "./glue.ts";
import { SWEAR_RE } from "./meta.ts";
import { mskDay } from "./progress.ts";
import { seedRng } from "./riddles.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload } from "./vk.ts";

const DAY = 86_400_000;
/** perDay - предел искр за сообщения (он же в c_spark_msg); line, full - награда бинго (в c_bingo_hit). */
export const SPARK = { perDay: 50, betMin: 5, betMax: 500, waitMs: DAY, playMs: 30 * DAY, line: 15, full: 50, announceFrom: 2 };

export const LEVELS: [need: number, e: string, name: string][] = [
  [0, "🌱", "Гость"], [20, "🙂", "Знакомое лицо"], [100, "🏠", "Свой человек"], [300, "☕", "Завсегдатай"], [800, "🎉", "Душа компании"],
  [2_000, "📣", "Голос беседы"], [5_000, "🔥", "Хранитель очага"], [12_000, "🦉", "Старейшина"], [30_000, "👑", "Легенда беседы"],
];
export const levelOf = (xp: number) => LEVELS.findLastIndex(([n]) => xp >= n);
export const levelLine = (xp: number) => `${LEVELS[levelOf(xp)][1]} ${LEVELS[levelOf(xp)][2]}`;

// ---------------- бинго ----------------

/** n - сколько раз; who - нужны разные люди; is - подходит ли сообщение. */
interface Task { k: string; t: string; n: number; who: boolean; is: (t: string, att: Set<string>, h: number, replied: boolean) => boolean }
const re = (r: RegExp) => (t: string) => r.test(t);
const att = (k: string) => (_: string, a: Set<string>) => a.has(k);
export const TASKS: Task[] = [
  { k: "photo", t: "8 картинок в беседе", n: 8, who: false, is: att("photo") },
  { k: "voice", t: "голосовые от двоих", n: 2, who: true, is: att("audio_message") },
  { k: "stick", t: "15 стикеров", n: 15, who: false, is: att("sticker") },
  { k: "music", t: "3 песни", n: 3, who: false, is: att("audio") },
  { k: "video", t: "3 видео", n: 3, who: false, is: (_, a) => a.has("video") || a.has("clip") },
  { k: "morn", t: "трое сказали «доброе утро»", n: 3, who: true, is: re(/(^|[^а-я])(доброе утр|утречк|доброго утр|с добрым утром)/) },
  { k: "night", t: "трое сказали «спокойной ночи»", n: 3, who: true, is: re(/спокойной ноч|доброй ноч|сладких снов|споки/) },
  { k: "laugh", t: "20 раз посмеялись", n: 20, who: false, is: re(/ах+ах|ха-?ха|хи-?хи|лол(?![а-я])|😂|🤣/) },
  { k: "food", t: "четверо заговорили о еде", n: 4, who: true, is: re(/(^|[^а-я])(пицц|шаурм|пельмен|борщ|суши|торт|котлет|шашлык|макарон|картошк|блин(ы|чик)|завтрак|обед|ужин)/) },
  { k: "cat", t: "трое вспомнили котов", n: 3, who: true, is: re(/(^|[^а-я])(кот|кота|коты|котик[а-я]*|кошк[а-я]*|котён[а-я]*|котен[а-я]*)(?![а-я])/) },
  { k: "weather", t: "трое заговорили о погоде", n: 3, who: true, is: re(/(^|[^а-я])(снег|дожд|мороз|холодно|жарко|погод|метел|ветер)/) },
  { k: "thanks", t: "8 раз сказали «спасибо»", n: 8, who: false, is: re(/спасиб|благодар|спс(?![а-я])/) },
  { k: "ask", t: "25 вопросов", n: 25, who: false, is: re(/\?/) },
  { k: "long", t: "3 сообщения на целый абзац", n: 3, who: false, is: (t) => t.length > 250 },
  { k: "owl", t: "двое не спят в 3 часа ночи", n: 2, who: true, is: (_t, _a, h) => h === 3 },
  { k: "lark", t: "двое проснулись до семи", n: 2, who: true, is: (_t, _a, h) => h === 5 || h === 6 },
  { k: "rp", t: "10 РП-действий", n: 10, who: false, is: re(/^(?:эль[, ]+|\/)?рп [а-я]/) },
  { k: "gift", t: "3 подарка друг другу", n: 3, who: false, is: re(/^(?:эль[, ]+|\/)?(подарить|дарю) [а-я]/) },
  { k: "reply", t: "30 ответов на сообщения", n: 30, who: false, is: (_t, _a, _h, r) => r },
  { k: "love", t: "10 сердечек", n: 10, who: false, is: re(/[❤💗💖💘💕💞💛💚💙💜🧡]/u) },
];

/** Девять клеток недели: у каждой беседы свои. */
export function bingoCard(peer: number, week: number): Task[] {
  const r = seedRng(week * 7919 + (peer % 100_003)), l = [...TASKS];
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l.slice(0, 9);
}

/** Что передать в счётчик сообщений: стоит ли искра и какие клетки задело. */
export function messageMarks(m: IncomingMessage, raw: string, now: number): { spark: boolean; week: number; hits: number[]; need: number[]; who: boolean[]; chars: number; k?: Record<string, number>; ph?: string } {
  const t = raw.toLowerCase().replace(/ё/g, "е"), a = new Set((m.attachments ?? []).map((x) => x.type)), h = new Date(now + 3 * 3_600_000).getUTCHours();
  const week = weekId(now), card = bingoCard(m.peer_id, week);
  // счёт по видам: голосовое, стикер, кружок, мат
  const k = { ...(a.has("audio_message") ? { v: 1 } : {}), ...(a.has("sticker") ? { s: 1 } : {}), ...(a.has("video_message") ? { o: 1 } : {}), ...(!m.payload && SWEAR_RE.test(raw) ? { m: 1 } : {}) };
  const ph = m.payload || m.fwd_messages?.length ? null : cleanPhrase(raw);
  return {
    ...(ph ? { ph } : {}), ...(Object.keys(k).length ? { k } : {}),
    // команды боту и «.» искр не дают
    spark: !m.payload && !/^(?:эль(?![а-я])|[\/!])/.test(t) && (raw.replace(/[^\p{L}\p{N}]/gu, "").length >= 3 || a.size > 0),
    week, hits: m.payload ? [] : card.flatMap((x, i) => (x.is(t, a, h, !!m.reply_message) ? [i] : [])), need: card.map((x) => x.n), who: card.map((x) => x.who), chars: [...raw].length,
  };
}

/** Кнопка под «искрами»: откуда они берутся и куда идут. */
const HOW = [
  "🎇 Откуда искры:", `• сообщения в беседе, до ${SPARK.perDay} в день`, `• игры, набеги и клад, до ${WIN.cap} в день`, `• ряд в «бинго»: +${SPARK.line} каждому, кто помог`, "",
  "На что потратить:", "• подарки: «подарить розу» ответом", "• спор: «спорим 50 завтра пойдёт снег»",
].join("\n");

interface Bet { a: number; b?: number; n: number; t: string; v?: Record<string, "a" | "b" | "0"> }

export class Sparks {
  constructor(private c: ChatModule, private db: Store, private now: () => number) {}

  async command(m: IncomingMessage, text: string, addressed: boolean): Promise<View | null> {
    const low = text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim(), peer = m.peer_id, u = m.from_id;
    const w0 = low.split(" ")[0], t = this.c.target(m, text);
    // «профиль 12» и «герой» - про героя игры, а просто «профиль» в беседе - про человека
    if (low === "моя карточка" || low === "мой профиль" || low === "профиль" || low === "проф" || (w0 === "профиль" && t && !/^профиль \d/.test(low)) || (addressed && low === "карточка")) return this.c.hub.card(peer, t ?? u, u);
    if (addressed && low === "я") return this.c.hub.brief(peer, t ?? u);
    if (low === "дом беседы" || (addressed && (low === "дом" || low === "хозяйство"))) return this.c.hub.house(peer);
    if (/^(?:искры|мои искры|уровень|мой уровень|энергия инфо|моя энергия)$/.test(low) || (["искры", "уровень"].includes(w0) && t)) {
      // только искры и уровень, без всего профиля (весь профиль - «моя стата», «профиль»)
      const who = t ?? u, s = await this.db.sparkGet(peer, who, mskDay(this.now()));
      const own = who === u, up = LEVELS[levelOf(s.xp) + 1];
      return {
        text: [
          `🎇 Искры ${await this.c.link(who, "gen", true)}: ${fmt(s.n)} (сегодня ${fmt(s.got)} из ${SPARK.perDay})`,
          `${levelLine(s.xp)}, ${s.place}-е место`,
          ...(own && up ? [`📈 До «${up[2]}» сообщений: ${fmt(up[0] - s.xp)}`] : []),
        ].join("\n"),
        ...(own ? { kb: inline([[btn.cb("❓ Откуда и куда", { a: "isH" })]]) } : {}), priv: true,
      };
    }
    if (/^(?:топ искр|топ уровней|уровни)$/.test(low)) return this.top(peer);
    if (/^(?:бинго|бинго недели)$/.test(low)) return this.bingo(peer);
    const sw = low.match(/^(уровни|бинго) (вкл|выкл)$/);
    if (sw) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { [sw[1] === "бинго" ? "bg" : "lv"]: sw[2] === "вкл" ? null : false });
      return { text: `${sw[1] === "бинго" ? "🎯 О бинго" : "📈 О новых уровнях"} в беседе ${sw[2] === "вкл" ? "снова рассказываю" : "больше не сообщаю"}.` };
    }
    const dl = low.replace(/ё/g, "е").match(/^свое дело (вкл|выкл)$/);
    if (dl) {
      await this.c.need(peer, u, "settings");
      await this.c.extra.setExt(peer, { dl: dl[1] === "вкл" ? null : false });
      return { text: dl[1] === "вкл" ? "💼 «Своё дело» в беседе снова работает: «улов», «на смену», «кошелёк»." : "🔕 «Своё дело» в беседе выключено. В личке оно работает у каждого." };
    }
    if (w0 === "спор" || w0 === "спорим") {
      const body = text.replace(/\[(?:id|club|public)\d+\|[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
      const x = body.match(/^\S+(?: на)? (\d{1,5})(?: искр[а-я]*)?,?\s*(?:что\s+)?([\s\S]*)$/i);
      if (!x) return addressed || low === "спор" ? { text: "🤝 Спор на искры\n\nНапишите: «спорим 50 завтра пойдёт снег».\nОтветом на сообщение вызов получит этот человек, без ответа принять сможет любой.", note: true } : null;
      return this.bet(peer, u, t && t > 0 && t !== u ? t : null, Number(x[1]), x[2].trim());
    }
    return null;
  }

  /** Сообщить о новом уровне и закрытом ряде бинго. Мелкие ступени не объявляем: чат не засоряем. */
  async news(peer: number, u: number, st: { sp?: { xp: number; was: number } | null; bg?: { fresh: number; rows: number; pay: number; who: number } | null }, ext: { lv?: boolean; bg?: boolean }): Promise<void> {
    if (st.sp && ext.lv !== false) {
      const l = levelOf(st.sp.xp);
      if (l > levelOf(st.sp.was) && l >= SPARK.announceFrom) await this.c.say(peer, `${LEVELS[l][1]} ${await this.c.link(u)} теперь «${LEVELS[l][2]}»! Так беседа отмечает тех, с кем здесь теплее.`);
    }
    if (st.bg && ext.bg !== false) {
      const all = st.bg.rows === 8;
      await this.c.say(peer, `🎯 Бинго! ${all ? "Беседа закрыла всю карточку недели" : st.bg.fresh > 1 ? `Закрыто рядов сразу: ${st.bg.fresh}` : "Закрыт ряд"}.\n🎇 +${st.bg.pay} искр каждому, кто помогал. Таких: ${st.bg.who}.\n\nКарточка: «Эль, бинго»`);
    }
  }

  // ---------------- кошелёк и уровни ----------------

  private async top(peer: number): Promise<View> {
    const l = await this.db.sparkTop(peer, 10), n = await this.c.names(l.map((x) => x.u));
    return {
      text: ["🏆 Уровни беседы", "", ...(l.length ? l.flatMap((x, i) => [`${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} [id${x.u}|${(n.get(x.u) ?? `id${x.u}`).replace(/[\[\]|]/g, "")}]`, `      ${levelLine(x.xp)}, ${fmt(x.xp)}`]) : ["Пока тихо."])].join("\n"),
      kb: inline([[btn.cb("📇 Профиль", { a: "isM" })]]), priv: true,
    };
  }

  // ---------------- бинго ----------------

  async bingo(peer: number): Promise<View> {
    const week = weekId(this.now()), card = bingoCard(peer, week), b = await this.db.bingoGet(peer, week);
    const n = (i: number) => Math.min(card[i].n, Number(b?.got?.[i]?.n ?? 0)), ok = (i: number) => n(i) >= card[i].n;
    const D = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"], cell = (i: number) => (ok(i) ? "✅" : D[i]);
    return {
      text: [
        "🎯 Бинго недели", "", ...[0, 3, 6].map((r) => [0, 1, 2].map((k) => cell(r + k)).join("  ")), "",
        ...card.map((x, i) => `${cell(i)} ${x.t}${ok(i) ? "" : `: ${n(i)} из ${x.n}`}`), "",
        `Закрыто рядов: ${b?.rows?.length ?? 0} из 8`, `Ряд: +${SPARK.line} 🎇 каждому, кто помогал. Вся карточка: ещё +${SPARK.full}.`, "Просто общайтесь, я считаю сам. Новая карточка в понедельник.",
      ].join("\n"),
      kb: inline([[btn.cb("📇 Профиль", { a: "isM" })]]), priv: true,
    };
  }

  // ---------------- споры ----------------

  private async bet(peer: number, u: number, to: number | null, n: number, t: string): Promise<View> {
    if (n < SPARK.betMin || n > SPARK.betMax) throw new GameError(`Ставка от ${SPARK.betMin} до ${SPARK.betMax} искр.`);
    const what = t.replace(/[@*\[\]|]/g, "").slice(0, 200).trim();
    if (what.length < 3) throw new GameError("О чём спорим? «спорим 50 завтра пойдёт снег».");
    if (SWEAR_RE.test(what)) throw new GameError("Давайте без ругани: спор увидят все.");
    const kind = `bet${u}`;
    if (await this.db.tblGet(peer, kind)) throw new GameError("У вас уже есть открытый спор. Сначала закончите его.");
    if ((await this.db.sparkAdd(peer, u, -n)) === null) throw new GameError(`Не хватает искр. Нужно ${n}, посмотреть свои: «искры».`);
    const st: Bet = { a: u, n, t: what, ...(to ? { b: -to } : {}) }, row = await this.db.tblOpen<Bet>(peer, kind, st, this.now() + SPARK.waitMs);
    if (row.state.a !== u || row.state.t !== what) {
      await this.db.sparkAdd(peer, u, n);
      throw new GameError("У вас уже есть открытый спор. Сначала закончите его.");
    }
    return this.betView(row);
  }

  private async betView(r: TableRow<Bet>, note = ""): Promise<View> {
    const s = r.state, on = (s.b ?? 0) > 0, A = await this.c.link(s.a), B = s.b ? await this.c.link(Math.abs(s.b)) : "", p = { a: "isS", k: r.kind, i: r.id };
    const nm = async (id: number) => ((await this.c.names([id])).get(id) ?? "Участник").split(" ")[0].slice(0, 14);
    return {
      text: [
        `🤝 Спор на ${s.n} искр`, "", `${A} уверяет: «${own(s.t)}»`,
        on ? `${B} не верит` : B ? `${B}, принимаете вызов?` : "Кто готов поспорить?", ...(on ? ["", "Когда всё станет ясно, оба жмут, кто оказался прав."] : []), ...(note ? ["", note] : []),
      ].join("\n"),
      kb: inline(on
        ? [[btn.cb(`🏆 ${await nm(s.a)}`, { ...p, x: "a" }, "positive"), btn.cb(`🏆 ${await nm(s.b!)}`, { ...p, x: "b" }, "positive")], [btn.cb("🤝 Ничья", { ...p, x: "0" })]]
        : [[btn.cb("✋ Спорю", { ...p, x: "y" }, "positive"), btn.cb("✖ Отказ", { ...p, x: "n" })]]),
    };
  }

  async press(peer: number, u: number, p: Payload): Promise<View> {
    if (p.a === "isB") return this.bingo(peer);
    if (p.a === "isM") return this.c.hub.card(peer, Number(p.w) || u, u);
    if (p.a === "isT") return this.top(peer);
    if (p.a === "isH") return { text: HOW, priv: true, fresh: true };
    const kind = String(p.k), x = String(p.x);
    if (!/^bet\d+$/.test(kind)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    for (let i = 0; i < 5; i++) {
      const r = await this.db.tblGet<Bet>(peer, kind);
      if (!r || r.id !== Number(p.i)) throw new GameError("Этот спор уже закончен.");
      const s = r.state, save = (done: boolean, until = Date.parse(r.until)) => this.db.tblSave(r.id, r.version, s, done, until);
      if (!((s.b ?? 0) > 0)) {
        if (x === "n") {
          if (u !== s.a && u !== -(s.b ?? 0)) throw new GameError("Отказаться может тот, кого позвали, или сам спорщик.");
          if (!(await save(true))) continue;
          await this.db.sparkAdd(peer, s.a, s.n);
          return { text: `🤝 Спор «${own(s.t)}» не состоялся. Искры вернулись.` };
        }
        if (x !== "y") throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
        if (u === s.a) throw new GameError("Спорить с собой бесполезно: выиграете и проиграете сразу.");
        if (s.b && u !== -s.b) throw new GameError("Вызов бросили не вам.");
        if ((await this.db.sparkAdd(peer, u, -s.n)) === null) throw new GameError(`Не хватает искр: нужно ${s.n}.`);
        s.b = u;
        const until = this.now() + SPARK.playMs;
        if (!(await save(false, until))) {
          await this.db.sparkAdd(peer, u, s.n);
          continue;
        }
        return { ...(await this.betView(r)), snack: "Спор принят!" };
      }
      if (!["a", "b", "0"].includes(x)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
      const mine = u === s.a || u === s.b, v = s.v ?? {}, split = v[s.a] && v[s.b!] && v[s.a] !== v[s.b!];
      if (!mine && !(split && (await this.c.perms(peer, u)).rank >= 1)) throw new GameError(split ? "Рассудить может модератор беседы." : "Решают сами спорщики.");
      if (mine) s.v = { ...v, [u]: x as "a" };
      const same = mine ? s.v![s.a] === s.v![s.b!] : true;
      if (!(await save(same))) continue;
      if (same) return this.settle(peer, s, x as "a");
      return { ...(await this.betView(r, s.v![s.a] && s.v![s.b!] ? "⚖ Мнения разошлись. Рассудит любой модератор: ему хватит одного нажатия." : `✅ ${await this.c.link(u)}: ответ принят. Ждём второго.`)), snack: "Принято" };
    }
    throw new GameError("Все нажали сразу. Попробуйте ещё раз.");
  }

  private async settle(peer: number, s: Bet, x: "a" | "b" | "0"): Promise<View> {
    if (x === "0") {
      await this.db.sparkAdd(peer, s.a, s.n);
      await this.db.sparkAdd(peer, s.b!, s.n);
      return { text: `🤝 Ничья в споре «${own(s.t)}». Искры вернулись обоим.`, snack: "Ничья" };
    }
    const win = x === "a" ? s.a : s.b!, lose = x === "a" ? s.b! : s.a;
    await this.db.sparkAdd(peer, win, s.n * 2);
    return { text: `🏆 Спор «${own(s.t)}» закончен.\n\nПравда за ${await this.c.link(win, "ins")}: +${s.n} 🎇\n${await this.c.link(lose)} признаёт поражение с достоинством.`, snack: "Спор закончен" };
  }

  /** Время вышло: искры возвращаются. */
  async betEnd(r: TableRow<Bet>): Promise<View | null> {
    if (!(await this.db.tblSave(r.id, r.version, r.state, true, Date.parse(r.until)))) return null;
    const s = r.state, on = (s.b ?? 0) > 0;
    await this.db.sparkAdd(r.peer_id, s.a, s.n);
    if (on) await this.db.sparkAdd(r.peer_id, s.b!, s.n);
    return on ? { text: `⌛ Спор «${own(s.t)}» так и не рассудили за месяц. Искры вернулись обоим.` } : null;
  }
}
