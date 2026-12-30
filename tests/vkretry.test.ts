// ВК молчит: повторяем то, что нельзя сделать дважды, и только один раз.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { repeatable, VK_WAIT, VkClient } from "../supabase/functions/eltar/vk.ts";
import { tapCode } from "../supabase/functions/eltar/tap.ts";

const body = (p: Record<string, string>) => new URLSearchParams(p);

Deno.test("повтор: какие запросы можно послать второй раз", () => {
  assert(repeatable("messages.send", body({ random_id: "5" })));
  assert(!repeatable("messages.send", body({})) && !repeatable("messages.send", body({ random_id: "0" })));
  for (const m of ["messages.edit", "messages.sendMessageEventAnswer", "messages.getConversationsById", "users.get"]) assert(repeatable(m, body({})), m);
  for (const m of ["wall.post", "photos.saveMessagesPhoto", "messages.removeChatUser", "polls.create"]) assert(!repeatable(m, body({})), m);
  const t = { peer: 1, answer: { event_id: "e" }, leads: [], send: { random_id: 7, message: "а" }, edit: { message: "а" }, cmid: 3, drop: 0 };
  assert(repeatable("execute", body({ code: tapCode(t) })));
  assert(repeatable("execute", body({ code: tapCode({ ...t, edit: null, leads: [{ random_id: 8 }] }) })));
  assert(!repeatable("execute", body({ code: tapCode({ ...t, leads: [{ random_id: 8 }] }) })), "письма перед правкой");
  assert(!repeatable("execute", body({ code: tapCode({ ...t, send: { message: "а" } }) })), "без номера");
  assert(!repeatable("execute", body({ code: 'return API.wall.post({"message":"x"});' })));
});

Deno.test("повтор: сервер молчит один раз, два раза, и на том, что повторять нельзя", async () => {
  const seen: string[] = [], keep: Promise<unknown>[] = [], old = { ...VK_WAIT };
  let mute = 1;
  const srv = Deno.serve({ port: 0, onListen() {} }, async (r) => {
    seen.push(await r.text());
    if (mute-- > 0) { const p = new Promise((ok) => setTimeout(ok, 400)); keep.push(p); await p; }
    return Response.json({ response: 77 });
  });
  Object.assign(VK_WAIT, { first: 100, second: 150, third: 180, once: 200 });
  try {
    const vk = new VkClient("ключ", "5.199", `http://127.0.0.1:${srv.addr.port}`);
    assertEquals(await vk.call("messages.send", { random_id: 9, message: "привет" }), 77);
    assertEquals(seen.length, 2);
    assertEquals(seen[0], seen[1], "тот же номер сообщения");
    mute = 5;
    seen.length = 0;
    await assertRejects(() => vk.call("messages.send", { random_id: 9 }));
    assertEquals(seen.length, 3, "сообщение пробуем трижды");
    assertEquals(new Set(seen).size, 1, "тот же номер сообщения");
    mute = 5;
    seen.length = 0;
    await assertRejects(() => vk.call("messages.edit", { message_id: 9 }));
    assertEquals(seen.length, 2, "правку - дважды");
    mute = 5;
    seen.length = 0;
    await assertRejects(() => vk.call("wall.post", { message: "x" }));
    assertEquals(seen.length, 1);
  } finally {
    Object.assign(VK_WAIT, old);
    await Promise.all(keep);
    await srv.shutdown();
  }
});

Deno.test("повтор: один вход ВК повис - следующая попытка идёт в другой, и он запоминается", async () => {
  const old = globalThis.fetch, seen: string[] = [];
  globalThis.fetch = ((u: string) => {
    seen.push(new URL(u).host);
    return u.includes("api.vk.com") ? Promise.reject(new DOMException("Signal timed out.", "TimeoutError")) : Promise.resolve(Response.json({ response: 5 }));
  }) as typeof fetch;
  try {
    const vk = new VkClient("ключ");
    assertEquals(await vk.call("messages.send", { random_id: 3, message: "а" }), 5);
    assertEquals(await vk.call("messages.edit", { message: "а" }), 5);
    assertEquals(seen, ["api.vk.com", "api.vk.ru", "api.vk.ru"]);
  } finally {
    globalThis.fetch = old;
  }
});
