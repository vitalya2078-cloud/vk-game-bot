// Возвращение ушедших: одно сообщение через день и одно через неделю, с гостинцем. Больше не беспокоим.

import { BALANCE } from "./content.ts";
import { Player, WELCOME } from "./engine.ts";
import { questReward } from "./progress.ts";
import { focusLine } from "./weekfocus.ts";
import { btn, fmt, inline, Keyboard, daysN } from "./vk.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const COMEBACK = {
  /** часов без игры до письма и после которых писать уже поздно */
  day: [26, 6 * 24], week: [7 * 24, 13 * 24],
  /** такое же письмо не чаще (дней) */
  gap: [10, 40],
  /** сколько дней ждёт гостинец */
  keep: 4,
  gold: [2, 5], potions: [2, 3], gems: [0, 5],
};

/** Какое письмо пора отправить: 1 - прошёл день, 2 - неделя, 0 - никакое. seen - когда герой последний раз действовал. */
export function comebackDue(p: Player, seen: number, now: number): 0 | 1 | 2 {
  const d = p.data, r = d.rt ?? {}, h = (now - seen) / HOUR;
  if (d.noN || d.nb || p.banned || d.nl || d.ab?.run) return 0;
  const free = (i: 0 | 1) => (r.s !== seen || (r.k ?? 0) <= i) && now - (r.t?.[i] ?? 0) >= COMEBACK.gap[i] * DAY;
  if (h >= COMEBACK.week[0] && h < COMEBACK.week[1] && free(1)) return 2;
  if (h >= COMEBACK.day[0] && h < COMEBACK.day[1] && free(0)) return 1;
  return 0;
}

/** Ушёл давно: обычные напоминания (энергия, промысел) уже не шлём. */
export const longGone = (seen: number, now: number) => now - seen >= 3 * DAY;

export function comebackMark(p: Player, k: 1 | 2, seen: number, now: number): void {
  const t = [...(p.data.rt?.t ?? [0, 0])];
  t[k - 1] = now;
  p.data.rt = { s: seen, k, t, g: { k, u: now + COMEBACK.keep * DAY } };
}

const prize = (p: Player, k: 1 | 2) => ({ gold: questReward(p.level).gold * COMEBACK.gold[k - 1], potions: COMEBACK.potions[k - 1], gems: COMEBACK.gems[k - 1] });
const prizeText = (p: Player, k: 1 | 2) => {
  const x = prize(p, k);
  return [`• +${fmt(x.gold)} 🪙`, `• +${x.potions} 🧪`, ...(x.gems ? [`• +${x.gems} 💎`] : []), "• полная энергия ⚡"];
};

export function comebackView(p: Player, k: 1 | 2, news: string[] = [], now?: number): { text: string; kb: Keyboard } {
  const fresh = p.data.wins < 3;
  return {
    text: [
      k === 1 ? `🌅 ${p.name}, герой отдохнул и готов в путь.` : `🏰 ${p.name}, в Эльтаре вас помнят.`,
      "",
      fresh ? "Первые шаги займут пару минут, за каждый положен подарок." : k === 1 && p.data.tut && p.level < 5 ? `До 5 уровня осталось совсем немного. Там новые земли, первый талант и подарок: 200 🪙 и 5 💎.` : k === 1 ? "Энергия восстановилась, дар дня ждёт." : "Ваши вещи, уровень и друзья на месте.",
      ...(k === 2 && news.length ? ["", "📜 Что было без вас:", "", ...news] : []),
      // через день - коротко, что нового и что главное на этой неделе: повод вернуться, а не только подарок
      ...(k === 1 && news.length ? ["", "📜 Новое в Эльтаре:", ...news.slice(0, 2)] : []),
      ...(k === 1 && now !== undefined ? ["", focusLine(now)] : []),
      "",
      "🎁 Гостинец к возвращению:", ...prizeText(p, k), ...(k === 2 ? [`• ${WELCOME.days} дня усиления`] : []),
      "",
      k === 1 ? "Отключить напоминания: «уведомления выкл»." : "Больше напоминать не будем.",
    ].join("\n"),
    kb: inline([[btn.cb("🎁 Забрать и играть", { a: "rtG" }, "positive")]]),
  };
}

export const comebackReady = (p: Player, now: number): boolean => !!p.data.rt?.g && p.data.rt.g.u > now;

/** Отметить, что герой в игре. Не был неделю - три дня с усилением. */
export function seenSync(p: Player, now: number): void {
  const was = p.data.ls ?? 0;
  if (was && now - was >= COMEBACK.week[0] * HOUR) p.data.wel = now + WELCOME.days * DAY;
  if (now - was >= HOUR) p.data.ls = now;
}
/** Строки усиления на главной; в первый час - ещё и новости. */
export function welcomeLines(p: Player, now: number, news: string[]): string[] {
  const left = (p.data.wel ?? 0) - now, m = WELCOME.mod, pc = (x: number) => `+${Math.round(x * 100)}%`;
  if (left <= 0) return [];
  return [
    ...(left > WELCOME.days * DAY - HOUR && news.length ? ["📜 Что было без вас:", "", ...news, ""] : []),
    `🔥 С возвращением! Ещё ${left >= DAY ? daysN(Math.ceil(left / DAY)) : `${Math.ceil(left / HOUR)} ч`}:`, `      опыт ${pc(m.xp)}, золото ${pc(m.gold)}, атака ${pc(m.atk)}`, "",
  ];
}

/** Забрать гостинец. null - его нет или срок вышел. */
export function comebackClaim(p: Player, now: number): string[] | null {
  const g = p.data.rt?.g;
  if (!g) return null;
  delete p.data.rt!.g;
  if (g.u <= now) return null;
  const x = prize(p, g.k), text = prizeText(p, g.k);
  p.gold += x.gold;
  p.gems += x.gems;
  p.data.potions.small += x.potions;
  if (p.data.energy < BALANCE.energyMax) p.data.energy = BALANCE.energyMax;
  return text;
}
