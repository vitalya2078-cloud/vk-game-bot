// Болтливый Эль, стулья, «найди дома», грамоты, фотоэффекты, обида, гороскоп, статья дня, QR и рифмы.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import jsQR from "npm:jsqr@1.4.0";
import { kbPayloads, localAssets, makeBot } from "./harness.ts";
import { babble, cleanPhrase } from "../supabase/functions/eltar/phrases.ts";
import { article, horoscope, qrOnPhoto, qrPic, rhymes, signOf, ZODIAC } from "../supabase/functions/eltar/jokes.ts";
import { effect, gramCard, GRAMS } from "../supabase/functions/eltar/memes.ts";
import { THINGS } from "../supabase/functions/eltar/halls.ts";
import { seedRng } from "../supabase/functions/eltar/riddles.ts";
import { OPTS } from "../supabase/functions/eltar/options.ts";

const CHAT = 2000000001, ADMIN = 1, A = 10, B = 11, C = 12, D = 13;
type T = Awaited<ReturnType<typeof makeBot>>;
const make = async () => {
  const t = await makeBot({ owner: 900, start: Date.now() });
  t.vk.chatAdmins = [ADMIN];
  for (const u of [ADMIN, A, B, C, D]) await t.msg(u, "привет", { peer_id: CHAT });
  return t;
};
const say = (t: T, u: number, text: string, from?: number, x: Record<string, unknown> = {}) => t.msg(u, text, { peer_id: CHAT, ...(from ? { reply_message: { from_id: from, text: "x" } } : {}), ...x });
const last = (t: T) => t.vk.sent().at(-1) ?? "";
const btn = (t: T, k: string) => t.vk.calls.filter((c) => c.params.keyboard).toReversed().flatMap((c) => kbPayloads(c.params)).find((p) => p.a === "pk" && p.k === k)!;
const snack = (t: T) => JSON.stringify(t.vk.calls.filter((c) => /sendMessageEventAnswer/.test(c.method)).at(-1)?.params ?? "");
const ext = async (t: T, x: any) => { await t.store.chatExt(CHAT, x); t.bot.chat.extra.remember(CHAT, (await t.store.chat(CHAT)).ext); };
const tidy = (t: T) => {
  for (const c of t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method))) assertNotMatch(String(c.params.message), /—| - |undefined|NaN|\[object/);
};

Deno.test("фразы: имена, ссылки, телефоны и мат не запоминаем", () => {
  for (const s of ["Пойдём завтра гулять в парк", "а у нас опять дождь, представляете", "Ну всё. Теперь точно спать"]) assert(cleanPhrase(s), s);
  for (const s of ["привет Маша как дела", "Саша, ты где", "живу на улице Ленина", "мой номер 89991234567", "позвони 8 999 123 45 67", "смотри vk.com/abc тут", "зайди на сайт.рф сейчас", "[id1|Аня] привет тебе", "да", "ну бля что такое", "карта 1234 5678 9012"]) assertEquals(cleanPhrase(s), null, s);
});
Deno.test("болтовня: своя фраза, не повтор чужой, без тире", () => {
  const l = ["кот опять съел мой ужин", "мой ужин был очень вкусный", "вчера кот был на крыше", "на крыше нашли старый зонт", "старый зонт никому не нужен"], r = seedRng(5);
  for (let i = 0; i < 200; i++) {
    const s = babble(l, r);
    assert(s.length > 3 && !l.includes(s.toLowerCase()), s);
    assertNotMatch(s, /undefined| - /);
  }
  assert(babble(["один два", "три четыре"], r).length > 3);
});

Deno.test("болтливый Эль: выключен, пока не попросят; учится, говорит, забывает", async () => {
  const back = localAssets(), t = await make(), rows = async () => (await t.db.query<{ body: string }>("select body from eltar.chat_phrases order by id")).rows.map((x) => x.body);
  try {
    await say(t, A, "сегодня очень хороший день");
    assertEquals(await rows(), []);
    await say(t, A, "сболтни");
    assertMatch(last(t), /не болтает/);
    const o = OPTS.say, x = { peer: CHAT, u: ADMIN, c: await t.store.chat(CHAT), chat: t.bot.chat, store: t.store, say: (p: number, v: any) => t.bot.chat.say(p, v.text) } as any;
    await o.set(x, "30");
    assertMatch(last(t), /не запоминай меня/);
    await say(t, B, "не запоминай меня");
    await say(t, B, "секрет который нельзя помнить");
    await say(t, A, "Эль, помощь");
    assertEquals(await rows(), []);
    await say(t, A, "сболтни");
    assertMatch(last(t), /Пока слушаю/);
    const n0 = t.vk.sent().length, W = ["кот", "дом", "чай", "снег", "мост", "суп"];
    for (let i = 0; i < 31; i++) await say(t, A, `${W[i % 6]} и ${W[(i * 5 + 1) % 6]} номер ${i} на столе`);
    const own = t.vk.sent().slice(n0);
    assertEquals(own.length, 1, own.join("\n"));
    assertEquals((await rows()).length, 31);
    t.advance(120_000);
    await say(t, C, "сболтни");
    assertMatch(last(t), /^💬 \S+/);
    await say(t, C, "мем беседы");
    assertMatch(String(t.vk.last().attachment), /^photo/);
    await say(t, C, "забудь всё");
    assertEquals((await rows()).length, 31);
    await say(t, ADMIN, "забудь всё");
    assertEquals(await rows(), []);
    await say(t, A, "снова говорим о погоде");
    await o.set({ ...x, c: await t.store.chat(CHAT) }, "0");
    assertEquals(await rows(), []);
    tidy(t);
  } finally { back(); await t.db.close(); }
});
Deno.test("база помнит последние 500 фраз", async () => {
  const t = await make();
  await ext(t, { say: 200 });
  await t.db.exec(`insert into eltar.chat_phrases (peer_id, body) select ${CHAT}, 'фраза ' || g from generate_series(1, 520) g`);
  await say(t, A, "самая новая фраза беседы");
  const r = (await t.db.query<{ n: number; b: boolean }>("select count(*)::int n, bool_or(body = 'самая новая фраза беседы') b from eltar.chat_phrases")).rows[0];
  assertEquals([r.n, r.b], [500, true]);
  await t.db.close();
});

/** Игра без настоящих ожиданий: шаги открываем руками. */
function manual(t: T) {
  const h = t.bot.chat.halls!, gates: (() => void)[] = [], jobs: Promise<unknown>[] = [];
  h.wait = (ms) => new Promise((r) => gates.push(() => { t.advance(ms); r(); }));
  h.bg = (j) => { jobs.push(j); };
  const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 2)); };
  return { settle, step: async () => { await settle(); gates.shift()!(); await settle(); }, gates };
}
Deno.test("стулья: сбор, фальстарт, вылет, победитель", async () => {
  const t = await make(), g = manual(t);
  await say(t, A, "стулья");
  const inn = btn(t, "in"), go = btn(t, "go");
  await t.press(A, go, CHAT);
  assertMatch(snack(t), /хотя бы 3/);
  for (const u of [B, C]) await t.press(u, inn, CHAT);
  await t.press(D, go, CHAT);
  assertMatch(snack(t), /те, кто играет/);
  await t.press(A, go, CHAT);
  assertMatch(last(t), /Музыка играет[\s\S]*Игроков: 3, стульев: 2/);
  await t.press(A, btn(t, "sit"), CHAT);
  assertMatch(snack(t), /Рано/);
  await g.step(); // музыка стихла
  assertMatch(last(t), /Тишина/);
  const s1 = btn(t, "sit");
  await t.press(D, s1, CHAT);
  assertMatch(snack(t), /не в игре/);
  await t.press(A, s1, CHAT); // встаёт на ноги
  await t.press(B, s1, CHAT);
  await t.press(C, s1, CHAT);
  assertMatch(last(t), /Без стула:\n• Игрок10[\s\S]*Игроков: 2, стульев: 1/);
  await g.step(); // прошлый круг дождался опоздавших и молча вышел
  await t.press(A, s1, CHAT);
  assertMatch(snack(t), /круг уже закончился/);
  await g.step();
  assertMatch(last(t), /Тишина/);
  await t.press(C, btn(t, "sit"), CHAT);
  assertMatch(last(t), /Последний стул[\s\S]*Игрок12[\s\S]*🎇[\s\S]*• Игрок11\n• Игрок10/);
  await g.step();
  assertEquals(await t.store.tblGet(CHAT, "chair"), null);
  tidy(t);
  await t.db.close();
});
Deno.test("стулья: никто не сел; сервер уснул, тишину объявит нажатие; брошенный сбор закрывает расписание", async () => {
  const t = await make(), g = manual(t);
  const start = async () => { await say(t, A, "стулья"); for (const u of [B, C]) await t.press(u, btn(t, "in"), CHAT); await t.press(A, btn(t, "go"), CHAT); };
  await start();
  await g.step(); await g.step();
  assertMatch(last(t), /Никто не сел/);
  await start();
  await g.settle(); g.gates.length = 0; // копия бота погибла
  t.advance(20_000);
  await t.press(A, btn(t, "sit"), CHAT);
  assert(t.vk.sent().some((x) => /Тишина/.test(x)));
  assertMatch(snack(t), /Сели/);
  await t.press(B, btn(t, "sit"), CHAT);
  assertMatch(last(t), /Без стула:\n• Игрок12/);
  t.advance(4 * 60_000);
  await t.bot.chatlife.tick();
  assertMatch(last(t), /Музыканты разошлись/);
  tidy(t);
  await t.db.close();
});

const pic = (id: number, date = 0) => ({ attachments: [{ type: "photo", photo: { owner_id: 5, id, date, sizes: [] } }] });
Deno.test("найди дома: фото, голоса против, повтор и старое фото, итог", async () => {
  assert(THINGS.length > 45 && THINGS.every((x) => x.length > 3 && x.length < 60));
  const t = await make();
  await say(t, A, "", undefined, pic(1));
  assertEquals(t.vk.sent().filter((x) => /находит/.test(x)).length, 0);
  await say(t, A, "найди дома");
  assertMatch(last(t), /Ищем: /);
  t.advance(35_000);
  await say(t, B, "", undefined, pic(2));
  assertMatch(last(t), /Игрок11 находит[\s\S]*1\. Игрок11, 35 с/);
  await say(t, C, "", undefined, pic(2)); // чужое фото
  await say(t, B, "", undefined, pic(3)); // второй раз
  assertEquals((await t.store.tblGet<any>(CHAT, "find"))!.state.f.length, 1);
  await say(t, C, "", undefined, pic(4, 1000));
  assertMatch(last(t), /до начала игры/);
  await say(t, C, "", undefined, pic(5));
  const no = kbPayloads(t.vk.calls.filter((c) => c.params.keyboard).at(-1)!.params).filter((p) => p.k === "no")[1];
  await t.press(C, no, CHAT);
  assertMatch(snack(t), /Свою находку/);
  await t.press(A, no, CHAT); await t.press(A, no, CHAT);
  assertMatch(snack(t), /уже здесь/);
  await t.press(B, no, CHAT);
  assertMatch(last(t), /2\. Игрок12[^\n]*не засчитано/);
  await t.press(D, btn(t, "fend"), CHAT);
  assertMatch(snack(t), /Итог подводит/);
  await t.press(A, btn(t, "fend"), CHAT);
  assertMatch(last(t), /итог[\s\S]*🥇 [^\n]*Игрок11[^\n]*🎇/);
  assertNotMatch(last(t), /Игрок12/);
  assertEquals((await t.store.chat(CHAT)).ext?.fd, undefined);
  await say(t, A, "найди вещь");
  t.advance(11 * 60_000);
  await t.bot.chatlife.tick();
  assertMatch(last(t), /Никто не нашёл/);
  tidy(t);
  await t.db.close();
});

Deno.test("грамоты: по слову, своя, запрет наград; фотоэффекты", async () => {
  const back = localAssets(), t = await make();
  try {
    await say(t, A, "грамота лентяя", B);
    assertMatch(String(t.vk.last().attachment), /^photo/);
    const n = t.uploads.length;
    await say(t, A, "грамота за лучший борщ", B);
    await say(t, A, "диплом другу", B);
    assertEquals(t.uploads.length, n + 2);
    await say(t, A, "грамота дружбы");
    assertMatch(last(t), /Кому/);
    const k = t.vk.sent().length;
    await say(t, A, "диплом защитил наконец");
    await say(t, A, "негатив");
    assertEquals(t.vk.sent().length, k);
    await say(t, A, "фото негатив");
    assertMatch(last(t), /где фото/);
    await say(t, B, "не трогать меня");
    await say(t, A, "грамота сони", B);
    assertMatch(last(t), /не награждать/);
    await say(t, A, "грамоты");
    assertMatch(last(t), /грамота душнилы/);
    tidy(t);
    for (const [a, b] of Object.values(GRAMS)) assert(a.length < 34 && b.length < 90);
    const i = await decode(await gramCard("Грамота гения беседы", "Анна", "за всё", "24.12.2026", "Кино")) as Image;
    assertEquals(i.width, 900);
  } finally { back(); await t.db.close(); }
});
Deno.test("эффекты меняют точки как надо", async () => {
  const img = new Image(320, 200).fill(0xc81e1eff), b = await img.encodeJPEG(95), at = async (x: Uint8Array) => Image.colorToRGBA((await decode(x) as Image).getPixelAt(160, 100));
  const [r, g, bl] = await at(await effect(b, "bw"));
  assert(Math.abs(r - g) < 6 && Math.abs(g - bl) < 6);
  const n = await at(await effect(b, "neg"));
  assert(n[0] < 75 && n[1] > 205);
  await effect(b, "pix");
  const f = await at(await effect(b, "film", seedRng(3)));
  assert(f[0] > f[2]);
});

Deno.test("обида: только в паре, привязанность стоит, подарок мирит", async () => {
  const t = await make(), day = new Date(t.now()).toISOString().slice(0, 10);
  await say(t, A, "обидеться", B); // не пара: обычное РП
  assertNotMatch(last(t), /привязанность/);
  await t.store.loveOn(CHAT, A, B, false);
  await say(t, A, "обижаюсь");
  assertMatch(last(t), /обижается на[\s\S]*Поможет подарок/);
  assertEquals(await t.store.bondAct(CHAT, A, B, 5, day, 30), 0);
  await say(t, B, "отношения", A);
  assertMatch(last(t), /обида, поможет/);
  await say(t, B, "подарить ромашку", A);
  assertMatch(last(t), /Обида забыта/);
  assertEquals(await t.store.bondAct(CHAT, A, B, 5, day, 30), 5);
  await say(t, A, "обижаюсь");
  await say(t, B, "помириться");
  assertMatch(last(t), /мирится с/);
  await say(t, A, "обижаюсь");
  await t.db.exec("update eltar.chat_bonds set mad_at = now() - interval '4 days'");
  assertEquals(await t.store.bondAct(CHAT, A, B, 5, day, 30), 5);
  tidy(t);
  await t.db.close();
});

Deno.test("гороскоп, статья дня, рифмы и QR", async () => {
  const back = localAssets(), t = await make();
  try {
    assertEquals([["01-19", 0], ["01-20", 1], ["12-22", 0], ["12-21", 11], ["05-12", 4], ["02-29", 2]].map(([d]) => signOf(d as string)), [0, 1, 0, 11, 4, 2]);
    const now = t.now();
    assertEquals(horoscope(4, now), horoscope(4, now));
    assertEquals(new Set(ZODIAC.map((_, i) => horoscope(i, now))).size, 12);
    assertEquals(article(5, now), article(5, now));
    await say(t, A, "гороскоп");
    assertMatch(last(t), /Назовите знак/);
    await say(t, A, "гороскоп для льва");
    await say(t, A, "гороскоп лев");
    assertMatch(last(t), /♌ Лев/);
    await say(t, A, "мой др 12.05");
    await say(t, B, "гороскоп", A);
    assertMatch(last(t), /♉ Телец/);
    await say(t, A, "статья дня");
    assertMatch(last(t), /Кодекса беседы[\s\S]*Приговор/);
    await say(t, A, "рифма кот");
    assertMatch(last(t), /• \S+от|• \S+од/);
    for (const w of ["любовь", "ночь", "картошка", "зима", "кот"]) assert(rhymes(w).length >= 3, `${w}: ${rhymes(w)}`);
    await say(t, A, "qr Приходите в пять");
    assertMatch(String(t.vk.last().attachment), /^photo/);
    for (const s of ["Приходите в пять, будет пирог 🥧", "я".repeat(300)]) {
      const i = await decode(await qrPic(s)) as Image;
      assertEquals((jsQR as any)(new Uint8ClampedArray(i.bitmap), i.width, i.height)?.data, s);
    }
    // без слов: код самой беседы, но только у тех, кому можно «ссылка»
    await say(t, A, "куаркод");
    assertMatch(last(t), /Что спрятать в код/);
    await t.store.chatSet(CHAT, "antilink", "on");
    await say(t, ADMIN, "qr https://example.com");
    assertMatch(last(t), /ссылки запрещены/);
    await say(t, ADMIN, "куаркод");
    assertMatch(last(t), /Код этой беседы/);
    await say(t, ADMIN, "qr беседы");
    assertMatch(last(t), /Код этой беседы/);
    // фото без слов: код открывает картинку, и берём самый большой размер
    {
      const calls = () => t.vk.calls.filter((c) => c.method === "utils.getShortLink").map((c) => c.params.url), at = calls().length, H = "https://sun9-1.userapi.com/";
      const photo = [{ type: "photo", photo: { sizes: [{ url: H + "s.jpg", width: 100, height: 80 }, { url: H + "w.jpg?as=1", width: 2000, height: 1600 }, { url: H + "m.jpg", width: 900, height: 700 }] } }];
      t.advance(60_000);
      await t.msg(A, "Эль куаркод", { peer_id: CHAT, attachments: photo });
      assertMatch(last(t), /Картинка спрятана в код/);
      t.advance(60_000);
      await t.msg(A, "Эль, qr", { peer_id: CHAT, reply_message: { from_id: ADMIN, text: "наша ёлка", attachments: photo } });
      assertMatch(last(t), /Картинка спрятана в код/);
      assertEquals(calls().slice(at), [H + "w.jpg?as=1", H + "w.jpg?as=1"]);
      const long = H + "s/v1/ig2/" + "a".repeat(340), i = await decode(await qrPic(long)) as Image;
      assertEquals((jsQR as any)(new Uint8ClampedArray(i.bitmap), i.width, i.height)?.data, long);
    }
    // поверх фото: светлого, тёмного и пёстрого
    for (const c of [0xffffffff, 0x000000ff, 0xc02020ff, 0x2060ffff]) {
      const p = new Image(300, 420).fill((x, y) => (x * 7 + y * 13) % 90 < 45 ? c : 0x808080ff);
      const i = await decode(await qrOnPhoto(await p.encode(), "https://vk.me/join/TESTLINK_TESTLINK_TESTLINK_TEST=")) as Image;
      assertEquals((jsQR as any)(new Uint8ClampedArray(i.bitmap), i.width, i.height)?.data, "https://vk.me/join/TESTLINK_TESTLINK_TESTLINK_TEST=");
    }
    await say(t, ADMIN, "qr https://example.com");
    assertMatch(last(t), /ссылки запрещены/);
    tidy(t);
  } finally { back(); await t.db.close(); }
});
