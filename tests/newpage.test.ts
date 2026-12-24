// Новые страницы на входе: оценка возраста, мут до решения, исключение, исключения из правила.
import { assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { byLine, LINE, PER_DAY } from "../supabase/functions/eltar/newpage.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, NEW = 77;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async (np: { d: number; a: string } | null, days: number | null) => {
  const t = await makeBot({ owner: 900, start: Date.now() });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.store.chatExt(CHAT, { np } as any);
  t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext);
  t.bot.chat.newpage!.days = () => Promise.resolve(days);
  return t;
};
const join = (t: T, by = NEW) => t.msg(by, "", { peer_id: CHAT, action: { type: by === NEW ? "chat_invite_user_by_link" : "chat_invite_user", member_id: NEW } });
const last = (t: T) => t.vk.sent().at(-1) ?? "";
const muted = async (t: T) => !!(await t.store.chatMember(CHAT, NEW)).muted_until;
const kicked = (t: T) => t.vk.calls.some((c) => c.method === "messages.removeChatUser");
const btn = (t: T, k: string) => t.vk.calls.filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.m === "np" && p.k === k)!;

Deno.test("возраст: стена заходов, линия номеров, непонятное", async () => {
  const start = Date.UTC(2026, 11, 25), t = await makeBot({ start }), np = t.bot.chat.newpage!, at = (d: number) => start / 1000 - d * 86400;
  let seen: number[] = [], code = "", n = 0;
  (np as any).vk = { call: (_: string, p: any) => { code = p.code; n++; return Promise.resolve({ response: [[null, ...seen.toReversed()], []], errors: [] }); } };
  // четверть бросила страницу в первый день, остальные заходят
  seen = [...Array.from({ length: 10 }, (_, i) => at(12 - i / 100)), ...Array.from({ length: 30 }, (_, i) => at(11 - i / 3))];
  assertEquals(await np.days(1_136_580_000), 12);
  assertEquals(JSON.parse((await t.store.kvGet("np_marks"))!).length, 1);
  assertEquals(code.match(/API\.users\.get/g)!.length, 25);
  assertMatch(code, /^return \[API\.users\.get\(\{"user_ids":"1136578750,/);
  // заходы размазаны на месяц: стены нет, странице больше месяца
  seen = Array.from({ length: 60 }, (_, i) => at(29.9 - i / 2));
  assertEquals(await np.days(1_135_500_000), 30);
  assertEquals(await np.days(1_133_500_000), 64);
  seen = seen.slice(0, 19);
  assertEquals(await np.days(1_136_000_000), null); // мало данных
  n = 0;
  assertEquals((await np.days(550_304_008))! > 365, true);
  assertEquals(await np.days(200_012_355_455), null);
  assertEquals(n, 0); // давних и непонятных ВК не спрашиваем
  await t.db.close();
});
Deno.test("точки: между ними по прямой, за краем по скорости", () => {
  const m = { id: LINE.id + 1_000_000, at: LINE.at + 10 * 86400 };
  assertEquals(byLine(LINE.id + 500_000, [m]), LINE.at + 5 * 86400);
  assertEquals(byLine(m.id + PER_DAY, [m]), m.at + 86400);
  assertEquals(byLine(LINE.id - PER_DAY, [m]), LINE.at - 86400);
});
Deno.test("мут до решения: пустить даёт обычную встречу, второй раз не проверяем", async () => {
  const t = await make({ d: 30, a: "m" }, 2);
  await join(t);
  assertMatch(last(t), /страница совсем новая[\s\S]*около 2 дней/);
  assertEquals(await muted(t), true);
  const y = btn(t, "y");
  await t.press(A, y, CHAT);
  assertEquals(await muted(t), true);
  await t.press(ADMIN, y, CHAT);
  assertEquals(await muted(t), false);
  assertMatch(last(t), /админ открыл вам чат\.\n\n[\s\S]*Игрок77/);
  await join(t);
  assertEquals(await muted(t), false);
  await t.db.close();
});
Deno.test("исключить кнопкой, исключать сразу, только сказать", async () => {
  let t = await make({ d: 30, a: "m" }, 0);
  await join(t); await t.press(ADMIN, btn(t, "n"), CHAT);
  assertEquals(kicked(t), true);
  await t.db.close();
  t = await make({ d: 7, a: "k" }, 6);
  await join(t);
  assertEquals(kicked(t), true); assertMatch(last(t), /не пускаем/);
  await t.db.close();
  t = await make({ d: 7, a: "t" }, 6);
  await join(t);
  assertEquals([kicked(t), await muted(t)], [false, false]);
  const adm = t.vk.calls.filter((c) => c.method === "messages.send" && Number(c.params.peer_id) === ADMIN).map((c) => c.params.message).join();
  assertMatch(adm, /Страница совсем новая/);
  await t.db.close();
});
Deno.test("команда: свой срок и действие", async () => {
  const t = await make(null, 0), np = async () => (await t.store.chat(CHAT)).ext?.np;
  await t.msg(A, "новые страницы 14 кик", { peer_id: CHAT });
  assertEquals(await np(), undefined);
  await t.msg(ADMIN, "новые страницы 14 кик", { peer_id: CHAT });
  assertEquals(await np(), { d: 14, a: "k" });
  assertMatch(last(t), /моложе 14 дн\., исключить/);
  await t.msg(ADMIN, "новые страницы выкл", { peer_id: CHAT });
  assertEquals(await np(), undefined);
  await t.db.close();
});
Deno.test("старых, приглашённых админом и непонятных не трогаем; выключено, и проверки нет", async () => {
  for (const [np, d, by] of [[{ d: 30, a: "k" }, 30, NEW], [{ d: 30, a: "k" }, 1, ADMIN], [{ d: 30, a: "k" }, null, NEW], [null, 0, NEW]] as const) {
    const t = await make(np as any, d);
    await join(t, by);
    assertEquals([kicked(t), await muted(t)], [false, false]);
    assertNotMatch(t.vk.sent().filter((_, i, l) => i === l.length - 1).join(), /не пускаем/);
    await t.db.close();
  }
  const t = await make({ d: 30, a: "k" }, 0);
  await join(t, A); // позвал обычный участник: проверяем
  assertEquals(kicked(t), true);
  await t.db.close();
});
