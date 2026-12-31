// Точка входа Телеграма: Bot API → Supabase Edge Function «eltar-tg».
// Код тот же, что у бота ВК, а мир свой: люди, герои, группы, топы и золото лежат в схеме eltar_tg.
//   ELTAR_TG_TOKEN - ключ бота от @BotFather; после него один раз открыть /eltar-tg/tg?setup=1
//   ELTAR_VK_TOKEN - из него выводится ключ шифрования настроек и берётся номер сообщества для ссылок
// Хозяин: eltar_tg.kv owner_id и строка в eltar_tg.bot_admins.
// GET  /eltar-tg/tg?setup=1 - подключить бота, /eltar-tg/tg?face=1 - имя и аватар
// GET  /eltar-tg?tick=1, ?autobattle=1, ?outbox=1, ?captcha=1, ?remind=1 - расписания (pg_cron)
// POST /eltar-tg/tg         - события

import { createApp } from "./app.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const tg = env("ELTAR_TG_TOKEN").trim();
const app = tg ? createApp({
  token: env("ELTAR_VK_TOKEN"), tg, dbUrl: env("SUPABASE_DB_URL"), pool: 1,
  selfUrl: `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/eltar-tg`,
}) : null; // без ключа нельзя запускать бота вовсе: он пошёл бы в мир ВК

Deno.serve((req) => app ? app.handle(req) : new Response("ELTAR_TG_TOKEN не задан", { status: 500 }));
