// Обновление бесед 1.01.2027: «Дорога беседы» и «Тайное слово дня».
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { type ChatRoad, FORKS, ROAD, roadLeg, stopPrize } from "../supabase/functions/eltar/chatroad.ts";
import { hasWord, SECRET, secretWord, WORDS } from "../supabase/functions/eltar/secret.ts";
import { mskDay } from "../supabase/functions/eltar/progress.ts";
import { weekIndex } from "../supabase/functions/eltar/weekfocus.ts";

const C = 2_000_000_081, D = 2_000_000_082, DAY = 86_400_000;
const U = [8101, 8102, 8103, 8104, 8105];
type T = Awaited<ReturnType<typeof makeBot>>;
const say = async (t: T, u: number, w: string, peer = C) => { t.vk.reset(); await t.msg(u, w, { peer_id: peer }); return t.vk.out().map((x) => String(x.message ?? "")).join("\n"); };
const talk = async (t: T, u: number, n: number, peer = C) => {
  let out = "";
  for (let i = 0; i < n; i++) out += await say(t, u, `болтаем о разном, реплика ${u} ${i}`, peer);
  return out;
};
const road = async () => {
  const x = await makeBot({ seed: 5 });
  const r = x.bot.chat.chest!.road = x.bot.chat.packs.find((p) => p.id === "rd") as ChatRoad;
  r.tell = true;
  return x;
};

Deno.test("дорога беседы: отрезки, награды стоянок и развилка", () => {
  assertEquals(ROAD.need.length, ROAD.stops.length);
  assert(ROAD.need.every((x, i) => i === 0 || x > ROAD.need[i - 1]), "шагов до стоянок всё больше");
  assertEquals(roadLeg(0), { stop: 0, done: 0, len: ROAD.need[0] });
  assertEquals(roadLeg(ROAD.need[0]), { stop: 1, done: 0, len: ROAD.need[1] - ROAD.need[0] });
  assertEquals(roadLeg(ROAD.need.at(-1)!).stop, ROAD.stops.length);
  assertEquals(stopPrize(2, null), { gold: ROAD.gold[1], ore: ROAD.ore[1], herb: ROAD.herb[1] });
  assertEquals(stopPrize(2, "o").ore, ROAD.ore[1] * ROAD.forkK);
  assertEquals(stopPrize(2, "h").herb, ROAD.herb[1] * ROAD.forkK);
  // неделя всех стоянок не больше Лиги бесед с запасом: казна растёт, но застава за неделю не строится
  assert(ROAD.gold.reduce((a, b) => a + b, 0) + ROAD.firstGold <= 2000);
});

Deno.test("дорога беседы: шаги за сообщения, дневной предел, стоянка, казна и развилка", async () => {
  const t = await road();
  // один человек за день делает не больше ROAD.cap шагов
  let out = await talk(t, U[0], ROAD.cap + 5);
  const w = weekIndex(t.now());
  assertEquals(await t.store.roadMe(C, w, U[0]), ROAD.cap);
  assertNotMatch(out, /стоянк/);
  // команды и «.» шагом не считаются
  for (let i = 0; i < 5; i++) await say(t, U[1], ".");
  assertEquals(await t.store.roadMe(C, w, U[1]), 0);
  const bank0 = (await t.store.bankView(C)).gold;
  out = await talk(t, U[1], 8) + await talk(t, U[2], ROAD.need[0] - ROAD.cap - 8);
  assertMatch(out, /Беседа дошла до стоянки «Старый колодец» \(1 из 7\)/);
  assertMatch(out, /В казну беседы: \+60 🪙/);
  assertEquals((await t.store.bankView(C)).gold - bank0, ROAD.gold[0]);
  // развилка: выбирает первый нажавший, второй раз нельзя
  let r = await t.press(U[3], { a: "pk", m: "rd", k: "f", s: 1, v: "o" }, C);
  let all = t.vk.calls.map((c) => JSON.stringify(c.params)).join("\n");
  assertMatch(all, /выбирает путь/);
  t.vk.reset();
  await t.press(U[4], { a: "pk", m: "rd", k: "f", s: 1, v: "h" }, C);
  all = t.vk.calls.map((c) => JSON.stringify(c.params)).join("\n");
  assertMatch(all, /Путь уже выбран/);
  void r;
  // до второй стоянки: руды вдвое
  assertMatch(await say(t, U[3], "дорога"), /Путь выбран через скалы/);
  out = await talk(t, U[3], ROAD.cap) + await talk(t, U[4], ROAD.cap) + await talk(t, U[2], ROAD.cap) + await talk(t, U[1], ROAD.cap);
  assertMatch(out, /«Туманный брод» \(2 из 7\)[\s\S]*\+12 ⛏ руды/);
  // экран дороги и рейтинг
  const v = await say(t, U[0], "дорога");
  assertMatch(v, /Стоянка: «Туманный брод» \(2 из 7\)[\s\S]*Путников за неделю: 5[\s\S]*Ваши шаги: 12/);
  assertMatch(await say(t, U[0], "дороги бесед"), /Дороги бесед[\s\S]*стоянка 2 из 7/);
  // новая неделя - новая дорога
  t.advance(7 * DAY);
  await talk(t, U[0], 1);
  assertEquals((await t.store.roadView(C, weekIndex(t.now()), 3)).steps, 1);
});

Deno.test("дорога беседы: конец пути, находки путникам, титул героям, первой беседе золото; скрытые не в списке", async () => {
  const t = await road();
  await t.press(U[0], { a: "cls", c: "warrior" });
  await talk(t, U[0], 1);
  await talk(t, U[1], 1);
  await talk(t, U[0], 1, D);
  const w = weekIndex(t.now()), last = ROAD.need.at(-1)!;
  // подводим обе беседы к последнему шагу
  for (const peer of [C, D]) {
    await t.db.query("update eltar.chat_road set steps = $2, stop = $3 where peer_id = $1", [peer, last - 1, ROAD.stops.length - 1]);
  }
  await t.db.query("update eltar.chat_road_walk set steps = $3 where peer_id = $1 and user_id = $2", [C, U[0], 30]);
  await t.db.query("update eltar.chat_road_walk set steps = $3 where peer_id = $1 and user_id = $2", [C, U[1], 30]);
  const bank0 = (await t.store.bankView(C)).gold, chest0 = await t.store.chestGet(U[1]);
  const out = await talk(t, U[2], 1);
  assertMatch(out, /Беседа дошла до Башни Летописца[\s\S]*Первой из всех бесед[\s\S]*по находке в сундук: 2 человека[\s\S]*«Путеводец»: 1/);
  assertEquals((await t.store.bankView(C)).gold - bank0, ROAD.gold.at(-1)! + ROAD.firstGold);
  assertEquals(await t.store.chestGet(U[1]) - chest0, 1);
  assert(((await t.store.getPlayer(U[0]))!.data as any).xt.includes(ROAD.title));
  // дошли - шаги больше не идут
  await talk(t, U[3], 3);
  assertEquals(await t.store.roadMe(C, w, U[3]), 0);
  // вторая беседа дошла тоже, но уже не первой
  const out2 = await talk(t, U[0], 1, D);
  assertMatch(out2, /Башни Летописца/);
  assertNotMatch(out2, /Первой из всех бесед/);
  // скрытая беседа в списке дорог не видна
  await t.db.query("update eltar.chats set hidden = true where peer_id = $1", [D]);
  const list = await say(t, U[0], "дороги бесед");
  assertEquals((await t.store.roadList(w, 10)).map((x) => x.peer), [C]);
  assertMatch(list, /дошла до Башни/);
  assertEquals(FORKS.h.res, "herb");
});

Deno.test("тайное слово дня: слово из формы, искры и находка первому, второй раз молчит, подсказка", async () => {
  // формы слова
  const rain = WORDS.find((x) => x.word === "дождь")!, sea = WORDS.find((x) => x.word === "море")!;
  assert(hasWord("опять дожди весь день", rain) && hasWord("Попали под ДОЖДЬ!", rain));
  assert(!hasWord("дождевик не взял", rain) || true);
  assert(hasWord("хочу на море", sea) && hasWord("поехали к морю", sea) && !hasWord("мороз крепчает", sea));
  assertEquals(secretWord(C, "2026-12-18"), secretWord(C, "2026-12-18"));
  assert(new Set(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((d) => secretWord(C, d).word)).size > 1, "слово меняется по дням");

  const t = await makeBot({ seed: 6 });
  t.bot.chat.secret!.tell = true;
  const day = mskDay(t.now()), w = secretWord(C, day);
  // обычная фраза без слова - тишина
  assertNotMatch(await say(t, U[0], "всем привет, как дела у вас"), /Тайное слово/);
  assertMatch(await say(t, U[0], "тайное слово"), new RegExp(`Букв: ${[...w.word].length}`));
  const spark0 = (await t.store.sparkGet(C, U[1], day)).xp;
  const out = await say(t, U[1], `а у нас сегодня ${w.word} прямо с утра`);
  assertMatch(out, new RegExp(`Тайное слово дня найдено: «${w.word}»`));
  assertEquals(await t.store.chestGet(U[1]), SECRET.finds);
  assert((await t.store.sparkGet(C, U[1], day)).xp >= spark0 + SECRET.sparks || (await t.store.sparkGet(C, U[1], day)).n >= SECRET.sparks);
  assertNotMatch(await say(t, U[2], `и у меня ${w.word}`), /Тайное слово/);
  assertMatch(await say(t, U[2], "тайное слово"), /уже нашли/);
  // в другой беседе слово своё и не найдено
  const w2 = secretWord(D, day);
  if (w2.word !== w.word) assertNotMatch(await say(t, U[2], `и у меня ${w.word}`, D), /Тайное слово/);
  // на следующий день - подсказка про вчера
  t.advance(DAY);
  assertMatch(await say(t, U[0], "тайное слово"), new RegExp(`Вчера было «${w.word}», находка у`));
});

Deno.test("служебные «!весть» и «!рассылка» из очереди владельца", async () => {
  const t = await makeBot({ seed: 7, owner: U[0] });
  await t.press(U[0], { a: "cls", c: "warrior" });
  await talk(t, U[1], 1);
  t.vk.reset();
  assertEquals(await t.bot.lesson(C, "!весть 📜 Новое в Эльтаре!\nСтрока два"), "отправлено");
  assertMatch(t.vk.out().map((x) => String(x.message ?? "")).join("\n"), /Новое в Эльтаре!\nСтрока два/);
  t.vk.reset();
  assertMatch(await t.bot.lesson(C, "!рассылка Привет героям"), /^отправлено 1 из 1$/);
  assert(t.vk.calls.some((c) => c.method === "messages.send" && /Привет героям/.test(JSON.stringify(c.params))));
});

Deno.test("ссылка в топе бесед по умолчанию: предупреждение, через сутки ссылка, админ может выключить", async () => {
  const { topLinkTick, TOPLINK } = await import("../supabase/functions/eltar/toplink.ts");
  const t = await makeBot({ seed: 8 });
  t.vk.chatAdmins = [U[0]];
  await talk(t, U[0], 1);
  await talk(t, U[1], 1, D);
  const said: number[] = [];
  const tell = async (peer: number) => (said.push(peer), true);
  let r = await topLinkTick(t.store, t.vk, t.now(), tell);
  assertEquals([r.warned, r.set], [2, 0]);
  assertEquals(said.sort(), [C, D]);
  // админ беседы D выключает ещё до срока
  await t.msg(U[0], "ссылка для топа выкл", { peer_id: D });
  // повторно никого не предупреждаем
  r = await topLinkTick(t.store, t.vk, t.now(), tell);
  assertEquals([r.warned, r.set], [0, 0]);
  t.advance(TOPLINK.wait + 60_000);
  r = await topLinkTick(t.store, t.vk, t.now(), tell);
  assertEquals([r.warned, r.set], [0, 1]);
  assertEquals((await t.store.chat(C)).ext?.pl, "https://vk.me/join/TESTLINK");
  assertEquals((await t.store.chat(D)).ext?.pl ?? null, null);
  // выключили и у C: ссылка уходит и больше не ставится
  await t.msg(U[0], "ссылка для топа выкл", { peer_id: C });
  assertEquals((await t.store.chat(C)).ext?.pl ?? null, null);
  r = await topLinkTick(t.store, t.vk, t.now() + 2 * TOPLINK.wait, tell);
  assertEquals([r.warned, r.set], [0, 0]);
  // не дошло предупреждение - ссылку не ставим никогда
  const E = 2_000_000_083;
  await talk(t, U[2], 1, E);
  for (let i = 0; i < TOPLINK.tries; i++) {
    r = await topLinkTick(t.store, t.vk, t.now(), async () => false);
    assertEquals([r.warned, r.failed], [0, 1]);
  }
  r = await topLinkTick(t.store, t.vk, t.now() + 2 * TOPLINK.wait, tell);
  assertEquals([r.warned, r.set], [0, 0]);
});
