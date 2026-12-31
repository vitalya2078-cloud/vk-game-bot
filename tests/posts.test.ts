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

Deno.test("канал: без ключа закрыт, ключ одноразовый, пустой текст ничего не отправляет", async () => {
  const { channelPost } = await import("../supabase/functions/eltar/posts.ts");
  const key = "k".repeat(40), m = new Map<string, string>(), calls: string[] = [];
  const hash = async () => m.set("post_key", Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))), (b) => b.toString(16).padStart(2, "0")).join(""));
  const kv = { kvGet: (k: string) => Promise.resolve(m.get(k)), kvSet: (k: string, v: string) => Promise.resolve(m.set(k, v)) };
  // deno-lint-ignore no-explicit-any
  const vk = { call: (x: string, p: any) => (calls.push(`${x} ${p.peer_id ?? ""}`), Promise.resolve(1 as any)) };
  const eq = (a: unknown, b: unknown) => { if (a !== b) throw new Error(`${a} != ${b}`); };
  eq(await channelPost(vk, kv, 5, key, "текст"), "нет доступа");
  eq(calls.length, 0);
  await hash();
  await channelPost(vk, kv, 5, key, " ");
  eq(calls.some((c) => c.startsWith("messages.send")), false);
  eq(await channelPost(vk, kv, 5, key, "текст"), "нет доступа");
  await hash();
  await channelPost(vk, kv, 5, key, "текст");
  eq(calls.at(-1), "messages.send -5");
});

Deno.test("посты: гифка уходит документом", async () => {
  const kv = new Map<string, string>(), sent: any[] = [], now = 1_800_000_000_000;
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v) };
  const get = (async (u: string) => u === "https://up" ? Response.json({ file: "f" }) : new Response("gif")) as unknown as typeof fetch;
  const vk = { call: async (m: string, p: any) => {
    if (m === "docs.getMessagesUploadServer") return { upload_url: "https://up" } as any;
    if (m === "docs.save") return { type: "doc", doc: { id: 7, owner_id: 9 } } as any;
    sent.push(p); return { post_id: 1 } as any; } };
  kv.set("post_queue", JSON.stringify([{ n: 1, at: now / 1000 + 3600, text: "раз", pics: ["a.gif"] }]));
  assertMatch(await queuePosts(vk, store, 5, now, 10, get), /отложено 1, осталось 0/);
  assertEquals(sent[0].attachments, "doc9_7");
});

Deno.test("посты: правка вышедшей записи, новую не создаёт", async () => {
  const kv = new Map<string, string>(), did: [string, any][] = [], now = 1_800_000_000_000;
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v) };
  const vk = { call: async (m: string, p: any) => { did.push([m, p]); return 1 as any; } };
  kv.set("post_queue", JSON.stringify([{ n: 1, at: 0, edit: 121, text: "раз", pics: ["doc9_7"] }]));
  assertMatch(await queuePosts(vk, store, 5, now, 10), /отложено 1, осталось 0/);
  assertEquals(did.map((x) => x[0]), ["wall.edit"]);
  assertEquals([did[0][1].post_id, did[0][1].attachments], [121, "doc9_7"]);
});
