// Автобой: порция боёв на движке, запуск через бота, расписание, лимиты, остановка, несовместимость с ручным боем.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { afterAction, questProgress, snapshot } from "../supabase/functions/eltar/progress.ts";
import { autoShare, longBonus, pace } from "../supabase/functions/eltar/auto.ts";
import { BALANCE } from "../supabase/functions/eltar/content.ts";
import { autoFights, autoTired, autoBattle, battleTurn, newPlayerData, Player, startBattle, stats } from "../supabase/functions/eltar/engine.ts";

const MIN = 60_000;
const BLADE = { id: 900, slot: "weapon", tier: 1, ilvl: 1, rarity: 0, name: "Клинок", atk: 100000, def: 0, hp: 0, crit: 0, up: 0 };

function hero(strong = true): Player {
  const p = { id: 1, name: "Т", cls: "warrior", level: 20, xp: 0, gold: 1000, gems: 0, pvp: 0, version: 1, data: newPlayerData(0) } as unknown as Player;
  p.data.hp = stats(p).maxHp;
  if (strong) p.data.eq.weapon = { ...BLADE } as any;
  return p;
}
const opt = (x = {}) => ({ locId: 1, potionThresholdPct: 40, maxBattles: 5, ...x });

/** Герой посильнее, чтобы бои были предсказуемы. */
async function strong(t: Awaited<ReturnType<typeof makeBot>>, u: number, data: Record<string, unknown> = {}) {
  await t.press(u, { a: "cls", c: "warrior" });
  const p = (await t.store.getPlayer(u))!;
  p.data.eq.weapon = { ...BLADE } as any;
  Object.assign(p.data, data);
  await t.store.savePlayer(p);
}
const view = (t: any) => t.vk.last("messages.edit");
/** Дождаться конца похода: бои идут по одному в минуту. */
async function wait(t: Awaited<ReturnType<typeof makeBot>>, min: number) {
  for (let i = 0; i < min; i++) { t.advance(MIN); await t.bot.autoBattleSweep(); }
}
const acts = (m: any) => kbPayloads(m).map((x) => x.a);

Deno.test("порция: ровно заданное число боёв, энергия тратится, вещей и кристаллов нет", () => {
  const p = hero();
  const inv = p.data.inv.length;
  const r = autoBattle(p, opt({ maxBattles: 7 }), seeded(3));
  assertEquals([r.fights, r.wins, r.wait, r.halt], [7, 7, null, null]);
  assertEquals(p.data.energy, BALANCE.energyMax - 7);
  assertEquals(p.data.inv.length, inv);
  assertEquals(p.gems, 0);
  assertEquals(p.gold, 1000 + r.gold + r.trophyGold);
  assert(!p.data.battle);
});

Deno.test("порция: награда за тот же бой - две трети от ручного", () => {
  const p = hero(), q = hero();
  startBattle(p, 1, () => 0.5);
  startBattle(q, 1, () => 0.5);
  p.data.battle!.mob.pw = q.data.battle!.mob.pw = 1; // без надбавки за усиленного врага: у неё в автобое свой предел
  const full = battleTurn(q, "skill", () => 0.5).rewards!;
  const got = autoBattle(p, opt({ maxBattles: 1 }), () => 0.5);
  assert(Math.abs(got.xp - full.xp * 2 / 3) <= 1, `${got.xp} против ${full.xp}`);
  assert(Math.abs(got.gold - full.gold * 2 / 3) <= 1);
});

Deno.test("порция: кончилась энергия - ждёт, без зелий и здоровья - отдыхает, порог 0 не тратит зелья", () => {
  const p = hero();
  p.data.energy = 2;
  const r = autoBattle(p, opt(), seeded(3));
  assertEquals([r.fights, r.wait], [2, "energy"]);

  const q = hero();
  q.data.hp = 1;
  q.data.potions = { small: 0, big: 0 };
  assertEquals(autoBattle(q, opt(), seeded(3)).wait, "hp");
  q.data.potions = { small: 9, big: 0 };
  assertEquals(autoBattle(q, opt({ potionThresholdPct: 0 }), seeded(3)).wait, "hp");
  assertEquals(q.data.potions.small, 9);
  const h = autoBattle(q, opt({ maxBattles: 1 }), seeded(3));
  assertEquals(h.fights, 1);
  assert(h.potionsUsed >= 1 && q.data.potions.small === 9 - h.potionsUsed);
});

Deno.test("порция: серия поражений останавливает, а не разоряет", () => {
  const p = hero(false);
  p.data.potions = { small: 500, big: 0 };
  p.data.eq = {};
  p.level = 20;
  // безнадёжный враг: каждый бой проигран
  let losses = 0, streak = 0, halt: string | null = null;
  for (let i = 0; i < 10 && !halt; i++) {
    if (!p.data.battle) { p.data.hp = stats(p).maxHp; p.data.energy = 1; startBattle(p, 1, seeded(i)); }
    p.data.battle!.mob.atk = 1e6;
    p.data.battle!.mob.hp = p.data.battle!.mob.maxHp = 1e9;
    p.data.energy = 0;
    const r = autoBattle(p, opt({ streak }), () => 0.99);
    losses += r.losses;
    streak = r.streak;
    halt = r.halt;
  }
  assertEquals(losses, 3);
  assertMatch(halt!, /подряд/);
});

Deno.test("через бота: карта → земля → запуск; первый шаг сразу, итог один раз", async () => {
  const t = await makeBot();
  const U = 3001;
  await strong(t, U);
  await t.press(U, { a: "map" });
  assert(!acts(view(t)).includes("ab"), "новичку автобой пока не показываем");
  await t.db.query("update eltar.players set level = 4 where id = $1", [U]);
  await t.press(U, { a: "map" });
  assert(acts(view(t)).includes("ab"));
  await t.press(U, { a: "ab" });
  assert(acts(view(t)).includes("abloc"));
  await t.press(U, { a: "abloc", l: 1 });
  const m = view(t);
  assertMatch(m.message, /Запусков на сегодня: 10 из 10/);
  assertEquals(acts(m).filter((a) => a === "abgo").length, 7);
  await t.press(U, { a: "abgo", l: 1, n: 10 });
  assertMatch(view(t).message, /Автобой идёт\n[\s\S]*Сражается, следующий бой[\s\S]*Последний враг: [\s\S]*победа[\s\S]*Бои: 1 из 10/);
  await wait(t, 8);
  assertMatch(JSON.stringify((await t.store.autoBattleGet(U))?.stats), /"fights":9\b/);
  await wait(t, 1);
  assertMatch(t.vk.last().message, /Автобой завершён[\s\S]*Все бои проведены[\s\S]*Бои: 10\n/);
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.ab?.run, undefined);
  t.vk.reset();
  await t.bot.autoBattleSweep();
  assertEquals(t.vk.sent(), []);
  await t.press(U, { a: "abloc", l: 1 });
  assertMatch(view(t).message, /Запусков на сегодня: 9 из 10/);
  await t.db.close();
});

Deno.test("через бота: энергия кончилась - ждёт и продолжает, итог приходит сообщением", async () => {
  const t = await makeBot();
  const U = 3002;
  await strong(t, U, { energy: 3, enTs: t.now() });
  await t.press(U, { a: "abgo", l: 1, n: 5 });
  await wait(t, 4);
  t.vk.reset();
  assertEquals((await t.store.autoBattleGet(U))?.stats.fights, 4, "три своих и одна набежала за 4 минуты");
  await t.press(U, { a: "ab" });
  assertMatch(view(t).message, /Ждёт энергию|Сражается/);
  await wait(t, 1);
  await t.press(U, { a: "ab" });
  assertMatch(view(t).message, /Ждёт энергию[\s\S]*Бои: 4 из 5/);
  t.vk.reset();
  t.advance(MIN);
  assertMatch(await t.bot.autoBattleSweep(), /шагов 0/); // раньше энергии не дёргаем
  await wait(t, 5);
  const sent = t.vk.calls.filter((c) => c.method === "messages.send");
  assertEquals(sent.length, 1);
  assertMatch(sent[0].params.message, /Автобой завершён[\s\S]*Бои: 5\n/);
  assertEquals(kbPayloads(sent[0].params).find((x) => x.a === "abgo")?.n, 5);
  await t.db.close();
});

Deno.test("через бота: режим времени заканчивается по времени", async () => {
  const t = await makeBot();
  const U = 3003;
  await strong(t, U);
  await t.press(U, { a: "abgo", l: 1, t: 30 });
  assertMatch(view(t).message, /Осталось: 30 мин \(до \S+ 15:30 МСК\)/);
  t.vk.reset();
  t.advance(31 * MIN);
  await t.bot.autoBattleSweep();
  assertMatch(t.vk.last().message, /Время вышло[\s\S]*Длился: 31 мин/);
  await t.db.close();
});

Deno.test("через бота: пока идёт автобой, ручной бой закрыт; после «Стоп» открыт", async () => {
  const t = await makeBot();
  const U = 3004;
  await strong(t, U, { energy: 1, enTs: t.now() });
  await t.press(U, { a: "abgo", l: 1, t: 60 });
  for (const x of [{ a: "go", l: 1 }, { a: "act", x: "hit" }, { a: "trS" }]) {
    await t.press(U, x);
    assertMatch(view(t).message, /Автобой идёт/);
  }
  await t.press(U, { a: "abgo", l: 1, n: 10 }); // второй запуск не тратит лимит
  assertEquals(await t.store.autoBattleUsed(U, t.now()), 1);
  await t.press(U, { a: "abstop" });
  assertMatch(view(t).message, /Остановлен вами/);
  t.advance(20 * MIN);
  await t.press(U, { a: "go", l: 1 });
  assertMatch(view(t).message, /Ход 1/);
  assert(acts(view(t)).includes("ab"));
  // начатый бой автобой доводит сам
  await t.press(U, { a: "abgo", l: 1, n: 1 });
  assertMatch(view(t).message, /Бои: 1\n/);
  await t.db.close();
});

Deno.test("через бота: 10 запусков в сутки, у владельца без лимитов - сколько угодно", async () => {
  const t = await makeBot();
  const U = 3005, V = 3006;
  await strong(t, U);
  await strong(t, V, { nl: true });
  for (let i = 0; i < 12; i++) {
    await t.press(U, { a: "abgo", l: 1, n: 1 });
    await t.press(V, { a: "abgo", l: 1, n: 1 });
  }
  assertEquals(await t.store.autoBattleUsed(U, t.now()), 10);
  assertEquals(await t.store.autoBattleUsed(V, t.now()), 0);
  const won = async (u: number) => (await t.store.getPlayer(u))!.data.wins;
  assertEquals(await won(U), 10);
  assertEquals(await won(V), 12);
  await t.press(U, { a: "abloc", l: 1 });
  assert(!acts(view(t)).includes("abgo"));
  t.advance(24 * 60 * MIN);
  await t.press(U, { a: "abloc", l: 1 });
  assertMatch(view(t).message, /10 из 10/);
  await t.db.close();
});

Deno.test("через бота: своё число, обычные команды при этом не ломаются", async () => {
  const t = await makeBot();
  const U = 3007;
  await strong(t, U);
  await t.press(U, { a: "abask", l: 1 });
  await t.msg(U, "герой");
  assertMatch(t.vk.last().message, /Здоровье/);
  await t.msg(U, "500");
  assertMatch(t.vk.last().message, /от 1 до 300/);
  await t.msg(U, "7");
  assertMatch(t.vk.last().message, /Бои: 1 из 7/);
  await wait(t, 6);
  assertMatch(t.vk.last().message, /Бои: 7\n/);
  await t.press(U, { a: "abask", l: 1 });
  await t.press(U, { a: "abloc", l: 1 });
  t.vk.reset();
  await t.msg(U, "7"); // вернулись назад: число больше ничего не запускает
  assert(!t.vk.sent().some((x: string) => /Автобой/.test(x)));
  await t.db.close();
});

Deno.test("через бота: зелья, старые кнопки, босс и слово «автобой»", async () => {
  const t = await makeBot();
  const U = 3008;
  await strong(t, U);
  await t.press(U, { a: "abset", l: 1 });
  await t.press(U, { a: "abp", v: 0, l: 1 });
  assertMatch(view(t).message, /не пить/);
  await t.press(U, { a: "abmode", m: "count" });
  assertMatch(view(t).message, /Где сражаться/);
  await t.msg(U, "автобой");
  assertMatch(t.vk.last().message, /Где сражаться/);
  const p = (await t.store.getPlayer(U))!;
  startBattle(p, 1, seeded(1));
  p.data.battle!.mob.boss = true;
  await t.store.savePlayer(p);
  await t.press(U, { a: "map" });
  assert(!acts(view(t)).includes("ab"));
  await t.press(U, { a: "abgo", l: 1, n: 5 });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /Босса бьют своими руками/);
  assertEquals(await t.store.autoBattleUsed(U, t.now()), 0);
  await t.db.close();
});

Deno.test("награды: находки есть, победы не идут в сезон, гильдию и достижения", () => {
  const p = hero();
  p.data.energy = 2000;
  const before = { h: p.data.mats.herb, o: p.data.mats.ore, k: p.data.kills, d: p.data.deaths, pot: p.data.potions.small };
  const s = snapshot(p);
  const r = autoBattle(p, opt({ maxBattles: 1000, maxTurns: 1e6, potionThresholdPct: 0 }), seeded(5));
  assertEquals(r.fights, 1000);
  assertEquals([p.data.mats.herb - before.h, p.data.mats.ore - before.o, p.data.potions.small - before.pot], [r.herb, r.ore, r.potions]);
  assert(Math.abs(r.herb + r.ore - 250) < 50 && Math.abs(r.potions - 30) < 20 && Math.abs(r.trophies - 300) < 50, JSON.stringify(r));
  assertEquals([p.data.kills, p.data.deaths, p.data.wins], [before.k, before.d, 1000]);
  const a = afterAction(p, s, Date.UTC(2026, 11, 22));
  assertEquals(a.pts, 0);
  assert(!a.ach.some((x) => /^k\d/.test(x.id)));
});

Deno.test("через бота: ручная победа над боссом земли поднимает награду автобоя до полуночи", async () => {
  const t = await makeBot();
  const U = 3012;
  await strong(t, U);
  await t.press(U, { a: "abloc", l: 1 });
  assertMatch(view(t).message, /2\/3 золота и опыта[\s\S]*победите босса земли сами/);
  const boss = async () => {
    const p = (await t.store.getPlayer(U))!;
    startBattle(p, 1, seeded(1));
    p.data.battle!.mob.boss = true;
    p.data.battle!.mob.hp = 1;
    await t.store.savePlayer(p);
    await t.press(U, { a: "act", x: "hit" });
    return view(t).message as string;
  };
  assertMatch(await boss(), /Бонус автобоя: до полуночи 80%/);
  assert(!/Бонус автобоя/.test(await boss())); // второй раз за день не повторяем
  await t.press(U, { a: "abloc", l: 1 });
  assertMatch(view(t).message, /80% золота и опыта/);
  const p = (await t.store.getPlayer(U))!;
  p.data.energy = 2;
  p.data.enTs = t.now();
  await t.store.savePlayer(p);
  await t.press(U, { a: "abgo", l: 1, n: 5 });
  assertMatch(view(t).message, /Бонус за босса: 80%/);
  t.advance(13 * 60 * MIN); // после полуночи по Москве
  await t.press(U, { a: "ab" });
  assert(!/Бонус за босса/.test(view(t).message));
  await t.db.close();
});

Deno.test("порция: доля награды 80% вместо 2/3", () => {
  const got = (reward?: number) => {
    const p = hero();
    startBattle(p, 1, () => 0.5);
    return autoBattle(p, opt({ maxBattles: 1, reward }), () => 0.5);
  };
  const a = got(), b = got(0.8);
  assert(Math.abs(b.xp / a.xp - 1.2) < 0.03 && Math.abs(b.gold / a.gold - 1.2) < 0.05, `${a.xp} ${b.xp}`);
});

Deno.test("награды: задание дня на победы идёт вполовину", () => {
  const p = hero();
  p.data.q = { day: "2026-12-22", list: [{ id: "kill2", need: 20, base: p.data.kills, ab: 0 }] } as any;
  autoBattle(p, opt({ maxBattles: 11 }), seeded(3));
  assertEquals(questProgress(p, p.data.q!.list[0]), 5);
});

Deno.test("через бота: сундук похода за 25 боёв без поражений, два в день, один раз за запуск", async () => {
  const t = await makeBot();
  const U = 3010, V = 3011;
  await strong(t, U);
  await strong(t, V, { nl: true });
  const refill = async () => {
    const p = (await t.store.getPlayer(U))!;
    p.data.energy = 30;
    await t.store.savePlayer(p);
    const v = (await t.store.getPlayer(V))!;
    delete v.data.ab?.en;
    await t.store.savePlayer(v);
  };
  // долгий поход по минутам проверен выше: здесь считаем сундуки, поэтому 24 боя уже позади
  const go = async (u: number, n: number) => {
    await t.press(u, { a: "abgo", l: 1, n });
    await t.db.query("update eltar.auto_battle_runs set stats = jsonb_set(stats, '{fights}', to_jsonb($2::int)) where player_id = $1", [u, n - 1]);
    t.advance(MIN);
    t.vk.reset();
    await t.bot.autoBattleSweep();
    return t.vk.last().message as string;
  };
  const got: boolean[] = [], own: boolean[] = [];
  for (let i = 0; i < 3; i++) {
    await refill();
    const was = (await t.store.getPlayer(U))!.data.mats.herb;
    got.push(/Сундук похода/.test(await go(U, 25)));
    if (got[i]) assert((await t.store.getPlayer(U))!.data.mats.herb >= was + 4);
    own.push(/Сундук похода/.test(await go(V, 25)));
  }
  assertEquals(got, [true, true, false]);
  assertEquals(own, [true, true, false], "и герою без ограничений");
  await refill();
  assert(!/Сундук/.test(await go(U, 24)));
  await t.db.close();
});

Deno.test("экономика: без ограничений бои не идут без пауз, усталость и надбавка за врага ограничены", () => {
  const now = Date.UTC(2026, 11, 22), day = "2026-12-22", p = hero();
  p.data.nl = true;
  const go = (at: number, d = day) => autoBattle(p, opt({ maxBattles: 1e6, maxTurns: 1e6, now: at, day: d }), seeded(3));
  const a = go(now);
  assertEquals([a.fights, a.wait, p.data.energy], [BALANCE.energyMax, "energy", BALANCE.energyMax], "ручная энергия цела");
  assertEquals(go(now + 60_000).fights, 0);
  assertEquals(go(now + 40 * 60_000).fights, 10, "+1 каждые 4 минуты, как у всех");
  assertEquals(autoFights(p, day), 40);
  assertEquals([0, 149, 150, 299, 300].map(autoTired), [1, 1, 0.5, 0.5, 0.25]);
  // тот же бой после 150 автобоёв приносит половину, на следующий день снова полностью
  const one = (n: number, d: string) => {
    const q = hero();
    q.data.ab = { f: { d: day, n } };
    return autoBattle(q, opt({ maxBattles: 1, now, day: d }), () => 0.5).xp;
  };
  assert(Math.abs(one(150, day) - one(0, day) / 2) <= 1);
  assertEquals(one(150, "2026-12-23"), one(0, day));
  // усиленный враг: руками надбавка полная, в автобое не выше предела
  const x = (pw: number, auto: boolean) => {
    const q = hero();
    startBattle(q, 1, () => 0.5);
    q.data.battle!.mob.pw = pw;
    q.data.battle!.mob.hp = 1;
    return auto ? autoBattle(q, opt({ maxBattles: 1 }), () => 0.5).xp : battleTurn(q, "hit", () => 0.5).rewards!.xp;
  };
  assert(x(6, false) > x(1, false) * 4.9);
  assert(Math.abs(x(6, true) / x(1, true) - BALANCE.autoScaleMax) < 0.05);
});

Deno.test("через бота: на выбранное время силы растягиваются, а не сгорают в первую минуту", async () => {
  const t = await makeBot();
  const U = 3020;
  await strong(t, U);
  await t.press(U, { a: "abgo", l: 1, t: 60 });
  const n = async () => (await t.store.autoBattleGet(U))!.stats.fights as number;
  assertEquals(await n(), 1);
  await wait(t, 14);
  const q = await n();
  assert(q >= 9 && q <= 14, `за четверть часа ${q}`);
  await wait(t, 20);
  await t.press(U, { a: "ab" });
  assertMatch(view(t).message, /Надбавка за время: \+10%/);
  await wait(t, 25);
  const all = await n();
  assert(all >= 40 && all <= 46, `за час ${all}: 30 своих и 15 набежавших`);
  assert(all - q >= 28, "бои идут до самого конца");
  await wait(t, 2);
  assertMatch(t.vk.last().message, /Время вышло[\s\S]*Надбавка за время дошла до \+20%/);
  await t.db.close();
});

Deno.test("надбавка за время растёт, но ручной бой всегда выгоднее", () => {
  assertEquals([0, 29, 30, 60, 119, 120, 180].map(longBonus), [0, 0, 0.1, 0.2, 0.2, 0.3, 0.3]);
  for (const boss of [true, false]) for (const m of [0, 30, 60, 120, 1440]) assert(autoShare(boss, m) <= 0.95);
  assertEquals(autoShare(false, 0), BALANCE.autoReward);
  assertEquals(autoShare(true, 180), 0.95);
  assertEquals(pace(30, 30), 1);
  assertEquals(pace(180, 30), 180 / 75);
});
