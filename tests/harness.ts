// Тестовый стенд: настоящая схема в PGlite (Postgres в WebAssembly) + поддельный VK API.

import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { Bot } from "../supabase/functions/game/bot.ts";
import { Store } from "../supabase/functions/game/store.ts";
import type { VkApi } from "../supabase/functions/game/vk.ts";

export class FakeVk implements VkApi {
  calls: { method: string; params: Record<string, any> }[] = [];
  failTemplate = false;

  call<T = any>(method: string, params: Record<string, unknown>): Promise<T> {
    this.calls.push({ method, params: params as Record<string, any> });
    if (method === "users.get") return Promise.resolve([{ first_name: `Игрок${params.user_ids}` }] as T);
    if (method === "messages.send" && params.template && this.failTemplate) {
      return Promise.reject(new Error("VK 911: Keyboard format is invalid"));
    }
    return Promise.resolve(1 as T);
  }

  last(method = "messages.send") {
    const c = [...this.calls].reverse().find((x) => x.method === method);
    if (!c) throw new Error(`no ${method} call`);
    return c.params;
  }

  sent(): string[] {
    return this.calls.filter((c) => c.method === "messages.send" || c.method === "messages.edit").map((c) => String(c.params.message));
  }

  reset() {
    this.calls = [];
  }
}

export async function makeDb() {
  const db = new PGlite();
  const sql = await Deno.readTextFile(new URL("../supabase/migrations/20261218000000_init.sql", import.meta.url));
  await db.exec(sql);
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const params = keys.map((k) => {
      const v = args[k];
      return v !== null && typeof v === "object" ? JSON.stringify(v) : v;
    });
    const list = keys.map((k, i) => {
      const v = args[k];
      return `${k} => $${i + 1}${v !== null && typeof v === "object" ? "::jsonb" : ""}`;
    }).join(", ");
    const r = await db.query<{ r: unknown }>(`select ${fn}(${list}) as r`, params);
    return r.rows[0]?.r ?? null;
  };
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

export async function makeBot(opts: { seed?: number; admins?: number[] } = {}) {
  const { db, store } = await makeDb();
  const vk = new FakeVk();
  let clock = Date.UTC(2026, 11, 18, 12, 0, 0);
  const bot = new Bot({ store, vk, rng: seeded(opts.seed ?? 42), now: () => clock, adminIds: opts.admins ?? [] });
  return {
    db, store, vk, bot,
    advance(ms: number) { clock += ms; },
    now: () => clock,
    msg: (from: number, text: string, extra: Record<string, unknown> = {}) =>
      bot.onMessage({ from_id: from, peer_id: (extra.peer_id as number) ?? from, text, ...extra }),
    press: (user: number, payload: Record<string, unknown>, peer = user, cmid = 10) =>
      bot.onEvent({ user_id: user, peer_id: peer, event_id: `e${Math.random()}`, payload: payload as any, conversation_message_id: cmid }),
  };
}

export function kbPayloads(params: Record<string, any>): Record<string, any>[] {
  const kb = params.keyboard;
  if (!kb) return [];
  return kb.buttons.flat().map((b: any) => (b.action.payload ? JSON.parse(b.action.payload) : {}));
}
