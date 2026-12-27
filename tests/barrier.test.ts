// Дуэль у барьера: вызов ответом, ходы по очереди, прицел, осечка, сдача, время, реванш; герой не нужен
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { chance, GUN } from "../supabase/functions/eltar/barrier.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const A = 8201, B = 8202, C = 8203, X = 2_000_000_091;
async function start(seed = 3) {
  const t = await makeBot({ named: true, seed });
  for (const u of [A, B, C]) await t.msg(u, "привет", { peer_id: X });
  // deno-lint-ignore no-explicit-any
  const say = async (u: number, w: string, to = 0) => { t.vk.reset(); t.advance(5000); await t.msg(u, w, { peer_id: X, ...(to ? { reply_message: { from_id: to, text: "эй" } } : {}) }); return t.vk.out().map((x: any) => String(x.message)).join("\n"); };
  // deno-lint-ignore no-explicit-any
  const last = (): any => t.vk.calls.filter((c) => c.params.message !== undefined).at(-1)?.params;
  const row = async () => (await t.store.tblGet(X, "gun")) as { id: number; state: { p: number[]; ok?: boolean; a: number[]; t: number; n: number } } | null;
  const press = async (u: number, k: string) => { t.vk.reset(); t.advance(2000); await t.press(u, { a: "pk", m: "gun", k, i: (await row())!.id }, X); return JSON.stringify(t.vk.calls.map((c) => c.params)); };
  return { t, say, last, row, press };
}

Deno.test("дуэль: вызов ответом, принимает только вызванный, ходы строго по очереди, прошлая карточка исчезает", async () => {
  const { t, say, last, row, press } = await start();
  assertMatch(await say(A, "Дуэль"), /Кого вызываем/);
  assertMatch(await say(A, "Дуэль", B), /Вызов на дуэль[\s\S]*бросает перчатку[\s\S]*выйдете к барьеру/);
  assertEquals(kbPayloads(last()).map((p) => p.k), ["y", "n"]);
  assertMatch(await say(C, "дуэль", A), /уже стоят двое/);
  assertMatch(await press(C, "y"), /чужая дуэль/);
  assertMatch(await press(A, "y"), /кого вызвали/);
  assertMatch(await say(B, "дуэль да"), /Перчатка поднята[\s\S]*первый ход за[\s\S]*Прицел:/);
  assert(t.vk.calls.some((c) => c.method === "messages.delete"), "вызов убран");
  let s = (await row())!.state;
  const one = s.p[s.t], two = s.p[1 - s.t];
  assertMatch(await press(two, "s"), /ход соперника/);
  assertMatch(await press(one, "d"), /сбивать нечего/);
  await press(one, "a");
  assertEquals([(await row())!.state.a[one === A ? 0 : 1], (await row())!.state.p[(await row())!.state.t]], [1, two]);
  assertMatch(last().message, /●○○/);
  assertNotMatch(last().message, /[—–]| - |геро|undefined|\{/);
  // до конца: кто-то побеждает, победы посчитаны, реванш начинает новый вызов
  for (let i = 0; i < 60 && (await row()); i++) { s = (await row())!.state; await press(s.p[s.t], "s"); }
  assertEquals(await row(), null);
  assertMatch(last().message, /🏆 Победа: [\s\S]*За всё время: 1 победа, 0 поражений/);
  const r = kbPayloads(last())[0];
  await t.press(C, r, X); assertEquals(await row(), null);
  await t.press(B, r, X); assertEquals((await row())!.state.p, [B, A]);
  await t.db.close();
});

Deno.test("дуэль: отказ, сдача, молчание, вызов без ответа; обычные слова не трогает", async () => {
  const { t, say, last, row, press } = await start(11);
  await say(A, "дуэль", B);
  await press(B, "n");
  assertMatch(last().message, /выбирает чай/); assertEquals(await row(), null);
  assertMatch(await say(A, "дуэль", B), /через минуту/);
  t.advance(60_000); await say(A, "дуэль", B); await press(B, "y"); await press(A, "g");
  assertMatch(last().message, /сдаётся[\s\S]*Победа/);
  // не ходит: проигрыш, но без искр
  t.advance(60_000); await say(A, "дуэль", B); await press(B, "y");
  t.advance((GUN.turn + 1) * 60_000); t.vk.reset(); await t.bot.remindSweep();
  assertMatch(last().message, /не делает ход[\s\S]*Победа/); assertNotMatch(last().message, /🎇/); assertEquals(await row(), null);
  t.advance(60_000); await say(A, "дуэль", B); t.advance((GUN.call + 1) * 60_000); t.vk.reset(); await t.bot.remindSweep();
  assertMatch(last().message, /не отвечает на вызов/);
  t.advance(600_000);
  for (const w of ["выстрел", "целюсь", "дуэль была классная", "сдаюсь"]) assertEquals(await say(C, w), "", w);
  assertMatch(await say(A, "дуэль 100", B), /ответьте человеку просто «дуэль»/);
  assertMatch(await say(A, "дуэль помощь"), /Первое попадание решает/);
  // шансы: прицел помогает, к утру легче всем, но наверняка не бывает
  const g = (a: number, n: number) => chance({ p: [1, 2], a: [a, 0], t: 0, n, l: [] }, 0);
  assertEquals([g(0, 1), g(3, 1), g(0, GUN.late), g(3, GUN.late)], [25, 85, 45, 95]);
  await t.db.close();
});
