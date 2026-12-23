// Земли до 1000 уровня, сложность по силе героя и Башня Испытаний.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded, offers } from "./harness.ts";
import { BALANCE, LOCATIONS, SCALE, SLOTS, TRIAL } from "../supabase/functions/eltar/content.ts";
import { takeBoon,
  addXp, battleTurn, GameError, kindsFor, makeItem, mobScale, newPlayerData, Player, power, refPower, scaleReward, startBattle, stats,
  tierForLevel, trialBegin, xpToNext,
} from "../supabase/functions/eltar/engine.ts";
import { checkAchievements, trialLeft, trialStart } from "../supabase/functions/eltar/progress.ts";
import { unfitRows } from "../supabase/functions/eltar/vk.ts";

function hero(level: number, rarity = 0, up = 0, cls: Player["cls"] = "warrior"): Player {
  const p: Player = {
    id: 1, name: "Тест", cls, level, xp: 0, gold: 0, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1,
    data: newPlayerData(0),
  };
  for (const slot of SLOTS) {
    const it = makeItem(p, () => 0.5, slot, level, tierForLevel(level), rarity, kindsFor(slot, cls)[0]);
    it.up = up;
    p.data.eq[slot] = it;
  }
  return p;
}

Deno.test("земли: десять земель, последняя без предела, вещи дальних ярусов со своими именами", () => {
  assertEquals(LOCATIONS.length, 10);
  for (let i = 1; i < LOCATIONS.length; i++) assert(LOCATIONS[i].minLevel > LOCATIONS[i - 1].minLevel);
  assertEquals(LOCATIONS.at(-1)!.mobLevel[1], BALANCE.maxLevel);
  assertEquals(tierForLevel(36), 6);
  assertEquals(tierForLevel(500), 10);
  const p = hero(500);
  p.data.hp = 1e9;
  const b = startBattle(p, 10, seeded(3));
  assert(b.mob.lvl >= 499, `враг подстраивается под уровень героя: ${b.mob.lvl}`);
  assertMatch(p.data.eq.weapon!.name, /Изнанки/);
  assertThrows(() => startBattle(hero(30), 6, seeded(1)), GameError, "36 уровня");
});

Deno.test("уровни: предел 1000, кривая опыта без скачка после 100", () => {
  assertEquals(xpToNext(100), Math.round(40 * Math.pow(100, 1.65)));
  assert(xpToNext(101) > xpToNext(100) && xpToNext(101) < xpToNext(100) * 1.05, "плавно");
  const p = hero(999);
  addXp(p, 1e12);
  assertEquals(p.level, 1000);
  const q = hero(100);
  q.data.ach = [];
  addXp(q, xpToNext(100));
  assertEquals(q.level, 101, "сотый уровень больше не потолок");
  assert(checkAchievements(q).some((a) => a.id === "l100"));
});

Deno.test("сложность: обычное снаряжение - обычный враг; сильное - враг крепче и награда больше", () => {
  const plain = hero(60);
  assertEquals(mobScale(plain), 1);
  assertEquals(power(plain), refPower(plain));
  const strong = hero(60, 4, 10);
  const k = mobScale(strong);
  assert(k > 1.5, `легендарное +10: ${k}`);
  assert(scaleReward(k) > 1);
  // один и тот же бросок: у сильного героя враг жирнее, награда больше
  plain.data.hp = strong.data.hp = 1e9;
  const a = startBattle(plain, 6, seeded(5)).mob, b = startBattle(strong, 6, seeded(5)).mob;
  assertEquals(a.pw, undefined);
  assertEquals(b.pw, k);
  assert(Math.abs(b.maxHp - a.maxHp * Math.pow(k, SCALE.hp)) <= 2);
  // прокачка окупается: свой удар и здоровье растут быстрее врага
  const hit = (p: Player) => Math.max(stats(p).atk, stats(p).matk), foe = (m: typeof a) => Math.max(m.atk, m.matk ?? 0);
  assert(hit(strong) / hit(plain) > b.maxHp / a.maxHp * 1.3, "враг падает заметно быстрее");
  assert(stats(strong).maxHp / stats(plain).maxHp > foe(b) / foe(a), "враг бьёт слабее относительно здоровья");
  for (const p of [plain, strong]) p.data.battle!.mob.hp = 1;
  const ra = battleTurn(plain, "hit", seeded(9)).rewards!, rb = battleTurn(strong, "hit", seeded(9)).rewards!;
  assert(rb.xp > ra.xp * 1.3, `${rb.xp} против ${ra.xp}`);
  // таланты и питомцы не усиливают врага: важна только разница в снаряжении
  const tal = hero(60);
  tal.data.tal = ["t1a", "t2a", "t3a", "t4a", "t5a", "t6a"];
  assertEquals(mobScale(tal), 1);
});

Deno.test("испытание: волны, копилка, «Забрать», рекорд, кристаллы за 10 волн", () => {
  const p = hero(40);
  const rng = seeded(7);
  trialBegin(p, rng);
  const b = p.data.battle!;
  assertEquals(b.tw, 1);
  const hp1 = b.mob.maxHp;
  // побеждаем 12 волн подряд
  for (let w = 1; w <= 12; w++) {
    p.data.battle!.mob.hp = 1;
    if (p.data.battle?.gf) takeBoon(p, "purse" === p.data.battle.gf[0] ? p.data.battle.gf[1] : p.data.battle.gf[0]);
    const r = battleTurn(p, "hit", rng);
    assertEquals(r.end, undefined, "башня продолжается");
    assertMatch(r.lines.join("\n"), new RegExp(`Волна ${w} пройдена`));
  }
  assertEquals(p.data.battle!.tw, 13);
  assert(p.data.battle!.mob.maxHp > hp1, "враги сильнее");
  const bank = p.data.battle!.tb!;
  assert(bank.xp > 0 && bank.gold > 0);
  assertThrows(() => battleTurn(p, "flee", rng), GameError, "Забрать");
  const gold0 = p.gold, gems0 = p.gems;
  const r = battleTurn(p, "leave", rng);
  assertEquals(r.end, "fled");
  assertEquals(r.trial!.waves, 12);
  assertEquals(r.trial!.gold, bank.gold, "уход - вся копилка");
  assertEquals(p.gold - gold0, bank.gold);
  assertEquals(p.gems - gems0, 1, "1 💎 за 10 волн");
  assertEquals(p.data.trB, 12);
  assertEquals(p.data.battle, null);
  p.data.ach = [];
  assert(checkAchievements(p).some((a) => a.id === "tr10"));
});

Deno.test("испытание: гибель оставляет половину копилки и не отнимает золото", () => {
  const p = hero(40);
  p.gold = 1000;
  const rng = seeded(11);
  trialBegin(p, rng);
  for (let w = 1; w <= 3; w++) {
    p.data.battle!.mob.hp = 1;
    battleTurn(p, "hit", rng);
  }
  const bank = p.data.battle!.tb!;
  p.data.hp = 1;
  p.data.battle!.mob.atk = 1e6;
  p.data.battle!.mob.hp = 1e9;
  const r = battleTurn(p, "hit", rng);
  assertEquals(r.end, "lose");
  assertEquals(r.trial!.waves, 3);
  assertEquals(r.trial!.gold, Math.round(bank.gold * TRIAL.loseKeep));
  assertEquals(p.gold, 1000 + Math.round(bank.gold * TRIAL.loseKeep), "без потери 10% золота");
  assertEquals(p.data.trB, 3);
});

Deno.test("испытание: попытки за день и энергия, без лимитов - без счёта", () => {
  const now = Date.UTC(2026, 11, 19, 12);
  const p = hero(20);
  p.data.energy = 30;
  for (let i = 0; i < TRIAL.perDay; i++) {
    trialStart(p, seeded(i), now);
    p.data.battle = null;
  }
  assertEquals(p.data.energy, 30 - TRIAL.perDay * TRIAL.energy);
  assertEquals(trialLeft(p, now), 0);
  assertThrows(() => trialStart(p, seeded(1), now), GameError, "закончились");
  assertEquals(trialLeft(p, now + 86_400_000), TRIAL.perDay, "новый день");
  p.data.energy = 2;
  assertThrows(() => trialStart(p, seeded(1), now + 86_400_000), GameError, "⚡");
  p.data.nl = true;
  assertEquals(trialLeft(p, now), 99);
  // в башню не пройти через обычный поход
  assertThrows(() => startBattle(hero(20), TRIAL.id, seeded(1)), GameError, "Испытание");
});

Deno.test("бот: карта по страницам, башня, забрать копилку, рейтинг башни; кнопки влезают", async () => {
  const U = 7001;
  const t = await makeBot({ start: Date.UTC(2026, 11, 19, 12) });
  await t.press(U, { a: "cls", c: "paladin" });
  await t.press(U, { a: "nmK" });
  await t.db.query(`update eltar.players set level = 500 where id = ${U}`);
  const unfit0 = unfitRows.length;
  await t.msg(U, "поход");
  let m = t.vk.last("messages.send");
  assertMatch(m.message, /Земли 8-10 из 10/);
  assertMatch(m.message, /Изнанка мира/);
  let pl = kbPayloads(m);
  assert(pl.some((p) => p.a === "map" && p.pg === 2), "назад к ближним землям");
  assert(offers(t).some((p) => p.a === "tri"), "кнопка Испытания");
  await t.press(U, { a: "map", pg: 0 });
  assertMatch(t.vk.last("messages.edit").message, /Земли 1-1 из 10[\s\S]*Шепчущий лес/);
  await t.press(U, { a: "map", pg: 1 });
  assertMatch(t.vk.last("messages.edit").message, /Земли 2-4 из 10/);
  // башня
  await t.msg(U, "испытание");
  m = t.vk.last("messages.send");
  assertMatch(m.message, /Башня Испытаний/);
  assertMatch(m.message, /попыток сегодня: 3 из 3/);
  await t.press(U, kbPayloads(m).find((p) => p.a === "trS")!);
  let e = t.vk.last("messages.edit");
  assertMatch(e.message, /Волна 1/);
  assert(kbPayloads(e).some((p) => p.a === "act" && p.x === "leave"), "кнопка «Забрать»");
  assert(!kbPayloads(e).some((p) => p.x === "flee"));
  // пройти волну и забрать
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{battle,mob,hp}', '1') where id = ${U}`);
  await t.press(U, { a: "act", x: "hit" });
  assertMatch(t.vk.last("messages.edit").message, /Волна 2/);
  await t.press(U, { a: "act", x: "leave" });
  e = t.vk.last("messages.edit");
  assertMatch(e.message, /Итог Испытания/);
  assertMatch(e.message, /пройдено волн: 1 - новый рекорд/);
  const me = (await t.store.getPlayer(U))!;
  assertEquals(me.data.trB, 1);
  assertEquals(me.data.battle, null);
  // рейтинг
  await t.press(U, { a: "top", t: "trial" });
  e = t.vk.last("messages.edit");
  assertMatch(e.message, /Башня Испытаний: рекорды/);
  assertMatch(e.message, /1 волн/);
  // бестиарий с 10 землями - не больше 10 кнопок
  await t.press(U, { a: "bst", l: 10 });
  assert(kbPayloads(t.vk.last("messages.edit")).length <= 10);
  assertEquals(unfitRows.length, unfit0, "все подписи кнопок влезают");
  await t.db.close();
});

Deno.test("зелья в бою: лимит на бой, у босса больше, в Башне - на волну", async () => {
  const p = hero(20);
  p.data.potions = { small: 20, big: 0 };
  const b = startBattle(p, 2, seeded(5));
  const lim = b.mob.boss ? BALANCE.potionLimit.boss : BALANCE.potionLimit.mob;
  for (let i = 0; i < lim; i++) {
    p.data.hp = 1;
    b.mob.hp = b.mob.maxHp;
    battleTurn(p, "potion", seeded(i));
    if (!p.data.battle) break;
  }
  assertEquals(p.data.potions.small, 20 - lim);
  assertThrows(() => battleTurn(p, "potion", seeded(9)), GameError, `лимит ${lim}`);
  assertEquals(p.data.potions.small, 20 - lim, "зелье не потрачено");
  battleTurn(p, "hit", seeded(9)); // обычный ход доступен
  // Башня: на каждой волне счётчик заново
  const q = hero(60);
  q.data.potions = { small: 20, big: 0 };
  trialBegin(q, seeded(1));
  for (let i = 0; i < BALANCE.potionLimit.trialWave; i++) battleTurn(q, "potion", seeded(i));
  assertThrows(() => battleTurn(q, "potion", seeded(7)), GameError, "раунде башни");
  q.data.battle!.mob.hp = 1;
  q.data.battle!.mob.def = 0;
  for (let i = 0; i < 5 && q.data.battle?.tw === 1; i++) battleTurn(q, "hit", seeded(i));
  assertEquals(q.data.battle?.tw, 2);
  assertEquals(q.data.battle?.pu, 0);
  battleTurn(q, "potion", seeded(3));
  // кнопка в бою показывает остаток
  const t = await makeBot();
  await t.press(1001, { a: "cls", c: "warrior" });
  await t.press(1001, { a: "go", l: 1 });
  const labels = t.vk.last("messages.edit").keyboard?.buttons.flat().map((x: any) => x.action.label) ?? [];
  assert(labels.some((l: string) => /^🧪 Зелье \d+\/3$/.test(l)), labels.join(","));
  await t.db.close();
});

Deno.test("босс земли - по вызову после BALANCE.bossAfter побед; мини-боссы случайно, но не в первых боях", () => {
  const zero = () => 0; // 0 всегда «выбрасывает» мини-босса, если он разрешён
  const p = hero(70);
  p.data.hp = 1e9;
  p.data.energy = 1000;
  const win = (key: string) => (p.data.bst = { ...(p.data.bst ?? {}), [key]: (p.data.bst?.[key] ?? 0) + 1 });
  for (let i = 0; i < BALANCE.bossAfter; i++) {
    assertThrows(() => startBattle(p, 7, zero, true), GameError, `${i}/${BALANCE.bossAfter}`);
    const b = startBattle(p, 7, zero);
    assert(!b.mob.boss, "сам босс не выходит");
    assertEquals(!!b.mob.elite, i >= BALANCE.elite.after, `бой ${i + 1}: мини-босс только после ${BALANCE.elite.after} побед`);
    p.data.battle = null;
    win(b.mob.key);
  }
  const b = startBattle(p, 7, zero, true);
  assert(b.mob.boss && !b.mob.elite);
  assertEquals(b.mob.key, LOCATIONS[6].boss.key);
  assertMatch(b.log[0], /Вы бросаете вызов/);
  // победы в другой земле не считаются
  const q = hero(70);
  q.data.hp = 1e9;
  q.data.bst = { varg: 50 };
  assertThrows(() => startBattle(q, 7, zero, true), GameError, "0/");
});

Deno.test("кнопка «Босс» после боя, вызов, завершение главы", async () => {
  const t = await makeBot();
  const U = 1001;
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(U, { a: "map" });
  assertMatch(t.vk.last("messages.edit").message, /До босса: 0\/15 побед/);
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{bst}', '{"wolf":14}') where id = ${U}`);
  await t.press(U, { a: "go", l: 1, b: 1 });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /14\/15/);
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{bst}', '{"wolf":15}') where id = ${U}`);
  await t.press(U, { a: "map" });
  assertMatch(t.vk.last("messages.edit").message, /ждёт вызова/);
  await t.press(U, { a: "go", l: 1, b: 1 });
  assertMatch(t.vk.last("messages.edit").message, /👑 БОСС/);
  assert(t.vk.last("messages.edit").keyboard.buttons.flat().some((x: any) => x.action.label === "🚪 Отступить"));
  // не готов - отступить можно всегда, бой заканчивается, босса можно вызвать снова
  await t.press(U, { a: "act", x: "flee" });
  let e = t.vk.last("messages.edit");
  assertMatch(e.message, /Вы отступаете/);
  assertEquals((await t.store.getPlayer(U))!.data.battle ?? null, null);
  assert(kbPayloads(e).some((p) => p.a === "go" && p.b === 1));
  await t.press(U, { a: "go", l: 1, b: 1 });
  e = t.vk.last("messages.edit");
  assertMatch(e.message, /👑 БОСС/);
  // победа: глава завершена
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{battle,mob,hp}', '1') where id = ${U}`);
  await t.press(U, { a: "act", x: "hit" });
  const m = t.vk.last("messages.edit");
  assertMatch(m.message, /Глава «Шепчущий лес» завершена![\s\S]*Открыта глава летописи/);
  assert(!kbPayloads(m).some((p) => p.a === "go" && p.b === 1), "повторно - только после новых 15 побед");
  await t.press(U, { a: "go", l: 1, b: 1 });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /0\/15/);
  await t.press(U, { a: "map" });
  assertMatch(t.vk.last("messages.edit").message, /Глава пройдена\. Повторный вызов: 0\/15/);
  // через 15 побед - снова, но награда скромнее первой
  await t.db.query(`update eltar.players set data = jsonb_set(jsonb_set(data, '{bst}', '{"wolf":30}'), '{energy}', '30') where id = ${U}`);
  await t.press(U, { a: "go", l: 1, b: 1 });
  assertMatch(t.vk.last("messages.edit").message, /👑 БОСС/);
  await t.db.close();
});

Deno.test("летопись: глава за босса каждой из 10 земель, две страницы", async () => {
  const { CHAPTERS } = await import("../supabase/functions/eltar/meta.ts");
  assertEquals(CHAPTERS.length, 11);
  for (const l of LOCATIONS) assert(CHAPTERS.some((c) => c.boss === l.boss.key), `глава за ${l.boss.name}`);
  assert(CHAPTERS.every((c) => !/—/.test(c.text + c.title)), "без длинных тире");
  const t = await makeBot();
  await t.press(1001, { a: "cls", c: "warrior" });
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{bk}', '{"treant":1,"rimequeen":1}') where id = 1001`);
  await t.press(1001, { a: "story" });
  let m = t.vk.last("messages.edit");
  assertMatch(m.message, /Глава VI\. Та, что ковала иней[\s\S]*Открыто глав: 3\/11/, "открывается страница последней главы");
  assert(kbPayloads(m).some((p) => p.a === "ch" && p.i === 6));
  assert(kbPayloads(m).some((p) => p.a === "story" && p.pg === 0));
  await t.press(1001, { a: "story", pg: 0 });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /Глава I\. Корни помнят[\s\S]*🔒 Глава II/);
  await t.press(1001, { a: "ch", i: 6 });
  assertMatch(t.vk.last("messages.edit").message, /Королева Инея опустилась/);
  await t.press(1001, { a: "ch", i: 7 });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /закрыта/);
  await t.db.close();
});
