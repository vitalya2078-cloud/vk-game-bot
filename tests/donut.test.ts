// Пропуск Эльтара (VK Донат): уровни по сумме, сундук сразу без двойной выдачи, подарок дня, бонусы, истечение, сверка.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { mods, newPlayerData, Player, tick } from "../supabase/functions/eltar/engine.ts";
import { BALANCE } from "../supabase/functions/eltar/content.ts";
import {
  accruePass, applyDonor, claimGift, giftReady, giftText, grantDue, PASS, PASS_GRANT_DAYS, passOf, passRefill, passRename,
  passTick, tierByAmount,
} from "../supabase/functions/eltar/donut.ts";
import type { DonorRow } from "../supabase/functions/eltar/store.ts";
import { availableTitles } from "../supabase/functions/eltar/progress.ts";

const U = 2001, V = 2002, ADMIN = 9001;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0); // 15:00 по Москве

function fake(): Player {
  const p: Player = { id: 1, name: "Тест", cls: "warrior", level: 5, xp: 0, gold: 1000, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(NOW) };
  tick(p, NOW);
  return p;
}
const row = (x: Partial<DonorRow>): DonorRow => ({
  vk_id: 1, amount: 0, tier: 0, active: false, cancelled: false, until: null, chest_total: 0, payments: 0, total: 0, grants: [], credited: 0, ...x,
});
const grant = (id: number, amount: number, start = NOW, days = PASS_GRANT_DAYS) => ({ id, amount, start: new Date(start).toISOString(), days });
type T = Awaited<ReturnType<typeof makeBot>>;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => String(c.params.message));
const gems = async (t: T, u: number) => (await t.store.getPlayer(u))!.gems;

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

Deno.test("пропуск: сундук сразу целиком, подарок покровителя раз в день", () => {
  assertEquals(PASS_GRANT_DAYS, 1);
  for (const t of PASS) assertEquals(grantDue(t.chest, NOW, PASS_GRANT_DAYS, NOW), t.chest, "весь сундук в день платежа");
  // механизм раздачи по дням остаётся рабочим (на случай, если захочется вернуть)
  assertEquals(grantDue(290, NOW, 30, NOW + 28 * DAY), 29 * 9);
  assertEquals(grantDue(290, NOW, 30, NOW + 29 * DAY), 290);
  const p = fake();
  assertEquals(giftReady(p, NOW), false, "без пропуска подарка нет");
  let err = "";
  try { claimGift(p, NOW); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /для владельцев пропуска/);
  applyDonor(p, row({ tier: 3, active: true, until: new Date(NOW + 33 * DAY).toISOString(), grants: [grant(1, 170, NOW, 1)] }), NOW);
  assertEquals(p.gems, 170);
  assert(giftReady(p, NOW));
  const before = { gold: p.gold, small: p.data.potions.small, big: p.data.potions.big, ore: p.data.mats.ore, herb: p.data.mats.herb };
  const g = claimGift(p, NOW);
  assertEquals(g, PASS[2].gift);
  assertEquals(p.gems, 170 + g.gems);
  assertEquals(p.gold - before.gold, g.gold);
  assertEquals(p.data.potions.small - before.small, g.small);
  assertEquals(p.data.potions.big - before.big, g.big);
  assertEquals(p.data.mats.ore - before.ore, g.ore);
  assertEquals(p.data.mats.herb - before.herb, g.herb);
  assert(!giftReady(p, NOW + 3_600_000));
  err = "";
  try { claimGift(p, NOW + 3_600_000); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /уже забран/);
  assert(giftReady(p, NOW + DAY), "назавтра - новый");
  claimGift(p, NOW + 3 * DAY);
  assertEquals(p.gems, 170 + 2 * g.gems, "пропущенные дни не копятся");
  assertEquals(giftText(PASS[0].gift), "2 💎, 100 🪙, 🧪 ×1, ⛏ ×1, 🌿 ×1");
  for (let i = 1; i < PASS.length; i++) assert(PASS[i].gift.gems > PASS[i - 1].gift.gems && PASS[i].gift.gold > PASS[i - 1].gift.gold);
  // после конца пропуска подарка нет
  passTick(p, NOW + 40 * DAY);
  assert(!giftReady(p, NOW + 40 * DAY));
});

Deno.test("пропуск: без двойной выдачи, титулы и питомец, бонусы и истечение", () => {
  const p = fake();
  const until = new Date(NOW + 30 * DAY).toISOString();
  const r1 = applyDonor(p, row({ tier: 4, active: true, until, grants: [grant(1, 320, NOW, 1)] }), NOW);
  assertEquals(r1.gems, 320);
  assert(p.data.pets?.includes("phoenix"), "питомец Лорда");
  assert(p.data.xt?.includes("pass1") && p.data.xt?.includes("pass3") && !p.data.xt?.includes("pass5"), "титулы своего уровня и ниже");
  assert(availableTitles(p).some(([k, n]) => k === "x:pass3" && n === "Рыцарь Пропуска"));
  const again = applyDonor(p, row({ tier: 4, active: true, until, grants: [grant(1, 320, NOW, 1)] }), NOW);
  assertEquals(again.gems, 0, "повторная синхронизация ничего не удваивает");
  assertEquals(again.got.length, 0);
  assertEquals(p.gems, 320);
  // вторая выплата (доплата за уровень)
  applyDonor(p, row({ tier: 4, active: true, until, grants: [grant(1, 320, NOW, 1), grant(2, 150, NOW, 1)] }), NOW);
  assertEquals(p.gems, 470);
  // а такую же по дням механизм раздал бы частями
  applyDonor(p, row({ tier: 4, active: true, until, grants: [grant(1, 320, NOW, 1), grant(2, 150, NOW, 1), grant(3, 60, NOW, 10)] }), NOW);
  assertEquals(p.gems, 476);
  delete p.data.pet;
  assertEquals(mods(p).xp, 0.25);
  assertEquals(mods(p).gold, 0.20);
  p.data.energy = 0;
  assert(passRefill(p, NOW));
  p.data.energy = 0;
  assert(passRefill(p, NOW));
  p.data.energy = 0;
  assert(!passRefill(p, NOW), "у Лорда 2 бесплатных восполнения в день");
  assert(passRename(p, NOW));
  assert(!passRename(p, NOW + DAY), "смена имени раз в месяц");
  // срок вышел: бонусы сняты, а оплаченные кристаллы всё равно доходят
  passTick(p, NOW + 31 * DAY);
  assertEquals(passOf(p, NOW + 31 * DAY), undefined);
  assertEquals(mods(p).xp, 0);
  assertEquals(p.gems, 470 + 60, "оплаченное доходит и после конца пропуска");
  assert(p.data.pets?.includes("phoenix") && p.data.xt?.includes("pass3"), "титулы и питомец остаются");
});

Deno.test("пропуск через бота: подписка до героя, подарок дня, смена уровня, отмена, конец", async () => {
  // сроки ставит база по своим часам, поэтому часы бота - настоящие
  const t = await makeBot({ start: Date.now(), admins: [ADMIN] });
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 199, amount_without_fee: 179.1 });
  assertMatch(sendsTo(t, U).at(-1)!, /Следопыт/);
  assertMatch(sendsTo(t, U).at(-1)!, /Сундук: 90 💎 ждёт вас/);
  assertMatch(sendsTo(t, U).at(-1)!, /Каждый день - подарок покровителя:\n• 3 💎\n• 200 🪙/);
  assertMatch(sendsTo(t, ADMIN).at(-1)!, /Новый покровитель: id2001 \(без героя\)\n💳 Сумма: 199 ₽/);
  await t.press(U, { a: "cls", c: "mage" });
  assertEquals(await gems(t, U), 90, "сундук целиком при создании героя");
  assertMatch(String(t.vk.last("messages.edit").message), /\+90 💎/, "сундук - в карточке выбранного класса");
  await t.press(U, { a: "pass" });
  assertMatch(String(t.vk.last("messages.edit").message), /Ваш пропуск: 🔥 «Следопыт»/);
  assertMatch(String(t.vk.last("messages.edit").message), /Подарок покровителя ждёт/);
  assertEquals(await gems(t, U), 90, "экран пропуска не выдаёт повторно");
  // подарок дня: кнопка в профиле, команда, повтор нельзя
  await t.press(U, { a: "hero" });
  assertMatch(String(t.vk.last("messages.edit").message), /✦ Пропуск «Следопыт» 🔥\n🎀 Подарок ждёт!/);
  assert(JSON.stringify(t.vk.last("messages.edit").keyboard).includes("pgf"));
  await t.msg(U, "подарок");
  assertMatch(String(t.vk.last().message), /🎀 Подарок покровителя:\n• 3 💎\n• 200 🪙/);
  assertEquals(await gems(t, U), 93);
  await t.press(U, { a: "pgf" });
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? ""), /уже забран/);
  assertEquals(await gems(t, U), 93);
  t.advance(DAY);
  await t.press(U, { a: "pgf" });
  assertEquals(await gems(t, U), 96, "назавтра - новый подарок");
  // переход на «Рыцаря»: разница сундуков сразу
  await t.bot.onDonut("donut_subscription_price_changed", { user_id: U, amount_old: 199, amount_new: 349, amount_diff: 150 });
  const d = await t.store.donutGet(U);
  assertEquals(d?.grants.at(-1)?.amount, 80);
  assertEquals(d?.grants.at(-1)?.days, 1);
  assertEquals(await gems(t, U), 176);
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.don?.t, 3);
  assert(p.data.xt?.includes("pass3"));
  assertMatch(sendsTo(t, U).at(-1)!, /Доплата за уровень: \+80 💎/);
  assertMatch(sendsTo(t, U).at(-1)!, /Подарок покровителя теперь:\n• 4 💎/);
  // отмена: бонусы до конца срока
  await t.bot.onDonut("donut_subscription_cancelled", { user_id: U });
  assertMatch(sendsTo(t, U).at(-1)!, /действуют до/);
  assertEquals((await t.store.getPlayer(U))!.data.don?.t, 3);
  // конец подписки: бонусы и подарок сняты
  await t.bot.onDonut("donut_subscription_expired", { user_id: U });
  assertEquals((await t.store.getPlayer(U))!.data.don?.t, 0);
  t.advance(DAY);
  await t.press(U, { a: "pgf" });
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? ""), /для владельцев пропуска/);
  const log = await t.db.query<{ n: number }>("select count(*)::int as n from eltar.donut_log where vk_id = $1", [U]);
  assertEquals(log.rows[0].n, 4);
});

Deno.test("пропуск: продление - новый сундук, бесплатная энергия, мелкая сумма, кнопка в «Ещё»", async () => {
  const t = await makeBot({ start: Date.now() });
  await t.press(V, { a: "cls", c: "warrior" });
  await t.bot.onDonut("donut_subscription_create", { user_id: V, amount: 349, amount_without_fee: 314 });
  assertEquals(await gems(t, V), 170);
  await t.bot.onDonut("donut_subscription_prolonged", { user_id: V, amount: 349, amount_without_fee: 314 });
  assertEquals(await gems(t, V), 340, "продление - ещё сундук");
  await t.db.query("update eltar.players set data = jsonb_set(data, '{energy}', '0'), version = version + 1 where id = $1", [V]);
  await t.press(V, { a: "hero" });
  assert(JSON.stringify(t.vk.last("messages.edit").keyboard).includes("⚡ Энергия (1)"));
  const g = await gems(t, V);
  await t.press(V, { a: "refill" });
  const p = (await t.store.getPlayer(V))!;
  assertEquals(p.data.energy, BALANCE.energyMax);
  assertEquals(p.gems, g, "кристаллы не списаны");
  await t.press(V, { a: "more" });
  assert(JSON.stringify(t.vk.last("messages.edit").keyboard).includes("💳 Пропуск"));
  await t.msg(V, "пропуск");
  assertMatch(String(t.vk.last().message), /Легенда: 1999 ₽/);
  await t.press(V, { a: "pass", t: 6 });
  assertMatch(String(t.vk.last("messages.edit").message), /Сразу:\n• 1300 💎\n\n🎀 Каждый день:\n• 10 💎\n• 1200 🪙/);
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 50, amount_without_fee: 45 });
  assertMatch(sendsTo(t, U).at(-1)!, /меньше первого уровня/);
  const d = await t.store.donutGet(U);
  assertEquals(d?.tier, 0);
  assertEquals(d?.grants.length, 0);
});

Deno.test("пропуск: сверка со списком донов ВК", async () => {
  const t = await makeBot({ start: Date.now() });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "rogue" });
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 99, amount_without_fee: 89 });
  await t.db.query("update eltar.donors set until = now() - interval '1 hour' where vk_id = $1", [U]);
  t.vk.donuts = [U, V];
  const out = await t.bot.donut.reconcile();
  assertMatch(out, /донов 2, исправлено 2/);
  assertEquals((await t.store.donutGet(U))?.active, true);
  const v = (await t.store.getPlayer(V))!;
  assertEquals(v.data.don?.t, 1, "неизвестная сумма - первый уровень");
  assertEquals(v.gems, 0, "без выплаты: платёж не виден");
  await t.db.query("update eltar.donors set until = now() - interval '1 hour' where vk_id = $1", [U]);
  t.vk.donuts = [V];
  await t.bot.donut.reconcile();
  assertEquals((await t.store.donutGet(U))?.active, false);
  assertEquals((await t.store.getPlayer(U))!.data.don?.t, 0);
});

Deno.test("пропуск: новый герой на том же аккаунте не получает прошлые платежи повторно", async () => {
  const t = await makeBot({ start: Date.now() });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 199, amount_without_fee: 179 });
  assertEquals(await gems(t, U), 90);
  assertEquals((await t.store.donutGet(U))?.credited, (await t.store.donutGet(U))?.grants.at(-1)?.id);
  // героя удалили вручную, игрок создал нового
  await t.db.query("delete from eltar.players where id = $1", [U]);
  await t.press(U, { a: "cls", c: "mage" });
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.gems, 0, "сундук не выдан второй раз");
  assertEquals(p.data.don?.t, 2, "а пропуск и бонусы - на месте");
  await t.press(U, { a: "pass" });
  assertEquals(await gems(t, U), 0);
  // следующий платёж приходит новому герою как обычно
  await t.bot.onDonut("donut_subscription_prolonged", { user_id: U, amount: 199, amount_without_fee: 179 });
  assertEquals(await gems(t, U), 90);
});

Deno.test("подарок другу: подарок дня, кристаллы с лимитом, проверки, ответом в беседе", async () => {
  const t = await makeBot({ start: Date.now() });
  const W = 2003, CHAT = 2_000_000_050;
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  const v = (await t.store.getPlayer(V))!;
  const vGold = v.gold;
  // без пропуска дарить нельзя
  await t.msg(U, `подарить ${v.num}`);
  assertMatch(String(t.vk.last().message), /для владельцев пропуска/);
  await t.bot.onDonut("donut_subscription_create", { user_id: U, amount: 199, amount_without_fee: 179 });
  // подарок дня - другу по игровому ID
  await t.msg(U, `подарить ${v.num}`);
  assertMatch(String(t.vk.last().message), /Отправлено: Игрок2002 получает подарок покровителя:\n• 3 💎\n• 200 🪙/);
  let got = (await t.store.getPlayer(V))!;
  assertEquals(got.gems, 3);
  assertEquals(got.gold - vGold, 200);
  assertMatch(sendsTo(t, V).at(-1)!, /Игрок2001 \(ID \d+\) дарит вам подарок покровителя/);
  // себе сегодня уже нельзя - подарок дня отдан
  await t.msg(U, "подарок");
  assertMatch(String(t.vk.last().message), /уже забран/);
  // кристаллы со своего счёта: лимит - сундук своего уровня в день (90)
  await t.msg(U, `подарить ${v.num} 50`);
  // сначала подтверждение, кристаллы ещё не списаны
  const ask = t.vk.last();
  assertMatch(String(ask.message), /Подтвердите подарок[\s\S]*Подарить: 50 💎[\s\S]*Останется: 40/);
  assertEquals(await gems(t, U), 90);
  const yes = kbPayloads(ask).find((x) => x.a === "ggY")!;
  await t.press(U, yes);
  assertMatch(String(t.vk.last("messages.edit").message), /получает 50 💎[\s\S]*ещё 40 💎/);
  // повторное нажатие той же кнопки второй раз не дарит
  await t.press(U, yes);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /уже отправлен/);
  assertEquals(await gems(t, U), 40);
  assertEquals(await gems(t, V), 53);
  await t.msg(U, `подарить ${v.num} 41`);
  assertMatch(String(t.vk.last().message), /ещё 40 💎/);
  await t.msg(U, `подарить ${v.num} 0`);
  assertMatch(String(t.vk.last().message), /Сколько кристаллов/);
  await t.msg(U, `подарить ${v.num} пять`);
  assertMatch(String(t.vk.last().message), /Сколько кристаллов/);
  assertEquals(await gems(t, U), 40, "ничего не списано");
  // себе, без героя, неизвестный
  await t.msg(U, `подарить ${(await t.store.getPlayer(U))!.num}`);
  assertMatch(String(t.vk.last().message), /Себе подарок/);
  await t.msg(U, "подарить 99999");
  assertMatch(String(t.vk.last().message), /Кому подарить|нет героя/);
  await t.msg(U, `подарить ${W}`);
  assertMatch(String(t.vk.last().message), /Кому подарить|нет героя/);
  // в беседе - ответом на сообщение друга, назавтра лимит снова полный
  t.advance(86_400_000);
  await t.msg(U, "подарить 30", { peer_id: CHAT, reply_message: { from_id: V } });
  assertEquals(await gems(t, V), 53, "до подтверждения не подарено");
  await t.press(U, kbPayloads(t.vk.last()).find((x) => x.a === "ggY")!, CHAT);
  assertEquals(await gems(t, V), 83);
  const log = await t.db.query<{ n: number }>("select count(*)::int as n from eltar.donut_gifts where from_id = $1", [U]);
  assertEquals(log.rows[0].n, 3);
  // в беседе без «/» и без числа - не мешаем разговору
  const before = t.vk.calls.length;
  await t.msg(U, "подарить", { peer_id: CHAT });
  assertEquals(t.vk.calls.filter((c, i) => i >= before && c.method === "messages.send").length, 0);
});
