// Создатель бота скрыт из всех топов, рейтингов, итогов и соперников и никого не сдвигает.
import { assert, assertEquals, assertNotMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

const G = 550001, A = 7002, C = 2_000_000_001;

Deno.test("скрытого нет ни в одном топе, места остальных без пропусков", async () => {
  const t = await makeBot({ seed: 5 }), q = async (s: string, p: unknown[] = []) => (await t.db.query(s, p) as { rows: any[] }).rows;
  const wk = 700, day = "2026-12-20", race = { d: "x", best: 0 };
  const sid = (await q("select eltar.g_season_now() s"))[0].s;
  for (const [u, name, k] of [[G, "Создатель", 1000], [A, "Странник", 10]] as const) {
    await t.store.createPlayer(u, name, "mage", 100, newPlayerData(t.now()) as any);
    const d = { ar: k, sp: k, sid, trB: k, kills: k, wk: { i: wk, c: { kills: 0 } }, fc: { k: 1, e: 3, p: k }, mz: { d: "x", s: k, e: "z" }, hr: { rc: { ...race, best: 2000 - k }, b: "b" }, lg: { l: 0 } };
    await q("update eltar.players set level = $2::int, gold = $2::int, pvp = $2::int, last_seen = now(), data = data || $3::jsonb where id = $1", [u, k, JSON.stringify(d)]);
    await q("insert into eltar.purse (user_id, worth) values ($1, $2) on conflict (user_id) do update set worth = excluded.worth", [u, k]);
    await t.store.chat(C);
    await q("insert into eltar.chat_members (peer_id, user_id, msgs, rep) values ($1, $2, $3, $3) on conflict (peer_id, user_id) do update set msgs = excluded.msgs, rep = excluded.rep", [C, u, k]);
    await q("insert into eltar.chat_activity (peer_id, user_id, day, msgs, chars, night, morn, voice) values ($1, $2, (now() + interval '3 hours')::date, $3, $3, $3, $3, $3)", [C, u, k]);
    await q("insert into eltar.chat_sparks (peer_id, user_id, xp) values ($1, $2, $3)", [C, u, k]);
    await q("insert into eltar.chat_hunts (peer_id, day, user_id, prey, kg) values ($1, $2, $3, 'elk', $4)", [C, day, u, k]);
    await q("insert into eltar.chat_rp_n (peer_id, a, b, act, n, wn, wk) values ($1, $2, $3, 'hug', $4, $4, eltar.c_rp_week())", [C, u, u === G ? A : 7003, k]);
  }
  await q("select eltar.g_wb_spawn('x', 'Босс', 1000000, 24, 0)");
  for (const [u, dmg] of [[G, 900], [A, 90]]) await q("select eltar.g_wb_hit($1, $2, 5)", [u, dmg]);
  const boss = (await q("select max(id) id from eltar.world_boss"))[0].id;
  const all = [
    ...["level", "gold", "pvp", "arena", "season", "trial"].map((x) => `g_top('${x}', 10)`), `g_week_top(${wk}, 5)`, "g_war_top(3, 1, 10)", `g_mz_top('x', ${A}, 5)`, `g_race_top('x', ${A}, 5)`, `g_race_league('x', ${A}, 0, 5)`,
    `g_arena_pick(7999, 1000, 1, 5)`, "g_war_foes(7999, 900, 1, 5)", "g_bz_top(0, 5)", `g_wb_state(${A})`, `g_wb_detail(${boss}, ${A}, 10, 0)`, `g_wb_history(5, 0, ${A})`,
    ...["msgs", "rep"].map((x) => `c_top(${C}, '${x}', 10)`), `c_top_period(${C}, 7, 10)`, `c_char_top(${C}, 7, 10)`, `c_kind_top(${C}, 'voice', '2020-01-01', '2100-01-01', 10)`, `c_spark_top(${C}, 10)`,
    `c_titles(${C}, '2020-01-01', '2100-01-01')`, `c_week_report(${C}, '2020-01-01', '2100-01-01')`, `c_rp_top(${C})`, `c_hunt_add(${C}, '${day}', 0, '', 0)`,
  ];
  const run = async (f: string) => JSON.stringify((await q(`select eltar.${f} r`))[0].r);
  let seen = 0;
  for (const f of all) if (new RegExp(`${G}|Создатель|1000\\b`).test(await run(f))) seen++;
  assert(seen >= all.length - 3, `до скрытия виден в ${seen} из ${all.length}`);
  assertEquals(await t.store.rank(A), 2);
  await q("insert into eltar.ghosts (id) values ($1)", [G]);
  for (const f of all) {
    const r = (await run(f)).replace(/"(?:hp|max_hp|hp_max)":\d+/g, "");
    assertNotMatch(r, new RegExp(`\\b${G}\\b|Создатель`), f);
    if (!/arena_pick|war_foes|hunt|stats|report/.test(f)) assert(new RegExp(`\\b${A}\\b|Странник`).test(r) || /history/.test(f), `${f}: ${r}`);
  }
  assertEquals([await t.store.rank(A), await t.store.rank(G)], [1, 0]);
  assertEquals((await t.store.wbState(A))!.my_rank, 1);
  const paid = (await q("select eltar.g_season_close(eltar.g_season_now(), '[100, 50]') r"))[0].r;
  assertEquals(paid.map((x: any) => [Number(x.id), x.rank]), [[A, 1]]);
  await t.db.close();
});

Deno.test("дни в базе московские: ни одна функция не берёт день по UTC", async () => {
  const t = await makeBot();
  const bad = (await t.db.query("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'eltar' and p.prosrc ~* '\\mcurrent_date\\M|now\\(\\)::date'") as { rows: { proname: string }[] }).rows;
  assertEquals(bad.map((x) => x.proname), []);
  // лишний, восьмой день в уровень беседы не попадает
  await t.store.chat(C);
  await t.db.query("insert into eltar.chat_activity (peer_id, user_id, day, msgs) select $1, $2, eltar.msk_today() - d, 1 from generate_series(0, 9) d", [C, A]);
  const l = (await t.db.query("select eltar.c_chat_lvl($1) r", [C]) as { rows: { r: unknown }[] }).rows[0].r;
  assert(/"msgs":\s*7\b/.test(JSON.stringify(l)), JSON.stringify(l));
  await t.db.close();
});
