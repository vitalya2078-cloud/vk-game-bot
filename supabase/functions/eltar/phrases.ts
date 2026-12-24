// Фразы для болтливого Эля: что можно запомнить и как сложить своё. Без зависимостей от бота.
import type { Rng } from "./engine.ts";
import { SWEAR_RE } from "./meta.ts";

/** Сколько фраз нужно, чтобы заговорить; сколько берём за раз. */
export const SAY = { min: 25, take: 200, keep: 500 };
const NAMES = new Set(`александр саша александра алексей леша анастасия настя анатолий андрей анна аня антон арина артем артур богдан борис вадим валентин валентина валера валерий валерия лера варвара варя
василий вася вера вероника виктор виктория вика виталий виталя влад владимир вова владислав вячеслав слава галина галя геннадий гена георгий глеб григорий гриша даниил данил даня дарья даша денис диана дима дмитрий
ева евгений евгения женя екатерина катя елена лена елизавета лиза жанна зоя иван ваня игорь илья инна ирина ира карина кирилл кристина ксения ксюша лариса лев лидия лида любовь людмила люда маргарита рита марина мария маша
максим макс михаил миша надежда надя наталья наташа никита николай коля нина оксана олег ольга оля павел паша петр петя полина роман рома руслан рустам светлана света семен сергей сережа софия софья соня станислав стас степан
тамара татьяна таня тимофей тимур ульяна федор филипп эдуард юлия юля юрий юра яна ярослав ярослава`.split(/\s+/));

/** Что можно запомнить; null - фраза не годится. */
export function cleanPhrase(raw: string): string | null {
  const s = raw.replace(/\s+/g, " ").trim();
  if (s.length < 6 || s.length > 160 || SWEAR_RE.test(s)) return null;
  if (/[@*#\[\]|<>\/\\_=]|https?:|\p{L}\.(?:ru|рф|com|net|org|me|cc|su|gg)(?!\p{L})|\d{4,}|(?:\d[ -]?){5,}/iu.test(s)) return null; // ссылки, упоминания, телефоны, карты
  if (/^(?:не )?(?:запоминай|сболтни|болтни|ляпни|забудь все|забудь всё|рп |мем |топ |гороскоп|рифма|статья дня)/i.test(s)) return null; // слова для бота
  const w = s.split(" ");
  if (w.length < 2 || w.length > 25) return null;
  const low = (x: string) => x.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}]/gu, "");
  if (w.some((x) => NAMES.has(low(x)))) return null;
  // слово с большой буквы посреди фразы похоже на имя, фамилию или адрес
  if (w.some((x, i) => i > 0 && !/[.!?…]$/.test(w[i - 1]) && /^[^\p{L}]*\p{Lu}\p{Ll}/u.test(x))) return null;
  if (!/[а-яё]{2}/i.test(s)) return null;
  return s.toLowerCase();
}

/** Своя фраза из чужих: идём по словам, перескакивая с одной фразы на другую. */
export function babble(list: string[], rng: Rng): string {
  const ps = list.map((x) => x.split(" ")), have = new Set(list), next = new Map<string, string[]>(), key = (x: string) => x.replace(/[^\p{L}\p{N}-]/gu, "");
  for (const p of ps) p.forEach((w, i) => next.set(key(w), [...(next.get(key(w)) ?? []), p[i + 1] ?? ""]));
  const any = <X>(l: X[]) => l[Math.floor(rng() * l.length)];
  let best = "";
  for (let k = 0; k < 40; k++) {
    const out = [any(ps)[0]], size = 5 + Math.floor(rng() * 8);
    while (out.length < size) {
      const w = any(next.get(key(out.at(-1)!)) ?? [""]);
      if (!w) break;
      out.push(w);
    }
    const s = out.join(" ");
    if (out.length >= 4 && !have.has(s) && !list.some((x) => x.includes(s))) { best = s; break; }
  }
  if (!best) { // слова почти не повторяются: начало одной фразы и конец другой
    const a = any(ps), b = any(ps.length > 1 ? ps.filter((x) => x !== a) : ps);
    best = [...a.slice(0, Math.max(1, Math.ceil(a.length / 2))), ...b.slice(Math.floor(b.length / 2))].join(" ");
  }
  best = best.replace(/\s+[-–—]\s+/g, ", ").replace(/^[^\p{L}\p{N}]+|[,;:\s-]+$/gu, "");
  return best.charAt(0).toUpperCase() + best.slice(1);
}
