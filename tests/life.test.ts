// Занятия: рыбалка, питомцы, экспедиции, дом, контракты, комплекты, перерождение.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded, offers } from "./harness.ts";
import { invMax, makeItem, mods, newPlayerData, Player, stats, tick } from "../supabase/functions/eltar/engine.ts";
import { SLOTS } from "../supabase/functions/eltar/content.ts";
import { baitLeft, buildRoom, castRod, claimContract, collectHome, contracts, pullRod, rebirth, sellFish } from "../supabase/functions/eltar/life.ts";
import { claimTrips, feedPet, growPet, learnSkill, repeatTrips, resetSkills, stageLack, startTrip, tripBase, tripSlots, tripTime } from "../supabase/functions/eltar/pets.ts";
import { dueNotices, markNotices } from "../supabase/functions/eltar/progress.ts";
import { spaced } from "../supabase/functions/eltar/vk.ts";
import { HOME, petLevel, roomCost } from "../supabase/functions/eltar/meta3.ts";

const NOW = Date.UTC(2026, 11, 22, 12), H = 3_600_000;
const hero = (level = 20): Player => ({ id: 5, name: "Т", cls: "warrior", level, xp: 0, gold: 1e6, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(NOW) });

Deno.test("рыбалка: наживка тратится и возвращается, верный ответ ловит всегда, кот на десятой", () => {
  const p = hero(), rng = seeded(3);
  for (let i = 0; i < 10; i++) {
    castRod(p, rng, NOW);
    const c = p.data.fish!.c;
    castRod(p, rng, NOW);
    assertEquals(p.data.fish!.c, c, "повторное нажатие наживку не тратит");
    const r = pullRod(p, p.data.fish!.q!.x, rng, NOW);
    assert(r.ok && r.fish);
    assertEquals(!!r.cat, i === 9);
    assertThrows(() => pullRod(p, "hook", rng, NOW));
  }
  assertThrows(() => castRod(p, rng, NOW), Error, "Наживка");
  assertEquals(baitLeft(p, NOW + 41 * 60_000), 2);
  castRod(p, rng, NOW + 41 * 60_000);
  assertEquals(p.data.fish!.c, 1);
  delete p.data.fish!.q;
  const g = p.gold, v = p.data.fish!.v;
  assertEquals(sellFish(p), { n: 10, gold: v });
  assertEquals(p.gold, g + v);
  assertThrows(() => sellFish(p));
});

Deno.test("питомец: корм, рост бонуса; в экспедиции бонуса нет; добыча один раз", () => {
  const p = hero(), rng = seeded(4);
  p.data.pets = ["wolf"]; p.data.pet = "wolf"; p.data.mats.herb = 1000;
  const a = mods(p).hp;
  for (let i = 0; i < 5; i++) feedPet(p, "h");
  assertEquals(petLevel(p.data, "wolf"), 2);
  assert(mods(p).hp > a);
  // предел стадии: корм не помогает, пока питомец не вырос
  p.data.px!.wolf = 440;
  feedPet(p, "h", "wolf", 5);
  assertEquals([petLevel(p.data, "wolf"), p.data.px!.wolf], [10, 450]);
  assertThrows(() => feedPet(p, "h"), Error, "стадию");
  p.data.mats = { ore: 0, herb: 0, stone: 0 };
  assertEquals(stageLack(p, "wolf"), ["40 🌿", "2 🔮"]);
  assertThrows(() => growPet(p, "wolf"), Error, "Не хватает");
  p.data.mats = { ore: 0, herb: 200, stone: 2 };
  assertEquals(growPet(p, "wolf"), "взрослый");
  assertEquals([p.data.mats.herb, p.data.mats.stone], [160, 0]);
  assertThrows(() => growPet(p, "wolf"), Error, "20 уровня");
  const b10 = mods(p).hp;
  p.data.px!.wolf = 5 * 20 * 19;
  assertEquals(petLevel(p.data, "wolf"), 20);
  assert(mods(p).hp > b10);
  // навыки: очко за 3 уровня
  for (let i = 0; i < 5; i++) learnSkill(p, "wolf", 0);
  assertThrows(() => learnSkill(p, "wolf", 0), Error, "полностью");
  learnSkill(p, "wolf", 2);
  assertThrows(() => learnSkill(p, "wolf", 1), Error, "Нет очков");
  assertEquals(tripTime(p, "wolf", 2), 114 * 60_000);
  resetSkills(p, "wolf");
  learnSkill(p, "wolf", 1);
});

Deno.test("походы питомцев: цели, места, добыча, повтор, старая запись", () => {
  const p = hero(20), rng = seeded(4);
  p.data.pets = ["wolf", "cat", "owl"]; p.data.pet = "wolf";
  assertEquals([tripSlots(hero(1)), tripSlots(p), tripSlots(hero(40))], [1, 2, 3]);
  assertThrows(() => startTrip(p, "wolf", "ruin", 2, NOW), Error, "10 уровня");
  assertThrows(() => startTrip(p, "wolf", "gold", 100, NOW), Error, "срок");
  assertThrows(() => startTrip(p, "drake", "gold", 2, NOW), Error, "нет");
  assert(tripBase(p, "wolf", "herb", 6).herb > tripBase(p, "cat", "herb", 6).herb, "любимая цель");
  startTrip(p, "wolf", "herb", 6, NOW);
  assertEquals(mods(p).hp, 0, "бонуса нет, пока питомец в пути");
  assertThrows(() => startTrip(p, "wolf", "herb", 6, NOW), Error, "уже в пути");
  startTrip(p, "cat", "fish", 2, NOW);
  assertThrows(() => startTrip(p, "owl", "ore", 2, NOW), Error, "места");
  assertThrows(() => claimTrips(p, rng, NOW + H), Error, "вернётся");
  const herb = p.data.mats.herb;
  const one = claimTrips(p, rng, NOW + 3 * H);
  assertEquals(one.map((x) => x.id), ["cat"]);
  assert(one[0].fish > 0 && p.data.fish!.n === one[0].fish && p.data.fish!.v > 0);
  const two = claimTrips(p, rng, NOW + 6 * H);
  assertEquals(p.data.mats.herb, herb + two[0].herb);
  assertThrows(() => claimTrips(p, rng, NOW + 7 * H), Error, "дома");
  assertEquals(repeatTrips(p, NOW + 7 * H), 1);
  assertThrows(() => repeatTrips(p, NOW + 7 * H), Error, "уже в пути");
  // питомец ушёл ещё в старой версии
  const o = hero(20);
  o.data.pets = ["owl"]; o.data.pex = { id: "owl", h: 2, e: NOW };
  assert(claimTrips(o, rng, NOW)[0].gold > 0);
  assertEquals([o.data.pex, o.data.trips], [undefined, []]);
});

Deno.test("дом: цена, время, уровень героя, один мастер, урожай без накрутки", () => {
  const p = hero(20), MINUTE = 60_000;
  p.data.mats.ore = 10_000;
  const m = invMax(p);
  buildRoom(p, "store", NOW);
  assertEquals(p.gold, 1e6 - roomCost(1).gold);
  assertEquals(invMax(p), m, "пока строится, бонуса нет");
  assertThrows(() => buildRoom(p, "bed", NOW), Error, "Мастера заняты");
  tick(p, NOW + 9 * MINUTE);
  assertEquals(invMax(p), m);
  tick(p, NOW + 10 * MINUTE);
  assertEquals(invMax(p), m + 2);
  buildRoom(p, "garden", NOW + 40 * H);
  tick(p, NOW + 41 * H);
  assertThrows(() => collectHome(p, NOW + 41 * H), Error, "созрел");
  // улучшение: урожай до конца стройки по старому уровню, дальше по новому
  const h = p.data.mats.herb;
  buildRoom(p, "garden", NOW + 40 * H + 10 * MINUTE + 24 * H);
  tick(p, NOW + 1000 * H);
  assertEquals(p.data.mats.herb, h + 3);
  assertEquals(collectHome(p, NOW + 1000 * H).herb, 2 * 3 * HOME.capHours / 24);
  let now = NOW + 1000 * H;
  for (let i = 0; i < 4; i++) buildRoom(p, "bed", now), now += 24 * H;
  assertThrows(() => buildRoom(p, "bed", now), Error, "25 уровень");
  p.level = 50;
  for (let i = 4; i < HOME.max; i++) buildRoom(p, "bed", now), now += 24 * H;
  assertThrows(() => buildRoom(p, "bed", now), Error, "предела");
  assertThrows(() => buildRoom(hero(4), "bed", NOW), Error, "5 уровень");
  assertThrows(() => buildRoom(p, "x" as never, NOW));
  // напоминание, когда стройка закончена, - один раз
  const q = hero(20);
  q.data.mats.ore = 99;
  buildRoom(q, "bed", NOW);
  assertEquals(dueNotices(q, NOW + H), ["home"]);
  markNotices(q, ["home"], NOW + H);
  assertEquals(dueNotices(q, NOW + H), []);
});

Deno.test("списки: между пунктами с пояснениями пустая строка", () => {
  assertEquals(spaced("А\n      раз\n      два\nБ\n      три\n\nв"), "А\n      раз\n      два\n\nБ\n      три\n\nв");
  assertEquals(spaced("• а\n• б"), "• а\n• б");
});

Deno.test("комплект: 3, 5 и 6 вещей одной земли", () => {
  const p = hero(), rng = seeded(1);
  SLOTS.forEach((s, i) => {
    p.data.eq[s] = makeItem(p, rng, s, 20, 3, 0, "own");
    const m = mods(p);
    assertEquals([m.hp > 0, m.def > 0, m.atk > 0], [i >= 2, i >= 4, i >= 5]);
  });
});

Deno.test("контракты: три разных чудища, награда один раз, новая неделя - новые", () => {
  const p = hero(40);
  const c = contracts(p, NOW);
  assertEquals(new Set(c.l.map((x) => x.m)).size, 3);
  assertThrows(() => claimContract(p, 0, NOW), Error, "0 из");
  c.l.forEach((x) => x.n = x.need);
  assertEquals(claimContract(p, 0, NOW).gems, 0);
  assertThrows(() => claimContract(p, 0, NOW));
  claimContract(p, 1, NOW);
  assertEquals(claimContract(p, 2, NOW).gems, 3);
  const w = c.w;
  assert(contracts(p, NOW + 7 * 24 * H).w === w + 1 && p.data.ct!.l.every((x) => !x.n));
});

Deno.test("перерождение: со 100 уровня, вещи и дом на месте, сила выше", () => {
  const p = hero(99), base = stats(hero(1)).maxHp;
  assertThrows(() => rebirth(p));
  p.level = 100;
  p.data.home = { l: { store: 2 }, t: NOW };
  assertEquals(rebirth(p), 1);
  assertEquals([p.level, p.xp, p.data.home.l.store], [1, 0, 2]);
  assertEquals(stats(p).maxHp, Math.round(base * 1.05));
  p.level = 100; p.data.rb = 10;
  assertThrows(() => rebirth(p), Error, "все звёзды");
});

Deno.test("бот: все занятия открываются с одного экрана, ничего не ломает раскладку", async () => {
  const t = await makeBot();
  const d = newPlayerData(t.now());
  d.pets = ["wolf", "porter", "owl", "sala", "shard", "fox", "phoenix", "drake", "cat"]; d.pet = "wolf";
  d.mats = { ore: 500, herb: 100 };
  await t.store.createPlayer(5, "Герой", "mage", 100, d);
  await t.db.query("update eltar.players set level = 100, gold = 100000 where id = 5");
  const last = () => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
  const go = async (a: Record<string, unknown>) => { t.advance(3000); await t.press(5, a); return last(); };
  await go({ a: "hero" });
  const m = await go({ a: "cat", c: "life" });
  for (const a of ["q", "ct", "fsh", "ex", "hs", "gather"]) assert(kbPayloads(m).some((x) => x.a === a), a);
  await go({ a: "fsC" });
  assertMatch(last().message, /Клюёт/);
  const f = (await t.store.getPlayer(5))!.data.fish!;
  assertMatch((await go({ a: "fsP", x: f.q!.x })).message, /Вес/);
  assertMatch((await go({ a: "pets" })).message, /С вами: 🐺/);
  assertMatch((await go({ a: "pf", x: "f", t: "wolf" })).message, /сыт: \+3/);
  assertMatch((await go({ a: "ex" })).message, /Гоблин/);
  assertMatch((await go({ a: "exG", t: "porter", g: "gold", h: 2 })).message, /отправился/);
  t.advance(2 * H);
  assert(kbPayloads(await go({ a: "nx" })).some((x) => x.a === "exC"));
  assertMatch((await go({ a: "exC" })).message, /Добыча похода[\s\S]*🪙/);
  assertMatch((await go({ a: "exR" })).message, /Отправились в путь: 1/);
  // все карточки, навыки и цели рисуются, у всех есть «назад»
  for (const id of d.pets) {
    for (const x of [{ a: "ptc", t: id }, { a: "pS", t: id }, { a: "ex", t: id }, { a: "ex", t: id, g: "gold" }]) {
      t.vk.reset();
      const v = await go(x);
      assert(v.message.length > 30 && offers(t).some((b) => ["pets", "ptc", "ex"].includes(b.a)), JSON.stringify(x));
    }
  }
  const pg = await go({ a: "pets" });
  assert(kbPayloads(pg).filter((x) => x.a === "ptc").length === 6 && kbPayloads(pg).some((x) => x.pg === 1));
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{px}', '{"wolf": 450}'), version = version + 1 where id = 5`);
  assertMatch((await go({ a: "ptc", t: "wolf" })).message, /Готов к новой стадии[\s\S]*взрослый/);
  assertMatch((await go({ a: "pSk", t: "wolf", i: 0 })).message, /Выносливость: 1\/5/);
  assertMatch((await go({ a: "pSr", t: "wolf" })).message, /Выносливость: 0\/5/);
  // дом по неделям без налога: экраны считают состояние сами
  const st0 = (await t.store.getPlayer(5))!;
  for (const [n, re] of [[1, /Пора платить налог\n\s+дом обветшает через 6 дн/], [8, /Дом запущен[\s\S]*опечатают через 6 дн/], [15, /Дом опечатан/]] as const) {
    t.advance(3000);
    const q = (await t.store.getPlayer(5))!;
    q.data.home = { l: { bed: 3, hall: 3 }, t: t.now(), debt: t.now() - n * 24 * H };
    await t.store.savePlayer(q);
    assertMatch((await go({ a: "hs" })).message, re);
    if (n > 1) assertMatch((await go({ a: "cat", c: "life" })).message, /Дом - (🕸 запущен|🔒 опечатан)/);
  }
  assertMatch((await go({ a: "hsR", r: "bed" })).message, /сначала заплатите налог/);
  assert(!kbPayloads(last()).some((x) => x.a === "hsU"));
  const bill = kbPayloads(await go({ a: "hsT" })).find((x) => x.a === "hsP")!;
  assertMatch((await go(bill)).message, /сияет чистотой/);
  assert(!/опечатан|запущен/.test((await go({ a: "hs" })).message));
  const back = (await t.store.getPlayer(5))!;
  back.data.home = st0.data.home;
  back.gold = st0.gold;
  await t.store.savePlayer(back);
  const house = await go({ a: "hs" });
  assert(house.message.split("\n").length <= 20, "дом помещается на экран");
  assertEquals(kbPayloads(house).filter((x) => x.a === "hsR").length, 6);
  for (const r of ["bed", "hearth", "hall", "store", "garden", "mine"]) assertMatch((await go({ a: "hsR", r })).message, /Дела › Дом[\s\S]*На ур\. 1/, r);
  assert(kbPayloads(last()).some((x) => x.a === "hsU" && x.r === "mine") && kbPayloads(last()).some((x) => x.a === "hs"));
  assertMatch((await go({ a: "hsU", r: "garden" })).message, /Мастера взялись[\s\S]*Осталось: 10 мин/);
  t.advance(25 * H);
  assertMatch((await go({ a: "hsG" })).message, /\+3 🌿/);
  assertMatch((await go({ a: "ct" })).message, /Контракты недели/);
  assertMatch((await go({ a: "set" })).message, /Комплекты/);
  assertMatch((await go({ a: "rb", s: 1 })).message, /Точно/);
  assertMatch((await go({ a: "rbY" })).message, /переродился/);
  assertEquals((await t.store.getPlayer(5))!.level, 1);
  assertMatch((await go({ a: "hero" })).message, /Перерождение: ⭐/);
  await go({ a: "cat", c: "dev" });
  await t.msg(5, "рыбалка");
  assertMatch(last().message, /Тихой заводи/);
  assert(!t.vk.sent().some((s) => s.includes("—")));
  await t.db.close();
});
