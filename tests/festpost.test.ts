import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { coderDay, mothersDay } from "../supabase/functions/eltar/fest.ts";
import { FEST_OFF, FEST_POSTS, festDate, festNext, festPost, festText } from "../supabase/functions/eltar/festpost.ts";
import { makeBot } from "./harness.ts";

const msk = (s: string) => Date.parse(`${s}:00+03:00`);
function stand() {
  const kv = new Map<string, string>(), posts: any[] = [], errs: string[] = [], told: string[] = [], files: string[] = [];
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v), logError: async (_: string, m: string) => void errs.push(m) };
  const bad = { up: 0, post: null as null | Error };
  const get = (async (u: string) => (files.push(u), u === "https://up" ? Response.json(bad.up-- > 0 ? {} : { file: "f" }) : new Response("GIF89a"))) as unknown as typeof fetch;
  const vk = { call: async (m: string, p: any) => {
    if (m === "docs.getMessagesUploadServer") return { upload_url: "https://up" } as any;
    if (m === "docs.save") return { doc: { id: 7, owner_id: 1, access_key: "k" } } as any;
    if (bad.post) { const e = bad.post; bad.post = null; throw e; }
    posts.push(p);
    return { post_id: 200 + posts.length } as any;
  } };
  return { kv, posts, errs, told, files, bad, run: (s: string) => festPost(vk, store, async () => 5, msk(s), async () => 1, async (x) => void told.push(x), get) };
}

Deno.test("посты к праздникам: в свой день, один раз, с гифкой, и на следующий год снова", async () => {
  const t = stand();
  assertEquals([await t.run("2028-01-06T12:00"), await t.run("2028-01-07T09:50"), t.posts.length], ["", "", 0]);
  assertMatch(await t.run("2028-01-07T10:00"), /«Рождество»: vk\.com\/wall-5_201/);
  assertEquals([t.posts[0].attachments, t.posts[0].owner_id, t.posts[0].publish_date], ["doc1_7_k", -5, undefined]);
  assertMatch(t.files[0], /wall\/prazdnik-rozhdestvo\.gif$/);
  assertEquals([await t.run("2028-01-07T10:10"), await t.run("2028-01-07T23:50"), t.posts.length], ["", "", 1]);
  assertMatch(await t.run("2029-01-07T10:00"), /Рождество/);
  assert(t.posts[0].message !== t.posts[1].message);
  // новогодний: год подставлен наступающий
  await t.run("2029-12-31T10:00");
  assert(!t.posts[2].message.includes("{") && !/20(?!30)\d\d/.test(t.posts[2].message), t.posts[2].message);
});

Deno.test("посты к праздникам: подвижные даты и два праздника в один день", async () => {
  const on = (id: string, y: number) => festDate(FEST_POSTS.find((f) => f.id === id)!, y);
  assertEquals([on("pasha", 2027), on("masl", 2027), on("pasha", 2028), on("masl", 2028)], ["2027-05-02", "2027-03-08", "2028-04-16", "2028-02-21"]);
  assertEquals([mothersDay(2026), mothersDay(2027), mothersDay(2031), coderDay(2027), coderDay(2028)], ["2026-11-29", "2027-11-28", "2031-11-30", "2027-09-13", "2028-09-12"]);
  const t = stand(); // 8 марта 2027 - ещё и начало Масленицы
  assertMatch(await t.run("2027-03-08T10:00"), /8 Марта/);
  assertEquals(await t.run("2027-03-08T16:50"), "");
  assertMatch(await t.run("2027-03-08T17:00"), /Масленица/);
  assertEquals([await t.run("2027-03-08T17:10"), t.posts.length], ["", 2]);
});

Deno.test("посты к праздникам: сбой до записи повторяется, потерянный ответ нет, выключатель", async () => {
  const t = stand();
  t.bad.up = 1;
  assertMatch(await t.run("2027-06-01T10:00"), /ошибка/);
  assertMatch(await t.run("2027-06-01T10:10"), /wall-5_201/);
  t.bad.post = Object.assign(new Error("VK 10"), { code: 10 });
  assertMatch(await t.run("2027-06-12T10:00"), /ошибка/);
  assertMatch(await t.run("2027-06-12T10:10"), /wall-5_202/);
  t.bad.post = new Error("обрыв");
  assertMatch(await t.run("2027-07-30T10:00"), /обрыв/);
  assertEquals([await t.run("2027-07-30T10:10"), t.posts.length, t.errs.length > 0], ["", 2, true]);
  t.kv.set(FEST_OFF, "1");
  assertEquals(await t.run("2027-09-01T12:00"), "");
  t.kv.set(FEST_OFF, "");
  assertMatch(await t.run("2027-09-01T12:10"), /День знаний/);
});

Deno.test("посты к праздникам: тексты и гифки на месте на годы вперёд", async () => {
  for (const f of FEST_POSTS) {
    const g = await Deno.stat(new URL(`../assets/wall/prazdnik-${f.pic}.gif`, import.meta.url));
    assert(g.size > 50_000 && g.size < 2_000_000, f.pic);
    assertEquals(new Set(f.text).size, 3, f.id);
    for (const x of f.text) assert(!/[—–]| - |#|https?:|20\d\d/.test(x), x);
    for (let y = 2027; y < 2040; y++) assertMatch(festDate(f, y), new RegExp(`^${y}-\\d\\d-\\d\\d$`)), assert(festText(f, y).length > 20);
  }
  for (let y = 2027; y < 2040; y++) assertEquals(festNext(msk(`${y}-01-01T12:00`), 99).filter((x) => x.day < `${y + 1}`).length, FEST_POSTS.length);
});

Deno.test("посты к праздникам: хозяин видит график и выключает, игрок нет", async () => {
  const t = await makeBot({ start: msk("2027-01-02T12:00"), owner: 1 } as any);
  await t.press(1, { a: "cls", c: "warrior" }); await t.press(1, { a: "nmK" });
  await t.msg(1, "посты праздников");
  assertMatch(t.vk.sent().at(-1)!, /выходят сами[\s\S]*Обычные[\s\S]*07\.01 Рождество\n13\.01 Старый/);
  await t.msg(1, "посты праздников выкл");
  assertMatch(t.vk.sent().at(-1)!, /выключены/);
  assertEquals(await t.store.kvGet(FEST_OFF), "1");
  await t.msg(1, "праздники");
  assertMatch(t.vk.sent().at(-1)!, /🎉 Праздники/);
  await t.press(2, { a: "cls", c: "warrior" }); await t.press(2, { a: "nmK" });
  await t.msg(2, "посты праздников вкл");
  assertEquals(await t.store.kvGet(FEST_OFF), "1");
  await t.db.close();
});
