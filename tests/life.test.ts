// Занятия: рыбалка, питомцы, экспедиции, дом, контракты, комплекты, перерождение.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { invMax, makeItem, mods, newPlayerData, Player, stats, tick } from "../supabase/functions/eltar/engine.ts";
import { SLOTS } from "../supabase/functions/eltar/content.ts";
import { baitLeft, buildRoom, castRod, claimContract, claimTrip, collectHome, contracts, feedPet, pullRod, rebirth, sellFish, startTrip } from "../supabase/functions/eltar/life.ts";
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
  for (let i = 0; i < 100; i++) if (petLevel(p.data, "wolf") < 10) p.data.px!.wolf += 10;
  assertThrows(() => feedPet(p, "h"), Error, "предела");
  startTrip(p, "wolf", 6, NOW);
  assertEquals(mods(p).hp, 0);
  assertThrows(() => claimTrip(p, rng, NOW + 5 * H), Error, "вернётся");
  const g = p.gold, r = claimTrip(p, rng, NOW + 6 * H);
  assertEquals(p.gold, g + r.gold);
  assertThrows(() => claimTrip(p, rng, NOW + 7 * H));
  assertThrows(() => startTrip(p, "wolf", 100, NOW));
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
  assertMatch((await go({ a: "pf", x: "f" })).message, /сыт: \+3/);
  assertMatch((await go({ a: "ex" })).message, /Гоблин/);
  assertMatch((await go({ a: "exG", t: "porter", h: 2 })).message, /отправился/);
  t.advance(2 * H);
  assert(kbPayloads(await go({ a: "nx" })).some((x) => x.a === "exC"));
  assertMatch((await go({ a: "exC" })).message, /Добыча экспедиции/);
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
