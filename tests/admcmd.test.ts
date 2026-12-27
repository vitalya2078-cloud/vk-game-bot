// «Эль, команды администратора» и похожие слова открывают список для админов, а не игры и не молчание.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";

const CHAT = 2000000001;
Deno.test("команды администратора: любыми словами, с запятой и без, без имени тоже", async () => {
  const t = await makeBot({ owner: 900 });
  t.vk.chatAdmins = [1];
  await t.msg(1, "привет", { peer_id: CHAT });
  await t.bot.chat.extra.setExt(CHAT, { loose: null } as any);
  for (const s of ["Эль команды администратора", "Эль, команды администратора", "эль команды админа", "Эль, команды админов", "Эль, админ команды", "Эль, команды модератора", "Эль, команды для админов", "Эль, команды модерации", "команды администратора", "Команды админа"]) {
    t.vk.reset();
    await t.msg(1, s, { peer_id: CHAT });
    assert(t.vk.out().some((x: any) => /🛡 Команды модерации/.test(x.message)), s);
  }
  t.vk.reset();
  await t.msg(1, "Эль, команды беседы", { peer_id: CHAT });
  assertMatch(String(t.vk.last().message), /Команды беседы/);
  t.vk.reset();
  await t.msg(1, "админ команды не слушает", { peer_id: CHAT });
  assertEquals(t.vk.out().length, 0);
  await t.db.close();
});
