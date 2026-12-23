// История мировых боссов и раскладка кнопок по ширине подписей.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { btn, inline, labelWidth, rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 6001, B = 6002;

Deno.test("история босса: список охот, бойцы по урону, награды, отметка о получении, трофей по имени", async () => {
  const t = await makeBot({ admins: [A] });
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(B, { a: "cls", c: "mage" });
  await t.msg(A, "adm-boss");
  await t.press(A, { a: "wbH" });
  await t.press(B, { a: "wbH" });
  await t.db.query("update eltar.world_boss set hp = 1");
  await t.press(A, { a: "wbH" });
  await t.db.query(`update eltar.world_boss_hits set reward = reward || '{"item": true}' where player_id = ${A}`);
  await t.press(A, { a: "wbC" });
  // кнопка истории на экране босса
  assert(kbPayloads(t.vk.last("messages.edit")).some((p) => p.a === "wbL"), "кнопка «История боёв»");
  await t.msg(B, "охоты");
  const list = t.vk.last().message;
  assertMatch(list, /История мировых боссов/);
  assertMatch(list, /Всего охот: 1/);
  assertMatch(list, /№1 .+\n\s+🏆 Повержен/);
  assertMatch(list, /Бойцов: 2/);
  assertMatch(list, /Добил: Игрок6001 \(ID 1\)/);
  assertMatch(list, /Ваше место: [12]/);
  const open = kbPayloads(t.vk.last()).find((p) => p.a === "wbD")!;
  await t.press(B, open);
  const d = t.vk.last("messages.edit").message;
  assertMatch(d, /Охота №1/);
  assertMatch(d, /Атак всего: 3/);
  assertMatch(d, /Последний удар: Игрок6001/);
  assertMatch(d, /🥇 .*Игрок600\d/);
  assertMatch(d, /🥈 .*Игрок600\d/);
  assertMatch(d, /Урон: [\d\s]+ \(\d+%\)/);
  assertMatch(d, /Игрок6001[\s\S]*трофей: \S+ [^\n]+[\s\S]*✅ Награда получена/);
  assertMatch(d, /⏳ Награда ждёт/, "Б ещё не забрал");
  assertMatch(d, /⬅ вы/);
  assert(!/\[id/.test(d), "ссылки на страницы ВК не раскрываются");
  await t.db.close();
});

Deno.test("кнопки: длинные подписи переезжают в отдельный ряд, короткие остаются рядом", () => {
  assertEquals(labelWidth("🎲 50"), 5);
  assertEquals(labelWidth("🎲 1000"), 7);
  const dice = [50, 100, 500, 1000].map((s) => btn.cb(`🎲 ${s}`, { a: "dice", s }));
  const kb = inline([dice]);
  assert(kb.buttons.length >= 2, "четыре кости в один ряд не влезают - разложены");
  assert(kb.buttons.every(rowFits));
  const short = inline([[btn.cb("⬅", { a: "x" }), btn.cb("➡", { a: "y" })]]);
  assertEquals(short.buttons.length, 1);
  // в шесть рядов ВК раскладка не выходит
  const six = inline([
    [btn.cb("Очень длинная подпись", { a: "a" }), btn.cb("Ещё одна длинная", { a: "b" })],
    ...[2, 3, 4, 5, 6].map((i) => [btn.cb(`К${i}`, { a: "c" })]),
  ]);
  assert(six.buttons.length <= 6 && six.buttons.every(rowFits));
});

Deno.test("кнопки: одиночная встаёт к соседям, порядок прежний, сетки и листание целы", () => {
  const b = (l: string) => btn.cb(l, { a: "x" }), lay = (rows: string[][], keep = false) => inline(rows.map((r) => r.map(b)), keep).buttons.map((r) => r.map((x) => x.action.label));
  assertEquals(lay([["⚔ Ещё бой"], ["🧪 Выпить 391"]]), [["⚔ Ещё бой", "🧪 Выпить 391"]]);
  assertEquals(lay([["⚔ Атака"], ["🎒 Сумка", "🐎 Конюшня"], ["◀ Назад"]]), [["⚔ Атака", "🎒 Сумка"], ["🐎 Конюшня", "◀ Назад"]]);
  const grid = [["⬜", "⬜", "⬜"], ["⬜", "❌", "⬜"], ["⬜", "⬜", "⬜"], ["🏳 Сдаться"]];
  assertEquals(lay(grid), grid);
  const pages = [["⚔ Взять"], ["◀ Земли", "Земли ▶"], ["◀ Война"]];
  assertEquals(lay(pages), pages);
  const maze = [["⬆ Вверх"], ["⬅ Влево", "➡ Вправо"], ["⬇ Вниз"]];
  assertEquals(lay(maze, true), maze);
  assertEquals(lay([["🏔 Хребет Ледяных Клыков"], ["◀ Бой"]]), [["🏔 Хребет Ледяных Клыков"], ["◀ Бой"]], "длинную подпись не режем");
});
