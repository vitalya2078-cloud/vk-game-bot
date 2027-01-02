// Союз бесед: создание, код, эфир, фильтры, объявления, пересылка, ответы, выход и исключение.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { cleanLines } from "../supabase/functions/eltar/union.ts";

const C1 = 2_000_000_081, C2 = 2_000_000_082, C3 = 2_000_000_083, ADMIN = 1001, U = 1002, V = 1003;
type T = Awaited<ReturnType<typeof makeBot>>;
let n = 100;
const say = (t: T, u: number, text: string, peer: number, extra: Record<string, unknown> = {}) => t.msg(u, text, { peer_id: peer, conversation_message_id: ++n, ...extra });
const to = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => c.params);
const last = (t: T) => String(t.vk.last().message);

async function union(chats = [C2]) {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  for (const [c, name] of [[C1, "Таверна"], [C2, "Замок"], [C3, "Порт"]] as const) t.vk.titles.set(c, name);
  await say(t, ADMIN, "Эль, союз создать Северный ветер", C1);
  for (const c of chats) {
    t.advance(11_000);
    await say(t, ADMIN, "Эль, союз код", C1);
    const code = last(t).match(/вступить (\S+)/)![1];
    await say(t, ADMIN, `Эль, союз вступить ${code}`, c);
    assertMatch(last(t), /Мы в союзе «Северный ветер»/);
  }
  t.advance(61_000);
  t.vk.reset();
  return t;
}

Deno.test("текст для союза: ссылки и упоминания", () => {
  assertEquals(cleanLines("Привет\n[id1|Вася] зайди на site.ru/x https://a.b", 100), "Привет\nВася зайди на");
  assertEquals(cleanLines("@all сбор\nhttps://vk.me/join/x", 100, true), "all сбор\nhttps://vk.me/join/x");
});

Deno.test("союз: права, код одноразовый, список", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await say(t, U, "Эль, союз создать Тест", C1);
  assertMatch(last(t), /для админов/);
  await say(t, U, "Эль, эфир привет", C1);
  assertMatch(last(t), /не в союзе/);
  await say(t, ADMIN, "Эль, союз создать Северный ветер", C1);
  await say(t, ADMIN, "Эль, союз создать Ещё один", C1);
  assertMatch(last(t), /уже в союзе/);
  await say(t, ADMIN, "Эль, союз код", C1);
  const code = last(t).match(/вступить (\S+)/)![1];
  await say(t, ADMIN, `Эль, союз вступить ${code.toLowerCase()}`, C2);
  assert(to(t, C1).some((p) => /присоединилась/.test(p.message)));
  await say(t, ADMIN, `Эль, союз вступить ${code}`, C3);
  assertMatch(last(t), /Код не подошёл/);
  await say(t, ADMIN, "Эль, союз код", C2);
  assertMatch(last(t), /только главная/);
  await say(t, ADMIN, "Эль, союз ссылка вкл", C2);
  await say(t, U, "Эль, союз", C1);
  assertMatch(last(t), /👑 Беседа без названия ⬅[\s\S]*• 82\. \[https:\/\/vk\.me\/join/);
  await t.press(U, { a: "cmA", t: "more", k: "union" }, C1);
  assert(kbPayloads(t.vk.last()).some((p) => p.a === "cm"));
  await t.db.close();
});

Deno.test("эфир: всем беседам, пауза, выключение, фильтры получателя, без обращения молчит", async () => {
  const t = await union([C2, C3]);
  await say(t, U, "эфир начнётся в восемь", C1);
  assertEquals(t.vk.sent().length, 0, "обычный разговор");
  await say(t, U, "Эль, эфир Всем привет!\nКак дела? vk.cc/x", C1);
  for (const c of [C2, C3]) assertMatch(to(t, c)[0].message, /^📡 Игрок1002, «Таверна»\n\nВсем привет!\nКак дела\?$/);
  assertMatch(last(t), /Доставлено в 2 беседы\./);
  await say(t, U, "Эль, эфир ещё", C1);
  assertMatch(last(t), /Не так быстро/);
  await say(t, ADMIN, "Эль, союз эфир выкл", C2);
  await say(t, ADMIN, "Эль, антимат вкл", C3);
  assertEquals((await t.store.chat(C3)).antimat, true);
  t.advance(61_000);
  t.vk.reset();
  await say(t, U, "Эль, эфир вечером бой", C1);
  assertEquals([to(t, C2).length, to(t, C3).length], [0, 1]);
  assertMatch(last(t), /в 1 беседу из 2/);
  t.advance(61_000);
  t.vk.reset();
  await say(t, U, "Эль, эфир блядь", C1);
  assertEquals(to(t, C3).length, 0);
  assertMatch(last(t), /Не дошло/);
  // объявление проходит и при выключенном эфире, но только от модерации
  t.advance(61_000);
  await say(t, U, "Эль, объявление Турнир", C1);
  assertMatch(last(t), /для админов/);
  await say(t, ADMIN, "Эль, объявление Турнир в 20:00 https://vk.me/x", C1);
  assertMatch(to(t, C2).at(-1)!.message, /Объявление союза «Северный ветер»[\s\S]*https:\/\/vk\.me\/x/);
  // эфир можно закрыть рангом
  await say(t, ADMIN, "Эль, доступ эфир 1", C1);
  t.advance(61_000);
  await say(t, U, "Эль, эфир ку", C1);
  assertMatch(last(t), /для админов/);
  await t.db.close();
});

Deno.test("ответ возвращается к исходному сообщению, цепочка идёт дальше; пересылка с вложениями", async () => {
  const t = await union();
  await say(t, U, "Эль, эфир Кто на турнир?", C1);
  const src = n, copy = t.vk.cmid - 1; // последней ушла отметка о доставке
  await say(t, V, "ответ мы за!", C2, { reply_message: { from_id: -777, conversation_message_id: copy } });
  const back = to(t, C1).find((p) => /мы за!/.test(p.message))!;
  assertMatch(back.message, /^↩ Игрок1003, «Замок»/);
  assertEquals(back.forward, { peer_id: C1, conversation_message_ids: [src], is_reply: 1 });
  const backId = t.vk.cmid - 1;
  t.advance(11_000);
  await say(t, U, "ответ ждём", C1, { reply_message: { from_id: -777, conversation_message_id: backId } });
  assertMatch(to(t, C2).at(-1)!.message, /ждём/);
  // «ответ» не на сообщение союза - просто разговор
  t.vk.reset();
  await say(t, U, "ответ неверный", C1, { reply_message: { from_id: V, conversation_message_id: 5 } });
  assertEquals(t.vk.sent().length, 0);
  t.advance(11_000);
  await say(t, U, "Эль, переслать", C1, { reply_message: { from_id: V, conversation_message_id: 55, text: "фото" } });
  assertMatch(last(t), /для админов/);
  await say(t, ADMIN, "Эль, переслать 82", C1, { reply_message: { from_id: V, conversation_message_id: 55, text: "фото" } });
  const f = to(t, C2).at(-1)!;
  assertEquals(f.forward, { peer_id: C1, conversation_message_ids: [55] });
  await t.db.close();
});

Deno.test("выход и исключение: главная передаётся, копии закрыты, последняя закрывает союз", async () => {
  const t = await union([C2, C3]);
  await say(t, ADMIN, "Эль, союз исключить 83", C2);
  assertMatch(last(t), /только главная/);
  await say(t, ADMIN, "Эль, союз исключить 83", C1);
  assertMatch(to(t, C3).at(-1)!.message, /больше не в союзе/);
  assertEquals(await t.store.unionInfo(C3), null);
  await say(t, U, "Эль, эфир ку", C1);
  const copy = t.vk.cmid - 1;
  await say(t, ADMIN, "Эль, союз выйти", C1);
  assertEquals((await t.store.unionInfo(C2))!.owner, C2);
  assertEquals(await t.store.unionSource(C2, copy), null);
  await say(t, ADMIN, "Эль, союз выйти", C2);
  assertEquals((await t.db.query("select * from eltar.chat_unions")).rows.length, 0);
  await t.db.close();
});

Deno.test("союз: название беседы ссылкой, если беседа дала ссылку", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  for (const [c, name] of [[C1, "Таверна"], [C2, "Замок"], [C3, "Порт"]] as const) t.vk.titles.set(c, name);
  await say(t, ADMIN, "Эль, союз создать Северный ветер", C1);
  await say(t, ADMIN, "ссылка для топа https://vk.me/join/ZAMOK123", C2);
  const join = async (c: number) => {
    t.advance(11_000);
    await say(t, ADMIN, "Эль, союз код", C1);
    const code = last(t).match(/вступить (\S+)/)![1];
    await say(t, ADMIN, `Эль, союз вступить ${code}`, c);
  };
  await join(C2);
  assert(to(t, C1).some((p) => p.message.includes("присоединилась беседа «[https://vk.me/join/ZAMOK123|Замок]»")));
  await join(C3);
  assert(to(t, C1).some((p) => p.message.includes("присоединилась беседа «Порт»")));
  await say(t, U, "Эль, союз", C1);
  assertMatch(last(t), /82\. \[https:\/\/vk\.me\/join\/ZAMOK123\|Замок\][\s\S]*83\. Порт/);
  t.advance(11_000);
  await say(t, ADMIN, "Эль, союз ссылка выкл", C2);
  assertMatch(last(t), /ссылка для топа выкл/);
  await t.db.close();
});
