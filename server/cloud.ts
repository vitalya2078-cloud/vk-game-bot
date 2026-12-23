// Нагрузка как в Supabase: много копий бота, у каждой свои соединения, общая база и общий предел ВК (20 запросов в секунду).
//   ELTAR_DB_URL=... deno run -A server/cloud.ts 30 60 120 --copies=20 [--pool=3] [--sec=15] [--think=5] [--old]
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { fakeVk } from "./fakevk.ts";
import postgres from "npm:postgres@3.4.5";

const arg = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const sec = arg("sec", 15), think = arg("think", 5) * 1000, copies = arg("copies", 20), pool = arg("pool", 3), P = 8800;
const fv = fakeVk({ port: P - 1, latency: 100, rps: 20 });
Deno.addSignalListener("SIGTERM", () => { stop(); Deno.exit(1); });
const stop = () => { for (const k of kids) try { k.kill(); } catch { /* уже закончил */ } };
const kids = Array.from({ length: copies }, (_, i) => new Deno.Command(Deno.execPath(), {
  args: ["run", "-A", "--no-check", new URL("./isolate.ts", import.meta.url).pathname, String(P + i), String(P - 1), String(pool), ...(Deno.args.includes("--old") ? ["--old"] : [])], stdout: "piped", stderr: "null",
}).spawn());
await Promise.all(kids.map(async (k) => { const r = k.stdout.getReader(); await r.read(); r.releaseLock(); }));
const MENU = [{ a: "nx" }, { a: "hero" }, { a: "map" }, { a: "go", l: 1 }, { a: "act", x: "hit" }, { a: "act", x: "hit" }, { a: "act", x: "guard" }, { a: "act", x: "hit" }, { a: "bag" }, { a: "cat", c: "life" }, { a: "q" }, { a: "find" }];
const sql = postgres(Deno.env.get("ELTAR_DB_URL")!, { max: 1 });
for (const n of Deno.args.filter((a) => /^\d+$/.test(a)).map(Number)) {
  const base = Date.now() % 1e8 * 10, times: number[] = [], waiting = new Map<number, () => void>();
  fv.st.onMsg = (p) => waiting.get(Number(p.peer_id ?? p.peer_ids))?.();
  Object.assign(fv.st, { by: {}, calls: 0, limited: 0, exec: 0, inExec: 0, msgs: 0 });
  const data = sql.json({ ...newPlayerData(Date.now()), kbv: 9, kbs: "home", sn: 20 } as never);
  await sql`insert into eltar.players (id, name, cls, gold, level, data) select ${base}::bigint + g, 'Игрок', 'warrior', 100, 20, ${data} from generate_series(0, ${n - 1}::int) g`;
  const end = Date.now() + sec * 1000;
  let late = 0, id = 0, peak = 0;
  const watch = setInterval(async () => { peak = Math.max(peak, Number((await sql`select count(*) n from pg_stat_activity where application_name = 'postgres.js'`)[0].n)); }, 500);
  await Promise.all(Array.from({ length: n }, async (_, i) => {
    const u = base + i;
    await new Promise((r) => setTimeout(r, Math.random() * think));
    for (let k = i; Date.now() < end; k++) {
      const t = performance.now();
      const seen = new Promise<boolean>((r) => { const x = setTimeout(() => r(false), 20_000); waiting.set(u, () => (clearTimeout(x), r(true))); });
      const e = { type: "message_event", event_id: `c${base}-${id++}`, object: { user_id: u, peer_id: u, event_id: "e", payload: MENU[k % MENU.length], conversation_message_id: 1 } };
      fetch(`http://127.0.0.1:${P + Math.floor(Math.random() * copies)}`, { method: "POST", body: JSON.stringify(e) }).then((r) => r.body?.cancel()).catch(() => {});
      if (await seen) times.push(performance.now() - t); else late++;
      await new Promise((r) => setTimeout(r, think * (0.5 + Math.random())));
    }
  }));
  clearInterval(watch);
  const errs = (await Promise.all(kids.map((_, i) => fetch(`http://127.0.0.1:${P + i}`).then((r) => r.json() as Promise<string[]>)))).flat(), kind = new Map<string, number>();
  for (const e of errs) kind.set(e, (kind.get(e) ?? 0) + 1);
  times.sort((a, b) => a - b);
  const q = (x: number) => Math.round(times[Math.floor((times.length - 1) * x)] ?? 0), s = fv.st;
  console.log(`${n} игроков, копий ${copies}, соединений у копии ${pool}: нажатий ${times.length}, ответ: половина за ${q(0.5)} мс, 95% за ${q(0.95)}, худший ${q(1)}; без ответа ${late}; запросов к ВК ${s.calls} (${(s.calls / Math.max(1, times.length + late)).toFixed(1)} на нажатие), отказов ВК ${s.limited}; соединений с базой до ${peak}`);
  console.log('   ' + Object.entries(s.by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  for (const [e, c] of [...kind].sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`   ${c} × ${e}`);
}
await sql.end();
stop();
await fv.close();
Deno.exit(0);
