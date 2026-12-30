// Игра в браузере: вход по разовой ссылке, белый список, экраны и состояние как данные, бой и создание героя через API.

import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { signLaunch, FakeVk, kbPayloads, makeBot } from "./harness.ts";
import { createApp } from "../supabase/functions/eltar/app.ts";
import type { ClassId } from "../supabase/functions/eltar/content.ts";
import { makeItem, newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { btn, carousel, inline } from "../supabase/functions/eltar/vk.ts";
import { MEDIA_KEYS } from "../supabase/functions/eltar/media.ts";
import { GUARD, newToken, sha, toWeb, WEB, vkUser, webAllowed, webApi } from "../supabase/functions/eltar/web.ts";

const U = 501, V = 502, CHAT = 2_000_000_001, SITE = new URL(WEB.url).origin;
type T = Awaited<ReturnType<typeof makeBot>>;
// deno-lint-ignore no-explicit-any
type Any = any;

const setup = async (opts: Parameters<typeof makeBot>[0] = {}) => {
  const t = await makeBot(opts);
  await Promise.all(MEDIA_KEYS.map((k, i) => t.store.mediaSet(k, `-777_${1000 + i}`, null)));
  return { ...t, api: webApi({ bot: t.bot, store: t.store }) };
};
const req = (body: unknown, session?: string, headers: Record<string, string> = {}, method = "POST") =>
  new Request("https://x.test/functions/v1/eltar/api", {
    method, headers: { ...(session ? { authorization: `Bearer ${session}` } : {}), ...headers }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
async function call(t: { api: (r: Request) => Promise<Response> }, body: unknown, session?: string): Promise<Any> {
  const r = await t.api(req(body, session));
  return { status: r.status, ...(await r.json()) };
}
async function hero(t: T, id = U, lv = 1, cls: ClassId = "warrior") {
  const p = await t.store.createPlayer(id, `Герой${id}`, cls, 100, newPlayerData(t.now()));
  p.level = lv;
  p.gold = 5000;
  if (lv === 1) p.data.tut = { n: 0 };
  assert(await t.store.savePlayer(p));
  return (await t.store.getPlayer(id))!;
}
async function enter(t: T & { api: (r: Request) => Promise<Response> }, id = U): Promise<string> {
  const k = newToken();
  await t.store.webKey(id, await sha(k), WEB.keyMin);
  return (await call(t, { op: "login", k })).session;
}
/** Ссылка из кнопки последнего сообщения бота. */
const linkOf = (t: T) =>
  t.vk.calls.flatMap((c) => c.params.keyboard?.buttons?.flat() ?? []).map((b: Any) => b.action.link as string | undefined).filter((x) => x?.includes("#k=")).at(-1)!;
const press = (t: Any, s: string, p: unknown) => call(t, { op: "press", p }, s);
const btns = (v: Any) => v.rows.flat().map((b: Any) => b.p).filter(Boolean);

Deno.test("вход: ссылка из бота срабатывает один раз, в базе только отпечатки", async () => {
  const t = await setup();
  await hero(t);
  await t.press(U, { a: "nx" }); // разовые приветствия позади
  await t.press(U, { a: "web" });
  const link = linkOf(t), k = link.split("#k=")[1];
  assert(link.startsWith(WEB.url));
  assertMatch(k, /^[\w-]{43}$/);
  assertMatch(t.vk.sent().join("\n"), /Никому её не пересылайте/);
  const [a, b] = await Promise.all([call(t, { op: "login", k }), call(t, { op: "login", k })]);
  assertEquals([a.status, b.status].sort(), [200, 401]);
  const s = a.session ?? b.session;
  assertEquals((await call(t, { op: "login", k })).code, "auth");
  const dump = JSON.stringify([(await t.db.query("select * from eltar.web_keys")).rows, (await t.db.query("select * from eltar.web_sessions")).rows]);
  assert(!dump.includes(k) && !dump.includes(s));
  assertEquals((await call(t, { op: "state" }, s)).state.hero.name, `Герой${U}`);
  // новая ссылка гасит прошлую
  await t.press(U, { a: "web" });
  const k1 = linkOf(t).split("#k=")[1];
  await t.press(U, { a: "web" });
  assertEquals((await call(t, { op: "login", k: k1 })).code, "auth");
  // просрочка
  const k2 = linkOf(t).split("#k=")[1];
  await t.db.query("update eltar.web_keys set until = now() - interval '1 second'");
  assertEquals((await call(t, { op: "login", k: k2 })).code, "auth");
  await t.db.query("update eltar.web_sessions set until = now() - interval '1 second'");
  assertEquals((await call(t, { op: "state" }, s)).status, 401);
  await t.store.cleanup();
  assertEquals((await t.db.query("select 1 from eltar.web_keys union all select 1 from eltar.web_sessions")).rows.length, 0);
  await t.db.close();
});

Deno.test("сессии: чужая и подделанная не подходят, не больше пяти, выход здесь и везде", async () => {
  const t = await setup();
  await hero(t);
  await hero(t, V);
  const s = await enter(t), v = await enter(t, V);
  // чужой id в запросе ничего не меняет
  assertEquals((await call(t, { op: "state", u: V, peer: V, player: V }, s)).state.hero.name, `Герой${U}`);
  assertEquals((await call(t, { op: "state" }, newToken())).code, "auth");
  assertEquals((await call(t, { op: "state" })).code, "auth");
  assertEquals((await call(t, { op: "state" }, "' or 1=1")).code, "auth");
  const more: string[] = [];
  for (let i = 0; i < WEB.sessions; i++) more.push(await enter(t));
  assertEquals((await call(t, { op: "state" }, s)).status, 401); // самая давняя вытеснена
  assertEquals((await call(t, { op: "state" }, more[0])).status, 200);
  assertEquals((await call(t, { op: "logout" }, more[0])).ok, true);
  assertEquals((await call(t, { op: "state" }, more[0])).status, 401);
  assertEquals((await call(t, { op: "state" }, more[1])).status, 200);
  await t.press(U, { a: "webX" });
  assertEquals((await call(t, { op: "state" }, more[1])).status, 401);
  assertEquals((await call(t, { op: "state" }, v)).status, 200);
  await t.db.query("update eltar.players set banned = true where id = $1", [V]);
  assertEquals((await call(t, { op: "state" }, v)).status, 401);
  await t.db.close();
});

Deno.test("ссылку выдаём только в личке; закрытый сайт не предлагаем", async () => {
  const t = await setup();
  await hero(t);
  t.vk.reset();
  await t.press(U, { a: "web", o: U }, CHAT);
  assert(t.vk.calls.filter((c) => c.params.peer_id === CHAT).every((c) => !JSON.stringify(c.params).includes("#k=")));
  await t.press(U, { a: "cat", c: "more" });
  assert(!kbPayloads(t.vk.last("messages.edit")).some((p) => p.a === "web"), "сайт отложен: кнопки нет");
  await t.db.close();
});

// ---------------- белый список ----------------

/** Кнопки, которых на сайте быть не должно: беседы, админы, казна владельца, загрузка картинок в ВК, сам вход. */
const DENIED = "isH rol tpl rlF lq aiY hp bks anG anU su pk ms ap apy ag why knT knA anV awV bkV bkO hb pd crj crl crm dk dkN dkS mv isM isT isB isS wh whA trV trH trC npG gfL gfR gfS gfT gfB gfY gfN rpl rpb ghO pt web webX card btJ cf brg fund trW bcY bcN cc cm cmA cw ck cgm cpx rcx rh dg bld lnd wd sh ue uh duelA duelD mA mD cap txB dv ow owS mb mbS anX anq cs pv pc mk mkN tA tM tQ pj pq ps pr af abstart".split(" ");
/** таблица фильтра рынка и пары наёмников, не кнопки */
const NOT_BUTTONS = ["bot.ts:shut", "features.ts:armor", "features.ts:g", "squad.ts:tank", "squad.ts:bow", "squad.ts:thief", "squad.ts:heal"];

Deno.test("белый список: беседы, админы и казна закрыты; каждая кнопка бота разобрана", async () => {
  for (const a of DENIED) assert(!webAllowed({ a }), a);
  assert(!webAllowed({ a: "hero", o: 1 }) && !webAllowed({ a: "hero", cp: 1 }) && !webAllowed({ a: "help", t: "adm" }));
  const dir = new URL("../supabase/functions/eltar/", import.meta.url), lost = new Set<string>();
  for (const f of Deno.readDirSync(dir)) {
    if (!f.name.endsWith(".ts")) continue;
    for (const m of (await Deno.readTextFile(new URL(f.name, dir))).matchAll(/\ba: "([A-Za-z0-9]+)"/g)) if (!webAllowed({ a: m[1] }) && !DENIED.includes(m[1])) lost.add(`${f.name}:${m[1]}`);
  }
  assertEquals([...lost].filter((x) => !NOT_BUTTONS.includes(x)), []); // новую кнопку впишите в ALLOWED (web.ts) или в DENIED выше
  const t = await setup({ admins: [U], owner: U });
  await hero(t);
  const s = await enter(t);
  for (const p of [{ a: "fund" }, { a: "ck", c: CHAT, k: "t:antimat" }, { a: "bcY" }, { a: "help", t: "adm" }, { a: "hero", o: U }, { a: "map", cp: 1 }, { a: "нет" }]) {
    const r = await press(t, s, p);
    assertEquals([r.status, r.code], [400, "bad"], JSON.stringify(p));
  }
  for (const p of [null, [], "hero", 5, {}, { a: 5 }, { a: "hero", x: { y: 1 } }, { a: "hero", x: [1] }, { a: "say", t: "я".repeat(300) }]) assertEquals((await press(t, s, p)).status, 400, JSON.stringify(p));
  // словами закрытое тоже не открыть, даже хозяину игры
  t.vk.reset();
  for (const text of ["фонд", "фонд вывести все", "адм", "adm", "adm стат", "рассылка привет", "промокод создать X 5", "настройки беседы", "бан 502", "карточка", "сайт"]) {
    const r = await call(t, { op: "say", text }, s);
    assertEquals(r.status, 200, text);
    // на полке есть общая книжка «Админу»: она для всех
    assertNotMatch(JSON.stringify(r.view ?? "").replace("🛡 Админу: порядок, защита, помощники", "").replaceAll("🛡 Админу\"", ""), /Фонд владельца|Админ|adm |#k=/, text);
    if (r.view) for (const b of btns(r.view)) assert(webAllowed(b), JSON.stringify(b));
  }
  assertEquals(t.vk.calls.filter((c) => c.method.startsWith("messages.")).length, 0);
  await t.db.close();
});

// ---------------- игра ----------------

Deno.test("создание героя: класс, имя, первый бой до победы; в ВК ничего не уходит", async () => {
  const t = await setup();
  const s = await enter(t);
  const st = (await call(t, { op: "state" }, s)).state;
  assertEquals([st.hero, st.battle, st.gear, st.classes.length], [null, null, null, 8]);
  t.vk.reset();
  assertMatch((await press(t, s, { a: "hero" })).view.text, /Кем вы войдёте/);
  let r = await press(t, s, st.classes[1].p);
  assertEquals([r.state.hero.cls, r.state.hero.askName, r.view.pic], ["mage", true, "cls_mage"]);
  assertMatch(r.view.text, /Как назовём/);
  assert(btns(r.view).some((p: Any) => p.a === "nmK"));
  assertEquals((await call(t, { op: "say", text: "<b>" }, s)).state.hero.askName, true); // плохое имя
  r = await call(t, { op: "say", text: "Тихон" }, s);
  assertEquals([r.state.hero.name, r.state.hero.askName, r.view.pic], ["Тихон", false, "loc_1"]);
  assertMatch(r.notes[0], /вступает в Эльтар/);
  assertEquals(r.state.hero.tut.i, 0);
  assertEquals(r.state.hero.tut.p, { a: "go", l: 1 });
  r = await press(t, s, r.state.hero.tut.p);
  assert(r.state.battle.first && r.state.battle.wind === null);
  // даже умение мага не убивает до первого замаха
  r = await press(t, s, { a: "act", x: "skill" });
  assertEquals([r.state.battle.turn, r.state.battle.wind.k], [2, "hit"]);
  assert(r.state.battle.fresh.length > 0 && r.state.battle.mob.hp > 0);
  r = await press(t, s, { a: "act", x: "guard" });
  assert(r.state.battle.counter);
  for (let i = 0; i < 30 && r.state.battle; i++) r = await press(t, s, { a: "act", x: "hit" });
  assertEquals([r.state.battle, r.snack, r.view.at], [null, "Победа!", "act"]);
  assert(r.view.turn.length > 0 && r.state.hero.tut.ready);
  r = await press(t, s, r.state.hero.tut.p);
  assertEquals(r.state.hero.tut.i, 1);
  assert(r.state.gear.inv.length + r.state.gear.slots.filter((x: Any) => x.item).length > 0);
  assertEquals(t.vk.calls.filter((c) => c.method.startsWith("messages.")).map((c) => c.method), []);
  await t.db.close();
});

Deno.test("состояние: вещи, карта, разделы, ничего чужого; ошибка игры - всплывашкой", async () => {
  const t = await setup();
  const p = await hero(t, U, 12);
  await hero(t, V, 40);
  const w = makeItem(p, () => 0.5, "weapon", 12, 2, 3, "own"), a = makeItem(p, () => 0.5, "armor", 14, 2, 0, "own");
  p.data.inv = [a, w];
  p.data.potions = { small: 2, big: 1 };
  p.data.hp = 10;
  assert(await t.store.savePlayer(p));
  const s = await enter(t), st = (await call(t, { op: "state" }, s)).state;
  assertEquals(st.gear.inv[0].i, w.id);
  assertEquals([st.gear.inv[0].better, st.gear.inv[0].rar, st.gear.inv[1].need > 12], [true, 3, true]);
  assert(st.gear.inv[0].sell > 0 && st.gear.inv[0].diff.length > 0);
  assertEquals(st.gear.slots.length, 6);
  assertEquals(st.hero.potions, { small: 2, big: 1 });
  assert(st.hero.hpIn > 0 && st.hero.tut === null);
  assertEquals(st.map.filter((l: Any) => l.current).length, 1);
  assertEquals(st.map.map((l: Any) => l.id), [...st.map.map((l: Any) => l.id)].sort((x, y) => x - y));
  assert(st.map.filter((l: Any) => !l.open).every((l: Any) => l.boss === null && l.about === ""));
  assert(st.places.every((x: Any) => webAllowed(x.p)) && st.next.every((x: Any) => webAllowed(x.p)));
  assertEquals(st.places.find((x: Any) => x.key === "aw").locked, 20);
  assertEquals(st.places.find((x: Any) => x.key === "arena").locked, undefined);
  assertEquals([st.auto, st.tower.best, st.daily.ready], [null, 0, true]);
  assertEquals(st.away, 0);
  assert(!JSON.stringify(st).includes(`Герой${V}`) && !JSON.stringify(st).includes(String(V)));
  await t.db.query("update eltar.players set last_seen = now() - interval '30 hours' where id = $1", [U]);
  t.advance(Date.now() - t.now());
  assertEquals((await call(t, { op: "state" }, s)).state.away, 30);
  // вопрос перед продажей редкого и заточенного
  let r = await press(t, s, { a: "sell", i: w.id });
  assertMatch(r.view.text, /насовсем/);
  assertEquals(r.state.gear.inv.length, 2);
  assert(btns(r.view).some((x: Any) => x.a === "sell" && x.ok === 1));
  r = await press(t, s, { a: "sell", i: a.id });
  assertEquals(r.state.gear.inv.length, 1);
  r = await press(t, s, { a: "eq", i: w.id });
  assertEquals(r.state.gear.slots.find((x: Any) => x.slot === "weapon").item.i, w.id);
  r = await press(t, s, { a: "sell", i: 999 });
  assertEquals([r.status, r.view], [200, null]);
  assert(r.snack);
  // зелье из «Вещей» возвращает в «Вещи»
  r = await press(t, s, { a: "drink", r: "gear" });
  assert(btns(r.view).some((x: Any) => x.a === "bag") && btns(r.view).some((x: Any) => x.a === "set" || x.a === "forge"));
  await t.db.close();
});

Deno.test("все экраны из разделов открываются, картинки ключами", async () => {
  const t = await setup();
  const p = await hero(t, U, 25);
  p.data.pets = ["wolf"];
  assert(await t.store.savePlayer(p));
  const s = await enter(t);
  const { places } = (await call(t, { op: "state" }, s)).state;
  t.vk.reset();
  for (const x of places) {
    t.advance(2000);
    const r = await press(t, s, x.p);
    assertEquals(r.status, 200, x.key);
    assert(r.view, `${x.key}: ${r.snack}`);
    assert(!/\[(id|club)\d|photo-/.test(JSON.stringify(r.view)), x.key);
    if (r.view.pic) assert(MEDIA_KEYS.includes(r.view.pic), r.view.pic);
    for (const b of btns(r.view)) assert(webAllowed(b), `${x.key}: ${JSON.stringify(b)}`);
  }
  assertEquals(t.vk.calls.filter((c) => c.method.startsWith("messages.")).map((c) => c.params), []);
  await t.db.close();
});

Deno.test("экран в данные: карусель карточками, закрытые кнопки и упоминания убраны", () => {
  const kb = inline([[btn.cb("🖼 Карточка", { a: "card" }), btn.cb("👤 Герой", { a: "hero" })], [btn.link("📖 Читать", "https://vk.com/x")]]);
  const pic = (id: string) => ({ "-777_1": "loc_1", "-777_2": "pet_wolf" })[id];
  assertEquals(toWeb("hero", { text: "[id5|Борис] здесь\n🖼 Карточка - герой картинкой", kb, photo: "-777_1" }, pic), {
    at: "hero", text: "Борис здесь", pic: "loc_1", rows: [[{ l: "👤 Герой", c: "secondary", p: { a: "hero" } }], [{ l: "📖 Читать", c: "secondary", url: "https://vk.com/x" }]],
  });
  const tpl = carousel([{ title: "Волк", description: "Спутник", photo_id: "-777_2", buttons: [btn.cb("Взять", { a: "ptc" }, "positive"), btn.cb("Х", { a: "fund" })] }]);
  assertEquals(toWeb("pets", { text: "x", pre: "Питомцы", tplText: "Листайте", tpl, kb }, pic), {
    at: "pets", text: "Питомцы\n\nЛистайте", rows: [], cards: [{ title: "Волк", text: "Спутник", pic: "pet_wolf", buttons: [{ l: "Взять", c: "positive", p: { a: "ptc" } }] }],
  });
});

Deno.test("текст: команды, поиск, автобой и письма разбираются как в личке", async () => {
  const t = await setup();
  await hero(t, U, 12);
  await hero(t, V, 12);
  const s = await enter(t), say = (text: string) => call(t, { op: "say", text }, s);
  assertEquals((await say("сумка")).view.at, "bag");
  assert(btns((await say("товар дня")).view).some((p: Any) => p.a === "bs"));
  assert((await say("рыбалка")).view.text.length > 20);
  assertEquals((await say("настройки")).view.at, "cat");
  assertEquals((await say("   ")).status, 400);
  assertEquals((await call(t, { op: "say", text: 5 }, s)).status, 400);
  await press(t, s, { a: "go", l: 1 });
  const fled = await say("сбежать");
  assertEquals(fled.view.at, "act");
  t.vk.reset();
  const num = (await t.store.getPlayer(V))!.num;
  assertEquals((await say(`лс ${num} Привет`)).status, 200);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.peer_id), [V]); // письмо другому герою - в ВК
  await t.db.close();
});

// ---------------- запрос ----------------

Deno.test("запрос: CORS, метод, размер, частота, переезд", async () => {
  const t = await setup({ rateLimit: 3 });
  await hero(t);
  const s = await enter(t);
  for (const origin of [SITE]) {
    const r = await t.api(req(null, undefined, { origin }, "OPTIONS"));
    assertEquals([r.status, r.headers.get("access-control-allow-origin")], [204, origin]);
  }
  for (const origin of ["http://localhost:8080", "https://evil.example", "http://localhost.evil.example", "https://vitalya2078-cloud.github.io.evil.example", "null"]) {
    const r = await t.api(req({ op: "state" }, s, { origin }));
    assertEquals([r.status, r.headers.get("access-control-allow-origin")], [403, null], origin);
  }
  assertEquals((await t.api(req(null, s, {}, "GET"))).status, 400);
  assertEquals((await call(t, "не json", s)).code, "bad");
  assertEquals((await call(t, "[]", s)).code, "bad");
  assertEquals((await call(t, { op: "нет" }, s)).code, "bad");
  assertEquals((await call(t, { op: "say", text: "а".repeat(5000) }, s)).code, "bad");
  let slow = 0;
  for (let i = 0; i < 6; i++) if ((await call(t, { op: "state" }, s)).status === 429) slow++;
  assert(slow > 0);
  const api = webApi({ bot: t.bot, store: t.store, busy: () => Promise.resolve(true) });
  const r = await api(req({ op: "state" }, s));
  assertEquals([r.status, (await r.json()).code], [503, "busy"]);
  await t.db.close();
});

Deno.test("app.ts: /api отвечает сайту, событиям ВК не мешает", async () => {
  const t = await setup();
  await hero(t);
  const app = createApp({ token: "x", dbUrl: "postgres://x@127.0.0.1:1/x", pool: 1, selfUrl: "https://x.test/eltar", vk: new FakeVk(), store: t.store });
  const r = await app.handle(req({ op: "state" }, await enter(t), { origin: SITE }));
  assertEquals([r.status, (await r.json()).state.hero.name], [200, `Герой${U}`]);
  assertEquals((await app.handle(new Request("https://x.test/functions/v1/eltar", { method: "POST", body: "{}" }))).headers.get("access-control-allow-origin"), null);
  await app.close();
  await t.db.close();
});

Deno.test("бот: «настройки», «сбежать», «товар дня», продажа редкого с вопросом", async () => {
  const t = await setup();
  const p = await hero(t, U, 12);
  const it = makeItem(p, () => 0.5, "weapon", 12, 2, 2, "own"), up = { ...makeItem(p, () => 0.5, "armor", 12, 2, 0, "own"), up: 1 };
  p.data.inv = [it, up];
  assert(await t.store.savePlayer(p));
  await t.press(U, { a: "nx" });
  await t.msg(U, "настройки");
  assert(kbPayloads(t.vk.last()).some((x) => x.a === "ntf"));
  await t.msg(U, "товар дня");
  assert(kbPayloads(t.vk.last()).some((x) => x.a === "bs"));
  for (const w of ["бежать", "сбежать"]) {
    await t.press(U, { a: "go", l: 1 });
    const turn = (await t.store.getPlayer(U))!.data.battle!.turn;
    await t.msg(U, w);
    const b = (await t.store.getPlayer(U))!.data.battle;
    assert(!b || b.turn > turn, w);
    for (let i = 0; i < 40 && (await t.store.getPlayer(U))!.data.battle; i++) await t.msg(U, w);
  }
  for (const x of [it, up]) {
    const n = (await t.store.getPlayer(U))!.data.inv.length;
    await t.press(U, { a: "sell", i: x.id });
    assertEquals((await t.store.getPlayer(U))!.data.inv.length, n);
    await t.press(U, { a: "sell", i: x.id, ok: 1 });
    assertEquals((await t.store.getPlayer(U))!.data.inv.length, n - 1);
  }
  await t.db.close();
});

Deno.test("имена из прототипа не проходят как класс, товар, слот или промысел", async () => {
  const t = await setup(), token = await enter(t);
  const press = (p: unknown) => call(t, { op: "press", p }, token);
  for (const c of ["constructor", "toString", "__proto__"]) {
    await press({ a: "cls", c });
    assertEquals(await t.store.getPlayer(U), null, c);
  }
  await hero(t);
  const before = JSON.stringify((await t.store.getPlayer(U))!.data.mats ?? {});
  for (const k of ["constructor", "toString", "__proto__"]) {
    for (const p of [{ a: "gs", k, h: 2 }, { a: "bg", k }, { a: "bc", k }, { a: "cg", s: k }, { a: "fg", s: k }, { a: "fgV", s: k }]) {
      const r = await press(p);
      assert(r.status < 500 && !/уронил перо/.test(JSON.stringify(r)), JSON.stringify([p, r]).slice(0, 300));
    }
  }
  assertEquals(JSON.stringify((await t.store.getPlayer(U))!.data.mats ?? {}), before);
  await t.db.close();
});

Deno.test("поток неудачных входов упирается в счётчик, а живая сессия работает", async () => {
  const t = await setup();
  await hero(t);
  const s = await enter(t);
  const st: number[] = [];
  for (let i = 0; i < GUARD.bad + 5; i++) st.push((await call(t, { op: "state" }, newToken())).status);
  assertEquals([st[0], st.at(-1)], [401, 429]);
  assertEquals((await call(t, { op: "state" }, s)).status, 200);
  for (let i = 0; i < GUARD.login; i++) st.push((await call(t, { op: "login", k: newToken() })).status);
  assertEquals(st.at(-1), 429);
  await t.db.close();
});

Deno.test("вход из ВК: подпись, срок и приложение проверяются", async () => {
  // пример из официального репозитория VKCOM/vk-apps-launch-params, дополнить нельзя: в нём нет vk_ts, поэтому сверяем саму подпись
  const sample = "vk_access_token_settings=&vk_app_id=6736218&vk_are_notifications_enabled=1&vk_is_app_user=1&vk_language=ru&vk_platform=android&vk_user_id=494075";
  assertEquals(await signLaunch(sample, "wvl68m4dR1UpLrVRli"), "htQFduJpLxz7ribXRZpDFUH-XEUhC9rBPTJkjUFEkRA");
  const mini = { app: 77, secret: "тайна" }, now = Math.floor(Date.now() / 1000);
  const line = async (o: Any = {}, secret = mini.secret) => {
    const p: Any = { vk_app_id: 77, vk_platform: "mobile_android", vk_ref: "a b,c", vk_ts: now, vk_user_id: U, ...o };
    const s = Object.keys(p).sort().map((k) => `${k}=${encodeURIComponent(p[k])}`).join("&");
    return `${s}&sign=${await signLaunch(s, secret)}`;
  };
  assertEquals(await vkUser(await line(), mini), U);
  const good = await line();
  for (const bad of [good.replace(`vk_user_id=${U}`, "vk_user_id=5"), `${good}&vk_user_id=5`, good.replace(/sign=.*/, "sign="), good.replace(/&sign=.*/, ""), await line({}, "чужой ключ"), await line({ vk_app_id: 78 }), await line({ vk_ts: now - 90000 }), await line({ vk_ts: now + 9000 }), await line({ vk_user_id: "1e3x" }), ""]) {
    assertEquals(await vkUser(bad, mini).catch(() => null), null, bad);
  }
  assertEquals(await vkUser(good, { app: 77, secret: "" }), null);
  const t = await setup();
  assertEquals((await call(t, { op: "vk", q: good })).status, 401); // приложение не настроено
  const api = webApi({ bot: t.bot, store: t.store, mini }), v = { ...t, api };
  await hero(t);
  const both = await Promise.all([call(v, { op: "vk", q: good }), call(v, { op: "vk", q: good })]);
  assert(both.some((x) => x.status === 200));
  const s = both.find((x) => x.session)!.session;
  assertEquals((await call(v, { op: "state" }, s)).state.hero.name, `Герой${U}`);
  assertEquals((await call(v, { op: "vk", q: good.replace(`vk_user_id=${U}`, "vk_user_id=5") })).status, 401);
  assertEquals((await call(v, { op: "vk", q: 5 })).status, 401);
  await t.db.close();
});
