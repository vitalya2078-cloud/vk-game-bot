import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { NEAR, WIN } from "../supabase/functions/eltar/glue.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_093, A = 731, B = 732;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, u: number, text: string, to?: number) => t.msg(u, text, { peer_id: CHAT, ...(to ? { reply_message: { from_id: to } } : {}) });
const out = (t: T) => t.vk.out().at(-1)!;
const sp = async (t: T, u: number) => (await t.store.sparkGet(CHAT, u, "2000-01-01")).n;
const near = async (t: T) => Number((await t.store.bondGet(CHAT, A, B))?.xp ?? 0);

Deno.test("карточка: «стата», «искры», «реп» и «Эль, я» - один экран", async () => {
  const t = await makeBot();
  await say(t, B, "привет всем");
  for (const w of ["стата", "искры", "реп", "Эль, я"]) {
    await say(t, B, w);
    assertMatch(out(t).message, /📇[\s\S]*Всего: \d+\n[\s\S]*🏡 В беседе\n[^\n]*место\n[\s\S]*🎇 Искры: 1\n/, w);
  }
  const before = t.vk.calls.length;
  await say(t, B, "я");
  assert(!t.vk.calls.slice(before).some((c) => c.method === "messages.send"), "просто «я» в разговоре не команда");
  await say(t, A, "искры", B);
  assertMatch(out(t).message, /Искры: 1[\s\S]*id732/);
  assert(!out(t).message.includes("До «"), "подсказки только себе");
  await t.db.close();
});

Deno.test("искры за игры и общая шкала отношений: спасибо, РП, предел дня", async () => {
  const t = await makeBot();
  await say(t, B, "привет всем");
  await say(t, A, "привет всем");
  await t.db.exec("update eltar.chat_members set msgs = 9");
  await say(t, A, "спасибо", B);
  assertEquals(await sp(t, B), 1 + WIN.thanks);
  assertEquals(await near(t), NEAR.thanks);
  await say(t, A, "рп обнять", B);
  await new Promise((r) => setTimeout(r, 200));
  assertEquals(await near(t), NEAR.thanks + NEAR.rp);
  assertEquals(await t.store.bondAct(CHAT, B, A, 100, "2030-01-01", 30), 30);
  assertEquals(await t.store.bondAct(CHAT, A, B, 100, "2030-01-01", 30), 0);
  assertEquals(await t.store.bondAct(CHAT, A, A, 100, "2030-01-01", 30), 0);
  assertEquals(await t.store.sparkWin(CHAT, A, 50, "2030-01-01", 60), 50);
  assertEquals(await t.store.sparkWin(CHAT, A, 50, "2030-01-01", 60), 10);
  assertEquals(await t.store.sparkWin(CHAT, A, 50, "2030-01-01", 60), 0);
  assertEquals(await t.store.sparkWin(CHAT, A, 5, "2030-01-02", 60), 5);
  await t.db.close();
});

Deno.test("дом беседы и вкладки недели", async () => {
  const t = await makeBot();
  await say(t, A, "привет всем");
  await say(t, A, "дом беседы");
  assertMatch(out(t).message, /🏡 Дом беседы[\s\S]*Застава: 1 уровень[\s\S]*голоден[\s\S]*Казна: 0[\s\S]*Бинго недели: 0 из 9/);
  const p = kbPayloads(out(t));
  for (const x of ["fort", "pet"]) assert(p.some((q) => q.k === x), x);
  assert(p.some((q) => q.a === "isB"));
  for (const w of ["итоги", "летопись", "звания", "газета"]) {
    await say(t, A, `Эль, ${w}`);
    const k = kbPayloads(out(t));
    assert(k.some((q) => q.a === "npG") && ["saga", "wkN", "ttl"].every((x) => k.some((q) => q.k === x)), w);
  }
  await t.press(A, { a: "cgm", k: "ttlP" }, CHAT);
  await t.press(A, { a: "hb" }, CHAT);
  await t.db.close();
});
