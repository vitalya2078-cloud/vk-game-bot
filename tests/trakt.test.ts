// Тракт: караваны, осада, лиги, ремесло. Альбом, легенда, путь месяца. Забег в беседе.
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { ClassId, CLASSES, KINDS, NAMED_SETS, SLOTS } from "../supabase/functions/eltar/content.ts";
import { forge, forgeCost, GameError, itemScore, itemStats, makeItem, mods, named, newPlayerData, Player, sellItem, stats, tierForLevel } from "../supabase/functions/eltar/engine.ts";
import { CR, raceBet, raceJoin, racePay, raceRun, RaceState } from "../supabase/functions/eltar/chatrace.ts";
import { colClaim, colSync, LEGENDS, lwNeed, lwNext, lwReady, lwStart, lwWake, pageState, WAY, wayClaim, wayPoints, waySync, wayStep } from "../supabase/functions/eltar/saga.ts";
import { arenaLeague, CV, goodUse, lgAdd, lgClaim, lgSync, pfPick, pfWork, routeGold, ROUTES, SG, sgHit, sgOpen, sgSpot, sgWait } from "../supabase/functions/eltar/trakt.ts";
import { questReward } from "../supabase/functions/eltar/progress.ts";

const H = 3_600_000, DAY = 24 * H, T0 = Date.UTC(2026, 11, 23, 9); // среда
const CHAT = 2_000_000_001, A = 901, B = 902, C = 903;
type T = Awaited<ReturnType<typeof makeBot>>;
const hero = (level = 40, cls: ClassId = "warrior"): Player => ({ id: 7, name: "Тест", cls, level, xp: 0, gold: 1e7, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(T0) });
const last = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
const get = async (t: T, u: number) => (await t.store.getPlayer(u))!;
async function make(t: T, u: number, level = 40, horse = true) {
  const d = newPlayerData(t.now());
  if (horse) d.hr = { b: "war", n: 10, t: t.now(), fd: t.now() + 9 * DAY };
  d.kbv = KB_VER;
  await t.store.createPlayer(u, `Герой${u}`, "warrior", 100_000, d);
  await t.db.query("update eltar.players set level = $2 where id = $1", [u, level]);
}

Deno.test("караван: выручка приходит сама, охране платят, налёт забирает долю хозяина, лишнего золота нет", async () => {
  const t = await makeBot({ start: T0 });
  for (const u of [A, B, C]) await make(t, u);
  const g = routeGold(40, ROUTES[1]);
  await t.press(A, { a: "cvS", r: 1 });
  assertMatch(last(t).message, /Дойдёт через/);
  assertEquals((await get(t, A)).gold, 100_000 - g.cost);
  await t.press(A, { a: "cvS", r: 1 });
  assertEquals((await get(t, A)).gold, 100_000 - g.cost, "второй караван за день не уйдёт");
  assertEquals((await get(t, A)).data.hr!.n, 10 - CV.rides);
  await t.db.query("update eltar.caravans set fate = 1");
  const id = (await t.store.cvMine(A))!.id;
  await t.press(B, { a: "cvL" });
  assert(kbPayloads(last(t)).some((p) => p.a === "cvV" && p.i === id));
  await t.press(B, { a: "cvG", i: id });
  await t.press(B, { a: "cvR", i: id });
  assertEquals((await get(t, B)).data.cv, { d: "2026-12-23", n: 0, r: 0, g: 1 }, "свой охраняемый не грабят, попытка вернулась");
  // налётчик заведомо сильнее
  await t.db.query("update eltar.players set data = jsonb_set(data, '{eq}', $2::jsonb) where id = $1", [C, JSON.stringify({ weapon: { ...makeItem(hero(40), () => 0.9, "weapon", 40, 4, 6, "sword"), up: 15 } })]);
  await t.press(C, { a: "cvR", i: id });
  const loot = Math.min(questReward(40).gold * 2, Math.floor(g.value * CV.part));
  assertEquals((await get(t, C)).gold, 100_000 + loot);
  await t.press(C, { a: "cvR", i: id });
  assertEquals((await get(t, C)).gold, 100_000 + loot, "дважды один караван не грабят");
  t.advance(3 * H + 1000);
  t.vk.reset();
  assertMatch(await t.bot.tick(), /караваны: дошло 1/);
  await t.bot.tick();
  assertEquals((await get(t, A)).gold, 100_000 - g.cost + g.value - loot);
  assertEquals((await get(t, B)).gold, 100_000 + g.pay);
  assertMatch(t.vk.sent().join("\n"), /Караван дошёл/);
  // деньги на товар кончились - выезды и попытка целы
  await t.db.query("update eltar.players set gold = 0, data = data - 'cv' where id = $1", [A]);
  await t.press(A, { a: "cvS", r: 0 });
  assertEquals((await get(t, A)).data.cv, undefined);
  await t.db.close();
});

Deno.test("караван: разбойники грабят без охраны, охрана снижает шанс", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await t.press(A, { a: "cvS", r: 2 });
  await t.db.query("update eltar.caravans set fate = 0.3");
  const gold = (await get(t, A)).gold, v = routeGold(40, ROUTES[2]).value;
  t.advance(7 * H);
  await t.bot.tick();
  assertEquals((await get(t, A)).gold, gold + v - Math.floor(v * CV.loss));
  // дальняя дорога в среднем выгоднее, но и риск выше: прибыль растёт с часами, а не взрывается
  const net = ROUTES.map((r) => r.value * (1 - r.risk * CV.loss) - r.cost);
  assert(net[0] > 0 && net[1] > net[0] && net[2] > net[1] && net[2] < 2.5, String(net));
  await t.db.close();
});

Deno.test("осада: дни, подсказка честная, очки мягко зависят от уровня", () => {
  const sat = T0 + 3 * DAY;
  assert(!sgOpen(T0) && sgOpen(sat) && sgOpen(sat + DAY) && !sgOpen(sat + 2 * DAY));
  assertEquals(sgWait(T0), Date.UTC(2026, 11, 25, 21) - T0);
  const lo = hero(10), hi = hero(200);
  lo.guild_id = hi.guild_id = 1;
  assertThrows(() => sgHit(lo, 0, false, T0, seeded(1)), GameError, "суббот");
  const mid = () => 0.5;
  const strike = (p: Player) => { p.data.sge = undefined; p.data.energy = 99; const s = sgSpot(p, sat); assert(s.weak !== s.hard); return [sgHit(p, s.weak, false, sat, mid).pts, (p.data.sge = undefined, sgHit(p, s.hard, false, sat, mid).pts)]; };
  const a = strike(lo), b = strike(hi);
  assert(a[0] > a[1] * 2 && b[0] / a[0] < 3.2, `${a} ${b}`);
  for (let i = 0; i < SG.perDay - 1; i++) sgHit(lo, 0, false, sat, mid);
  assertThrows(() => sgHit(lo, 0, false, sat, mid), GameError, "силы кончились");
});

Deno.test("осада: гильдия берёт замок, награда один раз, дань хозяевам раз в день, замок держится без боя", async () => {
  const t = await makeBot({ start: T0 + 3 * DAY });
  await make(t, A);
  await make(t, B);
  await t.store.guildCreate(A, "Львы", 0, 1);
  await t.store.guildCreate(B, "Совы", 0, 1);
  await t.press(A, { a: "sg" });
  assertMatch(last(t).message, /Дозорный шепчет/);
  for (let i = 0; i < 3; i++) await t.press(A, { a: "sgH", s: 0, n: i });
  await t.press(A, { a: "sgH", s: 0, n: 0 });
  assertEquals((await get(t, A)).data.sge!.n, 3, "старая кнопка удар не тратит");
  await t.press(B, { a: "sgH", s: 0, n: 0 });
  const e = (await get(t, A)).data.energy;
  t.advance(2 * DAY);
  await t.bot.tick();
  await t.bot.tick();
  const g = (await t.store.guildInfo((await get(t, A)).guild_id!))!;
  assertEquals(g.treasury, SG.gold);
  assertMatch(t.vk.sent().join("\n"), /Замок наш!/);
  assert(e < 100);
  const gold = (await get(t, A)).gold;
  await t.press(A, { a: "sgT" });
  await t.press(A, { a: "sgT" });
  await t.press(B, { a: "sgT" });
  assertEquals([(await get(t, A)).gold - gold, (await get(t, B)).gold], [questReward(40).gold, 100_000]);
  t.advance(7 * DAY);
  await t.bot.tick();
  assertEquals((await t.store.sgView(0, 0)).owner?.name, "Львы");
  assertEquals((await t.store.guildInfo(g.id))!.treasury, SG.gold, "без осады награды нет");
  await t.db.close();
});

Deno.test("лиги: вверх и вниз по очкам недели, награда раз, арена по рейтингу", () => {
  const p = hero(20);
  lgAdd(p, T0, "p", 9);
  lgSync(p, T0 + 7 * DAY);
  assertEquals([p.data.lg!.l, p.data.lg!.p, p.data.lg!.r!.race, p.data.lg!.r!.arena], [1, 0, 0, -1]);
  const gold = p.gold;
  assertEquals(lgClaim(p).length, 1);
  assertEquals(p.gold - gold, questReward(20).gold);
  assertThrows(() => lgClaim(p), GameError);
  lgSync(p, T0 + 14 * DAY);
  assertEquals([p.data.lg!.l, p.data.lg!.r], [0, undefined], "неделя без скачек: шаг вниз и без награды");
  lgAdd(p, T0 + 14 * DAY, "a", 10);
  p.data.ar = 1300;
  lgSync(p, T0 + 21 * DAY);
  lgSync(p, T0 + 28 * DAY);
  assertEquals(p.data.lg!.r!.arena, 2, "незабранная награда не пропадает");
  assertEquals([0, 1099, 1100, 1450, 9000].map(arenaLeague), [0, 0, 1, 3, 3]);
});

Deno.test("ремесло: норма общая при смене, товар работает, камень спасает от отката", () => {
  const p = hero(20);
  p.data.mats = { ore: 1000, herb: 1000 };
  pfPick(p, "wh");
  assertEquals(pfWork(p, T0).n, 2);
  pfPick(p, "br");
  pfWork(p, T0);
  assertThrows(() => pfWork(p, T0), GameError, "На сегодня");
  p.data.energy = 0;
  goodUse(p, "br", T0);
  assert(p.data.energy > 0);
  assertThrows(() => goodUse(p, "br", T0), GameError, "Сегодня уже было");
  p.data.eq.weapon = { ...makeItem(p, () => 0.5, "weapon", 20, 2, 1, "sword"), up: 8 };
  goodUse(p, "wh", T0);
  assertThrows(() => goodUse(p, "wh", T0), GameError, "наготове");
  assertEquals([forge(p, "weapon", () => 0.999).lost, p.data.eq.weapon.up, p.data.whet], [0, 8, undefined]);
  assert(forge(p, "weapon", () => 0.999).lost > 0, "камень только на один удар");
  goodUse(p, "wh", T0);
  const ch = forgeCost(p.data.eq.weapon).chance;
  assert(forge(p, "weapon", () => ch * 1.2).ok);
});

Deno.test("лавка мастеров: дешёвое первым, дороже показанного не спишет, товар и золото не множатся", async () => {
  const t = await makeBot({ start: T0 });
  for (const u of [A, B, C]) await make(t, u);
  await t.db.query("update eltar.players set data = data || '{\"gd\":{\"ot\":3},\"pf\":{\"k\":\"ot\",\"x\":0,\"d\":\"\",\"n\":0}}' where id in ($1, $2)", [A, B]);
  await t.press(A, { a: "rmL", k: "ot", n: 3, v: 500 });
  await t.press(A, { a: "rmL", k: "ot", n: 3, v: 500 });
  await t.press(B, { a: "rmL", k: "ot", n: 2, v: 400 });
  assertEquals((await get(t, A)).data.gd!.ot, 0);
  await t.press(C, { a: "rmB", k: "ot", v: 300 });
  assertEquals((await get(t, C)).gold, 100_000);
  await t.press(C, { a: "rmB", k: "ot", v: 400 });
  assertEquals([(await get(t, C)).gold, (await get(t, B)).gold, (await get(t, C)).data.gd!.ot, (await get(t, B)).data.pf!.x], [99_600, 100_380, 1, 1]);
  await t.press(C, { a: "rmU", k: "ot" });
  assertEquals((await get(t, C)).data.gd!.ot, 0);
  await t.press(A, { a: "rmX", i: (await t.store.gdList(A)).mine[0].id });
  assertEquals((await get(t, A)).data.gd!.ot, 3);
  await t.press(C, { a: "rmX", i: 2 });
  assertEquals((await t.store.gdList(B)).mine[0].qty, 1, "чужой товар не снять");
  await t.db.close();
});

Deno.test("альбом: проданная вещь остаётся, страница платит раз и даёт бонус", () => {
  const p = hero(30);
  for (const k of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
    p.data.inv = [makeItem(p, () => 0.5, KINDS[k].slot, 10, 1, 0, k)];
    colSync(p);
  }
  p.data.inv = [];
  for (const s of SLOTS) assertEquals(pageState(p.data, s).left, []);
  const hp = stats(p).maxHp;
  colClaim(p, "armor");
  assert(stats(p).maxHp > hp);
  assertThrows(() => colClaim(p, "armor"), GameError);
  assertThrows(() => colClaim(p, "sets"), GameError);
  for (const st of Object.keys(NAMED_SETS)) for (const s of ["weapon", "armor", "boots"] as const) {
    p.data.inv = [named(makeItem(p, () => 0.5, s, 20, 1, 2, "own"), st)];
    colSync(p);
  }
  assertEquals(colClaim(p, "sets").page.gems, 15);
});

Deno.test("легенда: пять глав, одно оружие, не продаётся, растёт и не слабеет", () => {
  for (const c of Object.keys(CLASSES) as ClassId[]) {
    const p = hero(30, c), rng = seeded(3);
    assert(CLASSES[c] && KINDS[LEGENDS[c].kind].slot === "weapon");
    lwStart(p);
    for (let i = 0; i < 5; i++) {
      assert(i === 4 || !lwReady(p), `${c} ${i}: рано`);
      const n = lwNeed(i, 30);
      if (n.k === "kills") p.data.kills += n.n;
      else if (n.k === "bosses") p.data.bosses += n.n;
      else if (n.k) p.data.c = { ...p.data.c, [n.k]: (p.data.c?.[n.k] ?? 0) + n.n };
      else p.data.mats = { ore: 500, herb: 500, stone: 10 };
      const it = lwNext(p, i, rng);
      assertEquals(!!it, i === 4);
    }
    const w = p.data.inv[0];
    assert(w.lw && w.rarity === 4 && w.name.includes(LEGENDS[c].name));
    assertThrows(() => sellItem(p, w.id), GameError);
    assertThrows(() => lwNext(p, 4, rng), GameError);
    assertThrows(() => lwWake(p), GameError);
    w.up = 7;
    const was = itemStats(w), ax = w.ax!.map((a) => a.k);
    p.level = 90;
    lwWake(p);
    assertEquals([w.ilvl, w.rarity, w.up, w.lw], [90, 5, 7, 1]);
    assert(ax.every((k) => w.ax!.some((a) => a.k === k)));
    for (const [k, v] of Object.entries(itemStats(w))) assert(v >= was[k as "atk"] || v < 0, `${c} ${k}`);
    // сильная, но не ломает игру: на уровне хорошей вещи той же редкости
    const same = Math.max(...Array.from({ length: 30 }, () => itemScore(makeItem(p, rng, "weapon", 90, tierForLevel(90), 5, LEGENDS[c].kind))));
    assert(itemScore({ ...w, up: 0 }) / same < 1.2, `${c}`);
  }
});

Deno.test("путь месяца: очки за дела и поручения, шаги платят раз, новый месяц начинает заново", () => {
  const p = hero(20);
  waySync(p, T0);
  const w = p.data.way!;
  assertEquals([w.t.length, new Set(w.t.map((t) => t.k)).size], [WAY.tasks, WAY.tasks]);
  p.data.sid = 2026 * 12 + 11;
  p.data.sp = WAY.per * 2 + 10;
  assertEquals(wayStep(p, T0), 2);
  assertEquals(wayClaim(p, T0).length, 2);
  assertThrows(() => wayClaim(p, T0), GameError);
  const x = w.t.find((t) => t.k !== "kills" && t.k !== "bosses")!;
  p.data.c = { [x.k]: x.b + x.n };
  waySync(p, T0);
  assertEquals(wayPoints(p, T0), WAY.per * 2 + 10 + WAY.task);
  p.data.sp = 5000;
  wayClaim(p, T0);
  assertEquals([p.data.xt, p.data.way!.g], [["w11"], WAY.steps]);
  waySync(p, T0 + 10 * DAY);
  assertEquals([p.data.way!.g, wayStep(p, T0 + 10 * DAY)], [0, 0], "старые очки в новый месяц не переходят");
});

Deno.test("забег: ставки сходятся с банком, манеры равны, резвость помогает, но не решает", () => {
  const s: RaceState = { by: 1, r: [], bets: [], day: "2026-12-23" };
  const h = (id: number, b?: string) => { const p = hero(20); p.id = id; if (b) p.data.hr = { b, n: 1, t: T0, fd: T0 + DAY }; return p; };
  [h(1), h(2), h(3)].forEach((p, i) => raceJoin(s, p, i));
  for (const i of [0, 0, 1]) raceBet(s, 10, i);
  raceBet(s, 11, 2);
  assertThrows(() => raceBet(s, 1, 0), GameError);
  assertThrows(() => raceJoin(s, h(10), 0), GameError);
  const paid = racePay(s, 0);
  assertEquals(paid, [{ u: 10, n: Math.floor(4 * CR.bet * 0.95), back: false }]);
  const all: RaceState = { ...s, bets: [{ u: 10, i: 0, n: 200 }] };
  assertEquals([racePay(all, 0)[0].back, racePay(all, 1)[0].n], [true, 200]);
  const wins = [0, 0, 0], rng = seeded(5);
  const N = 6000;
  for (let i = 0; i < N; i++) {
    const day = `2027-01-${String(1 + i % 28).padStart(2, "0")}`;
    wins[raceRun({ ...s, day }, rng).sort((a, b) => a.t[5] - b.t[5])[0].i]++;
  }
  for (const w of wins) assert(w / N > 0.25 && w / N < 0.42, String(wins));
  const f: RaceState = { by: 1, r: [], bets: [], day: s.day };
  raceJoin(f, h(1), 1);
  raceJoin(f, h(2, "wind"), 1);
  let fast = 0;
  for (let i = 0; i < 2000; i++) if (raceRun(f, rng).sort((a, b) => a.t[5] - b.t[5])[0].i === 1) fast++;
  assert(fast / 2000 > 0.6 && fast / 2000 < 0.93, String(fast));
});

Deno.test("забег в беседе: старт кнопкой и по времени, деньги сходятся, без ездоков ставки не пропадают", async () => {
  const t = await makeBot({ start: T0 });
  for (const u of [A, B, C]) await make(t, u, 10, false);
  await t.press(A, { a: "cgm", k: "race" }, CHAT);
  const id = kbPayloads(last(t)).find((p) => p.a === "rcx")!.i;
  const go = (u: number, x: string, n?: number) => t.press(u, { a: "rcx", i: id, x, ...(n === undefined ? {} : { n }) }, CHAT);
  await go(A, "j", 0);
  await go(C, "b", 0);
  assertEquals((await get(t, C)).gold, 100_000 - CR.bet);
  await go(C, "b", 4);
  assertEquals((await get(t, C)).gold, 100_000 - CR.bet, "за несуществующего ездока золото вернулось");
  await go(C, "s");
  await go(B, "j", 1);
  await go(A, "s");
  assertMatch(t.vk.sent().at(-1)!, /🥇[\s\S]*Ставки вернулись/);
  await go(B, "s");
  await go(C, "b", 0);
  const g = await Promise.all([A, B, C].map(async (u) => (await get(t, u)).gold));
  assertEquals(g[2], 100_000);
  assertEquals([g[0], g[1]].sort((a, b) => a - b), [100_000, 100_000 + Math.round(questReward(10).gold * CR.prize[0])]);
  // никто не пришёл: через десять минут карточка закрывается сама
  t.advance(H);
  await t.press(A, { a: "cgm", k: "race" }, CHAT);
  t.advance(11 * 60_000);
  await t.bot.tick();
  assertMatch(t.vk.sent().join("\n"), /Забег не собрался/);
  await t.db.close();
});

Deno.test("экраны тракта открываются у новичка и ветерана, без длинных тире, легенду не выставить на рынок", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 1, false);
  await make(t, B, 90);
  const w = { ...makeItem(hero(90), () => 0.5, "weapon", 90, 5, 5, "sword"), lw: 1 as const, id: 5 };
  await t.db.query("update eltar.players set data = data || $2::jsonb where id = $1", [B, JSON.stringify({ inv: [w], nextItemId: 6, lw: { s: 4, b: 0, done: 1 }, pf: { k: "wh", x: 3, d: "", n: 0 } })]);
  for (const u of [A, B]) for (const a of ["cv", "cvL", "sg", "lg", "rm", "rmP", "rmS", "lw", "col", "way"]) {
    t.vk.reset();
    t.advance(2000);
    await t.press(u, { a });
    const m = last(t).message as string;
    assert(m.length > 20 && m.length < 1500 && !/[—–]|undefined|NaN/.test(m), `${a}: ${m}`);
  }
  for (const s of [...SLOTS, "sets"]) await t.press(B, { a: "col", p: s });
  for (const p of [{ a: "sl", i: 5 }, { a: "slp", i: 5, m: 2 }, { a: "auS", i: 5 }, { a: "auY", i: 5 }, { a: "sell", i: 5, ok: 1 }]) await t.press(B, p);
  assertEquals((await get(t, B)).data.inv.length, 1);
  assertEquals([(await t.store.marketMine(B)).length, (await t.store.aucMine(B)).length], [0, 0]);
  assert(mods((await get(t, B))));
  await t.db.close();
});
