// Все беседы (мир, письма, ответы), казна беседы и ивенты союза.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { parseRes } from "../supabase/functions/eltar/bank.ts";
import { UEV } from "../supabase/functions/eltar/uevents.ts";

const C1 = 2_000_000_091, C2 = 2_000_000_092, C3 = 2_000_000_093, ADMIN = 2001, U = 2002, V = 2003;
type T = Awaited<ReturnType<typeof makeBot>>;
let n = 100;
const say = (t: T, u: number, text: string, peer: number, extra: Record<string, unknown> = {}) => t.msg(u, text, { peer_id: peer, conversation_message_id: ++n, ...extra });
const to = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => c.params);
const last = (t: T) => String(t.vk.last().message);

async function setup(heroes: number[] = []) {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  for (const [c, name] of [[C1, "Таверна"], [C2, "Замок"], [C3, "Порт"]] as const) {
    t.vk.titles.set(c, name);
    await say(t, ADMIN, "привет всем", c);
  }
  for (const u of heroes) {
    await t.press(u, { a: "cls", c: "warrior" });
    await t.db.query("update eltar.players set level = 20, gold = 10000, data = jsonb_set(data, '{mats}', '{\"ore\":50,\"herb\":50}') where id = $1", [u]);
    await say(t, u, "я тут", C1);
  }
  t.vk.reset();
  return t;
}
async function unite(t: T) {
  await say(t, ADMIN, "Эль, союз создать Северный ветер", C1);
  await say(t, ADMIN, "Эль, союз код", C1);
  await say(t, ADMIN, `Эль, союз вступить ${last(t).match(/вступить (\S+)/)![1]}`, C2);
  t.vk.reset();
}
const bank = async (t: T, c: number) => { const b = await t.store.bankView(c); return [b.gold, b.herb, b.ore]; };

Deno.test("ресурсы из текста", () => {
  assertEquals(parseRes("500"), { n: 500, res: "gold" });
  assertEquals(parseRes("20 руды"), { n: 20, res: "ore" });
  assertEquals(parseRes("7 трав"), { n: 7, res: "herb" });
  for (const x of ["0", "-5", "1.5", "5 алмазов", "все"]) assertEquals(parseRes(x), null);
});

Deno.test("мир: всем беседам без союза, пауза, выключение, блок, ответ и письмо", async () => {
  const t = await setup();
  await say(t, U, "мир вашему дому", C1);
  assertEquals(t.vk.sent().length, 0, "обычный разговор");
  await say(t, U, "Эль, мир", C1);
  assertMatch(last(t), /наш номер 91[\s\S]*92\. Замок[\s\S]*93\. Порт/);
  await say(t, ADMIN, "Эль, почта блок 91", C3);
  await say(t, U, "Эль, мир Привет всем!", C1);
  assertMatch(to(t, C2).at(-1)!.message, /^🌍 Игрок2002, «Таверна» \(№91\)\n\nПривет всем!$/);
  assert(!to(t, C3).some((p) => /Привет всем/.test(p.message)), "заблокировали нашу беседу");
  const copy = t.vk.cmid - 1;
  await say(t, U, "Эль, мир ещё", C1);
  assertMatch(last(t), /раз в 10 минут/);
  await say(t, V, "ответ и вам", C2, { reply_message: { from_id: -777, conversation_message_id: copy } });
  assertMatch(to(t, C1).find((p) => /и вам/.test(p.message))!.message, /^↩ Игрок2003, «Замок»/);
  await say(t, ADMIN, "Эль, мир выкл", C2);
  t.advance(700_000);
  await say(t, U, "Эль, мир снова", C1);
  assertMatch(last(t), /Не дошло|нет/);
  await say(t, U, "Эль, мир тест", C2);
  assertMatch(last(t), /в этой беседе выключен/);
  // пересылка в беседу вне союза
  await say(t, ADMIN, "Эль, переслать 92", C1, { reply_message: { from_id: V, conversation_message_id: 55, text: "фото" } });
  assertEquals(to(t, C2).at(-1)!.forward, { peer_id: C1, conversation_message_ids: [55] });
  await say(t, ADMIN, "Эль, переслать 93", C1, { reply_message: { from_id: V, conversation_message_id: 55, text: "фото" } });
  assertMatch(last(t), /не принимает/);
  await t.db.close();
});

Deno.test("казна: вклад с лимитом, передача с возвратом, раздача, застава", async () => {
  const t = await setup([ADMIN, U, V]);
  await say(t, U, "казна положить 20000", C1);
  assertMatch(last(t), /Не хватает: у вас 10/);
  await say(t, U, "казна положить 3000", C1);
  await say(t, U, "казна положить 1001", C1);
  assertMatch(last(t), /ещё 1.000 🪙/);
  await say(t, U, "казна положить 30 руды", C1);
  await say(t, U, "казна положить 11 руды", C1);
  assertMatch(last(t), /ещё 10 ⛏/);
  assertEquals(await bank(t, C1), [3000, 0, 30]);
  const p = (await t.store.getPlayer(U))!;
  assertEquals([p.gold, p.data.mats.ore], [7000, 20]);
  await say(t, U, "казна передать 92 100", C1);
  assertMatch(last(t), /для администраторов/);
  await say(t, ADMIN, "казна передать 92 9000", C1);
  assertMatch(last(t), /В казне нет/);
  await say(t, ADMIN, "казна передать 99 100", C1);
  assertMatch(last(t), /с таким номером/);
  await say(t, ADMIN, "казна передать 92 1000", C1);
  await say(t, ADMIN, "казна передать 92 30 руды", C1);
  assertMatch(to(t, C2).at(-1)!.message, /«Таверна» \(№91\) передаёт нашей казне 30 ⛏/);
  assertEquals([await bank(t, C1), await bank(t, C2)], [[2000, 0, 0], [1000, 0, 30]]);
  await say(t, ADMIN, "казна раздать 1000", C1);
  assertMatch(last(t), /раздаёт 999 🪙[\s\S]*Каждому: 333/);
  assertEquals((await t.store.getPlayer(U))!.gold, 7333);
  await say(t, ADMIN, "казна раздать 900", C2);
  assertMatch(last(t), /хотя бы 3 героя/);
  await say(t, ADMIN, "казна застава 1000", C1);
  assertMatch(last(t), /\+10 опыта[\s\S]*2 уровня/);
  assertEquals(await bank(t, C1), [1, 0, 0]);
  await say(t, U, "казна", C1);
  assertMatch(last(t), /Последнее:[\s\S]*в заставу/);
  await t.db.close();
});

Deno.test("нашествие: приходит во все беседы, бьют из обеих, награды и казна один раз", async () => {
  const t = await setup([U, V]);
  await say(t, ADMIN, "ивент нашествие", C1);
  assertMatch(last(t), /не в союзе/);
  await unite(t);
  await say(t, U, "Эль, ивент нашествие", C1);
  assertMatch(last(t), /для администраторов/);
  await say(t, ADMIN, "Эль, ивент нашествие", C1);
  const card = to(t, C2).at(-1)!;
  assertMatch(card.message, /Нашествие на союз[\s\S]*Урон бесед/);
  const hit = kbPayloads(card).find((p) => p.a === "uh")!;
  await say(t, ADMIN, "Эль, ивент состязание", C2);
  assertMatch(last(t), /уже идёт/);
  t.vk.reset();
  await t.press(U, hit, C1);
  // удар виден и там, где не били: правится та же карточка, новых сообщений нет
  const hp1 = (await t.store.uevGet(C1, t.now()))!.hp;
  const edits = (c: number) => t.vk.calls.filter((x) => x.method === "messages.edit" && x.params.peer_id === c).map((x) => x.params);
  assertEquals([edits(C1).length, edits(C2).length, to(t, C2).length], [1, 1, 0]);
  assertMatch(edits(C2)[0].message, /из «Таверна» наносит/);
  assert(edits(C2)[0].message.replace(/\D/g, "").includes(String(hp1)));
  await t.press(V, hit, C2);
  assertMatch(edits(C1).at(-1)!.message, /из «Замок» наносит/);
  // два удара сразу: в обеих беседах остаётся последнее здоровье
  t.advance(21_000);
  await Promise.all([t.press(U, hit, C1), t.press(V, hit, C2)]);
  const hp2 = (await t.store.uevGet(C1, t.now()))!.hp;
  for (const c of [C1, C2]) assert(edits(c).at(-1)!.message.replace(/\D/g, "").includes(String(hp2)), "свежее здоровье");
  const e = (await t.store.uevGet(C1, t.now()))!;
  assertEquals(e.hits.length, 2);
  assert(e.chats.every((c) => c.pts > 0));
  await t.press(U, hit, C3);
  assert((await t.store.uevGet(C1, t.now()))!.hits.length === 2, "чужая беседа не бьёт");
  await t.press(U, hit, C1); // пауза между ударами
  assertEquals((await t.store.uevGet(C1, t.now()))!.hp, e.hp);
  await t.db.query("update eltar.chat_uevents set hp = 1");
  t.advance(21_000);
  t.vk.reset();
  const gold = (await t.store.getPlayer(V))!.gold;
  await t.press(U, hit, C1);
  for (const c of [C1, C2]) assertMatch(to(t, c).at(-1)!.message, /отбил нашествие![\s\S]*в казну/);
  assert((await t.store.getPlayer(V))!.gold > gold);
  assertEquals((await bank(t, C1))[0] + (await bank(t, C2))[0], UEV.raid.best + UEV.raid.bank);
  await t.press(V, hit, C2);
  assertEquals((await bank(t, C1))[0] + (await bank(t, C2))[0], UEV.raid.best + UEV.raid.bank);
  await say(t, ADMIN, "Эль, ивент нашествие", C2);
  assertMatch(last(t), /Следующий через/);
  await t.db.close();
});

Deno.test("состязание: очки игр, итоги по расписанию, призы в казну", async () => {
  const t = await setup([U]);
  await unite(t);
  await t.press(ADMIN, { a: "ue", k: "race" }, C1);
  assertMatch(to(t, C2).at(-1)!.message, /Состязание союза «Северный ветер» началось/);
  await t.store.fortAdd(C2, 12, 0, t.now());
  await t.store.fortAdd(C1, 3, 0, t.now());
  await t.store.bankEvent(C1, 5000, "2026-01-01", t.now());
  await say(t, ADMIN, "казна застава 5000", C1); // купленный опыт очков не даёт
  await say(t, U, "ивент", C1);
  assertMatch(last(t), /🥇 Замок: 12 очк\.\n🥈 Таверна: 3 очк\./);
  assertEquals(await t.bot.uevents.sweep(), 0);
  t.advance(24 * 3_600_000 + 1000);
  t.vk.reset();
  assertEquals(await t.bot.uevents.sweep(), 1);
  assertMatch(to(t, C1).at(-1)!.message, /завершено![\s\S]*Замок: 12 очк\.\n +\+2.000 🪙 в казну/);
  assertEquals([(await bank(t, C1))[0], (await bank(t, C2))[0]], [0, 2000]);
  assertEquals(await t.bot.uevents.sweep(), 0);
  // меню союза: казна, ивент, мир
  await t.press(U, { a: "cmA", t: "more", k: "union" }, C1);
  assertEquals(kbPayloads(t.vk.last()).filter((p) => p.a === "ue").map((p) => p.k), ["bank", "event", "world"]);
  for (const k of ["bank", "event", "world"]) {
    await t.press(U, { a: "ue", k }, C1);
    assertMatch(last(t), /Казна|Ивенты союза|Все беседы/);
  }
  await t.db.close();
});

Deno.test("ночная копия: герои и казна бесед", async () => {
  const t = await setup([U]);
  await say(t, U, "казна положить 500", C1);
  const r = (await t.db.query<{ r: { players: number; chats: number } }>("select eltar.g_backup() r")).rows[0].r;
  assertEquals([r.players, r.chats], [1, 3]);
  const b = (await t.db.query<{ g: string }>("select row->>'bank_gold' g from eltar.chats_backup where peer_id = $1", [C1])).rows;
  assertEquals(b, [{ g: "500" }]);
  await t.db.query("select eltar.g_backup()"); // повтор за тот же день заменяет копию
  await t.db.close();
});
