// Бота добавили в беседу: приветствие, экскурс у каждого свой, вводная админам в личку, возвращение.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_071, ADMIN = 501, A = 601, B = 602;
type T = Awaited<ReturnType<typeof makeBot>>;
const add = (t: T, by = ADMIN) => t.msg(by, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: -777 } });
const to = (t: T, peer: number) => t.vk.out().filter((x) => x.peer_id === peer);

Deno.test("добавили: одно приветствие беседе, позвавшему настройка; вернули - коротко и без настройки", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN, A];
  await add(t);
  assertEquals(to(t, CHAT).length, 1);
  assertMatch(to(t, CHAT)[0].message, /Всем привет! Я Эль[\s\S]*карточка каждого/);
  assertEquals(kbPayloads(to(t, CHAT)[0]).map((x) => x.a), ["knT", "anq", "knA", "ck", "ck"]);
  assertMatch(to(t, ADMIN)[0].message, /Уже включено:[\s\S]*встречаю новичков[\s\S]*Шаг 2 из 3/);
  assertEquals((await t.store.chat(CHAT)).ext?.hh, true);
  await add(t);
  assertMatch(to(t, CHAT)[1].message, /Я снова с вами/);
  assertEquals(to(t, ADMIN).length, 1);
  await t.db.close();
});

Deno.test("экскурс: страницы и кнопки работают; «Админам» только админам, памятка, «знакомство»", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN, A];
  await add(t);
  for (let i = 0; i < 4; i++) {
    await t.press(B, { a: "knT", i }, CHAT, 900);
    const v = t.vk.last();
    assertMatch(v.message, new RegExp(`Страница ${i + 1} из 4`));
    for (const p of kbPayloads(v).filter((x) => x.a && x.a !== "knT")) {
      const n = t.vk.calls.length;
      await t.press(B, p, CHAT, 900);
      assert(t.vk.calls.slice(n).some((c: any) => /messages\.(send|edit)$/.test(c.method)), JSON.stringify(p));
    }
  }
  await t.press(B, { a: "knA" }, CHAT);
  assertEquals(to(t, B).length, 0, "не админ");
  await t.press(A, { a: "knA" }, CHAT);
  assertMatch(to(t, A)[0].message, /Уже включено/);
  await t.press(A, kbPayloads(to(t, A)[0]).find((x) => x.k === "mem")!);
  assert(t.vk.sent().some((x) => /Памятка админа[\s\S]*знакомство/.test(x)));
  t.vk.blocked.add(A);
  await t.press(A, { a: "knA" }, CHAT);
  assertMatch(JSON.stringify(t.vk.last().keyboard), /ref=nast_71/);
  let n = to(t, CHAT).length;
  await t.msg(B, "Эль, знакомство", { peer_id: CHAT });
  assert(!to(t, CHAT).slice(n).some((x) => /Всем привет/.test(x.message)));
  n = to(t, CHAT).length;
  await t.msg(ADMIN, "Эль, знакомство", { peer_id: CHAT });
  assert(to(t, CHAT).slice(n).some((x) => /Всем привет/.test(x.message)));
  await t.db.close();
});

Deno.test("«Правила» под приветствием новичка: только правила, без меню", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [ADMIN];
  await t.msg(ADMIN, "Эль, правила Не спамим", { peer_id: CHAT });
  await t.msg(ADMIN, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: B } });
  const p = kbPayloads(t.vk.last()).find((x) => x.k === "rules")!;
  await t.press(B, p, CHAT, t.vk.cmid);
  assertMatch(t.vk.last().message, /Не спамим$/);
  assert(!t.vk.last().keyboard, "без кнопок");
  await t.db.close();
});
