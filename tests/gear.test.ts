// Снаряжение: типы вещей по классам, физический и магический урон, второй ход,
// камни перемен, редкости по уровню, заточка с откатом, товар дня, ножи и свитки, повтор босса.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { BALANCE, CLASS_COMBAT, ClassId, CONSUMABLES, GEAR, KINDS, RARITIES, SLOTS } from "../supabase/functions/eltar/content.ts";
import {
  autoBattle, battleTurn, buyCons, buyStock, equip, forge, GameError, itemRequiredLevel, itemStats, kindsFor, makeItem, mixDamage, mobPower, newPlayerData,
  ownKind, pickKind, Player, rerollItem, rollRarity, shopStock, startBattle, stats,
} from "../supabase/functions/eltar/engine.ts";

function hero(cls: ClassId, level = 20): Player {
  return {
    id: 7, name: "Тест", cls, level, xp: 0, gold: 1e7, gems: 1000, pvp: 0, guild_id: null, banned: false, version: 1,
    data: newPlayerData(0),
  };
}

Deno.test("у каждого класса своё снаряжение во всех шести слотах", () => {
  for (const cls of Object.keys(CLASS_COMBAT) as ClassId[]) {
    for (const sl of SLOTS) assert(kindsFor(sl, cls).every((k) => KINDS[k].slot === sl) && kindsFor(sl, cls).length > 0, `${cls} ${sl}`);
  }
  // посох даёт магическую атаку, меч - физическую
  const p = hero("mage");
  const staff = makeItem(p, () => 0.5, "weapon", 20, 2, 0, "staff");
  const sword = makeItem(p, () => 0.5, "weapon", 20, 2, 0, "sword");
  assert(staff.matk! > 0 && !staff.atk);
  assert(sword.atk > 0 && !sword.matk);
  assertMatch(staff.name, /^Посох /);
  // своё снаряжение даёт +15%
  assert(ownKind("mage", staff) && !ownKind("mage", sword));
  p.data.eq.weapon = staff;
  const own = stats(p).matk;
  p.data.eq.weapon = { ...staff, kind: "totem" };
  assert(ownKind("mage", p.data.eq.weapon));
  p.data.eq.weapon = { ...staff, kind: "sword" };
  assert(stats(p).matk < own, "чужое оружие слабее в руках");
});

Deno.test("маг бьёт магией, воин - оружием; щит снижает второй ход", () => {
  const m = stats(hero("mage")), w = stats(hero("warrior"));
  assert(m.matk > 0 && m.atk === 0);
  assert(w.atk > 0 && w.matk === 0);
  assert(m.mdef > m.def * 1.2, "у мага маг. защита выше физической");
  const r = hero("rogue");
  const before = stats(r).haste;
  r.data.eq.offhand = makeItem(r, () => 0.5, "offhand", 20, 2, 4, "shield");
  assert(r.data.eq.offhand.haste! < 0, "щит тяжёлый");
  assert(stats(r).haste < before);
  assert(stats(r).haste >= 0);
});

Deno.test("урон: физическая часть против физ. защиты, магическая - против маг.", () => {
  const one = () => 0.5;
  // магия не замечает физической брони
  assertEquals(mixDamage({ atk: 0, matk: 100 }, { def: 1000, mdef: 0 }, one), 100);
  assertEquals(mixDamage({ atk: 100 }, { def: 0, mdef: 1000 }, one), 100);
  assertEquals(mixDamage({ atk: 100 }, { def: 100, mdef: 0 }, one), 50);
  // враги: колдуны - магией, звери - оружием, смешанные - поровну
  const shaman = mobPower("shaman", 100, 100), wolf = mobPower("wolf", 100, 100), slime = mobPower("slime", 100, 100);
  assertEquals([shaman.atk, shaman.matk], [0, 100]);
  assertEquals([wolf.atk, wolf.matk], [100, 0]);
  assertEquals([slime.atk, slime.matk], [50, 50]);
  assert(shaman.mdef > shaman.def && wolf.def > wolf.mdef);
});

Deno.test("второй ход: дополнительный удар до ответа врага", () => {
  const p = hero("rogue", 30);
  p.data.hp = 1e9;
  let seen = false;
  for (let s = 1; s < 60 && !seen; s++) {
    p.data.battle = null;
    p.data.energy = 30;
    startBattle(p, 1, seeded(s));
    const r = battleTurn(p, "hit", seeded(s * 7));
    if (r.lines.some((l) => /Второй ход/.test(l))) seen = true;
  }
  assert(seen, "у разбойника второй ход случается");
});

Deno.test("добыча: чаще своего класса, но бывает и чужая", () => {
  const rng = seeded(11);
  let own = 0;
  const n = 3000;
  for (let i = 0; i < n; i++) if (CLASS_COMBAT.mage.kinds.includes(pickKind("mage", "weapon", rng))) own++;
  const share = own / n;
  assert(share > 0.6 && share < 0.85, `своих: ${share}`);
});

Deno.test("редкости: мифическая и героическая только на высоких уровнях", () => {
  assertEquals(RARITIES.length, 7);
  const rng = seeded(3);
  for (let i = 0; i < 20000; i++) assert(rollRarity(rng, 0, 5) <= 2, "на 5 уровне - не выше редкой");
  let hi = 0;
  for (let i = 0; i < 200000; i++) if (rollRarity(rng, 0, 100) >= 5) hi++;
  assert(hi > 0, "на 100 уровне мифические бывают");
  // гарантия мини-босса выше порога всё равно действует
  assertEquals(rollRarity(() => 0, 3, 1), 3);
});

Deno.test("камни перемен: перековка доп. свойств камнем или кристаллами", () => {
  const p = hero("warrior");
  const it = makeItem(p, seeded(2), "weapon", 20, 2, 3);
  assertEquals(it.ax!.length, GEAR.affixes[3]);
  p.data.inv.push(it);
  assertThrows(() => rerollItem(p, it.id, "stone", seeded(1)), GameError, "камней перемен");
  p.data.mats.stone = 5;
  const r = rerollItem(p, it.id, "stone", seeded(5));
  assertEquals(p.data.mats.stone, 5 - GEAR.rerollStones[3]);
  assertEquals(r.item.ax!.length, GEAR.affixes[3]);
  const gems = p.gems;
  rerollItem(p, it.id, "gems", seeded(6));
  assertEquals(p.gems, gems - GEAR.rerollStones[3] * GEAR.rerollGemsPerStone);
  const plain = makeItem(p, seeded(2), "armor", 20, 2, 0);
  p.data.inv.push(plain);
  assertThrows(() => rerollItem(p, plain.id, "stone", seeded(1)), GameError, "нечего");
  // вещи старого образца: доспех защищает и от магии
  const old = { id: 999, slot: "armor" as const, tier: 1, ilvl: 10, rarity: 0, name: "Кольчуга налётчика", atk: 0, def: 20, hp: 40, crit: 0, up: 0 };
  assertEquals(itemStats(old).mdef, 16);
});

Deno.test("заточка за золото: до +3 всегда, потом неудача откатывает", () => {
  const p = hero("warrior", 50);
  p.data.eq.weapon = makeItem(p, () => 0.5, "weapon", 50, 4, 2);
  const ore = p.data.mats.ore;
  for (let i = 0; i < 3; i++) assert(forge(p, "weapon", () => 0.99).ok);
  assertEquals(p.data.eq.weapon.up, 3);
  assertEquals(p.data.mats.ore, ore, "руда не нужна");
  const r = forge(p, "weapon", () => 0.99);
  assert(!r.ok && r.lost === 1);
  assertEquals(p.data.eq.weapon.up, 2);
  p.data.eq.weapon.up = 8;
  const r2 = forge(p, "weapon", () => 0.1 + 0.89 * 1); // всё мимо: шанс 0.33 не прошёл
  assert(!r2.ok && r2.lost >= 1);
  p.gold = 0;
  assertThrows(() => forge(p, "weapon", () => 0), GameError, "кузнецу");
});

Deno.test("метательный нож: тратит ход, бьёт сильнее, с собой не больше трёх", () => {
  const p = hero("warrior", 10);
  for (let i = 0; i < CONSUMABLES.knife.max; i++) buyCons(p, "knife");
  assertThrows(() => buyCons(p, "knife"), GameError, "не больше 3");
  p.data.hp = 1e9;
  startBattle(p, 1, seeded(4));
  const hp = p.data.battle!.mob.hp;
  const r = battleTurn(p, "knife", seeded(4));
  assertMatch(r.lines[0], /🔪 Метательный нож: −\d+/);
  assertEquals(p.data.cons!.knife, 2);
  assert(p.data.battle!.mob.hp < hp);
});

Deno.test("товар дня: три вещи, одинаковые весь день, купить каждую можно раз", () => {
  const p = hero("ranger", 15);
  const a = shopStock(p, "2026-12-19"), b = shopStock(p, "2026-12-19"), c = shopStock(p, "2026-12-20");
  assertEquals(a.length, 3);
  assertEquals(JSON.stringify(a), JSON.stringify(b));
  assert(JSON.stringify(a) !== JSON.stringify(c), "назавтра другой товар");
  assertEquals([a[0].item.slot, a[1].item.slot], ["weapon", "armor"]);
  assert(a.every((x) => x.item.rarity <= 2), "до редкой");
  const it = buyStock(p, "2026-12-19", 0);
  assert(p.data.inv.some((x) => x.id === it.id));
  assertThrows(() => buyStock(p, "2026-12-19", 0), GameError, "уже куплен");
});

Deno.test("через бота: лавка, товар дня, кузница, перековка, нож в бою", async () => {
  const t = await makeBot();
  const U = 1001;
  await t.press(U, { a: "cls", c: "mage" });
  await t.db.query(`update eltar.players set gold = 100000, data = jsonb_set(data, '{mats,stone}', '3') where id = ${U}`);
  await t.press(U, { a: "shop" });
  let m = t.vk.last("messages.edit");
  assertMatch(m.message, /Метательный нож[\s\S]*Свиток молнии[\s\S]*Товар дня/);
  await t.press(U, { a: "bc", k: "scroll" });
  await t.press(U, { a: "stk" });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /🛒 Товар дня[\s\S]*1\. /);
  await t.press(U, { a: "bs", i: 2 });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /🔖 Тип:/);
  await t.press(U, { a: "bgV" });
  assertEquals(kbPayloads(t.vk.last("messages.edit")).filter((p) => p.a === "bg").length, 6);
  await t.press(U, { a: "bg", s: "weapon" });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /снаряжение вашего класса/);
  const id = Number(kbPayloads(m).find((p) => p.a === "eq")!.i);
  await t.press(U, { a: "eq", i: id });
  await t.press(U, { a: "forge" });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /только за золото/);
  assert(kbPayloads(m).some((p) => p.a === "rrV") && kbPayloads(m).some((p) => p.a === "cgV"));
  // бой: кнопка свитка
  await t.press(U, { a: "go", l: 1 });
  m = t.vk.last("messages.edit");
  assert(m.keyboard.buttons.flat().some((x: any) => /📜 Свиток ×1/.test(x.action.label)));
  await t.press(U, { a: "act", x: "scroll" });
  assertMatch(t.vk.last("messages.edit").message, /📜 Свиток молнии: −\d+/);
  await t.db.close();
});

Deno.test("повторный бой с боссом: награда меньше первой", () => {
  const p = hero("paladin", 8);
  p.data.hp = 1e9;
  p.data.bst = { wolf: 15 };
  startBattle(p, 1, seeded(1), true);
  p.data.battle!.mob.hp = 1;
  const first = battleTurn(p, "hit", seeded(2)).rewards!;
  assert(first.stones! >= 1);
  assertThrows(() => startBattle(p, 1, seeded(1), true), GameError, "0/15");
  p.data.bst = { wolf: 30 };
  p.data.energy = 30;
  startBattle(p, 1, seeded(1), true);
  p.data.battle!.mob.hp = 1;
  const again = battleTurn(p, "hit", seeded(2)).rewards!;
  assert(again.xp < first.xp / 2, `${again.xp} против ${first.xp}`);
  assertEquals(again.gems, 0);
  assert(BALANCE.boss.repeatReward < BALANCE.boss.reward);
});


Deno.test("уровень предмета и требуемый уровень экипировки проверяются отдельно от редкости", () => {
  const p = hero("warrior", 20);
  const it = makeItem(p, () => 0.5, "weapon", 21, 1, 0);
  assertEquals(itemRequiredLevel(it), 21);
  p.data.inv.push(it);
  assertThrows(() => equip(p, it.id), GameError, "нужен 21 уровень");
  p.level = 21;
  assertEquals(equip(p, it.id).item.id, it.id);
});

Deno.test("автобой не блокируется активным сбором ресурсов", () => {
  const p = hero("warrior", 20);
  p.data.hp = 1e9;
  p.data.gather = { kind: "ore", start: 1, end: 9999999999999 };
  p.data.eq.weapon = { id: 903, slot: "weapon", tier: 1, ilvl: 20, rarity: 0, name: "Тестовый клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };
  const r = autoBattle(p, { mode: "farm", locId: 1, maxBattles: 1, maxTurns: 10 }, () => 0.5);
  assertEquals(r.wins, 1);
  assert(p.data.gather, "сбор ресурсов должен продолжаться");
});

Deno.test("через бота: настройки автобоя работают во время сбора и клавиатура укладывается в лимит ВК", async () => {
  const t = await makeBot();
  const U = 1002;
  await t.press(U, { a: "cls", c: "mage" });
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{gather}', '{"kind":"ore","start":1,"end":9999999999999}'::jsonb) where id = ${U}`);
  await t.press(U, { a: "abset" });
  let m = t.vk.last("messages.edit");
  assertMatch(m.message, /Настройки автобоя/);
  assert(m.keyboard.buttons.flat().length <= 10);
  await t.press(U, { a: "abp", v: 60 });
  m = t.vk.last("messages.edit");
  assertMatch(m.message, /Использовать зелье при здоровье ≤ 60%/);
  await t.db.close();
});

Deno.test("автобой текущего сражения использует штатный движок и завершает победу", () => {
  const p = hero("warrior", 20);
  p.data.hp = 1e9;
  startBattle(p, 1, () => 0.5);
  p.data.eq.weapon = { id: 900, slot: "weapon", tier: 1, ilvl: 20, rarity: 0, name: "Тестовый клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };
  const r = autoBattle(p, { mode: "current", maxTurns: 5 }, () => 0.5);
  assertEquals(r.wins, 1);
  assertEquals(r.fights, 1);
  assertEquals(r.last?.end, "win");
  assertEquals(p.data.battle, null);
});

Deno.test("автофарм ограничен числом боёв и тратит обычную энергию", () => {
  const p = hero("warrior", 20);
  p.data.hp = 1e9;
  p.data.eq.weapon = { id: 901, slot: "weapon", tier: 1, ilvl: 20, rarity: 0, name: "Тестовый клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };
  const r = autoBattle(p, { mode: "farm", locId: 1, maxBattles: 3, maxTurns: 30 }, () => 0.5);
  assertEquals(r.fights, 3);
  assertEquals(r.wins, 3);
  assertEquals(p.data.energy, 27);
  assertEquals(p.data.battle, null);
});

Deno.test("автобой из обычного боя предлагает независимый выбор лимита", async () => {
  const t = await makeBot();
  const U = 1004;
  await t.press(U, { a: "cls", c: "mage" });
  await t.press(U, { a: "go", l: 1 });
  await t.press(U, { a: "ab" });
  const setup = (await t.store.getPlayer(U))?.data.ab?.setup;
  assertEquals(setup?.locId, 1);
  const modeMessage = t.vk.last("messages.edit");
  assertMatch(modeMessage.message, /Выберите условие остановки/);
  assert(modeMessage.keyboard.buttons.flat().some((x: any) => /По количеству боёв/.test(x.action.label)));
  assert(modeMessage.keyboard.buttons.flat().some((x: any) => /По времени/.test(x.action.label)));
  await t.press(U, { a: "abmode", m: "count" });
  const countMessage = t.vk.last("messages.edit");
  assert(countMessage.keyboard.buttons.flat().some((x: any) => /3 боёв/.test(x.action.label)));
  assert(countMessage.keyboard.buttons.flat().some((x: any) => /10 боёв/.test(x.action.label)));
  assert(!countMessage.keyboard.buttons.flat().some((x: any) => /час|минут/.test(x.action.label)));
  await t.press(U, { a: "abmode", m: "time" });
  const timeMessage = t.vk.last("messages.edit");
  assert(timeMessage.keyboard.buttons.flat().some((x: any) => /30 минут/.test(x.action.label)));
  assert(!timeMessage.keyboard.buttons.flat().some((x: any) => /боёв/.test(x.action.label)));
  await t.press(U, { a: "abtime", t: 30 });
  const active = (await t.db.query(`select status, loc_id, fight_limit, limit_mode, extract(epoch from (ends_at - started_at)) as seconds from eltar.auto_battle_runs where player_id = ${U}`)).rows[0] as any;
  assertEquals(active.status, "active");
  assertEquals(Number(active.loc_id), 1);
  assertEquals(active.limit_mode, "time");
  assertEquals(Number(active.seconds), 1800);
  assert((await t.store.getPlayer(U))?.data.battle, "текущий бой сохраняется для автоматического завершения");
  await t.press(U, { a: "abstop" });
  assertMatch(t.vk.sent().join("\\n"), /Итоги автобоя/);
  await t.db.close();
});

Deno.test("своё число боёв принимается и запускается как отдельный режим", async () => {
  const t = await makeBot();
  const U = 1003;
  await t.press(U, { a: "cls", c: "mage" });
  await t.press(U, { a: "abstart", l: 1 });
  await t.press(U, { a: "abmode", m: "count" });
  await t.press(U, { a: "abcustom" });
  await t.msg(U, "7");
  assertEquals((await t.store.getPlayer(U))?.data.ab?.setup?.maxBattles, 7);
  await t.press(U, { a: "abcountstart" });
  const active = (await t.db.query(`select fight_limit, limit_mode from eltar.auto_battle_runs where player_id = ${U}`)).rows[0] as any;
  assertEquals(Number(active.fight_limit), 7);
  assertEquals(active.limit_mode, "count");
  await t.db.close();
});

Deno.test("дневная квота ограничивает десять запусков, а не количество боёв", async () => {
  const t = await makeBot();
  const U = 1004;
  await t.press(U, { a: "cls", c: "mage" });
  let first: any;
  for (let i = 0; i < 10; i++) {
    const use = await t.store.autoBattleDailyTake(U, 1);
    if (i === 0) first = use;
    assertEquals(Number(use.reserved), 1);
    assertEquals(Number(use.remaining), 9 - i);
  }
  const eleventh = await t.store.autoBattleDailyTake(U, 1);
  assertEquals(Number(eleventh.reserved), 0);
  assertEquals(Number(eleventh.remaining), 0);
  await t.store.autoBattleDailyRelease(U, first.day, 1);
  const afterRelease = await t.store.autoBattleDailyTake(U, 1);
  assertEquals(Number(afterRelease.reserved), 1);
  assertEquals(Number(afterRelease.remaining), 0);
  await t.db.close();
});

Deno.test("непрерывный автофарм лечится зельем между боями при заданном пороге", () => {
  const p = hero("warrior", 20);
  p.data.hp = 1;
  p.data.potions.small = 1;
  p.data.eq.weapon = { id: 904, slot: "weapon", tier: 1, ilvl: 20, rarity: 0, name: "Тестовый клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };
  const r = autoBattle(p, { mode: "farm", locId: 1, maxBattles: 1, maxTurns: 10, potionThresholdPct: 40 }, () => 0.5);
  assertEquals(r.wins, 1);
  assertEquals(r.potionsUsed, 1);
  assertEquals(p.data.potions.small, 0);
});

Deno.test("автобой применяет зелье при достижении пользовательского порога", () => {
  const p = hero("warrior", 20);
  p.data.hp = 1e9;
  startBattle(p, 1, () => 0.5);
  p.data.eq.weapon = { id: 902, slot: "weapon", tier: 1, ilvl: 20, rarity: 0, name: "Тестовый клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };
  p.data.hp = Math.round(stats(p).maxHp * 0.3);
  const before = p.data.potions.small + p.data.potions.big;
  const r = autoBattle(p, { mode: "current", potionThresholdPct: 40, maxTurns: 5 }, () => 0.5);
  assert(r.potionsUsed >= 1);
  assert(p.data.potions.small + p.data.potions.big < before);
});
