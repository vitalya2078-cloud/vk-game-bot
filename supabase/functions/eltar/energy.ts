// Энергия: дела дня вместо ожидания, бодрость с сайта и «Прилив сил» за кристаллы.
// Сайт знает только номер героя и код на сегодня: по ним можно лишь забрать бодрость этому герою, больше ничего.
import { cors } from "./blog.ts";
import { BALANCE } from "./content.ts";
import { free, GameError, minutesToEnergy, minutesToFull, type Player } from "./engine.ts";
import { passRefillsLeft } from "./donut.ts";
import { mskDay } from "./progress.ts";
import type { View } from "./bot.ts";
import { btn, type Button, fmt, inline } from "./vk.ts";
import { ApiError, GUARD, Guard, sha } from "./web.ts";

export const EN = { site: 15, deed: 5, surge: 25, surgeMin: 60, body: 300, url: "https://eltar.gitverse.site/" };
/** Дела дня: s - костёр на странице дня, b - фонарь в Книге, остальное - само за обычные занятия. */
export type Deed = "s" | "b" | "f" | "t" | "r";
const PAGES = ["mir.html", "besedy.html", "delo.html", "rp.html", "novosti.html", "index.html"];
const word = (n: number) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? "минута" : d > 1 && d < 5 && (h < 12 || h > 14) ? "минуты" : "минут"; };

const today = (p: Player, now: number) => (p.data.eg?.d === mskDay(now) ? p.data.eg : { d: mskDay(now) }) as NonNullable<Player["data"]["eg"]>;
export const deedDone = (p: Player, k: Deed, now: number): boolean => !!today(p, now).k?.includes(k);

/** Награда за дело, раз в день. Сверх полной шкалы энергия не пропадает. 0 - уже получали. */
export function deed(p: Player, k: Deed, now: number): number {
  const e = today(p, now);
  if (e.k?.includes(k)) return 0;
  p.data.eg = { ...e, k: (e.k ?? "") + k };
  const n = k === "s" || k === "b" ? EN.site : EN.deed;
  p.data.energy += n;
  return n;
}
/** Строка к итогу занятия: чтобы было видно, откуда взялась энергия. */
export const deedLine = (n: number): string[] => n ? [`⚡ +${n} энергии`] : [];

/** Прилив сил: час ручных боёв в землях без энергии, раз в день. */
export function surge(p: Player, now: number): void {
  if (p.data.sgu) throw new GameError("Прилив сил уже действует.");
  if (today(p, now).u) throw new GameError("Прилив сил бывает раз в день. Новый будет завтра.");
  if (p.gems < EN.surge) throw new GameError(`Нужно ${EN.surge} 💎, у вас ${fmt(p.gems)}.`);
  p.gems -= EN.surge;
  p.data.eg = { ...today(p, now), u: 1 };
  p.data.sgu = now + EN.surgeMin * 60_000;
}

export const silaCode = async (seal: string, num: number, day: string): Promise<string> => (await sha(`sila:${seal}:${num}:${day}`)).slice(0, 20);

export function energyView(p: Player, now: number, code: string, pre: string[] = []): View {
  const d = p.data, max = BALANCE.energyMax, pass = passRefillsLeft(p, now), left = d.sgu ? Math.max(1, Math.ceil((d.sgu - now) / 60_000)) : 0;
  const full = d.energy >= max, used = !!today(p, now).u;
  const li = (k: Deed, t: string) => `${deedDone(p, k, now) ? "✅" : "▫"} ${t}`;
  const link = (l: string, page: string, k: "s" | "b"): Button => btn.link(l, `${EN.url}${page}?sila=${k}.${p.num}.${code}`);
  const page = PAGES[Math.floor((now + 3 * 3_600_000) / 86_400_000) % PAGES.length];
  const site = p.num ? [...(deedDone(p, "s", now) ? [] : [link("🔥 Костёр", page, "s")]), ...(deedDone(p, "b", now) ? [] : [link("🏮 Фонарь", "kniga.html", "b")])] : [];
  const buy = [
    ...(full ? [] : [btn.cb(pass ? `⚡ До полной (${pass})` : `⚡ До полной ${BALANCE.energyRefillGems}💎`, { a: "refill" }, "positive")]),
    ...(left || used || free(p) ? [] : [btn.cb(`🌊 Прилив ${EN.surge}💎`, { a: "enS" }, "primary")]),
  ];
  return {
    text: [
      ...pre, ...(pre.length ? [""] : []),
      "⚡ Энергия", "",
      free(p) ? "Сейчас: без счёта" : `Сейчас: ${fmt(d.energy)}/${max}`,
      ...(full ? [] : [`Ещё одна через ${minutesToEnergy(p, now)} мин`, `Полная через ${minutesToFull(p, now)} мин`]),
      ...(left ? [`🌊 Прилив сил: ещё ${left} ${word(left)}, бои в землях без энергии`] : []),
      "", "Пополнить даром, раз в день:",
      li("s", `костёр на нашем сайте: +${EN.site}`),
      li("b", `фонарь, спрятанный в Книге Летописца: +${EN.site}`),
      li("f", `поймать рыбу: +${EN.deed}`),
      li("t", `встретить питомца с добычей: +${EN.deed}`),
      li("r", `разгадать загадку дня: +${EN.deed}`),
      "", `Можно накопить больше ${max}: лишнее не сгорит.`,
      ...(left || used || free(p) ? [] : ["", `🌊 Прилив сил: час ручных боёв в землях без энергии, ${EN.surge} 💎, раз в день. Автобой, босс мира и башня не считаются.`]),
      `💎 У вас: ${fmt(p.gems)}`,
    ].join("\n"),
    kb: inline([
      ...(site.length ? [site] : []),
      ...(buy.length ? [buy] : []),
      [btn.cb("🎣 Рыбалка", { a: "fsh" }), btn.cb("🧩 Загадка", { a: "rdl" })],
    ]),
  };
}

/** POST /eltar/sila {k, n, c}: костёр или фонарь на сайте. */
export function silaApi(c: { seal: string; now: () => number; find: (num: number) => Promise<number | null>; give: (u: number, k: "s" | "b") => Promise<{ n: number; energy: number }>; busy?: () => Promise<boolean> }): (req: Request) => Promise<Response> {
  const guard = new Guard();
  async function run(req: Request): Promise<unknown> {
    if (await c.busy?.()) throw new ApiError("busy", "Сейчас переезжаем. Загляните чуть позже.");
    const raw = await req.text(), b = raw.length <= EN.body ? JSON.parse(raw) : null, num = Number(b?.n);
    guard.hit(`s${(req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64)}`, GUARD.login);
    if ((b?.k !== "s" && b?.k !== "b") || !Number.isSafeInteger(num) || num <= 0) throw new ApiError("bad", "Не понял запрос.");
    if (b.c !== await silaCode(c.seal, num, mskDay(c.now()))) throw new ApiError("auth", "Ссылка была на другой день. Напишите боту «энергия», там новая.");
    const u = await c.find(num);
    if (!u) throw new ApiError("bad", "Героя с таким номером нет.");
    return await c.give(u, b.k);
  }
  return async (req) => {
    const { ok, headers } = cors(req), say = (error: string, status: number) => Response.json({ error }, { status, headers });
    if (!ok) return say("чужой сайт", 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return say("только POST", 405);
    try {
      return Response.json(await run(req), { headers });
    } catch (e) {
      if (e instanceof ApiError) return say(e.message, { auth: 401, slow: 429, bad: 400, busy: 503 }[e.code as "auth"] ?? 400);
      if (e instanceof SyntaxError) return say("Не понял запрос.", 400);
      if (e instanceof GameError) return say(e.message, 400);
      console.error("sila", e);
      return say("Костёр погас. Попробуйте ещё раз чуть позже.", 500);
    }
  };
}
