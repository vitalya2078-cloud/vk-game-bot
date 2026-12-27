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

Deno.test("смена ранга: в ответе кто, с какого на какой и что стало доступно; «мдк» и «+ник» без имени", async () => {
  const t = await makeBot({ named: true }), P = 2_000_000_077;
  t.vk.chatAdmins = [1, 2];
  t.vk.chatOwner = 1;
  const say = async (u: number, w: string, to?: number) => {
    t.vk.reset(); t.advance(3600_000);
    await t.msg(u, w, { peer_id: P, ...(to ? { reply_message: { from_id: to, text: "х" } } : {}) });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  for (const u of [1, 2, 3]) await say(u, "привет");
  assertMatch(await say(1, "Повысить 4", 2), /\[id2\|[^\]]+\] уже администратор бота \(ранг 4\)\.\n\nДоступно:\n⚖ Порядок: мут, варны[\s\S]*ранги до 3/);
  assertMatch(await say(1, "повысить 2", 3), /⬆ Ранг повышен\n\n🛡 \[id3\|[^\]]+\] теперь модератор \(ранг 2\)\nРаньше: участник \(ранг 0\)\n\nТеперь доступно:\n⚖ Порядок/);
  const up = await say(1, "повысить", 3);
  assertMatch(up, /Раньше: модератор \(ранг 2\)\n\nДобавилось:\n⚙ Беседа: название\n🎖 Люди: награды\n🌐/);
  assertMatch(await say(1, "понизить", 3), /⬇ Ранг понижен[\s\S]*Больше недоступно:\n⚙ Беседа: название/);
  assertMatch(await say(1, "снять ранг", 3), /больше не в составе модерации[\s\S]*Больше недоступно/);
  assertMatch(await say(2, "Мдк"), /Что вам доступно/);
  assertMatch(await say(3, "+ник Лис"), /Лис/);
  assertMatch(await say(1, "+название Дом"), /Новое название/);
  assertEquals(await say(3, "ники"), "🗣 Чтобы не встревать в разговор, на простые слова я теперь отвечаю по имени: «Эль, прозвища».\n\nМодерация, репутация и РП работают как раньше. Админ может вернуть всё в настройках: «Общение», «Отклик».");
  await t.db.close();
});
