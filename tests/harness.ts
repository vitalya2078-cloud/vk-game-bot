// Тестовый стенд: настоящая схема в PGlite (Postgres в WebAssembly) + поддельный VK API.

import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { Bot } from "../supabase/functions/eltar/bot.ts";
import { sqlRpc, Store, type World } from "../supabase/functions/eltar/store.ts";
import type { VkApi } from "../supabase/functions/eltar/vk.ts";

/** Ссылки из format_data - обратно в «[id5|Имя]»: так их проще сверять. Как текст ушёл в ВК - в поле shown. */
export function linked(text: string, f: any): string {
  for (const x of [...(f.items ?? [])].filter((x: any) => x.type === "url").sort((a: any, b: any) => b.offset - a.offset)) {
    text = `${text.slice(0, x.offset)}[${x.url.replace(/^https:\/\/vk\.ru\/(?=(?:id|club|public)\d+$)/, "")}|${text.slice(x.offset, x.offset + x.length)}]${text.slice(x.offset + x.length)}`;
  }
  return text;
}

export class FakeVk implements VkApi {
  /** как настоящий клиент: нажатие в личке - один execute */
  pack = true;
  /** сколько обращений к ВК было на самом деле */
  requests = 0;
  calls: { method: string; params: Record<string, any> }[] = [];
  failTemplate = false;
  /** ВК не принимает «пустой» текст над каруселью */
  rejectBlank = false;
  /** пользователи, запретившие сообщения от сообщества (ошибка 901) */
  blocked = new Set<number>();
  /** администраторы бесед (для messages.getConversationMembers) */
  chatAdmins: number[] = [];
  /** создатель беседы, он тоже админ */
  chatOwner = 0;
  /** чужие сообщества по короткому имени */
  groups: Record<string, number> = {};
  botIsAdmin = true;
  groupId = 777;
  /** доны сообщества (groups.getMembers filter=donut) */
  donuts: number[] = [];
  /** названия бесед (messages.getConversationsById) */
  titles = new Map<number, string>();
  /** номер последнего сообщения в диалоге */
  lastCmid = new Map<number, number>();
  /** обычные участники беседы (messages.getConversationMembers) */
  members: { id: number; online?: boolean; deact?: boolean; join?: number; first?: string; last?: string }[] = [];

  /** кто написал сообщение с этим номером в беседе */
  wrote = new Map<number, number>();

  call<T = any>(method: string, params: Record<string, unknown>): Promise<T> {
    this.requests++;
    if (params.format_data) params = { ...params, message: linked(String(params.message ?? ""), params.format_data), shown: params.message };
    if (method === "execute") return this.run(String(params.code)) as Promise<T>;
    // одно сообщение многим записываем как отдельное каждому: так его проще проверять
    const to = method === "messages.send" && params.peer_ids ? String(params.peer_ids).split(",").map(Number) : [];
    if (to.length) for (const peer_id of to) this.calls.push({ method, params: { ...params, peer_id } as Record<string, any> });
    else this.calls.push({ method, params: { ...params, ...(params.peer_ids && !String(params.peer_ids).includes(",") ? { peer_id: Number(params.peer_ids) } : {}) } as Record<string, any> });
    if (method === "users.get") {
      return Promise.resolve(String(params.user_ids).split(",").map((id) => ({ id: Number(id), first_name: `Игрок${id}` })) as T);
    }
    if (method === "groups.getById" && params.group_id) {
      const id = Number(params.group_id) || this.groups[String(params.group_id)];
      return Promise.resolve({ groups: id ? [{ id, name: `Группа [club${id}|${id}] https://x.y` }] : [] } as T);
    }
    if (method === "groups.getMembers" && params.filter === "donut") {
      return Promise.resolve({ count: this.donuts.length, items: this.donuts } as T);
    }
    if (method === "messages.getConversationsById") {
      const ids = String(params.peer_ids).split(",").map(Number);
      return Promise.resolve({
        items: ids.filter((id) => this.titles.has(id) || this.lastCmid.has(id)).map((id) => ({
          peer: { id }, last_conversation_message_id: this.lastCmid.get(id), chat_settings: { title: this.titles.get(id) },
        })),
      } as T);
    }
    if (method === "messages.getByConversationMessageId") {
      return Promise.resolve({ items: String(params.conversation_message_ids).split(",").map(Number).filter((i) => this.wrote.has(i)).map((i) => ({ conversation_message_id: i, from_id: this.wrote.get(i) })) } as T);
    }
    if (method === "messages.getConversationMembers") {
      if (!this.botIsAdmin) return Promise.reject(new Error("VK 917: You don't have access to this chat"));
      return Promise.resolve({
        items: [
          ...this.chatAdmins.map((id) => ({ member_id: id, is_admin: true, ...(id === this.chatOwner ? { is_owner: true } : {}) })), { member_id: -this.groupId, is_admin: true },
          ...this.members.map((x) => ({ member_id: x.id, join_date: x.join ?? 1_600_000_000 })),
        ],
        profiles: [...this.chatAdmins.map((id) => ({ id })), ...this.members].map((x: any) => ({
          id: x.id, first_name: x.first ?? `Игрок${x.id}`, last_name: x.last ?? "", online: x.online ? 1 : 0, ...(x.deact ? { deactivated: "deleted" } : {}),
        })),
      } as T);
    }
    if (method === "messages.getInviteLink") return Promise.resolve({ link: "https://vk.me/join/TESTLINK" } as T);
    if (method === "messages.send" && this.blocked.has(Number(params.peer_id))) {
      return Promise.reject(new Error("VK 901: Can't send messages for users without permission"));
    }
    if (method === "messages.send" && this.rejectBlank && params.message === "\u3164") {
      return Promise.reject(new Error("VK 914: Message is empty"));
    }
    if (method === "messages.send" && params.template && this.failTemplate) {
      return Promise.reject(new Error("VK 911: Keyboard format is invalid"));
    }
    if (method === "messages.send" && params.peer_ids) {
      // как в ВК: для peer_ids ответ - список с номером сообщения в беседе
      return Promise.resolve(String(params.peer_ids).split(",").map((id) => this.blocked.has(Number(id))
        ? { peer_id: Number(id), message_id: 0, error: { code: 901, description: "no permission" } }
        : { peer_id: Number(id), message_id: 1, conversation_message_id: ++this.cmid }) as T);
    }
    return Promise.resolve(1 as T);
  }

  /** execute: выполняем программу по шагам, каждый вызов внутри пишем в calls */
  private async run(code: string): Promise<unknown> {
    const errors: { method: string; error_code: number; error_msg: string }[] = [];
    // как в ВК: в условии только сравнение, а поле у пустого значения - пустое
    for (const [, c] of code.matchAll(/if\(([^()"]*)\)\{/g)) if (/&&|\|\||!(?!=)/.test(c) || !/[<>]|==/.test(c)) throw new Error("VK 13: Boolean value needed in a condition");
    const body = code.replace(/c\.items\[0\]\./g, "c?.items?.[0]?.").replace(/r\[0\]\./g, "r?.[0]?.").replace(/API\.(\w+)\.(\w+)\(/g, 'await API("$1.$2",');
    const api = async (m: string, p: Record<string, unknown>) => {
      this.requests--;
      // внутри программы всё - строки; возвращаем к виду обычного вызова
      const q = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, /^(event_data|keyboard|template|format_data)$/.test(k) ? JSON.parse(String(v)) : /^(peer_id|user_id|cmid|conversation_message_id|random_id)$/.test(k) ? Number(v) : v]));
      try {
        return await this.call(m, q);
      } catch (e) {
        const x = String((e as Error).message).match(/VK (-?\d+): (.*)/);
        errors.push({ method: m, error_code: Number(x?.[1] ?? 1), error_msg: x?.[2] ?? "" });
        return false;
      }
    };
    const response = await new Function("API", `return (async()=>{${body}})()`)(api);
    return { response, errors };
  }

  /** номер последнего сообщения, отправленного карточкой */
  cmid = 1000;

  last(method = "messages.send") {
    const c = [...this.calls].reverse().find((x) => x.method === method);
    if (!c) throw new Error(`no ${method} call`);
    return c.params;
  }

  sent(): string[] {
    return this.calls.filter((c) => c.method === "messages.send" || c.method === "messages.edit").map((c) => String(c.params.message));
  }

  /** отправленные сообщения целиком: кому, текст, кнопки */
  out(): any[] {
    return this.calls.filter((c) => c.method === "messages.send").map((c) => c.params);
  }
  /** текст последнего сообщения; если в беседе только пометка «ответил в личку» - сам ответ */
  answer(): string {
    const m = this.out().map((p) => String(p.message));
    return (m.at(-1) === "🔒 Ответил вам в личку." ? m.at(-2) : m.at(-1)) ?? "";
  }

  reset() {
    this.calls = [];
  }
}

/** База со всеми миграциями. Накатываем их один раз на процесс, дальше каждый тест получает свою копию. */
let image: Promise<File | Blob> | null = null;
async function migrated(): Promise<File | Blob> {
  const db = new PGlite();
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const f of [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(await Deno.readTextFile(new URL(f, dir)));
  }
  const x = await db.dumpDataDir("none");
  await db.close();
  return x;
}

export async function makeDb(world: World = "eltar") {
  const db = new PGlite({ loadDataDir: await (image ??= migrated()) });
  const rpc = sqlRpc(async (q) => (await db.query<{ r: unknown }>(q)).rows, world);
  return { db, store: new Store(rpc) };
}

/** Детерминированный генератор случайных чисел (mulberry32). */
export function seeded(seed = 42): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function makeBot(opts: { tg?: (store: Store, vk: VkApi) => VkApi; seed?: number; admins?: number[]; userVk?: () => Promise<VkApi | null>; rateLimit?: number; start?: number; owner?: number; aiKey?: string; webFetch?: typeof fetch; aiFetch?: typeof fetch; npc?: boolean; grow?: boolean; named?: boolean } = {}) {
  const { db, store } = await makeDb(opts.tg ? "eltar_tg" : "eltar");
  const vk = new FakeVk();
  let clock = opts.start ?? Date.UTC(2026, 11, 18, 12, 0, 0);
  const uploads: number[] = [];
  const net = opts.tg?.(store, vk);
  const bot = new Bot({
    store, vk: net ?? vk, rng: seeded(opts.seed ?? 42), now: () => clock, adminIds: opts.admins ?? [], ownerId: opts.owner,
    groupId: () => Promise.resolve(vk.groupId), userVk: opts.userVk, rateLimit: opts.rateLimit, npc: opts.npc, aiKey: opts.aiKey, webFetch: opts.webFetch, aiSeal: "соль", aiFetch: opts.aiFetch,
    upload: (peer, jpg) => { const own = net?.photo?.(peer, jpg); if (own) return Promise.resolve(own); uploads.push(peer); return Promise.resolve(`photo-777_${uploads.length}`); },
  });
  // герою в тестах ставят уровень прямо в базе: вести о новых разделах и замки нужны только тем, кто их проверяет
  if (!opts.named) bot.strict = false; // отклик на команды без «Эль»: новое правило проверяет call.test.ts
  bot.chatlife.pause = 0; // прежние сообщения игр в тестах исчезают сразу
  bot.sticks.chance = 0; // стикеры к месту случайны: включает их только свой тест
  bot.chat.chest!.tell = false; // весть о находках в сундуке: включает только её тест (bigupdate)
  bot.chat.chest!.road = undefined; // дорога беседы пополняет казну и шлёт вести о стоянках: включает только её тест (chatroad)
  bot.topLink = false; // ссылка в «топе бесед» по умолчанию пишет беседам из расписания: проверяет её свой тест (chatroad)
  bot.chat.secret!.tell = false; // тайное слово дня: слово может случайно встретиться в фразах других тестов
  bot.chat.greet!.on = false; // привет дня с искрами (greet.ts): «привет» в других тестах - обычная реплика, включает только five.test
  if (!opts.grow) Object.assign(bot, { grown: () => Promise.resolve(), shut: () => null });
  return {
    db, store, vk, bot, uploads,
    advance(ms: number) { clock += ms; },
    now: () => clock,
    msg: (from: number, text: string, extra: Record<string, unknown> = {}) =>
      bot.onMessage({ from_id: from, peer_id: (extra.peer_id as number) ?? from, text, ...extra }),
    press: (user: number, payload: Record<string, unknown>, peer = user, cmid = 10) =>
      bot.onEvent({ user_id: user, peer_id: peer, event_id: `e${Math.random()}`, payload: payload as any, conversation_message_id: cmid }),
  };
}

// картинки и шрифты бота в тестах всегда с диска, а не из хранилища
const web = globalThis.fetch;
globalThis.fetch = ((i: string | URL | Request, o?: RequestInit) => {
  const m = String(i instanceof Request ? i.url : i).match(/\/eltar-media\/([^?]+)/);
  return m ? Deno.readFile(new URL(`../assets/${m[1]}`, import.meta.url)).then((b) => new Response(b)) : web(i, o);
}) as typeof fetch;

/** Подменяет загрузку картинок из хранилища на локальные файлы (шрифты, картинки классов). */
export function localAssets(): () => void {
  const orig = globalThis.fetch;
  const root = new URL("../assets/", import.meta.url);
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const m = url.match(/\/(?:assets|eltar-media)\/([^?]+)/);
    if (!m) return Promise.reject(new Error(`нет сети в тестах: ${url}`));
    return Deno.readFile(new URL(m[1], root)).then((b) => new Response(b));
  }) as typeof fetch;
  return () => { globalThis.fetch = orig; };
}

export function kbPayloads(params: Record<string, any>): Record<string, any>[] {
  const kb = typeof params.keyboard === "string" ? JSON.parse(params.keyboard) : params.keyboard;
  if (!kb) return [];
  return kb.buttons.flat().map((b: any) => (b.action.payload ? JSON.parse(b.action.payload) : {}));
}

/** Всё, что игрок может нажать: кнопки под последним экраном и нижние. */
export function offers(t: { vk: FakeVk }): Record<string, any>[] {
  const said = t.vk.calls.filter((c) => c.method === "messages.send" || c.method === "messages.edit").map((c) => c.params);
  return [...kbPayloads(said.at(-1) ?? {}), ...kbPayloads(said.filter((x) => x.keyboard && x.keyboard.inline === false).at(-1) ?? {})];
}

/** Подпись параметров запуска мини-приложения, как её ставит ВК. Строка уже отсортирована по именам. */
export async function signLaunch(sorted: string, secret: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(sorted)));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
