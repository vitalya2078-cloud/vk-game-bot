// Одно нажатие - один запрос к ВК; переезд экрана, отказ программы, перегрузка; значки отказов.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { signed } from "../supabase/functions/eltar/snack.ts";
import { VkError } from "../supabase/functions/eltar/vk.ts";
import { makeBot } from "./harness.ts";

const A = 1001;
async function hero() {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(A, { a: "nmK" });
  await t.press(A, { a: "map" });
  t.advance(5000);
  return t;
}
const did = (t: Awaited<ReturnType<typeof hero>>) => t.vk.calls.map((c) => c.method.replace("messages.", ""));

Deno.test("нажатие в личке: ответ, проверка и правка уходят одним запросом", async () => {
  const t = await hero(), before = t.vk.requests;
  t.vk.reset();
  await t.press(A, { a: "map" });
  assertEquals(t.vk.requests - before, 1);
  assert(did(t).includes("sendMessageEventAnswer") && did(t).filter((m) => m === "edit" || m === "send").length === 1, did(t).join());
  await t.db.close();
});

Deno.test("под экраном новые сообщения: экран приходит внизу, старый исчезает", async () => {
  const t = await hero(), call = t.vk.call.bind(t.vk);
  t.vk.call = ((m: string, p: any) => m === "messages.getConversationsById" ? Promise.resolve({ items: [{ last_conversation_message_id: 99_999 }] }) : call(m, p)) as any;
  t.vk.reset();
  await t.press(A, { a: "map" }, A, 10);
  assertEquals(did(t), ["sendMessageEventAnswer", "send", "delete"]);
  assertEquals(String(t.vk.last("messages.delete").cmids), String(t.vk.cmid - 1));
  await t.db.close();
});

Deno.test("ВК не принял программу: всё уходит по-старому; перегрузка: не добиваем повторами", async () => {
  for (const code of [13, 6]) {
    const t = await hero(), call = t.vk.call.bind(t.vk);
    let n = 0;
    t.vk.call = ((m: string, p: any) => (n++, m === "execute" ? Promise.reject(new VkError(code, "x")) : call(m, p))) as any;
    t.vk.reset();
    await t.press(A, { a: "map" }).catch(() => {});
    if (code === 13) assert(did(t).includes("sendMessageEventAnswer") && (did(t).includes("edit") || did(t).includes("send")), did(t).join());
    else assertEquals(n, 1);
    await t.db.close();
  }
});

Deno.test("отказы: значок причины впереди, свой значок и подсказки не трогаем", () => {
  for (const [s, e] of [["Не хватает золота.", "🪙"], ["Откроется на 5 уровне.", "🔒"], ["мало энергии", "⚡"], ["Не хватает кристаллов.", "💎"], ["Сегодня уже было. Завтра можно снова.", "⏳"]]) assertEquals(signed(s), `${e} ${s}`);
  for (const s of ["🎣 Клюёт через минуту", "Сколько кристаллов? Пример: «подарить 12 50».", "Энергия и так полная.", "Герой заблокирован.", "x".repeat(90)]) assertEquals(signed(s), s);
  assertMatch(signed("а".repeat(80) + " уровень"), /^а/);
});
