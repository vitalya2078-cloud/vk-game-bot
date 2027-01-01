import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { AUTO_BANK, AUTO_WORLD } from "../supabase/functions/eltar/autobank.ts";
import { AUTO_FROM, AUTO_OFF, autoNext, autoPost, SLOTS } from "../supabase/functions/eltar/autopost.ts";
import { festNext } from "../supabase/functions/eltar/festpost.ts";
import { puzzle, thieves } from "../supabase/functions/eltar/puzzle.ts";
import { WORDS } from "../supabase/functions/eltar/words.ts";
import { makeBot } from "./harness.ts";

const msk = (s: string) => Date.parse(`${s}:00+03:00`), DAY = 86_400_000, BAD = /[—–]| - |#|https?:|undefined|null|NaN/;
function stand(live = true) {
  const kv = new Map<string, string>(), posts: any[] = [], errs: string[] = [], told: string[] = [], files: string[] = [], bad: (Error | null)[] = [];
  let at = 0, file = 200;
  const iso = (ms: number) => new Date(ms).toISOString();
  const store: any = {
    kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v), logError: async (_: string, m: string) => void errs.push(m),
    weekTop: async () => live ? [{ name: "Арвен [x|y]", level: 9, n: 1200 }, { name: "Тихоня", level: 5, n: 7 }] : [],
    league: async () => live ? [{ peer: 1, title: "Беседа @all", score: 50, people: 4 }] : [],
    wbHistory: async () => ({ total: 1, list: live ? [{ name: "Илвир", killed: true, killer_name: "Арвен", ended_at: iso(at - DAY) }] : [] }),
    getPlayer: async (u: number) => u === 2 ? { name: "Тихоня" } : null,
  };
  const get = (async (u: string) => (files.push(u), u === "https://up" ? Response.json({ file: "f" }) : new Response("GIF89a", { status: file }))) as unknown as typeof fetch;
  const vk = { call: async (m: string, p: any) => {
    if (m === "docs.getMessagesUploadServer") return { upload_url: "https://up" } as any;
    if (m === "docs.save") return { doc: { id: 7, owner_id: 1 } } as any;
    const e = bad.shift();
    if (e) throw e;
    posts.push({ ...p, at });
    return { post_id: 200 + posts.length } as any;
  } };
  return { kv, posts, errs, told, files, bad, noFile: (v: boolean) => void (file = v ? 404 : 200), run: (t: string | number) => (at = typeof t === "number" ? t : msk(t), autoPost(vk, store, async () => 5, at, async () => 1, async (x) => void told.push(x), get)) };
}

Deno.test("посты сами: шесть лет без пропусков, в свои дни, без повторов подряд, праздники не заняты", async () => {
  const t = stand(), from = msk("2027-01-20T20:00");
  for (let i = 0; i < 365 * 6; i++) await t.run(from + i * DAY);
  assertEquals([t.errs, t.told], [[], []]);
  const days = new Set(t.posts.map((p) => new Date(p.at + 3 * 3_600_000).toISOString().slice(0, 10))), last = new Map<string, number>();
  assertEquals(days.size, t.posts.length);
  assert([...days][0] >= AUTO_FROM && t.posts.length > 1150, String(t.posts.length));
  for (let i = 6; i < 365 * 6; i++) {
    const now = from + i * DAY, d = new Date(now + 3 * 3_600_000).toISOString().slice(0, 10), fest = festNext(now, 1)[0].day === d;
    assertEquals(days.has(d), !fest && SLOTS.some((s) => s.d === new Date(d).getUTCDay()), d);
  }
  t.posts.forEach((p, i) => {
    assert(!BAD.test(p.message) && p.message.length < 1500 && !/[@\[\]|*]/.test(p.message), p.message);
    const body = p.message.split(/\n\n(?:И ответ на|Ответ скажем|Пишите свои версии|Кто первый)/)[0], was = last.get(body);
    assert(was === undefined || i - was > 60 || body.includes("Самая живая беседа"), `${i} и ${was}: ${body}`);
    last.set(body, i);
  });
  // каждая загадка получает ответ, и не дольше чем через три записи
  const ask = t.posts.map((p, i) => /(?:Ответ скажем|Пишите свои версии|Кто первый\?)/.test(p.message) ? i : -1).filter((i) => i >= 0);
  for (const i of ask) if (i + 1 < t.posts.length) assertMatch(t.posts[i + 1].message, /И ответ на прошлую загадку\. /);
  // гифки всех записей лежат в репозитории
  for (const f of new Set(t.files.filter((x) => x !== "https://up"))) assert((await Deno.stat(new URL(`../assets/wall/${f.split("/").at(-1)}`, import.meta.url))).size > 20_000, f);
});

Deno.test("посты сами: итоги недели, тихая неделя, отказ от имени", async () => {
  const t = stand();
  await t.run("2027-01-31T19:00");
  assertMatch(t.posts[0].message, /Больше всех побед в походах: Арвен xy \(1 ?200\), Тихоня \(7\)\.\n💬 Самая живая беседа недели: «Беседа all»\.\n🐉 Илвир: повержен всем миром\. Последний удар записан за героем Арвен\./);
  t.kv.set("wall_hide", "[2]");
  t.kv.set("season_last", JSON.stringify({ sid: 24324, at: msk("2027-02-01T00:10"), l: ["Арвен", "Тихоня"] }));
  await t.run("2027-02-07T19:00");
  assertMatch(t.posts[1].message, /🏆 Сезон «.+» завершён\. Лучший герой: Арвен\./);
  assert(!t.posts[1].message.includes("Тихоня"));
  await t.run("2027-02-14T19:00"); // праздник: стена занята
  assertEquals(t.posts.length, 2);
  const q = stand(false);
  await q.run("2027-01-31T19:00");
  assert(AUTO_WORLD.some((x) => x.t === q.posts[0].message));
});

Deno.test("посты сами: сбои, письмо хозяину, запись без гифки, выключатель", async () => {
  const t = stand(), no = () => Object.assign(new Error("VK 214"), { code: 214 });
  assertEquals([await t.run("2027-01-23T18:00"), await t.run("2027-01-26T17:50")], ["", ""]);
  t.bad.push(no(), no());
  await t.run("2027-01-26T18:00"); await t.run("2027-01-26T18:10");
  assertEquals([t.told.length, t.errs.length], [0, 1]);
  const text = (await t.run("2027-01-26T18:20"), t.posts[0].message);
  assertEquals([t.posts.length, t.told.length, await t.run("2027-01-26T18:30")], [1, 0, ""]);
  t.noFile(true); // гифку взять неоткуда: на седьмой раз выходит без неё
  for (let i = 0; i < 9; i++) await t.run(msk("2027-01-28T18:00") + i * 600_000);
  assertEquals([t.posts.length, t.posts[1].attachments, t.told.length], [2, undefined, 1]);
  assertMatch(t.told[0], /⚠ Пост в группу не вышел: знакомство с миром[\s\S]*HTTP 404[\s\S]*каждые 10 минут/);
  assert(text !== t.posts[1].message);
  t.noFile(false);
  t.bad.push(new Error("обрыв")); // ответа нет: мог и выйти, не повторяем, но хозяину говорим сразу
  for (let i = 0; i < 4; i++) await t.run(msk("2027-01-30T12:00") + i * 600_000);
  assertEquals([t.posts.length, t.told.length], [2, 2]);
  t.kv.set(AUTO_OFF, "1");
  assertEquals(await t.run("2027-02-02T18:00"), "");
  t.kv.set(AUTO_OFF, "");
  assertMatch(await t.run("2027-02-02T18:10"), /загадка/);
});

Deno.test("загадки: ответ один и верный, слова не складываются в другое", () => {
  const dict = new Set(WORDS.split(" ")), seen = new Set<string>(), key = (w: string) => [...w.toLowerCase().replace(/ё/g, "е")].sort().join("");
  for (let n = 0; n < 400; n++) {
    const p = puzzle(n);
    assertEquals(p, puzzle(n));
    assert(!BAD.test(p.text + p.answer), p.text + p.answer);
    seen.add(p.text);
    if (p.kind === "liar") {
      const l = [...p.text.matchAll(/^(\S+): «(Это )?(\S+?)( ни при чём)?»\.$/gm)], who = l.map((x) => x[1]), t = thieves(l.map((x) => ({ x: who.indexOf(x[3]), yes: !!x[2] })));
      assertEquals(t.length, 1, p.text);
      assert(p.answer.startsWith(`это ${who[t[0]]}.`), p.answer);
    }
    if (p.kind === "scales") {
      const w = [...p.text.matchAll(/^(\d?) ?\S+ и (\d?) ?\S+ вместе: (\d+) кг/gm)].map((x) => [Number(x[1] || 1), Number(x[2] || 1), Number(x[3])]), v = p.answer.match(/(\d+) кг, \S+ (\d+) кг/)!.slice(1).map(Number);
      assertEquals(w.length, 2, p.text);
      for (const [a, b, s] of w) assertEquals(a * v[0] + b * v[1], s);
      assert(w[0][0] * w[1][1] !== w[0][1] * w[1][0]);
    }
    if (p.kind === "word") {
      const w = p.answer.replace(".", ""), letters = p.text.split("\n\n")[1].replace(/ /g, "");
      assertEquals(key(letters), key(w));
      assert(letters.toLowerCase() !== w);
      assertEquals([...dict].filter((x) => x.length === w.length && key(x) === key(w) && x.replace(/ё/g, "е") !== w.replace(/ё/g, "е")), []);
    }
  }
  assert(seen.size > 380, String(seen.size));
});

Deno.test("посты сами: банк чистый, хозяин видит график, игрок убирает имя", async () => {
  assertEquals([AUTO_BANK.length, new Set(AUTO_BANK.map((x) => x.t)).size, new Set(AUTO_WORLD.map((x) => x.key)).size], [150, 150, AUTO_WORLD.length]);
  for (const x of [...AUTO_BANK, ...AUTO_WORLD]) assert(!BAD.test(x.t), x.t);
  for (const x of AUTO_WORLD) assert((await Deno.stat(new URL(`../assets/wall/mir-${x.key}.gif`, import.meta.url))).size > 20_000, x.key);
  assertEquals(autoNext(msk("2027-01-02T12:00"), 3).map((x) => `${x.day} ${x.h}`), ["2027-01-26 18", "2027-01-28 18", "2027-01-30 12"]);
  const t = await makeBot({ start: msk("2027-01-02T12:00"), owner: 1 } as any);
  for (const u of [1, 2]) await t.press(u, { a: "cls", c: "warrior" }), await t.press(u, { a: "nmK" });
  await t.msg(1, "посты группы");
  assertMatch(t.vk.sent().at(-1)!, /26\.01 загадка\n28\.01 знакомство с миром\n30\.01 живой текст/);
  await t.msg(1, "посты группы выкл");
  assertEquals(await t.store.kvGet(AUTO_OFF), "1");
  await t.msg(2, "имя в группе");
  assertMatch(t.vk.sent().at(-1)!, /Убрать: «имя в группе выкл»/);
  await t.msg(2, "имя в группе выкл");
  assertEquals([await t.store.kvGet("wall_hide"), /не назовут/.test(t.vk.sent().at(-1)!)], ["[2]", true]);
  await t.msg(2, "имя в группе вкл");
  assertEquals(await t.store.kvGet("wall_hide"), "[]");
  await t.db.close();
});
