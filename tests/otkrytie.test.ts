// Раскладка открытий: книга, сайт и сам бот называют одни и те же уровни, а советы не ведут в закрытое.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { LEVELS } from "../supabase/functions/eltar/levels.ts";
import { LESSONS } from "../supabase/functions/eltar/lessons.ts";
import { care } from "../supabase/functions/eltar/care.ts";
import { ALL, lowList, panel, shutAt, TREE } from "../supabase/functions/eltar/nav.ts";
import { dueNotices, NOTICE_GO } from "../supabase/functions/eltar/progress.ts";

const A = 1001;
const doc = (f: string) => Deno.readTextFileSync(new URL(`../docs/gaid/${f}`, import.meta.url));

Deno.test("книга: уровень у команды тот же, на котором бот её открывает, и ни один замок не забыт", async () => {
  const t = await makeBot({ grow: true }), bad: string[] = [];
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  let head = 0, seen = 0;
  for (const s of doc("1-igra.txt").split("\n")) {
    if (/^[^a-zа-яё]+$/.test(s) && /[А-ЯЁ]{3}/.test(s)) head = 0; // новый раздел книги
    const open = s.match(/^Открывается со? (\d+) уровня/);
    if (open) head = Number(open[1]);
    const m = s.match(/^([^-]+?) - (.+)$/);
    if (!m) continue;
    // уровень самого места, а не условия вроде «вам нужен 10 уровень»
    const said = Number(m[2].match(/, со? (\d+) уровня/)?.[1] ?? 0);
    t.advance(20 * 60_000);
    t.vk.reset();
    await t.db.query("update eltar.players set data = data - 'battle' where id = $1", [A]);
    await t.msg(A, m[1]);
    const need = Number(t.vk.sent().join("\n").match(/🔒[\s\S]*Откроется на (\d+) уровне/)?.[1] ?? 0);
    if (need) seen++;
    // у налога, перерождения и знамени группы назван порог самого дела, а не раздела
    if (["налог", "перерождение", "сообщество vk.com/имя"].includes(m[1])) continue;
    // в разделе с общим уровнем часть слов может работать и раньше
    if (said ? need !== said : need && need !== head) bad.push(`${m[1]}: в книге ${said || head || "нет"}, у бота ${need || "нет"}`);
  }
  assertEquals(bad, []);
  assert(seen > 45, String(seen));
  await t.db.close();
});

Deno.test("уроки: ни один не посылает туда, что откроется позже", () => {
  const names: Record<string, string> = {};
  for (const b of ALL) for (const l of b.in) if (String(l.a.a) in LEVELS) names[l.b.replace(/^[^\p{L}]+/u, "").slice(0, 5)] = String(l.a.a);
  const bad: string[] = [];
  for (const [k, t] of Object.entries(LESSONS)) {
    for (const [, q] of t.join(" ").matchAll(/«([^»]+)»/g)) {
      const to = names[q.slice(0, 5)];
      if (to && LEVELS[to] > (LEVELS[k] ?? 1)) bad.push(`${k} (${LEVELS[k]}): «${q}» с ${LEVELS[to]}`);
    }
  }
  assertEquals(bad, []);
});

Deno.test("новый герой: ни кнопка, ни совет, ни напоминание не ведут в закрытое", async () => {
  const t = await makeBot({ grow: true }), bad: string[] = [];
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  for (const l of [1, 2, 3, 5, 6, 8, 11, 15, 20, 25, 30, 35]) {
    // у героя есть всё, на что обычно указывают советы: золото, руда, готовая награда
    await t.db.query(`update eltar.players set level = $1, gold = 500000, data = data - 'tut' - 'battle' || '{"mats":{"ore":900,"herb":900,"stone":9}}' where id = $2`, [l, A]);
    for (const x of [{ a: "home" }, { a: "nx" }, { a: "map" }, { a: "hero" }, { a: "cat", c: "gear" }, { a: "cat", c: "dev" }, { a: "cat", c: "pvp" }, { a: "cat", c: "life" }, { a: "cat", c: "mir" }, { a: "cat", c: "soc" }, { a: "cat", c: "uy" }, { a: "find" }, { a: "hlp" }, { a: "ls" }, { a: "q" }, { a: "bag" }]) {
      t.advance(3000);
      t.vk.reset();
      await t.press(A, x);
      const p = (await t.store.getPlayer(A))!;
      for (const m of t.vk.out().concat(t.vk.calls.filter((c) => c.method === "messages.edit").map((c) => c.params))) {
        for (const k of kbPayloads(m)) if (shutAt(p, k as any)) bad.push(`${l} уровень, ${JSON.stringify(x)}: ${JSON.stringify(k)}`);
      }
    }
    const p = (await t.store.getPlayer(A))!;
    p.data.nt = {};
    p.data.energy = 0;
    p.data.enTs = 0;
    for (const k of dueNotices(p, t.now())) if (shutAt(p, NOTICE_GO[k][1])) bad.push(`${l} уровень: напоминание ${k}`);
  }
  assertEquals(bad, []);
  await t.db.close();
});

Deno.test("сайт и новости: уровни берега, гильдии, осады и рейда те же, что в игре", () => {
  const all = ["glavnaya.py", "mir.py", "stranitsy.py", "teksty/mir.md", "novosti.md"].map(doc).join("\n");
  for (const [re, k] of [[/Берег открыт с (\d+) уровня/g, "rk"], [/Раздел открывается с (\d+) уровня\. У гильдии/g, "guild"], [/С (\d+) уровня можно выйти/g, "sg"], [/С (\d+) уровня, отряд/g, "ra"], [/Доросли до (\d+) уровня/g, "rk"]] as [RegExp, string][]) {
    const l = [...all.matchAll(re)].map((m) => Number(m[1]));
    assert(l.length > 0, String(re));
    for (const n of l) assertEquals(n, LEVELS[k], `${re}`);
  }
});

Deno.test("нижние кнопки: подпись, набранная с эмодзи и без, открывает ровно свой раздел", async () => {
  const t = await makeBot({ grow: true, named: true });
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  await t.db.query("update eltar.players set level = 90, gold = 100000, data = data - 'tut' where id = $1", [A]);
  const p = (await t.store.getPlayer(A))!, bot = t.bot as any, route = bot.route.bind(bot), bad: string[] = [];
  let got: unknown;
  bot.route = (u: number, peer: number, x: unknown) => (got ??= x, route(u, peer, x));
  for (const l of [...lowList(p), ...TREE.flatMap((b) => panel(p, b.k))]) {
    for (const w of [l.b, l.b.replace(/^[^\p{L}]+/u, "")]) {
      got = undefined;
      t.advance(4000);
      await t.msg(A, w);
      if (w === "Промокод") assertMatch(t.vk.last().message, /промокод КОД/); // у слова своя команда, экран тот же
      else if (JSON.stringify(got) !== JSON.stringify(l.a)) bad.push(`${w}: ${JSON.stringify(got)}`);
    }
  }
  assertEquals(bad, []);
  await t.db.close();
});

Deno.test("личка: на простые слова о помощи отвечаем по делу, чужие слова не трогаем", async () => {
  const t = await makeBot({ grow: true, named: true }), last = () => t.vk.last();
  const ask = async (w: string) => { t.advance(4000); await t.msg(A, w); return String(last().message); };
  assertMatch(await ask("кнопки пропали"), /начать/); // героя ещё нет
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  for (const w of ["баг", "не работает", "Кнопка не работает!", "бот завис"]) assertMatch(await ask(w), /Что-то сломалось/, w);
  assert(kbPayloads(last()).some((x) => x.a === "hp" && x.k === "ask"));
  for (const w of ["кнопки пропали", "где кнопки?", "нет кнопок"]) {
    assertMatch(await ask(w), /Вернул кнопки/, w);
    assertEquals(last().keyboard.inline, false, w);
  }
  for (const w of ["ты кто", "Кто ты?"]) assertMatch(await ask(w), /Я Эль, летописец/, w);
  for (const w of ["кто создатель", "кто тебя создал", "чей бот"]) assertMatch(await ask(w), /хозяин группы/, w);
  for (const w of ["спасибо", "Спасибо большое!", "спс"]) assertMatch(await ask(w), /Всегда пожалуйста/, w);
  assertMatch(await ask("как выйти"), /просто закройте чат/);
  for (const w of ["удалить аккаунт", "удали моего героя", "удалить героя"]) assertMatch(await ask(w), /Сам я героев не удаляю[\s\S]*Позвать человека/, w);
  assert(await t.store.getPlayer(A), "герой на месте");
  for (const w of ["удалить друга 12", "найти рыбалка", "ошибся адресом", "дом", "кнопка", "продать меч"]) assertEquals(care(w), undefined, w);
  await t.db.close();
});
