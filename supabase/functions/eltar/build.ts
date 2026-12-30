// Общая стройка Эльтара: одна на всех игроков. Несут руду, травы и золото, построенное остаётся с именами строителей.

import { addXp, GameError, Player } from "./engine.ts";
import type { Ctx } from "./features.ts";
import { plural } from "./foes.ts";
import { questReward } from "./progress.ts";
import type { BuildState } from "./store.ts";
import { sendTo } from "./world.ts";
import { bar, btn, Button, fmt, inline, mention } from "./vk.ts";
import type { View } from "./bot.ts";

export const BUILDINGS: { key: string; name: string; e: string; about: string; done: string }[] = [
  { key: "bridge", name: "Мост через Пепельную", e: "🌉", about: "Старый мост сгорел вместе с рекой. Река вернулась.", done: "По мосту уже идут первые телеги." },
  { key: "light", name: "Маяк Тихой заводи", e: "🗼", about: "Рыбаки просят огонь: туман стоит третий месяц.", done: "Огонь видно с другого берега." },
  { key: "wall", name: "Северная стена", e: "🧱", about: "С хребта каждую ночь спускаются варги.", done: "Ночью на севере впервые тихо." },
  { key: "garden", name: "Сад лекарей", e: "🌿", about: "Травы для зелий собирают где придётся. Пора растить свои.", done: "Первая грядка зацвела до срока." },
  { key: "library", name: "Дом Летописца", e: "📚", about: "Страницы сыреют в подвале таверны.", done: "Для каждой страницы нашлась полка." },
  { key: "bell", name: "Колокол Рассвета", e: "🔔", about: "Столица сто лет не слышала утреннего звона.", done: "Утром его услышали даже в Бездне." },
  { key: "road", name: "Дорога в горы", e: "🛤", about: "К перевалу ведёт тропа шириной в одного козла.", done: "Козёл недоволен, купцы счастливы." },
  { key: "square", name: "Площадь Тысячи Окон", e: "🏛", about: "Первая площадь новой столицы.", done: "Вечером в окнах зажглись огни." },
];
export const BUILD = {
  /** первая стройка; каждая следующая дороже на step, но не больше чем в max раз */
  ore: 300, herb: 300, gold: 30_000, step: 0.25, max: 4,
  /** на сколько активных игроков рассчитана */
  crowd: 4,
  /** больше этой доли припаса один герой не даёт: стройка общая */
  cap: 0.6,
  gems: 2, gemsTop: 2, stones: 1, xp: 3,
};
type Kind = "ore" | "herb" | "gold";
const KIND: Record<Kind, { e: string; n: string; steps: number[] }> = {
  ore: { e: "⛏", n: "Руда", steps: [10, 100] }, herb: { e: "🌿", n: "Травы", steps: [10, 100] }, gold: { e: "🪙", n: "Золото", steps: [1000, 10_000] },
};
const KINDS3 = Object.keys(KIND) as Kind[];
export const BUILD_WORDS: Record<string, string> = { "стройка": "bd", "строить": "bd", "постройки": "bdL", "мост": "bd" };

export function buildingAt(key: string, n = 1): { name: string; e: string; about: string; done: string } {
  return BUILDINGS.find((b) => b.key === key) ?? BUILDINGS[(n - 1) % BUILDINGS.length];
}
export function buildNeeds(done: number, active: number): { ore: number; herb: number; gold: number } {
  const k = Math.min(BUILD.max, 1 + BUILD.step * done) * Math.max(1, active / BUILD.crowd);
  const r = (x: number, s: number) => Math.round(x * k / s) * s;
  return { ore: r(BUILD.ore, 10), herb: r(BUILD.herb, 10), gold: r(BUILD.gold, 1000) };
}

const stock = (p: Player, k: Kind) => (k === "gold" ? p.gold : p.data.mats[k]);
const put = (p: Player, k: Kind, n: number) => {
  if (k === "gold") p.gold += n;
  else p.data.mats[k] += n;
};

/** Награда строителю. id уже получен - ничего. */
export function buildPrize(p: Player, x: { id: number; key: string; share: number; rank: number }): string[] {
  if ((p.data.bld ?? []).includes(x.id)) return [];
  p.data.bld = [...(p.data.bld ?? []), x.id].slice(-30);
  const gems = BUILD.gems + (x.rank <= 3 ? BUILD.gemsTop : 0), xp = Math.round(questReward(p.level).xp * BUILD.xp * (1 + 2 * x.share));
  p.gems += gems;
  p.data.mats.stone = (p.data.mats.stone ?? 0) + BUILD.stones;
  const ups = addXp(p, xp), b = buildingAt(x.key);
  return [`${b.e} ${b.name}`, `      ${b.done}`, `• ваш вклад: ${Math.round(x.share * 100)}%`, `• +${fmt(xp)} ✨`, `• +${gems} 💎`, `• +${BUILD.stones} 🔮 камень перемен`, ...(ups ? [`🎉 Новый уровень: ${p.level}!`] : [])];
}

export class Build {
  constructor(private c: Ctx) {}

  private async state(u: number): Promise<BuildState> {
    let st = await this.c.store.buildState(u);
    if (!st.cur) {
      const active = await this.c.store.activePlayers(7).catch(() => []);
      const n = buildNeeds(st.done, active.length);
      await this.c.store.buildOpen(BUILDINGS[st.done % BUILDINGS.length].key, n.ore, n.herb, n.gold);
      st = await this.c.store.buildState(u);
    }
    return st;
  }

  async view(p: Player, o?: number, pre: string[] = []): Promise<View> {
    const st = await this.state(p.id), b = st.cur!, d = buildingAt(b.key);
    const need = (k: Kind) => b[`need_${k}`];
    const room = (k: Kind) => Math.max(0, Math.min(need(k) - b[k], Math.ceil(need(k) * BUILD.cap) - b.my[k]));
    const lines = [
      ...pre, ...(pre.length ? ["", "━━━━━━━━━━━━"] : []),
      "🏗 Стройка Эльтара", "", `${d.e} ${d.name}`, d.about, "",
      ...KINDS3.flatMap((k) => [`${KIND[k].e} ${KIND[k].n}: ${b[k] >= need(k) ? "✅ собрано" : `${fmt(b[k])}/${fmt(need(k))}`}`, `      ${bar(b[k], need(k), 10)}${b.my[k] ? ` ваши: ${fmt(b.my[k])}` : ""}`]),
      "", `👷 Строителей: ${b.people}`, ...b.top.map((t, i) => `${["🥇", "🥈", "🥉"][i]} ${mention(t.id, t.name)} - ${Math.round(t.share * 100)}%`),
      "", "🎒 У вас:", ...KINDS3.map((k) => `• ${KIND[k].e} ${fmt(stock(p, k))}`),
      "", `Один герой даёт не больше ${Math.round(BUILD.cap * 100)}% каждого припаса. Построим - всем строителям опыт, кристаллы и камень, имена останутся в летописи.`,
    ];
    const rows: Button[][] = KINDS3.map((k) =>
      KIND[k].steps.filter((n, i) => room(k) > 0 && stock(p, k) >= n && (i === 0 || room(k) > KIND[k].steps[0]))
        .map((n) => btn.cb(`${KIND[k].e} ${fmt(n)}`, this.c.pl({ a: "bdG", k, n }, o), "primary")));
    rows.push([
      ...(st.pend.length ? [btn.cb("🎁 Награда", this.c.pl({ a: "bdC" }, o), "positive")] : []),
      ...(st.done ? [btn.cb(`📜 Уже ${st.done}`, this.c.pl({ a: "bdL" }, o))] : []),
    ]);
    return { text: lines.join("\n"), kb: inline(rows.filter((r) => r.length)) };
  }

  async give(u: number, k: Kind, n: number, o?: number): Promise<View> {
    if (!KIND[k] || !KIND[k].steps.includes(n)) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    await this.state(u);
    await this.c.mutate(u, (p) => {
      if (stock(p, k) < n) throw new GameError(`Не хватает: ${KIND[k].e} ${fmt(stock(p, k))} из ${fmt(n)}.`);
      put(p, k, -n);
    });
    let r;
    try {
      r = await this.c.store.buildGive(u, k, n, BUILD.cap);
    } catch (e) {
      await this.c.mutate(u, (p) => put(p, k, n)); // не приняли - вернуть
      throw e;
    }
    const back = n - r.took;
    let p = back > 0 ? (await this.c.mutate(u, (q) => put(q, k, back))).p : (await this.c.store.getPlayer(u))!;
    const pre = [`Принято: ${fmt(r.took)} ${KIND[k].e}${back > 0 ? `, лишнее вернулось: ${fmt(back)}` : ""}`];
    if (r.done) {
      const d = buildingAt(r.key);
      pre.push("", `🎉 Построено: ${d.e} ${d.name}!`, d.done);
      const all = await Promise.all((r.people ?? []).filter((x) => x !== u).map((x) => this.c.store.getPlayer(x)));
      const ids = all.filter((x): x is Player => !!x && !x.data.noN && !x.data.nb).map((x) => x.id);
      await sendTo(this.c.vk, this.c.store, ids, `🏗 Построено: ${d.e} ${d.name}!\n${d.done}\n\nВы среди строителей. Награда ждёт: «стройка».\n\nОтключить напоминания: «уведомления выкл».`)
        .catch((e) => console.error("build", e));
      p = (await this.c.store.getPlayer(u))!;
    }
    return { ...(await this.view(p, o, pre)), snack: r.done ? "Построено! Заберите награду" : `Принято: ${fmt(r.took)} ${KIND[k].e}` };
  }

  async claim(u: number, o?: number): Promise<View> {
    const { pend } = await this.c.store.buildState(u);
    if (!pend.length) throw new GameError("Наград пока нет.");
    const { p, r } = await this.c.mutate(u, (p) => pend.flatMap((x) => buildPrize(p, x)));
    await this.c.store.buildClaimed(u, pend.map((x) => x.id)).catch((e) => console.error("build claim", e));
    return { ...(await this.view(p, o, r.length ? ["🎁 Награда строителю", ...r] : ["Награда уже получена."])), snack: r.length ? "Награда получена!" : "Уже получено" };
  }

  async list(page = 0, o?: number): Promise<View> {
    const per = 4, pg = Math.max(0, Number.isFinite(page) ? page : 0), l = await this.c.store.buildList(per, pg * per);
    const lines = ["📜 Построено вместе", "", `🏗 Всего: ${l.total}`, ""];
    if (!l.list.length) lines.push("Пока ничего. Первая стройка уже идёт.");
    for (const x of l.list) {
      const d = buildingAt(x.key);
      lines.push(`${d.e} ${d.name}`, `      ${new Date(Date.parse(x.done_at) + 3 * 3_600_000).toLocaleDateString("ru-RU", { timeZone: "UTC" })}, ${x.people} ${plural(x.people, "строитель", "строителя", "строителей")}`,
        ...x.top.map((t) => `      👷 ${t.name} (ID ${t.num ?? "?"})`), "");
    }
    const nav: Button[] = [];
    if (pg > 0) nav.push(btn.cb("◀ Новее", this.c.pl({ a: "bdL", pg: pg - 1 }, o)));
    if ((pg + 1) * per < l.total) nav.push(btn.cb("Старее ▶", this.c.pl({ a: "bdL", pg: pg + 1 }, o)));
    return { text: lines.join("\n").trimEnd(), kb: inline([[btn.cb("🏗 К стройке", this.c.pl({ a: "bd" }, o), "primary")], ...(nav.length ? [nav] : [])]) };
  }
}
