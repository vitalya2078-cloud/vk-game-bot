import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { habit } from "../supabase/functions/eltar/habit.ts";
import { moveKind, moveRows } from "../supabase/functions/eltar/moving.ts";
import { term } from "../supabase/functions/eltar/shield.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_095, CHAT2 = 2_000_000_096, A = 811, B = 812, C = 813, D = 814;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, u: number, text: string, to?: number, x: Record<string, unknown> = {}) => t.msg(u, text, { peer_id: CHAT, ...(to ? { reply_message: { from_id: to } } : {}), ...x });
const out = (t: T) => t.vk.out().at(-1)!;
/** последнее показанное: новое сообщение или правка */
const shown = (t: T) => t.vk.calls.filter((c) => c.method === "messages.edit" || c.method === "messages.send").at(-1)!.params;
const count = (t: T) => t.vk.out().length;
const kicks = (t: T) => t.vk.calls.filter((c) => c.method === "messages.removeChatUser").map((c) => c.params.member_id);
const mem = (t: T, u: number, peer = CHAT) => t.store.chatMember(peer, u);
const join = (t: T, u: number, by = u) => t.msg(by, "", { peer_id: CHAT, action: { type: by === u ? "chat_invite_user_by_link" : "chat_invite_user", member_id: u } });
async function start(...admins: number[]): Promise<T> {
  const t = await makeBot();
  t.vk.chatAdmins = admins.length ? admins : [A];
  t.vk.members = [{ id: B, first: "Пётр", last: "Лесной" }, { id: C, first: "Анна", last: "Речная" }, { id: D, first: "Анна", last: "Морская" }];
  return t;
}

Deno.test("привычные слова: чужие команды понимаем, речь не трогаем", () => {
  const x: Record<string, string> = {
    "+сайты": "разрешить сайты", "-сайты": "запретить сайты", "-мат": "антимат вкл", "+мат": "антимат выкл", "+боты": "антиботы выкл", "-автокик": "автокик выкл",
    "+чп": "антирейд вкл", "минрег 14": "новые страницы 14", "минрег 0": "новые страницы выкл", "мдк": "мои команды", "-дк рулетка": "отключить команду рулетка", "+правила": "задать правила",
    "+правила Не шумим": "правила Не шумим", "-правила": "правила выкл", "+прощание Пока": "прощание Пока", "+админ 3": "ранг 3", "!staff": "модеры", "mute 5м": "мут 5м", "+награда Герой": "наградить Герой",
    "очистить преды": "очистить варны", "список молчунов": "молчуны", "сетка-": "союз выйти", "вернуть долг": "вернуть долг", "говори": "говори",
    "+модер 3 [id5|x]": "ранг 3 [id5|x]", "+модер": "модер", "+модер 5": "ранг 5", "-модер": "снять модер", "мут- [id5|x]": "размут [id5|x]", "пред-": "снять варн",
    "пред- 2 [id5|x]": "снять варн 2 [id5|x]", "пред- все [id5|x]": "снять все варны [id5|x]", "снять все варны": "снять все варны", "гб": "вотекик", "калл": "созыв", "Калл все сюда": "созыв все сюда", "всем сбор": "созыв", "сбор всех": "созыв", "репорт спам": "созыв админов спам", "кик собак": "кик собачек", "кик неактив 30": "кик молчунов 30", "мьют 10м": "мут 10м", "анбан [id5|x]": "разбан [id5|x]", "нап 30м чай": "напомни 30м чай", "топ недели": "актив неделя", "дк кик 3": "доступ кик 3", "дк": "доступ",
    ".мут 2ч": "мут 2ч", "[id5|x] мут 2 часа": "мут [id5|x] 2 часа", "кто админ": "модеры", "новые правила Не шуметь": "правила Не шуметь", "чс": "бан", "баны": "банлист",
    "установить пред 5": "лимит варнов 5", "+мут 1д": "мут 1д", "-чат 20": "чистка 20",
  };
  for (const [a, b] of Object.entries(x)) assertEquals(habit(a), b, a);
  for (const s of ["...", ".", "баны это плохо", "админы спят", "муты надоели", "привет", "+", "-", "чс приехал", "варн 2 раза", "стата", "колл центр", "сбор 19:30 кино", "пит стоп", "комп сломался", "куб 3х3", "дел много", "инфо о погоде", "мьютекс", "калллл", "лог файл", "свадьба завтра"]) assertEquals(habit(s), s, s);
  assertEquals(term(["2", "часа", "спам"]), { minutes: 120, rest: "спам" });
  assertEquals(term(["3", "раза", "спам"]), { minutes: null, rest: "3 раза спам" });
  assertEquals(term(["7д"]), { minutes: 7 * 1440, rest: "" });
});

Deno.test("варны: срок, причины, сгорание, снять несколько и все", async () => {
  const t = await start();
  await say(t, A, "лимит варнов 5");
  await say(t, A, "варн 7д ругань", B);
  assertMatch(out(t).message, /варн 1\/5, сгорит через 7 дн\.\.[\s\S]*ругань|варн 1\/5, сгорит через 7 дн\.[\s\S]*ругань/);
  await say(t, A, "срок варнов 2д");
  await say(t, A, "варн спам", B);
  await say(t, A, "срок варнов выкл");
  await say(t, A, "варн флуд", B);
  await say(t, A, "варны", B);
  assertMatch(out(t).message, /3\/5[\s\S]*1\. ругань\n.*сгорит[\s\S]*2\. спам\n.*сгорит[\s\S]*3\. флуд\n[^\n]*Игрок811$/);
  await t.db.query("update eltar.chat_warns set until = now() - interval '1 minute' where reason = 'спам'");
  await t.bot.tick();
  assertEquals((await mem(t, B)).warns, 2);
  await say(t, A, "Эль, варн ещё", B);
  await say(t, A, "пред- 2", B);
  assertMatch(out(t).message, /снято варнов: 2\. Осталось: 1\/5/);
  assertEquals((await t.store.warns(CHAT, B) as { why: string }[]).map((x) => x.why), ["ругань"], "уходят новые, старый остаётся");
  await say(t, A, "варнлист");
  assert(t.vk.out().some((x) => /У кого есть варны[\s\S]*: 1\/5/.test(x.message)));
  await say(t, A, "снять все варны", B);
  assertEquals((await mem(t, B)).warns, 0);
  await say(t, B, "снять все варны", C);
  assertMatch(out(t).message, /для администраторов/);
  await t.db.close();
});

Deno.test("имя вместо @: одно находим, на двух переспрашиваем, участнику не ищем", async () => {
  const t = await start();
  await say(t, A, "мут Петр 2 часа шумит");
  assertMatch(out(t).message, /в муте на 2 ч\.\nПричина: шумит/);
  assert((await mem(t, B)).muted_until);
  await say(t, A, "варн Анна");
  assertMatch(out(t).message, /несколько[\s\S]*Анна Речная[\s\S]*Анна Морская/);
  await say(t, A, "Эль, варн Анна Морская спор");
  assertEquals([(await mem(t, C)).warns, (await mem(t, D)).warns], [0, 1]);
  await say(t, A, "бан Анна Морская");
  assert((await mem(t, D)).banned);
  await say(t, A, "повысить Анна Речная");
  assertEquals((await mem(t, C)).role, 1);
  await say(t, A, "понизить Анна Речная");
  assertEquals((await mem(t, C)).role, 0);
  await t.db.close();
});

Deno.test("«повысить 5» ответом и без имени бота: сразу до ранга, пятый даёт главный админ и сам же снимает", async () => {
  const t = await start();
  await t.bot.chat.extra.setExt(CHAT, { loose: null } as any);
  await say(t, A, "Повысить 5", C);
  assertEquals((await t.bot.chat.perms(CHAT, C)).rank, 5);
  await say(t, A, "понизить 2", C);
  assertEquals((await mem(t, C)).role, 2);
  await say(t, A, "повысить 1", C);
  assertMatch(out(t).message, /Сейчас ранг 2/);
  assertEquals((await mem(t, C)).role, 2);
  await say(t, A, "повысить", C);
  assertEquals((await mem(t, C)).role, 3);
  await say(t, A, "понизить 0", C);
  assertEquals((await mem(t, C)).role, 0);
  await say(t, D, "повысить 3", C);
  assertEquals((await mem(t, C)).role, 0);
  await say(t, A, "повысить 3");
  assertMatch(out(t).message, /Кого\? Ответьте/);
  await t.db.close();
});

Deno.test("чистка одного человека: только его сообщения, старшего по рангу не трогаем", async () => {
  const t = await start();
  for (let i = 1; i <= 250; i++) t.vk.wrote.set(i, i % 5 ? C : B);
  await say(t, A, "чистка", B, { conversation_message_id: 250 });
  const del = t.vk.calls.filter((c) => c.method === "messages.delete");
  const ids = del.flatMap((c) => String(c.params.cmids).split(",").map(Number));
  assertEquals(ids.length, 40);
  assert(ids.every((i) => i % 5 === 0 && i > 50));
  await say(t, A, "чистка [id813|x] 7", undefined, { conversation_message_id: 250 });
  assertMatch(out(t).message, /Убрал сообщения .*: 7\./);
  await say(t, A, "ранг 2", B);
  await say(t, B, "чистка", A, { conversation_message_id: 250 });
  assertMatch(out(t).message, /ранг не ниже/);
  await t.db.close();
});

Deno.test("антирейд: толпу выводит, вход закрыт, приглашённых модератором пускает", async () => {
  const t = await start();
  await say(t, A, "антирейд 4");
  assertMatch(out(t).message, /4 входов за минуту/);
  for (let i = 0; i < 6; i++) await join(t, 900 + i, A);
  assertEquals(kicks(t).length, 0, "позвал админ");
  for (let i = 0; i < 3; i++) await join(t, 920 + i);
  assertEquals(kicks(t).length, 0);
  await join(t, 923);
  assertEquals(kicks(t).sort(), [920, 921, 922, 923]);
  assertMatch(out(t).message, /Вход закрыт на 30 минут/);
  assertEquals(t.vk.last("messages.getInviteLink").reset, 1);
  const n = count(t);
  await join(t, 924);
  assertEquals([kicks(t).at(-1), count(t)], [924, n], "молча");
  await say(t, A, "антирейд снять");
  await join(t, 925);
  assert(!kicks(t).includes(925));
  await t.db.close();
});

Deno.test("союз: общий бан, модераторы, беседа без согласия не затронута", async () => {
  const t = await start();
  await say(t, A, "Эль, союз создать Северный Свет");
  await say(t, A, "Эль, союз код");
  const code = t.vk.out().map((x) => x.message.match(/Код союза: (\S+)/)?.[1]).filter(Boolean).at(-1)!;
  await say(t, A, `Эль, союз вступить ${code}`, undefined, { peer_id: CHAT2 });
  await say(t, A, "Эль, союз бан спам", B);
  assertMatch(out(t).message, /Ни одна беседа союза/);
  await say(t, A, "Эль, союз баны вкл");
  await say(t, C, "Эль, союз бан", B);
  assertMatch(out(t).message, /для модераторов союза/);
  await say(t, A, "Эль, союз модер", C);
  await say(t, C, "Эль, союз бан 3д спам", B);
  assertMatch(out(t).message, /в бане союза «Северный Свет» на 3 дн\.[\s\S]*спам[\s\S]*общими банами: 1/);
  assertEquals([(await mem(t, B)).banned, (await mem(t, B, CHAT2)).banned], [true, false]);
  await say(t, A, "Эль, союз баны вкл", undefined, { peer_id: CHAT2 });
  await t.msg(B, "", { peer_id: CHAT2, action: { type: "chat_invite_user_by_link", member_id: B } });
  assertMatch(out(t).message, /в бане союза/);
  await say(t, C, "Эль, союз бан", A);
  assertMatch(out(t).message, /модератор союза или администратор/);
  await say(t, C, "Эль, союз разбан", B);
  assertEquals((await mem(t, B)).banned, false);
  await t.db.close();
});

Deno.test("тихий режим: отвечаем на имя и кнопки, новичков не встречаем", async () => {
  const t = await start();
  await say(t, A, "приветствие Привет, {имя}!");
  await say(t, A, "тихий режим вкл");
  const n = count(t);
  await say(t, A, "мут 1ч", B);
  await say(t, A, "/моя стата");
  await say(t, A, "!варн", B);
  await join(t, 930);
  assertEquals(count(t), n);
  assertEquals((await mem(t, B)).warns, 0);
  await say(t, A, "Эль, варн", B);
  assertEquals((await mem(t, B)).warns, 1);
  await t.press(A, { a: "ck", k: "sR", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.raid, 10);
  await t.press(A, { a: "ck", k: "sR", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.raid, undefined);
  await say(t, A, "Эль, тихий режим выкл");
  await say(t, A, "варн", B);
  assertEquals((await mem(t, B)).warns, 2);
  await t.db.close();
});

Deno.test("разбор чужих списков", () => {
  const now = Date.UTC(2026, 11, 24);
  const bans = "Список банов:\n1. [id1|Иван] до 30.12.2026 10:00\nПричина: спам\nЗабанил: [id9|Админ]\n2. [id2|Оля] навсегда\n3. [id3|Лев] до 01.12.2026";
  assertEquals(moveKind(bans), "ban");
  const b = moveRows("ban", bans, now).rows;
  assertEquals(b.map((x) => x.id), [1, 2]);
  assertEquals([b[0].why, b[1].min], ["спам", 0]);
  assert(b[0].min! > 6 * 1440 && b[0].min! < 7 * 1440);
  const w = "Предупреждения участников\n[id1|Иван] - 2/3\n[id2|Оля] - 1 варн";
  assertEquals([moveKind(w), moveRows("warn", w, now).rows.map((x) => x.n)], ["warn", [2, 1]]);
  const r = "Модераторы чата\n⭐⭐⭐⭐⭐ Создатель:\n[id1|Иван]\n⭐⭐ Старший модератор:\n[id2|Оля]\n[id3|Лев]";
  assertEquals([moveKind(r), moveRows("rank", r, now).rows.map((x) => x.n)], ["rank", [4, 2, 2]]);
  const k = "Админы беседы\nСтатус 10:\n[id1|Иван]\nСтатус 5:\n[id2|Оля]\nСтатус 1:\n[id3|Лев]";
  assertEquals(moveRows("rank", k, now).rows.map((x) => x.n), [4, 2, 1]);
  const n = "Ники беседы\n[id1|Иван] - Гроза таверн\n[id2|Оля]";
  assertEquals([moveKind(n), moveRows("nick", n, now)], ["nick", { rows: [{ id: 1, nick: "Гроза таверн" }], lost: 1 }]);
  assertEquals([moveKind("Правила беседы\n1. Не спамить"), moveKind("просто текст")], ["rules", null]);
});

Deno.test("переезд: только админ беседы, показ до переноса, наше не затираем", async () => {
  const t = await start();
  const dm = (u: number, text: string) => t.msg(u, "", { fwd_messages: [{ from_id: -5, text }] });
  await say(t, A, "ранг 3", C);
  await say(t, C, "переезд");
  assertMatch(shown(t).message, /проводит администратор/);
  await say(t, A, "Эль, варн свой", D);
  await say(t, A, "переезд");
  assert(t.vk.out().some((x) => x.peer_id === A && /🚚 Переезд беседы/.test(x.message)));
  await dm(A, `Варны:\n[id${B}|П] 2/3\n[id${D}|А] 1/3\n[id${A}|Я] 1/3`);
  assertMatch(shown(t).message, /человек: 2[\s\S]*Администраторов беседы пропускаю/);
  assertEquals((await mem(t, B)).warns, 0, "до «да» ничего");
  await t.press(A, kbPayloads(shown(t)).find((p) => p.k === "yes")!);
  assertMatch(shown(t).message, /перенёс 1\. Остальные уже были/);
  assertEquals([(await mem(t, B)).warns, (await mem(t, D)).warns], [2, 1]);
  await dm(A, `Баны:\n[id${B}|П] навсегда\n[id700|Чужой] навсегда`);
  assertMatch(shown(t).message, /человек: 1[\s\S]*сейчас в беседе: 1/);
  await t.press(A, kbPayloads(shown(t)).find((p) => p.k === "yes")!);
  assertEquals([(await mem(t, 700)).banned, (await mem(t, B)).banned], [true, false]);
  await dm(A, "Вот вам текст\nбез подписи");
  assertMatch(shown(t).message, /Не понял/);
  await t.press(A, kbPayloads(shown(t)).find((p) => p.k === "as:rules")!);
  await t.press(A, { a: "mv", k: "yes", c: CHAT });
  assertMatch((await t.store.chat(CHAT)).rules ?? "", /Вот вам текст/);
  await t.press(B, { a: "mv", k: "yes", c: CHAT });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? out(t).message, /администратор|модератор/);
  await t.db.close();
});

Deno.test("лимит приглашений: лишних исключаем без бана, модератора и вход по ссылке не трогаем, завтра счёт заново", async () => {
  const t = await start(A);
  await say(t, B, "лимит приглашений 2");
  assertMatch(out(t).message, /только|прав|ранг/i);
  await say(t, A, "лимит приглашений 2");
  assert(t.vk.out().some((m: any) => /может позвать 2 в день/.test(m.message)));
  for (const u of [901, 902, 903]) await join(t, u, B);
  assertEquals(kicks(t), [903]);
  assertMatch(out(t).message, /приглашений хватит[\s\S]*Вернуть может админ/);
  assert(!(await mem(t, 903)).banned);
  await join(t, 903, A);
  await join(t, 904);
  assertEquals(kicks(t), [903]);
  t.advance(86_400_000);
  await join(t, 905, B);
  assertEquals(kicks(t), [903]);
  await say(t, A, "лимит приглашений выкл");
  for (const u of [906, 907, 908]) await join(t, u, B);
  assertEquals(kicks(t), [903]);
  await t.db.close();
});
