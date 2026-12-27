// Уровни доступа к боту: создатель главный, админам ВК ранг можно менять, без создателя всё по-старому.
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";

const CHAT = 2000000001, BOSS = 1, ADM = 2, ADM2 = 3, U = 10;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async (owner = BOSS) => {
  const t = await makeBot({ owner: 900 });
  t.vk.chatAdmins = [BOSS, ADM, ADM2];
  t.vk.chatOwner = owner;
  for (const u of [BOSS, ADM, ADM2, U]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.bot.chat.refreshAdmins(CHAT);
  return t;
};
const say = (t: T, u: number, text: string, from?: number) => t.msg(u, text, { peer_id: CHAT, ...(from ? { reply_message: { from_id: from, text: "x" } } : {}) });
const rank = async (t: T, u: number) => (await t.bot.chat.perms(CHAT, u)).rank;
const all = (t: T) => t.vk.out().map((x: any) => x.message).join("\n");

Deno.test("создатель пятый, админы ВК четвёртые; создатель меняет им ранг, и права меняются", async () => {
  const t = await make();
  assertEquals([await rank(t, BOSS), await rank(t, ADM), await rank(t, U)], [5, 4, 0]);
  await say(t, ADM, "Эль, правила Не шумим");
  assertEquals((await t.store.chat(CHAT)).rules, "Не шумим");
  await say(t, BOSS, "понизить 1", ADM);
  assertEquals(await rank(t, ADM), 1);
  assertMatch(all(t), /Права админа в самом ВК остаются/);
  await say(t, ADM, "Эль, правила Шумим");
  assertEquals((await t.store.chat(CHAT)).rules, "Не шумим");
  await say(t, ADM, "мут 5м", U);
  assertEquals(!!(await t.store.chatMember(CHAT, U)).muted_until, true);
  await say(t, BOSS, "снять ранг", ADM);
  assertEquals(await rank(t, ADM), 0);
  await say(t, BOSS, "Эль, состав");
  assertMatch(all(t), /создатель[\s\S]*Админы ВК без прав в боте/);
  await t.db.close();
});

Deno.test("равных и старших не трогают; пятый ранг даёт только создатель", async () => {
  const t = await make();
  await say(t, ADM, "понизить 1", ADM2);
  assertEquals(await rank(t, ADM2), 4);
  await say(t, ADM, "понизить 1", BOSS);
  assertEquals(await rank(t, BOSS), 5);
  await say(t, ADM, "повысить 5", U);
  assertEquals(await rank(t, U), 0);
  assertMatch(all(t), /Пятый ранг даёт только создатель/);
  await say(t, ADM, "ранг 3", U);
  assertEquals(await rank(t, U), 3);
  await say(t, BOSS, "повысить 5", U);
  assertEquals(await rank(t, U), 5);
  await say(t, U, "ранг 5", ADM); // доверенный не раздаёт пятый
  assertEquals(await rank(t, ADM), 4);
  await say(t, U, "ранг 2", ADM);
  assertEquals(await rank(t, ADM), 2);
  await say(t, BOSS, "снять ранг", U);
  assertEquals(await rank(t, U), 0);
  await say(t, BOSS, "мут 5м", ADM); // ВК не даёт трогать админа
  assertEquals(!!(await t.store.chatMember(CHAT, ADM)).muted_until, false);
  await t.db.close();
});

Deno.test("создателя в беседе нет: админы ВК главные, как раньше", async () => {
  const t = await make(0);
  assertEquals([await rank(t, BOSS), await rank(t, ADM)], [5, 5]);
  await say(t, BOSS, "понизить 1", ADM);
  assertEquals(await rank(t, ADM), 5);
  await t.db.close();
  const x = await make();
  x.vk.chatAdmins = [ADM, ADM2]; // создатель вышел
  await x.bot.chat.refreshAdmins(CHAT);
  assertEquals([await rank(x, ADM), await rank(x, BOSS)], [5, 0]);
  await x.db.close();
});
