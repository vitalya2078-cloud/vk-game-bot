// Экраны мета-игры: задания дня, достижения и титулы, таланты, питомцы, летопись, арена,
// мировой босс, рынок, приглашения. Правила - в progress.ts / world.ts, хранение - store.ts.

import { focusLine } from "./weekfocus.ts";
import { arenaLeague, LEAGUES, lgAdd } from "./trakt.ts";
import { lwKeep } from "./saga.ts";
import { fateOpen, friendLines } from "./road.ts";
import { bragBtn } from "./brag.ts";
import { byName, plural, RIFT, RIFTS } from "./foes.ts";
import { BALANCE, CLASSES, LOCATIONS, RARITIES, SLOT_INFO, Slot } from "./content.ts";
import { duelSim, STANCE, STANCES, stanceEdge, stanceHabit, stancePick, free, GameError, invMax, Item, paidToday, Player, power, Rng, sellPrice, upMult } from "./engine.ts";
import {
  AchDef, ACHIEVEMENTS, ARENA, CHAPTERS, MARKET, QUESTS, CHAT_ALIVE, CHAT_INVITE, CHAT_START, REFERRAL, TALENT_RESET_GEMS, TALENT_TIERS, WB, WORLD_BOSSES,
} from "./meta.ts";
import {
  arenaLeft, arenaRating, arenaReward, arenaUse, availableTitles, chooseTalent, claimQuest, eloDelta, ensureQuests,
  openTalentTier, QUEST_BONUS_GEMS, questProgress, dealReward, resetTalents, setTitle, titleOf,
} from "./progress.ts";
import type { Store, WbRow, WbState } from "./store.ts";
import { bar, btn, Button, fmt, inline, pager, Keyboard, mention, Payload, VkApi } from "./vk.ts";
import { applyWbReward, bossAbout, bossDef, finalizeBosses, hitsOf, nyGate, nyGateLine, nyShut, sendTo, wbDamage } from "./world.ts";
import { EXTRA_TITLES } from "./meta2.ts";
import type { View } from "./bot.ts";

export interface Ctx {
  store: Store;
  vk: VkApi;
  rng: Rng;
  now: () => number;
  mutate<R>(id: number, fn: (p: Player) => R): Promise<{ p: Player; r: R; ach: AchDef[] }>;
  pl(p: Payload, o?: number): Payload;
  itemLine(it: Item): string;
  attachment(key: string): string | undefined;
  groupId(): Promise<number>;
}

/** Строки о новых достижениях. */
export function achLines(ach: AchDef[]): string[] {
  if (!ach.length) return [];
  const out = ach.flatMap((a) => [`🏅 Достижение «${a.name}»`, `   ${a.about}`, ...(a.gems ? [`   +${a.gems} 💎`] : [])]);
  if (ach.some((a) => a.title)) out.push("🎖 Новый титул! Выбрать: «титулы».");
  return ["", ...out];
}

const SLOT_CODES: Record<string, Slot | null> = { "-": null, w: "weapon", o: "offhand", a: "armor", g: "gloves", b: "boots", m: "amulet" };
const SLOT_NEXT: Record<string, string> = { "-": "w", w: "o", o: "a", a: "g", g: "b", b: "m", m: "-" };
const SLOT_LABEL: Record<string, string> = { "-": "все", w: "🗡 оружие", o: "🔰 вторая рука", a: "🥋 броня", g: "🧤 перчатки", b: "🥾 обувь", m: "📿 амулеты" };

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** Куда идти за заданием. */
const QUEST_GO: Record<string, [string, { a: string } & Record<string, string | number>]> = {
  kills: ["🗺 Земли", { a: "map" }], bosses: ["👑 К боссу", { a: "map" }], forge: ["⚒ Кузница", { a: "forge" }], gather: ["⛏ Промысел", { a: "gather" }],
  craft: ["⚗ Варка", { a: "alch" }], dice: ["🎲 Таверна", { a: "gm" }], fish: ["🎣 Рыбалка", { a: "fsh" }], combo: ["🔥 Умения", { a: "sk" }], trial: ["🗼 Башня", { a: "tri" }], arena: ["🏟 Арена", { a: "arena" }],
  riddle: ["🧩 Загадка", { a: "rdl" }], guest: ["🍲 Харчевня", { a: "inn" }], flower: ["🌻 Сад", { a: "fw" }],
};

/** Кнопка главной: сколько дел дня сделано. */
export const todayLabel = (p: Player, now: number): string => {
  const l = ensureQuests({ ...p, data: { ...p.data } }, now).list; // вчерашний счёт и пустой список не показываем
  return `🧭 Сегодня: ${l.filter((q) => q.done || questProgress(p, q) >= q.need).length} из ${l.length}`;
};

export class Features {
  constructor(private c: Ctx) {}

  private back(o?: number): Button[] {
    return [btn.cb("👤 Герой", this.c.pl({ a: "hero" }, o)), btn.cb("🗺 Земли", this.c.pl({ a: "map" }, o), "primary")];
  }

  // ================= задания дня =================

  async quests(u: number, o?: number, prefix: string[] = []): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => ensureQuests(p, this.c.now()));
    return this.questsView(p, o, prefix);
  }

  questsView(p: Player, o?: number, prefix: string[] = []): View {
    const qs = p.data.q!;
    const rw = dealReward(p.level), day = new Date(`${qs.day}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
    const lines = [...prefix, ...(prefix.length ? [""] : []), `🧭 Сегодня, ${day}`, focusLine(this.c.now()), ""];
    let ready = 0;
    const todo: Button[] = [];
    qs.list.forEach((q) => {
      const def = QUESTS.find((x) => x.id === q.id);
      if (!def) return;
      const n = questProgress(p, q);
      const mark = q.done ? "✅" : n >= q.need ? "🎁" : "⬜";
      lines.push(`${mark} ${def.text(q.need)}`, `      ${bar(n, q.need, 8)} ${n}/${q.need}`);
      if (!q.done && n >= q.need) ready++;
      const go = QUEST_GO[def.counter];
      if (n < q.need && go) todo.push(btn.cb(go[0], this.c.pl(go[1], o), "primary"));
    });
    const done = qs.list.filter((q) => q.done).length;
    lines.push("", "Награда за каждое дело:", `      ${fmt(rw.gold)} 🪙`, `      ${fmt(rw.xp)} ✨`, `За все дела: +${QUEST_BONUS_GEMS} 💎${qs.bonus ? " ✅" : ""}`, "", done === qs.list.length ? "🌙 На сегодня всё. Новые дела придут в полночь по Москве." : "Кнопка ведёт прямо к делу.");
    const rows: Button[][] = [];
    for (let i = 0; i < todo.length; i += 2) rows.push(todo.slice(i, i + 2));
    return {
      text: lines.join("\n"),
      kb: inline([...(ready ? [[btn.cb(ready > 1 ? "🎁 Забрать всё" : "🎁 Забрать награду", this.c.pl({ a: "rw" }, o), "positive")]] : []), ...rows, [btn.cb("🧭 Что дальше", this.c.pl({ a: "nx" }, o)), btn.cb("🏠 Главная", this.c.pl({ a: "home" }, o))]]),
    };
  }

  async questClaim(u: number, i: number, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => claimQuest(p, i, this.c.now()));
    const pre = [`✅ Выполнено: ${r.text}`, `• +${fmt(r.gold)} 🪙`, `• +${fmt(r.xp)} ✨`, ...(r.gems ? [`• +${r.gems} 💎 за все задания!`] : [])];
    if (r.levelUps) pre.push(`🎉 Новый уровень: ${p.level}!`);
    pre.push(...achLines(ach));
    return { ...this.questsView(p, o, pre), snack: `+${r.gold} 🪙` };
  }

  // ================= достижения и титулы =================

  achievements(p: Player, o?: number, page = 0): View {
    const per = 9;
    const pages = Math.ceil(ACHIEVEMENTS.length / per);
    page = Math.max(0, Math.min(pages - 1, Number.isFinite(page) ? page : 0));
    const have = new Set(p.data.ach ?? []);
    const lines = [
      `🏅 Достижения: ${have.size}/${ACHIEVEMENTS.length}`,
      ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []),
      "",
      ...ACHIEVEMENTS.slice(page * per, page * per + per).map((a) =>
        [`${have.has(a.id) ? "✅" : "▫"} ${a.name} - ${a.about}`, ...(a.title || a.gems ? [`      ${[a.title ? `🎖 «${a.title}»` : "", a.gems ? `${a.gems} 💎` : ""].filter(Boolean).join("   ")}`] : [])].join("\n")),
    ];
    return { text: lines.join("\n"), kb: inline([pager(page, pages, (pg) => this.c.pl({ a: "ach", pg }, o)), [btn.cb("🎖 Титулы", this.c.pl({ a: "ttl" }, o), "primary")], this.back(o)]) };
  }

  titles(p: Player, o?: number, prefix: string[] = []): View {
    const list = availableTitles(p);
    const cur = titleOf(p);
    const lines = [...prefix, ...(prefix.length ? [""] : []), "🎖 Титулы", `Сейчас: ${cur ? `«${cur}»` : "без титула"}`, ""];
    if (!list.length) lines.push("Титулов пока нет. Их дают достижения и места в сезоне.");
    else lines.push(...list.map(([, t], i) => `${i + 1}. ${t}`), "", "Титул виден в профиле и в топе. Выбрать: кнопкой или «титул 3».");
    const btns = list.slice(0, 7).map(([code], i) => btn.cb(`${i + 1}`, this.c.pl({ a: "ts", c: code }, o), "primary"));
    const rows: Button[][] = [btns.slice(0, 4), btns.slice(4, 7)];
    rows.push([...(cur ? [btn.cb("✖ Снять", this.c.pl({ a: "ts", c: "-" }, o))] : []), btn.cb("🏅 Достижения", this.c.pl({ a: "ach" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async setTitle(u: number, code: string, o?: number): Promise<View> {
    const { p, r } = await this.c.mutate(u, (p) => setTitle(p, code));
    return { ...this.titles(p, o, [r ? `🎖 Теперь вы - «${r}»` : "Титул снят."]), snack: r ? `Титул: ${r}` : "Титул снят" };
  }

  async titleByNumber(u: number, n: number, o?: number): Promise<View> {
    const p = await this.c.store.getPlayer(u);
    if (!p) throw new GameError("Сначала нужен герой: напишите мне «начать», это минута.");
    const t = availableTitles(p)[n - 1];
    if (!t) return this.titles(p, o, ["Такого номера нет."]);
    return this.setTitle(u, t[0], o);
  }

  // ================= таланты =================

  talents(p: Player, o?: number, prefix: string[] = []): View {
    const tal = p.data.tal ?? [];
    const open = openTalentTier(p);
    const lines = [...prefix, ...(prefix.length ? [""] : []), "🌟 Таланты", "На каждой ступени - выбор одного из двух. Таланты 12, 35 и 60 уровней меняют сам бой, когда дерётесь вы, а не автобой.", ""];
    TALENT_TIERS.forEach((t, i) => {
      const chosen = t.opts.find((x) => tal.includes(x.id));
      if (chosen) lines.push(`✅ ${t.level} ур.: ${chosen.name} - ${chosen.about}`);
      else if (i === open) lines.push(`❗ ${t.level} ур.: выберите`, ...t.opts.map((x) => `      ${x.name} - ${x.about}`));
      else lines.push(`🔒 ${t.level} ур.: ${t.opts.map((x) => x.name).join(" или ")}`);
    });
    const rows: Button[][] = [];
    if (open !== null) rows.push(TALENT_TIERS[open].opts.map((x) => btn.cb(x.name, this.c.pl({ a: "tp", t: x.id }, o), "positive")));
    if (tal.length) {
      lines.push("", `Сброс всех талантов: ${TALENT_RESET_GEMS} 💎`);
      rows.push([btn.cb(`♻ Сбросить · ${TALENT_RESET_GEMS} 💎`, this.c.pl({ a: "tr" }, o), "negative")]);
    }
    rows.push(this.back(o));
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async talentPick(u: number, id: string, o?: number): Promise<View> {
    const { p, r, ach } = await this.c.mutate(u, (p) => chooseTalent(p, id));
    return { ...this.talents(p, o, [`🌟 Изучен талант «${r}»!`, ...achLines(ach)]), snack: `Талант: ${r}` };
  }

  async talentReset(u: number, o?: number): Promise<View> {
    const { p } = await this.c.mutate(u, (p) => resetTalents(p));
    return { ...this.talents(p, o, ["♻ Таланты сброшены - выбирайте заново."]), snack: "Таланты сброшены" };
  }

  // ================= летопись =================

  /** Летопись по 6 глав на странице: пролог и I-V, затем VI-X. */
  story(p: Player, o?: number, page?: number): View {
    const open = this.openChapters(p);
    const per = 6;
    const pages = Math.ceil(CHAPTERS.length / per);
    // по умолчанию - страница последней открытой главы
    const pg = Math.max(0, Math.min(pages - 1, page ?? Math.floor(Math.max(...open) / per)));
    const lines = ["📖 Летопись Эльтара", "Главы открываются после первой победы над боссом каждой земли.", ""];
    const btns: Button[] = [];
    CHAPTERS.forEach((ch, i) => {
      if (Math.floor(i / per) !== pg) return;
      if (open.has(i)) {
        lines.push(`📖 ${ch.title}`);
        btns.push(btn.cb(i === 0 ? "Пролог" : `Глава ${ROMAN[i]}`, this.c.pl({ a: "ch", i }, o), "primary"));
      } else {
        const loc = LOCATIONS.find((l) => l.boss.key === ch.boss);
        lines.push(`🔒 ${ch.title.split(".")[0]}`, `      откроет победа над: ${loc ? `${loc.boss.emoji} ${loc.boss.name}` : "?"}`);
      }
    });
    lines.push("", `Открыто глав: ${open.size}/${CHAPTERS.length}`, ...friendLines(p));
    const nav: Button[] = [];
    if (pg > 0) nav.push(btn.cb("◀ Ранние главы", this.c.pl({ a: "story", pg: pg - 1 }, o)));
    if (pg < pages - 1) nav.push(btn.cb("Дальше ▶", this.c.pl({ a: "story", pg: pg + 1 }, o)));
    return { text: lines.join("\n"), kb: inline([btns.slice(0, 2), btns.slice(2, 4), btns.slice(4, 6), nav, [btn.cb("🌋 Переломы земель", this.c.pl({ a: "rf" }, o))], this.back(o)]) };
  }

  /** Переломы: новые правила знакомых земель, их стражи и страницы летописи. */
  rifts(p: Player, o?: number, page?: number): View {
    const r = page ? RIFTS.find((x) => x.land === page && p.data.rf?.[x.land]?.g) : undefined;
    if (r) return { text: [`${r.emoji} ${r.title}`, "", r.text].join("\n"), kb: inline([[btn.cb("🌋 Все переломы", this.c.pl({ a: "rf" }, o))]]), photo: this.c.attachment(`loc_${r.land}`) };
    const lines = ["🌋 Переломы земель", `Герой растёт, и знакомая земля меняет правила. В ней +${Math.round(RIFT.xp * 100)}% опыта, а после ${RIFT.wins} побед выходит страж.`, ""];
    const btns: Button[] = [];
    for (const x of RIFTS) {
      const land = LOCATIONS.find((l) => l.id === x.land)!, st = p.data.rf?.[x.land];
      lines.push(`${x.emoji} ${x.name}: ${land.name}`);
      if (p.level < x.level) lines.push(`      🔒 с ${x.level} уровня`);
      else {
        lines.push(`      ${x.rule}`, st?.g ? `      ✅ страж побеждён: ${x.guard.name}` : `      👣 до стража: ${Math.min(st?.n ?? 0, RIFT.wins)}/${RIFT.wins} побед`);
        if (st?.g) btns.push(btn.cb(`📖 ${x.short}`, this.c.pl({ a: "rf", l: x.land }, o), "primary"));
      }
    }
    lines.push("", "В автобое правила переломов не действуют.");
    return { text: lines.join("\n"), kb: inline([btns.slice(0, 2), btns.slice(2, 4)]) };
  }

  openChapters(p: Player): Set<number> {
    const s = new Set<number>([0]);
    CHAPTERS.forEach((ch, i) => {
      if (ch.boss && (p.data.bk?.[ch.boss] ?? 0) > 0) s.add(i);
    });
    return s;
  }

  chapter(p: Player, i: number, o?: number): View {
    if (!this.openChapters(p).has(i)) throw new GameError("Эта глава ещё закрыта.");
    const ch = CHAPTERS[i];
    const nav: Button[] = [btn.cb("📖 Все главы", this.c.pl({ a: "story", pg: Math.floor(i / 6) }, o))];
    if (fateOpen(p) === i) nav.push(btn.cb("⚖ Решение", this.c.pl({ a: "fate", c: i }, o), "positive"));
    if (this.openChapters(p).has(i + 1)) nav.push(btn.cb("Дальше ▶", this.c.pl({ a: "ch", i: i + 1 }, o), "primary"));
    return { text: `📖 ${ch.title}\n\n${ch.text}`, kb: inline([nav]), photo: ch.boss ? this.c.attachment(`boss_${ch.boss}`) : undefined };
  }

  // ================= арена =================

  async arena(p: Player, o?: number, prefix: string[] = []): Promise<View> {
    const now = this.c.now();
    if (p.level < ARENA.minLevel) {
      return { text: `🏟 Арена открывается с ${ARENA.minLevel} уровня. Пока - в поход!`, kb: inline([this.back(o)]) };
    }
    const rating = arenaRating(p);
    const left = arenaLeft(p, now);
    const all = await this.c.store.arenaPick(p.id, rating, ARENA.minLevel, 30);
    // сначала ровня: своя лига и близкий уровень; мало таких - берём ближайших по рейтингу
    const even = all.filter((f) => arenaLeague(arenaRating(f)) === arenaLeague(rating) && f.level >= p.level / 1.4 - 3 && f.level <= p.level * 1.4 + 3);
    const pool = even.length >= 3 ? even.slice(0, 12) : [...even, ...all.filter((f) => !even.includes(f))].slice(0, 3);
    const foes: Player[] = [];
    const copy = [...pool];
    while (foes.length < 3 && copy.length) foes.push(copy.splice(Math.floor(this.c.rng() * copy.length), 1)[0]);
    const lines = [
      ...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : []),
      "🏟 Арена Эльтара",
      "Трибуны гудят. Против вас выйдет отражение чужого героя, ждать соперника не нужно.",
      "",
      `⭐ Ваш рейтинг: ${rating}`,
      `${LEAGUES[arenaLeague(rating)].e} ${LEAGUES[arenaLeague(rating)].n} лига`,
      `🎟 Попыток сегодня: ${left}/${ARENA.perDay}`,
      `Победа: +${arenaReward(p.level)} 🪙 и рейтинг.`,
      "",
    ];
    if (!foes.length) lines.push("Соперников пока нет: позовите друзей в игру!");
    foes.forEach((f, i) => lines.push(`${i + 1}. ${CLASSES[f.cls].emoji} ${mention(f.id, f.name)}, ${f.level} ур.`, `      💪 сила ${fmt(power(f))}   ⭐ рейтинг ${arenaRating(f)}`));
    const rows: Button[][] = [];
    if (left > 0 && foes.length) rows.push(foes.map((f, i) => btn.cb(`⚔ ${i + 1}`, this.c.pl({ a: "arF", t: f.id }, o), "primary")));
    rows.push([btn.cb("🔄 Другие", this.c.pl({ a: "arena" }, o)), btn.cb("🏆 Топ арены", this.c.pl({ a: "top", t: "arena" }, o))]);
    if (o === undefined) rows.push([btn.cb("🤺 Дуэль с другом", { a: "dlF" })]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  /** Перед боем: повадка соперника и выбор тактики. Попытка пока не тратится. */
  async arenaPlan(p: Player, target: number, o?: number): Promise<View> {
    if (target === p.id) throw new GameError("С собой не сразиться.");
    const foe = await this.c.store.getPlayer(target);
    if (!foe || foe.banned || foe.level < ARENA.minLevel) throw new GameError("Этот соперник недоступен.");
    const h = STANCES[stanceHabit(foe)];
    return {
      text: [
        `🏟 Против вас ${CLASSES[foe.cls].emoji} ${foe.name}, ${foe.level} ур.`, `💪 Сила ${fmt(power(foe))}, ваша ${fmt(power(p))}`, "",
        `👁 Трибуны шепчут: чаще всего начинает так - ${h.e} ${h.n}. Но бывает по-всякому.`, "",
        "Как начнёте бой?", ...STANCES.map((x) => `${x.e} ${x.n} ${x.t}`), "",
        "Угадаете - ваши удары сильнее, ошибётесь - слабее. Ваш выбор запомнят те, кто выйдет против вас.",
      ].join("\n"),
      kb: inline([STANCES.map((x, k) => btn.cb(`${x.e} ${x.n}`, this.c.pl({ a: "arF", t: target, k }, o), "primary")), [btn.cb("◀ Арена", this.c.pl({ a: "arena" }, o))]]),
    };
  }

  async arenaFight(u: number, target: number, k: number, o?: number): Promise<View> {
    if (!STANCES[k]) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (target === u) throw new GameError("С собой не сразиться.");
    const foe = await this.c.store.getPlayer(target);
    if (!foe || foe.banned || foe.level < ARENA.minLevel) throw new GameError("Этот соперник недоступен.");
    const foeR = arenaRating(foe);
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      if (p.data.battle) throw new GameError("Сначала закончите бой в походе.");
      arenaUse(p, this.c.now());
      lgAdd(p, this.c.now(), "a", 1);
      const myR = arenaRating(p);
      const his = stancePick(foe, this.c.rng), edge = stanceEdge(k, his) * STANCE.edge;
      p.data.at = k;
      const sim = duelSim(p, foe, this.c.rng, [1 + edge, 1 - edge]);
      const win = sim.winner === 0;
      const delta = win ? eloDelta(myR, foeR) : eloDelta(foeR, myR);
      p.data.ar = Math.max(0, myR + (win ? delta : -delta));
      p.data.c = { ...(p.data.c ?? {}), arena: (p.data.c?.arena ?? 0) + 1 };
      let gold = 0;
      if (win) {
        gold = paidToday(p, "arena", BALANCE.paid.arena) ? arenaReward(p.level) : 0;
        p.gold += gold;
        p.data.c.arenaWin = (p.data.c.arenaWin ?? 0) + 1;
      }
      return { win, delta, gold, log: sim.log, his, edge };
    });
    await this.c.store.arenaAdjust(foe.id, r.win ? -r.delta : r.delta).catch((e) => console.error("arenaAdjust", e));
    const log = r.log.length > 6 ? [...r.log.slice(0, 2), "…", ...r.log.slice(-3)] : r.log;
    const pre = [
      `⚔ Арена: ${p.name} против ${foe.name}`,
      `${STANCES[k].e} ${STANCES[k].n} против ${STANCES[r.his].e} ${STANCES[r.his].n}: ${r.edge > 0 ? "вы угадали!" : r.edge < 0 ? "соперник вас перехитрил" : "равные начала"}`,
      "",
      ...log,
      "━━━━━━━━━━━━",
      ...(r.win ? ["🏆 Победа!", `• +${fmt(r.gold)} 🪙`, `• ⭐ рейтинг +${r.delta} → ${arenaRating(p)}`] : ["💢 Поражение.", `• ⭐ рейтинг −${r.delta} → ${arenaRating(p)}`]),
      ...achLines(ach),
    ];
    return { ...(await this.arena(p, o, pre)), snack: r.win ? "Победа на арене!" : "Поражение…" };
  }

  // ================= мировой босс =================

  async boss(p: Player, o?: number, prefix: string[] = []): Promise<View> {
    const st = await this.c.store.wbState(p.id);
    const pending = (await this.c.store.wbPending(p.id)).filter((x) => !(p.data.wbc ?? []).includes(x.boss));
    const lines = [...prefix, ...(prefix.length ? ["", "━━━━━━━━━━━━"] : [])];
    const rows: Button[][] = [];
    let photo: string | undefined;
    if (st?.active) {
      const def = bossDef(st.key);
      photo = this.c.attachment(def.img);
      lines.push(...this.bossLines(st, def.emoji, bossAbout(st.key, this.c.now()), free(p)));
      const left = free(p) ? 1 : hitsOf(st.key) - st.my_hits;
      if (left > 0 && nyGate(st, this.c.now())?.shut) rows.push([btn.cb("🔒 Часы замерли", this.c.pl({ a: "wb" }, o))]);
      else rows.push([
        left > 0 ? btn.cb(`⚔ Атаковать (−${WB.energy} ⚡)`, this.c.pl({ a: "wbH" }, o), "negative") : btn.cb("✅ Атаки кончились", this.c.pl({ a: "wb" }, o)),
        ...(left > 1 || free(p) ? [btn.cb("⚔ ×5", this.c.pl({ a: "wbH", n: 5 }, o), "negative")] : []),
        btn.cb("🔄", this.c.pl({ a: "wb" }, o)),
      ]);
    } else {
      lines.push("🐲 Мировой босс", "");
      if (st) lines.push(`Последний: ${st.name} - ${byName(st.name, st.killed ? "повержен" : "ушёл")}.`);
      lines.push(
        "Горизонт чист. Надолго ли?",
        "Новый босс придёт днём по Москве, раз в 2-3 дня. Я пришлю весть.",
        "Бить его будут все игроки сразу, награда каждому по вкладу.",
      );
    }
    if (pending.length) rows.push([btn.cb(`🎁 Забрать награду (${pending.length})`, this.c.pl({ a: "wbC" }, o), "positive")]);
    if (st) rows.push([btn.cb("📜 История", this.c.pl({ a: "wbL" }, o))]);
    rows.push(this.back(o));
    return { text: lines.join("\n"), kb: inline(rows), photo };
  }

  private bossLines(st: WbState, emoji: string, about: string, unl = false): string[] {
    const left = Math.max(0, Date.parse(st.ends_at) - this.c.now());
    const h = Math.floor(left / 3_600_000), m = Math.floor((left % 3_600_000) / 60_000);
    const pct = Math.max(0, Math.round((st.hp / st.max_hp) * 100)), gate = nyGate(st, this.c.now());
    return [
      `${emoji} МИРОВОЙ БОСС: ${st.name}`,
      about,
      "",
      `❤ ${bar(st.hp, st.max_hp, 12)} ${pct}%`,
      `${fmt(st.hp)} / ${fmt(st.max_hp)}`,
      ...(gate ? [nyGateLine(gate)] : []),
      `⏳ Уйдёт через ${h} ч ${m} мин`,
      `⚔ Сражаются: ${st.fighters}`,
      "",
      ...(st.top.length ? ["Лучшие:", ...st.top.map((t, i) => `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${mention(t.id, t.name)} - ${fmt(t.dmg)}`), ""] : []),
      st.my_dmg ? `Ваш вклад: ${fmt(st.my_dmg)} (место ${st.my_rank})` : "Вы ещё не вступали в бой.",
      ...(unl ? [`⚔ Ваши атаки: ${st.my_hits} (без лимита)`] : [`⚔ Ваши атаки: ${st.my_hits}/${hitsOf(st.key)}${st.my_hits >= hitsOf(st.key) ? " - вы сделали всё, что могли. Дальше дело за остальными." : ""}`]),
      "Удар считается по меркам вашего уровня: новичок и ветеран полезны одинаково. В одиночку босса не одолеть, зовите друзей.",
    ];
  }

  async bossHit(u: number, o?: number): Promise<View & { dealt: number; killed: boolean }> {
    const st = await this.c.store.wbState(u);
    if (!st?.active) throw new GameError("Мирового босса сейчас нет.");
    const me0 = await this.c.store.getPlayer(u);
    const unl = !!me0 && free(me0);
    const max = hitsOf(st.key);
    if (!unl && st.my_hits >= max) throw new GameError(`Ваши ${max} атак по этому боссу сделаны. Дальше бьют остальные.`);
    const gate = nyGate(st, this.c.now());
    if (gate?.shut) throw new GameError(nyShut(gate.when)); // энергию и атаку не тратим
    const { r } = await this.c.mutate(u, (p) => {
      if (p.data.battle) throw new GameError("Сначала закончите бой в походе.");
      if (p.data.energy < WB.energy) throw new GameError(`Нужно ${WB.energy} ⚡ энергии.`);
      p.data.energy -= WB.energy;
      p.data.c = { ...(p.data.c ?? {}), wb: (p.data.c?.wb ?? 0) + 1 };
      return wbDamage(p, this.c.rng);
    });
    let hit;
    try {
      hit = await this.c.store.wbHit(u, gate ? Math.min(r.share, st.hp - gate.floor) : r.share, unl ? 0 : max);
    } catch (e) {
      // босс ушёл между проверкой и ударом - вернуть энергию
      await this.c.mutate(u, (p) => {
        p.data.energy += WB.energy;
        p.data.c = { ...(p.data.c ?? {}), wb: Math.max(0, (p.data.c?.wb ?? 1) - 1) };
      });
      throw e;
    }
    const pre = [...r.lines, `💥 Урон: ${fmt(r.dmg)}`, `🎯 Вклад: −${fmt(hit.dealt)} ❤ боссу`];
    if (hit.killed_now) {
      pre.push("", "💀 ПОСЛЕДНИЙ УДАР! Победа добыта вашей рукой!");
      await finalizeBosses({ store: this.c.store, vk: this.c.vk, rng: this.c.rng, now: this.c.now }).catch((e) => console.error("finalize", e));
    }
    const p = (await this.c.store.getPlayer(u))!;
    return { ...(await this.boss(p, o, pre)), snack: hit.killed_now ? "Босс повержен!" : `−${hit.dealt} боссу`, dealt: hit.dealt, killed: hit.killed_now };
  }

  /** Несколько ударов подряд одной кнопкой: бьёт, пока есть энергия, попытки и сам босс. */
  async bossHits(u: number, n: number, o?: number): Promise<View> {
    let sum = 0, did = 0, last: View | null = null;
    for (let i = 0; i < Math.min(5, n); i++) {
      try {
        last = await this.bossHit(u, o);
      } catch (e) {
        if (!did || !(e instanceof GameError)) throw e;
        break;
      }
      did++;
      sum += Number(/−(\d+) боссу/.exec(last.snack ?? "")?.[1] ?? 0);
      if (!/боссу/.test(last.snack ?? "")) return last; // босс пал
    }
    return { ...last!, text: `⚔ Ударов подряд: ${did}, общий вклад: −${fmt(sum)} ❤\n\n${last!.text}`, snack: `Ударов: ${did}, −${fmt(sum)}` };
  }

  async bossClaim(u: number, o?: number): Promise<View> {
    const pending = await this.c.store.wbPending(u);
    if (!pending.length) throw new GameError("Наград нет.");
    const { p, r, ach } = await this.c.mutate(u, (p) => {
      const lines: string[] = [];
      const ids: number[] = [];
      const notes: Record<number, Record<string, unknown>> = {};
      for (const x of pending) {
        if ((p.data.wbc ?? []).includes(x.boss)) continue;
        notes[x.boss] = {};
        lines.push(`${x.killed ? "🏆" : "🌫"} ${x.name}`, ...applyWbReward(p, x.boss, x.reward, this.c.rng, notes[x.boss], this.c.now()), "");
        ids.push(x.boss);
      }
      return { lines, ids, notes };
    });
    await this.c.store.wbMarkClaimed(u, pending.map((x) => x.boss)).catch((e) => console.error("wbMark", e));
    for (const [b, note] of Object.entries(r.notes)) {
      if (Object.keys(note).length) await this.c.store.wbNote(Number(b), u, note).catch((e) => console.error("wbNote", e));
    }
    while (r.lines.at(-1) === "") r.lines.pop();
    const v = await this.boss(p, o, [...(r.lines.length ? r.lines : ["Награды уже получены."]), ...achLines(ach)]);
    const won = pending.find((x) => x.killed && r.ids.includes(x.boss)), key = won && WORLD_BOSSES.find((b) => b.name === won.name)?.key;
    const rows = (v.kb as Keyboard | undefined)?.buttons ?? [];
    return { ...v, ...(key && o === undefined && rows.length < 5 ? { kb: inline([[bragBtn("w", key)], ...rows]) } : {}), snack: "Награда получена!" };
  }

  // ================= история мировых боссов =================

  async bossHistory(p: Player, page = 0, o?: number): Promise<View> {
    const per = 4;
    const h = await this.c.store.wbHistory(per, page * per, p.id);
    const pages = Math.max(1, Math.ceil(h.total / per));
    const lines = ["📜 История мировых боссов", "", `🐲 Всего охот: ${h.total}`, ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []), ""];
    if (!h.list.length) lines.push("Охот ещё не было.");
    for (const b of h.list) {
      const def = bossDef(b.key);
      lines.push(
        `№${b.id} ${def.emoji} ${b.name}`,
        `   ${wbOutcome(b, this.c.now())}`,
        `   📅 ${mskDate(b.started_at)}`,
        ...(b.killed && b.ended_at ? [`   ⏱ Пал за ${span(Date.parse(b.started_at), Date.parse(b.ended_at))}`] : []),
        `   ⚔ Бойцов: ${b.fighters}`,
        ...(b.killer_name ? [`   🗡 Добил: ${b.killer_name}${b.killer_num ? ` (ID ${b.killer_num})` : ""}`] : []),
        ...(b.my_rank ? [`   🏅 Ваше место: ${b.my_rank}`] : []),
        "",
      );
    }
    const rows: Button[][] = [];
    const open = h.list.map((b) => btn.cb(`🔎 №${b.id} ${bossDef(b.key).emoji}`, this.c.pl({ a: "wbD", b: b.id }, o), "primary"));
    for (let i = 0; i < open.length; i += 2) rows.push(open.slice(i, i + 2));
    const nav: Button[] = [];
    if (page > 0) nav.push(btn.cb("◀ Новее", this.c.pl({ a: "wbL", pg: page - 1 }, o)));
    if (page + 1 < pages) nav.push(btn.cb("Старее ▶", this.c.pl({ a: "wbL", pg: page + 1 }, o)));
    if (nav.length) rows.push(nav);
    rows.push([btn.cb("🐲 Босс мира", this.c.pl({ a: "wb" }, o))]);
    return { text: lines.join("\n").trim(), kb: inline(rows) };
  }

  async bossFight(p: Player, id: number, page = 0, o?: number): Promise<View> {
    const per = 6;
    const b = await this.c.store.wbDetail(id, p.id, per, page * per);
    if (!b) throw new GameError("Такой охоты не было.");
    const def = bossDef(b.key);
    const pages = Math.max(1, Math.ceil(b.fighters / per));
    const total = b.dmg || 1;
    const end = b.ended_at ? Date.parse(b.ended_at) : null;
    const lines = [
      `${def.emoji} ${b.name}`,
      `Охота №${b.id}`,
      "",
      wbOutcome(b, this.c.now()),
      `📅 Начало: ${mskDate(b.started_at)}`,
      end ? `🏁 Конец: ${mskDate(b.ended_at!)}` : `⏳ Уйдёт: ${mskDate(b.ends_at)}`,
      ...(end ? [`⏱ Длилась: ${span(Date.parse(b.started_at), end)}`] : []),
      "",
      "📊 Итоги",
      `❤ Здоровье: ${fmt(b.max_hp)}`,
      ...(b.hp > 0 ? [`🩸 Осталось: ${fmt(b.hp)} (${Math.round((b.hp / b.max_hp) * 100)}%)`] : []),
      `💥 Урон всего: ${fmt(b.dmg)}`,
      `⚔ Бойцов: ${b.fighters}`,
      `👊 Атак всего: ${fmt(b.hits)}`,
      ...(b.killer_name ? [`🗡 Последний удар: ${b.killer_name}${b.killer_num ? ` (ID ${b.killer_num})` : ""}`] : []),
      "",
      `🏅 Бойцы${pages > 1 ? ` (страница ${page + 1} из ${pages})` : ""}`,
    ];
    if (!b.rows.length) lines.push("Никто не вступил в бой.");
    for (const r of b.rows) lines.push("", ...fighterLines(r, total, r.id === p.id));
    if (b.me && !b.rows.some((r) => r.id === p.id)) lines.push("", "━━━━━━━━━━━━", "Вы:", ...fighterLines({ ...b.me, name: p.name, num: p.num ?? null, cls: p.cls, level: p.level }, total, true));
    const rows: Button[][] = [];
    const nav: Button[] = [];
    if (page > 0) nav.push(btn.cb("◀ Выше", this.c.pl({ a: "wbD", b: id, pg: page - 1 }, o)));
    if (page + 1 < pages) nav.push(btn.cb("Ниже ▶", this.c.pl({ a: "wbD", b: id, pg: page + 1 }, o)));
    if (nav.length) rows.push(nav);
    rows.push([btn.cb("📜 История", this.c.pl({ a: "wbL" }, o)), btn.cb("🐲 Босс мира", this.c.pl({ a: "wb" }, o))]);
    return { text: lines.join("\n").slice(0, 3900), kb: inline(rows) };
  }

  // ================= рынок =================

  async market(p: Player, o?: number, slot = "-", page = 0, prefix: string[] = []): Promise<View> {
    if (!Object.hasOwn(SLOT_CODES, slot)) slot = "-";
    page = Math.max(0, Number.isFinite(page) ? page : 0);
    const r = await this.c.store.marketPage(SLOT_CODES[slot], page * MARKET.page, MARKET.page);
    const pages = Math.max(1, Math.ceil(r.total / MARKET.page));
    const lines = [
      ...prefix, ...(prefix.length ? [""] : []),
      "⚖ Рынок Эльтара",
      "Вещи от игроков.",
      `👁 Показ: ${SLOT_LABEL[slot]}`,
      `📦 Лотов: ${r.total}`,
      ...(pages > 1 ? [`📄 Страница ${page + 1} из ${pages}`] : []),
      `Продать свою вещь: сумка → вещь → «На рынок». Комиссия ${Math.round(MARKET.fee * 100)}%.`,
      "",
      ...(r.lots.length
        ? r.lots.map((l, i) => `${i + 1}. ${SLOT_INFO[l.item.slot].emoji} ${this.c.itemLine(l.item)}\n      📏 ${l.item.ilvl} ур.   💰 ${fmt(l.price)} 🪙\n      👤 ${l.name}`)
        : ["Пока пусто. Будьте первым продавцом!"]),
      "",
      `У вас: 🪙 ${fmt(p.gold)}`,
    ];
    const rows: Button[][] = [r.lots.map((l, i) => btn.cb(`${i + 1}`, this.c.pl({ a: "lot", i: l.id }, o)))];
    rows.push(pager(page, pages, (pg) => this.c.pl({ a: "mkt", s: slot, pg }, o)), [btn.cb(`Показать: ${SLOT_LABEL[SLOT_NEXT[slot]]}`, this.c.pl({ a: "mkt", s: SLOT_NEXT[slot] }, o))]);
    rows.push([btn.cb("📦 Мои лоты", this.c.pl({ a: "my" }, o)), btn.cb("🔨 Аукцион", this.c.pl({ a: "auc" }, o))]);
    return { text: lines.join("\n"), kb: inline(rows) };
  }

  async lotView(p: Player, id: number, o?: number): Promise<View> {
    const l = await this.c.store.marketLot(id);
    if (!l || l.status !== "open") return { ...(await this.market(p, o)), snack: "Лот уже продан или снят." };
    const it = l.item;
    const worn = p.data.eq[it.slot];
    const m = upMult(it), wm = worn ? upMult(worn) : 1;
    const diff = (k: "atk" | "def" | "hp" | "crit", e: string) => {
      const d = Math.round(it[k] * m - (worn ? worn[k] * wm : 0));
      return d ? `${e}${d > 0 ? "+" : ""}${d}` : "";
    };
    const cmp = [diff("atk", "⚔"), diff("def", "🛡"), diff("hp", "❤"), diff("crit", "🎯")].filter(Boolean).join(" ");
    const mine = l.seller === p.id;
    const text = [
      `⚖ Лот №${l.id}`,
      `${SLOT_INFO[it.slot].emoji} ${this.c.itemLine(it)}`,
      `💠 Редкость: ${RARITIES[it.rarity].name}`,
      `📏 Уровень предмета: ${it.ilvl}`,
      `Продавец: ${mention(l.seller, l.name)}`,
      "",
      `Надето у вас: ${worn ? this.c.itemLine(worn) : "ничего"}`,
      cmp ? `Если надеть: ${cmp}` : "Разницы почти нет.",
      "",
      `💰 Цена: ${fmt(l.price)} 🪙`,
      `🪙 У вас: ${fmt(p.gold)}`,
    ].join("\n");
    const row: Button[] = mine
      ? [btn.cb("✖ Снять с продажи", this.c.pl({ a: "cnl", i: l.id }, o), "negative")]
      : [btn.cb(`💰 Купить · ${fmt(l.price)}`, this.c.pl({ a: "buy", i: l.id }, o), "positive")];
    return { text, kb: inline([row, [btn.cb("◀ К рынку", this.c.pl({ a: "mkt" }, o))]]) };
  }

  async lotBuy(u: number, id: number, o?: number): Promise<View> {
    const r = await this.c.store.marketBuy(u, id, invMax((await this.c.store.getPlayer(u))!), MARKET.fee);
    const seller = await this.c.store.getPlayer(r.seller);
    if (seller && !seller.data.noN && !seller.data.nb) {
      await sendTo(this.c.vk, this.c.store, [seller.id], `⚖ Ваш лот продан: ${r.item.name} за ${fmt(r.price)} 🪙.\nВам: +${fmt(r.pay)} 🪙 (комиссия рынка ${Math.round(MARKET.fee * 100)}%).`);
    }
    const p = (await this.c.store.getPlayer(u))!;
    return { ...(await this.market(p, o, "-", 0, [`✅ Куплено: ${this.c.itemLine(r.item)} за ${fmt(r.price)} 🪙. Вещь в сумке.`])), snack: "Покупка в сумке!" };
  }

  sellMenu(p: Player, itemId: number, o?: number): View {
    const it = p.data.inv.find((x) => x.id === itemId);
    if (!it) throw new GameError("Этой вещи уже нет в сумке.");
    lwKeep(it);
    const base = sellPrice(it);
    const mults = [2, 4, 8, 15, 30];
    const text = [
      `🏷 На рынок: ${this.c.itemLine(it)}`,
      `Лавка дала бы ${fmt(base)} 🪙. На рынке цену назначаете вы.`,
      `Комиссия при продаже ${Math.round(MARKET.fee * 100)}%. Лотов на одного - до ${MARKET.maxLots}.`,
      "",
      "Выберите цену:",
    ].join("\n");
    const btns = mults.map((k) => btn.cb(`${fmt(base * k)} 🪙`, this.c.pl({ a: "slp", i: it.id, m: k }, o), "primary"));
    return { text, kb: inline([btns.slice(0, 3), btns.slice(3), [btn.cb("🔨 На аукцион", this.c.pl({ a: "auS", i: it.id }, o)), btn.cb("◀ К вещи", this.c.pl({ a: "it", i: it.id }, o))]]) };
  }

  async sellList(u: number, itemId: number, mult: number, o?: number): Promise<View> {
    if (![2, 4, 8, 15, 30].includes(mult)) throw new GameError("Такая цена не подойдёт. Нужно целое число больше нуля.");
    const p0 = await this.c.store.getPlayer(u);
    const it = p0?.data.inv.find((x) => x.id === itemId);
    if (!p0 || !it) throw new GameError("Этой вещи уже нет в сумке.");
    if (p0.data.battle) throw new GameError("Сначала закончите бой.");
    lwKeep(it);
    const price = Math.min(MARKET.maxPrice, Math.max(MARKET.minPrice, sellPrice(it) * mult));
    await this.c.store.marketList(u, itemId, price, free((await this.c.store.getPlayer(u))!) ? 1000 : MARKET.maxLots);
    const p = (await this.c.store.getPlayer(u))!;
    return { ...(await this.myLots(p, o, [`🏷 Выставлено: ${this.c.itemLine(it)} за ${fmt(price)} 🪙`])), snack: "Лот выставлен!" };
  }

  async myLots(p: Player, o?: number, prefix: string[] = []): Promise<View> {
    const lots = await this.c.store.marketMine(p.id);
    const lines = [...prefix, ...(prefix.length ? [""] : []), `📦 Мои лоты: ${lots.length}/${MARKET.maxLots}`, ""];
    if (!lots.length) lines.push("Лотов нет. Выставить: сумка → вещь → «На рынок».");
    lots.forEach((l, i) => lines.push(`${i + 1}. ${this.c.itemLine(l.item)} - ${fmt(l.price)} 🪙`));
    if (lots.length) lines.push("", "Снять лот: кнопка с его номером (вещь вернётся в сумку).");
    const btns = lots.map((l, i) => btn.cb(`✖ ${i + 1}`, this.c.pl({ a: "cnl", i: l.id }, o), "negative"));
    return { text: lines.join("\n"), kb: inline([btns, [btn.cb("⚖ Рынок", this.c.pl({ a: "mkt" }, o)), btn.cb("🎒 Сумка", this.c.pl({ a: "bag" }, o))]]) };
  }

  async lotCancel(u: number, id: number, o?: number): Promise<View> {
    const r = await this.c.store.marketCancel(u, id, invMax((await this.c.store.getPlayer(u))!));
    const p = (await this.c.store.getPlayer(u))!;
    return { ...(await this.myLots(p, o, [`↩ Снято с продажи: ${r.item.name}. Вещь в сумке.`])), snack: "Лот снят" };
  }

  // ================= приглашения =================

  async invite(p: Player, o?: number): Promise<View> {
    const gid = await this.c.groupId();
    const [tree, inv] = await Promise.all([this.c.store.refTree(p.id), this.c.store.chatInvitesOf(p.id)]);
    const lvl = (n: number) => tree.find((x) => x.lvl === n) ?? { lvl: n, all: 0, rewarded: 0 };
    const link = `https://vk.me/club${gid}?ref=r${p.num ?? ""}`;
    const got = new Set(p.data.refM ?? []);
    const done = lvl(1).rewarded;
    const steps = REFERRAL.steps.map((st) => {
      const prize = `${st.gems} 💎${st.title ? ` и титул «${EXTRA_TITLES[st.title]}»` : ""}`;
      return `${got.has(st.n) ? "✅" : done >= st.n ? "🎁" : "▫"} ${st.n} друзей → ${prize}${got.has(st.n) ? "" : ` (${Math.min(done, st.n)}/${st.n})`}`;
    });
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    return {
      text: [
        "🤝 Приглашения",
        "",
        `Ваша ссылка: ${link}`,
        `Пришёл без ссылки - пусть напишет боту: «меня пригласил ${p.num ?? ""}» (до ${REFERRAL.level} уровня).`,
        "",
        "🎁 Награды:",
        `• друг дошёл до ${REFERRAL.level} ур.: вам и ему по ${REFERRAL.gems} 💎`,
        `• его друзья (2-й уровень): вам ${REFERRAL.chain[0]} 💎`,
        `• их друзья (3-й уровень): вам ${REFERRAL.chain[1]} 💎`,
        `• оформили пропуск: вам ${REFERRAL.passShare.map(pct).join(" / ")} кристаллов их сундука (1-й / 2-й / 3-й уровень)`,
        "",
        "👥 Ваша сеть (в скобках - дошли до награды):",
        ...[1, 2, 3].map((n) => `${n}-й уровень: ${lvl(n).all} (${lvl(n).rewarded})`),
        "",
        "🏅 Ступени (друзья 1-го уровня):",
        ...steps,
        "",
        `🏛 Позовите бота в беседу: +${CHAT_START.gems} 💎 уже через пару дней`,
        `      когда там напишут ${CHAT_START.people} разных человек, героем быть не нужно`,
        `🏛 Ещё +${CHAT_ALIVE.gems} 💎`,
        "      назначьте бота администратором, и если через неделю",
        `      там общаются хотя бы ${CHAT_ALIVE.people} человек, награда ваша`,
        `⚔ И ещё +${CHAT_INVITE.gems} 💎`,
        `      когда в ней будут писать ${CHAT_INVITE.need} героев от ${CHAT_INVITE.level} уровня`,
        "      добавить: страница сообщества → «Добавить в чат»",
        ...(inv.all ? [`      добавлено бесед: ${inv.all}, с наградой: ${inv.paid}`] : []),
      ].join("\n"),
      kb: inline([
        // «Поделиться» открывает окно ВК: отправить ссылку другу или на стену
        [btn.link("📤 Поделиться ссылкой", `https://vk.com/share.php?url=${encodeURIComponent(link)}`)],
        ...(o === undefined ? [[btn.cb("👥 Мои друзья", { a: "fr" })]] : []),
        this.back(o),
      ]),
    };
  }
}

/** Текстовые команды новых разделов → действие. */
export const FEATURE_WORDS: Record<string, string> = {
  "задания": "q", "задание": "q", "квесты": "q", "квест": "q",
  "достижения": "ach", "ачивки": "ach",
  "титулы": "ttl",
  "умения": "sk", "навыки": "sk", "связки": "skC", "сегодня": "q",
  "таланты": "tal", "талант": "tal",
  "питомцы": "pets", "питомец": "pets",
  "летопись": "story", "сюжет": "story", "история": "story",
  "арена": "arena",
  "босс": "wb", "мировой": "wb", "охоты": "wbL",
  "рынок": "mkt", "аукцион": "auc", "торг": "mkt",
  "пригласить": "inv", "приглашение": "inv",
};

// ---------- история боссов: помощники ----------

const MEDAL = ["🥇", "🥈", "🥉"];

function mskDate(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
}

function span(from: number, to: number): string {
  const m = Math.max(1, Math.round((to - from) / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return [d ? `${d} д` : "", h ? `${h} ч` : "", mm && !d ? `${mm} мин` : ""].filter(Boolean).join(" ");
}

function wbOutcome(b: { killed: boolean; ended_at: string | null; ends_at: string }, now: number): string {
  if (b.killed) return "🏆 Повержен";
  if (b.ended_at || Date.parse(b.ends_at) <= now) return "🌫 Ушёл, не дождавшись последнего удара";
  return "⚔ Охота идёт";
}


function fighterLines(r: WbRow, total: number, me: boolean): string[] {
  const cls = r.cls ? CLASSES[r.cls as keyof typeof CLASSES] : undefined;
  const out = [
    `${MEDAL[r.place - 1] ?? `${r.place}.`} ${cls?.emoji ?? ""} ${r.name ?? "герой"}${r.num ? ` (ID ${r.num})` : ""}, ${r.level} ур.${me ? " ⬅ вы" : ""}`.replace("  ", " "),
    `   💥 Урон: ${fmt(r.dmg)} (${Math.round((r.dmg / total) * 100)}%)`,
    `   👊 ${r.hits} ${plural(r.hits, "атака", "атаки", "атак")}`,
  ];
  const w = r.reward;
  if (!w) return out;
  out.push("   🎁 Награда:", `      • +${fmt(w.gold)} 🪙`, `      • +${fmt(w.xp)} ✨`);
  if (w.gems) out.push(`      • +${w.gems} 💎`);
  if (w.item) out.push(w.itemName ? `      • трофей: ${w.itemName}` : w.itemSold ? `      • трофей выкуплен за ${fmt(w.itemSold)} 🪙` : "      • трофей (определится при получении)");
  if (w.petGot) out.push("      • 🐉 Пеплокрылый дракончик");
  else if (w.pet && !r.claimed) out.push("      • шанс на питомца");
  if (w.toys) out.push(`      • 🎪 для ярмарки: ${w.toys}`);
  if (w.killer) out.push("      • 🗡 за последний удар");
  out.push(r.claimed ? "   ✅ Награда получена" : "   ⏳ Награда ждёт в «Босс мира»");
  return out;
}
