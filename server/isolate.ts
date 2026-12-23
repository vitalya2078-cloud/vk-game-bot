// Одна копия функции для нагрузочной проверки: как в Supabase, у каждой своя память и свои соединения с базой. Запускает cloud.ts.
import { createApp } from "../supabase/functions/eltar/app.ts";
import { VkClient } from "../supabase/functions/eltar/vk.ts";

const [port, vkPort, pool] = Deno.args.slice(0, 3).map(Number);
const vk = new VkClient("x", "5.199", `http://127.0.0.1:${vkPort}/method`);
// --old: по-старому, каждое действие отдельным запросом
if (Deno.args.includes("--old")) Object.assign(vk, { pack: false });
const app = createApp({ token: "x", dbUrl: Deno.env.get("ELTAR_DB_URL")!, pool, selfUrl: "http://x", vk });
let errors: string[] = [];
console.error = (...a: unknown[]) => errors.push(a.map((x) => x instanceof Error ? x.message : String(x)).join(" ").slice(0, 120));
Deno.serve({ port, hostname: "127.0.0.1", onListen: () => console.log("готов") }, async (req) => {
  if (req.method === "GET") return Response.json(errors.splice(0));
  await app.process(await req.json()).catch((e) => errors.push(`потеряно: ${(e as Error).message}`));
  return new Response("ok");
});
