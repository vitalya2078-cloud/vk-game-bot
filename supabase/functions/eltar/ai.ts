// Общая прослойка к нейросети: один вход для всего бота. Адрес, модели и ключ (зашифрован) - в eltar.kv «ai_cfg»;
// ключа там нет - берём секрет ELTAR_AI_KEY. Меняет их владелец из лички (aikeys.ts).
// Нет ключа, сервис молчит или кончился дневной запас - ask вернёт null, и бот отвечает как раньше.
// Сюда нельзя отдавать переписку игроков, их id и что-либо из базы: сервис чужой.
import type { Store } from "./store.ts";

/** model - хозяину, pmodel - игрокам; key - зашифрованный ключ, нет - берём из секрета. */
export interface AiCfg { name: string; url: string; model: string; pmodel: string; day: number; on: boolean; key?: string }
export interface Creds { url: string; key: string }
export const AI_CFG: AiCfg = { name: "gpt-api.ru", url: "https://gpt-api.ru/v1", model: "claude-opus-5-5", pmodel: "claude-haiku-4-5", day: 5000, on: true };
/** Недавний разговор: t - когда, l - реплики по очереди (человек, Эль). Вопрос ждёт ответа десять минут. */
export interface Talk { t: number; l: string[] }
export const TALK_MS = 10 * 60_000;
export const live = (x: Talk | null | undefined, now: number, ms = TALK_MS): string[] => x && now - x.t < ms && Array.isArray(x.l) ? x.l : [];
export const grow = (l: string[], a: string, b: string, n = 10, size = 300): string[] => [...l, a.slice(0, size), b.slice(0, size)].slice(-n);
/** Последней репликой был вопрос: короткий ответ «мне» или «5» - это продолжение, а не новая команда. */
export const waits = (l: string[]): boolean => /\?/.test(l.at(-1) ?? "");

const CFG = "ai_cfg", DAY = "ai_day", WAIT = 60_000;

export class Ai {
  /** чем кончился последний вопрос: для «нейросеть» в пульте. Ключа здесь не бывает. */
  why = "";
    key: string;
  private at = 0;
  /** seal - тайна сервера, которой шифруем ключ в базе */
  constructor(private d: { store: Store; now(): number; key: string; seal?: string; fetch?: typeof fetch }) { this.key = d.key; }
  get ready(): boolean { return !!this.key; }
  /** Какой ключ сейчас в деле. Другой экземпляр функции узнаёт о смене за полминуты. */
  async load(force = false): Promise<void> {
    if (!force && Date.now() - this.at < 30_000) return;
    const c = await this.cfg();
    this.key = c.key ? (await this.open(c.key)) ?? "" : this.d.key;
    this.at = Date.now();
  }
  private async box(): Promise<CryptoKey> {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`eltar-ai:${this.d.seal ?? ""}`));
    return crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  async seal(key: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12)), x = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.box(), new TextEncoder().encode(key)));
    return btoa(String.fromCharCode(...iv, ...x));
  }
  async open(s: string): Promise<string | null> {
    try {
      const x = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: x.slice(0, 12) }, await this.box(), x.slice(12)));
    } catch { return null; }
  }
  async cfg(): Promise<AiCfg> {
    const s = await this.d.store.kvGet(CFG);
    try { return { ...AI_CFG, ...(s ? JSON.parse(s) : {}) }; } catch { return AI_CFG; }
  }
  async save(x: Partial<AiCfg>): Promise<AiCfg> {
    const c = { ...(await this.cfg()), ...x };
    await this.d.store.kvSet(CFG, JSON.stringify(c));
    await this.load(true);
    return c;
  }
  private today(): string { return new Date(this.d.now() + 3 * 3600_000).toISOString().slice(0, 10); }
  async used(): Promise<number> {
    const [d, n] = ((await this.d.store.kvGet(DAY)) ?? "").split("|");
    return d === this.today() ? Number(n) || 0 : 0;
  }
  private call(c: Creds, path: string, body?: unknown): Promise<Response> {
    if (!/^https:\/\//.test(c.url)) throw new Error("адрес должен начинаться с https");
    return (this.d.fetch ?? fetch)(c.url.replace(/\/+$/, "") + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(WAIT),
      headers: { authorization: `Bearer ${c.key}`, "content-type": "application/json", ...(/^https:\/\/api\.anthropic\.com\//.test(c.url) && !body ? { "x-api-key": c.key, "anthropic-version": "2023-06-01" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  /** Вопрос модели. Новые модели OpenAI хотят другое имя для предела длины: пробуем второе. */
  private async post(c: Creds, model: string, max: number, messages: unknown[]): Promise<Response> {
    const r = await this.call(c, "/chat/completions", { model, max_tokens: max, messages });
    if (r.status !== 400) return r;
    await r.body?.cancel();
    return this.call(c, "/chat/completions", { model, max_completion_tokens: max, messages });
  }
  /** Отвечает ли модель. null - да, иначе почему нет. */
  async ping(c: Creds, model: string): Promise<string | null> {
    try {
      const r = await this.post(c, model, 300, [{ role: "user", content: "Ответь одним словом: да" }]);
      if (!r.ok) { await r.body?.cancel(); return `сервис ответил ${r.status}`; }
      return Array.isArray((await r.json())?.choices) ? null : "ответ не разобрать";
    } catch (e) { return (e as Error).name === "TimeoutError" ? "молчит" : "нет связи"; }
  }
  async models(c0?: Creds): Promise<string[]> {
    const r = await this.call(c0 ?? { url: (await this.cfg()).url, key: this.key }, "/models");
    if (!r.ok) { await r.body?.cancel(); throw new Error(`ответ ${r.status}`); }
    return ((await r.json()).data ?? []).map((x: { id: string }) => String(x.id));
  }
  /** Один вопрос - один ответ. null: нейросети сейчас нет, обойдёмся своими силами. keep - сколько из дневного запаса не трогать. */
  async ask(system: string, text: string, max = 500, keep = 0, past: string[] = [], who: "o" | "p" = "o", pics: string[] = []): Promise<string | null> {
    await this.load();
    if (!this.ready) { this.why = "нет ключа"; return null; }
    const c = await this.cfg();
    if (!c.on) { this.why = "выключена"; return null; }
    const n = await this.used();
    if (n >= c.day - keep) { this.why = "дневной запас кончился"; return null; }
    await this.d.store.kvSet(DAY, `${this.today()}|${n + 1}`); // считаем до вопроса: сбой тоже может стоить денег
    try {
      const r = await this.post({ url: c.url, key: this.key }, who === "p" ? c.pmodel : c.model, max, [{ role: "system", content: system }, ...past.map((x, i) => ({ role: i % 2 ? "assistant" : "user", content: x })), { role: "user", content: pics.length ? [{ type: "text", text: text.slice(0, 12_000) }, ...pics.slice(0, 4).map((url) => ({ type: "image_url", image_url: { url } }))] : text.slice(0, 12_000) }]);
      if (!r.ok) { await r.body?.cancel(); this.why = `сервис ответил ${r.status}`; return null; }
      const s = (await r.json())?.choices?.[0]?.message?.content;
      if (typeof s !== "string" || !s.trim()) { this.why = "пустой ответ"; return null; }
      this.why = "отвечает";
      return s.trim();
    } catch (e) {
      this.why = (e as Error).name === "TimeoutError" ? "не ответила за минуту" : "нет связи";
      return null;
    }
  }
}

/** Ответ оборвался на полуслове: берём, что успела сказать. */
function cut(s: string | null): { say: string } | null {
  const x = s?.match(/\{\s*"say"\s*:\s*"((?:[^"\\]|\\[^])*)/)?.[1];
  return x ? { say: x.replace(/\\n/g, "\n").replace(/\\(.)/g, "$1") } : null;
}
/** Первый целый объект: модель порой пишет несколько подряд, а делаем мы по шагам. */
function first(s: string): string | null {
  const a = s.indexOf("{");
  let n = 0, q = false;
  for (let i = a; i >= 0 && i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === "\\") i++; else if (c === '"') q = false; } else if (c === '"') q = true;
    else if (c === "{") n++;
    else if (c === "}" && !--n) return s.slice(a, i + 1);
  }
  return null;
}
/** Первый JSON-объект в ответе: модель любит обернуть его в слова или ```json. Ответила просто текстом - это её реплика. */
export function jsonOf(s: string | null): Record<string, unknown> | null {
  if (!s) return null;
  if (!s.includes("{")) return { say: s };
  const m = first(s);
  if (m) for (const y of [m, m.replace(/\r?\n/g, "\\n"), m.replace(/\r?\n/g, " ")]) try { const x = JSON.parse(y); if (x && typeof x === "object") return x; } catch { /* живой перенос строки внутри кавычек */ }
  return cut(s) ?? (/^[\s`]*\{/.test(s) ? null : { say: s });
}
