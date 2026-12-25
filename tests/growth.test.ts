// Рост: очередь рассылок, копии, метки рекламы, письма ушедшим, первые минуты, мастер беседы, награда за беседу, карточка.
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { comebackDue } from "../supabase/functions/eltar/comeback.ts";
import { newPlayerData, Player } from "../supabase/functions/eltar/engine.ts";
import { drain, sendTo } from "../supabase/functions/eltar/outbox.ts";
import { parseRef } from "../supabase/functions/eltar/sources.ts";
import { kbPayloads, makeBot, offers } from "./harness.ts";

const A = 910, B = 911, CHAT = 2000000050;
type T = Awaited<ReturnType<typeof makeBot>>;
const hero = async (t: T, u: number, c = "warrior") => {
  await t.press(u, { a: "cls", c });
  await t.press(u, { a: "nmK" });
};
const get = async (t: T, u: number) => (await t.store.getPlayer(u))!;
const shown = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
const add = (t: T, n: number, from: number, sql = "") =>
  t.db.query(`insert into eltar.players (id, name, cls, level, gold, data${sql ? ", last_seen" : ""}) select g, 'Г'||g, 'mage', 5, 0, $1::jsonb${sql ? `, ${sql}` : ""} from generate_series(${from}, ${from + n - 1}) g`,
    [JSON.stringify({ ...newPlayerData(t.now()), kbv: KB_VER })]);

Deno.test("рассылка: сотнями, один раз каждому, закрывшие личку помечены, сбой ВК не теряет часть", async () => {
  const t = await makeBot();
  await add(t, 350, 10_000);
  t.vk.blocked = new Set([10_005, 10_340]);
  const ids = Array.from({ length: 350 }, (_, i) => 10_000 + i);
  const before = t.vk.requests;
  assertEquals(await sendTo(t.vk, t.store, [...ids, 10_001], "Всем привет"), 348);
  assertEquals(t.vk.requests - before, 4, "четыре обращения вместо 350");
  const got = t.vk.calls.filter((c) => c.params.message === "Всем привет").map((c) => c.params.peer_id);
  assertEquals([got.length, new Set(got).size], [350, 350]);
  assertEquals([(await get(t, 10_005)).data.nb, (await get(t, 10_006)).data.nb], [true, undefined]);
  // ВК отверг часть: она остаётся в очереди и уходит со второй попытки
  const call = t.vk.call.bind(t.vk);
  let fail = true;
  t.vk.call = ((m: string, p: Record<string, unknown>) => fail && m === "messages.send" ? (fail = false, Promise.reject(new Error("VK 10: Internal"))) : call(m, p)) as typeof t.vk.call;
  await t.store.outAdd("Второе", ids.slice(0, 20), 100);
  assertEquals((await drain(t.vk, t.store)).sent, 0);
  assertEquals((await drain(t.vk, t.store)).sent, 19);
  assertEquals((await drain(t.vk, t.store)).parts, 0);
  await t.db.close();
});

Deno.test("рассылка админа больше 100: отвечает сразу, уходит из очереди", async () => {
  const t = await makeBot({ admins: [A], owner: A });
  await hero(t, A);
  await add(t, 150, 20_000);
  await t.msg(A, "adm-рассылка Праздник");
  await t.press(A, kbPayloads(t.vk.last()).find((p) => p.a === "bcY")!);
  assertMatch(t.vk.last("messages.edit").message, /Рассылка пошла: 151/);
  assertEquals(t.vk.calls.filter((c) => c.params.message === "Праздник").length, 151);
  await t.db.close();
});

Deno.test("ночная копия: только изменившиеся, последняя копия не пропадает, аукцион и стройки внутри", async () => {
  const t = await makeBot();
  await add(t, 3, 30_000);
  const run = async () => ((await t.db.query("select eltar.g_backup() r")).rows[0] as any).r;
  assertEquals((await run()).players, 3);
  await t.db.query("update eltar.players_backup set day = day - 20; update eltar.chats_backup set day = day - 20;".split(";")[0]);
  assertEquals((await run()).players, 0, "ничего не менялось");
  await t.db.query("update eltar.players set gold = 5 where id = 30001");
  assertEquals((await run()).players, 1);
  const n = (await t.db.query("select id::int, count(*)::int n from eltar.players_backup group by id order by id")).rows;
  assertEquals(n, [{ id: 30000, n: 1 }, { id: 30001, n: 2 }, { id: 30002, n: 1 }]);
  const tbl = (await t.db.query("select tbl from eltar.tables_backup order by tbl")).rows.map((x: any) => x.tbl);
  assert(["auctions", "builds", "guilds", "treasury"].every((x) => tbl.includes(x)));
  await t.db.close();
});

Deno.test("метки рекламы: разбор, запись при первом входе, отчёт и ссылка", async () => {
  assertEquals([parseRef("r12"), parseRef("indi"), parseRef("r12-indi"), parseRef("'; drop"), parseRef("r12-card")],
    [{ num: 12, src: "friends" }, { src: "indi" }, { num: 12, src: "indi" }, {}, { num: 12, src: "card" }]);
  const t = await makeBot({ admins: [A], owner: A });
  await hero(t, A);
  const num = (await get(t, A)).num;
  await t.msg(B, "Начать", { ref: `r${num}-indi` });
  await t.msg(B, "Начать", { ref: "other" });
  await hero(t, B);
  await t.msg(912, "Начать", { ref: "indi" });
  assertEquals((await t.store.refGet(B))?.inviter, A);
  await t.msg(A, "adm-источники");
  assertMatch(shown(t).message, /📌 indi\n\s+открыли бота: 2\n\s+создали героя: 1 \(50%\)/);
  assert(!/other/.test(shown(t).message), "первая метка главная");
  await t.msg(A, "adm-ссылка Forum я");
  assertMatch(shown(t).message, new RegExp(`ref=r${num}-forum`));
  await t.msg(A, "adm-сводка");
  assertMatch(shown(t).message, /Откуда пришли/);
  await t.db.close();
});

Deno.test("письма ушедшим: одно через день, одно через неделю, гостинец один раз", async () => {
  const H = 3_600_000, now = Date.UTC(2026, 11, 20, 12);
  const p = { id: 1, name: "Х", level: 3, data: newPlayerData(now) } as unknown as Player;
  assertEquals([5, 30, 100, 150, 200, 320].map((h) => comebackDue(p, now - h * H, now) as number), [0, 1, 1, 0, 2, 0]);
  const t = await makeBot({ start: Date.UTC(2026, 11, 15, 12) }); // днём по Москве
  await hero(t, A);
  const seen = async (h: number) => {
    const at = new Date(Date.now() - h * H);
    await t.db.query("update eltar.players set last_seen = $1 where id = $2", [at.toISOString(), A]);
    // часы бота и базы в тесте разные: подгоняем часы бота
    t.advance(Date.now() - t.now());
    const m = new Date(t.now() + 3 * H).getUTCHours();
    if (m < 10 || m > 21) t.advance(((12 - m + 24) % 24) * H);
  };
  await seen(30);
  t.vk.reset();
  await t.bot.tick();
  const letters = () => t.vk.calls.filter((c) => /Гостинец/.test(c.params.message ?? ""));
  assertEquals(letters().length, 1);
  await t.bot.tick();
  assertEquals(letters().length, 1, "второй раз за тот же уход не пишем");
  const g = await get(t, A);
  await t.press(A, { a: "rtG" });
  const g2 = await get(t, A);
  assert(g2.gold > g.gold && g2.data.potions.small === g.data.potions.small + 2);
  await t.press(A, { a: "rtG" });
  assertEquals((await get(t, A)).gold, g2.gold);
  await t.db.query("update eltar.players set data = jsonb_set(data, '{rt,t}', '[0,0]') where id = $1", [A]);
  await t.db.query("update eltar.players set last_seen = now() - interval '8 days' where id = $1", [A]);
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(letters().length, 2);
  assertMatch(letters()[1].params.message, /5 💎[\s\S]*Больше напоминать не будем/);
  await t.msg(A, "уведомления выкл");
  await t.db.close();
});

Deno.test("напоминания доходят до всех, даже если героев много", async () => {
  const t = await makeBot({ start: Date.now() });
  const m = new Date(t.now() + 3 * 3_600_000).getUTCHours();
  if (m < 10 || m > 21) t.advance(((12 - m + 24) % 24) * 3_600_000);
  await add(t, 700, 40_000);
  await t.db.query("update eltar.players set data = data || jsonb_build_object('gather', jsonb_build_object('kind','ore','start',0,'end',1))");
  t.vk.reset();
  await t.bot.tick();
  const got = new Set(t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.peer_id));
  assertEquals(got.size, 700);
  await t.db.close();
});

Deno.test("первые минуты: замах в первом бою, победа, редкое оружие, разделы открываются постепенно", async () => {
  for (const c of ["warrior", "mage", "rogue", "paladin", "necro", "ranger", "berserk", "druid"]) {
    const t = await makeBot({ seed: c.length });
    await hero(t, A, c);
    await t.press(A, { a: "go", l: 1 });
    assertMatch(shown(t).message, /Ваш первый бой/);
    await t.press(A, { a: "act", x: "hit" });
    if ((await get(t, A)).data.battle) {
      assertMatch(shown(t).message, /Враг замахнулся/);
      await t.press(A, { a: "act", x: "guard" });
      for (let i = 0; i < 12 && (await get(t, A)).data.battle; i++) await t.press(A, { a: "act", x: "hit" });
    }
    const p = await get(t, A);
    assertEquals(p.data.wins, 1, `${c}: первый бой выигран`);
    await t.press(A, { a: "tut", i: 0 });
    const w = (await get(t, A)).data.inv.find((x) => x.slot === "weapon" && x.rarity === 2);
    assert(w, `${c}: редкое оружие`);
    await t.db.close();
  }
  const t = await makeBot();
  await hero(t, A);
  await t.press(A, { a: "cat", c: "gear" });
  assert(!offers(t).some((p) => p.a === "auc" || p.a === "forge"));
  assertMatch(shown(t).message, /🔓 С 2 уровня:\n\s+⚒ Кузница/);
  assert(!/Аукцион/.test(shown(t).message));
  await t.db.query("update eltar.players set level = 9 where id = $1", [A]);
  await t.press(A, { a: "cat", c: "gear" });
  assert(offers(t).some((p) => p.a === "auc"));
  await t.db.close();
});

Deno.test("мастер беседы: всё в личке, беседа видит только итог; чужим нельзя", async () => {
  const t = await makeBot();
  const to = (peer: number) => t.vk.out().filter((x) => x.peer_id === peer);
  t.vk.botIsAdmin = false;
  await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -777 } });
  assertMatch(to(A).at(-1)!.message, /Шаг 1 из 3/);
  assert(!to(CHAT).some((x) => /Шаг/i.test(x.message)), "мастер живёт в личке");
  t.vk.botIsAdmin = true;
  t.vk.chatAdmins = [A];
  await t.press(B, { a: "cw", k: "all", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).antilink, false);
  await t.press(A, { a: "cw", k: "chk", c: CHAT });
  assertMatch(shown(t).message, /Шаг 2 из 3/);
  await t.press(A, { a: "cw", k: "ord", c: CHAT });
  assertMatch(shown(t).message, /«Порядок» включён[\s\S]*Шаг 3/);
  assertMatch(to(CHAT).at(-1)!.message, /^✅ Беседа настроена/);
  let c = await t.store.chat(CHAT);
  assertEquals([c.antilink, c.antimat, c.antiflood, c.antibots], [true, true, true, true]);
  await t.press(A, { a: "cw", k: "fun", c: CHAT });
  c = await t.store.chat(CHAT);
  assertEquals([c.antilink, c.antimat, c.antiflood, c.antibots], [false, false, false, false]);
  assertEquals(kbPayloads(to(CHAT).at(-1)!).length, 4, "вместе с итогом пришли кнопки");
  await t.press(A, kbPayloads(shown(t))[0]);
  assertMatch(to(CHAT).at(-1)!.message, /Набег на беседу/);
  assertMatch(shown(t).message, /Набег начался/);
  // кнопка мастера прошлых версий осталась в беседе
  await t.press(A, { a: "cw", k: "chk" }, CHAT);
  assertMatch(to(A).at(-1)!.message, /Шаг 2 из 3/);
  await t.db.close();
});

Deno.test("мастер беседы: личка закрыта - ссылка в беседе; без прав игры включает только позвавший", async () => {
  const t = await makeBot();
  t.vk.botIsAdmin = false;
  t.vk.blocked.add(A);
  await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -777 } });
  await t.press(A, { a: "knA" }, CHAT);
  assertMatch(JSON.stringify(t.vk.last().keyboard), new RegExp(`ref=nast_${CHAT - 2_000_000_000}`));
  t.vk.blocked.clear();
  await t.msg(A, "Начать", { ref: `nast_${CHAT - 2_000_000_000}` });
  assertMatch(t.vk.out().filter((x) => x.peer_id === A).map((x) => x.message).join("\n"), /Шаг 1 из 3/);
  await t.msg(B, "Начать", { ref: `nast_${CHAT - 2_000_000_000}` });
  assert(!t.vk.out().some((x) => x.peer_id === B && /Настроим/.test(x.message)), "чужому по номеру беседы ничего не видно");
  const n = () => t.vk.out().filter((x) => x.peer_id === CHAT && /Беседа настроена/.test(x.message)).length;
  await t.press(B, { a: "cw", k: "fun", c: CHAT });
  assertEquals(n(), 0);
  await t.press(A, { a: "cw", k: "ord", c: CHAT });
  assertEquals(n(), 0, "для модерации нужны права");
  await t.press(A, { a: "cw", k: "fun", c: CHAT });
  assertEquals(n(), 1);
  await t.db.close();
});

Deno.test("админ беседы: назначенного только что бот узнаёт сразу, ответы для админов в личке", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  const say = (u: number, x: string) => t.msg(u, `Эль, ${x}`, { peer_id: CHAT });
  const to = (peer: number) => t.vk.out().filter((x) => x.peer_id === peer).at(-1)!.message;
  await say(B, "журнал");
  assertMatch(to(CHAT), /для администраторов/);
  t.vk.chatAdmins = [A, B];
  const now = Date.now;
  Date.now = () => now() + 20_000;
  try {
    await say(B, "журнал");
  } finally {
    Date.now = now;
  }
  assertEquals(to(CHAT), "🔒 Ответил вам в личку.");
  assertMatch(to(B), /^🔒 Беседа/);
  t.vk.blocked.add(A);
  await say(A, "банлист");
  assertMatch(to(CHAT), /напишите «начать»/);
  await t.db.close();
});

Deno.test("награда за беседу: живая, с чужими героями, один раз, герой только для одной беседы", async () => {
  const t = await makeBot();
  await hero(t, A);
  await add(t, 5, 50_000);
  t.vk.chatAdmins = [A];
  const invite = (peer: number) => t.msg(A, "", { peer_id: peer, action: { type: "chat_invite_user", member_id: -777 } });
  await invite(CHAT);
  const act = (peer: number, ids: number[], day: number) =>
    Promise.all(ids.map((u) => t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values ($1,$2,current_date - $3::int,3) on conflict do nothing", [peer, u, day])));
  const five = [0, 1, 2, 3, 4].map((x) => 50_000 + x);
  const gems = async () => (await get(t, A)).gems;
  const g0 = await gems();
  await act(CHAT, five, 1);
  await t.bot.tick();
  assertEquals(await gems(), g0, "одного дня мало");
  await act(CHAT, [...five.slice(0, 4), A], 0);
  await t.bot.tick();
  assertEquals(await gems(), g0, "сам себя не считаем");
  await act(CHAT, five, 0);
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(await gems(), g0 + 50);
  assert(t.vk.sent().some((x) => /ожила/.test(x)));
  await invite(CHAT + 1);
  await act(CHAT + 1, five, 0);
  await act(CHAT + 1, five, 1);
  await t.bot.tick();
  assertEquals(await gems(), g0 + 50, "те же люди во второй беседе не считаются");
  await t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values ($1,$2,current_date,3)", [CHAT + 2, A]);
  await invite(CHAT + 2);
  assertEquals(await t.store.chatInvitesOf(A), { all: 2, paid: 1 }, "бот там уже был");
  await t.db.close();
});

Deno.test("победная карточка: только свои трофеи, картинка и приглашение", async () => {
  const t = await makeBot();
  await hero(t, A);
  await t.press(A, { a: "brg", k: "b", x: "treant" });
  assert(!t.vk.sent().some((x) => /Играй со мной/.test(x)));
  await t.db.query("update eltar.players set data = data || '{\"bk\":{\"treant\":1},\"ach\":[\"treant\"]}' where id = $1", [A]);
  for (const [k, x, re] of [["b", "treant", /Древ/], ["t", "treant", /Гроза Древня/]] as const) {
    await t.press(A, { a: "brg", k, x });
    assertMatch(shown(t).message, re);
    assertMatch(shown(t).message, /ref=r\d+-card/);
    assert(shown(t).attachment);
  }
  await t.db.close();
});

Deno.test("плитки меню группы: ссылка из обсуждения открывает свой раздел", async () => {
  const t = await makeBot();
  await hero(t, A);
  const go = async (u: number, ref: string, text = "Начать") => { t.vk.reset(); t.advance(6000); await t.msg(u, text, { ref }); return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n"); };
  for (const [ref, re] of [["beseda", /Добавить в чат/], ["rp", /рп обнять/], ["dosug", /[Дд]осуг/], ["komandy", /[Кк]оманды/], ["boss", /босс/i], ["saga", /фонар/], ["igrat", /./]] as [string, RegExp][]) {
    assertMatch(await go(A, ref), re, ref);
    assertMatch(await go(930 + ref.length * 7, ref, "привет!"), ["komandy", "boss", "igrat"].includes(ref) ? /Кем вы войдёте/ : re, ref);
  }
  // своя команда важнее метки
  assertMatch(await go(A, "rp", "сумка"), /[Сс]умка/);
  await t.db.close();
});
