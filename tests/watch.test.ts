// Сбор чужих команд: пары «команда и ответ», без имён, список владельцу в назначенный час один раз
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { keyOf, known, type Msg, pairs, plain, report, WATCH } from "../supabase/functions/eltar/watch.ts";
import { makeBot } from "./harness.ts";

const G = 777, U = 101;
const msg = (id: number, from_id: number, text: string, x: Partial<Msg> = {}): Msg => ({ conversation_message_id: id, from_id, text, date: 1000 + id, ...x });

Deno.test("сбор: чужой ответ сходится с командой, наш ответ виден, болтовня и события не путают", () => {
  const l = pairs([
    msg(1, U, "Ирис, фармить 50"), msg(2, -5, "Зачёт! [id101|Вася] +4", { keyboard: { buttons: [[{ action: { label: "Ещё" } }]] } }),
    msg(3, U, "викторина"), msg(4, -G, "Вопрос"), msg(5, -5, "Вопрос дня"),
    msg(6, U, "я сегодня ходил в магазин и купил там очень много всего"), msg(7, -6, "Доброе утро, чат!"),
    msg(8, U, "мяу-команда"), msg(9, 102, "ага"), msg(10, -5, "Готово", { reply_message: { conversation_message_id: 8, from_id: U, text: "мяу-команда" } }),
    msg(11, -5, "", { action: { type: "x" } }),
  ], G);
  assertEquals(l.map((x) => [x.bot, x.cmd, x.ok]), [[5, "фармить N", 0], [5, "викторина", 1], [6, "~доброе утро чат", 0], [5, "мяу-команда", 0]]);
  assertEquals([l[0].reply, l[0].btn], ["Зачёт! @имя +4", "Ещё"]);
  assertEquals(plain("Пётр Иванов, звони +7 900 123-45-67, https://vk.com/id5 и @durov", new Set(["пётр", "иванов"])), "@имя, звони №, (ссылка) и @имя");
  assertEquals(plain("[https://vk.com/id7|Лис] вышел, Zhen'ka рад\n🗺 Город: Омск\nРепутация: 5", new Set(["zhen'ka"])), "@имя вышел, @имя рад\n🗺 Город: …\nРепутация: 5");
  assertEquals(pairs([msg(1, U, "канонир"), msg(2, -7, "Вася дал правильный ответ")], G).map((x) => x.cmd), ["~вася дал правильный"]);
  assertEquals(keyOf("!Бан [id5|Вася] 10 дней"), "бан N дней");
  assert(known("викторина") && known("обнять") && known("дуэль") && !known("фармить космос") && !known("мяу-команда"));
});

Deno.test("сбор: идёт из расписания, с прошлого места, в срок присылает список владельцу один раз и потом стирает", async () => {
  const OWNER = 900, X = 2_000_000_077, t = await makeBot({ owner: OWNER, named: true });
  await t.db.exec(`insert into eltar.chats (peer_id) values (${X}) on conflict do nothing;
    insert into eltar.chat_cards (peer_id, slot, cmid, body, stick, until, sent_at) values (${X}, 'x', 300, '{}', false, now(), now())`);
  const base = t.vk.call.bind(t.vk), log = new Map<number, Msg>(), asked: number[] = [];
  // deno-lint-ignore no-explicit-any
  (t.vk as any).call = (m: string, p: any) => {
    if (m !== "messages.getByConversationMessageId" || p.peer_id !== X) return base(m, p);
    const ids = String(p.conversation_message_ids).split(",").map(Number);
    asked.push(ids[0]);
    return Promise.resolve({ items: ids.filter((i) => log.has(i)).map((i) => log.get(i)), profiles: [{ first_name: "Вася", last_name: "Пупкин" }] });
  };
  t.advance(WATCH.until - 86_400_000 - t.now());
  log.set(301, msg(301, U, "мяу-команда")); log.set(302, msg(302, -5, "Вася Пупкин мяукает"));
  assertMatch(await t.bot.watch.sweep(), /сбор команд: 1/);
  assertEquals(asked[0], 96);
  assertEquals(await t.bot.watch.sweep(), "");
  assertEquals(asked.at(-3), 298, "дальше с того места, где остановились");
  log.set(303, msg(303, U, "мяу-команда")); log.set(304, msg(304, -5, "ещё"));
  await t.bot.watch.sweep(); await t.bot.watch.sweep();
  t.vk.reset(); t.advance(86_400_000 + 1000);
  assertMatch(await t.bot.watch.sweep(), /список отправлен/);
  const text = t.vk.out().map((x) => String(x.message)).join("\n");
  assert(t.vk.out().every((x) => x.peer_id === OWNER));
  assertMatch(text, /❌ Не умеем[\s\S]*«мяу-команда», раз: 2\n +Группа.*@имя мяукает/);
  assertNotMatch(text, /Вася|Пупкин|[—–]/);
  t.vk.reset(); await t.bot.watch.sweep(); assertEquals(t.vk.out().length, 0);
  t.advance(WATCH.keep); assertMatch(await t.bot.watch.sweep(), /стёрты/);
  assertEquals(await t.store.watchList(), []);
  // длинный список делится на сообщения, которые ВК примет
  const long = report(Array.from({ length: 150 }, (_, i) => ({ bot: 5, cmd: `кря${"абвгдежзик"[i % 10]}${"лмнопрстуф"[Math.floor(i / 10) % 10]}${i > 99 ? "ъ" : ""}`, n: 1, ok: 0, reply: "б".repeat(300), btn: "кнопка" })), new Map());
  assert(long.length > 3 && long.every((x) => x.length < 4000));
  await t.db.close();
});
