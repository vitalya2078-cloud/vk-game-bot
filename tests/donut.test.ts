// Пропуск Эльтара (VK Донат): уровни по сумме, сундуки без двойной выдачи, бонусы, истечение, сверка.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { mods, newPlayerData, Player, tick } from "../supabase/functions/eltar/engine.ts";
import { BALANCE } from "../supabase/functions/eltar/content.ts";
import {
  applyDonor, expirePass, PASS, passDaily, passOf, passRefill, passRename, tierByAmount,
} from "../supabase/functions/eltar/donut.ts";
import type { DonorRow } from "../supabase/functions/eltar/store.ts";
import { availableTitles } from "../supabase/functions/eltar/progress.ts";

const U = 2001, V = 2002, ADMIN = 9001;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

function fake(): Player {
  const p: Player = { id: 1, name: "Тест", cls: "warrior", level: 5, xp: 0, gold: 1000, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(NOW) };
  tick(p, NOW);
  return p;
}
const row = (x: Partial<DonorRow>): DonorRow => ({
  vk_id: 1, amount: 0, tier: 0, active: false, cancelled: false, until: null, chest_total: 0, payments: 0, total: 0, ...x,
});
type T = Awaited<ReturnType<typeof makeBot>>;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => String(c.params.message));

Deno.test("пропуск: уровень по сумме подписки", () => {
  assertEquals(tierByAmount(0), 0);
  assertEquals(tierByAmount(50), 0);
  assertEquals(tierByAmount(99), 1);
  assertEquals(tierByAmount(250), 2);
  assertEquals(tierByAmount(349), 3);
  assertEquals(tierByAmount(1999), 6);
  assertEquals(tierByAmount(10000), 6);
  for (let i = 1; i < PASS.length; i++) {
    assert(PASS[i].price > PASS[i - 1].price && PASS[i].chest > PASS[i - 1].chest, "каждый уровень дороже и щедрее");
  }
});

Deno.test("пропуск: сундук выдаётся один раз, титулы и питомец по уровню, бонусы и истечение", () => {
  const p = fake();
  const until = new Date(NOW + 30 * DAY).toISOString();
  const r1 = applyDonor(p, row({ tier: 4, active: true, until, chest_total: 320 }), NOW);
  assertEquals(r1.gems, 320);
  assertEquals(p.gems, 320);
  assert(p.data.pets?.includes("phoenix"), "питомец Лорда");
  assert(p.data.xt?.includes("pass1") && p.data.xt?.includes("pass3") && !p.data.xt?.includes("pass5"), "титулы своего уровня и ниже");
  assert(availableTitles(p).some(([k, n]) => k === "x:pass3" && n === "Рыцарь Пропуска"));
  const again = applyDonor(p, row({ tier: 4, active: true, until, chest_total: 320 }), NOW);
  assertEquals(again.gems, 0, "повторная синхронизация ничего не удваивает");
  assertEquals(again.got.length, 0);
  assertEquals(p.gems, 320);
  // бонусы (питомца уберём, чтобы видеть только пропуск)
  delete p.data.pet;
  assertEquals(mods(p).xp, 0.25);
  assertEquals(mods(p).gold, 0.20);
  assertEquals(passDaily(p, NOW), 5);
  assertEquals(passDaily(p, NOW + 1000), 0, "дар пропуска раз в день");
  assertEquals(passDaily(p, NOW + DAY), 5);
  p.data.energy = 0;
  assert(passRefill(p, NOW));
  p.data.energy = 0;
  assert(passRefill(p, NOW));
  p.data.energy = 0;
  assert(!passRefill(p, NOW), "у Лорда 2 бесплатных восполнения в день");
  assertEquals(p.data.energy, 0);
  assert(passRename(p, NOW));
  assert(!passRename(p, NOW + DAY), "смена имени раз в месяц");
  // продление: в сундуке прибавилось
  assertEquals(applyDonor(p, row({ tier: 4, active: true, until, chest_total: 640 }), NOW).gems, 320);
  // срок вышел
  expirePass(p, NOW + 31 * DAY);
  assertEquals(passOf(p, NOW + 31 * DAY), undefined);
  assertEquals(mods(p).xp, 0);
  assertEquals(passDaily(p, NOW + 31 * DAY), 0);
  assert(p.data.pets?.includes("phoenix") && p.data.xt?.includes("pass3"), "титулы и питомец остаются");
  // неактивная запись бонусов не даёт
  const q = fake();
  applyDonor(q, row({ tier: 6, active: false, until, chest_total: 0 }), NOW);
  assertEquals(passOf(q, NOW), undefined);
});

Deno.test("пропуск через бота: подписка до героя, сундук при создании, продление, смена уровня, отмена, конец", async () => {
  const t = await makeBot({ start: NOW, admins: [ADMIN] });
  // подписался, героя ещё нет
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 199, amount_without_fee: 179.1 });
  assertMatch(sendsTo(t, U).at(-1)!, /Следопыт/);
  assertMatch(sendsTo(t, U).at(-1)!, /создайте героя/);
  assertMatch(sendsTo(t, ADMIN).at(-1)!, /Новый покровитель: id2001 \(без героя\), 199 ₽/);
  await t.press(U, { a: "cls", c: "mage" });
  let p = (await t.store.getPlayer(U))!;
  assertEquals(p.gems, 90, "сундук Следопыта выдан при создании героя");
  assertEquals(p.data.don?.t, 2);
  assertMatch(String(t.vk.last().message), /\+90 💎 из сундука/);
  // экран пропуска не выдаёт повторно
  await t.press(U, { a: "pass" });
  assertMatch(String(t.vk.last("messages.edit").message), /Ваш пропуск: 🔥 «Следопыт»/);
  assertEquals((await t.store.getPlayer(U))!.gems, 90);
  // дар с пропуском
  await t.press(U, { a: "daily" });
  assertMatch(String(t.vk.last("messages.edit").message), /пропуск \+3 💎/);
  // продление
  await t.bot.onDonut("donut_subscription_prolonged", { user_id: U, amount: 199, amount_without_fee: 179.1 });
  p = (await t.store.getPlayer(U))!;
  assert(p.gems >= 90 + 90 + 3, "второй сундук");
  const gemsBefore = p.gems;
  // переход на «Рыцаря»: разница сундуков
  await t.bot.onDonut("donut_subscription_price_changed", { user_id: U, amount_old: 199, amount_new: 349, amount_diff: 150 });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.gems - gemsBefore, 170 - 90);
  assertEquals(p.data.don?.t, 3);
  assert(p.data.xt?.includes("pass3"));
  assertMatch(sendsTo(t, U).at(-1)!, /Рыцарь/);
  // профиль показывает пропуск
  await t.press(U, { a: "hero" });
  assertMatch(String(t.vk.last("messages.edit").message), /✦ Пропуск «Рыцарь»/);
  // отмена: бонусы до конца срока
  await t.bot.onDonut("donut_subscription_cancelled", { user_id: U });
  assertMatch(sendsTo(t, U).at(-1)!, /действуют до/);
  assertEquals((await t.store.getPlayer(U))!.data.don?.t, 3);
  // конец подписки
  await t.bot.onDonut("donut_subscription_expired", { user_id: U });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.don?.t, 0);
  assert(p.data.xt?.includes("pass3"), "титул остаётся");
  const log = await t.db.query<{ n: number }>("select count(*)::int as n from eltar.donut_log where vk_id = $1", [U]);
  assertEquals(log.rows[0].n, 5);
});

Deno.test("пропуск: бесплатная энергия кнопкой, мелкая сумма без бонусов, кнопка в «Ещё»", async () => {
  const t = await makeBot({ start: NOW });
  await t.press(V, { a: "cls", c: "warrior" });
  await t.bot.onDonut("donut_subscription_create", { user_id: V, amount: 349, amount_without_fee: 314 });
  await t.db.query("update eltar.players set data = jsonb_set(data, '{energy}', '0'), version = version + 1 where id = $1", [V]);
  await t.press(V, { a: "hero" });
  assert(JSON.stringify(t.vk.last("messages.edit").keyboard).includes("Энергия по пропуску (1)"));
  const gems = (await t.store.getPlayer(V))!.gems;
  await t.press(V, { a: "refill" });
  const p = (await t.store.getPlayer(V))!;
  assertEquals(p.data.energy, BALANCE.energyMax);
  assertEquals(p.gems, gems, "кристаллы не списаны");
  await t.press(V, { a: "more" });
  assert(JSON.stringify(t.vk.last("messages.edit").keyboard).includes("Мой пропуск"));
  await t.msg(V, "пропуск");
  assertMatch(String(t.vk.last().message), /Легенда · 1999 ₽/);
  // сумма меньше первого уровня
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 50, amount_without_fee: 45 });
  assertMatch(sendsTo(t, U).at(-1)!, /меньше первого уровня/);
  const d = await t.store.donutGet(U);
  assertEquals(d?.tier, 0);
  assertEquals(d?.chest_total, 0);
});

Deno.test("пропуск: сверка со списком донов ВК", async () => {
  // сверка ставит сроки по часам базы, поэтому и часы бота - настоящие
  const t = await makeBot({ start: Date.now() });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "rogue" });
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 99, amount_without_fee: 89 });
  // событие продления у U потерялось: срок в базе вышел, но в ВК он дон
  await t.db.query("update eltar.donors set until = now() - interval '1 hour' where vk_id = $1", [U]);
  // V оформил подписку, а событие не дошло
  t.vk.donuts = [U, V];
  const out = await t.bot.donut.reconcile();
  assertMatch(out, /донов 2, исправлено 2/);
  assertEquals((await t.store.donutGet(U))?.active, true);
  const v = (await t.store.getPlayer(V))!;
  assertEquals(v.data.don?.t, 1, "неизвестная сумма - первый уровень");
  assertEquals(v.gems, 0, "без сундука: платёж не виден");
  // U отписался, событие не дошло, срок вышел
  await t.db.query("update eltar.donors set until = now() - interval '1 hour' where vk_id = $1", [U]);
  t.vk.donuts = [V];
  await t.bot.donut.reconcile();
  assertEquals((await t.store.donutGet(U))?.active, false);
  assertEquals((await t.store.getPlayer(U))!.data.don?.t, 0);
});
