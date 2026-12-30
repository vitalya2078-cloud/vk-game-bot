// Карточка «Стата беседы»: настоящие имена и числа, узорные буквы читаемы, без картинки остаётся полный текст.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { legible, repCard, repGoal, stataCard } from "../supabase/functions/eltar/letopis.ts";

const CHAT = 2_000_000_077;
/** Склад картинок берём из репозитория: в сеть тесты не ходят. */
async function local<R>(fn: () => Promise<R>, fail = false): Promise<R> {
  const old = globalThis.fetch;
  globalThis.fetch = ((u: string | URL, o?: RequestInit) => {
    const m = String(u).match(/eltar-media\/(.*)/);
    return !m ? old(u, o) : Promise.resolve(fail ? new Response("", { status: 500 }) : new Response(Deno.readFileSync(new URL(`../assets/${m[1]}`, import.meta.url))));
  }) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = old; }
}

Deno.test("стата: без склада картинок остаётся полный текст, картинка добавляется в то же сообщение", async () => {
  const t = await makeBot();
  for (const u of [71, 72, 73]) await t.msg(u, "привет", { peer_id: CHAT });
  await local(() => t.msg(71, "стата", { peer_id: CHAT }), true);
  let m = t.vk.last("messages.send").message as string;
  assertMatch(m, /🔥 АКТИВНОСТЬ[\s\S]*Писали сегодня: 3[\s\S]*Всего сообщений: 4/);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.edit").length, 0);
  await local(() => t.msg(71, "стата", { peer_id: CHAT }));
  assert(!t.vk.last("messages.send").attachment, "текст не ждёт картинку");
  m = t.vk.last("messages.edit").message as string;
  assertMatch(m, /🔥 АКТИВНОСТЬ[\s\S]*\[id72\|/);
  assertMatch(String(t.vk.last("messages.edit").attachment), /^photo/);
  await t.msg(72, "стата за неделю", { peer_id: CHAT });
  assertMatch(t.vk.last("messages.send").message as string, /ЗА НЕДЕЛЮ/);
  await t.db.close();
});

Deno.test("карточка: узорные буквы превращаются в обычные, один человек и длинные имена не ломают лист", async () => {
  assertEquals([legible("𝐎𝐮𝐫 𝐖𝐨𝐫𝐥𝐝", "x"), legible("🤍🤍", "Наша беседа"), legible("愛", "Участник"), legible("Ёж Й", "x"), legible("Žhen'ka", "x"), legible("ᴋᴏᴛ", "x")], ["Our World", "Наша беседа", "Участник", "Ёж Й", "Zhen'ka", "kot"]);
  await local(async () => {
    const b = await stataCard({ chat: "А".repeat(80), when: "сегодня", rows: [{ name: "Очень длинное имя с фамилией и отчеством", n: 1_234_567 }], people: 1, total: 1_234_567 });
    assert(b[0] === 0xff && b[1] === 0xd8 && b.length > 50_000);
  });
});

Deno.test("стата: пишет один человек - картинка тоже есть, скрытых из топов в днях нет", async () => {
  const t = await makeBot();
  await t.msg(71, "привет", { peer_id: CHAT });
  await local(() => t.msg(71, "актив неделя", { peer_id: CHAT }));
  assertMatch(String(t.vk.last("messages.edit").attachment), /^photo/);
  const d = await t.store.openDays(CHAT, 5);
  assertEquals([d.length, d.at(-1)!.msgs, d[0].msgs], [5, 2, 0]);
  await t.db.close();
});

Deno.test("имя не пришло из ВК: в топе номер страницы, а не «undefined»", async () => {
  const t = await makeBot(), call = t.vk.call.bind(t.vk);
  t.vk.call = ((m: string, p: Record<string, unknown>) => m === "users.get" ? Promise.resolve(String(p.user_ids).split(",").map((id) => ({ id: Number(id) }))) : call(m, p)) as typeof t.vk.call;
  await t.msg(71, "привет", { peer_id: CHAT });
  await t.msg(71, "стата", { peer_id: CHAT });
  const m = t.vk.last("messages.send").message as string;
  assertMatch(m, /\[id71\|id71\]/);
  assertEquals(m.includes("undefined"), false);
  await t.db.close();
});

Deno.test("реп: короткий текст сразу, следом картинка; место как в «топ реп», скрытого в счёте нет", async () => {
  assertEquals([-4, 0, 9, 10, 37].map(repGoal), [0, 10, 10, 20, 40]);
  const t = await makeBot();
  for (const u of [71, 72, 73]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.db.query("update eltar.chat_members set rep = case user_id when 71 then 5 when 72 then 9 else 50 end where peer_id = $1", [CHAT]);
  await t.db.query("insert into eltar.ghosts (id) values (73) on conflict do nothing");
  await t.db.query("insert into eltar.rep_votes (peer_id, giver, target, msg, delta) values ($1, 72, 71, 1, 2)", [CHAT]);
  assertEquals(await t.store.repPlace(CHAT, 71), { place: 2, of: 2, week: 2 });
  assertEquals((await t.store.repPlace(CHAT, 73)).place, null);
  await local(() => t.msg(71, "реп", { peer_id: CHAT }));
  const m = t.vk.last("messages.send");
  assertMatch(m.message as string, /^⭐ Репутация .*: 5$/);
  assert(!m.attachment);
  assertMatch(String(t.vk.last("messages.edit").attachment), /^photo/);
  await t.db.close();
});
