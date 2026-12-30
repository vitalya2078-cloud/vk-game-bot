// Игры беседы: набег, охота, клад, застава. Связь с героями, дневные нормы, гонки, чужие и старые кнопки.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { DIG, digCells, digHint, fortLevel, HUNT, RAID, raidDamage, raidForce } from "../supabase/functions/eltar/chatgames.ts";

const CHAT = 2_000_000_050, A = 701, B = 702, N = 703, MIN = 60_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data ? JSON.stringify(t.vk.last("messages.sendMessageEventAnswer").event_data) : "");
const bottom = (t: T, u: number, k: string) => t.press(u, { a: "ck", k }, CHAT);
const hero = async (t: T, u: number, c = "warrior") => {
  await t.press(u, { a: "cls", c });
  t.vk.reset();
};
const get = async (t: T, u: number) => (await t.store.getPlayer(u))!;

Deno.test("игры беседы: чистые функции", () => {
  assertEquals([...digCells(seeded(3))].sort().join(""), "CCEEEHOTX");
  assertEquals(["T", "E", "E"].map((_, i) => digHint("ETEEEEEEE", [0, 4, 8][i])), ["🔥", "🔥", "❄"]);
  assertEquals(digHint("TEEEEEEEE", 4), "🌤");
  assertEquals([fortLevel(0).lvl, fortLevel(9).lvl, fortLevel(10).lvl, fortLevel(1e6).bonus], [1, 1, 2, 20]);
  const p = (level: number) => ({ cls: "warrior", level } as any);
  const mid = () => 0.5;
  assert(raidDamage(p(1), 0, mid) > raidDamage(p(1), 1, mid), "родной удар класса сильнее");
  assert(raidDamage(p(150), 0, mid) < raidDamage(p(1), 0, mid) * 5, "ветеран не решает набег один");
  assert(raidDamage(null, 0, mid) > 0);
});

Deno.test("набег: бьют все, перерыв между ударами, слабое место, награда героям один раз", async () => {
  const t = await makeBot();
  await hero(t, A);
  await hero(t, B, "mage");
  await bottom(t, A, "raid");
  const m = t.vk.last();
  assertMatch(m.message, /Набег на беседу[\s\S]*Не берёт/);
  const hits = kbPayloads(m);
  assertEquals(hits.map((p) => p.a), ["rh", "rh", "rh"]);
  await bottom(t, B, "raid"); // второй набег не начинается, показывается тот же
  assertEquals(kbPayloads(t.vk.last())[0].i, hits[0].i);
  const before = await get(t, A);
  await t.press(A, hits[0], CHAT);
  assertMatch(snack(t), /−\d+/);
  await t.press(A, hits[0], CHAT);
  assertMatch(snack(t), /Следующий удар через \d+ сек/);
  await t.press(N, hits[1], CHAT); // без героя - новобранец
  assertMatch(snack(t), /С героем удар сильнее/);
  assertMatch(t.vk.last("messages.edit").message, /🔰 Игрок703/, "без героя - имя из ВК");
  const other = { ...hits[0] };
  await t.press(A, other, CHAT + 1); // кнопка из чужой беседы
  assertMatch(snack(t), /закончился/);
  await t.press(B, hits[1], CHAT); // новый защитник прибавляет врагу здоровья, поэтому сначала все в сборе
  await t.db.query(`update eltar.chat_raids set hp = 1`);
  t.advance(RAID.cdSec * 1000);
  await Promise.all([t.press(B, hits[1], CHAT), t.press(A, hits[0], CHAT)]);
  const win = t.vk.sent().filter((x) => /Набег отбит/.test(x));
  assertEquals(win.length, 1);
  assertMatch(win[0], /Новобранцев в бою: 1/);
  assertMatch(win[0], /Застава выросла до 2 уровня/);
  const a = await get(t, A);
  assert(a.gold > before.gold && a.data.mats.herb > before.data.mats.herb && a.data.mats.ore > before.data.mats.ore);
  await bottom(t, A, "raid");
  assertMatch(snack(t), /Новый набег через 2 ч/);
  t.advance(RAID.gapMin * MIN);
  await bottom(t, A, "raid");
  assertMatch(t.vk.last().message, /Набег на беседу/);
  const old = kbPayloads(t.vk.last())[0];
  t.advance(RAID.minutes * MIN);
  await t.press(A, old, CHAT);
  assertMatch(t.vk.last("messages.edit").message, /набег прошёл мимо/);
  await t.db.close();
});

Deno.test("охота: перерыв, три в день, рекорд дня и приз вчерашнему победителю один раз", async () => {
  const t = await makeBot();
  await hero(t, A);
  await hero(t, B);
  await bottom(t, N, "hunt");
  assertMatch(snack(t), /нужен герой/);
  const gold = (await get(t, A)).gold;
  await bottom(t, A, "hunt");
  assertMatch(t.vk.last().message, /выходит на охоту[\s\S]*лучшая добыча дня/);
  assert((await get(t, A)).gold > gold);
  await bottom(t, A, "hunt");
  assertMatch(snack(t), /отдыхает/);
  for (let i = 0; i < 2; i++) {
    t.advance(HUNT.cdMin * MIN);
    await bottom(t, A, "hunt");
  }
  t.advance(HUNT.cdMin * MIN);
  await bottom(t, A, "hunt");
  assertMatch(snack(t), /На сегодня охота закончена/);
  await bottom(t, B, "hunt");
  await t.press(B, { a: "cgm", k: "prey" }, CHAT);
  assertMatch(t.vk.last().message, /🥇[\s\S]*🥈/);
  t.advance(24 * 60 * MIN);
  t.vk.reset();
  await bottom(t, B, "hunt");
  await bottom(t, A, "hunt");
  assertEquals(t.vk.sent().filter((x) => /Охотник прошлого дня/.test(x)).length, 1);
  assertEquals(((await get(t, A)).data.mats.stone ?? 0) + ((await get(t, B)).data.mats.stone ?? 0), 1);
  await t.db.close();
});

Deno.test("клад: подсказки, три попытки, занятая клетка, находка закрывает карту", async () => {
  const t = await makeBot();
  await hero(t, A);
  await hero(t, B);
  await bottom(t, A, "dig");
  const kb = t.vk.last().keyboard;
  assertEquals(kb.buttons.map((r: any[]) => r.length), [3, 3, 3]);
  assert(kb.buttons.flat().every((b: any) => b.action.label === "❔" && !/T/.test(b.action.payload)), "клад не выдаём");
  await t.db.query(`update eltar.chat_digs set cells = 'EXCHOTECE'`);
  const id = kbPayloads(t.vk.last())[0].i;
  const dig = (u: number, c: number) => t.press(u, { a: "dg", i: id, c }, CHAT);
  await dig(A, 0);
  assertMatch(t.vk.last("messages.edit").message, /пусто, клад далеко/);
  await dig(B, 0);
  assertMatch(snack(t), /уже копали/);
  const g = (await get(t, A)).gold;
  await dig(A, 1);
  assertEquals((await get(t, A)).gold, g);
  await dig(A, 2);
  assert((await get(t, A)).gold > g);
  await dig(A, 5);
  assertMatch(snack(t), /попытки кончились/);
  await dig(B, 5);
  assertMatch(t.vk.last("messages.edit").message, /находит клад/);
  await dig(B, 6);
  assertMatch(t.vk.last("messages.edit").message, /уже закрыта/);
  await bottom(t, A, "dig");
  assertMatch(snack(t), /Новая карта через 1 ч/);
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{cg,g}', '${DIG.daily}') where id = ${A}`);
  t.advance(DIG.gapMin * MIN);
  await bottom(t, A, "dig");
  await t.press(A, kbPayloads(t.vk.last())[0], CHAT);
  assertMatch(snack(t), /на сегодня раскопок хватит/);
  await t.db.close();
});

Deno.test("застава, слова-команды, отключение игры, бот в новой беседе", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await hero(t, A);
  await bottom(t, A, "fort");
  assertMatch(t.vk.last().message, /Застава беседы, 1 уровень/);
  for (const [w, re] of [["набег", /Набег на беседу/], ["охота", /на охоту/], ["клад", /Карта клада/], ["застава", /Застава беседы/]] as const) {
    await t.msg(A, `Эль, ${w}`, { peer_id: CHAT });
    assertMatch(t.vk.last().message, re);
  }
  t.vk.reset();
  await t.msg(A, "охота", { peer_id: CHAT }); // без обращения игра в разговор не лезет
  assert(!t.vk.sent().some((x) => /на охоту/.test(x)));
  await t.msg(A, "Эль, отключить команду набег", { peer_id: CHAT });
  await bottom(t, A, "raid");
  assertMatch(snack(t), /отключили/);
  await t.bot.onMessage({ from_id: A, peer_id: CHAT + 1, text: "", action: { type: "chat_invite_user", member_id: -777 } } as any);
  const hello = t.vk.calls.filter((c) => c.method === "messages.send").find((c) => c.params.peer_id === CHAT + 1)!.params;
  assertEquals(kbPayloads(hello).map((p) => p.k), ["fine", "ord", "fun", "all", undefined]);
  assertEquals(hello.keyboard.inline, true);
  await new Promise((r) => setTimeout(r, 100));
  await t.db.close();
});

Deno.test("набег: цепь растёт от верных ударов разных людей, промах её рвёт и показывает, что не берёт", async () => {
  const t = await makeBot();
  await hero(t, A);
  await hero(t, B, "mage");
  await bottom(t, A, "raid");
  const hits = kbPayloads(t.vk.last());
  const row = async () => (await t.db.query<any>("select weak, shut, chain, hp from eltar.chat_raids")).rows[0];
  await t.db.query("update eltar.chat_raids set hp = 100000, max_hp = 100000");
  const strike = async (u: number, good: boolean) => {
    t.advance(RAID.cdSec * 1000);
    const w = (await row()).weak;
    await t.press(u, hits[good ? w : (w + 1) % 3], CHAT);
    return row();
  };
  assert(!(await row()).shut.includes((await row()).weak), "слабое место не подсвечено как закрытое");
  assertEquals((await strike(A, true)).chain, 1);
  assertEquals((await strike(A, true)).chain, 1, "один и тот же цепь не растит");
  assertEquals((await strike(B, true)).chain, 2);
  assertEquals((await strike(A, true)).chain, 3);
  const before = await row(), miss = await strike(B, false);
  assertEquals(miss.chain, 0);
  assertEquals(miss.weak, before.weak, "слабое место остаётся, пока не найдут");
  assert(miss.shut.includes((before.weak + 1) % 3) && !miss.shut.includes(miss.weak));
  await t.db.close();
});

const row = async (t: T) => (await t.db.query<any>("select * from eltar.chat_raids order by id desc limit 1")).rows[0];
const sparks = async (t: T, u: number) => (await t.store.sparkGet(CHAT, u, "2026-12-18")).n;

Deno.test("набег: время вышло - та же карточка стала итогом, утешение один раз, лишних сообщений нет", async () => {
  const t = await makeBot();
  await hero(t, A);
  await bottom(t, A, "raid");
  const hits = kbPayloads(t.vk.last());
  await t.db.query("update eltar.chat_raids set hp = 5000, max_hp = 5000");
  await t.press(A, hits[0], CHAT);
  await t.press(N, hits[1], CHAT);
  const gold = (await get(t, A)).gold;
  t.vk.reset();
  await t.bot.remindSweep();
  assertEquals(t.vk.sent().length, 0, "время ещё есть");
  t.advance(RAID.minutes * MIN);
  await Promise.all([t.bot.remindSweep(), t.bot.remindSweep(), t.press(A, hits[0], CHAT)]);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0, "новых сообщений нет");
  const e = t.vk.last("messages.edit");
  assertMatch(e.message, /Набег окончен[\s\S]*Не хватило: [\s\S]*Следующий набег можно звать с \d\d:\d\d/);
  assertMatch(e.message, /🔰 Игрок703\]: \d+/);
  assert(!kbPayloads(e).some((p) => p.a === "rh"), "бить больше нечем");
  const now = await get(t, A);
  assert(now.gold > gold);
  assertEquals([await sparks(t, A), await sparks(t, N)], [1, 1]);
  await t.bot.remindSweep();
  await t.press(A, hits[0], CHAT); // старая копия карточки
  assertMatch(t.vk.last("messages.edit").message, /Набег окончен/);
  assertEquals((await get(t, A)).gold, now.gold, "второй раз не платим");
  await t.db.close();
});

Deno.test("набег: никто не бил - коротко; зависший больше суток закрывается молча; карточку удалили - пишем только бойцам", async () => {
  const t = await makeBot();
  await bottom(t, N, "raid");
  t.advance(RAID.minutes * MIN);
  t.vk.reset();
  await t.bot.remindSweep();
  assertEquals(t.vk.sent().length, 1);
  assertMatch(t.vk.last("messages.edit").message, /прошёл мимо/);
  assert(!/Кто бил/.test(t.vk.last("messages.edit").message));
  t.advance(RAID.gapMin * MIN);
  await bottom(t, N, "raid");
  await t.press(N, kbPayloads(t.vk.last())[0], CHAT);
  t.advance(26 * 60 * MIN);
  t.vk.reset();
  await t.bot.remindSweep();
  assertEquals(t.vk.sent().length, 0);
  assertEquals((await row(t)).status, "gone");
  await bottom(t, N, "raid");
  await t.db.query("delete from eltar.chat_cards");
  t.advance(RAID.minutes * MIN);
  t.vk.reset();
  await t.bot.remindSweep();
  assertEquals(t.vk.sent().length, 0, "без бойцов и карточки говорить не о чем");
  await t.db.close();
});

Deno.test("набег: сила врага по числу пришедших, побеждают и один, и десять", async () => {
  const t = await makeBot({ seed: 7 });
  const run = async (levels: number[], peer: number) => {
    const us = levels.map((_, i) => peer % 1000 * 100 + i + 1);
    for (const [i, u] of us.entries()) {
      if (!levels[i]) continue;
      await hero(t, u);
      await t.db.query(`update eltar.players set level = ${levels[i]} where id = ${u}`);
    }
    await t.press(us[0] ?? 1, { a: "ck", k: "raid" }, peer);
    const hits = kbPayloads(t.vk.last()), from = t.now();
    let n = 0;
    for (let round = 0; round < 80; round++) {
      for (const u of us) {
        const r = (await t.db.query<any>(`select * from eltar.chat_raids where peer_id = ${peer}`)).rows[0];
        if (r.status !== "active") return { r, each: n / us.length, min: (t.now() - from) / MIN };
        const open = [0, 1, 2].filter((k) => !r.shut.includes(k));
        await t.press(u, hits[open[n % open.length]], peer);
        n++;
      }
      t.advance(30_000);
    }
    throw new Error("не победили");
  };
  let peer = CHAT + 10;
  for (const lv of [0, 30]) {
    for (const men of [1, 2, 3, 5, 10]) {
      const x = await run(Array(men).fill(lv), peer++), force = raidForce(lv ? { level: lv } as any : null);
      assertEquals(x.r.status, "won");
      assert(x.each >= 3 && x.each <= 14, `${men} чел., ур. ${lv}: ударов на человека ${x.each}`);
      assert(x.min <= 8, `${men} чел.: ${x.min} мин`);
      assert(Math.abs(x.r.max_hp - (RAID.first + (men - 1) * RAID.more) * force) <= men, `${men}: ${x.r.max_hp}`);
    }
  }
  await t.db.close();
});

Deno.test("набег: в одиночку награда меньше; новый защитник в конце боя врага не усиливает", async () => {
  const t = await makeBot();
  await hero(t, A);
  await bottom(t, A, "raid");
  const hits = kbPayloads(t.vk.last());
  await t.press(A, hits[0], CHAT);
  const max = (await row(t)).max_hp;
  t.advance((RAID.minutes - 4) * MIN);
  await t.press(N, hits[0], CHAT);
  assertEquals((await row(t)).max_hp, max);
  t.advance(60_000 * 3 + (RAID.gapMin + 5) * MIN);
  await bottom(t, A, "raid");
  const h2 = kbPayloads(t.vk.last());
  await t.press(A, h2[0], CHAT);
  await t.db.query("update eltar.chat_raids set hp = 1 where status = 'active'");
  t.advance(RAID.cdSec * 1000);
  const before = await sparks(t, A);
  await t.press(A, h2[0], CHAT);
  assertMatch(t.vk.sent().at(-1)!, /Победа в одиночку/);
  assertEquals(await sparks(t, A) - before, 2);
  await t.db.close();
});

Deno.test("клад: без героя находки идут искрами беседы, попытки те же", async () => {
  const t = await makeBot();
  await bottom(t, N, "dig");
  assertMatch(t.vk.last().message, /Герой не нужен/);
  await t.db.query(`update eltar.chat_digs set cells = 'CHXEEEETO'`);
  const id = kbPayloads(t.vk.last())[0].i, dig = (c: number, u = N) => t.press(u, { a: "dg", i: id, c }, CHAT);
  await dig(0);
  assertMatch(t.vk.last("messages.edit").message, /Игрок703 находит монеты: \+2 🎇/);
  await dig(2);
  assertMatch(t.vk.last("messages.edit").message, /Игрок703: старая ловушка/);
  await dig(1);
  await dig(8);
  assertMatch(snack(t), /попытки кончились/);
  await dig(7, 704);
  assertMatch(t.vk.last("messages.edit").message, /Игрок704 находит клад![\s\S]*\+10 🎇/);
  assertEquals([await sparks(t, N), await sparks(t, 704)], [3, 10]);
  await t.db.close();
});

Deno.test("скрытый из топов играет в беседе первым: ответ приходит, строки про лучшую добычу нет", async () => {
  const t = await makeBot();
  await hero(t, A);
  await hero(t, B);
  await t.db.query("insert into eltar.ghosts (id) values ($1)", [A]);
  for (const k of ["prey", "hunt", "prey", "raid", "race", "dig", "fort"]) {
    t.vk.reset();
    await bottom(t, A, k);
    assert(t.vk.sent().length || t.vk.calls.length, k);
    assert(!/undefined|null|NaN/.test(JSON.stringify(t.vk.calls.map((c) => c.params.message ?? ""))), k);
    if (k === "hunt") assert(/выходит на охоту/.test(t.vk.last().message) && !/добыча дня/.test(t.vk.last().message));
  }
  await bottom(t, B, "hunt");
  assertMatch(t.vk.last().message, /Это лучшая добыча дня/);
  await t.db.close();
});
