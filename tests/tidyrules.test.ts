// Правила сплошняком: нейросеть раскладывает по пунктам, а смысл сверяем.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { accept, hide, messy } from "../supabase/functions/eltar/tidyrules.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_091, A = 7201, B = 7202;
const RAW = "Чат строго 18+\nЗАПРЕЩЕННО: оскорблять других участников, обсуждение политики, розжиг конфликтов-Сразу БАН‼‼ сперва пред, затем Бан навсегда‼\nРеклама только через [id5|Аню] или https://site.ru/x\nДобро пожаловать";
const GOOD = "👋 Вход\n• Чат строго 18+\n\n🚫 Нельзя\n• Оскорблять участников: предупреждение, затем бан навсегда\n• Обсуждать политику и разжигать конфликты: сразу бан\n\n📢 Реклама\n• Только через <<1>> или <<2>>\n\nДобро пожаловать!";

Deno.test("правила: что считать беспорядком и какому ответу верить", () => {
  assert(messy(RAW));
  assert(!messy("Не ругаемся"));
  assert(!messy("1. Не ругаемся матом и не оскорбляем\n2. Рекламу сначала показываем админам\n3. Не спамим"));
  const h = hide(RAW);
  assertNotMatch(h.text, /Аню|site|id5/);
  const ok = accept(h.text, h.back, GOOD)!;
  assertMatch(ok, /через \[id5\|Аню\] или https:\/\/site\.ru\/x/);
  assert(!messy(ok));
  for (const bad of [null, "Не могу помочь", GOOD.replace("18+", "16+"), GOOD.replace(/бан/g, "мут"), GOOD.replace("<<2>>", "сайт"), GOOD + "\n• Группа vk.com/other", GOOD + "\n• Мат: мут"]) {
    assertEquals(accept(h.text, h.back, bad), null, String(bad));
  }
});

Deno.test("+правила: первый раз по кнопке, потом сами; свой текст и прежние возвращаются", async () => {
  const sent: string[] = [], box = { r: GOOD };
  const t = await makeBot({ named: true, seed: 4, admins: [], aiKey: "k", aiFetch: ((_: string, i: RequestInit) => { sent.push(String(i.body)); return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: box.r } }] }))); }) as typeof fetch });
  t.vk.chatAdmins = [A];
  const say = async (u: number, w: string, r?: unknown) => { t.vk.reset(); t.advance(200_000); await t.msg(u, w, { peer_id: C, ...(r ? { reply_message: r } : {}) }); return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n"); };
  const rules = async () => (await t.store.chat(C)).rules ?? "";
  const key = (w: string) => { for (const c of t.vk.calls.toReversed()) { const kb: any = c.params.keyboard ?? {}, b = (typeof kb === "string" ? JSON.parse(kb || "{}") : kb).buttons?.flat().find((x: any) => x.action.label.includes(w)); if (b) return typeof b.action.payload === "string" ? JSON.parse(b.action.payload) : b.action.payload; } throw new Error("нет кнопки " + w); };
  await say(A, "привет"); await say(B, "привет");
  assertMatch(await say(A, "+правила"), /Напишите одним сообщением/);
  assertMatch(await say(A, "+правила\nНе шумим"), /Правила обновлены\.$/);
  assertEquals(await rules(), "Не шумим");
  assertNotMatch(await say(B, "+правила " + RAW), /обновлены/);
  assertEquals(await rules(), "Не шумим");
  // текстом сообщения, на которое ответили; лишний заголовок уходит
  assertMatch(await say(A, "+правила", { from_id: B, text: "+правила\n🗒 Правила беседы:\n" + RAW }), /внешнему сервису без имён и ссылок/);
  assertEquals([sent.length, await rules()], [0, RAW]);
  const p = key("Оформить");
  await t.press(A, p, C);
  assertEquals(sent.length, 1);
  assertNotMatch(sent[0], /Аню|site\.ru|7201|2000000091/);
  assertMatch(await rules(), /^👋 Вход[\s\S]*\[id5\|Аню\]/);
  await t.press(A, key("Оставить мой"), C);
  assertEquals(await rules(), RAW);
  // беседу уже предупредили: оформляет сразу
  await t.bot.chat.extra.setExt(C, { ait: true });
  assertMatch(await say(A, "+правила " + RAW), /📜 Правила беседы\n\n👋 Вход[\s\S]*Оформила нейросеть/);
  // ответ исказил смысл: остаётся как написано
  box.r = GOOD.replace("18+", "14+");
  assertMatch(await say(A, "+правила " + RAW), /Правила обновлены\.$/);
  assertEquals(await rules(), RAW);
  await t.bot.chat.extra.setExt(C, { ai: false });
  const k = sent.length;
  await say(A, "+правила " + RAW);
  assertEquals(sent.length, k);
  await t.db.close();
});
