// Клиент VK API и сборка клавиатур/каруселей.
import { CHAT_PEER } from "./peers.ts";
// Лимиты (dev.vk.com): inline-клавиатура - до 10 кнопок, до 6 рядов по 5;
// обычная - до 40 кнопок, до 10 рядов; подпись - до 40 символов; payload - до 255; снекбар - до 90.

export interface VkApi {
  /** умеет execute: несколько действий одним запросом (tap.ts) */
  readonly pack?: boolean;
  /** получатель живёт в другой сети (tg.ts): программы execute ему не подходят */
  other?(peer: number): boolean;
  /** убрать из сообщения ссылки, которых в ВК нет */
  clean?(p: Record<string, unknown>): Record<string, unknown>;
  /** картинка для другой сети: вложение без загрузки в ВК */
  photo?(peer: number, jpg: Uint8Array): string | null;
  call<T = any>(method: string, params: Record<string, unknown>): Promise<T>;
}

export class VkError extends Error {
  constructor(public code: number, message: string) {
    super(`VK ${code}: ${message}`);
  }
}

// 9 (Flood control) не повторяем: ВК закрывает диалог на минуты, повтор через секунду только продлевает запрет
const RETRY = new Set([6, 10]);

/** Сколько ждать ответа ВК, мс: первый раз, повтор, третий раз (только сообщения) и если повторять нельзя. */
export const VK_WAIT = { first: 2_000, second: 12_000, third: 20_000, once: 25_000 };
const TWICE = /^(?:messages\.(?:edit|delete|sendMessageEventAnswer|get\w+)|users\.get|groups\.(?:get\w*|isMember))$/;
/**
 * Можно ли послать запрос второй раз, не зная, дошёл ли первый. Сообщение - только с random_id: второе с тем же номером ВК не отправит.
 * Программа execute - если таковы все её вызовы. Письма перед правкой экрана не повторяем: они сами сдвинули бы экран вниз.
 */
export function repeatable(method: string, body: URLSearchParams): boolean {
  if (method === "messages.send") return Number(body.get("random_id")) > 0;
  if (method !== "execute") return TWICE.test(method);
  const code = body.get("code") ?? "", calls = [...code.matchAll(/API\.([a-zA-Z]+\.[a-zA-Z]+)\(/g)].map((m) => m[1]);
  const sends = calls.filter((m) => m === "messages.send").length;
  return calls.length > 0 && calls.every((m) => m === "messages.send" || TWICE.test(m)) && (code.match(/"random_id":"?[1-9]/g)?.length ?? 0) >= sends && !(sends > 1 && calls.includes("messages.edit"));
}

export class VkClient implements VkApi {
  readonly pack = true;
  constructor(private token: string, private version = "5.199", base?: string) {
    this.hosts = base ? [base] : ["https://api.vk.com/method", "https://api.vk.ru/method"];
  }
  /** Два входа в один ВК. Замолчал один - идём в другой: повтор по тому же повисшему соединению молчит точно так же. */
  private hosts: string[];
  private host = 0;

  async call<T = any>(method: string, params: Record<string, unknown>): Promise<T> {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) body.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    body.set("access_token", this.token);
    body.set("v", this.version);
    const tries = !repeatable(method, body) ? [VK_WAIT.once] : [VK_WAIT.first, VK_WAIT.second, ...(method === "messages.send" ? [VK_WAIT.third] : [])];
    let silent = 0, host = this.host;
    for (let attempt = 0; ; attempt++) {
      let json;
      try {
        const res = await fetch(`${this.hosts[host]}/${method}`, { method: "POST", body, signal: AbortSignal.timeout(tries[silent]) });
        if (!res.ok) throw new VkError(-res.status, `HTTP ${res.status}`);
        json = await res.json();
      } catch (e) {
        // ВК молчит или связь оборвалась: спрашиваем ещё раз, но только то, что нельзя сделать дважды
        if (e instanceof VkError || silent + 1 >= tries.length) throw e;
        console.warn("vk silent, retry", method, (e as Error).name);
        silent++;
        this.host = host = (host + 1) % this.hosts.length;
        continue;
      }
      // у execute ошибки отдельных вызовов лежат рядом с ответом
      if (!json.error) return (method === "execute" ? { response: json.response, errors: json.execute_errors ?? [] } : json.response) as T;
      const code = Number(json.error.error_code);
      // 6 - слишком много запросов в секунду: место освободится в следующую, поэтому ждём около секунды и вразнобой
      if (RETRY.has(code) && attempt < (code === 6 ? 10 : 2)) {
        await new Promise((r) => setTimeout(r, code === 6 ? 250 + Math.random() * 900 : 350 * (attempt + 1)));
        continue;
      }
      throw new VkError(code, String(json.error.error_msg ?? "unknown"));
    }
  }
}

// ---------- клавиатуры ----------

export type Color = "primary" | "secondary" | "negative" | "positive";
export type Payload = Record<string, string | number>;

export interface Button {
  action: Record<string, unknown>;
  color?: Color;
}

export interface Keyboard {
  inline?: boolean;
  one_time?: boolean;
  buttons: Button[][];
}

function cut(label: string): string {
  return label.length > 40 ? label.slice(0, 39) + "…" : label;
}

function pl(p: Payload): string {
  const s = JSON.stringify(p);
  if (s.length > 255) throw new Error("payload > 255");
  return s;
}

export const btn = {
  cb: (label: string, payload: Payload, color: Color = "secondary"): Button => ({
    action: { type: "callback", label: cut(label), payload: pl(payload) },
    color,
  }),
  text: (label: string, payload: Payload, color: Color = "secondary"): Button => ({
    action: { type: "text", label: cut(label), payload: pl(payload) },
    color,
  }),
  link: (label: string, link: string): Button => ({
    action: { type: "open_link", label: cut(label), link },
  }),
  /** Открыть мини-приложение прямо в ВК. */
  app: (label: string, app_id: number, group: number): Button => ({
    action: { type: "open_app", label: cut(label), app_id, owner_id: -group, hash: "" },
  }),
};

// ---------- ширина подписей ----------
// Сколько «знаков» помещается в одну кнопку сообщения на телефоне, если в ряду n кнопок (эмодзи = 2 знака).
// Подобрано по скриншотам ВК на Android: в ряду из 4 кнопок «🎲 50» влезает, «🎲 100» уже нет.
/** Пункты списка с пояснениями (строки с отступом) разделяем пустой строкой, чтобы не слипались. */
export function spaced(text: string): string {
  text = text.replaceAll("\u2060", "");
  const a = text.split("\n"), sub = (s: string | undefined) => !!s && /^ {6}\S/.test(s);
  const out: string[] = [];
  a.forEach((s, i) => {
    out.push(s);
    if (sub(s) && a[i + 1]?.trim() && !sub(a[i + 1])) out.push("");
  });
  const r = out.join("\n");
  return r.length <= 4000 ? r : text.slice(0, 4000);
}

const FIT: Record<number, number> = { 1: 28, 2: 13, 3: 8, 4: 5, 5: 3 };
const EMOJI = /\p{Extended_Pictographic}/u;

/** Видимая ширина подписи в «знаках». */
export function labelWidth(label: string): number {
  let w = 0;
  for (const ch of label) {
    if (/[\u{FE0F}\u{200D}\u{20E3}]/u.test(ch)) continue;
    w += EMOJI.test(ch) ? 2 : 1;
  }
  return w;
}

const btnLabel = (b: Button) => String((b.action as { label?: string }).label ?? "");
/** Ряд помещается без обрезки подписей. */
export function rowFits(row: Button[]): boolean {
  return row.length <= 5 && row.every((b) => labelWidth(btnLabel(b)) <= (FIT[row.length] ?? 3));
}

/** Разбить ряд на ряды поуже, чтобы подписи были видны целиком. */
function splitRow(row: Button[]): Button[][] {
  const w = Math.max(...row.map((b) => labelWidth(btnLabel(b))));
  let k = Math.min(5, row.length); // больше пяти в ряд ВК не принимает
  while (k > 1 && w > FIT[k]) k--;
  const parts = Math.ceil(row.length / k);
  const size = Math.ceil(row.length / parts); // ровнее: 4 → 2+2, а не 3+1
  const out: Button[][] = [];
  for (let i = 0; i < row.length; i += size) out.push(row.slice(i, i + size));
  return out;
}

/** Ряды, которые не удалось разложить (для проверки в тестах). */
export const unfitRows: string[][] = [];

/** Переложить ряды с обрезанными подписями, не выходя за 6 рядов ВК. */
function reflow(rows: Button[][]): Button[][] {
  const out = rows.map((r) => [r]);
  let total = rows.length;
  for (let i = 0; i < rows.length; i++) {
    if (rowFits(rows[i])) continue;
    const split = splitRow(rows[i]);
    if (total - 1 + split.length > 6) continue;
    out[i] = split;
    total += split.length - 1;
  }
  const flat = out.flat();
  for (const r of flat) if (!rowFits(r)) unfitRows.push(r.map(btnLabel));
  if (unfitRows.length && (globalThis as { FIT_DEBUG?: boolean }).FIT_DEBUG) console.warn("UNFIT", JSON.stringify(unfitRows.splice(0)));
  return flat;
}

export function inline(rows: Button[][]): Keyboard {
  const clean = reflow(rows.filter((r) => r.length > 0));
  const total = clean.reduce((a, r) => a + r.length, 0);
  if (clean.length > 6 || total > 10 || clean.some((r) => r.length > 5)) {
    throw new Error(`inline keyboard limits: rows=${clean.length} buttons=${total}`);
  }
  return { inline: true, buttons: clean };
}

/** Листание: стрелки всегда парой и на своих местах, с последней страницы - на первую. Одна страница - пусто. */
export function pager(page: number, pages: number, to: (page: number) => Payload): Button[] {
  return pages < 2 ? [] : [btn.cb("◀", to((page - 1 + pages) % pages)), btn.cb("▶", to((page + 1) % pages))];
}

export function persistent(rows: Button[][]): Keyboard {
  return { inline: false, one_time: false, buttons: rows };
}

/** Убрать нижнюю клавиатуру (пустая одноразовая - так ВК прячет клавиатуру). */
export const HIDE_KB: Keyboard = { one_time: true, buttons: [] };

// ---------- карусель ----------

export interface CarouselElement {
  title: string;
  description: string;
  buttons: Button[];
  photo_id?: string;
}

export function carousel(elements: CarouselElement[]) {
  return {
    type: "carousel",
    elements: elements.slice(0, 10).map((e) => ({
      title: e.title.slice(0, 80),
      description: e.description.slice(0, 80),
      ...(e.photo_id ? { photo_id: e.photo_id, action: { type: "open_photo" } } : {}),
      buttons: e.buttons.slice(0, 3),
    })),
  };
}

export function mention(id: number, name: string): string {
  if (id >= 1_999_000_000 && id < CHAT_PEER) return name; // у героев-ботов страницы нет (npc.ts)
  return `[id${id}|${name.replace(/[\[\]|]/g, "")}]`;
}

export function bar(value: number, max: number, len = 10): string {
  const n = max <= 0 ? 0 : Math.max(0, Math.min(len, Math.round((value / max) * len)));
  return "▰".repeat(n) + "▱".repeat(len - n);
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString("ru-RU").replace(/\u00a0/g, " ");
}

/** Человек в тексте всегда ссылкой: нажал и попал на страницу. n - имена от chat.names(). */
export const tag = (n: ReadonlyMap<number, string>, id: number | string | null | undefined): string =>
  !id ? "кто-то" : `[id${id}|${(n.get(Number(id)) ?? "участник").replace(/[\[\]|]/g, "")}]`;
const form = (n: number, a: string, b: string, c: string) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
/** «1 день», «2 дня», «5 дней». */
export const daysN = (n: number): string => `${n} ${form(n, "день", "дня", "дней")}`;
/** «дольше 1 дня», «моложе 30 дней». */
export const daysG = (n: number): string => `${n} ${form(n, "дня", "дней", "дней")}`;
