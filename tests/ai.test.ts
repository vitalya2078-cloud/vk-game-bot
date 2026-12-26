// Нейросеть в пульте: переводит фразу в команду, выполняется только после «да»; сбой ничего не ломает.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { clean } from "../supabase/functions/eltar/aihelp.ts";
import { order, serviceOf, spotKey } from "../supabase/functions/eltar/aikeys.ts";
import { FIND } from "../supabase/functions/eltar/nav.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";

const O = 7001, P = 7002, KEY = "taina-0";
async function start(reply: () => Response | Promise<Response>, aiKey = KEY) {
  const sent: { url: string; body: string; key: string }[] = [];
  const t = await makeBot({ owner: O, seed: 5, aiKey, aiFetch: ((url: string, i: RequestInit) => { sent.push({ url, body: String(i.body), key: new Headers(i.headers).get("authorization") ?? "" }); return Promise.resolve(reply()); }) as unknown as typeof fetch });
  for (const [u, n] of [[O, "Хозяин"], [P, "Странник"]] as const) await t.store.createPlayer(u, n, "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  const say = async (u: number, x: string) => { t.vk.reset(); t.advance(5000); await t.msg(u, x); return String(t.vk.last()?.message ?? ""); };
  return { t, sent, say, gold: async (u: number) => (await t.store.getPlayer(u))!.gold };
}
const said = (x: unknown) => () => new Response(JSON.stringify({ choices: [{ message: { content: typeof x === "string" ? x : JSON.stringify(x) } }] }));
const PHRASE = "порадуй-ка нашего странника пятью тысячами";

Deno.test("нейросеть предлагает, а делает бот после «да»; чужим её нет", async () => {
  const { t, sent, say, gold } = await start(said('```json\n{"cmd":"выдай игроку Странник 5000 золота"}\n```')), g = await gold(P);
  assertMatch(await say(O, PHRASE), /Понял так:[^]*«выдай игроку Странник 5000 золота»[^]*Делаю/);
  assertEquals(await gold(P), g);
  const yes = kbPayloads(t.vk.last()!).find((x) => x.k === "ai")!;
  await t.press(P, yes);
  assertEquals(await gold(P), g);
  await t.press(O, yes);
  assertEquals(await gold(P), g + 5000);
  await t.press(O, yes);
  assertEquals(await gold(P), g + 5000);
  await say(O, PHRASE); await say(O, "да");
  assertEquals(await gold(P), g + 10000);
  await say(O, PHRASE); await say(O, "нет"); await say(O, "да");
  assertEquals(await gold(P), g + 10000);
  const n = sent.length;
  await say(P, PHRASE);
  assertEquals(sent.length, n);
  assert(sent.every((x) => x.url === "https://gpt-api.ru/v1/chat/completions" && !x.body.includes(KEY) && !x.body.includes(String(P))));
  await say(O, "выдай игроку 2 10 золота");
  assertEquals(sent.length, n);
  await t.db.close();
});

Deno.test("нейросеть: служебное не проходит, сбой, лимит и выключатель", async () => {
  let r: () => Response | Promise<Response> = said({ cmd: "adm-удалить 2" });
  const { t, sent, say } = await start(() => r());
  assertNotMatch(await say(O, PHRASE), /Понял так/);
  r = said({ say: "Кому выдать?" });
  assertMatch(await say(O, PHRASE), /Кому выдать/);
  r = said({ cmd: "рыбалка" });
  assertMatch(await say(O, "хочу чего-нибудь спокойного у воды"), /рыб|уд/i); // посмотреть можно без «да»
  for (const bad of [() => new Response("x", { status: 500 }), () => Promise.reject(new Error("сеть")), said("ой")]) {
    r = bad;
    assert((await say(O, PHRASE)).length > 0);
  }
  assertMatch(await say(O, "нейросеть выкл"), /Работает: нет/);
  let n = sent.length;
  await say(O, PHRASE);
  assertEquals(sent.length, n);
  await say(O, "нейросеть вкл");
  await t.store.kvSet("ai_cfg", JSON.stringify({ day: 0 }));
  n = sent.length;
  await say(O, PHRASE);
  assertEquals(sent.length, n);
  await t.db.close();
});

Deno.test("помощник игрока: сначала согласие, потом ответ и кнопки; личное, лимит, сбой, выключатель", async () => {
  const fish = FIND.findIndex((f) => /Рыбалка/.test(f.b));
  let r: () => Response | Promise<Response> = said({ say: "Вам к воде **сюда** — https://zlo.ru/x", go: [fish, 9999, fish, FIND.findIndex((f) => f.a.a === "home")] });
  const { t, sent, say } = await start(() => r()), g = JSON.stringify((await t.store.getPlayer(P))!.gold);
  const Q = "как бы мне провести вечер без сражений и суеты";
  assertMatch(await say(P, Q), /внешнему сервису/);
  assertEquals(sent.length, 0);
  const kb = kbPayloads(t.vk.last()!), yes = kb.find((x) => x.a === "aiY")!;
  assert((typeof t.vk.last()!.keyboard === "string" ? JSON.parse(t.vk.last()!.keyboard) : t.vk.last()!.keyboard).buttons.length <= 6);
  await t.press(P, yes, P + 0);
  assertEquals(sent.length, 1);
  assert(!sent[0].body.includes("Странник") && !sent[0].body.includes(String(P)));
  const x = await say(P, `${Q}, звоните 8 900 123-45-67 или me@mail.ru`);
  assertMatch(x, /^🧠 Вам к воде сюда -/);
  assertNotMatch(x, /zlo|—|\*/);
  assert(!/900 123|mail\.ru/.test(sent[1].body));
  assertEquals(kbPayloads(t.vk.last()!).filter((y) => y.a === FIND[fish].a.a).length, 1);
  assertEquals(kbPayloads(t.vk.last()!).filter((y) => y.a === "home").length, 1);
  assertEquals(JSON.stringify((await t.store.getPlayer(P))!.gold), g);
  for (const bad of [() => new Response("x", { status: 500 }), said("не json")]) { r = bad; assert((await say(P, Q)).length > 0); }
  let n = sent.length;
  await say(P, "рыбалка"); await say(P, "в бой");
  assertEquals(sent.length, n);
  for (let i = 0; i < 25; i++) await say(P, Q);
  assertEquals(sent.length, 20);
  t.advance(86_400_000);
  assertMatch(await say(P, "нейросеть выкл"), /Выключено/);
  n = sent.length;
  await say(P, Q);
  assertEquals(sent.length, n);
  assertMatch(await say(P, "нейросеть вкл"), /Готово/);
  await say(P, Q);
  assertEquals(sent.length, n + 1);
  assertEquals(clean("пиши @ivan и [id5|Аня], vk.com/x"), "пиши [человек] и [человек], [ссылка]");
  await t.db.close();
});

Deno.test("без ключа всё как раньше: ни предложений, ни вопросов", async () => {
  const { t, sent, say } = await start(said("x"), "");
  assertNotMatch(await say(P, "как бы мне провести вечер без сражений"), /нейросет/);
  assertEquals(sent.length, 0);
  await t.db.close();
});

Deno.test("разговор: «мне» после вопроса - это ответ, а не поиск; через десять минут забывает", async () => {
  let r: () => Response | Promise<Response> = said({ say: "Кому дать золото?" });
  const { t, sent, say, gold } = await start(() => r()), g = await gold(O);
  await say(O, "отсыпь-ка пять монеток звонких");
  r = said({ cmd: "дай мне 5 золота" });
  assertMatch(await say(O, "Мне"), /Понял так/);
  assertMatch(sent.at(-1)!.body, /отсыпь-ка[^]*Кому дать золото/);
  await say(O, "да");
  assertEquals(await gold(O), g + 5);
  r = said({ say: "Вам бой или отдых?" });
  await say(P, "нейросеть вкл"); await say(P, "чем бы таким мне заняться вечерком дома");
  r = said({ say: "Тогда к воде.", go: [] });
  assertMatch(await say(P, "второе"), /к воде/);
  assertMatch(sent.at(-1)!.body, /вечерком[^]*бой или отдых/);
  let n = sent.length;
  await say(P, "рыбалка");
  assertEquals(sent.length, n);
  r = said({ say: "А вы?" });
  await say(P, "расскажи что-нибудь про погоду сегодня"); t.advance(11 * 60_000); n = sent.length;
  await say(P, "5");
  assertEquals(sent.length, n);
  await t.db.close();
});

Deno.test("полноценный помощник: длинный ответ, живые переносы, несколько дел сразу, массовое переспрашивает", async () => {
  let r: () => Response | Promise<Response> = said('{"say":"Первая строка\nВторая — **важная**"}');
  const { t, say, gold } = await start(() => r()), g = await gold(P);
  assertMatch(await say(O, "придумай пост про зиму в нашей игре"), /Первая строка\nВторая - важная/);
  r = said("Просто текст без скобок");
  assertMatch(await say(O, "а как ты вообще поживаешь сегодня"), /Просто текст/);
  r = said({ say: "Готовлю подарки.", cmds: ["выдай игроку 2 100 золота", "выдай игроку 2 50 руды", "adm-удалить 2"] });
  assertNotMatch(await say(O, PHRASE), /Делаю/);
  r = said({ say: "Готовлю подарки.", cmds: ["выдай игроку 2 100 золота", "выдай всем 10 игрушек", "выдай игроку 2 1 золота"] });
  assertMatch(await say(O, PHRASE), /Готовлю подарки[^]*«выдай игроку 2 100 золота»\n«выдай всем/);
  assertEquals(await gold(P), g);
  const x = await say(O, "да");
  assertEquals(await gold(P), g + 100);
  assertMatch(x, /Ещё не сделано:\n«выдай игроку 2 1 золота»/);
  r = said({ cmds: ["сколько у игрока 2 золота"] });
  assertMatch(await say(O, "интересно, богат ли наш второй"), /Золото: /);
  await t.db.close();
});

Deno.test("ключ из лички: сервис узнан, модели показаны, старый работает до выбора; в базе и ответах ключа нет", async () => {
  const K = "sk-or-v1-0123456789abcdef0123456789", M = ["openai/gpt-mini", "claude-opus-5-5", "text-embedding-3", "x/large-1", "x/large-2", "x/large-3"];
  let bad = false;
  const { t, sent, say } = await start(() => bad ? new Response("{}", { status: 401 }) : new Response(JSON.stringify({ data: M.map((id) => ({ id })), choices: [{ message: { content: '{"say":"привет"}' } }] })));
  const kb = () => kbPayloads(t.vk.last()!), dump = async () => JSON.stringify((await t.db.query("select * from eltar.kv")).rows);
  const x = await say(O, `вот новый ключ ${K}`);
  assertMatch(x, /OpenRouter[^]*моделей: 5/);
  assertEquals([sent.at(-1)!.url, sent.at(-1)!.key], ["https://openrouter.ai/api/v1/models", `Bearer ${K}`]);
  assert(!x.includes(K) && !(await dump()).includes(K));
  await say(O, "расскажи мне что-нибудь доброе");
  assertEquals([sent.at(-1)!.url, sent.at(-1)!.key.slice(7)], ["https://gpt-api.ru/v1/chat/completions", KEY].map((y) => y));
  await say(O, `вот новый ключ ${K}`);
  await t.press(P, kb().find((y) => y.k === "aiM")!);
  assertMatch(await say(O, "нейросеть"), /gpt-api\.ru/);
  await say(O, `вот новый ключ ${K}`);
  await t.press(O, kb().find((y) => y.k === "aiM" && y.m === "claude-opus-5-5") ?? { a: "owS", k: "aiM", m: "claude-opus-5-5" });
  assertMatch(await say(O, "нейросеть"), /OpenRouter[^]*Модель: claude-opus-5-5/);
  await t.press(O, { a: "owS", k: "aiM", m: "openai/gpt-mini" });
  assertMatch(await say(O, "нейросеть"), /OpenRouter[^]*Модель: openai\/gpt-mini/);
  await say(O, "расскажи мне что-нибудь доброе");
  assertEquals(sent.at(-1)!.key, `Bearer ${K}`);
  await say(P, "нейросеть вкл"); await say(P, "расскажи мне что-нибудь доброе");
  assertMatch(sent.at(-1)!.body, /"model":"openai\/gpt-mini"[^]*Сводка о герое: /);
  assert(!sent.at(-1)!.body.includes("Странник") && !(await dump()).includes(K));
  bad = true;
  assertMatch(await say(O, "ключ gc_live_abcdefgh12345678abcd"), /не принял[^]*Прежний ключ работает/);
  assertMatch(await say(O, "нейросеть"), /OpenRouter/);
  bad = false;
  await t.press(O, { a: "owS", k: "aiB" });
  assertMatch(await say(O, "нейросеть"), /gpt-api\.ru/);
  await say(O, "расскажи мне что-нибудь доброе");
  assertEquals(sent.at(-1)!.key.slice(7), KEY);
  // похожий на все ключ не рассылаем наугад
  let n = sent.length;
  assertMatch(await say(O, "sk-0123456789abcdef0123456789abcdef"), /Откуда он/);
  assertEquals(sent.length, n);
  await t.press(O, kb().find((y) => y.v === "ds")!);
  assertEquals(sent.at(-1)!.url, "https://api.deepseek.com/v1/models");
  // чужой ключ наружу не уходит
  n = sent.length;
  await say(P, `посмотри мой ключ ${K} он хороший`);
  assert(sent.length > n && !sent.at(-1)!.body.includes(K));
  await t.db.close();
});

Deno.test("узнаём ключи и адреса, обычную речь за ключ не принимаем", () => {
  assertEquals(["sk-ant-api03-aaaa", "gsk_aaaa", "AIzaaaaa", "sk-proj-a", "sk-aaaa"].map(serviceOf), ["an", "gq", "gg", "oa", null]);
  assertEquals(spotKey("ключ abcDEF1234567890abcdef адрес https://api.site.ru/v1/chat/completions"), { key: "abcDEF1234567890abcdef", url: "https://api.site.ru/v1" });
  for (const x of ["выдай игроку 5 1000 золота", "ключ от башни", "https://vk.com/wall-1_2345678901234567890123", "поставь игроку 5 data.fish.got 100"]) assertEquals(spotKey(x), null, x);
  assertEquals(order(["a-opus", "a-haiku", "tts-1"]), ["a-opus", "a-haiku"]);
});
