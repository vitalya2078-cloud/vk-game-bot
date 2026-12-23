// Мир: выбор недели, лабиринт, отряд, головы, письма, битва групп, вызов по ссылке, активность, возвращение. Питомец и летопись беседы.
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { FakeVk, kbPayloads, makeBot, seeded } from "./harness.ts";
import { battleTurn, counter, GameError, mods, newPlayerData, Player, potionPrice, startBattle, stats, WELCOME } from "../supabase/functions/eltar/engine.ts";
import { LOCATIONS } from "../supabase/functions/eltar/content.ts";
import { createApp } from "../supabase/functions/eltar/app.ts";
import { DARE, dareHit, dareNew, dareOver, dareSum, STANCES } from "../supabase/functions/eltar/dare.ts";
import { dilemmaOf, DILEMMAS, worldOutcome } from "../supabase/functions/eltar/worldvote.ts";
import { mazeGo, mazeMap, mazeOf, mazeStart, MZ, step, steps } from "../supabase/functions/eltar/maze.ts";
import { MERC_IDS, SQ, squadAct, squadMod, squadShield } from "../supabase/functions/eltar/squad.ts";
import { letterOf, LETTERS, mailClaim, mailReady, mailSync, mailTake, ML } from "../supabase/functions/eltar/letters.ts";
import { clubArg, CU, GA, weekLeft } from "../supabase/functions/eltar/mir.ts";
import { craving, CP, FOODS, petChance, petFeed, petLvl, petNew } from "../supabase/functions/eltar/chatpet.ts";
import { chronicle, raceFacts } from "../supabase/functions/eltar/chronicle.ts";
import { HD } from "../supabase/functions/eltar/heads.ts";
import { weekId } from "../supabase/functions/eltar/event.ts";
import { mskDay, questReward } from "../supabase/functions/eltar/progress.ts";
import { parseRef } from "../supabase/functions/eltar/sources.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";

const H = 3_600_000, DAY = 24 * H, T0 = Date.UTC(2026, 11, 23, 9); // среда
const CHAT = 2_000_000_001, A = 901, B = 902, C = 903, N = 950;
type T = Awaited<ReturnType<typeof makeBot>>;
const hero = (level = 40): Player => ({ id: 7, name: "Тест", cls: "warrior", level, xp: 0, gold: 1e7, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(T0) });
const last = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
const snack = (t: T) => JSON.stringify(t.vk.calls.filter((c) => c.method === "messages.sendMessageEventAnswer").at(-1)?.params ?? {});
const get = async (t: T, u: number) => (await t.store.getPlayer(u))!;
async function make(t: T, u: number, level = 40, extra: Record<string, unknown> = {}) {
  await t.store.createPlayer(u, `Герой${u}`, "warrior", 100_000, { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0, ...extra } as Player["data"]);
  await t.db.query("update eltar.players set level = $2 where id = $1", [u, level]);
}
const set = (t: T, u: number, path: string, v: unknown) => t.db.query("update eltar.players set data = jsonb_set(data, $2::text[], $3::jsonb) where id = $1", [u, path, JSON.stringify(v)]);

// ---------------- судьба мира ----------------

Deno.test("судьба мира: один голос, итог действует со следующей недели на всех и потом проходит", async () => {
  const t = await makeBot({ start: T0 }), w = weekId(T0);
  for (const u of [A, B, C]) await make(t, u);
  await t.press(A, { a: "wv" });
  assertEquals(kbPayloads(last(t)).filter((p) => p.a === "wvV").length, 2);
  await t.press(A, { a: "wvV", x: 1, w });
  const gold = (await get(t, A)).gold;
  assert(gold > 100_000);
  await t.press(A, { a: "wvV", x: 0, w });
  assertEquals((await get(t, A)).gold, gold, "второй голос ничего не даёт");
  assertEquals(await t.store.wvView(w, A), { a: 0, b: 1, my: 1 });
  await t.press(B, { a: "wvV", x: 1, w });
  await t.press(C, { a: "wvV", x: 5, w });
  await t.press(C, { a: "wvV", x: 0, w: w - 1 });
  assertEquals(await t.store.wvView(w, C), { a: 0, b: 2, my: null });
  assertEquals((await get(t, A)).data.wv, undefined, "до понедельника мир прежний");
  t.advance(7 * DAY);
  await t.press(C, { a: "wv" });
  assertMatch(last(t).message, /Прошлый выбор/);
  await t.press(C, { a: "ml" });
  assertEquals((await get(t, C)).data.wv, { w, i: dilemmaOf(w), o: 1 });
  t.advance(7 * DAY);
  await t.press(C, { a: "ml" });
  assertEquals((await get(t, C)).data.wv, undefined, "никто не голосовал - мир успокоился");
  await t.db.close();
});

Deno.test("судьба мира: у каждого выбора есть последствия, и они работают", () => {
  assertEquals(worldOutcome(5, 0, 0), null);
  assertEquals(worldOutcome(5, 2, 2)!.o, 0);
  for (const [i, d] of DILEMMAS.entries()) {
    for (const [o, q] of d.o.entries()) {
      assert(q.does.length > 0 && Object.keys(q.fx).length > 0, d.n);
      const p = hero(), base = mods(hero()), wv = { w: 1, i, o };
      p.data.wv = wv;
      for (const [k, v] of Object.entries(q.fx.mod ?? {})) assert(Math.abs((mods(p) as any)[k] - ((base as any)[k] ?? 0) - (v as number)) < 1e-9, `${d.n} ${k}`);
      assertEquals(potionPrice(40, "big", wv), Math.round(potionPrice(40, "big") * (q.fx.pot ?? 1)));
      if (q.fx.foe) {
        const a = hero(), b = hero();
        b.data.wv = wv;
        startBattle(a, LOCATIONS[2].id, seeded(5));
        startBattle(b, LOCATIONS[2].id, seeded(5));
        assert(Math.abs(b.data.battle!.mob.maxHp - a.data.battle!.mob.maxHp * q.fx.foe.hp) <= 1.5, d.n);
        assert(Math.abs(b.data.battle!.mob.atk - a.data.battle!.mob.atk * q.fx.foe.atk) <= 1.5, d.n);
      }
    }
  }
});

// ---------------- лабиринт ----------------

Deno.test("лабиринт: каждый день проходим, карта у всех одна, выход достижим с запасом", () => {
  for (let i = 0; i < 400; i++) {
    const day = mskDay(T0 + i * DAY), m = mazeOf(day), d = steps(m.open, m.start);
    assertEquals(d.filter((x, r) => x < 0 && !m.wall[r]).length, 0, `${day}: все клетки связаны`);
    assert(m.wall.filter(Boolean).length >= 12 && m.wall[m.start] === false && d[m.exit] >= 7, `${day}: ${d[m.exit]}`);
    assert(m.torch - d[m.exit] >= MZ.torch - 9, day);
    assertEquals(m.what.filter((x) => x === "exit").length, 1);
    for (const w of ["key", "vault"]) assertEquals(m.what.filter((x) => x === w).length, 1, `${day} ${w}`);
    for (const k of m.open[m.start]) assert(m.what[step(m.start, k)] !== "trap", "у входа ловушек нет");
  }
});

Deno.test("лабиринт: один заход, двойное нажатие не тратит факел, итог и таблица", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await make(t, B);
  await t.press(A, { a: "mzS" });
  const m = mazeOf(mskDay(T0)), d = steps(m.open, m.exit);
  let r = m.start, n = 0;
  const first = m.open[r].find((k) => d[step(r, k)] < d[r])!;
  await Promise.all([t.press(A, { a: "mzM", x: first, n: 0 }), t.press(A, { a: "mzM", x: first, n: 0 })]);
  assertEquals((await get(t, A)).data.mz!.n, 1);
  r = step(r, first);
  n = 1;
  await t.press(A, { a: "mzM", x: [0, 1, 2, 3].find((k) => !m.open[r].includes(k))!, n });
  assertEquals((await get(t, A)).data.mz!.n, 1, "сквозь стену не пройти");
  assertMatch(snack(t), /Там стена/);
  assertEquals(kbPayloads(last(t)).filter((p) => p.a === "mzM").map((p) => p.x), [0, 3, 1, 2], "все четыре стороны на местах");
  while (r !== m.exit) {
    const k = m.open[r].find((k) => d[step(r, k)] < d[r])!;
    await t.press(A, { a: "mzM", x: k, n: n++ });
    r = step(r, k);
  }
  const p = await get(t, A);
  assertEquals(p.data.mz!.e, "out");
  assertEquals(p.gold, 100_000 + Math.round(questReward(40).gold * p.data.mz!.s / 60));
  assertMatch(last(t).message, /Лучшие сегодня:\n🥇 Герой901/);
  await t.press(A, { a: "mzS" });
  assertMatch(snack(t), /уже спускались/);
  assertEquals((await t.store.mzTop(mskDay(T0), B, 5)).total, 1);
  t.advance(DAY);
  await t.press(A, { a: "mz" });
  assert(kbPayloads(last(t)).some((x) => x.a === "mzS"));
  await t.db.close();
});

Deno.test("лабиринт: факел гаснет - половина добычи пропала; карта 7 на 7, шаг - одна клетка", () => {
  const p = hero(), z = mazeStart(p, T0), m = mazeOf(z.d);
  const k = m.open[m.start][0];
  for (let i = 0; !p.data.mz!.e; i++) {
    const map = mazeMap(p.data.mz!);
    assertEquals(map.map((l) => [...l].length), Array(7).fill(7));
    // герой сдвигается ровно на соседнюю клетку
    const at = (l: string[]) => l.flatMap((q, y) => [...q].flatMap((c, x) => (c === "🧙" ? [[x, y]] : [])))[0], [x0, y0] = at(map);
    const back = structuredClone(p);
    mazeGo(back, i % 2 ? (k + 2) % 4 : k, i, T0);
    if (!back.data.mz!.e) {
      const [x1, y1] = at(mazeMap(back.data.mz!));
      assertEquals(Math.abs(x1 - x0) + Math.abs(y1 - y0), 1);
    }
    mazeGo(p, i % 2 ? (k + 2) % 4 : k, i, T0);
  }
  assertEquals(p.data.mz!.e, "dark");
  assertThrows(() => mazeGo(p, k, p.data.mz!.n, T0), GameError);
});

// ---------------- отряд ----------------

Deno.test("отряд: нанять, места по уровню, уходит через сутки, пары усиливают", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 10);
  await make(t, B, 40);
  await t.press(A, { a: "sqH", k: "tank" });
  await t.press(A, { a: "sqH", k: "tank" });
  assertEquals((await get(t, A)).data.sq!.l, ["tank"]);
  await t.press(A, { a: "sqH", k: "bow" });
  await t.press(A, { a: "sqH", k: "mage" });
  assertEquals((await get(t, A)).data.sq!.l, ["tank", "bow"], "до 20 уровня двое");
  for (const k of ["tank", "bow", "mage", "heal"]) await t.press(B, { a: "sqH", k });
  assertEquals((await get(t, B)).data.sq!.l, ["tank", "bow", "mage"]);
  await t.press(B, { a: "sqH", k: "constructor" });
  assertEquals((await get(t, B)).data.sq!.l.length, 3);
  t.advance(SQ.hours * H + 1000);
  await t.press(B, { a: "sq" });
  assertEquals((await get(t, B)).data.sq, undefined);
  assertEquals(squadShield(undefined), 1);
  assert(squadShield({ l: ["tank", "heal"], u: 1 }) < squadShield({ l: ["tank"], u: 1 }));
  assert(squadAct({ l: ["bow", "mage"], u: 1 }, 3).hit > squadAct({ l: ["bow"], u: 1 }, 3).hit + squadAct({ l: ["mage"], u: 1 }, 3).hit);
  assert(squadMod({ l: ["thief", "bard"], u: 1 }).gold! > SQ.gold);
  for (const id of MERC_IDS) {
    const q = { l: [id], u: 1 }, a = squadAct(q, 3), m = squadMod(q);
    assert(a.hit || a.heal || m.gold || m.xp || squadShield(q) < 1, id);
  }
  await t.db.close();
});

Deno.test("отряд: в бою бьёт вместе с героем, в автобое и башне - нет", () => {
  const fight = (sq: boolean, auto = false, tower = false) => {
    const p = hero(), rng = seeded(3);
    if (sq) p.data.sq = { l: ["bow", "heal"], u: T0 + DAY };
    startBattle(p, LOCATIONS[3].id, seeded(4));
    if (tower) p.data.battle!.tw = 1 as never;
    p.data.hp = Math.round(stats(p).maxHp * 0.7);
    return battleTurn(p, "hit", rng, 0, auto ? 1 : 0).lines.join("\n") as string;
  };
  assertMatch(fight(true), /⚔ Отряд, Рысь: −\d+/);
  assert(!/Отряд/.test(fight(false)));
  assert(!/Отряд/.test(fight(true, true)));
  assert(!/Отряд/.test(fight(true, false, true)));
});

// ---------------- головы ----------------

Deno.test("головы: золото снимается один раз, отказ возвращает, награду берёт один, цель ничего не теряет", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await make(t, B);
  await make(t, C, 5);
  const num = (await get(t, B)).num, weak = (await get(t, C)).num, mine = (await get(t, A)).num;
  await t.msg(A, `голова ${num} 5000`);
  assertMatch(last(t).message, /5 000/);
  assertEquals((await get(t, A)).gold, 95_000);
  for (const x of [`голова ${num} 100`, `голова ${weak} 1000`, `голова ${mine} 1000`, `голова ${num} 90000`, `голова ${num}`]) await t.msg(A, x);
  assertEquals((await get(t, A)).gold, 95_000, "отказы бесплатны");
  // слабый охотник получает отпор, цели платят
  const gold = (await get(t, B)).gold;
  await t.db.query("update eltar.players set level = 60 where id = $1", [B]);
  await t.db.query("update eltar.players set data = jsonb_set(data, '{hd}', 'null') where id = $1", [B]);
  await t.db.query("update eltar.players set data = data - 'hd' where id = $1", [B]);
  await make(t, 904, 40);
  await t.press(904, { a: "hdG", t: B });
  const r = await get(t, B);
  assertEquals(r.gold, gold + Math.round(questReward(60).gold * HD.repel));
  assertEquals((await get(t, 904)).data.hd!.n, 1);
  // сильный забирает
  await make(t, 905, 75);
  await t.press(905, { a: "hdG", t: B });
  assertEquals((await get(t, 905)).gold, 100_000 + 5000 - 500);
  assertEquals((await get(t, B)).gold, r.gold);
  await t.press(905, { a: "hdG", t: B });
  assertEquals((await get(t, 905)).gold, 104_500);
  await t.msg(A, `голова ${num} 3000`);
  assertMatch(last(t).message, /не охотятся/);
  assertEquals((await get(t, A)).gold, 95_000, "вернулось");
  assertEquals((await get(t, A)).data.hd!.s, 5000);
  await t.db.close();
});

Deno.test("головы: гильдия раз в день объявляет сильнейших, кого видели недавно", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 40, { ls: T0 });
  await make(t, B, 40, { ls: T0 - 10 * DAY });
  await make(t, C, 40, { ls: T0, nl: true });
  assertEquals(await t.bot.mir.sweep(), ["головы: объявлено 1"]);
  assertEquals(await t.bot.mir.sweep(), []);
  assertEquals((await t.store.bnGet(A))!.gold, questReward(40).gold * HD.purse);
  assertEquals(await t.store.bnGet(B), null);
  await t.db.close();
});

// ---------------- вести ----------------

Deno.test("вести: письмо, поручение, награда один раз, следующее - через время; тексты без тире", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 40);
  await t.press(A, { a: "ml" });
  assertMatch(last(t).message, /Бран, кузнец/);
  await t.press(A, { a: "mlG" });
  assertMatch(snack(t), /не выполнено/);
  await t.press(A, { a: "mlA" });
  await t.press(A, { a: "mlG" });
  assertEquals((await get(t, A)).gold, 100_000);
  const p = await get(t, A);
  assertEquals(p.data.ml!.n0, counter(p, "kills"));
  await set(t, A, "{ml,n0}", counter(p, "kills") - 10);
  await t.press(A, { a: "mlG" });
  await t.press(A, { a: "mlG" });
  const q = await get(t, A);
  assertEquals(q.gold, 100_000 + Math.round(questReward(40).gold * ML.gold));
  assertEquals([q.data.ml!.id, q.data.ml!.got], [undefined, ["b1"]]);
  t.advance(ML.gap + 1000);
  await t.press(A, { a: "ml" });
  assertEquals((await get(t, A)).data.ml!.id, "m1");
  await t.db.close();
  const old = hero(90);
  old.data.sg = { f: { 1: 1, 2: 2, 3: 1 } } as never;
  old.data.home = { l: {}, t: 0 } as never;
  old.data.pets = ["wolf"] as never;
  assertEquals(new Set(LETTERS.map((l) => l.id)).size, LETTERS.length);
  for (const l of LETTERS) assert(!/[—–]/.test(l.text(old) + l.ok + l.t), l.id);
  // весь круг писем проходится и начинается заново
  let now = T0;
  for (let i = 0; i < LETTERS.length + 1; i++) {
    mailSync(old, now);
    assert(letterOf(old), `письмо ${i}`);
    mailTake(old);
    old.data.ml!.n0 = -1e6;
    assert(mailReady(old));
    mailClaim(old, now);
    now += ML.gap;
  }
});

// ---------------- битва групп ----------------

Deno.test("битва групп: выставить, бои в день, соперник из чужой команды, награда за прошлую неделю один раз", async () => {
  const t = await makeBot({ start: T0 });
  t.vk.groups = { lions: 555 };
  for (const u of [A, B]) await make(t, u);
  await t.msg(A, "сообщество vk.com/netakoy");
  assertMatch(last(t).message, /Такой группы ВК нет/);
  await t.msg(A, "сообщество https://vk.com/lions");
  assertMatch(last(t).message, /Ваше знамя: Группа/);
  assert(!/\[club|https:\/\/x\.y/.test(last(t).message), "разметка из названия вычищена");
  await t.msg(B, "сообщество vk.com/club556");
  const w = weekId(T0);
  assertEquals((await t.store.clFoe(w, 555, 40))!.id, B);
  for (let i = 0; i < CU.perDay + 1; i++) {
    await t.press(A, { a: "cuF" });
    await t.press(B, { a: "cuF" });
  }
  const m = (await t.store.clMine(w, A))!;
  assertEquals(m.n, CU.perDay);
  assertEquals((await get(t, A)).data.cu!.w, w);
  await t.msg(A, "сообщество vk.com/club556");
  assertMatch(last(t).message, /уже бились/);
  await t.press(A, { a: "cuG" });
  assertEquals((await get(t, A)).gold, 100_000, "до конца недели награды нет");
  t.advance(7 * DAY);
  t.vk.reset();
  await Promise.all([t.press(A, { a: "cuG" }), t.press(A, { a: "cuG" })]);
  const won = t.vk.sent().filter((x) => /Битва окончена/.test(x));
  const p = await get(t, A), rank = (await t.store.clTable(w, CU.best, 555, 1)).my!.rank;
  assertEquals(p.gold, 100_000 + Math.round(questReward(40).gold * CU.gold[rank - 1]));
  assertEquals(won.length, 1);
  assert(won[0].includes(`+${CU.gems[rank - 1]} 💎`), won[0]);
  await t.press(A, { a: "cu" });
  assertMatch(last(t).message, /Ваше знамя: Группа/, "знамя переходит на новую неделю");
  await t.db.close();
  assertEquals(["vk.com/club5", "https://m.vk.com/some_name/", "@abc", "77", "[club9|Имя]"].map(clubArg), ["5", "some_name", "abc", "77", "9"]);
  assertEquals(clubArg("привет мир"), null);
  assert(weekLeft(T0) > 4 * DAY && weekLeft(T0) <= 5 * DAY);
});

// ---------------- вызов ----------------

Deno.test("вызов: подсказка никогда не врёт, верные удары подряд сильнее", () => {
  for (let i = 0; i < 300; i++) {
    const x = dareNew(seeded(i));
    x.st.forEach((s, k) => assert(x.tip[k] !== s && (x.tip[k] < 0 || STANCES[s].not[x.tip[k]] !== ""), `${i}`));
    const y = structuredClone(x);
    while (!dareOver(x)) dareHit(x, x.st[x.h.length], () => 0.5);
    while (!dareOver(y)) dareHit(y, (y.st[y.h.length] + 1) % 3, () => 0.5);
    assert(dareSum(x) > dareSum(y) * 2);
  }
});

Deno.test("вызов по ссылке: новичок сразу бьётся, потом создаёт героя с подарком; звавшему платят один раз", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await t.press(A, { a: "vzS" });
  for (let i = 0; i < DARE.hits; i++) await t.press(A, { a: "vzH", k: 0, i });
  const best = (await get(t, A)).data.vz!.b, num = (await get(t, A)).num;
  assert(best > 0);
  const start = { payload: JSON.stringify({ command: "start" }), ref: `v${num}` };
  await t.msg(N, "Начать", start);
  assertMatch(last(t).message, /Герой901 бросает вам вызов[\s\S]*Результат соперника/);
  assertEquals(await get(t, N), null);
  await t.press(N, { a: "vzS", n: num! });
  await t.press(N, { a: "vzH", k: 1, i: 0 });
  await t.press(N, { a: "vzH", k: 1, i: 0 });
  assertMatch(snack(t), /уже позади/);
  for (let i = 1; i < DARE.hits; i++) await t.press(N, { a: "vzH", k: 1, i });
  assert(kbPayloads(last(t)).some((p) => p.a === "clsV"));
  assertEquals((await get(t, A)).gold, 100_000 + Math.round(questReward(40).gold * 0.5));
  await t.press(N, { a: "vzS", n: num! });
  assertMatch(snack(t), /уже отвечали/);
  await t.press(N, { a: "cls", c: "mage" });
  const p = await get(t, N);
  assert([80 + 150, 150 + 150].includes(p.gold), String(p.gold));
  assertEquals((await t.store.refGet(N))?.inviter, A, "друг записан приглашённым");
  // герой по той же ссылке тоже попадает в вызов, чужая ссылка в никуда - обычный вход
  await make(t, B);
  await t.msg(B, "Начать", start);
  assertMatch(last(t).message, /бросает вам вызов/);
  await t.msg(B, "Начать", { ...start, ref: "v999" });
  assertMatch(last(t).message, /Главная/);
  assertEquals([parseRef("v12").num, parseRef("g34").club, parseRef("r5-indi").src], [12, 34, "indi"]);
  await t.db.close();
});

Deno.test("знамя из ссылки: новичок получает его при создании героя", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await t.msg(A, "сообщество vk.com/club555");
  await t.msg(N, "Начать", { payload: JSON.stringify({ command: "start" }), ref: "g555" });
  assert(kbPayloads(last(t)).some((p) => p.a === "cls" || p.a === "clsV"));
  await t.press(N, { a: "cls", c: "mage" });
  assertEquals((await get(t, N)).data.cu!.c, 555);
  await t.msg(A, "Начать", { payload: JSON.stringify({ command: "start" }), ref: "g555" });
  assertMatch(last(t).message, /Вы встали под знамя/);
  await t.db.close();
});

// ---------------- активность в группе ----------------

Deno.test("группа: комментарии и опросы дают золото молча, с пределом и без повторов", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  const vk = new FakeVk(), app = createApp({ token: "x", dbUrl: "postgres://x@127.0.0.1:1/x", pool: 1, selfUrl: "https://x.test/eltar", vk, store: t.store });
  await app.close();
  const q = questReward(40).gold, c = (post: number, text = "Отличный пост", owner = -777) => t.bot.mir.active("c", A, owner, post, text);
  assertEquals([await c(1), await c(1), await c(2, "+"), await c(2, "привет всем", -5), await c(2), await c(3), await c(4)], [true, false, false, false, true, true, false]);
  assertEquals([await t.bot.mir.active("p", A, -777, 1), await t.bot.mir.active("p", A, -777, 1), await t.bot.mir.active("p", 12345, -777, 1)], [true, false, false]);
  assertEquals((await get(t, A)).gold, 100_000 + Math.round(q * GA.talk) * 3 + Math.round(q * GA.poll));
  assertEquals(t.vk.sent(), []);
  await t.db.close();
});

// ---------------- возвращение ----------------

Deno.test("возвращение: через неделю без игры три дня усиления, новости на главной; тем, кто играет, - нет", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A);
  await t.press(A, { a: "ml" });
  assertEquals((await get(t, A)).data.ls, T0);
  t.advance(6 * DAY);
  await t.press(A, { a: "ml" });
  assertEquals((await get(t, A)).data.wel, undefined);
  t.advance(7 * DAY);
  await t.press(A, { a: "ml" });
  assertEquals((await get(t, A)).data.wel, t.now() + WELCOME.days * DAY);
  await t.press(A, { a: "home" });
  assertMatch(last(t).message, /Что было без вас[\s\S]*С возвращением/);
  t.advance(WELCOME.days * DAY + 1000);
  await t.press(A, { a: "ml" });
  assertEquals((await get(t, A)).data.wel, undefined);
  const p = hero(), x = mods(p).xp ?? 0;
  p.data.wel = 1;
  assert(Math.abs((mods(p).xp ?? 0) - x - WELCOME.mod.xp) < 1e-9);
  await t.db.close();
});

// ---------------- питомец и летопись беседы ----------------

Deno.test("питомец: норма на человека, старая кнопка не кормит, рост; шансы честные", () => {
  const r = { peer_id: CHAT, lvl: 1, xp: 0, version: 0, state: petNew(CHAT) }, day = "2026-12-23";
  for (let i = 0; i < CP.perDay; i++) assert(petFeed(r, A, craving(CHAT, r.state.m).want, day).ok);
  assertEquals([r.xp, r.lvl], [CP.good * CP.perDay, petLvl(CP.good * CP.perDay)]);
  assertThrows(() => petFeed(r, A, 0, day), GameError);
  petFeed(r, B, 0, day);
  petFeed(r, A, 0, "2026-12-24");
  // подсказка не врёт: «не хочу» никогда не про то, чего он хочет
  for (let m = 0; m < 300; m++) {
    const c = craving(CHAT, m);
    assert(c.tip === FOODS[c.want].like || FOODS.some((f, i) => i !== c.want && f.no === c.tip));
  }
  assertEquals(petChance({ lvl: 3, fed: 4 }, { lvl: 3, fed: 4 }), 0.5);
  assert(petChance({ lvl: 5, fed: 4 }, { lvl: 3, fed: 4 }) > 0.5);
});

Deno.test("питомец беседы: кормят вместе, бой с чужой беседой, имя меняет админ", async () => {
  const t = await makeBot({ start: T0 });
  for (const u of [A, B]) await make(t, u);
  t.vk.chatAdmins = [A];
  await t.press(A, { a: "ck", k: "pet", v: 4 }, CHAT);
  assertMatch(last(t).message, /питомец беседы/);
  await t.press(A, { a: "cpx", x: "b" }, CHAT);
  assertMatch(snack(t), /голодный/);
  for (const [i, u] of [A, B, N].entries()) await t.press(u, { a: "cpx", x: "f", k: 0, m: i }, CHAT);
  await t.press(A, { a: "cpx", x: "f", k: 0, m: 0 }, CHAT);
  assertMatch(snack(t), /только что покормили/);
  const other = await t.store.petGet(CHAT + 5, petNew(CHAT + 5));
  other.xp = 12;
  other.lvl = 2;
  assert(await t.store.petSave(other));
  assertEquals(await t.store.petSave(other), false, "старая версия не затирает новую");
  await t.press(A, { a: "cpx", x: "b" }, CHAT);
  const r = await t.store.petGet(CHAT, petNew(CHAT));
  assertEquals(r.state.w + r.state.l, 1);
  await t.press(A, { a: "cpx", x: "b" }, CHAT);
  assertEquals((await t.store.petGet(CHAT, petNew(CHAT))).version, r.version, "после боя отдыхает");
  await t.msg(B, "Эль, назвать питомца Злыдень", { peer_id: CHAT });
  assertEquals((await t.store.petGet(CHAT, petNew(CHAT))).state.n, r.state.n);
  await t.msg(A, "Эль, назвать питомца Искорка", { peer_id: CHAT });
  assertEquals((await t.store.petGet(CHAT, petNew(CHAT))).state.n, "Искорка");
  await t.press(A, { a: "cpx", x: "t" }, CHAT);
  assertMatch(last(t).message, /Лучшие питомцы бесед/);
  await t.db.close();
});

Deno.test("летопись: победитель забега, проигравший, молчуны; без длинных тире", async () => {
  const race = (w: number | undefined, bets: { u: number; i: number; n: number }[]) => ({ by: 1, r: [{ u: 1, n: "Аня", b: "war", k: 0 }, { u: 2, n: "Боря", b: "war", k: 0 }], bets, day: "2026-12-23", w }) as never;
  const f = raceFacts([race(0, [{ u: 5, i: 1, n: 300 }, { u: 6, i: 0, n: 100 }]), race(1, [{ u: 5, i: 0, n: 900 }]), race(undefined, [{ u: 5, i: 0, n: 9000 }])]);
  assertEquals(f.loser, { u: 5, n: 300 }, "никто не угадал - ставки вернулись");
  assertEquals(f.champ!.n, 1);
  const rep = { msgs: 900, prev: 0, users: 5, top: [{ u: 1, n: 500 }, { u: 2, n: 300 }], raids: 2, digs: 1, lands: 0, fort: 0, def: { u: 1, n: 50 }, hunt: { u: 2, prey: "Кабан", kg: 120 } };
  for (let s = -3; s < 9; s++) {
    const x = chronicle("Застава", rep, { quiet: [7], loud: { day: "2026-12-22", n: 400 }, races: [race(0, [{ u: 5, i: 1, n: 300 }, { u: 6, i: 0, n: 1 }])], pet: { n: "Уголёк", w: 1, l: 0, lvl: 2 } }, (u) => `Имя${u}`, s);
    assert(!/[—–]|undefined|NaN/.test(x), x);
    assertMatch(x, /во вторник/);
    for (const u of [1, 2, 5, 7]) assert(x.includes(`Имя${u}`), `${u}`);
  }
  const t = await makeBot({ start: T0 });
  await make(t, A);
  for (let i = 0; i < 25; i++) await t.msg(A, `слово ${i}`, { peer_id: CHAT });
  await t.db.query("update eltar.chat_activity set day = '2026-12-23'");
  await t.msg(A, "Эль, летопись", { peer_id: CHAT });
  assertMatch(last(t).message, /Летопись беседы «/);
  assert(kbPayloads(last(t)).some((p) => p.k === "wkN"));
  await t.press(A, { a: "cgm", k: "wkN" }, CHAT);
  assertMatch(last(t).message, /Неделя беседы, пока так/);
  await t.db.close();
});
