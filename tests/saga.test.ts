// Сага: сюжет без тупиков, память решений, главы по расписанию, возврат и сводка.
import { assert, assertEquals, assertMatch, assertNotMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { chOf, EPIC, EPIC_ENDS, EPIC_OPEN, epicBack, epicGo, epicNew, epicOpen, epicOptions, epicTest, epicText } from "../supabase/functions/eltar/epic.ts";
import { seedRng } from "../supabase/functions/eltar/riddles.ts";
import { btn, rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 961, B = 962, OWNER = 963, HOUR = 3_600_000, DAY = 24 * HOUR, LATE = Date.UTC(2028, 0, 1);
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const last = (t: T) => said(t).at(-1)!;

Deno.test("сюжет: ссылки целы, подписи влезают, каждое решение где-то откликается", () => {
  const set = new Set<string>(), read = new Set<string>(), names = /Осип|Шорох|Веста/;
  for (const [id, p] of Object.entries(EPIC)) {
    assert(!/[–—]/.test(JSON.stringify(p)) && !names.test(JSON.stringify(p)), id);
    assert(p.end ? !p.o && !p.go : p.o || p.go, id);
    for (const o of p.o ?? []) {
      assert(EPIC[o[1]] && rowFits([btn.cb(o[0], { a: "x" })]), `${id}: ${o[0]}`);
      for (const c of (o[2] ?? "").split(" ")) if (c && c[0] !== "-" && !/^[a-z][+-]\d+$/.test(c)) set.add(c);
    }
    for (const g of p.go ?? []) assert(EPIC[g[1]], id);
    for (const c of [...(p.o ?? []).map((o) => o[3] ?? ""), ...(p.go ?? []).map((g) => g[0]), ...(p.if ?? []).map((g) => g[0])].join(" ").split(" ")) if (c && !/[<=>]/.test(c)) read.add(c.replace("!", ""));
  }
  assertEquals([...set].sort(), [...read].sort());
  assertEquals(new Set(Object.values(EPIC).flatMap((p) => p.end ?? [])), new Set(EPIC_ENDS.map((e) => e[0])));
});

Deno.test("сюжет: тысячи прохождений без тупиков, видно всё написанное", () => {
  const rng = seedRng(5), pages = new Set<string>(), opts = new Set<string>(), ifs = new Set<string>(), ends = new Set<string>();
  let long = 0;
  for (let r = 0; r < 25_000; r++) {
    const s = epicNew();
    for (let n = 0; ; n++) {
      assert(n < 400, "круг");
      pages.add(s.at);
      (EPIC[s.at].if ?? []).forEach((x, i) => epicTest(s, x[0]) && ifs.add(`${s.at} ${i}`));
      long = Math.max(long, epicText(s).length);
      if (EPIC[s.at].end) { ends.add(EPIC[s.at].end!); break; }
      const o = epicOptions(s);
      assert(o.length > 0 && o.length <= 6, `тупик ${s.at}`);
      const c = o[Math.floor(rng() * o.length)][0];
      opts.add(`${s.at} ${c}`);
      epicGo(s, s.at, c, LATE);
    }
  }
  assertEquals(Object.keys(EPIC).filter((k) => !pages.has(k)), []);
  assertEquals(ends.size, EPIC_ENDS.length);
  for (const [id, p] of Object.entries(EPIC)) {
    (p.o ?? []).forEach((_, i) => assert(opts.has(`${id} ${i}`), `не увидеть ответ ${id} ${i}`));
    (p.if ?? []).forEach((_, i) => assert(ifs.has(`${id} ${i}`), `не увидеть строку ${id} ${i}`));
  }
  assert(long < 1200, String(long));
});

Deno.test("правила: старая кнопка не прыгает, закрытая глава не читается, возврат помнит решения", () => {
  const s = epicNew();
  assertThrows(() => epicGo(s, "1inn", 0, LATE), Error, "перевёрнута");
  assertThrows(() => epicGo(s, "1s", 77, LATE), Error, "уже не работает");
  assertEquals([epicOpen(Date.UTC(2026, 11, 24)), epicOpen(EPIC_OPEN[2]), epicOpen(LATE)], [2, 3, 5]);
  assertThrows(() => epicBack(s, 3), Error, "не дошли");
  Object.assign(s, { at: "1ways", f: ["key"], v: { r: 2 } });
  epicGo(s, "1ways", 0, LATE);
  assertEquals([s.at, chOf(s.at), s.sv[2].f.includes("key")], ["2r1", 2, true]);
  s.f.push("lied");
  epicBack(s, 2);
  assert(!s.f.includes("lied") && s.v.r === 2);
  s.f.push("x");
  assert(!s.sv[2].f.includes("x"), "сохранение отдельно от игры");
  Object.assign(s, { at: "3s" });
  assertThrows(() => epicGo(s, "3s", 0, EPIC_OPEN[2] - 1), Error, "не вышла");
});

Deno.test("в боте: без героя, до закрытой главы, зовём один раз, концовка и возврат", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 24, 9), owner: OWNER, admins: [OWNER] }), rng = seedRng(9);
  const ok = () => {
    const k = last(t).keyboard, r = (typeof k === "string" ? JSON.parse(k) : k)?.buttons ?? [];
    assert(r.length <= 6 && r.flat().length <= 10 && r.every((x: any) => rowFits(x)), JSON.stringify(r));
    assert(!/undefined|NaN|\[object|[–—]/.test(last(t).message), last(t).message);
    return last(t).message as string;
  };
  const go = async (x: string, e: Record<string, unknown> = {}, u = A) => { t.advance(1500); await t.press(u, { a: "zx", x, ...e }); return ok(); };
  const read = async (stop: RegExp) => {
    for (let n = 0; n < 300 && !stop.test(last(t).message); n++) {
      const o = kbPayloads(last(t)).filter((p) => p.x === "sgG");
      await go("sgG", o[Math.floor(rng() * o.length)]);
    }
    assertMatch(last(t).message, stop);
  };
  await t.msg(A, "сага");
  assertMatch(ok(), /Сорок три фонаря[\s\S]*Герой не нужен/);
  await go("sgP");
  assertMatch(last(t).message, /Глава 1\. Дом с зажжённой лампой/);
  await read(/Глава 3\. Город без имён[\s\S]*Откроется 27 декабря/);
  await t.press(A, { a: "zx", x: "sgG", k: "3s", i: 0 });
  assertMatch(String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text), /не вышла/);
  await t.msg(A, "сага");
  assertMatch(ok(), /🔒 3\. Город без имён, 27 декабря/);
  await go("sgR", { i: 3 });
  assertMatch(last(t).message, /Договорились/);
  await t.bot.tick();
  const rang = () => said(t).filter((x) => /Дорога открыта/.test(x.message)).length;
  assertEquals(rang(), 0);
  t.advance(EPIC_OPEN[2] - t.now() + 60_000);
  await t.bot.tick(); await t.bot.tick();
  assertEquals(rang(), 1);
  t.advance(20 * DAY);
  await go("sgP");
  await read(/🏁 Концовка: «/);
  assertMatch(last(t).message, /Найдено: 1 из 11[\s\S]*ref=saga/);
  assertMatch(JSON.stringify(last(t)), /k=sorok-tri-fonarya/);
  await go("sgI", kbPayloads(last(t)).find((p) => p.x === "sgI")!);
  assert(last(t).attachment);
  assertMatch(await go("sgM"), /По реке[\s\S]*✅ /);
  await go("sgC");
  await go("sgB", { i: 2 });
  assertMatch(last(t).message, /Глава 2\. Та сторона/);
  assertMatch(await go("sgB", { i: 1 }), /закладка в главе 2 пропадёт/);
  await go("sgB", { i: 1, n: 1 });
  assertMatch(last(t).message, /Глава 1/);
  await t.msg(B, "Начать", { ref: "saga" });
  assertMatch(last(t).message, /Начать|Сага/);
  await go("sgP", {}, B);
  t.advance(3 * DAY);
  await t.press(OWNER, { a: "cls", c: "mage" });
  await t.press(OWNER, { a: "nmK" });
  await t.msg(OWNER, "adm-сага");
  assertMatch(last(t).message, /Начали: 2[\s\S]*главы 3: 1 \(50%\)[\s\S]*Концовки:/);
  await t.msg(B, "adm-сага");
  assertNotMatch(last(t).message, /Начали: 2/);
  await t.db.close();
});

Deno.test("новая глава: зовём всех, кто начал, один раз; отказ и выключенные напоминания уважаем", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 26, 9) }), C = 964, D = 965;
  const rang = (u: number, ch: number) => said(t).filter((x) => String(x.peer_id ?? x.user_id) === String(u) && x.message.includes(`Глава ${ch}.`) && /Дорога открыта/.test(x.message)).length;
  await t.press(C, { a: "cls", c: "mage" });
  await t.press(C, { a: "nmK" });
  await t.db.exec(`update eltar.players set data = data || '{"noN": true}' where id = ${C}`);
  for (const u of [A, B, C]) await t.press(u, { a: "zx", x: "sgP" });
  await t.press(D, { a: "zx", x: "se" });
  const at = async (ch: number) => { t.advance(EPIC_OPEN[ch - 1] - t.now() + 60_000); for (let i = 0; i < 3; i++) { await t.bot.tick(); t.advance(60_000); } };
  await at(3);
  assertEquals([A, B, C, D].map((u) => rang(u, 3)), [1, 1, 0, 0]);
  await t.press(B, { a: "zx", x: "sgQ" });
  assertMatch(last(t).message, /Больше не зову/);
  await at(4);
  assertEquals([rang(A, 4), rang(B, 4)], [1, 0]);
  await t.press(B, { a: "zx", x: "sgR", i: 5 });
  await at(5);
  assertEquals([rang(A, 5), rang(B, 5)], [1, 1]);
  await t.db.close();
});
