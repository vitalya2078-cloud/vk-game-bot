// Своя харчевня: гости приходят сами, по словам гостя нужно понять, что подать.

import { bump, GameError, Player } from "./engine.ts";
import { calmXp, CALM } from "./calm.ts";
import { questReward } from "./progress.ts";

const MIN = 60_000;
export const INN = { level: 5, max: 4, everyMin: 120, pay: 0.5, miss: 0.25, decor: 0.08 };
export type Dish = "soup" | "tea" | "pie" | "oat";
export const DISHES: Record<Dish, { e: string; n: string; fish: number; herb: number; gold: number; say: string[] }> = {
  soup: { e: "🍲", n: "Уха", fish: 2, herb: 0, gold: 0, say: [
    "Продрог на переправе до костей. Чего-нибудь горячего, и чтобы ложка стояла!", "Всю дорогу пахло рекой. Хочу, чтобы и в миске пахло.", "Налейте полную миску. И не спрашивайте, как прошёл день.",
    "Говорят, у вас своя заводь и свой котёл. Вот из них и давайте.", "Жена варила такую по воскресеньям. Из окуня, с дымком."] },
  tea: { e: "🍵", n: "Травяной чай", fish: 0, herb: 2, gold: 0, say: [
    "Есть не хочу. Посижу, послушаю дождь. Чего-нибудь в кружке.", "Горло болит, всю ночь пел у костра.", "Мне бы успокоиться. За мной гналась коза.",
    "Лекарь велел пить тёплое и никуда не спешить.", "Уснуть не могу третью ночь. Что посоветуете перед сном?"] },
  pie: { e: "🥧", n: "Рыбный пирог", fish: 1, herb: 1, gold: 0, say: [
    "Мне с собой, в дорогу. Чтобы в тряпицу завернуть.", "Есть что-нибудь из печи? Чтобы корочка хрустела.", "Нас трое, а ложка одна. Давайте то, что режут ножом.",
    "Пахнет у вас печкой. Я за этим и зашёл.", "Хочу кусок, который можно есть на ходу. Караван не ждёт."] },
  oat: { e: "🥣", n: "Каша с мёдом", fish: 0, herb: 0, gold: 0.03, say: [
    "Мне попроще, как в детстве. И сладкого чуть-чуть.", "Рыбу не ем, травы не люблю. А голодный.", "С утра маковой росинки не было. Что подают на завтрак?",
    "Внук капризничает. Ему бы сладкую, с горкой.", "Зубов почти не осталось. Чего-нибудь мягкого."] },
};
export const DISH_KEYS = Object.keys(DISHES) as Dish[];
const GUESTS = ["🧙 Старый звездочёт", "🧝 Молчаливая лучница", "🧔 Паромщик", "👩‍🌾 Пастушка", "🧑‍🎤 Бродячий певец", "🛡 Стражник после смены", "🧕 Торговка пряностями", "🧓 Дед с внуком", "🧑‍🏭 Подмастерье кузнеца", "🕵 Незнакомец в капюшоне", "🐐 Погонщик коз", "📜 Гонец"];
export const DECOR = [
  { n: "четыре лавки и очаг", gold: 0 }, { n: "чистые скатерти", gold: 500 }, { n: "полка с посудой", gold: 2000 }, { n: "угол для музыкантов", gold: 8000 }, { n: "цветные окна", gold: 25_000 }, { n: "камин с каменным драконом", gold: 60_000 },
];
export type InnState = NonNullable<Player["data"]["inn"]>;

/** Гости подходят сами, пока есть места. */
export function innNow(p: Player, now: number): InnState {
  const s = p.data.inn ?? { c: 2, t: now, n: 0, l: 0 };
  const step = INN.everyMin * MIN, k = Math.max(0, Math.floor((now - s.t) / step)), c = Math.min(INN.max, s.c + k);
  return { ...s, c, t: c >= INN.max ? now : s.t + k * step };
}
const mix = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 2654435761) ^ Math.imul(b + 1, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
};
/** Кто сейчас у стойки: зависит от счёта гостей, поэтому не меняется от нажатий. */
export function guestOf(p: Player, s: InnState): { who: string; say: string; want: Dish } {
  const h = mix(p.id % 2147483647, s.n), want = DISH_KEYS[h % 4];
  return { who: GUESTS[(h >>> 4) % GUESTS.length], say: DISHES[want].say[(h >>> 10) % 5], want };
}
export const dishGold = (p: Player, d: Dish): number => Math.round(questReward(p.level).gold * DISHES[d].gold);
/** Чего не хватает на блюдо; пусто - можно готовить. */
export function lack(p: Player, d: Dish): string {
  const x = DISHES[d], fish = p.data.fish?.n ?? 0;
  if (fish < x.fish) return `рыбы нужно ${x.fish}, в садке ${fish}`;
  if (p.data.mats.herb < x.herb) return `трав нужно ${x.herb}, у вас ${p.data.mats.herb}`;
  return p.gold < dishGold(p, d) ? `нужно ${dishGold(p, d)} 🪙 на крупу и мёд` : "";
}
export interface Served { ok: boolean; gold: number; xp: number; who: string; want: Dish }
export function serveGuest(p: Player, d: Dish, n: number, now: number): Served {
  const s = innNow(p, now), x = DISHES[d];
  if (!x || n !== s.n) throw new GameError("У стойки уже другой гость.");
  if (s.c <= 0) throw new GameError("В зале пока пусто. Гости подойдут позже.");
  const no = lack(p, d);
  if (no) throw new GameError(`Не хватает припасов: ${no}.`);
  const g = guestOf(p, s), f = p.data.fish;
  if (x.fish && f) {
    f.v = f.n > x.fish ? f.v - Math.round(f.v / f.n * x.fish) : 0;
    f.n -= x.fish;
  }
  p.data.mats.herb -= x.herb;
  p.gold -= dishGold(p, d);
  const ok = g.want === d, gold = Math.round(questReward(p.level).gold * (ok ? INN.pay * (1 + INN.decor * s.l) : INN.miss));
  p.gold += gold;
  p.data.inn = { ...s, c: s.c - 1, n: s.n + 1, h: (s.h ?? 0) + (ok ? 1 : 0) };
  bump(p, "guest");
  return { ok, gold, xp: calmXp(p, ok ? CALM.guest : CALM.miss, now), who: g.who, want: g.want };
}
export function decorate(p: Player, l: number, now: number): string {
  const s = innNow(p, now), next = DECOR[s.l + 1];
  if (!next) throw new GameError("Зал уже лучше некуда.");
  if (l !== s.l + 1) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  if (p.gold < next.gold) throw new GameError(`Не хватает золота: нужно ${next.gold} 🪙, у вас ${p.gold}.`);
  p.gold -= next.gold;
  p.data.inn = { ...s, l };
  return next.n;
}
