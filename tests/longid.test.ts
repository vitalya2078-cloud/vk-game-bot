// Новые страницы ВК с длинными номерами - люди, а не беседы: игра в личке, кнопки, дуэль.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { isChat } from "../supabase/functions/eltar/peers.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { mention } from "../supabase/functions/eltar/vk.ts";

const L = 200_001_945_534, S = 7002;

Deno.test("беседа и человек различаются по номеру", async () => {
  assertEquals([1, 1_135_600_000, 2_000_000_001, 2_000_900_000, L].map(isChat), [false, false, true, true, false]);
  assertMatch(mention(L, "Имя"), /\[id200001945534\|/);
  const dir = new URL("../supabase/functions/eltar/", import.meta.url), bad: string[] = [];
  for await (const f of Deno.readDir(dir)) {
    if (!f.name.endsWith(".ts") || ["peers.ts", "npc.ts", "vk.ts"].includes(f.name)) continue;
    for (const l of (await Deno.readTextFile(new URL(f.name, dir))).split("\n")) if (/[<>]=? ?(?:CHAT_PEER|CHAT|2e9|2_000_000_000)\b/.test(l)) bad.push(`${f.name}: ${l.trim().slice(0, 80)}`);
  }
  assertEquals(bad, []); // сравнивать номер только через isChat (peers.ts)
});

Deno.test("новичок с длинным номером начинает игру в личке", async () => {
  const run = async (u: number) => {
    const t = await makeBot({ seed: 5 }), seen: string[] = [];
    const add = () => { seen.push(...t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message))); t.vk.reset(); };
    await t.msg(u, "Начать"); add();
    for (const a of ["nmK"]) { await t.press(u, { a }); add(); }
    for (const w of ["герой", "сумка", "в бой", "помощь", "баланс"]) { t.advance(4000); await t.msg(u, w); add(); }
    const chats = Number((await t.db.query("select count(*)::int n from eltar.chats where peer_id = $1", [u]) as { rows: { n: number }[] }).rows[0].n);
    await t.db.close();
    return { seen: seen.map((x) => x.replaceAll(String(u), "N")), chats };
  };
  const [long, plain] = await Promise.all([run(L), run(S)]);
  assertEquals(long.chats, 0);
  assert(long.seen.length >= 6);
  assertEquals(long.seen, plain.seen);
});

Deno.test("вызов из лички с длинным номером живёт 30 минут, из беседы 5", async () => {
  const t = await makeBot({ seed: 5 });
  for (const u of [L, S]) await t.store.createPlayer(u, `И${u % 100}`, "mage", 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
  const ids: number[] = [];
  for (const peer of [L, 2_000_000_001]) {
    const r = await t.db.query("insert into eltar.duels (peer_id, challenger, target, created_at) values ($1, $2, $3, now() - interval '10 minutes') returning id", [peer, L, S]) as { rows: { id: number }[] };
    ids.push(Number(r.rows[0].id));
  }
  await t.db.query("select eltar.g_cleanup()");
  const st = await t.db.query("select status from eltar.duels where id = any($1) order by id", [ids]) as { rows: { status: string }[] };
  assertEquals(st.rows.map((x) => x.status), ["open", "expired"]);
  await t.db.close();
});
