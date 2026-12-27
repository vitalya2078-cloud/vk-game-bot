// Общая анкета: одна на все беседы, только по желанию; возраст; добавка к общему числу сообщений.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";

const C1 = 2000000071, C2 = 2000000072, A = 10, B = 11, ADMIN = 601;

Deno.test("общая анкета: показать везде, своя в беседе важнее, админ убрал - здесь не видно, выключить", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  const say = async (u: number, x: string, peer: number, who = 0) => {
    await t.msg(u, x, { peer_id: peer, ...(who ? { reply_message: { from_id: who, conversation_message_id: 5, text: "" } } : {}) });
    return String(t.vk.out().at(-1)!.message);
  };
  await say(A, "Эль, анкета Аня, Тверь", C1);
  await say(A, "Эль, прозвище Гроза", C1);
  assertMatch(await say(A, "Эль, мой др 20.10.2000", C1), /20\.10, 26 лет/);
  assertNotMatch(await say(B, "Эль, анкета", C2, A), /Тверь/); // без спроса не разносим
  await say(A, "Эль, анкета", C1);
  await t.press(A, kbPayloads(t.vk.out().at(-1)!).find((p) => p.a === "anG" && p.on)!, C1);
  assertMatch(await say(B, "Эль, анкета", C2, A), /Гроза[\s\S]*20\.10, 26 лет[\s\S]*Аня, Тверь/);
  assertMatch(await say(B, "Эль, профиль", C2, A), /Гроза[\s\S]*26 лет[\s\S]*Аня, Тверь/);
  await say(A, "Эль, анкета Здесь другая", C2);
  assertMatch(await say(B, "Эль, анкета", C2, A), /Здесь другая/);
  assertMatch(await say(B, "Эль, анкета", C1, A), /Аня, Тверь/);
  await say(ADMIN, "Эль, удалить анкету", C2, A);
  assertNotMatch(await say(B, "Эль, анкета", C2, A), /Здесь другая|Тверь|Гроза/);
  assertMatch(await say(A, "Эль, анкета только здесь", C1), /Аня, Тверь/);
  assertEquals(await t.store.person(A), null);
  assertMatch(await say(B, "Эль, анкета", C1, A), /Гроза[\s\S]*Аня, Тверь/);
  await t.db.close();
});

Deno.test("вошёл в новую беседу: показать сохранённую анкету или создать новую", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  const join = (peer: number, u: number) => t.msg(ADMIN, "", { peer_id: peer, action: { type: "chat_invite_user", member_id: u } });
  const last = () => t.vk.out().at(-1)!, keys = () => kbPayloads(last()).map((p) => p.a);
  await join(C1, B);
  assert(!keys().includes("anU") && keys().includes("anq"));
  await t.press(B, { a: "anU" }, C1);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /пока нет/);
  await t.msg(A, "Эль, анкета Аня, Тверь", { peer_id: C1 });
  await join(C2, A);
  assertMatch(String(last().message), /анкета сохранилась/);
  assertNotMatch(String(last().message), /Тверь/); // показывает только сам человек
  assertEquals(keys().slice(0, 2), ["anU", "anq"]);
  await t.press(A, { a: "anU" }, C2);
  assertMatch(String(last().message), /📜 [\s\S]*О себе\nАня, Тверь/);
  assertNotMatch(String(last().message), /Кнопки для|Можно показывать/);
  assertEquals((await t.store.chatMember(C2, A)).about, "Аня, Тверь");
  await t.db.close();
});

Deno.test("добавка сообщений: видна в общем числе, топ беседы её не знает", async () => {
  const t = await makeBot();
  await t.msg(A, "привет", { peer_id: C1 });
  await t.db.query("insert into eltar.people (user_id, plus) values ($1, 1000)", [A]);
  await t.msg(A, "Эль, профиль", { peer_id: C1 });
  assertMatch(String(t.vk.out().at(-1)!.message), /Всего: 2\nВо всех беседах: 1.?002/);
  assert((await t.store.chatTop(C1, "msgs"))[0].msgs < 10);
  await t.db.close();
});
