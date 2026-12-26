// Книга команд на сайте (docs/gaid): в ней есть каждое слово, которое понимает бот, и каждая команда книги боту знакома.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { book, covers, words } from "../docs/gaid/slova.ts";
import { makeBot } from "./harness.ts";

const CHAT = 2_000_000_061, A = 811, B = 812;
const GAME = book("1-igra.txt"), PPL = book("2-beseda.txt"), ADM = book("3-admin.txt");
// служебное слово владельца: в книге его нет намеренно
const HIDDEN = ["фонд"];

Deno.test("книга: есть каждое слово бота, список слов для сайта свежий", () => {
  const w = words(), all = [...GAME, ...PPL, ...ADM];
  const miss = (g: string[][], cmds: string[]) => g.filter((x) => !x.some((y) => HIDDEN.includes(y) || covers(cmds, y))).map((x) => x.join("/"));
  assertEquals(miss(w.game, all), [], "допишите в docs/gaid/1-igra.txt");
  assertEquals(miss(w.chat, [...PPL, ...ADM]), [], "допишите в docs/gaid/2-beseda.txt или 3-admin.txt");
  const saved = JSON.parse(Deno.readTextFileSync(new URL("../docs/gaid/slova.json", import.meta.url)));
  assertEquals(saved, JSON.parse(JSON.stringify(w)), "обновите: deno run -A docs/gaid/slova.ts > docs/gaid/slova.json");
});

const LOST = /не знаю «|не понял|не понимаю|такого действия нет|может быть, «|меню беседы|команды в моей книге нет|слов не разобрал|не знаю, что на это/i;

Deno.test("книга: каждая команда игры боту знакома", async () => {
  const t = await makeBot(), bad: string[] = [];
  for (const u of [A, B]) await t.press(u, { a: "cls", c: "mage" });
  await t.msg(A, "Мерлин");
  for (const c of GAME) {
    t.advance(2 * 3_600_000); // режим ввода письма или даты успевает закончиться
    t.vk.reset();
    await t.msg(A, c);
    const got = t.vk.sent();
    if (!got.length || got.some((x) => LOST.test(x))) bad.push(`${c}: ${(got.at(-1) ?? "тишина").slice(0, 80)}`);
  }
  assertEquals(bad, []);
  await t.db.close();
});

// отвечают молча или только на сообщение, пришедшее из другой беседы
const QUIET = ["спасибо", "ответ "];

Deno.test("книга: каждая команда беседы боту знакома", async () => {
  const t = await makeBot(), bad: string[] = [];
  t.vk.chatAdmins = [A];
  for (const u of [A, B]) await t.press(u, { a: "cls", c: "mage" });
  await t.msg(B, "привет всем", { peer_id: CHAT });
  const say = (c: string) => t.msg(A, c.startsWith("эль") || c.startsWith("/") ? c : `Эль, ${c}`, { peer_id: CHAT, reply_message: { from_id: B, id: 5, conversation_message_id: 5, text: "фраза", peer_id: CHAT } });
  for (const c of [...PPL, ...ADM]) {
    if (QUIET.some((q) => c.startsWith(q))) continue;
    t.advance(5000);
    t.vk.reset();
    await say(c);
    const got = t.vk.sent(), silent = !t.vk.calls.length;
    if (silent || (got.some((x) => LOST.test(x)) && !["меню", "эль"].includes(c))) bad.push(`${c}: ${(got.at(-1) ?? "тишина").slice(0, 80)}`);
    if (c.startsWith("отключить команду")) await say(c.replace("отключить", "включить"));
  }
  assertEquals(bad, []);
  assert(PPL.length + ADM.length > 200);
  await new Promise((r) => setTimeout(r, 100));
  await t.db.close();
});

Deno.test("сайт: числа страницы «Своё дело» те же, что в боте", async () => {
  const { delo } = await import("../docs/gaid/delo.ts");
  assertEquals(JSON.parse(await Deno.readTextFile(new URL("../docs/gaid/delo.json", import.meta.url))), JSON.parse(JSON.stringify(delo())), "deno run -A docs/gaid/delo.ts > docs/gaid/delo.json");
});
