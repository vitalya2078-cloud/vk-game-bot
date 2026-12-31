// Игра вместе: поход вдвоём, наставник, семья, аукцион, личные итоги недели.

import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { makeItem, mods, Player, stats } from "../supabase/functions/eltar/engine.ts";
import { bondOf, DUO, famLevel, famNeed, weekDiff, weekRoll } from "../supabase/functions/eltar/bonds.ts";
import { AUC, minBid } from "../supabase/functions/eltar/auction.ts";

const A = 801, B = 802, C = 803, CHAT = 2_000_000_071, H = 3_600_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const snack = (t: T) => JSON.stringify(t.vk.last("messages.sendMessageEventAnswer").event_data ?? "");
const get = async (t: T, u: number) => (await t.store.getPlayer(u))!;
const set = async (t: T, u: number, fn: (p: Player) => void) => {
  const p = await get(t, u);
  fn(p);
  assert(await t.store.savePlayer(p));
};
const sent = (t: T, to: number, re: RegExp) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === to && re.test(c.params.message ?? "")).length;
async function world(...ids: number[]) { return await worldOf({}, ...ids); }
async function worldOf(o: Parameters<typeof makeBot>[0], ...ids: number[]) {
  const t = await makeBot(o);
  for (const u of ids) await t.press(u, { a: "cls", c: "warrior" });
  for (const u of ids) await set(t, u, (p) => { p.level = 20; p.gold = 100_000; p.data.kbv = KB_VER; delete p.data.askName; delete p.data.tut; p.data.fr = ids.filter((x) => x !== u); });
  t.vk.reset();
  return t;
}

Deno.test("вдвоём: приглашение, бой для обоих, близость, предел, старые кнопки", async () => {
  const t = await world(A, B, C);
  await t.msg(A, "вдвоём");
  assertMatch(t.vk.last().message, /Поход вдвоём[\s\S]*Кого позвать/);
  await t.press(A, { a: "duA", t: B });
  assertEquals(sent(t, B, /зовёт вас в поход/), 1);
  await t.press(A, { a: "duA", t: B });
  assertEquals(sent(t, B, /зовёт вас в поход/), 1, "повтор не шлёт второе письмо");
  await t.press(C, { a: "duY", t: A });
  assertMatch(snack(t), /не действует/);
  const [a, b] = [await get(t, A), await get(t, B)];
  await Promise.all([t.press(B, { a: "duY", t: A }), t.press(B, { a: "duY", t: A })]);
  const [a2, b2] = [await get(t, A), await get(t, B)];
  assertEquals([a.data.energy - a2.data.energy, b.data.energy - b2.data.energy], [DUO.energy, DUO.energy], "двойное нажатие - один поход");
  assert(a2.gold > a.gold && b2.gold > b.gold);
  assertEquals([bondOf(a2, B), bondOf(b2, A)], [DUO.bond, DUO.bond]);
  assertEquals(sent(t, A, /Поход вдвоём[\s\S]*урон/), 1);
  // у напарника нет сил: энергия возвращается, приглашение живо
  await t.press(A, { a: "duA", t: B });
  await set(t, A, (p) => { p.data.energy = 0; p.data.enTs = t.now(); });
  const e = (await get(t, B)).data.energy;
  await t.press(B, { a: "duY", t: A });
  assertMatch(snack(t), /мало энергии/);
  const q = await get(t, B);
  assertEquals([q.data.energy, q.data.duo!.n, Object.keys(q.data.duoIn!)], [e, 1, [String(A)]]);
  await set(t, A, (p) => { p.data.duo!.n = DUO.daily; });
  await t.press(A, { a: "duA", t: C });
  assertMatch(snack(t), /закончились/);
});

Deno.test("наставник: просьба, прибавка опыта, ступени обоим, уход", async () => {
  const t = await world(A, B);
  await set(t, A, (p) => { p.level = 40; });
  await set(t, B, (p) => { p.level = 9; });
  const x0 = (stats(await get(t, B)) as any);
  await t.press(B, { a: "mn" });
  assert(kbPayloads(t.vk.last("messages.edit")).some((p) => p.a === "mnQ" && p.t === A));
  await t.msg(B, `наставник ${(await get(t, A)).num}`);
  assertEquals(sent(t, A, /просится/), 1);
  await t.press(A, { a: "mnA", t: B });
  assertEquals((await get(t, B)).data.men, { id: A, g: 0 });
  assertEquals((await get(t, A)).data.stu, [B]);
  const men = await get(t, B), plain = structuredClone(men);
  delete plain.data.men;
  assertEquals(Math.round((mods(men).xp - mods(plain).xp) * 100), 10, "ученик: ровно +10% опыта");
  assert(x0);
  await t.press(B, { a: "mnG" });
  assertMatch(snack(t), /не достигнута/);
  await set(t, B, (p) => { p.level = 10; });
  for (const u of [A, B]) await t.press(u, { a: "duN", t: 1 }); // достижения за уровень придут сейчас, а не вместе с наградой
  const g = [(await get(t, A)).gems, (await get(t, B)).gems];
  await Promise.all([t.press(B, { a: "mnG" }), t.press(B, { a: "mnG" })]);
  assertEquals([(await get(t, A)).gems - g[0], (await get(t, B)).gems - g[1]], [1, 1]);
  await t.press(B, { a: "mnX", y: 1 });
  assertEquals((await get(t, A)).data.stu, []);
  await t.press(B, { a: "mnQ", t: A });
  assertMatch(snack(t), /уже был/);
});

Deno.test("наставник хозяина: любой уровень, без наград, можно сменить; другим правило прежнее", async () => {
  const t = await worldOf({ owner: A }, A, B, C);
  await set(t, A, (p) => { p.level = 1000; p.data.rb = 10; });
  await set(t, B, (p) => { p.level = 40; });
  await set(t, C, (p) => { p.level = 48; });
  await t.press(C, { a: "mnQ", t: B });
  assertMatch(snack(t), /до 15 уровня/, "остальным выше 15 нельзя");
  await t.press(A, { a: "mn" });
  assertMatch(t.vk.last("messages.edit").message, /Выберите себе наставника[\s\S]*Ученики: 0/);
  assert(kbPayloads(t.vk.last("messages.edit")).some((p) => p.a === "mnQ" && p.t === B));
  await t.msg(A, `наставник ${(await get(t, B)).num}`);
  assertEquals([sent(t, B, /просится/), sent(t, B, /Награды/)], [1, 0]);
  await t.press(B, { a: "mnA", t: A });
  assertEquals([(await get(t, A)).data.men, (await get(t, B)).data.stu], [{ id: B, g: 0, own: true }, [A]]);
  const gems = (await get(t, A)).gems;
  await t.press(A, { a: "mnG" });
  assertMatch(snack(t), /не достигнута/);
  assertEquals((await get(t, A)).gems, gems);
  await t.press(A, { a: "mnQ", t: C });
  assertMatch(snack(t), /Сначала уйдите/);
  await t.press(A, { a: "mn" });
  assertMatch(t.vk.last("messages.edit").message, /Ваш наставник/);
  await t.press(A, { a: "mnX", y: 1 });
  assertEquals([(await get(t, A)).data.men, (await get(t, B)).data.stu], [undefined, []]);
  await t.press(A, { a: "mnQ", t: C });
  await t.press(C, { a: "mnA", t: A });
  assertEquals((await get(t, A)).data.men?.id, C);
});

Deno.test("семья: забота раз в день, награда обоим, ребёнок, беседа и личка", async () => {
  assertEquals([famLevel(0), famLevel(famNeed(3)), famLevel(famNeed(3) - 1), famLevel(1e6)], [1, 3, 2, 10]);
  const t = await world(A, B, C);
  await t.press(A, { a: "fam" });
  assertMatch(t.vk.last("messages.edit").message, /пока не в браке/);
  await t.db.query("insert into eltar.marriages (peer_id, a, b) values ($1, $2, $3)", [CHAT, A, B]);
  const g = [(await get(t, A)).gold, (await get(t, B)).gold];
  await t.press(A, { a: "faC" });
  await t.press(A, { a: "faC" });
  assertMatch(snack(t), /уже позаботились/);
  const g1 = (await get(t, A)).gold;
  assert(g1 > g[0]);
  await t.msg(B, "Эль, семья", { peer_id: CHAT });
  assertMatch(t.vk.last().message, /Очаг: 1 уровень[\s\S]*▫ вы[\s\S]*✅ супруг/);
  await t.press(B, { a: "faC" }, CHAT);
  assert((await get(t, B)).gold > g[1] && (await get(t, A)).gold > g1, "за заботу обоих награда и первому");
  assertEquals((await t.store.family(A))!.fx, 4);
  await t.msg(A, "ребёнок Мира");
  assertMatch(t.vk.last().message, /с 3 уровня очага/);
  await t.db.query("update eltar.marriages set fx = 40");
  await t.msg(A, "ребёнок Мира");
  assertMatch(t.vk.last().message, /В семье Мира/);
  await t.msg(C, "ребёнок Мира");
  assertMatch(t.vk.last().message, /нужна семья/);
  t.advance(24 * H);
  const h = (await get(t, A)).data.mats.herb;
  await t.press(A, { a: "faC" });
  assertEquals((await get(t, A)).data.mats.herb, h + 1);
});

Deno.test("аукцион: ставки, возврат, выкуп, конец торгов, золото не теряется", async () => {
  const t = await world(A, B, C);
  let id = 0;
  await set(t, A, (p) => {
    const it = makeItem(p, seeded(3), "weapon", 10, 2, 2);
    id = it.id;
    p.data.inv.push(it);
  });
  const sum = async () => (await get(t, A)).gold + (await get(t, B)).gold + (await get(t, C)).gold;
  const s0 = await sum(), inv = (await get(t, A)).data.inv.length;
  await t.press(A, { a: "auS", i: id });
  await t.press(A, { a: "auY", i: id });
  await t.press(A, { a: "auY", i: id });
  assertMatch(snack(t), /нет в сумке/);
  assertEquals((await get(t, A)).data.inv.length, inv - 1);
  const lot = async () => (await t.store.aucGet(1))!;
  const bid = (u: number, n: number) => t.press(u, { a: "auB", i: 1, n });
  let l = await lot();
  await bid(A, l.start);
  assertMatch(snack(t), /Свой лот/);
  await bid(B, l.start - 1);
  assertMatch(snack(t), /Уже перебили/);
  await bid(B, l.start);
  await bid(B, l.start * 3);
  assertMatch(snack(t), /и так последняя/);
  l = await lot();
  assertEquals([l.bid, l.bidder], [l.start, B]);
  await bid(C, l.start);
  assertMatch(snack(t), /Уже перебили/);
  t.advance(AUC.hours * H - 60_000);
  await bid(C, minBid(l));
  assertEquals((await get(t, B)).gold, 100_000);
  assertEquals(sent(t, B, /перебили/), 1);
  l = await lot();
  assertEquals(Date.parse(l.ends_at), t.now() + AUC.extendMin * 60_000, "поздняя ставка продлила торги");
  assertEquals(await t.bot.auction.sweep(), 0);
  t.advance(11 * 60_000);
  await bid(B, l.buyout);
  assertMatch(snack(t), /продан или снят/);
  assertEquals(await t.bot.auction.sweep(), 1);
  assertEquals(await t.bot.auction.sweep(), 0);
  assertEquals(await sum(), s0 - Math.floor(l.bid! * AUC.fee));
  const c = (await get(t, C)).data.inv.length;
  await t.press(B, { a: "auT", i: 1 });
  await Promise.all([t.press(C, { a: "auT", i: 1 }), t.press(C, { a: "auT", i: 1 })]);
  assertEquals((await get(t, C)).data.inv.length, c + 1);
  // выкуп сразу и вещь без ставок
  const mine = (await get(t, C)).data.inv.at(-1)!.id;
  await t.press(C, { a: "auY", i: mine });
  const two = (await t.store.aucGet(2))!;
  await set(t, B, (p) => { p.gold = two.buyout - 1; });
  await t.press(B, { a: "auB", i: 2, n: two.buyout });
  assertMatch(snack(t), /Не хватает золота/);
  await set(t, B, (p) => { p.gold = two.buyout; });
  await t.press(B, { a: "auB", i: 2, n: two.buyout });
  assertEquals([(await get(t, B)).gold, (await t.store.aucGet(2))!.status], [0, "sold"]);
  await t.press(B, { a: "auT", i: 2 });
  await t.press(B, { a: "auY", i: (await get(t, B)).data.inv.at(-1)!.id });
  t.advance(13 * H);
  await t.bot.auction.sweep();
  assertEquals(sent(t, B, /без ставок/), 1);
  await t.press(B, { a: "auT", i: 3 });
  assertEquals((await t.store.aucGet(3))!.status, "done");
  await t.press(B, { a: "mkt" });
  await t.press(B, { a: "auc" });
  assertMatch(t.vk.last("messages.edit").message, /Торгов пока нет/);
});

Deno.test("неделя: точка отсчёта, личные итоги приходят один раз", async () => {
  const t = await world(A, B);
  await t.press(A, { a: "wk" });
  await set(t, A, (p) => { p.level += 2; p.data.kills += 5; });
  assertEquals(weekDiff(await get(t, A)).l, 2);
  await t.press(A, { a: "wk" });
  assertMatch(t.vk.last("messages.edit").message, /Новых уровней: 2[\s\S]*Побед в боях: 5/);
  t.vk.reset();
  t.advance(3 * 24 * H); // понедельник 21.12.2026, 15:00 мск
  await t.db.query("update eltar.players set last_seen = now()");
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(sent(t, A, /Ваша прошлая неделя[\s\S]*Новых уровней: 2/), 1);
  assertEquals(sent(t, B, /Ваша прошлая неделя/), 0, "кто не играл, тому не пишем");
  const p = await get(t, A);
  weekRoll(p, t.now());
  assertEquals(weekDiff(p).l, 0);
});
