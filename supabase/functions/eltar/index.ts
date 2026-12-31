// Точка входа: Callback API ВКонтакте → Supabase Edge Function «eltar».
// Секреты функции (Supabase → Edge Functions → Secrets), с префиксом ELTAR_, чтобы не путаться
// с секретами других функций проекта:
//   ELTAR_VK_TOKEN  - ключ доступа сообщества (права: сообщения, управление сообществом)
//   ELTAR_TG_TOKEN  - необязательно: ключ бота Телеграма от @BotFather; после него один раз открыть /eltar/tg?setup=1
//   ELTAR_OWNER_ID - необязательно: id ВК владельца бота (фонд комиссий); иначе eltar.kv owner_id, иначе первый админ
//   ELTAR_ADMIN_IDS - необязательно: id ВК админов игры через запятую (ещё можно в таблицу eltar.bot_admins)
// SUPABASE_DB_URL и SUPABASE_URL Supabase подставляет сам. База - схема eltar, прямое подключение.
//
// GET  /eltar          - «бот работает»
// GET  /eltar?setup=1  - настроить сообщество: сообщения, кнопки, беседы, Callback-сервер, картинки (идемпотентно)
// GET  /eltar?setup=1&media=force - то же, но заново загрузить все картинки
// GET  /eltar?cover=live        - живая обложка (pg_cron, раз в 15 минут)
// GET  /eltar?tick=1            - расписание: мировой босс, сезон, напоминания (pg_cron, раз в 10 минут)
// POST /eltar          - события Callback API

import { createApp } from "./app.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const app = createApp({
  token: env("ELTAR_VK_TOKEN"), tg: env("ELTAR_TG_TOKEN").trim() || undefined, dbUrl: env("SUPABASE_DB_URL"), pool: 1, // копий бота много, а мест в базе 60: одно соединение на копию, запросы в нём идут подряд
  selfUrl: `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/eltar`,
});

Deno.serve(app.handle);
