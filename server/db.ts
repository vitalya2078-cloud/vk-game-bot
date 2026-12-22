// База на своём сервере.
//   deno run -A server/db.ts migrate         - создать или обновить таблицы (каждый файл один раз)
//   deno run -A server/db.ts move <адрес>    - забрать все данные из старого бота (таблицы здесь заменяются)
//   deno run -A server/db.ts back <адрес>    - разбудить старого бота (если передумали)

import postgres from "npm:postgres@3.4.5";
import { moveKey } from "../supabase/functions/eltar/move.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const sql = postgres(env("ELTAR_DB_URL"), { max: 1, onnotice: () => {} });
const [cmd, url] = Deno.args;

async function migrate(): Promise<void> {
  await sql`create schema if not exists eltar`;
  await sql`create table if not exists public.eltar_migrations (name text primary key, at timestamptz not null default now())`;
  const done = new Set((await sql`select name from public.eltar_migrations`).map((x) => x.name));
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = [...Deno.readDirSync(dir)].map((x) => x.name).filter((x) => x.endsWith(".sql")).sort();
  let n = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    const text = await Deno.readTextFile(new URL(f, dir));
    await sql.begin(async (t) => {
      await t.unsafe(text);
      await t.unsafe("reset search_path");
      await t`insert into public.eltar_migrations (name) values (${f})`;
    });
    n++;
  }
  console.log(`база: новых обновлений ${n}, всего ${files.length}`);
}

async function old<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "eltar_move", key: await moveKey(env("ELTAR_VK_TOKEN")), ...body }) });
  const text = await r.text();
  if (!r.ok) throw new Error(`старый бот ответил ${r.status}: ${text.slice(0, 200)}`);
  return (text === "ok" ? text : JSON.parse(text)) as T;
}

async function move(): Promise<void> {
  if (!/^https?:\/\//.test(url ?? "")) throw new Error("Укажите адрес старого бота");
  await old({ op: "freeze" });
  console.log("старый бот остановлен, забираю данные");
  await new Promise((r) => setTimeout(r, Number(env("ELTAR_MOVE_WAIT") || 15_000))); // начатые действия успевают записаться
  try {
    const list = await old<{ t: string; n: number }[]>({});
    await sql.begin(async (t) => {
      await t.unsafe(`truncate ${list.map((x) => `eltar."${x.t}"`).join(", ")} cascade`);
      // сначала таблицы, на которые ссылаются другие
      const links = await t<{ a: string; b: string }[]>`select c.relname a, r.relname b from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class r on r.oid = k.confrelid
        where k.contype = 'f' and k.connamespace = 'eltar'::regnamespace`;
      const depth = (n: string, d = 0): number => d > 9 ? d : Math.max(d, ...links.filter((x) => x.a === n && x.b !== n).map((x) => depth(x.b, d + 1)));
      for (const { t: name, n } of [...list].sort((a, b) => depth(a.t) - depth(b.t))) {
        // вычисляемые столбцы база заполнит сама
        const cols = (await t<{ c: string }[]>`select column_name c from information_schema.columns where table_schema = 'eltar' and table_name = ${name} and is_generated = 'NEVER' order by ordinal_position`)
          .map((x) => `"${x.c}"`).join(", ");
        for (let got = 0; got < n;) {
          const { rows } = await old<{ rows: unknown[] }>({ table: name, offset: got });
          if (!rows.length) break;
          await t.unsafe(`insert into eltar."${name}" (${cols}) overriding system value select ${cols} from jsonb_populate_recordset(null::eltar."${name}", $1::text::jsonb)`, [JSON.stringify(rows)]);
          got += rows.length;
        }
      }
      await t.unsafe(`do $$ declare r record; m bigint; begin
        for r in select c.table_name t, c.column_name k, pg_get_serial_sequence(format('eltar.%I', c.table_name), c.column_name) s from information_schema.columns c
          join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE' where c.table_schema = 'eltar'
        loop
          continue when r.s is null;
          execute format('select coalesce(max(%I), 0) from eltar.%I', r.k, r.t) into m;
          perform setval(r.s, greatest(m, 1), m > 0);
        end loop; end $$`);
      await t`delete from eltar.kv where key in ('moved', 'lp_ts')`;
      for (const { t: name, n } of list) {
        const c = Number((await t.unsafe(`select count(*) c from eltar."${name}"`))[0].c);
        if (name !== "kv" && c !== n) throw new Error(`таблица ${name}: было ${n}, пришло ${c}`);
      }
    });
    console.log(`перенесено таблиц: ${list.length}, строк: ${list.reduce((a, x) => a + x.n, 0)}`);
  } catch (e) {
    await old({ op: "unfreeze" }).catch(() => {});
    console.error("перенос не удался, старый бот снова работает");
    throw e;
  }
}

try {
  if (cmd === "migrate") await migrate();
  else if (cmd === "move") await move();
  else if (cmd === "back") {
    await old({ op: "unfreeze" });
    console.log("старый бот разбужен. Откройте его адрес с ?setup=1, чтобы ВК снова слал события туда");
  } else throw new Error("migrate | move <адрес> | back <адрес>");
} finally {
  await sql.end();
}
