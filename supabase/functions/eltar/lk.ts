// «Моё хозяйство» на сайте: вход через VK ID и свои данные, только чтение. POST /eltar/lk {op}.
// start → адрес входа; login {code, state, device_id} → {session}; me {t} → данные; exit {t}.
// Ключ ВК не храним: спросили номер страницы и сразу погасили. В базе только отпечаток сессии (web_sessions).
import { cors } from "./blog.ts";
import * as d from "./delo.ts";
import { authStartUrl, dropToken, tokenRequest } from "./manage.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import { ApiError, GUARD, Guard, newToken, sha, webState } from "./web.ts";

/** Адрес возврата вписан в приложение VK ID буква в букву. Номер приложения - запись vkid_site в eltar.kv, не секрет. */
export const LK = { back: "https://eltar.gitverse.site/delo.html", kv: "vkid_site", days: 30, sessions: 10, body: 4000, scope: "site" };
const TOKEN = /^[\w-]{43}$/, PART = /^[\w.~-]{1,1000}$/;
const STATUS = { auth: 401, slow: 429, bad: 400, busy: 503 };

/** Всё, что показывает сайт: герой и своё дело. */
export async function lkView(store: Store, u: number, now: number) {
  const [w, x] = [webState(await store.webState(u), now).hero, await store.bzGet(u)];
  const p: d.Purse = x ? { cash: Number(x.cash), data: x.data } : { cash: d.D.start, data: {} }, m = p.data, job = d.jobOf(m), sk = m.sk?.[job.k] ?? 0, [, te, tt] = d.titleOf(d.worth(p));
  const [lots, asks] = x ? await Promise.all([store.bzLots(-u, now, d.D.lots, 0), store.bzAsks(-u, null, now, d.D.asks, 0)]) : [[], []];
  return {
    hero: w && { name: w.name, num: w.num, cls: w.clsName, e: w.emoji, level: w.level, xp: w.xp, need: w.xpNeed, gold: w.gold, gems: w.gems, power: w.power, ...(w.guild ? { guild: w.guild } : {}) },
    cash: p.cash, bank: m.bk ? m.bk.n + d.interest(m, now) : 0, hour: d.hourly(m), worth: d.worth(p), title: [te, tt], got: d.farmDue(m, now) + d.bizDue(m, now), barn: m.gr ?? 0,
    job: { e: job.e, n: job.n, rank: d.RANKS[d.rankOf(sk)], next: d.rankNext(sk) ? d.rankNext(sk) - sk : 0 },
    shifts: { all: m.n ?? 0, left: d.D.shifts - (m.sh?.d === mskDay(now) ? m.sh.n : 0), wait: d.shiftWait(m, now) }, fish: d.catchWait(m, now), ration: d.rationReady(m, now),
    f: m.f ?? {}, b: Object.fromEntries(Object.entries(m.b ?? {}).map(([k, v]) => [k, [v.s, v.m ? 1 : 0]])),
    p: Object.fromEntries(Object.entries(m.pr ?? {}).map(([k, v]) => [k, { w: v.w, l: v.l ?? 0, ...(v.t !== undefined ? { t: Math.max(0, v.t - now) } : {}) }])),
    it: m.it ?? {}, lots: lots.map((i) => [i.item, i.price]), asks: asks.map((i) => [i.item, i.price]),
  };
}

export function lkApi(c: { store: Store; now: () => number; busy?: () => Promise<boolean> }): (req: Request) => Promise<Response> {
  const guard = new Guard(), old = () => new ApiError("auth", "Вход устарел. Войдите ещё раз.");
  async function run(req: Request): Promise<unknown> {
    if (await c.busy?.()) throw new ApiError("busy", "Сейчас переезжаем. Загляните чуть позже.");
    const raw = await req.text(), b = raw.length <= LK.body ? JSON.parse(raw) : null;
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64), s = (k: string) => (typeof b?.[k] === "string" ? b[k] as string : "");
    if (b?.op === "start" || b?.op === "login") {
      guard.hit(`l${ip}`, GUARD.login);
      guard.hit("l", GUARD.all);
      const app = (await c.store.kvGet(LK.kv).catch(() => "")) ?? "";
      if (!/^\d{5,12}$/.test(app)) throw new ApiError("busy", "Вход через ВК пока закрыт.");
      if (b.op === "start") return { url: await authStartUrl(c.store, app, LK.back, LK.scope) };
      const [code, state, device] = [s("code"), s("state"), s("device_id")];
      if (![code, state, device].every((x) => PART.test(x))) throw old();
      const wait = await c.store.oauthTake(state);
      if (wait?.scope !== LK.scope) throw old();
      const t = await tokenRequest({ grant_type: "authorization_code", code, code_verifier: wait.verifier, client_id: app, device_id: device, redirect_uri: LK.back, state })
        .catch((e) => { console.error("lk", (e as Error).message); throw new ApiError("auth", "ВК не подтвердил вход. Попробуйте ещё раз."); });
      await dropToken(app, t.access_token);
      const u = Number(t.user_id);
      if (!Number.isSafeInteger(u) || u <= 0) throw old();
      const session = newToken(), key = await sha(newToken());
      // разовый ключ сразу меняем на сессию: второй вход в ту же секунду мог его погасить
      for (let i = 0; i < 3; i++) {
        await c.store.webKey(u, key, 5);
        if (await c.store.webLogin(key, await sha(session), LK.days, LK.sessions)) return { session };
      }
      throw new ApiError("busy", "Не получилось войти. Попробуйте ещё раз.");
    }
    const hash = TOKEN.test(s("t")) ? await sha(s("t")) : "";
    if (hash) guard.hit(hash, GUARD.session);
    const who = hash && !guard.dead(hash) ? await c.store.webAuth(hash) : null;
    if (!who) {
      if (hash) guard.bury(hash);
      guard.fail(ip);
      throw old();
    }
    if (b.op === "exit") return await c.store.webLogout(hash), { ok: true };
    if (b.op !== "me") throw new ApiError("bad", "Не понял запрос.");
    if (who.banned) throw new ApiError("auth", "Ваш герой заблокирован.");
    return await lkView(c.store, who.player, c.now());
  }
  return async (req) => {
    const { ok, headers } = cors(req);
    if (!ok) return Response.json({ error: "чужой сайт" }, { status: 403, headers });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return Response.json({ error: "только POST" }, { status: 405, headers });
    try {
      return Response.json(await run(req), { headers });
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ error: e.message, code: e.code }, { status: STATUS[e.code], headers });
      if (e instanceof SyntaxError) return Response.json({ error: "Не понял запрос.", code: "bad" }, { status: 400, headers });
      console.error("lk", e);
      return Response.json({ error: "Не вышло. Попробуйте чуть позже.", code: "busy" }, { status: 503, headers });
    }
  };
}
