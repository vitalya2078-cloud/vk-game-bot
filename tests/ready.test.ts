// Весть о выполненном: приходит один раз, сама, с кнопкой, которая сразу отдаёт награду.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { newPlayerData, Player } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { mskDay, NOTICE_GO, QUEST_BONUS_GEMS, questReward } from "../supabase/functions/eltar/progress.ts";
import { contracts } from "../supabase/functions/eltar/life.ts";
import { QUESTS } from "../supabase/functions/eltar/meta.ts";

const T0 = Date.UTC(2026, 11, 23, 9), A = 911, DAY = 86_400_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const get = async (t: T) => (await t.store.getPlayer(A))!;
const sent = (t: T, from = 0) => t.vk.calls.slice(from).filter((c) => c.method === "messages.send").map((c) => c.params);
const notes = (t: T, from = 0) => sent(t, from).filter((p) => /выполнен[оа]?!/.test(String(p.message)));
async function make(q: unknown[], extra: Record<string, unknown> = {}) {
  const t = await makeBot({ start: T0 });
  await t.store.createPlayer(A, "Герой", "warrior", 100_000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0, q: { day: mskDay(T0), list: q }, ...extra } as Player["data"]);
  await t.db.query("update eltar.players set level = 40 where id = $1", [A]);
  return t;
}
const fish = { id: "fish", need: 1, base: 0 }, forge = { id: "forge", need: 2, base: 0 };
const add = (t: T, c: Record<string, number>) => t.bot["mutate"](A, (p: Player) => { p.data.c = { ...p.data.c, ...c }; });

Deno.test("задание выполнено: весть одна, после ответа на само действие, кнопка сразу отдаёт награду", async () => {
  const t = await make([fish, forge]);
  await add(t, { fish: 1 });
  await t.press(A, { a: "hero" });
  assertEquals(notes(t).length, 1);
  const n = notes(t)[0];
  assertMatch(n.message, /📜 Задание дня выполнено!/);
  assertMatch(n.message, new RegExp(QUESTS.find((x) => x.id === "fish")!.text(1)));
  assertMatch(n.message, /Осталось заданий на сегодня: 1/);
  assertEquals(kbPayloads(n), [{ a: "rw" }]);
  assertEquals(t.vk.calls.filter((c) => /messages\.(send|edit)$/.test(c.method)).at(-1)!.params.message, n.message, "весть последняя");
  await t.press(A, { a: "hero" });
  assertEquals(notes(t).length, 1, "второй раз не приходит");
  const was = await get(t), kbs = was.data.kbs;
  await t.press(A, { a: "rw" });
  const p = await get(t);
  assertEquals(p.gold - was.gold, questReward(40).gold);
  assert(p.data.q!.list[0].done && !p.data.q!.list[1].done);
  assertEquals(p.data.kbs, kbs, "нижние кнопки не прыгают");
  await t.press(A, { a: "rw" });
  assertEquals((await get(t)).gold, p.gold, "дважды не забрать");
  await t.db.close();
});

Deno.test("готово несколько дел: одна весть, одна кнопка забирает всё; письмо ведёт к ответу", async () => {
  const t = await make([fish, forge]);
  await add(t, { fish: 1, forge: 2 });
  await t.bot["mutate"](A, (p: Player) => {
    const c = contracts(p, T0).l[0];
    c.n = c.need;
  });
  await t.press(A, { a: "hero" });
  assertEquals(notes(t).length, 1);
  assertMatch(notes(t)[0].message, /Контракт выполнен!/);
  assertEquals(kbPayloads(notes(t)[0]), [{ a: "rw" }]);
  const was = await get(t);
  await t.press(A, { a: "rw" });
  const p = await get(t);
  assert(p.data.q!.list.every((x) => x.done) && p.data.ct!.l[0].d === 1);
  assertEquals(p.data.mats.stone ?? 0, (was.data.mats.stone ?? 0) + 1);
  assert(p.gems >= was.gems + QUEST_BONUS_GEMS);
  await t.db.close();
});

Deno.test("задания считаются с первого дела дня, даже если их не открывали; за чужой день не платят", async () => {
  const t = await make([fish]);
  await add(t, { fish: 1 });
  t.advance(DAY);
  await t.press(A, { a: "hero" });
  const p = await get(t);
  assertEquals(p.data.q!.day, mskDay(T0 + DAY));
  assertEquals(p.data.q!.list.length, 3);
  await t.press(A, { a: "rw" });
  assertEquals((await get(t)).gold, p.gold);
  await t.db.close();
});

Deno.test("фоновое дело: отключившему уведомления весть не шлём; напоминания приходят с кнопками", async () => {
  const t = await make([fish], { noN: true });
  await t.bot["mutate"](A, (p: Player) => { p.data.c = { ...p.data.c, fish: 1 }; }, true);
  await t.bot["readyFlush"]();
  assertEquals(notes(t).length, 0);
  await t.db.query("update eltar.players set data = data - 'noN' || jsonb_build_object('gather', jsonb_build_object('kind', 'herb', 'h', 1, 'end', $2::bigint)) where id = $1", [A, T0 - 1000]);
  await t.bot.tick();
  const n = sent(t).find((p) => /Промысел закончен/.test(p.message))!;
  assert(kbPayloads(n).some((p) => p.a === NOTICE_GO.gather[1].a));
  await t.db.close();
});
