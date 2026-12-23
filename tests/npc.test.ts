// Герои-боты: заселение, жизнь, арена, дуэли, дружба. Людям не мешают: ни в отчётах, ни в рассылках, ни в призах.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { newPlayerData, Player, power, stats } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { isNpc, liveNpc, NPC, NPC_COUNT, npcLevel, newNpc } from "../supabase/functions/eltar/npc.ts";

const T0 = Date.UTC(2026, 11, 23, 9), A = 921;
type T = Awaited<ReturnType<typeof makeBot>>;
async function make(t: T, level = 30) {
  await t.store.createPlayer(A, "Герой", "warrior", 100_000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0 } as Player["data"]);
  await t.db.query("update eltar.players set level = $2 where id = $1", [A, level]);
}
const any = (t: T, re: RegExp) => t.vk.sent().some((x) => re.test(x));

Deno.test("боты: имена разные, уровни всякие, герои одеты и целы", () => {
  const rng = seeded(5), all = Array.from({ length: NPC_COUNT }, (_, i) => newNpc(i, rng, T0));
  assert(NPC_COUNT >= 150, String(NPC_COUNT));
  assertEquals(new Set(all.map((p) => p.name)).size, NPC_COUNT);
  assert(all.every((p) => p.name.length <= 24 && isNpc(p.id)), all.filter((p) => p.name.length > 24).map((p) => p.name).join());
  assertEquals(new Set(all.map((p) => p.cls)).size, 8);
  for (const [a, b] of [[1, 10], [10, 25], [25, 70], [70, 150], [150, 300]]) assert(all.filter((p) => p.level >= a && p.level < b).length >= 5, `${a}-${b}`);
  assert(npcLevel(NPC_COUNT - 1) < 289);
  for (const p of all) {
    assert(p.level < 5 || Object.keys(p.data.eq).length === 6);
    assertEquals(p.data.hp, stats(p).maxHp);
    const l = p.level, w = power(p);
    for (let i = 0; i < 40; i++) liveNpc(p, rng, T0);
    assert(p.level >= l && p.level <= Math.max(l, NPC.cap) && power(p) > w * 0.6 && p.gold >= 0);
  }
});

Deno.test("боты в игре: заселяются частями, водят караваны и торгуют; человеку есть с кем сразиться", async () => {
  const t = await makeBot({ start: T0, npc: true });
  await make(t);
  for (let i = 0; i < 14; i++) await t.bot.tick();
  const c = await t.store.npcCount();
  assertEquals(c.n, NPC_COUNT);
  assert(c.cv > 0 && c.cv <= NPC.caravans && c.lots > 0 && c.lots <= NPC.lots, JSON.stringify(c));
  const s = await t.store.stats();
  assertEquals([Number(s.players), Number(s.active_day)], [1, 1], "в отчётах только люди");
  assertEquals((await t.store.activeIds(7)).ids, [A]);
  assertEquals((await t.store.notifyPage(0, 500)).map((x) => x.p.id), [A]);
  assertEquals((await t.db.query("select num from eltar.players where id = $1", [A])).rows, [{ num: 1 }]);
  assert((await t.store.guildTop(10)).length >= 3);
  assert(t.vk.calls.every((x) => !isNpc(Number(x.params.peer_id))), "ботам ничего не шлём");
  assert(!(await t.db.query("select 1 from eltar.gold_flow_by where player_id >= 1999000000")).rows.length, "золото ботов не в учёте");
  await t.store.goldReport();
  // арена
  await t.press(A, { a: "arena" });
  const foe = kbPayloads(t.vk.calls.filter((x) => /send$|edit$/.test(x.method)).at(-1)!.params).find((p) => p.a === "arF")!;
  assert(isNpc(foe.t));
  // дуэль за честь - сразу
  const bot = NPC.from + 60;
  await t.press(A, { a: "dlI", t: bot, s: 100 });
  assertEquals((await t.store.getPlayer(A))!.data.dl, undefined);
  t.vk.reset();
  await t.press(A, { a: "dlI", t: bot, s: 0 });
  assert(any(t, /Победа за/) && any(t, /принимает ваш вызов/));
  // дружба, письмо, поход вдвоём
  await t.press(A, { a: "frQ", t: bot });
  assert((await t.store.getPlayer(A))!.data.fr!.includes(bot));
  await t.press(A, { a: "duA", t: bot });
  assert(any(t, /Поход вдвоём[\s\S]*раунд|Пришлось отступить/));
  t.advance(60_000);
  await t.msg(A, `лс ${NPC.num + 60} привет`);
  assert(any(t, /отвечает:\n«/));
  // подарки и переводы - только людям
  const gold = (await t.store.getPlayer(A))!.gold;
  t.vk.reset();
  await t.msg(A, `перевести ${NPC.num + 60} 500`);
  assert(any(t, /Это странник Эльтара/));
  assertEquals((await t.store.getPlayer(A))!.gold, gold);
  await t.msg(A, `профиль ${NPC.num + 60}`);
  assertMatch(t.vk.sent().at(-1)!, /этим героем управляет сама игра/);
  await t.db.close();
});

Deno.test("призы сезона и сила босса гильдии - по людям", async () => {
  const t = await makeBot({ start: T0, npc: true });
  await make(t);
  for (let i = 0; i < 3; i++) await t.bot.tick();
  await t.db.query("update eltar.players set data = data || '{\"sid\": 5, \"sp\": 900}' where id >= 1999000000");
  await t.db.query("update eltar.players set data = data || '{\"sid\": 5, \"sp\": 10}' where id = $1", [A]);
  assertEquals((await t.store.seasonClose(5, [30, 20]))!.map((x) => [x.id, x.rank]), [[A, 1]]);
  await t.db.close();
});
