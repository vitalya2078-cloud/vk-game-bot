// Показательная настройка беседы: команды из базы, только от имени владельца.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
const CHAT = 2_000_000_081, OWNER = 951;

Deno.test("показательная настройка: команда и ответ в беседу, чужому владельцу отказ", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER });
  t.vk.chatAdmins = [OWNER];
  await t.msg(OWNER, "привет", { peer_id: CHAT });
  t.vk.reset();
  const plan = JSON.parse(Deno.env.get("PLAN") ? Deno.readTextFileSync(Deno.env.get("PLAN")!) : '["антимат вкл","правила Не ругаемся","=quick 200","!итог"]') as string[];
  for (const x of plan.filter((x) => !/^!(чисто|правила)/.test(x))) {
    const r = await t.bot.lesson(CHAT, x);
    if (Deno.env.get("PLAN")) console.log(`### ${x.slice(0, 40)} => ${r}\n${t.vk.sent().at(-1)}`);
    else assert(/ок|отправлен/.test(r), `${x}: ${r}`);
  }
  if (!Deno.env.get("PLAN")) {
    const c = await t.store.chat(CHAT);
    assertEquals([c.antimat, c.rules, c.ext?.qq], [true, "Не ругаемся", 200]);
    assert(/^✍ Эль, антимат вкл/.test(t.vk.sent()[0]));
    assertEquals(await t.bot.lesson(OWNER, "антимат выкл"), "не беседа и не распоряжение пульта");
  }
  await t.db.close();
  const n = await makeBot({ seed: 3 });
  assertEquals(await n.bot.lesson(CHAT, "антимат вкл"), "не беседа или нет владельца");
  await n.db.close();
});

Deno.test("показательная чистка: убирает всё до своего сообщения, само оно остаётся", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER }), vk = t.vk as unknown as { call: (m: string, p: Record<string, unknown>) => Promise<unknown> }, was = vk.call.bind(vk);
  const live = new Set([3, 90, 150, 200]), locked = new Set([90]);
  const ids = (x: unknown) => String(x).split(",").map(Number);
  vk.call = (m, p) => {
    if (m === "messages.send") return Promise.resolve([{ conversation_message_id: 201 }]);
    if (m === "messages.getByConversationMessageId") return Promise.resolve({ items: ids(p.conversation_message_ids).filter((x) => live.has(x)).map((x) => ({ conversation_message_id: x })) });
    if (m === "messages.delete") {
      if (ids(p.cmids).some((x) => locked.has(x))) return Promise.reject(new Error("нельзя"));
      ids(p.cmids).forEach((x) => live.delete(x));
      return Promise.resolve(1);
    }
    return was(m, p);
  };
  assertEquals(await t.bot.lesson(CHAT, "!чисто"), "убрано 3, осталось 1, последний номер 200, ВК: нельзя");
  await t.db.close();
});

Deno.test("оформление беседы: аватарка и закреплённые правила с картинкой", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER }), vk = t.vk as unknown as { call: (m: string, p: Record<string, unknown>) => Promise<unknown> }, was = vk.call.bind(vk), net = globalThis.fetch;
  t.vk.chatAdmins = [OWNER];
  await t.bot.lesson(CHAT, "правила Не ругаемся");
  const did: [string, Record<string, unknown>][] = [];
  vk.call = (m, p) => {
    did.push([m, p]);
    if (/UploadServer$/.test(m)) return Promise.resolve({ upload_url: `https://up.test/${m}` });
    if (m === "photos.saveMessagesPhoto") return Promise.resolve([{ id: 7, owner_id: -5, access_key: "k" }]);
    if (m === "messages.send") return Promise.resolve([{ conversation_message_id: 9 }]);
    return /^messages\./.test(m) ? Promise.resolve(1) : was(m, p);
  };
  let bad = 2; // сервер картинок ВК ошибается через раз
  globalThis.fetch = ((u: string) => String(u).includes("up.test") && bad-- > 0 ? Promise.resolve(new Response("<!DOCTYPE html>")) : Promise.resolve(String(u).includes("eltar-media") ? new Response("jpg") : Response.json(String(u).includes("Chat") ? { response: "R" } : { photo: "p", server: 1, hash: "h" }))) as typeof fetch;
  try {
    assertEquals(await t.bot.lesson(CHAT, "!фото tartar"), "аватарка стоит");
    assertEquals(did.map((x) => x[0]), ["photos.getChatUploadServer", "photos.getChatUploadServer", "photos.getChatUploadServer", "messages.setChatPhoto"]);
    assertEquals([did[0][1].chat_id, did[3][1].file], [81, "R"]);
    assertEquals(await t.bot.lesson(CHAT, "!правила tartar-shapka"), "правила закреплены");
    assertEquals(did.find((x) => x[0] === "messages.send")![1].attachment, "photo-5_7_k");
    assertEquals(did.at(-1)![1].conversation_message_id, 9);
    assertEquals(await t.bot.lesson(CHAT, "!пост 77 noviy-god.jpg С наступающим!"), "отправлено");
    assert(/^photo-5_7_k,wall-\d+_77$/.test(String(did.at(-1)![1].attachment)));
    assertEquals(did.at(-1)![1].message, "С наступающим!");
  } finally {
    globalThis.fetch = net;
  }
  await t.db.close();
});

Deno.test("«!пост»: сообщение в беседу с записью группы, без пометки команды", async () => {
  const t = await makeBot({ seed: 3, owner: OWNER });
  await t.msg(OWNER, "привет", { peer_id: CHAT });
  t.vk.reset();
  assertEquals(await t.bot.lesson(CHAT, "!пост 77 С наступающим!\n\nВторая строка"), "отправлено");
  const m = t.vk.out().at(-1);
  assertEquals([Number(m.peer_ids), m.message], [CHAT, "С наступающим!\n\nВторая строка"]);
  assert(/^wall-\d+_77$/.test(m.attachment));
  await t.db.close();
});

Deno.test("служебное: «!состав» говорит, кто в беседе, и ничего туда не пишет", async () => {
  const t = await makeBot({ owner: OWNER } as any);
  t.vk.chatAdmins = [OWNER];
  t.vk.members = [{ id: 71 }];
  t.vk.reset();
  const r = await t.bot.lesson(CHAT, "!состав 71 72");
  assert(/бот админ/.test(r) && /71: здесь/.test(r) && /72: нет в беседе/.test(r), r);
  assertEquals(t.vk.out().length, 0);
  await t.db.close();
});
