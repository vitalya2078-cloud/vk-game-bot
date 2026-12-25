import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { BALANCE, CLASSES, LOCATIONS } from "../supabase/functions/eltar/content.ts";
import { autoBattle, battleTurn, bossProgress, bossReady, canMoveUp, itemRequiredLevel, makeItem, moveUp, newPlayerData, Player, startBattle, stats } from "../supabase/functions/eltar/engine.ts";
import { FIGHT_TEXT, LAND_TEXT, say, SKILL_TEXT } from "../supabase/functions/eltar/talk.ts";
import { COMMON, FATES, SCENES } from "../supabase/functions/eltar/story.ts";
import { chapterNow, fateChoose, fateOpen, ROAD, roadChance, roadChoose, roadWin } from "../supabase/functions/eltar/road.ts";
import { simulateDungeon } from "../supabase/functions/eltar/party.ts";
import { answer } from "../supabase/functions/eltar/nav.ts";

const DAY = 86_400_000, T0 = Date.UTC(2027, 0, 26, 9);
const hero = (level = 1, cls: Player["cls"] = "warrior"): Player => {
  const p = { id: 1, name: "Т", cls, level, xp: 0, gold: 1000, gems: 10, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(T0) } as unknown as Player;
  p.data.hp = stats(p).maxHp;
  p.data.energy = 30;
  return p;
};

Deno.test("дорога: первая встреча на второй победе, в среднем раз в 4 боя, не больше пяти в день", () => {
  const p = hero(), rng = seeded(1);
  assert(!roadWin(p, 1, T0, rng));
  assert(roadWin(p, 1, T0, rng));
  let wins = 0, meets = 0;
  for (let d = 1; d <= 300; d++) {
    let n = 0;
    for (let i = 0; i < 40; i++) {
      if (p.data.rd!.cur) delete p.data.rd!.cur;
      if (n < ROAD.daily) wins++;
      if (roadWin(p, 1, T0 + d * DAY, rng)) n++;
    }
    assertEquals(n, ROAD.daily);
    meets += n;
  }
  const avg = wins / meets;
  assert(avg > 3.2 && avg < 4.6, `в среднем ${avg}`);
});

Deno.test("дорога: награда один раз, старая кнопка не платит, без риска потерь нет", () => {
  const p = hero(), rng = seeded(2);
  roadWin(p, 1, T0, rng), roadWin(p, 1, T0, rng);
  const k = p.data.rd!.k, hp = p.data.hp, gold = p.gold;
  roadChoose(p, k, 2, rng);
  assert(p.gold > gold);
  assertEquals(p.data.hp, hp);
  assertThrows(() => roadChoose(p, k, 2, rng), Error, "позади");
  p.data.potions.small = 0;
  p.data.rd!.cur = { id: COMMON.find((s) => s.help)!.id, l: 1 };
  assertThrows(() => roadChoose(p, k, 3, rng), Error, "зелье");
});

Deno.test("дорога: улики приближают и ослабляют босса, провал засады начинает бой", () => {
  const p = hero(3), loc = LOCATIONS[0];
  const before = bossProgress(p, loc);
  for (let i = 0; i < 3; i++) {
    p.data.rd = { d: "", n: 0, w: 0, k: i + 1, cur: { id: SCENES[1][i].id, l: 1 } };
    roadChoose(p, i + 1, 0, () => 0); // всегда удача
  }
  assertEquals(p.data.sg!.c![1], { s: 3, m: 3 });
  assertEquals(bossProgress(p, loc), before + 6);
  p.data.bst = { [loc.mobs[0].key]: BALANCE.bossAfter - 6 };
  assert(bossReady(p, loc), "девяти побед и трёх улик хватает");
  const q = structuredClone(p);
  q.data.sg!.c![1].m = 0;
  const a = startBattle(p, 1, seeded(3), true).mob.maxHp, b = startBattle(q, 1, seeded(3), true).mob.maxHp;
  assert(Math.abs(a - b * 0.85) <= 2, `${a} и ${b}`);
  const z = hero(3), sc = COMMON.find((s) => s.ambush)!, en = z.data.energy;
  z.data.rd = { d: "", n: 0, w: 0, k: 9, cur: { id: sc.id, l: 1 } };
  assert(roadChoose(z, 9, 0, () => 0.99).battle, "засада");
  assertEquals(z.data.energy, en, "засада энергию не тратит");
});

Deno.test("дорога: шанс по классу, решение после босса принимается один раз", () => {
  const sc = SCENES[1][0];
  for (const r of sc.risks) {
    assertEquals(new Set(Object.keys(CLASSES).map((c) => roadChance(hero(1, c as Player["cls"]), sc, r.w))), new Set([ROAD.base, ROAD.base + ROAD.own]));
  }
  const p = hero(6);
  assertEquals(chapterNow(p)!.id, 1);
  assertEquals(fateOpen(p), null);
  assertThrows(() => fateChoose(p, 1, 1));
  p.data.bk = { [LOCATIONS[0].boss.key]: 1 };
  assertEquals(fateOpen(p), 1);
  fateChoose(p, 1, 2);
  assertThrows(() => fateChoose(p, 1, 1), Error, "уже принято");
  assertEquals(roadChance(p, SCENES[2][0], "str"), 100, "отголосок даёт одну верную удачу");
});

Deno.test("автобой не водит по дороге", () => {
  const p = hero(5);
  p.data.hp = 1e6;
  autoBattle(p, { locId: 1, potionThresholdPct: 0, maxBattles: 10 }, seeded(4));
  assertEquals(p.data.rd, undefined);
});

Deno.test("тексты: без длинных тире и пустых подстановок, кнопки влезают", () => {
  const all = JSON.stringify([LAND_TEXT, FIGHT_TEXT, SKILL_TEXT, SCENES, COMMON, FATES]);
  assert(!/[—–]/.test(all));
  for (const s of [...Object.values(SCENES).flat(), ...COMMON]) for (const x of [...s.risks, s.safe, ...(s.help ? [s.help] : [])]) assert(x.b.length <= 11, x.b);
  assertEquals(new Set([...Object.values(SCENES).flat(), ...COMMON].map((s) => s.id)).size, 44);
  for (const list of [...Object.values(FIGHT_TEXT), ...Object.values(SKILL_TEXT), ...Object.values(LAND_TEXT).flatMap((l) => [l.meet, l.win])]) {
    for (let i = 0; i < list.length; i++) assert(!/[{}]/.test(say(list, i, { mob: { name: "Волк", emoji: "🐺" }, name: "А", dmg: 5, dmg2: 6, heal: 7 })));
  }
  for (const l of LOCATIONS) assert(LAND_TEXT[l.id], l.name);
});

Deno.test("перенос заточки: −2 уровня, старая вещь исчезает, без ресурсов нельзя", () => {
  const p = hero(20), rng = seeded(5);
  const old = { ...makeItem(p, rng, "weapon", 5, 1, 1, "own"), up: 7 }, it = { ...makeItem(p, rng, "weapon", 20, 3, 2, "own"), up: 0 };
  p.data.eq.weapon = old;
  p.data.inv = [it];
  assertEquals(canMoveUp(p, it), 5);
  p.data.mats.ore = 0;
  assertThrows(() => moveUp(p, it.id));
  p.data.mats.ore = 100;
  p.data.mats.stone = 5;
  moveUp(p, it.id);
  assertEquals(p.data.inv.concat(p.data.eq.weapon ?? []).filter((x) => x.id === it.id)[0].up, 5);
  assert(!p.data.inv.some((x) => x.id === old.id) && p.data.eq.weapon?.id !== old.id);
});

Deno.test("подземелье новичкам по силам, но не даром", () => {
  let w = 0;
  const cl = Object.keys(CLASSES) as Player["cls"][];
  for (let i = 0; i < 400; i++) {
    const r = seeded(i + 1), ps = [0, 1].map((j) => ({ ...hero(1, cl[Math.floor(r() * 8)]), id: j + 1 }));
    if (simulateDungeon(ps, r).win) w++;
  }
  assert(w > 160 && w < 280, `побед ${w} из 400`);
});

Deno.test("через бота: первый бой, встреча, вопросы, подарок можно надеть сразу", async () => {
  const t = await makeBot(), U = 501;
  const any = () => t.vk.calls.filter((c) => /messages\.(send|edit)$/.test(c.method)).at(-1)!.params;
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(U, { a: "nmK" });
  const win = async () => {
    await t.db.query("update eltar.players set data = jsonb_set(data, '{hp}', '100000') where id = $1", [U]);
    await t.press(U, { a: "go", l: 1 });
    for (let k = 0; k < 60 && (await t.store.getPlayer(U))!.data.battle; k++) await t.press(U, { a: "act", x: "hit" });
  };
  await win();
  await t.press(U, { a: "tut", i: 0 });
  const gift = (await t.store.getPlayer(U))!;
  assert(gift.data.inv.some((x) => x.slot === "weapon" && itemRequiredLevel(x) <= 1), "подарок по уровню");
  await win();
  assertMatch(any().message, /На дороге вас кто-то ждёт/);
  assert(kbPayloads(any()).some((p) => p.a === "rd"));
  await t.press(U, { a: "rd" });
  const b = kbPayloads(any()).filter((p) => p.a === "rdX");
  assert(b.length >= 3);
  await t.press(U, b.find((p) => p.x === 2)!);
  assertMatch(any().message, /Улика 1 из 3/);
  await t.press(U, b.find((p) => p.x === 2)!);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /позади/);
  await t.db.query("update eltar.players set data = jsonb_set(data, '{tut,n}', '6') where id = $1", [U]);
  await t.press(U, { a: "nx" });
  assertMatch(any().message, /Глава I[\s\S]*Улики: 1 из 3/);
  await t.db.query("update eltar.players set data = jsonb_set(jsonb_set(data, '{hp}', '10'), '{bst}', $2::jsonb), level = 3 where id = $1", [U, JSON.stringify({ [LOCATIONS[0].mobs[0].key]: 15 })]);
  // почти без здоровья: ни «Всё равно в бой», ни отказа, только то, что поможет
  const pots = (n: number, hp: number) => t.db.query("update eltar.players set data = data || jsonb_build_object('hp', $2::int, 'potions', jsonb_build_object('small', $3::int, 'big', 0)) where id = $1", [U, hp, n]);
  for (const go of [{ a: "go", l: 1 }, { a: "go", l: 1, b: 1 }, { a: "go", l: 1, b: 1, ok: 1 }]) {
    await pots(2, 10);
    await t.press(U, go);
    assertMatch(any().message, /Сначала залечите раны[\s\S]*Полное здоровье через/);
    assert(kbPayloads(any()).some((p) => p.a === "drink") && !kbPayloads(any()).some((p) => p.a === "go"));
    await pots(0, 10);
    await t.press(U, go);
    assert(kbPayloads(any()).some((p) => p.a === "shop") && !kbPayloads(any()).some((p) => p.a === "go" || p.a === "drink"));
    assertEquals((await t.store.getPlayer(U))!.data.battle ?? null, null);
  }
  await pots(2, 60);
  await t.press(U, { a: "go", l: 1, b: 1 });
  assertMatch(any().message, /не залечили раны/);
  assertEquals((await t.store.getPlayer(U))!.data.battle ?? null, null);
  await t.msg(U, "как сменить класс");
  assertMatch(any().message, /один раз/);
  await t.msg(U, "что дальше");
  assertMatch(any().message, /Глава I/);
  for (const q of ["мало хп", "как убить босса", "почему я проиграл", "где взять золото", "стоп", "как быстро прокачаться"]) assert(answer(q), q);
  for (const q of ["босс", "магазин", "профиль", "золото", "топ", "класс"]) assertEquals(answer(q), null, q);
  await t.db.close();
});
