import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { giftFind, GIFTS, stageOf, STAGES } from "../supabase/functions/eltar/gifts.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_090, A = 701, B = 702, C = 703;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, u: number, text: string, to?: number) => t.msg(u, text, { peer_id: CHAT, ...(to ? { reply_message: { from_id: to } } : {}) });
const out = (t: T) => t.vk.out().at(-1)!;

Deno.test("подарки: слова, цены и ступени по порядку", () => {
  assertEquals(giftFind("Айфон+")!.gift.k, "phone");
  assertEquals(giftFind("билеты в кино сегодня")!.rest, "сегодня");
  assertEquals(giftFind("что-нибудь"), null);
  const w = GIFTS.flatMap((x) => x.w);
  assertEquals(new Set(w).size, w.length, "слово ведёт к одному подарку");
  assert(GIFTS.every((x, i) => !i || (x.c >= GIFTS[i - 1].c && x.x >= GIFTS[i - 1].x)));
  // дороже - больше привязанности, но дешёвые выгоднее за монету
  assert(GIFTS.filter((x) => x.c).every((x, i, l) => !i || x.x / x.c <= l[i - 1].x / l[i - 1].c));
  assertEquals([stageOf(0), stageOf(29), stageOf(30), stageOf(9e9)], [0, 0, 1, STAGES.length - 1]);
});

Deno.test("подарок: бесплатный раз в день и без героя, платный за золото, ступень, ответ кнопкой", async () => {
  const t = await makeBot();
  await say(t, A, "подарить ромашку", B);
  assertMatch(out(t).message, /🌼 .*дарит .*ромашку\n\n💗 Привязанность \+5/);
  const back = kbPayloads(out(t)).find((p) => p.a === "gfB")!;
  await say(t, A, "подарить чай", B);
  assertMatch(out(t).message, /сегодня уже был/);
  await t.press(C, back, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не ваша кнопка/);
  await t.press(B, back, CHAT);
  assertMatch(out(t).message, /id702.*дарит .*id701/);
  assertEquals(Number((await t.store.bondGet(CHAT, A, B))!.xp), 10);
  await say(t, A, "подарить розу", B);
  assertMatch(out(t).message, /золото героя/);
  await t.press(A, { a: "cls", c: "warrior" });
  await t.db.query("update eltar.players set gold = 1000 where id = $1", [A]);
  await say(t, A, "Подарить айфон+", B);
  assertMatch(out(t).message, /Не хватает золота[\s\S]*айфон: 100 000 🪙\nУ вас: 1 000 🪙/);
  await say(t, A, "подарить розу ты лучшая @all", B);
  assertMatch(out(t).message, /дарит .*розу\n💬 «ты лучшая all»[\s\S]*\+25\n🪙 Потрачено: 300[\s\S]*Новая ступень: «Приятели»/);
  assertEquals(Number((await t.store.getPlayer(A))!.gold), 700);
  await say(t, B, "мои подарки");
  assertMatch(out(t).message, /роза: 1[\s\S]*ромашка: 1/);
  await say(t, A, "топ пар");
  assertMatch(out(t).message, /🥇 .*id701.* и .*id702[\s\S]*Приятели, 💗 35/);
  await t.db.close();
});

Deno.test("подарок: себе, сообществу и в разговоре нельзя, «подарить 50» не задето, экраны влезают", async () => {
  const t = await makeBot();
  await say(t, A, "подарить розу", A);
  assertMatch(out(t).message, /для других/);
  await say(t, A, "подарить розу", -5);
  assertMatch(out(t).message, /Сообщества/);
  await say(t, A, "подарить розу");
  assertMatch(out(t).message, /Кому\?/);
  t.vk.reset();
  await say(t, A, "подарить ей что-то на праздник или нет");
  assertEquals(t.vk.out().length, 0, "обычный разговор");
  await say(t, A, "Эль, подарить розв", B);
  assertMatch(out(t).message, /Такого подарка нет[\s\S]*подарить роз/);
  await say(t, A, "подарки");
  assertMatch(out(t).message, /ромашка[\s\S]*айфон|ромашка[\s\S]*роза: 300/);
  await t.press(A, { a: "gfL", n: 1 }, CHAT, t.vk.cmid);
  assertMatch(t.vk.last("messages.edit").message, /звезда: 50 000 000/);
  await t.press(A, { a: "gfR" }, CHAT);
  assertMatch(String((t.vk.calls.filter((c) => /send$|edit$/.test(c.method)).at(-1)!).params.message), /Ваши отношения/);
  await t.db.close();
});

Deno.test("встречаться: согласие, одна пара, подарок без ответа, свадьба и расставание", async () => {
  const t = await makeBot();
  await say(t, A, "встречаться", B);
  const yes = kbPayloads(out(t)).find((p) => p.a === "gfY")!;
  await say(t, C, "встречаться", B);
  const yes2 = kbPayloads(out(t)).find((p) => p.a === "gfY")!;
  await t.press(C, yes, CHAT);
  assertEquals(await t.store.loveOf(CHAT, A), null);
  await t.press(B, yes, CHAT);
  assertEquals(await t.store.loveOf(CHAT, A), B);
  await t.press(B, yes2, CHAT);
  assertEquals(await t.store.loveOf(CHAT, C), null, "у человека одна пара");
  await say(t, C, "встречаться", A);
  assertMatch(out(t).message, /уже занято/);
  await say(t, A, "подарить ромашку");
  assertMatch(out(t).message, /id702[\s\S]*Симпатия/);
  // свадьба с другим заканчивает прежние встречи
  const pr = await t.store.propose(CHAT, C, B);
  await t.press(B, { a: "mA", p: pr.id }, CHAT);
  assertEquals([await t.store.loveOf(CHAT, A), await t.store.loveOf(CHAT, B)], [null, C]);
  await say(t, B, "расстаться");
  assertMatch(out(t).message, /развод/);
  await say(t, B, "развод");
  await t.press(B, kbPayloads(out(t)).find((p) => p.a === "dv" && p.y)!, CHAT);
  assertEquals(await t.store.loveOf(CHAT, C), null);
  assertEquals(Number((await t.store.bondGet(CHAT, A, B))!.xp), 5, "привязанность остаётся");
  await say(t, A, "встречаться", C);
  await t.press(C, kbPayloads(out(t)).find((p) => p.a === "gfY")!, CHAT);
  await say(t, C, "расстаться");
  assertMatch(out(t).message, /больше не встречаются/);
  await t.db.close();
});
