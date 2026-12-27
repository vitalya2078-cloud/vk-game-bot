// Цитаты: свой список у каждого, карточка один раз, листание, права, личка.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, localAssets, makeBot } from "./harness.ts";

const X = 2_000_000_071, Y = 2_000_000_072, A = 971, B = 972, C = 973, D = 974;
const back = localAssets();
Deno.test("цитаты: списки, листание, права и личка", async () => {
  const t = await makeBot({ named: true, start: Date.now() });
  t.vk.chatAdmins = [D];
  for (const p of [X, Y]) for (const u of [A, B, C, D]) await t.msg(u, "привет", { peer_id: p });
  const say = async (u: number, w: string, x: Record<string, unknown> = {}, peer = X) => { t.vk.reset(); t.advance(5000); await t.msg(u, w, { peer_id: peer, ...x }); return t.vk.out().at(-1) as any; };
  const re = (u: number, text: string) => ({ reply_message: { from_id: u, text } });
  const press = async (u: number, k: string, v: any, peer = X) => { const p = kbPayloads(v).find((x) => x.m === "qt" && x.k === k)!; t.vk.reset(); t.advance(3000); await t.press(u, p, peer, 70); return t.vk.calls.findLast((c) => c.method === "messages.edit")?.params as any; };
  let v = await say(B, "цитата", re(A, "Я не опоздал, это вы рано"));
  assertMatch(v.message, /Записал в цитаты/); assertMatch(String(v.attachment), /^photo/);
  await say(B, "цитата", { fwd_messages: [{ from_id: A, text: "Раз" }, { from_id: A, text: "два" }] });
  await say(A, "в цитаты", re(B, "Чай остыл, а я нет"));
  await say(B, "цитата", re(A, "Из другой беседы"), Y);
  assertEquals((await t.db.query<any>("select body from eltar.chat_quotes order by id")).rows.map((r) => r.body), ["Я не опоздал, это вы рано", "Раз два", "Чай остыл, а я нет", "Из другой беседы"]);
  // свой список, без повторного рисования
  const n = t.uploads.length;
  v = await say(A, "мои цитаты");
  assertMatch(v.message, /Цитаты: .*\n1 из 2$/); assertMatch(String(v.attachment), /^photo/);
  let e = await press(C, "s", v);
  assertMatch(e.message, /2 из 2|1 из 2/); assert(e.attachment);
  assertEquals(t.uploads.length, n);
  // чужой: ответом без «Эль», вся беседа, наугад
  assertMatch((await say(C, "цитаты", re(B, "привет"))).message, /1 из 1/);
  assertMatch((await say(C, "Эль, цитаты")).message, /Цитаты беседы\n1 из 3/);
  assertMatch((await say(C, "случайная цитата")).message, /Цитата беседы/);
  assertMatch((await say(C, "мои цитаты")).message, /цитат пока нет/);
  await t.bot.chat.extra.setExt(X, { loose: false }); t.vk.reset(); t.advance(600_000); await t.msg(C, "цитаты", { peer_id: X }); assert(!t.vk.out().some((x: any) => x.message.includes("Цитаты беседы")));
  // личка: свои изо всех бесед, чужие по кнопке не открыть
  v = await say(A, "мои цитаты", {}, A);
  assertMatch(v.message, /Мои цитаты\n1 из 3/);
  t.vk.reset(); await t.press(C, { a: "pk", m: "qt", k: "s", i: 0, w: A }, C, 71);
  assertMatch(JSON.stringify(t.vk.calls), /Ваших цитат пока нет/);
  // убрать: посторонний не может, автор и админ могут
  v = await say(C, "цитаты", re(A, "привет"));
  await press(C, "d", v); assertEquals((await t.db.query("select 1 from eltar.chat_quotes")).rows.length, 4);
  await press(A, "d", v); assertEquals((await t.db.query("select 1 from eltar.chat_quotes")).rows.length, 3);
  v = await say(C, "цитаты", re(B, "привет"));
  await press(D, "d", v); assertEquals((await t.db.query("select 1 from eltar.chat_quotes")).rows.length, 2);
  // отказы
  assertMatch((await say(A, "цитата", re(A, "сам себя"))).message, /Себя не цитируют/);
  assertMatch((await say(A, "цитата", re(B, "😀😀😀"))).message, /одни смайлики/);
  // картинки выключены - словами
  await t.store.chatExt(X, { mem: false }); t.bot.chat.extra.remember(X, (await t.store.chat(X)).ext);
  v = await say(C, "цитаты", re(A, "привет"));
  assertMatch(v.message, /Я не опоздал/); assert(!v.attachment); assertNotMatch(v.message, /—|undefined/);
  await t.db.close(); back();
});
