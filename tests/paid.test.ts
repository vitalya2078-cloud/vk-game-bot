// Платные функции бесед (paid.ts): подъём в «топе бесед».
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { UP } from "../supabase/functions/eltar/paid.ts";

const C = [2_000_000_091, 2_000_000_092, 2_000_000_093, 2_000_000_094], A = 9101, B = 9102, DAY = 86_400_000;
const LINK = "https://vk.me/join/AJQ1dabc";
type T = Awaited<ReturnType<typeof makeBot>>;
const say = async (t: T, u: number, w: string, peer = C[0]) => { t.vk.reset(); await t.msg(u, w, { peer_id: peer }); return t.vk.out().map((x) => String(x.message ?? "")).join("\n"); };
const hero = async (t: T, u: number, gems: number) => {
  await t.press(u, { a: "cls", c: "warrior" });
  const p = (await t.store.getPlayer(u))!;
  p.gems = gems;
  await t.store.savePlayer(p);
  t.vk.reset();
};
const gems = async (t: T, u: number) => (await t.store.getPlayer(u))!.gems;
const link = async (t: T, peer: number) => { await t.store.chat(peer); await t.store.chatExt(peer, { pl: LINK + (peer % 100) }); };

Deno.test("подъём в топе бесед: цена, ссылка, списание, блок «Рекомендуем», продление и срок", async () => {
  const t = await makeBot();
  await hero(t, A, 500);
  await say(t, A, "привет всем");
  // без ссылки не поднять: из топа в беседу не попасть
  assertMatch(await say(t, A, "поднять беседу да"), /ссылка для топа вкл/);
  assertEquals(await gems(t, A), 500);
  await link(t, C[0]);
  // без «да» только цена, кристаллы целы
  const info = await say(t, A, "поднять беседу");
  assertMatch(info, new RegExp(`${UP.price} 💎 за сутки`));
  assertEquals(await gems(t, A), 500);
  // без героя - отказ
  assertMatch(await say(t, B, "поднять беседу да"), /создайте героя/);
  // покупка на двое суток
  assertMatch(await say(t, A, "поднять беседу 2 да"), new RegExp(`Потрачено ${UP.price * 2} 💎, осталось ${500 - UP.price * 2} 💎`));
  assertEquals(await gems(t, A), 500 - UP.price * 2);
  const top = await say(t, A, "топ бесед");
  assertMatch(top, /⭐ РЕКОМЕНДУЕМ:/);
  assert(top.indexOf("РЕКОМЕНДУЕМ") < top.indexOf("РЕЙТИНГ ВСЕХ БЕСЕД"), "блок над рейтингом");
  // продление прибавляет сутки к сроку, а не к «сейчас»
  const u0 = (await t.store.upGet(C[0]))!;
  await say(t, A, "поднять беседу да");
  assertEquals((await t.store.upGet(C[0]))! - u0, DAY);
  // не хватает кристаллов
  const p = (await t.store.getPlayer(A))!;
  p.gems = 10;
  await t.store.savePlayer(p);
  assertMatch(await say(t, A, "поднять беседу да"), new RegExp(`Нужно ${UP.price} 💎, у вас 10 💎`));
  assertEquals(await gems(t, A), 10);
  // срок вышел - блока нет
  t.advance(4 * DAY);
  assertNotMatch(await say(t, A, "топ бесед"), /РЕКОМЕНДУЕМ/);
});

Deno.test("подъём в топе бесед: мест не больше UP.slots, скрытую беседу не поднять", async () => {
  const t = await makeBot();
  await hero(t, A, 1000);
  for (const c of C) { await say(t, A, "привет", c); await link(t, c); }
  for (const c of C.slice(0, UP.slots)) assertMatch(await say(t, A, "поднять беседу да", c), /Беседа поднята/);
  assertMatch(await say(t, A, "поднять беседу да", C[UP.slots]), /места в «Рекомендуем» заняты\. Ближайшее освободится/);
  assertEquals(await gems(t, A), 1000 - UP.slots * UP.price);
  // уже поднятую можно продлить и при полных местах
  assertMatch(await say(t, A, "поднять беседу да", C[0]), /Беседа поднята/);
  await t.db.query("update eltar.chats set hidden = true where peer_id = $1", [C[1]]);
  assertMatch(await say(t, A, "поднять беседу да", C[1]), /скрыта из рейтинга/);
  assertNotMatch(await say(t, A, "топ бесед"), new RegExp(`join/AJQ1dabc${C[1] % 100}\\|`));
});
