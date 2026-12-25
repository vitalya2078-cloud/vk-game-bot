// Связки между играми и беседой: искры за победы, привязанность за общие дела, вкладки недели. Без тяжёлых зависимостей.

import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, type Keyboard } from "./vk.ts";

/** искры за победы; cap - предел в день на человека */
export const WIN = { game: 5, dig: 10, raid: 3, solo: 2, lost: 1, thanks: 3, cap: 60 };
/** привязанность за общие дела; cap - предел в день на пару */
export const NEAR = { rp: 2, thanks: 3, care: 10, wed: 100, cap: 30, wedCap: 130 };

export const winSparks = (st: Store, peer: number, u: number, n: number, now: number): Promise<number> =>
  st.sparkWin(peer, u, n, mskDay(now), WIN.cap).catch((e) => (console.error("spark win", e), 0));
export const closer = (st: Store, peer: number, a: number, b: number, xp: number, now: number, cap = NEAR.cap): Promise<number> =>
  st.bondAct(peer, a, b, xp, mskDay(now), cap).catch((e) => (console.error("bond act", e), 0));

/** Вкладки недели: газета, летопись, итоги и звания ведут друг к другу. */
export function weekTabs(at: "np" | "saga" | "wk" | "ttl", cur = true, more: Button[][] = []): Keyboard {
  const t = (id: string, label: string, p: Record<string, unknown>) => btn.cb(label, p as { a: string }, id === at ? "primary" : "secondary");
  return inline([
    [t("np", "📰 Газета", cur ? { a: "npG" } : { a: "npG", n: 1 }), t("saga", "📜 Летопись", { a: "cgm", k: cur ? "saga" : "sagaP" })],
    [t("wk", "📅 Итоги", { a: "cgm", k: cur ? "wkN" : "wkP" }), t("ttl", "🏅 Звания", { a: "cgm", k: cur ? "ttl" : "ttlP" })],
    ...more,
  ]);
}
