// Торговый квартал, банк, игорный дом, мини-игры, поиск с опечатками.

import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { mods, newPlayerData, Player } from "../supabase/functions/eltar/engine.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import {
  BANK, bankMove, bankSync, Chest, CHESTS, goodPrice, Mat, matPrice, openChest, tradeMat, unit, buyElixir,
} from "../supabase/functions/eltar/economy.ts";
import { Bj, bjEnd, clash, JACKPOT, LADDER, lockHint, lossCap, race, RACERS, runes, score } from "../supabase/functions/eltar/casino.ts";
import { closest, dist, find, fixLayout, similar } from "../supabase/functions/eltar/nav.ts";

const A = 951, B = 952, H = 3_600_000, DAY = 24 * H;
type T = Awaited<ReturnType<typeof makeBot>>;
const lastAny = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
const snack = (t: T) => JSON.stringify(t.vk.last("messages.sendMessageEventAnswer").event_data ?? "");
const get = async (t: T, u = A) => (await t.store.getPlayer(u))!;
const hero = (level = 25, gold = 1e7): Player => ({
  id: 1, name: "Т", cls: "warrior", level, xp: 0, gold, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(0),
});
async function world(seed?: number) {
  const t = await makeBot({ seed });
  await t.press(A, { a: "cls", c: "warrior" });
  const p = await get(t);
  p.level = 20;
  p.gold = 200_000;
  p.data.kbv = KB_VER;
  delete p.data.askName;
  delete p.data.tut;
  assert(await t.store.savePlayer(p));
  t.vk.reset();
  return t;
}

Deno.test("игры на золото: возврат ниже 100%, но не грабительский", () => {
  const rng = seeded(77), N = 400_000;
  let s = 0, jack = 0;
  for (let i = 0; i < N; i++) {
    const r = runes(rng);
    s += r.k;
    if (r.jack) jack++;
  }
  const slots = s / N + JACKPOT.feed + (jack / N) * JACKPOT.base / JACKPOT.full;
  assert(slots > 0.9 && slots < 1, `руны ${slots}`);
  // двадцать одно: разумный игрок (стоит с 17, а против слабой карты с 13)
  s = 0;
  const d = () => 2 + Math.floor(rng() * 13);
  for (let i = 0; i < N; i++) {
    const b: Bj = { s: 1, me: [d(), d()], foe: [d(), d()] };
    const weak = b.foe[0] >= 2 && b.foe[0] <= 6;
    while (score(b.me) < (weak ? 13 : 17)) b.me.push(d());
    s += bjEnd(b, rng);
  }
  assert(s / N > 0.9 && s / N < 1, `двадцать одно ${s / N}`);
  const wins = RACERS.map(() => 0);
  for (let i = 0; i < N; i++) wins[race(rng)]++;
  wins.forEach((w, i) => assert(w / N * RACERS[i].x > 0.9 && w / N * RACERS[i].x < 1, `${RACERS[i].n} ${w / N * RACERS[i].x}`));
  LADDER.forEach((x, i) => assert(x * (2 / 3) ** (i + 1) > 0.88 && x * (2 / 3) ** (i + 1) < 1));
  assertEquals([score([14, 14]), score([14, 13]), score([14, 9, 5]), score([12, 11, 2])], [12, 21, 15, 22]);
  assertEquals([clash(0, 1), clash(1, 2), clash(2, 0), clash(1, 0), clash(2, 2)], [1, 1, 1, -1, 0]);
  assertEquals([lockHint([0, 1, 2], [0, 2, 4]), lockHint([0, 1, 2], [2, 0, 1])], [[1, 1], [0, 3]]);
});

Deno.test("цены: сундуки в среднем дешевле не выходят, ресурсы не перепродать, скидка дня работает", () => {
  const rng = seeded(5);
  for (const level of [1, 25, 300]) {
    for (const k of Object.keys(CHESTS) as Chest[]) {
      if (level < CHESTS[k].level) continue;
      const p = hero(level, 1e12);
      p.data.nl = true;
      const day = "2027-01-01", N = 4000;
      let got = 0;
      const pr = (m: Mat) => matPrice(p, m, day).buy;
      for (let i = 0; i < N; i++) {
        const g0 = p.gold, pot = { ...p.data.potions }, m = { stone: 0, ...p.data.mats };
        const r = openChest(p, k, day, rng);
        got += p.gold - g0 + goodPrice(p, `c:${k}`, day);
        got += (p.data.potions.small - pot.small) * 25 + (p.data.potions.big - pot.big) * 70;
        got += (p.data.mats.ore - m.ore) * pr("ore") + (p.data.mats.herb - m.herb) * pr("herb") + ((p.data.mats.stone ?? 0) - m.stone) * pr("stone");
        if (r.item) got += (40 + 18 * level) * [1, 1.5, 6, 18][r.item.rarity];
        p.data.inv = [];
      }
      const back = got / N / (unit(p) * CHESTS[k].k);
      assert(back > 0.5 && back < 1.35, `${k} ур. ${level}: ${back.toFixed(2)}`);
    }
  }
  const p = hero();
  let lo = 1e9, hi = 0;
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(2027, 0, 1) + i * DAY).toISOString().slice(0, 10), x = matPrice(p, "ore", day);
    lo = Math.min(lo, x.buy);
    hi = Math.max(hi, x.sell);
  }
  assert(hi < lo, `купил за ${lo}, продал за ${hi}`);
  assertEquals(tradeMat(p, "ore", 50, "d"), -50 * matPrice(p, "ore", "d").buy);
  tradeMat(p, "ore", 50, "d");
  assertThrows(() => tradeMat(p, "ore", 10, "d"), Error, "ещё 0");
  assertThrows(() => tradeMat(p, "ore", -101, "d"), Error, "есть 100");
  assertThrows(() => tradeMat(p, "ore", 10, "e", 1), Error, "обновилась");
  assertThrows(() => tradeMat(p, "ore", 0.5, "e"), Error);
});

Deno.test("банк: проценты за полные сутки, предел, вклад перед самым начислением не обманет", () => {
  const p = hero(25, 100_000);
  bankMove(p, 10_000, 0);
  assertEquals(bankSync(p, DAY - 1), 0);
  assertEquals(bankSync(p, DAY), 100);
  bankMove(p, 90_000, 2 * DAY - 1);
  assertEquals(bankSync(p, 2 * DAY), 0, "свежее золото ждёт");
  const g = p.data.bnk!.g;
  bankSync(p, 100 * DAY);
  assertEquals(p.data.bnk!.g - g, unit(p) * BANK.days, "не больше недели и награды задания в день");
  assertThrows(() => bankMove(p, -p.data.bnk!.g - 1, 100 * DAY), Error, "только");
  assertThrows(() => bankMove(p, NaN, 100 * DAY), Error);
  assertThrows(() => bankMove(p, 0, 100 * DAY), Error);
  const all = p.data.bnk!.g + p.gold;
  bankMove(p, -p.data.bnk!.g, 100 * DAY);
  assertEquals(p.gold, all);
  const b = structuredClone(mods(p));
  buyElixir(p, "xp", 0);
  assertEquals(Math.round((mods(p).xp - b.xp) * 100), 20, "ровно +20%");
  for (let i = 0; i < 3; i++) buyElixir(p, "xp", 0);
  assertThrows(() => buyElixir(p, "xp", 0), Error, "Запас");
});

Deno.test("через бота: все отделы, покупки, банк словами, эликсир кончается", async () => {
  const t = await world();
  for (const a of ["shop", "shP", "elx", "res", "chs", "lux", "bnk", "gm", "tavern", "sl0", "bj", "rc", "dr", "lk", "mi", "mg", "find"]) {
    await t.press(A, { a });
    const v = lastAny(t);
    assert(!/—|–/.test(v.message), `длинное тире: ${a}`);
    const rows = (typeof v.keyboard === "string" ? JSON.parse(v.keyboard) : v.keyboard).buttons;
    assert(rows.every((r: never) => rowFits(r)), `подписи: ${a}`);
  }
  const g0 = (await get(t)).gold;
  await t.press(A, { a: "elx" });
  const buy = kbPayloads(lastAny(t)).find((p) => p.a === "elB" && p.k === "atk")!;
  await t.press(A, buy);
  assertEquals((await get(t)).gold, g0 - Number(buy.v));
  await t.press(A, { a: "hero" });
  assertMatch(lastAny(t).message, /\+10% атаки, ещё/);
  t.advance(3 * H);
  await t.press(A, { a: "hero" });
  assert(!/\+10% атаки, ещё/.test(lastAny(t).message));
  await t.press(A, { a: "chs" });
  const iron = kbPayloads(lastAny(t)).find((p) => p.k === "iron")!;
  await t.press(A, iron);
  assertMatch(lastAny(t).message, /Сундук открыт/);
  const roy = kbPayloads(lastAny(t)).find((p) => p.k === "royal")!;
  await t.press(A, roy);
  await t.press(A, roy);
  assertMatch(snack(t), /уже куплен/);
  await t.press(A, { a: "lxB", i: 0 });
  await t.press(A, { a: "lxB", i: 0 });
  assertMatch(snack(t), /уже куплено/);
  const g1 = (await get(t)).gold;
  await t.press(A, { a: "lxT", t: "rich1" });
  assertEquals((await get(t)).gold, g1, "сначала вопрос");
  await t.press(A, { a: "lxT", t: "rich1", y: 1 });
  assertEquals((await get(t)).data.title, "x:rich1");
  await t.msg(A, "вклад 500");
  assertMatch(lastAny(t).message, /На вкладе: 500/);
  await t.msg(A, "снять все");
  assertEquals((await get(t)).data.bnk!.g, 0);
  await t.msg(A, "снять 5");
  assertMatch(lastAny(t).message, /только 0/);
  await t.press(A, { a: "res", k: "herb" });
  const v = Number(kbPayloads(lastAny(t)).find((p) => p.a === "rsT")!.v);
  await t.press(A, { a: "rsT", k: "herb", n: 10, v });
  await t.press(A, { a: "rsT", k: "herb", n: 0, v });
  assertEquals((await get(t)).data.mats.herb, 0);
});

Deno.test("игорный дом через бота: золото сходится, двойные нажатия, клад, предел за день", async () => {
  const t = await world(9);
  await t.press(A, { a: "gmS", g: "sl0", v: 100 });
  assertMatch(lastAny(t).message, /Ставка: 100/);
  await t.press(A, { a: "gmS", g: "sl0", v: 777 });
  assertMatch(snack(t), /Такой ставки нет/);
  for (const s of [-5, 5, 1.5, 6000, "x"]) await t.press(A, { a: "slG", s });
  assertEquals((await get(t)).gold, 200_000, "кривые ставки не прошли");
  const pool0 = (await t.store.jackpot(0, 0, JACKPOT.base)).pool;
  await t.press(A, { a: "slG", s: 1000 });
  assertEquals((await t.store.jackpot(0, 0, JACKPOT.base)).pool, pool0 + 20);
  const won = await Promise.all([t.store.jackpot(0, 1, JACKPOT.base), t.store.jackpot(0, 1, JACKPOT.base)]);
  assertEquals(won.map((x) => x.won).sort((a, b) => a - b), [JACKPOT.base, pool0 + 20]);
  // двадцать одно: доиграть 12 партий
  for (let i = 0; i < 12; i++) {
    const g = (await get(t)).gold;
    await Promise.all([t.press(A, { a: "bjG", s: 100 }), t.press(A, { a: "bjG", s: 100 })]);
    let p = await get(t);
    for (let k = 0; p.data.gm!.bj && k < 9; k++) {
      const n = p.data.gm!.bj.me.length, act = score(p.data.gm!.bj.me) < 15 ? "bjH" : "bjS";
      await t.press(A, { a: act, n });
      await t.press(A, { a: act, n });
      p = await get(t);
    }
    assert(!p.data.gm!.bj);
    assert([-200, -100, 0, 50, 100, 150, 200, 250, 300].includes(p.gold - g), `изменение ${p.gold - g}`);
  }
  // двери: старая кнопка второй раз не сработает
  for (let i = 0; i < 6; i++) {
    const g = (await get(t)).gold;
    await t.press(A, { a: "drG", s: 100 });
    await t.press(A, { a: "drT", k: 0 });
    assertMatch(snack(t), /Сначала пройдите/);
    await t.press(A, { a: "drP", k: 0 });
    const p = await get(t);
    if (p.data.gm!.dr) {
      await t.press(A, { a: "drP", k: 0 });
      assertMatch(snack(t), /уже сделан/);
      await t.press(A, { a: "drT", k: 1 });
      assertEquals((await get(t)).gold, g + 45);
    } else assertEquals(p.gold, g - 100);
  }
  const g = (await get(t)).gold;
  await t.press(A, { a: "rcG", i: 0, s: 100 });
  assert([-100, 110].includes((await get(t)).gold - g));
  const q = await get(t);
  q.data.gm!.lost = lossCap(q) - 50;
  await t.store.savePlayer(q);
  for (const x of [{ a: "slG", s: 100 }, { a: "dice", s: 100 }, { a: "rcG", i: 1, s: 100 }]) {
    await t.press(A, x);
    assertMatch(snack(t), /На сегодня хватит/);
  }
  t.advance(DAY);
  await t.press(A, { a: "rcG", i: 1, s: 100 });
  assert(!/хватит/.test(snack(t)));
});

Deno.test("мини-игры: замок, копи, маг - награды, три попытки в день, без ставок", async () => {
  const t = await world(4);
  const U = unit(await get(t));
  let g = (await get(t)).gold;
  await t.press(A, { a: "lkG" });
  let lk = (await get(t)).data.gm!.lk!;
  assertEquals(new Set(lk.c).size, 3);
  await t.press(A, { a: "lkP", i: lk.c[0], n: 0 });
  await t.press(A, { a: "lkP", i: lk.c[0], n: 1 });
  assertMatch(snack(t), /не повторяются/);
  await t.press(A, { a: "lkX", n: 1 });
  for (let i = 0; i < 3; i++) await t.press(A, { a: "lkP", i: lk.c[i], n: i });
  assertEquals((await get(t)).gold - g, Math.round(U * 1.4));
  await t.press(A, { a: "lkG" });
  lk = (await get(t)).data.gm!.lk!;
  const bad = [lk.c[1], lk.c[2], lk.c[0]];
  g = (await get(t)).gold;
  for (let k = 0; k < 5; k++) for (let i = 0; i < 3; i++) await t.press(A, { a: "lkP", i: bad[i], n: k * 4 + i });
  assertMatch(lastAny(t).message, /заклинило/);
  assertEquals((await get(t)).gold, g);
  await t.press(A, { a: "miG" });
  await t.press(A, { a: "miT" });
  assertMatch(snack(t), /Сначала откройте/);
  await t.press(A, { a: "miP", i: 4 });
  const mn = (await get(t)).data.gm!.mn!;
  assert(!mn.t.includes(4) && mn.t.length === 2);
  assertMatch(JSON.stringify(lastAny(t).keyboard), /"label\\?":\\?"2/, "в центре видно обе ловушки");
  const ore = (await get(t)).data.mats.ore;
  for (let i = 0; i < 9; i++) if (i !== 4 && !mn.t.includes(i)) await t.press(A, { a: "miP", i });
  assertEquals([(await get(t)).gold - g, (await get(t)).data.mats.ore - ore], [Math.round(U * 0.84), 10]);
  await t.press(A, { a: "miG" });
  await t.press(A, { a: "miP", i: 0 });
  g = (await get(t)).gold;
  await t.press(A, { a: "miP", i: (await get(t)).data.gm!.mn!.t[0] });
  assertMatch(lastAny(t).message, /Ловушка[\s\S]*💣/);
  assertEquals((await get(t)).gold - g, Math.round(Math.round(U * 0.12) * 0.5));
  for (let k = 0; k < 3; k++) {
    await t.press(A, { a: "mgG" });
    for (let n = 0; n < 60 && (await get(t)).data.gm!.mg; n++) await t.press(A, { a: "mgP", i: ((await get(t)).data.gm!.mg!.h + 2) % 3, n });
    assert(!(await get(t)).data.gm!.mg);
  }
  await t.press(A, { a: "mgG" });
  assertMatch(snack(t), /попытки закончились/);
  t.advance(DAY);
  await t.press(A, { a: "mgG" });
  assert((await get(t)).data.gm!.mg);
});

Deno.test("поиск: опечатки, раскладка, похожие слова, исправление команд", async () => {
  assertEquals([dist("лавка", "лаква"), dist("рыбалка", "рыблка"), dist("дом", "дом")], [1, 1, 0]);
  assertEquals([fixLayout("kfdrf"), fixLayout("банк"), fixLayout("rfpbyj")], ["лавка", "банк", "казино"]);
  assertEquals(closest("магазн", ["лавка", "магазин"]), "магазин");
  assertEquals(closest("дор", ["дом", "дар"]), null, "короткие слова не угадываем");
  assertEquals(find("рыбылка")[0]?.b, "🎣 Рыбалка");
  assertEquals(find("казено")[0]?.b, "🎲 Игры");
  assertEquals(similar("ъъъъъ щщщщ"), []);
  const t = await world();
  const ask = async (s: string) => {
    t.advance(6000);
    await t.msg(A, s);
    return String(lastAny(t).message);
  };
  assertMatch(await ask("магазн"), /Понял как «магазин»[\s\S]*Торговый квартал/);
  assertMatch(await ask("kfdrf"), /Торговый квартал/);
  assertMatch(await ask("кузнеца"), /Кузниц/i);
  assertMatch(await ask("казино"), /Игры таверны/);
  assertMatch(await ask("вещи"), /В сумке/);
  assertMatch(await ask("перевсти 12 500"), /имели в виду[\s\S]*перевести 12 500/);
  const g = (await get(t)).gold;
  assertMatch(await ask("ксоти 50"), /кости 50/);
  assertEquals((await get(t)).gold, g, "опечатка сама не ставит золото");
  await t.press(A, kbPayloads(lastAny(t)).find((p) => p.a === "say")!);
  assertMatch(lastAny(t).message, /Борн:/);
  assertMatch(await ask("951"), /профиль 951/);
  // беседа: подсказка только если обратились к боту
  const CHAT = 2_000_000_077;
  t.vk.reset();
  await t.msg(A, "викторна", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 0);
  await t.msg(A, "Эль, викторна", { peer_id: CHAT });
  assertMatch(lastAny(t).message, /Эль, викторина/);
  t.vk.reset();
  await t.msg(A, "Эль, абырвалг", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 1, "позвали по имени с запятой - без ответа не оставляем");
  await t.msg(A, "Эль, абырвалгус", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 1, "но и не частим");
  assert(B > A);
});

Deno.test("сообщение ушло наверх: по кнопке переезжает вниз, старое исчезает, копий не бывает", async () => {
  const t = await world();
  t.vk.lastCmid.set(A, 10);
  await t.press(A, { a: "bnk" }, A, 10);
  assertEquals([t.vk.last("messages.edit").cmid, t.vk.calls.some((c) => c.method === "messages.delete")], [10, false], "последнее правим на месте");
  t.vk.reset();
  t.vk.lastCmid.set(A, 15);
  await t.press(A, { a: "tavern" }, A, 10);
  assert(!t.vk.calls.some((c) => c.method === "messages.edit"));
  assertMatch(t.vk.last().message, /[Кк]ост/);
  assertEquals(t.vk.last("messages.delete").cmids, "10");
  const id = t.vk.cmid;
  t.vk.lastCmid.set(A, id);
  await t.press(A, { a: "bnk" }, A, 10);
  assertEquals([t.vk.last("messages.edit").cmid, t.vk.calls.filter((c) => c.method === "messages.send").length], [id, 1], "нажатие на старую копию правит новую");
  t.vk.reset();
  t.vk.lastCmid.clear();
  await t.press(A, { a: "tavern" }, A, 77);
  assertEquals(t.vk.last("messages.edit").cmid, 77, "ВК не ответил - правим на месте");
});
