// Энергия: дела дня, костёр и фонарь на сайте, «Прилив сил»; стикеры Эля.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { EN, silaApi, silaCode } from "../supabase/functions/eltar/energy.ts";
import { eventOf, HOT, moodOf, STICKERS, Stickers } from "../supabase/functions/eltar/stickers.ts";

const MIN = 60_000, A = 5101, C = 2_000_000_051;
const view = (t: any) => t.vk.last("messages.edit");
async function hero(gems = 0, energy = 0) {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  const set = async (d: Record<string, unknown>, g = gems) => {
    const p = (await t.store.getPlayer(A))!;
    Object.assign(p.data, d);
    p.gems = g;
    p.level = 6;
    await t.store.savePlayer(p);
  };
  await set({ energy, enTs: t.now() });
  return { t, set, get: async () => (await t.store.getPlayer(A))! };
}

Deno.test("энергия: экран с делами дня, ссылки именные, слово «энергия»", async () => {
  const { t } = await hero(3);
  await t.msg(A, "энергия");
  const m = t.vk.last();
  assertMatch(m.message, /Сейчас: 0\/30[\s\S]*▫ костёр на нашем сайте: \+15[\s\S]*фонарь[\s\S]*рыбу: \+5/);
  const links = JSON.stringify(m.keyboard).match(/sila=[sb]\.\d+\.[0-9a-f]{20}/g) ?? [];
  assertEquals(links.length, 2);
  await t.press(A, { a: "refill" }); // 3 кристалла вместо 5: показываем тот же экран
  assertMatch(view(t).message, /⚡ Энергия\n/);
  await t.db.close();
});

Deno.test("энергия с сайта: раз в день, сверх полной не сгорает, чужой код не подходит", async () => {
  const { t, get, set } = await hero();
  await set({ energy: 25 });
  const num = (await get()).num!, day = new Date(t.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  const api = silaApi({ seal: "x", now: t.now, find: (n) => t.store.playerByNum(n), give: (u, k) => t.bot.sila(u, k) });
  const post = async (b: unknown, origin = "https://eltar.gitverse.site") => {
    const r = await api(new Request("https://x/eltar/sila", { method: "POST", headers: { origin }, body: JSON.stringify(b) }));
    return [r.status, await r.json()] as [number, any];
  };
  const c = await silaCode("x", num, day);
  assertEquals(await post({ k: "s", n: num, c }), [200, { n: 15, energy: 40 }]);
  assertEquals((await post({ k: "s", n: num, c }))[1].n, 0);
  assertEquals((await post({ k: "b", n: num, c }))[1], { n: 15, energy: 55 });
  assertEquals((await post({ k: "b", n: num + 1, c }))[0], 401);
  assertEquals((await post({ k: "x", n: num, c }))[0], 400);
  assertEquals((await post({ k: "s", n: num, c }, "https://evil.example"))[0], 403);
  t.advance(24 * 60 * MIN);
  assertEquals((await post({ k: "s", n: num, c }))[0], 401, "вчерашняя ссылка");
  assertEquals((await post({ k: "s", n: num, c: await silaCode("x", num, new Date(t.now() + 3 * 3_600_000).toISOString().slice(0, 10)) }))[1].n, 15);
  assertEquals((await get()).data.energy, 70);
  await t.db.close();
});

Deno.test("прилив сил: покупка с подтверждением, час боёв без энергии, раз в день", async () => {
  const { t, get, set } = await hero(100, 0);
  await t.press(A, { a: "enS" });
  assertMatch(view(t).message, /Подтвердите покупку[\s\S]*Цена: 25 💎/);
  assertEquals((await get()).gems, 100);
  await t.press(A, { a: "enS", ok: 1 });
  assertMatch(view(t).message, /Прилив сил: ещё 60 минут/);
  assertEquals((await get()).gems, 75);
  await t.press(A, { a: "go", l: 1 });
  assertMatch(view(t).message, /Ход 1/);
  assertEquals((await get()).data.energy, 0);
  await set({ battle: null }, 75);
  t.advance(61 * MIN);
  await t.press(A, { a: "enS", ok: 1 });
  assertEquals((await get()).gems, 75, "второй раз за день не продаём");
  await t.msg(A, "энергия");
  assert(!/Прилив сил: ещё/.test(t.vk.last().message));
  await t.db.close();
});

Deno.test("энергия за рыбу: один раз в день", async () => {
  const { t, get, set } = await hero();
  for (let i = 0; i < 2; i++) {
    await set({ energy: 0, enTs: t.now(), fish: { n: 0, v: 0, rec: {}, got: 0, c: 5, t: t.now() } } as any);
    await t.press(A, { a: "fsC" });
    const p = await get();
    await t.press(A, { a: "fsP", x: p.data.fish!.q!.x });
    if (!i) assertMatch(view(t).message, /\+5 энергии/);
    assertEquals((await get()).data.energy, i ? 0 : EN.deed);
  }
  await t.db.close();
});

Deno.test("стикеры: повод находится в словах, обычная речь его не даёт", () => {
  const w: Record<string, string | null> = {
    "Эль, спасибо!": "thanks", "привет": "hi", "доброе утро всем": "morning", "спокойной ночи": "night", "Эль, ты молодец": "top", "ахахах": "laugh",
    "мне грустно": "sad", "с днём рождения": "gift", "с новым годом": "year", "хочу есть": "food", "Эль, я тебя люблю": "love",
    "какая погода в Москве": null, "курс доллара": null, "расскажи про замок": null, "ждун": null, "погода на 3 дня": null, "какой сегодня день": null, "с днюхой": "gift", "куплю меч": null,
  };
  for (const [t, m] of Object.entries(w)) assertEquals(moodOf(t), m, t);
  assertEquals(eventOf("🎂 Сегодня день рождения у Рины!"), "gift");
  assertEquals(eventOf("🎂 Записал: 12 мая"), null);
  const no = [95112, 86050, 84654, 63274, ...HOT, 5805, 2464, 16918, 16920, 16922, 16923, 19790, 17986, 18750, 9048, 9050, 19500, 19503, 19507, 19893];
  for (const l of Object.values(STICKERS)) for (const id of l) assert(!no.includes(id));
});

Deno.test("стикеры: ответ на стикер, пауза, выключатель, отказ ВК не ломает беседу", async () => {
  const { t } = await hero();
  const st = () => t.vk.calls.filter((c: any) => c.params.sticker_id).length, sticker = { attachments: [{ type: "sticker" }] };
  await t.msg(A, "", sticker);
  assertEquals(st(), 1, "в личке");
  const el = { ...sticker, reply_message: { from_id: -777, text: "Привет!" } };
  await t.msg(A, "", { ...sticker, peer_id: C });
  assertEquals(st(), 1, "чужой стикер в беседе не трогаем");
  await t.msg(A, "", { ...el, peer_id: C });
  assertEquals(st(), 2);
  await t.msg(A, "", { ...el, peer_id: C });
  assertEquals(st(), 2, "не чаще раза в минуту");
  t.advance(20 * MIN);
  await t.bot.chat.extra.setExt(C, { stk: false });
  await t.msg(A, "", { ...el, peer_id: C });
  assertEquals(st(), 2, "админ выключил");
  await t.bot.chat.extra.setExt(C, { stk: null });
  t.bot.sticks.chance = 1;
  await t.msg(A, "Эль, какие у нас правила", { peer_id: C });
  assertEquals(st(), 2, "без повода стикера нет");
  await t.msg(A, "Эль, спасибо", { peer_id: C });
  assertEquals(st(), 3, "за спасибо");
  await t.msg(A, "Эль, спасибо", { peer_id: C });
  assertEquals(st(), 3, "не чаще раза в 10 минут");
  await t.db.close();
});

Deno.test("стикеры: после отказа ВК пробуем другой, но не бесконечно", async () => {
  let n = 0, fails = 2;
  const go = () => new Stickers({ store: {} as any, now: () => 0, ext: () => Promise.resolve({}), call: () => (n++, n <= fails ? Promise.reject(new Error("VK 100: this sticker is not available")) : Promise.resolve([{}])) }).back(1, true);
  assertEquals([await go(), n], [true, 3]);
  [n, fails] = [0, 99];
  assertEquals([await go(), n], [false, 3]);
});

Deno.test("стикеры: зайка только в беседах, где раздел 18+ открыт", async () => {
  const seen = async (peer: number, rp18?: boolean) => {
    const ids: number[] = [];
    const k = new Stickers({ store: { use: () => Promise.resolve(0) } as any, now: () => 0, ext: () => Promise.resolve({ rp18 } as any), call: (_m, p) => (ids.push(p.sticker_id as number), Promise.resolve([{}])) });
    k.chance = 1;
    for (let i = 0; i < 300; i++) await k.after(peer, "Эль, я тебя люблю");
    assertEquals(ids.length, 300);
    return ids.some((x) => HOT.includes(x));
  };
  assertEquals([await seen(C), await seen(C, false), await seen(A)], [true, false, false]);
});
