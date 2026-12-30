import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { daysUntil, parseBd, wordHit } from "../supabase/functions/eltar/chat3.ts";

const CHAT = 2_000_000_030;
const CHAT2 = 2_000_000_031;
const ADMIN = 501, A = 601, B = 602, C = 603, D = 604;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}, peer = CHAT) =>
  t.msg(from, text, { peer_id: peer, conversation_message_id: Math.floor(Math.random() * 1e6) + 100, ...extra });
const reply = (to: number, cmid = 50) => ({ reply_message: { from_id: to, conversation_message_id: cmid } });
const lastText = (t: T) => t.vk.answer();
const snack = (t: T) => t.vk.last("messages.sendMessageEventAnswer").event_data.text as string;

Deno.test("помощники: слова, дни рождения", () => {
  assertEquals(wordHit("Купи РЕКЛАМУ тут", [{ w: "реклам" }]), "реклам");
  assertEquals(wordHit("котлета", [{ w: "кот", x: true }]), null);
  assertEquals(wordHit("мой кот спит", [{ w: "кот", x: true }]), "кот");
  assertEquals(parseBd("12.05"), "05-12");
  assertEquals(parseBd("31.02"), null);
  assertEquals(parseBd("1/1/2001"), "01-01");
  assertEquals(daysUntil("12-30", "01-02", 2026), 3);
  assertEquals(daysUntil("05-12", "05-12", 2026), 0);
});

Deno.test("статистика за N дней и топ", async () => {
  const t = await makeBot();
  for (let i = 0; i < 3; i++) await say(t, A, "привет");
  await say(t, B, "привет");
  await t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values ($1, $2, current_date - 20, 10)", [CHAT, B]);
  await say(t, C, "актив 30");
  assertMatch(lastText(t), /активные за 30 дней[\s\S]*🥇 \[id602[\s\S]*11 💬[\s\S]*🥈 \[id601/);
  await say(t, C, "актив 7");
  assertMatch(lastText(t), /🥇 \[id601/);
  await say(t, C, "стата 30", reply(B));
  assertMatch(lastText(t), /за 30 дней[\s\S]*Сообщений: 11 \(#1[\s\S]*Дней с сообщениями: 2 из 30/);
  await t.db.close();
});

Deno.test("названия рангов, иммунитет и особые доступы", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "назвать ранг 2 Страж ворот");
  assertMatch(lastText(t), /Ранг 2 теперь зовётся «Страж ворот»/);
  await say(t, ADMIN, "ранг 2", reply(A));
  assertMatch(lastText(t), /теперь Страж ворот \(ранг 2\)/);
  await say(t, C, "ранги");
  assertMatch(lastText(t), /2 - Страж ворот/);
  // иммунитет: модератор ранга 2 не может наказать участника с иммунитетом 2
  await say(t, ADMIN, "иммунитет 2", reply(B));
  assertMatch(lastText(t), /под защитой: наказать его может только ранг 3/);
  await say(t, A, "мут 10м", reply(B));
  assertMatch(lastText(t), /под иммунитетом до ранга 2/);
  await say(t, ADMIN, "снять иммунитет", reply(B));
  await say(t, A, "мут 10м", reply(B));
  assertMatch(lastText(t), /в муте на 10 мин/);
  // особый доступ: обычный участник может мутить обычных, запрет отдельному модератору
  await say(t, ADMIN, "разрешить мут", reply(C));
  assertMatch(lastText(t), /теперь можно: мут и размут/);
  await say(t, C, "мут 5м", reply(D));
  assertMatch(lastText(t), /в муте на 5 мин/);
  await say(t, C, "мут 5м", reply(A));
  assertMatch(lastText(t), /ранг 2 \(Страж ворот\): трогать его может только тот/);
  await say(t, ADMIN, "запретить варн", reply(A));
  await say(t, A, "варн", reply(D));
  assertMatch(lastText(t), /запрещена отдельно/);
  await say(t, A, "доступы", reply(A));
  await say(t, A, "доступы");
  assertMatch(lastText(t), /🔒 варны/);
  await say(t, ADMIN, "сбросить доступы", reply(A));
  await say(t, A, "варн", reply(D));
  assertMatch(lastText(t), /варн 1\//);
  await t.db.close();
});

Deno.test("отключение команд и алиасы", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "алиас ку = кто я");
  assertMatch(lastText(t), /«ку» работает как «кто я»/);
  await say(t, A, "ку");
  assertMatch(lastText(t), /📇 \[id601\|Игрок601\][^]*Ник: нет/);
  await say(t, ADMIN, "отключить команду рулетка");
  assertMatch(lastText(t), /отключена/);
  t.vk.reset();
  await say(t, A, "рулетка");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "на отключённую команду бот молчит");
  await say(t, A, "отключить команду монетка");
  assertMatch(lastText(t), /для администраторов/);
  await say(t, ADMIN, "отключить команду включить команду");
  assertMatch(lastText(t), /отключить нельзя/);
  await say(t, ADMIN, "отключенные команды");
  assertMatch(lastText(t), /• рулетка/);
  await say(t, ADMIN, "включить команду рулетка");
  await say(t, A, "рулетка");
  assertMatch(lastText(t), /барабан|Бах/);
  await say(t, ADMIN, "-алиас ку");
  await say(t, ADMIN, "алиасы");
  assertMatch(lastText(t), /Алиасов нет/);
  await t.db.close();
});

Deno.test("запретные слова и игнор", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "запретить слово казино");
  assertMatch(lastText(t), /«казино» под запретом/);
  await say(t, ADMIN, "запретить точное слово кот");
  t.vk.reset();
  await say(t, A, "Лучшее КАЗИНО тут");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 1);
  t.vk.reset();
  await say(t, A, "котлета вкусная");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 0);
  await say(t, ADMIN, "запреты");
  assertMatch(lastText(t), /казино[\s\S]*кот \(целым словом\)/);
  await say(t, ADMIN, "разрешить слово казино");
  t.vk.reset();
  await say(t, A, "казино");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.delete").length, 0);
  // игнор
  await say(t, ADMIN, "игнор 1ч", reply(B));
  assertMatch(lastText(t), /Не слушаю/);
  t.vk.reset();
  await say(t, B, "моя стата");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  await say(t, ADMIN, "игнорлист");
  assertMatch(lastText(t), /\[id602/);
  await say(t, ADMIN, "снять игнор", reply(B));
  await say(t, B, "моя стата");
  assertMatch(lastText(t), /📇 \[id602\|Игрок602\][^]*\[id602/);
  await t.db.close();
});

Deno.test("рандом-наказания, масскик, кик новых и приглашённых, вышедшие, очистки", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "я тут");
  await say(t, ADMIN, "мут рандом 5м");
  assertMatch(lastText(t), /Жребий брошен[\s\S]*\[id601[\s\S]*молчит 5 мин/);
  await say(t, ADMIN, "масскик [id602|Б] [id603|В]");
  assertMatch(lastText(t), /Исключено: 2 из 2/);
  // кик новых
  const now = Math.floor(Date.now() / 1000);
  t.vk.members = [{ id: B, join: now - 600 }, { id: C, join: now - 86_400 * 5 }];
  await say(t, ADMIN, "кик новых 1ч");
  assertMatch(lastText(t), /Вошли за последние 1 ч\.?: 1/);
  const p = kbPayloads(t.vk.out().filter((x) => x.peer_id === ADMIN).at(-1)!).find((x) => x.a === "mk")!;
  t.vk.reset();
  await t.press(ADMIN, p, CHAT);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.removeChatUser").map((c) => c.params.member_id), [B]);
  // приглашённые
  await t.msg(D, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: C } });
  await say(t, ADMIN, "кик приглашенных", reply(D));
  assertMatch(lastText(t), /Приглашённых[\s\S]*: 1 в беседе/);
  // вышедшие
  await t.msg(B, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: B } });
  await say(t, ADMIN, "вышедшие");
  assertMatch(lastText(t), /Вышли сами[\s\S]*\[id602/);
  await say(t, ADMIN, "варн", reply(A));
  await say(t, ADMIN, "очистить варны");
  assertMatch(lastText(t), /Убрал варны: 1/);
  await say(t, ADMIN, "очистить муты");
  assertMatch(lastText(t), /Убрал муты: 1/);
  await t.db.close();
});

Deno.test("привязка событий в личку, «не оповещать» и позвать", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "привязать");
  assertMatch(lastText(t), /ранг 3 и выше/);
  await say(t, ADMIN, "привязать");
  assertMatch(lastText(t), /буду присылать вам в личные/);
  await say(t, ADMIN, "ранг 3", reply(A));
  await say(t, A, "мут 10м спам", reply(B));
  await new Promise((r) => setTimeout(r, 50));
  const dm = t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === ADMIN).map((c) => String(c.params.message));
  assert(dm.some((x) => /мут[\s\S]*Игрок602[\s\S]*Игрок601[\s\S]*спам/.test(x)), dm.join("\n---\n"));
  // не оповещать: созыв пропускает
  t.vk.members = [{ id: B }, { id: C }];
  await say(t, C, "не оповещать");
  assertMatch(lastText(t), /больше не будут/);
  await say(t, ADMIN, "созыв сбор");
  const call = t.vk.calls.filter((c) => c.method === "messages.send" && /созывает/.test(String(c.params.message))).at(-1)!;
  assert(String(call.params.message).includes("id602") && !String(call.params.message).includes("id603"));
  await say(t, A, "позвать [id602|Б] на рейд");
  assertMatch(lastText(t), /\[id602\|[^\]]+\], вас зовёт \[id601[\s\S]*на рейд/);
  assertEquals(t.vk.last().disable_mentions, 0);
  await say(t, A, "позвать [id602|Б]");
  assertMatch(lastText(t), /раз в минуту/);
  await t.db.close();
});

Deno.test("крестики-нолики: вызов, ходы, победа, чужие кнопки", async () => {
  const t = await makeBot();
  await say(t, A, "крестики", reply(B));
  assertMatch(lastText(t), /вас вызывают на партию/);
  const acc = kbPayloads(t.vk.last()).find((x) => x.a === "tA")!;
  await t.press(A, acc, CHAT);
  assertEquals(snack(t), "Это не ваша партия");
  await t.press(B, acc, CHAT);
  const mv = (c: number) => ({ a: "tM", i: acc.i, c });
  await t.press(B, mv(1), CHAT);
  assertEquals(snack(t), "Сейчас ход соперника");
  await t.press(A, mv(1), CHAT);
  await t.press(B, mv(1), CHAT);
  assertEquals(snack(t), "Клетка занята");
  await t.press(B, mv(4), CHAT);
  await t.press(A, mv(2), CHAT);
  await t.press(B, mv(5), CHAT);
  await t.press(A, mv(3), CHAT);
  const fin = t.vk.last("messages.edit").message as string;
  assertMatch(fin, /❌❌❌[\s\S]*Победа: \[id601/);
  await t.press(B, mv(9), CHAT);
  assertEquals(snack(t), "Партия окончена");
  await say(t, A, "кн", reply(C));
  assertMatch(lastText(t), /вас вызывают/);
  await say(t, C, "крестики", reply(A));
  assertMatch(lastText(t), /уже в партии/);
  await t.db.close();
});

Deno.test("дни рождения, значки, случай, айди, праздники", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "мой др 12.05");
  assertMatch(lastText(t), /Записал: 12\.05/);
  await say(t, B, "мой др 31.02");
  assertMatch(lastText(t), /дату/);
  await say(t, B, "дни рождения");
  assertMatch(lastText(t), /\[id601[\s\S]*12\.05/);
  await say(t, ADMIN, "значок 🐉", reply(A));
  assertMatch(lastText(t), /🐉 \[id601[\s\S]*получает значок/);
  await say(t, A, "моя стата");
  assertMatch(lastText(t), /📇 \[id601\|Игрок601\] 🐉[\s\S]*День рождения: 12\.05/);
  await say(t, A, "выбери от 5 до 5");
  assertMatch(lastText(t), /от 5 до 5: 5/);
  await say(t, A, "кубики 3d6");
  assertMatch(lastText(t), /Кубиков 3: \d \+ \d \+ \d = \d+/);
  await say(t, A, "айди", reply(B));
  assertMatch(lastText(t), /id602/);
  await say(t, A, "праздники");
  assertMatch(lastText(t), /Праздники[\s\S]*Скоро:/);
  t.vk.members = [{ id: B, online: true }];
  await say(t, A, "выбери онлайн");
  assertMatch(lastText(t), /\[id(602|501)/);
  await t.db.close();
});

Deno.test("погода и курс (подменённый интернет)", async () => {
  const t = await makeBot();
  t.bot.chat.extra.fetchFn = (url: string) => {
    const body = url.includes("geocoding") ? { results: [{ name: "Казань", country: "Россия", latitude: 55.8, longitude: 49.1 }] }
      : url.includes("forecast") ? { current: { temperature_2m: -3.4, apparent_temperature: -8, relative_humidity_2m: 80, wind_speed_10m: 4.2, weather_code: 73 }, daily: { temperature_2m_min: [-6], temperature_2m_max: [-2] } }
      : { Date: "2026-12-19T11:30:00+03:00", Valute: { USD: { Nominal: 1, Value: 80.5, Previous: 81 }, EUR: { Nominal: 1, Value: 90, Previous: 89 } } };
    return Promise.resolve(new Response(JSON.stringify(body)));
  };
  await say(t, A, "погода Казань");
  assertMatch(lastText(t), /Казань, Россия[\s\S]*снег[\s\S]*-3°[\s\S]*-8°[\s\S]*4\.2 м\/с/);
  await say(t, A, "курс");
  assertMatch(lastText(t), /Доллар: 80\.50 ₽ ▼ 0\.50[\s\S]*Евро: 90\.00 ₽ ▲ 1\.00/);
  t.bot.chat.extra.fetchFn = () => Promise.reject(new Error("сеть"));
  await say(t, A, "погода Москва");
  assertMatch(lastText(t), /не отвечает/);
  await t.db.close();
});

Deno.test("автозаметки и почта между беседами", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, ADMIN, "+заметка правила Не ругаться");
  await say(t, ADMIN, "автозаметка правила 10");
  assertMatch(lastText(t), /от 30 минут/);
  await say(t, ADMIN, "автозаметка правила 1ч");
  assertMatch(lastText(t), /каждые 1 ч/);
  await say(t, ADMIN, "автозаметка нет 1ч");
  assertMatch(lastText(t), /Заметки #нет нет/);
  await t.db.query("update eltar.chat_notes set next_at = now() - interval '1 minute'");
  t.vk.reset();
  assertEquals(await t.bot.remindSweep(), 1);
  assertMatch(lastText(t), /#правила[\s\S]*Не ругаться/);
  assertEquals(await t.bot.remindSweep(), 0, "следующая - через час");
  // почта
  await say(t, A, "письмо беседе 31 привет");
  assertMatch(lastText(t), /с таким номером я не знаю/);
  await say(t, ADMIN, "всем привет", {}, CHAT2);
  await say(t, ADMIN, "почта выкл");
  await say(t, A, "письмо беседе 31 привет");
  assertMatch(lastText(t), /почта этой беседы закрыта/i);
  await say(t, ADMIN, "почта вкл");
  assertMatch(lastText(t), /Номер этой беседы: 30/);
  await say(t, ADMIN, "почта выкл", {}, CHAT2);
  await say(t, A, "письмо беседе 31 привет");
  assertMatch(lastText(t), /У той беседы почта закрыта/);
  await say(t, ADMIN, "почта вкл", {}, CHAT2);
  await say(t, A, "почта");
  assertMatch(lastText(t), /• 31 -/);
  await say(t, A, "письмо беседе 31 Привет, заходите vk.cc/abc в гости");
  assertMatch(lastText(t), /отправлено/);
  const sent = t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === CHAT2).at(-1)!;
  assertMatch(String(sent.params.message), /Письмо из беседы[\s\S]*№30[\s\S]*Привет, заходите в гости/);
  await say(t, A, "письмо беседе 31 ещё");
  assertMatch(lastText(t), /раз в 3 минут/);
  await t.db.close();
});

Deno.test("кнопки беседы внизу экрана: callback, без подписи сообщества, убрать", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, A, "кнопки");
  assertMatch(lastText(t), /для администраторов/);
  await say(t, ADMIN, "кнопки");
  const kb = JSON.parse(JSON.stringify(t.vk.last().keyboard));
  assertEquals(kb.inline, false);
  assert(kb.buttons.flat().every((b: any) => b.action.type === "callback"), "callback: нажатие не пишет сообщение от участника");
  assertEquals(kb.buttons.map((r: any) => r.length), [2, 2]);
  const keys = kb.buttons.flat().map((b: any) => JSON.parse(b.action.payload));
  assertEquals(keys.map((p: any) => p.k), ["raid", "dosug", "rp", "menu"], "четыре кнопки, без админских");
  await t.press(B, { a: "ck", k: "dosug", v: 6 }, CHAT);
  assertMatch(lastText(t), /🎲 Досуг/);
  await t.press(B, { a: "ck", k: "rp", v: 6 }, CHAT);
  assertMatch(lastText(t), /РП/);
  await say(t, ADMIN, "кнопки все");
  assertEquals(kbPayloads(t.vk.last()).length, 13);
  assertEquals(kbPayloads({ keyboard: await t.bot.chat.bottomFor(CHAT) }).length, 13, "полный набор запомнен");
  await say(t, ADMIN, "кнопки");
  assertEquals(kbPayloads(t.vk.last()).length, 4);
  await t.press(B, { a: "ck", k: "me" }, CHAT);
  assertMatch(lastText(t), /📇 \[id602\|Игрок602\][^]*\[id602/);
  await t.press(B, { a: "ck", k: "menu" }, CHAT);
  assertMatch(lastText(t), /Меню беседы/);
  // старая клавиатура с настройками у обычного участника заменяется игровой
  await t.press(B, { a: "ck", k: "set" }, CHAT);
  assertMatch(lastText(t), /Внизу теперь игры/);
  assertEquals(kbPayloads(t.vk.last())[0].k, "raid");
  await say(t, ADMIN, "убрать кнопки");
  assertEquals(t.vk.last().keyboard.one_time, true);
  await t.db.close();
});

Deno.test("обращение по имени: «Эль, …»", async () => {
  const t = await makeBot();
  await say(t, A, "Эль, моя стата");
  assertMatch(lastText(t), /📇 \[id601\|Игрок601\][^]*\[id601/);
  await say(t, A, "эль кубики 2d6");
  assertMatch(lastText(t), /Кубиков 2:/);
  await say(t, A, "Летописец: правила");
  assertMatch(lastText(t), /Правила/);
  await say(t, A, "Эль");
  assertMatch(lastText(t), /Меню беседы/);
  t.vk.reset();
  await say(t, A, "эльф пришёл");
  await say(t, A, "Эль вкусный был");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "обычная речь - молчим");
  await t.db.close();
});

Deno.test("пульт настроек на нижних кнопках: переключатели, тексты вводом, доступ, ещё", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  const press = (from: number, k: string) => t.press(from, { a: "ck", k, c: CHAT });
  const dm = (from: number, text: string) => t.msg(from, text);
  const keys = () => JSON.parse(JSON.stringify(t.vk.last().keyboard)).buttons.flat().map((b: any) => ({ label: b.action.label, k: JSON.parse(b.action.payload).k }));
  await press(A, "set");
  assertMatch(snack(t), /для администраторов/);
  await say(t, ADMIN, "Эль, настройки");
  assertMatch(lastText(t), /отправил вам в личку/, "в беседе - только короткий ответ");
  assert(!t.vk.last().keyboard);
  await press(ADMIN, "set");
  assertMatch(lastText(t), /Настройки беседы/);
  const rows = JSON.parse(JSON.stringify(t.vk.last().keyboard)).buttons;
  assert(rows.every((r: any[]) => r.length <= 3), "не больше трёх кнопок в ряд");
  await press(ADMIN, "s:def");
  assert(keys().some((x: any) => x.label === "❌ Мат"));
  await press(ADMIN, "t:antimat"); // кнопка прежнего пульта ещё работает
  assertEquals(lastText(t), "🤬 Мат: удаляю", "короткий ответ");
  assert(keys().some((x: any) => x.label === "✅ Мат"), "состояние видно на кнопке");
  await press(ADMIN, "v:warns:4");
  assertMatch(lastText(t), /Варнов до исключения: 4/);
  await press(ADMIN, "v:ladder:mid");
  await press(ADMIN, "v:warns:5"); // наказания подстраиваются: последнее остаётся последним
  assertEquals((await t.store.chat(CHAT)).ext?.ld, ["60", "1440", "1440", "1440", "ban"]);
  await press(ADMIN, "v:warns:2");
  assertEquals((await t.store.chat(CHAT)).ext?.ld, ["60", "ban"]);
  await press(ADMIN, "o:warns");
  assertMatch(lastText(t), /1-й варн: мут 1 ч\n2-й варн: бан/);
  assert(keys().some((x: any) => x.label === "✅ 2") && keys().some((x: any) => x.label === "10"), "числа прямо на кнопках");
  await press(ADMIN, "v:ladder:0");
  await press(ADMIN, "v:warns:4");
  t.vk.reset();
  await press(B, "t:antimat");
  assertMatch(snack(t), /для администраторов/);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "чужое нажатие - только подсказка");
  // тексты: «Задать» и следующее сообщение
  await press(ADMIN, "txt");
  await press(ADMIN, "in:welcome");
  assertMatch(lastText(t), /текст приветствия/);
  await say(t, B, "это не ему");
  await dm(ADMIN, "Добро пожаловать в таверну, {имя}!");
  assertMatch(lastText(t), /Приветствие сохранено/);
  assert(keys().some((x: any) => x.label === "👋 ✅"));
  await say(t, ADMIN, "моя стата");
  assertMatch(lastText(t), /📇/, "после ввода бот снова слушает команды");
  await press(ADMIN, "del:welcome");
  assertMatch(lastText(t), /Приветствие выключено/);
  // ещё: запретное слово вводом, отмена
  await press(ADMIN, "more");
  await press(ADMIN, "in:word");
  await dm(ADMIN, "!кот");
  assertMatch(lastText(t), /«кот» под запретом \(целым словом\)/);
  assert(keys().some((x: any) => x.label === "🚫 Слова 1"));
  await press(ADMIN, "in:off");
  await dm(ADMIN, "отмена");
  assertMatch(lastText(t), /Отменено/);
  await press(ADMIN, "l:банлист");
  assertMatch(lastText(t), /Банлист пуст/);
  await press(ADMIN, "o:mail");
  assertMatch(lastText(t), /Письма из других бесед: закрыты/);
  // доступ по кругу
  await press(ADMIN, "acc");
  assert(keys().some((x: any) => x.label === "👢 Кик: 2"));
  await press(ADMIN, "a:kick");
  assert(keys().some((x: any) => x.label === "👢 Кик: 3"));
  await press(ADMIN, "main");
  assertMatch(lastText(t), /Итог отправил в беседу/);
  assertEquals(t.vk.last().peer_id, ADMIN);
  const sum = t.vk.out().filter((x) => x.peer_id === CHAT).at(-1)!;
  assertMatch(sum.message, /Настройки беседы обновлены\n\n🤬 Мат: удаляю\n⚠ Варнов до исключения: 4/);
  assertNotMatch(sum.message, /кот/i, "запретные слова не называем");
  assertMatch(sum.message, /Всё, что сейчас настроено[\s\S]*Защита[\s\S]*Запретных слов: 1/);
  assertNotMatch(sum.message.split("━")[0], /Ссылки/, "сверху только перемены");
  await say(t, ADMIN, "Эль, настройки");
  await press(ADMIN, "kb:all");
  assertEquals(kbPayloads(t.vk.out().filter((x) => x.peer_id === CHAT).at(-1)!).length, 13);
  await press(ADMIN, "main");
  assertMatch(lastText(t), /Настройки закрыты/, "перемен нет - беседу не тревожим");
  // личка закрыта: подсказка вместо пульта
  t.vk.blocked.add(ADMIN);
  await say(t, ADMIN, "настройки");
  assertMatch(lastText(t), /писать вам я пока не могу/);
  await new Promise((r) => setTimeout(r, 100)); // журнал пишется в фоне
  await t.db.close();
});
