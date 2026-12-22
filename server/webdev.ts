// Стенд для разработки сайта: база в памяти (PGlite), поддельный ВК, настоящие правила игры.
//   deno run -A server/webdev.ts [--port 4190]
// http://127.0.0.1:4190/dev/login?u=1&lv=12&cls=mage - войти героем (lv=0 - без героя; без lv - каким остался)
// Слушает только этот компьютер. На боевой сервер не ставить: вход здесь без проверки.

import { FakeVk, makeDb, signLaunch } from "../tests/harness.ts";
import { Bot } from "../supabase/functions/eltar/bot.ts";
import { BALANCE, CLASSES, ClassId, LOCATIONS, SLOTS } from "../supabase/functions/eltar/content.ts";
import { autoEquip, makeItem, newPlayerData, stats, tierForLevel } from "../supabase/functions/eltar/engine.ts";
import { MEDIA_KEYS } from "../supabase/functions/eltar/media.ts";
import { newToken, sha, WEB, webApi } from "../supabase/functions/eltar/web.ts";

const MINI = { app: 1, secret: "dev" }; // выдуманное приложение ВК
const at = Deno.args.indexOf("--port");
const port = Number(at >= 0 ? Deno.args[at + 1] : 4190) || 4190;
const { db, store } = await makeDb();
const vk = new FakeVk();
const bot = new Bot({ store, vk, groupId: () => Promise.resolve(vk.groupId), rateLimit: 12, webUrl: `http://127.0.0.1:${port}/`, upload: () => Promise.resolve("photo-777_1") });
const api = webApi({ bot, store, webUrl: "http://127.0.0.1/", mini: MINI });
await Promise.all(MEDIA_KEYS.map((k, i) => store.mediaSet(k, `-777_${1000 + i}`, null)));

/** Герой нужного уровня: вещи на себе и в сумке, золото, зелья, питомец. */
async function hero(id: number, lv: number, cls: ClassId, name: string): Promise<void> {
  await db.query("delete from eltar.players where id = $1", [id]);
  if (lv <= 0) return;
  const now = Date.now(), p = await store.createPlayer(id, name, cls, 100, newPlayerData(now)), d = p.data;
  p.level = lv;
  if (lv > 1) {
    p.gold = 500 * lv;
    p.gems = 60;
    d.wins = lv * 5;
    d.potions = { small: 12, big: 4 };
    d.cons = { knife: 5, scroll: 2 };
    d.mats = { ore: 20 * lv, herb: 20 * lv, stone: 3 };
    d.pets = ["wolf"];
    d.pet = "wolf";
    const top = lv >= 30 ? 4 : lv >= 10 ? 3 : 2;
    for (const [i, s] of [...SLOTS, ...SLOTS].entries()) d.inv.push(makeItem(p, Math.random, s, Math.max(1, lv - (i % 3)), tierForLevel(lv), i < SLOTS.length ? 1 : i % 2 ? top : 0, i % 4 ? "own" : undefined));
    autoEquip(p);
    // есть что надеть и есть вещь на вырост
    d.inv.push(makeItem(p, Math.random, "weapon", lv, tierForLevel(lv), top, "own"), makeItem(p, Math.random, "amulet", lv + 3, tierForLevel(lv), 2));
    // прежние боссы побеждены, босс самой дальней земли ждёт вызова
    const open = LOCATIONS.filter((l) => lv >= l.minLevel);
    d.bk = Object.fromEntries(open.slice(0, -1).map((l) => [l.boss.key, 1]));
    d.bst = Object.fromEntries(open.map((l) => [l.mobs[0].key, BALANCE.bossAfter]));
  } else d.tut = { n: 0 };
  d.hp = stats(p).maxHp;
  if (!(await store.savePlayer(p))) throw new Error("герой не сохранился");
}

// соседи по миру: для арены, топа, дуэлей и писем
const ids = Object.keys(CLASSES) as ClassId[];
for (const [i, n] of ["Борис", "Веда", "Гордей", "Лада", "Мирон", "Злата", "Радим", "Яра"].entries()) await hero(9001 + i, 3 + i * 5, ids[i], n);
await bot.tick().catch((e) => console.error("tick", e));
for (const [ms, fn] of [[60_000, () => bot.autoBattleSweep()], [600_000, () => bot.tick()], [60_000, () => Promise.resolve(vk.reset())]] as [number, () => Promise<unknown>][]) {
  setInterval(() => fn().catch((e) => console.error("расписание", e)), ms);
}

async function login(q: URLSearchParams): Promise<Response> {
  const u = Number(q.get("u") ?? 1), cls = q.get("cls") ?? "warrior";
  if (!Number.isSafeInteger(u) || u <= 0 || u >= 2_000_000_000 || !(cls in CLASSES)) return new Response(`u - число, cls - один из: ${ids.join(", ")}`, { status: 400 });
  const lv = q.has("lv") ? Math.max(0, Math.min(300, Math.floor(Number(q.get("lv"))) || 0)) : (await store.getPlayer(u)) ? null : 1;
  if (lv !== null) await hero(u, lv, cls as ClassId, q.get("name") ?? "Странник");
  if (q.has("vk")) { // как из ВК: &vk=mobile_android
    const p = `vk_app_id=${MINI.app}&vk_platform=${q.get("vk") || "desktop_web"}&vk_ts=${Math.floor(Date.now() / 1000)}&vk_user_id=${u}`;
    return new Response(null, { status: 302, headers: { location: `/?${p}&sign=${await signLaunch(p, MINI.secret)}`, "cache-control": "no-store" } });
  }
  const key = newToken();
  await store.webKey(u, await sha(key), WEB.keyMin);
  return new Response(null, { status: 302, headers: { location: `/#k=${key}`, "cache-control": "no-store" } });
}

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", webmanifest: "application/manifest+json",
  svg: "image/svg+xml", jpg: "image/jpeg", png: "image/png", webp: "image/webp", ico: "image/x-icon", woff2: "font/woff2", mp3: "audio/mpeg", ogg: "audio/ogg",
};
const root = new URL("../", import.meta.url);
async function file(path: string): Promise<Response> {
  const p = decodeURIComponent(path).replace(/^\/+/, "") || "index.html";
  if (p.includes("..") || p.includes("\\") || p.includes("\0")) return new Response("нет", { status: 404 });
  const tries = p.startsWith("img/") ? [`assets/media/${p.slice(4)}`, `web/${p}`] : [`web/${p.endsWith("/") ? `${p}index.html` : p}`];
  for (const t of tries) {
    const b = await Deno.readFile(new URL(t, root)).catch(() => null);
    if (b) return new Response(b, { headers: { "content-type": MIME[t.split(".").pop()!] ?? "application/octet-stream", "cache-control": "no-store" } });
  }
  return new Response(`нет файла ${tries.join(" или ")}`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

Deno.serve({ hostname: "127.0.0.1", port, onListen: () => console.log(`Эльтар: http://127.0.0.1:${port}/dev/login?u=1&lv=12&cls=mage`) }, (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/api") return api(req);
  if (url.pathname === "/dev/login") return login(url.searchParams).catch((e) => new Response(String(e), { status: 500 }));
  return file(url.pathname).catch(() => new Response("нет", { status: 404 }));
});
