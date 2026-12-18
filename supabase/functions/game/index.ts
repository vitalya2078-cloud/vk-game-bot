// Точка входа: Callback API ВКонтакте → Supabase Edge Function.
// Секреты функции (Supabase → Edge Functions → Secrets):
//   VK_TOKEN   — ключ доступа сообщества (сообщения, управление)
//   VK_SECRET  — «секретный ключ» из настроек Callback API сообщества
//   ADMIN_IDS  — id ВК админов игры через запятую (необязательно)
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.

import { createClient } from "npm:@supabase/supabase-js@2";
import { Bot } from "./bot.ts";
import { Store } from "./store.ts";
import { VkClient } from "./vk.ts";

const env = (k: string) => Deno.env.get(k) ?? "";

const VK_TOKEN = env("VK_TOKEN");
const VK_SECRET = env("VK_SECRET");
const ADMIN_IDS = env("ADMIN_IDS").split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0);

const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const store = new Store(async (fn, args) => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
});
const vk = new VkClient(VK_TOKEN);
let groupId = 0;
let confirmation = "";

async function myGroupId(): Promise<number> {
  if (!groupId) {
    const r = await vk.call<any>("groups.getById", {});
    const g = Array.isArray(r) ? r[0] : r?.groups?.[0];
    groupId = Number(g?.id ?? 0);
  }
  return groupId;
}

const bot = new Bot({ store, vk, adminIds: ADMIN_IDS, groupId: () => myGroupId().catch(() => 0) });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const ok = () => new Response("ok", { headers: { "content-type": "text/plain" } });

async function process(body: any): Promise<void> {
  const eventId = String(body.event_id ?? "");
  if (eventId && !(await store.claimEvent(eventId))) return; // ВК прислал повтор
  if (body.type === "message_new") {
    await bot.onMessage(body.object?.message ?? body.object);
  } else if (body.type === "message_event") {
    await bot.onEvent(body.object);
  }
  if (Math.random() < 0.01) await store.cleanup().catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(`Хроники Эльтара: бот работает`, { status: 200 });
  if (!VK_TOKEN || !VK_SECRET) {
    console.error("VK_TOKEN или VK_SECRET не заданы");
    return new Response("not configured", { status: 500 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (typeof body?.secret !== "string" || !safeEqual(body.secret, VK_SECRET)) {
    return new Response("forbidden", { status: 403 });
  }
  const gid = await myGroupId().catch(() => 0);
  if (gid && Number(body.group_id) !== gid) return new Response("wrong group", { status: 403 });

  if (body.type === "confirmation") {
    if (!confirmation) {
      const r = await vk.call<{ code: string }>("groups.getCallbackConfirmationCode", { group_id: body.group_id });
      confirmation = r.code;
    }
    return new Response(confirmation, { headers: { "content-type": "text/plain" } });
  }

  const job = process(body).catch((e) => console.error("handler", e));
  // Отвечаем ВК сразу, обработка идёт в фоне (иначе ВК может прислать событие повторно).
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(job);
  else await job;
  return ok();
});
