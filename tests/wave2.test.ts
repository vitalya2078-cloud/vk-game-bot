// Тесты второй волны: зимнее событие, пробуждение, бестиарий, подземелья и турниры, Первопроходцы,
// война и страж гильдий, капча, настройки кнопками, журнал модерации, график, карточка героя, тревога.

import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, localAssets, makeBot, seeded } from "./harness.ts";
import {
  duelSim, landsStudied, makeItem, mods, newPlayerData, Player, stats, tick, tierForLevel,
} from "../supabase/functions/eltar/engine.ts";
import { CLASSES, ClassId, LOCATIONS } from "../supabase/functions/eltar/content.ts";
import { AWAKEN, BESTIARY } from "../supabase/functions/eltar/meta2.ts";
import { addToys, buyPrize, chooseAwaken, eventActive, eventWinDrop, fair, toys, weekId } from "../supabase/functions/eltar/event.ts";
import { runBracket, simulateDungeon } from "../supabase/functions/eltar/party.ts";
import { availableTitles } from "../supabase/functions/eltar/progress.ts";
import { cardLines } from "../supabase/functions/eltar/images.ts";
import { SLOTS } from "../supabase/functions/eltar/content.ts";

const ALL = Object.keys(CLASSES) as ClassId[];
const U = 1001, V = 1002, W = 1003, X = 1004;
const CHAT = 2_000_000_030;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const EV = Date.UTC(2026, 11, 22, 12, 0, 0); // во время события
const AFTER = Date.UTC(2027, 0, 15, 12, 0, 0);
const EVENT = fair(EV);

let nid = 1;
function fake(cls: ClassId = "warrior", level = 1, now = EV): Player {
  const p: Player = { id: nid++, name: `Тест${nid}`, cls, level, xp: 0, gold: 1000, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(now) };
  tick(p, now);
  return p;
}
function geared(cls: ClassId, level: number, rng: () => number, aw?: string): Player {
  const p = fake(cls, level);
  for (const s of ["weapon", "armor", "amulet"] as const) p.data.eq[s] = makeItem(p, rng, s, level, tierForLevel(level), 1);
  if (aw) p.data.aw = aw;
  p.data.hp = stats(p).maxHp;
  return p;
}
type T = Awaited<ReturnType<typeof makeBot>>;
const snackOf = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const lastMsg = (t: T) => t.vk.answer();
const sends = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params);
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}) => t.msg(from, text, { peer_id: CHAT, ...extra });

// ---------------- правила ----------------

Deno.test("событие: даты, игрушки за победы, ярмарка с лимитами", () => {
  assert(eventActive(Date.UTC(2026, 11, 19, 0, 0)), "с 19 декабря по Москве");
  assert(!eventActive(Date.UTC(2026, 11, 18, 12, 0)));
  assert(eventActive(Date.UTC(2027, 0, 10, 20, 0)), "10 января включительно");
  assert(!eventActive(Date.UTC(2027, 0, 10, 21, 30)), "11 января по Москве - уже нет");
  const p = fake();
  assertEquals(eventWinDrop(p, () => 0, false, AFTER), 0, "после события игрушки не падают");
  assertEquals(eventWinDrop(p, () => 0, true, EV), EVENT.bossDrop);
  assertEquals(eventWinDrop(p, () => 0.99, false, EV), 0);
  assertEquals(eventWinDrop(p, () => 0, false, EV), 1);
  assertEquals(toys(p, EV), EVENT.bossDrop + 1);
  assertThrows(() => buyPrize(p, "fox", EV), Error, "Нужно 60");
  addToys(p, 200, EV);
  buyPrize(p, "fox", EV);
  assert(p.data.pets?.includes("fox"));
  assertThrows(() => buyPrize(p, "fox", EV), Error, "уже");
  buyPrize(p, "keeper", EV);
  assert(availableTitles(p).some(([k, v]) => k === "x:winter" && v === "Хранитель зимы"));
  const gold = p.gold;
  buyPrize(p, "gold", EV);
  assertEquals(p.gold, gold + 200 * p.level);
  assertThrows(() => buyPrize(p, "pot", AFTER), Error, "закрыта");
});

Deno.test("пробуждение: с 20 уровня, сила умения растёт, смена за кристаллы", () => {
  const low = fake("mage", 19);
  assertThrows(() => chooseAwaken(low, "m1"), Error, "20");
  const p = fake("mage", 20);
  assertThrows(() => chooseAwaken(p, "w1"), Error, "нет у вашего класса");
  chooseAwaken(p, "m1");
  assertEquals(mods(p).skill, 0.3);
  assertThrows(() => chooseAwaken(p, "m2"), Error, "30");
  p.gems = 40;
  const r = chooseAwaken(p, "m2");
  assertEquals(r.paid, 30);
  assertEquals(p.gems, 10);
  assertEquals(mods(p).skill, 0);
});

Deno.test("баланс пробуждения: каждый путь в дуэлях против пробуждённых - 42-58% побед", () => {
  const rng = seeded(21);
  for (const cls of ALL) {
    for (const path of AWAKEN[cls]) {
      let w = 0, n = 0;
      for (const foe of ALL) {
        for (const fp of AWAKEN[foe]) {
          for (let i = 0; i < 40; i++) {
            if (duelSim(geared(cls, 22, rng, path.id), geared(foe, 22, rng, fp.id), rng).winner === 0) w++;
            n++;
          }
        }
      }
      const pct = w / n * 100;
      assert(pct >= 42 && pct <= 58, `${cls}/${path.id}: ${pct.toFixed(1)}%`);
    }
  }
});

Deno.test("бестиарий: земля изучена, когда добиты все виды, бонус к атаке и золоту", () => {
  const p = fake("warrior", 10);
  assertEquals(landsStudied(p), 0);
  const l = LOCATIONS[0];
  p.data.bst = Object.fromEntries([...l.mobs.map((m) => [m.key, BESTIARY.mob]), [l.boss.key, BESTIARY.boss - 1]]);
  assertEquals(landsStudied(p), 0, "босс изучен не до конца");
  const atk = stats(p).atk;
  p.data.bst![l.boss.key] = BESTIARY.boss;
  assertEquals(landsStudied(p), 1);
  assert(stats(p).atk >= atk, "атака не падает");
  assertEquals(mods(p).gold, BESTIARY.landMod.gold);
});

Deno.test("подземелье: группа одного уровня обычно побеждает, но не всегда", () => {
  const rng = seeded(3);
  for (const size of [2, 3, 4]) {
    let w = 0;
    for (let i = 0; i < 150; i++) {
      const ps = Array.from({ length: size }, () => geared(ALL[Math.floor(rng() * 8)], 12, rng));
      if (simulateDungeon(ps, rng).win) w++;
    }
    assert(w >= 80 && w <= 145, `${size} героя: побед ${w}/150`);
  }
});

Deno.test("турнир: сетка на 5 участников, один победитель и финалист", () => {
  const rng = seeded(9);
  const ps = Array.from({ length: 5 }, (_, i) => geared(ALL[i], 10, rng));
  const br = runBracket(ps, rng);
  assert(ps.includes(br.winner));
  assert(br.second && br.second !== br.winner);
  assertEquals(br.rounds.length, 3);
});

Deno.test("неделя войны гильдий начинается в понедельник по Москве", () => {
  const sun = Date.UTC(2026, 11, 20, 20, 0); // вс 23:00 мск
  const mon = Date.UTC(2026, 11, 20, 21, 30); // пн 00:30 мск
  assertEquals(weekId(mon), weekId(sun) + 1);
  assertEquals(weekId(mon + 6 * DAY), weekId(mon));
});

Deno.test("карточка: строки без эмодзи, снаряжение и титул", () => {
  const p = fake("rogue", 12);
  p.name = "Тень 🌙 Ночи";
  const L = cardLines(p, { title: "Охотник", guild: "Стражи", pet: "Лесной волчонок", arena: 1032, ach: 5, awaken: null });
  assertEquals(L.head, "Тень Ночи");
  assertMatch(L.sub, /Разбойник, 12 уровень · Охотник/);
  assertEquals(L.gear.map((g) => g.text), ["Снаряжения пока нет"]);
  for (const sl of SLOTS) p.data.eq[sl] = makeItem(p, () => 0.5, sl, 12, 2, sl === "boots" ? 3 : 0);
  const G = cardLines(p, { title: null, guild: null, pet: null, arena: 1000, ach: 0, awaken: null }).gear;
  assertEquals(G.length, 4, "4 строки снаряжения помещаются на карточке");
  assertEquals(G[0].rarity, 3, "сначала самые редкие");
  assertMatch(G[3].text, /и ещё 3 вещи/);
  assert(L.rows.some((r) => /Гильдия: Стражи/.test(r)));
});

// ---------------- через бота ----------------

Deno.test("событие через бота: игрушки в бою и в даре, ярмарка кнопкой, кнопка в меню", async () => {
  const t = await makeBot({ start: EV, seed: 4 });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(U, { a: "nmK" });
  await t.db.query("update eltar.players set level = 6");
  await t.msg(U, "начать");
  assert(JSON.stringify(t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.keyboard)).includes("Ярмарка"), "кнопка события в главном меню");
  await t.press(U, { a: "daily" });
  assertMatch(String(t.vk.last("messages.edit").message), new RegExp(`\\${EVENT.token.emoji} \\+${EVENT.dailyDrop}`));
  for (let i = 0; i < 20; i++) {
    await t.db.query("update eltar.players set data = jsonb_set(data, '{hp}', '100000') where id = $1", [U]);
    await t.press(U, { a: "go", l: 1 });
    for (let k = 0; k < 30; k++) {
      const p = (await t.store.getPlayer(U))!;
      if (!p.data.battle) break;
      await t.press(U, { a: "act", x: p.data.battle.cd === 0 ? "skill" : "hit" });
    }
  }
  const p = (await t.store.getPlayer(U))!;
  assert(toys(p, EV) > EVENT.dailyDrop, "игрушки за победы");
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{ev,toys}', '100'), version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "ev" });
  assertMatch(t.vk.last("messages.edit").message, /Ярмарка/);
  await t.press(U, { a: "evB", i: "fox" });
  assertMatch(t.vk.last("messages.edit").message, /Получено: /);
  const after = (await t.store.getPlayer(U))!;
  assert(after.data.pets?.includes("fox"));
  assertEquals(toys(after, EV), 40);
  await t.db.close();
});

Deno.test("Первопроходец: первые на 10 уровне получают титул и кристаллы, мест - ограничено", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.db.query(`update eltar.players set level = 9, xp = 0, version = version + 1 where id = $1`, [U]);
  const gems = (await t.store.getPlayer(U))!.gems;
  await t.db.query(`update eltar.players set xp = 100000, version = version + 1 where id = $1`, [U]);
  // любое действие с сохранением: опыт выше порога поднимет уровень при следующей победе - проще дать уровень напрямую
  await t.db.query(`update eltar.players set level = 10, version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "daily" });
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.pio, 1);
  assert(p.data.xt?.includes("pio"));
  assert(p.gems >= gems + 20);
  assert(sends(t).some((s) => /1-й Первопроходец/.test(s.message)));
  await t.press(U, { a: "pio" });
  assertMatch(t.vk.last("messages.edit").message, /Осталось мест: 9/);
  await t.db.close();
});

Deno.test("пробуждение и бестиарий через бота, старая кнопка «Ещё»", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "paladin" });
  await t.press(U, { a: "more" });
  assertMatch(t.vk.last("messages.edit").message, /⚙ Настройки/);
  await t.press(U, { a: "aw" });
  assertMatch(t.vk.last("messages.edit").message, /Откроется на 20 уровне/);
  await t.db.query(`update eltar.players set level = 20, version = version + 1 where id = $1`, [U]);
  await t.press(U, { a: "hero" });
  assertMatch(t.vk.last("messages.edit").message, /пробудить силу класса/);
  await t.press(U, { a: "awP", t: "p2" });
  assertMatch(t.vk.last("messages.edit").message, /Путь Хранителя/);
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.aw, "p2");
  assert(p.data.ach?.includes("aw"), "достижение «Пробуждённый»");
  await t.press(U, { a: "bst", l: 1 });
  assertMatch(t.vk.last("messages.edit").message, /Бестиарий/);
  await t.db.close();
});

Deno.test("подземелье в беседе: сбор, чужой не начнёт, награды всем, энергия списана", async () => {
  const t = await makeBot({ seed: 8 });
  for (const [id, c] of [[U, "warrior"], [V, "mage"], [W, "paladin"]] as const) await t.press(id, { a: "cls", c });
  await t.msg(U, "/подземелье");
  assertMatch(lastMsg(t), /в беседах/);
  await say(t, U, "/подземелье");
  const lobby = t.vk.last();
  assertMatch(lobby.message, /Подземелье/);
  const pj = kbPayloads(lobby).find((p) => p.a === "pj")!;
  const ps = kbPayloads(lobby).find((p) => p.a === "ps")!;
  await t.press(U, ps, CHAT);
  assertMatch(snackOf(t), /мало/);
  await say(t, V, "/подземелье");
  assertMatch(lastMsg(t), /уже собирается/);
  await t.press(V, pj, CHAT);
  await t.press(V, pj, CHAT);
  assertMatch(snackOf(t), /уже в группе/);
  await t.press(W, pj, CHAT);
  await t.press(V, ps, CHAT);
  assertMatch(snackOf(t), /только тот/);
  t.vk.reset();
  await t.press(U, ps, CHAT);
  const res = lastMsg(t);
  assertMatch(res, /повержен|отступила/);
  for (const id of [U, V, W]) {
    const p = (await t.store.getPlayer(id))!;
    assertEquals(p.data.energy, 30 - 3, "энергия списана");
    assertEquals(p.data.c?.dungeon, 1);
  }
  await t.press(W, pj, CHAT);
  assertMatch(snackOf(t), /закрыт/);
  await t.db.close();
});

Deno.test("турнир в беседе: взносы, фонд победителю и финалисту, золото не берётся из воздуха", async () => {
  const t = await makeBot({ seed: 12 });
  const ids = [U, V, W, X];
  for (const [i, id] of ids.entries()) await t.press(id, { a: "cls", c: ALL[i] });
  await t.db.query("update eltar.players set gold = 1000, version = version + 1");
  await say(t, U, "/турнир 100");
  const lobby = t.vk.last();
  const pj = kbPayloads(lobby).find((p) => p.a === "pj")!;
  for (const id of [V, W, X]) await t.press(id, pj, CHAT);
  t.vk.reset();
  await t.press(U, kbPayloads(lobby).find((p) => p.a === "ps")!, CHAT);
  assertMatch(lastMsg(t), /Финал/);
  const golds = await Promise.all(ids.map(async (id) => (await t.store.getPlayer(id))!.gold));
  assertEquals(golds.reduce((a, b) => a + b, 0), 4000, "фонд перераспределён без потерь");
  assert(golds.includes(1000 - 100 + 280), "победитель: 70% фонда");
  assert(golds.includes(1000 - 100 + 120), "финалист: 30% фонда");
  await t.db.close();
});

Deno.test("гильдии: очки войны за действия, страж недели, итоги недели в понедельник", async () => {
  const t = await makeBot({ seed: 5 });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  await t.db.query("update eltar.players set level = 5, gold = 5000, version = version + 1");
  await t.msg(U, "гильдия создать Стражи");
  await t.msg(V, "гильдия вступить Стражи");
  await t.press(U, { a: "go", l: 1 });
  for (let k = 0; k < 30; k++) {
    const p = (await t.store.getPlayer(U))!;
    if (!p.data.battle) break;
    await t.press(U, { a: "act", x: p.data.battle.cd === 0 ? "skill" : "hit" });
  }
  await t.press(U, { a: "gw" });
  assertMatch(t.vk.last("messages.edit").message, /Стражи \(ур\. 1\)[^\n]*\n\s+\d+ очк\./);
  // страж: здоровье на двоих, добиваем
  await t.press(U, { a: "gb" });
  assertMatch(t.vk.last("messages.edit").message, /12 000|12000/);
  await t.db.query("update eltar.guilds set gb_hp = 5, gb_max = 12000, gb_wk = $1", [weekId(t.now())]);
  await t.press(V, { a: "gbH" });
  assertMatch(t.vk.last("messages.edit").message, /Страж повержен/);
  const v = (await t.store.getPlayer(V))!;
  assertEquals(v.data.c?.gbossWin, 1);
  await t.press(U, { a: "gbH" });
  assertMatch(snackOf(t), /уже повержен/);
  // неделя кончилась: расписание раздаёт награды один раз
  const gemsBefore = (await t.store.getPlayer(U))!.gems;
  t.advance(8 * DAY);
  t.vk.reset();
  await t.bot.tick();
  assert(sends(t).some((s) => /Итоги недели войны гильдий/.test(s.message)));
  assertEquals((await t.store.getPlayer(U))!.gems, gemsBefore + 5);
  t.vk.reset();
  await t.bot.tick();
  assert(!sends(t).some((s) => /Итоги недели/.test(s.message)), "второй раз не раздаём");
  await t.db.close();
});

Deno.test("капча: новичок жмёт кнопку, кто не нажал - исключён расписанием; его сообщения удаляются", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [U];
  await say(t, U, "капча вкл");
  assertMatch(lastMsg(t), /Капча включена/);
  t.vk.reset();
  await t.bot.onMessage({ from_id: V, peer_id: CHAT, action: { type: "chat_invite_user", member_id: V } });
  const m = t.vk.last();
  assertMatch(m.message, /не бот|человек/);
  const cap = kbPayloads(m).find((p) => p.a === "cap")!;
  assertEquals(cap.o, V);
  await t.press(W, cap, CHAT);
  assertMatch(snackOf(t), /не ваша/);
  t.vk.reset();
  await say(t, V, "спам спам", { conversation_message_id: 77 });
  assertEquals(t.vk.last("messages.delete").cmids, 77);
  await t.press(V, cap, CHAT);
  assertMatch(snackOf(t), /Добро пожаловать/);
  // второй новичок не нажимает
  await t.bot.onMessage({ from_id: W, peer_id: CHAT, action: { type: "chat_invite_user", member_id: W } });
  await t.db.query("update eltar.chat_captcha set until = now() - interval '1 minute'");
  t.vk.reset();
  assertEquals(await t.bot.captchaSweep(), 1);
  assertEquals(t.vk.last("messages.removeChatUser").member_id, W);
  await say(t, U, "журнал");
  assertMatch(lastMsg(t), /капча/);
  await t.db.close();
});

Deno.test("настройки кнопками: только модерация, переключение, лимит варнов; журнал мутов", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [U];
  await say(t, V, "настройки");
  assertMatch(lastMsg(t), /для админов/);
  await say(t, U, "настройки");
  assertMatch(lastMsg(t), /отправил вам в личку/);
  const kb = kbPayloads(t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === U).at(-1)!.params);
  assert(kb.some((p) => p.a === "ck" && p.k === "fine"));
  const mat = { a: "ck", k: "o:mat", c: CHAT };
  await t.press(V, mat); // чужой с подделанной кнопкой
  assertMatch(snackOf(t), /для админов/);
  await t.press(U, mat);
  assertMatch(lastMsg(t), /Мат: удаляю/);
  assertEquals((await t.store.chat(CHAT)).antimat, true);
  await t.press(U, { a: "ck", k: "v:warns:4", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).warn_limit, 4);
  await say(t, U, "мут 15м реклама", { reply_message: { from_id: V } });
  await say(t, U, "журнал");
  assertMatch(lastMsg(t), /мут\n\s+👤 \[id1002\|Игрок1002\] \(\[id1001\|Игрок1001\]\)\n\s+📝 15 мин реклама/);
  await t.db.close();
});

Deno.test("график беседы и карточка героя: картинка рисуется и уходит в ВК", async () => {
  const restore = localAssets();
  try {
    const t = await makeBot();
    await t.press(U, { a: "cls", c: "druid" });
    await say(t, U, "привет");
    await say(t, V, "привет");
    await say(t, U, "график");
    assertMatch(lastMsg(t), /Сообщений за 14 дней: \d+/);
    assertMatch(String(t.vk.last().attachment), /^photo-777_/);
    await t.press(U, { a: "card" });
    const m = t.vk.last();
    assertMatch(m.message, /карточка героя/);
    assertMatch(String(m.attachment), /^photo-777_/);
    assertEquals(t.uploads.length, 2);
    await t.db.close();
  } finally {
    restore();
  }
});

Deno.test("тревога: много ошибок за час - сообщение админам, не чаще раза в 3 часа", async () => {
  const t = await makeBot({ admins: [U] });
  for (let i = 0; i < 12; i++) await t.store.logError("test", `ошибка ${i}`);
  t.vk.reset();
  await t.bot.tick();
  assert(sends(t).some((s) => s.peer_id === U && /12 ошибок/.test(s.message)));
  t.vk.reset();
  await t.bot.tick();
  assert(!sends(t).some((s) => /ошибок за последний час/.test(s.message)));
  await t.db.close();
});

Deno.test("мировой босс события: во время праздника приходит Стужень и даёт игрушки", async () => {
  const t = await makeBot({ start: EV });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.bot.tick();
  const st = await t.store.wbState(U);
  assertEquals(st?.key, EVENT.boss);
  await t.db.query("update eltar.world_boss set hp = 1");
  await t.press(U, { a: "wbH" });
  await t.press(U, { a: "wbC" });
  const p = (await t.store.getPlayer(U))!;
  assert(toys(p, EV) >= 15, `игрушки за Стуженя: ${toys(p, EV)}`);
  await t.db.close();
});
