// Лошадь и скачки, именные комплекты, приёмы оружия.
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { CLASS_COMBAT, ClassId, Kind, KINDS, NAMED, NAMED_SETS, SLOTS, TRICKS, WEAPON_TRICK } from "../supabase/functions/eltar/content.ts";
import {
  battleTurn, claimGather, craftCost, craftGear, GameError, itemScore, kindsFor, makeItem, mods, named, newPlayerData, Player, startBattle, startGather, stats, tick,
} from "../supabase/functions/eltar/engine.ts";
import { BREEDS, feedCost, Gait, GROUND, horseMax, leg, medal, par, RACE, spurt, STABLE, tackCost, track } from "../supabase/functions/eltar/stable.ts";
import { buyHorse, buyTack, feedHorse, raceLeft, rideLeg, startRace } from "../supabase/functions/eltar/horse.ts";
import { modText, namedSet } from "../supabase/functions/eltar/meta3.ts";
import { questReward } from "../supabase/functions/eltar/progress.ts";

const T0 = Date.UTC(2026, 11, 23, 9), H = 3_600_000, DAY = 24 * H;
function hero(level = 20, cls: ClassId = "warrior"): Player {
  return { id: 7, name: "Тест", cls, level, xp: 0, gold: 1e7, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(T0) };
}

Deno.test("виды вещей: у класса не меньше четырёх видов оружия и двух во всех слотах, у оружия есть приём", () => {
  for (const cls of Object.keys(CLASS_COMBAT) as ClassId[]) {
    for (const s of SLOTS) assert(kindsFor(s, cls).length >= (s === "weapon" ? 4 : 2), `${cls} ${s}`);
    const d = CLASS_COMBAT[cls].dt === "m" ? "matk" : "atk";
    assert(kindsFor("weapon", cls).every((k) => KINDS[k].k[d]), `${cls}: урон своего типа`);
  }
  for (const k of kindsFor("weapon")) assert(WEAPON_TRICK[k] && TRICKS[WEAPON_TRICK[k]!], k);
  // виды оружия близки по силе, самого выгодного нет
  for (const l of [15, 60, 200]) {
    const w = kindsFor("weapon").map((k) => itemScore(makeItem(hero(l), () => 0.5, "weapon", l, 1, 0, k)));
    assert(Math.max(...w) / Math.min(...w) < 1.35, `${l}`);
  }
});

Deno.test("приёмы оружия работают руками и молчат в автобое", () => {
  const lines = (k: Kind, auto = 0) => {
    const p = hero(20, "berserk"), out: string[] = [], rng = seeded(4);
    p.data.eq.weapon = makeItem(p, () => 0.5, "weapon", 20, 2, 0, k);
    p.data.hp = 1e9;
    startBattle(p, 1, rng, false, true, !!auto);
    p.data.battle!.mob.hp = p.data.battle!.mob.maxHp = 1e7;
    for (let i = 0; i < 60; i++) {
      p.data.hp = stats(p).maxHp / 2;
      out.push(...battleTurn(p, i === 5 ? "skill" : "hit", rng, 0, auto).lines);
    }
    return out.join("\n");
  };
  for (const [k, re] of [["axe", /Рана: −/], ["hammer", /Оглушение!/], ["dagger", /Из засады!/], ["claws", /Ритм!/], ["staff", /Искра!/], ["scythe", /Жатва: \+/]] as [Kind, RegExp][]) {
    assertMatch(lines(k), re);
    assert(!re.test(lines(k, 1)), `${k}: в автобое`);
  }
  assertEquals(lines("dagger").match(/Из засады!/g)!.length, 1);
});

Deno.test("именные комплекты: выпадают с редких, бонусы за 2, 4 и 6, ковка нужной части", () => {
  const p = hero(30), rng = seeded(9);
  let n = 0, own = 0;
  for (let i = 0; i < 4000; i++) {
    const it = makeItem(p, rng, "weapon", 30, 3, 2);
    if (it.st) {
      n++;
      if (NAMED_SETS[it.st].for.includes("warrior")) own++;
      assert(it.name.endsWith(NAMED_SETS[it.st].of));
    }
    assert(!makeItem(p, rng, "weapon", 30, 3, 1).st, "у необычных имени нет");
  }
  assert(Math.abs(n / 4000 - NAMED.chance) < 0.03 && own / n > 0.75, `${n} ${own}`);
  for (const [id, s] of Object.entries(NAMED_SETS)) {
    assert(s.for.length >= 2);
    for (const x of namedSet(id)) assert(!/[a-z]/.test(modText(x.mod)), `${id}: ${modText(x.mod)}`);
  }
  for (const c of Object.keys(CLASS_COMBAT) as ClassId[]) assert(Object.values(NAMED_SETS).filter((s) => s.for.includes(c)).length >= 3, c);
  // разные земли, один комплект: считается
  const base = mods(p);
  SLOTS.forEach((s, i) => p.data.eq[s] = named(makeItem(p, () => 0.5, s, 10, i + 1, 0), "wolf"));
  const m = mods(p);
  assertEquals([m.crit - base.crit, m.haste - base.haste, +(m.atk - base.atk).toFixed(2)], [3, 3, 0.09]);
  // ковка: вид и комплект на выбор, цена списана
  const c = craftCost(p, "wolf");
  p.data.mats = { ore: c.ore, herb: 0, stone: c.stone - 1 };
  assertThrows(() => craftGear(p, "weapon", rng, "spear", "wolf"), GameError, "камня");
  p.data.mats.stone = c.stone;
  const g = p.gold, it = craftGear(p, "weapon", rng, "spear", "wolf");
  assertEquals([it.kind, it.st, it.name, p.data.mats.ore, p.data.mats.stone, g - p.gold], ["spear", "wolf", "Копьё Волчьей стаи", 0, 0, c.gold]);
  assert(it.rarity >= 2);
  assertThrows(() => craftGear(p, "weapon", rng, "staff"), GameError, "не куёт");
  assertThrows(() => craftGear(p, "weapon", rng, undefined, "nope"), GameError, "комплекта");
  assertThrows(() => craftGear(hero(NAMED.level - 1), "weapon", rng, undefined, "wolf"), GameError, "куют");
});

Deno.test("лошадь: покупка, обмен, корм и выезды; голодная не возит", () => {
  const p = hero(20);
  p.gold = 2999;
  assertThrows(() => buyHorse(p, "farm", T0), GameError, "Не хватает");
  p.gold = 20000;
  assertThrows(() => buyHorse(p, "wind", T0), GameError, "с 60");
  buyHorse(p, "farm", T0);
  assertEquals([p.gold, p.data.hr!.n, p.data.hr!.on], [17000, 5, 1]);
  p.data.mats.ore = 100;
  buyTack(p, "h", 1);
  assertThrows(() => buyTack(p, "h", 1), GameError, "уже куплено");
  assertEquals(horseMax(p.data), 6);
  buyHorse(p, "steppe", T0);
  assertEquals([p.gold, horseMax(p.data)], [17000 - tackCost(1).gold - 15000 + 3000 * STABLE.resale, 8]);
  assertThrows(() => buyHorse(p, "steppe", T0), GameError, "уже стоит");
  // выезды возвращаются, пока сыта
  p.data.hr!.n = 0;
  tick(p, T0 + 5 * H);
  assertEquals(p.data.hr!.n, 2);
  tick(p, T0 + 6 * H);
  assertEquals(p.data.hr!.n, 3);
  p.data.hr!.n = 0;
  p.data.hr!.t = T0 + 3 * DAY - 2 * H;
  tick(p, T0 + 30 * DAY);
  assertEquals([p.data.hr!.hg, p.data.hr!.n], [1, 1], "после сытости силы не копятся");
  p.data.energy = 5;
  startBattle(p, 1, seeded(1));
  assertEquals([p.data.energy, p.data.battle!.hs, p.data.hr!.n], [4, undefined, 1]);
  p.data.battle = null;
  p.data.mats.herb = 1000;
  assertEquals(feedHorse(p, T0 + 30 * DAY), feedCost(20));
  assertEquals(p.data.hr!.hg, undefined);
  tick(p, T0 + 30 * DAY + H);
  assertEquals(p.data.hr!.n, 1, "после корма отсчёт заново");
  feedHorse(p, T0 + 30 * DAY);
  feedHorse(p, T0 + 30 * DAY);
  assertThrows(() => feedHorse(p, T0 + 30 * DAY), GameError, "полна");
});

Deno.test("верхом: без энергии, натиск, побег всегда, золото цело; к боссу и в автобой пешком", () => {
  const p = hero(40);
  buyHorse(p, "war", T0);
  p.data.energy = 0;
  const b = startBattle(p, 1, seeded(2));
  assertEquals([p.data.energy, b.hs, p.data.hr!.n], [0, 1, 9]);
  assertEquals(b.mob.hp, b.mob.maxHp - Math.round(b.mob.maxHp * 0.16));
  assertEquals(battleTurn(p, "flee", () => 0.999).end, "fled");
  startBattle(p, 5, seeded(2));
  p.data.battle!.mob.atk = p.data.battle!.mob.matk = 1e9;
  p.data.battle!.mob.hp = p.data.battle!.mob.maxHp = 1e9;
  const g = p.gold;
  let end: string | undefined;
  for (let i = 0; i < 50 && !end; i++) end = battleTurn(p, "hit", seeded(i)).end;
  assertEquals([end, p.gold], ["lose", g]);
  p.data.hp = 1e9;
  assertThrows(() => startBattle(p, 1, seeded(2), false, false, true), GameError, "привал");
  delete p.data.hr!.on;
  assertThrows(() => startBattle(p, 1, seeded(2)), GameError, "привал");
  p.data.hr!.on = 1;
  p.data.energy = 5;
  p.data.bst = {};
  // промысел: быстрее, добыча та же
  startGather(p, "ore", 1, T0);
  assertEquals(p.data.gather!.end - T0, 2 * H * 0.85);
  const slow = hero(40);
  startGather(slow, "ore", 1, T0);
  assertEquals(claimGather(p, T0 + 2 * H).amount, claimGather(slow, T0 + 2 * H).amount);
});

Deno.test("скачки: трасса дня общая, медали честны для любой породы, награда только за рост медали", () => {
  assertEquals(track("2026-12-23"), track("2026-12-23"));
  const seen = new Set<string>();
  for (let d = 1; d <= 60; d++) {
    const day = `2027-0${1 + Math.floor(d / 32)}-${d}`, tr = track(day);
    assertEquals(tr.length, RACE.legs);
    seen.add(tr.join());
    assert(tr.every((x, i) => x !== tr[i - 1]));
    for (const b of BREEDS) {
      // вся рысь - ещё не золото; сплошной галоп и сплошной шаг хуже умного плана
      const run = (m: Gait) => { let br: number = RACE.breath, t = 0; for (const g of tr) { const r = leg(g, m, br, b.speed, false); br = r.b; t += r.t + (GROUND[g][m].risk ?? 0) * (GROUND[g][m].fall ?? 0); } return t - spurt(br); };
      const best = par(day, b.speed);
      assert(medal(run("r"), best) < 3 && medal(run("w"), best) < 2 && medal(run("g"), best) < 3, `${day} ${b.id}`);
    }
  }
  assert(seen.size > 55);
  const p = hero(20);
  buyHorse(p, "steppe", T0);
  const day = "2026-12-23", q = questReward(20).gold;
  let paid = 0;
  for (let k = 0; k < RACE.tries; k++) {
    startRace(p, T0);
    const g0 = p.gold;
    for (let i = 0; i < RACE.legs; i++) {
      // хороший план: перебор лучшего хвоста без падений
      const tr = track(day), run = p.data.hr!.rc!.run!;
      let best: Gait = "r", bt = Infinity;
      const go = (j: number, b: number, t: number, f: Gait | null) => {
        if (j === RACE.legs) { if (t - spurt(b) < bt) { bt = t - spurt(b); best = f!; } return; }
        for (const m of ["g", "r", "w"] as Gait[]) { const r = leg(tr[j], m, b, 3, false), x = GROUND[tr[j]][m]; go(j + 1, r.b, t + r.t + (x.risk ?? 0) * (x.fall ?? 0), f ?? m); }
      };
      go(i, run.b, 0, null);
      assertThrows(() => rideLeg(p, i + 1, best, T0, () => 0.99), GameError, "позади");
      const f = rideLeg(p, i, best, T0, () => 0.99);
      assertEquals(!!f, i === RACE.legs - 1);
      if (f) assertEquals([f.medal, f.gold], [3, k ? 0 : Math.round(q * RACE.pay[3])]);
    }
    paid += p.gold - g0;
  }
  assertEquals(paid, Math.round(q * RACE.pay[3]));
  assertEquals(raceLeft(p, T0), 0);
  assertThrows(() => startRace(p, T0), GameError, "кончились");
  assertEquals(raceLeft(p, T0 + DAY), RACE.tries);
});

Deno.test("через бота: рынок, покупка, скачки и место, комплекты и ковка части", async () => {
  const t = await makeBot(), A = 901, B = 902;
  for (const u of [A, B]) {
    await t.press(u, { a: "cls", c: "warrior" });
    await t.press(u, { a: "nmK" });
    const p = (await t.store.getPlayer(u))!;
    p.level = 45; p.gold = 1e6; p.data.mats = { ore: 5000, herb: 500, stone: 20 };
    delete p.data.tut;
    await t.store.savePlayer(p);
  }
  const last = () => t.vk.calls.filter((c) => /send$|edit$/.test(c.method)).at(-1)!.params;
  await t.msg(A, "лошадь");
  assertMatch(last().message, /Конный рынок[\s\S]*Боевой конь[\s\S]*🔒 Ветрогрив/);
  await t.press(A, { a: "hrB", b: "war" });
  assertMatch(last().message, /Цена: 120/);
  await t.press(A, { a: "hrB", b: "war", ok: 1 });
  assertMatch(last().message, /По рукам[\s\S]*Выездов: 10 из 10/);
  await t.press(A, { a: "hrG", k: "s", l: 1 });
  assertMatch(last().message, /Седло: 1 из 5/);
  await t.press(B, { a: "hrB", b: "farm", ok: 1 });
  for (const [u, m] of [[A, "r"], [B, "w"]] as const) {
    await t.press(u, { a: "hrN" });
    for (let i = 0; i < RACE.legs; i++) {
      t.advance(2000);
      await t.press(u, { a: "hrM", i, m });
    }
  }
  assertMatch(last().message, /Итог: \d:\d\d,\d[\s\S]*Место сегодня: 2 из 2/);
  await t.press(A, { a: "hrL" });
  assertMatch(last().message, /🥇 .*\(вы\)\n🥈 /);
  t.advance(3000);
  await t.press(A, { a: "go", l: 1 });
  assertMatch(last().message, /Натиск с седла/);
  await t.press(A, { a: "act", x: "flee" });
  await t.press(A, { a: "set" });
  await t.press(A, { a: "setL" });
  assertEquals(kbPayloads(last()).filter((x) => x.a === "setV").length, 6);
  await t.press(A, { a: "setV", s: "watch" });
  await t.press(A, { a: "cgV", s: "weapon", st: "watch" });
  const pick = kbPayloads(last()).find((x) => x.a === "cg" && x.k === "glaive")!;
  t.advance(3000);
  await t.press(A, pick);
  assertMatch(last().message, /Глефа Северного дозора/);
  // чужие и битые нажатия не ломают бота
  for (const x of [{ a: "setV", s: "__proto__" }, { a: "cgV", s: "nope" }, { a: "cg", s: "weapon", k: "nope" }, { a: "hrB", b: "x", ok: 1 }, { a: "hrG", k: "x", l: 1 }, { a: "hrM", i: 9, m: "g" }]) {
    t.advance(3000);
    await t.press(A, x);
  }
  assertEquals((await t.db.query("select * from eltar.errors")).rows.length, 0);
  await t.db.close();
});
