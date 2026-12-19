import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { FakeVk, makeBot, makeDb } from "./harness.ts";
import { authFinish, authStartUrl } from "../supabase/functions/eltar/manage.ts";

const U = 1001, V = 1002;
const REDIRECT = "https://x.supabase.co/functions/v1/eltar/auth";

Deno.test("VK ID: ссылка входа с PKCE, state одноразовый", async () => {
  const { store, db } = await makeDb();
  const url = new URL(await authStartUrl(store, "54977945", REDIRECT));
  assertEquals(url.origin + url.pathname, "https://id.vk.ru/authorize");
  const q = url.searchParams;
  assertEquals(q.get("response_type"), "code");
  assertEquals(q.get("code_challenge_method"), "S256");
  assertEquals(q.get("redirect_uri"), REDIRECT);
  assert(q.get("state")!.length >= 32);
  assertMatch(q.get("code_challenge")!, /^[A-Za-z0-9_-]{43}$/);
  const first = await store.oauthTake(q.get("state")!);
  assert(first?.verifier && first.verifier.length >= 43);
  assertEquals(await store.oauthTake(q.get("state")!), null, "второй раз не выдаётся");
  await db.close();
});

Deno.test("VK ID: ключ сохраняется только для админа игры", async () => {
  const { store, db } = await makeDb();
  const realFetch = globalThis.fetch;
  let uid = 555;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u.endsWith("/oauth2/auth")) {
      const body = new URLSearchParams(String(init?.body));
      assertEquals(body.get("grant_type"), "authorization_code");
      assert(body.get("code_verifier"));
      return Promise.resolve(new Response(JSON.stringify({ access_token: "AT", refresh_token: "RT", expires_in: 3600, user_id: uid, scope: "groups wall" })));
    }
    return Promise.resolve(new Response("{}"));
  }) as typeof fetch;
  try {
    const start = async () => new URL(await authStartUrl(store, "1", REDIRECT)).searchParams.get("state")!;
    // payload-формат и не админ
    let st = await start();
    let res = await authFinish(store, "1", REDIRECT, new URL(`${REDIRECT}?payload=${encodeURIComponent(JSON.stringify({ code: "c", state: st, device_id: "d" }))}`), async () => false);
    assertMatch(res, /не админ/);
    assertEquals(await store.tokenGet(), null);
    // простые параметры и админ
    uid = 777;
    st = await start();
    res = await authFinish(store, "1", REDIRECT, new URL(`${REDIRECT}?code=c&state=${st}&device_id=d`), async (id) => id === 777);
    assertMatch(res, /Готово/);
    const tok = await store.tokenGet();
    assertEquals(tok?.access_token, "AT");
    assertEquals(tok?.need_refresh, false);
    // чужой state
    res = await authFinish(store, "1", REDIRECT, new URL(`${REDIRECT}?code=c&state=nope&device_id=d`), async () => true);
    assertMatch(res, /устарела/);
  } finally {
    globalThis.fetch = realFetch;
    await db.close();
  }
});

Deno.test("adm-post и adm-status через ключ админа", async () => {
  const uvk = new FakeVk();
  const t = await makeBot({ admins: [U], userVk: () => Promise.resolve(uvk) });
  await t.msg(U, "adm-post Обновление 0.4: профили и ID!");
  const post = uvk.calls.find((c) => c.method === "wall.post")!;
  assertEquals(post.params.owner_id, -777);
  assertEquals(post.params.message, "Обновление 0.4: профили и ID!", "регистр текста сохранён");
  await t.msg(U, "adm-status Ивент выходного дня");
  assertEquals(uvk.calls.find((c) => c.method === "status.set")!.params.text, "Ивент выходного дня");
  await t.msg(V, "adm-post взлом");
  assertEquals(uvk.calls.filter((c) => c.method === "wall.post").length, 1, "не админ не постит");
  await t.db.close();
});

Deno.test("живая обложка: имена без эмодзи и короткие, строки сводки", async () => {
  const { coverName, coverLines } = await import("../supabase/functions/eltar/livecover.ts");
  assertEquals(coverName("Тёмный Лорд 🔥"), "Тёмный Лорд");
  assertEquals(coverName("Очень-Длинное-Имя"), "Очень-Длин…");
  assertEquals(coverName("🔥🔥"), "Герой");
  const l = coverLines({ top: [], players: 0, newDay: 0, activeDay: 0, guilds: 0, time: "00:00" });
  assertMatch(l.left.join(" "), /Стань первым/);
  assertEquals(l.right.length, 4);
});
