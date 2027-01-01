// Память одного события: герой читается один раз, но устаревшим не бывает никогда. И сколько обращений к базе стоит каждое действие.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { KEEPS, type Rpc } from "../supabase/functions/eltar/store.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { makeBot, makeDb } from "./harness.ts";

const A = 101, B = 102, C = 2_000_000_001;

async function start() {
  const t = await makeBot({ owner: 9, seed: 3, grow: true, named: true });
  for (const [u, n] of [[A, "Борис"], [B, "Вера"]] as const) {
    await t.msg(u, "начать");
    await t.press(u, { a: "cls", c: "warrior" });
    await t.msg(u, n);
    await t.msg(u, "меню");
    await set(t, u, (p) => { p.level = 20; p.data.sn = 20; p.data.kbv = KB_VER; p.data.energy = 100; delete p.data.battle; });
    await t.msg(u, "меню");
  }
  const box = t.store as unknown as { rpcRaw: Rpc }, raw = box.rpcRaw, log: string[] = [];
  const spy: Rpc = (fn, a) => (log.push(fn), raw(fn, a));
  spy.many = (l) => (log.push(`вместе:${l.length}`), raw.many!(l));
  box.rpcRaw = spy;
  return {
    ...t, log, box, raw,
    async cost(f: () => Promise<unknown>) {
      log.length = 0;
      await f();
      return log.length;
    },
  };
}
// deno-lint-ignore no-explicit-any
async function set(t: { store: any }, u: number, f: (p: any) => void) {
  const p = await t.store.getPlayer(u);
  f(p);
  assert(await t.store.savePlayer(p));
}

Deno.test("обращения к базе: удар и поход 3, сумка 1, слово в личке до 5, «Эль, стата» 4", async () => {
  const t = await start();
  assertEquals(await t.cost(() => t.press(A, { a: "go", l: 1 })), 3, "в бой");
  assertEquals(await t.cost(() => t.press(A, { a: "act", x: "hit" })), 3, "удар");
  assertEquals(t.log, ["g_player_get", "g_player_get", "g_player_save"], "перед изменением герой читается заново");
  await set(t, A, (p) => { p.data.battle = null; });
  assert(await t.cost(() => t.press(A, { a: "map" })) <= 3, "земли");
  assertEquals(await t.cost(() => t.press(A, { a: "bag" })), 1, "сумка");
  assert(await t.cost(() => t.msg(A, "сумка")) <= 5, "сумка словом");
  { const n = await t.cost(() => t.msg(A, "топ")); assert(n <= 5, `топ словом: ${n} ${t.log}`); }
  await t.msg(A, "меню"); // нижние кнопки вернулись, дальше главная ничего не сохраняет
  assert(await t.cost(() => t.msg(A, "меню")) <= 6, "главная словом");
  // название беседы и дни нужны только картинке: их читают последними, когда текст уже ушёл
  // раз в минуту беседа перечитывает прозвища: это одно лишнее чтение
  assert(await t.cost(() => t.msg(A, "Эль, стата", { peer_id: C, conversation_message_id: 5 })) <= 6, "стата в беседе");
  assert(await t.cost(() => t.msg(A, "Эль, стата", { peer_id: C, conversation_message_id: 7 })) <= 5, "стата в беседе ещё раз");
  assertEquals(t.log.slice(0, 3), ["c_on_message", "c_top_period", "c_open_days"], "до текста только два обращения");
  // третье обращение - сундук из бесед (chest.ts): счёт сообщений за день для находок
  assert(await t.cost(() => t.msg(A, "ну и денёк", { peer_id: C, conversation_message_id: 6 })) <= 3, "болтовня");
});

Deno.test("память: живёт только внутри события и отдаёт копии", async () => {
  const t = await start(), s = t.store;
  assertEquals(await t.cost(async () => { await s.getPlayer(A); await s.getPlayer(A); }), 2, "вне события памяти нет");
  let late: Promise<unknown> = Promise.resolve();
  const n = await t.cost(() => s.event(async () => {
    const p = (await s.getPlayer(A))!;
    p.gold = -5;
    p.data.hp = -5;
    const q = (await s.getPlayer(A))!;
    assert(q.gold >= 0 && q.data.hp >= 0, "чужие правки в памяти не остаются");
    await s.event(async () => { await s.getPlayer(A); }); // событие внутри события - то же самое
    late = new Promise((r) => setTimeout(r, 20)).then(() => s.getPlayer(A));
  }));
  assertEquals(n, 1);
  assertEquals(await t.cost(() => late), 1, "после конца события читаем базу");
  // героя ещё нет: и это помним, но только до создания
  await s.event(async () => {
    assertEquals(await s.getPlayer(555), null);
    await s.createPlayer(555, "Новый", "mage", 10, (await s.getPlayer(A))!.data);
    assertEquals((await s.getPlayer(555))?.name, "Новый");
  });
});

Deno.test("память: любая запись видна сразу, своя, чужая и из соседнего события", async () => {
  const t = await start(), s = t.store;
  await set(t, A, (p) => { p.gold = 1000; });
  await s.event(async () => {
    const p = (await s.getPlayer(A))!;
    await s.getPlayer(B);
    p.gold = 900;
    await s.savePlayer(p);
    assertEquals((await s.getPlayer(A))!.gold, 900);
    // правка мимо savePlayer: функция базы сама меняет героев
    const was = (await s.getPlayer(B))!.gold;
    await t.box.rpcRaw("g_kv_set", { p_key: "x", p_value: "1" });
    await (s as unknown as { rpc: Rpc }).rpc("g_admin_give", { p_id: B, p_gold: 77, p_gems: 0 });
    assertEquals((await s.getPlayer(B))!.gold, was + 77);
    // устаревшую версию сохранить нельзя, и в памяти она не остаётся
    assertEquals(await s.savePlayer(p), null);
    assertEquals((await s.getPlayer(A))!.gold, 900);
  });
  // два события разом: одно держит героя в памяти, другое его меняет
  let go!: () => void;
  const gate = new Promise<void>((r) => go = r);
  const one = s.event(async () => {
    assertEquals((await s.getPlayer(A))!.gold, 900);
    await gate;
    return (await s.getPlayer(A))!.gold;
  });
  await s.event(async () => {
    const p = (await s.getPlayer(A))!;
    p.gold = 5;
    await s.savePlayer(p);
  });
  go();
  assertEquals(await one, 5);
});

Deno.test("память: чтение, начатое до записи, не запоминается", async () => {
  const t = await start(), s = t.store, raw = t.box.rpcRaw;
  await set(t, A, (p) => { p.gold = 1000; });
  let hold = true, go!: () => void;
  const gate = new Promise<void>((r) => go = r);
  t.box.rpcRaw = async (fn, a) => {
    const r = await raw(fn, a);
    if (fn === "g_player_get" && hold) { hold = false; await gate; }
    return r;
  };
  await s.event(async () => {
    const old = s.getPlayer(A); // ответ базы уже готов, но идёт долго
    await new Promise((r) => setTimeout(r, 20));
    const p = (await s.getPlayer(A))!;
    p.gold = 1;
    await s.savePlayer(p);
    go();
    await old;
    assertEquals((await s.getPlayer(A))!.gold, 1);
  });
});

Deno.test("память: изменение из другой копии бота посреди события не теряется", async () => {
  const t = await start(), raw = t.raw;
  await set(t, A, (p) => { p.gold = 1000; p.data.hp = 1e9; });
  await t.press(A, { a: "go", l: 1 });
  let n = 0;
  t.box.rpcRaw = async (fn, a) => {
    // герой прочитан для проверки кнопки, и тут же ему пришёл перевод мимо этого процесса
    if (fn === "g_player_get" && ++n === 2) await t.db.query(`update eltar.players set gold = gold + 500, version = version + 1 where id = ${A}`);
    return raw(fn, a);
  };
  await t.press(A, { a: "act", x: "hit" });
  t.box.rpcRaw = raw;
  assert((await t.store.getPlayer(A))!.gold >= 1500);
});

Deno.test("память: сотня событий вперемешку не путает героев и не теряет золото", async () => {
  const t = await start();
  const m = (t.bot as unknown as { mutate: (id: number, f: (p: { gold: number }) => void) => Promise<unknown> });
  await set(t, A, (p) => { p.gold = 0; });
  await set(t, B, (p) => { p.gold = 0; });
  let ok = 0;
  for (let k = 0; k < 25; k++) {
    await Promise.all([A, B, A, B].map((u) => t.store.event(async () => {
      const p = (await t.store.getPlayer(u))!;
      assertEquals(p.id, u);
      await m.mutate(u, (q) => { q.gold += 10; });
      assertEquals((await t.store.getPlayer(u))!.id, u);
      ok++;
    })));
  }
  assertEquals(ok, 100);
  assertEquals([(await t.store.getPlayer(A))!.gold, (await t.store.getPlayer(B))!.gold], [500, 500]);
});

Deno.test("вместе: ответы на своих местах, а ошибка одного чтения не портит остальные", async () => {
  const t = await start(), s = t.store;
  const all = () => s.together(() => Promise.all([s.getPlayer(B), s.kvGet("нет такого"), s.getPlayer(A), s.chat(C)]));
  let r = await all();
  assertEquals(t.log.at(-1), "вместе:4");
  assertEquals([r[0]!.id, r[1], r[2]!.id, r[3].peer_id], [B, null, A, C]);
  t.box.rpcRaw.many = () => Promise.reject(new Error("связь"));
  r = await all();
  assertEquals([r[0]!.id, r[1], r[2]!.id, r[3].peer_id], [B, null, A, C]);
  const raw = t.box.rpcRaw;
  t.box.rpcRaw = Object.assign(((fn, a) => fn === "g_kv_get" ? Promise.reject(new Error("беда")) : raw(fn, a)) as Rpc, { many: raw.many });
  await assertRejects(all, Error, "беда");
  assertEquals((await s.getPlayer(A))!.id, A);
});

Deno.test("список функций, после которых память верна: ни одна не трогает героев и гильдии", async () => {
  const { db } = await makeDb();
  const rows = (await db.query<{ n: string; d: string }>("select p.proname n, p.prosrc d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'eltar'")).rows;
  const body = new Map<string, string>();
  for (const x of rows) body.set(x.n, `${body.get(x.n) ?? ""}\n${x.d}`);
  const touches = (d: string) => /(?:update|insert\s+into|delete\s+from|truncate)\s+(?:only\s+)?(?:eltar\.)?(?:players|guilds)\b/i.test(d);
  assert([...body.values()].filter(touches).length > 20, "проверка сама находит записи");
  for (const k of KEEPS) {
    assert(body.has(k), `нет функции ${k}`);
    const seen = new Set<string>(), queue = [k];
    while (queue.length) {
      const f = queue.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      assert(!touches(body.get(f)!), `${k} меняет героев через ${f}`);
      for (const w of new Set(body.get(f)!.match(/\b[a-z]+_[a-z_]+(?=\s*\()/g) ?? [])) if (body.has(w)) queue.push(w);
    }
  }
  // триггеры таблиц, в которые эти функции пишут, героев тоже не меняют
  const trg = (await db.query<{ d: string }>("select p.prosrc d from pg_trigger t join pg_proc p on p.oid = t.tgfoid where not t.tgisinternal")).rows;
  assert(trg.every((x) => !touches(x.d)));
});
