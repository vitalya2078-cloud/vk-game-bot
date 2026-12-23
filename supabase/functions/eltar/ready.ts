// «Готово, забирайте»: весть о выполненном задании, контракте или поручении приходит сама, с кнопкой.

import { type AchDef, QUESTS } from "./meta.ts";
import { claimQuest, questProgress, questReward } from "./progress.ts";
import { claimContract, contractGold, mobOf } from "./life.ts";
import { CONTRACT } from "./meta3.ts";
import { FROM, letterOf, mailReady } from "./letters.ts";
import { achLines } from "./features.ts";
import { GameError, type Player } from "./engine.ts";
import { btn, type Button, fmt, inline, type Payload } from "./vk.ts";
import type { View } from "./bot.ts";

/** Что сейчас можно забрать. Ключ меняется вместе с днём, неделей и письмом. */
export function readyKeys(p: Player): string[] {
  const { q, ct, ml } = p.data;
  return [
    ...(q?.list ?? []).flatMap((x, i) => (!x.done && questProgress(p, x) >= x.need ? [`q:${q!.day}:${i}`] : [])),
    ...(ct?.l ?? []).flatMap((x, i) => (!x.d && x.n >= x.need ? [`c:${ct!.w}:${i}`] : [])),
    ...(mailReady(p) ? [`m:${ml!.id}`] : []),
  ];
}
const at = (k: string) => Number(k.split(":")[2]);

const questName = (p: Player, i: number) => {
  const q = p.data.q!.list[i];
  return QUESTS.find((x) => x.id === q.id)?.text(q.need) ?? "Задание дня";
};
const contractName = (p: Player, i: number) => {
  const x = p.data.ct!.l[i], m = mobOf(x.m);
  return `${m ? `${m.emoji} ${m.name}` : "Чудище"}: ${x.need}`;
};

/** Весть о только что выполненном. null - забрать уже успели. */
export function readyNote(p: Player, keys: string[]): View | null {
  const now = readyKeys(p), list = keys.filter((k) => now.includes(k));
  if (!list.length) return null;
  const rw = questReward(p.level), lines: string[] = [];
  for (const k of list) {
    if (k[0] === "q") lines.push("📜 Задание дня выполнено!", `      ${questName(p, at(k))}`, `      +${fmt(rw.gold)} 🪙, +${fmt(rw.xp)} ✨`, "");
    if (k[0] === "c") lines.push("🎯 Контракт выполнен!", `      ${contractName(p, at(k))}`, `      +${fmt(contractGold(p.data.ct!.l[at(k)]))} 🪙, +${CONTRACT.stone} 🔮`, "");
    if (k[0] === "m") lines.push("📨 Поручение выполнено!", `      ${FROM[letterOf(p)!.w].n} ждёт вас`, "");
  }
  const left = p.data.q?.list.filter((x) => !x.done && questProgress(p, x) < x.need).length ?? 0;
  if (list.some((k) => k[0] === "q")) lines.push(left ? `Осталось заданий на сегодня: ${left}` : "Все задания дня выполнены!");
  const kb: Button[][] = [];
  if (now.some((k) => k[0] !== "m")) kb.push([btn.cb(now.filter((k) => k[0] !== "m").length > 1 ? "🎁 Забрать всё" : "🎁 Забрать награду", { a: "rw" }, "positive")]);
  if (list.some((k) => k[0] === "m")) kb.push([btn.cb("📨 Получить ответ", { a: "mlG" }, "positive")]);
  return { text: lines.join("\n").trimEnd(), kb: inline(kb) };
}

/** Забрать всё готовое разом: задания дня и контракты. */
export function readyClaim(p: Player, now: number): { lines: string[]; gold: number } {
  const keys = readyKeys(p).filter((k) => k[0] !== "m");
  if (!keys.length) throw new GameError("Всё уже забрано. Новые задания ждут в разделе «Дела».");
  const names: string[] = [];
  let gold = 0, xp = 0, gems = 0, stones = 0, ups = 0;
  for (const k of keys) {
    names.push(`✅ ${k[0] === "q" ? questName(p, at(k)) : contractName(p, at(k))}`);
    if (k[0] === "q") {
      const r = claimQuest(p, at(k), now);
      gold += r.gold;
      xp += r.xp;
      gems += r.gems;
      ups += r.levelUps;
    } else {
      const r = claimContract(p, at(k), now);
      gold += r.gold;
      gems += r.gems;
      stones += CONTRACT.stone;
    }
  }
  return {
    gold,
    lines: [
      "🎁 Награда ваша!", "", ...names, "", `+${fmt(gold)} 🪙`, ...(xp ? [`+${fmt(xp)} ✨`] : []), ...(stones ? [`+${stones} 🔮`] : []), ...(gems ? [`+${gems} 💎`] : []),
      ...(ups ? ["", `🎉 Новый уровень: ${p.level}!`] : []),
    ],
  };
}

export function readyDone(p: Player, r: { lines: string[]; gold: number }, ach: AchDef[], pl: (x: Payload) => Payload): View {
  const open = p.data.q?.list.some((x) => !x.done);
  return {
    text: [...r.lines, ...achLines(ach)].join("\n"), snack: `+${fmt(r.gold)} 🪙`,
    kb: inline([[btn.cb("⚔ Бой", pl({ a: "map" }), "primary"), ...(open ? [btn.cb("📜 Задания", pl({ a: "q" }), "primary")] : [])]]),
  };
}
