// Раздел «Уют»: загадка дня, истории с выбором, своя харчевня и мирная жизнь. Экраны.

import { CALM, isCalm } from "./calm.ts";
import { GameError, Player } from "./engine.ts";
import { achLines, Ctx } from "./features.ts";
import { DECOR, decorate, Dish, dishGold, DISH_KEYS, DISHES, guestOf, INN, innNow, lack, serveGuest } from "./inn.ts";
import { span } from "./life.ts";
import { mskDay } from "./progress.ts";
import { puzzleOf, RD, riddleAnswer, riddleHint, riddleNo, riddleNow, riddleOpen, Solved, starsNow } from "./riddles.ts";
import { deed, deedLine } from "./energy.ts";
import { postcard } from "./finds.ts";
import { ripe } from "./garden.ts";
import { SERIAL } from "./serial.ts";
import { chapters, endsOf, nextChapter, pageText, TALES, taleGo, taleOf, taleOpen } from "./tales.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

export const UYUT_WORDS: Record<string, string> = {
  "уют": "cat:uy", "загадка": "rdl", "загадка дня": "rdl", "загадки": "rdl", "история": "tl", "истории": "tl", "рассказы": "tl", "рассказ": "tl",
  "харчевня": "inn", "гости": "inn", "мирный": "uyM", "мирная": "uyM", "мирная жизнь": "uyM", "мирно": "uyM",
  "сад": "fw", "цветы": "fw", "цветок": "fw", "обмен": "fwE", "обмен цветами": "fwE", "находки": "fd", "открытки": "fd", "открытка": "fd",
  "тест": "qz", "тесты": "qz", "похожи": "qz", "насколько мы похожи": "qz", "кто я": "qz", "предсказание": "luk", "печенька": "luk", "печенье": "luk",
  "бутылка": "bt", "письмо в бутылке": "bt", "незнакомец": "bt", "незнакомка": "bt", "сериал": "sr", "продолжение": "sr", "соль и звёзды": "sr", "соль и звезды": "sr", "глава": "sr",
};
const star = (n: number) => "⭐".repeat(n) + "▫".repeat(Math.max(0, RD.stars - n));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const pairs = (l: Button[], n = 2) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

export class Uyut {
  constructor(private c: Ctx) {}
  private b(l: string, a: Record<string, string | number>, color?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, a as { a: string }, color);
  }

  menu(p: Player): View {
    const now = this.c.now(), r = riddleNow(p, now), g = innNow(p, now).c, k = ripe(p, now), ch = nextChapter(p, now);
    return {
      text: [
        "🎲 Досуг", "Здесь не дерутся. Садитесь ближе к огню.", "",
        "🎲 Игры", "      таверна и мини-игры",
        "🧩 Загадка дня", `      ${r.r === undefined ? "ждёт ответа" : r.r ? `разгадана ${star(r.st ?? 0)}` : "сегодня не далась, завтра новая"}`,
        "📚 Истории", `      ${ch ? `ждёт глава «${ch.n}»` : "решают ваши ответы"}`,
        "🍲 Харчевня", `      ${g ? `гостей в зале: ${g}` : "пока тихо, гости в пути"}`,
        "🌻 Сад", `      ${k ? `распустилось: ${k}` : p.data.grd?.b.length ? "растёт потихоньку" : "вырастить редкие цветы"}`,
        "🖼 Находки", "      рыбы, цветы, открытки, концовки", "🍾 Бутылка", "      письмо незнакомцу", "🎈 Забавы", "      слово дня, игры с другом, тесты, сказка",
        "🌾 Мирная жизнь", `      ${isCalm(p) ? "включена" : "играть без боёв"}`,
      ].join("\n"),
      kb: inline([
        [this.b("🧩 Загадка", { a: "rdl" }, riddleOpen(p, now) ? "positive" : "primary"), this.b("📚 Истории", { a: "tl" }, "primary")],
        [this.b("🍲 Харчевня", { a: "inn" }, g ? "positive" : "primary"), this.b("🌻 Сад", { a: "fw" }, k ? "positive" : "primary")],
      ]),
    };
  }

  // ---------------- мирная жизнь ----------------

  mode(p: Player, pre: string[] = []): View {
    const on = isCalm(p), x = p.data.clm?.d === mskDay(this.c.now()) ? p.data.clm.x ?? 0 : 0;
    return {
      text: [
        ...pre, `🌾 Мирная жизнь: ${on ? "включена" : "выключена"}`, "",
        "Герой растёт без драк: рыбалка, урожай, гости, загадки и истории дают опыт.", "",
        "Когда она включена:", "• дом, рыбалка, питомцы и игры открыты сразу", "• советы и дела дня только мирные", "• странники не зовут на дуэль", "",
        "Бои никуда не денутся: они в «Походах». В боях герой растёт быстрее.", "",
        `✨ Мирный опыт сегодня: ${Math.floor(x / CALM.cap * 100)}% дневной нормы`,
      ].join("\n"),
      kb: inline([[on ? this.b("⚔ Вернуть бои", { a: "uyS", v: 0 }) : this.b("🌾 Жить мирно", { a: "uyS", v: 1 }, "positive")]]),
    };
  }
  async switch(u: number, on: boolean): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => {
      const c = p.data.clm ??= {};
      if (on) c.on = 1;
      else delete c.on;
      if (p.data.tut) delete p.data.tut.ok; // первые шаги у каждой дороги свои
      // дела дня подбираем заново, только если за них ещё ничего не взято
      if (p.data.q && !p.data.q.list.some((q) => q.done)) p.data.q = undefined;
    });
    return this.mode(p, [on ? "🌾 Меч повешен на гвоздь. Хорошего вечера!" : "⚔ Меч снова у пояса. Земли ждут!", ""]);
  }

  // ---------------- загадка дня ----------------

  async riddle(p: Player, pre: string[] = []): Promise<View> {
    const now = this.c.now(), r = riddleNow(p, now), z = puzzleOf(r.d), no = riddleNo(r.d);
    const head = [...pre, `🧩 Загадка дня №${no}: ${z.title.toLowerCase()}`, ""];
    if (r.r === undefined) {
      const opts = z.opts.map((w, i) => ({ w, i })).filter((x) => !r.w.includes(x.i)).map((x) => this.b(cap(x.w), { a: "rdlA", d: r.d, i: x.i }, "primary"));
      return {
        text: [
          ...head, ...z.text, ...(r.h ? ["", ...z.hints.slice(0, r.h).map((h) => `💡 ${h}`)] : []), ...(r.w.length ? ["", `✖ Не подошло: ${r.w.map((i) => z.opts[i]).join(", ")}`] : []), "",
          `Сейчас ответ даст: ${star(starsNow(r))}`, r.w.length ? "Осталась последняя попытка." : "Попыток две. Подсказка и промах снимают по звезде.",
        ].join("\n"),
        kb: inline([...pairs(opts), ...(r.h < z.hints.length ? [[this.b("💡 Подсказка", { a: "rdlH" })]] : [])]),
      };
    }
    const link = `https://vk.me/club${await this.c.groupId()}?ref=r${p.num ?? ""}-zagadka`;
    return {
      text: [
        ...head, r.r ? `✅ Верно: ${z.opts[z.ans]}` : `🌫 Правильный ответ: ${z.opts[z.ans]}`, "",
        `Звёзды: ${star(r.st ?? 0)}`, `🔥 Дней подряд: ${r.s}`, `📚 Всего разгадано: ${r.n}`, "",
        `Новая загадка через ${span((r.d + 1) * 86_400_000 - 3 * 3_600_000 - now)}.`, `За каждые ${RD.week} дней подряд: +${RD.gems} 💎`,
        ...(r.r ? ["", "Перешлите друзьям, ответ не раскроем:"] : []),
        ...(r.r ? [`🧩 Загадка дня №${no}: ${star(r.st ?? 0)}`, `А вы разгадаете? ${link}`] : []),
      ].join("\n"),
      kb: inline(r.r ? [[btn.link("📤 Поделиться", `https://vk.com/share.php?url=${encodeURIComponent(link)}`)]] : [[this.b("📚 Истории", { a: "tl" }, "primary")]]),
    };
  }
  async hint(u: number): Promise<View> {
    return this.riddle((await this.c.mutate(u, (p) => riddleHint(p, this.c.now()))).p);
  }
  async answer(u: number, d: number, i: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      const r = riddleAnswer(p, d, i, this.c.now());
      return { ...r, pc: r.ok ? postcard(p, 0.2, this.c.rng) : null, en: r.ok ? deed(p, "r", this.c.now()) : 0 };
    });
    const say = (r: Solved) => r.ok ? [`🎉 Разгадано! +${fmt(r.gold)} 🪙${r.xp ? `, +${fmt(r.xp)} ✨` : ""}${r.gems ? `, +${r.gems} 💎` : ""}`] : r.over ? ["🌫 Не угадали. Бывает и с мудрецами."] : ["✖ Нет, не то. Подумайте ещё."];
    return { ...(await this.riddle(p, [...say(r), ...deedLine(r.en), ...(r.pc ? [`🖼 В придачу открытка: «${r.pc}»`] : []), ...achLines(ach), ""])), snack: r.ok ? "Верно!" : r.over ? "Не угадали" : "Нет, не то" };
  }

  // ---------------- истории ----------------

  /** Сериал: главы по порядку, новая каждый понедельник. */
  serial(p: Player): View {
    const now = this.c.now(), n = chapters(now), next = nextChapter(p, now), e = p.data.tls?.e ?? {}, l = p.data.tls?.l ?? {};
    const read = SERIAL.filter((t) => e[t.id]?.length);
    return {
      text: [
        "📖 Соль и звёзды", "Паромщик, девушка с фонарём и звезда, которой не хватает на небе.", "",
        ...SERIAL.slice(0, n).map((t, i) => `${e[t.id]?.length ? "✅" : t === next ? "👉" : "▫"} ${i + 1}. ${t.n}${l[t.id] ? `\n      «${t.at[l[t.id]].end}»` : ""}`), "",
        ...(n < SERIAL.length ? ["Новая глава каждый понедельник."] : ["Все главы вышли."]), "Прошлые решения вспомнят в следующих главах.",
      ].join("\n"),
      kb: inline([...(next ? [[this.b(`📖 Читать главу ${SERIAL.indexOf(next) + 1}`, { a: "tlO", t: next.id }, "positive")]] : read.length ? [[this.b(`🔄 Перечитать главу ${read.length}`, { a: "tlO", t: read.at(-1)!.id, r: 1 })]] : []), [this.b("📚 Истории", { a: "tl" })]]),
    };
  }
  tales(p: Player): View {
    const s = p.data.tls, line = (id: string) => {
      const t = taleOf(id)!, got = s?.e[id]?.length ?? 0, k = s?.at[id];
      return `      ${t.about}, концовок ${got} из ${endsOf(t).length}${k && k !== "s" && !t.at[k].end ? ", закладка внутри" : ""}`;
    };
    return {
      text: ["📚 Истории", "Без боёв и цифр: решают только ваши ответы.", "", "🏮 Сага", "      большая история, 11 концовок", "📖 Соль и звёзды", `      история с продолжением, глав вышло: ${chapters(this.c.now())}`, ...TALES.flatMap((t) => [`${t.e} ${t.n}`, line(t.id)]), "", "За каждую новую концовку: золото и опыт."].join("\n"),
      kb: inline([[this.b("🏮 Сага", { a: "zx", x: "sg" }, "positive")], [this.b("📖 Соль и звёзды", { a: "sr" }, nextChapter(p, this.c.now()) ? "positive" : "primary")], ...TALES.map((t) => [this.b(`${t.e} ${t.n}`, { a: "tlO", t: t.id }, "primary")])]),
    };
  }
  private page(p: Player, id: string, pre: string[] = []): View {
    const t = taleOf(id)!, k = p.data.tls!.at[id], x = t.at[k], got = p.data.tls!.e[id] ?? [], part = SERIAL.includes(t);
    if (x.end) {
      return {
        text: [`${t.e} ${t.n}`, "", pageText(p, t, k), "", `🏁 Концовка «${x.end}»`, ...pre, "", `Найдено ${got.length} из ${endsOf(t).length}. ${part ? "Этот конец вспомнят дальше." : "Другие ответы приведут к другой."}`].join("\n"),
        kb: inline([[this.b("🔄 Сначала", { a: "tlO", t: id, r: 1 }, "primary"), part ? this.b("📖 Главы", { a: "sr" }, "positive") : this.b("📚 Истории", { a: "tl" })]]),
      };
    }
    return { text: [`${t.e} ${t.n}`, "", pageText(p, t, k)].join("\n"), kb: inline(x.o!.map(([l], i) => [this.b(l, { a: "tlG", t: id, k, i }, "primary")])) };
  }
  async open(u: number, id: string, again: boolean): Promise<View> {
    return this.page((await this.c.mutate(u, (p) => taleOpen(p, id, again, this.c.now()))).p, id);
  }
  async turn(u: number, id: string, k: string, i: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => taleGo(p, id, k, i, this.c.now()));
    return this.page(p, id, r ? [...(r.fresh ? [`🎁 +${fmt(r.gold)} 🪙${r.xp ? `, +${fmt(r.xp)} ✨` : ""}`] : ["Эта концовка вам уже знакома."]), ...achLines(ach)] : []);
  }

  // ---------------- харчевня ----------------

  inn(p: Player, pre: string[] = []): View {
    const now = this.c.now(), s = innNow(p, now), next = DECOR[s.l + 1], g = guestOf(p, s);
    const stock = [`🐟 Рыба в садке: ${p.data.fish?.n ?? 0}`, `🌿 Травы: ${p.data.mats.herb}`];
    const head = [...pre, "🍲 Ваша харчевня", `🪑 В зале: ${DECOR[s.l].n}`, `👥 Накормлено гостей: ${fmt(s.n)}, угадано: ${fmt(s.h ?? 0)}`, ""];
    const up = next ? [[this.b("🪑 Украсить зал", { a: "innU" }, p.gold >= next.gold ? "primary" : "secondary")]] : [];
    if (!s.c) {
      return {
        text: [...head, `Пусто. Следующий гость через ${span(s.t + INN.everyMin * 60_000 - now)}.`, "", ...stock, "", "Рыбу ловят на рыбалке, травы растут в доме и на промысле."].join("\n"),
        kb: inline([[this.b("🎣 Рыбалка", { a: "fsh" }, "primary"), this.b("🏡 Дом", { a: "hs" })], ...up]),
      };
    }
    const need = (d: Dish) => {
      const x = DISHES[d], l = [...(x.fish ? [`${x.fish} 🐟`] : []), ...(x.herb ? [`${x.herb} 🌿`] : []), ...(x.gold ? [`${dishGold(p, d)} 🪙`] : [])];
      return `${x.e} ${x.n}: ${l.join(" и ")}`;
    };
    return {
      text: [...head, `${g.who}:`, `«${g.say}»`, "", "Что подать?", ...DISH_KEYS.map(need), "", ...stock, `🚪 Ждут у стойки: ${s.c}`, ...(s.n ? [] : ["", "Поймёте, чего хочет гость, заплатит вдвое."])].join("\n"),
      kb: inline([...pairs(DISH_KEYS.map((d) => this.b(`${DISHES[d].e} ${DISHES[d].n.split(" ").at(d === "oat" ? 0 : -1)!.replace(/^./, (c) => c.toUpperCase())}`, { a: "innS", d, n: s.n }, lack(p, d) ? "secondary" : "primary"))), ...up]),
    };
  }
  async serve(u: number, d: string, n: number): Promise<View> {
    if (!Object.hasOwn(DISHES, d)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      const r = serveGuest(p, d as Dish, n, this.c.now());
      return { ...r, pc: r.ok ? postcard(p, 0.12, this.c.rng) : null };
    });
    const name = r.who.replace(/^[^\p{L}]+/u, "");
    const pay = `      +${fmt(r.gold)} 🪙${r.xp ? `, +${fmt(r.xp)} ✨` : ""}`;
    return {
      ...this.inn(p, [...(r.ok ? [`😊 ${name} уходит с улыбкой!`, pay] : [`😐 ${name} вежливо жуёт. Хотелось другого: ${DISHES[r.want].n.toLowerCase()}.`, pay]), ...(r.pc ? [`🖼 На столе осталась открытка: «${r.pc}»`] : []), ...achLines(ach), ""]),
      snack: r.ok ? "Угадали!" : "Гость ждал другого",
    };
  }
  upgrade(p: Player): View {
    const s = innNow(p, this.c.now()), next = DECOR[s.l + 1];
    if (!next) return { text: "🪑 Зал уже лучше некуда: о нём рассказывают в столице.", kb: inline([[this.b("🍲 Харчевня", { a: "inn" }, "primary")]]) };
    return {
      text: ["🪑 Украсить зал", "", `Сейчас: ${DECOR[s.l].n}`, `Будет: ${next.n}`, "", `🪙 Цена: ${fmt(next.gold)}, у вас ${fmt(p.gold)}`, `Гости станут платить на ${Math.round(INN.decor * 100)}% больше, если угадать блюдо.`].join("\n"),
      kb: inline([[this.b("✅ Украсить", { a: "innY", l: s.l + 1 }, "positive")], [this.b("🍲 Харчевня", { a: "inn" })]]),
    };
  }
  async decorate(u: number, l: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => decorate(p, l, this.c.now()));
    return this.inn(p, [`🎉 В зале теперь ${r}!`, ""]);
  }
}
