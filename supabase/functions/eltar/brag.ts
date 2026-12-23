// Победная карточка: босс земли, мировой босс, редкая вещь или титул. Картинка и ссылка-приглашение, чтобы переслать.

import { LOCATIONS, RARITIES } from "./content.ts";
import type { Ctx } from "./features.ts";
import { GameError, Item, Player } from "./engine.ts";
import { renderVictory } from "./images.ts";
import type { PhotoUploader } from "./images.ts";
import { ACHIEVEMENTS, WORLD_BOSSES } from "./meta.ts";
import { btn, fmt, inline } from "./vk.ts";
import type { View } from "./bot.ts";

/** С какой редкости вещью стоит хвастаться (легендарная). */
export const BRAG_RARITY = 4;

export interface Brag { head: string; sub: string; art: string; color: number }
const GOLD = 0xe9c478ff, ITEM_COLORS: Record<number, number> = { 4: 0xffa53dff, 5: 0xff5a5aff, 6: 0xffe066ff };

/** Чем хвастается: всё сверяем с героем, по чужой или старой кнопке карточки не будет. */
export function bragOf(p: Player, k: string, x: string): Brag {
  if (k === "b") {
    const l = LOCATIONS.find((l) => l.boss.key === x), n = p.data.bk?.[x] ?? 0;
    if (l && n) return { head: l.boss.name, sub: `Босс земли «${l.name}» побеждён${n > 1 ? ` (${fmt(n)}-й раз)` : ""}`, art: `boss_${x}`, color: GOLD };
  } else if (k === "w") {
    const b = WORLD_BOSSES.find((b) => b.key === x);
    if (b && (p.data.c?.wbWin ?? 0) > 0) return { head: b.name, sub: "Мировой босс побеждён всем Эльтаром", art: b.img, color: GOLD };
  } else if (k === "i") {
    const it = [...p.data.inv, ...Object.values(p.data.eq)].find((i): i is Item => !!i && i.id === Number(x));
    if (it && it.rarity >= BRAG_RARITY) return { head: it.name, sub: `Добыча: ${RARITIES[it.rarity].name} предмет`, art: `cls_${p.cls}`, color: ITEM_COLORS[it.rarity] ?? GOLD };
  } else if (k === "t") {
    const a = ACHIEVEMENTS.find((a) => a.id === x);
    if (a && p.data.ach?.includes(x)) return { head: a.title ?? a.name, sub: `Новый титул: ${a.about}`, art: `cls_${p.cls}`, color: GOLD };
  }
  throw new GameError("Этим уже не похвастаться: трофея у героя нет.");
}

export const bragBtn = (k: "b" | "w" | "i" | "t", x: string | number) => btn.cb("🖼 Похвастаться", { a: "brg", k, x: String(x) }, "positive");

export async function bragView(p: Player, k: string, x: string, peer: number, c: Pick<Ctx, "groupId">, upload: PhotoUploader): Promise<View> {
  const b = bragOf(p, k, x);
  const link = `https://vk.me/club${await c.groupId()}?ref=r${p.num ?? ""}-card`;
  // без картинки похвастаться тоже можно
  const photo = await renderVictory(p, b).then((jpg) => upload(peer, jpg)).catch((e) => (console.error("brag", e), undefined));
  return {
    text: [`🏆 ${p.name}: ${b.head}!`, b.sub, "", "Играй со мной в «Хроники Эльтара»:", link, "", "Перешлите это сообщение друзьям или в беседу."].join("\n"),
    photo, fresh: true, snack: "Карточка готова",
    kb: inline([[btn.link("📤 Поделиться ссылкой", `https://vk.com/share.php?url=${encodeURIComponent(link)}`)], [btn.cb("🧭 Что дальше", { a: "nx" }, "primary")]]),
  };
}
