// «Эль, …»: на прямое обращение бот отвечает всегда, но не шумит. И сбой базы или ВК в беседе не оставляет человека в тишине.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import type { Rpc } from "../supabase/functions/eltar/store.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const C = 2_000_000_001, ADM = 1, U = 2, MIN = 60_000;
async function start() {
  const t = await makeBot({ seed: 3, grow: true, named: true });
  t.vk.chatAdmins = [ADM];
  let id = 10;
  await t.msg(ADM, "Эль, меню", { peer_id: C, conversation_message_id: ++id });
  t.advance(10 * MIN);
  /** Написать в беседу: что ответили там и что ушло в личку. */
  const say = async (u: number, text: string, extra: Record<string, unknown> = {}) => {
    t.vk.reset();
    await t.msg(u, text, { peer_id: C, conversation_message_id: ++id, ...extra });
    const out = t.vk.out(), here = out.filter((p) => p.peer_id === C);
    return { here: here.map((p) => String(p.message)), dm: out.filter((p) => p.peer_id !== C).map((p) => String(p.message)), last: here.at(-1) };
  };
  return { ...t, say };
}

Deno.test("«Эль, игры», «досуг», «вместе», «ещё»: вкладки меню, герой не нужен", async () => {
  const t = await start();
  for (const [words, head] of [
    [["Эль, игры", "эль игры", "/игры", "Эль, хочу играть", "Эль, поиграем?", "Эль, давай поиграем!"], /^🎮 Игры беседы/],
    [["Эль, досуг", "Летописец, досуг", "Эль, мне скучно"], /^🎲 Досуг/], [["Эль, вместе"], /^💞 Вместе/], [["Эль, ещё", "Эль, еще"], /^🧰 Ещё/],
    [["Эль, помоги", "Эль, что ты умеешь?", "Эль, ты кто?"], /^❓ Помощь/],
  ] as [string[], RegExp][]) {
    for (const w of words) {
      const r = await t.say(U, w);
      assertEquals(r.here.length, 1, w);
      assertMatch(r.here[0], head, w);
      t.advance(5 * MIN);
    }
  }
  for (const w of ["вместе", "ещё", "защита", "права"]) assertEquals((await t.say(U, w)).here, [], `без имени: ${w}`);
  await t.db.close();
});

Deno.test("«Эль, защита», «права», «проверка»: админу настройки в личку, участнику обычный отказ", async () => {
  const t = await start();
  for (const [w, head] of [["защита", /🛡 Защита/], ["антиспам", /🛡 Защита/], ["модерация", /⚖ Наказания/], ["права", /🩺 Проверка/], ["проверка", /🩺 Проверка/], ["настроить", /⚙ Настройки беседы/]] as [string, RegExp][]) {
    const r = await t.say(ADM, `Эль, ${w}`);
    assertMatch(r.dm.at(-1) ?? "", head, w);
    assertEquals(r.here.length, 1, "в беседе только пометка");
    t.advance(5 * MIN);
    const no = await t.say(U, `Эль, ${w}`);
    assertEquals(no.dm, []);
    assertMatch(no.here.join(), /только для администраторов/, w);
    t.advance(5 * MIN);
  }
  await t.db.close();
});

Deno.test("«Эль, …» без такой команды: короткий ответ с меню и помощью, не чаще раза в пару минут", async () => {
  const t = await start();
  const r = await t.say(U, "Эль, ты тут?");
  assertEquals(r.here.length, 1);
  assertMatch(r.here[0], /^🧠/);
  assertEquals(kbPayloads(r.last!).map((p) => p.a), ["cm", "hlp"]);
  assertEquals((await t.say(U, "Эль, ау")).here, []);
  assertEquals((await t.say(ADM, "Летописец, абракадабра")).here, [], "счёт общий на беседу");
  assertMatch((await t.say(U, "Эль, моя стата")).here.join(), /📇/, "настоящие команды ждать не должны");
  t.advance(3 * MIN);
  assertMatch((await t.say(U, "Эль, 😀")).here.join(), /^🧠/);
  assertMatch((await t.say(U, "Эль, привет")).here.join(), /^🧠/, "приветствия отвечают как прежде");
  await t.db.close();
});

Deno.test("разговор об эле без запятой: молчим и ничего не запускаем", async () => {
  const t = await start();
  for (const s of ["эль пиво вкусное", "эль хороший напиток", "эль варят из солода", "а эль люблю", "люблю эль, пиво не очень", "эль меню в баре", "эль герой нашего времени", "эль мир прекрасен", "эльфы, привет", "Эля, ты где", "эль: холодный", "/фывапр", "!фыва", ", эль", "пиво, эль, сидр"]) {
    assertEquals((await t.say(U, s)).here, [], s);
    t.advance(5 * MIN);
  }
  assertMatch((await t.say(U, "эль топ")).here.join(), /АКТИВНОСТЬ БЕСЕДЫ/, "точная команда работает и без запятой");
  await t.db.close();
});

Deno.test("тихий режим: отвечаем только по имени", async () => {
  const t = await start();
  await t.bot.chat.extra.setExt(C, { quiet: true });
  for (const s of ["/игры", "/защита", "!фыва", "игры", "эль пиво вкусное"]) assertEquals((await t.say(U, s)).here, [], s);
  assertMatch((await t.say(U, "Эль, игры")).here.join(), /🎮 Игры беседы/);
  assertMatch((await t.say(U, "Эль, ты тут?")).here.join(), /^🧠/);
  assertEquals((await t.say(-5, "Эль, ты тут?")).here, [], "другому боту не отвечаем");
  await t.db.close();
});

Deno.test("отключённая команда по прямому обращению: говорим, что выключена, а не молчим", async () => {
  const t = await start();
  await t.bot.chat.extra.setExt(C, { off: ["погода"] });
  assertMatch((await t.say(U, "Эль, погода Казань")).here.join(), /выключили/);
  assertEquals((await t.say(U, "Эль, погода Казань")).here, []);
  await t.db.close();
});

/** Ломаем базу: дальше любой запрос падает. */
function breakDb(t: { store: unknown }, only?: RegExp): () => void {
  const box = t.store as { rpcRaw: Rpc }, was = box.rpcRaw;
  box.rpcRaw = ((fn, a) => !only || only.test(fn) ? Promise.reject(new Error("connection refused")) : was(fn, a)) as Rpc;
  return () => { box.rpcRaw = was; };
}

Deno.test("база упала: в беседе одно извинение на пару минут, болтовня без ответа, ошибок наружу нет", async () => {
  const t = await start(), back = breakDb(t);
  assertEquals((await t.say(U, "ну и денёк")).here, []);
  assertMatch((await t.say(U, "Эль, моя стата")).here.join(), /уронил перо/);
  for (const s of ["Эль, моя стата", "Эль, топ", "мут 5", "Эль, ау"]) assertEquals((await t.say(U, s)).here, [], s);
  assertMatch((await t.say(U, "Эль, моя стата", { peer_id: C + 1 })).dm.join(), /уронил перо/, "у другой беседы свой счёт");
  t.advance(3 * MIN);
  assertMatch((await t.say(ADM, "мут 5")).here.join(), /уронил перо/, "модератор узнаёт, что команда не прошла");
  // кнопка: всплывашка каждому, в чат ничего
  t.vk.reset();
  await t.press(U, { a: "isM" }, C);
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data.text), /уронил перо/);
  assertEquals(t.vk.sent(), []);
  // личка: вежливый ответ каждый раз
  for (let i = 0; i < 2; i++) {
    t.vk.reset();
    await t.msg(U, "сумка");
    assertMatch(t.vk.sent().join(), /уронил перо/);
  }
  back();
  t.advance(3 * MIN);
  assertMatch((await t.say(U, "Эль, моя стата")).here.join(), /📇/, "база вернулась, всё как прежде");
  await t.db.close();
});

Deno.test("сбой только в карточках: ответ всё равно приходит, один раз", async () => {
  const t = await start(), back = breakDb(t, /^c_card/);
  assertEquals((await t.say(U, "Эль, моя стата")).here.length, 1);
  assertEquals((await t.say(U, "Эль, игры")).here.length, 1);
  t.vk.reset();
  await t.press(U, { a: "cm", t: "fun" }, C, 77);
  assertEquals(t.vk.sent().length, 1);
  assertMatch(t.vk.sent()[0], /🎲 Досуг/);
  back();
  await t.db.close();
});

Deno.test("ВК не принял карточку или правку: тот же ответ обычным сообщением; связь оборвалась: второго не шлём", async () => {
  for (const [err, n] of [["VK 911: Keyboard format is invalid", 1], ["The operation timed out", 0]] as const) {
    const t = await start(), call = t.vk.call.bind(t.vk);
    t.vk.call = ((m: string, p: Record<string, unknown>) => m === "messages.edit" || (m === "messages.send" && p.peer_ids) ? Promise.reject(new Error(err)) : call(m, p)) as typeof t.vk.call;
    const r = await t.say(U, "Эль, моя стата");
    assertEquals(r.here.filter((x) => /📇/.test(x)).length, n, err);
    t.vk.reset();
    await t.press(U, { a: "cm", t: "fun" }, C, 77);
    assert(t.vk.sent().filter((x) => /🎲 Досуг/.test(x)).length <= 1);
    await t.db.close();
  }
});

Deno.test("ВК не отвечает совсем: событие заканчивается без ошибки и без бесконечных попыток", async () => {
  const t = await start();
  let n = 0;
  t.vk.call = (() => (n++, Promise.reject(new Error("VK 7: Permission to perform this action is denied")))) as typeof t.vk.call;
  await t.msg(U, "Эль, моя стата", { peer_id: C, conversation_message_id: 500 });
  await t.press(U, { a: "cm", t: "fun" }, C, 77);
  await t.msg(U, "меню");
  assert(n < 30, `${n}`);
  await t.db.close();
});
