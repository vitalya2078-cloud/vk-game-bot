// Пять новинок 2.01.2027: привет дня с искрами, рывок до 5 уровня, смена класса за кристаллы, питомец беседы растёт
// от разговоров и игр и грустит в тишине, карточка Лиги бесед.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { GREET, isGreet } from "../supabase/functions/eltar/greet.ts";
import { RUSH, rushOf } from "../supabase/functions/eltar/rush.ts";
import { SWAP, swapWord } from "../supabase/functions/eltar/classswap.ts";
import { CP, petAbsorb, petMood } from "../supabase/functions/eltar/chatpet.ts";
import { xpToNext } from "../supabase/functions/eltar/engine.ts";
import { winSparks } from "../supabase/functions/eltar/glue.ts";

const C = 2_000_000_081, A = 8101, B = 8102, H = 8103, DAY = 86_400_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = async (t: T, u: number, w: string, x: Record<string, unknown> = {}) => { t.vk.reset(); await t.msg(u, w, { peer_id: C, ...x }); return t.vk.out().map((m) => String(m.message ?? "")).join("\n"); };
const hero = async (t: T, u: number, f: (p: any) => void) => {
  await t.press(u, { a: "cls", c: "warrior" });
  const p = (await t.store.getPlayer(u))!;
  f(p);
  await t.store.savePlayer(p);
  t.vk.reset();
};
/** последнее, что бот показал: новым сообщением или правкой прежнего (кнопки правят на месте) */
const shown = (t: T): any => (t.vk as any).calls.filter((c: any) => c.method === "messages.send" || c.method === "messages.edit").at(-1)?.params ?? {};
const last = (t: T) => String(shown(t).message ?? "");

Deno.test("привет дня: ответ и искры один раз в день, ответом кому-то и в разговоре молчит", async () => {
  for (const w of ["привет", "всем привет", "Привет всем!", "доброе утро, беседа", "здравствуйте"]) assert(isGreet(w.toLowerCase()), w);
  for (const w of ["привет как дела", "привет, а где все", "приветливый кот", "всем пока"]) assert(!isGreet(w), w);
  const t = await makeBot({ named: true, seed: 3 });
  t.bot.chat.greet!.on = true;
  await say(t, B, "просто разговор в беседе");
  const a = await say(t, A, "всем привет");
  assertMatch(a, new RegExp(`id${A}[\\s\\S]*🎇 \\+${GREET.n} искры`));
  assertEquals((await t.store.sparkGet(C, A, "2026-12-18")).n >= GREET.n, true);
  assertEquals(await say(t, A, "привет"), "", "второй привет за день без ответа");
  assertEquals(await say(t, B, "привет", { reply_message: { from_id: A, conversation_message_id: 3, text: "x" } }), "", "ответом - разговор двоих");
  t.advance(DAY);
  assertMatch(await say(t, A, "привет"), /🎇/);
  await t.db.close();
});

Deno.test("рывок до 5 уровня: задание на последнем шаге, эликсир сразу, награда за 3 победы один раз", async () => {
  const t = await makeBot({ seed: 5 });
  await hero(t, H, (p) => { p.level = 4; p.xp = Math.round(xpToNext(4) * 0.45); p.data.tut = { n: 5 }; });
  assertEquals(rushOf((await t.store.getPlayer(H))!), { on: false, k: 0, ready: false });
  await t.press(H, { a: "nx" });
  assertMatch(last(t), /Рывок до 5 уровня/);
  assert(kbPayloads(shown(t)).some((p) => p.a === "rsh" && p.k === "s"));
  await t.press(H, { a: "rsh", k: "s" });
  let p = (await t.store.getPlayer(H))!;
  assert((p.data.bf?.xp ?? 0) > t.now() + RUSH.hours * 3_600_000 - 1000, "эликсир опыта на час");
  assertMatch(last(t), /Рывок: 0 из 3 побед/);
  await t.press(H, { a: "rsh", k: "c" }); // рано
  assertEquals((await t.store.getPlayer(H))!.data.rsh?.c, undefined);
  p = (await t.store.getPlayer(H))!;
  p.data.wins += RUSH.wins;
  await t.store.savePlayer(p);
  await t.press(H, { a: "nx" });
  assert(kbPayloads(shown(t)).some((x) => x.a === "rsh" && x.k === "c"), "кнопка награды");
  const gold = p.gold;
  await t.press(H, { a: "rsh", k: "c" });
  p = (await t.store.getPlayer(H))!;
  assertEquals(p.level, 5, "45% уровня + 60% за рывок = 5 уровень");
  assertEquals(p.gold, gold + RUSH.gold);
  assertEquals(p.data.rsh?.c, 1);
  assertEquals(rushOf(p), null);
  await t.press(H, { a: "rsh", k: "c" });
  assertEquals((await t.store.getPlayer(H))!.gold, gold + RUSH.gold, "дважды не дают");
  await t.db.close();
});

Deno.test("смена класса за кристаллы: список, подтверждение, оплата и сброс умений; без кристаллов не меняет", async () => {
  assertEquals([swapWord("маг"), swapWord("магом"), swapWord("на друида"), swapWord("следопытом"), swapWord("кот")], ["mage", "mage", "druid", "ranger", null]);
  const t = await makeBot({ seed: 7 });
  await hero(t, H, (p) => { p.gems = SWAP.price + 20; p.data.sk = [1, 2]; p.data.lw = { s: 1, b: 0 }; });
  await t.msg(H, "сменить класс");
  assertMatch(last(t), /Смена класса[\s\S]*Сейчас: 🛡 Воин[\s\S]*100 💎/);
  assert(!kbPayloads(shown(t)).some((p) => p.k === "warrior"), "свой класс не предлагаем");
  await t.msg(H, "сменить класс маг");
  assertMatch(last(t), /Стать магом за 100 💎/);
  assertEquals((await t.store.getPlayer(H))!.cls, "warrior", "без подтверждения не меняем");
  await t.press(H, { a: "ccl", k: "mage", ok: 1 });
  let p = (await t.store.getPlayer(H))!;
  assertEquals([p.cls, p.gems, p.data.sk, p.data.lw], ["mage", 20, undefined, undefined]);
  assertMatch(last(t), /Теперь вы маг/);
  await t.press(H, { a: "ccl", k: "druid", ok: 1 });
  p = (await t.store.getPlayer(H))!;
  assertEquals([p.cls, p.gems], ["mage", 20], "не хватает - остаёмся");
  assertMatch(last(t), /Не хватает 80 кристаллов/);
  await t.db.close();
});

Deno.test("питомец беседы: растёт от разговоров и игр, грустит в тишине и радуется, когда беседа ожила", async () => {
  assertEquals(petMood(null, 0).sad, false);
  assertEquals(petMood(1, 30 * 3_600_000).sad, true);
  assertEquals(petMood(1, 2 * 3_600_000).e, "😊");
  const r = { peer_id: 1, lvl: 1, xp: 0, version: 1, mx: 25, state: { n: "x", k: "owl", m: 0, w: 0, l: 0 } } as any;
  assertEquals(petAbsorb(r), 2);
  assertEquals([r.xp, r.state.mc, petAbsorb(r)], [2, 20, 0]);

  const t = await makeBot({ named: true, seed: 11 });
  t.bot.chat.chest!.tell = true;
  for (let i = 0; i < 5; i++) await say(t, B, `болтаем о разном ${i}`);
  assertEquals((await t.db.query<{ n: number }>("select count(*)::int n from eltar.chat_pets")).rows[0].n, 0, "без питомца ничего не заводим");
  assertMatch(await say(t, A, "эль, питомец"), /питомец беседы[\s\S]*весел|питомец беседы[\s\S]*ждёт/);
  for (let i = 0; i < 30; i++) await say(t, i % 2 ? A : B, `разговор про погоду и кино ${i}`);
  const row = async () => (await t.db.query<{ mx: number; mn: number }>("select mx, mn from eltar.chat_pets where peer_id = $1", [C])).rows[0];
  const m1 = (await row()).mx;
  assert(m1 >= 20 && m1 <= CP.msgCap, `очки за сообщения: ${m1}`);
  await winSparks(t.store, C, A, 5, t.now());
  assertEquals((await row()).mx, m1 + 3, "игра добавляет 3 очка");
  assertMatch(await say(t, A, "эль, питомец"), /😊/);
  // двое суток тишины: грустит, первое сообщение - одна строка в беседу
  t.advance(2 * DAY);
  await t.db.query("update eltar.chat_pets set seen = $2::timestamptz - interval '2 days', lvl = 3, xp = 60 where peer_id = $1", [C, new Date(t.now()).toISOString()]);
  assertMatch(await say(t, A, "эль, питомец"), /😢 \S+ грустит: беседа молчит 2 дня/);
  const back = await say(t, B, "ну что, снова все здесь?");
  assertMatch(back, /2 дня грустил, а теперь снова весел: беседа ожила/);
  assertNotMatch(await say(t, A, "и правда, все вернулись"), /ожила/, "только один раз");
  // кормёжка переводит очки роста в опыт
  const before = (await t.db.query<{ xp: number }>("select xp from eltar.chat_pets where peer_id = $1", [C])).rows[0].xp;
  await t.press(A, { a: "cpx", x: "f", k: 0, m: 0 }, C);
  const after = (await t.db.query<{ xp: number; state: any }>("select xp, state from eltar.chat_pets where peer_id = $1", [C])).rows[0];
  assert(after.xp > before + 1 && after.state.mc > 0, JSON.stringify(after));
  await t.db.close();
});

Deno.test("карточка Лиги бесед: картинка с пятёркой, кнопка под «лигой бесед»", async () => {
  const t = await makeBot({ named: true, seed: 13 });
  for (let d = 0; d < 2; d++) {
    for (const u of [A, B, H]) for (let i = 0; i < 3; i++) await say(t, u, `обычный разговор ${d} ${u} ${i}`);
    t.advance(DAY);
  }
  await say(t, A, "эль, лига бесед");
  const p = kbPayloads(shown(t)).find((x) => x.a === "pk" && x.k === "c");
  assert(p, "кнопка карточки");
  t.vk.reset();
  await t.msg(A, "карточка лиги", { peer_id: C });
  const out = shown(t);
  assertMatch(String(out.message ?? ""), /Лига бесед, неделя[\s\S]*Перешлите карточку/);
  assertMatch(String(out.attachment ?? ""), /photo-777_/);
  assertEquals(t.uploads.at(-1), C);
  await t.db.close();
});
