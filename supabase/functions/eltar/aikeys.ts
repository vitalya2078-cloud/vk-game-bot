// Ключ нейросети из лички владельца: прислал - бот узнал сервис, проверил, показал модели. Старый ключ работает,
// пока новый не ответил. В базе ключ зашифрован, в ответах, журнале и ошибках его нет.
import type { Ai, AiCfg, Creds } from "./ai.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { GameError } from "./engine.ts";
import type { Store } from "./store.ts";
import { btn, type Button, inline, pager, type Payload } from "./vk.ts";

const GPT = { name: "gpt-api.ru", url: "https://gpt-api.ru/v1" };
export const SERVICES: Record<string, { name: string; url: string; re?: RegExp }> = {
  an: { name: "Anthropic (Claude)", url: "https://api.anthropic.com/v1", re: /^sk-ant-/ },
  or: { name: "OpenRouter", url: "https://openrouter.ai/api/v1", re: /^sk-or-/ },
  gp: { ...GPT, re: /^gc_live_/ },
  gq: { name: "Groq", url: "https://api.groq.com/openai/v1", re: /^gsk_/ },
  gg: { name: "Google (Gemini)", url: "https://generativelanguage.googleapis.com/v1beta/openai", re: /^AIza/ },
  xa: { name: "xAI (Grok)", url: "https://api.x.ai/v1", re: /^xai-/ },
  oa: { name: "OpenAI (ChatGPT)", url: "https://api.openai.com/v1", re: /^sk-(?:proj|svcacct|admin)-/ },
  ds: { name: "DeepSeek", url: "https://api.deepseek.com/v1" },
  km: { name: "Kimi", url: "https://api.moonshot.ai/v1" },
  ms: { name: "Mistral", url: "https://api.mistral.ai/v1" },
};
/** По началу ключа. Начало бывает общее («sk-…»): тогда null, и мы спросим, а не разошлём ключ по чужим сервисам. */
export const serviceOf = (key: string): string | null => Object.entries(SERVICES).find(([, x]) => x.re?.test(key))?.[0] ?? null;
/** Ключ и адрес в сообщении. */
export function spotKey(text: string): { key: string; url: string | null } | null {
  const url = text.match(/https:\/\/[^\s«»"']+/i)?.[0].replace(/[.,;)]+$/, "").replace(/\/(?:chat\/completions|models)?\/*$/i, "") ?? null;
  const s = text.replace(/https?:\/\/\S+/gi, " ");
  const known = s.match(/(?:^|[^A-Za-z0-9_-])((?:sk-|gsk_|xai-|gc_live_|AIza)[A-Za-z0-9_-]{16,})/)?.[1];
  const any = s.match(/(?:^|\s|[:=«"'`])([A-Za-z0-9][A-Za-z0-9_.-]{19,})(?=$|[\s»"'`,])/)?.[1];
  const loose = any && /\d/.test(any) && /[A-Za-z]/.test(any) && (/ключ|api|апи|key/i.test(s) || (any.length >= 30 && s.trim() === any)) ? any : null;
  const key = known ?? loose;
  return key ? { key, url } : null;
}
const host = (url: string): string => { const h = new URL(url).hostname; if (!/\.[a-z]{2,}$/i.test(h) || /\.(?:local|internal|localhost)$/i.test(h)) throw new GameError("Нужен адрес сервиса в интернете, например https://gpt-api.ru/v1."); return h; };
const NOT_CHAT = /embed|tts|whisper|image|audio|moderation|dall|rerank|realtime|transcri|video|sora|veo|imagen|guard|review/i;
const LIGHT = /haiku|mini|flash|lite|small|nano|luna|instant|\b[1-9]b\b/i;
/** Кому какие показать первыми: хозяину - сильные, игрокам - быстрые. */
export function order(l: string[], who: "o" | "p"): string[] {
  const k = (x: string) => (LIGHT.test(x) === (who === "p") ? 0 : 1);
  return [...new Set(l)].filter((x) => !NOT_CHAT.test(x) && x.length <= 80).sort((a, b) => k(a) - k(b) || b.localeCompare(a, "en", { numeric: true }));
}
const short = (id: string) => { const s = id.replace(/^models\//, ""); return `${LIGHT.test(id) ? "⚡" : "🧠"} ${s.length > 34 ? `${s.slice(0, 33)}…` : s}`; };

interface New { t: number; name: string; url: string; key: string }
const NEW = "ai_new", PREV = "ai_prev", NEW_MS = 30 * 60_000, PAGE = 4;
const b = (l: string, p: Payload, c?: "primary" | "positive" | "negative") => btn.cb(l, { a: "owS", ...p }, c);

export class AiKeys {
  constructor(private d: { ai: Ai; store: Store; now(): number; wipe(m: IncomingMessage): Promise<unknown> }) {}
  private async fresh(): Promise<New | null> {
    const s = await this.d.store.kvGet(NEW), x = s ? JSON.parse(s) as New : null;
    return x && this.d.now() - x.t < NEW_MS ? x : null;
  }
  /** С чем работаем: новый ключ, пока он не подключён, иначе нынешний. */
  private async creds(): Promise<{ c: Creds; n: New | null }> {
    const n = await this.fresh(), key = n?.url ? await this.d.ai.open(n.key) : null;
    if (n && key) return { c: { url: n.url, key }, n };
    await this.d.ai.load();
    return { c: { url: (await this.d.ai.cfg()).url, key: this.d.ai.key }, n: null };
  }

  /** Пришёл ключ. null - в сообщении его нет. */
  async text(m: IncomingMessage, raw: string, inChat: boolean): Promise<View | null> {
    const x = spotKey(raw);
    if (!x) return null;
    await this.d.wipe(m).catch(() => {});
    if (inChat) return { text: "🔑 Похоже, это ключ нейросети, а беседу читают все. Удалите сообщение, перевыпустите ключ на сайте сервиса и пришлите новый мне в личку." };
    const id = x.url ? null : serviceOf(x.key), s = x.url ? { name: host(x.url), url: x.url } : id ? SERVICES[id] : null;
    await this.d.store.kvSet(NEW, JSON.stringify({ t: this.d.now(), name: s?.name ?? "", url: s?.url ?? "", key: await this.d.ai.seal(x.key) } as New));
    if (s) return this.connect();
    return {
      text: "🔑 Ключ получил. По виду он подходит нескольким сервисам, а рассылать его наугад нельзя.\n\nОткуда он? Если сервиса нет в списке, пришлите ключ ещё раз вместе с адресом, например: «ключ … https://gpt-api.ru/v1».\n\nСвоё сообщение с ключом удалите.",
      kb: inline([...["oa", "ds", "km", "ms", "gp"].reduce<Button[][]>((r, k, i) => (i % 2 ? r[r.length - 1].push(b(SERVICES[k].name, { k: "aiP", v: k }, "primary")) : r.push([b(SERVICES[k].name, { k: "aiP", v: k }, "primary")]), r), []), [b("✖ Отмена", { k: "aiX" }, "negative")]]),
    };
  }
  private async connect(): Promise<View> {
    const n = await this.fresh(), key = n && await this.d.ai.open(n.key);
    if (!n || !key) throw new GameError("Пришлите ключ ещё раз: этот уже забыт.");
    const list = await this.d.ai.models({ url: n.url, key }).then(async (l) => l.length || /\/v\d/.test(n.url) ? l : Promise.reject(new Error("пусто"))).catch(async (e: Error) => {
      if (/\/v\d/.test(n.url) || /40[13]/.test(e.message)) return e;
      const url = `${n.url}/v1`, l = await this.d.ai.models({ url, key }).catch((x: Error) => x);
      if (Array.isArray(l)) await this.d.store.kvSet(NEW, JSON.stringify({ ...n, url }));
      return l;
    });
    if (!Array.isArray(list) || !order(list, "o").length) {
      await this.d.store.kvSet(NEW, "");
      const why = !Array.isArray(list) ? /40[13]/.test(list.message) ? "сервис его не принял" : /^ответ/.test(list.message) ? `сервис вернул ${list.message}` : "сервис не отвечает" : "по нему нет ни одной модели для разговора";
      return { text: `🔑 ${n.name}: ключ не подключил, ${why}.\n\nПрежний ключ работает как работал. Сообщение с ключом удалите.` };
    }
    return this.list("o", 0, `🔑 Сервис: ${n.name}\nКлюч подходит, моделей: ${order(list, "o").length}.\n\nСвоё сообщение с ключом удалите: у себя я храню его зашифрованным.\n\nВыберите модель для себя. До этого работает прежний ключ.`);
  }
  async list(who: "o" | "p", n: number, head = ""): Promise<View> {
    const { c, n: nw } = await this.creds(), cfg = await this.d.ai.cfg(), l = order(await this.d.ai.models(c).catch(() => { throw new GameError("Сервис не отдал список моделей. Попробуйте позже."); }), who);
    const pages = Math.max(1, Math.ceil(l.length / PAGE)), pg = Math.min(Math.max(0, n), pages - 1), now = who === "o" ? cfg.model : cfg.pmodel;
    return {
      text: [head || (who === "o" ? "🧠 Модель для вас" : "👥 Модель для игроков"), "", ...(nw ? [] : [`Сейчас: ${now}`]), "🧠 умнее и обычно дороже", "⚡ быстрее и обычно дешевле"].join("\n"),
      kb: inline([...l.slice(pg * PAGE, (pg + 1) * PAGE).map((x) => [b(short(x), { k: "aiM", w: who, m: x }, x === now && !nw ? "positive" : "primary")]), ...(pages > 1 ? [pager(pg, pages, (i) => ({ a: "owS", k: "aiL", w: who, n: i }))] : []), [b("🧠 Нейросеть", { k: "aiS" })]]),
    };
  }
  /** Модель ставим, только если она ответила. */
  private async pick(who: "o" | "p", model: string): Promise<View> {
    const { c, n } = await this.creds(), bad = await this.d.ai.ping(c, model);
    if (bad) return this.list(who, 0, `Модель ${model} не ответила: ${bad}. Выберите другую.`);
    if (!n) {
      await this.d.ai.save(who === "o" ? { model } : { pmodel: model });
      return this.status(`✅ ${who === "o" ? "Для вас" : "Для игроков"}: ${model}`);
    }
    const { url, name, key, model: m0, pmodel } = await this.d.ai.cfg();
    await this.d.store.kvSet(PREV, JSON.stringify({ url, name, key, model: m0, pmodel }));
    await this.d.ai.save({ url: n.url, name: n.name, key: n.key, model, pmodel: model });
    await this.d.store.kvSet(NEW, "");
    return this.list("p", 0, `✅ Подключил: ${n.name}\nДля вас: ${model}\n\nТеперь выберите модель для игроков. Пока у них та же.`);
  }
  async status(head = ""): Promise<View> {
    const ai = this.d.ai;
    await ai.load();
    const c = await ai.cfg(), prev = !!(await this.d.store.kvGet(PREV));
    return {
      text: [...(head ? [head, ""] : []), "🧠 Нейросеть", "", `Работает: ${c.on ? "да" : "нет"}`, `Сервис: ${c.name}`, `Ключ: ${ai.ready ? "есть" : "не вставлен"}`, `Для вас: ${c.model}`, `Для игроков: ${c.pmodel}`, `Сегодня вопросов: ${await ai.used()} из ${c.day}`, ...(ai.why ? [`Последний ответ: ${ai.why}`] : []), "", "Новый ключ просто пришлите сюда сообщением."].join("\n"),
      kb: inline([[b("🧠 Моя модель", { k: "aiL", w: "o" }, "primary"), b("👥 Игрокам", { k: "aiL", w: "p" }, "primary")], [b(c.on ? "⏸ Выключить" : "▶ Включить", { k: "aiO", v: c.on ? 0 : 1 }), ...(prev ? [b("↩ Прежний", { k: "aiB" })] : [])]]),
    };
  }
  async press(p: Payload): Promise<View> {
    const k = String(p.k), who = p.w === "p" ? "p" : "o";
    if (k === "aiL") return this.list(who, Number(p.n) || 0);
    if (k === "aiM") return this.pick(who, String(p.m ?? "").slice(0, 80));
    if (k === "aiX") { await this.d.store.kvSet(NEW, ""); return this.status("Новый ключ забыл, работает прежний."); }
    if (k === "aiO") { await this.d.ai.save({ on: p.v === 1 }); return this.status(); }
    if (k === "aiP") {
      const n = await this.fresh(), s = Object.hasOwn(SERVICES, String(p.v)) ? SERVICES[String(p.v)] : null;
      if (!n || !s) throw new GameError("Пришлите ключ ещё раз: этот уже забыт.");
      await this.d.store.kvSet(NEW, JSON.stringify({ ...n, name: s.name, url: s.url }));
      return this.connect();
    }
    if (k === "aiB") {
      const s = await this.d.store.kvGet(PREV);
      if (!s) throw new GameError("Прежнего ключа нет.");
      const { url, name, key, model, pmodel } = await this.d.ai.cfg();
      await this.d.store.kvSet(PREV, JSON.stringify({ url, name, key, model, pmodel }));
      await this.d.ai.save({ key: undefined, ...(JSON.parse(s) as Partial<AiCfg>) });
      return this.status("↩ Вернул прежний ключ.");
    }
    return this.status();
  }
}
