// Замахи врагов, переломы земель, лишний крит, мировой босс по вкладу, охота на след, общая стройка, подсказки.
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { BALANCE, CLASSES, GEAR, LOCATIONS, SLOTS } from "../supabase/functions/eltar/content.ts";
import { autoBattle, battleTurn, critK, makeItem, mixDamage, newPlayerData, Player, startBattle, stats, tierForLevel } from "../supabase/functions/eltar/engine.ts";
import { byName, RIFT, RIFTS, WindKind } from "../supabase/functions/eltar/foes.ts";
import { HUNT, huntCamp, huntChoose, huntDone, huntStart } from "../supabase/functions/eltar/hunt.ts";
import { BUILD, buildNeeds } from "../supabase/functions/eltar/build.ts";
import { find, tips } from "../supabase/functions/eltar/nav.ts";
import { bossHp, contribution, expectedDamage, wbDamage } from "../supabase/functions/eltar/world.ts";
import { TALENT_TIERS, WB } from "../supabase/functions/eltar/meta.ts";
import { chooseTalent, openTalentTier } from "../supabase/functions/eltar/progress.ts";
import { kbPayloads, makeBot, seeded, offers } from "./harness.ts";

const T0 = Date.UTC(2026, 11, 22, 9), A = 101, B = 102;
function hero(level: number, cls = "warrior", rarity = 1): Player {
  const p = { id: 1, name: "Т", cls, level, xp: 0, gold: 0, gems: 0, pvp: 0, version: 1, data: newPlayerData(T0) } as unknown as Player;
  for (const s of SLOTS) p.data.eq[s] = makeItem(p, seeded(5), s, level, tierForLevel(level), rarity);
  p.data.hp = stats(p).maxHp;
  return p;
}
/** Бой с крепким врагом, который уже замахнулся. */
function facing(k: WindKind, cls = "mage"): Player {
  const p = hero(20, cls);
  const b = startBattle(p, 4, seeded(1));
  b.mob.hp = b.mob.maxHp = 1e6;
  b.w = { k, t: "замах" };
  return p;
}
const mid = () => 0.99; // без крита, уклонения и второго хода

Deno.test("замах: защита гасит сильный удар и даёт ответный, без неё удар вдвое тяжелее обычного", () => {
  const loss = (w: boolean, a: "hit" | "guard") => {
    const p = facing("hit"), was = p.data.hp;
    if (!w) p.data.battle!.w = undefined;
    const r = battleTurn(p, a, mid);
    return { n: was - p.data.hp, ct: p.data.battle?.ct, lines: r.lines };
  };
  const plain = loss(false, "hit").n, strike = loss(true, "hit").n, guard = loss(true, "guard");
  assert(strike > plain * 1.9, `${strike} и ${plain}`);
  assert(guard.n < plain * 0.7, `${guard.n}`);
  assertEquals(guard.ct, true);
  // ответный удар сильнее ровно один раз
  const p = facing("hit");
  battleTurn(p, "guard", mid);
  const hp0 = p.data.battle!.mob.hp;
  battleTurn(p, "hit", mid);
  const strong = hp0 - p.data.battle!.mob.hp, hp1 = p.data.battle!.mob.hp;
  p.data.battle!.w = undefined;
  battleTurn(p, "hit", mid);
  assert(strong > (hp1 - p.data.battle!.mob.hp) * 1.4);
  // дважды подряд не закрыться, но на замах - можно
  p.data.battle!.w = undefined;
  battleTurn(p, "guard", mid);
  p.data.battle!.w = undefined;
  assertThrows(() => battleTurn(p, "guard", mid), Error, "Дважды подряд");
  p.data.battle!.w = { k: "hit", t: "замах" };
  battleTurn(p, "guard", mid);
});

Deno.test("замах: лечение сбивают умением и ножом, шипы бьют только того, кто бил, оглушение срывает всё", () => {
  const heal = (a: "hit" | "skill" | "knife") => {
    const p = facing("heal");
    p.data.cons = { knife: 1 };
    p.data.battle!.mob.hp = 5e5;
    battleTurn(p, a, mid);
    return p.data.battle!.mob.hp > 5e5;
  };
  assertEquals([heal("hit"), heal("skill"), heal("knife")], [true, false, false]);
  const spike = (a: "hit" | "guard" | "potion" | "knife") => {
    const p = facing("spike");
    p.data.cons = { knife: 1 };
    p.data.potions.small = 1;
    const was = p.data.hp;
    battleTurn(p, a, mid);
    return was - p.data.hp;
  };
  assert(spike("hit") > 0);
  assertEquals([spike("guard"), spike("potion"), spike("knife")], [0, 0, 0]);
  const w = facing("hit", "warrior"), was = w.data.hp;
  battleTurn(w, "skill", mid);
  assertEquals([w.data.hp, w.data.battle!.ct, w.data.battle!.w], [was, true, undefined]);
});

Deno.test("замахи бывают у всех, но не в автобое и не у новичка; отвечать выгодно", () => {
  const p = hero(1);
  for (let i = 0; i < 40; i++) {
    p.data.energy = 30;
    p.data.hp = 1e6;
    startBattle(p, 1, seeded(i));
    p.data.battle!.mob.hp = 1e6;
    battleTurn(p, "hit", seeded(i));
    assertEquals(p.data.battle!.w, undefined);
    p.data.battle = null;
  }
  const q = hero(50, "mage", 3);
  q.data.energy = 30;
  const rng = seeded(3);
  autoBattle(q, { locId: 6, potionThresholdPct: 0, maxBattles: 20, now: T0, day: "2026-12-22" }, () => {
    assertEquals([q.data.battle?.w, q.data.battle?.rf], [undefined, q.data.battle?.rf]);
    return rng();
  });
  assertEquals(q.data.rf, undefined, "переломы в автобое не считаются");
  const wins = (smart: boolean) => {
    let n = 0;
    for (let i = 0; i < 120; i++) {
      const h = hero(5, "mage"), r = seeded(i + 1);
      h.data.potions = { small: 0, big: 1 };
      h.data.bst = { [LOCATIONS[1].mobs[0].key]: 100 };
      startBattle(h, 2, r, true);
      for (let end: string | undefined; !end;) {
        const b = h.data.battle!, low = h.data.potions.big > 0 && h.data.hp < stats(h).maxHp * 0.35 && (b.pu ?? 0) < BALANCE.potionLimit.boss;
        const a = low ? "potion" : smart && b.w && b.w.k !== "heal" ? "guard" : b.cd <= 0 && !(smart && b.w && b.w.k !== "heal") ? "skill" : "hit";
        end = battleTurn(h, a, r).end;
        if (end === "win") n++;
      }
    }
    return n / 120;
  };
  const [dull, smart] = [wins(false), wins(true)];
  assert(smart > 0.75 && smart > dull + 0.15, `${dull} → ${smart}`);
});

Deno.test("лишний крит уходит в силу крита, но с пределом", () => {
  const p = hero(20);
  assertEquals(critK(stats(p)), GEAR.critK);
  p.data.eq.amulet!.crit = 160;
  const k = critK(stats(p));
  assertEquals(stats(p).crit, GEAR.cap.crit);
  assert(k > GEAR.critK && k < GEAR.critK + GEAR.critOver.max);
  p.data.eq.amulet!.crit = 9999;
  assertEquals(critK(stats(p)), GEAR.critK + GEAR.critOver.max);
});

Deno.test("переломы: свои правила, страж после десяти побед, страница и награда один раз", () => {
  const go = (level: number, land: number, cls = "warrior") => {
    const p = hero(level, cls);
    p.data.hp = 1e7;
    startBattle(p, land, seeded(2));
    p.data.battle!.mob.hp = p.data.battle!.mob.maxHp = 1e6;
    return p;
  };
  assertEquals(go(44, 6).data.battle!.rf, undefined);
  const f = go(45, 6), hp = f.data.battle!.mob.hp;
  f.data.battle!.turn = 3;
  f.data.hp = stats(f).maxHp;
  assertMatch(battleTurn(f, "guard", mid).lines.join("\n"), /Стужа: врагу −80000/);
  assertEquals(f.data.battle!.mob.hp, hp * (1 - RIFT.frost.foe));
  const tide = (turn: number) => {
    const p = go(80, 7);
    p.data.battle!.turn = turn;
    battleTurn(p, "hit", mid);
    return 1e6 - p.data.battle!.mob.hp;
  };
  assert(tide(1) > tide(2) * 1.15);
  // петля: и враг, и герой встают один раз
  const l = go(230, 9);
  l.data.battle!.mob.hp = 1;
  assertEquals(battleTurn(l, "hit", mid).end, undefined);
  l.data.hp = 1;
  assertEquals(battleTurn(l, "hit", mid).end, undefined);
  assert(l.data.hp > 1);
  l.data.hp = 1;
  assertEquals(battleTurn(l, "hit", mid).end, "lose");
  for (const r of RIFTS) {
    const p = hero(r.level, "warrior", 3);
    let guards = 0, gems = 0;
    for (let i = 0; i < RIFT.wins + 4; i++) {
      p.data.energy = 30;
      p.data.hp = stats(p).maxHp;
      const b = startBattle(p, r.land, seeded(i + 1));
      if (b.mob.rg) guards++;
      b.lp = { m: true };
      b.mob.hp = 1;
      const x = battleTurn(p, "hit", mid);
      assertEquals(x.end, "win");
      if (x.rewards!.rift) gems += x.rewards!.gems;
    }
    assertEquals([guards, p.data.rf![r.land].g, gems], [1, 1, RIFT.gems], r.name);
  }
});

Deno.test("таланты: новые ступени 45, 75, 130 и 220 работают", () => {
  const p = hero(220);
  p.data.eq = {}; // вещи упираются в предел второго хода
  const before = stats(p);
  let n = 0;
  while (openTalentTier(p) !== null) {
    const o = TALENT_TIERS[openTalentTier(p)!].opts;
    chooseTalent(p, o[o[0].id === "t8a" ? 1 : 0].id);
    n++;
  }
  assertEquals(n, TALENT_TIERS.length);
  const s = stats(p);
  assertEquals(s.haste, before.haste + 5);
  assert(critK(s) > critK(before) + 0.19, `${critK(before)} ${critK(s)}`);
  assertEquals(openTalentTier(hero(44)), 0);
});

Deno.test("мировой босс: новичок и ветеран полезны одинаково, в одиночку не взять, вдвоём можно, без лимитов - не сильнее других", () => {
  const avg = (p: Player) => {
    const r = seeded(4);
    let s = 0;
    for (let i = 0; i < 200; i++) s += wbDamage(p, r).share;
    return s / 200;
  };
  for (const cls of ["warrior", "mage", "rogue", "necro"]) {
    const low = avg(hero(5, cls)), top = avg(hero(288, cls));
    assert(top / low < 1.7 && low / top < 1.7, `${cls}: ${low} и ${top}`);
  }
  const p = hero(30), rich = hero(30, "warrior", 5);
  assert(avg(rich) > avg(p) * 1.2, "вещи всё ещё важны");
  assert(bossHp([p]) > avg(p) * WB.maxHits * 1.05, "один не справится");
  assert(bossHp([p, p]) < avg(p) * WB.maxHits * 2, "двое справятся");
  rich.data.nl = true;
  assert(contribution(rich, expectedDamage(rich) * 5) <= WB.unit);
});

Deno.test("охота: развилки, привалы, вожак, награда за риск; поражение обрывает; раз в день", () => {
  const p = hero(30, "warrior", 4), rng = seeded(9);
  p.data.energy = 30;
  huntStart(p, T0);
  assertThrows(() => huntStart(p, T0), Error, "уже взят");
  for (let i = 0; i < HUNT.fights; i++) {
    if (HUNT.camps.includes(i)) {
      assertThrows(() => huntChoose(p, i, true, rng, T0), Error, "позади");
      p.data.hp = 10;
      huntCamp(p, i, i === 4, T0);
      assert(i === 4 ? p.data.mats.ore > 0 : p.data.hp > 10);
      assertThrows(() => huntCamp(p, i, true, T0), Error, "позади");
    }
    p.data.hp = stats(p).maxHp;
    const b = huntChoose(p, i, true, rng, T0);
    assertEquals([b.hn, !!b.mob.elite], [true, i === 4]);
    if (i === 0) {
      // отступили - тропа та же, второй раз риск не засчитан
      p.data.battle = null;
      assertEquals(huntDone(p, "fled", rng), null);
      huntChoose(p, 0, false, rng, T0);
      assertEquals([p.data.hn!.r, p.data.hn!.p], [1, 1]);
    }
    p.data.battle = null;
    const gold = p.gold, x = huntDone(p, "win", rng);
    if (i < 4) assertEquals(x, null);
    else assert(x!.win && x!.stone && x!.item && p.gold > gold);
  }
  assertEquals(p.data.hn!.e, "win");
  assertThrows(() => huntStart(p, T0), Error, "уже взят");
  huntStart(p, T0 + 86_400_000);
  huntChoose(p, 0, false, rng, T0 + 86_400_000);
  p.data.battle = null;
  const lost = huntDone(p, "lose", rng)!;
  assertEquals([lost.win, lost.gold, p.data.hn!.e], [false, 0, "lose"]);
});

async function newbie(t: Awaited<ReturnType<typeof makeBot>>, u: number, set: (p: Player) => void) {
  await t.press(u, { a: "cls", c: "warrior" });
  await t.press(u, { a: "nmK" });
  const p = (await t.store.getPlayer(u))!;
  await t.db.query(`update eltar.players set level = 30 where id = ${u}`);
  const q = (await t.store.getPlayer(u))!;
  delete q.data.tut;
  q.data.kbv = KB_VER;
  set(q);
  await t.db.query(`update eltar.players set gold = $1, gems = $2, data = $3 where id = ${u}`, [q.gold, q.gems, JSON.stringify(q.data)]);
  return p;
}
type T = Awaited<ReturnType<typeof makeBot>>;
const last = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;

Deno.test("охота на экране: от карты до награды, отступление не теряет след", async () => {
  const t = await makeBot({ seed: 5 });
  await newbie(t, A, (p) => { p.data.energy = 30; });
  await t.press(A, { a: "map" });
  assert(offers(t).some((p) => p.a === "hn"));
  await t.press(A, { a: "hnS" });
  assertMatch(last(t).message, /Куда пойдёте/);
  await t.press(A, { a: "hnF", n: 0, x: 0 });
  assertMatch(last(t).message, /охота на след/);
  assert(!kbPayloads(last(t)).some((p) => p.a === "ab"), "автобоя в охоте нет");
  assert(kbPayloads(last(t)).some((p) => p.x === "guard"));
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{battle,mob,hp}', '1') where id = ${A}`);
  await t.press(A, { a: "act", x: "hit" });
  assertMatch(last(t).message, /След: 1 из 5/);
  assert(kbPayloads(last(t)).some((p) => p.a === "hn"));
  await t.press(A, { a: "hn" });
  assertMatch(last(t).message, /🟩⬜⬜⬜⬜ 1 из 5/);
});

Deno.test("стройка: вклад, предел одного героя, завершение, награда один раз, список с именами", async () => {
  const t = await makeBot({ seed: 6 });
  const need = buildNeeds(0, 2);
  assertEquals(need, { ore: BUILD.ore, herb: BUILD.herb, gold: BUILD.gold });
  for (const u of [A, B]) await newbie(t, u, (p) => { p.gold = 1e6; p.data.mats.ore = p.data.mats.herb = 1000; });
  await t.press(A, { a: "bd" });
  assertMatch(last(t).message, /Мост через Пепельную[\s\S]*0\/300/);
  const mats = async (u: number) => { const p = (await t.store.getPlayer(u))!; return [p.data.mats.ore, p.data.mats.herb, p.gold]; };
  await t.press(A, { a: "bdG", k: "ore", n: 100 });
  await t.press(A, { a: "bdG", k: "ore", n: 100 });
  assertEquals((await mats(A))[0], 820, "сверх 60% вернулось");
  await t.press(A, { a: "bdG", k: "ore", n: 100 });
  assertEquals((await mats(A))[0], 820, "отказ ничего не съел");
  for (const [u, k, n, times] of [[B, "ore", 100, 2], [A, "herb", 100, 2], [B, "herb", 100, 2], [A, "gold", 10000, 2], [B, "gold", 10000, 2]] as const) {
    for (let i = 0; i < times; i++) await t.press(u, { a: "bdG", k, n });
  }
  assertMatch(last(t).message, /Построено: 🌉 Мост/);
  assert(t.vk.calls.some((c) => c.method === "messages.send" && Number(c.params.peer_id) === A && /Вы среди строителей/.test(c.params.message)));
  const [a, b] = [await mats(A), await mats(B)];
  assertEquals([a[0] + b[0], a[1] + b[1], a[2] + b[2]], [2000 - 300, 2000 - 300, 2e6 - 30000], "ровно столько, сколько нужно");
  const g = (await t.store.getPlayer(A))!.gems;
  await t.press(A, { a: "bdC" });
  assertMatch(last(t).message, /Награда строителю/);
  assertEquals((await t.store.buildState(A)).pend, [], "в базе отмечено");
  await t.press(A, { a: "bdC" });
  assertEquals((await t.store.getPlayer(A))!.gems, g + BUILD.gems + BUILD.gemsTop);
  await t.press(A, { a: "bdL" });
  assertMatch(last(t).message, /Мост через Пепельную[\s\S]*2 строителя/);
  await t.press(A, { a: "bd" });
  assertMatch(last(t).message, /Маяк/);
});

Deno.test("подсказки: слабого лечим, босса зовём сразу, поиск понимает простые слова, энергия без кристаллов объясняет", async () => {
  const p = hero(24);
  p.data.bst = { [LOCATIONS[2].mobs[0].key]: 20 };
  const boss = tips(p, { now: T0 }).find((x) => x.b.includes("Вызвать"))!;
  assertEquals(boss.a, { a: "go", l: 3, b: 1 });
  p.data.hp = 5;
  p.data.potions = { small: 0, big: 0 };
  const weak = tips(p, { now: T0 }).map((x) => x.a.a);
  assert(weak.includes("shP") && !weak.includes("map") && !weak.includes("go") && !weak.includes("hn"));
  const top = (s: string) => find(s)[0]?.b;
  assertEquals(["как играть", "что делать", "я умер", "крит", "что такое второй ход", "баланс", "где взять кристаллы"].map(top),
    ["❓ Помощь", "🧭 Что дальше", "🧪 Выпить зелье", "📊 Характеристики", "📊 Характеристики", "👛 Кошелёк", "🧭 Сегодня"]);
  assertEquals(["Виверна Пеплокрылая", "Око Бездны", "Ледяной великан", "Королева Инея", "Щупальце кракена"].map((n) => byName(n, "повержен")),
    ["повержена", "повержено", "повержен", "повержена", "повержено"]);
  const t = await makeBot({ seed: 7 });
  await newbie(t, A, (q) => { q.data.energy = 3; q.gems = 0; q.data.enTs = t.now(); });
  await t.msg(A, "энергия");
  assertMatch(t.vk.last().message, /Полная через[\s\S]*Пополнить даром[\s\S]*загадку дня/);
  await t.msg(A, "что дальше");
  assertMatch(last(t).message, /Что дальше/);
  for (const a of ["rf", "hn", "bd", "bdL", "heroF", "tal", "story"]) {
    await t.press(A, { a });
    assertEquals(last(t).message.includes("—"), false, a);
    assert(offers(t).some((x) => x.a === "home"), `${a}: есть «Главная»`);
  }
});

Deno.test("номер хода: двойное нажатие тратит один ход, кнопки без номера работают, чужой номер только показывает бой", async () => {
  const t = await makeBot({ seed: 8 });
  await t.press(A, { a: "cls", c: "warrior" });
  const p0 = (await t.store.getPlayer(A))!;
  p0.data.kbv = KB_VER;
  p0.data.energy = 100;
  await t.store.savePlayer(p0);
  await t.press(A, { a: "go", l: 1 });
  const hero0 = async () => (await t.store.getPlayer(A))!;
  const strong = await hero0(); // враг должен пережить несколько ходов
  strong.data.battle!.mob.hp = strong.data.battle!.mob.maxHp = 5000;
  strong.data.hp = 100;
  await t.store.savePlayer(strong);
  await t.press(A, { a: "map" });
  const hit = () => offers(t).find((x) => x.a === "act" && x.x === "hit")!;
  const b1 = hit();
  assert(Number.isInteger(b1.n));
  const turn = async () => (await hero0()).data.battle!.turn, t0 = await turn();
  // два нажатия разом
  await Promise.all([t.press(A, b1), t.press(A, b1)]);
  assertEquals(await turn(), t0 + 1);
  // и следом: ход не сделан, экран свежий, новая кнопка бьёт
  const hp = (await hero0()).data.battle!.mob.hp, version = (await hero0()).version;
  t.vk.reset();
  await t.press(A, b1);
  assertEquals([(await hero0()).data.battle!.mob.hp, (await hero0()).version], [hp, version]);
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data.text), /уже сделан/);
  assertMatch(t.vk.sent().at(-1)!, new RegExp(`Ход ${t0 + 1}`));
  await t.press(A, hit());
  assertEquals(await turn(), t0 + 2);
  // кнопка из старого сообщения: номера нет
  await t.press(A, { a: "act", x: "hit" });
  assertEquals(await turn(), t0 + 3);
  // мусор вместо номера ход не тратит
  await t.press(A, { a: "act", x: "hit", n: "ы" });
  assertEquals(await turn(), t0 + 3);
  // новый враг: номер первого хода прошлого боя к нему не подходит
  const q = await hero0();
  q.data.battle!.turn = 1;
  q.data.battle!.mob.maxHp = 77;
  await t.store.savePlayer(q);
  await t.press(A, b1);
  assertEquals(await turn(), 1);
  // бой кончился: говорим прямо
  const z = await hero0();
  z.data.battle = null;
  await t.store.savePlayer(z);
  t.vk.reset();
  await t.press(A, b1);
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data.text), /Бой уже закончен/);
  await t.db.close();
});

Deno.test("решённый бой заканчивается без лишнего нажатия: враг ответил и упал; боссы, автобой и башня как раньше", () => {
  const near = (cls = "warrior", level = 20, land = 4) => {
    const p = hero(level, cls);
    const b = startBattle(p, land, seeded(1), false, true), s = stats(p);
    delete b.rf;
    b.mob.elite = false;
    Object.assign(b, { cd: 9, cx: [9, 9] });
    // сейчас враг выстоит, а от следующего, даже самого слабого удара упадёт
    b.mob.maxHp = 1e6;
    const min = mixDamage(s, b.mob, () => 0), now = mixDamage(s, b.mob, mid);
    b.mob.hp = now + min;
    return { p, b, min };
  };
  for (const cls of Object.keys(CLASSES)) {
    const { p } = near(cls), hp = p.data.hp, r = battleTurn(p, "hit", mid);
    assertEquals([r.end, p.data.battle, p.data.wins], ["win", null, 1], cls);
    assert(p.data.hp < hp, "ответ врага никуда не делся");
    assert(r.rewards!.gold > 0 && r.rewards!.xp > 0);
  }
  // чуть крепче - исход ещё не решён
  const more = near();
  more.b.mob.hp += 2;
  assertEquals(battleTurn(more.p, "hit", mid).end, undefined);
  // босс, автобой, защита и смертельный ответ
  const boss = near();
  boss.b.mob.boss = true;
  assertEquals(battleTurn(boss.p, "hit", mid).end, undefined);
  assertEquals(battleTurn(near().p, "hit", mid, 0, 1).end, undefined);
  const shut = near();
  shut.b.mob.hp = shut.min;
  assertEquals(battleTurn(shut.p, "guard", mid).end, undefined);
  const weak = near();
  weak.p.data.hp = 1;
  assertEquals(battleTurn(weak.p, "hit", mid).end, "lose", "упавший герой не добивает");
  // раненый некромант с готовой жатвой сам решает, чем закончить: последний ход его лечит
  const drain = near("necro");
  drain.b.cd = 1;
  drain.p.data.hp = Math.round(drain.p.data.hp * 0.6);
  assertEquals(battleTurn(drain.p, "hit", mid).end, undefined);
});
