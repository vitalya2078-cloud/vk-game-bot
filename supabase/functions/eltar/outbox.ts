// Отправка многим: ВК принимает до 100 получателей за один вызов. Большие рассылки идут через очередь в базе
// (eltar.outbox) и досылаются по расписанию (?outbox=1), даже если функцию прервали на середине.

import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const OUT = { chunk: 100, tries: 3, ms: 40_000, gapMs: 60 };
/** Ошибки получателя: он закрыл сообщения или страница недоступна. */
const CLOSED = new Set([7, 901, 902]);

const rid = () => Math.floor(Math.random() * 2e9);
const codeOf = (e: unknown) => Number(String((e as Error)?.message ?? "").match(/VK (-?\d+)/)?.[1] ?? 0);

/** Одно сообщение сразу многим (до 100). Возвращает, скольким дошло; закрывших личку помечает. */
export async function sendChunk(vk: VkApi, store: Store, ids: number[], text: string, kb?: unknown, photo?: string): Promise<number> {
  if (!ids.length) return 0;
  const base = { random_id: rid(), message: text, dont_parse_links: 1, ...(kb ? { keyboard: JSON.stringify(kb) } : {}), ...(photo ? { attachment: photo } : {}) };
  if (ids.length === 1) {
    try {
      await vk.call("messages.send", { peer_id: ids[0], ...base });
      return 1;
    } catch (e) {
      if (!CLOSED.has(codeOf(e))) throw e;
      await store.markBlocked(ids).catch((x) => console.error("blocked", x));
      return 0;
    }
  }
  const r = await vk.call<{ peer_id: number; error?: { code?: number; error_code?: number } }[]>("messages.send", { peer_ids: ids.join(","), ...base });
  const bad = (Array.isArray(r) ? r : []).filter((x) => x.error);
  const closed = bad.filter((x) => CLOSED.has(Number(x.error!.code ?? x.error!.error_code))).map((x) => Number(x.peer_id));
  if (closed.length) await store.markBlocked(closed).catch((x) => console.error("blocked", x));
  return ids.length - bad.length;
}

const uniq = (ids: number[]) => [...new Set(ids.map(Number))].filter((x) => x > 0);

/** Небольшому кругу - сразу, большому - через очередь (первые части уходят тут же). */
export async function sendTo(vk: VkApi, store: Store, ids: number[], text: string, photo?: string): Promise<number> {
  ids = uniq(ids);
  if (ids.length > OUT.chunk) {
    await store.outAdd(text, ids, OUT.chunk);
    return (await drain(vk, store, OUT.ms / 2)).sent;
  }
  return sendChunk(vk, store, ids, text, undefined, photo).catch((e) => (console.error("sendTo", ids.length, e), 0));
}

/** Разослать очередь, пока есть время. */
export async function drain(vk: VkApi, store: Store, ms = OUT.ms): Promise<{ sent: number; parts: number }> {
  const end = Date.now() + ms;
  let sent = 0, parts = 0;
  while (Date.now() < end) {
    const x = await store.outTake();
    if (!x) break;
    parts++;
    try {
      sent += await sendChunk(vk, store, x.ids, x.text);
    } catch (e) {
      console.error("outbox", e);
      // ВК не принял часть целиком: вернём её в очередь и сделаем паузу
      if (x.tries + 1 < OUT.tries) await store.outAdd(x.text, x.ids, OUT.chunk, x.tries + 1);
      else await store.logError("outbox", `не ушло ${x.ids.length}: ${(e as Error).message}`).catch(() => {});
      break;
    }
    await new Promise((r) => setTimeout(r, OUT.gapMs));
  }
  return { sent, parts };
}

/** Выполнить для каждого, не больше n одновременно; stop() - хватит начинать новые. */
export async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length && !stop()) await fn(list[i++]);
  }));
}
