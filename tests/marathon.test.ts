// Марафон, байки, время в городах, свадьбы, срок брака, уровень беседы и ещё пара шуток.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { BANK } from "../supabase/functions/eltar/quizbank.ts";
import { MARA, type MaraState, mask, worth } from "../supabase/functions/eltar/mara.ts";
import { cityZone, JOKES, timeIn, VERSES, YARNS } from "../supabase/functions/eltar/yarns.ts";
import { horoscope } from "../supabase/functions/eltar/jokes.ts";
import { chatLevel } from "../supabase/functions/eltar/offers.ts";
import { OPTS } from "../supabase/functions/eltar/options.ts";
import { SWEAR_RE } from "../supabase/functions/eltar/meta.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11, C = 12, D = 13, DAY = 86_400_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async (start = Date.now()) => {
  const t = await makeBot({ owner: 900, start });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A, B, C, D]) await t.msg(u, "привет", { peer_id: CHAT });
  return t;
};
const say = (t: T, u: number, text: string, from?: number) => t.msg(u, text, { peer_id: CHAT, ...(from ? { reply_message: { from_id: from, text: "x" } } : {}) });
const last = (t: T) => t.vk.sent().at(-1) ?? "";
const btn = (t: T, k: string) => t.vk.calls.filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.a === "pk" && p.k === k)!;
const ext = async (t: T, x: any) => { await t.store.chatExt(CHAT, x); t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext); };
const tidy = (t: T) => {
  for (const c of t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method))) assertNotMatch(String(c.params.message), /—|undefined|NaN|\[object/);
};

Deno.test("банк вопросов: много, без повторов, ответ не подсказан вопросом", () => {
  assert(BANK.length >= 230, String(BANK.length));
  assertEquals(new Set(BANK.map((x) => x.q)).size, BANK.length);
  for (const x of BANK) {
    assert(x.q.length < 120 && x.a.every((a) => a && a === a.toLowerCase() && a.length < 30), x.q);
    assertNotMatch(x.q + x.a, /—| - |ё(?=.*=)/);
    assert(!new RegExp(`(?<![а-я])${x.a[0]}(?![а-я])`, "i").test(x.q.replace(/ё/g, "е")), x.q);
  }
  const s = { i: BANK.findIndex((x) => x.a[0] === "млечный путь"), o: [0, 8] };
  assertMatch(mask(s.i, s.o), /^М( ▪){6} {2,}П( ▪){3}$/);
  assertEquals(worth(s), 9);
});
Deno.test("рассказы: без тире, повторов и мата; города и часы", () => {
  for (const l of [JOKES, YARNS, VERSES]) {
    assert(l.length >= 25 && new Set(l).size === l.length, String(l.length));
    for (const s of l) { assertNotMatch(s, /—| - |\|/); assert(!SWEAR_RE.test(s), s); assert(s.length < 420, s); }
  }
  for (const [s, n] of [["владивосток", "Владивосток"], ["Казани", "Казань"], ["москве", "Москва"], ["нижнем новгороде", "Нижний Новгород"], ["Санкт-Петербурге", "Санкт-Петербург"], ["питере", "Питер"], ["уфе", "Уфа"], ["спб", "СПБ"], ["риме", "Рим"], ["ростове-на-дону", "Ростов-на-Дону"], ["омске", "Омск"], ["томске", "Томск"]]) assertEquals(cityZone(s)?.name, n, s);
  for (const s of ["покажет", "лечит", "пришло", "есть", "деньги", "спать", "кино"]) assertEquals(cityZone(s), null, s);
  const n = Date.UTC(2026, 11, 24, 20, 0);
  assertEquals([timeIn("Asia/Vladivostok", n).time, timeIn("Asia/Vladivostok", n).diff, timeIn("Asia/Kolkata", n).diff], ["06:00", 7, 2.5]);
  assert(horoscope(4, n, 1) !== horoscope(4, n) && horoscope(4, n, 1).split("\n")[2] === horoscope(4, n + DAY).split("\n")[2]);
});
Deno.test("анекдот, байка, стих, время, гороскоп на завтра", async () => {
  const t = await make();
  await say(t, A, "анекдот"); assertMatch(last(t), /^😄 /);
  await say(t, A, "анекдот"); assertMatch(last(t), /перевести дух/);
  await say(t, A, "байка"); assertMatch(last(t), /^🔥 /);
  await say(t, A, "стих"); assertMatch(last(t), /Стих от Эля/);
  await say(t, A, "время в Якутске"); assertMatch(last(t), /Якутск: \d\d:\d\d[\s\S]*\+6 ч/);
  const k = t.vk.sent().length;
  await say(t, A, "время покажет");
  assertEquals(t.vk.sent().length, k);
  await say(t, A, "гороскоп завтра лев"); assertMatch(last(t), /Лев, гороскоп на завтра/);
  await say(t, A, "гороскоп рыбы на вчера"); assertMatch(last(t), /Рыбы, гороскоп на вчера/);
  tidy(t); await t.db.close();
});

function manual(t: T) {
  const h = t.bot.chat.mara!, gates: (() => void)[] = [];
  h.wait = (ms) => new Promise((r) => gates.push(() => { t.advance(ms); r(); }));
  h.bg = (j) => { j.catch(() => {}); };
  const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 2)); };
  return { gates, settle, step: async () => { await settle(); gates.pop()!(); await settle(); } };
}
const table = async (t: T) => (await t.store.tblGet<MaraState>(CHAT, "mara"))!;
Deno.test("марафон: права, подсказки, очки, тишина, топ", async () => {
  const t = await make(), g = manual(t);
  await say(t, A, "марафон");
  assertEquals(await t.store.tblGet(CHAT, "mara"), null);
  await say(t, A, "стоп"); // без марафона это просто слово
  await say(t, ADMIN, "марафон");
  assertMatch(last(t), /Марафон начинается[\s\S]*Вопрос 1 из 40[\s\S]*▪/);
  let s = (await table(t)).state;
  const full = worth(s);
  await g.step();
  s = (await table(t)).state;
  assertEquals(s.h, 1); assert(worth(s) < full || full === 1);
  assert(t.vk.calls.some((c) => c.method === "messages.edit"));
  const pts = worth(s), q = s.i;
  await say(t, A, "не знаю");
  assertEquals((await table(t)).state.n, 1);
  await say(t, A, `${BANK[q].a[0].toUpperCase()}!`);
  assertMatch(last(t), new RegExp(`✅ .*Игрок10.*\\+${pts}[\\s\\S]*Вопрос 2`));
  await say(t, B, BANK[(await table(t)).state.i].a[0]);
  s = (await table(t)).state;
  assertEquals([s.n, Object.keys(s.s).length], [3, 2]);
  await say(t, A, "топ марафона");
  assertMatch(last(t), /Топ марафона за неделю[\s\S]*🥇/);
  for (let i = 0; i <= MARA.hints; i++) await g.step();
  assertMatch(last(t), /Никто не ответил[\s\S]*Вопрос 4/);
  for (let i = 0; i <= MARA.hints; i++) await g.step();
  assertMatch(last(t), /Итог марафона[\s\S]*Все притихли[\s\S]*🎇/);
  assertEquals((await t.store.chat(CHAT)).ext?.mr, undefined);
  assertEquals(await t.store.tblGet(CHAT, "mara"), null);
  await say(t, A, BANK[s.i].a[0]);
  tidy(t); await t.db.close();
});
Deno.test("марафон: сервер уснул, время пойдёт от сообщения; стоп; начинают все; расписание закрывает", async () => {
  const t = await make(), g = manual(t);
  await ext(t, { mra: true });
  await say(t, A, "марафон");
  await g.settle(); g.gates.length = 0;
  t.advance(50_000);
  await say(t, B, "ну и вопрос");
  await g.step();
  assertEquals((await table(t)).state.h, 1);
  await t.press(B, btn(t, "stop"), CHAT);
  assert(await table(t));
  await say(t, A, "стоп");
  assertMatch(last(t), /Марафон остановлен/);
  await say(t, A, "марафон");
  await g.settle(); g.gates.length = 0;
  t.advance(4 * 60_000);
  await t.bot.chatlife.tick();
  assertMatch(last(t), /Итог марафона/);
  tidy(t); await t.db.close();
});

Deno.test("свадьбы: на день, свести, развести, запреты", async () => {
  const t = await make();
  await say(t, A, "свадьба на день", B);
  assertMatch(last(t), /Шуточная свадьба[\s\S]*понарошку/);
  await say(t, C, "свадьба на день", A);
  assertMatch(last(t), /уже женат понарошку/);
  await say(t, A, "браки");
  assertMatch(last(t), /пока нет пар[\s\S]*\[id10\|Игрок10\] и \[id11\|Игрок11\]/);
  await say(t, A, "свести [id12|C] [id13|D]");
  assertEquals((await t.store.marriages(CHAT)).length, 0);
  await say(t, D, "не трогать меня");
  await say(t, ADMIN, "свести [id12|C] [id13|D]");
  assertMatch(last(t), /просил его не трогать/);
  await say(t, D, "можно трогать меня");
  await say(t, ADMIN, "свести [id12|C] [id13|D]");
  assertMatch(last(t), /теперь в браке[\s\S]*развод/);
  await say(t, ADMIN, "развести", C);
  assertMatch(last(t), /Развести: /);
  const off = btn(t, "off");
  await t.press(A, off, CHAT);
  assertEquals((await t.store.marriages(CHAT)).length, 1);
  await t.press(ADMIN, off, CHAT);
  assertEquals((await t.store.marriages(CHAT)).length, 0);
  t.advance(DAY + 1000);
  await say(t, A, "браки");
  assertNotMatch(last(t), /понарошку/i);
  await say(t, A, "не трогать меня", B);
  await say(t, B, "кто меня закрыл");
  assertMatch(last(t), /• \[id10\|Игрок10\]/);
  await say(t, C, "кто меня закрыл");
  assertMatch(last(t), /никто ничего не запрещал/);
  tidy(t); await t.db.close();
});
Deno.test("срок брака: напоминание, конец, возврат с очагом, продление", async () => {
  const noon = Math.floor(Date.now() / DAY) * DAY + 9 * 3_600_000, t = await make(noon);
  const pr = await t.store.propose(CHAT, A, B); await t.bot.chat.answerProposal(B, pr.id, true);
  await say(t, A, "продлить брак");
  assertMatch(last(t), /браки навсегда/);
  const x = async () => ({ peer: CHAT, u: ADMIN, c: await t.store.chat(CHAT), chat: t.bot.chat, store: t.store, say: () => Promise.resolve() }) as any;
  await OPTS.term.set(await x(), "30");
  assert((await t.store.marriages(CHAT))[0].until);
  await t.db.exec("update eltar.marriages set fx = 7, since = now() - interval '100 days', until = now() + interval '1 day'");
  await say(t, A, "продлить брак");
  assertMatch(last(t), /стоит 50 🎇/);
  await t.bot.chat.wed!.tick();
  assertMatch(last(t), /через три дня/);
  await t.bot.chat.wed!.tick();
  assertEquals((await t.store.marriages(CHAT)).length, 1);
  t.advance(4 * DAY);
  await t.bot.chat.wed!.tick();
  assertMatch(last(t), /Срок брака вышел/);
  assertEquals((await t.store.marriages(CHAT)).length, 0);
  await t.db.exec("update eltar.marriage_past set at = now()");
  await t.store.sparkAdd(CHAT, B, 130);
  await say(t, B, "продлить брак");
  assertMatch(last(t), /снова вместе/);
  const r = (await t.db.query<{ fx: number; d: number }>("select fx, extract(day from now() - since)::int d from eltar.marriages")).rows[0];
  assertEquals([r.fx, r.d], [7, 100]);
  await say(t, B, "продлить брак");
  assertMatch(last(t), /брак продлён/);
  await OPTS.term.set(await x(), "0");
  assertEquals((await t.store.marriages(CHAT))[0].until, null);
  tidy(t); await t.db.close();
});
Deno.test("уровень беседы, витрина, шутки 18+", async () => {
  assertEquals([chatLevel(0), chatLevel(100), chatLevel(399)], [{ lvl: 1, left: 100 }, { lvl: 2, left: 300 }, { lvl: 2, left: 1 }]);
  const t = await make();
  await say(t, A, "уровень беседы");
  assertMatch(last(t), /Уровень беседы: 1[\s\S]*До следующего/);
  await t.db.exec(`insert into eltar.chats (peer_id, bot_admin) values (2000000007, true), (2000000008, true);
    insert into eltar.chat_activity (peer_id, user_id, day, msgs) values (2000000007, 1, current_date, 5000), (2000000008, 1, current_date, 1);
    insert into eltar.chat_offers (kind, word, body, peer_id, by_id, state) values ('show', '2000000007', '{"title":"А"}', 2000000007, 1, 'ok'), ('show', '2000000008', '{"title":"Б"}', 2000000008, 1, 'ok')`);
  let big = 0;
  for (let i = 0; i < 200; i++) if ((await t.store.showPick(CHAT, 0))!.peer === 2000000007) big++;
  assert(big > 130 && big < 200, String(big));
  await say(t, A, "увеличить грудь"); assertMatch(last(t), /Теперь \d размер/);
  await say(t, A, "увеличить грудь"); assertMatch(last(t), /Зелье ещё действует/);
  await say(t, B, "топ груди"); assertMatch(last(t), /🥇 \[id10\|Игрок10\]/);
  await say(t, A, "сбросить грудь"); await say(t, B, "топ груди"); assertMatch(last(t), /Пока пусто/);
  await say(t, A, "обрезание"); assertMatch(last(t), /нечего/);
  await say(t, A, "улучшить член"); await say(t, A, "обрезание"); assertMatch(last(t), /стало 0/);
  await ext(t, { rp18: false });
  await say(t, A, "топ груди"); assertMatch(last(t), /выключены/);
  tidy(t); await t.db.close();
});
