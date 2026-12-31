import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { warnLead } from "../supabase/functions/eltar/newcomer.ts";
import { looksIntro } from "../supabase/functions/eltar/intro.ts";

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
  assertMatch(last(t), /Здравствуй, \[id601[\s\S]*По приглашению: \[id501[\s\S]*Сообщений в беседах со мной: 1/);
  assert(!/Героя в Эльтаре/.test(last(t)), "о том, чего нет, не пишем");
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
  assertMatch(last(t), /О себе\nПока пусто/);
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
  assertMatch(last(t), /О себе\nПока пусто/);
  await t.db.close();
});

Deno.test("автокик тихих: предупреждение, потом кик; кто написал, старые и модерация не тронуты", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "Эль, автокик новичков 7");
  assertMatch(last(t), /админ/);
  await join(t, C); // вошёл до включения
  await age(t, C, "jn", 24 * 30);
  await say(t, ADMIN, "Эль, автокик новичков 7");
  await join(t, A);
  assert(!/исключ|освободится|дней/.test(last(t)), "при встрече не пугаем");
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

const INTRO = `я Аня, 25 лет, Тверь, люблю кино|Я Аня, мне 25, живу в Твери|Всем привет! Меня зовут Паша, 31 год, из Самары|Аня, 25, Тверь|Привет, я Маша из Твери|Меня зовут Оля, люблю рыбалку|Мне 30 лет, работаю поваром|Имя: Аня\nВозраст: 25\nГород: Тверь|я аня, 25 лет, тверь, люблю кино|Диана 23 Казань|Привет всем. Я Игорь, 40 лет, женат, увлекаюсь рыбалкой|Меня зовут Лера, 19 лет, учусь на врача`.split("|");
const CHAT_TALK = `всем привет|25|мне 25|кто тут|я Аня|привет, я новенький|я тут, 25 лет не был|Маша, 25 минут жду|Я Васю 25 лет знаю, люблю его|сыну 15 лет, люблю его|мне 15 минут осталось, люблю опаздывать|Я Тверь люблю, 25 декабря поеду|люблю кино из Америки|20 лет назад я жил в Твери|Аня, привет! Как дела в Твери?|я Аня, 25 лет, а вы?|я Аня, 25 лет, тг @anya|я Аня, 25 лет, пишите +7 900 123-45-67|Аня, 25, vk.com/anya|я Аня, 25 лет, https://a.ru|Я дома|мне нравится эта беседа|из Твери кто есть|Мне 20 лет назад такое говорили|ребята, 25 человек уже|меня зовут на улицу|я в Москве, работаю|Эль, анкета|я Аня, 25 лет, нахуй все|Декабрь 25, Москва|Осталось 25, Аня, люблю вас`.split("|");

Deno.test("рассказ о себе: узнаём осторожно", () => {
  assertEquals(INTRO.filter((x) => !looksIntro(x)), []);
  assertEquals(CHAT_TALK.filter((x) => looksIntro(x)), []);
});

Deno.test("первый рассказ новичка сам становится анкетой, из него же возраст; «Убрать» только для хозяина", async () => {
  const t = await makeBot({ named: true });
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "Эль, возраст текстом 24");
  await join(t, A);
  assertMatch(last(t), /добро пожаловать![\s\S]*Расскажите о себе одним сообщением: имя, возраст, город/);
  assertEquals((last(t).match(/Расскажите|Назовите|Нажмите|Напишите/g) ?? []).length, 1, "одна просьба");
  const out = () => t.vk.out().filter((x: any) => Number(x.peer_id ?? x.peer_ids) === CHAT).length;
  let n = out();
  await say(t, A, "всем привет");
  assertEquals(out(), n);
  await say(t, A, "я Аня, 25 лет, Тверь, люблю кино");
  assertEquals(out(), n + 1, "в беседе одно короткое подтверждение, вопрос о возрасте ушёл админу");
  assertMatch(last(t), /Записал это в вашу анкету/);
  const dm = t.vk.out().filter((x: any) => Number(x.peer_id) === ADMIN).at(-1)!;
  assertMatch(dm.message, /возраст 25, со слов новичка/);
  assertEquals((await t.store.chatMember(CHAT, A)).about, "я Аня, 25 лет, Тверь, люблю кино");
  const un = kbPayloads(t.vk.last()).find((p) => p.a === "anX")!;
  await t.press(B, un, CHAT);
  assert((await t.store.chatMember(CHAT, A)).about, "чужому нельзя");
  // человек дописал сам: старая кнопка новое не стирает
  await say(t, A, "Эль, анкета Аня, теперь подробно");
  await t.press(A, un, CHAT);
  assertEquals((await t.store.chatMember(CHAT, A)).about, "Аня, теперь подробно");
  await say(t, A, "я Аня, 26 лет, Омск, люблю чай");
  assertEquals((await t.store.chatMember(CHAT, A)).about, "Аня, теперь подробно", "второй раз сами не пишем");
  // через сутки уже не новичок
  await join(t, B);
  await t.db.query(`update eltar.chat_members set ext = ext || jsonb_build_object('aw', to_char(((ext->>'aw')::timestamptz - interval '25 hours') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) where user_id = $1`, [B]);
  await say(t, B, "я Боря, 25 лет, Тверь");
  assertEquals((await t.store.chatMember(CHAT, B)).about ?? null, null);
  await join(t, C);
  await say(t, C, "Меня зовут Вера, люблю чай");
  await t.press(C, kbPayloads(t.vk.last()).find((p) => p.a === "anX")!, CHAT);
  assertEquals((await t.store.chatMember(CHAT, C)).about || null, null);
  await t.db.close();
});

Deno.test("возраст решают в личке: один раз, с правами; личка закрыта - вопрос в беседе", async () => {
  const t = await makeBot(), ADMIN2 = 502;
  t.vk.chatAdmins = [ADMIN, ADMIN2];
  await say(t, ADMIN, "Эль, возраст текстом 24");
  await join(t, A);
  await say(t, A, "мне 23");
  const q = (u: number) => kbPayloads(t.vk.out().filter((x: any) => Number(x.peer_id) === u && x.keyboard).at(-1)!).filter((p) => p.a === "ag");
  const [yes, no] = q(ADMIN);
  assertEquals(q(ADMIN2).length, 2, "спросил обоих");
  await t.press(B, yes); // чужой подобрал кнопку
  assertEquals((await t.store.chatMember(CHAT, A)).awards?.length ?? 0, 0);
  const k = kicks(t);
  await Promise.all([t.press(ADMIN, yes), t.press(ADMIN2, no)]);
  assertEquals([kicks(t), (await t.store.chatMember(CHAT, A)).awards?.length], [k, 1], "решил первый");
  await t.press(ADMIN, no);
  assertEquals(kicks(t), k);
  // вошёл снова и ответил ещё раз: прежняя кнопка новый вопрос не решает
  await join(t, B);
  await say(t, B, "мне 17");
  const old = q(ADMIN)[1];
  await t.msg(B, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: B } });
  t.advance(60_000);
  await join(t, B);
  await say(t, B, "мне 19");
  const k2 = kicks(t);
  await t.press(ADMIN, old);
  assertEquals(kicks(t), k2);
  t.vk.blocked = new Set([ADMIN, ADMIN2]);
  await join(t, C);
  await say(t, C, "мне 30");
  assertMatch(last(t), /возраст 30, со слов новичка[\s\S]*Админы, решите/);
  await t.press(ADMIN, kbPayloads(t.vk.last()).find((p) => p.a === "ag" && p.y)!, CHAT);
  assertEquals((await t.store.chatMember(CHAT, C)).awards?.length, 1);
  await t.db.close();
});

Deno.test("капча: сначала кнопка, потом приветствие админа с одной просьбой; удалённое сообщение объясняем один раз", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  for (const x of ["Эль, капча вкл", "Эль, приветствие Здравствуй, {имя}! Располагайся.", "Эль, правила Не спамить"]) await say(t, ADMIN, x);
  await join(t, A);
  assertMatch(last(t), /Нажмите кнопку в течение 3 мин/);
  assert(!/Располагайся|Расскажите/.test(last(t)));
  t.vk.reset();
  await say(t, A, "всем привет");
  await say(t, A, "эй");
  assertEquals(t.vk.calls.filter((c: any) => c.method === "messages.delete").length, 2);
  assertEquals(t.vk.out().length, 1);
  assertMatch(last(t), /сначала нажмите кнопку/);
  const cap = kbPayloads(t.vk.last()).find((p) => p.a === "cap")!;
  await t.press(B, cap, CHAT);
  await t.press(A, cap, CHAT);
  assertMatch(t.vk.sent().at(-1)!, /Здравствуй, \[id601[\s\S]*Располагайся[\s\S]*Расскажите о себе/);
  const e = t.vk.last("messages.edit");
  assertEquals(kbPayloads(e).map((p) => p.a), ["anq", "cmA"]);
  await say(t, A, "Меня зовут Аня, люблю чай");
  assertMatch(last(t), /Записал это в вашу анкету/);
  await t.db.close();
});

Deno.test("автокик тихих: предупреждение не дошло - никого не исключаем", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "Эль, автокик новичков 3");
  await join(t, A);
  await t.db.query(`update eltar.chats set ext = jsonb_set(ext, '{nk,at}', to_jsonb(now() - interval '60 days'))`);
  await age(t, A, "jn", 24 * 10);
  t.vk.blocked.add(CHAT);
  await t.bot.chat.news.sweep();
  assertEquals([(await ext(t, A)).jw ?? null, await t.bot.chat.news.sweep(), kicks(t)], [null, 0, 0]);
  t.vk.blocked.clear();
  await t.bot.chat.news.sweep();
  assert((await ext(t, A)).jw);
  assertMatch(last(t), /напишите хоть слово/);
  await t.db.close();
});

Deno.test("автокик тихих: убрал другой - отсчёт снят; отказ ВК в журнале с причиной", async () => {
  const t = await makeBot(), call = t.vk.call.bind(t.vk);
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "Эль, автокик новичков 7");
  for (const id of [A, B, C]) await join(t, id);
  await t.db.query(`update eltar.chats set ext = jsonb_set(ext, '{nk,at}', to_jsonb(now() - interval '60 days'))`);
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: A } });
  assertEquals((await ext(t, A)).jn, undefined);
  for (const id of [B, C]) { await age(t, id, "jn", 24 * 9); await t.db.query("update eltar.chat_members set ext = ext || jsonb_build_object('jw', now() - interval '30 hours') where user_id = $1", [id]); }
  t.vk.call = ((m: string, p: Record<string, unknown>) => m === "messages.removeChatUser" ? Promise.reject(new Error(Number(p.member_id) === B ? "VK 935: User not found in chat" : "VK 15: Access denied")) : call(m, p)) as typeof t.vk.call;
  assertEquals(await t.bot.chat.news.sweep(), 0);
  const l = (await t.db.query<{ target: string; detail: string }>("select target, detail from eltar.chat_modlog where action = 'quiet' order by target")).rows;
  assertEquals(l.map((x) => [Number(x.target), x.detail]), [[B, "уже нет в беседе"], [C, "не удалось исключить, ответ ВК 15"]]);
  assertEquals((await ext(t, C)).jn, undefined);
  await t.db.close();
});
