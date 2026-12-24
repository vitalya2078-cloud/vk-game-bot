// Метки рекламы: ссылка vk.me/club...?ref=indi показывает, с какого поста пришли люди и сколько осталось.

import { TILE_REFS } from "./help.ts";
import { GameError } from "./engine.ts";
import { fmt } from "./vk.ts";

export interface SrcRow { src: string; came: number; hero: number; lvl5: number; d1n: number; d1: number }

/** «v12» - вызов игрока 12, «g34» - знамя группы 34, «r12» - пригласил игрок 12, «indi» - метка поста, «r1-indi» - и то и другое, «test_who» - тест, «mt_код» - проверка пары. */
export function parseRef(ref: string): { num?: number; src?: string; dare?: true; club?: number; quiz?: string; match?: string; game?: string; setup?: number; appeal?: number } {
  const v = ref.trim().match(/^v(\d{1,9})$/i), g = ref.trim().match(/^g(\d{1,12})$/i);
  if (v) return { num: Number(v[1]), src: "vyzov", dare: true };
  if (g) return { src: "gruppa", club: Number(g[1]) };
  const s = ref.trim().match(/^nast_(\d{1,9})$/i);
  if (s) return { src: "nast", setup: 2_000_000_000 + Number(s[1]) };
  const ap = ref.trim().match(/^apel_(\d{1,12})$/i);
  if (ap) return { src: "apel", appeal: Number(ap[1]) };
  const m = ref.trim().match(/^(?:r(\d{1,9}))?-?([a-z][a-z0-9_]{1,19})?$/i);
  if (!m || (!m[1] && !m[2])) return {};
  const num = m[1] ? { num: Number(m[1]) } : {}, x = m[2]?.toLowerCase().match(/^(test|mt|pg)_([a-z0-9]{1,12})$/);
  if (x?.[1] === "pg") return { ...num, src: "igra", game: x[2] };
  if (x) return { ...num, src: x[1] === "mt" ? "para" : "testy", ...(x[1] === "mt" ? { match: x[2] } : { quiz: x[2] }) };
  return { ...num, src: m[2]?.toLowerCase() ?? "friends" };
}

const name = (s: string) => ({ friends: "приглашения игроков", vyzov: "вызовы друзьям", gruppa: "битва групп", testy: "тесты", para: "проверка, насколько похожи", igra: "игры с другом", slovo: "слово дня", zvezdy: "гороскоп", itogi: "итоги года", saga: "сага", nast: "настройка беседы", ...TILE_REFS } as Record<string, string>)[s] ?? s;
const pct = (a: number, b: number) => (b ? ` (${Math.round((a / b) * 100)}%)` : "");

export function sourceLines(rows: SrcRow[]): string[] {
  return rows.flatMap((r) => [
    `📌 ${name(r.src)}`,
    `      открыли бота: ${fmt(r.came)}`,
    `      создали героя: ${fmt(r.hero)}${pct(r.hero, r.came)}`,
    `      вернулись на следующий день: ${r.d1n ? `${fmt(r.d1)} из ${fmt(r.d1n)}${pct(r.d1, r.d1n)}` : "рано считать"}`,
    `      дошли до 5 уровня: ${fmt(r.lvl5)}`,
  ]);
}

export function sourceLink(gid: number, num: number | undefined, label: string): string {
  const l = label.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,19}$/.test(l) || l === "friends" || /^[rvg]\d+$/.test(l) || l === "vyzov" || ["gruppa", "testy", "para", "igra"].includes(l) || /^(test|mt|pg)_/.test(l)) throw new GameError("Метка - латиницей, 2-20 символов, первая буква. Например: «adm-ссылка indi».");
  return `https://vk.me/club${gid}?ref=${num ? `r${num}-` : ""}${l}`;
}
