// «Сцена»: места, роли, очередь постов, события, напоминания и пропуск. И пометка, чьи кнопки в личном сообщении.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { ANY_EV, PLACES } from "../supabase/functions/eltar/places.ts";
import { awake, type SceneState } from "../supabase/functions/eltar/scene.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11, C = 12, H = 3_600_000;
// полдень по Москве: ночные правила не мешают
const NOON = Math.ceil(Date.now() / (24 * H)) * 24 * H + 9 * H;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async () => {
  const t = await makeBot({ owner: 900, start: NOON });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A, B, C]) await t.msg(u, "привет", { peer_id: CHAT });
  return t;
};
const say = (t: T, u: number, text: string) => (t.advance(3000), t.msg(u, text, { peer_id: CHAT }));
const shown = (t: T) => t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method) && Number(c.params.peer_id ?? c.params.peer_ids) === CHAT);
const last = (t: T) => String(shown(t).at(-1)?.params.message ?? "");
const btn = (t: T, k: string) => shown(t).filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.m === "sc" && p.k === k)!;
const st = async (t: T) => (await t.store.tblGet<SceneState>(CHAT, "scene"))?.state;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");

Deno.test("места: тексты чистые, хватает ролей и событий; ночь переезжает на утро", () => {
  assertEquals(PLACES.length, 8);
  for (const s of [...ANY_EV, ...PLACES.flatMap((p) => [p.t, p.about, ...p.roles, ...p.ev])]) assertNotMatch(s, /—| - |\|/);
  for (const p of PLACES) { assert(p.roles.length >= 6 && p.ev.length >= 5); assert(p.roles.every((r) => r.length <= 40)); }
  const d = Date.UTC(2026, 11, 25);
  assertEquals(awake(d + 9 * H), d + 9 * H);
  assertEquals(new Date(awake(d + 20.5 * H)).getUTCHours(), 6); // 23:30 → девять утра
  assertEquals(new Date(awake(d + 0.5 * H)).getUTCHours(), 6);
  assertEquals(new Date(awake(d + 20.5 * H)).getUTCDate(), 26);
});

Deno.test("сцена: выбор места, роли, очередь, событие после круга, конец", async () => {
  const t = await make();
  await say(t, A, "проверка"); await say(t, A, "роль личности в истории");
  assertEquals(shown(t).filter((c) => /сцен/i.test(String(c.params.message))).length, 0); // без сцены это разговор
  await say(t, A, "Эль, роль хромой рыбак");
  assertMatch(last(t), /Роль берут в сцене[\s\S]*«сцена»/);
  await say(t, A, "Эль, роль рыбак");
  assertMatch(last(t), /Роль берут в сцене/);
  await say(t, A, "сцена");
  assertMatch(last(t), /8\. 🕯[\s\S]*👆 Кнопки для: \[id10\|Игрок10\]$/);
  await t.press(B, btn(t, "new"), CHAT);
  assertMatch(snack(t), /не ваша кнопка/);
  assertEquals(await st(t), undefined);
  await t.press(A, btn(t, "new"), CHAT);
  assertMatch(last(t), /На сцене:\n🎭 \[id10\|Игрок10\], /);
  assertNotMatch(last(t), /Кнопки для/); // общая карточка
  await t.press(A, btn(t, "go"), CHAT);
  assertMatch(snack(t), /ещё один участник/);
  await say(t, B, "роль хромой рыбак");
  assertMatch(last(t), /\[id11\|Игрок11\], хромой рыбак/);
  await t.press(C, btn(t, "in"), CHAT);
  assertEquals((await st(t))!.p.length, 3);
  assertEquals(new Set((await st(t))!.p.map((x) => x.r)).size, 3);
  await t.press(B, btn(t, "go"), CHAT);
  assertMatch(snack(t), /кто открыл/);
  await t.press(A, btn(t, "go"), CHAT);
  assertMatch(last(t), /Круг 1, пишет \[id10\|/);
  let n = shown(t).length;
  await say(t, B, "ребят, я на пять минут"); // обычный разговор
  assertEquals(shown(t).length, n);
  await say(t, B, "*врывается в зал и роняет поднос");
  assertMatch(last(t), /Сейчас пишет \[id10\|Игрок10/);
  await say(t, A, "*ага");
  assertMatch(last(t), /коротко/);
  await say(t, A, "*поднимает кубок и ждёт, когда все замолчат");
  assertMatch(last(t), /пишет \[id11\|[\s\S]*хромой рыбак/);
  await say(t, B, "проверка ловкость");
  assertMatch(last(t), /🎲 \[id11\|Игрок11\], ловкость: \d+ из 20/);
  await say(t, B, "*врывается в зал и роняет поднос");
  await say(t, C, "*медленно встаёт из-за стола");
  assertMatch(last(t), /^🌀 [\s\S]*Круг 2, пишет \[id10\|/);
  await say(t, C, "сцена что было");
  assertMatch(last(t), /хромой рыбак: врывается в зал[\s\S]*медленно встаёт/);
  await say(t, B, "сцена стоп");
  assertEquals((await st(t))!.on, true); // не ведущий и не админ
  await say(t, A, "сцена стоп");
  assertMatch(last(t), /Занавес[\s\S]*Постов: 3[\s\S]*Игрок10/);
  assertEquals(await st(t), undefined);
  assertEquals((await t.store.chat(CHAT)).ext?.sc, undefined);
  for (const c of shown(t)) assertNotMatch(String(c.params.message), /—|undefined|NaN|\[object/);
  await t.db.close();
});

Deno.test("сроки: напоминание, пропуск, все замолчали; уход и своё место", async () => {
  const t = await make();
  await say(t, A, "сцена = Маяк [id5|x] - край света. Огонь погас, смотритель пропал");
  assertMatch(last(t), /🎬 Сцена: Маяк, край света\n\nОгонь погас, смотритель пропал/);
  await say(t, B, "сцена = Другая");
  assertMatch(last(t), /уже идёт/);
  for (const u of [B, C]) await say(t, u, "роль странник " + u);
  await say(t, B, "сцена ждать 4");
  assertEquals((await st(t))!.w, 12);
  await say(t, A, "сцена ждать 4"); await say(t, A, "сцена начать");
  t.advance(2 * H + 1000); await t.bot.tick();
  assertMatch(last(t), /⏰ \[id10\|.*ждёт ваш пост/);
  await t.bot.tick();
  assertEquals((await st(t))!.k, 0);
  t.advance(2 * H); await t.bot.tick();
  assertMatch(last(t), /Игрок10\] молчит[\s\S]*пишет \[id11\|/);
  await say(t, B, "выйти из сцены");
  assertMatch(last(t), /уходит со сцены[\s\S]*пишет \[id12\|/);
  await say(t, C, "сцена пропустить");
  assertMatch(last(t), /пропускает ход[\s\S]*пишет \[id10\|/);
  t.advance(2 * H + 1000); await t.bot.tick(); t.advance(2 * H + 1000); await t.bot.tick();
  assertMatch(shown(t).map((c) => c.params.message).join("\n"), /Все замолчали[\s\S]*Занавес/);
  assertEquals(await st(t), undefined);
  await t.db.close();
});

Deno.test("меню игр нажимает только вызвавший, начатая игра приходит отдельно и доступна всем", async () => {
  const t = await make();
  await say(t, A, "Эль, компания");
  const menu = last(t), who = shown(t).flatMap((c) => kbPayloads(c.params)).find((p) => p.a === "cf" && p.o === A);
  assertMatch(menu, /Игры для компании[\s\S]*👆 Кнопки для: \[id10\|Игрок10\]$/);
  assert(who);
  const cmid = t.vk.cmid;
  await t.press(B, who, CHAT, cmid);
  assertMatch(snack(t), /не ваша кнопка/);
  await t.press(A, who, CHAT, cmid);
  const c = shown(t).at(-1)!;
  assertEquals(c.method, "messages.send"); // меню не превратилось в игру
  assertNotMatch(last(t), /Кнопки для/);
  assert(kbPayloads(c.params).every((p) => p.o === undefined));
  await say(t, A, "Эль, звания");
  assertMatch(last(t), /Звания недели[\s\S]*Кнопки для: \[id10\|Игрок10\]/);
  await t.db.close();
});
