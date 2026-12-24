import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { loadPosts, queuePosts } from "../supabase/functions/eltar/posts.ts";

Deno.test("посты: уходят с датой, ошибка оставляет запись в очереди", async () => {
  const kv = new Map<string, string>(), sent: any[] = [], now = 1_800_000_000_000, at = now / 1000 + 3600;
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v) };
  let bad = 0;
  let up = 0;
  const get = (async (u: string) => u === "https://up" ? (up++ % 2 ? Response.json({ photo: "x", server: 1, hash: "h" }) : new Response("<!DOCTYPE")) : new Response("jpg")) as unknown as typeof fetch;
  const vk = { call: async (m: string, p: any) => {
    if (m === "photos.getMessagesUploadServer") return { upload_url: "https://up" } as any;
    if (m === "photos.saveMessagesPhoto") return [{ id: 9, owner_id: -5, access_key: "k" }] as any;
    if (p.message === "три" && bad++ === 0) throw new Error("VK 214"); sent.push(p); return { post_id: sent.length } as any; } };
  kv.set("post_queue", JSON.stringify([{ n: 1, at, text: "раз" }, { n: 2, at, text: "два", pics: ["a.jpg", "b.jpg"] }, { n: 3, at, text: "три" }]));
  assertMatch(await queuePosts(vk, store, 5, now, 1), /отложено 1, осталось 2/);
  assertEquals([sent[0].owner_id, sent[0].publish_date, sent[0].from_group], [-5, at, 1]);
  assertMatch(await queuePosts(vk, store, 5, now, 10, get), /отложено 1, на №3 ошибка: VK 214, осталось 1/);
  assertMatch(await queuePosts(vk, store, 5, now, 10, get), /отложено 1, осталось 0/);
  assertEquals([sent[0].attachments, sent[1].attachments], [undefined, "photo-5_9_k,photo-5_9_k"]);
  assertEquals([kv.get("post_queue"), kv.get("post_done"), sent.length], ["", "1:1 2:2 3:3 ", 3]);
  assertMatch(await queuePosts(vk, store, 5, now, 10, get), /пуста/);
  kv.set("post_queue", JSON.stringify([{ n: 4, at: now / 1000 - 5, text: "поздно" }]));
  assertMatch(await queuePosts(vk, store, 5, now, 10, get), /пропущен/);
  assertEquals(sent.length, 3);
});

Deno.test("посты: загрузка только по одноразовому ключу", async () => {
  const kv = new Map<string, string>(), key = "k".repeat(40), body = JSON.stringify([{ n: 1, at: 5, text: "раз" }]);
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v) };
  assertEquals(await loadPosts(store, "", body), "нет доступа");
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))), (b) => b.toString(16).padStart(2, "0")).join("");
  kv.set("post_key", h);
  assertEquals(await loadPosts(store, "x".repeat(40), body), "нет доступа");
  assertMatch(await loadPosts(store, key, "[]x").catch((e) => String(e)), /SyntaxError/);
  assertEquals(await loadPosts(store, key, body), "посты: в очереди 1");
  assertEquals([await loadPosts(store, key, body), kv.get("post_queue")], ["нет доступа", body]);
});
