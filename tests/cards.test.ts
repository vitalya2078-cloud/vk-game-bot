// Порядок в беседе: одно личное сообщение на человека, карточки игр держатся внизу чата.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { OWN_MIN, personalText, STICK } from "../supabase/functions/eltar/cards.ts";

const CHAT = 2_000_000_070, A = 901, B = 902;
type T = Awaited<ReturnType<typeof makeBot>>;
const toChat = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === CHAT);
const deleted = (t: T) => t.vk.calls.filter((c) => c.method === "messages.delete").map((c) => String(c.params.cmids));
const say = (t: T, u: number, text: string, cmid: number) => t.msg(u, text, { peer_id: CHAT, conversation_message_id: cmid });
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");

Deno.test("что считается личным", () => {
  for (const w of ["моя стата", "стата 30", "Топ реп", "герой", "помощь", "команды", "погода Казань", "онлайн", "напомни 5м чай", "отключённые команды"]) assert(personalText(w), w);
  for (const w of ["набег", "охота", "викторина", "мут 10м", "варн", "правила", "брак", "кто герой", "обнять", "созыв", "#устав"]) assert(!personalText(w), w);
});

Deno.test("личное: одно сообщение на человека в беседе, в личку ничего, вкладки правят его же", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  t.vk.reset();
  await say(t, A, "Эль, меню", 1);
  const first = t.vk.cmid;
  assertMatch(toChat(t)[0].params.message, /^🏛 Меню беседы/, "без подписи, чей вызов");
  await t.press(A, { a: "cm", t: "game" }, CHAT, first);
  await t.press(A, { a: "cmA", t: "game", k: "hero" }, CHAT, first);
  const e = t.vk.last("messages.edit");
  assertEquals(e.cmid, first);
  assert(kbPayloads(e).some((p) => p.a === "cm"), "есть возврат в меню");
  await say(t, A, "Эль, моя стата", 2);
  assertEquals(deleted(t), [String(first)], "прежний ответ убран");
  // чужое сообщение: второй участник получает своё, это не трогает
  const mine = t.vk.cmid;
  await t.press(B, { a: "cm", t: "fun" }, CHAT, mine);
  assertMatch(t.vk.last().message, /Досуг/);
  assertEquals(deleted(t).length, 1);
  // ошибки команд заменяют своё же сообщение
  await say(t, A, "Эль, мут 10м", 3);
  assertEquals(deleted(t).at(-1), String(mine));
  assert(t.vk.calls.every((c) => c.method !== "messages.send" || c.params.peer_id === CHAT), "в личку ничего не ушло");
  await t.db.close();
});

Deno.test("личный ответ остаётся на месте: перепиской его не поднимает, повтора нет", async () => {
  const t = await makeBot();
  for (const cmd of ["Эль, меню", "Эль, анкета", "Эль, кто я"]) {
    await say(t, A, cmd, t.vk.cmid + 1);
    const c = t.vk.cmid;
    t.vk.reset();
    t.advance(STICK.secs * 1000);
    await say(t, B, "ку", c + STICK.gap);
    t.advance(OWN_MIN * 60_000);
    await say(t, B, "ку", c + 5 * STICK.gap);
    assertEquals([toChat(t).length, deleted(t).length], [0, 0], cmd);
  }
  t.vk.reset();
  // меню из лички прошлой версии
  await t.press(A, { a: "cm", t: "fun", cp: CHAT });
  assertMatch(snack(t), /в самой беседе/);
  await t.db.close();
});

Deno.test("набег держится внизу: поднимается после переписки, старая копия удаляется, кнопки живы", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "ck", k: "raid" }, CHAT);
  const card = t.vk.cmid, hit = kbPayloads(t.vk.last())[0];
  t.vk.reset();
  t.advance(STICK.secs * 1000);
  await say(t, B, "привет", card + STICK.gap - 1);
  assertEquals(toChat(t).length, 0, "рано");
  await Promise.all([say(t, B, "как дела", card + STICK.gap), say(t, A, "норм", card + STICK.gap + 1)]);
  assertEquals(toChat(t).length, 1, "поднялась один раз");
  assertMatch(toChat(t)[0].params.message, /Набег на беседу/);
  assertEquals(deleted(t), [String(card)]);
  const moved = t.vk.cmid;
  // нажали на старую копию - правим живую
  await t.press(A, hit, CHAT, card);
  assertEquals(t.vk.last("messages.edit").cmid, moved);
  // повторный вызов набега: карточка внизу, прежняя убрана
  await t.press(B, { a: "ck", k: "raid" }, CHAT);
  assertEquals(deleted(t).at(-1), String(moved));
  // победа: итог новым сообщением, карточки больше нет и она не всплывает
  await t.db.query("update eltar.chat_raids set hp = 1");
  t.advance(60_000);
  await t.press(A, hit, CHAT, t.vk.cmid);
  assertMatch(t.vk.last().message, /Набег отбит/);
  t.vk.reset();
  t.advance(60_000);
  await say(t, B, "ура", 5000);
  assertEquals(toChat(t).length, 0);
  await t.db.close();
});

Deno.test("охота - одно сообщение, лобби и крестики тоже держатся внизу, время вышло - не всплывают", async () => {
  const t = await makeBot();
  for (const u of [A, B]) await t.press(u, { a: "cls", c: "warrior" });
  await t.press(A, { a: "ck", k: "hunt" }, CHAT);
  const h = t.vk.cmid;
  await t.press(B, { a: "ck", k: "hunt" }, CHAT);
  assertEquals(deleted(t).at(-1), String(h));
  await t.press(A, { a: "ck", k: "dun" }, CHAT);
  await t.msg(A, "Эль, крестики", { peer_id: CHAT, reply_message: { from_id: B } });
  t.vk.reset();
  t.advance(60_000);
  await say(t, B, "ку", 5000);
  assertEquals(toChat(t).length, 1, "вниз едет только самая свежая игра");
  t.vk.reset();
  t.advance(20 * 60_000);
  await say(t, B, "ку", 9000);
  assertEquals(toChat(t).length, 0);
  await t.db.close();
});
