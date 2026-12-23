// Раскол: новый берег, стороны и карта войны, реликвии, рейды, смена эпохи.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { battleTurn, newPlayerData, Player, startBattle, stats } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { isNpc, newNpc } from "../supabase/functions/eltar/npc.ts";
import { BOSS_WINDS } from "../supabase/functions/eltar/foes.ts";
import { giveRelic, RELICS, relicCost, relicIds, relicPow, RL, SHORE, SHORE_CHAPTERS, SHORE_TEXT, shoreOpen } from "../supabase/functions/eltar/shore.ts";
import { battleOn, battleWait, emptyWar, epochEnd, epochOf, landWinner, rankOf, SIDES, WAR, WAR_LANDS, warDay } from "../supabase/functions/eltar/war.ts";
import { MAIN_EL } from "../supabase/functions/eltar/skills.ts";
import { RAID_BOSSES, roleOf, simulateRaid } from "../supabase/functions/eltar/raid.ts";
import { inline, btn } from "../supabase/functions/eltar/vk.ts";

const H = 3_600_000, T0 = Date.UTC(2026, 11, 23, 9), A = 931, B = 932;
type T = Awaited<ReturnType<typeof makeBot>>;
async function make(t: T, id = A, level = 30, data: Partial<Player["data"]> = {}) {
  await t.store.createPlayer(id, `Герой${id}`, "warrior", 100_000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0, energy: 100, hp: 99_999, ...data } as Player["data"]);
  await t.db.query("update eltar.players set level = $2 where id = $1", [id, level]);
}
const get = async (t: T, id = A) => (await t.store.getPlayer(id))!;
const last = (t: T) => t.vk.calls.map((x) => String(x.params.message ?? "")).filter(Boolean).at(-1) ?? "";
const seen = (t: T, re: RegExp) => assert(t.vk.calls.some((x) => re.test(String(x.params.message ?? ""))), `${re}\n${last(t)}`);

Deno.test("данные: тексты, главы и реликвии на месте, без длинных тире", () => {
  assertEquals(SHORE.map((l) => l.id), [11, 12, 13, 14, 15]);
  for (const l of SHORE) {
    assert(SHORE_TEXT[l.id] && SHORE_CHAPTERS.find((c) => c.land === l.id) && l.mobs.length === 3, l.name);
    assert(relicIds.some((r) => RELICS[r].land === l.id));
  }
  assertEquals(new Set(SHORE.flatMap((l) => [...l.mobs, l.boss]).map((m) => m.key)).size, 20);
  assert(!/[—–]/.test(JSON.stringify([SHORE, SHORE_TEXT, SHORE_CHAPTERS, SIDES, WAR_LANDS, RAID_BOSSES])));
  for (const c of SHORE_CHAPTERS) inline([c.o.map((o) => btn.cb(o.b, { a: "x" }))]);
  for (let l = 2; l <= RL.max; l++) for (const r of relicIds) assert(relicPow(r, l) > relicPow(r, l - 1) && relicCost(l) > relicCost(l - 1));
  for (const l of SHORE) assert(BOSS_WINDS[l.boss.key], l.boss.name);
});

Deno.test("время: день войны кончается в 21:00 по Москве, эпоха - восемь недель", () => {
  const at = (d: number, h: number) => Date.UTC(2026, 11, d, h - 3);
  assertEquals([battleOn(at(23, 18)), battleOn(at(23, 19)), battleOn(at(23, 20)), battleOn(at(23, 21))], [false, true, true, false]);
  assert(warDay(at(23, 20)) !== warDay(at(23, 21)) && warDay(at(23, 21)) === warDay(at(24, 20)));
  assertEquals(battleWait(at(23, 12)), 7 * H);
  assertEquals(battleWait(at(23, 20)), 23 * H);
  assertEquals([epochOf(at(1, 12)), epochOf(at(21, 0)), epochOf(at(21, 0) + 55 * 24 * H), epochOf(at(21, 0) + 56 * 24 * H)], [1, 1, 1, 2]);
  assertEquals(epochEnd(at(23, 12)), at(21, 0) + 56 * 24 * H);
  assertEquals([rankOf(0), rankOf(299), rankOf(300), rankOf(99_999)], [0, 0, 1, 5]);
  const w = emptyWar();
  assertEquals(landWinner(w, 1), 1, "без боя земля остаётся у хозяина");
  w.pts[1] = [100, 95, 0];
  assertEquals(landWinner(w, 1), 1, "оборона держит при близких силах");
  w.pts[1] = [120, 95, 0];
  assertEquals(landWinner(w, 1), 0);
});

Deno.test("реликвии в бою: каждая работает, а в автобое молчат", () => {
  const mark: Record<string, RegExp> = { glass: /Часы/, bell: /Колокол/, mirror: /Зеркало/, horn: /Волк/, heart: /огонь/, cloak: /сумерек/ };
  for (const [id, re] of Object.entries(mark)) {
    for (const auto of [false, true]) {
      const rng = seeded(11), all: string[] = [];
      for (let g = 0; g < 14; g++) {
        const p = newNpc(90, rng, T0);
        p.data.sk = [0, 1, 2];
        p.data.rl = { on: id as "glass", l: { [id]: 10 } };
        p.data.energy = 100;
        startBattle(p, 1, rng, false);
        p.data.battle!.wk = MAIN_EL[p.cls];
        p.data.battle!.mob.hp = p.data.battle!.mob.maxHp = 1e7;
        for (let i = 0; i < 40 && p.data.battle; i++) {
          p.data.hp = stats(p).maxHp;
          if (p.data.battle.mob.hp > 50) p.data.battle.mob.hp = p.data.battle.mob.maxHp;
          if (i > 25) p.data.battle.mob.hp = 1;
          const b = p.data.battle, a = b.cd === 0 ? "skill" : !b.cx?.[0] ? "skill2" : !b.cx?.[1] ? "skill3" : i % 2 ? "guard" : "hit";
          all.push(...battleTurn(p, a, rng, 0, auto ? 1 : 0).lines);
        }
      }
      if (!auto) assert(all.some((l) => re.test(l)), id);
      else if (id !== "heart") assert(!all.some((l) => re.test(l)), `автобой: ${id}`);
    }
  }
  const p = newNpc(3, seeded(1), T0);
  giveRelic(p, "dice");
  assertEquals(p.data.rl, { l: { dice: 1 }, on: "dice" });
  assertMatch(giveRelic(p, "dice"), /\+20 осколков/);
  assertEquals(p.data.sh!.n, 20);
});

Deno.test("берег: земли по порядку, осколки, босс, реликвия и решение главы", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 60);
  await t.press(A, { a: "rk" });
  seen(t, /Раскол[\s\S]*не выбрали сторону/);
  await t.press(A, { a: "nbr" });
  seen(t, /Стеклянный берег[\s\S]*🔒 Медный лес/);
  await t.press(A, { a: "go", l: 12 });
  assert(!(await get(t)).data.battle, "вторая земля закрыта");
  await t.press(A, { a: "abgo", l: 11, n: 10 });
  assert(!(await get(t)).data.ab?.run, "автобой на берег не ходит");
  const kill = async () => {
    for (let i = 0; i < 5; i++) {
      const p = await get(t);
      if (!p.data.battle) return;
      p.data.battle.mob.hp = 1;
      p.data.hp = 50_000;
      await t.store.savePlayer(p);
      await t.press(A, { a: "act", x: "hit" });
    }
  };
  await t.press(A, { a: "go", l: 11 });
  await kill();
  assert(((await get(t)).data.sh?.n ?? 0) >= 1, JSON.stringify((await get(t)).data.sh));
  seen(t, /💠/);
  let p = await get(t);
  p.data.bst = { ...p.data.bst, glasscrab: 15 };
  delete p.data.battle;
  startBattle(p, 11, seeded(3), true);
  const fight = p.data.battle as Player["data"]["battle"];
  assertEquals(fight!.mob.key, "shoreless");
  fight!.ph = 3 as never;
  delete fight!.ar;
  await t.store.savePlayer(p);
  t.vk.reset();
  await kill();
  p = await get(t);
  assert((p.data.bk?.shoreless ?? 0) > 0 && p.data.rl?.on === "glass" && shoreOpen(p, 12) && !shoreOpen(p, 13), JSON.stringify(p.data.battle ?? p.data.bk));
  seen(t, /Застывшие часы[\s\S]*земля пройдена/);
  await t.press(A, { a: "nbC", l: 11 });
  seen(t, /Корабль под стеклом/);
  await t.press(A, { a: "nbC", l: 11, x: 2 });
  await t.press(A, { a: "nbC", l: 11, x: 1 });
  assertEquals((await get(t)).data.sh!.c, { 11: 2 });
  assertEquals((await t.store.epochView(1)).votes, [0, 1]);
  await t.press(A, { a: "ep" });
  seen(t, /оставить два: 100%/);
  p = await get(t);
  p.data.sh!.n = 30;
  await t.store.savePlayer(p);
  await t.press(A, { a: "rl" });
  await t.press(A, { a: "rlU" });
  assertEquals([(await get(t)).data.rl!.l.glass, (await get(t)).data.sh!.n], [2, 20]);
  await t.press(A, { a: "rlO", k: "dice" });
  assertEquals((await get(t)).data.rl!.on, "glass", "чужую реликвию не надеть");
});

Deno.test("стороны: клятва, дела в общий счёт, поручение, дань, лавка", async () => {
  const t = await makeBot({ start: T0 });
  await make(t);
  await t.press(A, { a: "fc" });
  assertEquals(kbPayloads(t.vk.calls.at(-1)!.params).length > 0 || t.vk.calls.length > 0, true);
  await t.press(A, { a: "fcJ", k: 0 });
  assert(!(await get(t)).data.fc, "сначала вопрос");
  await t.press(A, { a: "fcJ", k: 0, ok: 1 });
  seen(t, /Клятва дана/);
  await t.press(A, { a: "wrS", l: 4 });
  let p = await get(t);
  assertEquals([p.data.fc!.k, p.data.fc!.l, p.data.fc!.b], [0, 4, 4]);
  await t.press(A, { a: "go", l: 1 });
  for (let i = 0; i < 4 && (p = await get(t)).data.battle; i++) {
    p.data.battle!.mob.hp = 1;
    p.data.hp = 50_000;
    await t.store.savePlayer(p);
    await t.press(A, { a: "act", x: "hit" });
  }
  p = await get(t);
  assert(p.data.fc!.p > 0 && p.data.fc!.m === p.data.fc!.p, JSON.stringify(p.data.fc));
  assertEquals((await t.store.warState(warDay(t.now()), 1)).pts[4][0], p.data.fc!.p);
  await t.press(A, { a: "fcJ", k: 1, ok: 1 });
  assertEquals((await get(t)).data.fc!.k, 0, "до конца эпохи сторону не меняют");
  const m = p.data.fc!.m;
  await t.press(A, { a: "fcD" });
  await t.press(A, { a: "fcD" });
  assertEquals((await get(t)).data.fc!.m, m + 4 * WAR.tribute);
  await t.press(A, { a: "fcT" });
  assertEquals((await get(t)).data.fc!.t!.ok, undefined);
  p = await get(t);
  const task = SIDES[0].tasks[p.data.fc!.t!.i];
  p.data.c = { ...p.data.c, [task.k]: 999 };
  p.data.kills = p.data.bosses = 999;
  p.data.fc!.m = 1000;
  p.data.fc!.t!.b = 0;
  await t.store.savePlayer(p);
  await t.press(A, { a: "fcT" });
  assertEquals((await get(t)).data.fc!.m, 1000 + WAR.task);
  for (let i = 0; i < 4; i++) await t.press(A, { a: "fcB", k: "sh" });
  p = await get(t);
  assertEquals([p.data.sh!.n, p.data.fc!.m], [20, 1000 + WAR.task - 300], "не больше двух в день");
  await t.press(A, { a: "fcL" });
  seen(t, /Лучшие Ордена[\s\S]*Герой931/);
  // вторая сторона видит соперников
  await make(t, B, 30, { fc: { k: 1, e: 1, p: 0, m: 0, l: 0 } });
  assertEquals((await t.store.warFoes(A, 30, 1, 5)).map((x) => x.id), [B]);
  assertEquals((await t.store.warFoes(A, 30, 2, 5)).length, 0);
});

Deno.test("битва: только вечером, пять вылазок, день закрывается один раз", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 30, { fc: { k: 0, e: 1, p: 0, m: 0, l: 1 } });
  await make(t, B, 28, { fc: { k: 1, e: 1, p: 0, m: 0, l: 1 } });
  await t.press(A, { a: "wrB", l: 1, x: 0 });
  assertEquals((await get(t)).data.fc!.h ?? 0, 0);
  t.advance(8 * H); // 20:00 по Москве
  await t.press(A, { a: "wr" });
  seen(t, /Битва идёт! До конца 1/);
  for (let i = 0; i < 7; i++) await t.press(A, { a: "wrB", l: 1, x: 1 });
  const p = await get(t), st = await t.store.warState(warDay(t.now()), 1);
  assertEquals(p.data.fc!.h, WAR.hits);
  assertEquals(st.pts[1][0], p.data.fc!.p);
  assert(st.pts[1][0] >= WAR.lose * WAR.hits);
  t.advance(1.2 * H);
  await t.bot.tick();
  await t.bot.tick();
  const z = await t.store.warState(warDay(t.now()), 1);
  assertEquals([z.owner[1], z.score.reduce((a, b) => a + b, 0), z.score[0]], [0, 12, 5]);
  await t.press(A, { a: "fc" });
  assertEquals([(await get(t)).data.fc!.b, (await get(t)).data.fc!.h], [5, 0]);
});

Deno.test("смена эпохи: слава обнуляется, награда ждёт, доблесть остаётся", async () => {
  const t = await makeBot({ start: T0 });
  await make(t, A, 30, { fc: { k: 0, e: 1, p: 2600, m: 500, l: 1 }, sh: { n: 0 } });
  await t.store.warClose("2026-12-23", 1, Array(12).fill(0));
  t.advance(56 * 24 * H);
  await t.press(A, { a: "ep" });
  await t.press(A, { a: "rk" });
  let p = await get(t);
  assertEquals([p.data.fc!.e, p.data.fc!.p, p.data.fc!.m, p.data.fc!.r], [2, 0, 500, { e: 1, p: 2600, k: 0 }]);
  const gems = p.gems;
  await t.press(A, { a: "epG" });
  await t.press(A, { a: "epG" });
  p = await get(t);
  assertEquals([p.gems - gems, p.data.sh!.n, p.data.xt?.includes("rs0"), p.data.fc!.r], [17, 80, true, undefined]);
  seen(t, /Прошлая эпоха[\s\S]*Орден/);
  await t.press(A, { a: "fcJ", k: 2, ok: 1 });
  assertEquals((await get(t)).data.fc!.k, 2, "в начале эпохи сторону можно сменить");
});

Deno.test("рейд: роли решают, одному помогают странники, добыча раз в день, сбор в беседе", async () => {
  const rng = seeded(4), near = (r: string) => [...r].map((x, i) => { const p = newNpc(70 + i, rng, T0); p.data.rr = x as "t"; return p; });
  const rate = (r: string) => { let n = 0; for (let i = 0; i < 80; i++) n += +simulateRaid(near(r), RAID_BOSSES[i % 3], rng).win; return n; };
  const good = rate("thhdd"), bad = rate("ddddd");
  assert(good > bad + 25 && good > 48, `${good} ${bad}`);
  const t = await makeBot({ start: T0, npc: true });
  await make(t, A, 40);
  await make(t, B, 40);
  for (let i = 0; i < 3; i++) await t.bot.tick();
  await t.press(A, { a: "ra" });
  await t.press(A, { a: "raR", r: "h" });
  assertEquals(roleOf(await get(t)), "h");
  const e = (await get(t)).data.energy;
  await t.press(A, { a: "raG" });
  const p = await get(t);
  assertEquals([p.data.energy, p.data.rdD], [e - 6, "2026-12-23"]);
  assert(p.data.sh!.n >= 4);
  await t.press(A, { a: "raG" });
  seen(t, /только опыт/);
  assert(t.vk.calls.every((x) => !isNpc(Number(x.params.peer_id))));
  const C = 2_000_000_041;
  t.vk.reset();
  await t.msg(A, "рейд", { peer_id: C });
  seen(t, /Рейд:[\s\S]*странники/);
  const id = Number((await t.db.query<{ id: number }>("select max(id) id from eltar.parties")).rows[0].id);
  await t.press(B, { a: "pj", i: id }, C);
  await t.press(B, { a: "pr", i: id, r: "d" }, C);
  assertEquals((await get(t, B)).data.rr, "d");
  t.vk.reset();
  await t.press(A, { a: "ps", i: id }, C);
  seen(t, /Отряд:[\s\S]*Герой931[\s\S]*Герой932/);
  assertEquals((await get(t, B)).data.rdD, "2026-12-23");
});
