// Чёрный список бота: кому нельзя добавлять бота в беседы.
import { assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { pagesOf } from "../supabase/functions/eltar/blacklist.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

const O = 7001, BAD = 200001945534, OK = 7003, C = 2_000_000_009;

Deno.test("ссылки и короткие имена разбираются", () => {
  assertEquals(pagesOf("https://vk.ru/id200001945534\nhttps://vk.ru/cocucy4ka_01"), ["200001945534", "cocucy4ka_01"]);
  assertEquals(pagesOf("[id77|Имя] @petya_1 id123456"), ["77", "petya_1", "123456"]);
});

Deno.test("человек из чёрного списка не может добавить бота, остальные могут", async () => {
  const t = await makeBot({ owner: O, seed: 5 });
  for (const u of [O, OK]) await t.store.createPlayer(u, `И${u}`, "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  const say = async (u: number, s: string) => { t.vk.reset(); t.advance(3000); await t.msg(u, s); return String(t.vk.last()?.message ?? ""); };
  const invite = async (u: number) => { t.vk.reset(); await t.msg(u, "", { peer_id: C, action: { type: "chat_invite_user", member_id: -777 } }); return t.vk.calls.filter((c) => c.method === "messages.removeChatUser" && c.params.member_id === -777 && c.params.chat_id === 9).length; };
  const all = () => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  await say(OK, `добавь в черный список https://vk.ru/id${BAD}`);
  assertEquals(await t.store.kvGet("bl"), null);
  assertMatch(await say(O, "добавь в чёрный список"), /Кого\?/);
  assertMatch(await say(O, `Добавь в чёрный список https://vk.ru/id${BAD}`), /200001945534/);
  assertMatch(await say(O, "черный список"), /: 1\n[^]*200001945534/);
  assertEquals(await invite(BAD), 1);
  assertMatch(all(), /другой участник/);
  assertNotMatch(all(), /Летописец/);
  t.vk.reset();
  await t.msg(BAD, "Эль, помощь", { peer_id: C });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  assertEquals(await invite(OK), 0);
  assertEquals((await t.store.chat(C)).ext?.shut, undefined);
  t.vk.reset();
  await t.msg(OK, "Эль, помощь", { peer_id: C });
  assertEquals(t.vk.calls.some((c) => c.method === "messages.send"), true);
  assertMatch(await say(O, `убери из черного списка https://vk.ru/id${BAD}`), /Убраны/);
  assertEquals(await invite(BAD), 0);
  const url = `https://vk.ru/id${BAD}`, has = async () => (await t.store.kvGet("bl") ?? "").includes(String(BAD));
  for (const [on, off] of [["добавить в чс", "убрать из чс"], ["В ЧС", "удалить из чс"], ["+чс", "-чс"], ["кинь в чс", "- чс"], ["занести в черный список", "убери из чс"]]) {
    await say(O, `${on} ${url}`);
    assertEquals(await has(), true, on);
    assertMatch(await say(O, "чс"), /список бота: 1/);
    await say(O, `${off} ${url}`);
    assertEquals(await has(), false, off);
  }
  await say(O, `${url} в чс`);
  assertEquals(await has(), true);
  await t.db.close();
});
