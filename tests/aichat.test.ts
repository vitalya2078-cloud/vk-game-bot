// Нейросеть в беседе: когда отвечает, что уходит наружу, предупреждение, выключатель и пределы.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { ACT_RULES, actOf, ART } from "../supabase/functions/eltar/aiact.ts";
import { AIH, SUM } from "../supabase/functions/eltar/aihelp.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_081, A = 7101, B = 7102, G = 777;
const said = (x: unknown) => () => new Response(JSON.stringify({ choices: [{ message: { content: typeof x === "string" ? x : JSON.stringify(x) } }] }));

async function start() {
  const sent: string[] = [], box = { r: said({ say: "Точу перья. А вы?" }) as () => Response };
  const t = await makeBot({ named: true, seed: 4, admins: [], aiKey: "k-test", aiFetch: ((_: string, i: RequestInit) => { sent.push(String(i.body)); return Promise.resolve(box.r()); }) as typeof fetch });
  let id = 100;
  const say = async (u: number, w: string, r?: unknown) => {
    t.vk.reset(); t.advance(200_000);
    await t.msg(u, w, { peer_id: C, conversation_message_id: ++id, ...(r ? { reply_message: r } : {}) });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  return { t, sent, say, box };
}

Deno.test("беседа: «Эль, …» без команды и ответ на его слова понимает нейросеть", async () => {
  const { t, sent, say, box } = await start();
  assertMatch(await say(A, "Эль, чем занимаешься?"), /уйдут внешнему сервису[\s\S]*повторите вопрос/);
  assertEquals(sent.length, 0);
  assertEquals(await say(A, "Эль, чем занимаешься? пиши мне на a@b.ru [id5|Аня]"), "🧠 Точу перья. А вы?");
  assertMatch(String(t.vk.calls.find((c) => c.method === "messages.send")!.params.forward), /"is_reply":true/);
  assertEquals(JSON.parse(sent[0]).model, "claude-haiku-4-5");
  assert(!/a@b|Аня|7101|2000000081|k-test/.test(sent[0]), "личное не уходит");
  // ответ на реплику нейросети: любым текстом и от любого; разговор помнится
  assertMatch(await say(B, "а я сплю", { from_id: -G, text: "🧠 Точу перья. А вы?" }), /🧠/);
  assertMatch(sent[1], /Точу перья/);
  assertMatch(await say(A, "Эль чем занимаешься?"), /🧠/); // без запятой - только вопрос
  // приветствие отвечает готовой фразой, а дальше разговор подхватывает нейросеть
  const k = sent.length, hi = await say(A, "Эль, привет");
  assertMatch(hi, /^🧠/);
  assertEquals(sent.length, k);
  assertMatch(await say(A, "и тебе не хворать", { from_id: -G, text: hi }), /Точу перья/);
  for (const w of ["Эль, 2+2", "Эль 2+2", "Эль, 2 + 2 = ?", "Эль, 15% от 300"]) assertMatch(await say(A, w), /^🧮 .* = \d+$/, w); // счёт точный, без нейросети
  assertEquals(await say(A, "2+2", { from_id: -G, text: "🧠 Точу перья. А вы?" }), "🧮 2+2 = 4");
  assertEquals(await say(A, "2+2"), "🧮 2+2 = 4");
  assertEquals(await say(A, "24/7"), "");
  // продолжает без имени сразу после ответа: вопрос - Элю, обычные слова и чужие - нет
  await say(A, "Эль, привет");
  t.advance(-190_000);
  assertMatch(await say(A, "Который час в вене"), /🕰 Вена: \d/, "время знаем сами");
  t.advance(-190_000);
  await say(A, "Эль, привет");
  t.advance(-190_000);
  assertMatch(await say(A, "Который час в Рейкьявике"), /Точу/);
  assertMatch(sent.at(-1)!, /Сейчас в Москве [^"]*UTC\+3/);
  t.advance(-190_000);
  assertEquals(await say(A, "ладно, пойду я спать"), "");
  t.advance(-190_000);
  await say(A, "Эль, привет");
  t.advance(-190_000);
  assertNotMatch(await say(A, "кто я"), /Точу/, "команда остаётся командой");
  t.advance(-190_000);
  assertNotMatch(await say(B, "как мне быть дальше"), /Точу/);
  t.advance(-190_000);
  await say(A, "Эль, привет");
  t.advance(-190_000);
  assertMatch(await say(A, "почему небо синее"), /Точу/);
  await say(A, "Эль, привет");
  assertEquals(await say(A, "кто пойдёт гулять?"), "", "прошло больше трёх минут");
  // слова, похожие на команды, ответом на реплику нейросети - разговор
  for (const w of ["Нап ши стих", "напиши стих", "погода", "анкета", "кто ты", "мут не нужен", "сказка"]) assertMatch(await say(A, w, { from_id: -G, text: "🧠 Чем порадуете?" }), /Точу/, w);
  for (const w of ["+", "рп обнять", "крокодил стоп"]) assertNotMatch(await say(A, w, { from_id: -G, text: "🧠 Чем порадуете?" }), /Точу/, w);
  for (const w of ["Эль, напиши стих", "Эль, нап ши стих", "Эль, придумай тост", "Эль, расскажи о море", "Эль, как варить борщ"]) assertMatch(await say(A, w), /Точу/, w);
  const n = sent.length;
  assertEquals(await say(A, "Эль сегодня какой-то грустный"), "");
  assertEquals(await say(A, "всем привет, как дела?"), "");
  assertEquals(await say(A, "красиво написано", { from_id: -G, text: "🏆 Итоги" }), "");
  assertEquals(await say(A, "а ты как?", { from_id: B, text: "привет" }), "");
  assertMatch(await say(A, "Эль, помощь"), /./);
  assertEquals(await say(A, "Эль, монетка").then((x) => x.includes("🧠")), false);
  assertEquals(sent.length, n, "команды и разговоры людей наружу не уходят");
  box.r = said({ say: "Смотри https://zlo.ru [id1|Павел] @all — да" });
  assertNotMatch(await say(A, "Эль, расскажи что-нибудь необычное"), /zlo|\[|@|—/);
  box.r = () => new Response("x", { status: 500 });
  assertNotMatch(await say(A, "Эль, а почему небо синее днём?"), /Точу|Смотри/); // сбой: обычный ответ
  await t.db.close();
});

Deno.test("беседа: нейросеть можно выключить, предел на человека", async () => {
  const { t, sent, say } = await start();
  await say(A, "Эль, чем занимаешься?");
  // deno-lint-ignore no-explicit-any
  const set = (ai: boolean | null) => (t.bot as any).chat.extra.setExt(C, { ai });
  await set(false);
  assertNotMatch(await say(A, "Эль, чем занимаешься?"), /Точу/);
  assertEquals(sent.length, 0);
  await set(null);
  for (let i = 0; i < AIH.inChat; i++) await t.store.use(C, A, "нейросеть", AIH.inChat, 0, new Date(t.now() + 200_000 + 10_800_000).toISOString().slice(0, 10), t.now());
  const n = sent.length;
  assertMatch(await say(A, "Эль, чем занимаешься?"), /Завтра продолжим/);
  assertEquals(sent.length, n);
  assertMatch(await say(B, "Эль, чем занимаешься?"), /🧠 Точу/);
  await t.db.close();
});

Deno.test("пример: что считаем примером, а что нет; личка", async () => {
  for (const x of ["2+2", "2 + 2 =", "(3+4)*2", "15% от 300", "10:2", "3х4?"]) assert(SUM.test(x), x);
  for (const x of ["+", "+5", "5", "8 800 555", "2 от 3 котов", "-", "мут 30м", "12.05"]) assert(!SUM.test(x), x);
  const { t, sent } = await start(), U = 7103;
  // deno-lint-ignore no-explicit-any
  await t.store.createPlayer(U, "Счётовод", "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER, ai: { on: 1 } } as any);
  await t.msg(U, "2+2");
  assertMatch(String(t.vk.last().message), /Точу/);
  assertEquals(sent.length, 1);
  await t.db.close();
});

Deno.test("беседа: нейросеть не ответила - говорим честно, а не молчим", async () => {
  const { t, say, box } = await start();
  await say(A, "Эль, чем занимаешься?");
  assertMatch(await say(A, "Эль, чем занимаешься?"), /Точу/);
  box.r = () => new Response("", { status: 502 });
  t.advance(-190_000);
  assertMatch(await say(A, "А в вене?"), /потерял мысль\. Спросите ещё раз/);
  t.advance(-190_000);
  box.r = said({ say: "21:10" });
  assertMatch(await say(A, "А в вене?"), /21:10/);
});

Deno.test("что нейросеть может сделать сама: только безобидное", async () => {
  for (const c of ["погода Вена", "Погода Нижний Новгород", "время Вена", "курс", "анекдот", "гороскоп телец", "выбери чай или кофе", "ролл 100", "рифма дом", "Эль, погода Казань."]) assert(actOf({ cmd: c }, false), c);
  for (const c of ["бан", "мут 30м", "бан [id5|x]", "настройки", "перевести 500", "подарить розу", "прозвище карась", "антимат выкл", "погода [id5|x]", "+", "рп обнять", "созыв", "сброс", "цитата", "отзеркалить", "ролл", "выбери да", "казна раздать", "мем", "мем верх | низ", 5, null]) assertEquals(actOf({ cmd: c }, false), null, String(c));
  const mem = { cmd: "мем", top: "Ночь", bottom: "и день", art: "таверна" };
  assertEquals(actOf(mem, false), { cmd: "мем Ночь | и день", art: "tavern" });
  assertEquals(actOf({ ...mem, art: "../x" }, false)!.art, "pet_cat");
  assertEquals(actOf(mem, true), { cmd: "мем Ночь | и день" });
  assertEquals(actOf({ cmd: "мем Ночь | и день" }, true), { cmd: "мем Ночь | и день" });
  assertEquals(actOf({ ...mem, cmd: "мем верх | низ" }, true), { cmd: "мем Ночь | и день" });
  assertEquals(actOf({ cmd: "мем верх | низ", say: "Погода как настроение" }, true), { cmd: "мем Погода как настроение" });
  assertEquals(actOf({ cmd: "демотиватор", top: "Опыт", bottom: "его не купишь" }, true), { cmd: "демотиватор Опыт | его не купишь" });
  assert(actOf({ cmd: "отзеркалить" }, true));
  for (const f of Object.values(ART)) assert((await Deno.stat(new URL(`../assets/media/${f}.jpg`, import.meta.url))).isFile, f);
  assertNotMatch(ACT_RULES.join(), /—/);
});

const PIC = "https://sun9-1.userapi.com/p.jpg", snap = [{ type: "photo", photo: { id: 1, owner_id: 1, sizes: [{ url: PIC, width: 600, height: 400, type: "x" }] } }];
Deno.test("нейросеть показывает погоду, рисует мем на картинке игры и на своём фото", async () => {
  const { t, sent, say, box } = await start(), back = globalThis.fetch, asked: string[] = [], ext = (t.bot as any).chat.extra;
  const file = (p: string) => Deno.readFile(new URL(`../assets/${p}`, import.meta.url));
  globalThis.fetch = (async (i: unknown, o: RequestInit) => {
    const u = String(i);
    asked.push(u);
    if (u === PIC) return new Response(await file("media/home.jpg") as BodyInit);
    const m = u.match(/\/eltar-media\/(.+)$/);
    return m ? new Response(await file(m[1]) as BodyInit) : back(i as string, o);
  }) as typeof fetch;
  ext.fetchFn = (u: string) => (asked.push(u), Promise.resolve(Response.json(/geocoding/.test(u) ? { results: [{ name: "Вена", country: "Австрия", latitude: 48.2, longitude: 16.4 }] }
    : { current: { temperature_2m: 3, apparent_temperature: 0, relative_humidity_2m: 80, wind_speed_10m: 4, weather_code: 3 }, daily: { temperature_2m_min: [1, -2], temperature_2m_max: [5, 2] } })));
  const shot = () => t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.attachment).filter(Boolean).length;
  try {
    await say(A, "Эль, чем занимаешься?");
    box.r = said({ say: "Сейчас гляну в окно.", cmd: "погода Вена" });
    const w = await say(A, "Эль, а погода в Вене?");
    assertMatch(w, /^🧠 Сейчас гляну в окно\.\n\n🌍 Погода: Вена, Австрия[\s\S]*Сейчас \+3°[\s\S]*Завтра от -2° до \+2°/);
    // итог помнится: следующий вопрос модель видит вместе с погодой, а ответить можно и на саму погоду
    box.r = said({ say: "Шапку наденьте." });
    assertMatch(await say(A, "а шапку брать", { from_id: -G, text: w }), /Шапку/);
    assertMatch(sent.at(-1)!, /Погода: Вена/);
    // запретное не выполняется, остаются только слова
    box.r = said({ say: "Готово", cmd: "бан [id7102|x]" });
    assertEquals(await say(A, "Эль, забань его уже"), "🧠 Готово");
    // мем без фото - на картинке игры
    box.r = said({ say: "Ловите.", cmd: "мем Погода в Вене | Не знаю, зато честно", art: "довольный рыжий кот" });
    assertEquals(await say(A, "Эль, сделай мем"), "🧠 Ловите.");
    assertEquals(shot(), 1);
    assert(asked.some((u) => /media\/pet_cat\.jpg$/.test(u)));
    // просит нарисовать: рисовать не умеет, ждёт фото; снимок без слов становится мемом
    box.r = said({ say: "Рисовать пока не умею. Пришлите своё фото, сделаю мем." });
    assertMatch(await say(A, "Эль, нарисуй кота"), /Пришлите своё фото/);
    box.r = said({ say: "Вот.", cmd: "мем Дом | милый дом" });
    t.vk.reset(); t.advance(5_000);
    const post = (u: number, id: number, x: unknown = {}) => t.msg(u, "", { peer_id: C, conversation_message_id: id, attachments: snap, ...(x as object) });
    await post(A, 108);
    assertEquals(shot(), 1);
    assert(asked.includes(PIC));
    assertMatch(sent.at(-1)!, /есть фото/);
    // чужой снимок и снимок без просьбы Эля не трогает
    t.vk.reset();
    await post(B, 109);
    await post(A, 110);
    assertEquals(shot(), 0);
    // выключенная команда и выключенные картинки остаются выключенными
    await ext.setExt(C, { off: ["погода"], mem: false });
    box.r = said({ say: "Гляну.", cmd: "погода Вена" });
    assertMatch(await say(A, "Эль, погоду бы мне в Вене"), /^🧠 «погода» в этой беседе выключили/);
    box.r = said({ say: "Ловите.", cmd: "мем а | бы вот" });
    assertMatch(await say(A, "Эль, сделай мем"), /Картинки в этой беседе выключены/);
  } finally { globalThis.fetch = back; }
});
