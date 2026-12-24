import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { sendStory } from "../supabase/functions/eltar/stories.ts";

Deno.test("истории: выходят в срок один раз, сбой загрузки повторяется, сбой сохранения нет", async () => {
  const kv = new Map<string, string>(), errs: string[] = [], calls: [string, any][] = [], now = 1_800_000_000_000, at = now / 1000;
  const store = { kvGet: async (k: string) => kv.get(k), kvSet: async (k: string, v: string) => void kv.set(k, v), logError: async (_p: string, m: string) => void errs.push(m) };
  let fail = "";
  const vk = { call: async (m: string, p: any) => { calls.push([m, p]); if (m === fail) throw new Error("VK 15"); return (m === "stories.save" ? { count: 1, items: [{ id: 7, owner_id: -5 }] } : { upload_url: "https://up" }) as any; } };
  const get = (async (u: string) => u === "https://up" ? Response.json({ response: { upload_result: "abc" } }) : new Response("jpg")) as unknown as typeof fetch;
  const q = (x = {}) => kv.set("story_queue", JSON.stringify([{ n: 1, at, img: "fair.jpg", text: "play", link: "https://vk.com/im?sel=-5", ...x }]));
  assertEquals(await sendStory(vk, store, 5, now, get), "");
  q({ at: at + 60 });
  assertEquals(await sendStory(vk, store, 5, now, get), "");
  q();
  assertEquals(await sendStory(vk, store, 5, now, get), "история №1: vk.com/story-5_7");
  assertEquals([calls[0][1].group_id, calls[0][1].link_text, calls[1][1].upload_results, kv.get("story_queue"), kv.get("story_done")], [5, "play", "abc", "", "1:-5_7 "]);
  assertEquals(await sendStory(vk, store, 5, now, get), "");
  q(); fail = "stories.getPhotoUploadServer";
  for (let i = 0; i < 3; i++) assertMatch(await sendStory(vk, store, 5, now, get), /ошибка - VK 15/);
  assertEquals([kv.get("story_queue"), errs.length], ["", 3]);
  q(); fail = "stories.save";
  assertMatch(await sendStory(vk, store, 5, now, get), /ошибка/);
  assertEquals(kv.get("story_queue"), "");
  q({ at: at - 7 * 3600 });
  assertMatch(await sendStory(vk, store, 5, now, get), /опоздала/);
});
