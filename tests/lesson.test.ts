// Показательная настройка беседы: команды из базы, только от имени владельца.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
const CHAT = 2_000_000_081, OWNER = 951;

Deno.test("показательная настройка: команда и ответ в беседу, чужому владельцу отказ", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER });
  t.vk.chatAdmins = [OWNER];
  await t.msg(OWNER, "привет", { peer_id: CHAT });
  t.vk.reset();
  const plan = JSON.parse(Deno.env.get("PLAN") ? Deno.readTextFileSync(Deno.env.get("PLAN")!) : '["антимат вкл","правила Не ругаемся","=quick 200","!итог"]') as string[];
  for (const x of plan.filter((x) => !/^!(чисто|правила)/.test(x))) {
    const r = await t.bot.lesson(CHAT, x);
    if (Deno.env.get("PLAN")) console.log(`### ${x.slice(0, 40)} => ${r}\n${t.vk.sent().at(-1)}`);
    else assert(/ок|отправлен/.test(r), `${x}: ${r}`);
  }
  if (!Deno.env.get("PLAN")) {
    const c = await t.store.chat(CHAT);
    assertEquals([c.antimat, c.rules, c.ext?.qq], [true, "Не ругаемся", 200]);
    assert(/^✍ Эль, антимат вкл/.test(t.vk.sent()[0]));
    assertEquals(await t.bot.lesson(OWNER, "антимат выкл"), "не беседа или нет владельца");
  }
  await t.db.close();
  const n = await makeBot({ seed: 3 });
  assertEquals(await n.bot.lesson(CHAT, "антимат вкл"), "не беседа или нет владельца");
  await n.db.close();
});

Deno.test("показательная чистка: убирает всё до своего сообщения, само оно остаётся", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER }), vk = t.vk as unknown as { call: (m: string, p: Record<string, unknown>) => Promise<unknown> }, was = vk.call.bind(vk);
  const live = new Set([3, 90, 150, 200]), locked = new Set([90]);
  const ids = (x: unknown) => String(x).split(",").map(Number);
  vk.call = (m, p) => {
    if (m === "messages.send") return Promise.resolve([{ conversation_message_id: 201 }]);
    if (m === "messages.getByConversationMessageId") return Promise.resolve({ items: ids(p.conversation_message_ids).filter((x) => live.has(x)).map((x) => ({ conversation_message_id: x })) });
    if (m === "messages.delete") {
      if (ids(p.cmids).some((x) => locked.has(x))) return Promise.reject(new Error("нельзя"));
      ids(p.cmids).forEach((x) => live.delete(x));
      return Promise.resolve(1);
    }
    return was(m, p);
  };
  assertEquals(await t.bot.lesson(CHAT, "!чисто"), "убрано 3, осталось 1, последний номер 200, ВК: нельзя");
  await t.db.close();
});
