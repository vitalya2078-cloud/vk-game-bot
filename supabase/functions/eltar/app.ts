// Приложение бота: события ВК, расписания, настройка сообщества. Одинаково работает в Supabase (index.ts) и на своём сервере (server/main.ts).

import { isChat } from "./peers.ts";
import { blog } from "./blog.ts";
import { silaApi } from "./energy.ts";
import { refreshWidget, widgetConnect, type WidgetCtx } from "./widget.ts";
import postgres from "npm:postgres@3.4.5";
import { autoPost } from "./autopost.ts";
import { festPost } from "./festpost.ts";
import { sendStory } from "./stories.ts";
import { channelPost, keyOk, loadPosts, queuePosts } from "./posts.ts";
import { BatchVk } from "./batch.ts";
import { Bot } from "./bot.ts";
import { DONUT_EVENTS } from "./donut.ts";
import { GROUP_EVENTS } from "./mir.ts";
import { sqlRpc, Store } from "./store.ts";
import { VkApi, VkClient } from "./vk.ts";
import { Net, NoVk, Tg, tgCall, type TgCall } from "./tg.ts";
import { COMMANDS, FACE, TgIn } from "./tgin.ts";
import { uploadCover, uploadMedia } from "./media.ts";
import { refreshLiveCover } from "./livecover.ts";
import { exportTable, moveKey, MOVED } from "./move.ts";
import { webApi } from "./web.ts";
import { applyInfo, authFinish, authStartUrl, DEFAULT_APP_ID, userVk } from "./manage.ts";

const env = (k: string) => Deno.env.get(k) ?? "";

export interface AppOptions {
  token: string; dbUrl: string;
  /** адрес, на который ВК шлёт события */
  selfUrl: string;
  /** соединений с базой */
  pool: number;
  vk?: VkApi;
  /** бот Телеграма: ключ или готовый клиент (тесты). Задан - это отдельный бот со своим миром (схема eltar_tg), людей и групп ВК он не видит */
  tg?: string | TgCall;
  /** своя база (тесты) */
  store?: Store;
  /** адрес сайта игры; пустой - вход через браузер закрыт. Нет - ELTAR_WEB_URL или обычный адрес */
  webUrl?: string;
}

// deno-lint-ignore no-explicit-any
/** Дольше этого - строка в журнал: ищем, что тормозит у людей. */
const SLOW = 2500;
let served = false;
/** Что именно тормозило: вид события, код кнопки, беседа или личка. Ни текста, ни людей. */
// deno-lint-ignore no-explicit-any
export function slowName(body: any): string {
  const o = body?.object ?? {}, m = o.message ?? o;
  let p = o.payload;
  if (typeof p === "string") try { p = JSON.parse(p); } catch { p = null; }
  const word = (x: unknown) => typeof x === "string" && /^[\w-]{1,8}$/.test(x);
  // у общих кнопок модулей (pk) важно, какой модуль и какое действие: иначе по журналу не понять, что тормозит
  const key = word(p?.a) ? ` ${p.a}${p.a === "pk" && word(p?.m) ? `:${p.m}${word(p?.k) ? `:${p.k}` : ""}` : ""}` : "";
  return `${String(body?.type ?? "?").slice(0, 30)}${key}${m.peer_id ? isChat(Number(m.peer_id)) ? " chat" : " dm" : ""}`;
}

export function createApp(o: AppOptions): { handle: (req: Request) => Promise<Response>; process: (body: any) => Promise<void>; bot: Bot; store: Store; vk: VkApi; groupId: () => Promise<number>; close: () => Promise<void> } {
  const VK_TOKEN = o.token;
  // хозяин и админы из секретов - люди ВК; в Телеграме они записаны в его базе: kv owner_id и bot_admins
  const ADMIN_IDS = o.tg ? [] : env("ELTAR_ADMIN_IDS").split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0);
  // владелец бота (фонд комиссий): секрет ELTAR_OWNER_ID, иначе запись owner_id в eltar.kv, иначе первый админ
  const OWNER_ID = o.tg ? 0 : parseInt(env("ELTAR_OWNER_ID"), 10) || 0;
  const SELF_URL = o.selfUrl;
  const WEB_URL = o.webUrl ?? (env("ELTAR_WEB_URL") || undefined);
  /** мини-приложение ВК: ELTAR_MINI_APP - номер, ELTAR_MINI_SECRET - защищённый ключ */
  const mini = { app: o.tg ? 0 : parseInt(env("ELTAR_MINI_APP"), 10) || 0, secret: env("ELTAR_MINI_SECRET").trim() };
  const VKID_APP = env("ELTAR_VKID_APP") || DEFAULT_APP_ID;
  const AUTH_REDIRECT = `${SELF_URL}/auth`;

  const sql = postgres(o.dbUrl, { prepare: false, max: o.pool, idle_timeout: o.pool > 3 ? 20 : 8, connect_timeout: 10 });
  /** База не пустила: свободных мест нет. Запрос не выполнялся, поэтому его можно повторить. */
  const full = (e: unknown) => /53300|remaining connection slots|too many clients|CONNECT_TIMEOUT|ECONNREFUSED/i.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`);
  const run = async (q: string): Promise<{ r: unknown }[]> => {
    for (let i = 0; ; i++) {
      try {
        return await sql.unsafe(q) as unknown as { r: unknown }[];
      } catch (e) {
        if (i >= 6 || !full(e)) throw e;
        await new Promise((r) => setTimeout(r, 150 * 2 ** i * (0.6 + Math.random() * 0.8)));
      }
    }
  };
  const store = o.store ?? new Store(sqlRpc(run, o.tg ? "eltar_tg" : "eltar"));
  const vkOnly = o.vk ?? new VkClient(VK_TOKEN);
  const tgApi = !o.tg ? null : typeof o.tg === "string" ? tgCall(o.tg) : o.tg;
  let tgMe: Promise<{ id: number; login: string }> | null = null;
  const me = () => tgMe ??= tgApi!("getMe", {}).then((r) => ({ id: Number(r.id), login: String(r.username) })).catch((e) => { tgMe = null; throw e; });
  const net = tgApi ? new Net(new NoVk(vkOnly), new Tg(tgApi, store, me, () => myGroupId())) : null;
  const vk: VkApi = net ?? vkOnly;

  /** Бот переехал: старая копия молчит, чтобы игроки не получали сообщения дважды. */
  let movedAt = 0, isMoved = false;
  async function moved(): Promise<boolean> {
    if (Date.now() - movedAt > 30_000) [isMoved, movedAt] = [!!(await store.kvGet(MOVED).catch(() => "")), Date.now()];
    return isMoved;
  }

  let groupId = 0;
  let confirmation = "";
  let secretCache = "";

  async function myGroupId(): Promise<number> {
    if (!groupId) {
      // копий бота много и живут они недолго: номер сообщества помним в базе, а не спрашиваем у ВК каждый раз
      const key = `gid:${(await vkSecret()).slice(0, 8)}`;
      groupId = Number(await store.kvGet(key).catch(() => 0)) || 0;
      if (!groupId) {
        const r = await vk.call<any>("groups.getById", {});
        const g = Array.isArray(r) ? r[0] : r?.groups?.[0];
        groupId = Number(g?.id ?? 0);
        if (groupId) await store.kvSet(key, String(groupId)).catch(() => {});
      }
    }
    return groupId;
  }

  /** Секрет Callback API выводится из ключа сообщества - отдельно хранить не нужно. */
  async function vkSecret(): Promise<string> {
    if (!secretCache) {
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`eltar-callback:${VK_TOKEN}`)));
      secretCache = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
    }
    return secretCache;
  }

  const isGameAdmin = async (id: number) => ADMIN_IDS.includes(id) || (await store.isAdmin(id).catch(() => false));
  const widget: WidgetCtx = { store, now: Date.now, groupId: () => myGroupId(), api: (t) => new VkClient(t) };
  const adminVk = () => o.tg ? Promise.resolve(null) : userVk(store, VKID_APP);
  const bot = new Bot({ store, vk, adminIds: ADMIN_IDS, ownerId: OWNER_ID, groupId: () => myGroupId().catch(() => 0), userVk: adminVk, rateLimit: 12, webUrl: WEB_URL, miniApp: mini.secret ? mini.app : 0, npc: !!o.dbUrl, aiKey: env("ELTAR_AI_KEY").trim(), aiSeal: VK_TOKEN });
  bot.setup.auto = true;
  const tgin = net ? new TgIn({ bot, tg: net.tg, store, me, gid: () => myGroupId() }) : null;
  /** Секрет, с которым Телеграм приходит к нам: из ключа, хранить не нужно. */
  const tgSecret = async () => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`eltar-tg:${typeof o.tg === "string" ? o.tg : "test"}`))), (b) => b.toString(16).padStart(2, "0")).join("");
  /** Имя, описания и аватар бота. Телеграм разрешает менять их редко, поэтому каждый вид ставим один раз. */
  async function face(tg: TgCall): Promise<Response> {
    try {
      if (await store.kvGet("tg_face") === FACE.v) return text("Телеграм: оформление уже стоит");
      const pic = await fetch(FACE.photo, { signal: AbortSignal.timeout(15_000) });
      if (!pic.ok) return text(`Телеграм: нет картинки (${pic.status})`, 500);
      await tg("setMyDescription", { description: FACE.text });
      await tg("setMyShortDescription", { short_description: FACE.about });
      await tg("setMyProfilePhoto", { photo: { type: "static", photo: "attach://pic" } }, { pic: new Uint8Array(await pic.arrayBuffer()) });
      await tg("setMyName", { name: FACE.name });
      await store.kvSet("tg_face", FACE.v);
      return text("Телеграм: оформление поставлено");
    } catch (e) {
      return text(`Телеграм: ошибка - ${(e as Error).message}`, 500);
    }
  }
  async function telegram(req: Request): Promise<Response> {
    if (!tgin || !tgApi) return text("Телеграм не подключён");
    if (req.method === "GET") {
      if (new URL(req.url).searchParams.get("face") === "1") return await face(tgApi);
      if (new URL(req.url).searchParams.get("setup") !== "1") return text("Телеграм: бот работает");
      try {
        const x = await me(), l = (chat: boolean) => COMMANDS.filter((c) => !chat || c.chat).map((c) => ({ command: c.c, description: c.about }));
        await tgApi("setWebhook", { url: `${SELF_URL}/tg`, secret_token: await tgSecret(), allowed_updates: ["message", "callback_query", "my_chat_member"], max_connections: 20 });
        await tgApi("setMyCommands", { commands: l(false), scope: { type: "all_private_chats" } });
        await tgApi("setMyCommands", { commands: l(true), scope: { type: "all_group_chats" } });
        return text(`Телеграм подключён: @${x.login}`);
      } catch (e) {
        return text(`Телеграм: ошибка - ${(e as Error).message}`, 500);
      }
    }
    if (!safeEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", await tgSecret())) return text("forbidden", 403);
    const body = await req.json().catch(() => null);
    if (!body || await moved()) return text("ok");
    const job = tgin.on(body).catch((e) => (console.error("tg", e), store.logError("tg", String((e as Error)?.message ?? e)).catch(() => {})));
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(job); else await job;
    return text("ok");
  }
  const sila = silaApi({ seal: VK_TOKEN, now: Date.now, busy: moved, find: (n) => store.playerByNum(n), give: (u, k) => bot.sila(u, k) });
  const api = webApi({ bot, store, webUrl: WEB_URL, mini, busy: moved });

  function safeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let x = 0;
    for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return x === 0;
  }

  const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

  async function process(body: any): Promise<void> {
    const eventId = String(body.event_id ?? "");
    if (eventId && !(await store.claimEvent(eventId))) return; // ВК прислал повтор
    if (body.type === "message_new") {
      await bot.onMessage(body.object?.message ?? body.object);
    } else if (body.type === "message_event") {
      await bot.onEvent(body.object);
    } else if ((DONUT_EVENTS as readonly string[]).includes(body.type)) {
      await bot.onDonut(body.type, body.object);
    } else if (body.type === "wall_reply_new") {
      const x = body.object ?? {};
      await bot.mir.active("c", Number(x.from_id), Number(x.owner_id ?? x.post_owner_id), Number(x.post_id), String(x.text ?? ""));
      await bot.wall.on(x).catch((e) => {
        console.error("wall", e);
        return store.logError("wall", String((e as Error)?.message ?? e)).catch(() => {});
      });
    } else if (body.type === "poll_vote_new") {
      const x = body.object ?? {};
      await bot.mir.active("p", Number(x.user_id), Number(x.owner_id), Number(x.poll_id));
    }
    if (Math.random() < 0.01) await store.cleanup().catch(() => {});
  }

  /** Настройка сообщества: можно вызывать сколько угодно раз - результат одинаковый. */
  async function setup(force: boolean): Promise<string> {
    const log: string[] = [];
    const gid = await myGroupId();
    await vk.call("groups.setSettings", { group_id: gid, messages: 1, bots_capabilities: 1, bots_start_button: 1, bots_add_to_chat: 1 });
    log.push(`сообщество ${gid}: сообщения, кнопки, «Начать», беседы - включены`);
    try {
      log.push(...(await uploadMedia(vk, store, force)));
    } catch (e) {
      log.push(`картинки: ошибка - ${(e as Error).message}`);
    }
    try {
      log.push(await uploadCover(vk, store, gid, force));
    } catch (e) {
      log.push(`обложка: ошибка - ${(e as Error).message}`);
    }
    try {
      const uvk = await adminVk();
      log.push(...(uvk ? await applyInfo(uvk, gid) : ["описание и статус: нет ключа админа (откройте ?auth=start)"]));
    } catch (e) {
      log.push(`ключ админа: ошибка - ${(e as Error).message}`);
    }
    const secret = await vkSecret();
    const servers = (await vk.call<any>("groups.getCallbackServers", { group_id: gid })).items ?? [];
    let server = servers.find((s: any) => s.url === SELF_URL);
    if (server) {
      await vk.call("groups.editCallbackServer", { group_id: gid, server_id: server.id, url: SELF_URL, title: "eltar", secret_key: secret });
    } else {
      const r = await vk.call<any>("groups.addCallbackServer", { group_id: gid, url: SELF_URL, title: "eltar", secret_key: secret });
      server = { id: r.server_id };
    }
    const events = {
      group_id: gid, server_id: server.id,
      message_new: 1, message_event: 1, message_reply: 0, message_allow: 0, message_deny: 0,
      // награды за живое общение в группе
      ...Object.fromEntries(GROUP_EVENTS.map((e) => [e, 1])),
      // VK Донат: пропуск Эльтара
      ...Object.fromEntries(DONUT_EVENTS.map((e) => [e, 1])),
    };
    try {
      await vk.call("groups.setCallbackSettings", { ...events, api_version: "5.199" });
    } catch (e) {
      // ВК иногда отвергает api_version у уже настроенного сервера - тогда версия остаётся прежней
      if (!/invalid api version/i.test(String((e as Error).message))) throw e;
      log.push("события: версия API сервера оставлена прежней");
      await vk.call("groups.setCallbackSettings", events);
    }
    log.push("события: сообщения, кнопки, VK Донат, комментарии, опросы - включены");
    for (let i = 0; i < 8; i++) {
      const s = ((await vk.call<any>("groups.getCallbackServers", { group_id: gid, server_ids: server.id })).items ?? [])[0];
      if (s?.status === "ok") {
        log.push(`Callback-сервер подтверждён (id ${server.id})`);
        return log.join("\n");
      }
      if (s?.status === "failed") break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    log.push("Callback-сервер добавлен, но ВК ещё не подтвердил его - повторите ?setup=1 через минуту");
    return log.join("\n");
  }

  async function handle(req: Request): Promise<Response> {
    if (!VK_TOKEN) return text("ELTAR_VK_TOKEN не задан в секретах функции", 500);
    const url = new URL(req.url);
    if (url.pathname.endsWith("/tg")) return telegram(req); // события Телеграма
    // в мире Телеграма нет группы ВК, её обложки, постов, сайта и VK ID: только расписания самого бота
    if (net && (req.method !== "GET" || url.pathname.endsWith("/auth") || [...url.searchParams.keys()].some((k) => !["tick", "autobattle", "outbox", "captcha", "remind", "notice", "lesson", "kb"].includes(k)))) return text("в Телеграме этого нет", 404);
    if (url.pathname.endsWith("/api")) return api(req); // игра в браузере
    if (url.pathname.endsWith("/widget")) return widgetConnect(req, widget); // ключ виджета из мини-приложения
    if (url.pathname.endsWith("/sila")) return sila(req); // энергия за костёр и фонарь на сайте
    if (url.pathname.endsWith("/blog")) return blog(req, store, await vkSecret()); // счётчики новостей на сайте
    if (req.method === "GET" && (await moved())) return text("бот переехал на свой сервер"); // расписания Supabase больше ничего не делают
    if (req.method === "GET") {
      // вход админа через VK ID
      if (url.pathname.endsWith("/auth")) {
        try {
          return text(await authFinish(store, VKID_APP, AUTH_REDIRECT, url, isGameAdmin));
        } catch (e) {
          console.error("auth", e);
          return text(`ошибка входа: ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("auth") === "start") {
        const scope = url.searchParams.get("scope") ?? undefined;
        return new Response(null, { status: 302, headers: { location: await authStartUrl(store, VKID_APP, AUTH_REDIRECT, scope) } });
      }
      if (url.searchParams.get("auth") === "check") {
        // диагностика: какие методы VK API доступны ключу админа
        const uvk = await adminVk().catch((e) => e as Error);
        if (!uvk) return text("ключа админа нет: откройте ?auth=start");
        if (uvk instanceof Error) return text(`ключ не продлился: ${uvk.message}`, 500);
        const gid = await myGroupId();
        const tests: [string, Record<string, unknown>][] = [
          ["users.get", {}],
          ["account.getProfileInfo", {}],
          ["groups.get", { filter: "admin" }],
          ["groups.getById", { group_id: gid }],
          ["wall.get", { owner_id: -gid, count: 1 }],
          ["photos.getWallUploadServer", { group_id: gid }],
          ["groups.getSettings", { group_id: gid }],
        ];
        const out: string[] = [];
        for (const [m, p] of tests) {
          try {
            const r = await uvk.call<any>(m, p);
            out.push(`✅ ${m}: ${JSON.stringify(r).slice(0, 80)}`);
          } catch (e) {
            out.push(`❌ ${m}: ${(e as Error).message}`);
          }
        }
        return text(out.join("\n"));
      }
      if (url.searchParams.get("autobattle") === "1") {
        await bot.tuned();
        // непрерывный автофарм: pg_cron каждую минуту обрабатывает активные сессии
        try {
          return text(await bot.autoBattleSweep());
        } catch (e) {
          console.error("autobattle", e);
          return text(`автофарм: ошибка - ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("check") === "wall") {
        // может ли ключ сообщества писать на стену: пост без текста ВК не примет, нам нужен только код ошибки
        const vk = new VkClient(VK_TOKEN), gid = await myGroupId();
        const out: string[] = [];
        for (const [m, p] of [["groups.getTokenPermissions", {}], ["wall.post", { owner_id: -gid, from_group: 1 }], ["photos.getWallUploadServer", { group_id: gid }]] as [string, Record<string, unknown>][]) {
          out.push(`${m}: ${await vk.call<any>(m, p).then((r) => (m === "groups.getTokenPermissions" ? JSON.stringify(r).slice(0, 600) : "ок"), (e) => `ошибка ${(e as Error).message}`)}`);
        }
        return text(out.join("\n"));
      }
      if (url.searchParams.get("check") === "batch") {
      // проверка пачек на настоящем ВК: два чтения и одна заведомая ошибка в одном execute
      const b = new BatchVk(new VkClient(VK_TOKEN));
      const r = await Promise.allSettled([
        b.call("groups.getById", {}), b.call("messages.edit", { peer_id: 1, conversation_message_id: 1, message: "x" }), b.call<unknown[]>("users.get", { user_ids: "1" }),
      ]);
      return text(r.map((x) => (x.status === "fulfilled" ? `ок ${JSON.stringify(x.value).length} знаков` : `ошибка: ${(x.reason as Error).message}`)).join("\n"));
    }
    if (url.searchParams.get("outbox") === "1") {
        // очередь рассылок: pg_cron каждую минуту, пока она не пуста
        try {
          const r = await bot.outboxSweep();
          return text(`рассылка: частей ${r.parts}, дошло ${r.sent}`);
        } catch (e) {
          console.error("outbox", e);
          return text(`рассылка: ошибка - ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("tick") === "1") {
        await bot.tuned();
        // расписание (pg_cron раз в 10 минут): мировой босс, сезон, напоминания
        try {
          const st = net ? "" : await sendStory(new VkClient(VK_TOKEN), store, await myGroupId(), Date.now()).catch((e) => (console.error("story", e), "история: ошибка"));
          // стена группы: праздники и обычные посты, оба сами
          const own = () => bot.ownerIdFn(), tell = async (t: string) => void await bot.notice(await own(), t), wall = (f: typeof festPost | typeof autoPost) => net ? "" : f(new VkClient(VK_TOKEN), store, myGroupId, Date.now(), own, tell).catch((e) => (console.error("wall", e), "стена: ошибка"));
          const fp = [await wall(festPost), await wall(autoPost)].filter(Boolean).join("\n");
          return text([st, fp, await bot.tick()].filter(Boolean).join("\n"));
        } catch (e) {
          console.error("tick", e);
          return text(`расписание: ошибка - ${(e as Error).message}`, 500);
        }
      }
      // обновить клавиатуру игрокам из eltar.kv «kb_reset» (id через запятую; ставится только из базы), список очищается
      if (url.searchParams.get("kb") === "1") {
        try {
          const ids = ((await store.kvGet("kb_reset")) ?? "").split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0).slice(0, 20);
          if (!ids.length) return text("клавиатура: список пуст");
          await store.kvSet("kb_reset", "");
          const out: string[] = [];
          for (const id of ids) out.push(await bot.resetKeyboard(id).catch((e) => `${id}: ошибка - ${(e as Error).message}`));
          return text(`клавиатура: ${out.join("; ")}`);
        } catch (e) {
          console.error("kb", e);
          return text(`ошибка: ${(e as Error).message}`, 500);
        }
      }
      // служебные сообщения игрокам из eltar.kv «notice_queue»: JSON [{"id": vk_id, "text": "..."}], ставится только из базы
      if (url.searchParams.get("notice") === "1") {
        try {
          const raw = (await store.kvGet("notice_queue")) ?? "";
          if (!raw.trim()) return text("сообщения: очередь пуста");
          const list = (JSON.parse(raw) as { id: number; text: string; sure?: boolean }[]).filter((x) => Number(x?.id) > 0 && typeof x.text === "string");
          const out: string[] = [];
          // игрок уходит из очереди только после отправки: оборвётся вызов - следующий продолжит с того же места
          for (let i = 0; i < Math.min(20, list.length); i++) {
            out.push(await bot.notice(Number(list[i].id), list[i].text, list[i].sure === true).catch((e) => `${list[i].id}: ошибка - ${(e as Error).message}`));
            await store.kvSet("notice_queue", i + 1 < list.length ? JSON.stringify(list.slice(i + 1)) : "");
          }
          return text(`сообщения: ${out.join("; ") || "нет подходящих"}`);
        } catch (e) {
          console.error("notice", e);
          return text(`ошибка: ${(e as Error).message}`, 500);
        }
      }
      // показательная настройка беседы: eltar.kv «cmd_queue», JSON [{"peer": беседа, "cmd": "антимат вкл"}], ставится только из базы
      if (url.searchParams.get("lesson") === "1") {
        try {
          let list = JSON.parse((await store.kvGet("cmd_queue")) || "[]") as { peer: number; cmd: string }[];
          const out: string[] = [], till = Date.now() + 90_000;
          while (list.length && Date.now() < till) {
            const [x, ...rest] = list;
            await store.kvSet("cmd_queue", rest.length ? JSON.stringify(rest) : ""); // сначала убираем: оборвётся вызов, второй раз не напишем
            list = rest;
            out.push(`${x.cmd.slice(0, 30)}: ${await bot.lesson(Number(x.peer), x.cmd).catch((e) => `ошибка ${(e as Error).message}`)}`);
            if (list.length) await new Promise((r) => setTimeout(r, 2500));
          }
          return text(`${out.join("\n") || "пусто"}\nосталось: ${list.length}`);
        } catch (e) {
          console.error("lesson", e);
          return text(`ошибка: ${(e as Error).message}`, 500);
        }
      }
      // отложенные записи на стену из eltar.kv «post_queue»: JSON [{"n": номер, "at": unix-время, "text": "..."}], кладёт loadPosts
      if (url.searchParams.get("posts") === "1") {
        try {
          return text(await queuePosts(new VkClient(VK_TOKEN), store, await myGroupId(), Date.now(), 10, fetch, await bot.ownerIdFn()));
        } catch (e) {
          console.error("posts", e);
          return text(`посты: ошибка - ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("captcha") === "1") {
        // капча бесед (pg_cron каждую минуту, только если есть просроченные проверки)
        try {
          return text(`капча: исключено ${await bot.captchaSweep()}`);
        } catch (e) {
          console.error("captcha", e);
          return text(`капча: ошибка - ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("remind") === "1") {
        // напоминания (pg_cron каждую минуту, только если есть наступившие)
        try {
          return text(`напоминания: отправлено ${await bot.remindSweep()}`);
        } catch (e) {
          console.error("remind", e);
          return text(`напоминания: ошибка - ${(e as Error).message}`, 500);
        }
      }
      if (url.searchParams.get("cover") === "live") {
        try {
          const w = await refreshWidget(widget).catch((e) => `виджет: ошибка - ${(e as Error).message}`);
          return text(`${w}\n${await refreshLiveCover(vk, store, await myGroupId(), url.searchParams.get("force") === "1")}`);
        } catch (e) {
          console.error("cover", e);
          return text(`живая обложка: ошибка - ${(e as Error).message}`, 500);
        }
      }
      // только недостающие картинки: настройки сообщества не трогаем
      if (url.searchParams.get("media") === "1") return text((await uploadMedia(vk, store)).join("\n"));
      if (url.searchParams.get("setup") === "1") {
        try {
          return text(await setup(url.searchParams.get("media") === "force"));
        } catch (e) {
          console.error("setup", e);
          return text(`ошибка настройки: ${(e as Error).message}`, 500);
        }
      }
      return text("Хроники Эльтара: бот работает");
    }
    if (req.method !== "POST") return text("method not allowed", 405);
    if (url.searchParams.get("posts") === "channel") return text(await channelPost(new VkClient(VK_TOKEN), store, await myGroupId(), req.headers.get("x-key") ?? "", await req.text()));
    // проверить оценку возраста страниц: только числа, без имён; пускает одноразовый ключ
    if (url.searchParams.get("pages")) {
      if (!(await keyOk(store, req.headers.get("x-key") ?? ""))) return text("нет доступа");
      await store.kvSet("post_key", "");
      const out: string[] = [];
      for (const id of url.searchParams.get("pages")!.split(",").map(Number).slice(0, 12)) out.push(`${id}: дней ${await bot.chat.newpage?.days(id).catch((e) => (e as Error).message)}`);
      return text(out.join("\n"));
    }
    if (url.searchParams.get("posts") === "load") return text(await loadPosts(store, req.headers.get("x-key") ?? "", await req.text()));

    let body: any;
    try {
      body = await req.json();
    } catch {
      return text("bad json", 400);
    }
    if (body?.type === "eltar_move") {
      // переезд на свой сервер: забрать данные может только тот, у кого есть ключ сообщества
      if (typeof body.key !== "string" || !safeEqual(body.key, await moveKey(VK_TOKEN))) return text("forbidden", 403);
      if (body.op === "freeze" || body.op === "unfreeze") {
        await store.kvSet(MOVED, body.op === "freeze" ? "1" : "");
        movedAt = 0;
        return text("ok");
      }
      return Response.json(await exportTable(sql, String(body.table ?? ""), Number(body.offset) || 0));
    }
    if (typeof body?.secret !== "string" || !safeEqual(body.secret, await vkSecret())) return text("forbidden", 403);
    const gid = await myGroupId().catch(() => 0);
    if (gid && Number(body.group_id) !== gid) return text("wrong group", 403);

    if (body.type === "confirmation") {
      if (!confirmation) {
        const r = await vk.call<{ code: string }>("groups.getCallbackConfirmationCode", { group_id: body.group_id });
        confirmation = r.code;
      }
      return text(confirmation);
    }

    const began = Date.now(), cold = !served;
    served = true;
    const job = process(body).catch((e) => console.error("handler", e)).then(() => {
      const ms = Date.now() - began;
      if (ms > SLOW) console.warn(`slow ${ms}ms ${slowName(body)}${cold ? " cold" : ""}`);
    });
    // Отвечаем ВК сразу, обработка идёт в фоне (иначе ВК может прислать событие повторно).
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(job);
    else await job;
    return text("ok");
  }

  return { handle, process, bot, store, vk, groupId: myGroupId, close: () => sql.end({ timeout: 5 }) };
}
