// Полное развёртывание одной командой (используется в GitHub Actions):
//   1) миграции базы  2) секреты функции  3) выкладка функции  4) расписания pg_cron  5) настройка сообщества ВК.
// Нужные переменные окружения:
//   SUPABASE_ACCESS_TOKEN - личный токен Supabase (Account → Access Tokens). Единственная обязательная.
//   SUPABASE_PROJECT_REF  - id проекта, по умолчанию kapsula (borubfgvjhntepnijxxo)
//   VK_TOKEN              - необязательно: ключ сообщества. Без него секреты и настройка ВК не трогаются
//                           (ключ уже лежит в секретах функции).
//   ADMIN_IDS             - необязательно: id ВК админов игры через запятую
// В проекте Supabase всё бота — в схеме eltar, функция eltar, секреты ELTAR_*: можно жить рядом с другим приложением.
// Запуск: deno run -A scripts/deploy.ts [--only=db,secrets,function,vk]

const env = (k: string, required = true) => {
  const v = Deno.env.get(k) ?? "";
  if (required && !v) throw new Error(`Не задана переменная ${k}`);
  return v;
};

const TOKEN = env("SUPABASE_ACCESS_TOKEN");
const REF = env("SUPABASE_PROJECT_REF", false) || "borubfgvjhntepnijxxo";
const VK_TOKEN = env("VK_TOKEN", false);
const ADMIN_IDS = env("ADMIN_IDS", false);
const API = "https://api.supabase.com/v1";
const FUNCTION = "eltar";
const FUNCTION_URL = `https://${REF}.supabase.co/functions/v1/${FUNCTION}`;
const root = new URL("..", import.meta.url);

const only = (Deno.args.find((a) => a.startsWith("--only=")) ?? "").slice(7).split(",").filter(Boolean);
const step = (name: string) => only.length === 0 || only.includes(name);

if (!/^[a-z]{20}$/.test(REF)) throw new Error("SUPABASE_PROJECT_REF - 20 строчных латинских букв");

async function sb(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${path}: HTTP ${res.status} ${text.slice(0, 500)}`);
  try { return JSON.parse(text); } catch { return text; }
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
  const list = [{ name: "ELTAR_VK_TOKEN", value: VK_TOKEN }];
  if (ADMIN_IDS) list.push({ name: "ELTAR_ADMIN_IDS", value: ADMIN_IDS });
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

// Расписания бота (pg_cron + pg_net). Пересоздаются при каждой выкладке, только задания eltar-*.
const CRON: [string, string, string][] = [
  ["eltar-tick", "*/10 * * * *", `select net.http_get('${FUNCTION_URL}?tick=1', timeout_milliseconds => 60000)`],
  ["eltar-autobattle", "* * * * *", `select net.http_get('${FUNCTION_URL}?autobattle=1', timeout_milliseconds => 60000) where exists (select 1 from eltar.auto_battle_runs where status = 'active' and (next_at <= now() or ends_at <= now()))`],
  ["eltar-live-cover", "*/15 * * * *", `select net.http_get('${FUNCTION_URL}?cover=live', timeout_milliseconds => 60000)`],
  ["eltar-captcha", "* * * * *", `select net.http_get('${FUNCTION_URL}?captcha=1', timeout_milliseconds => 30000) where exists (select 1 from eltar.chat_captcha where until <= now())`],
  ["eltar-remind", "* * * * *", `select net.http_get('${FUNCTION_URL}?remind=1', timeout_milliseconds => 30000) where exists (select 1 from eltar.chat_reminders where not sent and at <= now()) or exists (select 1 from eltar.chat_notes where next_at <= now()) or exists (select 1 from eltar.chat_raids where status = 'active' and ends_at <= now()) or exists (select 1 from eltar.chat_tables where kind = 'quiz' and status = 'active' and until <= now()) or exists (select 1 from eltar.chats where ext->'su' ? 'n' and (ext->'su'->>'n')::bigint <= extract(epoch from now()) * 1000)`],
  ["eltar-outbox", "* * * * *", `select net.http_get('${FUNCTION_URL}?outbox=1', timeout_milliseconds => 60000) where exists (select 1 from eltar.outbox)`],
  ["eltar-backup", "7 0 * * *", "select eltar.g_backup()"],
];

async function cron() {
  for (const [name, schedule, command] of CRON) {
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
    await sb(`/projects/${REF}/database/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `select cron.schedule(${q(name)}, ${q(schedule)}, ${q(command)})` }),
    });
    console.log(`✓ расписание ${name}: ${schedule}`);
  }
}

// Настройку сообщества делает сама функция (GET ?setup=1): у неё есть ключ ВК и она знает свой адрес.
async function setupVk() {
  const res = await fetch(`${FUNCTION_URL}?setup=1`);
  const body = await res.text();
  console.log(body);
  if (!res.ok) throw new Error("Настройка сообщества не удалась");
}

if (step("db")) await migrate();
if (step("secrets") && VK_TOKEN) await secrets();
if (step("function")) await deployFunction();
if (step("cron")) await cron();
if (step("vk") && VK_TOKEN) await setupVk();
console.log("Готово.");
