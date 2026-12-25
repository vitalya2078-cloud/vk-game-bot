// Долгие цели: альбом вещей, легендарное оружие класса и путь месяца. Правила и экраны.

import { CLASSES, ClassId, GEAR, Kind, KINDS, NAMED_SETS, RARITIES, SLOTS } from "./content.ts";
import { addToInventory, bump, counter, GameError, invMax, Item, kindOf, makeItem, Player, Rng, statBudget, tierForLevel } from "./engine.ts";
import type { Ctx } from "./features.ts";
import type { CounterKey } from "./meta.ts";
import { modText, Page, PAGES } from "./meta3.ts";
import { questReward, seasonId } from "./progress.ts";
import { bar, btn, Button, fmt, inline, Payload } from "./vk.ts";
import type { View } from "./bot.ts";

export const SAGA_WORDS: Record<string, string> = {
  "альбом": "col", "коллекция": "col", "легенда": "lw", "легендарное оружие": "lw", "путь": "way", "путь месяца": "way", "сезонный путь": "way",
};

// ================= альбом =================

export const COL = { gold: 6, need: 3 };
const kindsOf = (s: string) => (Object.keys(KINDS) as Kind[]).filter((k) => KINDS[k].slot === s);
/** Сколько на странице всего и сколько найдено. Комплект засчитан, если найдено COL.need разных его частей. */
export function pageState(d: Player["data"], id: string): { got: number; all: number; left: string[] } {
  const c = d.col;
  if (id === "sets") {
    const ids = Object.keys(NAMED_SETS), miss = ids.filter((s) => (c?.s[s]?.length ?? 0) < COL.need);
    return { got: ids.length - miss.length, all: ids.length, left: miss.map((s) => `${NAMED_SETS[s].e} ${NAMED_SETS[s].b}: ${c?.s[s]?.length ?? 0} из ${COL.need}`) };
  }
  const all = kindsOf(id), miss = all.filter((k) => !c?.k.includes(k));
  return { got: all.length - miss.length, all: all.length, left: miss.map((k) => KINDS[k].name) };
}
export const pageReady = (d: Player["data"], id: string) => { const s = pageState(d, id); return s.got >= s.all && !d.col?.g.includes(id); };
/** Записать в альбом всё, что герой держит в руках. Проданная вещь остаётся записанной. */
export function colSync(p: Player): void {
  const d = p.data, items = [...d.inv, ...SLOTS.map((s) => d.eq[s])].filter((x): x is Item => !!x);
  if (!items.length) return;
  const c = d.col ??= { k: [], s: {}, g: [] };
  for (const it of items) {
    const k = kindOf(it);
    if (!c.k.includes(k)) c.k.push(k);
    if (it.st && NAMED_SETS[it.st] && !(c.s[it.st] ??= []).includes(it.slot)) c.s[it.st].push(it.slot);
  }
}
export function colClaim(p: Player, id: string): { page: Page; gold: number } {
  const page = PAGES.find((x) => x.id === id);
  if (!page || !pageReady(p.data, id)) throw new GameError("Страница ещё не заполнена.");
  const gold = Math.round(questReward(p.level).gold * COL.gold);
  p.data.col!.g.push(id);
  p.gold += gold;
  p.gems += page.gems;
  return { page, gold };
}

// ================= легендарное оружие =================

export interface Legend { kind: Kind; name: string; who: string; steps: [string, string, string, string, string] }
/** Пять глав у каждого класса: слух, след, материал, проверка, ковка. */
export const LEGENDS: Record<ClassId, Legend> = {
  warrior: { kind: "sword", name: "Последний довод", who: "сотника Торвальда", steps: [
    "В таверне спорят о мече сотника Торвальда. Он держал мост один, пока все не ушли. Меч так и остался на мосту, а мост давно сгорел.",
    "Старый мостовщик помнит: меч унесли твари покрупнее, и вожаки дрались за него между собой.",
    "Обломок найден. Сталь живая, но голодная. Бран просит руды и трав для закалки.",
    "«Такой меч не дают тому, кто бежит», - говорит Бран и кивает на Башню.",
    "Горн раскалён добела. Осталось заплатить огню."] },
  mage: { kind: "staff", name: "Недописанная строка", who: "магистра Элины", steps: [
    "В библиотеке не хватает одной страницы. Магистр Элина вырвала её и свернула в посох, чтобы заклинание не дочитали.",
    "Чернила до сих пор светятся на когтях чудищ. Самые яркие следы ведут к хозяевам земель.",
    "Страница найдена, но высохла. Ей нужны травы, а древку - оправа из руды.",
    "Прежде чем читать вслух, стоит проверить голос. Башня подойдёт: там никто не жалуется на шум.",
    "Последнее слово вписывают золотом. Обычным, тяжёлым."] },
  ranger: { kind: "bow", name: "Дальний ответ", who: "следопытки Ивы", steps: [
    "Следопытка Ива пустила стрелу вслед беде и ушла искать, где та упала. Лук она оставила лесу.",
    "Лес отдаёт неохотно. Тетиву растащили на гнёзда, а плечи лука стерегут вожаки.",
    "Плечи целы. Нужны травы для пропитки и руда для накладок.",
    "Ива не держала лук в руках, которые дрожат. В Башне это быстро становится ясно.",
    "Новая тетива натянута. Мастер ждёт платы и тишины."] },
  paladin: { kind: "hammer", name: "Тихий колокол", who: "брата Освальда", steps: [
    "Когда звонница рухнула, брат Освальд перековал колокол в молот. С тех пор его удар слышат только виноватые.",
    "Молот раскололи и разнесли по землям. Куски носят те, кому есть чего бояться.",
    "Бронза собрана. Её плавят на рудном жару, а форму выстилают травами.",
    "Освальд ходил в Башню каждую осень. Говорил, там хорошо думается.",
    "Осталось отлить. Колокольное золото стоит дорого."] },
  rogue: { kind: "dagger", name: "Чужая тень", who: "Лисы с Пепельной улицы", steps: [
    "Лиса с Пепельной улицы украла у палача нож, а потом и саму казнь. Нож видели у семи хозяев за одну ночь.",
    "Последние хозяева не из болтливых. Зато они большие, и найти их легко.",
    "Клинок у вас, рукояти нет. Нужны руда, травы и ловкие пальцы.",
    "Лиса прошла Башню на спор, не разбудив первых трёх этажей. Повторите хотя бы шумно.",
    "Кузнец узнал нож и поднял цену. Имеет право."] },
  necro: { kind: "scythe", name: "Поздняя жатва", who: "жнеца Морры", steps: [
    "Морра косила рожь и однажды не остановилась на краю поля. Косу закопали, но трава над ней так и не выросла.",
    "Земля разрыта. Косу унесли те, кто привык брать чужое силой.",
    "Лезвие помнит работу. Дайте ему руды для правки и трав, чтобы успокоилось.",
    "Башня полна тех, кто уже умирал. Спросите у них, как звенит эта коса.",
    "Древко вырезано из ворот кладбища. Сторож согласился молчать за золото."] },
  druid: { kind: "totem", name: "Первый корень", who: "Старого Дуба", steps: [
    "До леса был один корень. Старый Дуб вырезал из него тотем и велел вернуть, когда лес позовёт.",
    "Лес зовёт. Тотем растащили вожаки, каждый отгрыз на память по кусочку.",
    "Корень почти целый. Его поят травами и скрепляют рудой, другого он не терпит.",
    "Дуб верит только тем, кто умеет стоять. В Башне это умение быстро проверят.",
    "Птицы несут мастеру веточки, а мастер просит золото. Птицы обижены."] },
  berserk: { kind: "axe", name: "Долгий вдох", who: "Рыжей Хельги", steps: [
    "Рыжая Хельга била один раз и потом долго дышала. Второго удара никто не видел: некому было рассказать.",
    "Топор она метнула в самого большого врага. С тех пор враг подрос, и не один.",
    "Топор нашёлся в чешуе. Нужна руда на новое лезвие и травы, чтобы отмыть старое.",
    "Хельга разминалась в Башне перед завтраком. Начните хотя бы до ужина.",
    "Горн гудит, меха качают вчетвером. Каждому надо заплатить."] },
};
export const LW = { level: 30, gold: 12, stones: 5, up: 5 };
/** Что нужно сделать в главе i: счётчик или припасы. */
export const lwNeed = (i: number, level: number): { k?: CounterKey; n: number; t: string } =>
  i === 0 ? { k: "kills", n: 40, t: "побед над врагами" } : i === 1 ? { k: "bosses", n: 3, t: "побед над боссами земель" }
    : i === 2 ? { n: Math.round(25 * (1 + level * 0.04)), t: "руды и трав" } : i === 3 ? { k: "trial", n: 3, t: "похода в Башню" } : { n: Math.round(questReward(level).gold * LW.gold), t: "золота" };
export const lwRarity = (level: number) => (level >= 150 ? 6 : level >= 80 ? 5 : 4);
const lwItem = (p: Player): { it: Item; worn: boolean } | null => {
  if (p.data.eq.weapon?.lw) return { it: p.data.eq.weapon, worn: true };
  const it = p.data.inv.find((x) => x.lw);
  return it ? { it, worn: false } : null;
};
/** Готова ли глава: всё набрано, осталось нажать. */
export function lwReady(p: Player): boolean {
  const l = p.data.lw;
  if (!l || l.done) return false;
  const x = lwNeed(l.s, p.level), m = p.data.mats;
  return x.k ? counter(p, x.k) - l.b >= x.n : l.s === 2 ? m.ore >= x.n && m.herb >= x.n : p.gold >= x.n && (m.stone ?? 0) >= LW.stones;
}
export function lwStart(p: Player): void {
  if (p.level < LW.level) throw new GameError(`Легенда откроется с ${LW.level} уровня.`);
  p.data.lw ??= { s: 0, b: counter(p, "kills") };
}
/** Закрыть главу. Возвращает оружие, если это была последняя. */
export function lwNext(p: Player, i: number, rng: Rng): Item | null {
  const l = p.data.lw;
  if (!l || l.done || l.s !== i) throw new GameError("Эта глава уже позади.");
  if (!lwReady(p)) throw new GameError("Глава ещё не закончена.");
  const x = lwNeed(i, p.level), m = p.data.mats;
  if (i === 2) {
    m.ore -= x.n;
    m.herb -= x.n;
  }
  if (i < 4) {
    l.s++;
    const n = lwNeed(l.s, p.level).k;
    l.b = n ? counter(p, n) : 0;
    return null;
  }
  if (p.data.inv.length >= invMax(p)) throw new GameError("Сумка полна: освободите место для оружия.");
  p.gold -= x.n;
  m.stone = (m.stone ?? 0) - LW.stones;
  const it = lwMake(p, rng);
  addToInventory(p, it);
  l.done = 1;
  return it;
}
function lwMake(p: Player, rng: Rng): Item {
  const L = LEGENDS[p.cls], it = makeItem(p, () => 0.99, "weapon", p.level, tierForLevel(p.level), lwRarity(p.level), L.kind);
  // свойства настоящие, а именной комплект не нужен: у легенды своё имя
  const fresh = makeItem(p, rng, "weapon", p.level, it.tier, it.rarity, L.kind);
  delete it.st;
  return { ...it, id: fresh.id, ax: fresh.ax, name: `${KINDS[L.kind].name} «${L.name}»`, lw: 1 };
}
export const lwWakeCost = (level: number) => ({ ore: Math.round(10 * (1 + level * 0.04)), gold: Math.round(questReward(level).gold * 3) });
export const lwCanWake = (p: Player) => { const x = lwItem(p); return !!x && p.level >= x.it.ilvl + LW.up; };
/** Пробудить: оружие растёт до уровня героя, заточка и виды свойств остаются. */
export function lwWake(p: Player): Item {
  const x = lwItem(p);
  if (!x) throw new GameError("Легендарного оружия при вас нет.");
  if (p.data.battle) throw new GameError("Сначала закончите бой.");
  if (!lwCanWake(p)) throw new GameError(`Оружие проснётся, когда вы подрастёте ещё: нужен ${x.it.ilvl + LW.up} уровень.`);
  const c = lwWakeCost(p.level);
  if (p.gold < c.gold) throw new GameError(`Не хватает золота: нужно ${fmt(c.gold)} 🪙`);
  if (p.data.mats.ore < c.ore) throw new GameError(`Нужно ${c.ore} ⛏ руды.`);
  p.gold -= c.gold;
  p.data.mats.ore -= c.ore;
  const it = x.it, r = lwRarity(p.level), n = p.data.nextItemId;
  const next = makeItem(p, () => 0.99, "weapon", p.level, tierForLevel(p.level), r, kindOf(it));
  p.data.nextItemId = n;
  // старые свойства растут вместе с оружием, при новой редкости добавляется недостающее
  const old = (it.ax ?? []).map((a) => ({ k: a.k, v: Math.max(a.v, Math.round(a.v * statBudget(a.k, p.level) / statBudget(a.k, it.ilvl) * RARITIES[r].mult / RARITIES[it.rarity].mult)) }));
  const add = (next.ax ?? []).filter((a) => !old.some((q) => q.k === a.k)).slice(0, Math.max(0, (GEAR.affixes[r] ?? 0) - old.length));
  const { id, up, name } = it;
  for (const k of Object.keys(it)) delete (it as unknown as Record<string, unknown>)[k];
  delete next.st;
  Object.assign(it, next, { id, up, name, lw: 1, ax: [...old, ...add] });
  bump(p, "forge");
  return it;
}
export const lwKeep = (it: Item | undefined): void => {
  if (it?.lw) throw new GameError("Легендарное оружие не продать: оно признаёт только вас.");
};

// ================= путь месяца =================

export const WAY_THEMES = [
  { e: "❄", n: "Путь Белой тропы" }, { e: "🌬", n: "Путь Северного ветра" }, { e: "🌱", n: "Путь Первой травы" }, { e: "🌧", n: "Путь Дождевых лет" },
  { e: "🌸", n: "Путь Цветущих садов" }, { e: "☀", n: "Путь Долгого дня" }, { e: "⛈", n: "Путь Старой грозы" }, { e: "🌾", n: "Путь Жатвы" },
  { e: "🍂", n: "Путь Рыжего леса" }, { e: "🌫", n: "Путь Серых туманов" }, { e: "🔥", n: "Путь Дальних костров" }, { e: "✨", n: "Путь Зимних звёзд" },
];
export const WAY = { steps: 20, per: 150, task: 150, tasks: 6, level: 3 };
export const WAY_TASKS: { k: CounterKey; n: number; t: string; l?: number }[] = [
  { k: "kills", n: 300, t: "Победить врагов" }, { k: "bosses", n: 15, t: "Одолеть боссов земель", l: 5 }, { k: "arenaWin", n: 20, t: "Победить на арене" },
  { k: "quests", n: 30, t: "Выполнить задания дня" }, { k: "trial", n: 12, t: "Сходить в Башню", l: 5 }, { k: "gather", n: 20, t: "Вернуться с промысла" },
  { k: "fish", n: 60, t: "Забросить удочку" }, { k: "gearCraft", n: 8, t: "Выковать вещи" }, { k: "forge", n: 40, t: "Точить снаряжение" },
  { k: "wb", n: 30, t: "Ударить мирового босса" }, { k: "craft", n: 15, t: "Сварить зелья" },
];
const wayTasks = (sid: number, level: number) => {
  const pool = WAY_TASKS.filter((t) => level >= (t.l ?? 1)), out: typeof WAY_TASKS = [];
  for (let i = 0, h = sid * 7919 + 13; out.length < WAY.tasks; i++) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) + i >>> 0;
    const t = pool[h % pool.length];
    if (!out.includes(t)) out.push(t);
  }
  return out;
};
export const wayTheme = (sid: number) => WAY_THEMES[sid % 12];
/** Начать месяц: задания запоминают, с какого числа считать. */
export function waySync(p: Player, now: number): void {
  const s = seasonId(now), w = p.data.way;
  if (p.level < WAY.level || w?.s === s) {
    if (w?.s === s) for (const t of w.t) if (!t.d && counter(p, t.k) - t.b >= t.n) t.d = 1;
    return;
  }
  p.data.way = { s, g: 0, t: wayTasks(s, p.level).map((t) => ({ k: t.k, n: t.n, b: counter(p, t.k) })) };
}
export function wayPoints(p: Player, now: number): number {
  const w = p.data.way, s = seasonId(now);
  return w?.s !== s ? 0 : (p.data.sid === s ? p.data.sp ?? 0 : 0) + w.t.filter((t) => t.d).length * WAY.task;
}
export const wayStep = (p: Player, now: number) => Math.min(WAY.steps, Math.floor(wayPoints(p, now) / WAY.per));
export interface WayGift { gold?: number; gems?: number; stone?: number; ore?: number; herb?: number; potion?: number; title?: boolean }
export function wayGift(i: number, level: number): WayGift {
  const q = questReward(level).gold, m = Math.round(15 * (1 + level * 0.04));
  if (i === WAY.steps) return { gems: 15, gold: q * 5, title: true };
  if (i % 5 === 0) return { gems: 5, stone: 2 };
  return [{ gold: Math.round(q * 1.5) }, { ore: m, herb: m }, { potion: 3 }, { stone: 1 }][i % 4];
}
export const giftText = (g: WayGift) => [
  ...(g.gold ? [`${fmt(g.gold)} 🪙`] : []), ...(g.gems ? [`${g.gems} 💎`] : []), ...(g.stone ? [`${g.stone} 🔮`] : []), ...(g.ore ? [`${g.ore} ⛏`] : []),
  ...(g.herb ? [`${g.herb} 🌿`] : []), ...(g.potion ? [`${g.potion} 🧪`] : []), ...(g.title ? ["титул месяца"] : []),
].join(", ");
/** Забрать всё, что пройдено. */
export function wayClaim(p: Player, now: number): string[] {
  waySync(p, now);
  const w = p.data.way, to = wayStep(p, now);
  if (!w || w.g >= to) throw new GameError("Новых наград пока нет.");
  const out: string[] = [];
  for (let i = w.g + 1; i <= to; i++) {
    const g = wayGift(i, p.level), m = p.data.mats;
    p.gold += g.gold ?? 0;
    p.gems += g.gems ?? 0;
    m.stone = (m.stone ?? 0) + (g.stone ?? 0);
    m.ore += g.ore ?? 0;
    m.herb += g.herb ?? 0;
    p.data.potions.small += g.potion ?? 0;
    if (g.title) p.data.xt = [...new Set([...(p.data.xt ?? []), `w${w.s % 12}`])];
    out.push(`${i}. ${giftText(g)}`);
  }
  w.g = to;
  return out;
}
export const wayReady = (p: Player, now: number) => (p.data.way?.s === seasonId(now) ? wayStep(p, now) > p.data.way.g : false);

// ================= экраны =================

export class Saga {
  constructor(private c: Ctx) {}
  private b(l: string, p: Payload, o?: number, c?: "primary" | "positive" | "negative" | "secondary"): Button {
    return btn.cb(l, this.c.pl(p, o), c);
  }
  private pre = (x: string[]) => (x.length ? [...x, "", "━━━━━━━━━━━━"] : []);

  private album(p: Player, o?: number, pre: string[] = []): View {
    const st = PAGES.map((x) => ({ x, s: pageState(p.data, x.id), got: !!p.data.col?.g.includes(x.id) }));
    const btns = st.map(({ x, s, got }) => this.b(x.e, { a: "col", p: x.id }, o, !got && s.got >= s.all ? "positive" : got ? "secondary" : "primary"));
    return {
      text: [
        ...this.pre(pre), "📔 Альбом вещей", "Всё, что побывало в сумке, записано здесь. Продавать можно смело.", "",
        ...st.map(({ x, s, got }) => `${x.e} ${x.n}: ${got ? "✅" : s.got >= s.all ? "🎁 готово" : `${s.got} из ${s.all}`}`), "",
        "За полную страницу: золото, кристаллы и бонус навсегда.",
      ].join("\n"),
      kb: inline([btns.slice(0, 5), btns.slice(5)]),
    };
  }
  private page(p: Player, id: string, o?: number): View {
    const x = PAGES.find((q) => q.id === id);
    if (!x) return this.album(p, o);
    const s = pageState(p.data, id), got = p.data.col?.g.includes(id);
    return {
      text: [
        `${x.e} ${x.n}`, `${bar(s.got, s.all, 10)} ${s.got} из ${s.all}`, "",
        ...(s.left.length ? [id === "sets" ? `Осталось (нужно по ${COL.need} разные части):` : "Ещё не попадались:", ...s.left.map((l) => `      ${l}`)] : ["Страница заполнена!"]), "",
        "Награда:", `      ${fmt(Math.round(questReward(p.level).gold * COL.gold))} 🪙`, `      ${x.gems} 💎`, `      навсегда: ${modText(x.mod)}`, ...(got ? ["", "✅ Награда получена"] : []),
      ].join("\n"),
      kb: inline([...(pageReady(p.data, id) ? [[this.b("🎁 Забрать", { a: "colC", p: id }, o, "positive")]] : []), [this.b("◀ Альбом", { a: "col" }, o)]]),
    };
  }

  private legend(p: Player, o?: number, pre: string[] = []): View {
    const L = LEGENDS[p.cls], l = p.data.lw, head = `🗡 «${L.name}»`;
    if (!l) {
      return {
        text: [
          "🗡 Легенда", "", `Говорят, оружие ${L.who} всё ещё где-то в Эльтаре.`, "", `«${L.name}»: ${KINDS[L.kind].name.toLowerCase()} для класса ${CLASSES[p.cls].name}.`, "",
          "Пять глав пути. Оружие одно на всю жизнь: оно растёт вместе с вами, и его не продать.",
          ...(p.level < LW.level ? ["", `🔒 Путь откроется с ${LW.level} уровня.`] : []),
        ].join("\n"),
        kb: inline(p.level >= LW.level ? [[this.b("📜 Начать путь", { a: "lwS" }, o, "positive")]] : []),
      };
    }
    if (l.done) {
      const x = lwItem(p), c = lwWakeCost(p.level);
      return {
        text: [
          ...this.pre(pre), head, `Оружие ${L.who}`, "",
          ...(x ? [this.c.itemLine(x.it), `📏 ${x.it.ilvl} ур.`, x.worn ? "✅ В руках" : "🎒 В сумке", "", ...(lwCanWake(p) ? ["🌟 Оружие чувствует вашу силу и готово вырасти.", `      ${fmt(c.gold)} 🪙`, `      ${c.ore} ⛏`, "      заточка и свойства останутся"] : [`Вырастет, когда вы дойдёте до ${x.it.ilvl + LW.up} уровня.`])]
            : ["Оружия при вас нет."]),
        ].join("\n"),
        kb: inline([...(x && lwCanWake(p) ? [[this.b("🌟 Пробудить", { a: "lwU" }, o, "positive")]] : []), ...(x ? [[this.b("👀 Осмотреть", { a: "it", i: x.it.id }, o, "primary")]] : [])]),
      };
    }
    const x = lwNeed(l.s, p.level), m = p.data.mats, ok = lwReady(p), have = x.k ? Math.min(x.n, counter(p, x.k) - l.b) : 0;
    const go: Record<number, [string, Payload]> = { 0: ["⚔ В бой", { a: "map" }], 1: ["⚔ К боссам", { a: "map" }], 2: ["⛏ Промысел", { a: "gather" }], 3: ["🗼 Башня", { a: "tri" }], 4: ["🌿 Ресурсы", { a: "res" }] };
    return {
      text: [
        ...this.pre(pre), head, `Глава ${l.s + 1} из 5`, "", L.steps[l.s], "",
        ...(x.k ? [`🎯 Нужно ${x.t}: ${have} из ${x.n}`, bar(have, x.n, 10)]
          : l.s === 2 ? ["🎯 Принесите:", `      ⛏ ${fmt(m.ore)} из ${x.n}`, `      🌿 ${fmt(m.herb)} из ${x.n}`] : ["🎯 Заплатите мастеру:", `      🪙 ${fmt(p.gold)} из ${fmt(x.n)}`, `      🔮 ${m.stone ?? 0} из ${LW.stones} камней перемен`]),
      ].join("\n"),
      kb: inline([[ok ? this.b(l.s === 4 ? "🔥 Выковать" : l.s === 2 ? "🎒 Отдать" : "📜 Дальше", { a: "lwN", i: l.s }, o, "positive") : this.b(go[l.s][0], go[l.s][1], o, "primary")]]),
    };
  }

  private way(p: Player, o?: number, pre: string[] = []): View {
    const now = this.c.now();
    waySync(p, now);
    const w = p.data.way, sid = seasonId(now), T = wayTheme(sid);
    if (!w) return { text: `📆 ${T.n}\n\nПуть открывается с ${WAY.level} уровня.`, kb: inline([[this.b("🗺 Земли", { a: "map" }, o, "primary")]]) };
    const pts = wayPoints(p, now), s = wayStep(p, now), last = new Date(Date.UTC(Math.floor(sid / 12), sid % 12 + 1, 1) - 3 * 3_600_000).getTime(), d = Math.max(1, Math.ceil((last - now) / 86_400_000));
    const soon = Array.from({ length: WAY.steps - s }, (_, i) => s + 1 + i).filter((i) => i <= s + 3 || i === WAY.steps);
    return {
      text: [
        ...this.pre(pre), `${T.e} ${T.n}`, `⏳ Дней до конца: ${d}`, "", `👣 Шаг ${s} из ${WAY.steps}`,
        ...(s < WAY.steps ? [`${bar(pts % WAY.per, WAY.per, 10)} ${pts % WAY.per} из ${WAY.per}`] : ["🏆 Путь пройден!"]), "",
        ...(soon.length ? ["🎁 Впереди:", ...soon.map((i) => `${i}. ${giftText(wayGift(i, p.level))}`), ""] : []),
        `📜 Поручения месяца, по ${WAY.task} очков:`, ...w.t.map((t) => `${t.d ? "✅" : "▫"} ${WAY_TASKS.find((x) => x.k === t.k)!.t}: ${t.d ? t.n : Math.min(t.n, counter(p, t.k) - t.b)} из ${t.n}`), "",
        "Очки идут и за обычные дела: бои, задания, арену, боссов.",
      ].join("\n"),
      kb: inline([...(wayReady(p, now) ? [[this.b(`🎁 Забрать: ${s - w.g}`, { a: "wayC" }, o, "positive")]] : []), [this.b("🧭 Сегодня", { a: "q" }, o, "primary"), this.b("🗺 Земли", { a: "map" }, o, "primary")], [this.b("📅 Неделя", { a: "wk" }, o)]]),
    };
  }

  async route(u: number, p: Player, a: string, x: Record<string, unknown>, o?: number): Promise<View | undefined> {
    const now = this.c.now();
    switch (a) {
      case "col": colSync(p); return x.p ? this.page(p, String(x.p), o) : this.album(p, o);
      case "colC": {
        const { p: q, r } = await this.c.mutate(u, (q) => { colSync(q); return colClaim(q, String(x.p)); });
        return { ...this.album(q, o, [`${r.page.e} Страница заполнена!`, `+${fmt(r.gold)} 🪙`, `+${r.page.gems} 💎`, `навсегда: ${modText(r.page.mod)}`]), snack: "Награда ваша!" };
      }
      case "lw": return this.legend(p, o);
      case "lwS": return this.legend((await this.c.mutate(u, lwStart)).p, o);
      case "lwN": {
        const { p: q, r } = await this.c.mutate(u, (q) => lwNext(q, Number(x.i), this.c.rng));
        return { ...this.legend(q, o, r ? ["🔥 Оружие родилось заново!", `Оно в сумке: ${this.c.itemLine(r)}`] : []), snack: r ? "Легенда ваша!" : "Новая глава" };
      }
      case "lwU": return { ...this.legend((await this.c.mutate(u, lwWake)).p, o, ["🌟 Оружие выросло вместе с вами."]), snack: "Оружие проснулось!" };
      case "way": return this.way(p, o);
      case "wayC": {
        const { p: q, r } = await this.c.mutate(u, (q) => wayClaim(q, now));
        return { ...this.way(q, o, ["🎁 Получено:", ...r]), snack: "Награды ваши!" };
      }
    }
  }
}
