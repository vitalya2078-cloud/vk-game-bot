// Тайный Санта с пожеланиями, снежки, новогодний босс, награда за живую беседу, открытка, проверка беседы, интересы, помощник.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { BACKS, likesOf } from "../supabase/functions/eltar/pals.ts";
import { hitsOf, NY_BOSS, nyWindow } from "../supabase/functions/eltar/world.ts";
import { santaNight } from "../supabase/functions/eltar/salon.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { snowTime } from "../supabase/functions/eltar/winter.ts";

const CHAT = 2000000001, A = 981, B = 982, C = 983, D = 984, HOUR = 3_600_000, DAY = 24 * HOUR;
type T = Awaited<ReturnType<typeof makeBot>>;
const snack = (t: T) => JSON.stringify(t.vk.last("messages.sendMessageEventAnswer") ?? "");
const said = (t: T, peer = CHAT) => t.vk.out().filter((x: any) => String(x.peer_id ?? x.peer_ids) === String(peer)).map((x: any) => String(x.message));
const last = (t: T, peer = CHAT) => said(t, peer).at(-1) ?? "";
const reply = (u: number, text = "привет") => ({ reply_message: { from_id: u, text, conversation_message_id: 5 } });
const msk = (s: string) => Date.parse(`${s}:00+03:00`);
async function room(start: number, more: Record<string, unknown> = {}) {
  const t = await makeBot({ start, ...more } as any);
  t.vk.members = [A, B, C, D].map((id) => ({ id })); t.vk.chatAdmins = [A];
  for (const u of [A, B, C, D]) await t.msg(u, "привет", { peer_id: CHAT });
  return t;
}
const hero = async (t: T, u: number, name: string, cls = "warrior") => {
  await t.store.createPlayer(u, name, cls as "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0 } as any);
};

Deno.test("Тайный Санта: имена в личку, пожелания, 31 декабря всё открывается само", async () => {
  assert(santaNight(msk("2026-12-05T10:00")) && !santaNight(msk("2026-12-31T20:45")) && !santaNight(msk("2027-01-02T10:00")));
  const t = await room(msk("2026-12-28T12:00"));
  await t.msg(A, "Эль, тайный дед мороз", { peer_id: CHAT });
  const id = Number((await t.db.query<any>("select id from eltar.chat_tables where kind = 'santa'")).rows[0].id), st = async () => (await t.db.query<any>("select state from eltar.chat_tables where id = $1", [id])).rows[0].state;
  for (const u of [A, B, C]) await t.press(u, { a: "pt", x: "sj", i: id }, CHAT);
  t.vk.blocked = new Set([C]);
  await t.press(A, { a: "pt", x: "sd", i: id }, CHAT);
  const to = (await st()).to;
  assertMatch(last(t, A), new RegExp(`тайный друг: \\[id${to[A]}\\|`));
  assertMatch(said(t).join("\n"), new RegExp(`Написать в личку не вышло: \\[id${C}\\|`));
  // пожелание из лички
  await t.press(B, { a: "pt", x: "sm", i: id, c: CHAT }, B);
  assertMatch(last(t, B), /до 300 знаков/);
  await t.msg(B, "мало");
  assertMatch(last(t, B), /Коротко/);
  await t.msg(B, "Пусть в новом году всё получится с первого раза");
  assertMatch(last(t, B), /Пожелание спрятал/);
  assertEquals((await st()).w[B], "Пусть в новом году всё получится с первого раза");
  assert(!said(t).some((x) => /с первого раза/.test(x)));
  await t.press(D, { a: "pt", x: "sm", i: id, c: CHAT }, D);
  assertMatch(snack(t), /уже закончился/); // не участник
  // полдень: напоминание тем, кто не написал
  t.advance(msk("2026-12-31T12:05") - t.now());
  const n = said(t, B).length;
  await t.bot.tick();
  assertMatch(last(t, A), /пожелания от вас ещё нет/);
  assertEquals(said(t, B).filter((x) => /ещё нет/.test(x)).length, 0);
  assert(said(t, B).length >= n);
  t.advance(9 * HOUR);
  await t.bot.tick();
  assertMatch(said(t).find((x) => /Маски сняты/.test(x)) ?? "", /с первого раза/);
  await t.db.close();
});

Deno.test("Санта без жребия: 31 декабря в полдень бросаю сам", async () => {
  const t = await room(msk("2026-12-30T12:00"));
  await t.msg(A, "Эль, санта", { peer_id: CHAT });
  const id = Number((await t.db.query<any>("select id from eltar.chat_tables where kind = 'santa'")).rows[0].id);
  for (const u of [A, B, C]) await t.press(u, { a: "pt", x: "sj", i: id }, CHAT);
  t.advance(DAY + 60_000);
  await t.bot.tick();
  for (const u of [A, B, C]) assertMatch(last(t, u), /Ваш тайный друг/);
  await t.db.close();
});

Deno.test("Снежки: ответом, десять в день, итог в десять вечера", async () => {
  assert(snowTime(msk("2027-02-10T10:00")) && !snowTime(msk("2027-03-10T10:00")));
  const t = await room(msk("2026-12-26T12:00"));
  await t.msg(A, "Эль, снежок", { peer_id: CHAT, ...reply(A) });
  assertMatch(last(t), /умывание/);
  for (let i = 0; i < 10; i++) await t.msg(A, "снежок", { peer_id: CHAT, ...reply(B) });
  assertMatch(last(t), /последний снежок на сегодня: попаданий \d+ из 10/);
  await t.msg(A, "снежок", { peer_id: CHAT, ...reply(B) });
  assertMatch(last(t), /Руки замёрзли/);
  await t.msg(B, "кинуть снежок", { peer_id: CHAT, ...reply(A) });
  await t.msg(C, "снежок", { peer_id: CHAT, reply_message: { from_id: -777, text: "x", conversation_message_id: 6 } });
  assertMatch(last(t), /в сообщество/);
  await t.msg(C, "Эль, снежки", { peer_id: CHAT });
  assertMatch(last(t), /Снежки сегодня[\s\S]*из 10/);
  t.advance(10 * HOUR + 60_000);
  await t.bot.tick(); await t.bot.tick();
  assertEquals(said(t).filter((x) => /Итоги снежного боя/.test(x)).length, 1);
  assertMatch(said(t).find((x) => /Итоги снежного боя/.test(x))!, /Меткость дня[\s\S]*Всего брошено: 11/);
  // выключили в настройках
  await t.bot.chat.extra.setExt(CHAT, { snow: false });
  const n = said(t).length;
  await t.msg(D, "Эль, снежок", { peer_id: CHAT, ...reply(B) });
  assert(!said(t).slice(n).some((x) => /Итоги|попадает/.test(x)));
  await t.db.close();
});

Deno.test("Новогодний босс: приходит 30 декабря, бьют из беседы, титул за победу", async () => {
  const w = nyWindow(msk("2027-01-02T12:00"));
  assertEquals([w.year, w.from, w.to], [2026, msk("2026-12-30T10:00"), msk("2027-01-03T22:00")]);
  assertEquals(nyWindow(msk("2027-01-05T12:00")).year, 2027);
  assertEquals(hitsOf(NY_BOSS), 40);
  const t = await room(msk("2026-12-29T12:00"));
  await hero(t, A, "Анна"); await hero(t, B, "Борис", "mage");
  await t.db.exec("update eltar.players set level = 20"); await t.db.exec("update eltar.world_boss set ended_at = now(), rewarded = true");
  await t.bot.tick();
  const now = async () => (await t.db.query<any>("select key, ended_at, max_hp from eltar.world_boss order by id desc limit 1")).rows[0];
  const pre = await now();
  if (pre) assert(pre.key !== NY_BOSS); // за сутки до срока приходит обычный и уходит раньше
  await t.db.exec("update eltar.world_boss set ended_at = now(), rewarded = true");
  await t.db.exec(`insert into eltar.chat_activity (peer_id, user_id, day, msgs) values (${CHAT}, ${A}, '2026-12-29', 50) on conflict (peer_id, user_id, day) do update set msgs = 50`);
  t.advance(DAY);
  await t.bot.tick();
  assertEquals((await now()).key, NY_BOSS);
  await t.bot.tick();
  assertEquals(said(t).filter((x) => /Часохват/.test(x)).length, 1); // в беседу один раз
  const hit = kbPayloads(t.vk.out().filter((x: any) => /Часохват/.test(String(x.message)) && String(x.peer_id ?? x.peer_ids) === String(CHAT)).at(-1)).find((p: any) => p.k === "hit")!;
  await t.press(D, hit, CHAT);
  assertMatch(snack(t), /Нужен герой/);
  await t.press(A, hit, CHAT);
  assertMatch(snack(t), /Осталось атак: 39/);
  assertMatch(JSON.stringify(t.vk.calls.at(-1)) + last(t) + JSON.stringify(t.vk.last("messages.edit") ?? ""), /Урон нашей беседы/);
  // замки: до утра 31-го не ниже 60%, до полуночи 1 января не ниже 25%, атаки и энергия не сгорают
  assertMatch(last(t) + JSON.stringify(t.vk.last("messages.edit") ?? ""), /До 10 утра 31 декабря здоровье не упадёт ниже 60%/);
  const max = Number((await now()).max_hp), hp = async () => Number((await t.db.query<any>("select hp from eltar.world_boss order by id desc limit 1")).rows[0].hp);
  for (const [share, when, h] of [[0.6, /10 утра 31 декабря/, 24], [0.25, /полуночи 1 января/, 14]] as const) {
    const floor = Math.ceil(max * share);
    await t.db.exec(`update eltar.world_boss set hp = ${floor + 5} where ended_at is null`);
    await t.press(A, hit, CHAT);
    assertEquals(await hp(), floor);
    const e0 = (await t.store.getPlayer(A))!.data.energy, h0 = (await t.store.wbState(A))!.my_hits;
    await t.press(A, hit, CHAT);
    assertMatch(snack(t), when);
    assert(t.vk.last("messages.sendMessageEventAnswer").event_data.text.length <= 90);
    await t.press(A, { a: "wbH", n: 5 });
    await t.press(A, { a: "wb" });
    assertMatch(last(t) + JSON.stringify(t.vk.last("messages.edit") ?? ""), /Часы замерли/);
    assertEquals([await hp(), (await t.store.getPlayer(A))!.data.energy, (await t.store.wbState(A))!.my_hits], [floor, e0, h0]);
    t.advance(h * 3_600_000);
  }
  await t.db.exec("update eltar.world_boss set hp = 1 where ended_at is null");
  await t.press(B, hit, CHAT);
  assertMatch(snack(t), /Последний удар/);
  await t.bot.tick();
  assertEquals(said(t).filter((x) => /Место среди бесед: 1 из 1/.test(x)).length, 1);
  await t.press(A, { a: "wbC" });
  assert((await t.store.getPlayer(A))!.data.xt?.includes("noon"));
  await t.db.exec("update eltar.world_boss set ended_at = now() - interval '20 hours'");
  t.advance(DAY + 10 * 3_600_000); // днём: ночью боссы не приходят
  await t.bot.tick();
  assert((await now()).key !== NY_BOSS); // второй раз за праздник не приходит
  await t.db.close();
});

Deno.test("Награда за живую беседу: через неделю, бот админ, шестеро разных людей", async () => {
  const t = await makeBot({ start: Date.now() });
  await hero(t, A, "Анна");
  const g0 = (await t.store.getPlayer(A))!.gems, run = () => t.store.chatAlive({ people: 6, days: 3, msgs: 150, gems: 30, max: 5 });
  await t.db.exec(`insert into eltar.chats (peer_id, bot_admin) values (${CHAT}, false) on conflict do nothing; insert into eltar.chat_invites (peer_id, by_id, at) values (${CHAT}, ${A}, now() - interval '8 days');
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT}, u, current_date - d, 10 from generate_series(1001, 1006) u, generate_series(1, 3) d on conflict do nothing;`);
  assertEquals(await run(), []); // не назначен администратором
  await t.db.exec(`update eltar.chats set bot_admin = true where peer_id = ${CHAT}`);
  await t.db.exec(`update eltar.chat_invites set at = now() - interval '5 days'`);
  assertEquals(await run(), []); // недели ещё нет
  await t.db.exec(`update eltar.chat_invites set at = now() - interval '8 days'`);
  const r = await run();
  assertEquals([r.length, r[0].by, r[0].people], [1, A, 6]);
  assertEquals((await t.store.getPlayer(A))!.gems, g0 + 30);
  assertEquals(await run(), []);
  // та же компания во второй беседе награды не даёт
  await t.db.exec(`insert into eltar.chats (peer_id, bot_admin) values (${CHAT + 1}, true); insert into eltar.chat_invites (peer_id, by_id, at) values (${CHAT + 1}, ${A}, now() - interval '8 days');
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT + 1}, u, current_date - d, 10 from generate_series(1001, 1006) u, generate_series(1, 3) d;`);
  assertEquals(await run(), []);
  await t.db.close();
});

Deno.test("Первая награда за беседу: пятеро разных людей два дня, героем быть не нужно", async () => {
  const t = await makeBot({ start: Date.now() });
  await hero(t, A, "Анна");
  const g0 = (await t.store.getPlayer(A))!.gems, run = () => t.store.chatStart({ people: 5, days: 2, msgs: 30, gems: 15, max: 5 });
  await t.db.exec(`insert into eltar.chats (peer_id) values (${CHAT}) on conflict do nothing; insert into eltar.chat_invites (peer_id, by_id, at) values (${CHAT}, ${A}, now() - interval '3 days');
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT}, u, current_date - 1, 10 from generate_series(1001, 1005) u on conflict do nothing;`);
  assertEquals(await run(), []); // писали только один день
  await t.db.exec(`insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT}, u, current_date - 2, 3 from generate_series(1001, 1004) u on conflict do nothing;`);
  assertEquals(await run(), []); // два дня писали только четверо
  await t.db.exec(`insert into eltar.chat_activity (peer_id, user_id, day, msgs) values (${CHAT}, 1005, current_date - 2, 3) on conflict do nothing;`);
  const r = await run();
  assertEquals([r.length, r[0].by, r[0].people], [1, A, 5]);
  assertEquals((await t.store.getPlayer(A))!.gems, g0 + 15);
  assertEquals(await run(), []); // один раз
  // та же компания во второй беседе не засчитывается, а недельная награда остаётся своей
  await t.db.exec(`insert into eltar.chats (peer_id) values (${CHAT + 1}); insert into eltar.chat_invites (peer_id, by_id, at) values (${CHAT + 1}, ${A}, now() - interval '3 days');
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT + 1}, u, current_date - d, 10 from generate_series(1001, 1005) u, generate_series(1, 2) d;`);
  assertEquals(await run(), []);
  // сообщения до добавления бота не считаются
  await t.db.exec(`insert into eltar.chats (peer_id) values (${CHAT + 2}); insert into eltar.chat_invites (peer_id, by_id, at) values (${CHAT + 2}, ${A}, now());
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT + 2}, u, current_date - d, 10 from generate_series(2001, 2005) u, generate_series(1, 2) d;`);
  assertEquals(await run(), []);
  await t.db.close();
});

Deno.test("Интересы: слова анкеты, список для себя, раз в неделю беседе, отказ", async () => {
  const n = (s: string) => likesOf(s).length;
  assertEquals([n("Люблю котов и настолки"), n("который год живу тут, скот и компот"), n("не люблю футбол, зато читаю книги")], [2, 0, 1]);
  const t = await room(Date.now());
  await t.msg(A, "Эль, анкета Аня, Тверь, люблю кино и котов", { peer_id: CHAT });
  await t.msg(B, "Эль, анкета Боря, смотрю сериалы, рыбалка", { peer_id: CHAT });
  await t.msg(C, "Эль, анкета Вика, рыбачу и пеку", { peer_id: CHAT });
  await t.msg(A, "Эль, общие интересы", { peer_id: CHAT });
  assertMatch(last(t), new RegExp(`Кино и сериалы\\n\\s+\\[id${B}\\|Игрок${B}`));
  const w = await t.bot.chat.pals!.week(CHAT, 5);
  assertMatch(w!.text, /Кино и сериалы/); assertMatch(w!.text, /Рыбалка/);
  await t.msg(B, "Эль, знакомства выкл", { peer_id: CHAT });
  assertEquals(await t.bot.chat.pals!.week(CHAT, 5), null);
  await t.db.close();
});

Deno.test("Открытка: только из заполненной анкеты, фон меняет хозяин", async () => {
  const t = await room(Date.now());
  await t.msg(A, "Эль, открытка", { peer_id: CHAT });
  assertMatch(last(t), /Сначала анкета/);
  await t.msg(A, "Эль, анкета Аня, Тверь, люблю кино", { peer_id: CHAT });
  await t.press(A, { a: "anV", i: A, t: A }, CHAT).catch(() => {});
  await t.press(B, { a: "pk", m: "pal", k: "bg", i: 1, o: A }, CHAT);
  assertMatch(snack(t), /не ваша кнопка|чужая открытка/);
  for (const [k] of BACKS) assert((await Deno.stat(new URL(`../assets/media/${k}.jpg`, import.meta.url))).isFile, k);
  await t.db.close();
});

Deno.test("Проверка беседы: чего не хватает, включить одной кнопкой", async () => {
  const t = await room(Date.now());
  t.vk.botIsAdmin = true;
  await t.msg(B, "Эль, проверка беседы", { peer_id: CHAT });
  assertMatch(last(t), /админ/i);
  await t.msg(A, "Эль, проверка беседы", { peer_id: CHAT });
  assertMatch(last(t, A), /Проверка беседы: \d из 8[\s\S]*Ссылки[\s\S]*Правила не написаны/);
  assertMatch(last(t), /в личку/);
  const kb = kbPayloads(t.vk.out().filter((x: any) => String(x.peer_id ?? x.peer_ids) === String(A)).at(-1));
  const one = kb.find((p: any) => p.k === "cf:links"), all = kb.find((p: any) => p.k === "cf:all");
  assert(one && all);
  await t.press(A, one, A);
  assert((await t.store.chat(CHAT)).antilink);
  await t.press(A, all, A);
  assertMatch(last(t, A), /Включено/);
  const c = await t.store.chat(CHAT);
  assert(c.antiflood && c.antibots && c.ext?.raid);
  assertMatch(last(t, A), /Проверка беседы: 7 из 8/);
  await t.db.close();
});

Deno.test("Позвать человека: вопрос помощнику, ответ через бота, прав админа нет", async () => {
  const t = await makeBot({ admins: [A], owner: A } as any);
  await hero(t, B, "Борис"); await hero(t, C, "Клим", "mage");
  await t.msg(B, "позвать человека");
  assertMatch(last(t, B), /одним сообщением/);
  await t.msg(B, "Не приходит награда за босса, что делать?");
  assertMatch(last(t, B), /Вопрос №1 передан/);
  assertMatch(last(t, A), /Вопрос №1[\s\S]*Борис[\s\S]*Не приходит награда/); // помощников нет - владельцу
  await t.msg(A, `adm-помощник ${(await t.store.getPlayer(C))!.num}`);
  assertMatch(last(t, A), /теперь помощник/);
  assertMatch(last(t, C), /назначили помощником/);
  await t.press(D, { a: "hp", k: "an", i: 1 });
  assertMatch(last(t, D) + snack(t), /кнопка помощника/);
  await t.press(C, { a: "hp", k: "an", i: 1 });
  await t.msg(C, "Откройте «босс» и нажмите «Забрать награду».");
  assertMatch(last(t, B), /Ответ на ваш вопрос №1[\s\S]*Забрать награду/);
  assertMatch(last(t, C), /отправлен/);
  await t.press(A, { a: "hp", k: "an", i: 1 });
  assertMatch(snack(t), /уже закрыт/);
  // посмотреть можно, выдать нельзя
  await t.msg(C, "adm-find Борис");
  assertMatch(last(t, C), /Найдено[\s\S]*Борис/);
  await t.msg(C, "adm");
  assertMatch(last(t, C), /Статистика/);
  const g = (await t.store.getPlayer(B))!.gems;
  await t.msg(C, `adm-give ${B} 1000 100`);
  assertEquals((await t.store.getPlayer(B))!.gems, g);
  await t.msg(C, "adm-рассылка привет всем");
  assert(!/предпросмотр|разослать/i.test(last(t, C)));
  for (let i = 0; i < 2; i++) { await t.msg(B, "оператор"); await t.msg(B, `Ещё один вопрос номер ${i}`); }
  await t.msg(B, "оператор"); await t.msg(B, "И ещё один вопрос");
  assertMatch(last(t, B), /За сутки можно/);
  await t.msg(B, "позвать человека"); await t.msg(B, "отмена");
  assertMatch(last(t, B), /не отправляю/);
  await t.db.close();
});
