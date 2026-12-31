// Новые команды бесед: кто привёл, топы по видам, вышедшие, «не трогать меня», родня, вопросы на скорость, музыка, копилка, витрина, мемы, перенос наград.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { Image, decode } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { kbPayloads, localAssets, makeBot } from "./harness.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { pairScore, period } from "../supabase/functions/eltar/guests.ts";
import { makeQuick } from "../supabase/functions/eltar/quick.ts";
import { awardRows, moveKind } from "../supabase/functions/eltar/moving.ts";
import { demotivator, fetchPhoto, meme, mirror, photoUrl, quoteCard, spoil, wedCard } from "../supabase/functions/eltar/memes.ts";

const CHAT = 2000000001, CHAT2 = 2000000005, OWNER = 900, ADMIN = 1, A = 10, B = 11, C = 12;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async () => {
  const t = await makeBot({ owner: OWNER, admins: [OWNER], start: Date.now() });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A, B, C]) await t.msg(u, "привет", { peer_id: CHAT });
  return t;
};
const say = (t: T, u: number, text: string, from?: number, x: any = {}) => t.msg(u, text, { peer_id: CHAT, ...(from ? { reply_message: { from_id: from, text: "x" } } : {}), ...x });
const to = (t: T, peer: number) => t.vk.out().filter((x: any) => Number(x.peer_id ?? x.peer_ids) === peer);
const last = (t: T) => t.vk.sent().at(-1) ?? "";
const btns = (t: T, k: string) => t.vk.calls.filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.a === "pk" && p.k === k)!;
/** Тексты без длинных тире и пропусков, кнопки помещаются. */
const tidy = (t: T) => {
  for (const c of t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method))) {
    assertNotMatch(String(c.params.message), /—|undefined|NaN|\[object/);
    const kb = c.params.keyboard && JSON.parse(JSON.stringify(c.params.keyboard));
    for (const r of kb?.buttons ?? []) if (r.length > 1) assert(rowFits(r), r.map((b: any) => b.action.label).join(" | "));
    if (kb?.inline) for (const r of kb.buttons) for (const b of r) assert(String(b.action.payload ?? "").length <= 255);
  }
};

Deno.test("кто привёл: приглашения, топ зазывал и список", async () => {
  const t = await make();
  for (const u of [21, 22]) await t.msg(A, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: u } });
  await t.msg(B, "", { peer_id: CHAT, action: { type: "chat_invite_user", member_id: 23 } });
  await t.msg(22, "", { peer_id: CHAT, action: { type: "chat_kick_user", member_id: 22 } });
  await say(t, C, "кто пригласил", 21);
  assertMatch(last(t), /Игрок21[\s\S]*позвал участник[\s\S]*Игрок10/);
  await say(t, C, "кто пригласил", B);
  assertMatch(last(t), /не знаю[\s\S]*Приглашений от этого участника: 1/);
  await say(t, C, "кого пригласил", A);
  assertMatch(last(t), /приглашённых 2, в беседе 1[\s\S]*🚪 \[id22\|Игрок22\]/);
  await say(t, C, "топ зазывал");
  assertMatch(last(t), /🥇 \[id10\|Игрок10\]: 2, остались 1\n🥈 \[id11\|Игрок11\]: 1/);
  await say(t, C, "топ зазывал ерунда");
  assertMatch(last(t), /Не понял срок/);
  tidy(t);
  await t.db.close();
});

Deno.test("сроки: слова, месяцы, даты", () => {
  const now = Date.UTC(2027, 0, 5, 12);
  const p = (s: string) => { const r = period(s, now); return r && [r.from, r.to]; };
  assertEquals(p("неделя"), ["2026-12-30", "2027-01-05"]);
  assertEquals(p("за 3 дня"), ["2027-01-03", "2027-01-05"]);
  assertEquals(p("декабрь"), ["2026-12-01", "2026-12-31"]);
  assertEquals(p("май"), ["2026-05-01", "2026-05-31"]);
  assertEquals(p("01.12-10.12"), ["2026-12-01", "2026-12-10"]);
  assertEquals(p("с 28.12 по 02.01"), ["2026-12-28", "2027-01-02"]);
  assertEquals(p("с 01.12"), ["2026-12-01", "2027-01-05"]);
  assertEquals(p("05.12.2026"), ["2026-12-05", "2026-12-05"]);
  assertEquals(p("котики"), null);
});

Deno.test("топы: голосовые, стикеры, кружки и мат; «актив неделя» остаётся прежним", async () => {
  const t = await make();
  for (let i = 0; i < 3; i++) await say(t, A, "", undefined, { attachments: [{ type: "audio_message" }] });
  await say(t, B, "", undefined, { attachments: [{ type: "sticker" }] });
  await say(t, B, "", undefined, { attachments: [{ type: "video_message" }] });
  await say(t, C, "ну бля");
  for (const [w, re] of [["топ голосовых", /Игрок10\]: 3 голосовых/], ["топ стикеров год", /Игрок11\]: 1 стикер/], ["топ кружков год", /Игрок11\]: 1 кружок/], ["топ мата год", /Игрок12\]: 1 сообщение/], ["топ сообщений год", /Игрок10\]: 4 сообщения/], ["топ стикеров 01.12.2020", /Пока никого/]] as [string, RegExp][]) {
    await say(t, C, w);
    assertMatch(last(t), re, w);
  }
  await say(t, C, "актив неделя");
  assertMatch(last(t), /АКТИВНОСТЬ БЕСЕДЫ ЗА НЕДЕЛЮ:/);
  await say(t, C, "актив 01.01-31.12");
  assertMatch(last(t), /Кто больше писал, (?:с |01\.01)/); // 1 января период с начала года это один день
  tidy(t);
  await t.db.close();
});

Deno.test("вышедшие: ранги и браки снимаются после кнопки, чужой не нажмёт", async () => {
  const t = await make();
  t.vk.members = [{ id: A }, { id: C }];
  await t.db.exec(`update eltar.chat_members set role = 2 where user_id in (${A}, ${B}); insert into eltar.marriages (peer_id, a, b) values (${CHAT}, ${A}, ${B})`);
  await say(t, ADMIN, "снять ранги вышедших");
  assertMatch(last(t), /\[id11\|Игрок11\], ранг 2/);
  assertNotMatch(last(t), /Игрок10/);
  const p = btns(t, "rank");
  await t.press(C, p, CHAT);
  assertEquals((await t.store.chatMember(CHAT, B)).role, 2);
  await t.press(ADMIN, p, CHAT);
  assertEquals([(await t.store.chatMember(CHAT, B)).role, (await t.store.chatMember(CHAT, A)).role], [0, 2]);
  await say(t, ADMIN, "развести вышедших");
  assertEquals((await t.store.marriages(CHAT)).length, 1);
  await t.press(ADMIN, btns(t, "wed"), CHAT);
  assertEquals((await t.store.marriages(CHAT)).length, 0);
  t.vk.botIsAdmin = false; // списка нет - никого не трогаем
  await say(t, ADMIN, "снять ранги вышедших");
  assertEquals((await t.store.chatMember(CHAT, A)).role, 2);
  tidy(t);
  await t.db.close();
});

Deno.test("не трогать меня: все, один человек, одно действие", async () => {
  const t = await make();
  await say(t, B, "не трогать меня", A);
  await say(t, A, "рп обнять", B);
  assertMatch(last(t), /просит не трогать/);
  await say(t, C, "рп обнять", B);
  assertNotMatch(last(t), /просит не трогать/);
  await say(t, B, "можно трогать меня");
  await say(t, B, "не трогать меня укусить");
  await say(t, A, "рп укусить", B);
  assertMatch(last(t), /просит не трогать/);
  await say(t, A, "рп обнять", B);
  assertNotMatch(last(t), /просит не трогать/);
  await say(t, B, "не трогать меня");
  await say(t, A, "цитата", undefined, { reply_message: { from_id: B, text: "умная мысль" } });
  assertMatch(last(t), /не цитировать/);
  await say(t, ADMIN, "наградить Душа", B);
  assertMatch(last(t), /не награждать/);
  await say(t, B, "мои запреты");
  assertMatch(last(t), /Вас не трогает никто[\s\S]*укусить/);
  await say(t, B, "можно трогать меня");
  await say(t, ADMIN, "наградить Душа", B);
  assertMatch(last(t), /получает награду/);
  tidy(t);
  await t.db.close();
});

Deno.test("совместимость не зависит от порядка; шутка 18+ слушается выключателя", async () => {
  assertEquals(pairScore(5, 9), pairScore(9, 5));
  const all = Array.from({ length: 2000 }, (_, i) => pairScore(1, i + 2));
  assert(Math.min(...all) < 5 && Math.max(...all) > 95);
  const t = await make();
  await say(t, A, "совместимость", B);
  assertMatch(last(t), new RegExp(`${pairScore(A, B)}%`));
  await say(t, A, "улучшить член");
  assertMatch(last(t), /теперь \d+ см/);
  await say(t, A, "улучшить член");
  assertMatch(last(t), /Следующая попытка через/);
  t.advance(5 * 3_600_000);
  await say(t, A, "улучшить член");
  await say(t, B, "топ членов");
  assertMatch(last(t), /🥇 \[id10\|Игрок10\]: \d+ см/);
  await say(t, A, "сбросить член");
  assertEquals((await t.store.chatMember(CHAT, A)).ext?.pn, undefined);
  await say(t, B, "рп 18 без меня");
  await say(t, B, "улучшить член");
  assertMatch(last(t), /просили не звать/);
  await say(t, ADMIN, "рп 18 выкл");
  await say(t, A, "улучшить член");
  assertMatch(last(t), /выключены/);
  tidy(t);
  await t.db.close();
});

Deno.test("родня: согласие, два родителя, круга нет, древо, 18+ и брак закрыты", async () => {
  const t = await make();
  await say(t, A, "усыновить", B);
  const y = btns(t, "y");
  await t.press(C, y, CHAT); // чужой
  assertEquals((await t.store.kin(CHAT, B)).par, []);
  await t.press(B, y, CHAT);
  assertEquals((await t.store.kin(CHAT, B)).par, [A]);
  await say(t, B, "удочерить", C);
  await t.press(C, btns(t, "y"), CHAT);
  await say(t, C, "усыновить", A); // внук не станет родителем деда
  await t.press(A, btns(t, "y"), CHAT);
  assertEquals((await t.store.kin(CHAT, A)).par, []);
  await say(t, B, "древо");
  assertMatch(last(t), /Родители\n\n?\s*\[id10[\s\S]*Дети\n\n?\s*\[id12/);
  await say(t, C, "древо");
  assertMatch(last(t), /Бабушки и дедушки/);
  await say(t, A, "рп стриптиз", B);
  assertMatch(last(t), /Вы родня/);
  await say(t, A, "брак", B);
  assertMatch(last(t), /Вы родня/);
  await say(t, A, "отпустить ребенка", B);
  assertEquals((await t.store.kin(CHAT, B)).par, []);
  await say(t, C, "сбежать из дома");
  assertMatch(last(t), /уходит из дома/);
  // просроченное согласие
  await say(t, A, "усыновить", B);
  const old = btns(t, "y");
  t.advance(11 * 60_000);
  await t.press(B, old, CHAT);
  assertEquals((await t.store.kin(CHAT, B)).par, []);
  tidy(t);
  await t.db.close();
});

Deno.test("вопрос на скорость: сам после N сообщений, ответ один раз, выключен по умолчанию", async () => {
  const t = await make(), qs = Array.from({ length: 300 }, () => makeQuick(Math.random));
  for (const q of qs) assert(q.q.length > 5 && q.a.length && q.a.every((x) => x && x === x.toLowerCase()), JSON.stringify(q));
  const asked = () => t.vk.sent().filter((x) => /Вопрос на скорость/.test(x)).length;
  for (let i = 0; i < 6; i++) await say(t, A, `слово номер ${i}`);
  assertEquals(asked(), 0);
  await t.store.chatExt(CHAT, { qq: 5 });
  for (let i = 0; i < 5; i++) await say(t, A, `ещё слово ${i}`);
  assertEquals(asked(), 1);
  const a = (await t.db.query<{ a: string[] }>("select a from eltar.chat_quick")).rows[0].a[0];
  await say(t, C, "совсем мимо");
  await say(t, B, a.toUpperCase());
  assertMatch(last(t), /Игрок11[\s\S]*быстрее всех[\s\S]*🎇/);
  await say(t, C, a);
  assertMatch(last(t), /Игрок11/); // второй раз не засчитан
  await say(t, C, "быстрый вопрос");
  assertEquals(asked(), 2);
  await say(t, C, "быстрый вопрос");
  assertMatch(last(t), /пару минут/);
  tidy(t);
  await t.db.close();
});

const song = (id: number, artist = "Группа", title = "Песня") => [{ type: "audio", audio: { owner_id: 5, id, artist, title } }] as any;
Deno.test("музыка: полка беседы, общая полка только по кнопке, убрать может принёсший", async () => {
  const t = await make();
  await say(t, A, "музыка");
  assertMatch(last(t), /Полка пока пустая/);
  await say(t, A, "", undefined, { attachments: song(1) });
  await say(t, B, "случайная песня");
  assertEquals(t.vk.last().attachment, "audio5_1");
  await say(t, B, "музыка");
  assertEquals(t.vk.last().attachment, "audio5_1");
  assertMatch(last(t), /^🎵 Музыка беседы\n\nНа полке 1 песня\n• Группа: Песня/);
  await t.msg(A, "", { attachments: song(2, "Тайна", "Дом") });
  assertEquals((await t.db.query("select 1 from eltar.chat_songs where peer_id = 0")).rows.length, 0);
  assertMatch(last(t), /Поставить на общую полку\?/);
  await t.press(A, btns(t, "put"));
  assertEquals((await t.db.query("select 1 from eltar.chat_songs where peer_id = 0")).rows.length, 1);
  await t.msg(C, "случайная песня");
  assertMatch(last(t), /Тайна: Дом[\s\S]*С общей полки/);
  assertNotMatch(last(t), /Игрок/);
  const del = btns(t, "del");
  await t.press(C, del);
  assertEquals((await t.db.query("select 1 from eltar.chat_songs")).rows.length, 2);
  await t.press(A, del);
  assertEquals((await t.db.query("select 1 from eltar.chat_songs")).rows.length, 1);
  await t.store.chatExt(CHAT, { mus: false });
  t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext);
  await say(t, A, "", undefined, { attachments: song(9) });
  assertEquals((await t.db.query("select 1 from eltar.chat_songs")).rows.length, 1);
  tidy(t);
  await t.db.close();
});

Deno.test("общая копилка: действие после «взять» работает в другой беседе; решает только владелец", async () => {
  const t = await make();
  await say(t, ADMIN, "рп создать подкинуть = (кто) подкидывает (кого) до потолка");
  await say(t, A, "рп в копилку подкинуть", undefined);
  assertEquals(to(t, OWNER).length, 0); // не автор и не админ
  await say(t, ADMIN, "рп в копилку подкинуть");
  assertMatch(String(to(t, OWNER).at(-1)!.message), /РП-действие в общую копилку[\s\S]*подкинуть/);
  const p = kbPayloads(to(t, OWNER).at(-1)!).find((x) => x.k === "y")!;
  await t.press(A, p);
  await t.msg(A, "рп подкинуть", { peer_id: CHAT2, reply_message: { from_id: B, text: "x" } });
  assertMatch(last(t), /Такого действия нет/);
  await t.press(OWNER, p);
  await t.msg(A, "рп подкинуть", { peer_id: CHAT2, reply_message: { from_id: B, text: "x" } });
  assertMatch(last(t), /подкидывает[\s\S]*до потолка/);
  await say(t, A, "рп общие");
  assertMatch(last(t), /🎭 подкинуть/);
  await t.msg(OWNER, `adm-снять ${p.i}`);
  await t.msg(A, "рп подкинуть", { peer_id: CHAT2, reply_message: { from_id: B, text: "x" } });
  assertMatch(last(t), /Такого действия нет/);
  tidy(t);
  await t.db.close();
});

/** Маленькое фото: левая половина красная, правая синяя. */
async function jpg(w = 300, h = 200): Promise<Uint8Array> {
  const i = new Image(w, h).fill(0xff0000ff);
  i.composite(new Image(w / 2, h).fill(0x0000ffff), w / 2, 0);
  return await i.encodeJPEG(95);
}
const PHOTO = "https://sun9-1.userapi.com/a.jpg";
const photo = (url = PHOTO) => [{ type: "photo", photo: { sizes: [{ url, width: 300, height: 200 }] } }] as any;
function net(): () => void {
  const back = localAssets(), inner = globalThis.fetch;
  globalThis.fetch = (async (i: any, o: any) => String(i) === PHOTO ? new Response(await jpg() as BodyInit) : inner(i, o)) as typeof fetch;
  return back;
}

Deno.test("картинки к РП: проверка, 18+ нельзя, выключатель", async () => {
  const back = net(), t = await make();
  try {
    await say(t, A, "рп картинка обнять", undefined, { attachments: photo() });
    const p = kbPayloads(to(t, OWNER).at(-1)!).find((x) => x.k === "y")!;
    assertMatch(String(to(t, OWNER).at(-1)!.attachment), /^photo/);
    await t.press(OWNER, p);
    const n = async () => { let k = 0; for (let i = 0; i < 20; i++) { await say(t, A, "рп обнять", B); if (t.vk.last().attachment) k++; } return k; };
    assert((await n()) > 3);
    await t.store.chatExt(CHAT, { rpic: false });
    t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext);
    assertEquals(await n(), 0);
    await say(t, A, "рп картинка стриптиз", undefined, { attachments: photo() });
    assertMatch(last(t), /18\+ картинки не беру/);
    await say(t, A, "рп картинка обнять");
    assertMatch(last(t), /где картинка/);
    tidy(t);
  } finally { back(); await t.db.close(); }
});

Deno.test("витрина: ставит админ, показываем после проверки, сама себе беседа не выпадает", async () => {
  const t = await make();
  await t.db.exec(`update eltar.chats set title = 'Кино и чай' where peer_id = ${CHAT}`);
  await say(t, A, "витрина вкл Уютные");
  assertEquals(to(t, OWNER).length, 0);
  await say(t, ADMIN, "витрина вкл Уютная беседа про кино");
  await t.msg(C, "витрина");
  assertMatch(last(t), /пока пусто/);
  const p = kbPayloads(to(t, OWNER).at(-1)!).find((x) => x.k === "y")!;
  await t.press(OWNER, p);
  await t.msg(C, "витрина");
  assertMatch(last(t), /Кино и чай[\s\S]*Уютная беседа про кино[\s\S]*4 человека/);
  assertMatch(JSON.stringify(t.vk.last().keyboard), /TESTLINK/);
  await t.press(C, btns(t, "bad"));
  await t.press(C, btns(t, "bad"));
  assertEquals(to(t, OWNER).filter((x: any) => /Жалоба на беседу/.test(x.message)).length, 1);
  await say(t, C, "витрина");
  assertMatch(last(t), /пока пусто/);
  await say(t, ADMIN, "витрина выкл");
  await t.msg(C, "витрина");
  assertMatch(last(t), /пока пусто/);
  tidy(t);
  await t.db.close();
});

Deno.test("рисование: мем, демотиватор, зеркало, порча, цитата, свидетельство", async () => {
  const back = localAssets();
  try {
    const b = await jpg(), size = async (x: Uint8Array) => { const i = await decode(x) as Image; return [i.width, i.height]; };
    assertEquals(await size(await meme(b, "Когда", "пришёл на работу в выходной")), [500, 333]);
    assertEquals((await size(await demotivator(b, "Опыт", "Его не купишь, зато можно отдать даром")))[0], 760);
    const m = await decode(await mirror(b)) as Image, [r] = Image.colorToRGBA(m.getPixelAt(20, 100));
    assert(r < 60); // слева теперь синее
    assertEquals(await size(await spoil(b)), [300, 200]);
    assertEquals(await size(await quoteCard({ text: "Утро добрым не бывает, но бывает кофе.", who: "Анна Речная", day: "24.12.2026", chat: "Кино и чай", face: null })), [1200, 720]);
    assertEquals(await size(await wedCard("Анна", "Олег", "14.02.2026", "313 дней вместе", "Кино и чай")), [1000, 700]);
  } finally { back(); }
});

Deno.test("мемы в беседе: фото из ответа, лимит, выключатель, чужие адреса не открываем", async () => {
  const back = net(), t = await make();
  try {
    assertEquals(photoUrl({ from_id: 1, peer_id: 1, reply_message: { from_id: 2, attachments: photo() } }), PHOTO);
    for (const bad of ["http://sun9-1.userapi.com/a.jpg", "https://userapi.com.evil.ru/a.jpg", "https://127.0.0.1/a", "нет"]) await fetchPhoto(bad).then(() => assert(false, bad), () => {});
    await say(t, A, "мем верх | низ", undefined, { reply_message: { from_id: B, text: "", attachments: photo() } });
    assertMatch(String(t.vk.last().attachment), /^photo/);
    const n = t.uploads.length, was = t.vk.out().length;
    await say(t, A, "мем"); // просто слово в разговоре
    assertEquals([t.uploads.length, t.vk.out().length], [n, was]);
    await say(t, A, "демотиватор Опыт | даром");
    assertMatch(last(t), /где фото/);
    await say(t, A, "цитата картинкой", undefined, { reply_message: { from_id: B, text: "умная мысль" } });
    assertEquals(t.uploads.length, n + 1);
    await say(t, A, "свидетельство");
    assertMatch(last(t), /Сначала свадьба/);
    await t.db.exec(`insert into eltar.marriages (peer_id, a, b, since) values (${CHAT}, ${A}, ${B}, '2026-12-08')`);
    await say(t, A, "свидетельство о браке");
    assertEquals(t.uploads.length, n + 2);
    await t.db.exec(`update eltar.chat_uses set n = 15 where user_id = ${A}`);
    await say(t, A, "отзеркалить", undefined, { attachments: photo() });
    assertMatch(last(t), /На сегодня ваши 15/);
    await t.store.chatExt(CHAT, { mem: false });
    t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext);
    await say(t, B, "отзеркалить", undefined, { attachments: photo() });
    assertMatch(last(t), /выключены/);
    tidy(t);
  } finally { back(); await t.db.close(); }
});

const LIST = `🏅 Награды участника [id${A}|Анна]:
1. 🎗 «За доброту» | 01.12.2026
2. 🥇 «Душа беседы», 3 степени, наградил [id${C}|Олег]
Награды участника [id${B}|Борис]:
• Лучший шутник
просто строка`;
Deno.test("переезд наград: разбор, перенос, повтор не двоит, отмена", async () => {
  assertEquals(moveKind(LIST), "award");
  assertEquals(awardRows(LIST).rows, [{ id: A, aw: [{ n: "За доброту", d: 1 }, { n: "Душа беседы", d: 3 }] }, { id: B, aw: [{ n: "Лучший шутник", d: 1 }] }]);
  const t = await make();
  await say(t, ADMIN, "наградить Старая", A);
  await say(t, ADMIN, "переезд");
  await t.msg(ADMIN, "", { fwd_messages: [{ from_id: -5, text: LIST }] });
  assertMatch(last(t), /Награды: 3, человек: 2/);
  await t.press(ADMIN, { a: "mv", k: "yes", c: CHAT });
  assertEquals((await t.store.chatMember(CHAT, A)).awards!.map((x) => x.n), ["Старая", "За доброту", "Душа беседы"]);
  const un = t.vk.calls.filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.a === "mv" && String(p.k).startsWith("un:"))!;
  await t.msg(ADMIN, "", { fwd_messages: [{ from_id: -5, text: LIST }] });
  await t.press(ADMIN, { a: "mv", k: "yes", c: CHAT });
  assertMatch(last(t), /уже есть/);
  await t.press(ADMIN, un);
  assertEquals((await t.store.chatMember(CHAT, A)).awards!.map((x) => x.n), ["Старая"]);
  assertEquals((await t.store.chatMember(CHAT, B)).awards, []);
  tidy(t);
  await t.db.close();
});

Deno.test("музыка: сами треки по пять на страницу, чужая песня пересылкой, поиск с опечатками и русским письмом", async () => {
  const t = await make();
  // deno-lint-ignore no-explicit-any
  const tune = (id: number, artist: string, title: string, rel = true) => [{ type: "audio", audio: { owner_id: 77, id, artist, title, ...(rel ? { release_audio_id: `-2001_${id}` } : {}) } }] as any;
  const all = [["Miyagi", "Captain"], ["Кино", "Группа крови"], ["Кино", "Пачка сигарет"], ["Linkin Park", "Numb"], ["Лев Лещенко", "Прощай"], ["Zivert", "Life"]];
  for (const [i, [a, b]] of all.entries()) await say(t, A, "", undefined, { conversation_message_id: 40 + i, attachments: tune(i + 1, a, b) });
  await say(t, A, "", undefined, { conversation_message_id: 77, attachments: tune(99, "Дворовая", "Наша", false) });
  t.vk.reset();
  await say(t, B, "музыка");
  let m = t.vk.last();
  assertMatch(m.message, /На полке 7 песен\nСтраница 1 из 2/);
  assertEquals(m.attachment, "audio-2001_6,audio-2001_5,audio-2001_4,audio-2001_3");
  assertEquals(JSON.parse(m.forward), { peer_id: CHAT, conversation_message_ids: [77] });
  await t.press(B, kbPayloads(m).filter((p) => p.k === "l")[1], CHAT);
  m = t.vk.last();
  assertMatch(m.message, /Страница 2 из 2/);
  assertEquals([m.attachment, m.forward], ["audio-2001_2,audio-2001_1", undefined]);
  const found: Record<string, string> = { "музыка кино": "audio-2001_3,audio-2001_2", "музыка мияги": "audio-2001_1", "найди песню линкин парк": "audio-2001_4", "музыка група крови": "audio-2001_2", "музыка лещенк": "audio-2001_5", "музыка живерт лайф": "" };
  for (const [q, a] of Object.entries(found)) if (a) { await say(t, B, q); assertEquals(t.vk.last().attachment, a, q); }
  await t.db.exec("delete from eltar.chat_songs where cmid <> 77");
  await say(t, B, "случайная песня");
  assertEquals([t.vk.last().attachment, JSON.parse(t.vk.last().forward).conversation_message_ids], [undefined, [77]]);
  await say(t, B, "музыка Моцарт");
  assertMatch(last(t), /не нашлось/);
  tidy(t);
  await t.db.close();
});
