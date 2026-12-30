// Свои роли беседы и полный список настроек после «Готово».
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { OPTS } from "../supabase/functions/eltar/options.ts";
import { parseRole } from "../supabase/functions/eltar/person.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async () => {
  const t = await makeBot({ owner: 900, start: Date.now() });
  t.vk.chatAdmins = [ADMIN];
  t.vk.wrote.set(ADMIN, 1);
  for (const u of [ADMIN, A, B]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.msg(ADMIN, "Эль, настройки", { peer_id: CHAT });
  return t;
};
const say = (t: T, u: number, text: string, re?: number) => (t.advance(3000), t.msg(u, text, { peer_id: CHAT, ...(re ? { reply_message: { from_id: re, text: "x" } } : {}) }));
const ck = (t: T, k: string) => (t.advance(3000), t.press(ADMIN, { a: "ck", k, c: CHAT }));
const dm = (t: T, s: string) => (t.advance(3000), t.msg(ADMIN, s));
const at = (t: T, peer: number) => t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method) && Number(c.params.peer_id ?? c.params.peer_ids) === peer && c.params.message).map((c) => c.params);
const last = (t: T, peer = CHAT) => String(at(t, peer).at(-1)?.message ?? "");
const keys = (t: T) => kbPayloads(at(t, ADMIN).at(-1)!).map((p) => String(p.k));
const fits = (t: T) => {
  const kb = at(t, ADMIN).at(-1)!.keyboard, rows = (typeof kb === "string" ? JSON.parse(kb) : kb).buttons;
  assert(rows.length <= 5, `рядов ${rows.length}`);
  for (const r of rows) assert(rowFits(r), JSON.stringify(r.map((b: any) => b.action.label)));
};

Deno.test("название роли: значок, длина, грубые слова", () => {
  assertEquals(parseRole("🎧 диджей вечера"), { b: "🎧", n: "Диджей вечера" });
  assertEquals(parseRole("Хранитель"), { b: "🎭", n: "Хранитель" });
  assertEquals(parseRole("🧙‍♂️ [id1|Маг]").b, "🧙‍♂️");
  for (const s of ["", "🎧", "я", "очень длинное название для роли"]) { let e = ""; try { parseRole(s); } catch (x) { e = String(x); } assertMatch(e, /от 2 до 20/); }
});

Deno.test("своя роль: создать, дать права, выдать, назвать, удалить", async () => {
  const t = await make();
  await ck(t, "rl"); fits(t);
  await ck(t, "in:role");
  await dm(t, "🎧 Диджей вечера");
  assertMatch(last(t, ADMIN), /Роль 🎧 Диджей вечера создана/);
  const id = Object.keys((await t.store.chat(CHAT)).ext!.ro!)[0];
  await say(t, B, "Эль, правила Моё");
  await ck(t, `rk:${id}:text`);
  assertMatch(last(t, ADMIN), /Диджей вечера теперь может: правила/);
  await say(t, A, "Эль, роль диджей вечера", B);
  assertEquals((await t.store.chatMember(CHAT, B)).ext?.rl ?? null, null); // обычный участник не выдаёт
  await say(t, ADMIN, "Эль, роль диджей вечера", B);
  assertMatch(last(t), /новая роль «Диджей вечера»[\s\S]*• правила/);
  await say(t, B, "Эль, правила Танцуем");
  assertEquals((await t.store.chat(CHAT)).rules, "Танцуем");
  await say(t, B, "Эль, кто я"); assertMatch(last(t), /🎧 Диджей вечера/);
  await say(t, A, "Эль, состав"); assertMatch(last(t), /🎧 Диджей вечера\n +\[id11/);
  await say(t, A, "Эль, роли"); assertMatch(last(t), /🎧 Диджей вечера/);
  await say(t, B, "Эль, мои команды"); assertMatch(last(t), /🎧 Диджей вечера/);
  // занятое имя и новое имя
  await ck(t, "in:role"); await dm(t, "редактор");
  assertMatch(last(t, ADMIN), /уже есть/);
  await ck(t, `re:${id}`); fits(t);
  await ck(t, `in:role:${id}`); await dm(t, "🎸 Рокер");
  await say(t, B, "Эль, кто я"); assertMatch(last(t), /🎸 Рокер/);
  await ck(t, "in:role:ed"); await dm(t, "🖋 Писарь");
  await say(t, ADMIN, "Эль, роль писарь", A); assertMatch(last(t), /новая роль «Писарь»/);
  await say(t, ADMIN, "Эль, снять роль редактор", A); assertMatch(last(t), /снята роль «Писарь»/);
  await ck(t, "rd:ed");
  assertEquals((await t.store.chat(CHAT)).ext!.ro!.ed, undefined);
  // удаление забирает права у всех
  await ck(t, `rd:${id}`); assertMatch(last(t, ADMIN), /Удалить роль «Рокер»\?/);
  await ck(t, `rd:${id}!`); assertMatch(last(t, ADMIN), /удалена/);
  await say(t, B, "Эль, правила Снова я");
  assertEquals((await t.store.chat(CHAT)).rules, "Танцуем");
  // предел и клавиатура при десяти ролях
  for (let i = 0; i < 10; i++) { await ck(t, "in:role"); await dm(t, `Роль ${"абвгдежзик"[i]}`); }
  assertEquals(Object.keys((await t.store.chat(CHAT)).ext!.ro!).length, 10);
  await ck(t, "rl"); fits(t);
  assert(!keys(t).includes("in:role"));
  await ck(t, "in:role"); await dm(t, "Лишняя"); assertMatch(last(t, ADMIN), /до 10/);
  // разговор и «Сцена» с ролями не путаются
  const n = at(t, CHAT).length;
  await say(t, A, "роль личности в истории", B);
  assertEquals(at(t, CHAT).length, n);
  await say(t, A, "сцена = Маяк"); await say(t, B, "роль кузнец");
  assertMatch(last(t), /\[id11\|Игрок11\], кузнец/);
  for (const p of [...at(t, CHAT), ...at(t, ADMIN)]) assertNotMatch(String(p.message), /—|undefined|NaN|\[object/);
  await t.db.close();
});

Deno.test("после «Готово»: перемены и полный список, пороги скрыты, прошлый список убран", async () => {
  const t = await make();
  await ck(t, "v:flood:4"); await ck(t, "v:raid:5"); await ck(t, "main");
  const a = last(t);
  assertMatch(a, /^⚙ Настройки беседы обновлены[\s\S]*━[\s\S]*🛡 Защита[\s\S]*⚖ Наказания[\s\S]*👋 Вход[\s\S]*💞 РП-действия[\s\S]*▫ [\s\S]*📝 Тексты и доступ/);
  assertMatch(a, /включено/);
  assertNotMatch(a, /от [45] (?:сообщений|входов)|undefined|—| - /);
  assert(a.length < 3500, String(a.length));
  t.vk.calls.length = 0;
  await say(t, ADMIN, "Эль, настройки"); await ck(t, "o:mat"); await ck(t, "main");
  assertMatch(last(t), /Мат: удаляю/);
  assert(t.vk.calls.some((c) => c.method === "messages.delete" && c.params.peer_id === CHAT), "прошлый список убран");
  const n = at(t, CHAT).length;
  await say(t, ADMIN, "Эль, настройки"); const n1 = at(t, CHAT).length; await ck(t, "main");
  assertEquals(at(t, CHAT).length, n1, "без перемен беседу не тревожим"); assert(n1 >= n);
  await say(t, A, "Эль, все настройки");
  assertMatch(last(t), /^📋 Настройки беседы[\s\S]*Меняют админы/);
  // всё включено: тоже влезает
  for (const [k, o] of Object.entries(OPTS)) if (!["kb", "links"].includes(k)) await ck(t, `v:${k}:${o.v.at(-1)![0]}`);
  await say(t, A, "Эль, все настройки");
  assert(last(t).length < 3800, String(last(t).length));
  console.log(a);
  await t.db.close();
});

Deno.test("репутация и РП с сообществом: имя вместо номера, Эль отвечает сам", async () => {
  const t = await make();
  await say(t, A, "+", -777);
  assertMatch(last(t), /^😊 /);
  await say(t, A, "-", -777);
  assertMatch(last(t), /^😔 /);
  await say(t, A, "+", -555);
  assertMatch(last(t), /только у людей, а \[club555\|Группа club555 555\] сообщество/);
  await say(t, A, "рп обнять", -555);
  assertMatch(last(t), /\[club555\|Группа/);
  await say(t, A, "рп обнять", -777);
  assertMatch(last(t), /Летопис/);
  await t.db.exec("update eltar.chat_members set msgs = 9");
  await say(t, A, "+", B);
  assertMatch(last(t), /повышает репутацию \[id11\|Игрок11\]\. Теперь: \+1/);
  await say(t, A, "топ реп");
  for (const p of at(t, CHAT)) assertNotMatch(String(p.message), /id-\d/);
  await t.db.close();
});

Deno.test("репутация: разные сообщения без ожидания, передумал, предел за день, режимы", async () => {
  const t = await make(), plus = (u: number, to: number, cmid: number, w = "+") => (t.advance(3000), t.msg(u, w, { peer_id: CHAT, reply_message: { from_id: to, text: "x", conversation_message_id: cmid } }));
  const rep = async (u: number) => (await t.store.chatMember(CHAT, u)).rep;
  await plus(A, B, 1, "спасибо");
  assertEquals(await rep(B), 0); assertNotMatch(last(t), /после 5/); // вежливость без замечаний
  await t.db.exec("update eltar.chat_members set msgs = 9");
  for (let i = 1; i <= 3; i++) await plus(A, B, i);
  assertEquals(await rep(B), 3); // подряд, без ожидания
  await plus(ADMIN, B, 1); assertEquals(await rep(B), 4); // то же сообщение, другой человек
  await plus(A, B, 2); assertMatch(last(t), /уже оценили/); assertEquals(await rep(B), 4);
  await plus(A, B, 2, "-"); assertMatch(last(t), /понижает/); assertEquals(await rep(B), 2); // передумал
  await plus(A, B, 2); assertEquals(await rep(B), 4);
  assert(t.vk.calls.some((c) => c.method === "messages.delete"), "прошлый итог убран");
  for (let i = 4; i <= 20; i++) await plus(A, B, i);
  assertEquals(await rep(B), 21);
  await plus(A, B, 21); assertMatch(last(t), /На сегодня хватит/); assertEquals(await rep(B), 21);
  await plus(B, A, 99); assertEquals(await rep(A), 1);
  await ck(t, "v:rep:2"); await plus(A, B, 21); assertEquals(await rep(B), 22);
  await ck(t, "v:rep:0");
  const n = at(t, CHAT).length;
  await plus(A, B, 22); assertEquals([await rep(B), at(t, CHAT).length], [22, n]);
  await ck(t, "v:rep:1"); assertEquals((await t.store.chat(CHAT)).ext?.rep, undefined);
  await t.db.close();
});
