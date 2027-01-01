// Рейтинг бесед: очки за неделю, названия из ВК, скрытие беседы, вкладка в общем топе.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { ChatModule } from "../supabase/functions/eltar/chat.ts";

const C1 = 2000000001, C2 = 2000000002, C3 = 2000000003;

Deno.test("рейтинг бесед: очки, места, названия без разметки, скрытие и вкладка в топе", async () => {
  const t = await makeBot({ start: Date.now() });
  t.vk.chatAdmins = [101];
  t.vk.titles.set(C1, "Клан [id1|Волков] @all https://vk.com/x");
  t.vk.titles.set(C2, "Таверна");
  // у 101 есть герой
  await t.press(101, { a: "cls", c: "warrior" });
  await t.press(101, { a: "nmK" });
  // C1: трое пишут, C2: двое, C3: один (не попадает)
  for (const u of [101, 102, 103]) for (let i = 0; i < 3; i++) await t.msg(u, `привет ${i}`, { peer_id: C1 });
  for (const u of [104, 105]) await t.msg(u, "йо", { peer_id: C2 });
  await t.msg(106, "я один", { peer_id: C3 });

  // по умолчанию - за сегодня: место по сообщениям, искры беседы, итоги по всем беседам
  await t.msg(102, "/топ бесед", { peer_id: C2 });
  let m = t.vk.last("messages.send");
  assertMatch(m.message, /^🏆 РЕЙТИНГ ВСЕХ БЕСЕД ПО КОЛ-ВУ СООБЩЕНИЙ ЗА СЕГОДНЯ:\n\n🥇 Клан Волков all\n   💬 Сообщений: 9\n   🎇 Искр: \d+\n\n🥈 Таверна\n   💬 Сообщений: 3\n/);
  assertMatch(m.message, /\n🌍 Всего бесед: 3\n💬 Всего сообщений: 13\n\n🔗 Чтобы название беседы в топе вело в неё/);
  assert(!/\[id|@all|https|vk\.me/.test(m.message), "без разметки, упоминаний и закрытых ссылок");

  await t.msg(102, "/рейтинг бесед неделя", { peer_id: C2 });
  m = t.vk.last("messages.send");
  assertEquals(m.peer_id, C2);
  assertMatch(m.message, /Рейтинг бесед за 7 дней/);
  // C1: 9 сообщений + 3×50 + 1×100 = 259; C2: 3 (с самой командой) + 3×50 = 153
  assertMatch(m.message, /🥇 Клан Волков all\n\s+⭐ 259\s+💬 9\s+👥 3\s+⚔ 1/);
  assertMatch(m.message, /🥈 Таверна ⬅\n\s+⭐ 154\s+💬 4\s+👥 3\s+⚔ 0/);
  assert(!/\[id|@all|https/.test(m.message), "без разметки, упоминаний и ссылок");
  assertMatch(m.message, /Эта беседа: 2 место из 2/);

  // скрытие из рейтинга кнопкой в настройках (админ беседы)
  t.vk.chatAdmins = [101, 104];
  await t.msg(104, "/настройки", { peer_id: C2 });
  const set = t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === 104).at(-1)!.params;
  assert(kbPayloads(set).some((p) => p.k === "fine"));
  await t.press(104, { a: "ck", k: "s:fun", c: C2 });
  assertMatch(t.vk.last().message, /Рейтинг бесед: участвует/);
  await t.press(104, { a: "ck", k: "o:rating", c: C2 });
  assertMatch(t.vk.last().message, /Рейтинг бесед: скрыта/);
  await t.msg(105, "/топ бесед неделя", { peer_id: C2 });
  m = t.vk.last("messages.send");
  assert(!/Таверна/.test(m.message));
  assertMatch(m.message, /скрыта из рейтинга/);
  await t.msg(105, "/топ бесед", { peer_id: C2 });
  assert(!/Таверна/.test(t.vk.last("messages.send").message), "скрытая беседа и за сегодня не видна");

  // в личке: вкладка общего топа
  await t.press(101, { a: "top", t: "chats" });
  const e = t.vk.last("messages.edit");
  assertMatch(e.message, /🥇 Клан Волков/);
  assert(!/Эта беседа/.test(e.message));
  assert(kbPayloads(e).some((p) => p.a === "top" && p.t === "chats"));
  // название запрошено один раз и сохранено
  const asked = t.vk.calls.filter((c) => c.method === "messages.getConversationsById" && Number(c.params.peer_ids?.split(",")[0]) > 2e9).length;
  await t.press(101, { a: "top", t: "chats" });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.getConversationsById" && Number(c.params.peer_ids?.split(",")[0]) > 2e9).length, asked);
  // «рейтинг беседы» - только эта беседа: место за сегодня и её цифры
  await t.msg(103, "/рейтинг беседы", { peer_id: C1 });
  const one = t.vk.last("messages.send").message as string;
  assertMatch(one, /^🏆 МЕСТО БЕСЕДЫ ЗА СЕГОДНЯ: Клан Волков all\n\n📍 Место: 1 из \d+\n💬 Сообщений: \d+\n🎇 Искр: \d+\n/);
  assert(!/Таверна/.test(one), "чужие беседы не показываем");
  // «топ» в беседе - кто сегодня писал в этой беседе; в личке «топ» - игровой
  await t.msg(103, "топ", { peer_id: C1 });
  const ct = t.vk.last("messages.send");
  assertMatch(ct.message, /^🔥 АКТИВНОСТЬ БЕСЕДЫ ЗА СЕГОДНЯ:/);
  assert(!kbPayloads(ct).some((p) => p.a === "top"), "в беседе героев бота не показываем");
  await t.msg(103, "топ");
  assert(!/АКТИВНОСТЬ БЕСЕДЫ/.test(t.vk.last("messages.send").message), "в личке - игровой топ");

  // ссылка для топа: только админ, только ссылка ВК; название становится ссылкой, ниже «Перейти к беседе»
  await t.msg(102, "ссылка для топа https://vk.me/join/AbcDefGhij_12", { peer_id: C1 });
  assert(!/Готово/.test(t.vk.last("messages.send").message), "не админ - не меняет");
  await t.msg(101, "ссылка для топа https://evil.example/x", { peer_id: C1 });
  assertMatch(t.vk.last("messages.send").message, /Подходит только ссылка ВК/);
  await t.msg(101, "ссылка для топа https://vk.me/join/AbcDefGhij_12", { peer_id: C1 });
  assertMatch(t.vk.last("messages.send").message, /Готово/);
  await t.msg(102, "/топ бесед", { peer_id: C2 });
  assertMatch(t.vk.last("messages.send").message, /🥇 \[https:\/\/vk\.me\/join\/AbcDefGhij_12\|Клан Волков all\]\n   💬 Сообщений: \d+\n   🎇 Искр: \d+\n   \[https:\/\/vk\.me\/join\/AbcDefGhij_12\|Перейти к беседе\]\n\n/);
  await t.msg(101, "ссылка для топа удалить", { peer_id: C1 });
  await t.msg(102, "/топ бесед", { peer_id: C2 });
  assert(!/vk\.me/.test(t.vk.last("messages.send").message), "убрали - нет ссылки");
  assertMatch(t.vk.last("messages.send").message, /админ беседы пишет там: «ссылка для топа вкл»/);
  // «вкл»: бот берёт ссылку-приглашение сам, только админ
  await t.msg(102, "ссылка для топа вкл", { peer_id: C1 });
  assert(!/Готово/.test(t.vk.last("messages.send").message), "не админ - не меняет");
  await t.msg(101, "ссылка для топа вкл", { peer_id: C1 });
  assertMatch(t.vk.last("messages.send").message, /Готово: в «топе бесед» название этой беседы ведёт в неё/);
  await t.msg(102, "/топ бесед", { peer_id: C2 });
  assertMatch(t.vk.last("messages.send").message, /\[https:\/\/vk\.me\/join\/TESTLINK\|Перейти к беседе\]/);

  await t.db.close();
});

Deno.test("рейтинг бесед: название беседы безопасно и коротко", () => {
  assertEquals(ChatModule.safeTitle(null), "Беседа без названия");
  assertEquals(ChatModule.safeTitle("[club1|x] *bold* #tag"), "x bold tag");
  assert(ChatModule.safeTitle("а".repeat(100)).length <= 40);
});
