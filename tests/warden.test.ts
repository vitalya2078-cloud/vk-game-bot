// Порядок в беседе: пульт из разделов, лестница, обжалование, возраст голосовым, чистка молчунов, итоги года, «почему убрали».
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { OPTS, PRESETS, SECTIONS } from "../supabase/functions/eltar/options.ts";
import { ageIn, stepOf } from "../supabase/functions/eltar/warden.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11, DAY = 86_400_000, H = 3_600_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async () => {
  const t = await makeBot({ owner: 900 });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A, B]) await t.msg(u, "привет", { peer_id: CHAT });
  await t.msg(ADMIN, "Эль, настройки", { peer_id: CHAT });
  return t;
};
const to = (t: T, peer: number) => t.vk.out().filter((x: any) => Number(x.peer_id ?? x.peer_ids) === peer);
const txt = (t: T, peer: number) => String(to(t, peer).at(-1)?.message ?? "");
const ck = (t: T, k: string, u = ADMIN) => t.press(u, { a: "ck", k, c: CHAT });
const ext = async (t: T) => (await t.store.chat(CHAT)).ext ?? {};
const say = (t: T, u: number, text: string, from?: number, x: any = {}) => t.msg(u, text, { peer_id: CHAT, ...(from ? { reply_message: { from_id: from, text: "x" } } : {}), ...x });
const find = (t: T, peer: number, a: string, y?: number) => to(t, peer).slice().reverse().filter((x: any) => x.keyboard).flatMap((x: any) => kbPayloads(x)).find((p: any) => p.a === a && (y === undefined || p.y === y)) as any;

Deno.test("пульт: каждая настройка каждого раздела открывается, ставится и помещается на экран", async () => {
  const t = await make(), bad: string[] = [];
  const look = (where: string) => {
    const m = to(t, ADMIN).at(-1)!, rows = JSON.parse(JSON.stringify(m.keyboard)).buttons;
    if (rows.length > 5) bad.push(`${where}: рядов ${rows.length}`);
    for (const r of rows) if (r.length < 3 && !rowFits(r)) bad.push(`${where}: ${r.map((b: any) => b.action.label).join(" | ")}`);
    if (/—| - |undefined|своё/.test(m.message)) bad.push(`${where}: текст ${m.message}`);
  };
  for (const p of ["set", "pr", "txt", "acc", "more", "rl", ...Object.keys(SECTIONS).map((s) => `s:${s}`)]) { await ck(t, p); look(p); }
  for (const [id, o] of Object.entries(OPTS)) {
    if (o.v.length > 2 || o.always) { await ck(t, `o:${id}`); look(`o:${id}`); }
    for (const [v] of [...o.v, o.v[0]]) {
      if (o.v.length === 2 && !o.always) { if (!o.is(await t.store.chat(CHAT), v)) await ck(t, `o:${id}`); }
      else await ck(t, `v:${id}:${v}`);
      look(`v:${id}:${v}`);
      assert(o.is(await t.store.chat(CHAT), v), `${id} = ${v}`);
    }
  }
  assertEquals(bad, []);
  await ck(t, "o:mat", A); // чужой
  assertEquals((await t.store.chat(CHAT)).antimat, false);
  await t.db.close();
});

Deno.test("наборы: одно нажатие ставит всё, в беседу уходит один итог", async () => {
  const t = await make();
  for (const [k, p] of Object.entries(PRESETS)) {
    await ck(t, `p:${k}`);
    for (const [id, v] of Object.entries(p.set)) assert(OPTS[id].is(await t.store.chat(CHAT), v), `${k}: ${id}`);
  }
  const n = to(t, CHAT).length;
  await ck(t, "main");
  assertEquals(to(t, CHAT).length, n + 1);
  assertMatch(txt(t, CHAT), /Настройки беседы обновлены[\s\S]*Ссылки: любые нельзя/);
  await t.db.close();
});

Deno.test("ссылки: несколько видов сразу; за нарушение варн или мут", async () => {
  const t = await make();
  await ck(t, "v:links:s");
  await ck(t, "v:links:c");
  assertEquals((await ext(t)).lb, { s: 1, c: 1 });
  await ck(t, "v:links:s");
  assertEquals((await ext(t)).lb, { c: 1 });
  await ck(t, "v:links:all");
  await ck(t, "v:actl:w");
  await ck(t, "o:mat");
  await ck(t, "v:actm:m");
  await say(t, A, "смотри https://spam.ru");
  assertMatch(txt(t, CHAT), /варн 1\/3[\s\S]*Причина: ссылка/);
  assertEquals((await t.store.chatMember(CHAT, A)).warns, 1);
  await say(t, B, "вот блядь");
  assertMatch(txt(t, CHAT), /в муте на 30 мин[\s\S]*Причина: мат/);
  await t.db.close();
});

Deno.test("лестница: ступени по кнопке и своя текстом; последняя - бан", async () => {
  assertEquals([stepOf(undefined, 1, 3), stepOf(undefined, 3, 3), stepOf(["60", "ban"], 2, 2)], ["0", "kick", "ban"]);
  const t = await make();
  await ck(t, "v:ladder:mid");
  await say(t, ADMIN, "варн спам", A);
  assertMatch(txt(t, CHAT), /варн 1\/3, мут на 1 ч[\s\S]*Причина: спам/);
  await say(t, ADMIN, "варн", A);
  assertMatch(txt(t, CHAT), /варн 2\/3, мут на 1 д/);
  await say(t, ADMIN, "варн", A);
  assertMatch(txt(t, CHAT), /3\/3 варнов и получает бан/);
  assertEquals((await t.store.chatMember(CHAT, A)).banned, true);
  await ck(t, "in:ladder");
  await t.msg(ADMIN, "30м кик");
  assertEquals([(await ext(t)).ld, (await t.store.chat(CHAT)).warn_limit], [["30", "kick"], 2]);
  await say(t, ADMIN, "Эль, лестница абвгд");
  assertMatch(txt(t, CHAT), /По слову на каждый варн/);
  await say(t, ADMIN, "Эль, лестница выкл");
  assertEquals((await ext(t)).ld, undefined);
  await t.db.close();
});

Deno.test("обжалование: кнопка наказанному, объяснение админам, решает один раз", async () => {
  const t = await make();
  await say(t, ADMIN, "мут 1ч флуд", A);
  const p = find(t, CHAT, "ap");
  assert(p);
  await t.press(B, p, CHAT);
  assertEquals(to(t, B).length, 0, "чужому нельзя");
  await t.press(A, p, CHAT);
  assertMatch(txt(t, A), /Обжалование: мут[\s\S]*Причина: флуд/);
  await t.msg(A, "это был не я, а [id1|кот]");
  assertMatch(txt(t, A), /Передал админам/);
  assertMatch(txt(t, ADMIN), /не согласен с наказанием[\s\S]*Причина: флуд[\s\S]*это был не я/);
  const y = find(t, ADMIN, "apy", 1);
  await t.press(A, y);
  assert((await t.store.chatMember(CHAT, A)).muted_until, "сам себя не оправдает");
  await t.press(ADMIN, y);
  const mu = (await t.store.chatMember(CHAT, A)).muted_until;
  assert(!mu || Date.parse(mu) <= Date.now());
  assertMatch(txt(t, A), /согласились с вами/);
  assertMatch(txt(t, CHAT), /Обжалование принято/);
  await t.press(ADMIN, find(t, ADMIN, "apy", 0) ?? { ...y, y: 0 });
  assertMatch(t.vk.sent().at(-1)!, /уже принято/);
  // личка закрыта - ссылка; исключённому кнопка приходит в личку
  await say(t, ADMIN, "мут 1ч", B);
  t.vk.blocked.add(B);
  await t.press(B, find(t, CHAT, "ap"), CHAT);
  assertMatch(JSON.stringify(to(t, CHAT).at(-1)), /ref=apel_/);
  await say(t, ADMIN, "кик спам", A);
  assertMatch(txt(t, A), /Вас исключили из беседы[\s\S]*Причина: спам/);
  assert(find(t, A, "ap"));
  await say(t, ADMIN, "Эль, жалобы выкл");
  await say(t, ADMIN, "мут 1ч", B);
  assert(!to(t, CHAT).at(-1)!.keyboard);
  await t.db.close();
});

Deno.test("возраст голосовым: напомнить, позвать админов, принять голосовое, награда 18+ только через проверку", async () => {
  const t = await make();
  const w = t.bot.chat.warden;
  await ck(t, "v:age:24");
  const join = (u: number) => t.msg(u, "", { peer_id: CHAT, action: { type: "chat_invite_user_by_link" } });
  await join(A);
  assertMatch(txt(t, CHAT), /одним сообщением: имя, возраст, город/);
  await join(B);
  await say(t, A, "", undefined, { attachments: [{ type: "audio_message" }] });
  assertMatch(txt(t, ADMIN), /возраст назван голосовым[\s\S]*Послушайте его в беседе/);
  assertNotMatch(txt(t, CHAT), /возраст назван/);
  const p = find(t, ADMIN, "ag", 1);
  await t.press(B, p);
  assert(!(await t.store.chatMember(CHAT, A)).awards?.length, "участник себе не подтвердит");
  await t.press(ADMIN, p);
  assertEquals((await t.store.chatMember(CHAT, A)).awards?.map((x: any) => x.n), ["18+"]);
  assertEquals(await w.sweep(), 0);
  t.advance(25 * H);
  assertEquals(await w.sweep(), 1);
  assertMatch(txt(t, CHAT), /Ждём ваш возраст голосовым или текстом/);
  assertEquals(await w.sweep(), 0, "второй раз не напоминаем");
  t.advance(13 * H);
  await w.sweep();
  assertMatch(txt(t, ADMIN), /Не назвали возраст/);
  assertEquals(await w.sweep(), 0);
  await say(t, ADMIN, "наградить 18+", B);
  assertMatch(txt(t, CHAT), /после проверки возраста/);
  await say(t, ADMIN, "Эль, возраст", B);
  assertMatch(txt(t, CHAT), /возраст подтверждён/);
  await say(t, A, "снять награду 1", A);
  assertEquals((await t.store.chatMember(CHAT, A)).awards?.length, 1, "сам не снимет");
  await t.db.close();
});

Deno.test("возраст текстом: число в словах, админ решает; только голосовым - текст не в счёт", async () => {
  for (const [s, n] of [["23", 23], ["мне 23", 23], ["Мне 19 лет", 19], ["Маша, 27, Москва", 27], ["21 год)", 21], ["возраст: 30", 30], ["буду в 18 часов", null], ["мне 20 минут осталось", null], ["18:30", null], ["2023", null], ["привет", null], ["Диана\n23\nКазань", 23], ["•Имя Диана\n•Возраст - 24\n•Город Казань", 24], ["Диана 23 Казань", 23], ["Через 20 минут буду", null], ["Меня зовут Аня, мне 31, живу в Туле", 31], ["12 мая 1999", null]] as [string, number | null][]) assertEquals(ageIn(s), n, s);
  const t = await make();
  await say(t, ADMIN, "Эль, возраст текстом 24");
  const join = (u: number) => t.msg(u, "", { peer_id: CHAT, action: { type: "chat_invite_user_by_link" } });
  await join(A);
  assertMatch(txt(t, CHAT), /одним сообщением: имя, возраст, город/);
  await say(t, B, "мне 30");
  assertNotMatch(txt(t, CHAT), /со слов/, "кого не ждём - молчим");
  await say(t, A, "мне 23");
  assertMatch(txt(t, ADMIN), /возраст 23, со слов новичка/);
  await t.press(ADMIN, find(t, ADMIN, "ag", 1));
  assertEquals((await t.store.chatMember(CHAT, A)).awards?.map((x: any) => x.n), ["18+"]);
  await say(t, ADMIN, "Эль, возраст голосом 12");
  assertEquals((await ext(t)).age, { h: 12, v: 1 });
  await join(B);
  const n = to(t, CHAT).length;
  await say(t, B, "мне 30");
  assertEquals(to(t, CHAT).length, n, "ждём только голосовое");
  await say(t, ADMIN, "Эль, возраст выкл");
  assertEquals((await ext(t)).age, undefined);
  await t.db.close();
});

Deno.test("мат удалён: пишем причину, не чаще раза в 10 минут, можно выключить", async () => {
  const t = await make(), n = () => to(t, CHAT).filter((x: any) => /сообщение удалено! Причина:/.test(x.message)).length;
  const bad = (u: number, s = "ну и хуйня") => say(t, u, s, undefined, { conversation_message_id: 77 });
  await ck(t, "o:mat");
  await bad(A);
  assertMatch(txt(t, CHAT), /^🤬 .*, сообщение удалено! Причина: мат$/);
  await bad(A);
  assertEquals(n(), 1, "второй раз молча");
  await bad(B);
  assertEquals(n(), 2, "другому человеку отдельно");
  t.advance(11 * 60_000);
  await bad(A);
  assertEquals(n(), 3);
  t.advance(11 * 60_000);
  await say(t, ADMIN, "Эль, причина удаления выкл");
  await bad(A);
  assertEquals(n(), 3);
  assertEquals(t.vk.calls.filter((c: any) => c.method === "messages.delete").length, 5);
  await say(t, ADMIN, "Эль, причина удаления вкл");
  await ck(t, "v:actm:m");
  await bad(B);
  assertEquals(n(), 3, "при муте причина уже в наказании");
  await t.db.close();
});

Deno.test("чистка молчунов: предупреждение, через сутки список админу, исключает только кнопка", async () => {
  const t = await make();
  const w = t.bot.chat.warden, mem = (id: number) => ({ id });
  t.vk.members = [mem(A), mem(B)];
  await t.db.query("update eltar.chat_members set last_msg_at = now() - interval '20 days' where user_id = $1", [A]);
  await ck(t, "v:silent:7");
  assertEquals(await w.sweep(), 0, "отсчёт с сегодняшнего дня");
  t.advance(7 * DAY + H);
  assertEquals(await w.sweep(), 1);
  assertMatch(txt(t, CHAT), /Вас не слышно 7 дней/);
  assertNotMatch(txt(t, CHAT), /id11/);
  assertEquals(await w.sweep(), 0);
  t.advance(25 * H);
  await w.sweep();
  assertMatch(txt(t, ADMIN), /Молчат дольше 7 дней/);
  assertEquals(t.vk.calls.filter((c: any) => c.method === "messages.removeChatUser").length, 0);
  await t.press(ADMIN, find(t, ADMIN, "mk"));
  assertEquals(t.vk.calls.filter((c: any) => c.method === "messages.removeChatUser").map((c: any) => c.params.member_id), [A]);
  await t.db.close();
});

Deno.test("итоги года: команда и письмо 31 декабря, один раз", async () => {
  const t = await make();
  await t.db.query("update eltar.chat_activity set msgs = 200, day = '2026-12-10' where user_id = $1", [A]);
  await say(t, A, "Эль, итоги года");
  assertMatch(txt(t, CHAT), /2026 год в нашей беседе/);
  t.advance(Date.parse("2026-12-31T10:00:00Z") - t.now());
  const n = () => to(t, CHAT).filter((x: any) => /год в нашей беседе/.test(x.message)).length, was = n();
  await t.bot.chatlife.tick();
  assertEquals(n(), was + 1);
  await t.bot.chatlife.tick();
  assertEquals(n(), was + 1);
  await t.db.close();
});

Deno.test("бота убрали: спросить того, кто звал, один раз; ответ владельцу", async () => {
  const t = await make();
  await t.bot.chat.extra.setExt(CHAT, { inv: B });
  const gid = await t.bot.chat.groupId();
  const kick = () => t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: -gid } });
  await kick();
  assertMatch(txt(t, B), /Меня убрали из беседы/);
  await kick();
  t.bot.chat.lost(CHAT, new Error("VK 7: Permission to perform this action is denied: the user was kicked out of the conversation"));
  await new Promise((r) => setTimeout(r, 50));
  assertEquals(to(t, B).length, 1);
  await t.press(B, { a: "why", k: "many", p: CHAT });
  assertMatch(t.vk.sent().at(-1)!, /Спасибо, учту: много сообщений/);
  await t.db.close();
});
