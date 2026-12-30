// Викторина беседы: вопрос закрывается сам, ответ виден в той же карточке, подсказки, «Сдаёмся», повтор команды.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { guess, quizOf, quizRight, VQ } from "../supabase/functions/eltar/chatquiz.ts";
import { QUIZ, QUIZ_SECONDS } from "../supabase/functions/eltar/meta.ts";
import { BANK } from "../supabase/functions/eltar/quizbank.ts";
import { pool, priceOf, topicOf } from "../supabase/functions/eltar/quizcat.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const C = 2_000_000_001, A = 701, B = 702, HERO = 703;
type T = Awaited<ReturnType<typeof makeBot>>;
let id = 5000;
const say = (t: T, from: number, text: string) => t.msg(from, text, { peer_id: C, conversation_message_id: ++id });
const row = async (t: T) => (await t.db.query<any>("select * from eltar.chat_tables where kind = 'quiz' order by id desc limit 1")).rows[0];
const sends = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send").length;
const btns = (t: T) => kbPayloads(t.vk.last()).map((p) => p.k);

const fix = (t: T, a: string) => t.db.query(`update eltar.chat_tables set state = jsonb_set(state, '{i}', '${BANK.findIndex((x) => x.a[0] === a)}')`);
// картинка к вопросу приходит правкой той же карточки: её не считаем
const edits = (t: T) => t.vk.calls.filter((c) => c.method === "messages.edit" && !c.params.attachment).length;

Deno.test("викторина: раз в две минуты новое сообщение с ещё одной буквой, потом ответ новым сообщением", async () => {
  const t = await makeBot({ named: true });
  await say(t, A, "викторина");
  assertMatch(t.vk.last().message, /❓ Викторина · [\s\S]*🔤 ▪[▪ ]*\(\d+ букв[аы]?\)[\s\S]*буква через 2 мин/);
  assertEquals(btns(t), ["hint", "give"]);
  await fix(t, "канберра");
  t.vk.reset();
  t.advance(QUIZ_SECONDS * 1000 - 5000);
  await t.bot.remindSweep();
  assertEquals(sends(t), 0, "ещё рано");
  t.advance(6000);
  for (let h = 1; h <= VQ.hints; h++) {
    t.vk.reset();
    await Promise.all([t.bot.remindSweep(), t.bot.remindSweep()]);
    assertEquals([sends(t), edits(t)], [1, 0], `подсказка ${h}`);
    const m = t.vk.last().message, mask = m.match(/🔤 ([▪А-Я ]+?)   \(/)![1];
    assertMatch(m, new RegExp(`Подсказка ${h}: открываю букву`));
    assertEquals(mask.replace(/[▪ ]/g, "").length, h, mask);
    assert(t.vk.calls.some((c) => c.method === "messages.delete"), "прежний вопрос не копится");
    await t.bot.remindSweep();
    assertEquals(sends(t), 1, "не чаще раза в две минуты");
    t.advance(QUIZ_SECONDS * 1000 + 1000);
  }
  t.vk.reset();
  await Promise.all([t.bot.remindSweep(), t.bot.remindSweep()]);
  assertEquals([sends(t), edits(t)], [1, 0]);
  const e = t.vk.last();
  assertMatch(e.message, /Время вышло[\s\S]*Столица Австралии[\s\S]*Ответ: канберра/);
  assertEquals(kbPayloads(e).map((p) => p.k), ["new", "menu"]);
  t.vk.reset();
  await say(t, B, "канберра");
  assertEquals(sends(t), 0, "поздний ответ - тишина");
  await t.press(B, kbPayloads(e)[0], C);
  assertMatch(t.vk.last().message, /❓ Викторина · /);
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

Deno.test("викторина: подсказку можно взять раньше, всё новыми сообщениями; сдаться сразу может начавший", async () => {
  const t = await makeBot({ named: true });
  await say(t, A, "Эль, викторина");
  await fix(t, "канберра");
  const [hint, give] = kbPayloads(t.vk.last());
  for (let h = 1; h <= VQ.hints; h++) {
    t.vk.reset();
    if (h % 2) await t.press(B, hint, C); else await say(t, B, "подсказка");
    assertEquals([sends(t), edits(t)], [1, 0]);
    assertMatch(t.vk.last().message, new RegExp(`Подсказка ${h}:`));
  }
  assertEquals(btns(t), ["give"]);
  assertMatch(t.vk.last().message, /ответ через 2 мин/);
  await t.press(B, give, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /подумать ещё/);
  assertEquals((await row(t)).status, "active");
  t.vk.reset();
  await say(t, A, "Сдаюсь");
  assertEquals([sends(t), edits(t)], [1, 0]);
  assertMatch(t.vk.last().message, /Сдаёмся! Вот ответ[\s\S]*канберра/);
  assertEquals((await row(t)).status, "done");
  await t.press(B, hint, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /уже закрыт/);
  t.vk.reset();
  await say(t, A, "сдаюсь");
  await say(t, A, "подсказка");
  assertEquals(sends(t), 0, "без вопроса это обычные слова");
  await say(t, A, "Эль, викторина");
  t.advance(31_000);
  const p = kbPayloads(t.vk.last())[1];
  t.vk.reset();
  await t.press(B, p, C);
  assertEquals([sends(t), edits(t)], [1, 0]);
  assertMatch(t.vk.last().message, /Вот ответ/);
  await t.db.close();
});

Deno.test("викторина: об игре не спрашивает никого, даже с героем; вопросы не повторяются; ответы сравниваются без регистра и знаков", async () => {
  const t = await makeBot({ seed: 5 });
  await t.press(HERO, { a: "cls", c: "warrior" });
  const seen: number[] = [];
  for (let k = 0; k < 60; k++) {
    await say(t, k % 2 ? A : HERO, "/викторина");
    const { state: { i }, id: n } = await row(t);
    assert(i < BANK.length);
    seen.push(i);
    await t.db.query(`update eltar.chat_tables set status = 'done' where id = ${n}`);
  }
  assertEquals(new Set(seen).size, seen.length, "без повторов");
  for (const x of [...BANK, ...QUIZ]) assert(!/эльтар|герой игры|в игре|кузниц|умение|чертог/i.test(x.q), x.q);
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

Deno.test("викторина: итог приходит раньше, чем исчезает вопрос, иначе ВК не прокручивает беседу вниз", async () => {
  const t = await makeBot({ named: true }), C = 2_000_000_095;
  await t.msg(1, "Эль, викторина", { peer_id: C });
  const [{ state }] = (await t.db.query<{ state: { i: number } }>("select state from eltar.chat_tables where peer_id = " + C)).rows;
  t.vk.reset();
  t.bot.chatlife.pause = 40;
  await t.msg(2, quizOf(state.i).a[0], { peer_id: C });
  const seen = () => t.vk.calls.map((c) => c.method).filter((m) => /^messages\.(send|delete)$/.test(m));
  assertEquals(seen(), ["messages.send"]);
  await new Promise((r) => setTimeout(r, 150));
  assertEquals(seen(), ["messages.send", "messages.delete"]);
  await t.db.close();
});

Deno.test("викторина: темы и цена на выбор, награда растёт с ценой, очки за день", async () => {
  const t = await makeBot();
  await t.press(HERO, { a: "cls", c: "warrior" });
  await say(t, A, "/викторина темы");
  const menu = kbPayloads(t.vk.last("messages.send"));
  assertEquals(menu.length, 9, "семь тем, любая и командами");
  await t.press(A, menu.find((p) => p.x === "geo")!, C);
  const prices = kbPayloads(t.vk.last("messages.edit")).filter((p) => p.k === "go");
  assertEquals(prices.map((p) => p.v), [100, 200, 300]);
  await t.press(A, prices[2], C);
  let r = await row(t);
  assertEquals([topicOf(r.state.i).k, priceOf(r.state.i)], ["geo", 300]);
  assertMatch(t.vk.last().message, /🌍 География · 💎 300[\s\S]*🎁 300 💎 · ⭐ \+1 · 🪙 150/);
  await say(t, HERO, quizOf(r.state.i).a[0]);
  assertMatch(t.vk.last().message, /\+300 💎 очков \(сегодня 300\), \+1 к репутации[\s\S]*\+150 🪙 герою/);
  // текстом: тема и цена
  await say(t, B, "/викторина природа 100");
  r = await row(t);
  assert(pool("nat", 100).includes(r.state.i), "из темы и цены");
  await say(t, B, quizOf(r.state.i).a[0]);
  await say(t, A, "/очки викторины");
  assertMatch(t.vk.last().message, /^💎 ОЧКИ ВИКТОРИНЫ ЗА СЕГОДНЯ:\n\n🥇 [^\n]+ - 300 💎\n🥈 [^\n]+ - 100 💎/);
  await t.db.close();
});

Deno.test("викторина командами: выбор команды, счёт команде по цене вопроса, итог", async () => {
  const t = await makeBot();
  await say(t, A, "/викторина команды");
  assertMatch(t.vk.last().message, /Викторина командами: выбирайте команду[\s\S]*🔴 Красные: пока никого/);
  const kb = kbPayloads(t.vk.last()), red = kb.find((p) => p.k === "jr")!, blue = kb.find((p) => p.k === "jb")!, go = kb.find((p) => p.k === "tgo")!;
  await t.press(A, red, C);
  await t.press(A, go, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /хотя бы один игрок/);
  await t.press(B, blue, C);
  assertMatch(t.vk.last("messages.edit").message, /🔴 Красные: [^\n]+\n🔵 Синие: [^\n]+/);
  await t.press(B, go, C);
  const r = await row(t);
  await say(t, B, quizOf(r.state.i).a[0]);
  assertMatch(t.vk.last().message, new RegExp(`🔵 Синим \\+${priceOf(r.state.i)} 💎\\. Счёт: 🔴 0 : ${priceOf(r.state.i)} 🔵`));
  await say(t, A, "/викторина конец");
  assertMatch(t.vk.last().message, /закончена[\s\S]*Победили 🔵 Синие/);
  await say(t, A, "/викторина конец");
  assertMatch(t.vk.last().message, /сейчас не идёт/);
  await t.db.close();
});
