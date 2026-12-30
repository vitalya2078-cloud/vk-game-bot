// Обращение по имени в беседе, последний шаг новичка, счёт дел на главной, «онлайн» без данных ВК.

import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { FREE, lone, NAMED, needCall, needName, withName } from "../supabase/functions/eltar/call.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER, step } from "../supabase/functions/eltar/nav.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_001, A = 951, B = 952;
type T = Awaited<ReturnType<typeof makeBot>>;
const out = (t: T) => t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method)).map((c) => String(c.params.message));

Deno.test("слова: простые - с именем, модерация, репутация, РП и поступки ответом - без", () => {
  for (const x of ["погода", "Погода Казань", "курс", "почта", "онлайн", "участники", "кто сегодня дежурит", "Правда или ложь", "топ", "я", "шанс, что повезёт"]) assert(needName(x, false), x);
  for (const x of ["мут 30м", "варн", "кик", "бан 3д", "+", "спасибо", "реп", "обнять", "рп обнять", "правила", "команды", "помощь", "настройки", "репорт", "созыв", "брак", "снежок", "роль рыбак",
    "марафон стоп", "сцена пропустить", "стоп слова", "ответ привет", "анкетный", "мирный день"]) assertEquals(needName(x, false), null, x);
  assert(needName("подарить розу", false));
  assertEquals(needName("подарить розу", true), null);
  assert(needName("погода", true), "ответом на сообщение «погода» - всё ещё разговор");
  assert(![...FREE].some((x) => NAMED.has(x)));
  assertEquals(withName("Напишите город: «погода Казань»."), "Напишите город: «Эль, погода Казань».");
  assertEquals(withName("Игра «Слова», ответом «мут 30м», ответьте «подарить розу», «Эль, стата»"), "Игра «Слова», ответом «мут 30м», ответьте «подарить розу», «Эль, стата»");
});

Deno.test("беседа: режим «только с Эль»: на простые слова молчу, рассказываю об этом один раз, по имени отвечаю, админ возвращает как было", async () => {
  const t = await makeBot({ named: true });
  t.vk.chatAdmins = [A];
  t.vk.members = [{ id: B }];
  const say = async (u: number, x: string, more = {}) => {
    t.vk.reset();
    t.advance(10 * 60_000);
    await t.msg(u, x, { peer_id: C, ...more });
    return out(t);
  };
  await say(B, "всем привет");
  await t.bot.chat.extra.setExt(C, { loose: false });
  const first = await say(B, "погода");
  assertEquals(first.length, 1);
  assertMatch(first[0], /«Эль, погода»[\s\S]*«Отклик»/);
  for (const x of ["погода", "курс", "почта", "онлайн", "кто сегодня дежурит", "топ"]) assertEquals(await say(B, x), [], x);
  assertMatch((await say(B, "Эль, погода"))[0], /«Эль, погода Казань»/);
  t.vk.reset();
  t.advance(20_000);
  await t.msg(B, "выбери чай или кофе", { peer_id: C });
  assertEquals(out(t).length, 1, "разговор начат: пару минут имя не нужно");
  assertEquals(await say(B, "выбери чай или кофе"), []);
  assertMatch((await say(B, "+", { reply_message: { from_id: A, conversation_message_id: 5 } }))[0] ?? "", /Репутаци|репутаци|Голос/);
  assertMatch((await say(B, "обнять", { reply_message: { from_id: A, conversation_message_id: 6 } }))[0], /обнимает/);
  assert((await say(A, "мут 5м", { reply_message: { from_id: B, conversation_message_id: 7 } })).length);
  await t.bot.chat.extra.setExt(C, { loose: null });
  assertMatch((await say(A, "погода"))[0], /«погода Казань»/);
  await t.bot.chat.extra.setExt(C, { loose: false, aliases: { "небо": "погода" } } as any);
  assert((await say(A, "небо")).length, "своё слово беседы работает без имени");
  await t.db.close();
});

Deno.test("новичок: последний шаг показывает опыт и ведёт в бой; на главной живой счёт дел", async () => {
  const t = await makeBot();
  await t.store.createPlayer(A, "Лада", "warrior", 100, { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0, tut: { n: 5 } } as any);
  await t.db.exec(`update eltar.players set level = 4, xp = 100 where id = ${A}`);
  const p = (await t.store.getPlayer(A))!, s = step(p)!;
  assertEquals([s.s.a.a, s.ready], ["go", false]);
  assertMatch(s.s.hint, /^До 5 уровня \d+ ✨ опыта\./);
  p.data.energy = 0;
  assertEquals(step(p)!.s.a, { a: "q" });
  p.level = 5;
  assert(step(p)!.ready);
  await t.db.exec(`update eltar.players set level = 30, data = jsonb_set(data, '{q}', '{"day":"2026-12-17","list":[{"id":"kills","need":1,"base":0,"done":true}]}') where id = ${A}`);
  t.vk.reset();
  await t.press(A, { a: "home" });
  const kb = JSON.stringify(t.vk.calls.map((c) => c.params.keyboard));
  assertMatch(kb, /Сегодня: 0 из [1-9]/);
  assertNotMatch(kb, /Сегодня: 0 из 0|Сегодня: 1 из 1/);
  await t.db.close();
});

Deno.test("онлайн: ВК скрывает - показываю, кто недавно писал", async () => {
  const t = await makeBot();
  t.vk.members = [{ id: A }, { id: B }];
  await t.msg(A, "привет", { peer_id: C });
  t.vk.reset();
  await t.msg(A, "эль, онлайн", { peer_id: C });
  const x = out(t)[0];
  assertMatch(x, /Недавно писали[\s\S]*Игрок951\]: (только что|\d+ мин назад)/);
  assertNotMatch(x, /Игрок952/);
  await t.db.close();
});

Deno.test("«анкета» ответом человеку работает без имени, сама по себе - только по имени", async () => {
  const C = 2_000_000_078, t = await makeBot({ named: true, seed: 3 });
  await t.msg(7002, "привет всем", { peer_id: C });
  await t.bot.chat.extra.setExt(C, { loose: false });
  const say = async (w: string, r?: unknown) => { t.vk.reset(); t.advance(600_000); await t.msg(7001, w, { peer_id: C, ...(r ? { reply_message: r } : {}) }); return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n"); };
  const voice = { from_id: 7002, conversation_message_id: 5, text: "", attachments: [{ type: "audio_message" }] };
  assertEquals(/^📜 Игрок7002/.test(await say("Анкета", voice)), true);
  await say("анкета"); // первый раз бот подсказывает, как звать
  assertEquals(await say("анкета"), "");
  assertEquals(await say("анкета твоя понравилась", voice), "");
  await t.db.close();
});

Deno.test("обычная беседа: команды без «Эль», а разговор с теми же словами - мимо", async () => {
  for (const x of ["топ", "топ недели", "погода", "погода Казань", "курс доллара", "шар повезёт?", "выбери чай или кофе", "напомни 30м чай", "время в Токио", "гороскоп овен"]) assertEquals(needCall(x, false), null, x);
  for (const x of ["погода сегодня ужас", "погода у нас так себе", "топ игра вчера была", "курс массажа", "шар не круглый", "кто сегодня дежурит", "я", "дурак", "шанс упустил", "почта не работает", "крокодил съел"]) assert(needCall(x, false), x);
  assert(lone("меню") && lone("викторина") && !lone("семья") && !lone("пойдём гулять"));
  const t = await makeBot({ named: true });
  const say = async (x: string) => { t.vk.reset(); t.advance(10 * 60_000); await t.msg(B, x, { peer_id: C }); return out(t); };
  await say("всем привет");
  assertMatch((await say("погода"))[0], /«погода Казань»/);
  assertMatch((await say("меню"))[0], /Меню беседы/);
  assertMatch((await say("2+2"))[0], /= 4/);
  for (const x of ["погода сегодня ужас", "24/7", "5-6", "топ игра вчера была"]) assertEquals(await say(x), [], x);
  await t.db.close();
});
