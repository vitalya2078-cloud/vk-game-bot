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

Deno.test("что тут: беседа на одном экране, кнопки живые, скрытого создателя не называем", async () => {
  const t = await makeBot({ named: true, seed: 3 }), C = 2_000_002_900;
  t.vk.chatAdmins = [A];
  for (const x of ["всем привет", "как дела", "что нового"]) await t.msg(B, x, { peer_id: C });
  await t.msg(A, "Эль, правила Не шумим", { peer_id: C });
  const v = await say(t, C, "что тут");
  for (const re of [/^🏠 /, /💬 Сообщений сегодня: \d/, /📅 За неделю: \d/, /🪶 Летописец здесь с \d+ [а-я]+ \d{4}$/m]) assertMatch(v, re);
  assertNotMatch(v, /undefined|null|NaN|\[id\d+\|\]/);
  const kb = JSON.stringify(t.vk.out().at(-1)?.keyboard ?? "");
  for (const l of ["Правила", "Модеры", "Онлайн", "Актив"]) assertMatch(kb, new RegExp(l));
  for (const w of ["Что тут?", "инфо беседы", "о чате", "Эль, что за беседа?", "паспорт беседы"]) { t.advance(MIN); assertMatch(await say(t, C, w), /🪶 Летописец здесь/, w); }
  t.advance(MIN);
  for (const w of ["что тут происходит вообще", "а что тут", "что тут смешного?"]) assertNotMatch(await say(t, C, w), /🪶 Летописец здесь/, w);
  for (const k of ["rules", "mods", "online", "week"]) { t.vk.reset(); await t.press(A, { a: "cmA", t: "-", k }, C); assert(t.vk.calls.length, k); assert(!/уже не работает/.test(JSON.stringify(t.vk.calls)), k); }
  // создатель: виден, пока не скрыт из топов
  await t.db.query("update eltar.chats set admins = $1, ext = coalesce(ext, '{}'::jsonb) || $2 where peer_id = $3", [[A], JSON.stringify({ own: A }), C]);
  t.advance(MIN);
  assertMatch(await say(t, C, "что тут"), /👑 Создатель: /);
  await t.db.query("insert into eltar.ghosts values ($1)", [A]);
  t.advance(MIN);
  const hid = await say(t, C, "что тут"), place = await say(t, C, "рейтинг беседы");
  assertNotMatch(hid, /👑/);
  // счёт беседы тот же, что в рейтинге: сообщения скрытого тоже её
  assertEquals(Number(hid.match(/сегодня: (\d+)/)![1]) + 1, Number(place.match(/Сообщений: (\d+)/)![1]), "сам вопрос «рейтинг беседы» - ещё одно сообщение");
  assert(Number(hid.match(/За неделю: (\d+)/)![1]) >= Number(hid.match(/сегодня: (\d+)/)![1]));
  await t.db.close();
});
