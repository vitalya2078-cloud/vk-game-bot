// Зеркало в Телеграме: события Телеграма ведёт тот же бот, а его ответы уходят в Bot API. Поддельный Телеграм строгий, как настоящий.
import { assert, assertEquals, assertMatch, assertNotMatch, assertRejects } from "jsr:@std/assert@1";
import { makeBot, makeDb } from "./harness.ts";
import { Net, NoVk, person, Tg, tgCall, TgError, tgUrl, vkClean } from "../supabase/functions/eltar/tg.ts";
import { TgIn } from "../supabase/functions/eltar/tgin.ts";
import { isChat, isTgChat, isTgUser } from "../supabase/functions/eltar/peers.ts";
import { createApp } from "../supabase/functions/eltar/app.ts";
import { FakeVk } from "./harness.ts";
import { sqlRpc, Store } from "../supabase/functions/eltar/store.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

const ME = { id: 7_000_000_001, login: "eltar_test_bot" }, G = -1_001_234_567_890;
// номер Вани нарочно совпадает со страницей ВК, номер Ани залезает в номера бесед
const VANYA = { id: 550304008, first_name: "Ваня", username: "vanya" }, ANYA = { id: 6_123_456_789, first_name: "Аня" };

class FakeTg {
  calls: { m: string; p: any; files?: Record<string, Uint8Array> }[] = [];
  id = 100;
  admins: any[] = [];
  /** сообщения с картинкой: текст под ними не поменять на обычный */
  shots = new Set<number>();
  fail: Record<string, TgError> = {};
  call = (m: string, params: any, files?: Record<string, Uint8Array>): Promise<any> => {
    const p = JSON.parse(JSON.stringify(params));
    this.calls.push({ m, p, files });
    if (this.fail[m]) { const e = this.fail[m]; delete this.fail[m]; return Promise.reject(e); }
    const text = p.text ?? p.caption ?? p.media?.caption, ents = p.entities ?? p.caption_entities ?? p.media?.caption_entities ?? [];
    if (m === "sendMessage" && !text) return Promise.reject(new TgError(400, "message text is empty"));
    if (text !== undefined) assert(text.length <= (p.text !== undefined ? 4096 : 1024), `длинно: ${text.length}`);
    for (const e of ents) { assert(e.length > 0 && e.offset >= 0 && e.offset + e.length <= text.length, `оформление мимо текста: ${JSON.stringify(e)}`); if (e.type === "text_link") assertMatch(e.url, /^(https?|tg):\/\//); }
    for (const b of (p.reply_markup?.inline_keyboard ?? []).flat()) {
      assert(b.text);
      assertEquals(["callback_data", "url"].filter((k) => b[k]).length, 1, JSON.stringify(b));
      if (b.callback_data) assert(new TextEncoder().encode(b.callback_data).length <= 64, b.callback_data);
    }
    if (m === "sendMessage" || m === "sendPhoto") {
      const id = ++this.id;
      if (m === "sendPhoto") this.shots.add(id);
      return Promise.resolve({ message_id: id, ...(m === "sendPhoto" ? { photo: [{ file_id: `F${id}` }] } : {}) });
    }
    if (m === "editMessageText" && this.shots.has(p.message_id)) return Promise.reject(new TgError(400, "Bad Request: there is no text in the message to edit"));
    if (m === "editMessageMedia") { this.shots.add(p.message_id); return Promise.resolve({ photo: [{ file_id: "E1" }] }); }
    if (m === "getMe") return Promise.resolve({ id: ME.id, username: ME.login });
    if (m === "getChatAdministrators") return Promise.resolve(this.admins);
    if (m === "getChat") return Promise.resolve({ invite_link: "https://t.me/+TEST" });
    if (/^(editMessageText|deleteMessages?|answerCallbackQuery|sendChatAction|banChatMember|unbanChatMember|leaveChat|(un)?pinChatMessage|setChatTitle|setWebhook|setMyCommands|setMyName|setMyDescription|setMyShortDescription|setMyProfilePhoto|forwardMessages)$/.test(m)) return Promise.resolve(true);
    return Promise.reject(new Error(`Телеграм не знает ${m}`));
  };
  said = () => this.calls.filter((c) => /^(sendMessage|sendPhoto|editMessage(Text|Media))$/.test(c.m));
  last = () => { const c = this.said().at(-1)!; return { ...c.p, m: c.m, text: c.p.text ?? c.p.caption ?? c.p.media?.caption }; };
  texts = () => this.said().map((c) => c.p.text ?? c.p.caption ?? c.p.media?.caption).join("\n---\n");
  reset() { this.calls = []; }
}

async function world(opts: Record<string, unknown> = {}) {
  const f = new FakeTg();
  let tg!: Tg;
  const t = await makeBot({ seed: 3, ...opts, tg: (store, vk) => new Net(new NoVk(vk), tg = new Tg(f.call, store, () => Promise.resolve(ME), () => Promise.resolve(777))) });
  const inn = new TgIn({ bot: t.bot, tg, store: t.store, me: () => Promise.resolve(ME), gid: () => Promise.resolve(777) });
  let n = 0; // номера сообщений в группе общие: и людей, и бота
  const chat = (c: number) => c > 0 ? { id: c, type: "private" } : { id: c, type: "supergroup", title: "Наша группа" };
  const post = (from: any, body: Record<string, unknown>, c = from.id) => { t.advance(4000); return inn.on({ update_id: ++n, message: { message_id: ++f.id, from, chat: chat(c), ...body } }); };
  const click = (from: any, b: any, c = from.id, message_id = f.id) => { t.advance(4000); return inn.on({ update_id: ++n, callback_query: { id: `q${n}`, from, data: b.callback_data, message: { message_id, chat: chat(c) } } }); };
  const button = (re: RegExp) => { for (const c of f.said().reverse()) for (const b of (c.p.reply_markup?.inline_keyboard ?? []).flat()) if (re.test(b.text)) return b; throw new Error(`нет кнопки ${re}: ${f.texts()}`); };
  return { ...t, f, tgc: tg, inn, post, click, button };
}

Deno.test("телеграм: номера людей и групп свои и не путаются с ВК", async () => {
  const t = await world(), ids = await t.tgc.in([person(VANYA), person(ANYA), { tg: G, chat: true, name: "Группа" }]);
  assert(isTgUser(ids.get(VANYA.id)!) && isTgUser(ids.get(ANYA.id)!) && !isChat(ids.get(ANYA.id)!));
  assert(isTgChat(ids.get(G)!) && isChat(ids.get(G)!));
  assertEquals((await t.db.query<{ x: boolean }>("select eltar.is_chat($1) x", [ids.get(G)])).rows[0].x, true);
  assertEquals((await t.tgc.in([person(VANYA)])).get(VANYA.id), ids.get(VANYA.id));
  // обычная группа стала супергруппой: беседа прежняя
  await t.tgc.moved(G, G - 5);
  assertEquals((await t.tgc.in([{ tg: G - 5, chat: true, name: "Группа" }])).get(G - 5), ids.get(G));
  await t.db.close();
});

Deno.test("телеграм: в личке герой создаётся и живёт, кнопки и нижние кнопки работают", async () => {
  const t = await world();
  await t.post(ANYA, { text: "/start" });
  assert(t.f.said().length, "молчит на /start");
  assertEquals(t.vk.calls.filter((c) => c.method !== "users.get"), [], "в ВК ничего не ушло");
  for (let i = 0; i < 8 && !(await t.db.query("select 1 from eltar_tg.players")).rows.length; i++) {
    const kb = t.f.last().reply_markup?.inline_keyboard?.flat() ?? [];
    const b = kb.find((x: any) => /Воин|Начать|Создать|выб|Выб|Стать|▶|Оставить|Да/i.test(x.text) && x.callback_data) ?? kb.find((x: any) => x.callback_data);
    if (!b) await t.post(ANYA, { text: "Анюта" });
    else await t.click(ANYA, b);
  }
  const p = (await t.db.query<{ id: number }>("select id from eltar_tg.players")).rows[0];
  assert(p && isTgUser(Number(p.id)), t.f.texts().slice(-600));
  t.f.reset();
  await t.post(ANYA, { text: "/menu" });
  assert(t.f.last().text.length > 10);
  // нижняя кнопка приходит обычным текстом
  const key = (await t.db.query<{ kb: Record<string, string> }>("select kb from eltar_tg.tg_ids where id = $1", [p.id])).rows[0].kb;
  assert(key && Object.keys(key).length > 1, "нижние кнопки запомнены");
  for (const label of Object.keys(key)) { t.f.reset(); t.advance(10_000); await t.post(ANYA, { text: label }); assert(t.f.said().length, `«${label}» молчит`); assertNotMatch(t.f.texts(), /уронил перо|Не знаю/, label); }
  await t.db.close();
});

Deno.test("телеграм: группа - бот входит, видит права, отвечает, исключает", async () => {
  const t = await world();
  t.f.admins = [{ status: "creator", user: ANYA }, { status: "administrator", user: { id: ME.id, is_bot: true } }];
  await t.post(ANYA, { new_chat_members: [{ id: ME.id, is_bot: true, first_name: "Эль" }] }, G);
  assert(t.f.said().length, "молчит при входе");
  for (const x of ["привет", "как вы тут"]) await t.post(VANYA, { text: x }, G);
  const peer = (await t.tgc.in([{ tg: G, chat: true, name: "Наша группа" }])).get(G)!, van = (await t.tgc.in([person(VANYA)])).get(VANYA.id)!;
  t.f.reset();
  await t.post(ANYA, { text: "/info@eltar_test_bot" }, G);
  const v = t.f.last();
  assertEquals(v.chat_id, G);
  assertMatch(v.text, /🏠 Наша группа/);
  assertMatch(v.text, /👥 Участников: 2/);
  assertMatch(v.text, /👑 Создатель: Аня/);
  assertNotMatch(v.text, /\[id|undefined|NaN/);
  await t.click(ANYA, t.button(/Модеры/), G);
  assert(t.f.calls.some((c) => c.m === "answerCallbackQuery"));
  t.f.reset();
  await t.post(ANYA, { text: "/top@other_bot" }, G);
  assertEquals(t.f.said().length, 0, "команда другому боту");
  // ответом на сообщение; номер Вани совпадает со страницей ВК - исключаем именно Ваню из Телеграма
  await t.post(ANYA, { text: "кик", reply_to_message: { message_id: 50, from: VANYA, text: "привет" } }, G);
  const ban = t.f.calls.find((c) => c.m === "banChatMember");
  assertEquals([ban?.p.chat_id, ban?.p.user_id], [G, VANYA.id], t.f.texts());
  assertEquals((await t.db.query("select 1 from eltar_tg.tg_members where chat = $1 and user_id = $2", [peer, van])).rows.length, 0);
  // упоминание с ником и без него
  t.f.reset();
  await t.post(VANYA, { text: "снова здесь" }, G);
  await t.post(ANYA, { text: "стата @vanya", entities: [{ type: "mention", offset: 6, length: 6 }] }, G);
  assertMatch(t.f.texts(), /Ваня/);
  await t.db.close();
});

Deno.test("телеграм: без прав бот это понимает, а в списках людей не дёргает", async () => {
  const t = await world();
  t.f.admins = [{ status: "creator", user: ANYA }];
  await t.post(ANYA, { new_chat_members: [{ id: ME.id, is_bot: true }] }, G);
  const peer = (await t.tgc.in([{ tg: G, chat: true }])).get(G)!;
  assertEquals((await t.store.chat(peer)).bot_admin, false);
  t.f.admins.push({ status: "administrator", user: { id: ME.id, is_bot: true } });
  await t.inn.on({ update_id: 9001, my_chat_member: { chat: { id: G, type: "supergroup", title: "Г" }, from: ANYA, old_chat_member: { status: "member" }, new_chat_member: { status: "administrator" } } });
  assertEquals((await t.store.chat(peer)).bot_admin, true, "права выдали - бот узнал сразу");
  const [a, v] = [...(await t.tgc.in([person(ANYA), person(VANYA)])).values()];
  const quiet = await t.tgc.text(`🏆 Топ\n\n1. [id${v}|Ваня]\n2. [id${a}|Аня]\n3. [id5|Олег]`, undefined, true);
  assertEquals(quiet.text, "🏆 Топ\n\n1. Ваня\n2. Аня\n3. Олег");
  assertEquals(quiet.ents.filter((e) => e.type === "text_link").map((e) => [quiet.text.slice(e.offset, e.offset + e.length), e.url]), [["Ваня", "https://t.me/vanya"], ["Олег", "https://vk.ru/id5"]]);
  const loud = await t.tgc.text(`[id${a}|Аня], вас зовут`, undefined, false);
  assert(loud.ents.some((e) => e.url === `tg://user?id=${ANYA.id}`));
  await t.db.close();
});

Deno.test("телеграм: ссылки на бота местные, оформление не съезжает", async () => {
  const t = await world();
  assertEquals(tgUrl("https://vk.me/club777?ref=r5-card", "b"), "https://t.me/b?start=r5-card");
  assertEquals(tgUrl(`https://vk.com/share.php?url=${encodeURIComponent("https://vk.me/club777?ref=r5")}`, "b"), `https://t.me/share/url?url=${encodeURIComponent("https://t.me/b?start=r5")}`);
  assertEquals(tgUrl("https://vk.com/eltarhroniks", "b"), "https://vk.com/eltarhroniks");
  const x = await t.tgc.text("Зовите: https://vk.me/club777?ref=r5 и [id5|Олег] рядом", undefined, true);
  assertMatch(x.text, /https:\/\/t\.me\/eltar_test_bot\?start=r5 и Олег рядом/);
  const e = x.ents.find((q) => q.url === "https://vk.ru/id5")!;
  assertEquals(x.text.slice(e.offset, e.offset + e.length), "Олег");
  assertEquals((await t.tgc.text("Создать своего: личка сообщества. Кто в сети, ВК не показывает. Группа ВК", undefined, true)).text, "Создать своего: личка бота. Кто в сети, Телеграм не показывает. Группа ВК");
  // в ВК человека из Телеграма зовём по имени: страницы у него там нет
  assertEquals(vkClean({ message: "[id1900000001|Аня] и [id5|Олег]" }).message, "Аня и [id5|Олег]");
  assertEquals((vkClean({ message: "Аня", format_data: { version: 1, items: [{ type: "url", offset: 0, length: 3, url: "https://vk.ru/id1900000001" }, { type: "bold", offset: 0, length: 3 }] } }).format_data as any).items.length, 1);
  await t.db.close();
});

Deno.test("телеграм: длинные кнопки, картинки, правка экрана под картинкой, ошибки", async () => {
  const t = await world(), a = (await t.tgc.in([person(ANYA)])).get(ANYA.id)!, net = new Net(t.vk, t.tgc);
  const payload = JSON.stringify({ a: "cmA", long: "ж".repeat(60) });
  const kb = { inline: true, buttons: [[{ action: { type: "callback", label: "Длинная", payload }, color: "positive" }]] };
  await net.call("messages.send", { peer_id: a, message: "Экран", keyboard: kb });
  const b = t.f.last().reply_markup.inline_keyboard[0][0];
  assertEquals(b.style, "success");
  assertEquals(await t.tgc.payload(b.callback_data), payload);
  // картинка: первый раз уходит файлом, потом - по номеру Телеграма
  const pic = net.photo(a, new Uint8Array([1, 2, 3]))!;
  await net.call("messages.send", { peer_id: a, message: "С картинкой", attachment: pic });
  assert(t.f.calls.at(-1)!.files?.pic);
  const shot = t.f.id;
  await net.call("messages.send", { peer_id: a, message: "Ещё раз", attachment: pic });
  assertEquals([t.f.last().photo, t.f.calls.at(-1)!.files], [`F${shot}`, undefined]);
  // экран без картинки поверх экрана с картинкой: новый внизу, старый исчез, а правка по старому номеру находит новый
  t.f.reset();
  await net.call("messages.edit", { peer_id: a, conversation_message_id: shot, message: "Просто текст" });
  assertEquals(t.f.calls.map((c) => c.m), ["editMessageText", "sendMessage", "deleteMessage"]);
  await net.call("messages.edit", { peer_id: a, conversation_message_id: shot, message: "Дальше" });
  assertEquals(t.f.last().message_id, t.f.id);
  // длинный текст с картинкой
  await net.call("messages.send", { peer_id: a, message: "я".repeat(3000), attachment: pic });
  assertEquals(t.f.calls.slice(-2).map((c) => c.m), ["sendPhoto", "sendMessage"]);
  t.f.fail.sendMessage = new TgError(403, "Forbidden: bot was blocked by the user");
  await assertRejects(() => net.call("messages.send", { peer_id: a, message: "x" }), Error, "VK 901");
  t.f.fail.sendMessage = new TgError(429, "Too Many Requests", 40);
  await assertRejects(() => net.call("messages.send", { peer_id: a, message: "x" }), Error, "VK 9:");
  // рассылка на обе сети одним вызовом
  t.f.reset(); t.vk.reset();
  const r = await net.call<any[]>("messages.send", { peer_ids: `5,${a}`, message: "Всем" });
  assertEquals([r.length, t.vk.sent().length, t.f.said().length], [2, 1, 1]);
  await t.db.close();
});

Deno.test("телеграм: вход только с секретом, повтор не обрабатываем, без ключа зеркала нет", async () => {
  const { db, store } = await makeDb("eltar_tg"), f = new FakeTg(), vk = new FakeVk();
  const o = { token: "t", dbUrl: "", selfUrl: "https://x/eltar", pool: 1, store, vk };
  const off = createApp(o);
  assertMatch(await (await off.handle(new Request("https://x/eltar/tg", { method: "POST", body: "{}" }))).text(), /не подключён/);
  const app = createApp({ ...o, tg: f.call });
  assertMatch(await (await app.handle(new Request("https://x/eltar/tg?setup=1"))).text(), /подключён: @eltar_test_bot/);
  const hook = f.calls.find((c) => c.m === "setWebhook")!.p;
  assertEquals(hook.url, "https://x/eltar/tg");
  for (const c of f.calls.filter((x) => x.m === "setMyCommands").flatMap((x) => x.p.commands)) assertMatch(c.command, /^[a-z0-9_]{1,32}$/);
  const send = (secret: string) => app.handle(new Request("https://x/eltar/tg", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify({ update_id: 1, message: { message_id: 1, from: ANYA, chat: { id: ANYA.id, type: "private" }, text: "/start" } }) }));
  assertEquals((await send("чужой".length ? "bad" : "")).status, 403);
  f.reset();
  assertEquals((await send(hook.secret_token)).status, 200);
  const n = f.said().length;
  assert(n > 0);
  await send(hook.secret_token);
  assertEquals(f.said().length, n, "повтор события");
  await off.close(); await app.close(); await db.close();
});

Deno.test("телеграм: лицо бота ставится один раз и влезает в пределы Телеграма", async () => {
  const { db, store } = await makeDb("eltar_tg"), f = new FakeTg(), real = globalThis.fetch;
  const app = createApp({ token: "t", dbUrl: "", selfUrl: "https://x/eltar", pool: 1, store, vk: new FakeVk(), tg: f.call });
  globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array([255, 216])));
  const go = async () => await (await app.handle(new Request("https://x/eltar/tg?face=1"))).text();
  try {
    f.fail.setMyName = new TgError(429, "Too Many Requests", 60);
    assertMatch(await go(), /ошибка/);
    assertMatch(await go(), /поставлено/);
    const p = (m: string) => f.calls.findLast((c) => c.m === m)!;
    assertEquals(p("setMyName").p.name, "Хроники Эльтара");
    assert(p("setMyDescription").p.description.length <= 512 && p("setMyShortDescription").p.short_description.length <= 120);
    assert(p("setMyProfilePhoto").files?.pic.length);
    f.reset();
    assertMatch(await go(), /уже стоит/);
    assertEquals(f.calls.length, 0);
  } finally { globalThis.fetch = real; }
  await app.close(); await db.close();
});

Deno.test("телеграм: свой мир - герои, топы, конкурс и группы не смешиваются с ВК", async () => {
  const t = await world(), me = (await t.tgc.in([person(VANYA)])).get(VANYA.id)!;
  const vk = new Store(sqlRpc(async (q) => (await t.db.query<{ r: unknown }>(q)).rows));
  // в ВК уже есть люди: первый герой, первопроходец и беседа
  await vk.createPlayer(5, "Вкшник", "mage", 100, newPlayerData(t.now()) as any); await vk.pioneer(5, 10); await vk.chat(2_000_000_001);
  await t.store.createPlayer(me, "Тгшник", "mage", 100, newPlayerData(t.now()) as any);
  assertEquals((await t.store.getPlayer(me))!.num, 1, "номера героев свои");
  assertEquals(await t.store.pioneer(me, 10), 1, "места в конкурсе свои");
  assertEquals([(await t.store.top("level", 10)).map((x) => x.name), (await vk.top("level", 10)).map((x) => x.name)], [["Тгшник"], ["Вкшник"]]);
  assertEquals([await vk.getPlayer(me), await t.store.getPlayer(5)], [null, null]);
  await t.store.kvSet("owner_id", String(me)); await t.store.kvSet("x", "тг");
  assertEquals([await t.bot.ownerIdFn(), await vk.kvGet("x"), await vk.kvGet("owner_id")], [me, null, null]);
  // управление из Телеграма открывается хозяину и никому больше
  await t.post(ANYA, { text: "/start" }); await t.post(VANYA, { text: "/start" });
  t.f.reset(); await t.post(VANYA, { text: "пульт" });
  assertMatch(t.f.texts(), /Пульт/);
  const b = t.button(/./);
  t.f.reset(); await t.click(ANYA, { callback_data: b.callback_data });
  assert(t.f.calls.some((c) => /хозяина|владельца/i.test(JSON.stringify(c.p))), "чужому пульт не открылся");
  // расписание проходит целиком и ВК не касается
  t.vk.reset(); t.advance(86_400_000);
  assert(!/ошибка/.test(await t.bot.tick()), "расписание без ошибок");
  assertEquals(t.vk.calls.map((c) => c.method).filter((m) => m !== "groups.getById"), []);
  assertEquals((await t.db.query<{ n: number }>("select count(*)::int n from eltar.players")).rows[0].n, 1, "в мир ВК ничего не добавилось");
  await t.db.close();
});

Deno.test("мир Телеграма устроен как мир ВК и ни одна его функция не ходит в чужой", async () => {
  const { db } = await makeDb(), q = async (s: string) => (await db.query<any>(s)).rows;
  const shape = (n: string) => q(`select c.relname t, string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || a.attnotnull || coalesce(replace(pg_get_expr(d.adbin, d.adrelid), 'eltar_tg', 'eltar'), ''), ',' order by a.attname) c, c.relrowsecurity r
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relnamespace = '${n}'::regnamespace and c.relkind in ('r', 'v') group by 1, 3 order by 1`);
  assertEquals(await shape("eltar_tg"), await shape("eltar"), "таблицы разошлись: в конец новой миграции нужна строка select eltar.mirror();");
  const fns = (n: string, skip: string) => q(`select replace(pg_get_functiondef(oid), 'eltar_tg', 'eltar') f from pg_proc where pronamespace = '${n}'::regnamespace and proname <> '${skip}' order by 1`);
  assertEquals(await fns("eltar_tg", "re"), await fns("eltar", "mirror"), "функции разошлись: в конец новой миграции нужна строка select eltar.mirror();");
  assertEquals(await q("select proname from pg_proc where pronamespace = 'eltar_tg'::regnamespace and proname <> 're' and pg_get_functiondef(oid) ~ '\\meltar\\M'"), []);
  assertEquals(await q("select conname from pg_constraint where connamespace = 'eltar_tg'::regnamespace and pg_get_constraintdef(oid) ~ '\\meltar\\M'"), []);
  assertEquals((await q("select count(*)::int n from eltar_tg.players"))[0].n, 0);
  // повторная сверка ничего не меняет, а новый столбец и новая функция доезжают
  assertEquals((await q("select eltar.mirror() r"))[0].r, "обновлено: 0");
  await db.exec("alter table eltar.players add column zz integer not null default 7; create function eltar.g_zz() returns integer language sql set search_path = eltar as 'select max(zz) from players'; insert into eltar_tg.players (id, name, cls, data) values (1900000001, 'Т', 'mage', '{}')");
  assertEquals((await q("select eltar.mirror() r"))[0].r, "обновлено: 2");
  assertEquals((await q("select eltar_tg.g_zz() z, eltar.g_zz() v"))[0], { z: 7, v: null });
  await db.close();
});

Deno.test("первопроходцы: скрытого героя в списке нет, места остальных и остаток прежние", async () => {
  const t = await makeBot({ named: true });
  for (const [id, name] of [[1, "Первый"], [2, "Второй"]] as const) { await t.store.createPlayer(id, name, "mage", 100, newPlayerData(t.now()) as any); await t.db.query("insert into eltar.pioneers (player_id, rank) values ($1, $2)", [id, id]); }
  await t.db.query("insert into eltar.ghosts values (1)");
  t.vk.reset(); await t.msg(2, "конкурс");
  const x = t.vk.sent().join("\n");
  assertMatch(x, /2\. .*Второй/); assertNotMatch(x, /Первый(?!х)/); assertMatch(x, /Осталось мест: \d*8\b/);
  await t.db.close();
});

Deno.test("телеграм: ключ не попадает в текст ошибки", async () => {
  const e = await tgCall("123:SECRET", "http://127.0.0.1:1")("getMe", {}).then(() => null, (x) => x as Error);
  assert(e && !`${e.message} ${e.stack} ${(e as any).cause ?? ""}`.includes("SECRET"));
});
