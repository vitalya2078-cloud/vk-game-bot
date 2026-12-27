// Викторина беседы: вопрос закрывается сам, ответ виден в той же карточке, подсказки, «Сдаёмся», повтор команды.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { guess, quizOf, quizRight, VQ } from "../supabase/functions/eltar/chatquiz.ts";
import { QUIZ_SECONDS } from "../supabase/functions/eltar/meta.ts";
import { BANK } from "../supabase/functions/eltar/quizbank.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const C = 2_000_000_001, A = 701, B = 702, HERO = 703;
type T = Awaited<ReturnType<typeof makeBot>>;
let id = 5000;
const say = (t: T, from: number, text: string) => t.msg(from, text, { peer_id: C, conversation_message_id: ++id });
const row = async (t: T) => (await t.db.query<any>("select * from eltar.chat_tables where kind = 'quiz' order by id desc limit 1")).rows[0];
const sends = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send").length;
const btns = (t: T) => kbPayloads(t.vk.last()).map((p) => p.k);

Deno.test("викторина: без ответа вопрос закрывается сам, ответ открыт в той же карточке, следующий вопрос новый", async () => {
  const t = await makeBot({ named: true });
  await say(t, A, "Эль, викторина");
  assertMatch(t.vk.last().message, /❓ Викторина Летописца/);
  assert(!/Бот должен/.test(t.vk.last().message));
  assertEquals(btns(t), ["hint", "give"]);
  const q = (await row(t)).state.i;
  t.vk.reset();
  t.advance(QUIZ_SECONDS * 1000 - 5000);
  await t.bot.remindSweep();
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.edit").length, 0, "время ещё есть");
  t.advance(6000);
  await Promise.all([t.bot.remindSweep(), t.bot.remindSweep()]);
  assertEquals([sends(t), t.vk.calls.filter((c) => c.method === "messages.edit").length], [0, 1]);
  const e = t.vk.last("messages.edit");
  assertMatch(e.message, /Время вышло/);
  assert(e.message.includes(quizOf(q).q) && e.message.includes(`Ответ: ${quizOf(q).a[0]}`));
  assertEquals(kbPayloads(e).map((p) => p.k), ["new"]);
  t.vk.reset();
  await say(t, B, quizOf(q).a[0]);
  assertEquals(sends(t), 0, "поздний ответ - тишина");
  await t.press(B, kbPayloads(e)[0], C);
  assertMatch(t.vk.last().message, /❓ Викторина Летописца/);
  assert((await row(t)).state.i !== q);
  await t.db.close();
});

Deno.test("викторина: повтор команды показывает тот же вопрос, верный ответ один, награда с дневной нормой", async () => {
  const t = await makeBot();
  await t.press(HERO, { a: "cls", c: "warrior" });
  await say(t, A, "/викторина");
  const r = await row(t);
  await say(t, B, "/викторина");
  assertEquals((await row(t)).id, r.id);
  assertMatch(t.vk.last().message, /ещё ждёт ответа/);
  await say(t, B, "точно не это");
  t.vk.reset();
  const ans = quizOf(r.state.i).a[0];
  await Promise.all([say(t, HERO, ` ${ans.toUpperCase()}! `), say(t, B, ans)]);
  const win = t.vk.sent().filter((x) => /🎉 Верно/.test(x));
  assertEquals(win.length, 1);
  assert(win[0].includes(quizOf(r.state.i).q), "вопрос остаётся рядом с ответом");
  assertEquals((await t.store.chatMember(C, HERO)).rep + (await t.store.chatMember(C, B)).rep, 1);
  await t.db.query(`insert into eltar.chat_uses (peer_id, user_id, cmd, day, n, at) values (${C}, ${A}, 'верный ответ', '2026-12-18', ${VQ.daily}, now()) on conflict do nothing`);
  await say(t, A, "/викторина");
  await say(t, A, `Эль, ${quizOf((await row(t)).state.i).a[0]}`);
  assertMatch(t.vk.last().message, /🎉 Верно[\s\S]*на сегодня собраны/);
  assertEquals((await t.store.chatMember(C, A)).rep, 0);
  await t.db.close();
});

Deno.test("викторина: подсказки в той же карточке, сдаться сразу может начавший, остальные через полминуты", async () => {
  const t = await makeBot({ named: true });
  await say(t, A, "Эль, викторина");
  await t.db.query(`update eltar.chat_tables set state = jsonb_set(state, '{i}', '${BANK.findIndex((x) => x.a[0] === "канберра")}')`);
  const [hint, give] = kbPayloads(t.vk.last());
  t.vk.reset();
  await t.press(B, hint, C);
  assertMatch(t.vk.last("messages.edit").message, /💡 [▪А-Я ]*[А-Я]/);
  await say(t, B, "подсказка");
  await t.press(B, hint, C);
  assertEquals((await row(t)).state.h, VQ.hints);
  assert(!kbPayloads(t.vk.last("messages.edit")).some((p) => p.k === "hint"));
  assertEquals(sends(t), 0);
  await t.press(B, give, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /подумать ещё/);
  assertEquals((await row(t)).status, "active");
  await say(t, A, "Сдаюсь");
  assertMatch(t.vk.last("messages.edit").message, /Сдаёмся! Вот ответ[\s\S]*канберра/);
  assertEquals((await row(t)).status, "done");
  await t.press(B, hint, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /уже закрыт/);
  t.vk.reset();
  await say(t, A, "сдаюсь");
  await say(t, A, "подсказка");
  assertEquals(sends(t), 0, "без вопроса это обычные слова");
  await say(t, A, "Эль, викторина");
  t.advance(31_000);
  await t.press(B, kbPayloads(t.vk.last())[1], C);
  assertMatch(t.vk.last("messages.edit").message, /Вот ответ/);
  await t.db.close();
});

Deno.test("викторина: вопросы про Эльтар только тем, у кого есть герой; ответы сравниваются без регистра и знаков", async () => {
  const t = await makeBot({ seed: 5 });
  await t.press(HERO, { a: "cls", c: "warrior" });
  const seen: number[] = [], ours: number[] = [];
  for (let k = 0; k < 60; k++) {
    await say(t, k % 2 ? A : HERO, "/викторина");
    const { state: { i }, id: n } = await row(t);
    if (i >= 1000) assertEquals(k % 2, 0), ours.push(i);
    seen.push(i);
    await t.db.query(`update eltar.chat_tables set status = 'done' where id = ${n}`);
  }
  assertEquals(new Set(seen).size, seen.length, "без повторов");
  assert(quizRight(BANK.findIndex((x) => x.a[0] === "тихий"), "Тихий океан!!"));
  assert(!quizRight(0, "") && !quizRight(0, "океан"));
  await t.db.close();
});

Deno.test("викторина: на неверный ответ бот откликается, болтовню и команды не трогает, опечатку прощает", async () => {
  for (const x of ["Пиранья", "Лев Толстой", "щука"]) assert(guess(x), x);
  for (const x of ["привет", "ха ха", "кто знает", "топ", "бан", "мут 5м", "правила", "обнять", "как дела?"]) assert(!guess(x), x);
  assert(quizRight(4, "Канбера") && quizRight(4, "это Канберра") && !quizRight(4, "не Канберра") && !quizRight(4, "Сидней") && !quizRight(1, "Пари"));
  const t = await makeBot({ named: true });
  await say(t, A, "викторина");
  t.vk.reset();
  await say(t, B, "Абракадабра");
  assertMatch(t.vk.last().message, /❌ «Абракадабра» мимо/);
  for (let i = 0; i < 12; i++) await say(t, B, "Абракадабра");
  assert(sends(t) <= VQ.miss, "не засоряем беседу");
  await say(t, B, quizOf((await row(t)).state.i).a[0]);
  assertMatch(t.vk.last().message, /Верно/);
  await t.db.close();
});
