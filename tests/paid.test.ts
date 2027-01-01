// Платные функции бесед (paid.ts): подъём в «топе бесед».
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { markOk, PREM, UP } from "../supabase/functions/eltar/paid.ts";
import { mskDay } from "../supabase/functions/eltar/progress.ts";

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

Deno.test("копилка беседы: вклад, журнал, подъём из копилки только модератору", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await hero(t, A, 100);
  await hero(t, B, 100);
  await say(t, A, "привет");
  await link(t, C[0]);
  assertMatch(await say(t, A, "копилка"), /Копилка беседы: 0 💎/);
  assertMatch(await say(t, A, "копилка положить 30"), /кладёт в копилку беседы 30 💎\. Теперь в копилке 30 💎/);
  assertMatch(await say(t, B, "копилка положить 30"), /Теперь в копилке 60 💎/);
  assertMatch(await say(t, B, "копилка положить 500"), /Не хватает: у вас 70 💎/);
  assertEquals([await gems(t, A), await gems(t, B)], [70, 70]);
  assertMatch(await say(t, A, "копилка"), /Копилка беседы: 60 💎[\s\S]*\+30 💎 вклад/);
  // тратить копилку - право «bank», как у казны: у простого участника его нет
  assertMatch(await say(t, B, "поднять беседу из копилки да"), /прав|доступ|модератор|админ/i);
  assertEquals((await t.store.potView(C[0])).pot, 60);
  assertMatch(await say(t, A, "поднять беседу из копилки да"), new RegExp(`Потрачено ${UP.price} 💎 из копилки, осталось в копилке ${60 - UP.price} 💎`));
  assertEquals(await gems(t, A), 70, "свои кристаллы модератора целы");
  assertMatch(await say(t, A, "поднять беседу из копилки да"), new RegExp(`В копилке ${60 - UP.price} 💎, нужно ${UP.price} 💎`));
  assertMatch(await say(t, A, "топ бесед"), /РЕКОМЕНДУЕМ/);
});

Deno.test("премиум беседы: знак, покупка своими и из копилки, золото в казну раз в день, продление из копилки", async () => {
  assert(markOk("🐉") && markOk("🔥🐉") && markOk("❤️"));
  assert(!markOk("abc") && !markOk("1") && !markOk("🐉🐉🐉") && !markOk("🐉 x") && !markOk("https://x"));
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await hero(t, A, 400);
  await hero(t, B, 10);
  await say(t, A, "привет");
  await link(t, C[0]);
  assertMatch(await say(t, A, "премиум беседы"), new RegExp(`Цена: ${PREM.price} 💎 на ${PREM.days} дней`));
  assertEquals(await gems(t, A), 400);
  // знак только с Премиумом
  assertMatch(await say(t, A, "знак беседы 🐉"), /часть Премиума/);
  assertMatch(await say(t, B, "премиум беседы купить да"), new RegExp(`Нужно ${PREM.price} 💎, у вас 10 💎`));
  assertMatch(await say(t, A, "премиум беседы купить да"), /У беседы Премиум до/);
  assertEquals(await gems(t, A), 400 - PREM.price);
  // знак ставит только админ
  assertNotMatch(await say(t, B, "знак беседы 🐉"), /поставлен/);
  assertMatch(await say(t, A, "знак беседы abc"), /одна или две эмодзи/);
  assertMatch(await say(t, A, "знак беседы 🐉"), /Знак беседы поставлен/);
  assertMatch(await say(t, A, "топ бесед"), /🐉 \[https:\/\/vk\.me\/join\/[^|]+\|[^\]]+\] 💎 \(1 место\)/);
  // золото в казну раз в день
  const day = mskDay(t.now()), g0 = (await t.store.bankView(C[0])).gold;
  await t.bot.paid.tick(day);
  await t.bot.paid.tick(day);
  assertEquals((await t.store.bankView(C[0])).gold - g0, PREM.gold);
  // из копилки - только модератору; копилка кончилась - Премиум продлевается сам, если в ней хватает
  await say(t, A, `копилка положить ${PREM.price}`);
  assertNotMatch(await say(t, B, "премиум беседы из копилки да"), /Премиум до/);
  t.advance((PREM.days + 1) * DAY);
  assertNotMatch(await say(t, A, "топ бесед"), /🐉/);
  const r = await t.bot.paid.tick(mskDay(t.now()));
  assertMatch(r, /продлено 1/);
  assertEquals((await t.store.potView(C[0])).pot, 0);
  assert((await t.store.premGet(C[0])).until! > t.now() + (PREM.days - 1) * DAY);
  assertMatch(await say(t, A, "копилка"), /Премиум, продлил сам/);
  // без копилки продлевать нечем
  t.advance((PREM.days + 1) * DAY);
  assertMatch(await t.bot.paid.tick(mskDay(t.now())), /продлено 0/);
});
