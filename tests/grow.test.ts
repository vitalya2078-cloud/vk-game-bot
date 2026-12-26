// Игра открывается по мере роста: нижние кнопки, весть о новом, уроки; одно место - одно название.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, offers } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { growNews, lessonName, lessonView, lessonsView } from "../supabase/functions/eltar/grow.ts";
import { LESSONS } from "../supabase/functions/eltar/lessons.ts";
import { QUESTS } from "../supabase/functions/eltar/meta.ts";
import { needSnack } from "../supabase/functions/eltar/snack.ts";
import { ensureQuests } from "../supabase/functions/eltar/progress.ts";
import { isOpen, LEVELS, OLD_LEVELS } from "../supabase/functions/eltar/levels.ts";
import { EARLY, KB_VER, openedAt, PLACES, SECT, shutAt, TREE } from "../supabase/functions/eltar/nav.ts";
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
    assertEquals(!!x.kb, !x.low, "либо уроки под вестью, либо новые нижние кнопки");
    assert(!x.kb || x.kb.buttons.every(rowFits), `${l}: ${JSON.stringify(x.kb?.buttons)}`);
    const o = openedAt(p, l - 1), fresh = [...o.sect, ...o.fn];
    assert(fresh.length <= 3, `${l} уровень: новинок ${fresh.length}: ${fresh}`);
    for (const k of fresh.filter((k) => LESSONS[k])) {
      seen.add(k);
      assert(x.text.includes(lessonName(k)), `${l}: ${k}`);
    }
    if (x.kb) assertEquals(x.kb.buttons.flat().map((b) => JSON.parse(String(b.action.payload)).k).sort(), fresh.filter((k) => LESSONS[k]).sort());
  }
  for (const k of Object.keys(LESSONS)) {
    assert(seen.has(k), `не объявлено: ${k}`);
    assert(lessonView(p, k).kb.buttons.every(rowFits), k);
    assertMatch(lessonView(p, k).text, /✨[\s\S]*👣[\s\S]*💡/);
  }
  for (const s of ["", "menu", ...TREE.map((b) => b.k)]) assert(lessonsView(p, s).kb.buttons.every(rowFits), s);
  // сразу через много уровней: одна весть, не больше восьми уроков
  const big = growNews(p, 1)!;
  assert(big.low && big.text.split("\n").filter((x) => x.startsWith("      ")).length <= 8);
  p.level = 3;
  assertMatch(lessonView(p, "guild").text, /🔒[\s\S]*на 10 уровне/);
  p.data.rb = 1;
  assertEquals(growNews(p, 1), null, "после перерождения всё открыто");
});

Deno.test("через бота: у новичка четыре кнопки, с уровнем приходят новые и урок, один раз", async () => {
  const t = await makeBot({ grow: true });
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  assertEquals(names(low(t)), ["🏠 Главная", "⚔ В бой", "👤 Герой", "❓ Помощь"]);
  t.advance(3000);
  await t.press(A, { a: "home" });
  assert(!offers(t).some((p) => p.a === "cat" && ["trk", "mir", "soc", "life"].includes(p.c)), "закрытых разделов на главной нет");
  await level(t, 2);
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "hero" });
  const fresh = () => said(t).filter((x) => /открылось новое/.test(x.message)), news = fresh();
  assertEquals(news.length, 1, "одно сообщение на уровень");
  assertMatch(news[0].message, /🔓 2 уровень[\s\S]*Лавка[\s\S]*Дела[\s\S]*Рыбалка/);
  assert(names(news[0]).includes("🏪 Лавка") && !names(news[0]).includes("🌍 Мир"));
  await level(t, 4); // раздел не открылся: под вестью уроки
  t.advance(3000);
  await t.press(A, { a: "hero" });
  await level(t, 5);
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "hero" });
  assertEquals(fresh().length, 1);
  const go = kbPayloads(fresh()[0]).find((x) => x.k === "hn")!;
  t.advance(3000);
  await t.press(A, go);
  assertMatch(said(t).at(-1)!.message, /🎓 Урок: 🐾 Охота дня[\s\S]*👣/);
  assert(offers(t).some((p) => p.a === "hn"), "«Попробовать» ведёт на охоту");
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "hero" });
  assert(!said(t).some((x) => /открылось новое/.test(x.message)), "второй раз не рассказываем");
  // закрытое не открыть ни словом, ни старой кнопкой, ни командой с числом
  for (const [w, l] of [["тракт", 25], ["гильдия", 10], ["гильдия создать Волки", 10], ["дуэль 1", 13], ["лабиринт", 16], ["кости 10", 9], ["аукцион", 24], ["друзья", 8], ["лс 1 привет", 8], ["раскол", 22]] as [string, number][]) {
    t.advance(3000);
    await t.msg(A, w);
    assertMatch(said(t).at(-1)!.message, new RegExp(`🔒[\\s\\S]*Откроется на ${l} уровне`), w);
  }
  t.advance(3000);
  await t.press(A, { a: "arena" });
  assertMatch(said(t).at(-1)!.message, /🔒[\s\S]*Откроется на 7 уровне/);
  // а это нужно всегда
  for (const w of ["лавка", "кузница", "дар", "помощь", "настройки", "пропуск", "герой", "сумка", "рыбалка"]) {
    t.advance(3000);
    await t.msg(A, w);
    assert(!/🔒/.test(said(t).at(-1)!.message), `${w}: ${said(t).at(-1)!.message}`);
  }
  t.advance(3000);
  await t.msg(A, "карта");
  assertMatch(said(t).at(-1)!.message, /☰ Всё, что есть в Эльтаре/);
  await t.msg(A, "уроки");
  assertMatch(said(t).at(-1)!.message, /🎓 Уроки/);
  await level(t, 60);
  t.advance(3000);
  await t.press(A, { a: "home" });
  assertEquals(t.bot.mainKeyboard((await t.store.getPlayer(A))!).buttons.flat().length, 10, "взрослому герою всё меню");
  await t.db.close();
});

Deno.test("кто играл раньше: ни вестей, ни пропавших кнопок", async () => {
  const t = await makeBot({ grow: true }), d = { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0 };
  delete d.sn;
  await t.store.createPlayer(A, "Старожил", "warrior", 100, d as any);
  await level(t, 30);
  await t.press(A, { a: "hero" });
  assert(!said(t).some((x) => /открылось новое/.test(x.message)));
  assertEquals((await t.store.getPlayer(A))!.data.sn, 30);
  await t.db.close();
});

/** Таблица до раскладки, записана отдельно: если кто-то поправит OLD_LEVELS, у живых героев пропадут разделы. */
const WAS = "shop 2 life 2 forge 2 fsh 2 find 3 more 3 soc 3 uy 3 rdl 3 tl 3 story 3 pets 3 wbL 3 sk 4 fw 4 fd 4 gm 4 ab 4 mir 5 inn 5 hs 5 tri 5 arena 5 wv 5 mz 5 hn 5 bt 6 ct 6 ex 6 mkt 6 guild 6 bst 6 ml 6 mo 6 bd 7 card 7 ttl 7 hr 7 hrR 7 duo 7 dlF 7 cu 7 wk 8 trk 8 mn 8 sq 8 way 8 lg 8 cv 8 set 8 col 9 auc 9 fam 9 sg 10 rm 10 rmS 10 rk 10 nbr 10 wr 10 fc 10 rl 10 ep 10 hd 12 ra 15 aw 20 lw 30 rb 80";

Deno.test("герои из старой версии: на 1, 4, 7, 9 и 15 уровне открыто всё, что было", async () => {
  const was = WAS.split(" ").reduce((o, x, i, l) => (i % 2 ? { ...o, [l[i - 1]]: Number(x) } : o), {} as Record<string, number>);
  assertEquals(OLD_LEVELS, was);
  assertEquals(Object.keys(LEVELS).sort(), Object.keys(was).sort());
  const t = await makeBot({ grow: true }), d = { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0 };
  delete d.ot;
  await t.store.createPlayer(A, "Старожил", "warrior", 100, d as any);
  for (const l of [1, 4, 7, 9, 15]) {
    await t.db.query("update eltar.players set level = $1, data = jsonb_set(data, '{sn}', to_jsonb($1::int)) where id = $2", [l, A]);
    const p = (await t.store.getPlayer(A))!;
    assertEquals(p.data.ot, undefined);
    for (const [k, n] of Object.entries(was)) {
      assertEquals(isOpen(p, k), l >= n, `${l} уровень: ${k}`);
      if (l >= n && !(k in SECT)) assertEquals(shutAt(p, { a: k }), 0, `${l} уровень: ${k} заперт`);
    }
    t.vk.reset();
    for (const [w, n] of [["магазин", 2], ["кузница", 2], ["друзья", 3], ["загадка дня", 3], ["сад", 4], ["мир", 5], ["харчевня", 5], ["арена", 5], ["гильдия", 6], ["рынок", 6], ["конюшня", 7], ["тракт", 8], ["отряд", 8], ["аукцион", 9], ["раскол", 10], ["головы", 12]] as [string, number][]) {
      t.advance(3000);
      await t.msg(A, w);
      const text = String(said(t).at(-1)!.message);
      assertEquals(/🔒[\s\S]*Откроется на/.test(text), l < n, `${l} уровень, «${w}»: ${text.slice(0, 80)}`);
      if (l < n) assertMatch(text, new RegExp(`Откроется на ${n} уровне`));
    }
    assert(!said(t).some((x) => /открылось новое/.test(x.message)), "лишних вестей нет");
  }
  await t.db.close();
});

Deno.test("замок: своё не запирается, задания дня только из открытого, после перерождения открыто всё", () => {
  const p: any = { level: 1, cls: "warrior", guild_id: null, data: newPlayerData(0) };
  assertEquals([shutAt(p, { a: "guild" }), shutAt(p, { a: "hs" }), shutAt(p, { a: "shop" }), shutAt(p, { a: "shP" }), shutAt(p, { a: "daily" }), shutAt(p, { a: "hsG" }), shutAt(p, { a: "pass" })], [10, 11, 2, 2, 0, 0, 0]);
  const go: Record<string, string> = { forge: "forge", craft: "alch", dice: "tavern", fish: "fsh", arena: "arena", trial: "tri", combo: "sk", riddle: "rdl", guest: "inn", flower: "fw" };
  assertEquals(QUESTS.filter((q) => q.at).map((q) => q.id).sort(), Object.keys(go).sort());
  for (const ot of [1, undefined]) {
    p.data.ot = ot;
    for (let l = 1; l <= 30; l++) {
      p.level = l;
      for (let d = 0; d < 20; d++) {
        delete p.data.q;
        const list = ensureQuests(p, d * 86_400_000).list;
        assert(list.length >= (l < 3 ? 2 : 5), `${l} уровень: дел ${list.length}`);
        for (const q of list) if (go[q.id]) assertEquals(shutAt(p, { a: go[q.id] }), 0, `${l} уровень: задание «${q.id}» из закрытого места`);
      }
    }
  }
  p.data.ot = 1;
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
      if (!one.includes(m[2]) || /^◀|[✅🎁❗🔒]/u.test(m[1]) || !/\p{L}/u.test(m[1]) || / [Зз]а |Старее|Обновить/.test(m[1])) continue;
      by.set(m[2], (by.get(m[2]) ?? new Set()).add(m[1]));
    }
  }
  assertEquals([...by].filter(([, s]) => s.size > 1).map(([a, s]) => `${a}: ${[...s].join(" / ")}`), []);
});
