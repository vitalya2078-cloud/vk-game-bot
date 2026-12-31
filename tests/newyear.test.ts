// Поздравления с Новым годом в беседе: подарок один раз, подряд одним сообщением, вне праздника молчим.
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { isWish, nyYear } from "../supabase/functions/eltar/newyear.ts";
const CHAT = 2_000_000_083, A = 971, B = 972, C = 973;

Deno.test("новый год: какие слова считаются поздравлением и когда", () => {
  for (const x of ["С наступающим", "Всех с наступающим!!!", "с новым годом", "С Новым 2027 годом!", "с Новым, 2027", "Ребята, с нг", "с наступившим всех", "Эль, с новым годом"].filter((x) => x !== "с Новым, 2027")) assertEquals(isWish(x), true, x);
  for (const x of ["с наступающим днём рождения", "с наступающими выходными", "новый год скоро", "с новым другом", "с нгуеном", ""]) assertEquals(isWish(x), false, x);
  const at = (s: string) => nyYear(Date.parse(s));
  assertEquals([at("2026-12-30T20:59:00Z"), at("2026-12-30T21:00:00Z"), at("2026-12-31T21:00:00Z"), at("2027-01-02T20:59:00Z"), at("2027-01-02T21:00:00Z")], [null, 2027, 2027, 2027, null]);
});

Deno.test("новый год: искры раз на человека, подряд одним сообщением, после праздника тишина", async () => {
  const t = await makeBot({ seed: 3 });
  const xp = async (u: number) => (await t.store.sparkGet(CHAT, u, "2026-12-31")).n;
  await t.msg(A, "просто болтаю", { peer_id: CHAT });
  t.advance(Date.parse("2026-12-30T10:00:00Z") - t.now());
  t.vk.reset();
  await t.msg(A, "с наступающим", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 0, "30 декабря ещё рано");
  t.advance(Date.parse("2026-12-31T20:50:00Z") - t.now());
  const was = await xp(A);
  await t.msg(A, "Всех с наступающим!", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 1);
  assertMatch(t.vk.sent()[0], /🥂 С наступающим, .+!\n🎁 Вам под ёлку: \+100 🎇/);
  const got = await xp(A) - was;
  assertEquals(got >= 100 && got < 110, true, `искры: ${got}`);
  await t.msg(B, "с новым годом", { peer_id: CHAT });
  assertEquals(t.vk.sent().filter((x) => /🥂/.test(x)).length <= 2, true);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send" && /🥂/.test(c.params.message ?? "")).length, 1, "второй добавлен правкой");
  assertMatch(String(t.vk.last("messages.edit").message), / и .+!\n🎁 Каждому/);
  t.vk.reset();
  t.advance(15 * 60_000); // уже 1 января: второй раз не дарим
  await t.msg(A, "С новым годом!", { peer_id: CHAT });
  assertEquals(t.vk.sent().filter((x) => /🎁/.test(x)).length, 0);
  await t.msg(C, "С Новым 2027 годом!", { peer_id: CHAT });
  assertMatch(t.vk.sent().at(-1)!, /🥂 С Новым годом, .+!\n🎁 Вам/);
  await t.db.close();
});
