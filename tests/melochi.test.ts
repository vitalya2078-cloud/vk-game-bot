// Мелочи новичка: ярмарка внизу с 3 уровня, рыба засчитана только пойманная, один подарок на экране, ковка без руды, короткие списки.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { CALM_STEPS, KB_VER, lowList } from "../supabase/functions/eltar/nav.ts";

const U = 501, T0 = Date.parse("2027-01-12T09:00:00Z");
const fair = { b: "🎄 Ярмарка", a: { a: "ev" } };
const hero = (level: number, data = {}) => ({ level, data: { ot: 1, ...data } }) as any;

Deno.test("Ярмарка внизу с 3 уровня и у новых героев; без праздника помощь до карты", () => {
  const has = (l: number, f?: typeof fair) => lowList(hero(l), f).map((x) => String(x.a.a));
  assertEquals([1, 2, 3, 5, 6, 30].map((l) => has(l, fair).includes("ev")), [false, false, true, true, true, true]);
  assertEquals([1, 3, 5].map((l) => has(l).includes("hlp")), [true, true, true]);
  assert(has(6).includes("find") && lowList(undefined, fair).some((x) => x.a.a === "ev"));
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
