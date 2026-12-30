// Анкета участника: данные ВК, счётчики, награды, скрытие пола и города, жирный шрифт рядом со ссылками.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { rich } from "../supabase/functions/eltar/rich.ts";
import { fame, pageSince } from "../supabase/functions/eltar/vkage.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_079;
const bold = (t: string) => { const r = rich(t), s = r.message ?? t; return (r.format_data?.items ?? []).filter((m) => m.type === "bold").map((m) => s.slice(m.offset, m.offset + m.length)); };

Deno.test("анкета: всё о человеке одним экраном, пустого не показываем, пол и город можно скрыть", async () => {
  const t = await makeBot({ named: true, seed: 3 }), call = t.vk.call.bind(t.vk);
  // deno-lint-ignore no-explicit-any
  (t.vk as any).call = async (m: string, p: any) => {
    const r = await call(m, p) as any;
    return m === "users.get" && /city/.test(String(p.fields)) ? r.map((x: any) => ({ ...x, last_name: "Лунный", sex: 2, city: { id: 1, title: "Казань" } })) : r;
  };
  const say = async (u: number, w: string, r?: unknown) => { t.advance(600_000); await t.msg(u, w, { peer_id: C, ...(r ? { reply_message: r } : {}) }); return String(t.vk.last().message); };
  await t.msg(7002, "привет всем", { peer_id: C });
  const re = { from_id: 7002, conversation_message_id: 5, text: "" };
  let s = await say(7001, "анкета", re);
  assertMatch(s, /^📜 Игрок7002 Лунный\n━━━━━━ ✦ ━━━━━━\n🆔 Страница: vk\.ru\/id7002\n📅 Регистрация: примерно 2006 год\n🚹 Пол: мужской\n🏙 Город: Казань\n━━━━━━ ✦ ━━━━━━\n📊 Сообщения\nСегодня: 1\nНеделя: 1\nМесяц: 1\nВсего: 1\n━━━━━━ ✦ ━━━━━━\n⭐ Репутация: 0, «Новое лицо»\n━━━━━━ ✦ ━━━━━━\n📝 О себе\nПока ничего/);
  assert(!/Награды|Герой|Искры|\n\n\n/.test(s), "остальное в профиле");
  assertEquals(bold(s), ["📜 Игрок7002 Лунный", "vk.ru/id7002", "📊 Сообщения", "📝 О себе", "Игрок7001"]);
  const full = await say(7001, "профиль", re);
  assertMatch(full, /^📇 \[id7002\|Игрок7002\]\n[\s\S]*Казань\n━━━━━━ ✦ ━━━━━━\n💬 Активность\nСегодня: 1[\s\S]*\n━━━━━━ ✦ ━━━━━━\n🏡 В беседе\n[\s\S]*🔗 Страница: \[id7002\|/);
  assertEquals(bold(full), ["📇 Игрок7002", "💬 Активность", "🏡 В беседе", "Игрок7002", "Игрок7001"]);
  assert(!full.includes("\n\n━━━━━━ ✦ ━━━━━━") && !full.includes("━━━━━━ ✦ ━━━━━━\n━━━━━━ ✦ ━━━━━━"), "пустых разделов нет");
  await say(7002, "Эль, анкета Люблю море и гитару");
  s = await say(7001, "анкета", re);
  assertMatch(s, /📝 О себе\nЛюблю море и гитару\n/);
  assert(bold(s).includes("📝 О себе"));
  assertMatch(await say(7002, "Эль, скрыть пол и город"), /больше не видны/);
  assert(!/Пол:|Город:/.test(await say(7001, "анкета", re)));
  assertMatch(await say(7002, "Эль, скрыть город"), /Город в вашей анкете больше не виден,/);
  s = await say(7001, "анкета", re);
  assert(/Пол:/.test(s) && !/Город:/.test(s));
  await say(7002, "Эль, показать пол и город");
  assertMatch(await say(7001, "анкета", re), /Город: Казань/);
  assertMatch(await say(7001, "Эль, анкета"), /Пока пусто/);
  await t.db.close();
});

Deno.test("жирный: после ссылки на человека ничего не выделяем", () => {
  assertEquals(bold("📜 Анкета: [id561928124|Владимир]\n\nПока ничего\n\n💬 Активность\nСегодня: 2"), ["📜 Анкета: Владимир", "💬 Активность"]);
  assertEquals(bold("📇 [id5|Аня]\n\nтекст"), ["📇 Аня"]);
  assertEquals(bold("Сайт: https://eltar.gitverse.site/a. И vk.ru/eltarhroniks, а mail@vk.com нет"), ["https://eltar.gitverse.site/a", "vk.ru/eltarhroniks"]);
  assertEquals(rich("x".repeat(3) + "[id1|А] ".repeat(41)), {});
  assertEquals(rich("[id1|А] ".repeat(30)).format_data!.items.filter((m) => m.type === "url").length, 30);
  assertEquals(bold("📜 Заголовок\n\nпривет [id5|Аня]\n\n💬 Часть\nтекст"), ["📜 Заголовок", "Аня", "💬 Часть"]);
});

Deno.test("слово о человеке ответом на его сообщение работает и без «Эль», а разговор - нет", async () => {
  const t = await makeBot({ named: true, seed: 3 }), peer = 2_000_000_092, A = 7001, B = 7002;
  let id = 100;
  const say = async (u: number, w: string, r?: unknown) => {
    t.vk.reset(); t.advance(200_000);
    await t.msg(u, w, { peer_id: peer, conversation_message_id: ++id, ...(r ? { reply_message: r } : {}) });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  const re = { from_id: B, text: "привет", conversation_message_id: 5 };
  t.vk.chatAdmins = [A];
  await say(A, "всем привет");
  await say(B, "и вам");
  await t.bot.chat.extra.setExt(peer, { loose: false });
  assertMatch(await say(A, "Полка", re), /Подарки \[id7002\|/);
  assertMatch(await say(A, "Эль, полка", re), /Подарки \[id7002\|/);
  for (const w of ["мои подарки", "награды", "график", "отношения", "совместимость", "древо", "закладки", "айди", "статья дня"]) assertMatch(await say(A, w, re), /id7002/, w);
  for (const w of ["карточка", "моя стата", "инфо"]) assertMatch(await say(A, w, re), /^📇 (?!.*7001)/, w);
  assertMatch(await say(A, "прозвище карась", re), /id7002\|[^\]]*\] теперь зовётся «карась»/);
  assertMatch(await say(A, "погода", re), /отвечаю по имени/); // подсказка один раз
  for (const w of ["награды будут?", "график у меня жуткий", "полка упала", "погода", "профиль у тебя странный"]) assertEquals(await say(A, w, re), "", w);
  for (const w of ["полка", "награды", "график"]) assertEquals(await say(A, w), "", w);
});

Deno.test("анкета: возраст страницы примерный, звания, скрыть и вернуть", async () => {
  const now = Date.UTC(2026, 11, 30);
  assertEquals([1, 100_000_000, 608_900_000, 555_000_000, 700_000_000, 1_082_600_000].map((x) => pageSince(x, now)), ["2006 год", "2010 год", "август 2020", "июль 2019", "2021 год", "2025 год"]);
  assertEquals([0, -5, 200_001_945_534].map((x) => pageSince(x, now)), [null, null, null]);
  assertEquals([-3, 0, 22, 9999].map(fame), ["Колючий нрав", "Новое лицо", "Добрая душа", "Живая легенда"]);
  const t = await makeBot({ named: true, seed: 3 }), re = { from_id: 7002, conversation_message_id: 5, text: "" };
  const say = async (u: number, w: string, r?: unknown) => { t.advance(600_000); await t.msg(u, w, { peer_id: C, ...(r ? { reply_message: r } : {}) }); return String(t.vk.last().message); };
  await say(7002, "Эль, анкета Люблю море");
  assertMatch(await say(7002, "скрыть анкету"), /скрыта/);
  assertMatch(await say(7001, "анкета", re), /^🔒 [^\n]*\n\nАнкета скрыта хозяином/);
  assert(!/море|Пол:/.test(await say(7001, "профиль", re)), "и в профиле рассказа нет");
  assertMatch(await say(7002, "Эль, анкета"), /Анкету видите только вы[\s\S]*море/);
  assertMatch(await say(7002, "показать анкету"), /открыта/);
  assertMatch(await say(7001, "анкета", re), /Люблю море/);
  await t.db.close();
});

Deno.test("«описание»: открыть анкету, рассказать о себе, написанное не затирать; «красава» - плюс", async () => {
  const t = await makeBot({ named: true, seed: 3 }), re = { from_id: 7002, conversation_message_id: 5, text: "" };
  const say = async (u: number, w: string, r?: unknown) => { t.advance(600_000); await t.msg(u, w, { peer_id: C, ...(r ? { reply_message: r } : {}) }); return String(t.vk.last().message); };
  await t.msg(7002, "всем привет", { peer_id: C });
  assertMatch(await say(7001, "описание"), /^📜 Игрок7001[\s\S]*Пока пусто/);
  await say(7001, "описание Люблю море");
  assertMatch(await say(7001, "описание товара пришлите"), /уже есть[\s\S]*\+описание/);
  assertMatch(await say(7001, "описание"), /О себе\nЛюблю море/);
  assertMatch(await say(7001, "описание", re), /^📜 Игрок7002/);
  await t.db.exec("update eltar.chat_members set msgs = 50");
  assertMatch(await say(7001, "красава", re), /повышает репутацию/);
  await t.db.close();
});
