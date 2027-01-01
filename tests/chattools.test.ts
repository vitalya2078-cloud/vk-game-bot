import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { parseWhen } from "../supabase/functions/eltar/chat2.ts";

const CHAT = 2_000_000_020;
const ADMIN = 501, A = 601, B = 602, C = 603, D = 604;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}) =>
  t.msg(from, text, { peer_id: CHAT, conversation_message_id: Math.floor(Math.random() * 1e6) + 100, ...extra });
const reply = (to: number, cmid = 50) => ({ reply_message: { from_id: to, conversation_message_id: cmid } });
const lastText = (t: T) => t.vk.answer();
const snack = (t: T) => t.vk.last("messages.sendMessageEventAnswer").event_data.text as string;

Deno.test("время напоминания: срок, «в 18:30», «завтра в 9:00»", () => {
  const now = Date.UTC(2026, 11, 19, 12, 0); // 15:00 МСК
  assertEquals(parseWhen("30м выпить зелье", now), { at: now + 30 * 60_000, body: "выпить зелье" });
  assertEquals(parseWhen("через 2 ч рейд", now), { at: now + 120 * 60_000, body: "рейд" });
  assertEquals(parseWhen("в 18:30 сбор", now), { at: Date.UTC(2026, 11, 19, 15, 30), body: "сбор" });
  assertEquals(parseWhen("в 9:00 утро", now), { at: Date.UTC(2026, 11, 20, 6, 0), body: "утро" }, "прошедшее время - на завтра");
  assertEquals(parseWhen("завтра в 18:30 сбор", now)!.at, Date.UTC(2026, 11, 20, 15, 30));
  assertEquals(parseWhen("в 25:00 x", now), null);
  assertEquals(parseWhen("когда-нибудь", now), null);
  assertEquals(parseWhen("30м", now), null, "без текста");
});

Deno.test("ранги и доступ: ранг ниже своего, доступ меняется, старший не трогается младшим", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "ранг 1", reply(A));
  assertMatch(lastText(t), /теперь помощник \(ранг 1\)/);
  await say(t, A, "мут 10м", reply(B));
  assertMatch(lastText(t), /в муте на 10 мин/);
  await say(t, A, "кик", reply(B));
  assertMatch(lastText(t), /Нужен ранг 2 \(модератор\), у вас 1/);
  await say(t, ADMIN, "доступ кик 1");
  assertMatch(lastText(t), /«исключение» теперь с ранга 1/);
  await say(t, A, "кик", reply(B));
  assertMatch(lastText(t), /исключён из беседы/);
  await say(t, A, "доступ кик 0");
  assertMatch(lastText(t), /Нужен ранг 4/);
  await say(t, ADMIN, "ранг 4", reply(A));
  await say(t, A, "ранг 3", reply(B));
  assertMatch(lastText(t), /старший модератор \(ранг 3\)/);
  await say(t, A, "ранг 4", reply(C));
  assertMatch(lastText(t), /только ранг ниже своего: до 3/);
  await say(t, ADMIN, "размут", reply(B));
  await say(t, B, "мут", reply(A));
  assertMatch(lastText(t), /ранг 4 \(администратор бота\): трогать его может только тот, чей ранг выше/);
  await say(t, C, "состав");
  assertMatch(lastText(t), /главный админ, ранг 5\n +\[id501[\s\S]*администратор бота, ранг 4\n +\[id601[\s\S]*старший модератор, ранг 3\n +\[id602/);
  await say(t, C, "доступ");
  assertMatch(lastText(t), /1 - исключение ✏/);
  await say(t, A, "снять ранг", reply(B));
  assertMatch(lastText(t), /больше не в составе/);
  await t.db.close();
});

Deno.test("бан на срок с причиной: банлист, причина, срок истёк - снова можно, амнистия", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "бан 1д спам рекламой", reply(C));
  assertMatch(lastText(t), /забанен в беседе на 1 день и исключён[\s\S]*Причина: спам рекламой/);
  await say(t, ADMIN, "бан троллинг", reply(D));
  assertMatch(lastText(t), /навсегда/);
  await say(t, ADMIN, "банлист");
  assertMatch(lastText(t), /Банлист[\s\S]*Игрок603[\s\S]*⏳ до [\s\S]*спам рекламой[\s\S]*Игрок604[\s\S]*навсегда/);
  await say(t, A, "банлист");
  assertMatch(lastText(t), /для админов/);
  await say(t, A, "причина", reply(C));
  assertMatch(lastText(t), /в бане[\s\S]*Причина: спам рекламой[\s\S]*Забанил: \[id501/);
  // срок вышел: бот не исключает при входе
  await t.db.query("update eltar.chat_members set ban_until = now() - interval '1 minute' where user_id = $1", [C]);
  t.vk.reset();
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: C } });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").length, 0);
  await say(t, ADMIN, "амнистия");
  assertMatch(lastText(t), /Разбанено: \d/);
  await say(t, ADMIN, "банлист");
  assertMatch(lastText(t), /Банлист пуст/);
  await t.db.close();
});

Deno.test("триггеры и заметки", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "+триггер привет = йо");
  assertMatch(lastText(t), /для админов/);
  await say(t, ADMIN, "+триггер Привет  всем = Здравствуй, путник!");
  assertMatch(lastText(t), /Триггер сохранён: на «привет всем»/);
  await say(t, C, "привет всем");
  assertEquals(lastText(t), "Здравствуй, путник!");
  await say(t, C, "триггеры");
  assertMatch(lastText(t), /привет всем → Здравствуй, путник!/);
  await say(t, ADMIN, "-триггер привет всем");
  t.vk.reset();
  await say(t, C, "Привет всем");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  // заметки
  await say(t, ADMIN, "+заметка рейд Сбор в 20:00 у ворот");
  assertMatch(lastText(t), /Заметка #рейд сохранена/);
  await say(t, C, "#рейд");
  assertMatch(lastText(t), /#рейд\n\nСбор в 20:00 у ворот/);
  await say(t, C, "заметки");
  assertMatch(lastText(t), /• #рейд/);
  t.vk.reset();
  await say(t, C, "#нетакой");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "неизвестный хэштег - молчим");
  await say(t, ADMIN, "-заметка рейд");
  await say(t, C, "заметка рейд");
  assertMatch(lastText(t), /Такой заметки нет/);
  await t.db.close();
});

Deno.test("напоминания: в беседе и в личке, отправка один раз, список и удаление", async () => {
  const t = await makeBot();
  await say(t, A, "напомни 5м выпить зелье");
  assertMatch(lastText(t), /Напомню .*: «выпить зелье»\.\nНомер (\d+)/);
  await t.msg(B, "напомни в 18:30 рейд на босса");
  assertMatch(lastText(t), /Напомню/);
  await say(t, A, "напомни 2 ч сварить эль");
  await say(t, A, "напоминания");
  assertMatch(lastText(t), /выпить зелье[\s\S]*сварить эль/);
  const id = Number(lastText(t).match(/(\d+)\. .* - сварить эль/)![1]);
  await say(t, A, `-напоминание ${id}`);
  assertMatch(lastText(t), /удалено/);
  await say(t, A, "напомни когда-нибудь");
  assertMatch(lastText(t), /Например/);
  await t.db.query("update eltar.chat_reminders set at = now() - interval '1 second'");
  t.vk.reset();
  assertEquals(await t.bot.remindSweep(), 2);
  const sent = t.vk.calls.filter((c) => c.method === "messages.send");
  const chat = sent.find((c) => c.params.peer_id === CHAT)!;
  assertMatch(chat.params.message, /\[id601\|Игрок601\], напоминание:\nвыпить зелье/);
  assertEquals(chat.params.disable_mentions, 0);
  assertMatch(sent.find((c) => c.params.peer_id === B)!.params.message, /Напоминание:\nрейд на босса/);
  assertEquals(await t.bot.remindSweep(), 0, "второй раз не отправляется");
  await t.db.close();
});

Deno.test("опрос кнопками и голосование за исключение", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "опрос Куда идём? | На арену | В подземелье");
  let m = t.vk.last();
  assertMatch(m.message, /Опрос от \[id601[\s\S]*Куда идём\?[\s\S]*1\. На арену[\s\S]*Голосов: 0/);
  const votes = kbPayloads(m).filter((p) => p.a === "pv");
  assertEquals(votes.length, 2);
  await t.press(B, votes[1], CHAT);
  assertMatch(t.vk.last("messages.edit").message, /В подземелье\n\s+▰+▱* 1[\s\S]*Голосов: 1/);
  assertMatch(snack(t), /учтён/);
  await t.press(B, votes[1], CHAT);
  assertMatch(snack(t), /снят/);
  const close = kbPayloads(m).find((p) => p.a === "pc")!;
  await t.press(C, close, CHAT);
  assertMatch(snack(t), /автор или модерация/);
  await t.press(A, close, CHAT);
  assertMatch(t.vk.last("messages.edit").message, /закрыто/);
  await t.press(B, votes[0], CHAT);
  assertMatch(snack(t), /закрыто/);
  // голосование кик: модерацию нельзя, обычного участника - когда «За» набрали нужное
  await say(t, A, "голосование кик", reply(ADMIN));
  assertMatch(lastText(t), /Состав модерации/);
  await say(t, A, "голосование кик", reply(D));
  m = t.vk.last();
  assertMatch(m.message, /Исключить \[id604[\s\S]*Нужно «За»: 3/);
  await say(t, B, "голосование кик", reply(D));
  assertMatch(lastText(t), /уже идёт/);
  const za = kbPayloads(m).find((p) => p.a === "pv" && p.v === 0)!;
  await t.press(A, za, CHAT);
  await t.press(B, za, CHAT);
  t.vk.reset();
  await t.press(C, za, CHAT);
  assertEquals(t.vk.last("messages.removeChatUser").member_id, D);
  assertMatch(t.vk.last("messages.edit").message, /Беседа решила: \[id604\|Игрок604\] исключён/);
  await t.db.close();
});

Deno.test("порядок: удалить, чистка, закреп, ссылка, название", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "удалить", reply(B, 77));
  assertMatch(lastText(t), /для админов/);
  t.vk.reset();
  await say(t, ADMIN, "удалить", { ...reply(B, 77), conversation_message_id: 80 });
  assertEquals(t.vk.last("messages.delete").cmids, "77,80");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "молча");
  await say(t, ADMIN, "чистка 5", { conversation_message_id: 300 });
  assertEquals(t.vk.last("messages.delete").cmids, "295,296,297,298,299,300");
  assertMatch(lastText(t), /сообщений: 5/);
  await say(t, ADMIN, "закреп", reply(B, 42));
  assertEquals(t.vk.last("messages.pin").conversation_message_id, 42);
  await say(t, ADMIN, "открепить");
  assertEquals(t.vk.last("messages.unpin").peer_id, CHAT);
  await say(t, ADMIN, "ссылка");
  assertMatch(lastText(t), /vk\.me\/join\/TESTLINK/);
  await say(t, ADMIN, "Эль, название Таверна [id1|кто-то] у #дороги");
  assertEquals(t.vk.last("messages.editChat").title, "Таверна у дороги");
  assertEquals(t.vk.last("messages.editChat").chat_id, 20);
  await say(t, ADMIN, "Эль, название чата Паб у пруда");
  assertEquals(t.vk.last("messages.editChat").title, "Паб у пруда", "«чата» - не часть имени");
  await say(t, ADMIN, "Эль, название беседы = Чатоград");
  assertEquals(t.vk.last("messages.editChat").title, "Чатоград");
  const was = t.vk.calls.filter((c) => c.method === "messages.editChat").length;
  await say(t, ADMIN, "Эль, название чата");
  assertMatch(lastText(t), /Название беседы: [\s\S]*Сменить: «название/);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.editChat").length, was, "вопрос ничего не меняет");
  await t.db.close();
});

Deno.test("антиботы, автокик вышедших, кто пригласил, профиль: прозвище, о себе, награды", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "антиботы вкл");
  assertMatch(lastText(t), /Антиботы включены/);
  t.vk.reset();
  await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -555 } });
  assertEquals(t.vk.last("messages.removeChatUser").member_id, -555);
  assertMatch(lastText(t), /Сторонние боты/);
  t.vk.reset();
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -556 } });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").length, 0, "админ может добавить бота");
  await say(t, ADMIN, "автокик вкл");
  t.vk.reset();
  await t.msg(C, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: C } });
  assertEquals(t.vk.last("messages.removeChatUser").member_id, C);
  assertMatch(lastText(t), /покидает беседу[\s\S]*Вернуться можно только по приглашению/);
  // кто пригласил
  await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: D } });
  await say(t, D, "прозвище Гроза *таверн*");
  assertMatch(lastText(t), /зовётся «Гроза таверн»/);
  // ответом на чужое сообщение прозвище получает тот человек, и только от админа; своё не меняется
  const nick = async (u: number) => (await t.store.chatMember(CHAT, u)).nick ?? null;
  await say(t, ADMIN, "прозвище Воевода");
  await say(t, ADMIN, "Эль прозвище карась", reply(A));
  assertMatch(lastText(t), new RegExp(`id${A}\\|[^\\n]*теперь зовётся «карась»`));
  assertEquals(t.vk.last().peer_id ?? t.vk.last().peer_ids, CHAT);
  assertEquals([await nick(ADMIN), await nick(A), await nick(D)], ["Воевода", "карась", "Гроза таверн"]);
  await say(t, D, "прозвище Лещ", reply(A));
  assertMatch(lastText(t), /только админы/);
  assertEquals([await nick(A), await nick(D)], ["карась", "Гроза таверн"]);
  await say(t, D, "прозвище", reply(A));
  assertMatch(lastText(t), /карась/);
  await say(t, D, "прозвище Гроза таверн", reply(D)); // ответ самому себе
  assertEquals(await nick(D), "Гроза таверн");
  await say(t, ADMIN, "прозвище удалить", reply(A));
  assertEquals([await nick(A), await nick(ADMIN)], [null, "Воевода"]);
  await say(t, D, "девиз Вперёд", reply(A));
  assertMatch(lastText(t), /пишет себе сам/);
  await say(t, D, "о себе Люблю подземелья");
  await say(t, ADMIN, "наградить Лучший рассказчик", reply(D));
  assertMatch(lastText(t), /получает награду «Лучший рассказчик»/);
  await say(t, A, "наградить Ещё", reply(D));
  assertMatch(lastText(t), /для админов/);
  await say(t, D, "моя стата");
  assertMatch(lastText(t), /Прозвище: Гроза таверн[\s\S]*Люблю подземелья[\s\S]*🏅 Награды \(1\): Лучший рассказчик[\s\S]*По приглашению: \[id601/);
  await say(t, ADMIN, "снять награду 1", reply(D));
  await say(t, D, "награды");
  assertMatch(lastText(t), /пока нет наград/);
  await t.db.close();
});

Deno.test("участники из ВК: онлайн, созыв, массовый кик с подтверждением", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  const old = Math.floor(Date.UTC(2025, 0, 1) / 1000);
  t.vk.members = [
    { id: A, online: true, join: old }, { id: B, join: old }, { id: C, deact: true, join: old },
    { id: D, join: Math.floor(Date.now() / 1000) },
  ];
  await say(t, A, "Всем привет"); // A писал недавно
  await say(t, ADMIN, "онлайн");
  assertMatch(lastText(t), /В сети: 1[\s\S]*Игрок601/);
  await say(t, ADMIN, "созыв сбор у ворот");
  const call = t.vk.last();
  assertMatch(call.message, /созывает беседу:\nсбор у ворот[\s\S]*\[id601\|Игрок601\]/);
  assertEquals(call.disable_mentions, 0);
  await say(t, ADMIN, "созыв");
  assertMatch(lastText(t), /не чаще раза в 10 минут/);
  // собачки: только удалённые
  await say(t, ADMIN, "кик собачек");
  let m = t.vk.out().filter((x) => x.peer_id === ADMIN).at(-1)!;
  assertMatch(m.message, /удалённых и заблокированных страниц: 1/);
  t.vk.reset();
  await t.press(ADMIN, kbPayloads(m).find((p) => p.a === "mk")!);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").map((c) => c.params.member_id), [C]);
  assert(t.vk.out().some((x) => x.peer_id === CHAT && /Исключено: 1\n📝 Причина: страницы удалены или заблокированы/.test(x.message)), "итог видит беседа");
  // молчуны: B не писал, D только вошёл, A писал, модерация не трогается
  await say(t, ADMIN, "ранг 1", reply(C));
  await say(t, ADMIN, "кик молчунов 30");
  m = t.vk.out().filter((x) => x.peer_id === ADMIN).at(-1)!;
  assertMatch(m.message, /Молчат дольше 30 дней: 1/);
  t.vk.reset();
  await t.press(ADMIN, kbPayloads(m).find((p) => p.a === "mk")!, CHAT);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").map((c) => c.params.member_id), [B]);
  await t.press(A, kbPayloads(m).find((p) => p.a === "mk")!, CHAT);
  assertMatch(snack(t), /не ваша кнопка/);
  await t.db.close();
});

Deno.test("меню беседы: вкладка «Ещё», монетка и шар, справка модерации", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "+заметка устав Не будите дракона");
  await t.msg(A, "/меню", { peer_id: CHAT });
  await t.press(A, { a: "cm", t: "more" }, CHAT, t.vk.cmid);
  const e = t.vk.last("messages.edit");
  assertMatch(e.message, /🧰 Ещё/);
  assertEquals(kbPayloads(e).filter((p) => p.a === "cmA").map((p) => p.k), ["online", "rules", "union"]);
  await t.press(A, { a: "cmA", t: "more", k: "notes" }, CHAT, t.vk.cmid);
  assertMatch(t.vk.last("messages.edit").message, /#устав/);
  await say(t, A, "монетка");
  assertMatch(lastText(t), /Орёл|Решка/);
  await say(t, A, "шар пойдём в рейд?");
  assertMatch(lastText(t), /^🔮 /);
  await say(t, A, "команды модерации");
  // справка листается: на телефоне каждая страница помещается в пару экранов
  let help = lastText(t);
  assert(help.split("\n").length < 26, "короткая страница");
  for (let n = 1; n < 8; n++) help += `\n${(await t.bot.route(A, A, { a: "cc", t: "mod", n })).text}`;
  assertMatch(help, /бан 3д[\s\S]*чистка 20[\s\S]*\+триггер/);
  assert(!/—/.test(help), "без длинных тире");
  await t.db.close();
});
