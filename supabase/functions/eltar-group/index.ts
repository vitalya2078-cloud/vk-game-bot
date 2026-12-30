// Ведение сообщества «Хроник Эльтара» от имени владельца: настройки, ссылки, адреса, модерация, обложка.
// Ключ ВК - пользовательский токен владельца в секрете Group. Его никогда не выводить, не писать в журнал и не возвращать.
// Пускает по разовому ключу, как eltar-kod: в eltar.kv «grp_key» лежит «sha256(ключ) unix-время», дальше ключ бесполезен.
// POST /eltar-group/<ключ>  JSON {calls: [{m: "groups.getSettings", p: {...}}, ...]}  -> {group_id, results: [{m, ok, r | code, msg}]}
//   Вызов «cover» {m: "cover", p: {url}} - загрузить обложку с картинки из хранилища eltar-media этого проекта.
// group_id подставляется сам, если в p его нет. Разрешены только методы из ALLOW; посты, комментарии, сообщения, руководители и личный аккаунт закрыты.
import postgres from "npm:postgres@3.4.5";

const GROUP_ID = 244347792; // vk.com/eltarhroniks, номер из eltar.kv gid:* (бот узнал его у ВК своим ключом)
// ключ берётся только из секрета «Group» (решение владельца 30.12); прежний VK_USER_TOKEN больше не читается
const RAW = (Deno.env.get("Group") ?? "").trim();
// в секрет могли вставить всю ссылку после входа (…#access_token=…&expires_in=…): берём из неё только ключ
const TOKEN = RAW.match(/access_token=([^&#\s]+)/)?.[1] ?? RAW;
const EXPIRES = RAW.match(/expires_in=(\d+)/)?.[1] ?? "";
const MEDIA = `${(Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "")}/storage/v1/object/public/eltar-media/`;
const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "", { max: 1, prepare: false });

// Только чтение и настройки сообщества. Чего здесь нет - того функция не сделает.
const ALLOW = new Set([
  // чтение
  "users.get", "account.getAppPermissions", "groups.getById", "groups.getSettings", "groups.getAddresses", "groups.getBanned",
  "groups.getRequests", "groups.getTagList", "wall.get", "wall.getById", "photos.getAlbums", "video.getAlbums", "market.get",
  // настройки сообщества
  "groups.edit", "groups.addAddress", "groups.editAddress", "groups.deleteAddress", "groups.toggleMarket",
  "groups.addLink", "groups.editLink", "groups.deleteLink", "groups.reorderLink",
  // модерация
  "groups.ban", "groups.unban", "groups.approveRequest", "wall.pin", "wall.unpin", "wall.closeComments", "wall.openComments",
  // разделы
  "photos.createAlbum", "photos.editAlbum", "video.addAlbum", "video.editAlbum",
]);

const no = (s: number) => new Response(null, { status: s });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Убирает ключ из любого текста на выход: на случай, если ВК вернёт его в ошибке. */
function scrub<T>(v: T): T {
  if (!TOKEN) return v;
  return JSON.parse(JSON.stringify(v).split(RAW).join("***").split(TOKEN).join("***"));
}

async function allowed(key: string): Promise<boolean> {
  if (!/^[0-9a-f]{48}$/.test(key)) return false;
  const row: string = (await sql`select value from eltar.kv where key = 'grp_key'`)[0]?.value ?? "";
  const [h, till] = row.split(" ");
  return Number(till) > Date.now() / 1000 && h === hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
}

class VkErr extends Error {
  constructor(readonly code: number, msg: string) { super(msg); }
}

async function vk(method: string, params: Record<string, unknown>): Promise<any> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  body.set("access_token", TOKEN);
  body.set("v", "5.199");
  const res = await fetch(`https://api.vk.com/method/${method}`, { method: "POST", body, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new VkErr(-res.status, `HTTP ${res.status}`);
  const j = await res.json();
  // request_params из ошибки не берём: там могут быть параметры запроса
  if (j.error) throw new VkErr(Number(j.error.error_code), String(j.error.error_msg ?? "unknown"));
  return j.response;
}

async function cover(p: Record<string, unknown>): Promise<unknown> {
  const url = String(p.url ?? "");
  if (!url.startsWith(MEDIA) || url.includes("..")) throw new VkErr(0, "картинка только из хранилища eltar-media");
  const img = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!img.ok) throw new VkErr(0, `картинка: HTTP ${img.status}`);
  const up = await vk("photos.getOwnerCoverPhotoUploadServer", { group_id: GROUP_ID, crop_x: 0, crop_y: 0, crop_x2: p.w ?? 1920, crop_y2: p.h ?? 768 });
  const form = new FormData();
  form.append("photo", new Blob([await img.arrayBuffer()]), url.split("/").pop() ?? "cover.jpg");
  const r = await (await fetch(up.upload_url, { method: "POST", body: form, signal: AbortSignal.timeout(30000) })).json();
  if (!r.hash) throw new VkErr(0, "ВК не принял картинку");
  return await vk("photos.saveOwnerCoverPhoto", { hash: r.hash, photo: r.photo });
}

Deno.serve(async (req) => {
  const key = new URL(req.url).pathname.match(/\/eltar-group\/([^/]+)\/?$/)?.[1] ?? "";
  if (req.method !== "POST" || !(await allowed(key).catch(() => false))) return no(404);
  if (!TOKEN) return Response.json({ error: "нет секрета Group" }, { status: 500 });
  const { calls } = await req.json().catch(() => ({})) as { calls?: { m: string; p?: Record<string, unknown> }[] };
  if (!Array.isArray(calls) || !calls.length || calls.length > 25) return no(400);
  const results = [];
  for (const c of calls) {
    const m = String(c?.m ?? ""), p = { ...(c?.p ?? {}) };
    try {
      if (m === "cover") results.push({ m, ok: true, r: await cover(p) });
      // вид ключа без самого ключа: помогает понять, что вставили в секрет не то
      else if (m === "diag") results.push({ m, ok: true, r: { raw_len: RAW.length, len: TOKEN.length, expires_in: EXPIRES, kind: TOKEN.match(/^vk\d\.a\./)?.[0] ?? "", url: /https?:|access_token=/.test(RAW), amp: TOKEN.includes("&"), quote: /["'«»]/.test(TOKEN), space: /\s/.test(TOKEN) } });
      else if (!ALLOW.has(m)) results.push({ m, ok: false, code: 0, msg: "метод закрыт" });
      else {
        if (m.startsWith("groups.") && p.group_id === undefined) p.group_id = GROUP_ID;
        if (/^(wall|photos|video|market)\./.test(m) && p.owner_id === undefined && !/Album$/.test(m)) p.owner_id = -GROUP_ID; // у createAlbum/editAlbum свои параметры - передавать явно
        results.push({ m, ok: true, r: await vk(m, p) });
      }
    } catch (e) {
      const err = e as VkErr;
      results.push({ m, ok: false, code: err.code ?? 0, msg: String(err.message ?? "ошибка") });
    }
    await new Promise((r) => setTimeout(r, 350)); // пользовательский ключ: не больше 3 запросов в секунду
  }
  return Response.json(scrub({ group_id: GROUP_ID, results }), { headers: { "cache-control": "no-store" } });
});
