// Короткие слова для РП-действий: «рп обн» вместо «рп обнять». Уже выданные не меняются, новым действиям подбираем свободные.
// Запуск: deno run -A docs/gaid/kor.ts   (пишет supabase/functions/eltar/rpkor.ts)
import { RP_HOT_LIST, RP_LIST, type RpAct } from "../../supabase/functions/eltar/rp.ts";
import { norm } from "./slova.ts";

const FILE = new URL("../../supabase/functions/eltar/rpkor.ts", import.meta.url);
const SPACE = new Set("рп мои топ свои счет найти общие помощь список всех всем кнопки картинка случайно создать удалить жалоба дом топ мир бот".split(" "));
// грубое и двусмысленное само собой складываться не должно
const RUDE = /^(?:поц$|пис|трус|как$|при$|под$|над$|рас$|зад$|член|вал$|ху|пиз|пзд|бл|еб|еб|муд|гав|гов|жоп|срат|сра|сса|суч|сук|пид|пед|гей|чмо|лох|дрч|дро|чл|хер|хрен|мин|тра|секс|поп|пук|кон|наци|нац|сс$|ск$|хач|чур|нег|жид|даун|деб|шл)|ху[йеяи]|еб|пизд/;
const VOW = /[аеиоуыэюяьъй]$/;

export function shorts(old: Record<string, string>): Record<string, string> {
  const all: [string, RpAct][] = [...RP_LIST.map((a) => [norm(a.words[0]), a] as [string, RpAct]), ...RP_HOT_LIST.map((a) => [`18 ${norm(a.words[0])}`, a] as [string, RpAct])];
  const busy = new Set([...SPACE, ...all.flatMap(([, a]) => a.words.map(norm))]), out: Record<string, string> = {};
  for (const [k] of all) if (old[k] && !busy.has(old[k])) { out[k] = old[k]; busy.add(old[k]); }
  for (const [k, a] of all) {
    if (out[k]) continue;
    if (a.words.some((w) => !w.includes(" ") && w.length <= 4)) continue; // короткое слово уже есть
    const w = norm(a.words[0]).replace(/[^а-я ]/g, " ").trim().split(/\s+/), c: string[] = [];
    if (w.length === 1) {
      const p = [3, 4, 5, 6].map((n) => w[0].slice(0, n)).filter((x) => x.length < w[0].length - 1);
      c.push(...p.filter((x) => !VOW.test(x)), ...p);
      const cons = w[0][0] + w[0].slice(1).replace(/[аеиоуыэюяьъй]/g, "");
      c.push(cons.slice(0, 3), cons.slice(0, 4));
    } else {
      const ini = w.map((x) => x[0]).join("");
      if (w.length > 2) c.push(ini);
      c.push(w[0].slice(0, 3) + w.slice(1).map((x) => x[0]).join(""), w[0].slice(0, 2) + w[w.length - 1].slice(0, 2), w[0].slice(0, 3) + w[w.length - 1].slice(0, 2), w[0].slice(0, 2) + w[w.length - 1].slice(0, 3), w[0].slice(0, 3) + w[w.length - 1].slice(0, 3));
    }
    const s = c.find((x) => x.length >= 2 && x.length < k.length && !busy.has(x) && !RUDE.test(x));
    if (!s) { console.error("без короткого:", k); continue; }
    out[k] = s;
    busy.add(s);
  }
  return out;
}
if (import.meta.main) {
  const old = await import(`${FILE.href}?${Date.now()}`).then((m) => m.RP_SHORT, () => ({}));
  const r = shorts(old);
  Deno.writeTextFileSync(FILE, `// Короткие слова РП-действий: действие - короткое. Собирает docs/gaid/kor.ts, выданные слова не меняются. «18 …» - раздел 18+.\nexport const RP_SHORT: Record<string, string> = ${JSON.stringify(r, null, 1)};\n`);
  console.log(Object.keys(r).length, "коротких");
}
