// Записи на стену группы по графику: отдаём ВК с датой выхода, дальше он публикует сам.
interface Vk { call<T>(method: string, params: Record<string, unknown>): Promise<T> }
interface Kv { kvGet(k: string): Promise<string | null | undefined>; kvSet(k: string, v: string): Promise<unknown> }
export interface QueuedPost { n: number; at: number; text: string; /** картинки и гифки: имена файлов из assets/wall, до 10 */ pics?: string[] }

const BASE = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/wall";

/** Ключу сообщества загрузка на стену закрыта (ошибка 27), поэтому берём картинку, загруженную для сообщений. */
async function photo(vk: Vk, name: string, get: typeof fetch): Promise<string> {
  if (!/^[a-z0-9_-]+\.jpg$/.test(name)) throw new Error(`странное имя файла ${name}`);
  const img = await get(`${BASE}/${name}`);
  if (!img.ok) throw new Error(`файл ${name}: HTTP ${img.status}`);
  const server = await vk.call<{ upload_url: string }>("photos.getMessagesUploadServer", { peer_id: 0 });
  const form = new FormData();
  form.append("photo", new Blob([await img.arrayBuffer()], { type: "image/jpeg" }), name);
  const up = await (await get(server.upload_url, { method: "POST", body: form })).json().catch(() => null);
  if (!up?.photo || up.photo === "[]") throw new Error(`ВК не принял ${name}`);
  const ph = (await vk.call<{ id: number; owner_id: number; access_key?: string }[]>("photos.saveMessagesPhoto", { photo: up.photo, server: up.server, hash: up.hash }))?.[0];
  if (!ph?.id) throw new Error(`ВК не сохранил ${name}`);
  return `photo${ph.owner_id}_${ph.id}${ph.access_key ? `_${ph.access_key}` : ""}`;
}

/** Гифка уходит документом: на стене она проигрывается сама. Грузим через сообщения (на стену ключу нельзя, ошибка 15), peer - кто уже писал боту, ему ничего не приходит. */
async function gif(vk: Vk, name: string, peer: number, get: typeof fetch): Promise<string> {
  if (!/^[a-z0-9_-]+\.gif$/.test(name)) throw new Error(`странное имя файла ${name}`);
  const img = await get(`${BASE}/${name}`);
  if (!img.ok) throw new Error(`файл ${name}: HTTP ${img.status}`);
  const server = await vk.call<{ upload_url: string }>("docs.getMessagesUploadServer", { type: "doc", peer_id: peer });
  const form = new FormData();
  form.append("file", new Blob([await img.arrayBuffer()], { type: "image/gif" }), name);
  const up = await (await get(server.upload_url, { method: "POST", body: form })).json().catch(() => null);
  if (!up?.file) throw new Error(`ВК не принял ${name}`);
  const d = (await vk.call<{ doc?: { id: number; owner_id: number; access_key?: string } }>("docs.save", { file: up.file, title: "Хроники Эльтара" }))?.doc;
  if (!d?.id) throw new Error(`ВК не сохранил ${name}`);
  return `doc${d.owner_id}_${d.id}${d.access_key ? `_${d.access_key}` : ""}`;
}

/** Картинка без фона вместо стикера (assets/<имя>.png): в переписке видна без рамки. */
export async function graffiti(vk: Vk, name: string, peer: number, get: typeof fetch = fetch): Promise<string> {
  const img = await get(`${BASE.replace(/\/assets\/.*$/, "/assets")}/${name}.png`);
  if (!img.ok) throw new Error(`файл ${name}: HTTP ${img.status}`);
  const server = await vk.call<{ upload_url: string }>("docs.getMessagesUploadServer", { type: "graffiti", peer_id: peer });
  const form = new FormData();
  form.append("file", new Blob([await img.arrayBuffer()], { type: "image/png" }), `${name}.png`);
  const up = await (await get(server.upload_url, { method: "POST", body: form })).json().catch(() => null);
  if (!up?.file) throw new Error(`ВК не принял ${name}: ${JSON.stringify(up).slice(0, 120)}`);
  const r = await vk.call<{ graffiti?: { id: number; owner_id: number; access_key?: string }; doc?: { id: number; owner_id: number; access_key?: string } }>("docs.save", { file: up.file }), d = r.graffiti ?? r.doc;
  if (!d?.id) throw new Error(`ВК не сохранил ${name}`);
  return `doc${d.owner_id}_${d.id}${d.access_key ? `_${d.access_key}` : ""}`;
}

/** За один вызов до limit записей. Запись уходит из очереди только после ответа ВК, первая же ошибка останавливает очередь. */
export async function queuePosts(vk: Vk, kv: Kv, gid: number, now: number, limit = 10, get: typeof fetch = fetch, peer = 0): Promise<string> {
  const raw = (await kv.kvGet("post_queue")) ?? "";
  if (!raw.trim()) return "посты: очередь пуста";
  const list = JSON.parse(raw) as QueuedPost[];
  let done = 0;
  while (done < limit && list.length) {
    const p = list[0];
    if (!p.text?.trim() || p.at * 1000 < now + 120_000) return `посты: отложено ${done}, №${p.n} пропущен по времени или пустой, осталось ${list.length}`;
    let id: number;
    try {
      // ВК через раз отвечает пустотой: пробуем каждую картинку до 4 раз, загруженные сразу запоминаем в очереди
      const pics = p.pics ?? [];
      for (let i = 0; i < pics.length; i++) {
        for (let k = 1; !/^(photo|doc)-?\d/.test(pics[i]); k++) {
          try {
            pics[i] = pics[i].endsWith(".gif") ? await gif(vk, pics[i], peer, get) : await photo(vk, pics[i], get);
          } catch (e) {
            if (k >= 4) throw e;
            await new Promise((ok) => setTimeout(ok, 500 * k));
          }
        }
        await kv.kvSet("post_queue", JSON.stringify(list));
      }
      // guid не даёт ВК создать вторую такую же запись при повторе
      id = (await vk.call<{ post_id: number }>("wall.post", { owner_id: -gid, from_group: 1, message: p.text, publish_date: p.at, attachments: pics.join(",") || undefined, guid: `eltar-post-${p.n}` })).post_id;
    } catch (e) {
      return `посты: отложено ${done}, на №${p.n} ошибка: ${(e as Error).message}, осталось ${list.length}`;
    }
    list.shift();
    done++;
    await kv.kvSet("post_done", `${(await kv.kvGet("post_done")) ?? ""}${p.n}:${id} `);
    await kv.kvSet("post_queue", list.length ? JSON.stringify(list) : "");
  }
  return `посты: отложено ${done}, осталось ${list.length}`;
}

/** Одноразовый ключ: его SHA-256 заранее кладут в eltar.kv «post_key» из базы. */
export async function keyOk(kv: Kv, key: string): Promise<boolean> {
  const want = (await kv.kvGet("post_key")) ?? "";
  const got = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))), (b) => b.toString(16).padStart(2, "0")).join("");
  return key.length >= 32 && want.length === 64 && got === want;
}

/** Канал сообщества в мессенджере. Пустой текст - только проверка доступа, ничего не отправляем. */
export async function channelPost(vk: Vk, kv: Kv, gid: number, key: string, body: string): Promise<string> {
  if (!(await keyOk(kv, key))) return "нет доступа";
  await kv.kvSet("post_key", "");
  const message = body.trim(), show = (r: unknown) => JSON.stringify(r).slice(0, 900);
  const run = (m: string, p: Record<string, unknown>) => vk.call<unknown>(m, p).then((r) => `${m}: ${show(r)}`, (e) => `${m}: ошибка ${(e as Error).message}`);
  if (message) return await run("messages.send", { peer_id: -gid, message, random_id: Math.floor(Math.random() * 2 ** 31), dont_parse_links: 0 });
  return (await Promise.all([
    run("messages.getConversationsById", { peer_ids: -gid }),
    run("messages.getHistory", { peer_id: -gid, count: 1 }),
    run("groups.getById", { group_id: gid, fields: "channel,has_channel,main_section,can_message" }),
  ])).join("\n");
}

/** Положить график в очередь. Пускает одноразовый ключ. */
export async function loadPosts(kv: Kv, key: string, body: string): Promise<string> {
  if (!(await keyOk(kv, key))) return "нет доступа";
  const list = JSON.parse(body) as QueuedPost[];
  if (!Array.isArray(list) || list.length > 200 || list.some((p) => !(p.n > 0) || !(p.at > 0) || typeof p.text !== "string" || (p.pics !== undefined && (!Array.isArray(p.pics) || p.pics.length > 10)) || !p.text.trim())) return "посты: список не похож на график";
  await kv.kvSet("post_key", "");
  await kv.kvSet("post_queue", JSON.stringify(list));
  return `посты: в очереди ${list.length}`;
}
