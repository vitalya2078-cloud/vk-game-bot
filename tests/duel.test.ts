// Дуэли в личке по игровому ID и лимит атак по мировому боссу.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { WB } from "../supabase/functions/eltar/meta.ts";
import { hitsOf, bossHp, expectedDamage } from "../supabase/functions/eltar/world.ts";
import { newPlayerData, Player } from "../supabase/functions/eltar/engine.ts";

const A = 5001, B = 5002;
type T = Awaited<ReturnType<typeof makeBot>>;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => c.params);
const lastTo = (t: T, peer: number) => sendsTo(t, peer).at(-1)!;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data.text);
const num = async (t: T, u: number) => (await t.store.getPlayer(u))!.num;

async function setup() {
  const t = await makeBot({ start: Date.now(), admins: [A] });
  for (const [u, c] of [[A, "warrior"], [B, "mage"]] as const) {
    await t.press(u, { a: "cls", c });
    await t.press(u, { a: "nmK" });
  }
  await t.db.query(`update eltar.players set gold = 1000 where id in (${A}, ${B})`);
  return t;
}

Deno.test("дуэль в личке: вызов по ID со ставкой, итог приходит обоим, золото не из воздуха", async () => {
  const t = await setup();
  await t.msg(A, `дуэль ${await num(t, B)} 100`);
  assertMatch(lastTo(t, A).message, /Вызов отправлен: 🔮 Игрок5002/);
  const call = lastTo(t, B);
  assertMatch(call.message, /Вас вызывает на дуэль 🛡 Игрок5001 \(ID 1, 1 ур\.\)/);
  assertMatch(call.message, /Ставка: 100/);
  assert(!/\[id/.test(call.message), "страница ВК не раскрывается");
  const accept = kbPayloads(call).find((p) => p.a === "duelA")!;
  // вызвавший не может принять за соперника
  await t.press(A, accept);
  assertMatch(snack(t), /не вам/);
  const before = sendsTo(t, A).length;
  await t.press(B, accept);
  const res = t.vk.last("messages.edit").message;
  assertMatch(res, /Победа за/);
  assert(!/\[id/.test(res));
  assertEquals(sendsTo(t, A).length, before + 1, "итог пришёл вызвавшему");
  assertMatch(lastTo(t, A).message, /Победа за/);
  assert(kbPayloads(lastTo(t, A)).some((p) => p.a === "dlS" && p.t === B), "кнопка реванша");
  const a = (await t.store.getPlayer(A))!, b = (await t.store.getPlayer(B))!;
  assertEquals(a.gold + b.gold, 1995, "5% ставки берут судьи");
  assertEquals(Math.abs(a.gold - b.gold), 195);
  assertEquals(a.pvp + b.pvp, 1);
  await t.press(B, accept);
  assertMatch(snack(t), /закрыт/);
  await t.db.close();
});

Deno.test("дуэль в личке: выбор ставки из профиля, отказ, отзыв, блок, срок 30 минут", async () => {
  const t = await setup();
  // кнопка в профиле
  await t.msg(A, `профиль ${await num(t, B)}`);
  assert(kbPayloads(lastTo(t, A)).some((p) => p.a === "dlS" && p.t === B), "кнопка «Дуэль» в чужом профиле");
  await t.press(A, { a: "dlS", t: B });
  const pick = lastTo(t, A);
  assertMatch(pick.message, /Выберите ставку/);
  const stakes = kbPayloads(pick).filter((p) => p.a === "dlI").map((p) => p.s);
  assertEquals(stakes, [0, 100, 500, 1000], "только ставки, на которые хватает золота у обоих");
  // без ставки, отказ
  await t.press(A, { a: "dlI", t: B, s: 0 });
  const dec = kbPayloads(lastTo(t, B)).find((p) => p.a === "duelD")!;
  await t.press(B, dec);
  assertMatch(t.vk.last("messages.edit").message, /отказывается/);
  assertMatch(lastTo(t, A).message, /отказывается от дуэли/);
  // отзыв
  await t.press(A, { a: "dlI", t: B, s: 0 });
  const acc = kbPayloads(lastTo(t, B)).find((p) => p.a === "duelA")!;
  const cancel = kbPayloads(t.vk.last("messages.edit")).find((p) => p.a === "dlC")!;
  await t.press(A, cancel);
  assertMatch(lastTo(t, B).message, /отозвал вызов/);
  await t.press(B, acc);
  assertMatch(snack(t), /закрыт/);
  // через 30 минут вызов устаревает
  await t.press(A, { a: "dlI", t: B, s: 0 });
  const late = kbPayloads(lastTo(t, B)).find((p) => p.a === "duelA")!;
  await t.db.query("update eltar.duels set created_at = now() - interval '31 minutes' where status = 'open'");
  await t.press(B, late);
  assertMatch(snack(t), /устарел/);
  // блок
  await t.msg(B, `блок ${await num(t, A)}`);
  const sent = sendsTo(t, B).length;
  await t.msg(A, `дуэль ${await num(t, B)} 100`);
  assertMatch(lastTo(t, A).message, /не принимает от вас вызовы/);
  assertEquals(sendsTo(t, B).length, sent);
  // ставка больше золота соперника
  await t.msg(B, `разблок ${await num(t, A)}`);
  await t.msg(A, `дуэль ${await num(t, B)} 5000`);
  assertMatch(lastTo(t, A).message, /нет столько золота|У соперника нет/);
  await t.db.close();
});

Deno.test("мировой босс: в одиночку не одолеть, у героя ограничено число атак", async () => {
  const hero = (level: number): Player => ({
    id: level, name: "Т", cls: "warrior", level, xp: 0, gold: 0, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1,
    data: newPlayerData(Date.now()),
  } as unknown as Player);
  const strong = hero(20);
  const hp = bossHp([strong, hero(1)]);
  assert(hp >= expectedDamage(strong) * WB.maxHits * 2, "сильнейшему не хватит всех своих атак, даже двоим таким же");

  const t = await setup();
  await t.msg(A, "adm-boss");
  // у праздничного босса свой предел атак, какой сегодня босс - зависит от даты
  const max = hitsOf((await t.store.wbState(A))!.key);
  await t.press(A, { a: "wbH" });
  assertEquals((await t.store.wbState(A))!.my_hits, 1);
  await t.db.query(`update eltar.world_boss_hits set hits = ${max} where player_id = ${A}`);
  await t.db.query("update eltar.players set data = jsonb_set(data, '{energy}', '30')");
  const energy = (await t.store.getPlayer(A))!.data.energy;
  await t.press(A, { a: "wbH" });
  assertMatch(snack(t), /атак по этому боссу сделаны/);
  assertEquals((await t.store.getPlayer(A))!.data.energy, energy, "энергия не списана");
  await t.msg(A, "босс");
  assertMatch(lastTo(t, A).message, new RegExp(`Ваши атаки: ${max}/${max}`));
  assert(!kbPayloads(lastTo(t, A)).some((p) => p.a === "wbH"), "кнопки атаки нет");
  // SQL тоже не пропустит
  let err = "";
  await t.store.wbHit(A, 10, max).catch((e) => { err = String(e); });
  assertMatch(err, /WB_LIMIT/);
  await t.db.close();
});

Deno.test("без лимитов: владелец снимает лимиты себе - энергия, атаки по боссу, арена, ставки, дуэли; у других всё как было", async () => {
  const t = await makeBot({ start: Date.now(), admins: [A], owner: A });
  for (const [u, c] of [[A, "warrior"], [B, "mage"]] as const) {
    await t.press(u, { a: "cls", c });
    await t.press(u, { a: "nmK" });
  }
  // не владелец - нельзя
  await t.db.query(`insert into eltar.bot_admins (vk_id) values (${B})`);
  await t.msg(B, `adm-безлимит ${await num(t, B)} вкл`);
  assertMatch(lastTo(t, B).message, /только для владельца/);
  await t.msg(A, `adm-безлимит ${await num(t, A)} вкл`);
  assertMatch(lastTo(t, A).message, /Без лимитов: Игрок5001/);
  assert((await t.store.getPlayer(A))!.data.nl);
  // энергия не кончается
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{energy}', '0'), gold = 1000000 where id = ${A}`);
  await t.press(A, { a: "go", l: 1 });
  assertEquals((await t.store.getPlayer(A))!.data.energy, 29, "вылазка прошла при нуле энергии");
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{battle}', 'null') where id = ${A}`);
  // кости и дуэль сверх лимита ставки
  await t.msg(A, "кости 20000");
  assert(!/не больше/.test(lastTo(t, A).message));
  await t.db.query(`update eltar.players set gold = 1000000 where id = ${B}`);
  await t.msg(A, `дуэль ${await num(t, B)} 200000`);
  assertMatch(lastTo(t, A).message, /Вызов отправлен/);
  // босс: атак больше лимита
  await t.msg(A, "adm-boss");
  // у праздничного босса свой предел атак, какой сегодня босс - зависит от даты
  const max = hitsOf((await t.store.wbState(A))!.key);
  await t.db.query(`update eltar.world_boss set hp = 100000000, max_hp = 100000000`);
  await t.press(A, { a: "wbH" });
  await t.db.query(`update eltar.world_boss_hits set hits = ${max} where player_id = ${A}`);
  await t.press(A, { a: "wbH" });
  assertEquals((await t.store.wbState(A))!.my_hits, max + 1);
  // у второго игрока лимит остался
  await t.press(B, { a: "wbH" });
  await t.db.query(`update eltar.world_boss_hits set hits = ${max} where player_id = ${B}`);
  await t.press(B, { a: "wbH" });
  assertMatch(snack(t), /атак по этому боссу сделаны/);
  // выключить
  await t.msg(A, `adm-безлимит ${await num(t, A)} выкл`);
  assert(!(await t.store.getPlayer(A))!.data.nl);
  await t.db.close();
});
