// Нагрузочная проверка: настоящий Postgres, поддельный ВК (задержка 100 мс, 20 запросов в секунду), виртуальные игроки.
//   ELTAR_DB_URL=... deno run -A server/load.ts 100 500 1000 [--sec=15] [--think=5] [--plain]
// Каждый игрок нажимает кнопку, ждёт ответ, «читает» think секунд и жмёт следующую. --plain - без пачек (как в Supabase).

import { createApp } from "../supabase/functions/eltar/app.ts";
import { VkClient } from "../supabase/functions/eltar/vk.ts";
import { BatchVk } from "../supabase/functions/eltar/batch.ts";
import { fakeVk } from "./fakevk.ts";
import { Lanes, laneOf } from "./longpoll.ts";

const arg = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const sec = arg("sec", 15), think = arg("think", 5) * 1000, plain = Deno.args.includes("--plain");
const fv = fakeVk({ port: 8799, latency: 100, rps: 20 });
const client = new VkClient("x", "5.199", "http://127.0.0.1:8799/method");
const app = createApp({ token: "x", dbUrl: Deno.env.get("ELTAR_DB_URL")!, pool: arg("pool", 16), selfUrl: "http://x", vk: plain ? client : new BatchVk(client) });
const MENU = [{ a: "nx" }, { a: "hero" }, { a: "map" }, { a: "go", l: 1 }, { a: "act", x: "hit" }, { a: "act", x: "hit" }, { a: "act", x: "guard" }, { a: "act", x: "hit" }, { a: "bag" }, { a: "cat", c: "life" }, { a: "q" }, { a: "gather" }, { a: "shop" }, { a: "wb" }, { a: "top" }];
let errors = 0;
const err = console.error;
console.error = (...a: unknown[]) => {
  if (errors++ < 5) err(...a);
};

for (const n of Deno.args.filter((a) => /^\d+$/.test(a)).map(Number)) {
  const lanes = new Lanes(60), times: number[] = [], db: number[] = [];
  const waiting = new Map<number, () => void>();
  fv.st.onMsg = (p) => waiting.get(Number(p.peer_id ?? p.peer_ids))?.();
  Object.assign(fv.st, { calls: 0, limited: 0, exec: 0, inExec: 0, msgs: 0 });
  errors = 0;
  const base = 5_000_000 + n * 10_000, end = Date.now() + sec * 1000;
  let eid = 0, late = 0;
  const press = async (u: number, payload: unknown) => {
    const t = performance.now();
    const e = { type: "message_event", event_id: `load-${base}-${Date.now()}-${eid++}`, object: { user_id: u, peer_id: u, event_id: "e", payload, conversation_message_id: 1 } };
    const seen = new Promise<boolean>((r) => {
      const timer = setTimeout(() => r(false), 30_000);
      waiting.set(u, () => (clearTimeout(timer), r(true)));
    });
    await lanes.add(laneOf(e), async () => {
      const t0 = performance.now();
      await app.process(e);
      db.push(performance.now() - t0);
    });
    if (await seen) times.push(performance.now() - t);
    else late++;
  };
  // герои создаются заранее одним запросом, чтобы мерить саму игру
  const { newPlayerData } = await import("../supabase/functions/eltar/engine.ts");
  await Promise.all(Array.from({ length: n }, (_, i) => app.store.createPlayer(base + i, "Игрок", "warrior", 100, { ...newPlayerData(Date.now()), kbv: 4 }).catch(() => {})));
  const cpu0 = Deno.memoryUsage().rss;
  await Promise.all(Array.from({ length: n }, async (_, i) => {
    await new Promise((r) => setTimeout(r, Math.random() * think));
    for (let k = i; Date.now() < end; k++) {
      await press(base + i, MENU[k % MENU.length]);
      await new Promise((r) => setTimeout(r, think * (0.5 + Math.random())));
    }
  }));
  times.sort((a, b) => a - b);
  const q = (x: number) => Math.round(times[Math.floor((times.length - 1) * x)] ?? 0), s = fv.st;
  console.log(`${n} игроков: нажатий ${times.length} (${(times.length / sec).toFixed(0)}/с), ответ: половина за ${q(0.5)} мс, 95% за ${q(0.95)} мс, худший ${q(1)} мс; ` +
    `без ответа ${late}, ошибок ${errors}; запросов к ВК ${s.calls} (в пачках ${s.inExec}), отказов «слишком часто» ${s.limited}; память ${Math.round(Math.max(cpu0, Deno.memoryUsage().rss) / 1e6)} МБ`);
}
await app.close();
await fv.close();
Deno.exit(0);
