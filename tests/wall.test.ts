// Летописец в комментариях группы и счётчики новостей на сайте.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { blog, BLOG } from "../supabase/functions/eltar/blog.ts";
import { WALL, WALL_OFF } from "../supabase/functions/eltar/wall.ts";

const U = 5101, V = 5102, G = -777;
async function wall() {
  const t = await makeBot();
  let id = 100;
  const say = async (text: string, x: Record<string, unknown> = {}) => {
    t.advance(6000);
    t.vk.reset();
    const did = await t.bot.wall.on({ id: ++id, from_id: U, owner_id: G, post_id: 7, text, ...x });
    const c = t.vk.calls.filter((c) => c.method === "wall.createComment");
    assertEquals(c.length, did ? 1 : 0);
    if (did) assertEquals([c[0].params.owner_id, c[0].params.from_group, c[0].params.post_id, c[0].params.reply_to_comment, c[0].params.guid], [G, 777, 7, id, `eltar-${id}`]);
    return did ? String(c[0].params.message) : "";
  };
  return { t, say };
}

Deno.test("комментарии: отвечает, когда зовут, и молчит в чужом разговоре", async () => {
  const { t, say } = await wall();
  for (const c of ["Красивый пост", "эльфы круче", "кто играет вечером?", "монетка", "спасибо", "рп", "рп чепуха какая-то", "сегодня рп обнять", "как дела?", ""]) assertEquals(await say(c), "", c);
  assertEquals(await say("Эль, привет", { from_id: G }), "", "себе не отвечаем");
  assertEquals(await say("Эль, привет", { owner_id: -5 }), "", "чужая стена");
  assertEquals(await say("Эль, ты сука"), "", "на брань молчим");
  for (const [c, re] of [
    ["Эль, помощь", /Вот что я умею/], ["эль", /Вот что я умею/], ["[club777|@eltarhroniks] привет", /\[id5101\|Игрок5101\], \S/], ["/кубик", /выпало [1-6]/],
    ["Как начать играть?", /vk\.me\/eltarhroniks/], ["что это за игра", /vk\.me/], ["Эль, монетка", /орёл|решка/], ["Эль, выбери чай или кофе", /«(чай|кофе)»/],
    ["Эль, шар мне повезёт?", /🔮/], ["Эль, шанс дождя", /%/], ["Эль, где рыбалка?", /«Рыбалка»[\s\S]*рыбалка/], ["Эль, герой", /ещё нет/], ["Эль, абракадабра", /Эль, /], ["Эль, спасибо", /, \S/],
  ] as [string, RegExp][]) {
    const a = await say(c);
    assertMatch(a, re, c);
    assert(!/[—–]| - /.test(a), a);
    assert(a.length <= WALL.max);
  }
  // ответ на слова группы - тоже обращение; имя, которое подставил ВК, не мешает
  assertMatch(await say("[club777|Хроники], предсказание", { reply_to_user: G }), /🥠/);
  await t.db.close();
});

Deno.test("комментарии: РП ответом человеку, без взрослого и вольного", async () => {
  const { t, say } = await wall();
  assertMatch(await say("рп обнять", { reply_to_user: V }), /\[id5101\|[\s\S]*\[id5102\|/);
  assertMatch(await say(`[id${V}|Вася], рп торт`, { reply_to_user: V }), /\[id5102\|/);
  for (const c of ["рп раздеть", "рп полапать", "рп стриптиз", "рп убить"]) assertEquals(await say(c, { reply_to_user: V }), "", c);
  assertMatch(await say("Эль, рп стриптиз", { reply_to_user: V }), /нет/);
  await t.db.close();
});

Deno.test("комментарии: герой, жалоба хозяину, норма на день, выключатель, забаненные", async () => {
  const { t, say } = await wall();
  await t.press(U, { a: "cls", c: "mage" });
  assertMatch(await say("Эль, герой"), /маг, 1 уровень/);
  assertMatch(await say("Эль, топ"), /1\. /);
  assertMatch(await say("Эль, как начать"), /ваш герой/);
  await t.store.kvSet("owner_id", "9001");
  assertMatch(await say("Эль, у меня не пришёл подарок"), /Передал хозяину/);
  await t.store.kvSet(WALL_OFF, "1");
  assertEquals(await say("Эль, кубик"), "");
  await t.store.kvSet(WALL_OFF, "");
  let n = 4;
  while (n < WALL.day && await say("Эль, кубик")) n++;
  assertEquals([n, await say("Эль, кубик")], [WALL.day, ""]);
  assertMatch(await say("Эль, кубик", { from_id: V }), /выпало/);
  t.advance(86_400_000);
  assertMatch(await say("Эль, кубик"), /выпало/);
  // два комментария подряд: второй без ответа
  t.advance(6000);
  assertEquals([await t.bot.wall.on({ id: 1, from_id: V, owner_id: G, post_id: 7, text: "Эль, кубик" }), await t.bot.wall.on({ id: 2, from_id: V, owner_id: G, post_id: 7, text: "Эль, кубик" })], [true, false]);
  await t.db.close();
});

Deno.test("блог: просмотр один на читателя, оценку можно сменить и снять, чужим сайтам отказ", async () => {
  const { t } = await wall();
  const who = "a".repeat(20), call = async (b: unknown, o: { ip?: string; origin?: string } = {}) => {
    const r = await blog(new Request("https://x.test/eltar/blog", { method: "POST", body: JSON.stringify(b), headers: { origin: o.origin ?? BLOG.site, "x-forwarded-for": o.ip ?? "1.1.1.1" } }), t.store, "salt");
    return [r.status, await r.json()];
  };
  assertEquals(await call({ s: ["saga", "nosuch"], who }), [200, { saga: { s: 0, l: 0, d: 0, me: 0 } }]);
  await call({ s: ["saga"], who, see: "saga" });
  assertEquals(await call({ s: ["saga"], who, see: "saga" }), [200, { saga: { s: 1, l: 0, d: 0, me: 0 } }]);
  assertEquals(await call({ s: ["saga"], who, see: "saga", v: 1 }), [200, { saga: { s: 1, l: 1, d: 0, me: 1 } }]);
  assertEquals(await call({ s: ["saga"], who, see: "saga", v: -1 }), [200, { saga: { s: 1, l: 0, d: 1, me: -1 } }]);
  assertEquals(await call({ s: ["saga"], who, see: "saga", v: 0 }), [200, { saga: { s: 1, l: 0, d: 0, me: 0 } }]);
  for (let i = 0; i < BLOG.perIp + 5; i++) await call({ s: ["saga"], who: `b${String(i).padStart(18, "0")}`, see: "saga" }, { ip: "2.2.2.2" });
  assertEquals((await call({ s: ["saga"], who }))[1].saga.s, 1 + BLOG.perIp);
  assertEquals((await call({ s: ["saga"], who }, { origin: "https://evil.example" }))[0], 403);
  assertEquals([(await call({ s: ["saga"], who: "x" }))[0], (await call({ s: "'; drop", who }))[0]], [400, 400]);
  const ip = (await t.db.query<{ ip: string }>("select ip from eltar.blog_seen limit 1")).rows[0].ip;
  assertNotMatch(ip, /1\.1\.1\.1/);
  await t.db.close();
});
