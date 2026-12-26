// Склад закрытого кода «Хроник Эльтара». Нужен только в минуты выпуска: принять файлы и отдать их сборщику Supabase.
// Пускает по разовому ключу: в eltar.kv «kod_key» лежит его отпечаток и срок («sha256 unix-время»), дальше ключ бесполезен.
// PUT /eltar-kod/<ключ>/code         - JSON {sha, files: {путь: текст}}: заменить весь код
// PUT /eltar-kod/<ключ>/media/<путь> - картинка или шрифт в открытое хранилище eltar-media
// GET /eltar-kod/<ключ>/src/<путь>   - файл кода
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "", { max: 2, prepare: false });
const no = (s: number) => new Response(null, { status: s });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const TYPE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", ttf: "font/ttf" };
const PATH = /^[\w-]+(?:[./][\w-]+)*$/;
let seen = { row: "", at: 0 };

async function allowed(key: string): Promise<boolean> {
  if (!/^[0-9a-f]{48}$/.test(key)) return false;
  if (Date.now() - seen.at > 5000) seen = { row: (await sql`select value from eltar.kv where key = 'kod_key'`)[0]?.value ?? "", at: Date.now() };
  const [h, till] = seen.row.split(" ");
  return Number(till) > Date.now() / 1000 && h === hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
}

Deno.serve(async (req) => {
  const [, key = "", kind = "", path = ""] = new URL(req.url).pathname.match(/\/eltar-kod\/([^/]+)\/([^/]+)\/?(.*)$/) ?? [];
  if (!(await allowed(key))) return no(404);
  if (req.method === "GET" && kind === "src") {
    const r = await sql`select text from eltar.code where path = ${path}`;
    return r[0] ? new Response(r[0].text, { headers: { "content-type": "application/typescript; charset=utf-8", "cache-control": "no-store" } }) : no(404);
  }
  if (req.method === "PUT" && kind === "code") {
    const { sha, files } = await req.json() as { sha: string; files: Record<string, string> };
    const rows = Object.entries(files).map(([path, text]) => ({ path, text, sha }));
    if (rows.length < 100 || !files["supabase/functions/eltar/index.ts"]) return no(400);
    await sql.begin(async (q) => {
      await q`delete from eltar.code`;
      for (let i = 0; i < rows.length; i += 40) await q`insert into eltar.code ${q(rows.slice(i, i + 40))}`;
    });
    return Response.json({ files: rows.length, sha });
  }
  const type = TYPE[path.split(".").pop() ?? ""];
  if (req.method === "PUT" && kind === "media" && type && PATH.test(path)) {
    const k = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/storage/v1/object/eltar-media/${path}`, {
      method: "POST", headers: { authorization: `Bearer ${k}`, apikey: k, "x-upsert": "true", "content-type": type, "cache-control": "max-age=86400" }, body: await req.arrayBuffer(),
    });
    return new Response(await r.text(), { status: r.status });
  }
  return no(404);
});
