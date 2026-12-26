// «Моё хозяйство» на сайте: вход через VK ID, свои данные, чужих не отдаём.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { LK, lkApi } from "../supabase/functions/eltar/lk.ts";
import { BLOG } from "../supabase/functions/eltar/blog.ts";

const A = 8801, B = 8802;

Deno.test("сайт: вход через ВК и свои данные", async () => {
  const t = await makeBot({ seed: 5, start: undefined } as never), real = globalThis.fetch, calls: string[] = [];
  let uid = A;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const b = new URLSearchParams(String(init?.body));
    calls.push(String(input).split("/").pop()!);
    if (!String(input).endsWith("/oauth2/auth")) return Promise.resolve(new Response("{}"));
    assertEquals([b.get("client_id"), b.get("redirect_uri"), b.get("client_secret")], ["55500011", LK.back, null]);
    return Promise.resolve(b.get("code") === "bad" ? new Response(JSON.stringify({ error: "invalid_grant" })) : new Response(JSON.stringify({ access_token: "AT", user_id: uid })));
  }) as typeof fetch;
  try {
    const api = lkApi({ store: t.store, now: t.now });
    const post = async (b: unknown, origin = BLOG.site) => {
      const r = await api(new Request("https://x.test/eltar/lk", { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b), headers: { origin, "x-forwarded-for": "1.1.1.1" } }));
      return { s: r.status, j: await r.json() };
    };
    assertEquals((await post({ op: "start" })).s, 503, "нет приложения - нет входа");
    await t.store.kvSet(LK.kv, "55500011");
    const login = async (code = "c") => {
      const q = new URL((await post({ op: "start" })).j.url).searchParams;
      assertEquals([q.get("redirect_uri"), q.get("scope"), q.get("code_challenge_method")], [LK.back, null, "S256"]);
      const b = { op: "login", code, state: q.get("state"), device_id: "d" };
      return { b, r: await post(b) };
    };
    await t.msg(A, "на смену");
    const one = await login();
    assertMatch(one.r.j.session, /^[\w-]{43}$/);
    assert(calls.includes("logout"), "ключ ВК погашен");
    assertEquals((await post(one.b)).s, 401, "второй раз тот же вход не пройдёт");
    assertEquals((await login("bad")).r.s, 401);
    const me = (await post({ op: "me", t: one.r.j.session })).j;
    assertEquals([me.hero, me.shifts.all, me.shifts.left], [null, 1, 9]);
    assert(me.cash > 100);

    uid = B;
    const two = (await login()).r.j.session, him = (await post({ op: "me", t: two })).j;
    assertEquals([him.cash, him.shifts.all, him.title[1]], [100, 0, "Прохожий"], "у другого своё");
    assertEquals(await t.store.bzGet(B), null, "просмотр ничего не записывает");

    assertEquals((await post({ op: "me", t: "x".repeat(43) })).s, 401);
    assertEquals((await post({ op: "me" })).s, 401);
    assertEquals((await post("не json")).s, 400);
    assertEquals((await post({ op: "me", t: two }, "https://evil.test")).s, 403);
    await post({ op: "exit", t: two });
    assertEquals((await post({ op: "me", t: two })).s, 401, "вышел");
    assertEquals((await post({ op: "me", t: one.r.j.session })).s, 200);
    // вход админа с его состоянием на сайте не годится
    await t.store.oauthPut("adminstate", "v".repeat(43), "groups wall");
    assertEquals((await post({ op: "login", code: "c", state: "adminstate", device_id: "d" })).s, 401);
  } finally {
    globalThis.fetch = real;
    await t.db.close();
  }
});
