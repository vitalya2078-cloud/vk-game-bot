// Мелочи новичка: нижние кнопки растут с героем, рыба засчитана только пойманная, один подарок на экране, ковка без руды, короткие списки.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { CALM_STEPS, KB_VER, lowList } from "../supabase/functions/eltar/nav.ts";

const U = 501, T0 = Date.parse("2027-01-12T09:00:00Z");
const hero = (level: number, data = {}) => ({ level, data: { ot: 1, ...data } }) as any;

Deno.test("нижние кнопки: у новичка четыре, с 4 уровня десять, последняя - «Всё» или помощь", () => {
  const has = (l: number, d = {}) => lowList(hero(l, d)).map((x) => String(x.a.a));
  assertEquals([1, 2, 3, 4, 30].map((l) => has(l).length), [4, 6, 8, 10, 10]);
  assertEquals([1, 2, 3, 30].map((l) => has(l).at(-1)), ["hlp", "hlp", "find", "find"]);
  assertEquals(lowList(undefined).length, 10);
  assert(!has(30, { calm: 1 }).includes("ev"));
});

Deno.test("первая рыба: сорвалась - не считается, поймана - считается", () => {
  const done = (d: object) => CALM_STEPS[0].done({ level: 1, data: d } as any);
  assertEquals([done({ c: { fish: 3 }, fish: { got: 0 } }), done({ c: { fish: 1 }, fish: { got: 1 } }), done({})], [false, true, false]);
});

Deno.test("один подарок на экране, ковка без руды, «Надеть лучшее» и «Мой улов» короткие", async () => {
  const t = await makeBot({ grow: true, start: T0 });
  await t.store.createPlayer(U, "Аня", "warrior", 5000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0, wins: 1, tut: { n: 0 } } as any);
  const last = () => t.vk.calls.filter((c: { method: string }) => c.method === "messages.send" || c.method === "messages.edit").at(-1)!.params as any;
  await t.press(U, { a: "nx" });
  assertEquals(kbPayloads(last()).filter((p) => p.a === "tut").length, 1);
  assert(!/✅ Шаг «/.test(last().message), last().message);
  await t.db.query("update eltar.players set level = 8, data = jsonb_set(data, '{mats,ore}', '3') || '{\"sn\":8}' where id = $1", [U]);
  await t.press(U, { a: "cgV" });
  assertMatch(last().message, /Не хватает руды: ещё \d+/);
  assert(kbPayloads(last()).some((p) => p.a === "gather") && !kbPayloads(last()).some((p) => p.a === "cgV"));
  await t.db.query("update eltar.players set data = jsonb_set(data, '{mats,ore}', '5000') where id = $1", [U]);
  await t.press(U, { a: "cgV" });
  assert(kbPayloads(last()).some((p) => p.a === "cgV" && p.s));
  await t.press(U, { a: "eqB" });
  assert(!/Надето:/.test(last().message) || !/Надето лучшее/.test(last().message), last().message);
  await t.press(U, { a: "fsR" });
  assertMatch(last().message, /Ждут в реке: \d+ из \d+$/);
  await t.db.close();
});
