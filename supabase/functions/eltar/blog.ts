// Новости на сайте: просмотры и оценки. POST {s: ["saga"], who, see?: "saga", v?: 1 | 0 | -1} → {saga: {s, l, d, me}}.
import type { Store } from "./store.ts";

export const BLOG = { site: "https://eltar.gitverse.site", perIp: 60, body: 4000 };
const SLUG = /^[a-z0-9-]{2,40}$/, WHO = /^[a-z0-9]{16,40}$/, LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

async function print(s: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

/** Отвечаем только своему сайту. */
export function cors(req: Request): { ok: boolean; headers: Record<string, string> } {
  const origin = req.headers.get("origin") ?? "", ok = origin === BLOG.site || LOCAL.test(origin);
  const headers: Record<string, string> = {
    "cache-control": "no-store", vary: "Origin",
    ...(ok ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } : {}),
  };
  return { ok, headers };
}

export async function blog(req: Request, store: Store, salt: string, now = Date.now()): Promise<Response> {
  const { ok, headers } = cors(req);
  if (!ok) return Response.json({ error: "чужой сайт" }, { status: 403, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return Response.json({ error: "только POST" }, { status: 405, headers });
  try {
    const raw = await req.text();
    const x = raw.length <= BLOG.body ? JSON.parse(raw) : null, who = String(x?.who ?? "");
    const slugs = (Array.isArray(x?.s) ? x.s : []).map(String).filter((s: string) => SLUG.test(s)).slice(0, 100);
    if (!WHO.test(who) || !slugs.length) return Response.json({ error: "не понял" }, { status: 400, headers });
    const see = String(x.see ?? "");
    if (slugs.includes(see)) {
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
      const v = [1, 0, -1].includes(x.v) ? x.v as number : null;
      await store.blogSee(see, who, await print(`${salt}:${new Date(now).toISOString().slice(0, 10)}:${ip}`), v, BLOG.perIp);
    }
    return Response.json(await store.blog(slugs, who), { headers });
  } catch (e) {
    if (e instanceof SyntaxError) return Response.json({ error: "не понял" }, { status: 400, headers });
    console.error("blog", e);
    return Response.json({ error: "позже" }, { status: 503, headers });
  }
}
