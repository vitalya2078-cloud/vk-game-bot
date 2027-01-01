// Праздники круглый год: даты, ярмарки каждый год, ответы на поздравления.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { addToys, buyPrize, prizesOf, toys } from "../supabase/functions/eltar/event.ts";
import { easter, eventActive, fair, maslenitsa, tokens } from "../supabase/functions/eltar/fest.ts";
import { FESTS, festOf } from "../supabase/functions/eltar/newyear.ts";
import { EXTRA_TITLES } from "../supabase/functions/eltar/meta2.ts";
import type { Player } from "../supabase/functions/eltar/engine.ts";
const CHAT = 2_000_000_084, A = 981, B = 982;
const noon = (d: string) => Date.parse(`${d}T09:00:00Z`);

Deno.test("календарь: Пасха, Масленица и ярмарки каждый год сами", () => {
  assertEquals([2024, 2025, 2026, 2027, 2028, 2030].map(easter), ["2024-05-05", "2025-04-20", "2026-04-12", "2027-05-02", "2028-04-16", "2030-04-28"]);
  assertEquals(maslenitsa(2027), ["2027-03-08", "2027-03-14"]);
  assertEquals(maslenitsa(2026), ["2026-02-16", "2026-02-22"]);
  const on = (d: string) => eventActive(noon(d)) ? fair(noon(d)).id : null;
  assertEquals(["2027-01-10", "2027-01-11", "2027-03-07", "2027-03-08", "2027-03-14", "2027-03-15", "2027-10-24", "2027-11-02", "2027-11-03", "2027-12-19", "2028-01-10", "2031-12-31"].map(on),
    ["winter27", null, null, "masl27", "masl27", null, "hal27", "hal27", null, "winter28", "winter28", "winter32"]);
  assertEquals(fair(noon("2027-02-01")).id, "masl27", "ближайшая впереди");
  for (let y = 2027; y < 2045; y++) for (const d of [`${y}-01-05`, maslenitsa(y)[0], `${y}-10-30`]) {
    const e = fair(noon(d)), t = e.prizes.find((x) => x.kind === "title")!;
    assert(eventActive(noon(d)) && EXTRA_TITLES[String(t.value)] && t.name.includes(EXTRA_TITLES[String(t.value)]), `${d} ${t.name}`);
    assertEquals(e.prizes.length, 6);
    assertEquals(new Set(e.prizes.map((x) => x.id)).size, 6);
  }
  const h = fair(noon("2027-10-30"));
  assertEquals([1, 3, 5, 11, 21].map((n) => tokens(h, n)), ["тыква", "тыквы", "тыкв", "тыкв", "тыква"]);
});

Deno.test("ярмарка: новый год - чистый счёт и новый титул, у кого лис есть - горсть кристаллов, в Рождество вдвое", () => {
  const p = { level: 5, gold: 0, gems: 0, data: { pets: [], xt: [], c: {}, potions: { small: 0, big: 0 }, energy: 0 } } as unknown as Player;
  const y27 = noon("2026-12-22"), y28 = noon("2027-12-22");
  assertEquals(addToys(p, 100, y27), 100);
  buyPrize(p, "fox", y27);
  assert(prizesOf(p, fair(y27)).some((x) => x.id === "fox"), "купленный в этом году виден с отметкой");
  assertEquals(toys(p, y28), 0);
  addToys(p, 200, y28);
  assert(!prizesOf(p, fair(y28)).some((x) => x.id === "fox"));
  buyPrize(p, "hand", y28); buyPrize(p, "keeper", y28);
  assertEquals([p.gems, toys(p, y28), p.data.xt], [5, 115, ["winter2028"]]);
  assertEquals([addToys(p, 3, noon("2028-01-07")), addToys(p, 3, noon("2028-01-08")), addToys(p, 3, noon("2028-02-01"))], [6, 3, 0]);
  const c = p.data.c?.toys;
  addToys(p, 4, noon("2028-10-30"));
  assertEquals([p.data.ev!.id, p.data.c?.toys], ["hal28", c], "тыквы не ёлочные игрушки");
});

Deno.test("поздравления: каждый праздник в свой день, мимо не отвечаем", () => {
  const is = (d: string, s: string) => festOf(s, noon(d))?.id ?? null;
  for (const [d, s, id] of [
    ["2027-01-07", "С Рождеством!", "xmas"], ["2027-12-25", "всех с рождеством", "xmas"], ["2027-01-07", "Христос родился", "xmas"], ["2027-01-13", "Со старым новым годом", "oldny"],
    ["2027-02-14", "с днём влюблённых", "love"], ["2027-02-14", "С днем святого Валентина ❤", "love"], ["2027-02-23", "Мужчины, с 23 февраля!", "feb23"], ["2027-02-23", "с 23-м февраля", "feb23"], ["2027-02-23", "С днём защитника отечества", "feb23"],
    ["2027-03-08", "Девочки, с 8 марта!!", "mar8"], ["2027-03-08", "с 8-м марта", "mar8"], ["2027-03-08", "с международным женским днём", "mar8"], ["2027-03-08", "с масленицей", "masl"], ["2027-03-14", "С Прощёным воскресеньем", "masl"],
    ["2027-04-01", "с 1 апреля", "apr1"], ["2027-04-01", "с днем дурака", "apr1"], ["2027-05-02", "Христос воскресе!", "pasha"], ["2027-05-02", "Со светлой Пасхой", "pasha"], ["2027-05-02", "со светлым праздником пасхи", "pasha"],
    ["2027-05-09", "С днём победы!", "may9"], ["2027-05-09", "с 9 мая", "may9"], ["2027-05-09", "с великой победой", "may9"], ["2027-09-01", "с 1 сентября", "sep1"], ["2027-09-01", "С Днём знаний", "sep1"],
    ["2027-10-31", "С хэллоуином", "hal"], ["2027-10-31", "с хеллоуином всех", "hal"], ["2027-10-31", "Сладость или гадость?", "hal"], ["2027-10-31", "Happy Halloween", "hal"], ["2027-10-31", "с хелоуином", "hal"],
    ["2027-02-23", "Всех с праздником!", "feb23"], ["2027-03-08", "с праздничком", "mar8"], ["2026-12-31", "с наступающим", "ny"],
  ] as const) assertEquals(is(d, s), id, `${d} ${s}`);
  for (const [d, s] of [
    ["2027-02-22", "с 23 февраля"], ["2027-03-09", "с 8 марта"], ["2027-06-15", "с праздником"], ["2027-02-23", "с праздником, с днём рождения!"], ["2027-02-23", "работаем с 23:00"], ["2027-03-08", "приду с 8.30"],
    ["2027-03-08", "с 8 утра сижу"], ["2027-04-01", "с праздником"], ["2027-10-31", "когда хэллоуин"], ["2027-10-31", "привет"], ["2027-02-23", "буду с 23 до 24"],
  ] as const) assertEquals(is(d, s), null, `${d} ${s}`);
  for (const f of FESTS) for (const t of [f.hi, ...f.tails]) assert(!/—| - /.test(t), t);
});

Deno.test("поздравления в беседе: подарок раз за праздник, 9 мая без подарка", async () => {
  const t = await makeBot({ seed: 3 });
  await t.msg(A, "просто болтаю", { peer_id: CHAT });
  const go = (d: string) => t.advance(noon(d) - t.now()), n = async (u: number, d: string) => (await t.store.sparkGet(CHAT, u, d)).n;
  go("2027-02-23");
  const was = await n(A, "2027-02-23");
  t.vk.reset();
  await t.msg(A, "Парни, с 23 февраля!", { peer_id: CHAT });
  assertMatch(t.vk.sent().at(-1)!, /🎖 С 23 февраля, .+!\n🎁 Вам: \+50 🎇/);
  assert(await n(A, "2027-02-23") - was >= 50);
  await t.msg(B, "с праздником", { peer_id: CHAT });
  assertMatch(String(t.vk.last("messages.edit").message), /🎖 .+ и .+!\n🎁 Каждому: \+50/);
  t.vk.reset();
  await t.msg(A, "с 23 февраля", { peer_id: CHAT });
  assertEquals(t.vk.sent().filter((x) => /🎁/.test(x)).length, 0);
  go("2027-05-09");
  const w = await n(A, "2027-05-09");
  await t.msg(A, "с днём победы", { peer_id: CHAT });
  assertMatch(t.vk.sent().at(-1)!, /^🕯 С Днём Победы, .+!\n\nПомним/);
  assert(await n(A, "2027-05-09") - w < 20);
  go("2027-10-31");
  await t.msg(A, "сладость или гадость", { peer_id: CHAT });
  assertMatch(t.vk.sent().at(-1)!, /🎃 С Хэллоуином, .+!\n🎁 Вам в корзинку: \+100/);
  await t.db.close();
});

Deno.test("Хэллоуин через бота: экран, тыквы за дар, босс со своим поводом; между праздниками говорим, когда следующая", async () => {
  const t = await makeBot({ start: noon("2027-10-30"), seed: 4 });
  await t.press(A, { a: "cls", c: "warrior" }); await t.press(A, { a: "nmK" });
  await t.press(A, { a: "daily" });
  assertMatch(String(t.vk.last("messages.edit").message), /🎃 \+4 тыквы/);
  await t.msg(A, "ярмарка");
  const s = t.vk.sent().at(-1)!;
  assertMatch(s, /🎃 Ночь тыквенных огней\n📅 До 02\.11\.2027[\s\S]*🎃 Тыквы: 4[\s\S]*Королева-Лич Морвейн[\s\S]*Гроза привидений 2027/);
  t.advance(20 * 86_400_000);
  await t.msg(A, "ярмарка");
  assertMatch(t.vk.sent().at(-1)!, /Сейчас ярмарки нет\.\n\nСледующая: 🎄 Зимняя ночь Эльтара\n📅 С 19\.12\.2027 по 10\.01\.2028/);
  await t.db.close();
});
