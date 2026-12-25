// Одна команда - одна страница. Отсюда берут данные и сайт (docs/gaid/komandy.py), и «помощь мут» в боте (spravka.ts).
// Запуск: deno run -A docs/gaid/komandy.ts   (пишет komandy.json и supabase/functions/eltar/spravka.ts)
import { habit, SHORTS, shortWord } from "../../supabase/functions/eltar/habit.ts";
import { norm, words } from "./slova.ts";
import { slug } from "../../supabase/functions/eltar/slug.ts";

const url = (f: string) => new URL(f, import.meta.url), read = (f: string) => Deno.readTextFileSync(url(f));
const R = JSON.parse(read("raznye.json")) as { raznye: string[][]; kuda: Record<string, string> };

export type Part = "igra" | "beseda" | "admin";
/** forms - как писать и что будет; syn - другие слова; sho - короткие, последним - чей вариант; sec - раздел книги */
export interface Cmd { id: string; part: Part; name: string; sec: string; secName: string; forms: [string[], string, string?][]; syn: string[]; sho: string[] }

// первое слово само по себе ничего не говорит: страница у всей фразы
const WHOLE = new Set("кто мой мои моя не снять удалить убрать правда я новые вопрос фильм найди лимит срок запретить разрешить проверка уровень итоги спор все кубики статья общие общее другие для время который мем герой игры команды включить отключить кнопки позвать угадай назвать доступ".split(" "));
// у этих фраз страница та же, что у другого слова
const SAME: [RegExp, string][] = [
  [/^снять (?:все )?варны?|^очистить варны|^срок варнов|^лимит варнов/, "варн"], [/^снять ранг$/, "ранг"], [/^назвать ранг|^названия рангов/, "названия рангов"],
  [/^снять роль/, "роль"], [/^роль хромой/, "роль в беседе"], [/^снять игнор/, "игнор"], [/^снять иммунитет/, "иммунитет"], [/^снять (?:все )?наград/, "наградить"], [/^снять значок/, "значок"], [/^снять лимит/, "лимит"], [/^лимит /, "лимит"], [/^снять звание|^присвоить звание/, "присвоить звание"],
  [/^не трогать меня|^можно трогать меня/, "не трогать меня"], [/^(?:не )?запоминай меня/, "запоминай меня"], [/^(?:не )?оповещать/, "оповещать"], [/^кнопки все|^убрать кнопки/, "кнопки"],
  [/^удалить напоминание/, "напомни"], [/^удалить закладку|^\+закладка|^закладка/, "закладки"], [/^[+-]заметка|^заметка|^доступ к заметке|^автозаметка/, "заметки"], [/^[+-]триггер/, "триггеры"], [/^-?алиас/, "алиас"], [/^-расписание/, "расписание"],
  [/^игры с другом/, "игры с другом"], [/^(?:запретить|разрешить) слово|^запретить точное|^запреты$/, "запретить слово"], [/^запретить (?:сайты|группы|беседы|ботов)|^запреты ссылок/, "запреты ссылок"], [/^(?:запретить мут|разрешить кик)/, "разрешить"],
  [/^удалить описание/, "удалить описание"], [/^(?:от|в)ключить команду|^отключенные команды/, "отключить команду"], [/^сбросить доступы|^доступы?(?: |$)/, "доступ"], [/^вопрос дня/, "вопрос дня"], [/^(?:спорим|спор) /, "спорим"],
  [/^кто сегодня/, "кто"], [/^я никогда/, "я никогда не"], [/^в дурака|^сыграть в дурака|^дурак с/, "дурак"], [/^новые страницы/, "новые страницы"], [/^дуэль на/, "дуэль на мут"], [/^дуэль знаний/, "дуэль знаний"], [/^фильм/, "фильм"], [/^повесить игрушку|^наша елка|^елка/, "ёлка"],
  [/^(?:быстрый вопрос|вопрос на скорость)/, "быстрый вопрос"], [/^шанс/, "шанс"], [/^рп без приписки/, "рп без приписки"], [/^рп 18/, "рп 18"], [/^рп кнопки/, "рп кнопки"], [/^рп создавать/, "рп создавать"], [/^рп обнять|^рп торт/, "рп"],
  [/^рп (создать|найти|мои|топ|счет|свои|удалить|жалоба|общие|предложить|картинка|случайно|в копилку)/, "рп $1"],
  [/^мем текст/, "мем"], [/^проверка ловкость/, "проверка в сцене"], [/^итоги (?:вкл|выкл)/, "итоги"], [/^прозвище/, "прозвище"], [/^о себе/, "о себе"], [/^рифма/, "рифма"], [/^отпустить ребенка/, "отпустить ребёнка"], [/^\+$/, "плюс"], [/^-$/, "минус"], [/^qr/, "qr"], [/^время/, "время"], [/^команды еще/, "команды"], [/^(?:спасибо)/, "спасибо"], [/^кубики/, "кубики"], [/^лс /, "лс"], [/^меня пригласил/, "меня пригласил"],
  [/^сообщество/, "сообщество"], [/^болтни/, "болтни"], [/^для беседы/, "для беседы"], [/^капсула/, "капсула"], [/^снять 500/, "вклад"], [/^бан$/, "бан"], [/^репорт/, "репорт"], [/^кто я/, "кто я"], [/^для /, "для беседы"],
];
/** Фраза без примеров: «профиль 12» - «профиль», «погода Казань» - «погода». */
function bare(c: string): string {
  const w = c.split(/\s+/), i = w.findIndex((x, k) => k > 0 && (/\d|^[=|@«]|\?$/.test(x) || /^[А-ЯЁA-Z{🔥]/u.test(x)));
  return (i < 0 ? w : w.slice(0, i)).join(" ").replace(/\?$/, "").trim();
}
const clean = (c: string) => c.replace(/^Эль, |^\//, "");
function pageOf(part: Part, c0: string): string {
  let c = clean(c0);
  for (const [re, to] of SAME) if (/репорт/.test(to) && re.test(norm(c))) return to;
  if (part !== "igra") c = habit(c);
  const n = norm(c);
  for (const [re, to] of SAME) { const m = n.match(re); if (m) return to.replace("$1", m[1] ?? ""); }
  const b = bare(c), f = b.split(" ")[0].replace(/,$/, "");
  return /^[+-]/.test(b) || WHOLE.has(norm(f)) ? b : f;
}
export function commands(): Cmd[] {
  const all: Cmd[] = [], W = words();
  for (const [file, part] of [["1-igra", "igra"], ["2-beseda", "beseda"], ["3-admin", "admin"]] as [string, Part][]) {
    let sec = "", n = 0;
    const by = new Map<string, Cmd>();
    for (const l of read(`${file}.txt`).split("\n")) {
      if (/^[А-ЯЁ][А-ЯЁ ,\-?]{2,}$/.test(l)) { n++; sec = l[0] + l.slice(1).toLowerCase().replace("рп-", "РП-"); }
      const minus = l.startsWith("- - "), x = minus ? ["-", l.slice(4)] : l.split(/ - (.*)/s);
      if (!minus && (!/^(?:[а-яё+/#-]|qr|Эль)/.test(l) || (x.length < 2 && !/ = /.test(l)))) continue;
      const d = x[1] ?? "своё действие: (кто) это вы, (кого) тот, кому ответили";
      if (/^(?:Эль, |\/)стата$/.test(x[0])) continue; // это пример обращения, а не команда
      const cs = x[0].startsWith("Эль") || x[0].includes("{имя}") ? [x[0]] : x[0].split(/, | или (?=спасибо)/);
      const pages = new Map<string, string[]>();
      for (const c of cs) { const p = pageOf(part, c); pages.set(p, [...(pages.get(p) ?? []), c]); }
      for (const [p, list] of pages) {
        const k = norm(p);
        if (!by.has(k)) by.set(k, { id: "", part, name: p, sec: `${part}-${n}`, secName: sec.replace(/^Рп-/, "РП-"), forms: [], syn: [], sho: [] });
        by.get(k)!.forms.push([list, d]);
      }
    }
    for (const c of by.values()) {
      // «товар дня» и «забудь всё»: одна фраза на странице - она и есть имя
      const b = [...new Set(c.forms.flatMap((f) => f[0]).map((x) => bare(clean(x)).replace(/ (?:вкл|выкл)$/, "")))];
      if (b.length === 1 && b[0].includes(" ") && b[0].startsWith(`${c.name} `) && !/^(?:рп|мем|рифма|о себе|болтни|проверка л|позвать адм)/.test(b[0])) c.name = b[0];
      // «правила» читают все, а меняет админ: это одна команда и одна страница
      const twin = part === "admin" && all.find((y) => y.part === "beseda" && norm(y.name) === norm(c.name));
      if (part === "admin") c.forms = c.forms.map((f) => [f[0], f[1], "adm"]);
      if (twin) twin.forms.push(...c.forms);
      else all.push(c);
    }
  }
  // «помощь» есть и в игре, и в беседе: у каждой части свой адрес
  const used = new Set<string>();
  for (const c of all) {
    const s = slug(c.name);
    c.id = [s, `${s}-${c.part === "igra" ? "v-igre" : c.part === "beseda" ? "v-besede" : "admin"}`, `${s}-2`].find((x) => x && !used.has(x))!;
    used.add(c.id);
  }
  // другие слова той же команды
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.map(norm).includes(norm(x)));
  for (const [dict, parts] of [[W.game, ["igra"]], [W.chat, ["beseda", "admin"]]] as [string[][], Part[]][]) {
    const pool = all.filter((c) => parts.includes(c.part)), known = new Map<string, Cmd>(), start = new Map<string, Cmd>();
    for (const c of pool) for (const f of c.forms.flatMap((x) => x[0])) {
      const w = norm(clean(f)).split(" ");
      if (!known.has(w.join(" "))) known.set(w.join(" "), c);
      for (let i = 1; i < w.length; i++) if (!start.has(w.slice(0, i).join(" "))) start.set(w.slice(0, i).join(" "), c);
    }
    for (const g0 of dict) for (const g of R.raznye.some((r) => same(r, g0)) ? g0.map((x) => [x]) : [g0]) {
      const miss = g.filter((w) => !known.has(norm(w)));
      if (!miss.length) continue;
      const to = g.map((w) => R.kuda[norm(w)]).filter(Boolean).map((w) => known.get(norm(w)))[0] ?? g.map((w) => known.get(norm(w))).find(Boolean) ?? g.map((w) => start.get(norm(w))).find(Boolean);
      if (to) for (const w of miss) if (norm(w) !== norm(to.name) && !to.syn.some((x) => norm(x) === norm(w))) to.syn.push(w);
    }
  }
  // короткие слова: из книги уходят в свою строку «короче»
  const chat = all.filter((c) => c.part !== "igra");
  const find = (w: string) => { const n = norm(pageOf("beseda", w)); return chat.find((c) => norm(c.name) === n) ?? chat.find((c) => c.forms.some((f) => f[0].some((x) => norm(x) === norm(w)))) ?? chat.find((c) => c.syn.some((x) => norm(x) === norm(w))); };
  for (const [w, to] of SHORTS.flatMap((x) => x[1])) {
    const c = find(to), s = shortWord(w);
    if (!c) throw new Error(`короткое «${s}» никуда не ведёт: ${to}`);
    c.sho.push(s);
    c.forms = c.forms.map(([l, d, a]) => [l.filter((x) => shortWord(x) !== s), d, ...(a ? [a] : [])] as [string[], string, string?]).filter((x) => x[0].length);
  }
  const acc = JSON.parse(read("dostup.json")) as Record<string, string>;
  for (const c of all) {
    c.syn = c.syn.filter((x) => !c.sho.includes(x) && !c.forms.some((f) => f[0].some((y) => norm(y) === norm(x))));
    // чей это вариант: ключ доступа, «adm» - просто для админов, пусто - для всех
    if (c.part !== "igra") c.forms = c.forms.map(([l, d, a]) => { const r = l.map((x) => acc[norm(x)]).find(Boolean) ?? a; return (r ? [l, d, r] : [l, d]) as [string[], string, string?]; });
  }
  return all.filter((c) => c.forms.length);
}

if (import.meta.main) {
  const l = commands();
  Deno.writeTextFileSync(url("komandy.json"), "[\n" + l.map((x) => JSON.stringify(x)).join(",\n") + "\n]\n");
  const row = (c: Cmd) => JSON.stringify([c.name, c.part, c.id, c.forms, c.sho, c.syn]);
  Deno.writeTextFileSync(url("../../supabase/functions/eltar/spravka.ts"), `// Справка по каждой команде для «помощь мут». Собирает docs/gaid/komandy.ts из книги, руками не править.
// имя, часть книги, страница на сайте, [[как писать], что будет, чей доступ], короткие слова, другие слова
export type Row = [name: string, part: "igra" | "beseda" | "admin", id: string, forms: [string[], string, string?][], sho: string[], syn: string[]];
export const CMDS: Row[] = JSON.parse(${JSON.stringify("[" + l.map(row).join(",") + "]")});
`);
  console.log(l.length, "команд");
}
