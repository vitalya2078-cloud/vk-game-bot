// Виджет в шапке группы: «Топ недели», а пока идёт охота на мирового босса - счёт боя.
// Ключ с правом app_widget выдаёт мини-приложение (страница vidzhet.html) кнопкой админа. Обновление - вместе с живой обложкой, раз в 15 минут.
import { ASSETS } from "./assets.ts";
import { cors } from "./blog.ts";
import { eventActive, fair, weekId } from "./event.ts";
import { isNpc } from "./npc.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const WIDGET = { token: "widget_token", off: "widget_off", key: "widget_key", img: "widget_img", err: "widget_err", gapSec: 40 };
const URL_BOT = "https://vk.me/eltarhroniks?ref=vidzhet";
const RAW = `${ASSETS}/widget`;
const TOKEN = /^[A-Za-z0-9._-]{40,600}$/;

export interface WidgetCtx { store: Store; now: () => number; groupId: () => Promise<number>; api: (token: string) => VkApi; load?: typeof fetch }
export interface WidgetView { type: "table" | "match"; body: Record<string, unknown> }

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const heroes = (s: string) => cut(s.replace(/[\r\n]+/g, " ").trim() || "Герой", 40);
export const widgetCode = (w: WidgetView): string => `return ${JSON.stringify(w.body).replace(/[\u2028\u2029]/g, " ")};`;

export async function weekTable(c: WidgetCtx): Promise<WidgetView> {
  const now = c.now(), week = await c.store.weekTop(weekId(now), 5);
  const foot = { title_url: URL_BOT, more: "Начать игру", more_url: URL_BOT };
  const rows = week.length ? week : (await c.store.top("level", 60)).filter((x) => !isNpc(x.id)).slice(0, 5).map((x) => ({ name: x.name, level: x.level, n: 0 }));
  const cells = rows.map((r, i) => [{ text: `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${heroes(r.name)}`, url: URL_BOT }, { text: String(r.level) }, ...(week.length ? [{ text: String(r.n) }] : [])]);
  return {
    type: "table",
    body: {
      title: week.length ? "Топ недели" : eventActive(now) && fair(now).key === "winter" ? "Герои Эльтара этой зимой" : "Герои Эльтара", ...foot,
      head: [{ text: "Герой" }, { text: "Уровень" }, ...(week.length ? [{ text: "Победы" }] : [])],
      body: cells.length ? cells : [[{ text: "Место первого героя свободно", url: URL_BOT }, { text: "1" }]],
    },
  };
}

export async function bossMatch(c: WidgetCtx, icons: (keys: string[]) => Promise<Record<string, string>>): Promise<WidgetView | null> {
  const b = await c.store.wbState(0);
  if (!b?.active || !(b.max_hp > 0)) return null;
  const left = Math.min(100, Math.max(1, Math.ceil(b.hp / b.max_hp * 100))), h = Math.max(1, Math.ceil((Date.parse(b.ends_at) - c.now()) / 3600_000));
  const img = await icons(["geroi", b.key]);
  return {
    type: "match",
    body: {
      title: "Мировой босс вышел на бой", title_url: URL_BOT, more: "Вступить в бой", more_url: URL_BOT,
      match: {
        state: h > 1 ? `Уйдёт через ${h} ч` : "Последний час боя",
        team_a: { name: "Герои", descr: "нанесли урона, %", ...(img.geroi ? { icon_id: img.geroi } : {}) },
        team_b: { name: cut(b.name, 40), descr: "осталось сил, %", ...(img[b.key] ? { icon_id: img[b.key] } : {}) },
        score: { team_a: 100 - left, team_b: left },
      },
    },
  };
}

/** Картинки команд: загружаются один раз, дальше берутся готовые номера. Без картинок виджет тоже живёт. */
async function icons(c: WidgetCtx, vk: VkApi, keys: string[]): Promise<Record<string, string>> {
  const have: Record<string, string> = JSON.parse((await c.store.kvGet(WIDGET.img)) || "{}"), get = c.load ?? fetch;
  let fresh = false;
  for (const k of keys.filter((k) => !have[k] && /^[a-z]+$/.test(k))) {
    try {
      const pic = await get(`${RAW}/${k}.jpg`);
      if (!pic.ok) throw new Error(`картинка ${k}: HTTP ${pic.status}`);
      const { upload_url } = await vk.call<{ upload_url: string }>("appWidgets.getGroupImageUploadServer", { image_type: "50x50" });
      const form = new FormData();
      form.append("file", new Blob([await pic.arrayBuffer()], { type: "image/jpeg" }), `${k}.jpg`);
      const raw = await (await get(upload_url, { method: "POST", body: form })).text(), up = JSON.parse(raw);
      const r = await vk.call<{ id: string }>("appWidgets.saveGroupImage", up.image ? { hash: up.hash, image: up.image } : { image: btoa(raw), hash: up.hash });
      if (r?.id) have[k] = r.id, fresh = true;
    } catch (e) {
      console.warn("widget img", (e as Error).message);
    }
  }
  if (fresh) await c.store.kvSet(WIDGET.img, JSON.stringify(have));
  return have;
}

/** Обновить виджет, если данные изменились. Не бросает: виджет не должен мешать обложке. */
export async function refreshWidget(c: WidgetCtx): Promise<string> {
  const token = await c.store.kvGet(WIDGET.token);
  if (!token || (await c.store.kvGet(WIDGET.off))) return "виджет: не подключён";
  try {
    const vk = c.api(token), put = (w: WidgetView) => vk.call("appWidgets.update", { type: w.type, code: widgetCode(w) });
    let w = (await bossMatch(c, (k) => icons(c, vk, k)).catch((e) => (console.warn("widget boss", (e as Error).message), null))) ?? await weekTable(c);
    const key = widgetCode(w);
    if ((await c.store.kvGet(WIDGET.key)) === key) return "виджет: без изменений";
    try {
      await put(w);
    } catch (e) {
      if (w.type !== "match") throw e;
      // счёт боя не приняли - показываем обычную таблицу
      console.warn("widget match", (e as Error).message);
      await new Promise((r) => setTimeout(r, c.load ? 0 : 1000));
      await put(w = await weekTable(c));
    }
    await c.store.kvSet(WIDGET.key, key);
    await c.store.kvSet(WIDGET.err, "");
    return `виджет: обновлён (${w.type === "match" ? "босс" : "топ"})`;
  } catch (e) {
    const m = (e as Error).message.replaceAll(token, "***").slice(0, 200);
    if ((await c.store.kvGet(WIDGET.err)) !== m) {
      await c.store.kvSet(WIDGET.err, m);
      console.error("widget", m);
    }
    return `виджет: ошибка - ${m}`;
  }
}

/** POST /widget {token} со страницы мини-приложения. Ключ примем, только если он от нашей группы: такой выдают лишь её админу. */
export async function widgetConnect(req: Request, c: WidgetCtx): Promise<Response> {
  const { ok, headers } = cors(req), no = (error: string, status: number) => Response.json({ error }, { status, headers });
  if (!ok) return no("чужой сайт", 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return no("только POST", 405);
  let token = "";
  try {
    const raw = await req.text();
    token = raw.length < 1000 ? String(JSON.parse(raw)?.token ?? "") : "";
  } catch { /* ниже */ }
  if (!TOKEN.test(token)) return no("ключ не похож на ключ сообщества", 400);
  let gid = 0;
  try {
    const r = await c.api(token).call<any>("groups.getById", {});
    gid = Number((r?.groups ?? r)?.[0]?.id ?? 0);
  } catch { /* чужой или старый ключ */ }
  if (!gid || gid !== await c.groupId()) return no("ключ не от группы «Хроники Эльтара»", 403);
  try {
    const w = await weekTable(c);
    await c.store.kvSet(WIDGET.token, token);
    for (const k of [WIDGET.key, WIDGET.err, WIDGET.off]) await c.store.kvSet(k, "");
    return Response.json({ type: w.type, code: widgetCode(w) }, { headers });
  } catch (e) {
    console.error("widget", (e as Error).message);
    return no("сервер занят, попробуйте ещё раз", 503);
  }
}

export async function widgetStatus(store: Store): Promise<string> {
  const [t, off, err, key] = await Promise.all([WIDGET.token, WIDGET.off, WIDGET.err, WIDGET.key].map((k) => store.kvGet(k)));
  if (!t) return "📊 Виджет группы ещё не подключён.";
  return [`📊 Виджет группы: ${off ? "не обновляется" : "обновляется раз в 15 минут"}.`, ...(err ? [`⚠ Последняя ошибка: ${err}`] : key ? [`Сейчас показан ${key.includes('"match"') ? "бой с мировым боссом" : "топ недели"}.`] : ["Первое обновление ещё впереди."]), "", "Поменять: «adm-виджет вкл» или «adm-виджет выкл»."].join("\n");
}
