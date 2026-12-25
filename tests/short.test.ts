// Короткие экраны: списки листаются, «Забрать всё», первый экран настроек, пропуск и герой по страницам.

import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { COLLECT } from "../supabase/functions/eltar/collect.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { chatCommands, PAGE, pages } from "../supabase/functions/eltar/help.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const A = 961, C = 2_000_000_001;
type T = Awaited<ReturnType<typeof makeBot>>;
const shown = (t: T) => [...t.vk.calls].reverse().find((c) => /^messages\.(send|edit)$/.test(c.method))!.params;
const hero = async (t: T, more = {}) => {
  await t.store.createPlayer(A, "Лада", "warrior", 1000, { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0, ...more } as any);
  await t.db.exec(`update eltar.players set level = 30 where id = ${A}`);
};

Deno.test("страницы команд: ничего не потеряно, каждая короткая, листаются в обе стороны", () => {
  assertEquals(pages(["а", "1", "2", "3", "", "б", "4"], 3), [["а", "1", "2"], ["а", "3"], ["б", "4"]]);
  for (const tab of ["game", "ppl", "fun", "use", "mod"]) {
    let n = 0, seen = 0;
    for (; n < 20; n++) {
      const v = chatCommands(tab, n), l = v.text.split("\n");
      assert(l.length <= PAGE + 6, `${tab} ${n}: ${l.length}`);
      assert(v.text.length < 2000);
      seen += l.filter((x) => x.startsWith("• ")).length;
      const p = kbPayloads({ keyboard: v.kb }).filter((x) => x.a === "cc" && x.n !== undefined).map((x) => x.n);
      assertEquals(p.includes(n - 1), n > 0);
      if (!p.includes(n + 1)) break;
    }
    assert(seen > 15, `${tab}: ${seen}`);
  }
  assertMatch(chatCommands("mod", 99).text, /\+триггер|союз модер/);
});

Deno.test("главная: одно дело и «Забрать всё», награды приходят разом и один раз", async () => {
  const t = await makeBot();
  await hero(t, { gather: { kind: "ore", start: 0, end: 1 } });
  const before = (await t.store.getPlayer(A))!;
  await t.press(A, { a: "home" });
  const h = shown(t), kb = kbPayloads(h);
  assertEquals((h.message.match(/важнее всего/g) ?? []).length, 1);
  assertNotMatch(h.message, /Есть что забрать/);
  assertMatch(JSON.stringify(h.keyboard), /Забрать всё: 2/);
  assert(!Object.hasOwn(COLLECT, String(kb[0].a)), "первым - дело, а не награда");
  await t.press(A, { a: "all" });
  assertMatch(shown(t).message, /^🎁 Всё забрано\n\n[\s\S]*Дар дня[\s\S]*\+\d+ 🪙/);
  const p = (await t.store.getPlayer(A))!;
  assert(p.gold > before.gold && p.data.mats.ore > before.data.mats.ore && !p.data.gather);
  t.vk.reset();
  t.advance(3000);
  await t.press(A, { a: "all" });
  assertEquals((await t.store.getPlayer(A))!.gold, p.gold, "второй раз не выдаёт");
  t.advance(3000);
  await t.press(A, { a: "home" });
  assertNotMatch(JSON.stringify(shown(t).keyboard), /Забрать всё/);
  await t.db.close();
});

Deno.test("герой и пропуск: коротко, подробности по кнопке", async () => {
  const t = await makeBot();
  await hero(t);
  const lines = async (p: Record<string, unknown>) => {
    t.advance(3000);
    await t.press(A, p as any);
    return shown(t).message.split("\n").length;
  };
  assert(await lines({ a: "hero" }) <= 24);
  assert(await lines({ a: "heroF" }) <= 32);
  assertMatch(shown(t).message, /📊 Характеристики/);
  assert(await lines({ a: "heroF", t: "2" }) <= 36);
  assertMatch(shown(t).message, /🎽 Снаряжение[\s\S]*🎒 Запасы[\s\S]*📜 Подвиги/);
  assert(await lines({ a: "pass" }) <= 34);
  assertEquals(kbPayloads(shown(t)).filter((p) => p.a === "pass").length, 6);
  assert(await lines({ a: "pass", t: 6 }) <= 34);
  assertMatch(shown(t).message, /1300 💎[\s\S]*Каждый день/);
  await t.db.close();
});

Deno.test("настройки: на первом экране пять кнопок, разделы за «Точной настройкой», назад - туда же", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await t.msg(A, "настройки", { peer_id: C });
  const p = [...t.vk.calls].find((c) => c.method === "messages.send" && c.params.peer_id === A)!.params;
  assertEquals(kbPayloads(p).map((x) => x.k), ["pr", "ch", "txt", "fine", "main"]);
  assertMatch(p.message, /начните с него[\s\S]*есть что добавить/);
  await t.press(A, kbPayloads(p)[3]);
  const f = shown(t);
  assertEquals(kbPayloads(f).map((x) => x.k), ["s:def", "s:pun", "s:door", "s:fun", "s:rp", "s:live", "acc", "more", "set", "main"]);
  await t.press(A, kbPayloads(f)[0]);
  assertEquals(kbPayloads(shown(t)).at(-2)!.k, "fine");
  await t.db.close();
});
