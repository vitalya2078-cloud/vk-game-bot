// Перевод золота другу (пороги, лимит, комиссия, подтверждение) и фонд владельца бота.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { GOLD_SEND, goldFee } from "../supabase/functions/eltar/meta2.ts";

const OWNER = 550_000_001, A = 3001, B = 3002, C = 3003, CHAT = 2_000_000_060;
type T = Awaited<ReturnType<typeof makeBot>>;
const msg = (t: T) => String(t.vk.last().message);
const gold = async (t: T, u: number) => (await t.store.getPlayer(u))!.gold;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => String(c.params.message));

async function setup() {
  const t = await makeBot({ start: Date.now(), owner: OWNER, admins: [OWNER] });
  for (const [u, c] of [[A, "warrior"], [B, "mage"], [C, "rogue"], [OWNER, "paladin"]] as const) {
    await t.press(u, { a: "cls", c });
    await t.press(u, { a: "nmK" }); // имя из ВК
  }
  await t.db.query(`update eltar.players set level = 12, gold = 10000, version = version + 1 where id = $1`, [A]);
  await t.db.query(`update eltar.players set level = 6, version = version + 1 where id = $1`, [B]);
  return t;
}
const num = async (t: T, u: number) => (await t.store.getPlayer(u))!.num;

Deno.test("комиссия: 5%, не меньше 1", () => {
  assertEquals(goldFee(10), 1);
  assertEquals(goldFee(100), 5);
  assertEquals(goldFee(1001), 51);
  assertEquals(GOLD_SEND.fromLevel, 10);
});

Deno.test("перевод: подтверждение кнопкой, комиссия в фонд, сообщение другу, лимит дня", async () => {
  const t = await setup();
  const bGold = await gold(t, B);
  await t.msg(A, `перевести ${await num(t, B)} 1000`);
  assertMatch(msg(t), /Перевод золота[\s\S]*Комиссия 5%: 50 🪙[\s\S]*Спишется: 1[\s ]?050 🪙/);
  const yes = kbPayloads(t.vk.last()).find((x) => x.a === "gsY")!;
  assertEquals(await gold(t, A), 10000, "до подтверждения ничего не списано");
  await t.press(A, yes);
  assertEquals(await gold(t, A), 10000 - 1050);
  assertEquals(await gold(t, B), bGold + 1000);
  assertMatch(sendsTo(t, B).at(-1)!, /переводит вам 1[\s ]?000 🪙/);
  const tr = await t.store.treasury();
  assertEquals(tr.gold, 50);
  assertEquals(tr.feeToday, 50);
  // лимит: 12 ур. × 200 = 2400 в день, уже 1000
  await t.msg(A, `перевести ${await num(t, B)} 1500`);
  assertMatch(msg(t), /ещё 1[\s ]?400 🪙/);
  // повторное нажатие той же кнопки ничего не переводит
  await t.press(A, yes);
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? ""), /уже выполнен/);
  // старая кнопка (больше суток) не работает
  t.advance(2 * 86_400_000);
  await t.press(A, yes);
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? ""), /уже не работает/);
  t.advance(-2 * 86_400_000);
  assertEquals(await gold(t, B), bGold + 1000);
  const ok = async (n: number) => {
    await t.msg(A, `перевести ${await num(t, B)} ${n}`);
    const k = kbPayloads(t.vk.last()).find((x) => x.a === "gsY");
    if (k) await t.press(A, k);
  };
  await ok(1000);
  assertEquals(await gold(t, B), bGold + 2000);
  await ok(1000);
  assertMatch(msg(t), /ещё 400/);
  assertEquals(await gold(t, B), bGold + 2000);
  assertEquals((await t.store.treasury()).gold, 100);
  // назавтра лимит снова полный (лимит считает база по своим часам - сдвигаем записи)
  await t.db.query("update eltar.gold_sends set at = at - interval '1 day'");
  await ok(1000);
  assertEquals(await gold(t, B), bGold + 3000);
});

Deno.test("перевод: пороги уровня, золото, себе, неизвестный, отмена, ответом в беседе", async () => {
  const t = await setup();
  await t.msg(C, `перевести ${await num(t, A)} 100`);
  assertMatch(msg(t), /с 10 уровня/);
  await t.msg(A, `перевести ${await num(t, C)} 100`);
  assertMatch(msg(t), /Получать переводы можно с 5 уровня/);
  await t.msg(A, `перевести ${await num(t, B)} 5`);
  assertMatch(msg(t), /Не меньше 10/);
  await t.msg(A, `перевести ${await num(t, B)}`);
  assertMatch(msg(t), /Сколько перевести/);
  await t.msg(A, `перевести ${await num(t, A)} 100`);
  assertMatch(msg(t), /Себе/);
  await t.msg(A, "перевести 99999 100");
  assertMatch(msg(t), /Кому перевести|нет героя/);
  await t.db.query(`update eltar.players set gold = 100, version = version + 1 where id = $1`, [A]);
  await t.msg(A, `перевести ${await num(t, B)} 100`);
  assertMatch(msg(t), /Нужно 105 🪙/);
  await t.db.query(`update eltar.players set gold = 10000, version = version + 1 where id = $1`, [A]);
  await t.msg(A, `перевести ${await num(t, B)} 200`);
  await t.press(A, kbPayloads(t.vk.last()).find((x) => x.a === "gsN")!);
  assertEquals(await gold(t, A), 10000);
  // в беседе ответом; кнопка подтверждения - только для отправителя
  const bGold = await gold(t, B);
  await t.msg(A, "перевести 300", { peer_id: CHAT, reply_message: { from_id: B } });
  const yes = kbPayloads(t.vk.last()).find((x) => x.a === "gsY")!;
  assertEquals(yes.o, A);
  await t.press(B, yes, CHAT);
  assertEquals(await gold(t, B), bGold, "чужая кнопка не работает");
  await t.press(A, yes, CHAT);
  assertEquals(await gold(t, B), bGold + 300);
});

Deno.test("фонд: только владелец, вывод себе, выдача игроку, журнал", async () => {
  const t = await setup();
  await t.msg(A, `перевести ${await num(t, B)} 2000`);
  await t.press(A, kbPayloads(t.vk.last()).find((x) => x.a === "gsY")!);
  assertEquals((await t.store.treasury()).gold, 100);
  // чужим недоступно
  await t.msg(A, "фонд");
  assertMatch(msg(t), /такого в ней нет/);
  await t.msg(A, "фонд вывести все");
  assertMatch(msg(t), /не нашлось|Ближе всего/);
  await t.press(A, { a: "trW" });
  assertEquals((await t.store.treasury()).gold, 100);
  // владелец видит фонд
  await t.msg(OWNER, "фонд");
  assertMatch(msg(t), /Фонд владельца[\s\S]*Баланс: 100 🪙[\s\S]*комиссия сегодня: 100/);
  assertMatch(msg(t), /\+100 🪙 комиссия\n\s+👤 Игрок3001/);
  // выдать игроку
  const cGold = await gold(t, C);
  await t.msg(OWNER, `фонд выдать ${await num(t, C)} 30`);
  assertEquals(await gold(t, C), cGold + 30);
  assertMatch(sendsTo(t, C).at(-1)!, /Подарок от создателя Эльтара: 30 🪙/);
  await t.msg(OWNER, `фонд выдать ${await num(t, C)} 500`);
  assertMatch(msg(t), /В фонде только 70 🪙/);
  // вывести часть, потом всё кнопкой
  const oGold = await gold(t, OWNER);
  await t.msg(OWNER, "фонд вывести 20");
  assertEquals(await gold(t, OWNER), oGold + 20);
  await t.msg(OWNER, "фонд");
  await t.press(OWNER, kbPayloads(t.vk.last()).find((x) => x.a === "trW")!);
  assertEquals(await gold(t, OWNER), oGold + 70);
  assertEquals((await t.store.treasury()).gold, 0);
  await t.msg(OWNER, "фонд вывести все");
  assertMatch(msg(t), /пусто/);
  // ответом в беседе
  await t.db.query("update eltar.treasury set gold = 50");
  await t.msg(OWNER, "/фонд выдать 25", { peer_id: CHAT, reply_message: { from_id: B } });
  assertEquals((await t.store.treasury()).gold, 25);
  const log = await t.db.query<{ kind: string }>("select kind from eltar.treasury_log order by id");
  assertEquals(log.rows.map((r) => r.kind), ["fee", "give", "withdraw", "withdraw", "give"]);
  assert((await t.store.treasury()).feeTotal === 100);
});

Deno.test("фонд: владелец из записи owner_id в базе, если секрет не задан", async () => {
  const t = await makeBot({ start: Date.now() });
  await t.press(OWNER, { a: "cls", c: "warrior" });
  await t.press(OWNER, { a: "nmK" });
  await t.msg(OWNER, "фонд");
  assertMatch(msg(t), /такого в ней нет/, "без владельца фонд закрыт для всех");
  await t.store.kvSet("owner_id", String(OWNER));
  await t.msg(OWNER, "фонд");
  assertMatch(msg(t), /Фонд владельца/);
  await t.msg(A, "фонд");
  assertMatch(msg(t), /Кем вы войдёте в Эльтар/);
});

Deno.test("фонд виден только владельцу: кнопка в «Ещё», помощь, команда", async () => {
  const t = await setup();
  await t.press(A, { a: "more" });
  assert(!JSON.stringify(t.vk.last("messages.edit").keyboard).includes("Фонд"), "у игрока нет кнопки фонда");
  await t.press(OWNER, { a: "more" });
  const fund = kbPayloads(t.vk.last("messages.edit")).find((x) => x.a === "fund");
  assert(fund, "у владельца есть кнопка фонда");
  await t.press(OWNER, fund!);
  assertMatch(String(t.vk.last("messages.edit").message), /Фонд владельца/);
  await t.press(A, { a: "help", t: "soc" });
  assert(!/фонд/i.test(String(t.vk.last("messages.edit").message)), "в помощи игрока фонда нет");
  await t.press(OWNER, { a: "help", t: "soc" });
  assertMatch(String(t.vk.last("messages.edit").message), /фонд - ваша комиссия/);
  // чужому - как незнакомое слово, без упоминания фонда
  await t.msg(A, "фонд");
  assert(!/фонд|владельц/i.test(msg(t)), "игрок не узнаёт о фонде");
  await t.press(A, { a: "fund" });
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? ""), /только для владельца/);
});

Deno.test("обновление клавиатуры: без героя - клавиатура убрана и выбор класса, с героем - главное меню", async () => {
  const t = await setup();
  t.vk.reset();
  assertMatch(await t.bot.resetKeyboard(9999), /выбор класса/);
  const sent = t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === 9999);
  assertEquals(sent[0].params.keyboard, { one_time: true, buttons: [] }, "старая нижняя клавиатура убрана");
  assert(sent.some((c) => /Кем вы войдёте в Эльтар/.test(String(c.params.message)) && !c.params.template));
  t.vk.reset();
  assertMatch(await t.bot.resetKeyboard(A), /главное меню/);
  assert(JSON.stringify(t.vk.last().keyboard).includes("В бой"));
});
