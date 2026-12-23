// Записи на стену группы по графику: отдаём ВК с датой выхода, дальше он публикует сам.
interface Vk { call<T>(method: string, params: Record<string, unknown>): Promise<T> }
interface Kv { kvGet(k: string): Promise<string | null | undefined>; kvSet(k: string, v: string): Promise<unknown> }
export interface QueuedPost { n: number; at: number; text: string }

/** За один вызов до limit записей. Запись уходит из очереди только после ответа ВК, первая же ошибка останавливает очередь. */
export async function queuePosts(vk: Vk, kv: Kv, gid: number, now: number, limit = 10): Promise<string> {
  const raw = (await kv.kvGet("post_queue")) ?? "";
  if (!raw.trim()) return "посты: очередь пуста";
  const list = JSON.parse(raw) as QueuedPost[];
  let done = 0;
  while (done < limit && list.length) {
    const p = list[0];
    if (!p.text?.trim() || p.at * 1000 < now + 120_000) return `посты: отложено ${done}, №${p.n} пропущен по времени или пустой, осталось ${list.length}`;
    let id: number;
    try {
      // guid не даёт ВК создать вторую такую же запись при повторе
      id = (await vk.call<{ post_id: number }>("wall.post", { owner_id: -gid, from_group: 1, message: p.text, publish_date: p.at, guid: `eltar-post-${p.n}` })).post_id;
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
