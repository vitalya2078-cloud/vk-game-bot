import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { clash } from "../supabase/functions/eltar/circle.ts";
import { BOT, botMove, cardName, deal, type DurakState, loser, move, options, turnOf } from "../supabase/functions/eltar/durak.ts";
import { seedRng } from "../supabase/functions/eltar/riddles.ts";
import { jobOk, linkHit, parseJob } from "../supabase/functions/eltar/order.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_094, CHAT2 = 2_000_000_095, A = 741, B = 742, C = 743;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, u: number, text: string, to?: number, peer = CHAT) => t.msg(u, text, { peer_id: peer, ...(to ? { reply_message: { from_id: to } } : {}) });
const out = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send" || c.method === "messages.edit").at(-1)!.params as any;
const all = (t: T, n: number) => t.vk.calls.slice(n).filter((c) => c.method === "messages.send" || c.method === "messages.edit").map((c) => String(c.params.message ?? "")).join("\n---\n");
const snack = (t: T) => t.vk.last("messages.sendMessageEventAnswer")?.event_data?.text ?? "";
const admin = (t: T, u: number, peer = CHAT) => (t.vk.chatAdmins = [u], t.db.query("insert into eltar.chats (peer_id, admins, bot_admin, admins_ts) values ($2, jsonb_build_array($1::bigint), true, now()) on conflict (peer_id) do update set admins = excluded.admins, bot_admin = true, admins_ts = now()", [u, peer]));

Deno.test("ссылки по видам, расписание: разбор", () => {
  const on = { s: 1, g: 1, c: 1 } as const;
  assertEquals(linkHit("глянь https://example.com/x", on), "s");
  assertEquals(linkHit("глянь example.ru", { s: 1 }), "s");
  assertEquals(linkHit("vk.com/id5 и vk.ru/photo1", on), null);
  assertEquals(linkHit("вступай vk.com/club77", on), "g");
  assertEquals(linkHit("[club77|Бот] привет", on, 77), null);
  assertEquals(linkHit("[club78|Бот] привет", on, 77), "g");
  assertEquals(linkHit("https://vk.me/join/abc", on), "c");
  assertEquals(linkHit("https://vk.me/join/abc", { s: 1 }), null);
  assertEquals(linkHit("ну всё.Пока", on), null);
  const now = Date.parse("2026-12-24T10:00:00Z"); // 13:00 МСК
  assertEquals(new Date(parseJob("19:30 викторина", now)!.next).toISOString(), "2026-12-24T16:30:00.000Z");
  assertEquals(new Date(parseJob("09:00 викторина", now)!.next).toISOString(), "2026-12-25T06:00:00.000Z");
  assertEquals(parseJob("каждые 3ч набег", now), { next: now + 3 * 3_600_000, every: 180, cmd: "набег" });
  assertEquals(parseJob("каждый час набег", now)?.every, 60);
  assertEquals(parseJob("25:00 набег", now), null);
  for (const c of ["викторина", "Набег", "#правила", "созыв онлайн всем сюда", "напиши Доброе утро!", "ёлка"]) assert(jobOk(c), c);
  for (const c of ["бан [id1|x]", "казна раздать 5", "мут рандом", "кик вышедших", "подарить розу", "дуэль 100"]) assert(!jobOk(c), c);
});

Deno.test("порядок: запрет сайтов, лимиты, своё имя и знак", async () => {
  const t = await makeBot();
  await admin(t, A);
  await say(t, B, "запретить сайты");
  assertEquals((await t.store.chat(CHAT)).ext?.lb, undefined, "участнику нельзя");
  await say(t, A, "запретить сайты");
  t.vk.reset();
  await t.msg(B, "смотри https://example.com", { peer_id: CHAT, conversation_message_id: 7 });
  assert(t.vk.calls.some((c) => c.method === "messages.delete"));
  t.vk.reset();
  await t.msg(B, "смотри vk.com/id1", { peer_id: CHAT, conversation_message_id: 8 });
  assert(!t.vk.calls.some((c) => c.method === "messages.delete"));
  await say(t, A, "лимит кто герой 1");
  await say(t, B, "кто герой");
  await say(t, B, "кто герой");
  assertMatch(out(t).message, /на сегодня ваши 1 раз кончились/);
  await say(t, A, "лимит шанс 30м");
  await say(t, B, "шанс дождя");
  await say(t, B, "шанс снега");
  assertMatch(out(t).message, /раз в 30 мин. Ещё 30 мин/);
  await say(t, A, "снять лимит шанс");
  await say(t, B, "шанс снега");
  assertMatch(out(t).message, /%/);
  await say(t, A, "имя бота Мудрец");
  await say(t, A, "префикс ?");
  for (const w of ["Мудрец, моя карточка", "?моя карточка", "мудрец я"]) {
    await say(t, C, w);
    assertMatch(out(t).message, /📇/, w);
  }
  const n = t.vk.calls.length;
  await say(t, C, "мудрецы собрались");
  await say(t, C, "???");
  assertEquals(all(t, n), "");
  await t.db.close();
});

Deno.test("расписание и таймер: выполняются, чужих команд и бесед не касаются", async () => {
  const t = await makeBot();
  await admin(t, A);
  await say(t, B, "привет всем");
  await say(t, A, "расписание 09:00 бан");
  assertEquals((await t.store.jobs(CHAT)).length, 0);
  await say(t, A, "расписание каждые 2ч дом беседы");
  await say(t, A, "таймер 30м напиши Пора пить чай");
  const l = await t.store.jobs(CHAT);
  assertEquals(l.map((x) => x.every), [null, 120]);
  assertEquals(await t.bot.remindSweep(), 0, "ещё рано");
  await t.db.query("update eltar.chat_jobs set next = $1", [new Date(t.now() - 5 * 3_600_000)]);
  let n = t.vk.calls.length;
  assertEquals(await t.bot.remindSweep(), 2);
  assertMatch(all(t, n), /Пора пить чай/);
  assertMatch(all(t, n), /Дом беседы/);
  const left = await t.store.jobs(CHAT);
  assertEquals(left.length, 1, "разовое удалилось");
  assert(Date.parse(left[0].next) > t.now(), "пропуски не копятся");
  await say(t, A, `-расписание ${left[0].id}`);
  assertEquals((await t.store.jobs(CHAT)).length, 0);
  n = t.vk.calls.length;
  await t.bot.remindSweep();
  assertEquals(all(t, n), "");
  await t.db.close();
});

Deno.test("перенос настроек: код, права в обеих беседах, свои заметки целы; заметка по рангу", async () => {
  const t = await makeBot();
  await admin(t, A);
  await say(t, A, "+заметка устав Не шуметь");
  await say(t, A, "доступ к заметке устав 2");
  await say(t, B, "#устав");
  assertMatch(out(t).message, /открывает ранг 2/);
  await say(t, A, "#устав");
  assertMatch(out(t).message, /Не шуметь/);
  await say(t, A, "лимит викторина 5");
  await t.store.chatSet(CHAT, "rules", "Будьте добры");
  let n = t.vk.calls.length;
  await say(t, A, "скопировать настройки");
  const code = all(t, n).match(/вставить настройки (\d{6})/)![1];
  t.vk.chatAdmins = [B];
  await admin(t, B, CHAT2);
  await say(t, B, `вставить настройки ${code}`, undefined, CHAT2);
  assertEquals((await t.store.chat(CHAT2)).rules ?? null, null, "чужой код не работает");
  await admin(t, A, CHAT2);
  await t.store.note(CHAT2, "set", "устав", "Свой", A);
  n = t.vk.calls.length;
  await say(t, A, `вставить настройки ${code}`, undefined, CHAT2);
  assertMatch(all(t, n), /Лимиты команд: 0 → 1/);
  await t.press(A, { a: "tpl", k: "a", s: "k", g: "dpftr", c: CHAT2 }, A);
  const c = await t.store.chat(CHAT2);
  assertEquals(c.rules ?? null, null, "правила не переносим");
  assertEquals(c.ext?.lim, { викторина: { n: 5 } });
  assertEquals((await t.store.note(CHAT2, "get", "устав")).body, "Свой");
  await t.db.close();
});

Deno.test("вышедшие и тихони: список, чистка, кик; созыв выборочный", async () => {
  const t = await makeBot();
  await admin(t, A);
  for (const u of [A, B, C]) await say(t, u, "привет всем");
  await t.msg(C, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: C } });
  t.vk.wrote = new Map([[5, C], [6, B]]);
  await t.msg(A, "чистка вышедших", { peer_id: CHAT, conversation_message_id: 9 });
  assertEquals(String(t.vk.last("messages.delete").cmids), "5");
  await say(t, A, "кик вышедших");
  const p = kbPayloads(t.vk.out().filter((x) => /Вышли сами: 1/.test(x.message)).at(-1)!)[0];
  await t.press(A, p, CHAT);
  assertEquals(t.vk.last("messages.removeChatUser").member_id, C);
  const n = t.vk.calls.length;
  await say(t, A, "кик меньше 500");
  assertMatch(all(t, n), /Меньше 500 сообщений/);
  await t.db.close();
});

Deno.test("символы, график человека, график онлайна, топ бесед, прозвища, девиз и звание", async () => {
  const t = await makeBot();
  await admin(t, A);
  await say(t, B, "привет всем");
  await say(t, B, "символы");
  assertMatch(out(t).message, /🥇 .*\n\s+18 символов/);
  await say(t, B, "мой график");
  assertMatch(out(t).message, /две недели[\s\S]*Символов: \d+/);
  await say(t, B, "график онлайна");
  assertMatch(out(t).message, /Начинаю считать/);
  assertEquals(await t.bot.chat.order.sweepOnline(), 1);
  assertEquals(await t.bot.chat.order.sweepOnline(), 0, "раз в час");
  await t.store.onlinePut(CHAT, t.now() - 3_600_000, 4);
  await t.db.query("update eltar.chat_online set n = 2 where n < 0");
  await say(t, B, "график онлайна");
  assertMatch(out(t).message, /Больше всего: \d+ в \d\d:00/);
  for (const [w, r] of [["день", /за сегодня/], ["месяц", /за месяц/]] as const) {
    await say(t, B, `топ бесед ${w}`);
    assertMatch(out(t).message, r);
  }
  await say(t, B, "прозвище Гроза таверн");
  await say(t, B, "прозвища");
  assertMatch(out(t).message, /Гроза таверн: \[id742/);
  await say(t, B, "девиз Ни дня без чая");
  await say(t, A, "присвоить звание Хранитель чата", B);
  await say(t, B, "стата");
  assertMatch(out(t).message, /🎖 Хранитель чата\n🪶 «Ни дня без чая»/);
  await say(t, B, "девиз заходи на example.com");
  assertMatch(out(t).message, /без ругани и ссылок/);
  await t.db.close();
});

Deno.test("кружки: создать, вступить, выгнать, глава передаётся", async () => {
  const t = await makeBot();
  await say(t, A, "кружок создать Ночная смена");
  const p = kbPayloads(out(t))[0];
  await t.press(B, p, CHAT);
  await say(t, C, "кружок вступить ночная");
  assertEquals((await t.store.circleOf(CHAT, A))!.who, [A, B, C]);
  await say(t, B, "кружок выгнать", C);
  assertMatch(out(t).message, /только глава/);
  await say(t, A, "кружок выгнать", C);
  assertEquals((await t.store.circleOf(CHAT, C)), null);
  const n = t.vk.calls.length;
  await say(t, A, "кружок созыв Сбор у костра");
  assertMatch(all(t, n), /Сбор у костра\n\n\[id742/);
  await say(t, A, "кружок выйти");
  assertEquals((await t.store.circleOf(CHAT, B))!.owner, B);
  await say(t, B, "кружки");
  assertMatch(out(t).message, /Ночная смена\n\s+1 участник/);
  await say(t, B, "кружок распустить");
  assertEquals(await t.store.circles(CHAT), []);
  await t.db.close();
});

Deno.test("дуэль на мут: только по согласию, админов не трогаем", async () => {
  assertEquals([clash(0, 2), clash(2, 1), clash(1, 0), clash(0, 1), clash(1, 1)], [1, 1, 1, -1, 0]);
  const t = await makeBot();
  await admin(t, C);
  for (const u of [A, B]) await say(t, u, "привет всем");
  await say(t, A, "дуэль на мут 5м", C);
  assertMatch(out(t).message, /администратор беседы/);
  await say(t, A, "дуэль на мут 5м", B);
  const [yes] = kbPayloads(out(t)), go = (u: number, x: string) => t.press(u, { ...yes, x }, CHAT);
  await go(A, "y");
  assertMatch(snack(t), /Согласиться должен/);
  await go(B, "y");
  await go(C, "0");
  assertMatch(snack(t), /чужая дуэль/);
  await go(A, "0");
  assert(!out(t).message.includes("выпад\n"), "выбор не виден");
  await go(B, "0");
  assertMatch(out(t).message, /Ничья[\s\S]*раунд 2/);
  await go(A, "0");
  await go(B, "2");
  assertMatch(out(t).message, /Победа: \[id741[\s\S]*id742\|.*молчит 5 мин/);
  assert((await t.store.chatMember(CHAT, B)).muted_until);
  await t.db.close();
});

Deno.test("дурак: правила держатся на сотнях партий", () => {
  let draws = 0;
  for (let g = 0; g < 300; g++) {
    const rng = seedRng(g + 1), s: DurakState = deal([1, BOT], rng);
    let i = 0;
    for (; loser(s) === null && i < 500; i++) {
      const u = turnOf(s), total = s.d.length + s.h[1].length + s.h[BOT].length + s.tb.flat().length;
      assert(total <= 36);
      if (u === BOT) move(s, BOT, botMove(s));
      else {
        const o = options(s, 1), can = s.tb.length > 0 && s.tb.at(-1)!.length === 2, k = Math.floor(rng() * (o.length + 1));
        move(s, 1, o[k] ?? (can ? "done" : s.tb.length ? "take" : o[0]));
      }
    }
    assert(i < 500, `партия ${g} не кончилась`);
    if (loser(s) === 0) draws++;
  }
  assert(draws < 60);
  assertEquals([cardName(0), cardName(35)], ["6♠", "Т♥"]);
});

Deno.test("дурак в беседе и в личке: рука видна только своя", async () => {
  const t = await makeBot();
  await say(t, A, "дурак", B);
  assert(!t.vk.out().some((x) => /Подкидной/.test(x.message)), "ругань не запускает игру");
  await say(t, A, "Эль, дурак");
  const j = kbPayloads(out(t))[0];
  await t.press(B, j, CHAT);
  assertMatch(out(t).message, /Козырь: .*в колоде 24[\s\S]*карт 6[\s\S]*карт 6/);
  const at = Number(out(t).message.match(/Ходит \[id(\d+)/)![1]), other = at === A ? B : A, go = (u: number, x: string) => t.press(u, { ...j, x }, CHAT);
  await go(at, "c");
  assertMatch(snack(t), /^1\) \S+ .*6\) \S+$/);
  assert(snack(t).length <= 90);
  await go(other, "1");
  assertMatch(snack(t), /ход соперника/i);
  await go(C, "c");
  assertMatch(snack(t), /не за этим столом/);
  await go(at, "1");
  assertMatch(out(t).message, /На столе:\n.* ждёт ответа/);
  await go(other, "take");
  await go(at, "out");
  assertMatch(out(t).message, new RegExp(`Победа: \\[id${other}[\\s\\S]*В дураках: \\[id${at}`));
  await say(t, A, "дурак с Эль");
  assertMatch(out(t).message, /Подкидной дурак[\s\S]*Эль: карт/);
  await t.msg(A, "дурак");
  for (let i = 0; i < 200 && !/Победа|победили|В дураках|остаётся в дураках|Ничья/.test(out(t).message); i++) {
    const p = kbPayloads(out(t)).filter((x) => x.a === "dkS" && x.x !== "out");
    await t.press(A, p[0]);
  }
  assertMatch(out(t).message, /дураках|Ничья/);
  await t.db.close();
});

Deno.test("криптовалюты: курс и понятный отказ", async () => {
  const t = await makeBot();
  t.bot.chat.extra.fetchFn = () => Promise.reject(new Error("сеть"));
  await say(t, A, "крипта");
  assertMatch(out(t).message, /не загрузились/);
  t.bot.chat.extra.fetchFn = () => Promise.resolve(new Response(JSON.stringify({ bitcoin: { usd: 100000, rub: 9000000, usd_24h_change: -1.24 } })));
  await say(t, A, "курс биткоина");
  assertMatch(out(t).message, /Биткоин\n\s+100\s000 \$, 9\s000\s000 ₽ {2}▼ 1.2%/);
  await t.db.close();
});

Deno.test("короткие слова: созыв, модерация, отключённая команда не обходится", async () => {
  const t = await makeBot();
  await admin(t, A);
  t.vk.members = [{ id: B }, { id: C }];
  for (const u of [A, B, C]) await say(t, u, "привет всем");
  let n = t.vk.calls.length;
  await say(t, A, "калл Собираемся!");
  assertMatch(all(t, n), /созывает беседу:\nСобираемся!\n\n\[id742/);
  n = t.vk.calls.length;
  await say(t, B, "репорт ругается", C);
  assertMatch(all(t, n), /id742.*зовёт модерацию:\nругается\nСообщение: \[id743[^\n]*\n\n\[id741\|[^\]]*\]$/);
  await say(t, C, "позвать админов");
  assertMatch(out(t).message, /уже звали/);
  await say(t, B, "коротко");
  assertMatch(out(t).message, /Короткие слова[\s\S]*• викт: викторина/);
  await say(t, A, "отключить команду рулетка");
  n = t.vk.calls.length;
  await say(t, B, "рул");
  assertEquals(all(t, n), "");
  await say(t, A, "лимит викторина 1");
  await say(t, B, "викт");
  await say(t, B, "викт");
  assertMatch(out(t).message, /кончились/);
  n = t.vk.calls.length;
  await say(t, A, "кик собак", C);
  assert(!t.vk.calls.slice(n).some((c) => c.method === "messages.removeChatUser"), "того, кому ответили, не трогаем");
  await t.db.close();
});

Deno.test("переезд: закончить в тихом режиме, кнопка возвращает полный", async () => {
  const t = await makeBot();
  await admin(t, A);
  await t.press(A, { a: "mv", k: "quiet", c: CHAT });
  assertEquals((await t.store.chat(CHAT)).ext?.quiet, true);
  await t.press(A, { a: "mv", k: "end", c: CHAT });
  const loud = kbPayloads(out(t)).find((p) => p.k === "loud")!;
  await t.press(A, loud);
  assert(!(await t.store.chat(CHAT)).ext?.quiet);
  await t.press(A, { a: "mv", k: "end", c: CHAT });
  assert(!/тихом режиме/.test(out(t).message));
  await t.db.close();
});
