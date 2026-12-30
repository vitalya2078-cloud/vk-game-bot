// «Что дальше», первые шаги, поиск раздела, обновление клавиатуры, промокоды.

import { MEDIA_KEYS } from "../supabase/functions/eltar/media.ts";
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { kbPayloads, makeBot, offers } from "./harness.ts";
import { ALL, crumb, find, FIND, lockOf, parentOf, pathOf, PLACES, rootOf, STEPS, TREE } from "../supabase/functions/eltar/nav.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

const A = 901, B = 902;
type T = Awaited<ReturnType<typeof makeBot>>;
const lastAny = (t: T) => [...t.vk.calls].reverse().find((c) => c.method === "messages.send" || c.method === "messages.edit")!.params;
const acts = (t: T) => kbPayloads(lastAny(t)).map((p) => p.a);

Deno.test("поиск: слова, фразы, опечатки, пустое; каждая кнопка открывается", async () => {
  const top = (s: string) => find(s)[0]?.b;
  assertEquals(top("где продать вещь"), "🎒 Сумка");
  assertEquals(top("заточка"), "⚒ Кузница");
  assertEquals(top("кузнеца"), "⚒ Кузница");
  assertEquals(top("питомцы мои"), "🐾 Питомцы");
  assertEquals(top("как лечиться"), "🧪 Выпить зелье");
  assertEquals(top("хочу сменить имя"), "✏ Ник");
  assertEquals(find("ъъъ эээ"), []);
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  for (const f of FIND) {
    t.vk.reset();
    t.advance(6000);
    await t.press(A, f.a);
    const ans = t.vk.calls.find((c) => c.method === "messages.sendMessageEventAnswer")!.params;
    assert(!String(ans.event_data ?? "").includes("уже не работает"), f.b);
  }
  await t.msg(A, "где бы мне продать меч");
  assertMatch(lastAny(t).message, /Вот что нашлось[\s\S]*Сумка/);
  await t.msg(A, "абракадабра");
  assertMatch(lastAny(t).message, /такого в ней нет/);
  assertEquals(acts(t), [undefined, "home"]);
  await t.msg(A, "найти");
  assertMatch(lastAny(t).message, /☰ Всё, что есть в Эльтаре[\s\S]*Настройки/);
  await t.db.close();
});

Deno.test("новичок без героя пишет что угодно: сразу выбор класса", async () => {
  const t = await makeBot();
  await t.msg(A, "а что тут делать");
  assert(kbPayloads(lastAny(t)).some((p) => p.a === "cls" || p.a === "clsV"));
  await t.db.close();
});

Deno.test("первые шаги: каждый шаг кнопкой с одного экрана, подарок один раз", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  const menu = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assertMatch(menu.message, /«Главная»/);
  assertEquals(kbPayloads(menu).slice(0, 3).map((p) => p.a), ["home", "map", "hero"], "главные кнопки первые");
  await t.press(A, { a: "tut", i: 0 });
  assertEquals((await t.store.getPlayer(A))!.data.tut!.n, 0, "без дела подарка нет");
  for (let i = 0; i < STEPS.length; i++) {
    await t.press(A, { a: "nx" });
    assertMatch(lastAny(t).message, new RegExp(`Первые шаги: ${i + 1} из 6`));
    assertEquals(kbPayloads(lastAny(t))[0].a, i === STEPS.length - 1 ? "go" : STEPS[i].a.a); // последний шаг ведёт сразу в бой
    if (i === 0) {
      await t.db.query("update eltar.players set data = jsonb_set(data, '{hp}', '100000') where id = $1", [A]);
      await t.press(A, STEPS[0].a);
      assert(!acts(t).includes("nx"), "в бою лишних кнопок нет");
      for (let k = 0; k < 60 && (await t.store.getPlayer(A))!.data.battle; k++) await t.press(A, { a: "act", x: "hit" });
      if (!(await t.store.getPlayer(A))!.data.wins) throw new Error("новичок проиграл первый бой");
      assertMatch(lastAny(t).message, /вас ждёт подарок/);
    } else if (i === 4) {
      await t.db.query("update eltar.players set data = jsonb_set(data, '{c}', coalesce(data->'c','{}') || '{\"quests\":1}') where id = $1", [A]);
    } else if (i === 5) await t.db.query("update eltar.players set level = 5 where id = $1", [A]);
    else if (i === 3) await t.press(A, { a: "gs", k: "ore", h: 0.5 }), await t.db.query("update eltar.players set data = jsonb_set(data, '{c}', coalesce(data->'c','{}') || '{\"gather\":1}') where id = $1", [A]);
    else await t.press(A, STEPS[i].a);
    const before = (await t.store.getPlayer(A))!.gold;
    await t.press(A, { a: "tut", i });
    assertMatch(lastAny(t).message, /Получено/);
    await t.press(A, { a: "tut", i });
    assertEquals((await t.store.getPlayer(A))!.gold, before + STEPS[i].gold, `шаг ${i + 1}: один раз`);
  }
  await t.press(A, { a: "nx" });
  assertMatch(lastAny(t).message, /Что дальше/);
  assert(!/Первые шаги/.test(lastAny(t).message));
  assert(kbPayloads(lastAny(t)).length <= 6);
  await t.db.close();
});

Deno.test("готовые дела сверху; старый герой: новая клавиатура один раз; под итогом есть «дальше»", async () => {
  const t = await makeBot();
  const d = newPlayerData(t.now());
  d.gather = { kind: "ore", start: 0, end: 1 } as typeof d.gather;
  await t.store.createPlayer(B, "Ветеран", "mage", 100, d);
  await t.press(B, { a: "nx" });
  const sent = t.vk.calls.filter((c) => c.method === "messages.send" && /Кнопки внизу теперь всегда/.test(c.params.message));
  assertEquals(sent.length, 1);
  assertEquals(kbPayloads(sent[0].params)[0].a, "home");
  assertEquals(kbPayloads(t.vk.last("messages.edit")).slice(0, 2).map((p) => p.a), ["gc", "daily"]);
  t.vk.reset();
  await t.press(B, { a: "gc" });
  assert(t.vk.calls.flatMap((c) => kbPayloads(c.params)).some((p) => p.a === "cat"), "под итогом - дорога в «Дела»");
  assertEquals(kbPayloads(t.vk.last("messages.send")), [{ a: "rw" }], "промысел закрыл задание дня: весть с наградой");
  assert(!t.vk.sent().some((x) => /Кнопки внизу теперь всегда/.test(x)));
  await t.db.query("update eltar.players set data = jsonb_set(data, '{energy}', '0') where id = $1", [B]);
  await t.db.close();
});

Deno.test("промокод: создаёт владелец, один раз на героя, лимит, срок, закрытие", async () => {
  const t = await makeBot({ owner: A });
  for (const u of [A, B, 903]) {
    await t.press(u, { a: "cls", c: "mage" });
    await t.press(u, { a: "nmK" });
  }
  await t.msg(B, "промокод создать ХАЛЯВА 500 10 100 7");
  assertMatch(lastAny(t).message, /Такого промокода нет/);
  await t.msg(A, "промокод создать зима 500 10 1");
  assertMatch(lastAny(t).message, /По порядку/);
  await t.msg(A, "промокод создать зима 500 10 1 7");
  assertMatch(lastAny(t).message, /ЗИМА готов[\s\S]*Текст для поста/);
  const g = (await t.store.getPlayer(B))!;
  t.advance(6000);
  await t.msg(B, "промокод Зима");
  assertMatch(lastAny(t).message, /принят/);
  const g2 = (await t.store.getPlayer(B))!;
  assertEquals([g2.gold - g.gold, g2.gems - g.gems], [500, 10]);
  t.advance(6000);
  await t.msg(B, "промокод зима");
  assertMatch(lastAny(t).message, /уже вводили/);
  await t.msg(903, "промокод зима");
  assertMatch(lastAny(t).message, /закончился/);
  await t.msg(A, "промокод создать ЛЕТО 5 0 9 7");
  await t.msg(A, "промокод закрыть лето");
  t.advance(6000);
  await t.msg(903, "промокод лето");
  assertMatch(lastAny(t).message, /закончился/);
  await t.msg(A, "промокод");
  assertMatch(lastAny(t).message, /взяли 1 из 1/);
  await t.db.close();
});

Deno.test("на каждом экране есть дорога назад: «◀» или кнопки раздела внизу, «◀» ведёт на рабочий экран", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  const p = (await t.store.getPlayer(A))!;
  p.level = 40;
  p.gold = 50_000;
  delete p.data.tut;
  await t.store.savePlayer(p);
  const screens = ["bag", "forge", "mkt", "auc", "set", "daily", "q", "ct", "fsh", "ex", "hs", "gather", "wk", "wb", "wbL", "arena", "top", "dlF", "ab",
    "tal", "pets", "ach", "ttl", "aw", "bst", "story", "rb", "heroF", "fr", "inv", "duo", "mn", "fam", "guild", "pass", "hlp", "help", "about", "pio"];
  for (const a of screens) {
    t.vk.reset();
    t.advance(2000);
    await t.press(A, { a: "home" }); // внизу все разделы: из чужого раздела «◀» есть всегда
    await t.press(A, { a });
    const v = lastAny(t), rows = v.keyboard.buttons, tail = rows.at(-1);
    assert(tail[0].action.label.startsWith("◀ "), `${a}: нет «назад», ряд ${tail.map((b: any) => b.action.label)}`);
    assertEquals(tail.length, 1, `${a}: «Главная» внизу, под сообщением её нет`);
    assertMatch(v.message, /^📍 .+ › /, `${a}: видно, где вы`);
    assertEquals(rows.flat().filter((b: any) => b.action.payload === tail[0].action.payload).length, 1, `${a}: «назад» один раз`);
    t.vk.reset();
    await t.press(A, JSON.parse(tail[0].action.payload));
    assert(offers(t).length, `${a}: «назад» открывается`);
  }
  t.advance(6000);
  await t.msg(A, "рынок");
  assertEquals(lastAny(t).keyboard.buttons.at(-1)[0].action.label, "◀ Вещи", "и когда экран открыт словом");
  await t.press(A, { a: "refill" });
  await t.db.close();
});

Deno.test("картинки: у каждого ключа есть файл, раздел показывает свою", async () => {
  for (const k of MEDIA_KEYS) assert((await Deno.stat(`assets/media/${k}.jpg`)).size > 1000, k);
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  for (const [i, k] of MEDIA_KEYS.entries()) await t.store.mediaSet(k, `-777_${i}`, null);
  t.advance(700_000);
  (t.bot as any).mediaTs = 0;
  for (const [a, k] of [["shop", "shop"], ["forge", "forge"], ["mkt", "market"], ["hs", "home"], ["fsh", "fishing"], ["q", "quests"], ["guild", "guild"], ["daily", "treasure"]]) {
    t.advance(3000);
    await t.press(A, { a });
    assertEquals(lastAny(t).attachment, `photo-777_${MEDIA_KEYS.indexOf(k)}`, a);
  }
  await t.db.close();
});

async function hero(t: T, lv: number) {
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  const p = (await t.store.getPlayer(A))!;
  p.level = lv;
  delete p.data.tut;
  await t.store.savePlayer(p);
}

Deno.test("дерево: каждый экран карты лежит там, где нарисован, и путь ведёт к главной", () => {
  assertEquals(TREE.length, 9, "восемь разделов и настройки");
  for (const b of TREE) {
    assert(b.in.length <= 9, `${b.k}: кнопки не поместятся`);
    for (const l of b.in) if (l.a.a !== "map" && l.a.a !== "cat") assertEquals(rootOf(l.a), b.k, l.b);
  }
  for (const b of ALL.slice(TREE.length)) for (const l of b.in) assert(pathOf(l.a).includes(b.k), l.b);
  const all = ALL.flatMap((b) => b.in.map((l) => JSON.stringify(l.a)));
  assertEquals(new Set(all).size, all.length, "у функции одно место");
  for (const x of Object.values(PLACES)) assert(x.a.a === "home" || parentOf(x.a), x.b);
  assertEquals(crumb({ a: "forge" }), "📍 Вещи › Кузница");
  assertEquals(crumb({ a: "rrV", i: 1 }), "📍 Вещи › Кузница");
  assertEquals(crumb({ a: "tal" }), "📍 Герой › Таланты");
  assertEquals(crumb({ a: "wbD", b: 1 }), "📍 Походы › Босс мира › История");
  assertEquals([crumb({ a: "hero" }), crumb({ a: "home" }), crumb({ a: "cat", c: "gear" })], ["", "", ""]);
  assertEquals(pathOf({ a: "how", k: "nick" }), ["more"]);
});

Deno.test("главная: герой, важное дело, все разделы; карта раскрывает раздел; с раздела видно дорогу домой", async () => {
  const t = await makeBot();
  await hero(t, 60);
  for (const w of ["меню", "главная", "начать"]) {
    t.advance(3000);
    await t.msg(A, w);
    assertMatch(lastAny(t).message, /^🏠 Главная[\s\S]*Энергия[\s\S]*Сейчас важнее всего/, w);
  }
  // под главной - дела, двери в разделы внизу
  assert(!acts(t).includes("hero") && !acts(t).includes("trk"), "разделы внизу, а не под сообщением");
  assert(acts(t).includes("cat"), "настройки - на Главной");
  const doors = t.bot.mainKeyboard().buttons.flat().map((b: any) => JSON.parse(b.action.payload).a);
  assertEquals(doors, ["home", "map", "q", "daily", "hero", "bag", "bz", "shop", "mb", "find"], "внизу дела, а не разделы");
  for (const b of TREE) {
    t.advance(3000);
    await t.press(A, { a: "find", s: b.k });
    const got = kbPayloads(lastAny(t)), p = (await t.store.getPlayer(A))!;
    for (const l of b.in) {
      assertMatch(lastAny(t).message, new RegExp(l.b.replace(/^[^\p{L}]+/u, "")), l.b);
      if (!lockOf(p, l.a)) assert(got.some((x) => x.a === l.a.a && x.k === l.a.k), `${b.k}: кнопка ${l.b}`);
    }
    assert(got.some((x) => x.a === "find" && !x.s), `${b.k}: назад к карте`);
    assert(lastAny(t).keyboard.buttons.every((r: any) => rowFits(r)), `${b.k}: подписи видны целиком`);
  }
  // новичку закрытое показано, но кнопки нет
  await t.db.query("update eltar.players set level = 1 where id = $1", [A]);
  await t.press(A, { a: "find", s: "map" });
  assertMatch(lastAny(t).message, /🔒 Арена\n\s+откроется на \d+ уровне/);
  assert(!acts(t).includes("arena"));
  await t.db.close();
});

Deno.test("нижние кнопки: везде одни и те же, каждая открывает экран, лишних сообщений нет", async () => {
  const t = await makeBot();
  await hero(t, 60);
  for (const a of ["map", "home"]) await t.press(A, { a }); // разовые вести позади
  const sends = () => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params);
  const low = () => sends().filter((x) => x.keyboard && !x.keyboard.inline).at(-1)?.keyboard;
  const tap = async (p: Record<string, unknown>) => { t.advance(3000); t.vk.reset(); await t.msg(A, "кнопка", { payload: JSON.stringify(p) }); };
  const kb = t.bot.mainKeyboard((await t.store.getPlayer(A))!);
  assert(kb.buttons.length <= 5 && kb.buttons.every((r: any) => rowFits(r)));
  for (const p of [...TREE.map((b) => PLACES[b.k].a), ...kb.buttons.flat().map((x: any) => JSON.parse(x.action.payload))]) {
    await tap(p);
    assertEquals(sends().length, 1, JSON.stringify(p));
    assert(!low(), `${JSON.stringify(p)}: кнопки внизу не меняются`);
    assert(!/не понял|ошибк/i.test(sends()[0].message), sends()[0].message);
  }
  // раздел: из него или с него в одно нажатие видно всё, что в нём лежит
  for (const b of TREE) {
    await tap(PLACES[b.k].a);
    const got = kbPayloads(lastAny(t)), p = (await t.store.getPlayer(A))!;
    assert(got.some((x) => x.a === "find" || x.c === "pvp") || b.in.every((l) => lockOf(p, l.a) || got.some((x) => x.a === l.a.a)), `${b.k}: ${JSON.stringify(got)}`);
  }
  // внутри раздела правим на месте
  await t.press(A, { a: "cat", c: "gear" }, A, 77);
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "forge" }, A, 77);
  assertEquals(sends().length, 0);
  await t.db.close();
});

Deno.test("моя кнопка: выбрал дело - оно внизу; пульт ставит только владелец", async () => {
  const t = await makeBot({ owner: B });
  await hero(t, 60);
  const sends = () => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params);
  await t.press(A, { a: "home" });
  await t.press(A, { a: "mb" });
  assert(!acts(t).includes("mbS"), "пульт игроку не предлагаем");
  await t.press(A, { a: "mb", s: "life" });
  assert(kbPayloads(lastAny(t)).some((p) => p.a === "mbS" && p.k === "fsh"));
  t.vk.reset();
  await t.press(A, { a: "mbS", k: "fsh" });
  assert(sends().at(-1)!.keyboard.buttons.flat().some((x: any) => /Рыбалка/.test(x.action.label)));
  t.advance(3000);
  await t.press(A, { a: "mbS", k: "ow" });
  assertEquals((await t.store.getPlayer(A))!.data.mb, "fsh");
  await t.press(A, { a: "ow" });
  await t.press(A, { a: "owS", k: "e", s: "g", p: "content.BALANCE.energyMax" });
  assert(!t.vk.calls.some((c) => /Пульт хозяина|Сейчас:/.test(String(c.params.message ?? ""))));
  await t.db.close();
});
