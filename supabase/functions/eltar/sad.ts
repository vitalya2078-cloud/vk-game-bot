// Экраны сада и находок.

import { GameError, Player } from "./engine.ts";
import { achLines, Ctx } from "./features.ts";
import { FIND_PAGES, FINDS, FindPage, findPage, findReady, findTake, postcard } from "./finds.ts";
import { cross, FLOWERS, Flower, flowerOf, GARDEN, gather, have, plant, ripe, ripeAt, seedGold, sellSurplus, surplus } from "./garden.ts";
import { span } from "./life.ts";
import { btn, Button, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

const pairs = (l: Button[], n = 2) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const PAGE = 6;

export class Sad {
  constructor(private c: Ctx & { sendView(to: number, v: View): Promise<unknown> }) {}
  private b(l: string, a: Record<string, string | number>, color?: "primary" | "positive" | "negative"): Button {
    return btn.cb(l, a as { a: string }, color);
  }
  private name = (f: Flower) => this.short(f.id);
  private short = (id: string) => `${flowerOf(id)!.e} ${flowerOf(id)!.s}`;

  // ---------------- сад ----------------

  garden(p: Player, pre: string[] = []): View {
    const now = this.c.now(), g = p.data.grd, beds = g?.b ?? [], r = ripe(p, now), own = FLOWERS.filter((f) => have(p, f.id)), s = surplus(p);
    const free = GARDEN.beds - beds.length;
    return {
      text: [
        ...pre, "🌻 Ваш сад", "",
        ...beds.map((x) => `${ripeAt(x) <= now ? flowerOf(x.k)!.e : "🌱"} ${flowerOf(x.k)!.n}\n      ${ripeAt(x) <= now ? "уже в цвету!" : `ещё ${span(ripeAt(x) - now)}`}`),
        ...(free ? [`🟫 Свободных грядок: ${free}`] : []), "",
        "🌸 Срезано:", ...(own.length ? own.map((f) => `▫ ${f.e} ${f.n}: ${have(p, f.id)}`) : ["▫ пока ничего"]), "",
        ...(free ? [`Семечко стоит ${fmt(seedGold(p))} 🪙.`] : []), "Скрестите два разных цветка, и может вырасти новый.",
      ].join("\n"),
      kb: inline([
        ...(r ? [[this.b(`🧺 Собрать: ${r}`, { a: "fwH" }, "positive")]] : []),
        ...(free ? pairs(FLOWERS.filter((f) => f.t === 1).map((f) => this.b(this.name(f), { a: "fwP", f: f.id }, "primary"))) : []),
        [...(own.length > 1 ? [this.b("🌺 Скрестить", { a: "fwC" }, free ? "primary" : undefined)] : []), this.b("🔁 Обмен", { a: "fwE" })],
        ...(s.n ? [[this.b(`💰 Продать лишнее: ${s.n}`, { a: "fwS" })]] : []),
      ]),
    };
  }
  async plant(u: number, id: string): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => plant(p, id, this.c.now()));
    return { ...this.garden(p), snack: `Посажено: ${r.s}` };
  }
  async gather(u: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => ({ ...gather(p, this.c.now()), pc: postcard(p, 0.08, this.c.rng) }));
    return {
      ...this.garden(p, [
        `🧺 Собрано: ${r.list.map((f) => f.e).join("")}${r.xp ? ` +${fmt(r.xp)} ✨` : ""}`, ...r.fresh.map((f) => `🎉 Новый цветок: ${f.n}!`),
        ...(r.pc ? [`🖼 Под листом нашлась открытка: «${r.pc}»`] : []), ...achLines(ach), "",
      ]), snack: "Собрано!",
    };
  }
  async sell(u: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => sellSurplus(p));
    return { ...this.garden(p, [`💰 Продано цветов: ${r.n}, +${fmt(r.gold)} 🪙`, ""]), snack: "Продано" };
  }
  /** Выбор цветка из срезанных: листается, если видов много. */
  private pick(list: Flower[], from: number, to: (f: Flower) => Record<string, string | number>, more: Record<string, string | number>): Button[][] {
    const part = list.slice(from, from + PAGE), rows = pairs(part.map((f) => this.b(this.name(f), to(f), "primary")));
    if (list.length > PAGE) rows.push([this.b("▶ Другие", { ...more, o: from + PAGE < list.length ? from + PAGE : 0 })]);
    return rows;
  }
  async cross(u: number, p: Player, x: string, y: string, from: number): Promise<View> {
    const own = FLOWERS.filter((f) => have(p, f.id) && f.id !== x);
    if (y) {
      const { p: q, r } = await this.c.mutate(u, (p) => cross(p, x, y, this.c.now()));
      if (!r.f) return { ...this.garden(q, ["🍃 Эти двое не сошлись. Цветы целы, попробуйте другую пару.", ""]), snack: "Не сошлись" };
      return { ...this.garden(q, [r.fresh ? "✨ Проклюнулось что-то незнакомое!" : `🌱 Растёт ${r.f.n.toLowerCase()}.`, ""]), snack: "Получилось!" };
    }
    if (!own.length || (!x && own.length < 2)) return this.garden(p, ["🌺 Для скрещивания нужны два разных цветка.", ""]);
    return {
      text: ["🌺 Скрещивание", "", ...(x ? [`Первый: ${this.short(x)}`, "", "Выберите второй."] : ["Выберите первый цветок."]), "", "Сойдутся - оба уйдут в грядку, и вырастет новый.", "Не сойдутся - останутся у вас."].join("\n"),
      kb: inline([...this.pick(own, from, (f) => ({ a: "fwC", ...(x ? { x, y: f.id } : { x: f.id }) }), { a: "fwC", ...(x ? { x } : {}) }), [this.b("🌻 Сад", { a: "fw" })]]),
    };
  }

  // ---------------- обмен ----------------

  async swaps(p: Player, pre: string[] = []): Promise<View> {
    const { mine, list } = await this.c.store.swapList(p.id, 4, this.c.now() - GARDEN.swapDays * 86_400_000), can = list.filter((x) => x.can);
    return {
      text: [
        ...pre, "🔁 Обмен цветами", "",
        ...(mine ? [`Вы отдаёте: ${this.short(mine.give)}`, `Хотите: ${this.short(mine.want)}`] : ["Предложите свой цветок, и кто-нибудь откликнется."]), "",
        ...(list.length ? ["Предлагают садовники:", ...list.map((x) => `▫ ${x.name}\n      даёт ${this.short(x.give)}, хочет ${this.short(x.want)}${x.can ? "" : " (у вас нет)"}`)] : ["Чужих предложений пока нет."]),
      ].join("\n"),
      kb: inline([
        ...can.map((x) => [this.b(`${flowerOf(x.want)!.e} → ${flowerOf(x.give)!.e} ${x.name}`.slice(0, 26), { a: "fwT", t: x.player_id, g: x.give, w: x.want }, "positive")]),
        [mine ? this.b("↩ Забрать назад", { a: "fwB" }) : this.b("➕ Предложить", { a: "fwG" }, "primary")], [this.b("🌻 Сад", { a: "fw" })],
      ]),
    };
  }
  async offer(u: number, p: Player, give: string, want: string, from: number): Promise<View> {
    if ((give && !flowerOf(give)) || (want && !flowerOf(want)) || (give && give === want)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (give && want) {
      await this.c.store.swapPut(u, give, want, this.c.now());
      return this.swaps((await this.c.store.getPlayer(u))!, ["✅ Предложение на доске. Откликнутся - напишу.", ""]);
    }
    const own = FLOWERS.filter((f) => have(p, f.id));
    if (!give && !own.length) return this.garden(p, ["🔁 Менять пока нечего: сперва что-нибудь вырастите.", ""]);
    const list = give ? FLOWERS.filter((f) => f.id !== give) : own;
    return {
      text: ["🔁 Новое предложение", "", ...(give ? [`Отдаёте: ${this.short(give)}`, "", "Что хотите взамен?"] : ["Какой цветок отдаёте?", "Он уйдёт на доску, забрать назад можно в любой момент."])].join("\n"),
      kb: inline([...this.pick(list, from, (f) => ({ a: "fwG", ...(give ? { g: give, w: f.id } : { g: f.id }) }), { a: "fwG", ...(give ? { g: give } : {}) }), [this.b("🔁 Обмен", { a: "fwE" })]]),
    };
  }
  async take(u: number, owner: number, give: string, want: string): Promise<View> {
    if (!flowerOf(give) || !flowerOf(want)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.c.store.swapTake(u, owner, give, want);
    const p = (await this.c.store.getPlayer(u))!;
    await this.c.sendView(owner, {
      text: [`🔁 ${p.name} меняется с вами!`, "", `Вам: ${this.short(want)}`, `Ушёл: ${this.short(give)}`].join("\n"), kb: inline([[this.b("🌻 Сад", { a: "fw" }, "primary")]]),
    }).catch((e) => console.error("swap", e));
    return { ...(await this.swaps(p, [`🎉 Обмен состоялся: теперь у вас ${this.short(give)}`, ""])), snack: "Обмен состоялся" };
  }
  async back(u: number): Promise<View> {
    const k = await this.c.store.swapBack(u);
    return this.swaps((await this.c.store.getPlayer(u))!, [`↩ Вернулся: ${this.short(k)}`, ""]);
  }

  // ---------------- находки ----------------

  finds(p: Player): View {
    const l = FIND_PAGES.map((x) => ({ ...x, s: findPage(p, x.k), r: findReady(p, x.k) }));
    return {
      text: ["🖼 Находки", "Всё, что вы поймали, вырастили и прочли.", "", ...l.map((x) => `${x.e} ${x.n}: ${x.s.got} из ${x.s.all}${x.r ? "   🎁" : ""}`), "", "Награда ждёт за половину страницы и за всю.", `За полную: +${FINDS.gems} 💎 и золото.`].join("\n"),
      kb: inline(pairs(l.map((x) => this.b(`${x.e} ${x.n}`, { a: "fdV", k: x.k }, x.r ? "positive" : "primary")))),
    };
  }
  page(p: Player, k: string, pre: string[] = []): View {
    const x = FIND_PAGES.find((y) => y.k === k);
    if (!x) throw new GameError("Такой страницы нет.");
    const s = findPage(p, x.k), tip = { fish: "Новые виды ловятся на рыбалке.", fl: "Новые цветы выводят в саду.", pc: "Открытки оставляют гости харчевни, а ещё они попадаются в саду, загадках и бутылках.", end: "Концовки прячутся в «Историях»." }[x.k];
    return {
      text: [...pre, `${x.e} ${x.n}: ${s.got} из ${s.all}`, "", ...(s.lines.length ? s.lines : ["Пока пусто."]), ...(x.k === "fl" && s.lines.length < s.all ? [`❔ и ещё неизвестных: ${s.all - s.lines.length}`] : []), "", tip].join("\n"),
      kb: inline([...(findReady(p, x.k) ? [[this.b("🎁 Забрать", { a: "fdR", k: x.k }, "positive")]] : []), [this.b("🖼 Находки", { a: "fd" })]]),
    };
  }
  async reward(u: number, k: string): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => findTake(p, k as FindPage));
    return { ...this.page(p, k, [`🎁 +${fmt(r.gold)} 🪙${r.gems ? `, +${r.gems} 💎` : ""}`, ...achLines(ach), ""]), snack: "Награда ваша" };
  }
}
