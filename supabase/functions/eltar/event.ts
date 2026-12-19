// Правила событий и второй волны (чистые функции над игроком): зимнее событие, ярмарка,
// пробуждение класса, неделя для войн гильдий.

import { BALANCE } from "./content.ts";
import { bump, GameError, Player, Rng, stats } from "./engine.ts";
import { AWAKEN, AWAKEN_LEVEL, AWAKEN_SWAP_GEMS, EVENT, EVENT_PRIZES } from "./meta2.ts";
import { givePet, mskDay } from "./progress.ts";

const DAY = 86_400_000;
const MSK = 3 * 3_600_000;

/** Идёт ли событие (по Москве, включительно). */
export function eventActive(now: number): boolean {
  const d = mskDay(now);
  return d >= EVENT.from && d <= EVENT.to;
}

/** Номер недели по Москве (понедельник - начало). */
export function weekId(now: number): number {
  return Math.floor((Math.floor((now + MSK) / DAY) + 3) / 7);
}

export function toys(p: Player): number {
  return p.data.ev?.id === EVENT.id ? p.data.ev.toys : 0;
}

export function addToys(p: Player, n: number): number {
  if (n <= 0) return 0;
  if (p.data.ev?.id !== EVENT.id) p.data.ev = { id: EVENT.id, toys: 0, got: {} };
  p.data.ev!.toys += n;
  bump(p, "toys", n);
  return n;
}

/** Игрушки за победу в походе (только пока идёт событие). */
export function eventWinDrop(p: Player, rng: Rng, boss: boolean, now: number): number {
  if (!eventActive(now)) return 0;
  return addToys(p, boss ? EVENT.bossDrop : rng() < EVENT.dropChance ? 1 : 0);
}

/** Обмен игрушек на ярмарке. Возвращает строку о покупке. */
export function buyPrize(p: Player, id: string, now: number): string {
  if (!eventActive(now)) throw new GameError("Зимняя ярмарка закрыта: событие закончилось.");
  const pr = EVENT_PRIZES.find((x) => x.id === id);
  if (!pr) throw new GameError("Такого приза нет.");
  const have = toys(p);
  if (have < pr.cost) throw new GameError(`Нужно ${pr.cost} ${EVENT.token.emoji}, у вас ${have}.`);
  const got = p.data.ev!.got ?? {};
  if (pr.limit && (got[id] ?? 0) >= pr.limit) throw new GameError("Этот приз уже получен.");
  if (pr.kind === "pet" && (p.data.pets ?? []).includes(String(pr.value))) throw new GameError("Этот питомец уже с вами.");
  if (pr.kind === "title" && (p.data.xt ?? []).includes(String(pr.value))) throw new GameError("Этот титул уже ваш.");
  p.data.ev!.toys -= pr.cost;
  p.data.ev!.got = { ...got, [id]: (got[id] ?? 0) + 1 };
  switch (pr.kind) {
    case "pet":
      givePet(p, String(pr.value));
      break;
    case "title":
      p.data.xt = [...(p.data.xt ?? []), String(pr.value)];
      break;
    case "gems":
      p.gems += Number(pr.value);
      break;
    case "potions":
      p.data.potions.small += Number(pr.value);
      break;
    case "energy":
      p.data.energy = Math.max(p.data.energy, BALANCE.energyMax);
      p.data.enTs = now;
      break;
    case "gold":
      p.gold += Number(pr.value) * p.level;
      return `${pr.name.split(" (")[0]}: +${Number(pr.value) * p.level} 🪙`;
  }
  return pr.name;
}

// ---------------- пробуждение ----------------

export function awakenPath(p: Player) {
  return p.data.aw ? AWAKEN[p.cls].find((x) => x.id === p.data.aw) ?? null : null;
}

export function awakenOpen(p: Player): boolean {
  return p.level >= AWAKEN_LEVEL && !p.data.aw;
}

/** Выбор или смена пути. Смена стоит кристаллы. */
export function chooseAwaken(p: Player, id: string): { name: string; paid: number } {
  if (p.level < AWAKEN_LEVEL) throw new GameError(`Пробуждение открывается на ${AWAKEN_LEVEL} уровне.`);
  const path = AWAKEN[p.cls].find((x) => x.id === id);
  if (!path) throw new GameError("Такого пути нет у вашего класса.");
  if (p.data.aw === id) throw new GameError("Вы уже идёте этим путём.");
  let paid = 0;
  if (p.data.aw) {
    if (p.gems < AWAKEN_SWAP_GEMS) throw new GameError(`Сменить путь стоит ${AWAKEN_SWAP_GEMS} 💎.`);
    p.gems -= AWAKEN_SWAP_GEMS;
    paid = AWAKEN_SWAP_GEMS;
  }
  const before = stats(p).maxHp;
  p.data.aw = id;
  // здоровье растёт вместе с запасом, но не выше нового максимума
  const after = stats(p).maxHp;
  if (after > before) p.data.hp = Math.min(after, p.data.hp + (after - before));
  else p.data.hp = Math.min(after, p.data.hp);
  return { name: path.name, paid };
}
