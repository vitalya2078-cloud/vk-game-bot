// Анкета участника: данные ВК, счётчики, награды, скрытие пола и города, жирный шрифт рядом со ссылками.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { rich } from "../supabase/functions/eltar/rich.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_079;
const bold = (t: string) => (rich(t).format_data?.items ?? []).map((m) => t.slice(m.offset, m.offset + m.length));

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
  assertMatch(s, /^📜 Игрок7002 Лунный\n━━━━━━ ✦ ━━━━━━\n🚹 Пол: мужской\n🏙 Город: Казань\n━━━━━━ ✦ ━━━━━━\n📝 О себе\nПока ничего/);
  assert(!/Активность|Репутация|Награды|Герой|Искры|\n\n\n/.test(s), "в анкете только анкета");
  assertEquals(bold(s), ["📜 Игрок7002 Лунный", "📝 О себе"]);
  const full = await say(7001, "профиль", re);
  assertMatch(full, /^📇 Игрок7002\n[\s\S]*Казань\n━━━━━━ ✦ ━━━━━━\n💬 Активность\nСегодня: 1[\s\S]*\n━━━━━━ ✦ ━━━━━━\n🏡 В беседе\n[\s\S]*🔗 Страница: \[id7002\|/);
  assertEquals(bold(full), ["📇 Игрок7002", "💬 Активность", "🏡 В беседе"]);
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
  assertEquals(bold("📜 Анкета: [id561928124|Владимир]\n\nПока ничего\n\n💬 Активность\nСегодня: 2"), ["📜 Анкета:"]);
  assertEquals(bold("📇 [id5|Аня]\n\nтекст"), []);
  assertEquals(bold("📜 Заголовок\n\nпривет [id5|Аня]\n\n💬 Часть\nтекст"), ["📜 Заголовок"]);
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
