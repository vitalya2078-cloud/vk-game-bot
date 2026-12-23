// Игры беседы: набег, охота, клад, застава. Связь с героями, дневные нормы, гонки, чужие и старые кнопки.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { DIG, digCells, digHint, fortLevel, HUNT, RAID, raidDamage } from "../supabase/functions/eltar/chatgames.ts";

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
  const other = { ...hits[0] };
  await t.press(A, other, CHAT + 1); // кнопка из чужой беседы
  assertMatch(snack(t), /закончился/);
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
  assertMatch(t.vk.last("messages.edit").message, /Не удержали/);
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
  await dig(N, 5);
  assertMatch(snack(t), /нужен герой/);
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
  const hello = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assertEquals(kbPayloads(hello).map((p) => p.k), ["raid", "hunt", "race", "dig", "dun", "shadow", "words", "war", "pet", "fort", "hero", "prd", "menu"]);
  assertEquals(hello.keyboard.inline, false);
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
