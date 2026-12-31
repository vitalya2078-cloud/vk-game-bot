// Тесты новых разделов: задания, достижения, титулы, таланты, питомцы, летопись, сезоны, напоминания,
// мировой босс, арена, рынок, приглашения, беседы (викторина, пара дня, антимат, антифлуд), защита и админка.

import { quizOf } from "../supabase/functions/eltar/chatquiz.ts";
import { priceOf } from "../supabase/functions/eltar/quizcat.ts";
import { QUIZ_GOLD } from "../supabase/functions/eltar/meta.ts";
import { assert, assertEquals, assertMatch, assertNotMatch, assertRejects } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { bump, newPlayerData, Player, stats, tick } from "../supabase/functions/eltar/engine.ts";
import { ClassId } from "../supabase/functions/eltar/content.ts";
import {
  afterAction, checkAchievements, chooseTalent, claimQuest, dueNotices, eloDelta, ensureQuests, markNotices, openTalentTier,
  questProgress, quietHours, resetTalents, seasonId, seasonTitle, selectPet, snapshot,
} from "../supabase/functions/eltar/progress.ts";
import { SEASON_GIFTS, SEASON_THEMES, SWEAR_RE } from "../supabase/functions/eltar/meta.ts";
import { normAnswer } from "../supabase/functions/eltar/chat.ts";
import { wbRewards } from "../supabase/functions/eltar/world.ts";

const U = 1001, V = 1002, W = 1003;
const MIN = 60_000, HOUR = 60 * MIN;
const CHAT = 2_000_000_020;
const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);

function fake(cls: ClassId = "warrior", level = 1): Player {
  const p: Player = { id: 1, name: "Тест", cls, level, xp: 0, gold: 1000, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(T0) };
  tick(p, T0);
  return p;
}
const snackOf = (t: Awaited<ReturnType<typeof makeBot>>) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const lastMsg = (t: Awaited<ReturnType<typeof makeBot>>) => String(t.vk.last().message);
const sends = (t: Awaited<ReturnType<typeof makeBot>>) => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params);

// ---------------- правила ----------------

Deno.test("задания дня: одинаковые в течение дня, прогресс по счётчикам, награда и бонус за все", () => {
  const p = fake();
  const q1 = ensureQuests(p, T0);
  assertEquals(q1.list.length, 2, "на 1 уровне рыбалка ещё закрыта");
  assertEquals(new Set(q1.list.map((q) => q.id)).size, 2);
  const ids = q1.list.map((q) => q.id).join();
  assertEquals(ensureQuests(p, T0 + HOUR).list.map((q) => q.id).join(), ids, "в тот же день те же задания");
  assertRejects(async () => claimQuest(p, 0, T0), Error, "не выполнено");
  // выполнить все: поднять нужные счётчики
  for (const q of q1.list) {
    const need = q.need;
    const k = { kill: "kills", kill2: "kills", boss: "bosses", forge: "forge", gather: "gather", craft: "craft", dice: "dice", fish: "fish", arena: "arena", wb: "wb" }[q.id] as Parameters<typeof bump>[1];
    bump(p, k, need);
    assertEquals(questProgress(p, q), need);
  }
  const gold0 = p.gold, gems0 = p.gems;
  claimQuest(p, 0, T0);
  const last = claimQuest(p, 1, T0);
  assertEquals(last.gems, 2, "бонус за все");
  assert(p.gold > gold0);
  assertEquals(p.gems, gems0 + 2);
  assertRejects(async () => claimQuest(p, 0, T0), Error, "уже получена");
  // на следующий день - новые
  const next = ensureQuests(p, T0 + 24 * HOUR);
  assert(next.day !== q1.day);
  assert(next.list.every((q) => !q.done));
});

Deno.test("достижения: открываются один раз, кристаллы начисляются один раз", () => {
  const p = fake();
  p.data.kills = 10;
  const a = checkAchievements(p);
  assertEquals(a.map((x) => x.id), ["k10"]);
  assertEquals(p.gems, 1);
  assertEquals(checkAchievements(p).length, 0);
  assertEquals(p.gems, 1);
});

Deno.test("таланты: ярус на 5 уровне, бонус к атаке, один выбор на ярус, сброс за кристаллы", () => {
  const p = fake("warrior", 4);
  assertEquals(openTalentTier(p), null);
  p.level = 5;
  assertEquals(openTalentTier(p), 0);
  const atk = stats(p).atk;
  chooseTalent(p, "t1b");
  const atk2 = stats(p).atk;
  assert(atk2 >= Math.floor(atk * 1.07) && atk2 <= Math.ceil(atk * 1.09), `${atk} → ${atk2}`);
  assertEquals(openTalentTier(p), null);
  assertRejects(async () => chooseTalent(p, "t1a"), Error);
  assertRejects(async () => resetTalents(p), Error, "💎");
  p.gems = 10;
  resetTalents(p);
  assertEquals(p.gems, 0);
  assertEquals(openTalentTier(p), 0);
});

Deno.test("питомцы: только свои, бонус к здоровью", () => {
  const p = fake();
  assertRejects(async () => selectPet(p, "wolf"), Error);
  const hp = stats(p).maxHp;
  p.data.pets = ["wolf"];
  selectPet(p, "wolf");
  assertEquals(stats(p).maxHp, Math.round(hp * 1.05));
});

Deno.test("сезон: очки за действия, новый месяц - новый сезон", () => {
  const p = fake();
  let before = snapshot(p);
  bump(p, "kills", 3);
  bump(p, "bosses", 1);
  afterAction(p, before, T0);
  assertEquals(p.data.sp, 3 + 10);
  assertEquals(p.data.sid, seasonId(T0));
  before = snapshot(p);
  bump(p, "kills", 1);
  afterAction(p, before, Date.UTC(2027, 0, 2, 12));
  assertEquals(p.data.sp, 1, "очки нового сезона с нуля");
});

Deno.test("напоминания: энергия, промысел, серия дара - по одному разу; тихие часы", () => {
  const p = fake();
  p.data.energy = 10;
  p.data.enTs = T0;
  p.data.gather = { kind: "ore", start: T0, end: T0 + HOUR };
  p.data.daily = { last: T0, streak: 3 };
  assertEquals(dueNotices(p, T0 + 30 * MIN), []);
  const t = T0 + 42 * HOUR;
  const due = dueNotices(p, t);
  assertEquals(due.sort(), ["daily", "energy", "gather"]);
  markNotices(p, due, t);
  assertEquals(dueNotices(p, t + 10 * MIN), []);
  p.data.noN = true;
  p.data.nt = {};
  assertEquals(dueNotices(p, t), []);
  assert(quietHours(Date.UTC(2026, 11, 18, 21, 0)), "00:00 мск - тихо");
  assert(!quietHours(Date.UTC(2026, 11, 18, 9, 0)), "12:00 мск - можно");
});

Deno.test("арена: Эло и награды мирового босса", () => {
  assertEquals(eloDelta(1000, 1000), 16);
  assert(eloDelta(1000, 1400) > eloDelta(1400, 1000));
  const r = wbRewards([{ id: 1, dmg: 700, level: 10 }, { id: 2, dmg: 300, level: 10 }], true, 2, () => 0.99);
  assertEquals(r[0].id, 1);
  assertEquals(r[0].reward.rank, 1);
  assert(r[0].reward.gold > r[1].reward.gold);
  assertEquals(r[1].reward.killer, true);
  assertEquals(r[1].reward.gems, 1 + 3 + 2);
  const esc = wbRewards([{ id: 1, dmg: 10, level: 10 }], false, null, () => 0);
  assertEquals(esc[0].reward.gems, 0);
  assert(!esc[0].reward.item);
});

Deno.test("антимат: ловит грубые слова и не трогает обычные", () => {
  for (const w of ["бля", "Сука!", "пиздец", "заебал", "ебать"]) assert(SWEAR_RE.test(w), w);
  for (const w of ["употреблять", "оскорбление", "небо", "сучок", "хулиган", "рубля", "гребля"]) assert(!SWEAR_RE.test(w), w);
  assertEquals(normAnswer("  Шепчущий-Лёс!! "), "шепчущий лес");
});

// ---------------- бот целиком ----------------

Deno.test("задания через бота: экран, прогресс от боёв, награда кнопкой", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.msg(U, "задания");
  assertMatch(lastMsg(t), /🧭 Сегодня, /);
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.q?.list.length, 2, "рыбалка новичку ещё закрыта");
  // выполнить первое задание напрямую в базе (как будто набил счётчик)
  const q = p.data.q!.list[0];
  await t.db.query(
    `update eltar.players set data = jsonb_set(data, '{c}', '{"forge":50,"gather":50,"craft":50,"dice":50,"fish":50,"arena":50,"wb":50}'::jsonb) || jsonb_build_object('kills', 500, 'bosses', 50), version = version + 1 where id = $1`,
    [U],
  );
  await t.press(U, { a: "q" });
  assert(kbPayloads(t.vk.last("messages.edit")).some((x) => x.a === "rw"), "кнопка награды");
  const gold0 = (await t.store.getPlayer(U))!.gold;
  await t.press(U, { a: "rw" });
  assertMatch(t.vk.last("messages.edit").message, /Награда ваша/);
  assert((await t.store.getPlayer(U))!.gold > gold0);
  assert(q.id);
  await t.db.close();
});

Deno.test("достижения и титул в топе", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "rogue" });
  await t.db.query(`update eltar.players set data = data || '{"kills": 120}'::jsonb, version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "daily" }); // любое действие - проверка достижений
  const p = (await t.store.getPlayer(U))!;
  assert(p.data.ach?.includes("k100"));
  await t.press(U, { a: "ttl" });
  assertMatch(t.vk.last("messages.edit").message, /Охотник/);
  await t.press(U, { a: "ts", c: "k100" });
  await t.msg(U, "топ");
  assertMatch(lastMsg(t), /«Охотник»/);
  await t.msg(U, "титул 1");
  assertMatch(lastMsg(t), /Теперь вы - «/);
  // чужой титул не поставить
  await t.press(U, { a: "ts", c: "lord" });
  assertMatch(snackOf(t), /ещё не получен/);
  await t.db.close();
});

Deno.test("летопись: пролог открыт, главы - после боссов", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "mage" });
  await t.msg(U, "летопись");
  assertMatch(lastMsg(t), /Пролог/);
  await t.press(U, { a: "ch", i: 1 });
  assertMatch(snackOf(t), /закрыта/);
  await t.db.query(`update eltar.players set data = data || '{"bk": {"treant": 1}}'::jsonb, version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "ch", i: 1 });
  assertMatch(t.vk.last("messages.edit").message, /Корни помнят/);
  await t.db.close();
});

Deno.test("ковка вещи из руды: не ниже необычной", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.db.query(`update eltar.players set gold = 5000, data = jsonb_set(data, '{mats,ore}', '100'), version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "cg", s: "armor" });
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.inv.length, 1);
  assert(p.data.inv[0].rarity >= 1);
  assert(p.data.mats.ore < 100);
  await t.db.close();
});

Deno.test("напоминания через расписание: одно сообщение, повтор не шлём, запрет ВК запоминается", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  for (const id of [U, V]) {
    await t.db.query(`update eltar.players set data = data || jsonb_build_object('energy', 5, 'enTs', $2::bigint), version = version + 1 where id = $1`, [id, t.now()]);
  }
  t.vk.blocked.add(V);
  t.advance(3 * HOUR);
  t.vk.reset();
  const log = await t.bot.tick();
  assertMatch(log, /напоминания: отправлено 1/);
  // в 15:00 мск расписание заодно вызывает мирового босса - его объявление тоже приходит
  assertMatch(log, /новый мировой босс/);
  const toU = sends(t).filter((s) => s.peer_id === U && /Энергия/.test(s.message));
  assertEquals(toU.length, 1);
  assertMatch(toU[0].message, /Энергия восполнена/);
  assert((await t.store.getPlayer(V))!.data.nb, "ВК запретил писать - отмечено");
  t.vk.reset();
  await t.bot.tick();
  assertEquals(sends(t).filter((s) => s.peer_id === U).length, 0, "повтора нет (и второго босса тоже)");
  // выключить напоминания
  await t.msg(U, "уведомления выкл");
  assert((await t.store.getPlayer(U))!.data.noN);
  await t.db.close();
});

Deno.test("мировой босс: появление, удары, последний удар, награды по вкладу, повторно не получить", async () => {
  const t = await makeBot({ admins: [U] });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  await t.msg(U, "adm-boss");
  assertMatch(lastMsg(t), /новый мировой босс/);
  assert(sends(t).some((s) => s.peer_id === V && /МИРОВОЙ БОСС/.test(s.message)), "объявление игрокам");
  await t.msg(U, "босс");
  assertMatch(lastMsg(t), /МИРОВОЙ БОСС/);
  await t.press(U, { a: "wbH" });
  await t.press(V, { a: "wbH" });
  const st = (await t.store.wbState(U))!;
  assert(st.my_dmg > 0);
  assertEquals(st.fighters, 2);
  assertEquals((await t.store.getPlayer(U))!.data.energy, 30 - 2);
  // добить
  await t.db.query("update eltar.world_boss set hp = 1");
  t.vk.reset();
  await t.press(V, { a: "wbH" });
  assertMatch(t.vk.last("messages.edit").message, /ПОСЛЕДНИЙ УДАР/);
  assert(sends(t).some((s) => s.peer_id === U && /повержен/.test(s.message)), "участникам сообщили");
  await assertRejects(() => t.store.wbHit(U, 10), Error, "NO_BOSS");
  // награда
  const before = (await t.store.getPlayer(V))!;
  await t.press(V, { a: "wbC" });
  const after = (await t.store.getPlayer(V))!;
  assert(after.gold > before.gold);
  assert(after.gems >= before.gems + 1 + 2, "кристаллы и бонус за последний удар");
  assert(after.data.ach?.includes("wbk"));
  await t.press(V, { a: "wbC" });
  assertMatch(snackOf(t), /Наград нет/);
  // второго босса сразу не вызвать без паузы? adm-boss вызывает принудительно
  await t.db.close();
});

Deno.test("арена: соперники, бой меняет рейтинг обоих, попытки кончаются", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "rogue" });
  await t.db.query("update eltar.players set level = 5, version = version + 1");
  await t.msg(U, "арена");
  const kb = kbPayloads(t.vk.last());
  const fight = kb.find((x) => x.a === "arF");
  assert(fight, "есть соперник");
  assertEquals(fight!.t, V);
  await t.press(U, { a: "arF", t: V });
  assertMatch(t.vk.last("messages.edit").message, /чаще всего начинает так/);
  assertEquals((await t.store.getPlayer(U))!.data.ar, undefined, "выбор тактики попытку не тратит");
  await t.press(U, { a: "arF", t: V, k: 1 });
  assertEquals((await t.store.getPlayer(U))!.data.at, 1);
  const u = (await t.store.getPlayer(U))!, v = (await t.store.getPlayer(V))!;
  assert(u.data.ar !== undefined && u.data.ar !== 1000);
  assertEquals((u.data.ar! - 1000) + ((v.data.ar ?? 1000) - 1000), 0, "сумма изменений рейтинга - ноль");
  for (let i = 0; i < 4; i++) await t.press(U, { a: "arF", t: V, k: 0 });
  await t.press(U, { a: "arF", t: V, k: 0 });
  assertMatch(snackOf(t), /закончились/);
  await t.press(U, { a: "arF", t: U });
  assertMatch(snackOf(t), /С собой/);
  await t.press(U, { a: "top", t: "arena" });
  assertMatch(t.vk.last("messages.edit").message, /Арена: рейтинг/);
  await t.db.close();
});

Deno.test("рынок: выставить, купить с комиссией, второй раз не купить, снять лот", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  await t.db.query("update eltar.players set gold = 10000, version = version + 1");
  await t.press(U, { a: "bg", s: "weapon" });
  await t.press(U, { a: "bg", s: "armor" });
  const inv = (await t.store.getPlayer(U))!.data.inv;
  const [w, a] = inv;
  await t.press(U, { a: "sl", i: w.id });
  const price = kbPayloads(t.vk.last("messages.edit")).find((x) => x.a === "slp" && x.m === 4)!;
  await t.press(U, price);
  assertEquals((await t.store.getPlayer(U))!.data.inv.length, 1, "вещь ушла из сумки");
  const page = await t.store.marketPage(null, 0, 5);
  assertEquals(page.total, 1);
  const lot = page.lots[0];
  // свой не купить
  await t.press(U, { a: "buy", i: lot.id });
  assertMatch(snackOf(t), /Свой лот/);
  // покупка
  const sellerGold = (await t.store.getPlayer(U))!.gold;
  await t.press(V, { a: "buy", i: lot.id });
  const buyer = (await t.store.getPlayer(V))!, seller = (await t.store.getPlayer(U))!;
  assertEquals(buyer.gold, 10000 - lot.price);
  assertEquals(seller.gold, sellerGold + lot.price - Math.floor(lot.price * 0.05));
  assertEquals(buyer.data.inv.length, 1);
  assertEquals(buyer.data.inv[0].name, w.name);
  assertEquals(seller.data.c?.market, 1);
  assert(sends(t).some((s) => s.peer_id === U && /лот продан/.test(s.message)), "продавцу сообщили");
  await t.press(W, { a: "cls", c: "druid" });
  await t.press(W, { a: "buy", i: lot.id });
  assertMatch(snackOf(t), /продан или снят/);
  // выставить и снять
  await t.press(U, { a: "slp", i: a.id, m: 2 });
  const mine = await t.store.marketMine(U);
  assertEquals(mine.length, 1);
  await t.press(U, { a: "cnl", i: mine[0].id });
  const back = (await t.store.getPlayer(U))!;
  assertEquals(back.data.inv.length, 1);
  assertEquals(back.data.inv[0].name, a.name);
  // подделка цены
  await t.press(U, { a: "slp", i: back.data.inv[0].id, m: 1000 });
  assertMatch(snackOf(t), /Такая цена не подойдёт/);
  await t.db.close();
});

Deno.test("приглашение: по ссылке и командой, награда обоим на 5 уровне один раз", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  const num = (await t.store.getPlayer(U))!.num;
  await t.msg(V, "Начать", { ref: `r${num}` });
  await t.press(V, { a: "cls", c: "mage" });
  assertEquals((await t.store.refGet(V))?.inviter, U);
  await t.db.query("update eltar.players set level = 5, version = version + 1 where id = $1", [V]);
  await t.press(V, { a: "daily" });
  assertEquals((await t.store.getPlayer(U))!.gems, 10);
  assert((await t.store.getPlayer(V))!.gems >= 10);
  await t.press(V, { a: "hero" });
  await t.press(V, { a: "daily" });
  assertEquals((await t.store.getPlayer(U))!.gems, 10, "второй раз не даём");
  // командой
  await t.press(W, { a: "cls", c: "druid" });
  await t.msg(W, `меня пригласил ${num}`);
  assertMatch(lastMsg(t), /Записал/);
  await t.msg(W, `меня пригласил ${num}`);
  assertMatch(lastMsg(t), /уже записан/);
  await t.msg(U, "пригласить");
  assertMatch(lastMsg(t), /vk\.me\/club777\?ref=r1/);
  await t.db.close();
});

Deno.test("сезон: закрытие раздаёт кристаллы и титулы один раз", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  await t.db.query(`update eltar.players set data = data || '{"sid": 100, "sp": 50}'::jsonb, version = version + 1 where id = $1`, [U]);
  await t.db.query(`update eltar.players set data = data || '{"sid": 100, "sp": 70}'::jsonb, version = version + 1 where id = $1`, [V]);
  const w = (await t.store.seasonClose(100, [50, 35]))!;
  assertEquals(w.map((x) => x.id), [V, U]);
  assertEquals((await t.store.getPlayer(V))!.gems, 50);
  assertEquals((await t.store.getPlayer(V))!.data.st, ["c:100"]);
  assertEquals(await t.store.seasonClose(100, [50, 35]), null);
  await t.db.close();
});

Deno.test("сезон: кто сыграл сразу после полуночи, место и награду не теряет", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  const sid = seasonId(t.now()) - 1;
  await t.db.query(`update eltar.players set data = data || jsonb_build_object('sid', $1::int, 'sp', id - id + case when id = $2 then 90 else 70 end), version = version + 1 where id in ($2, $3)`, [sid, U, V]);
  await t.press(U, { a: "daily" }); // сыграл раньше подсчёта: сезон у героя уже новый
  const p = (await t.store.getPlayer(U))!;
  assertEquals([p.data.sid, p.data.sl], [sid + 1, { i: sid, n: 90 }]);
  const w = (await t.store.seasonClose(sid, [50, 35]))!;
  assertEquals(w.map((x) => [x.id, x.rank, x.sp]), [[U, 1, 90], [V, 2, 70]]);
  await t.db.close();
});

Deno.test("сезон: у каждого месяца свои титулы и подарок от 50 очков", async () => {
  assertEquals([SEASON_THEMES.length, new Set(SEASON_THEMES.flatMap((x) => [x.first, x.next])).size], [12, 24]);
  assertEquals(seasonTitle("c:24323"), "Чемпион сезона Декабрь 2026"); // прежние титулы не меняются
  assertEquals([seasonTitle("c:24324"), seasonTitle("p:24325"), seasonTitle("t:24324")], ["Повелитель вьюг 2027", "Хранитель искры 2027", "Десятка сезона Январь 2027"]);
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  let sid = 24324;
  for (const [kind, way] of [["potions", ["potions", "small"]], ["energy", ["energy"]], ["herb", ["mats", "herb"]], ["ore", ["mats", "ore"]], ["gold", null]] as const) {
    await t.db.query(`update eltar.players set level = 7, data = data || jsonb_build_object('sid', $1::int, 'sp', case when id = $2 then 50 else 49 end), version = version + 1 where id in ($2, $3)`, [sid, U, V]);
    const val = async (id: number) => { const p = (await t.store.getPlayer(id))!; return way ? way.reduce((o: any, k) => o[k], p.data) : p.gold; };
    const was = [await val(U), await val(V)];
    const g = SEASON_GIFTS[kind], got = kind === "gold" ? g.n * 7 : g.n;
    const w = (await t.store.seasonClose(sid++, [50, 35], { min: 50, kind, n: g.n }))!;
    assertEquals(w.map((x) => [x.id, x.gift]), [[U, got], [V, 0]], kind);
    assertEquals([await val(U), await val(V)], [was[0] + got, was[1]], kind);
  }
  await t.db.close();
});

Deno.test("сезон: топ показывает награду месяца, письмо приходит с титулом и подарком", async () => {
  const t = await makeBot();
  t.advance(Date.parse("2027-01-31T12:00:00+03:00") - t.now());
  await t.press(U, { a: "cls", c: "warrior" });
  t.vk.reset();
  await t.msg(U, "топ");
  await t.press(U, { a: "top", t: "season" });
  assertMatch(String((t.vk.calls.filter((c) => /messages\.(send|edit)$/.test(c.method)).at(-1)!.params as any).message), /титул «Повелитель вьюг»[\s\S]*Спутник метели[\s\S]*15 🧪/);
  await t.db.query(`update eltar.players set data = data || '{"sid": 24324, "sp": 80}'::jsonb, version = version + 1 where id = $1`, [U]);
  t.advance(12 * 3_600_000 + 60_000);
  t.vk.reset();
  await t.bot.tick();
  const m = t.vk.out().map((x) => String(x.message)).join("\n");
  assertMatch(m, /Сезон «Январь 2027» завершён!\nВаше место: 1, очков: 80\nНаграда: \+50 💎 и \+15 🧪\nТитул: «Повелитель вьюг 2027»/);
  await t.db.close();
});

Deno.test("защита от накрутки кнопками", async () => {
  const t = await makeBot({ rateLimit: 3 });
  await t.press(U, { a: "cls", c: "warrior" });
  for (let i = 0; i < 4; i++) await t.press(U, { a: "hero" });
  assertMatch(snackOf(t), /Не так быстро/);
  await t.db.close();
});

Deno.test("админ: поиск героя, ошибки, расширенная статистика", async () => {
  const t = await makeBot({ admins: [U] });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.msg(U, "ник Арвенталь");
  await t.msg(U, "adm-find арвен");
  assertMatch(lastMsg(t), /Арвенталь/);
  await t.msg(U, "adm");
  assertMatch(lastMsg(t), /Активность[\s\S]*за день/);
  await t.store.logError("test", "boom");
  await t.msg(U, "adm-errors");
  assertMatch(lastMsg(t), /Ошибок за сутки: 1[\s\S]*boom/);
  // старая ошибка видна только по кнопке «Все»
  await t.db.query("update eltar.errors set at = now() - interval '25 hours'");
  await t.msg(U, "adm-errors");
  assertMatch(lastMsg(t), /За сутки ошибок нет/);
  await t.press(U, { a: "hp", k: "era" });
  assertMatch(lastMsg(t), /за всё время[\s\S]*boom/);
  t.vk.reset();
  await t.press(V, { a: "hp", k: "era" });
  assertNotMatch(JSON.stringify(t.vk.calls), /boom/, "чужому не открывается");
  await t.msg(V, "adm-find арвен");
  assert(!/Арвенталь/.test(lastMsg(t)), "не админу - нет");
  await t.db.close();
});

// ---------------- беседы ----------------

const say = (t: Awaited<ReturnType<typeof makeBot>>, from: number, text: string) =>
  t.msg(from, text, { peer_id: CHAT, conversation_message_id: Math.floor(Math.random() * 1e6) });

Deno.test("викторина в беседе: первый верный ответ получает репутацию и золото", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await say(t, U, "/викторина");
  const q = await t.db.query<{ state: { i: number } }>("select state from eltar.chat_tables where kind = 'quiz' and peer_id = $1", [CHAT]);
  const ans = quizOf(q.rows[0].state.i).a[0];
  await say(t, V, "не знаю");
  await say(t, U, ans.toUpperCase());
  assertMatch(lastMsg(t), /Верно!/);
  assertMatch(lastMsg(t), new RegExp(`\\+${QUIZ_GOLD * priceOf(q.rows[0].state.i) / 100} 🪙`), "золото по цене вопроса");
  const m = await t.store.chatMember(CHAT, U);
  assertEquals(m.rep, 1);
  t.vk.reset();
  await say(t, V, ans);
  assertEquals(sends(t).length, 0, "второй ответ - тишина");
  await t.db.close();
});

Deno.test("пара дня и герой дня - один раз в день, актив за день", async () => {
  const t = await makeBot();
  for (const id of [U, V, W]) await say(t, id, "привет всем");
  await say(t, U, "/пара дня");
  const first = lastMsg(t);
  assertMatch(first, /Пара дня/);
  await say(t, V, "/пара дня");
  assertEquals(lastMsg(t), first, "та же пара");
  await say(t, U, "/герой дня");
  assertMatch(lastMsg(t), /Герой дня/);
  await say(t, U, "/актив день");
  assertMatch(lastMsg(t), /АКТИВНОСТЬ БЕСЕДЫ ЗА СЕГОДНЯ:/);
  await say(t, U, "стата беседы");
  assertMatch(lastMsg(t), /^🔥 АКТИВНОСТЬ БЕСЕДЫ ЗА СЕГОДНЯ:\n\n🥇 \[id\d+\|[^\]]+\] - \d+ 💬\n[\s\S]*💬(?:\n\n👥 Писали сегодня: 3\n💬 Всего сообщений: \d+)?$/);
  await say(t, U, "/рулетка");
  assertMatch(lastMsg(t), /барабан|Бах/);
  await t.db.close();
});

Deno.test("антимат и антифлуд в беседе", async () => {
  const t = await makeBot();
  const ADM = 501;
  t.vk.chatAdmins = [ADM];
  await say(t, ADM, "/антимат вкл");
  assertMatch(lastMsg(t), /Сообщения с матом/);
  t.vk.reset();
  await say(t, U, "да бля");
  assert(t.vk.calls.some((c) => c.method === "messages.delete"), "мат удалён");
  t.vk.reset();
  await say(t, U, "употреблять можно");
  assert(!t.vk.calls.some((c) => c.method === "messages.delete"));
  await say(t, ADM, "/антифлуд вкл");
  t.vk.reset();
  for (let i = 0; i < 6; i++) await say(t, V, `флуд ${i}`);
  assertMatch(lastMsg(t), /слишком много сообщений/);
  assert((await t.store.chatMember(CHAT, V)).muted_until);
  await t.db.close();
});

Deno.test("гильдия беседы: привязка лидером и новости о вступлении", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  await t.db.query("update eltar.players set level = 5, gold = 5000, version = version + 1");
  await t.msg(U, "гильдия создать Стражи");
  await say(t, U, "/гильдия беседа");
  assertMatch(lastMsg(t), /домом гильдии «Стражи»/);
  await say(t, V, "/гильдия");
  assertMatch(lastMsg(t), /Беседа гильдии «Стражи»/);
  t.vk.reset();
  await t.msg(V, "гильдия вступить Стражи");
  assert(sends(t).some((s) => s.peer_id === CHAT && /вступает/.test(s.message)), "новость в беседу");
  await t.db.close();
});
