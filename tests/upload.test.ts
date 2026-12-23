import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { btn, inline } from "../supabase/functions/eltar/vk.ts";
import { vkUploader } from "../supabase/functions/eltar/images.ts";

Deno.test("картинка: страница ошибки вместо ответа - новая попытка, трижды - понятная ошибка", async () => {
  const real = globalThis.fetch;
  const vk = { call: (m: string) => Promise.resolve(m === "photos.saveMessagesPhoto" ? [{ id: 5, owner_id: -7 }] : { upload_url: "https://up.test/" }) } as any;
  try {
    let n = 0;
    globalThis.fetch = () => Promise.resolve(n++ ? Response.json({ photo: "x", server: 1, hash: "h" }) : new Response("<html>502</html>"));
    assertEquals(await vkUploader(vk)(1, new Uint8Array([1])), "photo-7_5");
    n = 0;
    globalThis.fetch = () => Promise.resolve(Response.json(n++ < 2 ? { photo: "[]" } : { photo: "x", server: 1, hash: "h" }));
    assertEquals(await vkUploader(vk)(1, new Uint8Array([1])), "photo-7_5", "пустой ответ - тоже повод повторить");
    globalThis.fetch = () => Promise.resolve(new Response("<html>502</html>"));
    await assertRejects(() => vkUploader(vk)(1, new Uint8Array([1])), Error, "не принял");
  } finally {
    globalThis.fetch = real;
  }
});

Deno.test("кнопки: ряд длиннее пяти раскладывается, а не роняет экран", () => {
  const kb = inline([Array.from({ length: 8 }, (_, i) => btn.cb(`${i}`, { a: "x" })), [btn.cb("◀", { a: "y" })]]);
  assertEquals(kb.buttons.map((r) => r.length), [4, 4, 1]);
});
