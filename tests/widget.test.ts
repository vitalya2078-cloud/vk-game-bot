// Виджет в шапке группы: ключ, топ недели, бой с мировым боссом.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { bossMatch, refreshWidget, weekTable, WIDGET, type WidgetCtx, widgetCode, widgetConnect, widgetStatus } from "../supabase/functions/eltar/widget.ts";

const KEY = "vk1.a." + "x".repeat(60), A = 5201, B = 5202;
const read = (code: string) => JSON.parse(code.replace(/^return /, "").replace(/;$/, ""));
async function setup() {
  const t = await makeBot(), calls: { m: string; p: any }[] = [], bad = { match: false, gid: 777, all: "" };
  const c: WidgetCtx = {
    store: t.store, now: t.now, groupId: () => Promise.resolve(777),
    api: () => ({ call: (m: string, p: any) => {
      calls.push({ m, p });
      if (bad.all) return Promise.reject(new Error(bad.all));
      if (m === "groups.getById") return Promise.resolve({ groups: [{ id: bad.gid }] });
      if (m === "appWidgets.getGroupImageUploadServer") return Promise.resolve({ upload_url: "https://up.test/x" });
      if (m === "appWidgets.saveGroupImage") return Promise.resolve({ id: `1_${calls.length}` });
      if (bad.match && p.type === "match") return Promise.reject(new Error("нельзя"));
      return Promise.resolve(1);
    } }) as any,
    load: ((u: string) => Promise.resolve(new Response(String(u).includes("up.test") ? '{"sha":"1","hash":"h"}' : "jpg"))) as any,
  };
  const post = (body: unknown, origin = "https://eltar.gitverse.site") => widgetConnect(new Request("https://x/eltar/widget", { method: "POST", headers: { origin }, body: JSON.stringify(body) }), c);
  const last = () => calls.filter((x) => x.m === "appWidgets.update").at(-1)!.p;
  return { t, c, calls, bad, post, last };
}

Deno.test("виджет: ключ принимаем только от своей группы и своего сайта", async () => {
  const { t, c, bad, post } = await setup();
  assertEquals((await post({ token: KEY }, "https://evil.test")).status, 403);
  for (const x of [{}, { token: "a" }, { token: "<script>".repeat(9) }]) assertEquals((await post(x)).status, 400);
  bad.gid = 5;
  assertEquals((await post({ token: KEY })).status, 403);
  bad.gid = 777, bad.all = "ключ просрочен";
  assertEquals((await post({ token: KEY })).status, 403);
  assertEquals(await t.store.kvGet(WIDGET.token) ?? "", "");
  assertMatch(await refreshWidget(c), /не подключён/);
  bad.all = "";
  const r = await post({ token: KEY }), x = await r.json();
  assertEquals([r.status, x.type], [200, "table"]);
  assert(!JSON.stringify(x).includes(KEY));
  assertEquals(read(x.code).head.length, 2);
  await t.db.close();
});

Deno.test("виджет: топ недели по победам, без ботов, правила ВК, выключатель и ошибки", async () => {
  const { t, c, calls, bad, post, last } = await setup();
  for (const u of [A, B]) await t.press(u, { a: "cls", c: "mage" });
  const { weekId } = await import("../supabase/functions/eltar/event.ts");
  const w = weekId(t.now());
  const put = (id: number, kills: number, from: number, i = w) => t.db.query("update eltar.players set data = data || $2::jsonb where id = $1", [id, JSON.stringify({ kills, wk: { i, l: 1, c: { kills: from } } })]);
  await put(A, 30, 20), await put(B, 100, 60);
  await t.db.query("update eltar.players set name = $2 where id = $1", [B, 'Тень "кавычка"; return 1;' + "я".repeat(50)]);
  await post({ token: KEY });
  assertMatch(await refreshWidget(c), /топ/);
  const b = read(last().code);
  assertEquals([last().type, b.title, b.body.length], ["table", "Топ недели", 2]);
  assertEquals([b.body[0][2].text, b.body[1][2].text], ["40", "10"]);
  for (const r of b.body) for (const x of r) assert(x.text.length <= 100);
  assert(!/[—–]/.test(last().code));
  assertMatch(await refreshWidget(c), /без изменений/);
  await put(B, 200, 60, w - 1);
  assertEquals((await weekTable(c)).body.body, [read(widgetCode(await weekTable(c))).body[0]], "прошлая неделя не в счёт");
  const n = calls.length;
  bad.all = `плохой ключ ${KEY}`;
  assertMatch(await refreshWidget(c), /ошибка/);
  assert(calls.length > n && !(await widgetStatus(t.store)).includes(KEY), "ключ не показываем");
  bad.all = "";
  await t.store.kvSet(WIDGET.off, "1");
  assertMatch(await refreshWidget(c), /не подключён/);
  assertMatch(await widgetStatus(t.store), /не обновляется/);
  await t.db.close();
});

Deno.test("виджет: идёт мировой босс - счёт боя, а если ВК его не принял - таблица", async () => {
  const { t, c, calls, bad, post, last } = await setup();
  await post({ token: KEY });
  await t.store.wbSpawn("lich", "Королева-Лич Морвейн", 1000, 48, 0);
  await t.db.query("update eltar.world_boss set hp = 270");
  assertMatch(await refreshWidget(c), /босс/);
  const m = read(last().code).match;
  assertEquals([m.score.team_a, m.score.team_b], [73, 27]);
  assertMatch(m.state, /^(Уйдёт через \d+ ч|Последний час боя)$/);
  assert(m.team_a.icon_id && m.team_b.icon_id && m.team_a.descr.length <= 50);
  const up = calls.filter((x) => x.m === "appWidgets.saveGroupImage").length;
  await t.db.query("update eltar.world_boss set hp = 200");
  bad.match = true;
  assertMatch(await refreshWidget(c), /топ/);
  assertEquals(last().type, "table");
  assertEquals(calls.filter((x) => x.m === "appWidgets.saveGroupImage").length, up, "картинки второй раз не грузим");
  await t.db.query("update eltar.world_boss set hp = 0, killed = true, ended_at = now()");
  assertEquals(await bossMatch(c, () => Promise.resolve({})), null);
  await t.db.close();
});
