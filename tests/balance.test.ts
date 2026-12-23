// Баланс золота: цены от уровня, мастерская заточка, налог на дом, дневная норма героя без ограничений, учёт в сводке.
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { BALANCE, RARITIES, SLOTS } from "../supabase/functions/eltar/content.ts";
import {
  battleTurn, brewPrice, forge, forgeCost, gearCraftCost, makeItem, invMax, mobScale, mods, newPlayerData, Player, potionPrice, power, sellPrice, shopGearPrice, shopStock,
  startBattle, tick, tierForLevel,
} from "../supabase/functions/eltar/engine.ts";
import { dueNotices, markNotices, noticeText } from "../supabase/functions/eltar/progress.ts";
import { buildRoom, collectHome, homeTax, payTax, pullRod } from "../supabase/functions/eltar/life.ts";
import { FISHING, homeStock } from "../supabase/functions/eltar/meta3.ts";
import { goldLines, GoldReport } from "../supabase/functions/eltar/goldstat.ts";
import { kbPayloads, makeBot, seeded } from "./harness.ts";

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 22, 9);
function hero(level: number, up = 0, rarity = 2): Player {
  const p = { id: 1, name: "Т", cls: "paladin", level, xp: 0, gold: 0, gems: 0, pvp: 0, version: 1, data: newPlayerData(T0) } as unknown as Player;
  for (const s of SLOTS) p.data.eq[s] = Object.assign(makeItem(p, seeded(5), s, level, tierForLevel(level), rarity), { up });
  tick(p, T0);
  p.data.hp = 1e9;
  tick(p, T0);
  return p;
}
const LEVELS = [1, 5, 10, 25, 50, 100, 288, 500, 1000];

Deno.test("цены: до 10 уровня прежние, дальше растут, перепродажа всегда в минус", () => {
  for (let l = 1; l <= 10; l++) {
    assertEquals([potionPrice(l, "small"), potionPrice(l, "big"), brewPrice(l, "small"), brewPrice(l, "big"), shopGearPrice(l)], [25, 70, 5, 15, 40 + 18 * l]);
  }
  for (let l = 1; l < 1000; l++) {
    assert(shopGearPrice(l + 1) > shopGearPrice(l) && potionPrice(l + 1, "small") >= potionPrice(l, "small"));
    assert(brewPrice(l, "big") < potionPrice(l, "big") && brewPrice(l, "small") < potionPrice(l, "small"));
  }
  for (const l of LEVELS) {
    const p = hero(l);
    assert(sellPrice(makeItem(p, seeded(1), "weapon", l, tierForLevel(l), 0)) < shopGearPrice(l));
    for (let d = 1; d < 20; d++) for (const x of shopStock(p, `2026-12-${d}`)) assert(sellPrice(x.item) < x.price, `${l}`);
    for (let r = 1; r < RARITIES.length; r++) {
      const it = makeItem(p, seeded(1), "weapon", l, tierForLevel(l), r);
      for (it.up = 0; it.up < 10; it.up++) {
        const was = sellPrice(it);
        assert(sellPrice({ ...it, up: it.up + 1 }) - was <= forgeCost(it).gold, `ур. ${l}, редкость ${r}, +${it.up}`);
      }
    }
    assert(gearCraftCost(p).gold >= shopGearPrice(l));
  }
});

Deno.test("мастерская заточка: с 50 уровня, без отката, врага и цену продажи не поднимает", () => {
  const low = hero(49, 10);
  low.gold = 1e9;
  assertThrows(() => forge(low, "weapon", () => 0), Error, "с 50 уровня");
  const p = hero(100, 10), it = p.data.eq.weapon!;
  p.gold = 1e9;
  const before = [mobScale(p), sellPrice(it), power(p)];
  assertEquals(forge(p, "weapon", () => 0.99), { ok: false, item: it, lost: 0 });
  assertEquals(it.up, 10);
  for (let i = 0; i < 5; i++) assert(forge(p, "weapon", () => 0).ok);
  assertEquals([mobScale(p), sellPrice(it)], before.slice(0, 2));
  assert(power(p) > before[2]);
  assertThrows(() => forge(p, "weapon", () => 0), Error, "до +15");
  // средняя цена от +10 до +15: около 745 заданий дня
  let sum = 0;
  for (let u = 10; u < 15; u++) sum += forgeCost({ ...it, up: u }).gold / forgeCost({ ...it, up: u }).chance;
  assert(Math.abs(sum / (60 + 20 * it.ilvl) - 745) < 8, `${sum}`);
});

Deno.test("налог на дом: бонус без золота, урожай вдвое, вперёд не больше двух недель, без долгов", () => {
  const p = hero(100);
  p.data.home = { l: { bed: 10, hall: 10, garden: 10, mine: 10, hearth: 10, store: 10 }, t: T0 };
  const m0 = mods(p), cost = homeTax(p);
  assertEquals(cost, 2060 * 60);
  p.gold = cost * 3;
  assertThrows(() => payTax(p, T0, cost - 1), Error, "изменилась");
  payTax(p, T0, cost);
  const m1 = mods(p);
  assert(Math.abs(m1.xp - m0.xp - 0.1) < 1e-9 && Math.abs(m1.hp - m0.hp - 0.1) < 1e-9);
  assertEquals(m1.gold, m0.gold);
  assertEquals(homeStock(p.data, T0 + DAY), { herb: 60, ore: 40 });
  payTax(p, T0 + 1000, cost);
  assertThrows(() => payTax(p, T0 + 2000, cost), Error, "вперёд");
  assertEquals(p.gold, cost);
  // срок вышел: всё как до оплаты, золото цело, урожай последних суток удвоен только под оплатой
  const end = T0 + 14 * DAY;
  p.data.home!.t = end - DAY;
  tick(p, end + DAY);
  assertEquals([mods(p), p.gold], [m0, cost], "первую неделю просто нет бонуса");
  assertEquals(homeStock(p.data, end + DAY), { herb: 90, ore: 60 });
  // новая оплата: старый урожай уходит в запасы, а не теряется
  const h = p.data.mats.herb;
  payTax(p, end + DAY, cost);
  assertEquals(p.data.mats.herb - h, 90);
  const q = hero(19);
  q.gold = 1e9;
  q.data.home = { l: { bed: 3, hall: 3 }, t: T0 };
  assertThrows(() => payTax(q, T0, homeTax(q)), Error, "с 20 уровня");
});

Deno.test("налог на дом: неделя без оплаты - вполовину, две - печать, одна оплата возвращает всё, комнаты целы", () => {
  const p = hero(100), full = { bed: 10, hall: 10, garden: 10, mine: 10, hearth: 10, store: 9 };
  p.data.home = { l: { ...full }, t: T0 };
  p.gold = 1e9;
  const bag = invMax(p);
  const m0 = mods(p), rooms = (t: number) => { tick(p, t); return +(m0.gold - mods(p).gold).toFixed(3); };
  // ни разу не платил: неделя даётся с первого захода
  assertEquals([rooms(T0), p.data.home.debt, rooms(T0 + 7 * DAY - 1)], [0, T0, 0]);
  assertEquals([rooms(T0 + 7 * DAY), p.data.home.st], [0.05, 1]);
  p.data.home.t = T0 + 8 * DAY;
  assertEquals(homeStock(p.data, T0 + 9 * DAY), { herb: 15, ore: 10 }, "урожай вполовину");
  assertEquals([rooms(T0 + 14 * DAY), p.data.home.st], [0.1, 2]);
  p.data.home.t = T0 + 15 * DAY;
  assertEquals(homeStock(p.data, T0 + 16 * DAY), { herb: 0, ore: 0 });
  p.data.mats.ore = 1000;
  assertThrows(() => buildRoom(p, "store", T0 + 16 * DAY), Error, "опечатан");
  assertThrows(() => collectHome(p, T0 + 16 * DAY), Error, "опечатан");
  assertEquals(invMax(p), bag, "кладовая открыта и под печатью");
  // год спустя - цена той же одной недели
  tick(p, T0 + 365 * DAY);
  const g = p.gold, cost = homeTax(p);
  payTax(p, T0 + 365 * DAY, cost);
  assertEquals([g - p.gold, p.data.home.st, p.data.home.debt, p.data.home.l], [cost, undefined, undefined, full]);
  assertEquals(homeStock(p.data, T0 + 365 * DAY), { herb: 0, ore: 0 }, "время под печатью урожая не даёт");
  assert(mods(p).gold === m0.gold && mods(p).xp > m0.xp);
  // новичка налог не трогает
  const q = hero(19);
  q.data.home = { l: { bed: 3, hall: 3 }, t: T0 };
  tick(q, T0);
  tick(q, T0 + 60 * DAY);
  assertEquals([q.data.home.debt, q.data.home.st], [undefined, undefined]);
});

Deno.test("налог на дом: предупреждаем за сутки до запустения и до печати, по одному разу", () => {
  const p = hero(30);
  p.data.home = { l: { bed: 3, hall: 3 }, t: T0, tx: { f: T0 - 7 * DAY, e: T0 } };
  const at = (days: number) => { const now = T0 + days * DAY, k = dueNotices(p, now).filter((x) => x === "tax"); const s = k.length ? noticeText(p, k, now) : ""; markNotices(p, k, now); return s; };
  assertEquals([at(-1), at(1), at(5)], ["", "", ""]);
  assertMatch(at(6.2), /обветшает/);
  assertEquals([at(6.5), at(8)], ["", ""]);
  assertMatch(at(13.1), /опечатают/);
  assertEquals([at(13.5), at(20)], ["", ""]);
});

Deno.test("герой без ограничений: сверх дневной нормы золота и вещей нет, на следующий день снова есть", () => {
  const p = hero(100);
  p.data.nl = true;
  tick(p, T0);
  const fight = () => {
    p.data.hp = 1e9;
    startBattle(p, 1, () => 0.5);
    p.data.battle!.mob.hp = 1;
    return battleTurn(p, "hit", () => 0.01).rewards!;
  };
  p.data.pd!.n.fight = BALANCE.paid.fight - 1;
  p.data.inv = [];
  assert(fight().gold > 0);
  const inv = p.data.inv.length, r = fight();
  assertEquals([r.gold, r.unpaid, r.item, p.data.inv.length], [0, true, undefined, inv]);
  assert(r.xp > 0);
  tick(p, T0 + DAY);
  assert(fight().gold > 0);
  // рыба
  const rng = seeded(4), f = () => {
    p.data.fish!.q = { x: "up" as never, s: 0 };
    return pullRod(p, "up" as never, rng, T0);
  };
  p.data.fish = { c: 10, t: T0, n: 0, v: 0, got: 0, rec: {} };
  for (let i = 0; i < FISHING.paid; i++) f();
  const was = [p.gold, p.data.fish.v, p.data.fish.n, p.data.mats.ore];
  for (let i = 0; i < 100; i++) assert(f().free);
  assertEquals([p.gold, p.data.fish.v, p.data.fish.n, p.data.mats.ore], was);
});

Deno.test("сводка: строки и сигналы", () => {
  const g: GoldReport = {
    made: 1000, spent: 200, total: 5000, week_made: 7000, week_spent: 1000, hours: 200, stock: 25,
    top: [{ name: "А", num: 1, level: 1, made: 30_000, spent: 0, nl: false }],
  };
  const s = goldLines(g).join("\n");
  assertMatch(s, /появилось: 1.?000\n[\s\S]*разница: \+800[\s\S]*⚠ золото копится[\s\S]*⚠ А \(ID 1\)[\s\S]*⚠ у героев запас на 25/);
  assert(!/⚠/.test(goldLines({ ...g, hours: 10, stock: null, top: [] }).join("\n")));
});

Deno.test("через бота: учёт золота, дуэль с комиссией и лимитом, экран налога", async () => {
  const A = 9101, B = 9102, t = await makeBot({ start: Date.now(), admins: [A], owner: A, seed: 3 });
  for (const u of [A, B]) {
    await t.press(u, { a: "cls", c: "warrior" });
    await t.press(u, { a: "nmK" });
    const p = (await t.store.getPlayer(u))!;
    Object.assign(p.data, { kbv: KB_VER, home: { l: { bed: 3, hall: 3 }, t: t.now() } });
    delete p.data.askName;
    p.level = 25;
    p.gold = 20_000;
    await t.store.savePlayer(p);
  }
  const flow = async () => (await t.db.query<any>("select coalesce(sum(made),0)::int m, coalesce(sum(spent),0)::int s from eltar.gold_flow")).rows[0];
  const gold = async (u: number) => (await t.store.getPlayer(u))!.gold;
  // перевод внутри одной транзакции не раздувает учёт
  const f0 = await flow();
  assert(await t.store.transfer(A, B, 500));
  assertEquals(await flow(), f0);
  // вклад в банк - не трата
  const p = (await t.store.getPlayer(A))!;
  p.gold -= 1000;
  p.data.bnk = { g: 1000, t: t.now() };
  await t.store.savePlayer(p);
  assertEquals(await flow(), f0);
  // дуэль: проигранное считается в лимит, комиссия сгорает
  const before = await gold(A) + await gold(B);
  await t.press(A, { a: "dlI", t: B, s: 4000 });
  const d = (await t.db.query<any>("select max(id)::int id from eltar.duels")).rows[0].id;
  await t.press(B, { a: "duelA", d });
  assertEquals(await gold(A) + await gold(B), before - 200);
  assertEquals((await flow()).s - f0.s, 200);
  await t.press(A, { a: "dlI", t: B, s: 4000 });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /может поставить сегодня не больше/);
  // налог
  await t.press(A, { a: "hsT" });
  const m = t.vk.last("messages.edit") ?? t.vk.last();
  const pay = kbPayloads(m).find((x) => x.a === "hsP");
  assertEquals(pay!.s, 560 * 6);
  const g0 = await gold(A);
  await t.press(A, pay!);
  assertEquals(await gold(A), g0 - 560 * 6);
  const g = await t.store.goldReport();
  assertEquals([g.top.length, g.spent], [2, (await flow()).s]);
  await t.msg(A, "adm-сводка");
  assertMatch(t.vk.last().message, /🪙 Золото игры[\s\S]*появилось[\s\S]*потрачено/);
  await t.db.close();
});
