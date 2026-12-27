// Владелец меняет настройки любой беседы словами, а нейросеть видит сообщение, о котором он говорит.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { hushPhrase, optBy, setPhrase } from "../supabase/functions/eltar/chatset.ts";
import { OPTS } from "../supabase/functions/eltar/options.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

const O = 7001, P = 7002, C = 2_000_000_003;
const LOG = "🛡 Беседа «amore🤍»: 🚪 автокик вышедшего\n👤 Светлана (id671737110)\n🖋 Летописец";

Deno.test("настройка беседы находится по названию из пульта и из журнала", () => {
  for (const [id, o] of Object.entries(OPTS)) assertEquals(optBy(o.n), id, o.n);
  for (const [s, id] of [["автокик вышедшего", "leave"], ["капчу", "captcha"], ["нейросеть", "ai"], ["раздел 18+", "hot"], ["стикеры", "stk"], ["антимат", "mat"]]) assertEquals(optBy(s), id, s);
  for (const s of ["поставь беседе Тартар руду 100", "выключи игроку 5 безлимит", "напиши в беседу Тартар Привет", "выдай игроку 5 100 искр в беседе Тартар"]) assertEquals(setPhrase(s), null, s);
});

Deno.test("владелец выключает автокик словами и возвращает кнопкой, чужому нельзя", async () => {
  const t = await makeBot({ owner: O, seed: 5 });
  for (const [u, n] of [[O, "Хозяин"], [P, "Странник"]] as const) await t.store.createPlayer(u, n, "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  await t.store.chat(C);
  await t.db.query("update eltar.chats set title = 'amore🤍', leave_kick = true where peer_id = $1", [C]);
  const on = async () => (await t.store.chat(C)).leave_kick, say = async (u: number, s: string) => { t.advance(3000); await t.msg(u, s); return String(t.vk.last()?.message); };
  await say(P, "выключи автокик в беседе amore");
  assertEquals(await on(), true);
  assertMatch(await say(O, "выключи автокик в беседе amore"), /✅ Беседа «amore/);
  assertEquals(await on(), false);
  const back = kbPayloads(t.vk.last()!).find((x) => x.k === "opt")!;
  await t.press(P, back);
  assertEquals(await on(), false);
  await t.press(O, back);
  assertEquals(await on(), true);
  assertMatch(await say(O, "поставь настройку Флуд: строго в беседе amore"), /строго/);
  assertMatch(await say(O, "покажи настройки беседы amore"), /Защита[^]*Вход/);
  assertMatch(await say(O, "выключи хвост в беседе amore"), /Не нашёл настройку/);
  await t.db.close();
});

Deno.test("уведомления о событии молчат в личке, а само событие работает", async () => {
  for (const [s, id, off] of [["выключи уведомления об автокике в беседе amore", "leave", true], ["не присылай мне сообщения о мутах в беседе Тартар", "mute", true], ["верни уведомления о варнах из беседы amore", "warn", false]] as const) {
    const x = hushPhrase(s)!;
    assertEquals([x.id, x.off], [id, off], s);
  }
  const t = await makeBot({ owner: O, seed: 5 });
  await t.store.createPlayer(O, "Хозяин", "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  await t.store.chat(C);
  await t.db.query("update eltar.chats set title = 'amore🤍', leave_kick = true where peer_id = $1", [C]);
  await t.store.chatExt(C, { linked: [O] });
  const log = async (k: string) => { t.vk.reset(); await t.bot.chat.log(C, 0, P, k); await new Promise((r) => setTimeout(r, 60)); return t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === O).length; };
  assertEquals(await log("leave"), 1);
  await t.press(O, kbPayloads(t.vk.last()!).find((x) => x.a === "lq")!);
  assertEquals([await log("leave"), await log("mute")], [0, 1]);
  assertEquals((await t.store.chat(C)).leave_kick, true);
  t.advance(3000);
  await t.msg(O, "включи уведомления об автокике в беседе amore");
  assertEquals(await log("leave"), 1);
  await t.db.close();
});

Deno.test("нейросеть видит, о каком сообщении речь, но не людей из него", async () => {
  const sent: string[] = [];
  const t = await makeBot({ owner: O, seed: 5, aiKey: "taina-0", aiFetch: ((_: string, i: RequestInit) => {
    sent.push(String(i.body));
    return Promise.resolve(Response.json({ choices: [{ message: { content: '{"cmds":["выключи кто вышел сам в беседе amore"]}' } }] }));
  }) as typeof fetch });
  await t.store.createPlayer(O, "Хозяин", "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  await t.store.chat(C);
  await t.db.query("update eltar.chats set title = 'amore🤍', leave_kick = true where peer_id = $1", [C]);
  const call = t.vk.call.bind(t.vk);
  t.vk.call = ((m: string, p: any) => m === "messages.getHistory" ? Promise.resolve({ items: [{ out: 0, text: "Выключи" }, { out: 1, text: LOG }] }) : call(m, p)) as typeof t.vk.call;
  for (const [text, extra] of [["Эту", { reply_message: { from_id: -777, text: LOG } }], ["Выключи эту функцию в этой беседе", {}]] as const) {
    t.advance(3000);
    await t.msg(O, text, extra);
    const last = JSON.parse(sent.at(-1)!).messages.at(-1).content;
    assertMatch(last, /автокик вышедшего/, text);
    assertNotMatch(last, /Светлана|671737110/);
    assertMatch(String(t.vk.last()?.message), /Делаю\?/);
    await t.press(O, kbPayloads(t.vk.last()!).find((x) => x.k === "ai")!);
    assertEquals((await t.store.chat(C)).leave_kick, false);
    await t.store.chatSet(C, "leave_kick", "on");
  }
  assert(sent.length >= 2);
  await t.db.close();
});
