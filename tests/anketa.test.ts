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
  assertMatch(s, /^📜 Игрок7002 Лунный\n\n👤 Пол: мужской\n🏙 Город: Казань\n📅 Знакомы с \d+ [а-я]+ \d{4}\n\n💬 Активность\nСегодня: 1\nНеделя: 1\nМесяц: 1\nВсего: 1\n\n🔗 Страница: \[id7002\|/);
  assert(!/Репутация|Награды|Герой|О себе|\n\n\n/.test(s));
  assertEquals(bold(s), ["📜 Игрок7002 Лунный", "💬 Активность"]);
  await say(7002, "Эль, анкета Люблю море и гитару");
  s = await say(7001, "анкета", re);
  assertMatch(s, /📝 О себе\nЛюблю море и гитару\n\n🔗/);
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
