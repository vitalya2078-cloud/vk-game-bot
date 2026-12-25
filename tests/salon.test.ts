// Беседа: игры для всех, Санта, розыгрыш, сбор, цитаты, звания, серия, поздравления, вопрос дня.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { FILMS, KNOW } from "../supabase/functions/eltar/know.ts";
import { filmOk, meetTime, quizOrder } from "../supabase/functions/eltar/salon.ts";
import { ASSOC, BATTLE, DARE, DAYQ, NEVER, STORY, TRUTH } from "../supabase/functions/eltar/salontext.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 971, B = 972, C = 973, D = 974, CHAT = 2_000_000_071, HOUR = 3_600_000, DAY = 24 * HOUR;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const last = (t: T) => said(t).at(-1)!;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const kit = (t: T) => {
  const ok = () => {
    const k = last(t).keyboard, r = (typeof k === "string" ? JSON.parse(k) : k)?.buttons ?? [];
    assert(r.length <= 6 && r.flat().length <= 10 && r.every((x: any) => rowFits(x)), JSON.stringify(r));
    assert(!/undefined|NaN|\[object|[–—]/.test(last(t).message), last(t).message);
    return last(t).message as string;
  };
  const st = async (kind = "party") => (await t.store.tblGet<any>(CHAT, kind))!;
  return {
    st, say: async (u: number, x: string, extra = {}) => { t.advance(3000); await t.msg(u, x, { peer_id: CHAT, ...extra }); return ok(); },
    go: async (u: number, x: string, k?: number, kind = "party") => { t.advance(3000); await t.press(u, { a: "pt", x, i: (await st(kind))?.id ?? 0, ...(k === undefined ? {} : { k }) }, CHAT, 70); return ok(); },
  };
};

Deno.test("тексты и разбор времени", () => {
  for (const l of [TRUTH, DARE, NEVER, DAYQ, STORY, ASSOC]) { assertEquals(new Set(l).size, l.length); assert(l.every((x) => x.length > 2)); }
  assert(BATTLE.length >= 30 && BATTLE.every((x) => x.length === 2 && rowFits([{ action: { label: x[0] } } as any])));
  assert(filmOk(FILMS.findIndex((f) => f.a[0] === "человек паук"), "Человек-Паук!") && !filmOk(0, "матрица"));
  const now = Date.UTC(2026, 11, 23, 15); // 18:00 мск
  assertEquals(meetTime("19:30 кино", now), { at: Date.UTC(2026, 11, 23, 16, 30), t: "кино" });
  assertEquals(meetTime("10:00 бег", now)!.at, Date.UTC(2026, 11, 24, 7));
  assertEquals(meetTime("завтра в 12:00 шашлыки", now)!.at, Date.UTC(2026, 11, 24, 9));
  assertEquals(meetTime("05.01 12:00 каток", now)!.at, Date.UTC(2027, 0, 5, 9));
  assertEquals([meetTime("25:00 нет", now), meetTime("кино", now)], [null, null]);
});

Deno.test("правда, никогда не, батл, фильм", async () => {
  const t = await makeBot({ start: Date.now() }), { say, go, st } = kit(t);
  assertMatch(await say(A, "Эль, ещё игры"), /Правда или действие[\s\S]*Санта/);
  assertMatch(await say(A, "Эль, для беседы"), /Звания/);
  await say(A, "Эль, правда или действие");
  assertMatch(await go(B, "tdT"), new RegExp(`Правда для \\[id${B}`));
  assertMatch(await go(B, "tdD"), /Действие для/);
  await say(A, "Эль, я никогда не");
  const q = NEVER[(await st()).state.i];
  assert(last(t).message.includes(q));
  await go(B, "nq");
  assertEquals(snack(t), "Сначала ответьте сами");
  await go(A, "v", 0);
  await go(B, "v", 1);
  assertMatch(await go(B, "nq"), /🙋 Было: Игрок971/);
  assert((await st()).state.i !== NEVER.indexOf(q));
  await say(A, "Эль, батл");
  assertMatch(last(t).message, /Я никогда не/, "сначала закончим эту");
  await go(D, "end");
  assertMatch(snack(t), /кто играл/);
  await go(A, "end");
  assertEquals(await st(), null);
  await say(A, "Эль, батл");
  await go(A, "v", 0); await go(B, "v", 0); await go(C, "v", 1);
  assertMatch(await go(A, "nq"), /🏆 .+: 2 против 1/);
  await go(A, "end");
  await say(A, "Эль, фильм");
  const f = FILMS[(await st()).state.i], n = said(t).length;
  assert(!last(t).message.toLowerCase().includes(f.a[0]));
  await say(B, "что-то знакомое").catch(() => 0);
  assertEquals(said(t).length, n);
  assertMatch(await say(B, f.a[0].toUpperCase()), /угадывает/);
  await go(B, "hint");
  assertMatch(last(t).message, /начинается на/);
  assertMatch(await go(A, "nq"), /Это был «/);
  assertMatch(await go(A, "end"), /🥇 Игрок972: 1/);
  assert(!(await t.bot.chat.extra.ext(CHAT)).pg);
  await t.db.close();
});

Deno.test("сказка, ассоциации, квиз команд", async () => {
  const t = await makeBot({ start: Date.now() }), { say, go, st } = kit(t);
  await say(A, "Эль, сказка");
  assertMatch(await say(A, ".. и тут вошёл кот"), /вошёл кот\./);
  const n = said(t).length;
  await t.msg(A, ".. и ещё один кот", { peer_id: CHAT });
  await t.msg(B, "просто болтаю", { peer_id: CHAT });
  await t.msg(B, "... https://vk.com/spam зайди", { peer_id: CHAT });
  assertEquals(said(t).length, n);
  await say(B, "… а за ним пёс!");
  assertMatch(await go(B, "end"), /дописана[\s\S]*вошёл кот\. а за ним пёс![\s\S]*Авторы: /);
  await say(A, "Эль, ассоциации");
  await say(A, "берег");
  assertMatch(await say(B, "сапог"), /берег → сапог/);
  await go(B, "no");
  assertMatch(snack(t), /Своё слово/);
  await go(A, "no");
  assertMatch(await go(C, "no"), /«сапог» не засчитано/);
  assertEquals((await st()).state.s[B], 0);
  await go(A, "end");
  await say(A, "Эль, квиз");
  await go(A, "v", 0);
  await go(A, "go");
  assertMatch(snack(t), /Нужны обе/);
  await go(B, "v", 1);
  await go(A, "go");
  assertMatch(last(t).message, /вопрос 1 из 7/);
  await go(C, "q", 0);
  assertMatch(snack(t), /не в команде/);
  assertMatch(await go(A, "q", 0), /Красные отвечают верно[\s\S]*1 : 0/);
  await go(A, "q", 1);
  await go(A, "q", 0);
  assertMatch(snack(t), /попытка уже была/);
  assertMatch(await go(B, "q", 2), /Никто не угадал/);
  await go(B, "nq");
  assertMatch(snack(t), /полминуты/);
  t.advance(40_000);
  await go(B, "nq");
  for (let i = 0; i < 4; i++) await go(B, "q", 0);
  assertMatch(last(t).message, /Квиз окончен[\s\S]*1 : 4[\s\S]*Синие/);
  assertEquals(quizOrder(3, 9).sort().join(), "0,1,2,3");
  assert(KNOW.length > 90);
  await t.db.close();
});

Deno.test("Санта, розыгрыш, сбор", async () => {
  const t = await makeBot({ start: Date.now() }), { say, go, st } = kit(t);
  await say(A, "Эль, санта");
  await go(A, "sj", undefined, "santa"); await go(B, "sj", undefined, "santa");
  await go(A, "sd", undefined, "santa");
  assertMatch(snack(t), /хотя бы 3/);
  await go(C, "sj", undefined, "santa");
  await go(B, "sd", undefined, "santa");
  assertMatch(snack(t), /кто начал/);
  await go(A, "sd", undefined, "santa");
  assert(said(t).some((x) => /жребий брошен/.test(x.message)));
  const to = (await st("santa")).state.to;
  assert([A, B, C].every((u) => to[u] !== u) && new Set(Object.values(to)).size === 3);
  await go(B, "sw", undefined, "santa");
  assertEquals(snack(t), `Ваш тайный друг: Игрок${to[B]}`);
  assert(!said(t).some((x) => /→/.test(x.message)));
  await go(B, "sg", undefined, "santa");
  assertMatch(last(t).message, /Подарено: 1 из 3/);
  assertMatch(await go(A, "sx", undefined, "santa"), /Маски сняты/);
  // сбор: напоминание за полчаса один раз
  const at = new Date(t.now() + 2 * HOUR + 3 * HOUR), hm = `${String(at.getUTCHours()).padStart(2, "0")}:${String(at.getUTCMinutes()).padStart(2, "0")}`;
  assertMatch(await say(A, `Эль, сбор ${hm} идём в кино`), /Сбор: идём в кино/);
  await go(B, "mv", 0, "meet"); await go(C, "mv", 2, "meet");
  assertMatch(last(t).message, /Не смогут: Игрок973/);
  await go(B, "mx", undefined, "meet");
  assertMatch(snack(t), /кто собирал/);
  t.advance(95 * 60_000);
  await t.bot.tick(); await t.bot.tick();
  assertEquals(said(t).filter((x) => /Скоро сбор/.test(x.message)).length, 1);
  t.advance(HOUR);
  await t.bot.tick();
  assertEquals(await st("meet"), null);
  await t.db.close();
});

Deno.test("цитаты, звания, серия, дни рождения, вопрос дня", async () => {
  const t = await makeBot({ start: Date.now() }), { say, go } = kit(t);
  assertMatch(await say(B, "цитата", { reply_message: { from_id: A, text: "Я не опоздал, это вы рано" } }), /Записано/);
  assertMatch(await say(B, "цитата", { reply_message: { from_id: A, text: "Я не опоздал, это вы рано" } }), /уже записана/);
  assertMatch(await say(A, "цитата", { reply_message: { from_id: A, text: "Себя любимого" } }), /Себя не цитируют/);
  assertMatch(await say(C, "Эль, цитаты"), /Я не опоздал[\s\S]*Всего записано: 1/);
  const id = Number((await t.db.query<any>("select id from eltar.chat_quotes")).rows[0].id);
  await t.press(C, { a: "pt", x: "qx", i: id }, CHAT, 70);
  assertMatch(snack(t), /Убрать может/);
  assertMatch(await say(C, "Эль, звания"), /Голос недели[\s\S]*Мастер слова: Игрок971/);
  assertMatch(await say(C, "Эль, серия"), /Дней подряд: 1[\s\S]*засчитан/);
  await t.press(A, { a: "pt", x: "qx", i: id }, CHAT, 70);
  assertMatch(last(t).message, /убрана/);
  // серия через дни: дыра рвёт
  await t.db.exec(`insert into eltar.chat_activity (peer_id, user_id, day, msgs) select ${CHAT}, u, ((now() at time zone 'UTC') + interval '3 hours')::date - d, 1 from unnest(array[${A}, ${B}]) u, unnest(array[1,2,4,5,6,7]) d`);
  assertMatch(await say(C, "Эль, серия"), /Дней подряд: 3\nРекорд: 4/);
  // день рождения
  const d = new Date(t.now() + 3 * HOUR), dm = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  await say(B, `Эль, мой др ${dm}`);
  t.advance(((11 - d.getUTCHours() + 24) % 24) * HOUR);
  const same = new Date(t.now() + 3 * HOUR).getUTCDate() === d.getUTCDate();
  await t.bot.tick(); await t.bot.tick();
  assertEquals(said(t).filter((x) => /Сегодня день рождения/.test(x.message)).length, same ? 1 : 0);
  assertMatch(await say(C, "Эль, вопрос дня"), /💬 Вопрос дня/);
  await t.store.chatExt(CHAT, { qd: true });
  const h = new Date(t.now() + 3 * HOUR).getUTCHours(), n = () => said(t).filter((x) => /💬 Вопрос дня/.test(x.message)).length, was = n();
  t.advance(((13 - h + 24) % 24) * HOUR);
  await t.bot.tick(); await t.bot.tick();
  assertEquals(n(), was + 1);
  assertNotMatch(await say(C, "Эль, вопрос дня вкл"), /Каждый день/, "настройка только для админов");
  void go; void DAY;
  await t.db.close();
});

Deno.test("розыгрыш честный, поздравления выключаются, звания идут в итоги недели", async () => {
  const t = await makeBot({ start: Date.now() }), { say, go, st } = kit(t);
  t.vk.chatAdmins = [A];
  assertMatch(await say(B, "Эль, розыгрыш 2ч Конфеты"), /администраторов|ранг/);
  assertMatch(await say(A, "Эль, розыгрыш Конфеты"), /срок и приз/);
  await say(B, "привет").catch(() => 0);
  assertMatch(await say(A, "Эль, розыгрыш 2ч Набор конфет"), /Приз: Набор конфет/);
  await go(B, "rj", undefined, "raf");
  assertMatch(snack(t), /больше суток/);
  await t.db.exec("update eltar.chat_members set first_seen = now() - interval '3 days'");
  assertMatch(await go(B, "rj", undefined, "raf"), /Участвуют: 1/);
  await go(B, "rj", undefined, "raf");
  assertMatch(snack(t), /уже участвуете/);
  await go(B, "rx", undefined, "raf");
  assertMatch(snack(t), /админ/);
  t.advance(121 * 60_000);
  await t.bot.tick(); await t.bot.tick();
  assertEquals(said(t).filter((x) => new RegExp(`Победа: \\[id${B}`).test(x.message)).length, 1);
  assertEquals(await st("raf"), null);
  assertMatch(await say(A, "Эль, поздравления выкл"), /выключены/);
  const d = new Date(t.now() + 3 * HOUR), md = `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  await t.store.memberExt(CHAT, B, { bd: md });
  assertEquals(await t.store.birthdaysDue(md, 10), []);
  assertMatch(await say(A, "Эль, поздравления вкл"), /Буду поздравлять/);
  assertEquals(await t.store.birthdaysDue(md, 10), [{ peer: CHAT, ids: [B] }]);
  // понедельник: звания прошлой недели приходят вместе с летописью
  const wd = (d.getUTCDay() + 6) % 7, mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7 - wd, 8);
  const day = (n: number) => new Date(mon - n * DAY).toISOString().slice(0, 10);
  for (const n of [1, 2, 3]) await t.db.exec(`insert into eltar.chat_activity (peer_id, user_id, day, msgs, night) values (${CHAT}, ${C}, '${day(n)}', 20, 6) on conflict (peer_id, day, user_id) do nothing`);
  t.advance(mon - t.now());
  await t.bot.tick();
  assert(said(t).some((x) => /Звания недели[\s\S]*Голос недели: Игрок973[\s\S]*Сова: Игрок973/.test(x.message)));
  await t.db.close();
});
