import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { BOON, boonStats, BOONS, has, offerBoons } from "../supabase/functions/eltar/boons.ts";
import { battleTurn, FORGE_RUN, forgeExpect, forgeTo, makeItem, newPlayerData, Player, potionLimit, startBattle, stanceEdge, stanceHabit, stancePick, stats, takeBoon, trialBegin } from "../supabase/functions/eltar/engine.ts";

const hero = (level = 20, cls: Player["cls"] = "warrior"): Player => {
  const p = { id: 1, name: "Т", cls, level, xp: 0, gold: 1000, gems: 10, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(0) } as unknown as Player;
  p.data.hp = stats(p).maxHp;
  p.data.energy = 30;
  p.data.wins = 10;
  return p;
};

Deno.test("дары башни: после пятой волны выбор из трёх, без него хода нет, берётся один", () => {
  const p = hero(), rng = seeded(1);
  trialBegin(p, rng);
  for (let w = 1; w <= 5; w++) {
    assertEquals(p.data.battle!.gf, undefined);
    p.data.battle!.mob.hp = 1;
    p.data.hp = 1e6;
    battleTurn(p, "hit", rng);
  }
  const b = p.data.battle!;
  assertEquals(new Set(b.gf).size, 3);
  assertThrows(() => battleTurn(p, "hit", rng), Error, "дар");
  assertThrows(() => takeBoon(p, "нет"));
  const id = b.gf![0];
  takeBoon(p, id);
  assertEquals([b.bn, b.gf], [[id], undefined]);
  assertThrows(() => takeBoon(p, id), Error, "уже выбран");
  p.data.battle!.gf = ["edge"];
  assertEquals(battleTurn(p, "leave", rng).trial!.waves, 5, "уйти с копилкой можно и до выбора");
});

Deno.test("дары башни: силы складываются, третьего такого же не предложат", () => {
  const p = hero();
  const b = trialBegin(p, seeded(2)), s = stats(p), lim = potionLimit(b);
  b.bn = ["edge", "edge", "flask", "rush"];
  assert(Math.abs(boonStats(b, s).atk - s.atk * (1 + 2 * BOON.edge)) < 1e-9);
  assertEquals([boonStats(b, s).haste, potionLimit(b), boonStats(b, s).maxHp], [s.haste + BOON.rush, lim + 1, s.maxHp]);
  for (let i = 0; i < 100; i++) assert(!offerBoons(b, seeded(i)).includes("edge"));
  assertEquals(has(b, "edge"), 2);
  assertEquals(BOONS.length, 8);
});

Deno.test("таланты боя: упорство раз за бой, стойка лечит, первая кровь один раз, в автобое молчат", () => {
  const mk = (id: string) => {
    const p = hero(60);
    p.data.tal = [id];
    const b = startBattle(p, 1, seeded(3));
    Object.assign(b.mob, { hp: 1e9, maxHp: 1e9 });
    b.w = undefined;
    return { p, b };
  };
  const never = () => 0.99;
  const a = mk("f2b");
  a.b.mob.atk = 1e7;
  assertEquals(battleTurn(a.p, "hit", never).end, undefined);
  assertEquals(a.p.data.hp, Math.round(stats(a.p).maxHp * 0.15));
  assertEquals(battleTurn(a.p, "hit", never).end, "lose");
  const z = mk("f2b");
  z.b.mob.atk = 1e7;
  assertEquals(battleTurn(z.p, "hit", never, 0, 1).end, "lose", "в автобое таланта нет");
  const g = mk("f1a"), h = mk("t1a");
  for (const x of [g, h]) {
    x.b.w = { k: "hit", t: "замах" };
    x.p.data.hp = 100;
    x.b.mob.atk = 1, x.b.mob.matk = 0;
    battleTurn(x.p, "guard", never);
  }
  assert(g.p.data.hp > h.p.data.hp + 20);
  const f = mk("f1b");
  assert(battleTurn(f.p, "skill", never).lines.some((l) => /Первая кровь/.test(l)));
  assert(!battleTurn(f.p, "hit", never).lines.some((l) => /Первая кровь/.test(l)));
});

Deno.test("тактики арены: круг без лучшей, привычка по последнему выбору", () => {
  for (const x of [0, 1, 2]) assertEquals([0, 1, 2].map((y) => stanceEdge(x, y)).reduce((a, b) => a + b, 0), 0);
  assertEquals([stanceEdge(1, 0), stanceEdge(2, 1), stanceEdge(0, 2), stanceEdge(0, 1)], [1, 1, 1, -1]);
  const p = hero(20, "rogue"), rng = seeded(4);
  assertEquals(stanceHabit(p), 2);
  p.data.at = 0;
  let n = 0;
  for (let i = 0; i < 2000; i++) if (stancePick(p, rng) === 0) n++;
  assert(n > 1120 && n < 1280, `${n}`);
});

Deno.test("точить до уровня: предел трат соблюдается, расчёт сходится с делом", () => {
  const p = hero(60, "mage"), rng = seeded(5);
  p.data.eq.weapon = { ...makeItem(p, rng, "weapon", 60, 6, 3, "own"), up: 0 };
  const it = p.data.eq.weapon, want = forgeExpect(it, 7);
  let sum = 0;
  for (let i = 0; i < 1500; i++) {
    it.up = 0;
    p.gold = 1e9;
    const r = forgeTo(p, "weapon", 7, 1e9, rng);
    assertEquals(1e9 - p.gold, r.spent);
    sum += r.spent;
  }
  assert(Math.abs(sum / 1500 / want - 1) < 0.08, `${sum / 1500} и ${want}`);
  for (let i = 0; i < 200; i++) {
    it.up = 0;
    p.gold = 1e9;
    const r = forgeTo(p, "weapon", 10, want, rng);
    assert(r.spent <= want && r.hits <= FORGE_RUN.max);
  }
  it.up = 7;
  assertThrows(() => forgeTo(p, "weapon", 7, 1e9, rng), Error, "не слабее");
  p.gold = 0;
  assertThrows(() => forgeTo(p, "weapon", 10, 1e9, rng), Error);
});

Deno.test("через бота: дар башни кнопкой; кузница точит один раз на одно нажатие", async () => {
  const t = await makeBot(), U = 801;
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(U, { a: "nmK" });
  const p = (await t.store.getPlayer(U))!;
  p.level = 20;
  p.gold = 1_000_000;
  p.data.eq.weapon = { ...makeItem(p, seeded(6), "weapon", 10, 2, 1, "own"), up: 0 };
  await t.store.savePlayer(p);
  const ed = () => t.vk.last("messages.edit");
  await t.press(U, { a: "forge" });
  assert(kbPayloads(ed()).some((x) => x.a === "fgV"));
  await t.press(U, { a: "fgV" });
  await t.press(U, kbPayloads(ed()).find((x) => x.s === "weapon")!);
  const go = kbPayloads(ed()).find((x) => x.a === "fgT" && x.t === 3)!;
  await t.press(U, go);
  assertMatch(ed().message, /Готово![\s\S]*Потрачено/);
  const after = (await t.store.getPlayer(U))!;
  assertEquals(after.data.eq.weapon!.up, 3);
  await t.press(U, go);
  assertEquals((await t.store.getPlayer(U))!.gold, after.gold, "повторное нажатие золота не берёт");
  await t.press(U, { a: "trS" });
  const q = (await t.store.getPlayer(U))!;
  q.data.battle!.tw = 5;
  q.data.battle!.mob.hp = 1;
  await t.store.savePlayer(q);
  await t.press(U, { a: "act", x: "hit" });
  assertMatch(ed().message, /три дара/);
  await t.press(U, kbPayloads(ed()).find((x) => x.a === "trG")!);
  assertMatch(ed().message, /Дары: /);
  assertEquals((await t.store.getPlayer(U))!.data.battle!.bn!.length, 1);
  await t.db.close();
});
