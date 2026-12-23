// Бот на своём сервере: события по Long Poll, расписания внутри, база рядом. Запускает systemd (server/install.sh).
// Настройки - в /etc/eltar.env: ELTAR_VK_TOKEN, ELTAR_DB_URL, необязательно ELTAR_ADMIN_IDS, ELTAR_OWNER_ID,
// ELTAR_WEB_URL (адрес сайта игры; без него вход через браузер закрыт: сервер слушает только себя, сайту сюда не дойти).

import { createApp } from "../supabase/functions/eltar/app.ts";
import { DONUT_EVENTS } from "../supabase/functions/eltar/donut.ts";
import { GROUP_EVENTS } from "../supabase/functions/eltar/mir.ts";
import { VkClient } from "../supabase/functions/eltar/vk.ts";
import { BatchVk } from "../supabase/functions/eltar/batch.ts";
import { longPoll } from "./longpoll.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const token = env("ELTAR_VK_TOKEN"), dbUrl = env("ELTAR_DB_URL");
if (!token || !dbUrl) throw new Error("Нужны ELTAR_VK_TOKEN и ELTAR_DB_URL (файл /etc/eltar.env)");

const client = new VkClient(token, "5.199", env("ELTAR_VK_API") || undefined);
const app = createApp({ token, dbUrl, pool: 16, selfUrl: "https://localhost/eltar", vk: new BatchVk(client), webUrl: env("ELTAR_WEB_URL") });
const gid = await app.groupId();
if (!gid) throw new Error("ВК не принял ключ сообщества");

// события теперь приходят сюда; старый адрес в Supabase убираем, чтобы не отвечать дважды
await app.vk.call("groups.setLongPollSettings", {
  group_id: gid, enabled: 1, api_version: "5.199", message_new: 1, message_event: 1,
  ...Object.fromEntries([...DONUT_EVENTS, ...GROUP_EVENTS].map((e) => [e, 1])),
});
const old = await app.vk.call<{ items?: { id: number; url: string }[] }>("groups.getCallbackServers", { group_id: gid });
for (const s of (old.items ?? []).filter((x) => x.url.endsWith("/functions/v1/eltar"))) {
  await app.vk.call("groups.deleteCallbackServer", { group_id: gid, server_id: s.id });
  console.log("старый адрес событий отключён:", s.id);
}

const stop = new AbortController();
const MIN = 60_000;
/** Расписание: следующий запуск не начинается, пока идёт прошлый. */
function every(name: string, ms: number, fn: () => Promise<unknown>): void {
  let busy = false;
  setInterval(async () => {
    if (busy || stop.signal.aborted) return;
    busy = true;
    try {
      await fn();
    } catch (e) {
      console.error(name, e);
      await app.store.logError(name, String((e as Error).message)).catch(() => {});
    } finally {
      busy = false;
    }
  }, ms);
}
every("autobattle", MIN, () => app.bot.autoBattleSweep());
every("captcha", MIN, () => app.bot.captchaSweep());
every("remind", MIN, () => app.bot.remindSweep());
every("outbox", MIN / 2, () => app.bot.outboxSweep());
every("tick", 10 * MIN, () => app.bot.tick());
every("cleanup", 60 * MIN, () => app.store.cleanup());
every("cover", 15 * MIN, () => app.handle(new Request("http://localhost/eltar?cover=live")));

for (const s of ["SIGTERM", "SIGINT"] as const) {
  Deno.addSignalListener(s, () => {
    console.log("останавливаюсь: доделываю начатое");
    stop.abort();
    setTimeout(() => Deno.exit(0), 28_000);
  });
}
// служебная страница только для самого сервера: «eltar status», ?tick=1, ?setup=1 не трогаем (он вернул бы старый адрес)
const http = Deno.serve({ hostname: "127.0.0.1", port: Number(env("ELTAR_PORT") || 8787), onListen: () => {} }, (req) =>
  new URL(req.url).searchParams.has("setup") ? new Response("на сервере настройка не нужна\n") : app.handle(req));

console.log(`Хроники Эльтара: сообщество ${gid}, слушаю события`);
await longPoll({
  vk: app.vk, groupId: gid, onEvent: app.process, max: 60, signal: stop.signal,
  load: async () => (await app.store.kvGet("lp_ts")) ?? "", save: (ts) => app.store.kvSet("lp_ts", ts),
});
await http.shutdown();
await app.close();
Deno.exit(0);
