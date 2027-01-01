import { slowName } from "../supabase/functions/eltar/app.ts";
// Свой сервер: пачки запросов к ВК и очередь событий.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { BatchVk } from "../supabase/functions/eltar/batch.ts";
import { VkError } from "../supabase/functions/eltar/vk.ts";
import { Lanes } from "../server/longpoll.ts";

function fake(reject = false) {
  const log: string[] = [];
  const one = (m: string, p: any) => {
    if (p.bad) throw new VkError(901, "closed");
    return { m, text: p.message };
  };
  const call = (m: string, p: any): Promise<any> => {
    log.push(m);
    try {
      if (m !== "execute") return Promise.resolve(one(m, p));
      if (reject) throw new VkError(13, "bad code");
      const errors: unknown[] = [];
      const API = new Proxy({}, { get: (_, a: string) => new Proxy({}, { get: (_, b: string) => (x: any) => {
        try {
          return one(`${a}.${b}`, x);
        } catch (e) {
          errors.push({ method: `${a}.${b}`, error_code: (e as VkError).code, error_msg: "closed" });
          return false;
        }
      } }) });
      return Promise.resolve({ response: new Function("API", p.code)(API), errors });
    } catch (e) {
      return Promise.reject(e);
    }
  };
  return { log, call };
}

Deno.test("пачки: каждый получает свой ответ и свою ошибку, кавычки и переносы целы", async () => {
  for (const reject of [false, true]) {
    const f = fake(reject), b = new BatchVk({ call: f.call as any }, 100);
    const texts = Array.from({ length: 60 }, (_, i) => `№${i} "кавычки" \\ и\nперенос 🐉`);
    const r = await Promise.allSettled(texts.map((message, i) => b.call("messages.send", { message, ...(i % 7 === 3 ? { bad: 1 } : {}) })));
    r.forEach((x, i) => {
      if (i % 7 === 3) assert(x.status === "rejected" && /VK 901/.test(x.reason.message));
      else assertEquals((x as any).value, { m: "messages.send", text: texts[i] });
    });
    if (!reject) assertEquals(f.log.length, 3, "60 вызовов за 3 запроса");
  }
});

Deno.test("события: одного игрока по очереди, разных сразу, не больше предела", async () => {
  const l = new Lanes(3), log: string[] = [];
  let now = 0, top = 0;
  const job = (k: string, ms: number) => l.add(k[0], async () => {
    top = Math.max(top, ++now);
    await new Promise((r) => setTimeout(r, ms));
    log.push(k);
    now--;
  });
  for (const [k, ms] of [["a1", 30], ["a2", 1], ["b1", 5], ["c1", 5], ["d1", 5]] as const) await job(k, ms);
  await l.idle();
  assertEquals(log.length, 5);
  assert(log.indexOf("a1") < log.indexOf("a2") && log.indexOf("b1") < log.indexOf("a1"));
  assert(top <= 3);
});

Deno.test("журнал медленных ответов: только вид события и код кнопки, без текста и людей", () => {
  assertEquals(slowName({ type: "message_new", object: { message: { peer_id: 2_000_000_001, from_id: 77, text: "секрет" } } }), "message_new chat");
  assertEquals(slowName({ type: "message_event", object: { peer_id: 77, user_id: 77, payload: { a: "wbH", t: "секрет" } } }), "message_event wbH dm");
  assertEquals(slowName({ type: "message_event", object: { peer_id: 2_000_000_001, user_id: 77, payload: { a: "pk", m: "vq", k: "n", t: "секрет" } } }), "message_event pk:vq:n chat");
  assertEquals(slowName({ type: "message_event", object: { peer_id: 77, payload: { a: "секретный текст" } } }), "message_event dm");
  assertEquals(slowName(null), "?");
});
