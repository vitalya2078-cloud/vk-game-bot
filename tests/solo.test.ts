// Другие названия команд: каждое ведёт к настоящей команде, разговор не цепляет, ответом человеку не срабатывает.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { solo, SOLO } from "../supabase/functions/eltar/solo.ts";
import { parseWhen } from "../supabase/functions/eltar/chat2.ts";

const A = 7201, B = 7202, MIN = 60_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const LOST = /такой команды в моей книге нет|этих слов не разобрал|Перо замерло|Не знаю «/;
const say = async (t: T, C: number, w: string, x: Record<string, unknown> = {}) => { t.vk.reset(); await t.msg(A, w, { peer_id: C, ...x }); return t.vk.out().map((m: any) => String(m.message)).join("\n"); };

Deno.test("другие названия команд: бот отвечает на каждое без имени", async () => {
  const t = await makeBot({ named: true, seed: 3 }), bad: string[] = [];
  t.vk.chatAdmins = [A];
  let C = 2_000_002_000;
  const by = new Map<string, string>();
  for (const [w, to] of SOLO) { assertEquals(w, w.toLowerCase().trim()); assert(!SOLO.has(to), `${w} → ${to} → ещё раз`); if (!by.has(to)) by.set(to, w); }
  for (const [to, w] of by) {
    C++; t.advance(5 * MIN);
    await t.msg(B, "всем привет", { peer_id: C }); await t.msg(A, "всем привет", { peer_id: C });
    const s = await say(t, C, w);
    if (LOST.test(s) || (!s && !t.vk.calls.length)) bad.push(`${w} → ${to}: ${s.slice(0, 60) || "тишина"}`);
  }
  assertEquals(bad, []);
  await t.db.close();
});

Deno.test("другие названия: разговор, ответ человеку и своё слово беседы не трогаем", async () => {
  for (const w of ["шутка", "какой сегодня день", "есть кто живой", "праздник", "мешок картошки", "доллар упал", "кто онлайн завтра", "ты тут", "ты живой", "погода в норме", "погода сегодня ужас", "включи свет", "выключи телефон", "передать 100 крон", "мой ник нравится", "собери всех", "правила чата нарушать нельзя"]) assertEquals(solo(w), null, w);
  assertEquals(["включить капчу", "отключить антимат", "рандом 1 50", "мой день рождения 5 мая 2001", "у меня др 31 декабря", "Топ чатов!"].map(solo), ["капча вкл", "антимат выкл", "выбери от 1 до 50", "мой др 5.5.2001", "мой др 31.12", "топ бесед"]);
  assertEquals([parseWhen("через час чай", 0), parseWhen("полчаса чай", 0), parseWhen("через 2 часа чай", 0), parseWhen("часы купить", 0)], [{ at: 60 * MIN, body: "чай" }, { at: 30 * MIN, body: "чай" }, { at: 120 * MIN, body: "чай" }, null]);
  const t = await makeBot({ named: true }), C = 2_000_002_900;
  t.vk.chatAdmins = [A];
  await t.msg(B, "всем привет", { peer_id: C });
  assertMatch(await say(t, C, "правила чата"), /Правила не заданы/); // раньше слово «чата» становилось новыми правилами
  assertNotMatch(await say(t, C, "мешок", { reply_message: { from_id: B, conversation_message_id: 3, text: "x" } }), /Баланс/);
  await say(t, C, "Эль, алиас мешок = кто я");
  assertNotMatch(await say(t, C, "мешок"), /Баланс/);
  await t.db.close();
});
