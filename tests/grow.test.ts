// Игра открывается по мере роста: нижние кнопки, весть о новом, уроки; одно место - одно название.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, offers } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { growNews, lessonName, lessonView, lessonsView } from "../supabase/functions/eltar/grow.ts";
import { LESSONS } from "../supabase/functions/eltar/lessons.ts";
import { QUESTS } from "../supabase/functions/eltar/meta.ts";
import { needSnack } from "../supabase/functions/eltar/snack.ts";
import { EARLY, KB_VER, PLACES, SECT, shutAt, TREE } from "../supabase/functions/eltar/nav.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 1001;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send" || c.method === "messages.edit").map((c) => c.params);
const low = (t: T) => said(t).filter((x) => x.keyboard?.inline === false).at(-1);
const names = (x: any): string[] => x.keyboard.buttons.flat().map((b: any) => b.action.label);
const level = (t: T, l: number) => t.db.query("update eltar.players set level = $1, data = data - 'tut' where id = $2", [l, A]);

Deno.test("уроки: у каждого раздела и функции свой, три строки без тире", () => {
  for (const k of [...Object.keys(SECT), ...Object.keys(EARLY).filter((k) => EARLY[k].t && !["card", "ttl"].includes(k))]) assert(LESSONS[k], `нет урока: ${k}`);
  for (const [k, v] of Object.entries(LESSONS)) {
    assertEquals(v.length, 3, k);
    for (const s of v) assert(!/[–—]/.test(s) && s.length >= 30 && s.length <= 130, `${k}: ${s}`);
    assert(/^[^\p{L}]+\p{L}/u.test(lessonName(k)), `${k}: ${lessonName(k)}`);
  }
});

Deno.test("рост: на каждом уровне кнопки влезают, всё новое названо, к сотому открыто всё", () => {
  const p: any = { level: 1, cls: "warrior", data: newPlayerData(0) }, seen = new Set<string>();
  for (let l = 2; l <= 100; l++) {
    p.level = l;
    const x = growNews(p, l - 1);
    if (!x) continue;
    assert(x.news.kb.buttons.every(rowFits), `${l}: ${JSON.stringify(x.news.kb.buttons)}`);
    for (const b of x.news.kb.buttons.flat()) seen.add(JSON.parse(String(b.action.payload)).k);
    if (x.low) for (const k of x.sect) assertMatch(x.low, new RegExp(PLACES[k].b));
  }
  for (const k of Object.keys(LESSONS)) {
    assert(seen.has(k), `не объявлено: ${k}`);
    assert(lessonView(p, k).kb.buttons.every(rowFits), k);
    assertMatch(lessonView(p, k).text, /✨[\s\S]*👣[\s\S]*💡/);
  }
  for (const s of ["", "menu", ...TREE.map((b) => b.k)]) assert(lessonsView(p, s).kb.buttons.every(rowFits), s);
  // сразу через много уровней: одна весть, не больше восьми уроков
  const big = growNews(p, 1)!;
  assert(big.news.kb.buttons.flat().length <= 9);
  p.level = 3;
  assertMatch(lessonView(p, "guild").text, /🔒[\s\S]*на 6 уровне/);
  p.data.rb = 1;
  assertEquals(growNews(p, 1), null, "после перерождения всё открыто");
});

Deno.test("через бота: у новичка пять кнопок, с уровнем приходят новые и урок, один раз", async () => {
  const t = await makeBot({ grow: true });
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  assertEquals(names(low(t)), ["🏠 Главная", "❓ Помощь", "⚔ Бой", "👤 Герой", "🎒 Вещи"]);
  t.advance(3000);
  await t.press(A, { a: "home" });
  assert(!offers(t).some((p) => p.a === "cat" && ["trk", "mir", "soc", "life"].includes(p.c)), "закрытых разделов на главной нет");
  await level(t, 2);
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "hero" });
  const news = said(t).slice(-2);
  assertMatch(news[0].message, /🔓 2 уровень[\s\S]*Лавка[\s\S]*Дела/);
  assert(names(news[0]).includes("🏪 Лавка") && !names(news[0]).includes("🛤 Тракт"));
  assertMatch(news[1].message, /Летописец учит новому[\s\S]*Кузница/);
  const go = kbPayloads(news[1]).find((x) => x.k === "forge")!;
  t.advance(3000);
  await t.press(A, go);
  assertMatch(said(t).at(-1)!.message, /🎓 Урок: ⚒ Кузница[\s\S]*👣/);
  assert(offers(t).some((p) => p.a === "forge"), "«Попробовать» ведёт в кузницу");
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "hero" });
  assert(!said(t).some((x) => /учит новому|новые кнопки/.test(x.message)), "второй раз не рассказываем");
  // закрытое не открыть ни словом, ни старой кнопкой, ни командой с числом
  for (const [w, l] of [["тракт", 8], ["гильдия", 6], ["гильдия создать Волки", 6], ["дуэль 1", 7], ["лабиринт", 5], ["кости 10", 4], ["аукцион", 9], ["друзья", 3], ["лс 1 привет", 3], ["раскол", 10]] as [string, number][]) {
    t.advance(3000);
    await t.msg(A, w);
    assertMatch(said(t).at(-1)!.message, new RegExp(`🔒[\\s\\S]*Откроется на ${l} уровне`), w);
  }
  t.advance(3000);
  await t.press(A, { a: "arena" });
  assertMatch(said(t).at(-1)!.message, /🔒[\s\S]*Откроется на 5 уровне/);
  // а это нужно всегда
  for (const w of ["лавка", "кузница", "дар", "помощь", "настройки", "пропуск", "герой", "сумка", "рыбалка"]) {
    t.advance(3000);
    await t.msg(A, w);
    assert(!/🔒/.test(said(t).at(-1)!.message), `${w}: ${said(t).at(-1)!.message}`);
  }
  t.advance(3000);
  await t.msg(A, "карта");
  assertMatch(said(t).at(-1)!.message, /🔒 Тракт[\s\S]*откроется на 8 уровне/);
  await t.msg(A, "уроки");
  assertMatch(said(t).at(-1)!.message, /🎓 Уроки/);
  await level(t, 60);
  t.advance(3000);
  await t.press(A, { a: "home" });
  assertEquals(names(low(t)).length, 13, "взрослому герою всё меню");
  await t.db.close();
});

Deno.test("кто играл раньше: ни вестей, ни пропавших кнопок", async () => {
  const t = await makeBot({ grow: true }), d = { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0 };
  delete d.sn;
  await t.store.createPlayer(A, "Старожил", "warrior", 100, d as any);
  await level(t, 30);
  await t.press(A, { a: "hero" });
  assert(!said(t).some((x) => /учит новому|новые кнопки/.test(x.message)));
  assertEquals((await t.store.getPlayer(A))!.data.sn, 30);
  await t.db.close();
});

Deno.test("замок: своё не запирается, задания дня только из открытого, после перерождения открыто всё", () => {
  const p: any = { level: 1, cls: "warrior", guild_id: null, data: newPlayerData(0) };
  assertEquals([shutAt(p, { a: "guild" }), shutAt(p, { a: "hs" }), shutAt(p, { a: "shop" }), shutAt(p, { a: "shP" }), shutAt(p, { a: "daily" }), shutAt(p, { a: "hsG" }), shutAt(p, { a: "pass" })], [6, 5, 2, 2, 0, 0, 0]);
  for (let l = 1; l <= 12; l++) {
    p.level = l;
    for (const q of QUESTS.filter((q) => l >= (q.minLevel ?? 1))) {
      const go: Record<string, string> = { forge: "forge", craft: "alch", dice: "tavern", fish: "fsh", arena: "arena", trial: "tri", combo: "sk" };
      if (go[q.id] && l > 1) assertEquals(shutAt(p, { a: go[q.id] }), 0, `${l} уровень: задание «${q.id}» из закрытого места`);
    }
  }
  p.level = 1;
  p.guild_id = 3;
  assertEquals(shutAt(p, { a: "guild" }), 0);
  p.data.rb = 1;
  assertEquals(shutAt(p, { a: "auc" }), 0);
});

Deno.test("всплывашки: повторы экрана молчат, отказы и итоги без экрана видны", async () => {
  for (const [s, t] of [["Победа!", "🏆 Волк повержен"], ["Стоит 5 💎", "Цена: 5 💎"], ["+1 169 🪙", "Награда: +1169 🪙"], ["Надето: Меч", "✅ Надето: 🗡 Меч"], ["🔒 Не вышло", "Замок заклинило"]]) assert(!needSnack(s, t), s);
  for (const [s, t] of [["Этот подарок уже забран", "Первые шаги"], ["Куплено за 48 🪙", "🧪 Зелья: 25 🪙"], ["Продано за 62 🪙", "Сумка: 1/30"], ["Вы уже голосовали", "Судьба мира"], ["Уже перебили: нужно от 106 🪙", "от 106 🪙"], ["Энергия восполнена ⚡", "⚡ 30/30"]]) assert(needSnack(s, t), s);
  const t = await makeBot({ seed: 3 });
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  await t.press(A, { a: "go", l: 1 });
  for (let i = 0; i < 20 && (await t.store.getPlayer(A))!.data.battle; i++) { t.advance(3000); await t.press(A, { a: "act", x: i % 3 ? "hit" : "guard" }); }
  assert(!t.vk.last("messages.sendMessageEventAnswer").event_data, "после боя всплывашки нет");
  t.advance(3000);
  await t.press(A, { a: "bp", k: "big", n: 1000 });
  assert(t.vk.last("messages.sendMessageEventAnswer").event_data, "отказ виден");
  await t.db.close();
});

Deno.test("названия: в один экран ведёт одна подпись", async () => {
  const dir = new URL("../supabase/functions/eltar/", import.meta.url), by = new Map<string, Set<string>>();
  const one = ["wb", "wbL", "gather", "lg", "sk", "fr", "inv", "rmS", "wr", "nbr", "duo", "hrS", "ra", "nx", "q", "forge", "bag", "shop", "tal", "pets", "mkt", "auc", "guild", "set"];
  for (const f of Deno.readDirSync(dir)) {
    if (!f.name.endsWith(".ts") || f.name === "web.ts") continue;
    for (const m of (await Deno.readTextFile(new URL(f.name, dir))).matchAll(/(?:\.(?:cb|text|b)|leaf|\bb|cb)\(\s*"([^"]+)",\s*(?:this\.(?:c\.)?pl\()?(?:\{ a: )?"(\w+)"(?: \}|,)/g)) {
      if (!one.includes(m[2]) || /^◀|[✅🎁❗]/u.test(m[1]) || !/\p{L}/u.test(m[1]) || / [Зз]а |Старее|Обновить/.test(m[1])) continue;
      by.set(m[2], (by.get(m[2]) ?? new Set()).add(m[1]));
    }
  }
  assertEquals([...by].filter(([, s]) => s.size > 1).map(([a, s]) => `${a}: ${[...s].join(" / ")}`), []);
});
