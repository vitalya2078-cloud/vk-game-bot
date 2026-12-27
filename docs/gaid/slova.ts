// Все слова, которые понимает бот: читаем из исходников. Нужны книге (синонимы, РП) и тесту tests/kniga.test.ts.
// Запуск: deno run -A docs/gaid/slova.ts > docs/gaid/slova.json
import { RP_HOT_LIST, RP_LIST } from "../../supabase/functions/eltar/rp.ts";
import { RP_GROUPS } from "../../supabase/functions/eltar/rptext.ts";

const SRC = new URL("../../supabase/functions/eltar/", import.meta.url);
const read = (f: string) => Deno.readTextFileSync(new URL(f, SRC));
export const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();

function dict(file: string, name: string): string[][] {
  const s = read(file), i = s.indexOf(name), a = s.indexOf("{", s.indexOf("=", i)), body = s.slice(a, s.indexOf("};", a));
  if (i < 0) throw new Error(`нет словаря ${name}`);
  const m = new Map<string, string[]>();
  for (const x of body.matchAll(/"([^"]+)":\s*"([^"]*)"/g)) if (/^[+-]?[а-яё0-9]/i.test(x[1])) m.set(x[2], [...(m.get(x[2]) ?? []), x[1]]);
  return [...m.values()];
}
/** Сравнения вида w0 === "мут" || w0 === "молчать": слова одной строки значат одно. */
function ifs(file: string): string[][] {
  return read(file).split("\n").filter((l) => !/key = |^\s*\/\/|const .*=/.test(l)).map((l) =>
    [...l.matchAll(/(?<![a-z.])(?:w0|w01|w|clean|t|lower) === "([+-]?[а-яё][а-яё -]*)"/g)].map((x) => x[1])).filter((g) => g.length);
}
const uniq = (g: string[][]) => g.map((x) => x.filter((w, i) => x.findIndex((y) => norm(y) === norm(w)) === i));

export function words() {
  const game = uniq([
    ...dict("bot.ts", "const map: Record<string, string>"), ...dict("features.ts", "FEATURE_WORDS"), ...dict("extra.ts", "EXTRA_WORDS"), ...dict("horse.ts", "HORSE_WORDS"),
    ...dict("trakt.ts", "TRAKT_WORDS"), ...dict("mir.ts", "MIR_WORDS"), ...dict("uyut.ts", "UYUT_WORDS"), ...dict("raskol.ts", "RASKOL_WORDS"), ...dict("saga.ts", "SAGA_WORDS"),
    ...dict("life.ts", "LIFE_WORDS"), ...dict("bonds.ts", "BOND_WORDS"), ...dict("economy.ts", "ECO_WORDS"), ...dict("build.ts", "BUILD_WORDS"), ...dict("hunt.ts", "HUNT_WORDS"),
    ...dict("dosug.ts", "DOSUG_WORDS"), ...dict("delosk.ts", "const WORDS"), ...dict("casino.ts", "GAME_WORDS"), ...ifs("bot.ts"),
  ]);
  const chat = uniq([
    ...dict("chatgames.ts", "static WORDS"), ...dict("salon.ts", "const g: Record<string, string>"),
    ...["chat.ts", "chat2.ts", "chat3.ts", "chatlife.ts", "union.ts", "newcomer.ts", "uevents.ts", "salon.ts", "gifts.ts", "sparks.ts", "whisper.ts", "season.ts", "shield.ts", "hub.ts", "order.ts", "circle.ts", "warden.ts", "durak.ts", "guests.ts", "kin.ts", "quick.ts", "music.ts", "offers.ts", "memes.ts", "halls.ts", "babble.ts", "jokes.ts", "mara.ts", "wed.ts", "yarns.ts", "newpage.ts", "hail.ts", "scene.ts", "winter.ts", "pals.ts", "helper.ts", "quotes.ts"].flatMap(ifs),
  ]);
  const own = (a: typeof RP_LIST[number]) => [a.emoji, ...a.words.filter((w, i) => a.words.findIndex((y) => norm(y) === norm(w)) === i)];
  return { game, chat, rp: RP_GROUPS.filter(([k]) => k !== "rude").map(([k, , title]) => ({ title, acts: RP_LIST.filter((a) => a.group === k).map(own) })), hot: [...RP_HOT_LIST, ...RP_LIST.filter((a) => a.group === "rude")].map(own) };
}

/** Команды книги: строка «команда, команда - пояснение». */
export function book(file: string): string[] {
  return Deno.readTextFileSync(new URL(file, import.meta.url)).split("\n").filter((l) => /^([а-яё+/#-]|Эль)/.test(l) && (l.includes(" - ") || / = /.test(l)))
    .flatMap((l) => l.startsWith("Эль") || l.includes("{имя}") ? [l.split(" - ")[0]] : l.split(" - ")[0].split(/, | или (?=спасибо)/)).map((c) => norm(c));
}
export const covers = (cmds: string[], w: string) => cmds.some((c) => c === norm(w) || c.startsWith(`${norm(w)} `));

if (import.meta.main) console.log(JSON.stringify(words()));
