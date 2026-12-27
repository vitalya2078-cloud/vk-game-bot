// Биржа: стакан, сделки по лучшей цене, остаток ждёт, снятие, пределы; кристаллы и кроны не берутся из воздуха
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { EX, sweep } from "../supabase/functions/eltar/exchange.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const A = 8101, B = 8102, C = 8103, N = 8104, CHAT = 2_000_000_088;
async function start() {
  const t = await makeBot({ named: true });
  for (const [u, g, c] of [[A, 200, 0], [B, 0, 10_000], [C, 50, 5_000]]) {
    await t.store.createPlayer(u, `Герой${u}`, "warrior", 100, newPlayerData(t.now()));
    await t.msg(u, "биржа"); // первый вход: достижения и дар приходят до замера
    await t.press(u, { a: "home" });
    await t.db.exec(`update eltar.players set level = 12, gems = ${g} where id = ${u}; insert into eltar.purse (user_id, cash, worth) values (${u}, ${c}, ${c}) on conflict (user_id) do update set cash = excluded.cash`);
  }
  // deno-lint-ignore no-explicit-any
  const say = async (u: number, w: string, peer = u) => { t.vk.reset(); t.advance(5000); await t.msg(u, w, peer === u ? {} : { peer_id: peer }); return t.vk.out().map((x: any) => String(x.message)).join("\n"); };
  // deno-lint-ignore no-explicit-any
  const has = async (u: number) => { const r = (await t.db.query<any>(`select p.gems, w.cash from eltar.players p join eltar.purse w on w.user_id = p.id where p.id = ${u}`)).rows[0]; return [Number(r.gems), Number(r.cash)]; };
  // всё вместе с тем, что лежит в заявках
  // deno-lint-ignore no-explicit-any
  const total = async () => { const r = (await t.db.query<any>(`select (select sum(gems) from eltar.players where id in (${A},${B},${C})) + coalesce((select sum(n) from eltar.ex_orders where side='s'),0) g, (select sum(cash) from eltar.purse where user_id in (${A},${B},${C})) + coalesce((select sum(n*price) from eltar.ex_orders where side='b'),0) c`)).rows[0]; return [Number(r.g), Number(r.c)]; };
  return { t, say, has, total };
}

Deno.test("биржа: стакан как на витрине, сделка по лучшей цене, остаток ждёт, весть хозяину заявки", async () => {
  const { t, say, has, total } = await start(), all = await total();
  assertMatch(await say(B, "Биржа", CHAT), /⚖ Биржа Эльтара\. Стакан заявок[\s\S]*Заявки на продажу\nпока нет[\s\S]*Начните первым/);
  assertMatch(await say(A, "продать 10 кристаллов по 60"), /Заявка в стакане[\s\S]*Продаю: 10 💎 по 60/);
  await say(A, "продать 20 кристаллов по 50");
  assertEquals(await has(A), [170, 0]);
  await say(B, "купить 5 кристаллов по 30");
  assertEquals(await has(B), [0, 9_850]);
  const book = await say(C, "биржа", CHAT);
  assertMatch(book, /🔽 Заявки на продажу\n60 💰 \| 10 💎\n50 💰 \| 20 💎\n\n🔼 Заявки на покупку\n30 💰 \| 5 💎/);
  assertEquals(kbPayloads(t.vk.last()).map((p) => p.k), ["b", "p"]);
  // 25 по 60: двадцать по 50, пять по 60
  const got = await say(B, "купить 25 кристаллов по 60");
  assertMatch(got, /Куплено: 25 💎 за 1 300 💰/);
  assertMatch(got, /Ваша заявка на бирже сработала[\s\S]*Продано: 25 💎, получено 1 300 💰\nЕщё ждёт: 5 💎/);
  assertEquals([await has(A), await has(B)], [[170, 1_300], [25, 8_550]]);
  // продавец забирает заявку на покупку, остаток ложится в стакан
  assertMatch(await say(C, "продать 8 кристаллов по 30"), /Продано: 5 💎 за 150 💰\nПродаю: 3 💎 по 30/);
  assertEquals([await has(C), await has(B)], [[42, 5_150], [30, 8_550]]);
  assertEquals(await total(), all);
  // снять
  const mine = await say(C, "мои заявки");
  assertMatch(mine, /1\. Продаю 3 💎 по 30[\s\S]*Продано 5 💎 по 30[\s\S]*Сегодня продано: 5 из 100/);
  const x = kbPayloads(t.vk.last()).find((p) => p.k === "x")!;
  await t.press(A, x); // чужую не снять
  assertEquals(await has(C), [42, 5_150]);
  await t.press(C, x); await t.press(C, x);
  assertEquals(await has(C), [45, 5_150]);
  assertEquals(await total(), all);
  await t.db.close();
});

Deno.test("биржа: покупка сразу спрашивает, двойное нажатие не покупает дважды, пределы и отказы", async () => {
  const { t, say, has, total } = await start(), all = await total();
  await say(A, "продать 10 кристаллов по 40"); await say(A, "продать 50 кристаллов по 90");
  assertMatch(await say(B, "биржа купить 12"), /Получите: 12 💎\nОтдадите: 580 💰/);
  const y = kbPayloads(t.vk.last()).find((p) => p.k === "y")!;
  await t.press(B, y); await t.press(B, y);
  assertEquals(await has(B), [12, 9_420]);
  assertEquals(await total(), all);
  // хватает ровно на сделку, хотя по худшей цене было бы дороже
  await t.db.exec(`update eltar.purse set cash = 130 where user_id = ${C}`);
  await say(A, "продать 1 кристаллов по 40");
  await say(C, "биржа купить 2");
  await t.press(C, kbPayloads(t.vk.last()).find((p) => p.k === "y")!);
  assertEquals(await has(C), [52, 0]);
  assertMatch(await say(C, "купить 10 кристаллов по 50"), /Нужно 500 💰, а у вас 0 💰/);
  assertMatch(await say(A, "купить 1 кристалл по 90"), /ваша же встречная заявка/);
  assertMatch(await say(A, "продать 60 кристаллов по 95"), /осталось \d+ 💎/);
  assertMatch(await say(A, "продать 5 кристаллов по 9999"), /от 5 до 500/);
  assertMatch(await say(A, "продать 500 кристаллов по 50"), /от 1 до 100/);
  assertMatch(await say(N, "купить 5 кристаллов по 50"), /Кристаллы хранит герой/);
  await t.db.exec(`update eltar.players set level = 3 where id = ${B}`);
  assertMatch(await say(B, "купить 5 кристаллов по 50"), new RegExp(`с ${EX.level} уровня`));
  t.advance(600_000);
  await say(C, "привет", CHAT);
  for (const w of ["биржа упала", "стакан", "купить 10 яблок", "продать 5"]) assertEquals(await say(C, w, CHAT), "", w);
  await t.db.close();
});

Deno.test("биржа: панель и описание, без длинных тире; удалённый герой не теряет кроны", async () => {
  const { t, say, has } = await start();
  await say(A, "продать 30 кристаллов по 40"); await say(B, "купить 10 кристаллов по 20");
  await say(B, "биржа");
  await t.press(B, { a: "pk", m: "ex", k: "p" });
  // deno-lint-ignore no-explicit-any
  const last = (): any => t.vk.calls.filter((c) => c.params.message !== undefined).at(-1)!.params, p = last();
  assertMatch(p.message, /💎 Кристаллы: 0\n💰 Кроны: 9 800\n📋 Заявок: 1/);
  assertEquals(kbPayloads(p).map((q) => q.k), ["t", "t", "m", "h", "p", "b"]);
  for (const k of ["t", "h", "m"]) { await t.press(B, { a: "pk", m: "ex", k, s: "b" }); assertNotMatch(last().message, /[—–]| - /); }
  assertEquals(sweep([{ p: 40, n: 5 }, { p: 50, n: 9 }], 7), { n: 7, sum: 300, to: 50 });
  await t.db.exec(`update eltar.purse set cash = 9800 where user_id = ${B}`);
  await t.db.exec(`delete from eltar.players where id = ${B}`);
  // deno-lint-ignore no-explicit-any
  assertEquals(Number((await t.db.query<any>(`select cash from eltar.purse where user_id = ${B}`)).rows[0].cash), 10_000);
  assert((await has(A))[0] === 170);
  await t.db.close();
});
