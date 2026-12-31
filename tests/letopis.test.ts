// Карточка «Стата беседы»: настоящие имена и числа, узорные буквы читаемы, без картинки остаётся полный текст.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { legible, repCard, repGoal, stataCard } from "../supabase/functions/eltar/letopis.ts";
import { addXp, xpToNext } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { quizOf } from "../supabase/functions/eltar/chatquiz.ts";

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

Deno.test("викторина: текст сразу, картинка в ту же карточку; ответили раньше - рисунок не приходит; скрытого нет в очках", async () => {
  const t = await makeBot(), photos = () => t.vk.calls.filter((c) => c.method === "messages.edit" && /^photo/.test(String(c.params.attachment))).length;
  for (const u of [71, 72]) await t.msg(u, "привет", { peer_id: CHAT });
  await local(() => t.msg(71, "викторина", { peer_id: CHAT }));
  assert(!t.vk.calls.filter((c) => c.method === "messages.send" && /Викторина ·/.test(String(c.params.message))).at(-1)!.params.attachment);
  assertEquals(photos(), 1);
  assertMatch(String(t.vk.last("messages.edit").params?.message ?? t.vk.last("messages.edit").message), /^❓ [^\n]+\n\n⏱ Следующая буква через 2 мин$/);
  await local(() => t.msg(71, "подсказка", { peer_id: CHAT }));
  assertEquals(photos(), 2, "после буквы лист новый");
  const ans = async () => quizOf((await t.db.query<any>("select state from eltar.chat_tables where kind = 'quiz' order by id desc limit 1")).rows[0].state.i).a[0];
  await t.msg(72, await ans(), { peer_id: CHAT });
  // пока лист рисуют, кто-то уже ответил
  const names = t.store.openIds.bind(t.store);
  t.store.openIds = async (ids) => { t.store.openIds = names; await t.msg(72, await ans(), { peer_id: CHAT }); return names(ids); };
  await local(() => t.msg(71, "викторина", { peer_id: CHAT }));
  assertEquals(photos(), 2);
  await t.db.query("insert into eltar.ghosts (id) values (72) on conflict do nothing");
  await t.msg(71, "очки викторины", { peer_id: CHAT });
  assertMatch(String(t.vk.last("messages.send").message), /ещё никто не набрал/);
  await t.db.close();
});

Deno.test("упоминание не вышло: голое «@id5 (Аня)» бот сам меняет на ссылку, нормальное не трогает", async () => {
  const t = await makeBot(), call = t.vk.call.bind(t.vk);
  let kept = "⏳ @id71 (Аня), [id72|Боря], напишите хоть слово";
  t.vk.call = ((m: string, p: Record<string, unknown>) => m === "messages.getByConversationMessageId" ? Promise.resolve({ items: [{ from_id: -1, text: kept }] }) : call(m, p)) as typeof t.vk.call;
  const edits = () => t.vk.calls.filter((c) => c.method === "messages.edit");
  assert(await t.bot.chat.say(CHAT, "⏳ [id71|Аня], [id72|Боря], напишите хоть слово", true));
  assertEquals(edits().length, 1);
  assertEquals(edits()[0].params.message, "⏳ [id71|Аня], [id72|Боря], напишите хоть слово"); // стенд возвращает оформление к разметке
  kept = "⏳ [id71|Аня], напишите хоть слово";
  await t.bot.chat.say(CHAT, kept, true);
  assertEquals(edits().length, 1);
  t.vk.blocked.add(CHAT);
  assertEquals(await t.bot.chat.say(CHAT, kept, true), false, "отказ внутри ответа - не отправлено");
  await t.db.close();
});

Deno.test("«стат» и другие короткие формы - то же, что «стата»; разговор не задет", async () => {
  const t = await makeBot();
  await t.msg(71, "привет", { peer_id: CHAT });
  for (const [x, want] of [["стат", /ЗА СЕГОДНЯ/], ["Стат", /ЗА СЕГОДНЯ/], ["Эль, стат", /ЗА СЕГОДНЯ/], ["стату", /ЗА СЕГОДНЯ/], ["stats", /ЗА СЕГОДНЯ/], ["стат неделя", /ЗА НЕДЕЛЮ/], ["стат беседы", /./], ["моя стат", /📇/], ["стат [id71|Аня]", /📇/]] as [string, RegExp][]) {
    t.vk.reset();
    await t.msg(71, x, { peer_id: CHAT });
    assertMatch(String(t.vk.sent()[0]), want, x);
  }
  t.vk.reset();
  await t.msg(71, "стат данные у них так себе", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 0);
  await t.db.close();
});

Deno.test("новый уровень: на круглом уровне в личку одна карточка, на обычном ничего", async () => {
  const t = await makeBot({ grow: true }), pics = () => t.vk.calls.filter((c) => c.method === "messages.send" && /уже \d+ уровень/.test(String(c.params.message)));
  await t.press(71, { a: "cls", c: "warrior" });
  const up = async (from: number, to: number) => {
    const p = (await t.store.getPlayer(71))!;
    p.level = from; p.xp = 0; p.data.sn = to; p.data.battle = null; p.data.kbv = KB_VER; delete p.data.askName; delete p.data.lc;
    while (p.level < to) addXp(p, xpToNext(p.level));
    await t.db.query("update eltar.players set level = $1, xp = 0, data = $2 where id = 71", [p.level, JSON.stringify(p.data)]);
    t.advance(60_000); // одинаковые слова подряд бот пропускает
    await local(() => t.msg(71, "меню"));
  };
  await t.msg(71, "меню");
  await up(11, 12);
  assertEquals(pics().length, 0);
  await up(19, 20);
  assertEquals(pics().length, 1);
  assertMatch(String(pics()[0].params.attachment), /^photo/);
  t.advance(60_000);
  await local(() => t.msg(71, "меню"));
  assertEquals(pics().length, 1, "второй раз не приходит");
  await t.db.close();
});

Deno.test("сезон: в личке топ с картинкой месяца, она одна на всех до смены тройки; в беседе текст; первой тройке именная карточка", async () => {
  const t = await makeBot(), A = 71, B = 72;
  t.advance(Date.parse("2027-01-31T12:00:00+03:00") - t.now());
  for (const u of [A, B]) await t.press(u, { a: "cls", c: "warrior" });
  await t.db.query(`update eltar.players set data = data || '{"sid": 24324, "sp": 80}'::jsonb, version = version + 1 where id = $1`, [A]);
  const pic = async (u: number, peer?: number) => { t.vk.reset(); await t.press(u, { a: "top", t: "season" }, peer); return String((t.vk.calls.filter((c) => /messages\.(send|edit)$/.test(c.method)).at(-1)!.params as any).attachment ?? ""); };
  await local(async () => {
    const one = await pic(A);
    assertMatch(one, /^photo/);
    assertEquals(t.uploads.at(-1), 0, "общую картинку грузим от группы");
    assertEquals(await pic(B), one); // та же картинка, второй раз не рисуем
    await t.db.query(`update eltar.players set data = data || '{"sid": 24324, "sp": 90}'::jsonb, version = version + 1 where id = $1`, [B]);
    assert(await pic(B) !== one);
    assertEquals(await pic(A, CHAT), "");
    t.advance(12 * 3_600_000 + 60_000);
    t.vk.reset();
    await t.bot.tick();
  });
  const l = t.vk.out().filter((x) => /Сезон «Январь 2027» завершён/.test(x.message));
  assertEquals(l.map((x) => [/место: (\d)/.exec(x.message)![1], /^photo/.test(x.attachment ?? "")]), [["1", true], ["2", true]]);
  await t.db.close();
});

Deno.test("сезон: склад картинок молчит - топ и письмо приходят текстом", async () => {
  const t = await makeBot(), A = 71;
  t.advance(Date.parse("2027-02-28T23:50:00+03:00") - t.now());
  await t.press(A, { a: "cls", c: "warrior" });
  await t.db.query(`update eltar.players set data = data || '{"sid": 24325, "sp": 80}'::jsonb, version = version + 1 where id = $1`, [A]);
  t.vk.reset();
  await local(() => t.press(A, { a: "top", t: "season" }), true);
  assertMatch(String((t.vk.calls.filter((c) => /messages\.(send|edit)$/.test(c.method)).at(-1)!.params as any).message), /Страж костра/);
  t.advance(12 * 60_000);
  t.vk.reset();
  await local(() => t.bot.tick(), true);
  assertEquals(t.vk.out().filter((x) => /Сезон «Февраль 2027» завершён/.test(x.message)).length, 1);
  await t.db.close();
});
