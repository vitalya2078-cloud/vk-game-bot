import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { warnLead } from "../supabase/functions/eltar/newcomer.ts";

const CHAT = 2_000_000_060, ADMIN = 501, A = 601, B = 602, C = 603;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}) => t.msg(from, text, { peer_id: CHAT, conversation_message_id: 100 + Math.floor(Math.random() * 1e6), ...extra });
const join = (t: T, id: number, by = ADMIN) => t.msg(by, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: id } });
const last = (t: T) => t.vk.last().message as string;
const kicks = (t: T) => t.vk.calls.filter((c: { method: string }) => c.method === "messages.removeChatUser").length;
/** Сдвинуть отметки новичка в прошлое. */
const age = (t: T, id: number, key: string, h: number) => t.db.query(`update eltar.chat_members set ext = ext || jsonb_build_object($1::text, now() - make_interval(hours => $2::int)) where user_id = $3 and ext ? $1::text`, [key, h, id]);
const ext = async (t: T, id: number) => (await t.db.query<{ ext: Record<string, string> }>("select ext from eltar.chat_members where user_id = $1", [id])).rows[0].ext;

Deno.test("новичок: встречаем и без настроек, свой текст, герой; выключенное приветствие молчит", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "привет");
  const n = t.vk.calls.length;
  await join(t, A);
  assertMatch(last(t), /\[id601\|[^\]]+\], с возвращением![\s\S]*По приглашению: \[id501[\s\S]*Расскажите о себе/);
  const dm = t.vk.calls.slice(n).filter((c: any) => c.method === "messages.send" && String(c.params.peer_id) === String(ADMIN));
  assertEquals(dm.length, 1);
  assertMatch(dm[0].params.message as string, /приветствие выкл/);
  await join(t, C);
  assertMatch(last(t), /\[id603\|[^\]]+\], добро пожаловать!/);
  assertEquals(t.vk.calls.slice(n).filter((c: any) => c.method === "messages.send" && String(c.params.peer_id) === String(ADMIN)).length, 1, "админу один раз");
  await say(t, ADMIN, "Эль, приветствие Здравствуй, {имя}!");
  await join(t, A);
  assertMatch(last(t), /Здравствуй, \[id601[\s\S]*По приглашению: \[id501[\s\S]*Героя в Эльтаре пока нет[\s\S]*Сообщений в беседах со мной: 1/);
  assert(kbPayloads(t.vk.last()).some((x) => x.a === "anq"));
  await t.press(B, { a: "cls", c: "mage" });
  await join(t, B, B);
  assertMatch(last(t), /Герой: .*Маг, 1 ур\./);
  assert(!/По приглашению/.test(last(t)), "вошёл сам");
  await say(t, ADMIN, "Эль, карточка новичка выкл");
  await join(t, B);
  assert(!/Герой:/.test(last(t)));
  await say(t, ADMIN, "Эль, приветствие выкл");
  const m = t.vk.calls.length;
  await join(t, B);
  assert(!t.vk.calls.slice(m).some((c: { method: string }) => c.method === "messages.send"), "выключено");
  await t.db.close();
});

Deno.test("анкета: кнопка ждёт одно сообщение, команду не съедает, чужих никого не зовёт", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await t.press(A, { a: "anq" }, CHAT);
  await say(t, A, "Эль, анкета");
  assertMatch(last(t), /ничего о себе не рассказали/);
  await say(t, A, "Аня из Твери, люблю чай [id1|Павел] @all");
  assertMatch(last(t), /записал/);
  await say(t, A, "Просто болтаю");
  await say(t, B, "Эль, анкета", { reply_message: { from_id: A, conversation_message_id: 5 } });
  assertMatch(last(t), /Аня из Твери, люблю чай/);
  assert(!/\[id1\||@all|Просто болтаю/.test(last(t)));
  await say(t, A, "Эль, анкета удалить");
  await t.press(A, { a: "anq" }, CHAT);
  await say(t, A, "отмена");
  await say(t, A, "Эль, анкета");
  assertMatch(last(t), /ничего о себе не рассказали/);
  await t.db.close();
});

Deno.test("автокик тихих: предупреждение, потом кик; кто написал, старые и модерация не тронуты", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "Эль, автокик новичков 7");
  assertMatch(last(t), /администратор/);
  await join(t, C); // вошёл до включения
  await age(t, C, "jn", 24 * 30);
  await say(t, ADMIN, "Эль, автокик новичков 7");
  await join(t, A);
  assertMatch(last(t), /хотя бы одно сообщение за 7 дней/);
  await join(t, B);
  assertEquals(await t.bot.chat.news.sweep(), 0);
  assertEquals((await ext(t, C)).jw, undefined, "срок старым считаем с включения");
  await t.db.query(`update eltar.chats set ext = jsonb_set(ext, '{nk,at}', to_jsonb(now() - interval '60 days'))`);
  await say(t, C, "я тут"); // заговорил
  assertEquals((await ext(t, C)).jn, undefined);
  await age(t, A, "jn", 24 * 6 + 1);
  await age(t, B, "jn", 24 * 6 + 1);
  const k = kicks(t);
  await t.bot.chat.news.sweep();
  assertMatch(last(t), /id601[\s\S]*id602[\s\S]*за сутки/);
  await age(t, A, "jn", 24 * 8);
  await age(t, B, "jn", 24 * 8);
  assertEquals(await t.bot.chat.news.sweep(), 0, "после предупреждения даём сутки, даже если срок уже вышел");
  await say(t, B, "привет всем");
  await age(t, A, "jw", 25);
  assertEquals(await t.bot.chat.news.sweep(), 1);
  assertEquals(kicks(t), k + 1);
  assertEquals(await t.bot.chat.news.sweep(), 0);
  // ранг защищает
  await join(t, B);
  await say(t, ADMIN, "Эль, ранг 1", { reply_message: { from_id: B, conversation_message_id: 5 } });
  await age(t, B, "jn", 24 * 20);
  assertEquals(await t.bot.chat.news.sweep(), 0);
  assertEquals((await ext(t, B)).jn, undefined);
  await say(t, ADMIN, "Эль, автокик новичков выкл");
  await join(t, C);
  await age(t, C, "jn", 24 * 90);
  assertEquals(await t.bot.chat.news.sweep(), 0);
  assertEquals([warnLead(1), warnLead(7)], [43_200_000, 86_400_000]);
  await t.db.close();
});

Deno.test("пульт: срок и карточка переключаются кнопками, только для админа", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "привет");
  await t.press(ADMIN, { a: "ck", k: "nw:quiet", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.nk?.d, 3);
  await t.press(ADMIN, { a: "ck", k: "nw:card", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.card, false);
  await t.press(A, { a: "ck", k: "nw:quiet", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.nk?.d, 3);
  await t.db.close();
});
