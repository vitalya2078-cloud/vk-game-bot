// Обязательная анкета новичка: напоминания, исключение, когда не трогаем.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11, OLD = 12, H = 3_600_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async (v = "k3") => {
  const t = await makeBot({ owner: 900 });
  t.vk.chatAdmins = [ADMIN];
  (t.bot.chat.news as any).now = t.now;
  for (const u of [ADMIN, OLD]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.msg(ADMIN, "Эль, настройки", { peer_id: CHAT });
  await t.press(ADMIN, { a: "ck", k: `v:intro:${v}`, c: CHAT });
  return t;
};
const join = (t: T, u: number) => t.msg(u, "", { peer_id: CHAT, action: { type: "chat_invite_user_by_link", member_id: u } });
const out = (t: T, peer: number) => t.vk.out().filter((x: any) => Number(x.peer_id ?? x.peer_ids) === peer);
const last = (t: T, peer = CHAT) => String(out(t, peer).at(-1)?.message ?? "");
const kicked = (t: T) => t.vk.calls.filter((c: any) => c.method === "messages.removeChatUser").map((c: any) => Number(c.params.member_id));
const sweep = (t: T) => t.bot.chat.warden.sweep();

Deno.test("анкета новичка: три напоминания с кнопкой, потом исключение; старых не трогаем", async () => {
  const t = await make();
  await join(t, A);
  assertMatch(last(t), /Анкета здесь обязательна/);
  assertEquals(await sweep(t), 0);
  t.advance(3 * H);
  assertEquals(await sweep(t), 1);
  assertMatch(last(t), /Расскажите о себе/);
  assert(JSON.stringify(out(t, CHAT).at(-1)).includes("anq"));
  assertEquals(await sweep(t), 0, "второй раз подряд не пишем");
  t.advance(10 * H);
  assertEquals(await sweep(t), 1);
  t.advance(10 * H);
  assertEquals(await sweep(t), 1);
  assertMatch(last(t), /Последнее напоминание[\s\S]*попрощаться/);
  assertEquals(kicked(t), []);
  t.advance(12 * H);
  assertEquals(await sweep(t), 1);
  assertEquals(kicked(t), [A]);
  assertMatch(last(t), /Не рассказали о себе/);
  assertEquals(await sweep(t), 0);
  await t.db.close();
});

Deno.test("анкета новичка: рассказал сам или кнопкой, больше не напоминаем", async () => {
  const t = await make("k2");
  await join(t, A);
  await join(t, B);
  t.advance(3 * H);
  assertEquals(await sweep(t), 2);
  await t.msg(A, "Я Аня, 25 лет, Тверь, люблю кино", { peer_id: CHAT });
  await t.press(B, { a: "anq" }, CHAT);
  await t.msg(B, "котики и чай", { peer_id: CHAT });
  assert((await t.store.chatMember(CHAT, A)).about);
  for (let i = 0; i < 4; i++) { t.advance(13 * H); assertEquals(await sweep(t), 0); }
  assertEquals(kicked(t), []);
  await t.db.close();
});

Deno.test("анкета новичка: вместо исключения зовём админов; команда, права, выключение", async () => {
  const t = await make("a2");
  await join(t, A);
  for (const h of [3, 10, 12]) { t.advance(h * H); await sweep(t); }
  assertEquals(kicked(t), []);
  assertMatch(last(t, ADMIN), /Не заполнили анкету после 2 напоминаний/);
  await t.msg(OLD, "Эль, анкета новичка 3", { peer_id: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.aq?.n, 2);
  await t.msg(ADMIN, "Эль, анкета новичка 3", { peer_id: CHAT });
  assertEquals([(await t.store.chat(CHAT)).ext?.aq?.n, (await t.store.chat(CHAT)).ext?.aq?.k], [3, 1]);
  assertEquals((await t.store.chatMember(CHAT, ADMIN)).about ?? null, null);
  await join(t, B);
  await t.msg(ADMIN, "Эль, анкета новичка выкл", { peer_id: CHAT });
  t.advance(H);
  await t.msg(ADMIN, "Эль, анкета новичка 2", { peer_id: CHAT });
  t.advance(50 * H);
  assertEquals(await sweep(t), 0, "вошёл до включения: не трогаем");
  assertEquals(kicked(t), []);
  await t.db.close();
});

Deno.test("«+о себе» без имени: всё, что дальше, в анкету столбиком", async () => {
  const t = await make();
  await t.bot.chat.extra.setExt(CHAT, { loose: null });
  const about = async (u: number) => (await t.store.chatMember(CHAT, u)).about ?? null;
  await t.msg(A, "+о себе\nОлег\nКраснодар\n30", { peer_id: CHAT });
  assertEquals(await about(A), "Олег\nКраснодар\n30");
  assertMatch(last(t), /записал/);
  await t.msg(A, "+ О себе: Олег, 31", { peer_id: CHAT, reply_message: { from_id: OLD, text: "x" } });
  assertEquals([await about(A), await about(OLD)], ["Олег, 31", null]);
  await t.msg(B, "+о себестоимости", { peer_id: CHAT });
  assertEquals(await about(B), null);
  await t.msg(B, "+о себе", { peer_id: CHAT });
  assertMatch(last(t), /расскажите о себе следующим сообщением/);
  await t.msg(B, "котики и чай", { peer_id: CHAT });
  assertEquals(await about(B), "котики и чай");
  for (const w of ["+анкета", "Анкета", "О себе"]) { // нажал кнопку, а потом написал команду: старый рассказ цел
    await t.press(B, { a: "anq" }, CHAT);
    await t.msg(B, w, { peer_id: CHAT });
    assertEquals(await about(B), "котики и чай");
    assertMatch(last(t), /расскажите о себе следующим сообщением/);
  }
  await t.msg(B, "+о себе\nПаша", { peer_id: CHAT });
  assertEquals(await about(B), "Паша");
  await t.db.close();
});
