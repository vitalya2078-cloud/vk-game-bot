// Жизнь беседы: постройки, слова и города, «Тень», война за земли, итоги недели.

import { CITIES, CITIES_MORE } from "../supabase/functions/eltar/words.ts";
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { buildCost, dealRoles, endPhase, LAND, nextLetter, playWord, ShadowState, shadowPick, WordState } from "../supabase/functions/eltar/chatlife.ts";

const X = 2_000_000_061, Y = 2_000_000_062, MIN = 60_000, H = 60 * MIN;
type T = Awaited<ReturnType<typeof makeBot>>;
const snack = (t: T) => JSON.stringify(t.vk.last("messages.sendMessageEventAnswer").event_data ?? "");
const heroes = async (t: T, ...ids: number[]) => {
  for (const u of ids) await t.press(u, { a: "cls", c: "warrior" });
  t.vk.reset();
};
const say = (t: T, u: number, text: string, peer_id: number) => t.msg(u, text, { peer_id });
const gold = async (t: T, u: number) => (await t.store.getPlayer(u))!.gold;

Deno.test("слова: буквы и правила хода", () => {
  assertEquals(["конь", "стулья", "столы", "трамвай", "арбуз", "съезд"].map(nextLetter), ["н", "я", "л", "а", "з", "д"]);
  const st: WordState = { m: "w", l: "а", u: 0, last: "x", used: ["астра"], s: {}, by: 1 };
  assertEquals(playWord(st, 1, "Берег"), "letter");
  assertEquals(playWord(st, 1, "аоаоа"), "unknown");
  assertEquals(playWord(st, 1, "астра"), "used");
  assertEquals(playWord(st, 1, "Арбуз"), "ok");
  assertEquals([st.l, st.u, st.s[1]], ["з", 1, 1]);
  assertEquals(playWord(st, 1, "замок"), "self");
  assertEquals(playWord(st, 2, "замок"), "ok");
  const c: WordState = { m: "c", l: "н", u: 0, last: "x", used: [], s: {}, by: 1 };
  assertEquals(playWord(c, 1, "Нижний Новгород"), "ok");
  assertEquals(c.l, "д");
});

Deno.test("слова в беседе: ходы без обращения, разговор не мешает, награда лучшим", async () => {
  const t = await makeBot();
  await heroes(t, 1, 2);
  await say(t, 1, "Эль, города", X);
  const m = t.vk.last();
  assertMatch(m.message, /Города[\s\S]*Вам на букву/);
  await t.db.query("update eltar.chat_tables set state = state || '{\"l\":\"м\",\"used\":[]}'::jsonb");
  t.vk.reset();
  const go = async (u: number, w: string) => await say(t, u, w, X);
  await go(1, "Москва");
  assertMatch(t.vk.last("messages.edit").message, /💬 Москва[\s\S]*«А»/);
  await go(1, "Анапа");
  assertMatch(t.vk.last().message, /ответить другим/);
  t.vk.reset();
  await go(2, "привет");
  await go(2, "а я сегодня в кино ходил");
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  for (const [i, w] of ["Анапа", "Абакан", "Новгород", "Дубна", "Астрахань", "Нальчик", "Казань", "Норильск", "Киров"].entries()) await go(i % 2 ? 1 : 2, w);
  const g = [await gold(t, 1), await gold(t, 2)];
  await t.press(1, { a: "wd", x: "end" }, X);
  assertMatch(t.vk.last().message, /закончена[\s\S]*Названо: 10[\s\S]*🥇[\s\S]*🪙[\s\S]*🥈[\s\S]*🪙/);
  assert(await gold(t, 1) > g[0] && await gold(t, 2) > g[1]);
  // после конца слова снова просто слова
  t.vk.reset();
  await go(1, "Вологда");
  assertEquals(t.vk.calls.length, 0);
  // брошенную игру закрывает расписание
  await say(t, 1, "Эль, слова", X);
  await t.press(1, { a: "wd", x: "w" }, X);
  t.advance(16 * MIN);
  t.vk.reset();
  await t.bot.chatlife.tick();
  assertMatch(t.vk.last().message, /закончена[\s\S]*Никто не успел/);
});

Deno.test("города: словарь без мусора, на редкие буквы есть чем ответить, начало не с трудной буквы", async () => {
  const all = `${CITIES} ${CITIES_MORE}`.split(" ");
  assertEquals(new Set(all).size, all.length, "без повторов");
  assertEquals(all.filter((x) => !/^[а-я]+(-[а-я]+)*$/.test(x)), []);
  const by = (l: string) => all.filter((x) => x[0] === l).length;
  assert(by("ц") >= 15 && by("ф") >= 30 && by("ю") >= 15 && by("э") >= 25 && by("й") >= 8 && by("щ") >= 8);
  for (const c of ["Цюрих", "Йошкар-Ола", "Щёлково", "Фрязино", "Южно-Сахалинск", "Набережные Челны", "Ростов-на-Дону"]) {
    const w = c.toLowerCase().replace(/ё/g, "е").replace(/ /g, "-");
    assertEquals(playWord({ m: "c", l: w[0], u: 0, last: "x", used: [], s: {}, by: 1 }, 1, c), "ok", c);
  }
  const t = await makeBot({ seed: 11 });
  for (let i = 0; i < 60; i++) {
    await t.press(1, { a: "wd", x: "c" }, X);
    const r = (await t.db.query<any>("select id, state from eltar.chat_tables where status = 'active'")).rows[0];
    assert(!"цйщфюэ".includes(r.state.l), r.state.last);
    await t.db.query(`update eltar.chat_tables set status = 'done' where id = ${r.id}`);
  }
  await t.db.close();
});

Deno.test("города: незнакомый город с верной буквой - одно пояснение за ход, разговор без ответа", async () => {
  const t = await makeBot();
  await t.press(1, { a: "wd", x: "c" }, X);
  await t.db.query("update eltar.chat_tables set state = state || '{\"l\":\"м\",\"used\":[]}'::jsonb");
  t.vk.reset();
  const quiet = async (u: number, w: string) => { t.vk.reset(); await say(t, u, w, X); assertEquals(t.vk.sent(), [], w); };
  await quiet(2, "может быть");   // разговор
  await quiet(2, "молоко");       // обычное слово
  await quiet(2, "Машина");       // и с заглавной
  await quiet(2, "мурлындия");    // чужой, со строчной
  await quiet(2, "Кракозябринск"); // не та буква
  await say(t, 2, "Мурлындинск", X);
  assertMatch(t.vk.last().message, /Не знаю такого города: «Мурлындинск»\. Попробуйте другой на «М»/);
  await quiet(3, "Мяуград");       // на этом ходу уже сказали
  await say(t, 2, "Москва", X);
  await say(t, 1, "Анапа", X);
  await say(t, 2, "абырвалговск", X); // уже играет: можно и со строчной
  assertMatch(t.vk.last().message, /Не знаю такого города/);
  await t.db.close();
});

const table = (n: number): ShadowState => ({ ph: "join", n: 0, dl: 0, by: 1, p: Array.from({ length: n }, (_, i) => ({ u: i + 1, n: `И${i + 1}` })), a: {}, note: [] });

Deno.test("тень: роли, ночь, день, победы", () => {
  const rng = seeded(5), cnt = (n: number) => {
    const s = table(n);
    dealRoles(s, rng, 0);
    return ["shadow", "scout", "healer", "folk"].map((r) => s.p.filter((x) => x.r === r).length);
  };
  assertEquals([cnt(4), cnt(5), cnt(8)], [[1, 1, 0, 2], [1, 1, 1, 2], [2, 1, 1, 4]]);
  const mk = () => {
    const s = table(5);
    dealRoles(s, rng, 0);
    (["shadow", "scout", "healer", "folk", "folk"] as const).forEach((r, i) => s.p[i].r = r);
    return s;
  };
  let s = mk();
  assertMatch(shadowPick(s, 4, 0, 0, rng), /спите/);
  assertMatch(shadowPick(s, 9, 0, 0, rng), /не в этой игре/);
  assertMatch(shadowPick(s, 2, 0, 0, rng), /Тень!/);
  assertMatch(shadowPick(s, 2, 3, 0, rng), /уже проверяли/);
  shadowPick(s, 1, 3, 0, rng);
  shadowPick(s, 3, 3, 0, rng); // лекарь спас
  assertEquals([s.ph, s.p.filter((x) => x.x).length], ["day", 0]);
  for (const u of [2, 3, 4, 5]) shadowPick(s, u, 0, 0, rng);
  shadowPick(s, 1, 1, 0, rng);
  assertEquals([s.ph, s.win], ["end", "folk"]);
  s = mk();
  shadowPick(s, 1, 1, 0, rng);
  endPhase(s, 0, rng); // остальные промолчали
  assertEquals([s.p[1].x, s.ph], [1, "day"]);
  assertMatch(shadowPick(s, 2, 0, 0, rng), /выбыли/);
  endPhase(s, 0, rng);
  assertEquals([s.ph, s.n], ["night", 2]);
  shadowPick(s, 1, 2, 0, rng);
  endPhase(s, 0, rng);
  assertEquals(s.ph, "day");
  for (const u of [1, 4]) shadowPick(s, u, 4, 0, rng);
  shadowPick(s, 5, 0, 0, rng);
  assertEquals([s.ph, s.win], ["end", "shadow"]);
});

Deno.test("тень в беседе: набор, роль только нажавшему, одновременные голоса не теряются", async () => {
  const t = await makeBot();
  await heroes(t, 1, 2, 3, 4);
  await t.press(1, { a: "ck", k: "shadow", v: 2 }, X);
  const i = kbPayloads(t.vk.last())[0].i, sh = (u: number, x: string, n?: number) => t.press(u, { a: "sh", i, x, ...(n === undefined ? {} : { t: n }) }, X);
  await sh(1, "s");
  assertMatch(snack(t), /хотя бы 4/);
  await Promise.all([2, 3, 4].map((u) => sh(u, "j")));
  await sh(9, "s");
  assertMatch(snack(t), /кто в игре/);
  await sh(2, "s");
  const st = async () => (await t.store.tblGet<ShadowState>(X, "shadow"))!.state;
  let s = await st();
  assertEquals([s.p.length, s.ph], [4, "night"]);
  t.vk.reset();
  await sh(1, "r");
  assertMatch(snack(t), /ночью|днём/);
  assert(!t.vk.calls.some((c) => c.method !== "messages.sendMessageEventAnswer"), "роль не попадает в беседу");
  await sh(1, "n");
  assertMatch(snack(t), /Подождём/);
  t.advance(2 * MIN);
  await sh(1, "n");
  s = await st();
  assertEquals(s.ph, "day");
  const bad = s.p.findIndex((x) => x.r === "shadow"), g = await Promise.all(s.p.map((x) => gold(t, x.u)));
  await Promise.all(s.p.map((x, k) => sh(x.u, "t", k === bad ? (bad + 1) % 4 : bad)));
  assertEquals(await t.store.tblGet(X, "shadow"), null);
  assertMatch(t.vk.last().message, /Стражи победили/);
  for (const [k, x] of s.p.entries()) assertEquals(await gold(t, x.u) > g[k], k !== bad);
});

Deno.test("постройки: только модератор, казна и уровень заставы, бонус работает", async () => {
  const t = await makeBot();
  await heroes(t, 1, 2);
  t.vk.chatAdmins = [1];
  await say(t, 2, "Эль, постройки", X);
  assertMatch(t.vk.last().message, /Башня[\s\S]*🔒/);
  await t.press(2, { a: "bld", k: "tower" }, X);
  assertMatch(snack(t), /ранг|прав|доступ|модератор|админ/i);
  await t.press(1, { a: "bld", k: "tower" }, X);
  assertMatch(snack(t), /уровень заставы/);
  await t.db.query("update eltar.chats set fort_xp = 10 where peer_id = $1", [X]);
  await t.press(1, { a: "bld", k: "tower" }, X);
  assertMatch(snack(t), /В казне мало/);
  const c = buildCost(1);
  await t.db.query("update eltar.chats set bank_gold = $2, bank_ore = $3 where peer_id = $1", [X, c.gold, c.ore]);
  await Promise.all([1, 1].map((u) => t.press(u, { a: "bld", k: "tower" }, X)));
  const ch = await t.store.chat(X);
  assertEquals(ch.build, { tower: 1 });
  assertEquals((await t.store.bankView(X)).gold, 0);
  assert(t.vk.calls.some((q) => /отстроила/.test(q.params.message ?? "")));
});

Deno.test("земли: захват, перемирие, починка, доход, предел ударов", async () => {
  const t = await makeBot();
  await heroes(t, 1, 2);
  await t.db.query("update eltar.chat_lands set hp = 50, max_hp = 600 where land = 0");
  const hit = (u: number, l: number, peer: number) => t.press(u, { a: "lnd", l }, peer);
  await say(t, 1, "Эль, земли", X);
  assertMatch(t.vk.last().message, /Янтарное поле[\s\S]*ничья/);
  await hit(3, 0, X);
  assertMatch(snack(t), /создайте героя/);
  for (let i = 0; i < 4; i++) await hit(1, 0, X);
  const land = async (n: number) => (await t.store.landList(1, "2020-01-01")).lands[n];
  let l = await land(0);
  assertEquals([l.peer_id, l.hp, l.max_hp], [X, LAND.base, LAND.base]);
  assert(t.vk.calls.some((c) => c.params.peer_id === X && /теперь наша земля/.test(c.params.message ?? "")));
  await hit(2, 0, Y);
  assertMatch(snack(t), /Перемирие/);
  t.advance(13 * H);
  t.vk.reset();
  await hit(2, 0, Y);
  await hit(2, 0, Y);
  assertEquals(t.vk.calls.filter((c) => c.params.peer_id === X && /напала/.test(c.params.message ?? "")).length, 1, "тревога одна");
  const low = (await land(0)).hp;
  assert(low < LAND.base);
  await hit(1, 0, X);
  assertMatch(snack(t), /Починено/);
  assert((await land(0)).hp > low);
  t.advance(24 * H);
  for (let i = 0; i < LAND.tries + 1; i++) await hit(2, 1, Y);
  assertMatch(snack(t), /кончились/);
  const b = (await t.store.bankView(X)).gold;
  await t.bot.chatlife.tick();
  await t.bot.chatlife.tick();
  assertEquals((await t.store.bankView(X)).gold, b + LAND.income);
  // переход земли к другим
  t.advance(24 * H);
  await t.db.query("update eltar.chat_lands set hp = 1 where land = 0");
  t.vk.reset();
  await hit(2, 0, Y);
  l = await land(0);
  assertEquals(l.peer_id, Y);
  assert(t.vk.calls.some((c) => c.params.peer_id === X && /потеряли/.test(c.params.message ?? "")));
});

Deno.test("итоги недели: по запросу, по понедельникам один раз, выключаются", async () => {
  const t = await makeBot();
  await heroes(t, 1);
  t.vk.chatAdmins = [1];
  for (let i = 0; i < 31; i++) await say(t, 1, `сообщение ${i}`, X);
  const today = () => new Date(t.now() + 3 * H).toISOString().slice(0, 10);
  await t.db.query("update eltar.chat_activity set day = $1::date", [today()]);
  await say(t, 1, "Эль, итоги", X);
  assertMatch(t.vk.last().message, /Неделя беседы[\s\S]*Сообщений: 3\d/);
  const send = async () => {
    t.vk.reset();
    for (let i = 0; i < 7 * 24; i++) {
      t.advance(H);
      await t.bot.chatlife.tick();
    }
    return t.vk.calls.filter((c) => c.params.peer_id === X && /Летопись беседы/.test(c.params.message ?? "")).length;
  };
  await t.db.query("delete from eltar.chat_activity where day > $1::date", [today()]);
  assertEquals(await send(), 1);
  await say(t, 1, "Эль, итоги выкл", X);
  assertMatch(t.vk.last().message, /не присылаю/);
  await t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) values (2000000061, 1, $1::date, 50) on conflict (peer_id, user_id, day) do update set msgs = 50", [today()]);
  assertEquals(await send(), 0);
});

Deno.test("нижняя клавиатура беседы: по старой кнопке новая приходит один раз", async () => {
  const t = await makeBot();
  await heroes(t, 1);
  const n = () => t.vk.calls.filter((c) => /меньше кнопок/.test(c.params.message ?? "")).length;
  await t.press(1, { a: "ck", k: "fort" }, X);
  await t.press(1, { a: "ck", k: "fort" }, X);
  assertEquals(n(), 1);
});
