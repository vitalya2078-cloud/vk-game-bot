// Дуэль у барьера: приз, вызов, ставки зрителей 20 секунд, ходы по очереди, сдача, время, реванш; герой не нужен
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { chance, GUN, type GunState, share } from "../supabase/functions/eltar/barrier.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const A = 8201, B = 8202, C = 8203, D = 8204, X = 2_000_000_091;
async function start(seed = 3) {
  const t = await makeBot({ named: true, seed });
  for (const u of [A, B, C, D]) {
    await t.msg(u, "привет", { peer_id: X });
    await t.db.exec(`insert into eltar.chat_sparks (peer_id, user_id, n) values (${X}, ${u}, 200) on conflict (peer_id, user_id) do update set n = 200`);
  }
  await t.db.exec("create or replace function eltar.c_spark_msg(p_peer bigint, p_user bigint, p_now timestamptz) returns jsonb language sql as $$ select null::jsonb $$");
  const gun = t.bot.chat.gun!, gates: (() => void)[] = [], jobs: Promise<unknown>[] = [];
  gun.wait = (ms) => new Promise((r) => gates.push(() => { t.advance(ms); r(); }));
  gun.bg = (j) => { jobs.push(j); };
  const open = async () => { t.vk.reset(); gates.splice(0).forEach((g) => g()); await Promise.all(jobs.splice(0)); };
  // deno-lint-ignore no-explicit-any
  const say = async (u: number, w: string, to = 0) => { t.vk.reset(); t.advance(5000); await t.msg(u, w, { peer_id: X, ...(to ? { reply_message: { from_id: to, text: "эй" } } : {}) }); return t.vk.out().map((x: any) => String(x.message)).join("\n"); };
  // deno-lint-ignore no-explicit-any
  const last = (): any => t.vk.calls.filter((c) => c.params.message !== undefined).at(-1)?.params;
  const row = async () => (await t.store.tblGet<GunState>(X, "gun"));
  const press = async (u: number, k: string, e: Record<string, unknown> = {}) => { t.vk.reset(); t.advance(1000); await t.press(u, { a: "pk", m: "gun", k, i: (await row())!.id, ...e }, X); return JSON.stringify(t.vk.calls.map((c) => c.params)); };
  const has = async (u: number) => (await t.store.sparkGet(X, u, "2026-01-01")).n;
  /** Довести до выстрела: стреляют, пока кто-то не попадёт. */
  const fight = async () => { for (let i = 0; i < 80 && (await row()); i++) { const s = (await row())!.state; await press(s.p[s.t], "s"); } assertEquals(await row(), null); };
  return { t, say, last, row, press, open, has, fight };
}

Deno.test("дуэль: приз кнопкой, принимает только вызванный, 20 секунд ставок, ходы строго по очереди, реванш", async () => {
  const { t, say, last, row, press, open, fight } = await start();
  assertMatch(await say(A, "Дуэль"), /Кого вызываем/);
  assertMatch(await say(A, "Дуэль", B), /На что стреляетесь/);
  assertEquals(await row(), null, "пока приз не выбран, вызова нет");
  const w = kbPayloads(last()).find((p) => p.z === "h")!;
  t.vk.reset(); await t.press(B, w, X); assertMatch(JSON.stringify(t.vk.calls), /не ваша кнопка/);
  t.vk.reset(); await t.press(A, w, X);
  assertMatch(last().message, /Вызов на дуэль[\s\S]*Приз: честь[\s\S]*выйдете к барьеру/);
  assert(t.vk.calls.some((c) => c.method === "messages.delete"), "выбор приза убран");
  assertEquals(kbPayloads(last()).map((p) => p.k), ["y", "n"]);
  assertMatch(await say(C, "дуэль на честь", A), /уже стоят двое/);
  assertMatch(await press(C, "y"), /чужая дуэль/);
  assertMatch(await press(A, "y"), /кого вызвали/);
  assertMatch(await say(B, "дуэль да"), /Ставки зрителей, 20 секунд/);
  assertMatch(await press(A, "s"), /Ждём ставки/);
  await open();
  assertMatch(last().message, /первый ход за[\s\S]*Прицел:/); assertNotMatch(last().message, /шанс/);
  assertEquals(t.vk.out().length, 0, "начало дуэли тоже на месте");
  let s = (await row())!.state;
  const one = s.p[s.t], two = s.p[1 - s.t];
  assertMatch(await press(two, "s"), /ход соперника/);
  assertMatch(await press(one, "d"), /сбивать нечего/);
  await press(one, "a");
  assertEquals(t.vk.calls.filter((c) => /messages\.(send|edit|delete)$/.test(c.method)).map((c) => c.method), ["messages.edit"], "ход правит то же сообщение");
  s = (await row())!.state;
  assertEquals([s.a[one === A ? 0 : 1], s.p[s.t]], [1, two]);
  assertMatch(last().message, /●○○/);
  assertNotMatch(last().message, /[—–]| - |геро|undefined|\{/);
  await fight();
  assertEquals(t.vk.out().length, 0, "итог там же");
  assertMatch(last().message, /🏆 Победа: [\s\S]*\+3 🎇[\s\S]*Все дуэли победителя: 1 победа, 0 поражений/);
  const r = kbPayloads(last())[0];
  await t.press(C, r, X); assertEquals(await row(), null);
  await t.press(B, r, X); assertEquals((await row())!.state.p, [B, A]);
  await t.db.close();
});

Deno.test("дуэль: приз искрами и ставки зрителей сходятся до искры, правила ставок", async () => {
  const { t, say, last, row, press, open, has, fight } = await start(7);
  const all = async () => (await Promise.all([A, B, C, D].map(has))).reduce((a, x) => a + x, 0);
  assertMatch(await say(A, "дуэль на 300 искр", B), /Не хватает искр: у вас 200/);
  assertMatch(await say(A, "дуэль на 50 искр", B), /Приз: 100 🎇, по 50 с каждого/);
  assertEquals(await has(A), 200, "до согласия искры не трогаем");
  await press(B, "y"); await press(B, "y");
  assertEquals([await has(A), await has(B)], [150, 150]);
  assertMatch(await press(A, "b", { x: 0, n: 10 }), /Дуэлянты не ставят/);
  assertMatch(await press(C, "b", { x: 0, n: 50 }), /Ставка принята: 50/);
  assert(t.vk.calls.some((c) => c.method === "messages.edit"), "ставка правит карточку на месте");
  assertMatch(last().message, /🔴 .*: 50 🎇\n🔵 .*: 0 🎇/);
  assertMatch(await press(C, "b", { x: 1, n: 10 }), /уже поставили на другого/);
  await press(C, "b", { x: 0, n: 50 });
  assertMatch(await press(C, "b", { x: 0, n: 10 }), /Больше 100/);
  await press(D, "b", { x: 1, n: 25 }); await press(D, "b", { x: 1, n: 7 });
  assertEquals([await has(C), await has(D)], [100, 175]);
  await open();
  assertMatch(await press(C, "b", { x: 0, n: 10 }), /Ставки уже закрыты/);
  const before = await row(); await fight();
  assertMatch(last().message, /Забирает 100 🎇[\s\S]*🎲 Угадали:/);
  assert(before);
  assertEquals(await all(), 800);
  const c = await has(C);
  assertEquals([c, await has(D)], c > 200 ? [225, 175] : [100, 300]);
  assertEquals([await has(A), await has(B)].sort(), [150, 250]);
  // остаток от деления не теряется, на одного поставили - делить нечего
  assertEquals(share([{ u: 1, on: 0, n: 10 }, { u: 2, on: 0, n: 25 }, { u: 3, on: 1, n: 10 }], 0), [{ u: 2, n: 25, up: 8 }, { u: 1, n: 10, up: 2 }]);
  assertEquals(share([{ u: 1, on: 0, n: 10 }], 0), null);
  await t.db.close();
});

Deno.test("дуэль: отказ, сдача возвращает ставки, молчание, вызов без ответа, сервер уснул; обычные слова не трогает", async () => {
  const { t, say, last, row, press, open, has } = await start(11);
  await say(A, "дуэль на честь", B);
  await press(B, "n");
  assertMatch(last().message, /выбирает чай/); assertEquals(await row(), null);
  assertMatch(await say(A, "дуэль на честь", B), /через минуту/);
  t.advance(60_000); assertMatch(await say(A, "дуэль на Шоколадку «Алёнка»", B), /Приз: Шоколадку «Алёнка»/);
  await press(B, "y"); await press(C, "b", { x: 0, n: 50 }); await press(D, "b", { x: 1, n: 50 }); await open(); await press(A, "g");
  assertMatch(last().message, /сдаётся[\s\S]*Победа[\s\S]*Шоколадку[\s\S]*ставки вернулись/);
  assertEquals([await has(C), await has(D), await has(B)], [200, 200, 200]);
  // сервер уснул во время ставок: минутное расписание начинает дуэль само, а кто не ходит, проигрывает
  t.advance(60_000); await say(A, "дуэль на желание", B); await press(B, "y");
  t.advance(30_000); await t.bot.remindSweep();
  assertMatch(last().message, /первый ход за/);
  t.advance((GUN.turn + 1) * 60_000); t.vk.reset(); await t.bot.remindSweep();
  assertMatch(last().message, /не делает ход[\s\S]*Победа[\s\S]*желание победителя/); assertNotMatch(last().message, /🎇/); assertEquals(await row(), null);
  await open(); assertEquals(await row(), null, "запоздавший отсчёт ничего не начинает заново");
  t.advance(60_000); await say(A, "дуэль на честь", B); t.advance((GUN.call + 1) * 60_000); t.vk.reset(); await t.bot.remindSweep();
  assertMatch(last().message, /не отвечает на вызов/);
  t.advance(600_000);
  for (const w of ["выстрел", "целюсь", "дуэль была классная", "сдаюсь", "дуэль на закате"]) assertEquals(await say(C, w), "", w);
  assertMatch(await say(A, "дуэль 100", B), /ответьте человеку просто «дуэль»/);
  assertMatch(await say(A, "дуэль помощь"), /Первое попадание решает/);
  const g = (a: number, n: number) => chance({ p: [1, 2], a: [a, 0], t: 0, n, l: [] }, 0);
  assertEquals([g(0, 1), g(3, 1), g(0, GUN.late), g(0, GUN.late + 1), g(0, GUN.late + 2), g(3, 60)], [7, 65, 15, 15, 23, 95]);
  await t.db.close();
});
