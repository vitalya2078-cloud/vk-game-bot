// Нейросеть в пульте: переводит фразу в команду, выполняется только после «да»; сбой ничего не ломает.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";

const O = 7001, P = 7002, KEY = "тайна";
async function start(reply: () => Response | Promise<Response>, aiKey = KEY) {
  const sent: { url: string; body: string }[] = [];
  const t = await makeBot({ owner: O, seed: 5, aiKey, aiFetch: ((url: string, i: RequestInit) => { sent.push({ url, body: String(i.body) }); return Promise.resolve(reply()); }) as unknown as typeof fetch });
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
  assertMatch(await say(O, "хочу чего-нибудь спокойного у воды"), /«рыбалка»/);
  assertNotMatch(await say(O, "да"), /Не смог|Понял так/);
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
