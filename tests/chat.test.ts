import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { humanMinutes, parseDuration, repOf } from "../supabase/functions/eltar/chat.ts";

const CHAT = 2_000_000_010;
const ADMIN = 501, A = 601, B = 602, C = 603;
const say = (t: Awaited<ReturnType<typeof makeBot>>, from: number, text: string, extra: Record<string, unknown> = {}) =>
  t.msg(from, text, { peer_id: CHAT, conversation_message_id: Math.floor(Math.random() * 1e6), ...extra });
const reply = (to: number) => ({ reply_message: { from_id: to } });
const lastText = (t: Awaited<ReturnType<typeof makeBot>>) => t.vk.last().message as string;

Deno.test("разбор длительности мута", () => {
  assertEquals(parseDuration("30м"), 30);
  assertEquals(parseDuration("2ч"), 120);
  assertEquals(parseDuration("1д"), 1440);
  assertEquals(parseDuration("15"), 15);
  assertEquals(parseDuration("999д"), 30 * 1440);
  assertEquals(parseDuration("завтра"), null);
  assertEquals(humanMinutes(120), "2 ч");
});

Deno.test("репутация: ответом «+», не себе, один голос за сообщение, топ", async () => {
  const t = await makeBot();
  await say(t, A, "+", reply(B));
  assertMatch(lastText(t), /после 5 ваших сообщений/);
  await t.db.exec("update eltar.chat_members set msgs = 5");
  await say(t, C, "всем привет");
  await t.db.exec("update eltar.chat_members set msgs = 5");
  await say(t, A, "+", reply(B));
  assertMatch(lastText(t), /повышает репутацию \[id602\|Игрок602\]\. Теперь: \+1/);
  await say(t, A, "+", reply(B));
  assertMatch(lastText(t), /уже оценили/);
  await say(t, C, "-", reply(B));
  assertMatch(lastText(t), /Теперь: 0/);
  await say(t, A, "+", reply(A));
  assertMatch(lastText(t), /Себе/);
  await say(t, C, "+", reply(A));
  await say(t, B, "топ реп");
  assertMatch(lastText(t), /🥇 \[id601\|Игрок601\] - \+1/);
  // «спасибо» без ответа - просто слово, бот молчит
  t.vk.reset();
  await say(t, A, "спасибо");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  await t.db.close();
});

Deno.test("репутация: «+++» - три голоса, больше трёх за раз нельзя, предел дня в голосах; «реп» - только репутация", async () => {
  assertEquals(["+", "+++", "+ + +", "++++++++", "---", "−−", "спасибо", "привет", "+-", "+5"].map(repOf), [1, 3, 3, 3, -3, -2, 1, 0, 0, 0]);
  const t = await makeBot({ named: true });
  await say(t, A, "всем привет"); await say(t, B, "привет");
  await t.db.exec("update eltar.chat_members set msgs = 50");
  let id = 100;
  const under = () => ({ peer_id: CHAT, reply_message: { from_id: B, conversation_message_id: ++id, text: "шутка" } });
  await t.msg(A, "+++", under());
  assertMatch(lastText(t), /повышает репутацию .* на 3\. Теперь: \+3/);
  await t.msg(A, "--", under());
  assertMatch(lastText(t), /понижает репутацию .* на 2\. Теперь: \+1/);
  await t.msg(A, "+++++", under()); // пять плюсов - засчитано три
  assertMatch(lastText(t), /на 3\. Теперь: \+4\n✋ Больше 3 за раз нельзя: засчитано 3\./);
  for (let i = 0; i < 4; i++) await t.msg(A, "+++", under()); // 5 + 3 + 12 = 20, предел дня
  assertMatch(lastText(t), /Теперь: \+16/);
  await say(t, A, "реп", { peer_id: CHAT, reply_message: { from_id: B, conversation_message_id: ++id, text: "шутка" } });
  assertMatch(lastText(t), /^⭐ Репутация .*: \+16/);
  assertEquals(/Активность|Искры/.test(lastText(t)), false);
  await t.msg(A, "+", under());
  assertMatch(lastText(t), /На сегодня хватит/);
  await t.db.close();
});

Deno.test("браки: предложение кнопкой, ответ только адресата, развод", async () => {
  const t = await makeBot();
  await say(t, A, "брак", reply(B));
  const offer = t.vk.last();
  assertMatch(offer.message, /делает предложение/);
  const yes = kbPayloads(offer).find((p) => p.a === "mA")!;
  await t.press(C, yes, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не вам/);
  await t.press(B, yes, CHAT);
  assertMatch(t.vk.last("messages.edit").message, /теперь в браке/);
  await say(t, C, "брак", reply(A));
  assertMatch(lastText(t), /уже в браке/);
  await say(t, A, "браки");
  assertMatch(lastText(t), /Игрок601\] \+ \[id602/);
  await say(t, B, "моя стата");
  assertMatch(lastText(t), /В браке с/);
  await say(t, B, "развод");
  assertMatch(lastText(t), /закончить брак\? Ваша пара/);
  const dv = kbPayloads(t.vk.last()).filter((p) => p.a === "dv");
  await t.press(A, dv[0], CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не ваша кнопка/, "решает только тот, кто попросил");
  await t.press(B, dv[1], CHAT);
  assertEquals((await t.store.chatMember(CHAT, B)).partner, A, "передумали");
  await t.press(B, dv[0], CHAT);
  assertMatch(t.vk.sent().at(-1)!, /больше не вместе/);
  await say(t, A, "браки");
  assertMatch(lastText(t), /нет пар/);
  await t.db.close();
});

Deno.test("модерация: права, мут удаляет сообщения, размут", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "мут 10м", reply(B));
  assertMatch(lastText(t), /для администраторов/);
  await say(t, ADMIN, "мут 30м флуд", reply(B));
  assertMatch(lastText(t), /в муте на 30 мин\.\nПричина: флуд/);
  t.vk.reset();
  await say(t, B, "а я всё равно пишу", { conversation_message_id: 4242 });
  const del = t.vk.last("messages.delete");
  assertEquals(del.cmids, 4242);
  assertEquals(del.delete_for_all, 1);
  // команда от замученного тоже не выполняется
  t.vk.reset();
  await say(t, B, "/герой");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  await say(t, ADMIN, "размут", reply(B));
  t.vk.reset();
  await say(t, B, "спасибо!", { conversation_message_id: 5 });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 0);
  // мут прошёл по времени
  await say(t, ADMIN, "мут 1м", reply(C));
  await t.db.query("update eltar.chat_members set muted_until = now() - interval '1 second' where user_id = $1", [C]);
  t.vk.reset();
  await say(t, C, "я тут");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 0);
  await t.db.close();
});

Deno.test("модерация: администратора не наказать, модератор не наказывает модератора", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "модер", reply(A));
  assertMatch(lastText(t), /теперь модератор/);
  await say(t, A, "кик", reply(ADMIN));
  assertMatch(lastText(t), /администратор беседы - его не трогаем/);
  await say(t, ADMIN, "модер", reply(B));
  await say(t, A, "мут", reply(B));
  assertMatch(lastText(t), /ранг 2 \(модератор\): трогать его может только тот, чей ранг выше/);
  await say(t, A, "модер", reply(C));
  assertMatch(lastText(t), /Нужен ранг 4 \(администратор бота\), у вас 2/);
  await say(t, A, "мут 2 ч спам", reply(C));
  assertMatch(lastText(t), /в муте на 2 ч\.\nПричина: спам/);
  await say(t, A, "модеры");
  assertMatch(lastText(t), /Игрок601/);
  await t.db.close();
});

Deno.test("варны: по лимиту - исключение; бан - исключение при возвращении", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "лимит варнов 2");
  await say(t, ADMIN, "варн", reply(B));
  assertMatch(lastText(t), /варн 1\/2/);
  await say(t, ADMIN, "варн", reply(B));
  assertMatch(lastText(t), /исключён/);
  assertEquals(t.vk.last("messages.removeChatUser").member_id, B);
  assertEquals(t.vk.last("messages.removeChatUser").chat_id, 10);
  await say(t, ADMIN, "бан", reply(C));
  assertMatch(lastText(t), /забанен в беседе навсегда и исключён/);
  t.vk.reset();
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: C } });
  assertEquals(t.vk.last("messages.removeChatUser").member_id, C);
  await say(t, ADMIN, "разбан", reply(C));
  t.vk.reset();
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: C } });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").length, 0);
  await t.db.close();
});

Deno.test("без прав администратора бот честно говорит, что не может исключить", async () => {
  const t = await makeBot();
  t.vk.botIsAdmin = false;
  await say(t, A, "кик", reply(B));
  assertMatch(lastText(t), /сделайте меня администратором беседы/);
  await t.db.close();
});

Deno.test("приветствие, правила, антиссылки, бот в новой беседе", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -777 } });
  assertMatch(t.vk.sent().at(-2)!, /Всем привет! Я Эль, летописец этой беседы/);
  assertMatch(lastText(t), /Чем мне заняться/);
  await say(t, ADMIN, "приветствие Добро пожаловать в таверну, {имя}!");
  await say(t, ADMIN, "Эль, правила 1. Не ругаться. 2. Не спамить.");
  await t.msg(C, "", { peer_id: CHAT, action: { type: "chat_invite_user_by_link" } });
  assertMatch(lastText(t), /Добро пожаловать в таверну, \[id603\|Игрок603\]!/);
  await say(t, A, "правила");
  assertMatch(lastText(t), /Не спамить/);
  await say(t, A, "Эль, правила Можно всё");
  assertMatch(lastText(t), /для администраторов/);
  await say(t, ADMIN, "антиссылки вкл");
  t.vk.reset();
  await say(t, A, "го сюда https://example.com", { conversation_message_id: 77 });
  assertEquals(t.vk.last("messages.delete").cmids, 77);
  t.vk.reset();
  await say(t, ADMIN, "полезное: https://vk.com/dev", { conversation_message_id: 78 });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 0, "у админа ссылки не удаляются");
  await t.db.close();
});

Deno.test("ролевые действия с падежами, развлечения, статистика активности", async () => {
  const t = await makeBot();
  await say(t, A, "рп обнять", reply(B));
  assertMatch(lastText(t), /🤗 \[id601\|Игрок601\] .*\[id602\|Игрок602\]/);
  assertEquals(t.vk.calls.filter((c) => c.method === "users.get").some((c) => c.params.name_case === "acc"), true);
  await say(t, A, "рп погладить", reply(B));
  assertMatch(lastText(t), /гладит .*\[id602\|Игрок602\]/);
  await say(t, B, "шанс что завтра будет дождь");
  assertMatch(lastText(t), /Шанс того, что что завтра будет дождь, - \d+%|Шанс того, что завтра будет дождь, - \d+%/);
  await say(t, B, "выбери чай или кофе");
  assertMatch(lastText(t), /выбирает: (чай|кофе)/);
  await say(t, B, "кто сегодня дежурит");
  assertMatch(lastText(t), /сегодня дежурит - \[id60\d/);
  await say(t, C, "актив");
  assertMatch(lastText(t), /Самые активные за всё время/);
  await say(t, A, "моя стата");
  assertMatch(lastText(t), /💬 Активность\nСегодня: \d+\nНеделя: \d+\nМесяц: \d+\nВсего: \d+/);
  await t.db.close();
});

Deno.test("команды бесед в личке - подсказка добавить в беседу", async () => {
  const t = await makeBot();
  await t.msg(A, "мут 10м");
  assertMatch(lastText(t), /работает в беседах/);
  await t.msg(A, "команды беседы");
  assertMatch(lastText(t), /Команды беседы/);
  await t.db.close();
});

Deno.test("8 классов: карточки с листанием, без карусели", async () => {
  const t = await makeBot();
  await t.msg(A, "начать");
  const w = t.vk.last();
  assert(!w.template);
  assertMatch(w.message, /Кем вы войдёте в Эльтар/);
  await t.press(A, { a: "clsV", c: "necro" });
  assertMatch(t.vk.last("messages.edit").message, /НЕКРОМАНТ/);
  await t.press(A, { a: "cls", c: "necro" });
  assertEquals((await t.store.getPlayer(A))!.cls, "necro");
  await t.db.close();
});
