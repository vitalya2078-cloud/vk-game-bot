// Bots Long Poll: сервер сам забирает события у ВК. Не нужны ни домен, ни сертификат, ни открытые порты.

import type { VkApi } from "../supabase/functions/eltar/vk.ts";

export interface LpDeps {
  vk: VkApi; groupId: number;
  // deno-lint-ignore no-explicit-any
  onEvent: (e: any) => Promise<void>;
  load: () => Promise<string>; save: (ts: string) => Promise<unknown>;
  /** сколько событий обрабатывать одновременно */
  max: number;
  signal: AbortSignal;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** События одного человека идут по очереди, разных людей - одновременно. */
export class Lanes {
  private last = new Map<string, Promise<void>>();
  active = 0;
  private waiters: (() => void)[] = [];
  constructor(private max: number) {}
  async add(key: string, fn: () => Promise<void>): Promise<void> {
    while (this.active >= this.max) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    const job = (this.last.get(key) ?? Promise.resolve()).then(fn).catch((e) => console.error("event", e)).finally(() => {
      this.active--;
      if (this.last.get(key) === job) this.last.delete(key);
      this.waiters.shift()?.();
    });
    this.last.set(key, job);
  }
  async idle(): Promise<void> {
    while (this.active) await wait(50);
  }
}

// deno-lint-ignore no-explicit-any
export const laneOf = (e: any): string => String(e.object?.message?.from_id ?? e.object?.user_id ?? e.type);

export async function longPoll(d: LpDeps): Promise<void> {
  const lanes = new Lanes(d.max);
  let s: { server: string; key: string; ts: string } | null = null;
  let ts = await d.load().catch(() => ""), saved = 0;
  while (!d.signal.aborted) {
    try {
      if (!s) {
        s = await d.vk.call<{ server: string; key: string; ts: string }>("groups.getLongPollServer", { group_id: d.groupId });
        ts ||= String(s.ts); // после перезапуска продолжаем с сохранённого места
      }
      const r = await fetch(`${s.server}?act=a_check&key=${encodeURIComponent(s.key)}&ts=${ts}&wait=25`, { signal: AbortSignal.any([AbortSignal.timeout(40_000), d.signal]) });
      if (!r.ok) throw new Error(`Long Poll HTTP ${r.status}`);
      const x = await r.json();
      if (x.failed) {
        // 1 - история ушла вперёд, 2 - ключ устарел, 3 - нужно всё заново
        if (x.failed === 1) ts = String(x.ts);
        else {
          if (x.failed === 3) ts = "";
          s = null;
        }
        continue;
      }
      for (const e of x.updates ?? []) await lanes.add(laneOf(e), () => d.onEvent(e));
      ts = String(x.ts);
      if (Date.now() - saved > 3000) {
        saved = Date.now();
        await d.save(ts).catch((e) => console.error("ts", e));
      }
    } catch (e) {
      if (d.signal.aborted) break;
      console.error("longpoll", (e as Error).message);
      s = null;
      await wait(2000);
    }
  }
  await lanes.idle();
  await d.save(ts).catch(() => {});
}
