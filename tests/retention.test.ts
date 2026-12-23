// Удержание: учёт заходов, вернувшиеся на следующий день и через неделю, где бросают.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { lostAt, retentionLines } from "../supabase/functions/eltar/retention.ts";
import { makeBot } from "./harness.ts";

Deno.test("удержание: считаем только законченные дни и настоящие заходы", async () => {
  const O = 1, t = await makeBot({ start: Date.UTC(2026, 11, 22, 9), admins: [O], owner: O, seed: 3 });
  // [id, день создания, дни заходов, данные, уровень]
  const rows: [number, string, string[], Record<string, unknown>, number][] = [
    [11, "2026-12-01", ["2026-12-02", "2026-12-09"], { wins: 40, tut: { n: 6 }, lsn: 2 }, 12],
    [12, "2026-12-14", ["2026-12-15"], { wins: 3, tut: { n: 1 } }, 2],
    [13, "2026-12-20", [], { wins: 0, tut: { n: 0 } }, 1],
    [16, "2026-12-15", [], { wins: 0, tut: { n: 0 }, askName: 1797000000000 }, 1],
    [14, "2026-12-21", [], { wins: 1, tut: { n: 1 } }, 1], // следующий день ещё идёт
    [15, "2026-12-10", ["2026-12-11"], { wins: 9, nl: true }, 50],
  ];
  for (const [id, d, days, data, level] of rows) {
    await t.db.query("insert into eltar.players (id, name, cls, level, data, created_at) values ($1, 'x', 'mage', $2, $3, $4)", [id, level, JSON.stringify(data), `${d}T10:00:00Z`]);
    for (const x of [d, ...days]) await t.store.visit(id, x, true);
  }
  const r = await t.store.retention("2026-12-22");
  assertEquals([r.d1, r.d7], [{ n: 4, back: 2 }, { n: 2, back: 1 }]);
  assertEquals([r.new, r.won, r.lvl5, r.nohero, r.lost.length], [5, 3, 1, 0, 3]);
  assertEquals(r.lost.map(lostAt).sort(), ["на 5-14 уровне", "не выбрали имя", "шаг «Наденьте снаряжение»"]);
  assertEquals([r.lvl2, r.lvl3, r.lvl10, r.read, r.read5], [2, 1, 1, 1, 1]);
  const s = retentionLines(r).join("\n");
  assertMatch(s, /создали героя: 5\n• победили в бою: 3 \(60%\) 🔻 потеряли 2\n• 2 уровень: 2 \(40%\)\n• 3 уровень: 1 [\s\S]*10 уровень: 1 \(20%\)\n• читали уроки: 1\n   ▫ дошли до 5 уровня: 1 из 1 \(100%\)\n   ▫ без уроков: 0 из 4 \(0%\)/);
  assertMatch(s, /следующий день: 2 из 4 \(50%\)[\s\S]*через неделю и позже: 1 из 2 \(50%\)[\s\S]*Новичков пока меньше/);
  // личка: отмечен и тот, у кого нет героя; в беседе - только герой; один раз в день
  const seen = async (id: number) => (await t.db.query(`select 1 from eltar.visits where player_id = ${id} and day = '2026-12-22'`)).rows.length;
  await t.msg(77, "привет");
  await t.msg(77, "меню");
  await t.press(78, { a: "cht" }, 2000000005);
  await t.press(12, { a: "cht" }, 2000000005);
  assertEquals([await seen(77), await seen(78), await seen(12)], [1, 0, 1]);
  assertEquals((await t.store.retention("2026-12-23")).nohero, 1);
  await t.msg(O, "adm-сводка");
  assertMatch(t.vk.last().message, /🔁 Новички за 4 недели[\s\S]*где бросают/);
  assert(!/NaN|undefined|null/.test(t.vk.last().message));
  assertMatch(retentionLines({ ...r, d1: { n: 0, back: 0 }, lost: [] }).join("\n"), /не о ком судить/);
  await t.db.close();
});
