// Биржа беседы: искры за кроны без героя. Главный экран, заявка по шагам, сделки, снятие, пределы; ничего не берётся из воздуха
import { assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { prices, sweep } from "../supabase/functions/eltar/exchange.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const A = 8101, B = 8102, C = 8103, X = 2_000_000_088, Y = 2_000_000_089;
async function start() {
  const t = await makeBot({ named: true });
  for (const [u, p, s, c] of [[A, X, 300, 0], [B, X, 0, 10_000], [C, Y, 50, 5_000]]) {
    await t.msg(u, "привет", { peer_id: p });
    await t.db.exec(`insert into eltar.chat_sparks (peer_id, user_id, n) values (${p}, ${u}, ${s}) on conflict (peer_id, user_id) do update set n = ${s};
      insert into eltar.purse (user_id, cash, worth) values (${u}, ${c}, ${c}) on conflict (user_id) do update set cash = ${c}`);
  }
  // сообщения сами дают искры, поэтому на время проверки каждое слово идёт без них
  await t.db.exec("create or replace function eltar.c_spark_msg(p_peer bigint, p_user bigint, p_now timestamptz) returns jsonb language sql as $$ select null::jsonb $$");
  // deno-lint-ignore no-explicit-any
  const say = async (u: number, w: string, peer = X) => { t.vk.reset(); t.advance(5000); await t.msg(u, w, peer === u ? {} : { peer_id: peer }); return t.vk.out().map((x: any) => String(x.message)).join("\n"); };
  // deno-lint-ignore no-explicit-any
  const last = (): any => t.vk.calls.filter((c) => c.params.message !== undefined).at(-1)!.params;
  const tap = async (u: number, k: string, e: Record<string, unknown> = {}, peer = X) => { const p = kbPayloads(last()).find((q) => q.k === k && Object.entries(e).every(([a, v]) => q[a] === v))!; await t.press(u, p, peer); return p; };
  // deno-lint-ignore no-explicit-any
  const has = async (u: number, peer = X) => { const r = (await t.db.query<any>(`select (select n from eltar.chat_sparks where peer_id = ${peer} and user_id = ${u}) s, (select cash from eltar.purse where user_id = ${u}) c`)).rows[0]; return [Number(r.s), Number(r.c)]; };
  // всё вместе с тем, что лежит в заявках
  // deno-lint-ignore no-explicit-any
  const total = async () => { const r = (await t.db.query<any>(`select (select sum(n) from eltar.chat_sparks) + coalesce((select sum(n) from eltar.ex_orders where side='s'),0) g, (select sum(cash) from eltar.purse) + coalesce((select sum(n*price) from eltar.ex_orders where side='b'),0) c`)).rows[0]; return [Number(r.g), Number(r.c)]; };
  return { t, say, has, total, last, tap };
}

Deno.test("биржа: главный экран объясняет, заявка кнопками за два шага, герой не нужен", async () => {
  const { t, say, has, total, last, tap } = await start(), all = await total();
  const m = await say(A, "Биржа");
  assertMatch(m, /🌍 Общая биржа[\s\S]*Здесь люди меняют искры 🎇 на кроны 💰[\s\S]*Как сделать заявку:\n1\. [\s\S]*🎇 Искры: 300\n💰 Кроны: 0/);
  assertEquals(kbPayloads(last()).map((p) => p.k), ["p", "p", "t", "t", "b", "m", "h"]);
  await tap(A, "t", { s: "s" });
  assertMatch(last().message, /Шаг 1 из 2\. Сколько искр/);
  await tap(A, "q", { n: 50 });
  assertMatch(last().message, /Шаг 2 из 2\. Почём/);
  const o = await tap(A, "o", { p: 5 });
  assertMatch(last().message, /Заявка ждёт на бирже[\s\S]*Продаю: 50 🎇 по 5 💰/);
  await t.press(A, o, X); // второе нажатие подряд ничего не меняет
  assertEquals(await has(A), [250, 0]);
  // покупатель: сразу по лучшей цене
  assertMatch(await say(B, "биржа"), /Купить: 1 🎇 за 5 💰/);
  await tap(B, "t", { s: "b" }); await tap(B, "q", { n: 25 });
  assertMatch(last().message, /⚡ Сразу: отдадите 125 💰/);
  t.vk.reset();
  const y = kbPayloads((await say(B, "биржа купить 25"), last())).find((p) => p.k === "y")!;
  await t.press(B, y, X); await t.press(B, y, X);
  assertEquals([await has(A), await has(B)], [[250, 125], [25, 9_875]]);
  assertEquals(await total(), all);
  // чужие кнопки не нажать
  await say(A, "биржа"); const mine = kbPayloads(last())[2];
  t.vk.reset(); await t.press(B, mine, X);
  assertMatch(JSON.stringify(t.vk.calls), /не ваша кнопка/);
  for (const k of ["h", "m", "b"]) { await t.press(A, { a: "pk", m: "ex", k }, X); assertNotMatch(last().message, /[—–]| - |геро/); }
  await t.db.close();
});

Deno.test("биржа: стакан общий на все беседы, лучшая цена первой, остаток ждёт, искры приходят в свою беседу", async () => {
  const { t, say, has, total, last } = await start(), all = await total();
  await say(A, "продать 10 искр по 7"); await say(A, "продать 20 искр по 6"); await say(B, "купить 5 искр по 3");
  assertMatch(await say(C, "стакан заявок", Y), /Продают искры:\n🔸 по 7 💰 × 10 🎇\n🔸 по 6 💰 × 20 🎇\n\nПокупают искры:\n🔹 по 3 💰 × 5 🎇/);
  assertEquals(kbPayloads(last()).map((p) => p.k), ["b", "p"]);
  const got = await say(C, "купить 25 искр по 7", Y);
  assertMatch(got, /Куплено: 25 🎇 за 155 💰/);
  assertMatch(got, /Ваша заявка на бирже сработала[\s\S]*Продано: 25 🎇, получено 155 💰\nЕщё ждёт: 5 🎇/);
  assertEquals([await has(A), await has(C, Y)], [[270, 155], [75, 4_845]]);
  assertMatch(await say(C, "продать 8 искр по 3", Y), /Продано: 5 🎇 за 15 💰\nПродаю: 3 🎇 по 3/);
  assertEquals([await has(C, Y), await has(B)], [[67, 4_860], [5, 9_985]]);
  assertEquals(await total(), all);
  assertMatch(await say(C, "мои заявки", X), /1\. 🌍 Продаю 3 🎇 по 3[\s\S]*Продано 5 🎇 по 3[\s\S]*Сегодня продано: 5 из 200/);
  const x = kbPayloads(last()).find((p) => p.k === "x")!;
  await t.press(A, { ...x, o: A }, X); // чужую заявку не снять
  assertEquals(await has(C, Y), [67, 4_860]);
  await t.press(C, x, X); await t.press(C, x, X);
  assertEquals(await has(C, Y), [70, 4_860]);
  assertEquals(await total(), all);
  await t.db.close();
});

Deno.test("биржа: отказы понятны, в личке ведёт в беседу, разговору не мешает, выключается вместе с кронами", async () => {
  const { t, say, has, last } = await start();
  assertMatch(await say(B, "продать 5 искр по 6"), /Не хватает искр: в этой беседе у вас 0/);
  assertMatch(await say(B, "купить 100 искр по 20"), /Заявка ждёт на бирже/);
  assertMatch(await say(B, "купить 101 искру по 5"), /осталось 100 🎇/);
  assertMatch(await say(B, "купить 5 искр по 21"), /от 1 до 20/);
  assertMatch(await say(B, "купить 500 искр по 5"), /от 1 до 200/);
  assertMatch(await say(B, "продать 5 искр по 20"), /ваша же встречная заявка/);
  assertMatch(await say(A, "купить 5 искр по 5"), /Нужно 25 💰, а у вас 0/);
  assertMatch(await say(C, "купить 5 искр по 5", C), /Напишите в своей беседе/);
  assertMatch(await say(C, "биржа", C), /Напишите в своей беседе/);
  assertEquals(kbPayloads(last()).filter((p) => p.m === "ex").map((p) => p.k), ["b", "m", "h"]);
  // хватает ровно на сделку, хотя по худшей цене было бы дороже
  await t.db.exec(`delete from eltar.ex_orders; update eltar.purse set cash = 13 where user_id = ${C}`);
  await say(A, "продать 1 искру по 4"); await say(A, "продать 1 искру по 9"); await say(C, "биржа купить 2", Y);
  await t.press(C, kbPayloads(last()).find((p) => p.k === "y")!, Y);
  assertEquals(await has(C, Y), [52, 0]);
  t.advance(600_000);
  await say(C, "привет", Y);
  for (const w of ["биржа упала", "стакан", "купить 10 яблок", "продать 5"]) assertEquals(await say(C, w, Y), "", w);
  await t.bot.chat.extra.setExt(Y, { dl: false });
  assertNotMatch(await say(C, "биржа", Y), /меняют искры/);
  assertEquals(sweep([{ p: 4, n: 5 }, { p: 5, n: 9 }], 7), { n: 7, sum: 30, to: 5 });
  assertEquals([prices({ s: [], b: [], last: null }, "s"), prices({ s: [{ p: 20, n: 1 }], b: [], last: null }, "s"), prices({ s: [], b: [{ p: 1, n: 1 }], last: null }, "b")], [[3, 4, 5, 6], [17, 18, 19, 20], [1, 2, 3, 4]]);
  await t.db.close();
});

Deno.test("биржа беседы: свои заявки видят только свои, с общей не смешиваются, кнопки остаются на своей бирже", async () => {
  const { t, say, has, total, last, tap } = await start(), all = await total();
  await say(A, "биржа"); await tap(A, "p", { c: 1 });
  assertMatch(last().message, /🏡 Биржа беседы\n\nМеняются только люди этой беседы/);
  await tap(A, "t", { s: "s", c: 1 }); await tap(A, "q", { n: 10, c: 1 }); await tap(A, "o", { p: 3, c: 1 });
  assertMatch(last().message, /Заявка ждёт на бирже\n🏡 Биржа беседы/);
  assertMatch(await say(C, "стакан беседы", Y), /Продают искры:\nпока нет/);
  assertMatch(await say(C, "стакан заявок", Y), /Продают искры:\nпока нет/);
  assertMatch(await say(C, "купить 10 искр по 5 в беседе", Y), /Заявка ждёт на бирже/); // своя беседа, чужая заявка не видна
  assertMatch(await say(C, "купить 10 искр по 4", Y), /Заявка ждёт на бирже/);
  assertMatch(await say(C, "мои заявки", Y), /1\. 🏡 Покупаю 10 🎇 по 5 💰\n2\. 🌍 Покупаю 10 🎇 по 4/);
  assertMatch(await say(B, "стакан беседы"), /🔸 по 3 💰 × 10 🎇/);
  assertMatch(await say(B, "купить 10 искр по 5 в беседе"), /Куплено: 10 🎇 за 30 💰/);
  assertEquals([await has(A), await has(B)], [[290, 30], [10, 9_970]]);
  assertMatch(await say(A, "биржа беседы"), /🏡/);
  assertNotMatch(await say(A, "стакан заявок"), /Последняя сделка/); // сделка была на бирже беседы
  assertEquals(await total(), all);
  await t.db.close();
});
