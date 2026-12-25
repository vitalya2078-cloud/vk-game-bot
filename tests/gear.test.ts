// Снаряжение: типы вещей по классам, физический и магический урон, второй ход,
// камни перемен, редкости по уровню, заточка с откатом, товар дня, ножи и свитки, повтор босса.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { BALANCE, CLASS_COMBAT, ClassId, CONSUMABLES, GEAR, KINDS, NAMED, NAMED_SETS, RARITIES, SLOTS } from "../supabase/functions/eltar/content.ts";
import {
  autoEquip, battleTurn, bestGear, power, buyCons, buyStock, equip, forge, GameError, itemRequiredLevel, itemStats, kindsFor, makeItem, mixDamage, mobPower, newPlayerData,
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

Deno.test("товар дня: пять вещей, одинаковые весь день, купить каждую можно раз", () => {
  const p = hero("ranger", 15);
  const a = shopStock(p, "2026-12-19"), b = shopStock(p, "2026-12-19"), c = shopStock(p, "2026-12-20");
  assertEquals(a.length, 5);
  assert(a[4].item.st && NAMED_SETS[a[4].item.st].for.includes("ranger"), "пятая - часть именного комплекта");
  assertEquals(shopStock(hero("ranger", NAMED.level - 1), "2026-12-19").length, 5);
  assertEquals(new Set(a.slice(0, 4).map((x) => x.item.slot)).size, 4);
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
  await t.press(U, { a: "shP" });
  let m = t.vk.last("messages.edit");
  assertMatch(m.message, /Метательный нож[\s\S]*Свиток молнии/);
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

Deno.test("надеть лучшее: хватает одного нажатия, даже когда вещи наборов усиливают друг друга", () => {
  let worse = 0;
  for (const cls of Object.keys(CLASS_COMBAT) as ClassId[]) {
    for (let k = 0; k < 40; k++) {
      const rng = seeded(k * 31 + 7), level = [9, 20, 60, 100][k % 4], p = hero(cls, level), names = Object.keys(NAMED_SETS).slice(k % 5, (k % 5) + 2);
      let id = 1;
      const item = (sl: typeof SLOTS[number]) => {
        // и вещи не по уровню: их надеть нельзя
        const it = makeItem(p, rng, sl, Math.max(1, level - 6 + Math.floor(rng() * 9)), 1 + Math.floor(rng() * 3), 1 + Math.floor(rng() * 3), "own");
        return { ...it, id: id++, ...(rng() < 0.6 ? { st: names[Math.floor(rng() * names.length)] } : {}) };
      };
      for (const sl of SLOTS) if (rng() < 0.8) p.data.eq[sl] = { ...item(sl), ilvl: level };
      for (let i = 0; i < 24; i++) p.data.inv.push(item(SLOTS[i % SLOTS.length]));
      const ids = () => [...p.data.inv, ...Object.values(p.data.eq)].map((x) => x!.id).sort((a, b) => a - b), all = ids(), offer = bestGear(p);
      const r = autoEquip(p);
      assertEquals([r.changed.length, r.after], [offer.length, power(p)]);
      assert(r.after >= r.before);
      assertEquals(ids(), all, "ни одна вещь не пропала и не задвоилась");
      assertEquals(bestGear(p), [], `${cls} ${k}: второе нажатие не должно ничего находить`);
      assert(r.changed.every((c) => itemRequiredLevel(c.item) <= level && c.item.id !== c.old?.id));
      if (r.changed.length > 1) worse++;
    }
  }
  assert(worse > 100);
});
