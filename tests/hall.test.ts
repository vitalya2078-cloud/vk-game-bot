// Гильдии: открытые и по заявке, приглашения, отказ с причиной; стрелки листания всегда парой.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { cleanReason, HALL } from "../supabase/functions/eltar/hall.ts";
import { pager } from "../supabase/functions/eltar/vk.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";

const T0 = Date.UTC(2026, 11, 23, 9), L = 931, A = 932, B = 933, H = 3_600_000;
type T = Awaited<ReturnType<typeof makeBot>>;
async function setup() {
  const t = await makeBot({ start: T0 });
  for (const [id, n] of [[L, "Лидер"], [A, "Аня"], [B, "Боря"]] as const) await t.store.createPlayer(id, n, "warrior", 100_000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0 } as any);
  await t.db.query("update eltar.players set level = 20");
  await t.msg(L, "гильдия создать Стражи");
  const g = (await t.store.getPlayer(L))!.guild_id!;
  t.advance(5000);
  return { t, g };
}
const to = (t: T, id: number) => t.vk.calls.filter((c) => c.params.message && (Number(c.params.peer_id) === id || String(c.params.peer_ids ?? "") === String(id))).at(-1)!.params;
const guild = async (t: T, id: number) => (await t.store.getPlayer(id))!.guild_id ?? null;

Deno.test("причина: без ссылок и упоминаний; стрелки парой", () => {
  assertEquals(cleanReason("Мало боёв, приходи с 30 уровня. Удачи!"), "Мало боёв, приходи с 30 уровня. Удачи!");
  assertEquals(cleanReason("иди в [club1|нашу группу] https://x.y/z vk.com/abc t.me/q сайт.рф/a @id5 всё"), "иди в нашу группу всё");
  assertEquals(pager(0, 1, (pg) => ({ a: "bag", pg })), []);
  const pg = (p: number, n: number) => pager(p, n, (x) => ({ a: "bag", pg: x })).map((b) => JSON.parse(String((b.action as any).payload)).pg);
  assertEquals([pg(0, 3), pg(1, 3), pg(2, 3), pg(1, 2)], [[2, 1], [0, 2], [1, 0], [0, 0]]);
});

Deno.test("открытая гильдия: список, карточка, вступление кнопкой, по номеру и по имени", async () => {
  const { t, g } = await setup();
  await t.press(A, { a: "ghL" });
  assertMatch(to(t, A).message, /Куда вступить[\s\S]*🔓 Стражи[\s\S]*1\/10/);
  await t.press(A, { a: "ghV", g });
  assert(kbPayloads(to(t, A)).some((x) => x.a === "ghJ" && x.g === g));
  await t.press(A, { a: "ghJ", g });
  assertEquals(await guild(t, A), g);
  assertMatch(to(t, L).message, /вступает.*Аня/);
  await t.msg(B, `гильдия вступить ${g}`);
  assertEquals(await guild(t, B), g);
  await t.msg(B, "гильдия покинуть");
  await t.msg(B, "гильдия вступить «стражи»");
  assertEquals(await guild(t, B), g);
  await t.msg(L, `гильдия выгнать ${(await t.store.getPlayer(B))!.num}`);
  assertEquals(await guild(t, B), null);
  await t.db.close();
});

Deno.test("по заявке: принять, отказать с готовой и своей причиной, повтор через сутки", async () => {
  const { t, g } = await setup();
  await t.press(A, { a: "ghM", v: "ask" });
  assert((await t.store.guildInfo(g))!.mode === "open", "чужой режим не меняет");
  await t.press(L, { a: "ghM", v: "ask" });
  await t.msg(A, "гильдия вступить Стражи");
  assertEquals(await guild(t, A), null);
  assertMatch(to(t, A).message, /отправлена/);
  assertMatch(to(t, L).message, /Заявка в гильдию «Стражи»[\s\S]*Аня/);
  assertEquals(kbPayloads(to(t, L)).map((x) => x.a), ["ghY", "ghN", "pmP"]);
  const n = t.vk.calls.length;
  await t.press(A, { a: "ghJ", g });
  assert(!t.vk.calls.slice(n).some((c) => Number(c.params.peer_id) === L && c.method === "messages.send"), "вторая заявка лидера не дёргает");
  await t.press(A, { a: "ghY", t: A });
  assertEquals(await guild(t, A), null, "сам себя не примет");
  await t.press(L, { a: "guild" });
  assertMatch(JSON.stringify(to(t, L).keyboard), /Заявки: 1/);
  await t.press(L, { a: "ghY", t: A });
  assertEquals(await guild(t, A), g);
  assertMatch(to(t, A).message, /Вас приняли/);
  await t.press(L, { a: "ghY", t: A });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /закрыта/);
  // отказ с готовой причиной
  await t.press(B, { a: "ghJ", g });
  await t.press(L, { a: "ghN", t: B });
  await t.press(L, { a: "ghR", t: B, r: 0 });
  assertMatch(to(t, B).message, /отказала в приёме\.\nПричина: Пока мал уровень/);
  await t.press(B, { a: "ghJ", g });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /через сутки/);
  t.advance(25 * H);
  await t.press(B, { a: "ghJ", g });
  // своя причина: ссылка не проходит, отмена возвращает к выбору
  await t.press(L, { a: "ghO", t: B });
  await t.msg(L, "https://zlo.ru");
  assertMatch(to(t, L).message, /Ссылки/);
  await t.msg(L, "отмена");
  assertMatch(to(t, L).message, /Отказ в гильдию/);
  await t.press(L, { a: "ghO", t: B });
  await t.msg(L, "Приходи через неделю");
  assertMatch(to(t, B).message, /Причина: Приходи через неделю/);
  assert(kbPayloads(to(t, B)).some((x) => x.a === "pmB" && x.t === L));
  assertEquals((await t.store.getPlayer(L))!.data.ghW, undefined);
  // без причины
  t.advance(25 * H);
  await t.press(B, { a: "ghJ", g });
  await t.press(L, { a: "ghR", t: B });
  assert(!/Причина/.test(to(t, B).message));
  await t.db.close();
});

Deno.test("приглашение: вступает сразу и в закрытую; отказ; профиль; заявка сгорает; больше трёх заявок нельзя", async () => {
  const { t, g } = await setup(), num = async (id: number) => (await t.store.getPlayer(id))!.num;
  await t.press(L, { a: "ghM", v: "ask" });
  await t.msg(A, `гильдия пригласить ${await num(B)}`);
  await t.press(B, { a: "ghL" });
  assert(!/зовут/.test(to(t, B).message), "не лидер звать не может");
  await t.msg(L, `профиль ${await num(A)}`);
  await t.press(L, { a: "ghI", t: A });
  assertMatch(to(t, A).message, /зовёт вас в гильдию «Стражи»/);
  await t.press(A, { a: "ghX", g });
  assertMatch(to(t, L).message, /отклонено/);
  await t.press(L, { a: "ghI", t: A });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /через сутки/);
  await t.press(A, { a: "ghJ", g });
  await t.press(A, { a: "ghX", g }); // свою заявку можно забрать
  await t.msg(L, `гильдия пригласить ${await num(B)}`);
  await t.press(B, { a: "ghJ", g });
  assertEquals(await guild(t, B), g);
  // заявка без ответа
  await t.press(A, { a: "ghJ", g });
  t.advance(HALL.wait + H);
  await t.bot.tick();
  assert(t.vk.calls.some((c) => /не ответила на вашу заявку/.test(String(c.params.message))));
  assertEquals((await t.db.query("select * from eltar.guild_asks")).rows.length, 0);
  // четвёртая заявка
  await t.db.query("insert into eltar.guilds (name, leader, mode) select 'Г' || i, 931, 'ask' from generate_series(1, 6) i");
  const ids = (await t.db.query("select id from eltar.guilds where name like 'Г%' order by id")).rows.map((x: any) => Number(x.id));
  for (const id of ids.slice(0, 4)) await t.press(A, { a: "ghJ", g: id });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /уже 3 заявки/);
  await t.press(A, { a: "ghL" });
  assert(kbPayloads(to(t, A)).filter((x) => x.a === "ghL").length === 2, "две стрелки");
  await t.press(A, { a: "ghL", pg: 1 });
  assertMatch(to(t, A).message, /Страница 2 из 2/);
  // лидер заблокировал игрока - заявка не проходит
  await t.press(L, { a: "pmB", t: A });
  await t.db.query("delete from eltar.guild_asks");
  await t.press(A, { a: "ghJ", g });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /не принимает/);
  await t.db.close();
});
