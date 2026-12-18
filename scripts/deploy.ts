// Полное развёртывание одной командой (используется в GitHub Actions):
//   1) миграции базы  2) секреты функции  3) выкладка функции  4) настройка сообщества ВК.
// Нужные переменные окружения:
//   SUPABASE_ACCESS_TOKEN — личный токен Supabase (Account → Access Tokens)
//   SUPABASE_PROJECT_REF  — id проекта (20 букв из адреса https://<ref>.supabase.co)
//   VK_TOKEN              — ключ доступа сообщества (права: сообщения, управление)
//   ADMIN_IDS             — необязательно: id ВК админов игры через запятую
// Запуск: deno run -A scripts/deploy.ts [--only=db,secrets,function,vk]

const env = (k: string, required = true) => {
  const v = Deno.env.get(k) ?? "";
  if (required && !v) throw new Error(`Не задана переменная ${k}`);
  return v;
};

const TOKEN = env("SUPABASE_ACCESS_TOKEN");
const REF = env("SUPABASE_PROJECT_REF");
const VK_TOKEN = env("VK_TOKEN");
const ADMIN_IDS = env("ADMIN_IDS", false);
const API = "https://api.supabase.com/v1";
const FUNCTION = "game";
const FUNCTION_URL = `https://${REF}.supabase.co/functions/v1/${FUNCTION}`;
const root = new URL("..", import.meta.url);

const only = (Deno.args.find((a) => a.startsWith("--only=")) ?? "").slice(7).split(",").filter(Boolean);
const step = (name: string) => only.length === 0 || only.includes(name);

if (!/^[a-z]{20}$/.test(REF)) throw new Error("SUPABASE_PROJECT_REF — 20 строчных латинских букв");

// Секрет Callback API выводится из ключа ВК: владельцу не нужно придумывать и хранить ещё один секрет.
async function deriveSecret(): Promise<string> {
  const data = new TextEncoder().encode(`eltar-callback:${VK_TOKEN}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

async function sb(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${path}: HTTP ${res.status} ${text.slice(0, 500)}`);
  try { return JSON.parse(text); } catch { return text; }
}

async function vk(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  body.set("access_token", VK_TOKEN);
  body.set("v", "5.199");
  const res = await fetch(`https://api.vk.com/method/${method}`, { method: "POST", body });
  const json = await res.json();
  if (json.error) throw new Error(`VK ${method}: ${json.error.error_code} ${json.error.error_msg}`);
  return json.response;
}

async function migrate() {
  const dir = new URL("supabase/migrations/", root);
  const files = [...Deno.readDirSync(dir)].filter((f) => f.name.endsWith(".sql")).map((f) => f.name).sort();
  for (const f of files) {
    const query = await Deno.readTextFile(new URL(f, dir));
    await sb(`/projects/${REF}/database/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query }),
    });
    console.log(`✓ миграция ${f}`);
  }
}

async function secrets() {
  const list = [
    { name: "VK_TOKEN", value: VK_TOKEN },
    { name: "VK_SECRET", value: await deriveSecret() },
  ];
  if (ADMIN_IDS) list.push({ name: "ADMIN_IDS", value: ADMIN_IDS });
  await sb(`/projects/${REF}/secrets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(list),
  });
  console.log(`✓ секреты функции: ${list.map((s) => s.name).join(", ")}`);
}

async function deployFunction() {
  const dir = new URL(`supabase/functions/${FUNCTION}/`, root);
  const form = new FormData();
  form.append("metadata", JSON.stringify({ entrypoint_path: "index.ts", name: FUNCTION, verify_jwt: false }));
  for (const f of [...Deno.readDirSync(dir)].filter((f) => f.isFile && f.name.endsWith(".ts"))) {
    const bytes = await Deno.readFile(new URL(f.name, dir));
    form.append("file", new File([bytes], f.name, { type: "application/typescript" }));
  }
  const r = await sb(`/projects/${REF}/functions/deploy?slug=${FUNCTION}`, { method: "POST", body: form });
  console.log(`✓ функция ${FUNCTION} выложена (версия ${r?.version ?? "?"})`);
  // Проверка, что функция отвечает
  for (let i = 0; i < 10; i++) {
    const res = await fetch(FUNCTION_URL).catch(() => null);
    const text = res ? await res.text() : "";
    if (res?.ok) {
      console.log(`✓ функция отвечает: ${text.slice(0, 60)}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Функция не отвечает на GET после выкладки");
}

async function setupVk() {
  const g = await vk("groups.getById", {});
  const group = Array.isArray(g) ? g[0] : g.groups[0];
  const gid = Number(group.id);
  console.log(`• сообщество: ${group.name} (id ${gid})`);
  await vk("groups.setSettings", {
    group_id: gid, messages: 1, bots_capabilities: 1, bots_start_button: 1, bots_add_to_chat: 1,
  });
  console.log("✓ сообщения, кнопки, «Начать» и беседы включены");

  const secret = await deriveSecret();
  const servers = (await vk("groups.getCallbackServers", { group_id: gid })).items ?? [];
  let server = servers.find((s: any) => s.url === FUNCTION_URL);
  if (server) {
    await vk("groups.editCallbackServer", { group_id: gid, server_id: server.id, url: FUNCTION_URL, title: "eltar", secret_key: secret });
  } else {
    const r = await vk("groups.addCallbackServer", { group_id: gid, url: FUNCTION_URL, title: "eltar", secret_key: secret });
    server = { id: r.server_id };
  }
  await vk("groups.setCallbackSettings", {
    group_id: gid, server_id: server.id, api_version: "5.199",
    message_new: 1, message_event: 1, message_reply: 0, message_allow: 0, message_deny: 0,
  });
  for (let i = 0; i < 10; i++) {
    const s = ((await vk("groups.getCallbackServers", { group_id: gid, server_ids: server.id })).items ?? [])[0];
    console.log(`• статус Callback-сервера: ${s?.status}`);
    if (s?.status === "ok") {
      console.log(`✓ бот подключён к сообществу: https://vk.com/club${gid}`);
      return;
    }
    if (s?.status === "failed") throw new Error("ВК не смог подтвердить сервер — проверьте логи функции в Supabase");
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("ВК так и не подтвердил сервер (статус не ok)");
}

if (step("db")) await migrate();
if (step("secrets")) await secrets();
if (step("function")) await deployFunction();
if (step("vk")) await setupVk();
console.log("Готово.");
