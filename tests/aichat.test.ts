// Нейросеть в беседе: когда отвечает, что уходит наружу, предупреждение, выключатель и пределы.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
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
  for (const w of ["Эль, 2+2", "Эль 2+2", "Эль, 2 + 2 = ?", "Эль, 15% от 300"]) assertMatch(await say(A, w), /Точу/, w);
  assertMatch(await say(A, "2+2", { from_id: -G, text: "🧠 Точу перья. А вы?" }), /Точу/);
  assertMatch(sent.at(-1)!, /2\+2/);
  assertEquals(await say(A, "2+2"), "");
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
