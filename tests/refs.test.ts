// Рефералы трёх уровней, ступени, доля с пропуска; админ-команды и утренняя сводка.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { REFERRAL } from "../supabase/functions/eltar/meta.ts";

const A = 5001, B = 5002, C = 5003, D = 5004, OWNER = 5999;
type T = Awaited<ReturnType<typeof makeBot>>;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => String(c.params.message));
const gems = async (t: T, u: number) => (await t.store.getPlayer(u))!.gems;
const num = async (t: T, u: number) => (await t.store.getPlayer(u))!.num;

async function hero(t: T, u: number) {
  await t.press(u, { a: "cls", c: "warrior" });
  await t.press(u, { a: "nmK" });
}
/** Довести героя до 5 уровня и сделать действие - срабатывает награда за приглашение. */
async function grow(t: T, u: number) {
  await t.db.query("update eltar.players set level = 5, version = version + 1 where id = $1", [u]);
  await t.press(u, { a: "daily" });
}

Deno.test("рефералы 3 уровней: награды цепочке, защита от цикла, экран сети", async () => {
  const t = await makeBot({ start: Date.now() });
  for (const u of [A, B, C, D]) await hero(t, u);
  await t.msg(B, `меня пригласил ${await num(t, A)}`);
  await t.msg(C, `меня пригласил ${await num(t, B)}`);
  await t.msg(D, `меня пригласил ${await num(t, C)}`);
  // цикл: A не может стать приглашённым D
  await t.msg(A, `меня пригласил ${await num(t, D)}`);
  assertMatch(t.vk.last().message, /в вашей цепочке/);
  const before = await Promise.all([A, B, C, D].map((u) => gems(t, u)));
  await grow(t, D);
  const after = await Promise.all([A, B, C, D].map((u) => gems(t, u)));
  const diff = after.map((x, i) => x - before[i]);
  // D дошёл до 5: он и C по 10, B (2-й уровень) 5, A (3-й) 3 (+ дар дня у D)
  assertEquals(diff[2], REFERRAL.gems);
  assertEquals(diff[1], REFERRAL.chain[0]);
  assertEquals(diff[0], REFERRAL.chain[1]);
  assert(diff[3] >= REFERRAL.gems);
  assertMatch(sendsTo(t, A).at(-1)!, /приглашённый 3-го уровня .* дошёл до 5 уровня! Вам \+3 💎/);
  // повторно не выдаётся
  await t.press(D, { a: "hero" });
  assertEquals(await gems(t, A), after[0]);
  // экран сети у A
  await t.press(A, { a: "inv" });
  assertMatch(t.vk.last("messages.edit").message, /1-й уровень: 1 \(0\)\n2-й уровень: 1 \(0\)\n3-й уровень: 1 \(1\)/);
  await t.db.close();
});

Deno.test("ступени: 3 друга дошли до 5 уровня - 30 💎 один раз; 5 - титул", async () => {
  const t = await makeBot({ start: Date.now() });
  await hero(t, A);
  const friends = [6001, 6002, 6003, 6004, 6005];
  for (const f of friends) {
    await hero(t, f);
    await t.msg(f, `меня пригласил ${await num(t, A)}`);
  }
  let g = await gems(t, A);
  for (const f of friends.slice(0, 3)) await grow(t, f);
  // 3 × 10 за друзей + 30 за ступень
  assertEquals(await gems(t, A) - g, 3 * REFERRAL.gems + 30);
  assertMatch(sendsTo(t, A).at(-1)!, /🏅 3 друзей дошли до 5 уровня: \+30 💎/);
  g = await gems(t, A);
  for (const f of friends.slice(3)) await grow(t, f);
  const me = (await t.store.getPlayer(A))!;
  assertEquals(me.gems - g, 2 * REFERRAL.gems + 50, "за 5-го друга ступень 50, за 3-го не повторяется");
  assertEquals(me.data.refM, [3, 5]);
  assert(me.data.xt?.includes("ref5"), "титул «Вербовщик Эльтара»");
  await t.press(A, { a: "inv" });
  assertMatch(t.vk.last("messages.edit").message, /✅ 3 друзей[\s\S]*✅ 5 друзей[\s\S]*▫ 10 друзей .*\(5\/10\)/);
  await t.db.close();
});

Deno.test("пропуск приглашённого: доля сундука трём уровням", async () => {
  const t = await makeBot({ start: Date.now() });
  for (const u of [A, B, C, D]) await hero(t, u);
  await t.msg(B, `меня пригласил ${await num(t, A)}`);
  await t.msg(C, `меня пригласил ${await num(t, B)}`);
  await t.msg(D, `меня пригласил ${await num(t, C)}`);
  const before = await Promise.all([A, B, C].map((u) => gems(t, u)));
  await t.bot.onDonut("donut_subscription_create", { user_id: D, amount: 199, amount_without_fee: 179 }); // сундук 90
  const diff = (await Promise.all([A, B, C].map((u) => gems(t, u)))).map((x, i) => x - before[i]);
  assertEquals(diff, [3, 5, 9], "3% / 5% / 10% от 90");
  assertMatch(sendsTo(t, C).at(-1)!, /Ваш друг .* оформил пропуск Эльтара! Ваша доля: \+9 💎/);
  await t.db.close();
});

Deno.test("админ: рассылка с предпросмотром и подтверждением, номер, реферал, сводка", async () => {
  const t = await makeBot({ start: Date.now(), admins: [OWNER], owner: OWNER });
  for (const u of [OWNER, A, B]) await hero(t, u);
  // рассылка: сначала предпросмотр, текст как написан
  await t.msg(OWNER, "adm-рассылка Привет, герои!\nЗавтра двойной опыт.");
  const pre = t.vk.last();
  assertMatch(pre.message, /получат 3 игроков[\s\S]*Привет, герои!\nЗавтра двойной опыт\./);
  assertEquals(sendsTo(t, A).filter((x) => /двойной опыт/.test(x)).length, 0, "до подтверждения не отправлено");
  const yes = kbPayloads(pre).find((p) => p.a === "bcY")!;
  await t.press(OWNER, yes);
  assertMatch(t.vk.last("messages.edit").message, /Рассылка отправлена: 3 из 3/);
  assertEquals(sendsTo(t, A).at(-1), "Привет, герои!\nЗавтра двойной опыт.");
  await t.press(OWNER, yes);
  assertMatch(t.vk.last("messages.edit").message, /уже отправлена или отменена/);
  // не админ рассылку не подтвердит
  await t.press(A, { a: "bcY", k: "x" });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /Только для админов/);
  // номер
  await t.msg(OWNER, `adm-номер ${await num(t, B)} ${await num(t, A)}`);
  assertMatch(t.vk.last().message, /уже занят/);
  await t.msg(OWNER, `adm-номер ${await num(t, B)} 77`);
  assertMatch(t.vk.last().message, /№\d+ → №77/);
  assertEquals(await num(t, B), 77);
  assertMatch(sendsTo(t, B).at(-1)!, /Ваш номер героя теперь №77/);
  // реферал: B уже 5 уровня - награда сразу
  await t.db.query("update eltar.players set level = 6, data = data || '{\"refC\":true}', version = version + 1 where id = $1", [B]);
  const ga = await gems(t, A), gb = await gems(t, B);
  await t.msg(OWNER, `adm-реферал 77 ${await num(t, A)}`);
  assertMatch(t.vk.last().message, /записан приглашённым[\s\S]*награды выданы/);
  assertEquals([await gems(t, A) - ga, await gems(t, B) - gb], [REFERRAL.gems, REFERRAL.gems]);
  await t.msg(OWNER, `adm-реферал ${await num(t, A)} 77`);
  assertMatch(t.vk.last().message, /уже записан пригласивший|в цепочке/);
  // сводка по команде
  await t.msg(OWNER, "adm-сводка");
  assertMatch(t.vk.last().message, /☀ Сводка Эльтара за сутки[\s\S]*новых за сутки: 3[\s\S]*всего: 3[\s\S]*новых приглашений: 1/);
  await t.db.close();
});

Deno.test("утренняя сводка: владельцу раз в день после 9:00 МСК", async () => {
  // 05:00 UTC = 08:00 МСК - рано
  const t = await makeBot({ start: Date.UTC(2026, 11, 20, 5, 0), admins: [OWNER], owner: OWNER });
  await hero(t, OWNER);
  t.vk.reset();
  await t.bot.tick();
  assertEquals(sendsTo(t, OWNER).filter((x) => /Сводка/.test(x)).length, 0);
  t.advance(2 * 3_600_000); // 10:00 МСК
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(sendsTo(t, OWNER).filter((x) => /☀ Сводка Эльтара/.test(x)).length, 1, "один раз в день");
  await t.db.close();
});
