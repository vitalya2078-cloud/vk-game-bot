// Переезд на свой сервер: сервер забирает таблицы бота по ключу, выведенному из ключа сообщества. Пароль от базы не нужен.

// deno-lint-ignore no-explicit-any
type Sql = any;

export const MOVED = "moved";
const PAGE = 1000;
/** Старые копии не везём: на сервере свои. */
export const SKIP = new Set(["players_backup", "chats_backup", "tables_backup", "events"]);

export async function moveKey(token: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`eltar-move:${token}`)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Без имени - список таблиц с числом строк, с именем - строки частями. */
export async function exportTable(sql: Sql, table: string, offset: number): Promise<unknown> {
  const names: string[] = (await sql`select table_name n from information_schema.tables where table_schema = 'eltar' and table_type = 'BASE TABLE' order by 1`)
    .map((x: { n: string }) => x.n).filter((n: string) => !SKIP.has(n));
  if (!table) {
    const out: { t: string; n: number }[] = [];
    for (const t of names) out.push({ t, n: Number((await sql`select count(*) c from ${sql("eltar." + t)}`)[0].c) });
    return out;
  }
  if (!names.includes(table)) throw new Error("нет такой таблицы");
  const r = await sql.unsafe(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)::text r from (select * from eltar."${table}" order by ctid limit ${PAGE} offset ${Math.max(0, Math.floor(offset))}) x`);
  return { rows: JSON.parse(r[0].r) };
}
