// Общая прослойка к нейросети: один вход для всего бота. Адрес и модель - в eltar.kv «ai_cfg», ключ - только в секрете ELTAR_AI_KEY.
// Нет ключа, сервис молчит или кончился дневной запас - ask вернёт null, и бот отвечает как раньше.
// Сюда нельзя отдавать переписку игроков, их id и что-либо из базы: сервис чужой.
import type { Store } from "./store.ts";

export interface AiCfg { url: string; model: string; day: number; on: boolean }
export const AI_CFG: AiCfg = { url: "https://gpt-api.ru/v1", model: "claude-sonnet-5-5", day: 200, on: true };
const CFG = "ai_cfg", DAY = "ai_day", WAIT = 25_000;

export class Ai {
  /** чем кончился последний вопрос: для «нейросеть» в пульте. Ключа здесь не бывает. */
  why = "";
  constructor(private d: { store: Store; now(): number; key: string; fetch?: typeof fetch }) {}
  get ready(): boolean { return !!this.d.key; }
  async cfg(): Promise<AiCfg> {
    const s = await this.d.store.kvGet(CFG);
    try { return { ...AI_CFG, ...(s ? JSON.parse(s) : {}) }; } catch { return AI_CFG; }
  }
  async save(x: Partial<AiCfg>): Promise<AiCfg> {
    const c = { ...(await this.cfg()), ...x };
    await this.d.store.kvSet(CFG, JSON.stringify(c));
    return c;
  }
  private today(): string { return new Date(this.d.now() + 3 * 3600_000).toISOString().slice(0, 10); }
  async used(): Promise<number> {
    const [d, n] = ((await this.d.store.kvGet(DAY)) ?? "").split("|");
    return d === this.today() ? Number(n) || 0 : 0;
  }
  private call(c: AiCfg, path: string, body?: unknown): Promise<Response> {
    if (!/^https:\/\//.test(c.url)) throw new Error("адрес должен начинаться с https");
    return (this.d.fetch ?? fetch)(c.url.replace(/\/+$/, "") + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(WAIT),
      headers: { authorization: `Bearer ${this.d.key}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  async models(): Promise<string[]> {
    const r = await this.call(await this.cfg(), "/models");
    if (!r.ok) { await r.body?.cancel(); throw new Error(`ответ ${r.status}`); }
    return ((await r.json()).data ?? []).map((x: { id: string }) => String(x.id));
  }
  /** Один вопрос - один ответ. null: нейросети сейчас нет, обойдёмся своими силами. */
  async ask(system: string, text: string, max = 500): Promise<string | null> {
    if (!this.ready) { this.why = "нет ключа"; return null; }
    const c = await this.cfg();
    if (!c.on) { this.why = "выключена"; return null; }
    const n = await this.used();
    if (n >= c.day) { this.why = "дневной запас кончился"; return null; }
    await this.d.store.kvSet(DAY, `${this.today()}|${n + 1}`); // считаем до вопроса: сбой тоже может стоить денег
    try {
      const r = await this.call(c, "/chat/completions", { model: c.model, max_tokens: max, messages: [{ role: "system", content: system }, { role: "user", content: text.slice(0, 1000) }] });
      if (!r.ok) { await r.body?.cancel(); this.why = `сервис ответил ${r.status}`; return null; }
      const s = (await r.json())?.choices?.[0]?.message?.content;
      if (typeof s !== "string" || !s.trim()) { this.why = "пустой ответ"; return null; }
      this.why = "отвечает";
      return s.trim();
    } catch (e) {
      this.why = (e as Error).name === "TimeoutError" ? "не ответила за 25 секунд" : "нет связи";
      return null;
    }
  }
}

/** Первый JSON-объект в ответе: модель любит обернуть его в слова или ```json. */
export function jsonOf(s: string | null): Record<string, unknown> | null {
  const m = s?.match(/\{[\s\S]*\}/);
  try { const x = m && JSON.parse(m[0]); return x && typeof x === "object" ? x : null; } catch { return null; }
}
