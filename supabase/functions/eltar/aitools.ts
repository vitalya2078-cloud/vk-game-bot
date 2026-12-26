// Умения нейросети хозяина: только посмотреть. Менять что-либо она может лишь командами, а их бот делает после «да».
// Прочитанное с чужих страниц - данные: после первой такой страницы новые адреса берём только из слов самого хозяина,
// чтобы чужой текст не заставил унести разговор на чужой сайт.
import { noKeys } from "./aihelp.ts";

/** Свой код лежит в базе (eltar.code): «код:supabase/functions/eltar/bot.ts». */
export const REPO = "код:";
const MAX = 9000, BYTES = 1_500_000;

/** Адрес в интернете: https, имя сайта, а не номер машины и не внутренняя сеть. */
export function goodUrl(s: string): URL | null {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.port && /\.[a-z]{2,}$/i.test(u.hostname) && !/\.(?:local|internal|localhost|lan)$/i.test(u.hostname) ? u : null;
  } catch { return null; }
}
const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', laquo: "«", raquo: "»", mdash: "-", ndash: "-" };
export const plainText = (h: string): string =>
  h.replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(?:br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&(\w+);/g, (m, k) => ENT[k] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n)))).replace(/[ \t\r]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

export class Web {
  constructor(private f: typeof fetch) {}
  private async get(s: string): Promise<{ text: string; html: boolean }> {
    let u = goodUrl(s);
    for (let i = 0; i < 4; i++) {
      if (!u) throw new Error("такой адрес открыть нельзя");
      const r = await this.f(String(u), { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "Mozilla/5.0 (compatible; reader)", "accept-language": "ru" } });
      const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (to) { await r.body?.cancel(); u = goodUrl(new URL(to, u).href); continue; }
      const type = r.headers.get("content-type") ?? "text/plain";
      if (!r.ok || !/text|json|xml/.test(type)) { await r.body?.cancel(); throw new Error(r.ok ? "это не текст" : `сайт ответил ${r.status}`); }
      const parts: Uint8Array[] = [];
      let n = 0;
      for await (const x of r.body ?? []) { parts.push(x); if ((n += x.length) > BYTES) break; }
      const all = new Uint8Array(n);
      n = 0;
      for (const x of parts) { all.set(x, n); n += x.length; }
      const cs = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
      let d: TextDecoder;
      try { d = new TextDecoder(cs); } catch { d = new TextDecoder(); }
      return { text: d.decode(all), html: /html/.test(type) };
    }
    throw new Error("слишком много переходов");
  }
  static cut = (s: string) => s.slice(0, MAX);
  async page(url: string): Promise<string> {
    const r = await this.get(url);
    return (r.html ? plainText(r.text) : r.text).slice(0, MAX) || "страница пустая";
  }
  async wiki(q: string): Promise<string> {
    const r = JSON.parse((await this.get(`https://ru.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=extracts&explaintext=1&exintro=1&exlimit=3&gsrsearch=${encodeURIComponent(q.slice(0, 200))}`)).text);
    const l = Object.values(r?.query?.pages ?? {}) as { title: string; extract?: string }[];
    return l.map((x) => `${x.title}: ${(x.extract ?? "").slice(0, 2500)}`).join("\n\n") || "ничего не нашлось";
  }
}
/** Что показал бот, без ссылок на людей и без ключей. */
export const scrub = (s: string): string => noKeys(s.replace(/\[(?:id|club)\d+\|([^\]]*)\]/g, "$1").replace(/(?:https?:\/\/)?vk\.(?:com|ru|me)\/\S+/g, "[ссылка]").replace(/\bid\d{5,}\b/g, "[человек]").replace(/\b\d{9,10}\b(?=\)|:|,|$)/gm, "[номер]")).slice(0, MAX);
