// Большое обновление 1.01.2027: первый вечер до 5 уровня, Неделя Эльтара, сундук из бесед, Лига бесед, фонари,
// счётчик разделов в личке, титул Вестника.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { xpToNext } from "../supabase/functions/eltar/engine.ts";
import { focusK, weekFocus, weekIndex, WEEK_FOCUS } from "../supabase/functions/eltar/weekfocus.ts";
import { weekDays } from "../supabase/functions/eltar/league.ts";
import { CHEST, chestPrize } from "../supabase/functions/eltar/chest.ts";
import { LAMPS, lampsFor, lampTick, pagesOpen, PAGES } from "../supabase/functions/eltar/lamps.ts";
import { comebackView } from "../supabase/functions/eltar/comeback.ts";

const C = 2_000_000_071, A = 7301, B = 7302, H = 7303, DAY = 86_400_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = async (t: T, u: number, w: string, peer = C) => { t.vk.reset(); await t.msg(u, w, { peer_id: peer }); return t.vk.out().map((x) => String(x.message ?? "")).join("\n"); };

Deno.test("первые уровни вдвое короче, с 5 уровня кривая прежняя", () => {
  assertEquals([1, 2, 3, 4].map(xpToNext), [1, 2, 3, 4].map((l) => Math.round(20 * Math.pow(l, 1.65))));
  assertEquals(xpToNext(5), Math.round(40 * Math.pow(5, 1.65)));
  assert([1, 2, 3, 4].reduce((a, l) => a + xpToNext(l), 0) < 450, "до 5 уровня меньше 450 опыта");
});

Deno.test("Неделя Эльтара: режимы по кругу с понедельника по Москве, множитель только у одного", () => {
  const mon = Date.UTC(2026, 11, 27, 21, 0, 0); // 28 декабря 00:00 МСК, понедельник
  assertEquals(weekDays(weekIndex(mon)), { from: "2026-12-28", to: "2027-01-03" });
  assertEquals(weekIndex(mon - 1), weekIndex(mon) - 1);
  assertEquals(weekIndex(mon + 7 * DAY - 1), weekIndex(mon));
  const a = weekFocus(mon), b = weekFocus(mon + 7 * DAY);
  assert(a.id !== b.id && WEEK_FOCUS.includes(a));
  assertEquals(focusK(a.id, mon), 1.5);
  assertEquals(focusK(b.id, mon), 1);
  const p = { name: "Аня", level: 3, data: { wins: 10, tut: { n: 5 } } } as never;
  const v = comebackView(p, 1, ["• Новые фонари"], mon);
  assertMatch(v.text, /Новое в Эльтаре:\n• Новые фонари[\s\S]*Неделя/);
});

Deno.test("сундук из бесед: находки за общение, весть без героя, забирает герой, команды и «.» не в счёт", async () => {
  const t = await makeBot({ seed: 3 });
  t.bot.chat.chest!.tell = true;
  let out = "";
  for (let i = 1; i <= CHEST.marks[0]; i++) out += await say(t, A, `привет всем, сообщение ${i}`);
  assertMatch(out, /выпала находка из летописи/);
  assertEquals(await t.store.chestGet(A), 1);
  // до 30 сообщений больше вестей нет
  out = "";
  for (let i = 0; i < 5; i++) out += await say(t, A, `ещё немного болтовни ${i}`);
  assertNotMatch(out, /находк/);
  // точки и команды не считаются
  for (let i = 0; i < 40; i++) await say(t, B, ".");
  assertEquals(await t.store.chestGet(B), 0);
  assertMatch(await say(t, A, "сундук"), /Сундук из бесед: 1 находка[\s\S]*Открыть сундук может только герой/);
  // герой в личке забирает сундук сам
  await t.press(A, { a: "cls", c: "warrior" });
  const all = t.vk.out().map((x) => String(x.message ?? "")).join("\n");
  assertMatch(all, /Сундук из бесед: 1 находка/);
  assertEquals(await t.store.chestGet(A), 0);
  const p = (await t.store.getPlayer(A))!, x = chestPrize(1, 1);
  assert(p.data.mats.ore >= x.ore && p.data.mats.herb >= x.herb);
  // у героя находки копятся, «сундук» с кнопкой «Забрать»
  await t.press(H, { a: "cls", c: "mage" });
  for (let i = 1; i <= CHEST.marks[1]; i++) await say(t, H, `разговор героя номер ${i}`);
  assertEquals(await t.store.chestGet(H), 2);
  const gold = (await t.store.getPlayer(H))!.gold;
  await say(t, H, "сундук");
  await t.press(H, { a: "pk", m: "chest", k: "take" }, C);
  assertEquals(await t.store.chestGet(H), 0);
  assertEquals((await t.store.getPlayer(H))!.gold, gold + chestPrize(1, 2).gold);
  await t.db.close();
});

Deno.test("Лига бесед: в счёт идут те, кто писал 2 дня, нужно 3 таких человека, скрытые беседы не участвуют", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 28, 9) }); // понедельник, 12:00 МСК
  const D = 2_000_000_072;
  await say(t, A, "привет"); // беседы появились в базе
  await say(t, B, "привет", D);
  // счёт по дням пишет база по своим часам, поэтому дни кладём прямо в таблицу
  const put = (peer: number, u: number, day: string, n: number) =>
    t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values ($1, $2, $3, $4) on conflict (peer_id, day, user_id) do update set msgs = $4", [peer, u, day, n]);
  await t.db.query("delete from eltar.chat_activity");
  await put(C, A, "2026-12-28", 5);
  await put(C, A, "2026-12-29", 3);
  await put(D, B, "2026-12-28", 50);
  await put(D, B, "2026-12-29", 1);
  await put(D, H, "2026-12-28", 99); // один день - не в счёт
  for (const [peer, u] of [[C, 7311], [C, 7312], [D, 7313], [D, 7314]]) { await put(peer, u, "2026-12-30", 1); await put(peer, u, "2026-12-31", 1); }
  await put(2_000_000_073, 7315, "2026-12-30", 500); // беседа на двоих в Лигу не входит
  await put(2_000_000_073, 7315, "2026-12-31", 500);
  await put(2_000_000_073, 7316, "2026-12-30", 500);
  await put(2_000_000_073, 7316, "2026-12-31", 500);
  await put(C, H, "2026-12-27", 40); // прошлая неделя
  const { from, to } = weekDays(weekIndex(t.now()));
  const l = await t.store.league(from, to, 10);
  assertEquals(l.map((x) => [x.peer, x.score, x.people]), [[D, 55, 3], [C, 12, 3]]);
  assertMatch(await say(t, A, "лига бесед"), /Лига бесед[\s\S]*🥇 [^\n]+: 55[\s\S]*🥈 [^\n]+: \d/); // само «лига» тоже сообщение
  await t.db.query("update eltar.chats set hidden = true where peer_id = $1", [D]);
  assertEquals((await t.store.league(from, to, 10)).map((x) => x.peer), [C]);
  await t.db.close();
});

Deno.test("фонари: ночной подсчёт зажигавших, не больше трёх за день, страницы, титул в конце", async () => {
  assertEquals([0, 4, 5, 14, 15, 100].map(lampsFor), [0, 0, 1, 2, 3, 3]);
  assertEquals([pagesOpen(0), pagesOpen(3), pagesOpen(43)], [0, 1, PAGES.length]);
  assertEquals(PAGES.length * 2 + 1, LAMPS.all);
  const t = await makeBot({ start: Date.UTC(2027, 0, 2, 9) });
  await t.press(H, { a: "cls", c: "warrior" });
  const day = "2027-01-01";
  for (let i = 0; i < 12; i++) await t.db.query("insert into eltar.visits (day, player_id) values ($1, $2) on conflict do nothing", [day, 8000 + i]);
  await t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values ($1, $2, $3, 9), ($1, $4, $3, 2)", [C, H, day, B]);
  const r = await lampTick(t.store, t.now());
  assertEquals([r!.people, r!.add, r!.lit, r!.page], [13, 2, 2, 1]);
  assertEquals(await lampTick(t.store, t.now()), null, "второй раз за день не считаем");
  assertEquals(await t.store.lampMe(H), 1);
  assertEquals(await t.store.lampMe(B), 0, "двух сообщений мало");
  assertMatch(await say(t, H, "фонари", H), /горит|2 из 43[\s\S]*Вы зажигали дней: 1/);
  // последний день: горят все, герою с нужным числом дней титул
  await t.db.query("update eltar.lamp_days set days = $2 where user_id = $1", [H, LAMPS.need]);
  await t.store.kvSet("lamps", JSON.stringify({ lit: LAMPS.all - 1, d: day }));
  t.advance(DAY);
  await t.db.query("insert into eltar.visits (day, player_id) values ('2027-01-02', $1) on conflict do nothing", [H]);
  for (let i = 0; i < 6; i++) await t.db.query("insert into eltar.visits (day, player_id) values ('2027-01-02', $1) on conflict do nothing", [8100 + i]);
  const end = await lampTick(t.store, t.now());
  assertEquals(end!.lit, LAMPS.all);
  assertEquals(end!.titles, [H]);
  assert((await t.store.getPlayer(H))!.data.xt!.includes("lamp"));
  await t.db.close();
});

Deno.test("счётчик разделов в личке и титул Вестника", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "home" });
  await t.press(A, { a: "home" });
  assertEquals((await t.db.query("select * from eltar.dm_uses")).rows.length, 0, "копится в памяти");
  t.advance(6 * 60_000);
  await t.press(A, { a: "home" });
  const rows = (await t.db.query<{ a: string; n: number }>("select a, n from eltar.dm_uses order by a")).rows;
  assert(rows.some((x) => x.a === "home" && Number(x.n) === 3), JSON.stringify(rows));
  assertEquals(await t.store.titleAdd(A, "vest"), true);
  assertEquals(await t.store.titleAdd(A, "vest"), false);
  assert((await t.store.getPlayer(A))!.data.xt!.includes("vest"));
  await t.db.close();
});
