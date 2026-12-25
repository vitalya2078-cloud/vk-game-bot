// Первая настройка: права замечаем сами, официальное известие, набор одной кнопкой, понятные отказы.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2000000071, A = 10, B = 11, MIN = 60_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const to = (t: T, peer: number) => t.vk.out().filter((x) => x.peer_id === peer);
const texts = (t: T, peer = CHAT) => to(t, peer).map((x) => String(x.message));
const got = (t: T) => texts(t).filter((x) => /Права администратора получены\n\nЭль назначен/.test(x)).length;
const add = (t: T, action: any = { type: "chat_invite_user", member_id: -777 }) => t.msg(A, "", { peer_id: CHAT, action });
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const give = (t: T) => { t.vk.botIsAdmin = true; t.vk.chatAdmins = [A]; };

Deno.test("добавили без прав: путь в приветствии; права выдали - известие само, один раз; набор кнопкой в беседе", async () => {
  const t = await makeBot({ start: Date.now() });
  t.vk.botIsAdmin = false;
  await add(t);
  assertEquals(texts(t).length, 1);
  assertMatch(texts(t)[0], /Всем привет[\s\S]*Администратору беседы[\s\S]*Участники → Хроники Эльтара/);
  assertEquals(kbPayloads(to(t, CHAT)[0])[0].a, "knA");
  await t.bot.remindSweep(); assertEquals(got(t), 0);
  t.advance(MIN + 1); await t.bot.remindSweep(); assertEquals(got(t), 0); // прав всё ещё нет
  give(t);
  t.advance(MIN + 1); await t.bot.remindSweep();
  assertEquals(got(t), 1);
  assertMatch(texts(t).at(-1)!, /Можно приступать к точечной настройке беседы/);
  t.advance(MIN + 1); await t.bot.remindSweep(); await t.msg(B, "ура", { peer_id: CHAT });
  assertEquals(got(t), 1);
  const kb = kbPayloads(to(t, CHAT).at(-1)!), all = kb.find((p) => p.k === "all")!;
  await t.press(B, all, CHAT, t.vk.cmid);
  assertMatch(snack(t), /для администраторов/);
  assertEquals((await t.store.chat(CHAT)).antilink, false);
  await t.press(A, all, CHAT, t.vk.cmid);
  assertEquals((await t.store.chat(CHAT)).antilink, true);
  assert(texts(t).some((x) => /^✅ Беседа настроена/.test(x)));
  assert(t.vk.calls.some((c) => c.method === "messages.edit" && /Выбран набор «Всё сразу»\. Выбор сделан: \[id10/.test(c.params.message)));
  // точечная настройка приходит админу в личку
  await t.press(A, { a: "su", k: "fine" }, CHAT);
  assertMatch(texts(t, A).at(-1)!, /Точная настройка беседы[\s\S]*Защита/);
  t.vk.blocked.add(A);
  await t.press(A, { a: "su", k: "fine" }, CHAT);
  assertMatch(JSON.stringify(t.vk.last().keyboard), /ref=nast_71/);
  for (const x of [...texts(t), ...texts(t, A)]) assertNotMatch(x, /—|undefined|NaN/);
  await t.db.close();
});

Deno.test("права видны по первому сообщению; забрали - админу в личку, вернули - коротко; сбой сети не считается", async () => {
  const t = await makeBot({ start: Date.now() });
  t.vk.botIsAdmin = false;
  await add(t);
  give(t); t.advance(25_000);
  await t.msg(B, "привет", { peer_id: CHAT });
  assertEquals(got(t), 1);
  const call = t.vk.call.bind(t.vk);
  (t.vk as any).call = (m: string, p: any) => m === "messages.getConversationMembers" ? Promise.reject(new Error("fetch failed")) : call(m, p);
  assertEquals(await t.bot.chat.refreshAdmins(CHAT), true);
  (t.vk as any).call = call;
  assertEquals((await t.store.chat(CHAT)).admins, [A]);
  t.vk.botIsAdmin = false;
  await t.bot.chat.refreshAdmins(CHAT);
  assertMatch(texts(t, A).at(-1)!, /Права администратора сняты[\s\S]*Всё включится само/);
  const n = texts(t, A).length;
  await t.bot.chat.refreshAdmins(CHAT); assertEquals(texts(t, A).length, n);
  give(t); t.advance(MIN + 1); await t.bot.remindSweep();
  assertMatch(texts(t).at(-1)!, /Права администратора восстановлены/);
  assertEquals(got(t), 1);
  // убрали из беседы - ничего не ждём
  await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: -777 } });
  assertEquals((await t.store.chat(CHAT)).ext?.su, { s: "out" });
  await t.db.close();
});

Deno.test("отказы подсказывают; беседа без события добавления; беседа, созданная с ботом; проверки не вечны", async () => {
  const t = await makeBot({ start: Date.now() });
  t.vk.botIsAdmin = false;
  t.bot.setup.auto = true;
  await t.msg(A, "Эль, настройки", { peer_id: CHAT });
  assertMatch(texts(t)[0], /Всем привет[\s\S]*Администратору беседы/); // ВК о добавлении не сказал
  assertMatch(texts(t).at(-1)!, /Сначала сделайте меня администратором[\s\S]*Участники/);
  const chk = kbPayloads(to(t, CHAT).at(-1)!)[0];
  assertEquals([chk.a, chk.k], ["su", "chk"]);
  await t.press(A, chk, CHAT); assertMatch(snack(t), /Прав пока нет/);
  t.advance(25 * 3_600_000); await t.bot.remindSweep();
  assertEquals((await t.store.chat(CHAT)).ext?.su?.n, undefined);
  give(t);
  await t.press(A, chk, CHAT); assertMatch(snack(t), /Права есть/);
  assertEquals(got(t), 1);
  t.advance(20_000); await t.msg(B, "Эль, настройки", { peer_id: CHAT });
  assertMatch(texts(t).at(-1)!, /Настройки только для администраторов[\s\S]*все настройки/);
  assertEquals(texts(t).filter((x) => /Всем привет/.test(x)).length, 1);
  await t.db.close();
  const n = await makeBot({ start: Date.now() });
  n.vk.chatAdmins = [A];
  await add(n, { type: "chat_create", text: "Бублик" });
  assertMatch(texts(n)[0], /Всем привет[\s\S]*Права администратора получены/);
  await n.db.close();
});
