// Карточка «кто я» и её кнопки, анкета, награды, закладки, роли, прощание.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { parseAward } from "../supabase/functions/eltar/person.ts";

const CHAT = 2_000_000_061, ADMIN = 501, A = 601, B = 602, C = 603;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}) => t.msg(from, text, { peer_id: CHAT, conversation_message_id: 100 + Math.floor(Math.random() * 1e6), ...extra });
const re = (id: number, text = "ку") => ({ reply_message: { from_id: id, conversation_message_id: 7, text } });
const last = (t: T) => t.vk.last().message as string;
const out = (t: T) => t.vk.last().message as string;
const make = async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  return t;
};

Deno.test("карточка: кнопки жмёт только вызвавший, показывают они хозяина карточки", async () => {
  const t = await make();
  await say(t, A, "Эль, о себе Первая строка\nВторая строка");
  await say(t, B, "Эль, о себе Чужой текст");
  await say(t, A, "Эль, профиль");
  const card = last(t), kb = kbPayloads(t.vk.last());
  assertMatch(card, /📇 \[id601\|Игрок601\]\n[\s\S]*Участник[\s\S]*О себе\nПервая строка\nВторая строка[\s\S]*Сегодня: 2\nНеделя: 2\nМесяц: 2\nВсего: 2[\s\S]*📅 С /);
  assert(!/Репутация|Последнее сообщение/.test(card));
  assertEquals(kb.map((x) => x.a), ["anV", "awV", "crm", "bkV", "gfR", "gfS"]);
  assert(kb.every((x) => Number(x.w) === A));
  assertMatch(card, /👆 Кнопки для: \[id601\|Игрок601\]$/);
  await t.press(B, kb[0], CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не ваша кнопка/);
  await say(t, B, "Эль, профиль", re(A)); // ту же карточку вызывает другой
  const kb2 = kbPayloads(t.vk.last());
  assert(kb2.every((x) => Number(x.w) === A && x.o === B));
  await t.press(B, kb2[0], CHAT);
  assertMatch(out(t), /О себе\nПервая строка\nВторая строка/);
  assert(!kbPayloads(t.vk.last()).some((x) => x.a === "anq"), "чужую анкету не меняем");
  const back = kbPayloads(t.vk.last()).find((x) => x.a === "isM")!;
  await t.press(B, back, CHAT);
  assertMatch(out(t), /📇 \[id601\|Игрок601\]\n[\s\S]*Последнее сообщение/);
  for (const [i, x] of [[1, /У \[id601[^\n]* пока нет наград/], [2, /\[id601[^\n]* пока не в кружке/], [3, /Закладки \[id601/], [4, /Отношения \[id601/], [5, /\[id601/]] as [number, RegExp][]) {
    await t.press(B, kb2[i], CHAT);
    assertMatch(out(t), x);
  }
  await t.press(A, kb[0], CHAT);
  assert(kbPayloads(t.vk.last()).some((x) => x.a === "anq"));
  // длинная анкета видна в профиле целиком; снять может модерация
  await say(t, A, `Эль, о себе ${"слово ".repeat(150)}`);
  await say(t, A, "Эль, профиль");
  assertMatch(last(t), /слово[\s\S]*💬 Активность/);
  await say(t, B, "Эль, удалить описание", re(A));
  assertMatch(last(t), /ранг|админ|доступ/i);
  await say(t, ADMIN, "Эль, удалить описание", re(A));
  assertMatch(last(t), /убрана/);
  assertEquals((await t.store.chatMember(CHAT, A)).about ?? null, null);
  await t.db.close();
});

Deno.test("награды: своё название, степень, срок, причина, пределы", async () => {
  assertEquals(parseAward("Душа компании"), { d: 1, n: "Душа компании", why: "" });
  assertEquals(parseAward("5 Душа компании 30д\nза песни"), { d: 5, n: "Душа компании", days: 30, why: "за песни" });
  assertEquals(parseAward("2 место"), { d: 1, n: "2 место", why: "" });
  assertEquals(parseAward("9 жизней").n, "9 жизней");
  const t = await make();
  await say(t, ADMIN, "Эль, наградить 5 Душа компании 30д\nза песни у костра", re(A));
  assertMatch(last(t), /получает награду «Душа компании»![\s\S]*Степень: 5 из 8[\s\S]*песни у костра[\s\S]*30 дней/);
  await say(t, ADMIN, "Эль, наградить Старожил", re(A));
  await say(t, A, "Эль, награды");
  assertMatch(last(t), /1\. 🏅 Душа компании\n +степень 5, .*вручает[\s\S]*до [\s\S]*2\. 🎗 Старожил/);
  t.advance(31 * 86_400_000);
  await say(t, A, "Эль, мои награды");
  assertMatch(last(t), /1\. 🎗 Старожил/);
  assert(!/Душа/.test(last(t)));
  await say(t, ADMIN, "Эль, снять награду 1", re(A));
  assertEquals((await t.store.chatMember(CHAT, A)).awards, []);
  await say(t, B, "Эль, наградить Я сам", re(A));
  assertMatch(last(t), /доступ|ранг|администратор/i);
  // ведущий: до четвёртой степени
  await say(t, ADMIN, "Эль, роль ведущий", re(B));
  assertMatch(last(t), /новая роль «Ведущий»/);
  await say(t, B, "Эль, наградить 5 Много", re(A));
  assertMatch(last(t), /до 4 степени/);
  await say(t, B, "Эль, наградить 4 Как раз", re(A));
  assertMatch(last(t), /Степень: 4/);
  await say(t, ADMIN, "Эль, снять все награды", re(A));
  assertEquals((await t.store.chatMember(CHAT, A)).awards, []);
  await t.db.close();
});

Deno.test("закладки: сохранить ответом, свои и общие, удаляет автор или модерация", async () => {
  const t = await make();
  await say(t, A, "Эль, +закладка Правила похода", re(B, "Берём еду\nи факелы"));
  assertMatch(last(t), /Закладка 1: «Правила похода»/);
  await say(t, B, "Эль, +закладка Песня\nтекст песни");
  await say(t, C, "Эль, закладка 1");
  assertMatch(last(t), /Правила похода\n\nБерём еду\nи факелы/);
  await say(t, C, "Эль, закладки");
  assertMatch(last(t), /Закладки беседы[\s\S]*2\. Песня[\s\S]*1\. Правила похода/);
  await say(t, A, "Эль, мои закладки");
  assert(/Правила похода/.test(last(t)) && !/Песня/.test(last(t)));
  await say(t, A, "Эль, удалить закладку 2");
  assertMatch(last(t), /автор закладки или модератор/);
  await say(t, A, "Эль, -закладка 1");
  assertMatch(last(t), /удалена/);
  await say(t, ADMIN, "Эль, удалить закладку 2");
  assertMatch(last(t), /удалена/);
  await say(t, A, "Эль, +закладка Пусто");
  assertMatch(last(t), /Что сохранить/);
  for (let i = 0; i < 12; i++) await t.store.markAdd(CHAT, C, `З${i}`, "т", "");
  await t.press(B, { a: "bkV", w: 0 }, CHAT);
  const p = kbPayloads(t.vk.last()).find((x) => x.f === 8)!;
  await t.press(B, p, CHAT);
  assertMatch(out(t), /З0/);
  await t.db.close();
});

Deno.test("роли: редактор правит тексты, но не наказывает; мои команды, состав, пульт", async () => {
  const t = await make();
  await say(t, B, "Эль, правила Моё");
  assertMatch(last(t), /ранг|админ|доступ/i);
  await say(t, A, "Эль, роль редактор", re(B));
  assertMatch(last(t), /ранг|админ|доступ/i);
  await say(t, ADMIN, "Эль, роль редактор", re(B));
  await say(t, ADMIN, "Эль, роль казначей", re(B));
  await say(t, B, "Эль, правила Первое\nВторое");
  assertEquals((await t.store.chat(CHAT)).rules, "Первое\nВторое");
  await say(t, B, "Эль, мут 5м", re(A));
  assert(!(await t.store.chatMember(CHAT, A)).muted_until);
  await say(t, B, "Эль, мои команды");
  assertMatch(last(t), /Редактор[\s\S]*Казначей[\s\S]*• правила, приветствие, прощание/);
  await say(t, A, "Эль, мои команды");
  assert(!/• правила/.test(last(t)));
  await say(t, A, "Эль, состав");
  assertMatch(last(t), /Редактор: [^\n]*\n +\[id602[\s\S]*Казначей: [^\n]*\n +\[id602/);
  await say(t, B, "Эль, профиль");
  assertMatch(last(t), /✏ Редактор, 💰 Казначей/);
  // права роли админ меняет в личке
  t.vk.wrote.set(ADMIN, 1);
  await t.press(ADMIN, { a: "ck", k: "rl", c: CHAT });
  assertMatch(last(t), /Роли беседы/);
  await t.press(ADMIN, { a: "ck", k: "rk:ed:text", c: CHAT });
  assertMatch(last(t), /больше не может: правила/);
  await say(t, B, "Эль, правила Ещё");
  assertEquals((await t.store.chat(CHAT)).rules, "Первое\nВторое");
  await say(t, ADMIN, "Эль, снять роль", re(B));
  assertEquals((await t.store.chatMember(CHAT, B)).ext?.rl ?? null, null);
  await say(t, ADMIN, "Эль, роль король", re(B));
  assertMatch(last(t), /редактор, ведущий, казначей/);
  await t.db.close();
});

Deno.test("выход: прощаемся и исключаем; свой текст, выкл, тихий режим, кик админа", async () => {
  const t = await make();
  const leave = (id: number, by = id) => t.msg(by, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: id } });
  const kicks = () => t.vk.calls.filter((c: { method: string }) => c.method === "messages.removeChatUser").length;
  // новая беседа: вышедших не исключаем, пока админ сам не включит
  await say(t, A, "привет");
  await leave(A);
  assertMatch(last(t), /покидает беседу/);
  assertEquals([kicks(), /только по приглашению/.test(last(t))], [0, false]);
  await say(t, ADMIN, "Эль, автокик вкл");
  await say(t, A, "привет");
  await say(t, B, "привет");
  await t.db.query("update eltar.chat_members set first_seen = first_seen - interval '12 days' where user_id = $1", [A]);
  const day = Math.floor((Date.now() - Date.parse((await t.store.chatMember(CHAT, A)).first_seen!)) / 86_400_000);
  await leave(A);
  assertMatch(last(t), new RegExp(`\\[id601[^\\n]* покидает беседу\\.\\nВместе с нами: ${day > 0 ? `${day} д` : "меньше дня"}[\\s\\S]*только по приглашению`));
  assertEquals(kicks(), 1);
  await say(t, ADMIN, "Эль, прощание Пока, {имя}!\nВместе: {дней}");
  await leave(B);
  assertMatch(last(t), /Пока, \[id602[^\n]*!\nВместе: /);
  let n = t.vk.calls.length;
  const sent = () => t.vk.calls.slice(n).some((c: { method: string }) => c.method === "messages.send");
  await leave(C, ADMIN);
  assert(!sent(), "исключил админ");
  await say(t, ADMIN, "Эль, прощание выкл");
  n = t.vk.calls.length;
  await leave(B);
  assert(!sent() && kicks() === 3, "молча исключили");
  await say(t, ADMIN, "Эль, прощание вкл");
  await say(t, ADMIN, "Эль, тихий режим вкл");
  n = t.vk.calls.length;
  await leave(B);
  assert(!sent() && kicks() === 3, "тихий режим: не вмешиваемся");
  await t.db.close();
});
